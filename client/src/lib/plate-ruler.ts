/**
 * THE PLATE IS ITS OWN RULER (2026-12-20).
 *
 * A bumper or 45lb plate is 45cm across. If its box is 145 pixels tall and its top edge moves 116
 * pixels, the bar moved 36cm, wherever the phone was put down. No LiDAR, no body ruler, no wrist:
 * the plate carries its own scale at its own distance from the lens.
 *
 * Measured on the five 2026-12-18 bench sets filmed from the foot of the bench (hands' track as
 * filmed: -19.6 / +1.4 / +36.9 / -21.5 / +9.4% of the OVR's range). The plate's own track through
 * the same rep code: +4.2 / +2.8 / +6.1 / +2.3 / +1.6%, with no setting fitted to those sets.
 *
 * The rules, each of which was a measured failure before it was a rule:
 *
 * - THE PLATE IS LOCKED WHERE IT RESTS. The densest cluster of confident boxes (same place, same
 *   size) is the plate sitting on the rack or the floor before anyone moves it. It is found from
 *   the boxes alone, never from where the wrists are.
 * - THE BAR'S PLATE IS THE ONE THAT MOVES. Every resting plate is followed through the take; a
 *   plate on a rack or a tree never travels, so the one with the most travel is the one on the bar.
 * - THE TOP EDGE PLACES THE BAR, NOT THE BOX'S CENTRE. Knees and thighs cover the bottom of the
 *   plate at the bottom of a press. The box then loses height from below; its top edge is still
 *   the plate's top edge.
 * - THE SIZE COMES FROM WHOLE-BOX FRAMES ONLY, and it is allowed to change with where the plate is
 *   in the picture: a phone tilted down sees the plate come nearer as the bar goes up (3-4% taller
 *   at lockout on 12-18). The height is fitted as a straight line against the top edge's position
 *   on the frames where the box was whole, and the travel is added up at that local size.
 * - A FRAME THE PLATE WAS NOT SEEN ON IS A GAP, never a guess. The caller decides what fills it.
 *
 * Pure: boxes in, a track in metres and a record of how it was made out. Nothing here can refuse
 * a take; with no plate found it returns null and the take reads exactly as it did before.
 */

/** One plate-class box on one read of the clip, in clip pixels (y down). */
export type PlateBox = { x1: number; y1: number; x2: number; y2: number; c: number };
/** Every plate-class box the reader saw at clip time `t` (seconds). */
export type PlateRead = { t: number; boxes: PlateBox[] };

/** A standard 45lb / 20kg plate's diameter. */
export const PLATE_DIAMETER_M = 0.45;

/** A box this sure may start a resting cluster. Weaker boxes can still continue a track. */
const SEED_MIN_CONFIDENCE = 0.5;
/** A box this sure may continue a track: a half-hidden plate is found, just weakly. */
export const FOLLOW_MIN_CONFIDENCE = 0.1;
/** Boxes within these fractions of a plate height (position) and of the box's own size are the
 *  same resting plate. */
const REST_POSITION_FRACTION = 0.08;
const REST_WIDTH_FRACTION = 0.2;
const REST_HEIGHT_FRACTION = 0.15;
/** How many resting clusters are followed to see which one moves. */
const MAX_RESTING_PLATES = 4;
/** A resting cluster needs this many reads to be a plate and not a flicker. */
const MIN_REST_READS = 8;
/** A followed box keeps within this fraction of the plate's recent width, is no shorter than this
 *  fraction of the resting height (its bottom may be hidden) and no taller than this multiple of
 *  its recent whole height. */
const FOLLOW_WIDTH_FRACTION = 0.15;
/** The same, for boxes read off the whole picture at low detail (plate-reader-runner.ts pass 1):
 *  a plate 35px tall is boxed 72 to 105px wide at clip scale from one read to the next (12-18
 *  set 4, where the tighter line lost the plate as it left the rack). */
const COARSE_FOLLOW_WIDTH_FRACTION = 0.35;
const FOLLOW_MIN_HEIGHT_FRACTION = 0.3;
const FOLLOW_MAX_HEIGHT_FRACTION = 1.08;
/** How fast the plate's remembered size follows the boxes it is seen in. */
const SIZE_FOLLOW_RATE = 0.3;
/** How far the plate may move between two reads it was seen on: a fixed slack plus the fastest a
 *  bar moves (the bar's own 3 m/s plausibility gate, as plate heights per second). */
