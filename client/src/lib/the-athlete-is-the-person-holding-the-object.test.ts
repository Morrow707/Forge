import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

/** Round thirty set 3, 2026-11-30: a friend stood beside the lift and the trace hopped between two
 *  people (squat 2 of 5, RDL 0 of 8, box jump 7 for 5). Every reader of Vision's body pose took
 *  `results?.first`. Scott: "Has to be attached to the item ... That's where the AI overwatch
 *  comes in." There is no Swift test target, so this reads the source, comments stripped. */
const strip = (src: string) =>
  src
    .split("\n")
    .filter((line) => !/^\s*(\/\/|\/\*|\*)/.test(line))
    .map((line) => {
      const at = line.search(/\s\/\/ /);
      return at < 0 ? line : line.slice(0, at);
    })
    .join("\n");
const swift = strip(readFileSync(join(__dirname, "..", "..", "..", "ios", "App", "App", "AvBodyTrackingPlugin.swift"), "utf8"));

function body(of: string): string {
  const start = swift.indexOf(of);
  expect(start, of).toBeGreaterThan(-1);
  const open = swift.indexOf("{", swift.indexOf(")", start));
  let depth = 0;
  for (let i = open; i < swift.length; i += 1) {
    if (swift[i] === "{") depth += 1;
    if (swift[i] === "}") depth -= 1;
    if (depth === 0) return swift.slice(open, i + 1);
  }
  throw new Error(`unbalanced: ${of}`);
}

describe("which person the camera follows", () => {
  it("no reader takes whichever body Vision lists first", () => {
    // FORBIDDEN: the first body of the 2D pose request, in any spelling.
    expect(swift).not.toMatch(/poseRequest\.results\?\.first/);
    expect(swift).toMatch(/chosenBody = Self\.athlete\(/);
  });

  it("the object decides before anything else, from sightings no body has filtered", () => {
    const athlete = body("fileprivate static func athlete(");
    const object = athlete.indexOf("namedByObject, named != followed");
    const centre = athlete.indexOf("athleteHandoversByCentre += 1");
    const continuity = athlete.lastIndexOf("return bodies[followed].observation");
    expect(object).toBeGreaterThan(-1);
    expect(object).toBeLessThan(centre);
    expect(centre).toBeLessThan(continuity);
    expect(swift).toMatch(/objects: ctx\.coreMlDetectionEnabled \? coreMlImplementDetector\.objectsLastSeen \+ coreMlSecondaryDetector\.objectsLastSeen : \[\]/);
    // The list is filled from every candidate of the class, before the size and wrist gates.
    const fresh = body("private func freshDetection(");
    expect(fresh.indexOf("seenOfClass = allOfThisClass.map")).toBeGreaterThan(-1);
    expect(fresh.indexOf("seenOfClass = allOfThisClass.map")).toBeLessThan(fresh.indexOf("objectIsPlausible("));
  });

  it("exactly one person at the object names the athlete; two people at an object fall back to continuity", () => {
    const athlete = body("fileprivate static func athlete(");
    expect(athlete).toMatch(/let namedByObject: Int\? = holders\.count == 1 \? holders\[0\] : nil/);
  });

  it("the middle of the picture only decides on a take with no object at all", () => {
    const athlete = body("fileprivate static func athlete(");
    expect(athlete).toMatch(/if !state\.objectSeenThisTake,\s*\n\s*abs\(bodies\[followed\]\.centre\.x - 0\.5\)/);
  });

  it("a person is always followed: no path returns nothing while a body is in view", () => {
    const athlete = body("fileprivate static func athlete(");
    expect(athlete).not.toMatch(/return nil/);
  });

  it("the counts reach the export on both analysis paths and are declared in the schema", () => {
    expect(swift.split('result["bodiesInView"] = Self.bodiesInViewTelemetry(state)').length - 1).toBe(2);
    const schema = readFileSync(join(__dirname, "..", "..", "..", "shared", "schema.ts"), "utf8");
    for (const field of ["mostInOneFrame", "framesWithSeveral", "framesObjectNamedAthlete", "handoversByObject", "handoversByCentre"]) {
      expect(body("fileprivate static func bodiesInViewTelemetry(")).toContain(`"${field}"`);
      expect(schema).toContain(`${field}: z.number().optional()`);
    }
  });
});

describe("time off screen is not a stalled analysis", () => {
  it("the watchdog restarts its clock when it ran late or the app is not active", () => {
    expect(swift).toMatch(/if ranLateBy > 2\.0 \|\| !appActive \{\s*\n\s*progress\.touch\(\)\s*\n\s*scheduleStallCheck\(\)\s*\n\s*return/);
  });
  it("waiting for the app to come back keeps the clock fresh", () => {
    expect(swift).toMatch(/if active \{ break \}\s*\n\s*progress\.touch\(\)/);
  });
});
