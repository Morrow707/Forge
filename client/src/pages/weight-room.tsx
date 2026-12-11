/* THE WEIGHT ROOM STATION (2026-12-10): the public page at /weight-room.
 *
 * A faithful port of docs/weight-room-station/mock.html, wired to the station's own API
 * (lib/station-api.ts). Nobody is signed in on a rack tablet: the page holds a token it was given
 * for typing the practice code. Scott's decisions, including which on-screen notices were removed
 * and must not come back, are in docs/weight-room-station/README.md.
 *
 * No AppShell on purpose: this is a rack screen, not a page of the app. */
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useLocation, useSearch } from "wouter";
import { toast as appToast } from "sonner";
import { parseCode, type StationRackDetail, type StationSetInput, type StationState } from "@shared/weight-room-station";
import {
  StationApiError,
  StationOfflineError,
  cachedRack,
  cachedState,
  fetchRack,
  fetchState,
  flushWaitingSets,
  joinStation,
  leaveStation,
  saveSet,
  setDeviceRack,
  stationToken,
  waitingSets,
  type WaitingSet,
} from "@/lib/station-api";
import { translate, useT, type T } from "@/i18n";
import { useWakeLock } from "@/hooks/use-wake-lock";
import { setStationRotation } from "@/lib/station-rotation";
import { AfterPracticeView, CoachPhoneView, SetRacksView, type PracticeSummary } from "@/components/weight-room/coach-views";
import { OneAthleteView } from "@/components/weight-room/rack-views";
import { BigView, WholeRackView } from "@/components/weight-room/rack-wide-views";
import {
  FLUSH_MS,
  STATE_POLL_MS,
  TOAST_MS,
  UNDO_GRACE_MS,
  UNDO_MS,
  brandStyle,
  useDoubleTap,
  useFitName,
  useStationLook,
  withWaitingSets,
  type RackPerson,
} from "@/components/weight-room/station-helpers";
import { useRackEntry, type StationCtx } from "@/components/weight-room/use-rack";
import "./weight-room.css";

const UNAUTHORIZED = 401;
const WALKTHROUGH_KEY = "forge:weight-room:walkthrough-seen";
const CODE_INPUT_MAX = 8;
/** The shape of a code, shown in the empty box. Not a sentence, so not translated. */
const CODE_SHAPE = "ABC-0000";

type View = "one" | "big" | "all" | "racks" | "phone" | "after";
type Notice = { id: number; text: string; gold: boolean; undo: { person: RackPerson; set: StationSetInput; until: number } | null };

/* ---------------------------------------------------------------- the frame */

function Frame({ colours, children }: { colours?: StationState["colours"]; children: ReactNode }) {
  const look = useStationLook();
  return (
    <div className="wr" data-look={look} style={brandStyle(colours)}>
      {children}
    </div>
  );
}

/* ---------------------------------------------------------------- the entrance */

function reasonOf(t: T, err: unknown): string {
  if (err instanceof StationOfflineError) return t("No connection. Try again when it is back.");
  return err instanceof Error && err.message ? t(err.message) : t("Something went wrong. Try again.");
}

/** The code a scanned QR square carries: the link's own code, or a code read straight. */
function codeFromScan(text: string): string | null {
  const linked = text.includes("code=") ? new URLSearchParams(text.slice(text.indexOf("?"))).get("code") : null;
  return parseCode(linked ?? text) ? (linked ?? text).trim() : null;
}

