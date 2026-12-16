import { Link } from "wouter";
import { CameraMetricCaveat } from "@/components/camera-metric-caveat";
import { Button } from "@/components/ui/button";
import { SignupCta } from "@/components/signup-cta";
import {
  Sparkles,
  Video,
  LineChart,
  Apple,
  Trophy,
  ShieldCheck,
  Users,
  MessagesSquare,
  ArrowRight,
  Dumbbell,
  Target,
  CalendarCheck,
  Bot,
  Activity,
  Mail,
  Check,
  DollarSign,
} from "lucide-react";
import { ForgeMark } from "@/components/forge-mark";
import { AppStoreButton, MarketingNav, MarketingFooter } from "@/components/marketing-shell";
import { formatCents, ORG_PER_ATHLETE_CENTS } from "@shared/billing-tiers";
import { HOME_FAQ } from "@shared/home-faq";
import { FEATURE_SIZES, HERO_SIZES, MARKETING_IMAGES, webpSrcSet } from "@shared/marketing-images";
import { CARA_PATH, EXERCISE_INDEX_PATH, PUBLIC_SPORTS, sportPath } from "@shared/public-library";
import { PROOF_PLACEHOLDER, PROOF_SLOT_ASKS, SITE_PROOF } from "@shared/site-proof";
import { useShowProofPlaceholders } from "@/lib/proof-placeholders";
import {
  FREE_AGENT_TIERS,
  FREE_AGENT_TIER_ORDER,
} from "@shared/free-agent-tiers";
import { msg, useT } from "@/i18n";

/** A screenshot dressed up as a little browser window -- same treatment on
 * every feature screenshot so the marketing page reads as one coherent
 * product tour instead of loose, differently-cropped images. */
function BrowserFrame({
  src,
  alt,
  className,
  eager = false,
}: {
  src: string;
  alt: string;
  className?: string;
  /** The hero only. It is the largest thing on the first screen, so it is the LCP element, and
   * a lazy-loaded LCP image is the worst of both: the browser waits for layout to decide it is
   * in view before it even starts the fetch. The route's `preload` in shared/public-routes.ts
   * starts that fetch from the head; this stops the <img> from throwing the head start away. */
  eager?: boolean;
}) {
  return (
    <div
      className={
        "group overflow-hidden rounded-xl border border-border bg-surface shadow-2xl shadow-black/40 " +
        "transition-all duration-300 hover:-translate-y-1 hover:shadow-primary/20 " +
        (className ?? "")
      }
    >
      <div className="flex items-center gap-1.5 border-b border-border bg-surface-elevated px-3 py-2">
        <span className="h-2.5 w-2.5 rounded-full bg-destructive/70" />
        <span className="h-2.5 w-2.5 rounded-full bg-yellow-500/70" />
        <span className="h-2.5 w-2.5 rounded-full bg-success/70" />
      </div>
      {/* WEBP FIRST, PNG AS THE FALLBACK SOURCE.
          These screenshots were ~960kB of PNG across five files and are the heaviest thing a
          first-time visitor downloads -- PNG is lossless, which nothing needs for a picture of a
          dashboard. The .webp siblings are committed next to the originals (see
          scripts/optimize-marketing-images.mjs) and cut that by about 60%. The PNG stays as the
          <source> fallback and as the file a designer edits.

          loading/decoding are set for the same reason: all but the hero sit below the fold, so
          blocking first paint on them is pure cost. */}
      {/* SIZED AND RESPONSIVE (2026-12-16). width/height are the PNG's own, so the browser keeps
          the box before the file arrives (no layout shift); h-auto keeps the attribute from
          fixing the height. srcset offers 800w, 1600w and full width, so a phone downloads a
          fraction of the 3200px screenshot. */}
      <picture>
        <source srcSet={webpSrcSet(src)} sizes={eager ? HERO_SIZES : FEATURE_SIZES} type="image/webp" />
        <img
          src={src}
          alt={alt}
          width={MARKETING_IMAGES[src]?.width}
          height={MARKETING_IMAGES[src]?.height}
          className="block h-auto w-full"
          loading={eager ? "eager" : "lazy"}
          decoding="async"
          // Lowercase on purpose: React 18 does not know `fetchPriority` and warns on it (seen
          // on the build-time render); as a plain attribute it reaches the browser unchanged.
          {...(eager ? { fetchpriority: "high" } : {})}
        />
      </picture>
    </div>
  );
}

