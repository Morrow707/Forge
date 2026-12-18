/**
 * RTMPose on the saved copy of a take, in the browser view (WKWebView on the phone): the model on
 * onnxruntime-web's WASM backend, the clip in a <video>, one crop at a time through a 192x256
 * canvas. Loaded on demand from use-av-body-tracking.ts, so neither onnxruntime nor the model
 * enters the app's first download. The numbers are made in third-skeleton.ts, which is pure.
 *
 * The <video> is handed the take's own blob URL, which is same-origin; it still asks for CORS, as
 * every video read into a canvas here does, so a URL from the API host passed in later cannot taint
 * the canvas (a-video-made-in-code-is-cross-origin.test.ts).
 */
import * as ort from "onnxruntime-web/wasm";
import {
  COCO_KEYPOINTS,
  RTMPOSE_INPUT_HEIGHT,
  RTMPOSE_INPUT_WIDTH,
  THIRD_SKELETON_MODEL_URL,
  decodeSimcc,
  drawRectangles,
  inputToClip,
  rgbaToInput,
  type Crop,
} from "./third-skeleton";

const WASM_BASE_PATH = "/onnxruntime-wasm/";
const CHANNELS = 3;
const BATCH = 1;
// A seek that never reports back is a read with nobody in it, never a hang.
const SEEK_TIMEOUT_MS = 2000;
const SAME_TIME_SECONDS = 1e-4;

let sessionPromise: Promise<ort.InferenceSession> | null = null;

/** The model, loaded once per app session. Rejects when it cannot load; the runner records why. */
export function loadRtmposeModel(): Promise<ort.InferenceSession> {
  if (!sessionPromise) {
    ort.env.wasm.wasmPaths = WASM_BASE_PATH;
    sessionPromise = ort.InferenceSession.create(THIRD_SKELETON_MODEL_URL, { executionProviders: ["wasm"] });
    // A failed load is tried again on the next take rather than remembered forever.
    sessionPromise.catch(() => {
      sessionPromise = null;
    });
  }
  return sessionPromise;
}

function seekTo(video: HTMLVideoElement, t: number): Promise<boolean> {
  if (Math.abs(video.currentTime - t) < SAME_TIME_SECONDS) return Promise.resolve(true);
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      video.removeEventListener("seeked", onSeeked);
      resolve(false);
    }, SEEK_TIMEOUT_MS);
    function onSeeked() {
      clearTimeout(timer);
      video.removeEventListener("seeked", onSeeked);
      resolve(true);
    }
    video.addEventListener("seeked", onSeeked);
    video.currentTime = t;
  });
}

export type RtmposeKeypoint = { name: string; x: number; y: number; score: number };

export type RtmposeReader = {
  clipWidth: number;
  clipHeight: number;
  duration: number;
  /** RTMPose on the crop at clip time `t`: keypoints on the clip's normalized picture, or null
   *  when the moment could not be read (a seek that failed, a crop off the picture). */
  readAt: (t: number, crop: Crop) => Promise<RtmposeKeypoint[] | null>;
  close: () => void;
};

export async function openRtmposeReader(url: string): Promise<RtmposeReader> {
  const session = await loadRtmposeModel();
  const video = document.createElement("video");
  video.crossOrigin = "anonymous";
  video.src = url;
  video.muted = true;
  video.playsInline = true;
  video.preload = "auto";
  const close = () => {
    video.pause();
    video.removeAttribute("src");
    video.load();
  };
  try {
    await new Promise<void>((resolve, reject) => {
      video.addEventListener("loadedmetadata", () => resolve(), { once: true });
      video.addEventListener("error", () => reject(new Error("Could not load the clip for RTMPose.")), { once: true });
    });
    const clipWidth = video.videoWidth;
    const clipHeight = video.videoHeight;
    const canvas = document.createElement("canvas");
    canvas.width = RTMPOSE_INPUT_WIDTH;
    canvas.height = RTMPOSE_INPUT_HEIGHT;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) throw new Error("No 2D canvas for RTMPose.");
    const inputName = session.inputNames[0];
    const [xName, yName] = session.outputNames;
    const readAt = async (t: number, crop: Crop): Promise<RtmposeKeypoint[] | null> => {
      const rect = drawRectangles(crop, clipWidth, clipHeight);
      if (!rect) return null;
      if (!(await seekTo(video, Math.max(0, Math.min(t, video.duration || t))))) return null;
      ctx.fillStyle = "#000";
      ctx.fillRect(0, 0, RTMPOSE_INPUT_WIDTH, RTMPOSE_INPUT_HEIGHT);
      ctx.drawImage(video, rect.sx, rect.sy, rect.sw, rect.sh, rect.dx, rect.dy, rect.dw, rect.dh);
      const pixels = ctx.getImageData(0, 0, RTMPOSE_INPUT_WIDTH, RTMPOSE_INPUT_HEIGHT).data;
      const tensor = new ort.Tensor("float32", rgbaToInput(pixels, RTMPOSE_INPUT_WIDTH, RTMPOSE_INPUT_HEIGHT), [
        BATCH, CHANNELS, RTMPOSE_INPUT_HEIGHT, RTMPOSE_INPUT_WIDTH,
      ]);
      const out = await session.run({ [inputName]: tensor });
      const decoded = decodeSimcc(out[xName].data as Float32Array, out[yName].data as Float32Array, COCO_KEYPOINTS.length);
      return decoded.map((k, i) => {
        const p = k.x < 0 ? { x: -1, y: -1 } : inputToClip(k, crop, clipWidth, clipHeight);
        return { name: COCO_KEYPOINTS[i], x: p.x, y: p.y, score: k.score };
      });
    };
    return { clipWidth, clipHeight, duration: Number.isFinite(video.duration) ? video.duration : 0, readAt, close };
  } catch (err) {
    close();
    throw err;
  }
}
