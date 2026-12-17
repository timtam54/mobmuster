import type { ReactNode } from "react";

/**
 * Hand-built copies of the game's screens for the walkthrough (not screenshots): the same layout,
 * colours and wording as the real pages, drawn on the player's fixed canvas (computer 1200 × 760,
 * phone 390 × 844). Things that get ringed or clicked are absolutely placed boxes, so the steps'
 * coordinates are exact. Copies: src/game/MusterApp.tsx (start screen, corner panel, result),
 * SetupPanel.tsx, CoachSwitch.tsx, WhoPicker.tsx, ReplayView.tsx, src/videos/VideoLibrary.tsx,
 * and the VR panel and buttons in src/scene/VRRig.tsx. Update them when those change.
 */

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export function Box({ r, className = "", children }: { r: Rect; className?: string; children?: ReactNode }) {
  return (
    <div className={`absolute ${className}`} style={{ left: r.x, top: r.y, width: r.w, height: r.h }}>
      {children}
    </div>
  );
}

export const canvas = (p: boolean) => (p ? { W: 390, H: 844 } : { W: 1200, H: 760 });

// ---------------------------------------------------------------------------------------------
// The paddock, from the saddle

/** A Brahman from the side, far off (s = size). */
function Cow({ x, y, s = 1, red = false, flip = false }: { x: number; y: number; s?: number; red?: boolean; flip?: boolean }) {
  const c = red ? "#9a5a34" : "#d6d0c2";
  return (
    <g transform={`translate(${x},${y}) scale(${flip ? -s : s},${s})`}>
      <ellipse cx="0" cy="0" rx="14" ry="7" fill={c} />
      <ellipse cx="-4" cy="-6" rx="5" ry="3" fill={c} />
      <ellipse cx="15" cy="-3" rx="5" ry="4" fill={c} />
      <rect x="-10" y="4" width="2.5" height="9" fill={c} />
      <rect x="-3" y="4" width="2.5" height="9" fill={c} />
      <rect x="5" y="4" width="2.5" height="9" fill={c} />
      <rect x="10" y="4" width="2.5" height="9" fill={c} />
    </g>
  );
}

export function Paddock({ p, mob = "near", trees = false }: { p: boolean; mob?: "near" | "strung" | "none"; trees?: boolean }) {
  const { W, H } = canvas(p);
  const hz = H * 0.46;
  const cows: [number, number, number, boolean][] =
    mob === "near"
      ? Array.from({ length: 26 }, (_, i) => [W * (0.3 + ((i * 37) % 40) / 100), hz + 18 + ((i * 13) % 22), 0.7 + ((i * 7) % 5) / 10, i % 5 === 0])
      : mob === "strung"
        ? Array.from({ length: 20 }, (_, i) => [W * (0.2 + i * 0.03), hz + 14 + i * 1.6, 0.6 + i * 0.03, i % 6 === 0])
        : [];
  return (
    <svg className="absolute inset-0" width={W} height={H} viewBox={`0 0 ${W} ${H}`}>
      <defs>
        <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#9fc1e0" />
          <stop offset="1" stopColor="#e9e1cc" />
        </linearGradient>
        <linearGradient id="ground" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#a08a5c" />
          <stop offset="1" stopColor="#6e5a3a" />
        </linearGradient>
      </defs>
      <rect width={W} height={hz} fill="url(#sky)" />
      <path d={`M0 ${hz} Q ${W * 0.25} ${hz - 30} ${W * 0.5} ${hz - 8} T ${W} ${hz - 14} V ${hz} Z`} fill="#8b8f74" opacity="0.7" />
      <rect y={hz} width={W} height={H - hz} fill="url(#ground)" />
      <line x1="0" y1={hz + 4} x2={W} y2={hz + 2} stroke="#5c4a32" strokeWidth="1.5" strokeDasharray="10 6" opacity="0.6" />
      {trees &&
        [0.12, 0.78, 0.9].map((f, i) => (
          <g key={i} transform={`translate(${W * f},${hz + 10})`}>
            <rect x="-3" y="-30" width="6" height="36" fill="#d9d2c0" />
            <ellipse cx="0" cy="-42" rx="34" ry="22" fill="#5f7a45" />
          </g>
        ))}
      {cows.map(([x, y, s, r], i) => (
        <Cow key={i} x={x} y={y} s={s} red={r} flip={i % 3 === 0} />
      ))}
      {Array.from({ length: p ? 40 : 90 }, (_, i) => {
        const x = (i * 97) % W;
        const y = hz + 40 + ((i * 53) % (H - hz - 40));
        return <path key={i} d={`M${x} ${y} l -4 -12 M${x} ${y} l 1 -14 M${x} ${y} l 5 -11`} stroke="#3f3a22" strokeWidth="1.4" opacity="0.7" />;
      })}
    </svg>
  );
}

/** The horse's ears and neck at the bottom of the view. */
export function Ears({ p }: { p: boolean }) {
  const { W, H } = canvas(p);
  const cx = W / 2;
  return (
    <svg className="absolute inset-0" width={W} height={H}>
      <path d={`M${cx - 70} ${H} Q ${cx - 40} ${H - 90} ${cx - 30} ${H - 120} Q ${cx - 18} ${H - 90} ${cx - 10} ${H}`} fill="#6b6259" />
      <path d={`M${cx + 10} ${H} Q ${cx + 18} ${H - 90} ${cx + 30} ${H - 120} Q ${cx + 40} ${H - 90} ${cx + 70} ${H}`} fill="#6b6259" />
    </svg>
  );
}

// ---------------------------------------------------------------------------------------------
// Start screen (MusterApp start card)

