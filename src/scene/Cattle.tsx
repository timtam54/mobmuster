import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useState } from "react";
import * as THREE from "three";
import { COAT_DARK, COAT_GREY, COAT_RED, GRAZING, type Herd } from "@/src/sim/herd";
import { BREAK_ALERT, CALF } from "@/src/sim/breakaway";
import { loadBakedCattle, type BakedCattle } from "./cattle/bake";
import { CLIP_NAMES, GAIT_HYSTERESIS, GAIT_SPEEDS, IN_PLACE_PERIOD, STRIDE, type ClipName } from "./cattle/gaits";
import { createCoatMesh, markFramesDirty, setInstanceCoat, setInstanceFrame, setInstanceLife } from "./cattle/instancing";
import { CattlePlaceholder } from "./CattlePlaceholder";
import { blobShadowTexture, CATTLE_MODEL_URL } from "./models";

// Bake once per page load; later musters reuse it.
let bakedPromise: Promise<BakedCattle> | null = null;
const getBaked = () => (bakedPromise ??= loadBakedCattle(CATTLE_MODEL_URL));

/**
 * The herd as animated Brahman cattle: one instanced draw call per coat,
 * animated on the GPU from baked gaits. Each animal's gait (walk, trot,
 * canter, gallop, graze, idle) follows its speed in the sim, and its legs
 * cycle in step with how fast it's covering ground. Falls back to the
 * procedural placeholder if the model can't be loaded.
 */
export function Cattle({
  herd,
  rider,
  shadows = false,
}: {
  herd: Herd;
  /** Where the rider is now (cattle nearby turn their heads to watch). */
  rider?: () => { x: number; z: number };
  /** Cast real shadows (needs the scene's shadow-casting sun); blob shadows are kept faint as contact shade. */
  shadows?: boolean;
}) {
  const [baked, setBaked] = useState<BakedCattle | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let live = true;
    getBaked().then(
      (b) => live && setBaked(b),
      (e) => {
        console.warn("Cattle model failed to load; using placeholder cattle.", e);
        if (live) setFailed(true);
      },
    );
    return () => {
      live = false;
    };
  }, []);

  if (failed) return <CattlePlaceholder herd={herd} />;
  if (!baked) return null;
  return <AnimatedHerd herd={herd} baked={baked} rider={rider} shadows={shadows} />;
}

function AnimatedHerd({
  herd,
  baked,
  rider,
  shadows,
}: {
  herd: Herd;
  baked: BakedCattle;
  rider?: () => { x: number; z: number };
  shadows: boolean;
}) {
  const animator = useMemo(() => new HerdAnimator(herd, baked), [herd, baked]);
  useEffect(() => () => animator.dispose(), [animator]);
  useEffect(() => animator.setShadows(shadows), [animator, shadows]);
  useFrame((_, dt) => {
    const r = rider?.();
    animator.update(Math.min(dt, 0.1), r ? r.x : NaN, r ? r.z : NaN);
  });
  return <primitive object={animator.group} />;
}

/** Gait ladder by speed; graze replaces idle/walk when the sim says the animal is grazing. */
const LADDER: ClipName[] = ["idle", "walk", "trot", "canter", "gallop"];
const LADDER_SPEED = [0, GAIT_SPEEDS.walk, GAIT_SPEEDS.trot, GAIT_SPEEDS.canter, GAIT_SPEEDS.gallop];
const CLIP_INDEX = Object.fromEntries(CLIP_NAMES.map((c, i) => [c, i])) as Record<ClipName, number>;
const FADE_SECONDS = 0.3;

/** Cattle within this distance (m) of the rider turn their heads to keep an eye on them. */
const WATCH_DISTANCE = 32;
/** Most a head turns towards the rider (radians, at the poll). */
const MAX_YAW = 0.85;
/** Head lift of the tell (BREAK_ALERT): head up, facing out. */
const ALERT_LIFT = 0.35;
const EAR_FLICK_SECONDS = 0.32;

/** Repeatable 0..1 noise per animal and channel. */
function hash(i: number, k: number): number {
  const x = Math.sin(i * 127.1 + k * 311.7) * 43758.5453;
  return x - Math.floor(x);
}

