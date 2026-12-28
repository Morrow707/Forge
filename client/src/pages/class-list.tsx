import { useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocation } from "wouter";
import { AppShell } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { EnrollInClassDialog } from "@/components/enroll-in-class-dialog";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { ExerciseOwnershipBadge } from "@/components/exercise-ownership-badge";
import { PhotoUploadField } from "@/components/photo-upload-field";
import type { CapturedPhoto } from "@/lib/photo-capture";
import { apiRequest, ApiError } from "@/lib/queryClient";
import { toast } from "sonner";
import {
  Plus,
  GraduationCap,
  Trash2,
  Users,
  ListOrdered,
  UserPlus,
  Search,
  Eye,
  EyeOff,
  Unlock,
  Sparkles,
} from "lucide-react";
import { cn } from "@/lib/utils";
import type { ClassAiDraft } from "@shared/schema";
import { CLASS_READING_LEVELS, CLASS_READING_LEVEL_LABELS, type ClassReadingLevel } from "@shared/class-reading-level";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ReadFailed } from "@/components/read-failed";
import { useLibraryFavorites, FavoriteHeart, FavoritesSwitch } from "@/hooks/use-library-favorites";
import { msg, useT } from "@/i18n";

type ClassSummary = {
  id: number;
  name: string;
  description: string | null;
  category?: string | null;
  lessonCount: number;
  enrolledAthleteCount: number;
  isForgeOfficial?: boolean;
  ownerLabel?: string;
  editable?: boolean;
  isDraft?: boolean;
  // True when every lesson in the class is free -- nothing inside will ever
  // prompt an athlete to pay. See storage.getVisibleClassesForCoach.
  unlocked?: boolean;
};

type ClassSort = "unlocked" | "name" | "newest";
const CLASS_SORT_OPTIONS: { value: ClassSort; label: string }[] = [
  { value: "unlocked", label: "Unlocked first" },
  { value: "name", label: "Name" },
  { value: "newest", label: "Newest" },
];

type RosterEntry = { id: number; name: string; email: string };

/** Classes list -- coach ("your Classes + Forge Classes to enroll your
 * roster into") and admin ("your Forge Classes only") share this, same as
 * every other Library list page. Per-lesson unlock rules stay hand-authored
 * either way. Both get the AI draft (since 2026-10-04 the coach too, from
 * their own notes): a full draft (lessons, reading pages, quiz) from pasted
 * text or photos of pages, at a chosen reading level, reviewed in the normal
 * builder before it is ever published -- see showAiDraft below. */
