import { useCallback, useEffect, useRef, useState } from "react";
import { createBike } from "@/src/riders/bike";
import { createRiderState, toPressureSource, type RiderControls } from "@/src/riders/types";
import { cloneConfig, HERD_CONFIG, type HerdConfig } from "@/src/sim/config";
import { BREAK_ALERT, BREAK_BOLT, BREAK_RETURN } from "@/src/sim/breakaway";
import { createHerd, stepHerd, TROTTING, GRAZING, type Herd } from "@/src/sim/herd";
import { measureHerd, type HerdMetrics } from "@/src/sim/metrics";
import { createWorld, hasObstacles, moveWithFences, pushOutOfObstacles, type Rocks, type Timber, type World } from "@/src/sim/world";
import { loadTuning, saveTuning } from "@/src/game/tuning";
import { loadSetup, MOB_SIZE_MAX, saveSetup } from "@/src/game/setup";
import { GuidePopup } from "@/src/game/GuidePopup";
import { currentUser, forgetUser, pickerSkipped, skipPicker } from "@/src/game/profile";
import { WhoPicker } from "@/src/game/WhoPicker";

type ColourMode = "coat" | "state" | "agitation";

const COAT_COLOURS = ["#d8d2c4", "#a5552e", "#3a2f29"];
const STATE_COLOURS = ["#7a8a5a", "#e0c040", "#e04a2a"];

/** Sliders shown in the tuning panel: [key, min, max, step]. */
const TUNABLES: [keyof HerdConfig, number, number, number][] = [
  ["flightRadius", 4, 40, 1],
  ["balanceAngle", 45, 135, 5],
  ["driveForwardBias", 0, 1, 0.05],
  ["walkSpeed", 0.5, 2.5, 0.05],
  ["runSpeed", 2, 10, 0.5],
  ["drivePressureGain", 0, 4, 0.1],
  ["driveDecay", 0, 0.5, 0.01],
  ["driveContagion", 0, 3, 0.1],
  ["startQuorum", 0, 1, 0.05],
  ["agitationGain", 0, 0.3, 0.01],
  ["agitationSpeedFactor", 0, 4, 0.1],
  ["agitationCloseFactor", 0, 10, 0.5],
  ["agitationDecay", 0, 0.3, 0.01],
  ["agitationContagion", 0, 2, 0.05],
  ["scatterThreshold", 0.1, 1, 0.05],
  ["separationWeight", 0, 6, 0.1],
  ["cohesionWeight", 0, 0.5, 0.01],
  ["alignmentWeight", 0, 3, 0.05],
  ["followWeight", 0, 3, 0.05],
  ["followConeAngle", 10, 90, 5],
  ["gateFunnelWeight", 0, 6, 0.1],
  ["breakRate", 0, 1, 0.02],
  ["breakSettleTime", 10, 400, 10],
  ["breakJoinChance", 0, 1, 0.05],
  ["breakHeadOffDistance", 5, 60, 1],
  ["breakTurnLearn", 0, 1, 0.05],
  ["breakEscapeLearn", 0, 1, 0.05],
  ["trainRate", 0, 0.1, 0.005],
  ["trainedFollowBoost", 0, 2, 0.1],
  ["trainedCalm", 0, 1, 0.05],
  ["trainedRollIn", 0, 3, 0.1],
  ["leadRollDistance", 5, 50, 1],
  ["leadPaceLearn", 0, 0.15, 0.01],
  ["mismotherDistance", 10, 60, 1],
  ["motherReturnWeight", 0, 4, 0.1],
  ["momentumGain", 0, 0.1, 0.005],
  ["momentumHold", 0, 1, 0.05],
  ["workedDistance", 20, 200, 5],
  ["arriveDistance", 2, 30, 1],
  ["shadeDelay", 10, 300, 10],
  ["waterWeight", 0, 2, 0.05],
  ["yardDrawBoost", 0, 3, 0.1],
];

/**
 * Each behaviour as a switch: off sets its settings to these values, on puts back the defaults.
 * Handy for finding which habit is causing something odd. Its name opens the Clancy video that
 * shows it (VidRec id, on the Modelling Cattle from Videos page).
 */
