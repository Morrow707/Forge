import "dotenv/config";
import { repairRepeatedBoneReadingsOnce } from "./repair-repeated-bone-readings";
import { db } from "./db";
import { alignStoredSportSpellings } from "./sport-spellings";
import { storage } from "./storage";
import { hashPassword, comparePasswords } from "./auth-utils";
import { DEMO_ACCOUNT_EMAILS, demoAccountPasswordsFromEnv, type DemoAccountEmail } from "./demo-accounts";
import { coreAgreementText } from "./seed-data/signup-agreement";
import { randomBytes } from "crypto";
import {
  users,
  userSessions,
  programs,
  programExercises,
  exercises,
  classes,
  classLessons,
  classStructureSchema,
  skillProgramExercises,
  classLessonQuizQuestions,
  classLessonQuizAnswers,
  injuryHistory,
  legalDocumentTypeEnum,
} from "@shared/schema";
import { eq, isNull, and, asc, sql } from "drizzle-orm";
import { normalizeInjuryRegion } from "@shared/injury-taxonomy";
import { AMERICAN_HITTING_CHAPTERS } from "./seed-data/american-hitting-content";
import { seedForgeClasses } from "./seed-forge-classes";
import { fillSeasonBlockPhasesOnce, POST_PROGRAMS_2027_01_01_MARKER, postSeasonProgramsOnce, rewriteSeasonProgramAgeLinesOnce, seedSeasonPrograms } from "./seed-season-programs";
import { seedAdminCameraPrograms } from "./seed-admin-camera-programs";
import { seedAccountPrograms } from "./seed-account-programs";
import { COACHES_CORNER_TRACKS_2026_10, COACHES_CORNER_TRACKS_2026_10_04, COACHES_CORNER_TRACKS_2026_11, COACHES_CORNER_PATHS_2026_10 } from "./seed-data/coaches-corner";
import { seedResearchReview } from "./seed-research-review";
import { COACHES_CORNER_TRACKS_ORIGINAL } from "./seed-data/coaches-corner/original-seven";
import { resyncRepoTrackLessons } from "./seed-coaches-corner-lessons";
import type { SeedAcademyTrack } from "./seed-data/coaches-corner/types";
// BIOMETRIC_WAIVER_DRAFT is deliberately not imported: the seed never writes it. A fresh
// install gets the real document straight from nextBiometricRelease(null), and an install still
// carrying the draft is recognised by BIOMETRIC_WAIVER_DRAFT_SNAPSHOT_PREFIX, which is its own
// constant in biometric-release.ts. The draft body is kept only as the evidence that prefix is
// right -- see biometric-release.test.ts.
import { PRIVACY_POLICY_DRAFT, EULA_DRAFT, nextEula, nextParentalNotice, nextPrivacyPolicy } from "./seed-data/legal-documents-draft";
import { nextSignupAgreement, UNCONFIGURED_FALLBACK, patchLiveDocuments, HEALTHCARE_NOTICE_MARKER } from "./seed-data/signup-agreement";
import { nextBiometricRelease } from "./seed-data/biometric-release";
import { notifyGuardiansOfTermsChange } from "./terms-change-notice";
import { ASSUMPTION_OF_RISK_RELEASE, nextAssumptionOfRisk } from "./seed-data/assumption-of-risk";
import { REQUIRED_DOCUMENTS, documentAudienceFor } from "@shared/required-documents";
import { AI_TERMS_OF_USE, nextAiTermsOfUse } from "./seed-data/ai-terms-of-use-draft";
import { mergeNamedDuplicateExercises } from "./merge-duplicate-exercises";
import { LIBRARY_REVIEW_EXERCISES, LIBRARY_REVIEW_SKILL_DRILLS } from "./seed-data/library-review-2026-11-22";
import { EXLIB_EXERCISES } from "./seed-data/exlib-2026-11-23";
import { applyExLibVideosOnce, applyVideoMappingsOnce, DEMO_VIDEOS_MARKER } from "./exlib-videos";
import { DEMO_VIDEOS_2026_11_23 } from "./seed-data/demo-videos-2026-11-23";
import {
  correctReviewedSkillInstructions,
  describeLibraryReviewChanges,
  hideReviewedExercises,
  hideReviewedSkillDrills,
  renameDuplicateSkillDrills,
  tagReviewedExercises,
} from "./library-review";
import { seedThrowingWorkloadExercises } from "./seed-throwing-exercises";

const LEGAL_DOC_TYPES = legalDocumentTypeEnum.enumValues;

// We don't have live web access from this environment to verify specific
// YouTube video IDs are real and still online, so hand-picking exact links
// risks seeding dead or wrong embeds. A search link is always valid and
// always relevant; the athlete's video player auto-upgrades to a real
// embedded player the moment a coach edits the exercise with a direct link.
function videoSearchUrl(name: string) {
  return `https://www.youtube.com/results?search_query=${encodeURIComponent(`${name} exercise tutorial`)}`;
}

// Same reasoning as videoSearchUrl above, phrased for skill/drill content
// instead of a strength exercise so the search results actually match.
function skillVideoSearchUrl(name: string) {
  return `https://www.youtube.com/results?search_query=${encodeURIComponent(`${name} baseball softball drill`)}`;
}

// The handful of American Hitting drills that are pure pitch-recognition/
// decision-making with no swing to actually capture on camera -- everything
// else in the curriculum involves a real swing, so it gets "mechanics"
// tracking (see mechanicsModeFor in skill-day-view-dialog.tsx) so there's an
// actual "Record Swing" action on the drill, not just a bare read-only name.
// Without this, skill-day-view-dialog.tsx's own comment applies literally:
// "skill days have no logging/completion flow yet... not an editable or
// loggable workout page" -- trackingLevel is the ONLY thing that puts a
// clickable action on a drill at all.
const AMERICAN_HITTING_NO_TRACKING_DRILLS = new Set([
  "Colored-Ball Recognition Drill",
  "Ball/Strike Recognition Drill",
  "Take/Swing Decision Drill",
]);
function americanHittingTrackingLevel(drillName: string): "none" | "mechanics" {
  return AMERICAN_HITTING_NO_TRACKING_DRILLS.has(drillName) ? "none" : "mechanics";
}

// Derives what an exercise's athlete-facing logging fields should be from
// its existing equipment/name text -- box combines with weight/bodyweight
// rather than replacing it (e.g. "Dumbbell Box Step-Up" needs both).
function deriveMaterials(equipment: string, name: string) {
  const eq = equipment.toLowerCase();
  const nm = name.toLowerCase();
  const usesBodyweight = eq.includes("bodyweight");
  const usesBand = eq.includes("band");
  const usesBox = nm.includes("box") || nm.includes("step-up") || nm.includes("step up");
  const usesWeight = !usesBodyweight && !usesBand;
  return { usesWeight, usesBodyweight, usesBand, usesBox };
}

// The published demo logins (coach123, admin123, etc., documented in this
// file's own console.log lines below and in READMEs) are meant for a local
// dev database only. render.yaml runs this whole script -- including
// account creation -- on every production deploy too, and these accounts
// are real, full-privilege logins the instant they're created (one of them
// is role: "admin"). A literal, published password on a real production
// account is a live login anyone who reads this public repo can use.
// Same account, same downstream behavior either way (a lot of this file's
// later logic keys off coach.id/demoAdmin.id existing, e.g. the exercise-
// library handoff to scott.morrow@live.com below) -- only the password
// actually differs. In production the account gets an unguessable random
// password instead of the published one; nobody (including whoever wrote
// this file) can log into it without going through the same password-reset
// flow a real user would.
function demoPassword(publishedPassword: string): string {
  return process.env.NODE_ENV === "production" ? crypto.randomUUID() : publishedPassword;
}

/** THE SEEDED DEMO ACCOUNTS ARE GONE, AND THIS IS WHAT REMOVES THEM FROM AN ENVIRONMENT THAT
 * STILL HAS THEM.
 *
 * Scott, 2026-10-11: "scrub every data point that has ever existed for the beta accounts,
 * especially Jordan athlete, he was 18 where I'm 36." The three review accounts (coach@,
 * athlete@, freeagent@forge.app) and the five @example.com roster athletes carried fake testing
 * numbers -- an 18-year-old's squat beside a real 36-year-old's, a roster of five invented
 * teammates -- and every cohort, norm and leaderboard on the platform would have counted them.
 * The seed no longer creates any of them; this deletes the ones an environment already holds,
 * through the same cascade and file cleanup an account's own deletion takes (deleteUserRecord),
 * so nothing of theirs outlives the row. Runs on every boot and finds nothing after the first.
 *
 * ORDER MATTERS: this runs at the END of the seed, after the exercise-library and flagship-program
 * handoffs above have moved everything Forge-official off the demo coach. exercises.coachId and
 * programs.coachId cascade from users, so deleting the coach first would take the library with it
 * on any environment where the handoff had not yet run. */
const RETIRED_DEMO_ACCOUNT_EMAILS = [
  // The three @forge.app review accounts were on this list from 2026-10-11 to 2026-10-28. They
  // are governed by DEMO_ACCOUNT_PASSWORDS now (ensureDemoAccounts below): created while it is
  // set, retired through the same deleteUserRecord cascade the moment it is not.
  "maya.chen@example.com",
  "tyler.brooks@example.com",
  "ava.thompson@example.com",
  "marcus.webb@example.com",
  "sofia.ramirez@example.com",
] as const;

/** THE SEEDED "Test Program" IS RETIRED WITH THE DEMO ACCOUNTS (2026-10-11). It was a
 * deliberately exhaustive device-testing program the seed created under the Forge identity, and
 * because it was Forge-official every Free Agent on the platform could see and start it. Scott:
 * "the exercises and programs the coach created, all of that stuff" are beta data. Matched on the
 * seeded name AND the seeded description so a real program somebody happened to call "Test
 * Program" is never touched; assignments and logs cascade with it. Runs on every boot, no-op after
 * the first. The flagship "Forge Workout Program" stays. */
async function retireSeededTestProgram(): Promise<void> {
  const rows = await db.query.programs.findMany({ where: eq(programs.name, "Test Program") });
  for (const row of rows) {
    if (!(row.description ?? "").startsWith("A deliberately exhaustive program")) continue;
    await db.delete(programs).where(eq(programs.id, row.id));
    console.log(`Removed the seeded "Test Program" (id ${row.id}) and every assignment of it.`);
  }
}

/** One line per account in the deploy log, so what the platform holds can be read off Render
 * without a database console: id, role, whether an athlete has a coach, and the signup date.
 * NO email, NO name -- Render's log is not a place for either. Added 2026-10-11 to answer "have
 * you deleted all of the beta accounts?" for a database only the deploy can see. */
async function logAccountInventory(): Promise<void> {
  const all = await db.query.users.findMany({ columns: { id: true, role: true, createdAt: true } });
  const links = await db.query.coachAthletes.findMany({ columns: { athleteId: true } });
  const coached = new Set(links.map((l) => l.athleteId));
  const byRole: Record<string, number> = {};
  for (const u of all) byRole[u.role] = (byRole[u.role] ?? 0) + 1;
  console.log(`Account inventory: ${all.length} accounts (${Object.entries(byRole).map(([r, n]) => `${r} ${n}`).join(", ")}).`);
  for (const u of all.sort((x, y) => x.id - y.id)) {
    const when = u.createdAt ? new Date(u.createdAt).toISOString().slice(0, 10) : "?";
    const extra = u.role === "athlete" ? (coached.has(u.id) ? " coached" : " free-agent") : "";
    console.log(`  account ${u.id}: ${u.role}${extra}, since ${when}`);
  }
}

/** THE SEEDED ADMIN KEEPS ITS ROW AND LOSES ITS LOGIN (2026-10-11). Scott: "I think you created
 * an admin account too? Delete just the login credentials." The row stays because it is the
 * library owner on any environment where Scott's own account does not exist (exercises.coachId
 * and programs.coachId cascade from users, so deleting it would take the Forge library with it);
 * what goes is the password. The hash is replaced with one no password can produce -- a valid
 * hash.salt shape, so comparePasswords runs its ordinary comparison and answers false rather than
 * throwing -- and every web session the account holds is dropped. A password reset from the
 * account's inbox is the one way back in, which is the same door every account has.
 *
 * ONLY an account nobody has ever signed in to. lastActivityAt is written by every completed
 * login (completeLogin -> touchUserActivity), so null means the seed made it and nobody used it.
 * That is also what keeps this from firing twice: a reset-and-sign-in sets the timestamp and the
 * seed leaves the account alone from then on. An admin somebody HAS used is their credential,
 * not the seed's, and is reported in the log rather than touched. */
const LOCKED_PASSWORD_HASH_PREFIX = "0".repeat(128);
async function lockSeededAdminLogin(admin: { id: number; passwordHash: string; lastActivityAt: Date | null }): Promise<void> {
  if (admin.passwordHash.startsWith(LOCKED_PASSWORD_HASH_PREFIX)) return;
  if (admin.lastActivityAt) {
    console.log(`Seeded admin (user ${admin.id}) has been signed in to and keeps its own credentials.`);
    return;
  }
  const salt = randomBytes(16).toString("hex");
  await db.update(users).set({ passwordHash: `${LOCKED_PASSWORD_HASH_PREFIX}.${salt}` }).where(eq(users.id, admin.id));
  await db.execute(sql`DELETE FROM "session" WHERE (sess->'passport'->>'user')::int = ${admin.id}`);
  await db.delete(userSessions).where(eq(userSessions.userId, admin.id));
  console.log(`Locked the seeded admin's login (user ${admin.id}): no password matches it and its sessions are gone.`);
}

/** THE SEEDED ADMIN IS REMOVED ONCE SCOTT'S ACCOUNT CAN OWN WHAT IT OWNED (2026-10-11). Scott:
 * "I thought I asked you to remove the admin@forge.app?" The row had been kept with a locked
 * login because it was the library owner on a fresh environment; on an environment that has
 * Scott, it is not needed, and this hands over then deletes.
 *
 * Returns true when the row is KEPT (so the caller still locks its login). The rules, each the
 * difference between a tidy-up and a data loss:
 * - Every column that points at users.id is read off information_schema at run time, never from
 *   a list in this file, so a table added later is classified or refused, never silently
 *   cascaded.
 * - CONTENT the admin owns (exercises, programs, classes, uploads, knowledge, reference clips...)
 *   is REASSIGNED to Scott by plain UPDATE, so nothing Forge-official is lost.
 * - The account's OWN rows (sessions, tokens, devices, notifications, its own audit trail...) are
 *   allowed to cascade with it.
 * - A CASCADE column on neither list that still holds a row for this account REFUSES the
 *   deletion and names the table in the log. SET NULL columns are left to null out. */
const SEEDED_ADMIN_CONTENT_TO_REASSIGN = new Set([
  "exercises.coach_id", "programs.coach_id", "skill_exercises.coach_id", "skill_programs.coach_id",
  "classes.coach_id", "knowledge_sources.uploaded_by_user_id", "movement_profiles.created_by",
  "ai_knowledge_entries.taught_by", "ai_knowledge_changelog.changed_by", "ai_knowledge_messages.author_id",
  "movement_knowledge_messages.author_id", "nutrition_knowledge_messages.author_id", "forge_ai_messages.author_id",
  "uploaded_files.uploaded_by", "reference_clips.coach_id", "exercise_submissions.submitted_by",
  "exercise_reports.reported_by", "movement_screen_batteries.coach_id", "coach_cues.coach_id",
  "team_posts.author_id", "team_posts.coach_id", "program_chat_messages.author_id",
  "skill_program_chat_messages.author_id", "admin_saved_views.created_by_admin_id",
]);
const SEEDED_ADMIN_OWN_ROWS_MAY_CASCADE = new Set([
  "user_sessions.user_id", "trusted_devices.user_id", "device_approvals.user_id",
  "password_reset_tokens.user_id", "email_verification_tokens.user_id", "notifications.user_id",
  "push_subscriptions.user_id", "apns_device_tokens.user_id", "subscriptions.user_id",
  "billing_audit_log.user_id", "consent_records.user_id", "aggregate_data_access_log.admin_id",
  "research_exports.admin_id", "record_access_audit_logs.user_id", "external_waiver_view_grants.admin_user_id",
  "problem_reports.user_id", "favorite_exercises.coach_id", "favorite_skill_exercises.coach_id",
  "exercise_usage_log.coach_id", "skill_exercise_usage_log.coach_id", "academy_lesson_completions.coach_id",
  "academy_lesson_flags.coach_id", "academy_lesson_notes.coach_id", "academy_quiz_attempts.coach_id",
  "coaches_corner_questions.coach_id", "redeem_code_redemptions.coach_id", "class_coach_settings.coach_id",
  "coach_digests.coach_id", "athlete_digests.athlete_id",
  "video_review_exports.exported_by",
]);
async function retireSeededAdmin(admin: { id: number }, scott: { id: number } | undefined | null): Promise<boolean> {
  if (!scott || scott.id === admin.id) return true;
  const fks = await db.execute(sql`
    SELECT tc.table_name AS t, kcu.column_name AS c, rc.delete_rule AS rule
    FROM information_schema.table_constraints tc
    JOIN information_schema.key_column_usage kcu ON kcu.constraint_name = tc.constraint_name
    JOIN information_schema.constraint_column_usage ccu ON ccu.constraint_name = tc.constraint_name
    JOIN information_schema.referential_constraints rc ON rc.constraint_name = tc.constraint_name
    WHERE tc.constraint_type = 'FOREIGN KEY' AND ccu.table_name = 'users' AND ccu.column_name = 'id'`);
  const rows = (fks as unknown as { rows: Array<{ t: string; c: string; rule: string }> }).rows ?? (fks as unknown as Array<{ t: string; c: string; rule: string }>);
  const refused: string[] = [];
  const moved: string[] = [];
  for (const { t, c, rule } of rows) {
    const key = `${t}.${c}`;
    const countRes = await db.execute(sql`SELECT count(*)::int AS n FROM ${sql.identifier(t)} WHERE ${sql.identifier(c)} = ${admin.id}`);
    const n = ((countRes as unknown as { rows: Array<{ n: number }> }).rows ?? (countRes as unknown as Array<{ n: number }>))[0]?.n ?? 0;
    if (n === 0) continue;
    if (SEEDED_ADMIN_CONTENT_TO_REASSIGN.has(key)) {
      await db.execute(sql`UPDATE ${sql.identifier(t)} SET ${sql.identifier(c)} = ${scott.id} WHERE ${sql.identifier(c)} = ${admin.id}`);
      moved.push(`${key} x${n}`);
    } else if (rule === "SET NULL" || SEEDED_ADMIN_OWN_ROWS_MAY_CASCADE.has(key)) {
      continue;
    } else {
      refused.push(`${key} x${n}`);
    }
  }
  if (refused.length > 0) {
    console.log(`Seeded admin (user ${admin.id}) KEPT: it still owns rows this seed will not cascade -- ${refused.join(", ")}. Classify them in retireSeededAdmin.`);
    return true;
  }
  if (moved.length > 0) console.log(`Seeded admin (user ${admin.id}): handed to user ${scott.id}: ${moved.join(", ")}.`);
  await storage.deleteUserRecord(admin.id);
  console.log(`Removed the seeded admin (user ${admin.id}); Scott's account owns the library.`);
  return false;
}

async function removeSeededDemoAccounts(demoAccountsWanted: boolean): Promise<void> {
  const retire: readonly string[] = demoAccountsWanted
    ? RETIRED_DEMO_ACCOUNT_EMAILS
    : [...RETIRED_DEMO_ACCOUNT_EMAILS, ...DEMO_ACCOUNT_EMAILS];
  for (const email of retire) {
    const user = await storage.getUserByEmail(email);
    if (!user) continue;
    await storage.deleteUserRecord(user.id);
    console.log(`Removed seeded demo account ${email} (user ${user.id}) and everything that hung off it.`);
  }
}

/** THE THREE DEMO ACCOUNTS EXIST WHILE `DEMO_ACCOUNT_PASSWORDS` IS SET (2026-10-28), AND HOLD
 * NOTHING BUT THEMSELVES.
 *
 * Scott: "reinstate those 3 accounts, but wipe all data associated with them, such as logged
 * sets, ai conversations, things that might skew data points on our back end ... i need these 3
 * accounts for social media screenshots." See server/demo-accounts.ts for the switch, the format
 * and what the accounts are kept out of. What this creates, and all it creates: a head coach
 * ("Coach Riley"), an adult athlete on that coach's roster ("Jordan Athlete") and an adult Free
 * Agent ("Morgan Freeagent"). No program, no assignment, no logged set, no testing number, no
 * consent beyond the Terms snapshot -- the invented week that used to be seeded for Jordan is
 * gone for good, because a seeded set is exactly the data point this file was told to stop
 * inventing. Whatever a screenshot needs is typed on the account by whoever takes it.
 *
 * Beta-flagged, so the demo coach's roster and the demo athletes' camera, skills and AI resolve
 * unlocked without a Stripe or App Store purchase behind them (the same comp the admin billing
 * panel's "Beta account" tick gives one account deliberately). Kept on the current Terms of Use
 * so the re-acceptance dialog does not stand in front of every screenshot; that snapshot is a
 * demo convenience and is never written for a real account by this seed.
 *
 * The password is re-applied on every boot when the stored hash no longer matches, exactly as
 * SEEDED_ADMIN_PASSWORD is for admin@forge.app, so rotating one is one variable change. */
async function ensureDemoAccounts(
  passwords: Record<DemoAccountEmail, string>,
): Promise<{ coach: { id: number }; athlete: { id: number }; freeAgent: { id: number } }> {
  const liveTerms = await storage.getLegalAgreement();
  const specs: Record<DemoAccountEmail, Parameters<typeof storage.createUser>[0]> = {
    "coach@forge.app": {
      email: "coach@forge.app",
      passwordHash: "",
      name: "Coach Riley",
      role: "coach",
      plannedAthleteCount: 10,
      isBetaAccount: true,
    },
    "athlete@forge.app": {
      email: "athlete@forge.app",
      passwordHash: "",
      name: "Jordan Athlete",
      role: "athlete",
      // Adult: without a date of birth the athlete gate holds every request (runtime audit
      // 2026-09-19), and a minor would need a guardian claim nobody can make.
      dateOfBirth: "2001-03-15",
      sport: "Basketball",
      isBetaAccount: true,
    },
    "freeagent@forge.app": {
      email: "freeagent@forge.app",
      passwordHash: "",
      name: "Morgan Freeagent",
      role: "athlete",
      dateOfBirth: "1999-08-22",
      sport: "Basketball",
      isBetaAccount: true,
    },
  };
  const rows = {} as Record<DemoAccountEmail, { id: number }>;
  for (const email of DEMO_ACCOUNT_EMAILS) {
    const password = passwords[email];
    let user = await storage.getUserByEmail(email);
    if (!user) {
      user = await storage.createUser({ ...specs[email], passwordHash: await hashPassword(password), agreedToTermsText: liveTerms, agreedToTermsAt: new Date() });
      console.log(`Demo account ${email} created (user ${user.id}) with the password DEMO_ACCOUNT_PASSWORDS holds.`);
    } else if (!(await comparePasswords(password, user.passwordHash))) {
      await db.update(users).set({ passwordHash: await hashPassword(password) }).where(eq(users.id, user.id));
      console.log(`Demo account ${email} (user ${user.id}): password set from DEMO_ACCOUNT_PASSWORDS.`);
    }
    if (coreAgreementText(user.agreedToTermsText ?? "") !== coreAgreementText(liveTerms)) {
      await db.update(users).set({ agreedToTermsText: liveTerms, agreedToTermsAt: new Date() }).where(eq(users.id, user.id));
      console.log(`Demo account ${email} kept on the current Terms of Use.`);
    }
    rows[email] = { id: user.id };
  }
  // The athlete is on the demo coach's roster; linkAthleteToCoach is idempotent.
  await storage.linkAthleteToCoach(rows["coach@forge.app"].id, rows["athlete@forge.app"].id);

  // THE THREE DEMO ACCOUNTS COME WITH THEIR REQUIRED PAPERWORK ALREADY ON FILE (restored
  // 2026-10-29; it was removed with the accounts on 2026-10-11). Scott: "fill in the free agent
  // and athletes documents for me ... just sign them so the warnings go away."
  //
  // Required documents gate training, skills and the camera (missingRequiredDocuments) and draw
  // the "Your documents aren't done yet" banner, and these accounts have no physician to ask
  // and no school to sign for them -- so without this every screenshot carries a red warning
  // about paperwork that cannot exist. Each account gets ITS OWN checklist (the rostered
  // athlete's waiver and clearance, the Free Agent's clearance, the coach's three credentials):
  // documentAudienceFor decides, the same way the documents page does.
  //
  // Accepted rather than pending, because a pending row would sit in the admin review queue
  // forever waiting for somebody to read a file that does not exist. No file is written, and
  // fileUrl, issuingOrganization, reviewSource and reviewNote all say in words that this is
  // demo data: inventing a PDF that claims to be a physician's clearance is the one thing this
  // must never do, and client/src/lib/document-gate-blocks-use.test.ts holds this to the three
  // demo addresses and nobody else. Idempotent: a kind already accepted is left alone.
  for (const email of DEMO_ACCOUNT_EMAILS) {
    const spec = specs[email];
    const onFile = new Set(
      (await storage.externalWaiverSummary(rows[email].id))
        .filter((line) => line.status === "accepted")
        .map((line) => line.kind),
    );
    const audience = documentAudienceFor({ role: spec.role ?? "athlete", hasCoach: email === "athlete@forge.app" });
    for (const doc of REQUIRED_DOCUMENTS[audience]) {
      if (!doc.required || onFile.has(doc.kind)) continue;
      await storage.createExternalWaiver({
        athleteId: rows[email].id,
        uploadedByUserId: rows[email].id,
        kind: doc.kind,
        fileUrl: "seed://demo-account-placeholder",
        issuingOrganization: "Forge demo data -- not a real document",
        reviewStatus: "accepted",
        reviewSource: "seed_demo_account",
        reviewNote: "Seeded so the demo accounts are not blocked by the document gate.",
      });
      console.log(`Demo account ${email}: placeholder ${doc.kind} filed as accepted.`);
    }
  }
  return { coach: rows["coach@forge.app"], athlete: rows["athlete@forge.app"], freeAgent: rows["freeagent@forge.app"] };
}

async function main() {
  console.log("Seeding Forge demo data...");

  // The three demo accounts exist while DEMO_ACCOUNT_PASSWORDS is set (ensureDemoAccounts) and
  // are retired at the end of this run when it is not (removeSeededDemoAccounts). Nothing else in
  // this file reads them: no handoff, no backfill, no seeded week. The five @example.com roster
  // athletes stay retired for good.
  const demoAccountPasswords = demoAccountPasswordsFromEnv();
  if (demoAccountPasswords) await ensureDemoAccounts(demoAccountPasswords);

  // The Forge identity that owns every Forge-official exercise and program: Scott's real account
  // once it exists, else a seeded admin. Library content is created under it DIRECTLY now -- it
  // used to be created under the demo coach and handed over on the next boot, and with the demo
  // coach gone a fresh environment has nobody else to own it.
  const scott = await storage.getUserByEmail("scott.morrow@live.com");
  if (scott && scott.role !== "admin") {
    await storage.setUserRole(scott.id, "admin");
  }

  // THE SEEDED ADMIN EXISTS ONLY WHERE SCOTT'S ACCOUNT DOES NOT (2026-10-11). It is the library
  // owner of last resort on a fresh environment; on an environment that has Scott it is never
  // created, and one that still holds it is retired at the end of this run (retireSeededAdmin).
  // Scott: "I thought I asked you to remove the admin@forge.app?"
  //
  // EXCEPT WHILE `SEEDED_ADMIN_PASSWORD` IS SET ON THE ENVIRONMENT (2026-10-11, the same night).
  // Scott, needing a working admin login for the launch audit: "reactivate the admin@forge.app
  // with password <his choice>". The variable is the switch and its value is the password HE
  // issued, set in Render by hand: while it is set the account exists on every environment,
  // signs in with that password (re-applied on each deploy, so rotating it is one variable
  // change) and is neither locked nor retired below; the moment it is deleted and the service
  // redeploys, the rule above takes over again and retireSeededAdmin hands its content to Scott
  // and removes the row. Its address delivers nowhere, so the operator also lists it in
  // DEVICE_VERIFICATION_EXEMPT_EMAILS for the same window. Never a password in this file.
  const seededAdminPassword = process.env.SEEDED_ADMIN_PASSWORD?.trim() || null;
  let demoAdmin = await storage.getUserByEmail("admin@forge.app");
  if (!demoAdmin && (!scott || seededAdminPassword)) {
    demoAdmin = await storage.createUser({
      email: "admin@forge.app",
      passwordHash: await hashPassword(seededAdminPassword ?? demoPassword("admin123")),
      name: "Forge Admin",
      role: "admin",
    });
    console.log(`Seeded admin created (user ${demoAdmin.id})${seededAdminPassword ? " with the password SEEDED_ADMIN_PASSWORD holds" : ""}.`);
  } else if (demoAdmin && seededAdminPassword && !(await comparePasswords(seededAdminPassword, demoAdmin.passwordHash))) {
    await db.update(users).set({ passwordHash: await hashPassword(seededAdminPassword) }).where(eq(users.id, demoAdmin.id));
    console.log(`Seeded admin (user ${demoAdmin.id}): password set from SEEDED_ADMIN_PASSWORD.`);
  }
  if (demoAdmin && demoAdmin.role !== "admin") await storage.setUserRole(demoAdmin.id, "admin");
  const forgeOwner = scott ?? demoAdmin;
  if (!forgeOwner) throw new Error("seed: no Forge identity to own the library");
  const libraryOwner = forgeOwner;

  // Looked up system-wide (not scoped to this coach) since an exercise's
  // owner can change after seeding -- e.g. once transferred to the admin as
  // an official Forge exercise below, it would otherwise look "new" again
  // to a coach-scoped check and get recreated as a duplicate on every deploy.
  const allExercises = await storage.getAllExercises();
  const existingExerciseNames = new Set(allExercises.map((e) => e.name));
  const exerciseMap: Record<string, number> = {};
  for (const ex of allExercises) exerciseMap[ex.name] = ex.id;

  {
    const seedExercises = [
      {
        name: "Back Squat",
        category: "strength" as const,
        muscleGroup: "Quads",
        secondaryMuscles: ["Glutes", "Hamstrings", "Adductors", "Core", "Lower Back"],
        equipment: "Barbell",
        movementType: "Squat",
        laterality: "bilateral" as const,
        sports: ["Powerlifting"],
        instructions: "Bar on back, hips and knees drive together, chest up.",
      },
      {
        name: "Box Squat",
        category: "strength" as const,
        muscleGroup: "Quads",
        secondaryMuscles: ["Glutes", "Hamstrings", "Lower Back"],
        equipment: "Barbell",
        movementType: "Squat",
        laterality: "bilateral" as const,
        sports: ["Powerlifting"],
        instructions: "Sit back to a box at or just below parallel, pause with tension held, then drive up without relaxing at the bottom. A Westside Barbell staple for building out-of-the-hole strength -- the exact spot most missed squats fail -- and for teaching a lifter to sit back into the hips instead of just bending the knees.",
      },
      {
        name: "Bench Press",
        category: "strength" as const,
        muscleGroup: "Chest",
        secondaryMuscles: ["Shoulders", "Triceps", "Core"],
        equipment: "Barbell",
        movementType: "Push",
        laterality: "bilateral" as const,
        sports: ["Powerlifting"],
        instructions: "Retract shoulder blades, lower bar to chest, press up.",
      },
      {
        name: "Deadlift",
        category: "strength" as const,
        muscleGroup: "Hamstrings",
        secondaryMuscles: ["Glutes", "Lower Back", "Traps", "Forearms", "Quads", "Core"],
        equipment: "Barbell",
        movementType: "Hinge",
        laterality: "bilateral" as const,
        sports: ["Powerlifting", "Rowing"],
        instructions: "Neutral spine, drive through the floor, hips and shoulders rise together.",
      },
      {
        name: "Pull-Up",
        category: "accessory" as const,
        muscleGroup: "Lats",
        secondaryMuscles: ["Biceps", "Back", "Forearms", "Core"],
        equipment: "Bodyweight",
        movementType: "Pull",
        laterality: "bilateral" as const,
        instructions: "Full hang to chin over bar, control the descent.",
      },
      {
        name: "Assisted Pull-Up",
        category: "accessory" as const,
        muscleGroup: "Lats",
        secondaryMuscles: ["Biceps", "Back", "Forearms", "Core"],
        equipment: "Machine",
        movementType: "Pull",
        laterality: "bilateral" as const,
        instructions: "Knees or feet on the assist platform, full hang to chin over bar, control the descent -- same movement as a Pull-Up with less bodyweight to overcome.",
      },
      {
        name: "Kettlebell Swing",
        category: "conditioning" as const,
        muscleGroup: "Glutes",
        secondaryMuscles: ["Hamstrings", "Lower Back", "Core", "Shoulders"],
        equipment: "Kettlebell",
        movementType: "Hinge",
        laterality: "bilateral" as const,
        instructions: "Hip hinge, snap hips to drive the bell to chest height.",
      },
      {
        name: "Box Jump",
        category: "plyometric" as const,
        muscleGroup: "Quads",
        secondaryMuscles: ["Glutes", "Hamstrings", "Calves"],
        equipment: "Bodyweight",
        movementType: "Squat",
        laterality: "bilateral" as const,
        sports: ["Volleyball", "Basketball", "Track & Field", "Wrestling", "MMA", "Rugby"],
        instructions: "Explosive triple extension, soft landing.",
      },
      {
        name: "Dumbbell Box Step-Up",
        category: "strength" as const,
        muscleGroup: "Quads",
        secondaryMuscles: ["Glutes", "Hamstrings", "Calves", "Core"],
        equipment: "Dumbbell",
        movementType: "Squat",
        laterality: "unilateral" as const,
        instructions: "Full foot on the box, drive through the heel to stand, control the step down.",
      },
      {
        name: "Clean & Jerk",
        category: "olympic" as const,
        muscleGroup: "Full Body",
        secondaryMuscles: ["Quads", "Glutes", "Traps", "Shoulders", "Back", "Core"],
        equipment: "Barbell",
        movementType: "Pull",
        laterality: "bilateral" as const,
        sports: ["Olympic Weightlifting"],
        instructions: "Pull, receive in front rack, dip and drive overhead.",
      },
      {
        name: "Foam Roll Quads",
        category: "mobility" as const,
        muscleGroup: "Quads",
        equipment: "Foam Roller",
        movementType: "Mobility",
        laterality: "bilateral" as const,
        instructions: "Slow rolls, pause on tender spots for 20-30s.",
      },
      {
        name: "Ankle Dorsiflexion Mobilization",
        category: "mobility" as const,
        muscleGroup: "Ankle",
        secondaryMuscles: ["Calves"],
        equipment: "Bodyweight",
        movementType: "Mobility",
        laterality: "unilateral" as const,
        isCorrective: true,
        sports: ["Olympic Weightlifting"],
        instructions: "Knee-to-wall drive, keep heel down, 10 slow reps each side.",
      },
      {
        name: "Band Pull-Apart",
        category: "accessory" as const,
        muscleGroup: "Shoulders",
        secondaryMuscles: ["Back", "Traps"],
        equipment: "Band",
        movementType: "Activation",
        laterality: "bilateral" as const,
        isCorrective: true,
        instructions: "Arms straight, squeeze shoulder blades together for 2s each rep.",
      },
      {
        name: "Band External Rotation",
        category: "mobility" as const,
        muscleGroup: "Shoulders",
        secondaryMuscles: ["Back"],
        equipment: "Band",
        movementType: "Activation",
        laterality: "unilateral" as const,
        isCorrective: true,
        sports: ["Baseball", "Softball", "Volleyball", "Swimming", "Tennis", "Water Polo", "Badminton"],
        instructions: "Elbow pinned to side at 90°, rotate forearm out slowly, control the return.",
      },
      {
        name: "90/90 Hip Switch",
        category: "mobility" as const,
        muscleGroup: "Hip Flexors",
        secondaryMuscles: ["Glutes", "Adductors"],
        equipment: "Bodyweight",
        movementType: "Mobility",
        laterality: "unilateral" as const,
        isCorrective: true,
        instructions: "Seated, both legs at 90°, rotate knees side to side keeping chest tall.",
      },
      {
        name: "World's Greatest Stretch",
        category: "mobility" as const,
        muscleGroup: "Hip Flexors",
        secondaryMuscles: ["Hamstrings", "Adductors", "Core", "Shoulders"],
        equipment: "Bodyweight",
        movementType: "Mobility",
        laterality: "unilateral" as const,
        isCorrective: true,
        sports: ["Olympic Weightlifting", "Diving"],
        instructions: "Lunge forward, drop back hand to floor, rotate front elbow to the sky, hold 2s.",
      },
      // Expanded library: at least two exercises for every muscle group,
      // movement type, and category so filters always have real results.
      {
        name: "Goblet Squat",
        category: "strength" as const,
        muscleGroup: "Quads",
        secondaryMuscles: ["Glutes", "Adductors", "Core"],
        equipment: "Dumbbell",
        movementType: "Squat",
        laterality: "bilateral" as const,
        sports: ["Cycling"],
        instructions: "Hold dumbbell at chest, squat between the knees, elbows brush inner thighs at the bottom.",
      },
      {
        name: "Wall Sit",
        category: "accessory" as const,
        muscleGroup: "Quads",
        secondaryMuscles: ["Glutes", "Core"],
        equipment: "Bodyweight",
        movementType: "Isometric",
        laterality: "bilateral" as const,
        sports: ["Skiing", "Snowboarding", "Cycling"],
        instructions: "Back flat against a wall, thighs parallel to the floor, hold. Builds the isometric quad endurance skiing's tuck/turn position and cycling's sustained pedal-stroke both demand.",
      },
      {
        name: "Bulgarian Split Squat",
        category: "accessory" as const,
        muscleGroup: "Quads",
        secondaryMuscles: ["Glutes", "Hamstrings", "Adductors", "Core"],
        equipment: "Dumbbell",
        movementType: "Lunge",
        laterality: "unilateral" as const,
        sports: ["Skiing", "Snowboarding", "Cycling", "Fencing"],
        instructions: "Rear foot elevated, drop straight down through the front leg, torso tall.",
      },
      {
        name: "Nordic Hamstring Curl",
        category: "accessory" as const,
        muscleGroup: "Hamstrings",
        secondaryMuscles: ["Glutes", "Calves", "Lower Back"],
        equipment: "Bodyweight",
        movementType: "Isometric",
        laterality: "bilateral" as const,
        isCorrective: true,
        sports: ["Soccer", "Ice Hockey", "Field Hockey", "Football", "Track & Field", "Basketball"],
        instructions: "Anchor ankles, lower torso as slowly as possible, catch yourself at the bottom.",
      },
      {
        name: "Hip Thrust",
        category: "strength" as const,
        muscleGroup: "Glutes",
        secondaryMuscles: ["Hamstrings", "Quads", "Core"],
        equipment: "Barbell",
        movementType: "Hinge",
        laterality: "bilateral" as const,
        instructions: "Shoulders on bench, drive hips up until torso is flat, squeeze glutes at the top.",
      },
      {
        name: "Broad Jump",
        category: "plyometric" as const,
        muscleGroup: "Glutes",
        secondaryMuscles: ["Quads", "Hamstrings", "Calves"],
        equipment: "Bodyweight",
        movementType: "Hinge",
        laterality: "bilateral" as const,
        sports: ["Track & Field", "Football", "Volleyball", "Basketball", "Wrestling", "MMA", "Rugby"],
        instructions: "Load hips back, swing arms, jump for maximum distance, stick the landing.",
      },
      {
        name: "Standing Calf Raise",
        category: "accessory" as const,
        muscleGroup: "Calves",
        secondaryMuscles: ["Ankle"],
        equipment: "Machine",
        movementType: "Press",
        laterality: "bilateral" as const,
        sports: ["Cycling"],
        instructions: "Full stretch at the bottom, rise onto toes, pause at the top.",
      },
      {
        name: "Seated Calf Raise",
        category: "accessory" as const,
        muscleGroup: "Calves",
        secondaryMuscles: ["Ankle"],
        equipment: "Machine",
        movementType: "Press",
        laterality: "bilateral" as const,
        instructions: "Knees bent under the pad, drive through the balls of the feet, slow negative.",
      },
      {
        name: "Couch Stretch",
        category: "mobility" as const,
        muscleGroup: "Hip Flexors",
        secondaryMuscles: ["Quads"],
        equipment: "Bodyweight",
        movementType: "Mobility",
        laterality: "unilateral" as const,
        isCorrective: true,
        sports: ["Olympic Weightlifting"],
        instructions: "Rear foot up on a wall or bench, drive hips forward, keep torso upright.",
      },
      {
        name: "Copenhagen Plank",
        category: "accessory" as const,
        muscleGroup: "Adductors",
        secondaryMuscles: ["Core", "Obliques"],
        equipment: "Bench",
        movementType: "Isometric",
        laterality: "unilateral" as const,
        isCorrective: true,
        sports: ["Soccer", "Ice Hockey", "Field Hockey", "Basketball"],
        instructions: "Top foot on the bench, hold a straight line from shoulder to ankle.",
      },
      {
        name: "Cossack Squat",
        category: "accessory" as const,
        muscleGroup: "Adductors",
        secondaryMuscles: ["Quads", "Glutes", "Hamstrings"],
        equipment: "Bodyweight",
        movementType: "Lunge",
        laterality: "unilateral" as const,
        sports: ["Soccer", "Ice Hockey", "Basketball", "Wrestling", "MMA", "Martial Arts", "Skiing", "Snowboarding"],
        instructions: "Wide stance, sit into one hip keeping the other leg straight, chest tall.",
      },
      {
        name: "Incline Dumbbell Press",
        category: "strength" as const,
        muscleGroup: "Chest",
        secondaryMuscles: ["Shoulders", "Triceps"],
        equipment: "Dumbbell",
        movementType: "Press",
        laterality: "bilateral" as const,
        instructions: "Bench at 30-45°, press dumbbells up and slightly in, control the descent.",
      },
      {
        name: "Dumbbell Bench Press",
        category: "strength" as const,
        muscleGroup: "Chest",
        secondaryMuscles: ["Shoulders", "Triceps", "Core"],
        equipment: "Dumbbell",
        movementType: "Push",
        laterality: "bilateral" as const,
        instructions: "Lie flat, press dumbbells up and slightly in until they nearly touch overhead, control the descent to a full chest stretch.",
      },
      {
        name: "Bent-Over Row",
        category: "strength" as const,
        muscleGroup: "Back",
        secondaryMuscles: ["Lats", "Biceps", "Traps", "Lower Back"],
        equipment: "Barbell",
        movementType: "Pull",
        laterality: "bilateral" as const,
        sports: ["Rowing"],
        instructions: "Hinge to near-parallel, row bar to lower ribs, squeeze shoulder blades.",
      },
      {
        name: "Chest-Supported Row",
        category: "accessory" as const,
        muscleGroup: "Back",
        secondaryMuscles: ["Lats", "Biceps", "Traps"],
        equipment: "Dumbbell",
        movementType: "Pull",
        laterality: "bilateral" as const,
        instructions: "Chest braced on an incline bench, row without using momentum.",
      },
      {
        name: "Lat Pulldown",
        category: "accessory" as const,
        muscleGroup: "Lats",
        secondaryMuscles: ["Back", "Biceps", "Forearms"],
        equipment: "Cable",
        movementType: "Pull",
        laterality: "bilateral" as const,
        instructions: "Pull bar to upper chest, drive elbows down and back, control the return.",
      },
      {
        name: "Barbell Shrug",
        category: "accessory" as const,
        muscleGroup: "Traps",
        secondaryMuscles: ["Forearms"],
        equipment: "Barbell",
        movementType: "Pull",
        laterality: "bilateral" as const,
        instructions: "Straight arms, shrug shoulders straight up, avoid rolling them.",
      },
      {
        name: "Farmer's Carry",
        category: "strength" as const,
        muscleGroup: "Traps",
        secondaryMuscles: ["Forearms", "Core", "Glutes", "Quads"],
        equipment: "Dumbbell",
        movementType: "Carry",
        laterality: "bilateral" as const,
        sports: ["Wrestling", "Football", "Track & Field", "MMA", "Martial Arts", "Rugby", "Rowing"],
        instructions: "Heavy dumbbells at sides, walk tall with a braced core for distance or time.",
      },
      {
        name: "Barbell Curl",
        category: "accessory" as const,
        muscleGroup: "Biceps",
        secondaryMuscles: ["Forearms"],
        equipment: "Barbell",
        movementType: "Pull",
        laterality: "bilateral" as const,
        instructions: "Elbows pinned to sides, curl without swinging, squeeze at the top.",
      },
      {
        name: "Dumbbell Curl",
        category: "accessory" as const,
        muscleGroup: "Biceps",
        secondaryMuscles: ["Forearms"],
        equipment: "Dumbbell",
        movementType: "Pull",
        laterality: "bilateral" as const,
        instructions: "Palms forward, curl without swinging the elbows forward, squeeze at the top and control the negative.",
      },
      {
        name: "Hammer Curl",
        category: "accessory" as const,
        muscleGroup: "Biceps",
        secondaryMuscles: ["Forearms"],
        equipment: "Dumbbell",
        movementType: "Pull",
        laterality: "bilateral" as const,
        instructions: "Neutral grip, curl straight up, control the negative.",
      },
      {
        name: "Close-Grip Bench Press",
        category: "strength" as const,
        muscleGroup: "Triceps",
        secondaryMuscles: ["Chest", "Shoulders"],
        equipment: "Barbell",
        movementType: "Push",
        laterality: "bilateral" as const,
        sports: ["Powerlifting"],
        instructions: "Hands just inside shoulder width, elbows tucked, press to lockout.",
      },
      {
        name: "Paused Bench Press",
        category: "strength" as const,
        muscleGroup: "Chest",
        secondaryMuscles: ["Shoulders", "Triceps", "Core"],
        equipment: "Barbell",
        movementType: "Push",
        laterality: "bilateral" as const,
        sports: ["Powerlifting"],
        instructions: "Lower to the chest and hold a dead stop for 1-2 seconds -- no bounce -- before pressing up. Trains the exact no-touch-and-go standard used in competition, and builds the off-the-chest strength that's the most common bench sticking point.",
      },
      {
        name: "Tricep Rope Pushdown",
        category: "accessory" as const,
        muscleGroup: "Triceps",
        secondaryMuscles: ["Shoulders"],
        equipment: "Cable",
        movementType: "Push",
        laterality: "bilateral" as const,
        instructions: "Elbows pinned to sides, press rope down and apart, control the return.",
      },
      {
        name: "Dead Hang",
        category: "mobility" as const,
        muscleGroup: "Forearms",
        secondaryMuscles: ["Lats", "Shoulders"],
        equipment: "Bodyweight",
        movementType: "Isometric",
        laterality: "bilateral" as const,
        instructions: "Full grip hang from a bar, relax shoulders down away from ears, hold for time.",
      },
      {
        name: "Suitcase Carry",
        category: "strength" as const,
        muscleGroup: "Forearms",
        secondaryMuscles: ["Core", "Obliques", "Traps"],
        equipment: "Dumbbell",
        movementType: "Carry",
        laterality: "unilateral" as const,
        sports: ["Wrestling", "MMA", "Martial Arts"],
        instructions: "One heavy dumbbell at your side, walk tall without leaning, resist tipping.",
      },
      {
        name: "Plank",
        category: "accessory" as const,
        muscleGroup: "Core",
        secondaryMuscles: ["Abs", "Shoulders", "Glutes"],
        equipment: "Bodyweight",
        movementType: "Isometric",
        laterality: "bilateral" as const,
        instructions: "Straight line from head to heels, brace core, don't let hips sag.",
      },
      {
        name: "Pallof Press",
        category: "accessory" as const,
        muscleGroup: "Core",
        secondaryMuscles: ["Obliques", "Shoulders"],
        equipment: "Band",
        movementType: "Rotation",
        laterality: "unilateral" as const,
        sports: ["Baseball", "Softball", "Golf", "Tennis", "Ice Hockey", "Boxing", "MMA", "Diving"],
        instructions: "Band anchored to your side, press straight out and resist rotating toward it.",
      },
      {
        name: "Hanging Leg Raise",
        category: "accessory" as const,
        muscleGroup: "Abs",
        secondaryMuscles: ["Hip Flexors", "Forearms"],
        equipment: "Bodyweight",
        movementType: "Activation",
        laterality: "bilateral" as const,
        instructions: "Hang from a bar, raise legs to parallel or higher without swinging.",
      },
      {
        name: "Cable Crunch",
        category: "accessory" as const,
        muscleGroup: "Abs",
        secondaryMuscles: ["Core"],
        equipment: "Cable",
        movementType: "Activation",
        laterality: "bilateral" as const,
        instructions: "Kneel below the cable, crunch down rounding the spine, squeeze at the bottom.",
      },
      {
        name: "Russian Twist",
        category: "accessory" as const,
        muscleGroup: "Obliques",
        secondaryMuscles: ["Core", "Hip Flexors"],
        equipment: "Medicine Ball",
        movementType: "Rotation",
        laterality: "bilateral" as const,
        instructions: "Lean back to a stable torso angle, rotate the weight side to side under control.",
      },
      {
        name: "Side Plank",
        category: "accessory" as const,
        muscleGroup: "Obliques",
        secondaryMuscles: ["Core", "Glutes", "Shoulders"],
        equipment: "Bodyweight",
        movementType: "Isometric",
        laterality: "unilateral" as const,
        isCorrective: true,
        instructions: "Stack feet, prop up on one elbow, hold a straight line from head to feet.",
      },
      {
        name: "Back Extension",
        category: "accessory" as const,
        muscleGroup: "Lower Back",
        secondaryMuscles: ["Glutes", "Hamstrings"],
        equipment: "Machine",
        movementType: "Hinge",
        laterality: "bilateral" as const,
        instructions: "Hinge at the hips over the pad, rise to a flat back, avoid hyperextending.",
      },
      {
        name: "Superman Hold",
        category: "mobility" as const,
        muscleGroup: "Lower Back",
        secondaryMuscles: ["Glutes", "Shoulders"],
        equipment: "Bodyweight",
        movementType: "Isometric",
        laterality: "bilateral" as const,
        instructions: "Lying face down, lift arms and legs off the floor, hold and breathe.",
      },
      {
        name: "Neck Flexion Hold",
        category: "accessory" as const,
        muscleGroup: "Neck",
        equipment: "Bodyweight",
        movementType: "Isometric",
        laterality: "bilateral" as const,
        sports: ["Wrestling", "MMA", "Martial Arts", "Football", "Rugby"],
        instructions: "Gentle manual resistance against the forehead, hold a neutral neck position.",
      },
      {
        name: "Neck Lateral Flexion Hold",
        category: "accessory" as const,
        muscleGroup: "Neck",
        equipment: "Bodyweight",
        movementType: "Isometric",
        laterality: "unilateral" as const,
        sports: ["Wrestling", "MMA", "Martial Arts", "Football", "Rugby"],
        instructions: "Gentle manual resistance against the side of the head, hold without shrugging.",
      },
      {
        name: "Banded Ankle Eversion",
        category: "mobility" as const,
        muscleGroup: "Ankle",
        secondaryMuscles: ["Calves"],
        equipment: "Band",
        movementType: "Activation",
        laterality: "unilateral" as const,
        isCorrective: true,
        instructions: "Band around the forefoot, rotate the foot outward against resistance, slow return.",
      },
      {
        name: "Snatch",
        category: "olympic" as const,
        muscleGroup: "Full Body",
        secondaryMuscles: ["Quads", "Glutes", "Traps", "Shoulders", "Back", "Core"],
        equipment: "Barbell",
        movementType: "Pull",
        laterality: "bilateral" as const,
        sports: ["Olympic Weightlifting"],
        instructions: "Wide grip, pull the bar from the floor to overhead in one continuous motion.",
      },
      {
        name: "Hang Snatch",
        category: "olympic" as const,
        muscleGroup: "Full Body",
        secondaryMuscles: ["Quads", "Glutes", "Traps", "Shoulders", "Back", "Core"],
        equipment: "Barbell",
        movementType: "Pull",
        laterality: "bilateral" as const,
        sports: ["Olympic Weightlifting"],
        instructions: "Start with the bar at the hang position above the knee, drive the hips forward and pull the bar overhead. Removes the pull off the floor to isolate and groove the second-pull power phase -- a staple technical variation, not a lesser version of the lift.",
      },
      {
        name: "Snatch Pull",
        category: "olympic" as const,
        muscleGroup: "Full Body",
        secondaryMuscles: ["Quads", "Glutes", "Traps", "Back", "Core"],
        equipment: "Barbell",
        movementType: "Pull",
        laterality: "bilateral" as const,
        sports: ["Olympic Weightlifting"],
        instructions: "Snatch grip, pull the bar from the floor to full triple extension and a high shrug without dropping under it. Trains the pulling strength and speed behind the snatch at loads that can exceed the full lift, without the catch.",
      },
      {
        name: "Hang Clean",
        category: "olympic" as const,
        muscleGroup: "Full Body",
        secondaryMuscles: ["Quads", "Glutes", "Traps", "Back", "Core"],
        equipment: "Barbell",
        movementType: "Pull",
        laterality: "bilateral" as const,
        sports: ["Olympic Weightlifting"],
        instructions: "Start with the bar at the hang position above the knee, drive the hips forward and receive the bar in a front rack. The clean's equivalent of the hang snatch -- isolates the second pull for lifters still grooving the full lift from the floor.",
      },
      {
        name: "Clean Pull",
        category: "olympic" as const,
        muscleGroup: "Full Body",
        secondaryMuscles: ["Quads", "Glutes", "Traps", "Back", "Core"],
        equipment: "Barbell",
        movementType: "Pull",
        laterality: "bilateral" as const,
        sports: ["Olympic Weightlifting"],
        instructions: "Clean grip, pull the bar from the floor to full triple extension and a high shrug without dropping under it or receiving it in the rack.",
      },
      {
        name: "Overhead Squat",
        category: "olympic" as const,
        muscleGroup: "Quads",
        secondaryMuscles: ["Glutes", "Shoulders", "Core", "Adductors"],
        equipment: "Barbell",
        movementType: "Squat",
        laterality: "bilateral" as const,
        sports: ["Olympic Weightlifting"],
        instructions: "Bar locked out overhead in a wide snatch grip, squat to full depth while keeping the bar stacked over the mid-foot. Trains the exact receiving position the snatch demands -- ankle, hip, thoracic, and shoulder mobility all limit this before strength does, so don't load past what clean positions allow.",
      },
      {
        name: "Split Jerk",
        category: "olympic" as const,
        muscleGroup: "Shoulders",
        secondaryMuscles: ["Triceps", "Quads", "Glutes", "Core"],
        equipment: "Barbell",
        movementType: "Press",
        laterality: "bilateral" as const,
        sports: ["Olympic Weightlifting"],
        instructions: "From the front rack, dip and drive the bar overhead while splitting one foot forward and one back to receive it locked out, then recover the feet together. The jerk half of the clean & jerk, trained on its own so the drive and footwork can be grooved at heavier loads than the full lift allows.",
      },
      {
        name: "Assault Bike Intervals",
        category: "conditioning" as const,
        muscleGroup: "Full Body",
        secondaryMuscles: ["Quads", "Shoulders", "Core"],
        equipment: "Machine",
        movementType: "Activation",
        laterality: "bilateral" as const,
        instructions: "Hard effort for the prescribed time, arms and legs driving together, easy pace between.",
      },
      {
        name: "Rowing Machine Intervals",
        category: "conditioning" as const,
        muscleGroup: "Full Body",
        secondaryMuscles: ["Back", "Quads", "Biceps", "Core"],
        equipment: "Machine",
        movementType: "Activation",
        laterality: "bilateral" as const,
        instructions: "Legs-back-arms sequence on the drive, arms-back-legs on the recovery, steady rhythm.",
      },
      // Upper body push/pull volume, a full bar/trap-bar leg day, and
      // dumbbell-heavy combo work -- covers a push/pull test day, a
      // dedicated leg day, and a mixed upper day without leaning on any one
      // piece of equipment.
      {
        name: "Push Press",
        category: "strength" as const,
        muscleGroup: "Shoulders",
        secondaryMuscles: ["Triceps", "Quads", "Core"],
        equipment: "Barbell",
        movementType: "Press",
        laterality: "bilateral" as const,
        sports: ["Olympic Weightlifting"],
        instructions: "Dip through the knees, drive the bar overhead with leg drive, lock out overhead.",
      },
      {
        name: "Dumbbell Shoulder Press",
        category: "strength" as const,
        muscleGroup: "Shoulders",
        secondaryMuscles: ["Triceps", "Core"],
        equipment: "Dumbbell",
        movementType: "Press",
        laterality: "bilateral" as const,
        instructions: "Press dumbbells straight overhead from shoulder height, avoid flaring the ribs.",
      },
      {
        name: "Barbell Shoulder Press",
        category: "strength" as const,
        muscleGroup: "Shoulders",
        secondaryMuscles: ["Triceps", "Core"],
        equipment: "Barbell",
        movementType: "Press",
        laterality: "bilateral" as const,
        instructions: "Standing, bar at the collarbone, press straight overhead without arching the back. A seated barbell shoulder press is a different exercise.",
      },
      {
        name: "Dip",
        category: "strength" as const,
        muscleGroup: "Triceps",
        secondaryMuscles: ["Chest", "Shoulders"],
        equipment: "Bodyweight",
        movementType: "Push",
        laterality: "bilateral" as const,
        instructions: "Lower until shoulders dip below elbows, press back up without flaring the elbows.",
      },
      {
        name: "Push-Up",
        category: "accessory" as const,
        muscleGroup: "Chest",
        secondaryMuscles: ["Shoulders", "Triceps", "Core"],
        equipment: "Bodyweight",
        movementType: "Push",
        laterality: "bilateral" as const,
        instructions: "Straight line from head to heels, lower chest to the floor, press back up.",
      },
      {
        name: "Landmine Press",
        category: "strength" as const,
        muscleGroup: "Shoulders",
        secondaryMuscles: ["Triceps", "Core", "Obliques"],
        equipment: "Barbell",
        movementType: "Press",
        laterality: "unilateral" as const,
        instructions: "One end of the bar anchored in a landmine sleeve, press the free end up and slightly across the body.",
      },
      {
        name: "Arnold Press",
        category: "strength" as const,
        muscleGroup: "Shoulders",
        secondaryMuscles: ["Triceps", "Core"],
        equipment: "Dumbbell",
        movementType: "Press",
        laterality: "bilateral" as const,
        instructions: "Start palms facing you, rotate to palms-forward as you press overhead.",
      },
      {
        name: "Incline Barbell Bench Press",
        category: "strength" as const,
        muscleGroup: "Chest",
        secondaryMuscles: ["Shoulders", "Triceps"],
        equipment: "Barbell",
        movementType: "Push",
        laterality: "bilateral" as const,
        instructions: "Bench at 30-45°, lower the bar to your upper chest, press up and slightly back.",
      },
      {
        name: "Chin-Up",
        category: "accessory" as const,
        muscleGroup: "Lats",
        secondaryMuscles: ["Biceps", "Back", "Forearms"],
        equipment: "Bodyweight",
        movementType: "Pull",
        laterality: "bilateral" as const,
        instructions: "Underhand grip, pull your chin over the bar, control the descent.",
      },
      {
        name: "Single-Arm Dumbbell Row",
        category: "strength" as const,
        muscleGroup: "Back",
        secondaryMuscles: ["Lats", "Biceps", "Core"],
        equipment: "Dumbbell",
        movementType: "Pull",
        laterality: "unilateral" as const,
        instructions: "Brace on a bench, row the dumbbell to your hip, keep the torso still.",
      },
      {
        name: "Seated Cable Row",
        category: "accessory" as const,
        muscleGroup: "Back",
        secondaryMuscles: ["Lats", "Biceps", "Traps"],
        equipment: "Cable",
        movementType: "Pull",
        laterality: "bilateral" as const,
        sports: ["Rowing"],
        instructions: "Sit tall, row the handle to your torso, squeeze shoulder blades without leaning back.",
      },
      {
        name: "Machine Row",
        category: "strength" as const,
        muscleGroup: "Back",
        secondaryMuscles: ["Lats", "Biceps", "Traps"],
        equipment: "Machine",
        movementType: "Pull",
        laterality: "bilateral" as const,
        instructions: "Chest against the pad, row the handles to the torso, squeeze the shoulder blades together, control the return.",
      },
      {
        name: "Face Pull",
        category: "accessory" as const,
        muscleGroup: "Shoulders",
        secondaryMuscles: ["Back", "Traps"],
        equipment: "Cable",
        movementType: "Pull",
        laterality: "bilateral" as const,
        isCorrective: true,
        sports: ["Baseball", "Softball", "Volleyball", "Swimming", "Tennis", "Football", "Water Polo", "Badminton"],
        instructions: "Rope at face height, pull apart toward your ears, elbows high.",
      },
      {
        name: "Pendlay Row",
        category: "strength" as const,
        muscleGroup: "Back",
        secondaryMuscles: ["Lats", "Biceps", "Traps"],
        equipment: "Barbell",
        movementType: "Pull",
        laterality: "bilateral" as const,
        sports: ["Rowing"],
        instructions: "Bar starts dead on the floor each rep, torso near-parallel, row explosively to the lower ribs.",
      },
      {
        name: "EZ-Bar Curl",
        category: "accessory" as const,
        muscleGroup: "Biceps",
        secondaryMuscles: ["Forearms"],
        equipment: "EZ-Bar",
        movementType: "Pull",
        laterality: "bilateral" as const,
        instructions: "Angled grip on the EZ-bar, curl without swinging, squeeze at the top.",
      },
      {
        name: "Front Squat",
        category: "strength" as const,
        muscleGroup: "Quads",
        secondaryMuscles: ["Glutes", "Core", "Adductors"],
        equipment: "Barbell",
        movementType: "Squat",
        laterality: "bilateral" as const,
        sports: ["Olympic Weightlifting"],
        instructions: "Bar in the front rack, elbows high, sit between the knees keeping the torso upright.",
      },
      {
        name: "Romanian Deadlift",
        category: "strength" as const,
        muscleGroup: "Hamstrings",
        secondaryMuscles: ["Glutes", "Lower Back", "Forearms"],
        equipment: "Barbell",
        movementType: "Hinge",
        laterality: "bilateral" as const,
        sports: ["Rowing"],
        instructions: "Soft knees, push hips back and lower the bar along your legs, drive hips forward to stand.",
      },
      {
        name: "Dumbbell Romanian Deadlift",
        category: "strength" as const,
        muscleGroup: "Hamstrings",
        secondaryMuscles: ["Glutes", "Lower Back", "Forearms"],
        equipment: "Dumbbell",
        movementType: "Hinge",
        laterality: "bilateral" as const,
        instructions: "Dumbbells in front of the thighs, hinge back until a deep hamstring stretch, keep the weights close to the legs, drive the hips forward to stand.",
      },
      {
        name: "Barbell Good Morning",
        category: "strength" as const,
        muscleGroup: "Hamstrings",
        secondaryMuscles: ["Glutes", "Lower Back"],
        equipment: "Barbell",
        movementType: "Hinge",
        laterality: "bilateral" as const,
        instructions: "Bar on your back, hinge at the hips with a flat back, return by driving the hips forward.",
      },
      {
        name: "Hex Bar Deadlift",
        category: "strength" as const,
        muscleGroup: "Hamstrings",
        secondaryMuscles: ["Glutes", "Quads", "Traps", "Forearms"],
        equipment: "Trap Bar",
        movementType: "Hinge",
        laterality: "bilateral" as const,
        instructions: "Step inside the bar, hips and shoulders rise together, stand tall through the handles.",
      },
      {
        name: "Hex Bar Jump",
        category: "plyometric" as const,
        muscleGroup: "Quads",
        secondaryMuscles: ["Glutes", "Hamstrings", "Calves"],
        equipment: "Trap Bar",
        movementType: "Squat",
        laterality: "bilateral" as const,
        instructions: "Hold the trap bar handles, dip and explode into a vertical jump, land soft and reset.",
      },
      // Second major expansion: rounds every muscle group and movement
      // pattern out with the exercises coaches actually reach for most --
      // popular, well-established lifts and drills, not novelty picks --
      // plus a much deeper corrective/mobility bank (shoulder, hip, ankle,
      // thoracic spine, and core stability) since six correctives covered
      // barely a fraction of what real rehab/prehab work looks like.
      {
        name: "Band Internal Rotation",
        category: "mobility" as const,
        muscleGroup: "Shoulders",
        secondaryMuscles: ["Back"],
        equipment: "Band",
        movementType: "Activation",
        laterality: "unilateral" as const,
        isCorrective: true,
        sports: ["Baseball", "Softball", "Volleyball", "Swimming", "Tennis", "Water Polo", "Badminton"],
        instructions: "Elbow pinned to side at 90°, rotate forearm in across the body slowly, control the return.",
      },
      {
        name: "Prone Y-Raise",
        category: "accessory" as const,
        muscleGroup: "Shoulders",
        secondaryMuscles: ["Back", "Traps"],
        equipment: "Dumbbell",
        movementType: "Activation",
        laterality: "bilateral" as const,
        isCorrective: true,
        sports: ["Baseball", "Softball", "Volleyball", "Swimming", "Tennis", "Water Polo", "Badminton"],
        instructions: "Face down on an incline bench, raise light weights overhead in a Y shape, squeeze shoulder blades down and back.",
      },
      {
        name: "Prone T-Raise",
        category: "accessory" as const,
        muscleGroup: "Shoulders",
        secondaryMuscles: ["Back", "Traps"],
        equipment: "Dumbbell",
        movementType: "Activation",
        laterality: "bilateral" as const,
        isCorrective: true,
        sports: ["Baseball", "Softball", "Volleyball", "Swimming", "Tennis", "Water Polo", "Badminton"],
        instructions: "Face down on an incline bench, raise light weights out to the sides in a T shape, pause at the top.",
      },
      {
        name: "Scapular Wall Slide",
        category: "mobility" as const,
        muscleGroup: "Shoulders",
        secondaryMuscles: ["Back"],
        equipment: "Bodyweight",
        movementType: "Mobility",
        laterality: "bilateral" as const,
        isCorrective: true,
        sports: ["Baseball", "Softball", "Volleyball", "Swimming", "Tennis", "Olympic Weightlifting", "Water Polo", "Badminton"],
        instructions: "Back and arms flat against a wall in a goalpost position, slide arms overhead keeping contact, slide back down.",
      },
      {
        name: "Serratus Wall Slide",
        category: "mobility" as const,
        muscleGroup: "Shoulders",
        secondaryMuscles: ["Core"],
        equipment: "Bodyweight",
        movementType: "Activation",
        laterality: "bilateral" as const,
        isCorrective: true,
        sports: ["Baseball", "Softball", "Volleyball", "Swimming", "Tennis", "Water Polo", "Badminton"],
        instructions: "Forearms on the wall, push through the forearms to round the upper back, protracting the shoulder blades.",
      },
      {
        name: "Sleeper Stretch",
        category: "mobility" as const,
        muscleGroup: "Shoulders",
        equipment: "Bodyweight",
        movementType: "Mobility",
        laterality: "unilateral" as const,
        isCorrective: true,
        sports: ["Baseball", "Softball", "Volleyball", "Swimming", "Tennis", "Water Polo", "Badminton"],
        instructions: "Lying on your side, pin the upper arm at 90°, gently press the forearm toward the floor to stretch the back of the shoulder.",
      },
      {
        name: "Clamshell",
        category: "mobility" as const,
        muscleGroup: "Glutes",
        secondaryMuscles: ["Hip Flexors"],
        equipment: "Band",
        movementType: "Activation",
        laterality: "unilateral" as const,
        isCorrective: true,
        instructions: "Lying on your side, knees bent and stacked, open the top knee like a clamshell keeping feet together.",
      },
      {
        name: "Fire Hydrant",
        category: "mobility" as const,
        muscleGroup: "Glutes",
        secondaryMuscles: ["Hip Flexors", "Core"],
        equipment: "Bodyweight",
        movementType: "Activation",
        laterality: "unilateral" as const,
        isCorrective: true,
        instructions: "On all fours, lift one knee out to the side keeping the hip stacked, avoid rotating the torso.",
      },
      {
        name: "Lateral Band Walk",
        category: "accessory" as const,
        muscleGroup: "Glutes",
        secondaryMuscles: ["Hip Flexors", "Adductors"],
        equipment: "Band",
        movementType: "Activation",
        laterality: "unilateral" as const,
        isCorrective: true,
        instructions: "Band above the knees, half-squat stance, step sideways keeping tension on the band the whole time.",
      },
      {
        name: "Standing Hip Circle",
        category: "mobility" as const,
        muscleGroup: "Hip Flexors",
        secondaryMuscles: ["Glutes", "Adductors"],
        equipment: "Bodyweight",
        movementType: "Mobility",
        laterality: "unilateral" as const,
        isCorrective: true,
        instructions: "Hold support, lift one knee and circle it out and around, keep the standing leg stable.",
      },
      {
        name: "Frog Stretch",
        category: "mobility" as const,
        muscleGroup: "Adductors",
        secondaryMuscles: ["Hip Flexors"],
        equipment: "Bodyweight",
        movementType: "Mobility",
        laterality: "bilateral" as const,
        isCorrective: true,
        instructions: "On all fours, spread knees wide, rock hips back slowly keeping ankles in line with knees.",
      },
      {
        name: "Glute Bridge",
        category: "accessory" as const,
        muscleGroup: "Glutes",
        secondaryMuscles: ["Hamstrings", "Core"],
        equipment: "Bodyweight",
        movementType: "Activation",
        laterality: "bilateral" as const,
        isCorrective: true,
        instructions: "Feet flat, drive hips up until knees-hips-shoulders align, squeeze glutes at the top, avoid arching the low back.",
      },
      {
        name: "Bird Dog",
        category: "accessory" as const,
        muscleGroup: "Core",
        secondaryMuscles: ["Glutes", "Lower Back", "Shoulders"],
        equipment: "Bodyweight",
        movementType: "Activation",
        laterality: "unilateral" as const,
        isCorrective: true,
        instructions: "On all fours, extend opposite arm and leg without rotating the hips, hold briefly, switch sides.",
      },
      {
        name: "Banded Ankle Inversion",
        category: "mobility" as const,
        muscleGroup: "Ankle",
        secondaryMuscles: ["Calves"],
        equipment: "Band",
        movementType: "Activation",
        laterality: "unilateral" as const,
        isCorrective: true,
        instructions: "Band around the forefoot, rotate the foot inward against resistance, slow controlled return.",
      },
      {
        name: "Calf Stretch (Wall)",
        category: "mobility" as const,
        muscleGroup: "Calves",
        secondaryMuscles: ["Ankle"],
        equipment: "Bodyweight",
        movementType: "Mobility",
        laterality: "unilateral" as const,
        isCorrective: true,
        instructions: "Hands on a wall, back leg straight with heel down, lean forward until you feel a stretch, hold.",
      },
      {
        name: "Tibialis Raise",
        category: "accessory" as const,
        muscleGroup: "Ankle",
        secondaryMuscles: ["Calves"],
        equipment: "Bodyweight",
        movementType: "Activation",
        laterality: "bilateral" as const,
        isCorrective: true,
        instructions: "Heels on a small platform, lift toes as high as possible keeping heels down, slow lower.",
      },
      {
        name: "Single-Leg Balance Reach",
        category: "mobility" as const,
        muscleGroup: "Ankle",
        secondaryMuscles: ["Glutes", "Core"],
        equipment: "Bodyweight",
        movementType: "Isometric",
        laterality: "unilateral" as const,
        isCorrective: true,
        sports: ["Volleyball", "Basketball", "Soccer", "Ice Hockey", "Gymnastics", "Diving", "Skiing", "Snowboarding"],
        instructions: "Balance on one leg, reach the free foot out to tap the floor in front, to the side, and behind, resetting balance each time.",
      },
      {
        name: "Single-Leg Landing Hold",
        category: "plyometric" as const,
        muscleGroup: "Quads",
        secondaryMuscles: ["Glutes", "Hamstrings", "Ankle"],
        equipment: "Bodyweight",
        movementType: "Squat",
        laterality: "unilateral" as const,
        isCorrective: true,
        sports: ["Volleyball", "Basketball", "Soccer", "Ice Hockey", "Snowboarding", "Skiing"],
        instructions: "Step off a low box and land on one leg, holding the landing for 2-3s -- knee tracking over the toes, no inward collapse. Neuromuscular landing-mechanics work for jump-sport knee/ACL health, not a power exercise -- keep the box low and the focus on control.",
      },
      {
        name: "Open Book Stretch",
        category: "mobility" as const,
        muscleGroup: "Core",
        secondaryMuscles: ["Back"],
        equipment: "Bodyweight",
        movementType: "Mobility",
        laterality: "unilateral" as const,
        isCorrective: true,
        instructions: "Lying on your side with knees bent, rotate the top arm open across the body, follow it with your eyes, keep knees together.",
      },
      {
        name: "Cat-Cow",
        category: "mobility" as const,
        muscleGroup: "Lower Back",
        secondaryMuscles: ["Core"],
        equipment: "Bodyweight",
        movementType: "Mobility",
        laterality: "bilateral" as const,
        isCorrective: true,
        instructions: "On all fours, alternate arching and rounding the spine slowly with your breath.",
      },
      {
        name: "Foam Roll Thoracic Spine",
        category: "mobility" as const,
        muscleGroup: "Back",
        equipment: "Foam Roller",
        movementType: "Mobility",
        laterality: "bilateral" as const,
        isCorrective: true,
        instructions: "Roller under the upper back, support your head, extend gently over the roller at each segment.",
      },
      {
        name: "Quadruped Thoracic Rotation",
        category: "mobility" as const,
        muscleGroup: "Core",
        secondaryMuscles: ["Back", "Shoulders"],
        equipment: "Bodyweight",
        movementType: "Rotation",
        laterality: "unilateral" as const,
        isCorrective: true,
        instructions: "On all fours, hand behind your head, rotate the elbow up toward the ceiling then thread it under the body.",
      },
      {
        name: "McGill Curl-Up",
        category: "accessory" as const,
        muscleGroup: "Abs",
        secondaryMuscles: ["Core"],
        equipment: "Bodyweight",
        movementType: "Isometric",
        laterality: "bilateral" as const,
        isCorrective: true,
        instructions: "One knee bent, hands under the low back, lift head and shoulders slightly keeping the spine rigid, hold.",
      },
      {
        name: "Suitcase Hold",
        category: "accessory" as const,
        muscleGroup: "Core",
        secondaryMuscles: ["Obliques", "Forearms"],
        equipment: "Dumbbell",
        movementType: "Isometric",
        laterality: "unilateral" as const,
        isCorrective: true,
        instructions: "Heavy dumbbell in one hand, stand tall and resist leaning to that side, hold for time.",
      },
      {
        name: "Chin Tuck",
        category: "mobility" as const,
        muscleGroup: "Neck",
        equipment: "Bodyweight",
        movementType: "Activation",
        laterality: "bilateral" as const,
        isCorrective: true,
        instructions: "Gently draw the chin straight back to create a double chin, avoid tilting up or down, hold briefly.",
      },
      {
        name: "Wrist Flexor Stretch",
        category: "mobility" as const,
        muscleGroup: "Forearms",
        equipment: "Bodyweight",
        movementType: "Mobility",
        laterality: "unilateral" as const,
        isCorrective: true,
        instructions: "Arm extended, palm up, gently pull fingers back with the other hand until you feel a stretch.",
      },
      {
        name: "Wrist Extensor Stretch",
        category: "mobility" as const,
        muscleGroup: "Forearms",
        equipment: "Bodyweight",
        movementType: "Mobility",
        laterality: "unilateral" as const,
        isCorrective: true,
        instructions: "Arm extended, palm down, gently pull the hand down and back until you feel a stretch on top of the forearm.",
      },
      {
        name: "Leg Press",
        category: "strength" as const,
        muscleGroup: "Quads",
        secondaryMuscles: ["Glutes", "Hamstrings"],
        equipment: "Machine",
        movementType: "Squat",
        laterality: "bilateral" as const,
        instructions: "Feet shoulder-width on the platform, lower until knees reach 90°, press through the whole foot.",
      },
      {
        name: "Leg Extension",
        category: "accessory" as const,
        muscleGroup: "Quads",
        equipment: "Machine",
        movementType: "Press",
        laterality: "bilateral" as const,
        instructions: "Pad against the shins, extend knees fully without swinging, pause at the top.",
      },
      {
        name: "Lying Leg Curl",
        category: "accessory" as const,
        muscleGroup: "Hamstrings",
        secondaryMuscles: ["Calves"],
        equipment: "Machine",
        movementType: "Pull",
        laterality: "bilateral" as const,
        instructions: "Pad against the ankles, curl heels toward glutes, control the negative.",
      },
      {
        name: "Sumo Deadlift",
        category: "strength" as const,
        muscleGroup: "Hamstrings",
        secondaryMuscles: ["Glutes", "Adductors", "Quads", "Lower Back", "Traps"],
        equipment: "Barbell",
        movementType: "Hinge",
        laterality: "bilateral" as const,
        sports: ["Powerlifting"],
        instructions: "Wide stance, hands inside the knees, drive through the floor keeping the chest tall.",
      },
      {
        name: "Walking Lunge",
        category: "accessory" as const,
        muscleGroup: "Quads",
        secondaryMuscles: ["Glutes", "Hamstrings", "Adductors", "Core"],
        equipment: "Dumbbell",
        movementType: "Lunge",
        laterality: "unilateral" as const,
        sports: ["Fencing"],
        instructions: "Step forward into a lunge, drive through the front heel to bring the back foot through to the next step.",
      },
      {
        name: "Reverse Lunge",
        category: "accessory" as const,
        muscleGroup: "Quads",
        secondaryMuscles: ["Glutes", "Hamstrings"],
        equipment: "Dumbbell",
        movementType: "Lunge",
        laterality: "unilateral" as const,
        sports: ["Fencing"],
        instructions: "Step backward into a lunge, front knee tracks over the foot, drive back to standing.",
      },
      {
        name: "Lateral Lunge",
        category: "accessory" as const,
        muscleGroup: "Adductors",
        secondaryMuscles: ["Quads", "Glutes"],
        equipment: "Bodyweight",
        movementType: "Lunge",
        laterality: "unilateral" as const,
        sports: ["Fencing", "Badminton", "Tennis"],
        instructions: "Step wide to one side, sit into that hip keeping the other leg straight, push back to center.",
      },
      {
        name: "Step-Down",
        category: "accessory" as const,
        muscleGroup: "Quads",
        secondaryMuscles: ["Glutes", "Ankle"],
        equipment: "Bodyweight",
        movementType: "Squat",
        laterality: "unilateral" as const,
        instructions: "Stand on a box, lower the free leg to lightly tap the floor with control, drive back up through the standing leg.",
      },
      {
        name: "Single-Leg Romanian Deadlift",
        category: "accessory" as const,
        muscleGroup: "Hamstrings",
        secondaryMuscles: ["Glutes", "Lower Back", "Core"],
        equipment: "Dumbbell",
        movementType: "Hinge",
        laterality: "unilateral" as const,
        sports: ["Skiing", "Cycling", "Fencing"],
        instructions: "Hinge over one leg as the other extends back for balance, keep hips square, return to standing.",
      },
      {
        name: "Glute Ham Raise",
        category: "accessory" as const,
        muscleGroup: "Hamstrings",
        secondaryMuscles: ["Glutes", "Calves", "Lower Back"],
        equipment: "Machine",
        movementType: "Isometric",
        laterality: "bilateral" as const,
        instructions: "Anchor the ankles, lower the torso under control from the knees, pull back up using the hamstrings.",
      },
      {
        name: "Reverse Hyper",
        category: "accessory" as const,
        muscleGroup: "Lower Back",
        secondaryMuscles: ["Glutes", "Hamstrings"],
        equipment: "Machine",
        movementType: "Hinge",
        laterality: "bilateral" as const,
        instructions: "Hips on the pad, swing the legs from hanging up to parallel using the glutes and low back, control the descent.",
      },
      {
        name: "Cable Pull-Through",
        category: "strength" as const,
        muscleGroup: "Glutes",
        secondaryMuscles: ["Hamstrings", "Lower Back"],
        equipment: "Cable",
        movementType: "Hinge",
        laterality: "bilateral" as const,
        instructions: "Cable between the legs facing away, hinge at the hips to reach back, drive hips forward to stand.",
      },
      {
        name: "Hip Adduction Machine",
        category: "accessory" as const,
        muscleGroup: "Adductors",
        equipment: "Machine",
        movementType: "Activation",
        laterality: "bilateral" as const,
        instructions: "Seated, pads on the inner thighs, squeeze legs together against resistance, control the return.",
      },
      {
        name: "Hip Abduction Machine",
        category: "accessory" as const,
        muscleGroup: "Glutes",
        secondaryMuscles: ["Adductors"],
        equipment: "Machine",
        movementType: "Activation",
        laterality: "bilateral" as const,
        instructions: "Seated, pads on the outer thighs, push legs apart against resistance, control the return.",
      },
      {
        name: "Decline Bench Press",
        category: "strength" as const,
        muscleGroup: "Chest",
        secondaryMuscles: ["Shoulders", "Triceps"],
        equipment: "Barbell",
        movementType: "Push",
        laterality: "bilateral" as const,
        instructions: "Bench angled down, lower the bar to the lower chest, press up and back.",
      },
      {
        name: "Floor Press",
        category: "strength" as const,
        muscleGroup: "Chest",
        secondaryMuscles: ["Shoulders", "Triceps"],
        equipment: "Barbell",
        movementType: "Push",
        laterality: "bilateral" as const,
        sports: ["Powerlifting"],
        instructions: "Lying on the floor, lower until the upper arms touch down, press up without arching off the floor.",
      },
      {
        name: "Cable Fly",
        category: "accessory" as const,
        muscleGroup: "Chest",
        secondaryMuscles: ["Shoulders"],
        equipment: "Cable",
        movementType: "Push",
        laterality: "bilateral" as const,
        instructions: "Cables at chest height, sweep hands together in front of you in a wide arc, squeeze at the finish.",
      },
      {
        name: "Machine Chest Fly",
        category: "accessory" as const,
        muscleGroup: "Chest",
        secondaryMuscles: ["Shoulders"],
        equipment: "Machine",
        movementType: "Push",
        laterality: "bilateral" as const,
        instructions: "Elbows slightly bent, bring the pads together in front of the chest, control the return.",
      },
      {
        name: "Machine Chest Press",
        category: "strength" as const,
        muscleGroup: "Chest",
        secondaryMuscles: ["Shoulders", "Triceps"],
        equipment: "Machine",
        movementType: "Push",
        laterality: "bilateral" as const,
        instructions: "Set the seat so handles sit at chest height, press straight out without locking the elbows hard, control the return.",
      },
      {
        name: "Machine Shoulder Press",
        category: "strength" as const,
        muscleGroup: "Shoulders",
        secondaryMuscles: ["Triceps"],
        equipment: "Machine",
        movementType: "Press",
        laterality: "bilateral" as const,
        instructions: "Press the handles straight overhead without arching the back, control the descent.",
      },
      {
        name: "Lateral Raise",
        category: "accessory" as const,
        muscleGroup: "Shoulders",
        secondaryMuscles: ["Traps"],
        equipment: "Dumbbell",
        movementType: "Activation",
        laterality: "bilateral" as const,
        instructions: "Slight bend in the elbows, raise arms out to shoulder height, control the descent.",
      },
      {
        name: "Rear Delt Fly",
        category: "accessory" as const,
        muscleGroup: "Shoulders",
        secondaryMuscles: ["Back", "Traps"],
        equipment: "Dumbbell",
        movementType: "Activation",
        laterality: "bilateral" as const,
        instructions: "Hinge forward, raise arms out to the sides squeezing the shoulder blades, control the return.",
      },
      {
        name: "Diamond Push-Up",
        category: "accessory" as const,
        muscleGroup: "Triceps",
        secondaryMuscles: ["Chest", "Shoulders"],
        equipment: "Bodyweight",
        movementType: "Push",
        laterality: "bilateral" as const,
        instructions: "Hands together under the chest forming a diamond, lower with elbows close to the body, press back up.",
      },
      {
        name: "Pike Push-Up",
        category: "accessory" as const,
        muscleGroup: "Shoulders",
        secondaryMuscles: ["Triceps", "Chest"],
        equipment: "Bodyweight",
        movementType: "Push",
        laterality: "bilateral" as const,
        instructions: "Hips high in an inverted-V, lower the head toward the floor between the hands, press back up.",
      },
      {
        name: "T-Bar Row",
        category: "strength" as const,
        muscleGroup: "Back",
        secondaryMuscles: ["Lats", "Biceps", "Traps"],
        equipment: "Barbell",
        movementType: "Pull",
        laterality: "bilateral" as const,
        sports: ["Rowing"],
        instructions: "Chest over the bar, row to the sternum keeping the torso still, control the descent.",
      },
      {
        name: "Inverted Row",
        category: "accessory" as const,
        muscleGroup: "Back",
        secondaryMuscles: ["Lats", "Biceps", "Core"],
        equipment: "Bodyweight",
        movementType: "Pull",
        laterality: "bilateral" as const,
        instructions: "Body straight under a bar, pull the chest to the bar, control the descent.",
      },
      {
        name: "Straight-Arm Pulldown",
        category: "accessory" as const,
        muscleGroup: "Lats",
        secondaryMuscles: ["Core", "Triceps"],
        equipment: "Cable",
        movementType: "Pull",
        laterality: "bilateral" as const,
        instructions: "Arms straight, pull the bar down to the thighs using the lats, control the return.",
      },
      {
        name: "Rack Pull",
        category: "strength" as const,
        muscleGroup: "Back",
        secondaryMuscles: ["Hamstrings", "Glutes", "Traps", "Forearms"],
        equipment: "Barbell",
        movementType: "Hinge",
        laterality: "bilateral" as const,
        sports: ["Powerlifting"],
        instructions: "Bar set just below the knee in a rack, hinge and pull to full lockout, control the return.",
      },
      {
        name: "Deficit Deadlift",
        category: "strength" as const,
        muscleGroup: "Hamstrings",
        secondaryMuscles: ["Glutes", "Lower Back", "Traps", "Quads", "Core"],
        equipment: "Barbell",
        movementType: "Hinge",
        laterality: "bilateral" as const,
        sports: ["Powerlifting"],
        instructions: "Stand on a 1-2 inch platform to increase the pull's range of motion, keeping the same setup and bracing as a normal deadlift. Overloads the hardest part of the pull -- getting the bar moving off the floor -- for a lifter whose deadlift breaks down at the start rather than the lockout.",
      },
      {
        name: "Reverse-Grip Lat Pulldown",
        category: "accessory" as const,
        muscleGroup: "Lats",
        secondaryMuscles: ["Biceps", "Back"],
        equipment: "Cable",
        movementType: "Pull",
        laterality: "bilateral" as const,
        instructions: "Underhand grip, pull the bar to the upper chest, squeeze the lats, control the return.",
      },
      {
        name: "Meadows Row",
        category: "strength" as const,
        muscleGroup: "Back",
        secondaryMuscles: ["Lats", "Biceps", "Traps"],
        equipment: "Barbell",
        movementType: "Pull",
        laterality: "unilateral" as const,
        instructions: "One end of a landmine bar, row it to the hip from a bent-over stance, control the descent.",
      },
      {
        name: "Preacher Curl",
        category: "accessory" as const,
        muscleGroup: "Biceps",
        secondaryMuscles: ["Forearms"],
        equipment: "Barbell",
        movementType: "Pull",
        laterality: "bilateral" as const,
        instructions: "Arms braced on the pad, curl without letting the elbows lift, full stretch at the bottom.",
      },
      {
        name: "Concentration Curl",
        category: "accessory" as const,
        muscleGroup: "Biceps",
        secondaryMuscles: ["Forearms"],
        equipment: "Dumbbell",
        movementType: "Pull",
        laterality: "unilateral" as const,
        instructions: "Elbow braced against the inner thigh, curl slowly, squeeze at the top.",
      },
      {
        name: "Cable Curl",
        category: "accessory" as const,
        muscleGroup: "Biceps",
        secondaryMuscles: ["Forearms"],
        equipment: "Cable",
        movementType: "Pull",
        laterality: "bilateral" as const,
        instructions: "Elbows at your sides, curl the bar up under constant tension, control the descent.",
      },
      {
        name: "Zottman Curl",
        category: "accessory" as const,
        muscleGroup: "Biceps",
        secondaryMuscles: ["Forearms"],
        equipment: "Dumbbell",
        movementType: "Pull",
        laterality: "bilateral" as const,
        instructions: "Curl up with palms facing up, rotate palms down at the top, lower slowly for the forearm-focused negative.",
      },
      {
        name: "Skull Crusher",
        category: "accessory" as const,
        muscleGroup: "Triceps",
        equipment: "EZ-Bar",
        movementType: "Push",
        laterality: "bilateral" as const,
        instructions: "Lower the bar toward the forehead by bending only the elbows, press back to lockout.",
      },
      {
        name: "Overhead Tricep Extension",
        category: "accessory" as const,
        muscleGroup: "Triceps",
        equipment: "Dumbbell",
        movementType: "Push",
        laterality: "bilateral" as const,
        instructions: "One dumbbell overhead with both hands, lower behind the head bending only the elbows, press back up.",
      },
      {
        name: "Bench Dip",
        category: "accessory" as const,
        muscleGroup: "Triceps",
        secondaryMuscles: ["Chest", "Shoulders"],
        equipment: "Bodyweight",
        movementType: "Push",
        laterality: "bilateral" as const,
        instructions: "Hands on a bench behind you, lower hips toward the floor bending the elbows, press back up.",
      },
      {
        name: "Ab Wheel Rollout",
        category: "accessory" as const,
        muscleGroup: "Abs",
        secondaryMuscles: ["Core", "Lats", "Lower Back"],
        equipment: "Bodyweight",
        movementType: "Isometric",
        laterality: "bilateral" as const,
        instructions: "From kneeling, roll the wheel out as far as control allows keeping the spine neutral, pull back to start.",
      },
      {
        name: "V-Up",
        category: "accessory" as const,
        muscleGroup: "Abs",
        secondaryMuscles: ["Hip Flexors"],
        equipment: "Bodyweight",
        movementType: "Activation",
        laterality: "bilateral" as const,
        instructions: "Lying flat, simultaneously raise straight legs and torso to touch hands to feet, lower with control.",
      },
      {
        name: "Toes-to-Bar",
        category: "accessory" as const,
        muscleGroup: "Abs",
        secondaryMuscles: ["Hip Flexors", "Forearms", "Lats"],
        equipment: "Bodyweight",
        movementType: "Activation",
        laterality: "bilateral" as const,
        instructions: "Hanging from a bar, raise straight legs to touch the bar without swinging, lower with control.",
      },
      {
        name: "Mountain Climber",
        category: "conditioning" as const,
        muscleGroup: "Core",
        secondaryMuscles: ["Hip Flexors", "Shoulders"],
        equipment: "Bodyweight",
        movementType: "Activation",
        laterality: "bilateral" as const,
        instructions: "In a plank, drive knees toward the chest alternating quickly while keeping the hips level.",
      },
      {
        name: "Cable Woodchop",
        category: "accessory" as const,
        muscleGroup: "Obliques",
        secondaryMuscles: ["Core", "Shoulders"],
        equipment: "Cable",
        movementType: "Rotation",
        laterality: "unilateral" as const,
        instructions: "Cable set high, rotate and pull the handle down and across the body, control the return.",
      },
      {
        name: "Landmine Rotation",
        category: "accessory" as const,
        muscleGroup: "Obliques",
        secondaryMuscles: ["Core", "Shoulders"],
        equipment: "Barbell",
        movementType: "Rotation",
        laterality: "unilateral" as const,
        sports: ["Baseball", "Softball", "Golf", "Tennis", "Ice Hockey", "Boxing", "MMA"],
        instructions: "Hold the end of a landmine bar with both hands, rotate it side to side at hip height, control each swing.",
      },
      {
        name: "Weighted Plank",
        category: "accessory" as const,
        muscleGroup: "Core",
        secondaryMuscles: ["Abs", "Shoulders", "Glutes"],
        equipment: "Bodyweight",
        movementType: "Isometric",
        laterality: "bilateral" as const,
        instructions: "Plate on the upper back, hold a straight line from head to heels without letting the hips sag.",
      },
      {
        name: "Sled Push",
        category: "conditioning" as const,
        muscleGroup: "Quads",
        secondaryMuscles: ["Glutes", "Calves", "Core"],
        equipment: "Machine",
        movementType: "Push",
        laterality: "bilateral" as const,
        sports: ["Football", "Wrestling", "MMA", "Rugby"],
        instructions: "Low shin angle, drive through the balls of the feet with short powerful steps.",
      },
      {
        name: "Sled Drag",
        category: "conditioning" as const,
        muscleGroup: "Hamstrings",
        secondaryMuscles: ["Glutes", "Calves", "Core"],
        equipment: "Machine",
        movementType: "Carry",
        laterality: "bilateral" as const,
        sports: ["Football", "Wrestling", "MMA", "Rugby", "Rowing"],
        instructions: "Harness or rope attached to the sled, walk backward or forward driving through the legs.",
      },
      {
        name: "Battle Ropes",
        category: "conditioning" as const,
        muscleGroup: "Shoulders",
        secondaryMuscles: ["Core", "Forearms"],
        equipment: "Rope",
        movementType: "Activation",
        laterality: "bilateral" as const,
        sports: ["Wrestling", "MMA", "Boxing"],
        instructions: "Alternate slamming the ropes as hard as possible for the prescribed time, stay low in an athletic stance.",
      },
      {
        name: "Jump Rope",
        category: "conditioning" as const,
        muscleGroup: "Calves",
        secondaryMuscles: ["Shoulders", "Core"],
        equipment: "Jump Rope",
        movementType: "Activation",
        laterality: "bilateral" as const,
        instructions: "Small quick jumps on the balls of the feet, wrists doing the turning, stay relaxed.",
      },
      {
        name: "Shuttle Run",
        category: "conditioning" as const,
        muscleGroup: "Quads",
        secondaryMuscles: ["Hamstrings", "Calves", "Core"],
        equipment: "Bodyweight",
        movementType: "Activation",
        laterality: "bilateral" as const,
        instructions: "Sprint to each line and back at maximum effort, decelerate under control at each turn.",
      },
      {
        name: "Medicine Ball Slam",
        category: "conditioning" as const,
        muscleGroup: "Core",
        secondaryMuscles: ["Shoulders", "Lats"],
        equipment: "Medicine Ball",
        movementType: "Rotation",
        laterality: "bilateral" as const,
        sports: ["Baseball", "Softball", "Football", "Basketball", "Wrestling", "MMA", "Boxing", "Rugby"],
        instructions: "Raise the ball overhead and slam it down as hard as possible, catch the bounce and reset.",
      },
      {
        name: "Medicine Ball Rotational Throw",
        category: "conditioning" as const,
        muscleGroup: "Obliques",
        secondaryMuscles: ["Core", "Shoulders"],
        equipment: "Medicine Ball",
        movementType: "Rotation",
        laterality: "unilateral" as const,
        sports: ["Baseball", "Softball", "Golf", "Tennis", "Lacrosse", "Boxing", "MMA"],
        instructions: "Rotate away from a wall then explosively throw the ball into it, catch and repeat. Do the full set on one side, then turn around and do the same number on the other -- the prescription is per side.",
      },
      {
        name: "Medicine Ball Scoop Toss",
        category: "conditioning" as const,
        muscleGroup: "Hips",
        secondaryMuscles: ["Core", "Shoulders", "Glutes"],
        equipment: "Medicine Ball",
        movementType: "Rotation",
        laterality: "unilateral" as const,
        sports: ["Baseball", "Softball"],
        instructions: "Ball loaded at the back hip during your stride, then fire it into a wall or partner by sequencing hips before shoulders. Trains the hip-shoulder separation baseball hitting and throwing both rely on -- let the legs and hips start the throw, not the arms.",
      },
      {
        name: "Wall Ball",
        category: "conditioning" as const,
        muscleGroup: "Quads",
        secondaryMuscles: ["Glutes", "Shoulders", "Core"],
        equipment: "Medicine Ball",
        movementType: "Squat",
        laterality: "bilateral" as const,
        instructions: "Squat with the ball at the chest, stand and throw it to a target on the wall, catch and repeat.",
      },
      {
        name: "Depth Jump",
        category: "plyometric" as const,
        muscleGroup: "Quads",
        secondaryMuscles: ["Glutes", "Hamstrings", "Calves"],
        equipment: "Bodyweight",
        movementType: "Squat",
        laterality: "bilateral" as const,
        sports: ["Volleyball", "Basketball", "Track & Field"],
        instructions: "Step off a box, land softly, and immediately explode upward with minimal ground contact time.",
      },
      {
        name: "Approach Jump",
        category: "plyometric" as const,
        muscleGroup: "Quads",
        secondaryMuscles: ["Glutes", "Hamstrings", "Calves"],
        equipment: "Bodyweight",
        movementType: "Squat",
        laterality: "bilateral" as const,
        sports: ["Volleyball", "Basketball"],
        instructions: "A 3-step approach (step, step, plant both feet) into a max-effort two-foot vertical jump, swinging both arms hard. The volleyball/basketball attack-jump pattern -- score the approach speed and the plant, not just the jump.",
      },
      {
        name: "Tuck Jump",
        category: "plyometric" as const,
        muscleGroup: "Quads",
        secondaryMuscles: ["Core", "Hip Flexors", "Calves"],
        equipment: "Bodyweight",
        movementType: "Squat",
        laterality: "bilateral" as const,
        sports: ["Volleyball", "Basketball", "Track & Field"],
        instructions: "Jump straight up, drive both knees to the chest, and land soft with knees tracking over the toes before resetting. A landing-mechanics and reactive-power drill for jump-sport athletes -- prioritize a controlled landing over jump height.",
      },
      {
        name: "Lateral Bound",
        category: "plyometric" as const,
        muscleGroup: "Glutes",
        secondaryMuscles: ["Quads", "Adductors", "Calves"],
        equipment: "Bodyweight",
        movementType: "Lunge",
        laterality: "unilateral" as const,
        sports: ["Soccer", "Ice Hockey", "Basketball", "Football", "Tennis"],
        instructions: "Push explosively sideways off one leg, stick the landing on the other before bounding back.",
      },
      {
        name: "Skater Squat",
        category: "accessory" as const,
        muscleGroup: "Quads",
        secondaryMuscles: ["Glutes", "Hamstrings", "Ankle"],
        equipment: "Bodyweight",
        movementType: "Squat",
        laterality: "unilateral" as const,
        sports: ["Ice Hockey", "Basketball", "Soccer", "Skiing", "Snowboarding"],
        instructions: "Single-leg squat with the back leg trailing behind and across, touching the heel down lightly for balance. Builds the single-leg strength a skating stride depends on -- hold a wall or rail if balance is the limiter, not the leg strength.",
      },
      {
        name: "Pro Agility Shuttle",
        category: "conditioning" as const,
        muscleGroup: "Quads",
        secondaryMuscles: ["Glutes", "Hamstrings", "Calves", "Core"],
        equipment: "Bodyweight",
        movementType: "Lunge",
        laterality: "bilateral" as const,
        sports: ["Football", "Basketball", "Soccer", "Baseball", "Softball", "Lacrosse", "Badminton", "Rugby"],
        instructions: "The 5-10-5: start in the middle of three lines 5 yards apart, sprint 5 yards to one side and touch the line, change direction and sprint 10 yards to the far line and touch it, then sprint back 5 yards through the start. Score the cut, not just the sprint speed.",
      },
      {
        name: "Lateral Shuffle",
        category: "conditioning" as const,
        muscleGroup: "Glutes",
        secondaryMuscles: ["Quads", "Adductors", "Calves"],
        equipment: "Bodyweight",
        movementType: "Lunge",
        laterality: "bilateral" as const,
        sports: ["Basketball", "Soccer", "Football", "Ice Hockey", "Tennis", "Badminton"],
        instructions: "Low athletic stance, shuffle laterally without crossing your feet or letting your hips rise. Defensive-footwork conditioning -- stay low and reactive rather than covering ground fast and upright.",
      },
      {
        name: "A-Skip",
        category: "mobility" as const,
        muscleGroup: "Hip Flexors",
        secondaryMuscles: ["Glutes", "Calves"],
        equipment: "Bodyweight",
        movementType: "Mobility",
        laterality: "unilateral" as const,
        sports: ["Track & Field", "Football", "Soccer", "Basketball"],
        instructions: "Skip forward driving one knee up to hip height while the opposite arm swings, upright posture, quick ground contact. A sprint-mechanics drill for knee lift and posture, usually part of a speed-day warmup.",
      },
      {
        name: "B-Skip",
        category: "mobility" as const,
        muscleGroup: "Hamstrings",
        secondaryMuscles: ["Hip Flexors", "Glutes", "Calves"],
        equipment: "Bodyweight",
        movementType: "Mobility",
        laterality: "unilateral" as const,
        sports: ["Track & Field"],
        instructions: "Same drive as an A-Skip, but extend the lifted leg out before snapping it down and back underneath the hips, toe up. Teaches the active ground-strike sprinters need instead of reaching/overstriding.",
      },
      {
        name: "Wall Sprint Drill",
        category: "mobility" as const,
        muscleGroup: "Hip Flexors",
        secondaryMuscles: ["Quads", "Calves"],
        equipment: "Bodyweight",
        movementType: "Isometric",
        laterality: "unilateral" as const,
        sports: ["Track & Field", "Football", "Soccer", "Basketball"],
        instructions: "Lean into a wall at a steep forward angle, hands supporting at shoulder height, and cycle the legs through sprint drive mechanics without traveling forward. Teaches front-side mechanics and pushing back into the ground -- the acceleration-phase posture every field-sport sprint starts from.",
      },
      {
        name: "Neck Bridge",
        category: "mobility" as const,
        muscleGroup: "Neck",
        secondaryMuscles: ["Traps", "Lower Back"],
        equipment: "Bodyweight",
        movementType: "Isometric",
        laterality: "bilateral" as const,
        sports: ["Wrestling", "Football", "MMA", "Martial Arts", "Rugby"],
        instructions: "Supporting weight on the head and feet only, arch the back and hold, then rock gently forward and back. Builds the neck strength wrestling and football collisions demand -- start with short holds (20-30s) supported by the hands before removing hand support, and never load this with added weight until neck strength is well established.",
      },
      {
        name: "Sprawl",
        category: "conditioning" as const,
        muscleGroup: "Full Body",
        secondaryMuscles: ["Core", "Glutes", "Quads", "Shoulders"],
        equipment: "Bodyweight",
        movementType: "Hinge",
        laterality: "bilateral" as const,
        sports: ["Wrestling", "MMA", "Martial Arts"],
        instructions: "From standing, snap the hips back and drop the chest to the floor into a front-plank position, then explosively recover to standing. The core takedown-defense reaction in wrestling and MMA -- train it for speed off the hips, not just as a conditioning finisher.",
      },
      {
        name: "Bear Crawl",
        category: "conditioning" as const,
        muscleGroup: "Core",
        secondaryMuscles: ["Shoulders", "Quads", "Glutes"],
        equipment: "Bodyweight",
        movementType: "Carry",
        laterality: "bilateral" as const,
        sports: ["Wrestling", "MMA", "Martial Arts", "Football", "Rugby"],
        instructions: "Hands and feet on the floor, knees hovering just off the ground, crawl forward with opposite hand and foot moving together while keeping the hips level. Builds the ground-based scrambling strength grappling exchanges demand -- keep the hips down, don't let them pike up.",
      },
      {
        name: "Hollow Body Hold",
        category: "accessory" as const,
        muscleGroup: "Abs",
        secondaryMuscles: ["Hip Flexors", "Lower Back"],
        equipment: "Bodyweight",
        movementType: "Isometric",
        laterality: "bilateral" as const,
        sports: ["Gymnastics", "Cheerleading", "Volleyball", "Swimming", "Diving"],
        instructions: "Lying on your back, press the lower back into the floor and lift shoulders and legs a few inches off the ground, arms overhead. The foundational full-body tension position gymnastics and cheer skills are built on -- hold without letting the lower back arch off the floor.",
      },
      {
        name: "Power Clean",
        category: "olympic" as const,
        muscleGroup: "Full Body",
        secondaryMuscles: ["Quads", "Glutes", "Traps", "Back", "Core"],
        equipment: "Barbell",
        movementType: "Pull",
        laterality: "bilateral" as const,
        sports: ["Olympic Weightlifting", "Football", "Rugby"],
        instructions: "Pull the bar from the floor and receive it in a front-rack quarter squat, stand to finish.",
      },
      {
        name: "Turkish Get-Up",
        category: "strength" as const,
        muscleGroup: "Core",
        secondaryMuscles: ["Shoulders", "Glutes", "Quads"],
        equipment: "Kettlebell",
        movementType: "Isometric",
        laterality: "unilateral" as const,
        sports: ["Wrestling", "MMA", "Martial Arts"],
        instructions: "From lying to standing while keeping a weight locked out overhead the entire time, reverse to return to the floor.",
      },
    ];
    for (const ex of seedExercises) {
      if (existingExerciseNames.has(ex.name)) continue;
      const row = await storage.createExercise(libraryOwner.id, {
        ...ex,
        videoUrl: videoSearchUrl(ex.name),
      });
      exerciseMap[ex.name] = row.id;
    }

    // Combination/complex exercises -- two (or three) movement patterns
    // chained into one continuous rep (a lower-body pattern feeding
    // straight into an upper-body one, e.g. a step-up into a shoulder
    // press) rather than one pattern loaded heavy. These exist for a
    // genuinely different goal than the rest of the library: a time-
    // crunched general-fitness client (a "weekend warrior," a parent, a
    // busy professional) who wants to work as many muscle groups as
    // possible per minute and keep their heart rate elevated throughout a
    // session, not chase a max on any single lift. See
    // COMBINATION_EXERCISE_TRAINING_PRINCIPLES below for how the AI is
    // taught to tell these apart from compound and isolation work and when
    // to actually reach for them. movementType "Combination" (added
    // alongside the rest of MOVEMENT_TYPES in exercise-taxonomy.ts) is
    // what makes these filterable/queryable as their own category instead
    // of just living inside "conditioning" undifferentiated from a sled
    // push or a rowing interval; muscleGroup "Full Body" here (rather than
    // one specific group) is what makes the bodyRegion backfill below tag
    // them "Full Body" too, since a chained exercise doesn't have a single
    // primary region the way an isolated lift does.
    const combinationExercises = [
      {
        name: "Goblet Squat to Overhead Press",
        category: "conditioning" as const,
        muscleGroup: "Full Body",
        secondaryMuscles: ["Quads", "Glutes", "Shoulders", "Core"],
        equipment: "Dumbbell",
        movementType: "Combination",
        laterality: "bilateral" as const,
        instructions: "Hold one dumbbell goblet-style at the chest, squat to depth, then press it overhead as you stand. Pairs a lower-body pattern with a shoulder press in one continuous rep -- a time-efficient way to keep the heart rate up in a circuit rather than a max-load lower-body lift, since the lighter of the two patterns caps how much weight the whole movement can use.",
      },
      {
        name: "Squat to Bicep Curl",
        category: "conditioning" as const,
        muscleGroup: "Full Body",
        secondaryMuscles: ["Quads", "Glutes", "Biceps", "Core"],
        equipment: "Dumbbell",
        movementType: "Combination",
        laterality: "bilateral" as const,
        instructions: "Squat to depth holding a dumbbell in each hand, then curl both as you stand back up. Good for a general-fitness circuit that wants continuous full-body movement -- not for building a heavy squat or a heavy curl, since the load has to stay light enough for the curl the whole set.",
      },
      {
        name: "Squat to Upright Row",
        category: "conditioning" as const,
        muscleGroup: "Full Body",
        secondaryMuscles: ["Quads", "Glutes", "Shoulders", "Traps"],
        equipment: "Dumbbell",
        movementType: "Combination",
        laterality: "bilateral" as const,
        instructions: "Squat to depth, then as you stand pull both dumbbells straight up along the body to chest height, elbows leading. Chains a lower-body pattern into a shoulder/trap pull for a time-efficient circuit exercise.",
      },
      {
        name: "Sumo Squat to Overhead Press",
        category: "conditioning" as const,
        muscleGroup: "Full Body",
        secondaryMuscles: ["Glutes", "Adductors", "Quads", "Shoulders"],
        equipment: "Kettlebell",
        movementType: "Combination",
        laterality: "bilateral" as const,
        instructions: "Wide stance, toes out, squat holding one kettlebell at the chest, then press it overhead as you stand. The wide stance shifts more emphasis to the inner thigh/glutes than a standard squat while still pairing it with a press for full-body, elevated-heart-rate work.",
      },
      {
        name: "Squat to Front Raise",
        category: "conditioning" as const,
        muscleGroup: "Full Body",
        secondaryMuscles: ["Quads", "Glutes", "Shoulders", "Core"],
        equipment: "Dumbbell",
        movementType: "Combination",
        laterality: "bilateral" as const,
        instructions: "Squat to depth, then as you stand raise both dumbbells straight out in front to shoulder height. Front delts are a small muscle group, so this stays light -- the point is continuous full-body movement for a circuit, not loading either half of the pair heavy.",
      },
      {
        name: "Dumbbell Thruster",
        category: "conditioning" as const,
        muscleGroup: "Full Body",
        secondaryMuscles: ["Quads", "Glutes", "Shoulders", "Core"],
        equipment: "Dumbbell",
        movementType: "Combination",
        laterality: "bilateral" as const,
        instructions: "Squat to depth with a dumbbell in each hand at shoulder height, then drive up explosively and press both overhead using the momentum from the stand. The classic squat-to-press combination -- widely used in circuit and conditioning formats specifically because it's demanding on the heart rate without needing much load.",
      },
      {
        name: "Barbell Thruster",
        category: "conditioning" as const,
        muscleGroup: "Full Body",
        secondaryMuscles: ["Quads", "Glutes", "Shoulders", "Core"],
        equipment: "Barbell",
        movementType: "Combination",
        laterality: "bilateral" as const,
        instructions: "Front squat to depth, then drive up and press the bar overhead in one continuous motion. Same combined pattern as the dumbbell version, at a heavier relative load thanks to the two-handed bar -- still governed by the shoulder press's lower ceiling, not the squat's.",
      },
      {
        name: "Goblet Squat to Hammer Curl",
        category: "conditioning" as const,
        muscleGroup: "Full Body",
        secondaryMuscles: ["Quads", "Glutes", "Biceps", "Forearms", "Core"],
        equipment: "Dumbbell",
        movementType: "Combination",
        laterality: "bilateral" as const,
        instructions: "Hold two dumbbells at the sides, squat to depth, then curl both with a neutral (hammer) grip as you stand. Neutral grip shifts some emphasis to the forearms alongside the biceps while keeping the same time-efficient full-body pairing.",
      },
      {
        name: "Reverse Lunge to Bicep Curl",
        category: "conditioning" as const,
        muscleGroup: "Full Body",
        secondaryMuscles: ["Quads", "Glutes", "Biceps", "Core"],
        equipment: "Dumbbell",
        movementType: "Combination",
        laterality: "unilateral" as const,
        instructions: "Step back into a reverse lunge, and as you drive back up to standing, curl both dumbbells. A single-leg pattern also challenges balance/stability on top of the combined muscle groups -- good for general-fitness circuits, not for loading either the lunge or the curl heavy.",
      },
      {
        name: "Reverse Lunge to Overhead Press",
        category: "conditioning" as const,
        muscleGroup: "Full Body",
        secondaryMuscles: ["Quads", "Glutes", "Shoulders", "Core"],
        equipment: "Dumbbell",
        movementType: "Combination",
        laterality: "unilateral" as const,
        instructions: "Step back into a reverse lunge, then press both dumbbells overhead as you return to standing. Pairs a single-leg pattern with a shoulder press -- the balance demand of the lunge is as much of the training effect here as the muscles worked.",
      },
      {
        name: "Walking Lunge with Bicep Curl",
        category: "conditioning" as const,
        muscleGroup: "Full Body",
        secondaryMuscles: ["Quads", "Glutes", "Biceps", "Core"],
        equipment: "Dumbbell",
        movementType: "Combination",
        laterality: "unilateral" as const,
        instructions: "Curl both dumbbells at the top of each lunge step as you travel forward. Continuous forward movement plus an upper-body pattern on every rep makes this a staple for a moving, heart-rate-elevating circuit station rather than a stationary strength exercise.",
      },
      {
        name: "Walking Lunge with Overhead Press",
        category: "conditioning" as const,
        muscleGroup: "Full Body",
        secondaryMuscles: ["Quads", "Glutes", "Shoulders", "Core"],
        equipment: "Dumbbell",
        movementType: "Combination",
        laterality: "unilateral" as const,
        instructions: "Press both dumbbells overhead at the top of each lunge step as you travel forward. Same traveling-lunge conditioning value as the curl variant, with a pressing pattern instead of a pull.",
      },
      {
        name: "Curtsy Lunge with Lateral Raise",
        category: "conditioning" as const,
        muscleGroup: "Full Body",
        secondaryMuscles: ["Glutes", "Adductors", "Shoulders", "Core"],
        equipment: "Dumbbell",
        movementType: "Combination",
        laterality: "unilateral" as const,
        instructions: "Step one leg diagonally behind the other into a curtsy lunge, and as you stand raise both dumbbells out to the sides. The diagonal step hits the glute medius/adductors differently than a straight reverse lunge, paired here with a shoulder raise for a full-body circuit movement.",
      },
      {
        name: "Lateral Lunge with Overhead Press",
        category: "conditioning" as const,
        muscleGroup: "Full Body",
        secondaryMuscles: ["Glutes", "Adductors", "Quads", "Shoulders"],
        equipment: "Dumbbell",
        movementType: "Combination",
        laterality: "unilateral" as const,
        instructions: "Step out to the side into a lateral lunge, and as you push back to center press both dumbbells overhead. The side-to-side lower-body pattern trains a plane a straight lunge or squat doesn't, chained into an overhead press for the same time-efficient full-body effect.",
      },
      {
        name: "Reverse Lunge with Front Raise",
        category: "conditioning" as const,
        muscleGroup: "Full Body",
        secondaryMuscles: ["Quads", "Glutes", "Shoulders", "Core"],
        equipment: "Dumbbell",
        movementType: "Combination",
        laterality: "unilateral" as const,
        instructions: "Step back into a reverse lunge, and as you return to standing raise both dumbbells straight out in front to shoulder height. Keep the load light -- the front raise is the limiting factor for how much weight the whole movement can use.",
      },
      {
        name: "Reverse Lunge with Tricep Kickback",
        category: "conditioning" as const,
        muscleGroup: "Full Body",
        secondaryMuscles: ["Quads", "Glutes", "Triceps", "Core"],
        equipment: "Dumbbell",
        movementType: "Combination",
        laterality: "unilateral" as const,
        instructions: "Hinge slightly forward with elbows pinned back, step into a reverse lunge, and extend both forearms back into a kickback at the top of the step. Pairs a lower-body pattern with a small, isolated triceps movement -- one of the lighter-load combinations in this group.",
      },
      {
        name: "Split Squat with Hammer Curl",
        category: "conditioning" as const,
        muscleGroup: "Full Body",
        secondaryMuscles: ["Quads", "Glutes", "Biceps", "Forearms"],
        equipment: "Dumbbell",
        movementType: "Combination",
        laterality: "unilateral" as const,
        instructions: "From a static split stance, lower into a lunge and curl both dumbbells with a neutral grip as you rise. The rear-foot-elevated or flat-footed split stance holds the lower body in one spot rather than stepping, so this reads as more of a controlled single-leg strength movement than the traveling lunge variants above, still chained to an upper-body pull.",
      },
      {
        name: "Walking Lunge with Overhead Tricep Extension",
        category: "conditioning" as const,
        muscleGroup: "Full Body",
        secondaryMuscles: ["Quads", "Glutes", "Triceps", "Core"],
        equipment: "Dumbbell",
        movementType: "Combination",
        laterality: "unilateral" as const,
        instructions: "Hold one dumbbell overhead with both hands, and extend it behind the head into a tricep extension at the top of each traveling lunge step. A balance-demanding combination -- the overhead load and the single-leg step both challenge stability at once.",
      },
      {
        name: "Reverse Lunge with Torso Rotation",
        category: "conditioning" as const,
        muscleGroup: "Full Body",
        secondaryMuscles: ["Quads", "Glutes", "Obliques", "Core"],
        equipment: "Dumbbell",
        movementType: "Combination",
        laterality: "unilateral" as const,
        instructions: "Hold one dumbbell or medicine ball at the chest, step back into a reverse lunge, and rotate the torso toward the front leg at the bottom of the step. Pairs a lower-body pattern with rotational core work instead of an arm pattern -- a good substitute in this family for a client whose goal is core/rotational control rather than arm work.",
      },
      {
        name: "Step-Up to Shoulder Press",
        category: "conditioning" as const,
        muscleGroup: "Full Body",
        secondaryMuscles: ["Quads", "Glutes", "Hamstrings", "Shoulders"],
        equipment: "Dumbbell",
        movementType: "Combination",
        laterality: "unilateral" as const,
        instructions: "Drive through the lead heel to step up onto a box, pressing both dumbbells overhead as you reach the top; step down with control. One of the most common combination-exercise pairings for a time-efficient circuit -- a full step-up drive plus a full shoulder press in one rep, without needing max load on either.",
      },
      {
        name: "Step-Up with Bicep Curl",
        category: "conditioning" as const,
        muscleGroup: "Full Body",
        secondaryMuscles: ["Quads", "Glutes", "Hamstrings", "Biceps"],
        equipment: "Dumbbell",
        movementType: "Combination",
        laterality: "unilateral" as const,
        instructions: "Step up onto a box, curling both dumbbells as you reach the top; step down with control. Same time-efficient logic as the step-up-to-press variant, with a curl instead of a press.",
      },
      {
        name: "Step-Up with Lateral Raise",
        category: "conditioning" as const,
        muscleGroup: "Full Body",
        secondaryMuscles: ["Quads", "Glutes", "Hamstrings", "Shoulders"],
        equipment: "Dumbbell",
        movementType: "Combination",
        laterality: "unilateral" as const,
        instructions: "Step up onto a box, raising both dumbbells out to the sides as you reach the top; step down with control. Lateral raise is a small-muscle movement, so keep the load light -- it's the limiting factor for the whole pairing.",
      },
      {
        name: "Step-Up with Front Raise",
        category: "conditioning" as const,
        muscleGroup: "Full Body",
        secondaryMuscles: ["Quads", "Glutes", "Hamstrings", "Shoulders"],
        equipment: "Dumbbell",
        movementType: "Combination",
        laterality: "unilateral" as const,
        instructions: "Step up onto a box, raising both dumbbells out in front to shoulder height as you reach the top; step down with control. Same pairing logic as the lateral-raise variant, targeting the front delts instead of the side delts.",
      },
      {
        name: "Step-Up with Hammer Curl",
        category: "conditioning" as const,
        muscleGroup: "Full Body",
        secondaryMuscles: ["Quads", "Glutes", "Hamstrings", "Biceps", "Forearms"],
        equipment: "Dumbbell",
        movementType: "Combination",
        laterality: "unilateral" as const,
        instructions: "Step up onto a box, curling both dumbbells with a neutral grip as you reach the top; step down with control. Neutral grip adds forearm involvement to the standard step-up-plus-curl pairing.",
      },
      {
        name: "Step-Up to Push Press",
        category: "conditioning" as const,
        muscleGroup: "Full Body",
        secondaryMuscles: ["Quads", "Glutes", "Hamstrings", "Shoulders"],
        equipment: "Dumbbell",
        movementType: "Combination",
        laterality: "unilateral" as const,
        instructions: "Step up onto a box, using the drive out of the top of the step to help press both dumbbells overhead; step down with control. The leg drive assisting the press lets this move slightly more load than a strict step-up-to-shoulder-press, while staying in the same combination family.",
      },
      {
        name: "Deadlift to Upright Row",
        category: "conditioning" as const,
        muscleGroup: "Full Body",
        secondaryMuscles: ["Hamstrings", "Glutes", "Lower Back", "Shoulders", "Traps"],
        equipment: "Dumbbell",
        movementType: "Combination",
        laterality: "bilateral" as const,
        instructions: "Hinge to pick up both dumbbells, and as you stand pull them straight up the body to chest height, elbows leading. Pairs a hip-hinge pattern with a shoulder/trap pull -- keep the load moderate since the upright row is the more load-limited half of the pair.",
      },
      {
        name: "Deadlift to Bent-Over Row",
        category: "conditioning" as const,
        muscleGroup: "Full Body",
        secondaryMuscles: ["Hamstrings", "Glutes", "Lower Back", "Back", "Lats"],
        equipment: "Barbell",
        movementType: "Combination",
        laterality: "bilateral" as const,
        instructions: "Deadlift the bar to standing, then hinge back forward into a bent-over row before standing tall again. Two hinge-adjacent patterns chained together -- a genuinely demanding combination that still trains as circuit/conditioning work at the loads it's typically used with, not a max-effort deadlift.",
      },
      {
        name: "Single-Leg RDL to Row",
        category: "conditioning" as const,
        muscleGroup: "Full Body",
        secondaryMuscles: ["Hamstrings", "Glutes", "Back", "Core"],
        equipment: "Dumbbell",
        movementType: "Combination",
        laterality: "unilateral" as const,
        instructions: "Balance on one leg, hinge forward until the torso is roughly parallel to the floor, and row the dumbbell to the ribs before standing back up. Combines a single-leg balance/hinge pattern with a back row -- a demanding stability challenge on top of the two muscle groups worked.",
      },
      {
        name: "Romanian Deadlift to Bicep Curl",
        category: "conditioning" as const,
        muscleGroup: "Full Body",
        secondaryMuscles: ["Hamstrings", "Glutes", "Biceps"],
        equipment: "Dumbbell",
        movementType: "Combination",
        laterality: "bilateral" as const,
        instructions: "Hinge at the hips keeping a soft knee bend, lower both dumbbells along the legs, then stand and curl at the top. A hamstring-dominant hinge paired with an arm pattern -- useful when a circuit wants hamstring work but a straight RDL alone would leave the block feeling too load-focused for the setting.",
      },
      {
        name: "Sumo Deadlift High Pull",
        category: "conditioning" as const,
        muscleGroup: "Full Body",
        secondaryMuscles: ["Glutes", "Adductors", "Hamstrings", "Shoulders", "Traps"],
        equipment: "Kettlebell",
        movementType: "Combination",
        laterality: "bilateral" as const,
        instructions: "Wide stance, hinge to grip the kettlebell between the feet, then stand explosively and pull it up along the body to chin height, elbows out. A classic conditioning-format staple precisely because it links a wide-stance hip hinge to an explosive upper-body pull in one continuous, heart-rate-driving motion.",
      },
      {
        name: "Kettlebell Swing to Goblet Squat",
        category: "conditioning" as const,
        muscleGroup: "Full Body",
        secondaryMuscles: ["Glutes", "Hamstrings", "Quads", "Core"],
        equipment: "Kettlebell",
        movementType: "Combination",
        laterality: "bilateral" as const,
        instructions: "Perform one kettlebell swing, then on the backswing catch it at the chest and drop straight into a goblet squat before standing back to the next swing. Links the ballistic hip-snap of the swing with the controlled squat pattern -- a genuinely different training stimulus (explosive then controlled) in the same rep, well suited to a conditioning-format circuit.",
      },
      {
        name: "Kettlebell Clean to Press",
        category: "conditioning" as const,
        muscleGroup: "Full Body",
        secondaryMuscles: ["Glutes", "Hamstrings", "Shoulders", "Core"],
        equipment: "Kettlebell",
        movementType: "Combination",
        laterality: "unilateral" as const,
        instructions: "Hike the kettlebell back, then explosively clean it to the rack position at the shoulder, and press it overhead. More technical than most exercises in this family -- worth coaching the clean's catch position separately before combining it with the press, same as any other technical pull.",
      },
      {
        name: "Push-Up to Renegade Row",
        category: "conditioning" as const,
        muscleGroup: "Full Body",
        secondaryMuscles: ["Chest", "Shoulders", "Back", "Core"],
        equipment: "Dumbbell",
        movementType: "Combination",
        laterality: "bilateral" as const,
        instructions: "From a plank with hands on dumbbells, perform a push-up, then row one dumbbell to the ribs and the other on the next rep, bracing the core to resist rotating. Combines a horizontal push with an anti-rotation row -- the core stability demand is as much the point as the chest and back muscles worked.",
      },
      {
        name: "Push-Up to Shoulder Tap",
        category: "conditioning" as const,
        muscleGroup: "Full Body",
        secondaryMuscles: ["Chest", "Shoulders", "Core", "Obliques"],
        equipment: "Bodyweight",
        movementType: "Combination",
        laterality: "bilateral" as const,
        instructions: "Perform a push-up, then from the top of a plank tap one hand to the opposite shoulder without letting the hips rotate, alternating sides. A no-equipment combination that pairs a push pattern with anti-rotation core control -- easy to scale down to knees for a true beginner.",
      },
      {
        name: "Bear Crawl to Push-Up",
        category: "conditioning" as const,
        muscleGroup: "Full Body",
        secondaryMuscles: ["Chest", "Shoulders", "Core", "Quads"],
        equipment: "Bodyweight",
        movementType: "Combination",
        laterality: "bilateral" as const,
        instructions: "Crawl forward a set distance in a bear-crawl position, then drop to a push-up at the end before crawling back. Pairs continuous full-body crawling (shoulders, core, and legs all loaded at once) with a push pattern -- a genuinely high-heart-rate combination even with zero equipment.",
      },
      {
        name: "Burpee to Overhead Press",
        category: "conditioning" as const,
        muscleGroup: "Full Body",
        secondaryMuscles: ["Chest", "Quads", "Glutes", "Shoulders", "Core"],
        equipment: "Dumbbell",
        movementType: "Combination",
        laterality: "bilateral" as const,
        instructions: "Perform a burpee, and on standing at the top press both dumbbells overhead instead of just a jump. Adds a pressing pattern onto an already full-body movement -- one of the more demanding conditioning combinations in this group, so scale volume down before scaling load up.",
      },
      {
        name: "Burpee with Broad Jump",
        category: "conditioning" as const,
        muscleGroup: "Full Body",
        secondaryMuscles: ["Chest", "Quads", "Glutes", "Calves", "Core"],
        equipment: "Bodyweight",
        movementType: "Combination",
        laterality: "bilateral" as const,
        instructions: "Perform a burpee, and instead of a vertical jump at the top, jump forward for distance before turning around to repeat. Combines a full-body conditioning movement with an explosive horizontal jump -- needs enough space to travel, unlike a standard burpee done in place.",
      },
      {
        name: "Man Maker",
        category: "conditioning" as const,
        muscleGroup: "Full Body",
        secondaryMuscles: ["Chest", "Back", "Shoulders", "Quads", "Glutes", "Core"],
        equipment: "Dumbbell",
        movementType: "Combination",
        laterality: "bilateral" as const,
        instructions: "From a plank with hands on dumbbells: row each arm once, perform a push-up, jump the feet up outside the hands, stand and curl the dumbbells to the shoulders, then press overhead. The most complete combination exercise in this library -- five distinct patterns in one rep -- so it's built entirely for conditioning-format work; nobody should be chasing a load PR on this.",
      },
      {
        name: "Squat with Woodchopper",
        category: "conditioning" as const,
        muscleGroup: "Full Body",
        secondaryMuscles: ["Quads", "Glutes", "Obliques", "Core"],
        equipment: "Dumbbell",
        movementType: "Combination",
        laterality: "bilateral" as const,
        instructions: "Squat to depth holding one dumbbell with both hands at one hip, then as you stand rotate the weight diagonally up and across to the opposite shoulder. Trades an arm pattern for rotational core work while keeping the same lower-body/upper-body combination structure as the rest of this family.",
      },
      {
        name: "Lunge with Woodchopper",
        category: "conditioning" as const,
        muscleGroup: "Full Body",
        secondaryMuscles: ["Quads", "Glutes", "Obliques", "Core"],
        equipment: "Dumbbell",
        movementType: "Combination",
        laterality: "unilateral" as const,
        instructions: "Step into a reverse lunge holding one dumbbell at the hip, and as you drive back up rotate it diagonally across the body to the opposite shoulder. Same rotational-core pairing as the squat version, on a single-leg base for an added balance challenge.",
      },
      {
        name: "Step-Up with Woodchopper",
        category: "conditioning" as const,
        muscleGroup: "Full Body",
        secondaryMuscles: ["Quads", "Glutes", "Obliques", "Core"],
        equipment: "Dumbbell",
        movementType: "Combination",
        laterality: "unilateral" as const,
        instructions: "Step up onto a box holding one dumbbell at the hip, rotating it diagonally up and across to the opposite shoulder as you reach the top. Rounds out the woodchopper family with the step-up's added balance/stability demand.",
      },
      {
        name: "Squat to Push Press",
        category: "conditioning" as const,
        muscleGroup: "Full Body",
        secondaryMuscles: ["Quads", "Glutes", "Shoulders", "Core"],
        equipment: "Dumbbell",
        movementType: "Combination",
        laterality: "bilateral" as const,
        instructions: "Squat to depth, then use the drive out of the bottom to help press both dumbbells overhead. Nearly identical to a thruster, named separately since some coaches distinguish the deliberate two-part tempo (a controlled squat, then a driven press) from the thruster's more continuous single motion -- either name points at the same combined pattern.",
      },
      {
        name: "Lateral Lunge with Bicep Curl",
        category: "conditioning" as const,
        muscleGroup: "Full Body",
        secondaryMuscles: ["Glutes", "Adductors", "Quads", "Biceps"],
        equipment: "Dumbbell",
        movementType: "Combination",
        laterality: "unilateral" as const,
        instructions: "Step out to the side into a lateral lunge, and as you push back to center curl both dumbbells. A side-to-side lower-body pattern paired with an arm curl for the same time-efficient full-body effect as the rest of the lunge combinations.",
      },
      {
        name: "Curtsy Lunge with Bicep Curl",
        category: "conditioning" as const,
        muscleGroup: "Full Body",
        secondaryMuscles: ["Glutes", "Adductors", "Biceps"],
        equipment: "Dumbbell",
        movementType: "Combination",
        laterality: "unilateral" as const,
        instructions: "Step one leg diagonally behind the other into a curtsy lunge, curling both dumbbells as you stand back up. Combines the curtsy lunge's glute-medius emphasis with a curl instead of a raise or press.",
      },
      {
        name: "Deadlift to Hammer Curl",
        category: "conditioning" as const,
        muscleGroup: "Full Body",
        secondaryMuscles: ["Hamstrings", "Glutes", "Lower Back", "Biceps", "Forearms"],
        equipment: "Dumbbell",
        movementType: "Combination",
        laterality: "bilateral" as const,
        instructions: "Hinge to pick up both dumbbells, and curl them with a neutral grip as you stand to finish. Same hip-hinge-plus-arm-pattern logic as the other deadlift combinations, with a neutral grip adding forearm work.",
      },
      {
        name: "Suitcase Deadlift to Row",
        category: "conditioning" as const,
        muscleGroup: "Full Body",
        secondaryMuscles: ["Hamstrings", "Glutes", "Obliques", "Back", "Core"],
        equipment: "Dumbbell",
        movementType: "Combination",
        laterality: "unilateral" as const,
        instructions: "Deadlift a single dumbbell held at one side like a suitcase, then row it to the ribs before lowering back to the floor for the next rep. The offset, one-sided load makes the core work anti-laterally the whole set -- a different core demand than the bilateral deadlift-row variants above.",
      },
      {
        name: "Goblet Squat with Front Raise",
        category: "conditioning" as const,
        muscleGroup: "Full Body",
        secondaryMuscles: ["Quads", "Glutes", "Shoulders", "Core"],
        equipment: "Dumbbell",
        movementType: "Combination",
        laterality: "bilateral" as const,
        instructions: "Hold one dumbbell goblet-style, squat to depth, then switch to a two-handed front raise to shoulder height as you stand. An easy entry-level combination -- the goblet hold itself already reinforces upright torso position for a beginner before the raise is added.",
      },
      {
        name: "Box Step-Up with Overhead Tricep Extension",
        category: "conditioning" as const,
        muscleGroup: "Full Body",
        secondaryMuscles: ["Quads", "Glutes", "Hamstrings", "Triceps"],
        equipment: "Dumbbell",
        movementType: "Combination",
        laterality: "unilateral" as const,
        instructions: "Step up onto a box holding one dumbbell overhead with both hands, extending it into a tricep extension as you reach the top; step down with control. Combines the step-up's balance demand with an overhead triceps movement rather than a curl or press.",
      },
      {
        name: "Reverse Lunge to Bicep Curl to Press",
        category: "conditioning" as const,
        muscleGroup: "Full Body",
        secondaryMuscles: ["Quads", "Glutes", "Biceps", "Shoulders", "Core"],
        equipment: "Dumbbell",
        movementType: "Combination",
        laterality: "unilateral" as const,
        instructions: "Step back into a reverse lunge; as you stand, curl both dumbbells to the shoulders, then press them overhead. A three-part combination (lunge, curl, press) rather than two -- one of the more complete single-rep circuits in this library, and a good example for the AI of how far a combination exercise can be chained before it becomes its own mini-circuit.",
      },
      {
        name: "Squat to Bicep Curl to Press",
        category: "conditioning" as const,
        muscleGroup: "Full Body",
        secondaryMuscles: ["Quads", "Glutes", "Biceps", "Shoulders", "Core"],
        equipment: "Dumbbell",
        movementType: "Combination",
        laterality: "bilateral" as const,
        instructions: "Squat to depth; as you stand, curl both dumbbells to the shoulders, then press them overhead. The bilateral version of the three-part lunge/curl/press combination above -- three patterns chained into one rep, built for a conditioning circuit rather than any single strength number.",
      },
    ];
    for (const ex of combinationExercises) {
      if (existingExerciseNames.has(ex.name)) continue;
      const row = await storage.createExercise(libraryOwner.id, {
        ...ex,
        videoUrl: videoSearchUrl(ex.name),
      });
      exerciseMap[ex.name] = row.id;
    }

    // 231 -> ~413 library expansion: real gaps in each existing category
    // bucket (more equipment/single-joint variants of patterns already in
    // the library), not new movement patterns -- see the exercise-family.ts
    // comment on why that matters for the accordion picker's Combination
    // bucket specifically staying a real, distinct count rather than 0.
    const expansionExercises = [
      // -- Strength: squat variants --
      { name: "Zercher Squat", category: "strength" as const, muscleGroup: "Quads", secondaryMuscles: ["Glutes", "Core", "Back"], equipment: "Barbell", movementType: "Squat", laterality: "bilateral" as const, instructions: "Bar cradled in the crooks of the elbows, squat to depth keeping the torso upright against the front-loaded bar." },
      { name: "Safety Bar Squat", category: "strength" as const, muscleGroup: "Quads", secondaryMuscles: ["Glutes", "Hamstrings", "Core"], equipment: "Barbell", movementType: "Squat", laterality: "bilateral" as const, instructions: "Cambered safety-squat bar shifts load slightly forward and frees the hands -- squat to depth as with a back squat." },
      { name: "Pin Squat", category: "strength" as const, muscleGroup: "Quads", secondaryMuscles: ["Glutes", "Hamstrings"], equipment: "Barbell", movementType: "Squat", laterality: "bilateral" as const, instructions: "Squat down onto safety pins set at a fixed depth, pause fully dead on the pins to kill the stretch reflex, then drive up from a full stop." },
      { name: "Pause Back Squat", category: "strength" as const, muscleGroup: "Quads", secondaryMuscles: ["Glutes", "Hamstrings", "Core"], equipment: "Barbell", movementType: "Squat", laterality: "bilateral" as const, instructions: "Squat to depth and hold 2-3 seconds at the bottom before driving up -- removes the stretch reflex and exposes a weak bottom position." },
      { name: "Pause Front Squat", category: "strength" as const, muscleGroup: "Quads", secondaryMuscles: ["Glutes", "Core"], equipment: "Barbell", movementType: "Squat", laterality: "bilateral" as const, instructions: "Front-rack squat to depth, hold 2-3 seconds at the bottom keeping the elbows up and torso vertical, then stand." },
      { name: "Trap Bar Squat", category: "strength" as const, muscleGroup: "Quads", secondaryMuscles: ["Glutes", "Hamstrings"], equipment: "Trap Bar", movementType: "Squat", laterality: "bilateral" as const, instructions: "Stand inside the trap bar, squat to depth -- the neutral grip and centered load make this the easiest bar-loaded squat pattern to teach." },
      { name: "Belt Squat", category: "strength" as const, muscleGroup: "Quads", secondaryMuscles: ["Glutes", "Hamstrings"], equipment: "Machine", movementType: "Squat", laterality: "bilateral" as const, instructions: "Load hangs from a belt at the hips, not the spine -- squat to depth with zero axial spinal load, useful around a back that needs a break from bar loading." },
      { name: "Cambered Bar Squat", category: "strength" as const, muscleGroup: "Quads", secondaryMuscles: ["Glutes", "Hamstrings", "Core"], equipment: "Barbell", movementType: "Squat", laterality: "bilateral" as const, instructions: "The camber's whip adds an unstable, oscillating load through the squat -- same depth and cues as a back squat, more total-body bracing demand." },
      { name: "Landmine Squat", category: "strength" as const, muscleGroup: "Quads", secondaryMuscles: ["Glutes", "Core"], equipment: "Landmine", movementType: "Squat", laterality: "bilateral" as const, instructions: "Hold the landmine sleeve at the chest with both hands, squat to depth -- the arcing bar path is an easy first loaded squat for a beginner." },
      // -- Strength: hinge variants --
      { name: "Snatch-Grip Deadlift", category: "strength" as const, muscleGroup: "Hamstrings", secondaryMuscles: ["Glutes", "Back", "Traps"], equipment: "Barbell", movementType: "Hinge", laterality: "bilateral" as const, sports: ["Olympic Weightlifting"], instructions: "Wide snatch-width grip increases range of motion and back/trap demand -- pull from the floor keeping the bar close, hips and shoulders rising together." },
      { name: "Stiff-Leg Deadlift", category: "strength" as const, muscleGroup: "Hamstrings", secondaryMuscles: ["Glutes", "Lower Back"], equipment: "Barbell", movementType: "Hinge", laterality: "bilateral" as const, instructions: "Knees stay nearly locked throughout -- hinge at the hips only, lowering the bar along the shins until a deep hamstring stretch is reached." },
      { name: "Block Pull", category: "strength" as const, muscleGroup: "Hamstrings", secondaryMuscles: ["Glutes", "Back", "Traps"], equipment: "Barbell", movementType: "Hinge", laterality: "bilateral" as const, instructions: "Bar starts elevated on blocks, shortening the pull's range -- lets a coach overload the lockout portion of the deadlift specifically." },
      { name: "Seated Good Morning", category: "strength" as const, muscleGroup: "Lower Back", secondaryMuscles: ["Hamstrings", "Glutes"], equipment: "Barbell", movementType: "Hinge", laterality: "bilateral" as const, instructions: "Seated on a bench with the bar on the back, hinge forward from the hips keeping the low back flat, then return to upright." },
      { name: "Dumbbell Deadlift", category: "strength" as const, muscleGroup: "Hamstrings", secondaryMuscles: ["Glutes", "Lower Back"], equipment: "Dumbbell", movementType: "Hinge", laterality: "bilateral" as const, instructions: "Dumbbells at the sides or in front of the thighs, hinge to the floor and back keeping the spine neutral -- the easiest hinge pattern to teach a beginner." },
      { name: "Dumbbell Sumo Deadlift", category: "strength" as const, muscleGroup: "Glutes", secondaryMuscles: ["Hamstrings", "Adductors"], equipment: "Dumbbell", movementType: "Hinge", laterality: "bilateral" as const, instructions: "Wide stance, single dumbbell hanging between the legs -- hinge to the floor with a more upright torso than a conventional deadlift." },
      // -- Strength: press variants --
      { name: "Behind-the-Neck Press", category: "strength" as const, muscleGroup: "Shoulders", secondaryMuscles: ["Triceps", "Traps"], equipment: "Barbell", movementType: "Press", laterality: "bilateral" as const, instructions: "Press from behind the neck to full lockout overhead -- needs real overhead shoulder mobility; skip it on anyone who doesn't have that mobility yet." },
      { name: "Seated Barbell Press", category: "strength" as const, muscleGroup: "Shoulders", secondaryMuscles: ["Triceps"], equipment: "Barbell", movementType: "Press", laterality: "bilateral" as const, instructions: "Seated to remove leg drive, press the bar from the shoulders to full lockout overhead -- isolates the shoulders/triceps from the standing press's whole-body contribution." },
      { name: "Z Press", category: "strength" as const, muscleGroup: "Shoulders", secondaryMuscles: ["Triceps", "Core"], equipment: "Barbell", movementType: "Press", laterality: "bilateral" as const, instructions: "Seated on the floor with legs straight out, no back support -- press overhead with zero leg or torso assistance, pure shoulder strength and bracing." },
      { name: "Viking Press", category: "strength" as const, muscleGroup: "Shoulders", secondaryMuscles: ["Triceps", "Chest"], equipment: "Machine", movementType: "Press", laterality: "bilateral" as const, instructions: "Neutral-grip press on a landmine-style press rig -- shoulder-friendlier grip path than a straight barbell overhead press." },
      { name: "Single-Arm Overhead Press", category: "strength" as const, muscleGroup: "Shoulders", secondaryMuscles: ["Triceps", "Core"], equipment: "Dumbbell", movementType: "Press", laterality: "unilateral" as const, instructions: "Press one dumbbell overhead to lockout, resisting the urge to lean away -- real anti-lateral-flexion core demand alongside the shoulder work." },
      { name: "Single-Arm Landmine Press", category: "strength" as const, muscleGroup: "Shoulders", secondaryMuscles: ["Triceps", "Chest", "Core"], equipment: "Landmine", movementType: "Press", laterality: "unilateral" as const, instructions: "Press the landmine sleeve from the shoulder up and slightly forward along its arc -- a shoulder-friendly angled press, good for an athlete who can't tolerate a straight overhead path." },
      // -- Strength: horizontal push variants --
      { name: "Spoto Press", category: "strength" as const, muscleGroup: "Chest", secondaryMuscles: ["Triceps", "Shoulders"], equipment: "Barbell", movementType: "Push", laterality: "bilateral" as const, instructions: "Bench press stopping an inch above the chest, no touch-and-go -- kills momentum out of the bottom and builds control through the sticking point." },
      { name: "Larsen Press", category: "strength" as const, muscleGroup: "Chest", secondaryMuscles: ["Triceps", "Shoulders"], equipment: "Barbell", movementType: "Push", laterality: "bilateral" as const, instructions: "Bench press with the feet up off the floor -- removes leg drive entirely, isolating the upper body's pressing strength." },
      { name: "Board Press", category: "strength" as const, muscleGroup: "Chest", secondaryMuscles: ["Triceps", "Shoulders"], equipment: "Barbell", movementType: "Push", laterality: "bilateral" as const, instructions: "Boards on the chest shorten the range of motion -- overloads the top-half lockout portion of the bench press specifically." },
      { name: "Swiss Bar Bench Press", category: "strength" as const, muscleGroup: "Chest", secondaryMuscles: ["Triceps", "Shoulders"], equipment: "Barbell", movementType: "Push", laterality: "bilateral" as const, instructions: "Neutral-grip multi-grip bar -- presses like a bench press with a shoulder-friendlier wrist and elbow path than a straight barbell." },
      { name: "Wide-Grip Bench Press", category: "strength" as const, muscleGroup: "Chest", secondaryMuscles: ["Triceps", "Shoulders"], equipment: "Barbell", movementType: "Push", laterality: "bilateral" as const, instructions: "Wider-than-shoulder grip shortens the bar path and shifts emphasis toward the chest, away from the triceps." },
      { name: "Reverse-Grip Bench Press", category: "strength" as const, muscleGroup: "Chest", secondaryMuscles: ["Triceps", "Shoulders", "Biceps"], equipment: "Barbell", movementType: "Push", laterality: "bilateral" as const, instructions: "Underhand grip on the bar -- shifts emphasis toward the upper chest and reduces shoulder strain for some lifters versus a standard grip." },
      { name: "Pin Press", category: "strength" as const, muscleGroup: "Chest", secondaryMuscles: ["Triceps", "Shoulders"], equipment: "Barbell", movementType: "Push", laterality: "bilateral" as const, instructions: "Press from a dead stop off safety pins set at chest height -- no stretch reflex, pure concentric strength off the chest." },
      // -- Strength: pull/row variants --
      { name: "Yates Row", category: "strength" as const, muscleGroup: "Back", secondaryMuscles: ["Lats", "Biceps", "Traps"], equipment: "Barbell", movementType: "Pull", laterality: "bilateral" as const, instructions: "More upright torso and an underhand grip than a conventional bent-over row -- row to the hips, elbows driving back." },
      { name: "Seal Row", category: "strength" as const, muscleGroup: "Back", secondaryMuscles: ["Lats", "Biceps"], equipment: "Barbell", movementType: "Pull", laterality: "bilateral" as const, instructions: "Chest flat on an elevated bench, row the bar to the chest -- removes all torso momentum, isolating the back's pulling strength." },
      { name: "Kroc Row", category: "strength" as const, muscleGroup: "Back", secondaryMuscles: ["Lats", "Biceps", "Traps"], equipment: "Dumbbell", movementType: "Pull", laterality: "unilateral" as const, instructions: "Heavy single-arm dumbbell row for high reps, some body English allowed -- built for total back work capacity, not strict form." },
      { name: "Chest-Supported Dumbbell Row", category: "strength" as const, muscleGroup: "Back", secondaryMuscles: ["Lats", "Biceps"], equipment: "Dumbbell", movementType: "Pull", laterality: "bilateral" as const, instructions: "Chest braced against an incline bench, row both dumbbells to the ribs -- zero momentum, strict back isolation." },
      // -- Strength: loaded carries --
      { name: "Trap Bar Carry", category: "strength" as const, muscleGroup: "Full Body", secondaryMuscles: ["Forearms", "Core", "Traps"], equipment: "Trap Bar", movementType: "Carry", laterality: "bilateral" as const, instructions: "Deadlift the trap bar to standing, walk a set distance keeping the torso tall and the grip locked in." },
      { name: "Overhead Carry", category: "strength" as const, muscleGroup: "Full Body", secondaryMuscles: ["Shoulders", "Core"], equipment: "Dumbbell", movementType: "Carry", laterality: "bilateral" as const, instructions: "Press the load overhead, walk a set distance keeping the arms locked out directly above the shoulders -- a real overhead-stability and bracing test." },
      { name: "Waiter's Carry", category: "strength" as const, muscleGroup: "Full Body", secondaryMuscles: ["Shoulders", "Core"], equipment: "Dumbbell", movementType: "Carry", laterality: "unilateral" as const, instructions: "Carry a single dumbbell overhead on one side, palm up like a waiter's tray, resisting the lean toward the loaded side." },
      { name: "Zercher Carry", category: "strength" as const, muscleGroup: "Full Body", secondaryMuscles: ["Core", "Back", "Biceps"], equipment: "Barbell", movementType: "Carry", laterality: "bilateral" as const, instructions: "Carry the bar cradled in the crooks of the elbows, torso upright -- brutal on the upper back and core bracing over distance." },
      // -- Strength: loaded unilateral lower --
      { name: "Barbell Bulgarian Split Squat", category: "strength" as const, muscleGroup: "Quads", secondaryMuscles: ["Glutes", "Hamstrings", "Adductors", "Core"], equipment: "Barbell", movementType: "Lunge", laterality: "unilateral" as const, instructions: "Back-racked bar, rear foot elevated -- drop straight down through the front leg, same cues as the dumbbell version at meaningfully heavier loads." },
      { name: "Barbell Reverse Lunge", category: "strength" as const, muscleGroup: "Quads", secondaryMuscles: ["Glutes", "Hamstrings", "Core"], equipment: "Barbell", movementType: "Lunge", laterality: "unilateral" as const, instructions: "Bar on the back, step backward into a lunge and drive back to standing through the front heel." },
      { name: "Barbell Walking Lunge", category: "strength" as const, muscleGroup: "Quads", secondaryMuscles: ["Glutes", "Hamstrings", "Core"], equipment: "Barbell", movementType: "Lunge", laterality: "unilateral" as const, instructions: "Bar on the back, alternate lunging steps forward across a set distance -- adds a real balance and coordination demand under load." },
      { name: "Barbell Step-Up", category: "strength" as const, muscleGroup: "Quads", secondaryMuscles: ["Glutes", "Hamstrings", "Core"], equipment: "Barbell", movementType: "Lunge", laterality: "unilateral" as const, instructions: "Bar on the back, drive up through one leg onto a box to full hip extension, control the descent back down." },
      { name: "Machine Hack Squat", category: "strength" as const, muscleGroup: "Quads", secondaryMuscles: ["Glutes"], equipment: "Machine", movementType: "Squat", laterality: "bilateral" as const, instructions: "Fixed-path squat sled with the back supported -- squat to depth without the balance/bracing demand of a free-standing squat." },

      // -- Olympic --
      { name: "Muscle Snatch", category: "olympic" as const, muscleGroup: "Shoulders", secondaryMuscles: ["Back", "Traps", "Core"], equipment: "Barbell", movementType: "Pull", laterality: "bilateral" as const, sports: ["Olympic Weightlifting"], instructions: "Pull the bar from the floor to overhead lockout with zero re-bend of the knees under it -- a pure pull-and-press strength drill for the snatch." },
      { name: "Muscle Clean", category: "olympic" as const, muscleGroup: "Shoulders", secondaryMuscles: ["Back", "Traps", "Core"], equipment: "Barbell", movementType: "Pull", laterality: "bilateral" as const, sports: ["Olympic Weightlifting"], instructions: "Pull the bar from the floor to the front rack with no re-bend under it -- exposes a weak finish/turnover in the clean's pull." },
      { name: "Power Snatch", category: "olympic" as const, muscleGroup: "Shoulders", secondaryMuscles: ["Back", "Glutes", "Hamstrings", "Traps"], equipment: "Barbell", movementType: "Pull", laterality: "bilateral" as const, sports: ["Olympic Weightlifting"], instructions: "Pull from the floor and receive overhead in a partial-depth squat, well above parallel -- the speed/power regression of the full snatch." },
      { name: "Hang Power Clean", category: "olympic" as const, muscleGroup: "Shoulders", secondaryMuscles: ["Back", "Glutes", "Hamstrings", "Traps"], equipment: "Barbell", movementType: "Pull", laterality: "bilateral" as const, sports: ["Olympic Weightlifting", "Football", "Track & Field"], instructions: "Start from the hang just above the knee, drive through triple extension and receive in a quarter-squat front rack." },
      { name: "Hang Power Snatch", category: "olympic" as const, muscleGroup: "Shoulders", secondaryMuscles: ["Back", "Glutes", "Hamstrings", "Traps"], equipment: "Barbell", movementType: "Pull", laterality: "bilateral" as const, sports: ["Olympic Weightlifting", "Track & Field"], instructions: "Start from the hang, drive through triple extension and receive overhead in a quarter-squat -- no first pull off the floor to time." },
      { name: "Block Clean", category: "olympic" as const, muscleGroup: "Shoulders", secondaryMuscles: ["Back", "Glutes", "Traps"], equipment: "Barbell", movementType: "Pull", laterality: "bilateral" as const, sports: ["Olympic Weightlifting"], instructions: "Bar starts elevated on blocks at or above the knee -- isolates the clean's second pull and turnover without the floor start." },
      { name: "Block Snatch", category: "olympic" as const, muscleGroup: "Shoulders", secondaryMuscles: ["Back", "Glutes", "Traps"], equipment: "Barbell", movementType: "Pull", laterality: "bilateral" as const, sports: ["Olympic Weightlifting"], instructions: "Bar starts elevated on blocks -- isolates the snatch's second pull and overhead receiving position without the floor start." },
      { name: "Snatch Balance", category: "olympic" as const, muscleGroup: "Shoulders", secondaryMuscles: ["Quads", "Core"], equipment: "Barbell", movementType: "Squat", laterality: "bilateral" as const, sports: ["Olympic Weightlifting"], instructions: "Dip-drive the bar off the back and drop under it into a full overhead squat -- pure receiving-position and overhead-stability drill." },
      { name: "Push Jerk", category: "olympic" as const, muscleGroup: "Shoulders", secondaryMuscles: ["Triceps", "Quads", "Core"], equipment: "Barbell", movementType: "Press", laterality: "bilateral" as const, sports: ["Olympic Weightlifting"], instructions: "Dip and drive the bar off the front rack, catching it overhead in a quarter-squat -- the jerk's leg-drive-assisted overhead lockout." },
      { name: "Jerk Balance", category: "olympic" as const, muscleGroup: "Shoulders", secondaryMuscles: ["Quads", "Core"], equipment: "Barbell", movementType: "Squat", laterality: "bilateral" as const, sports: ["Olympic Weightlifting"], instructions: "From a front rack, dip and press-drop the bar overhead into a split or squat receiving position without a true jerk drive -- a footwork and receiving-position drill." },
      { name: "Tall Clean", category: "olympic" as const, muscleGroup: "Shoulders", secondaryMuscles: ["Back", "Traps"], equipment: "Barbell", movementType: "Pull", laterality: "bilateral" as const, sports: ["Olympic Weightlifting"], instructions: "Start from a fully tall, extended position with the bar at the hip and drop straight under it into the front rack -- pure turnover-under-the-bar speed drill." },
      { name: "Tall Snatch", category: "olympic" as const, muscleGroup: "Shoulders", secondaryMuscles: ["Back", "Traps"], equipment: "Barbell", movementType: "Pull", laterality: "bilateral" as const, sports: ["Olympic Weightlifting"], instructions: "Start from a fully tall, extended position and drop straight under the bar into an overhead squat receive -- pure turnover speed drill." },
      { name: "Snatch-Grip High Pull", category: "olympic" as const, muscleGroup: "Back", secondaryMuscles: ["Traps", "Hamstrings", "Glutes"], equipment: "Barbell", movementType: "Pull", laterality: "bilateral" as const, sports: ["Olympic Weightlifting"], instructions: "Pull the bar from the floor to chest height leading with the elbows, wide snatch grip -- builds the pull's finish without a receiving position." },
      { name: "Clean High Pull", category: "olympic" as const, muscleGroup: "Back", secondaryMuscles: ["Traps", "Hamstrings", "Glutes"], equipment: "Barbell", movementType: "Pull", laterality: "bilateral" as const, sports: ["Olympic Weightlifting"], instructions: "Pull the bar from the floor to chest height leading with the elbows, clean-width grip -- same finish drill as the snatch-grip version, narrower hands." },
      { name: "Pause Clean", category: "olympic" as const, muscleGroup: "Back", secondaryMuscles: ["Traps", "Hamstrings", "Glutes", "Quads"], equipment: "Barbell", movementType: "Pull", laterality: "bilateral" as const, sports: ["Olympic Weightlifting"], instructions: "Pause 1-2 seconds just above the knee mid-pull before finishing the clean -- exposes and fixes a rushed or early-arriving position off the floor." },

      // -- Plyometric --
      { name: "Squat Jump", category: "plyometric" as const, muscleGroup: "Quads", secondaryMuscles: ["Glutes", "Calves"], equipment: "Bodyweight", movementType: "Squat", laterality: "bilateral" as const, instructions: "From a static squat with no countermovement, jump for max height, landing soft back into the squat position." },
      { name: "Countermovement Jump", category: "plyometric" as const, muscleGroup: "Quads", secondaryMuscles: ["Glutes", "Calves"], equipment: "Bodyweight", movementType: "Squat", laterality: "bilateral" as const, instructions: "Dip quickly into a quarter squat and jump immediately for max height -- the standard reactive vertical jump test movement." },
      { name: "Standing Long Jump", category: "plyometric" as const, muscleGroup: "Quads", secondaryMuscles: ["Glutes", "Calves", "Core"], equipment: "Bodyweight", movementType: "Squat", laterality: "bilateral" as const, instructions: "Dip and drive both arms and legs forward for maximum horizontal distance, landing balanced on both feet." },
      { name: "Repeated Broad Jump", category: "plyometric" as const, muscleGroup: "Quads", secondaryMuscles: ["Glutes", "Calves"], equipment: "Bodyweight", movementType: "Squat", laterality: "bilateral" as const, instructions: "Chain 3-5 broad jumps back to back with minimal ground contact time between them -- reactive horizontal power, not single-jump distance." },
      { name: "Continuous Box Jump", category: "plyometric" as const, muscleGroup: "Quads", secondaryMuscles: ["Glutes", "Calves"], equipment: "Bodyweight", movementType: "Squat", laterality: "bilateral" as const, instructions: "Jump onto the box, step down, and immediately jump again for the prescribed reps -- minimal pause between jumps, unlike a single reset box jump." },
      { name: "Skater Bound", category: "plyometric" as const, muscleGroup: "Glutes", secondaryMuscles: ["Quads", "Adductors", "Calves"], equipment: "Bodyweight", movementType: "Lunge", laterality: "unilateral" as const, sports: ["Ice Hockey", "Speed Skating", "Basketball"], instructions: "Bound laterally from one leg to the other like a speed skater's stride, sticking each landing before the next bound." },
      { name: "Bounding", category: "plyometric" as const, muscleGroup: "Hamstrings", secondaryMuscles: ["Glutes", "Calves"], equipment: "Bodyweight", movementType: "Lunge", laterality: "unilateral" as const, sports: ["Track & Field", "Football"], instructions: "Exaggerated running stride emphasizing max distance and hang time per stride over a set distance -- horizontal reactive power for sprinting." },
      { name: "Drop Jump", category: "plyometric" as const, muscleGroup: "Quads", secondaryMuscles: ["Glutes", "Calves"], equipment: "Bodyweight", movementType: "Squat", laterality: "bilateral" as const, instructions: "Step off a low box, and on landing immediately jump for max height -- minimizes ground contact time to train reactive strength." },
      { name: "Squat Jump to Stick", category: "plyometric" as const, muscleGroup: "Quads", secondaryMuscles: ["Glutes", "Calves", "Core"], equipment: "Bodyweight", movementType: "Squat", laterality: "bilateral" as const, instructions: "Jump for height and land completely still, holding the landing position for a full 2 seconds -- landing mechanics and deceleration control, not the jump itself." },
      { name: "Single-Leg Hop", category: "plyometric" as const, muscleGroup: "Calves", secondaryMuscles: ["Quads", "Glutes"], equipment: "Bodyweight", movementType: "Squat", laterality: "unilateral" as const, instructions: "Hop repeatedly on one leg for height or distance, resetting balance briefly between each hop." },
      { name: "Lateral Hurdle Hop", category: "plyometric" as const, muscleGroup: "Calves", secondaryMuscles: ["Quads", "Glutes", "Adductors"], equipment: "Bodyweight", movementType: "Lunge", laterality: "unilateral" as const, instructions: "Hop sideways back and forth over a low hurdle or line, staying light and quick on the ground between hops." },
      { name: "Med Ball Chest Pass", category: "plyometric" as const, muscleGroup: "Chest", secondaryMuscles: ["Triceps", "Shoulders", "Core"], equipment: "Medicine Ball", movementType: "Push", laterality: "bilateral" as const, instructions: "Explosively throw the ball from the chest to a wall or partner, catching the return and resetting immediately for the next rep." },
      { name: "Med Ball Overhead Throw", category: "plyometric" as const, muscleGroup: "Shoulders", secondaryMuscles: ["Core", "Triceps"], equipment: "Medicine Ball", movementType: "Press", laterality: "bilateral" as const, instructions: "Load the ball behind the head and throw it forward and down (or up against a wall) with full-body extension -- explosive overhead power, not a strict press." },
      { name: "Reactive Broad Jump", category: "plyometric" as const, muscleGroup: "Quads", secondaryMuscles: ["Glutes", "Calves"], equipment: "Bodyweight", movementType: "Squat", laterality: "bilateral" as const, instructions: "Broad jump for distance, and on landing immediately absorb and re-jump again -- distance plus reactive re-jump ability in one drill." },

      // -- Accessory: shoulders --
      { name: "Cable Lateral Raise", category: "accessory" as const, muscleGroup: "Shoulders", equipment: "Cable", movementType: "Push", laterality: "unilateral" as const, instructions: "Raise the cable out to the side to shoulder height, keeping a slight bend in the elbow, then control the descent." },
      { name: "Cable Rear Delt Fly", category: "accessory" as const, muscleGroup: "Shoulders", equipment: "Cable", movementType: "Pull", laterality: "bilateral" as const, instructions: "Cables crossed in front of the body, sweep both arms out and back at shoulder height, squeezing the rear delts." },
      { name: "Machine Lateral Raise", category: "accessory" as const, muscleGroup: "Shoulders", equipment: "Machine", movementType: "Push", laterality: "bilateral" as const, instructions: "Fixed-path lateral raise machine -- raise the arms to shoulder height, control the return." },
      { name: "Dumbbell Front Raise", category: "accessory" as const, muscleGroup: "Shoulders", equipment: "Dumbbell", movementType: "Push", laterality: "bilateral" as const, instructions: "Raise both dumbbells straight out in front to shoulder height, control the descent." },
      { name: "Plate Front Raise", category: "accessory" as const, muscleGroup: "Shoulders", equipment: "Plate", movementType: "Push", laterality: "bilateral" as const, instructions: "Hold a single plate with both hands, raise straight out in front to shoulder height, control the descent." },
      { name: "Cuban Press", category: "accessory" as const, muscleGroup: "Shoulders", secondaryMuscles: ["Traps", "Triceps"], equipment: "Dumbbell", movementType: "Press", laterality: "bilateral" as const, instructions: "Upright row to elbow height, external rotation to a goalpost position, then press overhead -- one continuous rep for shoulder health and pressing strength." },
      { name: "W-Raise", category: "accessory" as const, muscleGroup: "Shoulders", secondaryMuscles: ["Traps"], equipment: "Dumbbell", movementType: "Push", laterality: "bilateral" as const, instructions: "Raise both dumbbells out and up into a W shape, squeezing the shoulder blades together at the top -- light load, real shoulder-health accessory work." },
      { name: "Egyptian Lateral Raise", category: "accessory" as const, muscleGroup: "Shoulders", equipment: "Cable", movementType: "Push", laterality: "unilateral" as const, instructions: "Lean away from the cable stack at the waist and raise the cable out to the side -- the lean increases the stretch and range at the bottom." },
      { name: "Bent-Over Dumbbell Rear Delt Raise", category: "accessory" as const, muscleGroup: "Shoulders", equipment: "Dumbbell", movementType: "Pull", laterality: "bilateral" as const, instructions: "Hinge forward at the hips, raise both dumbbells out to the sides squeezing the rear delts, control the descent." },
      // -- Accessory: chest --
      { name: "Incline Cable Fly", category: "accessory" as const, muscleGroup: "Chest", secondaryMuscles: ["Shoulders"], equipment: "Cable", movementType: "Push", laterality: "bilateral" as const, instructions: "Low-to-high cable path on an incline bench, sweep both arms together at chest height, control the stretch on the way back." },
      { name: "Low-to-High Cable Fly", category: "accessory" as const, muscleGroup: "Chest", secondaryMuscles: ["Shoulders"], equipment: "Cable", movementType: "Push", laterality: "bilateral" as const, instructions: "Cables set low, sweep both arms up and together to chest height -- targets the upper chest fibers a flat-bench fly misses." },
      { name: "Pec Deck", category: "accessory" as const, muscleGroup: "Chest", equipment: "Machine", movementType: "Push", laterality: "bilateral" as const, instructions: "Fixed-path chest fly machine -- squeeze both pads together in front of the chest, control the return." },
      { name: "Svend Press", category: "accessory" as const, muscleGroup: "Chest", secondaryMuscles: ["Shoulders", "Triceps"], equipment: "Plate", movementType: "Push", laterality: "bilateral" as const, instructions: "Squeeze a plate between both palms at the chest and press straight out, keeping constant inward pressure on the plate throughout." },
      { name: "Decline Dumbbell Fly", category: "accessory" as const, muscleGroup: "Chest", secondaryMuscles: ["Shoulders"], equipment: "Dumbbell", movementType: "Push", laterality: "bilateral" as const, instructions: "On a decline bench, lower both dumbbells out to the sides with a slight elbow bend, then sweep them back together over the lower chest." },
      { name: "Incline Dumbbell Fly", category: "accessory" as const, muscleGroup: "Chest", secondaryMuscles: ["Shoulders"], equipment: "Dumbbell", movementType: "Push", laterality: "bilateral" as const, instructions: "On an incline bench, lower both dumbbells out to the sides with a slight elbow bend, then sweep them back together over the upper chest." },
      // -- Accessory: back/lats --
      { name: "Single-Arm Lat Pulldown", category: "accessory" as const, muscleGroup: "Lats", secondaryMuscles: ["Biceps", "Back"], equipment: "Cable", movementType: "Pull", laterality: "unilateral" as const, instructions: "Pull a single handle down to the side of the torso, driving the elbow down and back -- exposes and fixes a side-to-side lat imbalance." },
      { name: "Kneeling Lat Pulldown", category: "accessory" as const, muscleGroup: "Lats", secondaryMuscles: ["Biceps", "Back"], equipment: "Cable", movementType: "Pull", laterality: "bilateral" as const, instructions: "Kneeling under the cable stack, pull the bar down to the upper chest -- removes the seat/thigh-pad assist, more core and lat control required." },
      { name: "Straight-Arm Pushdown", category: "accessory" as const, muscleGroup: "Lats", secondaryMuscles: ["Core"], equipment: "Cable", movementType: "Pull", laterality: "bilateral" as const, instructions: "Arms straight, pull the bar down from overhead to the thighs by driving the shoulders down -- isolates the lats without any elbow-flexion bicep help." },
      { name: "Dumbbell Pullover", category: "accessory" as const, muscleGroup: "Lats", secondaryMuscles: ["Chest", "Triceps"], equipment: "Dumbbell", movementType: "Pull", laterality: "bilateral" as const, instructions: "Lying across a bench, lower a single dumbbell behind the head with slightly bent arms, then pull it back over the chest." },
      { name: "Cable Pullover", category: "accessory" as const, muscleGroup: "Lats", secondaryMuscles: ["Chest", "Triceps"], equipment: "Cable", movementType: "Pull", laterality: "bilateral" as const, instructions: "Standing, pull the cable from overhead down to the thighs in an arc with straight arms -- constant-tension version of the dumbbell pullover." },
      { name: "Renegade Row", category: "accessory" as const, muscleGroup: "Back", secondaryMuscles: ["Core", "Shoulders", "Lats"], equipment: "Dumbbell", movementType: "Pull", laterality: "unilateral" as const, instructions: "From a plank on two dumbbells, row one dumbbell to the ribs while bracing hard against rotation, then switch sides." },
      // -- Accessory: biceps --
      { name: "Cable Hammer Curl", category: "accessory" as const, muscleGroup: "Biceps", secondaryMuscles: ["Forearms"], equipment: "Cable", movementType: "Pull", laterality: "bilateral" as const, instructions: "Rope attachment, neutral grip, curl to the shoulders keeping the elbows pinned to the sides." },
      { name: "Incline Dumbbell Curl", category: "accessory" as const, muscleGroup: "Biceps", equipment: "Dumbbell", movementType: "Pull", laterality: "bilateral" as const, instructions: "Seated on an incline bench with arms hanging straight down, curl both dumbbells up -- the arms-behind-torso position maximizes the bicep stretch." },
      { name: "Spider Curl", category: "accessory" as const, muscleGroup: "Biceps", equipment: "EZ-Bar", movementType: "Pull", laterality: "bilateral" as const, instructions: "Chest against an inclined bench, arms hanging straight down in front, curl the bar up without swinging -- strict, momentum-free bicep isolation." },
      { name: "Drag Curl", category: "accessory" as const, muscleGroup: "Biceps", equipment: "Barbell", movementType: "Pull", laterality: "bilateral" as const, instructions: "Curl the bar up while dragging it along the torso, elbows drifting back rather than staying pinned -- shifts tension differently than a standard curl." },
      { name: "Cross-Body Hammer Curl", category: "accessory" as const, muscleGroup: "Biceps", secondaryMuscles: ["Forearms"], equipment: "Dumbbell", movementType: "Pull", laterality: "unilateral" as const, instructions: "Neutral-grip curl across the body toward the opposite shoulder rather than straight up." },
      { name: "Cable Rope Curl", category: "accessory" as const, muscleGroup: "Biceps", equipment: "Cable", movementType: "Pull", laterality: "bilateral" as const, instructions: "Rope attachment on a low pulley, curl to the shoulders and spread the rope ends apart at the top for extra peak contraction." },
      { name: "Bayesian Cable Curl", category: "accessory" as const, muscleGroup: "Biceps", equipment: "Cable", movementType: "Pull", laterality: "unilateral" as const, instructions: "Facing away from a low cable pulley with the arm extended behind the torso, curl forward -- an arms-behind-body position that maximizes the bicep stretch." },
      // -- Accessory: triceps --
      { name: "Cable Overhead Tricep Extension", category: "accessory" as const, muscleGroup: "Triceps", equipment: "Cable", movementType: "Push", laterality: "bilateral" as const, instructions: "Rope attachment overhead, extend both arms forward and down from behind the head -- the overhead position stretches the long head more than a pushdown." },
      { name: "JM Press", category: "accessory" as const, muscleGroup: "Triceps", secondaryMuscles: ["Chest"], equipment: "Barbell", movementType: "Push", laterality: "bilateral" as const, instructions: "A hybrid between a close-grip bench press and a skull crusher -- lower the bar toward the upper chest/chin, elbows tracking forward, then press back up." },
      { name: "Tate Press", category: "accessory" as const, muscleGroup: "Triceps", equipment: "Dumbbell", movementType: "Push", laterality: "bilateral" as const, instructions: "Lying on a bench, lower both dumbbells to the chest with elbows flared out to the sides, then press back up -- a different elbow path than a standard extension." },
      { name: "Close-Grip Push-Up", category: "accessory" as const, muscleGroup: "Triceps", secondaryMuscles: ["Chest"], equipment: "Bodyweight", movementType: "Push", laterality: "bilateral" as const, instructions: "Hands close together under the chest, elbows tracking back along the ribs rather than flaring out, lower and press back up." },
      { name: "Dumbbell Kickback", category: "accessory" as const, muscleGroup: "Triceps", equipment: "Dumbbell", movementType: "Push", laterality: "unilateral" as const, instructions: "Hinge forward with the upper arm parallel to the floor, extend the forearm straight back, squeeze the tricep, control the return." },
      // -- Accessory: legs --
      { name: "Sissy Squat", category: "accessory" as const, muscleGroup: "Quads", equipment: "Bodyweight", movementType: "Squat", laterality: "bilateral" as const, instructions: "Rise onto the toes and lean the torso back as the knees drive forward, lowering under control, then return to standing -- brutal, isolated quad stretch and contraction." },
      { name: "Standing Leg Curl", category: "accessory" as const, muscleGroup: "Hamstrings", equipment: "Machine", movementType: "Pull", laterality: "unilateral" as const, instructions: "Standing at the machine, curl the pad up toward the glute one leg at a time, control the descent." },
      { name: "Seated Leg Curl", category: "accessory" as const, muscleGroup: "Hamstrings", equipment: "Machine", movementType: "Pull", laterality: "bilateral" as const, instructions: "Seated with the pad against the lower calves, curl down and under the seat, control the return." },
      { name: "Single-Leg Leg Extension", category: "accessory" as const, muscleGroup: "Quads", equipment: "Machine", movementType: "Push", laterality: "unilateral" as const, instructions: "One leg at a time, extend the knee against the pad to full lockout, control the descent -- exposes a side-to-side quad strength gap." },
      { name: "Single-Leg Leg Press", category: "accessory" as const, muscleGroup: "Quads", secondaryMuscles: ["Glutes"], equipment: "Machine", movementType: "Squat", laterality: "unilateral" as const, instructions: "One foot on the platform, press through the full leg to lockout, control the descent -- unilateral loading on a fixed, supported path." },
      { name: "Cable Kickback", category: "accessory" as const, muscleGroup: "Glutes", equipment: "Cable", movementType: "Pull", laterality: "unilateral" as const, instructions: "Ankle cuff attached to a low cable, kick the leg straight back and squeeze the glute, control the return." },
      { name: "Frog Pump", category: "accessory" as const, muscleGroup: "Glutes", equipment: "Bodyweight", movementType: "Hinge", laterality: "bilateral" as const, instructions: "Lying on the back with the soles of the feet together and knees dropped out wide, drive the hips up squeezing the glutes at the top." },
      { name: "B-Stance Hip Thrust", category: "strength" as const, muscleGroup: "Glutes", secondaryMuscles: ["Hamstrings"], equipment: "Barbell", movementType: "Hinge", laterality: "unilateral" as const, instructions: "Staggered stance with the rear foot up on its toes for balance -- drives most of the load through the front leg without going fully single-leg." },
      { name: "Single-Leg Hip Thrust", category: "accessory" as const, muscleGroup: "Glutes", secondaryMuscles: ["Hamstrings"], equipment: "Bodyweight", movementType: "Hinge", laterality: "unilateral" as const, instructions: "Shoulders on a bench, one foot planted and the other leg extended, drive the hips up through the planted leg." },
      { name: "Banded Glute Bridge", category: "accessory" as const, muscleGroup: "Glutes", equipment: "Band", movementType: "Hinge", laterality: "bilateral" as const, instructions: "Band above the knees, drive the hips up while pressing the knees out against the band -- adds a lateral-glute demand to a plain bridge." },
      { name: "Curtsy Lunge", category: "accessory" as const, muscleGroup: "Glutes", secondaryMuscles: ["Quads", "Adductors"], equipment: "Dumbbell", movementType: "Lunge", laterality: "unilateral" as const, instructions: "Step one leg diagonally back behind the other into a crossover lunge, drive back up through the front leg." },
      { name: "Deficit Reverse Lunge", category: "accessory" as const, muscleGroup: "Quads", secondaryMuscles: ["Glutes", "Hamstrings"], equipment: "Dumbbell", movementType: "Lunge", laterality: "unilateral" as const, instructions: "Standing on a small platform, step back into a reverse lunge that reaches below the platform -- the added deficit increases the range of motion." },
      { name: "Step-Up", category: "accessory" as const, muscleGroup: "Quads", secondaryMuscles: ["Glutes", "Hamstrings"], equipment: "Dumbbell", movementType: "Lunge", laterality: "unilateral" as const, instructions: "Drive up through one leg onto a box to full hip extension, control the descent back down -- dumbbell-loaded version for a lighter entry point than barbell step-ups." },
      { name: "Adductor Rock Back", category: "accessory" as const, muscleGroup: "Adductors", equipment: "Bodyweight", movementType: "Activation", laterality: "unilateral" as const, instructions: "Kneeling with one leg extended out to the side, rock the hips back over the extended leg and return -- a controlled adductor activation drill, not a static stretch." },
      // -- Accessory: calves --
      { name: "Donkey Calf Raise", category: "accessory" as const, muscleGroup: "Calves", equipment: "Machine", movementType: "Push", laterality: "bilateral" as const, instructions: "Bent-over on the machine, rise onto the toes through full range, pause at the top, control the stretch at the bottom." },
      { name: "Leg Press Calf Raise", category: "accessory" as const, muscleGroup: "Calves", equipment: "Machine", movementType: "Push", laterality: "bilateral" as const, instructions: "Balls of the feet on the leg press platform, press through the ankles to full extension, control the return to a deep stretch." },
      { name: "Single-Leg Calf Raise", category: "accessory" as const, muscleGroup: "Calves", equipment: "Bodyweight", movementType: "Push", laterality: "unilateral" as const, instructions: "One foot on a step, rise onto the toes through full range, control the descent into a deep stretch below the step." },
      { name: "Seated Dumbbell Calf Raise", category: "accessory" as const, muscleGroup: "Calves", equipment: "Dumbbell", movementType: "Push", laterality: "bilateral" as const, instructions: "Seated with dumbbells resting on the knees, rise onto the toes through full range, control the return -- targets the soleus more than a standing raise." },
      // -- Accessory: core --
      { name: "Dead Bug", category: "accessory" as const, muscleGroup: "Core", equipment: "Bodyweight", movementType: "Activation", laterality: "unilateral" as const, isCorrective: true, instructions: "Lying on the back, extend the opposite arm and leg toward the floor while keeping the low back pressed flat, then reset and switch." },
      { name: "Weighted Sit-Up", category: "accessory" as const, muscleGroup: "Abs", equipment: "Medicine Ball", movementType: "Isometric", laterality: "bilateral" as const, instructions: "Holding a plate or ball to the chest, sit up to full flexion and control the descent back down." },
      { name: "Decline Sit-Up", category: "accessory" as const, muscleGroup: "Abs", equipment: "Bodyweight", movementType: "Isometric", laterality: "bilateral" as const, instructions: "On a decline bench, sit up to full flexion and control the descent -- the decline angle adds resistance beyond a flat sit-up." },
      { name: "Reverse Crunch", category: "accessory" as const, muscleGroup: "Abs", equipment: "Bodyweight", movementType: "Isometric", laterality: "bilateral" as const, instructions: "Lying on the back, curl the hips and knees up toward the chest using the lower abs, not momentum, then control the descent." },
      { name: "Bicycle Crunch", category: "accessory" as const, muscleGroup: "Obliques", equipment: "Bodyweight", movementType: "Rotation", laterality: "unilateral" as const, instructions: "Alternate driving elbow to opposite knee in a pedaling motion, rotating through the torso each rep rather than just the arms." },
      { name: "Landmine 180", category: "accessory" as const, muscleGroup: "Obliques", secondaryMuscles: ["Core", "Shoulders"], equipment: "Landmine", movementType: "Rotation", laterality: "bilateral" as const, instructions: "Hold the landmine sleeve at arm's length, rotate it side to side from vertical down to each hip, pivoting through the torso and hips together." },
      { name: "Hanging Windshield Wiper", category: "accessory" as const, muscleGroup: "Obliques", equipment: "Bodyweight", movementType: "Rotation", laterality: "bilateral" as const, instructions: "Hanging from a bar with legs raised, rotate the legs side to side under control, keeping the shoulders and grip stable." },
      { name: "Stir the Pot", category: "accessory" as const, muscleGroup: "Core", equipment: "Bodyweight", movementType: "Isometric", laterality: "bilateral" as const, instructions: "Forearms on a stability ball in a plank, draw small circles with the elbows while bracing the whole torso against the ball's instability." },
      // -- Accessory: grip/forearm --
      { name: "Farmer's Hold", category: "accessory" as const, muscleGroup: "Forearms", equipment: "Dumbbell", movementType: "Isometric", laterality: "bilateral" as const, instructions: "Hold two heavy dumbbells at the sides for max time, standing tall -- the static grip-endurance version of the farmer's carry." },
      { name: "Plate Pinch Hold", category: "accessory" as const, muscleGroup: "Forearms", equipment: "Plate", movementType: "Isometric", laterality: "bilateral" as const, instructions: "Pinch two smooth-sided plates together between the fingers and thumb, hold for max time without the plates slipping apart." },
      { name: "Wrist Roller", category: "accessory" as const, muscleGroup: "Forearms", equipment: "Plate", movementType: "Pull", laterality: "bilateral" as const, instructions: "Roll a weighted rope up onto a bar by alternating wrist flexion, then reverse to lower it back down under control." },
      { name: "Reverse Barbell Curl", category: "accessory" as const, muscleGroup: "Forearms", secondaryMuscles: ["Biceps"], equipment: "Barbell", movementType: "Pull", laterality: "bilateral" as const, instructions: "Overhand grip, curl the bar to the shoulders -- shifts emphasis onto the forearms and brachialis versus a standard underhand curl." },
      { name: "Behind-the-Back Wrist Curl", category: "accessory" as const, muscleGroup: "Forearms", equipment: "Barbell", movementType: "Pull", laterality: "bilateral" as const, instructions: "Bar held behind the back at arm's length, curl the wrists up and let them extend down under control -- direct forearm-flexor isolation." },

      // -- Conditioning --
      { name: "Sled Backward Drag", category: "conditioning" as const, muscleGroup: "Full Body", secondaryMuscles: ["Quads", "Hamstrings"], equipment: "Sled", movementType: "Carry", laterality: "bilateral" as const, instructions: "Facing the sled, walk backward dragging it toward you in a low athletic stance -- knee-friendly quad and hamstring conditioning work." },
      { name: "Sled Sprint", category: "conditioning" as const, muscleGroup: "Full Body", secondaryMuscles: ["Quads", "Glutes", "Calves"], equipment: "Sled", movementType: "Carry", laterality: "bilateral" as const, sports: ["Football", "Track & Field", "Rugby"], instructions: "Sprint forward against the sled's resistance, staying low and driving hard through each step for the full distance." },
      { name: "Sled Row", category: "conditioning" as const, muscleGroup: "Full Body", secondaryMuscles: ["Back", "Biceps"], equipment: "Sled", movementType: "Pull", laterality: "bilateral" as const, instructions: "Facing the sled with the straps in hand, drop into a low stance and row hand-over-hand to pull the sled in." },
      { name: "Tire Flip", category: "conditioning" as const, muscleGroup: "Full Body", secondaryMuscles: ["Quads", "Back", "Glutes"], equipment: "Tire", movementType: "Hinge", laterality: "bilateral" as const, instructions: "Hinge down, drive the tire up off the ground, then push through underneath it to flip it forward." },
      { name: "Sandbag Clean", category: "conditioning" as const, muscleGroup: "Full Body", secondaryMuscles: ["Back", "Glutes", "Hamstrings"], equipment: "Sandbag", movementType: "Pull", laterality: "bilateral" as const, instructions: "Pull the sandbag from the floor and catch it at the shoulders in one motion -- the shifting load makes this harder to time than a barbell clean." },
      { name: "Sandbag Carry", category: "conditioning" as const, muscleGroup: "Full Body", secondaryMuscles: ["Core", "Forearms"], equipment: "Sandbag", movementType: "Carry", laterality: "bilateral" as const, instructions: "Carry the sandbag against the chest or on one shoulder for a set distance, bracing against its constant shifting weight." },
      { name: "Sandbag Get-Up", category: "conditioning" as const, muscleGroup: "Full Body", secondaryMuscles: ["Core", "Shoulders", "Glutes"], equipment: "Sandbag", movementType: "Isometric", laterality: "unilateral" as const, instructions: "From lying on the ground with the sandbag held at the chest, stand up through a half-kneeling position while keeping the bag controlled." },
      { name: "Battle Rope Alternating Waves", category: "conditioning" as const, muscleGroup: "Full Body", secondaryMuscles: ["Shoulders", "Core"], equipment: "Battle Rope", movementType: "Activation", laterality: "bilateral" as const, instructions: "Alternate slamming each rope end down as fast as possible while holding a low athletic stance for the full interval." },
      { name: "Battle Rope Slams", category: "conditioning" as const, muscleGroup: "Full Body", secondaryMuscles: ["Shoulders", "Core"], equipment: "Battle Rope", movementType: "Activation", laterality: "bilateral" as const, instructions: "Raise both rope ends overhead and slam them down together as hard as possible, resetting quickly for the next rep." },
      { name: "Battle Rope Circles", category: "conditioning" as const, muscleGroup: "Full Body", secondaryMuscles: ["Shoulders", "Core"], equipment: "Battle Rope", movementType: "Activation", laterality: "bilateral" as const, instructions: "Trace large circles with both rope ends simultaneously, keeping continuous tension through the whole interval." },
      { name: "Wall Ball to Squat Jump", category: "conditioning" as const, muscleGroup: "Full Body", secondaryMuscles: ["Quads", "Shoulders", "Core"], equipment: "Medicine Ball", movementType: "Combination", laterality: "bilateral" as const, instructions: "Squat and throw the ball to a target overhead, then immediately squat jump on the catch before the next rep -- a squat, throw, and jump chained into one rep." },
      { name: "Devil Press", category: "conditioning" as const, muscleGroup: "Full Body", secondaryMuscles: ["Shoulders", "Quads", "Back"], equipment: "Dumbbell", movementType: "Combination", laterality: "bilateral" as const, instructions: "Burpee down to both dumbbells, then snatch them overhead as you stand -- a burpee and a double dumbbell snatch chained into one continuous rep." },
      { name: "Renegade Row to Burpee", category: "conditioning" as const, muscleGroup: "Full Body", secondaryMuscles: ["Back", "Core", "Quads"], equipment: "Dumbbell", movementType: "Combination", laterality: "unilateral" as const, instructions: "Row each dumbbell once from a plank, then chest-to-ground burpee and stand -- a row and a burpee chained into one rep." },
      { name: "Bear Crawl to Broad Jump", category: "conditioning" as const, muscleGroup: "Full Body", secondaryMuscles: ["Quads", "Shoulders", "Core"], equipment: "Bodyweight", movementType: "Combination", laterality: "bilateral" as const, instructions: "Bear crawl a set distance, then finish with a max-effort broad jump -- crawling conditioning chained straight into a power output test." },
      { name: "Kettlebell Snatch", category: "conditioning" as const, muscleGroup: "Full Body", secondaryMuscles: ["Shoulders", "Back", "Glutes"], equipment: "Kettlebell", movementType: "Pull", laterality: "unilateral" as const, sports: ["Wrestling", "MMA"], instructions: "Hike the bell back, then pull and punch the hand through to lock it out overhead in one continuous swing." },
      { name: "Kettlebell Clean", category: "conditioning" as const, muscleGroup: "Full Body", secondaryMuscles: ["Shoulders", "Back"], equipment: "Kettlebell", movementType: "Pull", laterality: "unilateral" as const, instructions: "Hike the bell back, then pull it into the rack position at the shoulder, keeping the wrist relaxed to avoid banging the forearm." },
      { name: "Kettlebell Around-the-World", category: "conditioning" as const, muscleGroup: "Core", equipment: "Kettlebell", movementType: "Rotation", laterality: "bilateral" as const, instructions: "Pass the kettlebell around the waist hand to hand in a continuous circle, keeping the torso braced." },
      { name: "Farmer's Carry Shuttle", category: "conditioning" as const, muscleGroup: "Full Body", secondaryMuscles: ["Forearms", "Core"], equipment: "Dumbbell", movementType: "Carry", laterality: "bilateral" as const, instructions: "Carry a heavy dumbbell in each hand at a fast walk or jog between two set points, dropping and resetting each shuttle." },
      { name: "Assault Bike Sprint", category: "conditioning" as const, muscleGroup: "Full Body", equipment: "Assault Bike", movementType: "Activation", laterality: "bilateral" as const, instructions: "All-out effort on the assault bike for the prescribed interval, driving both arms and legs together." },
      { name: "Ski Erg Intervals", category: "conditioning" as const, muscleGroup: "Full Body", secondaryMuscles: ["Back", "Shoulders", "Triceps"], equipment: "Ski Erg", movementType: "Pull", laterality: "bilateral" as const, instructions: "Drive both handles down and back using the hips and lats, not just the arms, for the prescribed work interval." },
      { name: "Prowler Push", category: "conditioning" as const, muscleGroup: "Full Body", secondaryMuscles: ["Quads", "Glutes"], equipment: "Sled", movementType: "Push", laterality: "bilateral" as const, sports: ["Football", "Rugby"], instructions: "Low, driving stance, push the loaded sled forward for the full distance without standing up out of the drive position." },
      { name: "Suicide Sprints", category: "conditioning" as const, muscleGroup: "Full Body", equipment: "Bodyweight", movementType: "Activation", laterality: "bilateral" as const, sports: ["Basketball", "Football", "Soccer"], instructions: "Sprint to each marked line and back to the start in sequence, touching the line each time before turning." },
      { name: "Ladder Drill", category: "conditioning" as const, muscleGroup: "Full Body", secondaryMuscles: ["Calves", "Quads"], equipment: "Agility Ladder", movementType: "Activation", laterality: "bilateral" as const, instructions: "Run the prescribed footwork pattern through the agility ladder, staying light and quick on the balls of the feet." },
      { name: "Cone Shuttle Drill", category: "conditioning" as const, muscleGroup: "Full Body", equipment: "Cones", movementType: "Activation", laterality: "bilateral" as const, instructions: "Sprint and change direction between the cones in the prescribed pattern, decelerating under control at each cut." },

      // -- Mobility --
      { name: "Thoracic Extension over Foam Roller", category: "mobility" as const, muscleGroup: "Back", equipment: "Foam Roller", movementType: "Mobility", laterality: "bilateral" as const, instructions: "Roller placed under the mid-back, hands behind the head, extend back over the roller and return -- targets thoracic extension, not the lumbar spine." },
      { name: "Pigeon Stretch", category: "mobility" as const, muscleGroup: "Hip Flexors", secondaryMuscles: ["Glutes"], equipment: "Bodyweight", movementType: "Mobility", laterality: "unilateral" as const, instructions: "Front shin angled across the body, back leg extended straight behind, sink the hips down and hold." },
      { name: "90/90 Stretch", category: "mobility" as const, muscleGroup: "Hip Flexors", secondaryMuscles: ["Glutes", "Adductors"], equipment: "Bodyweight", movementType: "Mobility", laterality: "unilateral" as const, instructions: "Seated with both legs at 90 degrees, front and back, lean the torso over the front shin and hold." },
      { name: "Ankle CARs", category: "mobility" as const, muscleGroup: "Ankle", equipment: "Bodyweight", movementType: "Mobility", laterality: "unilateral" as const, instructions: "Slowly circle the ankle through its full available range in each direction, staying in control the entire way around." },
      { name: "Hip CARs", category: "mobility" as const, muscleGroup: "Hip Flexors", equipment: "Bodyweight", movementType: "Mobility", laterality: "unilateral" as const, instructions: "Standing tall, slowly circle one knee through its full available hip range in each direction, keeping the torso still." },
      { name: "Shoulder CARs", category: "mobility" as const, muscleGroup: "Shoulders", equipment: "Bodyweight", movementType: "Mobility", laterality: "unilateral" as const, instructions: "Slowly circle one arm through its full available shoulder range, keeping the torso still and the movement controlled throughout." },
      { name: "Deep Squat Hold", category: "mobility" as const, muscleGroup: "Hip Flexors", secondaryMuscles: ["Quads", "Adductors", "Ankle"], equipment: "Bodyweight", movementType: "Mobility", laterality: "bilateral" as const, instructions: "Sink into the deepest comfortable squat, heels down, and hold, using the elbows to gently press the knees out if needed." },
      { name: "Kneeling Hip Flexor Stretch", category: "mobility" as const, muscleGroup: "Hip Flexors", secondaryMuscles: ["Quads"], equipment: "Bodyweight", movementType: "Mobility", laterality: "unilateral" as const, instructions: "Half-kneeling, tuck the pelvis under and shift the hips forward until a stretch is felt down the front of the rear hip." },
      { name: "Bretzel Stretch", category: "mobility" as const, muscleGroup: "Back", secondaryMuscles: ["Hip Flexors", "Chest"], equipment: "Bodyweight", movementType: "Mobility", laterality: "unilateral" as const, instructions: "Side-lying with one knee pulled to the chest and the other pulled behind, rotate the top arm and torso open toward the floor behind you." },
      { name: "Jefferson Curl", category: "mobility" as const, muscleGroup: "Lower Back", secondaryMuscles: ["Hamstrings"], equipment: "Barbell", movementType: "Mobility", laterality: "bilateral" as const, instructions: "Standing on a box with a light bar or plate, roll down one vertebra at a time to full flexion, then reverse the roll back up." },
      { name: "Spiderman Stretch", category: "mobility" as const, muscleGroup: "Hip Flexors", secondaryMuscles: ["Adductors", "Chest"], equipment: "Bodyweight", movementType: "Mobility", laterality: "unilateral" as const, instructions: "From a lunge position, plant both hands inside the front foot and drop the hips low, rotating the same-side elbow toward the sky." },
      { name: "Lizard Stretch", category: "mobility" as const, muscleGroup: "Hip Flexors", secondaryMuscles: ["Adductors"], equipment: "Bodyweight", movementType: "Mobility", laterality: "unilateral" as const, instructions: "From a low lunge with both hands inside the front foot, lower onto the forearms and hold, sinking the hips deeper." },
      { name: "Seated Straddle Stretch", category: "mobility" as const, muscleGroup: "Adductors", secondaryMuscles: ["Hamstrings"], equipment: "Bodyweight", movementType: "Mobility", laterality: "bilateral" as const, instructions: "Seated with legs spread wide, hinge forward from the hips keeping the back flat and reach toward the floor." },
      { name: "Standing Quad Stretch", category: "mobility" as const, muscleGroup: "Quads", equipment: "Bodyweight", movementType: "Mobility", laterality: "unilateral" as const, instructions: "Pull one heel toward the glute, keeping the knees together and hips square, and hold." },
      { name: "Doorway Chest Stretch", category: "mobility" as const, muscleGroup: "Chest", secondaryMuscles: ["Shoulders"], equipment: "Bodyweight", movementType: "Mobility", laterality: "bilateral" as const, instructions: "Forearms on a doorframe at shoulder height, step forward through the doorway until a stretch is felt across the chest." },
      { name: "Cross-Body Shoulder Stretch", category: "mobility" as const, muscleGroup: "Shoulders", equipment: "Bodyweight", movementType: "Mobility", laterality: "unilateral" as const, instructions: "Pull one straight arm across the chest with the opposite hand or forearm, and hold." },
      { name: "Child's Pose", category: "mobility" as const, muscleGroup: "Lower Back", secondaryMuscles: ["Shoulders", "Hip Flexors"], equipment: "Bodyweight", movementType: "Mobility", laterality: "bilateral" as const, instructions: "Kneeling, sit back onto the heels and reach both arms forward along the floor, letting the low back and shoulders release." },
      { name: "Downward Dog", category: "mobility" as const, muscleGroup: "Shoulders", secondaryMuscles: ["Hamstrings", "Calves", "Back"], equipment: "Bodyweight", movementType: "Mobility", laterality: "bilateral" as const, instructions: "Hands and feet on the floor, hips lifted high into an inverted V, pressing the heels toward the floor and the chest toward the thighs." },
      { name: "Thread the Needle", category: "mobility" as const, muscleGroup: "Back", secondaryMuscles: ["Shoulders"], equipment: "Bodyweight", movementType: "Mobility", laterality: "unilateral" as const, instructions: "From all fours, thread one arm under the body and through to the opposite side, rotating through the upper back, then return." },
      { name: "Supine Windshield Wipers", category: "mobility" as const, muscleGroup: "Obliques", secondaryMuscles: ["Core", "Hip Flexors"], equipment: "Bodyweight", movementType: "Mobility", laterality: "bilateral" as const, instructions: "Lying on the back with knees bent and lifted, rock both knees side to side under control, keeping the shoulders flat." },
      { name: "Hip Flexor Rock", category: "mobility" as const, muscleGroup: "Hip Flexors", equipment: "Bodyweight", movementType: "Activation", laterality: "unilateral" as const, instructions: "Half-kneeling with the pelvis tucked, gently rock forward and back to actively pump the hip flexor stretch rather than holding it static." },
      { name: "Prone Press-Up", category: "mobility" as const, muscleGroup: "Lower Back", equipment: "Bodyweight", movementType: "Mobility", laterality: "bilateral" as const, instructions: "Lying face down, press the upper body up through the arms while letting the hips stay on the floor, extending through the low back." },
    ];
    for (const ex of expansionExercises) {
      if (existingExerciseNames.has(ex.name)) continue;
      const row = await storage.createExercise(libraryOwner.id, {
        ...ex,
        videoUrl: videoSearchUrl(ex.name),
      });
      exerciseMap[ex.name] = row.id;
    }

    // The 2026-11-22 library review's additions: warm-up, joint-care and return-to-training work,
    // each with its tags and its own instructions (server/seed-data/library-review-2026-11-22.ts).
    // A fourth list, so it is named in videoRestrictedNames and forgeLibraryNames below like the
    // other three.
    const libraryReviewExercises = LIBRARY_REVIEW_EXERCISES;
    for (const ex of libraryReviewExercises) {
      if (existingExerciseNames.has(ex.name)) continue;
      const row = await storage.createExercise(libraryOwner.id, {
        ...ex,
        videoUrl: videoSearchUrl(ex.name),
      });
      exerciseMap[ex.name] = row.id;
    }

    // The ExLib additions (2026-11-23): every exercise the outside library Scott handed over has
    // and Forge did not, with the sheet's own demo video (server/seed-data/exlib-2026-11-23.ts). A
    // fifth list, named in videoRestrictedNames and forgeLibraryNames below like the other four.
    const exlibExercises = EXLIB_EXERCISES;
    for (const ex of exlibExercises) {
      if (existingExerciseNames.has(ex.name)) continue;
      const row = await storage.createExercise(libraryOwner.id, {
        ...ex,
        ...deriveMaterials(ex.equipment, ex.name),
        videoUrl: ex.videoUrl ?? videoSearchUrl(ex.name),
      });
      exerciseMap[ex.name] = row.id;
    }

    // One-time backfill for exercises that already existed before the
    // materials columns were added -- only touches rows still at the
    // just-added default (usesWeight true, everything else false), so it
    // can never clobber a coach's own edit to these fields after the fact.
    for (const existingEx of await storage.getAllExercises()) {
      const untouched =
        existingEx.usesWeight === true &&
        !existingEx.usesBodyweight &&
        !existingEx.usesBand &&
        !existingEx.usesBox;
      if (!untouched) continue;
      const derived = deriveMaterials(existingEx.equipment, existingEx.name);
      const alreadyCorrect =
        existingEx.usesWeight === derived.usesWeight &&
        existingEx.usesBodyweight === derived.usesBodyweight &&
        existingEx.usesBand === derived.usesBand &&
        existingEx.usesBox === derived.usesBox;
      if (alreadyCorrect) continue;
      await storage.updateExercise(existingEx.id, derived);
    }

    // One-time backfill for exercises that already existed before
    // secondaryMuscles was added -- the insert loop above only creates
    // exercises missing by name, so an already-seeded row never picks up a
    // field added to its seedExercises entry after the fact without this.
    // Only touches rows still at null (never set), so a coach's own edit
    // (including deliberately clearing it back to nothing) is never
    // overwritten by a later reseed.
    const seedSecondaryByName = new Map(
      seedExercises
        .filter((ex) => ex.secondaryMuscles && ex.secondaryMuscles.length > 0)
        .map((ex) => [ex.name, ex.secondaryMuscles as string[]]),
    );
    for (const existingEx of await storage.getAllExercises()) {
      if (existingEx.secondaryMuscles) continue;
      const secondary = seedSecondaryByName.get(existingEx.name);
      if (!secondary) continue;
      await storage.updateExercise(existingEx.id, { secondaryMuscles: secondary });
    }

    // One-time backfill for exercises that already existed before sports
    // tags were added, or whose seed entry has since had more sports added
    // to it (e.g. an exercise tagged for baseball earlier also picking up a
    // combat-sports tag later) -- same "insert loop only creates
    // missing-by-name rows" gap as secondaryMuscles above, but unlike that
    // null-checked backfill this one unions in any seed-declared sport not
    // already on the row, rather than skipping once anything is set. Only
    // ever adds tags, never removes one, so it can't undo a deliberate
    // removal -- safe here because the shared Forge-official library is
    // admin-only editable (see transferExerciseOwnership below), not
    // something individual coaches can customize per-row.
    const seedSportsByName = new Map(
      seedExercises
        .filter((ex) => ex.sports && ex.sports.length > 0)
        .map((ex) => [ex.name, ex.sports as string[]]),
    );
    for (const existingEx of await storage.getAllExercises()) {
      const seedSports = seedSportsByName.get(existingEx.name);
      if (!seedSports) continue;
      const current = existingEx.sports ?? [];
      const missing = seedSports.filter((s) => !current.includes(s));
      if (missing.length === 0) continue;
      await storage.updateExercise(existingEx.id, { sports: [...current, ...missing] });
    }

    // One-time backfill for exercises that already existed before the
    // insert loop above started setting videoUrl -- same "insert loop only
    // creates missing-by-name rows" gap as secondaryMuscles above, and the
    // reason some exercises (e.g. Incline Barbell Bench Press) never got a
    // video link even though newer ones do. Only touches rows still at
    // null, so a coach's own edit is never overwritten by a later reseed.
    for (const existingEx of await storage.getAllExercises()) {
      if (existingEx.videoUrl) continue;
      await storage.updateExercise(existingEx.id, { videoUrl: videoSearchUrl(existingEx.name) });
    }

    // One-time backfill for exercises that already existed before this PT
    // audit flagged them as correctives (e.g. Side Plank/Face Pull/Nordic
    // Hamstring Curl were always legitimate corrective work, just never
    // tagged, so they were invisible to the dedicated "Add Corrective"
    // picker). Unlike the null-checked backfills above, isCorrective is a
    // boolean with no "untouched" state to detect -- this only ever flips
    // false to true, never true to false, so a coach who deliberately
    // un-flagged one of these names keeps that decision reverted on the
    // next reseed. Acceptable here since the shared exercise library is
    // admin-only editable (see transferExerciseOwnership below), not
    // something individual coaches can toggle.
    const seedCorrectiveNames = new Set(
      seedExercises.filter((ex) => ex.isCorrective).map((ex) => ex.name),
    );
    for (const existingEx of await storage.getAllExercises()) {
      if (existingEx.isCorrective) continue;
      if (!seedCorrectiveNames.has(existingEx.name)) continue;
      await storage.updateExercise(existingEx.id, { isCorrective: true });
    }

    // Video-check eligibility default: which exercises a coach can turn
    // video/motion tracking on for (see VideoTrackingToggle client-side).
    // Storage cost scales with how many DISTINCT exercises this is true
    // for, not with library size (see the video-retention cost model), so
    // this stays a curated "canonical main lift" set rather than every
    // squat/press/row variant the library carries.
    //
    // Only ~15% of these are ANY named variant of a pattern -- Olympic
    // lifts are the one exception kept in full: each is a genuinely
    // distinct skill (Power Clean vs. Hang Clean vs. Split Jerk), not
    // alternate versions of the same movement the way bench-press variants
    // (Board Press, Spoto Press, Larsen Press...) are of Bench Press.
    const CANONICAL_VIDEO_ELIGIBLE_NAMES = new Set([
      // Strength -- the canonical version of each main-lift pattern only
      "Back Squat", "Front Squat", "Box Squat", "Goblet Squat", "Trap Bar Squat",
      "Deadlift", "Romanian Deadlift", "Sumo Deadlift", "Hex Bar Deadlift", "Hip Thrust",
      "Barbell Shoulder Press", "Push Press", "Dumbbell Shoulder Press", "Arnold Press",
      "Bench Press", "Incline Barbell Bench Press", "Close-Grip Bench Press", "Dumbbell Bench Press",
      "Bent-Over Row", "T-Bar Row", "Single-Arm Dumbbell Row", "Pendlay Row",
      // Olympic -- every lift
      "Block Clean", "Block Snatch", "Clean & Jerk", "Clean High Pull", "Clean Pull",
      "Hang Clean", "Hang Power Clean", "Hang Power Snatch", "Hang Snatch", "Jerk Balance",
      "Muscle Clean", "Muscle Snatch", "Overhead Squat", "Pause Clean", "Power Clean",
      "Power Snatch", "Push Jerk", "Snatch", "Snatch Balance", "Snatch Pull",
      "Snatch-Grip High Pull", "Split Jerk", "Tall Clean", "Tall Snatch",
      // Plyometric -- the standard, most commonly programmed ones
      "Box Jump", "Broad Jump", "Depth Jump", "Countermovement Jump",
      // Standing Long Jump left this list on 2026-11-22: the library review merged it into Broad
      // Jump (and Drop Jump into Depth Jump), so the kept name is the one that is filmed.
      "Squat Jump", "Tuck Jump", "Lateral Bound",
      // Med ball throws, added 2026-12-22 on Scott's word: they were already in the library and
      // had no camera option. Filmed by the med ball tracker, which reads the
      // ball's release speed; its numbers have been beside a sensor once and are uncalibrated.
      // The slam is left off: the ball is thrown into the floor, so there is no release speed.
      "Med Ball Chest Pass", "Med Ball Overhead Throw", "Medicine Ball Rotational Throw",
      "Medicine Ball Scoop Toss", "Med Ball Kneeling Chest Pass", "Med Ball Running Chest Pass",
      "Med Ball Kneeling Overhead Throw", "Med Ball Kneeling Overhead Mini Throws to Wall", "Med Ball Approach Overhead Throw",
      "Med Ball Drop to Overhead Throw", "Med Ball High Drop to Overhead Throw", "Med Ball Altitude Drop to Overhead Throw", "Med Ball Partner High Drop to Overhead Throw",
    ]);
    const videoRestrictedNames = new Set(
      [...seedExercises, ...combinationExercises, ...expansionExercises, ...libraryReviewExercises, ...exlibExercises]
        .map((ex) => ex.name)
        .filter((name) => !CANONICAL_VIDEO_ELIGIBLE_NAMES.has(name)),
    );
    let videoRestricted = 0;
    for (const existingEx of await storage.getAllExercises()) {
      // Nullable, not boolean-default -- see the column's own comment in
      // shared/schema.ts. Only ever touches a row still at null, so an
      // admin's explicit edit (in either direction) always wins over a
      // future reseed, same posture as isCorrective/sports above.
      if (existingEx.videoEligible !== null) continue;
      if (!videoRestrictedNames.has(existingEx.name)) continue;
      await storage.updateExercise(existingEx.id, { videoEligible: false });
      videoRestricted++;
    }
    if (videoRestricted > 0) {
      console.log(`Set videoEligible=false on ${videoRestricted} exercise(s) outside the canonical main-lift list.`);
    }

    // A LIFT ADDED TO THE CANONICAL LIST LATER IS STILL RESTRICTED BY THE BACKFILL ABOVE.
    //
    // Found 2026-10-07 by running the seed against a database an earlier deploy had already
    // touched, which is the only place it shows. The backfill only ever moves a row still at
    // null, on purpose -- that is what stops a reseed re-restricting one an admin re-enabled.
    // The cost is the mirror case: an exercise restricted on an earlier deploy and added to
    // CANONICAL_VIDEO_ELIGIBLE_NAMES on a later one stays false forever, because it is no longer
    // null for the backfill to skip. Barbell Shoulder Press hit exactly that -- added to the list
    // the day it took Overhead Press's place, already false from the week before, and the coach's
    // toggle would simply never have come back.
    //
    // So membership of the canonical 54 is promoted explicitly, to `true` rather than back to
    // null: the list is a deliberate edit to code, and a lift on it is eligible by definition.
    // This DOES override an admin who restricted one of the 54 by hand, and that is the right way
    // round -- the list is the stronger statement, and an admin who wants a canonical lift off
    // camera should take it off the list. Everything not on the list is untouched here, so the
    // original guarantee (a reseed never re-restricts what an admin re-enabled) is intact.
    let videoPromoted = 0;
    for (const existingEx of await storage.getAllExercises()) {
      if (existingEx.videoEligible !== false) continue;
      if (!CANONICAL_VIDEO_ELIGIBLE_NAMES.has(existingEx.name)) continue;
      await storage.updateExercise(existingEx.id, { videoEligible: true });
      videoPromoted++;
    }
    if (videoPromoted > 0) {
      console.log(`Promoted videoEligible=true on ${videoPromoted} exercise(s) now on the canonical main-lift list.`);
    }

    // THE LIBRARY IS FLAGGED FORGE-OFFICIAL HERE, BECAUSE THE BACKFILL CANNOT REACH A LIBRARY
    // THAT DOES NOT EXIST YET (2026-10-24).
    //
    // `exercises.is_forge_official` is the gate on all three strength-profile queries, and the
    // only writer it had was a one-shot in reconcile-schema.ts keyed on `applied_backfills`.
    // The build command is `db:reconcile && db:seed && db:reconcile`, so on a database created
    // FRESH that one-shot runs against an EMPTY exercises table, writes its marker anyway, and
    // the second reconcile skips -- leaving every exercise this block just created false, for
    // good. Measured on a throwaway database brought up exactly as render.yaml does: 410
    // exercises, all owned by the role-admin library owner, 0 flagged -- while 9 of 9 seeded
    // classes ARE flagged by the same run, because createClassWithStructure takes the flag as an
    // argument. Clearing the marker and re-reconciling flagged all 410, which is the proof that
    // ORDERING was the whole fault and the backfill itself is sound. Production is unaffected:
    // the handover to the admin has run in this seed since 2026-08-01, so when the backfill
    // landed on 2026-09-21 it saw an admin-owned library and flagged it.
    //
    // What that cost on every other environment is a percentile that matches zero rows for
    // everybody, reading as "Not enough athletes on Forge yet" -- indistinguishable from the
    // real thin-cohort state the platform launched in, which is why it survived a month.
    //
    // DISCOVERED FROM THE LISTS, not restated at each createExercise call. A fourth list added
    // below would be flagged the day it is written; three call-site edits would miss it in
    // silence, which is the shape this file has been bitten by five times (the Coaches Corner
    // lesson re-sync, the Barbell Shoulder Press instructions, videoEligible, the terms-change
    // guardian notice, the Stripe upsert). The names are the authority on what Forge ships, and
    // the write is scoped by owner AND by name so an admin's own hand-made exercise -- false
    // until an admin flips it, deliberately -- can never be caught by it.
    const forgeLibraryNames = [
      ...seedExercises.map((e) => e.name),
      ...combinationExercises.map((e) => e.name),
      ...expansionExercises.map((e) => e.name),
      ...libraryReviewExercises.map((e) => e.name),
      ...exlibExercises.map((e) => e.name),
    ];
    const newlyOfficial = await storage.markSeededExercisesForgeOfficial(
      libraryOwner.id,
      forgeLibraryNames,
    );
    if (newlyOfficial > 0) {
      console.log(`Flagged ${newlyOfficial} seeded exercise(s) Forge-official.`);
    }

    // THE 2026-11-22 LIBRARY REVIEW, ON THE EXERCISES THIS DATABASE ALREADY HAS. Hidden, never
    // deleted: merged and retired rows keep every logged set and program row pointing at them. Run
    // after the creation loops and the flagging above, so a fresh database hides exactly what an
    // existing one does. Reports only what it changed. See server/library-review.ts.
    const exercisesHidden = await hideReviewedExercises(libraryOwner.id);
    const exercisesTagged = await tagReviewedExercises(libraryOwner.id);
    const exerciseReviewLine = describeLibraryReviewChanges({
      exercisesHidden,
      exercisesTagged,
      drillsHidden: 0,
      drillsRenamed: 0,
      drillInstructionsCorrected: 0,
    });
    if (exerciseReviewLine) console.log(exerciseReviewLine);
  }

  // The throwing-workload exercises (2026-11-22) live in their own module; see its header.
  const throwingCreated = await seedThrowingWorkloadExercises(libraryOwner.id);
  if (throwingCreated > 0) console.log(`Created ${throwingCreated} throwing-workload exercise(s).`);

  // THE FORGE SEASON PROGRAMS (2026-11-22), after the library review so every name resolves
  // against the library as it is now. Created once by name, UNPOSTED until Scott posts each one.
  // See server/seed-season-programs.ts.
  const seasonPrograms = await seedSeasonPrograms(libraryOwner.id);
  if (seasonPrograms.created.length > 0) {
    console.log(`Created ${seasonPrograms.created.length} Forge season program(s), unposted.`);
  }
  // Camera test programs for the calibration account, unposted. See the module's header.
  const cameraPrograms = await seedAdminCameraPrograms(libraryOwner.id);
  if (cameraPrograms.created.length > 0) {
    console.log(`Created camera test program(s), unposted: ${cameraPrograms.created.join(", ")}.`);
  }
  if (cameraPrograms.missingExercises.length > 0) {
    console.warn(`Camera test programs: exercise name(s) not in the visible library: ${cameraPrograms.missingExercises.join(", ")}.`);
  }
  // Programs written for one named account (by email hash, never the address). See the module.
  const accountPrograms = await seedAccountPrograms(libraryOwner.id);
  for (const made of accountPrograms.created) {
    console.log(`Created program "${made.name}" for user ${made.ownerId}.`);
  }
  for (const change of accountPrograms.renamed) {
    console.log(`Renamed program "${change.from}" to "${change.to}" for user ${change.ownerId}.`);
  }
  for (const failure of accountPrograms.failed) console.warn(`Account programs: could not create ${failure}`);
  if (accountPrograms.accountsNotFound > 0) {
    console.warn(`Account programs: ${accountPrograms.accountsNotFound} named account(s) not found; tried again next deploy.`);
  }
  if (accountPrograms.missingExercises.length > 0) {
    console.warn(`Account programs: exercise name(s) not in the visible library: ${accountPrograms.missingExercises.join(", ")}.`);
  }
  if (seasonPrograms.unresolved.length > 0) {
    console.warn(`Season programs: ${seasonPrograms.unresolved.length} exercise name(s) not in the visible library were skipped.`);
  }
  const postedSeasonPrograms = await postSeasonProgramsOnce(libraryOwner.id);
  if (postedSeasonPrograms !== null) console.log(`Posted ${postedSeasonPrograms} Forge season program(s) (one time, on Scott's word).`);
  const postedNewPrograms = await postSeasonProgramsOnce(libraryOwner.id, undefined, POST_PROGRAMS_2027_01_01_MARKER);
  if (postedNewPrograms !== null) console.log(`Posted ${postedNewPrograms} Forge program(s) added since 2026-11-22 (one time, on Scott's word, 2027-01-01).`);
  // The age lines come out of the programs already stored (2026-11-22, Scott: "age doesn't matter
  // in the weight room, its about weight room proficiency"). Exact-match guarded, once.
  const ageLines = await rewriteSeasonProgramAgeLinesOnce(libraryOwner.id);
  if (ageLines !== null) {
    console.log(
      `Season program age lines: rewrote ${ageLines.descriptions} description(s) and ${ageLines.layerNotes} layer note(s); left ${ageLines.leftAlone} edited text(s) alone.`,
    );
  }

  const blockPhases = await fillSeasonBlockPhasesOnce(libraryOwner.id);
  if (blockPhases !== null) console.log(`Season program block phases: filled ${blockPhases} block(s) (one time).`);

  // One take taught the skeleton on every save of its day (2026-12-17); keep one copy of each reading.
  const repairedSkeletons = await repairRepeatedBoneReadingsOnce();
  const sportsAligned = await alignStoredSportSpellings();
  // Printed on EVERY deploy, zero included: a silent log cannot tell "nothing needed changing"
  // from "the step never ran".
  console.log(
    `Stored sports: checked ${sportsAligned.checked} spelling(s), moved ${sportsAligned.changed} row(s) to the list's spelling, ${sportsAligned.offList} spelling(s) not on the list (kept as typed).`,
  );
  if (repairedSkeletons !== null) console.log(`Body memory: took repeated readings out of ${repairedSkeletons} account(s) (one time).`);

  // One-time production fixup: promote scott.morrow@live.com to admin and
  // hand over the exercise library so it becomes the official Forge-branded
  // set (shared with every coach, editable only by the admin) instead of
  // living under the demo coach account. Fully idempotent -- both steps
  // no-op on every subsequent deploy once already applied.
  // scott ?? demoAdmin, the same Forge identity the skill bank, the classes
  // and the flagship program all fall back to. The handoff used to run only
  // when scott's account existed, which left every other environment with
  // the whole library still owned by the demo COACH -- and "Forge-official"
  // is derived from admin ownership, so a Free Agent (who sees their own
  // exercises plus admins', never a coach's) got an empty exercise library,
  // an empty picker in their own program builder, and a 404 from every
  // /api/athlete/exercises/:id, while still being shown the Forge-official
  // PROGRAMS that the fallback at the bottom of this file did hand over.
  // The last handoff from the retired demo coach ran on every environment before 2026-10-28;
  // the reinstated demo coach owns nothing Forge-official and nothing is transferred off them.

  // Skills system: seed the Forge official Skill Bank with real
  // baseball/softball drills across all six skill-taxonomy categories (see
  // SKILL_TYPES in client/src/lib/skill-taxonomy.ts). Unlike the strength
  // exercise library above, there's no legacy "seeded under the demo coach,
  // transferred later" history to replicate -- these go straight to
  // whichever admin currently owns the official Forge library
  // (scott.morrow@live.com in production, the demo admin locally) so every
  // coach sees them immediately via getVisibleSkillExercisesForCoach's
  // admin-ownership union.
  {
    const skillLibraryOwner = forgeOwner;
    // The one duplicate name in the skill library, renamed by sport BEFORE the name set below is
    // read, so a database already holding two "Cone Weave Dribbling" rows renames them rather
    // than being given two more (server/library-review.ts).
    const drillsRenamed = await renameDuplicateSkillDrills(skillLibraryOwner.id);
    const allSkillExercises = await storage.getAllSkillExercises();
    const existingSkillNames = new Set(allSkillExercises.map((e) => e.name));

    const seedSkillDrills: Array<{
      name: string;
      skillType: string;
      equipment: string[];
      instructions: string;
    }> = [
      // Hitting
      {
        name: "Tee Work - Inside Pitch",
        skillType: "Hitting",
        equipment: ["Batting Tee", "Balls"],
        instructions:
          "Set the tee on the inside third of the plate and work on keeping the barrel inside the ball, driving it to the pull side.",
      },
      {
        name: "Tee Work - Outside Pitch",
        skillType: "Hitting",
        equipment: ["Batting Tee", "Balls"],
        instructions:
          "Set the tee on the outside third and practice staying back to drive the ball the other way without pulling off.",
      },
      {
        name: "Front Toss",
        skillType: "Hitting",
        equipment: ["Screen", "Balls"],
        instructions:
          "Coach flips underhand from the side behind an L-screen; focus on timing the load to the toss.",
      },
      {
        name: "Soft Toss",
        skillType: "Hitting",
        equipment: ["Balls", "Net"],
        instructions:
          "Partner tosses from a 45-degree angle into a net; work on a short, direct path to contact.",
      },
      {
        name: "Live Batting Practice",
        skillType: "Hitting",
        equipment: ["Bat", "Balls", "Screen"],
        instructions:
          "Full-speed pitches from a mound or machine; track pitch recognition and apply game-speed timing.",
      },
      {
        name: "One-Hand Drill",
        skillType: "Hitting",
        equipment: ["Bat", "Tee"],
        instructions:
          "Hit off a tee using only the top hand to isolate and strengthen the direction of the swing path.",
      },
      {
        name: "Walk-Up Swing Drill",
        skillType: "Hitting",
        equipment: ["Bat", "Tee or Toss"],
        instructions:
          "Start with feet together, stride into the box as the ball is delivered to build a rhythmic load and stride.",
      },
      {
        name: "Load and Stride Drill",
        skillType: "Hitting",
        equipment: ["Bat"],
        instructions:
          "Shadow-swing focusing on a controlled weight shift back before striding forward, no ball.",
      },
      {
        name: "Two-Strike Approach Drill",
        skillType: "Hitting",
        equipment: ["Bat", "Balls", "Screen"],
        instructions:
          "Simulate two-strike counts, choking up and shortening the swing to protect the plate.",
      },
      {
        name: "Opposite Field Hitting Drill",
        skillType: "Hitting",
        equipment: ["Bat", "Balls", "Tee or Toss"],
        instructions: "Work pitches on the outer half specifically to drive the ball the opposite way.",
      },
      {
        name: "High Tee Drill (Top Hand Path)",
        skillType: "Hitting",
        equipment: ["Tee (raised)", "Balls"],
        instructions:
          "Set the tee at chest height to train the top hand's path staying above the ball into contact.",
      },
      {
        name: "Bunt Placement Drill",
        skillType: "Hitting",
        equipment: ["Bat", "Balls", "Cones"],
        instructions: "Square around early and practice directing bunts to marked zones down each baseline.",
      },
      {
        name: "Overload/Underload Bat Drill",
        skillType: "Hitting",
        equipment: ["Weighted Bats"],
        instructions: "Alternate swings with a heavier and lighter bat to build bat speed through contrast training.",
      },
      {
        name: "Contact Point Drill",
        skillType: "Hitting",
        equipment: ["Tee", "Balls", "Cones"],
        instructions:
          "Move the tee to different contact points (front hip, middle, deep) to feel how location changes the swing.",
      },
      // Athletic position / movement prep (American Hitting Ch. 2)
      {
        name: "Athletic Stance Hold",
        skillType: "Hitting",
        equipment: ["None"],
        instructions:
          "Set up in an athletic hitting stance -- weight balanced over both feet, knees softly flexed, hands relaxed, eyes level -- and hold for 10-15 seconds, checking that balance stays centered rather than drifting onto the heels or toes.",
      },
      {
        name: "Stance-to-Load Walkthrough",
        skillType: "Hitting",
        equipment: ["Bat"],
        instructions:
          "Walk through the move from a static stance into the load position in slow motion, feeling weight shift onto the back side without losing head position or upper-body posture.",
      },
      {
        name: "Ground Force Hop-to-Stance Drill",
        skillType: "Hitting",
        equipment: ["None"],
        instructions:
          "Perform a small two-foot hop and stick the landing directly into an athletic hitting stance, training the body to feel the ground push back rather than sink passively into it.",
      },
      {
        name: "Posture Line Drill",
        skillType: "Hitting",
        equipment: ["Mirror or Phone Camera"],
        instructions:
          "Set up in the stance and check that the spine angle from head through hips stays consistent from setup through the load, using video or a mirror for instant feedback.",
      },
      // Pitch recognition (American Hitting Ch. 3)
      {
        name: "Colored-Ball Recognition Drill",
        skillType: "Hitting",
        equipment: ["Colored Training Balls", "Tee or Toss"],
        instructions:
          "Coach mixes different colored balls into toss or front-toss work and calls for the color after each swing, forcing the hitter to actually track and identify the ball instead of just reacting to motion.",
      },
      {
        name: "Front Toss Recognition Drill",
        skillType: "Hitting",
        equipment: ["Screen", "Balls"],
        instructions:
          "From a short front-toss distance, the coach mixes locations without warning; the hitter calls out \"in\" or \"away\" as the pitch is released, before deciding whether to swing.",
      },
      {
        name: "Velocity Variation Round",
        skillType: "Hitting",
        equipment: ["Machine or Coach Arm", "Balls"],
        instructions:
          "Coach or machine randomly changes speed between pitches within a round, training the hitter's eyes and rhythm to adjust to velocity changes rather than lock into one fixed tempo.",
      },
      {
        name: "Take/Swing Decision Drill",
        skillType: "Hitting",
        equipment: ["Balls", "Screen"],
        instructions:
          "Hitter loads on every pitch but only swings at balls in a defined zone, calling \"take\" out loud on pitches left alone to reinforce plate discipline under real timing pressure.",
      },
      {
        name: "Ball/Strike Recognition Drill",
        skillType: "Hitting",
        equipment: ["Balls", "Screen or Machine"],
        instructions:
          "Pitches are thrown at or near the edges of the zone; the hitter calls ball or strike before the pitch reaches the plate, training early recognition independent of swinging.",
      },
      // Timing, rhythm & swing tempo (American Hitting Ch. 4)
      {
        name: "Pause-and-Go Load Drill",
        skillType: "Hitting",
        equipment: ["Bat", "Tee or Toss"],
        instructions:
          "Hitter pauses briefly at the top of the load before continuing into the swing, isolating the rhythm that connects the load to the launch.",
      },
      {
        name: "Timing-Window Toss Drill",
        skillType: "Hitting",
        equipment: ["Balls", "Net"],
        instructions:
          "Partner tosses on an irregular count instead of a fixed rhythm, so the hitter has to trigger their load off the toss itself rather than a memorized beat.",
      },
      {
        name: "Rhythm-to-Launch Drill",
        skillType: "Hitting",
        equipment: ["Bat"],
        instructions:
          "Shadow-swing while counting the rhythm out loud through the load and into the swing to build a repeatable internal tempo.",
      },
      {
        name: "Variable-Speed Batting Practice",
        skillType: "Hitting",
        equipment: ["Machine or Coach Arm", "Balls"],
        instructions:
          "Round of batting practice where pitch speed changes every 2-3 pitches without announcement, forcing late timing adjustments instead of pre-set timing.",
      },
      {
        name: "Two-Speed Front Toss Drill",
        skillType: "Hitting",
        equipment: ["Screen", "Balls"],
        instructions:
          "Coach alternates a slow toss and a quick toss back to back so the hitter has to feel the difference in how early or late their load needs to start.",
      },
      // Creating power athletically (American Hitting Ch. 5)
      {
        name: "Rotational Med Ball Scoop Throw",
        skillType: "Hitting",
        equipment: ["Medicine Ball"],
        instructions:
          "From an athletic hitting stance, load and rotate to throw the medicine ball out in front like a swing, training hip-to-hand sequencing.",
      },
      {
        name: "Standing Rotational Med Ball Throw",
        skillType: "Hitting",
        equipment: ["Medicine Ball", "Wall or Partner"],
        instructions:
          "Facing a wall or partner, rotate the hips first and let the throw follow, emphasizing that the lower half initiates the movement before the hands and arms.",
      },
      {
        name: "Resisted Rotation Drill",
        skillType: "Hitting",
        equipment: ["Resistance Band", "Anchor Point"],
        instructions:
          "Anchor a band at hip height behind the hitter and swing against the resistance to train explosive hip rotation strength through the swing path.",
      },
      {
        name: "Max-Intent Tee Rounds",
        skillType: "Hitting",
        equipment: ["Tee", "Balls"],
        instructions:
          "Take a set number of swings off the tee at full, competitive effort, focusing on the fastest controlled bat speed rather than mechanics, then rest and repeat.",
      },
      // Adjustability & off-speed hitting (American Hitting Ch. 7)
      {
        name: "Fastball/Changeup Recognition Rounds",
        skillType: "Hitting",
        equipment: ["Balls", "Screen or Machine"],
        instructions:
          "Coach mixes fastballs and changeups (same arm speed, different velocity) without pattern; hitter stays back and lets the ball travel before committing.",
      },
      {
        name: "Random Pitch Sequence Drill",
        skillType: "Hitting",
        equipment: ["Balls", "Screen or Machine"],
        instructions:
          "Coach throws random combinations of pitch types and locations in no set order across a round to simulate the unpredictability of a real at-bat.",
      },
      {
        name: "Breaking Ball Recognition Drill",
        skillType: "Hitting",
        equipment: ["Balls", "Screen or Machine"],
        instructions:
          "Coach mixes in pitches that break or change plane; the hitter tracks spin and trajectory out of the hand and calls \"breaking ball\" before deciding to swing.",
      },
      {
        name: "Competitive At-Bat Simulation",
        skillType: "Hitting",
        equipment: ["Balls", "Screen or Machine"],
        instructions:
          "Live simulated at-bats where the hitter reacts to an unknown sequence of pitch types thrown in random order, with each at-bat scored as a competitive result -- good decision, hit, or miss.",
      },
      // Fielding
      {
        name: "Short Hop Fielding Drill",
        skillType: "Fielding",
        equipment: ["Glove", "Balls"],
        instructions:
          "Partner throws or rolls balls that bounce just in front of the glove; work on soft hands absorbing the short hop.",
      },
      {
        name: "Backhand Fielding Drill",
        skillType: "Fielding",
        equipment: ["Glove", "Balls"],
        instructions: "Field ground balls hit to the backhand side, working on footwork to get the glove out in front.",
      },
      {
        name: "Forehand Fielding Drill",
        skillType: "Fielding",
        equipment: ["Glove", "Balls"],
        instructions: "Field balls hit to the glove side, staying low and funneling the ball to the center of the body.",
      },
      {
        name: "Barehand Charge Drill",
        skillType: "Fielding",
        equipment: ["Balls (no glove)"],
        instructions:
          "Charge slow rollers and field them barehand, fielding off the glove-side foot for a quick transfer and throw.",
      },
      {
        name: "Double Play Turn Drill",
        skillType: "Fielding",
        equipment: ["Glove", "Balls", "Bases"],
        instructions: "Practice receiving a feed at second base and completing the pivot and throw to first.",
      },
      {
        name: "First Base Scoop Drill",
        skillType: "Fielding",
        equipment: ["Glove", "Balls"],
        instructions:
          "Practice scooping short-hop and in-the-dirt throws at first base, working footwork to stay on the bag.",
      },
      {
        name: "Pop Fly Communication Drill",
        skillType: "Fielding",
        equipment: ["Glove", "Balls"],
        instructions: "Two or more fielders call loudly for a fly ball to practice communication and avoid collisions.",
      },
      {
        name: "Slow Roller Drill",
        skillType: "Fielding",
        equipment: ["Glove", "Balls"],
        instructions: "Charge a slow-hit ground ball, field it on the move, and make an accurate off-balance throw.",
      },
      {
        name: "Bunt Fielding Drill",
        skillType: "Fielding",
        equipment: ["Glove", "Balls"],
        instructions:
          "Infielders and pitchers practice charging bunts, barehanding, and making a quick throw to the correct base.",
      },
      {
        name: "Wall Ball Reaction Drill",
        skillType: "Fielding",
        equipment: ["Wall", "Ball"],
        instructions: "Throw the ball against a wall at varying angles and speeds to react and field quick rebounds.",
      },
      {
        name: "Ground Ball Angles Drill",
        skillType: "Fielding",
        equipment: ["Glove", "Balls", "Cones"],
        instructions: "Field ground balls from varied angles to train proper angle of approach and shuffle-step positioning.",
      },
      {
        name: "Diving Drill (Lateral Range)",
        skillType: "Fielding",
        equipment: ["Glove", "Balls", "Mats"],
        instructions:
          "Roll or hit balls just out of reach to either side, working the extension dive and quick recovery to a knee.",
      },
      {
        name: "Glove-to-Hand Transfer Drill",
        skillType: "Fielding",
        equipment: ["Glove", "Balls"],
        instructions: "Field a ball and practice a rapid, clean transfer from glove to throwing hand without wasted motion.",
      },
      // Throwing
      {
        name: "Long Toss Progression",
        skillType: "Throwing",
        equipment: ["Balls", "Open Field"],
        instructions:
          "Gradually increase throwing distance with an arc, then work back down with a flatter, more direct throw.",
      },
      {
        name: "Crow Hop Throwing Drill",
        skillType: "Throwing",
        equipment: ["Balls"],
        instructions:
          "Practice the crow-hop footwork pattern (skip-step into throw) to generate momentum on outfield throws.",
      },
      {
        name: "Rapid Fire Throws",
        skillType: "Throwing",
        equipment: ["Balls", "Partner"],
        instructions: "Two partners throw back and forth quickly at short distance to build quick hands and a fast release.",
      },
      {
        name: "One-Knee Throwing Drill",
        skillType: "Throwing",
        equipment: ["Balls", "Partner"],
        instructions:
          "Throw from a kneeling position to isolate the arm path and upper body mechanics without the lower half.",
      },
      {
        name: "Wall Throw Drill",
        skillType: "Throwing",
        equipment: ["Ball", "Wall"],
        instructions: "Throw against a wall and field the rebound solo to repeat proper arm mechanics at high volume.",
      },
      {
        name: "Quick Release Drill",
        skillType: "Throwing",
        equipment: ["Balls", "Partner"],
        instructions: "Emphasize getting rid of the ball as fast as possible after the catch, minimizing extra glove movement.",
      },
      {
        name: "Turn and Burn Drill (Outfield)",
        skillType: "Throwing",
        equipment: ["Balls"],
        instructions: "Outfielder fields the ball on the run and immediately turns the hips to throw without resetting the feet.",
      },
      {
        name: "Jump Throw Drill (Infield)",
        skillType: "Throwing",
        equipment: ["Glove", "Balls"],
        instructions: "Field in the hole and practice a jump-throw to generate arm strength and carry on off-balance throws.",
      },
      {
        name: "4-Seam Grip Accuracy Drill",
        skillType: "Throwing",
        equipment: ["Balls", "Target or Net"],
        instructions: "Throw at a fixed target focusing on a clean four-seam grip and consistent release point for accuracy.",
      },
      {
        name: "Reverse Throws (Arm Care)",
        skillType: "Throwing",
        equipment: ["Light Ball or Towel"],
        instructions: "Perform the throwing motion in reverse, decelerating patterns as a light arm-care warmup routine.",
      },
      {
        name: "Shuffle Throw Drill",
        skillType: "Throwing",
        equipment: ["Glove", "Balls"],
        instructions: "Field a ball moving laterally and practice a quick shuffle of the feet before delivering an accurate throw.",
      },
      {
        name: "Relay Throw Drill",
        skillType: "Throwing",
        equipment: ["Balls", "Multiple Players"],
        instructions: "Outfielder throws to a relay man who redirects the throw to a base, working exchange speed and accuracy.",
      },
      {
        name: "Pull-Down Throwing Drill",
        skillType: "Throwing",
        equipment: ["Balls", "Radar Gun (optional)"],
        instructions:
          "Short-distance, max-effort throws off a small crow hop to build arm strength and measure throwing velocity.",
      },
      // Catching
      {
        name: "Receiving Drill - Framing",
        skillType: "Catching",
        equipment: ["Catcher's Gear", "Balls"],
        instructions: "Receive pitches on the edges of the zone, working quiet hands and a subtle glove turn to frame strikes.",
      },
      {
        name: "Blocking Balls in the Dirt",
        skillType: "Catching",
        equipment: ["Catcher's Gear", "Balls"],
        instructions: "Drop to the block position on pitches thrown short-hop to smother the ball in front of the plate.",
      },
      {
        name: "Pop-Time Transfer Drill",
        skillType: "Catching",
        equipment: ["Catcher's Gear", "Balls", "Stopwatch"],
        instructions:
          "Receive a pitch and time the transfer/throw to second base, working to shave time off the exchange.",
      },
      {
        name: "Blocking Drill - Two Knee",
        skillType: "Catching",
        equipment: ["Catcher's Gear", "Balls"],
        instructions:
          "Practice the two-knee blocking stance for pitches in the dirt, rounding the shoulders to keep the ball in front.",
      },
      {
        name: "Framing Low Strikes Drill",
        skillType: "Catching",
        equipment: ["Catcher's Gear", "Balls"],
        instructions: "Set up low in the zone and work receiving low strikes without stabbing downward at the pitch.",
      },
      {
        name: "Bare-Hand Transfer Drill",
        skillType: "Catching",
        equipment: ["Catcher's Gear", "Balls"],
        instructions:
          "Practice pulling the throwing hand out of the glove quickly on the transfer to speed up throws to bases.",
      },
      {
        name: "Passed Ball Recovery Drill",
        skillType: "Catching",
        equipment: ["Catcher's Gear", "Balls", "Backstop"],
        instructions: "Simulate a ball getting past the catcher and practice the sprint, recovery, and throw home.",
      },
      {
        name: "Throw-Down to Second Drill",
        skillType: "Catching",
        equipment: ["Catcher's Gear", "Balls", "Bases"],
        instructions: "From the crouch, receive and throw down to second base focusing on footwork out of the stance.",
      },
      {
        name: "Backpick Drill",
        skillType: "Catching",
        equipment: ["Catcher's Gear", "Balls"],
        instructions: "Practice a quick backpick throw to first or third base to keep runners honest on their leads.",
      },
      {
        name: "One-Hand Catching Drill",
        skillType: "Catching",
        equipment: ["Catcher's Gear", "Balls"],
        instructions:
          "Receive pitches with the throwing hand tucked behind the back to build confidence in one-handed receiving.",
      },
      {
        name: "Pitch Tracking Drill",
        skillType: "Catching",
        equipment: ["Catcher's Gear", "Balls"],
        instructions:
          "Track the ball fully into the glove without peeking at the target early, improving focus through the catch.",
      },
      {
        name: "Blocking Drill - Lateral Movement",
        skillType: "Catching",
        equipment: ["Catcher's Gear", "Balls"],
        instructions:
          "Block pitches thrown to either side of the plate, working the shuffle needed to square the body to the ball.",
      },
      {
        name: "Catcher Footwork Reset Drill",
        skillType: "Catching",
        equipment: ["Catcher's Gear"],
        instructions: "Practice quickly resetting the feet into a strong throwing base immediately after receiving a pitch.",
      },
      // Footwork
      {
        name: "Ladder Drill - Infield Feet",
        skillType: "Footwork",
        equipment: ["Agility Ladder"],
        instructions: "Run quick-feet ladder patterns to build the fast, choppy footwork needed for infield range.",
      },
      {
        name: "First-Step Quickness Drill",
        skillType: "Footwork",
        equipment: ["Cones"],
        instructions: "React to a visual or verbal cue and explode the first step in a random direction to train reaction time.",
      },
      {
        name: "Crossover Step Drill",
        skillType: "Footwork",
        equipment: ["Cones"],
        instructions: "Practice the crossover step used to cover ground laterally on balls hit into the gap or hole.",
      },
      {
        name: "Base Running - Turn at First",
        skillType: "Footwork",
        equipment: ["Bases"],
        instructions:
          "Run through first base, working a proper banana-shaped turn to be in position to advance on an overthrow.",
      },
      {
        name: "Lead-Off and Return Drill",
        skillType: "Footwork",
        equipment: ["Bases"],
        instructions: "Practice taking a secondary lead and diving or sprinting back safely on a pickoff throw.",
      },
      {
        name: "Rounding Bases Drill",
        skillType: "Footwork",
        equipment: ["Bases"],
        instructions: "Run the bases at full speed, working the footwork to round each bag efficiently without losing speed.",
      },
      {
        name: "Shuffle Step Fielding Drill",
        skillType: "Footwork",
        equipment: ["Cones"],
        instructions:
          "Practice the low, wide shuffle step infielders and outfielders use to move laterally while staying balanced.",
      },
      {
        name: "Drop Step Drill (Outfield)",
        skillType: "Footwork",
        equipment: ["Cones"],
        instructions: "Work the outfielder's first-step drop and turn to run down balls hit over the head.",
      },
      {
        name: "Pivot Footwork Drill (Middle Infield)",
        skillType: "Footwork",
        equipment: ["Glove", "Balls", "Bases"],
        instructions: "Practice the different pivot footwork options at second base for turning a double play.",
      },
      {
        name: "Steal Break Drill",
        skillType: "Footwork",
        equipment: ["Bases", "Stopwatch"],
        instructions: "Practice the first-step burst out of a lead when stealing a base, timing the break for efficiency.",
      },
      {
        name: "Home to First Sprint Drill",
        skillType: "Footwork",
        equipment: ["Bases", "Stopwatch"],
        instructions: "Sprint from home plate to first base at game speed, timing the run to track improvement.",
      },
      {
        name: "Angle Route Drill (Outfield)",
        skillType: "Footwork",
        equipment: ["Cones", "Balls"],
        instructions: "Take proper pursuit angles to fly balls hit to either gap instead of running a direct, inefficient path.",
      },
      {
        name: "Split-Step Timing Drill",
        skillType: "Footwork",
        equipment: ["Balls"],
        instructions: "Practice timing a split-step (small hop) as the ball is hit to be ready to move in any direction.",
      },
      // Pitching
      {
        name: "Bullpen Session - Fastball Command",
        skillType: "Pitching",
        equipment: ["Mound", "Balls", "Catcher"],
        instructions: "Throw a structured bullpen focused on locating the fastball to specific quadrants of the zone.",
      },
      {
        name: "Towel Drill",
        skillType: "Pitching",
        equipment: ["Towel"],
        instructions: "Go through the full pitching motion snapping a towel instead of a ball to groove arm-path mechanics.",
      },
      {
        name: "Balance Point Drill",
        skillType: "Pitching",
        equipment: ["None"],
        instructions: "Lift the leg to the balance point and hold to reinforce a stable, controlled leg lift before driving forward.",
      },
      {
        name: "Long Toss for Pitchers",
        skillType: "Pitching",
        equipment: ["Balls", "Open Field"],
        instructions: "Extend throwing distance to build arm strength as part of a between-starts throwing program.",
      },
      {
        name: "Change-Up Grip and Feel Drill",
        skillType: "Pitching",
        equipment: ["Balls"],
        instructions: "Throw change-ups at short distance focusing purely on grip and release feel rather than velocity.",
      },
      {
        name: "Curveball Spin Drill",
        skillType: "Pitching",
        equipment: ["Balls", "Spin Indicator (optional)"],
        instructions: "Throw curveballs focusing on consistent spin direction and finishing the pitch out in front.",
      },
      {
        name: "Slide Step Drill (Runners On)",
        skillType: "Pitching",
        equipment: ["Mound", "Balls"],
        instructions: "Practice a quickened leg lift and delivery to hold runners on base while maintaining pitch quality.",
      },
      {
        name: "Pickoff Move Drill - First Base",
        skillType: "Pitching",
        equipment: ["Mound", "Bases"],
        instructions: "Practice the pickoff move to first base, working quick, deceptive footwork within the rules.",
      },
      {
        name: "Fielding Position Drill (PFP)",
        skillType: "Pitching",
        equipment: ["Glove", "Balls"],
        instructions: "Practice fielding comebackers and bunts off the mound and making accurate throws to each base.",
      },
      {
        name: "Mound Repeat Drill",
        skillType: "Pitching",
        equipment: ["Mound", "Balls"],
        instructions: "Throw consecutive pitches focusing on repeating the exact same arm slot and release point each time.",
      },
      {
        name: "Stride Length Drill",
        skillType: "Pitching",
        equipment: ["Mound", "Tape Measure (optional)"],
        instructions: "Mark and check stride length down the mound to build a consistent, athletic stride every pitch.",
      },
      {
        name: "Glove-Side Command Drill",
        skillType: "Pitching",
        equipment: ["Balls", "Target or Net"],
        instructions: "Throw specifically to the glove-side edge of the plate to build command away from the arm side.",
      },
      {
        name: "Rocker Drill (Weight Transfer)",
        skillType: "Pitching",
        equipment: ["None"],
        instructions: "Rock weight back onto the drive leg and then transfer forward to reinforce proper sequencing off the rubber.",
      },
      {
        name: "Bullpen Session - Off-Speed Mix",
        skillType: "Pitching",
        equipment: ["Mound", "Balls", "Catcher"],
        instructions: "Throw a bullpen mixing fastballs with off-speed pitches to simulate real at-bat sequencing.",
      },
    ];

    for (const drill of seedSkillDrills) {
      if (existingSkillNames.has(drill.name)) continue;
      await storage.createSkillExercise(skillLibraryOwner.id, {
        ...drill,
        sports: ["Baseball", "Softball"],
        videoUrl: skillVideoSearchUrl(drill.name),
      });
    }

    // Multi-sport expansion: real, sport-technical drills across the 10
    // sports with a genuine technical-skill vocabulary worth camera-based
    // mechanics review (see the skillType additions in skill-taxonomy.ts).
    // Deliberately excludes strength/conditioning-dominant sports
    // (Powerlifting, Cross Country, Cycling, Rowing) -- those are already
    // covered by the Strength exercise library, not this one. Each item
    // carries its own `sports` tag (unlike the uniform Baseball/Softball
    // tag above) since these aren't one shared sport's content -- and the
    // trailing "Athletic Footwork & Agility" block deliberately tags
    // several sports per drill, the cross-sport overlap the picker's Sport
    // accordion is built to surface.
    const multiSportSkillDrills: Array<{
      name: string;
      skillType: string;
      sports: string[];
      equipment: string[];
      instructions: string;
    }> = [
      // ============ BASKETBALL (~45) ============
      // Shooting
      { name: "Form Shooting - Close Range", skillType: "Shooting", sports: ["Basketball"], equipment: ["Basketball"], instructions: "Shoot one-handed from 3 feet, focusing on a high release and full wrist snap before stepping back once form is consistent." },
      { name: "Catch-and-Shoot Reps", skillType: "Shooting", sports: ["Basketball"], equipment: ["Basketball", "Partner"], instructions: "Catch a pass on the move and get the shot off within one dribble or less, feet already squared before the catch." },
      { name: "Off-the-Dribble Pull-Up", skillType: "Shooting", sports: ["Basketball"], equipment: ["Basketball"], instructions: "Attack off one or two dribbles and rise into a balanced jump shot, landing in the same spot you jumped from." },
      { name: "Free Throw Routine Reps", skillType: "Shooting", sports: ["Basketball"], equipment: ["Basketball"], instructions: "Repeat the exact same pre-shot routine every rep -- same number of dribbles, same breath, same release -- to build a reliable pressure habit." },
      { name: "Spot-Up Shooting Circuit", skillType: "Shooting", sports: ["Basketball"], equipment: ["Basketball", "Partner"], instructions: "Rotate through 5 perimeter spots, catching and shooting from each before moving to the next." },
      { name: "Floater/Runner Finishing", skillType: "Shooting", sports: ["Basketball"], equipment: ["Basketball"], instructions: "Attack the paint off two feet or one, releasing a soft touch shot over an imagined shot-blocker before contact." },
      { name: "Step-Back Jumper", skillType: "Shooting", sports: ["Basketball"], equipment: ["Basketball"], instructions: "Drive, plant, and push off to create separation backward into a squared, balanced jumper." },
      { name: "Corner Three Reps", skillType: "Shooting", sports: ["Basketball"], equipment: ["Basketball", "Partner"], instructions: "Catch on the move from the corner and release quickly -- the shortest three-point shot demands the fastest release." },
      { name: "Contested Shot Reps", skillType: "Shooting", sports: ["Basketball"], equipment: ["Basketball", "Partner"], instructions: "A partner closes out with a hand up on every rep -- focus on staying balanced and not fading away from a normal shot." },
      { name: "Mikan Drill", skillType: "Shooting", sports: ["Basketball"], equipment: ["Basketball"], instructions: "Alternate finishing layups off the glass on each side of the rim without the ball touching the ground, building both-hands finishing." },
      // Ball Handling
      { name: "Stationary Two-Ball Dribbling", skillType: "Ball Handling", sports: ["Basketball"], equipment: ["Basketball"], instructions: "Dribble two balls simultaneously in place, alternating pound and crossover patterns without looking down." },
      { name: "Crossover Series", skillType: "Ball Handling", sports: ["Basketball"], equipment: ["Basketball"], instructions: "Chain in-and-out, crossover, and behind-the-back moves stationary, then walking, then at full speed." },
      { name: "Full-Court Speed Dribble", skillType: "Ball Handling", sports: ["Basketball"], equipment: ["Basketball"], instructions: "Push the ball ahead with the dominant hand at a sprint pace, keeping the dribble low and controlled." },
      { name: "Cone Weave Dribbling (Basketball)", skillType: "Ball Handling", sports: ["Basketball"], equipment: ["Basketball", "Cones"], instructions: "Weave through a line of cones using a crossover or between-the-legs move at each one, changing hands every touch." },
      { name: "Two-Ball Alternating Dribble", skillType: "Ball Handling", sports: ["Basketball"], equipment: ["Basketball"], instructions: "Dribble two balls at alternating heights and rhythms to build independent hand control." },
      { name: "Pressure Dribbling vs. Defender", skillType: "Ball Handling", sports: ["Basketball"], equipment: ["Basketball", "Partner"], instructions: "A live defender applies ball pressure while the ball handler works to protect the ball and change speeds." },
      { name: "Between-the-Legs Combo", skillType: "Ball Handling", sports: ["Basketball"], equipment: ["Basketball"], instructions: "Chain between-the-legs dribbles into a hesitation move, walking then at game speed." },
      { name: "Change-of-Pace Attack Dribble", skillType: "Ball Handling", sports: ["Basketball"], equipment: ["Basketball", "Cones"], instructions: "Drive at a cone simulating a defender, decelerate hard, then explode past it at full speed." },
      { name: "One-Hand Dribble Tag", skillType: "Ball Handling", sports: ["Basketball"], equipment: ["Basketball", "Partner"], instructions: "Two players dribble in a confined space, each trying to knock the other's ball away while protecting their own." },
      { name: "Reaction Ball Handling", skillType: "Ball Handling", sports: ["Basketball"], equipment: ["Basketball", "Partner"], instructions: "Dribble while reacting to a partner's called-out direction or hand signal, forcing a live decision every few seconds." },
      // Passing
      { name: "Chest Pass Accuracy Reps", skillType: "Passing", sports: ["Basketball"], equipment: ["Basketball", "Wall"], instructions: "Snap crisp chest passes at a wall target, stepping into each pass with a full follow-through." },
      { name: "Bounce Pass Under Pressure", skillType: "Passing", sports: ["Basketball"], equipment: ["Basketball", "Partner"], instructions: "Deliver a bounce pass around a passive defender's outstretched arm, landing it two-thirds of the way to the receiver." },
      { name: "Outlet Pass Reps", skillType: "Passing", sports: ["Basketball"], equipment: ["Basketball", "Partner"], instructions: "Grab a rebound and fire a full-court outlet pass to a sprinting teammate before your feet fully reset." },
      { name: "No-Look Pass Reps", skillType: "Passing", sports: ["Basketball"], equipment: ["Basketball", "Partner"], instructions: "Practice disguising the pass direction with eyes while still delivering it accurately to the real target." },
      { name: "Skip Pass Reps", skillType: "Passing", sports: ["Basketball"], equipment: ["Basketball", "Partner"], instructions: "Fire a one-motion pass across the court to the far side, skipping the middle defender entirely." },
      { name: "Pick-and-Roll Passing Reps", skillType: "Passing", sports: ["Basketball"], equipment: ["Basketball", "Partner"], instructions: "Read a rolling screener's angle to the rim and deliver a pocket pass timed to their stride, not their stop." },
      { name: "Entry Pass to the Post", skillType: "Passing", sports: ["Basketball"], equipment: ["Basketball", "Partner"], instructions: "Deliver the ball to a post player on the correct hand (away from the defender) with a firm, one-motion pass." },
      { name: "Pivot-and-Pass Reps", skillType: "Passing", sports: ["Basketball"], equipment: ["Basketball", "Partner"], instructions: "Catch, pivot to find an open passing lane, and deliver -- building the habit of surveying the floor before passing on autopilot." },
      // Post Moves
      { name: "Drop Step Finish", skillType: "Post Moves", sports: ["Basketball"], equipment: ["Basketball"], instructions: "From the block, feel the defender's position, drop-step to the open side, and finish strong at the rim." },
      { name: "Up-and-Under Move", skillType: "Post Moves", sports: ["Basketball"], equipment: ["Basketball"], instructions: "Show a shot fake to draw the defender off their feet, then step through and finish underneath." },
      { name: "Jump Hook Reps", skillType: "Post Moves", sports: ["Basketball"], equipment: ["Basketball"], instructions: "Seal position on the block and release a one-motion jump hook, keeping the ball high and away from the defender's reach." },
      { name: "Post Spin Move", skillType: "Post Moves", sports: ["Basketball"], equipment: ["Basketball"], instructions: "Reverse pivot away from ball pressure into a spin that opens a clean path to the rim." },
      { name: "Face-Up Post Attack", skillType: "Post Moves", sports: ["Basketball"], equipment: ["Basketball"], instructions: "Catch on the block, square up facing the basket, and attack with a single power dribble to the rim." },
      { name: "Sealing and Positioning Drill", skillType: "Post Moves", sports: ["Basketball"], equipment: ["Basketball", "Partner"], instructions: "Practice using the lower body to seal a defender on their hip before the entry pass ever arrives." },
      { name: "Two-Ball Post Touch Drill", skillType: "Post Moves", sports: ["Basketball"], equipment: ["Basketball"], instructions: "Catch back-to-back post feeds and finish each one with a different move to build a real post-move counter." },
      { name: "Baby Hook Reps", skillType: "Post Moves", sports: ["Basketball"], equipment: ["Basketball"], instructions: "A short-range hook shot off one dribble from the block, releasing before the shoulder squares fully to the rim." },
      // Defense
      { name: "Defensive Slide Footwork", skillType: "Defense", sports: ["Basketball"], equipment: [], instructions: "Slide laterally in a low defensive stance without crossing the feet, staying square to an imaginary ball handler." },
      { name: "Closeout Footwork", skillType: "Defense", sports: ["Basketball"], equipment: [], instructions: "Sprint out of a help position under control, chopping the feet down into a balanced stance with a hand up on arrival." },
      { name: "On-Ball Containment Drill", skillType: "Defense", sports: ["Basketball"], equipment: ["Partner"], instructions: "Stay in front of a live ball handler for a set number of dribbles, mirroring their hips rather than the ball." },
      { name: "Help-and-Recover Drill", skillType: "Defense", sports: ["Basketball"], equipment: ["Partner"], instructions: "Step into the driving lane to help, then sprint back out to close on your original assignment before the pass arrives." },
      { name: "Box-Out Reps", skillType: "Defense", sports: ["Basketball"], equipment: ["Basketball", "Partner"], instructions: "Make contact and pivot into a low, wide base to seal a rebounder away from the ball before going to get it." },
      { name: "Charge Take Drill", skillType: "Defense", sports: ["Basketball"], equipment: ["Partner"], instructions: "Establish position early and take contact with a set, low base rather than a late, off-balance lunge." },
      { name: "Deny Position Footwork", skillType: "Defense", sports: ["Basketball"], equipment: ["Partner"], instructions: "Work on-ball-side denial positioning against an off-ball cutter, staying between the ball and the offensive player." },
      { name: "Shell Drill", skillType: "Defense", sports: ["Basketball"], equipment: ["Basketball", "Partner"], instructions: "Four defenders rotate on the pass, practicing help-side positioning and closing out as the ball moves around the perimeter." },
      { name: "Lateral Mirror Drill", skillType: "Defense", sports: ["Basketball"], equipment: ["Partner"], instructions: "Mirror a partner's random lateral movements in a defensive stance without a ball, purely for footwork and reaction." },

      // ============ SOCCER (~45) ============
      // Ball Control
      { name: "First Touch - Ground Ball", skillType: "Ball Control", sports: ["Soccer"], equipment: ["Soccer Ball", "Wall"], instructions: "Receive a rolling pass and cushion it into your next stride in one touch, without it bouncing away." },
      { name: "First Touch - Aerial Ball", skillType: "Ball Control", sports: ["Soccer"], equipment: ["Soccer Ball", "Partner"], instructions: "Cushion a dropping ball out of the air with the instep, chest, or thigh, killing its speed dead before the second touch." },
      { name: "Juggling Reps", skillType: "Ball Control", sports: ["Soccer"], equipment: ["Soccer Ball"], instructions: "Keep the ball off the ground using feet, thighs, and chest for a target number of consecutive touches." },
      { name: "Wall Passing - One Touch", skillType: "Ball Control", sports: ["Soccer"], equipment: ["Soccer Ball", "Wall"], instructions: "Pass into a wall and return it in one touch, alternating feet, to build fast, clean receiving under pressure of time." },
      { name: "Turn and Control Under Pressure", skillType: "Ball Control", sports: ["Soccer"], equipment: ["Soccer Ball", "Partner"], instructions: "Receive with a defender closing from behind and use the first touch to turn away from pressure in one motion." },
      { name: "Chest Control to Volley", skillType: "Ball Control", sports: ["Soccer"], equipment: ["Soccer Ball", "Partner"], instructions: "Cushion a thrown ball on the chest, let it drop, and strike a controlled volley before it hits the ground." },
      { name: "Sole Roll Control", skillType: "Ball Control", sports: ["Soccer"], equipment: ["Soccer Ball"], instructions: "Trap a passed ball under the sole of the foot and immediately roll it into space away from a defender." },
      { name: "Two-Touch Passing Circuit", skillType: "Ball Control", sports: ["Soccer"], equipment: ["Soccer Ball", "Partner"], instructions: "Limit every touch to control-then-pass, forcing a quick, decisive first touch on every rep." },
      { name: "Back Pressure Shielding", skillType: "Ball Control", sports: ["Soccer"], equipment: ["Soccer Ball", "Partner"], instructions: "Receive with your body between the ball and a defender applying pressure from behind, protecting it until support arrives." },
      // Dribbling
      { name: "Cone Weave Dribbling (Soccer)", skillType: "Dribbling", sports: ["Soccer"], equipment: ["Soccer Ball", "Cones"], instructions: "Weave through a tight line of cones using the inside and outside of both feet, keeping the ball close." },
      { name: "Step-Over Move", skillType: "Dribbling", sports: ["Soccer"], equipment: ["Soccer Ball"], instructions: "Circle the foot over the ball without touching it to sell a fake direction, then push off the opposite way." },
      { name: "Cruyff Turn", skillType: "Dribbling", sports: ["Soccer"], equipment: ["Soccer Ball"], instructions: "Fake a pass or shot, then drag the ball behind the standing leg to reverse direction in one motion." },
      { name: "1v1 Attacking Moves", skillType: "Dribbling", sports: ["Soccer"], equipment: ["Soccer Ball", "Partner"], instructions: "Attack a live defender in a small grid, working to beat them with a change of pace or direction rather than pure speed." },
      { name: "Close Control Sprint", skillType: "Dribbling", sports: ["Soccer"], equipment: ["Soccer Ball"], instructions: "Push the ball with quick, light touches at a full sprint, keeping it within playing distance the entire way." },
      { name: "Elastico Move", skillType: "Dribbling", sports: ["Soccer"], equipment: ["Soccer Ball"], instructions: "Push the ball out with the outside of the foot, then snap it back inside in one continuous motion to change direction." },
      { name: "Change of Direction Dribbling", skillType: "Dribbling", sports: ["Soccer"], equipment: ["Soccer Ball", "Cones"], instructions: "Dribble at a cone, plant, and cut sharply away at a new angle without slowing the ball down more than necessary." },
      { name: "Nutmeg Attempt Drill", skillType: "Dribbling", sports: ["Soccer"], equipment: ["Soccer Ball", "Partner"], instructions: "Work on selling a different move before slipping the ball through a defender's open stance." },
      { name: "Ball Mastery Circuit", skillType: "Dribbling", sports: ["Soccer"], equipment: ["Soccer Ball"], instructions: "Chain toe taps, sole rolls, and inside-outside touches in a stationary circuit to build raw foot-ball familiarity." },
      // Passing
      { name: "Long Diagonal Passing", skillType: "Passing", sports: ["Soccer"], equipment: ["Soccer Ball", "Partner"], instructions: "Strike a driven ball across a long diagonal distance, focusing on weight and accuracy over pure power." },
      { name: "Give-and-Go Passing", skillType: "Passing", sports: ["Soccer"], equipment: ["Soccer Ball", "Partner"], instructions: "Pass and immediately sprint into space to receive a return pass, building the timing of a one-two combination." },
      { name: "Through Ball Passing", skillType: "Passing", sports: ["Soccer"], equipment: ["Soccer Ball", "Partner"], instructions: "Time a pass into the space behind a defensive line for a teammate's run, not to their current position." },
      { name: "Switching the Field", skillType: "Passing", sports: ["Soccer"], equipment: ["Soccer Ball", "Partner"], instructions: "Strike a long, accurate pass from one side of the field to the other to change the point of attack." },
      { name: "One-Touch Passing Square", skillType: "Passing", sports: ["Soccer"], equipment: ["Soccer Ball", "Cones"], instructions: "Four players pass one-touch around a square, forcing quick decisions and accurate weight on every ball." },
      { name: "Driven Ball Passing", skillType: "Passing", sports: ["Soccer"], equipment: ["Soccer Ball", "Partner"], instructions: "Strike through the ball's center with a locked ankle to keep it low and firm over medium distance." },
      { name: "Chip Pass Accuracy", skillType: "Passing", sports: ["Soccer"], equipment: ["Soccer Ball", "Partner"], instructions: "Get underneath the ball with a stabbing motion to loft it over a defender and drop it at a teammate's feet." },
      { name: "Crossing from Wide Areas", skillType: "Passing", sports: ["Soccer"], equipment: ["Soccer Ball", "Partner"], instructions: "Deliver a driven or floated cross into the box from wide, aiming for a specific target zone in front of goal." },
      { name: "Back Pass to Keeper", skillType: "Passing", sports: ["Soccer"], equipment: ["Soccer Ball", "Partner"], instructions: "Practice a firm, controlled pass back to the goalkeeper under pressure, angled away from an onrushing attacker." },
      // Shooting
      { name: "Instep Drive Shooting", skillType: "Shooting", sports: ["Soccer"], equipment: ["Soccer Ball", "Net"], instructions: "Strike through the ball's center with the laces, plant foot alongside the ball, for a powerful, low shot." },
      { name: "Finesse Shot Placement", skillType: "Shooting", sports: ["Soccer"], equipment: ["Soccer Ball", "Net"], instructions: "Curl a shot with the inside of the foot toward a corner of the goal, prioritizing placement over power." },
      { name: "First-Time Finishing", skillType: "Shooting", sports: ["Soccer"], equipment: ["Soccer Ball", "Partner"], instructions: "Strike a passed or crossed ball on the first touch without settling it, timing the run to the ball's arrival." },
      { name: "Volley Shooting", skillType: "Shooting", sports: ["Soccer"], equipment: ["Soccer Ball", "Partner"], instructions: "Strike a ball out of the air before it touches the ground, keeping the body over the ball to stay low." },
      { name: "Breakaway Finishing", skillType: "Shooting", sports: ["Soccer"], equipment: ["Soccer Ball", "Net"], instructions: "Attack one-on-one against a goalkeeper, working on composure and picking a corner rather than blasting at the keeper." },
      { name: "Header Shooting Reps", skillType: "Shooting", sports: ["Soccer"], equipment: ["Soccer Ball", "Partner"], instructions: "Attack a crossed ball in the air, snapping the neck through contact to direct it downward on target." },
      { name: "Penalty Kick Routine", skillType: "Shooting", sports: ["Soccer"], equipment: ["Soccer Ball", "Net"], instructions: "Repeat the exact same run-up and pick a target before the strike, building a reliable pressure routine." },
      // Defending
      { name: "1v1 Defending Stance", skillType: "Defending", sports: ["Soccer"], equipment: ["Soccer Ball", "Partner"], instructions: "Approach an attacker under control, staying goal-side and jockeying rather than diving in for a tackle." },
      { name: "Slide Tackle Technique", skillType: "Defending", sports: ["Soccer"], equipment: ["Soccer Ball", "Partner"], instructions: "Time a slide tackle to win the ball cleanly, leading with the near foot and staying low through contact." },
      { name: "Jockeying and Delay", skillType: "Defending", sports: ["Soccer"], equipment: ["Soccer Ball", "Partner"], instructions: "Delay an attacker's progress with a low, balanced stance, forcing them wide without committing to a tackle." },
      { name: "Interception Reads", skillType: "Defending", sports: ["Soccer"], equipment: ["Soccer Ball", "Partner"], instructions: "Read a passing lane and step in front of it to intercept before the ball reaches its intended target." },
      { name: "Defensive Line Shape Drill", skillType: "Defending", sports: ["Soccer"], equipment: ["Cones"], instructions: "Move as a unit to maintain a flat defensive line, stepping up together to catch attackers offside." },
      { name: "Recovery Run Defending", skillType: "Defending", sports: ["Soccer"], equipment: ["Partner"], instructions: "Sprint back into a defensive position after being beaten, angling the run to cut off the attacker's path rather than chasing straight." },
      // Goalkeeping
      { name: "Diving Save Technique", skillType: "Goalkeeping", sports: ["Soccer"], equipment: ["Soccer Ball", "Partner"], instructions: "Push off the near foot to dive across the goal, leading with the hands and collapsing the body behind the ball." },
      { name: "Low Shot Handling", skillType: "Goalkeeping", sports: ["Soccer"], equipment: ["Soccer Ball", "Partner"], instructions: "Get the body behind a low, driven shot, scooping with both hands rather than stabbing at it with one." },
      { name: "Crosses and High Ball Claims", skillType: "Goalkeeping", sports: ["Soccer"], equipment: ["Soccer Ball", "Partner"], instructions: "Read the flight of a crossed ball and attack it at its highest point, catching with both hands framing a W shape." },

      // ============ VOLLEYBALL (~35) ============
      // Serving
      { name: "Float Serve Technique", skillType: "Serving", sports: ["Volleyball"], equipment: ["Volleyball", "Net"], instructions: "Toss with minimal spin and strike the center of the ball flat-handed to produce an unpredictable, wobbling flight." },
      { name: "Jump Serve Reps", skillType: "Serving", sports: ["Volleyball"], equipment: ["Volleyball", "Net"], instructions: "Toss out in front, approach, and strike at the peak of the jump like a spike, driving the ball down and deep." },
      { name: "Serve Target Accuracy", skillType: "Serving", sports: ["Volleyball"], equipment: ["Volleyball", "Net", "Cones"], instructions: "Serve at marked zones on the court, prioritizing consistent placement over pure power." },
      { name: "Underhand Serve Fundamentals", skillType: "Serving", sports: ["Volleyball"], equipment: ["Volleyball", "Net"], instructions: "Step into the serve and strike the ball with a straight, locked arm from below, ideal for a beginner's first reliable serve." },
      { name: "Topspin Serve Reps", skillType: "Serving", sports: ["Volleyball"], equipment: ["Volleyball", "Net"], instructions: "Snap the wrist over the top of the ball on contact to generate forward spin that drops the ball sharply." },
      { name: "Serve Under Fatigue", skillType: "Serving", sports: ["Volleyball"], equipment: ["Volleyball", "Net"], instructions: "Serve immediately after a short conditioning burst to build the habit of a repeatable routine even when tired." },
      { name: "Serve Receive Pressure Drill", skillType: "Serving", sports: ["Volleyball"], equipment: ["Volleyball", "Net", "Partner"], instructions: "Serve at a specific back-row target to pressure-test a receiver's positioning and passing platform." },
      // Passing/Digging
      { name: "Forearm Passing Platform", skillType: "Passing", sports: ["Volleyball"], equipment: ["Volleyball", "Partner"], instructions: "Build a flat, stable forearm platform early and use the legs, not the arms, to direct the ball to target." },
      { name: "Serve Receive Reps", skillType: "Passing", sports: ["Volleyball"], equipment: ["Volleyball", "Net", "Partner"], instructions: "Receive live serves and pass them to the target zone near the net, tracking the ball's spin and speed early." },
      { name: "Digging Hard-Driven Balls", skillType: "Passing", sports: ["Volleyball"], equipment: ["Volleyball", "Partner"], instructions: "React to a hard-hit ball with a low, wide base, absorbing pace rather than swinging the platform at it." },
      { name: "Pursuit Digging Drill", skillType: "Passing", sports: ["Volleyball"], equipment: ["Volleyball", "Partner"], instructions: "Chase down a ball hit outside your normal range, prioritizing getting a platform under it over perfect form." },
      { name: "Emergency Dig - Overhead", skillType: "Passing", sports: ["Volleyball"], equipment: ["Volleyball", "Partner"], instructions: "Use an overhead tomahawk or pancake technique to save a ball that arrives too fast for a normal platform." },
      { name: "Cross-Court Passing Reps", skillType: "Passing", sports: ["Volleyball"], equipment: ["Volleyball", "Partner"], instructions: "Angle the platform to redirect a ball arriving from one side back across the court to target." },
      { name: "Passing Footwork Drill", skillType: "Footwork", sports: ["Volleyball"], equipment: [], instructions: "Shuffle into position ahead of the ball's arrival so the platform is set and still before contact, never reaching." },
      // Setting
      { name: "Overhead Set Technique", skillType: "Setting", sports: ["Volleyball"], equipment: ["Volleyball", "Net"], instructions: "Frame the ball with both hands above the forehead and extend through the legs and arms together for a soft, controlled set." },
      { name: "Back Set Reps", skillType: "Setting", sports: ["Volleyball"], equipment: ["Volleyball", "Net"], instructions: "Set a ball behind you without turning the body, arching the back and extending upward to place it accurately." },
      { name: "Jump Set Reps", skillType: "Setting", sports: ["Volleyball"], equipment: ["Volleyball", "Net"], instructions: "Set from a jump to disguise the set location from blockers, releasing the ball at the top of the jump." },
      { name: "Setting Off a Bad Pass", skillType: "Setting", sports: ["Volleyball"], equipment: ["Volleyball", "Net", "Partner"], instructions: "Move quickly to a poorly passed ball and still deliver a hittable set, prioritizing recovery footwork over perfect hand position." },
      { name: "Quick Set (Tempo) Reps", skillType: "Setting", sports: ["Volleyball"], equipment: ["Volleyball", "Net", "Partner"], instructions: "Deliver a fast, low set tight to the antenna, timed for a hitter already in their approach." },
      { name: "Setter Footwork and Positioning", skillType: "Footwork", sports: ["Volleyball"], equipment: [], instructions: "Practice the setter's shuffle-and-square footwork to arrive under the ball with the body already facing the target." },
      // Attacking
      { name: "Approach and Armswing", skillType: "Attacking", sports: ["Volleyball"], equipment: ["Volleyball", "Net"], instructions: "Time a three-step approach into a full armswing, contacting the ball at the highest point in front of the hitting shoulder." },
      { name: "Line and Cross-Court Hitting", skillType: "Attacking", sports: ["Volleyball"], equipment: ["Volleyball", "Net"], instructions: "Direct the same swing down the line or cross-court using shoulder rotation and wrist angle, not a different approach." },
      { name: "Off-Speed Shot (Tip/Roll)", skillType: "Attacking", sports: ["Volleyball"], equipment: ["Volleyball", "Net"], instructions: "Disguise a full-speed approach into a soft tip or roll shot over or around the block." },
      { name: "Back Row Attack Reps", skillType: "Attacking", sports: ["Volleyball"], equipment: ["Volleyball", "Net"], instructions: "Approach and hit from behind the 10-foot line, jumping from before the line to legally attack a back-row set." },
      { name: "Hitting Against a Block", skillType: "Attacking", sports: ["Volleyball"], equipment: ["Volleyball", "Net", "Partner"], instructions: "Attack against a live single or double block, working to find the seam or tool the block out of bounds." },
      { name: "Quick Attack (Middle) Timing", skillType: "Attacking", sports: ["Volleyball"], equipment: ["Volleyball", "Net", "Partner"], instructions: "Time the approach to arrive at the peak of the jump as the quick set arrives, a fraction of a second faster than an outside swing." },
      { name: "Cut Shot Reps", skillType: "Attacking", sports: ["Volleyball"], equipment: ["Volleyball", "Net"], instructions: "Snap the wrist sharply to redirect the ball at a steep angle close to the net, rather than a full-power swing." },
      // Blocking
      { name: "Block Footwork - Lateral Slide", skillType: "Blocking", sports: ["Volleyball"], equipment: ["Net"], instructions: "Slide laterally along the net to get square to a hitter, planting the outside foot to jump straight up, not forward." },
      { name: "Timing the Block Jump", skillType: "Blocking", sports: ["Volleyball"], equipment: ["Volleyball", "Net", "Partner"], instructions: "Read the hitter's approach and jump slightly after them, penetrating the hands over the net at the top of the swing." },
      { name: "Double Block Coordination", skillType: "Blocking", sports: ["Volleyball"], equipment: ["Volleyball", "Net", "Partner"], instructions: "Two blockers close the seam between them and jump together, eliminating the gap a hitter could tool." },
      { name: "Reading Hitter Approach for Block", skillType: "Blocking", sports: ["Volleyball"], equipment: ["Net", "Partner"], instructions: "Watch the hitter's shoulder angle and approach line pre-jump to predict shot direction before committing to block." },
      { name: "Block-to-Transition Footwork", skillType: "Footwork", sports: ["Volleyball"], equipment: ["Net"], instructions: "Land from a block and immediately open the hips to transition backward off the net for the next attack." },

      // ============ FOOTBALL (~40) ============
      // Route Running
      { name: "Slant Route Technique", skillType: "Route Running", sports: ["Football"], equipment: ["Football"], instructions: "Push off the line at full speed for 3 steps, then break sharply at a 45-degree angle without rounding the cut." },
      { name: "Out Route Technique", skillType: "Route Running", sports: ["Football"], equipment: ["Football", "Cones"], instructions: "Sell a vertical stem before planting the outside foot and driving hard toward the sideline on a flat angle." },
      { name: "Comeback Route Technique", skillType: "Route Running", sports: ["Football"], equipment: ["Football", "Cones"], instructions: "Push deep to sell a go route, then decelerate and drive back downhill toward the quarterback at a sharp angle." },
      { name: "Release Package vs. Press", skillType: "Route Running", sports: ["Football"], equipment: ["Football", "Partner"], instructions: "Work hand-fighting and footwork releases against a jamming corner before the route stem even begins." },
      { name: "Double Move Route Running", skillType: "Route Running", sports: ["Football"], equipment: ["Football"], instructions: "Sell a hard break on the first cut to freeze the defender before accelerating into the real, second-level route." },
      { name: "Route Tree Cone Drill", skillType: "Route Running", sports: ["Football"], equipment: ["Football", "Cones"], instructions: "Run the full route tree off a single stem at each cone, building precise, repeatable breakpoints." },
      { name: "Comeback Catch and Sideline Awareness", skillType: "Route Running", sports: ["Football"], equipment: ["Football", "Partner", "Cones"], instructions: "Catch a comeback route near a marked sideline, dragging the toes to stay in bounds." },
      { name: "Post Route Timing", skillType: "Route Running", sports: ["Football"], equipment: ["Football", "Partner"], instructions: "Push vertical then break at a diagonal toward the goal post, timed to a deep-arm throw already in the air." },
      { name: "Option Route Reads", skillType: "Route Running", sports: ["Football"], equipment: ["Football", "Partner"], instructions: "Read the leverage of the covering defender mid-route and break toward whichever side is open." },
      // Blocking (Football)
      { name: "Drive Block Technique", skillType: "Blocking (Football)", sports: ["Football"], equipment: ["Blocking Sled"], instructions: "Fire off the line with a low pad level, striking with both hands inside the frame and driving the legs through contact." },
      { name: "Pass Protection Footwork", skillType: "Blocking (Football)", sports: ["Football"], equipment: ["Partner"], instructions: "Kick-slide backward staying square, mirroring a pass rusher's hips rather than their hands or shoulder fakes." },
      { name: "Pull and Trap Block", skillType: "Blocking (Football)", sports: ["Football"], equipment: ["Blocking Sled"], instructions: "Pull laterally down the line and square up to seal a defender on a designed running lane." },
      { name: "Combo Block Reps", skillType: "Blocking (Football)", sports: ["Football"], equipment: ["Blocking Sled", "Partner"], instructions: "Two linemen double-team a defensive lineman before one climbs off to the second level on the linebacker." },
      { name: "Cut Block Technique", skillType: "Blocking (Football)", sports: ["Football"], equipment: ["Partner"], instructions: "Aim the shoulder low through the defender's outside hip to take out their legs on a designed cut block." },
      // Tackling
      { name: "Form Tackle - Head-Up", skillType: "Tackling", sports: ["Football"], equipment: ["Partner"], instructions: "Eyes up and head up, make contact with the shoulder, keeping the head out of the tackle and to the side of the ball carrier. Wrap the arms and drive the legs through contact to finish." },
      { name: "Open Field Tackling", skillType: "Tackling", sports: ["Football"], equipment: ["Partner"], instructions: "Break down into a short-stepped, balanced position before closing the final distance to a moving ball carrier." },
      { name: "Angle Tackling Drill", skillType: "Tackling", sports: ["Football"], equipment: ["Partner"], instructions: "Take a proper pursuit angle to cut off a ball carrier's path rather than chasing straight from behind." },
      { name: "Gang Tackling Reps", skillType: "Tackling", sports: ["Football"], equipment: ["Partner"], instructions: "Multiple defenders converge on a ball carrier, the first player breaking down to slow them for teammates arriving." },
      { name: "Tackle Circuit - Sled and Bags", skillType: "Tackling", sports: ["Football"], equipment: ["Blocking Sled"], instructions: "Rep proper wrap, drive, and finish technique against a sled or bag before live contact work." },
      // QB Mechanics
      { name: "Five-Step Drop Technique", skillType: "QB Mechanics", sports: ["Football"], equipment: ["Football"], instructions: "Drop back on a consistent, balanced path, hitting the fifth step with the base already set to throw." },
      { name: "Play-Action Fake and Reset", skillType: "QB Mechanics", sports: ["Football"], equipment: ["Football", "Partner"], instructions: "Sell a hand-off fake convincingly with the eyes and ball carriage before resetting the base to throw." },
      { name: "Footwork Under Pressure", skillType: "QB Mechanics", sports: ["Football"], equipment: ["Football", "Partner"], instructions: "Climb the pocket or slide away from pressure while keeping the base under control and eyes downfield." },
      { name: "Deep Ball Touch and Trajectory", skillType: "QB Mechanics", sports: ["Football"], equipment: ["Football", "Partner"], instructions: "Throw a deep ball with a high, arcing trajectory that drops into a receiver's stride rather than a flat line drive." },
      { name: "Rollout Throwing Mechanics", skillType: "QB Mechanics", sports: ["Football"], equipment: ["Football", "Partner"], instructions: "Keep the shoulders square while rolling out, throwing off a set base rather than fully sideways momentum." },
      { name: "Progression Reads Drill", skillType: "QB Mechanics", sports: ["Football"], equipment: ["Football", "Partner"], instructions: "Work through a full route progression at a fixed pace, forcing a decision by the last read rather than staring down one target." },
      { name: "Release Point Consistency Reps", skillType: "QB Mechanics", sports: ["Football"], equipment: ["Football"], instructions: "Throw from a fixed spot at a target, focusing on a repeatable, high release point on every rep." },
      // Kicking
      { name: "Field Goal Approach and Plant", skillType: "Kicking", sports: ["Football"], equipment: ["Football", "Kicking Tee"], instructions: "Take a consistent angled approach, planting the non-kicking foot beside the ball at a fixed distance every time." },
      { name: "Punt Drop and Contact", skillType: "Kicking", sports: ["Football"], equipment: ["Football"], instructions: "Drop the ball onto the foot from a consistent height and angle, striking through the laces for a clean spiral." },
      { name: "Kickoff Technique", skillType: "Kicking", sports: ["Football"], equipment: ["Football", "Kicking Tee"], instructions: "Approach with a full run-up and strike through the lower third of the ball for maximum hang time and distance." },
      { name: "Onside Kick Technique", skillType: "Kicking", sports: ["Football"], equipment: ["Football", "Kicking Tee"], instructions: "Strike down and through the top of the ball to produce a low, tumbling kick that becomes live at 10 yards." },

      // ============ LACROSSE (~25) ============
      // Stick Handling
      { name: "Cradling Fundamentals", skillType: "Stick Handling", sports: ["Lacrosse"], equipment: ["Lacrosse Stick", "Balls"], instructions: "Rock the stick in a smooth wrist-and-forearm motion to keep the ball secure in the pocket while moving." },
      { name: "Split Dodge", skillType: "Stick Handling", sports: ["Lacrosse"], equipment: ["Lacrosse Stick", "Balls"], instructions: "Switch the stick hand-to-hand in front of the body while changing direction to beat a defender head-on." },
      { name: "Face Dodge", skillType: "Stick Handling", sports: ["Lacrosse"], equipment: ["Lacrosse Stick", "Balls"], instructions: "Bring the stick across the face to the opposite shoulder to protect it while cutting past a defender." },
      { name: "Wall Ball Passing Reps", skillType: "Stick Handling", sports: ["Lacrosse"], equipment: ["Lacrosse Stick", "Balls", "Wall"], instructions: "Throw and catch off a wall at increasing speed, alternating hands to build stick skills on both sides." },
      { name: "Cradle Under Pressure", skillType: "Stick Handling", sports: ["Lacrosse"], equipment: ["Lacrosse Stick", "Balls", "Partner"], instructions: "Cradle and protect the ball while a defender applies a check, keeping the stick head away from their reach." },
      { name: "Catching on the Run", skillType: "Stick Handling", sports: ["Lacrosse"], equipment: ["Lacrosse Stick", "Balls", "Partner"], instructions: "Catch a pass in stride at full speed without breaking cadence, giving with the hands to absorb the ball's speed." },
      { name: "Off-Hand Stick Work", skillType: "Stick Handling", sports: ["Lacrosse"], equipment: ["Lacrosse Stick", "Balls", "Wall"], instructions: "Repeat cradling and passing drills exclusively with the non-dominant hand to remove a predictable tendency." },
      // Shooting
      { name: "Overhand Shooting Technique", skillType: "Shooting", sports: ["Lacrosse"], equipment: ["Lacrosse Stick", "Balls", "Net"], instructions: "Snap the top hand through release like a throwing motion, driving the shot low and hard to a corner." },
      { name: "Sidearm Shooting Reps", skillType: "Shooting", sports: ["Lacrosse"], equipment: ["Lacrosse Stick", "Balls", "Net"], instructions: "Rotate the hips and release the shot on a flat, sidearm plane to change the shot angle a goalie sees." },
      { name: "Shooting on the Run", skillType: "Shooting", sports: ["Lacrosse"], equipment: ["Lacrosse Stick", "Balls", "Net"], instructions: "Catch and release a shot in one continuous motion while sprinting, without settling the feet first." },
      { name: "Time and Room Shooting", skillType: "Shooting", sports: ["Lacrosse"], equipment: ["Lacrosse Stick", "Balls", "Net"], instructions: "From distance with no defender close, focus on picking a corner and full-power accuracy rather than a quick release." },
      { name: "Bounce Shot Technique", skillType: "Shooting", sports: ["Lacrosse"], equipment: ["Lacrosse Stick", "Balls", "Net"], instructions: "Aim the shot to bounce a few feet in front of the goal, harder for a goalie to read than a direct line." },
      { name: "Shooting Off a Dodge", skillType: "Shooting", sports: ["Lacrosse"], equipment: ["Lacrosse Stick", "Balls", "Net", "Partner"], instructions: "Chain a dodge move directly into a shot release without a pause, before the defense can recover." },
      // Dodging
      { name: "Roll Dodge Technique", skillType: "Dodging", sports: ["Lacrosse"], equipment: ["Lacrosse Stick", "Balls", "Partner"], instructions: "Plant and pivot the body around a defender, keeping the stick on the far side away from a check the whole way." },
      { name: "Question Mark Dodge", skillType: "Dodging", sports: ["Lacrosse"], equipment: ["Lacrosse Stick", "Balls", "Partner"], instructions: "Approach on a curving path that looks like a question mark, changing speed to freeze the defender before attacking downhill." },
      { name: "Bull Dodge", skillType: "Dodging", sports: ["Lacrosse"], equipment: ["Lacrosse Stick", "Balls", "Partner"], instructions: "Attack a defender directly at speed, using the shoulder and body to power through rather than around them." },
      { name: "Change of Direction Dodging", skillType: "Dodging", sports: ["Lacrosse"], equipment: ["Lacrosse Stick", "Balls", "Cones"], instructions: "Chain multiple direction changes through cones while cradling at speed, simulating reading a shifting defense." },
      { name: "Dodging Off the Catch", skillType: "Dodging", sports: ["Lacrosse"], equipment: ["Lacrosse Stick", "Balls", "Partner"], instructions: "Catch a pass already moving into a dodge, eliminating the pause that lets a defense reset." },
      // Face-offs
      { name: "Face-Off Clamp Technique", skillType: "Face-offs", sports: ["Lacrosse"], equipment: ["Lacrosse Stick", "Balls", "Partner"], instructions: "Snap the top hand down to trap the ball against the ground the instant the whistle sounds." },
      { name: "Face-Off Exit Moves", skillType: "Face-offs", sports: ["Lacrosse"], equipment: ["Lacrosse Stick", "Balls", "Partner"], instructions: "Practice pulling the ball to space and controlling it in the same motion as winning the clamp." },
      { name: "Face-Off Counter Moves", skillType: "Face-offs", sports: ["Lacrosse"], equipment: ["Lacrosse Stick", "Balls", "Partner"], instructions: "React to an opponent's clamp attempt with a rake or jam counter to still come away with possession." },
      { name: "Face-Off Ground Ball Battle", skillType: "Face-offs", sports: ["Lacrosse"], equipment: ["Lacrosse Stick", "Balls", "Partner"], instructions: "Fight for a loose ball immediately after the clamp, simulating the wing players closing in." },
      { name: "Face-Off Explosiveness Reps", skillType: "Face-offs", sports: ["Lacrosse"], equipment: ["Lacrosse Stick", "Balls"], instructions: "Repeat the clamp-and-explode motion for pure first-step speed off a stationary set position." },

      // ============ ICE HOCKEY (~30) ============
      // Skating
      { name: "Forward Crossover Technique", skillType: "Skating", sports: ["Ice Hockey"], equipment: [], instructions: "Push laterally through a turn by crossing the outside skate over the inside one without losing speed." },
      { name: "Backward Skating Technique", skillType: "Skating", sports: ["Ice Hockey"], equipment: [], instructions: "Push in a C-cut motion with each skate while keeping the knees bent and chest up to track a play backward." },
      { name: "Stop-and-Start Acceleration", skillType: "Skating", sports: ["Ice Hockey"], equipment: [], instructions: "Snap to a hard stop and explode back to full speed immediately, simulating a live defensive read." },
      { name: "Tight Turn Technique", skillType: "Skating", sports: ["Ice Hockey"], equipment: ["Cones"], instructions: "Lean into a tight turn around a cone or marker while maintaining speed, edges doing the work rather than the toes." },
      { name: "Edge Work - Inside/Outside", skillType: "Skating", sports: ["Ice Hockey"], equipment: [], instructions: "Practice controlled inside- and outside-edge turns at varying speeds to build overall balance and control." },
      { name: "Transition Skating (Forward-Backward)", skillType: "Skating", sports: ["Ice Hockey"], equipment: [], instructions: "Pivot cleanly from forward to backward skating and back without losing stride or speed through the transition." },
      { name: "Explosive First-Stride Acceleration", skillType: "Skating", sports: ["Ice Hockey"], equipment: [], instructions: "From a stationary start, drive the first several strides low and choppy to build maximum acceleration off the line." },
      // Stick Handling
      { name: "Puck Handling in Tight Spaces", skillType: "Stick Handling", sports: ["Ice Hockey"], equipment: ["Hockey Stick", "Puck", "Cones"], instructions: "Weave the puck through a tight cone course, keeping the head up rather than watching the puck." },
      { name: "Toe Drag Move", skillType: "Stick Handling", sports: ["Ice Hockey"], equipment: ["Hockey Stick", "Puck"], instructions: "Pull the puck back with the toe of the blade past a defender's stick check to change the attack angle." },
      { name: "Saucer Pass Reps", skillType: "Stick Handling", sports: ["Ice Hockey"], equipment: ["Hockey Stick", "Puck", "Partner"], instructions: "Lift the puck slightly off the ice with a scooping motion to pass over a defender's stick and land flat for a teammate." },
      { name: "Puck Protection Along the Boards", skillType: "Stick Handling", sports: ["Ice Hockey"], equipment: ["Hockey Stick", "Puck", "Partner"], instructions: "Position the body between the puck and a checking defender along the boards, using edges to hold the wall." },
      { name: "One-Timer Reps", skillType: "Stick Handling", sports: ["Ice Hockey"], equipment: ["Hockey Stick", "Puck", "Partner"], instructions: "Redirect a passed puck directly into a shot without stopping it first, timing the blade to the pass's arrival." },
      { name: "Deking Moves at Speed", skillType: "Stick Handling", sports: ["Ice Hockey"], equipment: ["Hockey Stick", "Puck", "Partner"], instructions: "Chain a fake shot or pass into a lateral puck move to beat a defender one-on-one." },
      // Shooting
      { name: "Wrist Shot Technique", skillType: "Shooting", sports: ["Ice Hockey"], equipment: ["Hockey Stick", "Puck", "Net"], instructions: "Roll the puck from heel to toe of the blade while transferring weight forward for a quick, accurate release." },
      { name: "Slap Shot Technique", skillType: "Shooting", sports: ["Ice Hockey"], equipment: ["Hockey Stick", "Puck", "Net"], instructions: "Wind up and strike just behind the puck to flex the stick, loading power into a full-speed release." },
      { name: "Snap Shot Technique", skillType: "Shooting", sports: ["Ice Hockey"], equipment: ["Hockey Stick", "Puck", "Net"], instructions: "A quicker, shorter-loading version of the slap shot, prioritizing release speed over maximum power." },
      { name: "Backhand Shot Reps", skillType: "Shooting", sports: ["Ice Hockey"], equipment: ["Hockey Stick", "Puck", "Net"], instructions: "Cup the puck on the backhand side of the blade and release with a rolling wrist motion for a surprise angle." },
      { name: "In-Tight Finishing Moves", skillType: "Shooting", sports: ["Ice Hockey"], equipment: ["Hockey Stick", "Puck", "Net"], instructions: "Work quick-release finishing moves from close range against a goaltender, prioritizing deception over power." },
      // Goaltending
      { name: "Butterfly Save Technique", skillType: "Goaltending", sports: ["Ice Hockey"], equipment: ["Hockey Stick", "Puck", "Partner"], instructions: "Drop both knees to the ice simultaneously, sealing the five-hole while keeping the upper body square to the shooter." },
      { name: "Post-to-Post Movement", skillType: "Goaltending", sports: ["Ice Hockey"], equipment: [], instructions: "Push explosively from one post to the other on a cross-crease pass, arriving set before the shot." },
      { name: "Rebound Control Reps", skillType: "Goaltending", sports: ["Ice Hockey"], equipment: ["Hockey Stick", "Puck", "Partner"], instructions: "Direct saved pucks to the corner or smother them rather than leaving a juicy rebound in the slot." },
      { name: "Angle and Depth Positioning", skillType: "Goaltending", sports: ["Ice Hockey"], equipment: [], instructions: "Adjust depth in the crease to cut down the shooting angle without overcommitting and opening the far post." },
      { name: "Tracking Screened Shots", skillType: "Goaltending", sports: ["Ice Hockey"], equipment: ["Hockey Stick", "Puck", "Partner"], instructions: "Move laterally to find a clear sightline around a screening player before the shot arrives." },

      // ============ TENNIS (~25) ============
      // Groundstrokes
      { name: "Forehand Technique Reps", skillType: "Groundstrokes", sports: ["Tennis"], equipment: ["Tennis Racquet", "Balls"], instructions: "Take the racquet back early and drive through contact with a full hip and shoulder rotation." },
      { name: "Two-Handed Backhand Reps", skillType: "Groundstrokes", sports: ["Tennis"], equipment: ["Tennis Racquet", "Balls"], instructions: "Turn the shoulders fully on the takeback and drive both hands through contact together." },
      { name: "One-Handed Backhand Reps", skillType: "Groundstrokes", sports: ["Tennis"], equipment: ["Tennis Racquet", "Balls"], instructions: "Lead with the elbow on the takeback and extend fully through contact with a firm wrist." },
      { name: "Topspin Groundstroke Drill", skillType: "Groundstrokes", sports: ["Tennis"], equipment: ["Tennis Racquet", "Balls"], instructions: "Brush up the back of the ball on contact to generate topspin that dips the shot in before the baseline." },
      { name: "Cross-Court Rally Consistency", skillType: "Groundstrokes", sports: ["Tennis"], equipment: ["Tennis Racquet", "Balls", "Partner"], instructions: "Rally cross-court with a partner, prioritizing consecutive clean contacts over pace or winners." },
      { name: "Down-the-Line Shot Reps", skillType: "Groundstrokes", sports: ["Tennis"], equipment: ["Tennis Racquet", "Balls", "Partner"], instructions: "Redirect a cross-court feed down the line, using an earlier contact point and a squarer stance." },
      { name: "Approach Shot and Net Transition", skillType: "Groundstrokes", sports: ["Tennis"], equipment: ["Tennis Racquet", "Balls", "Partner"], instructions: "Hit a deep approach shot on the move and immediately close toward the net behind it." },
      { name: "High Ball / Moon Ball Handling", skillType: "Groundstrokes", sports: ["Tennis"], equipment: ["Tennis Racquet", "Balls", "Partner"], instructions: "Take a high-bouncing ball at shoulder height with a full, controlled swing rather than backing away from it." },
      // Serve
      { name: "Serve Toss Consistency", skillType: "Serve", sports: ["Tennis"], equipment: ["Tennis Racquet", "Balls"], instructions: "Release the ball from a straight, extended arm to the same spot on every toss, without spinning it." },
      { name: "Flat Serve Technique", skillType: "Serve", sports: ["Tennis"], equipment: ["Tennis Racquet", "Balls", "Net"], instructions: "Drive straight through contact at full extension for maximum pace with minimal spin." },
      { name: "Kick Serve Technique", skillType: "Serve", sports: ["Tennis"], equipment: ["Tennis Racquet", "Balls", "Net"], instructions: "Brush up and across the back of the ball to generate a high, kicking bounce off the second serve." },
      { name: "Slice Serve Technique", skillType: "Serve", sports: ["Tennis"], equipment: ["Tennis Racquet", "Balls", "Net"], instructions: "Brush across the side of the ball to curve the serve wide, pulling a returner off the court." },
      { name: "Second Serve Reliability Reps", skillType: "Serve", sports: ["Tennis"], equipment: ["Tennis Racquet", "Balls", "Net"], instructions: "Hit second serves exclusively, prioritizing a high make-percentage with real spin over first-serve power." },
      { name: "Serve Placement Targets", skillType: "Serve", sports: ["Tennis"], equipment: ["Tennis Racquet", "Balls", "Net", "Cones"], instructions: "Serve at marked targets in each service box to build precision to the body, T, and wide corners." },
      // Net Play
      { name: "Forehand Volley Technique", skillType: "Net Play", sports: ["Tennis"], equipment: ["Tennis Racquet", "Balls", "Partner"], instructions: "Punch through the volley with a short, firm stroke and minimal backswing, letting the incoming pace do the work." },
      { name: "Backhand Volley Technique", skillType: "Net Play", sports: ["Tennis"], equipment: ["Tennis Racquet", "Balls", "Partner"], instructions: "Lead with the racquet edge and punch through contact with a locked wrist and short stroke." },
      { name: "Overhead Smash Technique", skillType: "Net Play", sports: ["Tennis"], equipment: ["Tennis Racquet", "Balls", "Partner"], instructions: "Track a lob like a serve toss and drive through contact fully extended overhead." },
      { name: "Half-Volley Reps", skillType: "Net Play", sports: ["Tennis"], equipment: ["Tennis Racquet", "Balls", "Partner"], instructions: "Block a ball bouncing right at the feet with a short, controlled stroke immediately after the bounce." },
      { name: "Split Step Timing", skillType: "Footwork", sports: ["Tennis"], equipment: ["Partner"], instructions: "Land a small hop just as an opponent contacts the ball, loading the legs to explode toward the next shot." },
      { name: "Net Approach Footwork", skillType: "Footwork", sports: ["Tennis"], equipment: [], instructions: "Close toward the net in controlled, balanced steps rather than a flat-out sprint, staying ready to volley or cover a lob." },

      // ============ GOLF (~20) ============
      // Full Swing
      { name: "Full Swing - Driver", skillType: "Full Swing", sports: ["Golf"], equipment: ["Golf Clubs", "Balls"], instructions: "Build a wide, connected backswing and rotate through impact with the club face square to the target line." },
      { name: "Iron Ball-Striking Reps", skillType: "Full Swing", sports: ["Golf"], equipment: ["Golf Clubs", "Balls"], instructions: "Focus on ball-then-turf contact, hitting down and through the ball on a descending strike." },
      { name: "Tempo and Rhythm Drill", skillType: "Full Swing", sports: ["Golf"], equipment: ["Golf Clubs"], instructions: "Swing at 75% effort with an exaggerated pause at the top to build a consistent, unrushed tempo." },
      { name: "Draw/Fade Shot Shaping", skillType: "Full Swing", sports: ["Golf"], equipment: ["Golf Clubs", "Balls"], instructions: "Adjust the swing path and face angle at address to intentionally curve the ball's flight one direction." },
      { name: "Fairway Wood Reps", skillType: "Full Swing", sports: ["Golf"], equipment: ["Golf Clubs", "Balls"], instructions: "Sweep the ball off the turf with a shallower attack angle than an iron, staying level through the swing." },
      { name: "Punch Shot Under Trouble", skillType: "Full Swing", sports: ["Golf"], equipment: ["Golf Clubs", "Balls"], instructions: "Shorten the backswing and finish to keep the ball flight low, useful under branches or into the wind." },
      { name: "Alignment and Setup Fundamentals", skillType: "Full Swing", sports: ["Golf"], equipment: ["Golf Clubs"], instructions: "Check that the feet, hips, and shoulders are all square and parallel to the target line at address, every time." },
      // Short Game
      { name: "Chipping Technique", skillType: "Short Game", sports: ["Golf"], equipment: ["Golf Clubs", "Balls"], instructions: "Use a short, wrist-quiet stroke with weight favoring the front foot to get the ball rolling quickly on the green." },
      { name: "Pitch Shot Distance Control", skillType: "Short Game", sports: ["Golf"], equipment: ["Golf Clubs", "Balls"], instructions: "Vary backswing length while keeping tempo constant to dial in specific yardages with a lofted club." },
      { name: "Bunker Shot Technique", skillType: "Short Game", sports: ["Golf"], equipment: ["Golf Clubs", "Balls"], instructions: "Open the club face and strike the sand a couple inches behind the ball, letting the sand splash it out." },
      { name: "Flop Shot Technique", skillType: "Short Game", sports: ["Golf"], equipment: ["Golf Clubs", "Balls"], instructions: "Open the face wide and swing fully through to pop the ball high and soft over an obstacle." },
      { name: "Bump-and-Run Reps", skillType: "Short Game", sports: ["Golf"], equipment: ["Golf Clubs", "Balls"], instructions: "Use a lower-lofted club with a putting-style stroke to run the ball along the ground toward the hole." },
      { name: "Up-and-Down Pressure Reps", skillType: "Short Game", sports: ["Golf"], equipment: ["Golf Clubs", "Balls"], instructions: "Chip from a random spot around the green and putt out, tracking how often you get down in two." },
      // Putting
      { name: "Putting Stroke Fundamentals", skillType: "Putting", sports: ["Golf"], equipment: ["Golf Clubs", "Balls"], instructions: "Keep the stroke a simple pendulum from the shoulders, with the head and lower body completely still." },
      { name: "Distance Control Ladder Drill", skillType: "Putting", sports: ["Golf"], equipment: ["Golf Clubs", "Balls"], instructions: "Putt to progressively longer targets, matching stroke length to distance rather than changing the tempo." },
      { name: "Breaking Putt Reads", skillType: "Putting", sports: ["Golf"], equipment: ["Golf Clubs", "Balls"], instructions: "Read the slope from behind the ball and behind the hole before committing to a line and speed." },
      { name: "Short Pressure Putts", skillType: "Putting", sports: ["Golf"], equipment: ["Golf Clubs", "Balls"], instructions: "Make a set number of 3-foot putts in a row, starting over from zero on any miss to build pressure focus." },

      // ============ WRESTLING (~25) ============
      // Takedowns
      { name: "Single Leg Takedown", skillType: "Takedowns", sports: ["Wrestling"], equipment: ["Wrestling Mat", "Partner"], instructions: "Penetrate deep on a level change, securing the leg tight to the chest before finishing to either side." },
      { name: "Double Leg Takedown", skillType: "Takedowns", sports: ["Wrestling"], equipment: ["Wrestling Mat", "Partner"], instructions: "Shoot with a low level change, driving through both legs and finishing with the head up and hips low." },
      { name: "High Crotch Takedown", skillType: "Takedowns", sports: ["Wrestling"], equipment: ["Wrestling Mat", "Partner"], instructions: "Secure one leg high near the hip and use a lift or trip to finish the takedown." },
      { name: "Ankle Pick Technique", skillType: "Takedowns", sports: ["Wrestling"], equipment: ["Wrestling Mat", "Partner"], instructions: "Snap the head down to create an angle, then reach for the ankle on the same side as the opponent's weight." },
      { name: "Duck Under Takedown", skillType: "Takedowns", sports: ["Wrestling"], equipment: ["Wrestling Mat", "Partner"], instructions: "Duck the head and shoulder under a tied-up arm to get to the opponent's back before they can react." },
      { name: "Sprawl and Front Headlock", skillType: "Takedowns", sports: ["Wrestling"], equipment: ["Wrestling Mat", "Partner"], instructions: "Sprawl the hips back and down against a shot, then secure a front headlock as the opponent's head is exposed." },
      { name: "Fireman's Carry", skillType: "Takedowns", sports: ["Wrestling"], equipment: ["Wrestling Mat", "Partner"], instructions: "Duck under an arm and load the opponent across the shoulders before driving them down to their back." },
      { name: "Setup and Level Change Drilling", skillType: "Takedowns", sports: ["Wrestling"], equipment: ["Wrestling Mat", "Partner"], instructions: "Chain a hand-fighting setup directly into a level change and shot without a pause between the two." },
      // Escapes
      { name: "Stand-Up Escape", skillType: "Escapes", sports: ["Wrestling"], equipment: ["Wrestling Mat", "Partner"], instructions: "Post a hand and foot to drive up to a base, clearing the opponent's hands before standing fully." },
      { name: "Sit-Out Escape", skillType: "Escapes", sports: ["Wrestling"], equipment: ["Wrestling Mat", "Partner"], instructions: "Extend the legs forward and hip out to create separation, then turn in to face the opponent." },
      { name: "Switch Escape", skillType: "Escapes", sports: ["Wrestling"], equipment: ["Wrestling Mat", "Partner"], instructions: "Reach back for the far ankle while turning the hips through to reverse position underneath an opponent." },
      { name: "Granby Roll Escape", skillType: "Escapes", sports: ["Wrestling"], equipment: ["Wrestling Mat", "Partner"], instructions: "Roll over the near shoulder from a sit-out position to reverse an opponent trying to ride from behind." },
      // Par Terre / Positioning
      { name: "Top Position Riding Technique", skillType: "Par Terre", sports: ["Wrestling"], equipment: ["Wrestling Mat", "Partner"], instructions: "Control the near wrist and far ankle from the top position, keeping weight driving forward through the opponent's hips." },
      { name: "Half Nelson Turn", skillType: "Par Terre", sports: ["Wrestling"], equipment: ["Wrestling Mat", "Partner"], instructions: "Drive the arm under and across the opponent's far shoulder, using hip pressure to turn them toward their back." },
      { name: "Cradle Turn Technique", skillType: "Par Terre", sports: ["Wrestling"], equipment: ["Wrestling Mat", "Partner"], instructions: "Lock the head and near knee together and roll the opponent's shoulders toward the mat for back points." },
      { name: "Referee's Position Stance Drill", skillType: "Par Terre", sports: ["Wrestling"], equipment: ["Wrestling Mat"], instructions: "Build a strong, balanced base in the down or top starting position before the whistle, weight evenly distributed." },
      { name: "Defensive Base Building", skillType: "Par Terre", sports: ["Wrestling"], equipment: ["Wrestling Mat", "Partner"], instructions: "Widen the base and drop the hips against a top-position rider to prevent being turned or broken down flat." },
      { name: "Live Bottom Escape Series", skillType: "Escapes", sports: ["Wrestling"], equipment: ["Wrestling Mat", "Partner"], instructions: "Chain multiple escape attempts back-to-back against a live, resisting partner from the bottom position." },

      // ============ TRACK & FIELD (~25) ============
      // Sprint Mechanics
      { name: "Arm Swing Mechanics Drill", skillType: "Sprint Mechanics", sports: ["Track & Field"], equipment: [], instructions: "Drive the elbows back with relaxed hands at 90 degrees, keeping the swing forward-and-back, never crossing the body." },
      { name: "High Knee Drill", skillType: "Sprint Mechanics", sports: ["Track & Field"], equipment: [], instructions: "Drive the knee to hip height on each stride while maintaining a tall, upright posture and quick ground contact." },
      { name: "Butt Kick Drill", skillType: "Sprint Mechanics", sports: ["Track & Field"], equipment: [], instructions: "Snap the heel up toward the glute on each stride to build hamstring recovery speed in the sprint cycle." },
      { name: "A-Skip Drill", skillType: "Sprint Mechanics", sports: ["Track & Field"], equipment: [], instructions: "Skip while driving the knee up and punching the ground down and back, combining posture and ground contact cues in one drill." },
      { name: "Wicket Sprint Drill", skillType: "Sprint Mechanics", sports: ["Track & Field"], equipment: ["Cones"], instructions: "Sprint over a series of low, evenly spaced hurdles to enforce consistent stride length and shin angle." },
      { name: "Max Velocity Mechanics", skillType: "Sprint Mechanics", sports: ["Track & Field"], equipment: [], instructions: "Focus on tall posture, full extension, and minimal ground contact time during the top-speed phase of a sprint." },
      { name: "Deceleration Mechanics", skillType: "Sprint Mechanics", sports: ["Track & Field"], equipment: [], instructions: "Practice controlled deceleration after a sprint, lowering the hips and shortening the stride rather than stopping abruptly." },
      // Starts
      { name: "Block Start Setup", skillType: "Starts", sports: ["Track & Field"], equipment: ["Starting Blocks"], instructions: "Set the blocks to a comfortable, powerful angle and practice the 'set' position with hips slightly above the shoulders." },
      { name: "First Three Steps Drill", skillType: "Starts", sports: ["Track & Field"], equipment: ["Starting Blocks", "Stopwatch"], instructions: "Focus purely on the first three steps out of the blocks, driving low and powerful before standing up to sprint." },
      { name: "Reaction Time Starts", skillType: "Starts", sports: ["Track & Field"], equipment: ["Starting Blocks", "Stopwatch", "Partner"], instructions: "Practice exploding out of the blocks off an unpredictable audible start signal from a partner." },
      { name: "Standing Start Acceleration", skillType: "Starts", sports: ["Track & Field"], equipment: ["Stopwatch"], instructions: "Accelerate from a standing start with a strong forward lean and driving arms for the first 10-15 meters." },
      { name: "Falling Start Drill", skillType: "Starts", sports: ["Track & Field"], equipment: [], instructions: "Lean forward from a tall standing position until forced to catch yourself with a sprint step, building the feel of forward drive." },
      // Combine-style timed sprints -- unlike the rest of this Track & Field
      // block, these are cross-sport staples (the 40 is football's classic
      // combine number but shows up everywhere; the 60 is baseball/softball's
      // and indoor track's own standard; the 20 is the common first-step-
      // acceleration test, and its own "20yd" SPRINT_PRESETS entry already
      // existed in sprint-tracking.ts before this drill did -- no tracking
      // code to add, just the Skill Bank entry), so they're tagged broadly
      // rather than Track & Field-only. "Starts" skillType makes all three
      // automatically Sprint-Timing-eligible (see
      // SPRINT_TIMING_ELIGIBLE_SKILL_TYPES below) without needing a
      // name-list entry the way a Footwork-typed drill would.
      { name: "20-Yard Dash", skillType: "Starts", sports: ["Football", "Track & Field", "Baseball", "Softball", "Basketball", "Soccer", "Lacrosse", "Field Hockey"], equipment: ["Stopwatch"], instructions: "Sprint 20 yards from a three-point or standing start at maximum effort -- the standard combine benchmark for first-step acceleration." },
      { name: "40-Yard Dash", skillType: "Starts", sports: ["Football", "Track & Field", "Baseball", "Softball", "Basketball", "Soccer", "Lacrosse", "Field Hockey"], equipment: ["Stopwatch"], instructions: "Sprint 40 yards from a three-point or standing start at maximum effort -- the standard combine benchmark for straight-line speed." },
      { name: "60-Yard Dash", skillType: "Starts", sports: ["Baseball", "Softball", "Track & Field", "Football"], equipment: ["Stopwatch"], instructions: "Sprint 60 yards from a standing start at maximum effort -- the standard baseball/softball combine benchmark for top-end speed." },
      // Jumps & Throws
      { name: "Long Jump Approach and Takeoff", skillType: "Jumps & Throws", sports: ["Track & Field"], equipment: [], instructions: "Build a consistent, accelerating approach run to a precise takeoff board hit without checking stride length late." },
      { name: "High Jump Approach Curve", skillType: "Jumps & Throws", sports: ["Track & Field"], equipment: [], instructions: "Run a curved approach that leans the body inward, converting horizontal speed into vertical lift at takeoff." },
      { name: "Shot Put Glide Technique", skillType: "Jumps & Throws", sports: ["Track & Field"], equipment: [], instructions: "Drive across the ring in a low glide before extending explosively through the release, keeping the shot tucked to the neck." },
      { name: "Discus Spin Technique", skillType: "Jumps & Throws", sports: ["Track & Field"], equipment: [], instructions: "Build rotational speed through the spin while staying balanced over the middle of the ring, releasing at the front." },
      { name: "Javelin Approach and Release", skillType: "Jumps & Throws", sports: ["Track & Field"], equipment: [], instructions: "Build momentum through a crossover approach before a whip-like release driven by the hips and shoulder, not just the arm." },
      { name: "Pole Vault Plant and Takeoff", skillType: "Jumps & Throws", sports: ["Track & Field"], equipment: [], instructions: "Time the pole plant to the final stride and drive the takeoff knee upward to begin the swing-up phase." },
      { name: "Triple Jump Phase Transitions", skillType: "Jumps & Throws", sports: ["Track & Field"], equipment: [], instructions: "Work the hop-step-jump rhythm, keeping each phase balanced rather than sacrificing the final jump for a bigger hop." },
      { name: "Hurdle Trail Leg Technique", skillType: "Jumps & Throws", sports: ["Track & Field"], equipment: ["Cones"], instructions: "Snap the trail leg through tight and fast over the hurdle, minimizing time spent in the air over each barrier." },

      // ============ CROSS-SPORT: ATHLETIC FOOTWORK & AGILITY (~22) ============
      // Deliberate overlap -- the "bleed" the sport picker's accordion is
      // built to surface, since a lateral shuffle or deceleration drill is
      // genuinely the same skill whether it's trained for basketball,
      // soccer, or football.
      { name: "Lateral Shuffle Footwork", skillType: "Agility", sports: ["Basketball", "Football", "Soccer", "Tennis", "Volleyball"], equipment: [], instructions: "Shuffle laterally in an athletic stance without crossing the feet, staying low and quick over short distances." },
      { name: "Backpedal to Sprint Transition", skillType: "Agility", sports: ["Football", "Basketball", "Soccer"], equipment: [], instructions: "Backpedal under control, then plant and explode forward into a full sprint on a called cue." },
      { name: "5-10-5 Pro Agility Footwork", skillType: "Agility", sports: ["Football", "Basketball", "Soccer", "Ice Hockey", "Lacrosse"], equipment: ["Cones"], instructions: "Sprint 5 yards, plant and touch the line, sprint 10 yards the other way, plant, then sprint 5 yards back through the start." },
      { name: "T-Drill Change of Direction", skillType: "Agility", sports: ["Basketball", "Soccer", "Football", "Volleyball"], equipment: ["Cones"], instructions: "Sprint forward, shuffle laterally to each side, then backpedal to the start in a T-shaped pattern." },
      { name: "Mirror Drill - Reactive Footwork", skillType: "Agility", sports: ["Basketball", "Soccer", "Tennis", "Football"], equipment: ["Partner"], instructions: "Mirror a partner's random lateral and forward-backward movements as closely and quickly as possible." },
      { name: "Ladder Drill - Icky Shuffle", skillType: "Footwork", sports: ["Football", "Basketball", "Soccer", "Track & Field"], equipment: ["Agility Ladder"], instructions: "Move through the ladder alternating a two-step-per-box pattern, staying light and quick on the balls of the feet." },
      { name: "Ladder Drill - Lateral High Knees", skillType: "Footwork", sports: ["Football", "Basketball", "Soccer", "Ice Hockey"], equipment: ["Agility Ladder"], instructions: "Move sideways through the ladder driving the knees high with each step, staying square to the ladder throughout." },
      { name: "Cone Zig-Zag Sprint", skillType: "Agility", sports: ["Soccer", "Football", "Basketball", "Lacrosse", "Field Hockey"], equipment: ["Cones"], instructions: "Sprint a zig-zag path between staggered cones, planting hard and cutting at each one without rounding the turn." },
      { name: "Deceleration and Stick Landing", skillType: "Agility", sports: ["Basketball", "Soccer", "Football", "Volleyball", "Tennis"], equipment: [], instructions: "Sprint and decelerate to a dead stop within a set distance, landing balanced with the knees bent, not locked out." },
      { name: "Reactive Cone Touch Drill", skillType: "Agility", sports: ["Basketball", "Soccer", "Football", "Tennis"], equipment: ["Cones", "Partner"], instructions: "React to a partner pointing at one of several cones and sprint to touch it as fast as possible." },
      { name: "Carioca Footwork Drill", skillType: "Footwork", sports: ["Soccer", "Basketball", "Football", "Tennis"], equipment: [], instructions: "Cross the trail leg alternately in front of and behind the lead leg while moving laterally at speed." },
      { name: "Box Drill Agility", skillType: "Agility", sports: ["Football", "Basketball", "Soccer", "Ice Hockey"], equipment: ["Cones"], instructions: "Sprint, shuffle, backpedal, and shuffle again around the four corners of a square, changing movement pattern at each cone." },
      { name: "Reaction Ball Footwork", skillType: "Agility", sports: ["Basketball", "Soccer", "Tennis", "Football"], equipment: ["Medicine Ball", "Partner"], instructions: "React to an irregularly bouncing ball dropped by a partner, closing the distance with quick, controlled footwork." },
      { name: "Overhand Throwing Mechanics", skillType: "Throwing", sports: ["Baseball", "Softball", "Football", "Volleyball", "Water Polo"], equipment: ["Balls"], instructions: "Load the throwing arm high with the elbow above the shoulder and drive through a full hip-to-shoulder rotation on release." },
      { name: "Crossover Step Acceleration", skillType: "Agility", sports: ["Baseball", "Softball", "Football", "Basketball", "Tennis"], equipment: [], instructions: "Drive off a crossover first step to accelerate laterally, common to a fielder's first move, a defensive closeout, or a wide receiver's release." },
      { name: "Reactive Start Drill", skillType: "Agility", sports: ["Football", "Basketball", "Soccer", "Track & Field", "Baseball"], equipment: ["Partner"], instructions: "Explode from a stationary athletic position on an unpredictable visual or audio cue from a partner." },
      { name: "Single-Leg Balance and Stability", skillType: "Agility", sports: ["Soccer", "Basketball", "Ice Hockey", "Tennis", "Golf"], equipment: [], instructions: "Hold a single-leg balance position, adding a reach or perturbation once the base position is stable." },
      { name: "Hip Turn and Open-Gate Drill", skillType: "Footwork", sports: ["Football", "Basketball", "Baseball", "Softball"], equipment: [], instructions: "Rotate the hips open to sprint at an angle without crossing the feet, common to a defensive back's turn or an infielder's first move." },
      { name: "Multi-Directional Sprint Cone Drill", skillType: "Agility", sports: ["Soccer", "Football", "Lacrosse", "Field Hockey", "Ice Hockey"], equipment: ["Cones"], instructions: "Sprint to a randomly called cone in one of several directions, forcing a true reactive decision rather than a memorized pattern." },
      { name: "Approach Run Rhythm Drill", skillType: "Footwork", sports: ["Volleyball", "Track & Field", "Football"], equipment: ["Cones"], instructions: "Build a consistent, rhythmic multi-step approach into a jump or kick, common to a volleyball attack approach or a track jump." },
      { name: "Quick Feet In-Place Drill", skillType: "Footwork", sports: ["Basketball", "Football", "Boxing", "Tennis", "Soccer"], equipment: ["Agility Ladder"], instructions: "Rapidly alternate foot contacts in place for a set time, building the fast, light ground contact common across reactive sports." },
      { name: "Change of Pace Running", skillType: "Sprint Mechanics", sports: ["Football", "Soccer", "Track & Field", "Baseball", "Softball"], equipment: [], instructions: "Alternate between a controlled jog and a full sprint burst on a called cue, building the ability to change gears without losing form." },
    ];

    for (const drill of multiSportSkillDrills) {
      if (existingSkillNames.has(drill.name)) continue;
      await storage.createSkillExercise(skillLibraryOwner.id, {
        ...drill,
        videoUrl: skillVideoSearchUrl(drill.name),
      });
    }

    // The 2026-11-22 library review's skill additions (warm-ups, landing and cutting, resisted and
    // flying sprints). Every "Warm-Up" one is outside the camera-eligible skill types below.
    for (const drill of LIBRARY_REVIEW_SKILL_DRILLS) {
      if (existingSkillNames.has(drill.name)) continue;
      await storage.createSkillExercise(skillLibraryOwner.id, {
        ...drill,
        videoUrl: skillVideoSearchUrl(drill.name),
      });
    }

    // Video-check eligibility default for skill drills: which ones a coach
    // can turn Sprint Timing or Mechanics tracking on for (see
    // SprintTrackingToggle/TrackingToggle client-side). Same cost-containment
    // rationale as the exercise videoEligible backfill above -- storage cost
    // scales with how many DISTINCT drills this is true for, not with
    // library size. Rule (skillType-driven, not a hand-picked name list,
    // since drills within a skillType are functionally interchangeable for
    // this purpose): a skillType with a real "correct form" a coach reviews
    // on camera is Mechanics-eligible; Agility/Starts and the timed-pattern
    // Footwork drills (ladder/cone/sprint, not positioning footwork) are
    // Sprint-Timing-eligible; everything else (reactive, positional,
    // continuous-flow, or contact-heavy) stays restricted.
    const MECHANICS_ELIGIBLE_SKILL_TYPES = new Set([
      "Hitting", "Pitching", "Throwing", "Fielding", "Catching", "Shooting",
      "Full Swing", "Groundstrokes", "Serve", "Serving", "QB Mechanics",
      "Kicking", "Sprint Mechanics", "Jumps & Throws", "Takedowns",
    ]);
    const SPRINT_TIMING_ELIGIBLE_SKILL_TYPES = new Set(["Agility", "Starts"]);
    const SPRINT_TIMING_ELIGIBLE_FOOTWORK_NAMES = new Set([
      "Approach Run Rhythm Drill", "Base Running - Turn at First", "Carioca Footwork Drill",
      "Crossover Step Drill", "First-Step Quickness Drill", "Home to First Sprint Drill",
      "Ladder Drill - Icky Shuffle", "Ladder Drill - Infield Feet", "Ladder Drill - Lateral High Knees",
      "Quick Feet In-Place Drill", "Rounding Bases Drill", "Steal Break Drill",
    ]);
    function isSkillVideoEligible(skillType: string, name: string): boolean {
      if (MECHANICS_ELIGIBLE_SKILL_TYPES.has(skillType)) return true;
      if (SPRINT_TIMING_ELIGIBLE_SKILL_TYPES.has(skillType)) return true;
      if (skillType === "Footwork" && SPRINT_TIMING_ELIGIBLE_FOOTWORK_NAMES.has(name)) return true;
      return false;
    }
    let skillVideoRestricted = 0;
    for (const existingSkill of await storage.getAllSkillExercises()) {
      // Nullable, not boolean-default -- only ever touches a row still at
      // null, so an admin's explicit edit always wins over a future reseed.
      if (existingSkill.videoEligible !== null) continue;
      if (isSkillVideoEligible(existingSkill.skillType, existingSkill.name)) continue;
      await storage.updateSkillExercise(existingSkill.id, { videoEligible: false });
      skillVideoRestricted++;
    }
    if (skillVideoRestricted > 0) {
      console.log(`Set videoEligible=false on ${skillVideoRestricted} skill drill(s) outside the camera-tracking-eligible set.`);
    }

    // COLLAPSE THE LIBRARY ROWS THAT ARE ONE MOVEMENT WRITTEN TWICE.
    //
    // Runs HERE, after both libraries exist and after the videoEligible backfills, because a
    // merge needs its survivor to be present -- mergeDuplicateExercise stands down rather than
    // deleting the last copy if it is not. See server/merge-duplicate-exercises.ts for why this
    // is a repoint and not a delete (almost every foreign key onto these two tables cascades).
    //
    // The duplicates' own seed definitions are GONE from the lists above, so they are not
    // recreated after being merged; this call is what moves the history off rows an older deploy
    // already created. Idempotent, so it costs one query per pair on every deploy after the first.
    await mergeNamedDuplicateExercises();

    // A CORRECTED INSTRUCTION ONLY REACHES A FRESH DATABASE, AND THAT HID A FIX FOR TWO WEEKS.
    //
    // The insert loop creates an exercise by NAME and nothing re-syncs `instructions` after, so a
    // correction to the seed text lands on a new install and never on one an earlier deploy has
    // already written to. Build 623 corrected the Barbell Shoulder Press -- it is STANDING, and
    // `postureForExercise` was fixed with it, which is the half that moves the numbers -- but on
    // 2026-10-07 the app on Scott's phone still read "Seated, bar at collarbone, press straight
    // overhead" under a lift he does standing, two weeks after the fix. He saw it in a screenshot;
    // nothing in the repo could have.
    //
    // Same shape as LIVE_DOCUMENT_PATCHES: keyed on the exact text that was wrong, so it rewrites
    // that and only that. An admin who has since edited the row has text that matches neither and
    // is left alone -- which a blanket re-sync from the seed could not promise, and these rows are
    // admin-editable. Idempotent: once rewritten the `from` no longer matches.
    const CORRECTED_EXERCISE_INSTRUCTIONS: { name: string; from: string; to: string }[] = [
      {
        name: "Barbell Shoulder Press",
        from:
          "Seated, bar at collarbone, press straight overhead without arching the back -- removing"
          + " leg drive isolates the shoulders more than a standing Overhead Press.",
        to:
          "Standing, bar at the collarbone, press straight overhead without arching the back."
          + " A seated barbell shoulder press is a different exercise.",
      },
    ];
    let instructionsCorrected = 0;
    for (const existingEx of await storage.getAllExercises()) {
      const patch = CORRECTED_EXERCISE_INSTRUCTIONS.find((p) => p.name === existingEx.name);
      if (!patch) continue;
      if ((existingEx.instructions ?? "").trim() !== patch.from.trim()) continue;
      await storage.updateExercise(existingEx.id, { instructions: patch.to });
      instructionsCorrected++;
    }
    if (instructionsCorrected > 0) {
      console.log(`[seed] corrected instructions on ${instructionsCorrected} exercise(s)`);
    }

    // Cross-sport Skill Bank paywall: which drills every Free Agent gets
    // free regardless of their signup sport (see
    // getVisibleSkillExercisesForFreeAgent and
    // SKILL_SPORT_UNLOCK_MONTHLY_PRICE_CENTS in shared/free-agent-tiers.ts).
    // This is exactly the CROSS-SPORT: ATHLETIC FOOTWORK & AGILITY block
    // seeded above -- a name list, not a sports.length-based inference,
    // since a future single-sport drill sharing the same skillType
    // shouldn't silently become free.
    const CROSS_SPORT_FREE_SKILL_NAMES = new Set([
      "Lateral Shuffle Footwork", "Backpedal to Sprint Transition", "5-10-5 Pro Agility Footwork",
      "T-Drill Change of Direction", "Mirror Drill - Reactive Footwork", "Ladder Drill - Icky Shuffle",
      "Ladder Drill - Lateral High Knees", "Cone Zig-Zag Sprint", "Deceleration and Stick Landing",
      "Reactive Cone Touch Drill", "Carioca Footwork Drill", "Box Drill Agility",
      "Reaction Ball Footwork", "Overhand Throwing Mechanics", "Crossover Step Acceleration",
      "Reactive Start Drill", "Single-Leg Balance and Stability", "Hip Turn and Open-Gate Drill",
      "Multi-Directional Sprint Cone Drill", "Approach Run Rhythm Drill", "Quick Feet In-Place Drill",
      "Change of Pace Running", "20-Yard Dash", "40-Yard Dash", "60-Yard Dash",
    ]);
    let skillCrossSportBackfilled = 0;
    for (const existingSkill of await storage.getAllSkillExercises()) {
      if (existingSkill.crossSportFree) continue;
      if (!CROSS_SPORT_FREE_SKILL_NAMES.has(existingSkill.name)) continue;
      await storage.updateSkillExercise(existingSkill.id, { crossSportFree: true });
      skillCrossSportBackfilled++;
    }
    if (skillCrossSportBackfilled > 0) {
      console.log(`Set crossSportFree=true on ${skillCrossSportBackfilled} cross-sport skill drill(s).`);
    }

    // The 2026-11-22 library review on the skill drills this database already has: hide the merged
    // and retired ones (never delete) and correct the tackling cue, keyed on its old text.
    const drillsHidden = await hideReviewedSkillDrills(skillLibraryOwner.id);
    const drillInstructionsCorrected = await correctReviewedSkillInstructions(skillLibraryOwner.id);
    const drillReviewLine = describeLibraryReviewChanges({
      exercisesHidden: 0,
      exercisesTagged: 0,
      drillsHidden,
      drillsRenamed,
      drillInstructionsCorrected,
    });
    if (drillReviewLine) console.log(drillReviewLine);
  }

  // The platform's first paid, drip-content Class: "American Hitting -
  // Athletic Hitting Development Program", 8 chapters of original
  // instructional content (server/seed-data/american-hitting-content.ts)
  // over the Hitting skill drills seeded just above. isForgeOfficial
  // (owned by the admin, same as the Skill Bank/Coaches Corner above) --
  // available to every coach to assign, and the only kind of Class a Free
  // Agent (no coach) can ever see or enroll in. Chapter 1 is free; Chapter
  // 2 is the payment wall; Chapters 3-8 ride free once past it, since
  // paymentRequired is checked per-lesson (see recomputeClassProgress).
  // Every lesson keeps the "immediate" default unlock rule -- reachability
  // for lesson N+1 already requires lesson N's skillAssignmentId to exist,
  // which for a quiz-bearing lesson only happens once the athlete has read
  // it, passed its quiz, and tapped Add to Calendar (activateClassLesson);
  // a coach who wants to additionally force real practice reps or a
  // minimum wait between chapters can layer that on with their own
  // classCoachSettings pacing override without touching this content.
  let americanHittingClassId: number | undefined;
  {
    const classOwner = forgeOwner;
    const AMERICAN_HITTING_CLASS_NAME = "American Hitting: Athletic Hitting Development Program";
    const existingClass = await db.query.classes.findFirst({
      where: and(eq(classes.name, AMERICAN_HITTING_CLASS_NAME), eq(classes.coachId, classOwner.id)),
    });
    americanHittingClassId = existingClass?.id;
    if (!existingClass) {
      const allSkills = await storage.getAllSkillExercises();
      const skillIdByName = new Map(allSkills.map((s) => [s.name, s.id]));
      function drillEx(name: string, orderIndex: number) {
        const skillExerciseId = skillIdByName.get(name);
        if (!skillExerciseId) {
          throw new Error(`American Hitting seed: missing skill exercise "${name}"`);
        }
        return {
          skillExerciseId,
          orderIndex,
          sets: 3,
          reps: "10",
          restSeconds: null,
          notes: null,
          trackingLevel: americanHittingTrackingLevel(name),
        };
      }

      const CHAPTER_DRILLS: Record<number, string[]> = {
        1: ["Athletic Stance Hold", "Tee Work - Inside Pitch", "Tee Work - Outside Pitch"],
        2: [
          "Athletic Stance Hold",
          "Stance-to-Load Walkthrough",
          "Ground Force Hop-to-Stance Drill",
          "Posture Line Drill",
        ],
        3: [
          "Colored-Ball Recognition Drill",
          "Front Toss Recognition Drill",
          "Velocity Variation Round",
          "Take/Swing Decision Drill",
          "Ball/Strike Recognition Drill",
        ],
        4: [
          "Pause-and-Go Load Drill",
          "Timing-Window Toss Drill",
          "Rhythm-to-Launch Drill",
          "Variable-Speed Batting Practice",
          "Two-Speed Front Toss Drill",
        ],
        5: [
          "Rotational Med Ball Scoop Throw",
          "Standing Rotational Med Ball Throw",
          "Resisted Rotation Drill",
          "Overload/Underload Bat Drill",
          "Max-Intent Tee Rounds",
        ],
        6: [
          "Contact Point Drill",
          "Tee Work - Inside Pitch",
          "Tee Work - Outside Pitch",
          "High Tee Drill (Top Hand Path)",
          "Opposite Field Hitting Drill",
        ],
        7: [
          "Fastball/Changeup Recognition Rounds",
          "Random Pitch Sequence Drill",
          "Breaking Ball Recognition Drill",
          "Two-Strike Approach Drill",
          "Competitive At-Bat Simulation",
        ],
        8: ["Live Batting Practice", "Max-Intent Tee Rounds"],
      };

      const structure = classStructureSchema.parse({
        name: AMERICAN_HITTING_CLASS_NAME,
        description:
          "Develop the athlete. Educate the hitter. Build the competitor. An 8-chapter athletic hitting development program teaching baseball and softball players to understand their swing, track and decide on pitches, and become complete, adjustable hitters -- not just memorize mechanical positions.",
        lessons: AMERICAN_HITTING_CHAPTERS.map((chapter) => ({
          lessonNumber: chapter.lessonNumber,
          title: chapter.title,
          description: chapter.description,
          unlockRule: "immediate" as const,
          unlockThreshold: null,
          // No chapter carries a price any more (shared/class-pricing-rule.ts).
          priceCents: null,
          exercises: (CHAPTER_DRILLS[chapter.lessonNumber] ?? []).map((name, i) => drillEx(name, i)),
          content: chapter.content,
          quizQuestions: chapter.quizQuestions,
        })),
      });

      const created = await storage.createClassWithStructure(classOwner.id, structure, true);
      americanHittingClassId = created.id;
      // createClassWithStructure always starts a class as a private draft
      // (see Batch N's "build in private, publish when ready" design) --
      // this is the platform's real, live, for-sale flagship Class, so
      // publish it immediately rather than leaving it invisible to every
      // Free Agent and coach until someone remembers to flip it by hand.
      await db.update(classes).set({ isDraft: false }).where(eq(classes.id, created.id));
      console.log(`Seeded "${AMERICAN_HITTING_CLASS_NAME}" class.`);
    }
  }

  // One-time (idempotent) correction: the class as originally seeded gave
  // every drill trackingLevel "none", which left every American Hitting
  // lesson entirely un-loggable -- see americanHittingTrackingLevel's own
  // comment. Updates trackingLevel IN PLACE on the existing
  // skillProgramExercises rows rather than going through
  // updateClassStructure's wipe-and-rebuild path, which would cascade-
  // delete any skillSessionLogs an athlete has already captured against
  // those exercise ids (see the onDelete: "cascade" FKs on
  // skillSessionLogs.skillProgramDayId/skillProgramExerciseId).
  if (americanHittingClassId != null) {
    // The one pricing rule (2026-10-04, shared/class-pricing-rule.ts): the $49.99 second
    // chapter this class shipped with is cleared, once, on the installation that has it.
    await db
      .update(classLessons)
      .set({ priceCents: null })
      .where(and(eq(classLessons.classId, americanHittingClassId), eq(classLessons.priceCents, 4999)));
    const lessonsWithDrills = await db.query.classLessons.findMany({
      where: eq(classLessons.classId, americanHittingClassId),
      with: {
        skillProgram: {
          with: {
            weeks: { with: { days: { with: { exercises: { with: { skillExercise: true } } } } } },
          },
        },
      },
    });
    for (const lesson of lessonsWithDrills) {
      const day = lesson.skillProgram.weeks[0]?.days[0];
      if (!day) continue;
      for (const ex of day.exercises) {
        const desired = americanHittingTrackingLevel(ex.skillExercise.name);
        if (ex.trackingLevel !== desired) {
          await db
            .update(skillProgramExercises)
            .set({ trackingLevel: desired })
            .where(eq(skillProgramExercises.id, ex.id));
        }
      }
    }
  }

  // Keeps each lesson's reading content (pages, videos, diagrams) in sync
  // with AMERICAN_HITTING_CHAPTERS on every deploy -- safe to just overwrite
  // in place, unlike the drill/exercise tree above, since `content` is a
  // plain JSON column on classLessons itself with nothing else keyed off
  // its shape (no session logs or ids reference it).
  if (americanHittingClassId != null) {
    const lessons = await db.query.classLessons.findMany({
      where: eq(classLessons.classId, americanHittingClassId),
      orderBy: asc(classLessons.lessonNumber),
    });
    for (const lesson of lessons) {
      const chapter = AMERICAN_HITTING_CHAPTERS.find((c) => c.lessonNumber === lesson.lessonNumber);
      if (!chapter) continue;
      await db.update(classLessons).set({ content: chapter.content }).where(eq(classLessons.id, lesson.id));
    }
  }

  // Keeps each lesson's quiz in sync with AMERICAN_HITTING_CHAPTERS on every
  // deploy too -- quiz questions are otherwise only ever created once, at
  // initial class creation, so a content edit (e.g. trimming question count)
  // would never reach an already-created class. Safe to wipe and rebuild:
  // deleting a question cascades its answers, and nothing else references
  // quiz question/answer ids -- results are graded live, with only the
  // pass/fail timestamp persisted on classLessonProgress.
  if (americanHittingClassId != null) {
    const lessons = await db.query.classLessons.findMany({
      where: eq(classLessons.classId, americanHittingClassId),
      orderBy: asc(classLessons.lessonNumber),
    });
    for (const lesson of lessons) {
      const chapter = AMERICAN_HITTING_CHAPTERS.find((c) => c.lessonNumber === lesson.lessonNumber);
      if (!chapter) continue;
      await db.delete(classLessonQuizQuestions).where(eq(classLessonQuizQuestions.classLessonId, lesson.id));
      for (const q of chapter.quizQuestions) {
        const [question] = await db
          .insert(classLessonQuizQuestions)
          .values({ classLessonId: lesson.id, orderIndex: q.orderIndex, questionText: q.questionText })
          .returning();
        await db.insert(classLessonQuizAnswers).values(
          q.answers.map((a) => ({
            questionId: question.id,
            orderIndex: a.orderIndex,
            answerText: a.answerText,
            isCorrect: a.isCorrect,
            explanation: a.explanation,
          })),
        );
      }
    }
  }

  // The repo-written Forge classes (server/seed-data/forge-classes): created once by name,
  // content re-synced every deploy. Same owner as the hitting class.
  await seedForgeClasses(forgeOwner.id);

  // The demo Free Agent is no longer pre-enrolled in the American Hitting class (2026-10-28):
  // the reinstated demo accounts hold nothing the seed invented, and a beta-flagged Free Agent
  // can open the class from the catalog for a screenshot like any comped account.

  // Coaches Corner: admin-authored coach education, seeded once and matched
  // by title (system-wide, not owner-scoped -- there's no per-coach
  // ownership concept here at all, see academyTracks in shared/schema.ts).
  {
    const existingTracks = await storage.getAllAcademyTracks();
    const existingTrackIdByTitle = new Map(existingTracks.map((t) => [t.title, t.id]));

    let seedAcademyPathsAfterTracks = false;
    const seedAcademyTracks: SeedAcademyTrack[] = [...COACHES_CORNER_TRACKS_ORIGINAL];

    // The six tracks added 2026-10-03 live one per file under seed-data/coaches-corner and
    // follow the original seven in the catalog. Same add-by-title rule.
    seedAcademyTracks.push(...COACHES_CORNER_TRACKS_2026_10);
    // The eleven tracks added 2026-10-04 (the rest of the field, Forge's own syllabus) follow.
    seedAcademyTracks.push(...COACHES_CORNER_TRACKS_2026_10_04);
    // The seven tracks added 2026-11-22, written from Forge's own research review, follow.
    seedAcademyTracks.push(...COACHES_CORNER_TRACKS_2026_11);
    seedAcademyPathsAfterTracks = true;

    for (const track of seedAcademyTracks) {
      const existingId = existingTrackIdByTitle.get(track.title);
      if (existingId == null) {
        await storage.createAcademyTrackWithStructure({
          title: track.title,
          description: track.description,
          keyPrinciplesForAi: track.keyPrinciplesForAi,
          orderIndex: seedAcademyTracks.indexOf(track),
          lessons: track.lessons.map((l) => ({ ...l, sources: [], flashcards: l.flashcards ?? [] })),
          quizQuestions: track.quizQuestions.map((q) => ({ ...q, questionType: q.questionType ?? "multiple_choice", payload: q.payload ?? null })),
        });
      } else {
        // Track already exists from an earlier deploy (lessons already
        // seeded) -- just backfill its quiz if it doesn't have one yet,
        // without touching lessons (see addQuizQuestionsToTrackIfNone's
        // comment on why this can't reuse updateAcademyTrackStructure).
        await storage.addQuizQuestionsToTrackIfNone(
          existingId,
          track.quizQuestions.map((q) => ({ ...q, questionType: q.questionType ?? "multiple_choice", payload: q.payload ?? null })),
        );
      }
    }

    // A repo correction to a lesson reaches a track that already exists (2026-10-08): overwrites
    // only lessons whose stored text is a version Forge shipped, never an admin's edit. See
    // server/seed-coaches-corner-lessons.ts.
    await resyncRepoTrackLessons(seedAcademyTracks, existingTrackIdByTitle);

    // Learning paths (2026-10-03), by title, after the tracks they point at exist. Created
    // once; an admin edits them from then on.
    if (seedAcademyPathsAfterTracks) {
      for (const path of COACHES_CORNER_PATHS_2026_10) await storage.ensureAcademyPath(path);
    }
  }

  // Forge's own research review (2026-11-22) in the AI knowledge library: one passage per
  // finding, licensed for derived content, written once and rewritten only when the review's
  // text changes. See server/seed-research-review.ts.
  {
    const review = await seedResearchReview(forgeOwner.id);
    console.log(`Research review in the knowledge library: ${review.action} (source ${review.sourceId}, ${review.passages} passages).`);
  }

  // Looked up system-wide (not scoped to this coach), same reasoning as the
  // exercise idempotency check above: this program's owner/name can change
  // after seeding (e.g. handed to the admin and renamed Forge-official), so
  // a coach-scoped check would see it as "new" again and recreate a
  // duplicate on every deploy. Matches on either name so it recognizes the
  // program whether or not that rename has happened yet.
  const allPrograms = await storage.getAllPrograms();
  const demoProgramExists = allPrograms.some((p) =>
    ["Forge Strength Block", "Forge Workout Program"].includes(p.name),
  );
  let program;
  if (!demoProgramExists) {
    program = await storage.createProgramWithStructure(libraryOwner.id, {
      name: "Forge Strength Block",
      description: "4-day full body strength & conditioning program.",
      blocks: [],
      weeks: [
        {
          weekNumber: 1,
          name: "Week 1 - Foundation",
          days: [
            {
              dayNumber: 1,
              title: "Lower Body Strength",
              isRestDay: false,
              exercises: [
                {
                  exerciseId: exerciseMap["Back Squat"],
                  orderIndex: 0,
                  sets: 5,
                  reps: "5",
                  weight: "75% 1RM",
                  restSeconds: 150,
                },
                {
                  exerciseId: exerciseMap["Box Jump"],
                  orderIndex: 1,
                  sets: 4,
                  reps: "5",
                  weight: "Bodyweight",
                  restSeconds: 90,
                },
              ],
            },
            {
              dayNumber: 2,
              title: "Upper Body Push/Pull",
              isRestDay: false,
              exercises: [
                {
                  exerciseId: exerciseMap["Bench Press"],
                  orderIndex: 0,
                  sets: 4,
                  reps: "8",
                  weight: "70% 1RM",
                  restSeconds: 90,
                  supersetGroup: "week1-day2-super",
                },
                {
                  exerciseId: exerciseMap["Pull-Up"],
                  orderIndex: 1,
                  sets: 4,
                  reps: "8-10",
                  weight: "Bodyweight",
                  restSeconds: 90,
                  supersetGroup: "week1-day2-super",
                },
              ],
            },
            {
              dayNumber: 3,
              title: "Rest / Recovery",
              isRestDay: true,
              exercises: [
                {
                  exerciseId: exerciseMap["Foam Roll Quads"],
                  orderIndex: 0,
                  sets: 1,
                  reps: "5 min",
                  weight: null,
                },
              ],
            },
            {
              dayNumber: 4,
              title: "Full Body Power",
              isRestDay: false,
              exercises: [
                {
                  exerciseId: exerciseMap["Clean & Jerk"],
                  orderIndex: 0,
                  sets: 5,
                  reps: "3",
                  weight: "65% 1RM",
                  restSeconds: 180,
                },
                {
                  exerciseId: exerciseMap["Deadlift"],
                  orderIndex: 1,
                  sets: 3,
                  reps: "5",
                  weight: "80% 1RM",
                  restSeconds: 180,
                },
              ],
            },
            {
              dayNumber: 5,
              title: "Conditioning",
              isRestDay: false,
              exercises: [
                {
                  exerciseId: exerciseMap["Kettlebell Swing"],
                  orderIndex: 0,
                  sets: 5,
                  reps: "20",
                  weight: "24kg",
                  restSeconds: 60,
                },
              ],
            },
            { dayNumber: 6, title: "Rest Day", isRestDay: true, exercises: [] },
            { dayNumber: 7, title: "Rest Day", isRestDay: true, exercises: [] },
          ],
        },
        {
          weekNumber: 2,
          name: "Week 2 - Build",
          days: [
            {
              dayNumber: 1,
              title: "Lower Body Strength",
              isRestDay: false,
              exercises: [
                {
                  exerciseId: exerciseMap["Back Squat"],
                  orderIndex: 0,
                  sets: 5,
                  reps: "5",
                  weight: "78% 1RM",
                  restSeconds: 150,
                },
              ],
            },
            {
              dayNumber: 2,
              title: "Upper Body Push/Pull",
              isRestDay: false,
              exercises: [
                {
                  exerciseId: exerciseMap["Bench Press"],
                  orderIndex: 0,
                  sets: 5,
                  reps: "5",
                  weight: "73% 1RM",
                  restSeconds: 150,
                },
              ],
            },
            { dayNumber: 3, title: "Rest Day", isRestDay: true, exercises: [] },
            {
              dayNumber: 4,
              title: "Full Body Power",
              isRestDay: false,
              exercises: [
                {
                  exerciseId: exerciseMap["Deadlift"],
                  orderIndex: 0,
                  sets: 3,
                  reps: "5",
                  weight: "82% 1RM",
                  restSeconds: 180,
                },
              ],
            },
            { dayNumber: 5, title: "Rest Day", isRestDay: true, exercises: [] },
            { dayNumber: 6, title: "Rest Day", isRestDay: true, exercises: [] },
            { dayNumber: 7, title: "Rest Day", isRestDay: true, exercises: [] },
          ],
        },
      ],
    });

    // Jordan's seeded assignment and logged 405x5 week were removed with the demo pair on
    // 2026-10-11 and are not recreated for the reinstated accounts (2026-10-28): a seeded set is
    // the data point this file was told to stop inventing.
  }

  // One-time production fixup, same idempotent post-hoc pattern as the
  // exercise-library handoff above: settle on a single "Forge" identity
  // (scott's real account once it exists, else the local demo admin) and
  // make sure the flagship program and a full-coverage test program are
  // both owned by it under the right name. Runs on every deploy forever;
  // each half no-ops once it's already been applied.
  const forgeIdentity = libraryOwner;
  if (forgeIdentity) {
    const strengthBlock = await db.query.programs.findFirst({
      where: eq(programs.name, "Forge Strength Block"),
    });
    if (strengthBlock) {
      await db
        .update(programs)
        .set({ coachId: forgeIdentity.id, name: "Forge Workout Program" })
        .where(eq(programs.id, strengthBlock.id));
      console.log('Renamed "Forge Strength Block" -> "Forge Workout Program" and flagged it Forge-official.');
    }

  }


  // One-time backfill (fully idempotent -- only ever touches rows where the
  // column is still NULL, never overwrites a coach's own choice): most of
  // the exercise library predates the bodyRegion/plane classification
  // fields, so without this the new filters/AI context would be empty for
  // almost everything already in the bank. Heuristic, not authoritative --
  // a coach can always correct an individual exercise afterward via the
  // edit form, same as any other tag.
  {
    const LOWER_BODY_MUSCLES = new Set([
      "Quads", "Hamstrings", "Glutes", "Calves", "Hip Flexors", "Adductors", "Ankle",
    ]);
    const UPPER_BODY_MUSCLES = new Set([
      "Chest", "Back", "Lats", "Traps", "Shoulders", "Biceps", "Triceps", "Forearms", "Neck",
    ]);
    const CORE_MUSCLES = new Set(["Core", "Abs", "Obliques", "Lower Back"]);

    function inferBodyRegion(muscleGroup: string): string | null {
      if (LOWER_BODY_MUSCLES.has(muscleGroup)) return "Lower Body";
      if (UPPER_BODY_MUSCLES.has(muscleGroup)) return "Upper Body";
      if (CORE_MUSCLES.has(muscleGroup)) return "Core";
      if (muscleGroup === "Full Body") return "Full Body";
      return null;
    }

    // Only Push/Press/Pull carries a meaningful horizontal/vertical split --
    // a chest- or back-tagged exercise in one of those movement types reads
    // as horizontal (bench press, rows), a shoulders- or lats-tagged one as
    // vertical (overhead press, pull-ups/lat pulldown).
    function inferPlane(movementType: string | null, muscleGroup: string): string | null {
      if (!movementType || !["Push", "Press", "Pull"].includes(movementType)) return null;
      if (muscleGroup === "Chest" || muscleGroup === "Back") return "Horizontal";
      if (muscleGroup === "Shoulders" || muscleGroup === "Lats") return "Vertical";
      return null;
    }

    const untagged = await db.query.exercises.findMany({
      where: and(isNull(exercises.bodyRegion), isNull(exercises.plane)),
    });
    let backfilled = 0;
    for (const ex of untagged) {
      const bodyRegion = inferBodyRegion(ex.muscleGroup);
      const plane = inferPlane(ex.movementType, ex.muscleGroup);
      if (bodyRegion || plane) {
        await db
          .update(exercises)
          .set({ bodyRegion, plane })
          .where(eq(exercises.id, ex.id));
        backfilled++;
      }
    }
    if (backfilled > 0) {
      console.log(`Backfilled bodyRegion/plane on ${backfilled} existing exercise(s).`);
    }
  }

  // One-time backfill (fully idempotent -- only ever touches rows where
  // signupSport is still NULL): existing accounts predate users.signupSport
  // (added for the Skill Bank sport-paywall), so without this every
  // pre-feature athlete would lose access to their own sport's drills the
  // moment the lock went live. Copies the current (mutable) sport into the
  // new immutable snapshot field exactly once -- afterward the two diverge
  // on purpose if the athlete edits their profile sport later.
  {
    const usersNeedingSignupSport = await db.query.users.findMany({
      where: isNull(users.signupSport),
    });
    let signupSportBackfilled = 0;
    for (const u of usersNeedingSignupSport) {
      if (!u.sport) continue;
      await db.update(users).set({ signupSport: u.sport }).where(eq(users.id, u.id));
      signupSportBackfilled++;
    }
    if (signupSportBackfilled > 0) {
      console.log(`Backfilled signupSport on ${signupSportBackfilled} existing account(s).`);
    }
  }

  // One-time backfill (fully idempotent -- only ever touches rows where the
  // column is still NULL, never overwrites a coach's own choice) of the
  // movementComplexity axis (Compound/Isolation/Combination) across the
  // ENTIRE existing exercise library, not just newly-seeded combination
  // exercises -- see movementComplexity's own comment in shared/schema.ts.
  // Heuristic, not authoritative, same posture as the bodyRegion/plane
  // backfill above: a coach can always correct an individual exercise
  // afterward via the edit form.
  //
  // The tricky part is that neither category nor movementType alone
  // reliably signals compound vs. isolation in this library -- e.g.
  // "Bulgarian Split Squat" is tagged category "accessory" (it's not a
  // day's MAIN lift) despite being a genuinely multi-joint, compound lunge
  // pattern, and "Barbell Curl" carries movementType "Pull" (the same tag
  // a compound row or pull-up gets) despite being single-joint isolation
  // work. So this leans on muscleGroup + a small set of well-known
  // single-joint name keywords for the ambiguous cases, and only trusts
  // movementType directly for the movement types that are unambiguously
  // multi-joint by definition (there's no isolated version of a squat, a
  // hinge, a lunge, a carry, or a rotational throw).
  {
    const movementComplexityToBackfill = await db.query.exercises.findMany({
      where: isNull(exercises.movementComplexity),
    });

    // Muscle groups essentially always trained single-joint by gym
    // convention, regardless of movementType or category tag.
    const ISOLATION_MUSCLES = new Set(["Biceps", "Triceps", "Forearms", "Calves"]);
    // Movement types that are inherently multi-joint -- no single-joint
    // version of a squat/hinge/lunge/carry/rotational-throw exists in
    // standard strength & conditioning vocabulary.
    const COMPOUND_MOVEMENT_TYPES = new Set(["Squat", "Hinge", "Lunge", "Carry", "Rotation"]);
    // Name keywords for the well-known single-joint exercises that live on
    // a larger muscle group's tag and would otherwise read as compound
    // (Leg Extension/Leg Curl on Quads/Hamstrings, Lateral/Front Raise and
    // Face Pull on Shoulders, a Chest/Rear-Delt Fly, a Shrug on Traps).
    const ISOLATION_NAME_HINTS = [
      "curl", "extension", "raise", "kickback", "pushdown", "fly", "flye",
      "pec deck", "face pull", "shrug", "wrist",
    ];

    function inferMovementComplexity(
      category: string,
      movementType: string | null,
      muscleGroup: string,
      name: string,
    ): string | null {
      if (movementType === "Combination") return "Combination";
      // Checked before the isolation-muscle-group shortcut below so it
      // always wins -- e.g. a Suitcase Carry is tagged muscleGroup
      // "Forearms" for its grip demand, but the carry itself loads the
      // whole body, so it must never fall through to "Isolation" just
      // because Forearms is usually a reliable isolation signal.
      if (movementType && COMPOUND_MOVEMENT_TYPES.has(movementType)) return "Compound";
      // Only trust the isolation-muscle-group/name-keyword signals for
      // actual resistance-training categories -- a conditioning-modality
      // exercise (Jump Rope, an assault bike) isn't a deliberate
      // single-joint accessory lift just because its tagged muscleGroup
      // happens to be a small one like Calves.
      if (category !== "conditioning") {
        if (ISOLATION_MUSCLES.has(muscleGroup)) return "Isolation";
        const nm = name.toLowerCase();
        if (
          muscleGroup !== "Full Body" &&
          ISOLATION_NAME_HINTS.some((hint) => nm.includes(hint))
        ) {
          return "Isolation";
        }
      }
      if (movementType === "Press" || movementType === "Push" || movementType === "Pull") {
        return "Compound";
      }
      return null;
    }

    let complexityBackfilled = 0;
    for (const ex of movementComplexityToBackfill) {
      const movementComplexity = inferMovementComplexity(
        ex.category,
        ex.movementType,
        ex.muscleGroup,
        ex.name,
      );
      if (!movementComplexity) continue;
      await db.update(exercises).set({ movementComplexity }).where(eq(exercises.id, ex.id));
      complexityBackfilled++;
    }
    if (complexityBackfilled > 0) {
      console.log(`Backfilled movementComplexity on ${complexityBackfilled} existing exercise(s).`);
    }
  }

  // One-time backfill of injury_history.body_region for rows written before
  // that column existed. Cohort queries normalise on read too, so this is
  // not load-bearing for correctness -- what it buys is a cheaper query and,
  // more usefully, a region a coach can actually SEE on the record and
  // correct when the guess is wrong. Only touches null rows, so a corrected
  // region is never overwritten by a later redeploy.
  {
    const unlabelled = await db
      .select({ id: injuryHistory.id, bodyPart: injuryHistory.bodyPart })
      .from(injuryHistory)
      .where(isNull(injuryHistory.bodyRegion));
    let regionBackfilled = 0;
    for (const row of unlabelled) {
      await db
        .update(injuryHistory)
        .set({ bodyRegion: normalizeInjuryRegion(row.bodyPart) })
        .where(eq(injuryHistory.id, row.id));
      regionBackfilled++;
    }
    if (regionBackfilled > 0) {
      console.log(`Backfilled bodyRegion on ${regionBackfilled} existing injury record(s).`);
    }
  }

  // The clickwrap agreement shown at signup. Seeded on a fresh install, and
  // migrated once on an install still carrying the placeholder this replaced
  // -- see server/seed-data/signup-agreement.ts for what it says and the
  // standing caveat that counsel has not reviewed it.
  //
  // Both guards exist to protect the same thing: an admin's own edit via
  // PUT /api/admin/legal-agreement must never be clobbered by a redeploy. The
  // migration therefore matches the placeholder EXACTLY rather than testing for
  // a prefix or a marker -- an installation carrying anything else is carrying
  // somebody's deliberate wording, including a hand-edited variant of the
  // placeholder, and is left alone.
  //
  // The healthcare notice below is appended, not included here, so this runs
  // before it and both paths converge on the same final document: a fresh
  // install gets terms-then-notice, and a migrated one keeps the notice it was
  // already carrying with the real terms now in front of it.
  const existingAgreement = await storage.getLegalAgreement();
  const agreement = nextSignupAgreement(existingAgreement);
  if (agreement !== null) {
    await storage.updateLegalAgreement(agreement);
    if (existingAgreement !== UNCONFIGURED_FALLBACK) {
      console.log("Replaced the placeholder signup agreement with the real terms.");
    }
  }

  // Healthcare-provider HIPAA-transparency notice -- appended to whatever
  // legalAgreement content is currently live (the placeholder above, or an
  // admin's own edit) rather than only seeded on a fresh install, since
  // this needs to reach real users today, not just future signups. Marker
  // string makes this idempotent across every redeploy: runs once, then a
  // permanent no-op, and never touches anything else in the document. Full
  // and honest by design -- lists what Forge actually does to secure data
  // (real, checkable mechanisms, not marketing language) alongside what it
  // does not yet have, exactly as it would be described to a lawyer.
  // Imported rather than restated -- the re-acceptance check strips this same marker.
  const currentAgreement = await storage.getLegalAgreement();
  if (!currentAgreement.includes(HEALTHCARE_NOTICE_MARKER)) {
    const healthcareNotice = `${HEALTHCARE_NOTICE_MARKER}:

Forge is built for athletic training and coaching, not clinical care -- it is not currently HIPAA compliant. If you're a physical therapist, physician, athletic trainer, or other licensed clinician considering using Forge with patients: please don't enter Protected Health Information (PHI) or treat Forge as your system of record for patient care. Forge has not signed a Business Associate Agreement (BAA) with any vendor, has not completed a formal HIPAA Security Risk Assessment, and has not been independently audited for HIPAA compliance.

Here's what Forge does do to protect the data it holds, in full:
- All traffic runs over HTTPS, and login sessions use signed, expiring cookies.
- Uploaded videos (form-check and skill clips) and coach-drawn annotations on them are protected by short-lived, cryptographically signed links, not public URLs -- a link expires within hours and only ever reaches someone the app already verified was allowed to see that specific person's video.
- For users under 18, raw video is automatically deleted after a set window (30 days under age 13, 90 days ages 13-17); performance numbers derived from that video are kept, but the footage itself is not retained indefinitely.
- Every terms-of-service acceptance is written to an immutable, insert-only audit log (timestamp, IP address, the exact document version shown).
- Any user can permanently delete their own account and every video tied to it themselves, at any time.
- Forge does not send user data to any third-party analytics or advertising tool -- there is no Google Analytics, Meta Pixel, Mixpanel, or similar tool anywhere in the app. The one exception is Sentry, used strictly for crash/error monitoring: it's configured to collect no cookies, headers, request/response bodies, database query data, or stack-frame variable values, and every error is passed through an additional filter that redacts anything email-shaped before it's sent.
- The only feature that reports on athletes in aggregate strips names, emails, and team affiliation, and refuses to display any group smaller than five people.

And what we don't have yet, stated plainly: no signed BAAs with our hosting or infrastructure vendors, no completed HIPAA Security Risk Assessment, no PHI-grade audit logging across the whole app (today that level of logging only covers video access), and no outside compliance certification. If your use case involves documenting patient assessments, diagnoses, or treatment plans, Forge is not yet the right tool for that -- we'd rather tell you now than have you find out later.`;
    await storage.updateLegalAgreement(
      currentAgreement === "No agreement has been configured yet."
        ? healthcareNotice
        : `${currentAgreement}\n\n${healthcareNotice}`,
    );
  }

  // ACTUAL NOTICE, for the people who cannot meet the in-app one.
  //
  // The agreement was just rewritten above, so every existing account is now on older terms.
  // An adult meets the new text at their next sign-in (needsTermsAcceptance on /api/auth/me);
  // a minor cannot answer at all, so their guardian is emailed once. See
  // server/terms-change-notice.ts for why the mark lives on the athlete's row. Best effort and
  // never allowed to fail the deploy -- a seed that dies here leaves the rest of it unrun.

  if (agreement !== null && existingAgreement !== UNCONFIGURED_FALLBACK) {
    try {
      const sent = await notifyGuardiansOfTermsChange();
      if (sent.guardiansEmailed > 0) {
        console.log(
          `Terms changed: emailed ${sent.guardiansEmailed} guardian(s) about ${sent.athletesMarked} athlete(s).`,
        );
      }
    } catch (err) {
      console.error("Could not send terms-change notices to guardians:", err);
    }
  }

  // One-time correction: the healthcare notice above originally claimed Sentry wasn't used at
  // all, which stopped being true once server/index.ts and client/src/main.tsx actually wired
  // error monitoring up for real. Same idempotent-patch shape as the two blocks above -- finds
  // the exact stale sentence in whatever's currently live and replaces it in place, a permanent
  // no-op on every redeploy after the first successful run, and leaves every other part of the
  // document (including any admin edits made since) untouched.
  const STALE_SENTRY_CLAIM =
    "Forge does not send user data to any third-party analytics or error-tracking service -- there is no Google Analytics, Meta Pixel, Sentry, Mixpanel, or similar tool anywhere in the app.";
  const CORRECTED_SENTRY_CLAIM =
    "Forge does not send user data to any third-party analytics or advertising tool -- there is no Google Analytics, Meta Pixel, Mixpanel, or similar tool anywhere in the app. The one exception is Sentry, used strictly for crash/error monitoring: it's configured to collect no cookies, headers, request/response bodies, database query data, or stack-frame variable values, and every error is passed through an additional filter that redacts anything email-shaped before it's sent.";
  const agreementForSentryFix = await storage.getLegalAgreement();
  if (agreementForSentryFix.includes(STALE_SENTRY_CLAIM)) {
    await storage.updateLegalAgreement(agreementForSentryFix.replace(STALE_SENTRY_CLAIM, CORRECTED_SENTRY_CLAIM));
  }

  // NOTHING SEEDS terms_of_service ANY MORE. The two Terms were merged on 2026-09-19 and the
  // signup clickwrap is the one that survived: /terms serves it, the admin documents page has no
  // editor for the retired document, and there is no version lane to move anybody onto, because
  // there is no newer version of it to move them onto. An installation that already has a
  // terms_of_service row KEEPS IT, unread -- see the retirement comment in
  // seed-data/legal-documents-draft.ts for why it is left rather than deleted. A fresh install
  // simply never gets one.
  // The privacy policy, like the parental notice, has a version lane rather than only patches --
  // its oldest shipped text predates both the research-sharing section and the subject-code
  // paragraph, so an installation holding it describes an analytics surface Forge no longer has.
  // Runs BEFORE the patch pass below, so a replaced document then gets the same address and
  // email corrections as everything else.
  const storedPrivacy = await storage.getLegalDocument("privacy_policy");
  const nextPrivacy = nextPrivacyPolicy(storedPrivacy?.content ?? null);
  if (nextPrivacy) {
    await storage.updateLegalDocument("privacy_policy", nextPrivacy);
    if (storedPrivacy) console.log("Replaced a superseded privacy policy with the current one.");
  }
  // The video and biometric consent. Unlike the four documents around it this one is LIVE --
  // recordBiometricRelease and logGuardianConsents snapshot it into a consent record as the
  // thing the person agreed to -- so it gets the same treatment the signup agreement got: seeded
  // on a fresh install, and migrated once on an install still carrying the draft, which told its
  // reader not to rely on it while being relied on. An admin's own release is left alone.
  const storedRelease = await storage.getLegalDocument("biometric_waiver");
  const nextRelease = nextBiometricRelease(storedRelease?.content ?? null);
  if (nextRelease) {
    await storage.updateLegalDocument("biometric_waiver", nextRelease);
    if (storedRelease) console.log("Replaced the draft biometric release with the real one.");
  }

  // The drafts above are only written when ABSENT, so a correction to their source text never
  // reaches an installation that already seeded them -- and what needed correcting was the
  // contact address, in documents whose whole job is telling somebody how to make a request.
  // Exact-match, replace in place, no-op on every redeploy after the first.
  for (const docType of LEGAL_DOC_TYPES) {
    const stored = await storage.getLegalDocument(docType);
    const patched = stored && patchLiveDocuments(stored.content);
    if (patched) {
      await storage.updateLegalDocument(docType, patched);
      console.log(`Filled the contact address in the stored ${docType} document.`);
    }
  }
  // The notice to parent or guardian. Like the biometric consent this one is DELIVERED rather
  // than published -- its text is embedded in the guardian-invite email, and for an athlete under
  // 13 it is what guardian_coppa_consent records as the thing agreed to -- so a correction has to
  // reach an installation that already seeded it, not just a fresh one. An admin's own wording is
  // left alone.
  const storedNotice = await storage.getLegalDocument("parental_notice");
  const nextNotice = nextParentalNotice(storedNotice?.content ?? null);
  if (nextNotice) {
    await storage.updateLegalDocument("parental_notice", nextNotice);
    if (storedNotice) console.log("Replaced the previous notice to parent or guardian.");
  }
  // THE SAME LANE AS THE NOTICE ABOVE, for the three documents that had none until 2026-10-08.
  //
  // These were `if (!(await getLegalDocument(x)))` -- created when absent and never touched
  // again -- so a correction to the EULA, the Assumption of Risk or the AI Terms reached a FRESH
  // database only, and every existing installation kept the old text with nothing to show it.
  // The fourth instance of that class in this repo; see EULA_PRIOR_SHIPPED for the other three
  // and for why the prior-shipped lists are empty today.
  //
  // Each next*() returns null when the stored text is already current OR when it is an admin's
  // own wording, so this is a no-op on every installation today and replaces only a version
  // Forge itself shipped.
  for (const [type, next] of [
    ["eula", nextEula(((await storage.getLegalDocument("eula"))?.content) ?? null)],
    [
      "assumption_of_risk",
      nextAssumptionOfRisk(((await storage.getLegalDocument("assumption_of_risk"))?.content) ?? null),
    ],
    [
      "ai_terms_of_use",
      nextAiTermsOfUse(((await storage.getLegalDocument("ai_terms_of_use"))?.content) ?? null),
    ],
  ] as const) {
    if (next) await storage.updateLegalDocument(type, next);
  }

  // The ExLib videos (2026-11-23) go onto the exercises and skill drills Forge already had, once.
  // At the end of the seed because the skill drills are created after the exercises, so a fresh
  // database ends up the same. A video somebody set by hand is never replaced (exlib-videos.ts).
  const exlibVideos = await applyExLibVideosOnce(libraryOwner.id);
  if (exlibVideos !== null) {
    console.log(
      `ExLib videos: wrote ${exlibVideos.written}; kept ${exlibVideos.keptHandChosen.length} chosen by hand; ${exlibVideos.notFound.length} not in this library.`,
    );
  }
  // Demo videos found for the rest (2026-11-23): onto a search placeholder only, once, never over a
  // video already there (seed-data/demo-videos-2026-11-23.ts says how each was chosen).
  const demoVideos = await applyVideoMappingsOnce(DEMO_VIDEOS_MARKER, libraryOwner.id, DEMO_VIDEOS_2026_11_23, true);
  if (demoVideos !== null) {
    console.log(`Demo videos: wrote ${demoVideos.written}; kept ${demoVideos.keptHandChosen.length} that already had one; ${demoVideos.notFound.length} not in this library.`);
  }

  // The demo accounts' paperwork is filed inside ensureDemoAccounts, beside the accounts.
  await removeSeededDemoAccounts(demoAccountPasswords !== null);
  // SEEDED_ADMIN_PASSWORD set: the account is wanted, with its login, and is left alone.
  if (demoAdmin && !seededAdminPassword) {
    const seededAdminRemains = await retireSeededAdmin(demoAdmin, scott);
    if (seededAdminRemains) await lockSeededAdminLogin(demoAdmin);
  }
  await retireSeededTestProgram();
  await logAccountInventory();

  console.log("Seed complete.");
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
