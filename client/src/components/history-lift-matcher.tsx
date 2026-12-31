/* eslint-disable ts-patterns/no-magic-numbers, ts-patterns/no-nested-ternary -- JSX in this repo's own style */
/**
 * "Match each lift to Forge's library": the step both history imports share, the athlete's own
 * (lift-history-import-dialog.tsx) and the coach's for the roster (coach-history-import-dialog.tsx).
 * A clear match is taken; otherwise Forge's best guess is picked and marked for checking, and a
 * lift with no guess at all keeps its own name.
 */
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import type { ImportMatch, LibraryExercise } from "@shared/program-import";
import { searchExercises } from "@shared/exercise-search";
import { useT } from "@/i18n";

/** What was chosen for one lift as the file named it. */
export type LiftChoice = { kind: "exercise"; id: number; name: string } | { kind: "own_name" } | { kind: "leave_out" };

export type LiftToMatch = { nameAsWritten: string; setCount: number; match: ImportMatch };

export function initialLiftChoices(exercises: readonly LiftToMatch[]): Map<string, LiftChoice> {
  return new Map(exercises.map((e) => {
    const pick = e.match.status === "matched" ? e.match.exercise : e.match.suggestions[0];
    return [e.nameAsWritten, pick ? { kind: "exercise", id: pick.id, name: pick.name } : { kind: "own_name" }];
  }));
}

export function HistoryLiftMatcher({
  exercises,
  library,
  choices,
  onChoose,
}: {
  exercises: readonly LiftToMatch[];
  /** The library the server matched against, so the search finds the same exercises. */
  library: LibraryExercise[];
  choices: Map<string, LiftChoice>;
  onChoose: (nameAsWritten: string, choice: LiftChoice) => void;
}) {
  const t = useT();
  // The lift whose library search is open, and what is typed in it.
  const [picking, setPicking] = useState<string | null>(null);
  const [query, setQuery] = useState("");

  return (
    <div className="space-y-2">
      <p className="text-sm font-medium">{t("Match each lift to Forge's library")}</p>
      {exercises.map((e) => {
        const choice = choices.get(e.nameAsWritten) ?? { kind: "own_name" as const };
        const suggestions = e.match.status === "flagged" ? e.match.suggestions : [e.match.exercise];
        const value = choice.kind === "exercise" ? `id:${choice.id}` : choice.kind;
        const listed = choice.kind === "exercise" && !suggestions.some((s) => s.id === choice.id)
          ? [...suggestions, { id: choice.id, name: choice.name }]
          : suggestions;
        return (
          <div key={e.nameAsWritten} className="rounded-md border border-border p-2">
            <div className="flex items-center justify-between gap-2">
              <p className="text-sm font-medium">{e.nameAsWritten}</p>
              <Badge variant="outline">{t.plural(e.setCount, "{count} set", "{count} sets")}</Badge>
            </div>
            <select
              aria-label={t("Match for {name}", { name: e.nameAsWritten })}
              className="mt-2 h-9 w-full rounded-md border border-border bg-background px-2 text-sm"
              value={value}
              onChange={(ev) => {
                const v = ev.target.value;
                if (v === "search") {
                  setQuery(e.nameAsWritten);
                  return setPicking(e.nameAsWritten);
                }
                const ex = listed.find((s) => `id:${s.id}` === v);
                const next: LiftChoice = ex ? { kind: "exercise", id: ex.id, name: ex.name } : v === "leave_out" ? { kind: "leave_out" } : { kind: "own_name" };
                onChoose(e.nameAsWritten, next);
              }}
            >
              {listed.map((s) => (
                <option key={s.id} value={`id:${s.id}`}>{t.exercise(s.name)}</option>
              ))}
              <option value="search">{t("Search the library…")}</option>
              <option value="own_name">{t("Keep its own name")}</option>
              <option value="leave_out">{t("Leave it out")}</option>
            </select>
            {e.match.status === "flagged" && choice.kind === "exercise" && (
              <p className="mt-1 text-xs text-muted-foreground">{t("Forge's best guess. Check it's the same lift.")}</p>
            )}
            {picking === e.nameAsWritten && (
              <div className="mt-2 space-y-1">
                <Input
                  autoFocus
                  aria-label={t("Search the library…")}
                  placeholder={t("Search the library…")}
                  value={query}
                  onChange={(ev) => setQuery(ev.target.value)}
                />
                {searchExercises(library, query).slice(0, 8).map((ex) => (
                  <Button
                    key={ex.id}
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="w-full justify-start"
                    onClick={() => {
                      onChoose(e.nameAsWritten, { kind: "exercise", id: ex.id, name: ex.name });
                      setPicking(null);
                    }}
                  >
                    {t.exercise(ex.name)}
                  </Button>
                ))}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