function GlowBlob({ className }: { className: string }) {
  return (
    <div
      aria-hidden
      className={"pointer-events-none absolute rounded-full bg-primary/25 blur-[100px] " + className}
    />
  );
}

const STATS = [
  { value: "150+", label: msg("Exercises in the library") },
  { value: "20+", label: msg("Sports with tailored programming") },
  { value: "5+", label: msg("AI features built in") },
  { value: "0", label: msg("Extra hardware required") },
];

const AI_CARDS = [
  {
    icon: Video,
    title: msg("AI Form Check"),
    body: msg("On AI Coach + Video, film a set on the phone that's already recording it and get feedback on bar path, depth, and rep quality, the same kind of notes a coach standing right there would give."),
  },
  {
    icon: Bot,
    title: msg("AI Chat Coach"),
    body: msg("Free Agents on an AI Coach plan get a training partner built into the app, ask a question about today's session and get an answer that already knows the program, the numbers, and the history."),
  },
  {
    icon: Activity,
    title: msg("Smart Autoregulation"),
    body: msg("When a wellness check-in comes back rough, Forge adjusts what it recommends instead of pretending nothing changed."),
  },
  {
    icon: Mail,
    title: msg("Smart Goals & Digests"),
    body: msg("Ask for a target and get one grounded in actual numbers, then, on an AI Coach plan, get a plain-language recap of the week without opening a single chart."),
  },
];

const FEATURE_CARDS = [
  {
    icon: ShieldCheck,
    title: msg("Injury-risk aware"),
    body: msg("Acute:chronic workload ratios and leg-drive asymmetry are calculated automatically from logged sets, flagging risk before it becomes an injury report."),
  },
  {
    icon: CalendarCheck,
    title: msg("Compliance, handled"),
    body: msg("NCAA/CARA time-log tracking runs quietly in the background, so a coach never has to reconstruct hours after the fact."),
  },
  {
    icon: MessagesSquare,
    title: msg("One team board"),
    body: msg("Announcements, Q&A, and coach-to-athlete feedback live in one place instead of scattered across texts and group chats."),
  },
  {
    icon: Users,
    title: msg("Built for whole programs"),
    body: msg("Assistant coaches share a roster, teams get their own invite codes, and every athlete's history stays intact as they move between them."),
  },
];

const AUDIENCES = [
  {
    icon: Dumbbell,
    title: msg("Coaches"),
    body: msg("Build programs in minutes with an AI that understands periodization, assign them to a whole roster, and see exactly how every athlete is responding, not just whether they showed up."),
  },
  {
    icon: Target,
    title: msg("Athletes"),
    body: msg("Open today's workout and everything is already there: sets, video, last time's numbers, and a rest timer that knows the difference between a superset and a straight set."),
  },
  {
    icon: Sparkles,
    title: msg("Free Agents"),
    body: msg("Training on your own? Forge's AI becomes your coach, building programs, answering questions, and adjusting based on how you're actually recovering."),
  },
];

