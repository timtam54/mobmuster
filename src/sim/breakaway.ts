import type { HerdConfig } from "./config";
import type { Herd, PressureSource } from "./herd";
import { randRange, type Rng } from "./random";

/**
 * Breakaways: individual cattle (mostly weaners and calves) testing the
 * rider by bolting from the edge of the mob, and learning from what happens.
 *
 * Built from the reference footage:
 *  - An animal on the edge of the mob, with open country ahead and a rider
 *    closing in, may break. Animals in the middle almost never do.
 *  - It shows a tell first: stops, head up, faces out for 2-5 s. Easing off
 *    then lets it settle without a break.
 *  - Most breaks are spills: a few head walk or trot 10-30 m out and drift
 *    back by themselves, sooner if a rider holds that side. Bold, stirred-up
 *    animals (rarely calves) commit to a bolt at a canter/gallop instead,
 *    often taking a mate or two with them, and tire after ~20 s.
 *  - Heading it off (getting ahead of its shoulder, on its escape line) turns
 *    it back to the mob. Each lesson makes it less likely to try again.
 *  - A lone weaner that blows out runs ~50 m and stands off. Left alone it
 *    settles and either comes back by itself (no mates out there) or can be
 *    brought back quietly once it has settled, which is a lesson too.
 *    Chasing it straight away just chases it further and makes it bolder
 *    ("get on the blade of them and you'll just chase them away").
 *  - Cattle settle with time spent quietly in the mob, so testers come out
 *    early (while "ringing" a fresh mob) and the drive gets quieter.
 */

export const ADULT = 0;
export const WEANER = 1;
export const CALF = 2;
export const AGE_NAMES = ["cow", "weaner", "calf"] as const;

/** Seconds a bolt must run before a rider in front counts as heading it off. */
const MIN_BOLT_BEFORE_HEAD = 1;

export const BREAK_NONE = 0;
export const BREAK_ALERT = 1;
export const BREAK_BOLT = 2;
export const BREAK_RETURN = 3;

export type BreakEventKind = "alert" | "settled" | "spill" | "break" | "turned" | "escaped" | "rejoined";

export interface BreakEvent {
  kind: BreakEventKind;
  animal: number;
  time: number;
  x: number;
  z: number;
}

export interface BreakStats {
  /** Animals that bolted (including mates that went with them). */
  breaks: number;
  turned: number;
  escaped: number;
  /** Tells that were defused by easing off before a break. */
  settled: number;
  /** Low-commitment spills (walk/trot out a short way, then drift back). */
  spills: number;
  /** Strays brought back quietly by the rider after they'd settled. */
  fetched: number;
  /** Bolters the rider chased away (got on their tail instead of letting them settle). */
  chased: number;
}

export interface BreakawayState {
  ageClass: Uint8Array;
  /** 0..1, how likely this animal is to test the rider. Changes with experience. */
  tendency: Float32Array;
  state: Uint8Array;
  timer: Float32Array;
  dirX: Float32Array;
  dirZ: Float32Array;
  originX: Float32Array;
  originZ: Float32Array;
  stamina: Float32Array;
  /** 1 = a committed bolt that has to be headed; 0 = a spill that drifts back by itself. */
  hard: Uint8Array;
  /** How far a spill goes before it drifts back, m. */
  spillDist: Float32Array;
  /** Seconds a rider has been on this bolter's tail (chasing it). */
  chased: Float32Array;
  /** Staged by the guided demo: this animal's tell always ends in a committed bolt. */
  forceHard: Uint8Array;
  /** Seconds spent quietly in the mob; makes breaks less likely. */
  calm: Float32Array;
  /** Got away earlier and hasn't been brought back yet. */
  stray: Uint8Array;
  /** Steering override for the main herd step (alert, bolt, return). */
  override: Uint8Array;
  ovX: Float32Array;
  ovZ: Float32Array;
  ovSpeed: Float32Array;
  events: BreakEvent[];
  stats: BreakStats;
  buf: Int32Array;
  far: Int32Array;
}

export function createBreakawayState(n: number): BreakawayState {
  const f32 = () => new Float32Array(n);
  return {
    ageClass: new Uint8Array(n),
    tendency: f32(),
    state: new Uint8Array(n),
    timer: f32(),
    dirX: f32(),
    dirZ: f32(),
    originX: f32(),
    originZ: f32(),
    stamina: new Float32Array(n).fill(1),
    hard: new Uint8Array(n),
    spillDist: f32(),
    forceHard: new Uint8Array(n),
    chased: f32(),
    calm: f32(),
    stray: new Uint8Array(n),
    override: new Uint8Array(n),
    ovX: f32(),
    ovZ: f32(),
    ovSpeed: f32(),
    events: [],
    stats: { breaks: 0, turned: 0, escaped: 0, settled: 0, spills: 0, fetched: 0, chased: 0 },
    buf: new Int32Array(64),
    far: new Int32Array(256),
  };
}

