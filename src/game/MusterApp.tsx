import { useCallback, useEffect, useRef, useState } from "react";
import { RIDERS, type RiderKind } from "@/src/riders";
import { gaitFor } from "@/src/riders/horse";
import { MusterScene } from "@/src/scene/MusterScene";
import { AGE_NAMES, BREAK_BOLT, type BreakEvent } from "@/src/sim/breakaway";
import { Coach, CoachVoice, coachPhase, mobMood, side, VOICED, type CoachPhase, type MobMood } from "./coach";
import { DemoRunner, type DemoView } from "./demo/DemoRunner";
import { DEMO_HERD, DEMO_SEED, DEMO_STEPS } from "./demo/demoScript";
import { GuidePopup } from "./GuidePopup";
import { engineSound } from "./audio/engineSound";
import { SetupPanel } from "./SetupPanel";
import { DEFAULT_SETUP, loadSetup, normaliseSetup, saveSetup, SETUP_KEY, type MusterSetup } from "./setup";
import { loadTuning } from "./tuning";
import { goalCount, goalReached, musterResult, type MusterResult } from "./goal";
import { currentUser, forgetUser, pickerSkipped, skipPicker } from "./profile";
import { WhoPicker } from "./WhoPicker";
import { ReplayRecorder, type Replay } from "./replay";
import { loadProgress, recordResult } from "./progress";
import { scenarioFor } from "./scenarios";
import { unlockSoundscape } from "./audio/PaddockSound";
import { ReplayView } from "./ReplayView";
import { handsLabel, loadVRControl, saveVRControl, useInVR, useVRSupported, xrStore, type VRControl } from "./vr";
import type { VRButtons, VRPanel } from "@/src/scene/VRRig";
import { meanTrained, mismotheredCount } from "@/src/sim/herd";
import { stageAt } from "@/src/sim/world";
import { InstallPrompt } from "./InstallPrompt";
import { CoachSwitch, type CoachMode } from "./CoachSwitch";
import { markOnboardingSeen, Onboarding, onboardingSeen, type OnboardStep } from "./Onboarding";
import { IS_TOUCH } from "./device";
import { TouchControls } from "./TouchControls";
import { createSession, sessionYarded, type Session } from "./session";
import { useKeyboardControls } from "./useKeyboardControls";

interface Hud {
  yarded: number;
  total: number;
  elapsed: number;
  kmh: number;
  gait: string;
  /** Gate direction relative to where the horse faces (radians, 0 = straight ahead, + = to the left). */
  gateAngle: number;
  gateDist: number;
  turned: number;
  lost: number;
  /** Nearest animal currently bolting, relative to the horse's heading. */
  bolter: { angle: number; dist: number } | null;
  mood: MobMood;
  /** The stage the coach is talking about. */
  phase: CoachPhase;
  /** 0..1: how far ringing has trained the mob. */
  trained: number;
  mismothered: number;
}

interface Message {
  id: number;
  text: string;
  tone: "warn" | "good" | "bad";
  until: number;
}

/**
 * Desktop shell around the 3D scene: click to ride (pointer lock for mouse
 * look), Esc to pause, and a small HUD. Everything the player sees is from
 * the saddle; there is deliberately no top-down map. The start/end screens and Enter VR
 * button arrive with the game loop in step 4.
 */
