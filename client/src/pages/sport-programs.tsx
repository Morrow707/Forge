import { useEffect } from "react";
import { prescription } from "@/lib/prescription-text";
import { prefetchExerciseDetail } from "@/lib/exercise-detail-data";
import { Link, useParams } from "wouter";
import { ArrowRight, BookOpen, CalendarCheck, ChevronDown, Printer, Trophy } from "lucide-react";
import { MarketingShell } from "@/components/marketing-shell";
import { SignupCta } from "@/components/signup-cta";
import { Button } from "@/components/ui/button";
import { usePageMeta } from "@/lib/page-meta";
import { prefetchSportData, readSportData } from "@/lib/sport-program-data";
import NotFound from "@/pages/not-found";
import {
  CARA_PATH,
  EXERCISE_INDEX_PATH,
  SEASON_PHASE_LABEL,
  phaseAnchor,
  sportPositionPath,
  type PublicSportPosition,
  SPORT_INDEX_PATH,
  exercisePath,
  sportPath,
  type PublicProgramDay,
  type PublicProgramItem,
  type PublicSport,
  type PublicSportProgram,
  type PublicSportSummary,
} from "@shared/public-library";
import { SPORT_INDEX_META, positionMeta, sportMeta } from "@shared/public-library-meta";
import sportsJson from "@shared/public-library/sports.json";
import { useT } from "@/i18n";

/** THE SPORT PAGES: /sports and /sports/<sport>-strength-and-conditioning (2026-12-16, the SEO pass;
 * every session in full, twenty sports and the questions coaches ask, the same day).
 *
 * Each page is Forge's own season programs for the sport, copied by
 * scripts/generate-public-library.ts from server/seed-data/season-programs/*.json: every block,
 * every day, every warm-up drill, set, rep, load and rest, the position versions, the girls'-team
 * drills, the post-season guidance and the papers the programs cite. Nothing is written for the
 * web; a sport gets a page only when it has season programs. The questions at the bottom are
 * answered from the same data (shared/sport-faq.ts) and are the FAQPage markup word for word.
 *
 * The index reads the small sports.json; a sport page reads only its own file
 * (client/src/lib/sport-program-data.ts), and the prerendered HTML holds the page while it loads.
 * Print opens every day first, so the paper copy is the whole program. */

const SPORTS = sportsJson as PublicSportSummary[];

const anchorFor = (p: PublicSportProgram) => phaseAnchor(p.seasonPhase);

function bySlug(slug: string | undefined): PublicSportSummary | undefined {
  return SPORTS.find((s) => sportPath(s.slug) === `${SPORT_INDEX_PATH}/${slug}`);
}

