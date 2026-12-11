/* THE WEIGHT ROOM STATION: the coach's three screens (2026-12-10).
 *
 * Ports of the mock's viewRacks, viewRoam (with its code panel) and viewSum. They show only on a
 * device the coach started the practice from, and they use the coach's own signed-in session
 * (the /api/coach/weight-room routes), not the rack token. */
import { Suspense, lazy, useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CODE_PREFIX_LENGTH, MAX_RACKS, programmedCount, type StationGuest, type StationLift, type StationUnit } from "@shared/weight-room-station";
import { apiRequest, getJson } from "@/lib/queryClient";
import { placeAthlete } from "@/lib/station-api";
import { MAX_REPS, MAX_SECONDS, NAME_MATCHES_SHOWN, PERCENT, SECONDS_STEP, STATE_POLL_MS, clamp } from "./station-helpers";
import type { StationCtx } from "./use-rack";

const QrSquare = lazy(async () => {
  const mod = await import("qrcode.react");
  return { default: mod.QRCodeSVG };
});

const MAX_SETS = 12;
const NAME_MAX = 30;
const LABEL_MAX = 40;
const JERSEY_MAX = 4;

/** Strongest first, by best on the day's first barbell lift; an athlete with no best goes last, by name. */
const strongestFirst = <P extends { name: string; best: number | null }>(people: readonly P[]): P[] =>
  [...people].sort((a, b) => (b.best ?? -1) - (a.best ?? -1) || a.name.localeCompare(b.name));
// Anything that is not a letter. Matches the "4" in "C4L"; leaves "CAL" alone.
// https://regex101.com/?regex=%5B%5EA-Za-z%5D&flags=g&testString=C4L
const NOT_A_LETTER = /[^A-Za-z]/g;

export type PracticeSummary = {
  code: string;
  teamName: string;
  date: string;
  ended: boolean;
  lifted: number;
  setsLogged: number;
  notLogged: string[];
  out: string[];
  limited: string[];
  newBests: { athleteId: number; exerciseId: number; setNumber: number; name: string; lift: string; weight: string | null; reps: string | null; unit: StationUnit; fromPhone: boolean }[];
  coachNotes: { name: string; notes: string[] }[];
  wentUnder: { name: string; lift: string; today: number; last: number }[];
  guests: StationGuest[];
};

type StationDevice = { id: number; kind: string; label: string | null; rack: number | null; lastSeenAt: string | null; lastSavedAt: string | null };

const practiceUrl = (ctx: StationCtx, rest: string) => `/api/coach/weight-room/practices/${ctx.state.practice.id}/${rest}`;
const teamUrl = (ctx: StationCtx, rest: string) => `/api/coach/weight-room/teams/${ctx.state.practice.teamId}/${rest}`;

/** Runs one of the coach's own changes; a refusal is said in the server's words. */
function useCoachAct(ctx: StationCtx) {
  const { t, say, refresh } = ctx;
  return async (method: "POST", url: string, body?: unknown): Promise<unknown> => {
    try {
      const response = await apiRequest(method, url, body);
      const payload: unknown = await response.json();
      await refresh();
      return payload ?? true;
    } catch (err) {
      say(err instanceof Error && err.message ? t(err.message) : t("That could not be saved."));
      return null;
    }
  };
}

/* ---------------------------------------------------------------- Set the racks */

