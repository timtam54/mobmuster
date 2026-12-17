import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { createBike } from "@/src/riders/bike";
import { createRiderState, toPressureSource, type RiderControls } from "@/src/riders/types";
import { cloneConfig, HERD_CONFIG, type HerdConfig } from "@/src/sim/config";
import { createHerd, stepHerd, type Herd } from "@/src/sim/herd";
import { measureHerd, type HerdMetrics, type MobGroup } from "@/src/sim/metrics";
import { createWorld, hasObstacles, moveWithFences, pushOutOfObstacles, type Rocks, type Timber, type World } from "@/src/sim/world";
import { loadTuning, saveTuning } from "@/src/game/tuning";
import { loadSetup, MOB_SIZE_MAX, saveSetup } from "@/src/game/setup";
import { GuidePopup } from "@/src/game/GuidePopup";
import { currentUser, forgetUser, pickerSkipped, skipPicker } from "@/src/game/profile";
import { WhoPicker } from "@/src/game/WhoPicker";
import { drawMap, type ColourMode } from "./map";
import { PRESETS, type Preset } from "./presets";
import { changedKeys, formatValue, GROUPS, HIGHLIGHT_CAPTIONS, SETTINGS, type Highlight, type Setting } from "./settings";
import { applySimple, describeSimple, readSimple, SIMPLE_SLIDERS, type SimpleSlider } from "./simple";

/**
 * Each behaviour as a switch: off sets its settings to these values, on puts back the defaults.
 * Handy for finding which habit is causing something odd. Its name opens the Clancy video that
 * shows it (VidRec id, on the Modelling Cattle from Videos page).
 */
const HABITS: { label: string; hint: string; video?: number; obs?: string; off: Partial<HerdConfig> }[] = [
  { label: "Ringing", hint: "circling the mob sets it milling", video: 41, off: { millWeight: 0 } },
  { label: "Ringing trains them", hint: "rung cattle tuck in and test less", video: 75, off: { trainRate: 0, trainSpread: 0 } },
  { label: "Rolling the lead", hint: "a fast lead turned back comes away slower", video: 43, off: { leadRollDistance: 0 } },
  { label: "Mothering", hint: "cows go back for lost calves", video: 97, off: { motherReturnWeight: 0, mismotherAgitation: 0 } },
  { label: "Walking mindset", hint: "a mob walked on keeps walking", video: 66, off: { momentumGain: 0 } },
  { label: "Drift to water", hint: "left alone, they head for the dam", video: 66, off: { waterWeight: 0 } },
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

/** Simple (a few plain sliders) or Advanced (every slider), remembered in this browser. */
type Mode = "simple" | "advanced";
const MODE_KEY = "muster-debug-mode";
const OPEN_KEY = "muster-debug-open";

function loadMode(): Mode {
  try {
    return localStorage.getItem(MODE_KEY) === "advanced" ? "advanced" : "simple";
  } catch {
    return "simple";
  }
}

/** Which Advanced groups are open (the first one, to start with). */
function loadOpenGroups(): string[] {
  try {
    const raw = localStorage.getItem(OPEN_KEY);
    return raw ? (JSON.parse(raw) as string[]) : [GROUPS[0].id];
  } catch {
    return [GROUPS[0].id];
  }
}

function remember(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Storage blocked (private window): it just won't be remembered.
  }
}

/** A human name for a changed setting: its slider's name, or the habit it belongs to. */
function changeLabel(key: keyof HerdConfig): string {
  const st = SETTINGS.get(key);
  if (st) return st.label;
  const hb = HABITS.find((h) => key in h.off);
  return hb ? `${hb.label} (habit)` : key;
}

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

function loadLayout(): Layout {
  const s = loadSetup();
  return { mobSize: Math.min(s.mobSize, MOB_SIZE_MAX), timber: s.timber, rocks: s.rocks, yards: s.yards };
}

