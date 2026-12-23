/**
 * OVERWATCH GIVES EACH FRAME TO THE SOURCE IT TRUSTS MOST ON THAT FRAME.
 *
 * Scott, 2026-12-21: "It needs to be for everything. For every set, every workout, every exercise,
 * everything. Ai overwatch is in charge. The object and body detector are working together, the one
 * with the most confidence wins the frame as long as it's correct, it could be a false confidence
 * claim, so ai overwatch can help. If they are even confidence they both win."
 *
 * A SOURCE is one thing that can say where the load is on a frame: the left wrist, the right
 * wrist, the object (a plate, a dumbbell, a kettlebell, a ball). Each wrist is a source of its own.
 * The path is built from MOVEMENT between frames, not from positions, so a hand and a plate that
 * sit 20cm apart can take turns without the path stepping when the turn changes.
 *
 * On each frame:
 *   1. every source that was seen on this frame and the one before offers how far it moved;
 *   2. overwatch throws out an offer that cannot be right, whatever its confidence: one that
 *      jumped further than a load can travel, one that sat still while the others moved, one
 *      that two other sources outvote;
 *   3. of what is left, the highest confidence wins, and every source within `evenMargin` of the
 *      winner wins with it (their movement is averaged by confidence);
 *   4. a frame nobody can place keeps the last position and is marked, never dropped (Rule #1).
 *
 * Sources measured with different rulers (a plate measured by its own 45cm, hands measured by the
 * take's scale) are brought to one ruler first, from the frames where both were sure and moving.
 * A source on another clock (a read of the saved clip) is lined up by its movement first.
 *
 * This module decides and records. It owns no sensor and refuses no take.
 */

export type HandoffKind = "hand" | "object";

export type HandoffSample = { t: number; y: number; x?: number; confidence: number };

export type HandoffSource = {
  id: string;
  kind: HandoffKind;
  samples: HandoffSample[];
  /** Read on a different clock from the others (the saved clip): line it up by movement first. */
  otherClock?: boolean;
  /** Whether the path is measured in this source's ruler. With none given, the sources of the
   *  settings' `ruler` kind are. */
  ruler?: boolean;
  /** Already in the path's units (the phone's own box beside the phone's own wrists): it is not
   *  measured against the ruler, and it still has to earn its place by moving with it. */
  sameUnits?: boolean;
};

export type HandoffSettings = {
  /** Multiplies a hand's confidence before the comparison: this lift's learned trust. */
  handTrust: number;
  /** Multiplies the object's confidence before the comparison: this lift's learned trust. */
  objectTrust: number;
  /** Sources within this much of the winner's confidence win with it. */
  evenMargin: number;
  /** A source under this confidence (after trust) offers nothing on the frame. */
  minConfidence: number;
  /** Faster than this between two frames is a jump, not a movement. */
  maxSpeedMps: number;
  /** Which kind's ruler the path is measured in. */
  ruler: HandoffKind;
  /** How many of the path's units make a metre: 1 when the sources are in metres. A tracker with
   *  no scale hands in picture units and says roughly how many make a metre, so the lines below
   *  (written in metres) mean the same thing. */
  unitsPerMetre: number;
};

/** Sources within a tenth of the winner are even with it. */
export const EVEN_MARGIN = 0.1;
/** A source seen at under one in twenty offers nothing. */
export const MIN_OFFER_CONFIDENCE = 0.05;
/** No lifted load moves six metres a second between two frames. */
export const MAX_LOAD_SPEED_MPS = 6;

export const HANDOFF_DEFAULTS: HandoffSettings = {
  handTrust: 1,
  objectTrust: 1,
  evenMargin: EVEN_MARGIN,
  minConfidence: MIN_OFFER_CONFIDENCE,
  maxSpeedMps: MAX_LOAD_SPEED_MPS,
  ruler: "hand",
  unitsPerMetre: 1,
};

