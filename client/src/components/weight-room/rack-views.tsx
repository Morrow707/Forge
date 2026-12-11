/* THE WEIGHT ROOM STATION: the rack strip, the block line and the One athlete view (2026-12-10).
 *
 * A port of docs/weight-room-station/mock.html (rackStrip, blockNav, viewRack, addBox). The class
 * names are the mock's; pages/weight-room.css holds its rules. */
import { useEffect, useRef, useState } from "react";
import { ZONE_VERDICT_LABEL, SPEED_DROP_SHARE, speedDropShare, zoneVerdict } from "@shared/velocity-zones";
import {
  COACH_NOTES,
  FEELS,
  nextWeightFromSpeed,
  formatWeight,
  loadedWeight,
  platesFor,
  programmedCount,
  warmupSets,
  type Feel,
  type StationStatus,
} from "@shared/weight-room-station";
import { addGuest, fetchAlternatives, placeAthlete, setAthleteNote, setAthleteStatus, swapLift } from "@/lib/station-api";
import { msg } from "@/i18n";
import { DUMBBELL_PICKS_LBS, NAME_MATCHES_SHOWN, UNIT_SHORT, entryWeight, inUnit, personKey, setText, type RackPerson } from "./station-helpers";
import type { RackEntry, StationCtx } from "./use-rack";

const FEEL_LABEL: Record<Feel, string> = { easy: msg("Easy"), right: msg("Right"), hard: msg("Hard") };
const STATUS_LABEL: Record<StationStatus, string> = { out: msg("Out today"), limited: msg("Limited today") };
const UNITS = ["lbs", "kg"] as const;
const SUPERSET_LETTERS = "AB";
const MS_PER_SECOND = 1000;
const SECONDS_PER_MINUTE = 60;
const TWO_DIGITS = 2;
const PERCENT = 100;
const NOTE_LABEL: Record<(typeof COACH_NOTES)[number], string> = {
  Depth: msg("Depth"),
  "Knees in": msg("Knees in"),
  "Bar speed good": msg("Bar speed good"),
  "Go up next week": msg("Go up next week"),
};

type ViewProps = { ctx: StationCtx; rk: RackEntry };

/* ---------------------------------------------------------------- the rack strip */

export function RackStrip({ ctx }: { ctx: StationCtx }) {
  const { t, state, rack, openRack } = ctx;
  const racks = Array.from({ length: state.practice.rackCount }, (_, i) => i + 1);
  return (
    <div className="racks" role="group" aria-label={t("Racks")}>
      {racks.map((k) => {
        const here = state.people.filter((p) => p.rack === k);
        const done = here.reduce((n, p) => n + Math.min(p.setsDone, p.setsTotal), 0);
        const total = here.reduce((n, p) => n + p.setsTotal, 0);
        const finished = here.length > 0 && here.every((p) => p.setsDone >= p.setsTotal);
        return (
          <button key={k} type="button" aria-pressed={rack === k} className={finished ? "done" : ""} onClick={() => openRack(k)}>
            <b>{t("Rack {n}", { n: k })}</b>
            <span>{t("Block {n} · {done} of {total}", { n: (state.rackBlocks[String(k)] ?? 0) + 1, done, total })}</span>
          </button>
        );
      })}
    </div>
  );
}

/* ---------------------------------------------------------------- the block line */

function blockLine(ctx: StationCtx, rk: RackEntry): string {
  const { t, state } = ctx;
  const n = rk.blockIndex + 1;
  const m = state.blocks.length;
  const next = state.blocks[rk.blockIndex + 1];
  const superset = (rk.block?.lifts.length ?? 0) > 1;
  if (!next) return superset ? t("Block {n} of {m} · superset · last block", { n, m }) : t("Block {n} of {m} · last block", { n, m });
  const names = next.lifts.map((l) => t.exercise(l.name)).join(" + ");
  return superset ? t("Block {n} of {m} · superset · next: {next}", { n, m, next: names }) : t("Block {n} of {m} · next: {next}", { n, m, next: names });
}

