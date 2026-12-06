/* THE CAMERAS' LEARNING STEP, run between takes (Scott, 2026-12-06: "Can we have media pipe and
 * lidar learn? ... can we have ai overwatch teach it?").
 *
 *   npx tsx --tsconfig tsconfig.json scripts/teach-the-cameras.ts          print what it would do
 *   npx tsx --tsconfig tsconfig.json scripts/teach-the-cameras.ts --write  append any adopted version
 *
 * Run it with scripts/camera-memory.ts and scripts/overwatch-learn.ts after a round's ledger rows
 * and export fixture are added.
 *   - LIDAR: per lift, its error against the OVR on every ledger row, a correction learned from
 *     them, and a new version only when it brings the lift's takes closer, held out and all in
 *     (shared/lidar-learning.ts, client/src/lib/lidar-learning-score.ts).
 *   - MEDIAPIPE: per lift, the habitual gap to Apple's skeleton on joints both were at least 90%
 *     sure of, from every stored take that recorded it, and a new version only when it shrinks the
 *     gap held out (shared/second-skeleton-learning.ts).
 *   - THE OBJECT DETECTOR: its sure frames are counted here; the pictures are pulled, checked and
 *     labelled from the admin's detector-training page (client/src/lib/detector-teaching.ts). */
import fs from "node:fs";
import path from "node:path";
import { LIDAR_VERSIONS, type LidarVersion } from "../shared/lidar-learning";
import { lidarLearnings, nextLidarVersion } from "../client/src/lib/lidar-learning-score";
import {
  learnSecondSkeleton,
  nextSecondSkeletonVersion,
  SECOND_SKELETON_VERSIONS,
  type SecondSkeletonVersion,
  type TeachingTake,
} from "../shared/second-skeleton-learning";

const WRITE = process.argv.includes("--write");
const INDENT = 2;
const NAME = 26;
const today = new Date().toISOString().slice(0, "YYYY-MM-DD".length);
const FIXTURES = path.join(process.cwd(), "client", "src", "lib", "__fixtures__");

type StoredTake = {
  setId?: number;
  id?: number;
  exerciseName?: string;
  trackingDiagnostics?: {
    recording?: {
      secondSkeleton?: { teaching?: TeachingTake["teaching"] };
      detectorTeaching?: { frames?: unknown[] };
    };
  };
};

function append<T>(file: string, added: T[]) {
  const record = JSON.parse(fs.readFileSync(file, "utf8")) as { versions: T[] };
  record.versions = [...record.versions, ...added];
  fs.writeFileSync(file, `${JSON.stringify(record, null, INDENT)}\n`);
}

// LIDAR
console.log("LIDAR, taught by the OVR:");
const lidar = lidarLearnings();
lidar.forEach((l) => console.log(`  ${l.exercise.padEnd(NAME)} ${l.status.toUpperCase()}: ${l.why}`));
const lidarAdded = lidar.reduce<LidarVersion[]>((acc, l) => {
  const v = nextLidarVersion(l, today, [...LIDAR_VERSIONS, ...acc]);
  return v ? [...acc, v] : acc;
}, []);
lidarAdded.forEach((v) => console.log(`  -> ${v.id}: bias ${v.biasFraction}, floor ${v.uncertaintyFloor}`));

// MEDIAPIPE
const stored: StoredTake[] = fs
  .readdirSync(FIXTURES)
  .filter((f) => f.endsWith("-export.json"))
  .flatMap((f) => JSON.parse(fs.readFileSync(path.join(FIXTURES, f), "utf8")) as StoredTake[]);
const teachingTakes: TeachingTake[] = stored.flatMap((s) => {
  const teaching = s.trackingDiagnostics?.recording?.secondSkeleton?.teaching;
  return teaching && s.exerciseName ? [{ id: String(s.setId ?? s.id ?? "?"), exercise: s.exerciseName, teaching }] : [];
});
console.log(`\nMEDIAPIPE, taught by the joints both skeletons were 90% sure of: ${teachingTakes.length} stored take(s) carry it`);
const mediapipe = learnSecondSkeleton(teachingTakes);
mediapipe.forEach((l) => console.log(`  ${l.exercise.padEnd(NAME)} ${l.status.toUpperCase()}: ${l.why}`));
const mediapipeAdded = mediapipe.reduce<SecondSkeletonVersion[]>((acc, l) => {
  const v = nextSecondSkeletonVersion(l, today, [...SECOND_SKELETON_VERSIONS, ...acc]);
  return v ? [...acc, v] : acc;
}, []);
mediapipeAdded.forEach((v) => console.log(`  -> ${v.id}: ${Object.keys(v.jointOffsets).length} joints, agreement ${v.agreementMaxErrorTorso}`));

// THE OBJECT DETECTOR
const sure = stored.reduce((n, s) => n + (s.trackingDiagnostics?.recording?.detectorTeaching?.frames?.length ?? 0), 0);
console.log(`\nOBJECT DETECTOR: ${sure} sure frame(s) marked on stored takes; pull and check them on the admin's detector-training page`);

if (WRITE) {
  if (lidarAdded.length) append(path.join(process.cwd(), "shared/lidar-versions-on-record.json"), lidarAdded);
  if (mediapipeAdded.length) append(path.join(process.cwd(), "shared/second-skeleton-versions-on-record.json"), mediapipeAdded);
  console.log(`\nwrote ${lidarAdded.length} LiDAR and ${mediapipeAdded.length} MediaPipe version(s)`);
} else if (lidarAdded.length + mediapipeAdded.length > 0) {
  console.log("\nre-run with --write to adopt them");
}
