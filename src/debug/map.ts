import type { RiderState } from "@/src/riders/types";
import { BREAK_ALERT, BREAK_BOLT, BREAK_RETURN } from "@/src/sim/breakaway";
import { GRAZING, TROTTING, type Herd } from "@/src/sim/herd";
import type { MobGroup } from "@/src/sim/metrics";
import type { World } from "@/src/sim/world";
import type { Highlight } from "./settings";

/**
 * The herd settings page's top-down map: paddock, yards, dam, timber, rocks, the cattle as little
 * cow shapes and the rider on a horse. North is up; world x right, z down, metres. While a slider
 * is hovered, what it controls is drawn over the top (see drawHighlight).
 */

export type ColourMode = "coat" | "state" | "agitation";

export interface MapView {
  colour: ColourMode;
  zones: boolean;
  follow: boolean;
  highlight: Highlight | null;
}

const COAT_COLOURS = ["#e6dfd2", "#a5552e", "#30261f"];
const STATE_COLOURS = ["#7a8a5a", "#e0c040", "#e04a2a"];
const DEG = Math.PI / 180;
const TAU = Math.PI * 2;

export function drawMap(
  ctx: CanvasRenderingContext2D,
  canvas: HTMLCanvasElement,
  world: World,
  herd: Herd,
  rider: RiderState,
  o: MapView,
  zoom: number,
  groups: MobGroup[],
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
  /** One screen pixel in metres, for line widths that stay crisp at any zoom. */
  const px = 1 / scale;

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  // Scrub outside the fences.
  ctx.fillStyle = "#3b3427";
  ctx.fillRect(0, 0, w, h);
  ctx.setTransform(dpr * scale, 0, 0, dpr * scale, dpr * (w / 2 - cx * scale), dpr * (h / 2 - cz * scale));

  drawGround(ctx, world, px, scale);
  drawWater(ctx, world);
  drawDeadwoodAndRocks(ctx, world, px);
  drawTrees(ctx, world, px);

  const c = herd.config;
  if (o.zones) {
    ctx.lineWidth = Math.max(0.15, 0.6 * px);
    for (let i = 0; i < herd.count; i++) {
      ctx.strokeStyle = herd.temperament[i] > 0.5 ? "rgba(255,120,60,0.35)" : "rgba(255,255,255,0.22)";
      ctx.beginPath();
      ctx.arc(herd.x[i], herd.z[i], flightRadiusOf(herd, i), 0, TAU);
      ctx.stroke();
    }
  }
  if (o.highlight) drawHighlight(ctx, world, herd, rider, o.highlight, px, groups, true);

  drawCattle(ctx, herd, o.colour);

  // Rider: base flight radius ring under the horse.
  ctx.strokeStyle = "rgba(80,160,255,0.7)";
  ctx.lineWidth = Math.max(0.2, 1.2 * px);
  ctx.beginPath();
  ctx.arc(rider.x, rider.z, c.flightRadius, 0, TAU);
  ctx.stroke();
  if (o.highlight) drawHighlight(ctx, world, herd, rider, o.highlight, px, groups, false);
  drawRider(ctx, rider, px);
}

/** Flight radius of one animal right now (fresh and stirred-up cattle have bigger zones). */
function flightRadiusOf(herd: Herd, i: number): number {
  const c = herd.config;
  return c.flightRadius * (1 + herd.temperament[i] * c.flightFreshScale) * (1 + herd.agitation[i] * c.flightAgitationScale);
}

function fillRect(ctx: CanvasRenderingContext2D, r: { minX: number; maxX: number; minZ: number; maxZ: number }, colour: string) {
  ctx.fillStyle = colour;
  ctx.fillRect(r.minX, r.minZ, r.maxX - r.minX, r.maxZ - r.minZ);
}

