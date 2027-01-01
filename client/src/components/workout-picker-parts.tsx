import { useMemo, useState, type ReactNode } from "react";
import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { format, parseISO } from "date-fns";
import { ArrowLeftRight, Ban, GripVertical, Lock, LockOpen, Minus, PlayCircle, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { ExerciseVideoPlayer } from "@/components/exercise-video-player";
import { cn } from "@/lib/utils";
import { useT } from "@/i18n";
import type { LastLift } from "@/lib/workout-picker-api";
import { startingWeightFor } from "@shared/workout-picker-start-weight";
import { SPORTS } from "@shared/exercise-taxonomy";
import {
  ALL_PICKER_EQUIPMENT,
  PICKER_AREAS,
  PICKER_PARTS,
  PICKER_STYLES,
  PICKER_EQUIPMENT,
  PICKER_GOALS,
  PICKER_LEVELS,
  PICKER_LEVEL_NAME,
  PICKER_MINUTES,
  PICKER_PRESETS,
  PICKER_REST_STEP,
  PICKER_SKIPS,
  clampRest,
  clampSets,
  type PickerChoices,
  type PickerItem,
  type PreparedExercise,
} from "@shared/workout-picker";

/** The pieces the Workout Picker's page is drawn from: the choice chips, one exercise row, and the
 * list a swap or an added exercise is chosen from. No rule lives here; see shared/workout-picker.ts. */

export function Chip({ on, onClick, children, testId }: { on: boolean; onClick: () => void; children: ReactNode; testId?: string }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      data-testid={testId}
      className={cn(
        "rounded-full border px-3 py-1.5 text-sm transition-colors",
        on ? "border-primary bg-primary text-primary-foreground" : "border-border bg-surface text-foreground hover:bg-muted",
      )}
    >
      {children}
    </button>
  );
}

function ChoiceRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="space-y-1.5">
      <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{label}</p>
      <div className="flex flex-wrap gap-1.5">{children}</div>
    </div>
  );
}

const sameSet = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((x) => b.includes(x));
const toggled = <T,>(list: readonly T[], v: T): T[] => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

/** Body area and time: the two things asked on every visit. */
export function SessionChoices({ c, onChange }: { c: PickerChoices; onChange: (patch: Partial<PickerChoices>) => void }) {
  const t = useT();
  return (
    <div className="space-y-3">
      <ChoiceRow label={t("Body area")}>
        {PICKER_AREAS.map((a) => (
          <Chip key={a.id} on={c.area === a.id} onClick={() => onChange({ area: a.id })} testId={`picker-area-${a.id}`}>
            {t(a.label)}
          </Chip>
        ))}
      </ChoiceRow>
      <ChoiceRow label={t("Build")}>
        {PICKER_PARTS.map((p) => (
          <Chip key={p.id} on={(c.part ?? "all") === p.id} onClick={() => onChange({ part: p.id })} testId={`picker-part-${p.id}`}>
            {t(p.label)}
          </Chip>
        ))}
      </ChoiceRow>
      <ChoiceRow label={t("Time")}>
        {PICKER_MINUTES.map((m) => (
          <Chip key={m} on={c.minutes === m} onClick={() => onChange({ minutes: m })} testId={`picker-minutes-${m}`}>
            {t("{minutes} min", { minutes: m })}
          </Chip>
        ))}
      </ChoiceRow>
    </div>
  );
}

