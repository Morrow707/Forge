import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { PhotoUploadField, type PhotoImportStep } from "@/components/photo-upload-field";
import type { CapturedPhoto } from "@/lib/photo-capture";
import { apiRequest, ApiError } from "@/lib/queryClient";
import { toast } from "sonner";
import { todayIso } from "@/lib/local-date";
import { PhotoImportUnreadRows, invalidateRosterData } from "@/components/photo-import-unread-rows";
import { useT } from "@/i18n";

type RosterEntry = { id: number; name: string };

type Row = {
  athleteId: number | null;
  nameOnSheet: string;
  weight: number;
  weightUnit: "lbs" | "kg";
};

/** Photo of a team weigh-in sheet -> logs every matched athlete's weight
 * in one shot instead of a coach opening each athlete's Body Metrics form
 * one at a time. Same review-before-commit shape as every photo-import
 * dialog -- see TestingDayImportDialog's own comment. */
export function WeighInImportDialog({
  open,
  onOpenChange,
  roster,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  roster: RosterEntry[];
}) {
  const t = useT();
  const qc = useQueryClient();
  const [step, setStep] = useState<PhotoImportStep>("capture");
  const [images, setImages] = useState<CapturedPhoto[]>([]);
  const [rows, setRows] = useState<Row[]>([]);
  const [unreadable, setUnreadable] = useState<string[]>([]);
  const [date, setDate] = useState(() => todayIso());

  function reset() {
    setStep("capture");
    setImages([]);
    setRows([]);
    setUnreadable([]);
    setDate(todayIso());
  }

  const analyzeMutation = useMutation({
    mutationFn: async () => {
      setStep("analyzing");
      const res = await apiRequest("POST", "/api/coach/roster/weigh-in/analyze-photo", { images });
      return res.json() as Promise<{ rows: Row[]; unreadable?: string[] }>;
    },
    onSuccess: (data) => {
      setUnreadable(data.unreadable ?? []);
      setRows(data.rows);
      setStep("review");
    },
    onError: (err: ApiError) => {
      toast.error(err.message || t("Couldn't read that photo"));
      setStep("capture");
    },
  });

  const applyMutation = useMutation({
    mutationFn: async () => {
      const entries = rows
        .filter((r) => r.athleteId != null)
        .map((r) => ({ athleteId: r.athleteId, date, weight: r.weight, weightUnit: r.weightUnit }));
      const res = await apiRequest("POST", "/api/coach/roster/weigh-in/apply", { entries });
      return res.json() as Promise<{ applied: number; alreadyOnFile?: number }>;
    },
    onSuccess: (data) => {
      invalidateRosterData(qc);
      toast.success(t.plural(data.applied, "Logged {count} weigh-in", "Logged {count} weigh-ins"));
      if (data.alreadyOnFile) toast.message(t("{count} already on file were left as they are.", { count: data.alreadyOnFile }));
      onOpenChange(false);
      reset();
    },
    onError: (err: ApiError) => toast.error(err.message || t("Could not apply weigh-ins")),
  });

  function updateRow(i: number, patch: Partial<Row>) {
    setRows((prev) => prev.map((r, idx) => (idx === i ? { ...r, ...patch } : r)));
  }

  const matchedCount = rows.filter((r) => r.athleteId != null).length;

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        onOpenChange(o);
        if (!o) reset();
      }}
    >
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{t("Import Weigh-In Sheet")}</DialogTitle>
          <DialogDescription>
            {t("Photograph the team's weigh-in sheet, review before it logs to anyone's history.")}
          </DialogDescription>
        </DialogHeader>

        {step === "capture" || step === "analyzing" ? (
          <div className="space-y-4">
            <PhotoUploadField images={images} onChange={setImages} />
            <Button
              type="button"
              className="w-full"
              disabled={images.length === 0 || analyzeMutation.isPending}
              onClick={() => analyzeMutation.mutate()}
            >
              {analyzeMutation.isPending ? t("Reading photo...") : t("Read Photo")}
            </Button>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="min-w-0 space-y-1.5">
              <label className="text-xs text-muted-foreground">{t("Weigh-in date")}</label>
              <Input
                type="date"
                className="w-full min-w-0"
                value={date}
                onChange={(e) => setDate(e.target.value)}
              />
            </div>
            <p className="text-sm text-muted-foreground">
              {t.plural(rows.length, "{matched} of {count} row matched.", "{matched} of {count} rows matched.", { matched: matchedCount })}
            </p>
            <PhotoImportUnreadRows names={unreadable} />
            <div className="space-y-2">
              {rows.map((row, i) => (
                <div key={i} className="flex items-center gap-2 rounded-md border border-border p-2">
                  <Select
                    value={row.athleteId != null ? String(row.athleteId) : "none"}
                    onValueChange={(v) => updateRow(i, { athleteId: v === "none" ? null : Number(v) })}
                  >
                    <SelectTrigger className="h-8 flex-1 text-xs">
                      <SelectValue placeholder={t("Match athlete")} />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">{t("Unmatched (\"{name}\"), skip", { name: row.nameOnSheet })}</SelectItem>
                      {roster.map((a) => (
                        <SelectItem key={a.id} value={String(a.id)}>
                          {a.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Input
                    type="number"
                    inputMode="decimal"
                    className="h-8 w-20 shrink-0 text-xs"
                    value={row.weight}
                    onChange={(e) => updateRow(i, { weight: Number(e.target.value) })}
                  />
                  <Select
                    value={row.weightUnit}
                    onValueChange={(v) => updateRow(i, { weightUnit: v as "lbs" | "kg" })}
                  >
                    <SelectTrigger className="h-8 w-16 shrink-0 text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="lbs">lbs</SelectItem>
                      <SelectItem value="kg">kg</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              ))}
            </div>
          </div>
        )}

        <DialogFooter>
          {step === "review" && (
            <>
              <Button type="button" variant="outline" onClick={() => setStep("capture")}>
                {t("Back")}
              </Button>
              <Button
                type="button"
                disabled={matchedCount === 0 || applyMutation.isPending}
                onClick={() => applyMutation.mutate()}
              >
                {applyMutation.isPending ? t("Saving...") : t.plural(matchedCount, "Log {count} Weigh-In", "Log {count} Weigh-Ins")}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
