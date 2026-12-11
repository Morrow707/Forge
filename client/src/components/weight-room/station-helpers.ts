/* THE WEIGHT ROOM STATION: the small rules the screens share (2026-12-10).
 *
 * The plate arithmetic, the kinds of lift and the payload shapes are in
 * shared/weight-room-station.ts and are used from there. This file holds only what is about the
 * SCREEN: the double tap, which athlete is next, the team's colours as CSS variables, the entry
 * a rack screen is editing. */
import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import {
  BARS,
  PLATES,
  convertWeight,
  formatWeight,
  loadedWeight,
  platesFor,
  programmedCount,
  roundToLoadable,
  type BarChoice,
  type Feel,
  type LiftKind,
  type StationAthleteLift,
  type StationLoggedSet,
  type StationRackDetail,
  type StationSetInput,
  type StationState,
  type StationUnit,
} from "@shared/weight-room-station";
import type { WaitingSet } from "@/lib/station-api";

/* ---------------------------------------------------------------- times and limits */

/** Two taps on the same control inside this long are a double tap. */
export const DOUBLE_TAP_MS = 600;
export const TOAST_MS = 2600;
export const UNDO_MS = 10000;
/** The Undo bar stays a moment past its ten seconds, so a late tap is answered in words. */
export const UNDO_GRACE_MS = 2500;
export const STATE_POLL_MS = 12000;
export const FLUSH_MS = 15000;
export const MAX_WEIGHT = 1500;
export const MAX_REPS = 30;
export const MAX_SECONDS = 600;
export const SECONDS_STEP = 5;
/** The most plates a side of the bar holds on the drawing. */
export const MAX_PLATES_PER_SIDE = 14;
export const NAME_MATCHES_SHOWN = 8;
export const PERCENT = 100;

/** The smallest jump per unit, for the − and + buttons. */
export const STEP: Record<StationUnit, number> = { lbs: 5, kg: 2.5 }; // eslint-disable-line ts-patterns/no-magic-numbers -- the smallest loadable jump per unit, the same as the shared rounding rule
export const UNIT_SHORT: Record<StationUnit, string> = { lbs: "lb", kg: "kg" };
/** Dumbbell weights offered as one tap, in pounds. */
export const DUMBBELL_PICKS_LBS = [20, 30, 40, 50, 60, 70]; // eslint-disable-line ts-patterns/no-magic-numbers -- the common dumbbell pairs on a rack

/* ---------------------------------------------------------------- the double tap */

/** Returns a function that is true on the second tap of the same key inside DOUBLE_TAP_MS.
 * A single tap calls `onSingle` (the "Double tap to change it" message). */
export function useDoubleTap(onSingle: () => void) {
  const last = useRef<{ key: string; at: number } | null>(null);
  return useCallback(
    (key: string) => {
      const now = Date.now();
      const prior = last.current;
      if (prior && prior.key === key && now - prior.at < DOUBLE_TAP_MS) {
        last.current = null;
        return true;
      }
      last.current = { key, at: now };
      onSingle();
      return false;
    },
    [onSingle],
  );
}

/* ---------------------------------------------------------------- night and light */

const lightNow = () => typeof document !== "undefined" && document.documentElement.classList.contains("light");

/** "day" when the app is in its light theme, "board" (night) otherwise. Follows the class
 * lib/theme.ts puts on <html>, and a change made while the station is open. */
export function useStationLook(): "board" | "day" {
  const [light, setLight] = useState(lightNow);
  useEffect(() => {
    const observer = new MutationObserver(() => setLight(lightNow()));
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    return () => observer.disconnect();
  }, []);
  return light ? "day" : "board";
}

/* ---------------------------------------------------------------- team colours */

const HEX_RADIX = 16;
const RED_SHIFT = 16;
const GREEN_SHIFT = 8;
const CHANNEL_MASK = 255;
const RED_WEIGHT = 0.299;
const GREEN_WEIGHT = 0.587;
const BLUE_WEIGHT = 0.114;
const PALE = 0.6;
// A six digit hex colour. Accepts "#1d4ed8"; rejects "#fff" and "blue".
// https://regex101.com/?regex=%5E%23%5B0-9a-fA-F%5D%7B6%7D%24&flags=&testString=%231d4ed8
const HEX_COLOUR = /^#[0-9a-fA-F]{6}$/;

function luminance(hex: string): number {
  const n = parseInt(hex.slice(1), HEX_RADIX);
  return (RED_WEIGHT * (n >> RED_SHIFT) + GREEN_WEIGHT * ((n >> GREEN_SHIFT) & CHANNEL_MASK) + BLUE_WEIGHT * (n & CHANNEL_MASK)) / CHANNEL_MASK;
}

/** The team's two colours as the station's CSS variables, the way the mock's setBrand does:
 * main on buttons and selection, second on lit numbers, black lettering on a pale main colour.
 * No colours (or one that is not a hex colour) leaves Forge ember, which the stylesheet holds. */
