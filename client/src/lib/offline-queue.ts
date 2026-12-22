import { dayUrlFor, rebaseDecision, type QueuedSavePayload } from "@/lib/queued-save-rebase";
import { logDebug } from "@/lib/debug-console";
import { apiRequest, queryClient, ApiError } from "@/lib/queryClient";
import { shedTracesToFit, describeShed } from "@shared/shed-traces-to-fit";
import { toast } from "sonner";
// Pure, and kept that way so it can be unit-tested with no DOM -- see its own comment.
import { dropHeavyFields } from "@/lib/log-payload-trim";
import { belongsToCurrentUser, getQueueOwner } from "@/lib/queue-owner";
import {
  STATION_DAY_KEY_PREFIX,
  isStationLogUrl,
  stationDayUrl,
  stationRebaseDecision,
  type StationDayRead,
  type StationSavePayload,
} from "@/lib/station-save-rules";
import {
  deletePendingLogFile,
  pendingLogFilePath,
  pendingLogFilesSupported,
  readPendingLogFile,
  writePendingLogFile,
} from "@/lib/pending-log-files";
import { Network } from "@capacitor/network";
import { App } from "@capacitor/app";

// Lets the athlete workout page keep working -- viewing and logging -- in a
// gym with no signal, the single most common complaint about apps like
// this. Two pieces: a local snapshot of the last-loaded day so it can still
// render offline, and a queue of log submissions that failed to reach the
// server, retried automatically once the connection comes back.

const DAY_CACHE_PREFIX = "forge:day-cache:";
// The same string as QUERY_CACHE_STORAGE_KEY in queryClient.ts, typed here because that module
// imports this one's neighbours; a test holds the two equal.
const SAVED_QUERY_CACHE_KEY = "forge-query-cache";

/** What is filling the small store, largest first, for the debug console when a write is refused. */
export function storageUsageSummary(top = 6): string {
  try {
    const sizes: [string, number][] = [];
    let total = 0;
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key) continue;
      const bytes = (localStorage.getItem(key) ?? "").length + key.length;
      total += bytes;
      sizes.push([key, bytes]);
    }
    sizes.sort((a, b) => b[1] - a[1]);
    const kb = (n: number) => `${Math.round(n / 1024)}KB`;
    return `${kb(total)} in ${sizes.length} keys: ${sizes.slice(0, top).map(([k, n]) => `${k.slice(0, 40)} ${kb(n)}`).join(", ")}`;
  } catch {
    return "storage could not be read";
  }
}
const PENDING_LOGS_KEY = "forge:pending-logs";

export function dayCacheKey(assignmentId: string, programDayId: string, date: string) {
  return `${assignmentId}:${programDayId}:${date}`;
}

export function saveDayCache(key: string, data: unknown) {
  try {
    localStorage.setItem(DAY_CACHE_PREFIX + key, JSON.stringify(data));
  } catch {
    // Storage full/unavailable (private browsing, etc) -- the cache is a
    // nice-to-have fallback, not something worth surfacing an error for.
  }
}