/** Level, goal, equipment and what to leave out: kept from one visit to the next. */
export function SetupChoices({ c, onChange }: { c: PickerChoices; onChange: (patch: Partial<PickerChoices>) => void }) {
  const t = useT();
  const equipOrBodyweight = (next: PickerChoices["equip"]) => (next.length > 0 ? next : (["bodyweight"] as PickerChoices["equip"]));
  return (
    <div className="space-y-3">
      <ChoiceRow label={t("Experience")}>
        {PICKER_LEVELS.map((l) => (
          <Chip key={l.id} on={c.level === l.id} onClick={() => onChange({ level: l.id })} testId={`picker-level-${l.id}`}>
            {t(l.label)}
          </Chip>
        ))}
      </ChoiceRow>
      <ChoiceRow label={t("Goal")}>
        {PICKER_GOALS.map((g) => (
          <Chip key={g.id} on={c.goal === g.id} onClick={() => onChange({ goal: g.id })} testId={`picker-goal-${g.id}`}>
            {t(g.label)}
          </Chip>
        ))}
      </ChoiceRow>
      <ChoiceRow label={t("Equipment")}>
        {PICKER_PRESETS.map((p) => (
          <Chip key={p.id} on={sameSet(c.equip, p.equip)} onClick={() => onChange({ equip: p.equip })} testId={`picker-preset-${p.id}`}>
            {t(p.label)}
          </Chip>
        ))}
      </ChoiceRow>
      <div className="flex flex-wrap gap-1.5">
        {PICKER_EQUIPMENT.map((e) => (
          <Chip key={e.id} on={c.equip.includes(e.id)} onClick={() => onChange({ equip: equipOrBodyweight(toggled(c.equip, e.id)) })} testId={`picker-equip-${e.id}`}>
            {t(e.label)}
          </Chip>
        ))}
      </div>
      <ChoiceRow label={t("Style")}>
        {PICKER_STYLES.map((st) => (
          <Chip key={st.id} on={(c.style ?? "sets") === st.id} onClick={() => onChange({ style: st.id })} testId={`picker-style-${st.id}`}>
            {t(st.label)}
          </Chip>
        ))}
      </ChoiceRow>
      <div className="flex flex-wrap items-center gap-2">
        <label className="flex items-center gap-2 text-sm">
          {t("Sport")}
          <select className="h-8 rounded-md border border-input bg-background px-2 text-sm" value={c.sport ?? ""} onChange={(ev) => onChange({ sport: ev.target.value })} data-testid="picker-sport">
            <option value="">{t("Any")}</option>
            {SPORTS.map((sp) => (
              <option key={sp} value={sp}>
                {t(sp)}
              </option>
            ))}
          </select>
        </label>
        <label className="flex items-center gap-2 text-sm">
          {t("Build around")}
          <Input className="h-8 w-36" value={c.focus ?? ""} placeholder={t("squat, bench...")} onChange={(ev) => onChange({ focus: ev.target.value })} data-testid="picker-focus" />
        </label>
      </div>
      <ChoiceRow label={t("Leave out")}>
        {PICKER_SKIPS.map((s) => (
          <Chip key={s.id} on={c.skip.includes(s.id)} onClick={() => onChange({ skip: toggled(c.skip, s.id) })} testId={`picker-skip-${s.id}`}>
            {t(s.label)}
          </Chip>
        ))}
        {c.avoid.map((w) => (
          <Chip key={w} on onClick={() => onChange({ avoid: c.avoid.filter((x) => x !== w) })}>
            {t("No {word}", { word: w })} ×
          </Chip>
        ))}
      </ChoiceRow>
      {(c.never ?? []).length > 0 ? (
        <ChoiceRow label={t("Never show")}>
          {(c.never ?? []).map((base) => (
            <Chip key={base} on onClick={() => onChange({ never: (c.never ?? []).filter((x) => x !== base) })}>
              {base} ×
            </Chip>
          ))}
        </ChoiceRow>
      ) : null}
    </div>
  );
}

/** The kept choices in one line, for a visit after the first. */
export function setupSummary(c: PickerChoices, t: ReturnType<typeof useT>): string {
  const everything = ALL_PICKER_EQUIPMENT.every((id) => c.equip.includes(id));
  const equipment = everything ? t("Full gym") : PICKER_EQUIPMENT.filter((e) => c.equip.includes(e.id)).map((e) => t(e.label)).join(", ");
  const goal = PICKER_GOALS.find((g) => g.id === c.goal)?.label ?? "";
  const left = c.skip.length + c.avoid.length;
  const leftOut = left > 0 ? ` · ${t("{count} left out", { count: left })}` : "";
  return `${t(PICKER_LEVEL_NAME[c.level])} · ${t(goal)} · ${equipment}${leftOut}`;
}

const SHORT_DATE = "MMM d";

