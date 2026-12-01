import { describe, expect, it } from "vitest";
import { CAPTURE_STABLE_MS, CAPTURE_TIMEOUT_MS } from "../constants";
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

  it("a failing frame resets the streak and shows that check's message", () => {
    const t = createCaptureTracker(0);
    t.update(100, ok);
    expect(t.update(400, gaze)).toEqual({ kind: "fix", message: gaze.message });
    expect(t.update(500, ok).kind).toBe("hold");
    expect(t.update(500 + CAPTURE_STABLE_MS - 1, ok).kind).toBe("hold");
    expect(t.update(500 + CAPTURE_STABLE_MS, ok).kind).toBe("capture");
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

  it("times out when passes never hold long enough", () => {
    const t = createCaptureTracker(0);
    let now = 0;
    while (now < CAPTURE_TIMEOUT_MS) {
      t.update(now, ok);
      t.update(now + 100, pose);
      now += 200;
    }
    expect(t.update(CAPTURE_TIMEOUT_MS + 1, ok).kind).toBe("timeout");
  });
});