export default function MusterApp() {
  const [setup, setSetup] = useState<MusterSetup>(loadSetup);
  const [session, setSession] = useState<Session>(() => {
    const s = loadSetup();
    return createSession(s.exercise === "yards" ? "foot" : undefined, undefined, loadTuning(), s);
  });
  const [running, setRunning] = useState(false);
  const [hud, setHud] = useState<Hud | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [coachMode, setCoachModeState] = useState<CoachMode>(loadCoachMode);
  const coachModeRef = useRef<CoachMode>(coachMode);
  const [onboard, setOnboard] = useState<OnboardStep | null>(null);
  const [briefing, setBriefing] = useState(false);
  const [gateView, setGateView] = useState(false);
  const [result, setResult] = useState<MusterResult | null>(null);
  const [coachVoice] = useState(() => new CoachVoice());
  const [tip, setTip] = useState<{ text: string; until: number; voiced: boolean } | null>(null);
  const [demo, setDemo] = useState<DemoRunner | null>(null);
  const [demoView, setDemoView] = useState<DemoView | null>(null);
  const [demoMuted, setDemoMuted] = useState(false);
  const [demoSteps, setDemoSteps] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);
  const shellRef = useRef<HTMLDivElement>(null);
  const seenEvents = useRef(0);
  const seenCrashes = useRef(0);
  /** Records the muster for watching it back afterwards (ReplayView). */
  const recorder = useRef<ReplayRecorder | null>(null);
  const [replay, setReplay] = useState<Replay | null>(null);
  const [flash, setFlash] = useState(0);

  useKeyboardControls(session.controls, running && !demo && !gateView);

  /** Actually start riding. Called from a click, so audio and the mouse lock are allowed. */
  const beginRide = useCallback(() => {
    setRunning(true);
    // Unlock audio from this click so Clancy's tips, the engine and the paddock can play (Safari / Quest).
    coachVoice.unlock();
    engineSound.unlock();
    unlockSoundscape();
    if (IS_TOUCH) return; // No mouse to lock: touch controls handle looking.
    const canvas = shellRef.current?.querySelector("canvas");
    // Pointer lock can be refused (e.g. some embedded browsers); riding still works without mouse look.
    canvas?.requestPointerLock?.()?.catch?.(() => {});
  }, [coachVoice]);

  /**
   * The Ride button. A fresh muster opens with the briefing (fly-over and the
   * job); the first ride in this browser then shows the two welcome cards.
   */
  // --- Who's riding: each person's settings follow them between devices (see profile.ts) ---
  const [user] = useState(currentUser);
  const [skipped, setSkipped] = useState(pickerSkipped);
  const showPicker = !user && !skipped;

  // --- VR (Quest browser): ride with the headset on; the panel and buttons stand in for the screens ---
  const vrSupported = useVRSupported();
  const inVR = useInVR();
  const enterVR = useCallback(() => {
    // No fly-over or welcome cards in VR: straight into the saddle (the panel shows the controls).
    setBriefing(false);
    setOnboard(null);
    setGateView(false);
    setRunning(true);
    coachVoice.unlock();
    engineSound.unlock();
    unlockSoundscape();
    xrStore.enterVR().catch((e: unknown) => {
      console.warn("Couldn't start VR.", e);
      setRunning(false);
    });
  }, [coachVoice]);
  // Taking the headset off (or X): back to the start screen, paused.
  const wasInVR = useRef(false);
  useEffect(() => {
    if (wasInVR.current && !inVR) setRunning(false);
    wasInVR.current = inVR;
  }, [inVR]);
  // VR has its own coach switch (right thumbstick click): voice by default, so no text in your view.
  const [vrCoach, setVrCoach] = useState<CoachMode>("voice");
  const vrCoachRef = useRef<CoachMode>("voice");
  const inVRRef = useRef(false);
  /** Just clicked the VR coach switch: the panel shows the new mode for a moment. */
  const [vrCoachJustSwitched, setVrCoachJustSwitched] = useState(0);
  useEffect(() => {
    if (!vrCoachJustSwitched) return;
    const t = setTimeout(() => setVrCoachJustSwitched(0), 2500);
    return () => clearTimeout(t);
  }, [vrCoachJustSwitched]);
  useEffect(() => {
    inVRRef.current = inVR;
    coachVoice.setEnabled(inVR ? vrCoach === "voice" : coachModeRef.current === "voice");
  }, [inVR, coachVoice, coachMode, vrCoach]);
  const cycleVrCoach = useCallback(() => {
    const next: CoachMode = vrCoachRef.current === "voice" ? "tips" : vrCoachRef.current === "tips" ? "off" : "voice";
    vrCoachRef.current = next;
    setVrCoach(next);
    setVrCoachJustSwitched((n) => n + 1);
    if (next === "off") setTip(null);
  }, []);
  /** VR: ride on the thumbstick or with your hands (reins, handlebars, walking). Remembered. */
  const [vrControl, setVrControlState] = useState<VRControl>(loadVRControl);
  const setVrControl = useCallback((c: VRControl) => {
    setVrControlState(c);
    saveVRControl(c);
  }, []);
  /** VR: the info panel while riding, shown and hidden with A. Text stays out of the view by default. */
  const [vrInfo, setVrInfo] = useState(false);

  const start = useCallback(() => {
    if (session.elapsed === 0 && !briefing) {
      setBriefing(true);
      return;
    }
    if (!onboardingSeen()) {
      setOnboard("ride");
      return;
    }
    beginRide();
  }, [session, briefing, beginRide]);

  const endBriefing = useCallback(() => {
    setBriefing(false);
    if (!onboardingSeen()) setOnboard("ride");
    else beginRide();
  }, [beginRide]);

  const nextOnboard = useCallback(() => {
    if (onboard === "ride") {
      setOnboard("coach");
      return;
    }
    setOnboard(null);
    markOnboardingSeen();
    beginRide();
  }, [onboard, beginRide]);

  const newMuster = useCallback(
    (kind: RiderKind, st: MusterSetup) => {
      setResult(null);
      setSession(createSession(kind, undefined, loadTuning(), st));
    },
    [],
  );
  const switchRider = (kind: RiderKind) => newMuster(kind, setup);

  // Changed on /debug in another tab: use it now if this muster hasn't started, else at the next one.
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key !== SETUP_KEY) return;
      const st = loadSetup();
      setSetup(st);
      if (session.elapsed === 0 && !running && !demo) newMuster(session.riderKind, st);
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [session, running, demo, newMuster]);
  const changeSetup = (next: MusterSetup) => {
    const st = normaliseSetup(next);
    saveSetup(st);
    setSetup(st);
    // Yard work is done on foot; going back to the paddock puts you back on the horse.
    const kind =
      st.exercise !== setup.exercise ? (st.exercise === "yards" ? "foot" : "horse") : session.riderKind;
    newMuster(kind, st);
  };

  const startDemo = useCallback(() => {
    const s = createSession("horse", DEMO_SEED, DEMO_HERD, { ...DEFAULT_SETUP, water: false });
    const runner = new DemoRunner(s);
    runner.setMuted(demoMuted);
    s.driver = (dt) => runner.tick(dt);
    s.steer = (dt) => runner.steer(dt);
    setSession(s);
    setDemo(runner);
    setDemoView(runner.view());
    setRunning(true);
  }, [demoMuted]);

  const exitDemo = useCallback(
    (thenRide: boolean) => {
      demo?.dispose();
      setDemo(null);
      setDemoView(null);
      setSession(createSession(setup.exercise === "yards" ? "foot" : "horse", undefined, loadTuning(), setup));
      setRunning(false);
      if (thenRide) setTimeout(() => start(), 50);
    },
    [demo, setup, start],
  );

  useEffect(() => {
    if (!demo) return;
    const id = setInterval(() => setDemoView(demo.view()), 250);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") exitDemo(false);
      if (e.key === "ArrowRight") demo.next();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      clearInterval(id);
      window.removeEventListener("keydown", onKey);
    };
  }, [demo, exitDemo]);

  const setCoachMode = useCallback(
    (m: CoachMode) => {
      coachModeRef.current = m;
      setCoachModeState(m);
      coachVoice.setEnabled(m === "voice");
      if (m === "off") setTip(null);
      try {
        localStorage.setItem(COACH_KEY, m);
      } catch {
        // Private browsing: it just won't be remembered.
      }
    },
    [coachVoice],
  );
  const cycleCoach = useCallback(
    () => setCoachMode(coachModeRef.current === "off" ? "tips" : coachModeRef.current === "tips" ? "voice" : "off"),
    [setCoachMode],
  );
  useEffect(() => coachVoice.setEnabled(coachModeRef.current === "voice"), [coachVoice]);

  useEffect(() => {
    const onLockChange = () => {
      if (!document.pointerLockElement) {
        setRunning(false);
        setGateView(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      if (k === "g" && running && !demo) setGateView((v) => !v);
      if (k.startsWith("arrow") || k === "w" || k === "a" || k === "s" || k === "d") setGateView(false);
      if (k === "c") cycleCoach();
      if (k === "o") setCoachMode("off");
      if (k === "t") setCoachMode("tips");
      if (k === "v") setCoachMode("voice");
      if (k === "h") {
        // Pause the ride and free the mouse so the guide can be scrolled.
        if (document.pointerLockElement) document.exitPointerLock();
        setRunning(false);
        setGuideOpen(true);
      }
    };
    document.addEventListener("pointerlockchange", onLockChange);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerlockchange", onLockChange);
      window.removeEventListener("keydown", onKey);
    };
  }, [cycleCoach, setCoachMode, running, demo]);

  useEffect(() => {
    seenEvents.current = 0;
    let msgId = 0;
    const coach = new Coach();
    const rec = new ReplayRecorder(session);
    recorder.current = rec;
    const id = setInterval(() => {
      const r = session.riderState;
      if (!session.driver && session.elapsed > 0 && !session.finished) rec.update();
      const brk = session.herd.brk;
      setHud({
        yarded: sessionYarded(session),
        total: session.herd.count,
        elapsed: session.elapsed,
        kmh: Math.abs(r.speed) * 3.6,
        gait: session.riderKind === "horse" ? gaitFor(r.speed) : "",
        ...gateBearing(session),
        turned: brk.stats.turned + brk.stats.fetched,
        lost: brk.stats.escaped,
        bolter: nearestBolter(session),
        mood: mobMood(session),
        phase: coachPhase(session),
        trained: meanTrained(session.herd),
        mismothered: mismotheredCount(session.herd),
      });

      // The goal: enough of them in the yards. Stop and show how it went.
      if (!session.driver && !session.finished && goalReached(session)) {
        session.finished = true;
        if (document.pointerLockElement) document.exitPointerLock();
        setRunning(false);
        setResult(finishMuster(session));
      }

      // Crashes into trees or rocks: a flash and a message; a bad one ends the muster.
      if (seenCrashes.current > session.crashes.length) seenCrashes.current = 0;
      const newCrashes = session.crashes.slice(seenCrashes.current);
      seenCrashes.current = session.crashes.length;
      for (const c of newCrashes) {
        const what = `a ${c.kind}`;
        setFlash(Date.now());
        const until = performance.now() + 4000;
        setMessages((m) => [
          ...m,
          {
            id: msgId++,
            until,
            tone: "bad",
            text:
              c.severity === "bad"
                ? `Hit ${what} at ${c.kmh} km/h: muster over`
                : `Crashed into ${what} at ${c.kmh} km/h. Down for a moment (−1 star)`,
          },
        ]);
        if (c.severity === "bad" && !session.finished) {
          session.finished = true;
          // Let the flash and message land before the result comes up.
          setTimeout(() => {
            if (document.pointerLockElement) document.exitPointerLock();
            setRunning(false);
            setResult(finishMuster(session));
          }, 1200);
        }
      }

      const mode = inVRRef.current ? vrCoachRef.current : coachModeRef.current;
      if (mode !== "off" && session.elapsed > 0 && !session.driver) {
        const t = coach.update(session, 0.2);
        if (t) {
          setTip({ text: t.text, until: performance.now() + 7000, voiced: VOICED.has(t.id) });
          coachVoice.play(t.id);
        }
      }
      setTip((cur) => (cur && cur.until < performance.now() ? null : cur));

      // New breakaway events become short messages, described from the saddle.
      const events = brk.events;
      if (seenEvents.current > events.length) seenEvents.current = 0;
      const fresh = events.slice(seenEvents.current);
      seenEvents.current = events.length;
      const now = performance.now();
      const add: Message[] = [];
      for (const e of fresh) {
        const text = describe(session, e);
        if (text) add.push({ id: msgId++, until: now + 3500, ...text });
      }
      setMessages((m) => [...m.filter((x) => x.until > now), ...add].slice(-3));
    }, 200);
    return () => {
      clearInterval(id);
      coachVoice.stop();
    };
  }, [session, coachVoice]);

  const ridingFor = session.elapsed;
  // Text tips in VR, or a tip Clancy has no recorded line for (shown even in voice mode).
  const vrCoachText = vrCoach === "tips" || (vrCoach === "voice" && tip !== null && !tip.voiced);
  const latest = messages.length ? messages[messages.length - 1] : null;
  const vrPanel: VRPanel | null = !inVR
    ? null
    : result
      ? {
          title: `${result.endedBy ? "Muster over" : "Yarded!"}  ${"★".repeat(result.stars)}${"☆".repeat(3 - result.stars)}`,
          lines: [`${result.yarded} of ${result.total} yarded`, result.verdict, "A: muster again   ·   X: leave VR"],
          tone: result.endedBy ? "bad" : "good",
        }
      : gateView && running
        ? { title: "View from above", lines: ["Look down: you, the mob and the gate", "Click the left stick in to ride on"] }
      : !running
        ? {
            title: "Paused",
            lines: [
              ...(hud ? [`Yarded ${hud.yarded}/${hud.total}  ·  Gate ${Math.round(hud.gateDist)} m ${gateWord(hud.gateAngle)}`] : []),
              `A: ride with ${vrControl === "stick" ? "thumbstick" : handsLabel(session.riderKind).toLowerCase()} → ${vrControl === "stick" ? handsLabel(session.riderKind).toLowerCase() : "thumbstick"}`,
              "Left stick click: view from above",
              `Right stick click: coach ${VR_COACH_LABEL[vrCoach]} → ${VR_COACH_LABEL[vrCoach === "voice" ? "tips" : vrCoach === "tips" ? "off" : "voice"]}`,
              "B: ride on  ·  Y: recentre  ·  X: leave VR",
            ],
          }
        : vrInfo || ridingFor < 8 || (vrCoachText && tip) || vrCoachJustSwitched
          ? {
              lines: [
                ...(vrCoachJustSwitched ? [`Coach: ${VR_COACH_LABEL[vrCoach]}`] : []),
                ...(vrCoachText && tip ? [tip.text] : []),
                ...(hud && (vrInfo || ridingFor < 8)
                  ? [`Yarded ${hud.yarded}/${hud.total}  ·  Gate ${Math.round(hud.gateDist)} m ${gateWord(hud.gateAngle)}`]
                  : []),
                ...(vrInfo && latest ? [latest.text] : []),
                ...(ridingFor < 8 ? [handsHint(vrControl, session.riderKind), "A: info  ·  B: pause and all buttons"] : vrInfo ? ["A: hide"] : []),
              ],
              tone: vrInfo && latest?.tone === "bad" ? "bad" : "normal",
            }
          : null;
  const vrButtons: VRButtons = {
    onA: () => {
      if (result) {
        newMuster(session.riderKind, setup);
        setRunning(true);
      } else if (!running) setVrControl(vrControl === "stick" ? "hands" : "stick");
      else setVrInfo((v) => !v);
    },
    onB: () => {
      if (!result && !demo) setRunning((r) => !r);
    },
    onX: () => void xrStore.getState().session?.end(),
    // G: the view from above (pauses the muster while you look).
    onLeftStick: () => {
      if (running && !demo && !result) setGateView((v) => !v);
    },
    // The coach switch (O/T/V on the computer): voice, text on the panel, or off.
    onRightStick: cycleVrCoach,
  };

  return (
    <div
      ref={shellRef}
      className="relative h-screen w-full overflow-hidden bg-black font-sans text-stone-100"
    >
      <MusterScene
        key={session.id}
        session={session}
        running={running}
        briefing={briefing}
        gateView={(gateView && running) || (demoView?.aerial ?? false)}
        vrPanel={vrPanel}
        vrButtons={vrButtons}
        vrControl={vrControl}
        // The lighter look in the headset (no sun shadows, less grass and dust); the usual one elsewhere.
        quality={inVR ? "vr" : undefined}
        timeOfDay={session.setup.timeOfDay === "morning" ? "morning" : undefined}
      />

      {/* Red flash when you crash. */}
      <div
        key={flash}
        className={`pointer-events-none absolute inset-0 z-10 ${flash ? "animate-[crashflash_700ms_ease-out_forwards]" : "hidden"}`}
        style={{ boxShadow: "inset 0 0 180px 60px rgba(200,20,20,0.85)" }}
      />

      {gateView && running && (
        <div
          className="absolute left-1/2 top-4 z-20 flex -translate-x-1/2 items-center gap-3 rounded-full bg-black/60 py-1.5 pl-4 pr-1.5 text-sm text-stone-100 shadow-lg backdrop-blur-sm"
          style={{ marginTop: "env(safe-area-inset-top, 0px)" }}
        >
          <span>
            View from above · muster paused{IS_TOUCH ? "" : " · G or an arrow key to ride on"}
          </span>
          <button
            onClick={() => setGateView(false)}
            className="rounded-full bg-amber-500 px-3 py-1 font-semibold text-black hover:bg-amber-400"
          >
            Back to the saddle
          </button>
        </div>
      )}

      <div className="pointer-events-none absolute left-4 top-4 rounded-lg bg-black/45 px-4 py-3 text-sm leading-6 backdrop-blur-sm">
        {scenarioFor(session.setup.exercise) && (
          <div className="text-xs font-semibold uppercase tracking-wider text-amber-400">
            {scenarioFor(session.setup.exercise)!.label}
          </div>
        )}
        {scenarioFor(session.setup.exercise)?.yarding === false ? (
          <div className="max-w-[16rem] text-sm text-stone-300">{scenarioFor(session.setup.exercise)!.hint}</div>
        ) : (
          <div className="text-lg font-semibold">
            Yarded {hud?.yarded ?? 0} / {hud?.total ?? session.herd.count}
            <span className="ml-2 text-xs font-normal text-stone-400">goal {goalCount(session)}</span>
          </div>
        )}
        <div className="tabular-nums">
          {formatTime(hud?.elapsed ?? 0)} · {hud?.kmh.toFixed(0) ?? 0} km/h
          {hud?.gait ? ` · ${hud.gait}` : ""}
        </div>
        {hud && (
          <div className="mt-1 flex items-center gap-2 text-stone-300">
            <span
              className="inline-block text-base leading-none"
              style={{
                transform: `rotate(${(-hud.gateAngle * 180) / Math.PI}deg)`,
              }}
              aria-hidden
            >
              ↑
            </span>
            <button
              onClick={() => running && !demo && setGateView((v) => !v)}
              className="pointer-events-auto hover:text-stone-100"
              title="View from above: you, the gate and the mobs (G)"
            >
              Gate {Math.round(hud.gateDist)} m
              {!demo && (
                <span className="ml-1.5 text-xs text-stone-400">
                  {IS_TOUCH ? "· tap for view from above" : "· G view from above"}
                </span>
              )}
            </button>
          </div>
        )}
        {session.crashes.length > 0 && (
          <div className="text-red-300">
            Crashes {session.crashes.length}
            {session.downFor > 0 ? " · getting back up…" : ""}
          </div>
        )}
        {hud && (hud.turned > 0 || hud.lost > 0) && (
          <div className="text-stone-300">
            Blown out {hud.lost} · Brought back {hud.turned}
          </div>
        )}
        {hud && (
          <div className="text-stone-300">
            Mob:{" "}
            <span
              className={
                hud.mood.label === "settled"
                  ? "text-emerald-300"
                  : hud.mood.label === "fresh"
                    ? "text-amber-300"
                    : ""
              }
            >
              {hud.mood.label}
              {hud.mood.label === "settling"
                ? ` ${Math.round(hud.mood.settledFraction * 100)}%`
                : ""}
            </span>
            <span className="text-stone-400" title="The stage the coach is talking about">
              {" "}
              · {hud.phase === "walk" ? "walking on" : hud.phase === "gate" ? "at the gate" : "ringing"}
            </span>
            {hud.trained >= 0.05 && (
              <span className="text-stone-400" title="How far ringing has taught them to follow and tuck in">
                {" "}
                · trained {Math.round(hud.trained * 100)}%
              </span>
            )}
          </div>
        )}
        {hud && hud.mismothered > 0 && (
          <div className="text-amber-300">
            {hud.mismothered} {hud.mismothered === 1 ? "calf" : "calves"} mismothered
          </div>
        )}
        {hud?.bolter && (
          <div className="mt-1 flex items-center gap-2 font-semibold text-amber-300">
            <span
              className="inline-block text-base leading-none"
              style={{
                transform: `rotate(${(-hud.bolter.angle * 180) / Math.PI}deg)`,
              }}
              aria-hidden
            >
              ↑
            </span>
            Breakaway {Math.round(hud.bolter.dist)} m
          </div>
        )}
      </div>

      <div className="pointer-events-none absolute left-1/2 top-6 flex -translate-x-1/2 flex-col items-center gap-2">
        {messages.map((m) => (
          <div
            key={m.id}
            className={`rounded-full px-4 py-1.5 text-sm font-medium shadow-lg backdrop-blur-sm ${
              m.tone === "warn"
                ? "bg-amber-500/85 text-black"
                : m.tone === "good"
                  ? "bg-emerald-600/85"
                  : "bg-red-700/85"
            }`}
          >
            {m.text}
          </div>
        ))}
      </div>

      {demo && demoView && (
        <div className="absolute bottom-6 left-1/2 w-[min(94vw,720px)] -translate-x-1/2 rounded-2xl bg-[#1f1d18]/85 px-6 py-4 text-stone-100 shadow-2xl backdrop-blur-sm">
          <div className="flex items-center gap-3 text-xs">
            <span className="font-semibold uppercase tracking-wider text-amber-400">
              Guided demo
            </span>
            <span className="tabular-nums text-stone-400">
              {demoView.index + 1} / {demoView.total}
            </span>
            {demoView.timeLapse && (
              <span className="rounded-full bg-stone-700 px-2 py-0.5 text-stone-200">
                Time-lapse
              </span>
            )}
            <div className="ml-auto flex gap-2">
              <button
                onClick={() => setDemoSteps((v) => !v)}
                aria-expanded={demoSteps}
                className="rounded-full bg-stone-700 px-3 py-1 hover:bg-stone-600"
              >
                Steps
              </button>
              <button
                onClick={() => {
                  demo.setMuted(!demoMuted);
                  setDemoMuted(!demoMuted);
                }}
                className="rounded-full bg-stone-700 px-3 py-1 hover:bg-stone-600"
              >
                {demoMuted ? "Sound off" : "Sound on"}
              </button>
              {!demoView.finished && (
                <button
                  onClick={() => demo.next()}
                  className="rounded-full bg-stone-700 px-3 py-1 hover:bg-stone-600"
                >
                  Next ›
                </button>
              )}
              <button
                onClick={() => exitDemo(false)}
                className="rounded-full bg-stone-700 px-3 py-1 hover:bg-stone-600"
              >
                Exit
              </button>
            </div>
          </div>
          {demoSteps && (
            <ol className="mt-3 max-h-[40vh] space-y-1.5 overflow-y-auto rounded-xl bg-black/30 p-3 text-sm">
              {DEMO_STEPS.map((st, k) => (
                <li key={st.id} className={k === demoView.index ? "text-amber-300" : k < demoView.index ? "text-stone-500" : "text-stone-200"}>
                  <span className="font-semibold">
                    {k + 1}. {st.title}
                  </span>
                  {k === demoView.index ? " (now)" : ""}
                  <span className="block text-[13px] leading-5 opacity-80">{st.caption}</span>
                </li>
              ))}
            </ol>
          )}
          <div className="mt-2 text-lg font-semibold">{demoView.title}</div>
          <p className="mt-1 text-[15px] leading-6 text-stone-200">
            {demoView.caption}
          </p>
          {demoView.finished && (
            <button
              onClick={() => exitDemo(true)}
              className="mt-3 rounded-full bg-amber-500 px-5 py-2 font-semibold text-black hover:bg-amber-400"
            >
              Ride it yourself
            </button>
          )}
        </div>
      )}

      {running && !demo && coachMode !== "off" && tip && (
        <div
          className={`pointer-events-none absolute rounded-xl bg-[#1f1d18]/80 text-center text-stone-100 shadow-xl backdrop-blur-sm ${
            // On a phone, sit to the right of the thumb stick.
            IS_TOUCH
              ? "bottom-16 left-48 right-3 px-3 py-2 text-[13px] leading-5"
              : "bottom-16 left-1/2 w-[min(92vw,620px)] -translate-x-1/2 px-5 py-3 text-[15px] leading-6"
          }`}
        >
          <span className="mr-2 text-xs font-semibold uppercase tracking-wider text-amber-400">
            Coach
          </span>
          {tip.text}
        </div>
      )}

      {running && !demo && IS_TOUCH && (
        <TouchControls
          session={session}
          onPause={() => setRunning(false)}
          onGuide={() => {
            setRunning(false);
            setGuideOpen(true);
          }}
        />
      )}

      {onboard && (
        <Onboarding step={onboard} touch={IS_TOUCH} rider={session.riderKind} onNext={nextOnboard} />
      )}

      {!demo && (
        <CoachSwitch mode={coachMode} onChange={setCoachMode} showKeys={!IS_TOUCH} highlight={onboard === "coach"} />
      )}

      {briefing && <Briefing session={session} onGo={endBriefing} />}

      {result && (
        <Result
          result={result}
          onReplay={() => recorder.current && setReplay(recorder.current.replay())}
          onAgain={() => switchRider(session.riderKind)}
          onKeepRiding={() => {
            setResult(null);
            beginRide();
          }}
          onDemo={() => {
            setResult(null);
            startDemo();
          }}
        />
      )}

      {replay && (
        <ReplayView replay={replay} world={session.world} flightRadius={session.config.flightRadius} onClose={() => setReplay(null)} />
      )}

      {showPicker && !running && !demo && (
        <WhoPicker
          onSkip={() => {
            skipPicker();
            setSkipped(true);
          }}
        />
      )}

      {!running && !onboard && !briefing && !result && (
        <div className="absolute inset-0 flex items-center justify-center bg-black/35">
          <div className="w-[min(92vw,420px)] rounded-2xl bg-[#25231e]/90 p-6 text-center shadow-2xl">
            {user && (
              <p className="-mt-2 mb-2 text-xs text-stone-400">
                Riding as <span className="font-semibold text-stone-200">{user}</span> ·{" "}
                <button onClick={forgetUser} className="text-amber-400 hover:text-amber-300">
                  switch
                </button>
              </p>
            )}
            <h1 className="text-2xl font-semibold">Mustering Demo</h1>
            <p className="mt-2 text-sm leading-6 text-stone-300">
              Ride out to the mob, settle them, and walk them quietly through the gate into the yard.
            </p>
            <p className="mt-3 text-sm text-stone-300">
              New to it?{" "}
              <button
                onClick={startDemo}
                className="ml-1 inline-flex items-center gap-1.5 rounded-full border border-amber-500/70 px-3 py-1 font-semibold text-amber-300 hover:bg-amber-500/10"
              >
                <span aria-hidden>▶</span> Watch Clancy show you how
                <span className="font-normal text-amber-300/70">· 4 min</span>
              </button>
            </p>
            <div className="mt-5 flex justify-center gap-2" role="radiogroup" aria-label="Ride on">
              {(Object.keys(RIDERS) as RiderKind[]).map((k) => (
                <button
                  key={k}
                  role="radio"
                  aria-checked={session.riderKind === k}
                  onClick={() => k !== session.riderKind && switchRider(k)}
                  className={`rounded-full px-4 py-1.5 text-sm ${
                    session.riderKind === k ? "bg-amber-500 text-black" : "bg-stone-700 hover:bg-stone-600"
                  }`}
                >
                  {RIDERS[k].label}
                </button>
              ))}
            </div>
            <SetupPanel setup={setup} onChange={changeSetup} />
            <button
              onClick={start}
              className="mt-5 w-full rounded-full bg-amber-500 py-3 font-semibold text-black hover:bg-amber-400"
            >
              {session.elapsed > 0 ? "Keep riding" : "Ride"}
            </button>
            <BestSoFar exercise={setup.exercise} />
            {vrSupported && (
              <button
                onClick={enterVR}
                className="mt-2 w-full rounded-full border-2 border-amber-500 py-2.5 font-semibold text-amber-300 hover:bg-amber-500/10"
              >
                Ride in VR
              </button>
            )}
            {vrSupported && (
              <div className="mt-2 flex items-center justify-center gap-2 text-xs text-stone-300" role="radiogroup" aria-label="VR controls">
                <span>In VR ride with:</span>
                {(["stick", "hands"] as const).map((c) => (
                  <button
                    key={c}
                    role="radio"
                    aria-checked={vrControl === c}
                    onClick={() => setVrControl(c)}
                    className={`rounded-full px-3 py-1 ${vrControl === c ? "bg-amber-500 text-black" : "bg-stone-700 hover:bg-stone-600"}`}
                  >
                    {c === "stick" ? "Thumbstick" : handsLabel(session.riderKind)}
                  </button>
                ))}
              </div>
            )}
            <div className="mt-2 grid grid-cols-2 gap-2">
              <button
                onClick={() => setGuideOpen(true)}
                className="flex-1 rounded-full bg-stone-700 py-2.5 text-sm font-semibold hover:bg-stone-600"
              >
                Help
              </button>
              <a
                href="/debug"
                title="Tune how the cattle behave, from above (saved automatically)"
                className="flex-1 rounded-full bg-stone-700 py-2.5 text-center text-sm font-semibold hover:bg-stone-600"
              >
                Herd settings
              </a>
              <a
                href="/videos"
                title="Clancy's training videos, and how the game's cattle model uses each one"
                className="col-span-2 rounded-full bg-stone-700 py-2.5 text-center text-sm font-semibold hover:bg-stone-600"
              >
                Modelling Cattle from Videos
              </a>
              {session.elapsed > 0 && (
                <button
                  onClick={() => switchRider(session.riderKind)}
                  className="col-span-2 rounded-full bg-stone-700 py-2.5 text-sm font-semibold hover:bg-stone-600"
                >
                  Start again
                </button>
              )}
            </div>
          </div>
        </div>
      )}
      {!running && !onboard && !briefing && !result && (
        <div className="pointer-events-none absolute bottom-2 left-1/2 -translate-x-1/2 text-[10px] text-stone-400/70">
          Version {__BUILD_TIME__}
        </div>
      )}
      {/* Only on the start screen, never over the ride. */}
      <InstallPrompt visible={!running && !demo && !guideOpen} />

      {/* A first-person view needs the phone held sideways. */}
      {IS_TOUCH && (
        <div className="pointer-events-none absolute inset-0 z-30 hidden items-center justify-center bg-black/80 p-8 text-center text-stone-100 portrait:flex">
          <div>
            <div className="text-4xl" aria-hidden>
              ⟳
            </div>
            <p className="mt-2 font-semibold">Turn your phone sideways</p>
            <p className="mt-1 text-sm text-stone-400">The view from the saddle needs a wide screen.</p>
          </div>
        </div>
      )}

      {guideOpen && (
        <GuidePopup
          onClose={() => setGuideOpen(false)}
          onReplayWelcome={() => {
            setGuideOpen(false);
            setRunning(false);
            setOnboard("ride");
          }}
        />
      )}
    </div>
  );
}

