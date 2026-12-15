import {
  ADULT,
  CALF,
  createBreakawayState,
  initTendencies,
  updateBreakaways,
  WEANER,
  type BreakawayState,
} from "./breakaway";
import type { HerdConfig } from "./config";
import {
  createRng,
  pickWeighted,
  randNormal,
  randRange,
  type Rng,
} from "./random";
import { SpatialGrid } from "./spatialGrid";
import {
  closestOnSegment,
  inYard,
  hasObstacles,
  pushOutOfObstacles,
  segmentsCross,
  stageAt,
  treeBlocksSight,
  type ClosestPoint,
  type World,
} from "./world";

export const GRAZING = 0;
export const WALKING = 1;
export const TROTTING = 2;
export type AnimalState = typeof GRAZING | typeof WALKING | typeof TROTTING;
export const STATE_NAMES = ["grazing", "walking", "trotting"] as const;

export const COAT_GREY = 0;
export const COAT_RED = 1;
export const COAT_DARK = 2;

/**
 * Anything that puts pressure on cattle: the player's bike now, a horse, a
 * dog or a person on foot later. pressure scales the flight radius it
 * triggers (1 = bike).
 */
export interface PressureSource {
  x: number;
  z: number;
  vx: number;
  vz: number;
  pressure: number;
}

/**
 * Herd state as parallel typed arrays (index = animal), so the renderer can
 * copy straight into instance matrices. Heading is radians with forward =
 * (sin h, cos h), i.e. three.js rotation.y for a model facing +z.
 */
export interface Herd {
  readonly count: number;
  readonly config: HerdConfig;
  readonly world: World;
  time: number;

  x: Float32Array;
  z: Float32Array;
  heading: Float32Array;
  speed: Float32Array;
  state: Uint8Array;
  drive: Float32Array;
  agitation: Float32Array;
  /** 0 = quiet, 1 = fresh/flighty. */
  temperament: Float32Array;
  pace: Float32Array;
  coat: Uint8Array;
  /** Body scale, ~1 for adults, ~0.6 for calves. */
  size: Float32Array;
  /** Mother's index for calves, -1 otherwise. */
  mother: Int16Array;
  yarded: Uint8Array;
  /** Breakaway behaviour: age class, tendency, state, events and stats (see breakaway.ts). */
  brk: BreakawayState;

  // internal
  rng: Rng;
  grid: SpatialGrid;
  stillTime: Float32Array;
  /** -1..1, multiplied by config.scatterAngle when this animal scatters. */
  scatterSide: Float32Array;
  wanderHeading: Float32Array;
  wanderTimer: Float32Array;
  wanderOn: Uint8Array;
  vx: Float32Array;
  vz: Float32Array;
  nextHeading: Float32Array;
  nextSpeed: Float32Array;
  nextDrive: Float32Array;
  nextAgitation: Float32Array;
  pushX: Float32Array;
  pushZ: Float32Array;
  /** Milling: how strongly (0..1) and which way (+1/-1) each animal is circulating, around which centre. */
  /** 0..1: how far ringing (and quiet time with trained cattle) has taught it to follow and tuck in. */
  trained: Float32Array;
  /** 0..1: walking mindset. A strung mob that's been walking keeps walking without constant pressure. */
  momentum: Float32Array;
  /** Seconds left steadied after being rolled back off the lead. */
  leadReset: Float32Array;
  /** Calves: seconds spent away from mum (mismothered). */
  mumLost: Float32Array;
  /** Seconds left alone (no rider pressure): idle cattle drift to water and shade. */
  idle: Float32Array;
  /** Lead animals rolled back by the rider so far. */
  leadRolls: number;
  /** Per cow, this step: her mismothered calf she's looking for, or -1. */
  wantCalf: Int16Array;
  millAmt: Float32Array;
  millSign: Float32Array;
  millCx: Float32Array;
  millCz: Float32Array;
  millR: Float32Array;
  /** Direction and strength of the pull to another mob within mergeDistance (refreshed twice a second). */
  mergeX: Float32Array;
  mergeZ: Float32Array;
  /** Step counter, to stagger the occasional checks across the herd. */
  stepCount: number;
  /** How far round the group a rider has gone (signed radians); a ring needs more than half a lap. */
  millSweep: Float32Array;
  /** How much the rider has turned lately (signed radians, fading): circling turns, riding past doesn't. */
  riderTurn: number;
  riderHeading: number;
  neighbours: Int32Array;
  farNeighbours: Int32Array;
}

const MAX_STEP = 1 / 30;
const DEG = Math.PI / 180;

export function createHerd(config: HerdConfig, world: World, seed = 1): Herd {
  const n = config.count;
  const rng = createRng(seed);
  const f32 = () => new Float32Array(n);

  const herd: Herd = {
    count: n,
    config,
    world,
    time: 0,
    x: f32(),
    z: f32(),
    heading: f32(),
    speed: f32(),
    state: new Uint8Array(n),
    drive: f32(),
    agitation: f32(),
    temperament: f32(),
    pace: f32(),
    coat: new Uint8Array(n),
    size: f32(),
    mother: new Int16Array(n).fill(-1),
    yarded: new Uint8Array(n),
    brk: createBreakawayState(n),
    rng,
    grid: new SpatialGrid(world.bounds, Math.max(4, config.neighbourRadius), n),
    stillTime: f32(),
    scatterSide: f32(),
    wanderHeading: f32(),
    wanderTimer: f32(),
    wanderOn: new Uint8Array(n),
    vx: f32(),
    vz: f32(),
    nextHeading: f32(),
    nextSpeed: f32(),
    nextDrive: f32(),
    nextAgitation: f32(),
    pushX: f32(),
    pushZ: f32(),
    trained: f32(),
    momentum: f32(),
    leadReset: f32(),
    mumLost: f32(),
    idle: f32(),
    leadRolls: 0,
    millAmt: f32(),
    millSign: new Float32Array(n).fill(1),
    millCx: f32(),
    millCz: f32(),
    millR: f32(),
    millSweep: f32(),
    mergeX: f32(),
    mergeZ: f32(),
    stepCount: 0,
    riderTurn: 0,
    riderHeading: NaN,
    wantCalf: new Int16Array(n).fill(-1),
    neighbours: new Int32Array(64),
    farNeighbours: new Int32Array(256),
  };

  placeInitialMob(herd);
  initTendencies(herd, rng);
  return herd;
}