export function loadDayCache<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(DAY_CACHE_PREFIX + key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

export type PendingLog = {
  id: string;
  dayKey: string;
  // Which endpoint this was meant for -- /api/athlete/log for an athlete,
  // /api/coach/my/log or /api/admin/my/log for a coach/admin logging their
  // own self-assigned training (see WorkoutPage's shared apiBase). Recorded
  // per-entry rather than assumed, so the generic flush below retries
  // against the SAME endpoint the save actually needed instead of always
  // hitting the athlete one regardless of who queued it.
  url: string;
  /** The save body, inline. Null when it lives in `payloadFile` instead -- see
   *  pending-log-files.ts. Read it through loadPayload, never directly. */
  payload: unknown;
  payloadFile?: string;
  queuedAt: string;
  /** Set when the server answered 400: the entry is HELD rather than dropped -- see the flush.
   *  `heldSince` bounds how long, `lastHeldAttemptAt` how often. */
  heldSince?: string;
  lastHeldAttemptAt?: string;
  heldNoticeShown?: boolean;
  // Bumped on every failed sync attempt (network failure or a server
  // rejection alike) -- see flushPendingLogs' own comment for why this
  // exists and why it's never a reason to drop the entry outright.
  // Which account queued this. See queue-owner.ts -- localStorage is per
  // device, not per account, and this queue outlives a logout.
  ownerId?: number | null;
};

// How many times syncing a given DAY has failed, and whether the athlete has
// been told. Keyed by dayKey and kept outside the queue entry on purpose.
// It used to live on the entry, and the entry is deliberately churned: when
// the workout page has that day open it claims the queued entry, takes it,
// and re-queues a fresh one (see takePendingLog). Every one of those cycles
// reset the count to zero, so an athlete who keeps opening the day that will
// not sync -- the exact person the warning is for -- never reached the
// threshold and was never told.
const FAILURES_KEY = "forge:pending-log-failures";
type DayFailure = { count: number; notified: boolean };

function readFailures(): Record<string, DayFailure> {
  try {
    const raw = localStorage.getItem(FAILURES_KEY);
    return raw ? (JSON.parse(raw) as Record<string, DayFailure>) : {};
  } catch {
    return {};
  }
}

function writeFailures(map: Record<string, DayFailure>) {
  try {
    localStorage.setItem(FAILURES_KEY, JSON.stringify(map));
  } catch {
    // Full or unavailable. A lost failure count costs a warning, never data,
    // and the queue itself has its own eviction ladder for a full store.
  }
}

function clearDayFailure(dayKey: string) {
  const map = readFailures();
  if (!(dayKey in map)) return;
  delete map[dayKey];
  writeFailures(map);
}

function readQueue(): PendingLog[] {
  try {
    const raw = localStorage.getItem(PENDING_LOGS_KEY);
    return raw ? (JSON.parse(raw) as PendingLog[]) : [];
  } catch {
    return [];
  }
}


function trySetQueue(entries: PendingLog[]): boolean {
  try {
    localStorage.setItem(PENDING_LOGS_KEY, JSON.stringify(entries));
    return true;
  } catch {
    return false;
  }
}

/** Everything cached purely as a rendering convenience -- the offline day
 * snapshots. Evicting these to make room for a queued LOG is always the
 * right trade: a lost day cache means a screen renders empty until the
 * connection comes back, a lost log means a workout the athlete actually
 * did never reaches the server. */
/** Clears what is kept only to paint screens sooner (day snapshots, the saved query cache), for a
 *  caller outside this module that needs the room for something that cannot be made again: the
 *  video queue's pointer to a clip on disk. True when anything was removed. */
export function clearSavedScreens(): boolean {
  return evictDayCaches();
}

function evictDayCaches(): boolean {
  let removedAny = false;
  try {
    const keys: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      // The saved query cache is the same kind of thing: screens it lets the app paint before
      // the network answers. It refills by itself and is worth less than a set waiting to send.
      if (key?.startsWith(DAY_CACHE_PREFIX) || key === SAVED_QUERY_CACHE_KEY) keys.push(key);
    }
    for (const key of keys) {
      localStorage.removeItem(key);
      removedAny = true;
    }
  } catch {
    // Storage unavailable entirely -- nothing to evict, and the caller's
    // next attempt will fail the same way it already did.
  }
  return removedAny;
}


// Writes that MUST NOT silently vanish go through queueLog/writeQueueOrWarn
// below; this stays the plain best-effort write for the paths where losing
// the change is genuinely harmless (marking an entry's failure count,
// removing a synced entry).
function writeQueue(entries: PendingLog[]) {
  trySetQueue(entries);
}

export function getPendingLogs(): PendingLog[] {
  return readQueue();
}

export function hasPendingLog(dayKey: string): boolean {
  return readQueue().some((p) => p.dayKey === dayKey);
}

/** Only the most recent queued save per day matters -- an older queued
 * attempt for the same day is stale the moment a newer one exists.
 *
 * CAM-5: this used to be one best-effort setItem. A camera-tracked set's
 * payload carries skeletonFrames (one full landmark set per recorded frame)
 * plus the traces, and a single tracked set can exceed a browser's whole
 * 5-10MB localStorage allowance on its own -- so the write that failed
 * silently was, disproportionately often, the one for the athlete who just
 * filmed a whole session in a gym with no signal. Which is the exact
 * scenario this queue exists for.
 *
 * So a full store is no longer a shrug. In order, giving up the least
 * valuable thing first, and stopping the moment the entry is safely stored:
 *   1. Evict the day caches -- pure render convenience, always worth trading.
 *   2. Drop the older queued days, newest first: an unsynced day already at
 *      risk is still worth less than the one just logged, and each is a
 *      whole day's payload.
 *   3. Strip the capture replay detail (skeletonFrames, traces) from THIS
 *      payload. Every number the athlete actually logged survives; the
 *      skeleton overlay does not.
 *   4. Tell the athlete, loudly, that this one did not save -- because at
 *      that point it genuinely has not, and silence is the failure mode this
 *      whole change exists to remove.
 * Returns the stored entry, or null when even step 4 was reached. */
