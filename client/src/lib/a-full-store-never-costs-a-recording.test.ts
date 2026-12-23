/* eslint-disable ts-patterns/no-magic-numbers -- byte sizes in a storage test */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// 2026-12-22, build 1000: four dumbbell press takes were filmed (840 to 1,202 frames written each)
// and none of the four clips reached the server. The phone's small store was full of saved
// screens; when a clip had to be parked, the pointer to it was refused, and the code then DELETED
// the clip and threw. A recording is the only copy there is.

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

const files = new Map<string, string>();
const uploads: string[] = [];
const debugLines: string[] = [];

vi.mock("@capacitor/core", () => ({ Capacitor: { isNativePlatform: () => true, getPlatform: () => "ios" } }));
vi.mock("@capacitor/filesystem", () => ({
  Directory: { Data: "DATA" },
  Encoding: { UTF8: "utf8" },
  Filesystem: {
    writeFile: async ({ path, data }: { path: string; data: string }) => { files.set(path, data); return { uri: path }; },
    readFile: async ({ path }: { path: string }) => {
      if (!files.has(path)) throw new Error("no such file");
      return { data: files.get(path)! };
    },
    deleteFile: async ({ path }: { path: string }) => { files.delete(path); },
    readdir: async ({ path }: { path: string }) => ({
      files: [...files.keys()].filter((k) => k.startsWith(`${path}/`)).map((k) => ({ name: k.slice(path.length + 1) })),
    }),
  },
}));
vi.mock("@capacitor/network", () => ({ Network: { addListener: vi.fn(), getStatus: async () => ({ connectionType: "wifi" }) } }));
vi.mock("@capacitor/app", () => ({ App: { addListener: vi.fn() } }));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), warning: vi.fn(), success: vi.fn(), info: vi.fn() } }));
vi.mock("@/lib/debug-console", () => ({ logDebug: (_tag: string, line: string) => debugLines.push(line) }));
vi.mock("@/lib/pending-log-files", () => ({
  pendingLogFilesSupported: () => true,
  pendingLogFilePath: (id: string) => `pending-logs/${id}.json`,
  writePendingLogFile: async () => "",
  readPendingLogFile: async () => null,
  deletePendingLogFile: async () => {},
}));
vi.mock("@/lib/queryClient", () => ({
  apiRequest: vi.fn(async () => ({ json: async () => ({ attached: true }) })),
  uploadWithProgress: vi.fn(async (url: string) => { uploads.push(url); return { url: "/uploads/form-videos/x.mp4" }; }),
  queryClient: { invalidateQueries: vi.fn() },
  ApiError: class ApiError extends Error { status = 0; code?: string; },
}));

const QUOTA = 5 * 1024 * 1024;
let store: QuotaStorage;

beforeEach(() => {
  vi.resetModules();
  files.clear();
  uploads.length = 0;
  debugLines.length = 0;
  store = new QuotaStorage(QUOTA);
  vi.stubGlobal("localStorage", store);
  vi.stubGlobal("crypto", { randomUUID: () => `clip-${Math.random().toString(36).slice(2)}` });
  vi.stubGlobal("window", { addEventListener: vi.fn(), removeEventListener: vi.fn(), dispatchEvent: vi.fn() });
  vi.stubGlobal("CustomEvent", class { constructor(public type: string, public init?: unknown) {} });
  vi.stubGlobal(
    "FileReader",
    class {
      result: string | null = null;
      onloadend: (() => void) | null = null;
      onerror: (() => void) | null = null;
      readAsDataURL(blob: Blob) {
        void blob.arrayBuffer().then((buf) => {
          this.result = `data:${blob.type};base64,${Buffer.from(buf).toString("base64")}`;
          this.onloadend?.();
        });
      }
    },
  );
});
afterEach(() => vi.unstubAllGlobals());

const clip = () => new Blob(["a recorded set"], { type: "video/mp4" });
const context = { label: "Dumbbell Shoulder Press, set 1" };

async function load() {
  const owner = await import("@/lib/queue-owner");
  owner.setQueueOwner(7);
  return import("@/lib/video-offline-store");
}

describe("a full store never costs a recording", () => {
  it("clears saved screens and parks the pointer; the clip is on disk and nothing throws", async () => {
    store.setItem("forge:day-cache:1:2:2026-12-22", "d".repeat(2_600_000));
    store.setItem("forge-query-cache", "q".repeat(QUOTA - 2_600_000 - 100));
    const m = await load();
    const id = await m.persistVideoForUpload(clip(), "/api/athlete/form-video", "video", "press.mp4", context);
    expect(id).toBeTruthy();
    expect(files.has(`pending-video-uploads/${id}`)).toBe(true);
    expect(m.listPendingVideos().map((e) => e.id)).toEqual([id]);
    expect(store.getItem("forge-query-cache")).toBeNull();
    expect(debugLines.some((l) => /queue pointer refused .*storage holds/.test(l))).toBe(true);
  });

  it("when the pointer is still refused the clip stays, and the next flush uploads it from its own record", async () => {
    // Nothing here can be cleared: the store is full of something that is not a saved screen.
    store.setItem("forge:something-else", "x".repeat(QUOTA - 30));
    const m = await load();
    const id = await m.persistVideoForUpload(clip(), "/api/athlete/form-video", "video", "press.mp4", context);
    expect(id).toBeTruthy();
    expect(files.has(`pending-video-uploads/${id}`)).toBe(true);
    expect(files.has(`pending-video-uploads/${id}.json`)).toBe(true);
    expect(m.listPendingVideos()).toHaveLength(0);

    await m.flushPendingVideos();
    expect(uploads).toEqual(["/api/athlete/form-video"]);
    // Uploaded, so the clip and its record are taken back off the phone.
    expect([...files.keys()].filter((k) => k.startsWith("pending-video-uploads/"))).toEqual([]);
    expect(debugLines.some((l) => /adopted 1 clip/.test(l))).toBe(true);
  });
});
