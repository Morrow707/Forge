import { useRef } from "react";
import type { AvAnalysisFailure } from "@/lib/tracking-diagnostics";

/** A CRASH AFTER STOP STILL SAVES THE SET (Rule #1).
 *
 *  2026-11-30, build 883: a Back Squat and a Romanian Deadlift were filmed, both clips uploaded,
 *  and neither set was saved. The step that turns frames into numbers threw (a new line read the
 *  athlete's stored bones and met a key it did not expect), and stopTracking had a `finally` and
 *  no `catch`: the error left as an unhandled rejection, onCapture was never called, no row, no
 *  diagnostics, no debug line. The Box Jump filmed between them saved, because its dialog does
 *  not run that line.
 *
 *  Every native tracker that computes its numbers after Stop goes through runMetricsStep now. A
 *  throw hands up the set with no numbers, the reason, the clip and (where the dialog passes it)
 *  the skeleton trace, so the take is on the server and can be read again. */

type UploadResult = { status: "uploaded"; url: string } | { status: "queued" };

const MAX_STACK_LINES = 3;

/** What threw, in words short enough for the diagnostics note and the debug console. */
export function metricsFailureFrom(err: unknown, framesRead: number): AvAnalysisFailure {
  const error = err instanceof Error ? err : new Error(String(err));
  const where = (error.stack ?? "")
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.includes(error.message))
    .slice(0, MAX_STACK_LINES)
    .join(" < ");
  return { stage: "metrics", detail: `${error.name}: ${error.message}${where ? ` [${where}]` : ""}`, framesRead };
}

/** Counts the takes a dialog has handed to its parent, per set, so a crash AFTER a take's numbers
 *  were handed up (the clip's follow-up, say) never writes an empty take over them. */
export function useCountedCapture<Args extends unknown[]>(
  onCapture: (...args: Args) => void,
  setNumberArgIndex: number,
): { onCapture: (...args: Args) => void; handedUpFor: (setNumber: number | undefined) => number } {
  const counts = useRef(new Map<number | "none", number>());
  const latest = useRef(onCapture);
  latest.current = onCapture;
  const keyOf = (setNumber: unknown): number | "none" => (typeof setNumber === "number" ? setNumber : "none");
  return {
    onCapture: (...args: Args) => {
      const key = keyOf(args[setNumberArgIndex]);
      counts.current.set(key, (counts.current.get(key) ?? 0) + 1);
      latest.current(...args);
    },
    handedUpFor: (setNumber) => counts.current.get(keyOf(setNumber)) ?? 0,
  };
}

export async function runMetricsStep(args: {
  /** The dialog's own finishWithRecording call. */
  run: () => Promise<void>;
  /** How many takes this set has handed up so far (useCountedCapture). */
  handedUp: () => number;
  framesRead: number;
  uploadPromise: Promise<UploadResult> | null;
  /** Hands the set up with no numbers: the reason and the clip. */
  salvage: (failure: AvAnalysisFailure, videoUrl: string | undefined) => void;
  log: (line: string) => void;
}): Promise<void> {
  const before = args.handedUp();
  try {
    await args.run();
  } catch (err) {
    const failure = metricsFailureFrom(err, args.framesRead);
    if (args.handedUp() !== before) {
      args.log(`a step after the numbers were saved threw (${failure.detail}); the saved take is kept`);
      return;
    }
    let videoUrl: string | undefined;
    if (args.uploadPromise) {
      try {
        const upload = await args.uploadPromise;
        videoUrl = upload.status === "uploaded" ? upload.url : undefined;
      } catch {
        // The clip did not make it either; the row still does.
      }
    }
    args.log(`the numbers step threw (${failure.detail}); saving the set anyway with ${failure.framesRead} frames read`);
    args.salvage(failure, videoUrl);
  }
}
