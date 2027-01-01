/**
 * THE WORKOUT PICKER THROUGH THE REAL ROUTES ON REAL POSTGRES (2026-12-31).
 *
 * A Free Agent, a coach and an admin build one session for their own training and start it, add
 * it to their calendar or save it. A coached athlete is refused, because their coach sets their
 * training, and an athletic trainer cannot save one. Hardy and the AI coach answer a sentence
 * that asks for a workout with the picker and no model.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { assignments, athleteChatMessages, exercises, programs, workoutPickerPreferences } from "@shared/schema";
import { db, makeExercise, resetDatabase } from "./test-support/fixtures";
import { addToRoster, loginAs, makeLoginableUser, startTestServer, type TestServer } from "./test-support/http-app";
import { storage } from "./storage";

const OK = 200;
const CREATED = 201;
const BAD_REQUEST = 400;
const FORBIDDEN = 403;
const TODAY = "2027-01-04";
const HALF_HOUR = 30;
const NO_SUCH_EXERCISE = 987654;

let server: TestServer;

/** A small library owned by the person: one warm-up, one squat, one accessory. */
async function libraryFor(userId: number) {
  const warm = await makeExercise(userId, { name: "Hip Circles", category: "mobility", muscleGroup: "Hip Flexors", equipment: "Bodyweight", movementType: "Mobility" });
  const squat = await makeExercise(userId, { name: "Goblet Squat", category: "strength", muscleGroup: "Quads", equipment: "Dumbbell", movementType: "Squat" });
  const curl = await makeExercise(userId, { name: "Leg Curl", category: "accessory", muscleGroup: "Hamstrings", equipment: "Machine", movementType: "Pull" });
  return { warm, squat, curl };
}

const outline = (lib: Awaited<ReturnType<typeof libraryFor>>) => [
  { exerciseId: lib.warm.id, role: "warm", sets: 1, reps: "8-10", rest: 0 },
  { exerciseId: lib.squat.id, role: "main", sets: 3, reps: "8-10", rest: 75, note: "Use a kettlebell" },
  { exerciseId: lib.curl.id, role: "fin", sets: 3, reps: "30 s", rest: 45 },
];