export function startLayout(p: boolean) {
  const x = p ? 16 : 390;
  const w = p ? 358 : 420;
  const y0 = p ? 70 : 64;
  return {
    card: { x, y: y0, w, h: p ? 640 : 600 },
    who: { x: x + 24, y: y0 + 14, w: w - 48, h: 18 },
    demo: { x: x + 24, y: y0 + 118, w: w - 48, h: 32 },
    riders: { x: x + 24, y: y0 + 166, w: w - 48, h: 34 },
    setup: { x: x + 24, y: y0 + 214, w: w - 48, h: 40 },
    ride: { x: x + 24, y: y0 + 270, w: w - 48, h: 46 },
    vr: { x: x + 24, y: y0 + 324, w: w - 48, h: 40 },
    vrChoice: { x: x + 24, y: y0 + 370, w: w - 48, h: 26 },
    best: { x: x + 24, y: y0 + 404, w: w - 48, h: 18 },
    help: { x: x + 24, y: y0 + 432, w: (w - 56) / 2, h: 40 },
    herd: { x: x + 32 + (w - 56) / 2, y: y0 + 432, w: (w - 56) / 2, h: 40 },
    videos: { x: x + 24, y: y0 + 480, w: w - 48, h: 40 },
    coach: p ? { x: 196, y: 790, w: 186, h: 40 } : { x: 952, y: 708, w: 236, h: 40 },
  };
}

export function StartScreen({ p, vr = false, best = false }: { p: boolean; vr?: boolean; best?: boolean }) {
  const L = startLayout(p);
  const pill = "rounded-full bg-stone-700 text-sm font-semibold flex items-center justify-center";
  return (
    <div className="absolute inset-0 font-sans text-stone-100">
      <Paddock p={p} />
      <div className="absolute inset-0 bg-black/35" />
      <Box r={L.card} className="rounded-2xl bg-[#25231e]/90 shadow-2xl" />
      <Box r={L.who} className="text-center text-xs text-stone-400">
        Riding as <span className="font-semibold text-stone-200">Clancy</span> · <span className="text-amber-400">switch</span>
      </Box>
      <Box r={{ x: L.card.x, y: L.card.y + 40, w: L.card.w, h: 70 }} className="px-6 text-center">
        <div className="text-2xl font-semibold">Mustering Demo</div>
        <div className="mt-1 text-sm leading-5 text-stone-300">Ride out to the mob, settle them, and walk them quietly through the gate into the yard.</div>
      </Box>
      <Box r={L.demo} className="flex items-center justify-center text-sm text-stone-300">
        New to it?
        <span className="ml-2 rounded-full border border-amber-500/70 px-3 py-1 font-semibold text-amber-300">▶ Watch Clancy show you how</span>
      </Box>
      <Box r={L.riders} className="flex justify-center gap-2">
        <span className="rounded-full bg-amber-500 px-4 py-1.5 text-sm text-black">Horse</span>
        <span className="rounded-full bg-stone-700 px-4 py-1.5 text-sm">Motorbike</span>
        <span className="rounded-full bg-stone-700 px-4 py-1.5 text-sm">On foot</span>
      </Box>
      <Box r={L.setup} className="flex items-center gap-2 rounded-xl bg-black/25 px-3 text-sm text-stone-300">
        <span className="text-xs font-semibold uppercase tracking-wider text-amber-400">Muster setup</span>
        <span className="truncate">130 head · heavy timber · rocks · one yard</span>
        <span className="ml-auto text-xs">▼</span>
      </Box>
      <Box r={L.ride} className="flex items-center justify-center rounded-full bg-amber-500 font-semibold text-black">
        Ride
      </Box>
      {vr && (
        <>
          <Box r={L.vr} className="flex items-center justify-center rounded-full border-2 border-amber-500 font-semibold text-amber-300">
            Ride in VR
          </Box>
          <Box r={L.vrChoice} className="flex items-center justify-center gap-2 text-xs text-stone-300">
            In VR ride with:
            <span className="rounded-full bg-stone-700 px-3 py-1">Thumbstick</span>
            <span className="rounded-full bg-amber-500 px-3 py-1 text-black">Reins</span>
          </Box>
        </>
      )}
      {best && (
        <Box r={L.best} className="text-center text-xs text-stone-400">
          Your best: <span className="tracking-wider text-amber-400">★★</span>
          <span className="tracking-wider text-stone-600">★</span> · 6 musters · last 5: 1 2 2 1 2
        </Box>
      )}
      <Box r={L.help} className={pill}>
        Help
      </Box>
      <Box r={L.herd} className={pill}>
        Herd settings
      </Box>
      <Box r={L.videos} className={pill}>
        Modelling Cattle from Videos
      </Box>
      <CoachSwitch p={p} mode="voice" />
      <Box r={{ x: 0, y: canvas(p).H - 16, w: canvas(p).W, h: 14 }} className="text-center text-[10px] text-stone-400/70">
        Version 16 Dec, 11:49 am
      </Box>
    </div>
  );
}

export function CoachSwitch({ p, mode }: { p: boolean; mode: "off" | "tips" | "voice" }) {
  const L = startLayout(p);
  return (
    <Box r={L.coach} className="flex items-center gap-1 rounded-full bg-black/55 p-1 pl-3 text-xs text-stone-300">
      <span className="mr-1 font-semibold uppercase tracking-wider text-amber-400">Coach</span>
      {(["off", "tips", "voice"] as const).map((m) => (
        <span key={m} className={`flex items-center gap-1 rounded-full px-2.5 py-1.5 font-semibold ${mode === m ? "bg-amber-500 text-black" : ""}`}>
          {m === "off" ? "Off" : m === "tips" ? "Tips" : "Voice"}
          {!p && <kbd className={`rounded px-1 text-[10px] ${mode === m ? "bg-black/20" : "bg-white/10 text-stone-400"}`}>{m[0].toUpperCase()}</kbd>}
        </span>
      ))}
    </Box>
  );
}

// ---------------------------------------------------------------------------------------------
// Who's riding (WhoPicker)

