import { useState } from "react";
import { Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { apiRequest } from "@/lib/queryClient";
import { useT } from "@/i18n";

/**
 * DELETE A SAVED REVIEW (2026-12-23). Two taps, because it cannot be undone and it takes the
 * review away from an athlete it was shared with: the first tap asks, the second deletes. Only
 * the person who made the review is drawn this button; the route checks that again.
 */
export function DeleteReviewButton({
  reviewId,
  filedWith,
  onDeleted,
}: {
  reviewId: number;
  filedWith: "coach" | "self";
  onDeleted?: () => void;
}) {
  const t = useT();
  const [asking, setAsking] = useState(false);
  const [deleting, setDeleting] = useState(false);

  async function remove() {
    setDeleting(true);
    try {
      const url = filedWith === "coach" ? `/api/coach/video-reviews/${reviewId}` : `/api/athlete/self-reviews/${reviewId}`;
      await apiRequest("DELETE", url);
      toast.success(t("Review deleted."));
      onDeleted?.();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("Couldn't delete that review."));
    } finally {
      setDeleting(false);
      setAsking(false);
    }
  }

  if (!asking) {
    return (
      <Button size="sm" variant="ghost" onClick={() => setAsking(true)} data-testid={`delete-review-${reviewId}`} aria-label={t("Delete review")}>
        <Trash2 className="h-3.5 w-3.5" />
      </Button>
    );
  }
  return (
    <span className="flex items-center gap-1">
      <Button size="sm" variant="destructive" disabled={deleting} onClick={() => void remove()} data-testid={`confirm-delete-review-${reviewId}`}>
        {deleting ? t("Deleting...") : t("Delete for good")}
      </Button>
      <Button size="sm" variant="ghost" disabled={deleting} onClick={() => setAsking(false)}>
        {t("Keep")}
      </Button>
    </span>
  );
}