function drawGround(ctx: CanvasRenderingContext2D, world: World, px: number, scale: number) {
  const p = world.paddock;
  // Dry grass, a touch greener towards the south.
  const g = ctx.createLinearGradient(0, p.minZ, 0, p.maxZ);
  g.addColorStop(0, "#a69c66");
  g.addColorStop(1, "#959a62");
  ctx.fillStyle = g;
  ctx.fillRect(p.minX, p.minZ, p.maxX - p.minX, p.maxZ - p.minZ);
  // Trodden dirt in the yards.
  fillRect(ctx, world.yard, "#8c7352");
  if (world.holding) fillRect(ctx, world.holding, "#977d59");

  // Subtle 50 m grid (10 m when zoomed right in) for scale.
  const step = scale > 8 ? 10 : 50;
  ctx.strokeStyle = "rgba(60,45,20,0.12)";
  ctx.lineWidth = px;
  ctx.beginPath();
  for (let gx = p.minX; gx <= p.maxX; gx += step) {
    ctx.moveTo(gx, p.minZ);
    ctx.lineTo(gx, p.maxZ);
  }
  for (let gz = p.minZ; gz <= p.maxZ; gz += step) {
    ctx.moveTo(p.minX, gz);
    ctx.lineTo(p.maxX, gz);
  }
  ctx.stroke();

  // Fences as rails: a dark shadow line under a pale timber rail.
  ctx.lineCap = "round";
  ctx.beginPath();
  for (const f of world.fences) {
    ctx.moveTo(f.ax, f.az);
    ctx.lineTo(f.bx, f.bz);
  }
  ctx.strokeStyle = "rgba(30,22,12,0.7)";
  ctx.lineWidth = Math.max(0.7, 3 * px);
  ctx.stroke();
  ctx.strokeStyle = "#efe3c6";
  ctx.lineWidth = Math.max(0.3, 1.4 * px);
  ctx.stroke();
  ctx.lineCap = "butt";
}

function drawWater(ctx: CanvasRenderingContext2D, world: World) {
  for (const d of world.water) {
    // Muddy bank, open water, a lighter middle.
    disc(ctx, d.x, d.z, d.radius + 2.5, "#7a6544");
    disc(ctx, d.x, d.z, d.radius, "#3f7fa6");
    disc(ctx, d.x - d.radius * 0.15, d.z - d.radius * 0.15, d.radius * 0.6, "rgba(120,175,205,0.45)");
  }
}

function drawDeadwoodAndRocks(ctx: CanvasRenderingContext2D, world: World, px: number) {
  ctx.lineCap = "round";
  for (const d of world.deadwood) {
    if (d.kind === "log" && d.circles.length > 1) {
      const a = d.circles[0];
      const e = d.circles[d.circles.length - 1];
      ctx.strokeStyle = "#5a4330";
      ctx.lineWidth = a.r * 2 + px;
      line(ctx, a.x, a.z, e.x, e.z);
      ctx.strokeStyle = "#7a5c40";
      ctx.lineWidth = a.r * 1.4;
      line(ctx, a.x, a.z, e.x, e.z);
    } else {
      for (const c of d.circles) {
        disc(ctx, c.x, c.z, c.r, "#5a4330");
        disc(ctx, c.x, c.z, c.r * 0.6, "#8a6c4c");
      }
    }
  }
  ctx.lineCap = "butt";
  for (const r of world.rocks) {
    // The slab is long and thin; the others round. A soft shadow to the south-east.
    const long = r.variant === 1 ? 1.35 : 1;
    const thin = r.variant === 1 ? 0.7 : 1;
    ctx.fillStyle = "rgba(20,15,10,0.35)";
    ctx.beginPath();
    ctx.ellipse(r.x + 0.35, r.z + 0.35, r.radius * long, r.radius * thin, r.turn, 0, TAU);
    ctx.fill();
    ctx.fillStyle = "#8f8b82";
    ctx.beginPath();
    ctx.ellipse(r.x, r.z, r.radius * long, r.radius * thin, r.turn, 0, TAU);
    ctx.fill();
    ctx.fillStyle = "rgba(255,255,255,0.18)";
    ctx.beginPath();
    ctx.ellipse(r.x - r.radius * 0.25, r.z - r.radius * 0.25, r.radius * long * 0.5, r.radius * thin * 0.45, r.turn, 0, TAU);
    ctx.fill();
  }
}

function drawTrees(ctx: CanvasRenderingContext2D, world: World, px: number) {
  // Canopy (blocks the cattle's sight of the rider) and trunk (blocks movement).
  for (const t of world.trees) {
    const r = t.canopy * Math.SQRT1_2;
    disc(ctx, t.x + 0.6, t.z + 0.6, r, "rgba(25,30,15,0.25)");
    disc(ctx, t.x, t.z, r, "rgba(64,98,44,0.85)");
    disc(ctx, t.x - r * 0.2, t.z - r * 0.2, r * 0.6, "rgba(110,145,70,0.45)");
    disc(ctx, t.x, t.z, Math.max(t.trunk, 1.5 * px), "#3d2a18");
  }
}