/** Scatter the mob in a few grazing groups plus some stragglers, away from the gate. */
function placeInitialMob(herd: Herd): void {
  const { config: c, world, rng } = herd;
  const n = herd.count;
  const p = world.paddock;
  const calves = Math.round(n * c.calfFraction);
  const adults = n - calves;
  const strays = Math.min(adults, Math.round(n * c.strayFraction));
  const grouped = adults - strays;
  const groups = Math.max(1, Math.min(c.initialGroups, grouped));

  const minX = p.minX + c.spawnMargin;
  const maxX = p.maxX - c.spawnMargin;
  // Keep the start well back from the gate so there is a muster to do.
  const minZ = p.minZ + Math.min(90, (p.maxZ - p.minZ) * 0.3);
  const maxZ = p.maxZ - c.spawnMargin;

  const centres: { x: number; z: number }[] = [];
  for (let g = 0; g < groups; g++) {
    let best = { x: 0, z: 0 };
    let bestDist = -1;
    for (let attempt = 0; attempt < 30; attempt++) {
      const cand = {
        x: randRange(rng, minX, maxX),
        z: randRange(rng, minZ, maxZ),
      };
      let nearest = Infinity;
      for (const o of centres)
        nearest = Math.min(nearest, Math.hypot(o.x - cand.x, o.z - cand.z));
      if (nearest > bestDist) {
        bestDist = nearest;
        best = cand;
      }
    }
    centres.push(best);
  }

  const weights = centres.map(() => 0.5 + rng());
  const wSum = weights.reduce((a, b) => a + b, 0);
  const sizes = weights.map((w) => Math.floor((w / wSum) * grouped));
  let leftover = grouped - sizes.reduce((a, b) => a + b, 0);
  for (let g = 0; leftover > 0; g = (g + 1) % groups, leftover--) sizes[g]++;

  let i = 0;
  for (let g = 0; g < groups; g++) {
    const radius = Math.sqrt(sizes[g]) * 1.6;
    for (let k = 0; k < sizes[g]; k++, i++) {
      const r = radius * Math.sqrt(rng());
      const a = rng() * Math.PI * 2;
      herd.x[i] = clamp(centres[g].x + Math.cos(a) * r, minX, maxX);
      herd.z[i] = clamp(
        centres[g].z + Math.sin(a) * r,
        p.minZ + c.spawnMargin,
        maxZ,
      );
    }
  }
  for (let k = 0; k < strays; k++, i++) {
    herd.x[i] = randRange(rng, minX, maxX);
    herd.z[i] = randRange(rng, minZ, maxZ);
  }

  for (let a = 0; a < adults; a++) {
    const fresh = rng() < c.freshFraction;
    const weaner = rng() < c.weanerFraction;
    herd.temperament[a] = fresh
      ? randRange(rng, 0.7, 1)
      : randRange(rng, 0, 0.35);
    if (weaner) herd.temperament[a] = Math.min(1, herd.temperament[a] + 0.2);
    herd.coat[a] = pickWeighted(rng, c.coatWeights);
    herd.size[a] = weaner
      ? randRange(rng, 0.72, 0.84)
      : randRange(rng, 0.9, 1.1);
    herd.brk.ageClass[a] = weaner ? WEANER : ADULT;
  }
  for (; i < n; i++) {
    // Calves belong to a grouped cow where possible.
    const m = Math.floor(rng() * Math.max(1, grouped || adults));
    herd.mother[i] = m;
    const a = rng() * Math.PI * 2;
    herd.x[i] = herd.x[m] + Math.cos(a) * 1.5;
    herd.z[i] = herd.z[m] + Math.sin(a) * 1.5;
    herd.temperament[i] = Math.min(1, herd.temperament[m] + 0.15);
    herd.coat[i] =
      rng() < 0.7 ? herd.coat[m] : pickWeighted(rng, c.coatWeights);
    herd.size[i] = randRange(rng, 0.55, 0.7);
    herd.brk.ageClass[i] = CALF;
  }

  for (let j = 0; j < n; j++) {
    herd.pace[j] =
      1 + (rng() - 0.5) * c.paceSpread + herd.temperament[j] * c.freshPaceBonus;
    herd.heading[j] = rng() * Math.PI * 2;
    herd.wanderHeading[j] = herd.heading[j];
    herd.wanderTimer[j] = randRange(rng, 1, 10);
    herd.wanderOn[j] = rng() < 0.4 ? 1 : 0;
    herd.stillTime[j] = c.grazeDelay + rng() * 5;
    herd.state[j] = GRAZING;
    herd.scatterSide[j] = rng() * 2 - 1;
  }
}

/** Advance the herd by dt seconds (internally sub-stepped for stability). */
export function stepHerd(
  herd: Herd,
  sources: readonly PressureSource[],
  dt: number,
): void {
  let remaining = Math.min(dt, 0.25);
  while (remaining > 1e-6) {
    const h = Math.min(MAX_STEP, remaining);
    stepOnce(herd, sources, h);
    remaining -= h;
  }
}

const cp: ClosestPoint = { x: 0, z: 0, distSq: 0 };

