import * as THREE from "three";
import { createRng } from "@/src/sim/random";
import type { World } from "@/src/sim/world";

/**
 * A map of the paddock floor, drawn once per world onto a canvas:
 *  - red: bare red dirt (scattered scalds, trampled ground at the gate, the yards, round the dam);
 *  - green: darker, denser grass;
 *  - blue: cattle pads, the narrow worn tracks cattle walk in single file to water and the gate.
 * The ground shader tints by it and the grass thins out on bare ground and pads.
 * One texture fetch per pixel instead of procedural noise keeps it cheap on the headset.
 */
export interface GroundMask {
  texture: THREE.Texture;
  /** World x/z of the texture's (0,0) corner, and the side it covers, m. */
  origin: THREE.Vector2;
  extent: number;
}

const cache = new WeakMap<World, Map<number, GroundMask>>();

export function groundMask(world: World, size = 2048): GroundMask {
  let byRes = cache.get(world);
  if (!byRes) cache.set(world, (byRes = new Map()));
  let mask = byRes.get(size);
  if (!mask) byRes.set(size, (mask = drawMask(world, size)));
  return mask;
}

function drawMask(world: World, size: number): GroundMask {
  const b = world.bounds;
  const cx = (b.minX + b.maxX) / 2;
  const cz = (b.minZ + b.maxZ) / 2;
  const extent = Math.min(1400, Math.max(b.maxX - b.minX, b.maxZ - b.minZ) + 160);
  const origin = new THREE.Vector2(cx - extent / 2, cz - extent / 2);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, size, size);
  // World metres -> canvas pixels.
  const k = size / extent;
  ctx.setTransform(k, 0, 0, k, -origin.x * k, -origin.y * k);
  ctx.globalCompositeOperation = "lighter";
  const rng = createRng(7);
  const rand = (a: number, c: number) => a + (c - a) * rng();
  const blob = (x: number, z: number, r: number, rgb: string, a: number) => {
    const g = ctx.createRadialGradient(x, z, 0, x, z, r);
    g.addColorStop(0, `rgba(${rgb},${a})`);
    g.addColorStop(0.55, `rgba(${rgb},${a * 0.7})`);
    g.addColorStop(1, `rgba(${rgb},0)`);
    ctx.fillStyle = g;
    ctx.fillRect(x - r, z - r, 2 * r, 2 * r);
  };
  const x0 = origin.x, z0 = origin.y;
  const area = extent * extent;

  // Darker grass: broad soft patches.
  for (let n = 0; n < area / 900; n++) {
    const x = rand(x0, x0 + extent), z = rand(z0, z0 + extent);
    for (let j = 0; j < 3; j++) blob(x + rand(-8, 8), z + rand(-8, 8), rand(5, 18), "0,255,0", rand(0.25, 0.5));
  }
  // Bare red dirt scalds: clusters of irregular patches.
  for (let n = 0; n < area / 2600; n++) {
    const x = rand(x0, x0 + extent), z = rand(z0, z0 + extent);
    const r = rand(2, 9);
    for (let j = 0; j < 5; j++) blob(x + rand(-r, r), z + rand(-r, r), r * rand(0.4, 1), "255,0,0", rand(0.35, 0.7));
  }
  // Trampled: the yards are bare dirt, and so is the ground either side of each gate.
  ctx.fillStyle = "rgba(255,0,0,0.85)";
  for (const y of [world.yard, world.holding]) if (y) ctx.fillRect(y.minX, y.minZ, y.maxX - y.minX, y.maxZ - y.minZ);
  for (const g of [world.gate, world.innerGate]) {
    if (!g) continue;
    for (let j = 0; j < 10; j++) blob(g.x + rand(-g.width, g.width), g.z + rand(-14, 14), rand(5, 12), "255,0,0", 0.45);
  }
  for (const d of world.water) {
    for (let j = 0; j < 14; j++) {
      const a = rand(0, Math.PI * 2);
      const r = d.radius + rand(2, 9);
      blob(d.x + Math.cos(a) * r, d.z + Math.sin(a) * r, rand(4, 9), "255,0,0", 0.55);
    }
  }

  // Cattle pads: meandering single-file tracks heading for water and the gate.
  const targets = [...world.water.map((d) => ({ x: d.x, z: d.z })), { x: world.gate.x, z: world.gate.z }];
  const p = world.paddock;
  ctx.strokeStyle = "rgba(0,0,255,0.7)";
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  for (let n = 0; n < 26; n++) {
    const t = targets[n % targets.length];
    let x = rand(p.minX + 10, p.maxX - 10);
    let z = rand(p.minZ + 10, p.maxZ - 10);
    let wander = rand(-1, 1);
    ctx.lineWidth = rand(0.25, 0.4);
    ctx.beginPath();
    ctx.moveTo(x, z);
    for (let s = 0; s < 400; s++) {
      const dx = t.x - x, dz = t.z - z;
      const d = Math.hypot(dx, dz);
      if (d < 6) break;
      wander = THREE.MathUtils.clamp(wander + rand(-0.25, 0.25), -0.9, 0.9);
      const a = Math.atan2(dz, dx) + wander;
      x += Math.cos(a) * 2;
      z += Math.sin(a) * 2;
      ctx.lineTo(x, z);
    }
    ctx.stroke();
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.NoColorSpace;
  // Canvas row 0 is the minimum z; keep it at v = 0 so uv = (world - origin) / extent.
  texture.flipY = false;
  texture.wrapS = texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.anisotropy = 4;
  return { texture, origin, extent };
}
