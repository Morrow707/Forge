/**
 * A TAKE'S FRAMES, HANDED TO OVERWATCH'S PER-FRAME RULE (frame-handoff.ts), AND THE DECISION
 * BETWEEN ITS READING OF THE SET AND THE READING THE TRACKER ALREADY HAD.
 *
 * Every tracker hands in what each source saw on each frame: each wrist, the body point that
 * carries the load where the hands do not (the shoulders under a bar on the back), the object the
 * detector boxed. A read of the saved clip (the plate measured by its own height, plate-ruler.ts)
 * joins as one more source on its own clock and its own ruler.
 *
 * The handed-off path is summarized and recorded on every take. The set's numbers come from it
 * only on a lift whose own record says so (`frameHandoffLeads`, shared/camera-tunables-by-lift.ts)
 * and only when it earned the take. Nothing is refused either way (Rule #1).
 */
import { handOffFrames, type HandoffPoint, type HandoffReport, type HandoffSettings, type HandoffSource } from "./frame-handoff";

export type SeenPoint = { x: number; y: number; confidence: number };

/** What each source saw on one frame, in the take's own units (metres at the take's scale), y down. */
export type HandoffFrame = {
  t: number;
  left?: SeenPoint | null;
  right?: SeenPoint | null;
  /** The body point that carries the load when the hands do not (shoulders under a bar). */
  body?: SeenPoint | null;
  /** The object the detector boxed on this frame. */
  object?: SeenPoint | null;
};

export type ClipTrackPoint = { t: number; x: number; y: number; confidence: number };

export const SOURCE_LEFT = "left";
export const SOURCE_RIGHT = "right";
export const SOURCE_BODY = "body";
export const SOURCE_OBJECT = "object";
export const SOURCE_CLIP_OBJECT = "clipObject";

/** One letter per source in the stored trace and the debug console. */
export const SOURCE_LETTER: Record<string, string> = {
  [SOURCE_LEFT]: "l",
  [SOURCE_RIGHT]: "r",
  [SOURCE_BODY]: "s",
  [SOURCE_OBJECT]: "o",
  [SOURCE_CLIP_OBJECT]: "p",
};

export type HandoffInput = {
  frames: HandoffFrame[];
  /** On a one-arm lift, the working hand: the other hand is not a source. */
  workingHand: "left" | "right" | null;
  /** The body point carries the load (a bar on the back): the wrists are not sources. */
  bodyCarries: boolean;
  /** The object read off the saved clip, in its own metres and on the clip's clock. */
  clipObject: ClipTrackPoint[] | null;
  /** Whether the path is measured by the clip object's own ruler (a plate of known size). */
  clipObjectIsRuler: boolean;
  settings: Partial<HandoffSettings>;
};

const samplesOf = (frames: HandoffFrame[], pick: (f: HandoffFrame) => SeenPoint | null | undefined) =>
  frames.flatMap((f) => {
    const p = pick(f);
    return p ? [{ t: f.t, x: p.x, y: p.y, confidence: p.confidence }] : [];
  });

/** The sources a take has, by the rules above. */
export function handoffSources(input: HandoffInput): HandoffSource[] {
  const { frames, workingHand, bodyCarries } = input;
  const clipLeads = input.clipObjectIsRuler && (input.clipObject?.length ?? 0) > 0;
  const freeHands = workingHand ? [workingHand] : [SOURCE_LEFT, SOURCE_RIGHT];
  const handIds = bodyCarries ? [] : freeHands;
  const hands: HandoffSource[] = handIds.map((id) => ({
    id,
    kind: "hand",
    ruler: !clipLeads,
    samples: samplesOf(frames, (f) => (id === SOURCE_LEFT ? f.left : f.right)),
  }));
  const body: HandoffSource[] = bodyCarries
    ? [{ id: SOURCE_BODY, kind: "hand", ruler: !clipLeads, samples: samplesOf(frames, (f) => f.body) }]
    : [];
  // The phone's own box is in the same units as the phone's own wrists; when a clip object's ruler
  // leads, it is measured against that ruler like the hands are.
  const object: HandoffSource = { id: SOURCE_OBJECT, kind: "object", ruler: false, sameUnits: !clipLeads, samples: samplesOf(frames, (f) => f.object) };
  const clip: HandoffSource[] = input.clipObject?.length
    ? [{ id: SOURCE_CLIP_OBJECT, kind: "object", ruler: clipLeads, otherClock: true, samples: input.clipObject }]
    : [];
  return [...hands, ...body, object, ...clip].filter((s) => s.samples.length > 0);
}

