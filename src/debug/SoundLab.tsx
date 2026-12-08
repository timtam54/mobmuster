import { useEffect, useRef, useState } from "react";
import { bedUrl, ENGINE_BEDS, engineSound } from "@/src/game/audio/engineSound";

/** The raw motorcycle recordings (dev only: this page isn't in the production build). */
const RECORDINGS = Object.entries(
  import.meta.glob("/assets-src/engine/*.{mp3,wav}", { query: "?url", import: "default", eager: true }) as Record<
    string,
    string
  >,
)
  .map(([path, url]) => ({ name: path.split("/").pop()!.replace(/\.(mp3|wav)$/, ""), url }))
  .sort((a, b) => a.name.localeCompare(b.name));

/** The one the game's loops come from now. */
/** The recording the game's engine is cut from. */
const IN_USE = "crm250-onboard";

/**
 * Pick the bike sound by ear: play every recording, and try the in-game
 * engine with a throttle and speed.
 */
export default function SoundLab() {
  const [started, setStarted] = useState(false);
  const [throttle, setThrottle] = useState(0);
  const [speed, setSpeed] = useState(0);
  const [autoRev, setAutoRev] = useState(false);
  const live = useRef({ throttle: 0, speed: 0, autoRev: false });
  useEffect(() => {
    live.current = { throttle, speed, autoRev };
  }, [throttle, speed, autoRev]);

  useEffect(() => {
    if (!started) return;
    engineSound.setRunning(true);
    let raf = 0;
    let last = performance.now();
    let t = 0;
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      t += dt;
      const l = live.current;
      // Auto: blip the throttle on and off every couple of seconds, standing still.
      const thr = l.autoRev ? (t % 2.4 < 0.8 ? 1 : 0) : l.throttle;
      engineSound.update(thr, l.autoRev ? 0 : l.speed, dt);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      engineSound.setRunning(false);
    };
  }, [started]);

  return (
    <div className="min-h-screen bg-[#1f1e1a] p-6 font-sans text-stone-200">
      <h1 className="text-2xl font-semibold">Bike sound lab</h1>
      <p className="mt-1 max-w-2xl text-sm text-stone-400">
        The game's engine is the on-board recording of a Honda CRM250 trail bike: its idle and a stretch of riding,
        looped and faded between. Below are the original recordings.
      </p>

      <section className="mt-6 max-w-2xl rounded-xl bg-black/30 p-4">
        <h2 className="font-semibold text-amber-400">The engine in the game now</h2>
        <p className="mt-2 text-xs text-stone-400">
          Two stretches of the on-board recording, looped: idling, and riding along. The game fades between them and
          nudges the pitch a little with speed.
        </p>
        <ul className="mt-2 space-y-1">
          {ENGINE_BEDS.map((b) => (
            <li key={b.file} className="flex items-center gap-3 text-xs">
              <span className="w-28">{b.label}</span>
              <audio controls loop preload="none" src={bedUrl(b.file)} className="h-7 flex-1" />
            </li>
          ))}
        </ul>
        {!started ? (
          <button
            onClick={() => {
              engineSound.unlock();
              setStarted(true);
            }}
            className="mt-3 rounded-full bg-amber-500 px-5 py-2 font-semibold text-black"
          >
            Start the engine
          </button>
        ) : (
          <div className="mt-3 space-y-3 text-sm">
            <label className="block">
              Throttle {Math.round(throttle * 100)}%
              <input type="range" min={0} max={1} step={0.01} value={throttle} onChange={(e) => setThrottle(Number(e.target.value))} className="w-full accent-amber-500" />
            </label>
            <label className="block">
              Road speed {Math.round(speed * 3.6)} km/h
              <input type="range" min={0} max={11.5} step={0.1} value={speed} onChange={(e) => setSpeed(Number(e.target.value))} className="w-full accent-amber-500" />
            </label>
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={autoRev} onChange={(e) => setAutoRev(e.target.checked)} className="accent-amber-500" />
              Blip the throttle standing still (every 2.4 s)
            </label>
          </div>
        )}
      </section>

      <section className="mt-6 max-w-2xl">
        <h2 className="font-semibold text-amber-400">The recordings ({RECORDINGS.length})</h2>
        <ul className="mt-2 space-y-2">
          {RECORDINGS.map((r) => (
            <li key={r.name} className="flex items-center gap-3 rounded-lg bg-black/25 px-3 py-2">
              <span className="w-28 font-mono text-sm">
                {r.name}
                {r.name === IN_USE && <span className="ml-1 text-xs text-amber-400">(in use)</span>}
              </span>
              <audio controls preload="none" src={r.url} className="h-8 flex-1" />
            </li>
          ))}
        </ul>
        <p className="mt-4 text-xs text-stone-500">
          Recordings: Honda CRM250 by martian on Freesound (on-board CC0; kick-start CC BY 4.0).
        </p>
      </section>
    </div>
  );
}
