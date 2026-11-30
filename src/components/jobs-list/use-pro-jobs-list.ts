import type { JobTrigger } from "@/lib/jobs/diagnostics/types";
import { useCallback, useEffect, useState } from "react";
import { apiListJobs } from "@/lib/jobs/client";
import type { JobRecord } from "@/lib/jobs/types";
import { isProOwnedJob, partitionProJobs } from "./partition-pro-jobs";

/** Menu → Jobs: Ongoing (live) + Past for the signed-in Service Pro. */
export function useProJobsList(backendUserId: string | null | undefined) {
  const [ongoing, setOngoing] = useState<JobRecord[]>([]);
  const [past, setPast] = useState<JobRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(
    async (trigger: JobTrigger = "action") => {
      if (!backendUserId) {
        setOngoing([]);
        setPast([]);
        setLoading(false);
        return;
      }
      const res = await apiListJobs(backendUserId, "repair_pro", {
        diagnostic: { source: "past-jobs", trigger },
      });
      if (!res.ok) {
        setErr(res.message);
        setOngoing([]);
        setPast([]);
        setLoading(false);
        return;
      }
      const mine = res.data.jobs.filter((j) =>
        isProOwnedJob(j, backendUserId),
      );
      const next = partitionProJobs(mine);
      setOngoing(next.ongoing);
      setPast(next.past);
      setErr(null);
      setLoading(false);
    },
    [backendUserId],
  );

  useEffect(() => {
    void load("initial");
    const t = window.setInterval(() => {
      if (document.hidden) return;
      void load("interval");
    }, 120_000);
    const onVis = () => {
      if (document.visibilityState === "visible") void load("visibility");
    };
    document.addEventListener("visibilitychange", onVis);
    return () => {
      window.clearInterval(t);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [load]);

  return { ongoing, past, loading, err };
}

/** Past-only shape for older callers. Prefer useProJobsList. */
export function useProPastJobs(backendUserId: string | null | undefined) {
  const { past, loading, err } = useProJobsList(backendUserId);
  return { past, loading, err };
}
