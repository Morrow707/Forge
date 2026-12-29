/**
 * Runs the plate reader over the saved copy of a take (use-av-body-tracking.ts) and turns what it
 * read into a bar path measured by the plate itself (plate-ruler.ts).
 *
 * Two passes, both started the moment the saved copy exists, so they overlap Apple's own file read
 * (Rule #3: speed up, never cut):
 *  1. THE WHOLE PICTURE, at low detail, a few times a second. This is where the plate ON THE BAR is
 *     told from plates on a rack: it is the one that moves. Measured 2026-12-21 on the five 12-18
 *     bench clips: this pass alone found the same plate, within 4px, as reading every frame.
 *  2. A SQUARE AROUND THAT PLATE's rest, at the same input size, so the plate is four times larger
 *     to the detector. Visited coarse to fine, so a pass cut short still spans the take.
 *
 * The take waits at most PLATE_READER_BUDGET_MS after Apple is done where the plate leads, and
 * PLATE_READER_RECORD_ONLY_BUDGET_MS where it only records (plus a grace for the read in
 * progress); what was read by then is what is used. Nothing here can refuse a take (Rule #1): any
 * failure records why and the take saves exactly as it would have without it.
 */
import {
  PLATE_DIAMETER_M,
  plateReadRegion,
  plateRulerTraceCm,
  plateRulerTrack,
  restingPlates,
  type PlateBox,
  type PlateRead,
  type PlateRulerReport,
  type PlateRulerTrack,
  type ReadBounds,
} from "./plate-ruler";

export const PLATE_READER_MODEL_NAME = "forge-equipment-detector-v3-5-yolov8n";
/** How long the take waits for the plate reader once Apple's read is done. Uncalibrated: the first
 *  phone takes' `regionMs` and `regionReads` say what a phone manages in it. */
export const PLATE_READER_BUDGET_MS = 20000;
/** The wait on a lift where the plate's reading is recorded and does not lead: short, because no
 *  number the athlete sees is waiting on it. */
export const PLATE_READER_RECORD_ONLY_BUDGET_MS = 6000;
/**
 * WHERE THE PLATE LEADS, THE TAKE WAITS FOR AN EVEN READ (2026-12-22). The first bench filmed with
 * this reader was cut short on all five sets, and that read was dense over the start of the clip
 * and thin over the rest. The pass around the plate fills the whole clip evenly
 * before it adds detail anywhere (regionReadOrder), and on a lift where the plate may lead the
 * take waits past its budget, up to this long, for the pass to have covered the whole clip at
 * EVEN_READ_STRIDE. Nothing waits forever and nothing is refused: at the limit, what was read is
 * what is used, and the decision (plate-ruler-read.ts) says whether that was enough.
 */
export const PLATE_READER_LEAD_MAX_MS = 45000;
/** Every this-many-th planned moment, over the whole clip, is the even read a leading plate waits for. */
export const EVEN_READ_STRIDE = 2;
/** Once the budget is spent, the read in progress gets this long before the take moves on. */
const STOP_GRACE_MS = 2000;
/** The saved copy's frame rate, near enough: one read is planned per frame. */
const READ_HZ = 30;
/** The whole-picture pass reads every this-many-th planned moment. */
const SEED_STRIDE = 4;
const HALF_STRIDE = 2;
const FINE_STRIDE = 8;
/** The odd moments, in the order they are visited: each group spans the whole clip. */
const FINE_PHASES = [1, 1 + SEED_STRIDE, 1 + HALF_STRIDE, 1 + HALF_STRIDE + SEED_STRIDE];
/** The longest take it plans reads for; a longer one is read over its first this-many seconds. */
const MAX_SECONDS = 90;
/** The detector's input, in pixels a side: the locked look always, and the first look unless the
 *  lift asks for a larger one (`plateFirstLookInput`, shared/camera-tunables-by-lift.ts). */
export const PLATE_READER_INPUT = 320;
/** The object classes a lift asks the phone's detector for when it has plates on a bar. */
export const PLATE_READER_TRACKING_MODES: readonly string[] = ["plate", "barbell"];
export const BUDGET_POLL_MS = 250;

