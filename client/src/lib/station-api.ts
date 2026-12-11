/* THE WEIGHT ROOM STATION'S DATA LAYER (2026-12-10).
 *
 * A rack tablet has nobody signed in. It holds a TOKEN it was given for typing the practice code,
 * and every call here sends that token in one header (STATION_TOKEN_HEADER). The server reads the
 * header on the station's own routes and nowhere else.
 *
 * Three things live in this browser's storage, each for a reason:
 *  - the token, so a tablet that joined reopens without retyping the code;
 *  - the last roster and rack it was shown, so it reopens with no connection;
 *  - SETS THAT HAVE NOT REACHED THE SERVER. A set is written here first and removed only when the
 *    server has answered that it was saved. Nothing typed is dropped: a set the server will not
 *    take stays in the list and is tried again, and the screen shows how many are waiting. */
import { resolveApiUrl } from "@/lib/queryClient";
import {
  STATION_TOKEN_HEADER,
  type StationRackDetail,
  type StationSetInput,
  type StationState,
  type StationStatus,
} from "@shared/weight-room-station";

const TOKEN_KEY = "forge:weight-room:token";
const STATE_KEY = "forge:weight-room:state";
const RACK_KEY = "forge:weight-room:rack";
const QUEUE_KEY = "forge:weight-room:waiting-sets";
const BASE = "/api/public/weight-room";
const UNAUTHORIZED = 401;

export class StationApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

/** The request never reached Forge: the tablet is offline, or the server is restarting. */
export class StationOfflineError extends Error {}

function read<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function write(key: string, value: unknown): void {
  try {
    if (value == null) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage full or blocked: the station still works while it has a connection.
  }
}

export const stationToken = () => read<string>(TOKEN_KEY);
export const setStationToken = (token: string | null) => write(TOKEN_KEY, token);

/** Leaves the weight room on this device: the token and what was remembered go. Sets still
 * waiting are KEPT, with the token they were typed under, and are sent on the next open. */
export function leaveStation(): void {
  write(TOKEN_KEY, null);
  write(STATE_KEY, null);
  write(RACK_KEY, null);
}

async function call<T>(method: "GET" | "POST", path: string, body?: unknown, token = stationToken()): Promise<T> {
  const headers: Record<string, string> = { ...(token ? { [STATION_TOKEN_HEADER]: token } : {}), ...(body === undefined ? {} : { "Content-Type": "application/json" }) };
  const response = await fetch(resolveApiUrl(`${BASE}${path}`), { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }).catch(() => null);
  if (!response) throw new StationOfflineError("No connection");
  const payload = (await response.json().catch(() => null)) as { message?: string } | null;
  if (!response.ok) throw new StationApiError(response.status, payload?.message ?? "Something went wrong. Try again.");
  return payload as T;
}

/** Types the code for today. A phone that is already signed in to Forge says so, so the coach's
 * list shows it as a phone. */
export async function joinStation(code: string, phone: boolean): Promise<void> {
  const { token } = await call<{ token: string }>("POST", "/join", { code, phone }, null);
  setStationToken(token);
}

export const cachedState = () => read<StationState>(STATE_KEY);
export const cachedRack = () => read<StationRackDetail>(RACK_KEY);

/** The roster and the day. Remembered, so the tablet reopens offline; a token the server no
 * longer knows clears itself so the code screen comes back. */
export async function fetchState(): Promise<StationState> {
  try {
    const state = await call<StationState>("GET", "/state");
    write(STATE_KEY, state);
    return state;
  } catch (err) {
    if (err instanceof StationApiError && err.status === UNAUTHORIZED) leaveStation();
    throw err;
  }
}

export async function fetchRack(rack: number): Promise<StationRackDetail> {
  const detail = await call<StationRackDetail>("GET", `/rack/${rack}`);
  write(RACK_KEY, detail);
  return detail;
}

export const setDeviceRack = (rack: number | null, label?: string) => call<{ ok: true }>("POST", "/device", { rack, ...(label === undefined ? {} : { label }) });
export const placeAthlete = (athleteId: number, rack: number | null) => call<{ ok: true }>("POST", "/place", { athleteId, rack });
export const setAthleteStatus = (athleteId: number, status: StationStatus | null) => call<{ ok: true }>("POST", "/athlete-day", { athleteId, status });
export const swapLift = (athleteId: number, exerciseId: number, toExerciseId: number | null) =>
  call<{ ok: true }>("POST", "/athlete-day", { athleteId, swap: { exerciseId, toExerciseId } });
