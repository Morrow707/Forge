/* THE WEIGHT ROOM STATION, MANY TABLETS: the server half (2026-12-10).
 *
 * Scott's design is docs/weight-room-station/README.md; the shared rules are
 * shared/weight-room-station.ts. The single-tablet station of 2026-11-21 (server/weight-room.ts)
 * stays as it is, and every safety rule it has is REUSED here rather than re-solved:
 * stationAthletes (the coach's team, the coach's scope, nobody parked), documentGate, the replay
 * window, and above all the SAVE: a set goes through mergeStationSets and
 * storage.submitWorkoutLog, the athlete's own save path, so a set an athlete filmed on their
 * phone is never overwritten and a day another device changed is re-read and added to.
 *
 * WHAT IS NEW
 *  - A PRACTICE: a coach starts the weight room for one team; it gets a code like CAL-5786 (three
 *    letters the coach chose once, four numbers made new every time).
 *  - A DEVICE: a tablet with nobody signed in types the code and gets a token. Only the token's
 *    hash is stored. The token opens ONE practice: that team's first names and last initials,
 *    today's lifts, and saving sets. It cannot reach the roster, billing, messages or any other
 *    route, because every route here resolves through the practice it belongs to and nothing else
 *    reads the header. Wrong codes are rate limited per address.
 *  - Everything a device writes is written AS the practice's coach, inside that coach's scope,
 *    and each save records the device (weight_room_set_marks.device_id).
 *  - After End practice the code stops and reads say so; a set a tablet queued while offline is
 *    still accepted for the practice's day inside the replay window (nothing typed is refused).
 *
 * No camera number is read or written here. */
import type { Express, Request, RequestHandler, Response } from "express";
import rateLimit from "express-rate-limit";
import { randomBytes } from "crypto";
import { z } from "zod";
import { and, desc, eq, gte, inArray, isNull, lt } from "drizzle-orm";
import { db } from "./db";
import { requireRole } from "./auth";
import { storage, StaleWorkoutLogError } from "./storage";
import {
  attendanceRecords,
  deviceReadings,
  exercises,
  programDays,
  teamMembers,
  teams,
  velocityZones,
  weightRoomAthleteDays,
  weightRoomDevices,
  weightRoomGuests,
  weightRoomPractices,
  weightRoomRackPlaces,
  weightRoomSetMarks,
  weightRoomStationEntries,
  workoutLogEntries,
  workoutLogs,
  workoutSetEntries,
  type WeightRoomGuestSet,
} from "@shared/schema";
import { shiftIsoDate } from "@shared/athlete-day";
import { normalizeName, readingNumbers } from "@shared/device-integrations";
import { assertOwnsTeam, documentGate, scheduledDays, stationAthletes, stationDateAllowed, storedEntriesOf, STATION_REPLAY_DAYS } from "./weight-room";
import { hashDisplayToken, mergeStationSets, setWasFilmed } from "./weight-room-merge";
import {
  blocksOf,
  clampBlock,
  cleanPrefix,
  COACH_NOTES,
  convertWeight,
  DEFAULT_RACKS,
  digitsFrom,
  estimatedMax,
  FEELS,
  formatCode,
  liftKind,
  MAX_RACKS,
  parseCode,
  prefixFromName,
  STATION_STATUSES,
  STATION_TOKEN_HEADER,
  stationNames,
  targetWeight,
  withDayChanges,
  type Feel,
  type StationAthleteLift,
  type StationBlock,
  type StationLift,
  type StationLoggedSet,
  type StationRackDetail,
  type StationSetInput,
  type StationState,
  type StationStatus,
  type StationUnit,
} from "@shared/weight-room-station";

const OK = 200;
const CREATED = 201;
const BAD_REQUEST = 400;
const UNAUTHORIZED = 401;
const FORBIDDEN = 403;
const NOT_FOUND = 404;
const GONE = 410;
const ISO_DATE_LENGTH = 10;
// An ISO calendar day. Accepts "2026-12-10"; rejects "12/10/2026" and "2026-12-10T08:00".
// https://regex101.com/?regex=%5E%5Cd%7B4%7D-%5Cd%7B2%7D-%5Cd%7B2%7D%24&flags=&testString=2026-12-10
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const TOKEN_BYTES = 24;
const NAME_MAX = 30;
const LABEL_MAX = 40;
const REPS_MAX = 20;
const WEIGHT_MAX = 20;
const SETS_PER_SAVE_MAX = 60;
const SET_NUMBER_MAX = 30;
const MISSED_MAX = 50;
const SAVE_TRIES = 4;
const MINUTE_MS = 60_000;
const JOIN_TRIES_PER_MINUTE = 8;
/** How long one practice's roster picture is reused. Thirty tablets each ask every few seconds. */
const STATE_CACHE_MS = 4_000;
const CODE_TRIES = 30;
const ALTERNATIVES_MAX = 6;
const RANDOM_BYTES = 4;
/** One more than the largest number four random bytes can make. */
const UINT32_RANGE = 4_294_967_296;
const JERSEY_MAX = 4;
const HOUR_MS = 3_600_000;
/** A bar sensor's reading counts for the practice from half a day before its date to a day and a half after, so any time zone's practice day is inside. */
const READING_HOURS_BEFORE = 12;
const READING_HOURS_AFTER = 36;

class StationError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

const utcToday = () => new Date().toISOString().slice(0, ISO_DATE_LENGTH);
const isoDay = z.string().regex(ISO_DATE);

type Practice = typeof weightRoomPractices.$inferSelect;
type Device = typeof weightRoomDevices.$inferSelect;

/** A practice takes a code while it has not been ended and its day is today or yesterday (a
 * practice running past midnight UTC is still the same practice). */
function practiceIsOpen(practice: Practice, today: string): boolean {
  return practice.endedAt == null && practice.date >= shiftIsoDate(today, -1);
}

/* ---------------------------------------------------------------- the practice's day */

type DayLift = StationLift & { supersetGroup: string | null };

/** The program day most of the team is on today, as blocks. Each athlete still logs against
 * their OWN assignment; this only decides what the racks show. */
async function practiceBlocks(practice: Practice, athleteIds: number[]): Promise<StationBlock[]> {
  const days = await Promise.all(athleteIds.map(async (id) => (await scheduledDays(id, practice.date)).days));
  const counts = days
    .flat()
    .reduce((map, d) => map.set(d.programDayId, (map.get(d.programDayId) ?? 0) + 1), new Map<number, number>());
  const [top] = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0]);
  if (!top) return [];
  const day = await db.query.programDays.findFirst({
    where: eq(programDays.id, top[0]),
    with: { exercises: { with: { exercise: true } } },
  });
  if (!day) return [];
  const lifts: DayLift[] = [...day.exercises]
    .sort((a, b) => a.orderIndex - b.orderIndex)
    .map((pe) => ({
      exerciseId: pe.exerciseId,
      name: pe.exercise.name,
      kind: liftKind(pe.exercise.equipment, pe.reps),
      sets: pe.sets,
      reps: pe.reps,
      prescribed: pe.weight ?? null,
      supersetGroup: pe.supersetGroup ?? null,
    }));
  return withDayChanges(blocksOf(lifts), practice.dayChanges);
}

/** Sets with something typed today, per athlete and exercise. One query for the whole team. */
async function setsTypedToday(athleteIds: number[], date: string): Promise<Map<string, number>> {
  if (athleteIds.length === 0) return new Map();
  const rows = await db
    .select({
      athleteId: workoutLogs.athleteId,
      exerciseId: workoutLogEntries.exerciseId,
      programExerciseId: workoutLogEntries.programExerciseId,
      reps: workoutSetEntries.reps,
      weight: workoutSetEntries.weight,
    })
    .from(workoutSetEntries)
    .innerJoin(workoutLogEntries, eq(workoutSetEntries.logEntryId, workoutLogEntries.id))
    .innerJoin(workoutLogs, eq(workoutLogEntries.workoutLogId, workoutLogs.id))
    .where(and(inArray(workoutLogs.athleteId, athleteIds), eq(workoutLogs.date, date)));
  return rows
    .filter((r) => Boolean(r.reps) || Boolean(r.weight))
    .reduce((map, r) => {
      const key = `${r.athleteId}:${r.exerciseId}`;
      return map.set(key, (map.get(key) ?? 0) + 1);
    }, new Map<string, number>());
}

