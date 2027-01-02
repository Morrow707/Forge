import { canonicalSport } from "./exercise-taxonomy";
import { PROMO_TARGETS } from "./promo-codes";
import { BRAND_HEADING_FONT_IDS, BRAND_SLUG_PATTERN } from "./branding-options";
import { profileKeysFor } from "./movement-profile-key";
import {
  pgTable,
  serial,
  text,
  integer,
  boolean,
  timestamp,
  date,
  pgEnum,
  uniqueIndex,
  varchar,
  json,
  index,
  real,
  uuid,
  bigint,
  type AnyPgColumn,
} from "drizzle-orm/pg-core";
import { relations, sql } from "drizzle-orm";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";
import type { AddOnTerm } from "./add-on-terms";
import { QUIZ_QUESTION_TYPES, type QuizQuestionType, type QuizQuestionPayload } from "./class-quiz-grading";
import { CLASS_READING_LEVELS, type ClassReadingLevel } from "./class-reading-level";
import { reviewEventPayloadSchema } from "./video-review";
import { NUTRITION_TARGET_FIELDS, type NutritionTargetKey } from "./nutrition-target-fields";
import { PASSWORD_RULES } from "./password-rules";
import { BODY_PAIN_PARTS } from "./wellness";
import type { WidgetLayoutEntry } from "./dashboard-widgets";
import type { RosterGroup } from "./roster-groups";
import {
  MAX_WARMUP_DURATION_SECONDS,
  MAX_WARMUP_ITEMS,
  MAX_WARMUP_NOTE_LENGTH,
  MAX_WARMUP_REPS_LENGTH,
  MAX_WARMUP_SETS,
  type WarmupBlock,
} from "./program-day-warmup";
import type { ProgramLayers } from "./season-program-layers";
import {
  EXERCISE_JOINTS,
  EXERCISE_PURPOSES,
  MAX_CAUTION_NOTE_LENGTH,
  MAX_POSITION_LENGTH,
  MAX_TAGGED_POSITIONS,
  PROGRAM_SEASON_PHASES,
  normalizePositions,
} from "./exercise-tags";

// Per-field hex overrides for a coach's athletes' exercise-logging screen --
// see users.exercisePageTheme's own comment below for the gating story.
// Every field optional/independent; unset means Forge's own default for
// that one piece specifically, not "reset the whole theme."
export type ExercisePageTheme = {
  backdropColor?: string;
  watchDemoColor?: string;
  completedSetColor?: string;
  navArrowColor?: string;
};
import {
  BILLING_TIER_ORDER,
  ALL_ADD_ON_IDS,
  type BillingTierId,
  type AddOnId,
  MAX_BANDED_ATHLETES,
} from "./billing-tiers";
import {
  FREE_AGENT_TIERS,
  ALL_FREE_AGENT_TIER_IDS,
  FREE_AGENT_ADD_ON_ORDER,
  type FreeAgentTierId,
  type FreeAgentAddOnId,
} from "./free-agent-tiers";
import type { SkillFaultThresholds } from "./skill-fault-thresholds";
import { SKILL_FAULT_THRESHOLD_BOUNDS } from "./skill-fault-thresholds";
import type { CoachFeature } from "./team-features";
import { COACH_FEATURES } from "./team-features";
import type { CoachSection } from "./coach-sections";
import { COACH_SECTIONS } from "./coach-sections";
import { STAFF_KINDS, type StaffKind } from "./staff-kinds";

// Owned and populated by connect-pg-simple at runtime, not by our own code --
// declared here purely so drizzle-kit's live-diff sees it as an already-
// accounted-for table. Without this, `drizzle-kit push` treats it as an
// unclaimed table and guesses it might be a "rename" source whenever a new
// table is added to the schema, which can silently abort the rest of that
// push (see: assignment_correctives/session rename-ambiguity prompt on a
// non-interactive build, which aborted before the users.preferred_weight_unit
// column got added).
export const session = pgTable(
  "session",
  {
    sid: varchar("sid").primaryKey().notNull(),
    sess: json("sess").notNull(),
    expire: timestamp("expire", { precision: 6 }).notNull(),
  },
  (table) => ({
    expireIdx: index("IDX_session_expire").on(table.expire),
  }),
);

// "guardian" is a permanently-linked, read-mostly account for a minor
// athlete's parent/guardian (see guardianLinks below) -- never self-
// registers through /api/auth/signup, only ever created by claiming a
// guardianInvites token.
export const roleEnum = pgEnum("role", ["coach", "athlete", "admin", "guardian"]);
export const weightUnitEnum = pgEnum("weight_unit", ["lbs", "kg"]);
export const weightModeEnum = pgEnum("weight_mode", [
  "numeric",
  "bodyweight",
  "band",
  "box",
]);
export const boxHeightUnitEnum = pgEnum("box_height_unit", ["in", "m"]);
// An athlete's own after-the-fact tag on one of their per-set form-check
// videos -- "best" and "worst" are the two ends of the comparison view
// (see set-video-review.tsx), not a rating scale. At most one set per
// exercise/day should carry each value, but that's enforced client-side
// (re-tagging one set clears the flag off whichever set had it), not by a
// DB constraint -- nothing downstream depends on that invariant holding.
export const formCheckFlagEnum = pgEnum("form_check_flag", ["best", "worst"]);
export const lateralityEnum = pgEnum("laterality", ["bilateral", "unilateral"]);
// Which side an individual set or result belongs to -- distinct from lateralityEnum above, which
// says whether a thing is done per side at all. Declared here, above workoutSetEntries, because a
// pgEnum is a const and a table that names it has to come after it. (It lived beside the movement
// screen tables until 2026-11-06; the comment there says what it is for on a result.)
export const bodySideEnum = pgEnum("body_side", ["left", "right"]);
// Coach-only quick-glance status, toggled by the coach as an athlete gets
// hurt/recovers -- never surfaced to the athlete themselves (see PublicUser).
export const healthStatusEnum = pgEnum("health_status", ["healthy", "hurt"]);
// Where the athlete currently is in their competitive calendar -- feeds the
// AI's SEASON_PHASE_TRAINING_PRINCIPLES directly instead of relying on the
// athlete/coach happening to mention it in free text. Self-reported, same
// "just a profile field" treatment as sport/position below; null means
// unset, not "off-season" -- the AI still asks/infers from context when null.
export const seasonPhaseEnum = pgEnum("season_phase", [
  "off_season",
  "pre_season",
  "in_season",
  "taper",
]);
// Self-reported, same "just a profile field" treatment as sport/position
// above -- null means unset. Collected specifically so it's available (only
// ever in aggregate, never alongside a name) for the admin's platform-wide
// trends view; not otherwise used by any per-athlete feature today.
export const genderEnum = pgEnum("gender", [
  "male",
  "female",
  "non_binary",
  "prefer_not_to_say",
]);
// Self-reported training-style preference, fed directly to the AI program
// builder as a strong signal alongside whatever the coach's/athlete's
// prompt text implies -- see COMBINATION_EXERCISE_TRAINING_PRINCIPLES in
// storage.ts. Null means unset/no preference, not "traditional" -- the AI
// still infers from the request's own wording when this is null.
// "traditional" = standard compound-main-lift-plus-isolation-accessory
// programming; "combination_circuit" = prioritize chained, multi-pattern
// exercises for a time-efficient, heart-rate-elevating session over
// loading any one pattern heavy.
export const trainingStylePreferenceEnum = pgEnum("training_style_preference", [
  "traditional",
  "combination_circuit",
]);
// Free Agent nutrition AI personalization, asked once via a short
// questionnaire (see setNutritionGoalSchema/the nutrition goal routes) and
// remembered thereafter -- the person doesn't change, but their goal might,
// which is what the "Set new goal" reset (nulling both users columns below)
// is for. Deliberately short -- four broad buckets, not a diet plan.
export const NUTRITION_GOALS = [
  "build_muscle",
  "lose_fat",
  "improve_performance",
  "general_health",
] as const;
export type NutritionGoal = (typeof NUTRITION_GOALS)[number];
export const nutritionGoalEnum = pgEnum("nutrition_goal", NUTRITION_GOALS);
export const NUTRITION_GOAL_LABEL: Record<NutritionGoal, string> = {
  build_muscle: "Build muscle",
  lose_fat: "Lose fat",
  improve_performance: "Improve sport performance",
  general_health: "General health",
};
// Classic block-periodization phase for a coach-defined training block
// (a run of one or more weeks grouped under one goal) -- distinct from
// seasonPhase above, which is the athlete's competitive-calendar context,
// not a property of any one program.
export const PERIODIZATION_PHASES = [
  "accumulation",
  "intensification",
  "realization",
  "deload",
  "taper",
] as const;
export type PeriodizationPhase = (typeof PERIODIZATION_PHASES)[number];
export const periodizationPhaseEnum = pgEnum("periodization_phase", PERIODIZATION_PHASES);
export const PERIODIZATION_PHASE_LABEL: Record<PeriodizationPhase, string> = {
  accumulation: "Accumulation",
  intensification: "Intensification",
  realization: "Realization",
  deload: "Deload",
  taper: "Taper",
};
// "bar_path" tracks only the bar's path/straightness (movement quality) --
// no speed emphasis, meant for phases where velocity isn't the point (e.g.
// rehab/offseason). "full" adds live bar speed, tempo, and velocity-loss.
// "jump" is a different signal entirely -- no implement to track, so it
// watches ankle position for flight phases instead of wrist/bar position
// (see jump-tracking.ts), reporting height/distance/ground-contact instead
// of velocity/power.
// "sprint" and "mechanics" are Skills' own signals -- see
// sprint-tracking.ts and mechanics-tracking.ts. Reusing this enum (rather
// than declaring a parallel one) is purely a shared-vocabulary convenience;
// skillProgramExercises is still a wholly separate table from
// programExercises, so this doesn't reintroduce the shared-category
// coupling the rest of the Skills system deliberately avoids.
export const trackingLevelEnum = pgEnum("tracking_level", [
  "none",
  "bar_path",
  "full",
  "jump",
  "sprint",
  "mechanics",
  // Rotation-engine modes -- hip/shoulder separation (X-Factor), swing
  // tempo, head sway, all off the same body-tracking joint stream every
  // other mode already uses. Deliberately NOT tracking the bat/club
  // itself yet (see video-tracking-toggle.tsx's own comment on why) --
  // that's real native ARKit tuning work that needs on-device validation
  // against actual swings before it ships, not something to guess at.
  "golf_swing",
  "baseball_swing",
  // Strength-side, unlike sprint/mechanics above -- a med ball throw is a
  // programExercises movement (see VideoTrackingToggle's own
  // MED_BALL_NAME_PATTERN), not a Skills drill. Unlike bar_path/full it
  // DOES use AvBodyTrackingPlugin.swift's implement tracker's object tracking (following the
  // ball itself, single-instance since there's only one hand's worth of
  // implement to follow -- see AvImplementTracker's own comment), fused
  // with mechanics-tracking.ts's existing "throw" mode body-joint analysis
  // (reused unmodified) for a release-height/arm-slot reading the ball
  // trace alone can't give. No ARKit equivalent was ever built for this --
  // see av-medball-tracker-dialog.tsx's own file comment.
  "med_ball",
  // "kb_swing" and "horizontal_load" are the first two of a genuinely
  // different kinematic family from bar_path/full/jump/med_ball above --
  // those all assume the tracked point's intended path is a straight
  // vertical line (see bar-tracking.ts's barPathDeviationCm/peakVelocityMps,
  // both built around that assumption), which is exactly wrong for a
  // kettlebell swing's forward-back arc or a sled push/loaded carry's
  // straight-line horizontal travel. "kb_swing" tracks the wrist midpoint
  // (a two-handed swing's grip sits directly on the bell, unlike a barbell
  // held away from the body, so no separate implement tracker is needed)
  // and reports peak/mean speed as full 3D magnitude, not the vertical-only
  // formula everything else uses -- see kb-swing-tracking.ts. "horizontal_load"
  // reuses sprint-tracking.ts's own checkpoint-crossing model unmodified
  // (a sled push/loaded carry is "cover a known distance," the exact
  // problem that file already solves) rather than bar-tracking.ts's
  // continuous-position model, which was never built for open-ended
  // horizontal travel.
  "kb_swing",
  "horizontal_load",
]);

export const users = pgTable(
  "users",
  {
    id: serial("id").primaryKey(),
    email: text("email").notNull(),
    passwordHash: text("password_hash").notNull(),
    // TOTP-based two-factor auth -- coach/admin only (see requireRole on the
    // /api/auth/mfa/* routes in auth.ts), optional-but-encouraged rather than
    // forced, so no existing account gets locked out by a rollout. mfaSecret
    // is written (but mfaEnabled left false) the moment setup starts, and
    // only flips to true once the user proves they can generate a real code
    // against it -- see storage.confirmMfaSetup. mfaBackupCodeHashes are
    // scrypt-hashed the same way passwordHash is (see auth-utils.ts),
    // consumed one at a time on use. Both mfaSecret and
    // mfaBackupCodeHashes are stripped from PublicUser -- never sent to the
    // client past the one-time setup/confirm response.
    mfaEnabled: boolean("mfa_enabled").notNull().default(false),
    mfaSecret: text("mfa_secret"),
    mfaBackupCodeHashes: json("mfa_backup_code_hashes").$type<string[]>(),
    // Nothing in the app is actually gated on this yet (no route checks
    // it, no feature is blocked by it) -- same "flag, don't decide"
    // philosophy as healthStatus/requiresGuardianNotice elsewhere in this
    // table. A signup gets emailVerified: false and a verification email
    // (see auth.ts); clicking the link is the only thing that flips it.
    // Defaults to true at the column level (see reconcile-schema.ts's own
    // comment) purely so the one-time migration backfills every
    // pre-existing account as already-verified instead of retroactively
    // nagging them -- every real signup path explicitly overrides this to
    // false at insert time.
    emailVerified: boolean("email_verified").notNull().default(true),
    // THE SIGNUP STEP "CHECK YOUR EMAIL" (2026-12-01). True on an account made by signing up or by
    // claiming a coach's intake slot, where the person typed the address and nothing has proven it.
    // While this is true and emailVerified is false the app shows one screen and nothing else (the
    // gate in client/src/App.tsx). False everywhere else, which is why the column default is false:
    // every account that existed before the step keeps working with the old banner, and an account
    // whose address arrived by email (a guardian's invite) is never asked. Scott: an athlete who
    // mistyped his address at signup was let straight into a dashboard under the wrong address.
    emailConfirmationRequired: boolean("email_confirmation_required").notNull().default(false),
    name: text("name").notNull(),
    role: roleEnum("role").notNull(),
    coachCode: text("coach_code"),
    // A coach's OWN, separate invite code for another coach to join their
    // staff -- deliberately not coachCode, which is the athlete self-signup
    // code and gets posted publicly (flyers, a branded QR/signup link, every
    // recruit). Reusing that code for staff access would mean anyone who
    // ever saw the athlete signup code could sign up as a coach and join as
    // full staff (default hiddenSections is empty = full roster/program/
    // analytics access) -- see joinCoachStaffByCode's own comment in
    // storage.ts. This code is only ever shown inside the Coaching Staff
    // dialog, never on a public signup surface.
    staffInviteCode: text("staff_invite_code"),
    preferredWeightUnit: weightUnitEnum("preferred_weight_unit")
      .notNull()
      .default("lbs"),
    // Athlete bio/profile fields -- optional, self-reported or filled in by
    // a coach managing their roster. Used for roster/team identification
    // and the coach-only leaderboard; meaningless for coach/admin accounts.
    age: integer("age"),
    // Real birthdate, kept separate from the self-reported/coach-entered
    // "age" snapshot above -- age gating (see shared/privacy-tiers.ts) needs
    // a value that doesn't go stale as a season passes. Nullable because no
    // account created before this existed has one; those accounts fall back
    // to "tier unknown" everywhere tiering is checked rather than being
    // guessed at.
    dateOfBirth: date("date_of_birth"),
    // True only for an account created through claimProvisionalAthlete's
    // coach-issued-claim-code flow, where a coach/program acted as the
    // provisioning agent rather than the athlete self-registering directly.
    // Recorded permanently even after the athlete ages out of Tier 1 --
    // it's a historical fact about how consent was originally obtained, not
    // a live status.
    provisionedViaCoachConsent: boolean("provisioned_via_coach_consent").notNull().default(false),
    // Set at signup for a Tier 2 (13-17) account -- a real parental-notice
    // delivery flow (what it says, how/when it's sent) is intentionally NOT
    // built yet; this column exists so that pipeline has somewhere to read
    // "does this account need one" from once the actual notice content has
    // legal sign-off, instead of that decision being made silently by
    // omission.
    requiresGuardianNotice: boolean("requires_guardian_notice").notNull().default(false),
    // A parent/guardian's explicit request to stop ANY future camera-tracking
    // collection for this athlete -- not account deletion (that already
    // exists and removes everything), this specifically blocks new tracked
    // video and tracking-derived metrics (bar-path velocity, joint angles,
    // jump height, and the like) going forward while leaving the athlete's
    // account, program, and any already-logged plain (non-tracked) sets
    // untouched. Set by a coach or admin on the parent's behalf -- there's
    // no parent-facing login in this app, so this is relayed, not
    // self-service. Enforced server-side on every route that accepts
    // tracked video or tracking metrics (see requireTrackingNotOptedOut in
    // routes.ts), not just hidden client-side.
    trackingOptOut: boolean("tracking_opt_out").notNull().default(false),
    // Separate and stricter than trackingOptOut above, and deliberately
    // opt-IN rather than opt-out: no athlete is included in a dataset that
    // leaves Forge unless someone affirmatively agreed to it.
    //
    // trackingOptOut governs collection inside the platform, for the
    // athlete's own coaching. This governs whether their data may be
    // included in a de-identified extract prepared for an outside party.
    // They are different questions and a person can reasonably answer them
    // differently: wanting a coach to analyse your squat is not the same as
    // agreeing to be in a study.
    //
    // Default false means an extract built today includes nobody, which is
    // the correct and intended starting state. Consent is recorded in
    // consent_records with the exact text shown at the time; this column is
    // the fast current-state read that queries filter on. Withdrawing sets
    // it back to false and takes effect on the next extract -- it cannot
    // reach into a PDF already sent, which is stated in the consent text
    // rather than left implied.
    //
    // For an athlete under 18 this is set by a guardian, never by the
    // athlete alone, same relayed pattern trackingOptOut uses.
    researchDataConsent: boolean("research_data_consent").notNull().default(false),
    researchDataConsentAt: timestamp("research_data_consent_at"),
    // This account's row in the research mirror, or null if it has none.
    // A random uuid, never derived from the user id. See the researchSubjects
    // comment for why this one-way pointer exists and what it does and does
    // not claim: it is what makes a refresh and a withdrawal possible, and
    // it is the reason the mirror is described as anonymous at the export
    // boundary rather than anonymous everywhere.
    researchSubjectId: uuid("research_subject_id"),
    // How this person wants the assistants to write to them. See
    // shared/answer-style.ts -- two independent axes, both defaulting to the
    // middle, because an assistant that changes its voice before being asked
    // is worse than one that never does.
    answerRegister: text("answer_register"),
    answerLength: text("answer_length"),
    // The athlete's own IANA time zone (e.g. "America/Los_Angeles"),
    // reported by their browser or app rather than asked for, and used to
    // work out what "today" means for them.
    //
    // Everything dated in this app previously took the server's UTC date.
    // Render runs in UTC, so for a US athlete that day flips at 4pm to 7pm
    // local: an evening check-in was filed under tomorrow, the "check in
    // today" prompt came back, the streak broke, and the nutrition day,
    // ACWR windows and trophies all counted against the wrong day.
    //
    // Nullable, and every reader falls back to UTC when it is null -- an
    // account that predates this, or a client that never reported one,
    // behaves exactly as it did before rather than guessing a zone.
    // Deliberately not derived from IP: a VPN or a road trip would silently
    // move an athlete's training day, and the browser already knows the
    // real answer.
    timeZone: text("time_zone"),
    // THE LANGUAGE THIS PERSON READS FORGE IN (2026-11-22). "en" or "es"; null reads as English,
    // which is every account that existed before the choice did. Picked in Account Settings for
    // every role. The top bar's one-tap flip (to show an English-only teammate) changes only the
    // screen on that device and never this column -- see client/src/i18n/README.md.
    language: text("language"),
    gender: genderEnum("gender"),
    heightIn: integer("height_in"),
    // THE ONE DISTANCE THE ATHLETE CAN SIMPLY TELL US, AND THE FIRST RULER HERE THAT IS NEITHER
    // A POPULATION AVERAGE NOR DEPENDENT ON WHERE THE CAMERA IS.
    //
    // Every other real-world scale the camera can derive fails somewhere. A plate needs the
    // detector to find one. Height needs the whole body in frame, which a bench press filmed
    // from the foot of the bench never gives. Shoulder breadth needs no framing and is a
    // population average -- biacromial-to-height varies by build, so it carries a tenth of
    // error before anything goes wrong, and on one athlete across five stored takes it implied
    // shoulders anywhere from 34cm to 47cm.
    //
    // The distance between an athlete's hands on a barbell is fixed, visible on essentially
    // every frame of a barbell lift from any camera position, and measurable with a tape in ten
    // seconds. Optional forever: without it nothing changes, and the existing rulers answer as
    // they do today. See gripWidthScaleFromFrames.
    // RETIRED 2026-09-30, never read or written since. The athlete is not asked for a body
    // measurement the camera should take itself (CLAUDE.md, "The camera measures the athlete").
    // The column stays in the database until a migration drops it; nothing reads it.
    // REMOVED FROM THIS TABLE DEFINITION 2026-12-11 (it was `gripWidthIn: real("grip_width_in")`):
    // Postgres passes at most 100 arguments to a function, and a query that loads a user inside
    // another row (a team with its athletes, an exercise with its owner) names every column of this
    // table as one argument. A 101st column made every such query fail on the live site
    // (shared/the-users-table-fits-in-one-query.test.ts). A new users column needs a column
    // taken out, or its own small table.
    // WHAT THE CAMERA HAS LEARNED ABOUT THIS ATHLETE'S OWN BODY, IN REAL METRES.
    //
    // An upper arm is the same length next week. So the first take with a ruler the body had no
    // hand in -- a plate measured in frame, or the gravity ruler off a flat jump -- measures
    // this athlete's limbs in metres, and they stay true forever. Every later take, at any
    // angle, with no plate and no full body in shot, can scale from a limb it can see.
    //
    // This is the athlete-to-athlete learning: the more somebody films, the better their own
    // skeleton is known and the less the pipeline has to guess. See shared/athlete-body-model.ts
    // for the shape, the convergence rule, and why only an independent ruler may teach a bone.
    bodyModel: json("body_model"),
    bodyWeightLbs: real("body_weight_lbs"),
    // An admin's tick (More -> Users): this account's numbers are left out of every comparison
    // other people are measured against (the nightly age-and-sport averages and the strength
    // percentile's peers). For an account used to test with numbers that are not real training.
    // The account still sees its own numbers. Never set by the account itself.
    excludeFromComparisons: boolean("exclude_from_comparisons").notNull().default(false),
    // Required at signup (see signupSchema) and editable anytime afterward
    // via ProfileFieldsForm -- an athlete switching sports updates this
    // freely. signupSport above is the one that stays locked; this one
    // doesn't. Nullable at the column level regardless, since every account
    // created before signup required it still needs to load.
    sport: text("sport"),
    position: text("position"),
    seasonPhase: seasonPhaseEnum("season_phase"),
    trainingStylePreference: trainingStylePreferenceEnum("training_style_preference"),
    // Free Agent nutrition AI personalization -- see NUTRITION_GOALS above
    // and setNutritionGoalSchema below. Null means the athlete hasn't
    // answered the one-time questionnaire yet, which is exactly what the
    // client checks to decide whether to show it instead of the normal ask
    // box. "Set new goal" just nulls both back out to re-trigger it.
    nutritionGoal: nutritionGoalEnum("nutrition_goal"),
    nutritionGoalNote: text("nutrition_goal_note"),
    // Coach-entered testing/combine snapshot -- a fast manual number from a
    // testing day (tryouts, combine, quick assessment), deliberately
    // separate from and not derived from actual logged workout sets (which
    // already drive the leaderboard's estimated 1RM). One current value
    // each, not a history -- same "just a profile field" treatment as
    // age/height/weight above.
    fortyYardDash: real("forty_yard_dash"), // seconds
    verticalJumpIn: real("vertical_jump_in"),
    broadJumpIn: real("broad_jump_in"),
    proAgilitySeconds: real("pro_agility_seconds"),
    // 3-cone drill / L-drill -- same single-line-tap course the Skills
    // sprint tracker already times (see checkpointsForThreeConeTap in
    // sprint-tracking.ts), just given its own combine-standard column
    // instead of only living in that drill's skill-session-log row.
    threeConeSeconds: real("three_cone_seconds"),
    benchMaxLbs: real("bench_max_lbs"),
    squatMaxLbs: real("squat_max_lbs"),
    deadliftMaxLbs: real("deadlift_max_lbs"),
    // Optional, collected at signup or added later. notifyEmail/notifySms
    // are separate toggles on purpose -- a coach may want one, both, or
    // neither. Only ever used for the targeted events below, never for
    // program completions or team-wide activity (that's an explicit
    // decision to avoid notification fatigue).
    phone: text("phone"),
    notifyEmail: boolean("notify_email").notNull().default(true),
    notifySms: boolean("notify_sms").notNull().default(false),
    // Per-category push opt-out (shared/notification-categories.ts) -- keyed
    // by NotificationCategoryKey, missing key or null means "on" (the
    // default), same "empty means full access" convention as
    // hiddenSections/coachStaff elsewhere in this table. Push-channel only:
    // notifyEmail/notifySms above are unrelated, unaffected global toggles.
    pushNotificationCategoryPrefs: json("push_notification_category_prefs").$type<Record<string, boolean>>(),
    // Coach-only injury/availability flag -- see healthStatusEnum above.
    healthStatus: healthStatusEnum("health_status").notNull().default("healthy"),
    // Unguessable, unauthenticated URL token for the .ics calendar
    // subscribe feed -- calendar apps re-fetch a plain URL on a timer, they
    // can't carry a session cookie. Lazily generated on first request.
    calendarToken: text("calendar_token"),
    // When this user last opened the team board -- compared against the
    // board's newest post to show a "new activity" flag on the nav tab.
    teamBoardReadAt: timestamp("team_board_read_at"),
    // Coach-only, opt-in: an NCAA-style weekly countable-hours cap (in
    // minutes) this program is held to. Null means "not tracking CARA
    // compliance at all," not "no limit" -- most coaches never touch this,
    // and the whole feature (auto-started session timers, the compliance
    // dashboard) stays invisible until a coach who actually needs it sets
    // one.
    caraWeeklyCapMinutes: integer("cara_weekly_cap_minutes"),
    // Coach-only, opt-in per-field overrides for the Skills camera tracker's
    // fault-detection sensitivity (see shared/skill-fault-thresholds.ts for
    // the full set + defaults). Null/missing fields fall back to the
    // built-in defaults individually -- a coach who only wants to loosen
    // one threshold never has to also specify the other five.
    skillFaultThresholds: json("skill_fault_thresholds").$type<Partial<SkillFaultThresholds>>(),
    // Set on every successful login -- the signal behind the coach-facing
    // "hasn't logged in N days" re-engagement nudge. Null for any account
    // that hasn't logged in since this column was added; storage.ts falls
    // back to their most recent workout_logs date so a genuinely active
    // athlete isn't misflagged just because this column is new.
    lastActivityAt: timestamp("last_activity_at"),
    // Clickwrap consent record -- null for every account created before
    // this existed (there's nothing to backfill it with) and for accounts
    // an admin creates directly rather than through public signup. A
    // snapshot of the EXACT text shown at the moment of signup, not a
    // pointer to legalAgreement's current row -- the admin can edit that
    // row later, and this must keep reading as what this specific user
    // actually agreed to regardless of any later edit.
    agreedToTermsAt: timestamp("agreed_to_terms_at"),
    agreedToTermsText: text("agreed_to_terms_text"),
    // When the guardian of THIS (minor) athlete was emailed that the terms
    // changed and their athlete needs re-accepting. On the minor's row rather
    // than the guardian's because the question is per-athlete: one guardian
    // with two athletes is asked about each, and a second athlete going stale
    // must not be silenced by an email sent about the first. Nullable, set by
    // the seed after it writes a new agreement version so a redeploy does not
    // re-send, and cleared when that athlete's terms are accepted so the next
    // change asks again. Adults get no email -- they meet the in-app gate at
    // next sign-in, which is the notice.
    termsReacceptNotifiedAt: timestamp("terms_reaccept_notified_at"),
    // Coach-only white-label identity, applied for their whole staff (see
    // getEffectiveCoachIds) and every athlete on their roster -- overrides
    // the app's own Forge/orange look with the program's own name/logo/
    // colors (CSS custom-property swap at the AppShell root, not a theme
    // rebuild). All optional and independently settable: a coach can set a
    // name with no logo, colors with no name, etc. logoUrl points at an
    // uploaded file the same way lesson images do (see uploadLessonImage in
    // routes.ts); colors are hex strings ("#RRGGBB"), validated in
    // updateBrandingSchema below. An athlete sees their own coach's
    // values via getEffectiveBrandingForUser, not their own row. A team can
    // further override brandLogoUrl/brandPrimaryColor/brandSecondaryColor
    // below on a per-field basis (see teams table) -- this row is always
    // the org-wide fallback.
    brandTeamName: text("brand_team_name"),
    brandLogoUrl: text("brand_logo_url"),
    brandPrimaryColor: text("brand_primary_color"),
    brandSecondaryColor: text("brand_secondary_color"),
    // Primary-coach-only: whole coachNav items (see app-shell.tsx) this
    // org has opted to hide -- stored as the item's href, since that's
    // already the unique/stable key the nav array uses. Lets a program
    // trim tabs it doesn't use (e.g. no Nutrition tracking) instead of
    // living with a nav full of dead ends. Applies to the whole staff, not
    // per staff-member -- a simpler, org-wide on/off rather than a
    // per-coach permission matrix.
    hiddenNavSections: json("hidden_nav_sections").$type<string[]>(),
    // Coach-only nav-visibility toggles -- see shared/team-features.ts for
    // the field list and "missing means on" resolution. Same primary-coach
    // resolution as the branding fields above.
    enabledFeatures: json("enabled_features").$type<Partial<Record<CoachFeature, boolean>>>(),
    // Individual-coach (or, once athlete dashboards get this too, individual-
    // athlete), individual-card preference -- unlike enabledFeatures above
    // (whole nav tabs, team-wide, primary-coach-controlled), this is "which
    // cards on MY OWN Dashboard/Analytics do I personally not want to see,
    // and in what order," so it lives per-account rather than resolving
    // through the staff. See WidgetLayoutEntry's own comment in
    // shared/dashboard-widgets.ts -- missing/empty means every widget
    // shows, in its default order, same "unset means on" convention as
    // everything else here. Was a flat string[] of hidden ids (no order)
    // before the drag-and-drop layout editor; getWidgetLayoutForCoach in
    // storage.ts coerces an old-shape row on read.
    hiddenWidgets: json("hidden_widgets").$type<WidgetLayoutEntry[]>(),
    // Coach-only fast-access list -- the athletes this coach visits most,
    // pinned from their own athlete-detail page so they show in a small
    // "Pinned" section up in the nav instead of always going back through
    // the full roster. Same "individual account, not org-wide" posture as
    // hiddenWidgets just above (each staff member curates their own list).
    // Capped at MAX_PINNED_ATHLETES below; null/empty means no pins yet.
    // Meaningless for an athlete/admin account, same as the personal*
    // fields above.
    pinnedAthleteIds: json("pinned_athlete_ids").$type<number[]>(),
    // Athlete-only self-written line about who they are/what they're
    // training for -- optional, free text, distinct from the performance/
    // testing fields above (which are numbers a coach cares about; this is
    // the one place an athlete gets to say something in their own words).
    bio: text("bio"),
    // Org-wide identity, alongside brandTeamName/brandLogoUrl/brand*Color
    // above -- kept as separate columns (not folded into one JSON blob)
    // for the same reason those are: simple nullable text columns need no
    // Zod-shape versioning the way a JSON column would if its shape ever
    // changed.
    brandMotto: text("brand_motto"),
    brandMission: text("brand_mission"),
    // Deliberately its own field, never the coach's real login email --
    // shown on the About page if a coach chooses to fill it in, so a
    // coach never has their actual account email exposed to their roster
    // just by branding their program.
    brandContactEmail: text("brand_contact_email"),
    // Shown to athletes on their own dashboard when set -- the program's
    // own voice, separate from brandMission (a static "about us" blurb on
    // the About page) in that this is meant to read like a note from the
    // coach, not a program description.
    brandWelcomeMessage: text("brand_welcome_message"),
    // THE REST OF THE LOOK, 2026-10-03 (Scott: "every single thing"). Org-wide, primary-coach
    // edited on the Branding page, read by every athlete under the program:
    //  - brandBackgroundHue / brandBackgroundStrength: the tint of every neutral surface
    //    (--neutral-hue and --neutral-sat in index.css); hue 0-359, strength 1-3.
    //  - brandHeadingFont: one of BRAND_HEADING_FONTS, sets --font-display.
    //  - brandSlug: the public team address, /team/<slug>, unique across programs.
    //  - brandSenderName: the display name on emails to this program's athletes and guardians
    //    ("Cal Strength via Forge"); the address stays Forge's.
    brandBackgroundHue: integer("brand_background_hue"),
    brandBackgroundStrength: integer("brand_background_strength"),
    brandHeadingFont: text("brand_heading_font"),
    brandSlug: text("brand_slug"),
    brandSenderName: text("brand_sender_name"),
    // Exercise-logging screen personalization -- entirely gated behind the
    // "personal_page" billing add-on (see shared/billing-tiers.ts and
    // server/billing.ts's hasPersonalPage), unlike brandPrimaryColor/
    // brandSecondaryColor above (a primary color is free at every tier,
    // only secondary is gated). Every field is an optional, independent
    // override; unset means Forge's own default for that one piece. Primary
    // coach only to write (same as brandPrimaryColor/etc above), but reads
    // through the same "coach sets it, their athletes see it" path via
    // getEffectiveBrandingForUser -- NOT a personalAccentColor-style
    // viewer-only override (see that field's own comment below). Entitlement
    // is checked only at write time (same precedent as brandSecondaryColor):
    // a value already saved keeps applying to athletes even if the org's
    // plan later lapses, rather than this needing its own read-time gate.
    exercisePageTheme: json("exercise_page_theme").$type<ExercisePageTheme>(),
    // Any staff member's own personal touch -- three independent knobs a
    // coach can set on their own account, none gated to the primary coach
    // the way org branding is (see computeBrandingStyle for exactly which
    // CSS custom properties each one drives). accentColor overrides
    // --primary/--ring/--accent/--rim (buttons, focus highlight, PR/streak
    // numbers, and the frosted-card outline+glow); secondaryColor overrides
    // --secondary alone, mirroring org branding's own primary+secondary
    // pair; backgroundHue shifts only the hue of the whole neutral surface
    // ladder (background/card/surface/border/etc, see index.css's
    // --neutral-hue) while keeping the exact saturation/lightness spacing
    // already tuned for contrast -- deliberately hue-only rather than a
    // free color, since letting a coach set an arbitrary background color
    // could break legibility across the whole app.
    personalAccentColor: text("personal_accent_color"),
    personalSecondaryColor: text("personal_secondary_color"),
    personalBackgroundHue: integer("personal_background_hue"),
    // Any coach's own short line -- a coaching philosophy or personal
    // quote, shown under their own name/title in the team's public About
    // page staff listing (team-about.tsx). Same "about me, not the org"
    // category as personalAccentColor above: any staff coach can set
    // their own, not gated to isPrimaryCoach the way brandMotto/
    // brandMission (the org-wide equivalent, set once by the primary) are.
    coachingPhilosophy: text("coaching_philosophy"),
    // Primary-coach-only (same gate as hiddenNavSections): renames a
    // coachNav item's label without touching its route or icon -- e.g.
    // "Team Board" -> "Locker Room". Keyed by the nav item's href, same
    // key shape as hiddenNavSections, so both live on the one settings
    // surface (NavCustomizeDialog) without needing two lookups.
    navLabelOverrides: json("nav_label_overrides").$type<Record<string, string>>(),
    // Coach-defined roster subdivisions (position groups, training pods,
    // grade levels -- whatever fits the program) that the Roster page can
    // filter by and file each athlete under -- see shared/roster-groups.ts
    // for the full writeup of what this is (and, just as importantly, what
    // it deliberately is NOT: not users.position, a finer-grained per-
    // athlete field, and not the teams table, a much heavier concept with
    // its own join code and branding). Null/unset means "never customized"
    // -- resolveRosterGroups fills in the neutral default 3-group split
    // (Group A/B/C) on read rather than this ever being written eagerly,
    // same "null means default, only write on actual customization"
    // convention as personalAccentColor/hiddenNavSections above. Any staff
    // member can read/edit it (not gated to the primary coach the way org
    // branding/nav are) since it's a plain roster-organization tool, same
    // as the teams table -- see storage.ts's getRosterGroupsForCoach for
    // how it still resolves to one shared list for the whole staff.
    rosterGroups: json("roster_groups").$type<RosterGroup[]>(),
    // Which pricing tier/add-ons this primary coach's org is on -- see
    // shared/billing-tiers.ts for what each id actually means. Null tier
    // means no tier has been assigned (an admin hasn't set one yet, or
    // this account predates billing entirely) -- server/billing.ts treats
    // that the same as "not entitled to anything paid" once enforcement is
    // actually on, but see isBetaAccount below for why that's not the case
    // today.
    billingTier: text("billing_tier"),
    billingAddOns: json("billing_add_ons").$type<string[]>(),
    // What the school SAID they expect to have, typed in at signup (see
    // signupSchema's expectedAthletes and server/auth.ts's signup handler).
    // The roster is what they HAVE; this is what they told us they will
    // have, and billing uses the LARGER of the two -- see
    // storage.getBilledAthleteCountForCoach. Without it a school that
    // signs up and subscribes before adding anybody is quoted the
    // zero-athlete band, which is the cheapest one, for a program of two
    // hundred. Null means never stated (every account created before this
    // field existed, and every staff coach, whose org's number lives on
    // the primary's row).
    plannedAthleteCount: integer("planned_athlete_count"),
    // When the primary coach paused the program's plan (2026-12-11). While set, billing is paused
    // at Stripe and the team has no paid access (billing.ts coachPlanIsPaidFor). Null = not paused.
    planPausedAt: timestamp("plan_paused_at"),
    // Whether this program's roster had earned Full Personalization (a paid plan and 50 athletes)
    // the last time it was checked, so the coach is told once when the line is crossed either way
    // (server/personalization-included-notice.ts). Null until first checked; nothing is sent then.
    fullPersonalizationEarned: boolean("full_personalization_earned"),
    // Everything else a program personalizes (terms, wording, look options, the athletes'
    // dashboard, the coach's note, the banner, the celebration, the app icon): shared/brand-extras.ts.
    brandExtras: json("brand_extras").$type<import("./brand-extras").BrandExtras>(),
    // When this athlete was shown their program's welcome screens (brandExtras.welcomeScreens);
    // null until then, so they are shown once.
    programWelcomeSeenAt: timestamp("program_welcome_seen_at"),
    // An athlete who chose Forge's standard look over their program's colors, fonts, corners,
    // background and app icon (2026-11-20). Their program's words, notes and banners still show.
    useStandardLook: boolean("use_standard_look").notNull().default(false),
    // The day a primary coach's weekly recap last went out (brandExtras.recap), so a redeploy
    // or a second instance never sends it twice in one day.
    recapLastSentOn: date("recap_last_sent_on"),
    // THE BETA IS OVER (Scott, 2026-10-11: "Set all billing as live, everything true, the beta
    // is over"). Defaulted true from 2026-09 to 2026-10-11 so every row and every signup was
    // exempt from billing enforcement; it defaults FALSE now, and the one-shot backfill
    // `beta_ended_2026_10_11` in server/reconcile-schema.ts flipped every existing row once.
    // True is still honoured everywhere it always was -- it is the admin billing panel's
    // per-account comp, ticked deliberately, and nothing sets it automatically in either
    // direction.
    isBetaAccount: boolean("is_beta_account").notNull().default(false),
    // Set by storage.redeemCode() -- while in the future, entitlements
    // resolve fully unlocked regardless of isBetaAccount/billingTier (see
    // getEntitlements in server/billing.ts), the same way a beta account
    // does. Redeeming a second code before this expires extends it rather
    // than overwriting -- codes stack, they don't reset the clock.
    trialExpiresAt: timestamp("trial_expires_at"),
    // Which Free Agent (individual athlete) AI-coach tier/add-ons this
    // account is on -- a separate track from billingTier above, see
    // shared/free-agent-tiers.ts. Meaningless for a coach's own row.
    // Resolved by getFreeAgentEntitlements in server/billing.ts using the
    // same isBetaAccount/trialExpiresAt switches already on this table --
    // no new safety switch needed for this second pricing track.
    freeAgentTier: text("free_agent_tier"),
    freeAgentAddOns: json("free_agent_add_ons").$type<string[]>(),
    // WHAT EACH BOUGHT ADD-ON IS OWED, keyed by add-on id -- when it was bought, when a
    // cancellation ends it, whether it was refunded, and the provider's own subscription id.
    // See shared/add-on-terms.ts for the rule; this is where it is stored.
    //
    // ONE COLUMN FOR BOTH SIDES. The coach add-on ids (AddOnId) and the Free Agent ones
    // (FreeAgentAddOnId) are disjoint and add-on-terms.test.ts holds them that way, so a
    // coach's Coaches Corner record and an athlete's All Classes record can never collide.
    //
    // IT CARRIES THE SUBSCRIPTION ID BECAUSE subscriptions.userId IS UNIQUE. One account has
    // exactly one subscriptions row, so an add-on's Stripe subscription had nowhere to be
    // recorded -- which is why, until 2026-10-11, nothing could cancel an add-on even in
    // principle: addFreeAgentAddOn and addCoachBillingAddOn were append-only and there was no
    // removal function in the repo at all. A coach who cancelled Coaches Corner in the Stripe
    // portal kept it.
    addOnTerms: json("add_on_terms").$type<Record<string, AddOnTerm>>(),
    // Extra form-check video retention (see shared/video-retention.ts) --
    // applies to this account regardless of role/coached status, admin-
    // assignable the same way as everything else in this pass (no self-
    // serve checkout yet) via /api/admin/athletes/:id/billing -- the same
    // route already used for a Free Agent's AI tier, since it already
    // resolves any athlete by email regardless of coached status.
    hasVideoStorageAddOn: boolean("has_video_storage_add_on").notNull().default(false),
    // Which sport's Skill Bank content is free for this Free Agent --
    // snapshotted from `sport` above ONCE at signup and never updated
    // again, deliberately independent of the mutable `sport` profile field
    // above it. An athlete who changes their profile sport later (a
    // baseball player who also plays football in the fall) does NOT get
    // football unlocked for free just by editing their profile -- that's
    // the whole point of a separate column rather than reading `sport`
    // live. Null for every account created before this existed and for
    // non-Free-Agent accounts (meaningless for a coached athlete or a
    // coach, same posture as freeAgentTier above). See
    // storage.getVisibleSkillExercisesForFreeAgent for how this,
    // unlockedSkillSports below, and skillExercises.crossSportFree
    // combine to decide what's locked.
    signupSport: text("signup_sport"),
    // Additional sports this Free Agent has paid to unlock beyond
    // signupSport, at $9.99/mo each (shared/free-agent-tiers.ts) -- same
    // "framework only, no live purchase flow yet, admin assigns it" posture
    // as freeAgentAddOns above, via the same /api/admin/athletes/:id/billing
    // route. Empty/null means no additional sports unlocked.
    unlockedSkillSports: json("unlocked_skill_sports").$type<string[]>(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => ({
    emailIdx: uniqueIndex("users_email_idx").on(table.email),
    coachCodeIdx: uniqueIndex("users_coach_code_idx").on(table.coachCode),
    staffInviteCodeIdx: uniqueIndex("users_staff_invite_code_idx").on(table.staffInviteCode),
    calendarTokenIdx: uniqueIndex("users_calendar_token_idx").on(table.calendarToken),
    // getUsersForAdmin's account search also relies on
    // users_name_trgm_idx/users_email_trgm_idx (GIN, pg_trgm) for its
    // ilike('%term%', ...) pattern -- not declared here since Drizzle's
    // index builder doesn't cleanly express an operator class, and
    // reconcile-schema.ts (not drizzle-kit push, see that file's own
    // header comment) is this project's actual source of truth for
    // deployed indexes. See reconcile-schema.ts for the real definition.
  }),
);

// Cap for users.pinnedAthleteIds above -- deliberately small, a coach's
// fast-access shortlist, not a second roster. Both the toggle route
// (server/routes.ts) and the pin button's client-side disabled state read
// this same constant so the two can never disagree about the limit.
export const MAX_PINNED_ATHLETES = 5;

// Admin-created (see /api/admin/redeem-codes) -- grants trialDays of full
// billing-unlocked access to whichever primary coach redeems it (see
// storage.redeemCode, users.trialExpiresAt, server/billing.ts). Meant for
// things like a 14-day new-coach welcome offer or a seasonal "free month"
// promo -- no codes are created anywhere in this codebase yet, this is
// just the machinery to create and redeem them whenever needed.
export const redeemCodes = pgTable(
  "redeem_codes",
  {
    id: serial("id").primaryKey(),
    code: text("code").notNull(),
    // Free days for a "free_time" code; 0 on a "percent_off" code. See shared/promo-codes.ts.
    trialDays: integer("trial_days").notNull(),
    // WHO MAY REDEEM IT (2026-10-16, Scott: "one month free for new users would be different
    // than 50% off for existing users"). "new_accounts": only within the window after signup,
    // and free time counts FROM the signup. "everyone": any account, free time counts from the
    // redemption. shared/promo-codes.ts holds the values and the rules.
    audience: text("audience").notNull().default("new_accounts"),
    // WHAT IT GIVES. "free_time": trialDays of full access. "percent_off": percentOff off the
    // next discountMonths of a plan billed by card (a Stripe coupon, created with the code).
    kind: text("kind").notNull().default("free_time"),
    percentOff: integer("percent_off"),
    discountMonths: integer("discount_months"),
    // Created at Stripe when the code is, when Stripe is configured: the coupon a redemption
    // applies to a subscription Forge bills by card, and the promotion code of the same name
    // that the web checkout accepts. Null when Stripe was not reachable; the code still works
    // for everything that is not a card subscription.
    stripeCouponId: text("stripe_coupon_id"),
    stripePromotionCodeId: text("stripe_promotion_code_id"),
    // WHICH PLAN THE CODE IS FOR (shared/promo-codes.ts PROMO_TARGETS): a Free Agent tier id,
    // "coach", or null for any plan. Null is every code created before 2026-11-13.
    appliesTo: text("applies_to"),
    // null = unlimited redemptions.
    maxRedemptions: integer("max_redemptions"),
    // null = never expires.
    expiresAt: timestamp("expires_at"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => ({
    codeIdx: uniqueIndex("redeem_codes_code_idx").on(table.code),
  }),
);

// THE EXEMPT LIST (2026-11-14). Scott: "can we put that email on an exempt list? Give them full
// access to the app, no subscription necessary, never need to pay, I'm going to have multiple
// accounts that I need to put on this exempt list."
//
// An address an admin typed on More -> Billing. The account behind it is comped
// (users.isBetaAccount, the one switch every paywall already reads), and an address with no
// account yet is comped the moment it signs up (storage.createUser). The list lives in the
// database and never in this public repository. No reference to users on purpose: an address may
// be listed before its account exists, and deleting an account must not take the entry with it.
export const exemptEmails = pgTable(
  "exempt_emails",
  {
    id: serial("id").primaryKey(),
    email: text("email").notNull(),
    addedByAdminId: integer("added_by_admin_id"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => ({
    emailUnique: uniqueIndex("exempt_emails_email_idx").on(table.email),
  }),
);

// One row per successful redemption -- the unique (codeId, coachId) pair
// is what stops the same org redeeming the same code twice, and counting
// rows here (rather than a hand-maintained counter column) is what
// enforces maxRedemptions without a race condition between two
// simultaneous redemptions.
export const redeemCodeRedemptions = pgTable(
  "redeem_code_redemptions",
  {
    id: serial("id").primaryKey(),
    codeId: integer("code_id")
      .notNull()
      .references(() => redeemCodes.id, { onDelete: "cascade" }),
    coachId: integer("coach_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    redeemedAt: timestamp("redeemed_at").notNull().defaultNow(),
  },
  (table) => ({
    pairIdx: uniqueIndex("redeem_code_redemptions_pair_idx").on(table.codeId, table.coachId),
  }),
);

// RETIRED. Nothing reads or writes this table any more.
//
// It held admin price overrides for the Billing page's pricing catalog, and the
// editor above it claimed to be "the source every price shown elsewhere reads
// from". It never was: /pricing, /coach/billing, /athlete/upgrade and every Stripe
// line item read the coded tables in shared/billing-tiers.ts and
// shared/free-agent-tiers.ts, so an override changed an "edited" badge and nothing
// else -- and it could never have reached the Stripe Prices a charge actually comes
// from. The catalog is now read-only; see storage.getPricingCatalog. The table and
// its schema stay because reconcile-schema.ts is additive-only by design and an
// unread empty table costs nothing.
export const pricingOverrides = pgTable("pricing_overrides", {
  key: text("key").primaryKey(),
  priceCents: integer("price_cents").notNull(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

/** Still used by PATCH /api/admin/pricing/class-lessons/:id, which is a real
 * price: classLessons.priceCents is what createLessonCheckoutSession charges. The
 * platform price catalog that shared this schema is read-only now (see
 * pricingOverrides above). */
export const setPricingOverrideSchema = z.object({
  // null means free for a class lesson.
  priceCents: z.number().int().min(0).nullable(),
});

export const coachAthletes = pgTable(
  "coach_athletes",
  {
    id: serial("id").primaryKey(),
    coachId: integer("coach_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    athleteId: integer("athlete_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    // Soft reference to one of the coach's own (resolved) users.
    // rosterGroups[].id -- deliberately NOT a DB foreign key, the same
    // convention as every other JSON-preference-driven reference in this
    // app, since the thing it points into is a JSON array entry, not a
    // row. Renaming a group's label never touches this column (ids are
    // stable across a rename); if a group is later deleted, an athlete
    // whose groupId no longer matches anything just reads as "Unassigned"
    // in the UI -- nothing here hard-deletes or reassigns that athlete.
    // Null means never assigned (or explicitly unassigned).
    groupId: text("group_id"),

    /* THE OFF-SEASON HOLD (2026-10-29). A seat that is parked, not given up.
     *
     * Scott: "what happens in the off season? They players will come back in a few months, we
     * need to build a database where the coach can put the player on hold, they don't get
     * charged for it, and all of the players data remains for the coach when they come back."
     *
     * WHY IT IS A STATE OF THIS ROW AND NOT A TABLE OF ITS OWN. A hold is a property of ONE
     * coach-athlete relationship: the same athlete can be held by one program and active in
     * another, so it cannot live on `users`, and a `roster_holds` table would be a second
     * writer of a fact this row already carries -- the billing sweep's whole lesson. Keeping it
     * here also means `coach_athlete_pair_idx`, the group label and every scope helper keep
     * working untouched, and the hold can never get out of step with the membership.
     *
     * NOT A DELETE-AND-REMEMBER. `removeAthleteFromCoach` already preserves the athlete's
     * training history (it cannot delete assignments -- workout_logs cascade from them), so the
     * DATA was never the problem. Two other things were: the 2026-10-24 audit made a current
     * roster seat part of being in scope ("the roster is the relationship; the assignment is a
     * record of one that existed"), so a removed athlete goes dark to their coach; and the coach
     * CANNOT undo a removal -- `sendFreeAgentRequest` needs the athlete's acceptance and the
     * removal dialog's own copy says "re-add them later with your coach code", which is the
     * athlete's act, not the coach's. In August that is sixty athletes to chase.
     *
     * A HOLD IS FOUR SEPARATE QUESTIONS AND EACH IS ANSWERED DELIBERATELY. They do not follow
     * from one another and nothing may infer one from another: see shared/roster-hold.ts, which
     * is the only place they are decided.
     *   1. Is the seat billed?                     NO  -- this is the ask.
     *   2. May the coach read their history?       YES -- this is the ask.
     *   3. May the coach assign new work?          NO  -- reads widen, writes narrow.
     *   4. Do they count as coached for their own  NO  -- Scott, 2026-10-29: in the off season
     *      entitlements (camera, skills, AI)?             they are training on their own.
     * Question 4 is the one with a sharp edge, and it has a documented exception rather than a
     * flipped boolean: a held athlete must NOT lose paid chapters of a class their COACH gave
     * them (the program bought those). classGateStateFor carries that case.
     */
    /** When the coach parked this seat. Null means an ordinary, active roster seat -- so every
     *  row written before this column existed reads as active, which is what it is. */
    heldAt: timestamp("held_at"),
    /** The return date the COACH stated, if they stated one. It drives a PROMPT and never an
     *  action: a seat that starts billing itself overnight is what coach-band-drift-job.ts
     *  deliberately refuses to do (it ships the measurement and leaves COACH_BAND_DRIFT_REBILL
     *  unset), and a graduating senior's hold must expire into nothing rather than into a billed
     *  seat. Seasonal rosters also move in bulk -- hold sixty in June, bring back fifty-five in
     *  August because five graduated -- so one confirmable prompt beats fifty-five silent
     *  auto-lifts somebody then has to audit. */
    heldUntil: date("held_until"),
    /** Which coach parked it. A staff has several coaches and any of them may hold or bring
     *  back, so this is provenance for the roster screen, never a permission: the hold belongs
     *  to the program, not to the person who typed it. Deliberately NOT a foreign key with a
     *  cascade -- a coach leaving the staff must not quietly un-hold their athletes. */
    heldByCoachId: integer("held_by_coach_id"),
  },
  (table) => ({
    pairIdx: uniqueIndex("coach_athlete_pair_idx").on(
      table.coachId,
      table.athleteId,
    ),
    // pairIdx above leads with coachId, so it doesn't serve the reverse
    // "which coach(es) is this athlete linked to" lookup (getEffectiveCoachIds
    // and friends) -- that's run on essentially every athlete-authenticated
    // request, so it needs its own index rather than a sequential scan.
    athleteIdx: index("coach_athletes_athlete_idx").on(table.athleteId),
  }),
);

export const coachAthleteRequestStatusEnum = pgEnum("coach_athlete_request_status", [
  "pending",
  "accepted",
  "declined",
]);

// A coach-initiated invite to an existing Free Agent (see /api/coach/roster/
// add-free-agent) -- deliberately NOT an immediate coachAthletes link, so an
// athlete always has to accept before a coach gains any roster access to
// them. Old requests are kept (not deleted) after a response so both sides
// can see the history; a new request can be sent again after a decline.
export const coachAthleteRequests = pgTable(
  "coach_athlete_requests",
  {
    id: serial("id").primaryKey(),
    coachId: integer("coach_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    athleteId: integer("athlete_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    status: coachAthleteRequestStatusEnum("status").notNull().default("pending"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    respondedAt: timestamp("responded_at"),
  },
  (table) => ({
    athleteIdx: index("coach_athlete_requests_athlete_idx").on(table.athleteId),
  }),
);

// One guardian per athlete, ever -- athleteId is unique, so an athlete can't
// accumulate more than one guardian. guardianId is NOT unique: one guardian
// account can be linked to multiple athletes (a parent with more than one
// kid on Forge). Deliberately no "revoked" status column: while the athlete
// is under 18 this row simply isn't deletable (see storage.removeGuardianLink),
// so its mere existence already means "active." Row deletion IS the unlink --
// there's nothing else to model.
export const guardianLinks = pgTable(
  "guardian_links",
  {
    id: serial("id").primaryKey(),
    athleteId: integer("athlete_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    guardianId: integer("guardian_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => ({
    athleteIdx: uniqueIndex("guardian_links_athlete_idx").on(table.athleteId),
    guardianIdx: index("guardian_links_guardian_idx").on(table.guardianId),
  }),
);

// The gap between "an athlete's guardian email was captured at signup" and
// "the guardian actually has an account" -- exact mirror of
// passwordResetTokens' hashed/single-use/expiring shape, just anchored to
// athleteId instead of an existing userId, since the invitee has no account
// yet. Claiming one is what creates the guardian's users row + the
// guardianLinks row together (see storage.claimGuardianInvite).
export const guardianInvites = pgTable(
  "guardian_invites",
  {
    id: serial("id").primaryKey(),
    athleteId: integer("athlete_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    email: text("email").notNull(),
    tokenHash: text("token_hash").notNull(),
    expiresAt: timestamp("expires_at").notNull(),
    claimedAt: timestamp("claimed_at"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    // Whether the email carrying this invite actually left the building.
    // The send result was previously discarded, which matters more here
    // than anywhere else in the app: a minor is locked out of Forge
    // entirely until their guardian opens this link, so an invite that was
    // never delivered is indistinguishable from a parent who has not got
    // round to it -- and those need opposite responses, one a repair and
    // one a chase. Null on a row written before this existed, and on one
    // whose send has not resolved yet.
    emailSentAt: timestamp("email_sent_at"),
    // The provider's own reason, kept short and shown only to an admin
    // working the blocked-athletes queue. Never surfaced to the athlete:
    // it says nothing they can act on and can echo provider detail.
    emailError: text("email_error"),
  },
  (table) => ({
    athleteIdx: index("guardian_invites_athlete_idx").on(table.athleteId),
  }),
);
export type GuardianInvite = typeof guardianInvites.$inferSelect;

// Claiming this invite is the moment a parent's consent is actually given, so what the parent
// affirmed has to travel with it. It used to carry a password and nothing else: the claim page
// showed a mandatory terms checkbox, the checkbox was never sent, and the server wrote a consent
// record naming the terms text regardless. A record of an act that was never transmitted is not a
// record of consent -- a scripted POST with a password alone produced the same row.
//
// Three separate literals rather than one combined "I agree", because they are three different
// permissions and a parent is entitled to see them as such: the terms they are bound by, what is
// collected about their child and who sees it, and -- the one specific to a minor on a camera
// platform -- that their child will be filmed and measured from that footage. Each is logged as
// its own consent record against its own document text.
// Withdrawing guardian consent purges every video on the athlete's account and locks them out of
// Forge until a guardian claims again. It is reachable from a dashboard a parent opens to look at
// a training calendar, so it asks for the athlete's name typed back -- the same shape as every
// other irreversible confirmation in this app, and for the same reason: a destructive action one
// tap away from a read-only screen is one somebody reaches by accident.
/**
 * The one password field. Every schema below that sets a password uses this; the ones that
 * merely re-check an existing password (login, and the re-auth before an email or account
 * change) deliberately keep `z.string().min(1)` -- see shared/password-rules.ts for why
 * applying this at sign-in would lock out every account that predates the rule.
 *
 * superRefine rather than a chain of .refine() calls so a password missing two things is
 * told about both at once instead of fixing one and being refused again.
 */
/** THE TERMS ARE SIGNED BY TYPED INITIALS AT EVERY SIGNUP, NOT ONLY WHEN THEY CHANGE.
 *
 * Scott, 2026-12-15, after signing up a coach: "it auto accepted terms of use? I never had to
 * click through, I never had to read it ... Make them put their initials." The re-acceptance
 * dialog has asked for initials since 2026-09-22; the three ways an account is CREATED (signup,
 * a coach's claim link, a guardian's invite) took a tick alone. Same shape the re-acceptance
 * route checks, and the same rule as `initialsLookValid` on the client: two to five letters,
 * never checked against the account's name. */
export const termsInitialsField = z
  .string({ message: "Type your initials to sign the terms." })
  .trim()
  .min(2, "Type your initials to sign the terms.")
  .max(5, "Initials only, two to five letters.")
  .regex(/^[A-Za-z](\.?\s?[A-Za-z]){1,4}\.?$/, "Initials only, two to five letters.");

export const passwordField = z.string().superRefine((value, ctx) => {
  for (const rule of PASSWORD_RULES) {
    if (!rule.test(value)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: rule.label });
    }
  }
});

export const withdrawGuardianConsentSchema = z.object({
  confirmAthleteName: z.string().min(1, "Type the athlete's name to confirm"),
});
export type WithdrawGuardianConsentInput = z.infer<typeof withdrawGuardianConsentSchema>;

/** A guardian deleting their linked athlete's account: their own password, and the child's name
 * typed back -- the same two confirmations the withdrawal and the holder's own deletion take. */
export const guardianDeleteAthleteSchema = z.object({
  password: z.string().min(1, "Your password is required"),
  confirmAthleteName: z.string().min(1, "Type the athlete's name to confirm"),
});
export type GuardianDeleteAthleteInput = z.infer<typeof guardianDeleteAthleteSchema>;

export const claimGuardianInviteSchema = z.object({
  password: passwordField,
  agreedToTerms: z.literal(true, {
    message: "You must agree to the terms to create an account",
  }),
  // Optional in the shape only: the route requires it (requireTermsInitials in server/auth.ts),
  // with one temporary allowance for the App Store build that predates the field.
  termsInitials: termsInitialsField.optional(),
  agreedToPrivacyPolicy: z.literal(true, {
    message: "You must agree to the privacy policy to create an account",
  }),
  agreedToMinorMediaRelease: z.literal(true, {
    message: "A parent or guardian has to agree to the video and biometric consent",
  }),
  agreedToAssumptionOfRisk: z.literal(true, {
    message: "A parent or guardian has to accept the risks of athletic training",
  }),
});
export type ClaimGuardianInviteInput = z.infer<typeof claimGuardianInviteSchema>;

// A guardian's request that a specific piece of their linked athlete's
// media be taken down. Deliberately a REQUEST, not a delete: a guardian
// account can never remove anything itself. The distinction is the whole
// point of the table -- the parent is entitled to say "take that video of
// my child down" and be answered, and is not entitled to reach into their
// child's training record and erase it, which is a coach's and the
// athlete's own history as much as it is a video.
//
// Rows are never deleted and never rewritten once resolved -- same
// append-and-mark posture as consentRecords, for the same reason: the
// record that a parent asked, when, and what was done about it is exactly
// what anyone would need to produce later.
export const mediaRemovalRequestStatusEnum = pgEnum("media_removal_request_status", [
  "open",
  "approved",
  "denied",
]);

// A MINOR ASKS; THE GUARDIAN SIGNS OFF.
//
// Scott, 2026-09-10: if the athlete is underage they can opt back in, but only with a guardian
// sign-off.
//
// Before this a minor could not touch research consent at all -- the server refused, and the only
// route in was a coach relaying a guardian's answer. That is fine when the guardian raises it and
// useless when the athlete does: a 16-year-old who decides they want to be in the data set had no
// way to say so, and no way to un-say a withdrawal.
//
// So the ASK belongs to the athlete and the DECISION still belongs to the guardian. The row below
// is the ask. Approving it is what writes consent, and it writes it with the guardian as the
// grantor, so the consent trail records a real guardian decision rather than a minor's tick.
// Denying it leaves consent exactly as it was.
export const researchConsentRequestStatusEnum = pgEnum("research_consent_request_status", [
  "pending",
  "approved",
  "denied",
]);

export const researchConsentRequests = pgTable(
  "research_consent_requests",
  {
    id: serial("id").primaryKey(),
    athleteId: integer("athlete_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    // What the athlete is asking for -- opting in, or asking to come back out. Both need the
    // same sign-off, because both change whether their data leaves Forge.
    requestedGranted: boolean("requested_granted").notNull(),
    note: text("note"),
    status: researchConsentRequestStatusEnum("status").notNull().default("pending"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    decidedAt: timestamp("decided_at"),
    decidedBy: integer("decided_by").references(() => users.id, { onDelete: "set null" }),
  },
  (table) => ({
    athleteIdx: index("research_consent_requests_athlete_idx").on(table.athleteId),
    statusIdx: index("research_consent_requests_status_idx").on(table.status, table.createdAt),
  }),
);
export type ResearchConsentRequest = typeof researchConsentRequests.$inferSelect;

export const mediaRemovalRequests = pgTable(
  "media_removal_requests",
  {
    id: serial("id").primaryKey(),
    athleteId: integer("athlete_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    guardianId: integer("guardian_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    // Which video, in the same (source, id) shape storage.deleteAdminVideo
    // already takes, so approving a request reuses the one deletion path
    // that is already exercised by the retention job rather than inventing
    // a second way to remove a video.
    source: text("source").notNull(), // "set" | "skill" | "comment" | "skillComment"
    sourceId: integer("source_id").notNull(),
    // Snapshotted at request time so the queue still reads sensibly after
    // the video is gone -- an approved request whose label resolved live
    // would render as a blank row the moment it was actioned.
    label: text("label").notNull(),
    reason: text("reason"),
    status: mediaRemovalRequestStatusEnum("status").notNull().default("open"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    resolvedAt: timestamp("resolved_at"),
    resolvedBy: integer("resolved_by").references(() => users.id, { onDelete: "set null" }),
    resolutionNote: text("resolution_note"),
  },
  (table) => ({
    athleteIdx: index("media_removal_requests_athlete_idx").on(table.athleteId),
    guardianIdx: index("media_removal_requests_guardian_idx").on(table.guardianId),
    // The admin queue reads open requests oldest-first and nothing else.
    statusIdx: index("media_removal_requests_status_idx").on(table.status, table.createdAt),
    // One open request per video -- a parent tapping twice should not
    // produce two rows an admin has to action separately.
    openTargetIdx: uniqueIndex("media_removal_requests_open_target_idx")
      .on(table.source, table.sourceId)
      .where(sql`status = 'open'`),
  }),
);

export const createMediaRemovalRequestSchema = z.object({
  source: z.enum(["set", "skill", "comment", "skillComment"]),
  sourceId: z.number().int().positive(),
  reason: z.string().trim().max(500).optional().nullable(),
});

export const resolveMediaRemovalRequestSchema = z.object({
  status: z.enum(["approved", "denied"]),
  resolutionNote: z.string().trim().max(500).optional().nullable(),
});

export type MediaRemovalRequest = typeof mediaRemovalRequests.$inferSelect;

export const teams = pgTable(
  "teams",
  {
    id: serial("id").primaryKey(),
    coachId: integer("coach_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    // A random join code specific to this team -- an athlete signing up
    // with it links to the team's coach AND is added straight to the team,
    // unlike the coach's personal code which only links the coach.
    code: text("code"),
    // Optional override of the coach/org-wide branding (users.brand* --
    // see getEffectiveBrandingForUser) for this one team specifically --
    // e.g. an athletic department's own colors school-wide, with one sport
    // picking its own accent on top ("school vs. program"). Resolved
    // field-by-field, not all-or-nothing: a team that's only set its own
    // primary color still shows the org's logo underneath it, rather than
    // losing the logo the moment it sets anything of its own. Null on any
    // one field means "fall through to the org's value for that field."
    // The weight room station (2026-12-10): the name across the top of the rack screens (null =
    // the team's name), the three letters at the front of each practice code (null = the first
    // three letters of the name), and how many racks the room has.
    stationName: text("station_name"),
    stationCodePrefix: text("station_code_prefix"),
    stationRackCount: integer("station_rack_count").notNull().default(6),
    brandLogoUrl: text("brand_logo_url"),
    brandPrimaryColor: text("brand_primary_color"),
    brandSecondaryColor: text("brand_secondary_color"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => ({
    codeIdx: uniqueIndex("teams_code_idx").on(table.code),
    // getTeamsForCoach and friends look these up by coachId on every
    // roster/team-management page load -- unindexed, that's a sequential
    // scan of the whole teams table once there are enough coaches on the
    // platform for it to matter.
    coachIdx: index("teams_coach_idx").on(table.coachId),
  }),
);

export const teamMembers = pgTable(
  "team_members",
  {
    id: serial("id").primaryKey(),
    teamId: integer("team_id")
      .notNull()
      .references(() => teams.id, { onDelete: "cascade" }),
    athleteId: integer("athlete_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** The number on the athlete's jersey for this team. The weight room station shows it when two
     * athletes would otherwise read the same. Typed by the coach; never required. */
    jerseyNumber: text("jersey_number"),
  },
  (table) => ({
    pairIdx: uniqueIndex("team_member_pair_idx").on(
      table.teamId,
      table.athleteId,
    ),
  }),
);

// Which coaches on the staff are assigned to this team. Without a row
// here nothing changes: a staff coach with NO assignment on ANY team of
// the staff still sees every team and the whole roster, exactly as before
// this table existed, so an existing staff is untouched until somebody
// actually assigns someone.
//
// The rules, in full:
//   - The team owner (teams.coachId) and the staff's primary coach always
//     see every team of the staff and the whole roster. Neither is ever
//     narrowed by this table -- the primary is who does the assigning, and
//     an owner locked out of the team they made is a support ticket.
//   - A staff coach with at least one assignment anywhere in the staff
//     sees only the teams they are assigned to (plus any they own), and on
//     the roster only the athletes who are members of those teams. That is
//     the whole point: a position coach at a school gets their group, not
//     the entire athletic department.
//   - Only the primary coach may assign or unassign, and only coaches
//     already on the same staff can be assigned.
// Scoping is enforced in getTeamsForCoach/getRosterForCoach/
// getRosterAthleteForCoach (server/storage.ts) -- routes.ts's
// assertOwnsTeam derives from getTeamsForCoach, so the team member,
// branding and challenge routes are scoped by that alone, and every
// per-athlete coach route 404s through getRosterAthleteForCoach.
export const teamCoaches = pgTable(
  "team_coaches",
  {
    id: serial("id").primaryKey(),
    teamId: integer("team_id")
      .notNull()
      .references(() => teams.id, { onDelete: "cascade" }),
    coachId: integer("coach_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => ({
    pairIdx: uniqueIndex("team_coach_pair_idx").on(table.teamId, table.coachId),
    coachIdx: index("team_coaches_coach_idx").on(table.coachId),
  }),
);

export const challengeMetricEnum = pgEnum("challenge_metric", [
  "workouts_completed",
  "total_reps",
  "total_volume",
]);

// Team-scoped, not individual -- the whole roster on a team pools its effort
// toward one shared number for the challenge window, which is the point:
// this sits alongside (not instead of) the existing per-athlete leaderboard.
// Progress is never persisted/incremented on write; it's recomputed live
// from workout_logs/workout_set_entries for the window every time it's
// viewed (storage.computeTeamChallengeProgress), same "derive, don't cache"
// approach as streaks and ACWR elsewhere in this codebase -- there's no
// event stream to keep a running counter in sync with, and the underlying
// data (a set logged, then edited, then unmarked complete) already changes
// after the fact.
export const teamChallenges = pgTable(
  "team_challenges",
  {
    id: serial("id").primaryKey(),
    teamId: integer("team_id")
      .notNull()
      .references(() => teams.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    metric: challengeMetricEnum("metric").notNull(),
    // Null means "just track our total for the period," no fixed finish
    // line -- a coach can run this as an open-ended team tally instead of a
    // goal race if that fits the squad better.
    targetValue: integer("target_value"),
    startDate: date("start_date").notNull(),
    endDate: date("end_date").notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => ({
    teamIdx: index("team_challenges_team_idx").on(table.teamId),
  }),
);

export type TeamChallenge = typeof teamChallenges.$inferSelect;

export const createTeamChallengeSchema = z
  .object({
    teamId: z.number(),
    title: z.string().trim().min(1).max(80),
    metric: z.enum(["workouts_completed", "total_reps", "total_volume"]),
    targetValue: z.number().int().positive().nullable().optional(),
    startDate: z.string(),
    endDate: z.string(),
  })
  .refine((v) => v.endDate >= v.startDate, {
    message: "End date must be on or after the start date",
    path: ["endDate"],
  });

// A team's competition schedule -- lets a coach plan the training week
// around competition rather than a rigid calendar grid. Deliberately
// separate from assignments/programDays: a game day isn't training, it's a
// fixed point every athlete's microcycle gets planned relative to (GD-3,
// GD-1, GD, GD+1...), and offsets are always computed live against whatever
// is actually scheduled rather than stored, so moving a game or editing a
// program never leaves a stale offset behind.
export const teamGameDays = pgTable(
  "team_game_days",
  {
    id: serial("id").primaryKey(),
    teamId: integer("team_id")
      .notNull()
      .references(() => teams.id, { onDelete: "cascade" }),
    date: date("date").notNull(),
    opponent: text("opponent"),
    notes: text("notes"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => ({
    teamIdx: index("team_game_days_team_idx").on(table.teamId),
  }),
);

export type TeamGameDay = typeof teamGameDays.$inferSelect;

export const createTeamGameDaySchema = z.object({
  date: z.string().min(1),
  opponent: z.string().trim().max(100).optional(),
  notes: z.string().trim().max(500).optional(),
});

// Shared coaching staff: lets multiple coach accounts operate as one
// program (roster, teams, exercises, programs, analytics) instead of one
// coach owning everything alone -- built for a program with an assistant/
// position-coach staff, not just a solo coach. primaryCoachId is always the
// staff's original coach account; every read-side query that scopes by
// "this coach's data" is widened to the whole staff list via
// getEffectiveCoachIds (server/storage.ts), so it doesn't matter which
// staff member created a given athlete link, program, or exercise --
// everyone on the staff sees the same thing. Joining uses a coach's own
// staffInviteCode (users.staffInviteCode) -- a separate credential from
// coachCode, which gets shared publicly for athlete self-signup and must
// never double as a full-access staff key.
// Every named value here is one toggleable slice of the app -- see
// COACH_SECTION_LABELS (shared/coach-sections.ts) for the human label of
// each. "dashboard" is deliberately not one of these: a staff coach always
// keeps their own landing page regardless of what the primary coach
// restricts, same as there's always a way back to home.
export const coachSectionEnum = pgEnum("coach_section", COACH_SECTIONS);

export const coachStaff = pgTable(
  "coach_staff",
  {
    id: serial("id").primaryKey(),
    primaryCoachId: integer("primary_coach_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    staffCoachId: integer("staff_coach_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    // Free-form display label shown instead of the generic "Coach" role
    // wherever this staff member's name renders (e.g. "Nutritionist",
    // "Strength Coach") -- purely cosmetic, doesn't change what they can
    // do or see. Null falls back to "Coach", same as today.
    staffTitle: text("staff_title"),
    // WHAT KIND OF STAFF MEMBER THIS IS (2026-11-22): "coach" (the default, every row before
    // this) or "athletic_trainer". NOT a fifth value on the role pgEnum: an athletic trainer is
    // a coach account on this staff, scoped exactly as an assistant coach is (roster, teams,
    // team_coaches narrowing), with the program-building, billing, branding and staff writes
    // refused on the server. See shared/staff-kinds.ts and server/athletic-trainer-gate.ts.
    staffKind: text("staff_kind").$type<StaffKind>().notNull().default("coach"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    // Which of the sections above this staff member does NOT get -- empty
    // (the default) means full access, same as before this existed, so a
    // staff member who joined before this feature shipped is unaffected
    // until the primary coach actively restricts them. Never applies to
    // the primary coach themself -- there's no row here for their own
    // account to restrict.
    hiddenSections: coachSectionEnum("hidden_sections").array().notNull().default([]),
  },
  (table) => ({
    pairIdx: uniqueIndex("coach_staff_pair_idx").on(
      table.primaryCoachId,
      table.staffCoachId,
    ),
    staffIdx: index("coach_staff_staff_idx").on(table.staffCoachId),
  }),
);

export const exerciseCategoryEnum = pgEnum("exercise_category", [
  "strength",
  "conditioning",
  "olympic",
  "accessory",
  "mobility",
  "plyometric",
]);

export const exercises = pgTable("exercises", {
  id: serial("id").primaryKey(),
  coachId: integer("coach_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  category: exerciseCategoryEnum("category").notNull().default("strength"),
  muscleGroup: text("muscle_group").notNull().default("Full Body"),
  // Muscles meaningfully worked besides the primary muscleGroup (e.g. a box
  // step-up's primary is Quads, but Glutes/Hamstrings/Calves all contribute
  // too) -- purely informational, shown on the exercise detail page only so
  // it never clutters the compact bank/picker views.
  secondaryMuscles: json("secondary_muscles").$type<string[]>(),
  // Which sports an exercise is particularly relevant to (e.g. Copenhagen
  // Plank -> Soccer, Hockey; Medicine Ball Scoop Toss -> Baseball, Softball)
  // -- purely a search/filter aid, not exhaustive or exclusive. Most generic
  // strength exercises are left untagged since they don't differentiate by
  // sport; this is reserved for exercises a coach would actually search by
  // sport name to find.
  sports: json("sports").$type<string[]>(),
  equipment: text("equipment").notNull().default("Barbell"),
  movementType: text("movement_type"),
  laterality: lateralityEnum("laterality"),
  // Two more classification axes on top of movementType, so a coach or the
  // AI program builder can filter/query at the level of an actual training
  // split -- "today is an upper body day" (bodyRegion) or "today is upper
  // push, horizontal only" (plane, only meaningful alongside a Push/Press/
  // Pull movementType). Deliberately independent free-text fields rather
  // than folded into movementType, matching how laterality already sits
  // beside it instead of being encoded into the movement name itself.
  bodyRegion: text("body_region"),
  plane: text("plane"),
  // A third classification axis: how many joints/patterns a rep actually
  // involves. "Compound" (multi-joint -- a squat, a bench press, a row),
  // "Isolation" (single-joint, one target muscle -- a bicep curl, a leg
  // extension), or "Combination" (two or more DIFFERENT patterns chained
  // into one continuous rep, e.g. a step-up into a shoulder press) -- see
  // COMBINATION_EXERCISE_TRAINING_PRINCIPLES in storage.ts for why that
  // third bucket exists as its own thing rather than just "a compound
  // exercise": a combination exercise is built for a time-crunched
  // general-fitness goal (elevated heart rate, max variety per minute),
  // not for loading any one pattern heavy, which is a genuinely different
  // programming intent than either compound or isolation work. Free text
  // like bodyRegion/plane above, not an enum, so a coach can always
  // override the seeded/inferred value.
  movementComplexity: text("movement_complexity"),
  // What the athlete actually logs for this exercise, set once here by the
  // coach instead of re-chosen by the athlete on every set -- not mutually
  // exclusive (a dumbbell box step-up needs both usesWeight and usesBox).
  usesWeight: boolean("uses_weight").notNull().default(true),
  usesBodyweight: boolean("uses_bodyweight").notNull().default(false),
  /**
   * PLATFORM CONTENT, and the gate on strength scoring (Scott, 2026-09-21: "we will only
   * allow tracking for Forge created exercises, keeps the percentiles more accurate").
   *
   * An explicit flag rather than "owned by an admin": ownership cannot be inferred. Every
   * exercise row has a coachId, admins included, so inferring it would silently enrol an admin's
   * own personal exercise into the standards every athlete on the platform is measured against --
   * and nothing would say it had happened.
   *
   * THIS COMMENT USED TO CITE classes.isForgeOfficial AS THE PATTERN IT FOLLOWS, and that
   * citation was circular (corrected 2026-10-23). The classes column exists, is NOT NULL DEFAULT
   * false, and has never been written true by any backfill, seed or route -- so classes and
   * programs are still decided by `coach.role === "admin"` at read time, in eight places in
   * storage.ts, which is the opposite of what this paragraph argues for. THIS column is the one
   * that is real: reconcile-schema.ts adds it, backfills it for admin-owned rows and indexes it.
   * Pointing the class read sites at their column before writing that backfill would make every
   * Forge class and program invisible to every coach, so the order is forced -- backfill first,
   * read sites after. server/forge-official-is-inferred-for-classes.test.ts holds the divergence
   * so it stays visible, and says which sites are free to move once the backfill lands.
   *
   * AND "BACKFILLED" WAS ONLY EVER HALF TRUE, CORRECTED 2026-10-24. The backfill is a one-shot
   * guarded by `applied_backfills`, and render.yaml's build command is
   * `db:reconcile && db:seed && db:reconcile` -- so on a database created FRESH it runs against
   * an EMPTY exercises table, writes its marker anyway, and the second reconcile skips. Measured
   * on a throwaway database brought up exactly that way: 410 exercises, all owned by the
   * role-admin library owner, 0 flagged. Production was never affected (the ownership handover
   * to the admin has run in the seed since 2026-08-01, so the backfill saw an admin-owned
   * library on 2026-09-21 and flagged it, and no new exercise name has entered seed.ts since) --
   * but every dev box, every new Render service, a rebuild after a database loss and the
   * integration harness all scored nobody against anything, reading on screen as "Not enough
   * athletes on Forge yet", which is the real thin-cohort state the platform launched in.
   * `seed.ts` now flags the library it creates, keyed on its own name lists and scoped to the
   * library owner, which is the same shape createClassWithStructure already uses for classes;
   * server/the-seeded-library-is-forge-official.{test,itest}.ts hold it.
   */
  isForgeOfficial: boolean("is_forge_official").notNull().default(false),
  usesBand: boolean("uses_band").notNull().default(false),
  usesBox: boolean("uses_box").notNull().default(false),
  isCorrective: boolean("is_corrective").notNull().default(false),
  // Whether a coach can turn video/motion tracking on for this exercise in
  // a program (see VideoTrackingToggle client-side). Nullable, not a plain
  // default -- null/true both read as eligible, only an explicit false
  // restricts it, so the same seed backfill that sets false on the
  // library's non-canonical exercises (server/seed.ts) can never silently
  // re-restrict one an admin later flipped back on. Storage cost scales
  // with how many DISTINCT exercises this is true for, not with library
  // size -- see the video-retention cost model this was built to control.
  videoEligible: boolean("video_eligible"),
  videoUrl: text("video_url"),
  instructions: text("instructions"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  /* ---- TAGS (2026-11-22): warm-up, joint-care and return-to-training drills live in this same
   * library, and one search finds them. The vocabularies and their reasons are in
   * shared/exercise-tags.ts. All five are optional: an untagged exercise is an ordinary lift. */
  // Which joints the drill is about, from EXERCISE_JOINTS (shoulder ... neck).
  joints: json("joints").$type<string[]>(),
  // What it is for beside the main training, from EXERCISE_PURPOSES. None = an ordinary lift.
  purposes: json("purposes").$type<string[]>(),
  // Positions it is meant for, free text stored lower case ("pitcher", "goalkeeper").
  positions: json("positions").$type<string[]>(),
  // RETIRED AS A DECISION 2026-11-22. It once kept an exercise out of what Forge offered an athlete
  // under 14; Scott: "age doesn't matter in the weight room, its about weight room proficiency".
  // The column stays (no destructive migration) and NOTHING reads it for any decision:
  // server/no-exercise-is-filtered-by-age.test.ts holds that.
  youthSafe: boolean("youth_safe"),
  // One or two sentences shown under the exercise wherever it is placed. Never blocks anything.
  cautionNote: text("caution_note"),
  /* ---- HIDDEN, NEVER DELETED (2026-11-22 library review). A Forge exercise that was retired or
   * merged into another keeps its row: logged sets, assignments and program rows reference it and
   * still show its name. A set retiredAt leaves it out of the library, the picker, search and new
   * AI suggestions; an admin clears it to restore one. Only the seed sets it, and only on rows the
   * library owner owns, so a coach's own exercise is never hidden. See
   * shared/library-review-2026-11-22.ts. */
  retiredAt: timestamp("retired_at"),
  // The kept exercise a merged name now points at; null for a plain retirement.
  mergedIntoName: text("merged_into_name"),
  // When an admin brought a hidden exercise back. The seed never hides a row that has one, so a
  // restore is permanent.
  restoredAt: timestamp("restored_at"),
});

export const exerciseSubmissionStatusEnum = pgEnum("exercise_submission_status", [
  "pending",
  "approved",
  "rejected",
]);

// No coach opts into this -- it's populated entirely by
// storage.detectTrendingExercises whenever two or more different coaches
// independently end up with an exercise of the same name (case/whitespace
// insensitive). submittedBy is just the earliest of those coaches, kept as
// an internal reference (never shown as "submitted by" in the UI); the
// real signal is coachCount. Approving one still just hands the exercise's
// ownership to the admin -- the same coachId column that already drives
// the FORGE/initials badge, so nothing else needs to change for it to show
// up as Forge-official -- and optionally renames it in the same step.
export const exerciseSubmissions = pgTable("exercise_submissions", {
  id: serial("id").primaryKey(),
  exerciseId: integer("exercise_id")
    .notNull()
    .references(() => exercises.id, { onDelete: "cascade" }),
  submittedBy: integer("submitted_by")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  coachCount: integer("coach_count").notNull().default(1),
  status: exerciseSubmissionStatusEnum("status").notNull().default("pending"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  resolvedAt: timestamp("resolved_at"),
});

export const exerciseReportStatusEnum = pgEnum("exercise_report_status", ["open", "resolved"]);
export const exerciseIssueTypeEnum = pgEnum("exercise_issue_type", [
  "broken_video",
  "wrong_info",
  "misspelling",
  "other",
]);

// A coach flagging a problem with a Forge-official exercise they can see
// but can't fix themselves (broken video link, wrong movement type, a
// typo, etc).
export const exerciseReports = pgTable("exercise_reports", {
  id: serial("id").primaryKey(),
  exerciseId: integer("exercise_id")
    .notNull()
    .references(() => exercises.id, { onDelete: "cascade" }),
  reportedBy: integer("reported_by")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  issueType: exerciseIssueTypeEnum("issue_type").notNull(),
  note: text("note"),
  status: exerciseReportStatusEnum("status").notNull().default("open"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  resolvedAt: timestamp("resolved_at"),
});

// ---------- Skills (fully separate from Exercises/Programs) ----------
// A deliberate parallel system, not a category tacked onto `exercises` --
// a coach who only does strength & conditioning should never see a skill
// drill in their exercise bank/picker, and a skills coach should never see
// squats in theirs. Sharing one table with a filter would still leak
// through anywhere that queries "all exercises" without remembering to
// exclude skills; a separate table can't leak by construction.
export const skillExercises = pgTable(
  "skill_exercises",
  {
    id: serial("id").primaryKey(),
    coachId: integer("coach_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    // Free-text like an exercise's muscleGroup, not a fixed enum -- SKILL_TYPES
    // in client/src/lib/skill-taxonomy.ts are just suggested quick-pick
    // chips (Hitting/Fielding/Throwing/Catching/Footwork/Pitching), so a
    // coach can type one that isn't on the list and it becomes its own
    // reusable tag from then on, same pattern as every other taxonomy field.
    skillType: text("skill_type").notNull().default("Hitting"),
    // Which sports this drill applies to -- deliberately not exclusive to
    // whichever sport it was written for. A throwing/arm-care drill written
    // for baseball is just as taggable with Volleyball or Football (both
    // use the same overhead-throwing mechanics for serving/passing), so a
    // coach in either sport can still find it.
    sports: json("sports").$type<string[]>(),
    // Array, not a single value -- a drill routinely needs several pieces
    // at once (a live BP round needs a bat, balls, AND a screen), unlike an
    // exercises.equipment row which only ever needs one. Was a free-text
    // "Bat, Balls, Screen" string until the skill picker got a real
    // equipment filter (see shared/skill-taxonomy.ts's SKILL_EQUIPMENT) --
    // a compound string can't be filtered against a fixed button grid the
    // way a real array can.
    equipment: json("equipment").$type<string[]>(),
    // What the drill actually trains -- Accuracy, Arm Strength, Reaction
    // Time, and so on (see SKILL_TARGETS in client/src/lib/skill-taxonomy.ts).
    // Deliberately not a muscle group: a skill drill develops a capability,
    // not a body part, and the strength side's muscleGroup column has no
    // equivalent meaning here. Array for the same reason equipment is one --
    // a throwing drill routinely trains both Accuracy and Arm Strength at
    // once.
    targets: json("targets").$type<string[]>(),
    videoUrl: text("video_url"),
    instructions: text("instructions"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    // Admin-editable per-drill gate on skillProgramExercises.trackingLevel,
    // exact mirror of exercises.videoEligible (see that column's own
    // comment): null/true both mean a coach can turn Sprint Timing or
    // Mechanics tracking on for this drill, only an explicit false
    // restricts it. Enforced server-side in storage.resolveSkillTrackingLevel,
    // not just hidden client-side.
    videoEligible: boolean("video_eligible"),
    // Free for every Free Agent regardless of their own signupSport --
    // the cross-sport "Athletic Footwork & Agility" bucket seeded in
    // seed.ts (agility/footwork/sprint-mechanics drills genuinely shared
    // across sports, see multiSportSkillDrills' own comment) plus any
    // other drill an admin marks this way. NOT NULL/false default: unlike
    // videoEligible's "default open, opt out" posture, this is an opt-in
    // grant -- most drills are sport-specific and should stay behind
    // whichever sport's paywall they belong to. See
    // storage.getVisibleSkillExercisesForFreeAgent for how this combines
    // with users.signupSport/unlockedSkillSports to decide what's locked.
    crossSportFree: boolean("cross_sport_free").notNull().default(false),
    // Hidden, never deleted -- the same pair, and the same rules, as on exercises.
    retiredAt: timestamp("retired_at"),
    mergedIntoName: text("merged_into_name"),
    restoredAt: timestamp("restored_at"),
  },
  (table) => ({
    coachIdx: index("skill_exercises_coach_idx").on(table.coachId),
  }),
);

// A coach's own shortlist -- per-coach, not global (the same exercise can be
// a favorite for one coach and not another), so it's a join table rather
// than a column on exercises/skillExercises. Only ever read to answer "is
// this favorited" and "sort favorites first," never joined against for
// anything heavier, so two flat tables (one per exercise type) beat a single
// polymorphic one here -- no exerciseType discriminant column to keep in
// sync, and each FK stays a real, checked reference to its own table.
// A person's own shortlist of programs (2026-12-27, Scott: "a little heart that athletes and
// coaches can toggle, and a way to search and filter for them"). Per person, never shared with a
// staff-mate or a coach: it marks nothing about the program itself. Rules and routes are in
// server/program-favorites.ts.
export const programFavorites = pgTable(
  "program_favorites",
  {
    id: serial("id").primaryKey(),
    userId: integer("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    programId: integer("program_id")
      .notNull()
      .references(() => programs.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => ({
    pairIdx: uniqueIndex("program_favorites_pair_idx").on(table.userId, table.programId),
  }),
);

// What a person last chose in the Workout Picker (2026-12-31): level, equipment, goal and what to
// leave out, so the next visit asks only for the body area and the time. One row per person, its
// own table because the users table is at its column limit. See server/workout-picker.ts.
export const workoutPickerPreferences = pgTable("workout_picker_preferences", {
  userId: integer("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  choices: json("choices").$type<Record<string, unknown>>().notNull(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

// THE WEEKLY GOAL (2027-01-01): how many workouts a week a person means to do. Its own table: the
// users table is at its column limit. The week's progress is worked out on read from the workouts
// logged (shared/weekly-goal.ts), so nothing derived is stored.
export const weeklyGoals = pgTable("weekly_goals", {
  userId: integer("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  workoutsPerWeek: integer("workouts_per_week").notNull(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const favoriteExercises = pgTable(
  "favorite_exercises",
  {
    id: serial("id").primaryKey(),
    coachId: integer("coach_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    exerciseId: integer("exercise_id")
      .notNull()
      .references(() => exercises.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => ({
    pairIdx: uniqueIndex("favorite_exercises_pair_idx").on(table.coachId, table.exerciseId),
  }),
);

export const favoriteSkillExercises = pgTable(
  "favorite_skill_exercises",
  {
    id: serial("id").primaryKey(),
    coachId: integer("coach_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    skillExerciseId: integer("skill_exercise_id")
      .notNull()
      .references(() => skillExercises.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => ({
    pairIdx: uniqueIndex("favorite_skill_exercises_pair_idx").on(
      table.coachId,
      table.skillExerciseId,
    ),
  }),
);

// "Recently used" tracking for the exercise/skill picker's own quick-filter
// -- one row per (coach, item), upserted to now() every time that coach
// places it into a program/class they build (see storage.recordExerciseUsage
// and its write-site call sites). Deliberately means "the coach's own
// program-building activity," not "an athlete actually performed it" --
// the latter would need a join across the whole roster's logs just to
// answer "should this show near the top of MY picker," which is both a
// heavier query and further from what a coach means by "I use this a lot."
// A wipe-and-rebuild program save (see updateProgramStructure) bumps every
// exercise still present in that save, not just ones the coach touched this
// edit -- an accepted approximation, same posture as the video-retention
// grace window's own "safe direction to fail" comment.
export const exerciseUsageLog = pgTable(
  "exercise_usage_log",
  {
    id: serial("id").primaryKey(),
    coachId: integer("coach_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    exerciseId: integer("exercise_id")
      .notNull()
      .references(() => exercises.id, { onDelete: "cascade" }),
    lastUsedAt: timestamp("last_used_at").notNull().defaultNow(),
  },
  (table) => ({
    pairIdx: uniqueIndex("exercise_usage_log_pair_idx").on(table.coachId, table.exerciseId),
  }),
);

export const skillExerciseUsageLog = pgTable(
  "skill_exercise_usage_log",
  {
    id: serial("id").primaryKey(),
    coachId: integer("coach_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    skillExerciseId: integer("skill_exercise_id")
      .notNull()
      .references(() => skillExercises.id, { onDelete: "cascade" }),
    lastUsedAt: timestamp("last_used_at").notNull().defaultNow(),
  },
  (table) => ({
    pairIdx: uniqueIndex("skill_exercise_usage_log_pair_idx").on(
      table.coachId,
      table.skillExerciseId,
    ),
  }),
);

// Skill Programs mirror the shape of Programs (program -> weeks -> days ->
// exercises -> assignments) but reference skillExercises, not exercises,
// and deliberately drop the strength-specific concepts that don't apply to
// a drill: no training blocks/periodization phases, no supersets, no
// correctives. Camera tracking exists (see trackingLevel on
// skillProgramExercises below) but is its own simpler on/off signal, not
// the strength side's category-aware video-check toggle.
export const skillPrograms = pgTable("skill_programs", {
  id: serial("id").primaryKey(),
  coachId: integer("coach_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  description: text("description"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  // Exact mirror of programs.aiAuthored -- see its own comment. Gates the
  // "full function" AI skill form-check the same way, for the same reason:
  // only safe to let the AI critique technique unsupervised when it's
  // already this skill program's author.
  aiAuthored: boolean("ai_authored").notNull().default(false),
});

// A person's own shortlist of SKILL programs (2026-12-28, Scott: "Add the same thing to the
// skill programs"). The twin of programFavorites, on the wholly separate skill_programs table.
export const skillProgramFavorites = pgTable(
  "skill_program_favorites",
  {
    id: serial("id").primaryKey(),
    userId: integer("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    skillProgramId: integer("skill_program_id")
      .notNull()
      .references(() => skillPrograms.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => ({
    pairIdx: uniqueIndex("skill_program_favorites_pair_idx").on(table.userId, table.skillProgramId),
  }),
);

export const skillProgramWeeks = pgTable(
  "skill_program_weeks",
  {
    id: serial("id").primaryKey(),
    programId: integer("program_id")
      .notNull()
      .references(() => skillPrograms.id, { onDelete: "cascade" }),
    weekNumber: integer("week_number").notNull(),
    name: text("name"),
  },
  (table) => ({
    programIdx: index("skill_program_weeks_program_idx").on(table.programId),
  }),
);

export const skillProgramDays = pgTable(
  "skill_program_days",
  {
    id: serial("id").primaryKey(),
    weekId: integer("week_id")
      .notNull()
      .references(() => skillProgramWeeks.id, { onDelete: "cascade" }),
    dayNumber: integer("day_number").notNull(),
    title: text("title").notNull().default("Skill Session"),
    isRestDay: boolean("is_rest_day").notNull().default(false),
  },
  (table) => ({
    weekIdx: index("skill_program_days_week_idx").on(table.weekId),
  }),
);

export const skillProgramExercises = pgTable(
  "skill_program_exercises",
  {
    id: serial("id").primaryKey(),
    dayId: integer("day_id")
      .notNull()
      .references(() => skillProgramDays.id, { onDelete: "cascade" }),
    skillExerciseId: integer("skill_exercise_id")
      .notNull()
      .references(() => skillExercises.id, { onDelete: "cascade" }),
    orderIndex: integer("order_index").notNull().default(0),
    sets: integer("sets").notNull().default(3),
    reps: text("reps").notNull().default("10"),
    // Optional per-set override of reps -- null (the default, and every row
    // that predates this) means every set shares the flat `reps` target
    // above, exactly like before. When set, index i is the target for Set
    // i+1; a null entry inside the array falls back to the flat target for
    // that one set. Deliberately reps-only: elapsedSeconds-tracked (sprint)
    // sets are already per-set by nature (each attempt is just timed), so
    // there's nothing here for them to override.
    perSetReps: json("per_set_reps").$type<(number | null)[] | null>(),
    restSeconds: integer("rest_seconds"),
    notes: text("notes"),
    // A clip of THIS day's use of the drill (2026-10-04): a coach's own demo, a YouTube or
    // Vimeo link, or an upload. Null falls back to the drill's library video. The drill day
    // plays it inline.
    videoUrl: text("video_url"),
    // Only "none", "sprint", or "mechanics" are meaningful here -- "bar_path"/
    // "full"/"jump" are strength-side camera pipelines with no skill-drill
    // equivalent.
    trackingLevel: trackingLevelEnum("tracking_level").notNull().default("none"),
  },
  (table) => ({
    dayIdx: index("skill_program_exercises_day_idx").on(table.dayId),
  }),
);

export const skillAssignments = pgTable(
  "skill_assignments",
  {
    id: serial("id").primaryKey(),
    skillProgramId: integer("skill_program_id")
      .notNull()
      .references(() => skillPrograms.id, { onDelete: "cascade" }),
    athleteId: integer("athlete_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    coachId: integer("coach_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    startDate: date("start_date").notNull(),
    durationWeeks: integer("duration_weeks").notNull().default(1),
    dateOverrides: json("date_overrides").$type<Record<string, string>>(),
    // Same meaning as assignments.endedOn.
    endedOn: date("ended_on"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => ({
    athleteIdx: index("skill_assignments_athlete_idx").on(table.athleteId),
    coachIdx: index("skill_assignments_coach_idx").on(table.coachId),
  }),
);

// One row per camera-tracked skill session (sprint/agility or swing/throw
// mechanics) -- there's no broader skill-day completion/logging system yet
// (see the comment on getCalendarForAthlete's skill-entry merge in
// storage.ts), so this exists purely to keep a captured result from being a
// one-time, thrown-away number. athleteId is denormalized here (derivable
// via the assignment)
// the same way workoutLogs denormalizes it off assignments, since almost
// every read of this table filters by athlete directly.
export const skillSessionLogs = pgTable(
  "skill_session_logs",
  {
    id: serial("id").primaryKey(),
    skillAssignmentId: integer("skill_assignment_id")
      .notNull()
      .references(() => skillAssignments.id, { onDelete: "cascade" }),
    skillProgramDayId: integer("skill_program_day_id")
      .notNull()
      .references(() => skillProgramDays.id, { onDelete: "cascade" }),
    // "set null", not "cascade", and nullable -- the same rule and the same reason as
    // workoutLogEntries.programExerciseId, which the strength side settled and this side did
    // not. A coach removing a drill from a skill program day deleted every athlete's logged
    // session for it: the video, the velocities, the trust scores, the PR flag, gone, silently,
    // on an ordinary edit. Measured against a real database before it was changed -- one logged
    // session before the coach's delete, zero after.
    //
    // Losing the link to a slot that no longer exists is fine; losing what the athlete actually
    // did is not. See skillExerciseId below for how the drill's identity survives it.
    skillProgramExerciseId: integer("skill_program_exercise_id").references(
      () => skillProgramExercises.id,
      { onDelete: "set null" },
    ),
    // Which drill this session was actually logged against, resolved once at capture time and
    // never re-derived. Exactly what exerciseId is to workoutLogEntries: the live join through
    // skillProgramExercises cannot answer this once the link is null, and a slot that has since
    // been pointed at a different drill would silently relabel a historical capture rather than
    // merely orphan it.
    skillExerciseId: integer("skill_exercise_id").references(() => skillExercises.id, {
      onDelete: "set null",
    }),
    athleteId: integer("athlete_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    trackingLevel: trackingLevelEnum("tracking_level").notNull(),
    // The two columns below are what make a specific planned set (Set 1,
    // Set 2, ...) individually addressable -- editable in place rather than
    // just appended to -- the same way workoutSetEntries always has been
    // for the strength side. Null on every row that predates this (a plain
    // camera capture never picked a set slot, it just appended): those stay
    // in the table as history but don't populate the skill sheet's
    // set-pager UI. skillDayLogId (not a bare date column) anchors a row to
    // one specific occurrence of a recurring day, exactly like
    // workoutLogEntries anchors to workoutLogs instead of storing its own
    // date -- so editing last week's Set 2 can never collide with today's.
    skillDayLogId: integer("skill_day_log_id").references(() => skillDayLogs.id, {
      onDelete: "cascade",
    }),
    setNumber: integer("set_number"),
    // A hand-typed result for a mechanics/untracked drill (e.g. "18/20
    // makes", "felt smooth") -- there's no single natural number to type for
    // those the way a sprint's elapsedSeconds already covers a 40-yard-dash
    // time, so this stays a flexible free-text column instead of trying to
    // force every skillType into a numeric field.
    manualResult: text("manual_result"),
    elapsedSeconds: real("elapsed_seconds"),
    distanceYards: real("distance_yards"),
    // Which SPRINT_PRESETS entry (sprint-tracking.ts) this capture used --
    // "40yd", "5-10-5", "3-cone", etc. Distance alone can't disambiguate a
    // preset (a 20-yard split and a 5-10-5 shuttle are both 20 total yards),
    // and the route that snapshots a sprint result into the athlete's
    // testing-history combine fields (see POST .../skill-session-logs) needs
    // to know exactly which drill this was, not just how far it covered.
    // Null for mechanics rows, which have no preset.
    presetId: text("preset_id"),
    cameraAngle: text("camera_angle"),
    faults: json("faults"),
    // Mechanics-only fields (see mechanics-tracking.ts) -- null for sprint
    // rows, and vice versa for elapsedSeconds/distanceYards above. One wide
    // table rather than a second one since a session log is already a
    // single, simple "one row per capture" shape either way.
    hipShoulderSeparationDeg: real("hip_shoulder_separation_deg"),
    weightTransferPct: real("weight_transfer_pct"),
    hipRotationDeg: real("hip_rotation_deg"),
    armSlotDeg: real("arm_slot_deg"),
    armSlotLabel: text("arm_slot_label"),
    wellSequenced: boolean("well_sequenced"),
    // "throw" mode only -- see MechanicsResult.peakWristSpeedMps's own
    // comment in mechanics-tracking.ts.
    peakWristSpeedMps: real("peak_wrist_speed_mps"),
    // Both modes -- see MechanicsResult.strideLengthM's own comment in
    // mechanics-tracking.ts.
    strideLengthM: real("stride_length_m"),
    // "throw" mode only -- see the matching MechanicsResult fields' own
    // comments in mechanics-tracking.ts (a basketball jump shot's release
    // point, sharing the "throw" mode arm-slot/peak-wrist-speed metrics).
    elbowExtensionDeg: real("elbow_extension_deg"),
    releaseHeightM: real("release_height_m"),
    setPointPauseSeconds: real("set_point_pause_seconds"),
    // Both modes -- see MechanicsResult.kneeBendDepthDeg's own comment.
    kneeBendDepthDeg: real("knee_bend_depth_deg"),
    // Both optional opt-ins, not part of a normal capture -- the athlete
    // must explicitly choose to keep the clip (see the privacy comment on
    // MechanicsTrackerDialog; a capture is ephemeral by default) before
    // videoUrl is ever set, and coachAnnotationUrl only gets set afterward
    // if their coach actually opens it and draws on a frame. Reuses
    // VideoAnnotationDialog as-is (it only ever needs a bare videoUrl in,
    // an imageUrl out) rather than building a parallel comment-thread
    // system the way the strength side's workoutComments does.
    videoUrl: text("video_url"),
    coachAnnotationUrl: text("coach_annotation_url"),
    // Skills' half of workoutSetEntries.trustScorePct -- see that column's
    // own comment. Null for every row today: sprint and mechanics are two
    // of the four capture modes that still cross-check nothing and so
    // compute no confidence at all. The column exists so that when they do,
    // the answer lands somewhere queryable alongside the strength side
    // rather than as a fifth differently-named column.
    trustScorePct: integer("trust_score_pct"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    // Retention-management fields, exact mirror of workoutSetEntries'
    // videoFavorited/pendingDeletionAt (see that column's own comment) --
    // storage.sweepVideoRetentionCap applies the same per-(athlete,
    // skillExercise) rolling cap here as it does for exercise sets, using
    // the same shared/video-retention.ts limits and the same
    // hasVideoStorageAddOn purchase. No videoUploadedAt equivalent needed:
    // unlike a workout set, a skill session log is created once and never
    // resubmitted/autosaved over, so createdAt is already a stable
    // reference time.
    // EVERY SKILL DRILL EVER FILMED HAS PRODUCED NO DIAGNOSTICS AT ALL, and that was found on
    // 2026-10-07 only because Scott asked for the sampling diagnostic on "every skill and exercise
    // video capture export". Nine of the fifteen tracker dialogs -- every sprint, mechanics and
    // horizontal-load tracker, so all 215 skill drills -- had nowhere to write one: this column
    // did not exist. workout_set_entries has carried trackingDiagnostics since 2026-09-16 and the
    // skill half was simply never built, so a skill capture that went wrong left no account of
    // itself, which is the exact failure the Capture diagnostics section of CLAUDE.md exists to
    // prevent. Same json blob, same trackingDiagnosticsSchema.
    trackingDiagnostics: json("tracking_diagnostics"),
    videoFavorited: boolean("video_favorited").notNull().default(false),
    pendingDeletionAt: date("pending_deletion_at"),
    // See workoutSetEntries.staleAccountPendingDeletionAt's own comment --
    // exact mirror, kept separate from pendingDeletionAt above for the same
    // reason: an account-level dormancy grace clock must never be
    // conflatable with a per-(athlete, skillExercise) cap-excess one.
    staleAccountPendingDeletionAt: date("stale_account_pending_deletion_at"),
  },
  (table) => ({
    athleteIdx: index("skill_session_logs_athlete_idx").on(table.athleteId),
    assignmentIdx: index("skill_session_logs_assignment_idx").on(table.skillAssignmentId),
    // Same reasoning as workoutSetEntries.videoIdx -- backs the admin video
    // list's "every skill session with a video" scan.
    videoIdx: index("skill_session_logs_video_idx")
      .on(table.videoUrl)
      .where(sql`${table.videoUrl} is not null`),
    // Backs the skill sheet's per-set lookup (find/upsert this exact set's
    // row) and the whole-day read that builds every drill's sets[] array in
    // one query -- both filter by skillDayLogId first.
    dayLogSetIdx: index("skill_session_logs_day_log_set_idx").on(
      table.skillDayLogId,
      table.skillProgramExerciseId,
      table.setNumber,
    ),
  }),
);

// Day-level "I did this" marker for a skill day, exactly parallel to
// workoutLogs on the strength side -- separate from skillSessionLogs (one
// row per camera-tracked drill capture) since a skill day can include
// untracked drills too, and a whole day needs one completion state
// regardless of how many of its drills were actually camera-tracked.
export const skillDayLogs = pgTable(
  "skill_day_logs",
  {
    id: serial("id").primaryKey(),
    skillAssignmentId: integer("skill_assignment_id")
      .notNull()
      .references(() => skillAssignments.id, { onDelete: "cascade" }),
    skillProgramDayId: integer("skill_program_day_id")
      .notNull()
      .references(() => skillProgramDays.id, { onDelete: "cascade" }),
    athleteId: integer("athlete_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    date: date("date").notNull(),
    completed: boolean("completed").notNull().default(false),
    completedAt: timestamp("completed_at"),
  },
  (table) => ({
    dayInstanceIdx: uniqueIndex("skill_day_log_day_instance_idx").on(
      table.skillAssignmentId,
      table.skillProgramDayId,
      table.date,
    ),
    // Mirrors workoutLogs.athleteDateIdx -- the skills side of the same
    // "recent logs for this athlete" read, missing here even though the
    // strength side has always had it.
    athleteDateIdx: index("skill_day_logs_athlete_date_idx").on(table.athleteId, table.date),
  }),
);

// A two-way thread on a specific day of a specific skill assignment --
// exact mirror of workoutComments (see its own comment) for the skill side:
// a question about a drill, an attached video, a coach's (or, for a Free
// Agent's self-assigned day, the AI's) reply.
export const skillDayComments = pgTable(
  "skill_day_comments",
  {
    id: serial("id").primaryKey(),
    skillAssignmentId: integer("skill_assignment_id")
      .notNull()
      .references(() => skillAssignments.id, { onDelete: "cascade" }),
    skillProgramDayId: integer("skill_program_day_id")
      .notNull()
      .references(() => skillProgramDays.id, { onDelete: "cascade" }),
    authorId: integer("author_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    body: text("body").notNull(),
    videoUrl: text("video_url"),
    imageUrl: text("image_url"),
    date: text("date"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => ({
    assignmentDayIdx: index("skill_day_comments_assignment_day_idx").on(
      table.skillAssignmentId,
      table.skillProgramDayId,
    ),
  }),
);

export const programs = pgTable("programs", {
  id: serial("id").primaryKey(),
  coachId: integer("coach_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  description: text("description"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  // Set once the conversational AI program builder has ever applied a turn
  // to this program -- never cleared afterward, even if a human edits it by
  // hand later. Gates the "full function" AI features that skip any human
  // review step (autonomous form-check feedback, one-tap exercise
  // substitution): those are only safe to let the AI act on unsupervised
  // when it's already the program's author, not when it would be silently
  // rewriting a coach's program for an athlete.
  aiAuthored: boolean("ai_authored").notNull().default(false),
  // Whether an ADMIN's program is posted for everybody (coaches and Free Agents see it as a
  // Forge program) or kept to its author. Scott, 2026-11-13: "I need a way as an admin to post
  // and unpost workouts so only the admin can see." It means nothing on a program a coach or an
  // athlete owns, which was never shared outside its own staff. A program an admin creates
  // starts unposted (the admin routes write false); the column default is true only so every
  // program that existed before the switch stays exactly as visible as it was.
  isPublished: boolean("is_published").notNull().default(true),
  /* ---- TAGS (2026-11-22), so the program list's search finds "soccer preseason", "pitcher",
   * "knee return". All optional. Vocabularies in shared/exercise-tags.ts. */
  // The sport it was written for, free text like users.sport.
  sport: text("sport"),
  // When in the year it is meant to run: PROGRAM_SEASON_PHASES (off_season ... post_season). Its
  // own list, not seasonPhaseEnum, which describes where an athlete is rather than a program.
  seasonPhase: text("season_phase"),
  // Positions it is written for, lower case.
  positions: json("positions").$type<string[]>(),
  // Joints it looks after, from EXERCISE_JOINTS.
  joints: json("joints").$type<string[]>(),
  // What it is for, from EXERCISE_PURPOSES (a warm-up program, a return-to-training program).
  purposes: json("purposes").$type<string[]>(),
  // Position and team LAYERS (2026-11-22) on a Forge season program: per position, exercises to
  // swap and care drills to add; for a girls' team, warm-up drills to add. Applied for one athlete
  // on read from their assignment's season setup; the program itself is never changed by them.
  // Null = no layers. Shape and rules in shared/season-program-layers.ts.
  layers: json("layers").$type<ProgramLayers>(),
});

// A named, phase-tagged span of one or more weeks within a program (e.g.
// "Hypertrophy Block" / accumulation, "Peaking Block" / realization) --
// purely an organizational overlay on top of the existing week-chunking, so
// a program with no blocks defined behaves exactly as before.
export const programBlocks = pgTable(
  "program_blocks",
  {
    id: serial("id").primaryKey(),
    programId: integer("program_id")
      .notNull()
      .references(() => programs.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    phase: periodizationPhaseEnum("phase"),
    orderIndex: integer("order_index").notNull().default(0),
    notes: text("notes"),
  },
  (table) => ({
    programIdx: index("program_blocks_program_idx").on(table.programId),
  }),
);

export const programWeeks = pgTable(
  "program_weeks",
  {
    id: serial("id").primaryKey(),
    programId: integer("program_id")
      .notNull()
      .references(() => programs.id, { onDelete: "cascade" }),
    weekNumber: integer("week_number").notNull(),
    name: text("name"),
    // Null means "not part of any block" -- most weeks in most programs,
    // since blocks are opt-in. Set null (not cascaded) if its block is
    // deleted, so the weeks themselves are never lost.
    blockId: integer("block_id").references(() => programBlocks.id, { onDelete: "set null" }),
  },
  (table) => ({
    programIdx: index("program_weeks_program_idx").on(table.programId),
    blockIdx: index("program_weeks_block_idx").on(table.blockId),
  }),
);

export const programDays = pgTable(
  "program_days",
  {
    id: serial("id").primaryKey(),
    weekId: integer("week_id")
      .notNull()
      .references(() => programWeeks.id, { onDelete: "cascade" }),
    dayNumber: integer("day_number").notNull(),
    title: text("title").notNull().default("Training Day"),
    isRestDay: boolean("is_rest_day").notNull().default(false),
    // The day's warm-up block (2026-11-22): ordered library exercises with sets, reps or time and
    // a note, plus a note for the block. Null = no warm-up. JSON rather than a child table because
    // it is read and written whole with the day, and nothing ever points INTO it; an exercise
    // deleted from the library drops out on read. See shared/program-day-warmup.ts.
    warmup: json("warmup").$type<WarmupBlock>(),
  },
  (table) => ({
    weekIdx: index("program_days_week_idx").on(table.weekId),
  }),
);

export const programExercises = pgTable(
  "program_exercises",
  {
    id: serial("id").primaryKey(),
    dayId: integer("day_id")
      .notNull()
      .references(() => programDays.id, { onDelete: "cascade" }),
    exerciseId: integer("exercise_id")
      .notNull()
      .references(() => exercises.id, { onDelete: "cascade" }),
    orderIndex: integer("order_index").notNull().default(0),
    sets: integer("sets").notNull().default(3),
    reps: text("reps").notNull().default("10"),
    weight: text("weight"),
    restSeconds: integer("rest_seconds"),
    notes: text("notes"),
    // Exercises sharing the same (non-null) supersetGroup value, and adjacent
    // in orderIndex, are chained together and rendered as one lettered slot
    // (A1, A2...) instead of separate letters. Opaque token, not a display value.
    supersetGroup: text("superset_group"),
    // Only meaningful within a superset group (2+ exercises sharing a
    // supersetGroup token): false (default) auto-starts the rest timer
    // after every exercise's set, same as a solo exercise. true auto-starts
    // it only after the LAST exercise in the group's set -- e.g. bicep
    // curls straight into a single-arm row with no rest between them, then
    // a real rest once both are done. Ignored for solo (non-superset)
    // exercises, which always rest after every set regardless of this flag.
    restAfterGroupOnly: boolean("rest_after_group_only").notNull().default(false),
    trackingLevel: trackingLevelEnum("tracking_level").notNull().default("none"),
    videoCheckEnabled: boolean("video_check_enabled").notNull().default(false),
  },
  (table) => ({
    dayIdx: index("program_exercises_day_idx").on(table.dayId),
  }),
);

export const assignments = pgTable(
  "assignments",
  {
    id: serial("id").primaryKey(),
    programId: integer("program_id")
      .notNull()
      .references(() => programs.id, { onDelete: "cascade" }),
    athleteId: integer("athlete_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    coachId: integer("coach_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    startDate: date("start_date").notNull(),
    correctivesEnabled: boolean("correctives_enabled").notNull().default(true),
    // How many times to repeat the program's own week pattern end-to-end,
    // not "how many weeks to cut it off at" -- 1 (the default, and every
    // pre-migration row's backfilled value) means "the program's own weeks,
    // once through," identical to the only behavior that existed before
    // this column. A 4-native-week program assigned with durationWeeks=3
    // runs all 4 weeks, 3 times over (12 calendar weeks total), which is
    // what lets a coach repeat a periodized block without re-assigning it
    // every time it finishes. See resolveAssignmentDate in storage.ts.
    durationWeeks: integer("duration_weeks").notNull().default(1),
    // Manual per-day schedule overrides, keyed by program_day_id (as a
    // string) -> an explicit calendar date. Lets a coach account for games,
    // travel, or extra rest by moving individual occurrences off the rigid
    // "every 7 days from startDate" grid; days with no entry here still fall
    // back to that computed date. Only ever applied to the first cycle
    // through the program's weeks -- see resolveAssignmentDate.
    dateOverrides: json("date_overrides").$type<Record<string, string>>(),
    // The last calendar date this program still shows on. Set when its owner
    // removes a program from their calendar after logging some of it: the
    // logged days and their numbers stay, every day after this date is no
    // longer scheduled. Null (every row before 2026-12-10) means not removed.
    // A program removed before anything was logged is deleted outright.
    // A key "<program_day_id>@<calendar week number>" in dateOverrides moves
    // ONE occurrence of a day (any cycle); see resolveAssignmentDate.
    endedOn: date("ended_on"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => ({
    athleteIdx: index("assignments_athlete_idx").on(table.athleteId),
    coachIdx: index("assignments_coach_idx").on(table.coachId),
  }),
);

// Per-athlete, per-day corrective exercises. Kept separate from
// program_exercises (the shared template) because correctives are a manual
// judgment call for one specific athlete's instance of the program, not
// something that should apply to everyone assigned to it.
export const assignmentCorrectives = pgTable(
  "assignment_correctives",
  {
    id: serial("id").primaryKey(),
    assignmentId: integer("assignment_id")
      .notNull()
      .references(() => assignments.id, { onDelete: "cascade" }),
    programDayId: integer("program_day_id")
      .notNull()
      .references(() => programDays.id, { onDelete: "cascade" }),
    exerciseId: integer("exercise_id")
      .notNull()
      .references(() => exercises.id, { onDelete: "cascade" }),
    orderIndex: integer("order_index").notNull().default(0),
    sets: integer("sets").notNull().default(3),
    reps: text("reps").notNull().default("10"),
    weight: text("weight"),
    restSeconds: integer("rest_seconds"),
    notes: text("notes"),
    /** The review this corrective came out of, when it came out of one (Phase 4b of
     * docs/video-review-plan.md). ON DELETE SET NULL: a deleted review must not take the
     * athlete's prescribed work with it -- the drill is still the right drill.
     *
     * It sits HERE and not on programExercises, which is what the plan said. A program day is
     * shared by every athlete on that program, so appending to it would give the whole squad a
     * corrective prescribed for one person's knee. assignment_correctives is the existing
     * per-athlete vehicle for exactly this and already renders in the athlete's day. */
    sourceReviewId: integer("source_review_id").references(() => videoReviews.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => ({
    assignmentDayIdx: index("assignment_correctives_assignment_day_idx").on(
      table.assignmentId,
      table.programDayId,
    ),
  }),
);

// Per-athlete, per-day exercise substitution -- same "override one athlete's
// specific occurrence of a shared day, never the program template" pattern
// as assignment_correctives above, but for swapping an already-prescribed
// exercise rather than adding one. Lets a flare-up get a modified session
// today without editing program_exercises, which every other athlete on
// that program still shares. One row per swapped program_exercise; a
// program_exercise with no row here is shown as originally prescribed.
export const assignmentExerciseOverrides = pgTable(
  "assignment_exercise_overrides",
  {
    id: serial("id").primaryKey(),
    assignmentId: integer("assignment_id")
      .notNull()
      .references(() => assignments.id, { onDelete: "cascade" }),
    programDayId: integer("program_day_id")
      .notNull()
      .references(() => programDays.id, { onDelete: "cascade" }),
    programExerciseId: integer("program_exercise_id")
      .notNull()
      .references(() => programExercises.id, { onDelete: "cascade" }),
    substituteExerciseId: integer("substitute_exercise_id")
      .notNull()
      .references(() => exercises.id, { onDelete: "cascade" }),
    reason: text("reason"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => ({
    assignmentDayIdx: index("assignment_exercise_overrides_assignment_day_idx").on(
      table.assignmentId,
      table.programDayId,
    ),
    uniquePerExercise: uniqueIndex("assignment_exercise_overrides_unique_idx").on(
      table.assignmentId,
      table.programDayId,
      table.programExerciseId,
    ),
  }),
);

export type AssignmentExerciseOverride = typeof assignmentExerciseOverrides.$inferSelect;

// An athlete saying today's prescribed work is too hard, and the lowered
// prescription that came back. Same "override one athlete's occurrence of a
// shared day, never the program template" shape as the two tables above, for a
// third kind of change: the same movement, less of it.
//
// It is a table rather than a transient reply because
// regressExerciseForAthlete's whole contract is that the change is RECORDED and
// visible to the coach. An athlete quietly training lighter for six weeks is a
// coaching problem the coach never learns about, and a suggestion that vanished
// when the screen closed would have been exactly that with extra steps. The
// athlete's own note is kept alongside it: "knee felt off" is the part a coach
// most needs and the AI summary is the part they need least.
export const assignmentExerciseRegressions = pgTable(
  "assignment_exercise_regressions",
  {
    id: serial("id").primaryKey(),
    assignmentId: integer("assignment_id")
      .notNull()
      .references(() => assignments.id, { onDelete: "cascade" }),
    programDayId: integer("program_day_id")
      .notNull()
      .references(() => programDays.id, { onDelete: "cascade" }),
    programExerciseId: integer("program_exercise_id")
      .notNull()
      .references(() => programExercises.id, { onDelete: "cascade" }),
    /** The date the athlete asked, so a coach can see "three Mondays running"
     * rather than one undated fact. Unlike an override, which is a property of
     * the occurrence, this is a property of the moment. */
    date: text("date").notNull(),
    sets: integer("sets").notNull(),
    reps: text("reps").notNull(),
    loadHint: text("load_hint").notNull(),
    summary: text("summary").notNull(),
    athleteNote: text("athlete_note"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => ({
    assignmentDayIdx: index("assignment_exercise_regressions_assignment_day_idx").on(
      table.assignmentId,
      table.programDayId,
    ),
    // One per exercise per day: asking twice replaces the first answer rather
    // than stacking two regressions on the same slot.
    uniquePerExerciseDate: uniqueIndex("assignment_exercise_regressions_unique_idx").on(
      table.assignmentId,
      table.programDayId,
      table.programExerciseId,
      table.date,
    ),
  }),
);

export type AssignmentExerciseRegression = typeof assignmentExerciseRegressions.$inferSelect;

export const workoutLogs = pgTable(
  "workout_logs",
  {
    id: serial("id").primaryKey(),
    assignmentId: integer("assignment_id")
      .notNull()
      .references(() => assignments.id, { onDelete: "cascade" }),
    programDayId: integer("program_day_id")
      .notNull()
      .references(() => programDays.id, { onDelete: "cascade" }),
    athleteId: integer("athlete_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    date: date("date").notNull(),
    completed: boolean("completed").notNull().default(false),
    completedAt: timestamp("completed_at"),
    // Bumped by every successful submitWorkoutLog. A save is a full
    // delete-and-reinsert of this day's entries and sets, so a client saving
    // from a stale picture of the day does not merge with what is already
    // stored -- it replaces it. That is how a whole workout disappeared: the
    // day view falls back to an offline cache when the fetch fails (a deploy,
    // a dropped signal), hydrates from that older snapshot, and its next
    // autosave writes the older snapshot back over the newer rows.
    //
    // The client sends the revision it hydrated from. If this column has moved
    // on since, the save is refused (409) instead of applied, and the client
    // reloads rather than overwrites. See submitWorkoutLog and
    // StaleWorkoutLogError in server/storage.ts.
    revision: integer("revision").notNull().default(0),
  },
  (table) => ({
    dayInstanceIdx: uniqueIndex("workout_log_day_instance_idx").on(
      table.assignmentId,
      table.programDayId,
      table.date,
    ),
    // Backs getRecentWorkoutLogsForAthlete's "last 60 logs before date X for
    // this athlete" query -- the single hottest read in the app, run on
    // every workout day view.
    athleteDateIdx: index("workout_logs_athlete_date_idx").on(table.athleteId, table.date),
  }),
);

// One row per logged exercise (either a program exercise or a corrective --
// exactly one of the two FKs is set). Actual per-set performance lives in
// workoutSetEntries below, sized to however many sets were prescribed.
export const workoutLogEntries = pgTable(
  "workout_log_entries",
  {
  id: serial("id").primaryKey(),
  workoutLogId: integer("workout_log_id")
    .notNull()
    .references(() => workoutLogs.id, { onDelete: "cascade" }),
  // "set null", not "cascade" -- updateProgramDay replaces a program day's
  // entire programExercises row set (delete-all, reinsert fresh) on every
  // single edit, even ones that don't touch this exercise. With cascade,
  // that silently deleted every athlete's already-logged sets for the day
  // -- real weight, tracked velocities, video, everything -- the instant a
  // coach edited anything about it. Losing the link to a no-longer-current
  // program-exercise config is fine (nothing about it still exists to link
  // to); losing the athlete's actual recorded performance is not. See
  // exerciseId below for how a set's exercise identity survives that.
  programExerciseId: integer("program_exercise_id").references(
    () => programExercises.id,
    { onDelete: "set null" },
  ),
  // Snapshot of which exercise this entry was actually logged against,
  // resolved once at submission time (see submitWorkoutLog) and never
  // re-derived afterward. programExerciseId's live join through
  // programExercises can't be used for this: a later program-day edit can
  // leave that FK null (see its own comment) or pointing at a row that's
  // since been reassigned to a completely different exercise, which would
  // silently relabel -- not just orphan -- a historical set's data. This
  // column is what every historical read (admin tracking report, PR
  // detection, etc.) should resolve exercise identity through instead.
  exerciseId: integer("exercise_id").references(() => exercises.id, { onDelete: "set null" }),
  correctiveId: integer("corrective_id").references(
    () => assignmentCorrectives.id,
    { onDelete: "cascade" },
  ),
  weightMode: weightModeEnum("weight_mode").notNull().default("numeric"),
  rpe: integer("rpe"),
  notes: text("notes"),
  // TEMPORARY: dropped from the app's data model long ago (superseded by
  // workoutSetEntries + correctiveId/weightMode above), but never actually
  // dropped from the deployed database. Declaring them here as unused,
  // harmless leftovers lets drizzle-kit push see them as already-accounted-
  // for, so it can't confuse a genuinely new column (like correctiveId) for
  // a rename of one of these -- that ambiguity was silently aborting the
  // rest of the migration on every deploy since correctives shipped. Remove
  // these three lines in a follow-up PR once a deploy has run successfully
  // with this in place (at that point corrective_id will already exist, so
  // dropping them will be an unambiguous "drop column", not a rename guess).
  actualSets: integer("actual_sets"),
  actualReps: text("actual_reps"),
  actualWeight: text("actual_weight"),
  },
  (table) => ({
    // Every roster-wide read (ACWR, load trend, exercise history) joins
    // workout_logs -> workout_log_entries -> workout_set_entries; without
    // this, that last hop was a sequential scan of the whole table
    // regardless of how few rows a single coach's roster touches --
    // invisible in dev, a 200ms+ full scan once the table hit ~500k rows.
    workoutLogIdx: index("workout_log_entries_workout_log_id_idx").on(table.workoutLogId),
  }),
);

export const workoutSetEntries = pgTable(
  "workout_set_entries",
  {
  id: serial("id").primaryKey(),
  logEntryId: integer("log_entry_id")
    .notNull()
    .references(() => workoutLogEntries.id, { onDelete: "cascade" }),
  setNumber: integer("set_number").notNull(),
  // WHICH SIDE THIS ROW IS, on a unilateral exercise (shared/unilateral-sides.ts). Every set of a
  // unilateral lift is two rows, one per side, each filmed and measured on its own -- Scott,
  // 2026-11-06: "every set, every rep, every unilateral exercise needs to have a way to film both
  // sides separately." Null on a bilateral lift and on every row saved before this existed; a null
  // on a unilateral lift is shown as "side not recorded" and never back-filled, because which arm
  // the camera saw is a fact about the take, not a guess. The tracker is TOLD this side
  // (trackingDiagnostics.trace.declaredSide) and records whether the hand it measured agrees.
  side: bodySideEnum("side"),
  // 2026-12-22: how hard THIS set felt, 1 to 10. Scott: "the rpe should be set specific, set one
  // will be different than set 5". Null on every set saved before this existed; those sets show
  // the exercise's one value (workout_log_entries.rpe), which is still written as the hardest
  // set's value so every older reader of that column keeps working.
  rpe: integer("rpe"),
  reps: text("reps"),
  weight: text("weight"),
  // The athlete's preferred unit at the moment this set was logged -- weight
  // is otherwise a unitless string, which makes history/PR comparisons and
  // coach analytics ambiguous once an athlete ever switches lbs/kg. Null for
  // bodyweight/band sets (weightMode lives on the parent log entry) and for
  // rows logged before this column existed.
  weightUnit: weightUnitEnum("weight_unit_at_log"),
  // Only populated for band/box exercises respectively (see exercises.usesBand
  // / usesBox) -- independent of weight/weightUnit above so a combo movement
  // like a dumbbell box step-up can carry both a weight AND a box height on
  // the same set.
  bandColor: text("band_color"),
  boxHeight: text("box_height"),
  boxHeightUnit: boxHeightUnitEnum("box_height_unit"),
  // Bar-speed/bar-path CV metrics for this set, computed on-device and
  // synced as plain numbers -- never the source video. Null unless the
  // exercise's trackingLevel was "bar_path"/"full" when this set was logged.
  peakVelocityMps: real("peak_velocity_mps"),
  meanVelocityMps: real("mean_velocity_mps"),
  concentricSeconds: real("concentric_seconds"),
  eccentricSeconds: real("eccentric_seconds"),
  barPathDeviationCm: real("bar_path_deviation_cm"),
  barPathTrace: json("bar_path_trace"),
  // Heuristic biomechanics flags from on-device pose estimation (squat
  // depth, knee valgus, forward lean, bar path drift) -- see
  // pose-tracking.ts's detectFormFaults. Empty/null when nothing was
  // flagged, not just when tracking wasn't on.
  formFaults: json("form_faults"),
  // Per-rep velocity decay / depth-consistency / sticking-point curve for
  // this set -- see bar-tracking.ts's RepBreakdown. Null for sets tracked
  // before this existed, same as the other CV columns above.
  repBreakdown: json("rep_breakdown"),
  // Independent left/right wrist path traces (same coordinate convention as
  // barPathTrace) for spotting side-to-side asymmetry that the single
  // averaged bar path can't show. Null when one side was out of frame too
  // much of the set to build a trace.
  armPathTrace: json("arm_path_trace"),
  // Estimated output power from the same tracked trace, using the set's
  // entered weight as load (mass * 9.81 * concentric velocity) -- null
  // whenever there's no numeric weight to use as load, same as the other CV
  // columns above being null when tracking wasn't on. peakPowerWatts pairs
  // with peakVelocityMps, meanPowerWatts with meanVelocityMps.
  peakPowerWatts: real("peak_power_watts"),
  meanPowerWatts: real("mean_power_watts"),
  // Mean velocity of the eccentric (lowering) phase, averaged across the
  // set -- the concentric-side numbers above already exist; this is the
  // other half, matching what velocity-based-training tools like Perch
  // report as a separate figure rather than folding it into concentric.
  eccentricMeanVelocityMps: real("eccentric_mean_velocity_mps"),
  // Average per-rep vertical range of motion for the set, in cm -- distance
  // traveled during the concentric (lifting) phase, from the same trace
  // barPathDeviationCm is derived from.
  romCm: real("rom_cm"),
  // Average of repBreakdown's own per-rep "eai" (see bar-tracking.ts's RepBreakdown comment for
  // the full reverse-engineered-from-OVR explanation) across the set -- same "average of the
  // per-rep numbers" pattern as romCm above.
  meanEai: real("mean_eai"),
  // Fatigue within the set: how much peak concentric velocity dropped from
  // the first rep to the last, as a percentage. Null for single-rep sets
  // (nothing to compare against).
  velocityLossPercent: real("velocity_loss_percent"),
  // One set can carry an athlete-recorded form-check clip of that specific
  // set (not just one video per exercise per day) -- see
  // form-video-recorder-dialog.tsx and set-video-review.tsx. Every
  // recorded clip is kept; formCheckFlag is how the athlete marks which one
  // was their best/worst for the side-by-side comparison view, not a
  // deletion signal.
  formCheckVideoUrl: text("form_check_video_url"),
  formCheckFlag: formCheckFlagEnum("form_check_flag"),
  // HOW the video above reached this row when it did not arrive with the set itself. Null for
  // a clip the client sent inline on the workout-log save (the ordinary Wi-Fi path). One of
  // VIDEO_ATTACH_REASONS when attachVideoToLoggedSet wrote it later: the clip was queued for
  // lack of Wi-Fi ("offline_flush"), retried after a 5xx ("server_error_retry"), or linked by
  // hand from the Video Bank ("manual"). Carried forward on a resave with the url (see
  // priorVideoByKey in submitWorkoutLog); a different url clears it.
  videoAttachReason: text("video_attach_reason"),
  // Auto-computed at save time (submitWorkoutLog), never client-set: true
  // when this set's weight beat every prior set's weight for the exact
  // same (exercise, weight unit, rep count) combination as of the date it
  // was logged. Purely cosmetic -- a "PR" badge on the video -- and
  // deliberately immutable once true (a later set beating this one doesn't
  // retroactively un-flag it; it really was a milestone at the time).
  isPr: boolean("is_pr").notNull().default(false),
  // Retention-management fields, independent of formCheckFlag above (that's
  // a coach-facing best/worst comparison tag; this is the athlete's own
  // heart -- explicit, and the ONLY thing that exempts a video from the
  // rolling-cap sweep below). videoUploadedAt is carried forward across a
  // same-day resubmission when the video URL hasn't changed, so editing
  // e.g. a rep count doesn't make an untouched video look freshly captured
  // to the retention sweep. See shared/video-retention.ts /
  // server/billing.ts's getVideoRetentionLimits for the actual caps
  // (baseline vs. the paid add-on), which apply to both coach-rostered
  // athletes and Free Agents alike -- this isn't Free-Agent-only.
  videoFavorited: boolean("video_favorited").notNull().default(false),
  videoUploadedAt: timestamp("video_uploaded_at"),
  // Set the first time this video becomes one of the oldest-beyond-the-cap
  // unfavorited videos for its (athlete, exercise) pair (see
  // video-retention-job.ts) -- starts a grace window (with a push/email/
  // in-app notice) before the file is actually deleted, rather than
  // purging the instant it's over the limit. Cleared if the athlete
  // favorites it, or if it falls back within the cap before the grace
  // window elapses (newer excess videos got purged first). Note: any
  // autosave of this set's day deletes and reinserts every set row on it
  // (see submitWorkoutLog), which resets this back to null along with
  // everything else -- editing an old day during a video's grace window
  // restarts that video's clock rather than losing it, the safe direction
  // for this particular edge case to fail.
  pendingDeletionAt: date("pending_deletion_at"),
  // Separate grace-window clock for storage.sweepStaleAccountVideos --
  // deliberately its own column rather than reusing pendingDeletionAt
  // above, since that field is scoped to ONE video being excess under its
  // own (athlete, exercise) cap, while this one is scoped to the whole
  // ACCOUNT having gone dormant. Sharing one column between the two would
  // mean an active-but-over-cap athlete's legitimate pendingDeletionAt
  // could get silently cleared the moment that same athlete's account also
  // happened to look "recovered" from a past dormant period, canceling a
  // deletion the cap sweep genuinely still wants. Same
  // resets-to-null-on-resubmission behavior as pendingDeletionAt above.
  staleAccountPendingDeletionAt: date("stale_account_pending_deletion_at"),
  // "jump" tracking mode's numbers (see jump-tracking.ts) -- null unless
  // trackingLevel was "jump" when this set was logged. Best-of-set height
  // and distance rather than an average, same convention as peakVelocityMps
  // being the set's best rep. barPathTrace above is reused for the jump's
  // ankle-height trace (same {t,x,y} shape, just a vertical excursion
  // instead of horizontal bar drift) rather than adding a redundant column.
  jumpHeightCm: real("jump_height_cm"),
  jumpDistanceCm: real("jump_distance_cm"),
  groundContactSeconds: real("ground_contact_seconds"),
  reactiveStrengthIndex: real("reactive_strength_index"),
  jumpBreakdown: json("jump_breakdown"),
  // "golf_swing"/"baseball_swing" tracking mode's numbers (see
  // rotation-tracking.ts/swing-tracking.ts) -- null unless trackingLevel
  // was one of those two when this set was logged. All derived from body
  // joints only (shoulder/hip line and wrist-midpoint grip proxy), not
  // from tracking the club/bat itself -- see ar-swing-tracker-dialog.tsx's
  // own comment for why that's a deliberately separate, not-yet-built
  // piece. swingSeparationDeg is the peak shoulder-hip separation reached
  // ("X-Factor"); swingTempoRatio is backswing:downswing duration.
  swingSeparationDeg: real("swing_separation_deg"),
  swingTempoRatio: real("swing_tempo_ratio"),
  swingBackswingMs: integer("swing_backswing_ms"),
  swingDownswingMs: integer("swing_downswing_ms"),
  swingHeadSwayCm: real("swing_head_sway_cm"),
  // Cross-diagonal magnitude check on swingSeparationDeg (see rotation-tracking.ts's
  // summarizeRotation/crossDiagonalSpread) -- {score, label, notes}, pose-tracking.ts's
  // SetTrustScore shape. swingSeparationDeg had no confidence signal at all before this.
  swingTrustScore: json("swing_trust_score"),
  // "med_ball" tracking mode's numbers (see av-medball-tracker-dialog.tsx) --
  // null unless trackingLevel was "med_ball" when this set was logged.
  // Hardest throw of the set (max(medBallRepBreakdown[].peakSpeedMps)) -- kept as the one
  // headline number for whatever still reads just this (PRs, the exercise history chart), now
  // computed from real per-rep detection (medBallRepBreakdown below) rather than one blend
  // across the whole clip. medBallPeakSpeedMps is a confidence-weighted blend of
  // AvImplementTracker's own tracked ball speed and mechanics-tracking.ts's
  // peakWristSpeedMps proxy (see pose-tracking.ts's blendSpeedEstimates) --
  // whichever signal exists alone when the other one didn't track
  // confidently enough, blended between the two when both did.
  medBallPeakSpeedMps: real("med_ball_peak_speed_mps"),
  medBallReleaseHeightCm: real("med_ball_release_height_cm"),
  // Confidence in medBallPeakSpeedMps (see blendSpeedEstimates) -- {score, label, notes}.
  medBallTrustScore: json("med_ball_trust_score"),
  // One entry per detected throw within the recording (see pose-tracking.ts's
  // detectThrowReps) -- {repNumber, peakSpeedMps, trust}[], same SetTrustScore shape as
  // medBallTrustScore but per rep. "if i do 10 reps, it only shows one average m/s not 10
  // averages, which is wrong" -- this is that fix. Null/empty for sets logged before this
  // existed (medBallPeakSpeedMps/medBallTrustScore alone still describe those).
  medBallRepBreakdown: json("med_ball_rep_breakdown"),
  // "kb_swing" tracking mode's numbers (see kb-swing-tracking.ts) -- null
  // unless trackingLevel was "kb_swing" when this set was logged.
  // Best-of-set peak, same "best rep, not an average" convention
  // jumpHeightCm/medBallPeakSpeedMps already use. kbSwingPeakSpeedMps is
  // full 3D speed magnitude, not the vertical-only formula every other
  // tracked mode's velocity numbers use -- see trackingLevelEnum's own
  // comment on why a swing's arc needs different math. Also a
  // confidence-weighted blend (see medBallPeakSpeedMps's own comment) of the
  // wrist-midpoint trace's own peak and AvImplementTracker's bell-tracked
  // speed, rather than the wrist-only reading kb-swing-tracking.ts computes
  // on its own.
  kbSwingPeakSpeedMps: real("kb_swing_peak_speed_mps"),
  kbSwingPeakHeightCm: real("kb_swing_peak_height_cm"),
  // Confidence in kbSwingPeakSpeedMps (see blendSpeedEstimates) -- {score, label, notes}.
  kbSwingTrustScore: json("kb_swing_trust_score"),
  // "horizontal_load" tracking mode's numbers (sled push/pull, loaded
  // carry -- see av-horizontal-load-tracker-dialog.tsx) -- null unless
  // trackingLevel was "horizontal_load" when this set was logged. Same
  // shape as skillSessionLogs' own sprint fields (elapsed/distance/speed)
  // since this reuses sprint-tracking.ts's checkpoint-crossing model
  // directly rather than a continuous-position trace.
  horizontalLoadElapsedSeconds: real("horizontal_load_elapsed_seconds"),
  horizontalLoadDistanceYards: real("horizontal_load_distance_yards"),
  horizontalLoadAvgSpeedYardsPerSec: real("horizontal_load_avg_speed_yards_per_sec"),
  // Per-rep left/right knee-drive comparison for bilateral lower-body lifts
  // (see pose-tracking.ts's computeLegDriveAsymmetry) -- null unless the
  // exercise's movementType was "Squat" (or it was jump-tracked) and both
  // legs stayed in frame long enough during the drive phase to trust a
  // comparison. Not applicable to unilateral exercises (single-leg squats,
  // lunges), which load one leg at a time rather than both at once.
  legDriveAsymmetry: json("leg_drive_asymmetry"),
  // Per-rep left/right arm-drive comparison for a bilateral shared-bar
  // press/pull (see bar-tracking.ts's computeArmDriveAsymmetry) -- the arm
  // equivalent of legDriveAsymmetry above, built from the two independent
  // implement trackers bar-tracker-dialog.tsx already runs for tilt/grip
  // width rather than a joint angle (a press/pull has no knee to measure
  // drive rate from). Null unless the equipment used a shared bar and the
  // movement was a bilateral Push/Pull with enough clean data on both sides.
  armDriveAsymmetry: json("arm_drive_asymmetry"),
  // Per-rep tracking-confidence score (see bar-tracking.ts's
  // computeRepTrustScores) -- folds position-fusion confidence,
  // tracker-disagreement rejections, and the whole set's movement-mismatch/
  // camera-alignment status into one number/label per rep, so a coach
  // reviewing this set later can tell which reps' numbers to actually
  // believe instead of only ever seeing that context live, in the tracker
  // dialog, at the moment the set was captured.
  // The set's load in POUNDS, and its rep count as a number, both resolved
  // once at save time from the free-text columns above.
  //
  // reps and weight are text because they have to be: "8-10", "AMRAP", a
  // weight an athlete typed however they type it. But every consumer that
  // wants to compute with them was re-deriving them independently -- twenty
  // parseFloat sites for weight alone -- and each one decided for itself
  // whether to convert kg to lbs. Ten of them did not, including the
  // platform-wide research aggregates (pooled 1RM per sport, the ACWR load
  // series). Since weightUnit is per ENTRY and the schema explicitly
  // supports a superset pairing a dumbbell lift in lbs with a kettlebell
  // lift in kg, those sums were adding two different units together.
  //
  // Pounds rather than kilograms only because that is what
  // preferredWeightUnit defaults to and what most of the existing
  // comparisons already assumed; nothing here depends on which was picked,
  // only on there being one.
  //
  // Null, not zero, whenever there is no numeric load to speak of -- a
  // bodyweight, band or box set did not lift zero pounds, it lifted an
  // amount this schema does not record. Same for a weight that will not
  // parse. Consumers must keep skipping nulls rather than treating them as
  // a floor.
  weightLbs: real("weight_lbs"),
  repsCount: integer("reps_count"),
  trustScores: json("trust_scores"),
  // The one number you can ask about across every capture mode.
  //
  // Confidence is otherwise spread across four differently-named columns --
  // trustScores (per rep, bar path and full), swingTrustScore,
  // medBallTrustScore and kbSwingTrustScore (set-level, best-of-set modes)
  // -- with each new mode adding another. That shape makes "which captures
  // came back low-confidence" unanswerable in SQL, because there is no
  // column to ask it of, and it is why a mode can ship with no cross-check
  // at all without anything noticing.
  //
  // Derived server-side at save time (see resolveTrustScorePct in
  // storage.ts) rather than sent by the client: the per-mode payloads
  // already carry it, so this is a normalization of data the client is
  // sending anyway, and a client cannot claim a confidence its own numbers
  // do not support. The lowest per-rep score for the modes that score per
  // rep, matching how queryAthletesAdvanced already reports
  // minTrustScorePct; the set-level score for the modes that carry one
  // instead. Null when a set carried no trust score at all, which includes
  // every hand-logged set and the modes that still compute no confidence.
  trustScorePct: integer("trust_score_pct"),
  // Session-level camera/AI context for this set's recording -- see
  // captureDeviceInfoSchema's own comment. Null for sets logged before this existed, and for
  // any set that isn't camera-tracked (nothing to capture).
  captureDeviceInfo: json("capture_device_info"),
  // Pipeline-stage diagnostics (calibration, body-pose, object detection, why an empty set came
  // back empty) -- see trackingDiagnosticsSchema's own comment. Null for sets logged before
  // this existed, and for any set that isn't camera-tracked.
  trackingDiagnostics: json("tracking_diagnostics"),
  // Real per-frame skeleton positions from the SAME live tracking pass that produced this set's
  // other numbers -- see skeletonReplayFrameSchema's own comment for why this exists. iOS-only
  // for now (see video-analysis-dialog.tsx's toggleSkeleton): Android/MediaPipe's skeleton replay
  // re-runs its own tracker fresh against the saved video file on demand and never needed this,
  // but Vision framework has no such "replay the model against a stored clip from any device"
  // path, so the ONLY way to show a real skeleton overlay on an iOS-tracked set's video is to
  // have saved the joints live, during the original capture, and play those back. Null for
  // every set that isn't camera-tracked on iOS, and for sets logged before this existed.
  skeletonFrames: json("skeleton_frames"),
  // WHERE THE FRAMES LIVE NOW: a file under UPLOADS_ROOT/set-traces, written by submitWorkoutLog
  // since 2026-10-16, with the `/uploads/...` path here and `skeletonFrames` null. The column
  // above stays for the rows written before that until set-trace-offload-job.ts has moved each
  // one, and the readers accept either. See server/set-trace-files.ts for why (this one column
  // was 92% of the database).
  skeletonFramesPath: text("skeleton_frames_path"),
  },
  (table) => ({
    // Same reasoning as workoutLogEntries.workoutLogIdx just above -- the
    // last hop of the same roster-wide join chain.
    logEntryIdx: index("workout_set_entries_log_entry_id_idx").on(table.logEntryId),
    // Partial index backing the "every set with a video" scan
    // (diagnoseVideoBacklog, cleanupOrphanedVideoRows) -- only ~5% of rows
    // have a non-null formCheckVideoUrl, but without this the WHERE ... IS
    // NOT NULL filter was a full sequential scan of the whole (multi-
    // million-row) table every time.
    videoIdx: index("workout_set_entries_video_idx")
      .on(table.formCheckVideoUrl)
      .where(sql`${table.formCheckVideoUrl} is not null`),
  }),
);

// A two-way thread on a specific day of a specific assignment -- an athlete
// flagging a rough set or attaching a form-check video, a coach replying.
// Scoped to (assignmentId, programDayId) rather than a workoutLog row so the
// thread exists even before the athlete has logged anything for that day.
export const workoutComments = pgTable(
  "workout_comments",
  {
    id: serial("id").primaryKey(),
    assignmentId: integer("assignment_id")
      .notNull()
      .references(() => assignments.id, { onDelete: "cascade" }),
    programDayId: integer("program_day_id")
      .notNull()
      .references(() => programDays.id, { onDelete: "cascade" }),
    authorId: integer("author_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    body: text("body").notNull(),
    videoUrl: text("video_url"),
    // A coach-drawn markup on a paused frame of the athlete's video -- e.g.
    // circling a knee valgus moment -- saved as a PNG and attached the same
    // way a video link is, just a different media type on the same comment.
    imageUrl: text("image_url"),
    // A saved video review, shared as a reply. Lands in the same place the coach's drawn
    // annotation already does (imageUrl above), because that is where the athlete is already
    // looking -- a review that arrives somewhere new is a review nobody opens. The row here
    // carries only the reference; the review itself is scoped by its own sharedWithAthleteAt,
    // so a comment pointing at an unshared review still shows the athlete nothing.
    videoReviewId: integer("video_review_id").references(() => videoReviews.id, {
      onDelete: "set null",
    }),
    // The workout day this comment/video is actually FOR (the athlete's
    // calendar date, e.g. logging a session for last Friday two days late)
    // -- deliberately separate from createdAt below, which is just when the
    // comment row was written and can be well after the fact for a
    // backfilled log. Null for older rows written before this existed, and
    // for a coach's own reply/annotation (a reply isn't "for" any one
    // occurrence of a recurring program day the way an athlete's submission
    // is), in which case display falls back to createdAt.
    date: text("date"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => ({
    assignmentDayIdx: index("workout_comments_assignment_day_idx").on(
      table.assignmentId,
      table.programDayId,
    ),
    // Same reasoning as workoutSetEntries.videoIdx -- backs the admin video
    // list's "every comment with a video attachment" scan.
    videoIdx: index("workout_comments_video_idx")
      .on(table.videoUrl)
      .where(sql`${table.videoUrl} is not null`),
  }),
);

/** A coach's own library of model lifts to compare an athlete against.
 *
 * THE COPY IS THE POINT, and it is the one rule here that cannot be relaxed. A reference taken
 * from a roster athlete's clip COPIES the file rather than pointing at it, because the athlete's
 * clip is subject to their retention cap and their deletion rights: a reference that pointed at
 * it would either break when the cap purged it, or -- far worse -- quietly keep an athlete's
 * footage alive after they asked for it to go. The copy belongs to the coach and is governed by
 * the coach's own retention, and `sourceAthleteId` records where it came from so the provenance
 * is answerable later.
 *
 * Visible to the coach and their staff. Never to an athlete: a reference is teaching material a
 * coach curated, and one athlete's lift becoming another athlete's "model" is a decision the
 * coach makes explicitly, not a side effect of the library existing.
 */
export const referenceClips = pgTable(
  "reference_clips",
  {
    id: serial("id").primaryKey(),
    coachId: integer("coach_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    /** Free text rather than an exercise id: a reference is often a lift Forge's library does
     * not carry (a competition clean from video, a drill the coach invented). */
    movement: text("movement"),
    videoUrl: text("video_url").notNull(),
    /** "uploaded" or "from_athlete" -- which path produced this copy. */
    source: text("source").notNull().default("uploaded"),
    /** Present only for source = from_athlete. Provenance, never a live link to their clip. */
    sourceAthleteId: integer("source_athlete_id").references(() => users.id, {
      onDelete: "set null",
    }),
    notes: text("notes"),
    /** THE FORGE REFERENCE LIBRARY (2026-12-23). True on a model clip an admin uploaded for
     * everybody: every coach sees it beside their staff's own clips, and anybody who can use the
     * compare tool may put it on a side and save a review with it. Only an admin adds, edits or
     * removes one (server/forge-reference-library.ts); `coachId` is the admin who uploaded it.
     * Never set on a clip copied from an athlete. */
    isForgeLibrary: boolean("is_forge_library").notNull().default(false),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => ({
    coachIdx: index("reference_clips_coach_idx").on(table.coachId),
  }),
);

/**
 * A CLIP FILMED OR IMPORTED FROM THE VIDEO HOME (2026-12-22). Scott: "a way to just take a video
 * of whatever's in front of you" from the video tools, not from a workout set.
 *
 * Every other clip in Forge hangs off a set, a drill or a comment. This one hangs off nothing, so
 * this row is what says whose it is and who it shows:
 *   ownerId          who filmed or imported it. Only they may list it, review it or delete it.
 *   aboutAthleteId   who is IN it. An athlete's or Free Agent's own clip names themselves. A coach
 *                    says which roster athlete it shows, or null for nobody on the roster (the
 *                    coach's own lift, a demonstration). A clip that shows an athlete follows
 *                    that athlete's rules: it is refused when their camera collection is off,
 *                    it may only go in a review about them, and it is removed when their
 *                    footage is (withdrawal, deletion, a minor's retention window).
 * The file lives in the gated own-clips directory (imported) or form-videos (filmed with the
 * recorder) and is in the uploaded_files ledger either way.
 */
export const ownVideoClips = pgTable(
  "own_video_clips",
  {
    id: serial("id").primaryKey(),
    ownerId: integer("owner_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    aboutAthleteId: integer("about_athlete_id").references(() => users.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    videoUrl: text("video_url").notNull(),
    /** "filmed" (the recorder, from the Video home) or "imported" (a file from the device). */
    origin: text("origin").notNull().default("imported"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => ({
    ownerIdx: index("own_video_clips_owner_idx").on(table.ownerId),
    aboutIdx: index("own_video_clips_about_idx").on(table.aboutAthleteId),
    urlUnique: uniqueIndex("own_video_clips_url_unique").on(table.videoUrl),
  }),
);
export type OwnVideoClip = typeof ownVideoClips.$inferSelect;

/**
 * A BURNED-IN copy of a review, and the link somebody was given to it (Phase 5 of
 * docs/video-review-plan.md).
 *
 * Everything else about a review is deliberately data rather than a rendered video -- that is
 * what keeps it at kilobytes, editable, and free of a transcode step. This is the exception,
 * and it exists for the one thing data cannot do: leave the platform. A file somebody can send
 * to a parent, a recruiter or a physio has to carry its own drawings.
 *
 * Which is exactly why it is the most dangerous thing in the feature. A review is footage of a
 * person, very often a minor, and an export is a copy of it that outlives every permission
 * Forge enforces. So:
 *  - the link EXPIRES, and only a hash of its token is stored, like every other token here;
 *  - the row is the audit record -- who exported whose review and when -- and is insert-only;
 *  - revoking is a column, not a delete, because "this link was made and then withdrawn" is
 *    the fact somebody will need to establish later.
 */
/**
 * How long a share link lives. Two weeks: long enough for a parent to get round to opening it
 * or a recruiter to watch it twice, short enough that a link pasted into a group chat stops
 * working well before the athlete has moved schools. A number somebody chose, not a derivation.
 */
export const VIDEO_EXPORT_EXPIRY_DAYS = 14;

export const videoReviewExports = pgTable(
  "video_review_exports",
  {
    id: serial("id").primaryKey(),
    reviewId: integer("review_id")
      .notNull()
      .references(() => videoReviews.id, { onDelete: "cascade" }),
    /** Who pressed export. Not derived from the review: a staff coach may export a head
     * coach's review, and the audit question is who acted. */
    exportedBy: integer("exported_by")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** The athlete in the footage, copied rather than joined -- the audit record has to stay
     * answerable after a review is deleted. */
    athleteId: integer("athlete_id").references(() => users.id, { onDelete: "set null" }),
    videoUrl: text("video_url").notNull(),
    /** Only the hash, so a database leak alone does not hand out playable links. */
    tokenHash: text("token_hash").notNull().unique(),
    expiresAt: timestamp("expires_at").notNull(),
    revokedAt: timestamp("revoked_at"),
    /** True when the athlete was under 18 at export time, with the coach's confirmation that
     * guardian consent covers it. Stored because the answer changes as the athlete ages and
     * the record has to say what was true on the day. */
    minorAtExport: boolean("minor_at_export").notNull().default(false),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => ({
    reviewIdx: index("video_review_exports_review_idx").on(table.reviewId),
  }),
);

/**
 * A coach's saved cues -- the things they say over and over (Phase 4b of
 * docs/video-review-plan.md). Dropped onto a review's timeline, a cue becomes an ordinary
 * `cue` event carrying a COPY of its text.
 *
 * That copy is the design decision. A cue the coach later edits or deletes must not change or
 * blank what they already said in a review somebody has watched: the library is a source of
 * new events, never the storage for old ones.
 *
 * Cues belong to the coach and are visible to their staff, the same way a shared roster is.
 */
export const coachCues = pgTable(
  "coach_cues",
  {
    id: serial("id").primaryKey(),
    coachId: integer("coach_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** "text" | "audio". An audio cue carries text too, so it still reads on screen for an
     * athlete watching with the sound off -- which on a phone, in a gym, is most of them. */
    kind: text("kind").notNull().default("text"),
    label: text("label").notNull(),
    body: text("body").notNull(),
    /** Under STORAGE_PATH/reviews/, same place a voice-over lives. Null for a text cue. */
    audioUrl: text("audio_url"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => ({
    coachIdx: index("coach_cues_coach_idx").on(table.coachId),
  }),
);

export const createCoachCueSchema = z.object({
  label: z.string().trim().min(1).max(80),
  body: z.string().trim().min(1).max(280),
});
export const updateCoachCueSchema = createCoachCueSchema.partial();
export type CreateCoachCue = z.infer<typeof createCoachCueSchema>;

/** A SAVED REVIEW IS DATA, NOT A RENDERED VIDEO.
 *
 * The clip reference(s) plus a timed event log; playback re-renders it. That is the whole
 * design decision behind this table and the one below, and it is what keeps a review at
 * kilobytes, editable after the fact, and free of a transcode step. Burning a review to a real
 * video file is Phase 5 of docs/video-review-plan.md and exists only for sharing outside the
 * app -- nothing inside Forge ever needs it.
 *
 * RETENTION REACHES REVIEWS, and the two halves are deliberately separated. When the retention
 * cap purges a clip, the review that referenced it loses the footage -- but the row stays,
 * `purgedAt` is stamped, and the coach's notes and drawings survive as a record of what they
 * said. A review is coaching, and coaching outlives the video it was about. (Purging still
 * never touches a set's metrics; that is a separate CLAUDE.md invariant.)
 *
 * `athleteId` is nullable because a coach may compare two reference lifts that belong to
 * nobody on their roster. When it IS set, it is what scopes the athlete's and guardian's read.
 */
export const videoReviews = pgTable(
  "video_reviews",
  {
    id: serial("id").primaryKey(),
    coachId: integer("coach_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** The athlete this review is ABOUT. Null for a review of two reference clips. */
    athleteId: integer("athlete_id").references(() => users.id, { onDelete: "cascade" }),
    /**
     * WHO MADE IT. Equal to coachId for a coach's review; equal to athleteId for an athlete's
     * self-review (Phase 4b).
     *
     * A separate column rather than a role flag, because the two questions a query actually
     * asks are "whose work is this to edit" (authorId) and "which coach is it filed with"
     * (coachId). Collapsing them means a self-review is either invisible to the coach it was
     * sent to, or editable by them -- and both are wrong.
     */
    authorId: integer("author_id").references(() => users.id, { onDelete: "cascade" }),
    /** Set when an athlete sends their own review to their coach. The mirror of
     * sharedWithAthleteAt, and the only thing that puts a self-review on a coach's list. */
    sentToCoachAt: timestamp("sent_to_coach_at"),
    title: text("title").notNull(),
    /** {videoUrl, source, label} -- see shared/video-review.ts's ReviewClip. */
    leftClip: json("left_clip").notNull(),
    /** Null for a single-clip review: every tool works on one clip too. */
    rightClip: json("right_clip"),
    /** The sync marks from the compare tool, in seconds on each clip's own timeline. */
    syncL: real("sync_l").notNull().default(0),
    syncR: real("sync_r").notNull().default(0),
    /** EXTRA MATCHED MOMENTS (2026-12-23): [{ l, r }, ...] in clip seconds, two to six of them,
     *  or null. With them the right clip is stretched between the moments so both clips reach
     *  each one together (client/src/lib/video-sync.ts). syncL/syncR hold the first moment, so
     *  a reader that only knows the one offset still lines up there. */
    syncPoints: json("sync_points").$type<{ l: number; r: number }[] | null>(),
    /** "split" | "overlay" -- see shared/video-review.ts. */
    mode: text("mode").notNull().default("split"),
    /** Opacity, mirror, scale and nudge for overlay mode. */
    overlaySettings: json("overlay_settings"),
    /** Set when the coach shares it; until then the athlete cannot see it at all. */
    sharedWithAthleteAt: timestamp("shared_with_athlete_at"),
    /** The voice-over, when the coach recorded one. Stored under STORAGE_PATH/reviews/ in
     * whatever MediaRecorder produced -- iOS gives audio/mp4, the web gives audio/webm, and
     * <audio> plays each natively on the platform that made it. */
    voiceOverUrl: text("voice_over_url"),
    /** Where the video was when recording started. A coach who scrubs to the third rep and then
     * talks is narrating from there, and the clock model needs that offset. */
    voiceOverStartAt: real("voice_over_start_at"),
    /** Set when the retention sweep takes the clip out from under it. The notes survive. */
    purgedAt: timestamp("purged_at"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => ({
    coachIdx: index("video_reviews_coach_idx").on(table.coachId),
    // Backs the athlete's and guardian's list, which reads only shared rows.
    athleteSharedIdx: index("video_reviews_athlete_shared_idx").on(
      table.athleteId,
      table.sharedWithAthleteAt,
    ),
  }),
);

/** One thing the coach did, at one moment on the review's timeline.
 *
 * Insert-mostly and read in bulk: a review's playback loads every event once and renders from
 * memory, so there is no per-event read path to optimise for.
 *
 * `t` is seconds on the REVIEW's timeline, which is the left clip's timeline -- the right side
 * is derived through syncL/syncR exactly as the live compare tool derives it. Storing one
 * timeline rather than two is what makes a review re-syncable after the fact: change the marks
 * and every event still lands where the coach put it relative to the lift.
 */
export const videoReviewEvents = pgTable(
  "video_review_events",
  {
    id: serial("id").primaryKey(),
    reviewId: integer("review_id")
      .notNull()
      .references(() => videoReviews.id, { onDelete: "cascade" }),
    /** Seconds on the review timeline. real, not integer: frame-step lands on 1/30ths. */
    t: real("t").notNull(),
    /** See REVIEW_EVENT_KINDS in shared/video-review.ts. Text rather than an enum so a new
     * drawing tool is a client change plus a zod value, not a migration on a live table. */
    kind: text("kind").notNull(),
    /** Shape-specific: points for a stroke, from/to for an arrow, the text for a label. */
    payload: json("payload").notNull(),
    /** "left" | "right" | "both" -- which video the drawing belongs over. */
    side: text("side").notNull().default("left"),
    /** How long it stays on screen past `t`, in seconds. Null = until the next scrub or pause
     * boundary, which is the default a coach expects when drawing while talking. */
    holdSeconds: real("hold_seconds"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => ({
    // Every read is "this review's events, in time order".
    reviewTimeIdx: index("video_review_events_review_time_idx").on(table.reviewId, table.t),
  }),
);

/**
 * An athlete asking their coach to look at one clip. Phase 4b of docs/video-review-plan.md.
 *
 * The row exists because "I filmed it and nobody watched it" is the failure this feature is
 * for. A comment can be read and forgotten; a request has a resolvedAt, so a coach can be
 * shown what is still owed and how long it has been waiting.
 *
 * Two rules the queries depend on:
 *  - ONE OPEN REQUEST PER SET. Asking twice is the same ask, and a queue that shows the same
 *    clip three times is one a coach learns to ignore. The partial unique index enforces it
 *    rather than a read-then-insert, which two taps on a slow connection lose.
 *  - The request points at the SET, not at a video url. A clip that is re-uploaded or purged
 *    is still the same set, and the queue entry stays meaningful (or reads as purged) instead
 *    of dangling.
 *
 * reviewId is the answer, filled when the coach shares a review made from this clip. It is
 * nullable and ON DELETE SET NULL: a deleted review leaves the request resolved, because the
 * coach did look -- unresolving it would put a stale ask back in front of them.
 */
export const videoReviewRequests = pgTable(
  "video_review_requests",
  {
    id: serial("id").primaryKey(),
    athleteId: integer("athlete_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** The coach the ask is FOR, resolved at request time. An athlete whose coach changes
     * keeps the ask with the coach they made it to, which is who owes them an answer. */
    coachId: integer("coach_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    setId: integer("set_id")
      .notNull()
      .references(() => workoutSetEntries.id, { onDelete: "cascade" }),
    /** What the athlete wants looked at. Optional: most asks are "is this right?". */
    note: text("note"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    resolvedAt: timestamp("resolved_at"),
    reviewId: integer("review_id").references(() => videoReviews.id, { onDelete: "set null" }),
  },
  (table) => ({
    // The coach's queue: their open asks, oldest first.
    coachOpenIdx: index("video_review_requests_coach_open_idx").on(table.coachId, table.createdAt),
    athleteIdx: index("video_review_requests_athlete_idx").on(table.athleteId),
  }),
);

export const createVideoReviewRequestSchema = z.object({
  setId: z.number().int().positive(),
  note: z.string().trim().max(500).optional(),
});
export type CreateVideoReviewRequest = z.infer<typeof createVideoReviewRequestSchema>;

// In-app notification inbox. Deliberately narrow: only ever created for a
// coach when an athlete comments or attaches a video, never for program
// completions or team-wide events -- see the notification-creation call
// sites in routes.ts for the full (short) list of triggers.
// ---------- Billing (framework only -- see server/billing.ts's own
// comment. Nothing here is wired to real money yet: BILLING_LIVE stays
// unset until a real Stripe account/App Store subscription group exists,
// so every paywall keeps using the exact hardcoded-allowlist behavior it
// uses today until that flag flips. Same "build it all, hold it off"
// pattern as shared/privacy-tiers.ts's GUARDIAN_NOTICE_LIVE.) ----------

export const subscriptionStatusEnum = pgEnum("subscription_status", [
  "trialing",
  "active",
  "past_due",
  "canceled",
  // Free, not a paid add-on (see the comment above getOrCreateSubscription
  // in server/billing.ts for why the original off-season-hibernation-fee
  // idea got dropped) --
  // read-only preservation of a coach's or Free Agent's existing history
  // (dashboards, PR videos, past programs) with new logging paused. Either
  // side can enter/exit this manually; nothing about it involves Stripe.
  "hibernating",
]);

// One row per paying account (a coach or a Free Agent -- never a coached
// athlete, who is never billed directly). accountType/tier/seatCap
// together describe which of the published tiers this is; seatCap is null
// for a Free Agent (no roster) and 15/50/100/250 for a coach, matching the
// roster-scaling tiers on the landing page's pricing section.
export const subscriptions = pgTable(
  "subscriptions",
  {
    id: serial("id").primaryKey(),
    userId: integer("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" })
      .unique(),
    accountType: text("account_type").notNull(), // "free_agent" | "coach"
    tier: text("tier").notNull(), // "base" | "pro"
    seatCap: integer("seat_cap"),
    status: subscriptionStatusEnum("status").notNull().default("trialing"),
    trialEndsAt: timestamp("trial_ends_at"),
    // The trial END DATE the "your trial ends in a few days" email was sent about, so the note
    // goes once per end date (a promo code that moves the date earns one more). See
    // server/trial-ending-job.ts.
    trialEndingNotifiedFor: timestamp("trial_ending_notified_for"),
    // How many months one bill of this subscription covers, 1 to 12 (shared/plan-terms.ts). Null
    // reads as 1: every subscription bought before lengths existed was monthly.
    termMonths: integer("term_months"),
    currentPeriodEnd: timestamp("current_period_end"),
    cancelAtPeriodEnd: boolean("cancel_at_period_end").notNull().default(false),
    // ONE OF THE SUBSCRIPTION HANDLES BELOW IS SET, AND IT NAMES THE RAIL THIS ROW BELONGS TO:
    // stripeSubscriptionId (web checkout), appleOriginalTransactionId (StoreKit 2) or
    // googlePlayPurchaseToken. The row is UNIQUE per user, so every lifecycle event finds it by
    // its own rail's handle and then decides whether the tier ended -- which means two handles
    // on one row let either rail's cancellation take away a tier the other was paying for. That
    // really happened both ways round until 2026-10-14; a tier purchase on either rail now
    // CLEARS the other's handle (see server/billing.ts' checkout.session.completed and
    // storage.applyAppleIapVerification), so this sentence is enforced rather than hoped for,
    // and a row carrying two of them is a legacy account both revocation branches refuse to
    // clear the SKU for. one-rail-owns-the-subscription-row.test.ts holds all of it.
    //
    // stripeCustomerId is NOT one of those handles: it is how the billing portal is opened, it
    // is not a subscription, and it survives a rail change.
    stripeCustomerId: text("stripe_customer_id"),
    stripeSubscriptionId: text("stripe_subscription_id"),
    appleOriginalTransactionId: text("apple_original_transaction_id"),
    // The third channel, 2026-10-01: a Google Play subscription is identified by its purchase
    // token (Play's real-time developer notifications carry the token, never a user), the same
    // lookup-by-external-id shape the Apple column has.
    googlePlayPurchaseToken: text("google_play_purchase_token"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => ({
    // userId's own .unique() above is what actually enforces one
    // subscription per account; this index just needs to exist to back
    // that constraint the same way it will once reconcile-schema.ts's
    // CREATE UNIQUE INDEX runs on the live database.
    userIdx: uniqueIndex("subscriptions_user_idx").on(table.userId),
    stripeSubscriptionIdx: index("subscriptions_stripe_subscription_idx").on(
      table.stripeSubscriptionId,
    ),
  }),
);

// Immutable record of every billing event this account has ever received
// (a webhook firing, a manual admin override) -- separate from
// record_access_audit_logs (that one is about who viewed an athlete's
// data, this one is about money/entitlement state), but the same
// "never delete, always append" posture.
export const billingAuditLog = pgTable(
  "billing_audit_log",
  {
    id: serial("id").primaryKey(),
    userId: integer("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    event: text("event").notNull(), // e.g. "subscription.updated", "invoice.payment_failed"
    detail: json("detail"),
    // Stripe's own event id (e.g. "evt_..."), null for anything that isn't
    // a Stripe webhook delivery. Stripe redelivers events at-least-once, so
    // handleStripeWebhookEvent (server/billing.ts) checks this for an
    // existing row before processing one -- unique, not just indexed, so a
    // race between two near-simultaneous redeliveries of the same event
    // can't both win the "is this new?" check and double-apply it.
    stripeEventId: text("stripe_event_id").unique(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => ({
    userIdx: index("billing_audit_log_user_idx").on(table.userId, table.createdAt),
  }),
);

export type Subscription = typeof subscriptions.$inferSelect;

export const notifications = pgTable(
  "notifications",
  {
    id: serial("id").primaryKey(),
    userId: integer("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    type: text("type").notNull(),
    title: text("title").notNull(),
    body: text("body").notNull(),
    link: text("link"),
    read: boolean("read").notNull().default(false),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => ({
    // Covers both the inbox list (userId, ordered by date) and the unread
    // count/mark-read queries (userId + read=false) -- polled every 60s for
    // every logged-in coach and athlete.
    userReadIdx: index("notifications_user_read_idx").on(table.userId, table.read),
    // The bell lists a user's newest thirty, ordered by created_at; (user_id, read) answers
    // the unread count but leaves that list to sort every notification the user has ever had.
    userCreatedIdx: index("notifications_user_created_idx").on(table.userId, table.createdAt),
  }),
);

// One row per browser/device a user has enabled push notifications on --
// the Web Push standard's subscription object (endpoint + encryption
// keys), opaque to us, handed to web-push verbatim when sending. A user
// can have several (phone, laptop, etc); each is removed independently if
// the push service reports it's gone stale (410/404 on send).
export const pushSubscriptions = pgTable(
  "push_subscriptions",
  {
    id: serial("id").primaryKey(),
    userId: integer("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    endpoint: text("endpoint").notNull(),
    p256dh: text("p256dh").notNull(),
    auth: text("auth").notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => ({
    userIdx: index("push_subscriptions_user_idx").on(table.userId),
  }),
);

// Native-app twin of pushSubscriptions above -- one row per device a user
// has registered for APNs push (the native iOS/Android app, not a browser
// tab). deviceToken is Apple's opaque per-install token, unique per device
// (unlike endpoint above, which is unique per browser subscription but
// doesn't need a DB-level unique constraint since dedup happens in
// storage). Removed the same way: APNs reports a dead token via a
// 400/410 response, same signal web-push gives for a stale endpoint.
export const apnsDeviceTokens = pgTable(
  "apns_device_tokens",
  {
    id: serial("id").primaryKey(),
    userId: integer("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    deviceToken: text("device_token").notNull().unique(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => ({
    userIdx: index("apns_device_tokens_user_idx").on(table.userId),
    // deviceToken's own .unique() above is what actually enforces
    // uniqueness; this index just needs to exist to back that constraint
    // the same way it will once reconcile-schema.ts's CREATE UNIQUE INDEX
    // runs on the live database (same pattern as subscriptions.userId).
    deviceTokenIdx: uniqueIndex("apns_device_tokens_device_token_idx").on(table.deviceToken),
  }),
);

// Single-use, expiring password reset tokens. Only the SHA-256 hash of the
// token is stored -- same reasoning as password hashing -- so a database
// leak alone can't be used to reset anyone's password.
export const passwordResetTokens = pgTable("password_reset_tokens", {
  id: serial("id").primaryKey(),
  userId: integer("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  tokenHash: text("token_hash").notNull(),
  expiresAt: timestamp("expires_at").notNull(),
  usedAt: timestamp("used_at"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

// Exact mirror of passwordResetTokens above -- same single-use, hashed,
// expiring-token shape, just for confirming email ownership at signup
// instead of a password reset. See users.emailVerified's own comment for
// why nothing in the app is actually gated on this yet.
export const emailVerificationTokens = pgTable("email_verification_tokens", {
  id: serial("id").primaryKey(),
  userId: integer("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  tokenHash: text("token_hash").notNull(),
  // The 6-digit code printed in the same email, hashed, for a link a mail filter mangled. Tried at
  // most CONFIRMATION_CODE_MAX_ATTEMPTS times against this row (codeAttempts), then refused until a
  // new email is sent: six digits is a million guesses and only a cap makes it a secret.
  codeHash: text("code_hash"),
  codeAttempts: integer("code_attempts").notNull().default(0),
  expiresAt: timestamp("expires_at").notNull(),
  usedAt: timestamp("used_at"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

// One shared board per coach -- every post is visible to the coach and
// every athlete on that coach's roster, deliberately not a private 1:1
// thread. Scoped by coachId (not a specific `teams` row) so it works the
// same whether or not a coach has bothered to organize athletes into teams.
export const teamPosts = pgTable(
  "team_posts",
  {
    id: serial("id").primaryKey(),
    coachId: integer("coach_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    authorId: integer("author_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    body: text("body").notNull(),
    // Coach-only, opt-in per post (defaults off so it's never left on by
    // accident) -- pushes to every team member's device regardless of their
    // notification preferences, meant for emergencies (practice moved, etc).
    isAnnouncement: boolean("is_announcement").notNull().default(false),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => ({
    coachIdx: index("team_posts_coach_idx").on(table.coachId),
  }),
);

// Athlete-logged body weight/composition over time -- no photos (explicitly
// out of scope, storage cost). One row per check-in; an athlete owns and can
// delete their own entries, and their coach can view (read-only) via roster.
export const bodyMetrics = pgTable(
  "body_metrics",
  {
    id: serial("id").primaryKey(),
    athleteId: integer("athlete_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    date: date("date").notNull(),
    weight: real("weight").notNull(),
    weightUnit: weightUnitEnum("weight_unit").notNull().default("lbs"),
    bodyFatPercent: real("body_fat_percent"),
    notes: text("notes"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => ({
    athleteIdx: index("body_metrics_athlete_idx").on(table.athleteId),
  }),
);

/**
 * DATED STANDING HEIGHTS -- ITS OWN TABLE, AND IT IS NOT `body_metrics`.
 *
 * The Anvil's growth signal (`shared/anvil-growth.ts`) needs two heights at least four months
 * apart. Forge held none: `users.heightIn` is one current integer and the other three `height_in`
 * columns (`provisional_athletes`, `archived_athletes`, `research_subjects`) are the same single
 * value on a person-shaped row. So the input had to be collected before the signal could be read,
 * which is why this table lands with it.
 *
 * **WHY NOT A COLUMN ON `body_metrics`, WHICH IS THE DATED BODY LOG.** Because `weight` there is
 * `notNull`, so a height-only entry would need it nullable -- and `bodyweightAtLiftSql` takes "the
 * most recent `body_metrics` entry on or before the lift's date" as the strength percentile's
 * DENOMINATOR. A height-only row with a null weight becomes that most-recent entry and returns
 * null, which silently removes that athlete's percentile: a correct empty state and a broken gate
 * being the same pixels, in the one place in this app whose numbers are simply true. Keeping the
 * two tables apart keeps that column required.
 *
 * **IT DOES NOT WRITE `users.heightIn`, AND THAT IS THE LOAD-BEARING DECISION.** That column is
 * written by the profile edit and by signup, and it is what the camera's height ruler divides by
 * -- `HEIGHT_RULER_UNCERTAINTY` is the heaviest lever on two of the three lifts under test, and
 * the day `heightIn` first arrived on the admin account it moved eight numbers at once. A
 * weigh-in-shaped surface writing it would be a second writer of a fact that already has one (the
 * billing sweep's whole lesson) AND would move every subsequent capture's scale with nothing on
 * screen to say so. An athlete who has really grown edits their profile, deliberately, which is
 * the one writer. `server/the-dated-height-never-moves-the-camera.test.ts` holds both halves.
 *
 * ONE ROW PER ANSWER, NOT PER CHANGE, which is why this is a table and not a snapshot on the
 * profile edit. A 14-year-old who measures again and is the same height has produced the most
 * reassuring reading this signal can give -- a velocity near zero, "not in a spurt" -- and a
 * change-triggered history throws exactly that away. The unique index makes a second answer on
 * one day a CORRECTION rather than a duplicate.
 *
 * `real` rather than `integer` (which is what `users.heightIn` is) because the growth module
 * reasons about half-inch quantization explicitly: at the nearest half-inch, 1.3 cm of rounding
 * over 120 days is already about 4 cm/yr of apparent velocity, and an integer column would double
 * that floor for no reason.
 */
export const athleteHeights = pgTable(
  "athlete_heights",
  {
    id: serial("id").primaryKey(),
    athleteId: integer("athlete_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** The day the height was measured, which is the only thing a velocity is computed over. */
    date: date("date").notNull(),
    /** Inches, as the athlete types them. Converted to centimetres by the Anvil's own reader. */
    heightIn: real("height_in").notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => ({
    athleteIdx: index("athlete_heights_athlete_idx").on(table.athleteId),
    /** One answer per athlete per day: a second one the same day corrects the first. */
    athleteDateUnique: uniqueIndex("athlete_heights_athlete_date_unique").on(table.athleteId, table.date),
  }),
);

// One row per athlete, coach-set (or self-set for a Free Agent with no
// coach -- see updateNutritionTargetsSchema/the athlete nutrition routes)
// macro and micronutrient targets. Deliberately NOT AI-generated -- the AI
// only ever explains general sports-nutrition science (see
// NUTRITION_EDUCATION_PRINCIPLES in server/storage.ts); an actual
// individualized number here always comes from a human (a coach, ideally
// backed by a real registered dietitian) plugging in a real plan. "Current
// targets" only, same "just a profile field" treatment as the users-table
// testing/combine fields above -- no history, since these change as a real
// plan is adjusted, not as a trend to chart.
export const nutritionTargets = pgTable(
  "nutrition_targets",
  {
    id: serial("id").primaryKey(),
    athleteId: integer("athlete_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    // Macros
    caloriesKcal: integer("calories_kcal"),
    proteinG: real("protein_g"),
    carbsG: real("carbs_g"),
    fatG: real("fat_g"),
    fiberG: real("fiber_g"),
    waterOz: real("water_oz"),
    // Micros most relevant to athletes specifically (bone health, RED-S,
    // sweat/electrolyte losses) rather than a full multivitamin panel.
    calciumMg: real("calcium_mg"),
    ironMg: real("iron_mg"),
    vitaminDMcg: real("vitamin_d_mcg"),
    potassiumMg: real("potassium_mg"),
    magnesiumMg: real("magnesium_mg"),
    sodiumMg: real("sodium_mg"),
    vitaminB12Mcg: real("vitamin_b12_mcg"),
    zincMg: real("zinc_mg"),
    // Free-form context from whoever set this -- e.g. "per team RD's plan,
    // reviewed 3/1" or a Free Agent's own notes to themselves.
    notes: text("notes"),
    updatedByUserId: integer("updated_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => ({
    athleteIdx: uniqueIndex("nutrition_targets_athlete_idx").on(table.athleteId),
  }),
);

export const foodLogSourceEnum = pgEnum("food_log_source", ["barcode", "search", "manual", "photo"]);

// Which meal an entry belongs to. Nullable on the row rather than defaulted, because every entry
// logged before this column existed genuinely has no answer and guessing one from its timestamp
// would invent a fact -- those group under "Not sorted" and can be moved by hand. New entries do
// get a time-of-day suggestion at the point of logging, which is a suggestion the athlete sees
// and can change, not a silent assignment after the fact.
export const foodLogMealEnum = pgEnum("food_log_meal", ["breakfast", "lunch", "dinner", "snack"]);

export const FOOD_LOG_MEALS = ["breakfast", "lunch", "dinner", "snack"] as const;
export type FoodLogMeal = (typeof FOOD_LOG_MEALS)[number];

export const FOOD_LOG_MEAL_LABEL: Record<FoodLogMeal, string> = {
  breakfast: "Breakfast",
  lunch: "Lunch",
  dinner: "Dinner",
  snack: "Snacks",
};

/** The meal to preselect for something being logged right now.
 *
 * A default, not a determination -- see foodLogMealEnum. The boundaries are ordinary eating
 * hours and nothing downstream depends on them being right; the athlete is looking at the picker
 * when it is applied. Anything outside the three meal windows is a snack, which is what eating
 * at 4pm or 11pm usually is.
 */
export function suggestedMealForHour(hour: number): FoodLogMeal {
  if (hour >= 4 && hour < 11) return "breakfast";
  if (hour >= 11 && hour < 15) return "lunch";
  if (hour >= 17 && hour < 21) return "dinner";
  return "snack";
}

// One row per drink logged, not one row per day with a running total. A mis-tapped 32oz has to be
// removable on its own, and a total that is only ever incremented cannot be corrected without
// inventing a "subtract" that would also let it go negative. Same shape as a food entry for the
// same reason: they are both "a thing the athlete consumed at a moment on a date".
//
// Ounces, matching nutritionTargets.waterOz -- which has existed, and been settable by a coach,
// since nutrition targets were built, with nothing anywhere able to log against it. The goal was
// real and permanently unmet.
export const waterLogEntries = pgTable(
  "water_log_entries",
  {
    id: serial("id").primaryKey(),
    athleteId: integer("athlete_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    date: date("date").notNull(),
    amountOz: real("amount_oz").notNull(),
    loggedAt: timestamp("logged_at").notNull().defaultNow(),
  },
  (table) => ({
    athleteDateIdx: index("water_log_entries_athlete_date_idx").on(table.athleteId, table.date),
  }),
);

export type WaterLogEntry = typeof waterLogEntries.$inferSelect;

export const createWaterLogEntrySchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Invalid date"),
  // A 128oz jug in one go is a real thing an athlete does; a four-figure number is a typo or an
  // attempt to break the chart.
  amountOz: z.coerce.number().positive().max(512),
});
export type CreateWaterLogEntryInput = z.infer<typeof createWaterLogEntrySchema>;

/** CORRECTING A POUR, rather than deleting it and tapping again.
 *
 * Scott, 2026-09-23: "if I put in the wrong water amount, there's no way to go back or edit it."
 * Delete-and-re-add was the only route, and it loses the time the drink was actually logged --
 * which is the one thing the entry is FOR beyond its own number. The date is not editable here:
 * moving a pour to another day is a different action from fixing a mistyped amount, and nothing
 * in the UI asks for it.
 */
export const updateWaterLogEntrySchema = z.object({
  amountOz: z.coerce.number().positive().max(512),
});
export type UpdateWaterLogEntryInput = z.infer<typeof updateWaterLogEntrySchema>;

// One row per logged food item, on a given calendar date -- mostly never an
// AI capability (see server/food-lookup.ts): barcode/name lookups just proxy
// a public food database (Open Food Facts, USDA FoodData Central) for
// convenience, same way the plate calculator looks up known plate weights.
// "photo" is the one exception -- a meal photo has no barcode/database entry
// to look up, so estimating its contents requires an actual AI vision call
// (see storage.analyzeMealPhoto) -- but the resulting row is still always
// free for every athlete, coached or Free Agent, same as every other source:
// this is what an athlete logs against the nutritionTargets a coach (or the
// athlete themselves) already set, the same "coach sets the plan, human
// enters the data" split as everywhere else in nutrition tracking.
export const foodLogEntries = pgTable(
  "food_log_entries",
  {
    id: serial("id").primaryKey(),
    athleteId: integer("athlete_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    date: date("date").notNull(),
    description: text("description").notNull(),
    brand: text("brand"),
    servingDescription: text("serving_description"),
    caloriesKcal: integer("calories_kcal"),
    proteinG: real("protein_g"),
    carbsG: real("carbs_g"),
    fatG: real("fat_g"),
    fiberG: real("fiber_g"),
    sodiumMg: real("sodium_mg"),
    // Same "athletes specifically" micro set as nutritionTargets above (not
    // a full multivitamin panel) -- mirrors that table's column naming so
    // a logged entry's micros can be compared directly against the
    // athlete's targets. Populated by whichever logging path found a value:
    // the Open Food Facts/USDA barcode and name-search lookups compute
    // these too (see server/food-lookup.ts's FoodCandidate, carried through
    // food-scanner-dialog.tsx's confirm screen), the AI photo-analysis path
    // estimates them (see analyzeMealPhoto), or they're typed in by hand.
    // Missing means "not provided," never coerced to 0. See
    // food-lookup.ts's own comments for how much confidence to place in a
    // lookup-sourced micro value specifically -- the unit-scale conversion
    // on the Open Food Facts side in particular is still unverified against
    // a live response.
    calciumMg: real("calcium_mg"),
    ironMg: real("iron_mg"),
    vitaminDMcg: real("vitamin_d_mcg"),
    potassiumMg: real("potassium_mg"),
    magnesiumMg: real("magnesium_mg"),
    vitaminB12Mcg: real("vitamin_b12_mcg"),
    zincMg: real("zinc_mg"),
    source: foodLogSourceEnum("source").notNull(),
    // See foodLogMealEnum -- null means this entry predates meal grouping, or the athlete
    // deliberately left it unsorted.
    meal: foodLogMealEnum("meal"),
    barcode: text("barcode"),
    loggedAt: timestamp("logged_at").notNull().defaultNow(),
  },
  (table) => ({
    athleteDateIdx: index("food_log_entries_athlete_date_idx").on(table.athleteId, table.date),
  }),
);

export type FoodLogEntry = typeof foodLogEntries.$inferSelect;

const foodLogMicroFields = {
  calciumMg: z.coerce.number().min(0).max(10000).optional().nullable(),
  ironMg: z.coerce.number().min(0).max(200).optional().nullable(),
  vitaminDMcg: z.coerce.number().min(0).max(2000).optional().nullable(),
  potassiumMg: z.coerce.number().min(0).max(20000).optional().nullable(),
  magnesiumMg: z.coerce.number().min(0).max(5000).optional().nullable(),
  vitaminB12Mcg: z.coerce.number().min(0).max(1000).optional().nullable(),
  zincMg: z.coerce.number().min(0).max(500).optional().nullable(),
};

export const createFoodLogEntrySchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Invalid date"),
  description: z.string().trim().min(1).max(200),
  brand: z.string().trim().max(120).optional().nullable(),
  servingDescription: z.string().trim().max(120).optional().nullable(),
  caloriesKcal: z.coerce.number().min(0).max(10000).optional().nullable(),
  proteinG: z.coerce.number().min(0).max(1000).optional().nullable(),
  carbsG: z.coerce.number().min(0).max(2000).optional().nullable(),
  fatG: z.coerce.number().min(0).max(1000).optional().nullable(),
  fiberG: z.coerce.number().min(0).max(300).optional().nullable(),
  sodiumMg: z.coerce.number().min(0).max(20000).optional().nullable(),
  ...foodLogMicroFields,
  source: z.enum(["barcode", "search", "manual", "photo"]),
  meal: z.enum(FOOD_LOG_MEALS).optional().nullable(),
  barcode: z.string().trim().max(64).optional().nullable(),
});
export type CreateFoodLogEntryInput = z.infer<typeof createFoodLogEntrySchema>;

// Athlete editing an entry after posting it -- everything but date/source/
// barcode (which describe how/when it was logged, not what's in it) is
// editable, and every field is optional since an edit only needs to touch
// what changed.
export const updateFoodLogEntrySchema = z.object({
  description: z.string().trim().min(1).max(200).optional(),
  brand: z.string().trim().max(120).optional().nullable(),
  servingDescription: z.string().trim().max(120).optional().nullable(),
  caloriesKcal: z.coerce.number().min(0).max(10000).optional().nullable(),
  proteinG: z.coerce.number().min(0).max(1000).optional().nullable(),
  carbsG: z.coerce.number().min(0).max(2000).optional().nullable(),
  fatG: z.coerce.number().min(0).max(1000).optional().nullable(),
  fiberG: z.coerce.number().min(0).max(300).optional().nullable(),
  sodiumMg: z.coerce.number().min(0).max(20000).optional().nullable(),
  ...foodLogMicroFields,
  // Moving an entry between meals is an edit like any other -- including moving one INTO a meal
  // from the unsorted group, which is the only way an entry logged before meal grouping existed
  // ever gets one.
  meal: z.enum(FOOD_LOG_MEALS).optional().nullable(),
});
export type UpdateFoodLogEntryInput = z.infer<typeof updateFoodLogEntrySchema>;

// Automatic snapshot of the testing/combine fields (see users table above),
// one row per date whenever a coach actually changes one of those numbers
// via the roster profile edit -- there's no separate "log a testing day"
// form, this just captures the full 7-metric state every time it moves so
// team trends have something to plot. Re-saving unchanged values never
// creates a row; a real change on a date that already has one updates it
// in place rather than duplicating.
export const testingResults = pgTable(
  "testing_results",
  {
    id: serial("id").primaryKey(),
    athleteId: integer("athlete_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    date: date("date").notNull(),
    fortyYardDash: real("forty_yard_dash"),
    verticalJumpIn: real("vertical_jump_in"),
    broadJumpIn: real("broad_jump_in"),
    proAgilitySeconds: real("pro_agility_seconds"),
    threeConeSeconds: real("three_cone_seconds"),
    benchMaxLbs: real("bench_max_lbs"),
    squatMaxLbs: real("squat_max_lbs"),
    deadliftMaxLbs: real("deadlift_max_lbs"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => ({
    athleteIdx: index("testing_results_athlete_idx").on(table.athleteId),
    athleteDateIdx: uniqueIndex("testing_results_athlete_date_idx").on(
      table.athleteId,
      table.date,
    ),
  }),
);

// One row per joint+movement reading, not one row per assessment session --
// unlike testingResults' fixed columns, a goniometer session can cover any
// subset of joints, so a flat append-only log (each reading independently
// dated) fits better than a wide table that would need a column per
// joint/movement combination. "joint" reuses BODY_PAIN_PARTS' left/right key
// convention (shared/wellness.ts) wherever a joint has a laterality split;
// see shared/goniometer.ts for the full joint/movement taxonomy and normal-
// range reference used to classify a reading as restricted/normal/
// hypermobile. No uniqueness constraint on (athleteId, date, joint,
// movement) -- a coach re-measuring the same joint twice in one session to
// confirm a number should be able to save both readings.
export const goniometerReadings = pgTable(
  "goniometer_readings",
  {
    id: serial("id").primaryKey(),
    athleteId: integer("athlete_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    recordedBy: integer("recorded_by")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    date: date("date").notNull(),
    joint: text("joint").notNull(),
    movement: text("movement").notNull(),
    angleDegrees: real("angle_degrees").notNull(),
    notes: text("notes"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => ({
    athleteIdx: index("goniometer_readings_athlete_idx").on(table.athleteId),
    athleteJointIdx: index("goniometer_readings_athlete_joint_idx").on(
      table.athleteId,
      table.joint,
    ),
  }),
);

export const insertGoniometerReadingSchema = z.object({
  athleteId: z.number(),
  date: z.string(),
  joint: z.string(),
  movement: z.string(),
  angleDegrees: z.number(),
  notes: z.string().optional().nullable(),
});

// ---------- Movement Screen ----------
// A coach/PT-administered battery of functional-movement tests (overhead
// squat, Y-balance, etc.) under Forge's own name -- deliberately not built
// as the trademarked, certification-gated FMS(R) system, so tests can be
// added or dropped freely. Purely informational everywhere it's read:
// nothing here gates a program or an assignment, same "flag, don't decide"
// treatment health status already gets.
export const movementScreenScoreTypeEnum = pgEnum("movement_screen_score_type", [
  "grade_0_3",
  "distance_in",
  "time_sec",
  "asymmetry_pct",
]);
export const movementScreenCaptureMethodEnum = pgEnum("movement_screen_capture_method", [
  "manual",
  "photo_import",
  "camera_assisted",
]);
// Which side an individual RESULT belongs to -- bodySideEnum, declared beside lateralityEnum near
// the top of this file since 2026-11-06, when workout_set_entries started carrying it too.

// A named, ordered test list. Forge ships one or more official batteries
// (isForgeOfficial, owned by an admin account -- same explicit-flag pattern
// classes.isForgeOfficial uses, since ownership can't just be inferred from
// author role the way exercises do). A coach never edits an official
// battery directly -- they fork it (forkedFromId) into their own copy via
// the same duplicate-then-edit action program-list already has, and edit
// that instead. Deleting a fork IS "revert to Forge's version" -- there's
// nothing to lose, the original was never touched.
export const movementScreenBatteries = pgTable("movement_screen_batteries", {
  id: serial("id").primaryKey(),
  coachId: integer("coach_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  isForgeOfficial: boolean("is_forge_official").notNull().default(false),
  name: text("name").notNull(),
  description: text("description"),
  forkedFromId: integer("forked_from_id"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export type MovementScreenBattery = typeof movementScreenBatteries.$inferSelect;

// The checklist definition -- drives both the printed score sheet and the
// manual-entry form. testKey is the stable identity a captured result
// snapshots (see movementScreenResults below), so re-ordering or
// re-wording a test here never touches a result already recorded against
// it.
export const movementScreenBatteryTests = pgTable(
  "movement_screen_battery_tests",
  {
    id: serial("id").primaryKey(),
    batteryId: integer("battery_id")
      .notNull()
      .references(() => movementScreenBatteries.id, { onDelete: "cascade" }),
    testKey: text("test_key").notNull(),
    label: text("label").notNull(),
    // Free text, not an enum -- purely a display grouping with no logic
    // keyed off its exact value, so a coach can type whatever label makes
    // sense to them instead of picking from a fixed list.
    category: text("category").notNull(),
    scoreType: movementScreenScoreTypeEnum("score_type").notNull(),
    // The coach's own typed unit label (e.g. "reps", "sec", "0-3") shown on
    // the print sheet and manual-entry form in place of the generic label
    // movementScreenScoreUnit(scoreType) would otherwise produce -- see
    // resolveMovementScreenUnitLabel in shared/movement-screen.ts. Null
    // means "just use the generic one for this scoreType."
    unitLabel: text("unit_label"),
    side: lateralityEnum("side").notNull(),
    instructions: text("instructions"),
    // This test's own side-to-side rule (shared/movement-screen.ts,
    // asymmetryRuleFor): "pct" or "in", with the gap past which both sides
    // are flagged. Null takes the standard rule for the test key, else 10%.
    asymmetryUnit: text("asymmetry_unit"),
    asymmetryThreshold: real("asymmetry_threshold"),
    sortOrder: integer("sort_order").notNull().default(0),
  },
  (table) => ({
    batteryIdx: index("movement_screen_battery_tests_battery_idx").on(table.batteryId, table.sortOrder),
  }),
);

export type MovementScreenBatteryTest = typeof movementScreenBatteryTests.$inferSelect;

// One administered session. batteryId is nullable and purely a "what
// template was this filled out from" pointer -- results below never depend
// on it still existing or being unchanged.
export const movementScreens = pgTable(
  "movement_screens",
  {
    id: serial("id").primaryKey(),
    athleteId: integer("athlete_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    coachId: integer("coach_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    batteryId: integer("battery_id").references(() => movementScreenBatteries.id, { onDelete: "set null" }),
    date: date("date").notNull(),
    captureMethod: movementScreenCaptureMethodEnum("capture_method").notNull().default("manual"),
    notes: text("notes"),
    // Leg length on the day, in inches (typed, or the LiDAR ruler), so
    // Y-Balance reach can be read as a percent of it -- see yBalanceByLegLength.
    legLengthIn: real("leg_length_in"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => ({
    athleteIdx: index("movement_screens_athlete_idx").on(table.athleteId, table.date),
  }),
);

export type MovementScreen = typeof movementScreens.$inferSelect;

// Self-contained per-test result -- testKey/label/category/scoreType are
// snapshotted from the battery test at capture time, not FK'd, so editing a
// battery later can never orphan or reinterpret a past result. side is null
// for a bilateral test's single score, left/right for a unilateral test's
// two. flagged is always computed at insert time (see createMovementScreen
// in storage.ts) -- a grade<=1 threshold for grade_0_3 tests, or an
// asymmetry check between a unilateral test's two sides -- never entered by
// hand, since it's what drives both the corrective-exercise suggestions and
// the AI athlete-context line.
export const movementScreenResults = pgTable(
  "movement_screen_results",
  {
    id: serial("id").primaryKey(),
    screenId: integer("screen_id")
      .notNull()
      .references(() => movementScreens.id, { onDelete: "cascade" }),
    testKey: text("test_key").notNull(),
    label: text("label").notNull(),
    category: text("category").notNull(),
    scoreType: movementScreenScoreTypeEnum("score_type").notNull(),
    unitLabel: text("unit_label"),
    side: bodySideEnum("side"),
    scoreValue: real("score_value").notNull(),
    flagged: boolean("flagged").notNull().default(false),
    // The athlete had pain doing it. A pained graded test is scored 0 and
    // every pained test is flagged, whatever number was entered.
    pain: boolean("pain").notNull().default(false),
    notes: text("notes"),
  },
  (table) => ({
    screenIdx: index("movement_screen_results_screen_idx").on(table.screenId),
  }),
);

export type MovementScreenResult = typeof movementScreenResults.$inferSelect;

const movementScreenCategorySchema = z.string().trim().min(1).max(40);
const movementScreenScoreTypeSchema = z.enum(["grade_0_3", "distance_in", "time_sec", "asymmetry_pct"]);
const movementScreenUnitLabelSchema = z.string().trim().max(20).optional().nullable();

export const movementScreenBatteryTestInputSchema = z.object({
  testKey: z
    .string()
    .trim()
    .min(1)
    .max(60)
    .regex(/^[a-z0-9_]+$/, "lowercase letters, numbers, underscores only"),
  label: z.string().trim().min(1).max(120),
  category: movementScreenCategorySchema,
  scoreType: movementScreenScoreTypeSchema,
  unitLabel: movementScreenUnitLabelSchema,
  side: z.enum(["bilateral", "unilateral"]),
  instructions: z.string().trim().max(500).optional().nullable(),
  asymmetryUnit: z.enum(["pct", "in"]).optional().nullable(),
  asymmetryThreshold: z.number().positive().max(100).optional().nullable(),
});
export type MovementScreenBatteryTestInput = z.infer<typeof movementScreenBatteryTestInputSchema>;

export const updateMovementScreenBatterySchema = z.object({
  name: z.string().trim().min(1).max(120),
  description: z.string().trim().max(500).optional().nullable(),
  tests: z.array(movementScreenBatteryTestInputSchema).min(1).max(30),
});
export type UpdateMovementScreenBatteryInput = z.infer<typeof updateMovementScreenBatterySchema>;

export const movementScreenResultInputSchema = z.object({
  testKey: z.string().trim().min(1).max(60),
  label: z.string().trim().min(1).max(120),
  category: movementScreenCategorySchema,
  scoreType: movementScreenScoreTypeSchema,
  unitLabel: movementScreenUnitLabelSchema,
  side: z.enum(["left", "right"]).optional().nullable(),
  scoreValue: z.number(),
  pain: z.boolean().optional(),
  notes: z.string().trim().max(300).optional().nullable(),
});
export type MovementScreenResultInput = z.infer<typeof movementScreenResultInputSchema>;

export const createMovementScreenSchema = z.object({
  athleteId: z.number().int(),
  batteryId: z.number().int().optional().nullable(),
  date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD"),
  captureMethod: z.enum(["manual", "photo_import", "camera_assisted"]).default("manual"),
  notes: z.string().trim().max(1000).optional().nullable(),
  legLengthIn: z.number().positive().max(60).optional().nullable(),
  results: z.array(movementScreenResultInputSchema).min(1).max(30),
});
export type CreateMovementScreenInput = z.infer<typeof createMovementScreenSchema>;

// One AI-generated deficit within a weakness report -- see weaknessReports
// below. category is free text (not an enum) since the AI names it from
// whatever data actually produced the flag (e.g. "Joint Mobility",
// "Left/Right Asymmetry", "Load Management") rather than being boxed into
// a fixed list that may not fit every situation.
export const weaknessDeficitSchema = z.object({
  title: z.string(),
  category: z.string(),
  evidence: z.string(),
  whyItMatters: z.string(),
  suggestedFocus: z.string(),
});
export type WeaknessDeficit = z.infer<typeof weaknessDeficitSchema>;

// A point-in-time analysis, not a live-updating dashboard -- generated on
// demand (coach-triggered, or a Free Agent analyzing themselves) from
// whatever PT/S&C data exists at that moment, then kept as a dated snapshot
// so a coach can look back and see whether a previously flagged deficit
// actually improved. deficits stays a snapshot even if the underlying
// goniometer/asymmetry/ACWR data it was built from is edited or deleted
// afterward -- re-generating produces a new row, it never mutates this one.
export const weaknessReports = pgTable(
  "weakness_reports",
  {
    id: serial("id").primaryKey(),
    athleteId: integer("athlete_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    generatedBy: integer("generated_by")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    summary: text("summary").notNull(),
    deficits: json("deficits").$type<WeaknessDeficit[]>().notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => ({
    athleteIdx: index("weakness_reports_athlete_idx").on(table.athleteId),
  }),
);

export type WeaknessReport = typeof weaknessReports.$inferSelect;

// "skill" is Skills' own goal type -- targets a best (lowest) sprint-timing
// elapsedSeconds for one skill drill, computed off skillSessionLogs the
// same read-only, never-stored-achieved way "exercise"/"testing" are
// computed off workoutSetEntries/users. skillExerciseId below is the only
// Skills-table reference this row ever gets; goals stays otherwise a
// wholly strength-side table.
export const goalTypeEnum = pgEnum("goal_type", ["exercise", "testing", "skill"]);

// A target the athlete (or their coach) is working toward -- the live
// "achieved" flag a caller sees is still computed fresh every fetch (never
// stored), comparing targetValue against the athlete's current best, so it
// can never drift out of sync with the data it's about. achievedAt is a
// different thing: a one-way stamp of the first moment that live check ever
// came back true, written once and kept even if the athlete's number later
// regresses -- the permanent "you hit this" record. archivedAt turns the
// old hard-delete into a soft one: removing a goal from the active list
// (getGoalsForAthlete's default view) just sets this instead of dropping
// the row, so History (includeArchived) can still show what was set, when,
// and whether it was ever hit.
export const goals = pgTable(
  "goals",
  {
    id: serial("id").primaryKey(),
    athleteId: integer("athlete_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    createdBy: integer("created_by")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    type: goalTypeEnum("type").notNull(),
    exerciseId: integer("exercise_id").references(() => exercises.id, { onDelete: "cascade" }),
    testingMetric: text("testing_metric"),
    // Only set for type "skill" -- the drill this goal tracks a best sprint
    // time for. Deliberately a separate column from exerciseId rather than
    // reusing it, even though both are just "which thing this goal is
    // about": exerciseId's FK points at the strength exercises table, and a
    // skill goal must never accidentally resolve against it.
    skillExerciseId: integer("skill_exercise_id").references(() => skillExercises.id, { onDelete: "cascade" }),
    targetValue: real("target_value").notNull(),
    targetUnit: text("target_unit").notNull(),
    targetDate: date("target_date"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    achievedAt: timestamp("achieved_at"),
    archivedAt: timestamp("archived_at"),
  },
  (table) => ({
    athleteIdx: index("goals_athlete_idx").on(table.athleteId),
  }),
);

// A once-per-day self-report -- NOT a blocking gate, despite the name
// WellnessGate: the component of that name shows this inline above the
// day's workout and stays fully usable either way (see its own comment).
// An athlete can train on a given calendar date with no row for it at all.
// One real thing does depend on this running first, though: a CARA
// training-time session (see caraSessions) starts on the day's first
// submission here if the athlete's coach has a weekly cap set -- but
// ensureCaraTrainingSessionOpen in storage.ts is the real backstop for
// that now, called again from the workout-log route, so CARA tracking no
// longer silently depends on this ever having run. Re-submitting the same
// date updates that day's answers in place rather than creating a second
// row.
/** A program's own demonstration video on a Forge exercise (Scott, 2026-11-19, item 10). It
 *  shows in place of Forge's video for that program's athletes only, and the exercise itself is
 *  untouched, so lifts logged on it still count toward the strength percentile. One per program
 *  per exercise, keyed to the primary coach. `videoUrl` is a pasted link or an upload in the gated
 *  program-demo-videos folder. */
export const programExerciseVideos = pgTable(
  "program_exercise_videos",
  {
    id: serial("id").primaryKey(),
    coachId: integer("coach_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    exerciseId: integer("exercise_id")
      .notNull()
      .references(() => exercises.id, { onDelete: "cascade" }),
    videoUrl: text("video_url").notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => ({
    coachExerciseIdx: uniqueIndex("program_exercise_videos_coach_exercise_idx").on(table.coachId, table.exerciseId),
  }),
);

/** Answers to a program's own check-in questions (brandExtras.checkinQuestions, 2026-11-19).
 *  The question's text is kept with the answer, because the coach can reword or remove a
 *  question and an answer must still say what it answered. Never part of the readiness score. */
export const programCheckinAnswers = pgTable(
  "program_checkin_answers",
  {
    id: serial("id").primaryKey(),
    athleteId: integer("athlete_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    date: date("date").notNull(),
    questionId: text("question_id").notNull(),
    questionText: text("question_text").notNull(),
    value: text("value").notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => ({
    athleteDateQuestionIdx: uniqueIndex("program_checkin_answers_athlete_date_question_idx").on(
      table.athleteId,
      table.date,
      table.questionId,
    ),
  }),
);
export type ProgramCheckinAnswer = typeof programCheckinAnswers.$inferSelect;

export const wellnessCheckins = pgTable(
  "wellness_checkins",
  {
    id: serial("id").primaryKey(),
    athleteId: integer("athlete_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    date: date("date").notNull(),
    sleepHours: real("sleep_hours").notNull(),
    soreness: integer("soreness").notNull(),
    stress: integer("stress").notNull(),
    hydration: integer("hydration").notNull().default(3),
    mentalFocus: integer("mental_focus").notNull().default(3),
    // Optional, wearable-sourced (Apple Health today, see native-health.ts --
    // opt-in per device, off by default). Null for every manually-typed
    // check-in and for any athlete who hasn't turned sync on. Deliberately
    // not folded into computeReadiness's 0-100 score -- that formula is
    // tuned against the five self-reported inputs it's always had; showing
    // these alongside it is the safer first step than changing what the
    // score already means.
    restingHeartRate: real("resting_heart_rate"),
    hrv: real("hrv"),
    // Same wearable-sourced, opt-in, null-unless-synced story as
    // restingHeartRate/hrv above -- see native-health.ts. vo2Max and
    // respiratoryRate come from Apple Health directly; bodyMass is
    // Health's own "weight" data type, named to match how it's shown on
    // the nutrition profile (a nutritionist thinks "body mass," not
    // "weight sample"). Stored in pounds -- native-health.ts converts
    // HealthKit's kilogram reading before it ever reaches this column, to
    // match the app's imperial-by-default convention everywhere else.
    vo2Max: real("vo2_max"),
    respiratoryRate: real("respiratory_rate"),
    bodyMass: real("body_mass"),
    // How many bpm the heart rate drops in the minute after a workout ends
    // -- unlike the fields above, HealthKit has no direct data type for
    // this, so it's derived client-side from raw heart-rate samples around
    // the day's longest qualifying workout (see native-health.ts's
    // fetchTodaysHeartRateRecovery). Same opt-in, null-unless-synced story;
    // additionally null on any day with no workout logged to Health.
    heartRateRecovery: real("heart_rate_recovery"),
    // Which body parts the athlete flagged as hurting today -- only ever
    // shown/edited in the expanded check-in form, never the collapsed
    // one-line summary. Empty array is the common case (nothing hurts).
    bodyPainMap: json("body_pain_map").$type<string[]>().notNull().default([]),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => ({
    athleteIdx: index("wellness_checkins_athlete_idx").on(table.athleteId),
    athleteDateIdx: uniqueIndex("wellness_checkins_athlete_date_idx").on(
      table.athleteId,
      table.date,
    ),
  }),
);

export type WellnessCheckin = typeof wellnessCheckins.$inferSelect;

export const submitWellnessCheckinSchema = z.object({
  // Which training day this reading is FOR, not when it was typed. The
  // athlete's day page is routed per (assignment, day, date) and its
  // readiness banner already resolves per that date -- this is the
  // check-in card catching up, so a reading taken on the page for a given
  // day is stored against that day rather than against whatever the
  // server's clock says. Optional so an older client that sends nothing
  // keeps the previous "server's today" behavior exactly. The route bounds
  // it to within a day of the server's own date (see its own comment): a
  // client's local calendar date can legitimately sit either side of UTC's,
  // but nothing beyond that is a real check-in, it's a backfill.
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Invalid date").optional(),
  sleepHours: z.number().min(0).max(24),
  soreness: z.number().int().min(1).max(5),
  stress: z.number().int().min(1).max(5),
  hydration: z.number().int().min(1).max(5).default(3),
  mentalFocus: z.number().int().min(1).max(5).default(3),
  bodyPainMap: z.array(z.string()).max(BODY_PAIN_PARTS.length).default([]),
  restingHeartRate: z.number().min(20).max(220).nullish(),
  hrv: z.number().min(0).max(300).nullish(),
  vo2Max: z.number().min(10).max(90).nullish(),
  respiratoryRate: z.number().min(4).max(60).nullish(),
  bodyMass: z.number().min(20).max(400).nullish(),
  heartRateRecovery: z.number().min(0).max(100).nullish(),
});

// Self-reported by the athlete (or logged by a coach for a roster athlete),
// one row per injury -- when it happened and which body part, so the AI
// program builder can add correctives around it or stay cautious near it
// (see getAthleteAiContext) without the athlete having to re-explain it in
// every chat. `resolved` lets an old, healed injury stay on file as useful
// history while the AI weighs it less heavily than something still active
// -- see the "months ago" framing built in storage.ts. `bodyPart` reuses
// the same BODY_PAIN_PARTS vocabulary as the daily wellness check-in's pain
// map for a consistent taxonomy across the app, but stays free text (not a
// DB enum) the same way exercise taxonomy fields do, so a coach can always
// describe something the fixed list doesn't cover.
export const injuryHistory = pgTable(
  "injury_history",
  {
    id: serial("id").primaryKey(),
    athleteId: integer("athlete_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    bodyPart: text("body_part").notNull(),
    // The canonical region from shared/injury-taxonomy, resolved when the
    // row is written. bodyPart stays exactly as the person typed it -- it is
    // what the athlete and their coach read back, and normalising it in
    // place would quietly rewrite someone's own words.
    //
    // Cohort queries normalise on read as well, because rows written before
    // this column existed have it null, and because a normaliser that
    // improves later should improve old rows too. This column is what makes
    // the common query cheap and, more usefully, what lets a coach SEE the
    // region that was inferred and correct it when the guess is wrong.
    bodyRegion: text("body_region"),
    occurredOn: date("occurred_on").notNull(),
    description: text("description"),
    resolved: boolean("resolved").notNull().default(false),
    // Null while active, set the same moment `resolved` flips true (see
    // setInjuryResolved in storage.ts) -- `resolved` alone can't answer how
    // LONG an injury lasted, only whether it currently is or isn't over,
    // which is what made it impossible to line an injury's actual duration
    // up against the athlete's training log for that window.
    resolvedOn: date("resolved_on"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => ({
    athleteIdx: index("injury_history_athlete_idx").on(table.athleteId, table.occurredOn),
  }),
);

export type InjuryHistoryEntry = typeof injuryHistory.$inferSelect;

export const submitInjurySchema = z.object({
  bodyPart: z.string().trim().min(1).max(60),
  occurredOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD"),
  description: z.string().trim().max(500).optional().nullable(),
});
export type SubmitInjuryInput = z.infer<typeof submitInjurySchema>;

// A standalone row transcribed from a photographed velocity-based-training
// printout (Perch, OVR, or similar bar-speed device output) -- deliberately
// NOT wired into programExercises/workoutSetEntries the way a camera-tracked
// set is. A printout has no assignment/programExercise to attach to (it was
// captured outside the app entirely), and unlike a live tracked set, nobody
// here can catch a bad transcription before it lands -- so this stays its
// own reviewable log rather than silently feeding the same trend charts a
// verified tracked set would. exerciseName is free text, not an exerciseId,
// for the same reason: a coach reviewing the transcription is trusted to
// fix a misread name, but auto-matching it into the real exercise bank
// would let an OCR error quietly create garbage exercises.
// THE PHOTO A PRINTOUT IMPORT WAS READ FROM (2026-12-05, Scott: "keep the original photo and where
// it came from ... so the numbers can be checked professionally later"). One row per import: the
// pictures as files under the gated testing-data-photos directory, the device as the screen named
// it (or the coach typed it), and who uploaded it. A picture can hold several athletes' rows, so it
// belongs to the import and not to an athlete; server/testing-data-photos.ts removes a photo and its
// files once no row points at it any more (an athlete's account deleted takes their rows with it).
export const testingDataPhotos = pgTable("testing_data_photos", {
  id: serial("id").primaryKey(),
  uploadedByUserId: integer("uploaded_by_user_id").references(() => users.id, { onDelete: "set null" }),
  deviceName: text("device_name"),
  photoPaths: json("photo_paths").$type<string[]>().notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});
export type TestingDataPhoto = typeof testingDataPhotos.$inferSelect;

/** What the photo reader returned for one row, before the coach changed anything. Kept beside
 *  the saved numbers so a value typed by hand can always be told from one read off the picture. */
export type PhotoReadValues = {
  date?: string | null;
  exerciseName?: string | null;
  setNumber?: number | null;
  loadLbs?: number | null;
  velocityMps?: number | null;
  powerWatts?: number | null;
};

export const importedTestingData = pgTable(
  "imported_testing_data",
  {
    id: serial("id").primaryKey(),
    athleteId: integer("athlete_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    importedByUserId: integer("imported_by_user_id").references(() => users.id, { onDelete: "set null" }),
    date: date("date").notNull(),
    exerciseName: text("exercise_name").notNull(),
    setNumber: integer("set_number"),
    loadLbs: real("load_lbs"),
    velocityMps: real("velocity_mps"),
    powerWatts: real("power_watts"),
    source: text("source").notNull().default("photo import"),
    notes: text("notes"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    // Provenance (2026-12-05). Null on a row saved before photos were kept.
    photoId: integer("photo_id").references(() => testingDataPhotos.id, { onDelete: "set null" }),
    // What the photo reader returned for this row, before the coach changed it; null for a row
    // the coach added by hand or one saved before this was kept.
    photoRead: json("photo_read").$type<PhotoReadValues>(),
    // The last change made after saving, and by whom.
    editedAt: timestamp("edited_at"),
    editedByUserId: integer("edited_by_user_id").references(() => users.id, { onDelete: "set null" }),
  },
  (table) => ({
    athleteIdx: index("imported_testing_data_athlete_idx").on(table.athleteId, table.date),
  }),
);
export type ImportedTestingDataRow = typeof importedTestingData.$inferSelect;

/**
 * LIFT HISTORY AN ATHLETE BROUGHT FROM ANOTHER APP (2026-12-07). Scott: "pr uploads will be
 * incorporated too, but make sure they are labeled, it's more for history."
 *
 * Its own table ON PURPOSE, never rows in workout_set_entries: everything that reads logged sets
 * (the strength percentile, cohort norms, leaderboards, trophies, PR celebrations, the coach's
 * "this week's PRs", the camera's memory, the Anvil) reads that table and so leaves these out by
 * construction. Only the readers named in shared/lift-history-import.ts show them, each labelled
 * with the app they came from. Weight and reps only: another app holds no camera data.
 */
export const importedLiftRecords = pgTable(
  "imported_lift_records",
  {
    id: serial("id").primaryKey(),
    athleteId: integer("athlete_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** One upload's rows share this, so a whole import can be removed at once. */
    importId: text("import_id").notNull(),
    /** The app the athlete named (or "Another app"): shown on every row. */
    sourceApp: text("source_app").notNull(),
    /** "file" (an export) or "screenshot". */
    sourceKind: text("source_kind").notNull(),
    exerciseId: integer("exercise_id").references(() => exercises.id, { onDelete: "set null" }),
    exerciseNameAsWritten: text("exercise_name_as_written").notNull(),
    date: date("date").notNull(),
    weight: real("weight").notNull(),
    weightUnit: text("weight_unit").notNull(),
    weightLbs: real("weight_lbs").notNull(),
    reps: integer("reps").notNull(),
    sets: integer("sets").notNull().default(1),
    /** The other app called this a personal record. */
    markedPr: boolean("marked_pr").notNull().default(false),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    // A COACH BRINGS IN OLD HISTORY (2026-12-31). Null on every row an athlete brought themselves.
    /** Who uploaded it when that was not the athlete: the coach. Decides who may remove the import. */
    importedByUserId: integer("imported_by_user_id").references(() => users.id, { onDelete: "set null" }),
    /** The old program the sets came from, as the coach named it ("Fall 2024 Off-Season"). */
    programName: text("program_name"),
    /** The workout the set belonged to, as the sheet wrote it ("Week 3 Day 2", "Monday Lower"). */
    workoutLabel: text("workout_label"),
    /** The set's place in its workout, so a day reads back in the order it was written. */
    position: integer("position"),
  },
  (table) => ({
    athleteIdx: index("imported_lift_records_athlete_idx").on(table.athleteId, table.date),
    // The same set uploaded twice is stored once.
    sameSetUnique: uniqueIndex("imported_lift_records_same_set").on(
      table.athleteId,
      table.date,
      table.exerciseNameAsWritten,
      table.weightLbs,
      table.reps,
      table.sets,
    ),
  }),
);
export type ImportedLiftRecord = typeof importedLiftRecords.$inferSelect;

// THE SHEETS A COACH'S HISTORY IMPORT WAS READ FROM (2026-12-31, Scott: keep the scan so a number
// can be checked against it later). One row per file, tied to the upload by its import id, which
// many athletes' rows share: a team sheet names every athlete on it, so a file is shown only to
// the staff that uploaded it, never to an athlete. Files live in the gated history-import-files
// directory; server/history-import-files.ts removes a file once no imported row carries its
// import id any more (the import removed, or the last athlete on it deleted).
export const liftHistoryImportFiles = pgTable(
  "lift_history_import_files",
  {
    id: serial("id").primaryKey(),
    importId: text("import_id").notNull(),
    uploadedByUserId: integer("uploaded_by_user_id").references(() => users.id, { onDelete: "set null" }),
    path: text("path").notNull(),
    originalName: text("original_name"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => ({
    importIdx: index("lift_history_import_files_import_idx").on(table.importId),
  }),
);
export type LiftHistoryImportFile = typeof liftHistoryImportFiles.$inferSelect;

// A roster slot created from a photographed intake sheet before the athlete
// it describes has ever signed themselves up -- there's no existing path
// for a coach to create a live, login-capable account on someone else's
// behalf (self-signup + a coachCode is the only way an athlete account gets
// created today), so a mass tryout/intake day needs somewhere to hold
// "we have this person's info, they haven't claimed it yet" state. A coach
// hands the athlete their claimCode; POST /api/claim/:code/signup turns
// this into a real users row (see claimProvisionalAthlete in storage.ts)
// and the provisional row is deleted, not archived -- once claimed, the
// real user row is the only copy of this person's data that should exist.
export const provisionalAthletes = pgTable(
  "provisional_athletes",
  {
    id: serial("id").primaryKey(),
    coachId: integer("coach_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    claimCode: text("claim_code").notNull(),
    name: text("name").notNull(),
    // Optional -- a coach filling in an intake sheet may not have this on
    // hand yet. The claiming athlete (or their parent/guardian) supplies a
    // real one in claimProvisionalAthleteSchema if it's still missing here,
    // since a real DOB is required to derive a privacy tier before the
    // account is created.
    dateOfBirth: date("date_of_birth"),
    heightIn: integer("height_in"),
    bodyWeightLbs: real("body_weight_lbs"),
    age: integer("age"),
    gender: genderEnum("gender"),
    sport: text("sport"),
    position: text("position"),
    // When the coach made the under-13 attestation for this slot (see
    // shared/coach-attestation.ts). Null for every slot that did not need one, which is
    // most of them -- this is not "did the coach agree to the terms", it is the one
    // assertion a Tier 1 account rests on, and it has to be answerable per slot rather
    // than inferred from the coach having used the feature at all.
    coppaAttestedAt: timestamp("coppa_attested_at"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => ({
    claimCodeIdx: uniqueIndex("provisional_athletes_claim_code_idx").on(table.claimCode),
    coachIdx: index("provisional_athletes_coach_idx").on(table.coachId),
  }),
);
export type ProvisionalAthlete = typeof provisionalAthletes.$inferSelect;

export const claimProvisionalAthleteSchema = z.object({
  email: z.string().trim().email(),
  password: passwordField,
  // Only required here if the coach's intake sheet didn't already capture
  // one (see provisionalAthletes.dateOfBirth) -- whichever of the two is
  // present is what the claim route uses to derive a privacy tier.
  dateOfBirth: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD")
    .refine((v) => new Date(v) <= new Date(), "Date of birth can't be in the future")
    .optional(),
  // Same "required only if actually a minor" reasoning as signupSchema's own
  // guardianEmail field -- enforced in storage.claimProvisionalAthlete once
  // the tier is known, not here.
  guardianEmail: z.string().trim().email().optional(),
  // Same "only required if the coach's intake didn't already capture one"
  // pattern as dateOfBirth above -- see provisionalAthletes.sport/position.
  // Whichever of the two is present is what becomes users.sport/position
  // AND users.signupSport (see that column's own comment) once claimed.
  sport: z.string().trim().min(1).max(60).transform((v) => canonicalSport(v) ?? v).optional(),
  position: z.string().trim().min(1).max(60).optional(),
  // Same "only required if the coach's intake didn't already capture one" pattern as sport/
  // position above -- see provisionalAthletes.heightIn/bodyWeightLbs.
  heightIn: z.number().int().min(1).max(120).optional(),
  bodyWeightLbs: z.number().min(1).max(1500).optional(),
  agreedToTerms: z.literal(true, {
    message: "You must agree to the terms to create an account",
  }),
  // Optional in the shape only: the route requires it (requireTermsInitials in server/auth.ts),
  // with one temporary allowance for the App Store build that predates the field.
  termsInitials: termsInitialsField.optional(),
});
export type ClaimProvisionalAthleteInput = z.infer<typeof claimProvisionalAthleteSchema>;

export const caraActivityTypeEnum = pgEnum("cara_activity_type", [
  "training", // auto-started the moment the day's readiness check-in is submitted
  "meeting",
  "film_review",
  "travel",
  "other",
]);

export const caraEndReasonEnum = pgEnum("cara_end_reason", [
  "completed", // workout marked complete -- the clean case
  "idle_timeout", // server-side sweep closed a stale session automatically
  "manual_stop", // athlete confirmed "not still training," or a coach closed a logged activity
]);

// NCAA-style countable-athletically-related-activity (CARA) time tracking.
// A row is open the instant it's created (endedAt/endReason null) -- closing
// it is always a separate, server-driven event (workout completion, an idle
// sweep, or an explicit stop), never something the client unilaterally
// decides. That's deliberate: the whole point is a record that survives an
// audit even if an athlete's phone dies mid-set or they just forget to tap
// "done," so the source of truth can never be "whatever the browser tab
// happened to be doing."
export const caraSessions = pgTable(
  "cara_sessions",
  {
    id: serial("id").primaryKey(),
    athleteId: integer("athlete_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    activityType: caraActivityTypeEnum("activity_type").notNull(),
    startedAt: timestamp("started_at").notNull().defaultNow(),
    // Bumped on every set logged while a "training" session is open. The
    // idle-timeout sweep compares against this, not the wall clock, so a
    // forgotten session closes at the athlete's last real activity instead
    // of whenever a coach happens to notice it's still open -- an audit
    // never sees inflated idle time tacked onto a real workout.
    lastActivityAt: timestamp("last_activity_at").notNull().defaultNow(),
    endedAt: timestamp("ended_at"),
    endReason: caraEndReasonEnum("end_reason"),
    // Set only for non-training activities a coach logs by hand -- a team
    // meeting or film session has no "reps" to detect idleness from, so
    // those get manual start/end times instead of the auto-tracked flow.
    loggedByCoachId: integer("logged_by_coach_id").references(() => users.id, { onDelete: "set null" }),
    note: text("note"),
  },
  (table) => ({
    athleteIdx: index("cara_sessions_athlete_idx").on(table.athleteId),
    // Every lookup here is either "does this athlete have an open session"
    // or "sweep stale open sessions," both filtering on endedAt IS NULL --
    // this keeps both cheap regardless of how much closed history piles up.
    openIdx: index("cara_sessions_open_idx").on(table.athleteId, table.endedAt),
  }),
);

export type CaraSession = typeof caraSessions.$inferSelect;

export const logCaraActivitySchema = z.object({
  athleteId: z.number(),
  activityType: z.enum(["meeting", "film_review", "travel", "other"]),
  startedAt: z.string(),
  endedAt: z.string(),
  note: z.string().max(500).optional(),
});

export const setCaraCapSchema = z.object({
  capMinutes: z.number().int().min(1).max(10080).nullable(),
});

// "speed" is Skills' own category -- counts sprint-timing captures
// (skillSessionLogs rows with trackingLevel "sprint"), entirely separate
// from every other category's strength-table-only counts. It's still
// awarded through the exact same checkAndAwardTrophies pass as the rest;
// the only Skills-specific part is which count feeds it.
export const trophyCategoryEnum = pgEnum("trophy_category", [
  "workout_count",
  "streak",
  "pr_count",
  "speed",
  "nutrition_streak",
]);

export const trophyTierEnum = pgEnum("trophy_tier", ["bronze", "silver", "gold"]);

// Persisted, Pokemon-Go-style stacking achievements: once a threshold is
// crossed the row is written permanently and never removed, even if the
// underlying stat later drops back down (a broken streak doesn't take its
// streak trophies away). This is deliberately the single system covering
// workout-count milestones, streak milestones, and PR-count milestones --
// keeps three overlapping gamification ideas from turning into three
// half-built ones. One row per (athleteId, key); `key` is a stable id like
// "workout_count_100" defined in shared/achievements.ts, not the display
// label, so re-labeling a trophy later doesn't orphan already-awarded rows.
export const athleteTrophies = pgTable(
  "athlete_trophies",
  {
    id: serial("id").primaryKey(),
    athleteId: integer("athlete_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    key: text("key").notNull(),
    category: trophyCategoryEnum("category").notNull(),
    tier: trophyTierEnum("tier").notNull(),
    label: text("label").notNull(),
    threshold: integer("threshold").notNull(),
    unlockedAt: timestamp("unlocked_at").notNull().defaultNow(),
  },
  (table) => ({
    athleteIdx: index("athlete_trophies_athlete_idx").on(table.athleteId),
    athleteKeyIdx: uniqueIndex("athlete_trophies_athlete_key_idx").on(
      table.athleteId,
      table.key,
    ),
  }),
);

export type AthleteTrophy = typeof athleteTrophies.$inferSelect;

// Dedup record for the ACWR red-zone coach alert -- ACWR itself is never
// persisted (computed fresh from workoutLogs on every read, see
// shared/load.ts), so without this a coach would get re-notified on every
// single set an athlete logs while their ratio stays in the red zone,
// not just the day it first crosses into one. One row per athlete per
// calendar date the alert actually fired; the unique index is what makes
// "insert, and only notify if the insert wasn't a no-op conflict" safe to
// call on every workout-log save.
export const acwrRiskAlerts = pgTable(
  "acwr_risk_alerts",
  {
    id: serial("id").primaryKey(),
    athleteId: integer("athlete_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    date: date("date").notNull(),
    ratio: real("ratio").notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => ({
    athleteDateIdx: uniqueIndex("acwr_risk_alerts_athlete_date_idx").on(
      table.athleteId,
      table.date,
    ),
  }),
);

// Per-athlete override of the population-normal reference angle a
// goniometer reading is classified against (see classifyGoniometerReading
// in shared/goniometer.ts) -- e.g. a pitcher's throwing shoulder external
// rotation sits well above the population norm as a matter of course, and
// flagging it "hypermobile" on every reading is noise once a coach has
// confirmed that's just how this athlete measures. One row per athlete per
// joint+movement; setting a baseline again overwrites rather than
// appending, since there's only ever one active override at a time.
export const goniometerBaselines = pgTable(
  "goniometer_baselines",
  {
    id: serial("id").primaryKey(),
    athleteId: integer("athlete_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    joint: text("joint").notNull(),
    movement: text("movement").notNull(),
    normalDegrees: real("normal_degrees").notNull(),
    setByCoachId: integer("set_by_coach_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => ({
    athleteJointMovementIdx: uniqueIndex("goniometer_baselines_athlete_joint_movement_idx").on(
      table.athleteId,
      table.joint,
      table.movement,
    ),
  }),
);

// AI-generated, one per athlete per date, cached permanently once written
// (same lazy-materialize-then-cache pattern as testingResults above) rather
// than regenerated on every view -- a day's wellness check-in and RPE
// history up to that point don't change after the fact, so there's nothing
// to gain from re-asking. Never blocks the workout day fetch: this is
// requested by its own lazy endpoint, not bundled into getWorkoutDayDetail.
export const readinessBriefings = pgTable(
  "readiness_briefings",
  {
    id: serial("id").primaryKey(),
    athleteId: integer("athlete_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    date: date("date").notNull(),
    briefing: text("briefing").notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => ({
    athleteDateIdx: uniqueIndex("readiness_briefings_athlete_date_idx").on(
      table.athleteId,
      table.date,
    ),
  }),
);

export type ReadinessBriefing = typeof readinessBriefings.$inferSelect;

// One per athlete per ISO week (Monday date), cached for the rest of that
// week once generated -- same lazy-materialize pattern as
// readinessBriefings, just weekly instead of daily.
export const athleteDigests = pgTable(
  "athlete_digests",
  {
    id: serial("id").primaryKey(),
    athleteId: integer("athlete_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    weekStart: date("week_start").notNull(),
    digest: text("digest").notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => ({
    athleteWeekIdx: uniqueIndex("athlete_digests_athlete_week_idx").on(
      table.athleteId,
      table.weekStart,
    ),
  }),
);

export type AthleteDigest = typeof athleteDigests.$inferSelect;

// One per coach per ISO week -- roster-wide insight rollup, same pattern.
export const coachDigests = pgTable(
  "coach_digests",
  {
    id: serial("id").primaryKey(),
    coachId: integer("coach_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    weekStart: date("week_start").notNull(),
    digest: text("digest").notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => ({
    coachWeekIdx: uniqueIndex("coach_digests_coach_week_idx").on(table.coachId, table.weekStart),
  }),
);

export type CoachDigest = typeof coachDigests.$inferSelect;

export const chatRoleEnum = pgEnum("chat_role", ["athlete", "assistant"]);

// Every message either side of the AI chat ever sends, kept permanently --
// this is never a private channel: the athlete's coach can always read the
// full transcript (see /api/coach/roster/:athleteId/chat), the same way a
// coach can see workout comments. Never edited or deleted from either side.
export const athleteChatMessages = pgTable(
  "athlete_chat_messages",
  {
    id: serial("id").primaryKey(),
    athleteId: integer("athlete_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    role: chatRoleEnum("role").notNull(),
    content: text("content").notNull(),
    // Set on an assistant message that answered "build me a workout" with the Workout Picker
    // (2026-12-31): the picker's choices as an address query, so the chat can draw the session
    // and open the picker on it. Null on every other message.
    pickerQuery: text("picker_query"),
    // Buttons under an assistant message (2027-01-01): a page to open, or one change the person
    // makes by tapping it. The shape is ChatAction in shared/coach-chat-actions.ts. Null when none.
    actions: json("actions"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => ({
    athleteIdx: index("athlete_chat_messages_athlete_idx").on(
      table.athleteId,
      table.createdAt,
    ),
  }),
);

export type AthleteChatMessage = typeof athleteChatMessages.$inferSelect;

// One row per message in a Free Agent's sport-specialist coach chat (Golf
// Swing / Hitting / Pitching, see shared/free-agent-tiers.ts's
// FreeAgentAddOnId) -- same flat, permanent, coach-readable shape as
// athleteChatMessages above, just with an addOn discriminant so all three
// coaches share one table instead of three near-identical ones. addOn is a
// FreeAgentAddOnId string, not a DB enum: free-agent-tiers.ts is already the
// single source of truth for that set, and a DB enum here would just be a
// second place to keep in sync with it every time an add-on is added.
export const sportCoachMessages = pgTable(
  "sport_coach_messages",
  {
    id: serial("id").primaryKey(),
    athleteId: integer("athlete_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    addOn: text("add_on").notNull(),
    role: chatRoleEnum("role").notNull(),
    content: text("content").notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => ({
    athleteAddOnIdx: index("sport_coach_messages_athlete_addon_idx").on(
      table.athleteId,
      table.addOn,
      table.createdAt,
    ),
  }),
);

export type SportCoachMessage = typeof sportCoachMessages.$inferSelect;

export const sendChatMessageSchema = z.object({
  content: z.string().trim().min(1).max(2000),
  // The sender's own calendar date, so "today" in the chat is their day and not the server's.
  today: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});

export type SendChatMessageInput = z.infer<typeof sendChatMessageSchema>;

export const programChatRoleEnum = pgEnum("program_chat_role", ["user", "assistant"]);

// Chat transcript for the conversational AI program builder -- the admin
// describes what they want, the AI rewrites the program's full structure
// each turn and replies with a summary. Kept permanently, never edited.
export const programChatMessages = pgTable(
  "program_chat_messages",
  {
    id: serial("id").primaryKey(),
    programId: integer("program_id")
      .notNull()
      .references(() => programs.id, { onDelete: "cascade" }),
    authorId: integer("author_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    role: programChatRoleEnum("role").notNull(),
    content: text("content").notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => ({
    programIdx: index("program_chat_messages_program_idx").on(
      table.programId,
      table.createdAt,
    ),
  }),
);

export type ProgramChatMessage = typeof programChatMessages.$inferSelect;

export const sendProgramChatMessageSchema = z.object({
  content: z.string().trim().min(1).max(2000),
});

// Same conversational-AI-program-builder pattern as programChatMessages
// above, but against skillPrograms -- kept as its own table (not a shared
// "chat messages" table with a kind discriminator) since it references
// skillPrograms.id, not programs.id, and the two program systems are
// deliberately kept fully separate end to end (see the schema comment on
// skillPrograms).
export const skillProgramChatMessages = pgTable(
  "skill_program_chat_messages",
  {
    id: serial("id").primaryKey(),
    skillProgramId: integer("skill_program_id")
      .notNull()
      .references(() => skillPrograms.id, { onDelete: "cascade" }),
    authorId: integer("author_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    role: programChatRoleEnum("role").notNull(),
    content: text("content").notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => ({
    skillProgramIdx: index("skill_program_chat_messages_program_idx").on(
      table.skillProgramId,
      table.createdAt,
    ),
  }),
);

export type SkillProgramChatMessage = typeof skillProgramChatMessages.$inferSelect;

export const sendSkillProgramChatMessageSchema = z.object({
  content: z.string().trim().min(1).max(2000),
});

export type SendProgramChatMessageInput = z.infer<typeof sendProgramChatMessageSchema>;

// ---------------- Classes (self-guided skills curriculum) ----------------
// A Class is an ordered curriculum of Lessons an athlete works through on
// their own -- lesson 1 unlocks immediately, each later lesson unlocks once
// the previous one's rule is satisfied. Same coachId + isForgeOfficial
// ownership model already used for exercises/programs/skillPrograms: a
// coach's own Class is private to their roster; an admin's Forge Class is
// available to any coach to assign AND is the only kind a Free Agent (who
// has no coach) can ever see or enroll in.
//
// Per-lesson pricing (see classLessons.priceCents) applies only to a Forge
// Class, never to a coach's own Class -- but on a Forge Class it applies to
// EVERY athlete enrolled in it, coached or not. It is an individual
// purchase: each athlete buys the lesson for themselves, a coach buying it
// grants nothing to their roster, and no coach-side unlock opens it (see
// manuallyUnlockLesson). This comment used to say a coach's athletes never
// see a price on a Forge Class, which the code has never done.
export const classes = pgTable("classes", {
  id: serial("id").primaryKey(),
  coachId: integer("coach_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  description: text("description"),
  // Free text, same lightweight pattern as users.sport -- no fixed taxonomy
  // to migrate every time a new kind of class shows up. Browse pages derive
  // their filter chips from whatever categories actually exist rather than
  // a hardcoded list.
  category: text("category"),
  // Who the class is written for (shared/class-reading-level.ts). Every AI draft for the
  // class reads it; null is treated as high school.
  readingLevel: text("reading_level").$type<ClassReadingLevel | null>(),
  // A relative /uploads/lesson-images/... path (reuses the per-page lesson
  // image upload) or a full URL. Shown at the top of the class's card on
  // both "My Classes" and the Free Agent browse catalog -- optional, a card
  // with none just renders text-only like it always has.
  coverImageUrl: text("cover_image_url"),
  isForgeOfficial: boolean("is_forge_official").notNull().default(false),
  // Optional -- an athlete can't enroll in this class until they've
  // completed (see classEnrollments.completedAt) the referenced one. Self-
  // referencing FK, nullable, ON DELETE SET NULL (removing the prerequisite
  // class should just clear the chain, not cascade-delete classes that
  // depend on it).
  prerequisiteClassId: integer("prerequisite_class_id").references((): AnyPgColumn => classes.id, {
    onDelete: "set null",
  }),
  // Defaults to false at the column level so every class that existed
  // before this migration (already live) stays visible -- createClassWithStructure
  // explicitly inserts true for a freshly created class instead, so new
  // classes start hidden from browse/enroll until their author flips this.
  // Never gates access for someone already enrolled -- see
  // getVisibleClassesForCoach/getVisibleClassesForFreeAgent's own notes.
  isDraft: boolean("is_draft").notNull().default(false),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const classUnlockRuleEnum = pgEnum("class_unlock_rule", [
  "immediate",
  "time_elapsed",
  "sessions_logged",
  "reps_logged",
  "manual",
]);

// A person's own heart on a class in their library (2026-12-28). Same rule as program_favorites:
// never shared, changes nothing about the class, goes with the person or the class.
export const classFavorites = pgTable(
  "class_favorites",
  {
    id: serial("id").primaryKey(),
    userId: integer("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    classId: integer("class_id")
      .notNull()
      .references(() => classes.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => ({
    pairIdx: uniqueIndex("class_favorites_pair_idx").on(table.userId, table.classId),
  }),
);

export const classLessons = pgTable(
  "class_lessons",
  {
    id: serial("id").primaryKey(),
    classId: integer("class_id")
      .notNull()
      .references(() => classes.id, { onDelete: "cascade" }),
    lessonNumber: integer("lesson_number").notNull(),
    title: text("title").notNull(),
    // Shown even while the lesson is locked-but-reachable or unpaid -- the
    // "let them view them to a certain degree" half of the two-gate model,
    // alongside the drill list read off skillProgramId's one day.
    description: text("description"),
    // A dedicated, hidden skill program holding this lesson's actual drills
    // (always exactly one day, repeated on the calendar for as long as the
    // unlock rule takes to satisfy) -- never surfaced in the coach's own
    // Skill Programs list (see the lesson-content exclusion in
    // getVisibleSkillProgramsForCoach). This reuses the skill-program
    // builder's editor, the assignment/calendar pipeline, and
    // skillSessionLogs wholesale instead of standing up a second, parallel
    // content-and-logging system just for lessons.
    skillProgramId: integer("skill_program_id")
      .notNull()
      .references(() => skillPrograms.id, { onDelete: "cascade" }),
    unlockRule: classUnlockRuleEnum("unlock_rule").notNull().default("immediate"),
    // Meaning depends on unlockRule: days for time_elapsed, distinct
    // capture-days for sessions_logged, raw skillSessionLogs row count for
    // reps_logged. Null for immediate/manual. sessions_logged/reps_logged
    // only ever see activity from drills with camera tracking turned on --
    // there's no general (non-camera) skill-day completion log to count
    // against yet, so a lesson using either rule should keep tracking
    // enabled on at least one drill or its progress can never move.
    unlockThreshold: integer("unlock_threshold"),
    // Cents; null = free/included. Only read when the parent class is
    // isForgeOfficial (see the table comment above).
    priceCents: integer("price_cents"),
    // Ordered click/tap-through reading pages shown before the drill list
    // and end-of-chapter quiz -- the actual lesson lecture content, as
    // opposed to `description`'s short teaser shown while still locked. See
    // classLessonQuizQuestions for the quiz that follows this content.
    content: json("content")
      .$type<
        {
          title?: string;
          body: string;
          videoUrl?: string | null;
          imageUrls?: string[];
          attachmentUrl?: string | null;
          attachmentName?: string | null;
        }[]
      >()
      .notNull()
      .default([]),
    // Flashcards (2026-10-04): a review step between the reading and the quiz, off by
    // default because not every lesson wants one (Scott: "Every lesson doesn't need them").
    // Front is the prompt, back is the answer. Typed by the coach, or drafted from the
    // lesson's own pages and edited before saving; never from anything outside the lesson.
    flashcardsEnabled: boolean("flashcards_enabled").notNull().default(false),
    flashcards: json("flashcards").$type<{ front: string; back: string }[]>().notNull().default([]),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => ({
    classIdx: index("class_lessons_class_idx").on(table.classId),
  }),
);

export const classLessonFlashcardSchema = z.object({
  front: z.string().trim().min(1).max(300),
  back: z.string().trim().min(1).max(600),
});

// One quiz per lesson, taken after its content pages -- unlike Coaches
// Corner's ungraded self-check (academyQuizQuestions), this one gates
// progress (see classLessonProgress.quizPassedAt), so answers are scored.
export const classLessonQuizQuestions = pgTable(
  "class_lesson_quiz_questions",
  {
    id: serial("id").primaryKey(),
    classLessonId: integer("class_lesson_id")
      .notNull()
      .references(() => classLessons.id, { onDelete: "cascade" }),
    orderIndex: integer("order_index").notNull().default(0),
    questionText: text("question_text").notNull(),
    // Four shapes since 2026-10-04 (shared/class-quiz-grading.ts): multiple_choice keeps its
    // answer rows; fill_blank, ordering and matching keep their key in payload and have no
    // answer rows. One grader serves all four.
    questionType: text("question_type").$type<QuizQuestionType>().notNull().default("multiple_choice"),
    payload: json("payload").$type<QuizQuestionPayload | null>(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => ({
    lessonIdx: index("class_lesson_quiz_questions_lesson_idx").on(table.classLessonId),
  }),
);

export const classLessonQuizAnswers = pgTable(
  "class_lesson_quiz_answers",
  {
    id: serial("id").primaryKey(),
    questionId: integer("question_id")
      .notNull()
      .references(() => classLessonQuizQuestions.id, { onDelete: "cascade" }),
    orderIndex: integer("order_index").notNull().default(0),
    answerText: text("answer_text").notNull(),
    isCorrect: boolean("is_correct").notNull().default(false),
    // Shown when this specific answer is expanded after submitting, correct
    // or not -- same convention as academyQuizAnswers.explanation.
    explanation: text("explanation").notNull(),
  },
  (table) => ({
    questionIdx: index("class_lesson_quiz_answers_question_idx").on(table.questionId),
  }),
);

// A coach's own pacing override for a Forge Class they've assigned to their
// roster -- layered on top of (and, when present, replacing) the admin-
// authored default in classLessons.unlockRule/unlockThreshold. Lets a coach
// require real practice reps ("effort drip": the athlete must actually log
// completed sessions of the previous lesson's drill day some number of
// times, not just let a calendar day pass) alongside or instead of a
// minimum wait ("time drip"), independent of whatever rule the admin who
// authored the content originally picked. Scoped to (classId, coachId), not
// per-lesson -- one pacing setting governs every lesson-to-lesson
// transition in the class for that coach's roster. Never touches the
// class/lesson content itself, so this stays editable by a coach even on an
// isForgeOfficial class whose lessons are otherwise admin-only.
export const classCoachSettings = pgTable(
  "class_coach_settings",
  {
    id: serial("id").primaryKey(),
    classId: integer("class_id")
      .notNull()
      .references(() => classes.id, { onDelete: "cascade" }),
    coachId: integer("coach_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    // Effort drip: minimum distinct logged sessions of a lesson's drill day
    // required before the next lesson can unlock. Null = no repetition
    // requirement from this override.
    minSessionsRequired: integer("min_sessions_required"),
    // Time drip: minimum whole days that must elapse after a lesson unlocks
    // before the next one can. Combines with minSessionsRequired (both must
    // clear) rather than either/or. Null = no minimum wait from this
    // override.
    minDaysElapsed: integer("min_days_elapsed"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => ({
    classCoachIdx: uniqueIndex("class_coach_settings_class_coach_idx").on(
      table.classId,
      table.coachId,
    ),
  }),
);

export const classEnrollments = pgTable(
  "class_enrollments",
  {
    id: serial("id").primaryKey(),
    classId: integer("class_id")
      .notNull()
      .references(() => classes.id, { onDelete: "cascade" }),
    athleteId: integer("athlete_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    // The coach who enrolled this athlete -- equals athleteId for a Free
    // Agent's own self-enrollment into a Forge Class, same bypass reasoning
    // as skillAssignments.coachId (an athlete is never on their own roster).
    coachId: integer("coach_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    startDate: date("start_date").notNull(),
    // Set once, the first time every lesson in the class satisfies its
    // requirement (quizPassedAt for a quiz-bearing lesson, contentCompletedAt
    // otherwise) -- see storage.checkAndMarkClassCompleted. Drives the
    // class-level completion badge, distinct from the per-lesson bronze/gold
    // quiz stars.
    completedAt: timestamp("completed_at"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => ({
    athleteIdx: index("class_enrollments_athlete_idx").on(table.athleteId),
    classIdx: index("class_enrollments_class_idx").on(table.classId),
    // enrollAthleteInClass used to be a bare check-then-insert (find
    // existing, insert if none) with nothing backing it -- two concurrent
    // enroll calls for the same athlete+class (a double-tap, or a retried
    // request racing the original) could both pass the "not yet enrolled"
    // check and each insert their own row. Found via a real duplicate this
    // produced during stress testing; fixed there with onConflictDoNothing
    // against this index.
    classAthleteIdx: uniqueIndex("class_enrollments_class_athlete_idx").on(
      table.classId,
      table.athleteId,
    ),
  }),
);

/** An athlete's own notes on a lesson page (2026-10-04). One row per page, written from the
 * reader, visible to the athlete and to the coach who enrolled them (a coach reads them on the
 * class roster), never to another athlete. An empty save deletes the row. */
export const classLessonNotes = pgTable(
  "class_lesson_notes",
  {
    id: serial("id").primaryKey(),
    enrollmentId: integer("enrollment_id")
      .notNull()
      .references(() => classEnrollments.id, { onDelete: "cascade" }),
    classLessonId: integer("class_lesson_id")
      .notNull()
      .references(() => classLessons.id, { onDelete: "cascade" }),
    pageIndex: integer("page_index").notNull(),
    body: text("body").notNull(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => ({
    pageIdx: uniqueIndex("class_lesson_notes_page_idx").on(table.enrollmentId, table.classLessonId, table.pageIndex),
  }),
);

/** Every quiz attempt, pass or fail (2026-10-04). class_lesson_progress keeps only the eventual
 * pass; this is what lets a coach see which questions an athlete missed and which questions
 * the whole roster misses. `answers` is one entry per question, right or wrong, never the
 * athlete's text. Also the second half of the learning streak. */
export const classLessonQuizAttempts = pgTable(
  "class_lesson_quiz_attempts",
  {
    id: serial("id").primaryKey(),
    enrollmentId: integer("enrollment_id")
      .notNull()
      .references(() => classEnrollments.id, { onDelete: "cascade" }),
    classLessonId: integer("class_lesson_id")
      .notNull()
      .references(() => classLessons.id, { onDelete: "cascade" }),
    correctCount: integer("correct_count").notNull(),
    totalQuestions: integer("total_questions").notNull(),
    passed: boolean("passed").notNull(),
    answers: json("answers").$type<{ questionId: number; isCorrect: boolean }[]>().notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => ({
    enrollmentIdx: index("class_lesson_quiz_attempts_enrollment_idx").on(table.enrollmentId),
    lessonIdx: index("class_lesson_quiz_attempts_lesson_idx").on(table.classLessonId),
  }),
);

export const classLessonProgress = pgTable(
  "class_lesson_progress",
  {
    id: serial("id").primaryKey(),
    enrollmentId: integer("enrollment_id")
      .notNull()
      .references(() => classEnrollments.id, { onDelete: "cascade" }),
    classLessonId: integer("class_lesson_id")
      .notNull()
      .references(() => classLessons.id, { onDelete: "cascade" }),
    // Set once this lesson actually starts (progression gate cleared AND,
    // if priced, paid for) -- that's the moment its skill program lands on
    // the athlete's calendar. Null before that, including while the lesson
    // is merely "reachable" (previous lesson done, this one still unpaid).
    skillAssignmentId: integer("skill_assignment_id").references(() => skillAssignments.id, {
      onDelete: "set null",
    }),
    unlockedAt: timestamp("unlocked_at"),
    purchasedAt: timestamp("purchased_at"),
    // Coach/admin escape hatch -- force a lesson open regardless of what its
    // unlock rule says, independent of which rule type the lesson uses.
    manuallyUnlocked: boolean("manually_unlocked").notNull().default(false),
    // Set once the athlete has clicked/tapped through every content page.
    // Required (alongside quizPassedAt) before the "Add to Calendar" button
    // that actually creates skillAssignmentId becomes clickable, for any
    // lesson that has quiz questions -- see recomputeClassProgress.
    contentCompletedAt: timestamp("content_completed_at"),
    // Set the first time the athlete clears the pass threshold on this
    // lesson's quiz. Unlimited retries; earlier failed attempts aren't
    // persisted, only the eventual pass.
    quizPassedAt: timestamp("quiz_passed_at"),
    // Set the first time the athlete gets every question right in one
    // attempt (implies quizPassedAt). Drives the gold-vs-bronze star shown
    // on the lesson card -- bronze for quizPassedAt, gold for this.
    quizPerfectAt: timestamp("quiz_perfect_at"),
    // Consecutive failed attempts since the last pass (or since starting).
    // Reset to 0 on a pass. Crossing CLASS_QUIZ_STUCK_THRESHOLD fires a
    // one-time "athlete is stuck" notification to their coach -- see
    // coachNotifiedStuckAt below and submitClassLessonQuiz.
    quizFailCount: integer("quiz_fail_count").notNull().default(0),
    // Guards the stuck notification to fire once per lesson, not on every
    // failed attempt past the threshold.
    coachNotifiedStuckAt: timestamp("coach_notified_stuck_at"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => ({
    enrollmentIdx: index("class_lesson_progress_enrollment_idx").on(table.enrollmentId),
  }),
);

export const classesRelations = relations(classes, ({ one, many }) => ({
  coach: one(users, { fields: [classes.coachId], references: [users.id] }),
  lessons: many(classLessons),
  enrollments: many(classEnrollments),
}));

export const classLessonsRelations = relations(classLessons, ({ one, many }) => ({
  class: one(classes, { fields: [classLessons.classId], references: [classes.id] }),
  skillProgram: one(skillPrograms, {
    fields: [classLessons.skillProgramId],
    references: [skillPrograms.id],
  }),
  progress: many(classLessonProgress),
  quizQuestions: many(classLessonQuizQuestions),
}));

export const classLessonQuizQuestionsRelations = relations(
  classLessonQuizQuestions,
  ({ one, many }) => ({
    lesson: one(classLessons, {
      fields: [classLessonQuizQuestions.classLessonId],
      references: [classLessons.id],
    }),
    answers: many(classLessonQuizAnswers),
  }),
);

export const classLessonQuizAnswersRelations = relations(classLessonQuizAnswers, ({ one }) => ({
  question: one(classLessonQuizQuestions, {
    fields: [classLessonQuizAnswers.questionId],
    references: [classLessonQuizQuestions.id],
  }),
}));

export const classCoachSettingsRelations = relations(classCoachSettings, ({ one }) => ({
  class: one(classes, { fields: [classCoachSettings.classId], references: [classes.id] }),
  coach: one(users, { fields: [classCoachSettings.coachId], references: [users.id] }),
}));

export const classEnrollmentsRelations = relations(classEnrollments, ({ one, many }) => ({
  class: one(classes, { fields: [classEnrollments.classId], references: [classes.id] }),
  athlete: one(users, { fields: [classEnrollments.athleteId], references: [users.id] }),
  lessonProgress: many(classLessonProgress),
}));

export const classLessonProgressRelations = relations(classLessonProgress, ({ one }) => ({
  enrollment: one(classEnrollments, {
    fields: [classLessonProgress.enrollmentId],
    references: [classEnrollments.id],
  }),
  lesson: one(classLessons, {
    fields: [classLessonProgress.classLessonId],
    references: [classLessons.id],
  }),
  skillAssignment: one(skillAssignments, {
    fields: [classLessonProgress.skillAssignmentId],
    references: [skillAssignments.id],
  }),
}));

export type Class = typeof classes.$inferSelect;
export type ClassLesson = typeof classLessons.$inferSelect;
export type ClassEnrollment = typeof classEnrollments.$inferSelect;
export type ClassLessonProgress = typeof classLessonProgress.$inferSelect;
export type ClassLessonQuizQuestion = typeof classLessonQuizQuestions.$inferSelect;
export type ClassLessonQuizAnswer = typeof classLessonQuizAnswers.$inferSelect;
export type ClassCoachSettings = typeof classCoachSettings.$inferSelect;

export const classLessonContentPageSchema = z.object({
  title: z.string().trim().max(200).optional(),
  body: z.string().trim().min(1).max(10000),
  // A reference link for further instruction on this page's topic -- either
  // a pasted YouTube search-results URL (same convention as
  // skillVideoSearchUrl in server/seed.ts -- a specific hand-picked video ID
  // can go dead or turn out wrong with no way to verify it from here) or a
  // relative /uploads/lesson-videos/... path from a direct upload. Not
  // `.url()`-validated for the same reason imageUrls below isn't -- a
  // relative path is an expected case, not an edge case.
  videoUrl: z.string().trim().min(1).max(500).nullable().optional(),
  // Original instructional diagrams, not stock photography (none licensed
  // for use here) -- a relative static asset path (e.g. "/lessons/x.svg")
  // or a full URL, shown as a small gallery under the page's body text.
  // Not `.url()`-validated since a relative path is the expected common
  // case, not an edge case.
  imageUrls: z.array(z.string().trim().min(1).max(500)).max(6).optional(),
  // A downloadable worksheet/handout for this page -- a relative
  // /uploads/lesson-attachments/... path from a direct upload, same
  // reasoning as videoUrl above.
  attachmentUrl: z.string().trim().min(1).max(500).nullable().optional(),
  attachmentName: z.string().trim().max(200).nullable().optional(),
});

export const classLessonQuizAnswerInputSchema = z.object({
  // Present when editing an existing answer; absent for a new one -- same
  // in-place-update convention as classLessonInputSchema.id.
  id: z.number().optional(),
  orderIndex: z.number().int().default(0),
  answerText: z.string().trim().min(1).max(500),
  isCorrect: z.boolean().default(false),
  explanation: z.string().trim().min(1).max(1000),
});

export const quizQuestionPayloadSchema = z.object({
  accepted: z.array(z.string().trim().min(1).max(200)).max(12).optional(),
  items: z.array(z.string().trim().min(1).max(200)).max(10).optional(),
  pairs: z.array(z.object({ left: z.string().trim().min(1).max(200), right: z.string().trim().min(1).max(200) })).max(10).optional(),
  explanation: z.string().trim().max(1000).optional(),
});

/** The shape rule every quiz question meets, whichever table it lives in: the class lessons'
 * quizzes and the Coaches Corner track quizzes (2026-10-04) share the four question types and
 * this one check, so the two builders cannot drift on what a valid question is. */
export function refineQuizQuestionShape(raw: unknown, ctx: z.RefinementCtx) {
  // Typed explicitly: zod infers an all-optional object as {} under this tsconfig.
  const q = raw as {
    questionType: QuizQuestionType;
    questionText: string;
    answers: { isCorrect: boolean }[];
    payload?: QuizQuestionPayload | null;
  };
  switch (q.questionType) {
    case "multiple_choice":
      if (q.answers.length < 2) ctx.addIssue({ code: z.ZodIssueCode.custom, message: "A multiple-choice question needs at least 2 answers." });
      if (q.answers.filter((a) => a.isCorrect).length !== 1)
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: "A multiple-choice question needs exactly one correct answer." });
      break;
    case "fill_blank":
      if (!q.questionText.includes("___")) ctx.addIssue({ code: z.ZodIssueCode.custom, message: "A fill-in-the-blank question needs a blank written as ___ in the text." });
      if (!q.payload?.accepted?.length) ctx.addIssue({ code: z.ZodIssueCode.custom, message: "A fill-in-the-blank question needs at least one accepted answer." });
      break;
    case "ordering":
      if ((q.payload?.items?.length ?? 0) < 3) ctx.addIssue({ code: z.ZodIssueCode.custom, message: "An ordering question needs at least 3 items." });
      if (new Set(q.payload?.items ?? []).size !== (q.payload?.items?.length ?? 0))
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Ordering items must be distinct." });
      break;
    case "matching":
      if ((q.payload?.pairs?.length ?? 0) < 2) ctx.addIssue({ code: z.ZodIssueCode.custom, message: "A matching question needs at least 2 pairs." });
      if (new Set((q.payload?.pairs ?? []).map((p) => p.left)).size !== (q.payload?.pairs?.length ?? 0))
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Matching lefts must be distinct." });
      break;
  }
}

export const classLessonQuizQuestionInputSchema = z
  .object({
    id: z.number().optional(),
    orderIndex: z.number().int().default(0),
    questionText: z.string().trim().min(1).max(1000),
    questionType: z.enum(QUIZ_QUESTION_TYPES).default("multiple_choice"),
    payload: quizQuestionPayloadSchema.nullable().optional(),
    answers: z.array(classLessonQuizAnswerInputSchema).max(8).default([]),
  })
  .superRefine(refineQuizQuestionShape);

export const classLessonExerciseInputSchema = z.object({
  skillExerciseId: z.number(),
  orderIndex: z.number().int().default(0),
  sets: z.number().int().min(1).default(3),
  reps: z.string().trim().min(1).default("10"),
  restSeconds: z.number().int().nullable().optional(),
  notes: z.string().trim().max(500).nullable().optional(),
  videoUrl: z.string().trim().max(1000).nullable().optional(),
  trackingLevel: z.enum(["none", "sprint", "mechanics"]).default("none"),
});

export const classLessonInputSchema = z.object({
  // Present when editing an existing lesson (matches it for in-place
  // update, preserving its hidden skillProgramId and therefore any
  // skillAssignments already created off it) -- absent for a brand-new
  // lesson being added in this same save. See updateClassStructure.
  id: z.number().optional(),
  lessonNumber: z.number().int().min(1),
  title: z.string().trim().min(1).max(200),
  description: z.string().trim().max(2000).nullable().optional(),
  unlockRule: z.enum(["immediate", "time_elapsed", "sessions_logged", "reps_logged", "manual"]),
  unlockThreshold: z.number().int().min(1).nullable().optional(),
  priceCents: z.number().int().min(0).nullable().optional(),
  exercises: z.array(classLessonExerciseInputSchema).default([]),
  content: z.array(classLessonContentPageSchema).default([]),
  quizQuestions: z.array(classLessonQuizQuestionInputSchema).default([]),
  flashcardsEnabled: z.boolean().optional(),
  flashcards: z.array(classLessonFlashcardSchema).max(40).optional(),
});

export const classStructureSchema = z.object({
  name: z.string().trim().min(1).max(200),
  description: z.string().trim().max(2000).nullable().optional(),
  category: z.string().trim().max(60).nullable().optional(),
  readingLevel: z.enum(CLASS_READING_LEVELS).nullable().optional(),
  coverImageUrl: z.string().trim().min(1).max(500).nullable().optional(),
  prerequisiteClassId: z.number().int().positive().nullable().optional(),
  isDraft: z.boolean().optional(),
  lessons: z.array(classLessonInputSchema).default([]),
});

export type ClassStructureInput = z.infer<typeof classStructureSchema>;

// The shape Claude's forced tool call is validated against in
// storage.generateClassDraftFromDocument -- deliberately looser/simpler
// than classStructureSchema above (no ids, no unlockRule/pricing/exercises
// -- an admin adds those by hand afterward in the builder). Bounds here are
// safety caps on cost/output size, not the target counts; the system
// prompt asks for a narrower, more sensible range within them.
export const classAiDraftAnswerSchema = z.object({
  answerText: z.string().trim().min(1).max(500),
  isCorrect: z.boolean(),
  explanation: z.string().trim().min(1).max(1000),
});
export const classAiDraftQuestionSchema = z
  .object({
    questionText: z.string().trim().min(1).max(1000),
    answers: z.array(classAiDraftAnswerSchema).min(2).max(6),
  })
  // The system prompt asks for exactly one correct answer, but a prompt is a
  // request and this is the check. Both ways of getting it wrong reach an
  // athlete as a broken lesson rather than an obviously bad draft:
  //
  //   zero correct   -- submitClassLessonQuiz scores the submitted answer's
  //                     own isCorrect flag, so nobody can ever answer this
  //                     question right. With the 0.8 pass threshold and only
  //                     2-5 questions per lesson, one such question can make
  //                     the lesson permanently unpassable, which silently
  //                     blocks every athlete's progression through the class.
  //   two correct    -- an athlete picking the "wrong" right answer is marked
  //                     wrong and shown an explanation saying they were right.
  //
  // An admin reviewing the draft in the builder would have to open every
  // question and count radio buttons to catch either one. Rejecting the whole
  // draft is the better failure: the admin gets "couldn't organize that, try
  // again" and re-runs, instead of publishing a class nobody can finish.
  .refine((q) => q.answers.filter((a) => a.isCorrect).length === 1, {
    message: "Each quiz question needs exactly one correct answer",
    path: ["answers"],
  });
export const classAiDraftContentPageSchema = z.object({
  title: z.string().trim().max(200).optional(),
  body: z.string().trim().min(1).max(10000),
});
export const classAiDraftLessonSchema = z.object({
  title: z.string().trim().min(1).max(200),
  description: z.string().trim().max(2000).optional(),
  content: z.array(classAiDraftContentPageSchema).min(1).max(10),
  quizQuestions: z.array(classAiDraftQuestionSchema).max(8),
});
export const classAiDraftSchema = z.object({
  name: z.string().trim().min(1).max(200),
  description: z.string().trim().max(2000).optional(),
  category: z.string().trim().max(60).optional(),
  lessons: z.array(classAiDraftLessonSchema).min(1).max(20),
});
export type ClassAiDraft = z.infer<typeof classAiDraftSchema>;
export type ClassLessonInput = z.infer<typeof classLessonInputSchema>;

export const enrollInClassSchema = z.object({
  classId: z.number(),
  startDate: z.string(),
});

// A coach's pacing override for a class -- see classCoachSettings' own
// comment for why this is separate from (and coach-editable independent of)
// the admin-authored lesson content. Both fields nullable; either or both
// may be set, and either may be cleared back to null (falling back to the
// lesson's own admin default) by omitting it here.
export const classCoachSettingsInputSchema = z.object({
  minSessionsRequired: z.number().int().min(1).max(365).nullable().optional(),
  minDaysElapsed: z.number().int().min(1).max(365).nullable().optional(),
});

export type ClassCoachSettingsInput = z.infer<typeof classCoachSettingsInputSchema>;

// ---------- Coaches Corner (admin-authored coach education, "Coaches
// Corner") ----------
// A separate, much simpler content model than Classes above: this is
// reading/reference material for the COACH (program-design theory, Olympic
// lift technique, youth development, arm care, reading Forge's own
// analytics, season planning, coaching communication), not a drill an
// athlete performs, so there's no hidden skill program, no camera tracking,
// and no per-athlete enrollment. Platform-wide, admin-authored, and paywalled
// as a single bundle (see hasCoachesCornerAccess in routes.ts) rather than
// priced per-lesson.
export const academyTracks = pgTable("academy_tracks", {
  id: serial("id").primaryKey(),
  title: text("title").notNull(),
  description: text("description").notNull(),
  // A concise, AI-facing distillation of this track's core teaching points --
  // injected into every AI coach/program-builder system prompt IN ADDITION
  // TO (never in place of) the admin-taught aiKnowledge/nutritionKnowledge
  // guidelines, so every bot in the app reflects the same coaching
  // philosophy taught here. See getCoachesCornerPrinciplesForAi in storage.ts.
  keyPrinciplesForAi: text("key_principles_for_ai").notNull(),
  orderIndex: integer("order_index").notNull().default(0),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const academyLessons = pgTable(
  "academy_lessons",
  {
    id: serial("id").primaryKey(),
    trackId: integer("track_id")
      .notNull()
      .references(() => academyTracks.id, { onDelete: "cascade" }),
    lessonNumber: integer("lesson_number").notNull(),
    title: text("title").notNull(),
    content: text("content").notNull(),
    estMinutes: integer("est_minutes"),
    // "Further reading" under the lesson (2026-10-03): the library sources a lesson draws on,
    // as title, citation and page range. A pointer to a page, never the page's text -- see
    // docs/legal-open-questions.md question 12. Written by the library draft and the
    // citation pass, editable in the builder, shown to the coach.
    sources: json("sources").$type<AcademyLessonSource[]>().notNull().default([]),
    // Flashcards (2026-10-04), the same review step the athlete classes have: shown between
    // the reading and "Mark as read" when the lesson has any. Typed in the builder or drafted
    // from this lesson's own text. No on/off switch: an empty list is the off state.
    flashcards: json("flashcards").$type<{ front: string; back: string }[]>().notNull().default([]),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => ({
    trackIdx: index("academy_lessons_track_idx").on(table.trackId),
  }),
);

export type AcademyLessonSource = {
  sourceId: number | null;
  sourceTitle: string;
  citation: string | null;
  pageStart: number;
  pageEnd: number;
};

/** A coach's private note on a Coaches Corner lesson (2026-10-04). Theirs alone: no admin
 * view, no roster view, never served to anyone but the coach who wrote it. One per coach per
 * lesson; an empty save deletes it. */
export const academyLessonNotes = pgTable(
  "academy_lesson_notes",
  {
    id: serial("id").primaryKey(),
    coachId: integer("coach_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    lessonId: integer("lesson_id")
      .notNull()
      .references(() => academyLessons.id, { onDelete: "cascade" }),
    body: text("body").notNull(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => ({
    coachLessonUnique: uniqueIndex("academy_lesson_notes_coach_lesson_idx").on(table.coachId, table.lessonId),
  }),
);

// A coach's own "read this" checkbox -- purely a personal progress marker
// (drives a completion count on the track catalog), never gates access to
// later lessons the way Class lesson progress does.
export const academyLessonCompletions = pgTable(
  "academy_lesson_completions",
  {
    id: serial("id").primaryKey(),
    coachId: integer("coach_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    lessonId: integer("lesson_id")
      .notNull()
      .references(() => academyLessons.id, { onDelete: "cascade" }),
    completedAt: timestamp("completed_at").notNull().defaultNow(),
  },
  (table) => ({
    coachLessonUnique: uniqueIndex("academy_lesson_completions_coach_lesson_idx").on(
      table.coachId,
      table.lessonId,
    ),
  }),
);

// A coach's scored attempt at a track's quiz (2026-10-03). The quiz was an ungraded
// self-check; a record is what lets a coach show an athletic director they finished a
// track, and what the certificate is printed from. Graded on the server against the
// stored answers, never trusting a score the client sent. PASS_MARK lives in
// shared/academy-quiz.ts. Every attempt is kept: the best one is what counts.
export const academyQuizAttempts = pgTable(
  "academy_quiz_attempts",
  {
    id: serial("id").primaryKey(),
    coachId: integer("coach_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    trackId: integer("track_id")
      .notNull()
      .references(() => academyTracks.id, { onDelete: "cascade" }),
    correct: integer("correct").notNull(),
    total: integer("total").notNull(),
    passed: boolean("passed").notNull(),
    completedAt: timestamp("completed_at").notNull().defaultNow(),
  },
  (table) => ({
    coachTrackIdx: index("academy_quiz_attempts_coach_track_idx").on(table.coachId, table.trackId),
  }),
);

// Per-question results of a quiz attempt (2026-10-03), so the admin analytics can say which
// questions everyone misses: a missed question is a bad question or a lesson that did not
// teach it, and either way the admin wants to know.
export const academyQuizAttemptAnswers = pgTable(
  "academy_quiz_attempt_answers",
  {
    id: serial("id").primaryKey(),
    attemptId: integer("attempt_id")
      .notNull()
      .references(() => academyQuizAttempts.id, { onDelete: "cascade" }),
    questionId: integer("question_id")
      .notNull()
      .references(() => academyQuizQuestions.id, { onDelete: "cascade" }),
    correct: boolean("correct").notNull(),
  },
  (table) => ({
    questionIdx: index("academy_quiz_attempt_answers_question_idx").on(table.questionId),
  }),
);

// A question "Ask the library" could not answer well, filed by the coach who asked it
// (2026-10-03). The next track is written from these. The answer the library gave travels
// with it so the admin can see what was wrong with it.
export const coachesCornerQuestions = pgTable(
  "coaches_corner_questions",
  {
    id: serial("id").primaryKey(),
    coachId: integer("coach_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    question: text("question").notNull(),
    answerGiven: text("answer_given"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    resolvedAt: timestamp("resolved_at"),
    adminNote: text("admin_note"),
  },
  (table) => ({
    openIdx: index("coaches_corner_questions_open_idx").on(table.resolvedAt),
  }),
);

/** "Flag this lesson" (2026-10-04), with a reason, because Scott: "flagging is useless if they
 * can't say why". A coach flags a lesson that is wrong, out of date or unclear and says what;
 * the admin reads the open list on the analytics page and resolves each. The coach is
 * recorded so the admin can follow up, never shown there. */
export const academyLessonFlags = pgTable(
  "academy_lesson_flags",
  {
    id: serial("id").primaryKey(),
    coachId: integer("coach_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    lessonId: integer("lesson_id")
      .notNull()
      .references(() => academyLessons.id, { onDelete: "cascade" }),
    reason: text("reason").notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    resolvedAt: timestamp("resolved_at"),
    adminNote: text("admin_note"),
  },
  (table) => ({
    openIdx: index("academy_lesson_flags_open_idx").on(table.resolvedAt),
  }),
);

// ---------- Coaches Corner learning paths (2026-10-03) ----------
// An ordered set of tracks for a kind of coach: "New to strength coaching", "Running an
// in-season program", "Youth and middle school". A path is complete when every track in it is
// (every lesson read, quiz passed), and completing a path earns its own certificate. Admin
// authored; the seed carries three. Tracks can be in several paths.
export const academyPaths = pgTable("academy_paths", {
  id: serial("id").primaryKey(),
  title: text("title").notNull(),
  description: text("description").notNull(),
  // Who it is for, in one line, shown on the card: "Your first season with a weight room."
  audience: text("audience").notNull().default(""),
  orderIndex: integer("order_index").notNull().default(0),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const academyPathTracks = pgTable(
  "academy_path_tracks",
  {
    id: serial("id").primaryKey(),
    pathId: integer("path_id")
      .notNull()
      .references(() => academyPaths.id, { onDelete: "cascade" }),
    trackId: integer("track_id")
      .notNull()
      .references(() => academyTracks.id, { onDelete: "cascade" }),
    orderIndex: integer("order_index").notNull().default(0),
  },
  (table) => ({
    pathIdx: index("academy_path_tracks_path_idx").on(table.pathId),
    pathTrackUnique: uniqueIndex("academy_path_tracks_path_track_idx").on(table.pathId, table.trackId),
  }),
);

export const academyPathsRelations = relations(academyPaths, ({ many }) => ({
  tracks: many(academyPathTracks),
}));
export const academyPathTracksRelations = relations(academyPathTracks, ({ one }) => ({
  path: one(academyPaths, { fields: [academyPathTracks.pathId], references: [academyPaths.id] }),
  track: one(academyTracks, { fields: [academyPathTracks.trackId], references: [academyTracks.id] }),
}));

export const academyPathInputSchema = z.object({
  title: z.string().trim().min(1).max(120),
  description: z.string().trim().min(1).max(1000),
  audience: z.string().trim().max(160).default(""),
  orderIndex: z.number().int().default(0),
  trackIds: z.array(z.number().int().positive()).min(1).max(20),
});
export type AcademyPathInput = z.infer<typeof academyPathInputSchema>;

// One quiz per track, shown after the lesson list. Since 2026-10-03 it is also scored (see
// academyQuizAttempts); the explanations stay, every answer's, after the attempt. Every answer carries its own
// explanation, correct or not, so a coach can expand any answer at any
// time to see why it's right or wrong, not just the one they picked.
export const academyQuizQuestions = pgTable(
  "academy_quiz_questions",
  {
    id: serial("id").primaryKey(),
    trackId: integer("track_id")
      .notNull()
      .references(() => academyTracks.id, { onDelete: "cascade" }),
    orderIndex: integer("order_index").notNull().default(0),
    questionText: text("question_text").notNull(),
    // The same four shapes as the class quizzes (2026-10-04, shared/class-quiz-grading.ts):
    // multiple_choice keeps its answer rows; the other three keep their key in payload.
    questionType: text("question_type").$type<QuizQuestionType>().notNull().default("multiple_choice"),
    payload: json("payload").$type<QuizQuestionPayload | null>(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => ({
    trackIdx: index("academy_quiz_questions_track_idx").on(table.trackId),
  }),
);

export const academyQuizAnswers = pgTable(
  "academy_quiz_answers",
  {
    id: serial("id").primaryKey(),
    questionId: integer("question_id")
      .notNull()
      .references(() => academyQuizQuestions.id, { onDelete: "cascade" }),
    orderIndex: integer("order_index").notNull().default(0),
    answerText: text("answer_text").notNull(),
    isCorrect: boolean("is_correct").notNull().default(false),
    // Shown when this specific answer is expanded -- written to stand on its
    // own regardless of which answer the coach actually picked first.
    explanation: text("explanation").notNull(),
  },
  (table) => ({
    questionIdx: index("academy_quiz_answers_question_idx").on(table.questionId),
  }),
);

export const movementScreenBatteriesRelations = relations(movementScreenBatteries, ({ many }) => ({
  tests: many(movementScreenBatteryTests),
}));

export const movementScreenBatteryTestsRelations = relations(movementScreenBatteryTests, ({ one }) => ({
  battery: one(movementScreenBatteries, {
    fields: [movementScreenBatteryTests.batteryId],
    references: [movementScreenBatteries.id],
  }),
}));

export const movementScreensRelations = relations(movementScreens, ({ many }) => ({
  results: many(movementScreenResults),
}));

export const movementScreenResultsRelations = relations(movementScreenResults, ({ one }) => ({
  screen: one(movementScreens, {
    fields: [movementScreenResults.screenId],
    references: [movementScreens.id],
  }),
}));

export const academyTracksRelations = relations(academyTracks, ({ many }) => ({
  lessons: many(academyLessons),
  quizQuestions: many(academyQuizQuestions),
}));

export const academyQuizQuestionsRelations = relations(academyQuizQuestions, ({ one, many }) => ({
  track: one(academyTracks, { fields: [academyQuizQuestions.trackId], references: [academyTracks.id] }),
  answers: many(academyQuizAnswers),
}));

export const academyQuizAnswersRelations = relations(academyQuizAnswers, ({ one }) => ({
  question: one(academyQuizQuestions, {
    fields: [academyQuizAnswers.questionId],
    references: [academyQuizQuestions.id],
  }),
}));

export const academyLessonsRelations = relations(academyLessons, ({ one, many }) => ({
  track: one(academyTracks, { fields: [academyLessons.trackId], references: [academyTracks.id] }),
  completions: many(academyLessonCompletions),
}));

export const academyLessonCompletionsRelations = relations(academyLessonCompletions, ({ one }) => ({
  lesson: one(academyLessons, {
    fields: [academyLessonCompletions.lessonId],
    references: [academyLessons.id],
  }),
  coach: one(users, { fields: [academyLessonCompletions.coachId], references: [users.id] }),
}));

export type AcademyTrack = typeof academyTracks.$inferSelect;
export type AcademyLesson = typeof academyLessons.$inferSelect;
export type AcademyQuizQuestion = typeof academyQuizQuestions.$inferSelect;
export type AcademyQuizAnswer = typeof academyQuizAnswers.$inferSelect;

export const academyLessonInputSchema = z.object({
  // Present when editing an existing lesson (matches it for in-place
  // update) -- absent for a brand-new lesson being added in this same save.
  id: z.number().optional(),
  lessonNumber: z.number().int().min(1),
  title: z.string().trim().min(1).max(200),
  content: z.string().trim().min(1),
  estMinutes: z.number().int().min(1).nullable().optional(),
  flashcards: z.array(classLessonFlashcardSchema).max(40).default([]),
  sources: z
    .array(
      z.object({
        sourceId: z.number().int().nullable().default(null),
        sourceTitle: z.string().trim().min(1).max(300),
        citation: z.string().trim().max(500).nullable().default(null),
        pageStart: z.number().int().min(0),
        pageEnd: z.number().int().min(0),
      }),
    )
    .max(12)
    .default([]),
});

export const academyQuizAnswerInputSchema = z.object({
  id: z.number().optional(),
  orderIndex: z.number().int().default(0),
  answerText: z.string().trim().min(1).max(300),
  isCorrect: z.boolean().default(false),
  explanation: z.string().trim().min(1).max(1000),
});

export const academyQuizQuestionInputSchema = z
  .object({
    id: z.number().optional(),
    orderIndex: z.number().int().default(0),
    questionText: z.string().trim().min(1).max(1000),
    questionType: z.enum(QUIZ_QUESTION_TYPES).default("multiple_choice"),
    payload: quizQuestionPayloadSchema.nullable().optional(),
    answers: z.array(academyQuizAnswerInputSchema).max(6).default([]),
  })
  .superRefine(refineQuizQuestionShape);

export const academyTrackStructureSchema = z.object({
  title: z.string().trim().min(1).max(200),
  description: z.string().trim().min(1).max(2000),
  keyPrinciplesForAi: z.string().trim().min(1).max(4000),
  orderIndex: z.number().int().default(0),
  lessons: z.array(academyLessonInputSchema).default([]),
  quizQuestions: z.array(academyQuizQuestionInputSchema).default([]),
});

export type AcademyTrackStructureInput = z.infer<typeof academyTrackStructureSchema>;
export type AcademyLessonInput = z.infer<typeof academyLessonInputSchema>;
export type AcademyQuizQuestionInput = z.infer<typeof academyQuizQuestionInputSchema>;
export type AcademyQuizAnswerInput = z.infer<typeof academyQuizAnswerInputSchema>;

export const aiKnowledgeChatRoleEnum = pgEnum("ai_knowledge_chat_role", ["admin", "assistant"]);

// Chat transcript for the admin teaching the AI program builder general
// programming knowledge (e.g. "Bulgarian split squats are a secondary lift
// on leg day, not a true accessory") -- separate from programChatMessages
// above, which edits one specific program. This conversation edits
// aiKnowledge.guidelines instead, which every program-generation prompt
// reads and applies platform-wide. Global, not per-athlete/per-program --
// there's only ever one admin-facing knowledge conversation.
export const aiKnowledgeMessages = pgTable(
  "ai_knowledge_messages",
  {
    id: serial("id").primaryKey(),
    authorId: integer("author_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    role: aiKnowledgeChatRoleEnum("role").notNull(),
    content: text("content").notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => ({
    createdIdx: index("ai_knowledge_messages_created_idx").on(table.createdAt),
  }),
);

export type AiKnowledgeMessage = typeof aiKnowledgeMessages.$inferSelect;

// Singleton row (always id 1) holding the AI's current living programming
// guidelines. Each admin chat turn proposes a full rewrite of this document
// (see storage.updateAiKnowledgeFromChat) but only commits it here once the
// admin reviews a diff and explicitly applies it (applyAiKnowledgeProposal)
// -- there's no in-between "patch" representation for free text the way
// programChatMessages/programs has for structured program data, so the
// safety net is a human review step instead of a structural one.
export const aiKnowledge = pgTable("ai_knowledge", {
  id: integer("id").primaryKey(),
  guidelines: text("guidelines").notNull().default(""),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

// No max -- shared by the coach-AI and nutrition-AI teaching chats, both of
// which need to accept a single large paste (a whole reference document,
// not just a chat message) in one turn. Same reasoning as
// sendForgeAiChatMessageSchema below.
export const sendAiKnowledgeChatMessageSchema = z.object({
  content: z.string().trim().min(1),
});

export type SendAiKnowledgeChatMessageInput = z.infer<typeof sendAiKnowledgeChatMessageSchema>;

// Singleton row (always id 1), same pattern as aiKnowledge above -- the
// current clickwrap agreement text every new coach/athlete must accept to
// sign up. Admin-editable, publicly readable (has to be, since it's shown
// on the signup page before an account exists to authenticate as). Editing
// this never touches any existing user's own agreedToTermsText snapshot on
// their user row -- only future signups see the new text.
export const legalAgreement = pgTable("legal_agreement", {
  id: integer("id").primaryKey(),
  content: text("content").notNull().default(""),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const updateLegalAgreementSchema = z.object({
  content: z.string().trim().min(1).max(20000),
});
export type UpdateLegalAgreementInput = z.infer<typeof updateLegalAgreementSchema>;

// No max -- a guidelines document distilled from a large source (e.g. a
// whole reference textbook) can legitimately run long.
export const applyKnowledgeProposalSchema = z.object({
  guidelines: z.string().trim().min(1),
});

export type ApplyKnowledgeProposalInput = z.infer<typeof applyKnowledgeProposalSchema>;

// Same admin-teaching pattern as aiKnowledge/aiKnowledgeMessages above, but
// for the nutrition education AI (answerNutritionQuestion) instead of the
// program builder -- a separate conversation and a separate living
// guidelines document, since the two AIs serve completely different
// knowledge domains and the admin may want to teach them independently.
export const nutritionKnowledgeMessages = pgTable(
  "nutrition_knowledge_messages",
  {
    id: serial("id").primaryKey(),
    authorId: integer("author_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    role: aiKnowledgeChatRoleEnum("role").notNull(),
    content: text("content").notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => ({
    createdIdx: index("nutrition_knowledge_messages_created_idx").on(table.createdAt),
  }),
);

export type NutritionKnowledgeMessage = typeof nutritionKnowledgeMessages.$inferSelect;

// Singleton row (always id 1) holding the nutrition AI's current living
// guidelines, rewritten in full on every admin chat turn.
export const nutritionKnowledge = pgTable("nutrition_knowledge", {
  id: integer("id").primaryKey(),
  guidelines: text("guidelines").notNull().default(""),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const aiKnowledgeMaturityEnum = pgEnum("ai_knowledge_maturity", ["established", "experimental"]);
export const aiKnowledgeSourceTypeEnum = pgEnum("ai_knowledge_source_type", [
  "chat",
  "url",
  "image",
  "pasted_text",
]);

// One row per discrete taught fact/rule -- the central knowledge base every
// AI feature on the platform reads from, superseding the single free-text
// aiKnowledge/nutritionKnowledge documents above (kept in place, not
// dropped, until the teaching-chat flow itself is migrated over to write
// here instead). Per-entry rows rather than one big blob is what makes real
// changelog history (aiKnowledgeChangelog below), cross-time contradiction
// detection, and position/gender/age filtering possible -- diffing a single
// document can't cleanly answer "did THIS specific rule change" or "which
// entries actually apply to THIS athlete."
export const aiKnowledgeEntries = pgTable(
  "ai_knowledge_entries",
  {
    id: serial("id").primaryKey(),
    content: text("content").notNull(),
    // Organizational only (admin UI grouping) -- every entry is available to
    // every AI feature regardless of category, matching the "one central
    // AI" design; this never gates which prompts see it.
    category: text("category"),
    // All four null = a universal rule (applies to every athlete). Any
    // combination narrows it -- e.g. position="linebacker" with gender/age
    // left null applies to every linebacker regardless of gender or age.
    position: text("position"),
    gender: genderEnum("gender"),
    ageMin: integer("age_min"),
    ageMax: integer("age_max"),
    maturity: aiKnowledgeMaturityEnum("maturity").notNull().default("established"),
    sourceType: aiKnowledgeSourceTypeEnum("source_type").notNull().default("chat"),
    // The original material this was taught from -- a URL, an excerpt of
    // pasted text, or a note about an uploaded image -- kept so a rule can
    // be traced back to where it came from later, not just what it
    // currently says.
    sourceExcerpt: text("source_excerpt"),
    taughtBy: integer("taught_by")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    // Soft-deactivation, not deletion -- "everything learned is knowledge
    // gained" even once superseded. An inactive entry still exists for the
    // changelog and contradiction-detection to reference; it's just
    // excluded from what gets injected into live AI prompts.
    active: boolean("active").notNull().default(true),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => ({
    activeIdx: index("ai_knowledge_entries_active_idx").on(table.active),
  }),
);

export type AiKnowledgeEntry = typeof aiKnowledgeEntries.$inferSelect;

export const aiKnowledgeChangeTypeEnum = pgEnum("ai_knowledge_change_type", [
  "created",
  "updated",
  "corrected",
  "deactivated",
]);

// Append-only history of every change to an aiKnowledgeEntries row -- what
// it said before, what it says now, and why -- so a later, contradictory
// teaching turn can be answered with "you taught this on [date] because
// [reason] -- what's different now?" instead of nothing remembering it ever
// happened. changeType distinguishes a genuine correction ("that was just
// wrong") from an ordinary refinement, since those should be weighed
// differently by anything reading this history back.
export const aiKnowledgeChangelog = pgTable(
  "ai_knowledge_changelog",
  {
    id: serial("id").primaryKey(),
    entryId: integer("entry_id")
      .notNull()
      .references(() => aiKnowledgeEntries.id, { onDelete: "cascade" }),
    previousContent: text("previous_content"),
    newContent: text("new_content").notNull(),
    reason: text("reason").notNull(),
    changeType: aiKnowledgeChangeTypeEnum("change_type").notNull().default("updated"),
    changedBy: integer("changed_by")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => ({
    entryIdx: index("ai_knowledge_changelog_entry_idx").on(table.entryId, table.createdAt),
  }),
);

export type AiKnowledgeChangelogEntry = typeof aiKnowledgeChangelog.$inferSelect;

// ---------- Admin Query Engine ----------
// Multi-parametric filtering across the platform-wide aggregate view --
// extends queryAggregateAthleteData's redaction rule (no name/email/team)
// to the wider performance/health categories that endpoint never covered:
// VBT set metrics, daily wellness, injury status, skill/mechanics faults,
// movement-screen flags, tracking trust scores, and CARA compliance.
// lookbackDays bounds how recent a set/wellness/skill capture must be to
// count, since most of what's filtered here is repeated-measures data, not
// a single profile value. Video URLs and every free-text field (injury
// descriptions, food-log text, AI-written briefings/digests) are
// deliberately left out of both the filters and the returned rows -- a
// materially bigger privacy step than exact numeric/categorical values,
// held back for a later, explicit decision rather than folded in here.
// Results carry an opaque athleteId (never a name) so a match can actually
// be acted on -- see queryAthletesAdvanced's own comment in storage.ts for
// why that's a real, deliberate step beyond what queryAggregateAthleteData
// exposes today.
const numericRangeSchema = z
  .object({ min: z.number().optional(), max: z.number().optional() })
  .optional();

export const adminAthleteQueryFiltersSchema = z.object({
  lookbackDays: z.number().int().min(1).max(365).default(30),
  sport: z.array(z.string()).optional(),
  position: z.array(z.string()).optional(),
  seasonPhase: z.array(z.string()).optional(),
  gender: z.array(z.string()).optional(),
  healthStatus: z.array(z.enum(["healthy", "hurt"])).optional(),
  age: numericRangeSchema,
  bodyWeightLbs: numericRangeSchema,
  fortyYardDash: numericRangeSchema,
  verticalJumpIn: numericRangeSchema,
  broadJumpIn: numericRangeSchema,
  proAgilitySeconds: numericRangeSchema,
  threeConeSeconds: numericRangeSchema,
  benchMaxLbs: numericRangeSchema,
  squatMaxLbs: numericRangeSchema,
  deadliftMaxLbs: numericRangeSchema,
  // Latest daily wellness check-in within lookbackDays.
  soreness: numericRangeSchema,
  stress: numericRangeSchema,
  sleepHours: numericRangeSchema,
  hydration: numericRangeSchema,
  mentalFocus: numericRangeSchema,
  // Tracked-set VBT metrics within lookbackDays -- best peak, average mean.
  peakVelocityMps: numericRangeSchema,
  meanVelocityMps: numericRangeSchema,
  romCm: numericRangeSchema,
  velocityLossPercent: numericRangeSchema,
  // Lowest per-rep trust score seen within lookbackDays, 0-100.
  minTrustScorePct: numericRangeSchema,
  // Fault codes from detectFormFaults (pose-tracking.ts) / mechanics-tracking.ts
  // / sprint-tracking.ts -- any set/session within lookbackDays carrying one
  // of these codes matches. Free text, not an enum, same reasoning as the
  // faults themselves (see bar-tracker-dialog.tsx's FormFault type).
  formFaultCodes: z.array(z.string()).optional(),
  skillFaultCodes: z.array(z.string()).optional(),
  hasUnresolvedInjury: z.boolean().optional(),
  hasFlaggedMovementScreen: z.boolean().optional(),
  // Trailing-7-day CARA minutes used, as a percent of caraWeeklyCapMinutes --
  // only athletes with a cap set can match. Always trailing 7 days
  // regardless of lookbackDays, since the cap itself is weekly.
  caraCapUsagePercent: numericRangeSchema,
});
export type AdminAthleteQueryFilters = z.infer<typeof adminAthleteQueryFiltersSchema>;

// A saved filter combination an admin can re-run in one click ("Red Flag /
// At-Risk", "NCAA Compliance Audit", etc.) instead of rebuilding it every
// time. filters is snapshotted whole, not decomposed into columns, since
// adminAthleteQueryFiltersSchema is still evolving and a saved view should
// survive fields being added around it.
// A demo-video dry run, kept so Apply writes exactly what was reviewed (2026-11-10). Scott's
// dry run of that day spent the whole day's YouTube quota, and Apply re-ran the plan from scratch
// -- so it could not run the same day, and what it would have written was not the list he had
// read. `report` is the dry run's report as returned; `decisions` is keyed "<kind>:<id>" and holds
// "approve" (a tier-B match a person checked) or "reject" (any match a person turned down). No
// foreign key on purpose: it is an admin's working list, not a record about anyone.
export const exerciseVideoRuns = pgTable("exercise_video_runs", {
  id: serial("id").primaryKey(),
  report: json("report").$type<Record<string, unknown>>().notNull(),
  decisions: json("decisions").$type<Record<string, "approve" | "reject">>().notNull().default({}),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  appliedAt: timestamp("applied_at"),
  written: integer("written"),
});
export type ExerciseVideoRun = typeof exerciseVideoRuns.$inferSelect;

// VELOCITY ZONES (2026-11-11): a target bar speed per athlete per lift. Each camera set's mean
// velocity is read against it as in zone / slow / fast (shared/velocity-zones.ts). A coach sets a
// coached athlete's; a Free Agent, coach or admin sets their own. The tags only describe a set;
// nothing here changes a prescription. See server/velocity-zones.ts.
export const velocityZones = pgTable(
  "velocity_zones",
  {
    id: serial("id").primaryKey(),
    athleteId: integer("athlete_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    exerciseId: integer("exercise_id")
      .notNull()
      .references(() => exercises.id, { onDelete: "cascade" }),
    lowMps: real("low_mps").notNull(),
    highMps: real("high_mps").notNull(),
    goal: text("goal"),
    note: text("note"),
    setByUserId: integer("set_by_user_id").references(() => users.id, { onDelete: "set null" }),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => ({
    athleteExerciseIdx: uniqueIndex("velocity_zones_athlete_exercise_idx").on(table.athleteId, table.exerciseId),
  }),
);
export type VelocityZone = typeof velocityZones.$inferSelect;

// WHAT PEOPLE ASK HARDY (2026-11-11), for the admin report. One row per question, recording only
// its kind, which of Forge's own words it matched (a fixed list in shared/hardy-vocabulary.ts, so
// nothing a person typed can land here), how Hardy did, the asker's group and the day. Never the
// question. `askerKey` is a keyed hash of the account id, kept only so the report can count
// DIFFERENT people behind a row and hide any row fewer than ten people are behind; nothing maps
// it back to an account. See server/hardy.ts.
export const hardyQuestionEvents = pgTable(
  "hardy_question_events",
  {
    id: serial("id").primaryKey(),
    day: date("day").notNull(),
    askerKey: text("asker_key").notNull(),
    userGroup: text("user_group").notNull(),
    kind: text("kind").notNull(),
    words: json("words").$type<string[]>().notNull().default([]),
    outcome: text("outcome").notNull(),
  },
  (table) => ({
    dayIdx: index("hardy_question_events_day_idx").on(table.day),
  }),
);

// HARDY'S DAILY LIMIT (2026-11-12): how many answers-in-a-sentence one account has asked for on one
// server day. docs/hardy/README.md has said "50 questions a day" since the design and nothing
// enforced it. Keyed by the same keyed hash as the report above, so this row maps back to nobody
// either; one row per asker per day, incremented in a single statement (server/hardy.ts).
export const hardyAskDays = pgTable(
  "hardy_ask_days",
  {
    id: serial("id").primaryKey(),
    askerKey: text("asker_key").notNull(),
    day: date("day").notNull(),
    asks: integer("asks").notNull().default(0),
  },
  (table) => ({
    askerDayUnique: uniqueIndex("hardy_ask_days_asker_day_unique").on(table.askerKey, table.day),
  }),
);

export const adminSavedViews = pgTable("admin_saved_views", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  filters: json("filters").$type<AdminAthleteQueryFilters>().notNull(),
  createdByAdminId: integer("created_by_admin_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});
export type AdminSavedView = typeof adminSavedViews.$inferSelect;

export const createAdminSavedViewSchema = z.object({
  name: z.string().trim().min(1).max(80),
  filters: adminAthleteQueryFiltersSchema,
});
export type CreateAdminSavedViewInput = z.infer<typeof createAdminSavedViewSchema>;

// ---------- Consent records ----------
// Immutable log of every clickwrap/consent event a user's account has on
// file -- insert-only, no update or delete route anywhere touches this
// table. Distinct from users.agreedToTermsAt/agreedToTermsText (which only
// ever holds the CURRENT snapshot for basic Terms-of-Service acceptance):
// this table can hold multiple, differently-typed consent events per user
// over time (a biometric waiver is a separate legal instrument from a
// general ToS acceptance, and a Tier 1 account's consent is given by a
// coach acting as agent, not the athlete themselves -- givenByUserId
// records exactly who clicked "I agree" and on whose behalf).
//
// See shared/privacy-tiers.ts's own comment: which consent types are
// actually required for which tier, and the exact document text each one
// should show, is legal work that hasn't happened yet. This table is the
// place that work lands once it has -- logConsentRecord already fires for
// ordinary Terms-of-Service acceptance today so the audit trail exists
// from day one, not bolted on retroactively later.
export const consentTypeEnum = pgEnum("consent_type", [
  "terms_of_service",
  "biometric_waiver",
  "coach_coppa_consent",
  // The parent/guardian's OWN consent for a Tier 1 (under-13) athlete,
  // logged against the athlete when the guardian claims their linked
  // account. Distinct from coach_coppa_consent, which is a coach's
  // attestation on a provisional slot and is not a parent's own say-so.
  "guardian_coppa_consent",
  // A card transaction on an account tied to a minor athlete, recorded as corroborating evidence
  // of verifiable parental consent -- the FTC treats a payment that notifies the cardholder of
  // each discrete transaction as one of its approved verification methods, on the reasoning that
  // holding an adult's payment instrument, and receiving the statement, is something a child
  // cannot fake for long.
  //
  // CORROBORATING, not a substitute. The consent itself is still the guardian claiming their
  // linked account and signing (see claimGuardianInvite); this records that an adult's card was
  // also charged. The documentText on each row says exactly what was observed and by whom,
  // because a payment made ON a minor's own account proves less than one made BY a linked
  // guardian, and a record that flattened the two would overclaim.
  "guardian_payment_verification",
  "parental_notice_ack",
  "institutional_agreement",
  // Agreement that this athlete's de-identified data may be included in a
  // dataset extract prepared for an outside party. Distinct from the
  // biometric waiver, which covers collection, not onward use.
  "research_data_use",
  // Acceptance of the assumption-of-risk release. Separate from terms_of_service because it is a
  // WAIVER -- it asks somebody to give up a right rather than to accept how a service works --
  // and separate from biometric_waiver because declining that one still leaves you training.
  "assumption_of_risk",
  // A GUARDIAN'S ACCEPTANCE OF THE PRIVACY POLICY, WHICH USED TO BE FILED AS TERMS OF SERVICE.
  //
  // logGuardianConsents recorded the privacy policy under consentType "terms_of_service" -- the
  // right thing happened (the acceptance was recorded, with the policy's own text snapshotted)
  // under the wrong name. So a terms_of_service row could be the signup clickwrap OR the privacy
  // policy, and nothing but reading the documentText told them apart. That is the one question a
  // consent record exists to answer, and counting rows by type gave the wrong answer for it.
  //
  // Existing rows are left where they are: their documentText says what was agreed to, and
  // rewriting history in a consent log to make a report tidier is not a trade worth making.
  "privacy_policy",
  // THE ANVIL'S OWN AGREEMENT, and it exists because the Video and Biometric Consent does not
  // cover a cognitive task.
  //
  // That document describes filming a lift and deriving measurements from the athlete's body in
  // the video. The Anvil adds four short tasks on the phone whose output is a measure of the
  // athlete's nervous system -- a millisecond latency distribution, whether they inhibited a
  // response, how long a sequence they can repeat. Forge's working position (docs/legal-open-
  // questions.md, question 15, NOT yet counsel's answer) is that this is outside the existing
  // consent's scope and needs its own separately ticked agreement.
  //
  // An ADULT agrees for themselves, which is what this row records. A MINOR cannot take the check
  // at all until counsel answers questions 15, 17, 18 and 21 -- see shared/anvil-eligibility.ts,
  // which is the one place that decision lives.
  "anvil_check",
]);

export const consentRecords = pgTable(
  "consent_records",
  {
    id: serial("id").primaryKey(),
    userId: integer("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    consentType: consentTypeEnum("consent_type").notNull(),
    // Exact text shown at the moment of consent, same "snapshot, not a
    // pointer" reasoning as users.agreedToTermsText -- an admin editing the
    // current document later must never change what this row says someone
    // already agreed to.
    documentText: text("document_text").notNull(),
    // A short label for which version of that text this was (e.g. a date
    // or short hash) -- lets two rows be compared without diffing the full
    // text every time.
    documentVersion: text("document_version").notNull(),
    // Null when the account holder gave consent themselves; set to the
    // coach's user id for a coach_coppa_consent row, where the coach is
    // acting as the provisioning agent for a Tier 1 athlete who can't
    // legally consent on their own behalf.
    givenByUserId: integer("given_by_user_id").references(() => users.id, { onDelete: "set null" }),
    // WHAT THEY TYPED TO SIGN, and it lives here rather than in documentText.
    //
    // The first version of this prefixed the initials onto the snapshotted text, which broke
    // the invariant the column above states outright: documentText is the EXACT text shown at
    // the moment of consent. A prefixed copy is not that document -- a reader verifying what
    // somebody agreed to would find a line the original never had, and documentVersion, which
    // is a hash of documentText, would stop matching the real document's hash for every signed
    // record. The itest that asserts "snapshots the document text, not a stand-in" caught it.
    //
    // A signature is a property of the SIGNING, not of the document. Null for every consent
    // given by ticking a box rather than typing a name -- most of them.
    signedInitials: text("signed_initials"),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => ({
    userIdx: index("consent_records_user_idx").on(table.userId, table.createdAt),
  }),
);
export type ConsentRecord = typeof consentRecords.$inferSelect;

// ---------- External waivers (a school's own forms, uploaded here) ----------
//
// FORGE'S OWN DOCUMENTS ARE THE FALLBACK, NOT THE ONLY OPTION.
//
// Most athletes reach Forge through a school or club that already runs its own
// participation waiver, medical clearance and emergency-treatment
// authorization -- paper, signed at the start of a season, sitting in a filing
// cabinet. Asking a parent to sign Forge's versions of the same three
// documents a second time is friction for no gain, and the school's are
// usually the more thoroughly reviewed of the two.
//
// So this stores the school's. An athlete (or their guardian, or their coach)
// uploads the signed form, an admin reviews it, and once accepted it stands as
// the record for that athlete. Forge's own clickwrap documents keep working
// untouched for everyone who has nothing to upload.
//
// WHAT THIS IS NOT. A waiver an athlete signed WITH THEIR SCHOOL is an
// agreement between those two parties. Forge is not a party to it and is not
// named in it, so accepting a copy here does not transfer its protection to
// Forge -- that would take the document itself naming Forge, or a separate
// agreement with the institution (see legalDocuments' institutional_agreement).
// What this genuinely provides is evidence: that a guardian was informed, that
// medical clearance exists, and who to call in an emergency. Worth having on
// its own terms. The status field is called `reviewStatus` and never
// `verified` for the same reason -- an admin can confirm a document was
// received and is legible, not that it is enforceable.
export const externalWaiverKindEnum = pgEnum("external_waiver_kind", [
  // The school/club's participation waiver and release of liability.
  "participation_waiver",
  // A physician's clearance to participate. The gap Forge's own documents do
  // not cover at all: nothing in the signup flow asks whether an athlete is
  // medically cleared to train.
  "medical_clearance",
  // Emergency contact details and authorization to seek treatment for a minor.
  "emergency_authorization",
  // Permission to use an athlete's likeness. Deliberately distinct from the
  // biometric release, which covers video captured FOR TRACKING and grants
  // nothing for publicity.
  "photo_media_release",
  // The signed Institutional Service Agreement between Forge and a school or club.
  //
  // NOT LIKE THE OTHERS IN THIS LIST, which are documents somebody else issued and Forge merely
  // keeps a copy of. This one is Forge's own contract -- two named parties, two signature blocks,
  // negotiated and signed per customer. It lives here because the MECHANICS are identical (a
  // signed PDF exists outside Forge; Forge records that it exists, who issued it and when) and
  // because the alternative was the clickwrap it replaces: an org coach clicking "accept" on a
  // document whose own first line told them not to treat it as an agreement.
  //
  // Uploaded against the primary coach of the organization, who is the person who signs.
  "institutional_agreement",
  // ---- A COACH'S OWN CREDENTIALS, WHICH ARE NOT WAIVERS AT ALL ----
  //
  // Same table, same upload-and-review mechanics, entirely different question.
  // An athlete's row answers "was this person cleared to participate"; a
  // coach's answers "is this person fit to supervise children". Sharing the
  // plumbing is right -- a file, an issuer, an expiry, a reviewer -- and
  // sharing the vocabulary would not be, which is why these are their own
  // values rather than "other" with a note.
  //
  // The expiry column earns its place here: a coaching certification and a CPR
  // card both lapse on a date, and a lapsed one is the specific thing anybody
  // asking about supervision wants to know.
  "coaching_certification",
  "background_check",
  "cpr_first_aid",
  "liability_insurance",
  "other",
]);

export const externalWaiverStatusEnum = pgEnum("external_waiver_status", [
  "pending_review",
  "accepted",
  "rejected",
  // Superseded by a newer upload of the same kind for the same athlete, or
  // past its expiry date. Kept rather than deleted: which document was on
  // file on a given date is exactly what somebody will need to establish
  // later, and a row that vanishes when it stops being current cannot answer
  // that.
  "expired",
]);

export const externalWaivers = pgTable(
  "external_waivers",
  {
    id: serial("id").primaryKey(),
    // The athlete the document is ABOUT, always -- never the uploader. A coach
    // uploading for a roster athlete and a guardian uploading for their child
    // produce the same row.
    athleteId: integer("athlete_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    uploadedByUserId: integer("uploaded_by_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "set null" }),
    kind: externalWaiverKindEnum("kind").notNull(),
    // Who issued it -- "Lincoln High School Athletics", "Dr Raman, Northside
    // Sports Medicine". Free text on purpose: there is no list of every school
    // and clinic, and a dropdown that does not contain yours is worse than a box.
    issuingOrganization: text("issuing_organization"),
    // Gated upload path (see media-url-signing.ts's GATED_UPLOAD_DIRS). A
    // signed participation waiver carries a minor's name, a guardian's
    // signature and often medical detail -- strictly more sensitive than the
    // form-check video sitting next to it, so it is never a public URL.
    fileUrl: text("file_url").notNull(),
    originalFilename: text("original_filename"),
    mimeType: text("mime_type"),
    sizeBytes: integer("size_bytes"),
    // When the document was signed and when it stops being current. Both
    // nullable: a scanned form does not always say, and an admin should record
    // what is on the page rather than guess.
    signedOn: text("signed_on"),
    expiresOn: text("expires_on"),
    reviewStatus: externalWaiverStatusEnum("review_status").notNull().default("pending_review"),
    reviewedByUserId: integer("reviewed_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    reviewedAt: timestamp("reviewed_at"),
    // Why it was rejected, shown back to whoever uploaded it. A rejection with
    // no reason just produces the same upload again.
    reviewNote: text("review_note"),
    // "ai" or "admin". Who made the call, kept because they are not the same
    // kind of evidence and a later reader must be able to tell them apart.
    reviewSource: text("review_source"),
    // What the model read off the page: the kind it thinks this is, whether it
    // found a signature and a date, the issuer, and its own confidence. Kept
    // alongside the file, as the record of how the decision was reached.
    aiVerdict: json("ai_verdict"),
    // THE FILE IS KEPT. Set only where one is deliberately destroyed.
    //
    // It used to be stamped on every decision, accept or reject, and the scan
    // deleted with it -- the reasoning being that "does a signed form exist,
    // for the right thing" is answered by the columns beside this one, so
    // holding a named minor's medical and guardian-signature detail afterwards
    // bought nothing and handed a copy to every future admin, backup and
    // breach. That reasoning is sound about exposure and wrong about what the
    // document is for. A release only covers anyone if it can be PRODUCED: an
    // accepted row saying a waiver was seen, with no waiver behind it, is not
    // evidence of anything on the day somebody asks. Scott's call, 2026-09-17:
    // "keep the file forever, it needs to always stay so the athlete and us are
    // always covered."
    //
    // So nothing routine purges a file now. This column stays for the rows
    // already stamped by the old behaviour -- whose files are genuinely gone
    // and must not be shown as openable -- and for a deliberate destruction:
    // an account deletion takes its documents with it, because the row
    // cascades away with the user and a file no row points at can never be
    // produced for anyone anyway.
    filePurgedAt: timestamp("file_purged_at"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => ({
    athleteIdx: index("external_waivers_athlete_idx").on(table.athleteId, table.createdAt),
    statusIdx: index("external_waivers_status_idx").on(table.reviewStatus, table.createdAt),
  }),
);
export type ExternalWaiver = typeof externalWaivers.$inferSelect;

// ---------- One-time admin views of a kept document ----------
//
// THE FILE IS KEPT FOREVER; BROWSING IT IS NOT A THING ANYONE CAN DO.
//
// Two decisions that look contradictory and are not. The file stays, because a
// release nobody can produce covers nobody -- an accepted row with no document
// behind it is not evidence on the day somebody asks. And an admin can never
// scroll a list of children's signed medical forms, because "we might need one
// of these some day" is not a reason to let anybody read all of them today.
//
// What reconciles them is that producing a document is a deliberate act with a
// name on it. An admin cannot list accepted documents at all. To open one they
// name the athlete, name the document, and say why; that grant opens the file
// exactly once and then is spent. Asking again is allowed and is a second row
// here -- the control is not that it is impossible twice, it is that it is
// never silent and never casual.
//
// Deliberately NOT a signed media URL. Those are shareable and re-usable for
// their whole lifetime, which is the property that makes them right for a
// coach re-watching a form check and wrong for this. The grant streams bytes
// through one route, once.
export const externalWaiverViewGrants = pgTable(
  "external_waiver_view_grants",
  {
    id: serial("id").primaryKey(),
    waiverId: integer("waiver_id")
      .notNull()
      .references(() => externalWaivers.id, { onDelete: "cascade" }),
    adminUserId: integer("admin_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    // Single-use secret. Hashed, on the same reasoning as every other token in
    // this schema: a leaked database should not hand somebody a working key.
    tokenHash: text("token_hash").notNull().unique(),
    // Why they need it, in their own words. Required -- a grant with no stated
    // purpose is exactly the casual look this exists to stop, and a reason
    // nobody ever reads still changes what people do before they type it.
    reason: text("reason").notNull(),
    // Short, because a grant is for opening a document now, not for keeping.
    expiresAt: timestamp("expires_at").notNull(),
    // Stamped the moment the bytes are served. A grant with this set is spent.
    usedAt: timestamp("used_at"),
    ipAddress: text("ip_address"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => ({
    waiverIdx: index("external_waiver_view_grants_waiver_idx").on(table.waiverId, table.createdAt),
    adminIdx: index("external_waiver_view_grants_admin_idx").on(table.adminUserId, table.createdAt),
  }),
);
export type ExternalWaiverViewGrant = typeof externalWaiverViewGrants.$inferSelect;

/** THE EVIDENCE THAT A SCHOOL SIGNED, CLICK BY CLICK.
 *
 * The paper loop -- download the PDF, print it, sign it, scan it, upload it, wait for a review --
 * still works and is still the fallback. This table is what makes it optional: a school's primary
 * coach fills in their side, types their name, and the agreement is signed in the app.
 *
 * A clickwrap is only worth anything if it can be PRODUCED later, and "produced" means four
 * things at once: WHO signed (name, title, and that they said they were authorized to bind the
 * institution), WHAT they signed (the sha256 of the exact rendered text, so a later edit to the
 * agreement constant cannot be passed off as what this school agreed to), WHEN, and FROM WHERE
 * (ip and user agent). The earlier institutional clickwrap failed on the second of those -- it
 * recorded that a button was pressed and nothing about the document behind it -- which is why it
 * was replaced by an upload in the first place.
 *
 * INSERT-ONLY, like consentRecords. Nothing edits or deletes a row here; a school that signs
 * again gets a new row and the old one stays, because which agreement was in force on a given
 * date is the question this table exists to answer. `waiverId` points at the generated signed PDF
 * filed as an accepted `external_waivers` row of kind `institutional_agreement` -- that row is
 * still what `getInstitutionalAgreementStatus` reads for `onFile`, so an in-app signature and an
 * uploaded paper copy are the same fact to everything downstream. Nullable and ON DELETE SET NULL:
 * if the file row is ever retired, the evidence of the signature must not go with it.
 */
export const institutionalAgreementSignatures = pgTable(
  "institutional_agreement_signatures",
  {
    id: serial("id").primaryKey(),
    coachUserId: integer("coach_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    waiverId: integer("waiver_id").references(() => externalWaivers.id, { onDelete: "set null" }),
    // The Institution's side of the agreement, exactly as it was typed into the form and exactly
    // as it appears in the rendered text.
    institutionName: text("institution_name").notNull(),
    address: text("address").notNull(),
    signerName: text("signer_name").notNull(),
    signerTitle: text("signer_title").notNull(),
    noticeEmail: text("notice_email").notNull(),
    // What they actually typed into the signature box. Kept separately from signerName even
    // though the route requires the two to match, because the record of an electronic signature
    // is the act, not the field it was checked against.
    typedSignature: text("typed_signature").notNull(),
    // sha256 of the rendered agreement text. The whole text is also snapshotted in the consent
    // record; this is the cheap comparison that says whether two signatures are of the same
    // document.
    agreementHash: text("agreement_hash").notNull(),
    // Forge's side, as it stood on the day. Environment-configured (see
    // institutional-agreement-routes.ts), so it changes the day somebody else signs for Forge and
    // the old rows must still say who signed then.
    forgeSignerName: text("forge_signer_name").notNull(),
    forgeSignerTitle: text("forge_signer_title").notNull(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    signedAt: timestamp("signed_at").notNull().defaultNow(),
  },
  (table) => ({
    coachIdx: index("institutional_agreement_signatures_coach_idx").on(
      table.coachUserId,
      table.signedAt,
    ),
  }),
);
export type InstitutionalAgreementSignature =
  typeof institutionalAgreementSignatures.$inferSelect;

// ---------- Email list (launch updates) ----------
// Addresses that asked to hear from Forge while sign-up is closed, and the mailings sent to
// them. NOT accounts: a row here knows nothing about a person but an address, which is the
// whole point of a "tell me when it opens" list. Nothing on the platform joins to it.
//
// Rules, each enforced in server/email-list.ts and proved by server/email-list.itest.ts:
// - Joining is idempotent and answers the same whether or not the address was already on the
//   list, so the public form cannot be used to check who is on it.
// - Every mailing carries an unsubscribe link keyed by the row's own token; the link opens a
//   page with a button, and only the POST acts (mail scanners fetch every link). A row is
//   never deleted by unsubscribing -- unsubscribed_at is set, so a re-join is the person's
//   choice and a repeat send can never reach a withdrawn address by accident.
// - A send goes only to rows with unsubscribed_at null, decided at send time, never from a
//   list the admin screen fetched earlier.
export const emailListSubscribers = pgTable(
  "email_list_subscribers",
  {
    id: serial("id").primaryKey(),
    // Lower-cased and trimmed before insert; the unique index is on this column.
    email: text("email").notNull(),
    // Where the form was: "signup" (the coming-soon card), "footer", or whatever a later surface
    // names itself. Descriptive only.
    source: text("source"),
    // The secret in the unsubscribe link. 32 random bytes, hex.
    unsubscribeToken: text("unsubscribe_token").notNull(),
    subscribedAt: timestamp("subscribed_at").notNull().defaultNow(),
    unsubscribedAt: timestamp("unsubscribed_at"),
  },
  (table) => ({
    emailIdx: uniqueIndex("email_list_subscribers_email_idx").on(table.email),
    tokenIdx: uniqueIndex("email_list_subscribers_token_idx").on(table.unsubscribeToken),
  }),
);
export type EmailListSubscriber = typeof emailListSubscribers.$inferSelect;

// One row per mailing, written before the first email leaves and updated as the send runs, so
// an admin can see a campaign that is still going out and one that stopped half way.
export const emailListCampaigns = pgTable("email_list_campaigns", {
  id: serial("id").primaryKey(),
  sentByUserId: integer("sent_by_user_id").references(() => users.id, { onDelete: "set null" }),
  // Who it went to. The public launch list ("launch_list") is the only audience now; a
  // "coaches_corner" mailing was the monthly Coaches Corner digest, deleted 2026-10-11, and a
  // row written by one is kept rather than erased -- it is the record that mail really left.
  // The audience is resolved when the send starts, never stored as a list.
  audience: text("audience").notNull().default("launch_list"),
  subject: text("subject").notNull(),
  // Plain text as typed; rendered to HTML at send time (paragraphs, line breaks, bare URLs).
  body: text("body").notNull(),
  recipientCount: integer("recipient_count").notNull().default(0),
  sentCount: integer("sent_count").notNull().default(0),
  failedCount: integer("failed_count").notNull().default(0),
  startedAt: timestamp("started_at").notNull().defaultNow(),
  finishedAt: timestamp("finished_at"),
});
export type EmailListCampaign = typeof emailListCampaigns.$inferSelect;

// ---------- Record access audit log ----------
// Immutable, insert-only log of a staff member (coach or admin) touching
// one specific athlete's video or biometric record -- the per-record
// counterpart to aggregateDataAccessLog above, which only ever covers
// bulk/aggregate views with no single athlete to name. Built for a lawyer
// (or an admin) to review, not as a claim that this covers every access
// path in the app yet: it's wired into the admin video-management page
// (list-viewed and delete events) and, via the /uploads streaming hook in
// routes.ts, into a coach/admin actually watching an athlete's form-check
// or skill-session video anywhere in the app -- see getRecordAccessAuditLog's
// own comment in storage.ts for the honest scope of what is and isn't
// instrumented, including the one real gap (iOS native's dropped session
// cookie) that hook can't close.
export const recordAccessActionEnum = pgEnum("record_access_action", [
  "viewed",
  "streamed",
  "downloaded",
  "exported",
  "deleted",
]);

export const recordAccessAuditLogs = pgTable(
  "record_access_audit_logs",
  {
    id: serial("id").primaryKey(),
    userId: integer("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    // Null for an action with no single athlete (e.g. loading the admin
    // video list, or a bulk delete sweep) -- see resourceType/detail for
    // what actually happened in that case.
    targetAthleteId: integer("target_athlete_id").references(() => users.id, { onDelete: "set null" }),
    actionType: recordAccessActionEnum("action_type").notNull(),
    resourceType: text("resource_type").notNull(),
    resourceId: text("resource_id"),
    // Free text, e.g. a bulk action's cutoff/count -- not the same as
    // justification below, which is specifically "why did a human do this."
    detail: text("detail"),
    justification: text("justification"),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => ({
    targetIdx: index("record_access_audit_logs_target_idx").on(table.targetAthleteId, table.createdAt),
    userIdx: index("record_access_audit_logs_user_idx").on(table.userId, table.createdAt),
  }),
);
export type RecordAccessAuditLog = typeof recordAccessAuditLogs.$inferSelect;

// ---------- System health events ----------
// Failures the admin dashboard shows without anyone reading a log stream.
//
// Sentry already receives every one of these, but Sentry only helps if its
// DSN was pasted into the Render dashboard and someone is reading the
// alerts. This table exists so "is anything broken" has an answer inside
// Forge itself, on the same page as the green badges, for an operator who
// is not an on-call engineer with an inbox rule.
//
// Rows are folded by `fingerprint` rather than appended: a mail provider
// rejecting every send for six hours is one row with a count, not six
// hundred rows that push everything else off the page. firstSeenAt keeps
// "since when", lastSeenAt drives the recency window the badges read.
//
// Deliberately not an audit log. Nothing here is a compliance record, and
// the retention sweep below is free to drop old rows -- record_access_audit_logs
// is the table with obligations attached.
export const systemEventSeverityEnum = pgEnum("system_event_severity", ["warning", "error"]);

export const systemEvents = pgTable(
  "system_events",
  {
    id: serial("id").primaryKey(),
    // Which badge this belongs to: "ai", "email", "webPush", "apns",
    // "usdaFoodLookup", "database", "storage", "billing", or a job name.
    // A source with no badge still shows in the recent-problems list.
    source: text("source").notNull(),
    severity: systemEventSeverityEnum("severity").notNull(),
    // Written for the person reading the dashboard, not the stack trace.
    message: text("message").notNull(),
    detail: text("detail"),
    // Stable identity for folding repeats -- source plus a normalized
    // message, hashed by the caller.
    fingerprint: text("fingerprint").notNull(),
    count: integer("count").notNull().default(1),
    firstSeenAt: timestamp("first_seen_at").notNull().defaultNow(),
    lastSeenAt: timestamp("last_seen_at").notNull().defaultNow(),
    // Set when an admin dismisses it, or when the same source later
    // succeeds -- a badge goes back to green on a real success, never on a
    // timer alone.
    clearedAt: timestamp("cleared_at"),
  },
  (table) => ({
    fingerprintIdx: uniqueIndex("system_events_fingerprint_idx").on(table.fingerprint),
    recentIdx: index("system_events_recent_idx").on(table.lastSeenAt),
    sourceIdx: index("system_events_source_idx").on(table.source, table.lastSeenAt),
  }),
);
export type SystemEvent = typeof systemEvents.$inferSelect;

// ---------- Scheduled job runs ----------
// One row per attempt of each nightly sweep (see job-lock.ts). Before this,
// a job's entire record of having happened was a console.log line, which
// meant "did the video retention purge run last night" had no answer at all
// once the log stream had rolled over.
//
// The failure this exists to make visible is specifically a SILENT one. The
// jobs fail closed on purpose -- a sweep that cannot take its advisory lock
// or reach the database declines to run rather than risk a double purge --
// and a decline leaves no trace anywhere. That is the right behaviour and
// the wrong amount of evidence: two of these jobs permanently delete minor
// athletes' footage on a compliance-driven schedule, so a job quietly not
// running for a month is a policy problem, not just an ops one.
//
// `outcome` mirrors JobOutcome in job-lock.ts. `detail` holds the counts
// the job used to only print (purged, warned, eligible), so the dashboard
// can show that a run did something rather than merely that it happened.
export const jobRunOutcomeEnum = pgEnum("job_run_outcome", [
  "ran",
  "failed",
  "skipped_locked",
  "skipped_unavailable",
]);

export const jobRuns = pgTable(
  "job_runs",
  {
    id: serial("id").primaryKey(),
    jobName: text("job_name").notNull(),
    outcome: jobRunOutcomeEnum("outcome").notNull(),
    startedAt: timestamp("started_at").notNull(),
    finishedAt: timestamp("finished_at").notNull().defaultNow(),
    durationMs: integer("duration_ms").notNull(),
    // Whatever the job counted, as JSON text -- deliberately not a column
    // per metric, since each sweep counts different things and a new job
    // should not need a migration to report what it did.
    detail: text("detail"),
    error: text("error"),
  },
  (table) => ({
    jobIdx: index("job_runs_job_idx").on(table.jobName, table.startedAt),
    startedIdx: index("job_runs_started_idx").on(table.startedAt),
  }),
);
export type JobRun = typeof jobRuns.$inferSelect;

// ---------- Notification delivery counters ----------
// Daily attempted/delivered tallies per channel, so the dashboard can say
// "push has failed for every athlete since 2am" instead of only "a VAPID
// key is configured".
//
// Bucketed by day rather than one row per notification: this is a health
// signal, not an audit trail, and an append-per-send table would grow
// without bound to answer a question that only needs a ratio. Nothing here
// identifies a user -- deliberately, since the population being counted is
// mostly minors and a per-recipient delivery log is a privacy liability
// that buys nothing the ratio does not already give.
export const notificationDeliveryDaily = pgTable(
  "notification_delivery_daily",
  {
    id: serial("id").primaryKey(),
    // "push" (Web Push), "apns" (native iOS push), or "email". Three channels,
    // not two: web and native push have separate keys, separate failure modes
    // (an expired browser subscription vs. a revoked device token) and separate
    // badges on the admin dashboard, and folding them into one "push" row meant
    // either one's outage was reported under the other's name.
    channel: text("channel").notNull(),
    day: date("day").notNull(),
    // Attempted counts only sends where the channel was actually available
    // to try; a deployment with no keys configured records nothing at all,
    // so an unconfigured channel never looks like a failing one.
    attempted: integer("attempted").notNull().default(0),
    delivered: integer("delivered").notNull().default(0),
  },
  (table) => ({
    channelDayIdx: uniqueIndex("notification_delivery_daily_channel_day_idx").on(
      table.channel,
      table.day,
    ),
  }),
);
export type NotificationDeliveryDaily = typeof notificationDeliveryDaily.$inferSelect;

// ---------- AI usage and spend ----------
//
// What every Claude call in the app costs, rolled up by day, feature and
// model. Written from the single choke point in ai.ts, so a feature cannot
// spend money without appearing here.
//
// Rolled up rather than one row per call, for the same reason
// notificationDeliveryDaily is: the question is always "what is this
// feature costing us" and never "what did request 4,812,003 cost". A row
// per call on a platform making thousands a day is a table nobody queries
// and a bill nobody reads.
//
// Token counts are stored, not dollars. Prices change, and a stored dollar
// figure computed under last year's rates is worse than no figure because
// it looks authoritative. server/ai-usage.ts holds the rate table and does
// the multiplication at read time.
export const aiUsageDaily = pgTable(
  "ai_usage_daily",
  {
    id: serial("id").primaryKey(),
    day: date("day").notNull(),
    // Which part of the app spent this -- "nutrition-answer",
    // "pdf-transcription", "program-draft". Set at the call site; calls that
    // do not name one land under "unattributed", which is itself a finding.
    feature: text("feature").notNull(),
    model: text("model").notNull(),
    calls: integer("calls").notNull().default(0),
    inputTokens: bigint("input_tokens", { mode: "number" }).notNull().default(0),
    outputTokens: bigint("output_tokens", { mode: "number" }).notNull().default(0),
    // Kept apart from inputTokens because they are priced differently: a
    // cache read is roughly a tenth of the input rate and a cache write
    // slightly more than full. Folding them together would make caching look
    // like it did nothing.
    cacheReadTokens: bigint("cache_read_tokens", { mode: "number" }).notNull().default(0),
    cacheWriteTokens: bigint("cache_write_tokens", { mode: "number" }).notNull().default(0),
  },
  (table) => ({
    dayFeatureModelIdx: uniqueIndex("ai_usage_daily_day_feature_model_idx").on(
      table.day,
      table.feature,
      table.model,
    ),
    dayIdx: index("ai_usage_daily_day_idx").on(table.day),
  }),
);
export type AiUsageDaily = typeof aiUsageDaily.$inferSelect;

// What each account's AI calls cost this calendar month (UTC), for the monthly ceiling in
// server/ai-monthly-cap.ts. Dollars rather than tokens, unlike ai_usage_daily above, because this
// is a budget and a budget has to be one number it can be compared against; it is priced at the
// rates in server/ai-usage.ts when each call returns, and a rate change only moves the months after.
export const aiAccountSpendMonthly = pgTable(
  "ai_account_spend_monthly",
  {
    userId: integer("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    // "2026-11"
    month: text("month").notNull(),
    // Millionths of a dollar, so a Haiku call worth a tenth of a cent still adds up.
    usdMicro: bigint("usd_micro", { mode: "number" }).notNull().default(0),
    calls: integer("calls").notNull().default(0),
  },
  (table) => ({
    userMonthUnique: uniqueIndex("ai_account_spend_monthly_user_month_unique").on(table.userId, table.month),
  }),
);

// ---------- Cohort norms ----------
//
// Distributions per sport, position, age band and sex, recomputed nightly
// from the athletes actually on the platform. See shared/cohort-norms.ts for
// the floor and the widening rules, and server/cohort-norms.ts for why the
// table is rebuilt from scratch rather than updated in place.
//
// Rebuilt wholesale every night, so nothing here is a durable record and
// nothing references it. That is what lets an athlete change cohorts on
// their birthday with no migration and no bookkeeping.
export const cohortNorms = pgTable(
  "cohort_norms",
  {
    id: serial("id").primaryKey(),
    // Null means "any" on that dimension, which is how the widened cohorts
    // are stored alongside the specific ones.
    sport: text("sport"),
    position: text("position"),
    ageBand: text("age_band"),
    gender: text("gender"),
    metric: text("metric").notNull(),
    unit: text("unit").notNull(),
    n: integer("n").notNull(),
    p10: real("p10").notNull(),
    p25: real("p25").notNull(),
    p50: real("p50").notNull(),
    p75: real("p75").notNull(),
    p90: real("p90").notNull(),
    computedAt: timestamp("computed_at").notNull().defaultNow(),
  },
  (table) => ({
    lookupIdx: index("cohort_norms_lookup_idx").on(
      table.sport,
      table.position,
      table.ageBand,
      table.gender,
    ),
  }),
);
export type CohortNorm = typeof cohortNorms.$inferSelect;

// ---------- Research export log ----------
// One row per dataset extract generated, written before the PDF is sent.
//
// This answers a question that only ever gets asked under pressure: "what
// exactly did we send them, and when?" A PDF in someone's inbox is not a
// record Forge can search, and a year later the cohort description will be
// the only thing that explains what a given file contains.
//
// It is also the honest substitute for a query budget. Suppression stops
// any single extract from describing too few people, but a series of
// overlapping extracts can still be differenced against each other. Nothing
// here prevents that; what it does is make it visible afterwards, which is
// worth more than nothing and is the accountability an operator can
// actually act on.
export const researchExports = pgTable(
  "research_exports",
  {
    id: serial("id").primaryKey(),
    adminId: integer("admin_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    // The operator's own words, as typed.
    cohortDescription: text("cohort_description").notNull(),
    // The parsed filters, as JSON text, so a later reader can reproduce the
    // extract rather than guess at what "17 year old football" resolved to.
    filtersJson: text("filters_json").notNull(),
    cohortSize: integer("cohort_size").notNull(),
    // How many athletes in that cohort had given research consent, which is
    // the number the extract was actually built from.
    consentedCount: integer("consented_count").notNull(),
    // Who it was prepared for, when the operator says.
    recipient: text("recipient"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => ({
    adminIdx: index("research_exports_admin_idx").on(table.adminId, table.createdAt),
    createdIdx: index("research_exports_created_idx").on(table.createdAt),
  }),
);
export type ResearchExport = typeof researchExports.$inferSelect;

// ---------- Knowledge source documents ----------
// A PDF or set of photographed pages an admin uploaded to teach the AI,
// plus the passages extracted from it.
//
// Two tables rather than one because they answer different questions. The
// document is what an admin manages: uploaded it, can see what it is, can
// delete it and take every passage with it. The passages are what retrieval
// searches, and they are worthless without the page number that lets a
// coach check the claim against the actual book.
//
// The file itself stays on the mounted disk beside uploaded video, not in
// the database -- a 50MB book in a row is a 50MB row -- and the extracted
// text is kept so re-chunking later never needs the admin to upload again.
export const knowledgeSourceStatusEnum = pgEnum("knowledge_source_status", [
  "extracting",
  "ready",
  "failed",
  // Text extraction found nothing, which in practice means scanned pages.
  // A state rather than an error: the pages can still be read visually, and
  // the admin is offered that rather than told it failed.
  "needs_vision",
  // A vision transcription pass is running over the pages right now. Its own
  // state because it is long -- a 400-page scan is 400 model calls -- and an
  // admin watching the list needs to see progress rather than a source that
  // sits at "needs_vision" for an hour and then changes without explanation.
  "transcribing",
]);

export const knowledgeSources = pgTable(
  "knowledge_sources",
  {
    id: serial("id").primaryKey(),
    uploadedByUserId: integer("uploaded_by_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    // Free text: "CSCS Volume 4", "Coach Rivera's hitting pamphlet".
    citation: text("citation"),
    filePath: text("file_path"),
    // sha256 of the bytes. Unique, so the same book cannot be ingested
    // twice -- doubling every passage would also manufacture a contradiction
    // between a document and itself.
    fileHash: text("file_hash").notNull(),
    pageCount: integer("page_count"),
    status: knowledgeSourceStatusEnum("status").notNull().default("extracting"),
    statusDetail: text("status_detail"),
    // Which AI domains may retrieve from this source. Same closed list the
    // assistants use; a source can serve several.
    domains: text("domains").array().notNull().default([]),
    // What Forge is allowed to do with this source, in the uploader's own
    // words -- "purchased copy, internal use only", "licensed for
    // redistribution", "public domain".
    //
    // Free text rather than an enum on purpose: the real answers are the
    // terms of a specific licence, and a dropdown would force a librarian's
    // judgement into four boxes that do not fit it. Nothing computes on this
    // field; a person reads it. What it is for is the moment somebody asks
    // whether a passage from a copyrighted textbook may be quoted to a
    // paying customer's coach, or included in something sold to an outside
    // party -- a question with no answer at all today.
    licenceNote: text("licence_note"),
    // WHETHER FORGE MAY WRITE PAID CONTENT FROM THIS SOURCE. Counsel, 2026-10-03
    // (docs/legal-open-questions.md, question 12): a purchased textbook may not feed a chat
    // or a drafted lesson sold to subscribers without an express licence from the publisher
    // that permits it. False by default; an admin ticks it only with that licence in hand (and
    // writes what it is in licenceNote). The library draft and the citation pass read only
    // sources with this true. Forge's own material is ticked at upload.
    derivedContentLicensed: boolean("derived_content_licensed").notNull().default(false),
    // How far a vision transcription pass has got, as a page number.
    //
    // Written after every batch of pages, so a restart, a redeploy or a
    // crash resumes from here instead of starting over. The first build
    // accumulated every page in memory and wrote them only at the end,
    // which meant a failure at page 390 of 400 lost the whole run and
    // charged for it twice. On a host that redeploys, that is not a rare
    // case.
    transcribedThroughPage: integer("transcribed_through_page"),
    // When the running pass last showed signs of life. A process that dies
    // mid-run cannot clear its own status, so without this a crashed source
    // sits at "transcribing" forever and the guard against starting a second
    // pass blocks the resume it exists to protect. Staleness is the only
    // evidence available that nobody is still working.
    transcribeHeartbeatAt: timestamp("transcribe_heartbeat_at"),
    // How far the current long job has got, and how far it has to go.
    //
    // Generic across both slow phases -- filing passages after a text
    // extract, and reading pages on a scan -- because from the admin's side
    // they are the same question: is this moving, and how much is left.
    // statusDetail says which phase in words; these two make a bar.
    //
    // Null when nothing is running. A count rather than a percentage so the
    // screen can show "1,240 of 1,800", which tells somebody watching a long
    // ingest far more than "68%".
    progressDone: integer("progress_done"),
    progressTotal: integer("progress_total"),
    // The page range the admin asked for, when they asked for one. Null
    // means the whole document. Kept so a resumed run knows where to stop,
    // and so the list can say what was actually read.
    transcribeFromPage: integer("transcribe_from_page"),
    transcribeToPage: integer("transcribe_to_page"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => ({
    hashIdx: uniqueIndex("knowledge_sources_hash_idx").on(table.fileHash),
    uploaderIdx: index("knowledge_sources_uploader_idx").on(table.uploadedByUserId),
  }),
);
export type KnowledgeSource = typeof knowledgeSources.$inferSelect;

export const knowledgePassages = pgTable(
  "knowledge_passages",
  {
    id: serial("id").primaryKey(),
    sourceId: integer("source_id")
      .notNull()
      // Deleting a source takes its passages with it. That is the one clean
      // undo for a bad ingest or a licence that lapsed.
      .references(() => knowledgeSources.id, { onDelete: "cascade" }),
    // Position in the document, so passages can be read back in order.
    ordinal: integer("ordinal").notNull(),
    pageNumber: integer("page_number").notNull(),
    endPageNumber: integer("end_page_number").notNull(),
    text: text("text").notNull(),
    // True when this text came from reading an image rather than extracting
    // it. Vision transcription is very good and not perfect, especially with
    // numbers, and a misread "3-5 sets" would otherwise surface later as a
    // fake contradiction against a correctly-read source. Marking it lets
    // the contradiction queue say "check the photo" instead.
    fromVision: boolean("from_vision").notNull().default(false),
    // What this passage is actually about, from the same closed domain list
    // the sources carry.
    //
    // Per PASSAGE, not per source, and that distinction is the whole reason
    // this column exists. A strength and conditioning textbook has a
    // nutrition chapter in it. Tagged only at the source level, the choice
    // is between hiding that chapter from the nutrition assistant or
    // handing it every page of bar-path material as well. Neither is right,
    // and the first real book anyone uploads is exactly that book.
    //
    // Retrieval filters on this where it is set and falls back to the
    // source's domains where it is not, so passages ingested before this
    // existed keep working.
    topics: text("topics").array().notNull().default([]),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => ({
    sourceIdx: index("knowledge_passages_source_idx").on(table.sourceId, table.ordinal),
  }),
);
export type KnowledgePassage = typeof knowledgePassages.$inferSelect;

// ---------- Knowledge conflicts ----------
// Two pieces of ingested guidance that disagree, held for an admin to rule
// on rather than resolved automatically.
//
// The whole point is that nothing silently picks a winner. A textbook and a
// newer sport-specific source can both be right, in different circumstances,
// and the resolution that matters most is neither "prefer this one" nor
// "prefer that one" but "the new one wins FOR BASEBALL ATHLETES and the book
// holds everywhere else". That is `scoped`, and it is stored as structured
// conditions rather than a note, because a sentence in prose cannot be
// applied mechanically at retrieval time or audited later.
export const knowledgeConflictStatusEnum = pgEnum("knowledge_conflict_status", [
  "open",
  "prefer_new",
  "prefer_existing",
  "scoped",
  // Not actually a conflict. Remembered so the same pair is never raised
  // again -- an admin asked once should not be asked every ingest.
  "dismissed",
]);

export const knowledgeConflicts = pgTable(
  "knowledge_conflicts",
  {
    id: serial("id").primaryKey(),
    passageId: integer("passage_id")
      .notNull()
      .references(() => knowledgePassages.id, { onDelete: "cascade" }),
    otherPassageId: integer("other_passage_id").references(() => knowledgePassages.id, {
      onDelete: "cascade",
    }),
    // Written for the admin who has to rule on it, in plain language.
    summary: text("summary").notNull(),
    status: knowledgeConflictStatusEnum("status").notNull().default("open"),
    // The admin's own words for why. Surfaced with the winning passage so a
    // coach asking "why this?" gets the actual reasoning.
    resolutionReason: text("resolution_reason"),
    // For a scoped resolution: the conditions under which the new source
    // wins, as JSON ({"sports":["Baseball"]}).
    scopeJson: text("scope_json"),
    // Stable identity for the pair, so the same disagreement is raised once.
    fingerprint: text("fingerprint").notNull(),
    resolvedByUserId: integer("resolved_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    resolvedAt: timestamp("resolved_at"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => ({
    fingerprintIdx: uniqueIndex("knowledge_conflicts_fingerprint_idx").on(table.fingerprint),
    statusIdx: index("knowledge_conflicts_status_idx").on(table.status, table.createdAt),
  }),
);
export type KnowledgeConflict = typeof knowledgeConflicts.$inferSelect;

// ---------- Uploaded file ownership ----------
// One row per file created by any of the raw upload routes that hand a
// bare, unsigned /uploads/... path straight back to the client for reuse
// elsewhere (annotations, skill-video, form-video -- see each route's own
// "skipMediaSign" comment in routes.ts). Everywhere else in this app that
// accepts a client-supplied gated video/image URL (comments, workout-set
// submission, skill-session-log submission, the deferred-upload-reattach
// flow) was trusting that string outright: nothing stopped a request from
// naming a DIFFERENT user's already-uploaded path, and the global signed-
// URL re-signer (media-url-signing.ts) would happily mint a fresh, working
// signature for it on the next response, bypassing the entire point of
// gating that content behind a signature -- real exploitability was low
// (paths are random UUIDs, never shown to anyone but the uploader), but it
// was still a real hole. This table is what closes it: every gated-path
// write path now verifies the path exists here AND was uploaded by the
// same user submitting it, via storage.assertUploadedFileOwnedBy.
export const uploadedFiles = pgTable(
  "uploaded_files",
  {
    id: serial("id").primaryKey(),
    path: text("path").notNull().unique(),
    uploadedBy: integer("uploaded_by")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    // WHEN FORGE ITSELF REMOVED THE FILE.
    //
    // This ledger is insert-only -- nothing has ever deleted a row from it -- while files get
    // removed deliberately all the time: the retention purge, an account deletion, an athlete
    // removing a clip, a video purged while its metrics are kept. Every one of those left a row
    // behind with no file under it, and the admin reconciliation counted it as MISSING.
    //
    // So the card meant to answer "is the disk eating files" could not: 84 of the newest 100
    // rows read as lost on 2026-09-23, which is roughly what months of ordinary purging looks
    // like. A red number that is red in normal operation is worse than no number, because the
    // day it means something nobody will believe it.
    //
    // Stamped by deleteUploadedFile, so a removal cannot be made without recording it. NULL
    // means Forge never removed this file -- and a NULL row whose file is gone is the only kind
    // of loss worth an alarm.
    deletedAt: timestamp("deleted_at"),
  },
  (table) => ({
    uploadedByIdx: index("uploaded_files_uploaded_by_idx").on(table.uploadedBy),
  }),
);

// A form-check clip that uploaded fine but could not be linked to the set it was filmed for
// (see attachVideoToLoggedSet, and UNATTACHED_VIDEO_CAUSES for the ways that happens). Until
// 2026-09-20 the only record of such a clip was a twenty-entry localStorage list on the device
// that filmed it, which no screen surfaced, and which the coach could never see. This row is
// written by the attach route the moment an attach fails, so the athlete's Video Bank can offer
// to link the clip by hand and the coach's athlete page can say a clip is waiting.
//
// A row is RESOLVED, never deleted: resolvedHow says whether the athlete linked it or dismissed
// it, and the file itself is untouched either way -- dismissing a clip keeps the upload, it
// only stops asking about it. The intended target (assignment/day/date/exercise/set) is kept
// so the manual picker can start on the right day.
/**
 * WHAT A PERSON DECIDED ABOUT ONE PROPOSED DEMO VIDEO.
 *
 * The matcher sorts matches into two tiers: Tier A is certain enough to apply unattended, Tier B
 * is a match nothing is WRONG with that nobody has confirmed -- an unrecognised word, an assumed
 * piece of equipment, a channel nobody has watched. Tier B is where the recall lives, and the
 * only thing that turns it into coverage is somebody looking.
 *
 * INSERT-ONLY, LATEST WINS. A decision records what a person thought at a moment, not a current
 * setting: changing your mind writes a second row rather than editing the first. That makes the
 * table a training signal as well as a gate -- an unknown word that keeps appearing in ACCEPTED
 * titles belongs in the filler list, and one that keeps appearing in REJECTED titles is a
 * modifier the library has no name for. Deleting the loser would delete half that evidence.
 *
 * A REJECTION IS PERMANENT FOR THAT PAIR. The point of rejecting is never to be shown it again;
 * a run that re-proposed a video somebody turned down would make the queue unfinishable.
 */
export const exerciseVideoReviews = pgTable(
  "exercise_video_reviews",
  {
    id: serial("id").primaryKey(),
    exerciseId: integer("exercise_id")
      .notNull()
      .references(() => exercises.id, { onDelete: "cascade" }),
    videoId: text("video_id").notNull(),
    channel: text("channel").notNull(),
    title: text("title").notNull(),
    durationSeconds: integer("duration_seconds"),
    /** accept | reject. A skip is deliberately NOT stored -- see the queue route. */
    decision: text("decision").notNull(),
    /** The words the matcher could not place in this title -- what the vocabulary suggestions
     *  are computed from. */
    unknownTokens: json("unknown_tokens").$type<string[]>(),
    reviewedBy: integer("reviewed_by").references(() => users.id, { onDelete: "set null" }),
    reviewedAt: timestamp("reviewed_at").notNull().defaultNow(),
  },
  (table) => ({
    pairIdx: index("exercise_video_reviews_pair_idx").on(table.exerciseId, table.videoId),
    channelIdx: index("exercise_video_reviews_channel_idx").on(table.channel),
  }),
);

export const exerciseVideoReviewDecisions = ["accept", "reject"] as const;
export type ExerciseVideoReviewDecision = (typeof exerciseVideoReviewDecisions)[number];

export const unattachedVideoUploads = pgTable(
  "unattached_video_uploads",
  {
    id: serial("id").primaryKey(),
    athleteId: integer("athlete_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    videoUrl: text("video_url").notNull(),
    label: text("label"),
    assignmentId: integer("assignment_id"),
    programDayId: integer("program_day_id"),
    date: text("date"),
    programExerciseId: integer("program_exercise_id"),
    setNumber: integer("set_number"),
    // Which of UNATTACHED_VIDEO_CAUSES declined it, and which of VIDEO_ATTACH_REASONS the
    // client gave for the attempt. Both text rather than enums so a new value is a code
    // change, not a migration.
    cause: text("cause").notNull(),
    attachReason: text("attach_reason"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    resolvedAt: timestamp("resolved_at"),
    resolvedHow: text("resolved_how"),
  },
  (table) => ({
    athleteOpenIdx: index("unattached_video_uploads_athlete_open_idx")
      .on(table.athleteId)
      .where(sql`${table.resolvedAt} is null`),
    // One open row per clip: a flush that fails twice on the same url must not list it twice.
    videoUrlIdx: uniqueIndex("unattached_video_uploads_video_url_idx").on(table.videoUrl),
  }),
);
export type UnattachedVideoUpload = typeof unattachedVideoUploads.$inferSelect;

// ---------- Problem reports ----------
// A coach/athlete tapping "Report a problem" from the account menu -- free
// text plus an optional screenshot, reviewed by an admin. Deliberately
// simple (no status/priority workflow): this is a lightweight inbox, not a
// ticketing system. The screenshot can easily contain the same PII a video
// can (an athlete's page, a roster view), so its imageUrl is gated through
// the same signed-URL scheme as athlete video (see media-url-signing.ts's
// GATED_UPLOAD_DIRS) rather than left as a plain public file.
export const problemReports = pgTable(
  "problem_reports",
  {
    id: serial("id").primaryKey(),
    userId: integer("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    message: text("message").notNull(),
    imageUrl: text("image_url"),
    // Which page they were on when they reported it -- free text from the
    // client's own route (e.g. "/coach/roster/42"), just a debugging aid.
    path: text("path"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    // A REPORT LEAVES THE INBOX WHEN AN ADMIN SAYS SO, NOT WHEN IT GETS OLD.
    //
    // There was no way to mark one dealt with, so the inbox was a list that only ever grew and
    // gave no signal about which entries had been read. An admin clears each one deliberately;
    // nothing ages out on its own, and the row is kept rather than deleted so a cleared report
    // can still be found.
    resolvedAt: timestamp("resolved_at"),
    resolvedBy: integer("resolved_by").references(() => users.id, { onDelete: "set null" }),
  },
  (table) => ({
    createdIdx: index("problem_reports_created_idx").on(table.createdAt),
    resolvedIdx: index("problem_reports_resolved_idx").on(table.resolvedAt),
  }),
);
export type ProblemReport = typeof problemReports.$inferSelect;

export const createProblemReportSchema = z.object({
  message: z.string().trim().min(1, "Describe the problem").max(2000),
  path: z.string().trim().max(300).optional(),
});

// ---------- Sessions (see who's logged in / log out other devices) ----------
// One row per login/signup, web or native -- available to every role, not
// just coach/admin (unlike MFA), since this is a general account-security
// feature anyone benefits from. "web" and "native" are revoked
// differently (see storage.revokeSession's own comment): a web row's
// webSessionId points at connect-pg-simple's own "session" table, and
// deleting that row IS the actual logout -- webSessionId here just lets
// the UI list/target it. A native row has no separate backing store; its
// own revokedAt below is the real, sole revocation mechanism, checked
// directly by auth.ts's attachNativeTokenAuth on every native request
// (the reason the previously-stateless, unrevocable native Bearer token
// now carries this row's id in its signed payload -- see
// auth.ts's signNativeToken).
export const sessionKindEnum = pgEnum("session_kind", ["web", "native"]);

export const userSessions = pgTable(
  "user_sessions",
  {
    id: serial("id").primaryKey(),
    userId: integer("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    kind: sessionKindEnum("kind").notNull(),
    webSessionId: text("web_session_id"),
    deviceLabel: text("device_label"),
    ipAddress: text("ip_address"),
    // Best-effort, IP-based, approximate -- see resolveLocation in
    // session-tracking.ts. Resolved asynchronously right after login
    // (never blocks the login response on an external geolocation
    // lookup); stays null until that resolves, and stays null forever if
    // it fails or the IP is private/unresolvable.
    location: text("location"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    lastSeenAt: timestamp("last_seen_at").notNull().defaultNow(),
    revokedAt: timestamp("revoked_at"),
  },
  (table) => ({
    userIdx: index("user_sessions_user_idx").on(table.userId),
  }),
);
export type UserSession = typeof userSessions.$inferSelect;

// ---------- Trusted devices and new-device approval ----------
// A sign-in from a device this account has never used has to be approved
// from the account's email before it gets a session (server/trusted-devices.ts
// owns the rule; auth.ts's login route asks it). Every role, every device;
// Scott, 2026-09-19: "if we notice a device that is not trusted, then have
// the app send a message saying we don't recognize this device ... if they
// deny it have them be guided to a new password screen because obviously
// they were hacked."
//
// The device is identified by an id the CLIENT generates once and keeps
// (client/src/lib/device-id.ts) -- never by User-Agent, which every phone
// of the same model shares. Only the sha256 of that id is stored, same as
// the password-reset tokens, so a dump of this table trusts nobody.
export const trustedDevices = pgTable(
  "trusted_devices",
  {
    id: serial("id").primaryKey(),
    userId: integer("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    deviceIdHash: text("device_id_hash").notNull(),
    deviceLabel: text("device_label"),
    ipAddress: text("ip_address"),
    location: text("location"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    // Trust lasts TRUSTED_DEVICE_TTL_MS from here, and every sign-in on the
    // device moves it forward -- the same resetting-timer rule the session
    // cookie follows.
    lastUsedAt: timestamp("last_used_at").notNull().defaultNow(),
    revokedAt: timestamp("revoked_at"),
  },
  (table) => ({
    userIdx: index("trusted_devices_user_idx").on(table.userId),
  }),
);
export type TrustedDevice = typeof trustedDevices.$inferSelect;

// One row per sign-in attempt from an unrecognised device. Two tokens, both
// hashed: the ACTION token goes in the email and is the only thing that can
// approve or deny; the POLL token goes back to the waiting device and can
// only ask "has it been decided yet?" and then claim the session once it
// has. Neither is any use to the other side.
export const deviceApprovals = pgTable(
  "device_approvals",
  {
    id: serial("id").primaryKey(),
    userId: integer("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    deviceIdHash: text("device_id_hash").notNull(),
    deviceLabel: text("device_label"),
    ipAddress: text("ip_address"),
    location: text("location"),
    actionTokenHash: text("action_token_hash").notNull(),
    pollTokenHash: text("poll_token_hash").notNull(),
    // pending | approved | denied. Expiry is a time, not a status, so a
    // row never has to be swept to become invalid.
    status: text("status").notNull().default("pending"),
    expiresAt: timestamp("expires_at").notNull(),
    decidedAt: timestamp("decided_at"),
    // Set when the waiting device claims its session, so an approval is
    // spent exactly once.
    consumedAt: timestamp("consumed_at"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => ({
    userIdx: index("device_approvals_user_idx").on(table.userId),
    actionIdx: index("device_approvals_action_idx").on(table.actionTokenHash),
    pollIdx: index("device_approvals_poll_idx").on(table.pollTokenHash),
  }),
);
export type DeviceApproval = typeof deviceApprovals.$inferSelect;

// ---------- Legal documents (draft, admin-editable) ----------
// A real Terms of Service and Privacy Policy, kept separate from
// legalAgreement above -- that table is specifically the short clickwrap
// text a new signup must accept, and is already live/enforced. These are
// fuller reference documents for editing, printing, and emailing (see the
// admin Documents tab) -- not wired into the signup flow, and not enforced
// against current beta accounts. Seeded once with real starting draft text
// (see server/seed.ts) via onConflictDoNothing, so re-seeding never
// clobbers an admin's edits.
export const legalDocumentTypeEnum = pgEnum("legal_document_type", [
  "terms_of_service",
  "privacy_policy",
  "biometric_waiver",
  "parental_notice",
  "institutional_agreement",
  // The app's end-user licence. Distinct from terms_of_service: the Terms
  // govern the Forge SERVICE (accounts, coaching, data), the EULA governs the
  // SOFTWARE licence and carries the clauses Apple requires of any app that
  // replaces the standard licence with its own -- Apple as a third-party
  // beneficiary of it, and Apple disclaiming maintenance and warranty.
  "eula",
  // The assumption-of-risk release. Forge's only document that asks somebody to
  // give up a right, rather than granting a licence or taking a consent.
  "assumption_of_risk",
  // The AI features specifically -- program generation, form-check feedback, the
  // coaching assistant. A SUPPLEMENT to the signup agreement, not a rival: its own
  // "Service" definition is the AI features and it points platform use back at that
  // agreement, which is what keeps its entire-agreement clause narrow. It carries the
  // indemnification, warranty disclaimer and liability cap the signup agreement does
  // not have as standalone text.
  "ai_terms_of_use",
]);

/** The document types, derived so a new one cannot be added to the enum above
 * and silently missed by a hand-written union somewhere else. */
export type LegalDocumentType = (typeof legalDocumentTypeEnum.enumValues)[number];

export const legalDocuments = pgTable("legal_documents", {
  id: serial("id").primaryKey(),
  docType: legalDocumentTypeEnum("doc_type").notNull().unique(),
  content: text("content").notNull().default(""),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});
export type LegalDocument = typeof legalDocuments.$inferSelect;

export const updateLegalDocumentSchema = z.object({
  content: z.string().trim().min(1).max(50000),
});
export type UpdateLegalDocumentInput = z.infer<typeof updateLegalDocumentSchema>;

export const emailLegalDocumentSchema = z.object({
  to: z.string().trim().email(),
});

// Audit trail for the platform-wide aggregate athlete data view (admin-only)
// -- the first place admin can see every athlete's data across every
// coach's roster, not just programs/classes admin owns itself, so who
// looked and when is worth keeping a record of even though nothing here
// restricts what they can see.
export const aggregateDataAccessLog = pgTable("aggregate_data_access_log", {
  id: serial("id").primaryKey(),
  adminId: integer("admin_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  viewedAt: timestamp("viewed_at").notNull().defaultNow(),
  // WHAT WAS ASKED, WHY, AND FOR WHOM.
  //
  // The log was a bare (who, when) pair, which answers "was this looked at" and nothing else.
  // Six months later, facing the question "why did we pull data on 15-17 year old female track
  // athletes on the 9th," there was nothing to answer it with -- and that is the question that
  // actually gets asked, by an ethics board, by a partner, or by an admin trying to remember.
  //
  // purpose is required at the one surface a person types a query into; the other callers are
  // page loads with no question attached and leave it null. Free text on purpose: the honest
  // answer is usually a sentence ("Cal Berkeley asked for youth track velocity norms"), not a
  // category.
  queryText: text("query_text"),
  purpose: text("purpose"),
  requestedFor: text("requested_for"),
  // WHICH ATHLETES THE QUERY MATCHED.
  //
  // Not for the audit trail -- for the suppression rule that needs it. A minimum cohort size
  // is checked against one result set at a time, which is exactly the blind spot differencing
  // walks through: ask for 17-and-18-year-old football athletes, then for the 17-year-olds,
  // and subtract. Both results clear the floor, neither is a small group, and the difference
  // between them is one athlete's complete row. Detecting that needs the previous result sets
  // to compare against, and an id set is the smallest thing that answers it.
  //
  // Server-side only and never returned by any route. It is the same fact the log row already
  // implies (this admin ran this query), made explicit so the check above it can be made.
  matchedAthleteIds: integer("matched_athlete_ids").array(),
});

export type AggregateDataAccessLogEntry = typeof aggregateDataAccessLog.$inferSelect;

// One row per (entry, feature-call) match -- not a running counter on
// aiKnowledgeEntries itself, so admin can see WHEN and WHERE an entry gets
// pulled into context, not just how many times total. "Available to the
// prompt" (this logs every entry buildForgeAiContext matched for a call),
// not "the model definitely quoted it" -- true per-citation tracking would
// need every consuming prompt to report back which specific rule it
// leaned on, which is real future work; this is the honest, buildable
// version: which taught knowledge is actually reaching real feature calls
// versus sitting unused.
export const aiKnowledgeUsageLog = pgTable(
  "ai_knowledge_usage_log",
  {
    id: serial("id").primaryKey(),
    entryId: integer("entry_id")
      .notNull()
      .references(() => aiKnowledgeEntries.id, { onDelete: "cascade" }),
    // Which AI feature pulled it in -- "athlete_chat", "program_draft",
    // "form_check", etc. (see buildForgeAiContext's own callers).
    context: text("context").notNull(),
    calledAt: timestamp("called_at").notNull().defaultNow(),
  },
  (table) => ({
    entryIdx: index("ai_knowledge_usage_log_entry_idx").on(table.entryId, table.calledAt),
  }),
);

// The complement of the usage log above -- logged when a coaching-judgment
// AI call had a specific athlete profile in view but nothing taught
// matched it at all, so admin can see recurring blind spots ("guessed on
// this position/age combo four times, nothing taught for it") instead of
// only ever seeing what IS taught.
export const aiKnowledgeGapLog = pgTable(
  "ai_knowledge_gap_log",
  {
    id: serial("id").primaryKey(),
    context: text("context").notNull(),
    position: text("position"),
    gender: genderEnum("gender"),
    age: integer("age"),
    calledAt: timestamp("called_at").notNull().defaultNow(),
  },
  (table) => ({
    contextIdx: index("ai_knowledge_gap_log_context_idx").on(table.context, table.calledAt),
  }),
);

export const reflectionFindingTierEnum = pgEnum("reflection_finding_tier", [
  "safety",
  "informational",
]);
export const reflectionConfidenceEnum = pgEnum("reflection_confidence", [
  "low",
  "moderate",
  "high",
]);

// Output of the automatic background reflection job (server/reflection-job.ts)
// -- mines the aggregate athlete dataset and the injury/training-load link
// for patterns worth an admin's attention, without waiting for an admin to
// go looking. "safety" findings (e.g. injuries clustering after a
// training-load spike) push through immediately regardless of notification
// prefs, same "emergency reach" override notifyUser already has for
// announcements; "informational" ones (e.g. a real population segment with
// no established guidance taught for it) land in-app only. sampleSize +
// confidence are stored columns, not just baked into the prose, so a
// finding can never be read as more certain than the underlying N actually
// supports. category is the dedup key the job checks before generating a
// fresh finding -- the same real pattern shouldn't renotify on every run
// while it's still true, only once per cooldown window.
export const aiReflectionFindings = pgTable(
  "ai_reflection_findings",
  {
    id: serial("id").primaryKey(),
    tier: reflectionFindingTierEnum("tier").notNull(),
    category: text("category").notNull(),
    summary: text("summary").notNull(),
    detail: text("detail").notNull(),
    sampleSize: integer("sample_size").notNull(),
    confidence: reflectionConfidenceEnum("confidence").notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => ({
    categoryIdx: index("ai_reflection_findings_category_idx").on(table.category, table.createdAt),
  }),
);

export type AiReflectionFinding = typeof aiReflectionFindings.$inferSelect;

// Forge AI's own chat thread -- separate from aiKnowledgeMessages/
// nutritionKnowledgeMessages above (those stay as-is, feeding the two old
// documents, until they're retired). Reuses aiKnowledgeChatRoleEnum since
// it's the same admin/assistant vocabulary, just a distinct conversation.
export const forgeAiMessages = pgTable(
  "forge_ai_messages",
  {
    id: serial("id").primaryKey(),
    authorId: integer("author_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    role: aiKnowledgeChatRoleEnum("role").notNull(),
    content: text("content").notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => ({
    createdIdx: index("forge_ai_messages_created_idx").on(table.createdAt),
  }),
);

export type ForgeAiMessage = typeof forgeAiMessages.$inferSelect;

// ---------- Movement profiles (camera-tracker kinematic knowledge) ----------
// Same admin-teaching pattern as aiKnowledge/nutritionKnowledge above, but
// the AI produces structured tracking thresholds instead of a freeform
// guidelines document, and there's one profile per movement -- not a
// single running conversation -- since a squat and a med ball throw are
// unrelated knowledge domains. See pose-tracking.ts's detectFormFaults and
// jump-tracking.ts's summarizeJumpSet, which read the active profile's
// thresholds instead of the hardcoded constants they used before this
// existed. Independent of aiKnowledgeEntries above -- that's the general
// per-fact knowledge base for AI-generated programs/coaching; this is
// specifically the camera tracker's own kinematic thresholds, structured
// numeric fields rather than freeform facts.
export const movementKnowledgeMessages = pgTable(
  "movement_knowledge_messages",
  {
    id: serial("id").primaryKey(),
    // A shared/exercise-taxonomy.ts MOVEMENT_TYPES value, or the literal
    // "jump" (jump tracking is its own trackingLevel mode, not a
    // movementType, but still gets taught/profiled the same way).
    movementType: text("movement_type").notNull(),
    authorId: integer("author_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    role: aiKnowledgeChatRoleEnum("role").notNull(),
    content: text("content").notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => ({
    movementTypeCreatedIdx: index("movement_knowledge_messages_type_created_idx").on(
      table.movementType,
      table.createdAt,
    ),
  }),
);

export type MovementKnowledgeMessage = typeof movementKnowledgeMessages.$inferSelect;

export const movementProfileStatusEnum = pgEnum("movement_profile_status", ["active", "archived"]);

/**
 * Whether a check was taken inside its morning window. A LABEL and never a gate -- a check taken
 * at four in the afternoon is kept, scored for the athlete and held out of the baseline, because
 * a missing day is honest and a mistimed one folded into a normal is not. Rule #1 applied to a
 * clock.
 */
export const anvilWindowEnum = pgEnum("anvil_window", ["in_window", "late", "practice"]);

/**
 * THE ANVIL'S OWN TABLE. One row per athlete per attempt.
 *
 * Everything here is RAW: the trials as the phone measured them, and nothing derived. The median,
 * the lapse count, the z-scores and the weekly verdict are all computed on read from
 * `shared/anvil-baseline.ts`, `anvil-part-metrics.ts` and `anvil-corroboration.ts`, so that every
 * threshold in the Anvil can be refitted without a migration and without a stored number going
 * stale against the constant that produced it. The camera work's whole history is the argument:
 * `FITTED_OVERRIDES` moves and the ledger replays, because the inputs were kept.
 *
 * `trials_ms` is the full array on purpose. A median loses the tail metric, a mean loses both, and
 * the 2026-11-05 finding that one distracted trial is worth 1.70 SD on an arithmetic mean is only
 * checkable against the trials themselves.
 */
export const anvilChecks = pgTable(
  "anvil_checks",
  {
    id: serial("id").primaryKey(),
    athleteId: integer("athlete_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** The athlete's local calendar day, decided by the client and sent with the check. */
    date: date("date").notNull(),
    /** When it was actually taken, which is what decides the window label. */
    takenAt: timestamp("taken_at").notNull().defaultNow(),
    window: anvilWindowEnum("window").notNull().default("in_window"),
    /** Part 1: every trial's latency, in order, in milliseconds. Never an aggregate. */
    trialsMs: json("trials_ms").$type<number[]>().notNull().default([]),
    /** Part 1: trials where the athlete never responded in time. */
    omissions: integer("omissions").notNull().default(0),
    /** Part 2: commission errors -- tapped on a leave trial, or released a hold early. */
    rulesMissed: integer("rules_missed"),
    /** Part 2: the go-trial latencies, which is the half with a fine-grained denominator. */
    goTrialsMs: json("go_trials_ms").$type<number[]>(),
    /** Part 3: the longest sequence repeated correctly. */
    sequenceBest: integer("sequence_best"),
    /** Part 4: the three trials' counts, best-of reported. Null when the part was not run. */
    tapCounts: json("tap_counts").$type<number[]>(),
    /**
     * Which parts ran. An under-15 athlete takes two of four, and a part that was skipped is a
     * stated fact rather than a null that could mean anything.
     */
    partsRun: json("parts_run").$type<string[]>().notNull().default([]),
    /**
     * Sampling honesty, the same measure every capture mode already reports: the device's own
     * timing resolution as the page measured it. A check taken on a browser that throttled
     * `performance.now` is not comparable with one that did not, and this is the only way to know.
     */
    timerResolutionMs: real("timer_resolution_ms"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => ({
    // One athlete's own history, newest first, is every read this table has: the rolling baseline,
    // the week, the coach's column. The date leads because the window is always a date range.
    athleteDateIdx: index("anvil_checks_athlete_date_idx").on(t.athleteId, t.date),
  }),
);

export type AnvilCheck = typeof anvilChecks.$inferSelect;
export type InsertAnvilCheck = typeof anvilChecks.$inferInsert;

// One row per applied version of a movement's tracking profile. At most one
// "active" row per movementType -- applying a new proposal archives the
// previous one rather than overwriting it, so every version stays around
// for audit/revert. Nothing here affects a live tracker until
// storage.applyMovementProfileProposal commits it; a chat proposal sits in
// the conversation only, with zero effect, until that explicit step.

// ---------------------------------------------------------------------------
// Anonymous archive.
//
// What survives an athlete deleting their account. Every table here is
// deliberately severed from the live schema: no foreign key to users, or to
// anything that references users, so the cascade that removes an account
// cannot reach these rows. That severance is the whole design -- it is what
// makes the archive structurally safe rather than safe by convention.
//
// subjectId is a fresh crypto.randomUUID() generated at archive time and is
// NEVER derived from the user id. A hash of the id would be trivially
// reversible, since ids are sequential integers and there are only so many
// of them to try. There is also no mapping table anywhere from user id to
// subject id: keeping one would make this pseudonymous rather than
// anonymous, and an erasure request would not actually be satisfied. The
// cost is real and worth stating plainly -- once a subject is archived,
// nothing can ever answer "which of these rows were this person's," and
// that inability is the point rather than a limitation to work around
// later.
//
// Five rules govern what is copied, each aimed at a specific way anonymity
// breaks:
//
//   1. No coach, team, or class link. This is the strongest re-identifier
//      in the schema -- "the athlete on this coach's roster who ran a 4.4"
//      is a name. Nothing about who trained this athlete survives.
//   2. No free text. Coach comments, workout notes, manual skill results
//      and injury descriptions routinely contain names.
//   3. Dates coarsened to the week they fell in. A precise training
//      calendar plus a sport plus an age is close to unique on its own.
//   4. No video, and no raw traces. Video is faces; skeleton frames and
//      bar-path traces are gait and movement signature, which is
//      biometric. The derived scalars are kept, the frame-by-frame data is
//      not.
//   5. No identity columns at all -- name, email, date of birth, invite
//      codes, calendar token.
//
// Enum-valued fields land here as plain text rather than reusing the live
// pgEnum types. An archive has to keep meaning after the live schema moves
// on, and a value dropped from an enum would otherwise make old rows
// unreadable or block the migration that dropped it.
//
// Reads of these tables are subject to the same PLATFORM_TRENDS_MIN_COHORT
// floor as the live trends view -- see summarizeCohort in storage.ts. A
// slice thin enough to single somebody out suppresses instead.
// ---------------------------------------------------------------------------

export const archivedAthletes = pgTable(
  "archived_athletes",
  {
    subjectId: uuid("subject_id").primaryKey(),
    // Profile dimensions the platform-wide reads actually filter and group
    // on -- see buildPlatformTrends, queryTrackedCohort and
    // queryAggregateAthleteData. Nothing is kept here that none of them
    // uses.
    age: integer("age"),
    gender: text("gender"),
    sport: text("sport"),
    position: text("position"),
    heightIn: integer("height_in"),
    bodyWeightLbs: real("body_weight_lbs"),
    seasonPhase: text("season_phase"),
    trainingStylePreference: text("training_style_preference"),
    nutritionGoal: text("nutrition_goal"),
    healthStatus: text("health_status"),
    // Final combine snapshot as of the moment of archiving.
    // archivedTestingResults below carries the history behind it.
    fortyYardDash: real("forty_yard_dash"),
    verticalJumpIn: real("vertical_jump_in"),
    broadJumpIn: real("broad_jump_in"),
    proAgilitySeconds: real("pro_agility_seconds"),
    benchMaxLbs: real("bench_max_lbs"),
    squatMaxLbs: real("squat_max_lbs"),
    deadliftMaxLbs: real("deadlift_max_lbs"),
    // How consent was originally obtained, kept because it is a fact about
    // the record rather than about the person -- see
    // users.provisionedViaCoachConsent.
    provisionedViaCoachConsent: boolean("provisioned_via_coach_consent").notNull().default(false),
    // Week, not day: enough to place an account in a season, not enough to
    // line it up against a known signup.
    accountCreatedWeek: date("account_created_week"),
    archivedAt: timestamp("archived_at").notNull().defaultNow(),
  },
  (table) => ({
    sportIdx: index("archived_athletes_sport_idx").on(table.sport),
    genderAgeIdx: index("archived_athletes_gender_age_idx").on(table.gender, table.age),
  }),
);

export const archivedTestingResults = pgTable(
  "archived_testing_results",
  {
    id: serial("id").primaryKey(),
    subjectId: uuid("subject_id").notNull(),
    week: date("week").notNull(),
    fortyYardDash: real("forty_yard_dash"),
    verticalJumpIn: real("vertical_jump_in"),
    broadJumpIn: real("broad_jump_in"),
    proAgilitySeconds: real("pro_agility_seconds"),
    benchMaxLbs: real("bench_max_lbs"),
    squatMaxLbs: real("squat_max_lbs"),
    deadliftMaxLbs: real("deadlift_max_lbs"),
  },
  (table) => ({
    subjectIdx: index("archived_testing_results_subject_idx").on(table.subjectId, table.week),
  }),
);

export const archivedWellness = pgTable(
  "archived_wellness",
  {
    id: serial("id").primaryKey(),
    subjectId: uuid("subject_id").notNull(),
    week: date("week").notNull(),
    sleepHours: real("sleep_hours"),
    soreness: integer("soreness"),
    stress: integer("stress"),
    hydration: integer("hydration"),
    mentalFocus: integer("mental_focus"),
    // Which body parts were flagged, from the fixed BODY_PAIN_PARTS
    // vocabulary -- a closed list of anatomy, never free text.
    bodyPainMap: json("body_pain_map").$type<string[]>(),
    restingHeartRate: real("resting_heart_rate"),
    hrv: real("hrv"),
    vo2Max: real("vo2_max"),
  },
  (table) => ({
    subjectIdx: index("archived_wellness_subject_idx").on(table.subjectId, table.week),
  }),
);

export const archivedTrackedSets = pgTable(
  "archived_tracked_sets",
  {
    id: serial("id").primaryKey(),
    subjectId: uuid("subject_id").notNull(),
    week: date("week").notNull(),
    // The exercise's NAME, not its id. An exercise row is owned by a coach
    // and cascades away when that coach's account goes, so an id would rot
    // into a dangling number; the name is what a researcher reads anyway,
    // and names nobody.
    exerciseName: text("exercise_name"),
    trackingLevel: text("tracking_level"),
    // Normalized to pounds at archive time so the archive never repeats the
    // mixed-unit comparison bug the live leaderboard had -- see
    // getFullLeaderboardForExercise. Null when the set carried no numeric
    // weight (bodyweight, band, box) or the free-text value would not parse.
    weightLbs: real("weight_lbs"),
    reps: integer("reps"),
    peakVelocityMps: real("peak_velocity_mps"),
    meanVelocityMps: real("mean_velocity_mps"),
    romCm: real("rom_cm"),
    peakPowerWatts: real("peak_power_watts"),
    meanPowerWatts: real("mean_power_watts"),
    velocityLossPercent: real("velocity_loss_percent"),
    jumpHeightCm: real("jump_height_cm"),
    jumpDistanceCm: real("jump_distance_cm"),
    groundContactSeconds: real("ground_contact_seconds"),
    reactiveStrengthIndex: real("reactive_strength_index"),
    kbSwingPeakSpeedMps: real("kb_swing_peak_speed_mps"),
    medBallPeakSpeedMps: real("med_ball_peak_speed_mps"),
    horizontalLoadAvgSpeedYardsPerSec: real("horizontal_load_avg_speed_yards_per_sec"),
    swingSeparationDeg: real("swing_separation_deg"),
    // The set-level trust score's number only. Its notes are prose written
    // for a specific athlete, so they stay behind with rule 2.
    trustScorePct: integer("trust_score_pct"),
  },
  (table) => ({
    subjectIdx: index("archived_tracked_sets_subject_idx").on(table.subjectId, table.week),
    exerciseIdx: index("archived_tracked_sets_exercise_idx").on(table.exerciseName),
  }),
);

export const archivedSkillSessions = pgTable(
  "archived_skill_sessions",
  {
    id: serial("id").primaryKey(),
    subjectId: uuid("subject_id").notNull(),
    week: date("week").notNull(),
    // Same name-not-id reasoning as archivedTrackedSets.exerciseName.
    skillExerciseName: text("skill_exercise_name"),
    trackingLevel: text("tracking_level"),
    presetId: text("preset_id"),
    elapsedSeconds: real("elapsed_seconds"),
    distanceYards: real("distance_yards"),
    hipShoulderSeparationDeg: real("hip_shoulder_separation_deg"),
    weightTransferPct: real("weight_transfer_pct"),
    hipRotationDeg: real("hip_rotation_deg"),
    armSlotDeg: real("arm_slot_deg"),
    peakWristSpeedMps: real("peak_wrist_speed_mps"),
    strideLengthM: real("stride_length_m"),
    kneeBendDepthDeg: real("knee_bend_depth_deg"),
    // manualResult is deliberately absent: it is a free-text field an
    // athlete or coach types into, which is rule 2.
  },
  (table) => ({
    subjectIdx: index("archived_skill_sessions_subject_idx").on(table.subjectId, table.week),
  }),
);

export const archivedHealthFlags = pgTable(
  "archived_health_flags",
  {
    id: serial("id").primaryKey(),
    subjectId: uuid("subject_id").notNull(),
    week: date("week").notNull(),
    // "injury" or "movement_screen" -- text rather than an enum for the
    // same forward-compatibility reason as every other enum-valued field
    // in the archive.
    kind: text("kind").notNull(),
    // The injury's body part or the screen test's key, both from closed
    // vocabularies. An injury's free-text description is not copied.
    label: text("label"),
    side: text("side"),
    flagged: boolean("flagged"),
    resolved: boolean("resolved"),
    scoreValue: real("score_value"),
  },
  (table) => ({
    subjectIdx: index("archived_health_flags_subject_idx").on(table.subjectId, table.week),
  }),
);

// ---------------------------------------------------------------------------
// Research mirror.
//
// The population a dataset extract is built from. Not the live users table
// de-identified on the way out -- an anonymous store, written ahead of time,
// that the export pipeline reads instead.
//
// WHY THIS EXISTS AT ALL
//
// The first build ran the cohort query against `users` and stripped the
// identifying columns as the rows came back. Every number that reached the
// PDF was already a group statistic, so the output was the same either way.
// The difference is what the code is holding while it works. A pipeline
// that selects live athlete rows is one changed SELECT, one added debug
// log, or one new join away from carrying a name into a document that
// leaves the organisation, and no amount of care at the last step makes
// that structurally impossible. Reading from a store that never had a name
// in it does.
//
// So: nothing in the export path touches `users`. It reads these tables,
// which cannot produce an identity because they do not contain one.
//
// WHAT LINKS BACK, AND WHY THAT IS NOT A DODGE
//
// This is a mirror, not the archive above, and the difference matters.
// archivedAthletes is written once when an account is deleted and is
// genuinely unlinkable: no column anywhere points at it, and that is
// possible because deletion is terminal -- nothing ever has to find those
// rows again.
//
// A research subject is not terminal. The athlete keeps training, so the
// mirror has to be refreshed, and the athlete may withdraw consent, so the
// mirror has to be erasable. Both require Forge to be able to find one
// subject from one account. That is `users.researchSubjectId`: a random
// uuid, never derived from the user id, stored on the live row.
//
// State it plainly rather than overclaiming. Inside Forge, with database
// access to the users table, this is pseudonymous -- and it has to be, or a
// withdrawal could not be honoured. Everywhere the export pipeline runs,
// and everywhere data leaves, it is anonymous: the subject id appears in no
// extract, resolves to nothing on its own, and the code that builds an
// extract never issues a query that could resolve it.
//
// The archive's five copying rules apply here unchanged: no coach, team or
// class link; no free text; dates coarsened to the week; no video and no
// raw traces; no identity columns. Enum-valued fields land as plain text
// for the same forward-compatibility reason.
//
// Withdrawal deletes the subject row and its children, then clears the
// column. After that the account is not in the mirror and a later extract
// cannot include it. Extracts already delivered are outside what any of
// this can reach; that is one of the questions on the legal review page.
// ---------------------------------------------------------------------------

export const researchSubjects = pgTable(
  "research_subjects",
  {
    subjectId: uuid("subject_id").primaryKey(),
    age: integer("age"),
    gender: text("gender"),
    sport: text("sport"),
    position: text("position"),
    heightIn: integer("height_in"),
    bodyWeightLbs: real("body_weight_lbs"),
    seasonPhase: text("season_phase"),
    fortyYardDash: real("forty_yard_dash"),
    verticalJumpIn: real("vertical_jump_in"),
    broadJumpIn: real("broad_jump_in"),
    proAgilitySeconds: real("pro_agility_seconds"),
    benchMaxLbs: real("bench_max_lbs"),
    squatMaxLbs: real("squat_max_lbs"),
    deadliftMaxLbs: real("deadlift_max_lbs"),
    // Whether the athlete is a minor, as a boolean rather than a birth
    // date. An extract may legitimately need to report that a cohort
    // contains minors; it never needs the birthday that says which minor.
    isMinor: boolean("is_minor").notNull().default(false),
    accountCreatedWeek: date("account_created_week"),
    // When this row last caught up with the live account. Not the athlete's
    // training history -- a fact about the mirror, used to decide what to
    // refresh and to tell a reader how current an extract is.
    syncedAt: timestamp("synced_at").notNull().defaultNow(),
    // Set when the account this row was built from was DELETED and the athlete
    // had consented, under a version of the consent text that says so, to the
    // scrubbed record outliving the account.
    //
    // It exists to separate two orphans that look identical to the nightly
    // rebuild. That sweep decides membership by comparing the mirror against
    // everyone currently consenting, so a subject with no live account behind
    // it is stale and gets reaped -- which is correct for a withdrawal and
    // wrong for a deletion we were asked to keep. Without this flag the
    // retention is not blocked by policy, it is undone by a garbage collector
    // that cannot tell the two apart.
    //
    // A retained row is never refreshed again (there is nothing to refresh
    // from) and never re-adopted: a returning athlete signs up as a new
    // account and gets a new subject id, so two extracts a year apart still
    // cannot be joined on one person.
    retainedAfterDeletion: boolean("retained_after_deletion").notNull().default(false),
  },
  (table) => ({
    sportIdx: index("research_subjects_sport_idx").on(table.sport),
    genderAgeIdx: index("research_subjects_gender_age_idx").on(table.gender, table.age),
  }),
);

export const researchSubjectSets = pgTable(
  "research_subject_sets",
  {
    id: serial("id").primaryKey(),
    subjectId: uuid("subject_id").notNull(),
    week: date("week").notNull(),
    // The exercise's name, not its id -- same reasoning as
    // archivedTrackedSets.exerciseName.
    exerciseName: text("exercise_name"),
    peakVelocityMps: real("peak_velocity_mps"),
    meanVelocityMps: real("mean_velocity_mps"),
    romCm: real("rom_cm"),
    peakPowerWatts: real("peak_power_watts"),
    jumpHeightCm: real("jump_height_cm"),
    kbSwingPeakSpeedMps: real("kb_swing_peak_speed_mps"),
    medBallPeakSpeedMps: real("med_ball_peak_speed_mps"),
    horizontalLoadAvgSpeedYardsPerSec: real("horizontal_load_avg_speed_yards_per_sec"),
    trustScorePct: integer("trust_score_pct"),
  },
  (table) => ({
    subjectIdx: index("research_subject_sets_subject_idx").on(table.subjectId, table.week),
    exerciseIdx: index("research_subject_sets_exercise_idx").on(table.exerciseName),
  }),
);

export const researchSubjectInjuries = pgTable(
  "research_subject_injuries",
  {
    id: serial("id").primaryKey(),
    subjectId: uuid("subject_id").notNull(),
    // Already normalized to a region from the closed INJURY_REGIONS
    // vocabulary at mirror time, so no free-text body part ever lands here
    // and no export-time normalization can reintroduce one.
    region: text("region").notNull(),
    side: text("side"),
    resolved: boolean("resolved"),
    // Week the injury was recorded, coarsened like every other date here.
    week: date("week"),
  },
  (table) => ({
    subjectIdx: index("research_subject_injuries_subject_idx").on(table.subjectId),
    regionIdx: index("research_subject_injuries_region_idx").on(table.region),
  }),
);

export type ResearchSubject = typeof researchSubjects.$inferSelect;
export type ResearchSubjectSet = typeof researchSubjectSets.$inferSelect;
export type ResearchSubjectInjury = typeof researchSubjectInjuries.$inferSelect;

export type ArchivedAthlete = typeof archivedAthletes.$inferSelect;

export const movementProfiles = pgTable(
  "movement_profiles",
  {
    id: serial("id").primaryKey(),
    movementType: text("movement_type").notNull(),
    status: movementProfileStatusEnum("status").notNull().default("active"),
    version: integer("version").notNull().default(1),
    // Lift-pattern thresholds (detectFormFaults) -- null means "use the
    // hardcoded default," so a profile can override just one or two
    // fields without having to restate every threshold.
    minKneeAngleDeg: real("min_knee_angle_deg"),
    valgusRatioMin: real("valgus_ratio_min"),
    maxTorsoLeanDeg: real("max_torso_lean_deg"),
    barPathDeviationMaxCm: real("bar_path_deviation_max_cm"),
    barTiltMaxDeg: real("bar_tilt_max_deg"),
    // Jump-pattern threshold (summarizeJumpSet) -- how far a single rep's
    // jump height can deviate from the set's own median before it's
    // flagged as a likely tracking glitch rather than a real rep.
    jumpHeightOutlierPercent: real("jump_height_outlier_percent"),
    // Multiplies every position sample (bar-tracking.ts's `points`, after the
    // athlete-height auto-calibration already ran) before ROM/velocity/power
    // are derived from them -- null means 1.0, i.e. today's uncorrected
    // behavior. Exists because the height-based auto-calibration corrects for
    // "wrong average body proportion assumption" but not for the residual,
    // movement-specific bias a particular camera angle/distance/framing
    // introduces -- squat, bench, and a jump are typically filmed from
    // different distances and angles, so this is deliberately scoped per
    // movementType rather than a single global constant: correcting squat
    // from a real reference reading must never silently shift bench's or
    // jump's numbers too. See sourceSummary on the profile that sets this for
    // exactly what reference reading it was calibrated against.
    positionScaleCorrection: real("position_scale_correction"),
    // ---- Thresholds for the five modes that had no profile at all ----
    //
    // bar_path/full and jump have been profile-driven since this table
    // existed; sprint and mechanics have their own coach-adjustable
    // thresholds (shared/skill-fault-thresholds.ts, per coach rather than
    // per movement). That left golf_swing, baseball_swing, med_ball,
    // kb_swing and horizontal_load scoring against constants nobody could
    // touch -- and those constants are exactly the kind of per-movement
    // judgement call the columns above exist for.
    //
    // Only the plausibility ceilings and the amplitude floor are exposed,
    // not each tracker's algorithm internals (pixel motion-diff cutoffs,
    // lock-drift windows). Those are properties of the tracking method and
    // mean nothing to someone reasoning about a movement; these are claims
    // about the movement itself, which is what an admin can actually judge.
    //
    // The top speed that is physically possible for this movement, above
    // which a sample is tracking noise rather than a reading. Serves the
    // three m/s-scale modes: a med ball leaving the hand (25 default), a
    // kettlebell at the top of its arc (8), a club/bat grip (15). One
    // column because a profile is keyed per movement -- a given movement
    // only ever runs one of these pipelines.
    maxPlausibleSpeedMps: real("max_plausible_speed_mps"),
    // The same claim for the checkpoint-timed modes, which work in yards
    // per second rather than m/s: sled push, loaded carry (horizontal_load,
    // which reuses sprint-tracking's crossing model unmodified).
    maxPlausibleSprintSpeedYardsPerSec: real("max_plausible_sprint_speed_yards_per_sec"),
    // The smallest excursion that counts as a real rep rather than the
    // athlete resettling between them -- kb_swing's swing-amplitude floor
    // (12cm default). Set it too low and a shuffle becomes a rep; too high
    // and a short, sharp swing disappears.
    minRepAmplitudeCm: real("min_rep_amplitude_cm"),
    // Rotation-engine ceiling (golf_swing/baseball_swing): degrees per
    // second above which a hip/shoulder angle jump is landmark noise, not a
    // real rotation. 1200 default.
    maxPlausibleRotationVelocityDegPerSec: real("max_plausible_rotation_velocity_deg_per_sec"),
    // Where to put the camera for this movement -- surfaced to the athlete
    // before they start recording, not just used to judge what came out.
    cameraFramingNotes: text("camera_framing_notes"),
    // What the admin actually taught it, kept for audit -- not read by the
    // tracker, just shown alongside the profile so a future admin (or a
    // later recalibration pass) can see where a number came from.
    sourceSummary: text("source_summary"),
    createdBy: integer("created_by")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => ({
    movementTypeStatusIdx: index("movement_profiles_type_status_idx").on(
      table.movementType,
      table.status,
    ),
    // At most one ACTIVE profile per movementType, enforced by the database
    // rather than only by applyMovementProfileProposal's archive-then-insert.
    // getActiveMovementProfile destructures [row] off an unordered SELECT, so a
    // second active row would not be an error anywhere -- it would silently make
    // the thresholds a tracked set scores against depend on planner order. The
    // transaction now also takes FOR UPDATE, which serializes two publishers once
    // a row exists; this index is what covers the case where none does yet and
    // there is nothing to lock. Archived rows are unconstrained: the full version
    // history is the point.
    oneActivePerMovementType: uniqueIndex("movement_profiles_one_active_idx")
      .on(table.movementType)
      .where(sql`${table.status} = 'active'`),
  }),
);

export type MovementProfile = typeof movementProfiles.$inferSelect;

export const sendMovementKnowledgeChatMessageSchema = z
  .object({
    // No max on content -- same reasoning as sendAiKnowledgeChatMessageSchema,
    // this needs to accept a whole reference document pasted in one turn.
    content: z.string().trim().min(1).optional(),
    url: z.string().trim().url().max(2000).optional(),
  })
  .refine((data) => Boolean(data.content?.trim()) || Boolean(data.url?.trim()), {
    message: "Provide text or a URL",
  });

export type SendMovementKnowledgeChatMessageInput = z.infer<typeof sendMovementKnowledgeChatMessageSchema>;

// THE MOVEMENT TYPES A PROFILE CAN EXIST FOR.
//
// The apply route took req.params.movementType straight through as a string, so
// POST /api/admin/movement-knowledge/banana/apply created an active profile for "banana" --
// verified against a running server. Harmless only because nothing reads it; it is a table of
// live camera thresholds accumulating rows no tracker will ever ask for, and a typo in a real
// movement type ("bar-path", "barpath") silently publishes to nowhere while the admin watches a
// 201 come back and believes the real profile was updated.
//
// Sourced from trackingLevelEnum's own values rather than retyped, minus "none" -- a profile for
// "no tracking" is not a thing.
/* EVERY KEY SOMETHING ACTUALLY ASKS FOR, which is not what this used to be.
 *
 * This was trackingLevelEnum minus "none" -- the CAPTURE MODES -- and workout.tsx asks for a bar
 * lift's profile under its MOVEMENT PATTERN ("Squat", "Hinge") instead. So the apply route
 * accepted exactly the keys nothing reads and rejected every key a barbell lift uses, and no bar
 * lift could have a profile at all: every squat, bench, row, deadlift and press has run on the
 * hardcoded defaults with a 201 coming back when an admin tried to change that. See
 * shared/movement-profile-key.ts for the full account and the one derivation both sides share. */
export const PROFILED_MOVEMENT_TYPES = profileKeysFor(trackingLevelEnum.enumValues);

export const movementProfileTypeSchema = z.enum(
  PROFILED_MOVEMENT_TYPES as [string, ...string[]],
);

export const applyMovementProfileProposalSchema = z.object({
  minKneeAngleDeg: z.number().optional().nullable(),
  valgusRatioMin: z.number().optional().nullable(),
  maxTorsoLeanDeg: z.number().optional().nullable(),
  barPathDeviationMaxCm: z.number().optional().nullable(),
  barTiltMaxDeg: z.number().optional().nullable(),
  jumpHeightOutlierPercent: z.number().optional().nullable(),
  positionScaleCorrection: z.number().optional().nullable(),
  // The five modes that had no profile before -- see the matching columns
  // on movementProfiles. Bounded rather than bare z.number(): these are
  // ceilings a tracker filters samples against, so a zero or a negative
  // would silently throw away every reading and report nothing, which
  // looks exactly like a capture that failed.
  maxPlausibleSpeedMps: z.number().positive().max(100).optional().nullable(),
  maxPlausibleSprintSpeedYardsPerSec: z.number().positive().max(60).optional().nullable(),
  minRepAmplitudeCm: z.number().positive().max(200).optional().nullable(),
  maxPlausibleRotationVelocityDegPerSec: z.number().positive().max(5000).optional().nullable(),
  cameraFramingNotes: z.string().trim().max(1000).optional().nullable(),
  sourceSummary: z.string().trim().max(2000).optional().nullable(),
})
  // AN EMPTY PROPOSAL IS NOT A PUBLISH, IT IS A WIPE.
  //
  // Every field here is optional, so `{}` validated, and applyMovementProfileProposal treats an
  // absent field as an explicit null. Publishing archives the current active profile and inserts
  // the new one, so an empty body ARCHIVED A TUNED PROFILE AND INSTALLED ALL NULLS AS ACTIVE --
  // wiping the camera thresholds for that movement across the platform, with a 201 and no
  // warning. Verified against a running server: bar_path went from an active profile with a
  // real bar-path deviation ceiling to an active profile with none, in one request.
  //
  // Null is a legitimate VALUE here (it means "fall back to the hardcoded default for this one
  // threshold"), which is exactly why a body that states nothing at all cannot be allowed to mean
  // the same as a body that states every field as null. An admin who wants to clear a threshold
  // sends it explicitly.
  .refine((data) => Object.keys(data).length > 0, {
    message: "An empty proposal would archive the active profile and publish nothing in its place",
  });

export type ApplyMovementProfileProposalInput = z.infer<typeof applyMovementProfileProposalSchema>;

export const sendForgeAiChatMessageSchema = z.object({
  content: z.string().trim().min(1), // no max -- admin gets an unbounded paste, see task list
  // Same base64 image-block shape the meal-photo/food-scan AI routes
  // already use (see /api/athlete/food/analyze-photo) -- never written to
  // disk, only ever sent through to Claude for this one turn.
  image: z.object({ mediaType: z.enum(["image/jpeg", "image/png"]), data: z.string().min(1) }).optional(),
});
export type SendForgeAiChatMessageInput = z.infer<typeof sendForgeAiChatMessageSchema>;

// Mirrors chatWithForgeAi's proposal shape (storage.ts) -- the admin is
// applying exactly what the chat proposed, echoed back client-side, not
// composing a new one from scratch.
export const applyForgeAiEntryProposalSchema = z.object({
  content: z.string().trim().min(1),
  category: z.string().trim().max(60).optional().nullable(),
  position: z.string().trim().max(60).optional().nullable(),
  gender: z.enum(["male", "female", "non_binary", "prefer_not_to_say"]).optional().nullable(),
  ageMin: z.number().int().optional().nullable(),
  ageMax: z.number().int().optional().nullable(),
  maturity: z.enum(["established", "experimental"]),
  summary: z.string(),
  updatesEntryId: z.number().int().optional().nullable(),
  isCorrection: z.boolean().optional().default(false),
  changeReason: z.string().optional().default(""),
  sourceType: z.enum(["chat", "image", "url", "pasted_text"]).optional(),
  sourceExcerpt: z.string().max(2000).optional().nullable(),
});
export type ApplyForgeAiEntryProposalInput = z.infer<typeof applyForgeAiEntryProposalSchema>;

export const deactivateForgeAiEntrySchema = z.object({
  reason: z.string().trim().min(1).max(500),
});
export type DeactivateForgeAiEntryInput = z.infer<typeof deactivateForgeAiEntrySchema>;

export const substituteExerciseSchema = z.object({
  programExerciseId: z.number().int().positive(),
  reason: z.string().trim().min(1).max(200),
  notes: z.string().trim().max(500).optional().default(""),
});

export type SubstituteExerciseInput = z.infer<typeof substituteExerciseSchema>;

// ---------- Relations ----------

export const usersRelations = relations(users, ({ many }) => ({
  exercises: many(exercises),
  programs: many(programs),
  coachedAthletes: many(coachAthletes, { relationName: "coach" }),
  coaches: many(coachAthletes, { relationName: "athlete" }),
  teams: many(teams),
}));

export const coachAthletesRelations = relations(coachAthletes, ({ one }) => ({
  coach: one(users, {
    fields: [coachAthletes.coachId],
    references: [users.id],
    relationName: "coach",
  }),
  athlete: one(users, {
    fields: [coachAthletes.athleteId],
    references: [users.id],
    relationName: "athlete",
  }),
}));

export const teamsRelations = relations(teams, ({ one, many }) => ({
  coach: one(users, { fields: [teams.coachId], references: [users.id] }),
  members: many(teamMembers),
  coaches: many(teamCoaches),
  challenges: many(teamChallenges),
  gameDays: many(teamGameDays),
}));

export const teamCoachesRelations = relations(teamCoaches, ({ one }) => ({
  team: one(teams, { fields: [teamCoaches.teamId], references: [teams.id] }),
  coach: one(users, {
    fields: [teamCoaches.coachId],
    references: [users.id],
  }),
}));

export const teamMembersRelations = relations(teamMembers, ({ one }) => ({
  team: one(teams, { fields: [teamMembers.teamId], references: [teams.id] }),
  athlete: one(users, {
    fields: [teamMembers.athleteId],
    references: [users.id],
  }),
}));

export const teamChallengesRelations = relations(teamChallenges, ({ one }) => ({
  team: one(teams, { fields: [teamChallenges.teamId], references: [teams.id] }),
}));

export const teamGameDaysRelations = relations(teamGameDays, ({ one }) => ({
  team: one(teams, { fields: [teamGameDays.teamId], references: [teams.id] }),
}));

export const coachStaffRelations = relations(coachStaff, ({ one }) => ({
  primaryCoach: one(users, {
    fields: [coachStaff.primaryCoachId],
    references: [users.id],
    relationName: "primaryCoach",
  }),
  staffCoach: one(users, {
    fields: [coachStaff.staffCoachId],
    references: [users.id],
    relationName: "staffCoach",
  }),
}));

export const teamPostsRelations = relations(teamPosts, ({ one }) => ({
  coach: one(users, { fields: [teamPosts.coachId], references: [users.id] }),
  author: one(users, { fields: [teamPosts.authorId], references: [users.id] }),
}));

export const exercisesRelations = relations(exercises, ({ one }) => ({
  coach: one(users, { fields: [exercises.coachId], references: [users.id] }),
}));

export const skillExercisesRelations = relations(skillExercises, ({ one }) => ({
  coach: one(users, { fields: [skillExercises.coachId], references: [users.id] }),
}));

export const skillProgramsRelations = relations(skillPrograms, ({ one, many }) => ({
  coach: one(users, { fields: [skillPrograms.coachId], references: [users.id] }),
  weeks: many(skillProgramWeeks),
  assignments: many(skillAssignments),
}));

export const skillProgramWeeksRelations = relations(skillProgramWeeks, ({ one, many }) => ({
  program: one(skillPrograms, {
    fields: [skillProgramWeeks.programId],
    references: [skillPrograms.id],
  }),
  days: many(skillProgramDays),
}));

export const skillProgramDaysRelations = relations(skillProgramDays, ({ one, many }) => ({
  week: one(skillProgramWeeks, {
    fields: [skillProgramDays.weekId],
    references: [skillProgramWeeks.id],
  }),
  exercises: many(skillProgramExercises),
}));

export const skillProgramExercisesRelations = relations(skillProgramExercises, ({ one }) => ({
  day: one(skillProgramDays, {
    fields: [skillProgramExercises.dayId],
    references: [skillProgramDays.id],
  }),
  skillExercise: one(skillExercises, {
    fields: [skillProgramExercises.skillExerciseId],
    references: [skillExercises.id],
  }),
}));

export const skillAssignmentsRelations = relations(skillAssignments, ({ one }) => ({
  program: one(skillPrograms, {
    fields: [skillAssignments.skillProgramId],
    references: [skillPrograms.id],
  }),
  athlete: one(users, { fields: [skillAssignments.athleteId], references: [users.id] }),
  coach: one(users, { fields: [skillAssignments.coachId], references: [users.id] }),
}));

export const skillSessionLogsRelations = relations(skillSessionLogs, ({ one }) => ({
  assignment: one(skillAssignments, {
    fields: [skillSessionLogs.skillAssignmentId],
    references: [skillAssignments.id],
  }),
  day: one(skillProgramDays, {
    fields: [skillSessionLogs.skillProgramDayId],
    references: [skillProgramDays.id],
  }),
  programExercise: one(skillProgramExercises, {
    fields: [skillSessionLogs.skillProgramExerciseId],
    references: [skillProgramExercises.id],
  }),
  athlete: one(users, { fields: [skillSessionLogs.athleteId], references: [users.id] }),
}));

export const skillDayCommentsRelations = relations(skillDayComments, ({ one }) => ({
  assignment: one(skillAssignments, {
    fields: [skillDayComments.skillAssignmentId],
    references: [skillAssignments.id],
  }),
  day: one(skillProgramDays, {
    fields: [skillDayComments.skillProgramDayId],
    references: [skillProgramDays.id],
  }),
  author: one(users, { fields: [skillDayComments.authorId], references: [users.id] }),
}));

export const exerciseSubmissionsRelations = relations(exerciseSubmissions, ({ one }) => ({
  exercise: one(exercises, {
    fields: [exerciseSubmissions.exerciseId],
    references: [exercises.id],
  }),
  submitter: one(users, {
    fields: [exerciseSubmissions.submittedBy],
    references: [users.id],
  }),
}));

export const exerciseReportsRelations = relations(exerciseReports, ({ one }) => ({
  exercise: one(exercises, { fields: [exerciseReports.exerciseId], references: [exercises.id] }),
  reporter: one(users, { fields: [exerciseReports.reportedBy], references: [users.id] }),
}));

export const programsRelations = relations(programs, ({ one, many }) => ({
  coach: one(users, { fields: [programs.coachId], references: [users.id] }),
  weeks: many(programWeeks),
  blocks: many(programBlocks),
  assignments: many(assignments),
}));

export const programBlocksRelations = relations(programBlocks, ({ one, many }) => ({
  program: one(programs, { fields: [programBlocks.programId], references: [programs.id] }),
  weeks: many(programWeeks),
}));

export const programWeeksRelations = relations(
  programWeeks,
  ({ one, many }) => ({
    program: one(programs, {
      fields: [programWeeks.programId],
      references: [programs.id],
    }),
    block: one(programBlocks, {
      fields: [programWeeks.blockId],
      references: [programBlocks.id],
    }),
    days: many(programDays),
  }),
);

export const programDaysRelations = relations(
  programDays,
  ({ one, many }) => ({
    week: one(programWeeks, {
      fields: [programDays.weekId],
      references: [programWeeks.id],
    }),
    exercises: many(programExercises),
    correctives: many(assignmentCorrectives),
  }),
);

export const programExercisesRelations = relations(
  programExercises,
  ({ one }) => ({
    day: one(programDays, {
      fields: [programExercises.dayId],
      references: [programDays.id],
    }),
    exercise: one(exercises, {
      fields: [programExercises.exerciseId],
      references: [exercises.id],
    }),
  }),
);

export const assignmentsRelations = relations(assignments, ({ one, many }) => ({
  program: one(programs, {
    fields: [assignments.programId],
    references: [programs.id],
  }),
  athlete: one(users, {
    fields: [assignments.athleteId],
    references: [users.id],
  }),
  coach: one(users, {
    fields: [assignments.coachId],
    references: [users.id],
  }),
  logs: many(workoutLogs),
  correctives: many(assignmentCorrectives),
  comments: many(workoutComments),
}));

export const workoutCommentsRelations = relations(workoutComments, ({ one }) => ({
  assignment: one(assignments, {
    fields: [workoutComments.assignmentId],
    references: [assignments.id],
  }),
  programDay: one(programDays, {
    fields: [workoutComments.programDayId],
    references: [programDays.id],
  }),
  author: one(users, {
    fields: [workoutComments.authorId],
    references: [users.id],
  }),
}));

export const assignmentCorrectivesRelations = relations(
  assignmentCorrectives,
  ({ one }) => ({
    assignment: one(assignments, {
      fields: [assignmentCorrectives.assignmentId],
      references: [assignments.id],
    }),
    day: one(programDays, {
      fields: [assignmentCorrectives.programDayId],
      references: [programDays.id],
    }),
    exercise: one(exercises, {
      fields: [assignmentCorrectives.exerciseId],
      references: [exercises.id],
    }),
  }),
);

export const assignmentExerciseOverridesRelations = relations(
  assignmentExerciseOverrides,
  ({ one }) => ({
    assignment: one(assignments, {
      fields: [assignmentExerciseOverrides.assignmentId],
      references: [assignments.id],
    }),
    day: one(programDays, {
      fields: [assignmentExerciseOverrides.programDayId],
      references: [programDays.id],
    }),
    programExercise: one(programExercises, {
      fields: [assignmentExerciseOverrides.programExerciseId],
      references: [programExercises.id],
    }),
    substituteExercise: one(exercises, {
      fields: [assignmentExerciseOverrides.substituteExerciseId],
      references: [exercises.id],
    }),
  }),
);

export const workoutLogsRelations = relations(
  workoutLogs,
  ({ one, many }) => ({
    assignment: one(assignments, {
      fields: [workoutLogs.assignmentId],
      references: [assignments.id],
    }),
    day: one(programDays, {
      fields: [workoutLogs.programDayId],
      references: [programDays.id],
    }),
    athlete: one(users, {
      fields: [workoutLogs.athleteId],
      references: [users.id],
    }),
    entries: many(workoutLogEntries),
  }),
);

export const workoutLogEntriesRelations = relations(
  workoutLogEntries,
  ({ one, many }) => ({
    log: one(workoutLogs, {
      fields: [workoutLogEntries.workoutLogId],
      references: [workoutLogs.id],
    }),
    // The submission-time snapshot, and the relation every historical read
    // should resolve exercise identity through -- see workoutLogEntries
    // .exerciseId's own comment above. It existed as a column with no
    // relation, which is why reads kept reaching for programExercise
    // instead; that FK is nullable and its row can be reassigned.
    exercise: one(exercises, {
      fields: [workoutLogEntries.exerciseId],
      references: [exercises.id],
    }),
    programExercise: one(programExercises, {
      fields: [workoutLogEntries.programExerciseId],
      references: [programExercises.id],
    }),
    corrective: one(assignmentCorrectives, {
      fields: [workoutLogEntries.correctiveId],
      references: [assignmentCorrectives.id],
    }),
    sets: many(workoutSetEntries),
  }),
);

export const workoutSetEntriesRelations = relations(
  workoutSetEntries,
  ({ one }) => ({
    logEntry: one(workoutLogEntries, {
      fields: [workoutSetEntries.logEntryId],
      references: [workoutLogEntries.id],
    }),
  }),
);

// ---------- Zod insert schemas ----------

/** Upper bound on the "how many athletes do you expect?" answer, shared by signupSchema,
 * PUT /api/coach/plan and the signup form. It is here to refuse a typo, not to cap a customer.
 *
 * DERIVED from the bands rather than written down a second time (2026-10-15). It used to say
 * 5,000 beside a comment noting that the bands only reached 1,000 and "bandForAthleteCount
 * clamps above that rather than failing" -- which is exactly the bug the audit panel found: a
 * school that typed 2,000 was accepted and then billed the 981-1,000 price. The bands now run
 * to MAX_BANDED_ATHLETES, so every headcount this form accepts has a band of its own and the
 * two numbers cannot drift apart again. */
export const MAX_EXPECTED_ATHLETES = MAX_BANDED_ATHLETES;

// role is deliberately restricted to coach/athlete -- admin accounts are
// never self-service, only promoted directly in the database.
export const signupSchema = z.object({
  email: z.string().email(),
  password: passwordField,
  name: z.string().min(1, "Name is required"),
  role: z.enum(["coach", "athlete"]),
  coachCode: z.string().optional(),
  // The pilot invite code, read while public sign-up is closed (server/signup-availability.ts).
  // Ignored when sign-up is open; never stored.
  inviteCode: z.string().trim().max(64).optional(),
  // A promo code (redeemCodes) typed at signup. Checked BEFORE the account is created, so a
  // mistyped code is a 400 the person can fix rather than an account with no offer on it; the
  // free time it grants is anchored to the signup date (shared/promo-trial.ts). Never stored.
  promoCode: z.string().trim().max(30).optional(),
  // Required for every signup (coach and athlete both) so the route can
  // derive a privacy tier (see shared/privacy-tiers.ts) before the account
  // is ever created -- an athlete signup that resolves to Tier 1 (under 13)
  // is rejected outright there rather than created and gated after the
  // fact. The route only applies that rejection to role "athlete" in
  // practice (a 12-year-old head coach isn't a real case this app needs to
  // handle), but every account gets a real DOB on file either way.
  dateOfBirth: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD")
    .refine((v) => new Date(v) <= new Date(), "Date of birth can't be in the future"),
  // Required by the route (not here -- the route needs the derived tier,
  // not just role, to know whether to enforce this) whenever the account
  // being created is a minor. See server/auth.ts's signup handler.
  guardianEmail: z.string().trim().email().optional(),
  // Same "required by the route, not here" posture as guardianEmail above
  // -- only athlete signups need these (a coach doesn't play the sport
  // they coach), and the route is what knows role. See
  // users.signupSport's own comment for why sport gets snapshotted into a
  // separate immutable column at account-creation time rather than just
  // reading this field later.
  sport: z.string().trim().min(1).max(60).transform((v) => canonicalSport(v) ?? v).optional(),
  position: z.string().trim().min(1).max(60).optional(),
  // Same "required by the route, not here" posture as sport/position above -- only an athlete
  // signup needs these, and the route is what knows role. Camera calibration hard-requires a
  // real height (see pose-tracking.ts's calibrateFromFrames) -- without one on file, every
  // tracked mode silently produces nothing, which is exactly the gap this closes.
  heightIn: z.number().int().min(1).max(120).optional(),
  bodyWeightLbs: z.number().min(1).max(1500).optional(),
  // How many athletes this school expects to have. Same "required by the route, not here"
  // posture as sport/position/height above -- only a COACH signup needs it (an athlete has no
  // plan to pick), and the route is what knows role. It is what picks the billing band at
  // signup, so a school never waits on an admin to be put on a plan: see bandForAthleteCount
  // in shared/billing-tiers.ts and users.plannedAthleteCount.
  //
  // The upper bound is MAX_EXPECTED_ATHLETES rather than a literal so the signup form, the
  // plan route and this schema cannot disagree about it.
  expectedAthletes: z.number().int().min(1).max(MAX_EXPECTED_ATHLETES).optional(),
  // A coach joining an EXISTING program's staff at signup. The plan is the primary coach's and
  // lives on the primary's row, so a signup carrying this is not asked expectedAthletes -- see
  // the signup handler. It is the staffInviteCode the primary hands out (users.staffInviteCode),
  // never coachCode, which is the athlete code and is public.
  staffInviteCode: z.string().trim().min(1).max(64).optional(),
  // What kind of staff member the person joining is (shared/staff-kinds.ts). Only read with
  // staffInviteCode; the head coach can change it afterwards on the staff screen.
  staffKind: z.enum(STAFF_KINDS).optional(),
  agreedToTerms: z.literal(true, {
    message: "You must agree to the terms to create an account",
  }),
  // Optional in the shape only: the route requires it (requireTermsInitials in server/auth.ts),
  // with one temporary allowance for the App Store build that predates the field.
  termsInitials: termsInitialsField.optional(),
  // Optional, and z.boolean() rather than z.literal(true) precisely because
  // refusing has to be a real option. Consent bundled into the same
  // must-tick box as the terms is not consent -- it is a condition of using
  // the app, which is the thing the consent text promises it is not.
  //
  // The server does not trust this on its own: it is only honoured for an
  // adult signup. A sixteen-year-old ticking a box is not a guardian's
  // decision, and for a minor this is ignored and the question is put to a
  // guardian instead.
  researchDataConsent: z.boolean().optional(),
  // Consent to the biometric release -- that Forge may derive skeletal joint coordinates and
  // movement measurements from video of this athlete. Optional and z.boolean(), for exactly the
  // reason researchDataConsent above is: an agreement you cannot decline is not an agreement, and
  // biometric-privacy statutes are specifically about consent given freely and before collection.
  //
  // Declining is a real option with a real consequence rather than a dead end. The app works
  // without camera tracking; the athlete simply starts with tracking off, and can turn it on later
  // by agreeing then. What they cannot do is be tracked without having agreed at some point.
  //
  // Only meaningful for an adult athlete. A coach is not the one being filmed, and a minor cannot
  // answer this for themselves -- their guardian gives it when claiming their linked account, and
  // a minor ticking it in a crafted request is ignored by the route.
  agreedToBiometricRelease: z.boolean().optional(),
  agreedToAssumptionOfRisk: z.boolean().optional(),
});

export const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

export const requestPasswordResetSchema = z.object({
  email: z.string().email(),
});
export type RequestPasswordResetInput = z.infer<typeof requestPasswordResetSchema>;

export const resetPasswordSchema = z.object({
  token: z.string().min(1),
  password: passwordField,
});
export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>;

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, "Current password is required"),
  newPassword: passwordField,
});
export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;

// One-time backfill for an account created before dateOfBirth existed as a
// field at all -- see shared/privacy-tiers.ts's own comment on the
// "unknown" tier this leaves an athlete in until it's filled. Deliberately
// separate from updateProfileSchema (which excludes dateOfBirth on
// purpose): this only ever fills a currently-null value, never overwrites
// an existing one -- see storage.backfillDateOfBirth's own guard.
export const backfillDateOfBirthSchema = z.object({
  // Same future-date refusal signupSchema and claimSignupSchema both carry.
  // It was missing here, which mattered more on this route than on either
  // of those: backfillDateOfBirth only ever fills a null value and refuses
  // to overwrite one, so a typo'd 2090 was written permanently and left the
  // account in a privacy tier derived from a negative age.
  dateOfBirth: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Invalid date")
    .refine((v) => new Date(v) <= new Date(), "Date of birth can't be in the future"),
});
export type BackfillDateOfBirthInput = z.infer<typeof backfillDateOfBirthSchema>;

export const updatePreferencesSchema = z.object({
  preferredWeightUnit: z.enum(["lbs", "kg"]),
});

export const updateProfileSchema = z.object({
  name: z.string().trim().min(1).max(100).optional(),
  age: z.number().int().min(0).max(120).optional().nullable(),
  gender: z.enum(["male", "female", "non_binary", "prefer_not_to_say"]).optional().nullable(),
  heightIn: z.number().int().min(0).max(120).optional().nullable(),
  bodyWeightLbs: z.number().min(0).max(1500).optional().nullable(),
  sport: z.string().trim().max(60).transform((v) => canonicalSport(v) ?? v).optional().nullable(),
  position: z.string().trim().max(60).optional().nullable(),
  seasonPhase: z.enum(["off_season", "pre_season", "in_season", "taper"]).optional().nullable(),
  trainingStylePreference: z.enum(["traditional", "combination_circuit"]).optional().nullable(),
  fortyYardDash: z.number().min(0).max(20).optional().nullable(),
  verticalJumpIn: z.number().min(0).max(60).optional().nullable(),
  broadJumpIn: z.number().min(0).max(200).optional().nullable(),
  proAgilitySeconds: z.number().min(0).max(20).optional().nullable(),
  threeConeSeconds: z.number().min(0).max(20).optional().nullable(),
  benchMaxLbs: z.number().min(0).max(1500).optional().nullable(),
  squatMaxLbs: z.number().min(0).max(1500).optional().nullable(),
  deadliftMaxLbs: z.number().min(0).max(1500).optional().nullable(),
  bio: z.string().trim().max(300).optional().nullable(),
});

// Every field optional, and the route applies only what was sent. The
// notifications dialog PATCHes { notifyEmail } alone -- once the SMS toggle
// came out of the UI, a required notifySms meant every save from that dialog
// came back 400 "Required" and the email preference could not be changed at
// all. Optional-and-merge also stops a partial payload blanking a phone
// number the dialog never showed.
export const updateNotificationPrefsSchema = z
  .object({
    notifyEmail: z.boolean().optional(),
    notifySms: z.boolean().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, "Nothing to update");

// Keys are validated against NOTIFICATION_CATEGORIES (shared/notification-
// categories.ts) at the route, not here -- z.record's key type can't
// express that closed set, and the route already has to 400 on an unknown
// key either way.
export const updatePushCategoryPrefsSchema = z.object({
  categories: z.record(z.string(), z.boolean()),
});

// #RRGGBB only -- the exact-color ask this whole feature is built around,
// not a loose CSS-color-name/rgb() acceptor. Logo upload is handled as its
// own multipart route, not through this schema.
const hexColor = z
  .string()
  .trim()
  .regex(/^#[0-9a-fA-F]{6}$/, "Enter a hex color like #0B3D91");

export const updateBrandingSchema = z.object({
  teamName: z.string().trim().max(60).optional().nullable(),
  primaryColor: hexColor.optional().nullable(),
  secondaryColor: hexColor.optional().nullable(),
  motto: z.string().trim().max(80).optional().nullable(),
  mission: z.string().trim().max(500).optional().nullable(),
  // Client is responsible for sending null rather than "" when cleared
  // (same convention as every other optional branding field here) --
  // kept a plain nullable email check rather than a preprocessing chain.
  contactEmail: z.string().trim().toLowerCase().email().max(255).optional().nullable(),
  welcomeMessage: z.string().trim().max(300).optional().nullable(),
  backgroundHue: z.number().int().min(0).max(359).optional().nullable(),
  // 0 is "Charcoal": no color, every neutral surface grey. 1-3 are Subtle, Clear and Bold.
  backgroundStrength: z.number().int().min(0).max(3).optional().nullable(),
  headingFont: z.enum(BRAND_HEADING_FONT_IDS).optional().nullable(),
  // Lowercased before the pattern so a coach typing "CalStrength" gets "calstrength", not a 400.
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .regex(BRAND_SLUG_PATTERN, "Use 3 to 30 lowercase letters, numbers or hyphens.")
    .optional()
    .nullable(),
  senderName: z.string().trim().max(40).optional().nullable(),
});

// Exercise-page theme -- see ExercisePageTheme's own comment up top and
// users.exercisePageTheme below for what's gated and why. Every field
// optional/nullable, same "null clears just this one piece" convention as
// updateBrandingSchema above.
export const updateExercisePageThemeSchema = z.object({
  backdropColor: hexColor.optional().nullable(),
  watchDemoColor: hexColor.optional().nullable(),
  completedSetColor: hexColor.optional().nullable(),
  navArrowColor: hexColor.optional().nullable(),
});

// Team-level override never carries its own name -- teams already have
// `name`; only the visual identity is overridable per-field.
export const updateTeamBrandingSchema = z.object({
  primaryColor: hexColor.optional().nullable(),
  secondaryColor: hexColor.optional().nullable(),
});

export const updateStaffTitleSchema = z.object({
  staffTitle: z.string().trim().max(40).optional().nullable(),
});

// Covers both nav-customization fields together since they're edited from
// the one NavCustomizeDialog surface -- one PATCH instead of two.
export const updateNavPrefsSchema = z.object({
  hiddenNavSections: z.array(z.string().trim().min(1)).max(20),
  navLabelOverrides: z.record(z.string(), z.string().trim().min(1).max(30)).optional(),
});

// Name-only -- deliberately doesn't reuse updateProfileSchema (all its
// other fields are athlete-only performance data that would be
// meaningless, and confusing to accept, on a coach/admin account).
export const updateAccountNameSchema = z.object({
  name: z.string().trim().min(1).max(100),
});

// Requires the current password (not just an active session) before
// changing the address login/password-reset email goes to -- the same
// re-auth-before-a-sensitive-change discipline updateAccountPasswordSchema
// below already needs for its own reason.
export const updateAccountEmailSchema = z.object({
  password: z.string().min(1),
  newEmail: z.string().trim().toLowerCase().email().max(255),
});

export const updateAccountPasswordSchema = z.object({
  currentPassword: z.string().min(1),
  newPassword: passwordField,
});

// Any staff member's own personal touch (not gated to the primary the
// way org branding is) -- see personalAccentColor's comment on the users
// table for what each of these three actually drives.
export const updatePersonalThemeSchema = z.object({
  accentColor: hexColor.optional().nullable(),
  secondaryColor: hexColor.optional().nullable(),
  backgroundHue: z.number().int().min(0).max(359).optional().nullable(),
});

// Any coach's own short line (coaching philosophy / personal quote) -- see
// users.coachingPhilosophy's own comment. Not gated to the primary coach,
// same as updatePersonalThemeSchema above. Capped well short of
// brandMission's 500 -- this renders as one line under a name in the staff
// listing, not a paragraph.
export const updateCoachingPhilosophySchema = z.object({
  coachingPhilosophy: z.string().trim().max(200).optional().nullable(),
});

// Admin-only -- see server/billing.ts and shared/billing-tiers.ts. Enum
// values pulled from BILLING_TIER_ORDER/BILLING_ADD_ON_ORDER (not
// hand-typed) so a new tier/add-on id can never validate here without
// also being a real entry in billing-tiers.ts.
export const updateCoachBillingSchema = z.object({
  billingTier: z.enum(BILLING_TIER_ORDER as [BillingTierId, ...BillingTierId[]]).optional().nullable(),
  // ALL_ADD_ON_IDS, not BILLING_ADD_ON_ORDER: an account granted a single personalization piece
  // before the bundle became the only offer must still validate when an admin saves it.
  billingAddOns: z.array(z.enum(ALL_ADD_ON_IDS as [AddOnId, ...AddOnId[]])).optional(),
  isBetaAccount: z.boolean().optional(),
});

// Admin-only -- creates a redeemable code (see redeemCodes table above).
export const createRedeemCodeSchema = z
  .object({
    code: z.string().trim().min(3).max(30),
    // Required for a free_time code, ignored (stored as 0) for percent_off.
    trialDays: z.number().int().min(1).max(365).optional(),
    audience: z.enum(["new_accounts", "everyone"]).default("new_accounts"),
    kind: z.enum(["free_time", "percent_off"]).default("free_time"),
    percentOff: z.number().int().min(1).max(100).optional().nullable(),
    discountMonths: z.number().int().min(1).max(24).optional().nullable(),
    maxRedemptions: z.number().int().min(1).optional().nullable(),
    expiresAt: z.string().datetime().optional().nullable(),
    // Which plan the code is locked to; null or absent is any plan. The values are
    // PROMO_TARGETS in shared/promo-codes.ts, checked in the refine below so the list is read
    // from one place.
    appliesTo: z.string().trim().max(40).optional().nullable(),
  })
  .superRefine((v, ctx) => {
    if (v.appliesTo != null && v.appliesTo !== "" && !(PROMO_TARGETS as readonly string[]).includes(v.appliesTo)) {
      ctx.addIssue({ code: "custom", path: ["appliesTo"], message: "Pick a plan this code is for, or any plan" });
    }
    if (v.kind === "free_time" && !v.trialDays) {
      ctx.addIssue({ code: "custom", path: ["trialDays"], message: "Say how many free days the code gives" });
    }
    if (v.kind === "percent_off" && !v.percentOff) {
      ctx.addIssue({ code: "custom", path: ["percentOff"], message: "Say what percentage the code takes off" });
    }
  });

// Coach-facing -- what a primary coach types into the redeem box.
export const redeemCodeInputSchema = z.object({
  code: z.string().trim().min(1).max(30),
});

// Admin-only -- see server/billing.ts and shared/free-agent-tiers.ts. Enum
// values pulled from ALL_FREE_AGENT_TIER_IDS/FREE_AGENT_ADD_ON_ORDER (not
// hand-typed), same reasoning as updateCoachBillingSchema above.
//
// ALL_FREE_AGENT_TIER_IDS rather than the for-sale list: a withdrawn tier is still a legal
// STORED value, so an admin opening an athlete already on AI Coach + Video has to be able to
// save the form without the tier they are not changing being rejected on the way through. This
// validates what an account may BE, not what a customer may BUY -- checkout is where that
// question belongs, and it asks isFreeAgentTierPurchasable.
export const updateFreeAgentBillingSchema = z.object({
  freeAgentTier: z
    .enum(ALL_FREE_AGENT_TIER_IDS as [FreeAgentTierId, ...FreeAgentTierId[]])
    .optional()
    .nullable(),
  freeAgentAddOns: z.array(z.enum(FREE_AGENT_ADD_ON_ORDER as [FreeAgentAddOnId, ...FreeAgentAddOnId[]])).optional(),
  isBetaAccount: z.boolean().optional(),
  // Applies regardless of coached status -- see users.hasVideoStorageAddOn.
  hasVideoStorageAddOn: z.boolean().optional(),
  // Free text, not an enum -- same SPORTS-suggestions-not-enforcement
  // posture as users.sport itself. See users.unlockedSkillSports.
  unlockedSkillSports: z.array(z.string().trim().min(1).max(60)).optional(),
});

// Positions as a coach types them, stored lower case and without duplicates.
const positionsField = z
  .array(z.string().trim().min(1).max(MAX_POSITION_LENGTH))
  .max(MAX_TAGGED_POSITIONS)
  .transform((v) => normalizePositions(v))
  .optional()
  .nullable();

export const insertExerciseSchema = createInsertSchema(exercises)
  .pick({
    name: true,
    category: true,
    muscleGroup: true,
    equipment: true,
    videoUrl: true,
    instructions: true,
  })
  .extend({
    movementType: z.string().optional().nullable(),
    laterality: z.enum(["bilateral", "unilateral"]).optional().nullable(),
    bodyRegion: z.string().optional().nullable(),
    plane: z.string().optional().nullable(),
    secondaryMuscles: z
      .array(z.string().trim().min(1))
      .max(8, "You can select up to 8 secondary muscles")
      .optional()
      .nullable(),
    sports: z.array(z.string().trim().min(1)).max(8, "You can select up to 8 sports").optional().nullable(),
    isCorrective: z.boolean().default(false),
    usesWeight: z.boolean().default(true),
    usesBodyweight: z.boolean().default(false),
    usesBand: z.boolean().default(false),
    usesBox: z.boolean().default(false),
    // Admin-only in practice -- the edit form only renders this control on
    // the /admin/exercises route (see exercise-detail.tsx), and it's a
    // no-op for a coach's own private exercise either way since
    // resolveVideoCheckEnabled only ever restricts it to false via the
    // seed's curated Forge-library backfill. See the column's own comment
    // in the exercises table above.
    videoEligible: z.boolean().optional().nullable(),
    // Tags (2026-11-22). Vocabularies in shared/exercise-tags.ts.
    joints: z.array(z.enum(EXERCISE_JOINTS)).max(EXERCISE_JOINTS.length).optional().nullable(),
    purposes: z.array(z.enum(EXERCISE_PURPOSES)).max(EXERCISE_PURPOSES.length).optional().nullable(),
    positions: positionsField,
    youthSafe: z.boolean().optional().nullable(),
    cautionNote: z.string().trim().max(MAX_CAUTION_NOTE_LENGTH).optional().nullable(),
  });

export const insertSkillExerciseSchema = createInsertSchema(skillExercises)
  .pick({
    name: true,
    skillType: true,
    videoUrl: true,
    instructions: true,
  })
  .extend({
    sports: z.array(z.string().trim().min(1)).max(8, "You can select up to 8 sports").optional().nullable(),
    equipment: z.array(z.string().trim().min(1)).max(8, "You can select up to 8 pieces of equipment").optional().nullable(),
    targets: z.array(z.string().trim().min(1)).max(6, "You can select up to 6 targets").optional().nullable(),
    // Admin-only in practice via UI gating, same posture as
    // insertExerciseSchema's videoEligible above.
    videoEligible: z.boolean().optional().nullable(),
  });

// ---------- Skill Programs (fully separate from Programs) ----------
export const skillProgramExerciseInputSchema = z.object({
  id: z.number().optional(),
  skillExerciseId: z.number(),
  orderIndex: z.number().default(0),
  sets: z.number().min(1).default(3),
  reps: z.string().default("10"),
  // Index i overrides Set i+1's target; a shorter array or a null entry
  // falls back to the flat `reps` above for that set. Capped generously
  // above any realistic set count -- the sets field itself has no upper
  // bound, so this only guards against a malformed payload.
  perSetReps: z.array(z.number().int().min(0).max(999).nullable()).max(50).optional().nullable(),
  restSeconds: z.number().optional().nullable(),
  notes: z.string().optional().nullable(),
  videoUrl: z.string().trim().max(1000).optional().nullable(),
  trackingLevel: z.enum(["none", "sprint", "mechanics"]).optional(),
});

export const skillProgramDayInputSchema = z.object({
  id: z.number().optional(),
  dayNumber: z.number(),
  title: z.string().default("Skill Session"),
  isRestDay: z.boolean().default(false),
  exercises: z.array(skillProgramExerciseInputSchema).default([]),
});

export const skillProgramWeekInputSchema = z.object({
  id: z.number().optional(),
  weekNumber: z.number(),
  name: z.string().optional().nullable(),
  days: z.array(skillProgramDayInputSchema).default([]),
});

export const skillProgramStructureSchema = z.object({
  name: z.string().min(1),
  description: z.string().optional().nullable(),
  weeks: z.array(skillProgramWeekInputSchema).default([]),
});

export const insertSkillAssignmentSchema = z.object({
  skillProgramId: z.number(),
  startDate: z.string(),
  durationWeeks: z.number().int().min(1).max(12).default(1),
  dateOverrides: z.record(z.string(), z.string()).optional(),
  athletes: z.array(z.object({ athleteId: z.number() })).min(1),
});

export const programExerciseInputSchema = z.object({
  id: z.number().optional(),
  exerciseId: z.number(),
  orderIndex: z.number().default(0),
  sets: z.number().min(1).default(3),
  reps: z.string().default("10"),
  weight: z.string().optional().nullable(),
  restSeconds: z.number().optional().nullable(),
  notes: z.string().optional().nullable(),
  supersetGroup: z.string().optional().nullable(),
  restAfterGroupOnly: z.boolean().optional(),
  trackingLevel: z
    .enum(["none", "bar_path", "full", "jump", "golf_swing", "baseball_swing", "med_ball", "kb_swing", "horizontal_load"])
    .optional(),
  videoCheckEnabled: z.boolean().optional(),
});

// One item of a day's warm-up block (2026-11-22). See shared/program-day-warmup.ts, whose
// normalizeWarmupBlock is the one place this becomes a stored item.
export const programDayWarmupItemInputSchema = z.object({
  exerciseId: z.number().int().positive(),
  sets: z.number().int().min(1).max(MAX_WARMUP_SETS).optional().nullable(),
  reps: z.string().max(MAX_WARMUP_REPS_LENGTH).optional().nullable(),
  durationSeconds: z.number().int().min(1).max(MAX_WARMUP_DURATION_SECONDS).optional().nullable(),
  note: z.string().max(MAX_WARMUP_NOTE_LENGTH).optional().nullable(),
});

export const programDayWarmupInputSchema = z.object({
  note: z.string().max(MAX_WARMUP_NOTE_LENGTH).optional().nullable(),
  items: z.array(programDayWarmupItemInputSchema).max(MAX_WARMUP_ITEMS).default([]),
});

export const programDayInputSchema = z.object({
  id: z.number().optional(),
  dayNumber: z.number(),
  title: z.string().default("Training Day"),
  isRestDay: z.boolean().default(false),
  // Omitted = keep the warm-up the day already has (an older client, the AI chat's merge);
  // null = clear it. See updateProgramStructure.
  warmup: programDayWarmupInputSchema.optional().nullable(),
  exercises: z.array(programExerciseInputSchema).default([]),
});

export const programWeekInputSchema = z.object({
  id: z.number().optional(),
  weekNumber: z.number(),
  name: z.string().optional().nullable(),
  // Index into the sibling `blocks` array on programStructureSchema below,
  // not a database id -- blocks are wiped and rebuilt in the same
  // save as weeks/days, so there's no stable id to reference until after
  // the insert. Null/omitted means this week isn't part of any block.
  blockIndex: z.number().optional().nullable(),
  days: z.array(programDayInputSchema).default([]),
});

export const programBlockInputSchema = z.object({
  name: z.string().min(1),
  phase: z.enum(PERIODIZATION_PHASES).optional().nullable(),
  notes: z.string().optional().nullable(),
});

export const programStructureSchema = z.object({
  name: z.string().min(1),
  description: z.string().optional().nullable(),
  // Tags (2026-11-22), all optional, so every older client still saves. See programs.sport.
  sport: z.string().trim().max(MAX_POSITION_LENGTH).transform((v) => canonicalSport(v) ?? v).optional().nullable(),
  seasonPhase: z.enum(PROGRAM_SEASON_PHASES).optional().nullable(),
  positions: positionsField,
  joints: z.array(z.enum(EXERCISE_JOINTS)).max(EXERCISE_JOINTS.length).optional().nullable(),
  purposes: z.array(z.enum(EXERCISE_PURPOSES)).max(EXERCISE_PURPOSES.length).optional().nullable(),
  blocks: z.array(programBlockInputSchema).default([]),
  weeks: z.array(programWeekInputSchema).default([]),
});

export const insertAssignmentSchema = z.object({
  programId: z.number(),
  startDate: z.string(),
  // How many times to repeat the program's own week pattern -- see the
  // durationWeeks column comment in the assignments table.
  durationWeeks: z.number().int().min(1).max(12).default(1),
  // Optional manual schedule -- programDayId (as a string key) -> an
  // explicit date, for days that shouldn't land on the rigid "every 7 days
  // from startDate" grid (games, travel, an extra rest day). Applied the
  // same way to every athlete created in this one assignment call.
  dateOverrides: z.record(z.string(), z.string()).optional(),
  athletes: z
    .array(
      z.object({
        athleteId: z.number(),
        correctivesEnabled: z.boolean().default(true),
      }),
    )
    .min(1),
});

export const updateAssignmentSchema = z.object({
  correctivesEnabled: z.boolean().optional(),
  durationWeeks: z.number().int().min(1).max(12).optional(),
});

export const updateProgramDaySchema = z.object({
  title: z.string().min(1),
  isRestDay: z.boolean(),
  // Same rule as programDayInputSchema: omitted keeps it, null clears it.
  warmup: programDayWarmupInputSchema.optional().nullable(),
  exercises: z.array(programExerciseInputSchema).default([]),
});

export const correctiveInputSchema = z.object({
  exerciseId: z.number(),
  orderIndex: z.number().default(0),
  sets: z.number().min(1).default(3),
  reps: z.string().default("10"),
  weight: z.string().optional().nullable(),
  restSeconds: z.number().optional().nullable(),
  notes: z.string().optional().nullable(),
});

export const updateCorrectivesSchema = z.object({
  correctives: z.array(correctiveInputSchema).default([]),
});

export const applyCorrectivesToDaysSchema = z.object({
  programDayIds: z.array(z.number()).min(1),
  correctives: z.array(correctiveInputSchema).default([]),
});

export const createWorkoutCommentSchema = z.object({
  body: z.string().trim().min(1).max(2000),
  videoUrl: z.string().trim().max(500).optional().nullable(),
  imageUrl: z.string().trim().max(500).optional().nullable(),
  // The calendar date this comment/video is for -- see workoutComments.date.
  // Optional since a coach's reply isn't tied to one occurrence the way an
  // athlete's submission is.
  date: z.string().trim().max(20).optional().nullable(),
});

// Exact mirror of createWorkoutCommentSchema for the skill side -- see
// skillDayComments.
export const createSkillDayCommentSchema = z.object({
  body: z.string().trim().min(1).max(2000),
  videoUrl: z.string().trim().max(500).optional().nullable(),
  imageUrl: z.string().trim().max(500).optional().nullable(),
  date: z.string().trim().max(20).optional().nullable(),
});

export const setSkillDayCompleteSchema = z.object({
  date: z.string().trim().min(1).max(20),
  completed: z.boolean(),
});

export const createAnnotationSchema = z.object({
  dataUrl: z.string().startsWith("data:image/png;base64,"),
});

export const createExerciseReportSchema = z.object({
  issueType: z.enum(["broken_video", "wrong_info", "misspelling", "other"]),
  note: z.string().trim().max(1000).optional(),
});

export const resolveSubmissionSchema = z.object({
  approve: z.boolean(),
  // Only meaningful when approving -- lets the admin give the exercise its
  // canonical Forge name in the same action, since it started as one
  // coach's own private name for it.
  name: z.string().trim().min(1).max(200).optional(),
});

export const barPathPointSchema = z.object({
  t: z.number(),
  x: z.number(),
  y: z.number(),
  // Where the equipment (plate or bar, once it has earned the vote) put the bar on this frame,
  // same units as y, on frames the hands also answered. Recorded, never used: it is how a take
  // shows whether the hands read a pull's bottom short (2026-11-20 RDL set 2, four pulls 7-12cm
  // short with the plate locked on 677 frames). Older traces have none.
  ey: z.number().optional(),
  // The equipment's own centre along the lift on this frame, earned or not, same units and
  // origin as y (2026-12-08): the bench could not say whether its plate or its wrists were wrong.
  py: z.number().optional(),
  // The equipment box's long edge on this frame, same units as y (2026-12-20): a plate read well
  // under its real size was partly hidden, so its centre is not the plate's centre.
  pe: z.number().optional(),
  // Each wrist on its own on this frame, same units and origin as y (2026-12-18): a set filmed
  // with one wrist hidden is read from the side the camera saw clearly (chooseBarTrack).
  ly: z.number().optional(),
  ry: z.number().optional(),
  // Drawn by a repair step, not read by a camera: "s" spike repair, "x" an excursion that came
  // back (bar-tracking.ts, 2026-12-08).
  r: z.enum(["s", "x"]).optional(),
  // Tracking confidence, so the replay harness can apply the same per-point filtering the
  // device did -- see PathTracePoint in client/src/lib/bar-tracking.ts.
  c: z.number().optional(),
  // Which witness built the point (BarPointSource in bar-tracking.ts): both hands, a carried
  // lone hand, the equipment, the shoulders. Declared so the insert keeps it -- see the
  // roundtrip test on why a field the client sends has to be declared here.
  s: z.string().max(1).optional(),
});

// One iOS Vision joint, in the exact same shape @mediapipe/tasks-vision's own Landmark/
// NormalizedLandmark types already use client-side (x/y/z + visibility 0-1) -- see
// vision-body-landmarks.ts's visionJointsToNormalizedLandmarks/visionJointsToWorldLandmarks,
// the two functions that actually produce these. A missing/undetected joint is a zero-visibility
// entry at its usual array index, never a hole in the array -- every frame's landmarks/
// worldLandmarks arrays are always the same fixed length.
export const skeletonLandmarkSchema = z.object({
  x: z.number(),
  y: z.number(),
  z: z.number(),
  visibility: z.number(),
});

// One saved frame of a real, live-tracked skeleton -- see workoutSetEntries.skeletonFrames'
// own comment for why this exists (real per-frame Vision joints, saved once during capture, so
// video-analysis-dialog.tsx's skeleton replay has something real to draw for an iOS-tracked set
// without re-running a different model against the stored video). landmarks is normalized 0-1
// image-space (what the replay canvas draws directly); worldLandmarks is the same aspect-
// corrected pixel-space pose-tracking.ts's own angle math already expects (see
// visionJointsToWorldLandmarks) -- both carried together so the replay's Angle tool keeps
// working on an iOS-tracked set the same as it does on a freshly re-analyzed Android one.
export const skeletonReplayFrameSchema = z.object({
  t: z.number(),
  landmarks: z.array(skeletonLandmarkSchema),
  worldLandmarks: z.array(skeletonLandmarkSchema),
});

export const formFaultSchema = z.object({
  code: z.string(),
  label: z.string(),
});

/** A NUMBER THE CAMERA MEASURED IS NEVER REFUSED FOR BEING IMPLAUSIBLE (Rule #1, 2026-11-29).
 *  These fields carried ranges (a sprint under 120s, a stride under 3m, a wrist under 60 m/s). A
 *  take that measured outside one failed validation and the whole save came back 400: the data
 *  was turned away for being wrong, which is the one thing that cannot be calibrated. Any finite
 *  number is stored; whether it is believable is for the report to say, not the door. */
const measuredNumber = z.number().refine((n) => Number.isFinite(n), "must be a finite number");

export const createSkillSessionLogSchema = z.object({
  // THE SAME BLOB THE WORKOUT PATH HAS CARRIED SINCE 2026-09-16. A skill capture had nowhere to
  // write one until 2026-10-07 (see skillSessionLogs.trackingDiagnostics), so a sprint or a
  // mechanics drill that went wrong left no account of itself. Optional, so an older client that
  // sends none still logs its capture -- the diagnostics are never what a save depends on.
  // Lazy because trackingDiagnosticsSchema is declared further down this file and a plain
  // reference here reads it before assignment. Same schema, same stripping behaviour.
  trackingDiagnostics: z.lazy(() => diagnosticsThatNeverRefuseASave),
  skillAssignmentId: z.number(),
  skillProgramDayId: z.number(),
  skillProgramExerciseId: z.number(),
  trackingLevel: z.enum(["sprint", "mechanics"]),
  // Both optional and both new -- older clients (or a capture with no
  // set-pager context) omit them and get the pre-existing "just append a
  // row" behavior. date lets a capture taken while viewing a specific day
  // (which may not be today) attribute correctly to THAT day's skillDayLogs
  // occurrence rather than always assuming "now"; setNumber slots the
  // capture into a specific Set N the same way a manual entry does, so
  // recording while the sheet is showing Set 2 actually fills Set 2 instead
  // of just appending to an undifferentiated list.
  date: z.string().trim().optional(),
  setNumber: z.number().int().min(1).max(50).optional(),
  elapsedSeconds: measuredNumber.optional().nullable(),
  distanceYards: z.number().min(0).max(200).optional().nullable(),
  presetId: z.string().trim().max(20).optional().nullable(),
  // "side"/"front_behind" are sprint's vocabulary, "face_on"/"down_the_line"
  // are mechanics' -- one shared text column (see skillSessionLogs), just
  // validated against whichever tracking level actually sent it.
  cameraAngle: z.enum(["side", "front_behind", "face_on", "down_the_line"]).optional().nullable(),
  faults: z.array(formFaultSchema).optional().nullable(),
  hipShoulderSeparationDeg: measuredNumber.optional().nullable(),
  weightTransferPct: measuredNumber.optional().nullable(),
  hipRotationDeg: measuredNumber.optional().nullable(),
  armSlotDeg: measuredNumber.optional().nullable(),
  armSlotLabel: z.enum(["overhand", "three-quarter", "sidearm"]).optional().nullable(),
  wellSequenced: z.boolean().optional().nullable(),
  // "throw" mode only -- see MechanicsResult.peakWristSpeedMps's own
  // comment for why this is a proxy (wrist speed, not the thrown object's
  // own exit velocity -- there's no ball/implement detection here).
  peakWristSpeedMps: measuredNumber.optional().nullable(),
  // Both modes -- see MechanicsResult.strideLengthM's own comment.
  strideLengthM: measuredNumber.optional().nullable(),
  // "throw" mode only -- see the matching MechanicsResult fields' own
  // comments in mechanics-tracking.ts.
  elbowExtensionDeg: measuredNumber.optional().nullable(),
  releaseHeightM: measuredNumber.optional().nullable(),
  setPointPauseSeconds: measuredNumber.optional().nullable(),
  // Both modes -- see MechanicsResult.kneeBendDepthDeg's own comment.
  kneeBendDepthDeg: measuredNumber.optional().nullable(),
  // Opt-in only -- set when the athlete explicitly chooses "Save clip for
  // coach" after a capture (see MechanicsTrackerDialog); absent otherwise.
  videoUrl: z.string().trim().max(500).optional().nullable(),
  // Exact mirror of workoutSetEntries.videoFavorited -- the athlete's own
  // "never auto-delete this one" choice, only meaningful (and only shown
  // client-side) alongside videoUrl above. Ignored server-side when videoUrl
  // is absent, same as the exercise side's equivalent field.
  videoFavorited: z.boolean().optional(),
});

// A hand-typed value for one specific planned set of a drill -- the skill
// sheet's equivalent of updating one of workoutSetEntries' reps/weight
// fields. Exactly one of the two is meaningful per trackingLevel (see the
// route): elapsedSeconds for a sprint-type drill (a real number, so it
// counts the same way everywhere a camera-timed 40 would), manualResult
// free text for everything else. Either can be sent as null to clear it.
export const upsertSkillSetEntrySchema = z
  .object({
    date: z.string().trim().min(1),
    elapsedSeconds: z.number().min(0).max(120).optional().nullable(),
    manualResult: z.string().trim().max(200).optional().nullable(),
  })
  .refine((data) => data.elapsedSeconds !== undefined || data.manualResult !== undefined, {
    message: "Provide a value to save",
  });

export type UpsertSkillSetEntryInput = z.infer<typeof upsertSkillSetEntrySchema>;

export const setSkillSessionAnnotationSchema = z.object({
  imageUrl: z.string().trim().max(500).min(1),
});

// Full replacement, not a patch -- the settings form always has a value for
// every field (pre-filled with whatever's currently effective, default or
// override), so there's never a partial submission to reconcile. Bounds
// come from SKILL_FAULT_THRESHOLD_BOUNDS so this can't drift from what the
// UI itself enforces.
export const updateSkillFaultThresholdsSchema = z.object({
  minAccelerationLeanDeg: z.coerce
    .number()
    .min(SKILL_FAULT_THRESHOLD_BOUNDS.minAccelerationLeanDeg.min)
    .max(SKILL_FAULT_THRESHOLD_BOUNDS.minAccelerationLeanDeg.max),
  hipDropRatioThreshold: z.coerce
    .number()
    .min(SKILL_FAULT_THRESHOLD_BOUNDS.hipDropRatioThreshold.min)
    .max(SKILL_FAULT_THRESHOLD_BOUNDS.hipDropRatioThreshold.max),
  lowWeightTransferPct: z.coerce
    .number()
    .min(SKILL_FAULT_THRESHOLD_BOUNDS.lowWeightTransferPct.min)
    .max(SKILL_FAULT_THRESHOLD_BOUNDS.lowWeightTransferPct.max),
  lowHipRotationDeg: z.coerce
    .number()
    .min(SKILL_FAULT_THRESHOLD_BOUNDS.lowHipRotationDeg.min)
    .max(SKILL_FAULT_THRESHOLD_BOUNDS.lowHipRotationDeg.max),
  lowSeparationDeg: z.coerce
    .number()
    .min(SKILL_FAULT_THRESHOLD_BOUNDS.lowSeparationDeg.min)
    .max(SKILL_FAULT_THRESHOLD_BOUNDS.lowSeparationDeg.max),
  sequencingToleranceMs: z.coerce
    .number()
    .min(SKILL_FAULT_THRESHOLD_BOUNDS.sequencingToleranceMs.min)
    .max(SKILL_FAULT_THRESHOLD_BOUNDS.sequencingToleranceMs.max),
});

export const repBreakdownEntrySchema = z.object({
  repNumber: z.number(),
  peakVelocityMps: z.number(),
  meanVelocityMps: z.number(),
  concentricSeconds: z.number(),
  // How long into the concentric phase peak velocity was reached -- see
  // bar-tracking.ts's RepBreakdown comment. Optional since sets logged
  // before this field existed won't have it.
  //
  // NULLABLE, AND LEAVING THAT OFF REJECTED WHOLE WORKOUTS.
  //
  // ".optional()" accepts undefined and refuses null, and this field is null on any rep whose
  // trace was too coarse to locate the peak (MIN_SAMPLES_TO_PEAK -- the client type says
  // "number | null" and its own comment says a consumer must render the absence). So one shaky
  // rep in a set made the POST 400 with "Expected number, received null", and because the whole
  // day is submitted as one payload, the ENTIRE log was refused: every exercise, not just the
  // tracked set. The client then classified a 400 as a permanent rejection -- correctly, it is
  // one -- so it was never queued for retry either, and the athlete's session was gone.
  //
  // The reasoning that produced ".optional()" is right there in the old comment and it was only
  // half the question: it covers a field that is ABSENT on an older row, and says nothing about
  // a field that is PRESENT and null on a new one.
  timeToPeakVelocitySeconds: z.number().optional().nullable(),
  // See bar-tracking.ts's RepBreakdown.eai comment -- OVR's own "EAI" column, reverse-
  // engineered as peakVelocityMps / timeToPeakVelocitySeconds. Optional for the same reason as
  // timeToPeakVelocitySeconds above: sets logged before this field existed won't have it.
  // Nullable for the same reason as it too -- it is that value's divisor, so it is null exactly
  // when that one is.
  eai: z.number().optional().nullable(),
  startT: z.number(),
  endT: z.number(),
  depthDeg: z.number().optional().nullable(),
  velocityCurve: z
    .array(z.object({ positionCm: z.number(), velocityMps: z.number() }))
    .optional(),
  // This rep's vertical range of motion, and (when a load was entered) its
  // peak concentric power -- same per-rep granularity as the fields above,
  // just added alongside them rather than as a separate array.
  romCm: z.number().optional().nullable(),
  peakPowerWatts: z.number().optional().nullable(),
  meanPowerWatts: z.number().optional().nullable(),
  // The eccentric (lowering) phase immediately preceding this rep's
  // concentric lift -- null for rep 1 when the set starts from a dead
  // stop (nothing to lower first).
  eccentricSeconds: z.number().optional().nullable(),
  eccentricVelocityMps: z.number().optional().nullable(),
  // THE THREE WINDOWS THIS REP WAS MEASURED OVER -- diagnostics only, nothing computes from them.
  // Declared here the day they were added: a zod object strips what it does not declare, with no
  // error anywhere, and that has bitten twice. They exist because the 2026-10-06 mean bug (whole
  // phase's distance over the drive window's time) was invisible in every export, and because a
  // rep with a long LEAD-IN and two reps MERGED into one are indistinguishable in every other
  // field -- on the shoulder press that same day, rep 9 read phaseRom 93.4 against a driveRom of
  // 66.0 on a set whose reps were 63-68, which is a merge, in one line.
  windows: z
    .object({
      phaseSeconds: z.number(),
      travelSeconds: z.number(),
      driveSeconds: z.number(),
      phaseRomCm: z.number(),
      driveRomCm: z.number(),
      driveSamples: z.number(),
      driveFellBackToTravel: z.boolean(),
      // WHERE THE PHASE'S OWN EDGES LANDED. The drive and travel windows are strict subsets of
      // the phase, so the phase is a CEILING on both -- and the 2026-10-07 refit found a bench
      // whose phase (0.464s) was already shorter than the sensor's concentric (0.504s), which no
      // trim fraction could reach past. That was only visible by replaying the corpus offline,
      // because the export carried the window lengths and nothing about the edges. Optional so a
      // capture written before they existed still parses.
      //
      // openSpeedFraction near 0 means the phase opened at the turnaround, where a sensor puts
      // it; well above 0 means it opened after the bar was already moving. A gapBefore/After of a
      // sample or two beside a short window says the concentric was CLIPPED rather than paused.
      // phaseSamples with sampleIntervalSeconds is the resolution floor: at ~30Hz a 0.5s
      // concentric is fifteen samples, so one sample either way is 7% and an 8% shortfall may be
      // rounding rather than a fault.
      phaseSamples: z.number().optional(),
      sampleIntervalSeconds: z.number().optional(),
      openSpeedFraction: z.number().nullable().optional(),
      closeSpeedFraction: z.number().nullable().optional(),
      gapBeforeSeconds: z.number().nullable().optional(),
      gapAfterSeconds: z.number().nullable().optional(),
      // WHAT THE PEAK WAS BEFORE THE FLOOR, AND WHAT IT WAS READ FROM. trace.repPeaksFlooredToMean
      // is a COUNT, so a mild floor and a catastrophic one read identically: the 2026-10-08
      // Romanian deadlift floored all four reps and reported peak = mean = 0.72 against the
      // sensor's 1.70 (-57.6%) with "4" as the only evidence in the file. The floor fires on
      // rawPeak < mean, which is impossible for one quantity and ordinary for two -- the mean is
      // net displacement over elapsed time, the raw peak is a 95th percentile of the
      // CONFIDENCE-FILTERED instantaneous speeds, and the samples that filter removes are biased
      // fast because the quickest part of a rep is where the hands blur. These four separate a
      // biased pool from a bad speed series on the next take instead of by argument.
      // Diagnostics only; the floor still fires exactly as before. See bar-tracking.ts.
      rawPeakMps: z.number().nullable().optional(),
      peakFloored: z.boolean().nullable().optional(),
      peakCapped: z.boolean().nullable().optional(),
      peakSamplesInWindow: z.number().nullable().optional(),
      peakSamplesBelowConfidence: z.number().nullable().optional(),
      peakUsedRawFallback: z.boolean().nullable().optional(),
      // THE HOLE INSIDE THE PHASE. gapBefore/After are the dead time beside a phase; this is the
      // largest sample gap within it, the share of the rep's distance that fell inside that gap,
      // and whether the two together starved the rep (bar-tracking.ts, SAMPLE_STARVED_*). The
      // 2026-11-05 Romanian deadlift's rep 1: a 0.239s hole holding 61% of a 48.6cm phase, both
      // neighbouring gaps 0, reported 45.6cm against the sensor's 61.2.
      largestGapSeconds: z.number().nullable().optional(),
      distanceInLargestGapShare: z.number().nullable().optional(),
      sampleStarved: z.boolean().nullable().optional(),
      // How long the segmenter's phase ran on past the rep's rest at the top (bar-tracking.ts,
      // restArrivalAfterPeak, round ten 2026-11-05).
      heldAtTopSeconds: z.number().nullable().optional(),
      // How long the phase sat at the bottom before the bar last left it (bar-tracking.ts,
      // lastDepartureFromBottom, round forty 2026-12-15).
      heldAtBottomSeconds: z.number().nullable().optional(),
    })
    .optional()
    .nullable(),
});

export const armPathTraceSchema = z.object({
  left: keepFirst(barPathPointSchema, 7200),
  right: keepFirst(barPathPointSchema, 7200),
});

// One entry per rep of a bilateral lower-body lift, comparing how fast each
// knee extended during that rep's drive phase -- see pose-tracking.ts's
// computeLegDriveAsymmetry. asymmetryPercent is relative to whichever side
// drove faster, so 0 is perfectly even and higher means a bigger gap.
export const legDriveAsymmetryEntrySchema = z.object({
  repNumber: z.number(),
  leftDriveDegPerSec: z.number(),
  rightDriveDegPerSec: z.number(),
  asymmetryPercent: z.number(),
  dominantSide: z.enum(["left", "right"]),
});

// Same shape as legDriveAsymmetryEntrySchema above, but velocity (m/s)
// instead of angular drive rate -- see bar-tracking.ts's
// computeArmDriveAsymmetry for why a press/pull's two arms are compared by
// speed rather than a joint angle.
export const armDriveAsymmetryEntrySchema = z.object({
  repNumber: z.number(),
  leftVelocityMps: z.number(),
  rightVelocityMps: z.number(),
  asymmetryPercent: z.number(),
  dominantSide: z.enum(["left", "right"]),
});

// See bar-tracking.ts's computeRepTrustScores.
export const repTrustScoreSchema = z.object({
  repNumber: z.number(),
  score: z.number(),
  label: z.enum(["high", "medium", "low"]),
  notes: z.array(z.string()),
});

// Same shape as repTrustScoreSchema above minus repNumber -- see pose-tracking.ts's
// SetTrustScore, for the best-of-set modes (med-ball, kb-swing, swing) that have exactly one
// confidence reading per set rather than one per rep.
export const setTrustScoreSchema = z.object({
  score: z.number(),
  label: z.enum(["high", "medium", "low"]),
  notes: z.array(z.string()),
});

// One detected throw within a med-ball recording (see pose-tracking.ts's detectThrowReps and
// av-medball-tracker-dialog.tsx's per-rep blend) -- repNumber is 1-indexed, chronological.
export const medBallRepBreakdownEntrySchema = z.object({
  repNumber: z.number(),
  peakSpeedMps: z.number(),
  trust: setTrustScoreSchema,
  // Added 2026-10-01 for the OVR comparison: the sensor sits on a box with its tether pulled out
  // HORIZONTALLY, so it reads the component of the hand's motion along the room's horizontal,
  // not the in-plane speed above. peakHorizontalSpeedMps is the ball's image-x speed (95th
  // percentile over the throw, same pool as peakSpeedMps); ballSpeedMps and wristSpeedMps are
  // the two witnesses BEFORE the blend, so a sensor comparison can say which one was right
  // instead of only how the blend did. Each optional: older rows and takes with one witness.
  peakHorizontalSpeedMps: z.number().nullable().optional(),
  ballSpeedMps: z.number().nullable().optional(),
  wristSpeedMps: z.number().nullable().optional(),
});

// What the camera/AI pipeline was actually doing during this specific recording -- device,
// lens, the resolution/frame-rate format the native side negotiated, and whether continuous
// AF/AE had settled by the time telemetry was sampled (see AvBodyTrackingPlugin.swift's
// startTelemetryTimer). Parsed client-side from the native diagnostic log at the moment a
// recording finishes (see native-av-preview.ts's extractCaptureDeviceInfo) -- this is
// session-level context, not a tracked data point, which is why it's one JSON blob rather than
// its own columns the way every other tracking-mode's numbers get.
export const captureDeviceInfoSchema = z.object({
  deviceModel: z.string().optional().nullable(),
  systemVersion: z.string().optional().nullable(),
  lens: z.string().optional().nullable(),
  activeFormat: z.string().optional().nullable(),
  focusMode: z.string().optional().nullable(),
  exposureMode: z.string().optional().nullable(),
  aiPipeline: z.string().optional().nullable(),
  focusSettled: z.boolean().optional().nullable(),
  exposureSettled: z.boolean().optional().nullable(),
  telemetrySamples: z.number().optional().nullable(),
  adjustingFocusSampleCount: z.number().optional().nullable(),
  adjustingExposureSampleCount: z.number().optional().nullable(),
  lensSwitches: z.number().optional().nullable(),
  zoomFactor: z.number().optional().nullable(),
});

// Pipeline-level diagnostics for a single tracked set -- why tracking succeeded or failed, and
// what each stage (calibration, body-pose detection, object/implement detection) actually saw
// along the way. Distinct from captureDeviceInfo above (device/lens/format context only) and
// from trustScores (per-rep confidence on already-successful tracking) -- this is the "what
// actually happened in the pipeline" record, most valuable on a set that came back with no
// tracked data at all (see av-bar-tracker-dialog.tsx's saveEmptyAndWarn and its siblings),
// where every other field on this row is empty and this is the only place left to look. Built
// client-side by tracking-diagnostics.ts's buildTrackingDiagnostics from data every AV tracker
// dialog already has in hand (the raw per-frame Vision output, the calibration result) --
// nothing new captured natively, just packaged and persisted instead of discarded.
/** EVERY COLUMN ON workoutSetEntries THAT ONLY A CAMERA CAPTURE CAN WRITE.
 *
 * This exists because the admin tracking report -- the entire feedback loop for the capture
 * pipeline -- decides whether a set ran through the camera by asking whether any of these is
 * set, and it used to ask about four of them: trackingDiagnostics, peakVelocityMps,
 * barPathDeviationCm and jumpHeightCm. Those four cover bar-path and jump captures and NOTHING
 * else, so a kettlebell swing, a med-ball throw, a golf or baseball swing, a sprint and a sled
 * push were invisible on that page no matter how they went. Five capture modes with no feedback
 * loop at all, and the page gave no sign they were missing -- an absent row and a mode nobody
 * filmed look identical.
 *
 * So the list is the whole set rather than a useful-looking subset, and it lives here beside the
 * table instead of inside the query. `shared/camera-columns-are-classified.test.ts` derives the
 * table's real column list and fails on any column that is in neither this array nor
 * NON_CAMERA_SET_COLUMNS -- adding a capture mode therefore cannot silently skip this step, which
 * is exactly how the five above were missed.
 *
 * What is deliberately NOT here: formCheckVideoUrl and videoUploadedAt (an athlete can upload a
 * form video by hand, with no tracking involved), formCheckFlag and isPr (a coach or the server
 * writes those), and the plain logged columns. Keeping those out is what stops the report
 * filling with sets nobody pointed a camera at.
 */
export const CAMERA_DERIVED_SET_COLUMNS = [
  "peakVelocityMps",
  "meanVelocityMps",
  "concentricSeconds",
  "eccentricSeconds",
  "barPathDeviationCm",
  "barPathTrace",
  "formFaults",
  "repBreakdown",
  "armPathTrace",
  "peakPowerWatts",
  "meanPowerWatts",
  "eccentricMeanVelocityMps",
  "romCm",
  "meanEai",
  "velocityLossPercent",
  "jumpHeightCm",
  "jumpDistanceCm",
  "groundContactSeconds",
  "reactiveStrengthIndex",
  "jumpBreakdown",
  "swingSeparationDeg",
  "swingTempoRatio",
  "swingBackswingMs",
  "swingDownswingMs",
  "swingHeadSwayCm",
  "swingTrustScore",
  "medBallPeakSpeedMps",
  "medBallReleaseHeightCm",
  "medBallTrustScore",
  "medBallRepBreakdown",
  "kbSwingPeakSpeedMps",
  "kbSwingPeakHeightCm",
  "kbSwingTrustScore",
  "horizontalLoadElapsedSeconds",
  "horizontalLoadDistanceYards",
  "horizontalLoadAvgSpeedYardsPerSec",
  "legDriveAsymmetry",
  "armDriveAsymmetry",
  "trustScores",
  "trustScorePct",
  "captureDeviceInfo",
  "trackingDiagnostics",
  "skeletonFrames",
  "skeletonFramesPath",
] as const;

/**
 * WHAT PROVES A CAPTURE HAPPENED -- the membership test for the tracking report.
 *
 * Every column above is camera-derived, but they do not all mean the same thing.
 * `captureDeviceInfo` describes the PHONE -- its model, the negotiated format, the lens. It is
 * stamped when the camera is available, not when a take is produced, so a set nobody ever
 * recorded can carry it while carrying nothing else. Membership on "any camera column" therefore
 * put sets that were never performed onto the report, reading as "No data points recorded for
 * this set" -- indistinguishable from a capture that ran and failed, which is the one thing this
 * report exists to make distinguishable. Reported from a real session on 2026-09-21: three
 * Medicine Ball sets and several others the athlete had not done yet.
 *
 * So the report asks for a column that only a capture can write. A capture that FAILED still
 * qualifies, because a refused take writes `trackingDiagnostics` saying why (saveEmptyAndWarn in
 * the tracker dialogs) -- that is the whole point of that blob, and it is what keeps this
 * narrowing from repeating the three silent drops this query has already suffered. A set with
 * device info and nothing else is not a failed capture; it is a set that was never filmed.
 *
 * `skeletonFrames` and `trustScores` stay IN: both are produced by an analysis run, not by the
 * camera merely existing.
 */
export const CAMERA_CAPTURE_EVIDENCE_COLUMNS = CAMERA_DERIVED_SET_COLUMNS.filter(
  (c) => c !== "captureDeviceInfo",
);

/**
 * PRESENT IS NOT THE SAME AS MEASURED.
 *
 * A refused take writes EMPTY_REP_METRICS (av-bar-tracker-dialog.tsx), and the TYPE does not
 * offer null for some of those fields -- `concentricSeconds` and `eccentricSeconds` are written
 * as 0, and `barPathTrace`, `repBreakdown` and `formFaults` as []. Every one of them is
 * non-null, so `isNotNull` reads all five as evidence that a capture happened, and a set carrying
 * nothing but zeros and empty arrays sat on the tracking report forever reading "No data points
 * recorded for this set". Reported on 2026-09-22 against Barbell Shoulder Press and Machine
 * Chest Fly sets the athlete had never filmed: "Videos that haven't been filmed yet should not
 * be showing up in the ar diagnosis."
 *
 * This is the SECOND time this report has admitted sets nobody recorded -- captureDeviceInfo was
 * the first, and the fix then was to drop one column. The shape of the mistake is the same both
 * times: treating the presence of a field as proof of a take. So these columns are listed as
 * needing a MEANINGFUL value rather than merely a present one, and the query asks accordingly.
 *
 * A genuinely refused capture still qualifies, through `trackingDiagnostics` -- the blob that
 * exists precisely to say why a take produced nothing. That is the difference between a capture
 * that ran and failed (which this report exists to show) and a set that was never filmed.
 */
export const CAMERA_EVIDENCE_NEEDS_A_VALUE = {
  // Kept for the one case the general rule cannot see: a TEXT or JSON column whose empty value
  // is a string rather than an array. Nothing is in it today; the rule below covers the rest.
  alwaysMeaningful: [] as readonly string[],
} as const;

/** The rest of workoutSetEntries, listed for the same reason: so the classification test can
 * tell "considered and ruled out" apart from "nobody looked at it yet". */
export const NON_CAMERA_SET_COLUMNS = [
  "id",
  "logEntryId",
  "setNumber",
  "side",
  "rpe",
  "reps",
  "weight",
  "weightUnit",
  "bandColor",
  "boxHeight",
  "boxHeightUnit",
  "formCheckVideoUrl",
  "formCheckFlag",
  "videoAttachReason",
  "isPr",
  "videoFavorited",
  "videoUploadedAt",
  "pendingDeletionAt",
  "staleAccountPendingDeletionAt",
  "weightLbs",
  "repsCount",
] as const;

/** See ObjectLockDiagnostics in client/src/lib/tracking-diagnostics.ts, which is the shape the
 * client actually sends, and AvObjectLockTelemetry in ios/App/App/AvBodyTrackingPlugin.swift,
 * which produces it. Declared as its own schema because the primary and secondary detectors ship
 * the identical shape and a copy-paste of twelve fields is a copy-paste of the next bug. */
// AvOverwatchFrameLog's columns, one entry per box (shared/overwatch-learning.ts names them).
const overwatchFrameLogSchema = z.object({
  v: z.number(),
  f: z.array(z.number()),
  k: z.array(z.number()),
  e: z.array(z.number()),
  s: z.array(z.number()),
  d: z.array(z.number()),
  r: z.array(z.number()),
  c: z.array(z.number()),
  y: z.array(z.number()),
  dropped: z.number(),
});

// The same log as it is saved since 2026-12-22: packed, every box kept (packOverwatchFrameLog).
const packedOverwatchFrameLogSchema = z.object({
  v: z.number(),
  packed: z.literal(1),
  n: z.number(),
  f: z.string().max(200_000),
  k: z.string().max(200_000),
  e: z.string().max(200_000),
  s: z.string().max(200_000),
  d: z.string().max(200_000),
  r: z.string().max(200_000),
  c: z.string().max(200_000),
  y: z.string().max(200_000),
  dropped: z.number(),
});

const objectLockDiagnosticsSchema = z.object({
  framesTracked: z.number(),
  framesLockHeld: z.number(),
  freshDetections: z.number(),
  freshDetectionsSeededOnLastBox: z.number().optional(),
  breaksLowConfidence: z.number(),
  breaksTrackerError: z.number().optional(),
  breaksNoObservation: z.number().optional(),
  // Locks started this take, and Vision's own words the first time a tracker threw (2026-12-08).
  trackersStarted: z.number().optional(),
  firstTrackerError: z.string().max(200).nullable().optional(),
  meanConfidenceAtBreak: z.number().optional().nullable(),
  breaksImplausibleJump: z.number(),
  breaksTrajectoryDisagreement: z.number(),
  breaksWristGate: z.number(),
  reclassifyConfirmations: z.number(),
  reclassifyCorrections: z.number(),
  candidatesRejectedByWristGate: z.number(),
  // Frames the arbiter refused to judge because the BODY read, not the object, was the suspect
  // one. Required like the rest: zero means "the body was steady all take", absent would mean
  // nothing at all, and the report says different things about those.
  framesBodySuspect: z.number(),
  // Of those, frames where a held lock was still followed and its box reported, unjudged
  // (2026-12-22). Optional: a build from before this sends none.
  framesReportedUnjudged: z.number().optional(),
  // Overwatch's three newer counters (2026-09-20), required like the rest: zero means "never
  // fired", absent would mean nothing at all. Motion correlation between hands and lock, size
  // and bounds rejections before the most-confident pick, and frozen (repeated) frames.
  breaksMotionDisagreement: z.number(),
  candidatesRejectedBySize: z.number(),
  candidatesSeenOfClass: z.number().optional(),
  candidatesOtherClass: z.number().optional(),
  candidatesRejectedByConfidence: z.number().optional(),
  bestCandidateConfidence: z.number().optional(),
  lowConfidenceAccepts: z.number().optional(),

  searchesSkippedForCadence: z.number().optional(),
  fullFrameSearches: z.number().optional(),
  framesFrozen: z.number(),
  maxAcceptedDistanceInYardsticks: z.number().optional(),
  yardstickSource: z.string().optional(),
  // WHAT OVERWATCH MEASURED ON EACH FRAME (2026-11-23), so its settings can be learned between
  // takes -- see AvOverwatchFrameLog in AvBodyTrackingPlugin.swift and shared/overwatch-learning.ts.
  // Declared the day it was added: zod strips what it does not declare, silently. Records and
  // gates nothing (Rule #1).
  frames: z.union([overwatchFrameLogSchema, packedOverwatchFrameLogSchema]).optional(),
});

/** Overwatch's frame-by-frame path on a take (client/src/lib/frame-handoff-read.ts). */
const frameHandoffRecordSchema = z
  .object({
    leads: z.boolean(),
    acted: z.boolean(),
    because: z.string().max(500),
    loggedReps: z.number().nullable(),
    handoff: z.object({ reps: z.number(), romCm: z.number().nullable(), meanVelocityMps: z.number().nullable(), peakVelocityMps: z.number().nullable() }).nullable(),
    before: z.object({ reps: z.number(), romCm: z.number().nullable(), meanVelocityMps: z.number().nullable(), peakVelocityMps: z.number().nullable() }).nullable(),
    ruler: z.enum(["clip_object", "take"]).nullable(),
    share: z.record(z.string(), z.number()),
    report: z
      .object({
        frames: z.number(),
        wonAlone: z.record(z.string(), z.number()),
        wonTogether: z.record(z.string(), z.number()),
        overruled: z.record(z.string(), z.record(z.string(), z.number())),
        unplaced: z.number(),
        disputed: z.number(),
        handoffs: z.number(),
        rulerRatio: z.record(z.string(), z.number().nullable()),
        earned: z.record(z.string(), z.object({ agreement: z.number(), earned: z.boolean() })),
        unmeasured: z.array(z.string().max(40)).max(20),
        clock: z.record(z.string(), z.object({ shiftMs: z.number(), agreement: z.number(), applied: z.boolean() })),
        settings: z.object({
          handTrust: z.number(),
          objectTrust: z.number(),
          evenMargin: z.number(),
          minConfidence: z.number(),
          maxSpeedMps: z.number(),
          ruler: z.enum(["hand", "object"]),
          unitsPerMetre: z.number(),
        }),
      })
      .nullable(),
    // Two saved forms. The parallel lists are what takes before 2026-12-22 sent; the packed form
    // (PackedHandoffFrameLog in client/src/lib/frame-handoff-read.ts) is the same frames at about
    // a third of the bytes. Both are declared so neither is stripped.
    frames: z
      .union([
        z.object({
          t: z.array(z.number()).max(1600),
          leftY: z.array(z.number().nullable()).max(1600),
          leftC: z.array(z.number().nullable()).max(1600),
          rightY: z.array(z.number().nullable()).max(1600),
          rightC: z.array(z.number().nullable()).max(1600),
          bodyY: z.array(z.number().nullable()).max(1600),
          bodyC: z.array(z.number().nullable()).max(1600),
          objectY: z.array(z.number().nullable()).max(1600),
          objectC: z.array(z.number().nullable()).max(1600),
          won: z.array(z.string().max(8)).max(1600),
        }),
        z.object({
          v: z.literal(2),
          n: z.number().int().min(0).max(1600),
          t0: z.number(),
          dt: z.string().max(20000),
          leftY: z.string().max(20000),
          leftC: z.string().max(20000),
          rightY: z.string().max(20000),
          rightC: z.string().max(20000),
          bodyY: z.string().max(20000),
          bodyC: z.string().max(20000),
          objectY: z.string().max(20000),
          objectC: z.string().max(20000),
          won: z.string().max(20000),
        }),
      ])
      .optional()
      .nullable(),
  })
  .optional()
  .nullable();

export const trackingDiagnosticsSchema = z.object({
  // HOW WELL THE CAMERA SAMPLED THIS TAKE. Derived from the timestamps the trace already carries
  // and computed identically for every capture mode, so a web tracker, a skill drill and a native
  // take all answer the same question the same way. It exists because a rep measured on FIVE
  // samples and a rep measured on twenty read identically in every other field: replaying the
  // 2026-10-07 Pendlay row, rep 8 spans 0.550s and holds five points on a take whose median
  // cadence is 29.4Hz, and nothing in any export said so. Declared here the day it was added --
  // zod strips what it does not declare, silently, which has now bitten three times.
  // Measured; gates nothing (Rule #1).
  sampling: z
    .object({
      samples: z.number(),
      spanSeconds: z.number(),
      medianIntervalSeconds: z.number(),
      effectiveHz: z.number(),
      largestGapSeconds: z.number(),
      // Gaps past three times the median -- the sampler having slept, as opposed to the cadence.
      dropouts: z.number(),
      secondsInDropouts: z.number(),
      // Not the native path's liveCoverage: that counts frames the CAPTURE discarded against a
      // nominal rate, this is what survived into the trace against the trace's own cadence.
      cadenceHeld: z.number(),
    })
    .nullable()
    .optional(),
  // WHAT THE OBJECT SYSTEM WAS, declared by the tracker -- see shared/capture-object-system.ts.
  // Declared here because zod STRIPS what it does not declare, silently, which has bitten this
  // blob twice; a declaration that never reached the database would be the same silence this
  // field exists to end.
  // A sprint timed from the finish line: its start's confidence and uncertainty (2026-11-24).
  sprintFinishView: z
    .object({
      startConfidence: z.number(),
      startUncertaintySeconds: z.number().nullable(),
      startTorsoPx: z.number().nullable(),
      setHoldSeconds: z.number(),
      notes: z.array(z.string().max(40)).max(8),
    })
    .nullable()
    .optional(),
  objectSystem: z
    .object({
      declared: z.enum(["coreml", "box", "none"]),
      coreMlClass: z.string().nullable(),
      secondaryCoreMlClass: z.string().nullable(),
      boxDetector: z.boolean(),
      reason: z.string(),
    })
    .nullable()
    .optional(),
  outcome: z.enum([
    "tracked",
    "empty_calibration_failed",
    "empty_no_clean_read",
    "empty_implausible_scale",
    "scale_free_only",
    // THE NUMBERS ARE SAVED ANYWAY. Scale was established and something about the take says it
    // may be wrong (an implausible bar path, a suspect ruler). The camera never rejects a take:
    // a wrong number can be compared against a bar sensor and calibrated, a refusal cannot.
    "scale_suspect",
    // The blob the phone sent did not pass validation. The SAVE still went through; this row keeps
    // which fields were wrong (validationIssues) so the fault can be found. Set by the server only.
    "diagnostics_unreadable",
  ]),
  validationIssues: z.array(z.string().max(300)).max(12).optional().nullable(),
  // The exact toast message shown to the athlete in the moment (see saveEmptyAndWarn) -- null
  // when outcome is "tracked".
  message: z.string().optional().nullable(),
  // THE REPS AND TEMPO OF A TAKE WHOSE SCALE WAS NOT USABLE.
  //
  // Undeclared until now, which meant zod stripped it on every single insert. The whole point of
  // this field is that a take with no trustworthy metres still counted its reps and timed them,
  // and the report reads it to say so -- so with it dropped, a bench press that had found 31 reps
  // was reported as "Logged 10 reps but tracking only found 0", the exact wrong conclusion, on a
  // set where the athlete was simultaneously being told the app got 31.
  //
  // Same failure as the scale-source fields before it: added on the client, rendered by the
  // report, never declared here. See the round-trip test in
  // shared/tracking-diagnostics-roundtrip.test.ts, which now covers this field by name.
  scaleFree: z
    .object({
      repCount: z.number(),
      concentricSeconds: z.number(),
      eccentricSeconds: z.number().optional().nullable(),
      velocityLossPercent: z.number().optional().nullable(),
      barPathDriftPercentOfRom: z.number().optional().nullable(),
      reps: z
        .array(
          z.object({
            repNumber: z.number(),
            concentricSeconds: z.number(),
            eccentricSeconds: z.number().optional().nullable(),
            timeToPeakVelocitySeconds: z.number(),
            relativePeakVelocity: z.number(),
            depthDeg: z.number().optional().nullable(),
          }),
        )
        .max(100)
        .optional(),
    })
    .optional()
    .nullable(),
  // analyzeAvRecording's own return value (AvBodyTrackingPlugin.swift's analyzeRecording) --
  // how many frames Vision looked at vs. how many it found a body in, and how long the
  // on-device pass took.
  recording: z
    .object({
      frameCount: z.number(),
      trackedFrameCount: z.number(),
      elapsedSeconds: z.number(),
      // What the recorded asset's own metadata claims its total length is, and what the
      // native AVAssetReader's read loop actually stopped on -- added to tell "the athlete's
      // take was genuinely short" apart from "analysis stopped early on a long recording,"
      // which frameCount/elapsedSeconds alone can't distinguish. Optional since older
      // persisted diagnostics (from before this field existed) never set it.
      assetDurationSeconds: z.number().optional(),
      readerStatus: z.string().optional(),
      readerErrorMessage: z.string().optional(),
      // The file read was interrupted (the app left the screen mid-analysis) and resumed.
      readerResumes: z.number().optional(),
      readerSecondsWaitingForForeground: z.number().optional(),
      // Depth through the whole take, 2026-12-22 (AvDepthThroughTake in the plugin,
      // client/src/lib/depth-through-take.ts): the distance LiDAR read at each wrist, ankle,
      // shoulder, hip and the object's box on every live frame of a 1x take. Records only.
      depthThroughTake: z
        .object({
          depthFrames: z.number(),
          samples: z.number(),
          map: z.string(),
          note: z.string().optional(),
          medianAgeS: z.number().optional(),
          tanHalfAcross: z.number().optional(),
          points: z.record(z.string(), z.object({ seen: z.number(), medianM: z.number(), p10M: z.number(), p90M: z.number(), widthOfViewM: z.number().optional() })),
          t: z.array(z.number()).optional(),
          series: z.record(z.string(), z.array(z.number())).optional(),
        })
        .optional(),
      // What became of each depth frame in the floor scan at Record (AvLidarFloorScan.counts,
      // 2026-12-29): how many arrived, why each was not a floor reading, the best floor share seen.
      lidarFloorScanCounts: z.record(z.string(), z.number()).optional(),
      // The 0.5x-with-LiDAR test, 2026-12-15 (AvMultiCamProbe in AvBodyTrackingPlugin.swift):
      // which camera pairs the phone can run at once and one live try. Records only.
      multiCam: z
        .object({
          multiCamSupported: z.boolean().optional(),
          deviceSets: z.array(z.array(z.string())).optional(),
          ultraWideWithLidar: z.boolean().optional(),
          ultraWideWithWide: z.boolean().optional(),
          devices: z
            .record(
              z.string(),
              z.object({
                multiCamFormats: z.number().optional(),
                maxMultiCamFps: z.number().optional(),
                multiCamFormatsWithDepth: z.number().optional(),
                // The LiDAR camera on its own (2026-12-17): can it give 120fps video with depth?
                formatsWithDepth: z.number().optional(),
                maxFpsWithDepth: z.number().optional(),
                formatsWithDepthAt120: z.number().optional(),
                sizeAtMaxFpsWithDepth: z.string().max(40).optional(),
                maxFpsAnyFormat: z.number().optional(),
              }),
            )
            .optional(),
          live: z
            .object({
              ran: z.boolean().optional(),
              note: z.string().max(300).optional(),
              hardwareCost: z.number().optional(),
              systemPressureCost: z.number().optional(),
              ultraWideFormat: z.string().max(40).optional(),
              ultraWideMaxFps: z.number().optional(),
              videoFrames: z.number().optional(),
              depthFrames: z.number().optional(),
              videoFps: z.number().optional(),
              depthFps: z.number().optional(),
              depthMap: z.string().max(40).optional(),
              seconds: z.number().optional(),
            })
            .optional(),
        })
        .optional(),
      // WHICH IMPLEMENTATION PRODUCED THIS TAKE. "live" means the trace was built from the
      // capture buffers while the athlete was still lifting; "file" is the post-capture
      // re-read, which is also the fallback whenever the live trace cannot be shown to be
      // complete. There are two feeders into one per-frame implementation now (see
      // AvBodyTrackingPlugin.swift's processFrame), and a calibration run against a stored
      // capture is worthless if nobody can say which one produced it.
      analysisPath: z.string().optional(),
      // Frames the live path let go rather than back the capture session up behind Vision.
      // Present only on the live path, and only ever a count that passed the acceptance gate
      // -- too many of these fails the take back to the file read instead.
      liveDroppedFrames: z.number().optional(),
      // WHY A TAKE IS ON THE FILE PATH, and the numbers the live gate saw. Twenty of twenty
      // captures in the 2026-09-28 export ran the file path and the report could not say why.
      liveAttempted: z.boolean().optional(),
      liveFallbackReason: z.string().optional(),
      liveCoverage: z.number().optional(),
      liveDropRate: z.number().optional(),
      // The shortfall in coverage: the frames the pipeline MEANT to process and did not get.
      // liveDropRate beside it counts every frame the capture discarded, most of which the
      // stride was going to skip anyway -- see the Swift side's missRate comment.
      liveMissRate: z.number().optional(),
      // WHAT THE COACH'S COPY ACTUALLY WROTE. The 720p upload copy kept one DELIVERED frame in
      // four until 2026-10-07, a divisor fitted to the camera's nominal 120fps applied to a feed
      // the capture had already thinned to ~30 -- so the saved clip ran at 6.0fps, measured off a
      // screen recording of the real player. Nothing in any export described the saved FILE, only
      // the analysis. Declared here because zod strips what it does not declare, silently, which
      // has cost three sessions of diagnostics already. Measured; gates nothing (Rule #1).
      videoAsset: z
        .object({
          framesDelivered: z.number().optional(),
          framesAppended: z.number().optional(),
          skippedForCadence: z.number().optional(),
          skippedNotReady: z.number().optional(),
          targetFrameRate: z.number().optional(),
          measuredFrameRate: z.number().optional(),
          largestGapSeconds: z.number().optional(),
          spanSeconds: z.number().optional(),
        })
        .optional(),
      // OVERWATCH'S OWN VERDICT, ON EVERY CAPTURE MODE. It judges every frame of every mode and
      // always has, but its numbers only ever rode inside `objectLock`, which is gated on the
      // CoreML detector being enabled -- so on jump, sprint, mechanics and horizontal_load it ran
      // and was discarded on every take, and `framesFrozen` (a tracker stuck on a frame, the one
      // failure overwatch exists to break) never reached an export on ANY mode. Nothing can be
      // learned from a number nobody writes down. Records and gates nothing (Rule #1).
      overwatch: z
        .object({
          framesJudged: z.number().optional(),
          framesFrozen: z.number().optional(),
          framesFrozenByImage: z.number().optional(),
          framesFrozenByLandmarks: z.number().optional(),
          longestFrozenRun: z.number().optional(),
          framesBodySuspect: z.number().optional(),
          framesWithYardstick: z.number().optional(),
          frozenLandmarkFrames: z.number().optional(),
        })
        .optional(),
      // How the phone was held, from CoreMotion -- see tracking-diagnostics.ts.
      cameraPitchDeg: z.number().optional(),
      cameraRollDeg: z.number().optional(),
      cameraTiltSamples: z.number().optional(),
      // The level reading in full: gravity's middle vector, the tilt's range, the raw accelerometer's tilt.
      cameraTiltDetail: z.record(z.string(), z.number()).optional(),
      // Analysis-time device/pipeline conditions -- see AvBodyTrackingPlugin.swift's own
      // comments on why each is worth reading. Optional for the same reason as
      // assetDurationSeconds above: persisted diagnostics from before these fields existed
      // never set them.
      visionFailureCount: z.number().optional(),
      thermalState: z.string().optional(),
      lowPowerModeEnabled: z.boolean().optional(),
      freeDiskSpaceBytes: z.number().optional(),
      maxInterFrameGapSeconds: z.number().optional(),
      /** The largest hole in the TRACE, beside the sampler's own gap above. Declared here because
       *  zod strips what it does not declare, silently -- which has cost two diagnostics. */
      maxTracedGapSeconds: z.number().optional(),
      /** Per-wrist unseen time, 2026-11-11. Declared for the same reason as the line above. */
      wristGaps: z
        .object({
          left: z.number().optional(),
          right: z.number().optional(),
          either: z.number().optional(),
          working: z.number().optional(),
          workingSide: z.string().optional(),
        })
        .optional(),
      /** How many people were in view, 2026-11-30. See AvBodyTrackingPlugin.athlete(among:state:). */
      bodiesInView: z
        .object({
          mostInOneFrame: z.number().optional(),
          framesWithSeveral: z.number().optional(),
          framesObjectNamedAthlete: z.number().optional(),
          handoversByObject: z.number().optional(),
          handoversByCentre: z.number().optional(),
          body3DOfAnotherPerson: z.number().optional(),
          handsOfAnotherPerson: z.number().optional(),
          /** One row per frame with several people: see AvBodyTrackingPlugin.logChoice. */
          choices: z.array(z.array(z.number()).max(8)).max(300).optional(),
          /** Who did the lift, decided after the take. See the-lifter-among-several-people.ts. */
          afterTheTake: z
            .object({
              people: z.number().optional(),
              framesWithSeveralPeople: z.number().optional(),
              scores: z
                .array(
                  z.object({
                    handTravel: z.number().optional(),
                    atTheObjectShare: z.number().nullable().optional(),
                    frames: z.number().optional(),
                    followedByPhoneShare: z.number().optional(),
                    followsTheObject: z.number().nullable().optional(),
                    shouldersOverHands: z.number().nullable().optional(),
                  }),
                )
                .max(4)
                .optional(),
              handsAtTheBar: z.number().optional(),
              decidedBy: z.enum(["hand_travel", "under_the_bar"]).optional(),
              paths: z.array(z.array(z.array(z.number()))).optional(),
              framesSwapped: z.number().optional(),
              framesLifterMissing: z.number().optional(),
              changedThePerson: z.boolean().optional(),
            })
            .nullable()
            .optional(),
        })
        .optional(),
      /** MediaPipe beside Apple's body tracker, 2026-12-06. See client/src/lib/second-skeleton-runner.ts. */
      secondSkeleton: z
        .object({
          ran: z.boolean().optional(),
          durationMs: z.number().optional(),
          samplesRead: z.number().optional(),
          searched: z.number().optional(),
          foundBySearch: z.number().optional(),
          stoppedEarlyBecause: z.string().nullable().optional(),
          timing: z
            .object({
              openedAfterMs: z.number().nullable().optional(),
              evenPassMs: z.number().nullable().optional(),
              appleReadyAfterMs: z.number().nullable().optional(),
              searchMs: z.number().nullable().optional(),
            })
            .optional(),
          reads: z
            .object({
              reads: z.number(),
              seekFailed: z.number(),
              noPose: z.number(),
              notPlausible: z.number(),
              onePersonAsked: z.number(),
              onePersonFound: z.number(),
              slowestReadMs: z.number(),
            })
            .nullable()
            .optional(),
          unavailableBecause: z.string().max(500).nullable().optional(),
          samplesWithBody: z.number().optional(),
          agreement: z
            .object({
              framesCompared: z.number().optional(),
              jointsCompared: z.number().optional(),
              medianErrorTorso: z.number().nullable().optional(),
              transform: z.string().nullable().optional(),
              timeOffsetSeconds: z.number().nullable().optional(),
              usable: z.boolean().optional(),
              notUsedBecause: z.string().nullable().optional(),
            })
            .optional(),
          framesFilled: z.number().optional(),
          jointsFilled: z.record(z.string(), z.number()).optional(),
          jointsReplacedAsJumped: z.number().optional(),
          disputesKept: z.number().optional(),
          otherPersonSkipped: z.number().optional(),
          // MediaPipe's first person was not the lifter and another in the same picture was (2026-12-08).
          lifterChosenAmongSeveral: z.number().optional(),
          usedAlone: z.boolean().optional(),
          teaching: z
            .object({
              confidenceAtLeast: z.number().optional(),
              frames: z.number().optional(),
              joints: z.record(z.string().max(40), z.object({ n: z.number(), dx: z.number(), dy: z.number() })).optional(),
              errorMedianTorso: z.number().nullable().optional(),
              errorP90Torso: z.number().nullable().optional(),
            })
            .optional(),
          learnedVersion: z.string().max(80).nullable().optional(),
          /** When MediaPipe stepped in and what it did to each joint's blind time
           *  (client/src/lib/second-skeleton-effect.ts). Seconds on the bar trace's clock. */
          effect: z
            .object({
              framesBefore: z.number().optional(),
              framesAfter: z.number().optional(),
              longestUnseenSeconds: z
                .record(z.string().max(40), z.object({ before: z.number().nullable(), after: z.number().nullable() }))
                .optional(),
              spans: z
                .array(
                  z.object({
                    what: z.string().max(10),
                    joint: z.string().max(40).optional(),
                    from: z.number(),
                    to: z.number(),
                    n: z.number(),
                  }),
                )
                .max(150)
                .optional(),
              spansDropped: z.number().optional(),
            })
            .optional(),
        })
        .optional(),
      /** RTMPose, a third skeleton beside Apple's and MediaPipe's, 2026-12-18. RECORDED ONLY: no
       *  scale, rep or shown number reads it. See client/src/lib/third-skeleton.ts. */
      thirdSkeleton: z
        .object({
          model: z.string().max(80).optional(),
          ran: z.boolean().optional(),
          unavailableBecause: z.string().max(500).nullable().optional(),
          durationMs: z.number().optional(),
          readMs: z.number().optional(),
          modelLoadMs: z.number().nullable().optional(),
          readsPlanned: z.number().optional(),
          framesRead: z.number().optional(),
          framesWithBox: z.number().optional(),
          cutShortByBudget: z.boolean().optional(),
          transform: z.string().max(20).optional(),
          clockOffsetSeconds: z.number().optional(),
          readIntervalSeconds: z.number().nullable().optional(),
          bothWristsSeenShare: z.number().nullable().optional(),
          longestUnseenSeconds: z.record(z.string().max(40), z.number().nullable()).optional(),
          legRuler: z
            .object({
              leftUnits: z.number().nullable().optional(),
              rightUnits: z.number().nullable().optional(),
              bothUnits: z.number().nullable().optional(),
              frames: z.number().optional(),
            })
            .optional(),
          rememberedLegMetres: z.number().nullable().optional(),
          legRulerScale: z.number().nullable().optional(),
          wristAgreement: z
            .object({
              withApple: z.object({ medianTorso: z.number().nullable(), pairs: z.number() }).optional(),
              withMediapipe: z.object({ medianTorso: z.number().nullable(), pairs: z.number() }).optional(),
            })
            .optional(),
        })
        .optional(),
      /** The detector on the saved copy of the take, 2026-12-21: how much it read and the plate it
       *  followed. See client/src/lib/plate-reader-runner.ts and plate-ruler.ts. */
      plateReader: z
        .object({
          model: z.string().max(80).optional(),
          ran: z.boolean().optional(),
          unavailableBecause: z.string().max(500).nullable().optional(),
          durationMs: z.number().optional(),
          modelLoadMs: z.number().nullable().optional(),
          readsPlanned: z.number().optional(),
          seedReads: z.number().optional(),
          seedMs: z.number().optional(),
          seedInput: z.number().optional(),
          regionReads: z.number().optional(),
          regionMs: z.number().optional(),
          cutShortByBudget: z.boolean().optional(),
          coversWholeTake: z.boolean().optional(),
          // Reads that were the picture from before the seek, seeks never answered, and whether a
          // leading plate got its even read (2026-12-22, plate-reader.ts / plate-reader-runner.ts).
          staleRetries: z.number().optional(),
          staleDropped: z.number().optional(),
          seekTimeouts: z.number().optional(),
          // How hazy the take's picture measured (2026-12-29, client/src/lib/haze.ts). Recorded only.
          hazeLevel: z.number().nullable().optional(),
          evenReadDone: z.boolean().optional(),
          waitedPastBudgetMs: z.number().optional(),
          region: z.object({ x: z.number(), y: z.number(), side: z.number() }).nullable().optional(),
          builtFrom: z.enum(["region", "seed"]).nullable().optional(),
          ruler: z
            .object({
              reads: z.number(),
              followed: z.number(),
              restingPlates: z.number(),
              movingPlates: z.number(),
              rest: z.object({ reads: z.number(), centreX: z.number(), top: z.number(), width: z.number(), height: z.number() }),
              moved: z.number(),
              whole: z.number(),
              heightPx: z.number(),
              heightFit: z.object({ slope: z.number(), intercept: z.number() }),
              travelHeights: z.number(),
              aspect: z.number(),
              medianConfidence: z.number(),
              longestGapSeconds: z.number(),
              ghostReadsDropped: z.number(),
              strayReadsDropped: z.number(),
            })
            .nullable()
            .optional(),
        })
        .optional(),
      /** The object detector's sure frames, marked for training, 2026-12-06. See client/src/lib/detector-teaching.ts. */
      // The same rule on every native tracker, in picture units (frame-handoff-native.ts).
      frameHandoff: frameHandoffRecordSchema,
      detectorTeaching: z
        .object({
          confidenceAtLeast: z.number().optional(),
          candidates: z.number().optional(),
          frames: z
            .array(
              z.object({
                t: z.number(),
                clipT: z.number(),
                label: z.string().max(40),
                classIndex: z.number(),
                cx: z.number(),
                cy: z.number(),
                w: z.number(),
                h: z.number(),
                confidence: z.number(),
              }),
            )
            .max(20)
            .optional(),
        })
        .optional(),
      // Box-jump-only (see AvBodyTrackingPlugin.swift's detectBoxTopCandidate) -- Vision's own
      // median-of-candidate-frames read on where the box's top surface sits, in normalized
      // image-space Y. This is a DIFFERENT detector from objectDetection below (that's the
      // wrist-implement motion-diff tracker, always running regardless of mode but only
      // meaningful for a barbell/dumbbell/kettlebell/med-ball) -- undefined here means either
      // this clip never requested box detection (not a box-jump exercise) or Vision genuinely
      // never got a confident read, indistinguishable from this field alone; the report
      // renders both as "not detected" since neither has a number worth showing.
      // WHERE THE ANALYSIS TIME WENT. Measured natively on every take since the Vision work
      // landed, and silently stripped here on every insert because this schema never declared
      // them -- the documented failure mode at the top of this file. Scott's bench, 2026-09-22:
      // 37.9 seconds of analysis for a 28.4-second clip, and the only way to ask which request
      // cost it was to read the numbers off a phone nobody can attach a console to.
      handPoseElapsedSeconds: z.number().optional(),
      body3DElapsedSeconds: z.number().optional(),
      body3DFrameCount: z.number().optional(),
      body3DAvailable: z.boolean().optional(),
      // FRAME-RATE TRUTH. What the camera negotiated and what the analysis stepped by. 851
      // frames from a 28.4s clip is a 30Hz sampling of a 120fps recording, which took hand
      // arithmetic to work out and is the first thing anyone asks about a slow pass.
      captureFrameRate: z.number().optional(),
      sampleStride: z.number().optional(),
      boxTopNormalizedY: z.number().optional(),
      boxTopCandidateFrames: z.number().optional(),
      boxTopIfAdmitted: z.number().optional(),
      objectDetectorUnavailable: z.boolean().optional(),
    })
    .optional()
    .nullable(),
  // "The AI" -- VNDetectHumanBodyPoseRequest's own per-frame output, summarized: how many of
  // the analyzed frames had a body at all, and how confident it was in the wrist joints
  // specifically (the one every tracker's fusion math actually leans on).
  // OPTIONAL, AND IT HAD TO BE (2026-11-29). bodyPose and objectDetection were required objects,
  // and nine trackers send neither: the native sprint, mechanics and sled dialogs build their blob
  // inline, and the web kettlebell, med ball, swing and sled dialogs send samplingOnlyDiagnostics,
  // which sets both to null on purpose. This schema sits inside both save schemas, so each of
  // those saves failed validation and came back 400: a filmed take refused by a field describing
  // a detector that mode does not have (Rule #1). Absent means "this mode does not measure it".
  bodyPose: z.object({
    framesTotal: z.number(),
    framesWithBody: z.number(),
    avgWristConfidence: z.number().optional().nullable(),
  }).optional().nullable(),
  // Object detection -- AvBodyTrackingPlugin.swift's implement tracker's per-frame bar/implement lock, summarized the
  // same way. All-zero here on an exercise that uses a bar/implement is the single most useful
  // "why did this fail" signal: it means the implement tracker never found anything to lock
  // onto for the whole clip, regardless of how well the body itself tracked.
  objectDetection: z.object({
    framesWithLeftImplement: z.number(),
    framesWithRightImplement: z.number(),
    avgImplementConfidence: z.number().optional().nullable(),
    // Med-ball-only CoreML detection stats -- see client/src/lib/tracking-diagnostics.ts's
    // summarizeObjectDetection. Optional/nullable since sets logged before this field existed
    // won't have it, same as every other diagnostics field added after the original shape
    // shipped.
    framesWithCoreMlImplement: z.number().optional(),
    avgCoreMlConfidence: z.number().optional().nullable(),
    // Real-world-size plausibility check against a CoreML detection -- see
    // client/src/lib/pose-tracking.ts's isPlausibleMedBallSize.
    coreMlSizeCheck: z
      .object({
        framesChecked: z.number(),
        implausibleCount: z.number(),
      })
      .optional()
      .nullable(),
    // Whether body pose and the implement tracker were pointing at the same place while both of
    // them ran -- see sourceAgreement in client/src/lib/tracking-diagnostics.ts. The two frame
    // counts above say each system was working; only this says they were working TOGETHER.
    sourceAgreement: z
      .object({
        framesWithBoth: z.number(),
        framesPoseOnly: z.number(),
        framesImplementOnly: z.number(),
        medianGapPx: z.number().optional().nullable(),
        maxGapPx: z.number().optional().nullable(),
      })
      .optional()
      .nullable(),
  }).optional().nullable(),
  // What the trace came out as and what the segmenter made of it -- see trace in
  // client/src/lib/tracking-diagnostics.ts. These are the numbers that separate "the bar was
  // never tracked" from "the bar was tracked and the reps would not separate", which a refused
  // take could not say about itself and which got guessed wrong on a real bench press.
  // THE GRAVITY RULER and the SET'S SELF-CONSISTENCY. Both are truth sources that need no
  // sensor -- see gravity-ruler.ts and rep-consistency.ts. Declared here because a zod object
  // STRIPS what it does not declare, silently, with no error anywhere: it has happened twice.
  gravity: z
    .object({
      scaleErrorRatio: z.number(),
      uncertaintyFraction: z.number(),
      repsUsed: z.number(),
      // Whether the ratio was confident enough to correct the set's scaled numbers with.
      applied: z.boolean().optional(),
    })
    .nullable()
    .optional(),
  // HIP-SHOULDER SEPARATION FROM REAL DEPTH -- see client/src/lib/rotation-3d.ts. Declared key
  // by key because zod strips what it does not declare, silently, which has cost three takes.
  rotation3D: z
    .object({
      outcome: z.string().max(40),
      peakSeparationDeg: z.number().nullable().optional(),
      // One sample per 3D frame, so a stride of 9 on a long take is tens of values.
      separationsDeg: z.array(z.number()).max(256).optional(),
      framesUsed: z.number().optional(),
      framesWithoutExtent: z.number().optional(),
      twoDWasDegenerate: z.boolean().optional(),
      twoDPeakSeparationDeg: z.number().nullable().optional(),
    })
    .nullable()
    .optional(),
  // THE 3D ANKLE RULER -- see client/src/lib/ankle-3d-ruler.ts and the type in
  // tracking-diagnostics.ts. A field the client sends and the schema does not declare is
  // stripped SILENTLY by zod, which has cost three takes already, so every key is here.
  ankle3D: z
    .object({
      outcome: z.string().max(40),
      stepM: z.number().nullable().optional(),
      floorLevelM: z.number().nullable().optional(),
      boxLevelM: z.number().nullable().optional(),
      framesAtFloor: z.number().optional(),
      framesAtBox: z.number().optional(),
      framesUsed: z.number().optional(),
      heightSource: z.string().max(40).nullable().optional(),
      correction: z.number().optional(),
      uncertaintyFraction: z.number().optional(),
      scaleErrorRatio: z.number().nullable().optional(),
      twoDRiseCm: z.number().nullable().optional(),
      typedBoxHeightCm: z.number().nullable().optional(),
    })
    .nullable()
    .optional(),
  // The box as a ruler -- see applyBoxRiseCorrection in jump-tracking.ts.
  boxRise: z
    .object({
      // Nullable since 2026-10-05: a ruler that stood down has no ratio, and it used to say so
      // by being absent entirely. `outcome` is which of the four situations it was, and the
      // rises it measured are the evidence for it -- the 10-04 box jump returned a bare null
      // and nothing in the export could say which branch produced it.
      scaleErrorRatio: z.number().nullable().optional(),
      repsUsed: z.number(),
      applied: z.boolean(),
      outcome: z.string().max(40).optional(),
      boxHeightCm: z.number().nullable().optional(),
      // Capped generously: a jump set is a handful of reps and this is a diagnostics field, but
      // a cap that refuses a save is the bug build 569 already paid for, so it is well clear.
      netRisesCm: z.array(z.number()).max(64).optional(),
      minRiseCm: z.number().nullable().optional(),
      repsRejected: z.number().optional(),
    })
    .nullable()
    .optional(),
  // Values only -- the keys are limb names from shared/athlete-body-model.ts and a record is the
  // honest shape, since a take measures whichever limbs it could see.
  limbMeasurementsM: z.record(z.string(), z.number()).nullable().optional(),
  // Which teacher measured them: a ruler the body had no hand in, or "consensus".
  limbMeasurementSource: z.string().nullable().optional(),
  // The lift the bones were measured on; the model is kept per lift.
  limbMeasurementLift: z.string().nullable().optional(),
  // Which side of a joint pair the set was read from, 2026-12-18 (one-clear-side.ts): the jump's
  // ankles, the kettlebell's wrists. Absent when the trace carried no per-side record.
  jointPairTrack: z
    .object({
      joint: z.string(),
      chosen: z.enum(["both", "left", "right"]),
      bothReps: z.number(),
      bothRepSpread: z.number().nullable(),
      sideReps: z.object({ left: z.number().nullable(), right: z.number().nullable() }),
      sideRepSpread: z.object({ left: z.number().nullable(), right: z.number().nullable() }),
      framesWithSide: z.object({ left: z.number(), right: z.number(), both: z.number() }),
    })
    .nullable()
    .optional(),
  // What the jump state machine decided, in take order -- see jump-tracking.ts.
  jumpEvents: z
    .array(
      z.object({
        t: z.number(),
        kind: z.string(),
        value: z.number().optional(),
        // What a declined candidate measured (2026-11-29) -- see JumpSegmentationEvent.
        flightSeconds: z.number().optional(),
        netRiseCm: z.number().optional(),
        peakCm: z.number().optional(),
      }),
    )
    .nullable()
    .optional(),
  // WHY EACH FAULT RULE DECIDED WHAT IT DID. A zod object strips what it does not declare,
  // silently -- this has bitten twice -- so the fields are spelled out here the day they are
  // added, and shared/tracking-diagnostics-roundtrip.test.ts derives the list from the client
  // type rather than restating it. See FormFaultEvidence in client/src/lib/pose-tracking.ts.
  faultEvidence: z
    .array(
      z.object({
        code: z.string().max(40),
        fired: z.boolean(),
        measured: z.number().nullable(),
        threshold: z.number().nullable(),
        suppressedBecause: z.string().max(60).optional(),
        // Free-form by design: a rule's inputs differ per rule. Bounded so a bug cannot turn the
        // diagnostics blob into a payload problem -- see the 13MB autosave of build 620.
        inputs: z.record(z.string(), z.union([z.number(), z.string().max(60), z.null()])).optional(),
      }),
    )
    .max(40)
    .nullable()
    .optional(),
  // Which reps the set's range of motion was computed from, and which it left out.
  setRangeOfMotion: z
    .object({
      usedRepNumbers: z.array(z.number()).max(100),
      sampleStarvedRepNumbers: z.array(z.number()).max(100).optional(),
      droppedRepNumbers: z.array(z.number()).max(100),
      fellBackToAllReps: z.boolean(),
      medianRomCm: z.number().nullable(),
      valueCm: z.number(),
    })
    .nullable()
    .optional(),
  repConsistency: z
    .object({
      repsMeasured: z.number(),
      medianRomCm: z.number(),
      spreadFraction: z.number(),
      outlierReps: z.array(z.number()),
    })
    .nullable()
    .optional(),
  // Where the phone was, for the report only -- see TrackingDiagnostics.cameraView. Rule #1:
  // the athlete never sees a sentence about their angle after a take.
  cameraView: z
    .object({
      subjectFacing: z.enum(["side_on", "facing_camera", "oblique", "unknown"]),
      expectedView: z.enum(["side", "front", "either"]).nullable(),
      note: z.string().max(400).nullable(),
    })
    .nullable()
    .optional(),
  trace: z
    .object({
      points: z.number(),
      repsFound: z.number().optional().nullable(),
      framesUsable: z.number().optional(),
      framesNoWristOrImplement: z.number().optional(),
      wristsBelowVisibilityFloor: z.number().optional(),
      framesVelocityRejected: z.number().optional(),
      velocityRejections: z.number(),
      repPeaksFlooredToMean: z.number().optional(),
      repPeaksCappedToMeanRatio: z.number().optional(),
      repsSampleStarved: z.number().optional(),
      excursionsRepaired: z.number().optional(),
      excursionFramesRepaired: z.number().optional(),
      spikeFramesRepaired: z.number().optional(),
      combinedVelocityRejections: z.number().optional(),
      barPointFromBothHands: z.number().optional(),
      barPointFromLoneHandCarried: z.number().optional(),
      barPointFromBareLoneHand: z.number().optional(),
      barPointFromEquipment: z.number().optional(),
      barPointFromEquipmentRejected: z.number().optional(),
      barPointFromEquipmentOverWeakHands: z.number().optional(),
      barPointFromEquipmentOverDisputedHands: z.number().optional(),
      // Which track overwatch read the set from, 2026-12-15 (chooseBarTrack in bar-tracking.ts).
      barTrack: z
        .object({
          chosen: z.enum(["hands", "plate", "left_wrist", "right_wrist"]),
          handsReps: z.number(),
          plateReps: z.number().nullable(),
          handsRepSpread: z.number().nullable(),
          plateRepSpread: z.number().nullable(),
          plateOffsetFrames: z.number(),
          sideReps: z.object({ left: z.number().nullable(), right: z.number().nullable() }).optional(),
          sideRepSpread: z.object({ left: z.number().nullable(), right: z.number().nullable() }).optional(),
        })
        .optional(),
      handChecks: z
        .object({
          armLengthLine: z.number(),
          armLengthUsualRatio: z.number().nullable(),
          wristsSuspectByArmLength: z.object({ left: z.number(), right: z.number() }),
          wristsRefusedByArmLength: z.number(),
          plateDisputeLineGrips: z.number(),
          framesHandsDisputedByRidingPlate: z.number(),
        })
        .optional(),
      barPointFromShoulders: z.number().optional(),
      barWitness: z.enum(["shoulders", "hands"]).optional(),
      unilateralWorkingHand: z.enum(["left", "right"]).nullable().optional(),
      barPointFromWorkingHand: z.number().optional(),
      // One-arm lifts (2026-12-08): frames the motion tracker filled through its learned offset
      // from the wrist, how many frames taught that offset, and how far it wandered as a share
      // of the athlete's shoulder breadth. See client/src/lib/working-hand-point.ts.
      barPointFromImplementOffset: z.number().optional(),
      implementOffsetFrames: z.number().optional(),
      implementOffsetSpread: z.number().nullable().optional(),
      declaredSide: z.enum(["left", "right"]).nullable().optional(),
      workingHandDisagreesWithDeclaredSide: z.boolean().optional(),
      equipmentVoteLabel: z.enum(["barbell", "plate"]).nullable().optional(),
      equipmentAgreementFrames: z.number().optional(),
      equipmentOffsetSpreadGrips: z.number().nullable().optional(),
      barPointSideFlipped: z.number().optional(),
      torsoStillThisTake: z.boolean().optional(),
      torsoJumpRejections: z.number().optional(),
      torsoSpreadGrips: z.number().nullable().optional(),
      torsoLongestExcursionFrames: z.number().nullable().optional(),
      largestGapSeconds: z.number().optional().nullable(),
    })
    .optional()
    .nullable(),
  // WHAT THE OBJECT TRACKER'S LOCK DID OVER THE TAKE. See ObjectLockDiagnostics in
  // client/src/lib/tracking-diagnostics.ts and AvObjectLockTelemetry in the Swift plugin.
  //
  // The object tracker breaks its own lock four ways and reported none of them, so the one
  // subsystem in this pipeline whose every threshold is an admitted guess was also the only one
  // producing no evidence about whether the guesses were any good. Three audits have now been
  // run against it without that evidence. This is what makes the fourth unnecessary.
  //
  // The counters are all required once the object is present, because a MISSING counter and a
  // counter reading zero mean opposite things and the report distinguishes them: the object is
  // absent entirely when no object tracking ran, and all-zero when it ran and broke nothing.
  // The two optional fields are genuinely absent rather than zero when no frame in the take ever
  // produced a body yardstick -- reporting 0 yardsticks of drift for a take that never measured
  // any would be a lie in the most misleading direction available.
  objectLock: objectLockDiagnosticsSchema.optional().nullable(),
  objectLockSecondary: objectLockDiagnosticsSchema.optional().nullable(),
  // Which of pose-tracking.ts's two calibration methods (nose-to-ankle, or the shoulder-to-
  // ankle fallback) each frame actually resolved through -- see calibrationMethodBreakdown's
  // own comment. unresolvedFrames > 0 across the whole clip is why calibration failed.
  //
  // Every key the client sends has to be listed here. A zod object strips what it does not
  // declare, so a field added to tracking-diagnostics.ts and rendered by tracking-report.ts
  // still arrives as undefined unless it also exists below -- which is exactly what happened
  // to the scale-source fields: three takes were filmed on a build that captured them, and the
  // report showed nothing, because the insert had already dropped them.
  calibration: z
    .object({
      scaleFactor: z.number().optional().nullable(),
      scaleSource: z
        .enum(["height", "plate", "box", "lidar", "both", "shoulder_width", "grip_width", "body_model", "body_3d", "depth"])
        .optional()
        .nullable(),
      /* WHAT THE EXERCISE CLAIMED AND WHAT THE BODY LOOKED LIKE, 2026-10-06.
       *
       * Posture decides which rulers a take gets -- bent_over and seated drop the height ruler
       * -- and it has only ever been read off the exercise NAME. Two takes in two days say
       * that table can be wrong in both directions: the RDL was mapped standing and is a hinge
       * (its height ruler was wrongly present, -7.0% of the sensor), and a "Barbell Shoulder
       * Press" (seated, no height ruler) was filmed beside an OVR that called it a PUSH PRESS,
       * which is standing. Recorded so a mismatch is readable in the export rather than guessed
       * at from a screenshot. Measures only; nothing reads these back to choose a ruler. */
      posture: z.string().max(40).optional().nullable(),
      /* How well each leg joint was seen (2026-11-20, sweatpants): frames it cleared the limb
       * measurement's visibility bar, and Vision's median confidence. Measures only. */
      legVisibility: z
        .object({
          framesTotal: z.number(),
          hips: z.object({ framesSeen: z.number(), medianConfidence: z.number().nullable() }),
          knees: z.object({ framesSeen: z.number(), medianConfidence: z.number().nullable() }),
          ankles: z.object({ framesSeen: z.number(), medianConfidence: z.number().nullable() }),
        })
        .optional()
        .nullable(),
      measuredPosture: z
        .object({
          torsoFromVerticalDeg: z.number().optional().nullable(),
          /* The median above is the posture of the TYPICAL frame, which is not the question
           * anyone asks of it. An RDL is upright between reps, through the setup and at the
           * finish, so its median sits near zero however deep the hinge goes -- the 2026-10-08
           * Romanian deadlift measured 7.13 over 436 frames against a field comment promising
           * "approaching 90 on a hinge". The 90th percentile is the extreme the hinge actually
           * reaches; the longest-span angle is the posture in the frames the HEIGHT RULER picks
           * its scale from, which is the posture that moves a number. See measurePostureFromFrames.
           * Both measure and gate nothing (Rule #1). */
          torsoFromVerticalP90Deg: z.number().optional().nullable(),
          torsoAtLongestSpanDeg: z.number().optional().nullable(),
          heightToShoulderRatio: z.number().optional().nullable(),
          framesUsed: z.number().optional().nullable(),
        })
        .optional()
        .nullable(),
      scaleCandidates: z
        .array(
          z.object({
            // 120, not 40: the 3D ruler names its bone, its correction path and its method in
            // one label ("body_3d:shoulderWidth:reference_corrected:longest_projection" is 62
            // characters) and build 569's first bench set was REFUSED by this cap -- a 400 the
            // client filed as permanent, so the set was lost. A diagnostics label must never
            // be the reason a set does not save; the cap here is against abuse, not vocabulary.
            source: z.string().max(120),
            scale: z.number(),
            measured: z.number().optional().nullable(),
            samples: z.number().optional().nullable(),
            // The ruler's own stated uncertainty, and what it was actually worth in the blend.
            // Added 2026-10-05: without these a blend 8% off its own best candidate cannot be
            // attributed to a ruler. 0 is a real answer -- it means the candidate did not vote.
            uncertainty: z.number().optional().nullable(),
            weightPct: z.number().optional().nullable(),
          }),
        )
        .max(8)
        .optional(),
      scaleOutliers: z
        .array(
          z.object({
            source: z.string().max(120),
            ratioToChosen: z.number(),
          }),
        )
        .max(8)
        .optional(),
      scaleCorroborated: z.boolean().optional(),
      // Set when no real ruler existed and the scale is an assumed average stature: see
      // lastResortScale in client/src/lib/body-scale-fallback.ts.
      assumedStatureIn: z.number().optional().nullable(),
      // The athlete's remembered bones for this lift, read on this take (2026-11-16).
      bodyModel: z
        .object({
          scale: z.number(),
          uncertaintyFraction: z.number(),
          limbsVoting: z.number(),
          limbs: z.record(z.string(), z.number()),
          voted: z.boolean(),
        })
        .nullable()
        .optional(),
      // The athlete's one skeleton, taught by every lift and read on this take (2026-12-07): see
      // athleteSkeleton in shared/athlete-body-model.ts. Recorded, never voting. `taught` is what
      // this take teaches it, folded in by the server on save.
      bodySkeleton: z
        .object({
          scale: z.number().nullable(),
          uncertaintyFraction: z.number().nullable(),
          limbsVoting: z.number(),
          limbs: z.record(z.string().max(40), z.number()),
          taughtBy: z.record(z.string().max(40), z.string().max(120)),
          known: z.record(
            z.string().max(40),
            z.array(z.object({ lift: z.string().max(120), metres: z.number(), takes: z.number(), spreadFraction: z.number() })).max(80),
          ),
          framesAtTheLift: z.number().optional(),
          framesInTake: z.number().optional(),
          voted: z.boolean().optional(),
          scaleWithout: z.number().nullable().optional(),
          taught: z
            .object({ metres: z.record(z.string().max(40), z.number()), source: z.string().max(40), lift: z.string().max(120) })
            .nullable()
            .optional(),
          flagged: z.record(z.string().max(40), z.object({ metres: z.number(), because: z.string().max(40) })).optional(),
        })
        .nullable()
        .optional(),
      // What the memory holds for this lift, per bone, read or not (2026-12-07).
      bodyModelStored: z
        .record(z.string().max(40), z.object({ metres: z.number(), takes: z.number(), spreadFraction: z.number() }))
        .nullable()
        .optional(),
      bodyModelAcrossLifts: z
        .object({
          scale: z.number(),
          uncertaintyFraction: z.number(),
          limbsVoting: z.number(),
          limbs: z.record(z.string(), z.number()),
          fromLifts: z.array(z.string().max(120)).max(60),
        })
        .nullable()
        .optional(),
      body3DRuler: z
        .object({
          limbs: z
            .array(
              z.object({
                limb: z.string().max(40),
                metres: z.number(),
                spanUnits: z.number(),
                scale: z.number(),
                samples: z.number().optional(),
              }),
            )
            .max(8),
          heightSource: z.string().max(40).nullable(),
          referenceHeightM: z.number().nullable(),
          framesUsed: z.number(),
          rejectedBecause: z.string().max(40).nullable(),
          method: z.string().max(40).nullable().optional(),
          medianWristDepthM: z.number().nullable().optional(),
          wristDepthAboveShouldersM: z.number().nullable().optional(),
          wristDepthBelowShouldersM: z.number().nullable().optional(),
          wristDepthFramesAbove: z.number().optional(),
          wristDepthFramesBelow: z.number().optional(),
          frameWidth: z.number().nullable().optional(),
          frameHeight: z.number().nullable().optional(),
          depthRulerScale: z.number().nullable().optional(),
        })
        .optional()
        .nullable(),
      // What the reference-object detector actually boxed -- see referenceObject in
      // client/src/lib/tracking-diagnostics.ts. A plate is a disc and should box near square on
      // the bar; shape and position are what say whether it found one at all.
      gripWidthPx: z.number().optional().nullable(),
      plateRejectedAgainstGrip: z.boolean().optional(),
      // Declared so a REJECTED plate read keeps its number. A zod object strips what it does not
      // declare, silently -- see plateMeasuredPx in client/src/lib/tracking-diagnostics.ts for
      // why the rejected reads are the ones worth keeping.
      // THE SHOULDER RULER, REFUSED OR NOT, and how many rulers actually voted. Added 2026-10-06:
      // three takes decided by body_3d alone read 34-43% low and the export could not say why the
      // second witness was missing. A zod object strips what it does not declare, silently -- this
      // has bitten twice -- so these are spelled out the day they are added.
      shoulderRuler: z
        .object({
          scale: z.number().nullable(),
          uncertaintyFraction: z.number(),
          medianSpanUnits: z.number().nullable(),
          framesUsed: z.number(),
          framesRejectedForAngle: z.number(),
          // Loose string, same reasoning as plateRejectedReasons below: a new refusal reason must
          // never be the thing that makes an insert fail.
          rejectedBecause: z.string().max(60).nullable(),
          spanSpreadFraction: z.number().nullable(),
          // The grip span beside the shoulder span, 2026-10-09. Optional because every capture
          // stored before that date has no such key, and a required field would make those rows
          // unreadable rather than merely older.
          gripToShoulderSpanRatio: z.number().nullable().optional(),
        })
        .optional()
        .nullable(),
      // HOW MUCH OF THE MOVEMENT POINTED DOWN THE LENS. Declared the day it is added, same
      // reason as shoulderRuler above: zod strips what it does not declare, silently.
      axisForeshortening: z
        .object({
          ratio: z.number().nullable(),
          displacement3DM: z.number().nullable(),
          displacementInImageM: z.number().nullable(),
          displacementAlongLensM: z.number().nullable(),
          framesUsed: z.number(),
          appliedCorrection: z.boolean(),
          rejectedBecause: z.string().max(60).nullable(),
        })
        .optional()
        .nullable(),
      // Declared the day it is added -- zod strips what it does not declare, silently.
      objectGate: z
        .object({
          gripAcrossBodyFraction: z.number().nullable(),
          plateScaleIfAdmitted: z.number().nullable(),
          rejectedReasons: z.array(z.string().max(60)).max(12),
          appliedCorrection: z.boolean(),
          // IS THE BOX THE SIZE A PLATE WOULD BE, at this take's own scale -- 2026-10-09. The
          // question plateScaleIfAdmitted could only answer beside a sensor. Optional for the
          // same reason as gripToShoulderSpanRatio: older rows do not carry it.
          plateBoxLongEdgePx: z.number().nullable().optional(),
          expectedPlateLongEdgePx: z.number().nullable().optional(),
          plateBoxToExpectedRatio: z.number().nullable().optional(),
        })
        .optional()
        .nullable(),
      // Declared the day it is added -- zod strips what it does not declare, silently.
      scaleBlend: z
        .object({
          inputs: z.array(z.object({
            source: z.string().max(80), scale: z.number(), uncertaintyFraction: z.number(),
            demoted: z.boolean().optional(),
          })).max(16),
          toleranceMultiple: z.number(),
          collapsedPose3d: z.object({
            from: z.array(z.string().max(80)).max(4), scale: z.number(), uncertaintyFraction: z.number(),
            // Optional because a build already on a phone predates them; zod strips what it does
            // not declare, silently, which is how two earlier diagnostics were lost.
            disagreement: z.number().optional(), higher: z.string().max(80).optional(),
          }).nullable(),
          voters: z.array(z.object({
            source: z.string().max(80), scale: z.number(), uncertaintyFraction: z.number(),
          })).max(16),
          clusterAnchor: z.string().max(80).nullable(),
          cluster: z.array(z.string().max(80)).max(16),
          pairwise: z.array(z.object({
            anchor: z.string().max(80), other: z.string().max(80),
            ratio: z.number(), tolerance: z.number(), agrees: z.boolean(),
          })).max(64),
          blended: z.boolean(),
          plateSteppedOut: z.boolean(),
          lidarSteppedOut: z.boolean().optional(),
          lidarOutvoted: z.boolean().optional(),
          lidarFailedBodyCheck: z.boolean().optional(),
          lidarOverBody: z.number().optional(),
          lidarOverBodyExpected: z.number().optional(),
          lidarLed: z.boolean().optional(),
          scaleIfLidarLed: z.number().optional(),
          scaleWithoutLidar: z.number().nullable().optional(),
          joinedLidar: z.array(z.string().max(80)).max(16).optional(),
          identity: z.string().max(120),
          romBucket: z.string().max(60).nullable(),
          rulerUncertainties: z.record(z.string().max(40), z.number()),
        })
        .optional()
        .nullable(),
      // Where the body went, and how (2026-11-25) -- see client/src/lib/body-loss.ts.
      bodyLoss: z
        .object({
          frames: z.number(),
          noBody: z.number(),
          bodyNoWrists: z.number(),
          bodyNoShoulders: z.number(),
          longestNoBodySeconds: z.number(),
          medianBodyConfidence: z.number().nullable(),
          medianBodyConfidenceAtEdges: z.number().nullable(),
        })
        .optional()
        .nullable(),
      // THE FOURTH CAMERA SYSTEM (2026-11-24): what LiDAR measured before the take, the ruler it
      // made, or why it made none, and how it sat against the other rulers. See lidar-floor-ruler.ts.
      // One-arm lifts: which arm is nearer the phone and the scale at that hand (recorded only,
      // client/src/lib/working-hand-depth.ts, 2026-12-08).
      workingHandDepth: z
        .object({
          facing: z.enum(["image_left", "image_right", "unclear"]),
          facingOfTorso: z.number().nullable(),
          nearSide: z.enum(["left", "right"]).nullable(),
          workingHand: z.enum(["left", "right"]),
          workingIsNear: z.boolean().nullable(),
          bodyDistanceM: z.number().nullable(),
          halfShoulderM: z.number().nullable(),
          ratio: z.number().nullable(),
          scaleAtBody: z.number().nullable(),
          scaleAtHand: z.number().nullable(),
          framesUsed: z.number(),
          applied: z.boolean(),
          // Where the body's distance came from: LiDAR, or the agreed scale when overwatch let
          // LiDAR go (2026-12-29).
          bodyDistanceFrom: z.enum(["lidar", "agreed_scale"]).nullable().optional(),
        })
        .nullable()
        .optional(),
      lidarFloor: z
        .object({
          scan: z
            .object({ cameraHeightM: z.number(), floorShare: z.number(), spreadM: z.number(), frames: z.number() })
            .nullable(),
          unavailableBecause: z.string().max(200).nullable(),
          scale: z.number().nullable(),
          distanceM: z.number().nullable(),
          framesUsed: z.number().nullable(),
          ankleHeightM: z.number().nullable(),
          rayDownwardComponent: z.number().optional().nullable(),
          depthRatioToFeet: z.number().optional().nullable(),
          scaleIfAdmitted: z.number().optional().nullable(),
          distanceIfAdmittedM: z.number().optional().nullable(),
          measuredAt: z.string().max(20).optional().nullable(),
          handsDistanceFrom: z.string().max(20).optional().nullable(),
          poseDepthRatioToFeet: z.number().optional().nullable(),
          handsMeasuredAt: z.string().max(10).optional().nullable(),
          anchoredOn: z.string().max(20).optional().nullable(),
          lensHeightFrom: z.string().max(20).optional().nullable(),
          lensHeightFromStandingM: z.number().optional().nullable(),
          scanOverStandingRatio: z.number().optional().nullable(),
          sceneDistanceM: z.number().optional().nullable(),
          sceneMedianInWindowM: z.number().optional().nullable(),
          sceneCellsUsed: z.number().optional().nullable(),
          feetSpotFloorDepthM: z.number().optional().nullable(),
          feetSpotAnkleDepthM: z.number().optional().nullable(),
          feetSpotCellsUsed: z.number().optional().nullable(),
          // LiDAR's own floor beside the phone's level reading (client lidar-level-check.ts). Recorded only.
          levelCheck: z
            .object({
              pitchDeg: z.number(),
              rollDeg: z.number(),
              lensHeightM: z.number(),
              cellsOnFloor: z.number(),
              cellShare: z.number(),
              residual: z.number(),
              sensorPitchDeg: z.number().nullable(),
              sensorRollDeg: z.number().nullable(),
              pitchDifferenceDeg: z.number().nullable(),
              rollDifferenceDeg: z.number().nullable(),
              floorIsClear: z.boolean(),
              agrees: z.boolean().nullable(),
              sensorOffsetAlongScreenAxisG: z.number().nullable().optional(),
            })
            .optional()
            .nullable(),
          sceneGrid: z
            .object({
              cols: z.number(),
              rows: z.number(),
              depthsM: z.array(z.number()).max(2000),
              tanHalfAcross: z.number(),
              tanHalfDown: z.number(),
              frames: z.number(),
            })
            .optional()
            .nullable(),
          // This take's floor scan beside the take before it (client/src/lib/lidar-take-to-take.ts).
          previousTake: z
            .object({ cameraHeightM: z.number(), secondsAgo: z.number(), lensHeightOverPrevious: z.number() })
            .optional()
            .nullable(),
          recheck: z
            .object({
              scan: z.object({ cameraHeightM: z.number(), floorShare: z.number(), spreadM: z.number(), frames: z.number() }).optional().nullable(),
              unavailableBecause: z.string().max(200).optional().nullable(),
              lensHeightOverFirst: z.number().optional().nullable(),
              distanceM: z.number().optional().nullable(),
              distanceOverFirst: z.number().optional().nullable(),
              feetSpotAnkleDepthM: z.number().optional().nullable(),
              sceneGrid: z
            .object({
              cols: z.number(),
              rows: z.number(),
              depthsM: z.array(z.number()).max(2000),
              tanHalfAcross: z.number(),
              tanHalfDown: z.number(),
              frames: z.number(),
            })
            .optional()
            .nullable(),
            })
            .optional()
            .nullable(),
          floorRefusedBecause: z.string().max(60).optional().nullable(),
          uncertaintyFraction: z.number().optional().nullable(),
          /** The lift's learned LiDAR version applied to this reading, and the scale before it (shared/lidar-learning.ts). */
          learnedVersion: z.string().max(80).optional().nullable(),
          scaleBeforeLearning: z.number().optional().nullable(),
          refusedBecause: z.string().max(60).nullable(),
          fovDeg: z.number().nullable(),
          ratioTo: z.record(z.string().max(40), z.number()),
        })
        .optional()
        .nullable(),
      scaleWitnesses: z
        .object({ votingCount: z.number(), sources: z.array(z.string().max(60)).max(12) })
        .optional()
        .nullable(),
      plateMeasuredPx: z.number().optional().nullable(),
      plateToGripRatio: z.number().optional().nullable(),
      // An earned plate is not outvoted (client/src/lib/plate-earns-its-vote.ts, 2026-12-14).
      plateEarnedVote: z
        .object({
          ridingFrames: z.number(),
          ridingSpreadGrips: z.number().nullable(),
          rodeWithHands: z.boolean(),
          boxRatio: z.number().nullable(),
          earned: z.boolean(),
          joined: z.boolean(),
          scaleBefore: z.number().nullable(),
          scaleAfter: z.number().nullable(),
        })
        .optional()
        .nullable(),
      // The plate's own reading of the set beside the hands' (client/src/lib/plate-ruler-read.ts, 2026-12-21).
      plateRuler: z
        .object({
          leads: z.boolean(),
          acted: z.boolean(),
          because: z.string().max(500),
          loggedReps: z.number().nullable(),
          plate: z.object({ reps: z.number(), romCm: z.number().nullable(), meanVelocityMps: z.number().nullable(), peakVelocityMps: z.number().nullable() }).nullable(),
          hands: z.object({ reps: z.number(), romCm: z.number().nullable(), meanVelocityMps: z.number().nullable(), peakVelocityMps: z.number().nullable() }).nullable(),
          followedShare: z.number().nullable(),
          travelHeights: z.number().nullable(),
          plateMetresPerPixel: z.number().nullable(),
          // Which rule decided, and the hands' trace re-read with the plate's ruler (2026-12-22).
          rule: z.string().max(60).optional(),
          handsRemeasuredBy: z.number().nullable().optional(),
          handsRemeasured: z.object({ reps: z.number(), romCm: z.number().nullable(), meanVelocityMps: z.number().nullable(), peakVelocityMps: z.number().nullable() }).nullable().optional(),
          plateRepSpread: z.number().nullable().optional(),
        })
        .optional()
        .nullable(),
      // The phone's live plate track read as a set (plate-ruler-read.ts livePlateTrackRecord,
      // 2026-12-22): how much of the trace carried it and what it reads. Recorded only.
      livePlateTrack: z
        .object({
          points: z.number(),
          withPlate: z.number(),
          share: z.number().nullable(),
          reading: z.object({ reps: z.number(), romCm: z.number().nullable(), meanVelocityMps: z.number().nullable(), peakVelocityMps: z.number().nullable() }).nullable(),
          unavailableBecause: z.string().max(200).nullable(),
        })
        .optional()
        .nullable(),
      // Overwatch's frame-by-frame path (client/src/lib/frame-handoff-read.ts, 2026-12-21): which
      // source won each frame, what was overruled, the set it read beside the earlier reading, and
      // what each source saw on every frame so a take can be run through the rule again offline.
      frameHandoff: frameHandoffRecordSchema,
      // How big the detector boxed the held object on this take, in picture pixels and at the
      // take's scale (client/src/lib/held-object-size.ts, 2026-12-21). Recorded only.
      heldObject: z
        .object({
          label: z.string().max(40).nullable(),
          confidenceAtLeast: z.number(),
          frames: z.number(),
          longEdgePx: z.number(),
          shortEdgePx: z.number(),
          longEdgeSpread: z.number(),
          longEdgeAtTakeScaleM: z.number().nullable(),
          loadKg: z.number().optional().nullable(),
          learned: z
            .object({
              key: z.string().max(60),
              sizeM: z.number(),
              takes: z.number(),
              spread: z.number(),
              settled: z.boolean(),
              scale: z.number().nullable(),
              overTakeScale: z.number().nullable(),
            })
            .optional()
            .nullable(),
        })
        .optional()
        .nullable(),
      // See plateRejectedReasons in client/src/lib/tracking-diagnostics.ts. A loose string array
      // rather than an enum on purpose: a new rejection reason must never be the thing that
      // makes an insert fail, and the report renders whatever arrives. The client side is where
      // the vocabulary is defined.
      plateRejectedReasons: z.array(z.string()).optional(),
      referenceObject: z
        .object({
          label: z.string().max(40),
          medianWidthPx: z.number(),
          medianHeightPx: z.number(),
          aspectRatio: z.number(),
          medianCenterXNorm: z.number(),
          medianCenterYNorm: z.number(),
          minConfidence: z.number(),
          maxConfidence: z.number(),
          samples: z.number(),
          // DECLARED OR SILENTLY DROPPED: zod strips what it does not name, and that has cost
          // this repo two diagnostics already. These two are what decide how much of a take's
          // scale the plate carries, so a take whose plate was 86% of the blend has to say so.
          meanCoreMlConfidence: z.number().optional().nullable(),
          boxUncertaintyFraction: z.number().optional(),
        })
        .optional()
        .nullable(),
      axisSource: z.enum(["gravity", "grip", "trace_covariance", "vertical_over_grip"]).optional().nullable(),
      gripAxisFromVerticalDeg: z.number().optional().nullable(),
      // THE INPUTS A REPLAY NEEDS TO REPRODUCE THE DEVICE. The measured movement axis and the
      // movement profile's position scale correction, both of which the device passed into
      // summarizeTrackedSet and the harness had to guess.
      movementAxis: z.object({ x: z.number(), y: z.number() }).nullable().optional(),
      positionScaleCorrection: z.number().nullable().optional(),
      gripPairsUsed: z.number().optional().nullable(),
      traceTravelAlongPx: z.number().optional().nullable(),
      traceTravelAcrossPx: z.number().optional().nullable(),
      tracePathCm: z.number().optional().nullable(),
      traceDisplacementCm: z.number().optional().nullable(),
      velocitySmoothingMs: z.number().optional().nullable(),
      // THE WHOLE RECORD THIS TAKE WAS HANDED, with where each number came from. Scott,
      // 2026-11-05: "Look at the export too, can you add anything to it to help?" The one
      // question every round since 10-20 has had to answer from the run list -- which build, so
      // which per-lift numbers, a capture ran on -- is answered here. Values only, no athlete.
      liftRecord: z
        .object({
          identity: z.string().max(120),
          tracker: z.string().max(40),
          romBucket: z.string().max(60).nullable(),
          values: z.record(z.string(), z.number()),
          sources: z.record(z.string(), z.string().max(20)),
        })
        .optional()
        .nullable(),
      // WHICH OVERWATCH THIS TAKE RAN ON (2026-11-23): the learned version id for the lift, or
      // "registry", and the three numbers the phone was handed. See shared/overwatch-learning.ts.
      overwatch: z
        .object({
          version: z.string().max(120),
          settings: z.object({
            maxLockDistanceInYardsticks: z.number(),
            maxPlateSizeInYardsticks: z.number(),
            maxYardstickDeviationRatio: z.number(),
          }),
        })
        .optional()
        .nullable(),
      traceTravelAlongCm: z.number().optional().nullable(),
      traceTravelAcrossCm: z.number().optional().nullable(),
      tracePointsDroppedOffAxis: z.number().optional().nullable(),
      scalesRejectedAsImplausible: z
        .array(z.object({ source: z.string().max(120), impliedHeightIn: z.number(), impliedGripIn: z.number().optional() }))
        .max(8)
        .optional(),
      scaleYardstickAbstained: z
        .array(
          z.object({
            yardstick: z.enum(["height", "grip"]),
            wouldHaveRejected: z
              .array(z.object({ source: z.string().max(120), impliedHeightIn: z.number(), impliedGripIn: z.number().optional() }))
              .max(8),
          }),
        )
        .max(2)
        .optional(),
      noseToAnkleFrames: z.number(),
      shoulderToAnkleFrames: z.number(),
      supineFullLengthFrames: z.number().optional(),
      unresolvedFrames: z.number(),
      // Box jump: where the two box-top reads put the box above the floor (metres), and
      // whether they agreed closely enough for the landing gate to use one.
      boxTopFromHeightM: z.number().nullable().optional(),
      boxTopFromDetectorM: z.number().nullable().optional(),
      boxTopCorroborated: z.boolean().nullable().optional(),
    })
    .optional()
    .nullable(),
});

/** THE DIAGNOSTICS BLOB CAN NEVER COST A TAKE ITS SAVE (Rule #1, 2026-11-29).
 *
 *  This blob sits inside both save schemas, so one field out of shape (a string too long, a new
 *  key's wrong type, an outcome an older server does not know) failed the WHOLE save with a 400:
 *  the set and its numbers refused because of the note attached to them. It happened for nine
 *  trackers at once (bodyPose and objectDetection were required). Now a blob that validates is
 *  stored as before, and one that does not is replaced by a small record naming the fields that
 *  were wrong, so the take is saved and the fault is still findable. */
const MAX_VALIDATION_ISSUES = 12;
const MAX_ISSUE_LENGTH = 300;
const MAX_MENDING_ROUNDS = 6;

type DiagnosticsIssue = { path: PropertyKey[]; message: string };

function describeIssue(issue: DiagnosticsIssue): string {
  return `${issue.path.map(String).join(".") || "(root)"}: ${issue.message}`.slice(0, MAX_ISSUE_LENGTH);
}

/** Remove the value an issue points at. When the value itself is missing (a required key that was
 *  never sent), the thing that is wrong is the object that should have held it, so that goes. */
function cutOut(root: unknown, path: PropertyKey[]): boolean {
  if (path.length === 0) return false;
  const holders: unknown[] = [root];
  for (const key of path.slice(0, -1)) {
    const next = (holders[holders.length - 1] as Record<PropertyKey, unknown> | null | undefined)?.[key];
    if (next == null) break;
    if (typeof next !== "object") {
      // Something that should have been an object is not one: that value is what is wrong.
      delete (holders[holders.length - 1] as Record<PropertyKey, unknown>)[key];
      return true;
    }
    holders.push(next);
  }
  const reached = holders.length === path.length;
  // The path no longer exists: an earlier cut in this round already removed what held it.
  if (!reached) return false;
  const leafHolder = holders[holders.length - 1] as Record<PropertyKey, unknown>;
  const leafKey = path[holders.length - 1];
  const leafPresent = leafHolder != null && Object.prototype.hasOwnProperty.call(leafHolder, leafKey);
  // Present and wrong: cut the leaf. Absent: cut the object that lacks it.
  const depth = leafPresent ? holders.length - 1 : holders.length - 2;
  if (depth < 0) return false;
  const holder = holders[depth] as Record<PropertyKey, unknown> | unknown[];
  const key = path[depth];
  if (Array.isArray(holder) && typeof key === "number") holder.splice(key, 1);
  else delete (holder as Record<PropertyKey, unknown>)[key];
  return true;
}

function mendDiagnostics(raw: unknown, firstIssues: DiagnosticsIssue[]): z.infer<typeof trackingDiagnosticsSchema> | null {
  if (raw == null || typeof raw !== "object") return null;
  let working: unknown;
  try {
    working = JSON.parse(JSON.stringify(raw));
  } catch {
    return null;
  }
  const found = firstIssues.map(describeIssue);
  let issues = firstIssues;
  for (let round = 0; round < MAX_MENDING_ROUNDS; round++) {
    // Deepest and last first, so cutting one array entry does not shift another issue's index.
    const ordered = [...issues].sort((a, b) => b.path.length - a.path.length || String(b.path).localeCompare(String(a.path)));
    const cutAny = ordered.map((issue) => cutOut(working, issue.path)).some(Boolean);
    if (!cutAny) return null;
    const again = trackingDiagnosticsSchema.safeParse(working);
    if (again.success) {
      return { ...again.data, validationIssues: found.slice(0, MAX_VALIDATION_ISSUES) };
    }
    issues = again.error.issues;
    found.push(...issues.map(describeIssue));
  }
  return null;
}
export const diagnosticsThatNeverRefuseASave = z
  .unknown()
  .transform((raw): z.infer<typeof trackingDiagnosticsSchema> | null => {
    if (raw == null) return null;
    const parsed = trackingDiagnosticsSchema.safeParse(raw);
    if (parsed.success) return parsed.data;
    // ONE WRONG FIELD COSTS ONLY THAT FIELD (2026-12-08). Build 927 sent one new record with a
    // key out of shape, and this replaced the WHOLE blob of four sensor-paired takes with the
    // small record below: every ruler, the LiDAR reading and the MediaPipe record gone for one
    // bad key. Now the parts that failed are cut out, the rest is stored, and the issues are kept
    // on the record so the fault is still findable. Only a blob that cannot be mended (its
    // outcome is missing or unknown) falls through to the small record.
    const mended = mendDiagnostics(raw, parsed.error.issues);
    if (mended) return mended;
    const sentMessage = (raw as { message?: unknown } | null)?.message;
    return {
      outcome: "diagnostics_unreadable",
      message: typeof sentMessage === "string" ? sentMessage.slice(0, MAX_ISSUE_LENGTH) : null,
      validationIssues: parsed.error.issues.slice(0, MAX_VALIDATION_ISSUES).map(describeIssue),
    };
  })
  .optional();


// One entry per detected jump within a "jump" tracking-mode set -- see
// jump-tracking.ts's summarizeJumpSet for how these are derived from the
// ankle-height trace. Distinct from repBreakdownEntrySchema above since a
// jump has no velocity/power numbers, and a lift rep has no flight or
// ground-contact time.
export const jumpBreakdownEntrySchema = z.object({
  repNumber: z.number(),
  // The gate that declined this candidate before the gates stood down -- jump-tracking.ts.
  admittedDespite: z.string().optional().nullable(),
  bestEffort: z.boolean().optional().nullable(),
  flightSeconds: z.number(),
  jumpHeightCm: z.number(),
  // Vertical takeoff velocity -- see jump-tracking.ts's JumpRep.takeoffVelocityMps.
  takeoffVelocityMps: z.number().optional(),
  // The loading dip and the drive, read off the hip -- see jump-tracking.ts's
  // measureCountermovement. What a hip-mounted linear transducer reads on a jump. Declared here
  // because a zod object strips what it does not declare.
  countermovement: z
    .object({
      standingT: z.number(),
      bottomT: z.number(),
      dipDepthCm: z.number(),
      eccentricSeconds: z.number(),
      eccentricMeanVelocityMps: z.number(),
      concentricSeconds: z.number(),
      concentricRiseCm: z.number(),
      concentricMeanVelocityMps: z.number(),
      concentricPeakVelocityMps: z.number(),
      concentricPeakVelocityRawMps: z.number().nullable().optional(),
      // The hip samples the peak was read from (round forty-two): ms from the bottom, mm above it.
      driveSamples: z.array(z.object({ t: z.number(), mm: z.number(), smm: z.number() })).nullable().optional(),
      uncorrectedConcentricMeanVelocityMps: z.number().nullable().optional(),
      uncorrectedConcentricPeakVelocityMps: z.number().nullable().optional(),
      // The sensor's window: dip bottom to the hip's apex (jump-tracking.ts, round ten 2026-11-05).
      apexT: z.number().nullable().optional(),
      riseToApexCm: z.number().nullable().optional(),
      riseToApexSeconds: z.number().nullable().optional(),
      riseToApexMeanVelocityMps: z.number().nullable().optional(),
      uncorrectedRiseToApexCm: z.number().nullable().optional(),
    })
    .optional()
    .nullable(),
  peakHeightCm: z.number(),
  horizontalDistanceCm: z.number().nullable(),
  // Time on the ground before this jump's takeoff, measured from the
  // previous jump's landing -- null for the first jump in the set (nothing
  // to measure from).
  groundContactSeconds: z.number().nullable(),
  // Set by jump-tracking.ts's summarizeJumpSet when this rep's height is a
  // statistical outlier against the rest of the set -- a likely tracking
  // glitch, flagged rather than silently dropped or corrected.
  likelyTrackingGlitch: z.boolean().optional(),
  // How far this rep's peak ankle position cleared (positive) or fell short of (negative) the
  // box's own real, camera-detected top surface -- see jump-tracking.ts's JumpRep.boxClearanceCm
  // for the full reasoning. Optional (not just nullable) since every non-box-jump caller never
  // sets this key at all, not even to null.
  boxClearanceCm: z.number().nullable().optional(),
});

// Every array below is bounded. None of them was, and the workout-log route writes eleven of
// these straight into json columns, so one authenticated request could push most of a 1GB
// database's capacity through in a single insert (see server/index.ts's body-limit comment for
// the other half of this).
//
// The caps are sized to clear real captures with a wide margin, not to sit near them, so a
// legitimate set is never rejected mid-workout:
//   - Frame-rate arrays assume a four-minute set, which is far longer than any real one (a
//     twenty-rep squat set runs about ninety seconds, and the two dialogs that DO cap recording
//     stop at fifteen and thirty seconds). skeletonFrames lands at roughly 15fps after
//     SKELETON_REPLAY_STRIDE, so 3,600; the denser position traces at roughly 30fps, so 7,200.
//   - Per-rep arrays allow 200 reps in one set, which no programmable set approaches.
//   - formFaults draws from a closed vocabulary of fault codes, so 50 is already unreachable.
/** A LIST LONGER THAN ITS CAP IS CUT TO THE CAP, NEVER REFUSED (Rule #1, 2026-11-29). A long take
 *  (a path past 7,200 points, a skeleton past 3,600 frames) used to fail the whole save with a
 *  400. The cap still bounds what is stored; the take is no longer turned away for its length. */
function keepFirst<T extends z.ZodTypeAny>(item: T, cap: number) {
  return z.array(item).transform((list) => (list.length > cap ? list.slice(0, cap) : list));
}

export const setLogInputSchema = z.object({
  setNumber: z.number(),
  // See workoutSetEntries.side. Optional so a client from before this existed still saves.
  side: z.enum(["left", "right"]).optional().nullable(),
  // See workoutSetEntries.rpe. Absent (a client from before this existed) keeps the stored value;
  // an explicit null clears it.
  rpe: z.number().int().min(1).max(10).optional().nullable(),
  reps: z.string().optional().nullable(),
  weight: z.string().optional().nullable(),
  bandColor: z.string().optional().nullable(),
  boxHeight: z.string().optional().nullable(),
  boxHeightUnit: z.enum(["in", "m"]).optional().nullable(),
  peakVelocityMps: z.number().optional().nullable(),
  meanVelocityMps: z.number().optional().nullable(),
  concentricSeconds: z.number().optional().nullable(),
  eccentricSeconds: z.number().optional().nullable(),
  barPathDeviationCm: z.number().optional().nullable(),
  barPathTrace: keepFirst(barPathPointSchema, 7200).optional().nullable(),
  formFaults: keepFirst(formFaultSchema, 50).optional().nullable(),
  repBreakdown: keepFirst(repBreakdownEntrySchema, 200).optional().nullable(),
  armPathTrace: armPathTraceSchema.optional().nullable(),
  legDriveAsymmetry: keepFirst(legDriveAsymmetryEntrySchema, 200).optional().nullable(),
  armDriveAsymmetry: keepFirst(armDriveAsymmetryEntrySchema, 200).optional().nullable(),
  trustScores: keepFirst(repTrustScoreSchema, 200).optional().nullable(),
  peakPowerWatts: z.number().optional().nullable(),
  meanPowerWatts: z.number().optional().nullable(),
  eccentricMeanVelocityMps: z.number().optional().nullable(),
  romCm: z.number().optional().nullable(),
  meanEai: z.number().optional().nullable(),
  velocityLossPercent: z.number().optional().nullable(),
  formCheckVideoUrl: z.string().trim().max(500).optional().nullable(),
  // Removing a video has to say so, because a null url no longer means it.
  //
  // A clip is attached to a set out of band (the upload finishes in the
  // background, attachVideoToLoggedSet writes the url), so a client logging
  // a LATER set from state assembled before that landed sends the earlier
  // set back with a null url it never meant as an instruction. The server
  // used to take that literally and delete the file, which is how saving
  // Set 2 destroyed Set 1's video. A null url is now read as "I don't know
  // about a video here", and only this flag actually removes one.
  removeFormCheckVideo: z.boolean().optional(),
  formCheckFlag: z.enum(["best", "worst"]).optional().nullable(),
  // See workoutSetEntries.videoFavorited -- exempts this video from the
  // rolling-deletion cap once retention limits are actually enforced.
  // isPr and pendingDeletionAt are deliberately absent here -- both are
  // server-computed only (see workoutSetEntries' own comments) and would
  // otherwise let a client claim a set was a PR or dictate its own purge
  // timing.
  videoFavorited: z.boolean().optional(),
  jumpHeightCm: z.number().optional().nullable(),
  jumpDistanceCm: z.number().optional().nullable(),
  groundContactSeconds: z.number().optional().nullable(),
  reactiveStrengthIndex: z.number().optional().nullable(),
  jumpBreakdown: keepFirst(jumpBreakdownEntrySchema, 200).optional().nullable(),
  swingSeparationDeg: z.number().optional().nullable(),
  swingTempoRatio: z.number().optional().nullable(),
  swingBackswingMs: z.number().optional().nullable(),
  swingDownswingMs: z.number().optional().nullable(),
  swingHeadSwayCm: z.number().optional().nullable(),
  swingTrustScore: setTrustScoreSchema.optional().nullable(),
  medBallPeakSpeedMps: z.number().optional().nullable(),
  medBallReleaseHeightCm: z.number().optional().nullable(),
  medBallTrustScore: setTrustScoreSchema.optional().nullable(),
  medBallRepBreakdown: keepFirst(medBallRepBreakdownEntrySchema, 200).optional().nullable(),
  kbSwingPeakSpeedMps: z.number().optional().nullable(),
  kbSwingPeakHeightCm: z.number().optional().nullable(),
  kbSwingTrustScore: setTrustScoreSchema.optional().nullable(),
  horizontalLoadElapsedSeconds: z.number().optional().nullable(),
  horizontalLoadDistanceYards: z.number().optional().nullable(),
  horizontalLoadAvgSpeedYardsPerSec: z.number().optional().nullable(),
  captureDeviceInfo: captureDeviceInfoSchema.optional().nullable(),
  trackingDiagnostics: z.lazy(() => diagnosticsThatNeverRefuseASave),
  skeletonFrames: keepFirst(skeletonReplayFrameSchema, 3600).optional().nullable(),
});

export const logEntryInputSchema = z
  .object({
    programExerciseId: z.number().optional(),
    // WHICH EXERCISE THE ATHLETE WAS ACTUALLY LOOKING AT, sent as a fallback identity and used
    // only when programExerciseId no longer resolves.
    //
    // A coach editing a program day deletes and reinserts that day's whole programExercises row
    // set (see workoutLogEntries.programExerciseId's comment). An athlete mid-session is holding
    // the old ids, so their next save carried a programExerciseId that no longer existed --
    // which is a foreign-key violation, a 500, and, because the client files a 5xx as transient,
    // a queued retry that fails identically forever. The session was lost silently.
    //
    // Client-supplied, so it is trusted only for labelling that athlete's own set, and only
    // after it is confirmed to name a real exercise. See submitWorkoutLog.
    exerciseId: z.number().int().positive().optional(),
    correctiveId: z.number().optional(),
    weightMode: z.enum(["numeric", "bodyweight", "band", "box"]).default("numeric"),
    // Per-exercise, not per-account -- a superset can legitimately pair a
    // dumbbell lift (lbs) with a kettlebell lift (kg) in the same session.
    // Optional/nullable so an older cached client (or a bodyweight/band/box
    // entry with no numeric weight at all) still falls back to the
    // athlete's account-level preferredWeightUnit, same as before this
    // field existed -- see submitWorkoutLog's own comment.
    weightUnit: z.enum(["lbs", "kg"]).optional().nullable(),
    // int, and bounded to the scale the UI actually offers. The column is
    // integer("rpe"), so a decimal did not fail validation -- it reached
    // Postgres and took the whole workout save down with a 500, losing
    // every set in the request. RPE in half steps (7.5, 8.5) is ordinary
    // practice in strength training, so this is a payload a client will
    // plausibly send; whether Forge should STORE half steps is a separate
    // question, and until it is answered the honest answer to one is a 400
    // rather than a crash. See RPE_SCALE in client/src/pages/workout.tsx.
    rpe: z.number().int().min(1).max(10).optional().nullable(),
    notes: z.string().optional().nullable(),
    // One entry is one exercise's worth of sets. 100 is far past any real
    // prescription and stops a single entry carrying an unbounded number of
    // capture payloads.
    sets: z.array(setLogInputSchema).max(100).default([]),
  })
  .refine(
    (data) => (data.programExerciseId != null) !== (data.correctiveId != null),
    { message: "Exactly one of programExerciseId or correctiveId must be set" },
  );

export const coachAnalyticsQuerySchema = z.object({
  athleteId: z.coerce.number(),
  exerciseId: z.coerce.number(),
});

export const submitWorkoutLogSchema = z.object({
  assignmentId: z.number(),
  programDayId: z.number(),
  date: z.string(),
  completed: z.boolean().default(false),
  // Exercises logged in one day. The same reasoning as sets above, one
  // level up: without this, the per-set caps could still be multiplied by an
  // unbounded number of entries in the same request.
  entries: z.array(logEntryInputSchema).max(100).default([]),
  // The workout_logs.revision this payload was built from -- see that column's
  // own comment. Optional so an older client (or a first save, where there is
  // no log yet) still works; when it is present and does not match, the save is
  // refused rather than allowed to overwrite newer data.
  baseRevision: z.number().int().nonnegative().optional(),
  // The day's single "Warm-up done" tick (2026-11-22), kept on workout_log_warmups. Omitted =
  // leave it as stored (an older client, a day with no warm-up); true/false = set it. It rides the
  // same revision rule as the rest of the save.
  warmupDone: z.boolean().optional(),
});

/** What a coach may send when creating or editing a review.
 *
 * The clip references are validated as shapes rather than trusted: leftClip is what playback
 * loads, and a malformed one is a review that opens to a black rectangle with no way to tell
 * whether the clip was purged or the row was always wrong. */
export const reviewClipSchema = z.object({
  videoUrl: z.string().min(1),
  // "upload" is a clip filmed or imported from the Video home (own_video_clips): it hangs off no
  // set or drill, and server/storage.ts already treats that word as "belongs to the review".
  source: z.enum(["set", "skill", "reference", "upload"]),
  label: z.string().max(200),
  /** The set this clip came from, when it has one -- what the bar-path overlay tool reads. */
  setId: z.number().int().positive().optional().nullable(),
  repBreakdown: z
    .array(z.object({ repNumber: z.number(), startT: z.number(), endT: z.number() }))
    .max(200)
    .optional()
    .nullable(),
});

/** Two to six matched moments, or none. Each is a time on the left clip and one on the right. */
export const reviewSyncPointsSchema = z
  .array(z.object({ l: z.number().min(0).max(36000), r: z.number().min(0).max(36000) }))
  .min(2)
  .max(6)
  .optional()
  .nullable();

export const createVideoReviewSchema = z.object({
  athleteId: z.number().int().positive().optional().nullable(),
  title: z.string().min(1).max(200),
  leftClip: reviewClipSchema,
  rightClip: reviewClipSchema.optional().nullable(),
  syncL: z.number().optional(),
  syncR: z.number().optional(),
  syncPoints: reviewSyncPointsSchema,
  mode: z.enum(["split", "overlay"]).optional(),
  overlaySettings: z
    .object({
      opacity: z.number().min(0).max(1),
      mirror: z.boolean(),
      scale: z.number().positive(),
      dx: z.number(),
      dy: z.number(),
    })
    .optional()
    .nullable(),
});

export const updateVideoReviewSchema = z.object({
  title: z.string().min(1).max(200).optional(),
  syncL: z.number().optional(),
  syncR: z.number().optional(),
  mode: z.enum(["split", "overlay"]).optional(),
  overlaySettings: createVideoReviewSchema.shape.overlaySettings,
  /** true shares with the athlete, false takes it back. */
  shared: z.boolean().optional(),
});

/** The whole timeline. Capped because a review is a few hundred marks at most -- a payload of
 * fifty thousand is a bug or an attack, and either way it should not reach the insert. */
export const replaceVideoReviewEventsSchema = z.object({
  events: z
    .array(
      z.object({
        t: z.number().min(0),
        side: z.enum(["left", "right", "both"]).default("left"),
        holdSeconds: z.number().positive().optional().nullable(),
        payload: reviewEventPayloadSchema,
      }),
    )
    .max(2000),
});

export const createReferenceClipSchema = z.object({
  title: z.string().min(1).max(200),
  movement: z.string().max(120).optional().nullable(),
  notes: z.string().max(2000).optional().nullable(),
});

/** A clip added from the Video home. `aboutAthleteId` is who the clip shows: required to be
 * stated by a coach (a roster athlete's id, or null for "nobody on my roster"); ignored for an
 * athlete, whose own clip is always about themselves. Sent as form fields beside the file, so
 * the id arrives as a string. */
export const createOwnVideoClipSchema = z.object({
  title: z.string().trim().min(1).max(200),
  aboutAthleteId: z
    .union([z.literal("none"), z.coerce.number().int().positive()])
    .optional(),
  /** Present when the clip was filmed with the recorder and already uploaded (form-videos). */
  videoUrl: z.string().min(1).optional(),
});

/** Saving a roster athlete's clip as a reference. The server copies the FILE; the client only
 * names which clip and why. */
export const saveClipAsReferenceSchema = z.object({
  athleteId: z.number().int().positive(),
  videoUrl: z.string().min(1),
  title: z.string().min(1).max(200),
  movement: z.string().max(120).optional().nullable(),
  notes: z.string().max(2000).optional().nullable(),
});

// ---------- Types ----------

export type User = typeof users.$inferSelect;
export type InsertUser = typeof users.$inferInsert;
export type Exercise = typeof exercises.$inferSelect;
export type SkillExercise = typeof skillExercises.$inferSelect;
export type SkillProgram = typeof skillPrograms.$inferSelect;
export type SkillAssignment = typeof skillAssignments.$inferSelect;
export type SkillSessionLog = typeof skillSessionLogs.$inferSelect;
export type SkillDayLog = typeof skillDayLogs.$inferSelect;
export type SkillDayComment = typeof skillDayComments.$inferSelect;
export type Program = typeof programs.$inferSelect;
export type ProgramWeek = typeof programWeeks.$inferSelect;
export type ProgramDay = typeof programDays.$inferSelect;
export type ProgramExercise = typeof programExercises.$inferSelect;
export type Assignment = typeof assignments.$inferSelect;
export type AssignmentCorrective = typeof assignmentCorrectives.$inferSelect;
export type WorkoutLog = typeof workoutLogs.$inferSelect;
export type WorkoutLogEntry = typeof workoutLogEntries.$inferSelect;
export type WorkoutSetEntry = typeof workoutSetEntries.$inferSelect;
export type WorkoutComment = typeof workoutComments.$inferSelect;
export type Team = typeof teams.$inferSelect;

export type SignupInput = z.infer<typeof signupSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
export type ProgramStructureInput = z.infer<typeof programStructureSchema>;
export type SkillProgramStructureInput = z.infer<typeof skillProgramStructureSchema>;
export type CreateSkillSessionLogInput = z.infer<typeof createSkillSessionLogSchema>;

export const generateProgramDraftSchema = z.object({
  prompt: z.string().trim().min(5).max(500),
  // Optional -- lets a coach point the draft at one specific roster athlete
  // so the AI can read that athlete's real profile (sport/position/age/
  // season) instead of guessing from the prompt text alone. Omitted for the
  // normal "build a reusable program, assign it later" flow.
  athleteId: z.number().int().positive().optional(),
});
export type GenerateProgramDraftInput = z.infer<typeof generateProgramDraftSchema>;
export type InsertAssignmentInput = z.infer<typeof insertAssignmentSchema>;
export type UpdateAssignmentInput = z.infer<typeof updateAssignmentSchema>;
export type UpdateProgramDayInput = z.infer<typeof updateProgramDaySchema>;
export type UpdateCorrectivesInput = z.infer<typeof updateCorrectivesSchema>;
export type ApplyCorrectivesToDaysInput = z.infer<typeof applyCorrectivesToDaysSchema>;
export type SubmitWorkoutLogInput = z.infer<typeof submitWorkoutLogSchema>;

// Reattaches a form-check/tracker video to the exact set it was recorded
// for, after a deferred (queued-for-Wi-Fi) upload finally completes -- see
// client/src/lib/video-offline-store.ts. Every autosave of a workout day is
// a full delete-and-reinsert of that day's set rows (see
// storage.submitWorkoutLog), so no set ever has a stable database id to
// capture at record time; this tuple is the actual stable address instead.
//
// Since 2026-09-20 the address is two-tier. A set row DOES have an id between saves, and the
// day's save response now hands those ids back (submitWorkoutLog's savedSetRowIds), so a
// queued clip carries `workoutSetEntryId` when it has one. The server tries that row FIRST
// and falls back to the tuple when the id no longer exists (the day was resaved -- ids are
// never reused, so a stale id can only miss, never land on the wrong set). The tuple stays
// required because it is the only address a clip filmed before its first save can have.
export const VIDEO_ATTACH_REASONS = [
  "offline_flush",
  "server_error_retry",
  "manual",
  // A live upload that outlived the dialog that started it. Nothing was ever queued -- the clip
  // went straight up and the athlete simply was not made to wait for it. Distinct from
  // offline_flush so a coach reading the row can tell "no Wi-Fi at the time" from "uploaded
  // normally, just after the set was saved".
  "background_upload",
] as const;
export type VideoAttachReason = (typeof VIDEO_ATTACH_REASONS)[number];
export const attachVideoToSetSchema = z.object({
  assignmentId: z.number(),
  programDayId: z.number(),
  date: z.string(),
  programExerciseId: z.number(),
  setNumber: z.number(),
  videoUrl: z.string(),
  workoutSetEntryId: z.number().int().positive().optional(),
  // Why this clip is arriving out of band -- stored on the set row as videoAttachReason and,
  // when the attach fails, on the unattached_video_uploads row. Optional only so a client from
  // before this field existed still attaches; it is recorded as null then.
  reason: z.enum(VIDEO_ATTACH_REASONS).optional(),
  // Shown in the Video Bank when the attach fails ("Bench Press · Set 3"); the server has no
  // other way to name a clip whose target set it could not find.
  label: z.string().trim().max(200).optional(),
});
export type AttachVideoToSetInput = z.infer<typeof attachVideoToSetSchema>;

/** Every way attachVideoToLoggedSet can decline. Each is a different fix for the athlete, so
 * the unattached row records which one it was rather than a bare false. */
export const UNATTACHED_VIDEO_CAUSES = [
  "not_your_upload",
  "assignment_not_yours",
  "no_log_for_date",
  "exercise_not_logged",
  "set_not_logged",
  "set_already_has_video",
] as const;
export type UnattachedVideoCause = (typeof UNATTACHED_VIDEO_CAUSES)[number];

export const attachUnattachedVideoSchema = z.object({
  workoutSetEntryId: z.number().int().positive(),
});
export type AttachUnattachedVideoInput = z.infer<typeof attachUnattachedVideoSchema>;
export type UpdatePreferencesInput = z.infer<typeof updatePreferencesSchema>;
export type UpdateProfileInput = z.infer<typeof updateProfileSchema>;
export type UpdateNotificationPrefsInput = z.infer<typeof updateNotificationPrefsSchema>;
export type UpdatePushCategoryPrefsInput = z.infer<typeof updatePushCategoryPrefsSchema>;
export type UpdateBrandingInput = z.infer<typeof updateBrandingSchema>;
export type UpdateExercisePageThemeInput = z.infer<typeof updateExercisePageThemeSchema>;
export type UpdateTeamBrandingInput = z.infer<typeof updateTeamBrandingSchema>;
export type UpdateStaffTitleInput = z.infer<typeof updateStaffTitleSchema>;
export type UpdateNavPrefsInput = z.infer<typeof updateNavPrefsSchema>;
export type UpdateAccountNameInput = z.infer<typeof updateAccountNameSchema>;
export type UpdateAccountEmailInput = z.infer<typeof updateAccountEmailSchema>;
export type UpdateAccountPasswordInput = z.infer<typeof updateAccountPasswordSchema>;
export type UpdatePersonalThemeInput = z.infer<typeof updatePersonalThemeSchema>;
export type UpdateCoachingPhilosophyInput = z.infer<typeof updateCoachingPhilosophySchema>;
export type UpdateCoachBillingInput = z.infer<typeof updateCoachBillingSchema>;
export type CreateRedeemCodeInput = z.infer<typeof createRedeemCodeSchema>;
/** What a caller may hand createRedeemCode: the defaults (a new-account free-time code) apply. */
export type CreateRedeemCodeDraft = z.input<typeof createRedeemCodeSchema>;
export type RedeemCodeInput = z.infer<typeof redeemCodeInputSchema>;
export type UpdateFreeAgentBillingInput = z.infer<typeof updateFreeAgentBillingSchema>;
export type CreateWorkoutCommentInput = z.infer<typeof createWorkoutCommentSchema>;
export type CreateSkillDayCommentInput = z.infer<typeof createSkillDayCommentSchema>;
export type SetSkillDayCompleteInput = z.infer<typeof setSkillDayCompleteSchema>;
export type CreateExerciseReportInput = z.infer<typeof createExerciseReportSchema>;
export type ResolveSubmissionInput = z.infer<typeof resolveSubmissionSchema>;

// healthStatus is coach-only -- deliberately excluded here so it never rides
// along in an athlete's own login/signup/me response. Coach-facing roster
// endpoints attach it explicitly (see getRosterForCoach).
// staffTitle isn't a users column (it lives on coachStaff, since it's set
// by the primary coach per staff member, not by the account itself) --
// bolted on here so a coach's own /api/auth/me response can carry their
// display title without a users table column that would be meaningless
// for a primary coach or non-staff account. See auth.ts's toPublicUser.
export type PublicUser = Omit<
  User,
  "passwordHash" | "healthStatus" | "agreedToTermsText" | "mfaSecret" | "mfaBackupCodeHashes"
> & {
  staffTitle?: string | null;
  isPrimaryCoach?: boolean;
  // Coaches only: true when this coach is on a staff as an athletic trainer (shared/staff-kinds.ts).
  isAthleticTrainer?: boolean;
  // Not a users column -- computed per-request from this coach's own
  // coachStaff row (see getHiddenSectionsForCoach) and attached by
  // /api/auth/me. Always [] for a primary/non-staff coach, and absent
  // entirely for an athlete/admin.
  hiddenSections?: CoachSection[];
  // Athletes only. True while this athlete is a known minor with no guardian
  // account linked, which is exactly when the guardian gate in routes.ts
  // refuses everything they try. The client uses it to show them why rather
  // than a screen of controls that all fail.
  guardianLinkRequired?: boolean;
  // Athletes only, under 13: the guardian has claimed the link and the account is still held,
  // because a linked guardian's card has not yet been charged once (counsel, 2026-10-03: the
  // emailed claim alone is not verifiable parental consent under COPPA for Forge's data).
  guardianVerificationRequired?: boolean;
  // Athletes only: a Free Agent whose trial has ended and who holds no plan. The client sends
  // them to the plans screen; server/free-agent-plan.ts is the rule and the wall.
  planRequired?: boolean;
  /** An athlete account an admin has exempted from paying (users.isBetaAccount). */
  planCoveredByForge?: boolean;
  // Athletes only, and the OTHER reason the same gate holds someone: no date of birth on file, so
  // their tier cannot be derived and nobody can say whether they need a guardian at all. Separate
  // from guardianLinkRequired because the two need different screens -- waiting on a parent is
  // nothing the athlete can act on, while a missing birthdate is one field they fill in
  // themselves, and showing them the wrong one hands them an instruction they cannot follow.
  dateOfBirthRequired?: boolean;
  // Every role that films its own training (athlete, coach, admin -- see
  // ROLES_THAT_FILM_THEIR_OWN_TRAINING in server/auth.ts). True for an ADULT who has not agreed
  // to the biometric release -- a minor athlete's comes from their guardian at claim time, and a
  // coach or admin account is an adult account. While true, the capture gate in
  // submitWorkoutLog refuses to store new skeleton frames or path traces for them, so this is
  // what lets the client ask before they film rather than dropping what they filmed afterwards.
  // Never a substitute for that gate: a client flag is a convenience, not a rule.
  biometricReleaseRequired?: boolean;
  // Minor athletes only. The minor's counterpart: no biometric consent on file, and the athlete cannot
  // give it -- their guardian can, from the guardian dashboard (recordBiometricReleaseAsGuardian).
  // Lets the workout screen say so before the tracker opens rather than after the capture gate
  // has silently dropped the numbers. Convenience only; the gate is the rule.
  biometricReleaseAwaitingGuardian?: boolean;
  /** True until the athlete has personally acknowledged the assumption-of-risk release. A
   * guardian having agreed for them does not clear it -- see hasAcknowledgedAssumptionOfRisk. */
  assumptionOfRiskRequired?: boolean;
  // True when this account has at least one guardian link, whatever its role
  // -- guardianship is a relationship, so a Free Agent parent or a coach who
  // is also a parent both get the guardian view. UI convenience only;
  // requireGuardianAccess on the server is the enforcement.
  hasGuardianLinks?: boolean;
  /** True when the live signup agreement differs from the text this account
   * last accepted (healthcare notice ignored -- an append is not a new set of
   * terms). Counsel's rule: an updated agreement binds an existing user only
   * if they were given actual notice and a chance to accept or reject, so the
   * client re-asks. A minor still reports true; only their guardian can
   * answer, and the server refuses their own acceptance. */
  needsTermsAcceptance?: boolean;
};

export const updateHealthStatusSchema = z.object({
  healthStatus: z.enum(["healthy", "hurt"]),
});
export type UpdateHealthStatusInput = z.infer<typeof updateHealthStatusSchema>;

// IANA zone name. Validated by asking Intl whether it can actually format
// in it (see the route) rather than against a hardcoded list, which would
// go stale as the tz database gains zones.
export const setTimeZoneSchema = z.object({
  timeZone: z.string().trim().min(1).max(64),
});
export type SetTimeZoneInput = z.infer<typeof setTimeZoneSchema>;

export const setTrackingOptOutSchema = z.object({
  trackingOptOut: z.boolean(),
});
export type SetTrackingOptOutInput = z.infer<typeof setTrackingOptOutSchema>;

export const updateCoachFeaturesSchema = z
  .object(
    Object.fromEntries(COACH_FEATURES.map((key) => [key, z.boolean().optional()])) as Record<
      CoachFeature,
      z.ZodOptional<z.ZodBoolean>
    >,
  )
  // AN UPDATE THAT CHANGES NOTHING IS NOT A SUCCESSFUL UPDATE.
  //
  // Every field is optional, so zod stripped an unrecognised key and handed the route an empty
  // object, which it applied and answered 200 with the unchanged state. A misspelled flag and a
  // saved one were indistinguishable to the caller. Same refusal updateNutritionTargetsSchema
  // carries, for the same reason: the only body that reaches here with nothing in it is one
  // whose keys were all wrong.
  .refine((data) => Object.keys(data).length > 0, {
    message: "No recognised feature flag in the request",
  });
export type UpdateCoachFeaturesInput = z.infer<typeof updateCoachFeaturesSchema>;

export const pushSubscribeSchema = z.object({
  endpoint: z.string().url(),
  keys: z.object({
    p256dh: z.string().min(1),
    auth: z.string().min(1),
  }),
});
export type PushSubscribeInput = z.infer<typeof pushSubscribeSchema>;

export const apnsSubscribeSchema = z.object({
  deviceToken: z.string().min(1),
});
export type ApnsSubscribeInput = z.infer<typeof apnsSubscribeSchema>;

export const createTeamPostSchema = z.object({
  body: z.string().trim().min(1).max(2000),
  isAnnouncement: z.boolean().optional().default(false),
});
export type CreateTeamPostInput = z.infer<typeof createTeamPostSchema>;
export type TeamPost = typeof teamPosts.$inferSelect;

export const createBodyMetricSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Invalid date"),
  weight: z.coerce.number().positive(),
  weightUnit: z.enum(["lbs", "kg"]),
  bodyFatPercent: z.coerce.number().min(0).max(100).optional(),
  notes: z.string().max(500).optional(),
});
export type CreateBodyMetricInput = z.infer<typeof createBodyMetricSchema>;

/** Correcting a weigh-in already on file. Body fat: a number sets it, null clears it, an absent
 *  key leaves what is stored (the coach's editor never shows the field, so it never sends it). */
export const updateBodyMetricSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Invalid date"),
  weight: z.coerce.number().positive(),
  weightUnit: z.enum(["lbs", "kg"]),
  bodyFatPercent: z.coerce.number().min(0).max(100).nullable().optional(),
});
export type UpdateBodyMetricInput = z.infer<typeof updateBodyMetricSchema>;
export type BodyMetric = typeof bodyMetrics.$inferSelect;

/**
 * A DATED STANDING HEIGHT. Range-checked where `users.heightIn` is not, and that asymmetry is
 * deliberate.
 *
 * `updateProfileSchema` accepts `min(0).nullable()` because a profile height is read by rulers
 * that already guard a non-positive value in six places, so a bad one degrades. A dated height is
 * read as a DIFFERENCE over months: typing 7 where 70 was meant turns into roughly -190 cm/yr on
 * a coach's page -- a number that reads as a medical emergency and is a missing digit. 36 to 96
 * inches covers every athlete Forge will ever hold (a ten-year-old at three feet, an eight-foot
 * adult) and refuses both halves of that typo.
 *
 * ONE DAY OF FUTURE TOLERANCE, not zero. The date is the athlete's own local day and the server's
 * is UTC, so an athlete at UTC+13 typing today is legitimately a day ahead -- the same reason the
 * Anvil has the client decide the check's calendar day. Past that it is a mistyped year, which
 * would sit unread (every Anvil query is `lte(date, to)`) until it silently became the series'
 * endpoint a year later.
 */
export const recordAthleteHeightSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Invalid date"),
  heightIn: z.coerce
    .number()
    .min(36, "That height looks too small -- enter it in inches")
    .max(96, "That height looks too large -- enter it in inches"),
});
export type RecordAthleteHeightInput = z.infer<typeof recordAthleteHeightSchema>;
export type AthleteHeight = typeof athleteHeights.$inferSelect;

export type TestingResult = typeof testingResults.$inferSelect;

export type GoniometerReading = typeof goniometerReadings.$inferSelect;
export type InsertGoniometerReading = z.infer<typeof insertGoniometerReadingSchema>;

// Every field optional/nullable -- a coach (or a Free Agent editing their
// own, see the athlete nutrition routes) can set as many or as few of these
// as they actually have real numbers for; partial data is normal, not an
// error state.
export const updateNutritionTargetsSchema = z
  .object({
  caloriesKcal: z.coerce.number().int().min(0).max(20000).optional().nullable(),
  proteinG: z.coerce.number().min(0).max(1000).optional().nullable(),
  carbsG: z.coerce.number().min(0).max(2000).optional().nullable(),
  fatG: z.coerce.number().min(0).max(1000).optional().nullable(),
  fiberG: z.coerce.number().min(0).max(300).optional().nullable(),
  waterOz: z.coerce.number().min(0).max(1000).optional().nullable(),
  calciumMg: z.coerce.number().min(0).max(10000).optional().nullable(),
  ironMg: z.coerce.number().min(0).max(200).optional().nullable(),
  vitaminDMcg: z.coerce.number().min(0).max(1000).optional().nullable(),
  potassiumMg: z.coerce.number().min(0).max(20000).optional().nullable(),
  magnesiumMg: z.coerce.number().min(0).max(5000).optional().nullable(),
  sodiumMg: z.coerce.number().min(0).max(20000).optional().nullable(),
  vitaminB12Mcg: z.coerce.number().min(0).max(5000).optional().nullable(),
  zincMg: z.coerce.number().min(0).max(200).optional().nullable(),
  notes: z.string().trim().max(1000).optional().nullable(),
  })
  // Every field is optional, so {} parsed cleanly and the route answered 200
  // having changed nothing -- and so did a body whose keys were all
  // misspelled, since unknown keys are stripped before this runs. A client
  // sending calorieTarget instead of caloriesKcal got a success and a
  // silently unchanged row. Same guard, and the same reasoning, as
  // updateNotificationPrefsSchema's.
  .refine((data) => Object.keys(data).length > 0, {
    message: "Provide at least one target to change",
  });
export type UpdateNutritionTargetsInput = z.infer<typeof updateNutritionTargetsSchema>;
export type NutritionTargets = typeof nutritionTargets.$inferSelect;

// The number fields of a target, each with the range the targets editor enforces, read off the one
// list in nutrition-target-fields.ts. Spread by the photographed-sheet import's row schema and its
// apply route, so that path carries every micronutrient the table holds rather than its own list.
export function nutritionTargetNumberShape() {
  const shape = updateNutritionTargetsSchema.shape;
  return Object.fromEntries(NUTRITION_TARGET_FIELDS.map((f) => [f.key, shape[f.key]])) as {
    [K in NutritionTargetKey]: (typeof shape)[K];
  };
}

// The nutrition AI's one-time (until reset) goal questionnaire -- see
// NUTRITION_GOALS/the users.nutritionGoal columns above.
export const setNutritionGoalSchema = z.object({
  nutritionGoal: z.enum(NUTRITION_GOALS),
  nutritionGoalNote: z.string().trim().max(300).optional().nullable(),
});
export type SetNutritionGoalInput = z.infer<typeof setNutritionGoalSchema>;

export const testingTrendsQuerySchema = z.object({
  // Keep in step with TESTING_METRICS in shared/testing-metrics.ts, which is
  // what the coach's Team Trends chip row is built from. threeConeSeconds was
  // in that list and missing here, so the 3-Cone / L-Drill chip 400'd -- the
  // column exists on testing_results and the query needed nothing else.
  metric: z.enum([
    "fortyYardDash",
    "verticalJumpIn",
    "broadJumpIn",
    "proAgilitySeconds",
    "threeConeSeconds",
    "benchMaxLbs",
    "squatMaxLbs",
    "deadliftMaxLbs",
  ]),
});
export type TestingMetric = z.infer<typeof testingTrendsQuerySchema>["metric"];

export const createGoalSchema = z
  .object({
    type: z.enum(["exercise", "testing", "skill"]),
    exerciseId: z.coerce.number().optional(),
    testingMetric: z.enum([
      "fortyYardDash",
      "verticalJumpIn",
      "broadJumpIn",
      "proAgilitySeconds",
      "benchMaxLbs",
      "squatMaxLbs",
      "deadliftMaxLbs",
    ]).optional(),
    skillExerciseId: z.coerce.number().optional(),
    targetValue: z.coerce.number().positive(),
    targetUnit: z.string().trim().min(1).max(10),
    targetDate: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, "Invalid date")
      .optional(),
  })
  .refine((data) => (data.type === "exercise" ? data.exerciseId != null : true), {
    message: "exerciseId is required for exercise goals",
  })
  .refine((data) => (data.type === "testing" ? data.testingMetric != null : true), {
    message: "testingMetric is required for testing goals",
  })
  .refine((data) => (data.type === "skill" ? data.skillExerciseId != null : true), {
    message: "skillExerciseId is required for skill goals",
  });
export type CreateGoalInput = z.infer<typeof createGoalSchema>;
export type Goal = typeof goals.$inferSelect;

export const suggestGoalTargetSchema = z
  .object({
    type: z.enum(["exercise", "testing"]),
    exerciseId: z.coerce.number().optional(),
    testingMetric: z
      .enum([
        "fortyYardDash",
        "verticalJumpIn",
        "broadJumpIn",
        "proAgilitySeconds",
        "benchMaxLbs",
        "squatMaxLbs",
        "deadliftMaxLbs",
      ])
      .optional(),
    // The unit the caller will store the suggested target in. The trend the
    // model reasons over is normalized to pounds (a history spanning a unit
    // switch is otherwise a cliff that never happened), so without this the
    // number came back in pounds and was written straight into a goal the
    // athlete had labelled kg -- a target 2.2x heavier than intended.
    targetUnit: z.enum(["lbs", "kg"]).optional(),
  })
  .refine((data) => (data.type === "exercise" ? data.exerciseId != null : true), {
    message: "exerciseId is required for exercise goals",
  })
  .refine((data) => (data.type === "testing" ? data.testingMetric != null : true), {
    message: "testingMetric is required for testing goals",
  });
export type SuggestGoalTargetInput = z.infer<typeof suggestGoalTargetSchema>;

/* FEATURE USAGE (2026-11-12). Scott: "what if some of them aren't being used, can't be used, cant
 * even be seen? how would we know? ... i don't want to see who is doing the looking, just what they
 * are looking at." One row per day, per page, action or named interaction, per kind of account,
 * per platform: how many uses, how many the server refused or failed, and on how many person-days.
 * Nothing here says who: no account id, no path with an id in it (a page is its route pattern, an
 * action its route template), no content. See server/feature-usage.ts and shared/feature-usage.ts. */
export const featureUsageDaily = pgTable(
  "feature_usage_daily",
  {
    id: serial("id").primaryKey(),
    day: date("day").notNull(),
    kind: text("kind").notNull(),
    feature: text("feature").notNull(),
    userGroup: text("user_group").notNull(),
    platform: text("platform").notNull(),
    uses: integer("uses").notNull().default(0),
    refused: integer("refused").notNull().default(0),
    failed: integer("failed").notNull().default(0),
    people: integer("people").notNull().default(0),
  },
  (table) => ({
    dayFeatureUnique: uniqueIndex("feature_usage_daily_unique").on(table.day, table.kind, table.feature, table.userGroup, table.platform),
  }),
);
export type FeatureUsageDaily = typeof featureUsageDaily.$inferSelect;

/** Only what is needed to count a person once per day: a keyed hash that changes every day, so no
 * row can be joined to another day's, and rows older than yesterday are deleted on every flush. */
export const featureUsageSeen = pgTable(
  "feature_usage_seen",
  {
    day: date("day").notNull(),
    kind: text("kind").notNull(),
    feature: text("feature").notNull(),
    userGroup: text("user_group").notNull(),
    personKey: text("person_key").notNull(),
  },
  (table) => ({
    seenUnique: uniqueIndex("feature_usage_seen_unique").on(table.day, table.kind, table.feature, table.userGroup, table.personKey),
  }),
);

/** Page to page: "came-from" (the page somebody was on before this one) and "done-on" (an action
 * saved or changed while on this page). Patterns only, counts only. */
export const featureUsagePaths = pgTable(
  "feature_usage_paths",
  {
    id: serial("id").primaryKey(),
    day: date("day").notNull(),
    kind: text("kind").notNull(),
    page: text("page").notNull(),
    other: text("other").notNull(),
    uses: integer("uses").notNull().default(0),
  },
  (table) => ({
    pathUnique: uniqueIndex("feature_usage_paths_unique").on(table.day, table.kind, table.page, table.other),
  }),
);

/** The day each page, action or interaction was first in the app, so a zero on something added
 * yesterday is not read like a zero on something three months old. */
export const featureFirstSeen = pgTable(
  "feature_first_seen",
  {
    kind: text("kind").notNull(),
    feature: text("feature").notNull(),
    firstSeen: date("first_seen").notNull(),
  },
  (table) => ({
    featureUnique: uniqueIndex("feature_first_seen_unique").on(table.kind, table.feature),
  }),
);

// ---- DEVICE INTEGRATIONS (2026-11-21) ----
// Force plates and velocity devices a coach connects, so their readings land in Forge on their
// own, plus a CSV upload for a device with no API. See shared/device-integrations.ts for the
// rules and server/device-integrations.ts for the reads and writes.

/** One connected device account per program and vendor. `coachId` is the PRIMARY coach: a
 *  program has one Hawkin account, whichever assistant clicked Connect. `credentials` is a JSON
 *  object encrypted with server/field-encryption.ts (AES-256-GCM, key outside the database); it
 *  is never sent to a client. `vendor` is text, not a pgEnum, so a new vendor is not a migration. */
export const deviceConnections = pgTable(
  "device_connections",
  {
    id: serial("id").primaryKey(),
    coachId: integer("coach_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    vendor: text("vendor").notNull(),
    credentials: text("credentials").notNull(),
    /** "active" | "error" | "awaiting_partner_access". */
    status: text("status").notNull().default("active"),
    /** Where the next pull starts, in the vendor's own terms (Hawkin's lastSyncTime, GymAware's
     *  epoch seconds). Null means "from the lookback window", which is what a newly linked athlete
     *  needs. */
    syncCursor: text("sync_cursor"),
    lastSyncedAt: timestamp("last_synced_at"),
    lastError: text("last_error"),
    createdByUserId: integer("created_by_user_id").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => ({
    coachVendorUnique: uniqueIndex("device_connections_coach_vendor_unique").on(table.coachId, table.vendor),
  }),
);
export type DeviceConnection = typeof deviceConnections.$inferSelect;

/** A device's athlete and the Forge athlete they are. Matched by email, then an exact name; a
 *  null `athleteId` is UNMATCHED and listed for the coach to resolve -- never guessed. The
 *  vendor's email is not stored: it is used to match at sync time and dropped. */
export const deviceAthleteLinks = pgTable(
  "device_athlete_links",
  {
    id: serial("id").primaryKey(),
    connectionId: integer("connection_id")
      .notNull()
      .references(() => deviceConnections.id, { onDelete: "cascade" }),
    vendorAthleteId: text("vendor_athlete_id").notNull(),
    vendorAthleteName: text("vendor_athlete_name"),
    athleteId: integer("athlete_id").references(() => users.id, { onDelete: "cascade" }),
    /** "email" | "name" | "coach". */
    matchedBy: text("matched_by"),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => ({
    connectionVendorAthleteUnique: uniqueIndex("device_athlete_links_connection_vendor_athlete_unique").on(
      table.connectionId,
      table.vendorAthleteId,
    ),
  }),
);
export type DeviceAthleteLink = typeof deviceAthleteLinks.$inferSelect;

/** One reading as the device sent it. `raw` is the vendor's payload untouched (for a CSV, the row
 *  and the mapping the coach chose); every number shown is DERIVED from it on read
 *  (shared/device-integrations.ts readingNumbers), never stored. Unique per program, vendor and
 *  the vendor's own id, so a second sync or a second upload of the same file writes nothing. */
export const deviceReadings = pgTable(
  "device_readings",
  {
    id: serial("id").primaryKey(),
    athleteId: integer("athlete_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    coachId: integer("coach_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    connectionId: integer("connection_id").references(() => deviceConnections.id, { onDelete: "set null" }),
    vendor: text("vendor").notNull(),
    vendorReadingId: text("vendor_reading_id").notNull(),
    recordedAt: timestamp("recorded_at").notNull(),
    metricKind: text("metric_kind").notNull(),
    exerciseName: text("exercise_name"),
    raw: json("raw").notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => ({
    vendorReadingUnique: uniqueIndex("device_readings_coach_vendor_reading_unique").on(
      table.coachId,
      table.vendor,
      table.vendorReadingId,
    ),
    athleteRecordedIdx: index("device_readings_athlete_recorded_idx").on(table.athleteId, table.recordedAt),
  }),
);
export type DeviceReading = typeof deviceReadings.$inferSelect;

// ---- COACH MESSAGING (2026-11-21) ----
// Private coach <-> athlete messages, and ONLY inside a coaching relationship (Scott: "i want 0,
// absolute 0 communication between users when they aren't being coached"). One row per message;
// a "thread" is the (coachId, athleteId) pair, and the sender is always one of those two people
// (CHECK in reconcile-schema.ts). There is no route by which an athlete addresses another athlete
// or a Free Agent addresses anyone: every write goes through `insertCoachMessage` in
// server/coach-messages.ts, which takes a SendPermit only `sendPermitFor` can mint, after the
// coaching-relationship guard. server/no-athlete-to-athlete-communication.test.ts holds that.
//
// No edit and no hard delete by users: `removedAt` hides the body from the OTHER party and keeps
// it for an admin audit and for a minor's guardian. A thread whose relationship ended stays
// readable to its two parties and takes no new message. A user's own account deletion still
// cascades -- how long messages with a minor should outlive an account is with counsel
// (docs/legal-open-questions.md).
export const coachAthleteMessages = pgTable(
  "coach_athlete_messages",
  {
    id: serial("id").primaryKey(),
    coachId: integer("coach_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    athleteId: integer("athlete_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    senderId: integer("sender_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    body: text("body").notNull(),
    // A private reply to a coach's Team Board post: the post it answers, so the thread can quote it.
    teamPostId: integer("team_post_id").references(() => teamPosts.id, { onDelete: "set null" }),
    removedAt: timestamp("removed_at"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => ({
    threadIdx: index("coach_athlete_messages_thread_idx").on(table.coachId, table.athleteId, table.createdAt),
    athleteIdx: index("coach_athlete_messages_athlete_idx").on(table.athleteId),
  }),
);
export type CoachAthleteMessage = typeof coachAthleteMessages.$inferSelect;

/** When each party last opened a thread, for the unread counts. One row per reader per thread. */
export const coachAthleteMessageReads = pgTable(
  "coach_athlete_message_reads",
  {
    id: serial("id").primaryKey(),
    userId: integer("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    coachId: integer("coach_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    athleteId: integer("athlete_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    lastReadAt: timestamp("last_read_at").notNull().defaultNow(),
  },
  (table) => ({
    readerThreadUnique: uniqueIndex("coach_athlete_message_reads_unique").on(table.userId, table.coachId, table.athleteId),
  }),
);

/** One party of a coach and athlete thread has stopped messages in it (2026-12-11, App Store
 * guideline 1.2: a way to block). While a row exists NEITHER side sends in that thread; both still
 * read it. Only the person who blocked can lift it. It changes nothing else about the coaching. */
export const coachMessageBlocks = pgTable(
  "coach_message_blocks",
  {
    id: serial("id").primaryKey(),
    blockerId: integer("blocker_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    coachId: integer("coach_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    athleteId: integer("athlete_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => ({
    blockerThreadUnique: uniqueIndex("coach_message_blocks_unique").on(table.blockerId, table.coachId, table.athleteId),
  }),
);

// ---- WEIGHT ROOM MODE (2026-11-21) ----
// A coach runs one shared tablet in the weight room (a "station") and the athletes on a team log
// their own assigned sets on it, each by tapping their tile; and a gym TV shows the team's boards
// through a read-only display link. See server/weight-room.ts.

/** One row per save made at a station: which coach's session made it, for which athlete, on which
 * day, and the revision it produced. The set rows themselves are the athlete's ordinary
 * workout_set_entries (the station goes through submitWorkoutLog), so this table is the only way
 * to tell later that a day was typed on the coach's tablet rather than the athlete's phone. */
export const weightRoomStationEntries = pgTable(
  "weight_room_station_entries",
  {
    id: serial("id").primaryKey(),
    coachId: integer("coach_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    athleteId: integer("athlete_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    teamId: integer("team_id").references(() => teams.id, { onDelete: "set null" }),
    workoutLogId: integer("workout_log_id").references(() => workoutLogs.id, { onDelete: "set null" }),
    assignmentId: integer("assignment_id").notNull(),
    programDayId: integer("program_day_id").notNull(),
    date: date("date").notNull(),
    revision: integer("revision"),
    setsWritten: integer("sets_written").notNull().default(0),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => ({
    athleteDateIdx: index("weight_room_station_entries_athlete_date_idx").on(table.athleteId, table.date),
  }),
);
export type WeightRoomStationEntry = typeof weightRoomStationEntries.$inferSelect;

/** A gym TV's read-only link to one team's boards. Only the token's SHA-256 is stored: the link is
 * shown once, when it is made, and a lost one is revoked and replaced rather than recovered. */
export const weightRoomDisplayTokens = pgTable(
  "weight_room_display_tokens",
  {
    id: serial("id").primaryKey(),
    coachId: integer("coach_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    teamId: integer("team_id")
      .notNull()
      .references(() => teams.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull(),
    label: text("label"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    revokedAt: timestamp("revoked_at"),
    lastSeenAt: timestamp("last_seen_at"),
  },
  (table) => ({
    tokenHashUnique: uniqueIndex("weight_room_display_tokens_hash_unique").on(table.tokenHash),
    coachIdx: index("weight_room_display_tokens_coach_idx").on(table.coachId),
  }),
);
export type WeightRoomDisplayToken = typeof weightRoomDisplayTokens.$inferSelect;

// ---- ATTENDANCE AND PARENT SUMMARY (2026-11-21) ----
/** A coach's attendance mark: one per athlete per day per PROGRAM. `programCoachId` is the primary
 * coach (storage.getPrimaryCoachId), so the head coach and every assistant read and correct the same
 * mark. `teamId` records which team view it was marked from and decides nothing: an athlete on two
 * teams is one person in one room. `status` is one of ATTENDANCE_STATUSES (shared/attendance.ts);
 * clearing a mark deletes the row. See server/attendance.ts. */
export const attendanceRecords = pgTable(
  "attendance_records",
  {
    id: serial("id").primaryKey(),
    programCoachId: integer("program_coach_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    athleteId: integer("athlete_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    date: date("date").notNull(),
    status: text("status").notNull(),
    teamId: integer("team_id").references(() => teams.id, { onDelete: "set null" }),
    markedByCoachId: integer("marked_by_coach_id").references(() => users.id, { onDelete: "set null" }),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => ({
    programAthleteDateUnique: uniqueIndex("attendance_records_program_athlete_date_unique").on(
      table.programCoachId,
      table.athleteId,
      table.date,
    ),
    athleteDateIdx: index("attendance_records_athlete_date_idx").on(table.athleteId, table.date),
  }),
);
export type AttendanceRecord = typeof attendanceRecords.$inferSelect;

/** A guardian who turned OFF the weekly summary email for one child. The email is on by default, so
 * the absence of a row is "on"; the toggle on the guardian dashboard writes or deletes it. */
export const guardianWeeklySummaryOptOuts = pgTable(
  "guardian_weekly_summary_opt_outs",
  {
    id: serial("id").primaryKey(),
    guardianId: integer("guardian_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    athleteId: integer("athlete_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => ({
    guardianAthleteUnique: uniqueIndex("guardian_weekly_summary_opt_outs_unique").on(table.guardianId, table.athleteId),
  }),
);

/** One row per weekly summary email sent: guardian, child, and the Monday of the week it covered.
 * The row is CLAIMED before the send (insert ... on conflict do nothing) and removed again if the
 * send fails, so a rerun of the job the same week never sends twice and a mail outage retries. */
export const guardianWeeklySummarySends = pgTable(
  "guardian_weekly_summary_sends",
  {
    id: serial("id").primaryKey(),
    guardianId: integer("guardian_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    athleteId: integer("athlete_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    weekStart: date("week_start").notNull(),
    sentAt: timestamp("sent_at").notNull().defaultNow(),
  },
  (table) => ({
    guardianAthleteWeekUnique: uniqueIndex("guardian_weekly_summary_sends_unique").on(
      table.guardianId,
      table.athleteId,
      table.weekStart,
    ),
  }),
);
// ---- EQUIPMENT PROFILE (2026-11-21) ----
/** What a weight room HAS. One row per scope (`scopeKey`):
 *   - `program:<primaryCoachId>:default` -- a coach program's room for any team without its own;
 *   - `program:<primaryCoachId>:team:<teamId>` -- one team's room;
 *   - `personal:<userId>` -- a Free Agent's, a coach's or an admin's room for their OWN training.
 * No row means everything is available, so nothing changes for anybody until they set one.
 * `items` holds ids from shared/equipment-profile.ts; an empty list is "none, bodyweight only".
 * See server/equipment-room.ts (who reads which room) and shared/exercise-needs.ts. */
export const equipmentProfiles = pgTable(
  "equipment_profiles",
  {
    id: serial("id").primaryKey(),
    scopeKey: text("scope_key").notNull(),
    kind: text("kind").notNull(),
    ownerId: integer("owner_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    teamId: integer("team_id").references(() => teams.id, { onDelete: "cascade" }),
    items: json("items").$type<string[]>().notNull().default([]),
    dumbbellMaxLbs: integer("dumbbell_max_lbs"),
    updatedBy: integer("updated_by").references(() => users.id, { onDelete: "set null" }),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => ({
    scopeKeyUnique: uniqueIndex("equipment_profiles_scope_key_unique").on(table.scopeKey),
    ownerIdx: index("equipment_profiles_owner_idx").on(table.ownerId),
  }),
);
export type EquipmentProfileRow = typeof equipmentProfiles.$inferSelect;
// ---------------------------------------------------------------------------------------------
// WEIGHT-ROOM SHEETS (2026-11-21). The printed team sheet and the upload of a filled one; see
// server/weight-room-sheets.ts and shared/weight-room-sheet.ts.
// ---------------------------------------------------------------------------------------------

/** A coach's saved sheet layout for one team: the toggles, view, page, unit, order and the
 * percentage per lift. One row per coach and team. No branding lives here. */
export const weightRoomSheetLayouts = pgTable(
  "weight_room_sheet_layouts",
  {
    id: serial("id").primaryKey(),
    coachId: integer("coach_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    teamId: integer("team_id")
      .notNull()
      .references(() => teams.id, { onDelete: "cascade" }),
    layout: json("layout").$type<Record<string, unknown>>().notNull(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => ({
    coachTeamUnique: uniqueIndex("weight_room_sheet_layouts_coach_team_unique").on(table.coachId, table.teamId),
  }),
);
export type WeightRoomSheetLayoutRow = typeof weightRoomSheetLayouts.$inferSelect;

/** The day's prescription as it was printed, keyed by the version in the sheet code, so an upload
 * of an old printout can show what changed since. Only lift ids and the prescription; no athlete. */
export const weightRoomSheetPrints = pgTable(
  "weight_room_sheet_prints",
  {
    id: serial("id").primaryKey(),
    coachId: integer("coach_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    teamId: integer("team_id")
      .notNull()
      .references(() => teams.id, { onDelete: "cascade" }),
    date: date("date").notNull(),
    programDayId: integer("program_day_id").notNull(),
    version: text("version").notNull(),
    lifts: json("lifts")
      .$type<{ programExerciseId: number; exerciseId: number; name: string; sets: number; reps: string; weight: string | null; restSeconds: number | null }[]>()
      .notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => ({
    printUnique: uniqueIndex("weight_room_sheet_prints_unique").on(table.teamId, table.date, table.programDayId, table.version),
  }),
);

/** One logged upload of a filled sheet: who logged it, against which version, who was present
 * (from the numbers alone), and the coach's own notes read off the sheet. The sets themselves are
 * written through submitWorkoutLog and live on the athletes' days like any other set. */
export const weightRoomSheetUploads = pgTable(
  "weight_room_sheet_uploads",
  {
    id: serial("id").primaryKey(),
    coachId: integer("coach_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    teamId: integer("team_id").references(() => teams.id, { onDelete: "set null" }),
    date: date("date").notNull(),
    programDayId: integer("program_day_id"),
    version: text("version"),
    loggedAgainst: text("logged_against").notNull().default("current"),
    /** Per athlete id: "present" (a set was written) or "not_marked". Never "absent". */
    attendance: json("attendance").$type<Record<string, "present" | "not_marked">>().notNull(),
    /** The coach notes strip, read off the sheet. A note about the day, never a training number. */
    coachNote: text("coach_note"),
    /** Per athlete id: what was written in the coach's custom columns, by column header. */
    athleteNotes: json("athlete_notes").$type<Record<string, Record<string, string>>>(),
    /** Per athlete id: sets written, sets skipped because already logged, and why any row was not logged. */
    summary: json("summary").$type<Record<string, { written: number; skipped: number; reason: string | null }>>().notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => ({
    teamDateIdx: index("weight_room_sheet_uploads_team_date_idx").on(table.teamId, table.date),
  }),
);
export type WeightRoomSheetUpload = typeof weightRoomSheetUploads.$inferSelect;

// ---------------------------------------------------------------------------
// CALENDAR EVENTS AND CALENDAR SYNC (2026-11-22)
// ---------------------------------------------------------------------------
// An event a person adds to their Forge calendar (a game, a practice, a meeting), and calendars
// pasted in from Google, Apple or Outlook. Never training: no assignment, no completion, no
// attendance reads these. The rules live in shared/calendar-events.ts and server/calendar-events.ts.

/** A Forge event. `teamId` null is the creator's own event; set, it shows on every athlete on that
 * team and on the team's coaches. Times are wall-clock "HH:MM" text, null for an all-day event. */
export const calendarEvents = pgTable(
  "calendar_events",
  {
    id: serial("id").primaryKey(),
    createdBy: integer("created_by")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    teamId: integer("team_id").references(() => teams.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    label: text("label").notNull(),
    customLabel: text("custom_label"),
    color: text("color").notNull(),
    date: date("date").notNull(),
    startTime: text("start_time"),
    endTime: text("end_time"),
    location: text("location"),
    note: text("note"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => ({
    creatorDateIdx: index("calendar_events_creator_date_idx").on(table.createdBy, table.date),
    teamDateIdx: index("calendar_events_team_date_idx").on(table.teamId, table.date),
  }),
);
export type CalendarEventRow = typeof calendarEvents.$inferSelect;

/** A calendar a person pasted in. The address is ENCRYPTED (server/field-encryption.ts) and never
 * returned to the client after it is saved; `urlHost` is what the screen shows. `teamId` set means
 * a coach shared it to that team. */
export const calendarImports = pgTable(
  "calendar_imports",
  {
    id: serial("id").primaryKey(),
    ownerId: integer("owner_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    teamId: integer("team_id").references(() => teams.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    color: text("color").notNull(),
    urlEncrypted: text("url_encrypted").notNull(),
    urlHost: text("url_host").notNull(),
    lastFetchedAt: timestamp("last_fetched_at"),
    lastError: text("last_error"),
    eventCount: integer("event_count").notNull().default(0),
    /** What the last read could not show (a monthly rule, a truncated file), as a sentence. */
    lastNote: text("last_note"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => ({
    ownerIdx: index("calendar_imports_owner_idx").on(table.ownerId),
    teamIdx: index("calendar_imports_team_idx").on(table.teamId),
  }),
);
export type CalendarImportRow = typeof calendarImports.$inferSelect;

/** The events read off an imported calendar, replaced whole on every refresh. A timed event that
 * named a zone or UTC carries `startsAt`; a floating one carries wall-clock times; `date` is the
 * day used to filter by range. */
export const calendarImportEvents = pgTable(
  "calendar_import_events",
  {
    id: serial("id").primaryKey(),
    importId: integer("import_id")
      .notNull()
      .references(() => calendarImports.id, { onDelete: "cascade" }),
    instanceKey: text("instance_key").notNull(),
    title: text("title").notNull(),
    date: date("date").notNull(),
    allDay: boolean("all_day").notNull().default(false),
    startTime: text("start_time"),
    endTime: text("end_time"),
    startsAt: timestamp("starts_at"),
    endsAt: timestamp("ends_at"),
    location: text("location"),
    note: text("note"),
  },
  (table) => ({
    importInstanceUnique: uniqueIndex("calendar_import_events_instance_unique").on(table.importId, table.instanceKey),
    importDateIdx: index("calendar_import_events_import_date_idx").on(table.importId, table.date),
  }),
);
// ---- WARM-UP DONE (2026-11-22) ----
/** The athlete's one "Warm-up done" tick for a logged day. A row means done; no row means not.
 * Its own table keyed on the workout log (cascades with it) rather than a column on workout_logs,
 * so the tick survives the save's delete-and-reinsert of entries and nothing else about the log
 * changes shape. Written only inside submitWorkoutLog, so it obeys the same revision rule. */
export const workoutLogWarmups = pgTable(
  "workout_log_warmups",
  {
    id: serial("id").primaryKey(),
    workoutLogId: integer("workout_log_id")
      .notNull()
      .references(() => workoutLogs.id, { onDelete: "cascade" }),
    doneAt: timestamp("done_at").notNull().defaultNow(),
  },
  (table) => ({
    logUnique: uniqueIndex("workout_log_warmups_log_unique").on(table.workoutLogId),
  }),
);
export type WorkoutLogWarmup = typeof workoutLogWarmups.$inferSelect;
/* ===================================================================================================
 * SEASON SETUP (2026-11-22). What the Season setup step of Assign Program and of "Add to my calendar"
 * records about ONE assignment. Its own table, keyed by the assignment, so the assignment row and
 * every query over it stay exactly as they were; a cascade takes it with the assignment. Rules in
 * shared/season-plan.ts, writes in server/season-setup.ts.
 *
 * Nothing here changes a program's content today. Later builds read `position` and `teamGender`
 * to swap position or team content; this build only stores the coach's choice.
 * =================================================================================================== */
export const assignmentSeasonSetups = pgTable(
  "assignment_season_setups",
  {
    id: serial("id").primaryKey(),
    assignmentId: integer("assignment_id")
      .notNull()
      .references(() => assignments.id, { onDelete: "cascade" }),
    /** The position this assignment was set up for (the profile position by default; the coach may change it). Lower case. */
    position: text("position"),
    /** "girls" | "boys" | "mixed" (TEAM_GENDERS). The coach's choice; never shown back as anybody's gender. */
    teamGender: text("team_gender"),
    /** Where in the season this assignment was placed (PROGRAM_SEASON_PHASES), when it came from a season plan. */
    seasonPhase: text("season_phase"),
    /** The game dates the season plan was proposed from. */
    firstGameDate: date("first_game_date"),
    lastGameDate: date("last_game_date"),
    /** A return-to-training clearance: WHO ticked the clinician sentence and WHEN. Both null = not ticked. */
    clearanceConfirmedById: integer("clearance_confirmed_by_id").references(() => users.id, { onDelete: "set null" }),
    clearanceConfirmedAt: timestamp("clearance_confirmed_at"),
    /** The clinician's restrictions as typed. Shown with every day of the assignment. */
    clearanceRestrictions: text("clearance_restrictions"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => ({
    assignmentUnique: uniqueIndex("assignment_season_setups_assignment_unique").on(table.assignmentId),
  }),
);
export type AssignmentSeasonSetup = typeof assignmentSeasonSetups.$inferSelect;

/* THE WEIGHT ROOM STATION, MANY TABLETS (2026-12-10). Rules in shared/weight-room-station.ts and
 * server/weight-room-practice.ts. A PRACTICE is one team's session on one day with a code like
 * CAL-5786; a DEVICE is a tablet or phone that typed the code (only the hash of its token is
 * stored, like the TV link); RACK PLACES are the coach's groups, kept per team between practices.
 * None of these tables holds a camera number. */
export const weightRoomPractices = pgTable(
  "weight_room_practices",
  {
    id: serial("id").primaryKey(),
    coachId: integer("coach_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    teamId: integer("team_id")
      .notNull()
      .references(() => teams.id, { onDelete: "cascade" }),
    date: date("date").notNull(),
    codePrefix: text("code_prefix").notNull(),
    codeDigits: text("code_digits").notNull(),
    // Which block of the day each rack is on: { "<rack>": <block index> }.
    rackBlocks: json("rack_blocks").$type<Record<string, number>>(),
    // The coach's change to the day for every rack, by exercise id: sets and reps for today only.
    dayChanges: json("day_changes").$type<Record<string, { sets?: number; reps?: string }>>(),
    startedAt: timestamp("started_at").notNull().defaultNow(),
    endedAt: timestamp("ended_at"),
  },
  (table) => ({
    teamDateIdx: index("weight_room_practices_team_date_idx").on(table.teamId, table.date),
    codeIdx: index("weight_room_practices_code_idx").on(table.codeDigits),
  }),
);

export const weightRoomDevices = pgTable(
  "weight_room_devices",
  {
    id: serial("id").primaryKey(),
    practiceId: integer("practice_id")
      .notNull()
      .references(() => weightRoomPractices.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull(),
    // "tablet" (typed the code signed out), "phone" (a signed-in phone used as a rack screen),
    // "coach" (the coach's own device).
    kind: text("kind").notNull().default("tablet"),
    label: text("label"),
    rack: integer("rack"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    lastSeenAt: timestamp("last_seen_at"),
    lastSavedAt: timestamp("last_saved_at"),
    revokedAt: timestamp("revoked_at"),
  },
  (table) => ({
    tokenUnique: uniqueIndex("weight_room_devices_token_unique").on(table.tokenHash),
    practiceIdx: index("weight_room_devices_practice_idx").on(table.practiceId),
  }),
);

export const weightRoomRackPlaces = pgTable(
  "weight_room_rack_places",
  {
    id: serial("id").primaryKey(),
    teamId: integer("team_id")
      .notNull()
      .references(() => teams.id, { onDelete: "cascade" }),
    athleteId: integer("athlete_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    rack: integer("rack").notNull(),
  },
  (table) => ({
    teamAthleteUnique: uniqueIndex("weight_room_rack_places_team_athlete_unique").on(table.teamId, table.athleteId),
  }),
);

/** One athlete's day at the station: out or limited today (also proof they were there), and a
 * different lift for a limited athlete, by the exercise it stands in for. */
export const weightRoomAthleteDays = pgTable(
  "weight_room_athlete_days",
  {
    id: serial("id").primaryKey(),
    teamId: integer("team_id")
      .notNull()
      .references(() => teams.id, { onDelete: "cascade" }),
    athleteId: integer("athlete_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    date: date("date").notNull(),
    status: text("status"),
    swaps: json("swaps").$type<Record<string, number>>(),
    /** The coach's note chips for this athlete today (Depth, Knees in ...). */
    notes: json("notes").$type<string[]>(),
  },
  (table) => ({
    teamAthleteDateUnique: uniqueIndex("weight_room_athlete_days_unique").on(table.teamId, table.athleteId, table.date),
  }),
);

/** What the station knows about a set that the workout log has no column for: reps missed, how it
 * felt, and which device typed it. Keyed by the athlete's day and the exercise, because a day
 * re-save re-creates the set rows. */
export const weightRoomSetMarks = pgTable(
  "weight_room_set_marks",
  {
    id: serial("id").primaryKey(),
    athleteId: integer("athlete_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    date: date("date").notNull(),
    exerciseId: integer("exercise_id").notNull(),
    setNumber: integer("set_number").notNull(),
    missedReps: integer("missed_reps").notNull().default(0),
    felt: text("felt"),
    deviceId: integer("device_id"),
    practiceId: integer("practice_id"),
    /** The coach took back a new best typed on a phone: the set stays, it stops counting as a best. */
    bestUndone: boolean("best_undone").notNull().default(false),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => ({
    setUnique: uniqueIndex("weight_room_set_marks_unique").on(table.athleteId, table.date, table.exerciseId, table.setNumber),
  }),
);

export type WeightRoomGuestSet = { exerciseId: number; setNumber: number; reps: string | null; weight: string | null; unit: "lbs" | "kg"; missedReps?: number; felt?: string | null };

/** Somebody lifting today who is not in Forge yet, by the name typed at the rack. Their sets wait
 * here until the coach links them to an account. */
export const weightRoomGuests = pgTable(
  "weight_room_guests",
  {
    id: serial("id").primaryKey(),
    practiceId: integer("practice_id")
      .notNull()
      .references(() => weightRoomPractices.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    rack: integer("rack"),
    sets: json("sets").$type<WeightRoomGuestSet[]>(),
    linkedAthleteId: integer("linked_athlete_id"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => ({
    practiceIdx: index("weight_room_guests_practice_idx").on(table.practiceId),
  }),
);
