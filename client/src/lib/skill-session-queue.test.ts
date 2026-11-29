/**
 * THE SKILL-SESSION QUEUE'S RULES, driven with a fake server and a fake store (no browser).
 * See skill-session-queue.ts: any failure keeps the take, nothing is dropped for a refusal,
 * the newest save of a set wins, and a take is only sent for the account that filmed it.
 */
import { beforeEach, describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { ApiError, NetworkError } from "./queryClient";
import { setQueueOwner } from "./queue-owner";
import {
  flushSkillSessionsWith,
  pendingSkillSessionCount,
  readQueue,
  refusalOf,
  saveSkillSessionWith,
  setKeyOf,
  type SkillSessionBody,
} from "./skill-session-queue";

const ATHLETE = 7;
const OTHER = 8;
const HOUR_MS = 3_600_000;

function harness() {
  const store = new Map<string, string>();
  const posted: SkillSessionBody[] = [];
  const state = { fail: null as unknown, clock: 1_000_000, full: false };
  const deps = {
    post: async (body: SkillSessionBody) => {
      if (state.fail) throw state.fail;
      posted.push(body);
    },
    storage: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        if (state.full) throw new Error("QuotaExceededError");
        store.set(k, v);
      },
    },
    now: () => state.clock,
    log: () => {},
  };
  return { deps, posted, state };
}

const take = (setNumber: number | undefined, elapsedSeconds: number): SkillSessionBody => ({
  skillAssignmentId: 1,
  skillProgramDayId: 2,
  skillProgramExerciseId: 3,
  trackingLevel: "sprint",
  elapsedSeconds,
  ...(setNumber != null ? { setNumber, date: "2026-11-29" } : {}),
});

const offline = new NetworkError("Can't reach Forge");
const apiError = (status: number, message: string) => new ApiError(status, message);

