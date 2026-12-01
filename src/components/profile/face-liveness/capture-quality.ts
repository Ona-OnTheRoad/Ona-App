/**
 * Tier 3 selfie quality gate: pure checks on one analysed frame. The photo is
 * only taken when every check passes (see capture-step.ts). Prembly compares
 * the selfie with a small, frontal NIN photo, so gaze, open eyes and a level
 * head matter most. Thresholds live in constants.ts.
 */

import {
  BACKLIGHT_DIFF,
  EYE_BLINK_MAX,
  EYE_EAR_MIN,
  FACE_LUMA_BLOCK,
  FACE_LUMA_DIM,
  FRAME_MARGIN,
  GAZE_DOWN_MAX,
  GAZE_SIDE_MAX,
  IRIS_DOWN_MAX,
  POSE_MAX_PITCH_DEG,
  POSE_MAX_ROLL_DEG,
  POSE_MAX_YAW_DEG,
} from "./constants";
import { blendScore, eyeAspectRatio, headPose } from "./helpers";
import type { LivenessLm } from "./types";

export type QualityCode =
  | "no_face"
  | "multiple_faces"
  | "out_of_frame"
  | "head_pose"
  | "eyes_closed"
  | "gaze"
  | "too_dark";

export const QUALITY_MESSAGES: Record<QualityCode, string> = {
  no_face: "Put your face inside the oval",
  multiple_faces: "Only one face should be in view",
  out_of_frame: "Move back so your whole face is in the oval",
  head_pose: "Keep your head level and face the camera straight on",
  eyes_closed: "Open your eyes fully",
  gaze: "Look at the camera lens, not the screen",
  too_dark: "Your face is too dark. Face a window or a light",
};

export const HINT_DIM = "Tip: face a light for a clearer photo";
export const HINT_BACKLIT = "Tip: the light is behind you. Turn to face it";

type Shapes = { categoryName: string; score: number }[] | undefined;

export type FrameInput = {
  faces: LivenessLm[];
  shapes?: Shapes;
  matrix?: { data: Float32Array | number[] };
  /** Mean luma (0-255) of the face box and of the rest of the frame. */
  luma?: { face: number; background: number } | null;
  /** Frame height / width; landmark x and y are normalised separately. */
  aspect?: number;
};

export type QualityResult =
  | { ok: true; hint: string | null }
  | { ok: false; code: QualityCode; message: string; hint: string | null };

const DEG = 180 / Math.PI;

/** Roll (tilt toward a shoulder) in radians, same matrix reading as headPose. */
export function headRoll(matrix?: { data: Float32Array | number[] }): number {
  if (!matrix?.data || matrix.data.length < 16) return 0;
  return Math.atan2(Number(matrix.data[1]), Math.abs(Number(matrix.data[0])));
}

export function poseWithinLimits(matrix?: { data: Float32Array | number[] }): boolean {
  if (!matrix?.data || matrix.data.length < 16) return false;
  const { yaw, pitch } = headPose(matrix);
  return (
    Math.abs(pitch * DEG) <= POSE_MAX_PITCH_DEG &&
    Math.abs(yaw * DEG) <= POSE_MAX_YAW_DEG &&
    Math.abs(headRoll(matrix) * DEG) <= POSE_MAX_ROLL_DEG
  );
}

export function eyesOpen(face: LivenessLm, shapes: Shapes): boolean {
  const blink = (blendScore(shapes, "eyeBlinkLeft") + blendScore(shapes, "eyeBlinkRight")) / 2;
  return blink <= EYE_BLINK_MAX && eyeAspectRatio(face) >= EYE_EAR_MIN;
}

/**
 * Iris offset from the middle of the eye corners, as a fraction of eye width
 * (x and y in pixels via `aspect`). `down` > 0 means the iris sits low.
 * Null without iris landmarks (468 / 473 need the 478-point mesh).
 */
export function irisOffset(
  face: LivenessLm,
  aspect = 1,
): { down: number; side: number } | null {
  const eyes: [number, number, number][] = [
    [33, 133, 468],
    [362, 263, 473],
  ];
  let down = 0;
  let side = 0;
  for (const [a, b, i] of eyes) {
    const p = face[a];
    const q = face[b];
    const iris = face[i];
    if (!p || !q || !iris) return null;
    const width = Math.abs(q.x - p.x);
    if (width < 1e-6) return null;
    down += ((iris.y - (p.y + q.y) / 2) * aspect) / width;
    side += Math.abs(iris.x - (p.x + q.x) / 2) / width;
  }
  return { down: down / 2, side: side / 2 };
}

const meanPair = (shapes: Shapes, l: string, r: string) =>
  (blendScore(shapes, l) + blendScore(shapes, r)) / 2;