export function brandStyle(colours: StationState["colours"] | undefined): CSSProperties {
  if (!colours || !HEX_COLOUR.test(colours.main) || !HEX_COLOUR.test(colours.second)) return {};
  return {
    "--brand": colours.main,
    "--lit": colours.second,
    "--on": luminance(colours.main) > PALE ? "#111" : "#fff",
    "--hi": `color-mix(in srgb,${colours.main},#fff 24%)`,
    "--lo": `color-mix(in srgb,${colours.main},#000 40%)`,
  } as CSSProperties;
}

/* ---------------------------------------------------------------- the name across the top */

const NAME_FILL = 0.985;
const NAME_FLOOR_PX = 12;
const NAME_DEFAULT_PX = 60;
const TENTHS = 10;

/** One line, as large as the space allows, shrunk only when it has to be (the mock's fitName). */
export function useFitName(text: string) {
  const ref = useRef<HTMLHeadingElement | null>(null);
  useEffect(() => {
    const fit = () => {
      const h = ref.current;
      const box = h?.parentElement;
      if (!h || !box) return;
      const max = parseFloat(getComputedStyle(h).getPropertyValue("--nm")) || NAME_DEFAULT_PX;
      h.style.fontSize = `${max}px`;
      const available = box.clientWidth * NAME_FILL;
      if (h.scrollWidth > available) h.style.fontSize = `${Math.max(NAME_FLOOR_PX, Math.floor(((max * available) / h.scrollWidth) * TENTHS) / TENTHS)}px`;
    };
    fit();
    window.addEventListener("resize", fit);
    const afterFonts = async () => {
      await document.fonts?.ready;
      fit();
    };
    void afterFonts();
    return () => window.removeEventListener("resize", fit);
  }, [text]);
  return ref;
}

/* ---------------------------------------------------------------- weights on the screen */

export const clamp = (value: number, low: number, high: number) => Math.min(Math.max(value, low), high);

export const barsFor = (unit: StationUnit): BarChoice[] => BARS[unit];

/** What the weight area holds while a set is being entered. */
export type Entry = {
  unit: StationUnit;
  /** The chosen bar's id, per unit. */
  barId: Record<StationUnit, string>;
  plates: number[];
  /** A typed weight the plates cannot make exactly, or any weight on a lift with no bar. */
  typed: number | null;
  mode: "load" | "deload";
  reps: number;
  missed: number;
  felt: Feel | null;
  /** The set number being fixed, when a saved set was tapped. */
  fixing: number | null;
};

export const barOf = (entry: Pick<Entry, "unit" | "barId">): BarChoice => barsFor(entry.unit).find((b) => b.id === entry.barId[entry.unit]) ?? barsFor(entry.unit)[0];

export const entryWeight = (entry: Entry, kind: LiftKind): number => {
  if (entry.typed != null) return entry.typed;
  return kind === "bar" ? loadedWeight(barOf(entry).weight, entry.plates) : 0;
};

/** Puts a weight on the entry: on a barbell the plates that make it (and the typed number when
 * they cannot make it exactly); on anything else just the number. */
export function withWeight(entry: Entry, kind: LiftKind, weight: number): Entry {
  const w = clamp(Number.isFinite(weight) ? weight : 0, 0, MAX_WEIGHT);
  if (kind !== "bar") return { ...entry, plates: [], typed: w };
  const bar = barOf(entry).weight;
  const plates = platesFor(w, bar, PLATES[entry.unit]).slice(0, MAX_PLATES_PER_SIDE);
  return { ...entry, plates, typed: loadedWeight(bar, plates) === w ? null : w };
}

export const inUnit = (weight: number, from: StationUnit, to: StationUnit) => (from === to ? weight : roundToLoadable(convertWeight(weight, from, to), to));

const lastOf = <T,>(items: readonly T[]): T | undefined => items[items.length - 1];

export const setWeightOf = (set: StationLoggedSet): number => Number(set.weight ?? 0) || 0;
export const setCountOf = (set: StationLoggedSet): number => programmedCount(set.reps);

const DEFAULT_BARS: Record<StationUnit, string> = { lbs: BARS.lbs[0].id, kg: BARS.kg[0].id };

/** How the weight area opens for an athlete: their last set today, else their target, else the
 * empty bar; reps at what the coach programmed. */
export function openingEntry(kind: LiftKind, programmedReps: string, lift: StationAthleteLift | undefined, barId: Record<StationUnit, string> = DEFAULT_BARS): Entry {
  const unit = lift?.unit ?? "lbs";
  const blank: Entry = { unit, barId, plates: [], typed: null, mode: "load", reps: programmedCount(programmedReps), missed: 0, felt: null, fixing: null };
  const last = lift ? lastOf(lift.logged) : undefined;
  if (last) return withWeight(blank, kind, inUnit(setWeightOf(last), last.unit ?? unit, unit));
  if (lift?.target != null) return withWeight(blank, kind, lift.target);
  return kind === "bar" ? blank : withWeight(blank, kind, 0);
}