// File writes still in flight, by entry id, so a flush that runs a moment after a queue
// cannot read a half-written file.
const pendingWrites = new Map<string, Promise<boolean>>();

/** The entry's save body, wherever it lives. Null only when a file-backed body is unreadable. */
export async function loadPayload(entry: PendingLog): Promise<unknown | null> {
  if (!entry.payloadFile) return entry.payload;
  await pendingWrites.get(entry.id);
  return readPendingLogFile(entry.payloadFile);
}

function forgetFiles(entries: PendingLog[]) {
  for (const e of entries) if (e.payloadFile) void deletePendingLogFile(e.payloadFile);
}

export function queueLog(dayKey: string, url: string, payload: unknown): PendingLog | null {
  const entry: PendingLog = {
    id: crypto.randomUUID(),
    dayKey,
    url,
    payload,
    queuedAt: new Date().toISOString(),
    ownerId: getQueueOwner(),
  };
  const before = readQueue();
  const replaced = before.filter((p) => p.dayKey === dayKey);
  const others = before.filter((p) => p.dayKey !== dayKey);

  // THE BODY GOES TO A FILE ON THE PHONE. The index entry is a few hundred bytes and always
  // fits; the 6MB of skeleton frames go where the video queue already keeps its files. The
  // write is asynchronous; loadPayload waits for it. If the write fails the entry is
  // re-queued through the inline path below, which is exactly what it was before.
  if (pendingLogFilesSupported()) {
    const fileEntry: PendingLog = { ...entry, payload: null, payloadFile: pendingLogFilePath(entry.id) };
    // The pointer is a few hundred bytes. If even that is refused the store is full of things kept
    // only to paint screens faster, so those go and the pointer is tried again BEFORE falling back
    // to the inline path, which can only fit a camera set by cutting its trace out (2026-12-22:
    // Scott's phone did exactly that mid-session with nothing wrong but a full cache).
    let pointerStored = trySetQueue([...others, fileEntry]);
    if (!pointerStored) {
      logDebug("SAVE", `queue pointer refused; storage holds ${storageUsageSummary()}`);
      pointerStored = evictDayCaches() && trySetQueue([...others, fileEntry]);
      logDebug("SAVE", pointerStored ? "queue pointer stored after clearing saved screens" : "queue pointer still refused after clearing saved screens");
    }
    if (pointerStored) {
      forgetFiles(replaced);
      const write = writePendingLogFile(entry.id, payload)
        .then(() => true)
        .catch(() => false);
      pendingWrites.set(entry.id, write);
      void write.then((ok) => {
        pendingWrites.delete(entry.id);
        if (ok) return;
        logDebug("SAVE", "queued body could not be written to a file; keeping it inline");
        writeQueue(readQueue().filter((p) => p.id !== entry.id));
        queueLogInline(dayKey, url, payload);
      });
      return fileEntry;
    }
  }
  forgetFiles(replaced);
  return queueLogInline(dayKey, url, payload, entry, others);
}

