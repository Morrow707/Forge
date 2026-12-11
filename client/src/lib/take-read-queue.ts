/* FILM THE NEXT TAKE WHILE THE LAST ONE IS STILL BEING READ (2026-12-11). Scott filmed the right
 * side of a row, opened the camera for the left, and stood at "Analyzing recording, 475 frames
 * processed": "I should be able to go from drill to drill to drill and film without it making me
 * wait as we upload in the background."
 *
 * The phone has ONE set of detectors, one overwatch and one file reader, shared by every tracker
 * dialog (each dialog has its own copy of the tracking hook, so this bookkeeping is the module's).
 * Two rules keep two takes apart, and the hook adds a third (a take's state after Stop is its own):
 *  1. File reads run one at a time, in the order the takes were stopped.
 *  2. While any take is waiting for or in its read, a new recording is NOT analysed live: a live
 *     run resets the detectors the read is using. That take is read from its file when its turn
 *     comes, the path every take had before live analysis existed.
 * Nothing is refused: a take stopped during another's read waits its turn and is read whole. */

export type QueuedTake = { cancelled: boolean };

let chain: Promise<unknown> = Promise.resolve();
let awaiting = 0;
let beingRead: QueuedTake | null = null;

/** How many takes are waiting for or in their read. A recording started now is not analysed live. */
export function takesAwaitingTheirRead(): number {
  return awaiting;
}

/** The take whose read is running now, or null. */
export function takeBeingRead(): QueuedTake | null {
  return beingRead;
}

/**
 * Counts the take as awaiting from this call, runs `read` after every earlier take's read has
 * settled, and resolves or rejects with it. A take cancelled while it waited never starts its
 * read and rejects. The returned promise settles only after the queue has let go of the take.
 */
export function readInTurn<T>(take: QueuedTake, read: () => Promise<T>): Promise<T> {
  awaiting += 1;
  const turn = chain.then(() => {
    if (take.cancelled) throw new Error("cancelled before its read started");
    beingRead = take;
    return read();
  });
  const letGo = () => {
    awaiting = Math.max(0, awaiting - 1);
    if (beingRead === take) beingRead = null;
  };
  const settled = turn.then(letGo, letGo);
  chain = settled;
  return settled.then(() => turn);
}
