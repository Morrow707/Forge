/**
 * THE WORKOUT PICKER'S LATER ADDITIONS (2027-01-01), on a copy of the library: sessions with no
 * lifts, session style, a lift to build around, favorites, a never-show list, and the hint for
 * the body area trained longest ago.
 */
import { describe, expect, it } from "vitest";
import FIXTURE from "./workout-picker-library.fixture.json";
import { DEFAULT_PICKER_CHOICES as BASE, PICKER_CATEGORIES, buildWorkout, choicesFrom, choicesToQuery, estimateMinutes, prepareLibrary, type PickerChoices, type PickerExercise } from "./workout-picker";
import { stalestArea } from "./workout-picker-balance";

const ROWS = FIXTURE as unknown as [string, number, string, string, string | null, number, number][];
const RAW = ROWS.map(([name, cat, m, eq, mv, uni, core], at): PickerExercise => ({ id: at + 1, name, cat: PICKER_CATEGORIES[cat], m, eq, mv, uni: uni === 1, core: core === 1, video: null }));
const LIB = prepareLibrary(RAW);
const choose = (patch: Partial<PickerChoices>): PickerChoices => ({ ...BASE, ...patch });
const TEN = 10;
const HALF_HOUR = 30;
const SEEDS = [1, 2, 3, 4, 5, 6];
const TODAY = "2027-01-10";

describe("the workout picker's later additions", () => {
  it("builds a mobility session of drills only and a conditioning session with no lifts", () => {
    const mobility = buildWorkout(LIB, choose({ area: "mobility", minutes: HALF_HOUR }));
    expect(mobility.items.length).toBeGreaterThan(0);
    expect(mobility.items.every((it) => it.role === "warm")).toBe(true);
    const conditioning = buildWorkout(LIB, choose({ area: "conditioning", minutes: HALF_HOUR }));
    expect(conditioning.items.some((it) => it.role === "fin")).toBe(true);
    expect(conditioning.items.some((it) => it.role === "main" || it.role === "acc")).toBe(false);
  });

  it("builds only a warm-up, or only finishers, when asked for that part", () => {
    const warm = buildWorkout(LIB, choose({ area: "legs", part: "warm" }));
    expect(warm.items.length).toBeGreaterThan(1);
    expect(warm.items.every((it) => it.role === "warm")).toBe(true);
    const fin = buildWorkout(LIB, choose({ area: "legs", part: "fin" }));
    expect(fin.items.length).toBeGreaterThan(0);
    expect(fin.items.every((it) => it.role === "fin")).toBe(true);
  });

  it("builds a ten-minute session near ten minutes", () => {
    const quick = buildWorkout(LIB, choose({ minutes: TEN }));
    expect(quick.items.some((it) => it.role === "main")).toBe(true);
    expect(estimateMinutes(quick.items)).toBeLessThanOrEqual(TEN + TEN / 2);
  });

  it("pairs the accessory lifts in supersets and shortens the rest in a circuit", () => {
    const plain = buildWorkout(LIB, choose({ area: "upper" }));
    const paired = buildWorkout(LIB, choose({ area: "upper", style: "supersets" }));
    const circuit = buildWorkout(LIB, choose({ area: "upper", style: "circuit" }));
    expect(paired.items.map((it) => it.e.name)).toEqual(plain.items.map((it) => it.e.name));
    expect(paired.items.filter((it) => it.notes.some((n) => n.includes("Superset"))).every((it) => it.rest === 0)).toBe(true);
    expect(paired.items.some((it) => it.notes.some((n) => n.includes("Superset")))).toBe(true);
    expect(estimateMinutes(circuit.items)).toBeLessThan(estimateMinutes(plain.items));
    expect(circuit.items.filter((it) => it.role === "main").map((it) => it.rest)).toEqual(plain.items.filter((it) => it.role === "main").map((it) => it.rest));
  });

  it("builds around the lift named, on every shuffle", () => {
    SEEDS.forEach((seed) => {
      const w = buildWorkout(LIB, choose({ area: "legs", level: 2, focus: "front squat", seed }));
      expect(w.items.filter((it) => it.role === "main")[0].e.name.toLowerCase()).toContain("front squat");
    });
  });

  it("never picks an exercise on the never-show list", () => {
    const first = buildWorkout(LIB, choose({ area: "legs" }));
    const never = first.items.filter((it) => it.role !== "warm").map((it) => it.e.base);
    const again = buildWorkout(LIB, choose({ area: "legs", never }));
    expect(again.items.some((it) => never.includes(it.e.base))).toBe(false);
    expect(again.items.length).toBeGreaterThan(0);
  });

  it("picks a favorite more often than the same lift unmarked", () => {
    const target = buildWorkout(LIB, choose({ area: "legs", seed: 2 })).items.find((it) => it.role === "acc")!.e;
    const withHeart = prepareLibrary(RAW.map((e) => (e.id === target.id ? { ...e, fav: true } : e)));
    const count = (lib: typeof LIB) => SEEDS.filter((seed) => buildWorkout(lib, choose({ area: "legs", seed })).items.some((it) => it.e.id === target.id)).length;
    expect(count(withHeart)).toBeGreaterThanOrEqual(count(LIB));
    expect(count(withHeart)).toBeGreaterThan(1);
  });

  it("keeps the new choices in an address and reads them back", () => {
    const c = choose({ style: "circuit", part: "warm", focus: "bench", sport: "Soccer" });
    expect(choicesFrom(new URLSearchParams(choicesToQuery(c)))).toMatchObject({ style: "circuit", part: "warm", focus: "bench", sport: "Soccer" });
    expect(choicesFrom({ never: ["back squat"] }).never).toEqual(["back squat"]);
    expect(choicesFrom(new URLSearchParams(choicesToQuery(BASE))).style).toBeUndefined();
  });

  it("names the body area trained longest ago, and says nothing with no log", () => {
    const squat = LIB.find((e) => e.name === "Back Squat")!;
    const bench = LIB.find((e) => e.name === "Bench Press")!;
    expect(stalestArea(LIB, {}, TODAY)).toBeNull();
    const last = { [String(squat.id)]: { date: "2027-01-01" }, [String(bench.id)]: { date: "2027-01-09" } };
    const stale = stalestArea(LIB, last, TODAY);
    expect(stale?.days === null || (stale?.days ?? 0) >= TEN - 1).toBe(true);
    expect(stale?.area).not.toBe("chest");
  });
});
