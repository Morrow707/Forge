/* eslint-disable ts-patterns/require-regex-example -- the patterns are described beside each use */
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";

/**
 * Lift history brought from another app (2026-12-07) lives in `imported_lift_records` and is read
 * by exactly one module, server/lift-history-import.ts, whose every reader labels it with its app.
 * Scott: "it's more for history". So the strength percentile, the cohort norms, the leaderboards,
 * trophies, the coach's PR digest, the camera's memory and the Anvil never see it -- and this test
 * fails the day any other file reads the table.
 *
 * Stated as what is FORBIDDEN (a reference anywhere but the allowed files), read off the
 * source tree rather than a list of the readers that exist today.
 */
const ROOT = process.cwd();
// shared/anvil-inputs.ts names the table only to declare it NOT an Anvil signal, with the reason.
const ALLOWED = new Set(["shared/schema.ts", "server/reconcile-schema.ts", "server/lift-history-import.ts", "shared/anvil-inputs.ts"]);
const SCANNED = ["server", "shared", "client/src"];
const EVEN = 2;

function filesUnder(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (name === "node_modules" || name.startsWith(".")) return [];
    if (statSync(full).isDirectory()) return filesUnder(full);
    return /\.(ts|tsx)$/.test(name) && !/\.(test|itest)\.tsx?$/.test(name) ? [full] : [];
  });
}

/** Comments out, line-aware: a block comment counts only where its opener starts a line, and a
 *  `//` comment only where the quotes before it balance (so a URL in a string survives). */
export function stripComments(src: string): string {
  const noBlocks = src.replace(/^\s*\/\*[\s\S]*?\*\//gm, "");
  return noBlocks
    .split("\n")
    .map((line) => {
      const at = line.indexOf("//");
      if (at < 0) return line;
      const before = line.slice(0, at);
      const balanced = ["\"", "'", "`"].every((q) => (before.split(q).length - 1) % EVEN === 0);
      return balanced ? before : line;
    })
    .join("\n");
}

// The table by either name: "importedLiftRecords" or "imported_lift_records"; "importedLiftRecord" (the type) does not match.
const NAMES_THE_TABLE = /\bimportedLiftRecords\b|\bimported_lift_records\b/;

describe("imported lift history stays out of Forge's own numbers", () => {
  const offenders = SCANNED.flatMap((d) => filesUnder(join(ROOT, d)))
    .map((f) => relative(ROOT, f))
    .filter((f) => !ALLOWED.has(f))
    .filter((f) => NAMES_THE_TABLE.test(stripComments(readFileSync(join(ROOT, f), "utf8"))));

  it("is read by no file but its own module", () => {
    expect(offenders).toEqual([]);
  });

  it("finds the table where it really is, so an empty list means something", () => {
    const own = stripComments(readFileSync(join(ROOT, "server/lift-history-import.ts"), "utf8"));
    expect(NAMES_THE_TABLE.test(own)).toBe(true);
  });

  it("does not count a comment naming the table as a read", () => {
    expect(NAMES_THE_TABLE.test(stripComments("// importedLiftRecords is read elsewhere\n/* imported_lift_records */\nconst x = 1;"))).toBe(false);
    expect(NAMES_THE_TABLE.test(stripComments("db.select().from(importedLiftRecords); // read"))).toBe(true);
  });
});