/** Reads the coach's QR square with this device's camera. The reader is loaded only when asked for. */
function CodeScanner({ t, onCode }: { t: T; onCode: (code: string) => void }) {
  const video = useRef<HTMLVideoElement | null>(null);
  const [failed, setFailed] = useState(false);
  // The newest callback, read when a code is found, so the camera is opened once and not on every render.
  const found = useRef(onCode);
  found.current = onCode;
  useEffect(() => {
    const live = { on: true, stop: () => undefined as void };
    const start = async () => {
      try {
        const { BarcodeScanner } = await import("@/lib/barcode-scanner");
        if (!live.on || !video.current) return;
        const scanner = new BarcodeScanner();
        live.stop = () => scanner.stop();
        await scanner.start(
          video.current,
          (text) => {
            const code = codeFromScan(text);
            if (code && live.on) found.current(code);
          },
          () => setFailed(true),
        );
        if (!live.on) scanner.stop();
      } catch {
        setFailed(true);
      }
    };
    void start();
    return () => {
      live.on = false;
      live.stop();
    };
  }, []);
  return (
    <>
      <video ref={video} className="scan" muted playsInline />
      {failed ? <span className="pr">{t("The camera could not be opened. Type the code.")}</span> : null}
    </>
  );
}

function Entrance({ phone, said, onJoined }: { phone: boolean; said: string | null; onJoined: () => void }) {
  const t = useT();
  const search = useSearch();
  const linked = useMemo(() => new URLSearchParams(search).get("code") ?? "", [search]);
  const [code, setCode] = useState(linked);
  const [error, setError] = useState<string | null>(said);
  const [busy, setBusy] = useState(false);
  const [scanning, setScanning] = useState(false);
  const join = useCallback(
    async (typed: string) => {
      if (!typed.trim()) return;
      setBusy(true);
      try {
        await joinStation(typed.trim(), phone);
        onJoined();
      } catch (err) {
        setError(reasonOf(t, err));
        setBusy(false);
      }
    },
    [phone, onJoined, t],
  );
  // A QR square or a link carries the code: join with it once, without a tap.
  const tried = useRef(false);
  useEffect(() => {
    if (!linked || tried.current) return;
    tried.current = true;
    void join(linked);
  }, [linked, join]);
  return (
    <main className="gut">
      <div className="today entr">
        <p className="eyebrow">{t("Weight Room Entrance")}</p>
        <form
          className="panel"
          onSubmit={(e) => {
            e.preventDefault();
            void join(code);
          }}
        >
          <label htmlFor="wr-code" className="lbl">
            {t("Code for today")}
          </label>
          <input id="wr-code" className="codein" autoComplete="off" autoCapitalize="characters" spellCheck={false} maxLength={CODE_INPUT_MAX} placeholder={CODE_SHAPE} value={code} onChange={(e) => setCode(e.target.value)} />
          <button type="submit" className="btn pri" disabled={busy}>
            {t("Join")}
          </button>
          <button type="button" className="btn out" disabled={busy} onClick={() => setScanning((on) => !on)}>
            {scanning ? t("Stop scanning") : t("Scan the code")}
          </button>
          {scanning ? (
            <CodeScanner
              t={t}
              onCode={(found) => {
                setScanning(false);
                setCode(found);
                void join(found);
              }}
            />
          ) : null}
          {error ? <span className="pr">{error}</span> : null}
          <span className="lbl">{t("No account needed. For the tablets at the racks.")}</span>
        </form>
      </div>
    </main>
  );
}

/* ---------------------------------------------------------------- small pieces of the station */

function Header({ t, name, waiting, phone, onLeave }: { t: T; name: string; waiting: WaitingSet[]; phone: boolean; onLeave: () => void }) {
  const fit = useFitName(name);
  const refused = [...new Set(waiting.map((w) => w.refused).filter((reason): reason is string => Boolean(reason)))];
  return (
    <header className="st gut">
      <div className="nm">
        <p className="eyebrow">{t("Weight room station")}</p>
        <h1 ref={fit}>{name}</h1>
      </div>
      <div className="stat">
        {waiting.length > 0 ? (
          <p className="wait">
            {t.plural(waiting.length, "{count} set waiting to send", "{count} sets waiting to send")}
            {refused.map((reason) => (
              <small key={reason}>{t(reason)}</small>
            ))}
          </p>
        ) : null}
        <button type="button" className="btn out" onClick={onLeave}>
          {phone ? t("Leave weight room") : t("Leave station")}
        </button>
      </div>
    </header>
  );
}

