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

/** A refusal under counsel's rule is a sentence the coach has to read, so it stays up longer. */
const NOT_SAVED_TOAST_MS = 12000;

type RosterEntry = { id: number; name: string };

type Row = {
  athleteId: number | null;
  nameOnSheet: string;
  date?: string | null;
  exerciseName: string;
  setNumber?: number | null;
  loadLbs?: number | null;
  velocityMps?: number | null;
  powerWatts?: number | null;
  /** What the photo reader returned for this row before anything was changed; null for a row the
   *  coach added by hand. Saved beside the numbers so a typed value can be told from a read one. */
  photoRead?: PhotoRead | null;
};

type PhotoRead = Omit<Row, "athleteId" | "nameOnSheet" | "photoRead">;

/** Photo of an OVR/Perch (or similar velocity-based training device)
 * printout or screen -> transcribes the table into a standalone,
 * reviewable "imported testing data" log -- deliberately NOT wired into a
 * program's tracked sets or trend charts the way a live camera-tracked set
 * is (see importedTestingData's schema comment): there's no assignment to
 * attach to, and a bad OCR read here has no live capture to catch it, so
 * this stays its own log a coach can look at, not something that silently
 * feeds the same charts a verified set would. Highest-risk of the photo
 * imports -- a dense numeric table, not a handful of labeled fields -- so
 * check every row before applying, same caution as the injury intake. */