// Derived from the shared pricing modules, never re-typed here. This page
// used to declare its own FREE_AGENT_TIERS ("Base $29.99 / Pro $39.99") and
// its own COACH_SEAT_TIERS (four seat bands with Base/Pro columns), neither
// of which matched what /pricing renders one click deeper from the same
// shared source -- different tier names and roughly 3x the price for the
// same product. The pricing section happened to be hidden behind
// PRICING_SECTION_LIVE, so nobody ever saw the two pages disagree, which is
// exactly why it survived. Deriving removes the possibility.
// EVERY LINE HERE IS DERIVED FROM A FLAG, because two of them were not and both were wrong.
//
// "AI program builder" was listed unconditionally, including on Basic -- whose own description
// says "No AI coach" and whose entitlement refuses the builder (requirePaidAiAccess reads
// hasAiChat for it). And "Camera bar-velocity, sprint & jump tracking" was on all three, which
// stopped being true the moment camera access was gated to the video tier. A marketing page
// promising a feature the entitlement refuses is the worst kind of wrong: the buyer finds out
// after paying.
const FREE_AGENT_CARDS = FREE_AGENT_TIER_ORDER.map((id) => {
  const tier = FREE_AGENT_TIERS[id];
  return {
    name: tier.label,
    price: formatCents(tier.monthlyPriceCents),
    // Shown under the feature list on the camera tier only -- see
    // CAMERA_ACCURACY_PURCHASE_WARNING. This is a price card, so it is the purchase warning
    // rather than the general caveat.
    warnsAboutCamera: tier.hasVideoFormCheck,
    features: [
      msg("Training and nutrition logging"),
      msg("Exercise library"),
      // Every plan, Basic included: the swap, "make this easier" and the pain substitution are
      // small model calls kept on Basic on purpose (2026-11-17).
      msg("Smart exercise swaps and easier options"),
      ...(tier.hasAiChat ? [msg("AI chat coach"), msg("AI program builder")] : []),
      ...(tier.hasSkills ? [msg("Skill programs and the Skill Bank"), msg("Timed skill sessions")] : []),
      ...(tier.hasVideoFormCheck
        ? [
            msg("Camera bar-velocity, sprint and jump tracking"),
            msg("AI form-check on your lifts"),
            msg("Form-check video logging"),
          ]
        : []),
    ],
  };
});

/** THE PRICING TABLE ON THE HOME PAGE (2026-12-16, the SEO pass). It had been built and hidden
 * behind PRICING_SECTION_LIVE since before billing went live (2026-10-11), with a sample-roster
 * table and an "off-season is free" line /pricing never says. It is visible now and says only
 * what /pricing says: every price is read from the constants that charge it, and the camera
 * plan's row carries the purchase warning. */
const PRICE_ROWS = [
  {
    name: msg("Coach"),
    price: msg("Free"),
    unit: null,
    includes: msg("A coach account, the program builder, the exercise library and your roster. The camera and the AI tools come with a program plan."),
    warnsAboutCamera: false,
  },
  {
    name: msg("School or club"),
    price: formatCents(ORG_PER_ATHLETE_CENTS),
    unit: msg("per athlete / month"),
    includes: msg("The athletes on your roster at one rate, with no account fee, no minimum and no roster limit. The coach gets the AI tools, and every athlete gets the camera, skills, their coach's programs, video review, nutrition targets and photo food logging."),
    warnsAboutCamera: false,
  },
  ...FREE_AGENT_CARDS.map((tier) => ({
    name: tier.name,
    price: tier.price,
    unit: msg("/ month"),
    includes: null as string | null,
    features: tier.features,
    warnsAboutCamera: tier.warnsAboutCamera,
  })),
];

/** Testimonial boxes shown as "[ADD PROOF]" placeholders when ?proof is on (shared/site-proof.ts). */
const TESTIMONIAL_SLOTS = 3;

