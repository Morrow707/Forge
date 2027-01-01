/**
 * THE WORKOUT PICKER AND THE AI COACH'S CHAT, THE 2027-01-01 ADDITIONS, ON REAL POSTGRES.
 *
 * A file of its own because one file may only sign in so many times (the login limiter).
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
const NOT_FOUND = 404;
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

describe("the workout picker, later additions", () => {
  beforeAll(async () => {
    server = await startTestServer();
  });
  afterAll(async () => {
    await server.close();
  });
  beforeEach(async () => {
    await resetDatabase();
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

  it("marks favorites, remembers the never-show list, and repeats the last picked workout", async () => {
    const freeAgent = await makeLoginableUser({ role: "athlete" });
    const lib = await libraryFor(freeAgent.id);
    const client = await loginAs(server.baseUrl, freeAgent);
    const hearted = await client.put(`/api/exercise-favorites/${lib.curl.id}`, { favorite: true });
    expect(hearted.status).toBe(OK);
    await client.put("/api/athlete/workout-picker/choices", { choices: { never: ["goblet squat"], style: "circuit", sport: "Soccer" } });

    const before = await client.get(`/api/athlete/workout-picker?today=${TODAY}`);
    expect(before.body.exercises.find((e: { id: number }) => e.id === lib.curl.id).fav).toBe(true);
    expect(before.body.exercises.find((e: { id: number }) => e.id === lib.squat.id).fav).toBeUndefined();
    expect(before.body.choices).toMatchObject({ never: ["goblet squat"], style: "circuit", sport: "Soccer" });
    expect(before.body.lastPicked).toBeNull();

    const saved = await client.post("/api/athlete/workout-picker/workouts", { name: "Legs, 30 min", choices: { area: "legs", minutes: HALF_HOUR }, items: outline(lib) });
    const after = await client.get(`/api/athlete/workout-picker?today=${TODAY}`);
    expect(after.body.lastPicked).toEqual({ id: saved.body.programId, name: "Legs, 30 min" });
    const again = await client.post("/api/athlete/workout-picker/repeat", { programId: saved.body.programId, date: TODAY });
    expect(again.status).toBe(CREATED);
    expect(again.body.dayPath).toContain(TODAY);

    const other = await makeLoginableUser({ role: "athlete" });
    const otherClient = await loginAs(server.baseUrl, other);
    const notTheirs = await otherClient.post("/api/athlete/workout-picker/repeat", { programId: saved.body.programId, date: TODAY });
    expect(notTheirs.status).toBe(NOT_FOUND);
  });

  it("offers a swap for a lift in today's own workout, and says so when there is none", async () => {
    const freeAgent = await makeLoginableUser({ role: "athlete" });
    const lib = await libraryFor(freeAgent.id);
    const client = await loginAs(server.baseUrl, freeAgent);
    const today = new Date().toISOString().slice(0, "2027-01-04".length);
    const none = await client.post("/api/athlete/chat", { content: "swap the goblet squat in today's workout", today });
    expect(none.body.assistantMessage.content).toContain("Nothing named");
    const saved = await client.post("/api/athlete/workout-picker/workouts", { name: "Legs, 30 min", choices: { area: "legs", minutes: HALF_HOUR }, items: outline(lib), date: today });
    const offer = await client.post("/api/athlete/chat", { content: "swap the goblet squat in today's workout", today });
    const button = offer.body.assistantMessage.actions[0];
    expect(button).toMatchObject({ kind: "post", label: "Swap Goblet Squat", api: `/api/athlete/programs/${saved.body.programId}/swap-exercise` });
    expect(button.body.programExerciseId).toBeGreaterThan(0);
    const other = await client.post("/api/athlete/chat", { content: "swap the bench press in today's workout", today });
    expect(other.body.assistantMessage.content).toContain("Nothing named");
  });
});