describe("the workout picker", () => {
  beforeAll(async () => {
    server = await startTestServer();
  });
  afterAll(async () => {
    await server.close();
  });
  beforeEach(async () => {
    await resetDatabase();
  });

  it("gives a Free Agent their library and remembers level, goal and equipment for the next visit", async () => {
    const freeAgent = await makeLoginableUser({ role: "athlete" });
    const lib = await libraryFor(freeAgent.id);
    const client = await loginAs(server.baseUrl, freeAgent);

    const first = await client.get(`/api/athlete/workout-picker?today=${TODAY}`);
    expect(first.status).toBe(OK);
    expect(first.body.firstVisit).toBe(true);
    expect(first.body.exercises.map((e: { name: string }) => e.name).sort()).toEqual(["Goblet Squat", "Hip Circles", "Leg Curl"]);
    expect(first.body.exercises.find((e: { id: number }) => e.id === lib.squat.id)).toMatchObject({ cat: "strength", m: "Quads", eq: "Dumbbell", mv: "Squat" });

    const put = await client.put("/api/athlete/workout-picker/choices", { choices: { level: 2, goal: "strength", equip: ["dumbbell", "bench"], seed: 9, lighter: true } });
    expect(put.status).toBe(OK);
    const second = await client.get("/api/athlete/workout-picker");
    expect(second.body.firstVisit).toBe(false);
    expect(second.body.choices).toMatchObject({ level: 2, goal: "strength", equip: ["dumbbell", "bench"] });
    // The shuffle and "lighter today" belong to one session and are not carried over.
    expect(second.body.choices).toMatchObject({ seed: 1, lighter: false });
  });

  it("starts a workout: a program of one day with its warm-up, on the person's own calendar today", async () => {
    const freeAgent = await makeLoginableUser({ role: "athlete" });
    const lib = await libraryFor(freeAgent.id);
    const client = await loginAs(server.baseUrl, freeAgent);

    const saved = await client.post("/api/athlete/workout-picker/workouts", { name: "Legs, 30 min", choices: { area: "legs", minutes: HALF_HOUR }, items: outline(lib), date: TODAY });
    expect(saved.status).toBe(CREATED);
    const [assignment] = await db.select().from(assignments).where(eq(assignments.athleteId, freeAgent.id));
    expect(assignment.programId).toBe(saved.body.programId);
    expect(assignment.coachId).toBe(freeAgent.id);
    expect(saved.body.dayPath).toMatch(new RegExp(`^/athlete/day/${assignment.id}/\\d+/${TODAY}$`));

    const program = await storage.getProgramFull(saved.body.programId);
    const day = program!.weeks[0].days[0];
    expect(program!.description).toContain("Workout Picker");
    expect(day.warmup?.items.map((w) => w.exerciseId)).toEqual([lib.warm.id]);
    expect(day.exercises.map((ex) => [ex.exerciseId, ex.sets, ex.reps, ex.restSeconds, ex.notes])).toEqual([
      [lib.squat.id, 3, "8-10", 75, "Use a kettlebell"],
      [lib.curl.id, 3, "30 s", 45, "Finisher"],
    ]);
    // What was chosen is kept for the next visit.
    const [kept] = await db.select().from(workoutPickerPreferences).where(eq(workoutPickerPreferences.userId, freeAgent.id));
    expect(kept.choices).toMatchObject({ area: "legs", minutes: HALF_HOUR });
  });

  it("saves as a program only when no day is given, and refuses an exercise outside the person's library", async () => {
    const freeAgent = await makeLoginableUser({ role: "athlete" });
    const lib = await libraryFor(freeAgent.id);
    const client = await loginAs(server.baseUrl, freeAgent);

    const saved = await client.post("/api/athlete/workout-picker/workouts", { name: "Legs, 30 min", choices: {}, items: outline(lib) });
    expect(saved.status).toBe(CREATED);
    expect(saved.body.dayPath).toBeNull();
    expect(await db.select().from(assignments)).toHaveLength(0);

    const before = (await db.select().from(programs)).length;
    const stranger = await client.post("/api/athlete/workout-picker/workouts", { name: "x", choices: {}, items: [{ exerciseId: NO_SUCH_EXERCISE, role: "main", sets: 3, reps: "5", rest: 60 }] });
    expect(stranger.status).toBe(BAD_REQUEST);
    expect((await db.select().from(programs)).length).toBe(before);
  });

  it("refuses a coached athlete on every route, with a sentence that says why", async () => {
    const coach = await makeLoginableUser({ role: "coach" });
    const athlete = await makeLoginableUser({ role: "athlete" });
    await addToRoster(coach.id, athlete.id);
    const lib = await libraryFor(athlete.id);
    const client = await loginAs(server.baseUrl, athlete);

    const read = await client.get("/api/athlete/workout-picker");
    expect(read.status).toBe(FORBIDDEN);
    expect(read.body.message).toContain("Your coach sets your training");
    expect((await client.put("/api/athlete/workout-picker/choices", { choices: { level: 2 } })).status).toBe(FORBIDDEN);
    expect((await client.post("/api/athlete/workout-picker/workouts", { name: "x", choices: {}, items: outline(lib), date: TODAY })).status).toBe(FORBIDDEN);
    expect(await db.select().from(programs)).toHaveLength(0);
    expect(await db.select().from(workoutPickerPreferences)).toHaveLength(0);
  });

  it("works for a coach and an admin on their own calendar, and an admin's saved workout stays unposted", async () => {
    const coach = await makeLoginableUser({ role: "coach" });
    const admin = await makeLoginableUser({ role: "admin" });
    const coachLib = await libraryFor(coach.id);
    const adminLib = await libraryFor(admin.id);
    const coachClient = await loginAs(server.baseUrl, coach);
    const adminClient = await loginAs(server.baseUrl, admin);

    const coachSaved = await coachClient.post("/api/coach/my/workout-picker/workouts", { name: "Legs, 30 min", choices: {}, items: outline(coachLib), date: TODAY });
    expect(coachSaved.status).toBe(CREATED);
    expect(coachSaved.body.dayPath).toMatch(/^\/coach\/my\/day\//);
    const adminSaved = await adminClient.post("/api/admin/my/workout-picker/workouts", { name: "Legs, 30 min", choices: {}, items: outline(adminLib), date: TODAY });
    expect(adminSaved.status).toBe(CREATED);
    expect(adminSaved.body.dayPath).toMatch(/^\/admin\/my\/day\//);
    const [adminProgram] = await db.select().from(programs).where(eq(programs.id, adminSaved.body.programId));
    expect(adminProgram.isPublished).toBe(false);
    // A role's address is its own: a coach is not served the athlete's.
    expect((await coachClient.get("/api/athlete/workout-picker")).status).toBe(FORBIDDEN);
  });

  it("does not let an athletic trainer save a workout", async () => {
    const head = await makeLoginableUser({ role: "coach" });
    const trainer = await makeLoginableUser({ role: "coach" });
    const lib = await libraryFor(trainer.id);
    const client = await loginAs(server.baseUrl, trainer);
    const code = await storage.getOrCreateStaffInviteCode(head.id);
    expect((await client.post("/api/coach/staff/join", { code, staffKind: "athletic_trainer" })).status).toBe(CREATED);

    expect((await client.get("/api/coach/my/workout-picker")).status).toBe(FORBIDDEN);
    expect((await client.post("/api/coach/my/workout-picker/workouts", { name: "x", choices: {}, items: outline(lib), date: TODAY })).status).toBe(FORBIDDEN);
    expect(await db.select().from(programs)).toHaveLength(0);
  });

  it("has Hardy open the picker on what a sentence asks for, for a Free Agent and not for a coached athlete", async () => {
    const freeAgent = await makeLoginableUser({ role: "athlete" });
    const coach = await makeLoginableUser({ role: "coach" });
    const coached = await makeLoginableUser({ role: "athlete" });
    await addToRoster(coach.id, coached.id);
    const freeClient = await loginAs(server.baseUrl, freeAgent);
    const coachedClient = await loginAs(server.baseUrl, coached);

    const asked = await freeClient.post("/api/hardy/ask", { question: "I have 20 minutes and dumbbells" });
    expect(asked.status).toBe(OK);
    expect(asked.body.pages[0].path).toMatch(/^\/athlete\/workout-picker\?/);
    expect(asked.body.pages[0].path).toContain("minutes=20");
    expect(asked.body.pages[0].path).toContain("equip=dumbbell");
    expect(asked.body.link).toBe(asked.body.pages[0].path);
    const found = await freeClient.get(`/api/hardy/search?q=${encodeURIComponent("quick leg workout")}`);
    expect(found.body.pages[0].path).toContain("area=legs");
    const today = await freeClient.post("/api/hardy/ask", { question: "what should I do today?" });
    expect(today.body.pages[0].path).toBe("/athlete/workout-picker");

    const refused = await coachedClient.post("/api/hardy/ask", { question: "I have 20 minutes and dumbbells" });
    expect(JSON.stringify(refused.body)).not.toContain("workout-picker?");
    // Pain is a warning on the answer, never a refusal: the workout is still built.
    const pain = await freeClient.post("/api/hardy/ask", { question: "my knee hurts, build me a leg workout" });
    expect(pain.body.pages[0].path).toContain("area=legs");
    expect(pain.body.answer).toContain("Get it checked");
    expect(pain.body.answer).toContain("at your own risk");
    const plain = await freeClient.post("/api/hardy/ask", { question: "build me a leg workout" });
    expect(plain.body.answer).not.toContain("Get it checked");
  });

  it("has the AI coach answer a workout request with the picker, and change it on a follow-up, with no model", async () => {
    const freeAgent = await makeLoginableUser({ role: "athlete" });
    const client = await loginAs(server.baseUrl, freeAgent);

    const first = await client.post("/api/athlete/chat", { content: "build me a 30 minute leg workout with dumbbells" });
    expect(first.status).toBe(CREATED);
    expect(first.body.assistantMessage.pickerQuery).toContain("area=legs");
    expect(first.body.assistantMessage.pickerQuery).toContain("minutes=30");
    expect(first.body.assistantMessage.content).toContain("Workout Picker");

    const second = await client.post("/api/athlete/chat", { content: "make it shorter and no lunges" });
    expect(second.body.assistantMessage.pickerQuery).toContain("minutes=20");
    expect(second.body.assistantMessage.pickerQuery).toContain("avoid=lunge");
    expect(second.body.assistantMessage.pickerQuery).toContain("area=legs");

    expect(first.body.assistantMessage.content).not.toContain("Get it checked");

    const rows = await db.select().from(athleteChatMessages).where(eq(athleteChatMessages.athleteId, freeAgent.id));
    expect(rows.filter((r) => r.role === "athlete")).toHaveLength(2);
    expect(rows.filter((r) => r.pickerQuery !== null)).toHaveLength(2);
    // The transcript the athlete reads back carries the choices, so the chat can draw the workout.
    const history = await client.get("/api/athlete/chat");
    expect(history.body.filter((m: { pickerQuery: string | null }) => m.pickerQuery).length).toBe(2);
  });

  it("warns and still builds the workout when the AI coach is asked for one with pain in the sentence", async () => {
    const freeAgent = await makeLoginableUser({ role: "athlete" });
    const client = await loginAs(server.baseUrl, freeAgent);
    const hurt = await client.post("/api/athlete/chat", { content: "my knee hurts, build me a leg workout" });
    expect(hurt.status).toBe(CREATED);
    expect(hurt.body.assistantMessage.content).toContain("Get it checked");
    expect(hurt.body.assistantMessage.content).toContain("at your own risk");
    expect(hurt.body.assistantMessage.pickerQuery).toContain("area=legs");
    expect(hurt.body.assistantMessage.pickerQuery).toContain("skip=knees");
  });

  it("tells the Programs page a person's level and goal, and answers a coached athlete without refusing", async () => {
    const freeAgent = await makeLoginableUser({ role: "athlete" });
    const client = await loginAs(server.baseUrl, freeAgent);
    const before = await client.get("/api/athlete/workout-picker/choices");
    expect(before.status).toBe(OK);
    expect(before.body).toMatchObject({ allowed: true, firstVisit: true });
    const saved = await client.put("/api/athlete/workout-picker/choices", { choices: { ...before.body.choices, level: 2, goal: "muscle" } });
    expect(saved.status).toBe(OK);
    const after = await client.get("/api/athlete/workout-picker/choices");
    expect(after.body).toMatchObject({ allowed: true, firstVisit: false });
    expect(after.body.choices).toMatchObject({ level: 2, goal: "muscle" });

    const coach = await makeLoginableUser({ role: "coach" });
    const coached = await makeLoginableUser({ role: "athlete" });
    await addToRoster(coach.id, coached.id);
    const coachedClient = await loginAs(server.baseUrl, coached);
    const answer = await coachedClient.get("/api/athlete/workout-picker/choices");
    expect(answer.status).toBe(OK);
    expect(answer.body.allowed).toBe(false);
  });

  it("has the AI coach's chat answer today, moving today, plates and how-to with no model, with buttons", async () => {
    const freeAgent = await makeLoginableUser({ role: "athlete" });
    const lib = await libraryFor(freeAgent.id);
    const client = await loginAs(server.baseUrl, freeAgent);

    const nothing = await client.post("/api/athlete/chat", { content: "what should I do today?" });
    expect(nothing.status).toBe(CREATED);
    expect(nothing.body.assistantMessage.content).toContain("Nothing you added yourself is planned for today");
    expect(nothing.body.assistantMessage.actions[0]).toMatchObject({ kind: "link", href: "/athlete/workout-picker" });

    const today = new Date().toISOString().slice(0, "2027-01-04".length);
    const saved = await client.post("/api/athlete/workout-picker/workouts", { name: "Legs, 30 min", choices: { area: "legs", minutes: HALF_HOUR }, items: outline(lib), date: today });
    expect(saved.status).toBe(CREATED);

    const planned = await client.post("/api/athlete/chat", { content: "what should I do today?" });
    expect(planned.body.assistantMessage.content).toContain("Legs, 30 min");
    expect(planned.body.assistantMessage.actions[0].href).toBe(saved.body.dayPath);

    const move = await client.post("/api/athlete/chat", { content: "I can't train today" });
    const button = move.body.assistantMessage.actions[0];
    expect(button).toMatchObject({ kind: "post", api: "/api/my/calendar/move-day" });
    // The tap is what moves it: before it, the day is still today.
    const still = await client.post("/api/athlete/chat", { content: "what should I do today?" });
    expect(still.body.assistantMessage.content).toContain("Legs, 30 min");
    const tapped = await client.post(button.api, button.body);
    expect(tapped.status).toBe(OK);
    const after = await client.post("/api/athlete/chat", { content: "what should I do today?" });
    expect(after.body.assistantMessage.content).toContain("Nothing you added yourself is planned for today");

    const plates = await client.post("/api/athlete/chat", { content: "what's 80% of 225" });
    expect(plates.body.assistantMessage.content).toContain("180 lbs");

    await db.update(exercises).set({ instructions: "Hold the weight at your chest and sit between your heels." }).where(eq(exercises.id, lib.squat.id));
    const how = await client.post("/api/athlete/chat", { content: "how do I do a goblet squat?" });
    expect(how.body.assistantMessage.content).toContain("sit between your heels");
    expect(how.body.assistantMessage.actions[0].href).toBe(`/athlete/exercises/${lib.squat.id}`);

    const history = await client.get("/api/athlete/chat");
    expect(history.body.filter((m: { actions: unknown[] | null }) => m.actions?.length).length).toBeGreaterThan(1);
  });

  it("saves a picked week as one program and puts each day on its own date", async () => {
    const freeAgent = await makeLoginableUser({ role: "athlete" });
    const lib = await libraryFor(freeAgent.id);
    const client = await loginAs(server.baseUrl, freeAgent);
    const days = [
      { name: "Day 1: Full body, 30 min", items: outline(lib), date: "2027-01-04" },
      { name: "Day 2: Full body, 30 min", items: outline(lib), date: "2027-01-07" },
    ];
    const saved = await client.post("/api/athlete/workout-picker/weeks", { name: "2 days a week, 30 min", choices: { minutes: HALF_HOUR }, days });
    expect(saved.status).toBe(CREATED);
    expect(saved.body.dayPaths).toHaveLength(days.length);
    expect(saved.body.dayPaths[0]).toContain("2027-01-04");
    expect(saved.body.dayPaths[1]).toContain("2027-01-07");
    const detail = await client.get(`/api/athlete/programs/${saved.body.programId}`);
    expect(detail.body.weeks[0].days.map((d: { title: string }) => d.title)).toEqual(days.map((d) => d.name));
    const [, , , assignmentId, programDayId, date] = saved.body.dayPaths[1].split("/");
    const second = await client.get(`/api/athlete/day?assignmentId=${assignmentId}&programDayId=${programDayId}&date=${date}`);
    expect(second.status).toBe(OK);
    expect(second.body.title ?? second.body.day?.title ?? JSON.stringify(second.body)).toContain("Day 2");

    const onlySaved = await client.post("/api/athlete/workout-picker/weeks", { name: "Kept", choices: {}, days: days.map((d) => ({ name: d.name, items: d.items })) });
    expect(onlySaved.body.dayPaths).toEqual([]);
    const tooFew = await client.post("/api/athlete/workout-picker/weeks", { name: "One", choices: {}, days: days.slice(0, 1) });
    expect(tooFew.status).toBe(BAD_REQUEST);
    const unknown = await client.post("/api/athlete/workout-picker/weeks", { name: "Bad", choices: {}, days: days.map((d) => ({ ...d, items: [{ ...d.items[0], exerciseId: NO_SUCH_EXERCISE }] })) });
    expect(unknown.status).toBe(BAD_REQUEST);
  });
});
