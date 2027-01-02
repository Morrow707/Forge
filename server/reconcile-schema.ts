import "dotenv/config";
import { pool } from "./db";

// One-time, fully idempotent schema reconciliation. Every statement here is
// additive-only (CREATE ... IF NOT EXISTS / ADD COLUMN IF NOT EXISTS / DROP
// NOT NULL, which is a no-op if already nullable) -- nothing renames, drops,
// or changes the type of anything that already exists. This exists because
// `drizzle-kit push --force` proved unreliable against this project's
// real, organically-evolved production database: its live-diff heuristics
// repeatedly misidentified genuinely new columns/tables as renames of
// unrelated old ones, silently aborting mid-migration in a non-interactive
// build. Since this script never asks Postgres to reconcile two structures
// it can't tell apart, it can't hit that failure mode, regardless of
// exactly what state the database is currently in.
// Split into two statements run as two separate pool.query() calls (see
// main() below), not one -- Postgres's simple query protocol treats a
// multi-statement string as a single implicit transaction, and a value
// added by ALTER TYPE ... ADD VALUE can't be read by a later statement in
// that same transaction ("unsafe use of new value" / hint: "New enum
// values must be committed before they can be used"). On a database that's
// already been through an earlier deploy, this never bites -- 'admin' (and
// every other ADD VALUE below) was already committed by a previous,
// separate process run. It DOES bite a genuinely from-scratch database
// (a fresh CI run, a disaster-recovery restore, a brand-new environment),
// which is exactly what surfaced it: SQL_PART_2's movement-screen-battery
// seed reads role = 'admin' in the same breath SQL_PART_1 would have just
// added that value. If a future edit adds another ALTER TYPE ... ADD VALUE
// followed by a same-run read of that value, split it the same way.
const SQL_PART_1 = `
DO $$ BEGIN
  CREATE TYPE "role" AS ENUM ('coach', 'athlete');
EXCEPTION WHEN duplicate_object THEN null; END $$;
ALTER TYPE "role" ADD VALUE IF NOT EXISTS 'admin';
ALTER TYPE "role" ADD VALUE IF NOT EXISTS 'guardian';

DO $$ BEGIN
  CREATE TYPE "weight_unit" AS ENUM ('lbs', 'kg');
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  CREATE TYPE "weight_mode" AS ENUM ('numeric', 'bodyweight', 'band');
EXCEPTION WHEN duplicate_object THEN null; END $$;
ALTER TYPE "weight_mode" ADD VALUE IF NOT EXISTS 'box';

DO $$ BEGIN
  CREATE TYPE "box_height_unit" AS ENUM ('in', 'm');
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  CREATE TYPE "food_log_meal" AS ENUM ('breakfast', 'lunch', 'dinner', 'snack');
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  CREATE TYPE "laterality" AS ENUM ('bilateral', 'unilateral');
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  CREATE TYPE "exercise_category" AS ENUM ('strength', 'conditioning', 'olympic', 'accessory', 'mobility', 'plyometric');
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  CREATE TYPE "tracking_level" AS ENUM ('none', 'bar_path', 'full');
EXCEPTION WHEN duplicate_object THEN null; END $$;
ALTER TYPE "tracking_level" ADD VALUE IF NOT EXISTS 'jump';
-- 'sprint' and 'mechanics' are Skills' own signals (see the comment on
-- trackingLevelEnum in shared/schema.ts) -- share this enum type as a
-- vocabulary convenience, skill_program_exercises stays a wholly separate
-- table either way.
ALTER TYPE "tracking_level" ADD VALUE IF NOT EXISTS 'sprint';
ALTER TYPE "tracking_level" ADD VALUE IF NOT EXISTS 'mechanics';
-- Rotation-engine modes (hip/shoulder separation, swing tempo, head sway)
-- -- see the comment on trackingLevelEnum in shared/schema.ts.
ALTER TYPE "tracking_level" ADD VALUE IF NOT EXISTS 'golf_swing';
ALTER TYPE "tracking_level" ADD VALUE IF NOT EXISTS 'baseball_swing';
-- Strength-side med ball object tracking -- see the comment on
-- trackingLevelEnum in shared/schema.ts.
ALTER TYPE "tracking_level" ADD VALUE IF NOT EXISTS 'med_ball';
-- Kettlebell swing (arc-pattern) and horizontal load (sled push/loaded
-- carry) tracking -- see the comment on trackingLevelEnum in
-- shared/schema.ts.
ALTER TYPE "tracking_level" ADD VALUE IF NOT EXISTS 'kb_swing';
ALTER TYPE "tracking_level" ADD VALUE IF NOT EXISTS 'horizontal_load';

DO $$ BEGIN
  CREATE TYPE "health_status" AS ENUM ('healthy', 'hurt');
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  CREATE TYPE "season_phase" AS ENUM ('off_season', 'pre_season', 'in_season', 'taper');
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  CREATE TYPE "goal_type" AS ENUM ('exercise', 'testing');
EXCEPTION WHEN duplicate_object THEN null; END $$;
-- 'skill' targets a best sprint-timing elapsedSeconds off skillSessionLogs
-- (see the comment on goalTypeEnum in shared/schema.ts) -- goals stays a
-- wholly strength-side table otherwise.
ALTER TYPE "goal_type" ADD VALUE IF NOT EXISTS 'skill';

DO $$ BEGIN
  CREATE TYPE "challenge_metric" AS ENUM ('workouts_completed', 'total_reps', 'total_volume');
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  CREATE TYPE "cara_activity_type" AS ENUM ('training', 'meeting', 'film_review', 'travel', 'other');
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  CREATE TYPE "cara_end_reason" AS ENUM ('completed', 'idle_timeout', 'manual_stop');
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  CREATE TYPE "trophy_category" AS ENUM ('workout_count', 'streak', 'pr_count');
EXCEPTION WHEN duplicate_object THEN null; END $$;
-- 'speed' counts sprint-timing captures (skillSessionLogs rows with
-- tracking_level 'sprint') -- see the comment on trophyCategoryEnum in
-- shared/schema.ts.
ALTER TYPE "trophy_category" ADD VALUE IF NOT EXISTS 'speed';
-- 'nutrition_streak' counts consecutive calendar days with a food-log
-- entry -- see shared/achievements.ts's NUTRITION_STREAK_TROPHIES comment.
ALTER TYPE "trophy_category" ADD VALUE IF NOT EXISTS 'nutrition_streak';

DO $$ BEGIN
  CREATE TYPE "trophy_tier" AS ENUM ('bronze', 'silver', 'gold');
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  CREATE TYPE "chat_role" AS ENUM ('athlete', 'assistant');
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  CREATE TYPE "program_chat_role" AS ENUM ('user', 'assistant');
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  CREATE TYPE "ai_knowledge_chat_role" AS ENUM ('admin', 'assistant');
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  CREATE TYPE "form_check_flag" AS ENUM ('best', 'worst');
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  CREATE TYPE "food_log_source" AS ENUM ('barcode', 'search', 'manual');
EXCEPTION WHEN duplicate_object THEN null; END $$;
ALTER TYPE "food_log_source" ADD VALUE IF NOT EXISTS 'photo';

DO $$ BEGIN
  CREATE TYPE "periodization_phase" AS ENUM ('accumulation', 'intensification', 'realization', 'deload', 'taper');
EXCEPTION WHEN duplicate_object THEN null; END $$;

-- Owned by connect-pg-simple at runtime; declared here only so it's never
-- mistaken for an "unclaimed" table by anything diffing live schema state.
CREATE TABLE IF NOT EXISTS "session" (
  "sid" varchar NOT NULL COLLATE "default",
  "sess" json NOT NULL,
  "expire" timestamp(6) NOT NULL
);
-- A table can have at most one primary key regardless of constraint name,
-- so Postgres raises invalid_table_definition (not duplicate_object) if one
-- already exists under a different name -- check directly instead of
-- guessing which exception class applies.
DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conrelid = '"session"'::regclass AND contype = 'p'
  ) THEN
    ALTER TABLE "session" ADD CONSTRAINT "session_pkey" PRIMARY KEY ("sid");
  END IF;
END $$;
CREATE INDEX IF NOT EXISTS "IDX_session_expire" ON "session" ("expire");

CREATE TABLE IF NOT EXISTS "users" (
  "id" serial PRIMARY KEY,
  "email" text NOT NULL,
  "password_hash" text NOT NULL,
  "name" text NOT NULL,
  "role" role NOT NULL,
  "coach_code" text,
  "preferred_weight_unit" weight_unit NOT NULL DEFAULT 'lbs',
  "age" integer,
  "height_in" integer,
  "body_weight_lbs" real,
  "sport" text,
  "position" text,
  "season_phase" season_phase,
  "forty_yard_dash" real,
  "vertical_jump_in" real,
  "broad_jump_in" real,
  "pro_agility_seconds" real,
  "three_cone_seconds" real,
  "bench_max_lbs" real,
  "squat_max_lbs" real,
  "deadlift_max_lbs" real,
  "phone" text,
  "notify_email" boolean NOT NULL DEFAULT true,
  "notify_sms" boolean NOT NULL DEFAULT false,
  "health_status" health_status NOT NULL DEFAULT 'healthy',
  "calendar_token" text,
  "created_at" timestamp NOT NULL DEFAULT now()
);
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "preferred_weight_unit" weight_unit NOT NULL DEFAULT 'lbs';
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "age" integer;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "height_in" integer;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "body_weight_lbs" real;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "sport" text;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "position" text;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "season_phase" season_phase;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "forty_yard_dash" real;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "vertical_jump_in" real;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "broad_jump_in" real;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "pro_agility_seconds" real;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "three_cone_seconds" real;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "bench_max_lbs" real;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "squat_max_lbs" real;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "deadlift_max_lbs" real;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "phone" text;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "notify_email" boolean NOT NULL DEFAULT true;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "notify_sms" boolean NOT NULL DEFAULT false;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "health_status" health_status NOT NULL DEFAULT 'healthy';
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "calendar_token" text;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "team_board_read_at" timestamp;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "cara_weekly_cap_minutes" integer;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "last_activity_at" timestamp;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "skill_fault_thresholds" json;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "mfa_enabled" boolean NOT NULL DEFAULT false;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "mfa_secret" text;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "mfa_backup_code_hashes" json;
-- DEFAULT true here (not false) is deliberate and only affects this ALTER's
-- one-time backfill of EXISTING rows -- every account created before this
-- feature existed becomes retroactively "verified" rather than suddenly
-- getting a verification nag it never had. New signups explicitly insert
-- emailVerified: false (see auth.ts), overriding this column default for
-- every row inserted after.
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "email_verified" boolean NOT NULL DEFAULT true;
CREATE UNIQUE INDEX IF NOT EXISTS "users_email_idx" ON "users" ("email");
CREATE UNIQUE INDEX IF NOT EXISTS "users_coach_code_idx" ON "users" ("coach_code");
CREATE UNIQUE INDEX IF NOT EXISTS "users_calendar_token_idx" ON "users" ("calendar_token");

CREATE TABLE IF NOT EXISTS "coach_athletes" (
  "id" serial PRIMARY KEY,
  "coach_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "athlete_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "created_at" timestamp NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS "coach_athlete_pair_idx" ON "coach_athletes" ("coach_id", "athlete_id");

DO $$ BEGIN
  CREATE TYPE "coach_athlete_request_status" AS ENUM ('pending', 'accepted', 'declined');
EXCEPTION WHEN duplicate_object THEN null; END $$;

CREATE TABLE IF NOT EXISTS "coach_athlete_requests" (
  "id" serial PRIMARY KEY,
  "coach_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "athlete_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "status" coach_athlete_request_status NOT NULL DEFAULT 'pending',
  "created_at" timestamp NOT NULL DEFAULT now(),
  "responded_at" timestamp
);
CREATE INDEX IF NOT EXISTS "coach_athlete_requests_athlete_idx" ON "coach_athlete_requests" ("athlete_id");

CREATE TABLE IF NOT EXISTS "teams" (
  "id" serial PRIMARY KEY,
  "coach_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "name" text NOT NULL,
  "code" text,
  "created_at" timestamp NOT NULL DEFAULT now()
);
ALTER TABLE "teams" ADD COLUMN IF NOT EXISTS "code" text;
CREATE UNIQUE INDEX IF NOT EXISTS "teams_code_idx" ON "teams" ("code");

CREATE TABLE IF NOT EXISTS "team_members" (
  "id" serial PRIMARY KEY,
  "team_id" integer NOT NULL REFERENCES "teams"("id") ON DELETE CASCADE,
  "athlete_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "team_member_pair_idx" ON "team_members" ("team_id", "athlete_id");

CREATE TABLE IF NOT EXISTS "team_challenges" (
  "id" serial PRIMARY KEY,
  "team_id" integer NOT NULL REFERENCES "teams"("id") ON DELETE CASCADE,
  "title" text NOT NULL,
  "metric" challenge_metric NOT NULL,
  "target_value" integer,
  "start_date" date NOT NULL,
  "end_date" date NOT NULL,
  "created_at" timestamp NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "team_challenges_team_idx" ON "team_challenges" ("team_id");

CREATE TABLE IF NOT EXISTS "team_game_days" (
  "id" serial PRIMARY KEY,
  "team_id" integer NOT NULL REFERENCES "teams"("id") ON DELETE CASCADE,
  "date" date NOT NULL,
  "opponent" text,
  "notes" text,
  "created_at" timestamp NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "team_game_days_team_idx" ON "team_game_days" ("team_id");

CREATE TABLE IF NOT EXISTS "coach_staff" (
  "id" serial PRIMARY KEY,
  "primary_coach_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "staff_coach_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "created_at" timestamp NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS "coach_staff_pair_idx" ON "coach_staff" ("primary_coach_id", "staff_coach_id");
CREATE INDEX IF NOT EXISTS "coach_staff_staff_idx" ON "coach_staff" ("staff_coach_id");

CREATE TABLE IF NOT EXISTS "exercises" (
  "id" serial PRIMARY KEY,
  "coach_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "name" text NOT NULL,
  "category" exercise_category NOT NULL DEFAULT 'strength',
  "muscle_group" text NOT NULL DEFAULT 'Full Body',
  "equipment" text NOT NULL DEFAULT 'Barbell',
  "movement_type" text,
  "laterality" laterality,
  "body_region" text,
  "plane" text,
  "is_corrective" boolean NOT NULL DEFAULT false,
  "video_eligible" boolean,
  "video_url" text,
  "instructions" text,
  "created_at" timestamp NOT NULL DEFAULT now()
);
ALTER TABLE "exercises" ADD COLUMN IF NOT EXISTS "movement_type" text;
ALTER TABLE "exercises" ADD COLUMN IF NOT EXISTS "laterality" laterality;
ALTER TABLE "exercises" ADD COLUMN IF NOT EXISTS "body_region" text;
ALTER TABLE "exercises" ADD COLUMN IF NOT EXISTS "plane" text;
ALTER TABLE "exercises" ADD COLUMN IF NOT EXISTS "movement_complexity" text;
ALTER TABLE "exercises" ADD COLUMN IF NOT EXISTS "is_corrective" boolean NOT NULL DEFAULT false;
ALTER TABLE "exercises" ADD COLUMN IF NOT EXISTS "video_eligible" boolean;
ALTER TABLE "exercises" ADD COLUMN IF NOT EXISTS "uses_weight" boolean NOT NULL DEFAULT true;
ALTER TABLE "exercises" ADD COLUMN IF NOT EXISTS "uses_bodyweight" boolean NOT NULL DEFAULT false;
ALTER TABLE "exercises" ADD COLUMN IF NOT EXISTS "uses_band" boolean NOT NULL DEFAULT false;
ALTER TABLE "exercises" ADD COLUMN IF NOT EXISTS "uses_box" boolean NOT NULL DEFAULT false;
ALTER TABLE "exercises" ADD COLUMN IF NOT EXISTS "secondary_muscles" json;
ALTER TABLE "exercises" ADD COLUMN IF NOT EXISTS "sports" json;
-- Exercise tags (2026-11-22): joints, purposes, positions, youth classification and a caution
-- note, so warm-up, joint-care and return-to-training drills live in this library and one search
-- finds them. All nullable, so every existing exercise stays an ordinary, unclassified lift.
ALTER TABLE "exercises" ADD COLUMN IF NOT EXISTS "joints" json;
ALTER TABLE "exercises" ADD COLUMN IF NOT EXISTS "purposes" json;
ALTER TABLE "exercises" ADD COLUMN IF NOT EXISTS "positions" json;
ALTER TABLE "exercises" ADD COLUMN IF NOT EXISTS "youth_safe" boolean;
ALTER TABLE "exercises" ADD COLUMN IF NOT EXISTS "caution_note" text;
-- Library review (2026-11-22): a Forge exercise is HIDDEN, never deleted, when it is retired or
-- merged into another. Past sets, programs and assignments keep pointing at the row and still show
-- its name; only the library, the picker, search and new AI suggestions leave it out. Nullable, so
-- every existing row stays visible. merged_into_name names the exercise a merged name now points at.
-- restored_at is written when an admin brings one back, so the seed never hides it again.
ALTER TABLE "exercises" ADD COLUMN IF NOT EXISTS "retired_at" timestamp;
ALTER TABLE "exercises" ADD COLUMN IF NOT EXISTS "merged_into_name" text;
ALTER TABLE "exercises" ADD COLUMN IF NOT EXISTS "restored_at" timestamp;

-- Fully separate from "exercises" -- see the comment on skillExercises in
-- shared/schema.ts for why this isn't just a category on the same table.
CREATE TABLE IF NOT EXISTS "skill_exercises" (
  "id" serial PRIMARY KEY,
  "coach_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "name" text NOT NULL,
  "skill_type" text NOT NULL DEFAULT 'Hitting',
  "sports" json,
  "equipment" json,
  "video_url" text,
  "instructions" text,
  "created_at" timestamp NOT NULL DEFAULT now(),
  "video_eligible" boolean,
  "cross_sport_free" boolean NOT NULL DEFAULT false
);
CREATE INDEX IF NOT EXISTS "skill_exercises_coach_idx" ON "skill_exercises" ("coach_id");
ALTER TABLE "skill_exercises" ADD COLUMN IF NOT EXISTS "video_eligible" boolean;
ALTER TABLE "skill_exercises" ADD COLUMN IF NOT EXISTS "cross_sport_free" boolean NOT NULL DEFAULT false;
ALTER TABLE "skill_exercises" ADD COLUMN IF NOT EXISTS "targets" json;
-- Library review (2026-11-22): the same hide-not-delete pair as on "exercises".
ALTER TABLE "skill_exercises" ADD COLUMN IF NOT EXISTS "retired_at" timestamp;
ALTER TABLE "skill_exercises" ADD COLUMN IF NOT EXISTS "merged_into_name" text;
ALTER TABLE "skill_exercises" ADD COLUMN IF NOT EXISTS "restored_at" timestamp;
-- equipment was a free-text "Bat, Balls, Screen" string until the skill
-- picker got a real equipment filter -- converts any row still on the old
-- text column to a real json array (comma-split), guarded by the column's
-- actual current type so this is a no-op once already converted, safe to
-- re-run forever like everything else in this file.
DO $$ BEGIN
  IF (SELECT data_type FROM information_schema.columns
      WHERE table_name = 'skill_exercises' AND column_name = 'equipment') = 'text' THEN
    ALTER TABLE "skill_exercises" ALTER COLUMN "equipment" TYPE json USING (
      CASE WHEN equipment IS NULL OR equipment = '' THEN NULL
      ELSE to_json(string_to_array(equipment, ', ')) END
    );
  END IF;
END $$;

-- Mirrors programs -> program_weeks -> program_days -> program_exercises ->
-- assignments, but referencing skill_exercises and dropping the
-- strength-specific concepts (blocks/phases, supersets, tracking level,
-- video-check, correctives) that don't apply to a skill drill.
CREATE TABLE IF NOT EXISTS "skill_programs" (
  "id" serial PRIMARY KEY,
  "coach_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "name" text NOT NULL,
  "description" text,
  "created_at" timestamp NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS "skill_program_chat_messages" (
  "id" serial PRIMARY KEY,
  "skill_program_id" integer NOT NULL REFERENCES "skill_programs"("id") ON DELETE CASCADE,
  "author_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "role" program_chat_role NOT NULL,
  "content" text NOT NULL,
  "created_at" timestamp NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "skill_program_chat_messages_program_idx" ON "skill_program_chat_messages" ("skill_program_id", "created_at");

CREATE TABLE IF NOT EXISTS "skill_program_weeks" (
  "id" serial PRIMARY KEY,
  "program_id" integer NOT NULL REFERENCES "skill_programs"("id") ON DELETE CASCADE,
  "week_number" integer NOT NULL,
  "name" text
);
CREATE INDEX IF NOT EXISTS "skill_program_weeks_program_idx" ON "skill_program_weeks" ("program_id");

CREATE TABLE IF NOT EXISTS "skill_program_days" (
  "id" serial PRIMARY KEY,
  "week_id" integer NOT NULL REFERENCES "skill_program_weeks"("id") ON DELETE CASCADE,
  "day_number" integer NOT NULL,
  "title" text NOT NULL DEFAULT 'Skill Session',
  "is_rest_day" boolean NOT NULL DEFAULT false
);
CREATE INDEX IF NOT EXISTS "skill_program_days_week_idx" ON "skill_program_days" ("week_id");

CREATE TABLE IF NOT EXISTS "skill_program_exercises" (
  "id" serial PRIMARY KEY,
  "day_id" integer NOT NULL REFERENCES "skill_program_days"("id") ON DELETE CASCADE,
  "skill_exercise_id" integer NOT NULL REFERENCES "skill_exercises"("id") ON DELETE CASCADE,
  "order_index" integer NOT NULL DEFAULT 0,
  "sets" integer NOT NULL DEFAULT 3,
  "reps" text NOT NULL DEFAULT '10',
  "rest_seconds" integer,
  "notes" text,
  "tracking_level" tracking_level NOT NULL DEFAULT 'none'
);
CREATE INDEX IF NOT EXISTS "skill_program_exercises_day_idx" ON "skill_program_exercises" ("day_id");
ALTER TABLE "skill_program_exercises" ADD COLUMN IF NOT EXISTS "tracking_level" tracking_level NOT NULL DEFAULT 'none';
ALTER TABLE "skill_program_exercises" ADD COLUMN IF NOT EXISTS "per_set_reps" json;
ALTER TABLE "skill_program_exercises" ADD COLUMN IF NOT EXISTS "video_url" text;

CREATE TABLE IF NOT EXISTS "skill_assignments" (
  "id" serial PRIMARY KEY,
  "skill_program_id" integer NOT NULL REFERENCES "skill_programs"("id") ON DELETE CASCADE,
  "athlete_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "coach_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "start_date" date NOT NULL,
  "duration_weeks" integer NOT NULL DEFAULT 1,
  "date_overrides" json,
  "created_at" timestamp NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "skill_assignments_athlete_idx" ON "skill_assignments" ("athlete_id");
ALTER TABLE "skill_assignments" ADD COLUMN IF NOT EXISTS "ended_on" date;
CREATE INDEX IF NOT EXISTS "skill_assignments_coach_idx" ON "skill_assignments" ("coach_id");

CREATE TABLE IF NOT EXISTS "skill_session_logs" (
  "id" serial PRIMARY KEY,
  "skill_assignment_id" integer NOT NULL REFERENCES "skill_assignments"("id") ON DELETE CASCADE,
  "skill_program_day_id" integer NOT NULL REFERENCES "skill_program_days"("id") ON DELETE CASCADE,
  "skill_program_exercise_id" integer NOT NULL REFERENCES "skill_program_exercises"("id") ON DELETE CASCADE,
  "athlete_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "tracking_level" tracking_level NOT NULL,
  "elapsed_seconds" real,
  "distance_yards" real,
  "preset_id" text,
  "camera_angle" text,
  "faults" json,
  "hip_shoulder_separation_deg" real,
  "weight_transfer_pct" real,
  "hip_rotation_deg" real,
  "arm_slot_deg" real,
  "arm_slot_label" text,
  "well_sequenced" boolean,
  "video_url" text,
  "coach_annotation_url" text,
  "created_at" timestamp NOT NULL DEFAULT now(),
  "video_favorited" boolean NOT NULL DEFAULT false,
  "pending_deletion_at" date
);
ALTER TABLE "skill_session_logs" ADD COLUMN IF NOT EXISTS "tracking_diagnostics" json;
ALTER TABLE "skill_session_logs" ADD COLUMN IF NOT EXISTS "video_favorited" boolean NOT NULL DEFAULT false;
ALTER TABLE "skill_session_logs" ADD COLUMN IF NOT EXISTS "pending_deletion_at" date;
ALTER TABLE "skill_session_logs" ADD COLUMN IF NOT EXISTS "hip_shoulder_separation_deg" real;
ALTER TABLE "skill_session_logs" ADD COLUMN IF NOT EXISTS "weight_transfer_pct" real;
ALTER TABLE "skill_session_logs" ADD COLUMN IF NOT EXISTS "hip_rotation_deg" real;
ALTER TABLE "skill_session_logs" ADD COLUMN IF NOT EXISTS "video_url" text;
ALTER TABLE "skill_session_logs" ADD COLUMN IF NOT EXISTS "coach_annotation_url" text;
ALTER TABLE "skill_session_logs" ADD COLUMN IF NOT EXISTS "arm_slot_deg" real;
ALTER TABLE "skill_session_logs" ADD COLUMN IF NOT EXISTS "arm_slot_label" text;
ALTER TABLE "skill_session_logs" ADD COLUMN IF NOT EXISTS "well_sequenced" boolean;
ALTER TABLE "skill_session_logs" ADD COLUMN IF NOT EXISTS "preset_id" text;
CREATE INDEX IF NOT EXISTS "skill_session_logs_athlete_idx" ON "skill_session_logs" ("athlete_id");
CREATE INDEX IF NOT EXISTS "skill_session_logs_assignment_idx" ON "skill_session_logs" ("skill_assignment_id");

DO $$ BEGIN
  CREATE TYPE "exercise_submission_status" AS ENUM ('pending', 'approved', 'rejected');
EXCEPTION WHEN duplicate_object THEN null; END $$;

CREATE TABLE IF NOT EXISTS "exercise_submissions" (
  "id" serial PRIMARY KEY,
  "exercise_id" integer NOT NULL REFERENCES "exercises"("id") ON DELETE CASCADE,
  "submitted_by" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "coach_count" integer NOT NULL DEFAULT 1,
  "status" exercise_submission_status NOT NULL DEFAULT 'pending',
  "created_at" timestamp NOT NULL DEFAULT now(),
  "resolved_at" timestamp
);
ALTER TABLE "exercise_submissions" ADD COLUMN IF NOT EXISTS "coach_count" integer NOT NULL DEFAULT 1;

DO $$ BEGIN
  CREATE TYPE "exercise_report_status" AS ENUM ('open', 'resolved');
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  CREATE TYPE "exercise_issue_type" AS ENUM ('broken_video', 'wrong_info', 'misspelling', 'other');
EXCEPTION WHEN duplicate_object THEN null; END $$;

CREATE TABLE IF NOT EXISTS "exercise_reports" (
  "id" serial PRIMARY KEY,
  "exercise_id" integer NOT NULL REFERENCES "exercises"("id") ON DELETE CASCADE,
  "reported_by" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "issue_type" exercise_issue_type NOT NULL,
  "note" text,
  "status" exercise_report_status NOT NULL DEFAULT 'open',
  "created_at" timestamp NOT NULL DEFAULT now(),
  "resolved_at" timestamp
);

CREATE TABLE IF NOT EXISTS "programs" (
  "id" serial PRIMARY KEY,
  "coach_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "name" text NOT NULL,
  "description" text,
  "created_at" timestamp NOT NULL DEFAULT now(),
  "ai_authored" boolean NOT NULL DEFAULT false
);
ALTER TABLE "programs" ADD COLUMN IF NOT EXISTS "ai_authored" boolean NOT NULL DEFAULT false;
-- Program tags (2026-11-22) for the program search: sport, season phase, positions, joints and
-- purposes. All nullable; an untagged program reads exactly as before.
ALTER TABLE "programs" ADD COLUMN IF NOT EXISTS "sport" text;
ALTER TABLE "programs" ADD COLUMN IF NOT EXISTS "season_phase" text;
ALTER TABLE "programs" ADD COLUMN IF NOT EXISTS "positions" json;
ALTER TABLE "programs" ADD COLUMN IF NOT EXISTS "joints" json;
ALTER TABLE "programs" ADD COLUMN IF NOT EXISTS "purposes" json;
-- Position and team layers (2026-11-22), the Forge season programs' swaps, extra care drills and
-- girls'-team warm-up additions, applied per assignment on read (shared/season-program-layers.ts).
-- Nullable; a program with no layers reads exactly as before.
ALTER TABLE "programs" ADD COLUMN IF NOT EXISTS "layers" json;

CREATE TABLE IF NOT EXISTS "program_blocks" (
  "id" serial PRIMARY KEY,
  "program_id" integer NOT NULL REFERENCES "programs"("id") ON DELETE CASCADE,
  "name" text NOT NULL,
  "phase" periodization_phase,
  "order_index" integer NOT NULL DEFAULT 0,
  "notes" text
);
CREATE INDEX IF NOT EXISTS "program_blocks_program_idx" ON "program_blocks" ("program_id");

CREATE TABLE IF NOT EXISTS "program_weeks" (
  "id" serial PRIMARY KEY,
  "program_id" integer NOT NULL REFERENCES "programs"("id") ON DELETE CASCADE,
  "week_number" integer NOT NULL,
  "name" text,
  "block_id" integer REFERENCES "program_blocks"("id") ON DELETE SET NULL
);
ALTER TABLE "program_weeks" ADD COLUMN IF NOT EXISTS "block_id" integer REFERENCES "program_blocks"("id") ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS "program_weeks_block_idx" ON "program_weeks" ("block_id");

CREATE TABLE IF NOT EXISTS "program_days" (
  "id" serial PRIMARY KEY,
  "week_id" integer NOT NULL REFERENCES "program_weeks"("id") ON DELETE CASCADE,
  "day_number" integer NOT NULL,
  "title" text NOT NULL DEFAULT 'Training Day',
  "is_rest_day" boolean NOT NULL DEFAULT false
);

CREATE TABLE IF NOT EXISTS "program_exercises" (
  "id" serial PRIMARY KEY,
  "day_id" integer NOT NULL REFERENCES "program_days"("id") ON DELETE CASCADE,
  "exercise_id" integer NOT NULL REFERENCES "exercises"("id") ON DELETE CASCADE,
  "order_index" integer NOT NULL DEFAULT 0,
  "sets" integer NOT NULL DEFAULT 3,
  "reps" text NOT NULL DEFAULT '10',
  "weight" text,
  "rest_seconds" integer,
  "notes" text,
  "superset_group" text,
  "rest_after_group_only" boolean NOT NULL DEFAULT false,
  "tracking_level" tracking_level NOT NULL DEFAULT 'none',
  "video_check_enabled" boolean NOT NULL DEFAULT false
);
ALTER TABLE "program_exercises" ADD COLUMN IF NOT EXISTS "superset_group" text;
ALTER TABLE "program_exercises" ADD COLUMN IF NOT EXISTS "rest_after_group_only" boolean NOT NULL DEFAULT false;
ALTER TABLE "program_exercises" ADD COLUMN IF NOT EXISTS "tracking_level" tracking_level NOT NULL DEFAULT 'none';
ALTER TABLE "program_exercises" ADD COLUMN IF NOT EXISTS "video_check_enabled" boolean NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS "assignments" (
  "id" serial PRIMARY KEY,
  "program_id" integer NOT NULL REFERENCES "programs"("id") ON DELETE CASCADE,
  "athlete_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "coach_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "start_date" date NOT NULL,
  "correctives_enabled" boolean NOT NULL DEFAULT true,
  "duration_weeks" integer NOT NULL DEFAULT 1,
  "date_overrides" json,
  "created_at" timestamp NOT NULL DEFAULT now()
);
ALTER TABLE "assignments" ADD COLUMN IF NOT EXISTS "correctives_enabled" boolean NOT NULL DEFAULT true;
ALTER TABLE "assignments" ADD COLUMN IF NOT EXISTS "duration_weeks" integer NOT NULL DEFAULT 1;
ALTER TABLE "assignments" ADD COLUMN IF NOT EXISTS "date_overrides" json;
ALTER TABLE "assignments" ADD COLUMN IF NOT EXISTS "ended_on" date;

CREATE TABLE IF NOT EXISTS "assignment_correctives" (
  "id" serial PRIMARY KEY,
  "assignment_id" integer NOT NULL REFERENCES "assignments"("id") ON DELETE CASCADE,
  "program_day_id" integer NOT NULL REFERENCES "program_days"("id") ON DELETE CASCADE,
  "exercise_id" integer NOT NULL REFERENCES "exercises"("id") ON DELETE CASCADE,
  "order_index" integer NOT NULL DEFAULT 0,
  "sets" integer NOT NULL DEFAULT 3,
  "reps" text NOT NULL DEFAULT '10',
  "weight" text,
  "rest_seconds" integer,
  "notes" text,
  "created_at" timestamp NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS "assignment_exercise_overrides" (
  "id" serial PRIMARY KEY,
  "assignment_id" integer NOT NULL REFERENCES "assignments"("id") ON DELETE CASCADE,
  "program_day_id" integer NOT NULL REFERENCES "program_days"("id") ON DELETE CASCADE,
  "program_exercise_id" integer NOT NULL REFERENCES "program_exercises"("id") ON DELETE CASCADE,
  "substitute_exercise_id" integer NOT NULL REFERENCES "exercises"("id") ON DELETE CASCADE,
  "reason" text,
  "created_at" timestamp NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "assignment_exercise_overrides_assignment_day_idx" ON "assignment_exercise_overrides" ("assignment_id", "program_day_id");
CREATE UNIQUE INDEX IF NOT EXISTS "assignment_exercise_overrides_unique_idx" ON "assignment_exercise_overrides" ("assignment_id", "program_day_id", "program_exercise_id");

CREATE TABLE IF NOT EXISTS "assignment_exercise_regressions" (
  "id" serial PRIMARY KEY,
  "assignment_id" integer NOT NULL REFERENCES "assignments"("id") ON DELETE CASCADE,
  "program_day_id" integer NOT NULL REFERENCES "program_days"("id") ON DELETE CASCADE,
  "program_exercise_id" integer NOT NULL REFERENCES "program_exercises"("id") ON DELETE CASCADE,
  "date" text NOT NULL,
  "sets" integer NOT NULL,
  "reps" text NOT NULL,
  "load_hint" text NOT NULL,
  "summary" text NOT NULL,
  "athlete_note" text,
  "created_at" timestamp NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "assignment_exercise_regressions_assignment_day_idx" ON "assignment_exercise_regressions" ("assignment_id", "program_day_id");
CREATE UNIQUE INDEX IF NOT EXISTS "assignment_exercise_regressions_unique_idx" ON "assignment_exercise_regressions" ("assignment_id", "program_day_id", "program_exercise_id", "date");

CREATE TABLE IF NOT EXISTS "workout_logs" (
  "id" serial PRIMARY KEY,
  "assignment_id" integer NOT NULL REFERENCES "assignments"("id") ON DELETE CASCADE,
  "program_day_id" integer NOT NULL REFERENCES "program_days"("id") ON DELETE CASCADE,
  "athlete_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "date" date NOT NULL,
  "completed" boolean NOT NULL DEFAULT false,
  "completed_at" timestamp
);
CREATE UNIQUE INDEX IF NOT EXISTS "workout_log_day_instance_idx" ON "workout_logs" ("assignment_id", "program_day_id", "date");

CREATE TABLE IF NOT EXISTS "workout_log_entries" (
  "id" serial PRIMARY KEY,
  "workout_log_id" integer NOT NULL REFERENCES "workout_logs"("id") ON DELETE CASCADE,
  "program_exercise_id" integer REFERENCES "program_exercises"("id") ON DELETE SET NULL,
  "exercise_id" integer REFERENCES "exercises"("id") ON DELETE SET NULL,
  "corrective_id" integer REFERENCES "assignment_correctives"("id") ON DELETE CASCADE,
  "weight_mode" weight_mode NOT NULL DEFAULT 'numeric',
  "rpe" integer,
  "notes" text,
  "actual_sets" integer,
  "actual_reps" text,
  "actual_weight" text
);
ALTER TABLE "workout_log_entries" ADD COLUMN IF NOT EXISTS "corrective_id" integer;
ALTER TABLE "workout_log_entries" ADD COLUMN IF NOT EXISTS "weight_mode" weight_mode NOT NULL DEFAULT 'numeric';
ALTER TABLE "workout_log_entries" ADD COLUMN IF NOT EXISTS "actual_sets" integer;
ALTER TABLE "workout_log_entries" ADD COLUMN IF NOT EXISTS "actual_reps" text;
ALTER TABLE "workout_log_entries" ADD COLUMN IF NOT EXISTS "actual_weight" text;
-- Originally required; correctives-only entries now leave this null instead.
ALTER TABLE "workout_log_entries" ALTER COLUMN "program_exercise_id" DROP NOT NULL;
DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'workout_log_entries_corrective_id_assignment_correctives_id_fk'
  ) THEN
    ALTER TABLE "workout_log_entries" ADD CONSTRAINT "workout_log_entries_corrective_id_assignment_correctives_id_fk"
      FOREIGN KEY ("corrective_id") REFERENCES "assignment_correctives"("id") ON DELETE CASCADE;
  END IF;
END $$;

-- Bug fix, 2026-08-29: program_exercise_id was ON DELETE CASCADE, and
-- updateProgramDay deletes+reinserts a program day's ENTIRE programExercises
-- row set on every edit, even ones that don't touch a given exercise. That
-- silently cascade-deleted every athlete's already-logged sets for the day
-- -- real weight, tracked velocities, video refs, everything -- the instant
-- a coach edited anything about that day. Switching to SET NULL stops the
-- destructive delete going forward; it cannot undo cascade-deletes that
-- already happened before this migration ran. exercise_id is a permanent,
-- submission-time snapshot of which exercise a set was actually logged
-- against (see submitWorkoutLog), so historical reads no longer depend on
-- programExercises still existing, or still pointing at the same exercise
-- it did at log time. Backfilled below from the live join for every
-- existing row whose program_exercise_id link is still intact; rows
-- already orphaned by a past cascade-delete have no recoverable identity.
ALTER TABLE "workout_log_entries" ADD COLUMN IF NOT EXISTS "exercise_id" integer REFERENCES "exercises"("id") ON DELETE SET NULL;
UPDATE "workout_log_entries" wle
  SET "exercise_id" = pe."exercise_id"
  FROM "program_exercises" pe
  WHERE wle."program_exercise_id" = pe."id" AND wle."exercise_id" IS NULL;
DO $$ BEGIN
  ALTER TABLE "workout_log_entries" DROP CONSTRAINT IF EXISTS "workout_log_entries_program_exercise_id_program_exercises_id_fk";
  ALTER TABLE "workout_log_entries" ADD CONSTRAINT "workout_log_entries_program_exercise_id_program_exercises_id_fk"
    FOREIGN KEY ("program_exercise_id") REFERENCES "program_exercises"("id") ON DELETE SET NULL;
END $$;

-- A coach removing a drill from a skill program day used to cascade-delete every athlete's
-- logged session for it -- video, metrics, trust scores and all. The strength side settled this
-- long ago (see workout_log_entries above); the skill side kept NOT NULL + CASCADE. Backfilled
-- from the still-intact link the same way, and rows already destroyed by a past cascade are
-- simply not there to recover.
ALTER TABLE "skill_session_logs" ADD COLUMN IF NOT EXISTS "skill_exercise_id" integer REFERENCES "skill_exercises"("id") ON DELETE SET NULL;
UPDATE "skill_session_logs" ssl
  SET "skill_exercise_id" = spe."skill_exercise_id"
  FROM "skill_program_exercises" spe
  WHERE ssl."skill_program_exercise_id" = spe."id" AND ssl."skill_exercise_id" IS NULL;
DO $$ BEGIN
  ALTER TABLE "skill_session_logs" ALTER COLUMN "skill_program_exercise_id" DROP NOT NULL;
  ALTER TABLE "skill_session_logs" DROP CONSTRAINT IF EXISTS "skill_session_logs_skill_program_exercise_id_skill_program_exercises_id_fk";
  ALTER TABLE "skill_session_logs" DROP CONSTRAINT IF EXISTS "skill_session_logs_skill_program_exercise_id_fkey";
  ALTER TABLE "skill_session_logs" ADD CONSTRAINT "skill_session_logs_skill_program_exercise_id_skill_program_exercises_id_fk"
    FOREIGN KEY ("skill_program_exercise_id") REFERENCES "skill_program_exercises"("id") ON DELETE SET NULL;
END $$;

CREATE TABLE IF NOT EXISTS "workout_set_entries" (
  "id" serial PRIMARY KEY,
  "log_entry_id" integer NOT NULL REFERENCES "workout_log_entries"("id") ON DELETE CASCADE,
  "set_number" integer NOT NULL,
  "reps" text,
  "weight" text,
  "weight_unit_at_log" weight_unit,
  "peak_velocity_mps" real,
  "mean_velocity_mps" real,
  "concentric_seconds" real,
  "eccentric_seconds" real,
  "bar_path_deviation_cm" real,
  "bar_path_trace" json
);
ALTER TABLE "workout_set_entries" ADD COLUMN IF NOT EXISTS "weight_unit_at_log" weight_unit;
ALTER TABLE "workout_set_entries" ADD COLUMN IF NOT EXISTS "band_color" text;
ALTER TABLE "workout_set_entries" ADD COLUMN IF NOT EXISTS "box_height" text;
ALTER TABLE "workout_set_entries" ADD COLUMN IF NOT EXISTS "box_height_unit" box_height_unit;
ALTER TABLE "workout_set_entries" ADD COLUMN IF NOT EXISTS "peak_velocity_mps" real;
ALTER TABLE "workout_set_entries" ADD COLUMN IF NOT EXISTS "mean_velocity_mps" real;
ALTER TABLE "workout_set_entries" ADD COLUMN IF NOT EXISTS "concentric_seconds" real;
ALTER TABLE "workout_set_entries" ADD COLUMN IF NOT EXISTS "eccentric_seconds" real;
ALTER TABLE "workout_set_entries" ADD COLUMN IF NOT EXISTS "bar_path_deviation_cm" real;
ALTER TABLE "workout_set_entries" ADD COLUMN IF NOT EXISTS "bar_path_trace" json;
ALTER TABLE "workout_set_entries" ADD COLUMN IF NOT EXISTS "form_faults" json;
ALTER TABLE "workout_set_entries" ADD COLUMN IF NOT EXISTS "rep_breakdown" json;
ALTER TABLE "workout_set_entries" ADD COLUMN IF NOT EXISTS "arm_path_trace" json;
ALTER TABLE "workout_set_entries" ADD COLUMN IF NOT EXISTS "peak_power_watts" real;
ALTER TABLE "workout_set_entries" ADD COLUMN IF NOT EXISTS "mean_power_watts" real;
ALTER TABLE "workout_set_entries" ADD COLUMN IF NOT EXISTS "eccentric_mean_velocity_mps" real;
ALTER TABLE "workout_set_entries" ADD COLUMN IF NOT EXISTS "rom_cm" real;
ALTER TABLE "workout_set_entries" ADD COLUMN IF NOT EXISTS "velocity_loss_percent" real;
ALTER TABLE "workout_set_entries" ADD COLUMN IF NOT EXISTS "form_check_video_url" text;
ALTER TABLE "workout_set_entries" ADD COLUMN IF NOT EXISTS "form_check_flag" form_check_flag;
ALTER TABLE "workout_set_entries" ADD COLUMN IF NOT EXISTS "jump_height_cm" real;
ALTER TABLE "workout_set_entries" ADD COLUMN IF NOT EXISTS "jump_distance_cm" real;
ALTER TABLE "workout_set_entries" ADD COLUMN IF NOT EXISTS "ground_contact_seconds" real;
ALTER TABLE "workout_set_entries" ADD COLUMN IF NOT EXISTS "reactive_strength_index" real;
ALTER TABLE "workout_set_entries" ADD COLUMN IF NOT EXISTS "jump_breakdown" json;
ALTER TABLE "workout_set_entries" ADD COLUMN IF NOT EXISTS "leg_drive_asymmetry" json;
ALTER TABLE "workout_set_entries" ADD COLUMN IF NOT EXISTS "arm_drive_asymmetry" json;
ALTER TABLE "workout_set_entries" ADD COLUMN IF NOT EXISTS "trust_scores" json;

CREATE TABLE IF NOT EXISTS "workout_comments" (
  "id" serial PRIMARY KEY,
  "assignment_id" integer NOT NULL REFERENCES "assignments"("id") ON DELETE CASCADE,
  "program_day_id" integer NOT NULL REFERENCES "program_days"("id") ON DELETE CASCADE,
  "author_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "body" text NOT NULL,
  "video_url" text,
  "image_url" text,
  "date" text,
  "created_at" timestamp NOT NULL DEFAULT now()
);
ALTER TABLE "workout_comments" ADD COLUMN IF NOT EXISTS "image_url" text;
ALTER TABLE "workout_comments" ADD COLUMN IF NOT EXISTS "date" text;

CREATE TABLE IF NOT EXISTS "notifications" (
  "id" serial PRIMARY KEY,
  "user_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "type" text NOT NULL,
  "title" text NOT NULL,
  "body" text NOT NULL,
  "link" text,
  "read" boolean NOT NULL DEFAULT false,
  "created_at" timestamp NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS "password_reset_tokens" (
  "id" serial PRIMARY KEY,
  "user_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "token_hash" text NOT NULL,
  "expires_at" timestamp NOT NULL,
  "used_at" timestamp,
  "created_at" timestamp NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS "email_verification_tokens" (
  "id" serial PRIMARY KEY,
  "user_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "token_hash" text NOT NULL,
  "expires_at" timestamp NOT NULL,
  "used_at" timestamp,
  "created_at" timestamp NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS "push_subscriptions" (
  "id" serial PRIMARY KEY,
  "user_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "endpoint" text NOT NULL,
  "p256dh" text NOT NULL,
  "auth" text NOT NULL,
  "created_at" timestamp NOT NULL DEFAULT now()
);

-- Native-app twin of push_subscriptions above (APNs device tokens instead
-- of a Web Push endpoint) -- added to shared/schema.ts when native push
-- shipped, but never added here, so it never existed on the live database
-- at all: every APNs subscribe/lookup hit "relation does not exist"
-- instead of just returning empty. Same missing-reconcile-line class of
-- bug as arm_drive_asymmetry/trust_scores below.
CREATE TABLE IF NOT EXISTS "apns_device_tokens" (
  "id" serial PRIMARY KEY,
  "user_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "device_token" text NOT NULL,
  "created_at" timestamp NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS "apns_device_tokens_device_token_idx" ON "apns_device_tokens" ("device_token");
CREATE INDEX IF NOT EXISTS "apns_device_tokens_user_idx" ON "apns_device_tokens" ("user_id");

CREATE TABLE IF NOT EXISTS "team_posts" (
  "id" serial PRIMARY KEY,
  "coach_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "author_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "body" text NOT NULL,
  "created_at" timestamp NOT NULL DEFAULT now()
);
ALTER TABLE "team_posts" ADD COLUMN IF NOT EXISTS "is_announcement" boolean NOT NULL DEFAULT false;
CREATE INDEX IF NOT EXISTS "team_posts_coach_idx" ON "team_posts" ("coach_id");

CREATE TABLE IF NOT EXISTS "body_metrics" (
  "id" serial PRIMARY KEY,
  "athlete_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "date" date NOT NULL,
  "weight" real NOT NULL,
  "weight_unit" weight_unit NOT NULL DEFAULT 'lbs',
  "body_fat_percent" real,
  "notes" text,
  "created_at" timestamp NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "body_metrics_athlete_idx" ON "body_metrics" ("athlete_id");

CREATE TABLE IF NOT EXISTS "nutrition_targets" (
  "id" serial PRIMARY KEY,
  "athlete_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "calories_kcal" integer,
  "protein_g" real,
  "carbs_g" real,
  "fat_g" real,
  "fiber_g" real,
  "water_oz" real,
  "calcium_mg" real,
  "iron_mg" real,
  "vitamin_d_mcg" real,
  "potassium_mg" real,
  "magnesium_mg" real,
  "sodium_mg" real,
  "vitamin_b12_mcg" real,
  "zinc_mg" real,
  "notes" text,
  "updated_by_user_id" integer REFERENCES "users"("id") ON DELETE SET NULL,
  "updated_at" timestamp NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS "nutrition_targets_athlete_idx" ON "nutrition_targets" ("athlete_id");

CREATE TABLE IF NOT EXISTS "food_log_entries" (
  "id" serial PRIMARY KEY,
  "athlete_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "date" date NOT NULL,
  "description" text NOT NULL,
  "brand" text,
  "serving_description" text,
  "calories_kcal" integer,
  "protein_g" real,
  "carbs_g" real,
  "fat_g" real,
  "fiber_g" real,
  "sodium_mg" real,
  "calcium_mg" real,
  "iron_mg" real,
  "vitamin_d_mcg" real,
  "potassium_mg" real,
  "magnesium_mg" real,
  "vitamin_b12_mcg" real,
  "zinc_mg" real,
  "source" food_log_source NOT NULL,
  "barcode" text,
  "logged_at" timestamp NOT NULL DEFAULT now()
);
ALTER TABLE "food_log_entries" ADD COLUMN IF NOT EXISTS "calcium_mg" real;
ALTER TABLE "food_log_entries" ADD COLUMN IF NOT EXISTS "iron_mg" real;
ALTER TABLE "food_log_entries" ADD COLUMN IF NOT EXISTS "vitamin_d_mcg" real;
ALTER TABLE "food_log_entries" ADD COLUMN IF NOT EXISTS "potassium_mg" real;
ALTER TABLE "food_log_entries" ADD COLUMN IF NOT EXISTS "magnesium_mg" real;
ALTER TABLE "food_log_entries" ADD COLUMN IF NOT EXISTS "vitamin_b12_mcg" real;
ALTER TABLE "food_log_entries" ADD COLUMN IF NOT EXISTS "zinc_mg" real;
-- Nullable on purpose: an entry logged before meal grouping existed has no answer, and a
-- backfill from its timestamp would invent one. See foodLogMealEnum in shared/schema.ts.
ALTER TABLE "food_log_entries" ADD COLUMN IF NOT EXISTS "meal" "food_log_meal";
CREATE INDEX IF NOT EXISTS "food_log_entries_athlete_date_idx" ON "food_log_entries" ("athlete_id", "date");

-- Water logged against nutritionTargets.water_oz, which has been settable since nutrition
-- targets shipped with nothing able to log against it.
CREATE TABLE IF NOT EXISTS "water_log_entries" (
  "id" serial PRIMARY KEY,
  "athlete_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "date" date NOT NULL,
  "amount_oz" real NOT NULL,
  "logged_at" timestamp NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "water_log_entries_athlete_date_idx" ON "water_log_entries" ("athlete_id", "date");

CREATE TABLE IF NOT EXISTS "testing_results" (
  "id" serial PRIMARY KEY,
  "athlete_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "date" date NOT NULL,
  "forty_yard_dash" real,
  "vertical_jump_in" real,
  "broad_jump_in" real,
  "pro_agility_seconds" real,
  "three_cone_seconds" real,
  "bench_max_lbs" real,
  "squat_max_lbs" real,
  "deadlift_max_lbs" real,
  "created_at" timestamp NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "testing_results_athlete_idx" ON "testing_results" ("athlete_id");
CREATE UNIQUE INDEX IF NOT EXISTS "testing_results_athlete_date_idx" ON "testing_results" ("athlete_id", "date");
ALTER TABLE "testing_results" ADD COLUMN IF NOT EXISTS "three_cone_seconds" real;

CREATE TABLE IF NOT EXISTS "goniometer_readings" (
  "id" serial PRIMARY KEY,
  "athlete_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "recorded_by" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "date" date NOT NULL,
  "joint" text NOT NULL,
  "movement" text NOT NULL,
  "angle_degrees" real NOT NULL,
  "notes" text,
  "created_at" timestamp NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "goniometer_readings_athlete_idx" ON "goniometer_readings" ("athlete_id");
CREATE INDEX IF NOT EXISTS "goniometer_readings_athlete_joint_idx" ON "goniometer_readings" ("athlete_id", "joint");

CREATE TABLE IF NOT EXISTS "weakness_reports" (
  "id" serial PRIMARY KEY,
  "athlete_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "generated_by" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "summary" text NOT NULL,
  "deficits" json NOT NULL,
  "created_at" timestamp NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "weakness_reports_athlete_idx" ON "weakness_reports" ("athlete_id");

CREATE TABLE IF NOT EXISTS "goals" (
  "id" serial PRIMARY KEY,
  "athlete_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "created_by" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "type" goal_type NOT NULL,
  "exercise_id" integer REFERENCES "exercises"("id") ON DELETE CASCADE,
  "testing_metric" text,
  "skill_exercise_id" integer REFERENCES "skill_exercises"("id") ON DELETE CASCADE,
  "target_value" real NOT NULL,
  "target_unit" text NOT NULL,
  "target_date" date,
  "created_at" timestamp NOT NULL DEFAULT now()
);
ALTER TABLE "goals" ADD COLUMN IF NOT EXISTS "skill_exercise_id" integer REFERENCES "skill_exercises"("id") ON DELETE CASCADE;
ALTER TABLE "goals" ADD COLUMN IF NOT EXISTS "achieved_at" timestamp;
ALTER TABLE "goals" ADD COLUMN IF NOT EXISTS "archived_at" timestamp;
CREATE INDEX IF NOT EXISTS "goals_athlete_idx" ON "goals" ("athlete_id");

CREATE TABLE IF NOT EXISTS "wellness_checkins" (
  "id" serial PRIMARY KEY,
  "athlete_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "date" date NOT NULL,
  "sleep_hours" real NOT NULL,
  "soreness" integer NOT NULL,
  "stress" integer NOT NULL,
  "hydration" integer NOT NULL DEFAULT 3,
  "mental_focus" integer NOT NULL DEFAULT 3,
  "body_pain_map" json NOT NULL DEFAULT '[]',
  "created_at" timestamp NOT NULL DEFAULT now()
);
ALTER TABLE "wellness_checkins" ADD COLUMN IF NOT EXISTS "hydration" integer NOT NULL DEFAULT 3;
ALTER TABLE "wellness_checkins" ADD COLUMN IF NOT EXISTS "mental_focus" integer NOT NULL DEFAULT 3;
ALTER TABLE "wellness_checkins" ADD COLUMN IF NOT EXISTS "body_pain_map" json NOT NULL DEFAULT '[]';
CREATE INDEX IF NOT EXISTS "wellness_checkins_athlete_idx" ON "wellness_checkins" ("athlete_id");
CREATE UNIQUE INDEX IF NOT EXISTS "wellness_checkins_athlete_date_idx" ON "wellness_checkins" ("athlete_id", "date");

CREATE TABLE IF NOT EXISTS "cara_sessions" (
  "id" serial PRIMARY KEY,
  "athlete_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "activity_type" cara_activity_type NOT NULL,
  "started_at" timestamp NOT NULL DEFAULT now(),
  "last_activity_at" timestamp NOT NULL DEFAULT now(),
  "ended_at" timestamp,
  "end_reason" cara_end_reason,
  "logged_by_coach_id" integer REFERENCES "users"("id") ON DELETE SET NULL,
  "note" text
);
CREATE INDEX IF NOT EXISTS "cara_sessions_athlete_idx" ON "cara_sessions" ("athlete_id");
CREATE INDEX IF NOT EXISTS "cara_sessions_open_idx" ON "cara_sessions" ("athlete_id", "ended_at");
-- logged_by_coach_id originally had no ON DELETE behavior at all (the
-- Postgres default, RESTRICT), the only FK in this file that was missing
-- one -- would have blocked deleting a coach's account if they ever
-- manually logged a CARA activity themselves. Re-points an already-live
-- table's constraint at ON DELETE SET NULL to match; a no-op on a fresh
-- database, which already gets it from the CREATE TABLE above.
ALTER TABLE "cara_sessions" DROP CONSTRAINT IF EXISTS "cara_sessions_logged_by_coach_id_fkey";
ALTER TABLE "cara_sessions" ADD CONSTRAINT "cara_sessions_logged_by_coach_id_fkey"
  FOREIGN KEY ("logged_by_coach_id") REFERENCES "users"("id") ON DELETE SET NULL;

CREATE TABLE IF NOT EXISTS "athlete_trophies" (
  "id" serial PRIMARY KEY,
  "athlete_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "key" text NOT NULL,
  "category" trophy_category NOT NULL,
  "tier" trophy_tier NOT NULL,
  "label" text NOT NULL,
  "threshold" integer NOT NULL,
  "unlocked_at" timestamp NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "athlete_trophies_athlete_idx" ON "athlete_trophies" ("athlete_id");
CREATE UNIQUE INDEX IF NOT EXISTS "athlete_trophies_athlete_key_idx" ON "athlete_trophies" ("athlete_id", "key");

-- ACWR red-zone coach-alert dedup (shared/schema.ts acwrRiskAlerts) -- see
-- that table's own comment.
CREATE TABLE IF NOT EXISTS "acwr_risk_alerts" (
  "id" serial PRIMARY KEY,
  "athlete_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "date" date NOT NULL,
  "ratio" real NOT NULL,
  "created_at" timestamp NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS "acwr_risk_alerts_athlete_date_idx" ON "acwr_risk_alerts" ("athlete_id", "date");

-- Per-athlete goniometer normal-angle override (shared/schema.ts
-- goniometerBaselines) -- see that table's own comment.
CREATE TABLE IF NOT EXISTS "goniometer_baselines" (
  "id" serial PRIMARY KEY,
  "athlete_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "joint" text NOT NULL,
  "movement" text NOT NULL,
  "normal_degrees" real NOT NULL,
  "set_by_coach_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "updated_at" timestamp NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS "goniometer_baselines_athlete_joint_movement_idx" ON "goniometer_baselines" ("athlete_id", "joint", "movement");

-- Performance pass -- Postgres never auto-indexes foreign key columns, and
-- these hot-path lookups (workout history, comment threads, notification
-- inbox/unread-count polling, roster/calendar joins) had none.
CREATE INDEX IF NOT EXISTS "program_weeks_program_idx" ON "program_weeks" ("program_id");
CREATE INDEX IF NOT EXISTS "program_days_week_idx" ON "program_days" ("week_id");
CREATE INDEX IF NOT EXISTS "program_exercises_day_idx" ON "program_exercises" ("day_id");
CREATE INDEX IF NOT EXISTS "assignments_athlete_idx" ON "assignments" ("athlete_id");
CREATE INDEX IF NOT EXISTS "assignments_coach_idx" ON "assignments" ("coach_id");
CREATE INDEX IF NOT EXISTS "assignment_correctives_assignment_day_idx" ON "assignment_correctives" ("assignment_id", "program_day_id");
CREATE INDEX IF NOT EXISTS "workout_logs_athlete_date_idx" ON "workout_logs" ("athlete_id", "date");
CREATE INDEX IF NOT EXISTS "workout_comments_assignment_day_idx" ON "workout_comments" ("assignment_id", "program_day_id");
CREATE INDEX IF NOT EXISTS "notifications_user_read_idx" ON "notifications" ("user_id", "read");
CREATE INDEX IF NOT EXISTS "notifications_user_created_idx" ON "notifications" ("user_id", "created_at");
CREATE INDEX IF NOT EXISTS "push_subscriptions_user_idx" ON "push_subscriptions" ("user_id");

CREATE TABLE IF NOT EXISTS "readiness_briefings" (
  "id" serial PRIMARY KEY,
  "athlete_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "date" date NOT NULL,
  "briefing" text NOT NULL,
  "created_at" timestamp NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS "readiness_briefings_athlete_date_idx" ON "readiness_briefings" ("athlete_id", "date");

CREATE TABLE IF NOT EXISTS "athlete_digests" (
  "id" serial PRIMARY KEY,
  "athlete_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "week_start" date NOT NULL,
  "digest" text NOT NULL,
  "created_at" timestamp NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS "athlete_digests_athlete_week_idx" ON "athlete_digests" ("athlete_id", "week_start");

CREATE TABLE IF NOT EXISTS "coach_digests" (
  "id" serial PRIMARY KEY,
  "coach_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "week_start" date NOT NULL,
  "digest" text NOT NULL,
  "created_at" timestamp NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS "coach_digests_coach_week_idx" ON "coach_digests" ("coach_id", "week_start");

CREATE TABLE IF NOT EXISTS "athlete_chat_messages" (
  "id" serial PRIMARY KEY,
  "athlete_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "role" chat_role NOT NULL,
  "content" text NOT NULL,
  "created_at" timestamp NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "athlete_chat_messages_athlete_idx" ON "athlete_chat_messages" ("athlete_id", "created_at");

CREATE TABLE IF NOT EXISTS "program_chat_messages" (
  "id" serial PRIMARY KEY,
  "program_id" integer NOT NULL REFERENCES "programs"("id") ON DELETE CASCADE,
  "author_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "role" program_chat_role NOT NULL,
  "content" text NOT NULL,
  "created_at" timestamp NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "program_chat_messages_program_idx" ON "program_chat_messages" ("program_id", "created_at");

CREATE TABLE IF NOT EXISTS "ai_knowledge_messages" (
  "id" serial PRIMARY KEY,
  "author_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "role" ai_knowledge_chat_role NOT NULL,
  "content" text NOT NULL,
  "created_at" timestamp NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "ai_knowledge_messages_created_idx" ON "ai_knowledge_messages" ("created_at");

-- Singleton row (always id 1) holding the AI's current living programming
-- guidelines, taught by the admin via ai_knowledge_messages above.
CREATE TABLE IF NOT EXISTS "ai_knowledge" (
  "id" integer PRIMARY KEY,
  "guidelines" text NOT NULL DEFAULT '',
  "updated_at" timestamp NOT NULL DEFAULT now()
);
INSERT INTO "ai_knowledge" ("id", "guidelines") VALUES (1, '') ON CONFLICT ("id") DO NOTHING;

CREATE TABLE IF NOT EXISTS "nutrition_knowledge_messages" (
  "id" serial PRIMARY KEY,
  "author_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "role" ai_knowledge_chat_role NOT NULL,
  "content" text NOT NULL,
  "created_at" timestamp NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "nutrition_knowledge_messages_created_idx" ON "nutrition_knowledge_messages" ("created_at");

-- Singleton row (always id 1) holding the nutrition AI's current living
-- guidelines, taught by the admin via nutrition_knowledge_messages above.
CREATE TABLE IF NOT EXISTS "nutrition_knowledge" (
  "id" integer PRIMARY KEY,
  "guidelines" text NOT NULL DEFAULT '',
  "updated_at" timestamp NOT NULL DEFAULT now()
);
INSERT INTO "nutrition_knowledge" ("id", "guidelines") VALUES (1, '') ON CONFLICT ("id") DO NOTHING;

DO $$ BEGIN
  CREATE TYPE "gender" AS ENUM ('male', 'female', 'non_binary', 'prefer_not_to_say');
EXCEPTION WHEN duplicate_object THEN null; END $$;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "gender" gender;

DO $$ BEGIN
  CREATE TYPE "training_style_preference" AS ENUM ('traditional', 'combination_circuit');
EXCEPTION WHEN duplicate_object THEN null; END $$;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "training_style_preference" training_style_preference;

CREATE TABLE IF NOT EXISTS "classes" (
  "id" serial PRIMARY KEY,
  "coach_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "name" text NOT NULL,
  "description" text,
  "is_forge_official" boolean NOT NULL DEFAULT false,
  "created_at" timestamp NOT NULL DEFAULT now()
);
ALTER TABLE "classes" ADD COLUMN IF NOT EXISTS "category" text;
ALTER TABLE "classes" ADD COLUMN IF NOT EXISTS "prerequisite_class_id" integer REFERENCES "classes"("id") ON DELETE SET NULL;
ALTER TABLE "classes" ADD COLUMN IF NOT EXISTS "is_draft" boolean NOT NULL DEFAULT false;
ALTER TABLE "classes" ADD COLUMN IF NOT EXISTS "cover_image_url" text;
ALTER TABLE "classes" ADD COLUMN IF NOT EXISTS "reading_level" text;

DO $$ BEGIN
  CREATE TYPE "class_unlock_rule" AS ENUM ('immediate', 'time_elapsed', 'sessions_logged', 'reps_logged', 'manual');
EXCEPTION WHEN duplicate_object THEN null; END $$;

CREATE TABLE IF NOT EXISTS "class_lessons" (
  "id" serial PRIMARY KEY,
  "class_id" integer NOT NULL REFERENCES "classes"("id") ON DELETE CASCADE,
  "lesson_number" integer NOT NULL,
  "title" text NOT NULL,
  "description" text,
  "skill_program_id" integer NOT NULL REFERENCES "skill_programs"("id") ON DELETE CASCADE,
  "unlock_rule" class_unlock_rule NOT NULL DEFAULT 'immediate',
  "unlock_threshold" integer,
  "price_cents" integer,
  "created_at" timestamp NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "class_lessons_class_idx" ON "class_lessons" ("class_id");
ALTER TABLE "class_lessons" ADD COLUMN IF NOT EXISTS "content" json NOT NULL DEFAULT '[]';
-- Flashcards (2026-10-04), off by default.
ALTER TABLE "class_lessons" ADD COLUMN IF NOT EXISTS "flashcards_enabled" boolean NOT NULL DEFAULT false;
ALTER TABLE "class_lessons" ADD COLUMN IF NOT EXISTS "flashcards" json NOT NULL DEFAULT '[]';

CREATE TABLE IF NOT EXISTS "class_lesson_quiz_questions" (
  "id" serial PRIMARY KEY,
  "class_lesson_id" integer NOT NULL REFERENCES "class_lessons"("id") ON DELETE CASCADE,
  "order_index" integer NOT NULL DEFAULT 0,
  "question_text" text NOT NULL,
  "created_at" timestamp NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "class_lesson_quiz_questions_lesson_idx" ON "class_lesson_quiz_questions" ("class_lesson_id");
-- Four question shapes (2026-10-04); existing rows stay multiple choice.
ALTER TABLE "class_lesson_quiz_questions" ADD COLUMN IF NOT EXISTS "question_type" text NOT NULL DEFAULT 'multiple_choice';
ALTER TABLE "class_lesson_quiz_questions" ADD COLUMN IF NOT EXISTS "payload" json;

CREATE TABLE IF NOT EXISTS "class_lesson_quiz_answers" (
  "id" serial PRIMARY KEY,
  "question_id" integer NOT NULL REFERENCES "class_lesson_quiz_questions"("id") ON DELETE CASCADE,
  "order_index" integer NOT NULL DEFAULT 0,
  "answer_text" text NOT NULL,
  "is_correct" boolean NOT NULL DEFAULT false,
  "explanation" text NOT NULL
);
CREATE INDEX IF NOT EXISTS "class_lesson_quiz_answers_question_idx" ON "class_lesson_quiz_answers" ("question_id");

CREATE TABLE IF NOT EXISTS "class_coach_settings" (
  "id" serial PRIMARY KEY,
  "class_id" integer NOT NULL REFERENCES "classes"("id") ON DELETE CASCADE,
  "coach_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "min_sessions_required" integer,
  "min_days_elapsed" integer,
  "created_at" timestamp NOT NULL DEFAULT now(),
  "updated_at" timestamp NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS "class_coach_settings_class_coach_idx" ON "class_coach_settings" ("class_id", "coach_id");

CREATE TABLE IF NOT EXISTS "class_enrollments" (
  "id" serial PRIMARY KEY,
  "class_id" integer NOT NULL REFERENCES "classes"("id") ON DELETE CASCADE,
  "athlete_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "coach_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "start_date" date NOT NULL,
  "created_at" timestamp NOT NULL DEFAULT now()
);
ALTER TABLE "class_enrollments" ADD COLUMN IF NOT EXISTS "completed_at" timestamp;
CREATE INDEX IF NOT EXISTS "class_enrollments_athlete_idx" ON "class_enrollments" ("athlete_id");
CREATE INDEX IF NOT EXISTS "class_enrollments_class_idx" ON "class_enrollments" ("class_id");

CREATE TABLE IF NOT EXISTS "class_lesson_progress" (
  "id" serial PRIMARY KEY,
  "enrollment_id" integer NOT NULL REFERENCES "class_enrollments"("id") ON DELETE CASCADE,
  "class_lesson_id" integer NOT NULL REFERENCES "class_lessons"("id") ON DELETE CASCADE,
  "skill_assignment_id" integer REFERENCES "skill_assignments"("id") ON DELETE SET NULL,
  "unlocked_at" timestamp,
  "purchased_at" timestamp,
  "manually_unlocked" boolean NOT NULL DEFAULT false,
  "created_at" timestamp NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "class_lesson_progress_enrollment_idx" ON "class_lesson_progress" ("enrollment_id");
ALTER TABLE "class_lesson_progress" ADD COLUMN IF NOT EXISTS "content_completed_at" timestamp;
ALTER TABLE "class_lesson_progress" ADD COLUMN IF NOT EXISTS "quiz_passed_at" timestamp;
ALTER TABLE "class_lesson_progress" ADD COLUMN IF NOT EXISTS "quiz_perfect_at" timestamp;
CREATE TABLE IF NOT EXISTS "class_lesson_notes" (
  "id" serial PRIMARY KEY,
  "enrollment_id" integer NOT NULL REFERENCES "class_enrollments"("id") ON DELETE CASCADE,
  "class_lesson_id" integer NOT NULL REFERENCES "class_lessons"("id") ON DELETE CASCADE,
  "page_index" integer NOT NULL,
  "body" text NOT NULL,
  "updated_at" timestamp NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS "class_lesson_notes_page_idx" ON "class_lesson_notes" ("enrollment_id", "class_lesson_id", "page_index");
CREATE TABLE IF NOT EXISTS "class_lesson_quiz_attempts" (
  "id" serial PRIMARY KEY,
  "enrollment_id" integer NOT NULL REFERENCES "class_enrollments"("id") ON DELETE CASCADE,
  "class_lesson_id" integer NOT NULL REFERENCES "class_lessons"("id") ON DELETE CASCADE,
  "correct_count" integer NOT NULL,
  "total_questions" integer NOT NULL,
  "passed" boolean NOT NULL,
  "answers" json NOT NULL,
  "created_at" timestamp NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "class_lesson_quiz_attempts_enrollment_idx" ON "class_lesson_quiz_attempts" ("enrollment_id");
CREATE INDEX IF NOT EXISTS "class_lesson_quiz_attempts_lesson_idx" ON "class_lesson_quiz_attempts" ("class_lesson_id");
ALTER TABLE "class_lesson_progress" ADD COLUMN IF NOT EXISTS "quiz_fail_count" integer NOT NULL DEFAULT 0;
ALTER TABLE "class_lesson_progress" ADD COLUMN IF NOT EXISTS "coach_notified_stuck_at" timestamp;

CREATE TABLE IF NOT EXISTS "academy_tracks" (
  "id" serial PRIMARY KEY,
  "title" text NOT NULL,
  "description" text NOT NULL,
  "key_principles_for_ai" text NOT NULL,
  "order_index" integer NOT NULL DEFAULT 0,
  "created_at" timestamp NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS "academy_lessons" (
  "id" serial PRIMARY KEY,
  "track_id" integer NOT NULL REFERENCES "academy_tracks"("id") ON DELETE CASCADE,
  "lesson_number" integer NOT NULL,
  "title" text NOT NULL,
  "content" text NOT NULL,
  "est_minutes" integer,
  "created_at" timestamp NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "academy_lessons_track_idx" ON "academy_lessons" ("track_id");
-- Further reading (2026-10-03): the library sources a lesson draws on, as page pointers.
ALTER TABLE "academy_lessons" ADD COLUMN IF NOT EXISTS "sources" jsonb NOT NULL DEFAULT '[]'::jsonb;
-- Flashcards on a Coaches Corner lesson (2026-10-04).
ALTER TABLE "academy_lessons" ADD COLUMN IF NOT EXISTS "flashcards" json NOT NULL DEFAULT '[]'::json;

CREATE TABLE IF NOT EXISTS "academy_lesson_completions" (
  "id" serial PRIMARY KEY,
  "coach_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "lesson_id" integer NOT NULL REFERENCES "academy_lessons"("id") ON DELETE CASCADE,
  "completed_at" timestamp NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS "academy_lesson_completions_coach_lesson_idx" ON "academy_lesson_completions" ("coach_id", "lesson_id");
-- Scored quiz attempts (2026-10-03); the certificate is printed from the best one.
CREATE TABLE IF NOT EXISTS "academy_quiz_attempts" (
  "id" serial PRIMARY KEY,
  "coach_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "track_id" integer NOT NULL REFERENCES "academy_tracks"("id") ON DELETE CASCADE,
  "correct" integer NOT NULL,
  "total" integer NOT NULL,
  "passed" boolean NOT NULL,
  "completed_at" timestamp NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "academy_quiz_attempts_coach_track_idx" ON "academy_quiz_attempts" ("coach_id", "track_id");
-- Coaches Corner learning paths (2026-10-03).
CREATE TABLE IF NOT EXISTS "academy_paths" (
  "id" serial PRIMARY KEY,
  "title" text NOT NULL,
  "description" text NOT NULL,
  "audience" text NOT NULL DEFAULT '',
  "order_index" integer NOT NULL DEFAULT 0,
  "created_at" timestamp NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS "academy_path_tracks" (
  "id" serial PRIMARY KEY,
  "path_id" integer NOT NULL REFERENCES "academy_paths"("id") ON DELETE CASCADE,
  "track_id" integer NOT NULL REFERENCES "academy_tracks"("id") ON DELETE CASCADE,
  "order_index" integer NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS "academy_path_tracks_path_idx" ON "academy_path_tracks" ("path_id");
CREATE UNIQUE INDEX IF NOT EXISTS "academy_path_tracks_path_track_idx" ON "academy_path_tracks" ("path_id", "track_id");
-- The Coaches Corner peer discussion board (2026-10-03) was removed 2026-10-11 on Scott's word
-- ("i don't want a discussion board"). Reports first, then replies, then threads: each references
-- the one after it. IF EXISTS so a fresh database and an upgraded one both pass through.
DROP TABLE IF EXISTS "coach_discussion_reports";
DROP TABLE IF EXISTS "coach_discussion_replies";
DROP TABLE IF EXISTS "coach_discussion_threads";

-- A coach's private note on a lesson (2026-10-04).
CREATE TABLE IF NOT EXISTS "academy_lesson_notes" (
  "id" serial PRIMARY KEY,
  "coach_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "lesson_id" integer NOT NULL REFERENCES "academy_lessons"("id") ON DELETE CASCADE,
  "body" text NOT NULL,
  "updated_at" timestamp NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS "academy_lesson_notes_coach_lesson_idx" ON "academy_lesson_notes" ("coach_id", "lesson_id");

-- Flagged lessons, with the reason (2026-10-04).
CREATE TABLE IF NOT EXISTS "academy_lesson_flags" (
  "id" serial PRIMARY KEY,
  "coach_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "lesson_id" integer NOT NULL REFERENCES "academy_lessons"("id") ON DELETE CASCADE,
  "reason" text NOT NULL,
  "created_at" timestamp NOT NULL DEFAULT now(),
  "resolved_at" timestamp,
  "admin_note" text
);
CREATE INDEX IF NOT EXISTS "academy_lesson_flags_open_idx" ON "academy_lesson_flags" ("resolved_at");

CREATE TABLE IF NOT EXISTS "academy_quiz_questions" (
  "id" serial PRIMARY KEY,
  "track_id" integer NOT NULL REFERENCES "academy_tracks"("id") ON DELETE CASCADE,
  "order_index" integer NOT NULL DEFAULT 0,
  "question_text" text NOT NULL,
  "created_at" timestamp NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "academy_quiz_questions_track_idx" ON "academy_quiz_questions" ("track_id");
-- Four question shapes on the track quiz (2026-10-04), same as the class quizzes.
ALTER TABLE "academy_quiz_questions" ADD COLUMN IF NOT EXISTS "question_type" text NOT NULL DEFAULT 'multiple_choice';
ALTER TABLE "academy_quiz_questions" ADD COLUMN IF NOT EXISTS "payload" json;

CREATE TABLE IF NOT EXISTS "academy_quiz_answers" (
  "id" serial PRIMARY KEY,
  "question_id" integer NOT NULL REFERENCES "academy_quiz_questions"("id") ON DELETE CASCADE,
  "order_index" integer NOT NULL DEFAULT 0,
  "answer_text" text NOT NULL,
  "is_correct" boolean NOT NULL DEFAULT false,
  "explanation" text NOT NULL
);
CREATE INDEX IF NOT EXISTS "academy_quiz_answers_question_idx" ON "academy_quiz_answers" ("question_id");
-- Per-question quiz results and coach-submitted questions (2026-10-03).
CREATE TABLE IF NOT EXISTS "academy_quiz_attempt_answers" (
  "id" serial PRIMARY KEY,
  "attempt_id" integer NOT NULL REFERENCES "academy_quiz_attempts"("id") ON DELETE CASCADE,
  "question_id" integer NOT NULL REFERENCES "academy_quiz_questions"("id") ON DELETE CASCADE,
  "correct" boolean NOT NULL
);
CREATE INDEX IF NOT EXISTS "academy_quiz_attempt_answers_question_idx" ON "academy_quiz_attempt_answers" ("question_id");
CREATE TABLE IF NOT EXISTS "coaches_corner_questions" (
  "id" serial PRIMARY KEY,
  "coach_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "question" text NOT NULL,
  "answer_given" text,
  "created_at" timestamp NOT NULL DEFAULT now(),
  "resolved_at" timestamp,
  "admin_note" text
);
CREATE INDEX IF NOT EXISTS "coaches_corner_questions_open_idx" ON "coaches_corner_questions" ("resolved_at");

DO $$ BEGIN
  CREATE TYPE "nutrition_goal" AS ENUM ('build_muscle', 'lose_fat', 'improve_performance', 'general_health');
EXCEPTION WHEN duplicate_object THEN null; END $$;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "nutrition_goal" nutrition_goal;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "nutrition_goal_note" text;

CREATE TABLE IF NOT EXISTS "injury_history" (
  "id" serial PRIMARY KEY,
  "athlete_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "body_part" text NOT NULL,
  "occurred_on" date NOT NULL,
  "description" text,
  "resolved" boolean NOT NULL DEFAULT false,
  "created_at" timestamp NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "injury_history_athlete_idx" ON "injury_history" ("athlete_id", "occurred_on");

ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "agreed_to_terms_at" timestamp;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "agreed_to_terms_text" text;
-- Re-acceptance notice: when the guardian of this minor was emailed that the terms changed.
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "terms_reaccept_notified_at" timestamp;

CREATE TABLE IF NOT EXISTS "legal_agreement" (
  "id" integer PRIMARY KEY,
  "content" text NOT NULL DEFAULT '',
  "updated_at" timestamp NOT NULL DEFAULT now()
);

ALTER TABLE "skill_programs" ADD COLUMN IF NOT EXISTS "ai_authored" boolean NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS "skill_day_logs" (
  "id" serial PRIMARY KEY,
  "skill_assignment_id" integer NOT NULL REFERENCES "skill_assignments"("id") ON DELETE CASCADE,
  "skill_program_day_id" integer NOT NULL REFERENCES "skill_program_days"("id") ON DELETE CASCADE,
  "athlete_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "date" date NOT NULL,
  "completed" boolean NOT NULL DEFAULT false,
  "completed_at" timestamp
);
CREATE UNIQUE INDEX IF NOT EXISTS "skill_day_log_day_instance_idx" ON "skill_day_logs" ("skill_assignment_id", "skill_program_day_id", "date");

CREATE TABLE IF NOT EXISTS "skill_day_comments" (
  "id" serial PRIMARY KEY,
  "skill_assignment_id" integer NOT NULL REFERENCES "skill_assignments"("id") ON DELETE CASCADE,
  "skill_program_day_id" integer NOT NULL REFERENCES "skill_program_days"("id") ON DELETE CASCADE,
  "author_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "body" text NOT NULL,
  "video_url" text,
  "image_url" text,
  "date" text,
  "created_at" timestamp NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "skill_day_comments_assignment_day_idx" ON "skill_day_comments" ("skill_assignment_id", "skill_program_day_id");

ALTER TABLE "skill_session_logs" ADD COLUMN IF NOT EXISTS "peak_wrist_speed_mps" real;
ALTER TABLE "skill_session_logs" ADD COLUMN IF NOT EXISTS "stride_length_m" real;
ALTER TABLE "skill_session_logs" ADD COLUMN IF NOT EXISTS "elbow_extension_deg" real;
ALTER TABLE "skill_session_logs" ADD COLUMN IF NOT EXISTS "release_height_m" real;
ALTER TABLE "skill_session_logs" ADD COLUMN IF NOT EXISTS "set_point_pause_seconds" real;
ALTER TABLE "skill_session_logs" ADD COLUMN IF NOT EXISTS "knee_bend_depth_deg" real;

CREATE TABLE IF NOT EXISTS "imported_testing_data" (
  "id" serial PRIMARY KEY,
  "athlete_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "imported_by_user_id" integer REFERENCES "users"("id") ON DELETE SET NULL,
  "date" date NOT NULL,
  "exercise_name" text NOT NULL,
  "set_number" integer,
  "load_lbs" real,
  "velocity_mps" real,
  "power_watts" real,
  "source" text NOT NULL DEFAULT 'photo import',
  "notes" text,
  "created_at" timestamp NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "imported_testing_data_athlete_idx" ON "imported_testing_data" ("athlete_id", "date");

-- The photo a printout import was read from, and each row's provenance (2026-12-05).
CREATE TABLE IF NOT EXISTS "testing_data_photos" (
  "id" serial PRIMARY KEY,
  "uploaded_by_user_id" integer REFERENCES "users"("id") ON DELETE SET NULL,
  "device_name" text,
  "photo_paths" json NOT NULL,
  "created_at" timestamp NOT NULL DEFAULT now()
);
ALTER TABLE "imported_testing_data" ADD COLUMN IF NOT EXISTS "photo_id" integer REFERENCES "testing_data_photos"("id") ON DELETE SET NULL;
ALTER TABLE "imported_testing_data" ADD COLUMN IF NOT EXISTS "photo_read" json;
ALTER TABLE "imported_testing_data" ADD COLUMN IF NOT EXISTS "edited_at" timestamp;
ALTER TABLE "imported_testing_data" ADD COLUMN IF NOT EXISTS "edited_by_user_id" integer REFERENCES "users"("id") ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS "imported_testing_data_photo_idx" ON "imported_testing_data" ("photo_id");

-- Lift history an athlete brought from another app, kept apart from Forge's logged sets (2026-12-07).
CREATE TABLE IF NOT EXISTS "imported_lift_records" (
  "id" serial PRIMARY KEY,
  "athlete_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "import_id" text NOT NULL,
  "source_app" text NOT NULL,
  "source_kind" text NOT NULL,
  "exercise_id" integer REFERENCES "exercises"("id") ON DELETE SET NULL,
  "exercise_name_as_written" text NOT NULL,
  "date" date NOT NULL,
  "weight" real NOT NULL,
  "weight_unit" text NOT NULL,
  "weight_lbs" real NOT NULL,
  "reps" integer NOT NULL,
  "sets" integer NOT NULL DEFAULT 1,
  "marked_pr" boolean NOT NULL DEFAULT false,
  "created_at" timestamp NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "imported_lift_records_athlete_idx" ON "imported_lift_records" ("athlete_id", "date");
CREATE UNIQUE INDEX IF NOT EXISTS "imported_lift_records_same_set" ON "imported_lift_records" ("athlete_id", "date", "exercise_name_as_written", "weight_lbs", "reps", "sets");
-- A coach brings in old history for the roster (2026-12-31): who uploaded it, the old program's
-- name, the workout each set belonged to and its place in that workout.
ALTER TABLE "imported_lift_records" ADD COLUMN IF NOT EXISTS "imported_by_user_id" integer REFERENCES "users"("id") ON DELETE SET NULL;
ALTER TABLE "imported_lift_records" ADD COLUMN IF NOT EXISTS "program_name" text;
ALTER TABLE "imported_lift_records" ADD COLUMN IF NOT EXISTS "workout_label" text;
ALTER TABLE "imported_lift_records" ADD COLUMN IF NOT EXISTS "position" integer;
-- The sheets a coach's history import was read from, kept so a number can be checked later.
CREATE TABLE IF NOT EXISTS "lift_history_import_files" (
  "id" serial PRIMARY KEY,
  "import_id" text NOT NULL,
  "uploaded_by_user_id" integer REFERENCES "users"("id") ON DELETE SET NULL,
  "path" text NOT NULL,
  "original_name" text,
  "created_at" timestamp NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "lift_history_import_files_import_idx" ON "lift_history_import_files" ("import_id");

CREATE TABLE IF NOT EXISTS "provisional_athletes" (
  "id" serial PRIMARY KEY,
  "coach_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "claim_code" text NOT NULL,
  "name" text NOT NULL,
  "height_in" integer,
  "body_weight_lbs" real,
  "age" integer,
  "gender" gender,
  "sport" text,
  "position" text,
  "created_at" timestamp NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS "provisional_athletes_claim_code_idx" ON "provisional_athletes" ("claim_code");
CREATE INDEX IF NOT EXISTS "provisional_athletes_coach_idx" ON "provisional_athletes" ("coach_id");

-- White-label branding + dashboard/nav personalization (org-wide on
-- users, per-team override, per-staff-member display title).
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "brand_team_name" text;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "brand_logo_url" text;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "brand_primary_color" text;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "brand_secondary_color" text;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "hidden_nav_sections" json;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "hidden_widgets" json;
ALTER TABLE "teams" ADD COLUMN IF NOT EXISTS "brand_logo_url" text;
ALTER TABLE "teams" ADD COLUMN IF NOT EXISTS "brand_primary_color" text;
ALTER TABLE "teams" ADD COLUMN IF NOT EXISTS "brand_secondary_color" text;
ALTER TABLE "coach_staff" ADD COLUMN IF NOT EXISTS "staff_title" text;

-- Account self-service (name/email/password already had columns/routes;
-- these are the new personalization surface): athlete bio, org
-- motto/mission/contact/welcome text, per-coach personal accent, and
-- primary-coach-only nav label overrides.
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "bio" text;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "brand_motto" text;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "brand_mission" text;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "brand_contact_email" text;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "brand_welcome_message" text;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "brand_background_hue" integer;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "brand_background_strength" integer;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "brand_heading_font" text;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "brand_slug" text;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "brand_sender_name" text;
CREATE UNIQUE INDEX IF NOT EXISTS "users_brand_slug_idx" ON "users" ("brand_slug") WHERE "brand_slug" IS NOT NULL;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "personal_accent_color" text;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "personal_secondary_color" text;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "personal_background_hue" integer;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "nav_label_overrides" json;

-- Pricing/billing structure (see shared/billing-tiers.ts, server/billing.ts).
-- is_beta_account defaults true so every existing row stays exempt from
-- enforcement the moment this column exists -- nothing here changes
-- behavior on its own.
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "billing_tier" text;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "billing_add_ons" json;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "is_beta_account" boolean NOT NULL DEFAULT true;

-- THE BETA ENDED 2026-10-11 (Scott: "Set all billing as live, everything true, the beta is
-- over"). Two statements, each half of it. The default becomes false so every account made from
-- here on is billed (here); and every account that already existed is flipped ONCE -- through the
-- applied_backfills marker, so an admin who later ticks "Beta account" on one row to comp it is
-- not undone on the next deploy. THAT HALF LIVES BELOW THE MARKER TABLE'S OWN CREATE (search
-- beta_ended_2026_10_11): on a fresh database this file runs top to bottom, and the first version
-- put the one-shot here, 1,700 lines before the table it reads -- production never noticed
-- because the table already existed, and the integration harness, which starts empty, failed. BILLING_ENFORCEMENT_ENABLED and BILLING_LIVE were set on
-- Render in the same hour; this is the per-row half that those switches read.
ALTER TABLE "users" ALTER COLUMN "is_beta_account" SET DEFAULT false;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "trial_expires_at" timestamp;
-- An admin tick that keeps a test account out of the comparisons (2026-12-06).
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "exclude_from_comparisons" boolean NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS "redeem_codes" (
  "id" serial PRIMARY KEY,
  "code" text NOT NULL,
  "trial_days" integer NOT NULL,
  "max_redemptions" integer,
  "expires_at" timestamp,
  "created_at" timestamp NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS "redeem_codes_code_idx" ON "redeem_codes" ("code");
-- 2026-11-14: the exempt list (shared/schema.ts, exemptEmails). An address an admin typed; its
-- account pays for nothing.
CREATE TABLE IF NOT EXISTS "exempt_emails" (
  "id" serial PRIMARY KEY,
  "email" text NOT NULL,
  "added_by_admin_id" integer,
  "created_at" timestamp NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS "exempt_emails_email_idx" ON "exempt_emails" ("email");
-- 2026-10-16: who a code is for and what it gives (shared/promo-codes.ts). Existing rows read
-- as the only kind that existed: free time for a new account.
ALTER TABLE "redeem_codes" ADD COLUMN IF NOT EXISTS "audience" text NOT NULL DEFAULT 'new_accounts';
ALTER TABLE "redeem_codes" ADD COLUMN IF NOT EXISTS "kind" text NOT NULL DEFAULT 'free_time';
ALTER TABLE "redeem_codes" ADD COLUMN IF NOT EXISTS "percent_off" integer;
ALTER TABLE "redeem_codes" ADD COLUMN IF NOT EXISTS "discount_months" integer;
ALTER TABLE "redeem_codes" ADD COLUMN IF NOT EXISTS "stripe_coupon_id" text;
ALTER TABLE "redeem_codes" ADD COLUMN IF NOT EXISTS "stripe_promotion_code_id" text;
-- 2026-11-13: a code can be locked to one plan (a Free Agent tier id or 'coach'); null is any.
ALTER TABLE "redeem_codes" ADD COLUMN IF NOT EXISTS "applies_to" text;

CREATE TABLE IF NOT EXISTS "redeem_code_redemptions" (
  "id" serial PRIMARY KEY,
  "code_id" integer NOT NULL REFERENCES "redeem_codes"("id") ON DELETE CASCADE,
  "coach_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "redeemed_at" timestamp NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS "redeem_code_redemptions_pair_idx" ON "redeem_code_redemptions" ("code_id", "coach_id");

-- Free Agent (individual athlete) AI-coach pricing -- a separate track
-- from the coach/org billing above (see shared/free-agent-tiers.ts).
-- Reuses users.is_beta_account / trial_expires_at as the same two safety
-- switches already in place; nothing here changes behavior on its own.
CREATE TABLE IF NOT EXISTS "family_groups" (
  "id" serial PRIMARY KEY,
  "created_at" timestamp NOT NULL DEFAULT now()
);

ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "free_agent_tier" text;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "free_agent_add_ons" json;
-- What each bought add-on is owed: purchase time, the end date a cancellation sets, a refund
-- stamp, and the provider subscription id a cancellation needs to reach (2026-10-11). Until
-- this column existed nothing could remove an add-on at all -- see shared/add-on-terms.ts.
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "add_on_terms" json;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "family_group_id" integer REFERENCES "family_groups"("id") ON DELETE SET NULL;

-- Form-check video retention (see shared/video-retention.ts). Reuses the
-- same is_beta_account/trial_expires_at switches -- nothing here deletes
-- any video until enforcement is actually on for a given account.
ALTER TABLE "workout_set_entries" ADD COLUMN IF NOT EXISTS "video_favorited" boolean NOT NULL DEFAULT false;
ALTER TABLE "workout_set_entries" ADD COLUMN IF NOT EXISTS "video_uploaded_at" timestamp;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "has_video_storage_add_on" boolean NOT NULL DEFAULT false;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "signup_sport" text;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "unlocked_skill_sports" json;
-- Backfill so a video saved before this column existed doesn't sort as
-- "newest" (NULL sorts last under ASC) and get treated as the last thing
-- retention eviction would ever touch -- one-time, idempotent (only fills
-- rows that are still null; harmless to re-run, there's nothing left to
-- backfill on a second pass).
UPDATE "workout_set_entries" SET "video_uploaded_at" = now()
  WHERE "form_check_video_url" IS NOT NULL AND "video_uploaded_at" IS NULL;

-- Movement profiles (camera-tracker kinematic knowledge) -- same
-- admin-teaching pattern as ai_knowledge/nutrition_knowledge above, but
-- structured tracking thresholds per movement instead of one freeform
-- guidelines document. See shared/schema.ts for the full field rationale.
CREATE TABLE IF NOT EXISTS "movement_knowledge_messages" (
  "id" serial PRIMARY KEY,
  "movement_type" text NOT NULL,
  "author_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "role" ai_knowledge_chat_role NOT NULL,
  "content" text NOT NULL,
  "created_at" timestamp NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "movement_knowledge_messages_type_created_idx" ON "movement_knowledge_messages" ("movement_type", "created_at");

ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "enabled_features" json;

ALTER TABLE "injury_history" ADD COLUMN IF NOT EXISTS "resolved_on" date;

DO $$ BEGIN
  CREATE TYPE "ai_knowledge_maturity" AS ENUM ('established', 'experimental');
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  CREATE TYPE "ai_knowledge_source_type" AS ENUM ('chat', 'url', 'image', 'pasted_text');
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  CREATE TYPE "ai_knowledge_change_type" AS ENUM ('created', 'updated', 'corrected', 'deactivated');
EXCEPTION WHEN duplicate_object THEN null; END $$;

-- Forge AI's central knowledge base -- one row per taught fact/rule,
-- superseding the single-document ai_knowledge/nutrition_knowledge tables
-- above (kept in place, not dropped, until the teaching chat itself is
-- migrated to write here).
CREATE TABLE IF NOT EXISTS "ai_knowledge_entries" (
  "id" serial PRIMARY KEY,
  "content" text NOT NULL,
  "category" text,
  "position" text,
  "gender" gender,
  "age_min" integer,
  "age_max" integer,
  "maturity" ai_knowledge_maturity NOT NULL DEFAULT 'established',
  "source_type" ai_knowledge_source_type NOT NULL DEFAULT 'chat',
  "source_excerpt" text,
  "taught_by" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "active" boolean NOT NULL DEFAULT true,
  "created_at" timestamp NOT NULL DEFAULT now(),
  "updated_at" timestamp NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "ai_knowledge_entries_active_idx" ON "ai_knowledge_entries" ("active");

CREATE TABLE IF NOT EXISTS "ai_knowledge_changelog" (
  "id" serial PRIMARY KEY,
  "entry_id" integer NOT NULL REFERENCES "ai_knowledge_entries"("id") ON DELETE CASCADE,
  "previous_content" text,
  "new_content" text NOT NULL,
  "reason" text NOT NULL,
  "change_type" ai_knowledge_change_type NOT NULL DEFAULT 'updated',
  "changed_by" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "created_at" timestamp NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "ai_knowledge_changelog_entry_idx" ON "ai_knowledge_changelog" ("entry_id", "created_at");

CREATE TABLE IF NOT EXISTS "aggregate_data_access_log" (
  "id" serial PRIMARY KEY,
  "admin_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "viewed_at" timestamp NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS "forge_ai_messages" (
  "id" serial PRIMARY KEY,
  "author_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "role" ai_knowledge_chat_role NOT NULL,
  "content" text NOT NULL,
  "created_at" timestamp NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "forge_ai_messages_created_idx" ON "forge_ai_messages" ("created_at");

DO $$ BEGIN
  CREATE TYPE "movement_profile_status" AS ENUM ('active', 'archived');
EXCEPTION WHEN duplicate_object THEN null; END $$;

CREATE TABLE IF NOT EXISTS "movement_profiles" (
  "id" serial PRIMARY KEY,
  "movement_type" text NOT NULL,
  "status" movement_profile_status NOT NULL DEFAULT 'active',
  "version" integer NOT NULL DEFAULT 1,
  "min_knee_angle_deg" real,
  "valgus_ratio_min" real,
  "max_torso_lean_deg" real,
  "bar_path_deviation_max_cm" real,
  "bar_tilt_max_deg" real,
  "jump_height_outlier_percent" real,
  "position_scale_correction" real,
  "camera_framing_notes" text,
  "source_summary" text,
  "created_by" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "created_at" timestamp NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "movement_profiles_type_status_idx" ON "movement_profiles" ("movement_type", "status");

CREATE TABLE IF NOT EXISTS "ai_knowledge_usage_log" (
  "id" serial PRIMARY KEY,
  "entry_id" integer NOT NULL REFERENCES "ai_knowledge_entries"("id") ON DELETE CASCADE,
  "context" text NOT NULL,
  "called_at" timestamp NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "ai_knowledge_usage_log_entry_idx" ON "ai_knowledge_usage_log" ("entry_id", "called_at");

CREATE TABLE IF NOT EXISTS "ai_knowledge_gap_log" (
  "id" serial PRIMARY KEY,
  "context" text NOT NULL,
  "position" text,
  "gender" gender,
  "age" integer,
  "called_at" timestamp NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "ai_knowledge_gap_log_context_idx" ON "ai_knowledge_gap_log" ("context", "called_at");

DO $$ BEGIN
  CREATE TYPE "reflection_finding_tier" AS ENUM ('safety', 'informational');
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  CREATE TYPE "reflection_confidence" AS ENUM ('low', 'moderate', 'high');
EXCEPTION WHEN duplicate_object THEN null; END $$;

CREATE TABLE IF NOT EXISTS "ai_reflection_findings" (
  "id" serial PRIMARY KEY,
  "tier" reflection_finding_tier NOT NULL,
  "category" text NOT NULL,
  "summary" text NOT NULL,
  "detail" text NOT NULL,
  "sample_size" integer NOT NULL,
  "confidence" reflection_confidence NOT NULL,
  "created_at" timestamp NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "ai_reflection_findings_category_idx" ON "ai_reflection_findings" ("category", "created_at");

DO $$ BEGIN
  CREATE TYPE "movement_screen_score_type" AS ENUM ('grade_0_3', 'distance_in', 'time_sec', 'asymmetry_pct');
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  CREATE TYPE "movement_screen_capture_method" AS ENUM ('manual', 'photo_import', 'camera_assisted');
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  CREATE TYPE "body_side" AS ENUM ('left', 'right');
EXCEPTION WHEN duplicate_object THEN null; END $$;

CREATE TABLE IF NOT EXISTS "movement_screen_batteries" (
  "id" serial PRIMARY KEY,
  "coach_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "is_forge_official" boolean NOT NULL DEFAULT false,
  "name" text NOT NULL,
  "description" text,
  "forked_from_id" integer,
  "created_at" timestamp NOT NULL DEFAULT now(),
  "updated_at" timestamp NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS "movement_screen_battery_tests" (
  "id" serial PRIMARY KEY,
  "battery_id" integer NOT NULL REFERENCES "movement_screen_batteries"("id") ON DELETE CASCADE,
  "test_key" text NOT NULL,
  "label" text NOT NULL,
  "category" text NOT NULL,
  "score_type" movement_screen_score_type NOT NULL,
  "unit_label" text,
  "side" laterality NOT NULL,
  "instructions" text,
  "sort_order" integer NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS "movement_screen_battery_tests_battery_idx" ON "movement_screen_battery_tests" ("battery_id", "sort_order");
-- category started as an enum before it was loosened to free text so a
-- coach could type their own grouping label instead of picking from a
-- fixed list -- these are no-ops once already migrated, safe to re-run.
ALTER TABLE "movement_screen_battery_tests" ALTER COLUMN "category" TYPE text USING "category"::text;
ALTER TABLE "movement_screen_battery_tests" ADD COLUMN IF NOT EXISTS "unit_label" text;

CREATE TABLE IF NOT EXISTS "movement_screens" (
  "id" serial PRIMARY KEY,
  "athlete_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "coach_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "battery_id" integer REFERENCES "movement_screen_batteries"("id") ON DELETE SET NULL,
  "date" date NOT NULL,
  "capture_method" movement_screen_capture_method NOT NULL DEFAULT 'manual',
  "notes" text,
  "created_at" timestamp NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "movement_screens_athlete_idx" ON "movement_screens" ("athlete_id", "date");

CREATE TABLE IF NOT EXISTS "movement_screen_results" (
  "id" serial PRIMARY KEY,
  "screen_id" integer NOT NULL REFERENCES "movement_screens"("id") ON DELETE CASCADE,
  "test_key" text NOT NULL,
  "label" text NOT NULL,
  "category" text NOT NULL,
  "score_type" movement_screen_score_type NOT NULL,
  "unit_label" text,
  "side" body_side,
  "score_value" real NOT NULL,
  "flagged" boolean NOT NULL DEFAULT false,
  "notes" text
);
CREATE INDEX IF NOT EXISTS "movement_screen_results_screen_idx" ON "movement_screen_results" ("screen_id");
ALTER TABLE "movement_screen_results" ALTER COLUMN "category" TYPE text USING "category"::text;
ALTER TABLE "movement_screen_results" ADD COLUMN IF NOT EXISTS "unit_label" text;
-- 2026-12-06: a pain box per result, a side-to-side rule per test, and leg
-- length per screen for Y-Balance by leg length.
ALTER TABLE "movement_screen_results" ADD COLUMN IF NOT EXISTS "pain" boolean NOT NULL DEFAULT false;
ALTER TABLE "movement_screen_battery_tests" ADD COLUMN IF NOT EXISTS "asymmetry_unit" text;
ALTER TABLE "movement_screen_battery_tests" ADD COLUMN IF NOT EXISTS "asymmetry_threshold" real;
ALTER TABLE "movement_screens" ADD COLUMN IF NOT EXISTS "leg_length_in" real;

`;

