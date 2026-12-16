import { Link, useParams } from "wouter";
import { ArrowRight, CalendarCheck, Trophy } from "lucide-react";
import { MarketingShell } from "@/components/marketing-shell";
import { SignupCta } from "@/components/signup-cta";
import { usePageMeta } from "@/lib/page-meta";
import NotFound from "@/pages/not-found";
import {
  CARA_PATH,
  EXERCISE_INDEX_PATH,
  PUBLIC_SPORTS,
  SEASON_PHASE_LABEL,
  SPORT_INDEX_PATH,
  exercisePath,
  sportPath,
  type PublicSport,
} from "@shared/public-library";
import { SPORT_INDEX_META, sportMeta } from "@shared/public-library-meta";
import sportsJson from "@shared/public-library/sports.json";
import { useT } from "@/i18n";

/** THE SPORT PAGES: /sports and /sports/<sport>-strength-and-conditioning (2026-12-16, the SEO pass).
 *
 * Each page shows Forge's own season programs for the sport, copied by
 * scripts/generate-public-library.ts from server/seed-data/season-programs/*.json: the program's
 * name, length, blocks, its note on how it is run, and the first session as an example. Nothing is
 * written for the web; a sport gets a page only when it has season programs.
 *
 * Lazy chunk, like the exercise library: the prerendered HTML holds the page while it loads. */

const SPORTS = sportsJson as PublicSport[];

function bySlug(slug: string | undefined): PublicSport | undefined {
  return SPORTS.find((s) => sportPath(s.slug) === `${SPORT_INDEX_PATH}/${slug}`);
}

export function SportIndexPage() {
  const t = useT();
  usePageMeta({ ...SPORT_INDEX_META, path: SPORT_INDEX_PATH, image: "/marketing/shot-program-builder.png" });
  return (
    <MarketingShell>
      <section className="px-4 pb-16 pt-14 md:px-8 md:pt-20">
        <div className="mx-auto max-w-3xl">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-primary/30 bg-primary/10 px-3 py-1 text-xs font-semibold uppercase tracking-wide text-primary">
            <Trophy className="h-3.5 w-3.5" />
            {t("Programs by sport")}
          </span>
          <h1 className="mt-6 font-display text-4xl font-extrabold uppercase leading-tight tracking-wide md:text-5xl">
            {t("Strength and conditioning programs by sport")}
          </h1>
          <p className="mt-6 text-lg text-muted-foreground">
            {t("Forge's own season programs, one for each part of the year, written from Forge's exercise library.")}
          </p>
          <ul className="mt-8 grid gap-3 sm:grid-cols-2">
            {PUBLIC_SPORTS.map((s) => (
              <li key={s.slug}>
                <Link
                  href={sportPath(s.slug)}
                  className="flex items-center justify-between rounded-lg border border-border p-4 font-semibold text-foreground hover:border-primary"
                >
                  {t("{sport} strength and conditioning", { sport: t(s.name) })}
                  <ArrowRight className="h-4 w-4 text-primary" />
                </Link>
              </li>
            ))}
          </ul>
        </div>
      </section>
    </MarketingShell>
  );
}

