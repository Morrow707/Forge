/**
 * A reviewed import saved straight as a NEW program (2027-01-02), for "Import files" on the
 * Programs list, where several files each become a program without a trip through the builder.
 *
 * The shape is the one the builder's own Save sends for a new program: days in runs of seven per
 * week, superset groups derived from the links, the drafted warm-up carried. Kept here, pure, so
 * the test can hold it against the program route's own schema.
 */
import { assignSupersetGroups } from "@/lib/supersets";
import { localWarmupFrom, warmupPayload } from "@/components/day-warmup-editor";
import type { BuilderDay } from "@/lib/program-import-to-builder";

const DAYS_IN_A_WEEK = 7;
const FALLBACK_SETS = 1;
const FALLBACK_REPS = "10";

function weeksOf(days: readonly BuilderDay[]): BuilderDay[][] {
  const weekCount = Math.ceil(days.length / DAYS_IN_A_WEEK);
  return Array.from({ length: weekCount }, (_, w) => days.slice(w * DAYS_IN_A_WEEK, (w + 1) * DAYS_IN_A_WEEK));
}

/** "squat block.xlsx" to "squat block": the name a file's program gets when the file named none. */
export function programNameFromFile(fileName: string): string {
  // e.g. "Week 1.final.pdf" -> "Week 1.final"
  const withoutExtension = fileName.replace(/\.[A-Za-z0-9]{1,5}$/, "").trim();
  return withoutExtension || fileName.trim();
}

export function programPayloadFromImport(name: string, days: readonly BuilderDay[]) {
  return {
    name: name.trim(),
    description: "",
    blocks: [],
    weeks: weeksOf(days).map((week, wi) => ({
      weekNumber: wi + 1,
      name: `Week ${wi + 1}`,
      blockIndex: null,
      days: week.map((day, di) => ({
        dayNumber: di + 1,
        title: day.title,
        isRestDay: day.isRestDay,
        warmup: warmupPayload(localWarmupFrom(day.warmup)),
        exercises: assignSupersetGroups(day.exercises).map((ex, i) => ({
          exerciseId: ex.exerciseId,
          orderIndex: i,
          sets: Number(ex.sets) || FALLBACK_SETS,
          reps: ex.reps || FALLBACK_REPS,
          weight: ex.weight || null,
          restSeconds: ex.restSeconds ? Number(ex.restSeconds) : null,
          notes: ex.notes || null,
          supersetGroup: ex.supersetGroup,
          restAfterGroupOnly: ex.restAfterGroupOnly,
          trackingLevel: ex.trackingLevel,
          videoCheckEnabled: ex.videoCheckEnabled,
        })),
      })),
    })),
  };
}
