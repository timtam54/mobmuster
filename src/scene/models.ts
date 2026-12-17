import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { GroundMask } from "./groundMask";

/**
 * The one place models and textures come from. Animal and prop geometry is
 * procedural placeholder; swap a function body for a GLTF load (useGLTF +
 * extracting the geometry) when real models arrive, keeping the same
 * orientation contract: models face +z, stand on y = 0, 1 unit = 1 metre.
 * Surface textures are CC0 photo scans from Poly Haven in /static/textures.
 */

export const COAT_BASE = ["#d6d0c4", "#9a4a2b", "#3b312c"];

// --- geometry helpers ---

type Xf = { at?: [number, number, number]; rot?: [number, number, number]; scale?: [number, number, number] };

function place(g: THREE.BufferGeometry, { at = [0, 0, 0], rot = [0, 0, 0], scale = [1, 1, 1] }: Xf): THREE.BufferGeometry {
  g.scale(...scale);
  g.rotateX(rot[0]);
  g.rotateY(rot[1]);
  g.rotateZ(rot[2]);
  g.translate(...at);
  return g;
}

const capsule = (r: number, len: number, xf: Xf) => place(new THREE.CapsuleGeometry(r, len, 4, 10), xf);
const sphere = (r: number, xf: Xf) => place(new THREE.SphereGeometry(r, 12, 8), xf);
const cylinder = (rTop: number, rBottom: number, h: number, xf: Xf) => place(new THREE.CylinderGeometry(rTop, rBottom, h, 8), xf);
const box = (w: number, h: number, d: number, xf: Xf) => place(new THREE.BoxGeometry(w, h, d), xf);

/** Merge parts, keeping each part's own (smooth) normals. */
function merge(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const g = mergeGeometries(parts.map((p) => (p.index ? p.toNonIndexed() : p)));
  parts.forEach((p) => p.dispose());
  return g;
}

/** Give every vertex of a part one colour, for single-material multi-colour placeholders. */
function tint(g: THREE.BufferGeometry, colour: string): THREE.BufferGeometry {
  const c = new THREE.Color(colour);
  const n = g.attributes.position.count;
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) arr.set([c.r, c.g, c.b], i * 3);
  g.setAttribute("color", new THREE.BufferAttribute(arr, 3));
  return g;
}

// --- cattle ---

const HALF_PI = Math.PI / 2;

/** Brahman-type cow without the head: rounded barrel, hump, dewlap, legs, tail. */
export function cattleBodyGeometry(): THREE.BufferGeometry {
  const leg = (x: number, z: number) => [
    cylinder(0.085, 0.07, 0.62, { at: [x, 0.42, z] }),
    cylinder(0.06, 0.055, 0.12, { at: [x, 0.06, z] }),
  ];
  return merge([
    capsule(0.4, 1.1, { at: [0, 1.02, 0], rot: [HALF_PI, 0, 0], scale: [0.9, 1, 1.05] }), // barrel
    sphere(0.42, { at: [0, 1.04, 0.72], scale: [0.85, 1, 0.9] }), // chest/shoulders
    sphere(0.4, { at: [0, 1.08, -0.72], scale: [0.85, 0.95, 0.85] }), // rump
    sphere(0.25, { at: [0, 1.38, 0.62], scale: [0.85, 1.05, 1.2] }), // hump
    capsule(0.2, 0.35, { at: [0, 1.18, 1.0], rot: [-0.9, 0, 0], scale: [0.85, 1, 1] }), // neck
    sphere(0.2, { at: [0, 0.82, 0.95], scale: [0.45, 1.1, 1.1] }), // dewlap
    ...leg(0.2, 0.68),
    ...leg(-0.2, 0.68),
    ...leg(0.2, -0.72),
    ...leg(-0.2, -0.72),
    cylinder(0.025, 0.03, 0.8, { at: [0, 0.85, -1.12], rot: [0.12, 0, 0] }), // tail
    sphere(0.06, { at: [0, 0.45, -1.17], scale: [1, 2, 1] }), // switch
  ]);
}

/** Pivot (neck joint) on the body, in body space. The head geometry is built around this pivot. */
export const CATTLE_NECK = new THREE.Vector3(0, 1.28, 1.18);