export const fetchAlternatives = (exerciseId: number) => call<{ exerciseId: number; name: string }[]>("GET", `/alternatives/${exerciseId}`);
export const setRackBlock = (rack: number, block: number) => call<{ rackBlocks: Record<string, number> }>("POST", "/rack-block", { rack, block });
export const addGuest = (name: string, rack: number | null) => call<{ id: number }>("POST", "/guests", { name, rack });
/** Puts one of the coach's note chips on an athlete for today, or takes it off. */
export const setAthleteNote = (athleteId: number, text: string, on: boolean) => call<{ ok: true }>("POST", "/athlete-day", { athleteId, note: { text, on } });

/** Sends a clip filmed at the rack for a set that has been saved. It is filed as the athlete's
 * own footage. A clip is too large to keep on the device, so with no connection it is not sent
 * and the caller says so; the set itself is unaffected. */
export async function filmSet(athleteId: number, exerciseId: number, setNumber: number, clip: File): Promise<{ attached: boolean }> {
  const token = stationToken();
  const body = new FormData();
  body.append("athleteId", String(athleteId));
  body.append("exerciseId", String(exerciseId));
  body.append("setNumber", String(setNumber));
  body.append("video", clip);
  const response = await fetch(resolveApiUrl(`${BASE}/film`), { method: "POST", headers: token ? { [STATION_TOKEN_HEADER]: token } : {}, body }).catch(() => null);
  if (!response) throw new StationOfflineError("No connection");
  const payload = (await response.json().catch(() => null)) as { message?: string; attached?: boolean } | null;
  if (!response.ok) throw new StationApiError(response.status, payload?.message ?? "The clip could not be saved.");
  return { attached: Boolean(payload?.attached) };
}

/* ---------------------------------------------------------------- sets that are waiting */

export type WaitingSet = {
  /** Unique on this device, so a retry can be matched to what it retried. */
  key: string;
  token: string;
  /** An athlete's id, or a walk-up name's id when `guest` is true. */
  who: number;
  guest: boolean;
  set: StationSetInput;
  /** Set once the server has refused it; it is still retried. */
  refused?: string;
};

export const waitingSets = () => read<WaitingSet[]>(QUEUE_KEY) ?? [];

const waitingKey = (who: number, guest: boolean, set: StationSetInput) => `${guest ? "g" : "a"}:${who}:${set.exerciseId}:${set.setNumber}`;

/** Writes a set to this device first. A newer entry for the same athlete, lift and set number
 * replaces the older one, so fixing a set that has not been sent yet sends only the fix. */
export function rememberSet(who: number, guest: boolean, set: StationSetInput): WaitingSet | null {
  const token = stationToken();
  if (!token) return null;
  const entry: WaitingSet = { key: waitingKey(who, guest, set), token, who, guest, set };
  write(QUEUE_KEY, [...waitingSets().filter((w) => w.key !== entry.key), entry]);
  return entry;
}

function forgetSet(entry: WaitingSet): void {
  // Only when what is stored is still what was sent: a fix typed during the request stays.
  write(
    QUEUE_KEY,
    waitingSets().filter((w) => !(w.key === entry.key && JSON.stringify(w.set) === JSON.stringify(entry.set))),
  );
}

function markRefused(entry: WaitingSet, reason: string): void {
  write(
    QUEUE_KEY,
    waitingSets().map((w) => (w.key === entry.key ? { ...w, refused: reason } : w)),
  );
}

async function sendOne(entry: WaitingSet): Promise<boolean> {
  const path = entry.guest ? `/guests/${entry.who}/sets` : "/sets";
  const body = entry.guest ? { sets: [entry.set] } : { athleteId: entry.who, sets: [entry.set] };
  try {
    await call("POST", path, body, entry.token);
    forgetSet(entry);
    return true;
  } catch (err) {
    if (err instanceof StationApiError) markRefused(entry, err.message);
    return false;
  }
}

let flushing: Promise<number> | null = null;

/** Sends everything waiting, one at a time and in order. Returns how many are still waiting.
 * Calls made while a send is running share that send. */
export function flushWaitingSets(): Promise<number> {
  flushing ??= (async () => {
    try {
      await waitingSets().reduce<Promise<void>>(async (before, entry) => {
        await before;
        await sendOne(entry);
      }, Promise.resolve());
      return waitingSets().length;
    } finally {
      flushing = null;
    }
  })();
  return flushing;
}

/** Saves one set: remembered on the device, then sent. True when the server has it. */
export async function saveSet(who: number, guest: boolean, set: StationSetInput): Promise<boolean> {
  const entry = rememberSet(who, guest, set);
  if (!entry) return false;
  await flushWaitingSets();
  return !waitingSets().some((w) => w.key === entry.key);
}