describe("the skill-session queue", () => {
  beforeEach(() => setQueueOwner(ATHLETE));

  it("a save that lands is not queued", async () => {
    const h = harness();
    expect(await saveSkillSessionWith(h.deps, take(1, 4.9))).toEqual({ status: "saved" });
    expect(h.posted).toHaveLength(1);
    expect(readQueue(h.deps.storage)).toHaveLength(0);
  });

  it("an unreachable server queues the take, and the next flush sends it", async () => {
    const h = harness();
    h.state.fail = offline;
    expect(await saveSkillSessionWith(h.deps, take(1, 4.9))).toEqual({ status: "queued" });
    expect(pendingSkillSessionCount(h.deps.storage)).toBe(1);
    expect(await flushSkillSessionsWith(h.deps)).toBe(0);
    expect(pendingSkillSessionCount(h.deps.storage)).toBe(1);
    h.state.fail = null;
    expect(await flushSkillSessionsWith(h.deps)).toBe(1);
    expect(h.posted).toEqual([take(1, 4.9)]);
    expect(pendingSkillSessionCount(h.deps.storage)).toBe(0);
  });

  it("a 500 and a signed-out 401 queue like an unreachable server", async () => {
    for (const err of [apiError(500, "boom"), apiError(401, "Not signed in")]) {
      const h = harness();
      h.state.fail = err;
      expect((await saveSkillSessionWith(h.deps, take(1, 4.9))).status).toBe("queued");
    }
  });

  it("a refusal is HELD with the server's sentence, never dropped, and retried on a slower clock", async () => {
    const h = harness();
    h.state.fail = apiError(403, "A parent or guardian needs to finish setting up this account.");
    const result = await saveSkillSessionWith(h.deps, take(1, 4.9));
    expect(result).toEqual({ status: "held", reason: "A parent or guardian needs to finish setting up this account." });
    // Not retried straight away...
    h.state.fail = null;
    expect(await flushSkillSessionsWith(h.deps)).toBe(0);
    expect(pendingSkillSessionCount(h.deps.storage)).toBe(1);
    // ...and sent once its clock comes round, however many times it was refused in between.
    h.state.clock += HOUR_MS;
    h.state.fail = apiError(403, "still held");
    expect(await flushSkillSessionsWith(h.deps)).toBe(0);
    expect(pendingSkillSessionCount(h.deps.storage)).toBe(1);
    h.state.fail = null;
    h.state.clock += 24 * HOUR_MS;
    expect(await flushSkillSessionsWith(h.deps)).toBe(1);
    expect(pendingSkillSessionCount(h.deps.storage)).toBe(0);
  });

  it("the newest save of a set wins: an older queued save of it is never replayed over a retake", async () => {
    const h = harness();
    h.state.fail = offline;
    await saveSkillSessionWith(h.deps, take(1, 5.4));
    h.state.fail = null;
    // The athlete retakes set 1 with a connection: it lands, and the stale one is gone.
    await saveSkillSessionWith(h.deps, take(1, 4.8));
    expect(pendingSkillSessionCount(h.deps.storage)).toBe(0);
    expect(await flushSkillSessionsWith(h.deps)).toBe(0);
    expect(h.posted).toEqual([take(1, 4.8)]);
  });

  it("two queued saves of one set leave one, the later; different sets are both kept", async () => {
    const h = harness();
    h.state.fail = offline;
    await saveSkillSessionWith(h.deps, take(1, 5.4));
    await saveSkillSessionWith(h.deps, take(1, 4.8));
    await saveSkillSessionWith(h.deps, take(2, 5.0));
    const queued = readQueue(h.deps.storage).map((e) => e.body.elapsedSeconds);
    expect(queued).toEqual([4.8, 5.0]);
  });

  it("a save that names no set appends, so two of them are both kept", async () => {
    const h = harness();
    h.state.fail = offline;
    await saveSkillSessionWith(h.deps, take(undefined, 5.4));
    await saveSkillSessionWith(h.deps, take(undefined, 4.8));
    expect(setKeyOf(take(undefined, 1))).toBeNull();
    expect(pendingSkillSessionCount(h.deps.storage)).toBe(2);
  });

  it("a take is only sent while the account that filmed it is signed in", async () => {
    const h = harness();
    h.state.fail = offline;
    await saveSkillSessionWith(h.deps, take(1, 4.9));
    h.state.fail = null;
    setQueueOwner(OTHER);
    expect(await flushSkillSessionsWith(h.deps)).toBe(0);
    expect(h.posted).toHaveLength(0);
    setQueueOwner(null);
    expect(await flushSkillSessionsWith(h.deps)).toBe(0);
    setQueueOwner(ATHLETE);
    expect(await flushSkillSessionsWith(h.deps)).toBe(1);
  });

  it("when the take can be neither sent nor stored, the caller hears about it", async () => {
    const h = harness();
    h.state.fail = offline;
    h.state.full = true;
    await expect(saveSkillSessionWith(h.deps, take(1, 4.9))).rejects.toBe(offline);
  });

  it("a network failure is not a refusal; a 4xx is", () => {
    expect(refusalOf(offline)).toBeNull();
    expect(refusalOf(apiError(500, "x"))).toBeNull();
    expect(refusalOf(apiError(401, "x"))).toBeNull();
    expect(refusalOf(apiError(400, "That drill isn't on this day."))).toBe("That drill isn't on this day.");
  });
});

describe("every skill dialog saves through the queue", () => {
  const DIR = join(__dirname, "..", "components");
  const strip = (src: string) =>
    src
      .split("\n")
      .filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l))
      .join("\n");

  it("no component posts a skill session directly", () => {
    const offenders = readdirSync(DIR)
      .filter((f) => f.endsWith(".tsx"))
      .filter((f) => strip(readFileSync(join(DIR, f), "utf8")).includes("/api/athlete/skill-session-logs"));
    expect(offenders).toEqual([]);
  });

  it("the four skill dialogs call it", () => {
    for (const f of ["av-sprint", "sprint", "av-mechanics", "mechanics"]) {
      expect(strip(readFileSync(join(DIR, `${f}-tracker-dialog.tsx`), "utf8"))).toContain("await saveSkillSession(");
    }
  });

  it("the sync starts at launch and again when the account is known", () => {
    const root = join(__dirname, "..");
    expect(strip(readFileSync(join(root, "main.tsx"), "utf8"))).toContain("m.startSkillSessionSync()");
    expect(strip(readFileSync(join(root, "hooks", "use-auth.tsx"), "utf8"))).toMatch(/if \(user\) void import\("@\/lib\/skill-session-sync"\)\.then\(\(m\) => m\.flushSkillSessions\(\)\);/);
  });
});
