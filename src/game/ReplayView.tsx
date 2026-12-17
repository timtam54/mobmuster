import { useEffect, useRef, useState } from "react";
import type { World } from "@/src/sim/world";
import type { Replay, ReplayEventKind } from "./replay";

const EVENT_STYLE: Record<ReplayEventKind, { colour: string; label: string }> = {
  break: { colour: "#ef4444", label: "Blew out" },
  spill: { colour: "#f59e0b", label: "Spilled" },
  turned: { colour: "#34d399", label: "Turned back" },
  escaped: { colour: "#a78bfa", label: "Stood off" },
  chased: { colour: "#fb923c", label: "Chased" },
  crash: { colour: "#f43f5e", label: "Crash" },
};
/** How long a marker stays on the map after it happens, s. */
const MARKER_LIFE = 25;
const SPEEDS = [1, 4, 8, 16];

/**
 * Watch the muster back from above: you (blue, with your track), the cattle coloured by how stirred
 * up they were (green calm → red), and markers where they blew out, were turned back or chased, and
 * where you crashed. Play, speed it up, or drag along the timeline; the timeline shows when each thing
 * happened.
 */
export function ReplayView({
  replay,
  world,
  flightRadius,
  onClose,
}: {
  replay: Replay;
  world: World;
  flightRadius: number;
  onClose: () => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const { frames, events } = replay;
  const end = frames.length ? frames[frames.length - 1].t : 0;
  const [t, setT] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [speed, setSpeed] = useState(8);
  const tRef = useRef(0);
  useEffect(() => {
    tRef.current = t;
  }, [t]);

  // Play.
  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = (now - last) / 1000;
      last = now;
      const next = Math.min(end, tRef.current + dt * speed);
      tRef.current = next;
      setT(next);
      if (next >= end) setPlaying(false);
      else raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, speed, end]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if (e.key === " ") {
        e.preventDefault();
        setPlaying((p) => !p);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  // Draw.
  useEffect(() => {
    const cv = canvas.current;
    if (!cv || frames.length === 0) return;
    const dpr = window.devicePixelRatio || 1;
    const w = cv.clientWidth;
    const hgt = cv.clientHeight;
    if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(hgt * dpr)) {
      cv.width = Math.round(w * dpr);
      cv.height = Math.round(hgt * dpr);
    }
    const g = cv.getContext("2d")!;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);

    // Fit the paddock and yards.
    const rects = [world.paddock, world.yard, ...(world.holding ? [world.holding] : [])];
    const minX = Math.min(...rects.map((r) => r.minX)) - 10;
    const maxX = Math.max(...rects.map((r) => r.maxX)) + 10;
    const minZ = Math.min(...rects.map((r) => r.minZ)) - 10;
    const maxZ = Math.max(...rects.map((r) => r.maxZ)) + 10;
    const k = Math.min(w / (maxX - minX), hgt / (maxZ - minZ));
    const ox = (w - (maxX - minX) * k) / 2 - minX * k;
    const oz = (hgt - (maxZ - minZ) * k) / 2 - minZ * k;
    const X = (x: number) => ox + x * k;
    const Z = (z: number) => oz + z * k;

    // Ground, yards, fences.
    g.fillStyle = "#2a2620";
    g.fillRect(0, 0, w, hgt);
    g.fillStyle = "#4a4632";
    const fillRect = (r: { minX: number; maxX: number; minZ: number; maxZ: number }, c: string) => {
      g.fillStyle = c;
      g.fillRect(X(r.minX), Z(r.minZ), (r.maxX - r.minX) * k, (r.maxZ - r.minZ) * k);
    };
    fillRect(world.paddock, "#4a4632");
    if (world.holding) fillRect(world.holding, "#5a4a35");
    fillRect(world.yard, "#6b5338");
    for (const d of world.water) {
      g.fillStyle = "#3b6e8f";
      g.beginPath();
      g.arc(X(d.x), Z(d.z), d.radius * k, 0, Math.PI * 2);
      g.fill();
    }
    g.fillStyle = "rgba(60,110,50,0.75)";
    for (const tr of world.trees) {
      g.beginPath();
      g.arc(X(tr.x), Z(tr.z), Math.max(1.5, tr.canopy * k), 0, Math.PI * 2);
      g.fill();
    }
    g.fillStyle = "#8a8478";
    for (const rk of world.rocks) {
      g.beginPath();
      g.arc(X(rk.x), Z(rk.z), Math.max(1, rk.radius * k), 0, Math.PI * 2);
      g.fill();
    }
    g.strokeStyle = "#c9b38a";
    g.lineWidth = 1.5;
    g.beginPath();
    for (const f of world.fences) {
      g.moveTo(X(f.ax), Z(f.az));
      g.lineTo(X(f.bx), Z(f.bz));
    }
    g.stroke();
    // The gate, open.
    g.strokeStyle = "#f59e0b";
    g.lineWidth = 3;
    g.beginPath();
    g.moveTo(X(world.gate.x - world.gate.width / 2), Z(world.gate.z));
    g.lineTo(X(world.gate.x + world.gate.width / 2), Z(world.gate.z));
    g.stroke();

    // This moment, between two recorded seconds.
    let i = 0;
    while (i < frames.length - 2 && frames[i + 1].t <= t) i++;
    const a = frames[i];
    const b = frames[Math.min(i + 1, frames.length - 1)];
    const u = b.t > a.t ? Math.min(1, Math.max(0, (t - a.t) / (b.t - a.t))) : 0;
    const n = a.ag.length;

    // Your track over the last minute.
    g.strokeStyle = "rgba(96,165,250,0.55)";
    g.lineWidth = 2;
    g.beginPath();
    let started = false;
    for (let q = 0; q <= i; q++) {
      if (frames[q].t < t - 60) continue;
      if (!started) g.moveTo(X(frames[q].rx), Z(frames[q].rz));
      else g.lineTo(X(frames[q].rx), Z(frames[q].rz));
      started = true;
    }
    g.stroke();

    // Cattle.
    for (let c = 0; c < n; c++) {
      const x = (a.pos[c * 2] + (b.pos[c * 2] - a.pos[c * 2]) * u) / 10;
      const z = (a.pos[c * 2 + 1] + (b.pos[c * 2 + 1] - a.pos[c * 2 + 1]) * u) / 10;
      const ag = (a.ag[c] + (b.ag[c] - a.ag[c]) * u) / 255;
      g.fillStyle = `rgb(${Math.round(110 + 145 * ag)},${Math.round(190 - 140 * ag)},${Math.round(90 - 40 * ag)})`;
      g.beginPath();
      g.arc(X(x), Z(z), Math.max(1.2, (replay.calf[c] ? 0.7 : 1.1) * k), 0, Math.PI * 2);
      g.fill();
    }

    // You, and your flight-zone reach.
    const rx = a.rx + (b.rx - a.rx) * u;
    const rz = a.rz + (b.rz - a.rz) * u;
    g.strokeStyle = "rgba(96,165,250,0.35)";
    g.lineWidth = 1;
    g.beginPath();
    g.arc(X(rx), Z(rz), flightRadius * k, 0, Math.PI * 2);
    g.stroke();
    g.fillStyle = "#60a5fa";
    g.beginPath();
    g.arc(X(rx), Z(rz), Math.max(3, 1.6 * k), 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = "#dbeafe";
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(X(rx), Z(rz));
    g.lineTo(X(rx + Math.sin(a.rh) * 6), Z(rz + Math.cos(a.rh) * 6));
    g.stroke();

    // What happened recently.
    g.font = "12px system-ui, sans-serif";
    for (const e of events) {
      if (e.t > t || e.t < t - MARKER_LIFE) continue;
      const fade = 1 - (t - e.t) / MARKER_LIFE;
      const st = EVENT_STYLE[e.kind];
      g.globalAlpha = 0.25 + 0.75 * fade;
      g.strokeStyle = st.colour;
      g.lineWidth = 2;
      g.beginPath();
      g.arc(X(e.x), Z(e.z), 7, 0, Math.PI * 2);
      g.stroke();
      g.fillStyle = st.colour;
      g.fillText(st.label, X(e.x) + 9, Z(e.z) + 4);
      g.globalAlpha = 1;
    }
  });

  const counts = events.reduce<Partial<Record<ReplayEventKind, number>>>((m, e) => ({ ...m, [e.kind]: (m[e.kind] ?? 0) + 1 }), {});
  const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

  return (
    <div className="absolute inset-0 z-50 flex flex-col bg-[#1c1914] text-stone-100">
      <div className="flex flex-wrap items-center gap-3 border-b border-stone-800 px-4 py-2 text-sm">
        <span className="font-semibold">Your muster, from above</span>
        <button onClick={() => (t >= end ? (setT(0), setPlaying(true)) : setPlaying((p) => !p))} className="rounded-full bg-amber-500 px-3 py-1 font-semibold text-black hover:bg-amber-400">
          {playing ? "❚❚ Pause" : t >= end ? "↺ Again" : "▶ Play"}
        </button>
        <div className="flex gap-1" role="radiogroup" aria-label="Speed">
          {SPEEDS.map((sp) => (
            <button
              key={sp}
              role="radio"
              aria-checked={speed === sp}
              onClick={() => setSpeed(sp)}
              className={`rounded-full px-2 py-0.5 text-xs ${speed === sp ? "bg-stone-200 text-black" : "bg-stone-700 hover:bg-stone-600"}`}
            >
              ×{sp}
            </button>
          ))}
        </div>
        <span className="tabular-nums text-stone-400">
          {mmss(t)} / {mmss(end)}
        </span>
        <button onClick={onClose} className="ml-auto rounded-full bg-stone-700 px-3 py-1 hover:bg-stone-600">
          Close ✕
        </button>
      </div>
      <canvas ref={canvas} className="min-h-0 w-full flex-1" />
      <div className="border-t border-stone-800 px-4 py-2">
        {/* Timeline: drag to any moment; ticks show when things happened. */}
        <div className="relative h-8">
          {events.map((e, k) => (
            <span
              key={k}
              title={`${EVENT_STYLE[e.kind].label} at ${mmss(e.t)}`}
              className="absolute top-0 h-3 w-0.5"
              style={{ left: `${(e.t / Math.max(1, end)) * 100}%`, background: EVENT_STYLE[e.kind].colour }}
            />
          ))}
          <input
            type="range"
            min={0}
            max={end}
            step={0.5}
            value={t}
            onChange={(e) => {
              setPlaying(false);
              setT(Number(e.target.value));
            }}
            className="absolute bottom-0 w-full accent-amber-500"
            aria-label="Time"
          />
        </div>
        <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-xs text-stone-400">
          <span>
            <span className="text-sky-400">●</span> you · cattle <span className="text-emerald-400">calm</span> →{" "}
            <span className="text-red-400">stirred up</span>
          </span>
          {(Object.keys(EVENT_STYLE) as ReplayEventKind[]).map((kind) =>
            counts[kind] ? (
              <span key={kind}>
                <span style={{ color: EVENT_STYLE[kind].colour }}>◯</span> {EVENT_STYLE[kind].label} {counts[kind]}
              </span>
            ) : null,
          )}
        </div>
      </div>
    </div>
  );
}
