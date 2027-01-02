/**
 * WHAT THE AI COACH'S CHAT ANSWERS WITH NO AI (2027-01-01): the sentence reader and the arithmetic.
 * A sentence about pain is never read here; it goes to the assistant's own rules.
 */
import { describe, expect, it } from "vitest";
import { coachAskFrom, percentSentence, platesSentence, programsNamedIn } from "./coach-chat-actions";

const BENCH = 225;
const EIGHTY = 80;
const LIGHT = 30;

describe("what the AI coach's chat answers with no AI", () => {
  it("reads what is on today and a request to move it", () => {
    expect(coachAskFrom("what should I do today?")).toEqual({ kind: "today" });
    expect(coachAskFrom("can you move today's workout to tomorrow")).toEqual({ kind: "moveToday" });
    expect(coachAskFrom("I can't train today")).toEqual({ kind: "moveToday" });
    expect(coachAskFrom("skip today")).toEqual({ kind: "moveToday" });
  });

  it("reads a missed week, and not a missed day or a question about the week", () => {
    expect(coachAskFrom("I missed a week")).toEqual({ kind: "missedWeek" });
    expect(coachAskFrom("I'm a week behind")).toEqual({ kind: "missedWeek" });
    expect(coachAskFrom("push my program back a week")).toEqual({ kind: "missedWeek" });
    expect(coachAskFrom("I didn't train last week")).toEqual({ kind: "missedWeek" });
    expect(coachAskFrom("how was my week?")).toEqual({ kind: "week" });
    expect(coachAskFrom("I missed my workout today")).not.toEqual({ kind: "missedWeek" });
    // A missed week with an injury in it goes to the assistant's own rules.
    expect(coachAskFrom("I missed a week because I hurt my back")).toBeNull();
  });

  it("reads a swap in today's workout and a request for the week in review", () => {
    expect(coachAskFrom("swap the lunges in today's workout")).toEqual({ kind: "swapToday", word: "lunge" });
    expect(coachAskFrom("replace goblet squat for today")).toEqual({ kind: "swapToday", word: "goblet squat" });
    expect(coachAskFrom("swap the lunges")).toBeNull();
    expect(coachAskFrom("how was my week?")).toEqual({ kind: "week" });
    expect(coachAskFrom("give me a weekly review")).toEqual({ kind: "week" });
  });

  it("reads a percent of a weight and the plates for a weight, in pounds or kilos", () => {
    expect(coachAskFrom("what's 80% of 225")).toEqual({ kind: "percent", percent: EIGHTY, of: BENCH, unit: "lbs" });
    expect(coachAskFrom("what is 80 percent of 100 kg")).toMatchObject({ kind: "percent", unit: "kg" });
    expect(coachAskFrom("what plates for 225?")).toEqual({ kind: "plates", weight: BENCH, unit: "lbs" });
    expect(coachAskFrom("how do I load 225")).toMatchObject({ kind: "plates", weight: BENCH });
  });

  it("does the arithmetic and names the plates a side", () => {
    expect(platesSentence(BENCH, "lbs")).toBe("Load 45, 45 a side on the 45 lb bar.");
    expect(percentSentence({ kind: "percent", percent: EIGHTY, of: BENCH, unit: "lbs" })).toContain("80% of 225 lbs is 180 lbs.");
    expect(percentSentence({ kind: "percent", percent: EIGHTY, of: BENCH, unit: "lbs" })).toContain("45, 10, 10, 2.5 a side");
    expect(platesSentence(LIGHT, "lbs")).toContain("under the 45 lb bar");
  });

  it("reads how to do an exercise, and leaves a workout request to the picker", () => {
    expect(coachAskFrom("how do I do a goblet squat?")).toEqual({ kind: "howTo", name: "goblet squat" });
    expect(coachAskFrom("show me how to do the Romanian deadlift")).toEqual({ kind: "howTo", name: "Romanian deadlift" });
    expect(coachAskFrom("build me a 20 minute leg workout")).toBeNull();
  });

  it("never reads a sentence about pain, or ordinary talk", () => {
    expect(coachAskFrom("my knee hurts, move today's workout to tomorrow")).toBeNull();
    expect(coachAskFrom("how do I do a squat with a sprained ankle")).toBeNull();
    expect(coachAskFrom("thanks, that helps")).toBeNull();
    expect(coachAskFrom("how much protein should I eat")).toBeNull();
  });

  it("finds the posted programs a reply names, the longer name first", () => {
    const posted = [{ id: 1, name: "Build Muscle (Beginner)" }, { id: 2, name: "Get Stronger (Beginner)" }, { id: 3, name: "Deload Week" }];
    expect(programsNamedIn("Try Build Muscle (Beginner), it is in Programs.", posted).map((p) => p.id)).toEqual([1]);
    expect(programsNamedIn("Just keep training.", posted)).toEqual([]);
    expect(programsNamedIn("Build strength first.", [{ id: 4, name: "Strength" }])).toEqual([]);
    expect(programsNamedIn("The Strength program fits.", [{ id: 4, name: "Strength" }])).toHaveLength(1);
  });
});