const _c = new THREE.Color();
/** sRGB multipliers on the model's three coat textures. */
function coatFor(herd: Herd, i: number): { tint: THREE.Color; pattern: number } {
  const a = hash(i, 1), b = hash(i, 2), c = hash(i, 3);
  const calf = herd.brk.ageClass[i] === CALF;
  switch (herd.coat[i]) {
    case COAT_RED: {
      // On the tan texture: Brahman reds, deep reds, a few yellow-reds and brindles.
      const g = 0.92 + 0.12 * c;
      if (a < 0.42) _c.setRGB(0.9 * g, 0.6 * g, 0.5 * g, THREE.SRGBColorSpace);
      else if (a < 0.67) _c.setRGB(0.74 * g, 0.47 * g, 0.4 * g, THREE.SRGBColorSpace);
      else if (a < 0.84) _c.setRGB(1.0 * g, 0.88 * g, 0.74 * g, THREE.SRGBColorSpace);
      else _c.setRGB(0.85 * g, 0.6 * g, 0.5 * g, THREE.SRGBColorSpace);
      const brindle = a >= 0.84 && !calf ? 2 : 0;
      return { tint: _c.clone(), pattern: brindle + (calf ? 0 : 0.35 * b) };
    }
    case COAT_DARK: {
      // On the grey-fronted texture: darker greys through to near-black.
      const g = 0.5 + 0.35 * a;
      _c.setRGB(g, g * 0.98, g * 0.96, THREE.SRGBColorSpace);
      return { tint: _c.clone(), pattern: calf ? 0.2 : 0.5 + 0.4 * b };
    }
    default: {
      // On the white texture: Brahman greys, most with darker neck, hump and shoulders.
      const g = 0.72 + 0.2 * a;
      const warm = 0.02 * (c - 0.5);
      _c.setRGB(g + warm, g, g - warm, THREE.SRGBColorSpace);
      const front = calf ? 0.1 * b : b < 0.7 ? 0.45 + 0.55 * c : 0.15 * c;
      return { tint: _c.clone(), pattern: front };
    }
  }
}

function wrapAngle(a: number): number {
  return a - Math.PI * 2 * Math.round(a / (Math.PI * 2));
}

class HerdAnimator {
  readonly group = new THREE.Group();
  private readonly meshes: THREE.InstancedMesh[];
  private readonly shadow: THREE.InstancedMesh;
  private readonly coatOf: Uint8Array;
  private readonly slot: Int32Array;
  private readonly level: Uint8Array;
  private readonly clip: Uint8Array;
  private readonly phase: Float32Array;
  private readonly fade: Float32Array;
  private readonly fromRow: Float32Array;
  // Signs of life: head turn/lift, ear flicks, tail swish.
  private readonly yaw: Float32Array;
  private readonly lift: Float32Array;
  private readonly earT: Float32Array;
  private readonly earNext: Float32Array;
  private readonly earSide: Uint8Array;
  private readonly tailPhase: Float32Array;
  private readonly tailAmp: Float32Array;
  private readonly tailBurst: Float32Array;
  private time = 0;
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly p = new THREE.Vector3();
  private readonly s = new THREE.Vector3();
  private readonly up = new THREE.Vector3(0, 1, 0);

