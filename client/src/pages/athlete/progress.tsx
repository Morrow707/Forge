import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { AppShell } from "@/components/app-shell";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { getJson } from "@/lib/queryClient";
import { useAuth } from "@/hooks/use-auth";
import { shareOrDownloadFile, shareOrDownloadBlob } from "@/lib/share-file";
import { renderPrShareCard } from "@/lib/share-card";
import { shareCardBrandFromCache } from "@/lib/share-card";
import { toast } from "sonner";
import { parseISO } from "date-fns";
import {
  Crown,
  CalendarCheck,
  Flame,
  TrendingUp,
  Share2,
  Target,
  Trophy,
  FileDown,
  Sparkles,
  HeartPulse,
} from "lucide-react";
import { average } from "@/lib/wellness-metrics";
import { Link } from "wouter";
import { GoalsPanel } from "@/components/goals-panel";
import { VideoReviewList } from "@/components/video-review-list";
import { AskCoachForReview } from "@/components/ask-coach-for-review";
import { StrengthProfileCard } from "@/components/strength-profile-card";
import { OwnWeighInCard } from "@/components/own-weigh-in-card";
import { WeeklyGoalCard } from "@/components/weekly-goal-card";
import { VideoWorkbenchCard } from "@/components/video-workbench";
import { ReadFailed } from "@/components/read-failed";
import { WeaknessReportPanel } from "@/components/weakness-report-panel";
import { StreakBadges } from "@/components/streak-badge";
import { DigestBanner } from "@/components/digest-banner";
import { TrophyCase, type AthleteTrophyView } from "@/components/trophy-case";
import type { TrophyDefinition } from "@shared/achievements";
import { TrainingHistoryExportDialog } from "@/components/training-history-export-dialog";
import { ExerciseTrendDialog } from "@/components/exercise-trend-dialog";
import { MuscleHeatMap } from "@/components/muscle-heat-map";
import { useIsFreeAgent } from "@/hooks/use-is-free-agent";
import { useSkillsAccess } from "@/hooks/use-skills-access";
import { CameraMetricCaveat } from "@/components/camera-metric-caveat";
import { SkillsTrendsPanel } from "@/components/skills-trends-panel";

import { msg, useT } from "@/i18n";
type ProgressSummary = {
  totalWorkoutsCompleted: number;
  workoutsThisMonth: number;
  currentStreak: number;
  totalCompleted: number;
  recentPRs: {
    exerciseId: number;
    exerciseName: string;
    weight: number;
    unit: string;
    reps: string;
    date: string;
  }[];
};

type WellnessEntry = {
  restingHeartRate: number | null;
  hrv: number | null;
  vo2Max: number | null;
  respiratoryRate: number | null;
  heartRateRecovery: number | null;
};

const RECOVERY_HISTORY_DAYS = 90;

