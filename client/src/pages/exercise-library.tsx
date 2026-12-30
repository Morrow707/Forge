import { Link, useParams } from "wouter";
import { useState } from "react";
import { ArrowRight, Camera, Check, ChevronDown, Dumbbell, Play, ShieldAlert, Trophy } from "lucide-react";
import { MarketingShell } from "@/components/marketing-shell";
import { SignupCta } from "@/components/signup-cta";
import { usePageMeta } from "@/lib/page-meta";
import NotFound from "@/pages/not-found";
import { CAMERA_ACCURACY_SHORT } from "@shared/camera-accuracy-copy";
import {
  EXERCISE_INDEX_PATH,
  exercisePath,
  type CameraMode,
  type PublicExercise,
  type PublicExerciseSwap,
  type PublicExerciseUse,
  PUBLIC_SPORTS,
  SEASON_PHASE_LABEL,
  phaseAnchor,
  sportPath,
} from "@shared/public-library";
import { EXERCISE_INDEX_META, exerciseMeta } from "@shared/public-library-meta";
import exercisesJson from "@shared/public-library/exercises.json";
import { msg, useT } from "@/i18n";
import { readExerciseDetail } from "@/lib/exercise-detail-data";
import { youTubeEmbedSrc } from "@/lib/youtube-embed-src";
import { prescription } from "@/lib/prescription-text";

/** THE PUBLIC EXERCISE LIBRARY: /exercises and one page per exercise (2026-12-16, the SEO pass).
 *
 * Every word about an exercise is the app's own library data (shared/public-library/exercises.json,
 * written by scripts/generate-public-library.ts from server/seed.ts). Nothing is written for the
 * web: the cues are the library's instruction text, the sports are its tags. Where the library has
 * no data (most exercises have no sport tag) the section is left out rather than filled in.
 *
 * "WHAT THE CAMERA LOOKS FOR" is shown only on a filmable lift and lists only the form faults the
 * camera pipeline actually has (client/src/lib/pose-tracking.ts, FormFault), gated the way the
 * pipeline gates them: depth and forward lean on a squat or lunge, knees and hips on any
 * lower-body pattern, bar path and tilt on a barbell. It carries the accuracy caveat, because
 * those reads are uncalibrated. NOTHING HERE SAYS WHERE TO FILM FROM (CLAUDE.md, Rule #1).
 *
 * This chunk is lazy (App.tsx): the JSON lists every exercise and does not belong in the native app's
 * first paint. The prerendered HTML holds the page while the chunk loads (PrerenderedOrSpinner). */

const EXERCISES = exercisesJson as PublicExercise[];
const BY_SLUG = new Map(EXERCISES.map((e) => [e.slug, e]));

/** How many other exercises a page links to from the same muscle group. */
const RELATED_LINKS = 6;

const CATEGORY_LABEL: Record<string, string> = {
  strength: msg("Strength"),
  olympic: msg("Olympic lifts"),
  plyometric: msg("Plyometrics"),
  accessory: msg("Accessory"),
  conditioning: msg("Conditioning"),
  mobility: msg("Mobility"),
};
const CATEGORY_ORDER = ["strength", "olympic", "plyometric", "accessory", "conditioning", "mobility"];

const CAMERA_LINE: Record<CameraMode, string> = {
  none: msg("Forge does not film this exercise. Athletes log it by hand: weight, sets and reps."),
  bar: msg("Forge can film this lift with the phone camera and reads bar speed, range of motion and bar path for each rep."),
  jump: msg("Forge can film this jump with the phone camera and reads jump height for each rep."),
  olympic: msg("Forge can record this lift on the phone camera for form review. It does not measure bar path on Olympic lifts yet."),
};

const SQUAT_PATTERNS = new Set(["Squat", "Lunge"]);
const LOWER_BODY_PATTERNS = new Set(["Squat", "Hinge", "Lunge"]);

/** The form faults the camera pipeline checks on this lift, gated as pose-tracking.ts gates them. */
function cameraFaults(e: PublicExercise): string[] {
  if (e.camera !== "bar") return [];
  const pattern = e.movementType ?? "";
  return [
    ...(SQUAT_PATTERNS.has(pattern) ? [msg("Depth"), msg("Forward lean at the bottom")] : []),
    ...(LOWER_BODY_PATTERNS.has(pattern) ? [msg("Knees caving inward"), msg("One hip dropping")] : []),
    ...(e.equipment === "Barbell" ? [msg("Bar path drifting"), msg("Bar tilting between the hands")] : []),
  ];
}