type Roster = NonNullable<Awaited<ReturnType<typeof stationAthletes>>>;

async function rosterOf(practice: Practice): Promise<Roster> {
  const roster = await stationAthletes(practice.coachId, practice.teamId);
  if (!roster) throw new StationError(GONE, "This team is no longer on Forge.");
  return roster;
}

async function coloursFor(practice: Practice, team: Roster["team"]): Promise<StationState["colours"]> {
  const branding = await storage.getEffectiveBrandingForUser(practice.coachId);
  const main = branding?.brandPrimaryColor ?? null;
  // No colour from the program means it has no personalization: the station stays Forge's.
  if (!main) return null;
  return {
    main: team.brandPrimaryColor ?? main,
    second: team.brandSecondaryColor ?? branding?.brandSecondaryColor ?? main,
  };
}

const stateCache = new Map<number, { at: number; state: Omit<StationState, "device"> }>();

async function buildState(practice: Practice): Promise<Omit<StationState, "device">> {
  const cached = stateCache.get(practice.id);
  if (cached && Date.now() - cached.at < STATE_CACHE_MS) return cached.state;
  const roster = await rosterOf(practice);
  const ids = roster.athletes.map((a) => a.id);
  const [blocks, places, days, typed, gates, guests, colours] = await Promise.all([
    practiceBlocks(practice, ids),
    db.select().from(weightRoomRackPlaces).where(eq(weightRoomRackPlaces.teamId, practice.teamId)),
    db
      .select()
      .from(weightRoomAthleteDays)
      .where(and(eq(weightRoomAthleteDays.teamId, practice.teamId), eq(weightRoomAthleteDays.date, practice.date))),
    setsTypedToday(ids, practice.date),
    Promise.all(roster.athletes.map(async (a) => ({ id: a.id, blocked: (await documentGate(a.id)).blocked }))),
    db.select().from(weightRoomGuests).where(eq(weightRoomGuests.practiceId, practice.id)),
    coloursFor(practice, roster.team),
  ]);
  const rackOf = new Map(places.map((p) => [p.athleteId, p.rack]));
  const dayOf = new Map(days.map((d) => [d.athleteId, d]));
  const blockedOf = new Map(gates.map((g) => [g.id, g.blocked]));
  const jerseyOf = new Map(roster.team.members.map((m) => [m.athleteId, m.jerseyNumber?.trim() || null]));
  const names = stationNames(roster.athletes.map((a) => ({ id: a.id, name: a.name, jersey: jerseyOf.get(a.id) ?? null })));
  // "Strongest first": each athlete's best on the day's first barbell lift, from before today.
  const dayLifts = blocks.flatMap((b) => b.lifts);
  const bestLift = dayLifts.find((l) => l.kind === "bar") ?? dayLifts[0] ?? null;
  const bestHistory = bestLift ? await historyBefore(ids, [bestLift.exerciseId], practice.date) : [];
  const rackBlocks = practice.rackBlocks ?? {};
  const blockFor = (rack: number | null) => blocks[clampBlock(rackBlocks[String(rack ?? 0)] ?? 0, blocks.length)];
  const state: Omit<StationState, "device"> = {
    practice: {
      id: practice.id,
      teamId: practice.teamId,
      teamName: roster.team.stationName?.trim() || roster.team.name,
      code: formatCode(practice.codePrefix, practice.codeDigits),
      date: practice.date,
      ended: practice.endedAt != null,
      rackCount: roster.team.stationRackCount ?? DEFAULT_RACKS,
    },
    colours,
    blocks,
    bestLift: bestLift?.name ?? null,
    rackBlocks,
    people: roster.athletes.map((a) => {
      const rack = rackOf.get(a.id) ?? null;
      const lifts = blockFor(rack)?.lifts ?? [];
      const swaps = dayOf.get(a.id)?.swaps ?? {};
      return {
        id: a.id,
        name: names.get(a.id) ?? "Athlete",
        rack,
        status: (dayOf.get(a.id)?.status as StationStatus | null | undefined) ?? null,
        setsDone: lifts.reduce((n, lift) => n + (typed.get(`${a.id}:${swaps[String(lift.exerciseId)] ?? lift.exerciseId}`) ?? 0), 0),
        setsTotal: lifts.reduce((n, lift) => n + lift.sets, 0),
        blocked: blockedOf.get(a.id) ?? false,
        notes: dayOf.get(a.id)?.notes ?? [],
        best: bestAndLast(bestHistory.filter((h) => h.athleteId === a.id), "lbs").max,
        jersey: jerseyOf.get(a.id) ?? null,
      };
    }),
    guests: guests.map((g) => ({ id: g.id, name: g.name, rack: g.rack, setsDone: (g.sets ?? []).length })),
  };
  stateCache.set(practice.id, { at: Date.now(), state });
  return state;
}

const forget = (practiceId: number) => stateCache.delete(practiceId);

/* ---------------------------------------------------------------- one rack, in detail */

type History = { athleteId: number; exerciseId: number | null; date: string; setNumber: number; reps: string | null; weight: string | null; weightUnit: string | null };

/** Sets logged before `before`. A set whose new best the coach took back is left out, so it does
 * not raise the athlete's max at the rack. */
async function historyBefore(athleteIds: number[], exerciseIds: number[], before: string): Promise<History[]> {
  if (athleteIds.length === 0 || exerciseIds.length === 0) return [];
  const [rows, undone] = await Promise.all([historyRows(athleteIds, exerciseIds, before), db.select().from(weightRoomSetMarks).where(and(inArray(weightRoomSetMarks.athleteId, athleteIds), eq(weightRoomSetMarks.bestUndone, true)))]);
  if (undone.length === 0) return rows;
  const takenBack = new Set(undone.map((m) => `${m.athleteId}:${m.date}:${m.setNumber}`));
  return rows.filter((h) => !takenBack.has(`${h.athleteId}:${h.date}:${h.setNumber}`));
}

function historyRows(athleteIds: number[], exerciseIds: number[], before: string): Promise<History[]> {
  return db
    .select({
      athleteId: workoutLogs.athleteId,
      exerciseId: workoutLogEntries.exerciseId,
      date: workoutLogs.date,
      setNumber: workoutSetEntries.setNumber,
      reps: workoutSetEntries.reps,
      weight: workoutSetEntries.weight,
      weightUnit: workoutSetEntries.weightUnit,
    })
    .from(workoutSetEntries)
    .innerJoin(workoutLogEntries, eq(workoutSetEntries.logEntryId, workoutLogEntries.id))
    .innerJoin(workoutLogs, eq(workoutLogEntries.workoutLogId, workoutLogs.id))
    .where(and(inArray(workoutLogs.athleteId, athleteIds), inArray(workoutLogEntries.exerciseId, exerciseIds), lt(workoutLogs.date, before)));
}

const asUnit = (unit: string | null | undefined): StationUnit => (unit === "kg" ? "kg" : "lbs");

/** The best estimated max and the heaviest set of the most recent session, in `unit`. */
function bestAndLast(history: History[], unit: StationUnit) {
  const sets = history
    .map((h) => ({ date: h.date, weight: convertWeight(Number(h.weight), asUnit(h.weightUnit), unit), reps: parseInt(String(h.reps ?? ""), 10) }))
    .filter((s) => s.weight > 0 && s.reps > 0);
  const maxes = sets.map((s) => estimatedMax(s.weight, s.reps)).filter((v): v is number => v != null);
  const latest = sets.reduce<string | null>((d, s) => (d == null || s.date > d ? s.date : d), null);
  const top = sets
    .filter((s) => s.date === latest)
    .reduce<{ weight: number; reps: number } | null>((best, s) => (best == null || s.weight > best.weight ? { weight: Math.round(s.weight), reps: s.reps } : best), null);
  return { max: maxes.length ? Math.round(Math.max(...maxes)) : null, last: top };
}

type AthleteDay = {
  assignmentId: number;
  programDayId: number;
  detail: NonNullable<Awaited<ReturnType<typeof storage.getWorkoutDayDetail>>>;
};