function queueLogInline(
  dayKey: string,
  url: string,
  payload: unknown,
  prepared?: PendingLog,
  othersPrepared?: PendingLog[],
): PendingLog | null {
  const entry: PendingLog = prepared ?? {
    id: crypto.randomUUID(),
    dayKey,
    url,
    payload,
    queuedAt: new Date().toISOString(),
    ownerId: getQueueOwner(),
  };
  const others = othersPrepared ?? readQueue().filter((p) => p.dayKey !== dayKey);

  if (trySetQueue([...others, entry])) return entry;

  if (evictDayCaches() && trySetQueue([...others, entry])) return entry;

  // A REPLAY IS WORTH LESS THAN A DAY OF LOGGED NUMBERS. IT WAS BEING GIVEN UP LAST.
  //
  // The order below used to drop whole unsynced days BEFORE stripping the replay detail off
  // this payload, under a comment promising to give up the least valuable thing first. It was
  // doing the opposite: a dropped day loses every rep, load and RPE the athlete typed, while
  // stripping skeletonFrames loses an overlay that can be re-recorded. So the cheap sacrifice
  // was reserved for after the expensive one had already been made.
  //
  // It also under-recovers. skeletonFrames is one landmark set per recorded frame, so a single
  // camera-tracked set is megabytes and a session's worth of them -- every retake adds another
  // -- is most of what fills a browser's whole localStorage allowance. Dropping a day that
  // contains those frees space; dropping one that does not frees almost nothing, and the days
  // are tried oldest-first rather than largest-first.
  //
  // Replay detail now goes first, on this payload and then on every other queued day, and only
  // if that is still not enough does a whole day get dropped.
  const trimmed = dropHeavyFields(payload);
  const trimmedEntry = trimmed ? { ...entry, payload: trimmed } : null;
  if (trimmedEntry && trySetQueue([...others, trimmedEntry])) {
    toast.warning(
      "Ran out of offline storage, your set was saved, but the skeleton replay for it was dropped.",
      { duration: 10000 },
    );
    return trimmedEntry;
  }

  // The same trade applied to the days already queued: their numbers are kept, their replays
  // are not. Nothing an athlete typed is lost at this step either.
  const othersTrimmed = others.map((p) => {
    const lighter = dropHeavyFields(p.payload);
    return lighter ? { ...p, payload: lighter } : p;
  });
  const keptEntry = trimmedEntry ?? entry;
  if (trySetQueue([...othersTrimmed, keptEntry])) {
    toast.warning(
      "Ran out of offline storage, your sets were all saved, but their skeleton replays were dropped.",
      { duration: 10000 },
    );
    return keptEntry;
  }

  // Only now is a whole day's logged numbers on the table. Oldest first, so each pass gives up
  // the least recent day still queued.
  const byAge = [...othersTrimmed].sort((a, b) => a.queuedAt.localeCompare(b.queuedAt));
  for (let drop = 1; drop <= byAge.length; drop++) {
    if (trySetQueue([...byAge.slice(drop), keptEntry])) {
      toast.warning(
        "Ran out of offline storage, an older unsynced day was dropped to make room for this one.",
        { duration: 10000 },
      );
      return keptEntry;
    }
  }

  if (trimmedEntry && trySetQueue([trimmedEntry])) {
    toast.warning(
      "Ran out of offline storage, your set was saved, but the skeleton replay for it was dropped.",
      { duration: 10000 },
    );
    return trimmedEntry;
  }

  toast.error(
    "Out of offline storage, this workout could NOT be saved on your device. Write your numbers down, or reconnect and log them again before closing the app.",
    { duration: 30000 },
  );
  return null;
}

// WorkoutPage runs its own in-flight save queue (saveInFlightRef/
// pendingSaveRef) so at most one /log POST for the day it has open is ever
// outstanding at once -- the server does a full delete-and-reinsert per
// request, so two unserialized requests racing on network timing alone
// would let whichever one *finishes* last win outright, silently reverting
// to older data even if it started first. flushPendingLogs below is a
// SEPARATE code path (fired on the global "online" event, unaware of any
// mounted page's queue) that would reintroduce exactly that race if it
// ever POSTed a stale queued snapshot while the page's own queue was
// concurrently resolving a fresher save for the same day. Claiming a day
// here while its page is mounted tells the generic flush to leave that
// day's queued entry alone -- see takePendingLog, which is how the owning
// page picks it up and resolves it through its own queue instead.
const claimedDayKeys = new Set<string>();

export function claimDayKeyForFlush(dayKey: string): void {
  claimedDayKeys.add(dayKey);
}

export function releaseDayKeyForFlush(dayKey: string): void {
  claimedDayKeys.delete(dayKey);
}

/** Removes and returns the queued entry for a day, if any -- lets the page
 * that claimed that day (see claimDayKeyForFlush) resolve it through its
 * own serialized save queue instead of leaving it to the generic flush. */
export async function takePendingLog(dayKey: string): Promise<PendingLog | null> {
  const queue = readQueue();
  const entry = queue.find((p) => p.dayKey === dayKey);
  if (!entry) return null;
  writeQueue(queue.filter((p) => p.id !== entry.id));
  const payload = await loadPayload(entry);
  if (entry.payloadFile) void deletePendingLogFile(entry.payloadFile);
  // A file-backed body that cannot be read is a queued day with nothing in it. There is
  // nothing to replay; say so rather than POST an empty day over a real one.
  if (payload == null) {
    logDebug("SAVE", `queued day ${dayKey} had no readable body; dropped`);
    return null;
  }
  return { ...entry, payload, payloadFile: undefined };
}

