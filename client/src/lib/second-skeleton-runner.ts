/**
 * Runs MediaPipe over the saved copy of a take, beside Apple's body tracker, for every native
 * tracker (use-av-body-tracking.ts). See second-skeleton.ts for how the two skeletons are put
 * together.
 *
 * Two passes, never more:
 *   1. An even pass through the clip, started the moment the saved copy exists, so it runs while
 *      Apple's own file read is still going (Rule #3: speed up, never cut).
 *   2. A search, once Apple's frames are in: overwatch has MediaPipe read every moment Apple lost
 *      the lifter or saw a key joint faintly, trying the frame either side when MediaPipe sees
 *      nobody at the moment itself.
 * Both stop at a deadline counted from when Apple finished, and say so. Nothing here can refuse a
 * take: any failure keeps Apple's frames exactly as they were and records why.
 */
import type { PoseFrame } from "./pose-tracking";
import type { PoseFrame as NativePoseFrame } from "./native-av-preview";
import {
  TEACHING_CONFIDENCE,
  combineSkeletons,
  timesToSearch,
  type LearnedSecondSkeleton,
  type SecondSkeletonReport,
  type SecondSkeletonSample,
} from "./second-skeleton";

/** What a take's diagnostics carry about the second skeleton. */
export type SecondSkeletonRunReport = SecondSkeletonReport & {
  ran: boolean;
  /** From the saved copy being ready to the combine, in milliseconds. */
  durationMs: number;
  samplesRead: number;
  searched: number;
  foundBySearch: number;
  stoppedEarlyBecause: "deadline" | null;
  unavailableBecause: string | null;
  /** WHERE THE TIME WENT (2026-12-07). A box jump's pass took 52s for 169 reads and never reached
   *  its search, where an RDL the same hour read 445 in 11s; `durationMs` alone could not say
   *  whether the clip opened late, each read was slow, or Apple was the one being waited for.
   *  Milliseconds: the copy becoming ready and the clip opening, the even pass, how long after
   *  the start Apple's frames arrived, and the search. Null where that step never ran. */
  timing?: { openedAfterMs: number | null; evenPassMs: number | null; appleReadyAfterMs: number | null; searchMs: number | null };
  /** WHY READS CAME BACK WITH NOBODY, and the slowest single read (2026-12-11). Three takes read
   *  1,095 moments and found a body on none; a bench's search spent 45s on two moments. Counts
   *  from the clip session (video-pose-analysis.ts PoseReadStats); null from a session that keeps none. */
  reads?: {
    reads: number;
    seekFailed: number;
    noPose: number;
    notPlausible: number;
    onePersonAsked: number;
    onePersonFound: number;
    slowestReadMs: number;
  } | null;
};

/** Reads per second in the even pass, and the most it takes on a long clip. */
const EVEN_PASS_HZ = 15;
const MAX_EVEN_SAMPLES = 450;
const MAX_SEARCHES = 150;
/** How long the take waits for MediaPipe after Apple has finished. Uncalibrated: the 915 timing log
 *  is what says what a phone needs. */
export const SECOND_SKELETON_EXTRA_WAIT_MS = 10000;
/** When MediaPipe sees nobody at a searched moment, it tries this far either side. */
/** Once stopped, the pass gets this long to finish the read it is on before the take moves on without it. */
const STOP_GRACE_MS = 3000;
const CAMERA_FPS = 30;
const NEIGHBOUR_SECONDS = 1 / CAMERA_FPS;

type ReadCounts = { reads: number; seekFailed: number; noPose: number; notPlausible: number; onePersonAsked: number; onePersonFound: number };
type Session = {
  stats?: () => ReadCounts;
  duration: number;
  readAt: (t: number) => Promise<PoseFrame | null>;
  close: () => void;
};

export type SecondSkeletonRun = {
  /** The take ended without a result (cancelled, or nothing to keep): stop reading and let go of the clip. */
  abandon: () => void;
  /** Waits (to the deadline), searches, combines. Never throws. */
  finish: (
    appleFrames: NativePoseFrame[],
    frameSize: { width: number; height: number } | null,
    learned?: LearnedSecondSkeleton | null,
  ) => Promise<{ frames: NativePoseFrame[]; report: SecondSkeletonRunReport; mediapipeFrames: PoseFrame[] }>;
};

const emptyReport = (unavailableBecause: string | null, durationMs: number): SecondSkeletonRunReport => ({
  ran: false,
  durationMs,
  samplesRead: 0,
  searched: 0,
  foundBySearch: 0,
  stoppedEarlyBecause: null,
  unavailableBecause,
  samplesWithBody: 0,
  agreement: {
    framesCompared: 0,
    jointsCompared: 0,
    medianErrorTorso: null,
    transform: null,
    timeOffsetSeconds: null,
    usable: false,
    notUsedBecause: null,
  },
  framesFilled: 0,
  jointsFilled: {},
  jointsReplacedAsJumped: 0,
  disputesKept: 0,
  otherPersonSkipped: 0,
  lifterChosenAmongSeveral: 0,
  usedAlone: false,
  teaching: { confidenceAtLeast: TEACHING_CONFIDENCE, frames: 0, joints: {}, errorMedianTorso: null, errorP90Torso: null },
  learnedVersion: null,
});