export type HandoffRead = {
  points: HandoffPoint[];
  report: HandoffReport;
  /** Whose ruler the path is in: the clip object's own, or the take's scale. */
  ruler: "clip_object" | "take";
  sources: string[];
};

/** Run the per-frame rule over a take. Null when no source saw anything. */
export function readTakeByHandoff(input: HandoffInput): HandoffRead | null {
  const sources = handoffSources(input);
  if (!sources.length || !input.frames.length) return null;
  const clock = input.frames.map((f) => f.t);
  const { points, report } = handOffFrames(sources, input.settings, clock);
  const ruler = sources.some((s) => s.id === SOURCE_CLIP_OBJECT && s.ruler) ? "clip_object" : "take";
  return { points, report, ruler, sources: sources.map((s) => s.id) };
}

/** Which stored-trace source letter a frame's winners make: e when only the object placed it, s the
 *  body point, w one hand, b both hands or hands and object together. */
export function traceSourceOf(winners: string[]): "e" | "b" | "w" | "s" {
  const objects = winners.filter((id) => id === SOURCE_OBJECT || id === SOURCE_CLIP_OBJECT).length;
  if (objects > 0 && objects === winners.length) return "e";
  if (winners.includes(SOURCE_BODY)) return "s";
  return winners.length === 1 ? "w" : "b";
}

/**
 * THE FRAMES AS OVERWATCH SAW THEM, FOR THE EXPORT: what each source read on each frame and who
 * won it, so any take can be run through the rule again offline with different trust and scored
 * against a sensor. Parallel lists, one entry per frame; heights in centimetres from the first
 * frame, null where the source was not seen.
 */
export type HandoffFrameLog = {
  t: number[];
  leftY: (number | null)[];
  leftC: (number | null)[];
  rightY: (number | null)[];
  rightC: (number | null)[];
  bodyY: (number | null)[];
  bodyC: (number | null)[];
  objectY: (number | null)[];
  objectC: (number | null)[];
  /** Letters of the sources that won each frame (SOURCE_LETTER), "" when nobody could place it. */
  won: string[];
};

/** At most this many frames are logged; a longer take is thinned evenly. */
export const HANDOFF_LOG_MAX_FRAMES = 1500;
const CM_PER_M = 100;
const TENTHS = 10;
const HUNDREDTHS = 100;

export function handoffFrameLog(frames: HandoffFrame[], read: HandoffRead | null): HandoffFrameLog {
  const stride = Math.max(1, Math.ceil(frames.length / HANDOFF_LOG_MAX_FRAMES));
  const kept = frames.map((f, i) => ({ f, i })).filter((e) => e.i % stride === 0);
  const origin = frames.map((f) => f.left ?? f.right ?? f.body ?? f.object).find((p) => p != null)?.y ?? 0;
  const cm = (p: SeenPoint | null | undefined) => (p ? Math.round((p.y - origin) * CM_PER_M * TENTHS) / TENTHS : null);
  const sure = (p: SeenPoint | null | undefined) => (p ? Math.round(p.confidence * HUNDREDTHS) / HUNDREDTHS : null);
  return {
    t: kept.map((e) => Math.round(e.f.t)),
    leftY: kept.map((e) => cm(e.f.left)),
    leftC: kept.map((e) => sure(e.f.left)),
    rightY: kept.map((e) => cm(e.f.right)),
    rightC: kept.map((e) => sure(e.f.right)),
    bodyY: kept.map((e) => cm(e.f.body)),
    bodyC: kept.map((e) => sure(e.f.body)),
    objectY: kept.map((e) => cm(e.f.object)),
    objectC: kept.map((e) => sure(e.f.object)),
    won: kept.map((e) => (read?.points[e.i]?.winners ?? []).map((id) => SOURCE_LETTER[id] ?? "?").sort().join("")),
  };
}

/**
 * THE SAME LOG, PACKED FOR SAVING (2026-12-22). The parallel lists were 18 to 44KB of JSON a take
 * and were saved twice (once by the camera hook in picture units, once by the bar tracker in
 * centimetres), which was about half of every take's record on the day Scott's phone ran out of
 * offline storage. Nothing is thinned: every frame is kept. Heights are whole tenths of a
 * centimetre and confidences whole hundredths (what the lists already held), written as
 * comma-separated numbers with an empty slot where the source was not seen and an empty string
 * when it never was; the clock and the winners are run-length lists ("856:25" is 856 steps of
 * 25ms; "24:,16:l,3:lr" is 24 frames nobody won, 16 the left hand won, 3 both hands).
 */