/** Where the gate is from the saddle, so you can find the yard without a map. */
/** Direction and distance to the next gate: the one out of whichever paddock or yard the rider is in. */
/** Your best on this exercise so far, and how many you've done (with a profile, on any device). */
function BestSoFar({ exercise }: { exercise: string }) {
  // Read fresh each time the start screen draws (a muster may have just been added).
  const p = loadProgress()[exercise];
  if (!p || p.runs === 0) return null;
  const last = p.recent.slice(-5).map((r) => r.stars);
  return (
    <p className="mt-2 text-xs text-stone-400">
      Your best: <span className="tracking-wider text-amber-400">{"★".repeat(p.best)}</span>
      <span className="tracking-wider text-stone-600">{"★".repeat(3 - p.best)}</span> · {p.runs} muster{p.runs === 1 ? "" : "s"}
      {last.length > 1 && <> · last {last.length}: {last.join(" ")}</>}
    </p>
  );
}

/** Score a finished muster and add it to the rider's progress for this exercise. */
function finishMuster(s: Session): MusterResult {
  const res = musterResult(s);
  recordResult(s.setup.exercise, res.stars, res.seconds);
  return res;
}

/** The first-seconds VR hint for how you're riding. */
function handsHint(control: VRControl, kind: string): string {
  if (control === "stick") return "Left stick: forward go on, back check, sideways rein";
  if (kind === "bike") return "Hold both grips: turn the bars to steer, twist the right grip for throttle, triggers brake";
  if (kind === "foot") return "Walk round the room to move the cattle; the left stick covers more ground";
  return "Hold both grips to take the reins: pull one back to turn, both back to check, push forward to go on";
}

