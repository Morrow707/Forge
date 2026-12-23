import { useLocation, useParams } from "wouter";
import { AppShell } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { lazyDialog } from "@/components/lazy-dialog";
import { useAuth } from "@/hooks/use-auth";
import { reviewLinkTarget } from "@/lib/video-review-link";
import { useT } from "@/i18n";

const VideoReviewPlayerDialog = lazyDialog(async () => {
  const m = await import("@/components/video-review-player");
  return { default: m.VideoReviewPlayerDialog };
});

/**
 * WHERE A REVIEW LINK LANDS (2026-12-22). The "your coach reviewed your clip" notification has
 * pointed at /athlete/video-reviews/:id since it was written and no route answered it; the email
 * "Send to athlete" writes uses the same address, and a parent's uses the guardian one. The
 * reader signs in first (ProtectedRoute), and the server decides whether this review is theirs
 * to watch: the athlete's own shared reviews, or a linked child's.
 */
export default function VideoReviewLinkPage() {
  const t = useT();
  const { user } = useAuth();
  const [, navigate] = useLocation();
  const params = useParams<{ id: string; athleteId?: string }>();
  const target = reviewLinkTarget(user?.role ?? "", params);

  const card = (
    <Card className="mx-auto max-w-xl">
      <CardContent className="space-y-3 p-5">
        <p className="font-semibold">{t("Video review")}</p>
        <p className="text-sm text-muted-foreground">{t("The review opens here. Close it to go back.")}</p>
        <Button type="button" variant="outline" onClick={() => navigate(target.back)}>
          {t("Back")}
        </Button>
      </CardContent>
    </Card>
  );

  const player = (
    <VideoReviewPlayerDialog open onOpenChange={(o) => !o && navigate(target.back)} fetchUrl={target.fetchUrl} />
  );

  // A guardian never draws the app shell (they have their own dashboard header).
  if (user?.role === "guardian") {
    return (
      <div className="min-h-screen bg-background p-4">
        {card}
        {player}
      </div>
    );
  }
  return (
    <AppShell title={t("Video review")}>
      {card}
      {player}
    </AppShell>
  );
}
