// DEPTH THROUGH THE WHOLE TAKE (2026-12-22). Scott: "Why don't we get depth? We can't track the
// bars depth on object and the wrist depth on body detectors? And I want both, why can't we do
// both on a confidence scale" / "Build depth and put it in".
//
// With the switch on (the debug console's "Depth" button, kept on this phone), a 1x take is filmed
// on the LiDAR camera at 60 frames a second and the phone reads the distance at each wrist, each
// ankle and the object's box on every frame the live analysis reads (AvDepthThroughTake in
// AvBodyTrackingPlugin.swift). This file holds the switch and the summary that goes in the export.
//
// IT RECORDS AND DECIDES NOTHING (Rule #1, Rule #3). No scale, rep or number reads it. Whether a
// distance read during the lift earns a vote is decided on the accuracy ledger after takes filmed
// with it beside the OVR, never here.

export { depthEveryFrameWanted, setDepthEveryFrameWanted } from "./depth-switch";

/** What the phone hands back at Stop. A distance of -1 is a frame with no valid depth there. */
export type AvDepthTrack = {
  depthFrames?: number;
  samples?: number;
  mapWidth?: number;
  mapHeight?: number;
  portrait?: boolean;
  note?: string;
  tanHalfAcross?: number;
  tanHalfDown?: number;
  t?: number[];
  ageS?: number[];
  leftWrist?: number[];
  rightWrist?: number[];
  leftAnkle?: number[];
  rightAnkle?: number[];
  leftShoulder?: number[];
  rightShoulder?: number[];
  leftHip?: number[];
  rightHip?: number[];
  object?: number[];
};

export const DEPTH_POINTS = [
  "leftWrist",
  "rightWrist",
  "leftAnkle",
  "rightAnkle",
  "leftShoulder",
  "rightShoulder",
  "leftHip",
  "rightHip",
  "object",
] as const;
export type DepthPoint = (typeof DEPTH_POINTS)[number];

export type DepthPointSummary = {
  /** Frames with a valid distance at this point. */
  seen: number;
  medianM: number;
  /** 10th and 90th percentile: how far the point moved toward and away from the phone. */
  p10M: number;
  p90M: number;
  /** How many metres the picture's WIDTH spans at the median distance. Divide by the frame's
   *  width in trace units for metres per unit at this point. Absent without the lens's angle. */
  widthOfViewM?: number;
};

export type DepthThroughTakeRecord = {
  depthFrames: number;
  samples: number;
  map: string;
  note?: string;
  /** Median seconds between a video frame and the depth picture it was read against. */
  medianAgeS?: number;
  tanHalfAcross?: number;
  points: Partial<Record<DepthPoint, DepthPointSummary>>;
  /** The readings themselves, thinned to at most 300 a point, millimetres, 0 where unseen. */
  t?: number[];
  series?: Partial<Record<DepthPoint, number[]>>;
};

const MAX_KEPT = 300;

function percentile(sorted: number[], p: number): number {
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.round((sorted.length - 1) * p)))];
}

/** The export's record of a take's depth readings. Null when the phone sent none. */
export function summarizeDepthTrack(track: AvDepthTrack | undefined | null): DepthThroughTakeRecord | null {
  if (!track || typeof track !== "object") return null;
  const times = Array.isArray(track.t) ? track.t : [];
  const record: DepthThroughTakeRecord = {
    depthFrames: track.depthFrames ?? 0,
    samples: track.samples ?? times.length,
    map: `${track.mapWidth ?? 0}x${track.mapHeight ?? 0}`,
    points: {},
  };
  if (track.note && track.note !== "ok") record.note = track.note;
  if (typeof track.tanHalfAcross === "number" && track.tanHalfAcross > 0) record.tanHalfAcross = track.tanHalfAcross;
  const ages = (track.ageS ?? []).filter((a) => Number.isFinite(a)).sort((a, b) => a - b);
  if (ages.length > 0) record.medianAgeS = Math.round(percentile(ages, 0.5) * 1000) / 1000;
  const step = Math.max(1, Math.ceil(times.length / MAX_KEPT));
  const series: Partial<Record<DepthPoint, number[]>> = {};
  for (const name of DEPTH_POINTS) {
    const values = track[name];
    if (!Array.isArray(values)) continue;
    const valid = values.filter((v) => Number.isFinite(v) && v > 0).sort((a, b) => a - b);
    if (valid.length === 0) continue;
    const medianM = percentile(valid, 0.5);
    const summary: DepthPointSummary = {
      seen: valid.length,
      medianM,
      p10M: percentile(valid, 0.1),
      p90M: percentile(valid, 0.9),
    };
    if (record.tanHalfAcross) summary.widthOfViewM = Math.round(medianM * 2 * record.tanHalfAcross * 10000) / 10000;
    record.points[name] = summary;
    series[name] = values.filter((_, i) => i % step === 0).map((v) => (Number.isFinite(v) && v > 0 ? Math.round(v * 1000) : 0));
  }
  if (Object.keys(series).length > 0) {
    record.t = times.filter((_, i) => i % step === 0);
    record.series = series;
  }
  return record;
}
