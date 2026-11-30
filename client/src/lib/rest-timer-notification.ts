/**
 * THE REST TIMER'S OWN NOTIFICATION, SCHEDULED ON THE PHONE (2026-11-30).
 *
 * Scott: "build the local notification so it works without the server." The lock-screen alert was
 * a push the SERVER sent when its own timer ran out: it needed a signal in the weight room, push
 * switched on for the account, and a server that did not restart during the rest (every deploy
 * restarts it). This hands the alert to the phone itself: iOS is told at the start of the rest to
 * show "Rest Over" at the end time, and does so whether the app is open, in the background or the
 * phone is locked, with no network at all.
 *
 * - Native app only. On the web there is no such thing, and the server push stays the alert.
 * - If the phone will not schedule it (notifications not allowed, the plugin missing on an older
 *   build), `scheduleRestOverNotification` answers false and the caller falls back to the server
 *   push, exactly as before. Nothing about the timer itself depends on any of this.
 * - One notification, one fixed id: starting a new rest replaces the last one, never stacks.
 * - The plugin is loaded on first use, so it is not in the app's first download.
 */
import { Capacitor } from "@capacitor/core";

const REST_OVER_NOTIFICATION_ID = 7301;
const MS_PER_SECOND = 1000;

export type RestAlertWords = { title: string; body: string };

/** Which alert backs a rest: the phone's own, or the server's push. Pure, for the test. */
export function restAlertPlan(input: { native: boolean; localScheduled: boolean }): "local" | "server" {
  return input.native && input.localScheduled ? "local" : "server";
}

/** When the phone should show it. */
export function restOverAt(nowMs: number, seconds: number): Date {
  return new Date(nowMs + seconds * MS_PER_SECOND);
}

async function plugin() {
  return (await import("@capacitor/local-notifications")).LocalNotifications;
}

/** Asks the phone to show the alert `seconds` from now. True when it is scheduled. */
export async function scheduleRestOverNotification(seconds: number, words: RestAlertWords): Promise<boolean> {
  if (!Capacitor.isNativePlatform() || !(seconds > 0)) return false;
  try {
    const LocalNotifications = await plugin();
    const asked = await LocalNotifications.checkPermissions();
    // Asked once, at the first rest: starting a timer is the moment the alert is wanted.
    const allowed = asked.display === "granted" ? asked : asked.display === "denied" ? asked : await LocalNotifications.requestPermissions();
    if (allowed.display !== "granted") return false;
    await LocalNotifications.cancel({ notifications: [{ id: REST_OVER_NOTIFICATION_ID }] });
    await LocalNotifications.schedule({
      notifications: [
        {
          id: REST_OVER_NOTIFICATION_ID,
          title: words.title,
          body: words.body,
          schedule: { at: restOverAt(Date.now(), seconds), allowWhileIdle: true },
        },
      ],
    });
    return true;
  } catch {
    return false;
  }
}

/** Takes the pending alert back: the rest was skipped, or the app is open and rings by itself. */
export async function cancelRestOverNotification(): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  try {
    const LocalNotifications = await plugin();
    await LocalNotifications.cancel({ notifications: [{ id: REST_OVER_NOTIFICATION_ID }] });
  } catch {
    // Nothing pending, or no plugin on this build: there is nothing to take back.
  }
}
