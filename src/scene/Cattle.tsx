import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useState } from "react";
import * as THREE from "three";
import { COAT_DARK, COAT_GREY, COAT_RED, GRAZING, type Herd } from "@/src/sim/herd";
import { loadBakedCattle, type BakedCattle } from "./cattle/bake";
import { CLIP_NAMES, GAIT_HYSTERESIS, GAIT_SPEEDS, IN_PLACE_PERIOD, STRIDE, type ClipName } from "./cattle/gaits";
import { createCoatMesh, markFramesDirty, setInstanceFrame } from "./cattle/instancing";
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
export function Cattle({ herd }: { herd: Herd }) {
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
  return <AnimatedHerd herd={herd} baked={baked} />;
}

function AnimatedHerd({ herd, baked }: { herd: Herd; baked: BakedCattle }) {
  const animator = useMemo(() => new HerdAnimator(herd, baked), [herd, baked]);
  useEffect(() => () => animator.dispose(), [animator]);
  useFrame((_, dt) => animator.update(Math.min(dt, 0.1)));
  return <primitive object={animator.group} />;
}

/** Gait ladder by speed; graze replaces idle/walk when the sim says the animal is grazing. */
const LADDER: ClipName[] = ["idle", "walk", "trot", "canter", "gallop"];
const LADDER_SPEED = [0, GAIT_SPEEDS.walk, GAIT_SPEEDS.trot, GAIT_SPEEDS.canter, GAIT_SPEEDS.gallop];
const CLIP_INDEX = Object.fromEntries(CLIP_NAMES.map((c, i) => [c, i])) as Record<ClipName, number>;
const FADE_SECONDS = 0.3;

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
    // Stagger so the mob doesn't step in unison.
    for (let i = 0; i < n; i++) this.phase[i] = (Math.sin(i * 91.7) * 43758.5453) % 1 + 1;
  }

  update(dt: number) {
    const { herd, baked, m, q, p, s, up } = this;
    const frames = baked.frames;
    for (let i = 0; i < herd.count; i++) {
      const sp = herd.speed[i];

      // Gait with hysteresis.
      let lv = this.level[i];
      while (lv < LADDER.length - 1 && sp > LADDER_SPEED[lv + 1] + GAIT_HYSTERESIS) lv++;
      while (lv > 0 && sp < LADDER_SPEED[lv] - GAIT_HYSTERESIS) lv--;
      this.level[i] = lv;
      let clipName = LADDER[lv];
      if (herd.state[i] === GRAZING && lv <= 1) clipName = "graze";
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
