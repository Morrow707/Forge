import { describe, it, expect } from "vitest";
import { bonesAcrossLifts, readBodyModel, type LimbEstimate, type StoredBodyModel } from "@shared/athlete-body-model";

/**
 * LEG DAY'S BONES, READ ON BENCH DAY (2026-11-30). The per-lift memory has nothing for a lift the
 * athlete has not filmed yet. Bones LiDAR measured on the athlete's other lifts are pooled and
 * read on this take: recorded, never voting. Bones taught by the older body-ruler teachers are
 * left out, and a lift never reads its own bones through this path.
 */
const TAKES = 5;
const TIGHT = 0.02;
const FEMUR_SQUAT_M = 0.46;
const FEMUR_RDL_M = 0.47;
const FEMUR_JUMP_M = 0.48;
const FOREARM_M = 0.27;
const CONSENSUS_FOREARM_M = 0.4;
const FOREARM_SPAN_UNITS = 90;
const SCALE_DIGITS = 6;

const bone = (metres: number, source: string): LimbEstimate => ({ metres, takes: TAKES, spreadFraction: TIGHT, sources: [source] });

const stored: StoredBodyModel = {
  byLift: {
    "Back Squat": { femur: bone(FEMUR_SQUAT_M, "lidar"), forearm: bone(FOREARM_M, "lidar") },
    "Romanian Deadlift": { femur: bone(FEMUR_RDL_M, "lidar") },
    "Box Jump": { femur: bone(FEMUR_JUMP_M, "lidar") },
    "Pendlay Row": { forearm: bone(CONSENSUS_FOREARM_M, "consensus") },
    "Bench Press": { forearm: bone(CONSENSUS_FOREARM_M, "lidar") },
  },
};

describe("the athlete's LiDAR-measured bones carry to a different lift", () => {
  it("gives a bench the forearm a squat measured, and a scale from it", () => {
    const { model, fromLifts } = bonesAcrossLifts(stored, "Bench Press");
    expect(model.forearm?.metres).toBe(FOREARM_M);
    expect(fromLifts).toEqual(["Back Squat", "Box Jump", "Romanian Deadlift"]);
    const reading = readBodyModel(model, { forearm: FOREARM_SPAN_UNITS });
    expect(reading?.scale).toBeCloseTo(FOREARM_M / FOREARM_SPAN_UNITS, SCALE_DIGITS);
  });

  it("takes the middle of what several lifts measured for one bone", () => {
    expect(bonesAcrossLifts(stored, "Bench Press").model.femur?.metres).toBe(FEMUR_RDL_M);
  });

  it("leaves out a bone no LiDAR take taught", () => {
    const onlyConsensus: StoredBodyModel = { byLift: { "Pendlay Row": { forearm: bone(CONSENSUS_FOREARM_M, "consensus") } } };
    expect(bonesAcrossLifts(onlyConsensus, "Bench Press").model).toEqual({});
  });

  it("never reads the lift's own bones back to it", () => {
    expect(bonesAcrossLifts(stored, "Back Squat").model.forearm?.metres).toBe(CONSENSUS_FOREARM_M);
    expect(bonesAcrossLifts(stored, "Back Squat").fromLifts).not.toContain("Back Squat");
  });

  it("has nothing to say for an athlete with no memory", () => {
    expect(bonesAcrossLifts(null, "Bench Press")).toEqual({ model: {}, fromLifts: [] });
    expect(readBodyModel(bonesAcrossLifts(null, "Bench Press").model, { forearm: FOREARM_SPAN_UNITS })).toBeNull();
  });
});
