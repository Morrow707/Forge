import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { workoutLogs } from "@shared/schema";
import { db } from "./db";
import { makeAssignedProgram, makeExercise, resetDatabase } from "./test-support/fixtures";
import { loginAs, makeLoginableUser, startTestServer, type TestClient, type TestServer } from "./test-support/http-app";

/* "I want hardy to have the access to bring me to that part of the app" (Scott, 2026-12-04). An
 * answer in a sentence names a page; the button opens it (a calendar on the day the answer is
 * about), and an iPhone build older than the page buttons still gets one through `link`. The model
 * is replaced with a fixed answer so the route's own wiring is what is tested. */

const modelAnswer = vi.hoisted(() => ({ current: { answer: "", found: true, date: null as string | null, pages: [] as string[] } }));
vi.mock("./ai", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./ai")>()),
  aiEnabled: true,
  askClaudeStructured: async () => modelAnswer.current,
}));

const OK = 200;
const LIFT_DAY = "2026-12-01";
let server: TestServer;
let coachClient: TestClient;
let coachId = 0;
let assignmentDay = "";

beforeAll(async () => {
  await resetDatabase();
  server = await startTestServer();
  const coach = await makeLoginableUser({ role: "coach", name: "Page Coach" } as never);
  coachId = coach.id;
  coachClient = await loginAs(server.baseUrl, coach);
  const squat = await makeExercise(coach.id, { name: "Page Back Squat" });
  const { assignment, day } = await makeAssignedProgram({ coachId: coach.id, athleteId: coach.id, exerciseIds: [squat.id] });
  await db.insert(workoutLogs).values({ assignmentId: assignment.id, programDayId: day.id, athleteId: coach.id, date: LIFT_DAY });
  assignmentDay = `/${assignment.id}/${day.id}/${LIFT_DAY}`;
});
afterAll(async () => server?.close());

describe("Hardy takes you to the page its answer names", () => {
  it("a calendar the answer names opens on the day the conversation named, and an older build gets it as `link`", async () => {
    modelAnswer.current = { answer: "Your training calendar is on My Training.", found: true, date: null, pages: ["/coach/my"] };
    const res = await coachClient.request("POST", "/api/hardy/ask", { body: { question: "Show me on the app", contextDate: LIFT_DAY } });
    expect(res.status).toBe(OK);
    expect(res.body.pages.map((p: { path: string }) => p.path)).toEqual([`/coach/my?date=${LIFT_DAY}`]);
    expect(res.body.link, "the button a build older than the page buttons draws").toBe(`/coach/my?date=${LIFT_DAY}`);
  });

  it("an answer about a logged day keeps its day button and opens the calendar on that day too", async () => {
    modelAnswer.current = { answer: "You squatted on December 1.", found: true, date: LIFT_DAY, pages: ["/coach/my"] };
    const res = await coachClient.request("POST", "/api/hardy/ask", { body: { question: "When did I squat last?" } });
    expect(res.body.link, "the day itself").toContain(assignmentDay);
    expect(res.body.pages[0].path).toBe(`/coach/my?date=${LIFT_DAY}`);
  });

  it("a page this person cannot open is never a button", async () => {
    modelAnswer.current = { answer: "Billing for admins is elsewhere.", found: true, date: null, pages: ["/admin/billing"] };
    const res = await coachClient.request("POST", "/api/hardy/ask", { body: { question: "Tell me about admin billing" } });
    expect(res.body.pages).toEqual([]);
    expect(res.body.link).toBeNull();
    expect(coachId).toBeGreaterThan(0);
  });
});
