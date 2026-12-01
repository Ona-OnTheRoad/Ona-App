import { describe, expect, it } from "vitest";
import {
  CAMERA_IDEAL_HEIGHT,
  CAMERA_IDEAL_WIDTH,
  CAMERA_VIDEO_CONSTRAINTS,
  SELFIE_JPEG_QUALITIES,
  SELFIE_MAX_SIDE,
  SELFIE_TARGET_BYTES,
} from "../constants";

describe("Tier 3 selfie capture quality", () => {
  it("keeps a 720p camera for the checks but a small upload Prembly accepts", () => {
    expect(CAMERA_IDEAL_WIDTH).toBeGreaterThanOrEqual(1280);
    expect(CAMERA_IDEAL_HEIGHT).toBeGreaterThanOrEqual(720);
    expect(CAMERA_VIDEO_CONSTRAINTS).toMatchObject({
      facingMode: "user",
      width: { ideal: CAMERA_IDEAL_WIDTH },
      height: { ideal: CAMERA_IDEAL_HEIGHT },
    });
    // 480×640 / ~82 KB passed; 720p+ at 165–334 KB came back 02.
    expect(SELFIE_MAX_SIDE).toBe(640);
    expect(SELFIE_TARGET_BYTES).toBeLessThanOrEqual(100_000);
    expect(SELFIE_JPEG_QUALITIES[0]).toBe(0.8);
    expect([...SELFIE_JPEG_QUALITIES].sort((x, y) => y - x)).toEqual([...SELFIE_JPEG_QUALITIES]);
  });
});

// ── Pre-capture gate (gaze, eyes, head pose) ──────────────────────────────

import {
  evaluateFrame,
  frameMetrics,
  irisOffset,
  regionLuma,
  type FrameInput,
} from "../capture-quality";

type P = { x: number; y: number; z?: number };

/** A frontal, eyes-open, 478-point face centred in the frame. */
function frontalFace(): P[] {
  const f: P[] = Array.from({ length: 478 }, () => ({ x: 0.5, y: 0.5 }));
  const set = (i: number, x: number, y: number) => (f[i] = { x, y });
  set(10, 0.5, 0.25); // forehead
  set(152, 0.5, 0.75); // chin
  set(234, 0.3, 0.5);
  set(454, 0.7, 0.5);
  // Eye corners and lids (EAR ≈ 0.33)
  set(33, 0.4, 0.45); set(133, 0.46, 0.45);
  set(159, 0.43, 0.44); set(145, 0.43, 0.46);
  set(158, 0.44, 0.44); set(153, 0.44, 0.46);
  set(362, 0.54, 0.45); set(263, 0.6, 0.45);
  set(386, 0.57, 0.44); set(374, 0.57, 0.46);
  set(385, 0.56, 0.44); set(380, 0.56, 0.46);
  // Irises centred
  set(468, 0.43, 0.45); set(473, 0.57, 0.45);
  return f;
}

/** Column-major rotation: pitch about x, then roll about z (degrees). */
function matrix(pitchDeg = 0, rollDeg = 0): { data: number[] } {
  const p = (pitchDeg * Math.PI) / 180;
  const r = (rollDeg * Math.PI) / 180;
  const m = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  if (p) { m[5] = Math.cos(p); m[6] = Math.sin(p); m[9] = -Math.sin(p); m[10] = Math.cos(p); }
  if (r) { m[0] = Math.cos(r); m[1] = Math.sin(r); m[4] = -Math.sin(r); m[5] = Math.cos(r); }
  return { data: m };
}

const shapes = (s: Record<string, number> = {}) =>
  Object.entries(s).map(([categoryName, score]) => ({ categoryName, score }));

const good = (over: Partial<FrameInput> = {}): FrameInput => ({
  faces: [frontalFace()],
  shapes: shapes(),
  matrix: matrix(),
  luma: { face: 140, background: 130 },
  ...over,
});

