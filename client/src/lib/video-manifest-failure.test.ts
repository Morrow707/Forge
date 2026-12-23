import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// Importing the module pulls in Capacitor's Filesystem, which does not load
// under node, so this is a source-level guard. What matters is structural:
// the manifest is the only record that a queued video file exists, so a
// failed write must not leave the file behind unreferenced.
const source = readFileSync(join(__dirname, "video-offline-store.ts"), "utf8");

describe("a failed manifest write does not orphan the video", () => {
  it("reports whether the manifest write landed", () => {
    expect(source).toMatch(/function writeManifest\([^)]*\):\s*boolean/);
    expect(source).toMatch(/return true;/);
    expect(source).toMatch(/return false;/);
  });

  it("a refused pointer never deletes the clip or throws: it clears saved screens, retries, and leaves the clip's own record on disk", () => {
    // Until 2026-12-22 this case asserted the opposite ("cleans up the file and refuses"). That
    // rule deleted four filmed press takes on build 1000 when the phone's small store was full.
    // The behaviour is driven in a-full-store-never-costs-a-recording.test.ts; this holds the
    // shape, with comments stripped so a sentence about the old rule cannot pass for code.
    const code = source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
    const start = code.indexOf("export async function persistVideoForUpload(");
    const persist = code.slice(start, code.indexOf("\n}\n", start));
    expect(persist).not.toContain("Filesystem.deleteFile");
    expect(persist).not.toMatch(/throw new Error/);
    expect(persist).toContain("await writeSidecar(entry)");
    expect(persist).toMatch(/clearSavedScreens\(\) && writeManifest\(/);
    expect(code).toMatch(/const manifest = await manifestWithAdoptedClips\(\);/);
  });

  it("never ignores the result of the queueing write", () => {
    // A bare `writeManifest([...readManifest(), entry]);` is the shape that
    // silently dropped the record.
    expect(source).not.toMatch(/^\s*writeManifest\(\[\.\.\.readManifest\(\), entry\]\);/m);
  });
});
