import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AppShell } from "@/components/app-shell";
import { ReadFailed } from "@/components/read-failed";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { apiRequest, ApiError, getJson } from "@/lib/queryClient";
import { shareOrDownloadFile } from "@/lib/share-file";
import { toast } from "sonner";
import { Copy, Printer, Trash2, ArrowUp, ArrowDown, Plus, X, ClipboardCheck, Loader2 } from "lucide-react";
import { inferMovementScreenScoreType, asymmetryRuleFor } from "@shared/movement-screen";
import { Link } from "wouter";
import { useT } from "@/i18n";

type Battery = {
  id: number;
  name: string;
  description: string | null;
  isForgeOfficial: boolean;
  editable: boolean;
  forkedFromId: number | null;
};
type Test = {
  testKey: string;
  label: string;
  category: string;
  scoreType: "grade_0_3" | "distance_in" | "time_sec" | "asymmetry_pct";
  unitLabel: string | null;
  side: "bilateral" | "unilateral";
  instructions: string | null;
  asymmetryUnit?: "pct" | "in" | null;
  asymmetryThreshold?: number | null;
};

type FlagBoardRow = {
  athleteId: number;
  name: string;
  lastScreenId: number | null;
  lastScreenDate: string | null;
  flags: { testKey: string; label: string; side: "left" | "right" | null; pain: boolean }[];
};

function slugify(label: string) {
  return label.trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "") || "test";
}

export default function MovementScreensPage() {
  const t = useT();
  const qc = useQueryClient();
  const [editingId, setEditingId] = useState<number | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Battery | null>(null);

  const { data: batteries = [], isLoading, isError, refetch } = useQuery<Battery[]>({
    queryKey: ["/api/coach/movement-screens/batteries"],
    queryFn: () => getJson("/api/coach/movement-screens/batteries"),
  });

  const fork = useMutation({
    mutationFn: async (batteryId: number) => {
      const res = await apiRequest("POST", `/api/coach/movement-screens/batteries/${batteryId}/fork`, {});
      return res.json() as Promise<Battery>;
    },
    onSuccess: (battery) => {
      qc.invalidateQueries({ queryKey: ["/api/coach/movement-screens/batteries"] });
      toast.success(t("Saved as \"{name}\", edit it freely", { name: battery.name }));
      setEditingId(battery.id);
    },
    onError: (err: ApiError) => toast.error(err.message || t("Couldn't duplicate that battery")),
  });

  const remove = useMutation({
    mutationFn: async (batteryId: number) => {
      await apiRequest("DELETE", `/api/coach/movement-screens/batteries/${batteryId}`);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/coach/movement-screens/batteries"] });
      toast.success(t("Deleted"));
      setDeleteTarget(null);
    },
    onError: (err: ApiError) => toast.error(err.message || t("Couldn't delete that battery")),
  });

  async function print(battery: Battery) {
    try {
      await shareOrDownloadFile(
        `/api/coach/movement-screens/batteries/${battery.id}/print.pdf`,
        `${battery.name}.pdf`,
        battery.name,
      );
    } catch {
      toast.error(t("Couldn't generate that PDF"));
    }
  }

  return (
    <AppShell title={t("Movement Screens")}>
      <FlagBoard />
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {isLoading ? (
          <div className="h-32 animate-pulse rounded-md bg-surface sm:col-span-2 lg:col-span-3" />
        ) : isError ? (
          // "No movement screens available yet" would send a coach off to build a battery that
          // already exists, or leave them assuming this athlete has never been screened.
          <Card className="sm:col-span-2 lg:col-span-3">
            <CardContent className="py-16">
              <ReadFailed what={t("the movement screens")} onRetry={() => void refetch()} />
            </CardContent>
          </Card>
        ) : batteries.length === 0 ? (
          // There was no zero-length branch at all here, so an unseeded battery library rendered
          // the page title over a completely blank body -- no text, no button, nothing to
          // indicate whether it was broken or simply empty.
          <Card className="sm:col-span-2 lg:col-span-3">
            <CardContent className="flex flex-col items-center gap-2 py-16 text-center">
              <p className="text-muted-foreground">
                {t("No movement screens available yet.")}
              </p>
              <p className="max-w-sm text-sm text-muted-foreground">
                {t("Forge's screening batteries load here once they're published. Nothing to do in the meantime.")}
              </p>
            </CardContent>
          </Card>
        ) : (
          batteries.map((b) => (
            <Card key={b.id}>
              <CardHeader>
                <div className="flex flex-wrap items-center gap-1.5">
                  {b.isForgeOfficial && <Badge>{t("FORGE")}</Badge>}
                  {b.forkedFromId != null && <Badge variant="outline">{t("customized")}</Badge>}
                </div>
                <CardTitle className="flex items-center gap-2 text-base">
                  <ClipboardCheck className="h-4 w-4 text-primary" />
                  {b.name}
                </CardTitle>
                {b.description && <CardDescription>{b.description}</CardDescription>}
              </CardHeader>
              <CardContent className="flex flex-wrap gap-2">
                {b.editable ? (
                  <Button size="sm" variant="outline" onClick={() => setEditingId(b.id)}>
                    {t("Edit")}
                  </Button>
                ) : (
                  <Button size="sm" variant="outline" onClick={() => fork.mutate(b.id)} disabled={fork.isPending}>
                    <Copy className="h-3.5 w-3.5" />
                    {t("Duplicate to edit")}
                  </Button>
                )}
                <Button size="sm" variant="outline" onClick={() => print(b)}>
                  <Printer className="h-3.5 w-3.5" />
                  {t("Print")}
                </Button>
                {b.editable && !b.isForgeOfficial && (
                  <Button
                    size="sm"
                    variant="ghost"
                    className="text-destructive hover:text-destructive"
                    onClick={() => setDeleteTarget(b)}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                )}
              </CardContent>
            </Card>
          ))
        )}
      </div>

      {editingId != null && <BatteryEditorDialog batteryId={editingId} onClose={() => setEditingId(null)} />}

      <ConfirmDialog
        open={deleteTarget !== null}
        onOpenChange={(o) => !o && setDeleteTarget(null)}
        title={t("Delete battery?")}
        description={
          deleteTarget ? t("Delete \"{name}\"? This reverts to any Forge default.", { name: deleteTarget.name }) : ""
        }
        confirmLabel={t("Delete")}
        isPending={remove.isPending}
        onConfirm={() => deleteTarget && remove.mutate(deleteTarget.id)}
      />
    </AppShell>
  );
}