/** Forget anything still queued for this day, because a save for it just reached the server.
 *
 * A queued entry means "this day's state never made it". Once a later save lands, that is no
 * longer true of anything older, and leaving the entry behind means replaying a snapshot the
 * server has already moved past -- which the revision check now refuses, correctly but noisily,
 * on a day the athlete had just finished logging. */
export function clearPendingLog(dayKey: string) {
  const queue = readQueue();
  const remaining = queue.filter((p) => p.dayKey !== dayKey);
  if (remaining.length !== queue.length) {
    forgetFiles(queue.filter((p) => p.dayKey === dayKey));
    writeQueue(remaining);
  }
}

const STALE_FAILURE_THRESHOLD = 5;

// This flush now fires from four places (startup, "online", a Capacitor
// network-status change, and app resume -- see startOfflineLogSync), and a
// Wi-Fi reconnect trips at least two of them within milliseconds of each
// other. Without this, two runs each read the queue, each POST the same
// entry, and each write back a failure count computed from a snapshot the
// other has already invalidated. One at a time; a second caller returns
// immediately and the in-flight run is already doing its work.
let flushInFlight = false;

/** How often a HELD (400) entry is re-sent. Never given up on -- Scott, 2026-09-29: "It
 *  shouldn't be on the athlete to remember that for our server error." The clock slows so a
 *  payload the server keeps refusing does not cost a data plan: every ten minutes on the first
 *  day, hourly for the first week, daily after that, for as long as the app is installed. The
 *  athlete is told once, after a week, that it is still trying -- told, not asked to re-enter. */
export const HELD_RETRY_INTERVAL_MS = 10 * 60_000;
export const HELD_RETRY_INTERVAL_AFTER_A_DAY_MS = 60 * 60_000;
export const HELD_RETRY_INTERVAL_AFTER_A_WEEK_MS = 24 * 60 * 60_000;
export const HELD_NOTICE_AFTER_MS = 7 * 86_400_000;
export function heldRetryIntervalMs(heldMs: number): number {
  if (heldMs > 7 * 86_400_000) return HELD_RETRY_INTERVAL_AFTER_A_WEEK_MS;
  if (heldMs > 86_400_000) return HELD_RETRY_INTERVAL_AFTER_A_DAY_MS;
  return HELD_RETRY_INTERVAL_MS;
}

export async function flushPendingLogs() {
  if (flushInFlight) return;
  flushInFlight = true;
  try {
    await runFlush();
  } finally {
    flushInFlight = false;
  }
}