function LastTime({ last, reps, lighter }: { last: LastLift | undefined; reps: string; lighter: boolean }) {
  const t = useT();
  if (!last) return null;
  const when = format(parseISO(last.date), SHORT_DATE);
  const lastReps = last.reps ? ` × ${last.reps}` : "";
  const start = startingWeightFor(last, reps, lighter);
  return (
    <div className="text-xs text-muted-foreground" data-testid="picker-last-time">
      <p>{t("Last time: {lift} on {date}", { lift: `${last.weight} ${last.unit ?? ""}${lastReps}`.trim(), date: when })}</p>
      {start ? <p className="text-foreground">{t("Suggested start: {lift}", { lift: `${start.weight} ${start.unit}`.trim() })}</p> : null}
    </div>
  );
}

function Stepper({ value, label, onLess, onMore }: { value: string; label: string; onLess: () => void; onMore: () => void }) {
  const t = useT();
  return (
    <div className="flex items-center gap-1">
      <Button type="button" variant="outline" size="icon" className="h-7 w-7" onClick={onLess} aria-label={t("Less: {what}", { what: label })}>
        <Minus className="h-3.5 w-3.5" />
      </Button>
      <span className="min-w-[2.25rem] text-center text-sm tabular-nums">{value}</span>
      <Button type="button" variant="outline" size="icon" className="h-7 w-7" onClick={onMore} aria-label={t("More: {what}", { what: label })}>
        <Plus className="h-3.5 w-3.5" />
      </Button>
    </div>
  );
}

export type ItemActions = {
  change: (key: number, patch: Partial<PickerItem>) => void;
  remove: (key: number) => void;
  swap: (item: PickerItem) => void;
  watch: (e: PreparedExercise) => void;
  /** Takes the exercise out now and keeps it from being picked again. */
  never: (item: PickerItem) => void;
};

/** One exercise: drag handle, name, what it is for, sets, reps and rest to change, and its buttons. */
export function ItemRow({ item, last, lighter, actions }: { item: PickerItem; last: LastLift | undefined; lighter: boolean; actions: ItemActions }) {
  const t = useT();
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: item.key });
  const isWarmUp = item.role === "warm";
  const LockIcon = item.locked ? Lock : LockOpen;
  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={cn("rounded-lg border bg-card p-2.5", isDragging && "opacity-60 shadow-lg", item.locked && "border-primary")}
      data-testid="picker-item"
    >
      <div className="flex items-start gap-2">
        <button type="button" className="mt-0.5 cursor-grab touch-none text-muted-foreground" aria-label={t("Drag to reorder {name}", { name: t.exercise(item.e.name) })} {...attributes} {...listeners}>
          <GripVertical className="h-5 w-5" />
        </button>
        <div className="min-w-0 flex-1">
          <p className="font-medium leading-snug" data-testid="picker-item-name">
            {t.exercise(item.e.name)}
          </p>
          <p className="text-xs text-muted-foreground">
            {[t(item.slot), t(item.e.m), t(item.e.eq)].join(" · ")}
          </p>
          {item.notes.map((n) => (
            <p key={n} className="text-xs font-medium text-primary">
              {n.split(". ").map((part) => t(part)).join(". ")}
            </p>
          ))}
          <LastTime last={last} reps={item.reps} lighter={lighter} />
        </div>
        <div className="flex shrink-0 items-center">
          {item.e.video ? (
            <Button type="button" variant="ghost" size="icon" className="h-8 w-8" onClick={() => actions.watch(item.e)} aria-label={t("Watch {name}", { name: t.exercise(item.e.name) })}>
              <PlayCircle className="h-4 w-4" />
            </Button>
          ) : null}
          <Button type="button" variant="ghost" size="icon" className="h-8 w-8" onClick={() => actions.change(item.key, { locked: !item.locked })} aria-pressed={item.locked} aria-label={item.locked ? t("Unlock {name}", { name: t.exercise(item.e.name) }) : t("Lock {name} so Shuffle keeps it", { name: t.exercise(item.e.name) })}>
            <LockIcon className="h-4 w-4" />
          </Button>
          <Button type="button" variant="ghost" size="icon" className="h-8 w-8" onClick={() => actions.swap(item)} aria-label={t("Swap {name}", { name: t.exercise(item.e.name) })} data-testid="picker-swap">
            <ArrowLeftRight className="h-4 w-4" />
          </Button>
          <Button type="button" variant="ghost" size="icon" className="h-8 w-8" onClick={() => actions.remove(item.key)} aria-label={t("Remove {name}", { name: t.exercise(item.e.name) })}>
            <Trash2 className="h-4 w-4" />
          </Button>
          <Button type="button" variant="ghost" size="icon" className="h-8 w-8" onClick={() => actions.never(item)} aria-label={t("Never show {name} again", { name: t.exercise(item.e.name) })} data-testid="picker-never">
            <Ban className="h-4 w-4" />
          </Button>
        </div>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-2">
        {isWarmUp ? null : (
          <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
            {t("Sets")}
            <Stepper value={String(item.sets)} label={t("Sets")} onLess={() => actions.change(item.key, { sets: clampSets(item.sets - 1) })} onMore={() => actions.change(item.key, { sets: clampSets(item.sets + 1) })} />
          </label>
        )}
        <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
          {t("Reps")}
          <Input className="h-7 w-24 px-2 text-sm" value={item.reps} onChange={(ev) => actions.change(item.key, { reps: ev.target.value })} aria-label={t("Reps for {name}", { name: t.exercise(item.e.name) })} />
        </label>
        {isWarmUp ? null : (
          <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
            {t("Rest")}
            <Stepper value={t("{seconds} s", { seconds: item.rest })} label={t("Rest")} onLess={() => actions.change(item.key, { rest: clampRest(item.rest - PICKER_REST_STEP) })} onMore={() => actions.change(item.key, { rest: clampRest(item.rest + PICKER_REST_STEP) })} />
          </label>
        )}
      </div>
    </li>
  );
}

