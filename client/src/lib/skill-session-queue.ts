/**
 * A SPRINT OR MECHANICS TAKE THAT COULD NOT BE SENT IS KEPT AND SENT LATER (2026-11-29).
 *
 * A workout set has had an offline queue since the first build. A skill session did not: the
 * dialog POSTed once, and if that failed the review screen stayed open with a "could not save"
 * toast. Close it and the take was gone -- a filmed and analysed run lost to a dropped connection
 * (Rule #1). This is the same idea as offline-queue.ts, kept separate because a skill session is
 * one small POST with no revision to rebase and no skeleton frames to move to a file.
 *
 * THE RULES
 *  - Any failure queues the take. Nothing is ever dropped for a refusal: a 4xx is HELD and retried
 *    on a slower clock, the way the workout queue holds one, because the commonest 403 here (the
 *    guardian gate) stops applying the moment a parent finishes signing up.
 *  - NEWEST WINS PER SET. A queued save for a set is removed when a later save for the same set is
 *    sent or queued. Without that, a save queued offline would be replayed days later over a
 *    retake of the same set, and the server writes over that set's row and deletes its clip.
 *  - A take belongs to the account that filmed it and is only ever sent while that account is
 *    signed in (queue-owner.ts).
 *  - A replay is safe to repeat: a save that names its set and date is an upsert on the server.
 *
 * Storage and transport are passed in so the rules can be driven by a test with no browser.
 */
import { ApiError, NetworkError } from "./queryClient";
import { belongsToCurrentUser, getQueueOwner } from "./queue-owner";

export const SKILL_SESSION_URL = "/api/athlete/skill-session-logs";
const STORAGE_KEY = "forge.pendingSkillSessions.v1";

const MINUTE_MS = 60_000;
/** A held take (the server answered and refused) is retried on a clock that slows to this. */
const MAX_HELD_BACKOFF_MINUTES = 360;
const FIRST_HELD_BACKOFF_MINUTES = 5;
const MAX_HELD_BACKOFF_MS = MAX_HELD_BACKOFF_MINUTES * MINUTE_MS;
const FIRST_HELD_BACKOFF_MS = FIRST_HELD_BACKOFF_MINUTES * MINUTE_MS;
/** Each refused retry waits this many times longer than the one before. */
const HELD_BACKOFF_GROWTH = 2;
const ID_RADIX = 36;
const ID_SUFFIX_START = 2;
const ID_SUFFIX_END = 10;
const HTTP_UNAUTHORIZED = 401;
const HTTP_SERVER_ERROR = 500;

export type SkillSessionBody = Record<string, unknown>;

export type QueuedSkillSession = {
  id: string;
  ownerId: number | null;
  body: SkillSessionBody;
  queuedAt: number;
  attempts: number;
  /** Set when the server answered and refused: the sentence it gave, and when to try again. */
  heldBecause?: string;
  nextTryAt?: number;
};

export type SkillSaveResult =
  | { status: "saved" }
  | { status: "queued" }
  | { status: "held"; reason: string };

type Deps = {
  post: (body: SkillSessionBody) => Promise<unknown>;
  storage: Pick<Storage, "getItem" | "setItem">;
  now: () => number;
  log: (message: string) => void;
};

/** The set a save writes to, or null for a save that appends (it names no set). */
export function setKeyOf(body: SkillSessionBody): string | null {
  if (body.setNumber == null || !body.date) return null;
  return [body.skillAssignmentId, body.skillProgramDayId, body.skillProgramExerciseId, body.date, body.setNumber].join("|");
}

/** Whether the server ANSWERED with a refusal (held) rather than being unreachable (queued). A
 *  401 is a signed-out session, not a refusal of the take, so it queues. */
export function refusalOf(err: unknown): string | null {
  if (err instanceof NetworkError) return null;
  if (err instanceof ApiError && err.status !== HTTP_UNAUTHORIZED && err.status < HTTP_SERVER_ERROR) {
    return err.message || `The server answered ${err.status}`;
  }
  return null;
}

export function readQueue(storage: Pick<Storage, "getItem">): QueuedSkillSession[] {
  try {
    const raw = storage.getItem(STORAGE_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? (parsed as QueuedSkillSession[]) : [];
  } catch {
    return [];
  }
}

function writeQueue(storage: Pick<Storage, "setItem">, entries: QueuedSkillSession[]): boolean {
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(entries));
    return true;
  } catch {
    return false;
  }
}

