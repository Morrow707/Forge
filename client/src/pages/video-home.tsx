import { useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Film, FolderOpen, Trash2, Users, Video } from "lucide-react";
import { toast } from "sonner";
import { AppShell } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { ReadFailed } from "@/components/read-failed";
import { VideoReviewList } from "@/components/video-review-list";
import { lazyDialog } from "@/components/lazy-dialog";
import { useAuth } from "@/hooks/use-auth";
import { apiRequest, getJson, uploadWithProgress } from "@/lib/queryClient";
import { clipPath, reviewRequestFor, type HomeClip, type ReviewClipSource } from "@/lib/video-home";
import type { CompareClip, CompareSubject } from "@/components/clip-picker";
import { useT } from "@/i18n";

// Each of these pulls in a camera or a canvas; most visits open one of them at most.
const FormVideoRecorderDialog = lazyDialog(async () => {
  const m = await import("@/components/form-video-recorder-dialog");
  return { default: m.FormVideoRecorderDialog };
});
const ClipPickerDialog = lazyDialog(async () => {
  const m = await import("@/components/clip-picker");
  return { default: m.ClipPickerDialog };
});
const VideoReviewEditorDialog = lazyDialog(async () => {
  const m = await import("@/components/video-review-editor");
  return { default: m.VideoReviewEditorDialog };
});

type Access = {
  page: boolean;
  canAdd: boolean;
  namesAthlete: boolean;
  reason: "ok" | "coached_athlete" | "no_camera" | "athletic_trainer" | "not_for_this_role";
};
type RosterAthlete = { id: number; name: string };
type SavedReview = { id: number; title: string; leftClip?: { videoUrl?: string } | null; rightClip?: unknown };
type Editing = { id: number; title: string; clipUrl: string; clipLabel: string; variant: "coach" | "self" };
/** A clip waiting for its name (and, for a coach, who it shows) before it is kept. */
type Naming = { file: File | null; videoUrl: string | null };
type OpenRequest = {
  key: string;
  videoUrl: string;
  label: string;
  source: ReviewClipSource;
  athleteId: number | null;
  repBreakdown?: CompareClip["repBreakdown"];
};

const ROUTE = "/api/video-home";
const NOBODY = "none";
const PERCENT = 100;

/** Film or import. Drawn only for somebody who may add; otherwise the sentence saying why not. */
function AddVideoCard({
  access,
  onFilm,
  onFile,
}: {
  access: Access;
  onFilm: () => void;
  onFile: (file: File) => void;
}) {
  const t = useT();
  const fileInput = useRef<HTMLInputElement>(null);
  const whyNot: Partial<Record<Access["reason"], string>> = {
    no_camera: t("Filming and importing video is not part of this account's plan. Saved reviews still open below."),
    athletic_trainer: t("An athletic trainer can watch reviews here and does not add videos."),
  };
  return (
    <Card>
      <CardContent className="space-y-3 p-5">
        <p className="font-semibold">{t("Add a video")}</p>
        {access.canAdd ? (
          <div className="flex flex-wrap gap-2">
            <Button type="button" onClick={onFilm} data-testid="video-home-film">
              <Video className="h-4 w-4" />
              {t("Film a video")}
            </Button>
            <Button type="button" variant="outline" onClick={() => fileInput.current?.click()} data-testid="video-home-import">
              <FolderOpen className="h-4 w-4" />
              {t("Import from this device")}
            </Button>
            <input
              ref={fileInput}
              type="file"
              accept="video/*"
              className="hidden"
              data-testid="video-home-file"
              onChange={() => {
                const input = fileInput.current;
                const file = input?.files?.[0];
                if (input) input.value = "";
                if (file) onFile(file);
              }}
            />
          </div>
        ) : (
          <p className="text-sm text-muted-foreground" data-testid="video-home-cannot-add">
            {whyNot[access.reason] ?? ""}
          </p>
        )}
      </CardContent>
    </Card>
  );
}

