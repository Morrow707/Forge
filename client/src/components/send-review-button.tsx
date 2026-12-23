import { useState } from "react";
import { Send } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { apiRequest } from "@/lib/queryClient";
import { summarizeSend, type SendRecipient } from "@/lib/video-home";
import { useT } from "@/i18n";

/**
 * SEND TO ATHLETE (2026-12-22). One tap shares the saved review in the app and emails a link to
 * it. The server decides who is written to: the athlete, and for a minor the linked parent or
 * guardian as well (13 to 17) or only (under 13). What actually went out is said back, because
 * "sent" over an email that could not be delivered is how a coach stops chasing.
 */
export function SendReviewButton({ reviewId, onSent }: { reviewId: number; onSent?: () => void }) {
  const t = useT();
  const [sending, setSending] = useState(false);

  async function send() {
    setSending(true);
    try {
      const res = await apiRequest("POST", `/api/coach/video-reviews/${reviewId}/send`);
      const answer = (await res.json()) as { recipients: SendRecipient[]; athleteName: string };
      const { emailed, appOnly, guardians } = summarizeSend(answer.recipients);
      const name = answer.athleteName;
      if (emailed > 0 && appOnly === 0) {
        toast.success(
          guardians > 0
            ? t("Shared with {name} in the app. Emailed, including their parent or guardian.", { name })
            : t("Shared with {name} in the app and emailed.", { name }),
        );
      } else if (emailed > 0) {
        toast.message(t("Shared with {name} in the app. Some emails could not be sent.", { name }));
      } else {
        toast.message(t("Shared with {name} in the app. No email could be sent.", { name }));
      }
      onSent?.();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("Couldn't send that review."));
    } finally {
      setSending(false);
    }
  }

  return (
    <Button size="sm" variant="ghost" disabled={sending} onClick={() => void send()} data-testid={`send-review-${reviewId}`}>
      <Send className="h-3.5 w-3.5" />
      {sending ? t("Sending...") : t("Send to athlete")}
    </Button>
  );
}
