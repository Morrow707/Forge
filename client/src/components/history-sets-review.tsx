/* eslint-disable ts-patterns/no-magic-numbers, ts-patterns/no-nested-ternary -- JSX in this repo's own style */
/**
 * "Look over the numbers" (2026-12-31): every set an import read, laid out like the workout log
 * -- a heading per athlete and workout, a line per lift, and Sets, Reps and Weight boxes that are
 * typed over in place. Scott: "make it easy one look over, not 785 buttons they have to press."
 * Nothing is pressed per set: whatever reads on screen is what the one Save keeps. A weight far
 * from the same person's other sets of that lift is pointed out; it is never changed for them.
 */
import { useMemo, useState } from "react";
import { Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { weightsWorthChecking, type ReviewedRow, type RowEdit } from "@shared/coach-history-import";
import { useT } from "@/i18n";

export type SetToReview = {
  exerciseNameAsWritten: string;
  weight: number;
  unit: "lbs" | "kg";
  reps: number;
  sets: number;
  date: string | null;
};

/** How many sets are drawn before "Show all": a two-year export is thousands. */
const SHOWN_AT_FIRST = 150;

/** A workout's rows gathered under each lift's name, in the order the lifts first appear. A line
 *  whose name is typed here stands alone, so typing in one never renames another. */
function liftsOf<R extends { index: number; row: { exerciseNameAsWritten: string } }>(
  rows: R[],
  nameEditable: ReadonlySet<number>,
): Array<{ name: string; named: boolean; rows: R[] }> {
  return [...rows.reduce((m, r) => {
    const named = nameEditable.has(r.index);
    const key = named ? `typed:${r.index}` : `read:${r.row.exerciseNameAsWritten}`;
    return m.set(key, { name: r.row.exerciseNameAsWritten, named, rows: [...(m.get(key)?.rows ?? []), r] });
  }, new Map<string, { name: string; named: boolean; rows: R[] }>()).values()];
}

const numberOrNull = (text: string) => {
  const n = Number(text);
  return text.trim() !== "" && Number.isFinite(n) ? n : null;
};

export function HistorySetsReview<T extends SetToReview>({
  rows,
  edits,
  headingOf,
  whoOf,
  nameEditable,
  onEdit,
  onRemove,
  onAddSet,
  onAddLift,
}: {
  /** The rows that will be saved, as `applyRowEdits` returns them. */
  rows: Array<ReviewedRow<T>>;
  edits: ReadonlyMap<number, RowEdit>;
  /** The heading a row sits under: the athlete, and the workout with its date. */
  headingOf: (row: T) => { who: string | null; workout: string };
  /** What tells two people apart, for the far-from-usual check. */
  whoOf: (row: T) => string;
  /** The lines whose lift name is typed here: ones the reader found no name for, and ones added. */
  nameEditable: ReadonlySet<number>;
  onEdit: (index: number, edit: RowEdit) => void;
  onRemove: (index: number) => void;
  /** One more set of this lift, in this workout, with empty boxes. */
  onAddSet: (like: T) => void;
  /** One more lift in this workout, with its name and boxes empty. */
  onAddLift: (inWorkoutOf: T) => void;
}) {
  const t = useT();
  const [showAll, setShowAll] = useState(false);

  const worthChecking = useMemo(
    () => weightsWorthChecking(rows.filter((r) => r.valid).map((r) => ({
      index: r.index,
      who: whoOf(r.row),
      exerciseNameAsWritten: r.row.exerciseNameAsWritten,
      weight: r.row.weight,
      unit: r.row.unit,
    }))),
    [rows, whoOf],
  );

  // Groups in the order the rows arrive: one per athlete and workout.
  const groups = useMemo(() => {
    const shown = showAll ? rows : rows.slice(0, SHOWN_AT_FIRST);
    return [...shown.reduce((m, r) => {
      const heading = headingOf(r.row);
      const key = `${heading.who ?? ""}\u0000${heading.workout}`;
      const prior = m.get(key);
      return m.set(key, { key, heading, rows: [...(prior?.rows ?? []), r] });
    }, new Map<string, { key: string; heading: { who: string | null; workout: string }; rows: Array<ReviewedRow<T>> }>()).values()];
  }, [rows, showAll, headingOf]);

  if (rows.length === 0) return null;
  const toCheck = rows.filter((r) => worthChecking.has(r.index)).length;
  const notUsable = rows.filter((r) => !r.valid).length;

  const box = (index: number, field: "sets" | "reps" | "weight", shown: number, label: string, wide: boolean, warn: boolean) => {
    const edit = edits.get(index);
    const value = edit && field in edit ? edit[field] : shown;
    return (
      <Input
        type="number"
        inputMode="decimal"
        min={0}
        step={field === "weight" ? "any" : 1}
        aria-label={label}
        className={`h-8 px-1.5 text-center text-sm ${wide ? "w-[4.5rem]" : "w-12"} ${warn ? "border-amber-500" : ""}`}
        value={value ?? ""}
        onChange={(e) => onEdit(index, { ...edit, [field]: numberOrNull(e.target.value) })}
      />
    );
  };

  return (
    <div className="space-y-2">
      <p className="text-sm font-medium">{t("Look over the numbers")}</p>
      <p className="text-xs text-muted-foreground">
        {t("This is what will be saved. Type over anything that was read wrong, or take a line off with the ✕. You don't need to press anything else: Save keeps it as it reads here.")}
      </p>
      {toCheck > 0 && (
        <p className="text-xs text-amber-600">
          {t.plural(toCheck, "{count} weight is far from that lifter's other sets of the same lift. It is outlined; check it against the sheet.", "{count} weights are far from that lifter's other sets of the same lift. They are outlined; check them against the sheet.")}
        </p>
      )}
      {notUsable > 0 && (
        <p className="text-xs text-destructive">
          {t.plural(notUsable, "{count} line still needs a number or a lift name. It is shown in red: fill it in, or it is left out when you save.", "{count} lines still need a number or a lift name. They are shown in red: fill them in, or they are left out when you save.")}
        </p>
      )}
      {groups.map((g) => (
        <div key={g.key} className="rounded-md border border-border p-2">
          <p className="text-sm font-semibold">
            {g.heading.who ? `${g.heading.who} · ` : ""}{g.heading.workout}
          </p>
          {liftsOf(g.rows, nameEditable).map((lift) => (
            <div key={`${lift.name}-${lift.rows[0].index}`} className="mt-2">
              {lift.named ? (
                <Input
                  aria-label={t("Lift name")}
                  placeholder={t("Lift name")}
                  className={`h-8 text-sm ${lift.name.trim() ? "" : "border-destructive"}`}
                  value={lift.name}
                  maxLength={200}
                  onChange={(e) => onEdit(lift.rows[0].index, { ...edits.get(lift.rows[0].index), exerciseNameAsWritten: e.target.value })}
                />
              ) : (
                <p className={`text-sm font-medium ${lift.rows.every((r) => r.valid) ? "" : "text-destructive"}`}>{lift.name}</p>
              )}
              <div className="mt-1 grid grid-cols-[auto_auto_auto_minmax(0,1fr)] items-center gap-x-2 gap-y-1">
                <span className="text-center text-[11px] uppercase text-muted-foreground">{t("Sets")}</span>
                <span className="text-center text-[11px] uppercase text-muted-foreground">{t("Reps")}</span>
                <span className="text-[11px] uppercase text-muted-foreground">{t("Weight")}</span>
                <span />
                {lift.rows.map((r) => {
                  const empty = (field: "sets" | "reps" | "weight") => {
                    const edit = edits.get(r.index);
                    return !r.valid && !!edit && field in edit && !edit[field];
                  };
                  const label = lift.name.trim() || t("this lift");
                  return (
                    <div key={r.index} className="contents">
                      {box(r.index, "sets", r.row.sets, t("Sets for {name}", { name: label }), false, empty("sets"))}
                      {box(r.index, "reps", r.row.reps, t("Reps for {name}", { name: label }), false, empty("reps"))}
                      <span className="flex items-center gap-1">
                        {box(r.index, "weight", r.row.weight, t("Weight for {name}", { name: label }), true, worthChecking.has(r.index) || empty("weight") || (!r.valid && !empty("sets") && !empty("reps") && lift.name.trim() !== ""))}
                        <span className="text-xs text-muted-foreground">{r.row.unit}</span>
                      </span>
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        className="h-7 w-7 justify-self-end"
                        aria-label={t("Take {name} off", { name: label })}
                        onClick={() => onRemove(r.index)}
                      >
                        <X className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  );
                })}
              </div>
              {!lift.named && (
                <Button type="button" variant="ghost" size="sm" className="mt-1 h-7 px-1.5 text-xs text-muted-foreground" onClick={() => onAddSet(lift.rows[lift.rows.length - 1].row)}>
                  <Plus className="mr-1 h-3 w-3" />
                  {t("Add a set")}
                </Button>
              )}
            </div>
          ))}
          <Button type="button" variant="outline" size="sm" className="mt-2 h-8 text-xs" onClick={() => onAddLift(g.rows[g.rows.length - 1].row)}>
            <Plus className="mr-1 h-3 w-3" />
            {t("Add a lift the sheet had")}
          </Button>
        </div>
      ))}
      {rows.length > SHOWN_AT_FIRST && (
        <Button type="button" variant="ghost" size="sm" onClick={() => setShowAll((v) => !v)}>
          {showAll ? t("Show fewer") : t("Show all {count} lines", { count: rows.length })}
        </Button>
      )}
    </div>
  );
}