export function SetRacksView({ ctx }: { ctx: StationCtx }) {
  const { t, state, act, say } = ctx;
  const coach = useCoachAct(ctx);
  const [moving, setMoving] = useState<number | null>(null);
  const mover = state.people.find((p) => p.id === moving) ?? null;
  const [jersey, setJersey] = useState("");
  useEffect(() => setJersey(mover?.jersey ?? ""), [mover?.id, mover?.jersey]);
  const saveJersey = async () => {
    if (!mover || jersey.trim() === (mover.jersey ?? "")) return;
    if (await coach("POST", teamUrl(ctx, "jersey"), { athleteId: mover.id, number: jersey.trim() || null })) say(t("Jersey number saved"));
  };
  const places: (number | null)[] = [...Array.from({ length: state.practice.rackCount }, (_, i) => i + 1), null];
  const moveTo = async (rack: number | null) => {
    if (!mover) return;
    if (!(await act(() => placeAthlete(mover.id, rack)))) return;
    setMoving(null);
    say(rack ? t("{name} moved to rack {rack}", { name: mover.name, rack }) : t("{name} is not lifting today", { name: mover.name }));
  };
  return (
    <main className="gut">
      <div className="lift">
        <div>
          <h2>{t("Set the racks")}</h2>
        </div>
        <span className="rest">{mover ? t("Moving {name}: tap a rack.", { name: mover.name }) : t("Tap an athlete, then tap where they go.")}</span>
      </div>
      {state.bestLift ? <p className="eyebrow">{t("Strongest first · best {lift}", { lift: t.exercise(state.bestLift) })}</p> : null}
      {mover ? (
        <div className="guestrow">
          <label htmlFor="wr-jersey" className="lbl">
            {t("Jersey number for {name}", { name: mover.name })}
          </label>
          <input id="wr-jersey" className="addq flat" inputMode="numeric" maxLength={JERSEY_MAX} autoComplete="off" value={jersey} onChange={(e) => setJersey(e.target.value)} onBlur={() => void saveJersey()} />
        </div>
      ) : null}
      <div className="grid6">
        {places.map((rack) => {
          const here = strongestFirst(state.people.filter((p) => p.rack === rack));
          return (
            // The whole rack is the target while an athlete is picked up, as on the approved mock.
            <section key={rack ?? 0} className="panel" onClick={mover && mover.rack !== rack ? () => void moveTo(rack) : undefined}>
              <div className="who">
                <b className="ttl">{rack ? t("Rack {n}", { n: rack }) : t("Not lifting today")}</b>
                {mover && mover.rack !== rack ? (
                  <button
                    type="button"
                    className="mini"
                    onClick={(e) => {
                      e.stopPropagation();
                      void moveTo(rack);
                    }}
                  >
                    {t("Move here")}
                  </button>
                ) : (
                  <span className="meta">{here.length}</span>
                )}
              </div>
              <div className="stack">
                {here.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    aria-pressed={moving === p.id}
                    onClick={(e) => {
                      // Picking a different athlete is not a move onto this rack.
                      e.stopPropagation();
                      setMoving(moving === p.id ? null : p.id);
                    }}
                  >
                    <b>{p.name}</b>
                    <span>
                      {p.best != null ? t("{weight} lb", { weight: p.best }) : ""}
                      {p.best != null && p.status ? " · " : ""}
                      {p.status ? (p.status === "out" ? t("out") : t("limited")) : ""}
                    </span>
                  </button>
                ))}
                {here.length === 0 ? <p className="none">{t("Empty")}</p> : null}
              </div>
            </section>
          );
        })}
      </div>
    </main>
  );
}

/* ---------------------------------------------------------------- Coach's phone */

