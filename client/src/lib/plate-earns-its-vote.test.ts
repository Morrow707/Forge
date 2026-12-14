import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { SHARED_CAMERA_TUNABLES, cameraTunablesFor } from "@shared/camera-tunables-by-lift";
import { ACCURACY_LEDGER } from "@shared/accuracy-ledger";
import { MAX_EQUIPMENT_OFFSET_SPREAD_GRIPS, MIN_EQUIPMENT_AGREEMENT_FRAMES } from "./equipment-bar-point";
import { errorPctFor } from "./ledger-replay";
import { PLATE_BOX_RATIO_HIGH, PLATE_BOX_RATIO_LOW, joinEarnedPlate, measurePlateRiding } from "./plate-earns-its-vote";

/** An earned plate is not outvoted (round thirty-nine, 2026-12-14). */
const GRIP = 100;
const STEADY = 3;
const WANDER = 60;
const FRAMES = MIN_EQUIPMENT_AGREEMENT_FRAMES + 5;
const PLATE = { source: "plate", scale: 6, uncertaintyFraction: 0.08 };
const GROUP = [
  { source: "lidar", scale: 4.5, uncertaintyFraction: 0.1 },
  { source: "body_3d", scale: 4.4, uncertaintyFraction: 0.1 },
];
const GROUP_SCALE = 4.45;
const BELIEVABLE_PLATE_FREE = 5;
const TOO_SMALL_PLATE_FREE = 2.5;
const RDL_SET_2 = "2026-12-14-romanian-deadlift-set-2";
const RDL_SET_2_LIVE = -10.69;
const LINE_COMMENT = "//";
const BLOCK_LINE_STARTS = ["/*", "*"];

const samples = (wander: number) =>
  Array.from({ length: FRAMES }, (_, i) => ({ handsY: 50 + (i % 2 ? wander : 0), plateY: 40 }));

function codeOf(file: string): string {
  return readFileSync(path.resolve(process.cwd(), file), "utf8")
    .split("\n")
    .filter((line) => {
      const t = line.trim();
      return !t.startsWith(LINE_COMMENT) && !BLOCK_LINE_STARTS.some((s) => t.startsWith(s));
    })
    .join("\n");
}

describe("did the plate ride with the hands", () => {
  it("a steady offset rides; a wandering one does not", () => {
    expect(measurePlateRiding(samples(STEADY), GRIP).rode).toBe(true);
    const wandering = measurePlateRiding(samples(WANDER), GRIP);
    expect(wandering.rode).toBe(false);
    expect(wandering.spreadGrips).toBeGreaterThan(MAX_EQUIPMENT_OFFSET_SPREAD_GRIPS);
  });

  it("too few frames with both the plate and the hands is not riding", () => {
    expect(measurePlateRiding(samples(STEADY).slice(0, MIN_EQUIPMENT_AGREEMENT_FRAMES - 1), GRIP).rode).toBe(false);
  });
});

describe("an earned plate joins the group and is never the only voter", () => {
  const ask = (rode: boolean, plateFree: number, agreed: string[] = ["lidar", "body_3d"]) =>
    joinEarnedPlate({ voters: [PLATE, ...GROUP], agreedSources: agreed, scale: GROUP_SCALE, plateFreeScale: plateFree, rodeWithHands: rode });

  it("rode and believable: it joins, and the scale lands between the group and the plate", () => {
    const v = ask(true, BELIEVABLE_PLATE_FREE);
    expect(v.joined).toBe(true);
    expect(v.scaleAfter).toBeGreaterThan(GROUP_SCALE);
    expect(v.scaleAfter).toBeLessThan(PLATE.scale);
  });

  it("did not ride: the scale is the group's", () => {
    expect(ask(false, BELIEVABLE_PLATE_FREE).scaleAfter).toBe(GROUP_SCALE);
  });

  it("a box the other rulers cannot believe: the scale is the group's", () => {
    expect(TOO_SMALL_PLATE_FREE / PLATE.scale).toBeLessThan(PLATE_BOX_RATIO_LOW);
    expect(ask(true, TOO_SMALL_PLATE_FREE).scaleAfter).toBe(GROUP_SCALE);
    expect(PLATE_BOX_RATIO_HIGH).toBeGreaterThan(1);
  });

  it("a plate already in the group is not counted twice", () => {
    expect(ask(true, BELIEVABLE_PLATE_FREE, ["plate", "lidar", "body_3d"]).joined).toBe(false);
  });
});

describe("it acts on the lift that earned it and is recorded everywhere", () => {
  it("on for the RDL only", () => {
    expect(SHARED_CAMERA_TUNABLES.earnedPlateJoins).toBe(0);
    expect(cameraTunablesFor("Romanian Deadlift", "deadlift").values.earnedPlateJoins).toBe(1);
    ["Bench Press", "Back Squat", "Conventional Deadlift"].forEach((lift) => expect(cameraTunablesFor(lift).values.earnedPlateJoins, lift).toBe(0));
  });

  it("the bar tracker measures the riding before the scale and uses the join only where the switch is on", () => {
    const dialog = codeOf("client/src/components/av-bar-tracker-dialog.tsx");
    expect(dialog).toContain("const plateRidingBeforeScale = measurePlateRiding(");
    expect(dialog).toContain("const scaleAtBody = (plateJoinsHere ? plateVote.scaleAfter : null) ?? scaleVerdict.scale ?? assumedScale;");
    expect(dialog.indexOf("const plateRidingBeforeScale")).toBeLessThan(dialog.indexOf("const scaleAtBody"));
  });

  it("the ledger replays it: the 12-14 RDL set 2 reads its recorded live error", () => {
    const row = ACCURACY_LEDGER.find((r) => r.id === RDL_SET_2);
    expect(row?.plateRodeWithHands).toBe(true);
    expect(row?.liveErrorPct).toBe(RDL_SET_2_LIVE);
    expect(errorPctFor(row!)).toBeCloseTo(RDL_SET_2_LIVE, 1);
  });
});