/** The athlete's own days on the practice's date, each with its stored log. */
async function athleteDays(athleteId: number, date: string): Promise<AthleteDay[]> {
  const { days } = await scheduledDays(athleteId, date);
  const loaded = await Promise.all(
    days.map(async (d) => {
      const detail = await storage.getWorkoutDayDetail(athleteId, d.assignmentId, d.programDayId, date);
      return detail ? { assignmentId: d.assignmentId, programDayId: d.programDayId, detail } : null;
    }),
  );
  return loaded.filter((d): d is AthleteDay => d != null);
}

/** Where a lift of the practice's day sits on this athlete's own day, if it does. */
function slotFor(days: AthleteDay[], exerciseId: number) {
  return days
    .flatMap((day) => day.detail.day.exercises.map((pe) => ({ day, pe })))
    .find(({ pe }) => pe.exercise.id === exerciseId || (pe as { exerciseId?: number }).exerciseId === exerciseId);
}

async function rackDetail(practice: Practice, rack: number): Promise<StationRackDetail> {
  const state = await buildState(practice);
  const block = clampBlock(state.rackBlocks[String(rack)] ?? 0, state.blocks.length);
  const lifts = state.blocks[block]?.lifts ?? [];
  const people = state.people.filter((p) => p.rack === rack);
  const ids = people.map((p) => p.id);
  const dayRows = ids.length
    ? await db
        .select()
        .from(weightRoomAthleteDays)
        .where(and(eq(weightRoomAthleteDays.teamId, practice.teamId), eq(weightRoomAthleteDays.date, practice.date), inArray(weightRoomAthleteDays.athleteId, ids)))
    : [];
  const swapsOf = new Map(dayRows.map((d) => [d.athleteId, d.swaps ?? {}]));
  const doingIds = [...new Set([...lifts.map((l) => l.exerciseId), ...dayRows.flatMap((d) => Object.values(d.swaps ?? {}))])];
  const dayStart = new Date(`${practice.date}T00:00:00Z`).getTime();
  const guestRows = (await db.select().from(weightRoomGuests).where(eq(weightRoomGuests.practiceId, practice.id))).filter((g) => g.rack === rack);
  const [phones, readings, zones] = await Promise.all([
    db.select({ id: weightRoomDevices.id }).from(weightRoomDevices).where(and(eq(weightRoomDevices.practiceId, practice.id), eq(weightRoomDevices.kind, "phone"))),
    ids.length
      ? db
          .select()
          .from(deviceReadings)
          .where(
            and(
              inArray(deviceReadings.athleteId, ids),
              gte(deviceReadings.recordedAt, new Date(dayStart - READING_HOURS_BEFORE * HOUR_MS)),
              lt(deviceReadings.recordedAt, new Date(dayStart + READING_HOURS_AFTER * HOUR_MS)),
            ),
          )
      : Promise.resolve([]),
    ids.length && doingIds.length
      ? db.select().from(velocityZones).where(and(inArray(velocityZones.athleteId, ids), inArray(velocityZones.exerciseId, doingIds)))
      : Promise.resolve([]),
  ]);
  const phoneIds = new Set(phones.map((d) => d.id));
  /** The bar sensor's mean speeds for one athlete on one lift today, oldest first. The k-th reading
   * is the k-th set. Only a sensor the school owns: no camera number is read here. */
  const speedsFor = (athleteId: number, liftName: string): number[] =>
    readings
      .filter((r) => r.athleteId === athleteId && normalizeName(r.exerciseName) === normalizeName(liftName))
      .sort((a, b) => a.recordedAt.getTime() - b.recordedAt.getTime())
      .map((r) => readingNumbers(r.vendor, r.raw))
      .map((n) => n.meanVelocityMps ?? n.velocityMps)
      .filter((v): v is number => v != null && v > 0);
  const [history, marks, names] = await Promise.all([
    historyBefore(ids, doingIds, practice.date),
    ids.length
      ? db
          .select()
          .from(weightRoomSetMarks)
          .where(and(inArray(weightRoomSetMarks.athleteId, ids), eq(weightRoomSetMarks.date, practice.date)))
      : Promise.resolve([]),
    doingIds.length ? db.select({ id: exercises.id, name: exercises.name }).from(exercises).where(inArray(exercises.id, doingIds)) : Promise.resolve([]),
  ]);
  const nameOf = new Map(names.map((n) => [n.id, n.name]));
  const athletes = await Promise.all(
    people.map(async (person) => {
      const days = await athleteDays(person.id, practice.date);
      const swaps = swapsOf.get(person.id) ?? {};
      return {
        id: person.id,
        lifts: lifts.map((lift): StationAthleteLift => {
          const slot = slotFor(days, lift.exerciseId);
          const doingId = swaps[String(lift.exerciseId)] ?? lift.exerciseId;
          const entry = slot?.day.detail.log?.entries.find((e) => e.programExerciseId === slot.pe.id);
          const unit = asUnit((entry?.sets[0] as { weightUnit?: string | null } | undefined)?.weightUnit);
          const { max, last } = bestAndLast(history.filter((h) => h.athleteId === person.id && h.exerciseId === doingId), unit);
          const speeds = speedsFor(person.id, nameOf.get(doingId) ?? lift.name);
          const zone = zones.find((z) => z.athleteId === person.id && z.exerciseId === doingId);
          return {
            exerciseId: lift.exerciseId,
            doing: { exerciseId: doingId, name: nameOf.get(doingId) ?? lift.name },
            onTheirDay: slot != null,
            target: targetWeight(lift.prescribed, max, unit),
            max,
            last,
            unit,
            zone: zone ? { lowMps: zone.lowMps, highMps: zone.highMps } : null,
            logged: (entry?.sets ?? [])
              .filter((s) => Boolean(s.reps) || Boolean(s.weight))
              .sort((a, b) => a.setNumber - b.setNumber)
              .map((s, index) => {
                const mark = marks.find((m) => m.athleteId === person.id && m.exerciseId === lift.exerciseId && m.setNumber === s.setNumber);
                return {
                  setNumber: s.setNumber,
                  reps: s.reps,
                  weight: s.weight,
                  unit: asUnit((s as { weightUnit?: string | null }).weightUnit),
                  filmed: setWasFilmed(s as unknown as Record<string, unknown>),
                  best: Boolean((s as { isPr?: boolean | null }).isPr) && !mark?.bestUndone,
                  missedReps: mark?.missedReps ?? 0,
                  felt: (mark?.felt as Feel | null | undefined) ?? null,
                  fromPhone: mark?.deviceId != null && phoneIds.has(mark.deviceId),
                  speedMps: speeds[index] ?? null,
                };
              }),
          };
        }),
      };
    }),
  );
  const guests = guestRows.map((g) => ({
    id: g.id,
    lifts: lifts.map((lift) => ({
      exerciseId: lift.exerciseId,
      logged: (g.sets ?? [])
        .filter((set) => set.exerciseId === lift.exerciseId)
        .map(
          (set): StationLoggedSet => ({
            setNumber: set.setNumber,
            reps: set.reps,
            weight: set.weight,
            unit: set.unit,
            filmed: false,
            best: false,
            missedReps: set.missedReps ?? 0,
            felt: (set.felt as Feel | null | undefined) ?? null,
            fromPhone: false,
            speedMps: null,
          }),
        )
        .sort((a, b) => a.setNumber - b.setNumber),
    })),
  }));
  return { rack, block, athletes, guests };
}

/* ---------------------------------------------------------------- saving sets */

const setInput = z.object({
  exerciseId: z.number().int().positive(),
  setNumber: z.number().int().positive().max(SET_NUMBER_MAX),
  reps: z.string().trim().max(REPS_MAX).nullable(),
  weight: z.string().trim().max(WEIGHT_MAX).nullable(),
  unit: z.enum(["lbs", "kg"]),
  missedReps: z.number().int().min(0).max(MISSED_MAX).optional(),
  felt: z.enum(FEELS).nullable().optional(),
});

type SaveOutcome = { written: number; skippedFilmed: number; notOnTheirDay: number };

