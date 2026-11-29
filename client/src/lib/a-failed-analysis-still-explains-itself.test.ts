/**
 * A TAKE WHOSE ANALYSIS NEVER FINISHED STILL REACHES THE TRACKING REPORT (Rule #1).
 *
 * Until 2026-11-29 the salvage path handed up the bare empty metrics. Every column the report
 * tests for membership was then null, zero or an empty list, so the set was saved and invisible.
 * The rule is stated as what is FORBIDDEN: no tracker dialog may hand up a bare EMPTY_* constant.
 */
import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { createSkillSessionLogSchema, setLogInputSchema, trackingDiagnosticsSchema } from "@shared/schema";
import { analysisFailedDiagnostics, emptyTakeDiagnostics, samplingOnlyDiagnostics } from "./tracking-diagnostics";

const DIR = join(__dirname, "..", "components");

/** Line-aware strip: a block comment counts only when its opener starts the line, and an
 *  end-of-line comment is cut only where the slashes start the line's own text. */
function stripComments(src: string): string {
  const out: string[] = [];
  let inBlock = false;
  for (const line of src.split("\n")) {
    const trimmed = line.trim();
    if (inBlock) {
      if (trimmed.includes("*/")) inBlock = false;
      continue;
    }
    if (trimmed.startsWith("/*")) {
      if (!trimmed.includes("*/")) inBlock = true;
      continue;
    }
    if (trimmed.startsWith("//") || trimmed.startsWith("*")) continue;
    out.push(line);
  }
  return out.join("\n");
}

const BARE_EMPTY = /onCapture\(\s*EMPTY_[A-Z_]+\s*,/;

describe("a failed analysis still explains itself", () => {
  const dialogs = readdirSync(DIR).filter((f) => f.endsWith("tracker-dialog.tsx"));

  it("finds the tracker dialogs", () => {
    expect(dialogs.length).toBeGreaterThanOrEqual(15);
  });

  it("no tracker dialog hands up bare empty metrics", () => {
    const offenders = dialogs.filter((f) => BARE_EMPTY.test(stripComments(readFileSync(join(DIR, f), "utf8"))));
    expect(offenders).toEqual([]);
  });

  it("the scan sees the old form, and a comment quoting it does not trip it", () => {
    expect(BARE_EMPTY.test(stripComments("  onCapture(EMPTY_REP_METRICS, url, 1);"))).toBe(true);
    expect(BARE_EMPTY.test(stripComments("  // onCapture(EMPTY_REP_METRICS, url, 1);"))).toBe(false);
    expect(BARE_EMPTY.test(stripComments("onCapture(\n  EMPTY_JUMP_METRICS,\n  url);"))).toBe(true);
  });

  it("the record names the stage, the frames read and the error, and the server keeps it", () => {
    const d = analysisFailedDiagnostics({ stage: "analysis", detail: "stalled", framesRead: 212 }, null);
    expect(d.outcome).toBe("empty_no_clean_read");
    expect(d.message).toContain("analysis");
    expect(d.message).toContain("212");
    expect(d.message).toContain("stalled");
    const parsed = trackingDiagnosticsSchema.safeParse(d);
    expect(parsed.success).toBe(true);
    if (parsed.success) expect(parsed.data.message).toBe(d.message);
  });

  it("no reason is still a record, never an absent one", () => {
    const d = analysisFailedDiagnostics(null, null);
    expect(d.outcome).toBe("empty_no_clean_read");
    expect(d.message && d.message.length).toBeGreaterThan(10);
  });

  // THE SERVER KEEPS WHAT EVERY MODE SENDS. bodyPose and objectDetection were required objects, so
  // the blobs below -- what the sprint, mechanics, sled and web trackers really send -- failed
  // both save schemas and the save came back 400.
  const whatModesSend: Record<string, unknown> = {
    "native sprint or mechanics (inline)": { outcome: "tracked", sampling: null, objectSystem: null },
    "web tracker (samplingOnlyDiagnostics)": samplingOnlyDiagnostics([{ t: 0 }, { t: 33 }, { t: 66 }]),
    "web tracker, no numbers": emptyTakeDiagnostics("Couldn't get a clean read on this take.", null),
    "analysis never finished": analysisFailedDiagnostics({ stage: "cancelled", detail: "x", framesRead: 0 }, null),
  };
  for (const [name, blob] of Object.entries(whatModesSend)) {
    it(`both save schemas accept: ${name}`, () => {
      for (const schema of [createSkillSessionLogSchema, setLogInputSchema]) {
        const field = (schema as unknown as { shape: { trackingDiagnostics: { safeParse: (v: unknown) => { success: boolean } } } }).shape
          .trackingDiagnostics;
        expect(field.safeParse(blob).success).toBe(true);
      }
    });
  }
});