function stepOnce(
  herd: Herd,
  sources: readonly PressureSource[],
  dt: number,
): void {
  const c = herd.config;
  const w = herd.world;
  const n = herd.count;
  const { x, z, heading, speed, drive, agitation, temperament, pace, vx, vz } =
    herd;

  herd.grid.rebuild(x, z, n);
  const brk = herd.brk;
  if (c.breakRate > 0) updateBreakaways(herd, sources, dt);
  if (c.millWeight > 0) updateMilling(herd, sources, dt);
  for (let i = 0; i < n; i++) {
    vx[i] = Math.sin(heading[i]) * speed[i];
    vz[i] = Math.cos(heading[i]) * speed[i];
  }

  // Mothering: which cows have lost their calf, and how many are already yarded (they draw others in).
  herd.wantCalf.fill(-1);
  let yardedNow = 0;
  for (let i = 0; i < n; i++) {
    yardedNow += herd.yarded[i];
    const m = herd.mother[i];
    if (m >= 0 && herd.mumLost[i] > 3) herd.wantCalf[m] = i;
  }
  const gateDraw = 1 + c.yardDrawBoost * Math.min(1, yardedNow / 20);

  const cosCone = Math.cos(c.followConeAngle * DEG);
  const cosBal = Math.cos(c.balanceAngle * DEG);
  const sepR = c.separationRadius;
  const avoid = c.fenceAvoidDistance;
  const yardCx = (w.yard.minX + w.yard.maxX) / 2;
  const yardCz = (w.yard.minZ + w.yard.maxZ) / 2;
  const buf = herd.neighbours;

  for (let i = 0; i < n; i++) {
    const xi = x[i];
    const zi = z[i];
    const h = heading[i];
    const fx = Math.sin(h);
    const fz = Math.cos(h);
    const sp = speed[i];
    const ag = agitation[i];
    const temper = temperament[i];
    let dr = drive[i];
    const selfMoving = sp > c.grazeThreshold;
    const tr = herd.trained[i];
    // Trained cattle hold together and follow harder.
    const cl =
      (1 - c.agitationCohesionLoss * ag) * (1 + c.trainedFollowBoost * tr);
    const inThisYard = inYard(w, xi, zi);

    // --- neighbours ---
    const nCount = herd.grid.query(xi, zi, c.neighbourRadius, buf, i);
    let sepX = 0,
      sepZ = 0,
      cohX = 0,
      cohZ = 0;
    let alX = 0,
      alZ = 0,
      alW = 0;
    let folX = 0,
      folZ = 0,
      folN = 0;
    let moving = 0,
      driveSum = 0,
      agSum = 0,
      bump = 0,
      trSum = 0,
      nbrIdle = Infinity;
    let pushX = 0,
      pushZ = 0;
    const minGap = c.bodyRadius * 2;
    for (let k = 0; k < nCount; k++) {
      const j = buf[k];
      const dx = x[j] - xi;
      const dz = z[j] - zi;
      const d = Math.sqrt(dx * dx + dz * dz) || 1e-4;
      if (d < sepR) {
        const s = 1 - d / sepR;
        sepX -= (dx / d) * s;
        sepZ -= (dz / d) * s;
        if (d < minGap) {
          const o = (minGap - d) * 0.5;
          pushX -= (dx / d) * o;
          pushZ -= (dz / d) * o;
        }
      }
      cohX += dx;
      cohZ += dz;
      if (herd.idle[j] < nbrIdle) nbrIdle = herd.idle[j];
      agSum += agitation[j];
      trSum += herd.trained[j];
      const sj = speed[j];
      if (sj > c.grazeThreshold) {
        moving++;
        driveSum += drive[j];
        // A moving animal walking into this one from behind passes its drive on.
        if (d < sepR && vx[j] * -dx + vz[j] * -dz > 0)
          bump += c.bumpDriveGain * (1 - d / sepR);
        const ahead = (dx * fx + dz * fz) / d;
        const wgt = 1 + c.followFrontBias * Math.max(0, ahead);
        alX += (vx[j] / sj) * wgt;
        alZ += (vz[j] / sj) * wgt;
        alW += wgt;
        if (ahead > cosCone) {
          folX += dx;
          folZ += dz;
          folN++;
        }
      }
    }
    herd.pushX[i] = pushX;
    herd.pushZ[i] = pushZ;

    let driveIn = 0;
    let agIn = 0;
    const movingFrac = nCount > 0 ? moving / nCount : 0;
    // Quorum: a standing animal only joins in once enough of its neighbours are moving.
    const quorum = selfMoving
      ? 1
      : smoothstep(c.startQuorum * 0.5, c.startQuorum, movingFrac);

    // Desired direction accumulator.
    let Dx = fx * c.inertiaWeight * (0.3 + 0.7 * Math.min(1, sp / c.walkSpeed));
    let Dz = fz * c.inertiaWeight * (0.3 + 0.7 * Math.min(1, sp / c.walkSpeed));

    Dx += sepX * c.separationWeight;
    Dz += sepZ * c.separationWeight;

    if (nCount > 0) {
      let cx = (cohX / nCount) * c.cohesionWeight;
      let cz = (cohZ / nCount) * c.cohesionWeight;
      const cm = Math.hypot(cx, cz);
      if (cm > c.cohesionMax) {
        cx *= c.cohesionMax / cm;
        cz *= c.cohesionMax / cm;
      }
      Dx += cx * cl;
      Dz += cz * cl;
    }
    if (alW > 0) {
      const ax = alX / alW;
      const az = alZ / alW;
      const am = Math.hypot(ax, az);
      if (am > 0.05) {
        Dx += (ax / am) * c.alignmentWeight * cl * quorum;
        Dz += (az / am) * c.alignmentWeight * cl * quorum;
      }
    }
    if (folN > 0) {
      const ax = folX / folN;
      const az = folZ / folN;
      const am = Math.hypot(ax, az) || 1;
      Dx += (ax / am) * c.followWeight * cl * quorum;
      Dz += (az / am) * c.followWeight * cl * quorum;
    }

    // Social drive and agitation spread.
    if (moving > 0)
      driveIn +=
        c.driveContagion * quorum * Math.max(0, driveSum / moving - dr);
    driveIn += bump;
    if (nCount > 0) {
      agIn += c.agitationContagion * Math.max(0, agSum / nCount - ag);
    }

    // Strays walk back to the nearest mob they can see, once they've settled.
    if (nCount < c.isolatedNeighbourCount && !(brk.stray[i] && ag > 0.3)) {
      const far = herd.farNeighbours;
      const fc = herd.grid.query(xi, zi, c.rejoinRadius, far, i);
      if (fc > 0) {
        let rx = 0,
          rz = 0;
        for (let k = 0; k < fc; k++) {
          rx += x[far[k]] - xi;
          rz += z[far[k]] - zi;
        }
        const rm = Math.hypot(rx, rz) || 1;
        Dx += (rx / rm) * c.rejoinWeight;
        Dz += (rz / rm) * c.rejoinWeight;
        dr = Math.max(dr, (c.driveWalkThreshold + c.driveFullWalk) * 0.5);
      }
    }

    // Calves stay with mum. Too far from her and the calf is mismothered: it bawls and gets stirred up.
    const m = herd.mother[i];
    if (m >= 0) {
      const dx = x[m] - xi;
      const dz = z[m] - zi;
      const d = Math.hypot(dx, dz) || 1e-4;
      herd.mumLost[i] =
        d > c.mismotherDistance
          ? herd.mumLost[i] + dt
          : Math.max(0, herd.mumLost[i] - 2 * dt);
      if (herd.mumLost[i] > 3) agIn += c.mismotherAgitation;
      if (d > 3) {
        const s = c.calfFollowWeight * Math.min(1, (d - 3) / 8);
        Dx += (dx / d) * s;
        Dz += (dz / d) * s;
        dr = Math.max(dr, drive[m] * 0.9, d > 12 ? c.driveFullWalk : 0);
      }
    }

    // --- rider pressure: flight zone and point of balance ---
    let pressX = 0,
      pressZ = 0,
      pMax = 0;
    let worked = false;
    for (let s = 0; s < sources.length; s++) {
      const src = sources[s];
      const dx = xi - src.x;
      const dz = zi - src.z;
      const d = Math.sqrt(dx * dx + dz * dz);
      if (d < c.workedDistance) worked = true;
      const R =
        c.flightRadius *
        (1 + temper * c.flightFreshScale) *
        (1 + ag * c.flightAgitationScale) *
        src.pressure *
        // Trained cattle let you a little closer (they still walk on readily from the tail).
        (1 - 0.15 * tr);
      if (d >= R || d < 1e-3) continue;
      // In timber, a rider behind a tree is mostly out of sight.
      const hidden =
        w.trees.length > 0 && treeBlocksSight(w, src.x, src.z, xi, zi);
      const p = (1 - d / R) * (hidden ? c.timberHidePressure : 1);
      const ux = dx / d; // away from rider
      const uz = dz / d;
      // cos of angle between the nose and the direction to the rider
      const cosB = -(ux * fx + uz * fz);
      const behind = smoothstep(cosBal + 0.25, cosBal - 0.25, cosB);
      // Behind the shoulder: walk on along own heading, angled away.
      // Ahead of the shoulder: turn away (which stops forward motion first).
      let px =
        behind * (fx * c.driveForwardBias + ux * (1 - c.driveForwardBias)) +
        (1 - behind) * ux;
      let pz =
        behind * (fz * c.driveForwardBias + uz * (1 - c.driveForwardBias)) +
        (1 - behind) * uz;
      // Trained cattle pushed from the side or front tuck back into the mob instead of out of it.
      if (tr > 0.05 && nCount > 2) {
        const cm = Math.hypot(cohX, cohZ) || 1;
        const k = c.trainedRollIn * tr * (1 - behind);
        px += (cohX / cm) * k;
        pz += (cohZ / cm) * k;
      }
      // Rolling the lead: a rider out in front of a fast lead animal's shoulder turns it back down
      // the wing. It steadies, drops back into the mob, and comes away a little slower for good.
      const isLead =
        selfMoving &&
        folN === 0 &&
        nCount >= 3 &&
        sp > c.walkSpeed * 1.15 &&
        // Only when they're walking on, not being rung: circling, the rider is always ahead of someone.
        herd.millAmt[i] < 0.2;
      if (
        isLead &&
        herd.leadReset[i] <= 0 &&
        d < c.leadRollDistance * src.pressure &&
        cosB > cosBal
      ) {
        herd.leadReset[i] = c.leadResetTime;
        pace[i] = Math.max(0.8, pace[i] * (1 - c.leadPaceLearn));
        dr *= 0.5;
        herd.leadRolls++;
      }
      // Break a dead-ahead tie consistently per animal (only matters when the rider is in front).
      px += -uz * herd.scatterSide[i] * 0.1 * (1 - behind);
      pz += ux * herd.scatterSide[i] * 0.1 * (1 - behind);
      if (ag > c.scatterThreshold) {
        const a =
          herd.scatterSide[i] *
          c.scatterAngle *
          DEG *
          Math.min(1, (ag - c.scatterThreshold) / (1 - c.scatterThreshold));
        const ca = Math.cos(a),
          sa = Math.sin(a);
        const rx = px * ca + pz * sa;
        const rz = -px * sa + pz * ca;
        px = rx;
        pz = rz;
      }
      const pm = Math.hypot(px, pz) || 1;
      pressX += (px / pm) * p;
      pressZ += (pz / pm) * p;
      if (p > pMax) pMax = p;

      const closing = src.vx * ux + src.vz * uz;
      const excess = Math.max(0, closing - c.calmApproachSpeed);
      const critR = c.criticalDistanceFraction * R;
      const close = d < critR ? c.agitationCloseFactor * (1 - d / critR) : 0;
      agIn +=
        c.agitationGain *
        p *
        (1 + excess * c.agitationSpeedFactor + close) *
        (1 + temper) *
        (1 - c.trainedCalm * tr);
      driveIn += c.drivePressureGain * p;
    }
    Dx += pressX * c.pressureWeight;
    Dz += pressZ * c.pressureWeight;

    // Agitated cattle keep running on their own line even once the rider backs off.
    if (ag > c.scatterThreshold && pMax === 0 && selfMoving) {
      Dx += fx * c.pressureWeight * (ag - c.scatterThreshold);
      Dz += fz * c.pressureWeight * (ag - c.scatterThreshold);
    }

    // --- mothering, attractions (water, shade), walking mindset, steadied lead (see wantsAndHabits) ---
    wantsAndHabits(
      herd,
      i,
      xi,
      zi,
      fx,
      fz,
      dt,
      pMax,
      worked,
      nbrIdle,
      inThisYard,
      selfMoving,
      ag,
      nCount,
      cohX,
      cohZ,
      alX,
      alZ,
      alW,
      dr,
    );
    Dx += habit.dx;
    Dz += habit.dz;
    dr = habit.drive;
    agIn += habit.agitation;
    // Camped at water or shade: walking neighbours and bumps from behind don't set them off again.
    if (habit.settled) driveIn = 0;

    // --- fences ---
    let fenceX = 0;
    let fenceZ = 0;
    for (let s = 0; s < w.fences.length; s++) {
      closestOnSegment(w.fences[s], xi, zi, cp);
      if (cp.distSq < avoid * avoid) {
        const d = Math.sqrt(cp.distSq) || 1e-4;
        const k = (1 - d / avoid) ** 2 * c.fenceAvoidWeight;
        fenceX += ((xi - cp.x) / d) * k;
        fenceZ += ((zi - cp.z) / d) * k;
      }
    }
    // Trees and rocks: steer round them.
    const treeAvoid = c.treeAvoidDistance;
    for (const dw of w.deadwood) {
      for (const cc of dw.circles) {
        const ex = xi - cc.x;
        const ez = zi - cc.z;
        const reach = cc.r + treeAvoid;
        const dSq = ex * ex + ez * ez;
        if (dSq >= reach * reach) continue;
        const d = Math.sqrt(dSq) || 1e-4;
        const k = (1 - (d - cc.r) / treeAvoid) ** 2 * c.fenceAvoidWeight;
        fenceX += (ex / d) * k;
        fenceZ += (ez / d) * k;
      }
    }
    for (let t = 0; t < w.rocks.length; t++) {
      const rk = w.rocks[t];
      const ex = xi - rk.x;
      const ez = zi - rk.z;
      const reach = rk.radius + treeAvoid;
      const dSq = ex * ex + ez * ez;
      if (dSq >= reach * reach) continue;
      const d = Math.sqrt(dSq) || 1e-4;
      const k = (1 - (d - rk.radius) / treeAvoid) ** 2 * c.fenceAvoidWeight;
      fenceX += (ex / d) * k;
      fenceZ += (ez / d) * k;
    }
    for (let t = 0; t < w.trees.length; t++) {
      const tr = w.trees[t];
      const ex = xi - tr.x;
      const ez = zi - tr.z;
      const reach = tr.trunk + treeAvoid;
      const dSq = ex * ex + ez * ez;
      if (dSq >= reach * reach) continue;
      const d = Math.sqrt(dSq) || 1e-4;
      const k = (1 - (d - tr.trunk) / treeAvoid) ** 2 * c.fenceAvoidWeight;
      fenceX += (ex / d) * k;
      fenceZ += (ez / d) * k;
    }
    // Dams: walk round them, not through.
    for (const wa of w.water) {
      const ex = xi - wa.x;
      const ez = zi - wa.z;
      const d = Math.hypot(ex, ez) || 1e-4;
      const reach = wa.radius + treeAvoid;
      if (d < reach) {
        const k =
          (1 - Math.max(0, d - wa.radius) / treeAvoid) ** 2 *
          c.fenceAvoidWeight;
        fenceX += (ex / d) * k;
        fenceZ += (ez / d) * k;
      }
    }
    Dx += fenceX;
    Dz += fenceZ;

    // --- gate funnel: wherever they are (paddock, holding yard), the gate out of there ---
    const stage = inThisYard ? null : stageAt(w, xi, zi);
    if (stage && dr > c.driveWalkThreshold) {
      const gt = stage.gate;
      const gx = gt.x + gt.nx * 6 - xi;
      const gz = gt.z + gt.nz * 6 - zi;
      const gd = Math.hypot(gx, gz);
      // Cattle already in the yard draw others through: the gate pulls from further out.
      const reach = c.gateAttractRadius * gateDraw;
      if (gd < reach) {
        const k = c.gateFunnelWeight * (1 - gd / reach);
        Dx += (gx / gd) * k;
        Dz += (gz / gd) * k;
      }
      // Cattle pushed onto the gate's fence trace it along to the opening.
      const toGateX = gt.x - xi;
      const toGateZ = gt.z - zi;
      const along = toGateX * gt.nz - toGateZ * gt.nx; // distance along the fence line (signed)
      const offFence = -(toGateX * gt.nx + toGateZ * gt.nz); // distance in from the fence
      if (
        offFence >= 0 &&
        offFence < c.gateFenceTrace &&
        Math.abs(along) < c.gateAttractRadius * 2 &&
        Math.abs(along) > gt.width * 0.4
      ) {
        const k = c.gateFunnelWeight * (1 - offFence / c.gateFenceTrace);
        const dirSign = Math.sign(along);
        Dx += gt.nz * dirSign * k;
        Dz += -gt.nx * dirSign * k;
      }
    }
    if (inThisYard) {
      const yx = yardCx - xi;
      const yz = yardCz - zi;
      const yd = Math.hypot(yx, yz) || 1;
      Dx += (yx / yd) * c.yardSettleWeight * Math.min(1, yd / 10);
      Dz += (yz / yd) * c.yardSettleWeight * Math.min(1, yd / 10);
    }

    // --- grazing wander ---
    if (dr < c.driveWalkThreshold && pMax === 0) {
      herd.wanderTimer[i] -= dt;
      if (herd.wanderTimer[i] <= 0) {
        herd.wanderHeading[i] = h + randNormal(herd.rng) * 0.8;
        herd.wanderOn[i] = herd.rng() < 0.4 ? 1 : 0;
        herd.wanderTimer[i] = randRange(herd.rng, 3, 10);
      }
      Dx += Math.sin(herd.wanderHeading[i]) * c.wanderWeight;
      Dz += Math.cos(herd.wanderHeading[i]) * c.wanderWeight;
    }

    // --- milling: circulate round the group's centre, pulling the ring in ---
    const mill = herd.millAmt[i];
    if (mill > 0.02) {
      const ax = xi - herd.millCx[i];
      const az = zi - herd.millCz[i];
      const ad = Math.hypot(ax, az) || 1;
      const sgn = herd.millSign[i];
      const k = c.millWeight * mill;
      const inward =
        (0.4 * mill * Math.max(0, ad - herd.millR[i] * 0.6)) /
        Math.max(1, herd.millR[i]);
      Dx += (-az / ad) * sgn * k - (ax / ad) * inward;
      Dz += (ax / ad) * sgn * k - (az / ad) * inward;
      dr = Math.max(dr, c.driveFullWalk * Math.min(1, mill * 1.5));
    }

    // --- breakaway override: its own line (alert/bolt/return), fences still respected ---
    const overridden = brk.override[i] === 1;
    if (overridden) {
      Dx = brk.ovX[i] * c.breakSteerWeight + fenceX;
      Dz = brk.ovZ[i] * c.breakSteerWeight + fenceZ;
      if (brk.ovSpeed[i] > 0) dr = Math.max(dr, c.driveFullWalk);
    }

    // --- drive and agitation ---
    const decay =
      c.driveDecay *
      (1 - c.freshDriveHold * temper) *
      (inThisYard ? 3 : 1) *
      // A walking mindset keeps them going without constant pressure.
      (1 - c.momentumHold * herd.momentum[i]) *
      (habit.settled ? 3 : 1);

    // --- training: being rung teaches it; quiet trained cattle around it pass it on ---
    if (mill > 0.3 && ag < 0.5)
      herd.trained[i] = Math.min(1, tr + c.trainRate * mill * dt);
    if (nCount > 0 && ag < 0.3) {
      const around = trSum / nCount;
      if (around > tr)
        herd.trained[i] = Math.min(
          1,
          herd.trained[i] + c.trainSpread * (around - tr) * dt,
        );
    }
    dr = clamp(dr + (driveIn - decay * dr) * dt, 0, 1);
    const newAg = clamp(ag + (agIn - c.agitationDecay * ag) * dt, 0, 1);

    // --- turn, then speed ---
    let newH = h;
    let err = 0;
    if (Dx * Dx + Dz * Dz > 1e-6) {
      const desired = Math.atan2(Dx, Dz);
      err = wrapAngle(desired - h);
      const rate =
        lerp(
          c.turnRateStanding,
          c.turnRateMoving,
          Math.min(1, sp / c.trotThreshold),
        ) * DEG;
      const turn = clamp(err, -rate * dt, rate * dt);
      newH = wrapAngle(h + turn);
      err -= turn;
    }

    const walk = pace[i] * c.walkSpeed;
    let target: number;
    if (dr < c.driveWalkThreshold) {
      target = herd.wanderOn[i] && pMax === 0 ? c.grazeSpeed : 0;
    } else {
      const f = Math.min(
        1,
        (dr - c.driveWalkThreshold) /
          Math.max(1e-3, c.driveFullWalk - c.driveWalkThreshold),
      );
      target = walk * Math.max(0.35, f);
    }
    if (pMax > 0)
      target = Math.max(target, walk * (1 + c.pressureSpeedGain * pMax));
    const run = smoothstep(c.agitationRunStart, 1, newAg);
    target += (pace[i] * c.runSpeed - target) * run;
    if (herd.leadReset[i] > 0) target *= 1 - c.leadResetSlow;
    if (overridden) target = brk.ovSpeed[i];

    const e = Math.abs(err) / (c.turnInPlaceAngle * DEG);
    const facing = e >= 1 ? 0 : Math.cos(e * Math.PI * 0.5);
    const goal = target * facing;
    const newSp = sp + (goal - sp) * (1 - Math.exp(-c.speedResponse * dt));

    herd.nextHeading[i] = newH;
    herd.nextSpeed[i] = newSp;
    herd.nextDrive[i] = dr;
    herd.nextAgitation[i] = newAg;
  }

  // --- integrate positions and resolve fences ---
  for (let i = 0; i < n; i++) {
    const h = herd.nextHeading[i];
    const sp = herd.nextSpeed[i];
    heading[i] = h;
    speed[i] = sp;
    drive[i] = herd.nextDrive[i];
    agitation[i] = herd.nextAgitation[i];

    const px = x[i];
    const pz = z[i];
    let nx = px + Math.sin(h) * sp * dt + herd.pushX[i];
    let nz = pz + Math.cos(h) * sp * dt + herd.pushZ[i];

    for (let s = 0; s < w.fences.length; s++) {
      const f = w.fences[s];
      if (segmentsCross(px, pz, nx, nz, f.ax, f.az, f.bx, f.bz)) {
        nx = px;
        nz = pz;
        break;
      }
    }
    for (let s = 0; s < w.fences.length; s++) {
      closestOnSegment(w.fences[s], nx, nz, cp);
      const rr = c.bodyRadius;
      if (cp.distSq < rr * rr) {
        const d = Math.sqrt(cp.distSq);
        if (d > 1e-4) {
          nx = cp.x + ((nx - cp.x) / d) * rr;
          nz = cp.z + ((nz - cp.z) / d) * rr;
        }
      }
    }
    // Pushing out of one fence can't be allowed to carry an animal through another.
    for (let s = 0; s < w.fences.length; s++) {
      const f = w.fences[s];
      if (segmentsCross(px, pz, nx, nz, f.ax, f.az, f.bx, f.bz)) {
        nx = px;
        nz = pz;
        break;
      }
    }
    // Trees are well clear of the fences, so pushing off a trunk can't cross one.
    if (hasObstacles(w))
      ({ x: nx, z: nz } = pushOutOfObstacles(w, nx, nz, c.bodyRadius));
    // Never standing in the dam: back to its edge.
    for (const wa of w.water) {
      const ex = nx - wa.x;
      const ez = nz - wa.z;
      const d = Math.hypot(ex, ez);
      if (d < wa.radius && d > 1e-4) {
        nx = wa.x + (ex / d) * wa.radius;
        nz = wa.z + (ez / d) * wa.radius;
      }
    }
    const b = w.bounds;
    x[i] = clamp(nx, b.minX, b.maxX);
    z[i] = clamp(nz, b.minZ, b.maxZ);

    if (sp < c.grazeThreshold) herd.stillTime[i] += dt;
    else herd.stillTime[i] = 0;
    const wasTrot = herd.state[i] === TROTTING;
    herd.state[i] =
      sp > c.trotThreshold * (wasTrot ? 0.85 : 1)
        ? TROTTING
        : herd.stillTime[i] > c.grazeDelay
          ? GRAZING
          : WALKING;
    herd.yarded[i] = inYard(w, x[i], z[i]) ? 1 : 0;
  }

  herd.time += dt;
  herd.stepCount++;
}

