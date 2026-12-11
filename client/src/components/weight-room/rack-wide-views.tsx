/* THE WEIGHT ROOM STATION: Big view and Whole rack (2026-12-10).
 *
 * Ports of the mock's viewBig and viewAll. Both read and save the same sets as One athlete. */
import { useState } from "react";
import { formatWeight, programmedCount, type LiftKind, type StationAthleteLift, type StationLift, type StationSetInput } from "@shared/weight-room-station";
import { MAX_REPS, MAX_SECONDS, SECONDS_STEP, STEP, UNIT_SHORT, clamp, inUnit, nextSetNumber, personKey, type RackPerson } from "./station-helpers";
import { BlockNav, LiftLine, RackStrip } from "./rack-views";
import type { RackEntry, StationCtx } from "./use-rack";

type ViewProps = { ctx: StationCtx; rk: RackEntry };

/* ---------------------------------------------------------------- Big view */

function bigCount(ctx: StationCtx, person: RackPerson, sets: number): string {
  if (person.status === "out") return ctx.t("Out");
  return `${Math.min(person.done, sets)} / ${sets}`;
}

function bigNumber(ctx: StationCtx, rk: RackEntry): string {
  if (rk.kind === "time") return ctx.t("HOLD");
  if (rk.kind === "bw" && !rk.weight) return "BW";
  return formatWeight(rk.weight);
}

function bigSide(ctx: StationCtx, rk: RackEntry): string {
  const { t } = ctx;
  if (rk.kind === "db") return t("each hand");
  if (rk.kind === "bw") return t("bodyweight");
  if (rk.kind === "time") return t("timed");
  return rk.entry.plates.length ? t("Each side: {plates}", { plates: rk.entry.plates.map(formatWeight).join(" · ") }) : t("Empty bar");
}

export function BigView({ ctx, rk }: ViewProps) {
  const { t, rack } = ctx;
  const person = rk.selected;
  const sets = rk.lift?.sets ?? 0;
  if (!person || !rk.lift) {
    return (
      <main className="gut">
        <RackStrip ctx={ctx} />
        <p className="none">{rk.lift ? t("Nobody is lifting at rack {rack}", { rack }) : t("No lifts on today's program")}</p>
      </main>
    );
  }
  const where = rk.full ? t("Rack {rack} · done", { rack }) : t("Rack {rack} · Set {n} of {m}", { rack, n: Math.min(person.done + 1, sets), m: sets });
  return (
    <main className="gut">
      <RackStrip ctx={ctx} />
      <div className="bigv">
        <BlockNav ctx={ctx} rk={rk} small />
        <div className="bpeople people" role="group" aria-label={t("Athletes at this rack")}>
          {rk.people.map((p) => (
            <button key={personKey(p)} type="button" aria-pressed={personKey(p) === personKey(person)} className={p.done >= sets ? "done" : ""} onClick={() => rk.select(personKey(p))}>
              <b>{p.name}</b>
              <span className="cnt">{bigCount(ctx, p, sets)}</span>
            </button>
          ))}
        </div>
        <div className="bnav">
          <button type="button" aria-label={t("Previous athlete")} onClick={() => rk.stepAthlete(-1)}>
            ‹
          </button>
          <div>
            <p className="eyebrow">{where}</p>
            <div className="bname">{person.name}</div>
          </div>
          <button type="button" aria-label={t("Next athlete")} onClick={() => rk.stepAthlete(1)}>
            ›
          </button>
        </div>
        <div className="bweight">
          <button type="button" disabled={rk.kind === "time"} aria-label={t("Less weight")} onClick={() => rk.setWeight(rk.weight - rk.step)}>
            −
          </button>
          <div>
            <span className="bnum">{bigNumber(ctx, rk)}</span>
            <span className="bunit">{UNIT_SHORT[rk.entry.unit]}</span>
          </div>
          <button type="button" disabled={rk.kind === "time"} aria-label={t("More weight")} onClick={() => rk.setWeight(rk.weight + rk.step)}>
            +
          </button>
        </div>
        <p className="bside">{bigSide(ctx, rk)}</p>
        <div className="breps">
          <button type="button" aria-label={t("One less rep")} onClick={() => rk.reps(-1)}>
            −
          </button>
          <div>
            <span className="bnum sm">{rk.entry.reps}</span>
            <span className="bunit">{rk.kind === "time" ? t("seconds") : t("reps")}</span>
          </div>
          <button type="button" aria-label={t("One more rep")} onClick={() => rk.reps(1)}>
            +
          </button>
        </div>
        <button type="button" className="btn pri big bsave" disabled={rk.full || rk.cannotSave} onClick={() => void rk.saveNext()}>
          {rk.full ? t("Done") : t("Save · Next")}
        </button>
      </div>
    </main>
  );
}

/* ---------------------------------------------------------------- Whole rack */

type Draft = { weight: number; count: number };

function liftOf(ctx: StationCtx, person: RackPerson, lift: StationLift): StationAthleteLift | undefined {
  if (person.guest || ctx.detail?.rack !== ctx.rack) return undefined;
  return ctx.detail.athletes.find((a) => a.id === person.id)?.lifts.find((l) => l.exerciseId === lift.exerciseId);
}

function openingDraft(rk: RackEntry, mine: StationAthleteLift | undefined, programmed: number): Draft {
  const unit = rk.entry.unit;
  const last = mine?.logged[mine.logged.length - 1];
  if (last) return { weight: inUnit(Number(last.weight ?? 0) || 0, last.unit ?? unit, unit), count: programmed };
  return { weight: mine?.target == null ? 0 : inUnit(mine.target, mine.unit, unit), count: programmed };
}