async function runFlush() {
  const pending = readQueue();
  if (pending.length === 0) return;
  // WHETHER A QUEUED DAY EVER LEFT THE PHONE IS THE SECOND QUESTION, AND THERE WAS NO WAY TO ASK
  // IT EITHER. workout.tsx logs SAVE for the live POST (ok / FAILED / classified / queued), so
  // the console could show a set being QUEUED and then nothing at all -- a queue that never
  // flushed and a flush the server refused looked identical from the phone. These four lines
  // close that gap; they are the other half of the same instrument, same tag on purpose.
  logDebug("SAVE", `flush: ${pending.length} queued day(s)`);
  let syncedAny = false;
  /* EVERY SKIP SAYS SO. A SILENT `continue` IS A LOST SET WITH NO RECORD.
   *
   * Scott's debug console, 2026-10-05: "flush: 1 queued day(s)" at 21:37, 21:47, 23:46, 24:02,
   * 24:05 and 39:2x, and NOT ONE "flush ok", "flush retry", "flush HELD" or "flush DROPPED"
   * after any of them. A day sat in the queue all night and the only instrument on the phone
   * could not say whether it was being tried and failing, or skipped and never tried at all.
   * The Back Squat and the med ball throw he filmed that night never reached the server, and
   * this is where they went.
   *
   * All three of these branches were bare `continue`s. Each one is a legitimate reason to skip
   * -- another account's workout, a day the owning page has claimed, a held entry on its slow
   * clock -- and every one of them is indistinguishable from the others, and from a crash, when
   * nothing is written down. This file's own comment about the object lock says it: a guard that
   * cannot be shown to have fired is a guard nobody can tune.
   *
   * Logged once per flush per entry rather than suppressed, on purpose. The flush runs on
   * reconnect and on resume, not in a tight loop, and a repeating line that names the SAME
   * reason is itself the diagnosis -- that is exactly how the 409 catch-up bug was found.
   */
  for (const entry of pending) {
    // Queued by a different account on this device -- leave it alone. It is
    // their workout and it flushes when they sign back in. See
    // queue-owner.ts for why this is not simply cleared at logout.
    if (!belongsToCurrentUser(entry.ownerId)) {
      logDebug("SAVE", `flush SKIPPED (${entry.dayKey}): queued by another account on this device, waiting for them to sign in`);
      continue;
    }
    // Left for the owning page's own queue to resolve -- see
    // claimDayKeyForFlush's own comment.
    if (claimedDayKeys.has(entry.dayKey)) {
      logDebug("SAVE", `flush SKIPPED (${entry.dayKey}): the open workout screen has claimed this day`);
      continue;
    }
    let payload: unknown = null;
    try {
      // An inline body is read synchronously on purpose: the first flush after a reconnect
      // has to reach apiRequest before the second one is scheduled, and an await here would
      // put a microtask between them (the "runs one flush at a time" test).
      // A HELD entry (a 400, below) is retried on a slow clock, not every twenty seconds: a
      // 4MB tracked day re-POSTed at every flush is a battery and a data plan, and the thing
      // that will make it land is a server fix, which takes minutes, not seconds. It is never
      // dropped -- see heldRetryIntervalMs.
      if (entry.heldSince) {
        const heldMs = Date.now() - Date.parse(entry.heldSince);
        const sinceAttemptMs = entry.lastHeldAttemptAt ? Date.now() - Date.parse(entry.lastHeldAttemptAt) : Infinity;
        if (heldMs > HELD_NOTICE_AFTER_MS && !entry.heldNoticeShown) {
          writeQueue(readQueue().map((p) => (p.id === entry.id ? { ...p, heldNoticeShown: true } : p)));
          toast.warning(
            "A workout you logged a week ago is still waiting on the server to accept it. It's safe on this phone and will keep trying, nothing for you to do.",
            { duration: 20000 },
          );
        }
        if (sinceAttemptMs < heldRetryIntervalMs(heldMs)) {
          const waitS = Math.round((heldRetryIntervalMs(heldMs) - sinceAttemptMs) / 1000);
          logDebug(
            "SAVE",
            `flush SKIPPED (${entry.dayKey}): HELD since ${entry.heldSince}, next retry in ~${waitS}s`,
          );
          continue;
        }
      }
      payload = entry.payloadFile ? await loadPayload(entry) : entry.payload;
      if (payload == null) {
        // The body file is gone (a reinstall, a cleared data directory). The index entry is
        // all that is left and it describes nothing; keeping it would retry forever.
        logDebug("SAVE", `flush DROPPED (${entry.dayKey}): queued body unreadable`);
        writeQueue(readQueue().filter((p) => p.id !== entry.id));
        continue;
      }
      // THE REPLAY SHEDS ITS REPLAY DATA TOO. A queued day that was refused with a 413 for
      // being over express.json's 25MB limit would be re-POSTed at exactly the same size on
      // every flush forever, and before 2026-10-05 it was DROPPED outright by
      // isPermanentUploadRejection -- the set destroyed in the queue instead of in the save.
      // See shared/shed-traces-to-fit.ts: the numbers and the diagnostics are never shed.
      const shedResult = shedTracesToFit(payload as { entries?: { sets?: Record<string, unknown>[] }[] });
      if (shedResult.shed.length > 0) logDebug("SAVE", `flush (${entry.dayKey}): ${describeShed(shedResult)}`);
      await apiRequest("POST", entry.url, payload);
      logDebug("SAVE", `flush ok (${entry.dayKey})`);
      if (entry.payloadFile) void deletePendingLogFile(entry.payloadFile);
      writeQueue(readQueue().filter((p) => p.id !== entry.id));
      clearDayFailure(entry.dayKey);
      syncedAny = true;
    } catch (err) {
      // CAM-8: a permanent rejection is not a network failure and must not
      // be retried for the life of the install. A 4xx that isn't 401 (an
      // expired session that the 30-day cookie usually renews), 408, or 429
      // (both explicitly "try again") means the server has looked at this
      // payload and will keep refusing it -- the day it targeted was
      // deleted, the assignment was reassigned, the body no longer
      // validates. Re-POSTing it on every "online" event forever accomplishes
      // nothing except hiding the failure behind one warning at the fifth
      // attempt. Drop it and say so plainly, once, while the athlete can
      // still do something about it.
      const status = err instanceof ApiError ? err.status : null;
      const code = err instanceof ApiError ? err.code : undefined;
      // A 403 IS NEVER A REASON TO DELETE SOMEBODY'S WORKOUT. Scott, 2026-09-28: an athlete's
      // queued day replayed under the admin session, got 403, and was dropped with "open that
      // day and re-enter it" -- two camera sets gone. Forbidden means the wrong session is
      // signed in, which the owner stamp should have caught and did not (an entry queued
      // before the owner resolved carries no stamp). Left queued for the right account.
      // A 400 IS HELD, NOT DROPPED. Build 569's first bench set (2026-09-29) was refused by a
      // 40-character cap on a diagnostics label the client had just made longer: the server's
      // own validator, wrong about the server's own client, and the fix was one line on the
      // server. Deleting the set here would have made that fix rescue nothing. Kept for
      // HELD_MAX_AGE_MS, retried every HELD_RETRY_INTERVAL_MS (above), then given up on with
      // the same words as any other rejection.
      // A 413 IS HELD FOR THE SAME REASON A 400 IS, and this one was DROPPING filmed sets.
      // express.json answers an oversized body with a 413 before any route runs, and
      // isPermanentUploadRejection called that permanent -- so a day whose takes were too big
      // was deleted off the phone with a toast telling the athlete to re-enter a set they
      // cannot re-film. shedTracesToFit above means a 413 should now be unreachable; if one
      // still arrives, the payload is the device's own record and nothing else has it.
      // A 409 IS CAUGHT UP, NEVER DROPPED (2026-11-17, round twenty's bench set 2 -- see
      // queued-save-rebase.ts). Re-read the day; if this save still carries every set the server
      // holds, re-send it at the server's revision. Otherwise it is held like any other refusal.
      if (status === 409) {
        const caughtUp = await catchUpQueuedSave(entry.url, payload as QueuedSavePayload);
        if (caughtUp) {
          logDebug("SAVE", `flush ok after catch-up (${entry.dayKey})`);
          if (entry.payloadFile) void deletePendingLogFile(entry.payloadFile);
          writeQueue(readQueue().filter((p) => p.id !== entry.id));
          clearDayFailure(entry.dayKey);
          syncedAny = true;
          continue;
        }
      }
      // NOTHING IS DROPPED. Scott, 2026-11-17: "The server should have kept trying until it was
      // successful, periodic end of story." Every refusal that is not a dropped connection or an
      // expired session -- a 400, a 404, a 409 that could not catch up, a 413, a 422 -- is HELD:
      // kept on this phone and retried on the slowing clock (heldRetryIntervalMs), for as long as
      // it takes. A server fix or a later catch-up is what lands it.
      if (status !== null && status !== 401 && status !== 403 && status !== 408 && status !== 429 && status < 500) {
        const now = new Date().toISOString();
        logDebug("SAVE", `flush HELD (${entry.dayKey}): ${status}, kept on this phone, retried on a slowing clock, never dropped`);
        writeQueue(
          readQueue().map((p) =>
            p.id === entry.id ? { ...p, heldSince: p.heldSince ?? now, lastHeldAttemptAt: now } : p,
          ),
        );
        continue;
      }
      logDebug("SAVE", `flush retry (${entry.dayKey}): ${status ?? "no response"}`);
      // Still offline, or the server rejected it -- leave it queued and try
      // again on the next flush rather than losing the athlete's data (an
      // outright drop here risks discarding a real set over what might just
      // be an expired session that gets renewed, or a brief server outage).
      // But retrying forever in total silence has its own failure mode: if
      // the rejection turns out to be permanent (the program day it
      // targeted got deleted, say), the athlete never finds out their
      // offline-logged set never actually made it to the server. Re-read
      // fresh rather than trust the loop's own snapshot -- the owning page
      // may have claimed and taken this exact entry while this request was
      // in flight.
      const queue = readQueue();
      if (!queue.some((p) => p.id === entry.id)) continue;
      // A WEIGHT-ROOM STATION entry is counted and shown by the station itself: its banner says how
      // many athletes' sets are waiting on the tablet for as long as they wait. This toast's "check
      // that day and re-enter it" is a sentence for an athlete about their own day, and on a tablet
      // whose timer retries every minute in a room with no signal it would arrive within minutes.
      if (entry.dayKey.startsWith(STATION_DAY_KEY_PREFIX)) continue;
      const failures = readFailures();
      const previous = failures[entry.dayKey] ?? { count: 0, notified: false };
      const count = previous.count + 1;
      // >= rather than ==: an exact match is one lost increment away from
      // never warning at all, and the whole point of the counter is that
      // the athlete finds out.
      const shouldNotify = count >= STALE_FAILURE_THRESHOLD && !previous.notified;
      writeFailures({
        ...failures,
        [entry.dayKey]: { count, notified: previous.notified || shouldNotify },
      });
      if (shouldNotify) {
        toast.error(
          "A workout log saved while you were offline still hasn't synced, check that day and re-enter it if it's missing.",
          { duration: 15000 },
        );
      }
    }
  }
  if (syncedAny) {
    queryClient.invalidateQueries({ queryKey: ["/api/athlete/calendar"] });
    queryClient.invalidateQueries({ queryKey: ["/api/athlete/day"] });
  }
}