/** How far back and forward overwatch looks to judge frozen and outvoted, milliseconds. */
export const HANDOFF_WINDOW_MS = 150;
/** Under this travel across the window a source sat still, metres. */
export const FROZEN_TRAVEL_M = 0.006;
/** And another source has to have moved this far for sitting still to be wrong, metres. */
export const MOVING_TRAVEL_M = 0.04;
/** A source this far from the middle of three or more across the window is outvoted, metres. */
export const OUTVOTED_M = 0.05;
/** Two sources this far apart across the window disagree (recorded; confidence decides), metres. */
export const DISPUTED_M = 0.05;
/** A sample may be carried between two reads this far apart, in the source's own read intervals. */
export const MAX_GAP_INTERVALS = 3;
/** And never less than this, milliseconds. */
export const MIN_GAP_MS = 120;
/** Both sources have to be at least this sure for a frame to set one ruler against the other. */
export const RULER_SURE_CONFIDENCE = 0.5;
/** Frames needed before one ruler is set against another. */
export const RULER_MIN_FRAMES = 20;
/** The clock search: how far either way, and the step, milliseconds. */
export const CLOCK_SEARCH_MS = 300;
export const CLOCK_STEP_MS = 20;
/** A clock shift is kept only when the two movements then agree this well (correlation). */
export const CLOCK_MIN_AGREEMENT = 0.5;
/** A shift has to agree this much better than no shift to be taken. */
export const CLOCK_BETTER_BY = 0.02;
/**
 * A SOURCE HAS TO EARN ITS PLACE ON THE LOAD. A detector can be 95% sure of a dumbbell on the rack
 * or a plate leaning on the wall. Before a source measured by another ruler may win a frame, its
 * movement across the take has to have agreed with the path's own ruler this well (correlation of
 * frame-to-frame movement, on frames where the ruler's sources were sure). One that has not earned
 * it places a frame only when nothing else can.
 */
export const EARNED_MIN_AGREEMENT = 0.6;
/** A source that has not earned its place may bridge a gap in the earned ones this long at most:
 *  an earned source has to have placed a frame this recently and to place one again this soon. */
export const STAND_IN_BRIDGE_MS = 1000;

const MS_PER_S = 1000;
const HALF = 0.5;
const ROUND_3 = 1000;
const ROUND_2 = 100;
const MIN_FOR_VOTE = 3;
const MIN_FOR_DISPUTE = 2;

export type Overruled = "jumped" | "frozen" | "outvoted";

export type HandoffPoint = {
  t: number;
  x: number;
  y: number;
  confidence: number;
  /** Ids of the sources that placed this frame; empty when nobody could. */
  winners: string[];
  /** Sources that offered a movement and were refused, with why. */
  overruled: { id: string; why: Overruled }[];
  /** Two sources disagreed across the window on this frame. */
  disputed: boolean;
  /** False when nobody could place this frame: the position is the last one, carried. */
  placed: boolean;
};

export type HandoffReport = {
  frames: number;
  /** Frames each source won alone, and frames it won together with another. */
  wonAlone: Record<string, number>;
  wonTogether: Record<string, number>;
  /** Frames each source was refused on, by reason. */
  overruled: Record<string, Partial<Record<Overruled, number>>>;
  /** Frames nobody could place. */
  unplaced: number;
  disputed: number;
  /** Times the winner changed from one source set to another. */
  handoffs: number;
  /** Per source measured with the other ruler: its units per path metre, or null when it could
   *  not be set against the path's ruler (then it kept its own units). */
  rulerRatio: Record<string, number | null>;
  /** Per source not on the path's ruler: how well its movement agreed with the ruler's across the
   *  take, and whether that earned it the right to win frames. */
  earned: Record<string, { agreement: number; earned: boolean }>;
  /** Sources that could not be set against the path's ruler and so placed nothing. */
  unmeasured: string[];
  /** Per source on another clock: the shift applied (ms) and how well the movements then agreed. */
  clock: Record<string, { shiftMs: number; agreement: number; applied: boolean }>;
  settings: HandoffSettings;
};

export type HandoffResult = { points: HandoffPoint[]; report: HandoffReport };