/** Writes typed sets onto one athlete's own day, as the practice's coach. Re-reads and tries
 * again when another device changed the day in between ("a clash re-reads and adds"). */
async function saveSets(practice: Practice, deviceId: number | null, athleteId: number, sets: StationSetInput[], triesLeft = SAVE_TRIES): Promise<SaveOutcome> {
  const roster = await rosterOf(practice);
  if (!roster.athletes.some((a) => a.id === athleteId) || !(await storage.athleteIsInCoachScope(practice.coachId, athleteId))) {
    throw new StationError(NOT_FOUND, "That athlete is not on this team.");
  }
  const gate = await documentGate(athleteId);
  if (gate.blocked) throw new StationError(FORBIDDEN, `Training is locked until these are on file: ${gate.missing.join(", ")}.`);
  if (!stationDateAllowed(await storage.todayForAthlete(athleteId), practice.date)) {
    throw new StationError(BAD_REQUEST, `A station saves the day of practice, up to ${STATION_REPLAY_DAYS} days back.`);
  }
  const days = await athleteDays(athleteId, practice.date);
  const [dayRow] = await db
    .select()
    .from(weightRoomAthleteDays)
    .where(and(eq(weightRoomAthleteDays.teamId, practice.teamId), eq(weightRoomAthleteDays.athleteId, athleteId), eq(weightRoomAthleteDays.date, practice.date)));
  const swaps = dayRow?.swaps ?? {};
  const placed = sets.map((set) => ({ set, slot: slotFor(days, set.exerciseId) }));
  const usable = placed.filter((p): p is { set: StationSetInput; slot: NonNullable<ReturnType<typeof slotFor>> } => p.slot != null);
  const outcomes = await Promise.all(
    [...new Set(usable.map((p) => p.slot.day))].map(async (day) => {
      const mine = usable.filter((p) => p.slot.day === day);
      const merged = mergeStationSets(
        storedEntriesOf(day.detail),
        mine.map((p) => ({ programExerciseId: p.slot.pe.id, setNumber: p.set.setNumber, reps: p.set.reps, weight: p.set.weight, weightUnit: p.set.unit })),
        day.detail.day.exercises.map((pe) => ({
          programExerciseId: pe.id,
          // A limited athlete's different lift for today is what the set is logged as.
          exerciseId: swaps[String(pe.exercise.id)] ?? pe.exercise.id,
          weightMode: liftKind(pe.exercise.equipment, pe.reps) === "bw" && !mine.some((p) => p.slot.pe.id === pe.id && p.set.weight) ? ("bodyweight" as const) : ("numeric" as const),
        })),
      );
      const log = await storage.submitWorkoutLog(athleteId, {
        assignmentId: day.assignmentId,
        programDayId: day.programDayId,
        date: practice.date,
        completed: day.detail.log?.completed ?? false,
        entries: merged.entries,
        ...(day.detail.log?.revision != null ? { baseRevision: day.detail.log.revision } : {}),
      });
      if (!log) throw new StationError(NOT_FOUND, "That workout is no longer on this athlete's day.");
      await db.insert(weightRoomStationEntries).values({
        coachId: practice.coachId,
        athleteId,
        teamId: practice.teamId,
        workoutLogId: (log as { id?: number }).id ?? null,
        assignmentId: day.assignmentId,
        programDayId: day.programDayId,
        date: practice.date,
        revision: (log as { revision?: number }).revision ?? null,
        setsWritten: merged.written,
      });
      await storage.evaluateAcwrRiskFlag(day.assignmentId, athleteId);
      return { written: merged.written, skippedFilmed: merged.skippedFilmed.length };
    }),
  ).catch(async (err: unknown) => {
    if (err instanceof StaleWorkoutLogError && triesLeft > 1) return null;
    throw err;
  });
  if (outcomes == null) return saveSets(practice, deviceId, athleteId, sets, triesLeft - 1);
  await Promise.all(
    usable.map(({ set }) =>
      db
        .insert(weightRoomSetMarks)
        .values({ athleteId, date: practice.date, exerciseId: set.exerciseId, setNumber: set.setNumber, missedReps: set.missedReps ?? 0, felt: set.felt ?? null, deviceId, practiceId: practice.id })
        .onConflictDoUpdate({
          target: [weightRoomSetMarks.athleteId, weightRoomSetMarks.date, weightRoomSetMarks.exerciseId, weightRoomSetMarks.setNumber],
          set: { missedReps: set.missedReps ?? 0, felt: set.felt ?? null, deviceId, practiceId: practice.id, updatedAt: new Date() },
        }),
    ),
  );
  if (deviceId != null) await db.update(weightRoomDevices).set({ lastSavedAt: new Date() }).where(eq(weightRoomDevices.id, deviceId));
  forget(practice.id);
  return {
    written: outcomes.reduce((n, o) => n + o.written, 0),
    skippedFilmed: outcomes.reduce((n, o) => n + o.skippedFilmed, 0),
    notOnTheirDay: placed.length - usable.length,
  };
}

/* ---------------------------------------------------------------- small writes */

async function placeAthlete(practice: Practice, athleteId: number, rack: number | null) {
  const roster = await rosterOf(practice);
  if (!roster.athletes.some((a) => a.id === athleteId)) throw new StationError(NOT_FOUND, "That athlete is not on this team.");
  if (rack == null) {
    await db.delete(weightRoomRackPlaces).where(and(eq(weightRoomRackPlaces.teamId, practice.teamId), eq(weightRoomRackPlaces.athleteId, athleteId)));
  } else {
    await db
      .insert(weightRoomRackPlaces)
      .values({ teamId: practice.teamId, athleteId, rack })
      .onConflictDoUpdate({ target: [weightRoomRackPlaces.teamId, weightRoomRackPlaces.athleteId], set: { rack } });
  }
  forget(practice.id);
}

/** Out today and Limited today both mean the athlete came: the attendance page reads present,
 * unless the coach already marked the day. A mark made there is never overwritten from here. */
async function markHere(practice: Practice, athleteId: number) {
  await db
    .insert(attendanceRecords)
    .values({ programCoachId: await storage.getPrimaryCoachId(practice.coachId), athleteId, date: practice.date, status: "present", teamId: practice.teamId, markedByCoachId: practice.coachId })
    .onConflictDoNothing({ target: [attendanceRecords.programCoachId, attendanceRecords.athleteId, attendanceRecords.date] });
}

type DayPatch = { status?: StationStatus | null; swap?: { exerciseId: number; toExerciseId: number | null }; note?: { text: string; on: boolean } };

async function setAthleteDay(practice: Practice, athleteId: number, patch: DayPatch) {
  const roster = await rosterOf(practice);
  if (!roster.athletes.some((a) => a.id === athleteId)) throw new StationError(NOT_FOUND, "That athlete is not on this team.");
  const where = and(eq(weightRoomAthleteDays.teamId, practice.teamId), eq(weightRoomAthleteDays.athleteId, athleteId), eq(weightRoomAthleteDays.date, practice.date));
  const [existing] = await db.select().from(weightRoomAthleteDays).where(where);
  const swaps = { ...(existing?.swaps ?? {}) };
  if (patch.swap) {
    if (patch.swap.toExerciseId == null) delete swaps[String(patch.swap.exerciseId)];
    else swaps[String(patch.swap.exerciseId)] = patch.swap.toExerciseId;
  }
  const status = patch.status === undefined ? (existing?.status ?? null) : patch.status;
  const held = (existing?.notes ?? []).filter((n) => n !== patch.note?.text);
  const notes = patch.note?.on ? [...held, patch.note.text] : held;
  if (existing) await db.update(weightRoomAthleteDays).set({ status, swaps, notes }).where(eq(weightRoomAthleteDays.id, existing.id));
  else await db.insert(weightRoomAthleteDays).values({ teamId: practice.teamId, athleteId, date: practice.date, status, swaps, notes });
  if (patch.status) await markHere(practice, athleteId);
  forget(practice.id);
}

async function setRackBlock(practice: Practice, rack: number, block: number) {
  const state = await buildState(practice);
  const rackBlocks = { ...(practice.rackBlocks ?? {}), [String(rack)]: clampBlock(block, state.blocks.length) };
  await db.update(weightRoomPractices).set({ rackBlocks }).where(eq(weightRoomPractices.id, practice.id));
  forget(practice.id);
  return rackBlocks;
}