/** A print shows every closed day too: the paper copy is the whole program, not the first day. */
function openEveryDay(): void {
  document.querySelectorAll("details[data-program-day]").forEach((d) => d.setAttribute("open", ""));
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
            {t("Forge's own season programs for {count} sports: off-season, pre-season, in-season and post-season plans and a game-day warm-up, with every session, set and rep on the page.", {
              count: SPORTS.length,
            })}
          </p>
          <ul className="mt-8 grid gap-3 sm:grid-cols-2">
            {SPORTS.map((s) => (
              <li key={s.slug}>
                <Link
                  href={sportPath(s.slug)}
                  onPointerEnter={() => prefetchSportData(s.slug)}
                  onFocus={() => prefetchSportData(s.slug)}
                  className="flex items-center justify-between gap-3 rounded-lg border border-border p-4 font-semibold text-foreground hover:border-primary"
                >
                  {t("{sport} strength and conditioning", { sport: t(s.name) })}
                  <ArrowRight className="h-4 w-4 shrink-0 text-primary" />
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
  const { slug } = useParams<{ slug: string }>();
  const summary = bySlug(slug);
  usePageMeta(
    summary
      ? { ...sportMeta(summary), path: sportPath(summary.slug), image: "/marketing/shot-program-builder.png" }
      : { title: "Sport not found", description: "Forge has no program page for that sport.", noindex: true },
  );
  if (!summary) return <NotFound />;
  // Suspends until this sport's file lands; the route's fallback keeps the prerendered page up.
  return <SportProgramsPage sport={readSportData(summary.slug)} summary={summary} />;
}

/** One position version of a sport's programs (2026-12-16): the same sessions with that
 * version's swaps and care drills already in place, applied the way the app applies them
 * (shared/season-program-layers.ts: a swap replaces an exercise the day's main work holds, a care
 * drill is added after the main work). Only versions that change something have a page. */
export function SportPositionPage() {
  const { slug, position } = useParams<{ slug: string; position: string }>();
  const summary = bySlug(slug);
  const pos = summary?.positions.find((p) => p.slug === position);
  usePageMeta(
    summary && pos
      ? { ...positionMeta(summary, pos), path: sportPositionPath(summary.slug, pos.slug), image: "/marketing/shot-program-builder.png" }
      : { title: "Program not found", description: "Forge has no program page for that position.", noindex: true },
  );
  if (!summary || !pos) return <NotFound />;
  return <PositionProgramsPage sport={readSportData(summary.slug)} summary={summary} position={pos} />;
}

function PositionLinks({ sportSlug, positions, label, current }: { sportSlug: string; positions: PublicSportPosition[]; label: string; current?: string }) {
  return (
    <div className="mt-3 flex flex-wrap items-center gap-2 text-sm print:hidden">
      <span className="text-muted-foreground">{label}</span>
      {positions
        .filter((p) => p.slug !== current)
        .map((p) => (
          <Link
            key={p.slug}
            href={sportPositionPath(sportSlug, p.slug)}
            className="rounded-full border border-border px-3 py-1 capitalize text-foreground hover:border-primary"
          >
            {p.name}
          </Link>
        ))}
    </div>
  );
}

/** The program as this position does it: swaps in the main work, care drills added after it. */
function withPosition(p: PublicSportProgram, position: string, t: ReturnType<typeof useT>): PublicSportProgram {
  const layer = p.positionLayers.find((l) => l.position === position);
  if (!layer) return p;
  const swap = (x: PublicProgramItem): PublicProgramItem => {
    const w = layer.swaps.find((s) => s.replace === x.name);
    return w
      ? { ...x, name: w.with, slug: w.withSlug, note: t("In place of {exercise} in this version.", { exercise: t.exercise(w.replace) }) }
      : x;
  };
  const day = (d: PublicProgramDay): PublicProgramDay => ({ ...d, exercises: d.exercises.map(swap), care: [...d.care, ...layer.addCare] });
  return {
    ...p,
    blocks: p.blocks.map((b) => ({ ...b, days: b.days.map(day) })),
    postSeason: p.postSeason ? { ...p.postSeason, optionalSessions: p.postSeason.optionalSessions.map(day) } : null,
    positionLayers: [layer],
  };
}

function PositionProgramsPage({ sport, summary, position }: { sport: PublicSport; summary: PublicSportSummary; position: PublicSportPosition }) {
  const t = useT();
  useEffect(() => {
    window.addEventListener("beforeprint", openEveryDay);
    return () => window.removeEventListener("beforeprint", openEveryDay);
  }, []);
  const programs = sport.programs
    .filter((p) => p.positionLayers.some((l) => l.position === position.name))
    .map((p) => withPosition(p, position.name, t));
  const layers = programs.flatMap((p) => p.positionLayers);
  const swapped = new Set(layers.flatMap((l) => l.swaps.map((w) => `${w.replace}>${w.with}`))).size;
  const care = new Set(layers.flatMap((l) => l.addCare.map((c) => c.name))).size;
  return (
    <MarketingShell>
      <article className="print-paper px-4 pb-16 pt-14 md:px-8 md:pt-20 print:p-0">
        <div className="mx-auto max-w-3xl">
          <nav aria-label={t("Breadcrumb")} className="text-sm text-muted-foreground print:hidden">
            <Link href={SPORT_INDEX_PATH} className="hover:text-foreground">{t("Programs by sport")}</Link>
            <span aria-hidden> / </span>
            <Link href={sportPath(sport.slug)} className="hover:text-foreground">{t(sport.name)}</Link>
            <span aria-hidden> / </span>
            <span className="capitalize">{position.name}</span>
          </nav>
          <h1 className="mt-4 font-display text-4xl font-extrabold uppercase leading-tight tracking-wide md:text-5xl">
            {t("{sport} strength and conditioning program: {position} version", { sport: t(sport.name), position: position.name })}
          </h1>
          <p className="mt-6 text-lg text-muted-foreground">
            {t("Forge's {sport} season programs as the {position} version runs them. Every session below already has the changes in place, with its sets, reps, load and rest.", {
              sport: t(sport.name).toLowerCase(),
              position: position.name,
            })}
          </p>
          <ul className="mt-3 list-disc space-y-1 pl-6 text-muted-foreground">
            {swapped > 0 && <li>{t.plural(swapped, "{count} exercise swapped for this version", "{count} exercises swapped for this version")}</li>}
            {care > 0 && <li>{t.plural(care, "{count} care drill added after the main work", "{count} care drills added after the main work")}</li>}
          </ul>
          <p className="mt-3 text-sm">
            <Link href={sportPath(sport.slug)} className="font-semibold text-primary hover:underline">
              {t("The full {sport} program, every version", { sport: t(sport.name).toLowerCase() })}
            </Link>
          </p>
          {summary.positions.length > 1 && (
            <PositionLinks
              sportSlug={sport.slug}
              positions={summary.positions}
              current={position.slug}
              label={t("Other {kind} versions:", { kind: t(sport.versionsBy) })}
            />
          )}

          <div className="mt-6 flex flex-wrap items-center gap-2 print:hidden">
            {programs.map((p) => (
              <a key={p.name} href={`#${anchorFor(p)}`} className="rounded-full border border-border px-3 py-1 text-sm text-foreground hover:border-primary">
                {p.seasonPhase ? t(SEASON_PHASE_LABEL[p.seasonPhase] ?? p.seasonPhase) : t("Game day")}
              </a>
            ))}
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="ml-auto"
              onClick={() => {
                openEveryDay();
                window.print();
              }}
            >
              <Printer className="mr-2 h-4 w-4" />
              {t("Print this program")}
            </Button>
          </div>

          {programs.map((p) => (
            <ProgramSection key={p.name} program={p} versionsBy={sport.versionsBy} />
          ))}

          <div className="mt-12 rounded-xl border border-border bg-surface p-6 print:hidden">
            <p className="font-semibold text-foreground">{t("Run this with your team in Forge")}</p>
            <p className="mt-2 text-sm text-muted-foreground">
              {t("When a coach assigns the program, Forge shows each athlete the version for their position.")}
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

function SportProgramsPage({ sport, summary }: { sport: PublicSport; summary: PublicSportSummary }) {
  const t = useT();
  useEffect(() => {
    window.addEventListener("beforeprint", openEveryDay);
    return () => window.removeEventListener("beforeprint", openEveryDay);
  }, []);
  const positions = [...new Set(sport.programs.flatMap((p) => p.positions))];
  const sportLower = t(sport.name).toLowerCase();
  return (
    <MarketingShell>
      <article className="print-paper px-4 pb-16 pt-14 md:px-8 md:pt-20 print:p-0">
        <div className="mx-auto max-w-3xl">
          <nav aria-label={t("Breadcrumb")} className="text-sm text-muted-foreground print:hidden">
            <Link href={SPORT_INDEX_PATH} className="hover:text-foreground">{t("Programs by sport")}</Link>
            <span aria-hidden> / </span>
            <span>{t(sport.name)}</span>
          </nav>
          <h1 className="mt-4 font-display text-4xl font-extrabold uppercase leading-tight tracking-wide md:text-5xl">
            {t("{sport} strength and conditioning program", { sport: t(sport.name) })}
          </h1>
          <p className="mt-6 text-lg text-muted-foreground">
            {t("Forge has {count} {sport} programs: one for each part of the year and a game-day warm-up. Every session is below, with its sets, reps, load and rest. A coach assigns one to the team and can change any exercise, set or rep in the program builder.", {
              count: sport.programs.length,
              sport: sportLower,
            })}
          </p>
          {positions.length > 0 && (
            <p className="mt-3 text-muted-foreground">
              {t("Exercises change by {kind}: {positions}.", { kind: t(sport.versionsBy), positions: positions.join(", ") })}
            </p>
          )}
          {summary.positions.length > 0 && (
            <PositionLinks sportSlug={sport.slug} positions={summary.positions} label={t("Each {kind} version on its own page:", { kind: t(sport.versionsBy) })} />
          )}

          <div className="mt-6 flex flex-wrap items-center gap-2 print:hidden">
            {sport.programs.map((p) => (
              <a
                key={p.name}
                href={`#${anchorFor(p)}`}
                className="rounded-full border border-border px-3 py-1 text-sm text-foreground hover:border-primary"
              >
                {p.seasonPhase ? t(SEASON_PHASE_LABEL[p.seasonPhase] ?? p.seasonPhase) : t("Game day")}
              </a>
            ))}
            <a href="#questions" className="rounded-full border border-border px-3 py-1 text-sm text-foreground hover:border-primary">
              {t("Questions")}
            </a>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="ml-auto"
              onClick={() => {
                openEveryDay();
                window.print();
              }}
            >
              <Printer className="mr-2 h-4 w-4" />
              {t("Print this program")}
            </Button>
          </div>

          {sport.programs.map((p) => (
            <ProgramSection key={p.name} program={p} versionsBy={sport.versionsBy} />
          ))}

          {sport.faq.length > 0 && (
            <section id="questions" className="mt-12 scroll-mt-24 border-t border-border pt-8">
              <h2 className="font-display text-2xl font-bold uppercase tracking-wide">
                {t("{sport} strength and conditioning questions", { sport: t(sport.name) })}
              </h2>
              <p className="mt-2 text-sm text-muted-foreground">{t("Answered from the programs on this page.")}</p>
              <div className="mt-6 space-y-6">
                {sport.faq.map((f) => (
                  <div key={f.question}>
                    <h3 className="font-semibold text-foreground">{f.question}</h3>
                    <p className="mt-2 text-muted-foreground">{f.answer}</p>
                  </div>
                ))}
              </div>
            </section>
          )}

          {sport.research.length > 0 && (
            <section className="mt-12 border-t border-border pt-8">
              <h2 className="flex items-center gap-2 font-display text-2xl font-bold uppercase tracking-wide">
                <BookOpen className="h-5 w-5 text-primary" />
                {t("The research behind these programs")}
              </h2>
              <p className="mt-2 text-sm text-muted-foreground">
                {t("{count} published studies the programs draw on, from Forge's research review.", { count: sport.research.length })}
              </p>
              <ul className="mt-4 space-y-2 text-sm">
                {sport.research.map((r) => (
                  <li key={r.id} className="text-muted-foreground">
                    {r.firstAuthor} ({r.year}).{" "}
                    <a href={r.url} target="_blank" rel="noopener noreferrer" className="text-foreground hover:text-primary hover:underline">
                      {r.title}
                    </a>{" "}
                    <span className="italic">{r.journal}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <section className="mt-12 border-t border-border pt-8 print:hidden">
            <h2 className="font-display text-2xl font-bold uppercase tracking-wide">{t("More for coaches")}</h2>
            <ul className="mt-4 space-y-2 text-sm">
              <li><Link href="/in-season-template" className="text-primary hover:underline">{t("Free in-season lifting template")}</Link></li>
              <li><Link href={EXERCISE_INDEX_PATH} className="text-primary hover:underline">{t("Exercise library")}</Link></li>
              <li><Link href={CARA_PATH} className="text-primary hover:underline">{t("NCAA CARA hour tracking")}</Link></li>
              <li><Link href={SPORT_INDEX_PATH} className="text-primary hover:underline">{t("Programs for every sport")}</Link></li>
              {SPORTS.filter((s) => s.slug !== sport.slug).map((s) => (
                <li key={s.slug}>
                  <Link href={sportPath(s.slug)} onPointerEnter={() => prefetchSportData(s.slug)} className="text-primary hover:underline">
                    {t("{sport} strength and conditioning", { sport: t(s.name) })}
                  </Link>
                </li>
              ))}
            </ul>
          </section>

          <div className="mt-12 rounded-xl border border-border bg-surface p-6 print:hidden">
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

function ProgramSection({ program: p, versionsBy }: { program: PublicSportProgram; versionsBy: string }) {
  const t = useT();
  const firstDay = p.blocks[0]?.days[0];
  return (
    <section id={anchorFor(p)} className="mt-12 scroll-mt-24 border-t border-border pt-8 print:break-before-page">
      <h2 className="font-display text-2xl font-bold uppercase tracking-wide">{p.name}</h2>
      <p className="mt-2 flex items-center gap-2 text-sm text-muted-foreground">
        <CalendarCheck className="h-4 w-4 text-primary" />
        {p.seasonPhase ? `${t(SEASON_PHASE_LABEL[p.seasonPhase] ?? p.seasonPhase)} · ` : ""}
        {programLength(p, t)}
      </p>
      <p className="mt-4 text-foreground">{p.note}</p>
      {p.audience && <p className="mt-2 text-sm text-muted-foreground">{p.audience}</p>}

      {p.postSeason && p.postSeason.guidance.length > 0 && (
        <ul className="mt-4 list-disc space-y-1 pl-6 text-foreground">
          {p.postSeason.guidance.map((g) => (
            <li key={g}>{g}</li>
          ))}
        </ul>
      )}

      {p.blocks.map((b) => (
        <div key={b.name} className="mt-8">
          {(p.blocks.length > 1 || b.days.length > 1) && (
            <h3 className="font-semibold text-foreground">
              {b.name}
              {b.weeks.length > 1 && (
                <span className="ml-2 text-sm font-normal text-muted-foreground">
                  {t("Weeks {from}-{to}", { from: b.weeks[0], to: b.weeks[b.weeks.length - 1] })}
                </span>
              )}
            </h3>
          )}
          {b.lighterWeekNote && <p className="mt-1 text-sm text-muted-foreground">{b.lighterWeekNote}</p>}
          <div className="mt-3 space-y-3">
            {b.days.map((d) => (
              <DayDetails key={d.title} day={d} open={d === firstDay} />
            ))}
          </div>
        </div>
      ))}

      {p.postSeason && p.postSeason.optionalSessions.length > 0 && (
        <div className="mt-8">
          <h3 className="font-semibold text-foreground">{t("Optional sessions")}</h3>
          <div className="mt-3 space-y-3">
            {p.postSeason.optionalSessions.map((d) => (
              <DayDetails key={d.title} day={d} open={false} />
            ))}
          </div>
        </div>
      )}

      {p.positionLayers.length > 0 && (
        <div className="mt-8">
          <h3 className="font-semibold text-foreground">{t("Changes by {kind}", { kind: t(versionsBy) })}</h3>
          <ul className="mt-3 space-y-3 text-sm">
            {p.positionLayers.map((l) => (
              <li key={l.position} className="rounded-lg border border-border p-3">
                <p className="font-semibold capitalize text-foreground">{l.position}</p>
                {l.swaps.map((s) => (
                  <p key={`${s.replace}-${s.with}`} className="mt-1 text-muted-foreground">
                    <ExerciseName name={s.with} slug={s.withSlug} /> {t("instead of")}{" "}
                    <ExerciseName name={s.replace} slug={s.replaceSlug} />. {s.reason}
                  </p>
                ))}
                {l.addCare.length > 0 && (
                  <p className="mt-1 text-muted-foreground">
                    {t("Added after the main work:")}{" "}
                    {l.addCare.map((c, i) => (
                      <span key={c.name}>
                        {i > 0 && ", "}
                        <ExerciseName name={c.name} slug={c.slug} /> {prescription(c)}
                      </span>
                    ))}
                  </p>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      {p.girlsTeam && (
        <div className="mt-8">
          <h3 className="font-semibold text-foreground">{t("Girls' team")}</h3>
          <p className="mt-2 text-sm text-muted-foreground">{p.girlsTeam.note}</p>
          <ItemList items={p.girlsTeam.addWarmup} />
        </div>
      )}
    </section>
  );
}

/** "8 weeks, 3 days a week"; a post-season with no set days says its length; the game-day
 * warm-up is one session. */
function programLength(p: PublicSportProgram, t: ReturnType<typeof useT>): string {
  if (p.daysPerWeek) return t("{weeks} weeks, {days} days a week", { weeks: p.weeks, days: p.daysPerWeek });
  if (p.seasonPhase) return t("{weeks} weeks", { weeks: p.weeks });
  return t("One session on game day");
}

function ExerciseName({ name, slug }: { name: string; slug: string | null }) {
  const t = useT();
  return slug ? (
    <Link
      href={exercisePath(slug)}
      onMouseEnter={() => prefetchExerciseDetail(slug)}
      onFocus={() => prefetchExerciseDetail(slug)}
      className="text-foreground hover:text-primary hover:underline"
    >
      {t.exercise(name)}
    </Link>
  ) : (
    <span className="text-foreground">{t.exercise(name)}</span>
  );
}

function DayDetails({ day, open }: { day: PublicProgramDay; open: boolean }) {
  const t = useT();
  return (
    <details data-program-day="" open={open} className="group rounded-lg border border-border">
      <summary className="flex cursor-pointer list-none items-start justify-between gap-3 px-4 py-3">
        <span>
          <span className="font-semibold text-foreground">{day.title}</span>
          {day.focus && <span className="block text-sm text-muted-foreground">{day.focus}</span>}
        </span>
        <ChevronDown aria-hidden className="mt-1 h-4 w-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180 print:hidden" />
      </summary>
      <div className="border-t border-border px-4 pb-4">
        {day.warmup.length > 0 && (
          <details data-program-day="" className="mt-3">
            <summary className="cursor-pointer text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              {t("Warm-up: {count} drills", { count: day.warmup.length })}
            </summary>
            <ItemList items={day.warmup} />
          </details>
        )}
        {day.exercises.length > 0 && (
          <>
            <h4 className="mt-4 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{t("Main work")}</h4>
            <ul className="mt-1 divide-y divide-border/60 text-sm">
              {day.exercises.map((x, i) => (
                <li key={`${x.name}-${i}`} className="py-2 print:break-inside-avoid sm:grid sm:grid-cols-[1fr_auto] sm:gap-4">
                  <div>
                    <ExerciseName name={x.name} slug={x.slug} />
                    {x.note && <span className="block text-xs text-muted-foreground">{x.note}</span>}
                  </div>
                  <p className="text-muted-foreground sm:text-right">
                    {[prescription(x), x.load, x.rest ? t("rest {time}", { time: x.rest }) : null].filter(Boolean).join(" · ")}
                  </p>
                </li>
              ))}
            </ul>
          </>
        )}
        {day.care.length > 0 && (
          <>
            <h4 className="mt-4 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{t("End-of-session care")}</h4>
            <ItemList items={day.care} />
          </>
        )}
        {day.skillNotes && (
          <p className="mt-4 text-sm text-muted-foreground">{day.skillNotes}</p>
        )}
      </div>
    </details>
  );
}

function ItemList({ items }: { items: PublicProgramItem[] }) {
  return (
    <ul className="mt-2 space-y-1 text-sm">
      {items.map((x, i) => (
        <li key={`${x.name}-${i}`} className="text-muted-foreground">
          <ExerciseName name={x.name} slug={x.slug} />
          {prescription(x) && <span className="whitespace-nowrap"> · {prescription(x)}</span>}
          {x.load && <span> · {x.load}</span>}
          {x.note && <span className="block text-xs">{x.note}</span>}
        </li>
      ))}
    </ul>
  );
}
