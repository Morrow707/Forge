import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { getJson } from "@/lib/queryClient";
import { useT } from "@/i18n";
import { listedMembers, teamIsTicked, withTeamTapped, type TeamToPick } from "@/lib/assign-whole-team";

/**
 * "WHOLE TEAM" IN BOTH ASSIGN DIALOGS (2027-01-01): one button per team of the coach's that has an
 * athlete in the dialog's list. A tap ticks that team's athletes; a second tap unticks them. A
 * failed read of the teams draws nothing, and the athlete list under it still works.
 */
export function WholeTeamButtons({
  open,
  rosterIds,
  ticked,
  onChange,
}: {
  open: boolean;
  rosterIds: number[];
  ticked: ReadonlyMap<number, boolean>;
  onChange: (next: Map<number, boolean>) => void;
}) {
  const t = useT();
  const { data, isError } = useQuery<{ id: number; name: string; members: { athleteId: number }[] }[]>({
    queryKey: ["/api/coach/teams"],
    queryFn: () => getJson("/api/coach/teams"),
    enabled: open,
  });
  const listed = useMemo(() => new Set(rosterIds), [rosterIds]);
  const teams = useMemo(
    () =>
      (data ?? [])
        .map((team): TeamToPick => ({ id: team.id, name: team.name, memberIds: team.members.map((m) => m.athleteId) }))
        .filter((team) => listedMembers(team, listed).length > 0),
    [data, listed],
  );
  // A failed read of the teams and a coach with no teams both draw nothing here: the buttons are a
  // shortcut, and the athlete list under them is the whole of what they do.
  if (isError || teams.length === 0) return null;
  return (
    <div className="space-y-1.5" data-testid="assign-whole-team">
      <Label>{t("Whole team")}</Label>
      <div className="flex flex-wrap gap-2">
        {teams.map((team) => (
          <Button
            key={team.id}
            type="button"
            size="sm"
            variant={teamIsTicked(team, ticked, listed) ? "secondary" : "outline"}
            aria-pressed={teamIsTicked(team, ticked, listed)}
            onClick={() => onChange(withTeamTapped(team, ticked, listed))}
            data-testid={`assign-team-${team.id}`}
          >
            {team.name} ({listedMembers(team, listed).length})
          </Button>
        ))}
      </div>
    </div>
  );
}
