import { useCallback, useEffect, useState } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { CloudUpload, Clock, PauseCircle, Send } from "lucide-react";
import { parseISO } from "date-fns";
import { toast } from "sonner";
import { flushPendingLogs, getPendingLogs } from "@/lib/offline-queue";
import { flushSkillSessions, queuedSkillSessions } from "@/lib/skill-session-sync";
import { waitingRows, type WaitingRow } from "@/lib/waiting-to-send";
import { formatDate, useT } from "@/i18n";

const REFRESH_EVERY_MS = 5000;

function readRows(): WaitingRow[] {
  return waitingRows({ logs: getPendingLogs(), skillSessions: queuedSkillSessions() });
}

/** WHAT ON THIS DEVICE HAS NOT REACHED FORGE YET (2026-11-29).
 *
 *  A set or a skill take that could not be sent is kept on the device and retried on its own. Until
 *  now nothing on screen said so: the only place to see it was the admin-only debug console. This
 *  lists each one, says whether it is waiting for a connection or was held by the server (with the
 *  server's reason), and has one button that tries them all now. It reads the device's own queues,
 *  so it works with no connection, which is exactly when it is needed. */
export function WaitingToSendCard() {
  const t = useT();
  const [rows, setRows] = useState<WaitingRow[]>([]);
  const [sending, setSending] = useState(false);

  const refresh = useCallback(() => setRows(readRows()), []);

  useEffect(() => {
    refresh();
    // The queues drain on their own (reconnect, resume), so the list re-reads itself.
    const timer = setInterval(refresh, REFRESH_EVERY_MS);
    return () => clearInterval(timer);
  }, [refresh]);

  async function sendNow() {
    setSending(true);
    const before = readRows().length;
    try {
      await Promise.all([flushPendingLogs(), flushSkillSessions({ force: true })]);
    } finally {
      const after = readRows();
      setRows(after);
      setSending(false);
      const sent = before - after.length;
      if (after.length === 0) toast.success(t("Everything on this device has been sent."));
      else if (sent > 0) toast.info(t("{sent} sent, {left} still waiting.", { sent, left: after.length }));
      else toast.info(t("Nothing could be sent yet. It stays on this device and keeps trying."));
    }
  }

  function title(row: WaitingRow): string {
    if (row.kind === "workout_day") return t("Workout sets");
    if (row.kind === "sprint") {
      return row.elapsedSeconds != null ? t("Sprint take, {seconds}s", { seconds: row.elapsedSeconds.toFixed(2) }) : t("Sprint take");
    }
    return row.kind === "mechanics" ? t("Mechanics take") : t("Skill take");
  }

  function when(iso: string): string {
    try {
      return formatDate(parseISO(iso), { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
    } catch {
      return iso;
    }
  }

  /** A training date (YYYY-MM-DD) as "Nov 29". */
  function day(isoDate: string): string {
    try {
      return formatDate(parseISO(isoDate), { month: "short", day: "numeric" });
    } catch {
      return isoDate;
    }
  }

  function detail(row: WaitingRow): string {
    const forDay = row.date ? t("For {date}.", { date: day(row.date) }) : "";
    const kept = t("Kept on this device since {when}.", { when: when(row.queuedAt) });
    return [forDay, kept].filter(Boolean).join(" ");
  }

  return (
    <Card className="mb-6" data-testid="waiting-to-send">
      <CardContent className="p-5">
        <div className="mb-3 flex items-center justify-between gap-3">
          <h2 className="flex items-center gap-2 font-display text-lg font-bold">
            <CloudUpload className="h-4 w-4 text-primary" />
            {t("Waiting to Send")}
          </h2>
          {rows.length > 0 && (
            <Button size="sm" variant="outline" onClick={sendNow} disabled={sending}>
              <Send className="h-3.5 w-3.5" />
              {sending ? t("Sending…") : t("Send now")}
            </Button>
          )}
        </div>
        {rows.length === 0 ? (
          <p className="py-4 text-center text-sm text-muted-foreground">
            {t("Nothing waiting. Every set and take on this device has reached Forge.")}
          </p>
        ) : (
          <div className="space-y-2">
            {rows.map((row) => (
              <div key={row.id} className="flex items-start gap-3 rounded-md border border-border p-3">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-primary/15 text-primary">
                  {row.state === "held" ? <PauseCircle className="h-4 w-4" /> : <Clock className="h-4 w-4" />}
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-semibold">{title(row)}</p>
                  <p className="text-xs text-muted-foreground">{detail(row)}</p>
                  <p className="text-xs text-muted-foreground">
                    {row.state === "held"
                      ? row.reason
                        ? t("The server did not take it yet: {reason}", { reason: row.reason })
                        : t("The server did not take it yet. It keeps trying.")
                      : t("Waiting for a connection. It sends on its own.")}
                  </p>
                </div>
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
