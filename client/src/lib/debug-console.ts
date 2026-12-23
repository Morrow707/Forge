// A temporary, app-wide version of the same buffered-log pattern that just
// found the containerRef race in the AR tracker dialogs (see native-ar-preview.ts's
// pollDiagnosticLog/logDiag comments) -- generalized here to cover the rest
// of the app (auth, navigation) instead of just the camera, so the same
// "make the phone the diagnostic tool" approach works for the password-save
// investigation too. Meant to be removed once these are actually diagnosed,
// not a permanent feature -- see DebugConsole's own comment.
export type DebugEntry = { t: number; tag: string; message: string };

const MAX_ENTRIES = 400;
// THE CONSOLE SURVIVES A FORCE CLOSE. Scott, 2026-09-28, twice: the debug console was the only
// record of a save chain and of a 31-second "Finishing", and a force close took it. Four hundred
// short lines fit comfortably in localStorage; the write is best-effort and wrapped, because a
// console that can throw is worse than one that forgets.
const STORAGE_KEY = "forge.debugConsole";
const buffer: DebugEntry[] = loadPersisted();
const listeners = new Set<(entries: DebugEntry[]) => void>();
let persistTimer: ReturnType<typeof setTimeout> | null = null;

function loadPersisted(): DebugEntry[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const entries = parsed.filter(
      (e): e is DebugEntry => e && typeof e.t === "number" && typeof e.tag === "string" && typeof e.message === "string",
    );
    // A marker so a reader can tell the previous launch's lines from this one's.
    entries.push({ t: Date.now(), tag: "APP", message: "---- app relaunched; lines above are from the previous run ----" });
    return entries.slice(-MAX_ENTRIES);
  } catch {
    return [];
  }
}

function persistSoon(): void {
  if (persistTimer) return;
  persistTimer = setTimeout(() => {
    persistTimer = null;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(buffer));
    } catch {
      // Out of storage or storage blocked -- the in-memory console still works.
    }
  }, 250);
}

// THE LINES THAT EXPLAIN A LOSS ARE KEPT IN A LIST OF THEIR OWN.
//
// Scott, 2026-12-22, build 1000: four press videos did not reach the server and the console's
// 400 lines covered about three minutes of a filming day, so the lines saying why were gone
// before he opened it. The main buffer stays what it is (everything, short-lived). This second
// list takes only the lines worth reading a day later: every failure, every refused, queued,
// held, skipped or dropped save, and EVERY video outcome, good or bad. It has its own storage
// key, is written at once (a force close right after a failure must not lose the line that
// says so), and survives a relaunch.
//
// IT IS SMALL ON PURPOSE. The web view's store is about 5MB and a full store is what stopped a
// queued set being written (the eviction ladder in offline-queue.ts). 300 lines of at most 400
// characters is under 150KB at its fullest, and nothing that makes room for a queued save needs
// to remove it: a failed write here is swallowed and the in-memory list still shows.
export const KEPT_MAX_ENTRIES = 300;
export const KEPT_MAX_MESSAGE_CHARS = 400;
export const KEPT_STORAGE_KEY = "forge.debugConsole.kept";
const KEPT_WORDS =
  /fail|error|refus|reject|queued|held|dropped|kept|permanent|retry|skipped|\b409\b|could not|cannot|lost|timed out|stall|unreachable|offline/i;

/** Whether a line belongs in the long-lived list. Pure, so the rule is tested by calling it. */
export function isWorthKeeping(tag: string, message: string): boolean {
  if (tag === "VIDEO") return true;
  return KEPT_WORDS.test(message);
}

const kept: DebugEntry[] = loadKept();
const keptListeners = new Set<(entries: DebugEntry[]) => void>();

function loadKept(): DebugEntry[] {
  try {
    const raw = localStorage.getItem(KEPT_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (e): e is DebugEntry => e && typeof e.t === "number" && typeof e.tag === "string" && typeof e.message === "string",
      )
      .slice(-KEPT_MAX_ENTRIES);
  } catch {
    return [];
  }
}

function keep(entry: DebugEntry): void {
  const message =
    entry.message.length > KEPT_MAX_MESSAGE_CHARS ? `${entry.message.slice(0, KEPT_MAX_MESSAGE_CHARS)}…` : entry.message;
  kept.push({ t: entry.t, tag: entry.tag, message });
  if (kept.length > KEPT_MAX_ENTRIES) kept.splice(0, kept.length - KEPT_MAX_ENTRIES);
  try {
    localStorage.setItem(KEPT_STORAGE_KEY, JSON.stringify(kept));
  } catch {
    // Out of storage or storage blocked. The list in memory still shows; nothing waits on this.
  }
  const snapshot = [...kept];
  keptListeners.forEach((l) => l(snapshot));
}

export function logDebug(tag: string, message: string): void {
  const entry = { t: Date.now(), tag, message };
  buffer.push(entry);
  if (buffer.length > MAX_ENTRIES) buffer.shift();
  const snapshot = [...buffer];
  listeners.forEach((l) => l(snapshot));
  persistSoon();
  if (isWorthKeeping(tag, message)) keep(entry);
}

export function subscribeKeptDebug(listener: (entries: DebugEntry[]) => void): () => void {
  keptListeners.add(listener);
  listener([...kept]);
  return () => {
    keptListeners.delete(listener);
  };
}

/** Clears the long-lived list. Its own act: clearing the main console never clears this. */
export function clearKeptDebug(): void {
  kept.length = 0;
  try {
    localStorage.removeItem(KEPT_STORAGE_KEY);
  } catch {
    // nothing to clear
  }
  keptListeners.forEach((l) => l([]));
}

export function subscribeDebug(listener: (entries: DebugEntry[]) => void): () => void {
  listeners.add(listener);
  listener([...buffer]);
  return () => {
    listeners.delete(listener);
  };
}

export function clearDebug(): void {
  buffer.length = 0;
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // nothing to clear
  }
  const snapshot: DebugEntry[] = [];
  listeners.forEach((l) => l(snapshot));
}
