import type { Challenge } from "./types";

export const CHALLENGE_POOL: Challenge[] = [
  { id: "blink", label: "Blink both eyes clearly", feedbackOk: "Good blink" },
  { id: "smile", label: "Smile naturally", feedbackOk: "Nice smile" },
  {
    id: "turn_left",
    label: "Slowly turn your head left",
    feedbackOk: "Left turn OK",
  },
  {
    id: "turn_right",
    label: "Slowly turn your head right",
    feedbackOk: "Right turn OK",
  },
  { id: "nod", label: "Nod your head once", feedbackOk: "Nod detected" },
  { id: "look_up", label: "Tilt your head up", feedbackOk: "Look up OK" },
  { id: "look_down", label: "Tilt your head down", feedbackOk: "Look down OK" },
];

/** Challenges per session short session, low data */
export const SESSION_LEN = 3;
export const STEP_MS = 2200;
export const SESSION_TARGET_MS = SESSION_LEN * STEP_MS; // ~6.6s in 5-8s band

/** The camera still runs at 720p for the face checks; only the upload shrinks. */
export const CAMERA_IDEAL_WIDTH = 1280;
export const CAMERA_IDEAL_HEIGHT = 720;

/**
 * Selfie upload size. Prembly evidence (2026-12-01): a 480×640, ~82 KB
 * selfie passed (00, 99.99%); every 720p+ upload of 165–334 KB came back
 * 02 / 0.00, clean frontal shots included. Prembly documents no maximum.
 * Longest side at most 640px (aspect kept, full frame, no crop); JPEG from
 * 0.8, stepping down until it fits under the byte target.
 */
export const SELFIE_MAX_SIDE = 640;
export const SELFIE_TARGET_BYTES = 100_000;
export const SELFIE_JPEG_QUALITIES: readonly number[] = [0.8, 0.7, 0.6, 0.5];

export const CAMERA_VIDEO_CONSTRAINTS: MediaTrackConstraints = {
  facingMode: "user",
  width: { ideal: CAMERA_IDEAL_WIDTH },
  height: { ideal: CAMERA_IDEAL_HEIGHT },
  frameRate: { ideal: 24, max: 30 },
};

export const WASM_CDN =
  "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm";
export const MODEL_URL =
  "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task";

/** Two so a second face in view can be refused; challenges still use the first. */
export const LANDMARKER_NUM_FACES = 2;

/**
 * Final Tier 3 photo step (after the challenges). Estimates until tuned on
 * phones (review guide selfie-capture-quality H1).
 */
export const CAPTURE_STABLE_MS = 500;
export const CAPTURE_TIMEOUT_MS = 12_000;
/** Head pose limits, degrees. */
export const POSE_MAX_PITCH_DEG = 12;
export const POSE_MAX_YAW_DEG = 12;
export const POSE_MAX_ROLL_DEG = 10;
/** Eyes: mean eyeBlink score above this, or eye aspect ratio below, is "not open". */
export const EYE_BLINK_MAX = 0.4;
export const EYE_EAR_MIN = 0.19;
/**
 * Gaze. Only a clear look DOWN (at the screen) blocks: that is the failure
 * that ruins the match. Up-gaze is not checked, and eyes turned slightly
 * inward (normal when focusing on a phone ~30 cm away) must not block, so
 * sideways only counts when both eyes look strongly the same way.
 * Owner device test 2026-12-01: the first limits (0.35, iris 0.12/0.15)
 * refused a straight look at the lens.
 */
export const GAZE_DOWN_MAX = 0.55;
export const GAZE_SIDE_MAX = 0.6;
/** Iris below the eye-corner line, as a fraction of eye width (strong only). */
export const IRIS_DOWN_MAX = 0.2;
/** A failing check must last this long before it resets the capture streak. */
export const CAPTURE_FAIL_GRACE_MS = 250;
/** Landmark box must stay this far inside the frame (normalised). */
export const FRAME_MARGIN = 0.02;
/** Face luma (0-255): below BLOCK refuses; below DIM or backlit only hints. */
export const FACE_LUMA_BLOCK = 45;
export const FACE_LUMA_DIM = 90;
export const BACKLIGHT_DIFF = 50;

export const CAPTURE_PROMPT = "Look straight at the camera lens";
export const CAPTURE_TIPS: readonly string[] = [
  "Look at the camera lens, not the screen",
  "Hold the phone at eye level, head level",
  "Face a window or light",
  "Keep brows and eyes uncovered (headwraps and hijabs are fine)",
];