const INITIAL_OPTS = {
  paused: false,
  timeScale: 1,
  colour: "coat" as ColourMode,
  zones: false,
  follow: false,
  // What the hovered slider controls, drawn on the map.
  highlight: null as Highlight | null,
};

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
  // Starts from the tuning saved in this browser, if any. The sim reads configRef (changed in
  // place, live); cfg is a copy of it for drawing the panel.
  const [cfg, setCfg] = useState<HerdConfig>(() => cloneConfig(loadTuning()));
  const configRef = useRef<HerdConfig>(cfg);
  const [savedJson, setSavedJson] = useState(() => JSON.stringify(loadTuning()));
  const [saveFailed, setSaveFailed] = useState(false);
  const [toast, setToast] = useState(0);
  const herdRef = useRef<Herd | null>(null);
  const seedRef = useRef(1);
  const resetRef = useRef<() => void>(() => {});
  // The mobs found at the last read-out, for drawing merge halos and head counts.
  const groupsRef = useRef<MobGroup[]>([]);
  // The same mob size, timber and yards as the game's Muster setup (one shared setting).
  const [layout, setLayout] = useState<Layout>(loadLayout);
  const layoutRef = useRef<Layout>(layout);
  const [trees, setTrees] = useState(0);
  const [rocks, setRocks] = useState(0);
  const [opts, setOpts] = useState(INITIAL_OPTS);
  const optsRef = useRef(opts);

  const [hud, setHud] = useState<Hud | null>(null);
  const [copied, setCopied] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [user] = useState(currentUser);
  const [pickerOff, setPickerOff] = useState(pickerSkipped);
  const [mode, setMode] = useState<Mode>(loadMode);
  const [openGroups, setOpenGroups] = useState<string[]>(loadOpenGroups);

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
      groupsRef.current = [];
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

      drawMap(ctx, canvas, world, herd, rider, o, zoom, groupsRef.current);

      if (fpsTimer >= 0.25) {
        fps = frames / fpsTimer;
        frames = 0;
        fpsTimer = 0;
        const metrics = measureHerd(herd);
        groupsRef.current = metrics.groups;
        setHud({ metrics, time: herd.time, fps, simMs, riderKmh: Math.abs(rider.speed) * 3.6, breaks: { ...herd.brk.stats } });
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
    setToast((t) => t + 1);
    resetRef.current();
  };

  /** Change some settings live (autosave picks them up). */
  const setValues = (patch: Partial<HerdConfig>) => {
    Object.assign(configRef.current, patch);
    setCfg({ ...configRef.current });
  };

  const resetAll = () => setValues(cloneConfig({ count: configRef.current.count }));

  /** A preset over the defaults; the herd starts again so its mob make-up takes effect. */
  const applyPreset = (p: Preset) => {
    setValues(cloneConfig({ ...p.config, count: configRef.current.count }));
    if (p.mobSize && p.mobSize !== layoutRef.current.mobSize) changeLayout({ mobSize: p.mobSize });
    else resetRef.current();
  };

  const changeMode = (m: Mode) => {
    setMode(m);
    remember(MODE_KEY, m);
  };

  const toggleGroup = (id: string) => {
    const next = openGroups.includes(id) ? openGroups.filter((g) => g !== id) : [...openGroups, id];
    setOpenGroups(next);
    remember(OPEN_KEY, JSON.stringify(next));
  };

  /** Hovering or focusing a control lights up what it does on the map. */
  const shows = (h?: Highlight) =>
    h
      ? {
          onMouseEnter: () => updateOpts({ highlight: h }),
          onMouseLeave: () => updateOpts({ highlight: null }),
          onFocus: () => updateOpts({ highlight: h }),
          onBlur: () => updateOpts({ highlight: null }),
        }
      : {};

  const changed = changedKeys(cfg);
  const diffJson = JSON.stringify(Object.fromEntries(changed.map((k) => [k, cfg[k]])));
  const activePreset = PRESETS.find((p) => {
    const pc = cloneConfig(p.config);
    return JSON.stringify(Object.fromEntries(changedKeys(pc).map((k) => [k, pc[k]]))) === diffJson;
  });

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
    // On a phone: the map across the top, the panel full width below it; side by side on wider screens.
    <div className="flex h-screen w-full flex-col overflow-hidden bg-[#2b2a24] font-sans text-[13px] text-stone-200 antialiased md:flex-row">
      <div className="relative h-[38vh] min-w-0 shrink-0 md:h-auto md:flex-1">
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
        <div className="pointer-events-none absolute left-3 top-3 hidden space-y-0.5 rounded-lg md:block bg-[#1f1e1a]/85 p-3 text-xs leading-5 tabular-nums shadow-lg">
          <div className="text-sm font-bold text-stone-50">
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
          {opts.paused && <div className="font-semibold text-amber-300">PAUSED</div>}
        </div>
        {opts.highlight && (
          <div className="pointer-events-none absolute inset-x-3 bottom-14 flex justify-center">
            <div className="rounded-lg bg-[#1f1e1a]/90 px-3 py-2 text-center text-sm text-amber-200 shadow-lg ring-1 ring-amber-500/40">
              {HIGHLIGHT_CAPTIONS[opts.highlight]}
            </div>
          </div>
        )}
        <div className="pointer-events-none absolute bottom-3 left-3 hidden rounded-lg md:block bg-[#1f1e1a]/85 px-3 py-2 text-xs leading-5 text-stone-300">
          W/S or ↑/↓ throttle/brake · A/D or ←/→ steer · R new herd · P pause · F follow · Z flight zones · 1/2/4
          speed · wheel zoom
        </div>
      </div>

      <aside className="min-h-0 w-full flex-1 space-y-3 overflow-y-auto border-t border-stone-700/70 bg-[#1f1e1a] p-3 leading-snug md:w-[22rem] md:flex-none md:shrink-0 md:border-l md:border-t-0">
        <a href="/" className="block rounded-full bg-amber-500 px-3 py-2 text-center font-semibold text-black hover:bg-amber-400">
          ← Back to the game
        </a>
        <div className="text-center text-stone-400">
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
          className="block w-full rounded-lg bg-stone-700 px-2 py-1.5 text-center font-semibold text-stone-100 hover:bg-stone-600"
        >
          ? What's all this
        </button>
        <div className="grid grid-cols-2 gap-2 text-xs">
          <a href="/videos" className="rounded-lg bg-stone-800 px-2 py-1.5 text-center text-stone-200 hover:bg-stone-700">
            Modelling Cattle from Videos
          </a>
          <a
            href="/cattle"
            title="Look round each of the game's 3D models, and the cattle's gaits in slow motion"
            className="rounded-lg bg-stone-800 px-2 py-1.5 text-center text-stone-200 hover:bg-stone-700"
          >
            3D models (gaits, horse, bike, trees, rocks)
          </a>
        </div>

        <div role="radiogroup" aria-label="How much to show" className="flex rounded-full bg-black/30 p-1">
          {(["simple", "advanced"] as Mode[]).map((md) => (
            <button
              key={md}
              type="button"
              role="radio"
              aria-checked={mode === md}
              onClick={() => changeMode(md)}
              className={`flex-1 rounded-full px-3 py-1.5 font-semibold transition-colors ${
                mode === md ? "bg-amber-500 text-black" : "text-stone-300 hover:bg-white/10"
              }`}
            >
              {md === "simple" ? "Simple" : "Advanced"}
            </button>
          ))}
        </div>
        <p className="-mt-1 px-1 text-xs text-stone-400">
          {mode === "simple"
            ? "A few plain sliders that each move several settings together."
            : "Every setting, grouped. Point at a slider to see what it does on the map."}
        </p>

        <Section title="Start from">
          <div className="grid grid-cols-2 gap-2">
            {PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => applyPreset(p)}
                aria-pressed={activePreset === p}
                className={`rounded-lg px-2 py-1.5 text-left transition-colors ${
                  activePreset === p ? "bg-amber-500 text-black" : "bg-stone-800 text-stone-100 hover:bg-stone-700"
                }`}
              >
                <span className="block font-semibold">{p.label}</span>
                <span className={`block text-[11px] leading-tight ${activePreset === p ? "text-black/70" : "text-stone-400"}`}>{p.note}</span>
              </button>
            ))}
          </div>
        </Section>

        <Section
          title={changed.length ? `Changed from defaults (${changed.length})` : "Changed from defaults"}
          action={
            changed.length > 0 && (
              <button type="button" onClick={resetAll} className="text-xs text-amber-400 hover:text-amber-300">
                reset all
              </button>
            )
          }
        >
          {changed.length === 0 ? (
            <p className="text-xs text-stone-400">Nothing: everything is as Clancy set it.</p>
          ) : (
            <ul className="max-h-48 space-y-0.5 overflow-y-auto pr-1">
              {changed.map((k) => (
                <li key={k} className="flex items-center gap-2 rounded px-1 py-0.5 hover:bg-white/5" {...shows(SETTINGS.get(k)?.shows)}>
                  <span className="min-w-0 flex-1 truncate" title={k}>
                    {changeLabel(k)}
                  </span>
                  <span className="font-mono text-xs tabular-nums text-amber-300">{formatValue(cfg[k])}</span>
                  <span className="font-mono text-[11px] tabular-nums text-stone-500">was {formatValue(HERD_CONFIG[k])}</span>
                  <ResetButton label={changeLabel(k)} onClick={() => setValues({ [k]: HERD_CONFIG[k] })} />
                </li>
              ))}
            </ul>
          )}
        </Section>

        {mode === "simple" ? (
          <Section title="How the cattle behave">
            <div className="space-y-3">
              {SIMPLE_SLIDERS.map((sl) => (
                <SimpleRow key={sl.id} sl={sl} cfg={cfg} onChange={setValues} hover={shows(sl.shows)} />
              ))}
            </div>
            <p className="mt-2 text-xs text-stone-500">Each slider moves a few settings together; Advanced shows them one by one.</p>
          </Section>
        ) : (
          <div className="space-y-2">
            {GROUPS.map((g) => {
              const open = openGroups.includes(g.id);
              const nChanged = g.settings.filter((st) => changed.includes(st.key)).length;
              return (
                <div key={g.id} className="rounded-xl border border-stone-700/70 bg-[#25231e]">
                  <button
                    type="button"
                    aria-expanded={open}
                    onClick={() => toggleGroup(g.id)}
                    {...shows(g.shows)}
                    className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left hover:bg-white/5"
                  >
                    <span className={`text-stone-500 transition-transform ${open ? "rotate-90" : ""}`}>▶</span>
                    <span className="flex-1 font-semibold text-amber-400">{g.title}</span>
                    {nChanged > 0 && <span className="rounded-full bg-amber-500/20 px-2 text-[11px] text-amber-300">{nChanged} changed</span>}
                  </button>
                  {open && (
                    <div className="space-y-3 px-3 pb-3">
                      {g.note && <p className="text-xs text-stone-400">{g.note}</p>}
                      {g.settings.map((st) => (
                        <AdvancedRow
                          key={st.key}
                          st={st}
                          value={cfg[st.key] as number}
                          changed={changed.includes(st.key)}
                          onChange={(v) => setValues({ [st.key]: v })}
                          hover={shows(st.shows)}
                        />
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        <Section title="Habits">
          <p className="mb-2 text-xs text-stone-400">Switch a habit off to see what it's doing. Its name opens Clancy's video.</p>
          <div className="space-y-1">
            {HABITS.map((hb) => {
              const keys = Object.keys(hb.off) as (keyof HerdConfig)[];
              const on = keys.some((k) => cfg[k] !== hb.off[k]);
              return (
                <div key={hb.label} className="flex items-stretch overflow-hidden rounded-lg bg-stone-800">
                  <a
                    href={hb.video ? `/videos?v=${hb.video}` : `/videos?obs=${hb.obs}`}
                    target="_blank"
                    rel="noreferrer"
                    title={hb.video ? `Watch Clancy's video on this: ${hb.hint}` : `Clancy's observation (no video): ${hb.hint}`}
                    className="flex-1 px-2 py-1 text-left hover:bg-stone-700"
                  >
                    {hb.label} <span className="text-amber-400">▶</span>
                    <span className="block text-[11px] text-stone-400">{hb.hint}</span>
                  </a>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={on}
                    aria-label={`${hb.label}: ${on ? "on" : "off"}`}
                    onClick={() => setValues(Object.fromEntries(keys.map((k) => [k, on ? hb.off[k] : HERD_CONFIG[k]])))}
                    className="px-2 hover:bg-stone-700"
                  >
                    <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${on ? "bg-amber-500 text-stone-900" : "bg-stone-600 text-stone-300"}`}>
                      {on ? "ON" : "OFF"}
                    </span>
                  </button>
                </div>
              );
            })}
          </div>
        </Section>

        <Section title="Muster setup">
          <div className="space-y-2">
            <label className="block">
              <div className="flex justify-between">
                <span>Mob size</span>
                <span className="font-mono tabular-nums text-amber-300">{layout.mobSize}</span>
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
            <ChoiceRow label="Timber" options={["none", "scattered", "heavy"] as Timber[]} value={layout.timber} onPick={(t) => changeLayout({ timber: t })} />
            <ChoiceRow label="Rocks" options={["none", "scattered", "lots"] as Rocks[]} value={layout.rocks} onPick={(r) => changeLayout({ rocks: r })} />
            <ChoiceRow
              label="Yards"
              options={[1, 2] as const}
              value={layout.yards}
              onPick={(y) => changeLayout({ yards: y })}
              name={(y) => (y === 1 ? "one" : "two (holding + final)")}
            />
          </div>
        </Section>

        <Section title="Map">
          <div className="space-y-2">
            <ChoiceRow
              label="Colour by"
              options={["coat", "state", "agitation"] as ColourMode[]}
              value={opts.colour}
              onPick={(c) => updateOpts({ colour: c })}
            />
            <div className="flex flex-wrap gap-1">
              <Chip on={opts.zones} onClick={() => updateOpts({ zones: !opts.zones })} {...shows("flight")}>
                zones
              </Chip>
              <Chip on={opts.follow} onClick={() => updateOpts({ follow: !opts.follow })}>
                follow
              </Chip>
              <Chip
                onClick={() => {
                  seedRef.current++;
                  resetRef.current();
                }}
              >
                new herd
              </Chip>
              <Chip onClick={() => resetRef.current()}>restart</Chip>
              <Chip onClick={resetAll}>defaults</Chip>
            </div>
          </div>
        </Section>

        <div className="rounded-lg bg-stone-800 px-2 py-1.5 text-stone-300">
          ✓ Saves automatically{user ? ` for ${user}` : ""} · {changed.length ? `${changed.length} changed from defaults` : "all defaults"}
        </div>
        {saveFailed && <p className="text-red-400">Couldn't save: this browser is blocking storage (private window?).</p>}
        <button
          type="button"
          className="w-full rounded-lg bg-stone-700 px-2 py-1.5 font-semibold hover:bg-stone-600 disabled:opacity-50"
          onClick={copyConfig}
          disabled={!changed.length}
        >
          {copied ? "copied" : `copy ${changed.length} changed values`}
        </button>
        <p className="text-xs leading-4 text-stone-500">
          Changes save as you make them, in this browser, and are used here and in the game (not in Clancy's demo).
          To make them the defaults for everyone (Azure, the client), copy them and send them to be put in
          src/sim/config.ts. "defaults" puts everything back.
        </p>
        <button type="button" onClick={() => setHelpOpen(true)} className="block text-left text-amber-400 hover:text-amber-300">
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

/** Handlers that light up a slider's effect on the map while it's hovered or focused. */
type HoverProps = Partial<Record<"onMouseEnter" | "onMouseLeave" | "onFocus" | "onBlur", () => void>>;

/** A titled block in the panel. */
function Section({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="rounded-xl border border-stone-700/70 bg-[#25231e] p-3">
      <div className="mb-2 flex items-center justify-between">
        <h2 className="font-semibold text-amber-400">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

function Chip({ on, onClick, children, ...hover }: { on?: boolean; onClick: () => void; children: ReactNode } & HoverProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={on}
      {...hover}
      className={`rounded-full px-3 py-1 text-xs font-semibold transition-colors ${
        on ? "bg-amber-500 text-black" : "bg-stone-700 text-stone-200 hover:bg-stone-600"
      }`}
    >
      {children}
    </button>
  );
}

function ChoiceRow<T extends string | number>({
  label,
  options,
  value,
  onPick,
  name = String,
}: {
  label: string;
  options: readonly T[];
  value: T;
  onPick: (v: T) => void;
  name?: (v: T) => string;
}) {
  return (
    <div className="flex items-center gap-1">
      <span className="w-16 shrink-0 text-stone-400">{label}</span>
      <div className="flex flex-wrap gap-1">
        {options.map((o) => (
          <Chip key={o} on={value === o} onClick={() => onPick(o)}>
            {name(o)}
          </Chip>
        ))}
      </div>
    </div>
  );
}

function ResetButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={`Put ${label} back to the default`}
      aria-label={`Reset ${label}`}
      className="shrink-0 rounded-full px-1.5 text-stone-400 hover:bg-white/10 hover:text-amber-300"
    >
      ×
    </button>
  );
}

/** A plain-English slider: a multiplier on a few settings, on a log scale so 1× sits mid-way-ish. */
function SimpleRow({
  sl,
  cfg,
  onChange,
  hover,
}: {
  sl: SimpleSlider;
  cfg: HerdConfig;
  onChange: (patch: Partial<HerdConfig>) => void;
  hover: HoverProps;
}) {
  const { m, mixed } = readSimple(sl, cfg);
  const lo = Math.log(sl.range[0]);
  const hi = Math.log(sl.range[1]);
  const atDefault = !mixed && m > 0.95 && m < 1.05;
  // Where 1× (Clancy's setting) sits along the track.
  const tick = (-lo / (hi - lo)) * 100;
  return (
    <div {...hover}>
      <div className="flex items-baseline gap-2">
        <span className="flex-1 font-medium text-stone-100">{sl.label}</span>
        <span className={`text-xs ${atDefault ? "text-stone-400" : "text-amber-300"}`}>
          {mixed ? "Set separately" : describeSimple(sl, m)}
        </span>
        {!atDefault && (
          <ResetButton label={sl.label} onClick={() => onChange(Object.fromEntries(sl.keys.map(([k]) => [k, HERD_CONFIG[k]])))} />
        )}
      </div>
      <div className="relative">
        <span className="pointer-events-none absolute top-0 h-1.5 w-px bg-stone-400" style={{ left: `${tick}%` }} />
        <input
          type="range"
          min={lo}
          max={hi}
          step={0.01}
          value={Math.log(m)}
          aria-label={sl.label}
          onChange={(e) => {
            const v = Number(e.target.value);
            // Snap to Clancy's setting near the middle, so it's easy to get back to.
            onChange(applySimple(sl, Math.abs(v) < 0.05 ? 1 : Math.exp(v)));
          }}
          className="w-full accent-amber-500"
        />
      </div>
      <div className="flex justify-between text-[11px] text-stone-500">
        <span>← {sl.ends[0]}</span>
        <span>{sl.ends[1]} →</span>
      </div>
    </div>
  );
}

/** One setting: its name, a plain line on what it does, the code key small, and a slider. */
function AdvancedRow({
  st,
  value,
  changed,
  onChange,
  hover,
}: {
  st: Setting;
  value: number;
  changed: boolean;
  onChange: (v: number) => void;
  hover: HoverProps;
}) {
  return (
    <label className="block" {...hover}>
      <div className="flex items-baseline gap-2">
        <span className={`flex-1 font-medium ${changed ? "text-amber-300" : "text-stone-100"}`}>{st.label}</span>
        <span className="font-mono text-xs tabular-nums text-stone-100">{formatValue(value)}</span>
        {changed && (
          <ResetButton
            label={st.label}
            onClick={() => onChange(HERD_CONFIG[st.key] as number)}
          />
        )}
      </div>
      <span className="block text-xs text-stone-400">{st.desc}</span>
      <input
        type="range"
        min={st.min}
        max={st.max}
        step={st.step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="w-full accent-amber-500"
      />
      <span className="flex justify-between font-mono text-[10px] text-stone-500">
        <span>{st.key}</span>
        <span>default {formatValue(HERD_CONFIG[st.key])}</span>
      </span>
    </label>
  );
}

function formatTime(t: number): string {
  const m = Math.floor(t / 60);
  const s = Math.floor(t % 60);
  return `${m}:${s.toString().padStart(2, "0")}`;
}