export function ClassListPage({
  apiBase,
  routeBase,
  title,
  emptyStateText,
  showEnroll = true,
  showAiDraft = false,
  libraryTabs,
}: {
  apiBase: string;
  routeBase: string;
  title: string;
  emptyStateText: string;
  /** Hidden for admin -- a Forge Class isn't enrolled straight from here,
   * a coach enrolls their own roster into it from their own Classes list. */
  showEnroll?: boolean;
  /** Draft a class with AI from pasted notes or photos. Admin on the Forge classes, and the
   * coach on their own (2026-10-04): the coach route reads nothing but what is pasted. */
  showAiDraft?: boolean;
  libraryTabs?: ReactNode;
}) {
  const t = useT();
  const qc = useQueryClient();
  const [, navigate] = useLocation();
  const { data: classes = [], isLoading, isError, refetch } = useQuery<ClassSummary[]>({
    queryKey: [`${apiBase}/classes`],
  });
  const { data: roster = [] } = useQuery<RosterEntry[]>({
    queryKey: ["/api/coach/roster"],
    enabled: showEnroll,
  });

  const [dialogOpen, setDialogOpen] = useState(false);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [aiDialogOpen, setAiDialogOpen] = useState(false);
  const [aiText, setAiText] = useState("");
  const [aiImages, setAiImages] = useState<CapturedPhoto[]>([]);
  const [aiReadingLevel, setAiReadingLevel] = useState<ClassReadingLevel>("high_school");
  const [enrollClassId, setEnrollClassId] = useState<number | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ClassSummary | null>(null);
  const [search, setSearch] = useState("");
  const [activeCategory, setActiveCategory] = useState<string | null>(null);
  const [sort, setSort] = useState<ClassSort>("unlocked");
  const favorites = useLibraryFavorites("class");
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const favoriteCount = classes.filter((c) => favorites.favoriteIds.has(c.id)).length;

  // Chips are derived from whatever categories actually exist rather than a
  // hardcoded list -- see classes.category in shared/schema.ts.
  const categories = Array.from(
    new Set(classes.map((c) => c.category?.trim()).filter((c): c is string => !!c)),
  ).sort();
  const filteredClasses = classes
    .filter((c) => {
      if (favoritesOnly && !favorites.favoriteIds.has(c.id)) return false;
      if (activeCategory && c.category !== activeCategory) return false;
      if (!search.trim()) return true;
      const q = search.trim().toLowerCase();
      return c.name.toLowerCase().includes(q) || (c.description ?? "").toLowerCase().includes(q);
    })
    .sort((a, b) => {
      // Favorites first, whatever the sort (2026-12-28).
      const af = favorites.orderBy.has(a.id);
      if (af !== favorites.orderBy.has(b.id)) return af ? -1 : 1;
      if (sort === "unlocked") {
        // Unlocked classes first; within each group, newest first -- id is
        // a reliable stand-in for createdAt ordering (serial PK).
        if (!!a.unlocked !== !!b.unlocked) return a.unlocked ? -1 : 1;
        return b.id - a.id;
      }
      if (sort === "newest") return b.id - a.id;
      return a.name.localeCompare(b.name);
    });

  const createMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", `${apiBase}/classes`, {
        name,
        description,
        lessons: [],
      });
      return res.json();
    },
    onSuccess: (cls) => {
      qc.invalidateQueries({ queryKey: [`${apiBase}/classes`] });
      toast.success(t("Class created — start adding lessons"));
      setDialogOpen(false);
      setName("");
      setDescription("");
      navigate(`${routeBase}/${cls.id}`);
    },
    onError: (err: ApiError) => toast.error(err.message ? t(err.message) : t("Could not create class")),
  });

  // Two real requests in one mutation on purpose -- generate, then
  // immediately create the class from the result. Nothing about that is
  // risky to do unprompted: createClassWithStructure always forces
  // isDraft true regardless of what's sent, so the class is invisible to
  // everyone but this admin until they explicitly publish it, same as any
  // other newly created class. The normal builder IS the review step.
  const generateDraftMutation = useMutation({
    mutationFn: async () => {
      const draftRes = await apiRequest("POST", `${apiBase}/classes/ai-draft`, {
        documentText: aiText.trim() || undefined,
        images: aiImages.length > 0 ? aiImages : undefined,
        readingLevel: aiReadingLevel,
      });
      const draft = (await draftRes.json()) as ClassAiDraft;
      const payload = {
        name: draft.name,
        description: draft.description ?? null,
        category: draft.category ?? null,
        readingLevel: aiReadingLevel,
        lessons: draft.lessons.map((l, i) => ({
          lessonNumber: i + 1,
          title: l.title,
          description: l.description ?? null,
          unlockRule: "immediate",
          content: l.content,
          quizQuestions: l.quizQuestions.map((q, qi) => ({
            orderIndex: qi,
            questionText: q.questionText,
            answers: q.answers.map((a, ai) => ({
              orderIndex: ai,
              answerText: a.answerText,
              isCorrect: a.isCorrect,
              explanation: a.explanation,
            })),
          })),
        })),
      };
      const classRes = await apiRequest("POST", `${apiBase}/classes`, payload);
      return { cls: await classRes.json(), lessonCount: draft.lessons.length };
    },
    onSuccess: ({ cls, lessonCount }) => {
      qc.invalidateQueries({ queryKey: [`${apiBase}/classes`] });
      toast.success(
        t.plural(lessonCount, "Generated {count} lesson — review before publishing", "Generated {count} lessons — review before publishing"),
      );
      setAiDialogOpen(false);
      setAiText("");
      setAiImages([]);
      navigate(`${routeBase}/${cls.id}`);
    },
    onError: (err: ApiError) => toast.error(err.message ? t(err.message) : t("Could not generate a class from that material")),
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: number) => {
      await apiRequest("DELETE", `${apiBase}/classes/${id}`);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: [`${apiBase}/classes`] });
      toast.success(t("Class deleted"));
      setDeleteTarget(null);
    },
    onError: (err: ApiError) => toast.error(err.message ? t(err.message) : t("Could not delete class")),
  });

  const publishMutation = useMutation({
    mutationFn: async ({ id, isDraft }: { id: number; isDraft: boolean }) => {
      const res = await apiRequest("PATCH", `${apiBase}/classes/${id}/publish`, { isDraft });
      return res.json();
    },
    onSuccess: (_data, { isDraft }) => {
      qc.invalidateQueries({ queryKey: [`${apiBase}/classes`] });
      toast.success(isDraft ? t("Unpublished, hidden from browse and enrollment") : t("Published"));
    },
    onError: (err: ApiError) => toast.error(err.message ? t(err.message) : t("Could not update publish state")),
  });

  return (
    <AppShell
      title={title}
      subheader={libraryTabs}
      actions={
        <div className="flex items-center gap-2">
          {showAiDraft && (
            <Button variant="outline" onClick={() => setAiDialogOpen(true)}>
              <Sparkles className="h-4 w-4" />
              {t("Generate with AI")}
            </Button>
          )}
          <Button onClick={() => setDialogOpen(true)}>
            <Plus className="h-4 w-4" />
            {t("New Class")}
          </Button>
        </div>
      }
    >
      {isError && (
        <Card>
          <CardContent className="py-16">
            <ReadFailed what={t("your classes")} onRetry={() => void refetch()} />
          </CardContent>
        </Card>
      )}

      {!isError && !isLoading && classes.length === 0 && (
        <Card>
          <CardContent className="flex flex-col items-center gap-3 py-16 text-center">
            <GraduationCap className="h-10 w-10 text-muted-foreground" />
            <p className="text-muted-foreground">{emptyStateText}</p>
            <div className="flex items-center gap-2">
              {showAiDraft && (
                <Button variant="outline" onClick={() => setAiDialogOpen(true)}>
                  <Sparkles className="h-4 w-4" />
                  {t("Generate with AI")}
                </Button>
              )}
              <Button onClick={() => setDialogOpen(true)}>
                <Plus className="h-4 w-4" />
                {t("New Class")}
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {classes.length > 0 && (
        <div className="mb-4 space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative max-w-sm flex-1">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={t("Search classes…")}
                className="pl-8"
              />
            </div>
            <div className="flex items-center gap-1 rounded-md bg-secondary p-1">
              {CLASS_SORT_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setSort(opt.value)}
                  className={cn(
                    "rounded px-2.5 py-1 text-xs font-semibold transition-colors",
                    sort === opt.value
                      ? "bg-primary text-primary-foreground"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {t(opt.label)}
                </button>
              ))}
            </div>
          </div>
          {!favorites.failed && (
            <FavoritesSwitch
              favoritesOnly={favoritesOnly}
              onChange={setFavoritesOnly}
              count={favoriteCount}
              label={t("Which classes to show")}
              testIdPrefix="button-classes"
            />
          )}
          {categories.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => setActiveCategory(null)}
                className={cn(
                  "rounded-full border px-3 py-1 text-xs font-semibold transition-colors",
                  activeCategory === null
                    ? "border-primary bg-primary/10 text-primary"
                    : "border-border text-muted-foreground hover:bg-surface-elevated",
                )}
              >
                {t("All")}
              </button>
              {categories.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setActiveCategory((prev) => (prev === cat ? null : cat))}
                  className={cn(
                    "rounded-full border px-3 py-1 text-xs font-semibold transition-colors",
                    activeCategory === cat
                      ? "border-primary bg-primary/10 text-primary"
                      : "border-border text-muted-foreground hover:bg-surface-elevated",
                  )}
                >
                  {cat}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {classes.length > 0 && filteredClasses.length === 0 && (
        <p className="py-8 text-center text-sm text-muted-foreground" data-testid="text-no-class-match">
          {favoritesOnly && favoriteCount === 0
            ? t("No favorites yet. Tap the heart on a class to keep it here.")
            : t("No classes match your search.")}
        </p>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {filteredClasses.map((c) => (
          <Card key={c.id} className="flex flex-col">
            <CardContent className="flex flex-1 flex-col gap-3 p-5">
              <div className="cursor-pointer" onClick={() => navigate(`${routeBase}/${c.id}`)}>
                <div className="flex items-start justify-between gap-2">
                  <p className="font-display text-xl font-bold uppercase tracking-wide">{c.name}</p>
                  <div className="flex shrink-0 items-center gap-1.5">
                    {!favorites.failed && (
                      <FavoriteHeart
                        name={c.name}
                        on={favorites.favoriteIds.has(c.id)}
                        onToggle={() => favorites.toggle(c.id)}
                        testId={`button-favorite-class-${c.id}`}
                      />
                    )}
                    {c.isDraft && (
                      <Badge variant="secondary" className="text-[10px]">
                        {t("DRAFT")}
                      </Badge>
                    )}
                    {c.unlocked && (
                      <Badge variant="success" className="gap-1 text-[10px]">
                        <Unlock className="h-2.5 w-2.5" />
                        {t("UNLOCKED")}
                      </Badge>
                    )}
                    {c.ownerLabel && (
                      <ExerciseOwnershipBadge isForgeOfficial={!!c.isForgeOfficial} ownerLabel={c.ownerLabel} />
                    )}
                  </div>
                </div>
                {c.category && (
                  <p className="label-xs mt-0.5 text-primary">
                    {t.term("class category", c.category)}
                  </p>
                )}
                {c.description && (
                  <p className="mt-1 line-clamp-2 text-sm text-muted-foreground">{c.description}</p>
                )}
              </div>
              <div className="mt-auto space-y-2">
                <div className="flex items-center justify-between border-t border-border pt-3 text-xs text-muted-foreground">
                  <span className="flex items-center gap-1">
                    <ListOrdered className="h-3.5 w-3.5" />
                    {t.plural(c.lessonCount, "{count} lesson", "{count} lessons")}
                  </span>
                  <span className="flex items-center gap-1">
                    <Users className="h-3.5 w-3.5" />
                    {c.enrolledAthleteCount}
                  </span>
                  {c.editable !== false && (
                    <div className="flex items-center">
                      <Button
                        size="icon"
                        variant="ghost"
                        aria-label={c.isDraft ? t("Publish {name}", { name: c.name }) : t("Unpublish {name}", { name: c.name })}
                        title={c.isDraft ? t("Publish, make visible for browse/enroll") : t("Unpublish, hide from new browse/enroll")}
                        disabled={publishMutation.isPending}
                        onClick={() => publishMutation.mutate({ id: c.id, isDraft: !c.isDraft })}
                      >
                        {c.isDraft ? (
                          <Eye className="h-4 w-4 text-primary" />
                        ) : (
                          <EyeOff className="h-4 w-4 text-muted-foreground" />
                        )}
                      </Button>
                      <Button
                        size="icon"
                        variant="ghost"
                        aria-label={t("Delete {name}", { name: c.name })}
                        onClick={() => setDeleteTarget(c)}
                      >
                        <Trash2 className="h-4 w-4 text-destructive" />
                      </Button>
                    </div>
                  )}
                </div>
                {showEnroll && (
                  <Button
                    size="sm"
                    variant="secondary"
                    className="w-full"
                    onClick={() => setEnrollClassId(c.id)}
                  >
                    <UserPlus className="h-3.5 w-3.5" />
                    {t("Enroll Athletes")}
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
            <DialogTitle>{t("New Class")}</DialogTitle>
          </DialogHeader>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              createMutation.mutate();
            }}
            className="space-y-4"
          >
            <div className="space-y-1.5">
              <Label htmlFor="class-name">{t("Class name")}</Label>
              <Input
                id="class-name"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={t("e.g. Hitting Fundamentals")}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="class-desc">{t("Description (optional)")}</Label>
              <Textarea
                id="class-desc"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder={t("What will athletes work through in this Class?")}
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

      {showAiDraft && (
        <Dialog open={aiDialogOpen} onOpenChange={(open) => !generateDraftMutation.isPending && setAiDialogOpen(open)}>
          <DialogContent className="max-w-lg">
            <DialogHeader>
              <DialogTitle>{t("Generate a Class with AI")}</DialogTitle>
            </DialogHeader>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                generateDraftMutation.mutate();
              }}
              className="space-y-4"
            >
              <div className="space-y-1.5">
                <Label htmlFor="ai-doc-text">{t("Paste the source material")}</Label>
                <Textarea
                  id="ai-doc-text"
                  value={aiText}
                  onChange={(e) => setAiText(e.target.value)}
                  rows={8}
                  placeholder={t("Paste an article, your notes, or a full document, an existing chapter structure carries straight through into lessons.")}
                />
              </div>
              <div className="space-y-1.5">
                <Label>{t("Or attach photos of pages")}</Label>
                <PhotoUploadField images={aiImages} onChange={setAiImages} maxImages={6} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="ai-reading-level">{t("Written for")}</Label>
                <Select value={aiReadingLevel} onValueChange={(v) => setAiReadingLevel(v as ClassReadingLevel)}>
                  <SelectTrigger id="ai-reading-level" className="w-56">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {CLASS_READING_LEVELS.map((level) => (
                      <SelectItem key={level} value={level}>
                        {t(CLASS_READING_LEVEL_LABELS[level])}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <p className="text-xs text-muted-foreground">
                {t("Forge organizes this into lessons, reading pages, and a quiz per lesson, at that reading level. Every fact and every quiz answer comes only from what's provided here, nothing invented and nothing from anywhere else. Created as a draft, invisible to everyone else, so you can review and edit everything before publishing.")}
              </p>
              <DialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setAiDialogOpen(false)}
                  disabled={generateDraftMutation.isPending}
                >
                  {t("Cancel")}
                </Button>
                <Button
                  type="submit"
                  disabled={
                    generateDraftMutation.isPending || (!aiText.trim() && aiImages.length === 0)
                  }
                >
                  <Sparkles className="h-4 w-4" />
                  {generateDraftMutation.isPending ? t("Generating…") : t("Generate")}
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      )}

      {showEnroll && (
        <EnrollInClassDialog
          open={enrollClassId !== null}
          onOpenChange={(open) => !open && setEnrollClassId(null)}
          roster={roster}
          classId={enrollClassId ?? undefined}
          apiBase={apiBase}
        />
      )}

      <ConfirmDialog
        open={deleteTarget !== null}
        onOpenChange={(o) => !o && setDeleteTarget(null)}
        title={deleteTarget && deleteTarget.enrolledAthleteCount > 0 ? t("Try deleting anyway?") : t("Delete class?")}
        description={
          deleteTarget
            ? deleteTarget.enrolledAthleteCount > 0
              ? t.plural(
                  deleteTarget.enrolledAthleteCount,
                  "\"{name}\" has {count} enrolled athlete, the server will refuse this delete to protect their progress. Unpublish it instead if you don't want new signups. Try anyway?",
                  "\"{name}\" has {count} enrolled athletes, the server will refuse this delete to protect their progress. Unpublish it instead if you don't want new signups. Try anyway?",
                  { name: deleteTarget.name },
                )
              : t("Delete \"{name}\"? This cannot be undone.", { name: deleteTarget.name })
            : ""
        }
        confirmLabel={t("Delete")}
        isPending={deleteMutation.isPending}
        onConfirm={() => deleteTarget && deleteMutation.mutate(deleteTarget.id)}
      />
    </AppShell>
  );
}