const FOLLOW_SLACK_HEIGHTS = 0.12;
const FOLLOW_MAX_SPEED_MPS = 3;
/** Unseen for longer than this, the plate is picked up again only by a box that is plainly a
 *  whole plate: sure, the resting width and height, and within reach of where it was last seen.
 *  Somebody walking in front of the rack is boxed as "plate" at 0.6-0.95 on a few frames (12-18
 *  set 2, 1.0-2.6s), at the wrong size; a half-hidden plate cannot restart a track either. */
const LOST_AFTER_SECONDS = 0.3;
const REACQUIRE_MIN_CONFIDENCE = 0.5;
const REACQUIRE_WIDTH_FRACTION = 0.2;
const REACQUIRE_MIN_HEIGHT_FRACTION = 0.85;
const REACQUIRE_MAX_HEIGHT_FRACTION = 1.15;
const REACQUIRE_REACH_HEIGHTS = 1.6;
/** THE PLATE CAME BACK A DIFFERENT SIZE, AND STAYED THAT SIZE (2026-12-29). A plate that leaves the
 *  rack toward the phone, turning as it comes, is boxed half again as wide within a few reads: on
 *  12-29 bench set 1 it rested 69px wide and was pressed at 107 to 118, the detector 0.6 to 0.94
 *  sure of it, and the size lines above turned every one of those boxes away (the plate followed
 *  on 55% of the reads, 7 reps of 8). A lost plate is also picked up by a sure box inside these
 *  wider size lines when the reads straight after it hold a sure box of that same size beside it:
 *  somebody passing the rack is boxed "plate" on a few frames at changing sizes, and the plate is
 *  the same size on every frame. */
const RESIZED_MIN_WIDTH_FRACTION = 0.6;
const RESIZED_MAX_WIDTH_FRACTION = 1.8;
const RESIZED_MIN_HEIGHT_FRACTION = 0.85;
const RESIZED_MAX_HEIGHT_FRACTION = 1.3;
/** Confirmed by this many of the next RESIZED_CONFIRM_WINDOW_READS reads, all within
 *  RESIZED_CONFIRM_WINDOW_SECONDS. Half a second's reads and not a tighter run: in the haze of
 *  12-29 set 1 the detector was sure of the plate on about every other read, and asking for five
 *  of the next seven lost it again (6 reps of 8 against 8 of 8). */
const RESIZED_CONFIRMING_READS = 5;
const RESIZED_CONFIRM_WINDOW_READS = 15;
const RESIZED_SAME_SIZE_FRACTION = 0.1;
const RESIZED_CONFIRM_WINDOW_SECONDS = 0.5;
/** A box within this many pixels of the edge of the picture that was read is cut by it, and a
 *  cut box is not a whole object. */
const EDGE_MARGIN_PX = 2;
/** The plate has left its rest once its top edge is this fraction of its height away from it. */
const MOVED_FRACTION = 0.1;
/** A box is whole when its height is within this fraction of the tallest boxes of the lift. */
const WHOLE_FRACTION = 0.93;
const WHOLE_REFERENCE_PERCENTILE = 0.9;
/** Fewer whole frames than this and the size is one number (the median), not a fitted line. */
const MIN_WHOLE_FOR_FIT = 20;
/** A fitted line whose slope says the plate changes size by more than this fraction of itself per
 *  plate-height of travel is a bad fit, not perspective (12-18 measured 0.004-0.06). */
const MAX_SIZE_CHANGE_PER_HEIGHT = 0.15;
/** Under this slope the size is treated as one number. */
const FLAT_SLOPE = 1e-4;
/** The plate on the bar travelled at least this fraction of its own height. */
const MIN_TRAVEL_HEIGHTS = 0.3;
/** Travel is read between these percentiles of the top edge, so one stray box is not travel. */
const TRAVEL_LOW_PERCENTILE = 0.05;
const TRAVEL_HIGH_PERCENTILE = 0.95;
/** THE PLATE IS NEVER IN TWO PLACES. While the followed box is this far (in plate heights) from
 *  the resting place, a second box that is the resting plate (same place, same size) on at least
 *  this share of the stretch, and this many reads, means the followed box was not the plate: a
 *  torso boxed as a plate walking away from the rack (12-18 set 2, 19.4-20.9s, a 59cm "lift"
 *  after the bar was re-racked). That stretch is dropped. */