function ViewSwitch({ t, view, coach, onPick }: { t: T; view: View; coach: boolean; onPick: (view: View) => void }) {
  const rackViews: { id: View; label: string }[] = [
    { id: "one", label: t("One athlete") },
    { id: "big", label: t("Big view") },
    { id: "all", label: t("Whole rack") },
  ];
  const coachViews: { id: View; label: string }[] = [
    { id: "racks", label: t("Set the racks") },
    { id: "phone", label: t("Coach's phone") },
    { id: "after", label: t("After practice") },
  ];
  return (
    <nav className="views gut" aria-label={t("Screens")}>
      {[...rackViews, ...(coach ? coachViews : [])].map((item) => (
        <button key={item.id} type="button" aria-pressed={view === item.id} onClick={() => onPick(item.id)}>
          {item.label}
        </button>
      ))}
    </nav>
  );
}

function PickRack({ t, state, onPick }: { t: T; state: StationState; onPick: (rack: number) => void }) {
  return (
    <main className="gut">
      <div className="today entr">
        <div className="panel">
          <b className="big">{state.practice.teamName}</b>
          <span className="lbl">{t("Which rack is this tablet at?")}</span>
          <div className="rackpick">
            {Array.from({ length: state.practice.rackCount }, (_, i) => i + 1).map((k) => (
              <button key={k} type="button" onClick={() => onPick(k)}>
                {t("Rack {n}", { n: k })}
              </button>
            ))}
          </div>
        </div>
      </div>
    </main>
  );
}

function NoticeBar({ t, notice, onUndo }: { t: T; notice: Notice | null; onUndo: () => void }) {
  if (!notice) return null;
  return (
    <div className={notice.gold ? "toast pr" : "toast"} role="status">
      {notice.text}
      {notice.undo ? (
        <button type="button" onClick={onUndo}>
          {t("Undo")}
        </button>
      ) : null}
    </div>
  );
}

function seenWalkthrough(): boolean {
  try {
    return localStorage.getItem(WALKTHROUGH_KEY) === "1";
  } catch {
    return true;
  }
}

