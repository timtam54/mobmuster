import { useEffect, useMemo } from "react";
import * as THREE from "three";
import type { Gate, Rect, Segment, World } from "@/src/sim/world";
import {
  fencePostGeometry,
  galvanisedMaterial,
  picketMaterial,
  starPicketGeometry,
  steelBarGeometry,
  steelPostGeometry,
  woodMaterial,
} from "./models";

/** Paddock fence: star pickets this far apart, a timber strainer every STRAINER_EVERY pickets. */
const PICKET_SPACING = 5;
const STRAINER_EVERY = 10;
/** Plain and (top) barbed wire heights, m. */
const WIRE_HEIGHTS = [0.38, 0.65, 0.9, 1.15];
/** Yards: steel panels this long, with oval rails at these heights. */
const PANEL_LENGTH = 2.5;
const RAIL_HEIGHTS = [0.4, 0.72, 1.04, 1.36, 1.68];
/** Gates: tube frame height, bottom clearance, rail heights. */
const GATE_HEIGHT = 1.75;
const GATE_BOTTOM = 0.15;
const GATE_RAILS = [0, 0.33, 0.66, 1];

interface Bar {
  ax: number;
  ay: number;
  az: number;
  bx: number;
  by: number;
  bz: number;
  /** Cross-section width, height (m). */
  w: number;
  h: number;
}

interface FenceParts {
  pickets: [number, number][];
  strainers: [number, number][];
  steelPosts: { x: number; z: number; s: number }[];
  bars: Bar[];
  wires: number[];
}

/**
 * Paddock fences are star pickets with four wires and the odd timber strainer;
 * the yards are galvanised steel panels; gates are tube-frame steel gates
 * (swung open flat against the yard fence, or shut across the opening when the
 * world closes them). Five draw calls in all, fixed for the whole muster.
 */
export function Fences({ world, shadows = false }: { world: World; shadows?: boolean }) {
  const parts = useMemo(() => buildFences(world), [world]);
  const meshes = useMemo(() => {
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const p = new THREE.Vector3();
    const s = new THREE.Vector3();
    const up = new THREE.Vector3(0, 1, 0);
    const steel = galvanisedMaterial();

    const pickets = new THREE.InstancedMesh(starPicketGeometry(), picketMaterial(), Math.max(1, parts.pickets.length));
    parts.pickets.forEach(([x, z], i) => {
      q.setFromAxisAngle(up, (i * 2.1) % (Math.PI * 2));
      pickets.setMatrixAt(i, m.compose(p.set(x, 0, z), q, s.set(1, 1, 1)));
    });
    pickets.count = parts.pickets.length;

    const strainers = new THREE.InstancedMesh(fencePostGeometry(), woodMaterial(), Math.max(1, parts.strainers.length));
    parts.strainers.forEach(([x, z], i) => strainers.setMatrixAt(i, m.compose(p.set(x, 0, z), q.identity(), s.set(1.4, 1.05, 1.4))));
    strainers.count = parts.strainers.length;

    const posts = new THREE.InstancedMesh(steelPostGeometry(), steel, Math.max(1, parts.steelPosts.length));
    parts.steelPosts.forEach((t, i) => posts.setMatrixAt(i, m.compose(p.set(t.x, 0, t.z), q.identity(), s.set(t.s, 1, t.s))));
    posts.count = parts.steelPosts.length;

    const bars = new THREE.InstancedMesh(steelBarGeometry(), steel, Math.max(1, parts.bars.length));
    const dir = new THREE.Vector3();
    const zAxis = new THREE.Vector3(0, 0, 1);
    parts.bars.forEach((b, i) => {
      dir.set(b.bx - b.ax, b.by - b.ay, b.bz - b.az);
      const len = dir.length();
      q.setFromUnitVectors(zAxis, dir.divideScalar(len || 1));
      bars.setMatrixAt(i, m.compose(p.set(b.ax, b.ay, b.az), q, s.set(b.w, b.h, len)));
    });
    bars.count = parts.bars.length;

    const wireGeo = new THREE.BufferGeometry();
    wireGeo.setAttribute("position", new THREE.Float32BufferAttribute(parts.wires, 3));
    const wires = new THREE.LineSegments(wireGeo, new THREE.LineBasicMaterial({ color: "#77736b" }));

    const all = [pickets, strainers, posts, bars];
    for (const im of all) {
      im.instanceMatrix.needsUpdate = true;
      im.computeBoundingSphere();
    }
    return { all, wires };
  }, [parts]);

  useEffect(
    () => () => {
      for (const im of meshes.all) im.geometry.dispose();
      meshes.wires.geometry.dispose();
    },
    [meshes],
  );

  return (
    <>
      {meshes.all.map((im, i) => (
        <primitive key={i} object={im} castShadow={shadows} />
      ))}
      <primitive object={meshes.wires} />
    </>
  );
}

