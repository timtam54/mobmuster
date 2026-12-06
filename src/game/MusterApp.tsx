import { useCallback, useEffect, useRef, useState } from "react";
import { RIDERS, type RiderKind } from "@/src/riders";
import { gaitFor } from "@/src/riders/horse";
import { MusterScene } from "@/src/scene/MusterScene";
import { AGE_NAMES, BREAK_BOLT, type BreakEvent } from "@/src/sim/breakaway";
import { Coach, CoachVoice, mobMood, side, type MobMood } from "./coach";
import { DemoRunner, type DemoView } from "./demo/DemoRunner";
import { DEMO_HERD, DEMO_SEED } from "./demo/demoScript";
import { GuidePopup } from "./GuidePopup";
import { InstallPrompt } from "./InstallPrompt";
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
  const [session, setSession] = useState<Session>(() => createSession());
  const [running, setRunning] = useState(false);
  const [hud, setHud] = useState<Hud | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [coachOn, setCoachOn] = useState(true);
  const coachOnRef = useRef(true);
  const [coachVoice] = useState(() => new CoachVoice());
  const [tip, setTip] = useState<{ text: string; until: number } | null>(null);
  const [demo, setDemo] = useState<DemoRunner | null>(null);
  const [demoView, setDemoView] = useState<DemoView | null>(null);
  const [demoMuted, setDemoMuted] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);
  const shellRef = useRef<HTMLDivElement>(null);
  const seenEvents = useRef(0);

  useKeyboardControls(session.controls, running && !demo);

  const start = useCallback(() => {
    setRunning(true);
    // Unlock audio from this click so Clancy's tips can play later (Safari / Quest).
    coachVoice.unlock();
    if (IS_TOUCH) return; // No mouse to lock: touch controls handle looking.
    const canvas = shellRef.current?.querySelector("canvas");
    // Pointer lock can be refused (e.g. some embedded browsers); riding still works without mouse look.
    canvas?.requestPointerLock?.()?.catch?.(() => {});
  }, [coachVoice]);

  const switchRider = (kind: RiderKind) => setSession(createSession(kind));

  const startDemo = useCallback(() => {
    const s = createSession("horse", DEMO_SEED, DEMO_HERD);
    const runner = new DemoRunner(s);
    runner.setMuted(demoMuted);
    s.driver = (dt) => runner.tick(dt);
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
      setSession(
        createSession(session.riderKind === "bike" ? "bike" : "horse"),
      );
      setRunning(false);
      if (thenRide) setTimeout(() => start(), 50);
    },
    [demo, session.riderKind, start],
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

  const toggleCoach = useCallback(() => {
    coachOnRef.current = !coachOnRef.current;
    setCoachOn(coachOnRef.current);
    coachVoice.setEnabled(coachOnRef.current);
    if (!coachOnRef.current) setTip(null);
  }, [coachVoice]);

  useEffect(() => {
    const onLockChange = () => {
      if (!document.pointerLockElement) setRunning(false);
    };
    const onKey = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      if (k === "c") toggleCoach();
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
  }, [toggleCoach]);

  useEffect(() => {
    seenEvents.current = 0;
    let msgId = 0;
    const coach = new Coach();
    const id = setInterval(() => {
      const r = session.riderState;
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
      });

      if (coachOnRef.current && session.elapsed > 0 && !session.driver) {
        const t = coach.update(session, 0.2);
        if (t) {
          setTip({ text: t.text, until: performance.now() + 7000 });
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

  return (
    <div
      ref={shellRef}
      className="relative h-screen w-full overflow-hidden bg-black font-sans text-stone-100"
    >
      <MusterScene key={session.id} session={session} running={running} />

      <div className="pointer-events-none absolute left-4 top-4 rounded-lg bg-black/45 px-4 py-3 text-sm leading-6 backdrop-blur-sm">
        <div className="text-lg font-semibold">
          Yarded {hud?.yarded ?? 0} / {hud?.total ?? session.herd.count}
        </div>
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
            Gate {Math.round(hud.gateDist)} m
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

      {running && !demo && coachOn && tip && (
        <div
          className={`pointer-events-none absolute rounded-xl bg-[#1f1d18]/80 text-center text-stone-100 shadow-xl backdrop-blur-sm ${
            // On a phone, sit to the right of the thumb stick.
            IS_TOUCH
              ? "bottom-4 left-48 right-3 px-3 py-2 text-[13px] leading-5"
              : "bottom-14 left-1/2 w-[min(92vw,620px)] -translate-x-1/2 px-5 py-3 text-[15px] leading-6"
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
          coachOn={coachOn}
          onPause={() => setRunning(false)}
          onToggleCoach={toggleCoach}
          onGuide={() => {
            setRunning(false);
            setGuideOpen(true);
          }}
        />
      )}

      {running && !demo && !IS_TOUCH && (
        <div className="pointer-events-none absolute bottom-4 left-1/2 -translate-x-1/2 rounded-full bg-black/40 px-4 py-1.5 text-xs text-stone-300">
          W/S{" "}
          {session.riderKind === "horse" ? "urge / check" : "throttle / brake"}{" "}
          · A/D steer · mouse look · C coach {coachOn ? "on" : "off"} · H guide
          · Esc pause
        </div>
      )}

      {!running && (
        <div className="absolute inset-0 flex items-center justify-center bg-black/35">
          <div className="w-[min(92vw,420px)] rounded-2xl bg-[#25231e]/90 p-6 text-center shadow-2xl">
            <h1 className="text-2xl font-semibold">Mustering Demo</h1>
            <p className="mt-2 text-sm text-stone-300">
              Gather the scattered mob and walk them through the gate into the
              yard. Steady pressure from behind keeps them together; push too
              hard and they split. Watch the edges: if a weaner stands head-up
              facing out, ease off or be ready to head it.
            </p>
            <div className="mt-5 flex justify-center gap-2">
              {(Object.keys(RIDERS) as RiderKind[]).map((k) => (
                <button
                  key={k}
                  onClick={() => k !== session.riderKind && switchRider(k)}
                  className={`rounded-full px-4 py-1.5 text-sm ${
                    session.riderKind === k
                      ? "bg-amber-500 text-black"
                      : "bg-stone-700 hover:bg-stone-600"
                  }`}
                >
                  {RIDERS[k].label}
                </button>
              ))}
            </div>
            <button
              onClick={start}
              className="mt-5 w-full rounded-full bg-amber-500 py-3 font-semibold text-black hover:bg-amber-400"
            >
              {session.elapsed > 0 ? "Keep riding" : "Ride"}
            </button>
            <button
              onClick={startDemo}
              className="mt-2 w-full rounded-full border border-amber-500/70 py-2.5 font-semibold text-amber-300 hover:bg-amber-500/10"
            >
              Watch the demo
            </button>
            <label className="mt-4 flex cursor-pointer items-center justify-center gap-2 text-sm text-stone-300">
              <input
                type="checkbox"
                checked={coachOn}
                onChange={toggleCoach}
                className="accent-amber-500"
              />
              Coach tips while riding
            </label>
            <div className="mt-3 flex justify-center gap-4 text-xs text-stone-400">
              <button
                onClick={() => switchRider(session.riderKind)}
                className="hover:text-stone-200"
              >
                New muster
              </button>
              <button
                onClick={() => setGuideOpen(true)}
                className="hover:text-stone-200"
              >
                Guide
              </button>
            </div>
            <p className="mt-4 text-[10px] leading-4 text-stone-500">
              Brahman cattle model by kunyong_Chen (Sketchfab), CC BY 4.0. Horse
              by WildMesh 3D (Sketchfab), CC BY-NC 4.0, demo use only. Textures
              and sky from Poly Haven (CC0).
            </p>
          </div>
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

      {guideOpen && <GuidePopup onClose={() => setGuideOpen(false)} />}
    </div>
  );
}

/** Where the gate is from the saddle, so you can find the yard without a map. */
function gateBearing(s: Session): { gateAngle: number; gateDist: number } {
  const r = s.riderState;
  const dx = s.world.gate.x - r.x;
  const dz = s.world.gate.z - r.z;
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