const VR_COACH_LABEL: Record<CoachMode, string> = { voice: "voice", tips: "text", off: "off" };

/** The gate's direction in words, for the VR panel (angle: 0 = straight ahead, + = to the left). */
function gateWord(a: number): string {
  const d = Math.abs(a);
  if (d < 0.35) return "ahead";
  if (d > 2.4) return "behind";
  return a > 0 ? "to the left" : "to the right";
}

function gateBearing(s: Session): { gateAngle: number; gateDist: number } {
  const r = s.riderState;
  const g = stageAt(s.world, r.x, r.z)?.gate ?? s.world.innerGate ?? s.world.gate;
  const dx = g.x - r.x;
  const dz = g.z - r.z;
  const a = Math.atan2(dx, dz) - r.heading;
  return {
    gateAngle: Math.atan2(Math.sin(a), Math.cos(a)),
    gateDist: Math.hypot(dx, dz),
  };
}

function describe(
  s: Session,
  e: BreakEvent,
): { text: string; tone: Message["tone"] } | null {
  const who = AGE_NAMES[s.herd.brk.ageClass[e.animal]];
  const name = who === "cow" ? "a cow" : `a ${who}`;
  switch (e.kind) {
    case "break":
      return {
        text: `${cap(name)}'s broken out ${side(s, e.x, e.z)}!`,
        tone: "warn",
      };
    case "turned":
      return { text: `Rolled the ${who} back in`, tone: "good" };
    case "escaped":
      return {
        text: `The ${who}'s pulled up and is standing off ${side(s, e.x, e.z)}. Let it settle`,
        tone: "warn",
      };
    case "rejoined":
      return null;
    default:
      return null;
  }
}

