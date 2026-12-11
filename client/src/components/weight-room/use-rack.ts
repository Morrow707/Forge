/* THE WEIGHT ROOM STATION: one rack's entry state (2026-12-10).
 *
 * One athlete, Big view and Whole rack "all read and save the same sets", so the athlete who is
 * selected and the weight being entered live here, above the three views, and a coach can switch
 * view in the middle of a set without losing it. */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  PLATES,
  clampBlock,
  programmedCount,
  tapPlate,
  type StationAthleteLift,
  type StationBlock,
  type StationLift,
  type StationLoggedSet,
  type StationRackDetail,
  type StationSetInput,
  type StationState,
  type StationStatus,
} from "@shared/weight-room-station";
import { StationOfflineError, filmSet, setRackBlock, type WaitingSet } from "@/lib/station-api";
import type { T } from "@/i18n";
import {
  MAX_PLATES_PER_SIDE,
  MAX_REPS,
  MAX_SECONDS,
  SECONDS_STEP,
  STEP,
  barOf,
  barsFor,
  clamp,
  entryWeight,
  fixingEntry,
  inUnit,
  nextAtRack,
  nextSetNumber,
  openingEntry,
  personKey,
  setInputFrom,
  withWeight,
  type Entry,
  type RackPerson,
} from "./station-helpers";

/** What every station screen is handed by the page. */
export type StationCtx = {
  t: T;
  state: StationState;
  /** The rack on screen, with sets still waiting on this device laid over it. */
  detail: StationRackDetail | null;
  rack: number;
  openRack: (rack: number) => void;
  waiting: WaitingSet[];
  say: (text: string, gold?: boolean) => void;
  /** Runs one change to the room, says why if it was refused, then re-reads the room. */
  act: (action: () => Promise<unknown>) => Promise<boolean>;
  /** Saves one set and offers Undo for ten seconds. True when the set is kept (sent or waiting). */
  save: (person: RackPerson, set: StationSetInput, said: string) => Promise<boolean>;
  /** Saves a set with no Undo bar: a fix to a saved set, or one row of a whole rack. */
  saveQuiet: (person: RackPerson, set: StationSetInput) => Promise<boolean>;
  doubleTap: (key: string) => boolean;
  refresh: () => Promise<void>;
};

/** How long the screen waits after the last change to a set being fixed before saving it. */
const FIX_SAVE_MS = 700;
const REST_SECONDS = 120;
const MS_PER_SECOND = 1000;

export type RackEntry = ReturnType<typeof useRackEntry>;

const statusOf = (status: StationStatus | null): "out" | "limited" | null => status;

/** The people at a rack, by name, with how many sets each has on the lift on screen. */
function peopleAt(state: StationState, detail: StationRackDetail | null, rack: number, lift: StationLift | undefined): RackPerson[] {
  const doneOf = (id: number, fallback: number) => {
    const mine = detail?.rack === rack ? detail.athletes.find((a) => a.id === id)?.lifts.find((l) => l.exerciseId === lift?.exerciseId) : undefined;
    return mine ? mine.logged.length : fallback;
  };
  const athletes = state.people
    .filter((p) => p.rack === rack)
    .map((p): RackPerson => ({ id: p.id, name: p.name, guest: false, status: statusOf(p.status), blocked: p.blocked, done: doneOf(p.id, p.setsDone) }));
  const guestDone = (id: number, fallback: number) => {
    const mine = detail?.rack === rack ? detail.guests?.find((g) => g.id === id)?.lifts.find((l) => l.exerciseId === lift?.exerciseId) : undefined;
    return mine ? mine.logged.length : fallback;
  };
  const guests = state.guests.filter((g) => g.rack === rack).map((g): RackPerson => ({ id: g.id, name: g.name, guest: true, status: null, blocked: false, done: guestDone(g.id, g.setsDone) }));
  return [...athletes, ...guests].sort((a, b) => a.name.localeCompare(b.name));
}

