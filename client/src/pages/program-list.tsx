import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { searchPrograms } from "@shared/program-search";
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { AssignProgramDialog } from "@/components/assign-program-dialog";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { ExerciseOwnershipBadge } from "@/components/exercise-ownership-badge";
import { apiRequest, ApiError } from "@/lib/queryClient";
import { toast } from "sonner";
import {
  Plus,
  ListChecks,
  Trash2,
  Users,
  CalendarRange,
  Send,
  Copy,
  Sparkles,
  CalendarPlus,
  Camera,
  Search,
  Heart,
  Shuffle,
  FileUp,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { orderProgramsForLibrary } from "@/lib/library-program-order";
import { ProgramPhotoImportDialog } from "@/components/program-photo-import-dialog";
import { ProgramImportDialog } from "@/components/program-import-dialog";
import { programPayloadFromImport } from "@/lib/imported-program-payload";
import type { BuilderDay } from "@/lib/program-import-to-builder";
import { SelfSeasonAssignDialog } from "@/components/self-season-assign-dialog";
import { ReadFailed } from "@/components/read-failed";
import { useT } from "@/i18n";
import { OWN_TRAINING_ROUTES } from "@shared/own-training-routes";
import { StartHereCard } from "@/components/start-here-card";
import { FinishedProgramCard } from "@/components/finished-program-card";
import { usePickerProfile } from "@/lib/workout-picker-api";
import { programLevelOf } from "@shared/program-level";
import { PICKER_LEVELS, type PickerLevel } from "@shared/workout-picker";

type ProgramSummary = {
  id: number;
  name: string;
  description: string | null;
  weekCount: number;
  dayCount: number;
  assignedAthleteCount: number;
  isForgeOfficial?: boolean;
  ownerLabel?: string;
  editable?: boolean;
  /** Admin library only: whether this program is posted for everybody or kept to the admin. */
  isPublished?: boolean;
  // Tags the search reads (shared/program-search.ts).
  sport?: string | null;
  seasonPhase?: string | null;
  positions?: string[] | null;
  joints?: string[] | null;
  purposes?: string[] | null;
};

type RosterEntry = { id: number; name: string; email: string };

/** Program list, shared by the coach ("your programs + shared Forge
 * templates") and admin ("your Forge program library only") experiences --
 * same layout, pointed at different API/route prefixes. */
export function ProgramListPage({
  apiBase,
  routeBase,
  title,
  emptyStateText,
  showAssign = true,
  showAiAssist = false,
  showSelfAssign = false,
  libraryTabs,
}: {
  apiBase: string;
  routeBase: string;
  title: string;
  emptyStateText: string;
  showAssign?: boolean;
  showAiAssist?: boolean;
  /** Renders the Programs/Exercise Bank tab strip under the title -- only
   * the coach's Library page passes this (see LibraryTabs). */
  libraryTabs?: ReactNode;
  /** Assigns a program straight to the caller's own calendar
   * (coachId === athleteId) -- admin's own training, or a Free Agent
   * athlete's self-built program. Separate from showAssign's multi-athlete
   * roster dialog, which doesn't apply to either of those. */
  showSelfAssign?: boolean;
  /** REMOVED: aiFirstCreate, and the "Build Your Program" questionnaire behind it.
   *
   * It asked four questions, compiled them into a prompt, created an EMPTY program,
   * stashed the prompt in sessionStorage and navigated to the builder, where the AI
   * panel read it, deleted it, and -- on the athlete side, behind a paid gate nobody
   * had passed -- answered "this is a paid upgrade, coming soon". The athlete had
   * answered four questions about their goals, lost the answers, and was standing in a
   * program with zero days.
   *
   * It was pulled from the athlete pages for that reason and then passed by nobody at
   * all: four call sites across two list pages, none of which supplied it. Parked UI
   * with live plumbing rots quietly, so it is gone rather than left to be rediscovered
   * by the next audit. Rebuilding it needs a real entitlement the client can read
   * BEFORE asking the questions, and it should create the program only once the AI has
   * actually answered -- never the other way round. */
}) {
  const t = useT();
  const qc = useQueryClient();
  const [, navigate] = useLocation();
  // The Workout Picker builds one session for the reader's own training (Free Agent, coach,
  // admin), and this list is where the session it saves ends up.
  // A coached athlete's coach sets their training, so the picker and "Start here" are drawn only
  // once the server has said this person may use them (never on an unknown answer).
  const ownRole = apiBase.replace("/api/", "");
  const { data: pickerProfile } = usePickerProfile(OWN_TRAINING_ROUTES[ownRole]?.picker ? ownRole : undefined);
  const pickerHref = pickerProfile?.allowed === true ? (OWN_TRAINING_ROUTES[ownRole]?.picker ?? null) : null;
  // Forge programs say their level in their name; one tap keeps the list to that level.
  const [levelFilter, setLevelFilter] = useState<PickerLevel | null>(null);
  const { data: programs = [], isLoading, isError, refetch } = useQuery<ProgramSummary[]>({
    queryKey: [`${apiBase}/programs`],
  });
  const { data: roster = [], isError: rosterFailed } = useQuery<RosterEntry[]>({
    queryKey: ["/api/coach/roster"],
    enabled: showAssign,
  });

  // One search box over the whole list: name, description, sport and tags, with the nicknames and
  // typo tolerance the exercise search has ("soccer preseason", "pitcher", "knee return").
  const [search, setSearch] = useState("");
  // The search bar is pinned, so a search typed halfway down the list would show its results
  // from the middle; each change of the search starts the list from the top instead.
  const searchTyped = useRef(false);
  useEffect(() => {
    if (!searchTyped.current) {
      searchTyped.current = true;
      return;
    }
    window.scrollTo({ top: 0 });
  }, [search]);
  // A person's own hearts (server/program-favorites.ts). Never anybody else's.
  // Asked again every time the library opens: the app keeps a copy of answers on the device, and
  // a copy from before a heart was tapped (here or on another device) would draw it empty.
  const {
    data: favoriteData,
    isError: favoritesFailed,
    isFetchedAfterMount: favoritesAreFresh,
  } = useQuery<{ programIds: number[] }>({
    queryKey: ["/api/program-favorites"],
    refetchOnMount: "always",
  });
  const favoriteIds = useMemo(() => new Set(favoriteData?.programIds ?? []), [favoriteData]);
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const favoriteMutation = useMutation({
    mutationFn: async (vars: { id: number; favorite: boolean }) => {
      const res = await apiRequest("PUT", `/api/program-favorites/${vars.id}`, { favorite: vars.favorite });
      return (await res.json()) as { programIds: number[] };
    },
    // The heart fills at the tap and is put back if the server says no.
    onMutate: async (vars) => {
      await qc.cancelQueries({ queryKey: ["/api/program-favorites"] });
      const before = qc.getQueryData<{ programIds: number[] }>(["/api/program-favorites"]);
      const ids = new Set(before?.programIds ?? []);
      if (vars.favorite) ids.add(vars.id);
      else ids.delete(vars.id);
      qc.setQueryData(["/api/program-favorites"], { programIds: Array.from(ids) });
      return { before };
    },
    onError: (err: ApiError, _vars, context) => {
      qc.setQueryData(["/api/program-favorites"], context?.before);
      toast.error(err.message ? t(err.message) : t("Could not change that favorite"));
    },
    onSuccess: (data) => qc.setQueryData(["/api/program-favorites"], data),
  });
  // Favorites lead the library, then A to Z. The order follows the hearts as they stood when the
  // library was opened: a card tapped halfway down the list stays under the finger and is at the
  // top the next time the library is opened.
  const [favoritesAtOpen, setFavoritesAtOpen] = useState<ReadonlySet<number> | null>(null);
  useEffect(() => {
    if (favoriteData && favoritesAreFresh && favoritesAtOpen === null) {
      setFavoritesAtOpen(new Set(favoriteData.programIds));
    }
  }, [favoriteData, favoritesAreFresh, favoritesAtOpen]);
  const shown = useMemo(() => {
    const matched = searchPrograms(programs, search);
    const ordered = orderProgramsForLibrary(matched, favoritesAtOpen ?? favoriteIds, search.trim() !== "");
    const hearted = favoritesOnly ? ordered.filter((p) => favoriteIds.has(p.id)) : ordered;
    return levelFilter === null ? hearted : hearted.filter((p) => programLevelOf(p.name) === levelFilter);
  }, [programs, search, favoritesOnly, favoriteIds, favoritesAtOpen, levelFilter]);
  const someProgramHasALevel = useMemo(() => programs.some((p) => programLevelOf(p.name) !== null), [programs]);
  const favoriteCount = useMemo(() => programs.filter((p) => favoriteIds.has(p.id)).length, [programs, favoriteIds]);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [assignProgramId, setAssignProgramId] = useState<number | null>(null);
  // The Workout Picker sends a coach here with ?assign=<program id> to assign the workout just
  // saved. It opens once, when the list holds that program.
  const askedToAssign = useRef(Number(new URLSearchParams(window.location.search).get("assign")) || null);
  useEffect(() => {
    const id = askedToAssign.current;
    if (!showAssign || id === null || !programs.some((p) => p.id === id)) return;
    askedToAssign.current = null;
    setAssignProgramId(id);
  }, [programs, showAssign]);
  const [deleteTarget, setDeleteTarget] = useState<ProgramSummary | null>(null);
  const [aiDialogOpen, setAiDialogOpen] = useState(false);
  const [photoImportOpen, setPhotoImportOpen] = useState(false);
  const [fileImportOpen, setFileImportOpen] = useState(false);
  // Each program of a several-file import is saved the moment the reader accepts it.
  async function saveImportedProgram(days: BuilderDay[], name: string | null) {
    await apiRequest("POST", `${apiBase}/programs`, programPayloadFromImport(name ?? "", days));
    qc.invalidateQueries({ queryKey: [`${apiBase}/programs`] });
  }
  const [aiPrompt, setAiPrompt] = useState("");
  // Only meaningful for the coach ("build for a roster athlete") case --
  // admin/Free Agent self-service always builds for themselves (see
  // aiDraftMutation), so this stays unused there.
  const [aiAthleteId, setAiAthleteId] = useState<number | null>(null);
  const [selfAssignProgramId, setSelfAssignProgramId] = useState<number | null>(null);

  const createMutation = useMutation({
    mutationFn: async (vars?: { name?: string }) => {
      const res = await apiRequest("POST", `${apiBase}/programs`, {
        name: vars?.name ?? name,
        description,
        weeks: [],
      });
      return { program: await res.json() };
    },
    onSuccess: ({ program }) => {
      qc.invalidateQueries({ queryKey: [`${apiBase}/programs`] });
      toast.success(t("Program created — start adding days"));
      setDialogOpen(false);
      setName("");
      setDescription("");
      navigate(`${routeBase}/${program.id}`);
    },
    onError: (err: ApiError) => toast.error(err.message ? t(err.message) : t("Could not create program")),
  });

  // Admin only: post a program for everybody, or take it back so only the admin sees it.
  const canPost = apiBase === "/api/admin";
  const publishMutation = useMutation({
    mutationFn: async (vars: { id: number; published: boolean }) => {
      await apiRequest("POST", `${apiBase}/programs/${vars.id}/published`, { published: vars.published });
      return vars;
    },
    onSuccess: (vars) => {
      qc.invalidateQueries({ queryKey: [`${apiBase}/programs`] });
      toast.success(vars.published ? t("Posted. Everyone can see it now.") : t("Unposted. Only you can see it now."));
    },
    onError: (err: ApiError) => toast.error(err.message ? t(err.message) : t("Could not change who sees this program")),
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: number) => {
      await apiRequest("DELETE", `${apiBase}/programs/${id}`);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: [`${apiBase}/programs`] });
      toast.success(t("Program deleted"));
      setDeleteTarget(null);
    },
    onError: (err: ApiError) => toast.error(err.message ? t(err.message) : t("Could not delete program")),
  });

  // Clones a program's full week/day/exercise structure under a new name --
  // works on a read-only Forge program too, since the copy is a normal,
  // fully editable program owned by whoever duplicated it.
  const duplicateMutation = useMutation({
    mutationFn: async (source: ProgramSummary) => {
      const detailRes = await apiRequest("GET", `${apiBase}/programs/${source.id}`);
      const detail = await detailRes.json();
      const res = await apiRequest("POST", `${apiBase}/programs`, {
        name: `${source.name} (Copy)`,
        description: detail.description ?? null,
        sport: detail.sport ?? null,
        seasonPhase: detail.seasonPhase ?? null,
        positions: detail.positions ?? null,
        joints: detail.joints ?? null,
        purposes: detail.purposes ?? null,
        weeks: detail.weeks.map((w: any) => ({
          weekNumber: w.weekNumber,
          name: w.name,
          days: w.days.map((d: any) => ({
            dayNumber: d.dayNumber,
            title: d.title,
            isRestDay: d.isRestDay,
            exercises: d.exercises.map((ex: any) => ({
              exerciseId: ex.exercise.id,
              orderIndex: ex.orderIndex,
              sets: ex.sets,
              reps: ex.reps,
              weight: ex.weight,
              restSeconds: ex.restSeconds,
              notes: ex.notes,
              supersetGroup: ex.supersetGroup,
              trackingLevel: ex.trackingLevel,
              videoCheckEnabled: ex.videoCheckEnabled,
            })),
          })),
        })),
      });
      return res.json();
    },
    onSuccess: (program) => {
      qc.invalidateQueries({ queryKey: [`${apiBase}/programs`] });
      toast.success(t("Program duplicated"));
      navigate(`${routeBase}/${program.id}`);
    },
    onError: (err: ApiError) => toast.error(err.message ? t(err.message) : t("Could not duplicate program")),
  });

  // Two steps in one mutation so the button shows a single loading state:
  // ask the AI for a draft structure, then create a real (fully editable)
  // program from it exactly the way "Create & Build" does. The coach lands
  // in the normal builder to review and change anything before it's ever
  // assigned to an athlete -- this never assigns or publishes anything.
  const aiDraftMutation = useMutation({
    mutationFn: async () => {
      const draftRes = await apiRequest("POST", `${apiBase}/programs/ai-draft`, {
        prompt: aiPrompt,
        athleteId: aiAthleteId ?? undefined,
      });
      const draft: { structure: unknown; note: string | null } | null = await draftRes.json();
      if (!draft) return null;
      const res = await apiRequest("POST", `${apiBase}/programs`, draft.structure);
      const program = await res.json();
      return { program, note: draft.note };
    },
    onSuccess: (result) => {
      if (!result?.program) {
        toast.error(t("AI assist isn't available right now"));
        return;
      }
      qc.invalidateQueries({ queryKey: [`${apiBase}/programs`] });
      toast.success(t("Draft created, review it before assigning to anyone"));
      if (result.note) {
        toast.info(result.note, { duration: 10000 });
      }
      setAiDialogOpen(false);
      setAiPrompt("");
      setAiAthleteId(null);
      navigate(`${routeBase}/${result.program.id}`);
    },
    onError: (err: ApiError) => toast.error(err.message ? t(err.message) : t("Could not generate a draft")),
  });

  // The search bar rides in the shell's pinned header, under the buttons, so it stays on screen
  // while the list scrolls (Scott, 2026-11-23: "permanent, no scroll").
  const searchBar =
    !isError && programs.length > 0 ? (
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={t("Search programs: soccer preseason, pitcher, knee return…")}
          className="pl-9"
          data-testid="input-program-search"
        />
      </div>
    ) : null;
  // All or only the hearts. The search box works inside either.
  const favoritesSwitch =
    !isError && programs.length > 0 && !favoritesFailed ? (
      <div className="flex gap-2" role="group" aria-label={t("Which programs to show")}>
        <Button
          size="sm"
          variant={favoritesOnly ? "outline" : "secondary"}
          aria-pressed={!favoritesOnly}
          onClick={() => setFavoritesOnly(false)}
          data-testid="button-programs-all"
        >
          {t("All")}
        </Button>
        <Button
          size="sm"
          variant={favoritesOnly ? "secondary" : "outline"}
          aria-pressed={favoritesOnly}
          onClick={() => setFavoritesOnly(true)}
          data-testid="button-programs-favorites"
        >
          <Heart className={cn("h-3.5 w-3.5", favoritesOnly && "fill-current")} />
          {t("Favorites ({count})", { count: favoriteCount })}
        </Button>
      </div>
    ) : null;

  const levelSwitch =
    !isError && someProgramHasALevel ? (
      <div className="flex flex-wrap gap-2" role="group" aria-label={t("Program level")}>
        {PICKER_LEVELS.map((l) => (
          <Button
            key={l.id}
            size="sm"
            variant={levelFilter === l.id ? "secondary" : "outline"}
            aria-pressed={levelFilter === l.id}
            onClick={() => setLevelFilter(levelFilter === l.id ? null : l.id)}
            data-testid={`button-programs-level-${l.id}`}
          >
            {t(l.label)}
          </Button>
        ))}
      </div>
    ) : null;

  return (
    <AppShell
      title={title}
      subheader={
        libraryTabs || searchBar ? (
          <div className="space-y-2">
            {libraryTabs}
            {searchBar}
            <div className="flex flex-wrap gap-2">
              {favoritesSwitch}
              {levelSwitch}
            </div>
          </div>
        ) : undefined
      }
      actions={
        <>
          {showAiAssist && (
            <Button size="sm" variant="outline" onClick={() => setAiDialogOpen(true)}>
              <Sparkles className="h-3.5 w-3.5" />
              {t("AI Assist")}
            </Button>
          )}
          {showAiAssist && (
            <Button size="sm" variant="outline" onClick={() => setPhotoImportOpen(true)}>
              <Camera className="h-3.5 w-3.5" />
              {t("Import Photo")}
            </Button>
          )}
          {showAiAssist && (
            <Button size="sm" variant="outline" onClick={() => setFileImportOpen(true)} data-testid="button-import-files">
              <FileUp className="h-3.5 w-3.5" />
              {t("Import Files")}
            </Button>
          )}
          {pickerHref && (
            <Button size="sm" variant="outline" onClick={() => navigate(pickerHref)} data-testid="open-workout-picker">
              <Shuffle className="h-3.5 w-3.5" />
              {t("Workout Picker")}
            </Button>
          )}
          <Button
            size="sm"
            onClick={() => setDialogOpen(true)}
          >
            <Plus className="h-3.5 w-3.5" />
            {t("New Program")}
          </Button>
        </>
      }
    >
      {/* The empty state doubles as "New Program", so a failed read invites a coach to
          rebuild a library they already have. */}
      {isError && (
        <Card>
          <CardContent className="py-16">
            <ReadFailed what={t("your programs")} onRetry={() => void refetch()} />
          </CardContent>
        </Card>
      )}

      {!isError && !isLoading && programs.length === 0 && (
        <Card>
          <CardContent className="flex flex-col items-center gap-3 py-16 text-center">
            <ListChecks className="h-10 w-10 text-muted-foreground" />
            <p className="text-muted-foreground">{emptyStateText}</p>
            <Button
              onClick={() => setDialogOpen(true)}
            >
              <Plus className="h-4 w-4" />
              {t("New Program")}
            </Button>
          </CardContent>
        </Card>
      )}

      {!isError && OWN_TRAINING_ROUTES[ownRole] && search.trim() === "" && !favoritesOnly && (
        <FinishedProgramCard programs={programs} onOpen={(id) => navigate(`${routeBase}/${id}`)} />
      )}

      {!isError && pickerHref && search.trim() === "" && !favoritesOnly && (
        <StartHereCard role={ownRole} programs={programs} onOpen={(id) => navigate(`${routeBase}/${id}`)} onPicker={(query) => navigate(query ? `${pickerHref}?${query}` : pickerHref)} />
      )}

      {!isError && programs.length > 0 && shown.length === 0 && (
        <p className="mb-4 text-sm text-muted-foreground" data-testid="text-no-program-match">
          {favoritesOnly && favoriteCount === 0
            ? t("No favorites yet. Tap the heart on a program to keep it here.")
            : favoritesOnly
              ? t("None of your favorites match \"{search}\".", { search })
              : search.trim() === ""
                ? t("No programs at this level in your list.")
                : t("No programs match \"{search}\".", { search })}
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
                        data-testid={`button-favorite-program-${p.id}`}
                        onClick={(e) => {
                          // The header around this opens the program; the heart must not.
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
                      title={t("Duplicate as a new editable program")}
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
                {canPost && p.editable !== false && typeof p.isPublished === "boolean" && (
                  <div className="flex items-center justify-between gap-2 rounded-md border border-border px-3 py-2">
                    <span className="text-xs text-muted-foreground" data-testid={`program-posted-state-${p.id}`}>
                      {p.isPublished ? t("Posted: everyone can see it") : t("Not posted: only you can see it")}
                    </span>
                    <Button
                      size="sm"
                      variant={p.isPublished ? "outline" : "default"}
                      disabled={publishMutation.isPending}
                      onClick={() => publishMutation.mutate({ id: p.id, published: !p.isPublished })}
                    >
                      {p.isPublished ? t("Unpost") : t("Post")}
                    </Button>
                  </div>
                )}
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
                    onClick={() => setSelfAssignProgramId(p.id)}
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

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("New Program")}</DialogTitle>
          </DialogHeader>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              createMutation.mutate(undefined);
            }}
            className="space-y-4"
          >
            <div className="space-y-1.5">
              <Label htmlFor="prog-name">{t("Program name")}</Label>
              <Input
                id="prog-name"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={t("e.g. Off-Season Strength Block")}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="prog-desc">{t("Description (optional)")}</Label>
              <Textarea
                id="prog-desc"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder={t("What is this program for?")}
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
        <AssignProgramDialog
          open={assignProgramId !== null}
          onOpenChange={(open) => !open && setAssignProgramId(null)}
          roster={roster}
          programs={programs}
          programId={assignProgramId ?? undefined}
        />
      )}

      {showSelfAssign && (
        <SelfSeasonAssignDialog
          programId={selfAssignProgramId}
          programIds={programs.map((p) => p.id)}
          onClose={() => setSelfAssignProgramId(null)}
          apiBase={apiBase}
        />
      )}

      {showAiAssist && (
        <Dialog open={aiDialogOpen} onOpenChange={setAiDialogOpen}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <Sparkles className="h-5 w-5 text-primary" />
                {t("AI Program Draft")}
              </DialogTitle>
            </DialogHeader>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!aiPrompt.trim() || aiDraftMutation.isPending) return;
                aiDraftMutation.mutate();
              }}
              className="space-y-4"
            >
              <div className="space-y-1.5">
                <Label htmlFor="ai-prompt">{t("Describe the program you want")}</Label>
                <Textarea
                  id="ai-prompt"
                  required
                  value={aiPrompt}
                  onChange={(e) => setAiPrompt(e.target.value)}
                  placeholder={t("e.g. 4-week off-season strength block for a high school basketball team, 4 days a week, minimal equipment")}
                  rows={3}
                  maxLength={500}
                />
                <p className="text-xs text-muted-foreground">
                  {t("This only creates a draft using exercises already in your bank, you'll land in the full builder to review and change anything before assigning it to anyone.")}
                </p>
              </div>
              {showAssign && (
                <div className="space-y-1.5">
                  <Label htmlFor="ai-athlete">{t("Building for (optional)")}</Label>
                  <Select
                    value={aiAthleteId != null ? String(aiAthleteId) : "none"}
                    onValueChange={(v) => setAiAthleteId(v === "none" ? null : Number(v))}
                  >
                    <SelectTrigger id="ai-athlete">
                      <SelectValue placeholder={t("No specific athlete")} />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">{t("No specific athlete")}</SelectItem>
                      {/* A failed roster read leaves only "No specific athlete", and the
                          copy below promises the AI reads a real profile. Silently
                          building a generic program under that promise is the failure
                          worth naming. */}
                      {rosterFailed && (
                        <SelectItem value="none" disabled>
                          {t("Couldn't load your roster")}
                        </SelectItem>
                      )}
                      {roster.map((a) => (
                        <SelectItem key={a.id} value={String(a.id)}>
                          {a.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <p className="text-xs text-muted-foreground">
                    {t("Pick one roster athlete and the AI reads their real profile (sport, position, age, season) instead of guessing. Leave blank for a reusable program you'll assign to multiple athletes later.")}
                  </p>
                </div>
              )}
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setAiDialogOpen(false)}>
                  {t("Cancel")}
                </Button>
                <Button type="submit" disabled={aiDraftMutation.isPending || !aiPrompt.trim()}>
                  {aiDraftMutation.isPending ? t("Generating…") : t("Generate Draft")}
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      )}

      {showAiAssist && (
        <ProgramPhotoImportDialog
          open={photoImportOpen}
          onOpenChange={setPhotoImportOpen}
          apiBase={apiBase}
          routeBase={routeBase}
        />
      )}

      {showAiAssist && (
        <ProgramImportDialog
          open={fileImportOpen}
          onOpenChange={setFileImportOpen}
          apiBase={apiBase}
          mode="programs"
          onApply={saveImportedProgram}
        />
      )}

      <ConfirmDialog
        open={deleteTarget !== null}
        onOpenChange={(o) => !o && setDeleteTarget(null)}
        title={t("Delete program?")}
        description={deleteTarget ? t("Delete \"{name}\"? This cannot be undone.", { name: deleteTarget.name }) : ""}
        confirmLabel={t("Delete")}
        isPending={deleteMutation.isPending}
        onConfirm={() => deleteTarget && deleteMutation.mutate(deleteTarget.id)}
      />
    </AppShell>
  );
}