type Region = { x: number; y: number; side: number };
export type PlateClipReader = {
  /** The detector it reads with; absent (a test's fake), the shared one's name is recorded. */
  model?: string;
  clipWidth: number;
  clipHeight: number;
  duration: number;
  readAt: (t: number, region: Region, inputSize: number) => Promise<PlateBox[] | null>;
  stats?: () => { staleRetries: number; staleDropped: number; seekTimeouts: number; hazeLevel?: number | null };
  close: () => void;
};

export type PlateReaderReport = {
  model: string;
  ran: boolean;
  unavailableBecause: string | null;
  /** Reads that were the picture from before the seek: asked again, and left unread if still old. */
  staleRetries?: number;
  staleDropped?: number;
  /** Seeks the view never answered. */
  seekTimeouts?: number;
  /** How hazy the take's picture measured (haze.ts). Recorded; nothing acts on it. */
  hazeLevel?: number | null;
  /** Whether the pass around the plate covered the whole clip at every EVEN_READ_STRIDE-th moment. */
  evenReadDone?: boolean;
  /** How long past its budget the take waited for that even read. */
  waitedPastBudgetMs?: number;
  /** From the saved copy existing to the report. */
  durationMs: number;
  modelLoadMs: number | null;
  readsPlanned: number;
  /** The whole-picture pass. */
  seedReads: number;
  seedMs: number;
  /** The first look's size in pixels a side, so its time per read can be costed against the locked look's. */
  seedInput: number;
  /** The pass around the plate. */
  regionReads: number;
  regionMs: number;
  cutShortByBudget: boolean;
  /** Whether the whole-picture pass reached the end of the clip. When it did not, what was read
   *  covers only the start of the take and is never the set's numbers (plate-ruler-read.ts). */
  coversWholeTake: boolean;
  region: Region | null;
  /** Which pass the bar path was built from: the pass around the plate once it has read at least
   *  as many moments as the whole-picture pass, the whole-picture pass before that. */
  builtFrom: "region" | "seed" | null;
  ruler: PlateRulerReport | null;
};

export type PlateReaderResult = {
  report: PlateReaderReport;
  track: PlateRulerTrack | null;
  /** The plate's own bar path in the stored trace's shape (cm from the first point), or null. */
  traceCm: ReturnType<typeof plateRulerTraceCm> | null;
  /** What the bar path was built from, for tests and replays. Never stored with a take. */
  reads: PlateRead[];
  bounds: ReadBounds | null;
};

export type PlateReaderRun = {
  abandon: () => void;
  /** Waits inside the budget, then reports. Never throws. With `leadMaxMs`, waits past the budget,
   *  up to that long, for the even read (PLATE_READER_LEAD_MAX_MS says why). */
  /** `waitFor` says what the lead waits past the budget for: the even read around the plate (a lift
   *  whose set is read from the plate), or only the whole-picture first look reaching the end of the clip
   *  (a lift where the plate sets the size of the hands' reading). */
  finish: (budgetMs?: number, leadMaxMs?: number, waitFor?: "even_read" | "first_look") => Promise<PlateReaderResult>;
  /** Settles when the reader has stopped reading the clip for any reason (done, failed, abandoned
   *  or finished). The other clip readers wait on it where the plate leads, so one reader has the
   *  phone's video decoder at a time. Never rejects. */
  idle: Promise<void>;
};

const message = (err: unknown) => (err instanceof Error ? err.message : String(err));
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
export function emptyPlateReaderReport(unavailableBecause: string | null, durationMs: number): PlateReaderReport {
  return {
    model: PLATE_READER_MODEL_NAME,
    ran: false,
    unavailableBecause,
    durationMs,
    modelLoadMs: null,
    readsPlanned: 0,
    seedReads: 0,
    seedMs: 0,
    seedInput: PLATE_READER_INPUT,
    regionReads: 0,
    regionMs: 0,
    cutShortByBudget: false,
    coversWholeTake: false,
    region: null,
    builtFrom: null,
    ruler: null,
  };
}