function grow(r: Rect, d: number): Rect {
  return { minX: r.minX - d, maxX: r.maxX + d, minZ: r.minZ - d, maxZ: r.maxZ + d };
}

function inside(r: Rect, x: number, z: number): boolean {
  return x >= r.minX && x <= r.maxX && z >= r.minZ && z <= r.maxZ;
}

/** Does this fence segment exactly span a gate opening (i.e. the gate is shut)? */
function shutGate(f: Segment, gates: Gate[]): Gate | null {
  const mx = (f.ax + f.bx) / 2, mz = (f.az + f.bz) / 2;
  const len = Math.hypot(f.bx - f.ax, f.bz - f.az);
  return gates.find((g) => Math.hypot(mx - g.x, mz - g.z) < 0.5 && Math.abs(len - g.width) < 0.5) ?? null;
}

export function buildFences(world: World): FenceParts {
  const out: FenceParts = { pickets: [], strainers: [], steelPosts: [], bars: [], wires: [] };
  const yards = [world.yard, world.holding].filter((r): r is Rect => r !== null).map((r) => grow(r, 0.6));
  const isYard = (x: number, z: number) => yards.some((r) => inside(r, x, z));
  const gates = [world.gate, world.innerGate].filter((g): g is Gate => g !== null);
  const steelPostAt = new Set<string>();
  const addSteelPost = (x: number, z: number, s = 1) => {
    const key = `${Math.round(x * 10)},${Math.round(z * 10)}`;
    if (steelPostAt.has(key)) return;
    steelPostAt.add(key);
    out.steelPosts.push({ x, z, s });
  };
  const strainerAt = new Set<string>();
  const addStrainer = (x: number, z: number) => {
    const key = `${Math.round(x * 10)},${Math.round(z * 10)}`;
    if (strainerAt.has(key)) return;
    strainerAt.add(key);
    out.strainers.push([x, z]);
  };

  for (const f of world.fences) {
    const shut = shutGate(f, gates);
    if (shut) {
      addGate(out, shut, false);
      continue;
    }
    const len = Math.hypot(f.bx - f.ax, f.bz - f.az);
    if (len < 0.01) continue;
    const ux = (f.bx - f.ax) / len, uz = (f.bz - f.az) / len;
    // Walk the segment, switching between yard panels and paddock wire where it crosses a yard's edge.
    const panels = Math.max(1, Math.round(len / PANEL_LENGTH));
    const yardSpan: boolean[] = [];
    for (let k = 0; k < panels; k++) {
      const t = (k + 0.5) / panels;
      yardSpan.push(isYard(f.ax + (f.bx - f.ax) * t, f.az + (f.bz - f.az) * t));
    }
    // Yard panels.
    const pl = len / panels;
    for (let k = 0; k < panels; k++) {
      if (!yardSpan[k]) continue;
      const x0 = f.ax + ux * pl * k, z0 = f.az + uz * pl * k;
      const x1 = x0 + ux * pl, z1 = z0 + uz * pl;
      addSteelPost(x0, z0);
      addSteelPost(x1, z1);
      for (const y of RAIL_HEIGHTS) out.bars.push({ ax: x0, ay: y, az: z0, bx: x1, by: y, bz: z1, w: 0.045, h: 0.11 });
    }
    // Paddock wire on the runs that aren't yard.
    let k = 0;
    while (k < panels) {
      if (yardSpan[k]) {
        k++;
        continue;
      }
      let e = k;
      while (e < panels && !yardSpan[e]) e++;
      addWireRun(out, f.ax + ux * pl * k, f.az + uz * pl * k, f.ax + ux * pl * e, f.az + uz * pl * e, addStrainer);
      k = e;
    }
  }
  // Open gates: swung back flat against the fence, inside the yard.
  const shutGates = new Set(world.fences.map((f) => shutGate(f, gates)).filter(Boolean));
  for (const g of gates) if (!shutGates.has(g)) addGate(out, g, true);
  // Heavy hinge posts either side of every gate.
  for (const g of gates) {
    const tx = -g.nz, tz = g.nx;
    for (const sgn of [-1, 1]) addSteelPost(g.x + tx * sgn * (g.width / 2), g.z + tz * sgn * (g.width / 2), 1.7);
  }
  // Where the wire meets the yards, the yard's steel post takes the strain.
  out.strainers = out.strainers.filter(([x, z]) => out.steelPosts.every((p) => Math.hypot(p.x - x, p.z - z) > 0.3));
  return out;
}