const GHOST_AWAY_HEIGHTS = 0.5;
const GHOST_REST_SEEN_SHARE = 0.25;
const GHOST_MIN_REST_READS = 3;
const GHOST_REST_MIN_CONFIDENCE = 0.15;
/** Reads this close together in time belong to one stretch away from the rest. */
const GHOST_STRETCH_GAP_SECONDS = 0.5;
/** A STRAY STRETCH BESIDE A LONG LIFT IS NOT THE PLATE. The lift is one long stretch away from the
 *  rest (a rack lift: 159-187 reads on the five 12-18 bench sets) or several alike (a lift from the
 *  floor, one per rep). Somebody getting up in front of the rack leaves stretches of 1-16 reads.
 *  A stretch with under this share of the longest stretch's reads is dropped. */
const STRAY_STRETCH_SHARE = 0.25;
const HALF = 2;
const CM_PER_M = 100;
const MS_PER_S = 1000;
const DECIMAL = 10;
const HUNDREDTHS = 100;

export type PlateRulerPoint = { t: number; x: number; y: number; confidence: number };

export type PlateRulerReport = {
  /** Reads of the clip handed in, and how many of them held the followed plate. */
  reads: number;
  followed: number;
  /** Resting plates found, and how many of them travelled. */
  restingPlates: number;
  movingPlates: number;
  /** The plate at rest: reads in the cluster, its box in clip pixels. */
  rest: { reads: number; centreX: number; top: number; width: number; height: number };
  /** Reads after the plate left its rest, and how many of those had a whole box. */
  moved: number;
  whole: number;
  /** The plate's height on whole frames (median), and the line fitted against the top edge:
   *  height = slope * top + intercept. Slope 0 when too few whole frames to fit. */
  heightPx: number;
  heightFit: { slope: number; intercept: number };
  /** Top-edge travel, 5th to 95th percentile, in plate heights. */
  travelHeights: number;
  /** Width over height of the resting box: 1 face-on, small edge-on. */
  aspect: number;
  /** Median confidence of the followed boxes. */
  medianConfidence: number;
  /** Longest stretch with no followed box after the plate first moved, seconds. */
  longestGapSeconds: number;
  /** Followed reads dropped because the plate was seen resting somewhere else at the same time. */
  ghostReadsDropped: number;
  /** Followed reads dropped as short stray stretches away from the rest beside the lift. */
  strayReadsDropped: number;
};

export type PlateRulerTrack = {
  /** The bar's height from the plate, in metres at the plate's own scale, y down, relative to the
   *  first point; t in milliseconds on the clip's clock. x is the plate's sideways travel. */
  points: PlateRulerPoint[];
  report: PlateRulerReport;
};

const sorted = (values: number[]) => [...values].sort((a, b) => a - b);
const median = (values: number[]) => {
  const s = sorted(values);
  return s.length ? s[Math.floor(s.length / HALF)] : NaN;
};
const percentile = (values: number[], q: number) => {
  const s = sorted(values);
  return s.length ? s[Math.min(s.length - 1, Math.max(0, Math.round(q * (s.length - 1))))] : NaN;
};
const round = (v: number, digits = 1) => Math.round(v * DECIMAL ** digits) / DECIMAL ** digits;
const centreX = (b: PlateBox) => (b.x1 + b.x2) / HALF;

type Flat = { read: number; cx: number; top: number; w: number; h: number };
export type RestingPlate = { reads: number; readIndexes: number[]; cx: number; top: number; w: number; h: number };

const sameRestingPlate = (o: Flat, b: Flat) =>
  Math.abs(o.cx - b.cx) < REST_POSITION_FRACTION * b.h &&
  Math.abs(o.top - b.top) < REST_POSITION_FRACTION * b.h &&
  Math.abs(o.w - b.w) < REST_WIDTH_FRACTION * b.w &&
  Math.abs(o.h - b.h) < REST_HEIGHT_FRACTION * b.h;

function densestCluster(pool: Flat[]): Flat[] {
  return pool.reduce<Flat[]>((best, b) => {
    const near = pool.filter((o) => sameRestingPlate(o, b));
    return near.length > best.length ? near : best;
  }, []);
}

function restsFrom(pool: Flat[], found: RestingPlate[]): RestingPlate[] {
  if (found.length >= MAX_RESTING_PLATES || pool.length < MIN_REST_READS) return found;
  const best = densestCluster(pool);
  if (best.length < MIN_REST_READS) return found;
  const used = new Set(best);
  const rest: RestingPlate = {
    reads: best.length,
    readIndexes: best.map((b) => b.read),
    cx: median(best.map((b) => b.cx)),
    top: median(best.map((b) => b.top)),
    w: median(best.map((b) => b.w)),
    h: median(best.map((b) => b.h)),
  };
  return restsFrom(pool.filter((b) => !used.has(b)), [...found, rest]);
}

