/**
 * WHAT ON THIS DEVICE HAS NOT REACHED THE SERVER YET, as rows a screen can draw (2026-11-29).
 *
 * Two queues hold numbers: the workout day queue (offline-queue.ts) and the skill-session queue
 * (skill-session-queue.ts). Until now the only way to see either was the debug console, which is
 * admin-only. This turns both into one list, for the signed-in account only. Clips have their own
 * list on the Video Bank already and are not repeated here.
 *
 * Pure: the queues are passed in, so the rules are testable with no browser.
 */
import { belongsToCurrentUser } from "./queue-owner";
import type { PendingLog } from "./offline-queue";
import type { QueuedSkillSession } from "./skill-session-queue";

export type WaitingRow = {
  id: string;
  kind: "workout_day" | "sprint" | "mechanics" | "skill";
  /** The training date the entry is for, YYYY-MM-DD, when the entry names one. */
  date: string | null;
  /** A sprint's time in seconds, when the take has one. */
  elapsedSeconds: number | null;
  setNumber: number | null;
  queuedAt: string;
  /** "held" when the server answered and refused; `reason` is its sentence when it gave one. */
  state: "waiting" | "held";
  reason: string | null;
};

const DAY_KEY_PARTS = 3;
const DATE_PART = 2;

/** A workout day's key is assignment:day:date (dayCacheKey). */
function dateOfDayKey(dayKey: string): string | null {
  const parts = dayKey.split(":");
  return parts.length === DAY_KEY_PARTS ? parts[DATE_PART] : null;
}

function skillKind(level: unknown): WaitingRow["kind"] {
  return level === "sprint" || level === "mechanics" ? level : "skill";
}

const numberOrNull = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const stringOrNull = (v: unknown): string | null => (typeof v === "string" && v.length > 0 ? v : null);

export function waitingRows(input: { logs: PendingLog[]; skillSessions: QueuedSkillSession[] }): WaitingRow[] {
  const days: WaitingRow[] = input.logs
    .filter((entry) => belongsToCurrentUser(entry.ownerId))
    .map((entry) => ({
      id: `day-${entry.id}`,
      kind: "workout_day",
      date: dateOfDayKey(entry.dayKey),
      elapsedSeconds: null,
      setNumber: null,
      queuedAt: entry.queuedAt,
      state: entry.heldSince ? "held" : "waiting",
      reason: null,
    }));
  const takes: WaitingRow[] = input.skillSessions
    .filter((entry) => belongsToCurrentUser(entry.ownerId))
    .map((entry) => ({
      id: `skill-${entry.id}`,
      kind: skillKind(entry.body.trackingLevel),
      date: stringOrNull(entry.body.date),
      elapsedSeconds: numberOrNull(entry.body.elapsedSeconds),
      setNumber: numberOrNull(entry.body.setNumber),
      queuedAt: new Date(entry.queuedAt).toISOString(),
      state: entry.heldBecause ? "held" : "waiting",
      reason: entry.heldBecause ?? null,
    }));
  // Oldest first: the thing that has waited longest is the one to look at.
  return [...days, ...takes].sort((a, b) => a.queuedAt.localeCompare(b.queuedAt));
}