export default function LandingPage() {
  const t = useT();
  const showProof = useShowProofPlaceholders();
  return (
    <div className="min-h-screen overflow-x-clip bg-background text-foreground">
      {/* Nav and footer are shared with the audience and validation pages -- see
          components/marketing-shell.tsx. They were inline here until those pages existed, at
          which point three hand-kept copies of one nav became three places a new link gets
          added to two of. */}
      <MarketingNav />

      {/* ---------------- Hero ---------------- */}
      <section className="relative isolate overflow-hidden px-4 pb-20 pt-16 md:px-8 md:pb-28 md:pt-24">
        <GlowBlob className="-left-32 -top-32 h-96 w-96" />
        <GlowBlob className="-right-32 top-40 h-96 w-96 bg-primary/15" />
        <div className="relative mx-auto max-w-4xl text-center">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-primary/30 bg-primary/10 px-3 py-1 text-xs font-semibold uppercase tracking-wide text-primary">
            <Sparkles className="h-3.5 w-3.5" />
            {t("AI-powered strength & conditioning")}
          </span>
          {/* THE H1 CARRIES THE SEARCH TERM (2026-12-16, the SEO pass). The old three-line slogan
              stays as the tagline above it, smaller, so the page still opens on the brand voice. */}
          <p className="mt-6 font-display text-xl font-bold uppercase tracking-wide md:text-2xl">
            {t("Coach smarter.")} <span className="text-primary">{t("Train harder.")}</span> {t("Perform better.")}
          </p>
          <h1 className="mt-4 font-display text-4xl font-extrabold uppercase leading-[1.05] tracking-wide md:text-6xl">
            {t("Strength & conditioning software that builds the program for you")}
          </h1>
          {/* One plain paragraph a search engine or an AI answer can quote whole. Every clause is a
              feature the code has: the AI builder, set/meal/check-in logging, and the coach's
              workload (ACWR), CARA compliance and risk flags. */}
          <p className="mx-auto mt-6 max-w-2xl text-lg text-muted-foreground" data-testid="hero-summary">
            {t("Forge Performance Systems is strength and conditioning software for coaches and athletes. A coach describes the training goal and Forge's AI drafts the full program: exercises, sets, reps, supersets and rest. Athletes log sets, meals and wellness check-ins on their phone, and the coach sees workload, compliance and injury-risk flags for the whole roster.")}
          </p>
          <div className="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row">
            <SignupCta size="lg" className="w-full sm:w-auto">
              {t("Get Started")}
              <ArrowRight className="h-4 w-4" />
            </SignupCta>
            <Link href="/login">
              <Button size="lg" variant="outline" className="w-full sm:w-auto">
                {t("Log In")}
              </Button>
            </Link>
          </div>
          <div className="mt-4 flex justify-center">
            <AppStoreButton />
          </div>
          {/* WHAT IT COSTS, SAID TRUTHFULLY (2026-11-21). This line read "Free to get started, no
              credit card required" after a new Free Agent started needing a plan at signup. The
              price is read from the plan table so it cannot drift from what is charged. */}
          <p className="mt-3 text-xs text-muted-foreground" data-testid="hero-what-it-costs">
            {t("Coaches start free. Athletes training on their own pick a plan from {price} a month.", {
              price: formatCents(FREE_AGENT_TIERS.basic.monthlyPriceCents),
            })}
          </p>
        </div>

        <div className="relative mx-auto mt-16 max-w-5xl">
          <BrowserFrame src="/marketing/shot-dashboard.png" alt={t("Forge coach dashboard")} eager />
        </div>
      </section>

      {/* ---------------- Stat bar ---------------- */}
      <section className="border-y border-border bg-surface px-4 py-10 md:px-8">
        <div className="mx-auto grid max-w-5xl grid-cols-2 gap-6 text-center md:grid-cols-4">
          {STATS.map((s) => (
            <div key={s.label}>
              <p className="font-display text-4xl font-extrabold text-primary">{s.value}</p>
              <p className="mt-1 text-sm text-muted-foreground">{t(s.label)}</p>
            </div>
          ))}
        </div>
      </section>

      {/* ---------------- Feature: AI Program Builder ---------------- */}
      <section className="px-4 py-20 md:px-8 md:py-28">
        <div className="mx-auto grid max-w-6xl items-center gap-12 md:grid-cols-2">
          <div>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-primary/30 bg-primary/10 px-3 py-1 text-xs font-semibold uppercase tracking-wide text-primary">
              <Sparkles className="h-3.5 w-3.5" />
              {t("AI program builder")}
            </span>
            <h2 className="mt-4 font-display text-4xl font-bold uppercase tracking-wide md:text-5xl">
              {t("Describe the program.")}
              <br />
              {t("Watch it get built.")}
            </h2>
            <p className="mt-4 text-muted-foreground">
              {t("Tell Forge's AI what you're training for, a 5-day collegiate baseball split, a return-to-play block, a 4-week peaking cycle, and it drafts the whole thing: exercises, sets, reps, supersets, and rest, pulled from your own exercise library. Keep chatting with it right inside the builder to adjust anything, on any program, at any time.")}
            </p>
          </div>
          <BrowserFrame
            src="/marketing/shot-program-builder.png"
            alt={t("AI program builder building a training week")}
          />
        </div>
      </section>

      {/* ---------------- AI throughout Forge ---------------- */}
      <section className="relative isolate overflow-hidden border-y border-primary/20 bg-surface px-4 py-20 md:px-8 md:py-28">
        <GlowBlob className="left-1/2 top-1/2 h-[32rem] w-[32rem] -translate-x-1/2 -translate-y-1/2 bg-primary/10" />
        <div className="relative mx-auto max-w-6xl">
          <div className="mx-auto max-w-2xl text-center">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-primary/30 bg-primary/10 px-3 py-1 text-xs font-semibold uppercase tracking-wide text-primary">
              <Bot className="h-3.5 w-3.5" />
              {t("AI, everywhere that matters")}
            </span>
            <h2 className="mt-4 font-display text-4xl font-bold uppercase tracking-wide md:text-5xl">
              {t("Not a chatbot bolted on the side")}
            </h2>
            <p className="mt-4 text-muted-foreground">
              {t("The AI program builder is just the start. The same intelligence shows up everywhere training actually takes time, reading form, reading recovery, and turning raw numbers into plain answers.")}
            </p>
          </div>
          <div className="mt-12 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
            {AI_CARDS.map((f) => (
              <div
                key={f.title}
                className="rounded-xl border border-primary/20 bg-background p-6 transition-colors hover:border-primary/50"
              >
                <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-primary/15 text-primary">
                  <f.icon className="h-5 w-5" />
                </div>
                <h3 className="mt-4 font-semibold">{t(f.title)}</h3>
                <p className="mt-2 text-sm text-muted-foreground">{t(f.body)}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ---------------- Feature: Analytics ---------------- */}
      <section className="bg-surface px-4 py-20 md:px-8 md:py-28">
        <div className="mx-auto grid max-w-6xl items-center gap-12 md:grid-cols-2">
          <div className="order-2 md:order-1">
            <BrowserFrame src="/marketing/shot-analytics.png" alt={t("Muscle load map analytics")} />
          </div>
          <div className="order-1 md:order-2">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-primary/30 bg-primary/10 px-3 py-1 text-xs font-semibold uppercase tracking-wide text-primary">
              <LineChart className="h-3.5 w-3.5" />
              {t("Real analytics")}
            </span>
            <h2 className="mt-4 font-display text-4xl font-bold uppercase tracking-wide md:text-5xl">
              {t("Know exactly where")}
              <br />
              {t("the load is going.")}
            </h2>
            <p className="mt-4 text-muted-foreground">
              {t("Every logged set rolls up into a muscle load map, weekly volume and intensity trends, and an acute:chronic workload ratio, automatically, with zero extra data entry.")}
            </p>
            {/* NO CAMERA NUMBER IS SOLD HERE (2026-12-16). This section used to promise bar speed and
                jump height from the camera and then, in a red box under it, say those numbers are
                not accurate. The selling line is gone; the full statement of what the camera has
                been tested on lives on /camera-validation, and the camera plan's price card below
                still carries the purchase warning (video-tier-warns-before-purchase.test.ts). */}
            <Link href="/camera-validation" className="mt-6 inline-flex items-center gap-2 text-sm font-semibold text-primary hover:underline">
              <Video className="h-4 w-4 shrink-0" />
              {t("What the camera has been tested on")}
              <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
        </div>
      </section>

      {/* ---------------- Feature: Gamification ---------------- */}
      <section className="px-4 py-20 md:px-8 md:py-28">
        <div className="mx-auto grid max-w-6xl items-center gap-12 md:grid-cols-2">
          <div>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-primary/30 bg-primary/10 px-3 py-1 text-xs font-semibold uppercase tracking-wide text-primary">
              <Trophy className="h-3.5 w-3.5" />
              {t("Gamification")}
            </span>
            <h2 className="mt-4 font-display text-4xl font-bold uppercase tracking-wide md:text-5xl">
              {t("Every milestone.")}
              <br />
              {t("Earned and saved.")}
            </h2>
            <p className="mt-4 text-muted-foreground">
              {t("Trophies stack like a real collection, every threshold an athlete ever crosses stays unlocked, even after a streak breaks. Locked ones stay visible too, greyed out with exactly what it takes to earn them, so the next goal is never a mystery. Team leaderboards and daily streaks turn consistency into something everyone can see, not just a number sitting in the coach's spreadsheet.")}
            </p>
          </div>
          <BrowserFrame src="/marketing/shot-trophies.png" alt={t("Athlete trophy case")} />
        </div>
      </section>

      {/* ---------------- Feature: Nutrition ---------------- */}
      <section className="bg-surface px-4 py-20 md:px-8 md:py-28">
        <div className="mx-auto grid max-w-6xl items-center gap-12 md:grid-cols-2">
          <div className="order-2 md:order-1">
            <BrowserFrame src="/marketing/shot-nutrition.png" alt={t("Food log with macro tracking")} />
          </div>
          <div className="order-1 md:order-2">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-primary/30 bg-primary/10 px-3 py-1 text-xs font-semibold uppercase tracking-wide text-primary">
              <Apple className="h-3.5 w-3.5" />
              {t("Nutrition")}
            </span>
            <h2 className="mt-4 font-display text-4xl font-bold uppercase tracking-wide md:text-5xl">
              {t("Log a meal")}
              <br />
              {t("in seconds.")}
            </h2>
            <p className="mt-4 text-muted-foreground">
              {t("Scan a barcode or type it in (or snap a photo, on a coach's team or an AI Coach plan), Forge fills in the macros (and the micros) automatically and rolls them up against whatever targets the coach set. No spreadsheets, no manual math, just a running total that updates the moment food gets logged.")}
            </p>
          </div>
        </div>
      </section>

      {/* ---------------- Feature grid ---------------- */}
      <section className="px-4 py-20 md:px-8 md:py-28">
        <div className="mx-auto max-w-6xl">
          <div className="mx-auto max-w-2xl text-center">
            <h2 className="font-display text-4xl font-bold uppercase tracking-wide md:text-5xl">
              {t("Everything else a program needs")}
            </h2>
            <p className="mt-4 text-muted-foreground">
              {t("Forge isn't just a program builder, it's the whole operation, from injury-risk flagging to the compliance report.")}
            </p>
          </div>
          <div className="mt-12 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
            {FEATURE_CARDS.map((f) => (
              <div key={f.title} className="rounded-xl border border-border bg-surface p-6">
                <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-primary/15 text-primary">
                  <f.icon className="h-5 w-5" />
                </div>
                <h3 className="mt-4 font-semibold">{t(f.title)}</h3>
                <p className="mt-2 text-sm text-muted-foreground">{t(f.body)}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ---------------- Audiences ---------------- */}
      <section className="bg-surface px-4 py-20 md:px-8 md:py-28">
        <div className="mx-auto max-w-6xl">
          <div className="mx-auto max-w-2xl text-center">
            <h2 className="font-display text-4xl font-bold uppercase tracking-wide md:text-5xl">
              {t("Built for every seat on the team")}
            </h2>
          </div>
          <div className="mt-12 grid gap-6 md:grid-cols-3">
            {AUDIENCES.map((a) => (
              <div
                key={a.title}
                className="rounded-xl border border-border bg-background p-8 text-center"
              >
                <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-primary text-primary-foreground">
                  <a.icon className="h-6 w-6" />
                </div>
                <h3 className="mt-4 font-display text-xl font-bold uppercase tracking-wide">
                  {t(a.title)}
                </h3>
                <p className="mt-2 text-sm text-muted-foreground">{t(a.body)}</p>
              </div>
            ))}
          </div>
          <p className="mx-auto mt-8 max-w-2xl text-center text-sm text-muted-foreground">
            {t("On a coach's team, every athlete gets the camera, skills, their coach's programs, video review, nutrition targets and photo food logging included. The AI coach is for athletes training on their own.")}
          </p>
        </div>
      </section>

      {/* ---------------- Pricing ---------------- */}
      <section className="bg-surface px-4 py-20 md:px-8 md:py-28" id="pricing" aria-labelledby="home-pricing">
        <div className="mx-auto max-w-5xl">
          <div className="mx-auto max-w-2xl text-center">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-primary/30 bg-primary/10 px-3 py-1 text-xs font-semibold uppercase tracking-wide text-primary">
              <DollarSign className="h-3.5 w-3.5" />
              {t("Pricing")}
            </span>
            <h2 id="home-pricing" className="mt-4 font-display text-4xl font-bold uppercase tracking-wide md:text-5xl">
              {t("What Forge costs")}
            </h2>
          </div>
          {/* A table from 640px up; below it each row stacks into a card (plan and price, then what it
              includes), so a phone never scrolls the table sideways. */}
          <div className="mt-10 rounded-xl border border-border bg-background">
            <table className="block w-full text-left text-sm sm:table" data-testid="home-pricing-table">
              <thead className="hidden border-b border-border text-xs uppercase tracking-wide text-muted-foreground sm:table-header-group">
                <tr>
                  <th scope="col" className="px-4 py-3 font-semibold">{t("Plan")}</th>
                  <th scope="col" className="px-4 py-3 font-semibold">{t("Price")}</th>
                  <th scope="col" className="px-4 py-3 font-semibold">{t("What it includes")}</th>
                </tr>
              </thead>
              <tbody className="block sm:table-row-group">
                {PRICE_ROWS.map((row) => (
                  <tr key={row.name} className="block border-b border-border/60 px-4 py-4 align-top last:border-0 sm:table-row sm:p-0">
                    <th scope="row" className="inline font-semibold text-foreground sm:table-cell sm:px-4 sm:py-4">{t(row.name)}</th>
                    <td className="ml-2 inline whitespace-nowrap font-display text-lg font-bold text-foreground sm:ml-0 sm:table-cell sm:px-4 sm:py-4">
                      {t(row.price)}
                      {row.unit && <span className="ml-1 text-xs font-normal text-muted-foreground sm:ml-0 sm:block">{t(row.unit)}</span>}
                    </td>
                    <td className="mt-3 block text-muted-foreground sm:mt-0 sm:table-cell sm:px-4 sm:py-4">
                      {row.includes && <p>{t(row.includes)}</p>}
                      {"features" in row && row.features && (
                        <ul className="space-y-1">
                          {row.features.map((f) => (
                            <li key={f} className="flex items-start gap-2">
                              <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
                              <span>{t(f)}</span>
                            </li>
                          ))}
                        </ul>
                      )}
                      {row.warnsAboutCamera && <CameraMetricCaveat variant="purchase" className="mt-3" />}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-4 text-center text-sm text-muted-foreground">
            <Link href="/pricing" className="font-semibold text-primary hover:underline">
              {t("Full pricing, add-ons and examples by roster size")}
            </Link>
          </p>
        </div>
      </section>

      {/* ---------------- Programs, tools and free template ---------------- */}
      {/* THE HOME PAGE LINKS EVERY HUB (2026-12-16): a page nothing links to is found only through
          the sitemap. /in-season-template was one of those until now. */}
      <section className="bg-surface px-4 py-20 md:px-8" aria-labelledby="home-by-sport">
        <div className="mx-auto max-w-5xl">
          <h2 id="home-by-sport" className="text-center font-display text-4xl font-bold uppercase tracking-wide md:text-5xl">
            {t("Strength and conditioning programs by sport")}
          </h2>
          <ul className="mt-10 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
            {PUBLIC_SPORTS.map((sport) => (
              <li key={sport.slug}>
                <Link
                  href={sportPath(sport.slug)}
                  className="flex h-full items-center justify-between gap-2 rounded-lg border border-border bg-background p-3 text-sm font-semibold text-foreground hover:border-primary"
                >
                  {t("{sport} program", { sport: t(sport.name) })}
                  <ArrowRight className="h-4 w-4 shrink-0 text-primary" />
                </Link>
              </li>
            ))}
          </ul>
          <div className="mt-6 grid gap-3 sm:grid-cols-3">
            <Link href="/in-season-template" className="rounded-lg border border-primary/40 bg-primary/5 p-4 hover:border-primary">
              <p className="font-semibold text-foreground">{t("Free in-season lifting template")}</p>
              <p className="mt-1 text-sm text-muted-foreground">{t("A printable 2-day in-season lift for a high school team.")}</p>
            </Link>
            <Link href={EXERCISE_INDEX_PATH} className="rounded-lg border border-border bg-background p-4 hover:border-primary">
              <p className="font-semibold text-foreground">{t("Exercise library")}</p>
              <p className="mt-1 text-sm text-muted-foreground">{t("What each exercise trains, with its coaching cues.")}</p>
            </Link>
            <Link href={CARA_PATH} className="rounded-lg border border-border bg-background p-4 hover:border-primary">
              <p className="font-semibold text-foreground">{t("NCAA CARA hour tracking")}</p>
              <p className="mt-1 text-sm text-muted-foreground">{t("How Forge times training and reports hours against the cap.")}</p>
            </Link>
          </div>
        </div>
      </section>

      {/* ---------------- What coaches say (only real words, see shared/site-proof.ts) ---------------- */}
      {(SITE_PROOF.testimonials.length > 0 || SITE_PROOF.result || showProof) && (
        <section className="px-4 py-20 md:px-8" aria-labelledby="home-proof">
          <div className="mx-auto max-w-5xl">
            <h2 id="home-proof" className="text-center font-display text-4xl font-bold uppercase tracking-wide md:text-5xl">
              {t("What coaches say")}
            </h2>
            <div className="mt-10 grid gap-6 md:grid-cols-3">
              {SITE_PROOF.testimonials.map((q) => (
                <figure key={q.name} className="rounded-xl border border-border bg-surface p-6">
                  <blockquote className="text-foreground">{`\u201C${q.quote}\u201D`}</blockquote>
                  <figcaption className="mt-4 text-sm text-muted-foreground">
                    <span className="font-semibold text-foreground">{q.name}</span>, {q.role}, {q.organization}
                  </figcaption>
                </figure>
              ))}
              {showProof &&
                Array.from({ length: Math.max(0, TESTIMONIAL_SLOTS - SITE_PROOF.testimonials.length) }, (_, i) => (
                  <p key={i} className="rounded-xl border-2 border-dashed border-amber-500 bg-amber-500/10 p-6 text-sm font-semibold text-amber-600" data-testid="proof-placeholder">
                    {PROOF_PLACEHOLDER} {PROOF_SLOT_ASKS.testimonial}
                  </p>
                ))}
            </div>
            {SITE_PROOF.result && <p className="mx-auto mt-8 max-w-3xl text-center text-lg text-foreground">{SITE_PROOF.result}</p>}
            {showProof && !SITE_PROOF.result && (
              <p className="mx-auto mt-8 max-w-3xl rounded-xl border-2 border-dashed border-amber-500 bg-amber-500/10 p-6 text-center text-sm font-semibold text-amber-600" data-testid="proof-placeholder">
                {PROOF_PLACEHOLDER} {PROOF_SLOT_ASKS.result}
              </p>
            )}
          </div>
        </section>
      )}

      {/* ---------------- FAQ ---------------- */}
      {/* The FAQPage JSON-LD for "/" is built from this same list (shared/home-faq.ts), so the
          markup can only ever describe questions a visitor can read here. */}
      <section className="px-4 py-20 md:px-8 md:py-28" aria-labelledby="home-faq">
        <div className="mx-auto max-w-3xl">
          <h2 id="home-faq" className="text-center font-display text-4xl font-bold uppercase tracking-wide md:text-5xl">
            {t("Questions coaches ask")}
          </h2>
          <div className="mt-10 divide-y divide-border">
            {HOME_FAQ.map((f) => (
              <div key={f.question} className="py-5">
                <h3 className="font-semibold text-foreground">{t(f.question)}</h3>
                <p className="mt-2 text-sm text-muted-foreground">{t(f.answer)}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ---------------- Final CTA ---------------- */}
      <section className="relative isolate overflow-hidden px-4 py-24 text-center md:px-8">
        <GlowBlob className="left-1/2 top-0 h-96 w-96 -translate-x-1/2" />
        <div className="relative mx-auto max-w-2xl">
          <ForgeMark className="mx-auto h-14 w-14 rounded-xl" />
          <h2 className="mt-6 font-display text-4xl font-extrabold uppercase tracking-wide md:text-5xl">
            {t("Ready to forge better athletes?")}
          </h2>
          <p className="mt-4 text-muted-foreground">
            {t("Create your account and build your first program in the next five minutes.")}
          </p>
          <div className="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row">
            <SignupCta size="lg" className="w-full sm:w-auto">
              {t("Get Started")}
              <ArrowRight className="h-4 w-4" />
            </SignupCta>
            <Link href="/login">
              <Button size="lg" variant="outline" className="w-full sm:w-auto">
                {t("Log In")}
              </Button>
            </Link>
          </div>
        </div>
      </section>

      {/* ---------------- Footer ---------------- */}
      <MarketingFooter />
    </div>
  );
}