/** One line for the debug console. */
export function describePlateReader(r: PlateReaderReport): string {
  if (!r.ran) return `plate reader: nothing read (${r.unavailableBecause ?? "no reason recorded"})`;
  const ruler = r.ruler
    ? `plate followed on ${r.ruler.followed} of ${r.ruler.reads} reads, ${r.ruler.travelHeights} plate heights of travel`
    : "no moving plate found";
  return (
    `plate reader: ${r.seedReads} whole-picture reads in ${r.seedMs}ms, ${r.regionReads} of ${r.readsPlanned} around the plate in ${r.regionMs}ms` +
    `${r.cutShortByBudget ? " (cut short by its budget)" : ""}; built from ${r.builtFrom ?? "nothing"}; ${ruler}`
  );
}

/** The whole picture as one square the detector can be handed: the long side, centred. */
export function wholePictureRegion(clipWidth: number, clipHeight: number): Region {
  const side = Math.max(clipWidth, clipHeight);
  return { x: Math.round((clipWidth - side) / HALF_STRIDE), y: Math.round((clipHeight - side) / HALF_STRIDE), side };
}

/**
 * The planned moments' indexes in the order the pass around the plate visits them. EVERY GROUP
 * SPANS THE WHOLE CLIP, so a pass cut short anywhere has read the take evenly: the moments halfway
 * between the whole-picture reads, then the whole-picture moments (the clip is now read at every
 * second moment throughout), then the odd moments in four groups. Visiting the odd moments in
 * clip order straight after the first group leaves a pass cut short dense over the start of the
 * clip (often before the first rep) and thin over the reps: the first phone bench, 2026-12-22.
 */
export function regionReadOrder(count: number): number[] {
  const all = Array.from({ length: count }, (_, k) => k);
  return [
    ...all.filter((k) => k % SEED_STRIDE === HALF_STRIDE),
    ...all.filter((k) => k % SEED_STRIDE === 0),
    ...FINE_PHASES.flatMap((phase) => all.filter((k) => k % FINE_STRIDE === phase)),
  ];
}

/** How many reads around the plate make the even read: every EVEN_READ_STRIDE-th planned moment. */
export const evenReadCount = (planned: number) => Math.ceil(planned / EVEN_READ_STRIDE);

/** Where the pass around the plate looks: around the plate that moved; with no moving plate found,
 *  around the plate seen most; null when no plate was seen at all. */
export function regionFromSeed(seed: PlateRead[], clipWidth: number, clipHeight: number): Region | null {
  const moving = plateRulerTrack(seed, null, PLATE_DIAMETER_M, true);
  if (moving) return plateReadRegion(moving.report.rest, clipWidth, clipHeight);
  const [resting] = restingPlates(seed);
  return resting ? plateReadRegion({ centreX: resting.cx, top: resting.top, height: resting.h }, clipWidth, clipHeight) : null;
}

type Progress = {
  planned: number;
  seed: Map<number, PlateRead>;
  region: Map<number, PlateRead>;
  seedMs: number;
  seedDone: boolean;
  regionMs: number;
  regionStartedAt: number | null;
  where: Region | null;
  clip: { width: number; height: number } | null;
  done: boolean;
  /** Moments around the plate the reader was asked for so far, read or not: the even read is done
   *  when the first two groups have been asked for, however many came back. */
  regionAsked: number;
  stats: { staleRetries: number; staleDropped: number; seekTimeouts: number; hazeLevel: number | null } | null;
  model: string | null;
};

const inOrder = (reads: Map<number, PlateRead>) => Array.from(reads.values()).sort((a, b) => a.t - b.t);

/**
 * Opens the model and the clip as soon as `blobPromise` resolves and starts reading at once.
 * `openReader` is openPlateReader in the app (loaded on demand) and a fake in the tests.
 */
