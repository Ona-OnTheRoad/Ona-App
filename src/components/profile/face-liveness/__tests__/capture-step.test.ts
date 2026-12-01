import { describe, expect, it } from "vitest";
import { CAPTURE_FAIL_GRACE_MS, CAPTURE_STABLE_MS, CAPTURE_TIMEOUT_MS } from "../constants";
import { createCaptureTracker } from "../capture-step";
import type { QualityResult } from "../capture-quality";

const ok: QualityResult = { ok: true, hint: null };
const gaze: QualityResult = {
  ok: false,
  code: "gaze",
  message: "Look at the camera lens, not the screen",
  hint: null,
};
const pose: QualityResult = {
  ok: false,
  code: "head_pose",
  message: "Keep your head level and face the camera straight on",
  hint: null,
};

describe("Tier 3 capture step tracker", () => {
  it("captures only after an unbroken pass streak of CAPTURE_STABLE_MS", () => {
    const t = createCaptureTracker(0);
    expect(t.update(100, ok).kind).toBe("hold");
    expect(t.update(100 + CAPTURE_STABLE_MS - 1, ok).kind).toBe("hold");
    expect(t.update(100 + CAPTURE_STABLE_MS, ok).kind).toBe("capture");
  });

  it("a brief failing flicker does not restart the countdown", () => {
    const t = createCaptureTracker(0);
    t.update(100, ok);
    expect(t.update(300, gaze)).toEqual({ kind: "hold", message: "Hold still…" });
    expect(t.update(300 + CAPTURE_FAIL_GRACE_MS - 1, gaze).kind).toBe("hold");
    expect(t.update(100 + CAPTURE_STABLE_MS, ok).kind).toBe("capture");
  });

  it("a sustained failure resets the streak and shows that check's message", () => {
    const t = createCaptureTracker(0);
    t.update(100, ok);
    t.update(300, gaze);
    expect(t.update(300 + CAPTURE_FAIL_GRACE_MS, gaze)).toEqual({ kind: "fix", message: gaze.message });
    const back = 300 + CAPTURE_FAIL_GRACE_MS + 10;
    expect(t.update(back, ok).kind).toBe("hold");
    expect(t.update(back + CAPTURE_STABLE_MS - 1, ok).kind).toBe("hold");
    expect(t.update(back + CAPTURE_STABLE_MS, ok).kind).toBe("capture");
  });

  it("never captures on a failing frame, even inside the grace", () => {
    const t = createCaptureTracker(0);
    t.update(0, ok);
    expect(t.update(CAPTURE_STABLE_MS + 50, gaze).kind).toBe("hold");
  });

  it("shows the fix message straight away when there is no streak yet", () => {
    const t = createCaptureTracker(0);
    expect(t.update(50, gaze)).toEqual({ kind: "fix", message: gaze.message });
  });

  it("times out naming the check that failed most", () => {
    const t = createCaptureTracker(0);
    t.update(100, pose);
    t.update(200, gaze);
    t.update(300, gaze);
    const d = t.update(CAPTURE_TIMEOUT_MS + 1, gaze);
    expect(d.kind).toBe("timeout");
    expect(d.kind === "timeout" && d.message).toMatch(/camera lens/);
  });

  it("times out when sustained failures keep breaking the streak", () => {
    const t = createCaptureTracker(0);
    let now = 0;
    while (now < CAPTURE_TIMEOUT_MS) {
      t.update(now, ok);
      t.update(now + 100, pose);
      t.update(now + 100 + CAPTURE_FAIL_GRACE_MS, pose);
      now += 100 + CAPTURE_FAIL_GRACE_MS + 50;
    }
    expect(t.update(CAPTURE_TIMEOUT_MS + 1, ok).kind).toBe("timeout");
  });
});
