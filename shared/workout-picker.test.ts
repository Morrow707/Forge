/**
 * THE WORKOUT PICKER'S RULES, RUN ON THE REAL LIBRARY (2026-12-31).
 *
 * The picker builds a session out of the exercise library with no AI. These cases hold the
 * properties a person relies on: it only uses the equipment they have, it leaves out what they
 * asked to leave out, a beginner is not handed an advanced lift unmarked, the session lands near
 * the time chosen, a locked exercise survives a shuffle, and a link carries the same choices.
 *
 * The library is a copy of the names and tags of the 1,414 visible exercises
 * (workout-picker-library.fixture.json): rows of [name, category, muscle, equipment, movement,
 * one-sided, original library].
 */
import { describe, expect, it } from "vitest";
import ROWS from "./workout-picker-library.fixture.json";
import RULES from "./workout-picker-rules.json";
import {
  ALL_PICKER_EQUIPMENT,
  DEFAULT_PICKER_CHOICES,
  PICKER_AREAS,
  PICKER_CATEGORIES,
  PICKER_LEVELS,
  PICKER_MINUTES,
  addOptions,
  buildWorkout,
  choicesFrom,
  choicesToQuery,
  estimateMinutes,
  prepareLibrary,
  swapOptions,
  type PickerChoices,
  type PickerEquipId,
  type PickerExercise,
} from "./workout-picker";

type Row = [string, number, string, string, string | null, number, number];
const LIBRARY: PickerExercise[] = (ROWS as Row[]).map(([name, cat, m, eq, mv, uni, core], i) => ({ id: i + 1, name, cat: PICKER_CATEGORIES[cat], m, eq, mv, uni: uni === 1, core: core === 1, video: null }));
const lib = prepareLibrary(LIBRARY);
const choose = (patch: Partial<PickerChoices>): PickerChoices => ({ ...DEFAULT_PICKER_CHOICES, ...patch });
const names = (c: PickerChoices) => buildWorkout(lib, c).items.map((it) => it.e.name);
const HOME: PickerEquipId[] = ["dumbbell", "bodyweight", "bench"];
const SHORT_BY = RULES.time.shortBy;
const OVER_BY = RULES.time.over + 1;
const EVERY_COMBINATION = PICKER_AREAS.flatMap((a) => PICKER_MINUTES.flatMap((minutes) => PICKER_LEVELS.map((l) => choose({ area: a.id, minutes, level: l.id }))));

const NO_LIFT_AREAS = new Set<string>(["conditioning", "mobility"]);