function rowInput(kind: LiftKind, lift: StationLift, draft: Draft, setNumber: number, unit: StationSetInput["unit"]): StationSetInput {
  const noWeight = kind === "time" || (kind === "bw" && draft.weight === 0);
  return { exerciseId: lift.exerciseId, setNumber, reps: kind === "time" ? `${draft.count}s` : String(draft.count), weight: noWeight ? null : formatWeight(draft.weight), unit };
}

export function WholeRackView({ ctx, rk }: ViewProps) {
  const { t, rack, saveQuiet, say, refresh } = ctx;
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [saving, setSaving] = useState(false);
  const lift = rk.lift;
  if (!lift) {
    return (
      <main className="gut">
        <RackStrip ctx={ctx} />
        <p className="none">{t("No lifts on today's program")}</p>
      </main>
    );
  }
  const unit = rk.entry.unit;
  const step = STEP[unit];
  const timed = rk.kind === "time";
  const programmed = programmedCount(lift.reps);
  const active = rk.people.filter((p) => p.status !== "out");
  const setNo = active.length ? Math.min(...active.map((p) => p.done)) + 1 : 1;
  const over = active.length === 0 || setNo > lift.sets;
  // A draft is kept per athlete, lift and unit, so a new block or a unit change opens afresh.
  const keyOf = (p: RackPerson) => `${personKey(p)}:${lift.exerciseId}:${unit}`;
  const draftOf = (p: RackPerson): Draft => drafts[keyOf(p)] ?? openingDraft(rk, liftOf(ctx, p, lift), programmed);
  const edit = (p: RackPerson, next: (d: Draft) => Draft) => setDrafts((prev) => ({ ...prev, [keyOf(p)]: next(draftOf(p)) }));
  const everyoneToTarget = () =>
    setDrafts((prev) => ({
      ...prev,
      ...Object.fromEntries(
        active.map((p) => {
          const mine = liftOf(ctx, p, lift);
          return [keyOf(p), { weight: mine?.target == null ? 0 : inUnit(mine.target, mine.unit, unit), count: programmed }];
        }),
      ),
    }));
  const saveAll = async () => {
    setSaving(true);
    const due = active.filter((p) => p.done < lift.sets && !p.blocked && liftOf(ctx, p, lift)?.onTheirDay !== false);
    await due.reduce<Promise<void>>(async (before, p) => {
      await before;
      const mine = liftOf(ctx, p, lift);
      await saveQuiet(p, rowInput(rk.kind, lift, draftOf(p), mine ? nextSetNumber(mine.logged) : p.done + 1, unit));
    }, Promise.resolve());
    await refresh();
    setSaving(false);
    say(t("Saved rack {rack}", { rack }));
  };
  const targetText = (p: RackPerson) => {
    const mine = liftOf(ctx, p, lift);
    if (timed) return `${programmed}s`;
    return mine?.target == null ? `× ${programmed}` : `${formatWeight(inUnit(mine.target, mine.unit, unit))} × ${programmed}`;
  };
  return (
    <main className="gut">
      <RackStrip ctx={ctx} />
      <LiftLine ctx={ctx} rk={rk} />
      <section className="panel">
        <div className="who">
          <span className="name">{over ? t("Rack {n}", { n: rack }) : t("Rack {rack} · Set {n}", { rack, n: setNo })}</span>
        </div>
        <div className="scroll">
          <table>
            <thead>
              <tr>
                <th>{t("Athlete")}</th>
                <th>{t("Target")}</th>
                <th>{t("Weight ({unit})", { unit: UNIT_SHORT[unit] })}</th>
                <th>{timed ? t("Seconds") : t("Reps")}</th>
                <th>{t("Logged")}</th>
              </tr>
            </thead>
            <tbody>
              {active.map((p) => {
                const draft = draftOf(p);
                return (
                  <tr key={personKey(p)}>
                    <td className="nm">{p.name}</td>
                    <td>{targetText(p)}</td>
                    <td>
                      <span className="step">
                        <button type="button" disabled={timed} aria-label={t("Less")} onClick={() => edit(p, (d) => ({ ...d, weight: Math.max(0, d.weight - step) }))}>
                          −{step}
                        </button>
                        <output>{timed ? "" : formatWeight(draft.weight)}</output>
                        <button type="button" disabled={timed} aria-label={t("More")} onClick={() => edit(p, (d) => ({ ...d, weight: d.weight + step }))}>
                          +{step}
                        </button>
                      </span>
                    </td>
                    <td>
                      <span className="step">
                        <button type="button" aria-label={t("One less rep")} onClick={() => edit(p, (d) => ({ ...d, count: clamp(d.count - (timed ? SECONDS_STEP : 1), 1, timed ? MAX_SECONDS : MAX_REPS) }))}>
                          −
                        </button>
                        <output className="narrow">{draft.count}</output>
                        <button type="button" aria-label={t("One more rep")} onClick={() => edit(p, (d) => ({ ...d, count: clamp(d.count + (timed ? SECONDS_STEP : 1), 1, timed ? MAX_SECONDS : MAX_REPS) }))}>
                          +
                        </button>
                      </span>
                    </td>
                    <td>{t("{done} of {total}", { done: Math.min(p.done, lift.sets), total: lift.sets })}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="row">
          <button type="button" className="btn sec" disabled={timed} onClick={everyoneToTarget}>
            {t("Set everyone to target")}
          </button>
          <button type="button" className="btn pri big" disabled={over || saving} onClick={() => void saveAll()}>
            {over ? t("Rack finished") : t("Save set {n} for the rack", { n: setNo })}
          </button>
        </div>
      </section>
    </main>
  );
}