const round3 = (v: number) => Math.round(v * ROUND_3) / ROUND_3;
const round2 = (v: number) => Math.round(v * ROUND_2) / ROUND_2;
const median = (values: number[]) => {
  const s = [...values].sort((a, b) => a - b);
  return s.length ? s[Math.floor(s.length * HALF)] : NaN;
};

type Seen = { y: number; x: number; confidence: number } | null;

function medianInterval(samples: HandoffSample[]): number {
  const gaps = samples.slice(1).map((s, i) => s.t - samples[i].t).filter((g) => g > 0);
  return gaps.length ? median(gaps) : MIN_GAP_MS;
}

/** Index of the last time at or before t in a sorted list, or -1. */
function lastAtOrBefore(times: number[], t: number): number {
  const search = (lo: number, hi: number): number => {
    if (lo > hi) return hi;
    const mid = Math.floor((lo + hi) * HALF);
    return times[mid] <= t ? search(mid + 1, hi) : search(lo, mid - 1);
  };
  return search(0, times.length - 1);
}

/** A source's reading on each time of the clock: carried between two reads close enough together. */
function onClock(samples: HandoffSample[], clock: number[], shiftMs: number): Seen[] {
  const sorted = [...samples].sort((a, b) => a.t - b.t);
  const maxGap = Math.max(MIN_GAP_MS, MAX_GAP_INTERVALS * medianInterval(sorted));
  const times = sorted.map((s) => s.t);
  return clock.map((time) => {
    const t = time - shiftMs;
    const at = lastAtOrBefore(times, t);
    const a = sorted[at];
    const b = sorted[at + 1];
    if (!a || a.t > t) return null;
    if (!b) return a.t === t ? { y: a.y, x: a.x ?? 0, confidence: a.confidence } : null;
    if (b.t - a.t > maxGap) return a.t === t ? { y: a.y, x: a.x ?? 0, confidence: a.confidence } : null;
    const f = b.t === a.t ? 0 : (t - a.t) / (b.t - a.t);
    return {
      y: a.y + (b.y - a.y) * f,
      x: (a.x ?? 0) + ((b.x ?? 0) - (a.x ?? 0)) * f,
      confidence: Math.min(a.confidence, b.confidence),
    };
  });
}

/** Travel across the window around frame i, or null when the source was not seen at both ends. */
function windowTravel(seen: Seen[], clock: number[], i: number): number | null {
  const from = clock.findIndex((t) => t >= clock[i] - HANDOFF_WINDOW_MS);
  const after = clock.findIndex((t) => t > clock[i] + HANDOFF_WINDOW_MS);
  const to = after === -1 ? clock.length - 1 : after - 1;
  const a = seen[from];
  const b = seen[to];
  return a && b && to > from ? b.y - a.y : null;
}

/** The movement of the path's own ruler on each frame: the confidence-weighted mean of its sources. */
function referenceSeries(seenByRuler: Seen[][], frames: number): (number | null)[] {
  return Array.from({ length: frames }, (_, i) => {
    const present = seenByRuler.map((s) => s[i]).filter((s): s is NonNullable<Seen> => s != null);
    const weight = present.reduce((sum, s) => sum + s.confidence, 0);
    return present.length && weight > 0 ? present.reduce((sum, s) => sum + s.y * s.confidence, 0) / weight : null;
  });
}

const steps = (series: (number | null)[]) =>
  series.map((v, i) => (i > 0 && v != null && series[i - 1] != null ? v - (series[i - 1] as number) : null));

function agreement(a: (number | null)[], b: (number | null)[]): { r: number; n: number } {
  const pairs = a.map((v, i) => [v, b[i]] as const).filter((p): p is readonly [number, number] => p[0] != null && p[1] != null);
  const n = pairs.length;
  if (n < RULER_MIN_FRAMES) return { r: 0, n };
  const ma = pairs.reduce((s, p) => s + p[0], 0) / n;
  const mb = pairs.reduce((s, p) => s + p[1], 0) / n;
  const cov = pairs.reduce((s, p) => s + (p[0] - ma) * (p[1] - mb), 0);
  const va = pairs.reduce((s, p) => s + (p[0] - ma) * (p[0] - ma), 0);
  const vb = pairs.reduce((s, p) => s + (p[1] - mb) * (p[1] - mb), 0);
  return { r: va > 0 && vb > 0 ? cov / Math.sqrt(va * vb) : 0, n };
}