/** The plates sitting still: clusters of confident boxes in the same place at the same size,
 *  densest first, each box used once. */
export function restingPlates(reads: PlateRead[], bounds: ReadBounds | null = null): RestingPlate[] {
  const pool: Flat[] = reads.flatMap((r, read) =>
    r.boxes
      .filter((b) => b.c >= SEED_MIN_CONFIDENCE && !cutByEdge(b, bounds))
      .map((b) => ({ read, cx: centreX(b), top: b.y1, w: b.x2 - b.x1, h: b.y2 - b.y1 })),
  );
  return restsFrom(pool, []);
}

type Followed = { top: (number | null)[]; bottom: (number | null)[]; cx: (number | null)[]; c: (number | null)[] };
type Cursor = { cx: number; top: number; t: number; w: number; h: number };
export type ReadBounds = { x: number; y: number; width: number; height: number };

/** Cut by the top or bottom of the picture that was read. A plate cut at the side still shows its
 *  full height and its top edge (12-18 set 2: the plate ran off the right of the frame at lockout). */
const cutByEdge = (b: PlateBox, bounds: ReadBounds | null) =>
  bounds != null && (b.y1 <= bounds.y + EDGE_MARGIN_PX || b.y2 >= bounds.y + bounds.height - EDGE_MARGIN_PX);

function nearestPlateSizedBox(boxes: PlateBox[], rest: RestingPlate, at: Cursor, t: number, bounds: ReadBounds | null, plateDiameterM: number, coarse: boolean): PlateBox | null {
  const dt = Math.abs(t - at.t);
  const lost = dt > LOST_AFTER_SECONDS;
  const reach = lost ? REACQUIRE_REACH_HEIGHTS * at.h : at.h * (FOLLOW_SLACK_HEIGHTS + (FOLLOW_MAX_SPEED_MPS / plateDiameterM) * dt);
  const followWidth = coarse ? COARSE_FOLLOW_WIDTH_FRACTION : FOLLOW_WIDTH_FRACTION;
  const widthFraction = lost ? Math.max(REACQUIRE_WIDTH_FRACTION, followWidth) : followWidth;
  const minHeight = lost ? REACQUIRE_MIN_HEIGHT_FRACTION * at.h : FOLLOW_MIN_HEIGHT_FRACTION * rest.h;
  const maxHeight = (lost ? REACQUIRE_MAX_HEIGHT_FRACTION : FOLLOW_MAX_HEIGHT_FRACTION) * at.h;
  const within = boxes
    .filter((b) => b.c >= (lost ? REACQUIRE_MIN_CONFIDENCE : FOLLOW_MIN_CONFIDENCE))
    .filter((b) => !cutByEdge(b, bounds))
    .filter((b) => Math.abs(b.x2 - b.x1 - at.w) <= widthFraction * at.w)
    .filter((b) => b.y2 - b.y1 <= maxHeight && b.y2 - b.y1 >= minHeight)
    .map((b) => ({ b, d: Math.hypot(centreX(b) - at.cx, b.y1 - at.top) }))
    .filter((x) => x.d <= reach);
  return within.length ? within.reduce((a, x) => (x.d < a.d ? x : a)).b : null;
}

const sizeOf = (b: PlateBox) => ({ w: b.x2 - b.x1, h: b.y2 - b.y1 });
const sameSize = (a: PlateBox, b: PlateBox) =>
  Math.abs(sizeOf(a).w - sizeOf(b).w) <= RESIZED_SAME_SIZE_FRACTION * sizeOf(a).w && Math.abs(sizeOf(a).h - sizeOf(b).h) <= RESIZED_SAME_SIZE_FRACTION * sizeOf(a).h;

/** A lost plate come back at a new size: the sure box nearest where it was, inside the wider size
 *  lines, that the reads after it (in the direction being followed) confirm at that same size. */