/** A saved set opened to be fixed. */
export function fixingEntry(kind: LiftKind, set: StationLoggedSet, from: Entry): Entry {
  const unit = set.unit ?? from.unit;
  return { ...withWeight({ ...from, unit, mode: "load" }, kind, setWeightOf(set)), reps: setCountOf(set), missed: set.missedReps, felt: set.felt, fixing: set.setNumber };
}

/** The set as the server takes it. Timed work is saved as seconds ("30s") with no weight; a
 * bodyweight lift carries a weight only when one was added. */
export function setInputFrom(entry: Entry, kind: LiftKind, exerciseId: number, setNumber: number): StationSetInput {
  const weight = entryWeight(entry, kind);
  const noWeight = kind === "time" || (kind === "bw" && weight === 0);
  return {
    exerciseId,
    setNumber,
    reps: kind === "time" ? `${entry.reps}s` : String(entry.reps),
    weight: noWeight ? null : formatWeight(weight),
    unit: entry.unit,
    missedReps: entry.missed,
    felt: entry.felt,
  };
}

/** The first set number nothing is saved on yet. */
export function nextSetNumber(logged: readonly StationLoggedSet[]): number {
  const taken = new Set(logged.map((s) => s.setNumber));
  const gap = Array.from({ length: logged.length }, (_, i) => i + 1).find((n) => !taken.has(n));
  return gap ?? logged.length + 1;
}

/** "225 × 5", "30s", "BW × 8". */
export function setText(set: StationLoggedSet, kind: LiftKind): string {
  if (kind === "time") return `${setCountOf(set)}s`;
  const weight = setWeightOf(set);
  const shown = weight === 0 ? "BW" : `${formatWeight(weight)}${set.unit === "kg" ? " kg" : ""}`;
  return `${shown} × ${setCountOf(set)}`;
}

/* ---------------------------------------------------------------- sets still on the device */

/** The rack as the server sent it, with the sets this device has not sent yet laid over it, so
 * a tablet with no connection still shows what was typed. A waiting undo (no reps, no weight)
 * takes the set away. */
export function withWaitingSets(detail: StationRackDetail | null, waiting: readonly WaitingSet[]): StationRackDetail | null {
  if (!detail || waiting.length === 0) return detail;
  const laidOver = <L extends { exerciseId: number; logged: StationLoggedSet[] }>(who: number, guest: boolean, lift: L): L => {
    const mine = waiting.filter((w) => w.guest === guest && w.who === who && w.set.exerciseId === lift.exerciseId);
    if (mine.length === 0) return lift;
    const kept = lift.logged.filter((s) => !mine.some((w) => w.set.setNumber === s.setNumber));
    const added = mine
      .filter((w) => w.set.reps != null || w.set.weight != null)
      .map(
        (w): StationLoggedSet => ({
          setNumber: w.set.setNumber,
          reps: w.set.reps,
          weight: w.set.weight,
          unit: w.set.unit,
          filmed: false,
          best: false,
          missedReps: w.set.missedReps ?? 0,
          felt: w.set.felt ?? null,
          fromPhone: false,
          speedMps: null,
        }),
      );
    return { ...lift, logged: [...kept, ...added].sort((a, b) => a.setNumber - b.setNumber) };
  };
  return {
    ...detail,
    athletes: detail.athletes.map((athlete) => ({ ...athlete, lifts: athlete.lifts.map((lift) => laidOver(athlete.id, false, lift)) })),
    // A rack remembered from before walk-up sets were listed has no guests on it.
    guests: (detail.guests ?? []).map((guest) => ({ ...guest, lifts: guest.lifts.map((lift) => laidOver(guest.id, true, lift)) })),
  };
}

/* ---------------------------------------------------------------- who is next */

export type RackPerson = { id: number; name: string; guest: boolean; status: "out" | "limited" | null; blocked: boolean; done: number };

/** After a save: the next athlete at the rack who is on the fewest sets and still has sets to
 * do, going round from the one who just lifted (the mock's nextIn). */
export function nextAtRack(people: readonly RackPerson[], afterKey: string, sets: number): string {
  const active = people.filter((p) => p.status !== "out");
  if (active.length === 0) return afterKey;
  const from = active.findIndex((p) => personKey(p) === afterKey);
  const fewest = Math.min(...active.map((p) => p.done));
  const order = Array.from({ length: active.length }, (_, i) => active[(from + 1 + i) % active.length]);
  const next = order.find((p) => p.done === fewest && p.done < sets);
  return next ? personKey(next) : afterKey;
}

export const personKey = (person: { id: number; guest: boolean }) => `${person.guest ? "g" : "a"}:${person.id}`;