/** The shift (ms) that lines a source on another clock up with the path's ruler, by movement. */
export function clockShift(samples: HandoffSample[], clock: number[], reference: (number | null)[]): { shiftMs: number; agreement: number } {
  const referenceSteps = steps(reference);
  const count = Math.floor((CLOCK_SEARCH_MS + CLOCK_SEARCH_MS) / CLOCK_STEP_MS) + 1;
  const tried = Array.from({ length: count }, (_, k) => {
    const shiftMs = -CLOCK_SEARCH_MS + k * CLOCK_STEP_MS;
    const seen = onClock(samples, clock, shiftMs).map((s) => (s ? s.y : null));
    return { shiftMs, agreement: Math.abs(agreement(steps(seen), referenceSteps).r) };
  });
  // The best agreement wins; between two as good, the smaller shift (a lifter standing still
  // agrees equally at every shift).
  const atZero = tried.find((t) => t.shiftMs === 0) ?? { shiftMs: 0, agreement: 0 };
  return tried.reduce((best, t) => (t.agreement > best.agreement + CLOCK_BETTER_BY ? t : best), atZero);
}

/** A source's units per path metre, from frames where both were sure and the path moved. */
export function rulerRatio(seen: Seen[], reference: (number | null)[], referenceSure: boolean[], clock: number[], unit = 1): number | null {
  const pairs = clock
    .map((_, i) => {
      const own = seen[i]?.confidence != null && (seen[i] as NonNullable<Seen>).confidence >= RULER_SURE_CONFIDENCE ? windowTravel(seen, clock, i) : null;
      const ref = referenceSure[i] ? windowTravel(reference.map((y) => (y == null ? null : { y, x: 0, confidence: 1 })), clock, i) : null;
      return own != null && ref != null && Math.abs(ref) >= MOVING_TRAVEL_M * HALF * unit ? { own, ref } : null;
    })
    .filter((p): p is { own: number; ref: number } => p != null);
  if (pairs.length < RULER_MIN_FRAMES) return null;
  const ratio = pairs.reduce((s, p) => s + p.own * p.ref, 0) / pairs.reduce((s, p) => s + p.ref * p.ref, 0);
  return Number.isFinite(ratio) && ratio > 0 ? ratio : null;
}

/** With no frame clock given: an even one across every source, at the densest source's pace. */
function evenClock(sources: HandoffSource[]): number[] {
  const withReads = sources.filter((s) => s.samples.length > 0);
  if (!withReads.length) return [];
  const densest = withReads.reduce((best, s) => (s.samples.length > best.samples.length ? s : best));
  const step = Math.max(1, medianInterval([...densest.samples].sort((a, b) => a.t - b.t)));
  const times = withReads.flatMap((s) => s.samples.map((p) => p.t));
  const from = times.reduce((m, t) => Math.min(m, t), Number.POSITIVE_INFINITY);
  const to = times.reduce((m, t) => Math.max(m, t), Number.NEGATIVE_INFINITY);
  return Array.from({ length: Math.floor((to - from) / step) + 1 }, (_, i) => from + i * step);
}

type Offer = { id: string; dy: number; dx: number; confidence: number; travel: number | null; onRuler: boolean };

