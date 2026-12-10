import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { apiRequest, getJson, ApiError } from "@/lib/queryClient";
import { parseISO } from "date-fns";
import { toast } from "sonner";
import { Send, Sparkles, Lock, Loader2, Copy, Check, ChevronUp, ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";
import { copyToClipboard } from "@/lib/clipboard";
import { useSwipeToDismissKeyboard } from "@/hooks/use-swipe-to-dismiss-keyboard";
import { useT } from "@/i18n";

type ProgramChatMessage = {
  id: number;
  role: "user" | "assistant";
  content: string;
  createdAt: string;
};

// What generateProgramFromChat actually does, in order: gather the current
// program/exercise library/coaching guidelines, run it through the model,
// then write the result back. There's no server-sent progress -- this is
// one request/response, not a stream -- so these can't track real-time
// state; the index just advances on a timer and holds on the last step
// rather than looping back to "Reading," which would give the game away on
// a slow reply. Still grounded in what the request is actually doing, not
// arbitrary busy-work text.
const THINKING_STEPS = [
  "Reading your program...",
  "Checking your exercise library...",
  "Thinking through the changes...",
  "Applying updates...",
];

/** Conversational AI program builder -- describe what you want, the AI
 * rewrites the whole program structure and replies with a summary, applied
 * immediately (no separate draft/review step). Used by admin (their own
 * Forge library), a Free Agent (their own program), and a coach (a program
 * on their roster) alike -- for a coach this has the same blast radius as
 * their own manual edit + Save Program already does to the same program, so
 * there's nothing extra to gate here. `onApplied` is called with the fresh
 * program returned by each turn so the builder can update its fields
 * immediately, without waiting on a refetch. */
export function ProgramAiChatPanel({
  apiBase,
  programId,
  onApplied,
  resourcePath = "programs",
  title = "AI Program Builder",
  ownedByReader = true,
}: {
  apiBase: string;
  programId: number;
  onApplied: (program: any) => void;
  /** URL segment for the resource being edited -- "programs" (default) for
   * the strength builder, "skill-programs" for the skills one. The chat
   * protocol (ask_question/update_program tool-calling, 402 paywall) is
   * identical either way, so this is the only thing that needs to change to
   * reuse this panel for Skills. */
  resourcePath?: string;
  /** False when the program on screen is not the reader's own (a Forge program open in the
   * builder). The chat route answers 404 for it, so the panel does not ask at all and says what
   * does work instead (2026-12-10: the request was sent anyway and the iPhone app raised its
   * "Data request failed" alert for an answer that was always going to be a refusal). */
  ownedByReader?: boolean;
  /** Header text -- "AI Program Builder" (default) for strength, "AI Skill
   * Builder" for skills, so the two paywalled products never read as the
   * same one. */
  title?: string;
  /** Compiled from the "New Program" questionnaire (see program-list.tsx) --
   * auto-sent as the first turn the moment this program's chat loads with no
   * existing messages, so the athlete never has to retype what they just
   * answered. Undefined for every other entry point (manual "New Program",
   * an existing program), which is the common case. */
}) {
  const t = useT();
  const qc = useQueryClient();
  const [content, setContent] = useState("");
  const [copiedId, setCopiedId] = useState<number | null>(null);
  // The on-screen keyboard has no built-in way to dismiss itself for a plain multiline
  // textarea on iOS -- Enter already means "send" here (Shift+Enter for a real newline), not
  // "done", so there's never a keyboard action that closes it, and this panel can fill enough
  // of a phone screen that nothing tappable outside the input remains once the keyboard is up.
  // inputFocused (via the ref below) drives a small "Done" row that appears only while the
  // field actually has focus, so it's never visible taking up space the rest of the time.
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const [inputFocused, setInputFocused] = useState(false);
  // Same gesture iOS Mail/Messages use -- swipe down on the message list (not the input) while
  // already scrolled to the top, and the keyboard closes, no "Done" tap needed.
  const { containerRef: messageListRef } = useSwipeToDismissKeyboard<HTMLDivElement>(() =>
    textareaRef.current?.blur(),
  );
  // Collapsed by default -- a brand-new program shouldn't have to give up a
  // full-height column just to advertise a feature nobody's used yet. Once
  // a conversation already exists (loaded below), it opens automatically so
  // a coach doesn't lose sight of prior turns.
  //
  // The initialPrompt auto-send path that used to live here is gone with the
  // "Build Your Program" questionnaire that was its only source (see
  // ProgramListPage). Nothing could reach that questionnaire, so nothing could
  // produce an initialPrompt either.
  const [open, setOpen] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);
  const fetchUrl = `${apiBase}/${resourcePath}/${programId}/chat`;

  async function handleCopy(message: ProgramChatMessage) {
    const copied = await copyToClipboard(message.content);
    if (!copied) {
      toast.error(t("Couldn't copy, try selecting the text instead"));
      return;
    }
    toast.success(t("Message copied"));
    setCopiedId(message.id);
    setTimeout(() => setCopiedId((current) => (current === message.id ? null : current)), 1500);
  }

  // When the answer has not come back but the server may still be writing it: the time the
  // turn was sent (the server's own clock stamps the reply, so this is only used to tell an
  // older assistant message from the one being waited for -- with a minute of slack for clock
  // skew, which a turn that takes one to three minutes can afford).
  const [awaitingSince, setAwaitingSince] = useState<number | null>(null);
  const AWAIT_LIMIT_MS = 6 * 60_000;

  // A REQUEST THAT CAN ONLY BE REFUSED IS NOT SENT (2026-12-10). Two refusals are known before
  // asking: the program is not the reader's own (404), and a Free Agent's plan has no AI coach
  // (402). The entitlement is the server's own answer, read from the route every paywall
  // surface already uses; while it is unknown the chat waits, and if it cannot be read the chat
  // is asked anyway so the server still decides.
  const asksEntitlement = apiBase === "/api/athlete" && resourcePath === "programs";
  const { data: entitlements, isError: entitlementsFailed } = useQuery<{ aiCoach?: boolean }>({
    queryKey: ["/api/athlete/entitlements"],
    enabled: asksEntitlement && ownedByReader,
  });
  const planHasNoAi = asksEntitlement && entitlements !== undefined && entitlements.aiCoach !== true;
  const planUnknown = asksEntitlement && entitlements === undefined && !entitlementsFailed;
  const { data: messages, isLoading, error } = useQuery<ProgramChatMessage[]>({
    queryKey: [fetchUrl],
    queryFn: () => getJson(fetchUrl),
    enabled: ownedByReader && !planHasNoAi && !planUnknown,
    refetchInterval: awaitingSince != null ? 5000 : false,
  });

  // The reply landed while we were waiting on it: show the rewritten program, clear the box.
  useEffect(() => {
    if (awaitingSince == null || !messages) return;
    const last = messages[messages.length - 1];
    const landed =
      last?.role === "assistant" && parseISO(last.createdAt).getTime() >= awaitingSince - 60_000;
    if (landed) {
      setAwaitingSince(null);
      setContent("");
      getJson(`${apiBase}/${resourcePath}/${programId}`)
        .then((program) => onApplied(program))
        .catch(() => {});
      return;
    }
    if (Date.now() - awaitingSince > AWAIT_LIMIT_MS) {
      setAwaitingSince(null);
      toast.error(t("That's taking far longer than it should. Try sending it again."));
    }
  }, [messages, awaitingSince, apiBase, resourcePath, programId, onApplied, AWAIT_LIMIT_MS]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages?.length]);

  useEffect(() => {
    if (messages && messages.length > 0) setOpen(true);
  }, [messages]);

  const sendStartedRef = useRef<number | null>(null);
  const send = useMutation({
    mutationFn: async (overrideContent?: string) => {
      sendStartedRef.current = Date.now();
      const res = await apiRequest("POST", fetchUrl, { content: overrideContent ?? content });
      return res.json();
    },
    onSuccess: (result) => {
      qc.invalidateQueries({ queryKey: [fetchUrl] });
      setContent("");
      if (result.program) onApplied(result.program);
    },
    // NEVER RETRIED AUTOMATICALLY (2026-11-14). A turn takes one to three minutes, so a proxy
    // or a phone's network can give up on the connection while the server is still writing the
    // program -- and the server finishes it anyway. The two automatic retries this used to have
    // sent the SAME request again into that, which wrote the athlete's message three times and
    // paid for three full model calls, one of which then applied a program the screen never
    // showed. A refusal the server actually sent (a 4xx) is final and says so; anything else
    // means "no answer yet", so the panel keeps waiting and reads the conversation every few
    // seconds until the reply is there.
    retry: false,
    onMutate: () => setAwaitingSince(null),
    onError: (err) => {
      if (err instanceof ApiError && err.status >= 400 && err.status < 500) {
        toast.error(err.message || t("Couldn't send that, try again"));
        return;
      }
      setAwaitingSince(sendStartedRef.current ?? Date.now());
    },
  });

  const [thinkingStep, setThinkingStep] = useState(0);
  useEffect(() => {
    if (!send.isPending) {
      setThinkingStep(0);
      return;
    }
    const interval = setInterval(() => {
      setThinkingStep((i) => Math.min(i + 1, THINKING_STEPS.length - 1));
    }, 1600);
    return () => clearInterval(interval);
  }, [send.isPending]);

  // A Free Agent who hasn't paid gets a 402 here (see requirePaidAiAccess
  // in routes.ts) -- that's an expected, permanent state, not a transient
  // failure, so it gets its own quiet locked-state card instead of an
  // error. This has to come after every hook above it -- an early return
  // can never sit between hooks.
  // A 404 IS ALSO PERMANENT, AND IT USED TO DRAW THE INVITING PROMPT (2026-10-24).
  //
  // 402 was the only status handled, so every other one fell through to the normal render --
  // where `messages` is undefined, so the empty state draws: "Tell me what you want to build
  // ... I'll ask if I need anything else before building your program." The athlete then types,
  // and `send`'s onError says "Couldn't send that, try again" -- a TRANSIENT sentence for a
  // permanent condition, so they try again, and again.
  //
  // Reached without anybody doing anything odd: the athlete programs route deliberately returns
  // a Free Agent their own programs PLUS every Forge-official one, so a template opens in the
  // builder with this panel beside it -- while this panel's own route resolves through
  // assertCoachOwnsProgram, which a template fails, giving 404 "Program not found".
  //
  // Same reasoning the 402 branch below already states in its own words, applied to the other
  // permanent status: a quiet card rather than an error, and it names the thing that DOES work.
  // Duplicate is drawn unconditionally on /athlete/programs (unlike Edit, which is behind
  // `p.editable`) and titled "Duplicate as a new editable program"; it POSTs a copy owned by the
  // athlete, and the AI can edit that.
  if (!ownedByReader || (error instanceof ApiError && error.status === 404)) {
    return (
      <Card>
        <CardHeader className="shrink-0">
          <CardTitle className="flex items-center gap-2">
            <Sparkles className="h-5 w-5 text-primary" />
            {title}
          </CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col items-center justify-center gap-3 py-10 text-center">
          <Lock className="h-8 w-8 text-muted-foreground" />
          <p className="max-w-xs text-sm text-muted-foreground">
            {t("The AI can't edit a Forge program directly. Save your own copy and it can rewrite that one.")}
          </p>
        </CardContent>
      </Card>
    );
  }

  if (planHasNoAi) {
    return (
      <Card>
        <CardHeader className="shrink-0">
          <CardTitle className="flex items-center gap-2">
            <Sparkles className="h-5 w-5 text-primary" />
            {title}
          </CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col items-center justify-center gap-3 py-10 text-center">
          <Lock className="h-8 w-8 text-muted-foreground" />
          <p className="max-w-xs text-sm text-muted-foreground">
            {t("The AI program builder comes with the AI Coach plans. Everything else on this screen works on your plan.")}
          </p>
        </CardContent>
      </Card>
    );
  }

  if (error instanceof ApiError && error.status === 402) {
    return (
      <Card>
        <CardHeader className="shrink-0">
          <CardTitle className="flex items-center gap-2">
            <Sparkles className="h-5 w-5 text-primary" />
            {title}
          </CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col items-center justify-center gap-3 py-10 text-center">
          <Lock className="h-8 w-8 text-muted-foreground" />
          <p className="max-w-xs text-sm text-muted-foreground">{error.message}</p>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card className={cn("flex flex-col overflow-hidden", open && "h-[75vh] max-h-[720px] min-h-0 flex-1")}>
      <CardHeader className="shrink-0">
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          className="flex w-full items-center justify-between gap-2 text-left"
        >
          <CardTitle className="flex items-center gap-2">
            <Sparkles className="h-5 w-5 text-primary" />
            {title}
          </CardTitle>
          {open ? (
            <ChevronUp className="h-4 w-4 shrink-0 text-muted-foreground" />
          ) : (
            <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" />
          )}
        </button>
        {open && (
          <CardDescription>
            {t("Describe what you want, the AI rewrites the program and applies it immediately.")}
          </CardDescription>
        )}
      </CardHeader>
      {open && (
      <CardContent className="flex min-h-0 flex-1 flex-col gap-3">
        <div ref={messageListRef} className="min-h-0 flex-1 space-y-3 overflow-y-auto">
          {isLoading && <div className="h-24 animate-pulse rounded-md bg-surface" />}
          {!isLoading && !messages?.length && (
            <p className="py-8 text-center text-sm text-muted-foreground">
              {t("Tell me what you want to build: your main goal, how many days a week you can train, your experience level, and any equipment limits. I'll ask if I need anything else before building your program.")}
            </p>
          )}
          {messages?.map((m) => (
            <div
              key={m.id}
              className={cn("flex", m.role === "user" ? "justify-end" : "justify-start")}
            >
              <div
                className={cn(
                  "group relative max-w-[85%] rounded-lg px-3 py-2 pr-8 text-sm",
                  m.role === "user"
                    ? "bg-primary text-primary-foreground"
                    : "border border-primary/30 bg-primary/5",
                )}
              >
                <button
                  type="button"
                  onClick={() => handleCopy(m)}
                  aria-label={t("Copy message")}
                  title={t("Copy")}
                  className={cn(
                    "absolute right-0.5 top-0.5 rounded p-2 opacity-70 transition-opacity hover:opacity-100",
                    m.role === "user" ? "text-primary-foreground" : "text-muted-foreground",
                  )}
                >
                  {copiedId === m.id ? (
                    <Check className="h-3.5 w-3.5" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                </button>
                <p className="whitespace-pre-wrap">{m.content}</p>
                <p
                  className={cn(
                    "mt-1 text-[10px]",
                    m.role === "user" ? "text-primary-foreground/70" : "text-muted-foreground",
                  )}
                >
                  {t.date(parseISO(m.createdAt), { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}
                </p>
              </div>
            </div>
          ))}
          {awaitingSince != null && !send.isPending && (
            <div className="flex justify-start">
              <div className="max-w-[85%] rounded-lg border border-primary/30 bg-primary/5 px-3 py-2 text-sm" data-testid="text-ai-still-working">
                <span className="flex items-center gap-1.5 text-muted-foreground">
                  <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
                  {t("Still working on it. Your program will appear here when it's ready.")}
                </span>
              </div>
            </div>
          )}
          {send.isPending && (
            <div className="flex justify-start">
              <div className="w-56 max-w-[85%] rounded-lg border border-primary/30 bg-primary/5 px-3 py-2 text-sm">
                <span className="flex items-center gap-1.5 text-muted-foreground">
                  <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
                  {THINKING_STEPS[thinkingStep]}
                </span>
                <div className="mt-2 h-1 w-full overflow-hidden rounded-full bg-primary/15">
                  <div className="h-full w-1/3 rounded-full bg-primary animate-shimmer" />
                </div>
              </div>
            </div>
          )}
          <div ref={bottomRef} />
        </div>

        {inputFocused && (
          <div className="flex shrink-0 justify-end">
            <button
              type="button"
              onClick={() => textareaRef.current?.blur()}
              className="text-xs font-semibold text-primary"
            >
              {t("Done")}
            </button>
          </div>
        )}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!content.trim() || send.isPending || awaitingSince != null) return;
            send.mutate(undefined);
          }}
          className="flex shrink-0 items-end gap-2 border-t border-border pt-3"
        >
          <Textarea
            ref={textareaRef}
            value={content}
            onChange={(e) => setContent(e.target.value)}
            onFocus={() => setInputFocused(true)}
            onBlur={() => setInputFocused(false)}
            placeholder={t("e.g. Add a 4th day focused on conditioning")}
            className="min-h-[44px] flex-1 resize-none"
            maxLength={2000}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                if (content.trim() && !send.isPending && awaitingSince == null) send.mutate(undefined);
              }
            }}
          />
          <Button type="submit" disabled={send.isPending || awaitingSince != null || !content.trim()}>
            <Send className="h-4 w-4" />
          </Button>
        </form>
      </CardContent>
      )}
    </Card>
  );
}