/** A straight run of wire fence: strainers at the ends (and every so often), pickets between, four sagging wires. */
function addWireRun(out: FenceParts, ax: number, az: number, bx: number, bz: number, addStrainer: (x: number, z: number) => void) {
  const len = Math.hypot(bx - ax, bz - az);
  const spans = Math.max(1, Math.round(len / PICKET_SPACING));
  for (let k = 0; k <= spans; k++) {
    const t = k / spans;
    const x = ax + (bx - ax) * t, z = az + (bz - az) * t;
    if (k === 0 || k === spans || k % STRAINER_EVERY === 0) addStrainer(x, z);
    else out.pickets.push([x, z]);
  }
  // Wires sag a little between pickets.
  const SUB = 3;
  const sl = len / spans;
  const sag = 0.012 + 0.004 * sl;
  for (let k = 0; k < spans; k++) {
    for (const h of WIRE_HEIGHTS) {
      for (let j = 0; j < SUB; j++) {
        const t0 = j / SUB, t1 = (j + 1) / SUB;
        const s0 = (k + t0) / spans, s1 = (k + t1) / spans;
        out.wires.push(
          ax + (bx - ax) * s0,
          h - sag * 4 * t0 * (1 - t0),
          az + (bz - az) * s0,
          ax + (bx - ax) * s1,
          h - sag * 4 * t1 * (1 - t1),
          az + (bz - az) * s1,
        );
      }
    }
  }
}

/**
 * A pair of tube-frame gates for this opening. Open: each leaf swings back
 * from its hinge to lie just off the fence, inside the yard (the side the
 * gate's normal points to). Shut: the two leaves meet in the middle.
 */
function addGate(out: FenceParts, g: Gate, open: boolean) {
  const tx = -g.nz, tz = g.nx;
  const leaf = g.width / 2 - 0.08;
  for (const sgn of [-1, 1]) {
    // Hinge at the edge of the opening.
    const hx = g.x + tx * sgn * (g.width / 2), hz = g.z + tz * sgn * (g.width / 2);
    let dx: number, dz: number;
    if (open) {
      // Back along the fence, angled a touch off it into the yard.
      const a = 0.12;
      dx = tx * sgn * Math.cos(a) + g.nx * Math.sin(a);
      dz = tz * sgn * Math.cos(a) + g.nz * Math.sin(a);
    } else {
      dx = -tx * sgn;
      dz = -tz * sgn;
    }
    const ox = hx + (open ? g.nx * 0.12 : 0) + dx * 0.08, oz = hz + (open ? g.nz * 0.12 : 0) + dz * 0.08;
    const ex = ox + dx * leaf, ez = oz + dz * leaf;
    const bar = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, d = 0.05) =>
      out.bars.push({ ax: x0, ay: y0, az: z0, bx: x1, by: y1, bz: z1, w: d, h: d });
    for (const r of GATE_RAILS) {
      const y = GATE_BOTTOM + r * (GATE_HEIGHT - GATE_BOTTOM);
      bar(ox, y, oz, ex, y, ez, r === 0 || r === 1 ? 0.055 : 0.04);
    }
    // Stiles at each end, and a diagonal brace from the bottom of the hinge stile.
    bar(ox, GATE_BOTTOM - 0.03, oz, ox, GATE_HEIGHT + 0.03, oz, 0.055);
    bar(ex, GATE_BOTTOM - 0.03, ez, ex, GATE_HEIGHT + 0.03, ez, 0.055);
    bar(ox, GATE_BOTTOM, oz, ex, GATE_HEIGHT, ez, 0.035);
  }
}
