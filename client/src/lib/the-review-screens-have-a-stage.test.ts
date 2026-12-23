// THE SAVED-REVIEW EDITOR AND PLAYER ON THE STAGE (2026-12-23). Scott: "one video have it be full
// screen with tools overlaid and then when there's two videos have them be side by side with
// tools overlaid". The layout itself is checked in a browser (bounding boxes and a drawn line
// read back from the server); what is held here is the wiring a refactor could drop unseen.
import { describe, expect, it } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";

const strip = (src: string) =>
  src
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, "")
    .replace(/^\s*\/\*[\s\S]*?\*\//gm, "")
    .split("\n")
    .map((l) => (/^\s*(\/\/|\*)/.test(l) ? "" : l))
    .join("\n");
const read = (name: string) => strip(readFileSync(join(__dirname, "..", "components", name), "utf8"));
const editor = read("video-review-editor.tsx");
const player = read("video-review-player.tsx");
const chrome = read("video-stage-chrome.tsx");

describe("the saved-review screens have a stage", () => {
  it("both dialogs hold the app sideways while open and ask which layout to draw", () => {
    expect(editor).toMatch(/useVideoLandscape\(props\.open\)/);
    expect(player).toMatch(/useVideoLandscape\(open\)/);
    for (const src of [editor, player]) expect(src).toMatch(/const stage = useStageLayout\(\)/);
  });

  it("both draw the stage through the one chrome, full screen, and keep the roomy layout beside it", () => {
    for (const src of [editor, player]) {
      expect(src).toMatch(/className=\{STAGE_DIALOG_CLASS\}/);
      expect(src).toMatch(/<VideoStageChrome/);
      expect(src).toMatch(/<StageToolsButton/);
    }
    // The computer's layout is still there, untouched by the stage.
    expect(editor).toMatch(/<DialogContent className="max-h-\[96vh\] max-w-\[min\(96vw,1500px\)\] overflow-y-auto">/);
    expect(player).toMatch(/<DialogContent className="max-w-5xl">/);
  });

  it("the full-screen dialog pins its own top and height, so the dialog does not centre it in the safe area", () => {
    const cls = /STAGE_DIALOG_CLASS =\s*"([^"]+)"/.exec(chrome)?.[1].split(/\s+/) ?? [];
    for (const word of ["top-0", "left-0", "max-h-none", "max-w-none", "h-[100dvh]", "w-screen", "p-0", "overflow-hidden"]) expect(cls).toContain(word);
  });

  it("hide/show and close are always drawn; the bar and the panel go when the tools are hidden", () => {
    expect(chrome).toMatch(/data-testid="stage-hide-tools"/);
    expect(chrome).toMatch(/data-testid="stage-close"/);
    expect(chrome).toMatch(/\{!hidden && \(\s*<div[\s\S]*?data-testid="stage-bar"/);
    expect(chrome).toMatch(/!hidden && panel && panelOpen/);
    // The overlays keep inside the phone's safe area on all four sides.
    for (const side of ["top", "bottom", "left", "right"]) expect(chrome).toContain(`env(safe-area-inset-${side})`);
  });

  it("on the stage the editor's drawing tools stay on screen, and picking one puts the panel away", () => {
    const stageTool = /stage \? \(\s*<button[\s\S]*?<\/button>/.exec(editor)?.[0] ?? "";
    expect(stageTool).toMatch(/setTool\(tl\.id\)/);
    expect(stageTool).toMatch(/setToolsOpen\(false\)/);
    // Undo sits beside the tools, outside the panel.
    const top = /top=\{[\s\S]*?\n {12}\}/.exec(editor)?.[0] ?? "";
    expect(top).toMatch(/\{toolButtons\}/);
    expect(top).toMatch(/onClick=\{undo\}/);
    expect(top).toMatch(/onClick=\{redo\}/);
  });

  it("both layouts are built from the same pieces, so neither can lose a tool the other has", () => {
    for (const piece of ["transport", "speedRow", "marksStrip", "loopRow", "colorRow", "selectionPanel", "cueDrawer", "coachRow", "shareRow", "measureNote"]) {
      const uses = editor.match(new RegExp(`\\{${piece}\\}`, "g")) ?? [];
      expect(uses.length, piece).toBe(2);
    }
    for (const piece of ["transport", "toggles", "exportButton", "measureNote", "voiceOver"]) {
      const uses = player.match(new RegExp(`\\{${piece}\\}`, "g")) ?? [];
      expect(uses.length, piece).toBe(2);
    }
    // The camera caveat is on both layouts of both screens.
    expect(editor.match(/<CameraMetricCaveat/g)).toHaveLength(2);
    expect(player.match(/<CameraMetricCaveat/g)).toHaveLength(2);
  });
});