function resizedPlateBox(reads: PlateRead[], order: number[], position: number, at: Cursor, bounds: ReadBounds | null, plateDiameterM: number): PlateBox | null {
  const here = reads[order[position]];
  if (Math.abs(here.t - at.t) <= LOST_AFTER_SECONDS) return null;
  const later = order
    .slice(position + 1, position + 1 + RESIZED_CONFIRM_WINDOW_READS)
    .map((i) => reads[i])
    .filter((r) => Math.abs(r.t - here.t) <= RESIZED_CONFIRM_WINDOW_SECONDS);
  const stepReach = (from: PlateRead, to: PlateRead, h: number) => h * (FOLLOW_SLACK_HEIGHTS + (FOLLOW_MAX_SPEED_MPS / plateDiameterM) * Math.abs(to.t - from.t));
  const confirmed = (b: PlateBox) =>
    later.reduce<{ last: PlateBox; lastRead: PlateRead; seen: number }>(
      (run, r) => {
        const next = r.boxes
          .filter((o) => o.c >= REACQUIRE_MIN_CONFIDENCE && sameSize(b, o))
          .find((o) => Math.hypot(centreX(o) - centreX(run.last), o.y1 - run.last.y1) <= stepReach(run.lastRead, r, sizeOf(b).h));
        return next ? { last: next, lastRead: r, seen: run.seen + 1 } : run;
      },
      { last: b, lastRead: here, seen: 0 },
    ).seen >= RESIZED_CONFIRMING_READS;
  const candidates = here.boxes
    .filter((b) => b.c >= REACQUIRE_MIN_CONFIDENCE && !cutByEdge(b, bounds))
    .filter((b) => sizeOf(b).w >= RESIZED_MIN_WIDTH_FRACTION * at.w && sizeOf(b).w <= RESIZED_MAX_WIDTH_FRACTION * at.w)
    .filter((b) => sizeOf(b).h >= RESIZED_MIN_HEIGHT_FRACTION * at.h && sizeOf(b).h <= RESIZED_MAX_HEIGHT_FRACTION * at.h)
    .map((b) => ({ b, d: Math.hypot(centreX(b) - at.cx, b.y1 - at.top) }))
    .filter((x) => x.d <= REACQUIRE_REACH_HEIGHTS * Math.max(at.h, sizeOf(x.b).h))
    .sort((p, q) => p.d - q.d);
  return candidates.find((x) => confirmed(x.b))?.b ?? null;
}

/** The resting plate followed forwards and backwards through the take, one box per read at most:
 *  the plate-sized box nearest where the plate last was. "Plate-sized" is the plate's own recent
 *  size, not its size at rest: it grows a few percent as it comes off the rack toward the lens,
 *  and a torso boxed as a plate beside it is a fifth wider on the first frame it appears. */
export function followPlate(reads: PlateRead[], rest: RestingPlate, bounds: ReadBounds | null = null, plateDiameterM = PLATE_DIAMETER_M, coarse = false): Followed {
  const n = reads.length;
  const out: Followed = { top: Array(n).fill(null), bottom: Array(n).fill(null), cx: Array(n).fill(null), c: Array(n).fill(null) };
  const start = median(rest.readIndexes);
  const forwards = reads.map((_, i) => i).filter((i) => i >= start);
  const backwards = reads.map((_, i) => i).filter((i) => i <= start).reverse();
  const blend = (was: number, now: number) => was + SIZE_FOLLOW_RATE * (now - was);
  [forwards, backwards].forEach((order) => {
    order.reduce<Cursor>(
      (at, i, position) => {
        const usual = nearestPlateSizedBox(reads[i].boxes, rest, at, reads[i].t, bounds, plateDiameterM, coarse);
        const resized = usual ? null : resizedPlateBox(reads, order, position, at, bounds, plateDiameterM);
        const pick = usual ?? resized;
        if (!pick) return at;
        // A plate come back at a new size is taken at that size, not blended toward it.
        if (resized) {
          out.top[i] = resized.y1;
          out.bottom[i] = resized.y2;
          out.cx[i] = centreX(resized);
          out.c[i] = resized.c;
          return { cx: centreX(resized), top: resized.y1, t: reads[i].t, w: sizeOf(resized).w, h: sizeOf(resized).h };
        }
        out.top[i] = pick.y1;
        out.bottom[i] = pick.y2;
        out.cx[i] = centreX(pick);
        out.c[i] = pick.c;
        const h = pick.y2 - pick.y1;
        // A box with its bottom hidden does not teach the plate's height.
        return { cx: centreX(pick), top: pick.y1, t: reads[i].t, w: blend(at.w, pick.x2 - pick.x1), h: h >= WHOLE_FRACTION * at.h ? blend(at.h, h) : at.h };
      },
      { cx: rest.cx, top: rest.top, t: reads[start].t, w: rest.w, h: rest.h },
    );
  });
  return out;
}

function stretchesOf(indexes: number[], reads: PlateRead[]): number[][] {
  return indexes.reduce<number[][]>((runs, i) => {
    const last = runs[runs.length - 1];
    if (last && reads[i].t - reads[last[last.length - 1]].t <= GHOST_STRETCH_GAP_SECONDS) {
      last.push(i);
      return runs;
    }
    return [...runs, [i]];
  }, []);
}

