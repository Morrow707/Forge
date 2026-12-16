import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  CAMERA_ACCURACY_LONG,
  CAMERA_ACCURACY_SHORT,
  CAMERA_ACCURACY_INLINE,
} from "@shared/camera-accuracy-copy";

const ROOT = join(__dirname, "../../..");
const read = (p: string) => readFileSync(join(ROOT, p), "utf8");

// Forge is launching with the camera recording fine and its derived metrics
// uncalibrated, so the disclosure has to be everywhere a number is shown or
// sold. That is a lot of separate surfaces, and the failure mode is silent:
// delete one <CameraMetricCaveat />, or add a new page that shows velocity,
// and nothing breaks -- an athlete just quietly stops being told. These tests
// are the thing that breaks instead.
//
// When calibration lands and the warnings come out, this file goes with them.

/** Every surface that shows a camera-derived number to a person, or sells the
 * feature that produces one. */
const SURFACES: { file: string; why: string }[] = [
  { file: "client/src/pages/workout.tsx", why: "set rows report velocity / bar path / jump height" },
  { file: "client/src/pages/coach/analytics.tsx", why: "nearly every chart is camera-derived" },
  { file: "client/src/pages/athlete/upgrade.tsx", why: "the in-app checkout for the video tier" },
  { file: "client/src/pages/pricing.tsx", why: "the public price list" },
  { file: "client/src/pages/landing.tsx", why: "sells camera tracking on every tier card" },
];

describe("the camera-accuracy disclosure reaches every surface that needs it", () => {
  for (const { file, why } of SURFACES) {
    it(`${file} carries it -- ${why}`, () => {
      const src = read(file);
      const carries =
        src.includes("CameraMetricCaveat") ||
        src.includes("CAMERA_ACCURACY_LONG") ||
        src.includes("CAMERA_ACCURACY_SHORT");
      expect(carries).toBe(true);
    });
  }

  it("the landing page sells no camera number and warns where the camera plan is priced", () => {
    // 2026-12-16 (the SEO pass, Scott's call): the analytics section promised bar speed and jump
    // height from the camera and then said in a red banner that those numbers are not accurate.
    // The promise is gone and so is the banner; the full statement lives on /camera-validation.
    // The camera plan's row in the now-visible pricing table carries the purchase warning, and
    // that section is not gated behind a dead flag (the bug the test below this one recorded).
    const src = read("client/src/pages/landing.tsx");
    expect(src).not.toContain("come straight from the camera");
    expect(src).not.toContain("{PRICING_SECTION_LIVE &&");
    expect(src).toContain('<CameraMetricCaveat variant="purchase"');
    expect(src).toContain('href="/camera-validation"');
  });

  it("the one-time dialog is mounted app-wide, so it cannot be reached only from one page", () => {
    const shell = read("client/src/components/app-shell.tsx");
    expect(shell).toContain("<CameraAccuracyNotice />");
  });

  it("anything leaving the platform states it too", () => {
    const research = read("server/research-export.ts");
    expect(research).toContain("CAMERA_ACCURACY_RESEARCH_BULLET");
  });

  it("every warning comes from the one module, so removing them later is one deletion", () => {
    // A distinctive fragment of each string. If someone re-hardcodes the copy
    // instead of importing it, the sentence exists in a file that does not
    // import the module -- and gets left behind when the rest is cleaned up.
    const fragments = [
      CAMERA_ACCURACY_LONG.slice(0, 40),
      CAMERA_ACCURACY_SHORT.slice(0, 40),
      CAMERA_ACCURACY_INLINE.slice(0, 30),
    ];
    const suspects = [
      ...SURFACES.map((s) => s.file),
      "client/src/components/camera-accuracy-notice.tsx",
      "client/src/components/camera-metric-caveat.tsx",
    ];
    for (const file of suspects) {
      const src = read(file);
      for (const fragment of fragments) {
        if (src.includes(fragment)) {
          expect(
            src.includes("@shared/camera-accuracy-copy"),
            `${file} hardcodes the warning copy instead of importing it`,
          ).toBe(true);
        }
      }
    }
  });

  it("the in-app caveat is acknowledgeable once; the sales surfaces are not", () => {
    // Scott's call, and the right one for the surfaces someone opens every
    // session: a permanent red line on every tracked exercise stops being read
    // by the second day and just costs attention. The price list, the landing
    // page and the checkout are different -- a prospect sees those once while
    // deciding whether to pay, and should not be able to clear a material fact
    // about what they are buying.
    for (const file of ["client/src/pages/workout.tsx", "client/src/pages/coach/analytics.tsx"]) {
      expect(read(file)).toMatch(/<CameraMetricCaveat[^>]*\sdismissible/);
    }
    for (const file of [
      "client/src/pages/pricing.tsx",
      "client/src/pages/athlete/upgrade.tsx",
    ]) {
      expect(read(file)).not.toMatch(/<CameraMetricCaveat[^>]*\sdismissible/);
    }
  });

  it("says the video is fine, not just that the numbers are bad", () => {
    // The distinction is the whole point: athletes are paying for form-check
    // video, which works. A warning that reads as "the camera is broken"
    // undersells what they actually get and invites refund requests for a
    // feature that is delivering.
    for (const copy of [CAMERA_ACCURACY_LONG, CAMERA_ACCURACY_SHORT]) {
      expect(copy.toLowerCase()).toContain("record");
      expect(copy.toLowerCase()).toMatch(/not accurate|aren't accurate/);
    }
  });
});