/** Give each animal its starting break tendency from its age and temperament. */
export function initTendencies(herd: Herd, rng: Rng): void {
  const c = herd.config;
  const b = herd.brk;
  const base = [c.breakTendencyCow, c.breakTendencyWeaner, c.breakTendencyCalf];
  for (let i = 0; i < herd.count; i++) {
    const t = base[b.ageClass[i]] * (0.4 + 1.2 * herd.temperament[i]) * randRange(rng, 0.4, 1.6);
    b.tendency[i] = Math.min(1, t);
  }
}

function emit(herd: Herd, kind: BreakEventKind, i: number) {
  const b = herd.brk;
  b.events.push({ kind, animal: i, time: herd.time, x: herd.x[i], z: herd.z[i] });
  if (b.events.length > 200) b.events.splice(0, b.events.length - 200);
}

/** Nearest rider and how it relates to animal i. */
function nearestSource(herd: Herd, i: number, sources: readonly PressureSource[]) {
  let best: PressureSource | null = null;
  let bestD = Infinity;
  for (const s of sources) {
    const d = Math.hypot(herd.x[i] - s.x, herd.z[i] - s.z);
    if (d < bestD) {
      bestD = d;
      best = s;
    }
  }
  return { src: best, d: bestD };
}

/**
 * Run once per sim step, after the spatial grid is rebuilt and before the
 * main steering pass, which applies the overrides written here.
 */