export function whoLayout(p: boolean) {
  const { W } = canvas(p);
  const tile = p ? 150 : 120;
  const gap = p ? 20 : 30;
  const cols = p ? 2 : 4;
  const left = (W - (cols * tile + (cols - 1) * gap)) / 2;
  const top = p ? 260 : 270;
  return ["Clancy", "Johno", "Pete", "Tim"].map((name, i) => ({
    name,
    r: { x: left + (i % cols) * (tile + gap), y: top + Math.floor(i / cols) * (tile + 60), w: tile, h: tile + 30 },
  }));
}

export function WhoScreen({ p }: { p: boolean }) {
  const { W } = canvas(p);
  return (
    <div className="absolute inset-0 bg-[#15130f] font-sans text-stone-100">
      <Box r={{ x: 0, y: p ? 150 : 150, w: W, h: 80 }} className="text-center">
        <div className="text-3xl font-semibold">Who's riding?</div>
        <div className="mt-2 text-sm text-stone-400">Your herd settings and choices follow you to any device.</div>
      </Box>
      {whoLayout(p).map(({ name, r }) => (
        <Box key={name} r={r} className="flex flex-col items-center gap-2">
          <span className="flex items-center justify-center rounded-xl bg-amber-500 text-4xl font-bold text-black" style={{ width: r.w - 24, height: r.w - 24 }}>
            {name[0]}
          </span>
          <span className="font-semibold">{name}</span>
        </Box>
      ))}
      <Box r={{ x: 0, y: p ? 700 : 520, w: W, h: 20 }} className="text-center text-sm text-stone-400">
        Skip (keep settings on this device only)
      </Box>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Muster setup, opened (SetupPanel)

export function setupLayout(p: boolean) {
  const x = p ? 16 : 390;
  const w = p ? 358 : 420;
  const y0 = p ? 40 : 30;
  const r = (dy: number, h: number) => ({ x: x + 16, y: y0 + dy, w: w - 32, h });
  return {
    card: { x, y: y0, w, h: p ? 760 : 700 },
    exercise: r(70, 52),
    skills: r(130, 100),
    mob: r(244, 54),
    timber: r(306, 46),
    rocks: r(360, 46),
    yards: r(414, 46),
  };
}

export function SetupScreen({ p, skill = false }: { p: boolean; skill?: boolean }) {
  const L = setupLayout(p);
  const chip = (on: boolean) => `flex-1 rounded-full px-2 py-1 text-center text-xs font-semibold ${on ? "bg-amber-500 text-black" : "bg-stone-700 text-stone-200"}`;
  const row = (label: string, opts: string[], on: number) => (
    <>
      <div className="mb-1 text-xs text-stone-400">{label}</div>
      <div className="flex gap-1">
        {opts.map((o, i) => (
          <span key={o} className={chip(i === on)}>
            {o}
          </span>
        ))}
      </div>
    </>
  );
  return (
    <div className="absolute inset-0 font-sans text-stone-100">
      <Paddock p={p} />
      <div className="absolute inset-0 bg-black/35" />
      <Box r={L.card} className="rounded-2xl bg-[#25231e]/95 shadow-2xl" />
      <Box r={{ ...L.exercise, y: L.exercise.y - 46, h: 30 }} className="flex items-center gap-2 rounded-xl bg-black/25 px-3 text-sm">
        <span className="text-xs font-semibold uppercase tracking-wider text-amber-400">Muster setup</span>
        <span className="truncate text-stone-300">{skill ? "Ring a fresh mob · 130 head" : "130 head · heavy timber · rocks · one yard"}</span>
        <span className="ml-auto text-xs">▲</span>
      </Box>
      <Box r={L.exercise}>{row("Exercise", ["Paddock muster", "Yard work"], skill ? -1 : 0)}</Box>
      <Box r={L.skills}>
        <div className="mb-1 text-xs text-stone-400">Or practise one skill</div>
        <div className="grid grid-cols-2 gap-1">
          {["Ring a fresh mob", "Roll a fast lead", "Through a tight gate", "Mother up a mob"].map((t, i) => (
            <span key={t} className={chip(skill && i === 0)}>
              {t}
            </span>
          ))}
        </div>
        {skill && <div className="mt-1 text-xs text-stone-400">One fresh mob: hold them up, ring them, and stay until they're settled</div>}
      </Box>
      <Box r={L.mob}>
        <div className="mb-1 text-xs text-stone-400">Mob size: 130 head</div>
        <div className="relative mt-2 h-1.5 rounded-full bg-stone-600">
          <div className="absolute left-0 top-0 h-1.5 w-[48%] rounded-full bg-amber-500" />
          <div className="absolute top-[-5px] h-4 w-4 rounded-full bg-amber-400" style={{ left: "46%" }} />
        </div>
        <div className="mt-1 flex justify-between text-[11px] text-stone-500">
          <span>20: easier</span>
          <span>250: harder</span>
        </div>
      </Box>
      {!skill && (
        <>
          <Box r={L.timber}>{row("Timber", ["None", "Scattered", "Heavy"], 2)}</Box>
          <Box r={L.rocks}>{row("Rocks", ["None", "Scattered", "Lots"], 1)}</Box>
          <Box r={L.yards}>{row("Yards", ["One", "Two"], 0)}</Box>
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Riding: the corner panel, coach tip, messages, view from above

export const hudRect = (p: boolean): Rect => (p ? { x: 10, y: 10, w: 250, h: 150 } : { x: 16, y: 16, w: 300, h: 170 });

export function RideScreen({
  p,
  stage = "ringing",
  tip,
  message,
  strung = false,
}: {
  p: boolean;
  stage?: "ringing" | "walking on";
  tip?: string;
  message?: { text: string; bad?: boolean };
  strung?: boolean;
}) {
  const { W, H } = canvas(p);
  return (
    <div className="absolute inset-0 font-sans text-stone-100">
      <Paddock p={p} mob={strung ? "strung" : "near"} trees />
      <Ears p={p} />
      <Box r={hudRect(p)} className="rounded-lg bg-black/45 px-4 py-3 text-sm leading-6">
        <div className="text-lg font-semibold">
          Yarded 0 / 130 <span className="ml-1 text-xs font-normal text-stone-400">goal 117</span>
        </div>
        <div>2:14 · 6 km/h · walk</div>
        <div>
          ↗ Gate 232 m <span className="text-xs text-stone-400">· G view from above</span>
        </div>
        <div className="text-stone-300">Blown out 2 · Brought back 1</div>
        <div>
          Mob: <span className={stage === "ringing" ? "text-amber-300" : "text-emerald-300"}>{stage === "ringing" ? "fresh" : "settled"}</span>{" "}
          <span className="text-stone-400">· {stage}</span>
        </div>
      </Box>
      {message && (
        <Box
          r={p ? { x: 20, y: 180, w: W - 40, h: 40 } : { x: W / 2 - 260, y: 24, w: 520, h: 40 }}
          className={`flex items-center justify-center rounded-full text-sm font-semibold ${message.bad ? "bg-red-900/80" : "bg-black/60"}`}
        >
          {message.text}
        </Box>
      )}
      {tip && (
        <Box
          r={p ? { x: 160, y: H - 210, w: 220, h: 110 } : { x: W / 2 - 310, y: H - 190, w: 620, h: 80 }}
          className={`rounded-xl bg-[#1f1d18]/85 text-center ${p ? "px-3 py-2 text-[13px] leading-5" : "px-5 py-3 text-[15px] leading-6"}`}
        >
          {tip}
        </Box>
      )}
      {p && (
        <>
          <Box r={{ x: 24, y: H - 170, w: 144, h: 144 }} className="rounded-full border-2 border-white/30 bg-black/25">
            <span className="absolute left-1/2 top-2 -translate-x-1/2 text-[10px] font-semibold uppercase text-white/60">Go</span>
            <span className="absolute bottom-2 left-1/2 -translate-x-1/2 text-[10px] font-semibold uppercase text-white/60">Slow</span>
            <span className="absolute left-1/2 top-1/2 h-14 w-14 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white/70" />
          </Box>
          <Box r={{ x: W - 110, y: 12, w: 98, h: 32 }} className="flex gap-2">
            <span className="rounded-full bg-black/50 px-3 py-2 text-xs font-semibold">Help</span>
            <span className="rounded-full bg-black/50 px-3 py-2 text-xs font-semibold">❚❚</span>
          </Box>
        </>
      )}
      <CoachSwitch p={p} mode="voice" />
    </div>
  );
}

export function AboveScreen({ p }: { p: boolean }) {
  const { W, H } = canvas(p);
  const lab = "absolute whitespace-nowrap rounded-full px-3 py-1 text-sm font-semibold shadow-lg -translate-x-1/2";
  return (
    <div className="absolute inset-0 font-sans">
      <svg className="absolute inset-0" width={W} height={H}>
        <rect width={W} height={H} fill="#8a7a55" />
        <rect x={W * 0.38} y={H * 0.04} width={W * 0.24} height={H * 0.14} fill="#6b5338" stroke="#c9b38a" />
        <line x1={W * 0.1} y1={H * 0.18} x2={W * 0.9} y2={H * 0.18} stroke="#c9b38a" strokeWidth="2" />
        <line x1={W * 0.46} y1={H * 0.18} x2={W * 0.54} y2={H * 0.18} stroke="#f59e0b" strokeWidth="5" />
        {Array.from({ length: 60 }, (_, i) => (
          <circle key={i} cx={W * 0.3 + ((i * 29) % 120)} cy={H * 0.55 + ((i * 17) % 70)} r="3.5" fill="#d6d0c2" />
        ))}
        {Array.from({ length: 20 }, (_, i) => (
          <circle key={i} cx={W * 0.68 + ((i * 23) % 70)} cy={H * 0.4 + ((i * 11) % 40)} r="3.5" fill="#9a5a34" />
        ))}
        <circle cx={W * 0.42} cy={H * 0.78} r="7" fill="#60a5fa" />
      </svg>
      <span className={`${lab} bg-amber-500 text-black`} style={{ left: W * 0.5, top: H * 0.2 }}>
        Open gate
      </span>
      <span className={`${lab} bg-black/70 text-stone-100`} style={{ left: W * 0.5, top: H * 0.06 }}>
        Yards: bring them in here
      </span>
      <span className={`${lab} bg-black/55 text-xs text-stone-100`} style={{ left: W * 0.36, top: H * 0.5 }}>
        96 head
      </span>
      <span className={`${lab} bg-black/55 text-xs text-stone-100`} style={{ left: W * 0.72, top: H * 0.35 }}>
        34 head
      </span>
      <span className={`${lab} bg-sky-500 text-black`} style={{ left: W * 0.42, top: H * 0.82 }}>
        You
      </span>
      <Box r={{ x: W / 2 - (p ? 170 : 220), y: H - 60, w: p ? 340 : 440, h: 36 }} className="flex items-center justify-center rounded-full bg-black/60 text-sm text-stone-100">
        View from above · muster paused{p ? "" : " · G or an arrow key to ride on"}
      </Box>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// After the muster: result and replay

export function resultLayout(p: boolean) {
  const x = p ? 16 : 380;
  const w = p ? 358 : 440;
  return {
    card: { x, y: p ? 70 : 60, w, h: p ? 700 : 640 },
    costs: { x: x + 20, y: p ? 280 : 250, w: w - 40, h: p ? 220 : 190 },
    replay: { x: x + 24, y: p ? 520 : 460, w: w - 48, h: 40 },
    again: { x: x + 24, y: p ? 570 : 508, w: w - 48, h: 44 },
  };
}

export function ResultScreen({ p }: { p: boolean }) {
  const L = resultLayout(p);
  return (
    <div className="absolute inset-0 font-sans text-stone-100">
      <Paddock p={p} />
      <div className="absolute inset-0 bg-black/45" />
      <Box r={L.card} className="rounded-2xl bg-[#25231e]/95 shadow-2xl" />
      <Box r={{ x: L.card.x, y: L.card.y + 20, w: L.card.w, h: 150 }} className="px-6 text-center">
        <div className="text-xs font-semibold uppercase tracking-wider text-amber-400">Muster complete</div>
        <div className="mt-2 text-3xl tracking-widest text-amber-400">
          ★★<span className="text-stone-600">★</span>
        </div>
        <p className="mt-2 text-[15px] leading-6 text-stone-200">
          Got them in, but you got on the tail of a couple. Let a blow-out settle and bring it back quietly.
        </p>
      </Box>
      <Box r={L.costs} className="rounded-xl bg-black/30 p-3 text-left text-sm">
        <div className="text-xs font-semibold uppercase tracking-wider text-amber-400">What cost you stars</div>
        <div className="mt-1">
          <b>Chasing:</b> <span className="text-stone-300">Chased 2 away: each one comes back bolder</span>
        </div>
        <div>
          <b>Blow-outs:</b> <span className="text-stone-300">7 blew out (up to 4 is fine with weaners)</span>
        </div>
        <p className="mt-2 border-t border-white/10 pt-2 text-stone-200">
          Clancy: “The worst thing you can do is just go and get on the blade of them… let them settle and think about it.”
        </p>
      </Box>
      <Box r={L.replay} className="flex items-center justify-center rounded-full border-2 border-amber-500 font-semibold text-amber-300">
        ▶ Watch it back from above
      </Box>
      <Box r={L.again} className="flex items-center justify-center rounded-full bg-amber-500 font-semibold text-black">
        Muster again
      </Box>
      <Box r={{ x: L.card.x + 24, y: L.again.y + 54, w: L.card.w - 48, h: 34 }} className="flex gap-2">
        <span className="flex flex-1 items-center justify-center rounded-full bg-stone-700 text-sm font-semibold">Yard the rest</span>
        <span className="flex flex-1 items-center justify-center rounded-full bg-stone-700 text-sm font-semibold">Watch Clancy's demo</span>
      </Box>
    </div>
  );
}

export function replayLayout(p: boolean) {
  const { W, H } = canvas(p);
  return {
    speed: p ? { x: 120, y: 44, w: 150, h: 24 } : { x: 330, y: 12, w: 150, h: 26 },
    map: { x: 0, y: p ? 80 : 50, w: W, h: H - (p ? 180 : 130) },
    timeline: { x: 16, y: H - (p ? 96 : 76), w: W - 32, h: 36 },
    marker: p ? { x: 150, y: 400, w: 90, h: 40 } : { x: 600, y: 330, w: 120, h: 40 },
  };
}

export function ReplayScreen({ p, scrubbed = false }: { p: boolean; scrubbed?: boolean }) {
  const { W, H } = canvas(p);
  const L = replayLayout(p);
  const m = L.map;
  const ev = [0.12, 0.2, 0.34, 0.41, 0.55, 0.7];
  const col = ["#f59e0b", "#ef4444", "#34d399", "#fb923c", "#ef4444", "#34d399"];
  return (
    <div className="absolute inset-0 bg-[#1c1914] font-sans text-stone-100">
      <div className={`absolute left-0 right-0 top-0 flex flex-wrap items-center gap-3 border-b border-stone-800 px-4 text-sm ${p ? "h-[80px]" : "h-[50px]"}`}>
        <span className="font-semibold">Your muster, from above</span>
        <span className="rounded-full bg-amber-500 px-3 py-1 font-semibold text-black">❚❚ Pause</span>
        {!p && <span className="tabular-nums text-stone-400">{scrubbed ? "6:40" : "3:12"} / 14:05</span>}
        <span className="ml-auto rounded-full bg-stone-700 px-3 py-1">Close ✕</span>
      </div>
      <Box r={L.speed} className="flex gap-1">
        {[1, 4, 8, 16].map((s) => (
          <span key={s} className={`rounded-full px-2 py-0.5 text-xs ${s === 8 ? "bg-stone-200 text-black" : "bg-stone-700"}`}>
            ×{s}
          </span>
        ))}
      </Box>
      <svg className="absolute" style={{ left: m.x, top: m.y }} width={m.w} height={m.h}>
        <rect x={m.w * 0.06} y={m.h * 0.16} width={m.w * 0.88} height={m.h * 0.8} fill="#4a4632" />
        <rect x={m.w * 0.4} y={m.h * 0.02} width={m.w * 0.2} height={m.h * 0.14} fill="#6b5338" />
        <line x1={m.w * 0.46} y1={m.h * 0.16} x2={m.w * 0.54} y2={m.h * 0.16} stroke="#f59e0b" strokeWidth="4" />
        <circle cx={m.w * 0.22} cy={m.h * 0.7} r={m.w * 0.04} fill="#3b6e8f" />
        <path d={`M ${m.w * 0.3} ${m.h * 0.9} Q ${m.w * 0.4} ${m.h * 0.7} ${m.w * 0.5} ${m.h * 0.72} T ${m.w * 0.62} ${m.h * 0.6}`} stroke="rgba(96,165,250,0.6)" strokeWidth="3" fill="none" />
        {Array.from({ length: 70 }, (_, i) => {
          const ag = (i * 37) % 100 / 100;
          return (
            <circle
              key={i}
              cx={m.w * 0.48 + ((i * 29) % 110) * (p ? 0.9 : 1.4)}
              cy={m.h * 0.42 + ((i * 17) % 70)}
              r="3.2"
              fill={`rgb(${110 + 145 * ag},${190 - 140 * ag},${90 - 40 * ag})`}
            />
          );
        })}
        <circle cx={m.w * 0.62} cy={m.h * 0.6} r={m.w * (p ? 0.07 : 0.035)} stroke="rgba(96,165,250,0.4)" fill="none" />
        <circle cx={m.w * 0.62} cy={m.h * 0.6} r="6" fill="#60a5fa" />
      </svg>
      <Box r={L.marker} className="flex items-center gap-1 text-xs font-semibold text-red-400">
        <span className="inline-block h-4 w-4 rounded-full border-2 border-red-500" />
        Blew out
      </Box>
      <Box r={L.timeline}>
        {ev.map((t, i) => (
          <span key={i} className="absolute top-0 h-3 w-0.5" style={{ left: `${t * 100}%`, background: col[i] }} />
        ))}
        <div className="absolute bottom-1 h-1.5 w-full rounded-full bg-stone-600" />
        <div className="absolute bottom-1 h-1.5 rounded-full bg-amber-500" style={{ width: scrubbed ? "47%" : "23%" }} />
        <div className="absolute bottom-[-1px] h-4 w-4 rounded-full bg-amber-400" style={{ left: scrubbed ? "46%" : "22%" }} />
      </Box>
      <Box r={{ x: 16, y: H - (p ? 54 : 36), w: W - 32, h: p ? 40 : 20 }} className="text-xs text-stone-400">
        <span className="text-sky-400">●</span> you · cattle <span className="text-emerald-400">calm</span> → <span className="text-red-400">stirred up</span> ·{" "}
        <span className="text-red-400">◯</span> Blew out 7 · <span className="text-emerald-400">◯</span> Turned back 3 ·{" "}
        <span className="text-orange-400">◯</span> Chased 2
      </Box>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Modelling Cattle from Videos: Clancy's observations

export const obsRect = (p: boolean): Rect => (p ? { x: 16, y: 470, w: 358, h: 110 } : { x: 712, y: 120, w: 470, h: 110 });

export function VideosScreen({ p }: { p: boolean }) {
  const { W } = canvas(p);
  return (
    <div className="absolute inset-0 bg-[#1f1e1a] font-sans text-stone-200">
      <div className="absolute left-0 right-0 top-0 flex h-[56px] items-center gap-3 border-b border-stone-800 px-4">
        <span className="rounded-full bg-amber-500 px-3 py-1.5 text-sm font-semibold text-black">← Back to the game</span>
        <span className="text-lg font-semibold">Modelling Cattle from Videos</span>
        {!p && <span className="ml-auto rounded-full bg-stone-700 px-3 py-1.5 text-sm font-semibold">? What the footage showed</span>}
      </div>
      <Box r={p ? { x: 16, y: 76, w: W - 32, h: 380 } : { x: 16, y: 76, w: 676, h: 420 }} className="rounded-xl bg-black/25 p-6 text-sm leading-6 text-stone-300">
        <div className="text-xs font-semibold uppercase tracking-wider text-amber-400">Clancy's observation · no video</div>
        <div className="mt-1 text-xl font-semibold text-stone-100">Once they're moving, they leave the trees and the water</div>
        <div className="mt-3 text-xs font-semibold uppercase tracking-wider text-amber-400">Clancy says</div>
        <p className="mt-1 text-stone-200">They might start in the timber or at the water, but once you start moving them they come out and walk away from it.</p>
        <div className="mt-3 text-xs font-semibold uppercase tracking-wider text-amber-400">The game matches it with</div>
        <p className="mt-1">Being worked spreads through the whole mob, so a mob you're moving walks past water and shade.</p>
      </Box>
      <Box r={obsRect(p)}>
        <div className="text-xs font-semibold uppercase tracking-wider text-amber-400">
          Clancy's observations <span className="text-stone-500">(no video)</span>
        </div>
        <div className="mt-2 rounded-lg bg-black/40 px-2 py-1.5 text-sm text-stone-100 ring-1 ring-amber-500">Once they're moving, they leave the trees and the water</div>
        <div className="px-2 py-1.5 text-sm text-stone-100">Mobs within about 80 m draw into one</div>
      </Box>
      <Box r={p ? { x: 16, y: 600, w: 358, h: 200 } : { x: 712, y: 250, w: 470, h: 400 }}>
        <div className="text-xs font-semibold uppercase tracking-wider text-amber-400">
          Ringing and settling <span className="text-stone-500">(14)</span>
        </div>
        {["Getting a fresh mob to ring", "Successfully Ringing", "Ringing at a walk"].map((t) => (
          <div key={t} className="mt-2 flex items-center gap-3">
            <span className="h-12 w-20 rounded bg-[#4a4632]" />
            <span className="text-sm text-stone-100">{t}</span>
          </div>
        ))}
      </Box>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// VR (Meta Quest): the headset's own screens and the view in the saddle

/** The headset's home: the room, the menu bar and the App Library with the Muster icon. */
export const vrIconRect = (p: boolean): Rect => (p ? { x: 145, y: 560, w: 100, h: 110 } : { x: 550, y: 470, w: 100, h: 110 });

export function VrHomeScreen({ p }: { p: boolean }) {
  const { W, H } = canvas(p);
  const lib = p ? { x: 20, y: 200, w: 350, h: 500 } : { x: 300, y: 120, w: 600, h: 500 };
  return (
    <div className="absolute inset-0 font-sans text-stone-100" style={{ background: "radial-gradient(ellipse at 50% 40%, #4b5563, #111827)" }}>
      <Box r={lib} className="rounded-3xl bg-[#1f2430]/90 p-5 shadow-2xl">
        <div className="text-lg font-semibold">Library</div>
        <div className="mt-3 grid grid-cols-3 gap-4">
          {["Browser", "Meta Horizon", "Store", "Files", "Settings", "TV"].map((n) => (
            <div key={n} className="flex flex-col items-center gap-1 text-xs text-stone-300">
              <span className="h-16 w-16 rounded-2xl bg-slate-600" />
              {n}
            </div>
          ))}
        </div>
      </Box>
      <Box r={vrIconRect(p)} className="flex flex-col items-center gap-1 text-xs font-semibold">
        <img src="/icons/icon-192.png" alt="" className="h-16 w-16 rounded-2xl" />
        Muster
      </Box>
      <Box r={{ x: W / 2 - 150, y: H - 70, w: 300, h: 46 }} className="flex items-center justify-around rounded-full bg-[#1f2430]/90 text-xs text-stone-300">
        <span>🕒 2:14 · 🔋 92%</span>
        <span className="h-7 w-7 rounded-full bg-slate-500" />
        <span className="grid h-7 w-7 grid-cols-3 gap-0.5 p-1">
          {Array.from({ length: 9 }, (_, i) => (
            <span key={i} className="rounded-full bg-stone-300" />
          ))}
        </span>
      </Box>
    </div>
  );
}

/** The game in the headset's browser: a window floating in the room. */
export function VrBrowserScreen({ p }: { p: boolean }) {
  const { W, H } = canvas(p);
  // The phone-sized start card fits the floating window on both versions.
  const win = p ? { x: 0, y: 40, w: W, h: H - 80 } : { x: 220, y: 30, w: 760, h: 700 };
  return (
    <div className="absolute inset-0 font-sans" style={{ background: "radial-gradient(ellipse at 50% 40%, #4b5563, #111827)" }}>
      <Box r={win} className="overflow-hidden rounded-2xl bg-black shadow-2xl ring-1 ring-white/10">
        <div className="flex h-9 items-center gap-2 bg-[#2a2f3a] px-3 text-xs text-stone-300">
          <span>‹ ›</span>
          <span className="flex-1 truncate rounded-full bg-black/40 px-3 py-1">mango-mushroom-0c7c12010.5.azurestaticapps.net</span>
          <span>↻</span>
        </div>
      </Box>
      <div className="absolute overflow-hidden" style={{ left: win.x, top: win.y + 36, width: win.w, height: win.h - 36 }}>
        <div style={{ transform: `scale(${p ? 1 : 760 / 1200})`, transformOrigin: "0 0", width: p ? 390 : 1200, height: p ? 844 : 760, position: "relative" }}>
          <StartScreen p={p} vr />
        </div>
      </div>
    </div>
  );
}

/** Where the Ride in VR button and the controls choice sit on the VR browser screen. */
export function vrButtonRects(p: boolean): { vr: Rect; choice: Rect } {
  const L = startLayout(p);
  if (p) return { vr: { ...L.vr, y: L.vr.y + 76 }, choice: { ...L.vrChoice, y: L.vrChoice.y + 76 } };
  const k = 760 / 1200;
  const t = (r: Rect) => ({ x: 220 + r.x * k, y: 30 + 36 + r.y * k, w: r.w * k, h: r.h * k });
  return { vr: t(L.vr), choice: t(L.vrChoice) };
}

/** Each eye's picture, side by side, as the headset draws them. */
export function VrEyesScreen({ p }: { p: boolean }) {
  const { W, H } = canvas(p);
  const d = p ? 170 : 330;
  return (
    <div className="absolute inset-0 bg-black">
      {[-1, 1].map((s) => (
        <div
          key={s}
          className="absolute overflow-hidden rounded-full"
          style={{ width: d, height: d, left: W / 2 - d / 2 + s * (d / 2 + 12), top: H / 2 - d / 2 }}
        >
          <div style={{ transform: `translateX(${s * -14}px) scale(${d / (p ? 390 : 1200) * 1.6})`, transformOrigin: "50% 50%", width: p ? 390 : 1200, height: p ? 844 : 760, position: "absolute", left: d / 2 - (p ? 195 : 600), top: d / 2 - (p ? 422 : 380) }}>
            <Paddock p={p} />
            <Ears p={p} />
          </div>
        </div>
      ))}
    </div>
  );
}

export const vrPanelRect = (p: boolean): Rect => (p ? { x: 20, y: 560, w: 250, h: 90 } : { x: 120, y: 520, w: 400, h: 100 });

/** In the saddle in VR: the paddock all round, the info panel low and to the left, the controllers. */
export function VrSaddleScreen({
  p,
  lines = ["Yarded 0/130  ·  Gate 232 m ahead", "Left stick: ride  ·  A: info  ·  B: pause and all buttons"],
  title,
  ray = false,
  moved = false,
}: {
  p: boolean;
  lines?: string[];
  title?: string;
  ray?: boolean;
  moved?: boolean;
}) {
  const { W, H } = canvas(p);
  const panel = moved ? { ...vrPanelRect(p), x: p ? 110 : 700, y: p ? 470 : 470 } : vrPanelRect(p);
  return (
    <div className="absolute inset-0 font-sans">
      <Paddock p={p} trees />
      <Ears p={p} />
      <Box r={panel} className="flex flex-col items-center justify-center rounded-md bg-[#1c1a16]/80 px-3 text-center text-stone-100 shadow-xl" >
        {title && <div className="font-semibold">{title}</div>}
        {lines.map((l) => (
          <div key={l} className={p ? "text-[11px] leading-4" : "text-sm leading-6"}>
            {l}
          </div>
        ))}
      </Box>
      {/* The right controller, low in view, with its pointing ray */}
      <svg className="absolute inset-0" width={W} height={H}>
        {ray && <line x1={W * 0.72} y1={H - 60} x2={panel.x + panel.w / 2} y2={panel.y + panel.h / 2} stroke="#93c5fd" strokeWidth="3" opacity="0.8" />}
        <ellipse cx={W * 0.72} cy={H - 40} rx="26" ry="16" fill="#1f2937" />
        <ellipse cx={W * 0.28} cy={H - 40} rx="26" ry="16" fill="#1f2937" />
      </svg>
    </div>
  );
}

/** The two controllers, with their buttons (hl = the ones lit up). */
export type Button = "lstick" | "rstick" | "x" | "y" | "a" | "b" | "lgrip" | "rgrip" | "trigger" | "meta";

export function controllerRects(p: boolean): Record<Button, Rect> {
  const s = p ? 0.62 : 1;
  const L = p ? { x: 22, y: 250 } : { x: 260, y: 170 };
  const R = p ? { x: 205, y: 250 } : { x: 680, y: 170 };
  const r = (o: { x: number; y: number }, x: number, y: number, w: number, h: number) => ({ x: o.x + x * s, y: o.y + y * s, w: w * s, h: h * s });
  return {
    lstick: r(L, 110, 60, 70, 70),
    y: r(L, 180, 30, 50, 50),
    x: r(L, 190, 100, 50, 50),
    lgrip: r(L, 40, 180, 80, 110),
    rstick: r(R, 80, 60, 70, 70),
    b: r(R, 30, 30, 50, 50),
    a: r(R, 20, 100, 50, 50),
    meta: r(R, 110, 150, 40, 40),
    rgrip: r(R, 140, 180, 80, 110),
    trigger: r(R, 40, -40, 160, 40),
  };
}

export function ControllersScreen({ p, hl = [] }: { p: boolean; hl?: Button[] }) {
  const { W, H } = canvas(p);
  const R = controllerRects(p);
  const btn = (b: Button, label: string, round = true) => (
    <Box
      key={b}
      r={R[b]}
      className={`flex items-center justify-center text-sm font-bold ${round ? "rounded-full" : "rounded-2xl"} ${
        hl.includes(b) ? "bg-amber-400 text-black ring-4 ring-amber-300/50" : "bg-[#374151] text-stone-200"
      }`}
    >
      {label}
    </Box>
  );
  const s = p ? 0.62 : 1;
  const body = (x: number, y: number) => (
    <div className="absolute rounded-[48px] bg-[#1f2937] shadow-2xl" style={{ left: x, top: y, width: 260 * s, height: 320 * s }} />
  );
  return (
    <div className="absolute inset-0 font-sans text-stone-100" style={{ background: "radial-gradient(ellipse at 50% 40%, #374151, #0b0f19)" }}>
      <Box r={{ x: 0, y: p ? 110 : 60, w: W, h: 30 }} className="text-center text-lg font-semibold">
        The controllers
      </Box>
      {body(p ? 22 : 260, p ? 250 : 170)}
      {body(p ? 205 : 680, p ? 250 : 170)}
      {btn("lstick", "Stick")}
      {btn("y", "Y")}
      {btn("x", "X")}
      {btn("lgrip", "Grip", false)}
      {btn("rstick", "Stick")}
      {btn("b", "B")}
      {btn("a", "A")}
      {btn("meta", "∞")}
      {btn("rgrip", "Grip", false)}
      {btn("trigger", "Trigger (under your finger)", false)}
      <Box r={{ x: 0, y: H - (p ? 160 : 100), w: W, h: 30 }} className="text-center text-sm text-stone-400">
        Left · Right
      </Box>
    </div>
  );
}

/** Reins or handlebars, drawn as the two hands with arrows. */
export function HandsScreen({ p, kind }: { p: boolean; kind: "reins" | "bars" }) {
  const { W, H } = canvas(p);
  const cx = W / 2;
  const cy = H * 0.52;
  const gap = p ? 70 : 140;
  return (
    <div className="absolute inset-0 font-sans text-stone-100" style={{ background: "radial-gradient(ellipse at 50% 40%, #4b3a28, #120d08)" }}>
      <svg className="absolute inset-0" width={W} height={H}>
        <defs>
          <marker id="ah" viewBox="0 0 10 10" refX="5" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
            <path d="M 0 0 L 10 5 L 0 10 z" fill="#fbbf24" />
          </marker>
        </defs>
        {kind === "reins" ? (
          <>
            <path d={`M ${cx - gap} ${cy} Q ${cx} ${cy - 160} ${cx + gap} ${cy}`} stroke="#8b5a2b" strokeWidth="6" fill="none" />
            <line x1={cx - gap} y1={cy + 20} x2={cx - gap} y2={cy + 120} stroke="#fbbf24" strokeWidth="5" markerEnd="url(#ah)" />
            <line x1={cx + gap} y1={cy - 20} x2={cx + gap} y2={cy - 110} stroke="#fbbf24" strokeWidth="5" markerEnd="url(#ah)" />
          </>
        ) : (
          <>
            <line x1={cx - gap - 40} y1={cy} x2={cx + gap + 40} y2={cy} stroke="#9ca3af" strokeWidth="10" strokeLinecap="round" />
            <path d={`M ${cx + gap + 10} ${cy - 50} A 50 50 0 0 1 ${cx + gap + 10} ${cy + 50}`} stroke="#fbbf24" strokeWidth="5" fill="none" markerEnd="url(#ah)" />
            <path d={`M ${cx - gap} ${cy + 70} L ${cx - gap - 30} ${cy + 30}`} stroke="#fbbf24" strokeWidth="5" markerEnd="url(#ah)" />
            <path d={`M ${cx + gap} ${cy - 70} L ${cx + gap + 30} ${cy - 30}`} stroke="#fbbf24" strokeWidth="5" markerEnd="url(#ah)" />
          </>
        )}
        {[-1, 1].map((sd) => (
          <ellipse key={sd} cx={cx + sd * gap} cy={cy} rx="34" ry="44" fill="#1f2937" stroke="#4b5563" strokeWidth="3" />
        ))}
      </svg>
      <Box r={{ x: 20, y: p ? 120 : 80, w: W - 40, h: 40 }} className="text-center text-xl font-semibold">
        {kind === "reins" ? "Reins (horse)" : "Handlebars (motorbike)"}
      </Box>
      <Box r={{ x: 20, y: H - (p ? 260 : 190), w: W - 40, h: 150 }} className={`text-center text-stone-200 ${p ? "text-sm" : "text-base"}`}>
        {kind === "reins" ? (
          <>
            Hold both grip buttons to take up the reins.
            <br />
            Pull one hand back to turn that way · both back to stop · push both forward to go on.
          </>
        ) : (
          <>
            Hold both grips. Turn them like real bars (right hand forward turns left).
            <br />
            Twist the right grip back for throttle · squeeze a trigger to brake.
          </>
        )}
      </Box>
    </div>
  );
}