/** Long Brahman head with droopy ears, built so the neck joint is at the origin and the head extends towards +z. */
export function cattleHeadGeometry(): THREE.BufferGeometry {
  return merge([
    cylinder(0.1, 0.16, 0.52, { at: [0, -0.1, 0.24], rot: [HALF_PI + 0.5, 0, 0] }), // face, tapering to muzzle
    sphere(0.16, { at: [0, 0.02, 0.02], scale: [1, 1, 1.1] }), // poll/forehead
    sphere(0.11, { at: [0, -0.22, 0.46], scale: [1, 0.85, 1] }), // muzzle
    capsule(0.05, 0.22, { at: [0.2, -0.08, 0.02], rot: [0, 0, 1.2], scale: [1, 1, 0.45] }), // ears
    capsule(0.05, 0.22, { at: [-0.2, -0.08, 0.02], rot: [0, 0, -1.2], scale: [1, 1, 0.45] }),
  ]);
}

// --- rider's view ---

// --- horse (rider's view) ---

type Vec3 = [number, number, number];

/** Quadratic Bezier point. */
function bez(a: Vec3, b: Vec3, c: Vec3, t: number): Vec3 {
  const u = 1 - t;
  return [0, 1, 2].map((k) => u * u * a[k] + 2 * u * t * b[k] + t * t * c[k]) as Vec3;
}

/**
 * Sweep a rounded cross-section along a path in the y-z (centre) plane.
 * halfWidth/halfDepth give the section size at t; squareness > 2 flattens the
 * section towards a rounded box (a horse's face is flat-fronted).
 */