function CodePanel({ ctx }: { ctx: StationCtx }) {
  const { t, state, say } = ctx;
  const coach = useCoachAct(ctx);
  const [prefixNow, digits = ""] = state.practice.code.split("-");
  const [prefix, setPrefix] = useState(prefixNow);
  const [name, setName] = useState(state.practice.teamName);
  useEffect(() => setPrefix(prefixNow), [prefixNow]);
  useEffect(() => setName(state.practice.teamName), [state.practice.teamName]);
  const typePrefix = async (text: string) => {
    const letters = text.replace(NOT_A_LETTER, "").toUpperCase().slice(0, CODE_PREFIX_LENGTH);
    setPrefix(letters);
    if (letters.length === CODE_PREFIX_LENGTH && letters !== prefixNow) await coach("POST", teamUrl(ctx, "station-settings"), { codePrefix: letters });
  };
  const saveName = async () => {
    const typed = name.trim();
    if (typed && typed !== state.practice.teamName) await coach("POST", teamUrl(ctx, "station-settings"), { stationName: typed });
  };
  const newNumbers = async () => {
    if (await coach("POST", practiceUrl(ctx, "new-code"))) say(t("New numbers. The old code no longer works."));
  };
  const setRacks = (count: number) => coach("POST", teamUrl(ctx, "station-settings"), { rackCount: clamp(count, 1, MAX_RACKS) });
  const link = `${window.location.origin}/weight-room?code=${state.practice.code}`;
  return (
    <div className="today">
      <div className="panel">
      <label htmlFor="wr-team-name" className="lbl">
        {t("Name across the top of the station")}
      </label>
      <input id="wr-team-name" className="addq flat" maxLength={NAME_MAX} autoComplete="off" value={name} onChange={(e) => setName(e.target.value)} onBlur={() => void saveName()} />
      <div>{state.practice.ended ? t("Practice ended. The code is closed.") : t("Code for this practice")}</div>
      <div className="coderow">
        <div className="code">
          <input
            className="pfx"
            maxLength={CODE_PREFIX_LENGTH}
            autoCapitalize="characters"
            autoComplete="off"
            spellCheck={false}
            aria-label={t("Your three letters, tap to change")}
            value={prefix}
            onChange={(e) => void typePrefix(e.target.value)}
          />
          -{digits}
        </div>
        <div className="qr" aria-label={t("QR code for this practice")}>
          <Suspense fallback={null}>
            <QrSquare value={link} />
          </Suspense>
        </div>
      </div>
      <div>
        <button type="button" className="btn out sm" disabled={state.practice.ended} onClick={() => void newNumbers()}>
          {t("New numbers")}
        </button>
      </div>
      <div className="rackcount">
        <span className="lbl">{t("Racks")}</span>
        <span className="step sm">
          <button type="button" aria-label={t("Less")} onClick={() => void setRacks(state.practice.rackCount - 1)}>
            −
          </button>
          <output>{state.practice.rackCount}</output>
          <button type="button" aria-label={t("More")} onClick={() => void setRacks(state.practice.rackCount + 1)}>
            +
          </button>
        </span>
      </div>
      </div>
    </div>
  );
}

function rackShare(ctx: StationCtx, rack: number): number {
  const active = ctx.state.people.filter((p) => p.rack === rack && p.status !== "out");
  const total = active.reduce((n, p) => n + p.setsTotal, 0);
  return total === 0 ? 1 : active.reduce((n, p) => n + Math.min(p.setsDone, p.setsTotal), 0) / total;
}

function RackProgress({ ctx, onJump }: { ctx: StationCtx; onJump: (rack: number) => void }) {
  const { t, state } = ctx;
  const racks = Array.from({ length: state.practice.rackCount }, (_, i) => i + 1);
  const shares = racks.map((k) => rackShare(ctx, k));
  const lowest = Math.min(...shares);
  const progressText = (share: number, behind: boolean) => {
    const percent = Math.round(share * PERCENT);
    if (percent === PERCENT) return t("Done");
    return behind ? t("Behind · {percent}%", { percent }) : `${percent}%`;
  };
  return (
    <>
      {racks.map((k, i) => {
        const behind = shares[i] === lowest && lowest < 1;
        const block = state.blocks[state.rackBlocks[String(k)] ?? 0];
        const lifts = block ? block.lifts.map((l) => t.exercise(l.name)).join(" + ") : "";
        return (
          <button key={k} type="button" className="rk" onClick={() => onJump(k)}>
            <div className="who">
              <b>{lifts ? t("Rack {n} · {lift}", { n: k, lift: lifts }) : t("Rack {n}", { n: k })}</b>
              <span className={behind ? "pr" : "meta"}>{progressText(shares[i], behind)}</span>
            </div>
            <div className="meter">
              <i style={{ width: `${Math.round(shares[i] * PERCENT)}%` }} />
            </div>
            <span className="names">
              {state.people
                .filter((p) => p.rack === k)
                .map((p) => (p.status ? `${p.name} (${(p.status === "out" ? t("out") : t("limited"))})` : p.name))
                .join(", ")}
            </span>
          </button>
        );
      })}
    </>
  );
}