export type PickOption = { e: PreparedExercise; fit: string; note: string };
const SEARCH_FROM = 8;
const MOST_SHOWN = 200;

/** The list a swap or an added exercise is chosen from. */
export function OptionsDialog({ open, title, description, options, onPick, onClose }: { open: boolean; title: string; description: string; options: PickOption[]; onPick: (x: PickOption) => void; onClose: () => void }) {
  const t = useT();
  const [q, setQ] = useState("");
  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return options.filter((x) => needle.length === 0 || x.e.name.toLowerCase().includes(needle) || x.e.m.toLowerCase().includes(needle)).slice(0, MOST_SHOWN);
  }, [options, q]);
  return (
    <Dialog open={open} onOpenChange={(next) => (next ? undefined : onClose())}>
      <DialogContent className="flex max-h-[85dvh] flex-col">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        {options.length > SEARCH_FROM ? <Input value={q} onChange={(ev) => setQ(ev.target.value)} placeholder={t("Search")} aria-label={t("Search")} /> : null}
        <div className="min-h-0 flex-1 space-y-1 overflow-y-auto">
          {shown.length === 0 ? <p className="py-6 text-center text-sm text-muted-foreground">{t("Nothing else in the library fits this equipment and level here.")}</p> : null}
          {shown.map((x) => (
            <button key={x.e.id} type="button" onClick={() => onPick(x)} className="w-full rounded-md border px-3 py-2 text-left hover:bg-muted" data-testid="picker-option">
              <span className="block font-medium">{t.exercise(x.e.name)}</span>
              <span className="block text-xs text-muted-foreground">
                {[t(x.e.m), t(x.e.eq), t(PICKER_LEVEL_NAME[x.e.level]), x.fit === "ok" ? "" : t(x.fit)].filter((s) => s.length > 0).join(" · ")}
              </span>
            </button>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** The exercise's demo video, played in place. */
export function WatchDialog({ exercise, onClose }: { exercise: PreparedExercise | null; onClose: () => void }) {
  const t = useT();
  return (
    <Dialog open={exercise !== null} onOpenChange={(next) => (next ? undefined : onClose())}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{exercise ? t.exercise(exercise.name) : ""}</DialogTitle>
          <DialogDescription>{t("How the exercise is done.")}</DialogDescription>
        </DialogHeader>
        {exercise ? <ExerciseVideoPlayer url={exercise.video} name={exercise.name} /> : null}
      </DialogContent>
    </Dialog>
  );
}