function prescriptionLine(ctx: StationCtx, rk: RackEntry): string {
  const { t } = ctx;
  const lift = rk.lift;
  if (!lift) return "";
  const vars = { sets: lift.sets, reps: lift.reps };
  if (rk.kind === "db") return t("{sets} × {reps} · weight is each hand", vars);
  if (rk.kind === "bw") return t("{sets} × {reps} · bodyweight", vars);
  if (rk.kind === "time") return t("{sets} × {reps} · timed", vars);
  return lift.prescribed ? t("{sets} × {reps} at {load}", { ...vars, load: lift.prescribed }) : `${lift.sets} × ${lift.reps}`;
}

export function BlockNav({ ctx, rk, small = false }: ViewProps & { small?: boolean }) {
  const { t, state, rack, doubleTap, say } = ctx;
  const lifts = rk.block?.lifts ?? [];
  const move = async (delta: number) => {
    if (!doubleTap(`block${delta}:${rack}`)) return;
    const to = state.blocks[rk.blockIndex + delta];
    if (!to) return;
    if (await rk.setBlock(delta)) say(t("Rack {rack} is on block {n}: {lift}", { rack, n: to.index + 1, lift: to.lifts.map((l) => t.exercise(l.name)).join(" + ") }));
  };
  return (
    <div className={small ? "blk sm" : "blk"}>
      <button type="button" disabled={rk.blockIndex === 0} onClick={() => void move(-1)}>
        {t("‹ Back")}
        <small>{t("(double tap)")}</small>
      </button>
      <div>
        <span className="eyebrow">{blockLine(ctx, rk)}</span>
        <b>{rk.lift ? t.exercise(rk.lift.name) : t("No lifts on today's program")}</b>
        <span className="bx">{prescriptionLine(ctx, rk)}</span>
      </div>
      {lifts.length > 1 ? (
        <span className="units" role="group" aria-label={t("Lifts in this superset")}>
          {lifts.map((l, i) => (
            <button key={l.exerciseId} type="button" aria-pressed={i === rk.liftAt} onClick={() => rk.setLiftAt(i)}>
              {SUPERSET_LETTERS[i] ?? String(i + 1)} · {t.exercise(l.name)}
            </button>
          ))}
        </span>
      ) : null}
      <button type="button" disabled={rk.blockIndex >= state.blocks.length - 1} onClick={() => void move(1)}>
        {t("Rotate ›")}
        <small>{t("(double tap)")}</small>
      </button>
    </div>
  );
}

function RestClock({ ctx, endsAt }: { ctx: StationCtx; endsAt: number | null }) {
  const { t } = ctx;
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (endsAt == null) return undefined;
    const timer = window.setInterval(() => setNow(Date.now()), MS_PER_SECOND);
    return () => window.clearInterval(timer);
  }, [endsAt]);
  const left = endsAt == null ? null : Math.round((endsAt - now) / MS_PER_SECOND);
  const text = () => {
    if (left == null) return "";
    if (left <= 0) return t("Rest over. Next set.");
    return t("Rest {time}", { time: `${Math.floor(left / SECONDS_PER_MINUTE)}:${String(left % SECONDS_PER_MINUTE).padStart(TWO_DIGITS, "0")}` });
  };
  return <span className="rest">{text()}</span>;
}

export function LiftLine({ ctx, rk }: ViewProps) {
  return (
    <div className="lift">
      <BlockNav ctx={ctx} rk={rk} />
      <RestClock ctx={ctx} endsAt={rk.restEndsAt} />
    </div>
  );
}

/* ---------------------------------------------------------------- the athlete pills */

export function pillLine(ctx: StationCtx, person: RackPerson, sets: number): string {
  const { t } = ctx;
  if (person.status === "out") return t("Out today");
  const where = person.done >= sets ? t("Done") : t("Set {n} of {m}", { n: person.done + 1, m: sets });
  return person.status === "limited" ? t("{line} · limited", { line: where }) : where;
}

function PeoplePills({ ctx, rk }: ViewProps) {
  const sets = rk.lift?.sets ?? 0;
  return (
    <div className="people" role="group" aria-label={ctx.t("Athletes at this rack")}>
      {rk.people.map((p) => (
        <button key={personKey(p)} type="button" aria-pressed={rk.selected != null && personKey(rk.selected) === personKey(p)} onClick={() => rk.select(personKey(p))}>
          <b>{p.name}</b>
          <span>{pillLine(ctx, p, sets)}</span>
          <div className="dots">
            {Array.from({ length: sets }, (_, i) => (
              <i key={i} className={i < p.done ? "on" : ""} />
            ))}
          </div>
        </button>
      ))}
    </div>
  );
}