/** Other lifts of the same movement the coach's library has, for a limited athlete. */
async function alternativesFor(practice: Practice, exerciseId: number) {
  const visible = await storage.getVisibleExercisesForCoach(practice.coachId);
  const original = visible.find((e) => e.id === exerciseId);
  if (!original) return [];
  return visible
    .filter((e) => e.id !== exerciseId && e.movementType != null && e.movementType === original.movementType)
    .sort((a, b) => Number(b.equipment === original.equipment) - Number(a.equipment === original.equipment) || a.name.localeCompare(b.name))
    .slice(0, ALTERNATIVES_MAX)
    .map((e) => ({ exerciseId: e.id, name: e.name }));
}

/* ---------------------------------------------------------------- the coach's side */

async function teamFor(coachId: number, teamId: number) {
  const roster = await stationAthletes(coachId, teamId);
  if (!roster) throw new StationError(NOT_FOUND, "Team not found");
  return roster.team;
}

async function openPractice(teamId: number): Promise<Practice | null> {
  const today = utcToday();
  const rows = await db
    .select()
    .from(weightRoomPractices)
    .where(and(eq(weightRoomPractices.teamId, teamId), isNull(weightRoomPractices.endedAt), gte(weightRoomPractices.date, shiftIsoDate(today, -1))))
    .orderBy(desc(weightRoomPractices.id));
  return rows[0] ?? null;
}

/** Four numbers no other open practice with these letters is using. */
async function freshDigits(prefix: string, triesLeft = CODE_TRIES): Promise<string> {
  const digits = digitsFrom(randomBytes(RANDOM_BYTES).readUInt32BE(0) / UINT32_RANGE);
  const taken = await db
    .select({ id: weightRoomPractices.id })
    .from(weightRoomPractices)
    .where(and(eq(weightRoomPractices.codePrefix, prefix), eq(weightRoomPractices.codeDigits, digits), isNull(weightRoomPractices.endedAt)));
  return taken.length === 0 || triesLeft <= 1 ? digits : freshDigits(prefix, triesLeft - 1);
}

async function mintDevice(practiceId: number, kind: "tablet" | "phone" | "coach") {
  const token = randomBytes(TOKEN_BYTES).toString("base64url");
  const [device] = await db.insert(weightRoomDevices).values({ practiceId, tokenHash: hashDisplayToken(token), kind, lastSeenAt: new Date() }).returning();
  return { token, device };
}

async function summaryOf(practice: Practice) {
  const state = await buildState(practice);
  const ids = state.people.map((p) => p.id);
  const todays = ids.length
    ? await db
        .select({
          athleteId: workoutLogs.athleteId,
          exerciseId: workoutLogEntries.exerciseId,
          setNumber: workoutSetEntries.setNumber,
          reps: workoutSetEntries.reps,
          weight: workoutSetEntries.weight,
          weightUnit: workoutSetEntries.weightUnit,
          isPr: workoutSetEntries.isPr,
        })
        .from(workoutSetEntries)
        .innerJoin(workoutLogEntries, eq(workoutSetEntries.logEntryId, workoutLogEntries.id))
        .innerJoin(workoutLogs, eq(workoutLogEntries.workoutLogId, workoutLogs.id))
        .where(and(inArray(workoutLogs.athleteId, ids), eq(workoutLogs.date, practice.date)))
    : [];
  const typed = todays.filter((s) => Boolean(s.reps) || Boolean(s.weight));
  const [marks, phones, dayRows] = await Promise.all([
    ids.length ? db.select().from(weightRoomSetMarks).where(and(inArray(weightRoomSetMarks.athleteId, ids), eq(weightRoomSetMarks.date, practice.date))) : Promise.resolve([]),
    db.select({ id: weightRoomDevices.id }).from(weightRoomDevices).where(and(eq(weightRoomDevices.practiceId, practice.id), eq(weightRoomDevices.kind, "phone"))),
    db.select().from(weightRoomAthleteDays).where(and(eq(weightRoomAthleteDays.teamId, practice.teamId), eq(weightRoomAthleteDays.date, practice.date))),
  ]);
  const phoneIds = new Set(phones.map((d) => d.id));
  /** The station's mark for a logged set. A limited athlete's set is logged as the lift they did
   * instead, while the mark is kept under the lift that was programmed. */
  const markOf = (athleteId: number, exerciseId: number, setNumber: number) => {
    const swaps = dayRows.find((d) => d.athleteId === athleteId)?.swaps ?? {};
    const programmed = Object.entries(swaps).find(([, to]) => to === exerciseId)?.[0];
    return marks.find((m) => m.athleteId === athleteId && m.setNumber === setNumber && (m.exerciseId === exerciseId || String(m.exerciseId) === programmed));
  };
  const lifts = state.blocks.flatMap((b) => b.lifts);
  const history = await historyBefore(ids, lifts.map((l) => l.exerciseId), practice.date);
  const nameOf = new Map(state.people.map((p) => [p.id, p.name]));
  const liftName = new Map(lifts.map((l) => [l.exerciseId, l.name]));
  const lifted = new Set(typed.map((s) => s.athleteId));
  const topToday = (athleteId: number, exerciseId: number) =>
    Math.max(0, ...typed.filter((s) => s.athleteId === athleteId && s.exerciseId === exerciseId).map((s) => convertWeight(Number(s.weight), asUnit(s.weightUnit), "lbs")));
  return {
    code: state.practice.code,
    teamName: state.practice.teamName,
    date: practice.date,
    ended: practice.endedAt != null,
    lifted: lifted.size,
    setsLogged: typed.length,
    notLogged: state.people.filter((p) => !lifted.has(p.id) && p.status !== "out").map((p) => p.name),
    out: state.people.filter((p) => p.status === "out").map((p) => p.name),
    limited: state.people.filter((p) => p.status === "limited").map((p) => p.name),
    newBests: typed
      .filter((s) => s.isPr && s.exerciseId != null && !markOf(s.athleteId, s.exerciseId, s.setNumber)?.bestUndone)
      .map((s) => {
        const mark = markOf(s.athleteId, s.exerciseId as number, s.setNumber);
        return {
          athleteId: s.athleteId,
          exerciseId: s.exerciseId as number,
          setNumber: s.setNumber,
          name: nameOf.get(s.athleteId) ?? "Athlete",
          lift: liftName.get(s.exerciseId as number) ?? "",
          weight: s.weight,
          reps: s.reps,
          unit: asUnit(s.weightUnit),
          fromPhone: mark?.deviceId != null && phoneIds.has(mark.deviceId),
        };
      }),
    coachNotes: state.people.filter((p) => p.notes.length > 0).map((p) => ({ name: p.name, notes: p.notes })),
    wentUnder: state.people.flatMap((p) =>
      lifts.flatMap((lift) => {
        const today = topToday(p.id, lift.exerciseId);
        const { last } = bestAndLast(history.filter((h) => h.athleteId === p.id && h.exerciseId === lift.exerciseId), "lbs");
        return today > 0 && last != null && today < last.weight ? [{ name: p.name, lift: lift.name, today: Math.round(today), last: last.weight }] : [];
      }),
    ),
    guests: state.guests,
  };
}

/** Moves a guest's sets onto a real athlete's day, once the coach says who they are. */
async function linkGuest(practice: Practice, guestId: number, athleteId: number) {
  const [guest] = await db.select().from(weightRoomGuests).where(and(eq(weightRoomGuests.id, guestId), eq(weightRoomGuests.practiceId, practice.id)));
  if (!guest) throw new StationError(NOT_FOUND, "That name is not on this practice.");
  const outcome = await saveSets(
    practice,
    null,
    athleteId,
    (guest.sets ?? []).map((s) => ({ exerciseId: s.exerciseId, setNumber: s.setNumber, reps: s.reps, weight: s.weight, unit: s.unit })),
  );
  await db.update(weightRoomGuests).set({ linkedAthleteId: athleteId }).where(eq(weightRoomGuests.id, guest.id));
  forget(practice.id);
  return outcome;
}