/** Three short steps the first time a device opens the station. */
function Walkthrough({ t }: { t: T }) {
  const [step, setStep] = useState(() => (seenWalkthrough() ? null : 0));
  const steps = [
    { title: t("Tap the plates to load the bar"), body: t("The big number is the weight on the bar. Slide Load to Deload to take plates off.") },
    { title: t("Save moves to the next athlete"), body: t("Undo shows for ten seconds. After that, a saved set can still be changed.") },
    { title: t("Two quick taps for the big changes"), body: t("Missed rep, Out today, Limited today, Rotate and Back each take a double tap.") },
  ];
  const close = () => {
    try {
      localStorage.setItem(WALKTHROUGH_KEY, "1");
    } catch {
      // Storage blocked: the walk-through shows again next time, which is harmless.
    }
    setStep(null);
  };
  if (step == null) return null;
  const last = step === steps.length - 1;
  return (
    <div className="walk" role="dialog" aria-modal="true" aria-label={t("How the station works")}>
      <div className="panel">
        <span className="n">{step + 1}</span>
        <b className="big">{steps[step].title}</b>
        <span className="lbl">{steps[step].body}</span>
        <div className="acts">
          <button type="button" className="btn pri" onClick={() => (last ? close() : setStep(step + 1))}>
            {last ? t("Done") : t("Next")}
          </button>
          {last ? null : (
            <button type="button" className="btn out" onClick={close}>
              {t("Skip")}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------- the rack screens */

function RackScreens({ ctx, view }: { ctx: StationCtx; view: View }) {
  const rk = useRackEntry(ctx);
  if (view === "big") return <BigView ctx={ctx} rk={rk} />;
  if (view === "all") return <WholeRackView ctx={ctx} rk={rk} />;
  return <OneAthleteView ctx={ctx} rk={rk} />;
}

/* ---------------------------------------------------------------- the station */

function Station({ phone, onGone }: { phone: boolean; onGone: (said: string | null) => void }) {
  const t = useT();
  const [, navigate] = useLocation();
  const [state, setState] = useState<StationState | null>(cachedState);
  const [detail, setDetail] = useState<StationRackDetail | null>(cachedRack);
  const [offline, setOffline] = useState(false);
  const [viewRack, setViewRack] = useState<number | null>(null);
  const [waiting, setWaiting] = useState<WaitingSet[]>(waitingSets);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [view, setView] = useState<View | null>(null);
  const [ended, setEnded] = useState<PracticeSummary | null>(null);
  useWakeLock(true);

  const coach = state?.device.kind === "coach";
  const rack = viewRack ?? state?.device.rack ?? (coach ? 1 : null);
  const shownView: View = view ?? (coach ? "phone" : "one");

  const say = useCallback((text: string, gold = false) => setNotice({ id: Date.now(), text, gold, undo: null }), []);
  useEffect(() => {
    if (!notice) return undefined;
    const timer = window.setTimeout(() => setNotice(null), notice.undo ? UNDO_MS + UNDO_GRACE_MS : TOAST_MS);
    return () => window.clearTimeout(timer);
  }, [notice]);
  const doubleTap = useDoubleTap(useCallback(() => say(t("Double tap to change it")), [say, t]));

  const loadState = useCallback(async () => {
    try {
      setState(await fetchState());
      setOffline(false);
    } catch (err) {
      if (err instanceof StationApiError && err.status === UNAUTHORIZED) onGone(t(err.message));
      else if (err instanceof StationOfflineError) setOffline(true);
      else say(reasonOf(t, err));
    }
  }, [onGone, say, t]);

  const loadRack = useCallback(async (which: number | null) => {
    if (which == null) return;
    try {
      setDetail(await fetchRack(which));
    } catch {
      // No connection or a refusal: the rack as it was last shown stays on screen.
    }
  }, []);

  const refresh = useCallback(async () => {
    await Promise.all([loadState(), loadRack(rack)]);
  }, [loadState, loadRack, rack]);

  useEffect(() => {
    void refresh();
    const timer = window.setInterval(() => void refresh(), STATE_POLL_MS);
    return () => window.clearInterval(timer);
  }, [refresh]);

  // Sets still on this device go when the connection is back, and every fifteen seconds.
  useEffect(() => {
    const flush = async () => {
      const before = waitingSets().length;
      if (before === 0) return;
      const left = await flushWaitingSets();
      setWaiting(waitingSets());
      if (left < before) await refresh();
    };
    const onOnline = () => void flush();
    window.addEventListener("online", onOnline);
    const timer = window.setInterval(onOnline, FLUSH_MS);
    return () => {
      window.removeEventListener("online", onOnline);
      window.clearInterval(timer);
    };
  }, [refresh]);

  const act = useCallback(
    async (action: () => Promise<unknown>) => {
      try {
        await action();
        await refresh();
        return true;
      } catch (err) {
        say(reasonOf(t, err));
        return false;
      }
    },
    [refresh, say, t],
  );

  const saveQuiet = useCallback(
    async (person: RackPerson, set: StationSetInput) => {
      const sent = await saveSet(person.id, person.guest, set);
      const now = waitingSets();
      setWaiting(now);
      const refused = now.find((w) => w.who === person.id && w.guest === person.guest && w.set.exerciseId === set.exerciseId && w.set.setNumber === set.setNumber)?.refused;
      if (!sent && refused) say(t(refused));
      return !refused;
    },
    [say, t],
  );

  const save = useCallback(
    async (person: RackPerson, set: StationSetInput, said: string) => {
      const kept = await saveQuiet(person, set);
      if (kept) setNotice({ id: Date.now(), text: said, gold: false, undo: { person, set, until: Date.now() + UNDO_MS } });
      await refresh();
      return kept;
    },
    [saveQuiet, refresh],
  );

  const undo = async () => {
    const last = notice?.undo;
    if (!last) return;
    if (Date.now() > last.until) {
      say(t("Too late to undo. Tap the set to fix it."));
      return;
    }
    await saveQuiet(last.person, { ...last.set, reps: null, weight: null });
    say(t("Taken back"));
    await refresh();
  };

  const leave = () => {
    leaveStation();
    if (phone) {
      navigate("/");
      appToast(translate("Back to your own profile. Nobody was signed out."));
      return;
    }
    onGone(null);
  };

  const shownDetail = useMemo(() => withWaitingSets(detail, waiting), [detail, waiting]);

  if (!state) {
    return (
      <Frame>
        <main className="gut">
          <p className="none">{offline ? t("No connection. The weight room opens when it is back.") : t("Opening the weight room")}</p>
        </main>
      </Frame>
    );
  }

  const header = <Header t={t} name={state.practice.teamName || t("Weight Room")} waiting={waiting} phone={phone} onLeave={leave} />;

  if (rack == null) {
    return (
      <Frame colours={state.colours}>
        {header}
        <PickRack t={t} state={state} onPick={(k) => void act(() => setDeviceRack(k))} />
        <NoticeBar t={t} notice={notice} onUndo={() => void undo()} />
      </Frame>
    );
  }

  const ctx: StationCtx = { t, state, detail: shownDetail, rack, openRack: setViewRack, waiting, say, act, save, saveQuiet, doubleTap, refresh };
  const jumpTo = (k: number) => {
    setViewRack(k);
    setView("one");
  };
  const coachScreen = () => {
    if (shownView === "racks") return <SetRacksView ctx={ctx} />;
    if (shownView === "phone") return <CoachPhoneView ctx={ctx} onJump={jumpTo} onEnded={(summary) => { setEnded(summary); setView("after"); }} />;
    return <AfterPracticeView ctx={ctx} ended={ended} />;
  };
  const isCoachScreen = coach && (shownView === "racks" || shownView === "phone" || shownView === "after");

  return (
    <Frame colours={state.colours}>
      {header}
      <ViewSwitch t={t} view={shownView} coach={coach} onPick={setView} />
      {isCoachScreen ? coachScreen() : <RackScreens ctx={ctx} view={shownView} />}
      <NoticeBar t={t} notice={notice} onUndo={() => void undo()} />
      <Walkthrough t={t} />
    </Frame>
  );
}

/* ---------------------------------------------------------------- the page */

export default function WeightRoomPage() {
  const search = useSearch();
  const phone = useMemo(() => new URLSearchParams(search).get("phone") === "1", [search]);
  const [, navigate] = useLocation();
  const [joined, setJoined] = useState(() => Boolean(stationToken()));
  const [said, setSaid] = useState<string | null>(null);
  // The station is the one screen an iPhone may turn sideways on (lib/station-rotation.ts).
  useEffect(() => {
    void setStationRotation(true);
    return () => {
      void setStationRotation(false);
    };
  }, []);
  const onGone = useCallback((message: string | null) => {
    setSaid(message);
    setJoined(false);
  }, []);
  const onJoined = useCallback(() => {
    setSaid(null);
    setJoined(true);
    // The code leaves the address, so leaving the station does not walk straight back in.
    navigate(phone ? "/weight-room?phone=1" : "/weight-room", { replace: true });
  }, [navigate, phone]);
  if (!joined) {
    return (
      <Frame>
        <Entrance phone={phone} said={said} onJoined={onJoined} />
      </Frame>
    );
  }
  return <Station phone={phone} onGone={onGone} />;
}
