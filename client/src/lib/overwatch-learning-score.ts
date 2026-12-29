import fs from "node:fs";
import path from "node:path";
import { ACCURACY_LEDGER, type LedgerRow } from "@shared/accuracy-ledger";
import { cameraTunablesFor } from "@shared/camera-tunables-by-lift";
import {
  learnLift,
  overwatchSettingsFor,
  replayFrameLog,
  type LearnableTake,
  type LiftLearning,
  type OverwatchFrameLog,
  type StoredOverwatchFrameLog,
  unpackOverwatchFrameLog,
  type OverwatchSettings,
} from "@shared/overwatch-learning";
import { errorPctFor } from "./ledger-replay";
import { romBucketForExercise } from "./exercise-camera-profile";
import { CALIBRATION_REFERENCES } from "./pose-tracking";

/* SCORING AN OVERWATCH SETTING AGAINST THE OVR, on every sensor-paired take that recorded what
 * overwatch measured (shared/overwatch-learning.ts says why and what the replay can and cannot
 * see).
 *
 * A take is learnable when its ledger row (the OVR's truth and every ruler the blend was handed)
 * matches an export fixture whose plate log carries `frames` -- written by the phone from build
 * 2026-11-23 on. For a setting, the plate's frames are re-judged, the plate's scale is rebuilt
 * from the median box it keeps, and the take's whole blend is re-run through the live pipeline
 * with that plate in place of the one that shipped. The plate is the only object that votes in
 * the scale today, so a take whose object was a dumbbell or a bar is recorded and not scored.
 *
 * Node only (reads the fixture directory): a test and scripts/overwatch-learn.ts, never a page. */

const FIXTURE_DIR = path.join(process.cwd(), "client/src/lib/__fixtures__");
const X1000 = 1000;
const MAX_WALK_DEPTH = 4;
const PLATE = "plate";
/** A row is matched to its capture by the scale the phone shipped, as witness-takes.ts does. */
const SAME_SCALE_TOLERANCE = 1e-6;

type LoggedCapture = {
  scaleFactor?: number;
  trackingDiagnostics: {
    calibration: { scaleFactor?: number };
    objectSystem?: { coreMlClass?: string | null; secondaryCoreMlClass?: string | null };
    objectLock?: { frames?: StoredOverwatchFrameLog } | null;
    objectLockSecondary?: { frames?: StoredOverwatchFrameLog } | null;
  };
};

const isCapture = (o: unknown): o is LoggedCapture =>
  typeof o === "object" && o !== null && "trackingDiagnostics" in o &&
  Boolean((o as LoggedCapture).trackingDiagnostics?.calibration);

function capturesIn(node: unknown, depth = 0): LoggedCapture[] {
  if (typeof node !== "object" || node === null || depth > MAX_WALK_DEPTH) return [];
  if (isCapture(node)) return [node];
  return Object.values(node).flatMap((child) => capturesIn(child, depth + 1));
}

function fixtureCaptures(): LoggedCapture[] {
  return fs
    .readdirSync(FIXTURE_DIR)
    .filter((f) => f.endsWith(".json"))
    .sort()
    .flatMap((f) => {
      try {
        return capturesIn(JSON.parse(fs.readFileSync(path.join(FIXTURE_DIR, f), "utf8")));
      } catch {
        return [];
      }
    });
}

/** The plate's per-frame log on this capture, from whichever detector was asked for a plate. */
export function plateFrameLog(capture: LoggedCapture): OverwatchFrameLog | null {
  const sys = capture.trackingDiagnostics.objectSystem;
  // Saved packed since 2026-12-22 (shared/overwatch-learning.ts); older takes hold the plain lists.
  const stored =
    sys?.coreMlClass === PLATE
      ? capture.trackingDiagnostics.objectLock?.frames
      : sys?.secondaryCoreMlClass === PLATE
        ? capture.trackingDiagnostics.objectLockSecondary?.frames
        : null;
  return stored ? unpackOverwatchFrameLog(stored) : null;
}