const message = (err: unknown) => (err instanceof Error ? err.message : String(err));
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Runs `step` on each item one after another, until `stop` says so. True when it stopped early. */
const inOrder = <T>(items: T[], step: (item: T) => Promise<void>, stop: () => boolean): Promise<boolean> =>
  items.reduce<Promise<boolean>>(async (prev, item) => {
    if ((await prev) || stop()) return true;
    await step(item);
    return false;
  }, Promise.resolve(false));

/**
 * Starts the even pass as soon as `blobPromise` resolves. `openSession` is the clip loader
 * (openPoseVideoSession in the app; a fake in the tests).
 */
export function startSecondSkeleton(
  blobPromise: Promise<Blob>,
  openSession: (url: string) => Promise<Session>,
): SecondSkeletonRun {
  const startedAt = performance.now();
  const frames: PoseFrame[] = [];
  let stopRequested = false;
  let sessionRef: Session | null = null;
  let urlRef: string | null = null;
  let evenPassStoppedEarly = false;
  let samplesRead = 0;
  let openedAt: number | null = null;
  let evenPassEndedAt: number | null = null;
  // Set when the take moved on without the pass: a clip that opens afterwards is closed at once.
  let abandoned = false;

  let slowestReadMs = 0;
  const timedRead = async (session: Session, t: number) => {
    const from = performance.now();
    const read = await session.readAt(t);
    slowestReadMs = Math.max(slowestReadMs, Math.round(performance.now() - from));
    return read;
  };

  const cleanUp = () => {
    sessionRef?.close();
    if (urlRef) URL.revokeObjectURL(urlRef);
  };

  const evenPass: Promise<string | null> = (async () => {
    try {
      const blob = await blobPromise;
      urlRef = URL.createObjectURL(blob);
      sessionRef = await openSession(urlRef);
      if (abandoned) {
        cleanUp();
        return "abandoned";
      }
      const session = sessionRef;
      openedAt = performance.now();
      const count = Math.min(MAX_EVEN_SAMPLES, Math.floor(session.duration * EVEN_PASS_HZ) + 1);
      const times = Array.from({ length: count }, (_, k) => (count > 1 ? (k * session.duration) / (count - 1) : 0));
      evenPassStoppedEarly = await inOrder(
        times,
        async (t) => {
          const read = await timedRead(session, t);
          samplesRead += 1;
          if (read) frames.push(read);
        },
        () => stopRequested,
      );
      evenPassEndedAt = performance.now();
      return null;
    } catch (err) {
      return message(err);
    }
  })();

  return {
    abandon() {
      stopRequested = true;
      abandoned = true;
      cleanUp();
    },
    async finish(appleFrames, frameSize, learned = null) {
      const appleDoneAt = performance.now();
      const deadline = appleDoneAt + SECOND_SKELETON_EXTRA_WAIT_MS;
      try {
        const evenPassOutcome = await Promise.race([evenPass, sleep(SECOND_SKELETON_EXTRA_WAIT_MS).then(() => "waiting")]);
        if (evenPassOutcome === "waiting") stopRequested = true;
        const settled = await Promise.race([evenPass, sleep(STOP_GRACE_MS).then(() => "still reading")]);
        if (settled === "still reading") {
          abandoned = true;
          cleanUp();
          return {
            frames: appleFrames,
            report: emptyReport("MediaPipe did not finish in time", Math.round(performance.now() - startedAt)),
            mediapipeFrames: [],
          };
        }
        const failure = settled;
        const session = sessionRef as Session | null;
        if (failure || !session) {
          cleanUp();
          return {
            frames: appleFrames,
            report: emptyReport(failure ?? "no clip to read", Math.round(performance.now() - startedAt)),
            mediapipeFrames: [],
          };
        }
        const asSamples = (list: PoseFrame[]): SecondSkeletonSample[] =>
          list.map((f) => ({ t: f.t, landmarks: f.landmarks, ...(f.others ? { others: f.others } : {}) }));
        const searchTimes = timesToSearch(appleFrames, asSamples(frames), session.duration, MAX_SEARCHES);
        let searched = 0;
        let foundBySearch = 0;
        const searchStartedAt = performance.now();
        // THE TAKE DOES NOT WAIT ON ONE SLOW READ (2026-12-11). The deadline was only looked at
        // between searches, and a bench's search spent 45s on two moments while the athlete stood
        // at "Analyzing". The search now races the deadline itself (plus the same grace the even
        // pass gets); what it found by then is used, and a read still running is left behind.
        let searchAbandoned = false;
        const searching = inOrder(
          searchTimes,
          async (t) => {
            searched += 1;
            const tries = [t, t + NEIGHBOUR_SECONDS, t - NEIGHBOUR_SECONDS];
            const found = await tries.reduce<Promise<PoseFrame | null>>(
              async (prev, at) => (await prev) ?? (searchAbandoned ? null : timedRead(session, at)),
              Promise.resolve(null),
            );
            if (found && !searchAbandoned) {
              foundBySearch += 1;
              frames.push(found);
            }
          },
          () => searchAbandoned || performance.now() > deadline,
        );
        const msToDeadline = Math.max(0, deadline - performance.now());
        const searchStoppedEarly = await Promise.race([
          searching,
          sleep(msToDeadline + STOP_GRACE_MS).then(() => {
            searchAbandoned = true;
            return true;
          }),
        ]);
        const readCounts = session.stats ? { ...session.stats(), slowestReadMs } : null;
        const searchMs = Math.round(performance.now() - searchStartedAt);
        cleanUp();
        const mediapipeFrames = [...frames].sort((a, b) => a.t - b.t);
        const combined = combineSkeletons(appleFrames, asSamples(mediapipeFrames), { frameSize: frameSize ?? undefined, learned });
        return {
          frames: combined.frames,
          mediapipeFrames,
          report: {
            ...combined.report,
            ran: true,
            durationMs: Math.round(performance.now() - startedAt),
            samplesRead,
            searched,
            foundBySearch,
            stoppedEarlyBecause: evenPassStoppedEarly || searchStoppedEarly ? "deadline" : null,
            unavailableBecause: null,
            timing: {
              openedAfterMs: openedAt != null ? Math.round(openedAt - startedAt) : null,
              evenPassMs: openedAt != null && evenPassEndedAt != null ? Math.round(evenPassEndedAt - openedAt) : null,
              appleReadyAfterMs: Math.round(appleDoneAt - startedAt),
              searchMs,
            },
            reads: readCounts,
          },
        };
      } catch (err) {
        cleanUp();
        return {
          frames: appleFrames,
          report: emptyReport(message(err), Math.round(performance.now() - startedAt)),
          mediapipeFrames: [],
        };
      }
    },
  };
}

