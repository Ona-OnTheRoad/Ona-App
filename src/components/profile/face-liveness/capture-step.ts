/**
 * Tier 3 final photo step. Runs after the movement challenges so the selfie
 * is never a frame of a nod, turn or downward tilt. The photo is taken only
 * after every quality check has passed for CAPTURE_STABLE_MS in a row.
 */

import type { RefObject } from "react";
import { CAPTURE_STABLE_MS, CAPTURE_TIMEOUT_MS } from "./constants";
import {
  evaluateFrame,
  faceBox,
  QUALITY_MESSAGES,
  regionLuma,
  type QualityCode,
  type QualityResult,
} from "./capture-quality";
import { captureSelfie } from "./submit-selfie";
import type { FaceLandmarkerInstance } from "./types";

export type CaptureDecision =
  | { kind: "hold"; message: string }
  | { kind: "fix"; message: string }
  | { kind: "capture" }
  | { kind: "timeout"; message: string };

const HOLD_MESSAGE = "Hold still…";

/** Pure streak/timeout logic, separate from the camera for tests. */
export function createCaptureTracker(startedAt: number) {
  let streakStart: number | null = null;
  const fails = new Map<QualityCode, number>();

  const dominant = (): string => {
    let best: QualityCode = "no_face";
    let n = -1;
    for (const [code, count] of fails) {
      if (count > n) {
        best = code;
        n = count;
      }
    }
    return `We couldn't take a clear photo. ${QUALITY_MESSAGES[best]}.`;
  };

  return {
    update(now: number, q: QualityResult): CaptureDecision {
      if (q.ok) {
        streakStart ??= now;
        if (now - streakStart >= CAPTURE_STABLE_MS) return { kind: "capture" };
      } else {
        streakStart = null;
        fails.set(q.code, (fails.get(q.code) ?? 0) + 1);
      }
      if (now - startedAt > CAPTURE_TIMEOUT_MS) {
        return { kind: "timeout", message: dominant() };
      }
      return q.ok
        ? { kind: "hold", message: HOLD_MESSAGE }
        : { kind: "fix", message: q.message };
    },
  };
}

export type CaptureTickDeps = {
  videoRef: RefObject<HTMLVideoElement | null>;
  landmarkerRef: RefObject<FaceLandmarkerInstance | null>;
  rafRef: RefObject<number>;
  runningRef: RefObject<boolean>;
  setFeedback: (s: string) => void;
  setHint: (s: string | null) => void;
  onCaptured: (selfie: string) => void;
  onTimeout: (message: string) => void;
};

/** Sample face/background brightness every few frames on a small canvas. */
const LUMA_EVERY = 6;
const LUMA_WIDTH = 64;

export function createCaptureTick(deps: CaptureTickDeps) {
  const { videoRef, landmarkerRef, rafRef, runningRef } = deps;
  const tracker = createCaptureTracker(performance.now());
  let frame = 0;
  let luma: { face: number; background: number } | null = null;
  let canvas: HTMLCanvasElement | null = null;
  let lastFeedback = "";
  let lastHint: string | null = null;

  const sampleLuma = (video: HTMLVideoElement, box: ReturnType<typeof faceBox>) => {
    canvas ??= document.createElement("canvas");
    const w = LUMA_WIDTH;
    const h = Math.max(1, Math.round((video.videoHeight / video.videoWidth) * w));
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, w, h);
    luma = regionLuma(ctx.getImageData(0, 0, w, h).data, w, h, box);
  };

  const tick = () => {
    if (!runningRef.current) return;
    const video = videoRef.current;
    const lm = landmarkerRef.current;
    if (!video || !lm || video.readyState < 2 || !video.videoWidth) {
      rafRef.current = requestAnimationFrame(tick);
      return;
    }
    const now = performance.now();
    let result;
    try {
      result = lm.detectForVideo(video, now);
    } catch {
      rafRef.current = requestAnimationFrame(tick);
      return;
    }
    const faces = result.faceLandmarks || [];
    frame += 1;
    if (faces.length === 1 && faces[0]!.length >= 100 && frame % LUMA_EVERY === 1) {
      try {
        sampleLuma(video, faceBox(faces[0]!));
      } catch {
        luma = null;
      }
    }
    const q = evaluateFrame({
      faces,
      shapes: result.faceBlendshapes?.[0]?.categories,
      matrix: result.facialTransformationMatrixes?.[0],
      luma,
      aspect: video.videoHeight / video.videoWidth,
    });
    if (q.hint !== lastHint) {
      lastHint = q.hint;
      deps.setHint(q.hint);
    }
    const d = tracker.update(now, q);
    if (d.kind === "capture") {
      runningRef.current = false;
      const selfie = captureSelfie(video);
      if (selfie) deps.onCaptured(selfie);
      else deps.onTimeout("Could not take the photo. Please try again.");
      return;
    }
    if (d.kind === "timeout") {
      runningRef.current = false;
      deps.onTimeout(d.message);
      return;
    }
    if (d.message !== lastFeedback) {
      lastFeedback = d.message;
      deps.setFeedback(d.message);
    }
    rafRef.current = requestAnimationFrame(tick);
  };
  return tick;
}