function BatteryEditorDialog({ batteryId, onClose }: { batteryId: number; onClose: () => void }) {
  const t = useT();
  const qc = useQueryClient();
  const { data, isLoading, isError, refetch } = useQuery<{ battery: Battery; tests: Test[] }>({
    queryKey: [`/api/coach/movement-screens/batteries/${batteryId}`],
    queryFn: () => getJson(`/api/coach/movement-screens/batteries/${batteryId}`),
  });

  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [tests, setTests] = useState<Test[]>([]);
  const [hydrated, setHydrated] = useState(false);

  if (data && !hydrated) {
    setName(data.battery.name);
    setDescription(data.battery.description ?? "");
    setTests(data.tests);
    setHydrated(true);
  }

  const save = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("PUT", `/api/coach/movement-screens/batteries/${batteryId}`, {
        name,
        description: description.trim() || null,
        tests,
      });
      return res.json();
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/coach/movement-screens/batteries"] });
      toast.success(t("Saved"));
      onClose();
    },
    onError: (err: ApiError) => toast.error(err.message || t("Couldn't save that battery")),
  });

  function updateTest(i: number, patch: Partial<Test>) {
    setTests((ts) => ts.map((t, ti) => (ti === i ? { ...t, ...patch } : t)));
  }
  function move(i: number, dir: -1 | 1) {
    setTests((ts) => {
      const next = [...ts];
      const j = i + dir;
      if (j < 0 || j >= next.length) return ts;
      [next[i], next[j]] = [next[j], next[i]];
      return next;
    });
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[85vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{t("Edit Battery")}</DialogTitle>
          <DialogDescription>{t("Your own copy, editing this never touches Forge's version.")}</DialogDescription>
        </DialogHeader>
        {isError ? (
          // The editor would otherwise sit on a shimmer forever, so a coach waits on a battery
          // that is never going to arrive.
          <ReadFailed what={t("this battery")} onRetry={() => void refetch()} />
        ) : isLoading || !data ? (
          <div className="h-40 animate-pulse rounded-md bg-surface" />
        ) : (
          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label>{t("Name")}</Label>
              <Input value={name} onChange={(e) => setName(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label>{t("Description (optional)")}</Label>
              <Textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={2} />
            </div>

            <div className="space-y-2">
              {tests.map((test, i) => (
                <div key={i} className="space-y-2 rounded-md border border-border p-3">
                  <div className="flex items-center gap-2">
                    <Input
                      className="flex-1"
                      value={test.label}
                      onChange={(e) => updateTest(i, { label: e.target.value, testKey: slugify(e.target.value) })}
                      placeholder={t("Test name")}
                    />
                    <button type="button" onClick={() => move(i, -1)} className="text-muted-foreground hover:text-foreground">
                      <ArrowUp className="h-4 w-4" />
                    </button>
                    <button type="button" onClick={() => move(i, 1)} className="text-muted-foreground hover:text-foreground">
                      <ArrowDown className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setTests((ts) => ts.filter((_, ti) => ti !== i))}
                      className="text-muted-foreground hover:text-destructive"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-[1fr_1fr_auto]">
                    <div className="space-y-1">
                      <Label className="text-[10px] uppercase text-muted-foreground">{t("Category")}</Label>
                      <Input
                        value={test.category}
                        onChange={(e) => updateTest(i, { category: e.target.value })}
                        placeholder={t("e.g. Mobility")}
                      />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-[10px] uppercase text-muted-foreground">{t("Scored in")}</Label>
                      <Input
                        value={test.unitLabel ?? ""}
                        onChange={(e) =>
                          updateTest(i, { unitLabel: e.target.value, scoreType: inferMovementScreenScoreType(e.target.value) })
                        }
                        placeholder={t("e.g. 0-3, in, sec, reps")}
                      />
                    </div>
                    <div className="col-span-2 space-y-1 sm:col-span-1">
                      <Label className="text-[10px] uppercase text-muted-foreground">{t("Side")}</Label>
                      <div className="flex gap-1.5">
                        <Button
                          type="button"
                          size="sm"
                          variant={test.side === "bilateral" ? "default" : "outline"}
                          className="flex-1"
                          onClick={() => updateTest(i, { side: "bilateral" })}
                        >
                          {t("One score")}
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant={test.side === "unilateral" ? "default" : "outline"}
                          className="flex-1"
                          onClick={() => updateTest(i, { side: "unilateral" })}
                        >
                          {t("Left / Right")}
                        </Button>
                      </div>
                    </div>
                  </div>
                  {test.side === "unilateral" && (
                    <SideRuleField test={test} onChange={(patch) => updateTest(i, patch)} />
                  )}
                  <Textarea
                    value={test.instructions ?? ""}
                    onChange={(e) => updateTest(i, { instructions: e.target.value })}
                    placeholder={t("Instructions shown on the print sheet")}
                    rows={2}
                    autoResize
                    className="text-xs"
                  />
                </div>
              ))}
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() =>
                  setTests((ts) => [
                    ...ts,
                    {
                      testKey: `test_${ts.length + 1}`,
                      label: t("New test"),
                      category: "",
                      scoreType: "distance_in",
                      unitLabel: "",
                      side: "bilateral",
                      instructions: "",
                    },
                  ])
                }
              >
                <Plus className="h-3.5 w-3.5" />
                {t("Add test")}
              </Button>
            </div>

            <div className="flex justify-end gap-2 border-t border-border pt-3">
              <Button type="button" variant="ghost" onClick={onClose}>
                {t("Cancel")}
              </Button>
              <Button type="button" onClick={() => save.mutate()} disabled={save.isPending || !name.trim() || tests.length === 0}>
                {save.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                {t("Save")}
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

// The team flag board: every athlete in this coach's season roster, the date of
// their latest screen and what it flagged, most flags first. Each name opens the
// athlete's page, where the screen and its history live.
function FlagBoard() {
  const t = useT();
  const { data = [], isLoading, isError, refetch } = useQuery<FlagBoardRow[]>({
    queryKey: ["/api/coach/movement-screens/flag-board"],
    queryFn: () => getJson("/api/coach/movement-screens/flag-board"),
  });
  const screened = data.filter((r) => r.lastScreenId != null);
  return (
    <Card className="mb-4">
      <CardHeader>
        <CardTitle className="text-base">{t("Team flag board")}</CardTitle>
        <CardDescription>{t("Each athlete's latest screen and what it flagged. Tap a name to open their screens.")}</CardDescription>
      </CardHeader>
      <CardContent>
        {isLoading ? (
          <div className="h-24 animate-pulse rounded-md bg-surface" />
        ) : isError ? (
          <ReadFailed what={t("the team flag board")} onRetry={() => void refetch()} />
        ) : data.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("No athletes on your roster yet.")}</p>
        ) : (
          <div className="space-y-1.5">
            {screened.length === 0 && (
              <p className="text-sm text-muted-foreground">{t("Nobody has been screened yet.")}</p>
            )}
            {data.map((row) => (
              <div
                key={row.athleteId}
                className="flex flex-col gap-1 rounded-md border border-border p-2.5 text-sm sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0">
                  <Link href={`/coach/roster/${row.athleteId}`} className="font-semibold hover:underline">
                    {row.name}
                  </Link>
                  <p className="text-xs text-muted-foreground">
                    {row.lastScreenDate
                      ? t("Last screened {date}", {
                          date: t.date(new Date(`${row.lastScreenDate}T00:00:00`), { month: "short", day: "numeric", year: "numeric" }),
                        })
                      : t("Not screened yet")}
                  </p>
                </div>
                <div className="flex flex-wrap gap-1">
                  {row.flags.length === 0 && row.lastScreenDate ? (
                    <Badge variant="outline">{t("No flags")}</Badge>
                  ) : (
                    row.flags.map((f, i) => (
                      <Badge key={i} variant="destructive">
                        {f.label}
                        {f.side ? ` (${f.side === "left" ? t("L") : t("R")})` : ""}
                        {f.pain ? `, ${t("pain")}` : ""}
                      </Badge>
                    ))
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

// When the two sides of this test get flagged: more than N percent or N inches
// apart. Empty means the test's standard rule (asymmetryRuleFor).
function SideRuleField({ test, onChange }: { test: Test; onChange: (patch: Partial<Test>) => void }) {
  const t = useT();
  const rule = asymmetryRuleFor(test.testKey, test.asymmetryUnit, test.asymmetryThreshold);
  return (
    <div className="space-y-1">
      <Label className="text-[10px] uppercase text-muted-foreground">{t("Flag both sides when they are more than")}</Label>
      <div className="flex gap-1.5">
        <Input
          type="number"
          step="0.1"
          className="w-24"
          value={rule.threshold}
          onChange={(e) => {
            const n = Number(e.target.value);
            onChange({ asymmetryUnit: rule.unit, asymmetryThreshold: n > 0 ? n : null });
          }}
        />
        <Button
          type="button"
          size="sm"
          variant={rule.unit === "pct" ? "default" : "outline"}
          onClick={() => onChange({ asymmetryUnit: "pct", asymmetryThreshold: rule.threshold })}
        >
          {t("% apart")}
        </Button>
        <Button
          type="button"
          size="sm"
          variant={rule.unit === "in" ? "default" : "outline"}
          onClick={() => onChange({ asymmetryUnit: "in", asymmetryThreshold: rule.threshold })}
        >
          {t("in apart")}
        </Button>
      </div>
    </div>
  );
}