const HABITS: { label: string; hint: string; video?: number; obs?: string; off: Partial<HerdConfig> }[] = [
  { label: "Ringing", hint: "circling the mob sets it milling", video: 41, off: { millWeight: 0 } },
  { label: "Ringing trains them", hint: "rung cattle tuck in and test less", video: 75, off: { trainRate: 0, trainSpread: 0 } },
  { label: "Rolling the lead", hint: "a fast lead turned back comes away slower", video: 43, off: { leadRollDistance: 0 } },
  { label: "Mothering", hint: "cows go back for lost calves", video: 107, off: { motherReturnWeight: 0, mismotherAgitation: 0 } },
  { label: "Walking mindset", hint: "a mob walked on keeps walking", video: 125, off: { momentumGain: 0 } },
  { label: "Drift to water", hint: "left alone, they head for the dam", video: 119, off: { waterWeight: 0 } },
  { label: "Drift to shade", hint: "left alone, they camp under trees", video: 49, off: { shadeWeight: 0 } },
  { label: "Hiding in timber", hint: "a rider behind a tree is out of sight", video: 50, off: { timberHidePressure: 1 } },
  { label: "Pull to the yard", hint: "cattle already in draw the rest", video: 48, off: { yardDrawBoost: 0 } },
  { label: "Breakaways", hint: "cattle break out of the mob", video: 115, off: { breakRate: 0 } },
  {
    label: "Leave water and shade once moving",
    hint: "a mob being moved walks past them",
    obs: "leave-water-shade",
    off: { handledSpread: 1e6 },
  },
  { label: "Mobs merge within 80 m", hint: "nearby mobs draw into one", obs: "mobs-merge", off: { mergeWeight: 0 } },
];

/** The muster layout being tuned: mob size, timber and yards (same choices as the game's Muster setup). */
interface Layout {
  mobSize: number;
  timber: Timber;
  rocks: Rocks;
  yards: 1 | 2;
}

function buildWorld(l: Layout, seed: number): World {
  return createWorld({
    yards: l.yards,
    timber: l.timber,
    rocks: l.rocks,
    water: true,
    seed,
    finalYardSize: Math.max(30, Math.ceil(Math.sqrt(l.mobSize * 2.5))),
  });
}

interface Hud {
  metrics: HerdMetrics;
  time: number;
  fps: number;
  simMs: number;
  riderKmh: number;
  breaks: Herd["brk"]["stats"];
}

