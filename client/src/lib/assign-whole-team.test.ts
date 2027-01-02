/* eslint-disable ts-patterns/no-magic-numbers -- a test's own ids */
import { describe, expect, it } from "vitest";
import { teamIsTicked, withTeamTapped, type TeamToPick } from "./assign-whole-team";

const VARSITY: TeamToPick = { id: 1, name: "Varsity", memberIds: [11, 12, 13] };
const LISTED = new Set([11, 12, 14]);

describe("ticking a whole team in the Assign dialog", () => {
  it("ticks every athlete of the team the dialog lists, and no one it does not list", () => {
    const ticked = withTeamTapped(VARSITY, new Map(), LISTED);
    expect([...ticked.keys()].sort()).toEqual([11, 12]);
    expect(teamIsTicked(VARSITY, ticked, LISTED)).toBe(true);
  });

  it("keeps an already ticked athlete's correctives choice and other teams' athletes", () => {
    const ticked = withTeamTapped(VARSITY, new Map([[11, false], [14, true]]), LISTED);
    expect(ticked.get(11)).toBe(false);
    expect(ticked.get(12)).toBe(true);
    expect(ticked.get(14)).toBe(true);
  });

  it("unticks the team on a second tap, leaving everyone else", () => {
    const once = withTeamTapped(VARSITY, new Map([[14, true]]), LISTED);
    const twice = withTeamTapped(VARSITY, once, LISTED);
    expect([...twice.keys()]).toEqual([14]);
  });

  it("does nothing for a team with no athlete in the list", () => {
    const empty: TeamToPick = { id: 2, name: "JV", memberIds: [99] };
    expect(teamIsTicked(empty, new Map([[99, true]]), LISTED)).toBe(false);
    expect(withTeamTapped(empty, new Map(), LISTED).size).toBe(0);
  });
});