function judge(all: Offer[], maxSpeedMps: number, mayStandIn: boolean, unit: number): { kept: Offer[]; overruled: { id: string; why: Overruled }[] } {
  // Sources that earned their place are judged among themselves; the rest stand in only when
  // none of those has an offer on this frame, and only to bridge a short gap between them.
  const earnedOffers = all.filter((o) => o.onRuler);
  const standIns = mayStandIn ? all : [];
  const offers = earnedOffers.length ? earnedOffers : standIns;
  // A jump against the source's own last sighting is refused by the caller; here, a source whose
  // whole window ran faster than a load can is refused too.
  const jumped = offers.filter((o) => Math.abs(o.travel ?? 0) > (unit * maxSpeedMps * (HANDOFF_WINDOW_MS + HANDOFF_WINDOW_MS)) / MS_PER_S);
  const afterJump = offers.filter((o) => !jumped.includes(o));
  // Sitting still is only wrong when a source overwatch is SURE of moved: a plate resting at
  // lockout while faintly seen wrists wander is the plate being right.
  const sureAndMoving = (o: Offer) => o.confidence >= RULER_SURE_CONFIDENCE && Math.abs(o.travel ?? 0) >= MOVING_TRAVEL_M * unit;
  const still = (o: Offer) => o.travel != null && Math.abs(o.travel) < FROZEN_TRAVEL_M * unit;
  const sureAndStill = afterJump.filter((o) => o.confidence >= RULER_SURE_CONFIDENCE && still(o)).length;
  const frozen = afterJump.filter((o) => still(o) && afterJump.some((other) => other !== o && sureAndMoving(other)) && sureAndStill <= 1);
  const afterFrozen = afterJump.filter((o) => !frozen.includes(o));
  const travels = afterFrozen.map((o) => o.travel).filter((t): t is number => t != null);
  const middle = travels.length >= MIN_FOR_VOTE ? median(travels) : null;
  const outvoted = middle == null ? [] : afterFrozen.filter((o) => o.travel != null && Math.abs(o.travel - middle) > OUTVOTED_M * unit);
  return {
    kept: afterFrozen.filter((o) => !outvoted.includes(o)),
    overruled: [
      ...jumped.map((o) => ({ id: o.id, why: "jumped" as const })),
      ...frozen.map((o) => ({ id: o.id, why: "frozen" as const })),
      ...outvoted.map((o) => ({ id: o.id, why: "outvoted" as const })),
    ],
  };
}

function isDisputed(kept: Offer[], unit: number): boolean {
  const travels = kept.map((o) => o.travel).filter((t): t is number => t != null);
  return travels.length >= MIN_FOR_DISPUTE && Math.max(...travels) - Math.min(...travels) > DISPUTED_M * unit;
}

/**
 * Build the path. `clock` is the frame times (ms) the path is drawn on; with none given it is the
 * read times of the densest source on the shared clock.
 */