export function startPlateReader(
  blobPromise: Promise<Blob>,
  openReader: (url: string) => Promise<PlateClipReader>,
  firstLookInput: number = PLATE_READER_INPUT,
): PlateReaderRun {
  const startedAt = performance.now();
  const state: { stopAt: number; abandoned: boolean; url: string | null; reader: PlateClipReader | null; openedAt: number | null } = {
    stopAt: Number.POSITIVE_INFINITY,
    abandoned: false,
    url: null,
    reader: null,
    openedAt: null,
  };
  const progress: Progress = { planned: 0, seed: new Map(), region: new Map(), seedMs: 0, seedDone: false, regionMs: 0, regionStartedAt: null, where: null, clip: null, done: false, regionAsked: 0, stats: null, model: null };
  const stopped = () => state.abandoned || performance.now() > state.stopAt;
  const cleanUp = () => {
    const s = state.reader?.stats?.();
    if (s) progress.stats = { staleRetries: s.staleRetries, staleDropped: s.staleDropped, seekTimeouts: s.seekTimeouts, hazeLevel: s.hazeLevel ?? null };
    state.reader?.close();
    state.reader = null;
    if (state.url) URL.revokeObjectURL(state.url);
    state.url = null;
  };

  const readPass = async (
    reader: PlateClipReader,
    indexes: number[],
    region: Region,
    into: Map<number, PlateRead>,
    inputSize: number,
    asked?: () => void,
  ): Promise<void> => {
    await indexes.reduce<Promise<void>>(async (prev, k) => {
      await prev;
      if (stopped()) return;
      const t = k / READ_HZ;
      const boxes = await reader.readAt(t, region, inputSize);
      if (boxes && !stopped()) into.set(k, { t, boxes });
      asked?.();
    }, Promise.resolve());
  };

  const work: Promise<string | null> = (async () => {
    try {
      const blob = await blobPromise;
      state.url = URL.createObjectURL(blob);
      const reader = await openReader(state.url);
      if (state.abandoned) {
        reader.close();
        return "abandoned";
      }
      state.reader = reader;
      progress.model = reader.model ?? null;
      state.openedAt = performance.now();
      progress.clip = { width: reader.clipWidth, height: reader.clipHeight };
      progress.planned = Math.max(0, Math.floor(Math.min(reader.duration, MAX_SECONDS) * READ_HZ));
      const all = Array.from({ length: progress.planned }, (_, k) => k);
      const seedAt = performance.now();
      // IN CLIP ORDER, AT FULL DENSITY (measured 2026-12-29). Visiting every eighth moment first, so
      // a first look cut short still spans the clip, was tried and taken out: on the sixteen 12-21
      // and 12-28 squat and RDL clips the plate's range read off that thinner pass sat 3.1% from the
      // OVR on the squat (one set 9.3% out) against 1.2% off the full pass, because a squat's
      // turnaround falls between reads. A dense read of the first reps is the better ruler: the
      // phone's own cut-short reads of 12-28 measured the range within 2.7% on four squats.
      await readPass(reader, all.filter((k) => k % SEED_STRIDE === 0), wholePictureRegion(reader.clipWidth, reader.clipHeight), progress.seed, firstLookInput);
      progress.seedMs = Math.round(performance.now() - seedAt);
      progress.seedDone = !stopped();
      progress.where = regionFromSeed(inOrder(progress.seed), reader.clipWidth, reader.clipHeight);
      if (!progress.where) return stopped() ? null : "no plate seen in the take";
      const regionAt = performance.now();
      progress.regionStartedAt = regionAt;
      await readPass(reader, regionReadOrder(progress.planned), progress.where, progress.region, PLATE_READER_INPUT, () => {
        progress.regionAsked += 1;
      });
      progress.regionMs = Math.round(performance.now() - regionAt);
      progress.done = !stopped();
      return null;
    } catch (err) {
      return message(err);
    }
  })();

  const idleGate: { release: () => void } = { release: () => {} };
  const released = new Promise<void>((resolve) => {
    idleGate.release = resolve;
  });
  const evenReadDone = () => progress.done || (progress.planned > 0 && progress.regionAsked >= evenReadCount(progress.planned));
  const workSettled = async (): Promise<void> => {
    await work;
  };
  return {
    idle: Promise.race([workSettled(), released]),
    abandon() {
      state.abandoned = true;
      cleanUp();
      idleGate.release();
    },
    async finish(budgetMs = PLATE_READER_BUDGET_MS, leadMaxMs = 0, waitFor: "even_read" | "first_look" = "even_read") {
      const elapsed = () => Math.round(performance.now() - startedAt);
      try {
        const budgetEndsAt = performance.now() + budgetMs;
        const hardStopAt = budgetEndsAt + Math.max(0, leadMaxMs);
        // New reads stop at the budget, unless the plate leads and the even read is still coming:
        // then at the even read, or at the lead limit, whichever is first.
        const timeToStop = () => {
          const now = performance.now();
          const waitedFor = waitFor === "first_look" ? progress.seedDone : evenReadDone();
          return now >= hardStopAt || (now >= budgetEndsAt && (leadMaxMs <= 0 || waitedFor));
        };
        state.stopAt = hardStopAt;
        const pollUntilStop = async (): Promise<null> => {
          if (timeToStop()) return null;
          await sleep(BUDGET_POLL_MS);
          return pollUntilStop();
        };
        const early = await Promise.race([work, pollUntilStop()]);
        state.stopAt = Math.min(state.stopAt, performance.now());
        // The read in progress gets a moment to come back before the take moves on.
        const failed = early ?? (await Promise.race([work, sleep(STOP_GRACE_MS).then(() => null)]));
        const waitedPastBudgetMs = Math.max(0, Math.round(performance.now() - budgetEndsAt));
        const cutShort = !progress.done && !failed;
        // Anything still in flight stops writing into the maps from here.
        state.stopAt = 0;
        cleanUp();
        idleGate.release();
        const useRegion = progress.where != null && progress.region.size >= progress.seed.size && progress.region.size > 0;
        const reads = useRegion ? inOrder(progress.region) : inOrder(progress.seed);
        const bounds: ReadBounds | null = useRegion && progress.where
          ? { x: progress.where.x, y: progress.where.y, width: progress.where.side, height: progress.where.side }
          : null;
        // The whole-picture reads are followed with the looser size line they need.
        const track = reads.length ? plateRulerTrack(reads, bounds, PLATE_DIAMETER_M, !useRegion) : null;
        const builtFrom = useRegion ? "region" : "seed";
        const regionMs = progress.regionMs || (progress.regionStartedAt != null ? Math.round(performance.now() - progress.regionStartedAt) : 0);
        const seedMs = progress.seedMs || (state.openedAt != null ? Math.round(performance.now() - state.openedAt) : 0);
        const report: PlateReaderReport = {
          ...emptyPlateReaderReport(failed, elapsed()),
          model: progress.model ?? PLATE_READER_MODEL_NAME,
          ran: progress.seed.size > 0,
          modelLoadMs: state.openedAt != null ? Math.round(state.openedAt - startedAt) : null,
          readsPlanned: progress.planned,
          seedReads: progress.seed.size,
          seedMs,
          seedInput: firstLookInput,
          regionReads: progress.region.size,
          regionMs,
          cutShortByBudget: cutShort,
          staleRetries: progress.stats?.staleRetries ?? 0,
          staleDropped: progress.stats?.staleDropped ?? 0,
          seekTimeouts: progress.stats?.seekTimeouts ?? 0,
          hazeLevel: progress.stats?.hazeLevel ?? null,
          evenReadDone: evenReadDone(),
          waitedPastBudgetMs: leadMaxMs > 0 ? waitedPastBudgetMs : 0,
          coversWholeTake: progress.seedDone,
          region: progress.where,
          builtFrom: track ? builtFrom : null,
          ruler: track ? track.report : null,
        };
        return { report, track, traceCm: track ? plateRulerTraceCm(track) : null, reads, bounds };
      } catch (err) {
        cleanUp();
        idleGate.release();
        return { report: emptyPlateReaderReport(message(err), elapsed()), track: null, traceCm: null, reads: [], bounds: null };
      }
    },
  };
}
