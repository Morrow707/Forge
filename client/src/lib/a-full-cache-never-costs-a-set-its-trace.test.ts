/* eslint-disable ts-patterns/no-magic-numbers -- byte sizes and counts in a storage test */
import { describe, it, expect, beforeEach, vi, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

// Scott, 2026-12-22, filming on build 1000: "Ran out of offline storage, your set was saved, but
// the skeleton replay for it was dropped." Nothing was wrong but a full store. The phone keeps a
// waiting save's body in a FILE and only a small pointer in localStorage, but the workout day was
// being kept there twice (the day cache and the saved query cache), a 20-take day is megabytes,
// and when the pointer itself was refused the queue fell back to the inline path, which can only
// fit a camera set by cutting its trace out. Saved screens are cleared first now, and the workout
// day is no longer written to the saved query cache at all.

/** A store with one quota for everything in it, as the phone's is. */
class QuotaStorage {
  private map = new Map<string, string>();
  constructor(private quota: number) {}
  private used(except?: string) {
    let n = 0;
    for (const [k, v] of this.map) if (k !== except) n += k.length + v.length;
    return n;
  }
  get length() { return this.map.size; }
  key(i: number) { return [...this.map.keys()][i] ?? null; }
  getItem(k: string) { return this.map.get(k) ?? null; }
  setItem(k: string, v: string) {
    if (this.used(k) + k.length + v.length > this.quota) throw new DOMException("QuotaExceededError");
    this.map.set(k, v);
  }
  removeItem(k: string) { this.map.delete(k); }
  clear() { this.map.clear(); }
}

const files = new Map<string, unknown>();
const warning = vi.fn();
const debugLines: string[] = [];

vi.mock("@/lib/queryClient", () => ({
  apiRequest: vi.fn(),
  queryClient: { invalidateQueries: vi.fn() },
  ApiError: class ApiError extends Error { status = 0; },
}));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), warning: (...a: unknown[]) => warning(...a), success: vi.fn() } }));
vi.mock("@capacitor/network", () => ({ Network: { addListener: vi.fn() } }));
vi.mock("@capacitor/app", () => ({ App: { addListener: vi.fn() } }));
vi.mock("@/lib/debug-console", () => ({ logDebug: (_tag: string, line: string) => debugLines.push(line) }));
vi.mock("@/lib/pending-log-files", () => ({
  pendingLogFilesSupported: () => true,
  pendingLogFilePath: (id: string) => `pending-logs/${id}.json`,
  writePendingLogFile: async (id: string, payload: unknown) => {
    await Promise.resolve();
    files.set(`pending-logs/${id}.json`, payload);
    return `pending-logs/${id}.json`;
  },
  readPendingLogFile: async (path: string) => files.get(path) ?? null,
  deletePendingLogFile: async (path: string) => { files.delete(path); },
}));

const QUOTA = 5 * 1024 * 1024;
let store: QuotaStorage;

beforeEach(() => {
  vi.resetModules();
  files.clear();
  warning.mockReset();
  debugLines.length = 0;
  store = new QuotaStorage(QUOTA);
  vi.stubGlobal("localStorage", store);
  vi.stubGlobal("crypto", { randomUUID: () => `id-${Math.random().toString(36).slice(2)}` });
  vi.stubGlobal("window", { addEventListener: vi.fn(), removeEventListener: vi.fn() });
});
afterEach(() => vi.unstubAllGlobals());

async function load() {
  const owner = await import("@/lib/queue-owner");
  const queue = await import("@/lib/offline-queue");
  return { ...owner, ...queue };
}

const SET = { entries: [{ sets: [{ setNumber: 1, reps: "8", barPathTrace: "t".repeat(60_000), skeletonFrames: "f".repeat(2_000_000) }] }] };

describe("a store full of saved screens never costs a waiting set its trace", () => {
  it("clears the saved screens, parks the pointer and keeps the whole body in its file", async () => {
    // The store as Scott's phone had it: the day twice over, filling the quota to the byte.
    store.setItem("forge:day-cache:1:2:2026-12-22", "d".repeat(2_600_000));
    store.setItem("forge-query-cache", "q".repeat(QUOTA - 2_600_000 - 200));
    store.setItem("forge:theme", "dark");
    const m = await load();
    m.setQueueOwner(7);

    const entry = m.queueLog("1:2:2026-12-22", "/api/athlete/log", SET);
    expect(entry?.payloadFile).toBeTruthy();
    await new Promise((r) => setTimeout(r, 0));

    expect(warning).not.toHaveBeenCalled();
    const body = files.get(entry!.payloadFile!) as typeof SET;
    expect(body.entries[0].sets[0].barPathTrace).toHaveLength(60_000);
    expect(body.entries[0].sets[0].skeletonFrames).toHaveLength(2_000_000);
    // What was cleared is only what repaints by itself; the athlete's own settings stay.
    expect(store.getItem("forge-query-cache")).toBeNull();
    expect(store.getItem("forge:day-cache:1:2:2026-12-22")).toBeNull();
    expect(store.getItem("forge:theme")).toBe("dark");
    // And the debug console says what was filling the store, largest first.
    expect(debugLines.some((l) => /queue pointer refused; storage holds .*forge-query-cache/.test(l))).toBe(true);
  });

  it("the workout day is not written to the saved query cache, and the two names of that cache agree", async () => {
    const strip = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
    const qc = strip(readFileSync(resolve(__dirname, "queryClient.ts"), "utf8"));
    const oq = strip(readFileSync(resolve(__dirname, "offline-queue.ts"), "utf8"));
    expect(qc).toMatch(/shouldDehydrateQuery:[\s\S]{0,200}!isWorkoutDayQuery\(query\.queryKey\)/);
    const keyInQc = /QUERY_CACHE_STORAGE_KEY = "([^"]+)"/.exec(qc)?.[1];
    const keyInQueue = /SAVED_QUERY_CACHE_KEY = "([^"]+)"/.exec(oq)?.[1];
    expect(keyInQc).toBe("forge-query-cache");
    expect(keyInQueue).toBe(keyInQc);
    expect(qc).toMatch(/key: "forge-query-cache"/);
  });
});