/**
 * Ringing: a rider circling close round a group sets it milling in the same
 * direction. Builds over a few seconds and fades slowly, so the ring keeps
 * turning briefly after the rider stops or backs off.
 */
function updateMilling(
  herd: Herd,
  sources: readonly PressureSource[],
  dt: number,
): void {
  const c = herd.config;
  const { x, z } = herd;
  const far = herd.farNeighbours;
  const rise = 1 - Math.exp(-c.millRise * dt);
  const fall = 1 - Math.exp(-c.millDecay * dt);
  // The rider's own turning (first rider): going round a mob means steadily turning one way.
  const r0 = sources[0];
  herd.riderTurn *= Math.exp(-dt / 10);
  if (r0 && Math.hypot(r0.vx, r0.vz) > 0.5) {
    const h = Math.atan2(r0.vx, r0.vz);
    if (!Number.isNaN(herd.riderHeading)) {
      let d = h - herd.riderHeading;
      if (d > Math.PI) d -= 2 * Math.PI;
      if (d < -Math.PI) d += 2 * Math.PI;
      herd.riderTurn += d;
    }
    herd.riderHeading = h;
  }
  for (let i = 0; i < herd.count; i++) {
    let target = 0;
    let sign = herd.millSign[i];
    const m = herd.grid.query(x[i], z[i], c.millSearch, far, -1);
    if (m >= 6 && !herd.yarded[i]) {
      let cx = 0;
      let cz = 0;
      for (let q = 0; q < m; q++) {
        cx += x[far[q]];
        cz += z[far[q]];
      }
      cx /= m;
      cz /= m;
      const groupR = 0.9 * Math.sqrt(m);
      herd.millCx[i] = cx;
      herd.millCz[i] = cz;
      herd.millR[i] = groupR;
      let best = 0;
      let turn = 0;
      for (const s of sources) {
        const rx = s.x - cx;
        const rz = s.z - cz;
        const r = Math.hypot(rx, rz) || 1;
        const orbit = (rx * s.vz - rz * s.vx) / r; // signed speed around the group's centre
        const ringDist = r - groupR;
        if (
          Math.abs(orbit) < c.millMinOrbit ||
          ringDist > c.millRiderRange ||
          ringDist < -groupR * 0.3
        )
          continue;
        const t =
          Math.min(1, Math.abs(orbit) / 2.5) *
          (1 - Math.max(0, ringDist) / c.millRiderRange);
        if (t > best) {
          best = t;
          turn = orbit / r; // rad/s round the group
        }
      }
      // Riding past a mob also swings round it for a moment: only a rider who keeps going round
      // it, turning as they go, sets it ringing.
      if (best > 0) herd.millSweep[i] += turn * dt;
      else herd.millSweep[i] *= Math.exp(-dt / 5);
      const swept = Math.abs(herd.millSweep[i]);
      // The rider turns the same way they're going round (riding past, they don't turn at all).
      // (Heading angles run the opposite way round to the orbit's sign, hence the minus.)
      const turning =
        -herd.riderTurn * herd.millSweep[i] > 0 ? Math.abs(herd.riderTurn) : 0;
      const lap =
        Math.min(1, Math.max(0, (swept - 0.4) / 0.5)) *
        Math.min(1, Math.max(0, (turning - 0.25) / 0.35));
      if (best > 0 && lap > 0) {
        target = best * lap;
        sign = Math.sign(herd.millSweep[i]);
      }
    } else {
      herd.millSweep[i] = 0;
    }
    const a = herd.millAmt[i];
    herd.millAmt[i] = a + (target - a) * (target > a ? rise : fall);
    if (target > 0) herd.millSign[i] = sign;
  }
}