function drawCattle(ctx: CanvasRenderingContext2D, herd: Herd, colour: ColourMode) {
  for (let i = 0; i < herd.count; i++) {
    const s = herd.size[i];
    const len = 2.2 * s;
    const wid = 0.95 * s;
    ctx.save();
    ctx.translate(herd.x[i], herd.z[i]);
    // Heading h faces (sin h, cos h); canvas rotate is clockwise from +x. Nose along +x from here.
    ctx.rotate(Math.atan2(Math.cos(herd.heading[i]), Math.sin(herd.heading[i])));
    ctx.globalAlpha = herd.state[i] === GRAZING && colour === "coat" ? 0.9 : 1;
    ctx.fillStyle =
      colour === "coat" ? COAT_COLOURS[herd.coat[i]] : colour === "state" ? STATE_COLOURS[herd.state[i]] : agitationColour(herd.agitation[i]);
    cowPath(ctx, len, wid, s);
    ctx.fill();
    // Stirred-up cattle go redder in coat colours.
    const a = herd.agitation[i];
    if (colour === "coat" && a > 0.15) {
      ctx.fillStyle = `rgba(225,55,35,${Math.min(0.85, (a - 0.15) * 1.6).toFixed(2)})`;
      ctx.fill();
    }
    ctx.lineWidth = 0.14;
    ctx.strokeStyle = "rgba(25,18,10,0.55)";
    ctx.stroke();
    const bs = herd.brk.state[i];
    if (bs === BREAK_ALERT || bs === BREAK_BOLT || bs === BREAK_RETURN) {
      // Breakaway markers: amber = the tell, red = bolting, green = turned back.
      ctx.strokeStyle = bs === BREAK_ALERT ? "#ffc020" : bs === BREAK_BOLT ? "#ff3020" : "#30d070";
      ctx.lineWidth = 0.5;
      ctx.strokeRect(-len / 2 - 0.5, -wid / 2 - 0.5, len + 0.5 * s + 1, wid + 1);
    } else if (herd.state[i] === TROTTING && colour === "coat") {
      ctx.strokeStyle = "#e04a2a";
      ctx.lineWidth = 0.3;
      ctx.stroke();
    }
    ctx.restore();
  }
  ctx.globalAlpha = 1;
}

/** A cow from above, nose along +x: body, head and a pair of ears. */
function cowPath(ctx: CanvasRenderingContext2D, len: number, wid: number, s: number) {
  ctx.beginPath();
  ctx.ellipse(-0.05 * len, 0, len / 2, wid / 2, 0, 0, TAU);
  ctx.moveTo(len / 2 + 0.5 * s, 0);
  ctx.ellipse(len / 2 + 0.15 * s, 0, 0.36 * s, 0.26 * s, 0, 0, TAU);
  ctx.moveTo(len / 2 + 0.05 * s, 0.32 * s);
  ctx.ellipse(len / 2 - 0.05 * s, 0.32 * s, 0.1 * s, 0.16 * s, 0, 0, TAU);
  ctx.moveTo(len / 2 + 0.05 * s, -0.32 * s);
  ctx.ellipse(len / 2 - 0.05 * s, -0.32 * s, 0.1 * s, 0.16 * s, 0, 0, TAU);
}

/** The rider: a bay horse with a rider in a blue shirt and a hat, never smaller than ~18 px. */
function drawRider(ctx: CanvasRenderingContext2D, rider: RiderState, px: number) {
  const k = Math.max(1, (18 * px) / 2.6);
  ctx.save();
  ctx.translate(rider.x, rider.z);
  ctx.rotate(Math.atan2(Math.cos(rider.heading), Math.sin(rider.heading)));
  ctx.scale(k, k);
  ctx.lineWidth = 0.12;
  ctx.strokeStyle = "rgba(255,255,255,0.9)";
  // Tail.
  ctx.fillStyle = "#24160c";
  ctx.beginPath();
  ctx.ellipse(-1.35, 0, 0.35, 0.12, 0, 0, TAU);
  ctx.fill();
  // Body, then neck and head.
  ctx.fillStyle = "#6b3d1f";
  ctx.beginPath();
  ctx.ellipse(-0.1, 0, 1.15, 0.42, 0, 0, TAU);
  ctx.moveTo(1.6, 0);
  ctx.ellipse(1.25, 0, 0.5, 0.2, 0, 0, TAU);
  ctx.stroke();
  ctx.fill();
  // Rider: shoulders and hat.
  ctx.fillStyle = "#3a8dff";
  ctx.beginPath();
  ctx.ellipse(-0.05, 0, 0.28, 0.5, 0, 0, TAU);
  ctx.fill();
  ctx.stroke();
  disc(ctx, 0, 0, 0.3, "#d9b47a");
  ctx.restore();
}

