/* eslint-disable ts-patterns/no-magic-numbers, ts-patterns/require-regex-example -- HTTP statuses and byte signatures */
/**
 * "Import a program" through the real routes: who is let in, what a good file returns, what an
 * unreadable one says, and that the import itself writes nothing. The model is a fake (there is
 * no AI key in the test environment); server/program-import.test.ts covers the reading and the
 * matching, this file covers the doors.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { count } from "drizzle-orm";
import { db, makeExercise, resetDatabase } from "./test-support/fixtures";
import { addToRoster, loginAs, makeLoginableUser, startTestServer, type TestServer } from "./test-support/http-app";
import { setProgramImportModelForTests } from "./program-import";
import { exercises, programs } from "@shared/schema";

const XLSX = readFileSync(path.join(__dirname, "__fixtures__", "program-import", "libreoffice-program.xlsx"));

async function upload(baseUrl: string, cookie: string, route: string, body: Buffer, name: string, type: string) {
  const form = new FormData();
  form.append("file", new Blob([new Uint8Array(body)], { type }), name);
  const res = await fetch(`${baseUrl}${route}`, { method: "POST", headers: { cookie }, body: form });
  const text = await res.text();
  let json: any = null; // eslint-disable-line ts-patterns/no-explicit-any -- response bodies are asserted field by field
  try {
    json = JSON.parse(text);
  } catch {
    json = text;
  }
  return { status: res.status, body: json };
}

async function cookieFor(baseUrl: string, email: string) {
  return (await loginAs(baseUrl, { email })).cookieHeader();
}

describe("importing a program", () => {
  let server: TestServer;
  beforeAll(async () => {
    server = await startTestServer();
  });
  afterAll(async () => {
    await server.close();
  });
  beforeEach(async () => {
    await resetDatabase();
    setProgramImportModelForTests(async (_source, names) => ({
      name: "Week 1",
      days: [
        {
          label: "Day 1 - Lower",
          order: 1,
          exercises: [
            { nameAsWritten: "Back Squat", sets: 5, reps: "5", percent1RM: 75 },
            { nameAsWritten: "Bulgrian Split Squat", sets: 3, reps: "8 each", libraryName: names.includes("Bulgarian Split Squat") ? "Bulgarian Split Squat" : null },
          ],
        },
      ],
    }));
  });
  afterEach(() => setProgramImportModelForTests(null));

  it("a coach on a plan gets a draft: a matched row and a flagged one, and nothing is written", async () => {
    const coach = await makeLoginableUser({ role: "coach" });
    await makeExercise(coach.id, { name: "Back Squat" });
    await makeExercise(coach.id, { name: "Bulgarian Split Squat" });
    const [programsBefore] = await db.select({ n: count() }).from(programs);
    const [exercisesBefore] = await db.select({ n: count() }).from(exercises);

    const res = await upload(server.baseUrl, await cookieFor(server.baseUrl, coach.email), "/api/coach/programs/import-draft", XLSX, "week.xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    expect(res.status).toBe(200);
    expect(res.body.name).toBe("Week 1");
    const rows = res.body.days[0].exercises;
    expect(rows[0]).toMatchObject({ nameAsWritten: "Back Squat", match: { status: "matched", exercise: { name: "Back Squat" } }, weight: "75% 1RM" });
    expect(rows[1].match.status).toBe("flagged");
    expect(rows[1].match.suggestions[0].name).toBe("Bulgarian Split Squat");
    expect(res.body.flaggedCount).toBe(1);

    const [programsAfter] = await db.select({ n: count() }).from(programs);
    const [exercisesAfter] = await db.select({ n: count() }).from(exercises);
    expect(programsAfter.n).toBe(programsBefore.n);
    expect(exercisesAfter.n).toBe(exercisesBefore.n);
  });

  it("an unreadable file gets a sentence, not a crash", async () => {
    const coach = await makeLoginableUser({ role: "coach" });
    const res = await upload(server.baseUrl, await cookieFor(server.baseUrl, coach.email), "/api/coach/programs/import-draft",
      Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0, 0]), "old.xls", "application/vnd.ms-excel");
    expect(res.status).toBe(422);
    expect(res.body.message).toMatch(/older Excel file \(\.xls\)/);
  });

  it("no file at all is a sentence", async () => {
    const coach = await makeLoginableUser({ role: "coach" });
    const res = await fetch(`${server.baseUrl}/api/coach/programs/import-draft`, {
      method: "POST",
      headers: { cookie: await cookieFor(server.baseUrl, coach.email) },
      body: new FormData(),
    });
    expect(res.status).toBe(400);
    expect((await res.json()).message).toMatch(/Choose a file/);
  });

  it("a coach whose plan is not active is refused the way every coach AI route refuses", async () => {
    const coach = await makeLoginableUser({ role: "coach", isBetaAccount: false });
    const res = await upload(server.baseUrl, await cookieFor(server.baseUrl, coach.email), "/api/coach/programs/import-draft", XLSX, "week.xlsx", "application/octet-stream");
    expect(res.status).toBe(403);
    expect(res.body.coachPlanInactive).toBe(true);
  });

  it("a coached athlete is refused: their coach builds their program", async () => {
    const coach = await makeLoginableUser({ role: "coach" });
    const athlete = await makeLoginableUser({ role: "athlete" });
    await addToRoster(coach.id, athlete.id);
    const res = await upload(server.baseUrl, await cookieFor(server.baseUrl, athlete.email), "/api/athlete/programs/import-draft", XLSX, "week.xlsx", "application/octet-stream");
    expect(res.status).toBe(403);
  });

  it("a Free Agent on Basic meets the AI paywall; on AI Coach they get a draft", async () => {
    const basic = await makeLoginableUser({ role: "athlete", isBetaAccount: false, freeAgentTier: "basic" });
    const refused = await upload(server.baseUrl, await cookieFor(server.baseUrl, basic.email), "/api/athlete/programs/import-draft", XLSX, "week.xlsx", "application/octet-stream");
    expect(refused.status).toBe(402);
    expect(refused.body.freeAgentPaywall).toBe(true);

    const paid = await makeLoginableUser({ role: "athlete", isBetaAccount: false, freeAgentTier: "ai_coach" });
    const ok = await upload(server.baseUrl, await cookieFor(server.baseUrl, paid.email), "/api/athlete/programs/import-draft", XLSX, "week.xlsx", "application/octet-stream");
    expect(ok.status).toBe(200);
    expect(ok.body.days[0].exercises).toHaveLength(2);
  });

  it("a coach cannot use the Free Agent route, and nobody signed out reaches either", async () => {
    const coach = await makeLoginableUser({ role: "coach" });
    const asCoach = await upload(server.baseUrl, await cookieFor(server.baseUrl, coach.email), "/api/athlete/programs/import-draft", XLSX, "week.xlsx", "application/octet-stream");
    expect(asCoach.status).toBe(403);
    const signedOut = await upload(server.baseUrl, "", "/api/coach/programs/import-draft", XLSX, "week.xlsx", "application/octet-stream");
    expect(signedOut.status).toBe(401);
  });

  // SEVERAL FILES IN ONE IMPORT (2027-01-02).
  async function uploadSeveral(cookie: string, files: Array<{ body: Buffer; name: string }>, as?: "one" | "each") {
    const form = new FormData();
    files.forEach((f) => form.append("files", new Blob([new Uint8Array(f.body)], { type: "application/octet-stream" }), f.name));
    if (as) form.append("as", as);
    const res = await fetch(`${server.baseUrl}/api/coach/programs/import-draft`, { method: "POST", headers: { cookie }, body: form });
    return { status: res.status, body: (await res.json()) as any }; // eslint-disable-line ts-patterns/no-explicit-any -- asserted field by field
  }
  const csv = (text: string) => Buffer.from(text, "utf8");
  const PAGE_ONE = { body: csv("Day,Exercise,Sets,Reps\nMonday,Back Squat,5,5\n"), name: "page-1.csv" };
  const PAGE_TWO = { body: csv("Day,Exercise,Sets,Reps\nMonday,Pull-Up,3,8\nWednesday,Deadlift,3,3\n"), name: "page-2.csv" };
  const NOT_A_PROGRAM = { body: Buffer.from([0, 1, 2, 3, 0, 255, 254, 0, 7, 0]), name: "scan.bin" };

  /** A reader that answers from the file's own text, so each file gives a different reading. */
  function readByContent() {
    setProgramImportModelForTests(async (source) => {
      const text = source.kind === "text" ? source.text : "";
      const second = text.includes("Pull-Up");
      return second
        ? { days: [{ label: "Monday", order: 1, exercises: [{ nameAsWritten: "Pull-Up", sets: 3, reps: "8" }] }, { label: "Wednesday", order: 2, exercises: [{ nameAsWritten: "Deadlift", sets: 3, reps: "3" }] }] }
        : { name: "Fall Block", days: [{ label: "Monday", order: 1, exercises: [{ nameAsWritten: "Back Squat", sets: 5, reps: "5" }] }] };
    });
  }

  it("several files are pages of ONE program by default, in the order chosen, and a page continues the day before it", async () => {
    const coach = await makeLoginableUser({ role: "coach" });
    await Promise.all(["Back Squat", "Pull-Up", "Deadlift"].map((name) => makeExercise(coach.id, { name })));
    readByContent();
    const res = await uploadSeveral(await cookieFor(server.baseUrl, coach.email), [PAGE_ONE, PAGE_TWO]);
    expect(res.status).toBe(200);
    expect(res.body.unread).toEqual([]);
    expect(res.body.drafts).toHaveLength(1);
    const [draft] = res.body.drafts;
    expect(draft.name).toBe("Fall Block");
    expect(draft.fileNames).toEqual(["page-1.csv", "page-2.csv"]);
    expect(draft.days.map((d: any) => d.title)).toEqual(["Monday", "Wednesday"]); // eslint-disable-line ts-patterns/no-explicit-any -- response body
    expect(draft.days[0].exercises.map((e: any) => e.nameAsWritten)).toEqual(["Back Squat", "Pull-Up"]); // eslint-disable-line ts-patterns/no-explicit-any -- response body
    expect((await db.select({ n: count() }).from(programs))[0].n).toBe(0);
  });

  it("with 'each', every file is its own draft, and a file that cannot be read is named while the others go ahead", async () => {
    const coach = await makeLoginableUser({ role: "coach" });
    await Promise.all(["Back Squat", "Pull-Up", "Deadlift"].map((name) => makeExercise(coach.id, { name })));
    readByContent();
    const res = await uploadSeveral(await cookieFor(server.baseUrl, coach.email), [PAGE_ONE, NOT_A_PROGRAM, PAGE_TWO], "each");
    expect(res.status).toBe(200);
    expect(res.body.drafts.map((d: any) => d.fileNames)).toEqual([["page-1.csv"], ["page-2.csv"]]); // eslint-disable-line ts-patterns/no-explicit-any -- response body
    expect(res.body.drafts[1].days.map((d: any) => d.title)).toEqual(["Monday", "Wednesday"]); // eslint-disable-line ts-patterns/no-explicit-any -- response body
    expect(res.body.unread).toHaveLength(1);
    expect(res.body.unread[0].fileName).toBe("scan.bin");
    expect(res.body.unread[0].message.length).toBeGreaterThan(20);
  });

  it("is refused with a sentence when no file could be read, and when there are too many files", async () => {
    const coach = await makeLoginableUser({ role: "coach" });
    const cookie = await cookieFor(server.baseUrl, coach.email);
    const none = await uploadSeveral(cookie, [NOT_A_PROGRAM, { ...NOT_A_PROGRAM, name: "scan-2.bin" }]);
    expect(none.status).toBe(422);
    expect(none.body.importRefused).toBe(true);
    const tooMany = await uploadSeveral(cookie, Array.from({ length: 13 }, (_, i) => ({ ...PAGE_ONE, name: `p${i}.csv` })));
    expect(tooMany.status).toBe(400);
    expect(tooMany.body.message).toContain("12 files");
  });
});
