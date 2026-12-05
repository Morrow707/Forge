import { format } from "date-fns";
import { msg, useT, type T } from "@/i18n";
import { TranslatableText } from "@/components/translatable-text";
import { LanguageFlipButton } from "@/components/language-flip-button";
import { cn } from "@/lib/utils";
import { useEffect, useState } from "react";
import { Link } from "wouter";
import type { ConsentSummaryRow } from "@shared/consent-catalog";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/hooks/use-auth";
import { getJson, apiRequest, ApiError, resolveApiUrl } from "@/lib/queryClient";
import { computeBrandingStyle, ensureBrandFontLoaded, type EffectiveBranding } from "@/lib/branding-style";
import { POWERED_BY_FORGE_LABEL } from "@/lib/branding-copy";
import { useBrandVarsOnRoot } from "@/hooks/use-brand-vars-on-root";
import { toast } from "sonner";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { NotificationBell } from "@/components/notification-bell";
import { GuardianCoachMessagesCard } from "@/components/guardian-coach-messages-card";
import { GuardianWeeklySummaryCard } from "@/components/guardian-weekly-summary-card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ForgeMark } from "@/components/forge-mark";
import {
  LogOut,
  CheckCircle2,
  ShieldCheck,
  Circle,
  Video,
  VideoOff,
  UserCircle,
  KeyRound,
  MonitorSmartphone,
  Trash2,
  Flag,
  FileCheck2,
  MessagesSquare,
  ScanLine,
} from "lucide-react";
import { AccountSettingsDialog } from "@/components/account-settings-dialog";
import { ChangePasswordDialog } from "@/components/change-password-dialog";
import { ActiveSessionsDialog } from "@/components/active-sessions-dialog";
import { DeleteAccountDialog } from "@/components/delete-account-dialog";
import { ReportProblemDialog } from "@/components/report-problem-dialog";
import { localIsoDate } from "@/lib/local-date";
import { ReadFailed } from "@/components/read-failed";
import { PasswordInput } from "@/components/ui/password-input";
import { AthleteDeviceData } from "@/components/athlete-device-data";
import { derivePrivacyTier } from "@shared/privacy-tiers";

const isAdultDob = (dob: string) => derivePrivacyTier(dob) === "tier3_adult_18plus";

/** A date as this page has always printed it in English, and in the reader's locale otherwise. */
function dayLabel(t: T, date: Date, englishPattern: string, options: Intl.DateTimeFormatOptions): string {
  return t.language === "en" ? format(date, englishPattern) : t.date(date, options);
}

type GuardianAthlete = {
  id: number;
  name: string;
  email: string;
  sport: string | null;
  position: string | null;
  gender: string | null;
  heightIn: number | null;
  bodyWeightLbs: number | null;
  seasonPhase: string | null;
  trainingStylePreference: string | null;
  trackingOptOut: boolean | null;
  dateOfBirth?: string | null;
};

type CalendarEntry = {
  kind: string;
  date: string;
  title: string;
  programName: string;
  isRestDay: boolean;
  completed: boolean;
};

type AthleteVideo = {
  source: "set" | "skill" | "comment" | "skillComment";
  id: number;
  label: string;
  date: string;
  videoUrl: string;
};

type RemovalRequest = {
  id: number;
  source: string;
  sourceId: number;
  label: string;
  reason: string | null;
  status: "open" | "approved" | "denied";
  createdAt: string;
  resolutionNote: string | null;
};

type ProgressSummary = {
  totalWorkoutsCompleted: number;
  workoutsThisMonth: number;
  last7DaysCompleted: number;
  recentPRs: { exerciseName: string; weight: number | null; reps: number | null; date: string }[];
};

type GuardianGoal = {
  id: number;
  type: "exercise" | "testing" | "skill";
  exerciseName: string | null;
  skillExerciseName: string | null;
  testingMetric: string | null;
  targetValue: number;
  targetUnit: string;
  targetDate: string | null;
  currentValue: number | null;
  achieved: boolean;
  achievedAt: string | null;
};

type GuardianWellnessEntry = {
  date: string;
  sleepHours: number;
  soreness: number;
  stress: number;
  hydration: number;
  mentalFocus: number;
};

type GuardianInjury = {
  id: number;
  bodyPart: string;
  bodyRegion: string | null;
  occurredOn: string;
  description: string | null;
  resolved: boolean;
  resolvedOn: string | null;
};

type GuardianNutritionTargets = {
  caloriesKcal: number | null;
  proteinG: number | null;
  carbsG: number | null;
  fatG: number | null;
  fiberG: number | null;
  waterOz: number | null;
};

type GuardianFoodLog = {
  entries: { id: number; description: string; meal: string | null; caloriesKcal: number | null }[];
  totals: { caloriesKcal: number; proteinG: number; carbsG: number; fatG: number; fiberG: number };
  waterOz: number;
};

function rangeLast14Days() {
  const end = new Date();
  const start = new Date();
  start.setDate(start.getDate() - 13);
  const fmt = (d: Date) => localIsoDate(d);
  return { start: fmt(start), end: fmt(end) };
}

/** Read-mostly landing page for a guardian account -- see server/routes.ts's
 * "Guardian dashboard" section for the routes this calls. No route here
 * lets a guardian log a workout, upload a video, or post a comment; the
 * profile form below only touches the same information fields a coach can
 * edit (updateProfileSchema), never training content.
 *
 * A guardian account can be linked to more than one athlete (siblings on
 * Forge), so this page fetches the whole list up front and switches the
 * detail queries below by whichever athleteId is currently selected. */