/** Looking down at the screen, or both eyes strongly to one side. */
export function gazeForward(face: LivenessLm, shapes: Shapes, aspect = 1): boolean {
  if (meanPair(shapes, "eyeLookDownLeft", "eyeLookDownRight") > GAZE_DOWN_MAX) return false;
  // Same side: one eye looks "in" while the other looks "out". Inward
  // convergence (both "in") is normal at phone distance and is not counted.
  if (
    meanPair(shapes, "eyeLookInLeft", "eyeLookOutRight") > GAZE_SIDE_MAX ||
    meanPair(shapes, "eyeLookOutLeft", "eyeLookInRight") > GAZE_SIDE_MAX
  ) {
    return false;
  }
  const iris = irisOffset(face, aspect);
  return !iris || iris.down <= IRIS_DOWN_MAX;
}

/** Live numbers for the ?livenessDebug=1 readout (no image data). */
export function frameMetrics(input: FrameInput): string {
  const face = input.faces[0];
  if (!face) return `faces 0`;
  const { yaw, pitch } = headPose(input.matrix);
  const iris = irisOffset(face, input.aspect ?? 1);
  const f = (n: number) => n.toFixed(2);
  const s = input.shapes;
  return [
    `faces ${input.faces.length}`,
    `pitch ${Math.round(pitch * DEG)} yaw ${Math.round(yaw * DEG)} roll ${Math.round(headRoll(input.matrix) * DEG)}`,
    `down ${f(meanPair(s, "eyeLookDownLeft", "eyeLookDownRight"))}`,
    `side ${f(meanPair(s, "eyeLookInLeft", "eyeLookOutRight"))}/${f(meanPair(s, "eyeLookOutLeft", "eyeLookInRight"))}`,
    iris ? `iris ${f(iris.down)}/${f(iris.side)}` : "iris -",
    `blink ${f(meanPair(s, "eyeBlinkLeft", "eyeBlinkRight"))} ear ${f(eyeAspectRatio(face))}`,
    input.luma ? `luma ${Math.round(input.luma.face)}/${Math.round(input.luma.background)}` : "luma -",
  ].join(" · ");
}

export function faceInFrame(face: LivenessLm): boolean {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const p of face) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }
  const lo = FRAME_MARGIN;
  const hi = 1 - FRAME_MARGIN;
  return minX >= lo && maxX <= hi && minY >= lo && maxY <= hi;
}

/** Normalised landmark box, for sampling brightness. */
export function faceBox(face: LivenessLm): { x0: number; y0: number; x1: number; y1: number } {
  const xs = face.map((p) => p.x);
  const ys = face.map((p) => p.y);
  return {
    x0: Math.max(0, Math.min(...xs)),
    y0: Math.max(0, Math.min(...ys)),
    x1: Math.min(1, Math.max(...xs)),
    y1: Math.min(1, Math.max(...ys)),
  };
}

/** Mean luma inside and outside a normalised box of an RGBA buffer. */
export function regionLuma(
  rgba: ArrayLike<number>,
  width: number,
  height: number,
  box: { x0: number; y0: number; x1: number; y1: number },
): { face: number; background: number } {
  const bx0 = Math.floor(box.x0 * width);
  const bx1 = Math.ceil(box.x1 * width);
  const by0 = Math.floor(box.y0 * height);
  const by1 = Math.ceil(box.y1 * height);
  let fSum = 0;
  let fN = 0;
  let bSum = 0;
  let bN = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const k = (y * width + x) * 4;
      const l = 0.299 * rgba[k]! + 0.587 * rgba[k + 1]! + 0.114 * rgba[k + 2]!;
      if (x >= bx0 && x < bx1 && y >= by0 && y < by1) {
        fSum += l;
        fN += 1;
      } else {
        bSum += l;
        bN += 1;
      }
    }
  }
  return { face: fN ? fSum / fN : 0, background: bN ? bSum / bN : 0 };
}

function lightingHint(luma: FrameInput["luma"]): string | null {
  if (!luma) return null;
  if (luma.background - luma.face > BACKLIGHT_DIFF) return HINT_BACKLIT;
  if (luma.face < FACE_LUMA_DIM) return HINT_DIM;
  return null;
}

/** First failing check wins, ordered so the message names the thing to fix first. */
export function evaluateFrame(input: FrameInput): QualityResult {
  const hint = lightingHint(input.luma);
  const fail = (code: QualityCode): QualityResult => ({
    ok: false,
    code,
    message: QUALITY_MESSAGES[code],
    hint,
  });
  const faces = input.faces.filter((f) => f.length >= 100);
  if (faces.length === 0) return fail("no_face");
  if (faces.length > 1) return fail("multiple_faces");
  const face = faces[0]!;
  if (!faceInFrame(face)) return fail("out_of_frame");
  if (!poseWithinLimits(input.matrix)) return fail("head_pose");
  if (!eyesOpen(face, input.shapes)) return fail("eyes_closed");
  if (!gazeForward(face, input.shapes, input.aspect ?? 1)) return fail("gaze");
  if (input.luma && input.luma.face < FACE_LUMA_BLOCK) return fail("too_dark");
  return { ok: true, hint };
}
