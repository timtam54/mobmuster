import { DEFAULT_RIDER, RIDERS, type RiderKind } from "@/src/riders";
import { createRiderState, toPressureSource, type RiderControls, type RiderModel, type RiderState } from "@/src/riders/types";
import { cloneConfig, type HerdConfig } from "@/src/sim/config";
import { createHerd, stepHerd, yardedCount, type Herd } from "@/src/sim/herd";
import { findGroups } from "@/src/sim/metrics";
import { createWorld, hasObstacles, moveWithFences, pushOutOfObstacles, type ObstacleHit, type World } from "@/src/sim/world";
import { scenarioFor } from "./scenarios";
import { DEFAULT_SETUP, normaliseSetup, type MusterSetup } from "./setup";

const SIM_STEP = 1 / 60;

/**
 * Running into a tree or rock: the speed straight into it (m/s) decides what
 * happens. Below CRASH_SPEED it's a bump: you stop. From CRASH_SPEED (about
 * 11 km/h) it's a crash: you're down for a few seconds, nearby cattle are
 * stirred up and it costs you on the score. From BAD_CRASH_SPEED (about
 * 29 km/h) the muster is over.
 */
export const CRASH_SPEED = 3;
export const BAD_CRASH_SPEED = 8;
/** Seconds you're down (can't ride) after a crash. */
const CRASH_DOWN_TIME = 3;
/** Cattle within this distance of a crash are stirred up by it, m. */
const CRASH_SPOOK_RADIUS = 35;

export interface Crash {
  kind: ObstacleHit["kind"];
  /** Speed into it, km/h. */
  kmh: number;
  /** "crash": down for a moment, a penalty. "bad": the muster is over. */
  severity: "crash" | "bad";
  /** Sim time it happened, s. */
  at: number;
}
/** How far off the mob the rider starts, m. Outside a fresh beast's flight zone. */
const START_DISTANCE = 45;
let nextId = 1;

/**
 * One muster: world, herd and rider, stepped at a fixed rate independent of
 * frame rate. Plain object, no React; the scene reads it every frame.
 */
export interface Session {
  /** Unique per muster, for React keys. */
  id: number;
  world: World;
  herd: Herd;
  config: HerdConfig;
  riderKind: RiderKind;
  /** What kind of muster this is (mob size, timber, yards, exercise). */
  setup: MusterSetup;
  rider: RiderModel;
  riderState: RiderState;
  controls: RiderControls;
  /** Where the rider is looking relative to the horse (radians); mouse and touch both move it. */
  look: { yaw: number; pitch: number; idle: number };
  /** The goal was reached and the result shown (riding on to yard the rest doesn't show it again). */
  finished: boolean;
  /** Every crash so far (bumps don't count); a "bad" one ends the muster. */
  crashes: Crash[];
  /** Seconds left down after a crash (no riding). */
  downFor: number;
  /** Total time simulated, seconds. */
  elapsed: number;
  /**
   * VR on foot, walking round the room: where your body is relative to the game's rider position
   * (world m). The cattle feel you where you actually stand.
   */
  bodyOffset?: { x: number; z: number };
  /** The rider's eye height as drawn (set by the scene once the horse or bike model has loaded), m. */
  eyeHeight?: number;
  /** Fraction of a sim step left over, for render interpolation if needed. */
  accumulator: number;
  /** Sim speed multiplier (the guided demo time-lapses long stretches). */
  timeScale: number;
  /** Called every frame (real seconds) before the sim steps; the guided demo drives the horse here. */
  driver?: (dt: number) => void;
  /**
   * Called before every sim step (sim seconds) to set the controls, e.g. the
   * demo's autopilot. Steering per step rather than per frame keeps it the
   * same at any frame rate and through time-lapses.
   */
  steer?: (simDt: number) => void;
}

