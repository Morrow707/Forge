/**
 * TICKING A WHOLE TEAM IN THE ASSIGN DIALOG (2027-01-01). Scott: a coach picks one workout and
 * gives it to a whole team in one step. A tap on a team's name ticks every athlete on that team
 * who is in the dialog's own list (the coach's roster as the dialog was given it, so an athlete
 * outside the coach's scope is never ticked). Athletes already ticked keep their own correctives
 * choice. A second tap on a team that is wholly ticked unticks it.
 */
export type TeamToPick = { id: number; name: string; memberIds: number[] };

/** The team's athletes the dialog lists. */
export const listedMembers = (team: TeamToPick, listed: ReadonlySet<number>): number[] => team.memberIds.filter((id) => listed.has(id));

/** Whether every listed athlete of the team is ticked (a team with none listed is not). */
export function teamIsTicked(team: TeamToPick, ticked: ReadonlyMap<number, boolean>, listed: ReadonlySet<number>): boolean {
  const members = listedMembers(team, listed);
  return members.length > 0 && members.every((id) => ticked.has(id));
}

/** The ticks after a tap on a team: all of its listed athletes on, or all off when they were all on. */
export function withTeamTapped(team: TeamToPick, ticked: ReadonlyMap<number, boolean>, listed: ReadonlySet<number>): Map<number, boolean> {
  const members = listedMembers(team, listed);
  const next = new Map(ticked);
  if (teamIsTicked(team, ticked, listed)) {
    members.forEach((id) => next.delete(id));
    return next;
  }
  members.filter((id) => !next.has(id)).forEach((id) => next.set(id, true));
  return next;
}
