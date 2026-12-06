import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { PhotoUploadField } from "@/components/photo-upload-field";
import type { CapturedPhoto } from "@/lib/photo-capture";
import { apiRequest, ApiError, getJson } from "@/lib/queryClient";
import { toast } from "sonner";
import { parseISO, formatISO } from "date-fns";
import { Plus, ClipboardCheck, AlertTriangle, Camera, PenLine, Loader2, Ruler } from "lucide-react";
import {
  resolveMovementScreenUnitLabel,
  formatMovementScreenScore,
  Y_BALANCE_DIRECTIONS,
  type MovementScreenChange,
  type YBalanceSide,
} from "@shared/movement-screen";
import { OverheadSquatCaptureDialog } from "@/components/overhead-squat-capture-dialog";
import { AvOverheadSquatCaptureDialog } from "@/components/av-overhead-squat-capture-dialog";
import { AvLegLengthCaptureDialog } from "@/components/av-leg-length-capture-dialog";
import { isAvPreviewPlatform } from "@/lib/native-av-preview";
import { isArMeasureSupported, measureWithAR } from "@/lib/ar-measure";
import { ReadFailed } from "@/components/read-failed";
import { useT } from "@/i18n";

type Battery = { id: number; name: string; isForgeOfficial: boolean; editable: boolean };
type BatteryTest = {
  testKey: string;
  label: string;
  category: string;
  scoreType: "grade_0_3" | "distance_in" | "time_sec" | "asymmetry_pct";
  unitLabel: string | null;
  side: "bilateral" | "unilateral";
  instructions: string | null;
};
type ScreenSummary = {
  id: number;
  date: string;
  captureMethod: string;
  testCount: number;
  flaggedCount: number;
};
type ScreenResult = {
  id: number;
  testKey: string;
  label: string;
  category: string;
  scoreType: BatteryTest["scoreType"];
  unitLabel: string | null;
  side: "left" | "right" | null;
  scoreValue: number;
  flagged: boolean;
  pain: boolean;
  notes: string | null;
  correctives: { id: number; name: string; muscleGroup: string }[];
  change: MovementScreenChange | null;
};
type PhotoRow = {
  testKey: string;
  label: string;
  category: string;
  scoreType: BatteryTest["scoreType"];
  unitLabel: string | null;
  side: "left" | "right" | null;
  scoreValue: number;
  pain?: boolean;
  notes: string | null;
};

/** Coach/PT-administered functional-movement screening -- see
 * shared/movement-screen.ts for the test taxonomy. Deliberately quiet: no
 * composite grade badge on the athlete's summary card, no gating logic
 * anywhere here -- a flagged result surfaces suggested correctives and
 * feeds the AI's own context, nothing more. */
export function MovementScreenPanel({ athleteId }: { athleteId: number }) {
  const t = useT();
  const qc = useQueryClient();
  const historyUrl = `/api/coach/roster/${athleteId}/movement-screens`;
  const [showNew, setShowNew] = useState(false);
  const [viewingId, setViewingId] = useState<number | null>(null);

  const { data: screens = [], isLoading, isError, refetch } = useQuery<ScreenSummary[]>({
    queryKey: [historyUrl],
    queryFn: () => getJson(historyUrl),
  });

  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          {t("Functional-movement screening history, informational, not a gate. A flagged result suggests correctives below and quietly informs the AI's program suggestions; nothing here blocks an assignment.")}
        </p>
        <Button size="sm" className="shrink-0" onClick={() => setShowNew(true)}>
          <Plus className="h-4 w-4" />
          {t("New Screen")}
        </Button>
      </div>

      {isLoading ? (
        <div className="h-24 animate-pulse rounded-md bg-surface" />
      ) : isError ? (
        <ReadFailed what={t("this athlete's screens")} onRetry={() => void refetch()} />
      ) : screens.length === 0 ? (
        <p className="py-8 text-center text-sm text-muted-foreground">{t("No screens logged yet.")}</p>
      ) : (
        <div className="space-y-2">
          {screens.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => setViewingId(s.id)}
              className="flex w-full items-center justify-between rounded-md border border-border p-3 text-left text-sm hover:border-primary/40"
            >
              <div className="flex items-center gap-2">
                <ClipboardCheck className="h-4 w-4 text-muted-foreground" />
                <div>
                  <p className="font-semibold">{t.date(parseISO(s.date), { month: "short", day: "numeric", year: "numeric" })}</p>
                  <p className="text-xs text-muted-foreground">
                    {t.plural(s.testCount, "{count} test", "{count} tests")} ·{" "}
                    {s.captureMethod === "photo_import" ? t("photo import") : t("manual entry")}
                  </p>
                </div>
              </div>
              {s.flaggedCount > 0 && (
                <Badge variant="destructive" className="flex items-center gap-1">
                  <AlertTriangle className="h-3 w-3" />
                  {t("{count} flagged", { count: s.flaggedCount })}
                </Badge>
              )}
            </button>
          ))}
        </div>
      )}

      {showNew && (
        <NewScreenDialog
          athleteId={athleteId}
          onClose={() => setShowNew(false)}
          onCreated={() => {
            qc.invalidateQueries({ queryKey: [historyUrl] });
            setShowNew(false);
          }}
        />
      )}

      {viewingId != null && <ScreenDetailDialog screenId={viewingId} onClose={() => setViewingId(null)} />}
    </div>
  );
}

