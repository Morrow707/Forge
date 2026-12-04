import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useLocation } from "wouter";
import { Search, X } from "lucide-react";
import { ApiError, apiRequest, getJson } from "@/lib/queryClient";
import { todayIso } from "@/lib/local-date";
import { cn } from "@/lib/utils";
import { HardyMark } from "@/components/hardy-mark";
import { formatDate, msg, translate, useT } from "@/i18n";

/* HARDY'S PANEL (2026-11-11). Two tabs:
 *   - Ask: a question in a sentence, answered from the person's own logs (a coach: the athlete
 *     they name). Drawn only where /api/hardy/access says answers are open; otherwise the panel
 *     opens on Search with one line saying why.
 *   - Search: dates, lifts, foods and notes, no AI, for everyone. Each hit opens its page.
 * Nothing Hardy says is saved: the conversation lives in this panel until the page reloads. */

type Access = { search: boolean; ask: boolean; why: string | null };
type Hit = { date: string; athleteId: number; athleteName: string; kind: "workout" | "food" | "checkin"; label: string; href: string };
type PageChoice = { path: string; title: string; what: string; gate: string | null };
type AthleteChoice = { id: number; name: string; path: string | null };
type Navigation = "pages" | "page_or_athlete" | "which_athlete" | "one_athlete" | null;
type Reply = { answer: string; link: string | null; date: string | null; pages?: PageChoice[]; athletes?: AthleteChoice[]; navigation?: Navigation };
type Turn = { who: "me" | "hardy"; text: string; link?: string | null; date?: string | null; pages?: PageChoice[]; athletes?: AthleteChoice[]; question?: string };

const PANEL_WIDTH = 380;

/* HARDY IS BLUE FLAME (2026-11-17). Scott: his window "was hard to see" once open -- a card on a
 * card, the same surface and a hairline border, under a crimson header that sat beside Forge's own
 * orange. His colours are now the two colours of a hot, fully mixed gas flame, measured rather than
 * picked: #4800B5 is the CH emission at 431 nm (the violet-blue of the cone), #0EB4FF the whole
 * flame's spectrum rendered to sRGB (colorSpec's "blueflame" vignette, BlueFlame.txt). A two-pixel
 * edge and a blue glow are what lift the window off the page. Text on the bright blue is dark,
 * because white on #0EB4FF is too faint to read. The window turns off index.css's app-wide stable
 * scrollbar gutter: it never scrolls itself, and the reserved strip left a dark band down the
 * right of the header. The chat area carries a faint wash of Forge's own red-orange (--primary,
 * 3% at the top to 10% at the bottom), Scott's pick of three strengths, so the window reads as
 * Forge's and not as a blue card dropped on the page. */
export const HARDY_FLAME = { core: "#4800B5", flame: "#0EB4FF", onFlame: "#06122B" } as const;
const KIND_LABEL: Record<Hit["kind"], string> = { workout: msg("Training"), food: msg("Food"), checkin: msg("Check-in") };
const niceDate = (iso: string) => formatDate(new Date(`${iso}T12:00:00`), { weekday: "short", month: "short", day: "numeric", year: "numeric" });