function captureForRow(row: LedgerRow, captures: readonly LoggedCapture[]): LoggedCapture | null {
  return (
    captures.find((c) => {
      const shipped = c.trackingDiagnostics.calibration.scaleFactor ?? c.scaleFactor;
      return shipped != null && Math.abs(shipped * X1000 - row.shippedScaleX1000) / row.shippedScaleX1000 < SAME_SCALE_TOLERANCE;
    }) ?? null
  );
}

function plateDiameterM(): number {
  const plate = CALIBRATION_REFERENCES.find((r) => r.id === "bumper_plate_perform_better");
  if (!plate) throw new Error("the bumper plate reference is gone from CALIBRATION_REFERENCES");
  return plate.nominalSizeM;
}

/** This take's error against the OVR, in per cent, with the plate rebuilt at these settings. Null
 *  when the plate keeps too few boxes at these settings to state a scale.
 *
 *  THE REPLAY DOES WHAT THE PHONE DID, EXCEPT FOR THE ONE THING BEING LEARNED (round twenty-six).
 *  The first version put the plate into the vote on every take and blended through its own
 *  uncertainty table, so it ran a different pipeline from the ledger: it admitted plates the phone
 *  had refused for reasons outside overwatch's three checks (the 11-23 RDL set 2: +102% where the
 *  phone read about -6%), and it left out the remembered bones' vote (the RDL set 4). Now the plate
 *  is rebuilt only where the phone let a plate reach the blend, and the rest of the take goes
 *  through the ledger's own live replay (ledger-replay.ts: posture gate, refusals, the bones, the
 *  take's grip floor), so at the settings the phone ran the replay lands where the ledger does. */
export function errorPctWithOverwatch(row: LedgerRow, log: OverwatchFrameLog, settings: OverwatchSettings, filmedAt?: OverwatchSettings): number | null {
  const shippedPlate = row.candidates.find((c) => c.source === PLATE);
  if (!shippedPlate) return errorPctFor(row);
  const replay = replayFrameLog(log, settings, true);
  if (replay.medianEdgePx == null) return null;
  // THE REPLAY'S OWN MISS IS MEASURED AND CARRIED, NOT A REASON TO DROP THE TAKE. The frame log
  // keeps every box overwatch judged, and the phone's plate median also leaves out boxes for
  // reasons the log does not record, so on the 11-24 bench the plate rebuilt at the phone's own
  // settings read 5.2% away from the plate that shipped. That ratio is how wrong the replay is
  // about THIS take; scaling every setting's plate by it makes the current settings reproduce the
  // phone exactly, and leaves what a setting CHANGES -- which boxes overwatch keeps -- to move it.
  // AT THE SETTINGS THE TAKE WAS FILMED WITH, not the lift's current ones (2026-12-29). The plate
  // that shipped was built by the settings the phone ran that day. Correcting against the current
  // settings is the same thing only while a lift has never had a version; the first time one was
  // written (the RDL's, backed out the same hour) every older take was scaled to "reproduce" a
  // phone that never ran those settings, and the learner proposed the same change again at a tie.
  const atFilmed = replayFrameLog(log, filmedAt ?? currentOverwatchSettings(row.exercise), true);
  const correction =
    atFilmed.medianEdgePx != null ? shippedPlate.scaleX1000 / ((plateDiameterM() / atFilmed.medianEdgePx) * X1000) : 1;
  const plateX1000 = (plateDiameterM() / replay.medianEdgePx) * X1000 * correction;
  return errorPctFor({
    ...row,
    candidates: [...row.candidates.filter((c) => c.source !== PLATE), { source: PLATE, scaleX1000: plateX1000 }],
  });
}

/** HOW FAR THE REPLAY AT TODAY'S SETTINGS MAY SIT FROM THE LEDGER'S OWN LIVE ERROR, in points.
 *
 *  A REPLAY THAT CANNOT REPRODUCE THE TAKE MAY NOT TEACH FROM IT (round twenty-six, 2026-11-24).
 *  The replay re-judges only overwatch's three checks and then puts the plate into the vote; the
 *  phone also refuses a plate for reasons the frame log does not carry (size against the grip, a
 *  plate nobody agrees with stepping out). On the 11-23 RDL set 2 the phone refused its plate and
 *  read about -6%; the replay admitted it and read +102% at the very settings the phone ran, so
 *  every "better" setting the learner found was better than a take that never happened, and it
 *  proposed a new RDL version on that. At the settings a take was filmed with, its replay has to
 *  land where the ledger says that take lands today, or the take is recorded and not learned from. */
