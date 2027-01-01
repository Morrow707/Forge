/**
 * A WORKOUT ASKED FOR IN A SENTENCE (2026-12-31): what Hardy and the AI coach read, with no AI.
 *
 * A sentence that mentions pain or an injury still builds the workout (Scott, 2027-01-01: warn, do
 * not block), and mentionsPainOrInjury is what puts the warning on the answer. A request for weeks
 * of training is not a single session.
 */
import { describe, expect, it } from "vitest";
import { DEFAULT_PICKER_CHOICES as BASE, PICKER_MINUTES, type PickerChoices } from "./workout-picker";
import { INJURY_NOTICE, mentionsPainOrInjury, workoutAskFrom, workoutFollowUpFrom } from "./workout-picker-request";

const built = (text: string): PickerChoices => {
  const ask = workoutAskFrom(text, BASE);
  if (ask?.kind !== "build") throw new Error(`not read as a workout: ${text}`);
  return ask.choices;
};
const [, SHORTEST, HALF_HOUR, USUAL] = PICKER_MINUTES;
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

  it("builds the workout when the sentence mentions pain or an injury, and says so for the warning", () => {
    const knee = "my knee hurts, give me a leg workout";
    expect(mentionsPainOrInjury(knee)).toBe(true);
    expect(built(knee).area).toBe("legs");
    expect(built(knee).skip).toEqual(["knees"]);
    expect(workoutAskFrom("build me a workout, I had shoulder surgery", BASE)?.kind).toBe("build");
    expect(mentionsPainOrInjury("build me a workout, I had shoulder surgery")).toBe(true);
    expect(mentionsPainOrInjury("I'm sore, give me a light leg day")).toBe(false);
    expect(mentionsPainOrInjury("give me a 20 minute leg workout")).toBe(false);
    expect(INJURY_NOTICE).toMatch(/checked/);
    expect(INJURY_NOTICE).toMatch(/own risk/);
  });

  it("trains the part asked for, not the part that hurts", () => {
    expect(built("my shoulder hurts, give me a leg workout").area).toBe("legs");
    expect(built("build me a workout, my chest hurts").area).toBe(BASE.area);
    expect(built("give me a lower back workout").area).toBe("back");
  });

  it("never reads chest pain, fainting, a head injury or numbness into a workout", () => {
    expect(workoutAskFrom("I get chest pain when I run, build me a workout", BASE)).toBeNull();
    expect(workoutAskFrom("I fainted yesterday, give me a quick workout", BASE)).toBeNull();
    expect(workoutAskFrom("I hit my head, make me a leg workout", BASE)).toBeNull();
    expect(workoutFollowUpFrom("I got chest pain and felt dizzy, can I lift tomorrow?", SHOWN)).toBeNull();
  });

  it("leaves a question about pain to the assistant when a workout is already shown", () => {
    expect(workoutFollowUpFrom("My lower back has been hurting after deadlifts. What should I do?", SHOWN)).toBeNull();
  });

  it("does not build a workout from a program of weeks, or anything else", () => {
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

  it("leaves thanks to the assistant, and still changes the workout when the follow-up mentions pain", () => {
    expect(workoutFollowUpFrom("thanks!", SHOWN)).toBeNull();
    expect(workoutFollowUpFrom("my back hurts, no deadlifts", SHOWN)).not.toBeNull();
    expect(mentionsPainOrInjury("my back hurts, no deadlifts")).toBe(true);
  });
});
