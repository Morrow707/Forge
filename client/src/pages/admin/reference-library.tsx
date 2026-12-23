import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Library, Pencil, Trash2, Upload } from "lucide-react";
import { toast } from "sonner";
import { AppShell } from "@/components/app-shell";
import { ReadFailed } from "@/components/read-failed";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { apiRequest, getJson, resolveApiUrl } from "@/lib/queryClient";
import { useT } from "@/i18n";

type LibraryClip = {
  id: number;
  title: string;
  movement: string | null;
  notes: string | null;
  videoUrl: string;
  createdAt: string;
};

const LIBRARY_ROUTE = "/api/admin/reference-library";
const MAX_TITLE_LENGTH = 200;
const MAX_MOVEMENT_LENGTH = 120;
const MAX_NOTES_LENGTH = 2000;

type Draft = { title: string; movement: string; notes: string };
const EMPTY_DRAFT: Draft = { title: "", movement: "", notes: "" };

/** The three text boxes a clip carries, shared by the upload form and the edit form. */
function ClipFields({ idPrefix, draft, onChange }: { idPrefix: string; draft: Draft; onChange: (next: Draft) => void }) {
  const t = useT();
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <div className="space-y-1">
        <Label htmlFor={`${idPrefix}-title`}>{t("Title")}</Label>
        <Input
          id={`${idPrefix}-title`}
          value={draft.title}
          maxLength={MAX_TITLE_LENGTH}
          onChange={(e) => onChange({ ...draft, title: e.target.value })}
          placeholder={t("e.g. Model back squat, side view")}
        />
      </div>
      <div className="space-y-1">
        <Label htmlFor={`${idPrefix}-movement`}>{t("Movement (optional)")}</Label>
        <Input
          id={`${idPrefix}-movement`}
          value={draft.movement}
          maxLength={MAX_MOVEMENT_LENGTH}
          onChange={(e) => onChange({ ...draft, movement: e.target.value })}
          placeholder={t("e.g. Back Squat")}
        />
      </div>
      <div className="space-y-1 sm:col-span-2">
        <Label htmlFor={`${idPrefix}-notes`}>{t("Notes (optional)")}</Label>
        <Textarea
          id={`${idPrefix}-notes`}
          value={draft.notes}
          maxLength={MAX_NOTES_LENGTH}
          rows={2}
          onChange={(e) => onChange({ ...draft, notes: e.target.value })}
          placeholder={t("What to look for in this clip")}
        />
      </div>
    </div>
  );
}

/**
 * THE FORGE REFERENCE LIBRARY, MANAGED (2026-12-23). Model clips an admin uploads once: every
 * coach sees them in the Reference tab of the clip picker, and anybody comparing their own lift
 * can put one on the second side. Only this screen adds, edits or removes one.
 */
