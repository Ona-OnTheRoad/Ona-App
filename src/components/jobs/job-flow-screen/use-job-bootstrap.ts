import { useCallback, useEffect, useRef } from "react";
import { mergeJobRelatedFields } from "@/lib/jobs/snapshot-reads";
import { useSnapshotScope } from "@/lib/jobs/use-snapshot-scope";
import type { AccountType } from "@/lib/types";
import { apiCreateJob } from "@/lib/jobs/client";
import type { JobRecord } from "@/lib/jobs/types";
import { isJobNewer } from "../job-flow/job-utils";
import type { JobFlowState } from "./use-job-flow-state";
import { cancelSearchRequest } from "../job-flow/cancel-search";
import {
  consumeNewRequestCancelled,
  readCreatedNewJobId,
  readNewRequestPayload,
  recordNewRequestCreated,
  resetNewRequestOutcome,
} from "@/lib/jobs/new-request-session";

interface Args {
  jobId: string;
  backendUserId: string | null;
  accountType: AccountType | null;
  authReady: boolean;
  isAuthenticated: boolean;
  s: JobFlowState;
}

/**
 * Seeds / optimistically paints the job, creates `/jobs/new` requests in the
 * background and exposes `commitJob` (newer-wins job merge).
 */
export function useJobBootstrap({
  jobId,
  backendUserId,
  accountType,
  authReady,
  isAuthenticated,
  s,
}: Args) {
  const { setJob, jobRef, activeJobIdRef, setErr } = s;
  const scope = useSnapshotScope(backendUserId, accountType, isAuthenticated, jobId);
  const commitJob = useCallback(
    (next: JobRecord, force = false) => {
      const capture = scope.capture();
      if (!capture) return;
      setJob((prev) => {
        if (!capture.isCurrent() || activeJobIdRef.current !== next.id) return prev;
        if (prev?.id === next.id && Number.isSafeInteger(prev.jobVersion) &&
          Number.isSafeInteger(next.jobVersion) && next.jobVersion! < prev.jobVersion!) return prev;
        if (!force && prev && !isJobNewer(next, prev)) return prev;
        const merged = mergeJobRelatedFields(next, prev);
        jobRef.current = merged;
        return merged;
      });
    },
    [scope, activeJobIdRef, setJob, jobRef],
  );

  // Instant paint: the help flow hands us the just-created job via
  // sessionStorage so the searching screen shows before the first GET.
  useEffect(() => {
    try {
      const raw = window.sessionStorage.getItem(`ona-seed-job:${jobId}`);
      if (!raw) return;
      window.sessionStorage.removeItem(`ona-seed-job:${jobId}`);
      const seed = JSON.parse(raw) as JobRecord;
      if (seed?.id !== jobId) return;
      setJob((prev) => {
        if (prev?.id === seed.id && isJobNewer(prev, seed)) return prev;
        jobRef.current = seed;
        return seed;
      });
    } catch {
      /* ignore */
    }
  }, [jobId, setJob, jobRef]);

  // `/jobs/new` two-phase: the help flow navigated here with the full request
  // payload instead of waiting on POST. Paint the searching screen from an
  // optimistic job instantly, then create the real job in the background.
  const isNewRequest = jobId === "new";
  const createdNewRef = useRef(false);
  useEffect(() => {
    if (!isNewRequest) return;
    try {
      const raw = readNewRequestPayload();
      if (!raw) {
        // Already created earlier this session (user refreshed mid-search):
        // point loaders at the real job id.
        const created = readCreatedNewJobId();
        if (created) activeJobIdRef.current = created;
        return;
      }
      // A fresh pending request supersedes any previously-created mapping.
      resetNewRequestOutcome();
      const payload = JSON.parse(raw) as Record<string, unknown>;
      const ts = new Date().toISOString();
      const optimistic: JobRecord = {
        id: `pending-${Math.random().toString(36).slice(2, 10)}`,
        motoristId: String(payload.motoristId ?? ""),
        motoristName: String(payload.motoristName ?? "Customer"),
        motoristPhoto: (payload.motoristPhoto as string | null) ?? null,
        motoristVehicle: (payload.motoristVehicle as string | null) ?? null,
        repairProId: "",
        repairProName: "",
        serviceType: String(payload.serviceType) as JobRecord["serviceType"],
        problem: String(payload.problem ?? ""),
        voiceNote: (payload.voiceNote as JobRecord["voiceNote"]) ?? null,
        photos: Array.isArray(payload.photos)
          ? (payload.photos as JobRecord["photos"])
          : [],
        status: "sequential_pairing",
        currency: String(payload.currency ?? "NGN") as JobRecord["currency"],
        proBaseMajor: null,
        agreedMajor: null,
        offers: [],
        negotiateEndsAt: ts,
        maxOffers: 6,
        locationLabel: String(payload.locationLabel ?? ""),
        motoristLocation: {
          lat: Number(payload.lat ?? 0),
          lng: Number(payload.lng ?? 0),
        },
        statusHistory: [
          { status: "sequential_pairing", at: ts, by: "motorist" },
        ],
        createdAt: ts,
        updatedAt: ts,
      };
      setJob((prev) => {
        if (prev) return prev;
        jobRef.current = optimistic;
        return optimistic;
      });
    } catch {
      /* ignore fall back to the normal loading + poll path */
    }
  }, [isNewRequest, setJob, jobRef, activeJobIdRef]);

  // The screen adopts a created job only while it is still mounted and the
  // same user is signed in. Deliberately NOT tied to the auth snapshot-scope
  // lease: a brief scope change during the multi-second create (role settling
  // at boot, a session blink) used to drop the real id for good, leaving the
  // customer on the placeholder while the Pro accepted and offered.
  const mountedRef = useRef(false);
  const userRef = useRef(backendUserId);
  // The create may outlive the scope it started in; commit through the
  // latest scope's commitJob, not the one captured when it began.
  const commitJobRef = useRef(commitJob);
  useEffect(() => {
    userRef.current = backendUserId;
    commitJobRef.current = commitJob;
  }, [backendUserId, commitJob]);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // Background create once auth is ready; swap activeJobIdRef to the real id
  // so the existing poll/loader machinery takes over seamlessly. We stay on
  // /jobs/new swapping the URL mid-search suspends the page (Suspense
  // "Loading…" flash).
  useEffect(() => {
    if (!isNewRequest) return;
    if (createdNewRef.current) return;
    // Need a signed-in scope to send the request at all.
    if (!scope.capture()) return;

    /** Returns false when the create failed and may be retried. */
    const createAndAdopt = async (): Promise<boolean> => {
      const raw = readNewRequestPayload();
      if (!raw) return true;
      let res: Awaited<ReturnType<typeof apiCreateJob>>;
      try {
        res = await apiCreateJob(JSON.parse(raw) as Record<string, unknown>);
      } catch {
        res = { ok: false, message: "Could not send your request. Try again." };
      }
      if (!res.ok) {
        // A cancel made while this was in flight has nothing left to cancel.
        if (consumeNewRequestCancelled()) recordNewRequestCreated(null);
        if (mountedRef.current) {
          // Search screen stays visible with the error; Cancel returns home.
          setErr(res.message || "Could not send your request. Try again.");
        }
        return false;
      }
      const created = res.data.job;
      const signedIn = userRef.current;
      const otherUser = Boolean(signedIn) && signedIn !== created.motoristId;
      // The job exists on the server now: never resend the payload, and record
      // the real id so a refresh or a cancel on /jobs/new can find it.
      recordNewRequestCreated(otherUser ? null : created.id);
      if (consumeNewRequestCancelled()) {
        // The customer cancelled the placeholder before we knew the id.
        void cancelSearchRequest({
          jobId: created.id,
          motoristId: created.motoristId,
        });
        return true;
      }
      if (!mountedRef.current || otherUser) return true;
      activeJobIdRef.current = created.id;
      commitJobRef.current(created, true);
      return true;
    };

    // One-click: don't wait for authReady lag — payload already carries motoristId;
    // server validates JWT on apiCreateJob, and seed job is already painted.
    if (!authReady) {
      // Defer one tick for session to hydrate, but don't block 4s
      const t = window.setTimeout(() => {
        if (createdNewRef.current) return;
        createdNewRef.current = true;
        void createAndAdopt().then((done) => {
          if (!done) createdNewRef.current = false;
        });
      }, 400);
      return () => window.clearTimeout(t);
    }
    createdNewRef.current = true;
    void createAndAdopt();
  }, [
    scope,
    isNewRequest,
    authReady,
    isAuthenticated,
    activeJobIdRef,
    setErr,
  ]);
  return { commitJob };
}
