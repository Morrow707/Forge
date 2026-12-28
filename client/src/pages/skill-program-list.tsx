import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocation } from "wouter";
import { AppShell } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { AssignSkillProgramDialog } from "@/components/assign-skill-program-dialog";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { ExerciseOwnershipBadge } from "@/components/exercise-ownership-badge";
import { apiRequest, ApiError } from "@/lib/queryClient";
import { toast } from "sonner";
import {
  Plus,
  Target,
  Trash2,
  Users,
  CalendarRange,
  Send,
  Copy,
  CalendarPlus,
  Sparkles,
  Heart,
  Search,
} from "lucide-react";
import { todayIso } from "@/lib/local-date";
import { ReadFailed } from "@/components/read-failed";
import { useT } from "@/i18n";
import { cn } from "@/lib/utils";
import { orderProgramsForLibrary } from "@/lib/library-program-order";

type SkillProgramSummary = {
  id: number;
  name: string;
  description: string | null;
  weekCount: number;
  dayCount: number;
  assignedAthleteCount: number;
  isForgeOfficial?: boolean;
  ownerLabel?: string;
  editable?: boolean;
};

type RosterEntry = { id: number; name: string; email: string };

/** Skill Programs list -- mirrors ProgramListPage's layout (create/list/
 * duplicate/delete/assign) but reads/writes the wholly separate
 * skill_programs table/API and drops the AI-assist and self-assign paths,
 * which don't apply here yet. */