/** Output of wantsAndHabits for one animal: extra steering, its drive, and agitation to add. */
const habit = { dx: 0, dz: 0, drive: 0, agitation: 0, settled: false };

/**
 * The things cattle want on their own, kept out of the main step so it stays small enough for
 * the JavaScript engine to optimise quickly: a cow walking back for her lost calf (only when the
 * rider isn't pushing), idle cattle drifting to water then shade, the walking mindset of a strung
 * mob, and a rolled lead animal dropping back into the mob.
 */
function wantsAndHabits(
  herd: Herd,
  i: number,
  xi: number,
  zi: number,
  fx: number,
  fz: number,
  dt: number,
  pMax: number,
  /** A rider is within workedDistance: the mob is being worked, so no wandering off to water or shade. */
  worked: boolean,
  /** The lowest left-alone time among its neighbours: being worked spreads through the mob. */
  nbrIdle: number,
  inThisYard: boolean,
  selfMoving: boolean,
  ag: number,
  nCount: number,
  cohX: number,
  cohZ: number,
  alX: number,
  alZ: number,
  alW: number,
  drIn: number,
): void {
  const c = herd.config;
  const w = herd.world;
  const { x, z } = herd;
  let Dx = 0,
    Dz = 0,
    dr = drIn,
    agIn = 0;
  // --- mothering: a cow whose calf is lost walks back for it, if the rider isn't pushing ---
  const lostCalf = herd.wantCalf[i];
  if (lostCalf >= 0) {
    const dx = x[lostCalf] - xi;
    const dz = z[lostCalf] - zi;
    const d = Math.hypot(dx, dz) || 1;
    if (pMax < 0.3) {
      Dx += (dx / d) * c.motherReturnWeight;
      Dz += (dz / d) * c.motherReturnWeight;
      dr = Math.max(dr, c.driveFullWalk);
    } else {
      // Held from going back: she frets.
      agIn += c.mismotherAgitation * 0.5;
    }
  }

  // --- left alone: drift to water, then to shade in the timber ---
  // Only cattle nobody is working: a mob being handled goes where it's put, straight off the pressure.
  if (pMax > 0 || worked) herd.idle[i] = 0;
  else herd.idle[i] = Math.min(herd.idle[i] + dt, nbrIdle + c.handledSpread);
  let arrived = false;
  // A mob walking on (with its walking mindset up) walks past water and shade too.
  if (
    pMax === 0 &&
    !worked &&
    herd.momentum[i] < 0.3 &&
    herd.brk.override[i] !== 1 &&
    !inThisYard
  ) {
    const idleFor = herd.idle[i];
    let goX = 0,
      goZ = 0,
      goD = 0,
      pull = 0;
    // Water first: left a while, they head for a dam in range, and stop once they're at it
    // (aiming for the middle would have them milling round the edge for ever).
    if (idleFor > c.shadeDelay * 0.5) {
      for (const wa of w.water) {
        const dx = wa.x - xi;
        const dz = wa.z - zi;
        const d = Math.hypot(dx, dz);
        if (d < c.waterRange && d > wa.radius + c.arriveDistance) {
          goX = dx;
          goZ = dz;
          goD = d;
          pull = c.waterWeight;
        } else if (d <= wa.radius + c.arriveDistance) arrived = true;
      }
    }
    // Left long enough, they go and camp in the shade.
    if (pull === 0 && idleFor > c.shadeDelay && w.trees.length > 0) {
      let best = 60;
      let arrive = 0;
      for (const t of w.trees) {
        const d = Math.hypot(t.x - xi, t.z - zi);
        if (d < best) {
          best = d;
          goX = t.x - xi;
          goZ = t.z - zi;
          goD = d;
          arrive = t.canopy;
        }
      }
      // Under the canopy (or crowded at its edge) they've arrived: camp, don't circle the trunk.
      if (goD > arrive + c.arriveDistance * 0.5) pull = c.shadeWeight;
      else arrived = true;
    }
    if (pull > 0 && goD > 0) {
      Dx += (goX / goD) * pull;
      Dz += (goZ / goD) * pull;
      dr = Math.max(dr, c.driveWalkThreshold + 0.05);
    }
  }

  // --- mobs within mergeDistance draw together into one (cattle left alone, not camped) ---
  if (
    c.mergeWeight > 0 &&
    pMax === 0 &&
    !worked &&
    !arrived &&
    !inThisYard &&
    herd.brk.override[i] !== 1
  ) {
    // Looking round 80 m is costly, so each animal does it every 10th step (twice a second), staggered.
    if ((herd.stepCount + i) % 10 === 0) {
      herd.mergeX[i] = 0;
      herd.mergeZ[i] = 0;
      const far = herd.farNeighbours;
      const m = herd.grid.query(xi, zi, c.mergeDistance, far, i);
      // Cattle well beyond its own bunch (more than 2.5 neighbour radii away) are another mob.
      const own = c.neighbourRadius * 2.5;
      let ox = 0,
        oz = 0,
        on = 0;
      for (let k = 0; k < m; k++) {
        const j = far[k];
        const dx = x[j] - xi;
        const dz = z[j] - zi;
        if (dx * dx + dz * dz > own * own) {
          ox += dx;
          oz += dz;
          on++;
        }
      }
      if (on >= 3) {
        ox /= on;
        oz /= on;
        const d = Math.hypot(ox, oz) || 1;
        const k = c.mergeWeight * Math.min(1, d / c.mergeDistance + 0.3);
        herd.mergeX[i] = (ox / d) * k;
        herd.mergeZ[i] = (oz / d) * k;
      }
    }
    if (herd.mergeX[i] !== 0 || herd.mergeZ[i] !== 0) {
      Dx += herd.mergeX[i];
      Dz += herd.mergeZ[i];
      dr = Math.max(dr, c.driveWalkThreshold + 0.05);
    }
  } else {
    herd.mergeX[i] = 0;
    herd.mergeZ[i] = 0;
  }

  // --- walking mindset: walking strung with the mob while it's being worked builds it ---
  // Left alone it fades over a few minutes (quickly once they're at water or shade, or standing),
  // so a mob never walks round and round on its own.
  if (worked && selfMoving && alW > 0 && ag < 0.4 && herd.millAmt[i] < 0.2) {
    const am = Math.hypot(alX, alZ) || 1;
    const aligned = (alX * fx + alZ * fz) / am;
    if (aligned > 0.8)
      herd.momentum[i] = Math.min(1, herd.momentum[i] + c.momentumGain * dt);
  } else {
    const fade = arrived || !selfMoving ? 0.1 : 0.005;
    herd.momentum[i] = Math.max(0, herd.momentum[i] - fade * dt);
  }

  // --- a rolled lead animal steadies and drops back into the body of the mob ---
  if (herd.leadReset[i] > 0) {
    herd.leadReset[i] = Math.max(0, herd.leadReset[i] - dt);
    if (nCount > 0) {
      const cm = Math.hypot(cohX, cohZ) || 1;
      Dx += (cohX / cm) * 0.6;
      Dz += (cohZ / cm) * 0.6;
    }
  }

  habit.dx = Dx;
  habit.dz = Dz;
  habit.drive = dr;
  habit.agitation = agIn;
  habit.settled = arrived;
}

/** Calves that have been away from their mothers for a few seconds. */
export function mismotheredCount(herd: Herd): number {
  let k = 0;
  for (let i = 0; i < herd.count; i++)
    if (herd.mother[i] >= 0 && herd.mumLost[i] > 3) k++;
  return k;
}

/** Average training across the mob (0..1). */
export function meanTrained(herd: Herd): number {
  let t = 0;
  for (let i = 0; i < herd.count; i++) t += herd.trained[i];
  return herd.count > 0 ? t / herd.count : 0;
}

export function yardedCount(herd: Herd): number {
  let k = 0;
  for (let i = 0; i < herd.count; i++) k += herd.yarded[i];
  return k;
}

// --- helpers ---

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/** Smooth 0..1 ramp; works with edge0 > edge1 for a falling ramp. */
export function smoothstep(edge0: number, edge1: number, v: number): number {
  if (edge0 === edge1) return v < edge0 ? 0 : 1;
  const t = clamp((v - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

export function wrapAngle(a: number): number {
  a = (a + Math.PI) % (Math.PI * 2);
  if (a < 0) a += Math.PI * 2;
  return a - Math.PI;
}