  constructor(
    private readonly herd: Herd,
    private readonly baked: BakedCattle,
  ) {
    const n = herd.count;
    // Sim coats -> model coats by material name.
    const find = (re: RegExp, fallback: number) => {
      const i = baked.coats.findIndex((c) => re.test(c.name.toLowerCase()));
      return i >= 0 ? i : fallback;
    };
    const modelCoat: Record<number, number> = {
      [COAT_GREY]: find(/^white/, 0),
      [COAT_RED]: find(/brown/, 1 % baked.coats.length),
      [COAT_DARK]: find(/black/, 2 % baked.coats.length),
    };
    this.coatOf = new Uint8Array(n);
    this.slot = new Int32Array(n);
    const counts = baked.coats.map(() => 0);
    for (let i = 0; i < n; i++) {
      const c = modelCoat[herd.coat[i]] ?? 0;
      this.coatOf[i] = c;
      this.slot[i] = counts[c]++;
    }
    this.meshes = baked.coats.map((coat, c) => createCoatMesh(coat, counts[c]));
    for (const mesh of this.meshes) this.group.add(mesh);
    for (let i = 0; i < n; i++) {
      const { tint, pattern } = coatFor(herd, i);
      setInstanceCoat(this.meshes[this.coatOf[i]], this.slot[i], tint, pattern);
    }

    const shadowGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    const shadowMat = new THREE.MeshBasicMaterial({ map: blobShadowTexture(), transparent: true, depthWrite: false });
    this.shadow = new THREE.InstancedMesh(shadowGeo, shadowMat, n);
    this.shadow.frustumCulled = false;
    this.shadow.renderOrder = 1;
    this.group.add(this.shadow);

    this.level = new Uint8Array(n);
    this.clip = new Uint8Array(n);
    this.phase = new Float32Array(n);
    this.fade = new Float32Array(n);
    this.fromRow = new Float32Array(n);
    this.yaw = new Float32Array(n);
    this.lift = new Float32Array(n);
    this.earT = new Float32Array(n);
    this.earNext = new Float32Array(n);
    this.earSide = new Uint8Array(n);
    this.tailPhase = new Float32Array(n);
    this.tailAmp = new Float32Array(n);
    this.tailBurst = new Float32Array(n);
    // Stagger so the mob doesn't step (or flick) in unison.
    for (let i = 0; i < n; i++) {
      this.phase[i] = (Math.sin(i * 91.7) * 43758.5453) % 1 + 1;
      this.earNext[i] = 1 + 8 * hash(i, 4);
      this.tailPhase[i] = 6.28 * hash(i, 5);
      this.tailBurst[i] = -10 * hash(i, 6);
    }
  }

  /** Real shadows on: the blob under each animal stays only as faint contact shade. */
  setShadows(on: boolean) {
    for (const mesh of this.meshes) mesh.castShadow = on;
    (this.shadow.material as THREE.MeshBasicMaterial).opacity = on ? 0.45 : 1;
  }