export default function AdminReferenceLibraryPage() {
  const t = useT();
  const queryClient = useQueryClient();
  const library = useQuery<LibraryClip[]>({ queryKey: [LIBRARY_ROUTE], queryFn: () => getJson(LIBRARY_ROUTE) });

  const [draft, setDraft] = useState<Draft>(EMPTY_DRAFT);
  const [file, setFile] = useState<File | null>(null);
  // Bumped after an upload so the file box is drawn fresh and empty.
  const [fileBoxKey, setFileBoxKey] = useState(0);
  const [busy, setBusy] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editDraft, setEditDraft] = useState<Draft>(EMPTY_DRAFT);
  const [confirmingDeleteId, setConfirmingDeleteId] = useState<number | null>(null);
  const [playingId, setPlayingId] = useState<number | null>(null);

  const refresh = () => queryClient.invalidateQueries({ queryKey: [LIBRARY_ROUTE] });
  const failed = (err: unknown, fallback: string) => toast.error(err instanceof Error ? err.message : fallback);

  async function upload() {
    if (!file || !draft.title.trim()) return;
    setBusy(true);
    try {
      const form = new FormData();
      form.append("video", file);
      form.append("title", draft.title.trim());
      if (draft.movement.trim()) form.append("movement", draft.movement.trim());
      if (draft.notes.trim()) form.append("notes", draft.notes.trim());
      await apiRequest("POST", LIBRARY_ROUTE, form);
      setDraft(EMPTY_DRAFT);
      setFile(null);
      setFileBoxKey((k) => k + 1);
      toast.success(t("Added to the Forge library."));
      await refresh();
    } catch (err) {
      failed(err, t("Couldn't add that clip."));
    } finally {
      setBusy(false);
    }
  }

  async function saveEdit(id: number) {
    if (!editDraft.title.trim()) return;
    setBusy(true);
    try {
      await apiRequest("PATCH", `${LIBRARY_ROUTE}/${id}`, {
        title: editDraft.title.trim(),
        movement: editDraft.movement.trim() || null,
        notes: editDraft.notes.trim() || null,
      });
      setEditingId(null);
      toast.success(t("Saved."));
      await refresh();
    } catch (err) {
      failed(err, t("Couldn't save that clip."));
    } finally {
      setBusy(false);
    }
  }

  async function remove(id: number) {
    setBusy(true);
    try {
      await apiRequest("DELETE", `${LIBRARY_ROUTE}/${id}`);
      setConfirmingDeleteId(null);
      toast.success(t("Removed from the Forge library."));
      await refresh();
    } catch (err) {
      failed(err, t("Couldn't remove that clip."));
    } finally {
      setBusy(false);
    }
  }

  const clips = library.data ?? [];
  // The list (or its empty state) is drawn only from a read that landed, never from a failed one.
  const loaded = !library.isLoading && !library.isError;

  return (
    <AppShell title={t("Reference Library")}>
      <div className="mx-auto max-w-3xl space-y-6 p-4 md:p-8">
        <div className="space-y-1">
          <h1 className="font-display text-2xl font-extrabold uppercase tracking-wide">{t("Forge reference library")}</h1>
          <p className="text-sm text-muted-foreground">
            {t(
              "Model clips for instruction. Every coach sees these in the Reference tab when choosing a clip to compare, and anyone comparing their own lift can pick one. Only admins can add, edit or remove them.",
            )}
          </p>
        </div>

        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-base">
              <Upload className="h-4 w-4" />
              {t("Add a model clip")}
            </CardTitle>
            <CardDescription>{t("Choose a video file and give it a title. Movement and notes are optional.")}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="space-y-1">
              <Label htmlFor="new-clip-file">{t("Video file")}</Label>
              <Input
                key={fileBoxKey}
                id="new-clip-file"
                type="file"
                accept="video/*"
                onChange={(e) => setFile(e.target.files?.[0] ?? null)}
              />
            </div>
            <ClipFields idPrefix="new-clip" draft={draft} onChange={setDraft} />
            <Button type="button" onClick={() => void upload()} disabled={busy || !file || !draft.title.trim()}>
              {busy && file ? t("Uploading…") : t("Add to library")}
            </Button>
          </CardContent>
        </Card>

        {library.isLoading && <p className="text-sm text-muted-foreground">{t("Loading…")}</p>}
        {library.isError && (
          <Card>
            <CardContent className="py-8">
              <ReadFailed
                what={t("the Forge reference library")}
                onRetry={() => void library.refetch()}
                error={library.error}
                className="flex flex-col items-start gap-2 text-left"
              />
            </CardContent>
          </Card>
        )}
        {loaded && clips.length === 0 && (
          <Card>
            <CardContent className="flex items-center gap-3 py-8 text-sm text-muted-foreground">
              <Library className="h-5 w-5 shrink-0" />
              {t("No clips in the Forge library yet. Add the first one above.")}
            </CardContent>
          </Card>
        )}
        {loaded && clips.length > 0 && (
          <div className="space-y-3">
            <p className="text-xs text-muted-foreground">
              {t.plural(clips.length, "{count} clip in the library", "{count} clips in the library")}
            </p>
            {clips.map((clip) => (
              <Card key={clip.id} data-testid={`library-clip-${clip.id}`}>
                <CardContent className="space-y-3 py-4">
                  {editingId === clip.id ? (
                    <>
                      <ClipFields idPrefix={`edit-${clip.id}`} draft={editDraft} onChange={setEditDraft} />
                      <div className="flex flex-wrap gap-2">
                        <Button type="button" size="sm" onClick={() => void saveEdit(clip.id)} disabled={busy || !editDraft.title.trim()}>
                          {t("Save")}
                        </Button>
                        <Button type="button" size="sm" variant="outline" onClick={() => setEditingId(null)} disabled={busy}>
                          {t("Cancel")}
                        </Button>
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="break-words text-base font-semibold">{clip.title}</p>
                          <p className="text-sm text-muted-foreground">{clip.movement ?? t("No movement set")}</p>
                          {clip.notes && <p className="mt-1 whitespace-pre-wrap break-words text-sm">{clip.notes}</p>}
                          <p className="mt-1 text-xs text-muted-foreground">
                            {t("Added {when}", { when: t.relative(new Date(clip.createdAt)) })}
                          </p>
                        </div>
                        <div className="flex shrink-0 flex-wrap gap-2">
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => setPlayingId(playingId === clip.id ? null : clip.id)}
                          >
                            {playingId === clip.id ? t("Hide video") : t("Play")}
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              setEditingId(clip.id);
                              setConfirmingDeleteId(null);
                              setEditDraft({ title: clip.title, movement: clip.movement ?? "", notes: clip.notes ?? "" });
                            }}
                          >
                            <Pencil className="mr-1 h-3.5 w-3.5" />
                            {t("Edit")}
                          </Button>
                          {confirmingDeleteId === clip.id ? (
                            <>
                              <Button type="button" size="sm" variant="destructive" onClick={() => void remove(clip.id)} disabled={busy}>
                                {t("Delete for everyone")}
                              </Button>
                              <Button type="button" size="sm" variant="outline" onClick={() => setConfirmingDeleteId(null)} disabled={busy}>
                                {t("Keep")}
                              </Button>
                            </>
                          ) : (
                            <Button type="button" size="sm" variant="outline" onClick={() => setConfirmingDeleteId(clip.id)}>
                              <Trash2 className="mr-1 h-3.5 w-3.5" />
                              {t("Delete")}
                            </Button>
                          )}
                        </div>
                      </div>
                      {confirmingDeleteId === clip.id && (
                        <p className="text-sm text-destructive">
                          {t(
                            "This removes the clip for every coach and athlete. Saved reviews that used it keep their notes and show the clip as gone.",
                          )}
                        </p>
                      )}
                      {playingId === clip.id && (
                        <video
                          src={resolveApiUrl(clip.videoUrl)}
                          controls
                          playsInline
                          className="max-h-[60vh] w-full rounded-md bg-black"
                        />
                      )}
                    </>
                  )}
                </CardContent>
              </Card>
            ))}
          </div>
        )}
      </div>
    </AppShell>
  );
}
