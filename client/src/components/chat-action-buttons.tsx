import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useLocation } from "wouter";
import { ArrowRight, Check } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ApiError, apiRequest } from "@/lib/queryClient";
import { useT } from "@/i18n";
import type { ChatAction } from "@shared/coach-chat-actions";

/**
 * The buttons under an AI coach reply (2027-01-01): a page to open, or one change the person
 * makes by tapping it (moving today's workout). A change is sent to the calendar's own route,
 * which keeps its own rules; a refusal is shown in its own words and the button stays.
 */
export function ChatActionButtons({ actions }: { actions: ChatAction[] }) {
  const t = useT();
  const qc = useQueryClient();
  const [, navigate] = useLocation();
  const [done, setDone] = useState<ReadonlySet<number>>(new Set());
  const [busy, setBusy] = useState<number | null>(null);

  const run = async (action: ChatAction, at: number) => {
    if (action.kind === "link") return navigate(action.href);
    setBusy(at);
    try {
      await apiRequest("POST", action.api, action.body);
      setDone(new Set([...done, at]));
      toast.success(t(action.done));
      void qc.invalidateQueries();
    } catch (err) {
      toast.error(err instanceof ApiError && err.message ? t(err.message) : t("Could not do that. Try again."));
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="mt-2 space-y-2" data-testid="chat-actions">
      {actions.map((action, at) => (
        <Button
          key={`${action.label}-${at}`}
          type="button"
          size="sm"
          variant="outline"
          className="h-auto min-h-8 w-full justify-between whitespace-normal py-1.5 text-left text-foreground"
          disabled={busy === at || done.has(at)}
          onClick={() => void run(action, at)}
          data-testid={`chat-action-${action.kind}`}
        >
          {action.label}
          {done.has(at) ? <Check className="h-4 w-4 shrink-0" /> : <ArrowRight className="h-4 w-4 shrink-0" />}
        </Button>
      ))}
    </div>
  );
}
