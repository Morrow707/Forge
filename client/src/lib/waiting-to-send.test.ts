/**
 * THE WAITING-TO-SEND LIST: what a device has not sent yet, for the signed-in account only.
 */
import { beforeEach, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { setQueueOwner } from "./queue-owner";
import { waitingRows } from "./waiting-to-send";
import type { PendingLog } from "./offline-queue";
import type { QueuedSkillSession } from "./skill-session-queue";

const ME = 7;
const SOMEBODY_ELSE = 99;
const T0 = Date.parse("2026-11-29T18:00:00.000Z");
const MINUTE = 60_000;

const log = (over: Partial<PendingLog>): PendingLog =>
  ({ id: "L1", dayKey: "12:34:2026-11-29", url: "/api/athlete/log", payload: null, queuedAt: new Date(T0).toISOString(), ownerId: ME, ...over }) as PendingLog;
const take = (over: Partial<QueuedSkillSession>): QueuedSkillSession => ({
  id: "S1",
  ownerId: ME,
  body: { trackingLevel: "sprint", elapsedSeconds: 4.87, date: "2026-11-29", setNumber: 1 },
  queuedAt: T0 + MINUTE,
  attempts: 1,
  ...over,
});

describe("what is waiting to send", () => {
  beforeEach(() => setQueueOwner(ME));

  it("nothing queued is an empty list", () => {
    expect(waitingRows({ logs: [], skillSessions: [] })).toEqual([]);
  });

  it("a queued workout day and a queued sprint both appear, oldest first", () => {
    const rows = waitingRows({ logs: [log({})], skillSessions: [take({})] });
    expect(rows.map((r) => r.kind)).toEqual(["workout_day", "sprint"]);
    expect(rows[0]).toMatchObject({ date: "2026-11-29", state: "waiting", reason: null });
    expect(rows[1]).toMatchObject({ elapsedSeconds: 4.87, setNumber: 1, date: "2026-11-29", state: "waiting" });
  });

  it("a take the server refused reads as held, with the server's sentence", () => {
    const [row] = waitingRows({ logs: [], skillSessions: [take({ heldBecause: "That drill isn't on this day." })] });
    expect(row).toMatchObject({ state: "held", reason: "That drill isn't on this day." });
  });

  it("a held workout day reads as held", () => {
    const [row] = waitingRows({ logs: [log({ heldSince: new Date(T0).toISOString() })], skillSessions: [] });
    expect(row.state).toBe("held");
  });

  it("another account's sets and takes are never listed", () => {
    const rows = waitingRows({
      logs: [log({ ownerId: SOMEBODY_ELSE })],
      skillSessions: [take({ ownerId: SOMEBODY_ELSE })],
    });
    expect(rows).toEqual([]);
  });

  it("a mechanics take and an unknown level are named for what they are", () => {
    const rows = waitingRows({
      logs: [],
      skillSessions: [take({ id: "a", body: { trackingLevel: "mechanics" } }), take({ id: "b", body: {}, queuedAt: T0 + 2 * MINUTE })],
    });
    expect(rows.map((r) => r.kind)).toEqual(["mechanics", "skill"]);
    expect(rows[0]).toMatchObject({ date: null, elapsedSeconds: null, setNumber: null });
  });

  it("the card is on the Video Bank for every role that films, and reads both queues", () => {
    const src = (p: string) => readFileSync(join(__dirname, "..", p), "utf8");
    expect(src("pages/athlete/video-bank.tsx")).toMatch(/^\s*<WaitingToSendCard \/>/m);
    const card = src("components/waiting-to-send-card.tsx");
    expect(card).toContain("getPendingLogs()");
    expect(card).toContain("queuedSkillSessions()");
    expect(card).toContain("flushSkillSessions({ force: true })");
    const app = src("App.tsx");
    for (const role of ["athlete", "coach", "admin"]) expect(app).toContain(`path="/${role}/video-bank"`);
  });
});