export default function AthleteProgress() {
  const t = useT();
  const { user } = useAuth();
  const [sharingProfile, setSharingProfile] = useState(false);
  const [sharingPrIndex, setSharingPrIndex] = useState<number | null>(null);
  const [trendExercise, setTrendExercise] = useState<{ id: number; name: string } | null>(null);
  const [exportOpen, setExportOpen] = useState(false);
  /* THE HOOK IS TRI-STATE AND ONE BOOLEAN CANNOT BE SAFE IN BOTH POLARITIES (2026-10-24).
   *
   * `useIsFreeAgent` returns `boolean | undefined` and its own doc says callers "should treat
   * [undefined] as 'not yet', not as 'no', so an AI control never flickers into view for a
   * coached athlete during the first load". `=== true` honours that for the `isFreeAgent` reads
   * -- which is what it was written for -- and inverts it for the `!isFreeAgent` ones: while the
   * answer is unknown, `!isFreeAgent` is TRUE, so a Free Agent was shown the coach cards
   * ("Coach reviews", "Ask your coach to check a lift") until /api/athlete/coaches landed. The
   * cards this repo removed in 2026-09-22 on the grounds that they "described something that
   * could not happen" came back for the length of one request.
   *
   * So the two polarities are two names. `coachKnown` is the "not yet" the hook asks for, and a
   * coach-only block takes both: nothing about a coach is drawn until there is an answer. */
  const freeAgentAnswer = useIsFreeAgent();
  const skillsAccess = useSkillsAccess();
  const isFreeAgent = freeAgentAnswer === true;
  const coachKnown = freeAgentAnswer !== undefined;
  const hasCoach = coachKnown && !isFreeAgent;

  async function handleSharePr(
    pr: {
      exerciseName: string;
      weight: number;
      unit: string;
      reps: string;
      date: string;
    },
    index: number,
  ) {
    setSharingPrIndex(index);
    try {
      const blob = await renderPrShareCard({
        brand: shareCardBrandFromCache(),
        athleteName: user?.name ?? "Athlete",
        exerciseName: pr.exerciseName,
        weight: pr.weight,
        unit: pr.unit,
        reps: pr.reps,
        dateLabel: t.date(parseISO(pr.date), { month: "short", day: "numeric", year: "numeric" }),
      });
      await shareOrDownloadBlob(blob, `${pr.exerciseName}-pr.png`, `New PR: ${pr.exerciseName}`);
    } catch {
      toast.error(t("Couldn't generate that share card"));
    } finally {
      setSharingPrIndex(null);
    }
  }

  async function handleShareProfile() {
    setSharingProfile(true);
    try {
      await shareOrDownloadFile(
        "/api/athlete/recruiting-profile.pdf",
        `${user?.name ?? "athlete"}-recruiting-profile.pdf`,
        "My Forge Recruiting Profile",
      );
    } catch {
      toast.error(t("Couldn't generate your recruiting profile"));
    } finally {
      setSharingProfile(false);
    }
  }

  const { data, isLoading, isError, refetch } = useQuery<ProgressSummary>({
    queryKey: ["/api/athlete/progress"],
    queryFn: () => getJson("/api/athlete/progress"),
  });

  const { data: trophies } = useQuery<AthleteTrophyView[]>({
    queryKey: ["/api/athlete/trophies"],
    queryFn: () => getJson("/api/athlete/trophies"),
  });
  const { data: programTrophies } = useQuery<TrophyDefinition[]>({
    queryKey: ["/api/athlete/program-trophies"],
    queryFn: () => getJson("/api/athlete/program-trophies"),
  });

  // Same 90-day window and queryKey as the Recovery & Vitals page (see
  // recovery.tsx) so the two share a react-query cache entry instead of
  // double-fetching. Averages here recompute from this raw data on every
  // render -- there's no stored running total to keep in sync.
  const { data: wellnessHistory } = useQuery<WellnessEntry[]>({
    queryKey: ["/api/athlete/wellness/history", RECOVERY_HISTORY_DAYS],
    queryFn: () => getJson(`/api/athlete/wellness/history?limit=${RECOVERY_HISTORY_DAYS}`),
  });

  return (
    <AppShell
      title={t("My Progress")}
      // On a phone-width screen, two full-text buttons crammed into the same
      // row as the title (AppShell's `actions` slot) squeezed "My Progress"
      // down to an unreadable "M...". They live in `subheader` instead --
      // its own row below the title, same pattern the Library tab strip
      // uses elsewhere -- so the title always renders in full.
      subheader={
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => setExportOpen(true)}>
            <FileDown className="h-4 w-4" />
            {t("Export History")}
          </Button>
          <Button variant="outline" size="sm" onClick={handleShareProfile} disabled={sharingProfile}>
            <Share2 className="h-4 w-4" />
            {t("Share Recruiting Profile")}
          </Button>
        </div>
      }
    >
      <p className="mb-6 text-sm text-muted-foreground">
        {t("A quick look at your own numbers, for the full breakdown (velocity trends, bar path, team rankings), ask your coach.")}
      </p>

      {isLoading ? (
        <div className="h-40 animate-pulse rounded-lg bg-surface" />
      ) : (
        // SPACING BELONGS TO THE COLUMN, NOT TO EACH CARD.
        //
        // Every card here carried its own mb-6, and StrengthProfileCard -- which renders a bare
        // Card, as a shared component should -- carried none, so it sat flush against the card
        // below it while everything else had a gap. Reported as "the spacing is wrong and
        // different on this page". A rule each child has to remember is a rule the next shared
        // component will not know about; a gap owned by the parent applies to whatever is
        // dropped into it.
        <div className="space-y-6">
          <DigestBanner />

          {/* Without this the three tiles below read 0 / 0 / 0 and the PR card says
              "log some sets to start tracking PRs" -- a failed read stated as fact
              about an athlete who may have years of them. The rest of the page is
              backed by its own queries, so it still renders. */}
          {isError && (
            <Card>
              <CardContent className="py-8">
                <ReadFailed what={t("your training summary")} onRetry={() => void refetch()} />
              </CardContent>
            </Card>
          )}

          {/* EVERY CARD THAT NEEDS A COACH IS HIDDEN FROM SOMEONE WHO HAS NONE.
              A Free Agent has no coach by definition, so all three of these described something
              that could not happen: a list that can never fill, a breakdown whose whole purpose
              is sending it to somebody, and a request with no recipient. Reported 2026-09-22 --
              "what the does ask a coach do? What coach? The free agent doesn't have one".
              A coached athlete keeps all three unchanged. */}
          {hasCoach && (
            <>
              {/* Reviews the coach has SHARED. The route returns only those, so nothing here
                  has to filter -- and nothing here can accidentally stop filtering. */}
              <Card>
                <CardContent className="space-y-3 p-5">
                  <p className="font-semibold">{t("Coach reviews")}</p>
                  <VideoReviewList
                    mode="read-only"
                    fetchUrl="/api/athlete/video-reviews"
                    reviewUrl={(id) => `/api/athlete/video-reviews/${id}`}
                    emptyHint={t("When your coach breaks down one of your lifts, it shows up here.")}
                  />
                </CardContent>
              </Card>
            </>
          )}

          {/* WHAT REPLACES THE COACH CARDS FOR A FREE AGENT. They lost three cards that all
              ended at a coach who does not exist; this is the one that ends somewhere real --
              their own footage, their own phone. Gated on the add-on by the server, so it is
              simply absent for anybody without it. */}
          {isFreeAgent && <VideoWorkbenchCard />}

          {/* The athlete's own drill history: sprint times and mechanics numbers, read back.
              Before 2027-01-01 only their coach could see these again. Drawn only on an explicit
              yes from the skills gate, and under the camera caveat: every number here is the
              camera's. */}
          {skillsAccess.allowed === true && (
            <div className="mb-4" data-testid="own-skill-history">
              <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-muted-foreground">{t("Your drill history")}</h2>
              <CameraMetricCaveat dismissible className="mb-3" />
              <SkillsTrendsPanel athleteId="" ownUrl="/api/athlete/skill-session-history" />
            </div>
          )}

          {/* Where each movement sits against athletes the same age. Percentile only, never a
              rank, and never a name -- see getStrengthPercentilesForAthlete. */}
          <StrengthProfileCard fetchUrl="/api/athlete/strength-profile" />

          {/* The athlete's OWN breakdowns of their own lifts. Kept apart from "Coach reviews"
              above on purpose: one list mixing the two would leave an athlete unable to tell
              their own notes from their coach's.

              SHOWN TO A FREE AGENT TOO, SINCE 2026-10-24, BECAUSE THEY CAN ALREADY MAKE THESE.
              This card was inside the `!isFreeAgent` block, on the argument that "the sending is
              the point -- a self-review with nowhere to send it is a feature that stops halfway",
              and that was true when it was written. The Video workbench above (line ~295) is what
              changed it: `VideoWorkbenchCard` passes `subject={{ kind: "self" }}`, video-compare's
              "Save as review" button is drawn for every subject except a guardian, and for a self
              subject it POSTs to /api/athlete/self-reviews -- which is `requireRole("athlete")`
              with no requireFreeAgent, so it succeeds. So a Free Agent on AI Coach + Video could
              save a review, edit it in that one dialog, and never see it again: this list is the
              ONLY surface in the client that renders `mode="self"` (one hit, grep it).

              That is the exact inverse of the bug video-compare's own comment records fixing --
              "both saved-review lists promised something no button could produce" -- and nothing
              said it had happened, because a persisted row and a row that was never saved look
              the same from the screen.

              `canSend` is what keeps the original argument honest: with no coach there is no
              "Send to coach" button in the editor and the empty hint does not promise one. It
              takes `hasCoach`, not `!isFreeAgent`, for the tri-state reason above -- the button
              must not flash while the answer is unknown. The empty HINT may read off
              `isFreeAgent` because both of its sentences are about this athlete's own footage
              and neither offers anything a Free Agent cannot do. */}
          <Card>
            <CardContent className="space-y-3 p-5">
              <p className="font-semibold">{t("Your own reviews")}</p>
              <VideoReviewList
                mode="self"
                fetchUrl="/api/athlete/self-reviews"
                reviewUrl={(id) => `/api/athlete/self-reviews/${id}`}
                canSend={hasCoach}
                emptyHint={
                  isFreeAgent
                    ? t("Break down one of your own lifts from the compare tool above and it will be saved here.")
                    : t("Break down one of your own lifts from the compare tool, then send it to your coach.")
                }
              />
            </CardContent>
          </Card>

          {hasCoach && (
            <>
              {/* The other direction: what the athlete has ASKED for, and whether it came back.
                  A button that fires and forgets would leave them exactly where they started --
                  which is the failure the queue exists for. Still coach-only, and correctly so:
                  unlike the list above, this one has no recipient at all without a coach. */}
              <Card>
                <CardContent className="space-y-3 p-5">
                  <p className="font-semibold">{t("Ask your coach to check a lift")}</p>
                  <AskCoachForReview />
                </CardContent>
              </Card>
            </>
          )}

          <div className="grid gap-4 sm:grid-cols-3">
            <Card>
              <CardContent className="flex items-center gap-4 p-5">
                <div className="flex h-11 w-11 items-center justify-center rounded-md bg-primary/15 text-primary">
                  <CalendarCheck className="h-5 w-5" />
                </div>
                <div>
                  <p className="font-display text-3xl font-bold">
                    {data?.totalWorkoutsCompleted ?? 0}
                  </p>
                  <p className="text-sm text-muted-foreground">{t("Workouts completed all-time")}</p>
                </div>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="flex items-center gap-4 p-5">
                <div className="flex h-11 w-11 items-center justify-center rounded-md bg-primary/15 text-primary">
                  <TrendingUp className="h-5 w-5" />
                </div>
                <div>
                  <p className="font-display text-3xl font-bold">
                    {data?.workoutsThisMonth ?? 0}
                  </p>
                  <p className="text-sm text-muted-foreground">{t("Workouts this month")}</p>
                </div>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="flex items-center gap-4 p-5">
                <div className="flex h-11 w-11 items-center justify-center rounded-md bg-primary/15 text-primary">
                  <Flame className="h-5 w-5" />
                </div>
                <div>
                  <p className="font-display text-3xl font-bold">{data?.currentStreak ?? 0}</p>
                  <p className="text-sm text-muted-foreground">{t("Current streak")}</p>
                </div>
              </CardContent>
            </Card>
          </div>

          {!!(data?.currentStreak || data?.totalCompleted) && (
            <div className="flex flex-wrap gap-2">
              <StreakBadges
                currentStreak={data?.currentStreak ?? 0}
                totalCompleted={data?.totalCompleted ?? 0}
              />
            </div>
          )}

          <Card>
            <CardHeader className="flex flex-row items-start justify-between gap-2">
              <div>
                <CardTitle className="flex items-center gap-2">
                  <Crown className="h-5 w-5 text-primary" />
                  {t("Recent PRs")}
                </CardTitle>
                <CardDescription>
                  {t("Your current best on each lift, most recent first, tap one to see the trend.")}
                </CardDescription>
              </div>
              <Button asChild variant="ghost" size="sm" className="shrink-0">
                <Link href="/athlete/lift-history">{t("View Full History")}</Link>
              </Button>
            </CardHeader>
            <CardContent className="space-y-2">
              {!isError && !data?.recentPRs.length && (
                <div className="py-6 text-center text-sm text-muted-foreground">
                  <p>{t("Log some sets to start tracking PRs.")}</p>
                  <Link href="/athlete/lift-history" className="mt-1 inline-block text-primary underline-offset-2 hover:underline">
                    {t("Used another app before? Bring your history")}
                  </Link>
                </div>
              )}
              {data?.recentPRs.slice(0, 5).map((pr, i) => (
                <div
                  key={i}
                  className="flex items-center gap-1 rounded-md border border-border p-3 transition-colors hover:border-primary/50 hover:bg-surface"
                >
                  <button
                    type="button"
                    onClick={() =>
                      setTrendExercise({ id: pr.exerciseId, name: pr.exerciseName })
                    }
                    className="flex flex-1 items-center justify-between text-left"
                  >
                    <div>
                      <p className="font-semibold">{pr.exerciseName}</p>
                      <p className="text-xs text-muted-foreground">
                        {t.date(parseISO(pr.date), { month: "short", day: "numeric", year: "numeric" })}
                      </p>
                    </div>
                    <p className="font-display text-lg font-bold text-primary">
                      {pr.weight} {pr.unit} × {pr.reps}
                    </p>
                  </button>
                  <Button
                    size="icon"
                    variant="ghost"
                    className="shrink-0"
                    aria-label={t("Share {exerciseName} PR", { exerciseName: t.exercise(pr.exerciseName) })}
                    disabled={sharingPrIndex === i}
                    onClick={() => handleSharePr(pr, i)}
                  >
                    <Share2 className="h-4 w-4" />
                  </Button>
                </div>
              ))}
            </CardContent>
          </Card>

          <div className="mt-4">
            <MuscleHeatMap />
          </div>

          <Card className="mt-4">
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Target className="h-5 w-5 text-primary" />
                {t("Goals")}
              </CardTitle>
              <CardDescription>
                {t("Set a target for a lift or testing metric and track progress toward it.")}
              </CardDescription>
            </CardHeader>
            <CardContent>
              <GoalsPanel
                goalsUrl="/api/athlete/goals"
                exercisesUrl="/api/athlete/exercises-with-history"
                skillExercisesUrl="/api/athlete/skill-exercises-with-history"
                canSuggest={isFreeAgent}
              />
            </CardContent>
          </Card>

          {!!wellnessHistory?.some(
            (w) =>
              w.restingHeartRate != null ||
              w.hrv != null ||
              w.vo2Max != null ||
              w.respiratoryRate != null ||
              w.heartRateRecovery != null,
          ) && (
            <Card className="mt-4">
              <CardHeader className="flex flex-row items-start justify-between gap-2">
                <div>
                  <CardTitle className="flex items-center gap-2">
                    <HeartPulse className="h-5 w-5 text-primary" />
                    {t("Recovery & Vitals")}
                  </CardTitle>
                  <CardDescription>
                    {t("{RECOVERYHISTORYDAYS}-day averages from your synced Apple Health data, recalculated every time you check in.", { RECOVERYHISTORYDAYS: RECOVERY_HISTORY_DAYS })}</CardDescription>
                </div>
                <Button asChild variant="ghost" size="sm" className="shrink-0">
                  <Link href="/athlete/recovery">{t("View Trends")}</Link>
                </Button>
              </CardHeader>
              <CardContent className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
                {(
                  [
                    { key: "restingHeartRate", label: msg("Resting HR"), unit: "bpm", decimals: 0 },
                    { key: "hrv", label: "HRV", unit: "ms", decimals: 0 },
                    { key: "vo2Max", label: "VO2 Max", unit: "", decimals: 1 },
                    { key: "respiratoryRate", label: msg("Resp. Rate"), unit: "br/min", decimals: 1 },
                    { key: "heartRateRecovery", label: "HRR", unit: "bpm", decimals: 0 },
                  ] as const
                ).map((m) => {
                  const avg = average((wellnessHistory ?? []).map((w) => w[m.key]));
                  return (
                    <div key={m.key}>
                      <p className="font-display text-xl font-bold">
                        {avg == null ? "--" : `${avg.toFixed(m.decimals)}${m.unit ? ` ${m.unit}` : ""}`}
                      </p>
                      <p className="text-xs text-muted-foreground">{t(m.label)}</p>
                    </div>
                  );
                })}
              </CardContent>
            </Card>
          )}

          {/* Coach-only feature -- a Free Agent has no coach to read this
              PT/S&C deficit analysis alongside them, so it stays hidden
              entirely until they have one. See the /api/athlete/weakness-reports
              route comment for how visibility ties to the active coach link. */}
          {hasCoach && (
            <Card className="mt-4">
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Sparkles className="h-5 w-5 text-primary" />
                  {t("Weakness Report")}
                </CardTitle>
                <CardDescription>{t("Generated by your coach, ask them for a new one.")}</CardDescription>
              </CardHeader>
              <CardContent>
                <WeaknessReportPanel fetchUrl="/api/athlete/weakness-reports" canGenerate={false} />
              </CardContent>
            </Card>
          )}

          <WeeklyGoalCard />
          {/* The one weigh-in card every role that trains uses (own-weigh-in-card.tsx). */}
          <OwnWeighInCard showHeight />

          {/* Bottom of the page, deliberately -- cool to see, but it's a
              record of what's already been earned, not something the
              athlete needs to check regularly the way the cards above are. */}
          <Card className="mt-4">
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Trophy className="h-5 w-5 text-primary" />
                {t("Trophy Case")}
              </CardTitle>
              <CardDescription>
                {t("Every milestone you've ever unlocked, they stack, and they're yours for good.")}
              </CardDescription>
            </CardHeader>
            <CardContent>
              <TrophyCase trophies={trophies ?? []} programTrophies={programTrophies ?? []} />
            </CardContent>
          </Card>
        </div>
      )}

      <ExerciseTrendDialog
        exercise={trendExercise}
        onOpenChange={(open) => {
          if (!open) setTrendExercise(null);
        }}
      />

      <TrainingHistoryExportDialog
        open={exportOpen}
        onOpenChange={setExportOpen}
        athleteName={user?.name ?? "Athlete"}
        csvUrl="/api/athlete/training-history.csv"
        pdfUrl="/api/athlete/training-history.pdf"
      />
    </AppShell>
  );
}