export default function HerdDebug() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  // Starts from the tuning saved in this browser, if any.
  const configRef = useRef<HerdConfig>(cloneConfig(loadTuning()));
  const [savedJson, setSavedJson] = useState(() => JSON.stringify(loadTuning()));
  const [saveFailed, setSaveFailed] = useState(false);
  const [toast, setToast] = useState(0);
  const herdRef = useRef<Herd | null>(null);
  const seedRef = useRef(1);
  const resetRef = useRef<() => void>(() => {});
  // The same mob size, timber and yards as the game's Muster setup (one shared setting).
  const layoutRef = useRef<Layout>(
    (() => {
      const s = loadSetup();
      return { mobSize: Math.min(s.mobSize, MOB_SIZE_MAX), timber: s.timber, rocks: s.rocks, yards: s.yards };
    })(),
  );
  const [layout, setLayout] = useState<Layout>(layoutRef.current);
  const [trees, setTrees] = useState(0);
  const [rocks, setRocks] = useState(0);
  const optsRef = useRef({ paused: false, timeScale: 1, colour: "coat" as ColourMode, zones: false, follow: false });

  const [hud, setHud] = useState<Hud | null>(null);
  const [opts, setOpts] = useState(optsRef.current);
  const [, forceRender] = useState(0);
  const [copied, setCopied] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [user] = useState(currentUser);
  const [pickerOff, setPickerOff] = useState(pickerSkipped);

  const updateOpts = useCallback((patch: Partial<typeof opts>) => {
    optsRef.current = { ...optsRef.current, ...patch };
    setOpts(optsRef.current);
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current!;
    const ctx = canvas.getContext("2d")!;
    let world = buildWorld(layoutRef.current, seedRef.current);
    const bike = createBike();
    let rider = createRiderState();
    const keys = new Set<string>();
    let raf = 0;
    let last = performance.now();
    let frames = 0;
    let fpsTimer = 0;
    let fps = 0;
    let simMs = 0;
    let zoom = 1;

    const reset = () => {
      world = buildWorld(layoutRef.current, seedRef.current);
      setTrees(world.trees.length);
      setRocks(world.rocks.length);
      configRef.current.count = layoutRef.current.mobSize;
      herdRef.current = createHerd(configRef.current, world, seedRef.current);
      // Start at the gate end of the paddock, facing the mob.
      rider = createRiderState(0, world.paddock.minZ + 30, 0);
    };
    resetRef.current = reset;
    reset();

    const onKey = (e: KeyboardEvent, down: boolean) => {
      if ((e.target as HTMLElement)?.tagName === "INPUT") return;
      const k = e.key.toLowerCase();
      if (["arrowup", "arrowdown", "arrowleft", "arrowright", " "].includes(k)) e.preventDefault();
      if (down) keys.add(k);
      else keys.delete(k);
      if (!down) return;
      if (k === "r") {
        seedRef.current++;
        reset();
      } else if (k === "p") updateOpts({ paused: !optsRef.current.paused });
      else if (k === "f") updateOpts({ follow: !optsRef.current.follow });
      else if (k === "z") updateOpts({ zones: !optsRef.current.zones });
      else if (k === "1" || k === "2" || k === "4") updateOpts({ timeScale: Number(k) });
    };
    const kd = (e: KeyboardEvent) => onKey(e, true);
    const ku = (e: KeyboardEvent) => onKey(e, false);
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      zoom = Math.min(8, Math.max(1, zoom * (e.deltaY < 0 ? 1.15 : 1 / 1.15)));
    };
    window.addEventListener("keydown", kd);
    window.addEventListener("keyup", ku);
    canvas.addEventListener("wheel", onWheel, { passive: false });

    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      frames++;
      fpsTimer += dt;
      const o = optsRef.current;
      const herd = herdRef.current!;

      if (!o.paused) {
        const controls: RiderControls = {
          throttle: keys.has("w") || keys.has("arrowup") ? 1 : 0,
          brake: keys.has("s") || keys.has("arrowdown") || keys.has(" ") ? 1 : 0,
          steer: (keys.has("d") || keys.has("arrowright") ? 1 : 0) - (keys.has("a") || keys.has("arrowleft") ? 1 : 0),
        };
        const t0 = performance.now();
        for (let s = 0; s < o.timeScale; s++) {
          const px = rider.x;
          const pz = rider.z;
          bike.step(rider, controls, dt);
          let moved = moveWithFences(world, px, pz, rider.x, rider.z, 1);
          if (hasObstacles(world)) moved = pushOutOfObstacles(world, moved.x, moved.z, 0.8);
          if (moved.x === px && moved.z === pz && (rider.x !== px || rider.z !== pz)) rider.speed = 0;
          rider.x = moved.x;
          rider.z = moved.z;
          stepHerd(herd, [toPressureSource(rider, bike)], dt);
        }
        simMs = simMs * 0.9 + (performance.now() - t0) * 0.1;
      }

      draw(ctx, canvas, world, herd, rider, o, zoom);

      if (fpsTimer >= 0.25) {
        fps = frames / fpsTimer;
        frames = 0;
        fpsTimer = 0;
        setHud({ metrics: measureHerd(herd), time: herd.time, fps, simMs, riderKmh: Math.abs(rider.speed) * 3.6, breaks: { ...herd.brk.stats } });
      }
    };
    raf = requestAnimationFrame(frame);

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("keydown", kd);
      window.removeEventListener("keyup", ku);
      canvas.removeEventListener("wheel", onWheel);
    };
  }, [updateOpts]);

  const changeLayout = (patch: Partial<Layout>) => {
    layoutRef.current = { ...layoutRef.current, ...patch };
    setLayout(layoutRef.current);
    // Shared with the game: a paddock muster with this mob, timber and yards.
    saveSetup({ ...loadSetup(), ...layoutRef.current, exercise: "paddock" });
    setToast(Date.now());
    resetRef.current();
  };

  const cfg = configRef.current;
  // Mob size is part of the muster setup, not the tuning.
  const changed = (Object.keys(cfg) as (keyof HerdConfig)[]).filter(
    (k) => k !== "count" && JSON.stringify(cfg[k]) !== JSON.stringify(HERD_CONFIG[k]),
  );
  const diffJson = JSON.stringify(Object.fromEntries(changed.map((k) => [k, cfg[k]])));

  // Save automatically a moment after any change (so dragging a slider saves once, at the end).
  useEffect(() => {
    if (diffJson === savedJson) return;
    const t = setTimeout(() => {
      const ok = saveTuning(JSON.parse(diffJson) as Partial<HerdConfig>);
      setSaveFailed(!ok);
      if (ok) {
        setSavedJson(diffJson);
        setToast(Date.now());
      }
    }, 400);
    return () => clearTimeout(t);
  }, [diffJson, savedJson]);

  // Hide the "Settings saved" note after a moment.
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(0), 1600);
    return () => clearTimeout(t);
  }, [toast]);

  const copyConfig = () => {
    const diff = Object.fromEntries(changed.map((k) => [k, cfg[k]]));
    void navigator.clipboard?.writeText(JSON.stringify(diff, null, 2));
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  const m = hud?.metrics;
  const largest = m?.groups[0];

  return (
    <div className="flex h-screen w-full overflow-hidden bg-[#2b2a24] font-mono text-xs text-stone-200">
      <div className="relative flex-1">
        <canvas ref={canvasRef} className="block h-full w-full" />
        <div
          role="status"
          aria-live="polite"
          className={`pointer-events-none absolute right-3 top-3 rounded-full bg-emerald-600 px-4 py-2 text-sm font-bold text-white shadow-lg transition-opacity duration-300 ${
            toast ? "opacity-100" : "opacity-0"
          }`}
        >
          ✓ Settings saved
        </div>
        <div className="pointer-events-none absolute left-3 top-3 space-y-0.5 rounded bg-black/60 p-3 leading-5">
          <div className="text-sm font-bold">
            Yarded {m?.yarded ?? 0} / {m?.total ?? 0} &nbsp; {formatTime(hud?.time ?? 0)}
          </div>
          <div>
            Rider {hud?.riderKmh.toFixed(0) ?? 0} km/h &nbsp; {hud?.fps.toFixed(0)} fps &nbsp; sim{" "}
            {hud?.simMs.toFixed(2)} ms
          </div>
          <div>
            {layout.mobSize} head · {trees} trees · {rocks} rocks · {layout.yards === 2 ? "holding yard + final yard" : "one yard"}
          </div>
          <div>
            grazing {m?.grazing} · walking {m?.walking} · trotting {m?.trotting}
          </div>
          <div>
            agitation mean {m?.meanAgitation.toFixed(2)} max {m?.maxAgitation.toFixed(2)}
          </div>
          <div>
            groups {m?.groups.length}: {m?.groups.slice(0, 6).map((g) => g.size).join(", ")}
            {(m?.groups.length ?? 0) > 6 ? " …" : ""}
          </div>
          <div>
            breakaways {hud?.breaks.breaks ?? 0} · turned {hud?.breaks.turned ?? 0} · got away {hud?.breaks.escaped ?? 0} ·
            defused {hud?.breaks.settled ?? 0}
          </div>
          <div>
            largest group length:width {largest?.elongation.toFixed(1)}
            {largest && largest.elongation > 4 ? " (strung out)" : ""}
          </div>
          {opts.paused && <div className="text-amber-300">PAUSED</div>}
        </div>
        <div className="pointer-events-none absolute bottom-3 left-3 rounded bg-black/60 p-3 leading-5 text-stone-300">
          W/S or ↑/↓ throttle/brake · A/D or ←/→ steer · R new herd · P pause · F follow · Z flight zones · 1/2/4
          speed · wheel zoom
        </div>
      </div>

      <aside className="w-72 shrink-0 overflow-y-auto border-l border-stone-700 bg-[#1f1e1a] p-3">
        <a href="/" className="mb-3 block rounded bg-amber-500 px-2 py-1.5 text-center font-bold text-black hover:bg-amber-400">
          ← Back to the game
        </a>
        <div className="mb-3 text-center text-stone-400">
          {user ? (
            <>
              Settings for <span className="font-semibold text-stone-100">{user}</span> ·{" "}
              <button type="button" onClick={forgetUser} className="text-amber-400 hover:text-amber-300">
                switch
              </button>
            </>
          ) : (
            <button type="button" onClick={() => setPickerOff(false)} className="text-amber-400 hover:text-amber-300">
              Who are you? Pick your name to save these settings
            </button>
          )}
        </div>
        <button
          type="button"
          onClick={() => setHelpOpen(true)}
          className="mb-3 block w-full rounded bg-stone-700 px-2 py-1.5 text-center font-bold text-stone-100 hover:bg-stone-600"
        >
          ? What's all this
        </button>
        <a
          href="/videos"
          className="mb-3 block rounded bg-stone-700 px-2 py-1.5 text-center font-bold text-stone-100 hover:bg-stone-600"
        >
          Modelling Cattle from Videos
        </a>
        <a
          href="/cattle"
          title="Look round each of the game's 3D models, and the cattle's gaits in slow motion"
          className="mb-3 block rounded bg-stone-700 px-2 py-1.5 text-center font-bold text-stone-100 hover:bg-stone-600"
        >
          3D models (cattle gaits, horse, bike, trees, rocks)
        </a>
        <div className="mb-3 space-y-2 rounded border border-stone-700 p-2">
          <div className="font-bold text-amber-400">Muster setup</div>
          <label className="block">
            <div className="flex justify-between">
              <span>mob size</span>
              <span>{layout.mobSize}</span>
            </div>
            <input
              type="range"
              min={20}
              max={MOB_SIZE_MAX}
              step={10}
              value={layout.mobSize}
              onChange={(e) => changeLayout({ mobSize: Number(e.target.value) })}
              className="w-full accent-amber-500"
            />
          </label>
          <div className="flex items-center gap-1">
            <span className="w-14">timber</span>
            {(["none", "scattered", "heavy"] as Timber[]).map((t) => (
              <button
                key={t}
                onClick={() => changeLayout({ timber: t })}
                className={`rounded px-2 py-1 ${layout.timber === t ? "bg-amber-600 text-black" : "bg-stone-700"}`}
              >
                {t}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-1">
            <span className="w-14">rocks</span>
            {(["none", "scattered", "lots"] as Rocks[]).map((r) => (
              <button
                key={r}
                onClick={() => changeLayout({ rocks: r })}
                className={`rounded px-2 py-1 ${layout.rocks === r ? "bg-amber-600 text-black" : "bg-stone-700"}`}
              >
                {r}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-1">
            <span className="w-14">yards</span>
            {([1, 2] as const).map((y) => (
              <button
                key={y}
                onClick={() => changeLayout({ yards: y })}
                className={`rounded px-2 py-1 ${layout.yards === y ? "bg-amber-600 text-black" : "bg-stone-700"}`}
              >
                {y === 1 ? "one" : "two (holding + final)"}
              </button>
            ))}
          </div>
        </div>
        <div className="mb-3 flex flex-wrap gap-1">
          {(["coat", "state", "agitation"] as ColourMode[]).map((c) => (
            <button
              key={c}
              onClick={() => updateOpts({ colour: c })}
              className={`rounded px-2 py-1 ${opts.colour === c ? "bg-amber-600 text-black" : "bg-stone-700"}`}
            >
              {c}
            </button>
          ))}
          <button
            onClick={() => updateOpts({ zones: !opts.zones })}
            className={`rounded px-2 py-1 ${opts.zones ? "bg-amber-600 text-black" : "bg-stone-700"}`}
          >
            zones
          </button>
          <button
            onClick={() => updateOpts({ follow: !opts.follow })}
            className={`rounded px-2 py-1 ${opts.follow ? "bg-amber-600 text-black" : "bg-stone-700"}`}
          >
            follow
          </button>
        </div>
        <div className="mb-3 flex gap-1">
          <button
            className="rounded bg-stone-700 px-2 py-1"
            onClick={() => {
              seedRef.current++;
              resetRef.current();
            }}
          >
            new herd
          </button>
          <button className="rounded bg-stone-700 px-2 py-1" onClick={() => resetRef.current()}>
            restart
          </button>
          <button
            className="rounded bg-stone-700 px-2 py-1"
            onClick={() => {
              Object.assign(configRef.current, cloneConfig());
              forceRender((n) => n + 1);
            }}
          >
            defaults
          </button>
        </div>
        <div className="mb-2 text-stone-400">Habits</div>
        <div className="mb-3 space-y-1">
          {HABITS.map((hb) => {
            const keys = Object.keys(hb.off) as (keyof HerdConfig)[];
            const on = keys.some((k) => cfg[k] !== hb.off[k]);
            return (
              <div key={hb.label} className="flex items-stretch overflow-hidden rounded bg-stone-800">
                <a
                  href={hb.video ? `/videos?v=${hb.video}` : `/videos?obs=${hb.obs}`}
                  target="_blank"
                  rel="noreferrer"
                  title={hb.video ? `Watch Clancy's video on this: ${hb.hint}` : `Clancy's observation (no video): ${hb.hint}`}
                  className="flex-1 px-2 py-1 text-left hover:bg-stone-700"
                >
                  {hb.label} <span className="text-amber-400">▶</span>
                  <span className="block text-[10px] text-stone-500">{hb.hint}</span>
                </a>
                <button
                  type="button"
                  role="switch"
                  aria-checked={on}
                  aria-label={`${hb.label}: ${on ? "on" : "off"}`}
                  onClick={() => {
                    for (const k of keys) (configRef.current[k] as number) = (on ? hb.off[k] : HERD_CONFIG[k]) as number;
                    forceRender((n) => n + 1);
                  }}
                  className="px-2 hover:bg-stone-700"
                >
                  <span className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${on ? "bg-amber-500 text-stone-900" : "bg-stone-600 text-stone-300"}`}>
                    {on ? "ON" : "OFF"}
                  </span>
                </button>
              </div>
            );
          })}
        </div>
        <div className="mb-2 text-stone-400">Tuning (live)</div>
        {TUNABLES.map(([key, min, max, step]) => (
          <label key={key} className="mb-2 block">
            <div className="flex justify-between">
              <span className={changed.includes(key) ? "text-amber-400" : ""}>{key}</span>
              <span>{String(cfg[key])}</span>
            </div>
            <input
              type="range"
              min={min}
              max={max}
              step={step}
              value={cfg[key] as number}
              onChange={(e) => {
                (configRef.current[key] as number) = Number(e.target.value);
                forceRender((n) => n + 1);
              }}
              className="w-full accent-amber-500"
            />
          </label>
        ))}
        <div className="mt-2 rounded bg-stone-800 px-2 py-1.5 text-stone-400">
          ✓ Saves automatically{user ? ` for ${user}` : ""} · {changed.length ? `${changed.length} changed from defaults` : "all defaults"}
        </div>
        {saveFailed && <p className="mt-1 text-red-400">Couldn't save: this browser is blocking storage (private window?).</p>}
        <button className="mt-2 w-full rounded bg-stone-700 px-2 py-1" onClick={copyConfig} disabled={!changed.length}>
          {copied ? "copied" : `copy ${changed.length} changed values`}
        </button>
        <p className="mt-2 leading-4 text-stone-500">
          Changes save as you make them, in this browser, and are used here and in the game (not in Clancy's demo).
          To make them the defaults for everyone (Azure, the client), copy them and send them to be put in
          src/sim/config.ts. "defaults" puts everything back.
        </p>
        <button type="button" onClick={() => setHelpOpen(true)} className="mt-2 block text-left text-amber-400 hover:text-amber-300">
          What does all this mean?
        </button>
      </aside>
      {!user && !pickerOff && (
        <WhoPicker
          onSkip={() => {
            skipPicker();
            setPickerOff(true);
          }}
        />
      )}
      {helpOpen && <GuidePopup page="/herd-guide.html" title="Herd settings help" onClose={() => setHelpOpen(false)} />}
    </div>
  );
}

function formatTime(t: number): string {
  const m = Math.floor(t / 60);
  const s = Math.floor(t % 60);
  return `${m}:${s.toString().padStart(2, "0")}`;
}

function draw(
  ctx: CanvasRenderingContext2D,
  canvas: HTMLCanvasElement,
  world: ReturnType<typeof createWorld>,
  herd: Herd,
  rider: ReturnType<typeof createRiderState>,
  o: { colour: ColourMode; zones: boolean; follow: boolean },
  zoom: number,
) {
  const dpr = window.devicePixelRatio || 1;
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  if (canvas.width !== w * dpr || canvas.height !== h * dpr) {
    canvas.width = w * dpr;
    canvas.height = h * dpr;
  }
  const b = world.bounds;
  const fit = Math.min(w / (b.maxX - b.minX), h / (b.maxZ - b.minZ)) * 0.96;
  const scale = fit * zoom;
  const cx = o.follow || zoom > 1 ? rider.x : (b.minX + b.maxX) / 2;
  const cz = o.follow || zoom > 1 ? rider.z : (b.minZ + b.maxZ) / 2;

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = "#2b2a24";
  ctx.fillRect(0, 0, w, h);
  // World units from here: x right, z down (north up), metres.
  ctx.setTransform(dpr * scale, 0, 0, dpr * scale, dpr * (w / 2 - cx * scale), dpr * (h / 2 - cz * scale));

  const p = world.paddock;
  ctx.fillStyle = "#b39a5c";
  ctx.fillRect(p.minX, p.minZ, p.maxX - p.minX, p.maxZ - p.minZ);
  const y = world.yard;
  ctx.fillStyle = "#8f7a50";
  ctx.fillRect(y.minX, y.minZ, y.maxX - y.minX, y.maxZ - y.minZ);
  if (world.holding) {
    const hy = world.holding;
    ctx.fillStyle = "#a08a58";
    ctx.fillRect(hy.minX, hy.minZ, hy.maxX - hy.minX, hy.maxZ - hy.minZ);
  }

  // 50 m grid
  ctx.strokeStyle = "rgba(0,0,0,0.08)";
  ctx.lineWidth = 0.4;
  for (let gx = p.minX; gx <= p.maxX; gx += 50) line(ctx, gx, p.minZ, gx, p.maxZ);
  for (let gz = p.minZ; gz <= p.maxZ; gz += 50) line(ctx, p.minX, gz, p.maxX, gz);

  ctx.strokeStyle = "#f2ead8";
  ctx.lineWidth = Math.max(0.6, 1.5 / scale);
  for (const f of world.fences) line(ctx, f.ax, f.az, f.bx, f.bz);

  // Dams.
  ctx.fillStyle = "#4a6a7a";
  for (const d of world.water) {
    ctx.beginPath();
    ctx.arc(d.x, d.z, d.radius, 0, Math.PI * 2);
    ctx.fill();
  }
  // Logs and stumps.
  ctx.fillStyle = "#6b4f33";
  for (const d of world.deadwood) {
    for (const c of d.circles) {
      ctx.beginPath();
      ctx.arc(c.x, c.z, c.r, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  // Rocks.
  ctx.fillStyle = "#8a7d6b";
  for (const r of world.rocks) {
    ctx.beginPath();
    ctx.arc(r.x, r.z, r.radius, 0, Math.PI * 2);
    ctx.fill();
  }
  // Timber: canopy (blocks the cattle's sight of the rider) and trunk (blocks movement).
  for (const t of world.trees) {
    ctx.fillStyle = "rgba(60,95,40,0.35)";
    ctx.beginPath();
    ctx.arc(t.x, t.z, t.canopy * Math.SQRT1_2, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#3b2a1a";
    ctx.beginPath();
    ctx.arc(t.x, t.z, Math.max(t.trunk, 0.8 / scale), 0, Math.PI * 2);
    ctx.fill();
  }

  const c = herd.config;
  if (o.zones) {
    ctx.lineWidth = Math.max(0.15, 0.6 / scale);
    for (let i = 0; i < herd.count; i++) {
      const r = c.flightRadius * (1 + herd.temperament[i] * c.flightFreshScale) * (1 + herd.agitation[i] * c.flightAgitationScale);
      ctx.strokeStyle = herd.temperament[i] > 0.5 ? "rgba(255,120,60,0.25)" : "rgba(255,255,255,0.12)";
      ctx.beginPath();
      ctx.arc(herd.x[i], herd.z[i], r, 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  for (let i = 0; i < herd.count; i++) {
    const s = herd.size[i];
    const len = 2.2 * s;
    const wid = 0.9 * s;
    ctx.save();
    ctx.translate(herd.x[i], herd.z[i]);
    // Heading h faces (sin h, cos h); canvas rotate is clockwise from +x.
    ctx.rotate(Math.atan2(Math.cos(herd.heading[i]), Math.sin(herd.heading[i])));
    ctx.fillStyle =
      o.colour === "coat"
        ? COAT_COLOURS[herd.coat[i]]
        : o.colour === "state"
          ? STATE_COLOURS[herd.state[i]]
          : agitationColour(herd.agitation[i]);
    ctx.globalAlpha = herd.state[i] === GRAZING && o.colour === "coat" ? 0.8 : 1;
    ctx.fillRect(-len / 2, -wid / 2, len, wid);
    // head
    ctx.fillRect(len / 2 - 0.1, -wid * 0.3, 0.5 * s, wid * 0.6);
    const bs = herd.brk.state[i];
    if (bs === BREAK_ALERT || bs === BREAK_BOLT || bs === BREAK_RETURN) {
      // Breakaway markers: amber = the tell, red = bolting, green = turned back.
      ctx.strokeStyle = bs === BREAK_ALERT ? "#ffc020" : bs === BREAK_BOLT ? "#ff3020" : "#30d070";
      ctx.lineWidth = 0.5;
      ctx.strokeRect(-len / 2 - 0.4, -wid / 2 - 0.4, len + 0.8, wid + 0.8);
    } else if (herd.state[i] === TROTTING && o.colour === "coat") {
      ctx.strokeStyle = "#e04a2a";
      ctx.lineWidth = 0.3;
      ctx.strokeRect(-len / 2, -wid / 2, len, wid);
    }
    ctx.restore();
  }
  ctx.globalAlpha = 1;

  // Rider: base flight radius ring, body, heading.
  ctx.strokeStyle = "rgba(80,160,255,0.5)";
  ctx.lineWidth = Math.max(0.2, 0.8 / scale);
  ctx.beginPath();
  ctx.arc(rider.x, rider.z, c.flightRadius, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = "#3a8dff";
  ctx.beginPath();
  ctx.arc(rider.x, rider.z, Math.max(1.2, 3 / scale), 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "#3a8dff";
  ctx.lineWidth = Math.max(0.4, 1.5 / scale);
  line(ctx, rider.x, rider.z, rider.x + Math.sin(rider.heading) * 5, rider.z + Math.cos(rider.heading) * 5);
}

function line(ctx: CanvasRenderingContext2D, ax: number, az: number, bx: number, bz: number) {
  ctx.beginPath();
  ctx.moveTo(ax, az);
  ctx.lineTo(bx, bz);
  ctx.stroke();
}

function agitationColour(a: number): string {
  const r = Math.round(120 + 135 * a);
  const g = Math.round(200 - 150 * a);
  return `rgb(${r},${g},60)`;
}
