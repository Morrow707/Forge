/**
 * A WORKOUT ASKED FOR IN A SENTENCE (2026-12-31): what Hardy and the AI coach read, with no AI.
 *
 * The two refusals matter most: a sentence that mentions pain or an injury is never turned into a
 * workout here (the assistant's own rules answer it), and a request for weeks of training is not
 * a single session.
 */
import { describe, expect, it } from "vitest";
import { DEFAULT_PICKER_CHOICES as BASE, PICKER_MINUTES, type PickerChoices } from "./workout-picker";
import { workoutAskFrom, workoutFollowUpFrom } from "./workout-picker-request";

const built = (text: string): PickerChoices => {
  const ask = workoutAskFrom(text, BASE);
  if (ask?.kind !== "build") throw new Error(`not read as a workout: ${text}`);
  return ask.choices;
};
const [SHORTEST, HALF_HOUR, USUAL] = PICKER_MINUTES;
const SHOWN: PickerChoices = { ...BASE, area: "legs", minutes: USUAL };

describe("a workout asked for in a sentence", () => {
  it("reads the time, the equipment and the body area", () => {
    expect(built("I have 20 minutes and dumbbells")).toMatchObject({ minutes: SHORTEST, equip: ["dumbbell", "bodyweight"] });
    expect(built("build me a leg workout")).toMatchObject({ area: "legs", minutes: BASE.minutes });
    expect(built("quick arm workout at home with no equipment")).toMatchObject({ area: "arms", minutes: SHORTEST, equip: ["bodyweight"] });
    expect(built("need a beginner full body workout for strength with kettlebells")).toMatchObject({ area: "full", level: 1, goal: "strength", equip: ["kettlebell", "bodyweight"] });
    expect(built("chest day")).toMatchObject({ area: "chest" });
  });

  it("takes out what the sentence says to leave out", () => {
    const c = built("give me a 45 minute upper body session, no barbell, nothing overhead");
    expect(c.area).toBe("upper");
    expect(c.equip).not.toContain("barbell");
    expect(c.skip).toEqual(["overhead"]);
    expect(built("back workout, nothing on my knees").skip).toEqual(["knees"]);
    expect(built("back workout, nothing on my knees").area).toBe("back");
  });

  it("does not build a workout from a sentence about pain, a program of weeks, or anything else", () => {
    expect(workoutAskFrom("my knee hurts, give me a leg workout", BASE)).toBeNull();
    expect(workoutAskFrom("build me a workout, I had shoulder surgery", BASE)).toBeNull();
    expect(workoutAskFrom("make me a 12 week program", BASE)).toBeNull();
    expect(workoutAskFrom("how much protein should I eat", BASE)).toBeNull();
    expect(workoutAskFrom("take me to nutrition", BASE)).toBeNull();
  });

  it("knows a question about today from a request to build", () => {
    expect(workoutAskFrom("what should I do today?", BASE)).toEqual({ kind: "today" });
  });

  it("changes the workout just shown, one thing at a time", () => {
    expect(workoutFollowUpFrom("make it shorter", SHOWN)?.minutes).toBe(HALF_HOUR);
    expect(workoutFollowUpFrom("no barbell today", SHOWN)?.equip).not.toContain("barbell");
    expect(workoutFollowUpFrom("swap the lunges", SHOWN)?.avoid).toEqual(["lunge"]);
    expect(workoutFollowUpFrom("another one", SHOWN)?.seed).toBe(SHOWN.seed + 1);
    expect(workoutFollowUpFrom("harder", SHOWN)?.level).toBe(SHOWN.level + 1);
    expect(workoutFollowUpFrom("make it 30 minutes and skip burpees", SHOWN)).toMatchObject({ minutes: HALF_HOUR, avoid: ["burpee"] });
    expect(workoutFollowUpFrom("can I do it at home with just dumbbells and a bench?", SHOWN)?.equip).toEqual(["dumbbell", "bench", "bodyweight"]);
  });

  it("leaves thanks, and a follow-up that mentions pain, to the assistant", () => {
    expect(workoutFollowUpFrom("thanks!", SHOWN)).toBeNull();
    expect(workoutFollowUpFrom("my back hurts can you change it", SHOWN)).toBeNull();
  });
});