export function TestingDataImportDialog({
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
  const [deviceName, setDeviceName] = useState("");

  function reset() {
    setStep("capture");
    setImages([]);
    setRows([]);
    setUnreadable([]);
    setDeviceName("");
  }

  const analyzeMutation = useMutation({
    mutationFn: async () => {
      setStep("analyzing");
      const res = await apiRequest("POST", "/api/coach/roster/testing-data-import/analyze-photo", { images });
      return res.json() as Promise<{ rows: Row[]; unreadable?: string[]; deviceName?: string | null }>;
    },
    onSuccess: (data) => {
      setUnreadable(data.unreadable ?? []);
      setDeviceName(data.deviceName ?? "");
      setRows(
        data.rows.map((r) => ({
          ...r,
          date: r.date ?? todayIso(),
          photoRead: {
            date: r.date ?? null,
            exerciseName: r.exerciseName,
            setNumber: r.setNumber ?? null,
            loadLbs: r.loadLbs ?? null,
            velocityMps: r.velocityMps ?? null,
            powerWatts: r.powerWatts ?? null,
          },
        })),
      );
      setStep("review");
    },
    onError: (err: ApiError) => {
      toast.error(err.message || t("Couldn't read that photo"));
      setStep("capture");
    },
  });

  const readyRows = rows.filter((r) => r.athleteId != null && r.exerciseName.trim().length > 0 && r.date);

  const applyMutation = useMutation({
    mutationFn: async () => {
      const applyRows = readyRows.map((r) => ({
        athleteId: r.athleteId,
        date: r.date,
        exerciseName: r.exerciseName,
        setNumber: r.setNumber ?? undefined,
        loadLbs: r.loadLbs ?? undefined,
        velocityMps: r.velocityMps ?? undefined,
        powerWatts: r.powerWatts ?? undefined,
        photoRead: r.photoRead ?? undefined,
      }));
      // The pictures go with the rows so Forge keeps them beside the numbers read off them.
      const res = await apiRequest("POST", "/api/coach/roster/testing-data-import/apply", {
        rows: applyRows,
        images,
        deviceName: deviceName.trim() || undefined,
      });
      return res.json() as Promise<{
        applied: number;
        alreadyOnFile?: number;
        notSaved?: { athleteId: number; athleteName: string | null; rows: number; why: string | null }[];
      }>;
    },
    onSuccess: (data) => {
      toast.success(t.plural(data.applied, "Imported {count} row", "Imported {count} rows"));
      if (data.alreadyOnFile) toast.message(t("{count} already on file were left as they are.", { count: data.alreadyOnFile }));
      (data.notSaved ?? []).forEach((n) =>
        toast.warning(t("Not saved for {name}: {why}", { name: n.athleteName ?? t("an athlete"), why: n.why ? t(n.why) : "" }), {
          duration: NOT_SAVED_TOAST_MS,
        }),
      );
      invalidateRosterData(qc);
      onOpenChange(false);
      reset();
    },
    onError: (err: ApiError) => toast.error(err.message || t("Could not import rows")),
  });

  function updateRow(i: number, patch: Partial<Row>) {
    setRows((prev) => prev.map((r, idx) => (idx === i ? { ...r, ...patch } : r)));
  }

  // A row the photo missed entirely, typed by hand. It carries no photo reading.
  function addRow() {
    setRows((prev) => [...prev, { athleteId: null, nameOnSheet: "", exerciseName: "", date: todayIso(), photoRead: null }]);
  }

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
          <DialogTitle>{t("Import OVR / Perch Testing Data")}</DialogTitle>
          <DialogDescription>
            {t("Photograph a velocity-based-training printout or screen, check every number, this doesn't auto-correct itself the way a live tracked set does.")}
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
              {t.plural(rows.length, "{ready} of {count} row ready. Review every value.", "{ready} of {count} rows ready. Review every value.", { ready: readyRows.length })}
            </p>
            <PhotoImportUnreadRows names={unreadable} />
            <div className="min-w-0 space-y-1">
              <label className="text-[10px] text-muted-foreground">{t("Device (as the printout or screen names it)")}</label>
              <Input
                className="h-8 w-full min-w-0 text-xs"
                value={deviceName}
                placeholder={t("e.g. Perch, OVR Velocity")}
                onChange={(e) => setDeviceName(e.target.value)}
                data-testid="testing-import-device-name"
              />
              <p className="text-[10px] text-muted-foreground">
                {t("The photo is kept with these rows so the numbers can be checked against it later.")}
              </p>
            </div>
            <div className="space-y-3">
              {rows.map((row, i) => (
                <div key={i} className="space-y-2 rounded-md border border-border p-3">
                  <div className="grid grid-cols-2 gap-2">
                    <Select
                      value={row.athleteId != null ? String(row.athleteId) : "none"}
                      onValueChange={(v) => updateRow(i, { athleteId: v === "none" ? null : Number(v) })}
                    >
                      <SelectTrigger className="h-8 text-xs">
                        <SelectValue placeholder={t("Match athlete")} />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="none">
                          {row.nameOnSheet ? t("Unmatched (\"{name}\")", { name: row.nameOnSheet }) : t("Pick an athlete")}
                        </SelectItem>
                        {roster.map((a) => (
                          <SelectItem key={a.id} value={String(a.id)}>
                            {a.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <Input
                      type="date"
                      className="h-8 text-xs"
                      value={row.date ?? ""}
                      onChange={(e) => updateRow(i, { date: e.target.value })}
                    />
                  </div>
                  <div className="min-w-0 space-y-1">
                    <label className="text-[10px] text-muted-foreground">{t("Exercise")}</label>
                    <Input
                      className="h-8 w-full min-w-0 text-xs"
                      value={row.exerciseName}
                      onChange={(e) => updateRow(i, { exerciseName: e.target.value })}
                    />
                  </div>
                  <div className="grid grid-cols-4 gap-2">
                    <div className="min-w-0 space-y-1">
                      <label className="text-[10px] text-muted-foreground">{t("Set #")}</label>
                      <Input
                        type="number"
                        className="h-8 w-full min-w-0 text-xs"
                        value={row.setNumber ?? ""}
                        onChange={(e) => updateRow(i, { setNumber: e.target.value === "" ? null : Number(e.target.value) })}
                      />
                    </div>
                    <div className="min-w-0 space-y-1">
                      <label className="text-[10px] text-muted-foreground">{t("Load (lbs)")}</label>
                      <Input
                        type="number"
                        className="h-8 w-full min-w-0 text-xs"
                        value={row.loadLbs ?? ""}
                        onChange={(e) => updateRow(i, { loadLbs: e.target.value === "" ? null : Number(e.target.value) })}
                      />
                    </div>
                    <div className="min-w-0 space-y-1">
                      <label className="text-[10px] text-muted-foreground">{t("Velocity (m/s)")}</label>
                      <Input
                        type="number"
                        className="h-8 w-full min-w-0 text-xs"
                        value={row.velocityMps ?? ""}
                        onChange={(e) =>
                          updateRow(i, { velocityMps: e.target.value === "" ? null : Number(e.target.value) })
                        }
                      />
                    </div>
                    <div className="min-w-0 space-y-1">
                      <label className="text-[10px] text-muted-foreground">{t("Power (W)")}</label>
                      <Input
                        type="number"
                        className="h-8 w-full min-w-0 text-xs"
                        value={row.powerWatts ?? ""}
                        onChange={(e) =>
                          updateRow(i, { powerWatts: e.target.value === "" ? null : Number(e.target.value) })
                        }
                      />
                    </div>
                  </div>
                </div>
              ))}
            </div>
            <Button type="button" variant="outline" size="sm" onClick={addRow} data-testid="testing-import-add-row">
              {t("Add a row the photo missed")}
            </Button>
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
                disabled={readyRows.length === 0 || applyMutation.isPending}
                onClick={() => applyMutation.mutate()}
              >
                {applyMutation.isPending ? t("Saving...") : t.plural(readyRows.length, "Import {count} Row", "Import {count} Rows")}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
