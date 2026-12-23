/* eslint-disable ts-patterns/no-magic-numbers -- counts and sizes are the subject of these cases */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

// Scott, 2026-12-22, build 1000: the console's 400 lines covered about three minutes of a
// filming day, so the lines saying why four press videos did not arrive were gone. A second,
// small list keeps failures, held or queued saves and every video result across relaunches.
function installLocalStorage(quotaChars = Infinity) {
  const store = new Map<string, string>();
  (globalThis as any).localStorage = {
    get length() {
      return store.size;
    },
    key: (i: number) => [...store.keys()][i] ?? null,
    getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
    setItem: (k: string, v: string) => {
      let total = v.length;
      for (const [key, value] of store) if (key !== k) total += value.length;
      if (total > quotaChars) throw new Error("QuotaExceededError");
      store.set(k, String(v));
    },
    removeItem: (k: string) => void store.delete(k),
    clear: () => store.clear(),
  };
  return store;
}

const KEY = "forge.debugConsole.kept";

describe("the console keeps what explains a loss", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.useFakeTimers();
  });

  it("keeps every video result and every failed, held, queued or dropped save, and not the routine lines", async () => {
    installLocalStorage();
    const { isWorthKeeping } = await import("./debug-console");
    expect(isWorthKeeping("VIDEO", "flush ok (set 3)")).toBe(true);
    expect(isWorthKeeping("VIDEO", "upload 201 in 4100ms")).toBe(true);
    expect(isWorthKeeping("SAVE", "log POST FAILED 409")).toBe(true);
    expect(isWorthKeeping("SAVE", "queued for retry")).toBe(true);
    expect(isWorthKeeping("SAVE", "flush HELD (day 12): retry in 40s")).toBe(true);
    expect(isWorthKeeping("SAVE", "flush DROPPED (day 12)")).toBe(true);
    expect(isWorthKeeping("SAVE", "refused: empty snapshot after hydration would delete the day")).toBe(true);
    expect(isWorthKeeping("CAM", "file read failed: reader stalled")).toBe(true);
    expect(isWorthKeeping("SAVE", "log POST ok in 900ms")).toBe(false);
    expect(isWorthKeeping("SAVE", "log POST sending 118KB (traces 0KB)")).toBe(false);
    expect(isWorthKeeping("NAV", "location -> /athlete")).toBe(false);
  });

  it("still holds a failure after a thousand routine lines and a relaunch", async () => {
    installLocalStorage();
    const first = await import("./debug-console");
    first.logDebug("VIDEO", "upload FAILED for press set 2: Load failed");
    for (let i = 0; i < 1000; i++) first.logDebug("SAVE", `log POST ok in ${i}ms`);
    vi.advanceTimersByTime(300);
    // The 400-line buffer has rolled past it.
    expect(localStorage.getItem("forge.debugConsole")).not.toContain("press set 2");

    vi.resetModules();
    const second = await import("./debug-console");
    let kept: { message: string }[] = [];
    second.subscribeKeptDebug((entries) => {
      kept = entries;
    });
    expect(kept.map((e) => e.message)).toEqual(["upload FAILED for press set 2: Load failed"]);
  });

  it("is written at once, so a force close right after a failure does not lose the line", async () => {
    installLocalStorage();
    const mod = await import("./debug-console");
    mod.logDebug("SAVE", "queued for retry");
    // No timer has run.
    expect(localStorage.getItem(KEY)).toContain("queued for retry");
  });

  it("stays small: 300 lines of 400 characters at most, under 200KB at its fullest", async () => {
    installLocalStorage();
    const mod = await import("./debug-console");
    for (let i = 0; i < 500; i++) mod.logDebug("VIDEO", `${i} ${"x".repeat(5000)}`);
    const stored = localStorage.getItem(KEY)!;
    const entries = JSON.parse(stored) as { message: string }[];
    expect(entries).toHaveLength(mod.KEPT_MAX_ENTRIES);
    expect(entries[entries.length - 1].message.startsWith("499 ")).toBe(true);
    expect(Math.max(...entries.map((e) => e.message.length))).toBeLessThanOrEqual(mod.KEPT_MAX_MESSAGE_CHARS + 1);
    expect(stored.length).toBeLessThan(200_000);
  });

  it("a full store never makes logging throw, and the list in memory still shows", async () => {
    installLocalStorage(50);
    const mod = await import("./debug-console");
    expect(() => mod.logDebug("VIDEO", "upload FAILED: a long enough line to pass the tiny quota")).not.toThrow();
    let kept: { message: string }[] = [];
    mod.subscribeKeptDebug((entries) => {
      kept = entries;
    });
    expect(kept).toHaveLength(1);
  });

  it("clearing the recent console leaves the kept list; the kept list has its own clear", async () => {
    installLocalStorage();
    const mod = await import("./debug-console");
    mod.logDebug("VIDEO", "flush ok");
    mod.clearDebug();
    expect(localStorage.getItem(KEY)).toContain("flush ok");
    mod.clearKeptDebug();
    expect(localStorage.getItem(KEY)).toBeNull();
  });
});

describe("making room for a queued save never touches the kept list", () => {
  it("the queue's eviction removes day snapshots and the saved query cache, and nothing else", () => {
    const source = readFileSync(join(__dirname, "offline-queue.ts"), "utf8");
    const code = source
      .split("\n")
      .filter((line) => !line.trim().startsWith("//") && !line.trim().startsWith("*") && !line.trim().startsWith("/*"))
      .join("\n");
    const removals = code.match(/localStorage\.removeItem\([^)]*\)/g) ?? [];
    expect(removals.length).toBeGreaterThan(0);
    expect(code).not.toMatch(/debugConsole/);
    const at = code.indexOf("function evictDayCaches()");
    expect(at).toBeGreaterThan(-1);
    const open = code.indexOf("{", at);
    let depth = 0;
    let body = "";
    for (let i = open; i < code.length; i++) {
      if (code[i] === "{") depth++;
      if (code[i] === "}" && --depth === 0) {
        body = code.slice(open, i + 1);
        break;
      }
    }
    expect(body).toMatch(/key\?\.startsWith\(DAY_CACHE_PREFIX\) \|\| key === SAVED_QUERY_CACHE_KEY/);
  });

  it("the console draws the kept list under its own heading", () => {
    const view = readFileSync(join(__dirname, "../components/debug-console.tsx"), "utf8");
    expect(view).toMatch(/subscribeKeptDebug\(setKeptEntries\)/);
    expect(view).toMatch(/t\("KEPT: failures, held or queued saves, every video result\./);
  });
});
