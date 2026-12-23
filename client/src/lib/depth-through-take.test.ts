import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { summarizeDepthTrack } from "./depth-through-take";
import { trackingDiagnosticsSchema } from "@shared/schema";

const root = join(__dirname, "..", "..", "..");
function stripComments(src: string): string {
  return src
    .split("\n")
    .map((line) => (/^\s*(\/\/|\/\*|\*)/.test(line) ? "" : line))
    .join("\n");
}

describe("depth through the whole take", () => {
  const track = {
    depthFrames: 600,
    samples: 4,
    mapWidth: 320,
    mapHeight: 180,
    portrait: true,
    note: "ok",
    tanHalfAcross: 0.5,
    tanHalfDown: 0.9,
    t: [0, 0.033, 0.066, 0.1],
    ageS: [0.004, 0.006, 0.005, 0.02],
    leftWrist: [2.5, 2.6, -1, 2.7],
    object: [2.4, 2.4, 2.4, 2.4],
  };

  it("summarises each point from its valid readings only", () => {
    const record = summarizeDepthTrack(track)!;
    expect(record.points.leftWrist?.seen).toBe(3);
    expect(record.points.leftWrist?.medianM).toBeCloseTo(2.6, 5);
    expect(record.points.object?.widthOfViewM).toBeCloseTo(2.4, 5);
    expect(record.points.rightWrist).toBeUndefined();
    expect(record.series?.leftWrist).toEqual([2500, 2600, 0, 2700]);
    expect(record.note).toBeUndefined();
  });

  it("answers null when the phone sent nothing, and never throws on a thin record", () => {
    expect(summarizeDepthTrack(undefined)).toBeNull();
    expect(summarizeDepthTrack({ depthFrames: 0, samples: 0, note: "no depth frames" })?.points).toEqual({});
  });

  it("keeps at most 300 readings a point", () => {
    const n = 2000;
    const long = { ...track, t: Array.from({ length: n }, (_, i) => i / 30), leftWrist: Array.from({ length: n }, () => 2.5), object: undefined, ageS: [] };
    const record = summarizeDepthTrack(long)!;
    expect(record.series!.leftWrist!.length).toBeLessThanOrEqual(300);
    expect(record.t!.length).toBe(record.series!.leftWrist!.length);
  });

  it("survives the save: the schema declares the record", () => {
    const record = summarizeDepthTrack(track)!;
    // The field's own schema, reached through the recording object's shape.
    type Shaped = { shape: Record<string, unknown>; unwrap?: () => Shaped; parse: (v: unknown) => unknown };
    let recording = (trackingDiagnosticsSchema as unknown as Shaped).shape.recording as Shaped;
    while (!recording.shape && recording.unwrap) recording = recording.unwrap();
    const field = recording.shape.depthThroughTake as Shaped;
    expect(field).toBeDefined();
    expect(field.parse(record)).toEqual(record);
  });

  it("votes in nothing: no scale, rep or tracker file reads it", () => {
    const allowed = new Set(["depth-switch.ts", "depth-through-take.ts", "depth-through-take.test.ts", "native-av-preview.ts", "use-av-body-tracking.ts", "tracking-diagnostics.ts"]);
    const { readdirSync } = require("node:fs") as typeof import("node:fs");
    const dir = join(root, "client", "src", "lib");
    const readers = readdirSync(dir)
      .filter((f) => /\.tsx?$/.test(f) && !allowed.has(f))
      .filter((f) => /depthThroughTake|depthTrack|summarizeDepthTrack/.test(stripComments(readFileSync(join(dir, f), "utf8"))));
    expect(readers).toEqual([]);
    const dialogs = join(root, "client", "src", "components");
    const dialogReaders = readdirSync(dialogs)
      .filter((f) => /tracker-dialog\.tsx$/.test(f))
      .filter((f) => /depthThroughTake|depthTrack/.test(stripComments(readFileSync(join(dialogs, f), "utf8"))));
    expect(dialogReaders).toEqual([]);
  });

  it("the phone side asks only on 1x, restores the depth format after the floor scan, and never blocks a take", () => {
    const swift = stripComments(readFileSync(join(root, "ios", "App", "App", "AvBodyTrackingPlugin.swift"), "utf8"));
    expect(swift).toMatch(/call\.getBool\("depthEveryFrame"\) == true, lensPreference == "wide"/);
    expect(swift.match(/self\.restoreDepthFormatIfNeeded\(on: device\)/g)?.length).toBe(2);
    expect(swift).toMatch(/depthThroughTake\?\.beginTake\(\)/);
    expect(swift).toMatch(/result\["depthTrack"\] = depthTrack/);
    const setup = swift.slice(swift.indexOf("private func enableDepthThroughTake"), swift.indexOf("private func restoreDepthFormatIfNeeded"));
    expect(setup).not.toMatch(/call\.reject/);
  });
});