// See SQL_PART_1's own comment above for why this is a second, separate
// pool.query() call rather than one continuous string with the block
// above -- this half reads the 'admin' role value SQL_PART_1 just added.
const SQL_PART_2 = `
-- Seeds the Forge-official "Forge Standard Screen" battery once an admin
-- account exists to own it -- a no-op (and safe to re-run every deploy)
-- once it's already been inserted, or if no admin exists yet.
DO $$
DECLARE
  admin_id integer;
  battery_id integer;
BEGIN
  SELECT id INTO admin_id FROM "users" WHERE "role" = 'admin' ORDER BY id LIMIT 1;
  IF admin_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM "movement_screen_batteries" WHERE "is_forge_official" = true AND "name" = 'Forge Standard Screen'
  ) THEN
    INSERT INTO "movement_screen_batteries" ("coach_id", "is_forge_official", "name", "description")
    VALUES (admin_id, true, 'Forge Standard Screen', 'Forge''s default functional-movement screen -- postural, mobility, power, and balance tests. Fork it to customize for your team.')
    RETURNING id INTO battery_id;

    INSERT INTO "movement_screen_battery_tests" ("battery_id", "test_key", "label", "category", "score_type", "side", "instructions", "sort_order") VALUES
      (battery_id, 'overhead_squat', 'Overhead Squat', 'postural', 'grade_0_3', 'bilateral', 'Feet shoulder-width, arms overhead, descend as far as comfortable. Watch for heel rise, knee valgus, excessive forward lean, or arms falling forward. 3 = clean depth with no compensation, 2 = one compensation, 1 = multiple compensations, 0 = pain.', 0),
      (battery_id, 'inline_lunge', 'In-Line Lunge', 'postural', 'grade_0_3', 'unilateral', 'Heel-to-toe stance on a line, back knee lowers to touch the floor. Watch for loss of balance, torso lean, or the front knee drifting off the line.', 1),
      (battery_id, 'single_leg_squat', 'Single-Leg Squat', 'postural', 'grade_0_3', 'unilateral', 'Single-leg stance, squat to ~60 degrees of knee flexion. Watch for hip drop, knee valgus, or excessive trunk lean.', 2),
      (battery_id, 'ankle_dorsiflexion', 'Ankle Dorsiflexion (Weight-Bearing Lunge)', 'mobility', 'distance_in', 'unilateral', 'Knee-to-wall lunge test -- record the farthest distance (inches) from the wall the big toe can be while the knee still touches the wall, heel flat.', 3),
      (battery_id, 'shoulder_mobility_reach', 'Shoulder Mobility Reach', 'mobility', 'distance_in', 'unilateral', 'One hand reaches over the shoulder, the other up the back -- record the gap (inches) between fingertips. Smaller is better.', 4),
      (battery_id, 'trunk_stability_pushup', 'Trunk Stability Push-Up', 'power', 'grade_0_3', 'bilateral', 'From a push-up position, the whole body rises as one unit with no lag in the spine. Watch for hips sagging or hiking before the chest clears the floor.', 5),
      (battery_id, 'rotary_stability', 'Rotary Stability', 'power', 'grade_0_3', 'unilateral', 'Quadruped position, opposite hand/knee extend and touch together underneath. Watch for loss of balance or an inability to keep the spine neutral.', 6),
      (battery_id, 'y_balance_anterior', 'Y-Balance -- Anterior Reach', 'balance', 'distance_in', 'unilateral', 'Single-leg stance, reach the free foot as far forward as possible without losing balance or touching down. Record the reach distance in inches.', 7),
      (battery_id, 'y_balance_posteromedial', 'Y-Balance -- Posteromedial Reach', 'balance', 'distance_in', 'unilateral', 'Same setup as the anterior reach, reaching diagonally back and toward the midline.', 8),
      (battery_id, 'y_balance_posterolateral', 'Y-Balance -- Posterolateral Reach', 'balance', 'distance_in', 'unilateral', 'Same setup as the anterior reach, reaching diagonally back and away from the midline.', 9);
  END IF;
END $$;

-- Age-tier scaffolding (see shared/privacy-tiers.ts) -- real date of birth,
-- separate from the self-reported "age" snapshot above, plus provenance/
-- notice flags used by the signup and claim-code routes.
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "date_of_birth" date;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "provisioned_via_coach_consent" boolean NOT NULL DEFAULT false;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "requires_guardian_notice" boolean NOT NULL DEFAULT false;
ALTER TABLE "provisional_athletes" ADD COLUMN IF NOT EXISTS "date_of_birth" date;
ALTER TABLE "provisional_athletes" ADD COLUMN IF NOT EXISTS "coppa_attested_at" timestamp;

-- Admin Query Engine saved filter presets (shared/schema.ts adminSavedViews).
CREATE TABLE IF NOT EXISTS "admin_saved_views" (
  "id" serial PRIMARY KEY,
  "name" text NOT NULL,
  "filters" json NOT NULL,
  "created_by_admin_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "created_at" timestamp NOT NULL DEFAULT now()
);

-- Immutable consent audit log (shared/schema.ts consentRecords).
DO $$ BEGIN
  CREATE TYPE "consent_type" AS ENUM ('terms_of_service', 'biometric_waiver', 'coach_coppa_consent', 'parental_notice_ack');
EXCEPTION WHEN duplicate_object THEN null; END $$;
ALTER TYPE "consent_type" ADD VALUE IF NOT EXISTS 'institutional_agreement';
ALTER TYPE "consent_type" ADD VALUE IF NOT EXISTS 'assumption_of_risk';

CREATE TABLE IF NOT EXISTS "consent_records" (
  "id" serial PRIMARY KEY,
  "user_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "consent_type" consent_type NOT NULL,
  "document_text" text NOT NULL,
  "document_version" text NOT NULL,
  "given_by_user_id" integer REFERENCES "users"("id") ON DELETE SET NULL,
  "ip_address" text,
  "user_agent" text,
  "created_at" timestamp NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "consent_records_user_idx" ON "consent_records" ("user_id", "created_at");
ALTER TABLE "consent_records" ADD COLUMN IF NOT EXISTS "signed_initials" text;

-- Immutable per-record access audit log (shared/schema.ts recordAccessAuditLogs).
DO $$ BEGIN
  CREATE TYPE "record_access_action" AS ENUM ('viewed', 'streamed', 'downloaded', 'exported', 'deleted');
EXCEPTION WHEN duplicate_object THEN null; END $$;

CREATE TABLE IF NOT EXISTS "record_access_audit_logs" (
  "id" serial PRIMARY KEY,
  "user_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "target_athlete_id" integer REFERENCES "users"("id") ON DELETE SET NULL,
  "action_type" record_access_action NOT NULL,
  "resource_type" text NOT NULL,
  "resource_id" text,
  "detail" text,
  "justification" text,
  "ip_address" text,
  "user_agent" text,
  "created_at" timestamp NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "record_access_audit_logs_target_idx" ON "record_access_audit_logs" ("target_athlete_id", "created_at");
CREATE INDEX IF NOT EXISTS "record_access_audit_logs_user_idx" ON "record_access_audit_logs" ("user_id", "created_at");

-- Draft Terms of Service / Privacy Policy documents (shared/schema.ts
-- legalDocuments) -- structure only, content is seeded idempotently by
-- server/seed.ts (onConflictDoNothing), not here, since a multi-paragraph
-- document is much safer to insert via a parameterized Drizzle query than
-- hand-escaped into a raw SQL string literal.
DO $$ BEGIN
  CREATE TYPE "legal_document_type" AS ENUM ('terms_of_service', 'privacy_policy', 'biometric_waiver', 'parental_notice');
EXCEPTION WHEN duplicate_object THEN null; END $$;
ALTER TYPE "legal_document_type" ADD VALUE IF NOT EXISTS 'biometric_waiver';
ALTER TYPE "legal_document_type" ADD VALUE IF NOT EXISTS 'parental_notice';
ALTER TYPE "legal_document_type" ADD VALUE IF NOT EXISTS 'institutional_agreement';
ALTER TYPE "legal_document_type" ADD VALUE IF NOT EXISTS 'eula';
ALTER TYPE "legal_document_type" ADD VALUE IF NOT EXISTS 'assumption_of_risk';
ALTER TYPE "legal_document_type" ADD VALUE IF NOT EXISTS 'ai_terms_of_use';

CREATE TABLE IF NOT EXISTS "legal_documents" (
  "id" serial PRIMARY KEY,
  "doc_type" legal_document_type NOT NULL UNIQUE,
  "content" text NOT NULL DEFAULT '',
  "updated_at" timestamp NOT NULL DEFAULT now()
);

-- Remove the retired institutional-agreement outline from any installation
-- that already seeded it. Deleting the constant only stops NEW installs from
-- getting it; a database seeded before this still holds the text, and it would
-- go on appearing in the admin documents list as though it were the
-- institutional contract -- which it never was. Its own banner said it must
-- not be sent to a customer, and a document nobody may send is more dangerous
-- sitting in a list than absent.
--
-- The enum value stays: Postgres cannot drop one, and nothing needs it gone.
-- The signed contract a coach uploads is an external_waiver of the same name
-- and is untouched by this.
-- ::text, NOT a bare enum literal. The ALTER TYPE ... ADD VALUE above runs in
-- this same transaction, and Postgres rejects using a value added in the same
-- transaction that added it ("unsafe use of new value"): it fails the whole
-- reconcile, which fails the deploy. Comparing the column as text sidesteps the
-- check without needing the value to be committed first. Found by running this
-- against a throwaway database, not by reading it.
DELETE FROM "legal_documents" WHERE "doc_type"::text = 'institutional_agreement';

-- Coach-personal widget visibility (shared/schema.ts users.hiddenWidgets).
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "hidden_widgets" json;

-- Per-staff granular section permissions (shared/coach-sections.ts,
-- shared/schema.ts coachSectionEnum + coachStaff.hiddenSections). Same
-- missing-reconcile-line class of bug as apns_device_tokens above: added to
-- shared/schema.ts but never added here, so the column/type never existed
-- on the live database at all.
DO $$ BEGIN
  CREATE TYPE "coach_section" AS ENUM (
    'calendar', 'programs', 'exercises', 'skillPrograms', 'skillBank',
    'classes', 'roster', 'movementScreens', 'nutrition', 'analytics',
    'leaderboard', 'teamBoard'
  );
EXCEPTION WHEN duplicate_object THEN null; END $$;
ALTER TABLE "coach_staff" ADD COLUMN IF NOT EXISTS "hidden_sections" coach_section[] NOT NULL DEFAULT '{}';

-- Coach exercise/skill favoriting (shared/schema.ts favoriteExercises,
-- favoriteSkillExercises).
CREATE TABLE IF NOT EXISTS "favorite_exercises" (
  "id" serial PRIMARY KEY,
  "coach_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "exercise_id" integer NOT NULL REFERENCES "exercises"("id") ON DELETE CASCADE,
  "created_at" timestamp NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS "favorite_exercises_pair_idx" ON "favorite_exercises" ("coach_id", "exercise_id");

CREATE TABLE IF NOT EXISTS "favorite_skill_exercises" (
  "id" serial PRIMARY KEY,
  "coach_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "skill_exercise_id" integer NOT NULL REFERENCES "skill_exercises"("id") ON DELETE CASCADE,
  "created_at" timestamp NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS "favorite_skill_exercises_pair_idx" ON "favorite_skill_exercises" ("coach_id", "skill_exercise_id");

CREATE TABLE IF NOT EXISTS "exercise_usage_log" (
  "id" serial PRIMARY KEY,
  "coach_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "exercise_id" integer NOT NULL REFERENCES "exercises"("id") ON DELETE CASCADE,
  "last_used_at" timestamp NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS "exercise_usage_log_pair_idx" ON "exercise_usage_log" ("coach_id", "exercise_id");

CREATE TABLE IF NOT EXISTS "skill_exercise_usage_log" (
  "id" serial PRIMARY KEY,
  "coach_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "skill_exercise_id" integer NOT NULL REFERENCES "skill_exercises"("id") ON DELETE CASCADE,
  "last_used_at" timestamp NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS "skill_exercise_usage_log_pair_idx" ON "skill_exercise_usage_log" ("coach_id", "skill_exercise_id");

-- Optional wearable-sourced recovery metrics on the daily check-in
-- (shared/schema.ts wellnessCheckins.restingHeartRate/hrv).
ALTER TABLE "wellness_checkins" ADD COLUMN IF NOT EXISTS "resting_heart_rate" real;
ALTER TABLE "wellness_checkins" ADD COLUMN IF NOT EXISTS "hrv" real;

-- Same wearable-sourced, opt-in story, three more Health-derived metrics
-- (shared/schema.ts wellnessCheckins.vo2Max/respiratoryRate/bodyMass).
ALTER TABLE "wellness_checkins" ADD COLUMN IF NOT EXISTS "vo2_max" real;
ALTER TABLE "wellness_checkins" ADD COLUMN IF NOT EXISTS "respiratory_rate" real;
ALTER TABLE "wellness_checkins" ADD COLUMN IF NOT EXISTS "body_mass" real;

-- Heart rate recovery, derived client-side from raw heart-rate samples
-- rather than read directly from Health (shared/schema.ts
-- wellnessCheckins.heartRateRecovery).
ALTER TABLE "wellness_checkins" ADD COLUMN IF NOT EXISTS "heart_rate_recovery" real;

-- PR-badge/Free-Agent rolling-cap purge (shared/schema.ts
-- workoutSetEntries.isPr/pendingDeletionAt -- videoFavorited/video_favorited
-- already added above).
ALTER TABLE "workout_set_entries" ADD COLUMN IF NOT EXISTS "is_pr" boolean NOT NULL DEFAULT false;
ALTER TABLE "workout_set_entries" ADD COLUMN IF NOT EXISTS "pending_deletion_at" date;

-- Golf/baseball swing tracking (shared/schema.ts workoutSetEntries's
-- swingSeparationDeg/swingTempoRatio/swingBackswingMs/swingDownswingMs/
-- swingHeadSwayCm).
ALTER TABLE "workout_set_entries" ADD COLUMN IF NOT EXISTS "swing_separation_deg" real;
ALTER TABLE "workout_set_entries" ADD COLUMN IF NOT EXISTS "swing_tempo_ratio" real;
ALTER TABLE "workout_set_entries" ADD COLUMN IF NOT EXISTS "swing_backswing_ms" integer;
ALTER TABLE "workout_set_entries" ADD COLUMN IF NOT EXISTS "swing_downswing_ms" integer;
ALTER TABLE "workout_set_entries" ADD COLUMN IF NOT EXISTS "swing_head_sway_cm" real;
-- Cross-diagonal trust score for swingSeparationDeg (rotation-tracking.ts's summarizeRotation).
ALTER TABLE "workout_set_entries" ADD COLUMN IF NOT EXISTS "swing_trust_score" json;

-- Med ball object tracking (shared/schema.ts workoutSetEntries's
-- medBallPeakSpeedMps/medBallReleaseHeightCm).
ALTER TABLE "workout_set_entries" ADD COLUMN IF NOT EXISTS "med_ball_peak_speed_mps" real;
ALTER TABLE "workout_set_entries" ADD COLUMN IF NOT EXISTS "med_ball_release_height_cm" real;
-- Ball-vs-wrist blend trust score (pose-tracking.ts's blendSpeedEstimates).
ALTER TABLE "workout_set_entries" ADD COLUMN IF NOT EXISTS "med_ball_trust_score" json;
-- Per-detected-throw breakdown (pose-tracking.ts's detectThrowReps) -- {repNumber,
-- peakSpeedMps, trust}[], null/empty for sets logged before this existed.
ALTER TABLE "workout_set_entries" ADD COLUMN IF NOT EXISTS "med_ball_rep_breakdown" json;

-- Kettlebell swing tracking (shared/schema.ts workoutSetEntries's
-- kbSwingPeakSpeedMps/kbSwingPeakHeightCm).
ALTER TABLE "workout_set_entries" ADD COLUMN IF NOT EXISTS "kb_swing_peak_speed_mps" real;
ALTER TABLE "workout_set_entries" ADD COLUMN IF NOT EXISTS "kb_swing_peak_height_cm" real;
-- Bell-vs-wrist blend trust score (pose-tracking.ts's blendSpeedEstimates).
ALTER TABLE "workout_set_entries" ADD COLUMN IF NOT EXISTS "kb_swing_trust_score" json;

-- Horizontal load tracking -- sled push/pull, loaded carry (shared/schema.ts
-- workoutSetEntries's horizontalLoadElapsedSeconds/DistanceYards/AvgSpeedYardsPerSec).
ALTER TABLE "workout_set_entries" ADD COLUMN IF NOT EXISTS "horizontal_load_elapsed_seconds" real;
ALTER TABLE "workout_set_entries" ADD COLUMN IF NOT EXISTS "horizontal_load_distance_yards" real;
ALTER TABLE "workout_set_entries" ADD COLUMN IF NOT EXISTS "horizontal_load_avg_speed_yards_per_sec" real;

-- Billing framework -- see shared/schema.ts's own comment above the
-- subscriptions table for why this exists with nothing wired to real
-- money yet.
DO $$ BEGIN
  CREATE TYPE "subscription_status" AS ENUM ('trialing', 'active', 'past_due', 'canceled', 'hibernating');
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

CREATE TABLE IF NOT EXISTS "subscriptions" (
  "id" serial PRIMARY KEY,
  "user_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "account_type" text NOT NULL,
  "tier" text NOT NULL,
  "seat_cap" integer,
  "status" subscription_status NOT NULL DEFAULT 'trialing',
  "trial_ends_at" timestamp,
  "current_period_end" timestamp,
  "cancel_at_period_end" boolean NOT NULL DEFAULT false,
  "stripe_customer_id" text,
  "stripe_subscription_id" text,
  "apple_original_transaction_id" text,
  "google_play_purchase_token" text,
  "created_at" timestamp NOT NULL DEFAULT now(),
  "updated_at" timestamp NOT NULL DEFAULT now()
);
ALTER TABLE "subscriptions" ADD COLUMN IF NOT EXISTS "google_play_purchase_token" text;
ALTER TABLE "subscriptions" ADD COLUMN IF NOT EXISTS "trial_ending_notified_for" timestamp;
ALTER TABLE "subscriptions" ADD COLUMN IF NOT EXISTS "term_months" integer;
CREATE UNIQUE INDEX IF NOT EXISTS "subscriptions_user_idx" ON "subscriptions" ("user_id");
CREATE INDEX IF NOT EXISTS "subscriptions_stripe_subscription_idx" ON "subscriptions" ("stripe_subscription_id");
CREATE INDEX IF NOT EXISTS "subscriptions_google_play_token_idx" ON "subscriptions" ("google_play_purchase_token");

CREATE TABLE IF NOT EXISTS "billing_audit_log" (
  "id" serial PRIMARY KEY,
  "user_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "event" text NOT NULL,
  "detail" json,
  "stripe_event_id" text UNIQUE,
  "created_at" timestamp NOT NULL DEFAULT now()
);
ALTER TABLE "billing_audit_log" ADD COLUMN IF NOT EXISTS "stripe_event_id" text UNIQUE;
CREATE INDEX IF NOT EXISTS "billing_audit_log_user_idx" ON "billing_audit_log" ("user_id", "created_at");

CREATE TABLE IF NOT EXISTS "uploaded_files" (
  "id" serial PRIMARY KEY,
  "path" text NOT NULL UNIQUE,
  "uploaded_by" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "created_at" timestamp NOT NULL DEFAULT now(),
  "deleted_at" timestamp
);
ALTER TABLE "uploaded_files" ADD COLUMN IF NOT EXISTS "deleted_at" timestamp;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "grip_width_in" real;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "body_model" json;
CREATE INDEX IF NOT EXISTS "uploaded_files_uploaded_by_idx" ON "uploaded_files" ("uploaded_by");
-- Deliberately NOT backfilled. Every row already on this table predates the stamp, so a
-- backfill would have to GUESS which of them Forge removed on purpose -- and the one thing
-- this column exists to distinguish is exactly that guess. An unbackfilled row whose file is
-- gone reads as "removed before Forge recorded removals", which is true, rather than as a
-- loss. The reconciliation reports that bucket separately and it drains on its own as the
-- ledger turns over.

CREATE TABLE IF NOT EXISTS "problem_reports" (
  "id" serial PRIMARY KEY,
  "user_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "message" text NOT NULL,
  "image_url" text,
  "path" text,
  "created_at" timestamp NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "problem_reports_created_idx" ON "problem_reports" ("created_at");

DO $$ BEGIN
  CREATE TYPE "session_kind" AS ENUM ('web', 'native');
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

CREATE TABLE IF NOT EXISTS "user_sessions" (
  "id" serial PRIMARY KEY,
  "user_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "kind" session_kind NOT NULL,
  "web_session_id" text,
  "device_label" text,
  "ip_address" text,
  "location" text,
  "created_at" timestamp NOT NULL DEFAULT now(),
  "last_seen_at" timestamp NOT NULL DEFAULT now(),
  "revoked_at" timestamp
);
CREATE INDEX IF NOT EXISTS "user_sessions_user_idx" ON "user_sessions" ("user_id");

-- Trusted devices and new-device approval -- see shared/schema.ts's own
-- comment above each table.
CREATE TABLE IF NOT EXISTS "trusted_devices" (
  "id" serial PRIMARY KEY,
  "user_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "device_id_hash" text NOT NULL,
  "device_label" text,
  "ip_address" text,
  "location" text,
  "created_at" timestamp NOT NULL DEFAULT now(),
  "last_used_at" timestamp NOT NULL DEFAULT now(),
  "revoked_at" timestamp
);
CREATE INDEX IF NOT EXISTS "trusted_devices_user_idx" ON "trusted_devices" ("user_id");

CREATE TABLE IF NOT EXISTS "device_approvals" (
  "id" serial PRIMARY KEY,
  "user_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "device_id_hash" text NOT NULL,
  "device_label" text,
  "ip_address" text,
  "location" text,
  "action_token_hash" text NOT NULL,
  "poll_token_hash" text NOT NULL,
  "status" text NOT NULL DEFAULT 'pending',
  "expires_at" timestamp NOT NULL,
  "decided_at" timestamp,
  "consumed_at" timestamp,
  "created_at" timestamp NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "device_approvals_user_idx" ON "device_approvals" ("user_id");
CREATE INDEX IF NOT EXISTS "device_approvals_action_idx" ON "device_approvals" ("action_token_hash");
CREATE INDEX IF NOT EXISTS "device_approvals_poll_idx" ON "device_approvals" ("poll_token_hash");

-- Per-team coach assignment -- see shared/schema.ts's teamCoaches comment
-- for the visibility rules. No row here means nothing changes for an
-- existing staff.
CREATE TABLE IF NOT EXISTS "team_coaches" (
  "id" serial PRIMARY KEY,
  "team_id" integer NOT NULL REFERENCES "teams"("id") ON DELETE CASCADE,
  "coach_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "created_at" timestamp NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS "team_coach_pair_idx" ON "team_coaches" ("team_id", "coach_id");
CREATE INDEX IF NOT EXISTS "team_coaches_coach_idx" ON "team_coaches" ("coach_id");

-- One guardian per athlete, ever -- athlete_id is unique (shared/schema.ts
-- guardianLinks' own comment explains why). guardian_id is NOT unique: one
-- guardian account can be linked to multiple athletes.
CREATE TABLE IF NOT EXISTS "guardian_links" (
  "id" serial PRIMARY KEY,
  "athlete_id" integer NOT NULL UNIQUE REFERENCES "users"("id") ON DELETE CASCADE,
  "guardian_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "created_at" timestamp NOT NULL DEFAULT now()
);
-- Pre-existing databases created this as a UNIQUE index (one guardian, one
-- athlete) before multi-child guardian support existed -- drop the
-- uniqueness while keeping the index itself, idempotently.
DO $$ BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_index i
    JOIN pg_class c ON c.oid = i.indexrelid
    WHERE c.relname = 'guardian_links_guardian_idx' AND i.indisunique
  ) THEN
    DROP INDEX "guardian_links_guardian_idx";
  END IF;
END $$;
CREATE INDEX IF NOT EXISTS "guardian_links_guardian_idx" ON "guardian_links" ("guardian_id");

CREATE TABLE IF NOT EXISTS "guardian_invites" (
  "id" serial PRIMARY KEY,
  "athlete_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "email" text NOT NULL,
  "token_hash" text NOT NULL,
  "expires_at" timestamp NOT NULL,
  "claimed_at" timestamp,
  "created_at" timestamp NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "guardian_invites_athlete_idx" ON "guardian_invites" ("athlete_id");

-- Delivery outcome for the invite email (shared/schema.ts guardianInvites).
-- Added separately rather than only inside the CREATE TABLE above, which is
-- a no-op on every database that already has this table -- the same blind
-- spot check-schema-drift.ts exists to report for foreign keys. Null on
-- every pre-existing row, which reads correctly as "unknown", not "failed".
ALTER TABLE "guardian_invites" ADD COLUMN IF NOT EXISTS "email_sent_at" timestamp;
ALTER TABLE "guardian_invites" ADD COLUMN IF NOT EXISTS "email_error" text;

-- Free-text display title for a staff coach (shared/schema.ts
-- coachStaff.staffTitle) -- e.g. "Nutritionist" or "Strength Coach" shown
-- in place of the generic "Coach" label wherever this staff member's name
-- renders, without needing a whole separate account type/role.
ALTER TABLE "coach_staff" ADD COLUMN IF NOT EXISTS "staff_title" text;

-- Per-team branding override (shared/schema.ts teams.brand*) -- optional,
-- falls back to the org-wide users.brand* columns when unset (see
-- getEffectiveBrandingForUser in storage.ts).
ALTER TABLE "teams" ADD COLUMN IF NOT EXISTS "brand_logo_url" text;
ALTER TABLE "teams" ADD COLUMN IF NOT EXISTS "brand_primary_color" text;
ALTER TABLE "teams" ADD COLUMN IF NOT EXISTS "brand_secondary_color" text;

-- A parent/guardian's request to stop future camera-tracking collection for
-- this athlete (shared/schema.ts users.trackingOptOut) -- see that column's
-- own comment for the full reasoning.
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "tracking_opt_out" boolean NOT NULL DEFAULT false;

-- A coach's own staff-invite code (shared/schema.ts users.staffInviteCode),
-- separate from coach_code -- see that column's own comment for why joining
-- a coaching staff can no longer reuse the athlete self-signup code.
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "staff_invite_code" text;
CREATE UNIQUE INDEX IF NOT EXISTS "users_staff_invite_code_idx" ON "users" ("staff_invite_code");

-- Per-category push opt-out (shared/schema.ts users.pushNotificationCategoryPrefs
-- and shared/notification-categories.ts) -- see that column's own comment.
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "push_notification_category_prefs" json;

-- Any coach's own short personal line (shared/schema.ts
-- users.coachingPhilosophy) -- see that column's own comment.
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "coaching_philosophy" text;

-- Coach-personal pinned-athletes fast-access list (shared/schema.ts
-- users.pinnedAthleteIds) -- see that column's own comment.
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "pinned_athlete_ids" json;

-- Coach roster groups (shared/roster-groups.ts, shared/schema.ts
-- users.rosterGroups/coachAthletes.groupId) -- see those columns' own
-- comments for the full writeup.
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "roster_groups" json;
ALTER TABLE "coach_athletes" ADD COLUMN IF NOT EXISTS "group_id" text;

-- Missing FK indexes found by a 500k-profile stress test: every one of
-- these joins was doing a sequential scan of the whole child table on
-- every request, invisible at dev-seed scale and a 200ms+ full scan once
-- the table hit real production-shaped row counts. See each index's own
-- comment in shared/schema.ts for which read path it backs.
CREATE INDEX IF NOT EXISTS "workout_log_entries_workout_log_id_idx" ON "workout_log_entries" ("workout_log_id");
CREATE INDEX IF NOT EXISTS "workout_set_entries_log_entry_id_idx" ON "workout_set_entries" ("log_entry_id");
CREATE INDEX IF NOT EXISTS "skill_day_logs_athlete_date_idx" ON "skill_day_logs" ("athlete_id", "date");
CREATE INDEX IF NOT EXISTS "teams_coach_idx" ON "teams" ("coach_id");
CREATE INDEX IF NOT EXISTS "coach_athletes_athlete_idx" ON "coach_athletes" ("athlete_id");

-- Partial indexes for the "every video on the platform" scans
-- (diagnoseVideoBacklog, cleanupOrphanedVideoRows) -- only a small
-- fraction of rows in each of these tables has a non-null video column,
-- but without a partial index the WHERE ... IS NOT NULL filter was a
-- full sequential scan every time.
CREATE INDEX IF NOT EXISTS "workout_set_entries_video_idx" ON "workout_set_entries" ("form_check_video_url") WHERE "form_check_video_url" IS NOT NULL;
CREATE INDEX IF NOT EXISTS "skill_session_logs_video_idx" ON "skill_session_logs" ("video_url") WHERE "video_url" IS NOT NULL;
CREATE INDEX IF NOT EXISTS "workout_comments_video_idx" ON "workout_comments" ("video_url") WHERE "video_url" IS NOT NULL;

-- getUsersForAdmin's account search does ilike(name/email, '%term%') --
-- a leading-wildcard pattern that a plain btree index can never serve, so
-- every search was a full sequential scan of the whole users table
-- (~200ms solo at 500k rows, ~5s average under 30 concurrent admin
-- searches). pg_trgm lets a GIN index serve '%term%' ILIKE directly.
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE INDEX IF NOT EXISTS "users_name_trgm_idx" ON "users" USING gin ("name" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "users_email_trgm_idx" ON "users" USING gin ("email" gin_trgm_ops);

-- enrollAthleteInClass was a bare check-then-insert with no unique
-- constraint behind it -- two concurrent enroll calls for the same
-- athlete+class could each pass the "not yet enrolled" check and both
-- insert, producing a real duplicate (found via a stress test; fixed in
-- storage.ts with onConflictDoNothing against the new index below). A
-- CREATE UNIQUE INDEX on top of any duplicates already sitting in a real
-- database would just fail the whole reconciliation run, so any duplicate
-- (keeping the earliest enrollment -- the one an athlete's real progress
-- is attached to) is cleared first. classLessonProgress rows on the
-- duplicate cascade-delete with it, so nothing orphaned is left behind.
DELETE FROM "class_enrollments" a USING "class_enrollments" b
WHERE a.class_id = b.class_id AND a.athlete_id = b.athlete_id AND a.id > b.id;
CREATE UNIQUE INDEX IF NOT EXISTS "class_enrollments_class_athlete_idx" ON "class_enrollments" ("class_id", "athlete_id");

-- One row per AI diagnosis run against a native AR tracker's diagLog
-- buffer (see storage.diagnoseTrackerLog) -- makes each on-device "Diagnose
-- with AI" tap a persisted report an admin (or a future Claude session) can
-- come back and read later, not just a one-off readout that's gone once the
-- dialog closes.
CREATE TABLE IF NOT EXISTS "tracker_diagnosis_reports" (
  "id" serial PRIMARY KEY,
  "requested_by_user_id" integer REFERENCES "users"("id") ON DELETE SET NULL,
  "log_text" text NOT NULL,
  "diagnosis" text NOT NULL,
  "created_at" timestamp NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "tracker_diagnosis_reports_created_idx" ON "tracker_diagnosis_reports" ("created_at");

-- Seeds Forge AI's knowledge base (ai_knowledge_entries) with the tracking confidence
-- cross-check system built this session (pose-tracking.ts's blendSpeedEstimates and
-- chainConsistencyPenalty, rotation-tracking.ts's crossDiagonalSpread), so it's available to
-- every AI feature that reads active entries without waiting for an admin to teach it manually
-- through the chat flow -- see aiKnowledgeEntries' own schema comment for why per-entry rows are
-- the central knowledge base every AI feature reads from. taught_by is a real NOT NULL foreign
-- key, so this attributes to whichever admin user actually exists (oldest, for determinism)
-- rather than a fabricated id -- skipped entirely on a database with no admin yet, not inserted
-- with a broken reference. Guarded by the source_excerpt marker so re-running this
-- reconciliation (it runs on every deploy) never inserts a duplicate.
INSERT INTO "ai_knowledge_entries" ("content", "category", "maturity", "source_type", "source_excerpt", "taught_by")
SELECT
  'Forge''s camera tracking cross-checks independent signals against each other to score confidence, rather than trusting any single reading alone. Med-ball throws and kettlebell-swing speed blend the tracked object''s own speed against a body-joint-derived proxy (wrist speed), weighted by each signal''s own confidence -- agreement raises the trust score, disagreement lowers it and the reading gets flagged. Golf/baseball swing separation (X-Factor) is cross-checked against a geometrically independent cross-diagonal distance measurement between the opposite shoulder and hip. Bar-path/full lifts additionally cross-check hip-knee-ankle (for a squat/hinge/lunge) or shoulder-elbow-wrist (for a press/pull) joint consistency within each rep -- a joint moving far less than its neighbors in the same kinetic chain during the same rep is a tracking-glitch signal even when that joint''s own raw confidence score looks fine, since a misdetected landmark can still report high confidence while tracking the wrong feature. This runs on every platform: it was briefly iOS-only, and the MediaPipe bar dialog that serves Android and web now applies the same check. When discussing a set''s trust score, or why a tracked reading might be uncertain, reference this cross-check system rather than treating a single confidence number as unexplainable.',
  'tracking',
  'established',
  'pasted_text',
  'Session note: tracking confidence cross-check system (blendSpeedEstimates, chainConsistencyPenalty, crossDiagonalSpread) -- see pose-tracking.ts, rotation-tracking.ts, bar-tracking.ts',
  (SELECT id FROM "users" WHERE role = 'admin' ORDER BY id ASC LIMIT 1)
WHERE
  EXISTS (SELECT 1 FROM "users" WHERE role = 'admin')
  AND NOT EXISTS (
    SELECT 1 FROM "ai_knowledge_entries"
    WHERE "source_excerpt" = 'Session note: tracking confidence cross-check system (blendSpeedEstimates, chainConsistencyPenalty, crossDiagonalSpread) -- see pose-tracking.ts, rotation-tracking.ts, bar-tracking.ts'
  );

-- The entry above shipped asserting the kinetic-chain cross-check as a plain property of
-- bar-path/full lifts, with no platform caveat. It is iOS-only: chainConsistencyPenalty has one
-- call site, in the AVFoundation/Vision bar dialog, and the MediaPipe dialog that serves Android
-- and web omits it when it builds the same trust score. Every AI feature reads active entries
-- and this one is marked 'established', which the app treats as guidance to apply as a hard
-- rule -- so the coach chat could explain an Android athlete's trust score by citing a check
-- that never ran on their capture.
--
-- The INSERT above is guarded on source_excerpt, so on a database that already has the row it
-- does nothing and the old wording would stand forever. This rewrites content in place for
-- those databases. Idempotent by construction: it only matches rows whose content is not
-- already the corrected text, so re-running it on every deploy is a no-op, and it never touches
-- an entry an admin has since edited into something else of their own.
UPDATE "ai_knowledge_entries"
SET "content" = 'Forge''s camera tracking cross-checks independent signals against each other to score confidence, rather than trusting any single reading alone. Med-ball throws and kettlebell-swing speed blend the tracked object''s own speed against a body-joint-derived proxy (wrist speed), weighted by each signal''s own confidence -- agreement raises the trust score, disagreement lowers it and the reading gets flagged. Golf/baseball swing separation (X-Factor) is cross-checked against a geometrically independent cross-diagonal distance measurement between the opposite shoulder and hip. Bar-path/full lifts additionally cross-check hip-knee-ankle (for a squat/hinge/lunge) or shoulder-elbow-wrist (for a press/pull) joint consistency within each rep -- a joint moving far less than its neighbors in the same kinetic chain during the same rep is a tracking-glitch signal even when that joint''s own raw confidence score looks fine, since a misdetected landmark can still report high confidence while tracking the wrong feature. This runs on every platform: it was briefly iOS-only, and the MediaPipe bar dialog that serves Android and web now applies the same check. When discussing a set''s trust score, or why a tracked reading might be uncertain, reference this cross-check system rather than treating a single confidence number as unexplainable.'
WHERE "source_excerpt" = 'Session note: tracking confidence cross-check system (blendSpeedEstimates, chainConsistencyPenalty, crossDiagonalSpread) -- see pose-tracking.ts, rotation-tracking.ts, bar-tracking.ts'
  AND "content" <> 'Forge''s camera tracking cross-checks independent signals against each other to score confidence, rather than trusting any single reading alone. Med-ball throws and kettlebell-swing speed blend the tracked object''s own speed against a body-joint-derived proxy (wrist speed), weighted by each signal''s own confidence -- agreement raises the trust score, disagreement lowers it and the reading gets flagged. Golf/baseball swing separation (X-Factor) is cross-checked against a geometrically independent cross-diagonal distance measurement between the opposite shoulder and hip. Bar-path/full lifts additionally cross-check hip-knee-ankle (for a squat/hinge/lunge) or shoulder-elbow-wrist (for a press/pull) joint consistency within each rep -- a joint moving far less than its neighbors in the same kinetic chain during the same rep is a tracking-glitch signal even when that joint''s own raw confidence score looks fine, since a misdetected landmark can still report high confidence while tracking the wrong feature. This runs on every platform: it was briefly iOS-only, and the MediaPipe bar dialog that serves Android and web now applies the same check. When discussing a set''s trust score, or why a tracked reading might be uncertain, reference this cross-check system rather than treating a single confidence number as unexplainable.';

-- Backfill height_in/body_weight_lbs for any athlete missing them -- calibrateFromFrames hard-
-- requires a real height (see its own comment in pose-tracking.ts), so a test athlete with none
-- set can never get a single calibrated number out of any camera mode, the exact failure just
-- hit in testing. Only fills genuine NULLs (COALESCE), never overwrites a value someone already
-- set -- explicitly excludes any account matching "jordan" by name (case-insensitive), which
-- already has a real, deliberately-set 6'3"/75in height from testing that must stay untouched.
-- Values are a plausible-but-arbitrary spread (id-derived, so not every row gets the same
-- number) across a normal adult range -- test data for "the camera can run," not measurements of
-- a real person, and weight genuinely doesn't matter for any tracked metric today.
UPDATE "users"
SET
  height_in = COALESCE(height_in, 62 + (id % 16)),
  body_weight_lbs = COALESCE(body_weight_lbs, 140 + (id % 90))
WHERE
  role = 'athlete'
  AND name NOT ILIKE '%jordan%'
  AND (height_in IS NULL OR body_weight_lbs IS NULL);

-- Session-level camera/AI context for a tracked recording (device, lens, format, AF/AE
-- stability) -- see captureDeviceInfoSchema's own comment in shared/schema.ts.
ALTER TABLE "workout_set_entries" ADD COLUMN IF NOT EXISTS "capture_device_info" json;

-- The tracking-report bot account (and the .github/workflows/tracking-report.yml that used
-- it) has been removed -- it was a full-admin login whose credential lived in this public
-- repo, and the workflow printed real athlete tracking data straight into this public repo's
-- Actions log. Delete it wherever it was already created (e.g. production, from an earlier
-- deploy) rather than just stopping future creation, since a stale row is still a live
-- full-admin account.
DELETE FROM "users" WHERE "email" = 'claude-report-bot@forge.app';

-- Golf Swing/Hitting/Pitching sport-specialist AI coach chats -- one table for all three
-- add-ons, keyed by add_on (see shared/free-agent-tiers.ts's FreeAgentAddOnId), same shape
-- as athlete_chat_messages above since it's the same reuses-of-chat_role pattern.
CREATE TABLE IF NOT EXISTS "sport_coach_messages" (
  "id" serial PRIMARY KEY,
  "athlete_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "add_on" text NOT NULL,
  "role" chat_role NOT NULL,
  "content" text NOT NULL,
  "created_at" timestamp NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "sport_coach_messages_athlete_addon_idx" ON "sport_coach_messages" ("athlete_id", "add_on", "created_at");

-- Retired: price overrides for the admin Billing page's pricing catalog. Nothing reads
-- or writes this table any more. The editor was removed because nothing read it then
-- either -- /pricing, /coach/billing, /athlete/upgrade and every Stripe line item read
-- the coded tier tables, so an "edited" price changed a badge and not a price, and it
-- could never reach the Stripe Prices the charge comes from. Kept because this file is
-- additive-only by design and an unread empty table costs nothing; see
-- storage.getPricingCatalog for the full reasoning.
CREATE TABLE IF NOT EXISTS "pricing_overrides" (
  "key" text PRIMARY KEY,
  "price_cents" integer NOT NULL,
  "updated_at" timestamp NOT NULL DEFAULT now()
);

-- storage.sweepStaleAccountVideos' own grace-window clock, deliberately separate from
-- pending_deletion_at (shared/schema.ts workoutSetEntries/skillSessionLogs.
-- staleAccountPendingDeletionAt -- see that column's own comment for why it can't share the
-- existing one).
ALTER TABLE "workout_set_entries" ADD COLUMN IF NOT EXISTS "stale_account_pending_deletion_at" date;
ALTER TABLE "skill_session_logs" ADD COLUMN IF NOT EXISTS "stale_account_pending_deletion_at" date;

-- Pipeline-stage diagnostics for a tracked recording (calibration method, body-pose/object-
-- detection frame stats, and why an empty set came back empty) -- see
-- trackingDiagnosticsSchema's own comment in shared/schema.ts.
ALTER TABLE "workout_set_entries" ADD COLUMN IF NOT EXISTS "tracking_diagnostics" json;

-- Per-coach exercise-logging-screen color overrides, gated behind the "personal_page"
-- billing add-on -- see ExercisePageTheme's own comment in shared/schema.ts.
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "exercise_page_theme" json;

-- Makes a specific planned set of a skill drill individually addressable
-- (Set 1, Set 2, ...) instead of skill_session_logs only ever being an
-- append-only capture list -- see skillSessionLogs' own comment on
-- skillDayLogId/setNumber/manualResult in shared/schema.ts.
ALTER TABLE "skill_session_logs" ADD COLUMN IF NOT EXISTS "skill_day_log_id" integer REFERENCES "skill_day_logs"("id") ON DELETE CASCADE;
ALTER TABLE "skill_session_logs" ADD COLUMN IF NOT EXISTS "set_number" integer;
ALTER TABLE "skill_session_logs" ADD COLUMN IF NOT EXISTS "manual_result" text;
CREATE INDEX IF NOT EXISTS "skill_session_logs_day_log_set_idx" ON "skill_session_logs" ("skill_day_log_id", "skill_program_exercise_id", "set_number");
ALTER TABLE "movement_profiles" ADD COLUMN IF NOT EXISTS "position_scale_correction" real;
-- Thresholds for the five capture modes that previously had no profile at all
-- (golf_swing, baseball_swing, med_ball, kb_swing, horizontal_load) -- see the
-- matching columns in shared/schema.ts for what each one means and its default.
ALTER TABLE "movement_profiles" ADD COLUMN IF NOT EXISTS "max_plausible_speed_mps" real;
ALTER TABLE "movement_profiles" ADD COLUMN IF NOT EXISTS "max_plausible_sprint_speed_yards_per_sec" real;
ALTER TABLE "movement_profiles" ADD COLUMN IF NOT EXISTS "min_rep_amplitude_cm" real;
ALTER TABLE "movement_profiles" ADD COLUMN IF NOT EXISTS "max_plausible_rotation_velocity_deg_per_sec" real;
-- At most one ACTIVE profile per movement_type, enforced by the database rather than
-- only by applyMovementProfileProposal's archive-then-insert. getActiveMovementProfile
-- takes [row] off an unordered SELECT, so a second active row would silently make the
-- thresholds a tracked set scores against depend on planner order.
--
-- The index cannot be created while a duplicate exists, so archive any first: keep the
-- highest version per movement_type (ties broken by id, i.e. the most recently inserted)
-- and archive the rest, which is exactly what the publish path would have done. Archived
-- rows stay unconstrained -- the full version history is the point.
UPDATE "movement_profiles" mp
   SET "status" = 'archived'
 WHERE mp."status" = 'active'
   AND EXISTS (
     SELECT 1 FROM "movement_profiles" other
      WHERE other."movement_type" = mp."movement_type"
        AND other."status" = 'active'
        AND (other."version", other."id") > (mp."version", mp."id")
   );
CREATE UNIQUE INDEX IF NOT EXISTS "movement_profiles_one_active_idx"
  ON "movement_profiles" ("movement_type") WHERE "status" = 'active';
ALTER TABLE "workout_set_entries" ADD COLUMN IF NOT EXISTS "mean_eai" real;

-- Real per-frame skeleton positions saved live during an iOS-tracked set's original capture --
-- see skeletonReplayFrameSchema's own comment in shared/schema.ts for why this exists (Vision
-- framework has no "re-run the model against a stored clip" replay path the way MediaPipe does).
ALTER TABLE "workout_set_entries" ADD COLUMN IF NOT EXISTS "skeleton_frames" json;
-- The frames' file on the persistent disk (server/set-trace-files.ts), 2026-10-16: the json column
-- above was 92% of the database. New captures write the file; set-trace-offload-job.ts moves the
-- old rows; the column stays until every row's is null.
ALTER TABLE "workout_set_entries" ADD COLUMN IF NOT EXISTS "skeleton_frames_path" text;
-- Which side a unilateral set's row is (shared/unilateral-sides.ts), 2026-11-06. The body_side
-- type is created in SQL_PART_1 beside the movement screen tables, so it exists by the time this
-- runs on a fresh database; on production it has existed since the movement screens shipped.
ALTER TABLE "workout_set_entries" ADD COLUMN IF NOT EXISTS "side" body_side;
-- How hard each set felt (2026-12-22). Was one value per exercise on workout_log_entries.
ALTER TABLE "workout_set_entries" ADD COLUMN IF NOT EXISTS "rpe" integer;
-- ---------------------------------------------------------------------------
-- Foreign-key indexes.
--
-- Postgres indexes the PARENT side of a foreign key automatically, because that side is a
-- primary key. It never indexes the CHILD side. So every column below points at another table
-- and had no index of its own, which costs twice over:
--
--   1. ON DELETE CASCADE has to FIND the child rows before it can remove them. With no index
--      that is a sequential scan of the whole child table, per parent row deleted. Deleting one
--      account (the self-service deletion Apple and Google Play both require) fanned out into
--      dozens of full table scans inside a single implicit transaction.
--   2. The same columns are what ordinary reads filter on -- a coach's exercise bank filters
--      exercises by coach_id, the program builder filters program_exercises by exercise_id, and
--      so on.
--
-- Additive and idempotent: CREATE INDEX IF NOT EXISTS changes no data, no constraint, and no
-- query result. The only cost is that building an index takes a brief write lock on that table,
-- once, on the first deploy that runs this. Every table here is small enough today for that to
-- be well under a second, except workout_log_entries -- if that one's pause is a concern, run
-- its three statements by hand with CREATE INDEX CONCURRENTLY first and this block becomes a
-- no-op for them. (CONCURRENTLY cannot be used here: it is not allowed inside a transaction
-- block, and each SQL_PART is sent as one multi-statement string, which Postgres treats as one
-- implicit transaction.)
--
-- Deliberately NOT here: any index on workout_set_entries. It is the largest table in the
-- schema and its own FK column already has one.
-- ---------------------------------------------------------------------------

-- Exercise library. exercises had no indexes at all, and it is the most-read table in the app.
CREATE INDEX IF NOT EXISTS "exercises_coach_idx" ON "exercises" ("coach_id");
CREATE INDEX IF NOT EXISTS "program_exercises_exercise_idx" ON "program_exercises" ("exercise_id");
CREATE INDEX IF NOT EXISTS "skill_program_exercises_skill_exercise_idx" ON "skill_program_exercises" ("skill_exercise_id");
CREATE INDEX IF NOT EXISTS "favorite_exercises_exercise_idx" ON "favorite_exercises" ("exercise_id");
CREATE INDEX IF NOT EXISTS "favorite_skill_exercises_skill_exercise_idx" ON "favorite_skill_exercises" ("skill_exercise_id");
CREATE INDEX IF NOT EXISTS "exercise_usage_log_exercise_idx" ON "exercise_usage_log" ("exercise_id");
CREATE INDEX IF NOT EXISTS "skill_exercise_usage_log_skill_exercise_idx" ON "skill_exercise_usage_log" ("skill_exercise_id");
CREATE INDEX IF NOT EXISTS "exercise_submissions_exercise_idx" ON "exercise_submissions" ("exercise_id");
CREATE INDEX IF NOT EXISTS "exercise_submissions_submitted_by_idx" ON "exercise_submissions" ("submitted_by");
CREATE INDEX IF NOT EXISTS "exercise_reports_exercise_idx" ON "exercise_reports" ("exercise_id");
CREATE INDEX IF NOT EXISTS "exercise_reports_reported_by_idx" ON "exercise_reports" ("reported_by");

-- Logging path. These three are what every historical read joins through.
CREATE INDEX IF NOT EXISTS "workout_log_entries_program_exercise_idx" ON "workout_log_entries" ("program_exercise_id");
CREATE INDEX IF NOT EXISTS "workout_log_entries_exercise_idx" ON "workout_log_entries" ("exercise_id");
CREATE INDEX IF NOT EXISTS "workout_log_entries_corrective_idx" ON "workout_log_entries" ("corrective_id");
CREATE INDEX IF NOT EXISTS "workout_logs_program_day_idx" ON "workout_logs" ("program_day_id");

-- Programs and assignments.
CREATE INDEX IF NOT EXISTS "programs_coach_idx" ON "programs" ("coach_id");
CREATE INDEX IF NOT EXISTS "skill_programs_coach_idx" ON "skill_programs" ("coach_id");
CREATE INDEX IF NOT EXISTS "assignments_program_idx" ON "assignments" ("program_id");
CREATE INDEX IF NOT EXISTS "skill_assignments_skill_program_idx" ON "skill_assignments" ("skill_program_id");
CREATE INDEX IF NOT EXISTS "assignment_correctives_program_day_idx" ON "assignment_correctives" ("program_day_id");
CREATE INDEX IF NOT EXISTS "assignment_correctives_exercise_idx" ON "assignment_correctives" ("exercise_id");
CREATE INDEX IF NOT EXISTS "assignment_exercise_overrides_program_day_only_idx" ON "assignment_exercise_overrides" ("program_day_id");
CREATE INDEX IF NOT EXISTS "assignment_exercise_overrides_program_exercise_idx" ON "assignment_exercise_overrides" ("program_exercise_id");
CREATE INDEX IF NOT EXISTS "assignment_exercise_overrides_substitute_exercise_idx" ON "assignment_exercise_overrides" ("substitute_exercise_id");
CREATE INDEX IF NOT EXISTS "workout_comments_program_day_only_idx" ON "workout_comments" ("program_day_id");
CREATE INDEX IF NOT EXISTS "workout_comments_author_idx" ON "workout_comments" ("author_id");

-- Skills.
CREATE INDEX IF NOT EXISTS "skill_session_logs_skill_program_day_idx" ON "skill_session_logs" ("skill_program_day_id");
CREATE INDEX IF NOT EXISTS "skill_session_logs_skill_program_exercise_idx" ON "skill_session_logs" ("skill_program_exercise_id");
CREATE INDEX IF NOT EXISTS "skill_day_logs_skill_program_day_idx" ON "skill_day_logs" ("skill_program_day_id");
CREATE INDEX IF NOT EXISTS "skill_day_comments_skill_program_day_idx" ON "skill_day_comments" ("skill_program_day_id");
CREATE INDEX IF NOT EXISTS "skill_day_comments_author_idx" ON "skill_day_comments" ("author_id");

-- Classes and Coaches Corner.
CREATE INDEX IF NOT EXISTS "classes_coach_idx" ON "classes" ("coach_id");
CREATE INDEX IF NOT EXISTS "class_lessons_skill_program_idx" ON "class_lessons" ("skill_program_id");
CREATE INDEX IF NOT EXISTS "class_lesson_progress_class_lesson_idx" ON "class_lesson_progress" ("class_lesson_id");
CREATE INDEX IF NOT EXISTS "class_lesson_progress_skill_assignment_idx" ON "class_lesson_progress" ("skill_assignment_id");
CREATE INDEX IF NOT EXISTS "class_enrollments_coach_idx" ON "class_enrollments" ("coach_id");
CREATE INDEX IF NOT EXISTS "class_coach_settings_coach_idx" ON "class_coach_settings" ("coach_id");
CREATE INDEX IF NOT EXISTS "academy_lesson_completions_lesson_idx" ON "academy_lesson_completions" ("lesson_id");

-- Teams, goals, screens, reports.
CREATE INDEX IF NOT EXISTS "team_members_athlete_idx" ON "team_members" ("athlete_id");
CREATE INDEX IF NOT EXISTS "team_posts_author_idx" ON "team_posts" ("author_id");
CREATE INDEX IF NOT EXISTS "coach_athlete_requests_coach_idx" ON "coach_athlete_requests" ("coach_id");
CREATE INDEX IF NOT EXISTS "goals_created_by_idx" ON "goals" ("created_by");
CREATE INDEX IF NOT EXISTS "goals_exercise_idx" ON "goals" ("exercise_id");
CREATE INDEX IF NOT EXISTS "goals_skill_exercise_idx" ON "goals" ("skill_exercise_id");
CREATE INDEX IF NOT EXISTS "movement_screens_coach_idx" ON "movement_screens" ("coach_id");
CREATE INDEX IF NOT EXISTS "movement_screen_batteries_coach_idx" ON "movement_screen_batteries" ("coach_id");
CREATE INDEX IF NOT EXISTS "problem_reports_user_idx" ON "problem_reports" ("user_id");

-- Auth tokens. Both are looked up by token_hash on every reset/verify click and deleted by
-- user_id every time a new one is issued, and neither table had an index of any kind.
CREATE INDEX IF NOT EXISTS "password_reset_tokens_token_hash_idx" ON "password_reset_tokens" ("token_hash");
CREATE INDEX IF NOT EXISTS "password_reset_tokens_user_idx" ON "password_reset_tokens" ("user_id");
CREATE INDEX IF NOT EXISTS "email_verification_tokens_token_hash_idx" ON "email_verification_tokens" ("token_hash");
CREATE INDEX IF NOT EXISTS "email_verification_tokens_user_idx" ON "email_verification_tokens" ("user_id");
-- 2026-12-01: the signup "check your email" step. The users column defaults FALSE so every
-- existing account is left alone; signup and the intake-slot claim insert true.
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "email_confirmation_required" boolean NOT NULL DEFAULT false;
ALTER TABLE "email_verification_tokens" ADD COLUMN IF NOT EXISTS "code_hash" text;
ALTER TABLE "email_verification_tokens" ADD COLUMN IF NOT EXISTS "code_attempts" integer NOT NULL DEFAULT 0;

-- ---------------------------------------------------------------------------
-- Anonymous archive. See shared/schema.ts's own block comment for the five rules governing
-- what may be copied here and why each one exists.
--
-- The defining property, and the reason this is a separate set of tables rather than a flag on
-- the existing ones: NOT ONE COLUMN BELOW IS A FOREIGN KEY. subject_id references nothing. The
-- cascade that removes an account therefore cannot reach these rows -- not by oversight, but
-- because there is no edge for it to travel along. Anyone editing this block should keep it
-- that way: a REFERENCES clause added here, to users or to anything that itself references
-- users, silently converts the archive back into something a deletion can erase.
--
-- subject_id is a uuid supplied by the application (crypto.randomUUID at archive time), not a
-- database default. It is generated where a reader can see it is random rather than derived,
-- which is the property the whole design rests on.
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS "archived_athletes" (
  "subject_id" uuid PRIMARY KEY,
  "age" integer,
  "gender" text,
  "sport" text,
  "position" text,
  "height_in" integer,
  "body_weight_lbs" real,
  "season_phase" text,
  "training_style_preference" text,
  "nutrition_goal" text,
  "health_status" text,
  "forty_yard_dash" real,
  "vertical_jump_in" real,
  "broad_jump_in" real,
  "pro_agility_seconds" real,
  "bench_max_lbs" real,
  "squat_max_lbs" real,
  "deadlift_max_lbs" real,
  "provisioned_via_coach_consent" boolean NOT NULL DEFAULT false,
  "account_created_week" date,
  "archived_at" timestamp NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "archived_athletes_sport_idx" ON "archived_athletes" ("sport");
CREATE INDEX IF NOT EXISTS "archived_athletes_gender_age_idx" ON "archived_athletes" ("gender", "age");

CREATE TABLE IF NOT EXISTS "archived_testing_results" (
  "id" serial PRIMARY KEY,
  "subject_id" uuid NOT NULL,
  "week" date NOT NULL,
  "forty_yard_dash" real,
  "vertical_jump_in" real,
  "broad_jump_in" real,
  "pro_agility_seconds" real,
  "bench_max_lbs" real,
  "squat_max_lbs" real,
  "deadlift_max_lbs" real
);
CREATE INDEX IF NOT EXISTS "archived_testing_results_subject_idx" ON "archived_testing_results" ("subject_id", "week");

CREATE TABLE IF NOT EXISTS "archived_wellness" (
  "id" serial PRIMARY KEY,
  "subject_id" uuid NOT NULL,
  "week" date NOT NULL,
  "sleep_hours" real,
  "soreness" integer,
  "stress" integer,
  "hydration" integer,
  "mental_focus" integer,
  "body_pain_map" json,
  "resting_heart_rate" real,
  "hrv" real,
  "vo2_max" real
);
CREATE INDEX IF NOT EXISTS "archived_wellness_subject_idx" ON "archived_wellness" ("subject_id", "week");

CREATE TABLE IF NOT EXISTS "archived_tracked_sets" (
  "id" serial PRIMARY KEY,
  "subject_id" uuid NOT NULL,
  "week" date NOT NULL,
  "exercise_name" text,
  "tracking_level" text,
  "weight_lbs" real,
  "reps" integer,
  "peak_velocity_mps" real,
  "mean_velocity_mps" real,
  "rom_cm" real,
  "peak_power_watts" real,
  "mean_power_watts" real,
  "velocity_loss_percent" real,
  "jump_height_cm" real,
  "jump_distance_cm" real,
  "ground_contact_seconds" real,
  "reactive_strength_index" real,
  "kb_swing_peak_speed_mps" real,
  "med_ball_peak_speed_mps" real,
  "horizontal_load_avg_speed_yards_per_sec" real,
  "swing_separation_deg" real,
  "trust_score_pct" integer
);
CREATE INDEX IF NOT EXISTS "archived_tracked_sets_subject_idx" ON "archived_tracked_sets" ("subject_id", "week");
CREATE INDEX IF NOT EXISTS "archived_tracked_sets_exercise_idx" ON "archived_tracked_sets" ("exercise_name");

CREATE TABLE IF NOT EXISTS "archived_skill_sessions" (
  "id" serial PRIMARY KEY,
  "subject_id" uuid NOT NULL,
  "week" date NOT NULL,
  "skill_exercise_name" text,
  "tracking_level" text,
  "preset_id" text,
  "elapsed_seconds" real,
  "distance_yards" real,
  "hip_shoulder_separation_deg" real,
  "weight_transfer_pct" real,
  "hip_rotation_deg" real,
  "arm_slot_deg" real,
  "peak_wrist_speed_mps" real,
  "stride_length_m" real,
  "knee_bend_depth_deg" real
);
CREATE INDEX IF NOT EXISTS "archived_skill_sessions_subject_idx" ON "archived_skill_sessions" ("subject_id", "week");

CREATE TABLE IF NOT EXISTS "archived_health_flags" (
  "id" serial PRIMARY KEY,
  "subject_id" uuid NOT NULL,
  "week" date NOT NULL,
  "kind" text NOT NULL,
  "label" text,
  "side" text,
  "flagged" boolean,
  "resolved" boolean,
  "score_value" real
);
CREATE INDEX IF NOT EXISTS "archived_health_flags_subject_idx" ON "archived_health_flags" ("subject_id", "week");

-- ---------------------------------------------------------------------------
-- Backfill workout_log_entries.exercise_id.
--
-- This column is the snapshot of which exercise a logged entry was actually performed against.
-- shared/schema.ts's own comment on it says every historical read should resolve exercise
-- identity through it rather than through the live program_exercises join.
--
-- Those reads could not be switched over while older rows had a NULL here, because switching
-- would have traded one silent disappearance for a worse one: an athlete lost history when
-- their coach edited a program day, and after a naive switch they would have lost everything
-- logged before this column existed. This backfill was the prerequisite, and it was
-- deliberately shipped ahead of the read changes so the two could be verified separately.
--
-- The read changes have since landed: the roster PR card, the readiness bar-speed trend, the
-- athlete's own performance history and the digest/analytics name lookups all resolve through
-- the snapshot now, with the old derivation kept only as a fallback for rows too old for this
-- backfill to recover. This statement stays because it is what makes those reads correct on an
-- existing database, and because it is a no-op on every run after the first.
--
-- Only ever touches rows where exercise_id IS NULL, so it never overwrites a value
-- submitWorkoutLog already resolved at save time, and re-running it on every deploy is a no-op
-- once it has run once.
--
-- One honest caveat about the first UPDATE. storage.substituteExercise can change
-- program_exercises.exercise_id in place (an AI swap on a live program), so for an entry logged
-- before such a swap, program_exercise_id now points at a row describing a different exercise.
-- That is the relabelling the column's own comment warns about. Backfilling from it freezes
-- that wrong answer for those rows -- but it is the SAME wrong answer all fifteen reads already
-- produce for them today, because they resolve through that identical join. So this is not
-- introducing error; it is freezing existing error in place and stopping it drifting further,
-- while getting every unswapped row right and immunising all of them against future edits.
-- Rows whose program_exercise_id is already NULL (a program day edited at any point since --
-- updateProgramDay replaces the whole row set) are unrecoverable and stay NULL either way.
--
-- Sizing: workout_log_entries is the largest table this script writes to. The first run updates
-- however many rows predate the column and takes a write lock on those rows for its duration;
-- every run after that matches nothing and costs a single indexed scan. If the first run's pause
-- is a concern, run both statements by hand ahead of the deploy -- they are ordinary idempotent
-- UPDATEs and are safe to run against a live database.
-- ---------------------------------------------------------------------------
UPDATE "workout_log_entries" wle
SET "exercise_id" = pe."exercise_id"
FROM "program_exercises" pe
WHERE wle."exercise_id" IS NULL
  AND wle."program_exercise_id" = pe."id";

-- The corrective branch of the same entry shape. Unlike program_exercises above,
-- assignment_correctives rows are never reassigned to a different exercise in place, so this
-- half carries no relabelling caveat at all.
UPDATE "workout_log_entries" wle
SET "exercise_id" = ac."exercise_id"
FROM "assignment_correctives" ac
WHERE wle."exercise_id" IS NULL
  AND wle."corrective_id" = ac."id";

-- ---------------------------------------------------------------------------
-- One normalized confidence column per capture, on both tracks.
--
-- Confidence was spread across four differently-named json columns on workout_set_entries and
-- did not exist at all on skill_session_logs, so "which captures came back low-confidence" had
-- no column to ask it of. See shared/schema.ts's own comment on workoutSetEntries.trustScorePct.
-- ---------------------------------------------------------------------------
ALTER TABLE "workout_set_entries" ADD COLUMN IF NOT EXISTS "trust_score_pct" integer;
ALTER TABLE "skill_session_logs" ADD COLUMN IF NOT EXISTS "trust_score_pct" integer;
CREATE INDEX IF NOT EXISTS "workout_set_entries_trust_idx" ON "workout_set_entries" ("trust_score_pct")
  WHERE "trust_score_pct" IS NOT NULL;

-- Backfill from the per-mode json already on each row, using exactly the reduction the
-- application now applies at save time: the lowest per-rep score where reps are scored
-- individually, otherwise whichever set-level score the mode carries. COALESCE over the json
-- columns rather than a CASE on mode, because a row only ever populates one of them.
--
-- COALESCE(trust_scores, '[]'::json) guards the array expansion the same way
-- queryAthletesAdvanced's own minTrustScore subquery does -- json_array_elements errors on
-- NULL rather than yielding no rows. Only touches rows where the new column is still NULL, so
-- re-running it on every deploy is a no-op and it never overwrites a value saved at write time.
UPDATE "workout_set_entries"
SET "trust_score_pct" = COALESCE(
  (SELECT MIN((elem->>'score')::numeric)
     FROM json_array_elements(COALESCE("trust_scores", '[]'::json)) elem),
  ("swing_trust_score"->>'score')::numeric,
  ("med_ball_trust_score"->>'score')::numeric,
  ("kb_swing_trust_score"->>'score')::numeric
)::integer
WHERE "trust_score_pct" IS NULL
  AND (
    "trust_scores" IS NOT NULL
    OR "swing_trust_score" IS NOT NULL
    OR "med_ball_trust_score" IS NOT NULL
    OR "kb_swing_trust_score" IS NOT NULL
  );

-- The athlete's own IANA time zone, reported by their client -- see shared/schema.ts's own
-- comment on users.timeZone. Nullable: every reader falls back to the server's UTC date when it
-- is null, so an account that predates this behaves exactly as it did before.
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "time_zone" text;

-- ---------------------------------------------------------------------------
-- Normalized load and rep count on each logged set.
--
-- See shared/schema.ts's own comment on workoutSetEntries.weightLbs. Short version: reps and
-- weight are free text by necessity, twenty separate places re-parsed them, and ten of those
-- ignored weight_unit_at_log entirely -- including the platform-wide pooled 1RM per sport and
-- the ACWR load series, both of which therefore summed kilograms and pounds together.
-- ---------------------------------------------------------------------------
ALTER TABLE "workout_set_entries" ADD COLUMN IF NOT EXISTS "weight_lbs" real;
ALTER TABLE "workout_set_entries" ADD COLUMN IF NOT EXISTS "reps_count" integer;

-- Backfill, reproducing exactly what the application now does at save time.
--
-- The weight regex accepts a leading decimal (".5") and surrounding whitespace, matching what
-- parseFloat accepted at every site this replaces -- the point is to change WHICH unit the
-- number is in, not which strings count as a number. regexp_match yields NULL on no match, and
-- subscripting a NULL match gives NULL, so an unparseable value lands as NULL rather than
-- erroring or as a misleading zero.
--
-- weight_mode lives on the parent entry, so only sets under a 'numeric' entry get a load at
-- all; a bodyweight, band or box set keeps NULL. Only touches rows where the column is still
-- NULL, so re-running on every deploy is a no-op and it never overwrites a value written at
-- save time.
UPDATE "workout_set_entries" wse
SET "weight_lbs" = (
  (regexp_match(wse."weight", '^\\s*([0-9]*\\.?[0-9]+)'))[1]::numeric
  * (CASE WHEN wse."weight_unit_at_log" = 'kg' THEN 2.20462 ELSE 1 END)
)::real
FROM "workout_log_entries" wle
WHERE wle."id" = wse."log_entry_id"
  AND wse."weight_lbs" IS NULL
  AND wle."weight_mode" = 'numeric'
  AND wse."weight" ~ '^\\s*[0-9]*\\.?[0-9]+';

UPDATE "workout_set_entries"
SET "reps_count" = (regexp_match("reps", '^\\s*([0-9]+)'))[1]::integer
WHERE "reps_count" IS NULL
  AND "reps" ~ '^\\s*[0-9]+';

`;