/** Call once at app startup.
 *
 * Four triggers, matching startOfflineVideoSync -- which had all of these
 * while this queue had only "online" plus the one flush at cold start. The
 * asymmetry was backwards: a queued video can be re-recorded, a queued
 * workout cannot, so the more valuable payload had the weaker sync.
 *
 * App resume is the one that actually mattered. On iOS the app stays
 * resident, so an athlete who logs a session in a gym with no signal and
 * opens the app again at home on Wi-Fi never crosses an offline-to-online
 * boundary with a listener running -- the OS reconnected while the app was
 * backgrounded. Their sets sat in localStorage until something forced an
 * "online" event or they killed and relaunched the app. Same reasoning the
 * video store already wrote down for itself.
 */
export function startOfflineLogSync() {
  flushPendingLogs();
  window.addEventListener("online", flushPendingLogs);
  // Native only, and deliberately not gated on Capacitor.isNativePlatform():
  // both plugins are no-ops on web, where "online" and the startup flush
  // already cover everything a tab can do.
  Network.addListener("networkStatusChange", (status) => {
    if (status.connectionType !== "none") void flushPendingLogs();
  });
  App.addListener("resume", () => void flushPendingLogs());
}

/** Re-read the day and re-send a 409'd save at the server's revision when it still carries every
 * set the server holds. True when the re-send landed. Never throws, never drops. */