function cap(t: string): string {
  return t.charAt(0).toUpperCase() + t.slice(1);
}

function nearestBolter(s: Session): Hud["bolter"] {
  const h = s.herd;
  const r = s.riderState;
  let best: Hud["bolter"] = null;
  for (let i = 0; i < h.count; i++) {
    if (h.brk.state[i] !== BREAK_BOLT) continue;
    const dx = h.x[i] - r.x;
    const dz = h.z[i] - r.z;
    const dist = Math.hypot(dx, dz);
    if (best && dist >= best.dist) continue;
    const a = Math.atan2(dx, dz) - r.heading;
    best = { angle: Math.atan2(Math.sin(a), Math.cos(a)), dist };
  }
  return best;
}

function formatTime(t: number): string {
  const m = Math.floor(t / 60);
  const s = Math.floor(t % 60);
  return `${m}:${s.toString().padStart(2, "0")}`;
}

const COACH_KEY = "muster-coach-mode";

/** The coach setting the player chose last time (Voice the first time). */
function loadCoachMode(): CoachMode {
  try {
    const m = localStorage.getItem(COACH_KEY);
    if (m === "off" || m === "tips" || m === "voice") return m;
  } catch {
    // Storage blocked: use the default.
  }
  return "voice";
}

/** The job, shown over the opening fly-over. */
function Briefing({ session, onGo }: { session: Session; onGo: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        onGo();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onGo]);
  const total = session.herd.count;
  return (
    <div className="absolute bottom-16 left-1/2 z-30 w-[min(92vw,520px)] -translate-x-1/2 rounded-2xl bg-[#25231e]/90 p-6 text-stone-100 shadow-2xl backdrop-blur-sm">
      <div className="text-xs font-semibold uppercase tracking-wider text-amber-400">Your muster</div>
      <p className="mt-2 text-[15px] leading-6">
        {session.setup.exercise === "yards" ? (
          <>
            You're in the <b>holding yard</b> with <b>{total} head</b>. Work them back to the far end, then walk up the
            wing to start them flowing through the <b>narrow gate</b> into the <b>next yard</b>. Keep it like a funnel so
            they trickle past you.
          </>
        ) : (
          <>
            There are <b>{total} head</b> in this paddock, cows, calves and weaners, scattered in mobs
            {session.setup.timber !== "none" && ", some in the timber"}. Gather them into one mob, settle them, and walk
            them quietly through the <b>open gate</b>
            {session.world.holding ? (
              <>
                {" "}
                into the <b>holding yard</b>, then through the <b>narrow gate</b> into the <b>final yard</b>
              </>
            ) : (
              <>
                {" "}
                into the <b>yards</b>
              </>
            )}
            .
          </>
        )}
      </p>
      <p className="mt-2 text-sm leading-6 text-stone-300">
        Lost your bearings while riding? {IS_TOUCH ? "Tap Gate in the top-left" : "Press G"} for a view from above of
        you, the gate and the mobs.{" "}
        {scenarioFor(session.setup.exercise)?.yarding === false ? (
          <>{scenarioFor(session.setup.exercise)!.hint}.</>
        ) : (
          <>
            Done when <b>{goalCount(session)}</b> are yarded.
          </>
        )}{" "}
        You're scored on how quietly you do it: blow-outs happen, but don't chase them.
      </p>
      <button
        onClick={onGo}
        className="mt-4 w-full rounded-full bg-amber-500 py-2.5 font-semibold text-black hover:bg-amber-400"
      >
        Let's go
      </button>
    </div>
  );
}