function DayChanges({ ctx }: { ctx: StationCtx }) {
  const { t, state, say } = ctx;
  const coach = useCoachAct(ctx);
  const change = async (lift: StationLift, body: { sets?: number; reps?: string }) => {
    if (await coach("POST", practiceUrl(ctx, "day-changes"), { exerciseId: lift.exerciseId, ...body })) {
      say(t("Every rack now shows {lift} {sets} × {reps}", { lift: t.exercise(lift.name), sets: body.sets ?? lift.sets, reps: body.reps ?? lift.reps }));
    }
  };
  const repsAfter = (lift: StationLift, delta: number) => {
    const timed = lift.kind === "time";
    const next = clamp(programmedCount(lift.reps) + (timed ? SECONDS_STEP : 1) * delta, 1, timed ? MAX_SECONDS : MAX_REPS);
    return timed ? `${next}s` : String(next);
  };
  return (
    <div className="panel">
      <h3 className="eyebrow hd">{t("Change today for every rack")}</h3>
      <ul className="list">
        {state.blocks.flatMap((block) =>
          block.lifts.map((lift) => (
            <li key={lift.exerciseId} className="wrap">
              <span>
                {block.index + 1} · {t.exercise(lift.name)}
              </span>
              <span>
                <span className="step sm">
                  <button type="button" aria-label={t("Less")} onClick={() => void change(lift, { sets: clamp(lift.sets - 1, 1, MAX_SETS) })}>
                    −
                  </button>
                  <output>{lift.sets}</output>
                  <button type="button" aria-label={t("More")} onClick={() => void change(lift, { sets: clamp(lift.sets + 1, 1, MAX_SETS) })}>
                    +
                  </button>
                </span>
                {" × "}
                <span className="step sm">
                  <button type="button" aria-label={t("Less")} onClick={() => void change(lift, { reps: repsAfter(lift, -1) })}>
                    −
                  </button>
                  <output>{lift.reps}</output>
                  <button type="button" aria-label={t("More")} onClick={() => void change(lift, { reps: repsAfter(lift, 1) })}>
                    +
                  </button>
                </span>
              </span>
            </li>
          )),
        )}
      </ul>
    </div>
  );
}

function deviceName(ctx: StationCtx, device: StationDevice): string {
  const { t } = ctx;
  if (device.label) return device.label;
  if (device.kind === "phone") return device.rack ? t("Rack {n} phone", { n: device.rack }) : t("Phone");
  return device.rack ? t("Rack {n} tablet", { n: device.rack }) : t("Tablet");
}

function Tablets({ ctx }: { ctx: StationCtx }) {
  const { t, say } = ctx;
  const coach = useCoachAct(ctx);
  const client = useQueryClient();
  const url = practiceUrl(ctx, "devices");
  const devices = useQuery<StationDevice[]>({ queryKey: [url], queryFn: () => getJson(url), refetchInterval: STATE_POLL_MS });
  const [open, setOpen] = useState<number | null>(null);
  const [label, setLabel] = useState("");
  const change = async (device: StationDevice, body: { label?: string; off?: boolean }) => {
    if (!(await coach("POST", practiceUrl(ctx, `devices/${device.id}`), body))) return;
    await client.invalidateQueries({ queryKey: [url] });
    setOpen(null);
    if (body.off) say(t("{name} is switched off", { name: deviceName(ctx, device) }));
  };
  const rows = devices.data ?? [];
  return (
    <div className="panel">
      <h3 className="eyebrow hd">{t("Tablets joined today")}</h3>
      {devices.isError ? <p className="none">{t("The tablets could not be read. They show when the connection is back.")}</p> : null}
      {!devices.isError && rows.length === 0 ? <p className="none">{t("None yet.")}</p> : null}
      <ul className="list">
        {rows.map((device) => (
          <li key={device.id} className="dev">
            <button
              type="button"
              onClick={() => {
                setOpen(open === device.id ? null : device.id);
                setLabel(device.label ?? "");
              }}
            >
              <span>{deviceName(ctx, device)}</span>
              <span>{device.lastSavedAt ? t("saved {when}", { when: t.relative(device.lastSavedAt) }) : t("nothing saved yet")}</span>
            </button>
            {open === device.id ? (
              <div className="acts">
                <input className="addq flat" maxLength={LABEL_MAX} value={label} onChange={(e) => setLabel(e.target.value)} placeholder={t("A name for this tablet")} aria-label={t("A name for this tablet")} />
                <button type="button" className="btn sec sm" onClick={() => void change(device, { label: label.trim() })}>
                  {t("Rename")}
                </button>
                <button type="button" className="btn out sm" onClick={() => void change(device, { off: true })}>
                  {t("Switch off")}
                </button>
              </div>
            ) : null}
          </li>
        ))}
      </ul>
    </div>
  );
}

