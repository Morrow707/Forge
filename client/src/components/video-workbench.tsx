import { useState } from "react";
import { Clapperboard } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { VideoCompareDialog } from "@/components/video-compare";
import { SessionRecorderControls } from "@/components/session-recorder-controls";
import { CameraMetricCaveat } from "@/components/camera-metric-caveat";
import { useCameraAccess } from "@/hooks/use-camera-access";
import type { CompareSubject } from "@/components/clip-picker";

import { useT } from "@/i18n";
/** WHAT A FREE AGENT CAN DO WITH THEIR OWN FOOTAGE, now that the coach cards are gone.
 *
 * The three review cards were removed for a Free Agent because every one of them ended at a
 * coach who does not exist -- a list that can never fill, a breakdown whose purpose is sending
 * it somewhere, a request with no recipient. This is what replaces them, and it deliberately
 * ends somewhere real: their own phone.
 *
 * Two of their clips side by side, stepped through together. The card's sentence was corrected
 * 2026-12-22: it promised "a reference clip" (a Free Agent has no way to add one) and "Forge keeps
 * no copy" (Save as review stores the review on Forge). It now says what the screen does.
 *
 * ACCESS IS THE CAMERA'S (Scott, 2026-10-03: "there are 3 tiers, built on purpose, and
 * anyone being coached gets it already"). It was its own $14.99 add-on until then. The
 * workbench rides with the camera entitlement, which the server answers through
 * useCameraAccess: a coached athlete, a coach, an admin, or a Free Agent on AI Coach + Video.
 */
export function VideoWorkbenchCard() {
  const [open, setOpen] = useState(false);
  const camera = useCameraAccess();

  // Unknown is not yes. Drawing this before the answer lands flashes a bought feature at
  // somebody who has not bought it.
  if (camera.allowed !== true) return null;
  return <WorkbenchBody open={open} setOpen={setOpen} subject={{ kind: "self" }} />;
}

/** THE COACH'S COPY, and it needs no entitlement.
 *
 * A coach is not buying the camera back from us -- video review is what the coach product IS,
 * and the add-on exists so a Free Agent with no coach can do for themselves what a coach would
 * otherwise do for them. Gating this would charge a coach for their own tool.
 *
 * Same workbench, same recorder, one difference: the clips on each side are the ATHLETE's,
 * because that is whose lift is being reviewed.
 */
export function CoachVideoWorkbenchCard({
  athleteId,
  athleteName,
}: {
  athleteId: number;
  athleteName: string;
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  return (
    <WorkbenchBody
      open={open}
      setOpen={setOpen}
      subject={{ kind: "roster", athleteId, athleteName }}
      heading={t("Video analysis, {athleteName}", { athleteName })}
    />
  );
}

function WorkbenchBody({
  open,
  setOpen,
  subject,
  heading = "Video analysis",
}: {
  open: boolean;
  setOpen: (open: boolean) => void;
  subject: CompareSubject;
  heading?: string;
}) {
  const t = useT();
  return (
    <>
      <Card>
        <CardContent className="space-y-3 p-5">
          <div className="flex items-start gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-md bg-primary/15 text-primary">
              <Clapperboard className="h-5 w-5" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="font-semibold">{heading}</p>
              <p className="text-sm text-muted-foreground">
                {t("Put two clips side by side, step through them together and mark sync points. Save it as a review to draw on it; saved reviews are kept in Forge.")}
              </p>
            </div>
          </div>
          {/* The numbers on screen are still the uncalibrated ones. What is sold here is the
              video work; the measurements carry the same warning they carry everywhere. */}
          <CameraMetricCaveat />
          <Button type="button" onClick={() => setOpen(true)}>
            {t("Open video analysis")}
          </Button>
        </CardContent>
      </Card>
      <VideoCompareDialog
        open={open}
        onOpenChange={setOpen}
        subject={subject}
        title={heading}
        footer={<SessionRecorderControls />}
      />
    </>
  );
}