/** Nearest few cattle to the rider (not yarded), for drawing examples on. */
function nearest(herd: Herd, rider: RiderState, n: number): number[] {
  const best: { i: number; d: number }[] = [];
  for (let i = 0; i < herd.count; i++) {
    if (herd.yarded[i]) continue;
    const d = (herd.x[i] - rider.x) ** 2 + (herd.z[i] - rider.z) ** 2;
    if (best.length < n || d < best[best.length - 1].d) {
      best.push({ i, d });
      best.sort((a, b) => a.d - b.d);
      if (best.length > n) best.pop();
    }
  }
  return best.map((x) => x.i);
}

/**
 * Draws what a hovered slider controls. Called twice: under the cattle (fills) and over them
 * (outlines), so the cattle stay visible.
 */
function drawHighlight(
  ctx: CanvasRenderingContext2D,
  world: World,
  herd: Herd,
  rider: RiderState,
  hl: Highlight,
  px: number,
  groups: MobGroup[],
  under: boolean,
) {
  const c = herd.config;
  const thick = Math.max(0.3, 2 * px);
  const ring = (x: number, z: number, r: number, colour: string, dashed = false) => {
    ctx.strokeStyle = colour;
    ctx.lineWidth = thick;
    ctx.setLineDash(dashed ? [6 * px, 4 * px] : []);
    ctx.beginPath();
    ctx.arc(x, z, Math.max(0, r), 0, TAU);
    ctx.stroke();
    ctx.setLineDash([]);
  };
  const riderRing = (r: number) => {
    if (under) disc(ctx, rider.x, rider.z, r, "rgba(245,180,60,0.14)");
    else ring(rider.x, rider.z, r, "#f5b43c");
  };
  /** Angle on the canvas of an animal's nose direction. */
  const noseAngle = (i: number) => Math.atan2(Math.cos(herd.heading[i]), Math.sin(herd.heading[i]));
  const sector = (x: number, z: number, r: number, a0: number, a1: number, fill: string) => {
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.moveTo(x, z);
    ctx.arc(x, z, r, a0, a1);
    ctx.closePath();
    ctx.fill();
  };

  switch (hl) {
    case "flight":
      if (under) break;
      for (let i = 0; i < herd.count; i++) {
        if (herd.yarded[i]) continue;
        ring(herd.x[i], herd.z[i], flightRadiusOf(herd, i), herd.temperament[i] > 0.5 ? "rgba(255,130,60,0.6)" : "rgba(255,255,255,0.45)");
      }
      ring(rider.x, rider.z, c.flightRadius * c.criticalDistanceFraction, "#ff6040", true);
      break;
    case "balance":
      for (const i of nearest(herd, rider, 3)) {
        const r = flightRadiusOf(herd, i);
        const a = noseAngle(i);
        const bal = c.balanceAngle * DEG;
        if (under) {
          sector(herd.x[i], herd.z[i], r, a - bal, a + bal, "rgba(245,170,50,0.35)");
          sector(herd.x[i], herd.z[i], r, a + bal, a + TAU - bal, "rgba(70,150,255,0.3)");
        } else {
          // The shoulder line: the point of balance either side.
          ctx.strokeStyle = "#fff";
          ctx.lineWidth = thick;
          for (const sgn of [-1, 1]) line(ctx, herd.x[i], herd.z[i], herd.x[i] + Math.cos(a + sgn * bal) * r, herd.z[i] + Math.sin(a + sgn * bal) * r);
        }
      }
      break;
    case "follow":
      if (!under) break;
      for (const i of nearest(herd, rider, 4)) {
        const a = noseAngle(i);
        sector(herd.x[i], herd.z[i], c.neighbourRadius * 1.5, a - c.followConeAngle * DEG, a + c.followConeAngle * DEG, "rgba(120,230,120,0.35)");
      }
      break;
    case "neighbours":
      for (const i of nearest(herd, rider, 3)) {
        if (under) {
          disc(ctx, herd.x[i], herd.z[i], c.neighbourRadius, "rgba(120,230,120,0.2)");
          continue;
        }
        ring(herd.x[i], herd.z[i], c.neighbourRadius, "#8fe68f");
        ring(herd.x[i], herd.z[i], c.separationRadius, "#ff7050");
        // Who it's paying attention to.
        ctx.strokeStyle = "rgba(255,255,255,0.6)";
        ctx.lineWidth = Math.max(0.1, px);
        for (let j = 0; j < herd.count; j++) {
          if (j === i) continue;
          const d2 = (herd.x[j] - herd.x[i]) ** 2 + (herd.z[j] - herd.z[i]) ** 2;
          if (d2 < c.neighbourRadius ** 2) line(ctx, herd.x[i], herd.z[i], herd.x[j], herd.z[j]);
        }
      }
      break;
    case "merge": {
      if (!under) {
        // Label each mob with its head count.
        ctx.fillStyle = "#fff";
        ctx.font = `${12 * px}px ui-sans-serif, system-ui, sans-serif`;
        ctx.textAlign = "center";
        for (const g of groups) if (g.size > 2) ctx.fillText(`${g.size}`, g.cx, g.cz - 4);
        break;
      }
      // One path, filled once: the union of half-merge-distance halos, so two mobs' halos touch
      // when they're within merge distance of each other.
      ctx.fillStyle = "rgba(110,170,255,0.25)";
      ctx.beginPath();
      const r = c.mergeDistance / 2;
      for (let i = 0; i < herd.count; i++) {
        if (herd.yarded[i]) continue;
        ctx.moveTo(herd.x[i] + r, herd.z[i]);
        ctx.arc(herd.x[i], herd.z[i], r, 0, TAU);
      }
      ctx.fill("nonzero");
      break;
    }
    case "worked":
      riderRing(c.workedDistance);
      break;
    case "headoff":
      riderRing(c.breakHeadOffDistance);
      break;
    case "leadRoll":
      riderRing(c.leadRollDistance);
      break;
    case "ring":
      riderRing(c.millRiderRange);
      break;
    case "water":
      for (const d of world.water) {
        if (under) disc(ctx, d.x, d.z, c.waterRange, "rgba(80,160,230,0.15)");
        else {
          ring(d.x, d.z, c.waterRange, "#6fb6e8", true);
          ring(d.x, d.z, d.radius + c.arriveDistance, "#9fd4f5");
        }
      }
      break;
    case "shade":
      if (!under) break;
      ctx.fillStyle = "rgba(150,220,90,0.25)";
      ctx.beginPath();
      for (const t of world.trees) {
        const r = t.canopy * Math.SQRT1_2 + c.arriveDistance;
        ctx.moveTo(t.x + r, t.z);
        ctx.arc(t.x, t.z, r, 0, TAU);
      }
      ctx.fill("nonzero");
      break;
    case "gate":
      for (const g of [world.gate, world.innerGate]) {
        if (!g) continue;
        if (under) disc(ctx, g.x, g.z, c.gateAttractRadius, "rgba(245,180,60,0.18)");
        else ring(g.x, g.z, c.gateAttractRadius, "#f5b43c");
      }
      break;
    case "mother":
      if (under) break;
      ctx.lineWidth = Math.max(0.2, 1.5 * px);
      for (let i = 0; i < herd.count; i++) {
        const m = herd.mother[i];
        if (m < 0) continue;
        const far = Math.hypot(herd.x[m] - herd.x[i], herd.z[m] - herd.z[i]) > c.mismotherDistance;
        ctx.strokeStyle = far ? "#ff4030" : "rgba(255,255,255,0.7)";
        line(ctx, herd.x[i], herd.z[i], herd.x[m], herd.z[m]);
      }
      break;
  }
}

function disc(ctx: CanvasRenderingContext2D, x: number, z: number, r: number, colour: string) {
  ctx.fillStyle = colour;
  ctx.beginPath();
  ctx.arc(x, z, Math.max(0, r), 0, TAU);
  ctx.fill();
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