export function CoachPhoneView({ ctx, onJump, onEnded }: { ctx: StationCtx; onJump: (rack: number) => void; onEnded: (summary: PracticeSummary) => void }) {
  const { t, state, doubleTap, say } = ctx;
  const coach = useCoachAct(ctx);
  const flagged = state.people.filter((p) => p.status);
  const end = async () => {
    if (!doubleTap("end-practice")) return;
    const summary = await coach("POST", practiceUrl(ctx, "end"));
    if (!summary) return;
    say(t("Practice ended. The code is closed."));
    onEnded(summary as PracticeSummary);
  };
  return (
    <main className="gut">
      <div className="phone">
        <div className="who flat">
          <div>
            <p className="eyebrow">{t("Head coach")}</p>
            <h2>{t("Every rack")}</h2>
          </div>
          <button type="button" className="miss" disabled={state.practice.ended} onClick={() => void end()}>
            {t("End practice")}
            <small>{t("(double tap)")}</small>
          </button>
        </div>
        <CodePanel ctx={ctx} />
        <RackProgress ctx={ctx} onJump={onJump} />
        <DayChanges ctx={ctx} />
        <Tablets ctx={ctx} />
        <div className="panel">
          <h3 className="eyebrow hd">{t("Out or limited today")}</h3>
          {flagged.length === 0 ? <p className="none">{t("Nobody.")}</p> : null}
          <ul className="list">
            {flagged.map((p) => (
              <li key={p.id}>
                <span>{p.rack ? t("{name} · Rack {rack}", { name: p.name, rack: p.rack }) : p.name}</span>
                <span>{(p.status === "out" ? t("out") : t("limited"))}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </main>
  );
}

/* ---------------------------------------------------------------- After practice */

function NameList({ ctx, rows }: { ctx: StationCtx; rows: { key: string; left: string; right: string }[] }) {
  if (rows.length === 0) return <p className="none">{ctx.t("Nobody yet.")}</p>;
  return (
    <ul className="list">
      {rows.map((row) => (
        <li key={row.key}>
          <span>{row.left}</span>
          <span>{row.right}</span>
        </li>
      ))}
    </ul>
  );
}

function WalkUps({ ctx, guests, onLinked }: { ctx: StationCtx; guests: StationGuest[]; onLinked: () => void }) {
  const { t, state, say } = ctx;
  const coach = useCoachAct(ctx);
  const linkTo = async (guest: StationGuest, athleteId: number) => {
    const athlete = state.people.find((p) => p.id === athleteId);
    if (!athlete) return;
    if (!(await coach("POST", practiceUrl(ctx, `guests/${guest.id}/link`), { athleteId }))) return;
    say(t("{guest} is {name}. Their sets are on {name}'s day.", { guest: guest.name, name: athlete.name }));
    onLinked();
  };
  return (
    <div className="panel">
      <h3 className="eyebrow hd">{t("Walk-up names")}</h3>
      {guests.length === 0 ? <p className="none">{t("Nobody yet.")}</p> : null}
      <ul className="list">
        {guests.map((guest) => (
          <li key={guest.id} className="wrap">
            <span>
              {guest.name} · {t.plural(guest.setsDone, "{count} set", "{count} sets")}
            </span>
            <select aria-label={t("Who {guest} is", { guest: guest.name })} value="" onChange={(e) => void linkTo(guest, Number(e.target.value))}>
              <option value="">{t("This is…")}</option>
              {[...state.people]
                .sort((a, b) => a.name.localeCompare(b.name))
                .map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
            </select>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function AfterPracticeView({ ctx, ended }: { ctx: StationCtx; ended: PracticeSummary | null }) {
  const { t, state, say } = ctx;
  const coach = useCoachAct(ctx);
  const url = practiceUrl(ctx, "summary");
  const query = useQuery<PracticeSummary>({ queryKey: [url], queryFn: () => getJson(url), refetchInterval: STATE_POLL_MS });
  const summary = query.data ?? ended;
  if (!summary) {
    return (
      <main className="gut">
        <p className="none">{query.isError ? t("The summary could not be read. It shows when the connection is back.") : t("Loading the summary")}</p>
      </main>
    );
  }
  const flagged = [...summary.out.map((name) => ({ name, status: t("out today") })), ...summary.limited.map((name) => ({ name, status: t("limited") }))];
  const undoBest = async (best: PracticeSummary["newBests"][number]) => {
    if (!(await coach("POST", practiceUrl(ctx, "bests/undo"), { athleteId: best.athleteId, exerciseId: best.exerciseId, setNumber: best.setNumber }))) return;
    say(t("{name}'s best was taken back. The set stays as logged.", { name: best.name }));
    await query.refetch();
  };
  const more = summary.notLogged.length - NAME_MATCHES_SHOWN;
  return (
    <main className="gut">
      <div className="lift">
        <div>
          <h2>{t("After practice")}</h2>
          <p>{summary.ended ? t("{date} · practice ended, code closed", { date: t.date(summary.date, { month: "short", day: "numeric" }) }) : t.date(summary.date, { month: "short", day: "numeric" })}</p>
        </div>
      </div>
      <div className="sum">
        <div className="panel">
          <b>{summary.lifted}</b>
          <span>{t("of {total} lifted", { total: state.people.length })}</span>
        </div>
        <div className="panel">
          <b>{summary.setsLogged}</b>
          <span>{t("sets logged")}</span>
        </div>
        <div className="panel">
          <b>{summary.newBests.length}</b>
          <span>{t("new bests")}</span>
        </div>
        <div className="panel">
          <b>{summary.notLogged.length}</b>
          <span>{t("not logged yet")}</span>
        </div>
      </div>
      <div className="two">
        <div className="panel">
          <h3 className="eyebrow hd">{t("New bests · maxes updated by themselves")}</h3>
          {summary.newBests.length === 0 ? <p className="none">{t("Nobody yet.")}</p> : null}
          <ul className="list">
            {summary.newBests.map((best) => (
              <li key={`${best.athleteId}:${best.exerciseId}:${best.setNumber}`} className="wrap">
                <span>{best.name}</span>
                <span>
                  {`${t.exercise(best.lift)} ${best.weight ?? ""}${best.unit === "kg" ? " kg" : ""} × ${best.reps ?? ""}`}
                  {best.fromPhone ? ` · ${t("from a phone")} ` : " "}
                  {best.fromPhone ? (
                    <button type="button" className="mini" onClick={() => void undoBest(best)}>
                      {t("Undo")}
                    </button>
                  ) : null}
                </span>
              </li>
            ))}
          </ul>
        </div>
        <div className="panel">
          <h3 className="eyebrow hd">{t("Went under last time")}</h3>
          <NameList
            ctx={ctx}
            rows={summary.wentUnder.map((row, i) => ({
              key: `${row.name}:${row.lift}:${i}`,
              left: `${row.name} · ${t.exercise(row.lift)}`,
              right: t("{today}, last time {last}", { today: row.today, last: row.last }),
            }))}
          />
        </div>
        <div className="panel">
          <h3 className="eyebrow hd">{t("Not logged yet")}</h3>
          <NameList ctx={ctx} rows={summary.notLogged.slice(0, NAME_MATCHES_SHOWN).map((name, i) => ({ key: `${name}:${i}`, left: name, right: "" }))} />
          {more > 0 ? <p className="none more">{t("and {count} more", { count: more })}</p> : null}
        </div>
        <div className="panel">
          <h3 className="eyebrow hd">{t("Out or limited today")}</h3>
          <NameList ctx={ctx} rows={flagged.map((row, i) => ({ key: `${row.name}:${i}`, left: row.name, right: row.status }))} />
        </div>
        <div className="panel">
          <h3 className="eyebrow hd">{t("Coach notes")}</h3>
          <NameList ctx={ctx} rows={(summary.coachNotes ?? []).map((row) => ({ key: row.name, left: row.name, right: row.notes.map((note) => t(note)).join(", ") }))} />
        </div>
        <WalkUps ctx={ctx} guests={summary.guests} onLinked={() => void query.refetch()} />
      </div>
    </main>
  );
}