export default function GuardianDashboardPage() {
  const { user, logoutMutation } = useAuth();
  const t = useT();
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [accountSettingsOpen, setAccountSettingsOpen] = useState(false);
  const [changePasswordOpen, setChangePasswordOpen] = useState(false);
  const [activeSessionsOpen, setActiveSessionsOpen] = useState(false);
  const [reportProblemOpen, setReportProblemOpen] = useState(false);
  const [deleteAccountOpen, setDeleteAccountOpen] = useState(false);
  const qc = useQueryClient();
  const [activeId, setActiveId] = useState<number | null>(null);
  // A parent wears the colors of their child's program (storage.getEffectiveBrandingForUser's
  // guardian branch), on this page and its pop-ups, with the program's mark in the header.
  const { data: branding } = useQuery<EffectiveBranding | null>({
    queryKey: ["/api/branding/me"],
    queryFn: () => getJson("/api/branding/me"),
  });
  const brandingStyle = computeBrandingStyle(branding ?? null);
  useBrandVarsOnRoot(brandingStyle);
  useEffect(() => ensureBrandFontLoaded(branding?.brandExtras?.bodyFont, "body"), [branding?.brandExtras?.bodyFont]);
  const programWordmark = branding?.brandExtras?.wordmarkUrl ?? null;
  const programLogo = branding?.brandLogoUrl ?? null;
  const programName = branding?.brandTeamName ?? null;

  const {
    data: athletes,
    isLoading: athletesLoading,
    isError: athletesFailed,
    refetch: refetchAthletes,
  } = useQuery<GuardianAthlete[]>({
    queryKey: ["/api/guardian/athletes"],
    queryFn: () => getJson("/api/guardian/athletes"),
  });

  useEffect(() => {
    if (!athletes || athletes.length === 0) return;
    if (activeId != null && athletes.some((a) => a.id === activeId)) return;
    setActiveId(athletes[0].id);
  }, [athletes, activeId]);

  const athlete = athletes?.find((a) => a.id === activeId) ?? null;

  const { start, end } = rangeLast14Days();
  const { data: entries } = useQuery<CalendarEntry[]>({
    queryKey: ["/api/guardian/athletes", activeId, "calendar", start, end],
    queryFn: () => getJson(`/api/guardian/athletes/${activeId}/calendar?start=${start}&end=${end}`),
    enabled: activeId != null,
  });

  const { data: progress } = useQuery<ProgressSummary>({
    queryKey: ["/api/guardian/athletes", activeId, "progress"],
    queryFn: () => getJson(`/api/guardian/athletes/${activeId}/progress`),
    enabled: activeId != null,
  });

  const {
    data: videos,
    isError: videosFailed,
    refetch: refetchVideos,
  } = useQuery<AthleteVideo[]>({
    queryKey: ["/api/guardian/athletes", activeId, "videos"],
    queryFn: () => getJson(`/api/guardian/athletes/${activeId}/videos`),
    enabled: activeId != null,
  });

  // Five guardianRead routes that existed, fully authorization-checked, with nothing
  // in the app calling them. The server's own comment says the point: "the thing a
  // parent opens the app to check was the thing they could not reach".
  const { data: goals = [] } = useQuery<GuardianGoal[]>({
    queryKey: ["/api/guardian/athletes", activeId, "goals"],
    queryFn: () => getJson(`/api/guardian/athletes/${activeId}/goals`),
    enabled: activeId != null,
  });

  const { data: wellness = [] } = useQuery<GuardianWellnessEntry[]>({
    queryKey: ["/api/guardian/athletes", activeId, "wellness-history"],
    queryFn: () => getJson(`/api/guardian/athletes/${activeId}/wellness/history`),
    enabled: activeId != null,
  });

  const { data: injuries = [] } = useQuery<GuardianInjury[]>({
    queryKey: ["/api/guardian/athletes", activeId, "injury-history"],
    queryFn: () => getJson(`/api/guardian/athletes/${activeId}/injury-history`),
    enabled: activeId != null,
  });

  const { data: nutritionTargets } = useQuery<GuardianNutritionTargets | null>({
    queryKey: ["/api/guardian/athletes", activeId, "nutrition"],
    queryFn: () => getJson(`/api/guardian/athletes/${activeId}/nutrition`),
    enabled: activeId != null,
  });

  const { data: foodLog } = useQuery<GuardianFoodLog>({
    queryKey: ["/api/guardian/athletes", activeId, "food-log"],
    queryFn: () => getJson(`/api/guardian/athletes/${activeId}/food-log`),
    enabled: activeId != null,
  });

  const { data: removalRequests } = useQuery<RemovalRequest[]>({
    queryKey: ["/api/guardian/athletes", activeId, "removal-requests"],
    queryFn: () => getJson(`/api/guardian/athletes/${activeId}/removal-requests`),
    enabled: activeId != null,
  });

  // The only thing a guardian can start that changes the athlete's record,
  // and it is a request -- an admin decides, and only an admin deletes.
  const requestRemoval = useMutation({
    mutationFn: async (video: AthleteVideo) => {
      await apiRequest("POST", `/api/guardian/athletes/${activeId}/removal-requests`, {
        source: video.source,
        sourceId: video.id,
      });
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/guardian/athletes", activeId, "removal-requests"] });
      toast.success(t("We've passed that on. You'll see it below until it's answered."));
    },
    onError: (err: ApiError) => toast.error(err.message ? t(err.message) : t("Couldn't send that request")),
  });

  const trackingMutation = useMutation({
    mutationFn: async (trackingOptOut: boolean) => {
      const res = await apiRequest("PATCH", `/api/guardian/athletes/${activeId}/tracking-opt-out`, {
        trackingOptOut,
      });
      return (await res.json()) as { trackingOptOut: boolean };
    },
    onSuccess: (result) => {
      qc.setQueryData<GuardianAthlete[] | undefined>(["/api/guardian/athletes"], (prev) =>
        prev?.map((a) => (a.id === activeId ? { ...a, trackingOptOut: result.trackingOptOut } : a)),
      );
      toast.success(
        result.trackingOptOut ? t("Camera tracking turned off") : t("Camera tracking turned back on"),
      );
    },
    onError: (err: ApiError) => toast.error(err.message ? t(err.message) : t("Could not update")),
  });

  function switchAthlete(id: number) {
    setActiveId(id);
  }

  const recent = (entries ?? []).filter((e) => !e.isRestDay).slice().reverse();

  return (
    <div className="min-h-screen bg-background" style={brandingStyle}>
      {/* capacitor.config.ts sets ios.contentInset: "never", so every page root
          has to push itself below the notch in CSS -- AppShell and the login/
          signup pages all do. This page renders its own header instead of
          AppShell's, and had no inset, so on device the Forge mark and the
          sign-out button sat under the Dynamic Island. */}
      <header
        className="flex items-center justify-between border-b border-border px-4 py-3"
        style={{ paddingTop: "max(0.75rem, env(safe-area-inset-top))" }}
      >
        <div className="flex min-w-0 items-center gap-2">
          {programWordmark ? (
            <img src={resolveApiUrl(programWordmark)} alt={programName || t("Team")} className="h-8 max-w-[12rem] object-contain" />
          ) : (
            <>
              {programLogo ? (
                <img src={resolveApiUrl(programLogo)} alt="" className="h-7 w-7 rounded object-contain" />
              ) : (
                <ForgeMark className="h-7 w-7" />
              )}
              <span className="truncate font-display text-lg font-extrabold uppercase tracking-wider">{programName || "Forge"}</span>
            </>
          )}
          {(programName || programWordmark) && (
            <span className="hidden text-[10px] font-semibold uppercase tracking-wide text-muted-foreground sm:inline">
              {POWERED_BY_FORGE_LABEL}
            </span>
          )}
        </div>
        {/* A guardian only ever renders this page -- every other ProtectedRoute
            redirects them here -- and it does not use AppShell, which is where
            the account menu lives for every other role. So a guardian had no way
            to change their password, see or revoke their active sessions, report
            a problem, or delete their account: the routes all accept them
            (requireAuth), only the doors were missing. */}
        <div className="flex items-center gap-1.5">
          {/* AND THE BELL WAS THE DOOR THAT PASS MISSED. Same sentence as the comment above,
              one control over: `GET /api/notifications` and its unread count are plain
              `requireAuth` (routes.ts), so every notification Forge writes to a role-"guardian"
              account was being stored and shown to nobody -- the bell in AppShell is rendered
              for `coach | athlete | admin` only, and a guardian never renders AppShell.

              What that cost, and it is not hypothetical: `storage.requestDocuments` writes a
              `documents_requested` row to each linked guardian and then tries the email. When
              the email cannot go -- no address on the guardian row, Resend unconfigured, or the
              send failed on a mistyped address -- it returns `delivery: "in_app_only"` and the
              coach's toast reads "the email couldn't be sent", which asserts a delivery that
              reached nobody. So the coach stops chasing, and the parent is never told their
              child's medical clearance and participation waiver are missing -- the two documents
              that gate whether a 13-year-old may train.
              A previous pass had already fixed that notification's LINK to point at the child's
              page rather than the guardian's own empty checklist (see its comment in
              storage.ts), which is the same fix being made a third time in a third layer.

              The same reasoning as the account menu applies to every other notice a guardian can
              receive -- the terms re-acceptance, a consent request -- which is why this is the
              bell itself rather than a documents-specific banner. */}
          {/* The one-tap language flip (client/src/i18n/README.md): this header is not AppShell's. */}
          <LanguageFlipButton />
          <NotificationBell />
          <div className="relative">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setAccountMenuOpen((v) => !v)}
              aria-expanded={accountMenuOpen}
              aria-label={t("Account")}
              className="gap-1.5"
            >
              <UserCircle className="h-4 w-4" />
              {t("Account")}
            </Button>
            {accountMenuOpen && (
              <div className="absolute right-0 z-50 mt-1 w-60 overflow-hidden rounded-md border border-border bg-surface-elevated shadow-lg">
                {(
                  [
                    { label: msg("Account settings"), icon: UserCircle, open: setAccountSettingsOpen },
                    { label: msg("Change password"), icon: KeyRound, open: setChangePasswordOpen },
                    { label: msg("Active sessions"), icon: MonitorSmartphone, open: setActiveSessionsOpen },
                    { label: msg("Report a problem"), icon: Flag, open: setReportProblemOpen },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.label}
                    type="button"
                    onClick={() => {
                      setAccountMenuOpen(false);
                      item.open(true);
                    }}
                    className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-foreground hover:bg-muted"
                  >
                    <item.icon className="h-4 w-4 text-muted-foreground" />
                    {t(item.label)}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => {
                    setAccountMenuOpen(false);
                    setDeleteAccountOpen(true);
                  }}
                  className="flex w-full items-center gap-2 border-t border-border px-3 py-2 text-left text-sm text-destructive hover:bg-muted"
                >
                  <Trash2 className="h-4 w-4" />
                  {t("Delete account")}
                </button>
              </div>
            )}
          </div>
          <Button variant="ghost" size="sm" onClick={() => logoutMutation.mutate()} className="gap-1.5">
            <LogOut className="h-4 w-4" />
            {t("Log out")}
          </Button>
        </div>
      </header>

      <main className="mx-auto max-w-2xl space-y-4 p-4">
        <ResearchReConsent />
      <ResearchConsentRequests />
        <TermsReacceptanceRequests />
        {athletesFailed ? (
          <ReadFailed what={t("your athletes")} onRetry={() => void refetchAthletes()} />
        ) : athletesLoading || !athletes ? (
          <p className="text-sm text-muted-foreground">{t("Loading…")}</p>
        ) : athletes.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("No athlete linked to this account.")}</p>
        ) : (
          <>
            {athletes.length > 1 && (
              <Tabs value={String(activeId ?? "")} onValueChange={(v) => switchAthlete(Number(v))}>
                <TabsList className="w-full">
                  {athletes.map((a) => (
                    <TabsTrigger key={a.id} value={String(a.id)} className="flex-1">
                      {a.name}
                    </TabsTrigger>
                  ))}
                </TabsList>
              </Tabs>
            )}

            {!athlete ? null : (
              <>
                <Card>
                  <CardHeader className="flex-row items-center justify-between space-y-0">
                    <div>
                      <CardTitle>{athlete.name}</CardTitle>
                      <CardDescription>
                        {athlete.sport || t("No sport set")}
                        {athlete.position ? ` · ${athlete.position}` : ""}
                      </CardDescription>
                    </div>
                  </CardHeader>
                  <CardContent>
                      <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
                        <dt className="text-muted-foreground">{t("Height")}</dt>
                        <dd>{athlete.heightIn ? t("{value} in", { value: athlete.heightIn }) : "—"}</dd>
                        <dt className="text-muted-foreground">{t("Weight")}</dt>
                        <dd>{athlete.bodyWeightLbs ? t("{value} lbs", { value: athlete.bodyWeightLbs }) : "—"}</dd>
                        <dt className="text-muted-foreground">{t("Season phase")}</dt>
                        <dd>{athlete.seasonPhase ? t(athlete.seasonPhase.replace(/_/g, " ")) : "—"}</dd>
                      </dl>
                  </CardContent>
                </Card>

                <GuardianParentalVerificationCard athleteId={athlete.id} athleteName={athlete.name} />
                <GuardianAgreementsCard athleteId={athlete.id} athleteName={athlete.name} />
                <GuardianCoachConversationsCard athleteId={athlete.id} athleteName={athlete.name} />
                <GuardianCoachMessagesCard athleteId={athlete.id} athleteName={athlete.name} />
                {athlete.dateOfBirth && !isAdultDob(athlete.dateOfBirth) && (
                  <AthleteDeviceData athleteId={athlete.id} url={`/api/guardian/athletes/${athlete.id}/device-readings`} />
                )}
                <GuardianWeeklySummaryCard athleteId={athlete.id} athleteName={athlete.name} />
                <GuardianBiometricConsentCard athleteId={athlete.id} athleteName={athlete.name} />

                <Card>
                  <CardHeader>
                    <CardTitle className="text-base">{t("Camera tracking")}</CardTitle>
                    <CardDescription>
                      {athlete.trackingOptOut
                        ? t("Off, no new tracked video, bar speed, jump height, or swing/sprint mechanics are being recorded for {name}.", { name: athlete.name })
                        : t("{name} can use Forge's camera-tracking features during workouts.", { name: athlete.name })}
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="flex items-center justify-between gap-3">
                    <p className="text-sm text-muted-foreground">
                      {t("This only affects future collection, it doesn't delete anything already recorded, and doesn't affect the rest of {name}'s account.", { name: athlete.name })}
                    </p>
                    <Button
                      variant={athlete.trackingOptOut ? "outline" : "secondary"}
                      size="sm"
                      className="shrink-0 gap-1.5"
                      disabled={trackingMutation.isPending}
                      onClick={() => trackingMutation.mutate(!athlete.trackingOptOut)}
                    >
                      {athlete.trackingOptOut ? (
                        <Video className="h-4 w-4" />
                      ) : (
                        <VideoOff className="h-4 w-4" />
                      )}
                      {trackingMutation.isPending
                        ? t("Saving…")
                        : athlete.trackingOptOut
                          ? t("Turn back on")
                          : t("Turn off")}
                    </Button>
                  </CardContent>
                </Card>

                <GuardianWithdrawCard
                  athleteId={athlete.id}
                  athleteName={athlete.name}
                  onAthleteGone={() => {
                    setActiveId(null);
                    qc.invalidateQueries({ queryKey: ["/api/guardian/athletes"] });
                  }}
                />

                <Card>
                  <CardHeader>
                    <CardTitle className="text-base">{t("Recent training")}</CardTitle>
                    <CardDescription>{t("Last 14 days, view only.")}</CardDescription>
                  </CardHeader>
                  <CardContent>
                    {recent.length === 0 ? (
                      <p className="text-sm text-muted-foreground">{t("Nothing logged in this window yet.")}</p>
                    ) : (
                      <ul className="space-y-2">
                        {recent.map((e, i) => (
                          <li
                            key={`${e.date}-${i}`}
                            className="flex items-center justify-between rounded-md border border-border px-3 py-2 text-sm"
                          >
                            <div className="flex items-center gap-2">
                              {e.completed ? (
                                <CheckCircle2 className="h-4 w-4 text-success" />
                              ) : (
                                <Circle className="h-4 w-4 text-muted-foreground" />
                              )}
                              <span className="font-medium">{e.title}</span>
                              <span className="text-muted-foreground">{e.programName}</span>
                            </div>
                            <Badge variant="outline">{e.date}</Badge>
                          </li>
                        ))}
                      </ul>
                    )}
                  </CardContent>
                </Card>

                {/* Videos, and the one request a guardian can make about them.
                    Listing them is what makes the request specific: a parent
                    picks the clip rather than describing it. */}
                <Card>
                  <CardHeader>
                    <CardTitle className="text-base">{t("Training")}</CardTitle>
                    <CardDescription>{t("How much {name} is actually doing.", { name: athlete.name })}</CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    <dl className="grid grid-cols-3 gap-3 text-sm">
                      <div>
                        <dt className="text-muted-foreground">{t("All time")}</dt>
                        <dd className="font-display text-xl font-bold">
                          {progress?.totalWorkoutsCompleted ?? "—"}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-muted-foreground">{t("This month")}</dt>
                        <dd className="font-display text-xl font-bold">
                          {progress?.workoutsThisMonth ?? "—"}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-muted-foreground">{t("Last 7 days")}</dt>
                        <dd className="font-display text-xl font-bold">
                          {progress?.last7DaysCompleted ?? "—"}
                        </dd>
                      </div>
                    </dl>
                    {(progress?.recentPRs ?? []).length > 0 && (
                      <div className="space-y-1.5">
                        <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                          {t("Recent personal records")}
                        </p>
                        <ul className="space-y-1">
                          {(progress?.recentPRs ?? []).slice(0, 5).map((pr, i) => (
                            <li key={i} className="flex justify-between gap-3 text-sm">
                              <span className="truncate">{t.exercise(pr.exerciseName)}</span>
                              <span className="shrink-0 text-muted-foreground">
                                {pr.weight ? t("{value} lbs", { value: pr.weight }) : ""}
                                {pr.reps ? ` x ${pr.reps}` : ""}
                              </span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </CardContent>
                </Card>

                {/* Goals, wellness, injuries and nutrition. Five guardianRead routes
                    existed for these and nothing called them, so a parent could see a
                    calendar and a video list and not one lift, meal, check-in or
                    injury -- the server's own comment calls that out as "the thing a
                    parent opens the app to check". Each card renders only when there is
                    something in it, so a quiet week does not fill the page with empty
                    boxes. */}
                {goals.length > 0 && (
                  <Card>
                    <CardHeader>
                      <CardTitle className="text-base">{t("Goals")}</CardTitle>
                      <CardDescription>
                        {t("What {name} is working towards, and where they are now.", { name: athlete.name })}
                      </CardDescription>
                    </CardHeader>
                    <CardContent className="space-y-2">
                      {goals.map((g) => (
                        <div
                          key={g.id}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border px-2.5 py-2 text-sm"
                        >
                          <span className="font-semibold">
                            {g.exerciseName ? t.exercise(g.exerciseName) : g.skillExerciseName ? t.exercise(g.skillExerciseName) : g.testingMetric ?? t("Goal")}
                          </span>
                          <span className="text-xs text-muted-foreground">
                            {g.currentValue != null ? `${g.currentValue} / ` : ""}
                            {g.targetValue} {g.targetUnit}
                            {g.achieved ? t(" · done") : ""}
                          </span>
                        </div>
                      ))}
                    </CardContent>
                  </Card>
                )}

                {wellness.length > 0 && (
                  <Card>
                    <CardHeader>
                      <CardTitle className="text-base">{t("Daily check-ins")}</CardTitle>
                      <CardDescription>
                        {t("What {name} reported about sleep, soreness and stress. Their own words about how they feel, not a measurement.", { name: athlete.name })}
                      </CardDescription>
                    </CardHeader>
                    <CardContent className="space-y-1.5">
                      {wellness.slice(0, 10).map((w) => (
                        <div
                          key={w.date}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border px-2.5 py-1.5 text-xs"
                        >
                          <span className="font-semibold">
                            {dayLabel(t, new Date(`${w.date}T00:00:00`), "EEE d MMM", { weekday: "short", day: "numeric", month: "short" })}
                          </span>
                          <span className="text-muted-foreground">
                            {t("{sleep}h sleep · soreness {soreness}/5 · stress {stress}/5", { sleep: w.sleepHours, soreness: w.soreness, stress: w.stress })}
                          </span>
                        </div>
                      ))}
                    </CardContent>
                  </Card>
                )}

                {injuries.length > 0 && (
                  <Card>
                    <CardHeader>
                      <CardTitle className="text-base">{t("Injuries")}</CardTitle>
                      <CardDescription>
                        {t("Everything on {name}'s record, open or resolved.", { name: athlete.name })}
                      </CardDescription>
                    </CardHeader>
                    <CardContent className="space-y-2">
                      {injuries.map((i) => (
                        <div
                          key={i.id}
                          className={cn(
                            "rounded-md border px-2.5 py-2 text-sm",
                            i.resolved ? "border-border" : "border-destructive/50 bg-destructive/5",
                          )}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <TranslatableText as="span" text={i.bodyPart} className="font-semibold capitalize" />
                            <span className="text-xs text-muted-foreground">
                              {dayLabel(t, new Date(`${i.occurredOn}T00:00:00`), "d MMM yyyy", { day: "numeric", month: "short", year: "numeric" })}
                              {i.resolved
                                ? i.resolvedOn
                                  ? t(" · resolved {date}", { date: dayLabel(t, new Date(`${i.resolvedOn}T00:00:00`), "d MMM", { day: "numeric", month: "short" }) })
                                  : t(" · resolved")
                                : t(" · still open")}
                            </span>
                          </div>
                          {i.description && (
                            <TranslatableText text={i.description} className="mt-0.5 text-xs text-muted-foreground" />
                          )}
                        </div>
                      ))}
                    </CardContent>
                  </Card>
                )}

                {(nutritionTargets || (foodLog?.entries.length ?? 0) > 0) && (
                  <Card>
                    <CardHeader>
                      <CardTitle className="text-base">{t("Eating and drinking")}</CardTitle>
                      <CardDescription>
                        {t("Today's log against whatever targets are set. Forge is not a nutritionist, targets are guidance, and the log is only what {name} wrote down.", { name: athlete.name })}
                      </CardDescription>
                    </CardHeader>
                    <CardContent className="space-y-2 text-sm">
                      {foodLog && (
                        <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs sm:grid-cols-3">
                          <NutritionStat
                            label={t("Calories")}
                            value={Math.round(foodLog.totals.caloriesKcal)}
                            target={nutritionTargets?.caloriesKcal ?? null}
                          />
                          <NutritionStat
                            label={t("Protein (g)")}
                            value={Math.round(foodLog.totals.proteinG)}
                            target={nutritionTargets?.proteinG ?? null}
                          />
                          <NutritionStat
                            label={t("Carbs (g)")}
                            value={Math.round(foodLog.totals.carbsG)}
                            target={nutritionTargets?.carbsG ?? null}
                          />
                          <NutritionStat
                            label={t("Fat (g)")}
                            value={Math.round(foodLog.totals.fatG)}
                            target={nutritionTargets?.fatG ?? null}
                          />
                          <NutritionStat
                            label={t("Fiber (g)")}
                            value={Math.round(foodLog.totals.fiberG)}
                            target={nutritionTargets?.fiberG ?? null}
                          />
                          <NutritionStat
                            label={t("Water (oz)")}
                            value={Math.round(foodLog.waterOz)}
                            target={nutritionTargets?.waterOz ?? null}
                          />
                        </div>
                      )}
                      {(foodLog?.entries.length ?? 0) > 0 && (
                        <ul className="space-y-1 border-t border-border pt-2 text-xs text-muted-foreground">
                          {foodLog!.entries.map((e) => (
                            <li key={e.id} className="flex justify-between gap-2">
                              <span className="truncate">{e.description}</span>
                              <span className="shrink-0 tabular-nums">
                                {e.caloriesKcal != null ? t("{value} kcal", { value: Math.round(e.caloriesKcal) }) : ""}
                              </span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </CardContent>
                  </Card>
                )}

                <Card>
                  <CardHeader>
                    <CardTitle className="text-base">{t("Videos")}</CardTitle>
                    <CardDescription>
                      {t("Every video on {name}'s record. You can ask us to take one down, we'll review it and remove it. You can't delete it yourself, and neither can anyone else on the account without us seeing the request.", { name: athlete.name })}
                    </CardDescription>
                  </CardHeader>
                  <CardContent>
                    {videosFailed ? (
                      // Never "no videos" on a failed load. This card promises every video on
                      // the athlete's record, and an empty list is the answer a parent would
                      // act on -- so a request that did not arrive has to say so.
                      <ReadFailed what={t("this list")} onRetry={() => void refetchVideos()} />
                    ) : !videos ? (
                      <p className="text-sm text-muted-foreground">{t("Loading…")}</p>
                    ) : videos.length === 0 ? (
                      <p className="text-sm text-muted-foreground">
                        {t("No videos have been recorded for {name}.", { name: athlete.name })}
                      </p>
                    ) : (
                      <ul className="space-y-2">
                        {videos.map((v) => {
                          const pending = (removalRequests ?? []).some(
                            (r) =>
                              r.status === "open" && r.source === v.source && r.sourceId === v.id,
                          );
                          return (
                            <li
                              key={`${v.source}-${v.id}`}
                              className="flex items-center justify-between gap-3 rounded-md border border-border px-3 py-2 text-sm"
                            >
                              <div className="min-w-0">
                                <p className="truncate font-medium">{v.label}</p>
                                <p className="text-xs text-muted-foreground">{v.date}</p>
                              </div>
                              <Button
                                variant="outline"
                                size="sm"
                                className="shrink-0"
                                disabled={pending || requestRemoval.isPending}
                                onClick={() => requestRemoval.mutate(v)}
                              >
                                {pending ? t("Requested") : t("Request removal")}
                              </Button>
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </CardContent>
                </Card>

                {(removalRequests ?? []).length > 0 && (
                  <Card>
                    <CardHeader>
                      <CardTitle className="text-base">{t("Your removal requests")}</CardTitle>
                      <CardDescription>{t("What you've asked for, and what came of it.")}</CardDescription>
                    </CardHeader>
                    <CardContent>
                      <ul className="space-y-2">
                        {(removalRequests ?? []).map((r) => (
                          <li
                            key={r.id}
                            className="rounded-md border border-border px-3 py-2 text-sm"
                          >
                            <div className="flex items-center justify-between gap-3">
                              <span className="truncate font-medium">{r.label}</span>
                              <Badge
                                variant={r.status === "approved" ? "default" : "outline"}
                                className="shrink-0"
                              >
                                {r.status === "open"
                                  ? t("Waiting on us")
                                  : r.status === "approved"
                                    ? t("Removed")
                                    : t("Not removed")}
                              </Badge>
                            </div>
                            {r.resolutionNote && (
                              <p className="mt-1 text-xs text-muted-foreground">
                                {r.resolutionNote}
                              </p>
                            )}
                          </li>
                        ))}
                      </ul>
                    </CardContent>
                  </Card>
                )}
              </>
            )}
          </>
        )}
      </main>
      {user && (
        <AccountSettingsDialog
          user={user}
          open={accountSettingsOpen}
          onOpenChange={setAccountSettingsOpen}
        />
      )}
      <ChangePasswordDialog open={changePasswordOpen} onOpenChange={setChangePasswordOpen} />
      <ActiveSessionsDialog open={activeSessionsOpen} onOpenChange={setActiveSessionsOpen} />
      <ReportProblemDialog open={reportProblemOpen} onOpenChange={setReportProblemOpen} />
      <DeleteAccountDialog open={deleteAccountOpen} onOpenChange={setDeleteAccountOpen} />
    </div>
  );
}

/** RE-CONSENT AFTER A CHANGE TO THE TERMS.
 *
 * Distinct from ResearchConsentRequests below, which answers an ask the MINOR made. Nobody asked
 * for this one: the wording of the consent changed after the guardian said yes, so the agreement
 * on file is narrower than what Forge now does, and the guardian is being shown the difference
 * and asked again. It is their decision to re-make, not a request to approve, so it needs no
 * request row and the minor is not involved in raising it.
 *
 * Until they answer, the narrower agreement is what applies -- deleting the account still removes
 * that athlete from everything. That is why this informs rather than blocks: there is no unsafe
 * state to prevent, and a consent somebody was cornered into giving is worth less than one they
 * chose to give.
 */
function ResearchReConsent() {
  const t = useT();
  const qc = useQueryClient();
  const { data: athletes = [], isError, refetch } = useQuery<
    { athleteId: number; athleteName: string | null; grantedAt: string | null }[]
  >({ queryKey: ["/api/guardian/research-re-consent"] });

  const answer = useMutation({
    mutationFn: async (input: { athleteId: number; granted: boolean }) => {
      await apiRequest("POST", "/api/guardian/research-re-consent", input);
    },
    onSuccess: (_d, input) => {
      qc.invalidateQueries({ queryKey: ["/api/guardian/research-re-consent"] });
      toast.success(input.granted ? t("Recorded, thank you") : t("Withdrawn"));
    },
    onError: (err: ApiError) => toast.error(err.message ? t(err.message) : t("Couldn't record that")),
  });

  // A failed read here must not render as "nothing to answer" -- that is the whole shape this
  // codebase has been clearing out, and it matters more on a consent surface than most.
  if (isError) {
    return (
      <Card>
        <CardContent className="py-6">
          <ReadFailed what={t("anything waiting for your answer")} onRetry={() => void refetch()} />
        </CardContent>
      </Card>
    );
  }

  if (athletes.length === 0) return null;

  return (
    <Card className="border-amber-500/50">
      <CardHeader>
        <CardTitle>{t("What you agreed to has changed")}</CardTitle>
        <CardDescription>
          {t("When you agreed your athlete's numbers could be used for research, the only limit we named was that a report already sent can't be recalled. We've added one: if the account is deleted, the group numbers stay, age, sport, position and the training numbers, with nothing in them that points back to your athlete. The account, the videos and anything identifying still go. Until you answer, the version you agreed to is the one that applies.")}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {athletes.map((a) => (
          <div key={a.athleteId} className="rounded-md border border-border p-3">
            <p className="text-sm">
              <span className="font-semibold">{a.athleteName ?? t("Your athlete")}</span>{t(", agreed")}{" "}
              {a.grantedAt ? new Date(a.grantedAt).toLocaleDateString() : t("previously")}.
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
              <Button
                size="sm"
                disabled={answer.isPending}
                onClick={() => answer.mutate({ athleteId: a.athleteId, granted: true })}
              >
                {t("I still agree")}
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={answer.isPending}
                onClick={() => answer.mutate({ athleteId: a.athleteId, granted: false })}
              >
                {t("Withdraw instead")}
              </Button>
            </div>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}

/** THE GUARDIAN ACCEPTS THE NEW TERMS FOR A MINOR.
 *
 * Section 16 of the signup Terms of Use promises a material change is put in front of the person
 * bound by it before they carry on. For a minor that person is the guardian, so the in-app gate
 * (terms-reacceptance-gate.tsx) renders nothing on the athlete's own device -- they keep training
 * -- and the question lands here instead. Nothing is blocked while it waits: locking a child out
 * of their training because an adult has not opened an app punishes the wrong person.
 *
 * The terms text is the guardian's own status endpoint, which serves the same live document.
 * Fetched only when somebody opens the expander, because most visits are not this.
 */
function TermsReacceptanceRequests() {
  const t = useT();
  const qc = useQueryClient();
  const [readingFor, setReadingFor] = useState<number | null>(null);

  const { data: pending = [] } = useQuery<
    { athleteId: number; athleteName: string; version: string }[]
  >({
    queryKey: ["/api/guardian/terms-reacceptance"],
    queryFn: () => getJson("/api/guardian/terms-reacceptance"),
  });

  const {
    data: terms,
    isError: termsFailed,
    refetch: refetchTerms,
  } = useQuery<{ version: string; text: string }>({
    queryKey: ["/api/auth/terms-status"],
    queryFn: () => getJson("/api/auth/terms-status"),
    enabled: readingFor != null,
  });

  const accept = useMutation({
    mutationFn: async (athleteId: number) => {
      await apiRequest("POST", "/api/guardian/terms-reacceptance", { athleteId, agreed: true });
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/guardian/terms-reacceptance"] });
      toast.success(t("Thanks — that's recorded."));
    },
    onError: (err: ApiError) => toast.error(err.message ? t(err.message) : t("Couldn't record that")),
  });

  if (pending.length === 0) return null;

  return (
    <Card className="border-primary/40">
      <CardHeader>
        <CardTitle>{t("Updated Terms of Use")}</CardTitle>
        <CardDescription>
          {t("Forge's Terms of Use have changed. Your athlete can keep training while you read them, but they are bound by the new version only once you accept it for them.")}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {pending.map((p) => (
          <div key={p.athleteId} className="rounded-md border border-border p-3">
            <p className="text-sm">
              <span className="font-semibold">{p.athleteName}</span> {t("— version {version}", { version: p.version })}
            </p>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <Button
                size="sm"
                variant="outline"
                onClick={() => setReadingFor(readingFor === p.athleteId ? null : p.athleteId)}
              >
                {readingFor === p.athleteId ? t("Hide the terms") : t("Read the terms")}
              </Button>
              <Button
                size="sm"
                disabled={accept.isPending}
                onClick={() => accept.mutate(p.athleteId)}
              >
                {t("Accept for {name}", { name: p.athleteName })}
              </Button>
            </div>
            {readingFor === p.athleteId &&
              (termsFailed ? (
                <ReadFailed
                  what={t("the updated Terms of Use")}
                  onRetry={() => void refetchTerms()}
                  className="py-4"
                />
              ) : !terms ? (
                <p className="mt-2 text-sm text-muted-foreground">{t("Loading…")}</p>
              ) : (
                <div className="mt-2 max-h-[60vh] overflow-y-auto rounded-md border border-border bg-background/40 p-3 text-sm whitespace-pre-wrap">
                  {terms.text}
                </div>
              ))}
          </div>
        ))}
      </CardContent>
    </Card>
  );
}

/** THE GUARDIAN'S SIGN-OFF.
 *
 * A minor cannot set their own research consent -- that decision is an adult's -- but they can
 * now ask for it, and this is where the adult answers. Approving is what writes the consent, and
 * it is written with the guardian as the grantor, so the trail records a real guardian decision
 * rather than the minor's tick. Denying changes nothing at all.
 *
 * Sits above the athlete tabs rather than inside one: a pending ask about a child's data is the
 * first thing a guardian should see on opening this page, not something to find under a tab.
 */
function ResearchConsentRequests() {
  const t = useT();
  const qc = useQueryClient();
  const { data: requests = [] } = useQuery<
    {
      id: number;
      athleteName: string | null;
      requestedGranted: boolean;
      note: string | null;
      createdAt: string;
    }[]
  >({ queryKey: ["/api/guardian/research-consent-requests"] });

  const decide = useMutation({
    mutationFn: async (input: { id: number; approve: boolean }) => {
      await apiRequest("POST", `/api/guardian/research-consent-requests/${input.id}`, {
        approve: input.approve,
      });
    },
    onSuccess: (_d, input) => {
      qc.invalidateQueries({ queryKey: ["/api/guardian/research-consent-requests"] });
      toast.success(input.approve ? t("Approved") : t("Declined"));
    },
    onError: (err: ApiError) => toast.error(err.message ? t(err.message) : t("Couldn't record that")),
  });

  if (requests.length === 0) return null;

  return (
    <Card className="border-primary/40">
      <CardHeader>
        <CardTitle>{t("Waiting on you")}</CardTitle>
        <CardDescription>
          {t("Your athlete has asked to change whether their training numbers can be included, without their name, in anything Forge prepares for an outside party. Nothing changes unless you approve it.")}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {requests.map((r) => (
          <div key={r.id} className="rounded-md border border-border p-3">
            <p className="text-sm">
              <span className="font-semibold">{r.athleteName ?? t("Your athlete")}</span> {t("wants research data sharing turned")}{" "}
              <span className="font-semibold">{r.requestedGranted ? t("on") : t("off")}</span>.
            </p>
            {r.note && <TranslatableText text={r.note} className="mt-1 text-sm text-muted-foreground" />}
            <p className="mt-1 text-xs text-muted-foreground">
              {t("Asked {date}", { date: new Date(r.createdAt).toLocaleDateString() })}
            </p>
            <div className="mt-2 flex gap-2">
              <Button
                size="sm"
                disabled={decide.isPending}
                onClick={() => decide.mutate({ id: r.id, approve: true })}
              >
                {t("Approve")}
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={decide.isPending}
                onClick={() => decide.mutate({ id: r.id, approve: false })}
              >
                {t("Decline")}
              </Button>
            </div>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}

/** One nutrition figure against its target, when there is a target to show. The
 * target is deliberately rendered as context rather than as a pass/fail: Forge does
 * not diagnose, and a parent reading "under" on their child's intake should be
 * reading a number, not a verdict. */
function NutritionStat({
  label,
  value,
  target,
}: {
  label: string;
  value: number;
  target: number | null;
}) {
  return (
    <div className="flex justify-between gap-2">
      <span className="text-muted-foreground">{label}</span>
      <span className="tabular-nums">
        {value}
        {target != null ? ` / ${Math.round(target)}` : ""}
      </span>
    </div>
  );
}

/** THE CHILD'S PAPERWORK, FROM THE PARENT'S SIDE.
 *
 * A guardian accepts things for their athlete -- the terms, the biometric consent, research --
 * and until this nothing on their dashboard showed what they had accepted or whether it was
 * still current. The count is a summary; the link opens /documents/:athleteId, the same page
 * a coach files on, where every row is listed with the text behind it. That link is also the
 * only way a guardian reached the child's documents page at all: the request-documents
 * notification pointed at it, and the dashboard did not.
 */
function GuardianAgreementsCard({ athleteId, athleteName }: { athleteId: number; athleteName: string }) {
  const t = useT();
  const { data, isLoading, isError, refetch } = useQuery<ConsentSummaryRow[]>({
    queryKey: ["/api/guardian/athletes", athleteId, "consents"],
    queryFn: () => getJson(`/api/guardian/athletes/${athleteId}/consents`),
  });
  const rows = data ?? [];
  const agreed = rows.filter((r) => r.state === "agreed" && !r.stale);
  const stale = rows.filter((r) => r.state === "agreed" && r.stale);
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <FileCheck2 className="h-4 w-4 text-primary" />
          {t("Agreements and documents")}
        </CardTitle>
        <CardDescription>
          {t("What has been accepted for {name} in Forge, and the forms on file.", { name: athleteName })}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {isError ? (
          <ReadFailed what={t("their agreements")} onRetry={() => void refetch()} />
        ) : isLoading ? (
          <p className="text-sm text-muted-foreground">{t("Loading…")}</p>
        ) : (
          <div className="flex flex-wrap gap-2 text-sm">
            <Badge variant="secondary">
              {t("{count} current", { count: agreed.length })}
            </Badge>
            {stale.length > 0 && (
              <Badge variant="destructive">
                {t.plural(stale.length, "{count} needs re-accepting", "{count} need re-accepting")}
              </Badge>
            )}
            {rows.length === 0 && <span className="text-muted-foreground">{t("Nothing recorded yet.")}</span>}
          </div>
        )}
        <Button asChild size="sm" variant="outline">
          <Link href={`/documents/${athleteId}`}>{t("Open {name}'s documents", { name: athleteName })}</Link>
        </Button>
      </CardContent>
    </Card>
  );
}

type CoachComment = {
  kind: "workout" | "skill";
  id: number;
  body: string;
  videoUrl: string | null;
  imageUrl: string | null;
  date: string | null;
  createdAt: string;
  author: { name: string; role: string };
};

const COMMENTS_SHOWN_AT_FIRST = 5;

/** EVERY MESSAGE BETWEEN A MINOR AND THEIR COACHES, READ-ONLY (Scott, 2026-11-12: contact only
 * within a team and "always done publicly"). The Team Board is open to the whole team; the per-day
 * comment threads between a coach and one athlete were the only one-to-one channel in Forge, so
 * for an athlete under 18 the linked guardian reads every one of them here. Nothing is written
 * from this card. For an athlete who is 18 or over the server refuses and the card says why. */
function GuardianCoachConversationsCard({ athleteId, athleteName }: { athleteId: number; athleteName: string }) {
  const t = useT();
  const [showAll, setShowAll] = useState(false);
  const { data, isLoading, isError, error, refetch } = useQuery<CoachComment[]>({
    queryKey: ["/api/guardian/athletes", athleteId, "coach-comments"],
    queryFn: () => getJson(`/api/guardian/athletes/${athleteId}/coach-comments`),
    retry: false,
  });
  const rows = data ?? [];
  const shown = showAll ? rows : rows.slice(0, COMMENTS_SHOWN_AT_FIRST);
  return (
    <Card data-testid="card-guardian-coach-conversations">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <MessagesSquare className="h-4 w-4 text-primary" />
          {t("Messages with coaches")}
        </CardTitle>
        <CardDescription>
          {t("Every comment between {name} and their coaches on a workout or skill day, newest first. You can read all of it here, and the private messages below too.", { name: athleteName })}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {isError ? (
          <ReadFailed what={t("these messages")} error={error} onRetry={() => void refetch()} />
        ) : isLoading ? (
          <p className="text-sm text-muted-foreground">{t("Loading…")}</p>
        ) : rows.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("No messages yet.")}</p>
        ) : (
          <>
            <ul className="space-y-3">
              {shown.map((c) => (
                <li key={`${c.kind}-${c.id}`} className="rounded-lg border p-3 text-sm">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <span className="font-medium">
                      {c.author.name}
                      <span className="ml-2 text-xs uppercase text-muted-foreground">{t(c.author.role)}</span>
                    </span>
                    <span className="text-xs text-muted-foreground">{dayLabel(t, new Date(c.createdAt), "MMM d, h:mm a", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}</span>
                  </div>
                  <TranslatableText text={c.body} className="mt-1 whitespace-pre-wrap" />
                  {(c.videoUrl || c.imageUrl) && (
                    <div className="mt-2 flex gap-3 text-xs">
                      {c.videoUrl && (
                        <a className="text-primary underline" href={c.videoUrl} target="_blank" rel="noreferrer">
                          {t("Open the video")}
                        </a>
                      )}
                      {c.imageUrl && (
                        <a className="text-primary underline" href={c.imageUrl} target="_blank" rel="noreferrer">
                          {t("Open the drawing")}
                        </a>
                      )}
                    </div>
                  )}
                </li>
              ))}
            </ul>
            {rows.length > COMMENTS_SHOWN_AT_FIRST && (
              <Button size="sm" variant="outline" onClick={() => setShowAll((v) => !v)}>
                {showAll ? t("Show fewer") : t("Show all {count}", { count: rows.length })}
              </Button>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}

type BiometricConsentStatus = {
  given: boolean;
  givenAt: string | null;
  givenByGuardian: boolean;
  stale: boolean;
  withdrawnAt: string | null;
  guardianDecides: boolean;
  liveVersion: string | null;
};

/** THE GUARDIAN GIVES THE VIDEO AND BIOMETRIC CONSENT, AFTER THE CLAIM.
 *
 * Claiming the link is where a parent gives this consent, and until this card it was the only
 * place: a claim that predates the consent, a guardian who declined at the time, or a change to
 * the consent text all left the child at the camera with a refusal that named the guardian and a
 * guardian with nowhere to answer it. The card shows where the consent stands, the whole document
 * (the same live text the athlete's own dialog reads), a checkbox and one button. It is the same
 * record logGuardianConsents writes at the claim, attributed to the guardian who pressed it.
 *
 * Three states, and the third is the one that had no surface: current (nothing to do), given
 * under text that has since changed (ask again, and say why), and not given (ask). An adult child
 * is the athlete's own question and the card says so rather than offering a button the server
 * will refuse. The document is fetched only when the card is about to ask for it.
 */
type ParentalVerificationStatus = {
  required: boolean;
  verified: boolean;
  verifiedAt: string | null;
  chargeCents: number;
};

/** THE CARD CHECK FOR AN ATHLETE UNDER 13. Counsel, 2026-10-03: the emailed claim is not
 * verifiable parental consent under COPPA for what Forge does with the data; a transaction on
 * the parent's own card is. Fifty cents, refunded automatically; the account stays held until
 * it is done. Drawn only when the law asks it of this athlete. The record arrives from Stripe's
 * webhook, so after the return from checkout this polls until it lands. */
function GuardianParentalVerificationCard({
  athleteId,
  athleteName,
}: {
  athleteId: number;
  athleteName: string;
}) {
  const t = useT();
  const qc = useQueryClient();
  const statusKey = ["/api/guardian/athletes", athleteId, "parental-verification"];
  const returned = typeof window !== "undefined" && new URLSearchParams(window.location.search).get("checkout") === "success";
  const {
    data: status,
    isLoading,
    isError,
    refetch,
  } = useQuery<ParentalVerificationStatus>({
    queryKey: statusKey,
    queryFn: () => getJson(`/api/guardian/athletes/${athleteId}/parental-verification`),
    refetchInterval: (query) => {
      const s = query.state.data;
      return returned && s?.required && !s.verified ? 4000 : false;
    },
  });
  const start = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", `/api/guardian/athletes/${athleteId}/parental-verification`);
      return (await res.json()) as { url: string };
    },
    onSuccess: ({ url }) => {
      window.location.href = url;
    },
    onError: (err: ApiError) => toast.error(err.message ? t(err.message) : t("Couldn't start the verification")),
  });
  useEffect(() => {
    if (status?.verified) qc.invalidateQueries({ queryKey: ["/api/auth/me"] });
  }, [status?.verified, qc]);

  if (isError) {
    return (
      <Card>
        <CardContent className="pt-6">
          <ReadFailed what={t("the verification status")} onRetry={() => void refetch()} />
        </CardContent>
      </Card>
    );
  }
  if (isLoading || !status || !status.required) return null;
  const dollars = (status.chargeCents / 100).toFixed(2);
  return (
    <Card className={status.verified ? undefined : "border-amber-500/50"}>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <ShieldCheck className="h-4 w-4 text-primary" />
          {t("Parental consent verification")}
        </CardTitle>
        <CardDescription>
          {t("{name} is under 13. Federal law (COPPA) asks us to confirm a parent's consent with a card transaction, not just an email. The ${amount} charge is refunded automatically.", { name: athleteName, amount: dollars })}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {status.verified ? (
          <p className="flex items-start gap-2 text-sm">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-success" />
            <span>
              {t("Verified on {date}.{name}'s account is open.", {
                date: status.verifiedAt ? new Date(status.verifiedAt).toLocaleDateString() : t("record"),
                name: athleteName,
              })}
            </span>
          </p>
        ) : (
          <>
            <p className="text-sm">
              <span className="font-semibold">{t("{name}'s account is on hold", { name: athleteName })}</span> {t("until this is done. It takes about a minute on Stripe's secure page, and the charge comes straight back to your card.")}
            </p>
            {returned && (
              <p className="text-sm text-muted-foreground">{t("Checking with the card processor…")}</p>
            )}
            <Button type="button" disabled={start.isPending} onClick={() => start.mutate()}>
              {start.isPending ? t("Opening…") : t("Verify with a card ({amount}, refunded)", { amount: dollars })}
            </Button>
          </>
        )}
      </CardContent>
    </Card>
  );
}

/** THE TWO THINGS THE NOTICE TO PARENT OR GUARDIAN PROMISES IN SECTION 7 AND NOTHING ON THIS
 * PAGE OFFERED UNTIL 2026-10-24. Withdrawing consent (the server route existed with no button:
 * every consent this guardian gave is marked withdrawn, every video of the child is deleted,
 * research participation ends, and the guardian link is removed) and deleting the child's
 * account outright. The only "Delete account" here deleted the GUARDIAN's own account and left
 * the child's data in place. Both take the child's name typed back; deletion takes the guardian's
 * password too, as the holder's own deletion does. */
function GuardianWithdrawCard({
  athleteId,
  athleteName,
  onAthleteGone,
}: {
  athleteId: number;
  athleteName: string;
  onAthleteGone: () => void;
}) {
  const t = useT();
  const [mode, setMode] = useState<"idle" | "withdraw" | "delete">("idle");
  const [confirmName, setConfirmName] = useState("");
  const [password, setPassword] = useState("");
  const nameMatches = confirmName.trim().toLowerCase() === athleteName.trim().toLowerCase();

  const withdraw = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", `/api/guardian/athletes/${athleteId}/withdraw-consent`, {
        confirmAthleteName: confirmName,
      });
      return (await res.json()) as { videosPurged: number };
    },
    onSuccess: (r) => {
      toast.success(t.plural(r.videosPurged, "Consent withdrawn. {count} video deleted.", "Consent withdrawn. {count} videos deleted."));
      onAthleteGone();
    },
    onError: (err: ApiError) => toast.error(err.message ? t(err.message) : t("Couldn't withdraw consent")),
  });
  const remove = useMutation({
    mutationFn: async () => {
      await apiRequest("POST", `/api/guardian/athletes/${athleteId}/delete-account`, {
        confirmAthleteName: confirmName,
        password,
      });
    },
    onSuccess: () => {
      toast.success(t("{name}'s account and everything it held are deleted.", { name: athleteName }));
      onAthleteGone();
    },
    onError: (err: ApiError) => toast.error(err.message ? t(err.message) : t("Couldn't delete the account")),
  });
  const busy = withdraw.isPending || remove.isPending;

  return (
    <Card className="border-destructive/40" data-testid="guardian-withdraw-card">
      <CardHeader>
        <CardTitle className="text-base">{t("Withdraw consent or delete the account")}</CardTitle>
        <CardDescription>
          {t("Withdrawing consent marks everything you agreed to as withdrawn, deletes every video of {name}, ends any research participation, and removes your link to the account. Deleting the account removes the account itself and everything it holds. Neither can be undone.", { name: athleteName })}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {mode === "idle" ? (
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" onClick={() => setMode("withdraw")}>
              {t("Withdraw consent")}
            </Button>
            <Button variant="destructive" size="sm" className="gap-1.5" onClick={() => setMode("delete")}>
              <Trash2 className="h-4 w-4" />
              {t("Delete {name}'s account", { name: athleteName })}
            </Button>
          </div>
        ) : (
          <>
            <div className="space-y-1.5">
              <Label htmlFor="guardian-confirm-name">{t("Type {name}'s name to confirm", { name: athleteName })}</Label>
              <Input
                id="guardian-confirm-name"
                value={confirmName}
                onChange={(e) => setConfirmName(e.target.value)}
                placeholder={athleteName}
                autoComplete="off"
              />
            </div>
            {mode === "delete" && (
              <div className="space-y-1.5">
                <Label htmlFor="guardian-confirm-password">{t("Your password")}</Label>
                <PasswordInput
                  id="guardian-confirm-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoComplete="current-password"
                />
              </div>
            )}
            <div className="flex flex-wrap gap-2">
              <Button
                variant="destructive"
                size="sm"
                disabled={busy || !nameMatches || (mode === "delete" && !password)}
                onClick={() => (mode === "delete" ? remove.mutate() : withdraw.mutate())}
              >
                {busy
                  ? t("Working…")
                  : mode === "delete"
                    ? t("Delete {name}'s account", { name: athleteName })
                    : t("Withdraw consent and delete videos")}
              </Button>
              <Button
                variant="ghost"
                size="sm"
                disabled={busy}
                onClick={() => {
                  setMode("idle");
                  setConfirmName("");
                  setPassword("");
                }}
              >
                {t("Cancel")}
              </Button>
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}

function GuardianBiometricConsentCard({
  athleteId,
  athleteName,
}: {
  athleteId: number;
  athleteName: string;
}) {
  const t = useT();
  const qc = useQueryClient();
  const [agreed, setAgreed] = useState(false);
  const statusKey = ["/api/guardian/athletes", athleteId, "biometric-consent"];
  const {
    data: status,
    isLoading,
    isError,
    refetch,
  } = useQuery<BiometricConsentStatus>({
    queryKey: statusKey,
    queryFn: () => getJson(`/api/guardian/athletes/${athleteId}/biometric-consent`),
  });

  const asking = status != null && status.guardianDecides && (!status.given || status.stale);
  const {
    data: document,
    isError: documentFailed,
    refetch: refetchDocument,
  } = useQuery<{ content: string }>({
    queryKey: ["/api/legal-documents/biometric_waiver"],
    queryFn: () => getJson("/api/legal-documents/biometric_waiver"),
    enabled: asking,
  });

  const give = useMutation({
    mutationFn: async () => {
      await apiRequest("POST", `/api/guardian/athletes/${athleteId}/biometric-consent`, {
        agreed: true,
      });
    },
    onSuccess: () => {
      setAgreed(false);
      qc.invalidateQueries({ queryKey: statusKey });
      qc.invalidateQueries({ queryKey: ["/api/guardian/athletes", athleteId, "consents"] });
      toast.success(t("Recorded. {name} can use the camera now.", { name: athleteName }));
    },
    onError: (err: ApiError) => toast.error(err.message ? t(err.message) : t("Couldn't record that")),
  });

  return (
    <Card className={asking ? "border-amber-500/50" : undefined}>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <ScanLine className="h-4 w-4 text-primary" />
          {t("Video and Biometric Consent")}
        </CardTitle>
        <CardDescription>
          {t("Whether {name} may film a set and have their movement measured from the video. Without it their sets still log; the camera measurements are not stored.", { name: athleteName })}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {isError ? (
          <ReadFailed what={t("the consent status")} onRetry={() => void refetch()} />
        ) : isLoading || !status ? (
          <p className="text-sm text-muted-foreground">{t("Loading…")}</p>
        ) : !status.guardianDecides ? (
          <p className="text-sm text-muted-foreground">
            {t("{name} is an adult and gives this consent for themselves, from their own workout screen.", { name: athleteName })}
          </p>
        ) : (
          <>
            {status.given && !status.stale && (
              <p className="flex items-start gap-2 text-sm">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-success" />
                <span>
                  {status.givenByGuardian
                    ? t("Given by a guardian on {date}, under the current text. Nothing to do.", {
                        date: status.givenAt ? new Date(status.givenAt).toLocaleDateString() : t("record"),
                      })
                    : t("Given on {date}, under the current text. Nothing to do.", {
                        date: status.givenAt ? new Date(status.givenAt).toLocaleDateString() : t("record"),
                      })}
                </span>
              </p>
            )}
            {status.given && status.stale && (
              <p className="text-sm">
                <span className="font-semibold">{t("The consent text has changed")}</span>{" "}
                {t("since it was given on {date}. The earlier consent still stands; read the current version and accept it again so the record matches what {name} is actually consented to.", {
                  date: status.givenAt ? new Date(status.givenAt).toLocaleDateString() : t("record"),
                  name: athleteName,
                })}
              </p>
            )}
            {!status.given && (
              <p className="text-sm">
                <span className="font-semibold">{t("Not on file.")}</span>{" "}
                {status.withdrawnAt
                  ? t("Withdrawn on {date}. ", { date: new Date(status.withdrawnAt).toLocaleDateString() })
                  : ""}
                {t("{name} cannot give this themselves. Read it and, if you agree, accept it for them here.", { name: athleteName })}
              </p>
            )}
            {asking && (
              <>
                {documentFailed ? (
                  <ReadFailed
                    what={t("the Video and Biometric Consent")}
                    onRetry={() => void refetchDocument()}
                    className="py-4"
                  />
                ) : !document ? (
                  <p className="text-sm text-muted-foreground">{t("Loading the document…")}</p>
                ) : (
                  <div
                    className="max-h-[60vh] overflow-y-auto rounded-md border border-border bg-background/40 p-3 text-xs leading-relaxed whitespace-pre-wrap"
                    data-testid="biometric-consent-text"
                  >
                    {document.content}
                  </div>
                )}
                <label className="flex items-start gap-2 text-xs">
                  <Checkbox
                    className="mt-0.5"
                    checked={agreed}
                    onCheckedChange={(v) => setAgreed(v === true)}
                    disabled={!document}
                  />
                  <span>
                    {t("I am {name}'s parent or legal guardian, I have read this consent and I agree to it on their behalf", { name: athleteName })}
                  </span>
                </label>
                <Button
                  size="sm"
                  disabled={!agreed || !document || give.isPending}
                  onClick={() => give.mutate()}
                >
                  {give.isPending ? t("Recording…") : t("Accept for {name}", { name: athleteName })}
                </Button>
              </>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}