/** The coach takes back a new best (one typed on a phone, say). The set stays as logged; it stops
 * showing as a best and stops raising the athlete's max at the rack. */
async function undoBest(practice: Practice, athleteId: number, exerciseId: number, setNumber: number) {
  const roster = await rosterOf(practice);
  if (!roster.athletes.some((a) => a.id === athleteId)) throw new StationError(NOT_FOUND, "That athlete is not on this team.");
  const [dayRow] = await db
    .select()
    .from(weightRoomAthleteDays)
    .where(and(eq(weightRoomAthleteDays.teamId, practice.teamId), eq(weightRoomAthleteDays.athleteId, athleteId), eq(weightRoomAthleteDays.date, practice.date)));
  const programmed = Object.entries(dayRow?.swaps ?? {}).find(([, to]) => to === exerciseId)?.[0];
  const markExerciseId = programmed ? Number(programmed) : exerciseId;
  await db
    .insert(weightRoomSetMarks)
    .values({ athleteId, date: practice.date, exerciseId: markExerciseId, setNumber, bestUndone: true, practiceId: practice.id })
    .onConflictDoUpdate({
      target: [weightRoomSetMarks.athleteId, weightRoomSetMarks.date, weightRoomSetMarks.exerciseId, weightRoomSetMarks.setNumber],
      set: { bestUndone: true, updatedAt: new Date() },
    });
  const sets = await db
    .select({ id: workoutSetEntries.id })
    .from(workoutSetEntries)
    .innerJoin(workoutLogEntries, eq(workoutSetEntries.logEntryId, workoutLogEntries.id))
    .innerJoin(workoutLogs, eq(workoutLogEntries.workoutLogId, workoutLogs.id))
    .where(and(eq(workoutLogs.athleteId, athleteId), eq(workoutLogs.date, practice.date), eq(workoutLogEntries.exerciseId, exerciseId), eq(workoutSetEntries.setNumber, setNumber)));
  if (sets.length > 0) await db.update(workoutSetEntries).set({ isPr: false }).where(inArray(workoutSetEntries.id, sets.map((r) => r.id)));
  forget(practice.id);
}

/** Where a clip filmed at the rack belongs: the athlete's own logged set for that lift. */
export async function attachStationClip(practice: Practice, athleteId: number, exerciseId: number, setNumber: number, videoUrl: string) {
  const roster = await rosterOf(practice);
  if (!roster.athletes.some((a) => a.id === athleteId) || !(await storage.athleteIsInCoachScope(practice.coachId, athleteId))) {
    throw new StationError(NOT_FOUND, "That athlete is not on this team.");
  }
  const slot = slotFor(await athleteDays(athleteId, practice.date), exerciseId);
  if (!slot) throw new StationError(BAD_REQUEST, "That lift is not on this athlete's program today.");
  // The clip is the athlete's own footage, held under their id like a clip from their own phone.
  await storage.recordUploadedFile(videoUrl, athleteId);
  const result = await storage.attachVideoToLoggedSet(athleteId, {
    assignmentId: slot.day.assignmentId,
    programDayId: slot.day.programDayId,
    date: practice.date,
    programExerciseId: slot.pe.id,
    setNumber,
    videoUrl,
    label: `${slot.pe.exercise.name} · Set ${setNumber}`,
  });
  // Not attached: the clip is kept and listed in the athlete's Video Bank to be linked by hand.
  if (!result.attached) {
    await storage.recordUnattachedVideoUpload({
      athleteId,
      videoUrl,
      label: `${slot.pe.exercise.name} · Set ${setNumber}`,
      cause: result.cause,
      attachReason: null,
      target: { assignmentId: slot.day.assignmentId, programDayId: slot.day.programDayId, date: practice.date, programExerciseId: slot.pe.id, setNumber },
    });
  }
  forget(practice.id);
  return result;
}

/** Whether this roster athlete may be filmed at the rack: on the team and in the coach's scope. */
export async function stationAthleteOnTeam(practice: Practice, athleteId: number): Promise<boolean> {
  const roster = await rosterOf(practice);
  return roster.athletes.some((a) => a.id === athleteId) && (await storage.athleteIsInCoachScope(practice.coachId, athleteId));
}

export type StationPractice = Practice;

/* ---------------------------------------------------------------- routes */

export type StationRequest = Request & { station?: { practice: Practice; device: Device } };

const joinLimiter = rateLimit({
  windowMs: MINUTE_MS,
  limit: JOIN_TRIES_PER_MINUTE,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: "Too many tries. Wait a minute, then type the code again." },
});

function reader(req: Request) {
  return req.user as { id: number; role: string };
}

const fail = (res: Response, err: unknown) => {
  if (err instanceof StationError) return res.status(err.status).json({ message: err.message });
  throw err;
};

/** Wraps a handler so a StationError becomes its status and sentence. */
const guarded =
  (handler: (req: StationRequest, res: Response) => Promise<unknown>): RequestHandler =>
  async (req, res, next) => {
    try {
      await handler(req as StationRequest, res);
    } catch (err) {
      try {
        fail(res, err);
      } catch (other) {
        next(other);
      }
    }
  };

/** The device behind the token, and its practice. Nothing else in Forge reads this header. */
export const stationDevice: RequestHandler = async (req, res, next) => {
  try {
    const token = String(req.header(STATION_TOKEN_HEADER) ?? "");
    if (!token) return res.status(UNAUTHORIZED).json({ message: "Type the code for today to open the weight room." });
    const [device] = await db
      .select()
      .from(weightRoomDevices)
      .where(and(eq(weightRoomDevices.tokenHash, hashDisplayToken(token)), isNull(weightRoomDevices.revokedAt)));
    const [practice] = device ? await db.select().from(weightRoomPractices).where(eq(weightRoomPractices.id, device.practiceId)) : [];
    if (!device || !practice) return res.status(UNAUTHORIZED).json({ message: "This screen is no longer in the weight room. Type the code for today." });
    (req as StationRequest).station = { practice, device };
    await db.update(weightRoomDevices).set({ lastSeenAt: new Date() }).where(eq(weightRoomDevices.id, device.id));
    next();
  } catch (err) {
    next(err);
  }
};

/** A change to the room (not a set) needs the practice still running. */
function mustBeRunning(practice: Practice) {
  if (!practiceIsOpen(practice, utcToday())) throw new StationError(GONE, "Practice has ended. Ask your coach for the code for today.");
}

const rackNumber = z.number().int().min(1).max(MAX_RACKS);

