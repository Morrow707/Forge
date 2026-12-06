import { useEffect, useRef, useState } from "react";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { AlertTriangle, Circle, Loader2, X } from "lucide-react";
import { useAvBodyTracking } from "@/lib/use-av-body-tracking";
import { AvCameraChrome } from "@/components/av-camera-chrome";
import { lidarFloorWitness } from "@/lib/lidar-floor-witness";
import { legLengthFromTake, type LegLengthReading } from "@/lib/leg-length-from-take";
import { logDebug } from "@/lib/debug-console";
import { msg, useT } from "@/i18n";

// A few seconds of the athlete standing still is plenty: the leg does not change length.
const RECORD_MS = 3000;
const DECIMALS = 10;
const oneDecimal = (n: number) => Math.round(n * DECIMALS) / DECIMALS;

const UNREAD_SENTENCE: Record<NonNullable<LegLengthReading["unreadBecause"]>, string> = {
  no_lidar: msg("LiDAR gave no distance on this take, so there is no leg length. Type it in instead."),
  legs_not_seen: msg("The hips and ankles were not seen clearly on this take, so there is no leg length. Type it in instead."),
};

/** Leg length for the Y-Balance screen from Apple's body tracker and the LiDAR floor ruler, with
 * no ARKit (Scott, 2026-12-06). The number is a starting value for the box beside it, which the
 * coach can change, and typing always works without this. */
