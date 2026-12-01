import { useEffect, useRef } from "react";
import { createCaptureTick, type CaptureTickDeps } from "./capture-step";

/**
 * Runs the Tier 3 photo step while `active`. Callbacks are read through a
 * ref so a re-render does not restart the step (and its timeout).
 */
export function useCaptureStep({
  active,
  ...deps
}: CaptureTickDeps & { active: boolean }) {
  const depsRef = useRef(deps);
  depsRef.current = deps;

  useEffect(() => {
    if (!active) return;
    const { videoRef, landmarkerRef, rafRef, runningRef } = depsRef.current;
    runningRef.current = true;
    const tick = createCaptureTick({
      videoRef,
      landmarkerRef,
      rafRef,
      runningRef,
      setFeedback: (s) => depsRef.current.setFeedback(s),
      setHint: (s) => depsRef.current.setHint(s),
      onCaptured: (selfie) => depsRef.current.onCaptured(selfie),
      onTimeout: (message) => depsRef.current.onTimeout(message),
    });
    rafRef.current = requestAnimationFrame(tick);
    return () => {
      runningRef.current = false;
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
  }, [active]);
}
