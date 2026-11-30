import { beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * THE REST TIMER'S ALERT IS THE PHONE'S OWN (2026-11-30). Scheduled on the device at the start of
 * the rest, so it needs no server and no signal. When the phone will not schedule it, the answer
 * is false and the server push stands in, as before.
 */
const native = { value: true };
const permission = { display: "granted" as "granted" | "denied" | "prompt" };
const afterAsking = { display: "granted" as "granted" | "denied" };
const calls: { name: string; arg?: unknown }[] = [];
const failing = { schedule: false };

vi.mock("@capacitor/core", () => ({ Capacitor: { isNativePlatform: () => native.value } }));
vi.mock("@capacitor/local-notifications", () => ({
  LocalNotifications: {
    checkPermissions: async () => (calls.push({ name: "check" }), { ...permission }),
    requestPermissions: async () => (calls.push({ name: "request" }), { ...afterAsking }),
    cancel: async (arg: unknown) => void calls.push({ name: "cancel", arg }),
    schedule: async (arg: unknown) => {
      if (failing.schedule) throw new Error("not implemented on this build");
      calls.push({ name: "schedule", arg });
    },
  },
}));

import { cancelRestOverNotification, restAlertPlan, restOverAt, scheduleRestOverNotification } from "./rest-timer-notification";

const REST_SECONDS = 90;
const MS = 1000;
const NOW_MS = 1_700_000_000_000;
const WORDS = { title: "Rest Over", body: "Time to get back to it" };
const names = () => calls.map((c) => c.name);

beforeEach(() => {
  calls.length = 0;
  native.value = true;
  permission.display = "granted";
  afterAsking.display = "granted";
  failing.schedule = false;
  vi.useFakeTimers();
  vi.setSystemTime(NOW_MS);
});

describe("scheduling the phone's own rest alert", () => {
  it("replaces any earlier one and schedules one alert at the end of the rest", async () => {
    expect(await scheduleRestOverNotification(REST_SECONDS, WORDS)).toBe(true);
    expect(names()).toEqual(["check", "cancel", "schedule"]);
    const scheduled = calls[calls.length - 1].arg as { notifications: { id: number; title: string; body: string; schedule: { at: Date } }[] };
    expect(scheduled.notifications).toHaveLength(1);
    expect(scheduled.notifications[0].title).toBe(WORDS.title);
    expect(scheduled.notifications[0].schedule.at.getTime()).toBe(NOW_MS + REST_SECONDS * MS);
    const cancelled = calls[1].arg as { notifications: { id: number }[] };
    expect(cancelled.notifications[0].id).toBe(scheduled.notifications[0].id);
  });

  it("asks for permission once when the phone has never been asked", async () => {
    permission.display = "prompt";
    expect(await scheduleRestOverNotification(REST_SECONDS, WORDS)).toBe(true);
    expect(names()).toEqual(["check", "request", "cancel", "schedule"]);
  });

  it("answers false and schedules nothing when notifications are not allowed", async () => {
    permission.display = "denied";
    expect(await scheduleRestOverNotification(REST_SECONDS, WORDS)).toBe(false);
    expect(names()).toEqual(["check"]);
    permission.display = "prompt";
    afterAsking.display = "denied";
    expect(await scheduleRestOverNotification(REST_SECONDS, WORDS)).toBe(false);
    expect(names()).not.toContain("schedule");
  });

  it("answers false, never throws, when the phone cannot schedule", async () => {
    failing.schedule = true;
    expect(await scheduleRestOverNotification(REST_SECONDS, WORDS)).toBe(false);
  });

  it("does nothing on the web", async () => {
    native.value = false;
    expect(await scheduleRestOverNotification(REST_SECONDS, WORDS)).toBe(false);
    await cancelRestOverNotification();
    expect(calls).toHaveLength(0);
  });

  it("takes the pending alert back on cancel", async () => {
    await cancelRestOverNotification();
    expect(names()).toEqual(["cancel"]);
  });
});

describe("which alert backs a rest", () => {
  it("is the phone's own only when the phone scheduled it; otherwise the server's push", () => {
    expect(restAlertPlan({ native: true, localScheduled: true })).toBe("local");
    expect(restAlertPlan({ native: true, localScheduled: false })).toBe("server");
    expect(restAlertPlan({ native: false, localScheduled: false })).toBe("server");
    expect(restOverAt(NOW_MS, REST_SECONDS).getTime()).toBe(NOW_MS + REST_SECONDS * MS);
  });
});

describe("the timer uses it", () => {
  const COMMENT_STARTS = ["//", "*", "/*"];
  const timer = readFileSync(join(__dirname, "../components/rest-timer.tsx"), "utf8")
    .split("\n")
    .filter((line) => !COMMENT_STARTS.some((start) => line.trimStart().startsWith(start)))
    .join("\n");

  it("starts every rest through the phone-first alert and cancels both on skip", () => {
    expect(timer.split("scheduleAlertForRest(").length - 1).toBe(3);
    expect(timer.split("cancelAlertForRest()").length - 1).toBe(3);
    expect(timer.split("schedulePushForRest(").length - 1).toBe(2);
    expect(timer).toContain('restAlertPlan({ native: Capacitor.isNativePlatform(), localScheduled }) === "server") schedulePushForRest(seconds)');
  });

  it("takes the phone's alert back when the app is on screen to ring by itself", () => {
    expect(timer).toContain('document.visibilityState === "visible") void cancelRestOverNotification()');
  });
});