export const MAX_REPLAY_DISAGREEMENT_PCT = 0.5;

export type UnreproducibleTake = { id: string; exercise: string; replayPct: number | null; ledgerPct: number };

export type LoggedTake = { row: LedgerRow; log: OverwatchFrameLog; filmedAt: OverwatchSettings };

/** The settings the phone ran on this take: what it recorded (calibration.overwatch.settings, in
 *  the export since 2026-11-23), else the registry's, which is what every take before then ran. */
export function settingsFilmedAt(capture: LoggedCapture, exercise: string): OverwatchSettings {
  const recorded = (capture.trackingDiagnostics.calibration as { overwatch?: { settings?: Partial<OverwatchSettings> } }).overwatch?.settings;
  const { values } = cameraTunablesFor(exercise, romBucketForExercise(exercise));
  const registry = overwatchSettingsFor(exercise, values, []).settings;
  return {
    maxLockDistanceInYardsticks: recorded?.maxLockDistanceInYardsticks ?? registry.maxLockDistanceInYardsticks,
    maxPlateSizeInYardsticks: recorded?.maxPlateSizeInYardsticks ?? registry.maxPlateSizeInYardsticks,
    maxYardstickDeviationRatio: recorded?.maxYardstickDeviationRatio ?? registry.maxYardstickDeviationRatio,
  };
}

export function takesWithLogs(rows: readonly LedgerRow[] = ACCURACY_LEDGER): LoggedTake[] {
  const captures = fixtureCaptures();
  return rows.flatMap((row) => {
    const capture = captureForRow(row, captures);
    const log = capture ? plateFrameLog(capture) : null;
    return capture && log ? [{ row, log, filmedAt: settingsFilmedAt(capture, row.exercise) }] : [];
  });
}

/** At the settings it was filmed with, the take's replay has to land where the ledger says. */
function reproduces(take: LoggedTake): { ok: boolean; replayPct: number | null } {
  const replayPct = errorPctWithOverwatch(take.row, take.log, take.filmedAt, take.filmedAt);
  return { ok: replayPct != null && Math.abs(replayPct - take.row.liveErrorPct) <= MAX_REPLAY_DISAGREEMENT_PCT, replayPct };
}

export function learnableTakes(rows: readonly LedgerRow[] = ACCURACY_LEDGER): LearnableTake[] {
  return takesWithLogs(rows).flatMap((take) =>
    reproduces(take).ok
      ? [{ id: take.row.id, exercise: take.row.exercise, errorPct: (s: OverwatchSettings) => errorPctWithOverwatch(take.row, take.log, s, take.filmedAt) }]
      : [],
  );
}

/** The takes that carry overwatch's record and that the replay cannot reproduce: named in the
 *  learner's output so a take left out is a stated fact, never a silent one. */
export function unreproducibleTakes(rows: readonly LedgerRow[] = ACCURACY_LEDGER): UnreproducibleTake[] {
  return takesWithLogs(rows).flatMap((take) => {
    const r = reproduces(take);
    return r.ok ? [] : [{ id: take.row.id, exercise: take.row.exercise, replayPct: r.replayPct, ledgerPct: take.row.liveErrorPct }];
  });
}

/** The settings each lift is running on today: its newest learned version, else the registry. */
export function currentOverwatchSettings(exercise: string): OverwatchSettings {
  const { values } = cameraTunablesFor(exercise, romBucketForExercise(exercise));
  return overwatchSettingsFor(exercise, values).settings;
}

/** Per lift on record, what the learner would do with what is recorded today. */
export function overwatchLearnings(takes: LearnableTake[] = learnableTakes()): LiftLearning[] {
  const lifts = [...new Set(ACCURACY_LEDGER.map((r) => r.exercise))].sort();
  return lifts.map((lift) =>
    learnLift(
      lift,
      takes.filter((t) => t.exercise === lift),
      currentOverwatchSettings(lift),
    ),
  );
}
