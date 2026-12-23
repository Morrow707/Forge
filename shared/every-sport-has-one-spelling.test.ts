import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { SPORTS, canonicalSport } from "./exercise-taxonomy";

const ROOT = join(__dirname, "..");
const read = (p: string) => readFileSync(join(ROOT, p), "utf8");

function stripComments(src: string): string {
  return src
    .split("\n")
    .map((line) => (line.trim().startsWith("//") || line.trim().startsWith("*") || line.trim().startsWith("/*") ? "" : line))
    .join("\n");
}

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(join(ROOT, dir))) {
    const p = `${dir}/${name}`;
    if (statSync(join(ROOT, p)).isDirectory()) walk(p, out);
    else if (/\.tsx?$/.test(name) && !/\.test\./.test(name)) out.push(p);
  }
  return out;
}

describe("a sport has one spelling everywhere it is stored, chosen or exported", () => {
  it("the list is sorted A to Z, has no repeat, and ends with Other", () => {
    expect(SPORTS[SPORTS.length - 1]).toBe("Other");
    const rest = SPORTS.slice(0, -1);
    expect(rest).toEqual([...rest].sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase())));
    expect(new Set(SPORTS.map((s) => s.toLowerCase())).size).toBe(SPORTS.length);
  });

  it("gives the list's spelling for any casing and for the other names people type", () => {
    for (const s of SPORTS) {
      expect(canonicalSport(s)).toBe(s);
      expect(canonicalSport(`  ${s.toUpperCase()} `)).toBe(s);
    }
    expect(canonicalSport("xc")).toBe("Cross Country");
    expect(canonicalSport("Track and Field")).toBe("Track & Field");
    expect(canonicalSport("hockey")).toBe("Ice Hockey");
    expect(canonicalSport("soccer ")).toBe("Soccer");
  });

  it("never refuses or renames a sport the list does not hold, and blank is nothing", () => {
    expect(canonicalSport("Underwater Hockey")).toBe("Underwater Hockey");
    expect(canonicalSport("   ")).toBeNull();
    expect(canonicalSport(null)).toBeNull();
  });

  it("every sport has a Spanish name", () => {
    const es = JSON.parse(read("client/src/i18n/es.json")) as Record<string, string>;
    const missing = SPORTS.filter((s) => !(s in es) && !(`${s} (sport)` in es));
    expect(missing).toEqual([]);
  });

  it("every validator that takes a person's sport applies the one spelling", () => {
    for (const file of ["shared/schema.ts", "server/routes.ts", "server/storage.ts"]) {
      const src = stripComments(read(file));
      const lines = src.split("\n").filter((l) => /^\s*sport: z\.string\(\)\.trim\(\)(\.min\(1\))?\.max\(60\)/.test(l));
      expect(lines.length, file).toBeGreaterThan(0);
      for (const l of lines) expect(l, file).toContain("canonicalSport(");
    }
  });

  it("no screen takes a person's sport from a box to type in", () => {
    const offenders: string[] = [];
    for (const file of [...walk("client/src/components"), ...walk("client/src/pages")]) {
      const src = stripComments(read(file));
      // An <Input ...> whose value is a profile's sport. The coach's intake sheet is a review of
      // what a photo read, one row per athlete, and the server applies the spelling on save.
      if (file.endsWith("player-intake-import-dialog.tsx")) continue;
      // A PROGRAM's sport tag, typed by whoever builds the program; the server gives it the
      // list's spelling on save, and it is not a person's sport.
      if (file.endsWith("components/exercise-tags.tsx")) continue;
      if (/<Input[^>]*value=\{[^}]*\.sport\b[^}]*\}/s.test(src)) offenders.push(file);
    }
    expect(offenders).toEqual([]);
  });

  it("the admin's sport filters match without regard to casing", () => {
    const src = stripComments(read("server/storage.ts"));
    expect(src).not.toContain("inArray(users.sport, filters.sport)");
    expect(src).toContain("lower(trim(${users.sport}))");
  });
});
