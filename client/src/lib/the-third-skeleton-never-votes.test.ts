import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";

/**
 * RTMPOSE IS RECORDED AND NEVER READ (2026-12-18). Its leg ruler looked better than the shipped scale
 * on two takes; two takes do not choose a scale (Rule #6). Until a round puts it on the accuracy
 * ledger and it earns a vote, nothing that makes a number the app shows may read it: not the scale
 * blend (reconcileScaleEstimates), not a rep count, not a dialog, not the server.
 *
 * Stated as what is FORBIDDEN, discovered from the source: every .ts/.tsx under client/src, shared
 * and server, comments stripped (a comment that explains the rule quotes the words), and only the
 * files that build, carry or declare the record may name it. A file added next year that reads it
 * fails here the day it is written.
 */
const ROOTS = ["client/src", "shared", "server"];
const MAY_NAME_IT = new Set([
  // Builds the record.
  "client/src/lib/third-skeleton.ts",
  "client/src/lib/third-skeleton-runner.ts",
  "client/src/lib/rtmpose-reader.ts",
  // Starts it, joins it and writes its report into the recording (checked below to do only that).
  "client/src/lib/use-av-body-tracking.ts",
  // Carry its type on the recording.
  "client/src/lib/tracking-diagnostics.ts",
  "client/src/lib/native-av-preview.ts",
  // Declares it so the save keeps it.
  "shared/schema.ts",
]);
// The record's names: matches "thirdSkeleton", "ThirdSkeletonReport", "./third-skeleton",
// "legRulerScale", "openRtmposeReader"; leaves "second-skeleton" and "legUnits" alone.
// https://regex101.com/?regex=third-%3Fskeleton%7Clegrulerscale%7Crtmpose&flags=i&testString=thirdSkeleton%20ThirdSkeletonReport%20.%2Fthird-skeleton%20legRulerScale%20openRtmposeReader%20second-skeleton%20legUnits
const ITS_NAMES = /third-?skeleton|legrulerscale|rtmpose/i;
const SOURCE = /\.(ts|tsx)$/;
const TEST = /\.(test|itest)\.(ts|tsx)$/;

/**
 * Comments out, line-aware, so a "/*" inside a string or a regex cannot swallow the file: a block
 * comment counts only when it opens its line, and an end-of-line comment only where the "//" has
 * balanced quotes before it.
 */
export function stripComments(src: string): string {
  let inBlock = false;
  return src
    .split("\n")
    .map((line) => {
      const trimmed = line.trimStart();
      if (inBlock) {
        if (line.includes("*/")) inBlock = false;
        return "";
      }
      if (trimmed.startsWith("/*")) {
        if (!trimmed.includes("*/")) inBlock = true;
        return "";
      }
      if (trimmed.startsWith("*")) return "";
      const at = [...line.matchAll(/\/\//g)].map((m) => m.index ?? 0).find((i) => {
        const before = line.slice(0, i);
        const quotes = ['"', "'", "`"].map((q) => before.split(q).length - 1);
        return quotes.every((n) => n % 2 === 0) && line[i - 1] !== ":";
      });
      return at == null ? line : line.slice(0, at);
    })
    .join("\n");
}

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (name === "node_modules" || name === "__fixtures__") return [];
    if (statSync(path).isDirectory()) return sources(path);
    return SOURCE.test(name) && !TEST.test(name) ? [path] : [];
  });
}

const files = ROOTS.flatMap((root) => sources(join(process.cwd(), root))).map((path) => ({
  rel: relative(process.cwd(), path),
  code: stripComments(readFileSync(path, "utf8")),
}));

describe("the third skeleton is recorded and never read", () => {
  it("is named by no source but the files that build, carry or declare it", () => {
    const readers = files.filter((f) => !MAY_NAME_IT.has(f.rel) && ITS_NAMES.test(f.code)).map((f) => f.rel);
    expect(readers).toEqual([]);
  });

  it("the scan sees the files it allows (so an empty list is not a blind one)", () => {
    const found = files.filter((f) => MAY_NAME_IT.has(f.rel) && ITS_NAMES.test(f.code)).map((f) => f.rel);
    expect(found.sort()).toEqual([...MAY_NAME_IT].sort());
    expect(files.some((f) => f.rel === "client/src/lib/pose-tracking.ts" || f.rel.endsWith("bar-tracking.ts"))).toBe(true);
  });

  it("in the hook, its result only goes into the recording and the debug line", () => {
    const hook = files.find((f) => f.rel === "client/src/lib/use-av-body-tracking.ts")!.code;
    // Every use of the result: the await, the recording, the debug line. Nothing reads a field of it.
    // The bare word, not part of a path or a longer name: matches "third)" and "third;", leaves "third-skeleton" alone.
    const uses = [...hook.matchAll(/(?<![\w/-])third(?![\w-])/g)].length;
    expect(uses).toBe(3);
    expect(hook).not.toMatch(/(?<![\w/-])third\??\./);
    expect(hook).toContain("recordingStats = { ...recordingStats, thirdSkeleton: third };");
    expect(hook).toContain('logDebug("CAM", describeThirdSkeleton(third));');
  });

  it("strips comments without swallowing code", () => {
    const src = ['const a = "/* not a comment */";', "// thirdSkeleton in prose", "/*", " * legRulerScale", " */", 'const u = "https://x"; // rtmpose', "const b = 1;"].join("\n");
    const out = stripComments(src);
    expect(out).toContain('"/* not a comment */"');
    expect(out).toContain('"https://x"');
    expect(out).toContain("const b = 1;");
    expect(ITS_NAMES.test(out)).toBe(false);
  });
});