function sweep(
  path: (t: number) => Vec3,
  halfWidth: (t: number) => number,
  halfDepth: (t: number) => number,
  colour: (t: number, around: number) => THREE.Color,
  { along = 28, around = 18, squareness = 2 } = {},
): THREE.BufferGeometry {
  const pos: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i <= along; i++) {
    const t = i / along;
    const p = path(t);
    const q = path(Math.min(1, t + 1e-3));
    const r = path(Math.max(0, t - 1e-3));
    // Tangent in the y-z plane; X is always sideways, N is perpendicular to both ("up" of the section).
    let ty = q[1] - r[1];
    let tz = q[2] - r[2];
    const tl = Math.hypot(ty, tz) || 1;
    ty /= tl;
    tz /= tl;
    const ny = tz;
    const nz = -ty;
    const a = halfWidth(t);
    const b = halfDepth(t);
    for (let j = 0; j <= around; j++) {
      const th = (j / around) * Math.PI * 2;
      const c = Math.cos(th);
      const s = Math.sin(th);
      const e = 2 / squareness;
      const sx = Math.sign(c) * Math.abs(c) ** e;
      const sy = Math.sign(s) * Math.abs(s) ** e;
      pos.push(p[0] + sx * a, p[1] + sy * b * ny, p[2] + sy * b * nz);
      const k = colour(t, s);
      col.push(k.r, k.g, k.b);
    }
  }
  const row = around + 1;
  for (let i = 0; i < along; i++) {
    for (let j = 0; j < around; j++) {
      const a = i * row + j;
      idx.push(a, a + row, a + 1, a + 1, a + row, a + row + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** Thin ribbons (hair strands, straps) through a list of points, as a non-indexed position/normal/colour geometry. */
function ribbons(strands: { pts: Vec3[]; width: number; colour: THREE.Color; normal?: Vec3 }[]): THREE.BufferGeometry {
  const pos: number[] = [];
  const nor: number[] = [];
  const col: number[] = [];
  for (const { pts, width, colour, normal = [0, 1, 0] } of strands) {
    for (let i = 0; i < pts.length - 1; i++) {
      const [a, b] = [pts[i], pts[i + 1]];
      const w0 = width * (1 - i / pts.length);
      const w1 = width * (1 - (i + 1) / pts.length);
      // Ribbon faces sideways-up; width runs along z-ish perpendicular to the segment.
      const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
      let wx = dy, wy = -dx, wz = 0;
      if (Math.abs(dz) > Math.abs(dx)) {
        wx = 0;
        wy = dz;
        wz = -dy;
      }
      const wl = Math.hypot(wx, wy, wz) || 1;
      wx /= wl;
      wy /= wl;
      wz /= wl;
      const quad: Vec3[] = [
        [a[0] - wx * w0, a[1] - wy * w0, a[2] - wz * w0],
        [a[0] + wx * w0, a[1] + wy * w0, a[2] + wz * w0],
        [b[0] + wx * w1, b[1] + wy * w1, b[2] + wz * w1],
        [b[0] - wx * w1, b[1] - wy * w1, b[2] - wz * w1],
      ];
      for (const v of [quad[0], quad[1], quad[2], quad[0], quad[2], quad[3]]) {
        pos.push(...v);
        nor.push(...normal);
        col.push(colour.r, colour.g, colour.b);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  return g;
}

/** Keep only position/normal/colour so differently-built parts can be merged. */
function bare(g: THREE.BufferGeometry): THREE.BufferGeometry {
  for (const name of Object.keys(g.attributes)) if (!["position", "normal", "color"].includes(name)) g.deleteAttribute(name);
  return g;
}

/**
 * Bay horse as seen from the saddle: swept neck with a crest, head angled
 * forward and down, a hair mane falling to the right, forelock, pricked
 * ears, bridle and reins. Vertex coloured (use a material with
 * vertexColors). Rider space: +z forward, y = height above ground, the
 * rider's eye at about (0, 2.4, 0).
 */
export function horseForeGeometry(seed = 3): THREE.BufferGeometry {
  let sd = seed;
  const rnd = () => ((sd = (sd * 16807) % 2147483647) / 2147483647);
  const coat = new THREE.Color("#5a321c");
  const coatDark = new THREE.Color("#3a2112");
  const black = new THREE.Color("#15100c");
  const leather = new THREE.Color("#2b1a10");
  const shade = (t: number, around: number) => coat.clone().lerp(coatDark, Math.max(0, -around) * 0.6 + t * 0.15);

  // Neck: withers up to the poll, slightly arched crest.
  const neckPath = (t: number) => bez([0, 1.36, 0.3], [0, 1.72, 0.62], [0, 1.88, 1.16], t);
  const neckW = (t: number) => 0.23 - 0.12 * t;
  const neckD = (t: number) => 0.31 - 0.15 * t;
  const neck = sweep(neckPath, neckW, neckD, shade);

  // Head: from the poll forward and down to the muzzle; flat-fronted, cheeks wider at the top.
  const headPath = (t: number) => bez([0, 1.92, 1.2], [0, 1.82, 1.5], [0, 1.4, 1.64], t);
  const headW = (t: number) => 0.1 + 0.03 * Math.sin(Math.min(1, t * 3) * Math.PI) - 0.035 * t;
  const headD = (t: number) => 0.15 - 0.06 * t;
  const head = sweep(headPath, headW, headD, (t, a) => (t > 0.25 && t < 0.85 && a > 0.6 ? new THREE.Color("#d9d1c4") : shade(t * 0.5, a)), {
    squareness: 2.6,
  });

  // Ears: leaf-shaped, pricked forward, at the poll.
  const ear = (side: number) =>
    tint(
      bare(place(new THREE.SphereGeometry(0.05, 10, 8), { at: [side * 0.06, 2.06, 1.17], rot: [0.3, 0, -side * 0.2], scale: [0.65, 1.55, 0.4] })),
      coat.getStyle(),
    );

  // Mane along the crest, falling to the horse's right (-x).
  const strands: { pts: Vec3[]; width: number; colour: THREE.Color; normal?: Vec3 }[] = [];
  for (let i = 0; i < 420; i++) {
    const t = 0.04 + rnd() * 0.94;
    const p = neckPath(t);
    const w = neckW(t);
    const d = neckD(t);
    const crest: Vec3 = [p[0] + (rnd() - 0.5) * 0.02, p[1] + d * 0.95, p[2] - 0.02];
    const len = 0.16 + rnd() * 0.14;
    const side = rnd() < 0.85 ? -1 : 1;
    const back = -0.03 - rnd() * 0.03;
    strands.push({
      pts: [
        crest,
        [crest[0] + side * w * 0.55, crest[1] - len * 0.25, crest[2] + back * 0.5],
        [crest[0] + side * w * 0.95, crest[1] - len * 0.65, crest[2] + back],
        [crest[0] + side * w * 1.05, crest[1] - len, crest[2] + back * 1.4],
      ],
      width: 0.006 + rnd() * 0.006,
      colour: black.clone().lerp(coatDark, rnd() * 0.35),
      // Lit like hair lying on the side of the neck.
      normal: [side * 0.8, 0.6, -0.1],
    });
  }
  // Forelock between the ears, over the forehead.
  for (let i = 0; i < 60; i++) {
    const x = (rnd() - 0.5) * 0.06;
    const len = 0.12 + rnd() * 0.08;
    strands.push({
      pts: [
        [x, 2.0, 1.2],
        [x * 1.4, 1.99, 1.26],
        [x * 1.8, 1.97 - len * 0.4, 1.31],
        [x * 2, 1.95 - len, 1.33],
      ],
      width: 0.006,
      colour: black,
    });
  }

  // Bridle: headpiece behind the ears, browband, noseband; reins from the bit to the rider's hands.
  const strap = (pts: Vec3[], width = 0.014) => ({ pts, width, colour: leather });
  const bitL: Vec3 = [0.075, 1.5, 1.6];
  const bitR: Vec3 = [-0.075, 1.5, 1.6];
  const tack = ribbons([
    strap([[0.11, 1.84, 1.17], [0.06, 2.02, 1.14], [-0.06, 2.02, 1.14], [-0.11, 1.84, 1.17]]),
    strap([[0.1, 1.96, 1.24], [0, 1.99, 1.27], [-0.1, 1.96, 1.24]], 0.01),
    strap([[0.1, 1.84, 1.17], [0.1, 1.62, 1.42], bitL]),
    strap([[-0.1, 1.84, 1.17], [-0.1, 1.62, 1.42], bitR]),
    strap([[0.09, 1.56, 1.6], [0, 1.6, 1.68], [-0.09, 1.56, 1.6]]),
    strap([bitL, [0.14, 1.5, 1.2], [0.16, 1.48, 0.7], [0.16, 1.5, 0.28]], 0.009),
    strap([bitR, [-0.14, 1.5, 1.2], [-0.16, 1.48, 0.7], [-0.16, 1.5, 0.28]], 0.009),
  ]);

  return merge([bare(neck), bare(head), ear(1), ear(-1), ribbons(strands), tack]);
}

/** Handlebars, tank and front guard as seen from the seat. */
export function bikeForeGeometry(): THREE.BufferGeometry {
  return merge([
    cylinder(0.018, 0.018, 0.75, { at: [0, 1.12, 0.45], rot: [0, 0, HALF_PI] }), // bars
    cylinder(0.03, 0.03, 0.25, { at: [0, 1.0, 0.42] }), // stem
    sphere(0.22, { at: [0, 0.9, 0.1], scale: [0.75, 0.6, 1.2] }), // tank
    box(0.18, 0.06, 0.5, { at: [0, 0.75, 0.75], rot: [-0.3, 0, 0] }), // front guard
  ]);
}

export const BIKE_COLOUR = "#c8462a";

// --- fences ---

export function fencePostGeometry(): THREE.BufferGeometry {
  return cylinder(0.07, 0.08, 1.45, { at: [0, 0.72, 0] });
}

/** One rail: unit length along +z from 0 to 1, scaled per instance. */
export function fenceRailGeometry(): THREE.BufferGeometry {
  return box(0.06, 0.13, 1, { at: [0, 0, 0.5] });
}

/**
 * Steel star picket: a Y-section post (three thin fins), 1.2 m out of the ground.
 * Built from boxes so it reads as a star from any side.
 */
export function starPicketGeometry(): THREE.BufferGeometry {
  const fins = [0, 1, 2].map((k) => {
    const a = (k * Math.PI * 2) / 3;
    return place(new THREE.BoxGeometry(0.034, 1.2, 0.008), { at: [Math.cos(a) * 0.014, 0.6, Math.sin(a) * 0.014], rot: [0, -a, 0] });
  });
  return merge(fins);
}

/** Round steel yard post, 1.9 m tall. */
export function steelPostGeometry(): THREE.BufferGeometry {
  return cylinder(0.05, 0.05, 1.9, { at: [0, 0.95, 0] });
}

/** A steel bar (oval yard rail, gate tube): unit length along +z from 0 to 1, scaled per instance. */
export function steelBarGeometry(): THREE.BufferGeometry {
  return place(new THREE.CylinderGeometry(0.5, 0.5, 1, 6, 1), { rot: [Math.PI / 2, 0, 0], at: [0, 0, 0.5] });
}

/** Galvanised steel for yard rails, posts and gates. Kept only part-metallic so it reads without a sky map. */
export function galvanisedMaterial(): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color: "#b4b8b6", metalness: 0.4, roughness: 0.5 });
}

/** Black-painted steel of star pickets. */
export function picketMaterial(): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color: "#2e2c29", metalness: 0.2, roughness: 0.65 });
}