/** A coach picks a roster athlete, then one of that athlete's clips. */
function AthleteVideoCard({ onChoose }: { onChoose: (subject: CompareSubject) => void }) {
  const t = useT();
  const [picked, setPicked] = useState("");
  const roster = useQuery<RosterAthlete[]>({
    queryKey: ["/api/coach/roster"],
    queryFn: () => getJson("/api/coach/roster"),
  });
  const athletes = roster.data ?? [];
  return (
    <Card>
      <CardContent className="space-y-3 p-5">
        <p className="flex items-center gap-2 font-semibold">
          <Users className="h-4 w-4" />
          {t("An athlete's video")}
        </p>
        {roster.isError ? (
          <ReadFailed what={t("your roster")} onRetry={() => void roster.refetch()} />
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={picked}
              onChange={(e) => setPicked(e.target.value)}
              aria-label={t("Athlete")}
              className="h-10 min-w-0 flex-1 rounded-md border border-border bg-background px-3 text-sm"
              data-testid="video-home-athlete"
            >
              <option value="">{t("Choose an athlete")}</option>
              {athletes.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
            <Button
              type="button"
              variant="outline"
              disabled={!picked}
              onClick={() => {
                const athlete = athletes.find((a) => String(a.id) === picked);
                if (athlete) onChoose({ kind: "roster", athleteId: athlete.id, athleteName: athlete.name });
              }}
            >
              {t("Choose a video")}
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

/** The videos the viewer filmed or imported here. */
function AddedVideos({
  viewerId,
  opening,
  onOpen,
}: {
  viewerId: number;
  opening: string | null;
  onOpen: (request: OpenRequest) => void;
}) {
  const t = useT();
  const qc = useQueryClient();
  const clips = useQuery<HomeClip[]>({ queryKey: [`${ROUTE}/clips`], queryFn: () => getJson(`${ROUTE}/clips`) });

  async function remove(clip: HomeClip) {
    try {
      await apiRequest("DELETE", `${ROUTE}/clips/${clip.id}`);
      await qc.invalidateQueries({ queryKey: [`${ROUTE}/clips`] });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("Couldn't remove that video."));
    }
  }

  if (clips.isError) return <ReadFailed what={t("your videos")} onRetry={() => void clips.refetch()} />;
  if (clips.isLoading) return <div className="h-16 w-full animate-pulse rounded-lg bg-surface" />;
  const rows = clips.data ?? [];
  if (rows.length === 0) {
    return <p className="text-sm text-muted-foreground">{t("Nothing yet. Film or import a video above.")}</p>;
  }
  return (
    <ul className="space-y-2" data-testid="video-home-clips">
      {rows.map((clip) => {
        const showsSomeoneElse = clip.aboutAthleteId != null && clip.aboutAthleteId !== viewerId && !!clip.aboutAthleteName;
        const day = t.date(clip.createdAt, { day: "numeric", month: "short", year: "numeric" });
        return (
          <li key={clip.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-md border border-border p-3">
            <Film className="h-5 w-5 shrink-0 text-primary" />
            <div className="min-w-0 flex-[1_1_60%] sm:flex-1">
              <p className="truncate font-medium">{clip.title}</p>
              <p className="truncate text-xs text-muted-foreground">
                {showsSomeoneElse ? `${clip.aboutAthleteName} · ${day}` : day}
              </p>
            </div>
            <Button
              type="button"
              size="sm"
              disabled={opening === `own:${clip.id}`}
              onClick={() =>
                onOpen({
                  key: `own:${clip.id}`,
                  videoUrl: clip.videoUrl,
                  label: clip.title,
                  source: "upload",
                  athleteId: clip.aboutAthleteId,
                })
              }
            >
              {t("Open tools")}
            </Button>
            <Button type="button" size="sm" variant="ghost" aria-label={t("Remove video")} onClick={() => void remove(clip)}>
              <Trash2 className="h-4 w-4" />
            </Button>
          </li>
        );
      })}
    </ul>
  );
}

/** Name the clip and, for a coach, say who it shows. Nothing is kept until this is answered. */
function NameVideoDialog({
  naming,
  namesAthlete,
  onClose,
  onKept,
}: {
  naming: Naming | null;
  namesAthlete: boolean;
  onClose: () => void;
  onKept: () => void;
}) {
  const t = useT();
  const [title, setTitle] = useState("");
  const [about, setAbout] = useState("");
  const [saving, setSaving] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const roster = useQuery<RosterAthlete[]>({
    queryKey: ["/api/coach/roster"],
    queryFn: () => getJson("/api/coach/roster"),
    enabled: namesAthlete && naming != null,
  });
  const ready = !!title.trim() && (!namesAthlete || !!about);

  async function keep() {
    if (!naming || !ready) return;
    setSaving(true);
    try {
      const form = new FormData();
      if (naming.file) form.append("video", naming.file);
      if (naming.videoUrl) form.append("videoUrl", naming.videoUrl);
      form.append("title", title.trim());
      if (namesAthlete) form.append("aboutAthleteId", about);
      await uploadWithProgress(`${ROUTE}/clips`, form, naming.file ? setProgress : undefined);
      setTitle("");
      setAbout("");
      toast.success(t("Video added."));
      onKept();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("Couldn't add that video."));
    } finally {
      setSaving(false);
      setProgress(null);
    }
  }

  return (
    <Dialog open={naming != null} onOpenChange={(o) => !o && !saving && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("Name this video")}</DialogTitle>
          <DialogDescription>
            {namesAthlete
              ? t("Say who is in it. A video of an athlete is kept under that athlete's video rules.")
              : t("Give it a name so you can find it again.")}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <Input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            maxLength={200}
            placeholder={t("Video name")}
            aria-label={t("Video name")}
            data-testid="video-home-title"
          />
          {namesAthlete && (
            <select
              value={about}
              onChange={(e) => setAbout(e.target.value)}
              aria-label={t("Who is in this video?")}
              className="h-10 w-full rounded-md border border-border bg-background px-3 text-sm"
              data-testid="video-home-about"
            >
              <option value="">{t("Who is in this video?")}</option>
              <option value={NOBODY}>{t("Nobody on my roster")}</option>
              {(roster.data ?? []).map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          )}
          {progress != null && (
            <p className="text-xs text-muted-foreground">
              {t("Uploading {percent}%", { percent: Math.round(progress * PERCENT) })}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" disabled={saving} onClick={onClose}>
              {t("Cancel")}
            </Button>
            <Button type="button" disabled={saving || !ready} onClick={() => void keep()} data-testid="video-home-keep">
              {saving ? t("Saving...") : t("Save video")}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** Everything a person who may open the page sees. */
function VideoHomeBody({ access }: { access: Access }) {
  const t = useT();
  const { user } = useAuth();
  const qc = useQueryClient();
  const isCoach = user?.role === "coach";
  const viewerId = user?.id ?? 0;

  const coachReviews = useQuery<SavedReview[]>({
    queryKey: ["/api/coach/video-reviews"],
    queryFn: () => getJson("/api/coach/video-reviews"),
    enabled: isCoach,
  });
  const selfReviews = useQuery<SavedReview[]>({
    queryKey: ["/api/athlete/self-reviews"],
    queryFn: () => getJson("/api/athlete/self-reviews"),
  });

  const [filming, setFilming] = useState(false);
  const [naming, setNaming] = useState<Naming | null>(null);
  const [opening, setOpening] = useState<string | null>(null);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [pickFor, setPickFor] = useState<CompareSubject | null>(null);

  /** Opens the editor on one clip: the review already saved for it, or a new one. */
  async function openTools(input: OpenRequest) {
    setOpening(input.key);
    try {
      const request = reviewRequestFor({ ...input, viewerId, viewerIsCoach: isCoach });
      const known = (request.variant === "coach" ? coachReviews.data : selfReviews.data) ?? [];
      const wanted = clipPath(input.videoUrl);
      const existing = known.find((r) => !r.rightClip && !!r.leftClip?.videoUrl && clipPath(r.leftClip.videoUrl) === wanted);
      const saved = existing ?? ((await (await apiRequest("POST", request.url, request.body)).json()) as SavedReview);
      setEditing({ id: saved.id, title: saved.title, clipUrl: input.videoUrl, clipLabel: input.label, variant: request.variant });
      if (!existing) await qc.invalidateQueries({ queryKey: [request.url] });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("Couldn't open that video."));
    } finally {
      setOpening(null);
    }
  }

  return (
    <>
      <AddVideoCard access={access} onFilm={() => setFilming(true)} onFile={(file) => setNaming({ file, videoUrl: null })} />

      {isCoach ? (
        <AthleteVideoCard onChoose={setPickFor} />
      ) : (
        <Card>
          <CardContent className="flex flex-wrap items-center justify-between gap-3 p-5">
            <p className="font-semibold">{t("A video from your training")}</p>
            <Button type="button" variant="outline" onClick={() => setPickFor({ kind: "self" })}>
              {t("Choose a video")}
            </Button>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardContent className="space-y-3 p-5">
          <p className="font-semibold">{t("Videos you added")}</p>
          <AddedVideos viewerId={viewerId} opening={opening} onOpen={(request) => void openTools(request)} />
        </CardContent>
      </Card>

      {isCoach && (
        <Card>
          <CardContent className="space-y-3 p-5">
            <p className="font-semibold">{t("Reviews of your athletes")}</p>
            <VideoReviewList
              mode="coach"
              fetchUrl="/api/coach/video-reviews"
              reviewUrl={(id) => `/api/coach/video-reviews/${id}`}
              emptyHint={t("Open an athlete's video above, mark it up and save it. It will be listed here.")}
            />
          </CardContent>
        </Card>
      )}
      <Card>
        <CardContent className="space-y-3 p-5">
          <p className="font-semibold">{t("Your own reviews")}</p>
          <VideoReviewList
            mode="self"
            fetchUrl="/api/athlete/self-reviews"
            reviewUrl={(id) => `/api/athlete/self-reviews/${id}`}
            canSend={false}
            emptyHint={t("Open one of your own videos above and it will be saved here.")}
          />
        </CardContent>
      </Card>

      {filming && (
        <FormVideoRecorderDialog
          open
          onOpenChange={(o) => !o && setFilming(false)}
          uploadNow
          onSaved={(url) => {
            setFilming(false);
            setNaming({ file: null, videoUrl: url });
          }}
        />
      )}

      <NameVideoDialog
        naming={naming}
        namesAthlete={access.namesAthlete}
        onClose={() => setNaming(null)}
        onKept={() => {
          setNaming(null);
          void qc.invalidateQueries({ queryKey: [`${ROUTE}/clips`] });
        }}
      />

      {pickFor && (
        <ClipPickerDialog
          open
          onOpenChange={(o) => !o && setPickFor(null)}
          subject={pickFor}
          sideLabel="left"
          title={t("Choose a clip to review")}
          onPick={(clip) => {
            const subject = pickFor;
            setPickFor(null);
            void openTools({
              key: clip.key,
              videoUrl: clip.videoUrl,
              label: clip.label,
              source: clip.source ?? "set",
              athleteId: subject.kind === "roster" ? subject.athleteId : viewerId,
              repBreakdown: clip.repBreakdown,
            });
          }}
        />
      )}

      {editing && (
        <VideoReviewEditorDialog
          open
          onOpenChange={(o) => !o && setEditing(null)}
          reviewId={editing.id}
          title={editing.title}
          clipUrl={editing.clipUrl}
          clipLabel={editing.clipLabel}
          variant={editing.variant}
          canSend={editing.variant === "coach"}
          initialShared={false}
          onSaved={() => {
            void qc.invalidateQueries({ queryKey: ["/api/coach/video-reviews"] });
            void qc.invalidateQueries({ queryKey: ["/api/athlete/self-reviews"] });
          }}
        />
      )}
    </>
  );
}

/**
 * THE VIDEO HOME (2026-12-22). Scott: "a way to just take a video of whatever's in front of you"
 * from the video tools, and for a coach at a computer, one place to open a clip, mark it up, save
 * it and send it.
 *
 * Film or import a clip, or pick one an athlete already has, and it opens in the review editor on
 * that one clip. The server decides who may be here and who may add (server/video-home.ts); this
 * page asks and draws the answer. Nothing here says where to film from.
 */
export default function VideoHomePage() {
  const t = useT();
  const access = useQuery<Access>({ queryKey: [`${ROUTE}/access`], queryFn: () => getJson(`${ROUTE}/access`) });

  function body() {
    if (access.isError) return <ReadFailed what={t("the video tools")} onRetry={() => void access.refetch()} />;
    if (!access.data) return <div className="h-24 w-full animate-pulse rounded-lg bg-surface" />;
    if (!access.data.page) {
      return (
        <Card>
          <CardContent className="p-5 text-sm text-muted-foreground" data-testid="video-home-closed">
            {t("Your clips go to your coach from your workout. Open a set's video there to look at it.")}
          </CardContent>
        </Card>
      );
    }
    return <VideoHomeBody access={access.data} />;
  }

  return (
    <AppShell title={t("Video")}>
      <div className="mx-auto max-w-4xl space-y-4">
        {body()}
      </div>
    </AppShell>
  );
}