/* ---------------------------------------------------------------- + Add athlete */

function AddBox({ ctx, rk }: ViewProps) {
  const { t, state, rack, act, say } = ctx;
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [guestName, setGuestName] = useState("");
  if (!open) {
    return (
      <div className="addwrap">
        <button type="button" className="addath" onClick={() => setOpen(true)}>
          {t("+ Add athlete")}
        </button>
      </div>
    );
  }
  const matches = state.people
    .filter((p) => p.rack !== rack && p.name.toLowerCase().startsWith(query.trim().toLowerCase()))
    .sort((a, b) => a.name.localeCompare(b.name))
    .slice(0, NAME_MATCHES_SHOWN);
  const place = async (id: number, name: string, from: number | null) => {
    if (!(await act(() => placeAthlete(id, rack)))) return;
    rk.select(personKey({ id, guest: false }));
    setOpen(false);
    say(from ? t("{name} is at rack {rack}, moved from rack {from}", { name, rack, from }) : t("{name} is at rack {rack}", { name, rack }));
  };
  const addForToday = async () => {
    const name = guestName.trim();
    if (!name) return;
    if (!(await act(() => addGuest(name, rack)))) return;
    setGuestName("");
    setOpen(false);
    say(t("{name} added for today. Their sets can be linked to an account later.", { name }));
  };
  return (
    <div className="panel mb">
      <div className="who">
        <b className="ttl">{t("Who is lifting at rack {rack}?", { rack })}</b>
        <button type="button" className="btn out xs" onClick={() => setOpen(false)}>
          {t("Close")}
        </button>
      </div>
      <input className="addq" autoFocus autoComplete="off" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t("Start typing a first name")} aria-label={t("Find an athlete")} />
      <div className="stack addlist">
        {matches.length === 0 ? <p className="none">{t("Nobody on this team by that name.")}</p> : null}
        {matches.map((p) => (
          <button key={p.id} type="button" onClick={() => void place(p.id, p.name, p.rack)}>
            <b>{p.name}</b>
            <span>{p.rack ? t("now at rack {rack}", { rack: p.rack }) : t("not lifting today")}</span>
          </button>
        ))}
      </div>
      <div className="guestrow">
        <input className="addq" autoComplete="off" value={guestName} onChange={(e) => setGuestName(e.target.value)} placeholder={t("Not in Forge yet? Type a name for today")} aria-label={t("A name for today")} />
        <button type="button" className="btn sec" onClick={() => void addForToday()}>
          {t("Add for today")}
        </button>
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------- the weight */

function BigNumber({ ctx, rk }: ViewProps) {
  const { t } = ctx;
  const [typing, setTyping] = useState<string | null>(null);
  const commit = () => {
    if (typing != null) rk.setWeight(Number(typing));
    setTyping(null);
  };
  const shown = () => {
    if (rk.kind === "time") return t("HOLD");
    if (rk.kind === "bw") return rk.weight ? `+${formatWeight(rk.weight)}` : "BW";
    return formatWeight(rk.weight);
  };
  if (typing != null) {
    return (
      <input
        autoFocus
        inputMode="decimal"
        value={typing}
        aria-label={t("Weight")}
        onFocus={(e) => e.target.select()}
        onChange={(e) => setTyping(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") commit();
          if (e.key === "Escape") setTyping(null);
        }}
      />
    );
  }
  return (
    <button key={rk.bump} type="button" disabled={rk.kind === "time"} aria-label={t("{weight}, tap to type", { weight: shown() })} onClick={() => setTyping(formatWeight(rk.weight))}>
      {shown()}
    </button>
  );
}

function UnitSwitch({ ctx, rk }: ViewProps) {
  return (
    <span className="units" role="group" aria-label={ctx.t("Pounds or kilos")}>
      {UNITS.map((u) => (
        <button key={u} type="button" aria-pressed={rk.entry.unit === u} onClick={() => rk.setUnit(u)}>
          {UNIT_SHORT[u]}
        </button>
      ))}
    </span>
  );
}

function DrawnBar({ rk }: { rk: RackEntry }) {
  const side = (cls: string) => (
    <div className={`side ${cls}`}>
      {rk.entry.plates.map((z, i) => (
        <span key={i} className={`pl h${rk.plates.indexOf(z)}`} />
      ))}
    </div>
  );
  return (
    <div key={rk.bump} className="bar" aria-hidden="true">
      {side("l")}
      <span className="collar" />
      <span className="sleeve" />
      <span className="shaft" />
      <span className="sleeve" />
      <span className="collar" />
      {side("r")}
    </div>
  );
}

function eachLine(ctx: StationCtx, rk: RackEntry): string {
  const { t } = ctx;
  if (rk.kind === "db") return t("Weight in each hand.");
  if (rk.kind === "time") return t("Timed hold. Count the seconds.");
  if (rk.kind === "bw") return t("Bodyweight. Add weight only if they wear it.");
  return rk.entry.plates.length ? t("Each side: {plates}", { plates: rk.entry.plates.map(formatWeight).join(" · ") }) : t("Empty bar");
}

function PlatePad({ ctx, rk }: ViewProps) {
  const { t } = ctx;
  const deload = rk.entry.mode === "deload";
  return (
    <div className="pad">
      <button
        type="button"
        className="sw"
        role="switch"
        aria-checked={deload}
        aria-label={t("Plates load or deload")}
        onClick={() => rk.change((prev) => ({ ...prev, mode: prev.mode === "load" ? "deload" : "load" }))}
      >
        {deload ? t("DELOAD") : t("LOAD")}
      </button>
      {rk.plates.map((z) => {
        const label = formatWeight(z);
        return (
          <button
            key={z}
            type="button"
            className={label.length > "2.5".length ? "chip sm" : "chip"}
            disabled={deload && !rk.entry.plates.includes(z)}
            aria-label={deload ? t("Take off a {plate} on each side", { plate: label }) : t("Add a {plate} on each side", { plate: label })}
            onClick={() => rk.plate(z)}
          >
            {label}
            <small>{deload ? "−" : "+"}</small>
          </button>
        );
      })}
    </div>
  );
}

/** Dumbbells and worn weight: a simple − and +, and for dumbbells the common pairs. */
function HeldPad({ ctx, rk }: ViewProps) {
  const { t } = ctx;
  if (rk.kind === "time") return null;
  const picks = rk.kind === "db" ? DUMBBELL_PICKS_LBS.map((lbs) => inUnit(lbs, "lbs", rk.entry.unit)) : [];
  return (
    <div className="pad">
      <button type="button" className="chip sm" aria-label={t("Less")} onClick={() => rk.setWeight(rk.weight - rk.step)}>
        −{rk.step}
      </button>
      {picks.map((w) => (
        <button key={w} type="button" className="chip" onClick={() => rk.setWeight(w)}>
          {formatWeight(w)}
        </button>
      ))}
      <button type="button" className="chip sm" aria-label={t("More")} onClick={() => rk.setWeight(rk.weight + rk.step)}>
        +{rk.step}
      </button>
    </div>
  );
}

function QuickRow({ ctx, rk }: ViewProps) {
  const { t } = ctx;
  if (rk.kind === "time") return null;
  const target = rk.athleteLift?.target ?? null;
  const last = rk.logged[rk.logged.length - 1];
  return (
    <div className="quick">
      <button type="button" disabled={target == null} onClick={() => target != null && rk.setWeight(target)}>
        {target == null ? t("Target") : t("Target {weight}", { weight: formatWeight(target) })}
      </button>
      <button type="button" disabled={!last} onClick={() => last && rk.setWeight(inUnit(Number(last.weight ?? 0), last.unit ?? rk.entry.unit, rk.entry.unit))}>
        {t("Same as last set")}
      </button>
      <button type="button" onClick={() => rk.setWeight(rk.weight + rk.step)}>
        +{rk.step}
      </button>
      <button type="button" onClick={() => rk.setWeight(rk.weight + rk.step + rk.step)}>
        +{rk.step + rk.step}
      </button>
      {rk.kind === "bar" ? (
        <button type="button" onClick={() => rk.change((prev) => ({ ...prev, plates: [], typed: null, mode: "load" }), true)}>
          {t("Empty bar")}
        </button>
      ) : null}
    </div>
  );
}

/* ---------------------------------------------------------------- who, target, reps, save */

function Meta({ ctx, rk }: ViewProps) {
  const { t } = ctx;
  const count = programmedCount(rk.lift?.reps);
  const lift = rk.athleteLift;
  if (rk.kind === "time") {
    return (
      <span className="meta">
        <b>{t("Target {count} seconds", { count })}</b>
        <br />
        {t("Timed hold")}
      </span>
    );
  }
  if (rk.kind === "bw") {
    return (
      <span className="meta">
        <b>{t("Target {count} reps", { count })}</b>
        <br />
        {t("Bodyweight")}
      </span>
    );
  }
  if (!lift || lift.target == null) {
    return (
      <span className="meta">
        <b>{lift?.max == null ? t("No max yet") : t("Best {max}", { max: formatWeight(lift.max) })}</b>
        <br />
        {lift?.max == null ? t("Their first set starts it") : ""}
      </span>
    );
  }
  return (
    <span className="meta">
      <b>{t("Target {weight} × {reps}", { weight: formatWeight(lift.target), reps: count })}</b>
      <br />
      {lift.last
        ? t("Last time {weight} × {reps} · Best {max}", { weight: formatWeight(lift.last.weight), reps: lift.last.reps, max: formatWeight(lift.max ?? lift.last.weight) })
        : t("Best {max}", { max: formatWeight(lift.max ?? lift.target) })}
    </span>
  );
}

function saveLabel(ctx: StationCtx, rk: RackEntry): string {
  const { t } = ctx;
  if (rk.selected?.status === "out") return t("Out today");
  return rk.full ? t("All sets done") : t("Save · Next");
}

function whyNoSave(ctx: StationCtx, rk: RackEntry): string | null {
  const { t } = ctx;
  if (rk.athleteLift && !rk.athleteLift.onTheirDay) return t("Not on this athlete's program today");
  if (rk.selected?.blocked) return t("Training is locked for this athlete until their documents are on file.");
  return null;
}

function RepsAndSave({ ctx, rk }: ViewProps) {
  const { t, doubleTap, say } = ctx;
  const programmed = programmedCount(rk.lift?.reps);
  const changed = rk.entry.reps !== programmed;
  const blockedLine = whyNoSave(ctx, rk);
  const missedRep = () => {
    if (!doubleTap("missed")) return;
    rk.change((prev) => ({ ...prev, reps: Math.max(0, prev.reps - 1), missed: prev.missed + 1 }));
    say(t("Missed rep marked"));
  };
  return (
    <div className="row">
      <div className="reps">
        <span className="lab">{rk.kind === "time" ? t("Seconds") : t("Reps")}</span>
        <button type="button" aria-label={t("One less rep")} onClick={() => rk.reps(-1)}>
          −
        </button>
        <output>{rk.entry.reps}</output>
        <button type="button" aria-label={t("One more rep")} onClick={() => rk.reps(1)}>
          +
        </button>
        <span className={changed ? "prog chg" : "prog"}>
          {changed && rk.selected ? t("Saving {reps} for {name} only.", { reps: rk.entry.reps, name: rk.selected.name }) : ""}
          {changed && rk.entry.missed ? <br /> : null}
          {rk.entry.missed ? t.plural(rk.entry.missed, "{count} missed rep marked.", "{count} missed reps marked.") : ""}
        </span>
      </div>
      <div className="acts">
        <button type="button" className="miss" onClick={missedRep}>
          {t("Missed rep")}
          <small>{t("(double tap)")}</small>
        </button>
        <FilmButton ctx={ctx} rk={rk} />
        {blockedLine ? <p className="err">{blockedLine}</p> : null}
        {!blockedLine && rk.entry.fixing != null ? (
          <button type="button" className="btn pri big" onClick={() => void rk.doneFixing()}>
            {t("Done fixing")}
          </button>
        ) : null}
        {!blockedLine && rk.entry.fixing == null ? (
          <button type="button" className="btn pri big" disabled={rk.full || rk.cannotSave} onClick={() => void rk.saveNext()}>
            {saveLabel(ctx, rk)}
          </button>
        ) : null}
      </div>
    </div>
  );
}

function FeelRow({ ctx, rk }: ViewProps) {
  const { t, state, act } = ctx;
  const person = rk.selected;
  const notes = person && !person.guest ? (state.people.find((p) => p.id === person.id)?.notes ?? []) : [];
  return (
    <div className="notes">
      <span className="units" role="group" aria-label={t("How hard it felt")}>
        {FEELS.map((f) => (
          <button key={f} type="button" aria-pressed={rk.entry.felt === f} onClick={() => rk.change((prev) => ({ ...prev, felt: prev.felt === f ? null : f }))}>
            {t(FEEL_LABEL[f])}
          </button>
        ))}
      </span>
      {person && !person.guest
        ? COACH_NOTES.map((note) => {
            const on = notes.includes(note);
            return (
              <button key={note} type="button" aria-pressed={on} onClick={() => void act(() => setAthleteNote(person.id, note, !on))}>
                {t(NOTE_LABEL[note])}
              </button>
            );
          })
        : null}
    </div>
  );
}

/** Film this set: opens the device's camera. The clip is sent after the set is saved, and is
 * filed as the athlete's own video. Filming is optional and never holds up a save. */
function FilmButton({ ctx, rk }: ViewProps) {
  const { t } = ctx;
  const input = useRef<HTMLInputElement | null>(null);
  const person = rk.selected;
  if (!person || person.guest || rk.entry.fixing != null) return null;
  return (
    <>
      <input
        ref={input}
        type="file"
        accept="video/*"
        capture="environment"
        hidden
        onChange={(e) => {
          rk.setClip(e.target.files?.[0] ?? null);
          e.target.value = "";
        }}
      />
      <button type="button" className="btn sec big" aria-pressed={rk.clip != null} onClick={() => (rk.clip ? rk.setClip(null) : input.current?.click())}>
        {rk.clip ? t("Clip ready · tap to drop it") : t("Film this set")}
      </button>
    </>
  );
}

/** Out today and Limited today (double tap), and a limited athlete's different lift. */
function StatusRow({ ctx, rk }: ViewProps) {
  const { t, act, say, doubleTap } = ctx;
  const person = rk.selected;
  const exerciseId = rk.lift?.exerciseId ?? null;
  const limited = person?.status === "limited";
  const [alternatives, setAlternatives] = useState<{ exerciseId: number; name: string }[]>([]);
  useEffect(() => {
    if (!limited || exerciseId == null) {
      setAlternatives([]);
      return undefined;
    }
    const state = { live: true };
    const load = async () => {
      try {
        const found = await fetchAlternatives(exerciseId);
        if (state.live) setAlternatives(found);
      } catch {
        // No connection: the lifts to swap to show when it is back.
      }
    };
    void load();
    return () => {
      state.live = false;
    };
  }, [limited, exerciseId]);
  if (!person || person.guest) return null;
  const toggle = async (status: StationStatus) => {
    if (!doubleTap(`${person.id}:${status}`)) return;
    const next = person.status === status ? null : status;
    if (!(await act(() => setAthleteStatus(person.id, next)))) return;
    const marked = status === "out" ? t("{name} marked out today", { name: person.name }) : t("{name} marked limited today", { name: person.name });
    say(next ? marked : t("{name} is back in", { name: person.name }));
  };
  const doing = rk.athleteLift?.doing.exerciseId;
  return (
    <>
      <div className="flag">
        {(["out", "limited"] as const).map((s) => (
          <button key={s} type="button" aria-pressed={person.status === s} onClick={() => void toggle(s)}>
            {t(STATUS_LABEL[s])}
          </button>
        ))}
      </div>
      {limited && exerciseId != null ? (
        <div className="flag sub">
          <small>{t("Different lift for today:")}</small>
          {alternatives.map((alt) => (
            <button key={alt.exerciseId} type="button" aria-pressed={doing === alt.exerciseId} onClick={() => void act(() => swapLift(person.id, exerciseId, doing === alt.exerciseId ? null : alt.exerciseId))}>
              {t.exercise(alt.name)}
            </button>
          ))}
        </div>
      ) : null}
    </>
  );
}

/* ---------------------------------------------------------------- the side panels */

function TodayLog({ ctx, rk }: ViewProps) {
  const { t } = ctx;
  const programmed = programmedCount(rk.lift?.reps);
  const person = rk.selected;
  if (!person) return null;
  return (
    <div className="panel">
      <h3>{t("{name} today", { name: person.name })}</h3>
      <ul className="log">
        {rk.logged.map((s) => {
          const count = programmedCount(s.reps);
          const line = (
            <>
              <span>{t("Set {n}", { n: s.setNumber })}</span>
              <b>
                {setText(s, rk.kind)}
                {count !== programmed ? <small className="prog chg"> {t("of {count}", { count: programmed })}</small> : null}
                {s.missedReps ? <small className="prog chg"> · {t("{count} missed", { count: s.missedReps })}</small> : null}
                {s.felt ? <small className="prog"> · {t(FEEL_LABEL[s.felt]).toLowerCase()}</small> : null}
                {s.fromPhone ? <small className="prog"> · {t("from a phone")}</small> : null}
                {s.filmed ? <span className="tag"> {t("filmed")}</span> : null}
                {s.best ? <span className="tag best"> {t("new best")}</span> : null}
              </b>
            </>
          );
          if (s.filmed) {
            return (
              <li key={s.setNumber}>
                {line}
              </li>
            );
          }
          return (
            <li key={s.setNumber} className={rk.entry.fixing === s.setNumber ? "btnli ed" : "btnli"}>
              <button type="button" className="set" aria-label={t("Fix set {n}", { n: s.setNumber })} onClick={() => rk.fix(s.setNumber)}>
                {line}
              </button>
            </li>
          );
        })}
        {!rk.full && rk.entry.fixing == null ? (
          <li className="next">
            <span>{t("Set {n}", { n: rk.setNumber })}</span>
            <span>{t("now")}</span>
          </li>
        ) : null}
      </ul>
    </div>
  );
}

/** Bar speed at the rack, numbers only: what a bar sensor the school owns read for each set today,
 * against the speed zone the coach set for this athlete on this lift. No camera number shows here. */
function BarSpeed({ ctx, rk }: ViewProps) {
  const { t } = ctx;
  const lift = rk.athleteLift;
  const read = rk.logged.filter((s) => s.speedMps != null);
  if (!lift || read.length === 0) return null;
  const zone = lift.zone;
  const first = read[0].speedMps;
  const last = read[read.length - 1];
  const next = nextWeightFromSpeed(Number(last.weight ?? 0), last.speedMps, zone, last.unit ?? rk.entry.unit);
  const DECIMALS = 2;
  return (
    <div className="panel">
      <h3>{t("Bar speed")}</h3>
      <ul className="log">
        {read.map((s) => {
          const speed = s.speedMps ?? 0;
          const drop = s === read[0] ? null : speedDropShare(first, speed);
          const slowed = drop != null && drop > SPEED_DROP_SHARE;
          return (
            <li key={s.setNumber}>
              <span>{t("Set {n}", { n: s.setNumber })}</span>
              <span>
                {t("{speed} m/s", { speed: speed.toFixed(DECIMALS) })}
                {zone ? <small className="prog"> · {t(ZONE_VERDICT_LABEL[zoneVerdict(speed, zone)])}</small> : null}
                {slowed ? <small className="prog chg"> · {t("slowed {percent}%", { percent: Math.round((drop ?? 0) * PERCENT) })}</small> : null}
              </span>
            </li>
          );
        })}
      </ul>
      {zone ? (
        <p className="each">{t("Zone {low} to {high} m/s", { low: zone.lowMps.toFixed(DECIMALS), high: zone.highMps.toFixed(DECIMALS) })}</p>
      ) : (
        <p className="each">{t("No speed zone set for this lift.")}</p>
      )}
      {next != null && rk.kind === "bar" ? (
        <div className="quick">
          <button type="button" onClick={() => rk.setWeight(inUnit(next, last.unit ?? rk.entry.unit, rk.entry.unit))}>
            {t("Next set from speed: {weight}", { weight: formatWeight(next) })}
          </button>
        </div>
      ) : null}
      <p className="each">{t("From the bar sensor.")}</p>
    </div>
  );
}

function WarmUp({ ctx, rk }: ViewProps) {
  const { t } = ctx;
  if (rk.kind !== "bar") return null;
  const sets = warmupSets(rk.weight, rk.bar.weight, rk.entry.unit);
  if (sets.length === 0) return null;
  return (
    <div className="panel">
      <h3>{t("Warm-up to {weight}", { weight: formatWeight(rk.weight) })}</h3>
      <ul className="log">
        {sets.map((s) => {
          const plates = platesFor(s.weight, rk.bar.weight, rk.plates);
          return (
            <li key={s.weight}>
              <span>
                {formatWeight(loadedWeight(rk.bar.weight, plates))} × {s.reps}
              </span>
              <span>{plates.length ? plates.map(formatWeight).join(" · ") : t("bar only")}</span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function WhoIsLeft({ ctx, rk }: ViewProps) {
  const { t, rack } = ctx;
  const sets = rk.lift?.sets ?? 0;
  return (
    <div className="panel">
      <h3>{t("Who is left at rack {rack}", { rack })}</h3>
      <div className="left">
        {rk.people.map((p) => (
          <span key={personKey(p)} className={p.done >= sets ? "ok" : ""}>
            {p.status === "out" ? t("{name} out", { name: p.name }) : `${p.name} ${Math.min(p.done, sets)}/${sets}`}
          </span>
        ))}
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------- One athlete */

function nameNotes(ctx: StationCtx, rk: RackEntry) {
  const { t } = ctx;
  const lift = rk.athleteLift;
  const swapped = lift && lift.doing.exerciseId !== lift.exerciseId;
  return (
    <>
      {swapped ? <small className="prog chg inl"> {t("doing {lift} today", { lift: t.exercise(lift.doing.name) })}</small> : null}
      {rk.entry.fixing != null ? <small className="prog chg inl"> {t("fixing set {n} · saves as you change it", { n: rk.entry.fixing })}</small> : null}
    </>
  );
}

export function OneAthleteView({ ctx, rk }: ViewProps) {
  const { t, rack } = ctx;
  const person = rk.selected;
  const panelClass = ["panel", "split", rk.entry.mode === "deload" ? "deload" : "", rk.bump > 0 ? "fx" : ""].filter(Boolean).join(" ");
  return (
    <main className="gut rk-main">
      <RackStrip ctx={ctx} />
      <LiftLine ctx={ctx} rk={rk} />
      <PeoplePills ctx={ctx} rk={rk} />
      <AddBox ctx={ctx} rk={rk} />
      {person && rk.lift ? (
        <div className="work">
          <section className={panelClass}>
            <div className="who">
              <span className="name">
                {person.name}
                {nameNotes(ctx, rk)}
              </span>
              <Meta ctx={ctx} rk={rk} />
            </div>
            <div className="pcol">
              <div className="total">
                <BigNumber ctx={ctx} rk={rk} />
                <UnitSwitch ctx={ctx} rk={rk} />
              </div>
              {rk.kind === "bar" ? <DrawnBar rk={rk} /> : null}
              <p className="each">{eachLine(ctx, rk)}</p>
              {rk.kind === "bar" ? (
                <div className="bars">
                  {t("Bar")}
                  {rk.bars.map((b) => (
                    <button key={b.id} type="button" aria-pressed={rk.bar.id === b.id} onClick={() => rk.setBar(b.id)}>
                      {b.label}
                    </button>
                  ))}
                </div>
              ) : null}
              {rk.kind === "bar" ? <PlatePad ctx={ctx} rk={rk} /> : <HeldPad ctx={ctx} rk={rk} />}
              <QuickRow ctx={ctx} rk={rk} />
            </div>
            <div className="pcol pb">
              <RepsAndSave ctx={ctx} rk={rk} />
              <FeelRow ctx={ctx} rk={rk} />
              <StatusRow ctx={ctx} rk={rk} />
            </div>
          </section>
          <aside className="side">
            <TodayLog ctx={ctx} rk={rk} />
            <BarSpeed ctx={ctx} rk={rk} />
            <WarmUp ctx={ctx} rk={rk} />
            <WhoIsLeft ctx={ctx} rk={rk} />
          </aside>
        </div>
      ) : (
        <p className="none">{rk.lift ? t("Nobody is lifting at rack {rack}", { rack }) : t("No lifts on today's program")}</p>
      )}
    </main>
  );
}

/** The weight a non-bar or bar entry shows in the larger views. */
export const shownWeight = (rk: RackEntry) => entryWeight(rk.entry, rk.kind);