/** End of the muster: how it went, in Clancy's terms. */
function Result({
  result,
  onReplay,
  onAgain,
  onKeepRiding,
  onDemo,
}: {
  result: MusterResult;
  onReplay: () => void;
  onAgain: () => void;
  onKeepRiding: () => void;
  onDemo: () => void;
}) {
  const rows: [string, string][] = [
    ...(result.yarding ? ([["Yarded", `${result.yarded} / ${result.total}`]] as [string, string][]) : []),
    ["Time", formatTime(result.seconds)],
    ["Blew out", String(result.blownOut)],
    ["Brought back", String(result.broughtBack)],
    ["Chased away", String(result.chased)],
    ...(result.crashes > 0 ? ([["Crashes", String(result.crashes)]] as [string, string][]) : []),
  ];
  const over = result.endedBy !== null;
  return (
    <div className="absolute inset-0 z-30 flex items-center justify-center bg-black/45 p-4">
      <div className="w-[min(92vw,440px)] rounded-2xl bg-[#25231e]/95 p-6 text-center text-stone-100 shadow-2xl">
        <div className={`text-xs font-semibold uppercase tracking-wider ${over ? "text-red-400" : "text-amber-400"}`}>
          {over ? "Muster over" : result.exercise ? `${result.exercise}: done` : "Muster complete"}
        </div>
        <div className="mt-2 text-3xl tracking-widest text-amber-400" aria-label={`${result.stars} out of 3 stars`}>
          {"★".repeat(result.stars)}
          <span className="text-stone-600">{"★".repeat(3 - result.stars)}</span>
        </div>
        <p className="mt-3 text-[15px] leading-6 text-stone-200">{result.verdict}</p>
        {result.costs.length > 0 && (
          <div className="mt-4 rounded-xl bg-black/30 p-3 text-left text-sm">
            <div className="text-xs font-semibold uppercase tracking-wider text-amber-400">What cost you stars</div>
            <ul className="mt-1 space-y-0.5">
              {result.costs.map((c) => (
                <li key={c.label}>
                  <span className="font-semibold">{c.label}:</span> <span className="text-stone-300">{c.detail}</span>
                </li>
              ))}
            </ul>
            {result.tip && <p className="mt-2 border-t border-white/10 pt-2 text-stone-200">Clancy: {result.tip}</p>}
          </div>
        )}
        <dl className="mx-auto mt-4 grid max-w-xs grid-cols-2 gap-x-6 gap-y-1 text-left text-sm">
          {rows.map(([k, v]) => (
            <div key={k} className="contents">
              <dt className="text-stone-400">{k}</dt>
              <dd className="text-right font-semibold tabular-nums">{v}</dd>
            </div>
          ))}
        </dl>
        <button
          onClick={onReplay}
          className="mt-6 w-full rounded-full border-2 border-amber-500 py-2 font-semibold text-amber-300 hover:bg-amber-500/10"
        >
          ▶ Watch it back from above
        </button>
        <button
          onClick={onAgain}
          className="mt-2 w-full rounded-full bg-amber-500 py-2.5 font-semibold text-black hover:bg-amber-400"
        >
          Muster again
        </button>
        <div className="mt-2 flex gap-2">
          {!over && result.yarding && (
            <button onClick={onKeepRiding} className="flex-1 rounded-full bg-stone-700 py-2 text-sm font-semibold hover:bg-stone-600">
              Yard the rest
            </button>
          )}
          <button onClick={onDemo} className="flex-1 rounded-full bg-stone-700 py-2 text-sm font-semibold hover:bg-stone-600">
            Watch Clancy's demo
          </button>
        </div>
      </div>
    </div>
  );
}