export function handOffFrames(sources: HandoffSource[], given: Partial<HandoffSettings> = {}, clockIn?: number[]): HandoffResult {
  const settings: HandoffSettings = { ...HANDOFF_DEFAULTS, ...given };
  const shared = sources.filter((s) => !s.otherClock && s.samples.length > 0);
  const clock = clockIn ?? evenClock(sources);
  const frames = clock.length;
  const unit = settings.unitsPerMetre > 0 ? settings.unitsPerMetre : 1;
  const trustOf = (kind: HandoffKind) => (kind === "hand" ? settings.handTrust : settings.objectTrust);

  const isRuler = (s: HandoffSource) => s.ruler ?? s.kind === settings.ruler;
  // A source on another clock is lined up with the hands on the shared clock (the object, when no
  // hand is on it). Agreement of movement needs no common ruler.
  const sharedHands = shared.filter((s) => s.kind === "hand");
  const clockReference = referenceSeries((sharedHands.length ? sharedHands : shared).map((s) => onClock(s.samples, clock, 0)), frames);
  const hasReference = clockReference.some((v) => v != null);

  const clockRecord: HandoffReport["clock"] = {};
  const seenById = new Map<string, Seen[]>();
  sources.forEach((s) => {
    if (!s.otherClock || !hasReference) {
      seenById.set(s.id, onClock(s.samples, clock, 0));
      return;
    }
    const found = clockShift(s.samples, clock, clockReference);
    const applied = found.agreement >= CLOCK_MIN_AGREEMENT;
    clockRecord[s.id] = { shiftMs: found.shiftMs, agreement: round2(found.agreement), applied };
    seenById.set(s.id, onClock(s.samples, clock, applied ? found.shiftMs : 0));
  });

  // One ruler: every source that is not the path's ruler is set against it.
  const ownRuler = sources.filter(isRuler);
  const reference = referenceSeries(ownRuler.map((s) => seenById.get(s.id) ?? []), frames);
  const referenceSure = Array.from({ length: frames }, (_, i) =>
    ownRuler.some((s) => ((seenById.get(s.id) ?? [])[i]?.confidence ?? 0) >= RULER_SURE_CONFIDENCE),
  );
  const ratioRecord: HandoffReport["rulerRatio"] = {};
  const ratioOf = new Map<string, number>();
  const offRuler = new Set<string>();
  // A source that could not be set against the path's ruler at all is in units nobody knows: it
  // is recorded and places nothing.
  const unmeasured = new Set<string>();
  const earnedRecord: HandoffReport["earned"] = {};
  sources
    .filter((s) => !isRuler(s))
    .forEach((s) => {
      const measured = ownRuler.length ? rulerRatio(seenById.get(s.id) ?? [], reference, referenceSure, clock, unit) : null;
      const ratio = s.sameUnits ? 1 : measured;
      ratioRecord[s.id] = ratio == null ? null : round3(ratio);
      ratioOf.set(s.id, ratio ?? 1);
      if (!ownRuler.length) return;
      const seen = seenById.get(s.id) ?? [];
      const sureReference = reference.map((v, i) => (referenceSure[i] ? v : null));
      const agreed = agreement(steps(seen.map((v) => (v ? v.y : null))), steps(sureReference)).r;
      const earned = ratio != null && agreed >= EARNED_MIN_AGREEMENT;
      earnedRecord[s.id] = { agreement: round2(agreed), earned };
      if (!earned) offRuler.add(s.id);
      if (ratio == null) unmeasured.add(s.id);
    });

  const scaled = new Map<string, Seen[]>(
    sources.map((s) => {
      const k = ratioOf.get(s.id) ?? 1;
      return [s.id, (seenById.get(s.id) ?? []).map((v) => (v ? { y: v.y / k, x: v.x / k, confidence: Math.min(1, v.confidence * trustOf(s.kind)) } : null))];
    }),
  );

  const report: HandoffReport = {
    frames,
    wonAlone: {},
    wonTogether: {},
    overruled: {},
    unplaced: 0,
    disputed: 0,
    handoffs: 0,
    rulerRatio: ratioRecord,
    earned: earnedRecord,
    unmeasured: [...unmeasured],
    clock: clockRecord,
    settings,
  };

  // Where an earned source can place a frame, so a stand-in is only ever a bridge between two.
  const offerAt = (id: string, i: number) => {
    const seen = scaled.get(id) ?? [];
    return i > 0 && seen[i] != null && seen[i - 1] != null && Math.min((seen[i] as NonNullable<Seen>).confidence, (seen[i - 1] as NonNullable<Seen>).confidence) >= settings.minConfidence;
  };
  const earnedIds = sources.filter((s) => !offRuler.has(s.id)).map((s) => s.id);
  const earnedTimes = clock.filter((_, i) => earnedIds.some((id) => offerAt(id, i)));
  const bridged = clock.map((t) => {
    const at = lastAtOrBefore(earnedTimes, t);
    const before = at >= 0 ? earnedTimes[at] : null;
    const after = at + 1 < earnedTimes.length ? earnedTimes[at + 1] : null;
    return before != null && after != null && t - before <= STAND_IN_BRIDGE_MS && after - t <= STAND_IN_BRIDGE_MS;
  });
  const noneEarned = earnedIds.length === 0;

  // Each source keeps the offset between where it is and where the path is, so the path does not
  // step when the frame changes hands. A source that comes back after frames NOBODY could place
  // keeps its old offset: what it moved while unseen is the path's movement, recovered. One that
  // comes back after others placed the frames rejoins where the path is.
  type Anchor = { dx: number; dy: number; lastSeenT: number; placedSince: boolean };
  const anchors = new Map<string, Anchor>();
  const state = { x: 0, y: 0, lastWinners: "", started: false };
  const points = clock.map((t, i): HandoffPoint => {
    const present = sources.flatMap((s) => {
      const now = (scaled.get(s.id) ?? [])[i];
      return now && now.confidence >= settings.minConfidence && !unmeasured.has(s.id) ? [{ id: s.id, now, seen: scaled.get(s.id) ?? [] }] : [];
    });
    const offers: (Offer & { dtSeconds: number })[] = present.map((p) => {
      const anchor = anchors.get(p.id);
      const rejoin = !anchor || anchor.placedSince;
      const dx = rejoin ? 0 : p.now.x + (anchor as Anchor).dx - state.x;
      const dy = rejoin ? 0 : p.now.y + (anchor as Anchor).dy - state.y;
      const sinceMs = anchor ? t - anchor.lastSeenT : MS_PER_S;
      return {
        id: p.id,
        dx,
        dy,
        confidence: p.now.confidence,
        travel: windowTravel(p.seen, clock, i),
        onRuler: !offRuler.has(p.id),
        dtSeconds: Math.max(sinceMs / MS_PER_S, 1 / MS_PER_S),
      };
    });
    const tooFast = offers.filter((o) => Math.abs(o.dy) > unit * settings.maxSpeedMps * o.dtSeconds);
    const judged = judge(offers.filter((o) => !tooFast.includes(o)), settings.maxSpeedMps, !state.started || noneEarned || bridged[i], unit);
    const overruled = [...tooFast.map((o) => ({ id: o.id, why: "jumped" as const })), ...judged.overruled];
    const kept = judged.kept;
    overruled.forEach((o) => {
      const bag = (report.overruled[o.id] ??= {});
      bag[o.why] = (bag[o.why] ?? 0) + 1;
    });
    const disputed = isDisputed(kept, unit);
    if (disputed) report.disputed++;
    const placed = kept.length > 0;
    const top = kept.reduce((m, o) => Math.max(m, o.confidence), 0);
    const winners = kept.filter((o) => top - o.confidence <= settings.evenMargin);
    const weight = winners.reduce((sum, o) => sum + o.confidence, 0);
    if (placed) {
      state.y += winners.reduce((sum, o) => sum + o.dy * o.confidence, 0) / weight;
      state.x += winners.reduce((sum, o) => sum + o.dx * o.confidence, 0) / weight;
      state.started = true;
    } else {
      report.unplaced++;
    }
    // Every source seen on this frame is re-anchored to the path as it now stands; one that was
    // refused as a jump keeps its old anchor so a single bad read does not move it.
    const jumpedIds = tooFast.map((o) => o.id);
    anchors.forEach((anchor) => Object.assign(anchor, { placedSince: anchor.placedSince || placed }));
    present
      .filter((p) => placed && !jumpedIds.includes(p.id))
      .forEach((p) => anchors.set(p.id, { dx: state.x - p.now.x, dy: state.y - p.now.y, lastSeenT: t, placedSince: false }));
    present
      .filter((p) => !placed && !anchors.has(p.id))
      .forEach((p) => anchors.set(p.id, { dx: state.x - p.now.x, dy: state.y - p.now.y, lastSeenT: t, placedSince: false }));
    const ids = winners.map((o) => o.id).sort();
    const won = ids.length === 1 ? report.wonAlone : report.wonTogether;
    ids.forEach((id) => Object.assign(won, { [id]: (won[id] ?? 0) + 1 }));
    const key = ids.join("+");
    if (placed && state.lastWinners && key !== state.lastWinners) report.handoffs++;
    if (placed) state.lastWinners = key;
    return { t, x: state.x, y: state.y, confidence: top, winners: ids, overruled, disputed, placed };
  });

  return { points, report };
}

/** One letter per source for the stored trace: l and r the wrists, o the object, joined when even. */
export function winnersTag(winners: string[], letterOf: Record<string, string>): string {
  return winners.map((id) => letterOf[id] ?? "?").sort().join("");
}
