import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

/**
 * THE PHOTO IMPORT DIALOGS, 2026-11-30. What each dialog must do so a coach is told what the
 * reader left out and never has a guess written for them. Comments are stripped before any
 * check, because the fixes' own comments quote the old code.
 */
const COMPONENTS = join(__dirname, "..", "components");
const ROSTER_DIALOGS = [
  "injury-intake-import-dialog.tsx",
  "testing-day-import-dialog.tsx",
  "weigh-in-import-dialog.tsx",
  "testing-data-import-dialog.tsx",
  "nutrition-sheet-import-dialog.tsx",
];

/** Drops block comments that start their line and line comments, leaving code and strings. */
function code(file: string): string {
  return readFileSync(file, "utf8")
    .split("\n")
    // A line that is only a comment (// ... or a JSDoc/JSX comment line).
    .filter((line) => !/^\s*(\/\/|\/\*|\*|\{\/\*)/.test(line))
    .join("\n");
}

describe("photo import dialogs, 2026-11-30", () => {
  it("every photo import dialog names the lines the reader could not read", () => {
    // Discovered from the directory: a seventh dialog that posts to an analyze-photo route is held to it too.
    const dialogs = readdirSync(COMPONENTS).filter(
      (f) => f.endsWith("-import-dialog.tsx") && code(join(COMPONENTS, f)).includes("/analyze-photo"),
    );
    expect(dialogs.length).toBeGreaterThanOrEqual(ROSTER_DIALOGS.length + 1);
    for (const f of dialogs.filter((d) => d !== "program-photo-import-dialog.tsx")) {
      expect(code(join(COMPONENTS, f)), f).toContain("<PhotoImportUnreadRows names={unreadable} />");
    }
  });

  it("applying a sheet refreshes every per-athlete panel, not only the roster list", () => {
    for (const f of ROSTER_DIALOGS) {
      const src = code(join(COMPONENTS, f));
      expect(src, f).toContain("invalidateRosterData(qc)");
      // The exact-key form that left each athlete's panel stale.
      expect(src, f).not.toContain('queryKey: ["/api/coach/roster"]');
    }
  });

  it("an injury with no date on the form is not dated today, and the resolved tick is sent", () => {
    const src = code(join(COMPONENTS, "injury-intake-import-dialog.tsx"));
    expect(src).not.toContain("todayIso");
    expect(src).toContain("resolved: r.resolved === true");
  });

  it("the testing sheet carries its date and shows the reader's note", () => {
    const src = code(join(COMPONENTS, "testing-day-import-dialog.tsx"));
    expect(src).toContain("{ updates, testedOn }");
    expect(src).toContain("row.note &&");
  });

  it("parked athletes are in the dialogs' athlete list, and a refused import says so before the photo", () => {
    const src = code(join(__dirname, "..", "pages", "coach", "roster.tsx"));
    const dialogs = src.slice(src.indexOf("<TestingDayImportDialog"), src.indexOf("<PlayerIntakeImportDialog"));
    expect(dialogs).not.toContain("roster={roster}");
    expect(dialogs.match(/roster=\{allSeats\}/g)).toHaveLength(ROSTER_DIALOGS.length);
    expect(src).toContain("disabled={blocked !== null}");
  });
});
