/**
 * THE PROGRAMS ADDED SINCE 2026-11-22 ARE POSTED ONCE (2027-01-01, on Scott's word).
 *
 * On real Postgres: the one-time step posts every file program still unposted, a second run
 * does nothing, and a program an admin unposts afterwards stays unposted on the next deploy.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { exercises, programs } from "@shared/schema";
import { db, makeCoach, resetDatabase } from "./test-support/fixtures";
import { readSeasonProgramFile, seasonProgramFiles } from "./season-program-files";
import { exerciseNamesIn } from "./season-program-structure";
import { POST_PROGRAMS_2027_01_01_MARKER, POST_SEASON_PROGRAMS_MARKER, postSeasonProgramsOnce, seedSeasonPrograms } from "./seed-season-programs";

const SETUP_TIMEOUT_MS = 120_000;
const FILE = seasonProgramFiles()[0];
const ENTRIES = readSeasonProgramFile(FILE).programs;
let ownerId = 0;

const unposted = async () =>
  (await db.select({ name: programs.name }).from(programs).where(and(eq(programs.coachId, ownerId), eq(programs.isPublished, false)))).length;

beforeAll(async () => {
  await resetDatabase();
  ownerId = (await makeCoach({ role: "admin", name: "Forge" })).id;
  const names = [...new Set(ENTRIES.flatMap(exerciseNamesIn))];
  await db.insert(exercises).values(names.map((name) => ({ coachId: ownerId, name })));
  await seedSeasonPrograms(ownerId, { files: [FILE] });
}, SETUP_TIMEOUT_MS);

describe("posting the programs added since 2026-11-22", () => {
  it("has its own marker, so the 2026-11-22 run having happened does not stop it", async () => {
    expect(POST_PROGRAMS_2027_01_01_MARKER).not.toBe(POST_SEASON_PROGRAMS_MARKER);
    expect(await unposted()).toBe(ENTRIES.length);
    expect(await postSeasonProgramsOnce(ownerId, [FILE], POST_SEASON_PROGRAMS_MARKER)).toBe(ENTRIES.length);
    await db.update(programs).set({ isPublished: false }).where(eq(programs.coachId, ownerId));
    expect(await postSeasonProgramsOnce(ownerId, [FILE], POST_SEASON_PROGRAMS_MARKER)).toBeNull();
    expect(await unposted()).toBe(ENTRIES.length);
  });

  it("posts every file program once, and never again after an admin unposts one", async () => {
    expect(await postSeasonProgramsOnce(ownerId, [FILE], POST_PROGRAMS_2027_01_01_MARKER)).toBe(ENTRIES.length);
    expect(await unposted()).toBe(0);
    await db.update(programs).set({ isPublished: false }).where(and(eq(programs.coachId, ownerId), eq(programs.name, ENTRIES[0].name)));
    expect(await postSeasonProgramsOnce(ownerId, [FILE], POST_PROGRAMS_2027_01_01_MARKER)).toBeNull();
    expect(await unposted()).toBe(1);
  });
});