/** Read indexes in short stray stretches away from the rest: see STRAY_STRETCH_SHARE. */
export function strayReads(reads: PlateRead[], rest: RestingPlate, f: Followed): number[] {
  const away = reads.map((_, i) => i).filter((i) => f.top[i] != null && Math.abs((f.top[i] as number) - rest.top) > MOVED_FRACTION * rest.h);
  const runs = stretchesOf(away, reads);
  const longest = runs.reduce((n, r) => Math.max(n, r.length), 0);
  return runs.filter((r) => r.length < STRAY_STRETCH_SHARE * longest).flat();
}

/** Read indexes whose followed box was somewhere the plate was not: see GHOST_AWAY_HEIGHTS. */
export function ghostReads(reads: PlateRead[], rest: RestingPlate, f: Followed): number[] {
  const restFlat: Flat = { read: 0, cx: rest.cx, top: rest.top, w: rest.w, h: rest.h };
  const restSeen = (i: number) =>
    reads[i].boxes.some(
      (b) => b.c >= GHOST_REST_MIN_CONFIDENCE && sameRestingPlate({ read: i, cx: centreX(b), top: b.y1, w: b.x2 - b.x1, h: b.y2 - b.y1 }, restFlat),
    );
  const away = reads
    .map((_, i) => i)
    .filter((i) => f.top[i] != null && Math.hypot((f.cx[i] as number) - rest.cx, (f.top[i] as number) - rest.top) > GHOST_AWAY_HEIGHTS * rest.h);
  const stretches = stretchesOf(away, reads);
  return stretches.flatMap((run) => {
    const seenAtRest = run.filter(restSeen).length;
    return seenAtRest >= GHOST_MIN_REST_READS && seenAtRest >= GHOST_REST_SEEN_SHARE * run.length ? run : [];
  });
}

/** Two follows are the same plate when they picked the same box on most of the reads both saw. */
const SAME_TRACK_SHARE = 0.8;
function sameTrack(a: Followed, b: Followed): boolean {
  const both = a.top.map((v, i) => i).filter((i) => a.top[i] != null && b.top[i] != null);
  if (both.length === 0) return false;
  return both.filter((i) => a.top[i] === b.top[i] && a.cx[i] === b.cx[i]).length >= SAME_TRACK_SHARE * both.length;
}

function lineFit(xs: number[], ys: number[]): { slope: number; intercept: number } {
  const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;
  const mx = mean(xs);
  const my = mean(ys);
  const sxx = xs.reduce((a, x) => a + (x - mx) * (x - mx), 0);
  if (!(sxx > 0)) return { slope: 0, intercept: my };
  const slope = xs.reduce((a, x, i) => a + (x - mx) * (ys[i] - my), 0) / sxx;
  return { slope, intercept: my - slope * mx };
}

/**
 * The bar's track from the plate alone. Null when no plate rested long enough to lock, or none
 * of the resting plates travelled.
 */
/** Two reads this close are neighbours for the jitter filter: one frame of a 24fps clip or faster. */
const JITTER_NEIGHBOUR_MS = 45;

