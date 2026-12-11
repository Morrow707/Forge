import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { readInTurn, takeBeingRead, takesAwaitingTheirRead } from "./take-read-queue";

/** 2026-12-11. Scott filmed the right side of a row, opened the camera for the left, and had to
 *  wait at "Analyzing recording": "I should be able to go from drill to drill to drill and film
 *  without it making me wait". The phone has one file reader and one set of detectors, so takes
 *  are read one at a time and a recording made meanwhile is not analysed live. */
const HOOK = "client/src/lib/use-av-body-tracking.ts";
const LINE_COMMENT = "//";
const BLOCK_LINE_STARTS = ["/*", "*"];

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: Error) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const tick = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

/** Source with whole-line comments removed, so prose about the old shape cannot satisfy a scan. */
function codeOf(file: string): string {
  return readFileSync(path.resolve(process.cwd(), file), "utf8")
    .split("\n")
    .filter((line) => {
      const trimmed = line.trim();
      return !trimmed.startsWith(LINE_COMMENT) && !BLOCK_LINE_STARTS.some((start) => trimmed.startsWith(start));
    })
    .join("\n");
}

describe("takes are read one at a time, in the order they were stopped", () => {
  it("the second take's read starts only after the first has settled, and both come back", async () => {
    const first = deferred<string>();
    const second = deferred<string>();
    const started: string[] = [];
    const a = readInTurn({ cancelled: false }, () => {
      started.push("first");
      return first.promise;
    });
    const b = readInTurn({ cancelled: false }, () => {
      started.push("second");
      return second.promise;
    });
    await tick();
    expect(started).toEqual(["first"]);
    expect(takesAwaitingTheirRead()).toBe(2);
    first.resolve("right side");
    expect(await a).toBe("right side");
    await tick();
    expect(started).toEqual(["first", "second"]);
    expect(takesAwaitingTheirRead()).toBe(1);
    second.resolve("left side");
    expect(await b).toBe("left side");
    expect(takesAwaitingTheirRead()).toBe(0);
    expect(takeBeingRead()).toBeNull();
  });

  it("a read that fails does not stop the take behind it", async () => {
    const a = readInTurn({ cancelled: false }, () => Promise.reject(new Error("stalled")));
    const b = readInTurn({ cancelled: false }, () => Promise.resolve("read whole"));
    await expect(a).rejects.toThrow("stalled");
    expect(await b).toBe("read whole");
    expect(takesAwaitingTheirRead()).toBe(0);
  });

  it("a take cancelled while it waited never starts its read, and the one behind it still runs", async () => {
    const first = deferred<string>();
    const waiting = { cancelled: false };
    let waitingStarted = false;
    const a = readInTurn({ cancelled: false }, () => first.promise);
    const b = readInTurn(waiting, () => {
      waitingStarted = true;
      return Promise.resolve("never");
    });
    const c = readInTurn({ cancelled: false }, () => Promise.resolve("third"));
    waiting.cancelled = true;
    first.resolve("first");
    await a;
    await expect(b).rejects.toThrow("cancelled");
    expect(waitingStarted).toBe(false);
    expect(await c).toBe("third");
    expect(takesAwaitingTheirRead()).toBe(0);
  });

  it("names the take being read while its read runs", async () => {
    const running = { cancelled: false };
    const read = deferred<string>();
    const a = readInTurn(running, () => read.promise);
    await tick();
    expect(takeBeingRead()).toBe(running);
    read.resolve("done");
    await a;
    expect(takeBeingRead()).toBeNull();
  });
});

describe("the tracking hook films while an earlier take is read", () => {
  const hook = codeOf(HOOK);

  it("asks for live analysis only when no take is waiting for or in its read", () => {
    expect(hook).toContain("const anotherTakeIsBeingRead = takesAwaitingTheirRead() > 0;");
    expect(hook).toContain("liveAnalysis: options != null && !anotherTakeIsBeingRead,");
  });

  it("reads every recording through the queue and nowhere else", () => {
    const calls = hook.split("analyzeAvRecording(").length - 1;
    expect(calls).toBe(1);
    expect(hook).toMatch(/readInTurn\(take, \(\) =>\s*analyzeAvRecording\(/);
  });

  it("holds the double-tap guard for the stop only, not for the read", () => {
    const stop = hook.indexOf("await stopAvRecordingToPath()");
    const release = hook.indexOf("stoppingRef.current = false;", stop);
    const queued = hook.indexOf("readInTurn(take");
    expect(stop).toBeGreaterThan(0);
    expect(release).toBeGreaterThan(stop);
    expect(release).toBeLessThan(queued);
  });

  it("keeps a take's live frames, length and cancel flag as the take's own", () => {
    ["liveFramesRef", "recordedSecondsRef", "recordStartedAtRef", "cancelledRef", "recordingPathRef."].forEach((gone) =>
      expect(hook, gone).not.toContain(gone),
    );
    expect(hook).toContain("const liveTake = liveTakeRef.current;");
    expect(hook).toContain("const take = { cancelled: false };");
  });
});