const TWO_DECIMALS = 2;
const THREE_DECIMALS = 3;

/** One line for the debug console, so a take on a phone says what MediaPipe did and how long it took. */
/** The wrists' longest unseen stretch, Apple alone then with MediaPipe, for the debug console. */
function describeWristGaps(r: SecondSkeletonRunReport): string | null {
  const gaps = r.effect?.longestUnseenSeconds;
  if (!gaps) return null;
  const side = (name: string) => `${gaps[name]?.before ?? "never seen"}s -> ${gaps[name]?.after ?? "never seen"}s`;
  return `longest unseen: left wrist ${side("leftWrist")}, right wrist ${side("rightWrist")}`;
}

export function describeSecondSkeleton(r: SecondSkeletonRunReport): string {
  if (!r.ran) return `second skeleton (MediaPipe) did not run: ${r.unavailableBecause} after ${r.durationMs}ms`;
  const agreement = r.agreement.usable
    ? `agrees (median ${r.agreement.medianErrorTorso?.toFixed(TWO_DECIMALS)} torso, ${r.agreement.transform}, clock ${r.agreement.timeOffsetSeconds?.toFixed(THREE_DECIMALS)}s)`
    : `not used beside Apple (${r.agreement.notUsedBecause})`;
  const jointsFilled = Object.values(r.jointsFilled).reduce((a, b) => a + b, 0);
  return [
    `second skeleton (MediaPipe): ${r.samplesWithBody} reads with a body; ${r.samplesRead} even + ${r.searched} searched (${r.foundBySearch} found) in ${r.durationMs}ms`,
    agreement,
    r.usedAlone ? "used alone, Apple saw too little" : null,
    `${r.framesFilled} frames filled, ${jointsFilled} joints filled, ${r.jointsReplacedAsJumped} jumped joints replaced, ${r.disputesKept} disputes kept Apple`,
    r.stoppedEarlyBecause ? "stopped at the deadline" : null,
    r.reads
      ? `reads with nobody: ${r.reads.seekFailed} seek failed, ${r.reads.noPose} no pose, ${r.reads.notPlausible} not plausible; one-person model asked ${r.reads.onePersonAsked}, found ${r.reads.onePersonFound}; slowest read ${r.reads.slowestReadMs}ms`
      : null,
    describeWristGaps(r),
  ]
    .filter((part): part is string => part != null)
    .join("; ");
}
