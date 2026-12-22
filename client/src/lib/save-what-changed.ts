/* WHAT A SAVE OF A FILMED DAY HAS TO CARRY, AND WHEN IT NEED NOT BE SENT AT ALL.
 *
 * Scott's debug console, 2026-12-22 (build 1000), on a day of twenty filmed takes:
 *   log POST sending 4467KB (traces 1648KB)   ok   log POST sending 4467KB (traces 1648KB)   ok
 *   log POST sending 2818KB (traces 0KB)      ok   log POST sending 2818KB (traces 0KB)      ok
 * Three faults in those four lines. Every save carried every take's camera record (80 to 200KB
 * each) whether or not anything about it had changed. A save that had to wait behind another was
 * built before that one landed, so it carried the same new take a second time. And a save was sent
 * even when it said exactly what the server had just confirmed.
 *
 * The rules live here, pure, so they can be driven by a test; the workout screen holds the state. */

/** One set of one exercise on the screen. */
export function takeKey(itemKey: string, setNumber: number): string {
  return `${itemKey}:${setNumber}`;
}

/** Names ONE TAKE of a set: the set plus how many times a new capture has landed on it. "The
 * server holds this capture" is only ever true of the take that was sent, so a mark made for
 * take 0 says nothing about take 1, whenever the save that carried take 0 happens to finish. */
export function captureToken(versions: ReadonlyMap<string, number>, itemKey: string, setNumber: number): string {
  const key = takeKey(itemKey, setNumber);
  return `${key}@${versions.get(key) ?? 0}`;
}

/** A new capture landed on this set: every mark made for an earlier take stops applying. */
export function noteNewTake(versions: Map<string, number>, itemKey: string, setNumber: number): void {
  const key = takeKey(itemKey, setNumber);
  versions.set(key, (versions.get(key) ?? 0) + 1);
}

/** What a save says about the day, as text, without the two things that differ between two saves
 * of the same content (the revision it claims and its own list of what it carried). */
export function bodyOfSave(payload: object): string {
  const { baseRevision: _revision, sentCaptureKeys: _carried, ...rest } = payload as Record<string, unknown>;
  return JSON.stringify(rest);
}

/** True when this save would tell the server exactly what the server last confirmed. Only a
 * silent save built by this screen is ever skipped: an explicit "Mark Workout Complete" is the
 * athlete's own act, and a save recovered from the offline queue is older work that has to be
 * offered to the server as it stands. */
export function isRepeatOfConfirmedSave(args: {
  silent: boolean;
  replay: boolean;
  lastConfirmedBody: string | null;
  body: string;
}): boolean {
  if (!args.silent || args.replay) return false;
  return args.lastConfirmedBody !== null && args.body === args.lastConfirmedBody;
}