export function HardyPanel({ open, onClose }: { open: boolean; onClose: () => void }) {
  const t = useT();
  const [, navigate] = useLocation();
  const { data: access, isError: accessFailed, refetch: retryAccess } = useQuery<Access>({ queryKey: ["/api/hardy/access"], queryFn: () => getJson("/api/hardy/access"), staleTime: Infinity });
  const [tab, setTab] = useState<"ask" | "search" | null>(null);
  const current = tab ?? (access?.ask ? "ask" : "search");
  const [question, setQuestion] = useState("");
  const [turns, setTurns] = useState<Turn[]>([]);
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<Hit[] | null>(null);
  const [pages, setPages] = useState<PageChoice[]>([]);

  /** A "take me there" reply's sentence, drawn here so it reads in the reader's language. */
  const navigationText = (r: Reply): string => {
    const first = r.pages?.[0];
    if (r.navigation === "page_or_athlete" && first) return t("Do you want the {page} page, or one athlete's?", { page: t(first.title) });
    if (r.navigation === "which_athlete") return t("Which athlete?");
    if (r.navigation === "pages" && first && (r.pages?.length ?? 0) === 1) return t("Here's {page}.", { page: t(first.title) });
    if (r.navigation === "pages") return t("Here's where that is.");
    return r.answer;
  };

  const ask = useMutation({
    mutationFn: async ({ text, athleteId }: { text: string; athleteId?: number; athleteName?: string }) => {
      // The latest day Hardy named, so "bring me to the calendar" opens on that week.
      const contextDate = [...turns].reverse().find((x) => x.who === "hardy" && x.date)?.date;
      const res = await apiRequest("POST", "/api/hardy/ask", {
        question: text,
        today: todayIso(),
        ...(athleteId ? { athleteId } : {}),
        ...(contextDate ? { contextDate } : {}),
      });
      return (await res.json()) as Reply;
    },
    onMutate: ({ text, athleteName }) => setTurns((t) => [...t, { who: "me", text: athleteName ? `${athleteName}: ${text}` : text }]),
    onSuccess: (r, { text }) =>
      setTurns((t) => [...t, { who: "hardy", text: r.navigation ? navigationText(r) : r.answer, link: r.link, date: r.date, pages: r.pages, athletes: r.athletes, question: text }]),
    onError: (e) =>
      setTurns((prev) => [
        ...prev,
        { who: "hardy", text: e instanceof ApiError ? translate(e.message) : translate("I couldn't answer that just now. Search still works.") },
      ]),
  });
  const search = useMutation({
    mutationFn: async (text: string) => {
      const res = await apiRequest("GET", `/api/hardy/search?q=${encodeURIComponent(text)}&today=${todayIso()}`);
      return (await res.json()) as { hits: Hit[]; pages?: PageChoice[] };
    },
    onSuccess: (r) => {
      setHits(r.hits);
      setPages(r.pages ?? []);
    },
    onError: () => {
      setHits([]);
      setPages([]);
    },
  });
  const go = (href: string) => {
    onClose();
    navigate(href);
  };

  if (!open) return null;
  const showNames = (hits ?? []).some((h) => h.athleteName && hits?.some((o) => o.athleteId !== h.athleteId));
  return (
    <section
      aria-label={t("Hardy")}
      className="fixed z-40 flex max-h-[min(640px,calc(100dvh-110px))] flex-col overflow-hidden rounded-2xl border-2 bg-card"
      style={{ scrollbarGutter: "auto", borderColor: HARDY_FLAME.flame, backgroundImage: "linear-gradient(to bottom, hsl(var(--primary) / 0.03), hsl(var(--primary) / 0.1))", boxShadow: "0 0 0 1px rgba(14,180,255,0.25), 0 0 28px rgba(14,180,255,0.35), 0 18px 40px rgba(0,0,0,0.55)", right: "calc(16px + env(safe-area-inset-right, 0px))", bottom: "calc(84px + env(safe-area-inset-bottom, 0px))", width: `min(${PANEL_WIDTH}px, calc(100vw - 32px))` }}
    >
      <header className="flex items-center gap-2.5 px-3 py-2.5 text-white" style={{ background: `linear-gradient(90deg, ${HARDY_FLAME.core}, ${HARDY_FLAME.flame})` }}>
        <HardyMark className="h-8 w-8 shrink-0" id="hardy-panel-mark" />
        <div className="min-w-0 flex-1">
          <p className="font-display text-lg font-bold uppercase leading-tight tracking-wide">{t("Hardy")}</p>
          <p className="text-[11px] opacity-85">{access?.ask ? t("Ask in a sentence, or search your logs") : t("Search anything you've logged")}</p>
        </div>
        <button type="button" onClick={onClose} aria-label={t("Close Hardy")} className="rounded-md bg-black/30 p-1.5 hover:bg-black/45">
          <X className="h-4 w-4" />
        </button>
      </header>

      {access?.ask && (
        <div className="grid grid-cols-2 border-b text-sm font-semibold" role="tablist">
          {(["ask", "search"] as const).map((tab) => (
            <button key={tab} type="button" role="tab" aria-selected={current === tab} onClick={() => setTab(tab)} className={cn("py-2", current === tab ? "border-b-2 border-[#0EB4FF] text-foreground" : "text-muted-foreground")}>
              {tab === "ask" ? t("Ask Hardy") : t("Search")}
            </button>
          ))}
        </div>
      )}

      {current === "ask" ? (
        <>
          <div className="flex-1 space-y-2 overflow-y-auto p-3 text-sm" aria-live="polite">
            {turns.length === 0 && (
              <div className="rounded-lg bg-secondary p-3 text-muted-foreground">
                {t("Ask about any day, meal or lift, or about Forge itself. Try \"What day did I squat the heaviest?\", \"Take me to nutrition\" or \"What can Forge do for me?\"")}
              </div>
            )}
            {turns.map((turn, i) => (
              <div key={i} className={cn("max-w-[88%] rounded-xl px-3 py-2", turn.who === "me" ? "ml-auto bg-[#0EB4FF] text-[#06122B]" : "bg-secondary")}>
                <p className="whitespace-pre-wrap">{turn.text}</p>
                {/* A page answer carries `link` too, for older iPhone builds; when it is one of the
                    page buttons below, it is not drawn twice. A day link beside a page stays. */}
                {turn.link && !(turn.pages ?? []).some((p) => p.path === turn.link) && (
                  <button type="button" onClick={() => go(turn.link!)} className="mt-1.5 rounded-md border bg-card px-2.5 py-1 text-xs font-semibold text-foreground">
                    {turn.date ? t("Take me there · {date}", { date: niceDate(turn.date) }) : t("Take me there")}
                  </button>
                )}
                {(turn.pages?.length ?? 0) > 0 && (
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {turn.pages!.map((p) => (
                      <button key={p.path} type="button" onClick={() => go(p.path)} className="rounded-md border bg-card px-2.5 py-1 text-xs font-semibold text-foreground">
                        {t("Open {page}", { page: t(p.title) })}
                      </button>
                    ))}
                  </div>
                )}
                {(turn.athletes?.length ?? 0) > 0 && (
                  <div className="mt-1.5 flex flex-wrap gap-1.5" aria-label={t("Pick an athlete")}>
                    {turn.athletes!.map((a) => (
                      <button
                        key={a.id}
                        type="button"
                        disabled={ask.isPending}
                        onClick={() => (a.path ? go(a.path) : turn.question && ask.mutate({ text: turn.question, athleteId: a.id, athleteName: a.name }))}
                        className="rounded-full border border-[#0EB4FF] bg-card px-2.5 py-1 text-xs font-semibold text-foreground disabled:opacity-50"
                      >
                        {a.name}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ))}
            {ask.isPending && <p className="text-xs text-muted-foreground">{t("Looking through your logs…")}</p>}
          </div>
          <form
            className="flex gap-2 border-t p-2.5"
            onSubmit={(e) => {
              e.preventDefault();
              const text = question.trim();
              if (!text || ask.isPending) return;
              setQuestion("");
              ask.mutate({ text });
            }}
          >
            <input
              aria-label={t("Ask Hardy")}
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder={t("Ask anything, or say where to go")}
              className="h-10 min-w-0 flex-1 rounded-lg border bg-background px-3 text-sm"
              maxLength={400}
            />
            <button type="submit" disabled={ask.isPending || !question.trim()} className="rounded-lg bg-[#0EB4FF] px-4 text-sm font-semibold text-[#06122B] disabled:opacity-50">
              {t("Ask")}
            </button>
          </form>
          <p className="px-3 pb-2 text-[10.5px] text-muted-foreground">{t("Answers come from your logs and Forge's own pages, and aren't saved. Not medical advice.")}</p>
        </>
      ) : (
        <>
          {accessFailed && (
            <p className="border-b px-3 py-2 text-xs text-muted-foreground">
              {t("Couldn't check whether answers are on for you. Search still works.")}{" "}
              <button type="button" className="font-semibold text-foreground underline" onClick={() => void retryAccess()}>{t("Try again")}</button>
            </p>
          )}
          {access && !access.ask && access.why && <p className="border-b px-3 py-2 text-xs text-muted-foreground">{access.why}</p>}
          <form
            className="flex gap-2 border-b p-2.5"
            onSubmit={(e) => {
              e.preventDefault();
              if (q.trim()) search.mutate(q.trim());
            }}
          >
            <div className="relative min-w-0 flex-1">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <input
                aria-label={t("Search your logs")}
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder={t('e.g. "squat", "July 14", "nutrition"')}
                className="h-10 w-full rounded-lg border bg-background pl-8 pr-3 text-sm"
                maxLength={400}
              />
            </div>
            <button type="submit" disabled={search.isPending || !q.trim()} className="rounded-lg bg-[#0EB4FF] px-4 text-sm font-semibold text-[#06122B] disabled:opacity-50">
              {t("Search")}
            </button>
          </form>
          <div className="flex-1 overflow-y-auto p-2.5 text-sm">
            {hits == null && !search.isPending && <p className="p-1 text-muted-foreground">{t("Search by a date, a lift, a food, a word from a note, or a page, like \"nutrition\" or \"billing\".")}</p>}
            {pages.length > 0 && !search.isPending && (
              <div className="mb-2">
                <p className="px-1 pb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{t("Pages")}</p>
                <ul className="space-y-1.5">
                  {pages.map((p) => (
                    <li key={p.path}>
                      <button type="button" onClick={() => go(p.path)} className="w-full rounded-lg border border-[#0EB4FF]/60 p-2.5 text-left hover:bg-secondary">
                        <span className="block text-[13px] font-semibold">{t(p.title)}</span>
                        <span className="mt-0.5 block text-xs text-muted-foreground">{t(p.what)}</span>
                        {p.gate && <span className="mt-0.5 block text-[11px] text-muted-foreground">{t(p.gate)}</span>}
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {search.isPending && <p className="p-1 text-muted-foreground">{t("Searching…")}</p>}
            {hits?.length === 0 && pages.length === 0 && (
              <p className="p-1 text-muted-foreground">
                {t('Nothing found for "{query}". Try a lift name, a food, a date like "July 14", or a page like "nutrition".', { query: q })}
              </p>
            )}
            {hits && hits.length > 0 && (
              <ul className="space-y-1.5">
                {hits.map((h, i) => (
                  <li key={i}>
                    <button type="button" onClick={() => go(h.href)} className="w-full rounded-lg border p-2.5 text-left hover:bg-secondary">
                      <span className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
                        <span className="font-semibold text-foreground">{niceDate(h.date)}</span>
                        <span>{t(KIND_LABEL[h.kind])}</span>
                        {showNames && <span>· {h.athleteName}</span>}
                      </span>
                      <span className="mt-0.5 block text-[13px]">{h.label}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </>
      )}
    </section>
  );
}