// Guardian media-removal requests -- a parent asks, an admin actions it.
// See mediaRemovalRequests' own comment in shared/schema.ts for why this is
// a request queue rather than a delete the guardian performs.
const SQL_PART_3 = `
-- A minor asks for a research-consent change; their guardian signs off. See
-- researchConsentRequests in shared/schema.ts for why the ask and the decision are split.
DO $$ BEGIN
  CREATE TYPE "research_consent_request_status" AS ENUM ('pending', 'approved', 'denied');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS "research_consent_requests" (
  "id" serial PRIMARY KEY,
  "athlete_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "requested_granted" boolean NOT NULL,
  "note" text,
  "status" "research_consent_request_status" NOT NULL DEFAULT 'pending',
  "created_at" timestamp NOT NULL DEFAULT now(),
  "decided_at" timestamp,
  "decided_by" integer REFERENCES "users"("id") ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS "research_consent_requests_athlete_idx"
  ON "research_consent_requests" ("athlete_id");
CREATE INDEX IF NOT EXISTS "research_consent_requests_status_idx"
  ON "research_consent_requests" ("status", "created_at");
-- One pending ask at a time per athlete, while still allowing another after a decision.
CREATE UNIQUE INDEX IF NOT EXISTS "research_consent_requests_pending_idx"
  ON "research_consent_requests" ("athlete_id") WHERE "status" = 'pending';

DO $$ BEGIN
  CREATE TYPE "media_removal_request_status" AS ENUM ('open', 'approved', 'denied');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS "media_removal_requests" (
  "id" serial PRIMARY KEY,
  "athlete_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "guardian_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "source" text NOT NULL,
  "source_id" integer NOT NULL,
  "label" text NOT NULL,
  "reason" text,
  "status" "media_removal_request_status" NOT NULL DEFAULT 'open',
  "created_at" timestamp NOT NULL DEFAULT now(),
  "resolved_at" timestamp,
  "resolved_by" integer REFERENCES "users"("id") ON DELETE SET NULL,
  "resolution_note" text
);

CREATE INDEX IF NOT EXISTS "media_removal_requests_athlete_idx"
  ON "media_removal_requests" ("athlete_id");
CREATE INDEX IF NOT EXISTS "media_removal_requests_guardian_idx"
  ON "media_removal_requests" ("guardian_id");
CREATE INDEX IF NOT EXISTS "media_removal_requests_status_idx"
  ON "media_removal_requests" ("status", "created_at");
-- Partial unique index: one OPEN request per video, while still allowing a
-- second request after an earlier one was denied.
CREATE UNIQUE INDEX IF NOT EXISTS "media_removal_requests_open_target_idx"
  ON "media_removal_requests" ("source", "source_id") WHERE "status" = 'open';

-- System health events (shared/schema.ts systemEvents) -- what the admin
-- dashboard reads to turn a badge red. Folded by fingerprint so a provider
-- outage is one row with a count rather than thousands.
DO $$ BEGIN
  CREATE TYPE "system_event_severity" AS ENUM ('warning', 'error');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS "system_events" (
  "id" serial PRIMARY KEY,
  "source" text NOT NULL,
  "severity" "system_event_severity" NOT NULL,
  "message" text NOT NULL,
  "detail" text,
  "fingerprint" text NOT NULL,
  "count" integer NOT NULL DEFAULT 1,
  "first_seen_at" timestamp NOT NULL DEFAULT now(),
  "last_seen_at" timestamp NOT NULL DEFAULT now(),
  "cleared_at" timestamp
);

CREATE UNIQUE INDEX IF NOT EXISTS "system_events_fingerprint_idx"
  ON "system_events" ("fingerprint");
CREATE INDEX IF NOT EXISTS "system_events_recent_idx"
  ON "system_events" ("last_seen_at");
CREATE INDEX IF NOT EXISTS "system_events_source_idx"
  ON "system_events" ("source", "last_seen_at");

-- Scheduled job runs (shared/schema.ts jobRuns) -- one row per attempt of
-- each nightly sweep, so "did the retention purge run last night" has an
-- answer that outlives the log stream.
DO $$ BEGIN
  CREATE TYPE "job_run_outcome" AS ENUM ('ran', 'failed', 'skipped_locked', 'skipped_unavailable');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS "job_runs" (
  "id" serial PRIMARY KEY,
  "job_name" text NOT NULL,
  "outcome" "job_run_outcome" NOT NULL,
  "started_at" timestamp NOT NULL,
  "finished_at" timestamp NOT NULL DEFAULT now(),
  "duration_ms" integer NOT NULL,
  "detail" text,
  "error" text
);

CREATE INDEX IF NOT EXISTS "job_runs_job_idx" ON "job_runs" ("job_name", "started_at");
CREATE INDEX IF NOT EXISTS "job_runs_started_idx" ON "job_runs" ("started_at");

-- Notification delivery counters (shared/schema.ts notificationDeliveryDaily).
-- Daily ratios per channel, not a per-send log: this answers "is push
-- working" without keeping a delivery record against every minor's account.
CREATE TABLE IF NOT EXISTS "notification_delivery_daily" (
  "id" serial PRIMARY KEY,
  "channel" text NOT NULL,
  "day" date NOT NULL,
  "attempted" integer NOT NULL DEFAULT 0,
  "delivered" integer NOT NULL DEFAULT 0
);

CREATE UNIQUE INDEX IF NOT EXISTS "notification_delivery_daily_channel_day_idx"
  ON "notification_delivery_daily" ("channel", "day");

-- Research data consent (opt-IN, distinct from tracking_opt_out) and the
-- canonical injury region resolved at write time.
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "research_data_consent" boolean NOT NULL DEFAULT false;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "research_data_consent_at" timestamp;
ALTER TABLE "injury_history" ADD COLUMN IF NOT EXISTS "body_region" text;

DO $$ BEGIN
  ALTER TYPE "consent_type" ADD VALUE IF NOT EXISTS 'research_data_use';
EXCEPTION WHEN undefined_object THEN NULL; END $$;

-- One row per dataset extract generated (shared/schema.ts researchExports).
CREATE TABLE IF NOT EXISTS "research_exports" (
  "id" serial PRIMARY KEY,
  "admin_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "cohort_description" text NOT NULL,
  "filters_json" text NOT NULL,
  "cohort_size" integer NOT NULL,
  "consented_count" integer NOT NULL,
  "recipient" text,
  "created_at" timestamp NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "research_exports_admin_idx"
  ON "research_exports" ("admin_id", "created_at");
CREATE INDEX IF NOT EXISTS "research_exports_created_idx"
  ON "research_exports" ("created_at");

-- Knowledge source documents and their extracted passages
-- (shared/schema.ts knowledgeSources / knowledgePassages).
DO $$ BEGIN
  CREATE TYPE "knowledge_source_status" AS ENUM ('extracting', 'ready', 'failed', 'needs_vision', 'transcribing');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS "knowledge_sources" (
  "id" serial PRIMARY KEY,
  "uploaded_by_user_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "title" text NOT NULL,
  "citation" text,
  "file_path" text,
  "file_hash" text NOT NULL,
  "page_count" integer,
  "status" "knowledge_source_status" NOT NULL DEFAULT 'extracting',
  "status_detail" text,
  "domains" text[] NOT NULL DEFAULT '{}',
  "created_at" timestamp NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS "knowledge_sources_hash_idx"
  ON "knowledge_sources" ("file_hash");
CREATE INDEX IF NOT EXISTS "knowledge_sources_uploader_idx"
  ON "knowledge_sources" ("uploaded_by_user_id");

CREATE TABLE IF NOT EXISTS "knowledge_passages" (
  "id" serial PRIMARY KEY,
  "source_id" integer NOT NULL REFERENCES "knowledge_sources"("id") ON DELETE CASCADE,
  "ordinal" integer NOT NULL,
  "page_number" integer NOT NULL,
  "end_page_number" integer NOT NULL,
  "text" text NOT NULL,
  "from_vision" boolean NOT NULL DEFAULT false,
  "created_at" timestamp NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "knowledge_passages_source_idx"
  ON "knowledge_passages" ("source_id", "ordinal");

-- Full-text search over passages. A generated column rather than a trigger:
-- Postgres keeps it in step with the text automatically, so a passage can
-- never be searchable as something it no longer says.
ALTER TABLE "knowledge_passages"
  ADD COLUMN IF NOT EXISTS "search_vector" tsvector
  GENERATED ALWAYS AS (to_tsvector('english', "text")) STORED;

CREATE INDEX IF NOT EXISTS "knowledge_passages_search_idx"
  ON "knowledge_passages" USING GIN ("search_vector");

-- Conflicts found between two passages, or between a passage and a taught
-- entry (shared/schema.ts knowledgeConflicts).
DO $$ BEGIN
  CREATE TYPE "knowledge_conflict_status" AS ENUM (
    'open', 'prefer_new', 'prefer_existing', 'scoped', 'dismissed'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS "knowledge_conflicts" (
  "id" serial PRIMARY KEY,
  "passage_id" integer NOT NULL REFERENCES "knowledge_passages"("id") ON DELETE CASCADE,
  "other_passage_id" integer REFERENCES "knowledge_passages"("id") ON DELETE CASCADE,
  "summary" text NOT NULL,
  "status" "knowledge_conflict_status" NOT NULL DEFAULT 'open',
  "resolution_reason" text,
  "scope_json" text,
  "fingerprint" text NOT NULL,
  "resolved_by_user_id" integer REFERENCES "users"("id") ON DELETE SET NULL,
  "resolved_at" timestamp,
  "created_at" timestamp NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS "knowledge_conflicts_fingerprint_idx"
  ON "knowledge_conflicts" ("fingerprint");
CREATE INDEX IF NOT EXISTS "knowledge_conflicts_status_idx"
  ON "knowledge_conflicts" ("status", "created_at");

-- The research mirror: the anonymous population an extract is built from.
-- No foreign key to users anywhere in these three tables, on purpose. The
-- link runs the other way, from users.research_subject_id, so an account
-- deletion cannot cascade into the mirror and a subject row cannot be
-- resolved by joining from this side.
-- Added after the enum's first deploy, so it needs its own ADD VALUE rather
-- than only appearing in the CREATE TYPE above.
ALTER TYPE "knowledge_source_status" ADD VALUE IF NOT EXISTS 'transcribing';

ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "research_subject_id" uuid;

-- How each person wants to be written to. Null on both means the default,
-- which is exactly the behaviour every reader had before these existed.
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "answer_register" text;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "answer_length" text;

CREATE TABLE IF NOT EXISTS "research_subjects" (
  "subject_id" uuid PRIMARY KEY,
  "age" integer,
  "gender" text,
  "sport" text,
  "position" text,
  "height_in" integer,
  "body_weight_lbs" real,
  "season_phase" text,
  "forty_yard_dash" real,
  "vertical_jump_in" real,
  "broad_jump_in" real,
  "pro_agility_seconds" real,
  "bench_max_lbs" real,
  "squat_max_lbs" real,
  "deadlift_max_lbs" real,
  "is_minor" boolean NOT NULL DEFAULT false,
  "account_created_week" date,
  "synced_at" timestamp NOT NULL DEFAULT now(),
  "retained_after_deletion" boolean NOT NULL DEFAULT false
);

-- For an installation whose research_subjects predates the column. Default
-- false is the safe direction: an existing row is only ever retained by a
-- deletion that happens after this ships, never retroactively.
ALTER TABLE "research_subjects"
  ADD COLUMN IF NOT EXISTS "retained_after_deletion" boolean NOT NULL DEFAULT false;

CREATE INDEX IF NOT EXISTS "research_subjects_sport_idx"
  ON "research_subjects" ("sport");
CREATE INDEX IF NOT EXISTS "research_subjects_gender_age_idx"
  ON "research_subjects" ("gender", "age");

CREATE TABLE IF NOT EXISTS "research_subject_sets" (
  "id" serial PRIMARY KEY,
  "subject_id" uuid NOT NULL,
  "week" date NOT NULL,
  "exercise_name" text,
  "peak_velocity_mps" real,
  "mean_velocity_mps" real,
  "rom_cm" real,
  "peak_power_watts" real,
  "jump_height_cm" real,
  "kb_swing_peak_speed_mps" real,
  "med_ball_peak_speed_mps" real,
  "horizontal_load_avg_speed_yards_per_sec" real,
  "trust_score_pct" integer
);

CREATE INDEX IF NOT EXISTS "research_subject_sets_subject_idx"
  ON "research_subject_sets" ("subject_id", "week");
CREATE INDEX IF NOT EXISTS "research_subject_sets_exercise_idx"
  ON "research_subject_sets" ("exercise_name");

CREATE TABLE IF NOT EXISTS "research_subject_injuries" (
  "id" serial PRIMARY KEY,
  "subject_id" uuid NOT NULL,
  "region" text NOT NULL,
  "side" text,
  "resolved" boolean,
  "week" date
);

CREATE INDEX IF NOT EXISTS "research_subject_injuries_subject_idx"
  ON "research_subject_injuries" ("subject_id");
CREATE INDEX IF NOT EXISTS "research_subject_injuries_region_idx"
  ON "research_subject_injuries" ("region");

-- What every Claude call costs, rolled up by day, feature and model. Tokens
-- rather than dollars: prices change, and a stored figure computed under an
-- old rate reads as authoritative while being wrong.
CREATE TABLE IF NOT EXISTS "ai_usage_daily" (
  "id" serial PRIMARY KEY,
  "day" date NOT NULL,
  "feature" text NOT NULL,
  "model" text NOT NULL,
  "calls" integer NOT NULL DEFAULT 0,
  "input_tokens" bigint NOT NULL DEFAULT 0,
  "output_tokens" bigint NOT NULL DEFAULT 0,
  "cache_read_tokens" bigint NOT NULL DEFAULT 0,
  "cache_write_tokens" bigint NOT NULL DEFAULT 0
);

CREATE UNIQUE INDEX IF NOT EXISTS "ai_usage_daily_day_feature_model_idx"
  ON "ai_usage_daily" ("day", "feature", "model");
CREATE INDEX IF NOT EXISTS "ai_usage_daily_day_idx"
  ON "ai_usage_daily" ("day");

-- Population norms, rebuilt wholesale each night. Nothing references this
-- table and nothing here is durable, which is what lets an athlete move
-- cohorts on their birthday with no migration.
CREATE TABLE IF NOT EXISTS "cohort_norms" (
  "id" serial PRIMARY KEY,
  "sport" text,
  "position" text,
  "age_band" text,
  "gender" text,
  "metric" text NOT NULL,
  "unit" text NOT NULL,
  "n" integer NOT NULL,
  "p10" real NOT NULL,
  "p25" real NOT NULL,
  "p50" real NOT NULL,
  "p75" real NOT NULL,
  "p90" real NOT NULL,
  "computed_at" timestamp NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "cohort_norms_lookup_idx"
  ON "cohort_norms" ("sport", "position", "age_band", "gender");

-- Transcription checkpointing, so a redeploy mid-run resumes instead of
-- re-reading and re-paying for every page before the failure.
-- Free text, read by a person. What Forge may do with this source.
ALTER TABLE "knowledge_sources" ADD COLUMN IF NOT EXISTS "licence_note" text;
-- Counsel 2026-10-03: only a source Forge holds a licence for may feed paid derived content.
ALTER TABLE "knowledge_sources" ADD COLUMN IF NOT EXISTS "derived_content_licensed" boolean NOT NULL DEFAULT false;

ALTER TABLE "knowledge_sources" ADD COLUMN IF NOT EXISTS "transcribed_through_page" integer;
ALTER TABLE "knowledge_sources" ADD COLUMN IF NOT EXISTS "transcribe_heartbeat_at" timestamp;

-- Progress on whichever long job is running: filing passages, or reading
-- pages. Counts rather than a percentage, so the screen can say
-- "1,240 of 1,800".
ALTER TABLE "knowledge_sources" ADD COLUMN IF NOT EXISTS "progress_done" integer;
ALTER TABLE "knowledge_sources" ADD COLUMN IF NOT EXISTS "progress_total" integer;
ALTER TABLE "knowledge_sources" ADD COLUMN IF NOT EXISTS "transcribe_from_page" integer;
ALTER TABLE "knowledge_sources" ADD COLUMN IF NOT EXISTS "transcribe_to_page" integer;

-- What each aggregate-data query asked, why, and who it was for. The log was a bare
-- (who, when) pair, which cannot answer "why did we pull this" months later.
ALTER TABLE "aggregate_data_access_log" ADD COLUMN IF NOT EXISTS "query_text" text;
ALTER TABLE "aggregate_data_access_log" ADD COLUMN IF NOT EXISTS "purpose" text;
ALTER TABLE "aggregate_data_access_log" ADD COLUMN IF NOT EXISTS "requested_for" text;
ALTER TABLE "aggregate_data_access_log" ADD COLUMN IF NOT EXISTS "matched_athlete_ids" integer[];

-- An admin clears a problem report by hand; nothing ages one out. Kept, not deleted, so a
-- cleared report is still findable.
ALTER TABLE "problem_reports" ADD COLUMN IF NOT EXISTS "resolved_at" timestamp;
ALTER TABLE "problem_reports" ADD COLUMN IF NOT EXISTS "resolved_by" integer REFERENCES "users"("id") ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS "problem_reports_resolved_idx" ON "problem_reports" ("resolved_at");

-- Per-passage subject tags. Retrieval falls back to the source's domains
-- where this is empty, so passages ingested before it existed keep working.
ALTER TABLE "knowledge_passages" ADD COLUMN IF NOT EXISTS "topics" text[] NOT NULL DEFAULT '{}';
CREATE INDEX IF NOT EXISTS "knowledge_passages_topics_idx"
  ON "knowledge_passages" USING GIN ("topics");

-- ---------------------------------------------------------------------------
-- Pounds for everyone, once.
--
-- Scott, 2026-09-09: make lbs the default for every athlete in the app.
--
-- The column has defaulted to 'lbs' since it was added, but accounts created
-- before that, or seeded, hold 'kg', and until this deploy there was no screen
-- anywhere in the app that could write the field. So an account on kilograms
-- had no way off it, and the workout screen seeded every exercise AND the
-- page-wide volume total from that same stuck value.
--
-- ONE TIME, and the marker table is what makes that true. This is the one
-- statement in this script that overwrites a value a person could have chosen
-- deliberately, and there is now a toggle beside the volume total that writes
-- exactly this field -- so an unguarded version would quietly undo that choice
-- on the next deploy, every deploy, and the toggle would look broken rather
-- than overridden. The marker is a general mechanism: a backfill that must not
-- repeat inserts its own key here and tests for it first.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS "applied_backfills" (
  "key" text PRIMARY KEY,
  "applied_at" timestamp NOT NULL DEFAULT now()
);

-- Optimistic concurrency for a workout day's save. See workoutLogs.revision in
-- shared/schema.ts: a save replaces the day's rows wholesale, so a client saving
-- from a stale snapshot silently destroyed newer data.
ALTER TABLE "workout_logs" ADD COLUMN IF NOT EXISTS "revision" integer NOT NULL DEFAULT 0;

-- THE FAMILY PLAN IS GONE, AND NOBODY LOSES ACCESS OVER IT.
--
-- Family never changed what one member could do; it resolved to exactly the same entitlements as
-- AI Coach + Video and only changed how many profiles one payment covered. With the tier removed
-- from the code, an account still stored on it would fall through to no entitlements at all --
-- silently, since the lookup returns undefined and the caller reads that as "no plan". So every
-- such account moves to the tier it already behaved as.
--
-- The family_groups table and users.family_group_id are deliberately NOT dropped. This file is
-- additive-only by design: a DROP here runs on every deploy against real data, and there is
-- nothing to gain from destroying rows that no code reads any more. They sit unused.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "applied_backfills" WHERE "key" = 'retire_family_plan_2026_09_11') THEN
    UPDATE "users" SET "free_agent_tier" = 'ai_coach_video' WHERE "free_agent_tier" = 'family';
    INSERT INTO "applied_backfills" ("key") VALUES ('retire_family_plan_2026_09_11');
  END IF;
END $$;

-- THE BETA ENDED 2026-10-11: every account that existed is flipped off beta ONCE. The default
-- half (ALTER COLUMN ... SET DEFAULT false) is up beside the column; this half has to sit below
-- the applied_backfills CREATE above, which it reads.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "applied_backfills" WHERE "key" = 'beta_ended_2026_10_11') THEN
    UPDATE "users" SET "is_beta_account" = false WHERE "is_beta_account" = true;
    INSERT INTO "applied_backfills" ("key") VALUES ('beta_ended_2026_10_11');
  END IF;
END $$;

-- 2026-11-13: an admin posts and unposts their own programs (programs.is_published). Existing
-- programs stay posted, except the three Scott named as his own the day he asked for the switch
-- ("Kim's workout, lower body camera, upper body camera"), which are unposted ONCE here so they
-- stop showing to the public on the deploy rather than on the next app build. After this he
-- flips the switch himself and a deploy never undoes it.
ALTER TABLE "programs" ADD COLUMN IF NOT EXISTS "is_published" boolean NOT NULL DEFAULT true;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "applied_backfills" WHERE "key" = 'unpost_admins_own_programs_2026_11_13') THEN
    UPDATE "programs" p SET "is_published" = false
      FROM "users" u
     WHERE u."id" = p."coach_id" AND u."role" = 'admin'
       AND (p."name" ILIKE '%kim%' OR p."name" ILIKE '%lower body camera%' OR p."name" ILIKE '%upper body camera%');
    INSERT INTO "applied_backfills" ("key") VALUES ('unpost_admins_own_programs_2026_11_13');
  END IF;
END $$;

-- A parent/guardian's own consent for an under-13 athlete, logged when they
-- claim their linked account (see storage.claimGuardianInvite). Under-13
-- athletes can self-register now, so the only consent behind such an account
-- is no longer always a coach's attestation.
DO $$ BEGIN
  ALTER TYPE "consent_type" ADD VALUE IF NOT EXISTS 'guardian_coppa_consent';
EXCEPTION WHEN undefined_object THEN NULL; END $$;

-- A card transaction on an account tied to a minor athlete, recorded as corroborating evidence of
-- verifiable parental consent (see shared/schema.ts's own comment on the value). Corroborating
-- rather than a substitute: the consent is still the guardian's signature at claim time.
DO $$ BEGIN
  ALTER TYPE "consent_type" ADD VALUE IF NOT EXISTS 'guardian_payment_verification';
EXCEPTION WHEN undefined_object THEN NULL; END $$;

-- A guardian accepting the privacy policy was being logged as 'terms_of_service' -- the right
-- acceptance recorded under the wrong name, so counting consents by type could not tell the
-- signup clickwrap from the privacy policy. Existing rows keep their type; their documentText
-- already says which document it was, and rewriting a consent log to tidy a report is not a
-- trade worth making.
DO $$ BEGIN
  ALTER TYPE "consent_type" ADD VALUE IF NOT EXISTS 'privacy_policy';
EXCEPTION WHEN undefined_object THEN NULL; END $$;

-- THE ANVIL'S OWN AGREEMENT (shared/schema.ts consentTypeEnum, shared/anvil-agreement.ts).
--
-- A pgEnum value added in shared/schema.ts does NOTHING to a database that already has the type:
-- CREATE TYPE is skipped and the value has to be added here by name. This was missed on
-- 2026-11-07 and the first attempt to accept the agreement against the integration harness
-- failed with "invalid input value for enum consent_type: anvil_check" -- which on production
-- would have been a 500 the first time anybody ticked the box, on the one write that has to
-- succeed before the check can be taken at all.
DO $$ BEGIN
  ALTER TYPE "consent_type" ADD VALUE IF NOT EXISTS 'anvil_check';
EXCEPTION WHEN undefined_object THEN NULL; END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "applied_backfills" WHERE "key" = 'weight_unit_lbs_default_2026_09_09') THEN
    UPDATE "users" SET "preferred_weight_unit" = 'lbs' WHERE "preferred_weight_unit" <> 'lbs';
    INSERT INTO "applied_backfills" ("key") VALUES ('weight_unit_lbs_default_2026_09_09');
  END IF;
END $$;

-- Erase every stored phone number.
--
-- users.phone was collected at signup and read by nothing. There is no SMS
-- sender in this codebase -- no Twilio, no sendSms -- so the column existed
-- only to feed a notification channel that was never built, and the field
-- has now been taken off the signup form and out of both write paths.
--
-- Unlike the two backfills above, this one DESTROYS data, and deliberately.
-- An unused phone number is not harmless storage: it is a direct identifier
-- for a population that is roughly three in five minors, sitting in a
-- database whose whole exposure question is what a leaked dump would say
-- about those children. The cheapest way to stop a column leaking is to not
-- have anything in it.
--
-- The column itself stays. This file is additive-only by policy, because it
-- runs against production on every deploy and a DROP here would be
-- unrecoverable if it were ever wrong. An empty column costs nothing, and if
-- SMS is ever genuinely built the collection path is a small amount of code
-- to restore -- with fresh consent, which is the right way round anyway.
-- ---------- External waivers: a school's own signed forms, uploaded here ----------
-- Forge's clickwrap documents stay exactly as they are and remain the fallback for anyone with
-- nothing to upload. See shared/schema.ts's externalWaivers comment for what accepting one of
-- these does and does not do -- in short, it is evidence that a document exists and was seen,
-- not a transfer of the school's protection onto Forge.
DO $$ BEGIN
  CREATE TYPE "external_waiver_kind" AS ENUM (
    'participation_waiver', 'medical_clearance', 'emergency_authorization',
    'photo_media_release', 'other'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE "external_waiver_status" AS ENUM (
    'pending_review', 'accepted', 'rejected', 'expired'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- A coach's own credentials ride the same table: same file/issuer/expiry/review mechanics, a
-- different question (fit to supervise children, not cleared to participate). Added as their own
-- enum values rather than 'other' with a note, so a checklist can ask for them by name.
DO $$ BEGIN
  ALTER TYPE "external_waiver_kind" ADD VALUE IF NOT EXISTS 'coaching_certification';
EXCEPTION WHEN undefined_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TYPE "external_waiver_kind" ADD VALUE IF NOT EXISTS 'background_check';
EXCEPTION WHEN undefined_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TYPE "external_waiver_kind" ADD VALUE IF NOT EXISTS 'cpr_first_aid';
EXCEPTION WHEN undefined_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TYPE "external_waiver_kind" ADD VALUE IF NOT EXISTS 'liability_insurance';
EXCEPTION WHEN undefined_object THEN NULL; END $$;

-- Forge's own signed Service Agreement with a school or club, filed like the school's own
-- paperwork. It replaced a clickwrap that asked an org coach to accept a document whose first
-- line told them not to treat it as binding.
DO $$ BEGIN
  ALTER TYPE "external_waiver_kind" ADD VALUE IF NOT EXISTS 'institutional_agreement';
EXCEPTION WHEN undefined_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS "external_waivers" (
  "id" serial PRIMARY KEY,
  "athlete_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "uploaded_by_user_id" integer NOT NULL REFERENCES "users"("id") ON DELETE SET NULL,
  "kind" external_waiver_kind NOT NULL,
  "issuing_organization" text,
  "file_url" text NOT NULL,
  "original_filename" text,
  "mime_type" text,
  "size_bytes" integer,
  "signed_on" text,
  "expires_on" text,
  "review_status" external_waiver_status NOT NULL DEFAULT 'pending_review',
  "reviewed_by_user_id" integer REFERENCES "users"("id") ON DELETE SET NULL,
  "reviewed_at" timestamp,
  "review_note" text,
  "created_at" timestamp NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "external_waivers_athlete_idx"
  ON "external_waivers" ("athlete_id", "created_at");
CREATE INDEX IF NOT EXISTS "external_waivers_status_idx"
  ON "external_waivers" ("review_status", "created_at");

-- The file exists only while a decision is pending. On accept or reject it is deleted from disk
-- and file_purged_at is stamped -- see shared/schema.ts for why an accepted document is
-- unreachable by everyone rather than merely hidden from the admin screen. ai_verdict is what
-- the model read off the page, and once the file is gone it IS the record.
ALTER TABLE "external_waivers" ADD COLUMN IF NOT EXISTS "review_source" text;
ALTER TABLE "external_waivers" ADD COLUMN IF NOT EXISTS "ai_verdict" json;
ALTER TABLE "external_waivers" ADD COLUMN IF NOT EXISTS "file_purged_at" timestamp;

-- The file is kept forever and nobody can browse it. An admin cannot list accepted documents;
-- to open one they name the athlete, name the document and say why, and that grant serves the
-- bytes exactly once. Not a signed media URL -- those are shareable and reusable for their whole
-- lifetime, which is the wrong property here. See shared/schema.ts.
CREATE TABLE IF NOT EXISTS "external_waiver_view_grants" (
  "id" serial PRIMARY KEY,
  "waiver_id" integer NOT NULL REFERENCES "external_waivers"("id") ON DELETE CASCADE,
  "admin_user_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "token_hash" text NOT NULL UNIQUE,
  "reason" text NOT NULL,
  "expires_at" timestamp NOT NULL,
  "used_at" timestamp,
  "ip_address" text,
  "created_at" timestamp NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "external_waiver_view_grants_waiver_idx"
  ON "external_waiver_view_grants" ("waiver_id", "created_at");
CREATE INDEX IF NOT EXISTS "external_waiver_view_grants_admin_idx"
  ON "external_waiver_view_grants" ("admin_user_id", "created_at");

-- What the school SAID they expect to have, typed in at signup; the roster is what they HAVE,
-- and billing uses the larger of the two (storage.getBilledAthleteCountForCoach). Null means
-- never stated. See shared/schema.ts.
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "planned_athlete_count" integer;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "plan_paused_at" timestamp;
-- Last known answer to "has this program's roster earned Full Personalization" (2026-11-18), so a
-- crossing of the 50-athlete line is announced once. Null until first checked.
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "full_personalization_earned" boolean;
-- The rest of a program's personalization, one record (shared/brand-extras.ts, 2026-11-19).
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "brand_extras" json;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "program_welcome_seen_at" timestamp;
-- An athlete's choice of Forge's standard look over their program's (2026-11-20).
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "use_standard_look" boolean NOT NULL DEFAULT false;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "recap_last_sent_on" date;
-- Answers to a program's own check-in questions, kept apart from wellness_checkins so the
-- readiness score never reads them (shared/schema.ts, 2026-11-19).
CREATE TABLE IF NOT EXISTS "program_checkin_answers" (
  "id" serial PRIMARY KEY,
  "athlete_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "date" date NOT NULL,
  "question_id" text NOT NULL,
  "question_text" text NOT NULL,
  "value" text NOT NULL,
  "created_at" timestamp NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS "program_checkin_answers_athlete_date_question_idx"
  ON "program_checkin_answers" ("athlete_id", "date", "question_id");
-- A program's own demonstration video on a Forge exercise (shared/schema.ts, 2026-11-19).
CREATE TABLE IF NOT EXISTS "program_exercise_videos" (
  "id" serial PRIMARY KEY,
  "coach_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "exercise_id" integer NOT NULL REFERENCES "exercises"("id") ON DELETE CASCADE,
  "video_url" text NOT NULL,
  "created_at" timestamp NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS "program_exercise_videos_coach_exercise_idx"
  ON "program_exercise_videos" ("coach_id", "exercise_id");

-- The evidentiary record of an Institutional Service Agreement signed IN THE APP: who signed,
-- the sha256 of the exact text they were shown, when, and from where. Insert-only, like
-- consent_records. waiver_id points at the generated signed PDF filed as an accepted
-- external_waivers row -- nullable and SET NULL, because the evidence of a signature must not
-- disappear with the file row. See shared/schema.ts.
CREATE TABLE IF NOT EXISTS "institutional_agreement_signatures" (
  "id" serial PRIMARY KEY,
  "coach_user_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "waiver_id" integer REFERENCES "external_waivers"("id") ON DELETE SET NULL,
  "institution_name" text NOT NULL,
  "address" text NOT NULL,
  "signer_name" text NOT NULL,
  "signer_title" text NOT NULL,
  "notice_email" text NOT NULL,
  "typed_signature" text NOT NULL,
  "agreement_hash" text NOT NULL,
  "forge_signer_name" text NOT NULL,
  "forge_signer_title" text NOT NULL,
  "ip_address" text,
  "user_agent" text,
  "signed_at" timestamp NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "institutional_agreement_signatures_coach_idx"
  ON "institutional_agreement_signatures" ("coach_user_id", "signed_at");

-- 2026-09-20: how a deferred clip reached its set, and the clips that never did.
ALTER TABLE "workout_set_entries" ADD COLUMN IF NOT EXISTS "video_attach_reason" text;
CREATE TABLE IF NOT EXISTS "unattached_video_uploads" (
  "id" serial PRIMARY KEY,
  "athlete_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "video_url" text NOT NULL,
  "label" text,
  "assignment_id" integer,
  "program_day_id" integer,
  "date" text,
  "program_exercise_id" integer,
  "set_number" integer,
  "cause" text NOT NULL,
  "attach_reason" text,
  "created_at" timestamp NOT NULL DEFAULT now(),
  "resolved_at" timestamp,
  "resolved_how" text
);
CREATE INDEX IF NOT EXISTS "unattached_video_uploads_athlete_open_idx"
  ON "unattached_video_uploads" ("athlete_id") WHERE "resolved_at" IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS "unattached_video_uploads_video_url_idx"
  ON "unattached_video_uploads" ("video_url");

-- 2026-09-20: saved video reviews (Phase 2 of docs/video-review-plan.md).
--
-- A review is the clip reference(s) plus a timed event log; playback re-renders it. That is why
-- there is no video column here and no transcode step anywhere: the whole review is kilobytes.
--
-- purged_at rather than a delete: when the retention cap takes the clip, the coach's notes are
-- still a record of what they said about the lift, and coaching outlives the footage.
CREATE TABLE IF NOT EXISTS "video_reviews" (
  "id" serial PRIMARY KEY,
  "coach_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "athlete_id" integer REFERENCES "users"("id") ON DELETE CASCADE,
  "title" text NOT NULL,
  "left_clip" json NOT NULL,
  "right_clip" json,
  "sync_l" real NOT NULL DEFAULT 0,
  "sync_r" real NOT NULL DEFAULT 0,
  "mode" text NOT NULL DEFAULT 'split',
  "overlay_settings" json,
  "shared_with_athlete_at" timestamp,
  "purged_at" timestamp,
  "created_at" timestamp NOT NULL DEFAULT now(),
  "updated_at" timestamp NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "video_reviews_coach_idx" ON "video_reviews" ("coach_id");
-- Extra matched moments from the compare tool (2026-12-23): [{l, r}, ...] or null.
ALTER TABLE "video_reviews" ADD COLUMN IF NOT EXISTS "sync_points" json;
CREATE INDEX IF NOT EXISTS "video_reviews_athlete_shared_idx"
  ON "video_reviews" ("athlete_id", "shared_with_athlete_at");

-- t is real, not integer: frame-step lands on 1/30ths of a second, and rounding a drawing to
-- the nearest second puts it over the wrong frame of a lift that lasts two.
CREATE TABLE IF NOT EXISTS "video_review_events" (
  "id" serial PRIMARY KEY,
  "review_id" integer NOT NULL REFERENCES "video_reviews"("id") ON DELETE CASCADE,
  "t" real NOT NULL,
  "kind" text NOT NULL,
  "payload" json NOT NULL,
  "side" text NOT NULL DEFAULT 'left',
  "hold_seconds" real,
  "created_at" timestamp NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "video_review_events_review_time_idx"
  ON "video_review_events" ("review_id", "t");

-- 2026-09-21: an athlete asking their coach to look at one clip (Phase 4b).
--
-- The partial unique index is the rule, not a nicety: one OPEN request per set. Two taps on a
-- slow connection are the same ask, and a queue showing the same clip three times is one a
-- coach stops reading. Partial so a set can be asked about again after the first ask is
-- answered, which is a genuinely new request.
CREATE TABLE IF NOT EXISTS "video_review_requests" (
  "id" serial PRIMARY KEY,
  "athlete_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "coach_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "set_id" integer NOT NULL REFERENCES "workout_set_entries"("id") ON DELETE CASCADE,
  "note" text,
  "created_at" timestamp NOT NULL DEFAULT now(),
  "resolved_at" timestamp,
  "review_id" integer REFERENCES "video_reviews"("id") ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS "video_review_requests_coach_open_idx"
  ON "video_review_requests" ("coach_id", "created_at");
CREATE INDEX IF NOT EXISTS "video_review_requests_athlete_idx"
  ON "video_review_requests" ("athlete_id");
CREATE UNIQUE INDEX IF NOT EXISTS "video_review_requests_one_open_per_set_idx"
  ON "video_review_requests" ("set_id") WHERE "resolved_at" IS NULL;

-- 2026-09-21: the coach's reference library (Phase 4).
--
-- A reference taken from an athlete's clip COPIES the file. Pointing at theirs would either
-- break when their retention cap purged it, or keep their footage alive after they asked for it
-- to go. source_athlete_id is provenance, not a link.
CREATE TABLE IF NOT EXISTS "reference_clips" (
  "id" serial PRIMARY KEY,
  "coach_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "title" text NOT NULL,
  "movement" text,
  "video_url" text NOT NULL,
  "source" text NOT NULL DEFAULT 'uploaded',
  "source_athlete_id" integer REFERENCES "users"("id") ON DELETE SET NULL,
  "notes" text,
  "created_at" timestamp NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "reference_clips_coach_idx" ON "reference_clips" ("coach_id");
-- The Forge reference library (2026-12-23): model clips an admin uploads for every coach and
-- every user of the compare tool. See referenceClips.isForgeLibrary in shared/schema.ts.
ALTER TABLE "reference_clips" ADD COLUMN IF NOT EXISTS "is_forge_library" boolean NOT NULL DEFAULT false;

-- Clips filmed or imported from the Video home (2026-12-22). See ownVideoClips in shared/schema.ts.
CREATE TABLE IF NOT EXISTS "own_video_clips" (
  "id" serial PRIMARY KEY,
  "owner_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "about_athlete_id" integer REFERENCES "users"("id") ON DELETE CASCADE,
  "title" text NOT NULL,
  "video_url" text NOT NULL,
  "origin" text NOT NULL DEFAULT 'imported',
  "created_at" timestamp NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "own_video_clips_owner_idx" ON "own_video_clips" ("owner_id");
CREATE INDEX IF NOT EXISTS "own_video_clips_about_idx" ON "own_video_clips" ("about_athlete_id");
CREATE UNIQUE INDEX IF NOT EXISTS "own_video_clips_url_unique" ON "own_video_clips" ("video_url");

-- 2026-09-21: the coach's cue library (Phase 4b).
--
-- A cue dropped on a timeline copies its text into the event. The library is a source of new
-- events, never the storage for old ones -- editing a cue must not rewrite what a coach already
-- said in a review somebody has watched.
CREATE TABLE IF NOT EXISTS "coach_cues" (
  "id" serial PRIMARY KEY,
  "coach_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "kind" text NOT NULL DEFAULT 'text',
  "label" text NOT NULL,
  "body" text NOT NULL,
  "audio_url" text,
  "created_at" timestamp NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "coach_cues_coach_idx" ON "coach_cues" ("coach_id");

-- 2026-09-21: burned-in exports of a review (Phase 5).
--
-- The one place a review becomes a real video file, because a file is the only thing that can
-- leave the platform -- and therefore the one place a copy outlives every permission Forge
-- enforces. The link expires, only its hash is stored, and the row doubles as the audit record
-- (who exported whose review, when). Revoking is a column rather than a delete: "this link was
-- made and then withdrawn" is the fact somebody will need to establish later.
CREATE TABLE IF NOT EXISTS "video_review_exports" (
  "id" serial PRIMARY KEY,
  "review_id" integer NOT NULL REFERENCES "video_reviews"("id") ON DELETE CASCADE,
  "exported_by" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "athlete_id" integer REFERENCES "users"("id") ON DELETE SET NULL,
  "video_url" text NOT NULL,
  "token_hash" text NOT NULL UNIQUE,
  "expires_at" timestamp NOT NULL,
  "revoked_at" timestamp,
  "minor_at_export" boolean NOT NULL DEFAULT false,
  "created_at" timestamp NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "video_review_exports_review_idx"
  ON "video_review_exports" ("review_id");

-- 2026-09-20: voice-over on a review (Phase 3). Audio lives under STORAGE_PATH/reviews/ and
-- dies with the review rather than with the athlete's clip cap.
ALTER TABLE "video_reviews" ADD COLUMN IF NOT EXISTS "voice_over_url" text;
ALTER TABLE "video_reviews" ADD COLUMN IF NOT EXISTS "voice_over_start_at" real;

-- 2026-09-21: athlete self-review (Phase 4b).
--
-- author_id is who MADE it; coach_id stays "which coach it is filed with". Two columns because
-- those are the two questions the queries ask -- collapsing them makes a self-review either
-- invisible to the coach it was sent to, or editable by them.
--
-- Backfilled to coach_id for every existing row, which is exactly true: everything written
-- before this was a coach's own review.
ALTER TABLE "video_reviews" ADD COLUMN IF NOT EXISTS "author_id" integer
  REFERENCES "users"("id") ON DELETE CASCADE;
ALTER TABLE "video_reviews" ADD COLUMN IF NOT EXISTS "sent_to_coach_at" timestamp;
UPDATE "video_reviews" SET "author_id" = "coach_id" WHERE "author_id" IS NULL;

-- A review is shared by posting it as a comment reply, which is where the coach's drawn
-- annotation already lands. SET NULL rather than CASCADE: deleting a review should not delete
-- the conversation that referenced it.
ALTER TABLE "workout_comments" ADD COLUMN IF NOT EXISTS "video_review_id" integer
  REFERENCES "video_reviews"("id") ON DELETE SET NULL;

-- 2026-09-21: a corrective that came out of a review (Phase 4b).
--
-- On assignment_correctives, NOT on program_exercises as the plan said: a program day is shared
-- by every athlete on that program, so appending there would give the whole squad a drill
-- prescribed for one person. SET NULL so deleting a review never takes the athlete's prescribed
-- work with it.
ALTER TABLE "assignment_correctives" ADD COLUMN IF NOT EXISTS "source_review_id" integer
  REFERENCES "video_reviews"("id") ON DELETE SET NULL;

-- 2026-09-21: Forge-official exercises, and the strength score that rides on them.
--
-- An EXPLICIT flag, not "owned by an admin". Every exercise row has a coachId, admins
-- included, so inferring it would silently enrol an admin's own personal exercise into the
-- standards every athlete on the platform is measured against, with nothing to say so. Same
-- reasoning classes.is_forge_official already follows.
--
-- Backfilled from admin ownership once, because that IS what the library means by Forge
-- content today; after this they can diverge deliberately. Marked so a redeploy does not
-- re-flag an exercise an admin has since turned off.
ALTER TABLE "exercises" ADD COLUMN IF NOT EXISTS "is_forge_official" boolean NOT NULL DEFAULT false;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "applied_backfills" WHERE "key" = 'forge_official_exercises_2026_09_21') THEN
    UPDATE "exercises" SET "is_forge_official" = true
    WHERE "coach_id" IN (SELECT "id" FROM "users" WHERE "role" = 'admin');
    INSERT INTO "applied_backfills" ("key") VALUES ('forge_official_exercises_2026_09_21');
  END IF;
END $$;
CREATE INDEX IF NOT EXISTS "exercises_forge_official_idx"
  ON "exercises" ("is_forge_official") WHERE "is_forge_official";

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "applied_backfills" WHERE "key" = 'erase_unused_phone_numbers_2026_09_15') THEN
    UPDATE "users" SET "phone" = NULL WHERE "phone" IS NOT NULL;
    INSERT INTO "applied_backfills" ("key") VALUES ('erase_unused_phone_numbers_2026_09_15');
  END IF;
END $$;

-- 2026-09-28: what a person decided about one proposed demo video.
--
-- Tier B is a match nothing is wrong with that nobody has confirmed, and it is where the
-- library's remaining coverage lives. Insert-only, latest wins: a decision is what somebody
-- thought at a moment, not a setting, and keeping the superseded row keeps the training signal
-- -- an unknown word recurring in ACCEPTED titles is filler, the same word recurring in
-- REJECTED titles is a variation the library has no name for. See shared/schema.ts.
CREATE TABLE IF NOT EXISTS "exercise_video_reviews" (
  "id" serial PRIMARY KEY,
  "exercise_id" integer NOT NULL REFERENCES "exercises"("id") ON DELETE CASCADE,
  "video_id" text NOT NULL,
  "channel" text NOT NULL,
  "title" text NOT NULL,
  "duration_seconds" integer,
  "decision" text NOT NULL,
  "unknown_tokens" json,
  "reviewed_by" integer REFERENCES "users"("id") ON DELETE SET NULL,
  "reviewed_at" timestamp NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "exercise_video_reviews_pair_idx"
  ON "exercise_video_reviews" ("exercise_id", "video_id");
CREATE INDEX IF NOT EXISTS "exercise_video_reviews_channel_idx"
  ON "exercise_video_reviews" ("channel");

-- 2026-10-02: the launch email list. Addresses that asked to hear from Forge while sign-up is
-- closed, and the mailings sent to them. No link to users; an address is all a row knows.
-- See shared/schema.ts and server/email-list.ts.
CREATE TABLE IF NOT EXISTS "email_list_subscribers" (
  "id" serial PRIMARY KEY,
  "email" text NOT NULL,
  "source" text,
  "unsubscribe_token" text NOT NULL,
  "subscribed_at" timestamp NOT NULL DEFAULT now(),
  "unsubscribed_at" timestamp
);
CREATE UNIQUE INDEX IF NOT EXISTS "email_list_subscribers_email_idx"
  ON "email_list_subscribers" ("email");
CREATE UNIQUE INDEX IF NOT EXISTS "email_list_subscribers_token_idx"
  ON "email_list_subscribers" ("unsubscribe_token");
CREATE TABLE IF NOT EXISTS "email_list_campaigns" (
  "id" serial PRIMARY KEY,
  "sent_by_user_id" integer REFERENCES "users"("id") ON DELETE SET NULL,
  "subject" text NOT NULL,
  "body" text NOT NULL,
  "recipient_count" integer NOT NULL DEFAULT 0,
  "sent_count" integer NOT NULL DEFAULT 0,
  "failed_count" integer NOT NULL DEFAULT 0,
  "started_at" timestamp NOT NULL DEFAULT now(),
  "finished_at" timestamp
);
-- Added 2026-10-03 so the monthly Coaches Corner digest could share this table under its own
-- audience. That feature was deleted on 2026-10-11 and the column STAYS: the launch list's
-- own listing filters on it, and any row a digest wrote is the record that mail really left.
ALTER TABLE "email_list_campaigns" ADD COLUMN IF NOT EXISTS "audience" text NOT NULL DEFAULT 'launch_list';

-- 2026-10-29: THE OFF-SEASON HOLD. A parked roster seat: not billed, still readable by the
-- coach, and brought back by the coach alone. See coachAthletes in shared/schema.ts for why the
-- hold is a state of that row rather than a table of its own, and shared/roster-hold.ts for the
-- four separate questions a hold answers.
--
-- All three are NULLABLE WITH NO DEFAULT on purpose: every row written before today reads as
-- held_at IS NULL, which is an ordinary active seat, which is what it is. A backfill would be a
-- backfill of nothing.
--
-- held_by_coach_id is deliberately NOT a REFERENCES ... ON DELETE SET NULL. It is provenance for
-- the roster screen, and a coach leaving the staff must not quietly rewrite who held a seat --
-- nor, worse, could a cascade ever be allowed to un-hold anybody. It also keeps this out of the
-- declared-foreign-key set that server/fk-drift-job.ts compares against production, where an
-- unbacked REFERENCES written inside a CREATE TABLE IF NOT EXISTS is exactly the drift that file
-- exists to report.
ALTER TABLE "coach_athletes" ADD COLUMN IF NOT EXISTS "held_at" timestamp;
ALTER TABLE "coach_athletes" ADD COLUMN IF NOT EXISTS "held_until" date;
ALTER TABLE "coach_athletes" ADD COLUMN IF NOT EXISTS "held_by_coach_id" integer;
-- The roster screen's "on hold" section and the due-back prompt both read held rows for one
-- staff, and the billed-seat count reads the ACTIVE ones -- both are per-coach scans of a table
-- whose pair index leads with coach_id, so a partial index on the held rows alone is what keeps
-- "which of my seats are parked" from widening into the whole roster.
CREATE INDEX IF NOT EXISTS "coach_athletes_held_idx"
  ON "coach_athletes" ("coach_id") WHERE "held_at" IS NOT NULL;

-- THE ANVIL. One row per athlete per attempt, and everything in it is RAW.
--
-- The enum is created defensively because this file runs against databases that already have the
-- type: CREATE TYPE has no IF NOT EXISTS, so the DO block is the only idempotent spelling.
--
-- The window column is a LABEL, not a gate: a check taken outside its morning window is kept and
-- held out of the baseline rather than refused. A missing day is honest; a mistimed one folded
-- into an athlete's normal is not.
--
-- No derived column anywhere. The median, the lapse count, the z-scores and the weekly verdict are
-- computed on read, so a refit moves every past reading with it and nothing stored can go stale
-- against the constant that produced it -- which is the camera ledger's whole argument, applied
-- before the first row exists rather than after.
DO $$ BEGIN
  CREATE TYPE "anvil_window" AS ENUM ('in_window', 'late', 'practice');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS "anvil_checks" (
  "id" serial PRIMARY KEY,
  "athlete_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "date" date NOT NULL,
  "taken_at" timestamp NOT NULL DEFAULT now(),
  "window" "anvil_window" NOT NULL DEFAULT 'in_window',
  "trials_ms" json NOT NULL DEFAULT '[]',
  "omissions" integer NOT NULL DEFAULT 0,
  "rules_missed" integer,
  "go_trials_ms" json,
  "sequence_best" integer,
  "tap_counts" json,
  "parts_run" json NOT NULL DEFAULT '[]',
  "timer_resolution_ms" real,
  "created_at" timestamp NOT NULL DEFAULT now()
);
-- Repeated as ALTERs for the same reason every other table here repeats them: a REFERENCES clause
-- or a column written inside CREATE TABLE IF NOT EXISTS is a no-op on the one database that is
-- never fresh, which is what server/fk-drift-job.ts exists to report.
ALTER TABLE "anvil_checks" ADD COLUMN IF NOT EXISTS "taken_at" timestamp NOT NULL DEFAULT now();
ALTER TABLE "anvil_checks" ADD COLUMN IF NOT EXISTS "window" "anvil_window" NOT NULL DEFAULT 'in_window';
ALTER TABLE "anvil_checks" ADD COLUMN IF NOT EXISTS "omissions" integer NOT NULL DEFAULT 0;
ALTER TABLE "anvil_checks" ADD COLUMN IF NOT EXISTS "rules_missed" integer;
ALTER TABLE "anvil_checks" ADD COLUMN IF NOT EXISTS "go_trials_ms" json;
ALTER TABLE "anvil_checks" ADD COLUMN IF NOT EXISTS "sequence_best" integer;
ALTER TABLE "anvil_checks" ADD COLUMN IF NOT EXISTS "tap_counts" json;
ALTER TABLE "anvil_checks" ADD COLUMN IF NOT EXISTS "parts_run" json NOT NULL DEFAULT '[]';
ALTER TABLE "anvil_checks" ADD COLUMN IF NOT EXISTS "timer_resolution_ms" real;
-- Every read this table has is one athlete's own history over a date range: the rolling baseline,
-- the week, the coach's column. Never a scan across athletes.
CREATE INDEX IF NOT EXISTS "anvil_checks_athlete_date_idx"
  ON "anvil_checks" ("athlete_id", "date");

-- DATED STANDING HEIGHTS, which the Anvil's growth signal is computed from and which Forge did
-- not collect: users.height_in is one current value, so there was no series to differentiate.
-- (No backticks anywhere in this file: the whole of it is one template literal.)
--
-- real, not integer like users.height_in, because the growth module's floor is set by half-inch
-- quantization and an integer column would double it.
--
-- The UNIQUE index is what makes a second answer on one day a correction instead of a duplicate.
-- It is created separately from the table for the reason stated above: a constraint written inside
-- CREATE TABLE IF NOT EXISTS never reaches a database that already has the table, which is the
-- class server/fk-drift-job.ts reports. This table is new everywhere today, so both spellings do
-- the same thing now and only the separate one will still be true next year.
CREATE TABLE IF NOT EXISTS "athlete_heights" (
  "id" serial PRIMARY KEY,
  "athlete_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "date" date NOT NULL,
  "height_in" real NOT NULL,
  "created_at" timestamp NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "athlete_heights_athlete_idx" ON "athlete_heights" ("athlete_id");
CREATE UNIQUE INDEX IF NOT EXISTS "athlete_heights_athlete_date_unique"
  ON "athlete_heights" ("athlete_id", "date");

-- A saved demo-video dry run and the admin's per-row decisions (2026-11-10). Apply writes from
-- this, never from a fresh plan: what was reviewed is what is written. See
-- server/exercise-video-backfill.ts.
CREATE TABLE IF NOT EXISTS "exercise_video_runs" (
  "id" serial PRIMARY KEY,
  "report" json NOT NULL,
  "decisions" json NOT NULL DEFAULT '{}'::json,
  "created_at" timestamp NOT NULL DEFAULT now(),
  "applied_at" timestamp,
  "written" integer
);

-- Velocity zones (2026-11-11): a target bar speed per athlete per lift. See server/velocity-zones.ts.
CREATE TABLE IF NOT EXISTS "velocity_zones" (
  "id" serial PRIMARY KEY,
  "athlete_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "exercise_id" integer NOT NULL REFERENCES "exercises"("id") ON DELETE CASCADE,
  "low_mps" real NOT NULL,
  "high_mps" real NOT NULL,
  "goal" text,
  "note" text,
  "set_by_user_id" integer REFERENCES "users"("id") ON DELETE SET NULL,
  "updated_at" timestamp NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS "velocity_zones_athlete_exercise_idx" ON "velocity_zones" ("athlete_id", "exercise_id");

-- What people ask Hardy (2026-11-11): counts for the admin report, never the question. See server/hardy.ts.
CREATE TABLE IF NOT EXISTS "hardy_question_events" (
  "id" serial PRIMARY KEY,
  "day" date NOT NULL,
  "asker_key" text NOT NULL,
  "user_group" text NOT NULL,
  "kind" text NOT NULL,
  "words" json NOT NULL DEFAULT '[]'::json,
  "outcome" text NOT NULL
);
CREATE INDEX IF NOT EXISTS "hardy_question_events_day_idx" ON "hardy_question_events" ("day");
-- Hardy's daily limit (2026-11-12): one row per asker per server day. See server/hardy.ts.
CREATE TABLE IF NOT EXISTS "hardy_ask_days" (
  "id" serial PRIMARY KEY,
  "asker_key" text NOT NULL,
  "day" date NOT NULL,
  "asks" integer NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX IF NOT EXISTS "hardy_ask_days_asker_day_unique" ON "hardy_ask_days" ("asker_key", "day");
CREATE TABLE IF NOT EXISTS "feature_usage_daily" (
  "id" serial PRIMARY KEY,
  "day" date NOT NULL,
  "kind" text NOT NULL,
  "feature" text NOT NULL,
  "user_group" text NOT NULL,
  "platform" text NOT NULL,
  "uses" integer NOT NULL DEFAULT 0,
  "refused" integer NOT NULL DEFAULT 0,
  "failed" integer NOT NULL DEFAULT 0,
  "people" integer NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX IF NOT EXISTS "feature_usage_daily_unique" ON "feature_usage_daily" ("day", "kind", "feature", "user_group", "platform");
CREATE TABLE IF NOT EXISTS "feature_usage_seen" (
  "day" date NOT NULL,
  "kind" text NOT NULL,
  "feature" text NOT NULL,
  "user_group" text NOT NULL,
  "person_key" text NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS "feature_usage_seen_unique" ON "feature_usage_seen" ("day", "kind", "feature", "user_group", "person_key");
CREATE TABLE IF NOT EXISTS "feature_usage_paths" (
  "id" serial PRIMARY KEY,
  "day" date NOT NULL,
  "kind" text NOT NULL,
  "page" text NOT NULL,
  "other" text NOT NULL,
  "uses" integer NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX IF NOT EXISTS "feature_usage_paths_unique" ON "feature_usage_paths" ("day", "kind", "page", "other");
CREATE TABLE IF NOT EXISTS "feature_first_seen" (
  "kind" text NOT NULL,
  "feature" text NOT NULL,
  "first_seen" date NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS "feature_first_seen_unique" ON "feature_first_seen" ("kind", "feature");

-- What each account's AI calls cost this month, for the monthly ceiling (server/ai-monthly-cap.ts).
CREATE TABLE IF NOT EXISTS "ai_account_spend_monthly" (
  "user_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "month" text NOT NULL,
  "usd_micro" bigint NOT NULL DEFAULT 0,
  "calls" integer NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX IF NOT EXISTS "ai_account_spend_monthly_user_month_unique" ON "ai_account_spend_monthly" ("user_id", "month");

-- ---- DEVICE INTEGRATIONS (2026-11-21) ----
-- Force plates and velocity devices a coach connects, and a CSV upload for the rest. See
-- server/device-integrations.ts. Credentials are encrypted by the app (field-encryption.ts);
-- every number on a reading is derived from "raw" on read and never stored.
CREATE TABLE IF NOT EXISTS "device_connections" (
  "id" serial PRIMARY KEY,
  "coach_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "vendor" text NOT NULL,
  "credentials" text NOT NULL,
  "status" text NOT NULL DEFAULT 'active',
  "sync_cursor" text,
  "last_synced_at" timestamp,
  "last_error" text,
  "created_by_user_id" integer REFERENCES "users"("id") ON DELETE SET NULL,
  "created_at" timestamp NOT NULL DEFAULT now(),
  "updated_at" timestamp NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS "device_connections_coach_vendor_unique" ON "device_connections" ("coach_id", "vendor");
CREATE TABLE IF NOT EXISTS "device_athlete_links" (
  "id" serial PRIMARY KEY,
  "connection_id" integer NOT NULL REFERENCES "device_connections"("id") ON DELETE CASCADE,
  "vendor_athlete_id" text NOT NULL,
  "vendor_athlete_name" text,
  "athlete_id" integer REFERENCES "users"("id") ON DELETE CASCADE,
  "matched_by" text,
  "updated_at" timestamp NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS "device_athlete_links_connection_vendor_athlete_unique" ON "device_athlete_links" ("connection_id", "vendor_athlete_id");
CREATE INDEX IF NOT EXISTS "device_athlete_links_athlete_id_idx" ON "device_athlete_links" ("athlete_id");
CREATE TABLE IF NOT EXISTS "device_readings" (
  "id" serial PRIMARY KEY,
  "athlete_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "coach_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "connection_id" integer REFERENCES "device_connections"("id") ON DELETE SET NULL,
  "vendor" text NOT NULL,
  "vendor_reading_id" text NOT NULL,
  "recorded_at" timestamp NOT NULL,
  "metric_kind" text NOT NULL,
  "exercise_name" text,
  "raw" json NOT NULL,
  "created_at" timestamp NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS "device_readings_coach_vendor_reading_unique" ON "device_readings" ("coach_id", "vendor", "vendor_reading_id");
CREATE INDEX IF NOT EXISTS "device_readings_athlete_recorded_idx" ON "device_readings" ("athlete_id", "recorded_at");
CREATE INDEX IF NOT EXISTS "device_readings_connection_id_idx" ON "device_readings" ("connection_id");

-- ---- COACH MESSAGING (2026-11-21) ----
-- Private coach <-> athlete messages, only inside a coaching relationship. See server/coach-messages.ts.
CREATE TABLE IF NOT EXISTS "coach_athlete_messages" (
  "id" serial PRIMARY KEY,
  "coach_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "athlete_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "sender_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "body" text NOT NULL,
  "team_post_id" integer REFERENCES "team_posts"("id") ON DELETE SET NULL,
  "removed_at" timestamp,
  "created_at" timestamp NOT NULL DEFAULT now(),
  CONSTRAINT "coach_athlete_messages_sender_is_a_party" CHECK ("sender_id" = "coach_id" OR "sender_id" = "athlete_id"),
  CONSTRAINT "coach_athlete_messages_two_people" CHECK ("coach_id" <> "athlete_id")
);
CREATE INDEX IF NOT EXISTS "coach_athlete_messages_thread_idx" ON "coach_athlete_messages" ("coach_id", "athlete_id", "created_at");
CREATE INDEX IF NOT EXISTS "coach_athlete_messages_athlete_idx" ON "coach_athlete_messages" ("athlete_id");
CREATE TABLE IF NOT EXISTS "coach_athlete_message_reads" (
  "id" serial PRIMARY KEY,
  "user_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "coach_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "athlete_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "last_read_at" timestamp NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS "coach_athlete_message_reads_unique" ON "coach_athlete_message_reads" ("user_id", "coach_id", "athlete_id");
-- Blocking in a coach and athlete thread (2026-12-11).
CREATE TABLE IF NOT EXISTS "coach_message_blocks" (
  "id" serial PRIMARY KEY,
  "blocker_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "coach_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "athlete_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "created_at" timestamp NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS "coach_message_blocks_unique" ON "coach_message_blocks" ("blocker_id", "coach_id", "athlete_id");

-- A person's own shortlist of programs (2026-12-27). See server/program-favorites.ts.
CREATE TABLE IF NOT EXISTS "program_favorites" (
  "id" serial PRIMARY KEY,
  "user_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "program_id" integer NOT NULL REFERENCES "programs"("id") ON DELETE CASCADE,
  "created_at" timestamp NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS "program_favorites_pair_idx" ON "program_favorites" ("user_id", "program_id");

-- What a person last chose in the Workout Picker (2026-12-31). See server/workout-picker.ts.
CREATE TABLE IF NOT EXISTS "workout_picker_preferences" (
  "user_id" integer PRIMARY KEY REFERENCES "users"("id") ON DELETE CASCADE,
  "choices" json NOT NULL,
  "updated_at" timestamp NOT NULL DEFAULT now()
);
-- How many workouts a week a person means to do (2027-01-01). See server/weekly-goal.ts.
CREATE TABLE IF NOT EXISTS "weekly_goals" (
  "user_id" integer PRIMARY KEY REFERENCES "users"("id") ON DELETE CASCADE,
  "workouts_per_week" integer NOT NULL,
  "updated_at" timestamp NOT NULL DEFAULT now()
);
-- The picker's choices on an AI coach message that answered with a workout (2026-12-31).
ALTER TABLE "athlete_chat_messages" ADD COLUMN IF NOT EXISTS "picker_query" text;
ALTER TABLE "athlete_chat_messages" ADD COLUMN IF NOT EXISTS "actions" json;

-- The same shortlist for skill programs (2026-12-28).
CREATE TABLE IF NOT EXISTS "skill_program_favorites" (
  "id" serial PRIMARY KEY,
  "user_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "skill_program_id" integer NOT NULL REFERENCES "skill_programs"("id") ON DELETE CASCADE,
  "created_at" timestamp NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS "skill_program_favorites_pair_idx" ON "skill_program_favorites" ("user_id", "skill_program_id");

-- And for classes (2026-12-28).
CREATE TABLE IF NOT EXISTS "class_favorites" (
  "id" serial PRIMARY KEY,
  "user_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "class_id" integer NOT NULL REFERENCES "classes"("id") ON DELETE CASCADE,
  "created_at" timestamp NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS "class_favorites_pair_idx" ON "class_favorites" ("user_id", "class_id");

-- ---- WEIGHT ROOM MODE (2026-11-21) ----
-- A save made at a coach's shared tablet, and a gym TV's read-only display link. See
-- server/weight-room.ts.
CREATE TABLE IF NOT EXISTS "weight_room_station_entries" (
  "id" serial PRIMARY KEY,
  "coach_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "athlete_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "team_id" integer REFERENCES "teams"("id") ON DELETE SET NULL,
  "workout_log_id" integer REFERENCES "workout_logs"("id") ON DELETE SET NULL,
  "assignment_id" integer NOT NULL,
  "program_day_id" integer NOT NULL,
  "date" date NOT NULL,
  "revision" integer,
  "sets_written" integer NOT NULL DEFAULT 0,
  "created_at" timestamp NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "weight_room_station_entries_athlete_date_idx"
  ON "weight_room_station_entries" ("athlete_id", "date");

ALTER TABLE "teams" ADD COLUMN IF NOT EXISTS "station_name" text;
ALTER TABLE "teams" ADD COLUMN IF NOT EXISTS "station_code_prefix" text;
ALTER TABLE "teams" ADD COLUMN IF NOT EXISTS "station_rack_count" integer NOT NULL DEFAULT 6;

CREATE TABLE IF NOT EXISTS "weight_room_practices" (
  "id" serial PRIMARY KEY,
  "coach_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "team_id" integer NOT NULL REFERENCES "teams"("id") ON DELETE CASCADE,
  "date" date NOT NULL,
  "code_prefix" text NOT NULL,
  "code_digits" text NOT NULL,
  "rack_blocks" json,
  "day_changes" json,
  "started_at" timestamp NOT NULL DEFAULT now(),
  "ended_at" timestamp
);
CREATE INDEX IF NOT EXISTS "weight_room_practices_team_date_idx" ON "weight_room_practices" ("team_id", "date");
CREATE INDEX IF NOT EXISTS "weight_room_practices_code_idx" ON "weight_room_practices" ("code_digits");

CREATE TABLE IF NOT EXISTS "weight_room_devices" (
  "id" serial PRIMARY KEY,
  "practice_id" integer NOT NULL REFERENCES "weight_room_practices"("id") ON DELETE CASCADE,
  "token_hash" text NOT NULL,
  "kind" text NOT NULL DEFAULT 'tablet',
  "label" text,
  "rack" integer,
  "created_at" timestamp NOT NULL DEFAULT now(),
  "last_seen_at" timestamp,
  "last_saved_at" timestamp,
  "revoked_at" timestamp
);
CREATE UNIQUE INDEX IF NOT EXISTS "weight_room_devices_token_unique" ON "weight_room_devices" ("token_hash");
CREATE INDEX IF NOT EXISTS "weight_room_devices_practice_idx" ON "weight_room_devices" ("practice_id");

CREATE TABLE IF NOT EXISTS "weight_room_rack_places" (
  "id" serial PRIMARY KEY,
  "team_id" integer NOT NULL REFERENCES "teams"("id") ON DELETE CASCADE,
  "athlete_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "rack" integer NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS "weight_room_rack_places_team_athlete_unique" ON "weight_room_rack_places" ("team_id", "athlete_id");

CREATE TABLE IF NOT EXISTS "weight_room_athlete_days" (
  "id" serial PRIMARY KEY,
  "team_id" integer NOT NULL REFERENCES "teams"("id") ON DELETE CASCADE,
  "athlete_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "date" date NOT NULL,
  "status" text,
  "swaps" json
);
CREATE UNIQUE INDEX IF NOT EXISTS "weight_room_athlete_days_unique" ON "weight_room_athlete_days" ("team_id", "athlete_id", "date");

CREATE TABLE IF NOT EXISTS "weight_room_set_marks" (
  "id" serial PRIMARY KEY,
  "athlete_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "date" date NOT NULL,
  "exercise_id" integer NOT NULL,
  "set_number" integer NOT NULL,
  "missed_reps" integer NOT NULL DEFAULT 0,
  "felt" text,
  "device_id" integer,
  "practice_id" integer,
  "updated_at" timestamp NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS "weight_room_set_marks_unique" ON "weight_room_set_marks" ("athlete_id", "date", "exercise_id", "set_number");
-- The nine station items of 2026-12-11: coach note chips, a taken-back best, jersey numbers.
ALTER TABLE "weight_room_athlete_days" ADD COLUMN IF NOT EXISTS "notes" json;
ALTER TABLE "weight_room_set_marks" ADD COLUMN IF NOT EXISTS "best_undone" boolean NOT NULL DEFAULT false;
ALTER TABLE "team_members" ADD COLUMN IF NOT EXISTS "jersey_number" text;

CREATE TABLE IF NOT EXISTS "weight_room_guests" (
  "id" serial PRIMARY KEY,
  "practice_id" integer NOT NULL REFERENCES "weight_room_practices"("id") ON DELETE CASCADE,
  "name" text NOT NULL,
  "rack" integer,
  "sets" json,
  "linked_athlete_id" integer,
  "created_at" timestamp NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "weight_room_guests_practice_idx" ON "weight_room_guests" ("practice_id");

CREATE TABLE IF NOT EXISTS "weight_room_display_tokens" (
  "id" serial PRIMARY KEY,
  "coach_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "team_id" integer NOT NULL REFERENCES "teams"("id") ON DELETE CASCADE,
  "token_hash" text NOT NULL,
  "label" text,
  "created_at" timestamp NOT NULL DEFAULT now(),
  "revoked_at" timestamp,
  "last_seen_at" timestamp
);
CREATE UNIQUE INDEX IF NOT EXISTS "weight_room_display_tokens_hash_unique" ON "weight_room_display_tokens" ("token_hash");
CREATE INDEX IF NOT EXISTS "weight_room_display_tokens_coach_idx" ON "weight_room_display_tokens" ("coach_id");

-- ---- ATTENDANCE AND PARENT SUMMARY (2026-11-21) ----
-- A coach's attendance mark per athlete per day per program, and the guardian's weekly summary
-- email (its per-child opt-out and its one-per-week send record). See server/attendance.ts and
-- server/parent-weekly-summary-job.ts.
CREATE TABLE IF NOT EXISTS "attendance_records" (
  "id" serial PRIMARY KEY,
  "program_coach_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "athlete_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "date" date NOT NULL,
  "status" text NOT NULL,
  "team_id" integer REFERENCES "teams"("id") ON DELETE SET NULL,
  "marked_by_coach_id" integer REFERENCES "users"("id") ON DELETE SET NULL,
  "updated_at" timestamp NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS "attendance_records_program_athlete_date_unique"
  ON "attendance_records" ("program_coach_id", "athlete_id", "date");
CREATE INDEX IF NOT EXISTS "attendance_records_athlete_date_idx" ON "attendance_records" ("athlete_id", "date");
CREATE TABLE IF NOT EXISTS "guardian_weekly_summary_opt_outs" (
  "id" serial PRIMARY KEY,
  "guardian_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "athlete_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "created_at" timestamp NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS "guardian_weekly_summary_opt_outs_unique"
  ON "guardian_weekly_summary_opt_outs" ("guardian_id", "athlete_id");
CREATE TABLE IF NOT EXISTS "guardian_weekly_summary_sends" (
  "id" serial PRIMARY KEY,
  "guardian_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "athlete_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "week_start" date NOT NULL,
  "sent_at" timestamp NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS "guardian_weekly_summary_sends_unique"
  ON "guardian_weekly_summary_sends" ("guardian_id", "athlete_id", "week_start");
-- ---- EQUIPMENT PROFILE (2026-11-21) ----
-- What a weight room has, per program team / program default / one person's own training. No
-- row means everything is available. See server/equipment-room.ts.
CREATE TABLE IF NOT EXISTS "equipment_profiles" (
  "id" serial PRIMARY KEY,
  "scope_key" text NOT NULL,
  "kind" text NOT NULL,
  "owner_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "team_id" integer REFERENCES "teams"("id") ON DELETE CASCADE,
  "items" json NOT NULL DEFAULT '[]'::json,
  "dumbbell_max_lbs" integer,
  "updated_by" integer REFERENCES "users"("id") ON DELETE SET NULL,
  "updated_at" timestamp NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS "equipment_profiles_scope_key_unique" ON "equipment_profiles" ("scope_key");
CREATE INDEX IF NOT EXISTS "equipment_profiles_owner_idx" ON "equipment_profiles" ("owner_id");
-- ---- WEIGHT-ROOM SHEETS (2026-11-21) ----
-- A coach's saved sheet layout per team, the prescription as printed (for an old printout's
-- upload), and each logged upload. See server/weight-room-sheets.ts.
CREATE TABLE IF NOT EXISTS "weight_room_sheet_layouts" (
  "id" serial PRIMARY KEY,
  "coach_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "team_id" integer NOT NULL REFERENCES "teams"("id") ON DELETE CASCADE,
  "layout" json NOT NULL,
  "updated_at" timestamp NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS "weight_room_sheet_layouts_coach_team_unique"
  ON "weight_room_sheet_layouts" ("coach_id", "team_id");
CREATE TABLE IF NOT EXISTS "weight_room_sheet_prints" (
  "id" serial PRIMARY KEY,
  "coach_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "team_id" integer NOT NULL REFERENCES "teams"("id") ON DELETE CASCADE,
  "date" date NOT NULL,
  "program_day_id" integer NOT NULL,
  "version" text NOT NULL,
  "lifts" json NOT NULL,
  "created_at" timestamp NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS "weight_room_sheet_prints_unique"
  ON "weight_room_sheet_prints" ("team_id", "date", "program_day_id", "version");
CREATE TABLE IF NOT EXISTS "weight_room_sheet_uploads" (
  "id" serial PRIMARY KEY,
  "coach_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "team_id" integer REFERENCES "teams"("id") ON DELETE SET NULL,
  "date" date NOT NULL,
  "program_day_id" integer,
  "version" text,
  "logged_against" text NOT NULL DEFAULT 'current',
  "attendance" json NOT NULL,
  "coach_note" text,
  "athlete_notes" json,
  "summary" json NOT NULL,
  "created_at" timestamp NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "weight_room_sheet_uploads_team_date_idx"
  ON "weight_room_sheet_uploads" ("team_id", "date");
-- ---- CALENDAR EVENTS AND CALENDAR SYNC (2026-11-22) ----
-- Events a person adds to their calendar, and calendars pasted in from Google/Apple/Outlook (the
-- address encrypted). Never training. See server/calendar-events.ts.
CREATE TABLE IF NOT EXISTS "calendar_events" (
  "id" serial PRIMARY KEY,
  "created_by" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "team_id" integer REFERENCES "teams"("id") ON DELETE CASCADE,
  "title" text NOT NULL,
  "label" text NOT NULL,
  "custom_label" text,
  "color" text NOT NULL,
  "date" date NOT NULL,
  "start_time" text,
  "end_time" text,
  "location" text,
  "note" text,
  "created_at" timestamp NOT NULL DEFAULT now(),
  "updated_at" timestamp NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "calendar_events_creator_date_idx" ON "calendar_events" ("created_by", "date");
CREATE INDEX IF NOT EXISTS "calendar_events_team_date_idx" ON "calendar_events" ("team_id", "date");
CREATE TABLE IF NOT EXISTS "calendar_imports" (
  "id" serial PRIMARY KEY,
  "owner_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "team_id" integer REFERENCES "teams"("id") ON DELETE CASCADE,
  "name" text NOT NULL,
  "color" text NOT NULL,
  "url_encrypted" text NOT NULL,
  "url_host" text NOT NULL,
  "last_fetched_at" timestamp,
  "last_error" text,
  "event_count" integer NOT NULL DEFAULT 0,
  "last_note" text,
  "created_at" timestamp NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "calendar_imports_owner_idx" ON "calendar_imports" ("owner_id");
CREATE INDEX IF NOT EXISTS "calendar_imports_team_idx" ON "calendar_imports" ("team_id");
CREATE TABLE IF NOT EXISTS "calendar_import_events" (
  "id" serial PRIMARY KEY,
  "import_id" integer NOT NULL REFERENCES "calendar_imports"("id") ON DELETE CASCADE,
  "instance_key" text NOT NULL,
  "title" text NOT NULL,
  "date" date NOT NULL,
  "all_day" boolean NOT NULL DEFAULT false,
  "start_time" text,
  "end_time" text,
  "starts_at" timestamp,
  "ends_at" timestamp,
  "location" text,
  "note" text
);
CREATE UNIQUE INDEX IF NOT EXISTS "calendar_import_events_instance_unique"
  ON "calendar_import_events" ("import_id", "instance_key");
CREATE INDEX IF NOT EXISTS "calendar_import_events_import_date_idx"
  ON "calendar_import_events" ("import_id", "date");
-- ---- WARM-UPS (2026-11-22) ----
-- A program day's warm-up block (null = none) and the athlete's one "Warm-up done" tick per
-- logged day. See shared/program-day-warmup.ts.
ALTER TABLE "program_days" ADD COLUMN IF NOT EXISTS "warmup" json;
CREATE TABLE IF NOT EXISTS "workout_log_warmups" (
  "id" serial PRIMARY KEY,
  "workout_log_id" integer NOT NULL REFERENCES "workout_logs"("id") ON DELETE CASCADE,
  "done_at" timestamp NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS "workout_log_warmups_log_unique" ON "workout_log_warmups" ("workout_log_id");
-- ---- LANGUAGE (2026-11-22) ----
-- The language a person reads Forge in: 'en' or 'es', null = English. See client/src/i18n/README.md.
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "language" text;
`;