export function createSession(
  riderKind: RiderKind = DEFAULT_RIDER,
  seed = Math.floor(Math.random() * 1e9),
  overrides: Partial<HerdConfig> = {},
  setupIn: MusterSetup = DEFAULT_SETUP,
): Session {
  const setup = normaliseSetup(setupIn);
  const yardWork = setup.exercise === "yards";
  // A skill exercise (ring a fresh mob, roll a fast lead, ...) sets up its own mob and start.
  const scenario = scenarioFor(setup.exercise);
  // Yard work: the paddock gate is shut behind you.
  const world = createWorld({
    yards: setup.yards,
    timber: setup.timber,
    rocks: setup.rocks,
    // A dam to draw them (not in yard work, or Clancy's demo, which is staged on an open paddock).
    water: setup.water !== false,
    seed,
    closePaddockGate: yardWork,
    ...(scenario?.gateWidth ? { gateWidth: scenario.gateWidth } : {}),
    // Room for the whole mob at about 2.5 m² a head.
    finalYardSize: Math.max(30, Math.ceil(Math.sqrt(setup.mobSize * 2.5))),
  });
  const config = cloneConfig({ count: setup.mobSize, ...scenario?.herd, ...overrides });
  const herd = createHerd(config, world, seed);
  if (yardWork) penInHoldingYard(world, herd);
  const s: Session = {
    id: nextId++,
    world,
    herd,
    config,
    riderKind,
    setup,
    rider: RIDERS[riderKind].create(),
    riderState: yardWork ? startInHoldingYard(world) : startNearMob(world, herd),
    controls: { throttle: 0, brake: 0, steer: 0 },
    look: { yaw: 0, pitch: LOOK_PITCH, idle: 0 },
    finished: false,
    crashes: [],
    downFor: 0,
    elapsed: 0,
    accumulator: 0,
    timeScale: 1,
  };
  scenario?.prepare(s);
  return s;
}

export function advanceSession(s: Session, frameDt: number): void {
  s.driver?.(Math.min(frameDt, 0.1));
  s.accumulator += Math.min(frameDt, 0.1) * s.timeScale;
  while (s.accumulator >= SIM_STEP) {
    const r = s.riderState;
    const px = r.x;
    const pz = r.z;
    s.steer?.(SIM_STEP);
    if (s.downFor > 0) {
      // Down after a crash: no riding until you're back up.
      s.downFor = Math.max(0, s.downFor - SIM_STEP);
      r.speed = 0;
    } else {
      s.rider.step(r, s.controls, SIM_STEP);
    }
    let moved = moveWithFences(s.world, px, pz, r.x, r.z, 1);
    if (hasObstacles(s.world)) {
      const o = pushOutOfObstacles(s.world, moved.x, moved.z, 0.8);
      moved = o;
      if (o.hit) hitObstacle(s, o.hit);
    }
    if (moved.x === px && moved.z === pz && (r.x !== px || r.z !== pz)) r.speed = 0;
    r.x = moved.x;
    r.z = moved.z;
    const src = toPressureSource(r, s.rider);
    if (s.bodyOffset) {
      src.x += s.bodyOffset.x;
      src.z += s.bodyOffset.z;
    }
    stepHerd(s.herd, [src], SIM_STEP);
    s.elapsed += SIM_STEP;
    s.accumulator -= SIM_STEP;
  }
}

const MAX_PITCH = (70 * Math.PI) / 180;
/** Resting head angle: slightly down, over the horse's ears. */
const LOOK_PITCH = -0.12;
/** Seconds without looking around before the head turns back to the front. */
const LOOK_RECENTRE_AFTER = 5;
/** How quickly it turns back (per second); about 1.5 s to face forward. */
const LOOK_RECENTRE_RATE = 2;

/** Turn the rider's head by a look delta (radians), clamping how far up or down they can look. */
export function lookBy(s: Session, dYaw: number, dPitch: number): void {
  s.look.idle = 0;
  s.look.yaw += dYaw;
  s.look.pitch = Math.max(-MAX_PITCH, Math.min(MAX_PITCH, s.look.pitch + dPitch));
}

/** Set the rider's controls from an analogue input (touch stick); each 0..1, steer -1..1. */
/**
 * After a few seconds without looking around, ease the rider's head back to
 * face where the horse is going, so the arrow keys steer the way you're
 * looking. Called every frame.
 */
