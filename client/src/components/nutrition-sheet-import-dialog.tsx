import { NUTRITION_TARGET_FIELDS, type NutritionTargetKey } from "@shared/nutrition-target-fields";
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
import { PhotoImportUnreadRows, invalidateRosterData } from "@/components/photo-import-unread-rows";
import { useT } from "@/i18n";

type RosterEntry = { id: number; name: string };

type Row = {
  athleteId: number | null;
  nameOnSheet: string;
  caloriesKcal?: number | null;
  proteinG?: number | null;
  carbsG?: number | null;
  fatG?: number | null;
  fiberG?: number | null;
  sodiumMg?: number | null;
  notes?: string | null;
} & { [K in NutritionTargetKey]?: number | null };

// Every target the sheet can carry, micronutrients included, from the one list the server reads.
const ALWAYS_REVIEWED = new Set<keyof Row>(["caloriesKcal", "proteinG", "carbsG", "fatG", "fiberG", "sodiumMg"]);
const FIELDS: [keyof Row, string][] = NUTRITION_TARGET_FIELDS.map((f) => [f.key, f.key === "caloriesKcal" ? f.label : `${f.label} (${f.unit})`]);

/** Photo of a nutrition target/macro sheet (from a coach, RD, or meal-plan
 * printout) -> sets an athlete's nutrition targets without a coach retyping
 * every number by hand. Same review-before-commit shape as every
 * photo-import dialog -- see TestingDayImportDialog's own comment. */
export function NutritionSheetImportDialog({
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

  function reset() {
    setStep("capture");
    setImages([]);
    setRows([]);
    setUnreadable([]);
  }

  const analyzeMutation = useMutation({
    mutationFn: async () => {
      setStep("analyzing");
      const res = await apiRequest("POST", "/api/coach/roster/nutrition/analyze-photo", { images });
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
      const updates = rows
        .filter((r) => r.athleteId != null)
        .map(({ nameOnSheet, ...rest }) => rest);
      const res = await apiRequest("POST", "/api/coach/roster/nutrition/apply", { updates });
      return res.json() as Promise<{ applied: number }>;
    },
    onSuccess: (data) => {
      invalidateRosterData(qc);
      toast.success(t.plural(data.applied, "Set targets for {count} athlete", "Set targets for {count} athletes"));
      onOpenChange(false);
      reset();
    },
    onError: (err: ApiError) => toast.error(err.message || t("Could not apply targets")),
  });

  function updateRow(i: number, patch: Partial<Row>) {
    setRows((prev) => prev.map((r, idx) => (idx === i ? { ...r, ...patch } : r)));
  }

  const matchedCount = rows.filter((r) => r.athleteId != null).length;
  // The macros are always offered; a water or micronutrient box only when the sheet had one for
  // somebody, so a plain macro sheet still reviews as six boxes a row, not fourteen empty ones.
  const visibleFields = FIELDS.filter(([key]) => ALWAYS_REVIEWED.has(key) || rows.some((r) => r[key] != null));

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        onOpenChange(o);
        if (!o) reset();
      }}
    >
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{t("Import Nutrition Sheet")}</DialogTitle>
          <DialogDescription>
            {t("Photograph a macro/target sheet, review the numbers before they become an athlete's targets.")}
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
            <p className="text-sm text-muted-foreground">
              {t.plural(rows.length, "{matched} of {count} row matched to a roster athlete.", "{matched} of {count} rows matched to a roster athlete.", { matched: matchedCount })}
            </p>
            <PhotoImportUnreadRows names={unreadable} />
            <div className="space-y-3">
              {rows.map((row, i) => (
                <div key={i} className="space-y-2 rounded-md border border-border p-3">
                  <Select
                    value={row.athleteId != null ? String(row.athleteId) : "none"}
                    onValueChange={(v) => updateRow(i, { athleteId: v === "none" ? null : Number(v) })}
                  >
                    <SelectTrigger className="h-8 w-full text-xs">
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
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                    {visibleFields.map(([key, label]) => (
                      <div key={key} className="min-w-0 space-y-1">
                        <label className="text-[10px] text-muted-foreground">{label}</label>
                        <Input
                          type="number"
                          inputMode="decimal"
                          className="h-8 w-full min-w-0 text-xs"
                          value={(row[key] as number | null | undefined) ?? ""}
                          onChange={(e) =>
                            updateRow(i, { [key]: e.target.value === "" ? null : Number(e.target.value) } as Partial<Row>)
                          }
                        />
                      </div>
                    ))}
                  </div>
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
                {applyMutation.isPending ? t("Saving...") : t.plural(matchedCount, "Apply to {count} Athlete", "Apply to {count} Athletes")}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