// SEASON SETUP (2026-11-22): one row per assignment, see assignmentSeasonSetups in shared/schema.ts.
// Its own statement so it runs after every table it references on a fresh database.
const SQL_SEASON_SETUP = `
CREATE TABLE IF NOT EXISTS "assignment_season_setups" (
  "id" serial PRIMARY KEY,
  "assignment_id" integer NOT NULL REFERENCES "assignments"("id") ON DELETE CASCADE,
  "position" text,
  "team_gender" text,
  "season_phase" text,
  "first_game_date" date,
  "last_game_date" date,
  "clearance_confirmed_by_id" integer REFERENCES "users"("id") ON DELETE SET NULL,
  "clearance_confirmed_at" timestamp,
  "clearance_restrictions" text,
  "created_at" timestamp NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS "assignment_season_setups_assignment_unique"
  ON "assignment_season_setups" ("assignment_id");
`;

// THE ATHLETIC TRAINER (2026-11-22): what kind of staff member a coach_staff row is. Every existing
// row reads "coach", which is what it always was. See shared/staff-kinds.ts.
const SQL_STAFF_KIND = `
ALTER TABLE "coach_staff" ADD COLUMN IF NOT EXISTS "staff_kind" text NOT NULL DEFAULT 'coach';
`;

async function main() {
  console.log("Reconciling schema (idempotent, additive-only)...");
  // Two separate calls, two separate implicit transactions -- see
  // SQL_PART_1's own comment for why that matters on a from-scratch
  // database.
  await pool.query(SQL_PART_1);
  await pool.query(SQL_PART_2);
  await pool.query(SQL_PART_3);
  await pool.query(SQL_SEASON_SETUP);
  await pool.query(SQL_STAFF_KIND);
  console.log("Schema reconciliation complete.");
  await pool.end();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
