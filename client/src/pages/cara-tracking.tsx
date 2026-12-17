import { Link } from "wouter";
import { ArrowRight, CalendarCheck, Clock, FileDown, ListChecks } from "lucide-react";
import { MarketingShell } from "@/components/marketing-shell";
import { SignupCta } from "@/components/signup-cta";
import { usePageMeta } from "@/lib/page-meta";
import { CARA_PATH, SPORT_INDEX_PATH } from "@shared/public-library";
import { CARA_META } from "@shared/public-library-meta";
import { msg, useT } from "@/i18n";

/** HOW FORGE LOGS NCAA CARA HOURS (2026-12-16, the SEO pass).
 *
 * Every sentence describes the CARA code as it stands (server/storage.ts, the CARA block, and
 * caraSessions in shared/schema.ts): opt in by setting a weekly cap in minutes; the training
 * session opens with the day's readiness check-in or first logged set; each set moves its last
 * activity; "still working out?" after IDLE_PROMPT_MINUTES (5); the sweep closes it at the last
 * activity after SWEEP_TIMEOUT_MINUTES (20); "Mark Workout Complete" closes it at once; coaches log
 * meetings, film review, travel and other activity by hand; at risk from 80% of the cap; the
 * strictest cap applies on two rosters; a CSV and a PDF report (server/cara-export.ts).
 *
 * WHAT IT MUST NOT SAY: that using Forge makes a program compliant, or what the NCAA's limits are.
 * The cap is the number the program types in; whether a log satisfies an audit is the school's call. */

const STEPS = [
  {
    icon: CalendarCheck,
    title: msg("Turn it on with your weekly cap"),
    body: msg("A coach sets the program's weekly countable-hours cap, in minutes. Until a cap is set, nothing is tracked and athletes see no timer."),
  },
  {
    icon: Clock,
    title: msg("Training time starts on its own"),
    body: msg("An athlete's training session opens when they submit the day's check-in or log their first set. Every set they log keeps it open. After 5 minutes with no set, the app asks if they are still training; after 20 minutes it closes the session at their last set, so idle time is never counted. Marking the workout complete closes it straight away."),
  },
  {
    icon: ListChecks,
    title: msg("Coaches log the rest by hand"),
    body: msg("Team meetings, film review, travel and other countable activity have no sets to time, so the coach logs them with a start time, an end time and a note."),
  },
  {
    icon: FileDown,
    title: msg("A weekly report against the cap"),
    body: msg("The coach sees each athlete's weekly total against the cap, with anyone at 80% of it or more marked at risk. The log downloads as a CSV or a PDF: weekly totals first, then every session, each marked auto-tracked or coach-logged."),
  },
];

export default function CaraTrackingPage() {
  const t = useT();
  usePageMeta({ ...CARA_META, path: CARA_PATH, image: "/marketing/shot-dashboard.png" });
  return (
    <MarketingShell>
      <article className="px-4 pb-16 pt-14 md:px-8 md:pt-20">
        <div className="mx-auto max-w-3xl">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-primary/30 bg-primary/10 px-3 py-1 text-xs font-semibold uppercase tracking-wide text-primary">
            <CalendarCheck className="h-3.5 w-3.5" />
            {t("Compliance")}
          </span>
          <h1 className="mt-6 font-display text-4xl font-extrabold uppercase leading-tight tracking-wide md:text-5xl">
            {t("NCAA CARA hour tracking")}
          </h1>
          <p className="mt-6 text-lg text-muted-foreground">
            {t("CARA is the NCAA's term for countable athletically related activities, the hours a program is limited to each week. Forge times training from the sets athletes log, lets coaches add everything else by hand, and keeps a record a coach can download, so nobody rebuilds the week from memory.")}
          </p>

          <ol className="mt-10 space-y-8">
            {STEPS.map((s, i) => (
              <li key={s.title} className="flex gap-4">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-primary/15 text-primary">
                  <s.icon className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="font-semibold text-foreground">
                    {i + 1}. {t(s.title)}
                  </h2>
                  <p className="mt-2 text-muted-foreground">{t(s.body)}</p>
                </div>
              </li>
            ))}
          </ol>

          <h2 className="mt-12 font-display text-2xl font-bold uppercase tracking-wide">{t("Good to know")}</h2>
          <ul className="mt-4 list-disc space-y-2 pl-6 text-muted-foreground">
            <li>{t("An athlete on two coaches' rosters is held to the stricter cap.")}</li>
            <li>{t("Clearing the cap turns tracking off for the whole roster.")}</li>
            <li>{t("Forge keeps the log. Whether it meets your conference's or school's audit is for your compliance office to decide.")}</li>
          </ul>

          <div className="mt-12 rounded-xl border border-border bg-surface p-6">
            <p className="font-semibold text-foreground">{t("Track CARA hours with your team's training")}</p>
            <p className="mt-2 text-sm text-muted-foreground">
              <Link href={SPORT_INDEX_PATH} className="text-primary hover:underline">{t("See Forge's programs by sport")}</Link>
              {" · "}
              <Link href="/pricing" className="text-primary hover:underline">{t("Pricing")}</Link>
            </p>
            <SignupCta className="mt-4">
              {t("Get Started")}
              <ArrowRight className="h-4 w-4" />
            </SignupCta>
          </div>
        </div>
      </article>
    </MarketingShell>
  );
}