describe("the workout picker's rules", () => {
  it("builds a session for every body area, length and level in a full gym, near the time chosen", () => {
    const problems = EVERY_COMBINATION.flatMap((c) => {
      const w = buildWorkout(lib, c);
      const about = estimateMinutes(w.items);
      const label = `${c.area} ${c.minutes} L${c.level}`;
      // A conditioning or mobility session has no lift by design.
      const hasMain = NO_LIFT_AREAS.has(c.area) || w.items.some((it) => it.role === "main" || it.role === "oly");
      const inTime = about >= c.minutes - SHORT_BY && about <= c.minutes + OVER_BY;
      return [hasMain ? "" : `${label}: no main lift`, inTime ? "" : `${label}: about ${about} minutes`, w.items.length > 0 ? "" : `${label}: empty`].filter((p) => p.length > 0);
    });
    expect(problems).toEqual([]);
  });

  it("never repeats an exercise in one session, and never picks work that needs a partner", () => {
    const problems = EVERY_COMBINATION.flatMap((c) => {
      const items = buildWorkout(lib, c).items;
      const bases = items.map((it) => it.e.base);
      const repeated = bases.length !== new Set(bases).size;
      const partner = items.some((it) => /partner/i.test(it.e.name));
      return repeated || partner ? [`${c.area} ${c.minutes} L${c.level}`] : [];
    });
    expect(problems).toEqual([]);
  });

  it("hands a beginner nothing above their level without saying so", () => {
    const unmarked = PICKER_AREAS.flatMap((a) =>
      buildWorkout(lib, choose({ area: a.id, level: 1 }))
        .items.filter((it) => it.e.level > 1 && !it.notes.some((n) => n.includes("One level up") || n.includes("Light bar")))
        .map((it) => `${a.id}: ${it.e.name}`),
    );
    expect(unmarked).toEqual([]);
  });

  it("uses only the equipment chosen, or says which weight stands in", () => {
    const wrong = PICKER_AREAS.flatMap((a) =>
      buildWorkout(lib, choose({ area: a.id, equip: HOME, level: 2 }))
        .items.filter((it) => it.e.needs.some((n) => !HOME.includes(n)) && !it.notes.some((n) => n.startsWith("Use a")))
        .map((it) => `${a.id}: ${it.e.name} needs ${it.e.needs.join("+")}`),
    );
    expect(wrong).toEqual([]);
  });

  it("leaves out squats, lunges and jumps when asked, and any exercise whose name was ruled out", () => {
    const legs = buildWorkout(lib, choose({ area: "legs", level: 2, skip: ["knees"] })).items;
    expect(legs.filter((it) => it.e.mv === "Squat" || it.e.mv === "Lunge" || it.e.cat === "plyometric")).toEqual([]);
    expect(names(choose({ area: "push", level: 2, avoid: ["bench"] })).filter((n) => /bench/i.test(n))).toEqual([]);
  });

  it("gives the same session for the same choices, and a different one after Shuffle", () => {
    const c = choose({ area: "upper", level: 2 });
    expect(names(c)).toEqual(names(c));
    expect(names({ ...c, seed: c.seed + 1 })).not.toEqual(names(c));
  });

  it("keeps a locked exercise through a shuffle and does not pick it twice", () => {
    const c = choose({ area: "legs", level: 2 });
    const first = buildWorkout(lib, c);
    const main = first.items.find((it) => it.role === "main")!;
    const again = buildWorkout(lib, { ...c, seed: c.seed + 1 }, {}, [{ ...main, locked: true }]);
    expect(again.items.filter((it) => it.e.id === main.e.id)).toHaveLength(1);
    expect(again.items.filter((it) => it.role === "main").length).toBe(first.items.filter((it) => it.role === "main").length);
  });

  it("makes a lighter day one set fewer with no finisher, and a strength day rest longer", () => {
    const c = choose({ area: "full", level: 2 });
    const usual = buildWorkout(lib, c);
    const lighter = buildWorkout(lib, { ...c, lighter: true });
    const mainSets = (items: typeof usual.items) => items.filter((it) => it.role === "main").map((it) => it.sets);
    expect(lighter.items.some((it) => it.role === "fin")).toBe(false);
    expect(Math.max(...mainSets(lighter.items))).toBeLessThan(Math.max(...mainSets(usual.items)));
    const rest = (goal: PickerChoices["goal"]) => buildWorkout(lib, { ...c, goal }).items.find((it) => it.role === "main")!.rest;
    expect(rest("strength")).toBeGreaterThan(rest("balanced"));
  });

  it("does not pick yesterday's lift again when another fits", () => {
    const c = choose({ area: "legs", level: 2 });
    const main = buildWorkout(lib, c).items.find((it) => it.role === "main")!;
    const next = buildWorkout(lib, c, { recentBases: new Set([main.e.base]) }).items.find((it) => it.role === "main")!;
    expect(next.e.base).not.toBe(main.e.base);
  });

  it("fills a long session on thin equipment with related work, and says so", () => {
    const w = buildWorkout(lib, choose({ area: "back", minutes: 60, equip: ["bodyweight"] }));
    expect(w.items.some((it) => it.notes.some((n) => n.includes("Added to fill the time")))).toBe(true);
    expect(w.notices.some((n) => n.text.includes("related work"))).toBe(true);
  });

  it("offers swaps for the same muscle and additions that are not already in the session", () => {
    const c = choose({ area: "upper", level: 2 });
    const w = buildWorkout(lib, c);
    const acc = w.items.find((it) => it.role === "acc")!;
    const swaps = swapOptions(lib, c, w, acc);
    expect(swaps.length).toBeGreaterThan(0);
    expect(swaps.every((x) => x.e.m === acc.e.m && x.e.id !== acc.e.id)).toBe(true);
    const inSession = new Set(w.items.map((it) => it.e.base));
    expect(addOptions(lib, c, w, "acc").some((x) => inSession.has(x.e.base))).toBe(false);
  });

  it("carries the choices through a link, and ignores values it does not know", () => {
    const c = choose({ area: "glutes", minutes: PICKER_MINUTES[1], equip: HOME, level: 2, goal: "muscle", skip: ["jumping"], avoid: ["lunge"], seed: 4, lighter: true });
    expect(choicesFrom(new URLSearchParams(choicesToQuery(c)))).toEqual(c);
    const junk = choicesFrom(new URLSearchParams("area=wings&minutes=7&equip=jetpack&level=9&goal=fame&seed=-2"));
    expect(junk).toEqual(DEFAULT_PICKER_CHOICES);
    expect(DEFAULT_PICKER_CHOICES.equip).toEqual(ALL_PICKER_EQUIPMENT);
  });
});