export function useRackEntry(ctx: StationCtx) {
  const { state, detail, rack, save, saveQuiet, act, say, t } = ctx;
  const blockIndex = clampBlock(state.rackBlocks[String(rack)] ?? 0, state.blocks.length);
  const block: StationBlock | undefined = state.blocks[blockIndex];
  const [liftAt, setLiftAt] = useState(0);
  const lift: StationLift | undefined = block?.lifts[Math.min(liftAt, Math.max(0, (block?.lifts.length ?? 1) - 1))];
  const kind = lift?.kind ?? "bar";
  const people = useMemo(() => peopleAt(state, detail, rack, lift), [state, detail, rack, lift]);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const selected = people.find((p) => personKey(p) === selectedKey) ?? people.find((p) => p.status !== "out") ?? people[0];
  const athleteLift: StationAthleteLift | undefined =
    selected && !selected.guest && detail?.rack === rack ? detail.athletes.find((a) => a.id === selected.id)?.lifts.find((l) => l.exerciseId === lift?.exerciseId) : undefined;
  const [entry, setEntry] = useState<Entry>(() => openingEntry(kind, lift?.reps ?? "", athleteLift));
  const [restEnds, setRestEnds] = useState<Record<string, number>>({});
  const [bump, setBump] = useState(0);

  // The weight area opens afresh for a new athlete, a new lift, or once the rack's numbers
  // arrive. It is left alone while the same athlete is on screen, so a poll never moves it.
  const opening = `${rack}|${selected ? personKey(selected) : ""}|${lift?.exerciseId ?? 0}|${lift?.reps ?? ""}|${athleteLift ? "known" : "unknown"}`;
  useEffect(() => {
    setEntry((prev) => openingEntry(kind, lift?.reps ?? "", athleteLift, prev.barId));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed on who and what is on screen, not on every poll
  }, [opening]);
  useEffect(() => setLiftAt(0), [rack, blockIndex]);

  const weight = entryWeight(entry, kind);
  // A walk-up name has no day in Forge: their sets for this lift are listed off the rack itself,
  // so they can be seen and fixed like anybody's.
  const guestLogged: StationLoggedSet[] =
    selected?.guest && detail?.rack === rack ? (detail.guests?.find((g) => g.id === selected.id)?.lifts.find((l) => l.exerciseId === lift?.exerciseId)?.logged ?? []) : [];
  const logged = selected?.guest ? guestLogged : (athleteLift?.logged ?? []);
  const setNumber = entry.fixing ?? nextSetNumber(logged);
  /** A clip filmed for the set being entered; it is sent once the set has been saved. */
  const [clip, setClip] = useState<File | null>(null);
  const programmedSets = lift?.sets ?? 0;
  const full = selected != null && entry.fixing == null && (selected.done >= programmedSets || selected.status === "out");
  const cannotSave = !selected || !lift || selected.blocked || (athleteLift != null && !athleteLift.onTheirDay);

  const change = useCallback((next: (prev: Entry) => Entry, animate = false) => {
    setEntry(next);
    if (animate) setBump((n) => n + 1);
  }, []);

  const setWeight = (value: number) => change((prev) => withWeight(prev, kind, value), true);
  const step = STEP[entry.unit];

  const plate = (size: number) => {
    // A typed weight the plates could not make gives way to what is on the bar.
    const base = { ...entry, typed: null };
    if (entry.mode === "load" && base.plates.length >= MAX_PLATES_PER_SIDE) {
      say(t("The bar is full"));
      return;
    }
    const plates = tapPlate(base.plates, size, entry.mode);
    change(() => ({ ...base, plates, mode: plates.length === 0 ? "load" : entry.mode }), true);
  };

  const setUnit = (unit: Entry["unit"]) =>
    change((prev) => (prev.unit === unit ? prev : withWeight({ ...prev, unit }, kind, inUnit(entryWeight(prev, kind), prev.unit, unit))));

  const setBar = (barId: string) =>
    change((prev) => {
      const next = { ...prev, barId: { ...prev.barId, [prev.unit]: barId } };
      return prev.typed == null ? next : withWeight(next, kind, prev.typed);
    }, true);

  const reps = (delta: number) =>
    change((prev) => ({ ...prev, reps: clamp(prev.reps + (kind === "time" ? SECONDS_STEP : 1) * delta, 0, kind === "time" ? MAX_SECONDS : MAX_REPS) }));

  const select = (key: string) => setSelectedKey(key);

  const stepAthlete = (delta: number) => {
    const active = people.filter((p) => p.status !== "out");
    if (active.length === 0 || !selected) return;
    const at = active.findIndex((p) => personKey(p) === personKey(selected));
    setSelectedKey(personKey(active[(at + delta + active.length) % active.length]));
  };

  /* ---- fixing a saved set: it saves as it is changed ---- */
  const opened = useRef<string>("");
  useEffect(() => {
    if (entry.fixing == null || !selected || !lift) return undefined;
    const now = JSON.stringify(entry);
    if (opened.current === "") opened.current = now;
    if (opened.current === now) return undefined;
    const timer = window.setTimeout(() => {
      opened.current = now;
      const send = async () => {
        await saveQuiet(selected, setInputFrom(entry, kind, lift.exerciseId, entry.fixing ?? setNumber));
        await ctx.refresh();
      };
      void send();
    }, FIX_SAVE_MS);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the entry is what is being watched
  }, [entry]);

  const fix = (number: number) => {
    const set = logged.find((s) => s.setNumber === number);
    if (!set || set.filmed) return;
    opened.current = "";
    setEntry((prev) => fixingEntry(kind, set, prev));
  };

  const doneFixing = async () => {
    if (selected && lift && entry.fixing != null) await saveQuiet(selected, setInputFrom(entry, kind, lift.exerciseId, entry.fixing));
    await ctx.refresh();
    opened.current = "";
    setEntry((prev) => openingEntry(kind, lift?.reps ?? "", athleteLift, prev.barId));
    say(t("Set fixed"));
  };

  const saveNext = async () => {
    if (cannotSave || !selected || !lift || full) return;
    const who = selected;
    const input = setInputFrom(entry, kind, lift.exerciseId, setNumber);
    const said = t("Saved {name} {set}", { name: who.name, set: kind === "time" ? `${entry.reps}s` : `${weight ? String(weight) : "BW"} × ${entry.reps}` });
    setRestEnds((prev) => ({ ...prev, [String(rack)]: Date.now() + REST_SECONDS * MS_PER_SECOND }));
    const counted = people.map((p) => (personKey(p) === personKey(who) ? { ...p, done: p.done + 1 } : p));
    setSelectedKey(nextAtRack(counted, personKey(who), lift.sets));
    // The same athlete again (alone at the rack): the weight stays, the marks on the set do not.
    setEntry((prev) => ({ ...prev, missed: 0, felt: null, reps: programmedCount(lift.reps) }));
    const kept = await save(who, input, said);
    const filmed = clip;
    setClip(null);
    if (!filmed || who.guest) return;
    if (!kept) {
      say(t("The set was not saved, so the clip was not sent."));
      return;
    }
    try {
      const sent = await filmSet(who.id, lift.exerciseId, input.setNumber, filmed);
      say(sent.attached ? t("Clip saved with {name}'s set", { name: who.name }) : t("Clip saved to {name}'s videos", { name: who.name }));
      await ctx.refresh();
    } catch (err) {
      say(err instanceof StationOfflineError ? t("No connection, so the clip was not sent. The set is saved.") : t(err instanceof Error ? err.message : "The clip could not be saved."));
    }
  };

  const setBlock = (delta: number) => act(() => setRackBlock(rack, blockIndex + delta));

  return {
    blockIndex,
    block,
    lift,
    liftAt,
    setLiftAt,
    kind,
    people,
    selected,
    athleteLift,
    entry,
    change,
    weight,
    logged,
    setNumber,
    full,
    cannotSave,
    step,
    bump,
    bar: barOf(entry),
    bars: barsFor(entry.unit),
    plates: PLATES[entry.unit],
    restEndsAt: restEnds[String(rack)] ?? null,
    clip,
    setClip,
    setWeight,
    plate,
    setUnit,
    setBar,
    reps,
    select,
    stepAthlete,
    fix,
    doneFixing,
    saveNext,
    setBlock,
  };
}
