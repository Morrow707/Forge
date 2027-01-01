/* eslint-disable ts-patterns/no-magic-numbers -- JSX in this repo's own style */
/**
 * OLD WORKOUTS ON THE CALENDAR (2026-12-31). Scott: "I want ... the history to belong where it
 * belongs so date, date needs to correspond to the workout." An imported workout is drawn on the
 * day it was done, in its own grey, beside whatever else that day holds. It is never training
 * Forge counts: it opens a read-only list of the sets, labelled with where they came from.
 *
 * The athlete's own calendar only. A page composes this layer's events with its calendar events
 * and sends a click here first (`owns`).
 */
import { useMemo, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { parseISO } from "date-fns";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { getJson } from "@/lib/queryClient";
import type { CalendarEventItem } from "@shared/calendar-events";
import type { ImportedHistorySummary, ImportedSession } from "@/components/imported-history-section";
import { useT } from "@/i18n";

const KEY_PREFIX = "before-forge-";
const HISTORY_URL = "/api/athlete/imported-history";

export function useImportedWorkoutsLayer(range: { start: string; end: string }): {
  events: CalendarEventItem[];
  /** True for an event this layer drew, so the page sends its click here. */
  owns: (ev: CalendarEventItem) => boolean;
  onEventClick: (ev: CalendarEventItem) => void;
  dialog: ReactNode;
} {
  const t = useT();
  // The same read the Full Lift History page makes, so the two never disagree.
  const { data } = useQuery<ImportedHistorySummary>({ queryKey: [HISTORY_URL], queryFn: () => getJson(HISTORY_URL) });
  const [open, setOpen] = useState<ImportedSession | null>(null);

  const inRange = useMemo(
    () => (data?.sessions ?? [])
      .map((session, index) => ({ session, key: `${KEY_PREFIX}${index}` }))
      .filter(({ session }) => Boolean(range.start && range.end) && session.date >= range.start && session.date <= range.end),
    [data, range.start, range.end],
  );

  const events = useMemo<CalendarEventItem[]>(() => inRange.map(({ session, key }, i) => ({
    key,
    source: "forge",
    // Negative, so it can never be mistaken for a stored event's id.
    id: -(i + 1),
    title: session.workoutLabel ? t("Before Forge: {workout}", { workout: session.workoutLabel }) : t("Before Forge: imported workout"),
    label: "other",
    customLabel: t("Before Forge"),
    color: "slate",
    date: session.date,
    startTime: null,
    endTime: null,
    startsAt: null,
    endsAt: null,
    allDay: true,
    location: null,
    note: null,
    teamId: null,
    teamName: null,
    calendarName: null,
    canEdit: false,
  })), [inRange, t]);

  return {
    events,
    owns: (ev) => ev.key.startsWith(KEY_PREFIX),
    onEventClick: (ev) => setOpen(inRange.find((s) => s.key === ev.key)?.session ?? null),
    dialog: open ? (
      <Dialog open onOpenChange={(next) => !next && setOpen(null)}>
        <DialogContent className="max-h-[85dvh] max-w-md overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              {t.date(parseISO(open.date), { weekday: "short", month: "short", day: "numeric", year: "numeric" })}
              {open.workoutLabel && ` · ${open.workoutLabel}`}
            </DialogTitle>
            <DialogDescription>
              {open.programName ? `${open.programName} · ` : ""}
              {t("Imported from {app}", { app: open.sourceApp })}
              {open.addedByCoach && ` · ${t("Added by your coach")}`}
              {". "}
              {t("From before Forge: shown for your history, and not counted toward comparisons with other athletes.")}
            </DialogDescription>
          </DialogHeader>
          <ul className="space-y-1.5 text-sm">
            {open.lifts.map((l) => (
              <li key={l.exerciseName} className="flex items-baseline justify-between gap-3">
                <span className="font-medium">{t.exercise(l.exerciseName)}</span>
                <span className="text-right text-muted-foreground">
                  {l.sets.map((x) => `${x.sets > 1 ? `${x.sets} × ` : ""}${x.reps} @ ${x.weight} ${x.unit}`).join(", ")}
                </span>
              </li>
            ))}
          </ul>
        </DialogContent>
      </Dialog>
    ) : null,
  };
}