export function updateBreakaways(herd: Herd, sources: readonly PressureSource[], dt: number): void {
  const c: HerdConfig = herd.config;
  const b = herd.brk;
  const n = herd.count;
  const { x, z, heading, temperament } = herd;
  const localR = c.neighbourRadius * 1.5;

  for (let i = 0; i < n; i++) {
    b.override[i] = 0;
    if (herd.yarded[i]) {
      b.state[i] = BREAK_NONE;
      continue;
    }
    const xi = x[i];
    const zi = z[i];

    // Where this animal sits in the mob: count and offset of the local centroid.
    const k = herd.grid.query(xi, zi, localR, b.buf, i);
    let cx = 0;
    let cz = 0;
    for (let q = 0; q < k; q++) {
      cx += x[b.buf[q]] - xi;
      cz += z[b.buf[q]] - zi;
    }
    if (k > 0) {
      cx /= k;
      cz /= k;
    }
    const offset = Math.hypot(cx, cz);
    const edge = k < 3 ? 1 : Math.min(1, offset / (localR * 0.45));

    const { src, d } = nearestSource(herd, i, sources);
    const reactR = src ? c.flightRadius * c.breakReactScale * (1 + temperament[i] * c.flightFreshScale) * src.pressure : 0;
    const pressure = src && reactR > 0 ? Math.max(0, 1 - d / reactR) : 0;
    const awayX = src ? (xi - src.x) / (d || 1) : 0;
    const awayZ = src ? (zi - src.z) / (d || 1) : 0;
    const closing = src ? src.vx * awayX + src.vz * awayZ : 0;

    if (b.state[i] !== BREAK_BOLT) b.stamina[i] = Math.min(1, b.stamina[i] + c.breakStaminaRecover * dt);

    switch (b.state[i]) {
      case BREAK_NONE: {
        // Settling: time quietly in the mob without heavy pressure.
        if (k >= 4 && pressure < 0.5 && herd.agitation[i] < 0.3) b.calm[i] = Math.min(c.breakSettleTime * 3, b.calm[i] + dt);
        else if (pressure > 0.6) b.calm[i] = Math.max(0, b.calm[i] - dt * 0.5);

        if (b.stray[i] && k >= 4) {
          b.stray[i] = 0;
          // Brought back quietly by the rider (rather than wandering back alone): a lesson.
          if (src && d < 40 && herd.agitation[i] < 0.4) {
            b.tendency[i] *= c.breakTurnLearn;
            b.stats.fetched++;
          }
          emit(herd, "rejoined", i);
        }
        if (pressure <= 0 || b.tendency[i] <= 0) break;
        const rushed = Math.max(0, closing - c.calmApproachSpeed) * 0.3;
        const rate =
          c.breakRate *
          b.tendency[i] *
          (0.1 + 0.9 * edge) *
          pressure *
          (1 + 2 * herd.agitation[i] + rushed) *
          Math.exp(-b.calm[i] / c.breakSettleTime) *
          // Cattle trained by ringing test far less.
          (1 - c.trainedCalm * herd.trained[i]);
        if (herd.rng() < rate * dt) {
          // Escape line: away from the rider and out of the mob.
          let ex = awayX - (cx / (offset || 1)) * edge;
          let ez = awayZ - (cz / (offset || 1)) * edge;
          const el = Math.hypot(ex, ez) || 1;
          ex /= el;
          ez /= el;
          b.dirX[i] = ex;
          b.dirZ[i] = ez;
          b.state[i] = BREAK_ALERT;
          b.timer[i] = randRange(herd.rng, c.breakAlertMin, c.breakAlertMax);
          emit(herd, "alert", i);
        }
        break;
      }

      case BREAK_ALERT: {
        // The tell: stops, head up, faces out.
        b.override[i] = 1;
        b.ovX[i] = b.dirX[i];
        b.ovZ[i] = b.dirZ[i];
        b.ovSpeed[i] = 0;
        b.timer[i] -= dt;
        if (pressure < 0.05 && !b.forceHard[i]) {
          // Rider eased off: it thinks better of it.
          b.state[i] = BREAK_NONE;
          b.stats.settled++;
          emit(herd, "settled", i);
        } else if (b.timer[i] <= 0) {
          // Pick the escape line now, from where the rider is at the moment it goes.
          let ex = awayX - (cx / (offset || 1)) * edge;
          let ez = awayZ - (cz / (offset || 1)) * edge;
          const el = Math.hypot(ex, ez) || 1;
          ex /= el;
          ez /= el;
          if (src) {
            b.dirX[i] = ex;
            b.dirZ[i] = ez;
          }
          const hard =
            b.forceHard[i] === 1 ||
            (b.ageClass[i] !== CALF && herd.rng() < c.breakHardChance * (0.4 + b.tendency[i]) * (1 + herd.agitation[i]));
          b.forceHard[i] = 0;
          b.hard[i] = hard ? 1 : 0;
          b.spillDist[i] = c.breakSpillDistance * randRange(herd.rng, 0.5, 1.2);
          startBolt(herd, i, true);
          // Mates nearby may go with it.
          const m = herd.grid.query(xi, zi, c.breakJoinRadius, b.buf, i);
          for (let q = 0; q < m; q++) {
            const j = b.buf[q];
            if (b.state[j] !== BREAK_NONE || herd.yarded[j]) continue;
            const keen = b.ageClass[j] !== ADULT ? 1 : 0.15;
            const settled = Math.exp(-b.calm[j] / c.breakSettleTime);
            if (herd.rng() < c.breakJoinChance * keen * (0.3 + b.tendency[j]) * settled) {
              b.dirX[j] = b.dirX[i];
              b.dirZ[j] = b.dirZ[i];
              b.hard[j] = b.ageClass[j] === CALF ? 0 : b.hard[i];
              b.spillDist[j] = b.spillDist[i] * randRange(herd.rng, 0.8, 1.2);
              startBolt(herd, j, false);
            }
          }
        }
        break;
      }

      case BREAK_BOLT: {
        b.timer[i] += dt;
        if (!b.hard[i]) {
          // A spill: walk/trot out a short way along its line, then drift back in.
          b.override[i] = 1;
          b.ovX[i] = b.dirX[i];
          b.ovZ[i] = b.dirZ[i];
          b.ovSpeed[i] = herd.pace[i] * c.trotThreshold * 1.1;
          const out = Math.hypot(xi - b.originX[i], zi - b.originZ[i]);
          let held = false;
          for (const s of sources) {
            const rx = s.x - xi;
            const rz = s.z - zi;
            const rd = Math.hypot(rx, rz) || 1;
            if (rd < c.breakSpillHold * s.pressure && (rx * b.dirX[i] + rz * b.dirZ[i]) / rd > 0) held = true;
          }
          if (out > b.spillDist[i] || (held && b.timer[i] > MIN_BOLT_BEFORE_HEAD)) {
            // A rider holding that side is a small lesson too.
            if (held) b.tendency[i] *= 0.85;
            b.state[i] = BREAK_RETURN;
            b.timer[i] = 0;
          }
          break;
        }
        b.stamina[i] = Math.max(0, b.stamina[i] - c.breakStaminaDrain * dt);
        herd.agitation[i] = Math.min(1, herd.agitation[i] + 0.4 * dt);
        // Keep to its line, bending away from a rider close behind.
        let ox = b.dirX[i];
        let oz = b.dirZ[i];
        if (pressure > 0.3) {
          ox += awayX * 0.5 * pressure;
          oz += awayZ * 0.5 * pressure;
          const ol = Math.hypot(ox, oz) || 1;
          ox /= ol;
          oz /= ol;
        }
        b.override[i] = 1;
        b.ovX[i] = ox;
        b.ovZ[i] = oz;
        const tired = Math.min(1, b.stamina[i] / 0.35);
        b.ovSpeed[i] = herd.pace[i] * (c.trotThreshold + (c.runSpeed * c.breakSpeed - c.trotThreshold) * tired);

        // Headed off: a rider ahead of its shoulder, on its line, close enough.
        let headed = false;
        for (const s of sources) {
          const rx = s.x - xi;
          const rz = s.z - zi;
          const rd = Math.hypot(rx, rz) || 1;
          const fwd = (rx * Math.sin(heading[i]) + rz * Math.cos(heading[i])) / rd;
          const onLine = (rx * b.dirX[i] + rz * b.dirZ[i]) / rd;
          if (rd < c.breakHeadOffDistance * s.pressure && fwd > c.breakHeadOffAhead && onLine > 0) headed = true;
        }
        // It has to actually be running before getting in front of it counts as heading it.
        if (b.timer[i] < MIN_BOLT_BEFORE_HEAD) headed = false;
        // A rider on its tail is chasing it: it runs further and comes away bolder.
        for (const s of sources) {
          const rx = s.x - xi;
          const rz = s.z - zi;
          const rd = Math.hypot(rx, rz) || 1;
          const fwd = (rx * Math.sin(heading[i]) + rz * Math.cos(heading[i])) / rd;
          if (rd < c.breakHeadOffDistance * s.pressure && fwd < -0.2) b.chased[i] += dt;
        }
        const chasedAway = b.chased[i] > 2;
        const reach = chasedAway ? c.breakChaseFactor : 1;
        const run = Math.hypot(xi - b.originX[i], zi - b.originZ[i]);
        if (headed) {
          b.state[i] = BREAK_RETURN;
          b.timer[i] = 0;
          b.tendency[i] *= c.breakTurnLearn;
          b.stats.turned++;
          emit(herd, "turned", i);
        } else if (run > c.breakEscapeDistance * reach || b.timer[i] > c.breakMaxTime * reach || b.stamina[i] <= 0) {
          // Out on its own now: it pulls up and stands off the mob.
          b.state[i] = BREAK_NONE;
          b.stray[i] = 1;
          b.calm[i] = 0;
          b.stats.escaped++;
          herd.drive[i] = 0;
          if (chasedAway) {
            b.stats.chased++;
            // Chased away: still stirred up, and running has worked for it.
            b.tendency[i] = Math.min(1, b.tendency[i] + c.breakEscapeLearn);
            herd.agitation[i] *= 0.8;
          } else {
            // Left alone: it settles and thinks about it.
            herd.agitation[i] *= 0.3;
          }
          emit(herd, "escaped", i);
        }
        break;
      }

      case BREAK_RETURN: {
        b.timer[i] += dt;
        // Head for the nearest settled cattle, or back to where it broke from.
        const m = herd.grid.query(xi, zi, c.breakReturnSearch, b.far, i);
        let tx = 0;
        let tz = 0;
        let cnt = 0;
        for (let q = 0; q < m; q++) {
          const j = b.far[q];
          if (b.state[j] !== BREAK_NONE) continue;
          tx += x[j];
          tz += z[j];
          cnt++;
        }
        if (cnt > 0) {
          tx /= cnt;
          tz /= cnt;
        } else {
          tx = b.originX[i];
          tz = b.originZ[i];
        }
        const vx = tx - xi;
        const vz = tz - zi;
        const vl = Math.hypot(vx, vz) || 1;
        b.override[i] = 1;
        b.ovX[i] = vx / vl;
        b.ovZ[i] = vz / vl;
        b.ovSpeed[i] = herd.pace[i] * Math.min(c.trotThreshold * 1.2, 0.8 + vl * 0.08);
        if ((k >= 4 && offset < localR * 0.6) || b.timer[i] > 60) {
          b.state[i] = BREAK_NONE;
          b.calm[i] = Math.max(b.calm[i], c.breakSettleTime * 0.5);
          herd.agitation[i] *= 0.5;
          emit(herd, "rejoined", i);
        }
        break;
      }
    }
  }
}

function startBolt(herd: Herd, i: number, leader: boolean) {
  const b = herd.brk;
  b.state[i] = BREAK_BOLT;
  b.timer[i] = 0;
  b.chased[i] = 0;
  b.originX[i] = herd.x[i];
  b.originZ[i] = herd.z[i];
  if (b.hard[i]) b.stats.breaks++;
  else b.stats.spills++;
  if (leader) emit(herd, b.hard[i] ? "break" : "spill", i);
}
