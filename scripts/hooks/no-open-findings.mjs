#!/usr/bin/env node
/* RULE #2 AS A CHECK, NOT A SENTENCE (Scott, 2026-12-15: "I told you twice leave nothing open").
 *
 * A Stop hook (.claude/settings.json). When a Claude session tries to end its turn, this reads the
 * last thing it wrote. If that message reports something as open, unfixed or waiting on another
 * take, the stop is refused and the session is told to keep working -- unless every such item is
 * written as a "NO FIX:" line, which Rule #2 allows only with what was tried, the measurement
 * that shows it did not work, and what the next take must record.
 *
 * Reads the hook's JSON on stdin ({ transcript_path, stop_hook_active }); exit 2 blocks the stop
 * and its stderr goes back to the session. Any failure to read lets the stop through.
 */
import { readFileSync } from "node:fs";

const OPEN = [
  /\bOPEN\b/,
  /\bstill open\b/i,
  /\bleft open\b/i,
  /\bleave (it|this|that|them) open\b/i,
  /\bnot fixed\b/i,
  /\bnot yet fixed\b/i,
  /\bunfixed\b/i,
  /\bnext take (must|should|has to|needs to) record\b/i,
  /\bneeds? (another|more) takes?\b/i,
  /Remainder:\s*defect\b/,
];

function lastAssistantText(path) {
  const lines = readFileSync(path, "utf8").trim().split("\n");
  for (let i = lines.length - 1; i >= 0; i--) {
    let entry;
    try {
      entry = JSON.parse(lines[i]);
    } catch {
      continue;
    }
    if (entry?.type !== "assistant") continue;
    const content = entry.message?.content;
    const text = Array.isArray(content)
      ? content.filter((c) => c?.type === "text").map((c) => c.text).join("\n")
      : typeof content === "string" ? content : "";
    if (text.trim()) return text;
  }
  return "";
}

try {
  const input = JSON.parse(readFileSync(0, "utf8"));
  const text = input.transcript_path ? lastAssistantText(input.transcript_path) : "";
  const hits = OPEN.filter((re) => re.test(text)).map((re) => re.source);
  if (hits.length && !/\bNO FIX:/.test(text)) {
    process.stderr.write(
      "RULE #2 (CLAUDE.md): your last message reports something as open or unfixed (" + hits.join(", ") + "). " +
        "Do not stop. Keep working until each item is fixed. If one truly has no fix, write it as a line starting " +
        "\"NO FIX:\" that says what was tried, the measurement that shows it did not work, and exactly what the next " +
        "take must record.\n",
    );
    process.exit(2);
  }
} catch {
  // A hook that cannot read its input must not trap the session.
}
process.exit(0);