export type PackedHandoffFrameLog = {
  v: 2;
  /** Frames logged. */
  n: number;
  /** First frame's time in ms, then the steps between frames as runs. */
  t0: number;
  dt: string;
  leftY: string;
  leftC: string;
  rightY: string;
  rightC: string;
  bodyY: string;
  bodyC: string;
  objectY: string;
  objectC: string;
  won: string;
};

const RUN_SEPARATOR = ",";
const RUN_COUNT_SEPARATOR = ":";

function packRuns(values: (string | number)[]): string {
  const runs: string[] = [];
  let i = 0;
  while (i < values.length) {
    let j = i;
    while (j < values.length && values[j] === values[i]) j++;
    runs.push(`${j - i}${RUN_COUNT_SEPARATOR}${values[i]}`);
    i = j;
  }
  return runs.join(RUN_SEPARATOR);
}

function unpackRuns(packed: string): string[] {
  if (!packed) return [];
  return packed.split(RUN_SEPARATOR).flatMap((run) => {
    const at = run.indexOf(RUN_COUNT_SEPARATOR);
    return Array.from({ length: Number(run.slice(0, at)) }, () => run.slice(at + 1));
  });
}

const packList = (values: (number | null)[], scale: number) =>
  values.every((v) => v == null) ? "" : values.map((v) => (v == null ? "" : String(Math.round(v * scale)))).join(RUN_SEPARATOR);

const unpackList = (packed: string, scale: number, n: number): (number | null)[] => {
  if (!packed) return Array.from({ length: n }, () => null);
  return packed.split(RUN_SEPARATOR).map((v) => (v === "" ? null : Number(v) / scale));
};

export function packHandoffLog(log: HandoffFrameLog): PackedHandoffFrameLog {
  return {
    v: 2,
    n: log.t.length,
    t0: log.t[0] ?? 0,
    dt: packRuns(log.t.slice(1).map((t, i) => t - log.t[i])),
    leftY: packList(log.leftY, TENTHS),
    leftC: packList(log.leftC, HUNDREDTHS),
    rightY: packList(log.rightY, TENTHS),
    rightC: packList(log.rightC, HUNDREDTHS),
    bodyY: packList(log.bodyY, TENTHS),
    bodyC: packList(log.bodyC, HUNDREDTHS),
    objectY: packList(log.objectY, TENTHS),
    objectC: packList(log.objectC, HUNDREDTHS),
    won: packRuns(log.won),
  };
}

/** Either form of a saved log back into the parallel lists: takes before 2026-12-22 saved the lists. */
export function unpackHandoffLog(stored: HandoffFrameLog | PackedHandoffFrameLog): HandoffFrameLog {
  if (!("v" in stored)) return stored;
  const t: number[] = stored.n > 0 ? [stored.t0] : [];
  for (const step of unpackRuns(stored.dt)) t.push(t[t.length - 1] + Number(step));
  return {
    t,
    leftY: unpackList(stored.leftY, TENTHS, stored.n),
    leftC: unpackList(stored.leftC, HUNDREDTHS, stored.n),
    rightY: unpackList(stored.rightY, TENTHS, stored.n),
    rightC: unpackList(stored.rightC, HUNDREDTHS, stored.n),
    bodyY: unpackList(stored.bodyY, TENTHS, stored.n),
    bodyC: unpackList(stored.bodyC, HUNDREDTHS, stored.n),
    objectY: unpackList(stored.objectY, TENTHS, stored.n),
    objectC: unpackList(stored.objectC, HUNDREDTHS, stored.n),
    won: unpackRuns(stored.won),
  };
}

/** The log back into frames (x is not logged: 0), for the replay harness. Takes either saved form. */
export function framesFromLog(stored: HandoffFrameLog | PackedHandoffFrameLog): HandoffFrame[] {
  const log = unpackHandoffLog(stored);
  const seen = (y: number | null | undefined, c: number | null | undefined): SeenPoint | null =>
    y == null || c == null ? null : { x: 0, y: y / CM_PER_M, confidence: c };
  return log.t.map((t, i) => ({
    t,
    left: seen(log.leftY[i], log.leftC[i]),
    right: seen(log.rightY[i], log.rightC[i]),
    body: seen(log.bodyY[i], log.bodyC[i]),
    object: seen(log.objectY[i], log.objectC[i]),
  }));
}