export async function catchUpQueuedSave(url: string, payload: QueuedSavePayload): Promise<boolean> {
  // A WEIGHT-ROOM STATION SAVE re-reads through the station's own read, for the day it was queued
  // on, and is re-sent to the station's own route. See station-save-rules.ts.
  if (isStationLogUrl(url)) return catchUpStationSave(url, payload as unknown as StationSavePayload);
  const dayUrl = dayUrlFor(url, payload);
  if (!dayUrl) return false;
  try {
    const fresh = (await (await apiRequest("GET", dayUrl)).json()) as { log?: { revision?: number; entries?: [] } | null };
    const decision = rebaseDecision(payload, fresh.log);
    if (decision.kind === "hold") {
      logDebug("SAVE", `409 held: ${decision.why}`);
      return false;
    }
    logDebug("SAVE", `409 caught up: re-sending at revision ${decision.serverRevision}`);
    await apiRequest("POST", url, decision.payload);
    return true;
  } catch (err) {
    logDebug("SAVE", `409 catch-up failed, kept: ${String(err)}`);
    return false;
  }
}

/** The station's catch-up: its own read for the queued day's date, the shared rule, its own route. */
async function catchUpStationSave(url: string, payload: StationSavePayload): Promise<boolean> {
  const dayUrl = stationDayUrl(url, payload.date);
  if (!dayUrl) return false;
  try {
    const fresh = (await (await apiRequest("GET", dayUrl)).json()) as StationDayRead;
    const decision = stationRebaseDecision(payload, fresh);
    if (decision.kind === "hold") {
      logDebug("SAVE", `station 409 held: ${decision.why}`);
      return false;
    }
    logDebug("SAVE", `station 409 caught up: re-sending at revision ${decision.serverRevision}`);
    await apiRequest("POST", url, decision.payload);
    return true;
  } catch (err) {
    logDebug("SAVE", `station 409 catch-up failed, kept: ${String(err)}`);
    return false;
  }
}
