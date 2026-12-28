import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { orderProgramsForLibrary } from "./library-program-order";

const p = (id: number, name: string) => ({ id, name });
const names = (list: { name: string }[]) => list.map((x) => x.name);

describe("the order of the program library", () => {
  const list = [p(1, "Strength"), p(2, "ankle Return"), p(3, "Taylor's Workout"), p(4, "Basketball 10"), p(5, "Basketball 2")];

  it("puts a single favorite first and the rest A to Z", () => {
    expect(names(orderProgramsForLibrary(list, new Set([3]), false))).toEqual([
      "Taylor's Workout",
      "ankle Return",
      "Basketball 2",
      "Basketball 10",
      "Strength",
    ]);
  });

  it("orders several favorites A to Z among themselves, and is A to Z with none", () => {
    expect(names(orderProgramsForLibrary(list, new Set([1, 3, 4]), false))).toEqual([
      "Basketball 10",
      "Strength",
      "Taylor's Workout",
      "ankle Return",
      "Basketball 2",
    ]);
    expect(names(orderProgramsForLibrary(list, new Set(), false))).toEqual([
      "ankle Return",
      "Basketball 2",
      "Basketball 10",
      "Strength",
      "Taylor's Workout",
    ]);
  });

  it("keeps the search's own order inside each group while searching", () => {
    expect(names(orderProgramsForLibrary(list, new Set([4, 1]), true))).toEqual([
      "Strength",
      "Basketball 10",
      "ankle Return",
      "Taylor's Workout",
      "Basketball 2",
    ]);
  });

  it("does not change the list it was given", () => {
    const before = names(list);
    orderProgramsForLibrary(list, new Set([3]), false);
    expect(names(list)).toEqual(before);
  });

  it("is what the program list draws", () => {
    const page = readFileSync("client/src/pages/program-list.tsx", "utf8");
    expect(page).toContain("orderProgramsForLibrary(");
  });
});