export function AvLegLengthCaptureDialog({
  open,
  onOpenChange,
  onUseLength,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onUseLength: (inches: number) => void;
}) {
  const t = useT();
  const {
    containerRef,
    error,
    supported,
    recording,
    analyzing,
    startRecording,
    cancelRecording,
    stopRecordingAndAnalyze,
  } = useAvBodyTracking(open);
  const [reading, setReading] = useState<LegLengthReading | null>(null);
  const recordTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!open) {
      if (recordTimeoutRef.current) clearTimeout(recordTimeoutRef.current);
      setReading(null);
    }
  }, [open]);

  useEffect(
    () => () => {
      if (recordTimeoutRef.current) clearTimeout(recordTimeoutRef.current);
    },
    [],
  );

  function startCapture() {
    setReading(null);
    startRecording({ lidarFloorScan: true });
    recordTimeoutRef.current = setTimeout(() => void finishRecording(), RECORD_MS);
  }

  async function finishRecording() {
    if (recordTimeoutRef.current) clearTimeout(recordTimeoutRef.current);
    const captured = await stopRecordingAndAnalyze();
    if (!captured) return;
    const lidar = lidarFloorWitness({
      recording: captured.recordingStats,
      activeFormat: captured.captureDeviceInfo.activeFormat,
      frames: captured.rawFrames,
      heightIn: null,
      feetStayOnTheFloor: true,
      standsUpright: true,
    });
    const result = legLengthFromTake(captured.rawFrames, lidar.estimate?.scale ?? null);
    logDebug(
      "SCREEN",
      `leg length: ${result.inches != null ? oneDecimal(result.inches) : "none"} in (left ${result.left != null ? oneDecimal(result.left) : "-"}, right ${result.right != null ? oneDecimal(result.right) : "-"}); lidar ${lidar.estimate ? "read" : `none (${captured.recordingStats.lidarFloorUnavailableBecause ?? "no reading"})`}; frames ${captured.rawFrames.length}`,
    );
    setReading(result);
  }

  const recordLabel = [
    { when: recording, label: msg("Recording...") },
    { when: analyzing, label: msg("Measuring...") },
    { when: true, label: msg("Record") },
  ].find((s) => s.when)!.label;

  function closeDialog() {
    if (recordTimeoutRef.current) clearTimeout(recordTimeoutRef.current);
    if (recording) void cancelRecording();
    onOpenChange(false);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        overlayClassName="bg-transparent backdrop-blur-none"
        className="inset-0 top-0 left-0 h-screen w-screen max-w-none max-h-none translate-x-0 translate-y-0 gap-0 rounded-none border-0 bg-transparent backdrop-blur-none p-0 overflow-hidden [&>button]:hidden"
      >
        <div className="relative h-full w-full">
          <div ref={containerRef} className="absolute inset-0" style={{ background: "transparent" }}>
            <AvCameraChrome containerRef={containerRef} active={open} />
            <button
              type="button"
              aria-label={t("Close")}
              onClick={closeDialog}
              className="absolute right-3 top-[max(0.75rem,env(safe-area-inset-top))] z-10 flex h-9 w-9 items-center justify-center rounded-full bg-black/50 text-white backdrop-blur-sm transition-colors hover:bg-black/70"
            >
              <X className="h-5 w-5" />
            </button>

            {!reading && !recording && !analyzing && (
              <div className="absolute inset-x-4 top-14 rounded-md bg-black/60 px-3 py-2 text-center text-xs text-white backdrop-blur-sm">
                {t("Stand still with the hips and feet in frame, then record a few seconds.")}
              </div>
            )}

            {recording && (
              <div className="absolute bottom-24 left-0 right-0 h-1.5 bg-white/20">
                <div
                  className="h-full bg-primary transition-[width] ease-linear"
                  style={{ width: "100%", transitionDuration: `${RECORD_MS}ms` }}
                />
              </div>
            )}

            {analyzing && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-black/60">
                <div className="h-8 w-8 animate-spin rounded-full border-2 border-teal-400 border-t-transparent" />
                <p className="text-sm text-white">{t("Measuring...")}</p>
              </div>
            )}

            {error && (
              <div className="absolute inset-x-4 top-1/2 -translate-y-1/2 flex items-center gap-2 rounded-md bg-destructive/90 px-3 py-2 text-sm text-white">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                {error}
              </div>
            )}
            {supported === false && (
              <div className="absolute inset-x-4 top-1/2 -translate-y-1/2 rounded-md bg-destructive/90 px-3 py-2 text-sm text-white">
                {t("Camera tracking isn't supported on this device.")}
              </div>
            )}

            {reading && (
              <div className="absolute inset-x-4 bottom-24 space-y-1 rounded-lg border border-white/20 bg-black/70 p-3 text-sm text-white backdrop-blur-sm">
                {reading.inches != null ? (
                  <>
                    <p className="font-semibold">{t("Leg length: {inches} in", { inches: oneDecimal(reading.inches) })}</p>
                    <p className="text-xs text-white/70">
                      {t("Left {left}, right {right}", {
                        left: reading.left != null ? oneDecimal(reading.left) : "-",
                        right: reading.right != null ? oneDecimal(reading.right) : "-",
                      })}
                    </p>
                    <p className="text-xs text-white/70">
                      {t("Measured hip joint to ankle joint, which reads a little shorter than a tape from the front of the hip bone to the inner ankle. Change it if you measured with a tape.")}
                    </p>
                  </>
                ) : (
                  <p>{reading.unreadBecause ? t(UNREAD_SENTENCE[reading.unreadBecause]) : null}</p>
                )}
              </div>
            )}
          </div>

          <div className="absolute inset-x-0 bottom-0 z-10 flex flex-wrap items-center justify-center gap-2 bg-gradient-to-t from-black/80 via-black/40 to-transparent px-3 pb-[max(1rem,env(safe-area-inset-bottom))] pt-8">
            {reading?.inches == null ? (
              <Button size="lg" onClick={startCapture} disabled={recording || analyzing || !!error || supported === false}>
                {recording || analyzing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Circle className="h-4 w-4 fill-current" />}
                {t(recordLabel)}
              </Button>
            ) : (
              <>
                <Button variant="outline" onClick={startCapture}>
                  {t("Retry")}
                </Button>
                <Button
                  onClick={() => {
                    if (reading.inches != null) onUseLength(oneDecimal(reading.inches));
                    onOpenChange(false);
                  }}
                >
                  {t("Use this length")}
                </Button>
              </>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