export function ExerciseIndexPage() {
  const t = useT();
  usePageMeta({ ...EXERCISE_INDEX_META, path: EXERCISE_INDEX_PATH, image: "/marketing/shot-program-builder.png" });
  const groups = CATEGORY_ORDER.map((c) => ({ c, items: EXERCISES.filter((e) => e.category === c) })).filter(
    (g) => g.items.length > 0,
  );
  return (
    <MarketingShell>
      <section className="px-4 pb-10 pt-14 md:px-8 md:pt-20">
        <div className="mx-auto max-w-4xl">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-primary/30 bg-primary/10 px-3 py-1 text-xs font-semibold uppercase tracking-wide text-primary">
            <Dumbbell className="h-3.5 w-3.5" />
            {t("Exercise library")}
          </span>
          <h1 className="mt-6 font-display text-4xl font-extrabold uppercase leading-tight tracking-wide md:text-5xl">
            {t("Strength and conditioning exercise library")}
          </h1>
          <p className="mt-6 text-lg text-muted-foreground">
            {t("The {count} exercises coaches build programs from in Forge, each with what it trains, its coaching cues, and whether the phone camera can film it.", { count: EXERCISES.length })}
          </p>
        </div>
      </section>
      <section className="px-4 pb-16 md:px-8">
        <div className="mx-auto max-w-4xl space-y-10">
          {groups.map(({ c, items }) => (
            <div key={c}>
              <h2 className="font-display text-2xl font-bold uppercase tracking-wide">
                {t(CATEGORY_LABEL[c] ?? c)} <span className="text-base text-muted-foreground">({items.length})</span>
              </h2>
              <ul className="mt-4 grid gap-x-6 gap-y-2 sm:grid-cols-2 md:grid-cols-3">
                {items.map((e) => (
                  <li key={e.slug}>
                    <Link href={exercisePath(e.slug)} className="text-sm text-foreground hover:text-primary hover:underline">
                      {t.exercise(e.name)}
                    </Link>
                    <span className="ml-1 text-xs text-muted-foreground">{e.muscleGroup}</span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </section>
    </MarketingShell>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-border p-3">
      <dt className="text-xs uppercase tracking-wide text-muted-foreground">{label}</dt>
      <dd className="mt-1 font-semibold text-foreground">{value}</dd>
    </div>
  );
}

export default function ExercisePage() {
  const t = useT();
  const { slug } = useParams<{ slug: string }>();
  const e = slug ? BY_SLUG.get(slug) : undefined;
  usePageMeta(
    e
      ? { ...exerciseMeta(e), path: exercisePath(e.slug), image: "/marketing/shot-program-builder.png" }
      : { title: "Exercise not found", description: "That exercise is not in Forge's library.", noindex: true },
  );
  if (!e) return <NotFound />;
  const faults = cameraFaults(e);
  const related = EXERCISES.filter((x) => x.muscleGroup === e.muscleGroup && x.slug !== e.slug).slice(0, RELATED_LINKS);
  return (
    <MarketingShell>
      <article className="px-4 pb-16 pt-14 md:px-8 md:pt-20">
        <div className="mx-auto max-w-3xl">
          <nav aria-label={t("Breadcrumb")} className="text-sm text-muted-foreground">
            <Link href={EXERCISE_INDEX_PATH} className="hover:text-foreground">{t("Exercise library")}</Link>
            <span aria-hidden> / </span>
            <span>{t(CATEGORY_LABEL[e.category] ?? e.category)}</span>
          </nav>
          <h1 className="mt-4 font-display text-4xl font-extrabold uppercase leading-tight tracking-wide md:text-5xl">
            {t.exercise(e.name)}
          </h1>

          <h2 className="mt-10 font-display text-2xl font-bold uppercase tracking-wide">{t("What it trains")}</h2>
          <dl className="mt-4 grid gap-3 sm:grid-cols-2">
            <Fact label={t("Main muscle group")} value={e.muscleGroup} />
            {e.secondaryMuscles.length > 0 && <Fact label={t("Also works")} value={e.secondaryMuscles.join(", ")} />}
            {e.movementType && <Fact label={t("Movement pattern")} value={e.movementType} />}
            <Fact label={t("Equipment")} value={e.equipment} />
          </dl>

          {e.caution && (
            <p className="mt-8 flex items-start gap-2 rounded-lg border border-border bg-card p-4 text-foreground">
              <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-primary" aria-hidden />
              <span>{t(e.caution)}</span>
            </p>
          )}

          <DemoVideo slug={e.slug} name={e.name} />

          {e.cues.length > 0 && (
            <>
              <h2 className="mt-10 font-display text-2xl font-bold uppercase tracking-wide">{t("Coaching cues")}</h2>
              <ul className="mt-4 space-y-2">
                {e.cues.map((c) => (
                  <li key={c} className="flex items-start gap-2 text-foreground">
                    <Check className="mt-1 h-4 w-4 shrink-0 text-primary" />
                    <span>{c}</span>
                  </li>
                ))}
              </ul>
            </>
          )}

          {e.sports.length > 0 && (
            <>
              <h2 className="mt-10 font-display text-2xl font-bold uppercase tracking-wide">{t("Sports that use it")}</h2>
              <p className="mt-4 flex items-start gap-2 text-foreground">
                <Trophy className="mt-1 h-4 w-4 shrink-0 text-primary" />
                {e.sports.join(", ")}
              </p>
            </>
          )}

          <ExerciseDetailSections slug={e.slug} name={e.name} />

          <h2 className="mt-10 font-display text-2xl font-bold uppercase tracking-wide">{t("Forge's camera")}</h2>
          <p className="mt-4 flex items-start gap-2 text-foreground">
            <Camera className="mt-1 h-4 w-4 shrink-0 text-primary" />
            {t(CAMERA_LINE[e.camera])}
          </p>
          {faults.length > 0 && (
            <>
              <h3 className="mt-6 font-semibold text-foreground">{t("Form faults the camera looks for")}</h3>
              <ul className="mt-2 list-disc space-y-1 pl-6 text-sm text-muted-foreground">
                {faults.map((f) => (
                  <li key={f}>{t(f)}</li>
                ))}
              </ul>
            </>
          )}
          {(e.camera === "bar" || e.camera === "jump") && (
            <p className="mt-4 rounded-md border border-amber-500/40 bg-amber-500/5 p-3 text-sm text-muted-foreground">
              {t(CAMERA_ACCURACY_SHORT)}{" "}
              <Link href="/camera-validation" className="font-semibold text-primary hover:underline">{t("What the camera has been tested on")}</Link>
            </p>
          )}
          {e.validatedMovementSlug && (
            <p className="mt-3 text-sm">
              <Link href={`/movements/${e.validatedMovementSlug}`} className="font-semibold text-primary hover:underline">
                {t("How this lift was checked against a bar sensor")}
              </Link>
            </p>
          )}

          {related.length > 0 && (
            <>
              <h2 className="mt-10 font-display text-2xl font-bold uppercase tracking-wide">
                {t("More {group} exercises", { group: e.muscleGroup.toLowerCase() })}
              </h2>
              <ul className="mt-4 grid gap-2 sm:grid-cols-2">
                {related.map((r) => (
                  <li key={r.slug}>
                    <Link href={exercisePath(r.slug)} className="text-sm text-foreground hover:text-primary hover:underline">
                      {t.exercise(r.name)}
                    </Link>
                  </li>
                ))}
              </ul>
            </>
          )}

          <div className="mt-12 rounded-xl border border-border bg-surface p-6">
            <p className="font-semibold text-foreground">{t("Program this exercise for a whole team")}</p>
            <p className="mt-2 text-sm text-muted-foreground">
              {t("Coaches build programs from this library in Forge, or describe the goal and let the AI draft the week.")}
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

/** Where in a session the item sits, when it is not the main work. */
const PART_NOTE: Record<PublicExerciseUse["part"], string | null> = {
  warmup: msg("in the warm-up"),
  main: null,
  care: msg("after the main work"),
};

/** One program's prescriptions for the exercise, as the program writes them. */
function useLine(u: PublicExerciseUse, t: ReturnType<typeof useT>): string {
  const note = PART_NOTE[u.part];
  return [prescription(u), u.load, u.rest ? t("rest {time}", { time: u.rest }) : null, note ? t(note) : null]
    .filter(Boolean)
    .join(" · ");
}

/** The library's demo video. Its picture and a play button until it is tapped, so the YouTube
 * player (and its scripts) loads only when somebody wants to watch. */
function DemoVideo({ slug, name }: { slug: string; name: string }) {
  const t = useT();
  const [playing, setPlaying] = useState(false);
  const { videoId } = readExerciseDetail(slug);
  if (!videoId) return null;
  return (
    <section className="mt-10">
      <h2 className="font-display text-2xl font-bold uppercase tracking-wide">{t("Demo video")}</h2>
      <div className="mt-4 aspect-video overflow-hidden rounded-lg border border-border bg-black">
        {playing ? (
          <iframe
            className="h-full w-full"
            src={youTubeEmbedSrc(videoId, "autoplay=1")}
            title={t("{exercise} demo video", { exercise: t.exercise(name) })}
            allow="autoplay; encrypted-media; picture-in-picture"
            allowFullScreen
          />
        ) : (
          <button
            type="button"
            onClick={() => setPlaying(true)}
            className="group relative block h-full w-full"
            aria-label={t("Play the {exercise} demo video", { exercise: t.exercise(name) })}
          >
            <img
              src={`https://img.youtube.com/vi/${videoId}/hqdefault.jpg`}
              alt=""
              width={480}
              height={360}
              loading="lazy"
              className="h-full w-full object-cover opacity-80 group-hover:opacity-100"
            />
            <span className="absolute inset-0 flex items-center justify-center">
              <span className="rounded-full bg-primary p-4 text-primary-foreground shadow-lg">
                <Play className="h-6 w-6" aria-hidden />
              </span>
            </span>
          </button>
        )}
      </div>
      <p className="mt-2 text-xs text-muted-foreground">{t("Plays from YouTube.")}</p>
    </section>
  );
}

/** One swap the same position makes in several programs, said once with the programs named. */
function groupSwaps(swaps: PublicExerciseSwap[]): { swap: PublicExerciseSwap; programs: string[] }[] {
  const groups = new Map<string, { swap: PublicExerciseSwap; programs: string[] }>();
  swaps.forEach((w) => {
    const key = `${w.position}|${w.replace}|${w.with}|${w.reason}`;
    const group = groups.get(key) ?? { swap: w, programs: [] };
    groups.set(key, { ...group, programs: [...group.programs, w.program] });
  });
  return [...groups.values()];
}

/** How Forge's season programs prescribe the exercise, and the position versions that swap it. */
function ExerciseDetailSections({ slug, name }: { slug: string; name: string }) {
  const t = useT();
  const { uses, swaps } = readExerciseDetail(slug);
  const sports = PUBLIC_SPORTS.filter((s) => uses.some((u) => u.sportSlug === s.slug));
  return (
    <>
      {sports.length > 0 && (
        <section className="mt-10">
          <h2 className="font-display text-2xl font-bold uppercase tracking-wide">{t("In Forge's season programs")}</h2>
          <p className="mt-2 text-sm text-muted-foreground">
            {t("Sets, reps, load and rest for {exercise}, as each program writes them.", { exercise: t.exercise(name) })}
          </p>
          <div className="mt-4 space-y-2">
            {sports.map((s, i) => {
              const own = uses.filter((u) => u.sportSlug === s.slug);
              const programs = [...new Set(own.map((u) => u.program))];
              return (
                <details key={s.slug} open={i === 0} className="group rounded-lg border border-border">
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3">
                    <span className="font-semibold text-foreground">{t(s.name)}</span>
                    <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" aria-hidden />
                  </summary>
                  <ul className="space-y-3 border-t border-border px-4 py-3 text-sm">
                    {programs.map((program) => {
                      const lines = own.filter((u) => u.program === program);
                      const phase = lines[0]?.seasonPhase ?? null;
                      return (
                        <li key={program}>
                          <Link href={`${sportPath(s.slug)}#${phaseAnchor(phase)}`} className="font-medium text-foreground hover:text-primary hover:underline">
                            {program}
                          </Link>
                          {phase && <span className="text-muted-foreground"> ({t(SEASON_PHASE_LABEL[phase] ?? phase)})</span>}
                          <ul className="mt-1 space-y-0.5 text-muted-foreground">
                            {[...new Set(lines.map((u) => useLine(u, t)))].map((line) => (
                              <li key={line}>{line}</li>
                            ))}
                          </ul>
                        </li>
                      );
                    })}
                  </ul>
                </details>
              );
            })}
          </div>
        </section>
      )}

      {swaps.length > 0 && (
        <section className="mt-10">
          <h2 className="font-display text-2xl font-bold uppercase tracking-wide">{t("Swaps in the position versions")}</h2>
          <ul className="mt-4 space-y-3 text-sm">
            {groupSwaps(swaps).map(({ swap: w, programs }) => (
              <li key={`${w.position}|${w.replace}|${w.with}|${w.reason}`} className="text-foreground">
                {t("{with} replaces {replace} in the {position} version of: {programs}.", {
                  position: w.position,
                  programs: programs.join(", "),
                  with: t.exercise(w.with),
                  replace: t.exercise(w.replace),
                })}{" "}
                <span className="text-muted-foreground">{w.reason}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