/** Loose on purpose: RepMetrics satisfies it without this module importing bar-tracking. */
export type SummarizedSet = {
  repBreakdown: unknown[];
  romCm?: number | null;
  meanVelocityMps?: number | null;
  peakVelocityMps?: number | null;
};

export type SetReading = { reps: number; romCm: number | null; meanVelocityMps: number | null; peakVelocityMps: number | null };

export type HandoffDecision = {
  /** This lift's own setting: may the handed-off path be the set's numbers. */
  leads: boolean;
  /** Whether the set's numbers came from the handed-off path on this take. */
  acted: boolean;
  because: string;
  loggedReps: number | null;
  handoff: SetReading | null;
  before: SetReading | null;
  ruler: "clip_object" | "take" | null;
  /** Share of placed frames each source won, alone or together. */
  share: Record<string, number>;
  report: HandoffReport | null;
  /** What each source read on each frame and who won it (handoffFrameLog). */
  frames?: HandoffFrameLog | PackedHandoffFrameLog | null;
};

const PLACES = 1000;
const round = (v: number | null | undefined) => (v == null || !Number.isFinite(v) ? null : Math.round(v * PLACES) / PLACES);
const reading = (m: SummarizedSet | null): SetReading | null =>
  m ? { reps: m.repBreakdown.length, romCm: round(m.romCm), meanVelocityMps: round(m.meanVelocityMps), peakVelocityMps: round(m.peakVelocityMps) } : null;

/** More than this share of frames nobody could place and the path has not earned the set. */
export const HANDOFF_MAX_UNPLACED_SHARE = 0.5;

export function sourceShares(report: HandoffReport): Record<string, number> {
  const placed = Math.max(1, report.frames - report.unplaced);
  const ids = [...new Set([...Object.keys(report.wonAlone), ...Object.keys(report.wonTogether)])];
  return Object.fromEntries(ids.map((id) => [id, round(((report.wonAlone[id] ?? 0) + (report.wonTogether[id] ?? 0)) / placed) ?? 0]));
}

/** The first reason the handed-off path has not earned the set, or null when it has. */
export function handoffShortfall(read: HandoffRead | null, handoff: SetReading | null, before: SetReading | null, loggedReps: number | null): string | null {
  if (!read) return "no source saw anything on this take";
  if (!handoff || handoff.reps === 0) return "the handed-off path did not break into reps";
  if (read.report.unplaced > read.report.frames * HANDOFF_MAX_UNPLACED_SHARE) return "no source could place most of the frames";
  const counted = loggedReps != null && loggedReps > 0;
  if (counted && handoff.reps !== loggedReps && before != null && before.reps === loggedReps) {
    return "the handed-off path's reps differ from the logged count and the earlier reading met it";
  }
  return null;
}

export function decideByHandoff<M extends SummarizedSet>(input: {
  leads: boolean;
  loggedReps: number | null | undefined;
  before: M | null;
  handoff: M | null;
  read: HandoffRead | null;
}): { metrics: M | null; decision: HandoffDecision } {
  const loggedReps = input.loggedReps ?? null;
  const handoff = reading(input.handoff);
  const before = reading(input.before);
  const shortfall = handoffShortfall(input.read, handoff, before, loggedReps);
  const acted = input.leads && shortfall == null && input.handoff != null;
  const earned = input.leads ? "overwatch's frame-by-frame path earned the set" : "earned, and this lift's record does not let it lead yet";
  return {
    metrics: acted ? input.handoff : input.before,
    decision: {
      leads: input.leads,
      acted,
      because: shortfall ?? earned,
      loggedReps,
      handoff,
      before,
      ruler: input.read?.ruler ?? null,
      share: input.read ? sourceShares(input.read.report) : {},
      report: input.read?.report ?? null,
    },
  };
}

/** A sentence for the debug console. */
export function describeHandoffDecision(d: HandoffDecision): string {
  const show = (r: SetReading | null) => (r ? `${r.reps} reps, ${r.romCm ?? "-"}cm, ${r.meanVelocityMps ?? "-"} m/s` : "nothing");
  const shares = Object.entries(d.share)
    .map(([id, share]) => `${id} ${Math.round(share * PERCENT)}%`)
    .join(", ");
  const from = d.acted ? "the set is read frame by frame" : "the earlier reading stands";
  return `frame handoff: ${from} (${d.because}); handoff ${show(d.handoff)}; before ${show(d.before)}; frames won: ${shares || "none"}; handoffs ${d.report?.handoffs ?? 0}`;
}

const PERCENT = 100;