/** Drop any queued save for the same set: a newer save of that set replaces it. */
function withoutOlderSavesOf(entries: QueuedSkillSession[], body: SkillSessionBody, ownerId: number | null) {
  const key = setKeyOf(body);
  if (key == null) return entries;
  return entries.filter((e) => !(e.ownerId === ownerId && setKeyOf(e.body) === key));
}

function heldBackoffMs(attempts: number): number {
  return Math.min(MAX_HELD_BACKOFF_MS, FIRST_HELD_BACKOFF_MS * HELD_BACKOFF_GROWTH ** Math.max(0, attempts - 1));
}

/** Send a skill session; on any failure keep it on the device to send later. Throws only when the
 *  take could be neither sent nor stored, so the caller can keep its screen open. */
export async function saveSkillSessionWith(deps: Deps, body: SkillSessionBody): Promise<SkillSaveResult> {
  const ownerId = getQueueOwner();
  try {
    await deps.post(body);
    // A save that landed supersedes anything older queued for the same set.
    const before = readQueue(deps.storage);
    const after = withoutOlderSavesOf(before, body, ownerId);
    if (after.length !== before.length) writeQueue(deps.storage, after);
    return { status: "saved" };
  } catch (err) {
    const reason = refusalOf(err);
    const entry: QueuedSkillSession = {
      id: `${deps.now()}-${Math.random().toString(ID_RADIX).slice(ID_SUFFIX_START, ID_SUFFIX_END)}`,
      ownerId,
      body,
      queuedAt: deps.now(),
      attempts: 1,
      ...(reason ? { heldBecause: reason, nextTryAt: deps.now() + heldBackoffMs(1) } : {}),
    };
    const entries = [...withoutOlderSavesOf(readQueue(deps.storage), body, ownerId), entry];
    if (!writeQueue(deps.storage, entries)) throw err;
    deps.log(reason ? `skill session HELD (${reason})` : `skill session queued (${String(err)})`);
    return reason ? { status: "held", reason } : { status: "queued" };
  }
}

/** Send everything queued for the signed-in account. Returns how many landed. Never throws and
 *  never drops: a take that fails again stays, with its next try pushed out if the server refused. */
export async function flushSkillSessionsWith(deps: Deps, options: { force?: boolean } = {}): Promise<number> {
  // `force` is the athlete tapping Send now: a held take is tried at once, not on its clock.
  const due = readQueue(deps.storage).filter(
    (entry) =>
      belongsToCurrentUser(entry.ownerId) && (options.force === true || !(entry.nextTryAt != null && entry.nextTryAt > deps.now())),
  );
  // One at a time, in the order they were filmed: each step waits for the one before it.
  return due.reduce<Promise<number>>(async (sentSoFar, entry) => (await sentSoFar) + (await flushOne(deps, entry)), Promise.resolve(0));
}

/** Try one queued take. 1 when it landed, 0 when it stays. */
async function flushOne(deps: Deps, entry: QueuedSkillSession): Promise<number> {
  const outcome = await deps.post(entry.body).then(
    () => "sent" as const,
    (err: unknown): QueuedSkillSession => {
      const reason = refusalOf(err);
      const attempts = entry.attempts + 1;
      return {
        ...entry,
        attempts,
        heldBecause: reason ?? undefined,
        nextTryAt: reason ? deps.now() + heldBackoffMs(attempts) : undefined,
      };
    },
  );
  // Re-read before writing: a save made while this request was in flight must not be lost, and
  // an entry a newer save already replaced must not be put back.
  const current = readQueue(deps.storage);
  if (!current.some((e) => e.id === entry.id)) return 0;
  if (outcome === "sent") {
    writeQueue(deps.storage, current.filter((e) => e.id !== entry.id));
    deps.log("queued skill session sent");
    return 1;
  }
  writeQueue(deps.storage, current.map((e) => (e.id === entry.id ? outcome : e)));
  deps.log(outcome.heldBecause ? `queued skill session still held (${outcome.heldBecause})` : "queued skill session kept, still unreachable");
  return 0;
}

/** How many takes on this device are waiting to send for the signed-in account. */
export function pendingSkillSessionCount(storage: Pick<Storage, "getItem">): number {
  return readQueue(storage).filter((e) => belongsToCurrentUser(e.ownerId)).length;
}