export function registerWeightRoomPracticeRoutes(app: Express): void {
  const coachOnly = requireRole("coach");
  const base = "/api/public/weight-room";

  /* ---- a tablet or a phone ---- */

  app.post(`${base}/join`, joinLimiter, guarded(async (req, res) => {
    const parsed = z.object({ code: z.string().max(NAME_MAX), phone: z.boolean().optional() }).safeParse(req.body);
    const code = parsed.success ? parseCode(parsed.data.code) : null;
    const [practice] = code
      ? await db
          .select()
          .from(weightRoomPractices)
          .where(and(eq(weightRoomPractices.codePrefix, code.prefix), eq(weightRoomPractices.codeDigits, code.digits), isNull(weightRoomPractices.endedAt)))
          .orderBy(desc(weightRoomPractices.id))
      : [];
    if (!practice || !practiceIsOpen(practice, utcToday())) {
      throw new StationError(NOT_FOUND, "That code is not open right now. Ask your coach for the code for today.");
    }
    const { token } = await mintDevice(practice.id, parsed.success && parsed.data.phone ? "phone" : "tablet");
    res.status(CREATED).json({ token });
  }));

  app.get(`${base}/state`, stationDevice, guarded(async (req, res) => {
    const { practice, device } = req.station!;
    const state = await buildState(practice);
    res.json({ ...state, device: { id: device.id, kind: device.kind, rack: device.rack, label: device.label } } satisfies StationState);
  }));

  app.post(`${base}/device`, stationDevice, guarded(async (req, res) => {
    const { device } = req.station!;
    const parsed = z.object({ rack: rackNumber.nullable().optional(), label: z.string().trim().max(LABEL_MAX).optional() }).safeParse(req.body);
    if (!parsed.success) throw new StationError(BAD_REQUEST, "Pick a rack.");
    await db
      .update(weightRoomDevices)
      .set({ ...(parsed.data.rack !== undefined ? { rack: parsed.data.rack } : {}), ...(parsed.data.label !== undefined ? { label: parsed.data.label || null } : {}) })
      .where(eq(weightRoomDevices.id, device.id));
    res.status(OK).json({ ok: true });
  }));

  app.get(`${base}/rack/:rack`, stationDevice, guarded(async (req, res) => {
    const rack = rackNumber.safeParse(Number(req.params.rack));
    if (!rack.success) throw new StationError(BAD_REQUEST, "Pick a rack.");
    res.json(await rackDetail(req.station!.practice, rack.data));
  }));

  app.post(`${base}/sets`, stationDevice, guarded(async (req, res) => {
    const { practice, device } = req.station!;
    const parsed = z.object({ athleteId: z.number().int().positive(), sets: z.array(setInput).min(1).max(SETS_PER_SAVE_MAX) }).safeParse(req.body);
    if (!parsed.success) throw new StationError(BAD_REQUEST, "That set could not be read. Check the weight and reps.");
    // A set typed during practice is taken after it ends too: a tablet that was offline sends late.
    res.json(await saveSets(practice, device.id, parsed.data.athleteId, parsed.data.sets));
  }));

  app.post(`${base}/place`, stationDevice, guarded(async (req, res) => {
    const { practice } = req.station!;
    mustBeRunning(practice);
    const parsed = z.object({ athleteId: z.number().int().positive(), rack: rackNumber.nullable() }).safeParse(req.body);
    if (!parsed.success) throw new StationError(BAD_REQUEST, "Pick an athlete and a rack.");
    await placeAthlete(practice, parsed.data.athleteId, parsed.data.rack);
    res.json({ ok: true });
  }));

  app.post(`${base}/athlete-day`, stationDevice, guarded(async (req, res) => {
    const { practice } = req.station!;
    mustBeRunning(practice);
    const parsed = z
      .object({
        athleteId: z.number().int().positive(),
        status: z.enum(STATION_STATUSES).nullable().optional(),
        swap: z.object({ exerciseId: z.number().int().positive(), toExerciseId: z.number().int().positive().nullable() }).optional(),
        note: z.object({ text: z.enum(COACH_NOTES), on: z.boolean() }).optional(),
      })
      .safeParse(req.body);
    if (!parsed.success) throw new StationError(BAD_REQUEST, "That change could not be read.");
    await setAthleteDay(practice, parsed.data.athleteId, parsed.data);
    res.json({ ok: true });
  }));

  app.get(`${base}/alternatives/:exerciseId`, stationDevice, guarded(async (req, res) => {
    res.json(await alternativesFor(req.station!.practice, Number(req.params.exerciseId)));
  }));

  app.post(`${base}/rack-block`, stationDevice, guarded(async (req, res) => {
    const { practice } = req.station!;
    mustBeRunning(practice);
    const parsed = z.object({ rack: rackNumber, block: z.number().int().min(0).max(SETS_PER_SAVE_MAX) }).safeParse(req.body);
    if (!parsed.success) throw new StationError(BAD_REQUEST, "Pick a rack.");
    res.json({ rackBlocks: await setRackBlock(practice, parsed.data.rack, parsed.data.block) });
  }));

  app.post(`${base}/guests`, stationDevice, guarded(async (req, res) => {
    const { practice } = req.station!;
    mustBeRunning(practice);
    const parsed = z.object({ name: z.string().trim().min(1).max(NAME_MAX), rack: rackNumber.nullable() }).safeParse(req.body);
    if (!parsed.success) throw new StationError(BAD_REQUEST, "Type a name.");
    const [guest] = await db.insert(weightRoomGuests).values({ practiceId: practice.id, name: parsed.data.name, rack: parsed.data.rack, sets: [] }).returning();
    forget(practice.id);
    res.status(CREATED).json({ id: guest.id });
  }));

  app.post(`${base}/guests/:guestId/sets`, stationDevice, guarded(async (req, res) => {
    const { practice } = req.station!;
    const parsed = z.object({ sets: z.array(setInput).min(1).max(SETS_PER_SAVE_MAX) }).safeParse(req.body);
    if (!parsed.success) throw new StationError(BAD_REQUEST, "That set could not be read. Check the weight and reps.");
    const [guest] = await db.select().from(weightRoomGuests).where(and(eq(weightRoomGuests.id, Number(req.params.guestId)), eq(weightRoomGuests.practiceId, practice.id)));
    if (!guest) throw new StationError(NOT_FOUND, "That name is not on this practice.");
    const typed: WeightRoomGuestSet[] = parsed.data.sets.map((s) => ({ exerciseId: s.exerciseId, setNumber: s.setNumber, reps: s.reps, weight: s.weight, unit: s.unit, missedReps: s.missedReps ?? 0, felt: s.felt ?? null }));
    const kept = (guest.sets ?? []).filter((old) => !typed.some((s) => s.exerciseId === old.exerciseId && s.setNumber === old.setNumber));
    await db.update(weightRoomGuests).set({ sets: [...kept, ...typed.filter((s) => Boolean(s.reps) || Boolean(s.weight))] }).where(eq(weightRoomGuests.id, guest.id));
    forget(practice.id);
    res.json({ written: typed.length });
  }));

  /* ---- the coach ---- */

  /** The practice named in the URL. Each handler then holds its team against the caller with
   * assertOwnsTeam (narrowed for an assigned assistant), so another program's coach gets 404. */
  const practiceById = async (id: number): Promise<Practice | null> => {
    const [practice] = await db.select().from(weightRoomPractices).where(eq(weightRoomPractices.id, id));
    return practice ?? null;
  };
  const notFound = () => new StationError(NOT_FOUND, "Practice not found");

  app.get("/api/coach/weight-room/teams/:teamId/practice", coachOnly, guarded(async (req, res) => {
    const user = reader(req);
    if (!(await assertOwnsTeam(user.id, Number(req.params.teamId)))) throw new StationError(NOT_FOUND, "Team not found");
    const team = await teamFor(user.id, Number(req.params.teamId));
    const practice = await openPractice(team.id);
    res.json({
      settings: {
        stationName: team.stationName?.trim() || team.name,
        codePrefix: cleanPrefix(team.stationCodePrefix) ?? prefixFromName(team.name),
        rackCount: team.stationRackCount ?? DEFAULT_RACKS,
      },
      practice: practice ? { id: practice.id, code: formatCode(practice.codePrefix, practice.codeDigits), date: practice.date } : null,
    });
  }));

  app.post("/api/coach/weight-room/teams/:teamId/station-settings", coachOnly, guarded(async (req, res) => {
    const user = reader(req);
    if (!(await assertOwnsTeam(user.id, Number(req.params.teamId)))) throw new StationError(NOT_FOUND, "Team not found");
    const team = await teamFor(user.id, Number(req.params.teamId));
    const parsed = z
      .object({ stationName: z.string().trim().max(NAME_MAX).optional(), codePrefix: z.string().trim().optional(), rackCount: z.number().int().min(1).max(MAX_RACKS).optional() })
      .safeParse(req.body);
    if (!parsed.success) throw new StationError(BAD_REQUEST, "That could not be saved.");
    const prefix = parsed.data.codePrefix === undefined ? undefined : cleanPrefix(parsed.data.codePrefix);
    if (prefix === null) throw new StationError(BAD_REQUEST, "The code starts with three letters.");
    await db
      .update(teams)
      .set({
        ...(parsed.data.stationName !== undefined ? { stationName: parsed.data.stationName || null } : {}),
        ...(prefix ? { stationCodePrefix: prefix } : {}),
        ...(parsed.data.rackCount !== undefined ? { stationRackCount: parsed.data.rackCount } : {}),
      })
      .where(eq(teams.id, team.id));
    const open = await openPractice(team.id);
    // The letters on a running practice change with them; the numbers stay.
    if (open && prefix) await db.update(weightRoomPractices).set({ codePrefix: prefix }).where(eq(weightRoomPractices.id, open.id));
    if (open) forget(open.id);
    res.json({ ok: true });
  }));

  app.post("/api/coach/weight-room/teams/:teamId/practice", coachOnly, guarded(async (req, res) => {
    const user = reader(req);
    if (!(await assertOwnsTeam(user.id, Number(req.params.teamId)))) throw new StationError(NOT_FOUND, "Team not found");
    const team = await teamFor(user.id, Number(req.params.teamId));
    const today = isoDay.safeParse(req.body?.today);
    const utc = utcToday();
    // The coach's own calendar day, when it is within a day of the server's.
    const date = today.success && today.data >= shiftIsoDate(utc, -1) && today.data <= shiftIsoDate(utc, 1) ? today.data : utc;
    const existing = await openPractice(team.id);
    const prefix = cleanPrefix(team.stationCodePrefix) ?? prefixFromName(team.name);
    const practice =
      existing ??
      (await db.insert(weightRoomPractices).values({ coachId: user.id, teamId: team.id, date, codePrefix: prefix, codeDigits: await freshDigits(prefix) }).returning())[0];
    const { token } = await mintDevice(practice.id, "coach");
    res.status(CREATED).json({ practiceId: practice.id, code: formatCode(practice.codePrefix, practice.codeDigits), token });
  }));

  app.post("/api/coach/weight-room/practices/:practiceId/new-code", coachOnly, guarded(async (req, res) => {
    const user = reader(req);
    const practice = await practiceById(Number(req.params.practiceId));
    if (!practice || !(await assertOwnsTeam(user.id, practice.teamId))) throw notFound();
    const digits = await freshDigits(practice.codePrefix);
    await db.update(weightRoomPractices).set({ codeDigits: digits }).where(eq(weightRoomPractices.id, practice.id));
    forget(practice.id);
    res.json({ code: formatCode(practice.codePrefix, digits) });
  }));

  app.post("/api/coach/weight-room/practices/:practiceId/end", coachOnly, guarded(async (req, res) => {
    const user = reader(req);
    const practice = await practiceById(Number(req.params.practiceId));
    if (!practice || !(await assertOwnsTeam(user.id, practice.teamId))) throw notFound();
    await db.update(weightRoomPractices).set({ endedAt: new Date() }).where(eq(weightRoomPractices.id, practice.id));
    forget(practice.id);
    res.json(await summaryOf({ ...practice, endedAt: new Date() }));
  }));

  app.get("/api/coach/weight-room/practices/:practiceId/summary", coachOnly, guarded(async (req, res) => {
    const user = reader(req);
    const practice = await practiceById(Number(req.params.practiceId));
    if (!practice || !(await assertOwnsTeam(user.id, practice.teamId))) throw notFound();
    res.json(await summaryOf(practice));
  }));

  app.get("/api/coach/weight-room/practices/:practiceId/devices", coachOnly, guarded(async (req, res) => {
    const user = reader(req);
    const practice = await practiceById(Number(req.params.practiceId));
    if (!practice || !(await assertOwnsTeam(user.id, practice.teamId))) throw notFound();
    const rows = await db
      .select()
      .from(weightRoomDevices)
      .where(and(eq(weightRoomDevices.practiceId, practice.id), isNull(weightRoomDevices.revokedAt)))
      .orderBy(weightRoomDevices.id);
    res.json(rows.filter((d) => d.kind !== "coach").map((d) => ({ id: d.id, kind: d.kind, label: d.label, rack: d.rack, lastSeenAt: d.lastSeenAt, lastSavedAt: d.lastSavedAt })));
  }));

  app.post("/api/coach/weight-room/practices/:practiceId/devices/:deviceId", coachOnly, guarded(async (req, res) => {
    const user = reader(req);
    const practice = await practiceById(Number(req.params.practiceId));
    if (!practice || !(await assertOwnsTeam(user.id, practice.teamId))) throw notFound();
    const parsed = z.object({ label: z.string().trim().max(LABEL_MAX).optional(), off: z.boolean().optional() }).safeParse(req.body);
    if (!parsed.success) throw new StationError(BAD_REQUEST, "That could not be saved.");
    await db
      .update(weightRoomDevices)
      .set({ ...(parsed.data.label !== undefined ? { label: parsed.data.label || null } : {}), ...(parsed.data.off ? { revokedAt: new Date() } : {}) })
      .where(and(eq(weightRoomDevices.id, Number(req.params.deviceId)), eq(weightRoomDevices.practiceId, practice.id)));
    res.json({ ok: true });
  }));

  app.post("/api/coach/weight-room/practices/:practiceId/day-changes", coachOnly, guarded(async (req, res) => {
    const user = reader(req);
    const practice = await practiceById(Number(req.params.practiceId));
    if (!practice || !(await assertOwnsTeam(user.id, practice.teamId))) throw notFound();
    const parsed = z
      .object({ exerciseId: z.number().int().positive(), sets: z.number().int().min(1).max(SET_NUMBER_MAX).optional(), reps: z.string().trim().min(1).max(REPS_MAX).optional() })
      .safeParse(req.body);
    if (!parsed.success) throw new StationError(BAD_REQUEST, "Type the sets and reps for today.");
    const { exerciseId, ...change } = parsed.data;
    const dayChanges = { ...(practice.dayChanges ?? {}), [String(exerciseId)]: { ...(practice.dayChanges?.[String(exerciseId)] ?? {}), ...change } };
    await db.update(weightRoomPractices).set({ dayChanges }).where(eq(weightRoomPractices.id, practice.id));
    forget(practice.id);
    res.json({ ok: true });
  }));

  app.post("/api/coach/weight-room/practices/:practiceId/bests/undo", coachOnly, guarded(async (req, res) => {
    const user = reader(req);
    const practice = await practiceById(Number(req.params.practiceId));
    if (!practice || !(await assertOwnsTeam(user.id, practice.teamId))) throw notFound();
    const parsed = z.object({ athleteId: z.number().int().positive(), exerciseId: z.number().int().positive(), setNumber: z.number().int().positive().max(SET_NUMBER_MAX) }).safeParse(req.body);
    if (!parsed.success) throw new StationError(BAD_REQUEST, "That best could not be read.");
    await undoBest(practice, parsed.data.athleteId, parsed.data.exerciseId, parsed.data.setNumber);
    res.json({ ok: true });
  }));

  app.post("/api/coach/weight-room/teams/:teamId/jersey", coachOnly, guarded(async (req, res) => {
    const user = reader(req);
    if (!(await assertOwnsTeam(user.id, Number(req.params.teamId)))) throw new StationError(NOT_FOUND, "Team not found");
    const team = await teamFor(user.id, Number(req.params.teamId));
    const parsed = z.object({ athleteId: z.number().int().positive(), number: z.string().trim().max(JERSEY_MAX).nullable() }).safeParse(req.body);
    if (!parsed.success) throw new StationError(BAD_REQUEST, "A jersey number is up to four characters.");
    const changed = await db
      .update(teamMembers)
      .set({ jerseyNumber: parsed.data.number || null })
      .where(and(eq(teamMembers.teamId, team.id), eq(teamMembers.athleteId, parsed.data.athleteId)))
      .returning({ id: teamMembers.id });
    if (changed.length === 0) throw new StationError(NOT_FOUND, "That athlete is not on this team.");
    const open = await openPractice(team.id);
    if (open) forget(open.id);
    res.json({ ok: true });
  }));

  app.post("/api/coach/weight-room/practices/:practiceId/guests/:guestId/link", coachOnly, guarded(async (req, res) => {
    const user = reader(req);
    const practice = await practiceById(Number(req.params.practiceId));
    if (!practice || !(await assertOwnsTeam(user.id, practice.teamId))) throw notFound();
    const parsed = z.object({ athleteId: z.number().int().positive() }).safeParse(req.body);
    if (!parsed.success) throw new StationError(BAD_REQUEST, "Pick the athlete this is.");
    res.json(await linkGuest(practice, Number(req.params.guestId), parsed.data.athleteId));
  }));
}

/** Test seam: drops every cached roster picture. */
export function clearStationCacheForTests(): void {
  stateCache.clear();
}