export function SkillProgramListPage({
  apiBase,
  routeBase,
  title,
  emptyStateText,
  libraryTabs,
  showAssign = true,
  showSelfAssign = false,
}: {
  apiBase: string;
  routeBase: string;
  title: string;
  emptyStateText: string;
  libraryTabs?: ReactNode;
  showAssign?: boolean;
  /** Same self-assignment shape as ProgramListPage -- coachId === athleteId,
   * lands the skill program on the caller's own calendar with no roster
   * picker. Only a Free Agent passes this. */
  showSelfAssign?: boolean;
  /** REMOVED: aiFirstCreate. Nothing ever passed it on either list page -- see
   * ProgramListPage for the full reasoning and for what rebuilding it would need. */
}) {
  const t = useT();
  const qc = useQueryClient();
  const [, navigate] = useLocation();
  const { data: programs = [], isLoading, isError, refetch } = useQuery<SkillProgramSummary[]>({
    queryKey: [`${apiBase}/skill-programs`],
  });
  const { data: roster = [] } = useQuery<RosterEntry[]>({
    queryKey: ["/api/coach/roster"],
    enabled: showAssign,
  });

  // A person's own hearts on skill programs (server/program-favorites.ts), the twin of the
  // program list's. Asked fresh on every open: the app keeps answers on the device, and a
  // saved copy would draw a new heart empty and order the library by old hearts.
  const {
    data: favoriteData,
    isError: favoritesFailed,
    isFetchedAfterMount: favoritesAreFresh,
  } = useQuery<{ programIds: number[] }>({
    queryKey: ["/api/skill-program-favorites"],
    refetchOnMount: "always",
  });
  const favoriteIds = useMemo(() => new Set(favoriteData?.programIds ?? []), [favoriteData]);
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [search, setSearch] = useState("");
  const favoriteMutation = useMutation({
    mutationFn: async (vars: { id: number; favorite: boolean }) => {
      const res = await apiRequest("PUT", `/api/skill-program-favorites/${vars.id}`, { favorite: vars.favorite });
      return (await res.json()) as { programIds: number[] };
    },
    onMutate: async (vars) => {
      await qc.cancelQueries({ queryKey: ["/api/skill-program-favorites"] });
      const before = qc.getQueryData<{ programIds: number[] }>(["/api/skill-program-favorites"]);
      const ids = new Set(before?.programIds ?? []);
      if (vars.favorite) ids.add(vars.id);
      else ids.delete(vars.id);
      qc.setQueryData(["/api/skill-program-favorites"], { programIds: Array.from(ids) });
      return { before };
    },
    onError: (err: ApiError, _vars, context) => {
      qc.setQueryData(["/api/skill-program-favorites"], context?.before);
      toast.error(err.message ? t(err.message) : t("Could not change that favorite"));
    },
    onSuccess: (data) => qc.setQueryData(["/api/skill-program-favorites"], data),
  });
  // Favorites first, then A to Z, by the hearts as they stood when the library opened, so a
  // card does not jump away under the finger that tapped its heart.
  const [favoritesAtOpen, setFavoritesAtOpen] = useState<ReadonlySet<number> | null>(null);
  useEffect(() => {
    if (favoriteData && favoritesAreFresh && favoritesAtOpen === null) {
      setFavoritesAtOpen(new Set(favoriteData.programIds));
    }
  }, [favoriteData, favoritesAreFresh, favoritesAtOpen]);
  const shown = useMemo(() => {
    const words = search.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const matched = programs.filter((p) => {
      const text = `${p.name} ${p.description ?? ""}`.toLowerCase();
      return words.every((w) => text.includes(w));
    });
    const ordered = orderProgramsForLibrary(matched, favoritesAtOpen ?? favoriteIds, false);
    return favoritesOnly ? ordered.filter((p) => favoriteIds.has(p.id)) : ordered;
  }, [programs, search, favoritesOnly, favoriteIds, favoritesAtOpen]);
  const favoriteCount = useMemo(() => programs.filter((p) => favoriteIds.has(p.id)).length, [programs, favoriteIds]);

  const [dialogOpen, setDialogOpen] = useState(false);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [assignProgramId, setAssignProgramId] = useState<number | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<SkillProgramSummary | null>(null);
  const [selfAssignProgramId, setSelfAssignProgramId] = useState<number | null>(null);
  const [selfAssignDate, setSelfAssignDate] = useState(() =>
    todayIso(),
  );

  const createMutation = useMutation({
    mutationFn: async (overrideName?: string) => {
      const res = await apiRequest("POST", `${apiBase}/skill-programs`, {
        name: overrideName ?? name,
        description,
        weeks: [],
      });
      return res.json();
    },
    onSuccess: (program) => {
      qc.invalidateQueries({ queryKey: [`${apiBase}/skill-programs`] });
      toast.success(t("Skill program created — start adding days"));
      setDialogOpen(false);
      setName("");
      setDescription("");
      navigate(`${routeBase}/${program.id}`);
    },
    onError: (err: ApiError) => toast.error(err.message ? t(err.message) : t("Could not create skill program")),
  });

  // AI Assist, the skills twin of ProgramListPage's own. Two steps in one
  // mutation so the button has a single loading state: ask for a draft structure,
  // then create a real fully-editable skill program from it, exactly as "Create"
  // does. Nothing is assigned or published.
  //
  // Athlete-only because /skill-programs/ai-draft only exists under /api/athlete
  // (gated on the skillsAi entitlement, which is separate from strengthAi --
  // paying for one never unlocks the other). The route and
  // storage.generateSkillProgramDraft behind it were complete and had no caller
  // at all, so the one AI path on the skills side was unreachable.
  const aiDraftEnabled = apiBase === "/api/athlete";
  const [aiDialogOpen, setAiDialogOpen] = useState(false);
  const [aiPrompt, setAiPrompt] = useState("");
  const aiDraftMutation = useMutation({
    mutationFn: async () => {
      const draftRes = await apiRequest("POST", `${apiBase}/skill-programs/ai-draft`, {
        prompt: aiPrompt,
      });
      const draft: { structure: unknown; note: string | null } | null = await draftRes.json();
      if (!draft) return null;
      const res = await apiRequest("POST", `${apiBase}/skill-programs`, draft.structure);
      const program = await res.json();
      return { program, note: draft.note };
    },
    onSuccess: (result) => {
      if (!result?.program) {
        toast.error(t("AI assist isn't available right now"));
        return;
      }
      qc.invalidateQueries({ queryKey: [`${apiBase}/skill-programs`] });
      toast.success(t("Draft created, review it before assigning it to anything"));
      if (result.note) toast.info(result.note, { duration: 10000 });
      setAiDialogOpen(false);
      setAiPrompt("");
      navigate(`${routeBase}/${result.program.id}`);
    },
    onError: (err: ApiError) => toast.error(err.message ? t(err.message) : t("Could not generate a draft")),
  });

  // Self-assignment: coachId === athleteId -- lands the skill program on the
  // caller's own personal calendar, same as ProgramListPage's
  // selfAssignMutation.
  const selfAssignMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", `${apiBase}/my/skill-assignments`, {
        skillProgramId: selfAssignProgramId,
        startDate: selfAssignDate,
      });
      return res.json();
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/athlete/calendar"] });
      toast.success(t("Added to your calendar"));
      setSelfAssignProgramId(null);
    },
    onError: (err: ApiError) => toast.error(err.message ? t(err.message) : t("Could not add to your calendar")),
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: number) => {
      await apiRequest("DELETE", `${apiBase}/skill-programs/${id}`);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: [`${apiBase}/skill-programs`] });
      toast.success(t("Skill program deleted"));
      setDeleteTarget(null);
    },
    onError: (err: ApiError) => toast.error(err.message ? t(err.message) : t("Could not delete skill program")),
  });

  const duplicateMutation = useMutation({
    mutationFn: async (source: SkillProgramSummary) => {
      const detailRes = await apiRequest("GET", `${apiBase}/skill-programs/${source.id}`);
      const detail = await detailRes.json();
      const res = await apiRequest("POST", `${apiBase}/skill-programs`, {
        name: `${source.name} (Copy)`,
        description: detail.description ?? null,
        weeks: detail.weeks.map((w: any) => ({
          weekNumber: w.weekNumber,
          name: w.name,
          days: w.days.map((d: any) => ({
            dayNumber: d.dayNumber,
            title: d.title,
            isRestDay: d.isRestDay,
            exercises: d.exercises.map((ex: any) => ({
              skillExerciseId: ex.skillExercise.id,
              orderIndex: ex.orderIndex,
              sets: ex.sets,
              reps: ex.reps,
              restSeconds: ex.restSeconds,
              notes: ex.notes,
            })),
          })),
        })),
      });
      return res.json();
    },
    onSuccess: (program) => {
      qc.invalidateQueries({ queryKey: [`${apiBase}/skill-programs`] });
      toast.success(t("Skill program duplicated"));
      navigate(`${routeBase}/${program.id}`);
    },
    onError: (err: ApiError) => toast.error(err.message ? t(err.message) : t("Could not duplicate skill program")),
  });

  const listControls =
    !isError && programs.length > 0 ? (
      <>
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t("Search skill programs")}
            className="pl-9"
            data-testid="input-skill-program-search"
          />
        </div>
        {!favoritesFailed && (
          <div className="flex gap-2" role="group" aria-label={t("Which skill programs to show")}>
            <Button
              size="sm"
              variant={favoritesOnly ? "outline" : "secondary"}
              aria-pressed={!favoritesOnly}
              onClick={() => setFavoritesOnly(false)}
              data-testid="button-skill-programs-all"
            >
              {t("All")}
            </Button>
            <Button
              size="sm"
              variant={favoritesOnly ? "secondary" : "outline"}
              aria-pressed={favoritesOnly}
              onClick={() => setFavoritesOnly(true)}
              data-testid="button-skill-programs-favorites"
            >
              <Heart className={cn("h-3.5 w-3.5", favoritesOnly && "fill-current")} />
              {t("Favorites ({count})", { count: favoriteCount })}
            </Button>
          </div>
        )}
      </>
    ) : null;

  return (
    <AppShell
      title={title}
      subheader={
        libraryTabs || listControls ? (
          <div className="space-y-2">
            {libraryTabs}
            {listControls}
          </div>
        ) : undefined
      }
      actions={
        <div className="flex items-center gap-2">
          {aiDraftEnabled && (
            <Button variant="outline" onClick={() => setAiDialogOpen(true)}>
              <Sparkles className="h-4 w-4" />
              {t("AI Assist")}
            </Button>
          )}
          <Button onClick={() => setDialogOpen(true)}>
            <Plus className="h-4 w-4" />
            {t("New Skill Program")}
          </Button>
        </div>
      }
    >
      {isError && (
        <Card>
          <CardContent className="py-16">
            <ReadFailed what={t("your skill programs")} onRetry={() => void refetch()} />
          </CardContent>
        </Card>
      )}

      {!isError && !isLoading && programs.length === 0 && (
        <Card>
          <CardContent className="flex flex-col items-center gap-3 py-16 text-center">
            <Target className="h-10 w-10 text-muted-foreground" />
            <p className="text-muted-foreground">{emptyStateText}</p>
            <Button onClick={() => setDialogOpen(true)}>
              <Plus className="h-4 w-4" />
              {t("New Skill Program")}
            </Button>
          </CardContent>
        </Card>
      )}

      {!isError && programs.length > 0 && shown.length === 0 && (
        <p className="mb-4 text-sm text-muted-foreground" data-testid="text-no-skill-program-match">
          {favoritesOnly && favoriteCount === 0
            ? t("No favorites yet. Tap the heart on a skill program to keep it here.")
            : favoritesOnly
              ? t("None of your favorites match \"{search}\".", { search })
              : t("No skill programs match \"{search}\".", { search })}
        </p>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {shown.map((p) => (
          <Card key={p.id} className="flex flex-col">
            <CardContent className="flex flex-1 flex-col gap-3 p-5">
              <div className="cursor-pointer" onClick={() => navigate(`${routeBase}/${p.id}`)}>
                <div className="flex items-start justify-between gap-2">
                  <p className="font-display text-xl font-bold uppercase tracking-wide">
                    {p.name}
                  </p>
                  <div className="flex shrink-0 items-center gap-1">
                    {p.ownerLabel && (
                      <ExerciseOwnershipBadge
                        isForgeOfficial={!!p.isForgeOfficial}
                        ownerLabel={p.ownerLabel}
                        className="shrink-0"
                      />
                    )}
                    {!favoritesFailed && (
                      <Button
                        size="icon"
                        variant="ghost"
                        className="h-8 w-8"
                        aria-pressed={favoriteIds.has(p.id)}
                        aria-label={
                          favoriteIds.has(p.id)
                            ? t("Remove {name} from favorites", { name: p.name })
                            : t("Add {name} to favorites", { name: p.name })
                        }
                        data-testid={`button-favorite-skill-program-${p.id}`}
                        onClick={(e) => {
                          // The header around this opens the skill program; the heart must not.
                          e.stopPropagation();
                          favoriteMutation.mutate({ id: p.id, favorite: !favoriteIds.has(p.id) });
                        }}
                      >
                        <Heart className={cn("h-4 w-4", favoriteIds.has(p.id) ? "fill-primary text-primary" : "text-muted-foreground")} />
                      </Button>
                    )}
                  </div>
                </div>
                {p.description && (
                  <p className="mt-1 line-clamp-2 text-sm text-muted-foreground">
                    {p.description}
                  </p>
                )}
              </div>
              <div className="mt-auto space-y-2">
                <div className="flex items-center justify-between border-t border-border pt-3 text-xs text-muted-foreground">
                  <span className="flex items-center gap-1">
                    <CalendarRange className="h-3.5 w-3.5" />
                    {t("{weeks} wk · {days} days", { weeks: p.weekCount, days: p.dayCount })}
                  </span>
                  <span className="flex items-center gap-1">
                    <Users className="h-3.5 w-3.5" />
                    {p.assignedAthleteCount}
                  </span>
                  <div className="flex items-center">
                    <Button
                      size="icon"
                      variant="ghost"
                      aria-label={t("Duplicate {name}", { name: p.name })}
                      title={t("Duplicate as a new editable skill program")}
                      disabled={duplicateMutation.isPending}
                      onClick={() => duplicateMutation.mutate(p)}
                    >
                      <Copy className="h-4 w-4" />
                    </Button>
                    {p.editable !== false && (
                      <Button
                        size="icon"
                        variant="ghost"
                        aria-label={t("Delete {name}", { name: p.name })}
                        onClick={() => setDeleteTarget(p)}
                      >
                        <Trash2 className="h-4 w-4 text-destructive" />
                      </Button>
                    )}
                  </div>
                </div>
                {showAssign && (
                  <Button
                    size="sm"
                    variant="secondary"
                    className="w-full"
                    onClick={() => setAssignProgramId(p.id)}
                  >
                    <Send className="h-3.5 w-3.5" />
                    {t("Assign")}
                  </Button>
                )}
                {showSelfAssign && (
                  <Button
                    size="sm"
                    variant="secondary"
                    className="w-full"
                    onClick={() => {
                      setSelfAssignDate(todayIso());
                      setSelfAssignProgramId(p.id);
                    }}
                  >
                    <CalendarPlus className="h-3.5 w-3.5" />
                    {t("Add to My Calendar")}
                  </Button>
                )}
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      <Dialog open={aiDialogOpen} onOpenChange={setAiDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Sparkles className="h-5 w-5 text-primary" />
              {t("AI skill program draft")}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label htmlFor="skill-ai-prompt">{t("What do you want to work on?")}</Label>
            <Textarea
              id="skill-ai-prompt"
              value={aiPrompt}
              onChange={(e) => setAiPrompt(e.target.value)}
              rows={4}
              placeholder={t("e.g. eight weeks of pitching mechanics, three sessions a week, mostly command work and a long-toss progression")}
            />
            <p className="text-xs text-muted-foreground">
              {t("You get an editable draft to review, nothing is assigned to your calendar until you say so.")}
            </p>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setAiDialogOpen(false)}>
              {t("Cancel")}
            </Button>
            <Button
              onClick={() => aiDraftMutation.mutate()}
              disabled={aiDraftMutation.isPending || aiPrompt.trim().length === 0}
            >
              {aiDraftMutation.isPending ? t("Drafting…") : t("Draft it")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("New Skill Program")}</DialogTitle>
          </DialogHeader>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              createMutation.mutate(undefined);
            }}
            className="space-y-4"
          >
            <div className="space-y-1.5">
              <Label htmlFor="skprog-name">{t("Skill program name")}</Label>
              <Input
                id="skprog-name"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={t("e.g. Preseason Hitting Progression")}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="skprog-desc">{t("Description (optional)")}</Label>
              <Textarea
                id="skprog-desc"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder={t("What is this skill program for?")}
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setDialogOpen(false)}>
                {t("Cancel")}
              </Button>
              <Button type="submit" disabled={createMutation.isPending}>
                {createMutation.isPending ? t("Creating…") : t("Create & Build")}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {showAssign && (
        <AssignSkillProgramDialog
          open={assignProgramId !== null}
          onOpenChange={(open) => !open && setAssignProgramId(null)}
          roster={roster}
          programs={programs}
          programId={assignProgramId ?? undefined}
        />
      )}

      {showSelfAssign && (
        <Dialog
          open={selfAssignProgramId !== null}
          onOpenChange={(open) => !open && setSelfAssignProgramId(null)}
        >
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{t("Add to My Calendar")}</DialogTitle>
            </DialogHeader>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                selfAssignMutation.mutate();
              }}
              className="space-y-4"
            >
              <div className="space-y-1.5">
                <Label htmlFor="skill-self-assign-date">{t("Start date")}</Label>
                <Input
                  id="skill-self-assign-date"
                  type="date"
                  value={selfAssignDate}
                  onChange={(e) => setSelfAssignDate(e.target.value)}
                  required
                />
                <p className="text-xs text-muted-foreground">
                  {t("Day 1 of Week 1 lands on this date.")}
                </p>
              </div>
              <DialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setSelfAssignProgramId(null)}
                >
                  {t("Cancel")}
                </Button>
                <Button type="submit" disabled={selfAssignMutation.isPending}>
                  {selfAssignMutation.isPending ? t("Adding…") : t("Add to Calendar")}
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      )}

      <ConfirmDialog
        open={deleteTarget !== null}
        onOpenChange={(o) => !o && setDeleteTarget(null)}
        title={t("Delete skill program?")}
        description={deleteTarget ? t("Delete \"{name}\"? This cannot be undone.", { name: deleteTarget.name }) : ""}
        confirmLabel={t("Delete")}
        isPending={deleteMutation.isPending}
        onConfirm={() => deleteTarget && deleteMutation.mutate(deleteTarget.id)}
      />
    </AppShell>
  );
}