function ScreenDetailDialog({ screenId, onClose }: { screenId: number; onClose: () => void }) {
  const t = useT();
  const { data, isLoading } = useQuery<{
    date: string;
    notes: string | null;
    legLengthIn: number | null;
    previousDate: string | null;
    yBalance: YBalanceSide[];
    results: ScreenResult[];
  }>({
    queryKey: [`/api/coach/movement-screens/${screenId}`],
    queryFn: () => getJson(`/api/coach/movement-screens/${screenId}`),
  });

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[85vh] max-w-lg overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{data ? t.date(parseISO(data.date), { month: "long", day: "numeric", year: "numeric" }) : t("Screen")}</DialogTitle>
          {data?.notes && <DialogDescription>{data.notes}</DialogDescription>}
        </DialogHeader>
        {isLoading || !data ? (
          <div className="h-32 animate-pulse rounded-md bg-surface" />
        ) : (
          <div className="space-y-2">
            <p className="text-xs text-muted-foreground">
              {data.previousDate
                ? t("Compared with the screen on {date}.", {
                    date: t.date(parseISO(data.previousDate), { month: "short", day: "numeric", year: "numeric" }),
                  })
                : t("First screen on record, nothing to compare with yet.")}
            </p>
            {data.yBalance.length > 0 && (
              <div className="rounded-md border border-border p-2.5 text-sm">
                <p className="font-semibold">{t("Y-Balance by leg length")}</p>
                <p className="text-xs text-muted-foreground">
                  {t("Reach as a percent of leg length ({leg} in).", { leg: data.legLengthIn ?? 0 })}
                </p>
                {data.yBalance.map((side) => (
                  <div key={side.side} className="mt-1.5 text-xs">
                    <span className="font-semibold">{side.side === "left" ? t("Left") : t("Right")}:</span>{" "}
                    {side.reachPct.map((r) => `${t(r.label)} ${r.pct}%`).join(" · ")}
                    {side.compositePct != null && (
                      <span className="font-semibold"> · {t("Composite {pct}%", { pct: side.compositePct })}</span>
                    )}
                  </div>
                ))}
              </div>
            )}
            {data.results.map((r) => (
              <div
                key={r.id}
                className={`rounded-md border p-2.5 text-sm ${r.flagged ? "border-destructive/40 bg-destructive/5" : "border-border"}`}
              >
                <div className="flex items-center justify-between gap-2">
                  <p className="font-semibold">
                    {r.label}
                    {r.side ? ` (${r.side})` : ""}
                  </p>
                  <span className="font-mono text-xs">{formatMovementScreenScore(r.scoreType, r.scoreValue, r.unitLabel)}</span>
                </div>
                <p className="text-xs text-muted-foreground">{t(r.category)}</p>
                {r.pain && (
                  <Badge variant="destructive" className="mt-1">
                    {t("Pain")}
                  </Badge>
                )}
                {r.change && <ChangeLine r={r} change={r.change} />}
                {r.flagged && r.correctives.length > 0 && (
                  <div className="mt-2 space-y-1 border-t border-destructive/20 pt-2">
                    <p className="text-xs font-semibold text-destructive">{t("Suggested correctives")}</p>
                    <p className="text-xs text-muted-foreground">
                      {r.correctives.map((c) => c.name).join(", ")}
                    </p>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

function NewScreenDialog({
  athleteId,
  onClose,
  onCreated,
}: {
  athleteId: number;
  onClose: () => void;
  onCreated: () => void;
}) {
  const t = useT();
  const [mode, setMode] = useState<"manual" | "photo">("manual");
  const [batteryId, setBatteryId] = useState<number | null>(null);
  const [date, setDate] = useState(formatISO(new Date(), { representation: "date" }));
  const [notes, setNotes] = useState("");
  const [scores, setScores] = useState<Record<string, string>>({});
  // Keyed like scores ("testKey" or "testKey:left"). A pained test is saved
  // even with no number typed, and the server scores a pained grade 0.
  const [pain, setPain] = useState<Record<string, boolean>>({});
  const [legLength, setLegLength] = useState("");
  const [photos, setPhotos] = useState<CapturedPhoto[]>([]);
  const [photoRows, setPhotoRows] = useState<PhotoRow[] | null>(null);
  const [squatCaptureOpen, setSquatCaptureOpen] = useState(false);
  const [arSupported, setArSupported] = useState(false);

  useEffect(() => {
    isArMeasureSupported().then(setArSupported);
  }, []);

  async function measureFieldWithAR(key: string) {
    const result = await measureWithAR();
    if (result) setScores((s) => ({ ...s, [key]: result.inches.toFixed(1) }));
  }

  // Leg length is read by Apple's body tracker and the LiDAR floor ruler, never ARKit (Scott,
  // 2026-12-06: "No ARKit, it doesn't work well with other systems"). Typing always works.
  const [legLengthCaptureOpen, setLegLengthCaptureOpen] = useState(false);

  const { data: batteries = [] } = useQuery<Battery[]>({
    queryKey: ["/api/coach/movement-screens/batteries"],
    queryFn: () => getJson("/api/coach/movement-screens/batteries"),
  });
  const { data: batteryDetail } = useQuery<{ battery: Battery; tests: BatteryTest[] }>({
    queryKey: [`/api/coach/movement-screens/batteries/${batteryId}`],
    queryFn: () => getJson(`/api/coach/movement-screens/batteries/${batteryId}`),
    enabled: batteryId != null,
  });

  const analyze = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", `/api/coach/movement-screens/batteries/${batteryId}/analyze-photo`, {
        images: photos,
      });
      return res.json() as Promise<{ rows: PhotoRow[] }>;
    },
    onSuccess: (result) => setPhotoRows(result.rows),
    onError: (err: ApiError) => toast.error(err.message || t("Couldn't read that photo")),
  });

  const create = useMutation({
    mutationFn: async () => {
      const manualRows: PhotoRow[] = (batteryDetail?.tests ?? []).flatMap((t) => {
        const row = (key: string, side: "left" | "right" | null): PhotoRow[] => {
          const raw = scores[key];
          const hurt = pain[key] === true;
          if (!raw && !hurt) return [];
          return [
            {
              testKey: t.testKey,
              label: t.label,
              category: t.category,
              scoreType: t.scoreType,
              unitLabel: t.unitLabel,
              side,
              scoreValue: raw ? Number(raw) : 0,
              pain: hurt,
              notes: null,
            },
          ];
        };
        if (t.side === "bilateral") return row(t.testKey, null);
        return [...row(`${t.testKey}:left`, "left"), ...row(`${t.testKey}:right`, "right")];
      });
      const results = mode === "photo" && photoRows ? photoRows : manualRows;
      if (results.length === 0) throw new Error("Enter at least one score first");
      const res = await apiRequest("POST", `/api/coach/roster/${athleteId}/movement-screens`, {
        batteryId,
        date,
        captureMethod: mode === "photo" ? "photo_import" : "manual",
        notes: notes.trim() || null,
        legLengthIn: legLength && Number(legLength) > 0 ? Number(legLength) : null,
        results,
      });
      return res.json();
    },
    onSuccess: () => {
      toast.success(t("Screen saved"));
      onCreated();
    },
    onError: (err: ApiError) => toast.error(err.message || t("Couldn't save that screen")),
  });

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[85vh] max-w-xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{t("New Movement Screen")}</DialogTitle>
          <DialogDescription>{t("Pick a battery, then enter scores by hand or import a photo of a filled-out sheet.")}</DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label>{t("Battery")}</Label>
              <Select value={batteryId?.toString() ?? ""} onValueChange={(v) => { setBatteryId(Number(v)); setPhotoRows(null); }}>
                <SelectTrigger>
                  <SelectValue placeholder={t("Choose a battery")} />
                </SelectTrigger>
                <SelectContent>
                  {batteries.map((b) => (
                    <SelectItem key={b.id} value={b.id.toString()}>
                      {b.isForgeOfficial ? "FORGE, " : ""}
                      {b.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>{t("Date")}</Label>
              <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
            </div>
          </div>

          {batteryId != null && (
            <div className="flex gap-2">
              <Button type="button" size="sm" variant={mode === "manual" ? "default" : "outline"} onClick={() => setMode("manual")}>
                <PenLine className="h-3.5 w-3.5" />
                {t("Manual entry")}
              </Button>
              <Button type="button" size="sm" variant={mode === "photo" ? "default" : "outline"} onClick={() => setMode("photo")}>
                <Camera className="h-3.5 w-3.5" />
                {t("Photo import")}
              </Button>
            </div>
          )}

          {batteryId != null && mode === "manual" && batteryDetail && (
            <div className="space-y-3">
              {batteryDetail.tests.some((bt) => Y_BALANCE_DIRECTIONS.some((d) => d.testKey === bt.testKey)) && (
                <div className="rounded-md border border-border p-3">
                  <Label>{t("Leg length (in)")}</Label>
                  <p className="text-xs text-muted-foreground">
                    {t("Optional. With it, each Y-Balance reach is also shown as a percent of leg length, plus a composite score.")}
                  </p>
                  <div className="mt-2 flex gap-1">
                    <Input
                      type="number"
                      step="0.1"
                      placeholder={t("Leg length")}
                      value={legLength}
                      onChange={(e) => setLegLength(e.target.value)}
                    />
                    {isAvPreviewPlatform() && (
                      <Button
                        type="button"
                        size="icon"
                        variant="outline"
                        title={t("Measure with the camera")}
                        aria-label={t("Measure leg length with the camera")}
                        onClick={() => setLegLengthCaptureOpen(true)}
                      >
                        <Ruler className="h-3.5 w-3.5" />
                      </Button>
                    )}
                  </div>
                  {isAvPreviewPlatform() && (
                    <AvLegLengthCaptureDialog
                      open={legLengthCaptureOpen}
                      onOpenChange={setLegLengthCaptureOpen}
                      onUseLength={(inches) => setLegLength(String(inches))}
                    />
                  )}
                </div>
              )}
              {batteryDetail.tests.map((test) => (
                <div key={test.testKey} className="rounded-md border border-border p-3">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <p className="text-sm font-semibold">{test.label}</p>
                      <p className="text-xs text-muted-foreground">{test.category} · {t("scored in {unit}", { unit: resolveMovementScreenUnitLabel(test.scoreType, test.unitLabel) })}</p>
                    </div>
                    {test.testKey === "overhead_squat" && (
                      <Button type="button" size="sm" variant="outline" onClick={() => setSquatCaptureOpen(true)}>
                        <Camera className="h-3.5 w-3.5" />
                        {t("Camera")}
                      </Button>
                    )}
                  </div>
                  {test.side === "bilateral" ? (
                    <Input
                      className="mt-2"
                      type="number"
                      step="0.1"
                      placeholder={t("Score")}
                      value={scores[test.testKey] ?? ""}
                      onChange={(e) => setScores((s) => ({ ...s, [test.testKey]: e.target.value }))}
                    />
                  ) : (
                    <div className="mt-2 grid grid-cols-2 gap-2">
                      <div className="flex gap-1">
                        <Input
                          type="number"
                          step="0.1"
                          placeholder={t("Left")}
                          value={scores[`${test.testKey}:left`] ?? ""}
                          onChange={(e) => setScores((s) => ({ ...s, [`${test.testKey}:left`]: e.target.value }))}
                        />
                        {test.scoreType === "distance_in" && arSupported && (
                          <Button
                            type="button"
                            size="icon"
                            variant="outline"
                            title={t("Measure with AR")}
                            aria-label={t("Measure left side with AR")}
                            onClick={() => measureFieldWithAR(`${test.testKey}:left`)}
                          >
                            <Ruler className="h-3.5 w-3.5" />
                          </Button>
                        )}
                      </div>
                      <div className="flex gap-1">
                        <Input
                          type="number"
                          step="0.1"
                          placeholder={t("Right")}
                          value={scores[`${test.testKey}:right`] ?? ""}
                          onChange={(e) => setScores((s) => ({ ...s, [`${test.testKey}:right`]: e.target.value }))}
                        />
                        {test.scoreType === "distance_in" && arSupported && (
                          <Button
                            type="button"
                            size="icon"
                            variant="outline"
                            title={t("Measure with AR")}
                            aria-label={t("Measure right side with AR")}
                            onClick={() => measureFieldWithAR(`${test.testKey}:right`)}
                          >
                            <Ruler className="h-3.5 w-3.5" />
                          </Button>
                        )}
                      </div>
                    </div>
                  )}
                  <PainBoxes
                    keys={test.side === "bilateral" ? [{ key: test.testKey, label: t("Pain") }] : [
                      { key: `${test.testKey}:left`, label: t("Pain, left") },
                      { key: `${test.testKey}:right`, label: t("Pain, right") },
                    ]}
                    pain={pain}
                    setPain={setPain}
                  />
                </div>
              ))}
              {(() => {
                const squatCaptureProps = {
                  open: squatCaptureOpen,
                  onOpenChange: setSquatCaptureOpen,
                  onUseGrade: (grade: number) => {
                    setScores((s) => ({ ...s, overhead_squat: String(grade) }));
                    setSquatCaptureOpen(false);
                  },
                };
                return isAvPreviewPlatform() ? (
                  <AvOverheadSquatCaptureDialog {...squatCaptureProps} />
                ) : (
                  <OverheadSquatCaptureDialog {...squatCaptureProps} />
                );
              })()}
            </div>
          )}

          {batteryId != null && mode === "photo" && (
            <div className="space-y-3">
              <PhotoUploadField images={photos} onChange={setPhotos} maxImages={2} document />
              <Button type="button" size="sm" onClick={() => analyze.mutate()} disabled={photos.length === 0 || analyze.isPending}>
                {analyze.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                {t("Read photo")}
              </Button>
              {photoRows && (
                <div className="space-y-2">
                  <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{t("Review before saving")}</p>
                  {photoRows.map((r, i) => (
                    <div key={i} className="flex items-center justify-between rounded-md border border-border p-2 text-sm">
                      <span>
                        {r.label}
                        {r.side ? ` (${r.side})` : ""}
                      </span>
                      <Input
                        type="number"
                        step="0.1"
                        className="w-24"
                        value={r.scoreValue}
                        onChange={(e) =>
                          setPhotoRows((rows) =>
                            rows!.map((row, ri) => (ri === i ? { ...row, scoreValue: Number(e.target.value) } : row)),
                          )
                        }
                      />
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          <div className="space-y-1.5">
            <Label>{t("Session notes (optional)")}</Label>
            <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} />
          </div>

          <div className="flex justify-end gap-2 border-t border-border pt-3">
            <Button type="button" variant="ghost" onClick={onClose}>
              {t("Cancel")}
            </Button>
            <Button type="button" onClick={() => create.mutate()} disabled={create.isPending || batteryId == null}>
              {create.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
              {t("Save Screen")}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

// A pained test is a 0 on a graded scale and is always flagged, whatever was typed.
function PainBoxes({
  keys,
  pain,
  setPain,
}: {
  keys: { key: string; label: string }[];
  pain: Record<string, boolean>;
  setPain: (update: (p: Record<string, boolean>) => Record<string, boolean>) => void;
}) {
  return (
    <div className="mt-2 flex flex-wrap gap-4">
      {keys.map(({ key, label }) => (
        <label key={key} className="flex items-center gap-2 text-xs text-muted-foreground">
          <Checkbox
            checked={pain[key] === true}
            onCheckedChange={(v) => setPain((p) => ({ ...p, [key]: v === true }))}
          />
          {label}
        </label>
      ))}
    </div>
  );
}

function ChangeLine({ r, change }: { r: ScreenResult; change: MovementScreenChange }) {
  const t = useT();
  const signed = `${change.change > 0 ? "+" : ""}${change.change}`;
  const colour =
    change.direction === "better" ? "text-emerald-600" : change.direction === "worse" ? "text-destructive" : "text-muted-foreground";
  // The flag gets its own colour: a reach can grow while the gap between the
  // two sides grows too, so "better" and "newly flagged" can both be true.
  const flagNote =
    change.wasFlagged && !r.flagged
      ? { text: t("no longer flagged"), colour: "text-emerald-600" }
      : !change.wasFlagged && r.flagged
        ? { text: t("newly flagged"), colour: "text-destructive" }
        : null;
  return (
    <p className="mt-1 text-xs">
      <span className={colour}>
        {t("Last time {value}, change {change}", {
          value: formatMovementScreenScore(r.scoreType, change.previousValue, r.unitLabel),
          change: signed,
        })}
      </span>
      {flagNote && <span className={flagNote.colour}> · {flagNote.text}</span>}
    </p>
  );
}