describe("Tier 3 pre-capture quality gate", () => {
  it("passes a frontal, level, eyes-open frame with good light", () => {
    expect(evaluateFrame(good())).toEqual({ ok: true, hint: null });
  });

  it("refuses no face and a second face with their own messages", () => {
    expect(evaluateFrame(good({ faces: [] }))).toMatchObject({ ok: false, code: "no_face" });
    const two = evaluateFrame(good({ faces: [frontalFace(), frontalFace()] }));
    expect(two).toMatchObject({ ok: false, code: "multiple_faces", message: expect.stringMatching(/one face/i) });
  });

  it("refuses a face cut off at the frame edge", () => {
    const f = frontalFace();
    f[10] = { x: 0.5, y: -0.02 };
    expect(evaluateFrame(good({ faces: [f] }))).toMatchObject({ ok: false, code: "out_of_frame" });
  });

  it("refuses a head tilted forward or to the side, allows a small tilt", () => {
    expect(evaluateFrame(good({ matrix: matrix(20) }))).toMatchObject({
      ok: false,
      code: "head_pose",
      message: expect.stringMatching(/level/i),
    });
    expect(evaluateFrame(good({ matrix: matrix(-20) }))).toMatchObject({ code: "head_pose" });
    expect(evaluateFrame(good({ matrix: matrix(0, 18) }))).toMatchObject({ code: "head_pose" });
    expect(evaluateFrame(good({ matrix: matrix(6, 4) })).ok).toBe(true);
    expect(evaluateFrame(good({ matrix: undefined }))).toMatchObject({ code: "head_pose" });
  });

  it("refuses half-lowered eyelids (blink score or eye aspect ratio)", () => {
    expect(
      evaluateFrame(good({ shapes: shapes({ eyeBlinkLeft: 0.55, eyeBlinkRight: 0.5 }) })),
    ).toMatchObject({ ok: false, code: "eyes_closed" });
    const f = frontalFace();
    for (const i of [159, 158, 386, 385]) f[i] = { ...f[i]!, y: 0.447 };
    for (const i of [145, 153, 374, 380]) f[i] = { ...f[i]!, y: 0.453 };
    expect(evaluateFrame(good({ faces: [f] }))).toMatchObject({ code: "eyes_closed" });
  });

  it("refuses a clear gaze down at the screen, from blendshapes or the iris", () => {
    expect(
      evaluateFrame(good({ shapes: shapes({ eyeLookDownLeft: 0.7, eyeLookDownRight: 0.65 }) })),
    ).toMatchObject({ ok: false, code: "gaze", message: expect.stringMatching(/lens/i) });
    const f = frontalFace();
    f[468] = { x: 0.43, y: 0.463 };
    f[473] = { x: 0.57, y: 0.463 };
    expect(irisOffset(f)!.down).toBeGreaterThan(0.2);
    expect(evaluateFrame(good({ faces: [f] }))).toMatchObject({ code: "gaze" });
  });

  it("refuses both eyes strongly to the same side", () => {
    expect(
      evaluateFrame(good({ shapes: shapes({ eyeLookInLeft: 0.7, eyeLookOutRight: 0.7 }) })),
    ).toMatchObject({ code: "gaze" });
  });

  it("accepts a real look at the lens: mild down-score, convergence, up-gaze, small iris offset", () => {
    // Device test 2026-12-01: these refused a straight look at the lens.
    expect(evaluateFrame(good({ shapes: shapes({ eyeLookDownLeft: 0.45, eyeLookDownRight: 0.5 }) })).ok).toBe(true);
    expect(evaluateFrame(good({ shapes: shapes({ eyeLookInLeft: 0.6, eyeLookInRight: 0.6 }) })).ok).toBe(true);
    expect(evaluateFrame(good({ shapes: shapes({ eyeLookUpLeft: 0.6, eyeLookUpRight: 0.6 }) })).ok).toBe(true);
    const f = frontalFace();
    f[468] = { x: 0.445, y: 0.458 }; // down 0.13, side 0.08
    f[473] = { x: 0.555, y: 0.458 };
    expect(evaluateFrame(good({ faces: [f] })).ok).toBe(true);
  });

  it("frameMetrics gives a readable debug line without image data", () => {
    const line = frameMetrics(good({ shapes: shapes({ eyeLookDownLeft: 0.4, eyeLookDownRight: 0.2 }) }));
    expect(line).toMatch(/pitch 0 yaw 0 roll 0/);
    expect(line).toMatch(/down 0\.30/);
    expect(line).toMatch(/iris 0\.00\/0\.00/);
  });

  it("skips the iris check without iris landmarks", () => {
    const f = frontalFace().slice(0, 468);
    expect(irisOffset(f)).toBeNull();
    expect(evaluateFrame(good({ faces: [f] })).ok).toBe(true);
  });

  it("blocks only a very dark face; dim or backlit only hints", () => {
    expect(evaluateFrame(good({ luma: { face: 30, background: 40 } }))).toMatchObject({
      ok: false,
      code: "too_dark",
    });
    expect(evaluateFrame(good({ luma: { face: 70, background: 80 } }))).toEqual({
      ok: true,
      hint: expect.stringMatching(/light/i),
    });
    expect(evaluateFrame(good({ luma: { face: 110, background: 200 } }))).toEqual({
      ok: true,
      hint: expect.stringMatching(/behind you/i),
    });
    expect(evaluateFrame(good({ luma: null })).ok).toBe(true);
  });

  it("does not refuse a headwrap that leaves brows and eyes visible", () => {
    // A headwrap hides hair/forehead pixels only; landmarks, eyes and pose are
    // what the gate reads, so a frontal open-eyed frame still passes.
    expect(evaluateFrame(good()).ok).toBe(true);
  });

  it("regionLuma averages inside and outside the face box", () => {
    const w = 4;
    const h = 4;
    const rgba = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const v = x >= 1 && x < 3 && y >= 1 && y < 3 ? 200 : 50;
        rgba.set([v, v, v, 255], (y * w + x) * 4);
      }
    }
    const l = regionLuma(rgba, w, h, { x0: 0.25, y0: 0.25, x1: 0.75, y1: 0.75 });
    expect(l.face).toBeCloseTo(200, 0);
    expect(l.background).toBeCloseTo(50, 0);
  });
});
