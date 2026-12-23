/* eslint-disable ts-patterns/no-magic-numbers -- byte counts and take counts in a test */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { bodyOfSave, captureToken, isRepeatOfConfirmedSave, noteNewTake } from "./save-what-changed";

// Scott's debug console, 2026-12-22, build 1000, twenty filmed takes on the day:
//   log POST sending 4467KB (traces 1648KB) ... ok ... log POST sending 4467KB (traces 1648KB) ... ok
//   log POST sending 2818KB (traces 0KB) ... ok ... log POST sending 2818KB (traces 0KB) ... ok
// See save-what-changed.ts for the three faults. The rules are driven here; the scans below hold
// the workout screen to using them.

const page = readFileSync(resolve(__dirname, "../pages/workout.tsx"), "utf8");
const code = page.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

/** The body of the function whose declaration starts with `opener`. The signature's own parens
 * are matched first: "the next brace after the name" lands inside a parameter TYPE, which holds
 * none of the code. */
function blockAfter(source: string, opener: string): string {
  const at = source.indexOf(opener);
  expect(at, opener).toBeGreaterThan(-1);
  const paren = source.indexOf("(", at);
  let depth = 0;
  let close = paren;
  for (let i = paren; i < source.length; i++) {
    if (source[i] === "(") depth++;
    if (source[i] === ")" && --depth === 0) { close = i; break; }
  }
  const open = source.indexOf("{", close);
  depth = 0;
  for (let i = open; i < source.length; i++) {
    if (source[i] === "{") depth++;
    if (source[i] === "}" && --depth === 0) return source.slice(open, i + 1);
  }
  throw new Error(`unbalanced after ${opener}`);
}

describe("a mark is about one take of a set", () => {
  it("a retake that lands while the first take's save is in flight is still sent", () => {
    // The screen's own decision: a capture is left out iff the held set has its CURRENT token.
    const versions = new Map<string, number>();
    const held = new Set<string>();
    const omitted = () => held.has(captureToken(versions, "exercise-7", 3));

    const carriedByFirstSave = captureToken(versions, "exercise-7", 3); // take 0 goes up
    noteNewTake(versions, "exercise-7", 3); // the retake lands while that save is in flight
    held.add(carriedByFirstSave); // the first save is confirmed

    // A save built NOW (one that waited its turn) must carry the retake.
    expect(omitted()).toBe(false);
    // And once a save carrying the retake is confirmed, later saves leave it out.
    held.add(captureToken(versions, "exercise-7", 3));
    expect(omitted()).toBe(true);
  });

  it("names the set and the take, and another set's takes do not move it", () => {
    const versions = new Map<string, number>();
    expect(captureToken(versions, "exercise-7", 3)).toBe("exercise-7:3@0");
    noteNewTake(versions, "exercise-7", 4);
    expect(captureToken(versions, "exercise-7", 3)).toBe("exercise-7:3@0");
    expect(captureToken(versions, "exercise-7", 4)).toBe("exercise-7:4@1");
  });
});

describe("a save that says what the server just confirmed is not sent", () => {
  const day = { assignmentId: 1, programDayId: 2, date: "2026-12-22", completed: false, entries: [{ sets: [{ setNumber: 1, reps: "8" }] }] };

  it("the same content at another revision, with another carried list, is the same body", () => {
    const a = bodyOfSave({ ...day, baseRevision: 4, sentCaptureKeys: ["exercise-7:1@0"] });
    const b = bodyOfSave({ ...day, baseRevision: 5, sentCaptureKeys: [] });
    expect(a).toBe(b);
    expect(isRepeatOfConfirmedSave({ silent: true, replay: false, lastConfirmedBody: a, body: b })).toBe(true);
  });

  it("any change to the day is a real save", () => {
    const confirmed = bodyOfSave(day);
    const edited = bodyOfSave({ ...day, entries: [{ sets: [{ setNumber: 1, reps: "7" }] }] });
    expect(isRepeatOfConfirmedSave({ silent: true, replay: false, lastConfirmedBody: confirmed, body: edited })).toBe(false);
    const completed = bodyOfSave({ ...day, completed: true });
    expect(isRepeatOfConfirmedSave({ silent: true, replay: false, lastConfirmedBody: confirmed, body: completed })).toBe(false);
  });

  it("never skips the athlete's own Mark Complete, a save off the offline queue, or the first save", () => {
    const body = bodyOfSave(day);
    expect(isRepeatOfConfirmedSave({ silent: false, replay: false, lastConfirmedBody: body, body })).toBe(false);
    expect(isRepeatOfConfirmedSave({ silent: true, replay: true, lastConfirmedBody: body, body })).toBe(false);
    expect(isRepeatOfConfirmedSave({ silent: true, replay: false, lastConfirmedBody: null, body })).toBe(false);
  });
});

describe("the workout screen sends a take's camera record once", () => {
  it("the record sits with the traces, inside the part a confirmed take leaves out, and nowhere else", () => {
    const build = blockAfter(code, "function buildLogPayload(");
    const at = build.indexOf("const capture = omitCapture");
    expect(at).toBeGreaterThan(-1);
    const carried = build.slice(at, build.indexOf("return {", at));
    expect(carried).toMatch(/\?\s*\{\}\s*:/);
    expect(carried).toContain("trackingDiagnostics: s.trackingDiagnostics");
    // Forbidden: the record written onto the set outside that block, which is every save again.
    expect(build.split("trackingDiagnostics: s.trackingDiagnostics").length - 1).toBe(1);
  });

  it("a set with only a camera record counts as carrying a capture, and a new record is a new take", () => {
    expect(blockAfter(code, "function setHasCapture(")).toContain("s.trackingDiagnostics != null");
    const update = blockAfter(code, "function updateSet(");
    expect(update).toMatch(/"trackingDiagnostics" in patch\)\s*\{[\s\S]*?noteNewTake\(captureVersionRef\.current, key, setNumber\)/);
  });

  it("a save that waits is built when it is sent, not when it was asked for", () => {
    const queue = blockAfter(code, "function queueSave(");
    expect(queue).toMatch(/payload: \(\) => buildLogPayload\(/);
    expect(queue).not.toMatch(/payload: buildLogPayload\(/);
    const run = blockAfter(code, "function runQueuedSave(");
    expect(run).toMatch(/typeof queued\.payload === "function" \? queued\.payload\(\) : queued\.payload/);
    // The skip is decided by the pure rule, before the request, and the next waiting save still runs.
    expect(run).toMatch(/isRepeatOfConfirmedSave\(\{[\s\S]*?\}\)\) \{[\s\S]*?pendingSaveRef\.current = null;[\s\S]*?runQueuedSave\(waiting\)[\s\S]*?return;/);
    expect(code).toMatch(/if \(synced\) lastSyncedBodyRef\.current = bodyOfSave\(payload\);/);
  });

  it("what a twenty-take day stops re-sending, measured on the 2026-12-22 export", () => {
    const fixture = JSON.parse(readFileSync(resolve(__dirname, "__fixtures__/ovr-2026-12-22-export.json"), "utf8"));
    const captures: { trackingDiagnostics?: unknown; barPathTrace?: unknown }[] = fixture.captures ?? fixture;
    expect(captures).toHaveLength(20);
    const records = captures.reduce((n, c) => n + JSON.stringify(c.trackingDiagnostics ?? null).length, 0);
    // About 1.7MB of camera records rode on every save of that day; a confirmed take sends none.
    expect(records).toBeGreaterThan(1_500_000);
    expect(records).toBeLessThan(2_000_000);
  });
});
