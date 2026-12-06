/**
 * Static layout: fences as line segments, the gate and the yard. Coordinates
 * are metres on the ground plane (x east, z south), matching three.js x/z.
 * Paddock is centred on the origin; the yard sits outside its north fence.
 */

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

export interface World {
  paddock: Rect;
  yard: Rect;
  gate: Gate;
  fences: Segment[];
  /** Bounds covering everything, for the spatial grid. */
  bounds: Rect;
}

export interface WorldOptions {
  paddockSize?: number;
  yardSize?: number;
  gateWidth?: number;
}

export function createWorld({ paddockSize = 300, yardSize = 40, gateWidth = 10 }: WorldOptions = {}): World {
  const h = paddockSize / 2;
  const paddock: Rect = { minX: -h, maxX: h, minZ: -h, maxZ: h };
  const yard: Rect = { minX: -yardSize / 2, maxX: yardSize / 2, minZ: -h - yardSize, maxZ: -h };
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
    // yard: west, east, north (south side is the paddock fence)
    { ax: yard.minX, az: yard.minZ, bx: yard.minX, bz: yard.maxZ },
    { ax: yard.maxX, az: yard.minZ, bx: yard.maxX, bz: yard.maxZ },
    { ax: yard.minX, az: yard.minZ, bx: yard.maxX, bz: yard.minZ },
  ];

  const bounds: Rect = {
    minX: Math.min(paddock.minX, yard.minX) - 5,
    maxX: Math.max(paddock.maxX, yard.maxX) + 5,
    minZ: Math.min(paddock.minZ, yard.minZ) - 5,
    maxZ: Math.max(paddock.maxZ, yard.maxZ) + 5,
  };

  return { paddock, yard, gate, fences, bounds };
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
