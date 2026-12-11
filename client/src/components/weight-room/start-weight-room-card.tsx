import { useState } from "react";
import { useLocation } from "wouter";
import { useMutation } from "@tanstack/react-query";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ApiError, apiRequest } from "@/lib/queryClient";
import { todayIso } from "@/lib/local-date";
import { setStationToken } from "@/lib/station-api";
import { Tablets } from "lucide-react";
import { toast } from "sonner";
import { useT } from "@/i18n";

/** START WEIGHT ROOM (2026-12-10): the coach's way into the station with many tablets.
 *
 * One tap makes today's practice for a team (or reopens the one already running) and opens the
 * station on this device as the coach. The code and its QR square are on the station's coach
 * screen; each rack tablet types the code under Weight Room Entrance on the sign-in screen. */
export function StartWeightRoomCard({ teams }: { teams: { id: number; name: string; memberCount: number }[] }) {
  const t = useT();
  const [, setLocation] = useLocation();
  const [teamId, setTeamId] = useState(teams.length === 1 ? String(teams[0].id) : "");

  const start = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", `/api/coach/weight-room/teams/${teamId}/practice`, { today: todayIso() });
      return (await res.json()) as { practiceId: number; code: string; token: string };
    },
    onSuccess: ({ token }) => {
      setStationToken(token);
      setLocation("/weight-room");
    },
    onError: (err) => toast.error(err instanceof ApiError && err.message ? err.message : t("Couldn't start the weight room. Try again.")),
  });

  return (
    <Card>
      <CardContent className="space-y-4 p-6">
        <div className="flex items-center gap-2">
          <Tablets className="h-5 w-5 text-primary" />
          <h2 className="text-lg font-semibold">{t("Weight room with a tablet at every rack")}</h2>
        </div>
        <p className="text-sm text-muted-foreground">
          {t("Start practice for a team and you get a code for today. Each rack tablet opens Weight Room Entrance on the sign-in screen and types it. Nobody signs in at a rack. A phone that is already signed in can do the same from its menu.")}
        </p>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <div className="flex-1 space-y-1">
            <Label>{t("Team")}</Label>
            <Select value={teamId} onValueChange={setTeamId}>
              <SelectTrigger data-testid="select-practice-team">
                <SelectValue placeholder={t("Pick a team")} />
              </SelectTrigger>
              <SelectContent>
                {teams.map((team) => (
                  <SelectItem key={team.id} value={String(team.id)}>
                    {team.name} ({team.memberCount})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <Button size="lg" disabled={!teamId || start.isPending} onClick={() => start.mutate()} data-testid="button-start-weight-room">
            {t("Start weight room")}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
