/* eslint-disable ts-patterns/no-magic-numbers -- sizes and counts in a storage test */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  isPackedOverwatchFrameLog,
  packOverwatchFrameLog,
  replayFrameLog,
  unpackOverwatchFrameLog,
  type OverwatchFrameLog,
} from "./overwatch-learning";
import { trackingDiagnosticsSchema } from "./schema";
import { lockForTheRecord } from "../client/src/lib/tracking-diagnostics";

// 2026-12-22: after the frame-handoff log was packed, the object lock's per-box log was the largest
// part of every take's saved record (61.6KB on one press set), and Scott's phone had run out of
// room mid-session that day. It is saved packed now. These cases hold the two things that must
// stay true: nothing a later replay reads is lost, and a record saved either way still loads.

type Capture = { trackingDiagnostics: { objectLock?: { frames?: OverwatchFrameLog } | null; objectLockSecondary?: { frames?: OverwatchFrameLog } | null } };
const raw = JSON.parse(readFileSync(resolve(__dirname, "../client/src/lib/__fixtures__/ovr-2026-12-22-export.json"), "utf8"));
const captures: Capture[] = Array.isArray(raw) ? raw : raw.captures;
const logs = captures.flatMap((c) => [c.trackingDiagnostics.objectLock?.frames, c.trackingDiagnostics.objectLockSecondary?.frames]).filter((l): l is OverwatchFrameLog => !!l && l.f.length > 0);
const bytes = (v: unknown) => JSON.stringify(v).length;

describe("the object lock's per-box log is saved packed, with every box kept", () => {
  it("has real logs to test: the 2026-12-22 takes as the phone wrote them", () => {
    expect(logs.length).toBeGreaterThanOrEqual(20);
    expect(logs.some((l) => l.e.includes(-1) || l.s.includes(-1))).toBe(true);
  });

  it("gives back exactly the lists the phone wrote, on every take", () => {
    for (const log of logs) expect(unpackOverwatchFrameLog(packOverwatchFrameLog(log))).toEqual(log);
  });

  it("is judged by the replay exactly as the plain log is, at loose and tight settings", () => {
    const settings = [
      { maxLockDistanceInYardsticks: 1.5, maxPlateSizeInYardsticks: 2, maxYardstickDeviationRatio: 1.35 },
      { maxLockDistanceInYardsticks: 0.6, maxPlateSizeInYardsticks: 1.1, maxYardstickDeviationRatio: 1.05 },
    ];
    for (const log of logs) {
      const stored = unpackOverwatchFrameLog(packOverwatchFrameLog(log));
      for (const s of settings) expect(replayFrameLog(stored, s as never, true)).toEqual(replayFrameLog(log, s as never, true));
    }
  });

  it("is under half the size on the day's takes", () => {
    const before = logs.reduce((n, l) => n + bytes(l), 0);
    const after = logs.reduce((n, l) => n + bytes(packOverwatchFrameLog(l)), 0);
    expect(after).toBeLessThan(before * 0.5);
    // eslint-disable-next-line no-console
    console.log(`lock-frame logs on the 2026-12-22 takes: ${before} -> ${after} bytes`);
  });

  it("is what the record builder saves, and a log already packed is left alone", () => {
    const lock = { framesTracked: 1, framesLockHeld: 1, frames: logs[0] } as never;
    const saved = lockForTheRecord(lock)!;
    expect(isPackedOverwatchFrameLog(saved.frames!)).toBe(true);
    expect(lockForTheRecord(saved)).toBe(saved);
    expect(lockForTheRecord(null)).toBeNull();
    const src = readFileSync(resolve(__dirname, "../client/src/lib/tracking-diagnostics.ts"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
    expect(src).toMatch(/objectLock: lockForTheRecord\(args\.objectLock\)/);
    expect(src).toMatch(/objectLockSecondary: lockForTheRecord\(args\.objectLockSecondary\)/);
  });

  it("the save schema keeps both forms (zod strips what it does not declare)", () => {
    const withLog = (captures as { trackingDiagnostics: Record<string, any> }[]).find((c) => (c.trackingDiagnostics.objectLock?.frames?.f?.length ?? 0) > 0)!;
    const plain = withLog.trackingDiagnostics;
    const packed = packOverwatchFrameLog(plain.objectLock.frames);
    const saved = trackingDiagnosticsSchema.parse({ ...plain, objectLock: { ...plain.objectLock, frames: packed } }) as any;
    expect(saved.objectLock.frames).toEqual(packed);
    const older = trackingDiagnosticsSchema.parse(plain) as any;
    expect(older.objectLock.frames).toEqual(plain.objectLock.frames);
  });
});