export function recentreLook(s: Session, dt: number): void {
  const l = s.look;
  l.idle += dt;
  if (l.idle < LOOK_RECENTRE_AFTER) return;
  // Wrap first so it turns back the short way after a full spin.
  l.yaw = Math.atan2(Math.sin(l.yaw), Math.cos(l.yaw));
  const k = 1 - Math.exp(-LOOK_RECENTRE_RATE * dt);
  l.yaw -= l.yaw * k;
  l.pitch += (LOOK_PITCH - l.pitch) * k;
}

/** VR on foot: where the player's body is relative to the rider position (null when not walking). */
export function setBodyOffset(s: Session, off: { x: number; z: number } | null): void {
  s.bodyOffset = off ?? undefined;
}

/** Record the rider's eye height as drawn (the VR headset is placed there). */
export function setEyeHeight(s: Session, eye: number): void {
  s.eyeHeight = eye;
}

export function setRiderControls(s: Session, steer: number, throttle: number, brake: number, run = false): void {
  s.controls.steer = steer;
  s.controls.throttle = throttle;
  s.controls.brake = brake;
  s.controls.run = run;
}

export function sessionYarded(s: Session): number {
  return yardedCount(s.herd);
}

/**
 * Like the reference footage: start a short way off the biggest mob, on its
 * far side from the gate, facing it. Pushing straight on walks them gateward.
 */
function startNearMob(world: World, herd: Herd): RiderState {
  const [mob] = findGroups(herd, 12);
  const awayX = mob.cx - world.gate.x;
  const awayZ = mob.cz - world.gate.z;
  const d = Math.hypot(awayX, awayZ) || 1;
  const p = world.paddock;
  const m = 6;
  const x = Math.min(p.maxX - m, Math.max(p.minX + m, mob.cx + (awayX / d) * START_DISTANCE));
  const z = Math.min(p.maxZ - m, Math.max(p.minZ + m, mob.cz + (awayZ / d) * START_DISTANCE));
  return createRiderState(x, z, Math.atan2(mob.cx - x, mob.cz - z));
}

/**
 * Yard work: the mob starts penned in the holding yard, spread through it
 * but clear of the paddock gate where you come in, and settled (they've been
 * yarded before).
 */
function penInHoldingYard(world: World, herd: Herd): void {
  const y = world.holding!;
  const m = 2;
  for (let i = 0; i < herd.count; i++) {
    herd.x[i] = y.minX + m + herd.rng() * (y.maxX - y.minX - 2 * m);
    herd.z[i] = y.minZ + m + herd.rng() * (y.maxZ - y.minZ - 12);
    herd.temperament[i] *= 0.6;
  }
}

/** Yard work: just inside the (shut) paddock gate of the holding yard, facing the cattle. */
function startInHoldingYard(world: World): RiderState {
  const y = world.holding!;
  return createRiderState(0, y.maxZ - 2, Math.PI);
}

/**
 * The rider has run into a tree or rock. Only the speed straight into it
 * counts: glancing off the side is a scrape, head-on at speed is a crash.
 */
function hitObstacle(s: Session, hit: ObstacleHit): void {
  const r = s.riderState;
  const vx = Math.sin(r.heading) * r.speed;
  const vz = Math.cos(r.heading) * r.speed;
  const into = Math.max(0, -(vx * hit.nx + vz * hit.nz));
  if (into < 0.4) return; // brushing past
  r.speed = 0;
  if (into < CRASH_SPEED || s.crashes.some((c) => c.severity === "bad")) return;
  const severity = into >= BAD_CRASH_SPEED ? "bad" : "crash";
  s.crashes.push({ kind: hit.kind, kmh: Math.round(into * 3.6), severity, at: s.elapsed });
  s.downFor = CRASH_DOWN_TIME;
  // The noise and the loose horse or bike stir up the cattle nearby.
  const h = s.herd;
  for (let i = 0; i < h.count; i++) {
    const d = Math.hypot(h.x[i] - r.x, h.z[i] - r.z);
    if (d < CRASH_SPOOK_RADIUS) h.agitation[i] = Math.min(1, h.agitation[i] + 0.5 * (1 - d / CRASH_SPOOK_RADIUS));
  }
}
