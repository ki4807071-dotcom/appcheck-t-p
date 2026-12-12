import {
  FilesetResolver,
  PoseLandmarker,
  type NormalizedLandmark,
} from "@mediapipe/tasks-vision";

export type PoseResult = {
  angle: number | null;
  landmarks: NormalizedLandmark[] | null;
  good: boolean;
  error: "high" | "sag" | "visibility" | null;
};

let landmarkerPromise: Promise<PoseLandmarker> | undefined;
const MEDIAPIPE_VERSION = "0.10.35";

function errorText(error: unknown) {
  if (error instanceof Error) return `${error.name}: ${error.message}`;
  if (typeof error === "string") return error;
  if (error instanceof Event) {
    const target = error.target;
    const url = target instanceof HTMLScriptElement
      ? target.src
      : target instanceof HTMLLinkElement
        ? target.href
        : "";
    return `Browser ${error.type} event${url ? ` for ${url}` : ""}`;
  }
  try {
    return JSON.stringify(error) ?? String(error);
  } catch {
    return String(error);
  }
}

async function createPoseLandmarker() {
  const vision = await FilesetResolver.forVisionTasks(
    `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MEDIAPIPE_VERSION}/wasm`,
  );
  const options = {
    baseOptions: {
      modelAssetPath:
        "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task",
    },
    runningMode: "VIDEO" as const,
    numPoses: 1,
  };
  try {
    return await PoseLandmarker.createFromOptions(vision, {
      ...options,
      baseOptions: { ...options.baseOptions, delegate: "GPU" },
    });
  } catch (gpuError) {
    console.warn("GPU pose delegate unavailable; falling back to CPU", gpuError);
    try {
      return await PoseLandmarker.createFromOptions(vision, {
        ...options,
        baseOptions: { ...options.baseOptions, delegate: "CPU" },
      });
    } catch (cpuError) {
      throw new Error(
        `Pose tracker initialization failed. GPU: ${errorText(gpuError)}; CPU: ${errorText(cpuError)}`,
        { cause: cpuError },
      );
    }
  }
}

export function getPoseLandmarker() {
  if (!landmarkerPromise) {
    landmarkerPromise = createPoseLandmarker().catch((error: unknown) => {
      landmarkerPromise = undefined;
      throw error;
    });
  }
  return landmarkerPromise;
}

function angleAtHip(a: NormalizedLandmark, b: NormalizedLandmark, c: NormalizedLandmark) {
  // The vectors from the hip vertex point toward shoulder (BA) and knee (BC).
  const ba = { x: a.x - b.x, y: a.y - b.y };
  const bc = { x: c.x - b.x, y: c.y - b.y };
  const dot = ba.x * bc.x + ba.y * bc.y;
  const lengths = Math.hypot(ba.x, ba.y) * Math.hypot(bc.x, bc.y);
  if (lengths === 0) return null;
  const cosine = Math.max(-1, Math.min(1, dot / lengths));
  return (Math.acos(cosine) * 180) / Math.PI;
}

export function analyzePose(poses: NormalizedLandmark[][]): PoseResult {
  const landmarks = poses[0];
  if (!landmarks) return { angle: null, landmarks: null, good: false, error: "visibility" };

  // Pick the visible side, so a partially occluded far side does not cause flicker.
  const leftScore = [11, 13, 23, 25, 27].reduce(
    (sum, index) => sum + (landmarks[index]?.visibility ?? 0),
    0,
  );
  const rightScore = [12, 14, 24, 26, 28].reduce(
    (sum, index) => sum + (landmarks[index]?.visibility ?? 0),
    0,
  );
  const side = leftScore >= rightScore ? [11, 13, 23, 25, 27] : [12, 14, 24, 26, 28];
  const [shoulderIndex, elbowIndex, hipIndex, kneeIndex, ankleIndex] = side;
  const shoulder = landmarks[shoulderIndex];
  const elbow = landmarks[elbowIndex];
  const hip = landmarks[hipIndex];
  const knee = landmarks[kneeIndex];
  const ankle = landmarks[ankleIndex];

  if (
    !shoulder ||
    !hip ||
    !knee ||
    [shoulder, hip, knee].some((point) => (point.visibility ?? 0) < 0.6)
  ) {
    return { angle: null, landmarks, good: false, error: "visibility" };
  }

  const angle = angleAtHip(shoulder, hip, knee);
  if (angle === null) return { angle: null, landmarks, good: false, error: "visibility" };

  // Elbow below shoulder and an extended leg help reject non-plank poses.
  const forearmPlank =
    !!elbow &&
    !!ankle &&
    (elbow.visibility ?? 0) > 0.45 &&
    (ankle.visibility ?? 0) > 0.45 &&
    elbow.y > shoulder.y - 0.12 &&
    Math.hypot(knee.x - ankle.x, knee.y - ankle.y) > 0.04;
  if (!forearmPlank) {
    return { angle, landmarks, good: false, error: "visibility" };
  }
  if (angle >= 160 && angle <= 180) return { angle, landmarks, good: true, error: null };
  if (angle < 145) return { angle, landmarks, good: false, error: "high" };
  if (angle < 160) return { angle, landmarks, good: false, error: "sag" };
  return { angle, landmarks, good: false, error: "sag" };
}
