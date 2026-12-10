/**
 * Static layout: fences as line segments, gates, yards and trees. Coordinates
 * are metres on the ground plane (x east, z south), matching three.js x/z.
 * Paddock is centred on the origin; the yards sit outside its north fence.
 * With two yards, the paddock gate opens into a holding yard, and a narrower
 * gate at the back of that leads into the final yard.
 */
import { createRng, randRange } from "./random";

export interface Segment {
  ax: number;
  az: number;
  bx: number;
  bz: number;
}

export interface Rect {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export interface Gate {
  /** Centre of the gate opening. */
  x: number;
  z: number;
  width: number;
  /** Unit vector pointing through the gate from the paddock into the yard. */
  nx: number;
  nz: number;
}

/** A tree: trunk radius blocks movement; canopy radius blocks sight. */
export interface Tree {
  x: number;
  z: number;
  trunk: number;
  canopy: number;
  /** Size multiplier for drawing (1 = a typical shade tree). */
  scale: number;
}

/** An area and the gate the cattle in it are worked out through. */
export interface Stage {
  area: Rect;
  gate: Gate;
}

export type Timber = "none" | "scattered" | "heavy";

/** A boulder: round enough for collisions; it doesn't hide the rider (cattle see over or round it). */
export interface Rock {
  x: number;
  z: number;
  radius: number;
  /** Which boulder model (0: big round, 1: long slab, 2: small). */
  variant: number;
  /** Size multiplier for drawing, and turn about the vertical, radians. */
  scale: number;
  turn: number;
}

export type Rocks = "none" | "scattered" | "lots";

/** Fallen timber near the trees: a log lying on its side, or a stump. Solid, like rocks. */
export interface Deadwood {
  kind: "log" | "stump";
  x: number;
  z: number;
  /** Turn about the vertical, radians, and size multiplier. */
  turn: number;
  scale: number;
  /** Collision circles (a log is a row of three along its length). */
  circles: { x: number; z: number; r: number }[];
}

/** Collision radius of each boulder variant at scale 1, m. */
const ROCK_RADIUS = [1.25, 0.95, 0.55];

/** A dam: cattle are drawn to it when left alone, and walk round it rather than through it. */
export interface Water {
  x: number;
  z: number;
  radius: number;
}

export interface World {
  paddock: Rect;
  /** The final yard: cattle in here count as yarded. */
  yard: Rect;
  /** The paddock gate. */
  gate: Gate;
  /** With two yards: the first (holding) yard and the gate out of it into the final yard. */
  holding: Rect | null;
  innerGate: Gate | null;
  /** In order: where the cattle are, and the gate they go out through. */
  stages: Stage[];
  trees: Tree[];
  rocks: Rock[];
  water: Water[];
  deadwood: Deadwood[];
  fences: Segment[];
  /** Bounds covering everything, for the spatial grid. */
  bounds: Rect;
}

export interface WorldOptions {
  paddockSize?: number;
  yardSize?: number;
  gateWidth?: number;
  /** 1: paddock gate straight into the yard. 2: into a holding yard, then a narrower gate into the final yard. */
  yards?: 1 | 2;
  timber?: Timber;
  rocks?: Rocks;
  /** A dam in the paddock (the game asks for one; plain test worlds don't have one). */
  water?: boolean;
  /** Seed for where the trees grow. */
  seed?: number;
  /** Shut the paddock gate (yard work: you're already in the yards). */
  closePaddockGate?: boolean;
  /** Side of the final yard when there's a holding yard, m (sized to hold the mob). */
  finalYardSize?: number;
}

/** Width of the gate from the holding yard into the final yard: narrow, so cattle bank up at it. */
const INNER_GATE_WIDTH = 4;

export function createWorld({
  paddockSize = 300,
  yardSize = 40,
  gateWidth = 10,
  yards = 1,
  timber = "none",
  rocks = "none",
  water = false,
  seed = 1,
  closePaddockGate = false,
  finalYardSize = 30,
}: WorldOptions = {}): World {
  const h = paddockSize / 2;
  const paddock: Rect = { minX: -h, maxX: h, minZ: -h, maxZ: h };
  const first: Rect = { minX: -yardSize / 2, maxX: yardSize / 2, minZ: -h - yardSize, maxZ: -h };
  const g = gateWidth / 2;
  const gate: Gate = { x: 0, z: -h, width: gateWidth, nx: 0, nz: -1 };

  const fences: Segment[] = [
    // paddock: south, east, west
    { ax: -h, az: h, bx: h, bz: h },
    { ax: h, az: -h, bx: h, bz: h },
    { ax: -h, az: -h, bx: -h, bz: h },
    // paddock north, split by the gate
    { ax: -h, az: -h, bx: -g, bz: -h },
    { ax: g, az: -h, bx: h, bz: -h },
    // first yard: west and east (south side is the paddock fence)
    { ax: first.minX, az: first.minZ, bx: first.minX, bz: first.maxZ },
    { ax: first.maxX, az: first.minZ, bx: first.maxX, bz: first.maxZ },
  ];

  if (closePaddockGate) fences.push({ ax: -g, az: -h, bx: g, bz: -h });
  let yard = first;
  let holding: Rect | null = null;
  let innerGate: Gate | null = null;
  const stages: Stage[] = closePaddockGate ? [] : [{ area: paddock, gate }];
  if (yards === 2) {
    // The first yard becomes a holding yard; its back fence has a narrow gate into the final yard.
    holding = first;
    const ig = INNER_GATE_WIDTH / 2;
    innerGate = { x: 0, z: first.minZ, width: INNER_GATE_WIDTH, nx: 0, nz: -1 };
    yard = { minX: -finalYardSize / 2, maxX: finalYardSize / 2, minZ: first.minZ - finalYardSize, maxZ: first.minZ };
    fences.push(
      { ax: first.minX, az: first.minZ, bx: -ig, bz: first.minZ },
      { ax: ig, az: first.minZ, bx: first.maxX, bz: first.minZ },
      { ax: yard.minX, az: yard.minZ, bx: yard.minX, bz: yard.maxZ },
      { ax: yard.maxX, az: yard.minZ, bx: yard.maxX, bz: yard.maxZ },
      { ax: yard.minX, az: yard.minZ, bx: yard.maxX, bz: yard.minZ },
    );
    stages.push({ area: holding, gate: innerGate });
  } else {
    fences.push({ ax: first.minX, az: first.minZ, bx: first.maxX, bz: first.minZ });
  }

  const bounds: Rect = {
    minX: Math.min(paddock.minX, yard.minX) - 5,
    maxX: Math.max(paddock.maxX, yard.maxX) + 5,
    minZ: Math.min(paddock.minZ, yard.minZ) - 5,
    maxZ: Math.max(paddock.maxZ, yard.maxZ) + 5,
  };

  const trees = growTimber(paddock, gate, timber, seed);
  const dams = water && !closePaddockGate ? placeDam(paddock, gate, seed, trees) : [];
  const rockList = scatterRocks(paddock, gate, rocks, seed, trees).filter((r) =>
    dams.every((d) => Math.hypot(r.x - d.x, r.z - d.z) > d.radius + r.radius + 3),
  );
  const deadwood = fallTimber(trees, seed, [...rockList.map((r) => ({ x: r.x, z: r.z, r: r.radius })), ...dams.map((d) => ({ x: d.x, z: d.z, r: d.radius }))]);
  return { paddock, yard, gate, holding, innerGate, stages, trees, rocks: rockList, water: dams, deadwood, fences, bounds };
}

/** Logs and stumps lying about in the timber, near the trees (about one for every three trees). */
function fallTimber(trees: Tree[], seed: number, keepClear: { x: number; z: number; r: number }[]): Deadwood[] {
  const rng = createRng(seed ^ 0x1095);
  const out: Deadwood[] = [];
  const clear = (x: number, z: number, r: number) =>
    trees.every((t) => Math.hypot(t.x - x, t.z - z) > t.trunk + r + 0.6) &&
    keepClear.every((o) => Math.hypot(o.x - x, o.z - z) > o.r + r + 1) &&
    out.every((d) => d.circles.every((c) => Math.hypot(c.x - x, c.z - z) > c.r + r + 1));
  for (const t of trees) {
    if (rng() > 0.33) continue;
    const a = rng() * Math.PI * 2;
    const dist = t.trunk + 2 + rng() * 3;
    const x = t.x + Math.cos(a) * dist;
    const z = t.z + Math.sin(a) * dist;
    const turn = rng() * Math.PI * 2;
    if (rng() < 0.55) {
      const scale = randRange(rng, 0.8, 1.3);
      // The log model lies along x, about 4 m long.
      const half = 1.4 * scale;
      const dx = Math.cos(turn), dz = -Math.sin(turn);
      const circles = [-1, 0, 1].map((k) => ({ x: x + dx * half * k, z: z + dz * half * k, r: 0.5 * scale }));
      if (circles.every((c) => clear(c.x, c.z, c.r))) out.push({ kind: "log", x, z, turn, scale, circles });
    } else {
      const scale = randRange(rng, 0.7, 1.1);
      const r = 0.65 * scale;
      if (clear(x, z, r)) out.push({ kind: "stump", x, z, turn, scale, circles: [{ x, z, r }] });
    }
  }
  return out;
}

/** One dam, well into the paddock: away from the gate and fences, clear of trees. */
function placeDam(paddock: Rect, gate: Gate, seed: number, trees: Tree[]): Water[] {
  const rng = createRng(seed ^ 0xda11);
  const radius = randRange(rng, 9, 13);
  for (let attempt = 0; attempt < 60; attempt++) {
    const x = randRange(rng, paddock.minX + 35, paddock.maxX - 35);
    const z = randRange(rng, paddock.minZ + 35, paddock.maxZ - 35);
    if (Math.hypot(x - gate.x, z - gate.z) < 90) continue;
    if (trees.some((t) => Math.hypot(t.x - x, t.z - z) < radius + t.canopy + 2)) continue;
    return [{ x, z, radius }];
  }
  return [];
}

/** Boulders across the paddock, some in little clusters; clear of the fences, the gate and tree trunks. */
function scatterRocks(paddock: Rect, gate: Gate, rocks: Rocks, seed: number, trees: Tree[]): Rock[] {
  if (rocks === "none") return [];
  const rng = createRng(seed ^ 0x40c5);
  const clusters = rocks === "lots" ? 16 : 6;
  const out: Rock[] = [];
  const margin = 10;
  const ok = (x: number, z: number, r: number) =>
    x > paddock.minX + margin &&
    x < paddock.maxX - margin &&
    z > paddock.minZ + margin &&
    z < paddock.maxZ - margin &&
    Math.hypot(x - gate.x, z - gate.z) > 40 &&
    out.every((o) => Math.hypot(o.x - x, o.z - z) > o.radius + r + 1.5) &&
    trees.every((t) => Math.hypot(t.x - x, t.z - z) > t.trunk + r + 2);
  for (let c = 0; c < clusters; c++) {
    const cx = randRange(rng, paddock.minX + margin, paddock.maxX - margin);
    const cz = randRange(rng, paddock.minZ + margin, paddock.maxZ - margin);
    const n = Math.round(randRange(rng, 1, rocks === "lots" ? 6 : 4));
    for (let k = 0; k < n * 3 && out.length < 200; k++) {
      const a = rng() * Math.PI * 2;
      const d = 9 * Math.sqrt(rng());
      const scale = randRange(rng, 0.45, 1.25);
      const x = cx + Math.cos(a) * d;
      const z = cz + Math.sin(a) * d;
      const variant = rng() < 0.45 ? 0 : rng() < 0.6 ? 1 : 2;
      const radius = ROCK_RADIUS[variant] * scale;
      if (ok(x, z, radius)) out.push({ x, z, radius, variant, scale, turn: rng() * Math.PI * 2 });
      if (out.length >= (rocks === "lots" ? 70 : 22)) return out;
    }
  }
  return out;
}

/**
 * Patches of timber in the paddock: none, a few scattered clumps, or heavy
 * patches with loose trees between. Kept off the fences and clear of the gate
 * so there's always a way in.
 */
function growTimber(paddock: Rect, gate: Gate, timber: Timber, seed: number): Tree[] {
  if (timber === "none") return [];
  const rng = createRng(seed ^ 0x7ee5);
  const heavy = timber === "heavy";
  const patches = heavy ? 14 : 6;
  const perPatch: [number, number] = heavy ? [6, 13] : [3, 7];
  const loose = heavy ? 30 : 8;
  const margin = 12;
  const trees: Tree[] = [];
  const ok = (x: number, z: number) =>
    x > paddock.minX + margin &&
    x < paddock.maxX - margin &&
    z > paddock.minZ + margin &&
    z < paddock.maxZ - margin &&
    Math.hypot(x - gate.x, z - gate.z) > 45 &&
    trees.every((t) => Math.hypot(t.x - x, t.z - z) > 7);
  const add = (x: number, z: number) => {
    if (!ok(x, z)) return;
    const scale = randRange(rng, 0.75, 1.3);
    trees.push({ x, z, trunk: 0.5 * scale, canopy: 6.5 * scale, scale });
  };
  for (let p = 0; p < patches; p++) {
    const cx = randRange(rng, paddock.minX + margin, paddock.maxX - margin);
    const cz = randRange(rng, paddock.minZ + margin, paddock.maxZ - margin);
    const n = Math.round(randRange(rng, perPatch[0], perPatch[1]));
    const spread = Math.sqrt(n) * 6;
    for (let k = 0; k < n * 3 && trees.length < 400; k++) {
      const a = rng() * Math.PI * 2;
      const r = spread * Math.sqrt(rng());
      add(cx + Math.cos(a) * r, cz + Math.sin(a) * r);
    }
  }
  for (let k = 0; k < loose; k++) {
    add(randRange(rng, paddock.minX, paddock.maxX), randRange(rng, paddock.minZ, paddock.maxZ));
  }
  return trees;
}

/** The stage (area and its way-out gate) containing a point, or null (e.g. in the final yard). */
export function stageAt(world: World, x: number, z: number): Stage | null {
  for (const st of world.stages) if (inRect(st.area, x, z)) return st;
  return null;
}

/** Does the straight line from a to b pass through a tree's canopy? */
export function treeBlocksSight(world: World, ax: number, az: number, bx: number, bz: number): boolean {
  const dx = bx - ax;
  const dz = bz - az;
  const lenSq = dx * dx + dz * dz;
  if (lenSq < 1e-6) return false;
  for (const t of world.trees) {
    let u = ((t.x - ax) * dx + (t.z - az) * dz) / lenSq;
    if (u <= 0.05 || u >= 0.95) continue; // standing at a tree doesn't hide you from yourself
    u = u < 0 ? 0 : u > 1 ? 1 : u;
    const ex = ax + dx * u - t.x;
    const ez = az + dz * u - t.z;
    if (ex * ex + ez * ez < t.canopy * t.canopy * 0.5) return true;
  }
  return false;
}

/** What a moving body ran into: its kind, and the unit direction from the obstacle's centre to the body. */
export interface ObstacleHit {
  kind: "tree" | "rock" | "log" | "stump";
  nx: number;
  nz: number;
}

/** Push a round body at (x, z) out of any tree trunk or rock; reports what it hit, if anything. */
export function pushOutOfObstacles(
  world: World,
  x: number,
  z: number,
  radius: number,
): { x: number; z: number; hit: ObstacleHit | null } {
  let hit: ObstacleHit | null = null;
  const push = (ox: number, oz: number, r: number, kind: ObstacleHit["kind"]) => {
    const dx = x - ox;
    const dz = z - oz;
    const min = r + radius;
    const dSq = dx * dx + dz * dz;
    if (dSq < min * min && dSq > 1e-8) {
      const d = Math.sqrt(dSq);
      x = ox + (dx / d) * min;
      z = oz + (dz / d) * min;
      hit = { kind, nx: dx / d, nz: dz / d };
    }
  };
  for (const t of world.trees) push(t.x, t.z, t.trunk, "tree");
  for (const r of world.rocks) push(r.x, r.z, r.radius, "rock");
  for (const d of world.deadwood) for (const c of d.circles) push(c.x, c.z, c.r, d.kind);
  return { x, z, hit };
}

/** True if the world has anything to run into besides fences. */
export function hasObstacles(world: World): boolean {
  return world.trees.length > 0 || world.rocks.length > 0 || world.deadwood.length > 0;
}

export function inRect(r: Rect, x: number, z: number): boolean {
  return x >= r.minX && x <= r.maxX && z >= r.minZ && z <= r.maxZ;
}

export function inYard(world: World, x: number, z: number): boolean {
  return inRect(world.yard, x, z);
}

export interface ClosestPoint {
  x: number;
  z: number;
  distSq: number;
}

/** Closest point on segment s to (px, pz). Writes into out to avoid allocation. */
export function closestOnSegment(s: Segment, px: number, pz: number, out: ClosestPoint): ClosestPoint {
  const dx = s.bx - s.ax;
  const dz = s.bz - s.az;
  const lenSq = dx * dx + dz * dz;
  let t = lenSq > 0 ? ((px - s.ax) * dx + (pz - s.az) * dz) / lenSq : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  out.x = s.ax + dx * t;
  out.z = s.az + dz * t;
  const ex = px - out.x;
  const ez = pz - out.z;
  out.distSq = ex * ex + ez * ez;
  return out;
}

const tmp: ClosestPoint = { x: 0, z: 0, distSq: 0 };

/**
 * Move a round body from (px, pz) towards (nx, nz) without passing through
 * any fence: slides along fences it touches and stops if it would cross one.
 */
export function moveWithFences(world: World, px: number, pz: number, nx: number, nz: number, radius: number): { x: number; z: number } {
  for (const f of world.fences) {
    closestOnSegment(f, nx, nz, tmp);
    if (tmp.distSq < radius * radius && tmp.distSq > 1e-8) {
      const d = Math.sqrt(tmp.distSq);
      nx = tmp.x + ((nx - tmp.x) / d) * radius;
      nz = tmp.z + ((nz - tmp.z) / d) * radius;
    }
  }
  for (const f of world.fences) {
    if (segmentsCross(px, pz, nx, nz, f.ax, f.az, f.bx, f.bz)) return { x: px, z: pz };
  }
  return { x: nx, z: nz };
}

export function segmentsCross(
  ax: number, az: number, bx: number, bz: number,
  cx: number, cz: number, dx: number, dz: number,
): boolean {
  const d1 = cross(cx, cz, dx, dz, ax, az);
  const d2 = cross(cx, cz, dx, dz, bx, bz);
  const d3 = cross(ax, az, bx, bz, cx, cz);
  const d4 = cross(ax, az, bx, bz, dx, dz);
  return d1 * d2 < 0 && d3 * d4 < 0;
}

function cross(ax: number, az: number, bx: number, bz: number, px: number, pz: number): number {
  return (bx - ax) * (pz - az) - (bz - az) * (px - ax);
}
