import { it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { ACCURACY_LEDGER } from "@shared/accuracy-ledger";
it("plate quality", () => {
  const dir = path.join(process.cwd(), "client/src/lib/__fixtures__");
  const out: string[] = []; const seen = new Set<string>();
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith(".json"))) {
    let d: any; try { d = JSON.parse(fs.readFileSync(path.join(dir, f), "utf8")); } catch { continue; }
    for (const c of Array.isArray(d) ? d : d.captures ?? []) {
      const cal = c?.trackingDiagnostics?.calibration; if (!cal?.scaleFactor) continue;
      const row = ACCURACY_LEDGER.find((r) => Math.abs(r.shippedScaleX1000 - cal.scaleFactor * 1000) < 1e-4);
      const p = row?.candidates.find((x) => x.source === "plate");
      if (!row || !p || seen.has(row.id)) continue; seen.add(row.id);
      const needed = row.shippedScaleX1000 * row.sensorRomCm / row.reportedRomCm;
      const ro = cal.referenceObject ?? {}; const tr = c.trackingDiagnostics.trace ?? {}; const ol = c.trackingDiagnostics.objectLock ?? {};
      const og = cal.objectGate ?? {};
      out.push(`${row.id.padEnd(44)} plate ${((p.scaleX1000 / needed - 1) * 100).toFixed(0).padStart(4)}%  samples ${ro.samples} aspect ${ro.aspectRatio} boxU ${ro.boxUncertaintyFraction} conf ${ro.minConfidence}-${ro.maxConfidence} agreeFr ${tr.equipmentAgreementFrames} offSpread ${tr.equipmentOffsetSpreadGrips} held ${ol.framesLockHeld}/${ol.framesTotal ?? ol.frames?.length} boxToExp ${og.plateBoxToExpectedRatio}`);
    }
  }
  fs.writeFileSync("/tmp/claude-0/s/260128361623/scratchpad/plates3.txt", out.sort().join("\n"));
});