// --- trees (used only when there is no panorama) ---

export function treeTrunkGeometry(): THREE.BufferGeometry {
  return cylinder(0.12, 0.2, 4, { at: [0, 2, 0] });
}

export function treeCanopyGeometry(): THREE.BufferGeometry {
  return merge([
    place(new THREE.IcosahedronGeometry(1.8, 1), { at: [0, 4.6, 0], scale: [1.3, 0.8, 1.3] }),
    place(new THREE.IcosahedronGeometry(1.2, 1), { at: [0.9, 4.2, 0.4] }),
  ]);
}

// --- grass ---

/**
 * One dry tussock: a dense clump of thin, curved blades (two segments each).
 * Vertex colour runs from a dark base to pale straw tips. Normals point up so
 * tussocks light softly like real grass. Blade height is encoded in position.y
 * (the wind shader sways by height).
 */
export function grassTussockGeometry(blades = 26, seed = 1): THREE.BufferGeometry {
  let s = seed;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const pos: number[] = [];
  const col: number[] = [];
  const base = new THREE.Color("#6b5a3a");
  const mid = new THREE.Color("#b8a272");
  const tipA = new THREE.Color("#e3d4a6");
  const tipB = new THREE.Color("#cdb886");
  for (let b = 0; b < blades; b++) {
    const a = rnd() * Math.PI * 2;
    const h = 0.28 + rnd() * 0.42;
    const lean = 0.08 + rnd() * 0.35; // how far the tip bends outwards, as a fraction of height
    const w = 0.006 + rnd() * 0.008;
    const r0 = rnd() * 0.07;
    const dx = Math.cos(a);
    const dz = Math.sin(a);
    const px = -dz * w;
    const pz = dx * w;
    const x0 = dx * r0, z0 = dz * r0;
    // Mid point bends less than the tip, giving a curve.
    const x1 = x0 + dx * lean * h * 0.35, z1 = z0 + dz * lean * h * 0.35, y1 = h * 0.55;
    const x2 = x0 + dx * lean * h, z2 = z0 + dz * lean * h, y2 = h;
    const tip = tipA.clone().lerp(tipB, rnd());
    // lower quad (two triangles)
    pos.push(x0 - px, 0, z0 - pz, x0 + px, 0, z0 + pz, x1 + px * 0.7, y1, z1 + pz * 0.7);
    pos.push(x0 - px, 0, z0 - pz, x1 + px * 0.7, y1, z1 + pz * 0.7, x1 - px * 0.7, y1, z1 - pz * 0.7);
    for (const c of [base, base, mid, base, mid, mid]) col.push(c.r, c.g, c.b);
    // tip triangle
    pos.push(x1 - px * 0.7, y1, z1 - pz * 0.7, x1 + px * 0.7, y1, z1 + pz * 0.7, x2, y2, z2);
    for (const c of [mid, mid, tip]) col.push(c.r, c.g, c.b);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  const n = new Float32Array(pos.length);
  for (let i = 1; i < n.length; i += 3) n[i] = 1;
  g.setAttribute("normal", new THREE.BufferAttribute(n, 3));
  return g;
}

// --- textures ---

/**
 * Load a texture that may be missing: a missing file leaves the material
 * usable (map removed) instead of rendering black.
 */
function optionalTexture(url: string, material: THREE.MeshStandardMaterial, slot: "map" | "normalMap" | "roughnessMap" | "aoMap", setup: (t: THREE.Texture) => void): THREE.Texture {
  return new THREE.TextureLoader().load(
    url,
    (t) => {
      setup(t);
      material.needsUpdate = true;
    },
    undefined,
    () => {
      material[slot] = null;
      if (slot === "roughnessMap") material.aoMap = null;
      material.needsUpdate = true;
    },
  );
}

function pbr(
  material: THREE.MeshStandardMaterial,
  base: string,
  repeat: [number, number],
  anisotropy = 8,
): THREE.MeshStandardMaterial {
  const setup = (srgb: boolean) => (t: THREE.Texture) => {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(...repeat);
    t.anisotropy = anisotropy;
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  };
  material.map = optionalTexture(`${base}_diff.jpg`, material, "map", setup(true));
  material.normalMap = optionalTexture(`${base}_nor_gl.jpg`, material, "normalMap", setup(false));
  // ARM packs AO (r), roughness (g), metalness (b); three reads the matching channels.
  const arm = optionalTexture(`${base}_arm.jpg`, material, "roughnessMap", setup(false));
  material.roughnessMap = arm;
  material.aoMap = arm;
  material.roughness = 1;
  material.metalness = 0;
  for (const t of [material.map, material.normalMap, arm]) setup(t === material.map)(t);
  return material;
}

/**
 * Photo-scanned dry grass ground. Breaks up tiling by blending the texture
 * with itself at a second, rotated scale, and by large-scale vertex colour
 * patches on the ground mesh. With a ground mask (see groundMask.ts) it also
 * shows bare red dirt, darker grass and cattle pads; the grass texture's own
 * dark gaps let the dirt show through ragged edges.
 */
export function groundMaterial(groundSize: number, mask?: GroundMask): THREE.MeshStandardMaterial {
  const tileMetres = 3;
  const m = pbr(new THREE.MeshStandardMaterial({ vertexColors: true }), "/textures/withered_grass", [
    groundSize / tileMetres,
    groundSize / tileMetres,
  ]);
  m.normalScale.set(1.2, 1.2);
  m.customProgramCacheKey = () => (mask ? "ground-mask" : "ground");
  m.onBeforeCompile = (shader) => {
    if (mask) {
      shader.uniforms.uMask = { value: mask.texture };
      shader.uniforms.uMaskOrigin = { value: mask.origin };
      shader.uniforms.uMaskExtent = { value: mask.extent };
      shader.vertexShader = shader.vertexShader
        .replace("#include <common>", "#include <common>\nvarying vec2 vGroundXZ;")
        .replace("#include <begin_vertex>", "#include <begin_vertex>\nvGroundXZ = (modelMatrix * vec4(transformed, 1.0)).xz;");
    }
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        ${mask ? "varying vec2 vGroundXZ; uniform sampler2D uMask; uniform vec2 uMaskOrigin; uniform float uMaskExtent;" : ""}`,
      )
      .replace(
        "#include <map_fragment>",
        `
      #ifdef USE_MAP
        vec4 texA = texture2D( map, vMapUv );
        vec2 uvB = mat2( 0.8, -0.6, 0.6, 0.8 ) * vMapUv * 0.27 + vec2( 0.37, 0.71 );
        vec4 texB = texture2D( map, uvB );
        float blend = 0.5 + 0.35 * sin( vMapUv.x * 0.5 + 1.7 * sin( vMapUv.y * 0.37 ) );
        vec4 grassTex = mix( texA, texB, blend );
        ${
          mask
            ? `
        vec3 gm = texture2D( uMask, ( vGroundXZ - uMaskOrigin ) / uMaskExtent ).rgb;
        float luma = dot( grassTex.rgb, vec3( 0.3, 0.55, 0.15 ) );
        // Dirt shows first in the texture's darker gaps, so patch edges are ragged.
        float bare = smoothstep( 0.25, 0.75, gm.r + ( 0.45 - luma ) * 0.9 );
        float pad = smoothstep( 0.35, 0.75, gm.b + ( 0.45 - luma ) * 0.5 );
        bare = max( bare, pad * 0.8 );
        vec3 dirt = vec3( 0.34, 0.16, 0.085 ) * ( 0.55 + 1.1 * luma );
        grassTex.rgb *= mix( vec3( 1.0 ), vec3( 0.74, 0.8, 0.62 ), gm.g );
        grassTex.rgb = mix( grassTex.rgb, dirt, bare * 0.92 );`
            : ""
        }
        diffuseColor *= grassTex;
      #endif
      `,
      );
  };
  return m;
}

/** Weathered timber for posts and rails. */
export function woodMaterial(): THREE.MeshStandardMaterial {
  return pbr(new THREE.MeshStandardMaterial({ color: "#b8aa98" }), "/textures/rough_wood", [1, 1], 4);
}

/** Soft round shadow texture for blob shadows under animals. */
export function blobShadowTexture(): THREE.Texture {
  return radialTexture("rgba(0,0,0,0.6)", "rgba(0,0,0,0)");
}

/** Soft puff for dust particles. */
export function dustTexture(): THREE.Texture {
  return radialTexture("rgba(255,255,255,0.9)", "rgba(255,255,255,0)");
}

function radialTexture(inner: string, outer: string): THREE.Texture {
  const size = 64;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  const grad = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grad.addColorStop(0, inner);
  grad.addColorStop(1, outer);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export const PANORAMA_URL = "/panoramas/paddock.jpg";

/** Rigged Brahman cattle (three coats, walk cycle); see static/models/README.md for credits. */
export const CATTLE_MODEL_URL = "/models/brahman.glb";

/** Rigged saddled horse (idle and walk); see static/models/README.md for credits and licence. */
export const HORSE_MODEL_URL = "/models/horse.glb";
export const BIKE_MODEL_URL = "/models/bike.glb";

export interface PanoramaInfo {
  texture: THREE.Texture;
  /** Average colour just below the horizon: use for fog so the 3D ground fades into the photo. */
  horizon: THREE.Color;
  /** Unit vector towards the brightest point of the sky (the sun). */
  sunDir: THREE.Vector3;
}

/** Load the equirectangular sky/horizon photo. Rejects if the file is missing. */
export function loadPanorama(url = PANORAMA_URL): Promise<PanoramaInfo> {
  return new Promise((resolve, reject) => {
    new THREE.TextureLoader().load(
      url,
      (texture) => {
        texture.mapping = THREE.EquirectangularReflectionMapping;
        texture.colorSpace = THREE.SRGBColorSpace;
        resolve({ texture, ...analysePanorama(texture.image as CanvasImageSource) });
      },
      undefined,
      reject,
    );
  });
}

function analysePanorama(image: CanvasImageSource): { horizon: THREE.Color; sunDir: THREE.Vector3 } {
  const w = 256;
  const h = 128;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  ctx.drawImage(image, 0, 0, w, h);
  const px = ctx.getImageData(0, 0, w, h).data;

  // Horizon band: a few rows just below the middle of the image.
  let r = 0, g = 0, b = 0, n = 0;
  for (let y = Math.floor(h * 0.5); y < Math.floor(h * 0.53); y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      r += px[i];
      g += px[i + 1];
      b += px[i + 2];
      n++;
    }
  }
  const horizon = new THREE.Color().setRGB(r / n / 255, g / n / 255, b / n / 255, THREE.SRGBColorSpace);

  // Sun: brightest pixel in the upper half.
  let best = -1, bx = 0, by = 0;
  for (let y = 0; y < h / 2; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const l = px[i] + px[i + 1] + px[i + 2];
      if (l > best) {
        best = l;
        bx = x;
        by = y;
      }
    }
  }
  // Inverse of three's equirect lookup: u = atan2(z, x) / 2PI + 0.5, v = asin(y) / PI + 0.5.
  const u = (bx + 0.5) / w;
  const v = 1 - (by + 0.5) / h;
  const phi = (u - 0.5) * Math.PI * 2;
  const el = Math.max(0.25, (v - 0.5) * Math.PI); // keep the light reasonably high for readable shading
  const sunDir = new THREE.Vector3(Math.cos(phi) * Math.cos(el), Math.sin(el), Math.sin(phi) * Math.cos(el)).normalize();
  return { horizon, sunDir };
}

/**
 * A copy of a geometry with every attribute as plain 32-bit floats. Compressed (quantized) models
 * store positions and normals as small integers; baking a transform into those in place would
 * corrupt them, so convert first.
 */
export function toFloat(geometry: THREE.BufferGeometry): THREE.BufferGeometry {
  const g = geometry.clone();
  for (const name of Object.keys(g.attributes)) {
    const a = g.getAttribute(name);
    if (a.array instanceof Float32Array && !(a as THREE.InterleavedBufferAttribute).isInterleavedBufferAttribute) continue;
    const out = new Float32Array(a.count * a.itemSize);
    for (let i = 0; i < a.count; i++) {
      for (let k = 0; k < a.itemSize; k++) out[i * a.itemSize + k] = a.getComponent(i, k);
    }
    g.setAttribute(name, new THREE.BufferAttribute(out, a.itemSize));
  }
  return g;
}