  update(dt: number, riderX: number, riderZ: number) {
    const { herd, baked, m, q, p, s, up } = this;
    const frames = baked.frames;
    this.time += dt;
    const hasRider = Number.isFinite(riderX);
    const kHead = 1 - Math.exp(-dt * 3);
    const kLift = 1 - Math.exp(-dt * 2.5);
    for (let i = 0; i < herd.count; i++) {
      const sp = herd.speed[i];
      const alert = herd.brk.state[i] === BREAK_ALERT;

      // Gait with hysteresis.
      let lv = this.level[i];
      while (lv < LADDER.length - 1 && sp > LADDER_SPEED[lv + 1] + GAIT_HYSTERESIS) lv++;
      while (lv > 0 && sp < LADDER_SPEED[lv] - GAIT_HYSTERESIS) lv--;
      this.level[i] = lv;
      let clipName = LADDER[lv];
      // The tell: it stops grazing and stands with its head up.
      if (herd.state[i] === GRAZING && lv <= 1 && !alert) clipName = "graze";
      const clip = CLIP_INDEX[clipName];

      // Legs cycle with ground covered; on-the-spot clips at their own pace.
      const stride = STRIDE[clipName];
      this.phase[i] = (this.phase[i] + (stride > 0 ? (dt * Math.max(sp, 0.4)) / stride : dt / (IN_PLACE_PERIOD[clipName] ?? 4))) % 1;

      const f = this.phase[i] * frames;
      const a = Math.floor(f) % frames;
      const rowA = baked.clipRow[clipName] + a;
      const rowB = baked.clipRow[clipName] + ((a + 1) % frames);

      if (clip !== this.clip[i]) {
        // Cross-fade from wherever the old gait was.
        this.fromRow[i] = baked.clipRow[CLIP_NAMES[this.clip[i]]] + a;
        this.fade[i] = 1;
        this.clip[i] = clip;
      }
      const mesh = this.meshes[this.coatOf[i]];
      const slot = this.slot[i];
      if (this.fade[i] > 0) {
        this.fade[i] = Math.max(0, this.fade[i] - dt / FADE_SECONDS);
        setInstanceFrame(mesh, slot, this.fromRow[i], rowA, 1 - this.fade[i]);
      } else {
        setInstanceFrame(mesh, slot, rowA, rowB, f - Math.floor(f));
      }

      // Head: watch a nearby rider, look about when left alone; the tell lifts it high.
      const agit = Math.min(1, herd.agitation[i]);
      const grazing = clipName === "graze";
      let targetYaw = 0;
      let targetLift = grazing ? 0 : 0.12 * agit;
      let watching = 0;
      if (hasRider) {
        const dx = riderX - herd.x[i];
        const dz = riderZ - herd.z[i];
        const d = Math.hypot(dx, dz);
        const rel = wrapAngle(Math.atan2(dx, dz) - herd.heading[i]);
        if (d < WATCH_DISTANCE && Math.abs(rel) < 2.4 && sp < 3) {
          watching = (1 - d / WATCH_DISTANCE) * (sp < 1.5 ? 1 : 0.5);
          targetYaw = THREE.MathUtils.clamp(rel, -MAX_YAW, MAX_YAW) * Math.min(1, watching * 1.6);
          // A grazing beast lifts its head a little to look at a close rider.
          if (grazing) targetLift = 0.45 * Math.max(0, watching - 0.4);
        }
        if (alert) {
          targetLift = ALERT_LIFT;
          // Faces out, with half an eye back on the rider.
          targetYaw = THREE.MathUtils.clamp(rel, -0.35, 0.35);
        }
      }
      if (!watching && !alert && sp < 1) {
        // Idle look-about.
        targetYaw = 0.35 * Math.sin(this.time * 0.21 + i * 1.7) * Math.sin(this.time * 0.13 + i * 0.6);
      }
      if (grazing) targetYaw = THREE.MathUtils.clamp(targetYaw, -0.35, 0.35);
      if (sp > GAIT_SPEEDS.trot) targetYaw *= 0.4;
      this.yaw[i] += (targetYaw - this.yaw[i]) * kHead;
      this.lift[i] += (targetLift - this.lift[i]) * kLift;

      // Ears: an occasional flick; pricked a little on the tell.
      let earL = alert ? 0.22 : 0;
      let earR = earL;
      if (this.earT[i] > 0) {
        this.earT[i] -= dt;
        const e = 0.6 * Math.sin(Math.PI * Math.max(0, this.earT[i] / EAR_FLICK_SECONDS));
        if (this.earSide[i]) earR += e;
        else earL += e;
      } else if ((this.earNext[i] -= dt) <= 0) {
        this.earT[i] = EAR_FLICK_SECONDS;
        this.earSide[i] = Math.random() < 0.5 ? 1 : 0;
        this.earNext[i] = 1.5 + Math.random() * (alert || agit > 0.3 ? 2 : 8);
      }

      // Tail: lazy sway, bursts of fly-swatting when standing, livelier on the move and when stirred up.
      this.tailBurst[i] -= dt;
      if (this.tailBurst[i] < -8 - 10 * hash(i, 7)) this.tailBurst[i] = 1.5 + 2.5 * Math.random();
      const swatting = this.tailBurst[i] > 0 && sp < 1.5;
      const ampTarget = swatting ? 1 : 0.15 + 0.2 * Math.min(lv, 2) + 0.4 * agit;
      this.tailAmp[i] += (ampTarget - this.tailAmp[i]) * (1 - Math.exp(-dt * 2));
      this.tailPhase[i] += dt * (swatting ? 5.5 : 2 + lv);
      const tail = this.tailAmp[i] * Math.sin(this.tailPhase[i]);
      setInstanceLife(mesh, slot, this.yaw[i], this.lift[i], earL, earR, tail);

      const size = herd.size[i];
      q.setFromAxisAngle(up, herd.heading[i]);
      m.compose(p.set(herd.x[i], 0, herd.z[i]), q, s.setScalar(size));
      mesh.setMatrixAt(slot, m);

      m.compose(p.set(herd.x[i], 0.03, herd.z[i]), q, s.set(1.3 * size, 1, 2.5 * size));
      this.shadow.setMatrixAt(i, m);
    }
    for (const mesh of this.meshes) markFramesDirty(mesh);
    this.shadow.instanceMatrix.needsUpdate = true;
  }

  dispose() {
    for (const mesh of this.meshes) mesh.geometry.dispose();
    this.shadow.geometry.dispose();
    (this.shadow.material as THREE.Material).dispose();
  }
}
