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
/** Once the budget is spent, the read in progress gets this long before the take moves on. */
const STOP_GRACE_MS = 2000;
/** The saved copy's frame rate, near enough: one read is planned per frame. */
const READ_HZ = 30;
/** The whole-picture pass reads every this-many-th planned moment. */
const SEED_STRIDE = 4;
const HALF_STRIDE = 2;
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
  clipWidth: number;
  clipHeight: number;
  duration: number;
  readAt: (t: number, region: Region, inputSize: number) => Promise<PlateBox[] | null>;
  close: () => void;
};

export type PlateReaderReport = {
  model: string;
  ran: boolean;
  unavailableBecause: string | null;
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
  /** Waits inside the budget, then reports. Never throws. */
  finish: (budgetMs?: number) => Promise<PlateReaderResult>;
};

const message = (err: unknown) => (err instanceof Error ? err.message : String(err));
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
/** The budget is the phone's clock, never one timer (third-skeleton-runner.ts says why). */
async function untilClock(at: () => number): Promise<void> {
  if (performance.now() >= at()) return;
  await sleep(Math.min(BUDGET_POLL_MS, Math.max(0, at() - performance.now())));
  await untilClock(at);
}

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

/** The planned moments' indexes in the order the pass around the plate visits them: the moments
 *  halfway between the whole-picture reads, then the odd ones, then the whole-picture moments. */
export function regionReadOrder(count: number): number[] {
  const all = Array.from({ length: count }, (_, k) => k);
  return [
    ...all.filter((k) => k % SEED_STRIDE === HALF_STRIDE),
    ...all.filter((k) => k % HALF_STRIDE === 1),
    ...all.filter((k) => k % SEED_STRIDE === 0),
  ];
}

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
  const progress: Progress = { planned: 0, seed: new Map(), region: new Map(), seedMs: 0, seedDone: false, regionMs: 0, regionStartedAt: null, where: null, clip: null, done: false };
  const stopped = () => state.abandoned || performance.now() > state.stopAt;
  const cleanUp = () => {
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
  ): Promise<void> => {
    await indexes.reduce<Promise<void>>(async (prev, k) => {
      await prev;
      if (stopped()) return;
      const t = k / READ_HZ;
      const boxes = await reader.readAt(t, region, inputSize);
      if (boxes && !stopped()) into.set(k, { t, boxes });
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
      state.openedAt = performance.now();
      progress.clip = { width: reader.clipWidth, height: reader.clipHeight };
      progress.planned = Math.max(0, Math.floor(Math.min(reader.duration, MAX_SECONDS) * READ_HZ));
      const all = Array.from({ length: progress.planned }, (_, k) => k);
      const seedAt = performance.now();
      await readPass(reader, all.filter((k) => k % SEED_STRIDE === 0), wholePictureRegion(reader.clipWidth, reader.clipHeight), progress.seed, firstLookInput);
      progress.seedMs = Math.round(performance.now() - seedAt);
      progress.seedDone = !stopped();
      progress.where = regionFromSeed(inOrder(progress.seed), reader.clipWidth, reader.clipHeight);
      if (!progress.where) return stopped() ? null : "no plate seen in the take";
      const regionAt = performance.now();
      progress.regionStartedAt = regionAt;
      await readPass(reader, regionReadOrder(progress.planned), progress.where, progress.region, PLATE_READER_INPUT);
      progress.regionMs = Math.round(performance.now() - regionAt);
      progress.done = !stopped();
      return null;
    } catch (err) {
      return message(err);
    }
  })();

  return {
    abandon() {
      state.abandoned = true;
      cleanUp();
    },
    async finish(budgetMs = PLATE_READER_BUDGET_MS) {
      const elapsed = () => Math.round(performance.now() - startedAt);
      try {
        state.stopAt = performance.now() + budgetMs;
        const failed = await Promise.race([work, untilClock(() => state.stopAt + STOP_GRACE_MS).then(() => null)]);
        const cutShort = !progress.done && !failed;
        // Anything still in flight stops writing into the maps from here.
        state.stopAt = 0;
        cleanUp();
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
          ran: progress.seed.size > 0,
          modelLoadMs: state.openedAt != null ? Math.round(state.openedAt - startedAt) : null,
          readsPlanned: progress.planned,
          seedReads: progress.seed.size,
          seedMs,
          seedInput: firstLookInput,
          regionReads: progress.region.size,
          regionMs,
          cutShortByBudget: cutShort,
          coversWholeTake: progress.seedDone,
          region: progress.where,
          builtFrom: track ? builtFrom : null,
          ruler: track ? track.report : null,
        };
        return { report, track, traceCm: track ? plateRulerTraceCm(track) : null, reads, bounds };
      } catch (err) {
        cleanUp();
        return { report: emptyPlateReaderReport(message(err), elapsed()), track: null, traceCm: null, reads: [], bounds: null };
      }
    },
  };
}
