/**
 * The soundscape's decisions, kept free of Web Audio so they can be tested:
 * the horse's footfall pattern for each gait, how loud the mob's hooves are
 * and where they come from, and how often cattle call.
 */
import { gaitFor, GAIT_SPEEDS, type Gait } from "@/src/riders/horse";
import { GRAZING, type Herd } from "@/src/sim/herd";

/** One footfall within a stride: when (fraction of the stride) and how hard (0..1). */
export interface Beat {
  at: number;
  gain: number;
}

/**
 * Footfalls per stride, by gait:
 *  - walk: four even beats (left hind, left fore, right hind, right fore);
 *  - trot: two beats, each a diagonal pair landing almost together;
 *  - canter: three beats (outside hind; the diagonal pair; leading fore), then a moment in the air;
 *  - gallop: four quick beats, then a longer moment in the air.
 */
export const GAIT_BEATS: Record<Exclude<Gait, "stand">, Beat[]> = {
  walk: [
    { at: 0, gain: 0.9 },
    { at: 0.25, gain: 0.75 },
    { at: 0.5, gain: 0.9 },
    { at: 0.75, gain: 0.75 },
  ],
  trot: [
    { at: 0, gain: 1 },
    { at: 0.018, gain: 0.55 },
    { at: 0.5, gain: 1 },
    { at: 0.518, gain: 0.55 },
  ],
  canter: [
    { at: 0, gain: 0.8 },
    { at: 0.17, gain: 1 },
    { at: 0.19, gain: 0.6 },
    { at: 0.36, gain: 0.95 },
  ],
  gallop: [
    { at: 0, gain: 0.8 },
    { at: 0.1, gain: 0.85 },
    { at: 0.24, gain: 0.95 },
    { at: 0.34, gain: 1 },
  ],
};

/** Strides per second at each gait's usual speed (a horse's stride rate changes little within a gait). */
export const STRIDE_HZ: Record<Exclude<Gait, "stand">, number> = { walk: 0.95, trot: 1.4, canter: 1.7, gallop: 2.1 };

/** How loud each gait's footfalls are (a gallop hits the ground harder than a walk). */
export const GAIT_GAIN: Record<Exclude<Gait, "stand">, number> = { walk: 0.4, trot: 0.55, canter: 0.65, gallop: 0.8 };

export interface HoofPattern {
  gait: Exclude<Gait, "stand">;
  /** Strides per second. */
  hz: number;
  beats: Beat[];
  gain: number;
}

/** The horse's footfall pattern at this speed (m/s), or null standing still. */
export function hoofPattern(speed: number): HoofPattern | null {
  const gait = gaitFor(speed);
  if (gait === "stand") return null;
  // Within a gait the stride quickens a little with speed (mostly it lengthens).
  const ratio = Math.max(0.4, Math.abs(speed) / GAIT_SPEEDS[gait]);
  return { gait, hz: STRIDE_HZ[gait] * Math.pow(ratio, 0.3), beats: GAIT_BEATS[gait], gain: GAIT_GAIN[gait] };
}

/** The mob's hooves as heard from one spot: how loud the walking and the running are, and where from. */
export interface HerdMix {
  /** 0..1 */
  walk: number;
  run: number;
  /** Direction to the moving cattle (unit, world x/z) and how clearly it is one direction (0 = all round). */
  walkDir: { x: number; z: number; focus: number };
  runDir: { x: number; z: number; focus: number };
  /** Mean agitation of the cattle within earshot. */
  agitation: number;
  /** Head within earshot. */
  near: number;
}

/** Cattle further than this aren't heard at all, m. */
export const HEARING_RANGE = 160;

function smoothstep(a: number, b: number, v: number) {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

/**
 * Sum up the mob around the listener (x, z): each beast counts more the closer it is, walking
 * ones towards the walking bed and trotting or galloping ones towards the running bed.
 */
export function herdMix(herd: Herd, lx: number, lz: number): HerdMix {
  let walkW = 0;
  let runW = 0;
  let wx = 0;
  let wz = 0;
  let wd = 0;
  let rx = 0;
  let rz = 0;
  let rd = 0;
  let ag = 0;
  let near = 0;
  for (let i = 0; i < herd.count; i++) {
    const dx = herd.x[i] - lx;
    const dz = herd.z[i] - lz;
    const d = Math.hypot(dx, dz);
    if (d > HEARING_RANGE) continue;
    near++;
    ag += herd.agitation[i];
    if (herd.state[i] === GRAZING) continue;
    // Closeness: full within ~8 m, falling away with distance.
    const w = 1 / (1 + (d / 18) ** 2);
    const sp = herd.speed[i];
    const run = smoothstep(2.0, 4.5, sp);
    const walk = Math.min(1.5, sp / 1.2) * (1 - run);
    const ux = d > 0.5 ? dx / d : 0;
    const uz = d > 0.5 ? dz / d : 0;
    walkW += w * walk;
    wx += w * walk * ux;
    wz += w * walk * uz;
    wd += w * walk;
    runW += w * run;
    rx += w * run * ux;
    rz += w * run * uz;
    rd += w * run;
  }
  const dir = (x: number, z: number, sum: number) => {
    const m = Math.hypot(x, z);
    return m > 1e-6 ? { x: x / m, z: z / m, focus: Math.min(1, m / Math.max(sum, 1e-6)) } : { x: 0, z: 1, focus: 0 };
  };
  return {
    walk: 1 - Math.exp(-walkW / 3),
    run: 1 - Math.exp(-runW / 2),
    walkDir: dir(wx, wz, wd),
    runDir: dir(rx, rz, rd),
    agitation: near ? ag / near : 0,
    near,
  };
}

/** A calf is mismothered (bawling for its mother) after this long away from her, s (as in the sim). */
export const MISMOTHERED_AFTER = 3;

export function isMismotheredCalf(herd: Herd, i: number): boolean {
  return herd.mother[i] >= 0 && herd.mumLost[i] > MISMOTHERED_AFTER;
}

/**
 * Calls per second from the mob in earshot: an occasional moo from quiet cattle, many more
 * from stirred-up ones. (Mismothered calves bawl on top of this.)
 */
export function mobCallRate(near: number, meanAgitation: number): number {
  if (near <= 0) return 0;
  const calm = Math.min(0.2, near / 250);
  const stirred = Math.min(1.2, near * meanAgitation * 0.045);
  return calm + stirred;
}

/** Each mismothered calf bawls about this often, per second. */
export const CALF_BAWL_RATE = 0.4;
/** Chance a cow answers her calf's bawl. */
export const COW_ANSWER_CHANCE = 0.65;
