import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { secondsLeft } from "../components/rest-timer";
import { ROLES_THAT_FILM_THEIR_OWN_TRAINING_LIST } from "@shared/roles-that-film-their-own-training";

/**
 * THE REST TIMER (2026-11-30, Scott: "doesn't stay when i lock my phone, doesn't give me a
 * notification when it goes off"). Two faults. The countdown took a second off per timer tick, and
 * a locked phone stops the ticks, so it froze. And the call that schedules the lock-screen
 * notification was athlete-only, so a coach or admin logging their own training was refused it.
 */
const START_MS = 1_000_000;
const REST_SECONDS = 90;
const MS = 1000;
const LOCKED_FOR_SECONDS = 60;
const LONG_AWAY_SECONDS = 600;
const HALF_SECOND_MS = 500;

describe("the countdown is the time left until a fixed end", () => {
  const endsAt = START_MS + REST_SECONDS * MS;

  it("shows the whole rest at the start and counts down with the clock", () => {
    expect(secondsLeft(endsAt, START_MS)).toBe(REST_SECONDS);
    expect(secondsLeft(endsAt, START_MS + HALF_SECOND_MS)).toBe(REST_SECONDS);
    expect(secondsLeft(endsAt, START_MS + MS)).toBe(REST_SECONDS - 1);
  });

  it("has moved on by exactly the time the phone was locked", () => {
    expect(secondsLeft(endsAt, START_MS + LOCKED_FOR_SECONDS * MS)).toBe(REST_SECONDS - LOCKED_FOR_SECONDS);
  });

  it("is over, never negative, when the phone comes back after the end", () => {
    expect(secondsLeft(endsAt, START_MS + LONG_AWAY_SECONDS * MS)).toBe(0);
  });
});

describe("the wiring", () => {
  const COMMENT_STARTS = ["//", "*", "/*"];
  const code = (path: string) =>
    readFileSync(join(__dirname, path), "utf8")
      .split("\n")
      .filter((line) => !COMMENT_STARTS.some((start) => line.trimStart().startsWith(start)))
      .join("\n");

  it("the component reads the clock and no longer takes one off per tick as its rule", () => {
    const timer = code("../components/rest-timer.tsx");
    expect(timer).toContain("secondsLeft(endsAtRef.current, Date.now())");
    expect(timer).toContain('document.addEventListener("visibilitychange", readClock)');
    expect(timer.split("endsAtRef.current = Date.now() + ").length - 1).toBe(2);
  });

  it.each(["schedule-push", "cancel-push"])("the %s route admits every role that trains", (path) => {
    const routes = code("../../../server/routes.ts");
    const roles = ROLES_THAT_FILM_THEIR_OWN_TRAINING_LIST.map((role) => `"${role}"`).join(", ");
    expect(routes).toContain(`app.post("/api/athlete/rest-timer/${path}", requireRole([${roles}]),`);
  });
});
