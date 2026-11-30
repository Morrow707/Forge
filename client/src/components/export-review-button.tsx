import { useState } from "react";
import { Download, ShieldAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { toast } from "sonner";
import { useMutation, useQuery } from "@tanstack/react-query";
import { apiRequest, getJson, resolveApiUrl, authHeaders } from "@/lib/queryClient";
import { copyToClipboard } from "@/lib/clipboard";
import {
  renderReviewToBlob,
  exportFileName,
  pickExportMimeType,
  MAX_EXPORT_SECONDS,
  type ExportSources,
} from "@/lib/review-export";
import { translate, useT } from "@/i18n";

/**
 * BURN THIS REVIEW INTO A FILE AND GET A LINK (Phase 5 of docs/video-review-plan.md).
 *
 * The only place a review leaves the platform, and the only reason a rendered video exists at
 * all. Three things are deliberately in the way of a single tap:
 *
 *  - The render runs in REAL TIME, so the button says how long it will take before it starts.
 *    A progress bar that appears without warning on a three-minute review reads as a hang.
 *  - A MINOR needs an explicit confirmation that guardian consent covers sharing the video.
 *    The server refuses without it -- this dialog is where the coach reads what they are
 *    confirming, not a checkbox that makes the refusal go away.
 *  - The link EXPIRES. Saying so at the moment it is handed over is the only time the coach is
 *    actually thinking about it.
 */
/** The link as somebody outside Forge can open it. On the website the API address is a bare
 * path, so the copied "link" was `/api/review-exports/…` with no site in front of it. */
export function absoluteShareUrl(shareUrl: string): string {
  return new URL(resolveApiUrl(shareUrl), window.location.origin).toString();
}

type ExportRow = { id: number; createdAt: string; expiresAt: string; revokedAt: string | null };

/**
 * The links made for one review, each with a way to withdraw it. The dialog that makes a link has
 * always said "you can revoke it", the server has had the route since exports existed, and no
 * screen offered it.
 */
function ReviewShareLinks({ reviewId, refreshKey }: { reviewId: number; refreshKey: number }) {
  const t = useT();
  const links = useQuery<ExportRow[]>({
    queryKey: [`/api/coach/video-reviews/${reviewId}/exports`, refreshKey],
    queryFn: () => getJson(`/api/coach/video-reviews/${reviewId}/exports`),
  });
  const revoke = useMutation({
    mutationFn: (id: number) => apiRequest("POST", `/api/coach/review-exports/${id}/revoke`),
    onSuccess: () => {
      toast.success(t("Link withdrawn. It no longer opens for anyone."));
      void links.refetch();
    },
    onError: () => toast.error(t("Couldn't withdraw that link. Try again.")),
  });
  if (links.isError) return <p className="text-xs text-muted-foreground">{t("Couldn't load this review's share links.")}</p>;
  const live = (links.data ?? []).filter((l) => !l.revokedAt && new Date(l.expiresAt).getTime() > Date.now());
  if (live.length === 0) return null;
  return (
    <ul className="space-y-1" data-testid="review-share-links">
      {live.map((l) => (
        <li key={l.id} className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
          <span>
            {t("Share link made {made}, open until {until}", {
              made: t.date(l.createdAt, { day: "numeric", month: "short" }),
              until: t.date(l.expiresAt, { day: "numeric", month: "short" }),
            })}
          </span>
          <Button size="sm" variant="ghost" disabled={revoke.isPending} onClick={() => revoke.mutate(l.id)}>
            {t("Withdraw")}
          </Button>
        </li>
      ))}
    </ul>
  );
}

export function ExportReviewButton({
  review,
  sources,
}: {
  review: { id: number; title: string; athleteId: number | null };
  /** Deferred, because the media elements only exist once the player has rendered. */
  sources: () => ExportSources;
}) {
  const t = useT();
  const [confirming, setConfirming] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [shareUrl, setShareUrl] = useState<string | null>(null);
  const [linksVersion, setLinksVersion] = useState(0);

  const supported = pickExportMimeType() !== null;

  async function run() {
    setConfirming(false);
    setProgress(0);
    try {
      const { blob, mimeType } = await renderReviewToBlob(sources(), (p) =>
        setProgress(p.total > 0 ? p.seconds / p.total : 0),
      );
      const form = new FormData();
      form.append("video", blob, exportFileName(review.title, mimeType));
      // The confirmation travels with the upload: the server is what refuses a minor's export
      // without it, so it is the request that has to carry it, not a piece of client state.
      if (review.athleteId != null) form.append("guardianConsentConfirmed", "true");
      const res = await fetch(resolveApiUrl(`/api/coach/video-reviews/${review.id}/export`), {
        method: "POST",
        body: form,
        credentials: "include",
        // The iPhone app signs in with a token, not the cookie: without it this upload is a 401.
        headers: authHeaders(),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { message?: string } | null;
        throw new Error(body?.message ?? translate("The export could not be saved."));
      }
      const saved = (await res.json()) as { shareUrl: string; expiresAt: string };
      setShareUrl(saved.shareUrl);
      setLinksVersion((v) => v + 1);
      toast.success(t("Export ready. The link expires — see the dialog."));
    } catch (err) {
      // The review itself is untouched by a failed export, and saying so is the difference
      // between "try again" and "did I just lose my work".
      toast.error(
        err instanceof Error
          ? t("{message} Your review is unchanged.", { message: t(err.message) })
          : t("Couldn't export this review. Your review is unchanged."),
      );
    } finally {
      setProgress(null);
    }
  }

  if (!supported) {
    // Said plainly rather than drawn as a button that fails on tap. Older WebViews and some
    // desktop browsers have no canvas recording at all.
    return (
      <p className="text-xs text-muted-foreground">
        {t("This device can't burn a review into a video file. Open the review on a phone or in Chrome to export it.")}
      </p>
    );
  }

  return (
    <div className="space-y-2">
      <Button
        size="sm"
        variant="outline"
        disabled={progress !== null}
        onClick={() => setConfirming(true)}
      >
        <Download className="h-3.5 w-3.5" />
        {progress === null ? t("Export video") : t("Rendering… {pct}%", { pct: Math.round(progress * 100) })}
      </Button>
      {progress !== null && (
        <p className="text-xs text-muted-foreground">
          {t("The review is playing through to record it — keep this screen open.")}
        </p>
      )}
      <ReviewShareLinks reviewId={review.id} refreshKey={linksVersion} />

      <Dialog open={confirming} onOpenChange={setConfirming}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("Export this review as a video?")}</DialogTitle>
            <DialogDescription asChild>
              <div className="space-y-2 text-sm">
                <p>
                  {t(
                    "The review plays through to record it, so this takes as long as the review itself (up to {minutes} minutes). Keep the screen open.",
                    { minutes: Math.round(MAX_EXPORT_SECONDS / 60) },
                  )}
                </p>
                <p>
                  {t("You'll get a link that anyone you send it to can open, with no Forge account. It expires, and you can revoke it.")}
                </p>
                {review.athleteId != null && (
                  <p className="flex gap-2 rounded-md border border-amber-500/40 bg-amber-500/5 p-2">
                    <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" />
                    <span>
                      {t("This is footage of one of your athletes. If they are under 18, exporting confirms that the guardian consent on file covers sharing this video outside Forge.")}
                    </span>
                  </p>
                )}
              </div>
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirming(false)}>
              {t("Cancel")}
            </Button>
            <Button onClick={() => void run()}>{t("Export")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={shareUrl !== null} onOpenChange={(o: boolean) => !o && setShareUrl(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("Your share link")}</DialogTitle>
            <DialogDescription asChild>
              <div className="space-y-2 text-sm">
                <p>{t("Anyone with this link can watch the review. It expires, and you can revoke it.")}</p>
                <code className="block break-all rounded bg-muted p-2 text-xs">
                  {shareUrl ? absoluteShareUrl(shareUrl) : ""}
                </code>
              </div>
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              onClick={() => {
                if (shareUrl) void copyToClipboard(absoluteShareUrl(shareUrl));
              }}
            >
              {t("Copy link")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