export default function SportPage() {
  const t = useT();
  const { slug } = useParams<{ slug: string }>();
  const sport = bySlug(slug);
  usePageMeta(
    sport
      ? { ...sportMeta(sport), path: sportPath(sport.slug), image: "/marketing/shot-program-builder.png" }
      : { title: "Sport not found", description: "Forge has no program page for that sport.", noindex: true },
  );
  if (!sport) return <NotFound />;
  const positions = [...new Set(sport.programs.flatMap((p) => p.positions))];
  return (
    <MarketingShell>
      <article className="px-4 pb-16 pt-14 md:px-8 md:pt-20">
        <div className="mx-auto max-w-3xl">
          <nav aria-label={t("Breadcrumb")} className="text-sm text-muted-foreground">
            <Link href={SPORT_INDEX_PATH} className="hover:text-foreground">{t("Programs by sport")}</Link>
            <span aria-hidden> / </span>
            <span>{t(sport.name)}</span>
          </nav>
          <h1 className="mt-4 font-display text-4xl font-extrabold uppercase leading-tight tracking-wide md:text-5xl">
            {t("{sport} strength and conditioning program", { sport: t(sport.name) })}
          </h1>
          <p className="mt-6 text-lg text-muted-foreground">
            {t("Forge has {count} {sport} programs: one for each part of the year and a game-day warm-up. A coach assigns one to the team and can change any exercise, set or rep in the program builder.", {
              count: sport.programs.length,
              sport: t(sport.name).toLowerCase(),
            })}
          </p>
          {positions.length > 0 && (
            <p className="mt-3 text-muted-foreground">
              {t("Exercises change by position: {positions}.", { positions: positions.join(", ") })}
            </p>
          )}

          {sport.programs.map((p) => (
            <section key={p.name} className="mt-12 border-t border-border pt-8">
              <h2 className="font-display text-2xl font-bold uppercase tracking-wide">{p.name}</h2>
              <p className="mt-2 flex items-center gap-2 text-sm text-muted-foreground">
                <CalendarCheck className="h-4 w-4 text-primary" />
                {p.seasonPhase ? `${t(SEASON_PHASE_LABEL[p.seasonPhase] ?? p.seasonPhase)} · ` : ""}
                {t("{weeks} weeks, {days} days a week", { weeks: p.weeks, days: p.daysPerWeek })}
              </p>
              <p className="mt-4 text-foreground">{p.note}</p>
              {p.blocks.length > 1 && (
                <ul className="mt-4 list-disc space-y-1 pl-6 text-sm text-muted-foreground">
                  {p.blocks.map((b) => (
                    <li key={b}>{b}</li>
                  ))}
                </ul>
              )}
              {p.sampleDay && (
                <div className="mt-6 overflow-x-auto rounded-lg border border-border">
                  <table className="w-full text-left text-sm">
                    <caption className="px-4 pt-3 text-left font-semibold text-foreground">
                      {t("Example session: {title}", { title: p.sampleDay.title })}
                    </caption>
                    <thead className="text-xs uppercase tracking-wide text-muted-foreground">
                      <tr>
                        <th scope="col" className="px-4 py-2 font-semibold">{t("Exercise")}</th>
                        <th scope="col" className="px-4 py-2 font-semibold">{t("Sets")}</th>
                        <th scope="col" className="px-4 py-2 font-semibold">{t("Reps")}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {p.sampleDay.exercises.map((x, i) => (
                        <tr key={`${x.name}-${i}`} className="border-t border-border/60">
                          <td className="px-4 py-2 text-foreground">
                            {x.slug ? (
                              <Link href={exercisePath(x.slug)} className="hover:text-primary hover:underline">
                                {t.exercise(x.name)}
                              </Link>
                            ) : (
                              t.exercise(x.name)
                            )}
                          </td>
                          <td className="px-4 py-2 text-muted-foreground">{x.sets ?? ""}</td>
                          <td className="px-4 py-2 text-muted-foreground">{x.reps ?? ""}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          ))}

          <section className="mt-12 border-t border-border pt-8">
            <h2 className="font-display text-2xl font-bold uppercase tracking-wide">{t("More for coaches")}</h2>
            <ul className="mt-4 space-y-2 text-sm">
              <li><Link href="/in-season-template" className="text-primary hover:underline">{t("Free in-season lifting template")}</Link></li>
              <li><Link href={EXERCISE_INDEX_PATH} className="text-primary hover:underline">{t("Exercise library")}</Link></li>
              <li><Link href={CARA_PATH} className="text-primary hover:underline">{t("NCAA CARA hour tracking")}</Link></li>
              {PUBLIC_SPORTS.filter((s) => s.slug !== sport.slug).map((s) => (
                <li key={s.slug}>
                  <Link href={sportPath(s.slug)} className="text-primary hover:underline">
                    {t("{sport} strength and conditioning", { sport: t(s.name) })}
                  </Link>
                </li>
              ))}
            </ul>
          </section>

          <div className="mt-12 rounded-xl border border-border bg-surface p-6">
            <p className="font-semibold text-foreground">{t("Run this with your team in Forge")}</p>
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
