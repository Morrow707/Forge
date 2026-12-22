/**
 * The plate reader on the saved copy of a take, in the browser view (WKWebView on the phone): the
 * equipment detector on onnxruntime-web's WASM backend, the clip in a <video>, one square region
 * of the picture at a time through a canvas. Loaded on demand from use-av-body-tracking.ts, so
 * neither onnxruntime nor the model enters the app's first download. The boxes are turned into a
 * bar path in plate-ruler.ts, which is pure.
 *
 * WHY IT EXISTS (2026-12-20): on the phone the detector runs only on searches and Vision's tracker
 * follows the box between them, loosely, and one plate per frame is kept. Read on every frame, the
 * detector's own box is tight to the plate, and the plate's own height is the ruler.
 *
 * The <video> is handed the take's own blob URL, which is same-origin; it still asks for CORS, as
 * every video read into a canvas here does (a-video-made-in-code-is-cross-origin.test.ts).
 */
import * as ort from "onnxruntime-web/wasm";
import { decodePlateBoxes, type PlateBox } from "./plate-ruler";

export const PLATE_READER_MODEL = "forge-equipment-detector-v3-5-yolov8n";
export const PLATE_READER_MODEL_URL = "/models/plate-reader.onnx";
/** The model's class order (client/public/models/README-plate-reader.md). */
export const PLATE_READER_CLASSES = [
  "barbell", "baseball", "dumbbell", "golf_ball", "kettlebell", "med_ball", "plate", "tennis_ball",
] as const;
export const PLATE_CLASS_INDEX = PLATE_READER_CLASSES.indexOf("plate");

const WASM_BASE_PATH = "/onnxruntime-wasm/";
const CHANNELS = 3;
const RGBA = 4;
const BATCH = 1;
const BYTE_MAX = 255;
// A seek that never reports back is a read with no plate in it, never a hang.
const SEEK_TIMEOUT_MS = 2000;
const SAME_TIME_SECONDS = 1e-4;
// YOLO's letterbox grey, for the part of a region that lies off the picture.
const PAD_FILL = "#727272";

let sessionPromise: Promise<ort.InferenceSession> | null = null;

async function createSession(): Promise<ort.InferenceSession> {
  try {
    return await ort.InferenceSession.create(PLATE_READER_MODEL_URL, { executionProviders: ["wasm"] });
  } catch (err) {
    // A failed load is tried again on the next take rather than remembered forever.
    sessionPromise = null;
    throw err;
  }
}

/** The model, loaded once per app session. Rejects when it cannot load; the runner records why. */
export function loadPlateReaderModel(): Promise<ort.InferenceSession> {
  if (!sessionPromise) {
    ort.env.wasm.wasmPaths = WASM_BASE_PATH;
    sessionPromise = createSession();
  }
  return sessionPromise;
}

/** RGBA canvas pixels to the model's planar RGB, 0 to 1. */
export function rgbaToPlanar(rgba: Uint8ClampedArray | Uint8Array, size: number): Float32Array {
  const plane = size * size;
  return new Float32Array(CHANNELS * plane).map((_, i) => rgba[(i % plane) * RGBA + Math.floor(i / plane)] / BYTE_MAX);
}

/** A square of the clip, in clip pixels. It may run off the picture (the whole-frame read does). */
export type ReadRegion = { x: number; y: number; side: number };

export type PlateReader = {
  clipWidth: number;
  clipHeight: number;
  duration: number;
  /** Every plate box in `region` at clip time `t`, in clip pixels, read at `inputSize` squared;
   *  null when the moment could not be read (a seek that failed). */
  readAt: (t: number, region: ReadRegion, inputSize: number) => Promise<PlateBox[] | null>;
  close: () => void;
};

export async function openPlateReader(url: string): Promise<PlateReader> {
  const session = await loadPlateReaderModel();
  const video = document.createElement("video");
  video.crossOrigin = "anonymous";
  video.src = url;
  video.muted = true;
  video.playsInline = true;
  video.preload = "auto";
  const seekTo = (t: number): Promise<boolean> => {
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
  };
  const close = () => {
    video.pause();
    video.removeAttribute("src");
    video.load();
  };
  try {
    await new Promise<void>((resolve, reject) => {
      video.addEventListener("loadedmetadata", () => resolve(), { once: true });
      video.addEventListener("error", () => reject(new Error("Could not load the clip for the plate reader.")), { once: true });
    });
    const clipWidth = video.videoWidth;
    const clipHeight = video.videoHeight;
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) throw new Error("No 2D canvas for the plate reader.");
    const inputName = session.inputNames[0];
    const outputName = session.outputNames[0];
    const readAt = async (t: number, region: ReadRegion, inputSize: number): Promise<PlateBox[] | null> => {
      if (!(await seekTo(Math.max(0, Math.min(t, video.duration || t))))) return null;
      if (canvas.width !== inputSize) {
        canvas.width = inputSize;
        canvas.height = inputSize;
      }
      const perPixel = inputSize / region.side;
      ctx.fillStyle = PAD_FILL;
      ctx.fillRect(0, 0, inputSize, inputSize);
      ctx.drawImage(video, -region.x * perPixel, -region.y * perPixel, clipWidth * perPixel, clipHeight * perPixel);
      const pixels = ctx.getImageData(0, 0, inputSize, inputSize).data;
      const tensor = new ort.Tensor("float32", rgbaToPlanar(pixels, inputSize), [BATCH, CHANNELS, inputSize, inputSize]);
      const out = await session.run({ [inputName]: tensor });
      const result = out[outputName];
      const anchors = result.dims[result.dims.length - 1];
      return decodePlateBoxes(result.data as Float32Array, anchors, PLATE_READER_CLASSES.length, PLATE_CLASS_INDEX, inputSize, region);
    };
    return { clipWidth, clipHeight, duration: Number.isFinite(video.duration) ? video.duration : 0, readAt, close };
  } catch (err) {
    close();
    throw err;
  }
}