export function plateRulerTrack(reads: PlateRead[], bounds: ReadBounds | null = null, plateDiameterM = PLATE_DIAMETER_M, coarse = false): PlateRulerTrack | null {
  if (reads.length < MIN_REST_READS) return null;
  const rests = restingPlates(reads, bounds);
  const candidates = rests.map((rest) => {
    const f = followPlate(reads, rest, bounds, plateDiameterM, coarse);
    const ghostly = ghostReads(reads, rest, f);
    const blank = (i: number) => {
      f.top[i] = null;
      f.bottom[i] = null;
      f.cx[i] = null;
      f.c[i] = null;
    };
    ghostly.forEach(blank);
    const strays = strayReads(reads, rest, f);
    strays.forEach(blank);
    const tops = f.top.filter((v): v is number => v != null);
    const travel = tops.length ? (percentile(tops, TRAVEL_HIGH_PERCENTILE) - percentile(tops, TRAVEL_LOW_PERCENTILE)) / rest.h : 0;
    return { rest, f, travel, followed: tops.length, ghosts: ghostly.length, strays: strays.length };
  });
  const travelled = candidates.filter((c) => c.travel >= MIN_TRAVEL_HEIGHTS);
  if (travelled.length === 0) return null;
  // One plate rests in several places over a take (on the rack before, on the rack after), and
  // each resting place leads to the same track. Plates are counted once: a track that shares
  // most of its boxes with an earlier one is that plate again.
  const moving = travelled.filter((c, k) => !travelled.slice(0, k).some((earlier) => sameTrack(earlier.f, c.f)));
  // The bar's plate: of the plates that travelled, the one that rested longest (the densest
  // cluster comes first), so the size and the "has it moved" line are read from its real rest.
  const chosen = moving[0];
  const { rest, f } = chosen;

  const seen = reads.map((_, i) => i).filter((i) => f.top[i] != null);
  const top = (i: number) => f.top[i] as number;
  const height = (i: number) => (f.bottom[i] as number) - top(i);
  const moved = seen.filter((i) => Math.abs(top(i) - rest.top) > MOVED_FRACTION * rest.h);
  const sized = moved.length >= MIN_WHOLE_FOR_FIT ? moved : seen;
  const wholeLine = WHOLE_FRACTION * percentile(sized.map(height), WHOLE_REFERENCE_PERCENTILE);
  const whole = sized.filter((i) => height(i) >= wholeLine);
  const heightPx = median(whole.map(height));
  const fitted = whole.length >= MIN_WHOLE_FOR_FIT ? lineFit(whole.map(top), whole.map(height)) : null;
  const fit = fitted && Math.abs(fitted.slope) <= MAX_SIZE_CHANGE_PER_HEIGHT ? fitted : { slope: 0, intercept: heightPx };
  // Travel added up at the plate's local size: with height = a*top + b, the integral of
  // d(top)/height is ln(height)/a. With a flat size it is top/height.
  const flat = Math.abs(fit.slope) < FLAT_SLOPE;
  const toMetres = (v: number) => {
    const local = fit.slope * v + fit.intercept;
    return flat || !(local > 0) ? (plateDiameterM * v) / heightPx : (plateDiameterM / fit.slope) * Math.log(local);
  };
  const first = seen[0];
  const y0 = toMetres(top(first));
  const x0 = f.cx[first] as number;
  const rawPoints: PlateRulerPoint[] = seen.map((i) => ({
    t: Math.round(reads[i].t * MS_PER_S),
    x: (((f.cx[i] as number) - x0) * plateDiameterM) / heightPx,
    y: toMetres(top(i)) - y0,
    confidence: f.c[i] as number,
  }));
  // READ-TO-READ JITTER (2026-12-21). A box's top edge wobbles about a centimetre between reads,
  // and a rep's range is read off its extremes, so the more reads a rep has the further the wobble
  // pushes them: the five 12-18 bench sets read +2.8 to +5.8% of the OVR at every frame against
  // -2.9 to +0.4% at every fourth. Where a read has a neighbour on each side within
  // JITTER_NEIGHBOUR_MS its height is the middle of the three (+0.6 to +4.1% on those sets);
  // sparser reads are left as read, because a median over reads far apart cuts real travel.
  const points = rawPoints.map((p, k) => {
    const before = rawPoints[k - 1];
    const next = rawPoints[k + 1];
    const dense = before != null && next != null && p.t - before.t <= JITTER_NEIGHBOUR_MS && next.t - p.t <= JITTER_NEIGHBOUR_MS;
    return dense ? { ...p, y: median([before.y, p.y, next.y]) } : p;
  });

  const firstMoved = moved[0];
  const after = firstMoved == null ? [] : seen.filter((i) => i >= firstMoved);
  const longestGapSeconds = after.reduce((longest, i, k) => (k === 0 ? longest : Math.max(longest, reads[i].t - reads[after[k - 1]].t)), 0);
  const HUNDREDTH_DIGITS = 2;
  const SLOPE_DIGITS = 4;
  return {
    points,
    report: {
      reads: reads.length,
      followed: seen.length,
      restingPlates: rests.length,
      movingPlates: moving.length,
      rest: { reads: rest.reads, centreX: round(rest.cx), top: round(rest.top), width: round(rest.w), height: round(rest.h) },
      moved: moved.length,
      whole: whole.length,
      heightPx: round(heightPx),
      heightFit: { slope: round(fit.slope, SLOPE_DIGITS), intercept: round(fit.intercept) },
      travelHeights: round(chosen.travel, HUNDREDTH_DIGITS),
      aspect: round(rest.w / rest.h, HUNDREDTH_DIGITS),
      medianConfidence: round(median(seen.map((i) => f.c[i] as number)), HUNDREDTH_DIGITS),
      longestGapSeconds: round(longestGapSeconds, HUNDREDTH_DIGITS),
      ghostReadsDropped: chosen.ghosts,
      strayReadsDropped: chosen.strays,
    },
  };
}

