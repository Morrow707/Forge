/**
 * The app's own wiring for the skill-session queue (skill-session-queue.ts holds the rules):
 * the real POST, localStorage, the debug console, and the four moments a queued take is retried
 * -- startup, the browser coming online, the phone's network changing, and the app resuming.
 * Same four as startOfflineLogSync, for the reason written there: on iOS the app stays resident,
 * so a take queued in a gym with no signal never sees an "online" event at home.
 */
import { App } from "@capacitor/app";
import { Network } from "@capacitor/network";
import { logDebug } from "@/lib/debug-console";
import { apiRequest, queryClient } from "@/lib/queryClient";
import {
  SKILL_SESSION_URL,
  flushSkillSessionsWith,
  readQueue,
  saveSkillSessionWith,
  type SkillSaveResult,
  type SkillSessionBody,
} from "@/lib/skill-session-queue";

const deps = {
  post: (body: SkillSessionBody) => apiRequest("POST", SKILL_SESSION_URL, body),
  storage: {
    getItem: (key: string) => localStorage.getItem(key),
    setItem: (key: string, value: string) => localStorage.setItem(key, value),
  },
  now: () => Date.now(),
  log: (message: string) => logDebug("SAVE", message),
};

/** Save a sprint or mechanics take: sent now, or kept on this device and sent later. */
export function saveSkillSession(body: SkillSessionBody): Promise<SkillSaveResult> {
  return saveSkillSessionWith(deps, body);
}

let flushing = false;

/** Send what is queued. One run at a time; a second trigger while one is in flight is dropped. */
export async function flushSkillSessions(options: { force?: boolean } = {}): Promise<void> {
  if (flushing) return;
  flushing = true;
  try {
    const sent = await flushSkillSessionsWith(deps, options);
    if (sent > 0) void queryClient.invalidateQueries({ queryKey: ["/api/athlete/skill-day"] });
  } finally {
    flushing = false;
  }
}

/** The takes waiting on this device, for the screen that lists them. */
export function queuedSkillSessions() {
  return readQueue(deps.storage);
}

export function startSkillSessionSync(): void {
  void flushSkillSessions();
  window.addEventListener("online", () => void flushSkillSessions());
  Network.addListener("networkStatusChange", (status) => {
    if (status.connectionType !== "none") void flushSkillSessions();
  });
  App.addListener("resume", () => void flushSkillSessions());
}
