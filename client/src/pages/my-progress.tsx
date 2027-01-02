import { Link } from "wouter";
import { AppShell } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { OwnWeighInCard } from "@/components/own-weigh-in-card";
import { WeeklyGoalCard } from "@/components/weekly-goal-card";
import { useAuth } from "@/hooks/use-auth";
import { ownTrainingCalendarRoute } from "@shared/own-training-routes";
import { CalendarDays } from "lucide-react";
import { OwnWeightRequired } from "@/components/own-weight-required";
import { useT } from "@/i18n";

/**
 * A coach's or an admin's own progress: the things an account records about its OWN training.
 * An athlete has had this at /athlete/progress; a coach or admin who trains had a calendar and a
 * workout day and nowhere to log a body weight. One page for both roles, routed per role in
 * App.tsx (/coach/my/progress, /admin/my/progress).
 */
export default function MyProgress() {
  const t = useT();
  const { user } = useAuth();
  return (
    <AppShell
      title={t("My Progress")}
      actions={
        <Button asChild variant="outline" size="sm">
          <Link href={ownTrainingCalendarRoute(user?.role ?? "coach")}>
            <CalendarDays className="h-4 w-4" />
            {t("My Calendar")}
          </Link>
        </Button>
      }
    >
      <OwnWeightRequired />
      <WeeklyGoalCard />
      <OwnWeighInCard showHeight={false} />
    </AppShell>
  );
}