/** The track in the stored trace's shape (centimetres), for the replay harness and the export. */
export function plateRulerTraceCm(track: PlateRulerTrack): { t: number; x: number; y: number; c: number; s: "e" }[] {
  const cm = (v: number) => Math.round(v * CM_PER_M * HUNDREDTHS) / HUNDREDTHS;
  return track.points.map((p) => ({ t: p.t, x: cm(p.x), y: cm(p.y), c: Math.round(p.confidence * HUNDREDTHS) / HUNDREDTHS, s: "e" as const }));
}

const BOX_FIELDS = 4;
const CENTRE_X_ROW = 0;
const CENTRE_Y_ROW = 1;
const WIDTH_ROW = 2;
const HEIGHT_ROW = 3;
const DEFAULT_IOU_LIMIT = 0.5;

function overlapShare(a: PlateBox, b: PlateBox): number {
  const area = (x: PlateBox) => Math.max(0, x.x2 - x.x1) * Math.max(0, x.y2 - x.y1);
  const iw = Math.min(a.x2, b.x2) - Math.max(a.x1, b.x1);
  const ih = Math.min(a.y2, b.y2) - Math.max(a.y1, b.y1);
  if (iw <= 0 || ih <= 0) return 0;
  return (iw * ih) / (area(a) + area(b) - iw * ih);
}

/**
 * The detector's raw output (YOLOv8, no NMS in the graph: [1, 4 + classes, anchors], boxes as
 * centre x, centre y, width, height in input pixels) to plate boxes in clip pixels. `crop` is the
 * square of the clip that was drawn into the square input.
 */
export function decodePlateBoxes(
  output: Float32Array,
  anchors: number,
  classes: number,
  plateClass: number,
  inputSize: number,
  crop: { x: number; y: number; side: number },
  minConfidence = FOLLOW_MIN_CONFIDENCE,
  iouLimit = DEFAULT_IOU_LIMIT,
): PlateBox[] {
  const scale = crop.side / inputSize;
  const at = (row: number, a: number) => output[row * anchors + a];
  const otherClasses = Array.from({ length: classes }, (_, k) => k).filter((k) => k !== plateClass);
  const raw = Array.from({ length: anchors }, (_, a) => a)
    .filter((a) => at(BOX_FIELDS + plateClass, a) >= minConfidence)
    // A box that is surer of being another class is not a plate.
    .filter((a) => otherClasses.every((k) => at(BOX_FIELDS + k, a) <= at(BOX_FIELDS + plateClass, a)))
    .map((a): PlateBox => {
      const cx = at(CENTRE_X_ROW, a);
      const cy = at(CENTRE_Y_ROW, a);
      const w = at(WIDTH_ROW, a);
      const h = at(HEIGHT_ROW, a);
      return {
        x1: crop.x + (cx - w / HALF) * scale,
        y1: crop.y + (cy - h / HALF) * scale,
        x2: crop.x + (cx + w / HALF) * scale,
        y2: crop.y + (cy + h / HALF) * scale,
        c: at(BOX_FIELDS + plateClass, a),
      };
    })
    .sort((p, q) => q.c - p.c);
  return raw.reduce<PlateBox[]>((kept, b) => (kept.some((k) => overlapShare(b, k) > iouLimit) ? kept : [...kept, b]), []);
}

/** How many plate heights of picture the locked region spans, and its smallest side in pixels. */
const REGION_HEIGHTS = 4.6;
const MIN_REGION_SIDE = 320;
/** Where the resting plate's middle sits in the region, from its top: the lift happens below a
 *  racked plate more than above it. */
const REST_FROM_REGION_TOP = 0.42;

/** The square of the clip to read once the plate is locked: wide enough for the whole lift
 *  around where the plate rests. */
export function plateReadRegion(
  rest: { centreX: number; top: number; height: number },
  clipWidth: number,
  clipHeight: number,
): { x: number; y: number; side: number } {
  const side = Math.round(Math.min(clipWidth, clipHeight, Math.max(MIN_REGION_SIDE, REGION_HEIGHTS * rest.height)));
  const x = Math.round(Math.min(Math.max(0, rest.centreX - side / HALF), clipWidth - side));
  const y = Math.round(Math.min(Math.max(0, rest.top + rest.height / HALF - side * REST_FROM_REGION_TOP), clipHeight - side));
  return { x, y, side };
}
