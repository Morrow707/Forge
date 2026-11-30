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
    expect(swift).not.toMatch(/body3DRequest\.results\?\.first/);
    expect(swift).toMatch(/Self\.athleteBody3D\(among: body3DRequest\.results, state: state\)/);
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
    expect(body("fileprivate static func bodiesInViewTelemetry(")).toContain('"choices": state.athleteChoiceLog');
    expect(schema).toContain("choices: z.array(z.array(z.number()).max(8)).max(300).optional()");
    for (const field of ["mostInOneFrame", "framesWithSeveral", "framesObjectNamedAthlete", "handoversByObject", "handoversByCentre", "body3DOfAnotherPerson", "handsOfAnotherPerson"]) {
      expect(body("fileprivate static func bodiesInViewTelemetry(")).toContain(`"${field}"`);
      expect(schema).toContain(`${field}: z.number().optional()`);
    }
  });
});

describe("every camera system reads the same person", () => {
  it("a hand far from both of the athlete's wrists is somebody else's and is not emitted", () => {
    expect(swift).toMatch(/if nearest > Self\.handBelongsWithin \{\s*\n\s*state\.handsOfAnotherPerson \+= 1\s*\n\s*continue/);
    expect(swift).toMatch(/ctx\.handPoseRequest\.maximumHandCount = state\.mostBodiesInOneFrame > 1 \? 4 : 2/);
  });
  it("a 3D skeleton that lands on somebody else is not emitted", () => {
    const pick = body("fileprivate static func athleteBody3D(");
    expect(pick).toMatch(/if bestDistance > body3DBelongsWithin \{\s*\n\s*state\.body3DOfAnotherPerson \+= 1\s*\n\s*return nil/);
  });
  it("the object detector searches around the chosen person's wrists", () => {
    expect(swift).toMatch(/regionOfInterest: AvCoreMlImplementDetector\.regionOfInterest\(leftWrist: leftWristJoint, rightWrist: rightWristJoint\)/);
  });
  it("every choice with several people in view is recorded for overwatch to learn from", () => {
    const athlete = body("fileprivate static func athlete(");
    expect(athlete.split("logChoice(state, at: seconds").length - 1).toBe(4);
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

describe("everybody else in the picture rides along for the choice after the take", () => {
  it("a tracked frame with several people carries the others' joints, three people at most", () => {
    expect(swift).toMatch(/everybody\.count > 1 \{/);
    expect(swift).toContain('if otherBodies.count >= 3 { break }');
    expect(swift).toContain('if !otherBodies.isEmpty { eventData["otherBodies"] = otherBodies }');
  });
});
