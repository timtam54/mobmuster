import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { CLIP_NAMES, poseGait, poseGraze, poseIdle, resetPose, type ClipName, type RigBones } from "./gaits";

export const FRAMES_PER_CLIP = 32;
/** Nose-to-tail length of an adult after normalisation, metres. */
export const TARGET_LENGTH = 2.2;

export interface CattleCoat {
  name: string;
  geometry: THREE.BufferGeometry;
  material: THREE.MeshStandardMaterial;
  /** Depth material with the same baked skinning, so the animated herd can cast real shadows. */
  depthMaterial: THREE.MeshDepthMaterial;
  /**
   * One row per baked frame; each bone is 4 RGBA texels (a column-major 4x4 matrix),
   * followed by two pivot texels (neck base, skull) used for head turns and ear flicks.
   */
  boneTexture: THREE.DataTexture;
  boneCount: number;
}

export interface BakedCattle {
  coats: CattleCoat[];
  frames: number;
  /** First texture row of each clip. */
  clipRow: Record<ClipName, number>;
}

/**
 * Load the cattle model and bake every gait into bone-matrix textures, so the
 * whole herd can be drawn as instanced meshes that animate on the GPU (one
 * draw call per coat) instead of 130 separately skinned meshes.
 */
export async function loadBakedCattle(url: string): Promise<BakedCattle> {
  const gltf = await new GLTFLoader().loadAsync(url);
  const scene = gltf.scene;
  scene.updateMatrixWorld(true);

  const meshes: THREE.SkinnedMesh[] = [];
  scene.traverse((o) => {
    if ((o as THREE.SkinnedMesh).isSkinnedMesh) meshes.push(o as THREE.SkinnedMesh);
  });
  if (meshes.length === 0) throw new Error("cattle model has no skinned meshes");

  // Rest pose of every bone, so procedural poses start from a clean slate.
  const restTRS = new Map<THREE.Object3D, { p: THREE.Vector3; q: THREE.Quaternion; s: THREE.Vector3 }>();
  scene.traverse((o) => restTRS.set(o, { p: o.position.clone(), q: o.quaternion.clone(), s: o.scale.clone() }));
  const restoreAll = () => {
    for (const [o, r] of restTRS) {
      o.position.copy(r.p);
      o.quaternion.copy(r.q);
      o.scale.copy(r.s);
    }
  };

  const mixer = new THREE.AnimationMixer(scene);
  const walkClip = gltf.animations[0];
  const walkAction = walkClip ? mixer.clipAction(walkClip) : null;

  const clipRow = Object.fromEntries(CLIP_NAMES.map((c, i) => [c, i * FRAMES_PER_CLIP])) as Record<ClipName, number>;
  const coats: CattleCoat[] = [];

  for (const mesh of meshes) {
    const bones = mesh.skeleton.bones;
    // three.js strips "." from node names on load and the export appends "_<n>",
    // so "upper_arm.L_21" arrives as "upper_armL_21"; look bones up by that key.
    const byKey = new Map(bones.map((b) => [boneKey(b.name), b]));
    const byName = { get: (n: string) => byKey.get(boneKey(n)) };
    restoreAll();
    scene.updateMatrixWorld(true);
    const rig: RigBones = { get: (n) => byName.get(n), rest: bindPose(mesh) };
    const N = normalisation(mesh, byName);
    const hipsBone = byName.get("spine.001") ?? bones[0];
    const restHips = new THREE.Vector3().setFromMatrixPosition(hipsBone.matrixWorld).applyMatrix4(N);

    // How many stride cycles the walk clip contains, so one cycle can be baked.
    let walkPeriod = walkClip ? walkClip.duration : 1;
    if (walkAction && walkClip) {
      walkAction.play();
      walkPeriod = walkClip.duration / detectCycles(scene, mixer, walkClip.duration, byName.get("forefoot.L") ?? bones[0], N);
    }

    const rows = CLIP_NAMES.length * FRAMES_PER_CLIP;
    // Two extra texels per row: where the neck base and the skull are in that frame.
    const pivotCol = bones.length * 4;
    const pivotBones = [byName.get("neck.001") ?? hipsBone, byName.get("skull") ?? byName.get("head") ?? hipsBone];
    const width = pivotCol + pivotBones.length;
    const data = new Float32Array(width * rows * 4);
    const m = new THREE.Matrix4();
    const correction = new THREE.Matrix4();
    const hips = new THREE.Vector3();
    const toModel = new THREE.Matrix4().multiplyMatrices(N, mesh.matrixWorld).multiply(mesh.bindMatrixInverse);

    for (const clip of CLIP_NAMES) {
      for (let f = 0; f < FRAMES_PER_CLIP; f++) {
        const p = f / FRAMES_PER_CLIP;
        restoreAll();
        let bob = 0;
        if (clip === "walk" && walkAction) {
          mixer.setTime(p * walkPeriod);
        } else if (clip === "trot" || clip === "canter" || clip === "gallop") {
          bob = poseGait(rig, clip, p);
        } else if (clip === "graze") {
          poseGraze(rig, p);
        } else {
          poseIdle(rig, p);
        }
        scene.updateMatrixWorld(true);

        // Keep the animal on the spot (the sim moves it) and add the gait's bob.
        hips.setFromMatrixPosition(hipsBone.matrixWorld).applyMatrix4(N);
        correction.makeTranslation(restHips.x - hips.x, bob, restHips.z - hips.z);

        const row = clipRow[clip] + f;
        for (let k = 0; k < bones.length; k++) {
          m.multiplyMatrices(bones[k].matrixWorld, mesh.skeleton.boneInverses[k]).premultiply(toModel).premultiply(correction);
          m.multiply(mesh.bindMatrix);
          data.set(m.elements, (row * width + k * 4) * 4);
        }
        pivotBones.forEach((b, j) => {
          hips.setFromMatrixPosition(b.matrixWorld).applyMatrix4(N).applyMatrix4(correction);
          data.set([hips.x, hips.y, hips.z, 1], (row * width + pivotCol + j) * 4);
        });
      }
    }
    restoreAll();
    resetPose(rig);

    const boneTexture = new THREE.DataTexture(data, width, rows, THREE.RGBAFormat, THREE.FloatType);
    boneTexture.minFilter = boneTexture.magFilter = THREE.NearestFilter;
    boneTexture.needsUpdate = true;

    const geometry = withRigAttributes(mesh, data, width, clipRow.idle, hipsBone);
    const src = mesh.material as THREE.MeshStandardMaterial;
    const shader = { bones: boneTexture, pivotCol };
    coats.push({
      name: src.name || mesh.name,
      geometry,
      material: animatedMaterial(src, shader),
      depthMaterial: animatedDepthMaterial(shader),
      boneTexture,
      boneCount: bones.length,
    });
  }
  mixer.stopAllAction();

  return { coats, frames: FRAMES_PER_CLIP, clipRow };
}

/**
 * Matrix taking this cow from file space to "model space": facing +z,
 * standing on y = 0, centred, TARGET_LENGTH long.
 */
/**
 * Each bone's local rotation in the skeleton's bind pose (the neutral pose the
 * mesh was modelled in). The file's default node pose is a frame of the walk,
 * so procedural poses start from this instead.
 */
function bindPose(mesh: THREE.SkinnedMesh): Map<THREE.Bone, THREE.Quaternion> {
  const { bones, boneInverses } = mesh.skeleton;
  const world = new Map<THREE.Object3D, THREE.Matrix4>();
  bones.forEach((b, k) => world.set(b, mesh.bindMatrix.clone().multiply(boneInverses[k].clone().invert())));
  const rest = new Map<THREE.Bone, THREE.Quaternion>();
  const local = new THREE.Matrix4();
  const p = new THREE.Vector3();
  const sc = new THREE.Vector3();
  for (const b of bones) {
    const parentWorld = world.get(b.parent!) ?? b.parent!.matrixWorld;
    local.copy(parentWorld).invert().multiply(world.get(b)!);
    const q = new THREE.Quaternion();
    local.decompose(p, q, sc);
    rest.set(b, q);
  }
  return rest;
}

function boneKey(name: string): string {
  return name.replace(/_\d+$/, "").replace(/\./g, "");
}

function normalisation(mesh: THREE.SkinnedMesh, byName: { get(n: string): THREE.Bone | undefined }): THREE.Matrix4 {
  const head = byName.get("head");
  const rear = byName.get("spine.001");
  const hp = new THREE.Vector3();
  const rp = new THREE.Vector3();
  if (head) hp.setFromMatrixPosition(head.matrixWorld);
  if (rear) rp.setFromMatrixPosition(rear.matrixWorld);
  const angle = Math.atan2(hp.x - rp.x, hp.z - rp.z);
  const rot = new THREE.Matrix4().makeRotationY(-angle);

  // Skinned rest-pose bounds, after facing +z.
  const box = new THREE.Box3();
  const v = new THREE.Vector3();
  const pos = mesh.geometry.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    mesh.applyBoneTransform(i, v);
    v.applyMatrix4(mesh.matrixWorld).applyMatrix4(rot);
    box.expandByPoint(v);
  }
  const size = box.getSize(new THREE.Vector3());
  const s = TARGET_LENGTH / size.z;
  const centre = box.getCenter(new THREE.Vector3());
  return new THREE.Matrix4()
    .makeScale(s, s, s)
    .multiply(new THREE.Matrix4().makeTranslation(-centre.x, -box.min.y, -centre.z))
    .multiply(rot);
}

/** Count stride cycles in the walk clip from the swing of one front foot. */
function detectCycles(scene: THREE.Object3D, mixer: THREE.AnimationMixer, duration: number, foot: THREE.Object3D, N: THREE.Matrix4): number {
  const samples = 240;
  const zs: number[] = [];
  const v = new THREE.Vector3();
  for (let i = 0; i < samples; i++) {
    mixer.setTime((i / samples) * duration);
    scene.updateMatrixWorld(true);
    zs.push(v.setFromMatrixPosition(foot.matrixWorld).applyMatrix4(N).y);
  }
  const mean = zs.reduce((a, b) => a + b, 0) / samples;
  // Autocorrelation at a lag of one cycle, for 1..8 cycles in the clip. A clip
  // with n cycles also repeats at n/2, n/3...; take the most cycles that still
  // fit nearly as well as the best fit.
  const scores: number[] = [];
  for (let cycles = 1; cycles <= 8; cycles++) {
    const lag = Math.round(samples / cycles);
    let score = 0;
    for (let i = 0; i < samples; i++) score += (zs[i] - mean) * (zs[(i + lag) % samples] - mean);
    scores.push(score);
  }
  const top = Math.max(...scores);
  let best = 1;
  scores.forEach((s, i) => {
    if (s >= top * 0.85) best = i + 1;
  });
  return best;
}

/** How much of a head turn each bone carries: none at the withers, all of it from the head on. */
const HEAD_CHAIN: Record<string, number> = { spine006: 0.1, neck001: 0.3, neck002: 0.55, neck003: 0.75, neck004: 0.9 };

/**
 * The coat geometry plus what the shader needs for small signs of life:
 *  - aRest: each vertex's position standing square (model space), for coat patterns;
 *  - aRig: (tail 0..1 root to tip, head-turn share, left-ear share, right-ear share).
 * The model has no tail, so a simple one (with a dark switch) is added, skinned to the rump.
 */
function withRigAttributes(
  mesh: THREE.SkinnedMesh,
  data: Float32Array,
  width: number,
  row: number,
  tailBone: THREE.Bone,
): THREE.BufferGeometry {
  const src = mesh.geometry;
  const bones = mesh.skeleton.bones;
  const headBone = bones.find((b) => boneKey(b.name) === "head");
  const under = (b: THREE.Object3D, anc: THREE.Object3D | undefined) => {
    for (let o: THREE.Object3D | null = b; o; o = o.parent) if (o === anc) return true;
    return false;
  };
  const headW = bones.map((b) => (under(b, headBone) ? 1 : (HEAD_CHAIN[boneKey(b.name)] ?? 0)));
  const earL = bones.map((b) => (/^skullL/.test(boneKey(b.name)) ? 1 : 0));
  const earR = bones.map((b) => (/^skullR/.test(boneKey(b.name)) ? 1 : 0));
  const mats = bones.map((_, k) => new THREE.Matrix4().fromArray(data, (row * width + k * 4) * 4));

  const pos = src.attributes.position;
  const nrm = src.attributes.normal;
  const uv = src.attributes.uv;
  const si = src.attributes.skinIndex;
  const sw = src.attributes.skinWeight;
  const n = pos.count;

  // Body: rest positions and rig shares, skinned on the CPU from the standing (idle) frame.
  const rest = new Float32Array(n * 3);
  const rig = new Float32Array(n * 4);
  const v = new THREE.Vector3();
  const t = new THREE.Vector3();
  const acc = new THREE.Vector3();
  for (let i = 0; i < n; i++) {
    v.fromBufferAttribute(pos, i);
    acc.set(0, 0, 0);
    let h = 0, el = 0, er = 0;
    for (let c = 0; c < 4; c++) {
      const w = sw.getComponent(i, c);
      if (w === 0) continue;
      const k = si.getComponent(i, c);
      acc.addScaledVector(t.copy(v).applyMatrix4(mats[k]), w);
      h += w * headW[k];
      el += w * earL[k];
      er += w * earR[k];
    }
    rest.set([acc.x, acc.y, acc.z], i * 3);
    rig.set([0, h, el, er], i * 4);
  }

  // Tail: from the top of the rump, arching back and hanging to below the hocks.
  let zMin = Infinity;
  for (let i = 0; i < n; i++) zMin = Math.min(zMin, rest[i * 3 + 2]);
  let top = -Infinity, topZ = zMin;
  for (let i = 0; i < n; i++) {
    const x = rest[i * 3], y = rest[i * 3 + 1], z = rest[i * 3 + 2];
    if (Math.abs(x) < 0.05 && z < zMin + 0.15 && y > top) {
      top = y;
      topZ = z;
    }
  }
  const p0 = new THREE.Vector3(0, top - 0.05, topZ);
  const p1 = new THREE.Vector3(0, top - 0.14, zMin - 0.06);
  const p2 = new THREE.Vector3(0, 0.3, zMin - 0.045);
  // The tail takes its colour from the coat at the tail head.
  let bestUv = 0, bestD = Infinity;
  for (let i = 0; i < n; i++) {
    const d = (rest[i * 3] - p0.x) ** 2 + (rest[i * 3 + 1] - p0.y) ** 2 + (rest[i * 3 + 2] - p0.z) ** 2;
    if (d < bestD) {
      bestD = d;
      bestUv = i;
    }
  }
  const RINGS = 14;
  const SIDES = 6;
  const tailPos: number[] = [];
  const tailNrm: number[] = [];
  const tailT: number[] = [];
  const tailIdx: number[] = [];
  const side = new THREE.Vector3(1, 0, 0);
  const tan = new THREE.Vector3();
  const bin = new THREE.Vector3();
  const c = new THREE.Vector3();
  for (let r = 0; r < RINGS; r++) {
    const s = r / (RINGS - 1);
    // Quadratic curve p0 -> p1 -> p2 and its tangent.
    c.set(0, 0, 0).addScaledVector(p0, (1 - s) ** 2).addScaledVector(p1, 2 * (1 - s) * s).addScaledVector(p2, s * s);
    tan.copy(p1).sub(p0).multiplyScalar(2 * (1 - s)).addScaledVector(t.copy(p2).sub(p1), 2 * s).normalize();
    bin.crossVectors(tan, side).normalize();
    const sw2 = (s - 0.66) / 0.34;
    const radius = s < 0.66 ? THREE.MathUtils.lerp(0.04, 0.016, s / 0.66) : 0.016 + 0.032 * Math.sin(Math.PI * Math.min(1, sw2) ** 0.8) * (1 - 0.4 * sw2);
    for (let k = 0; k < SIDES; k++) {
      const a = (k / SIDES) * Math.PI * 2;
      const nx = side.x * Math.cos(a) + bin.x * Math.sin(a);
      const ny = side.y * Math.cos(a) + bin.y * Math.sin(a);
      const nz = side.z * Math.cos(a) + bin.z * Math.sin(a);
      tailPos.push(c.x + nx * radius, c.y + ny * radius, c.z + nz * radius);
      tailNrm.push(nx, ny, nz);
      tailT.push(s);
    }
  }
  // Tip cap.
  tailPos.push(p2.x + tan.x * 0.03, p2.y + tan.y * 0.03, p2.z + tan.z * 0.03);
  tailNrm.push(tan.x, tan.y, tan.z);
  tailT.push(1);
  for (let r = 0; r < RINGS - 1; r++) {
    for (let k = 0; k < SIDES; k++) {
      const a = r * SIDES + k;
      const b = r * SIDES + ((k + 1) % SIDES);
      // Wound so faces point outwards (FrontSide).
      tailIdx.push(a, b, a + SIDES, b, b + SIDES, a + SIDES);
    }
  }
  const tip = RINGS * SIDES;
  for (let k = 0; k < SIDES; k++) tailIdx.push((RINGS - 1) * SIDES + k, (RINGS - 1) * SIDES + ((k + 1) % SIDES), tip);

  // Merge body and tail. The tail is skinned wholly to the rump bone, so convert it to mesh space.
  const tn = tailT.length;
  const total = n + tn;
  const outPos = new Float32Array(total * 3);
  const outNrm = new Float32Array(total * 3);
  const outUv = new Float32Array(total * 2);
  const outSi = new Uint16Array(total * 4);
  const outSw = new Float32Array(total * 4);
  const outRest = new Float32Array(total * 3);
  const outRig = new Float32Array(total * 4);
  for (let i = 0; i < n; i++) {
    outPos.set([pos.getX(i), pos.getY(i), pos.getZ(i)], i * 3);
    outNrm.set([nrm.getX(i), nrm.getY(i), nrm.getZ(i)], i * 3);
    outUv.set([uv.getX(i), uv.getY(i)], i * 2);
    for (let k = 0; k < 4; k++) {
      outSi[i * 4 + k] = si.getComponent(i, k);
      outSw[i * 4 + k] = sw.getComponent(i, k);
    }
  }
  outRest.set(rest);
  outRig.set(rig);
  const tailK = Math.max(0, bones.indexOf(tailBone));
  const inv = mats[tailK].clone().invert();
  const nm = new THREE.Matrix3().setFromMatrix4(inv);
  const tu = uv.getX(bestUv), tv = uv.getY(bestUv);
  for (let j = 0; j < tn; j++) {
    const i = n + j;
    v.fromArray(tailPos, j * 3);
    outRest.set([v.x, v.y, v.z], i * 3);
    v.applyMatrix4(inv);
    outPos.set([v.x, v.y, v.z], i * 3);
    v.fromArray(tailNrm, j * 3).applyMatrix3(nm).normalize();
    outNrm.set([v.x, v.y, v.z], i * 3);
    outUv.set([tu, tv], i * 2);
    outSi[i * 4] = tailK;
    outSw[i * 4] = 1;
    outRig[i * 4] = tailT[j];
  }
  const srcIndex = src.index;
  const bodyIdx = srcIndex ? Array.from(srcIndex.array as ArrayLike<number>) : Array.from({ length: n }, (_, i) => i);
  const index = new Uint32Array(bodyIdx.length + tailIdx.length);
  index.set(bodyIdx);
  for (let k = 0; k < tailIdx.length; k++) index[bodyIdx.length + k] = tailIdx[k] + n;

  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(outPos, 3));
  g.setAttribute("normal", new THREE.BufferAttribute(outNrm, 3));
  g.setAttribute("uv", new THREE.BufferAttribute(outUv, 2));
  g.setAttribute("skinIndex", new THREE.BufferAttribute(outSi, 4));
  g.setAttribute("skinWeight", new THREE.BufferAttribute(outSw, 4));
  g.setAttribute("aRest", new THREE.BufferAttribute(outRest, 3));
  g.setAttribute("aRig", new THREE.BufferAttribute(outRig, 4));
  g.setIndex(new THREE.BufferAttribute(index, 1));
  return g;
}

interface CattleShader {
  bones: THREE.DataTexture;
  pivotCol: number;
}

/**
 * GPU skinning from the baked bone texture, then the per-animal touches:
 * ear flicks (about the skull), head lift and turn (about the neck base) and
 * the tail swish. Each instance picks its frame with aAnim (rowA, rowB, blend,
 * tail swing) and its head/ears with aLook (yaw, lift, left ear, right ear).
 */
const POSE_GLSL = /* glsl */ `
  attribute vec4 skinIndex;
  attribute vec4 skinWeight;
  attribute vec4 aAnim;
  attribute vec4 aLook;
  attribute vec4 aRig;
  uniform highp sampler2D uBones;
  uniform float uPivotCol;
  mat4 animBone(float row, float bone) {
    int x = int(bone) * 4;
    int y = int(row);
    return mat4(
      texelFetch(uBones, ivec2(x, y), 0),
      texelFetch(uBones, ivec2(x + 1, y), 0),
      texelFetch(uBones, ivec2(x + 2, y), 0),
      texelFetch(uBones, ivec2(x + 3, y), 0));
  }
  mat4 animSkin(float row) {
    return skinWeight.x * animBone(row, skinIndex.x)
         + skinWeight.y * animBone(row, skinIndex.y)
         + skinWeight.z * animBone(row, skinIndex.z)
         + skinWeight.w * animBone(row, skinIndex.w);
  }
  vec3 animPivot(float which) {
    ivec2 a = ivec2(int(uPivotCol + which), int(aAnim.x));
    ivec2 b = ivec2(int(uPivotCol + which), int(aAnim.y));
    return mix(texelFetch(uBones, a, 0).xyz, texelFetch(uBones, b, 0).xyz, aAnim.z);
  }
  vec3 rotAxis(vec3 v, vec3 k, float a) {
    float c = cos(a), s = sin(a);
    return v * c + cross(k, v) * s + k * dot(k, v) * (1.0 - c);
  }
  void cattlePose(out vec3 p, inout vec3 n) {
    mat4 skinM = animSkin(aAnim.x) * (1.0 - aAnim.z) + animSkin(aAnim.y) * aAnim.z;
    p = (skinM * vec4(position, 1.0)).xyz;
    n = normalize(mat3(skinM) * n);
    // Ear flick: the ear swings up about the skull.
    float ear = aRig.z * aLook.z + aRig.w * aLook.w;
    if (ear > 0.001) {
      vec3 piv = animPivot(1.0);
      vec3 d = p - piv;
      vec3 k = cross(d, vec3(0.0, 1.0, 0.0));
      float kl = length(k);
      if (kl > 1e-4) {
        k /= kl;
        p = piv + rotAxis(d, k, ear);
        n = rotAxis(n, k, ear);
      }
    }
    // Head: lift (about the body's side axis) then turn (about vertical), bending along the neck.
    if (aRig.y > 0.001 && (aLook.x != 0.0 || aLook.y != 0.0)) {
      vec3 piv = animPivot(0.0);
      float lift = -aLook.y * aRig.y;
      float yaw = aLook.x * aRig.y;
      vec3 d = rotAxis(p - piv, vec3(1.0, 0.0, 0.0), lift);
      n = rotAxis(n, vec3(1.0, 0.0, 0.0), lift);
      d = rotAxis(d, vec3(0.0, 1.0, 0.0), yaw);
      n = rotAxis(n, vec3(0.0, 1.0, 0.0), yaw);
      p = piv + d;
    }
    // Tail swish: the tip swings most.
    if (aRig.x > 0.0) {
      float t = aRig.x;
      p.x += aAnim.w * t * t * 0.32;
      p.z -= abs(aAnim.w) * t * t * 0.05;
    }
  }
`;

/**
 * Standard PBR material plus the baked skinning, with each animal's coat
 * varied by aCoat: (tint rgb, pattern). Pattern 0..1 darkens the neck, hump
 * and shoulders (as on grey Brahman bulls); adding 2 also brindles the coat.
 */
function animatedMaterial(src: THREE.MeshStandardMaterial, shaderInfo: CattleShader): THREE.MeshStandardMaterial {
  const mat = src.clone();
  mat.side = THREE.FrontSide;
  // The model's materials say "fully metallic" (no metal map); hide is not metal.
  mat.metalness = 0;
  mat.metalnessMap = null;
  mat.roughness = 0.88;
  mat.customProgramCacheKey = () => "baked-cattle-v2";
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uBones = { value: shaderInfo.bones };
    shader.uniforms.uPivotCol = { value: shaderInfo.pivotCol };
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
        ${POSE_GLSL}
        attribute vec3 aRest;
        attribute vec4 aCoat;
        varying vec3 vRest;
        varying vec4 vCoat;
        varying float vTail;`,
      )
      .replace(
        "#include <beginnormal_vertex>",
        `vec3 objectNormal = normal;
        vec3 cattleP;
        cattlePose(cattleP, objectNormal);
        #ifdef USE_TANGENT
          vec3 objectTangent = vec3(tangent.xyz);
        #endif`,
      )
      .replace(
        "#include <begin_vertex>",
        `vec3 transformed = cattleP;
        vRest = aRest;
        vCoat = aCoat;
        vTail = aRig.x;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        varying vec3 vRest;
        varying vec4 vCoat;
        varying float vTail;`,
      )
      .replace(
        "#include <map_fragment>",
        `#include <map_fragment>
        {
          float brindle = step(1.5, vCoat.w);
          float darkFront = vCoat.w - 2.0 * brindle;
          // Neck, hump and shoulders (model space: +z forward, y up, metres).
          float frontMask = smoothstep(-0.3, 0.2, vRest.z) * (1.0 - smoothstep(0.85, 1.05, vRest.z)) * smoothstep(0.9, 1.3, vRest.y);
          float shade = mix(1.0, 0.32, clamp(darkFront, 0.0, 1.0) * frontMask);
          if (brindle > 0.5) {
            float s = vRest.z * 14.0 + sin(vRest.y * 5.0 + vRest.x * 3.0) * 1.6 + sin(vRest.z * 3.7 + vRest.y * 9.0) * 0.9 + sin(vRest.z * 31.0 + vRest.y * 7.0) * 0.5;
            float stripe = smoothstep(0.4, 0.8, sin(s) * 0.5 + 0.5);
            shade *= mix(1.0, 0.58, stripe * smoothstep(0.3, 0.6, vRest.y));
          }
          // Red dust on the lower legs.
          float legs = 1.0 - smoothstep(0.12, 0.5, vRest.y);
          diffuseColor.rgb *= vCoat.rgb * shade * mix(vec3(1.0), vec3(0.8, 0.64, 0.52), legs * 0.8);
          // Dark switch at the end of the tail.
          diffuseColor.rgb *= mix(1.0, 0.2, smoothstep(0.68, 0.78, vTail));
        }`,
      );
  };
  return mat;
}

/** Shadow-pass twin of animatedMaterial: same skinning, depth only. */
function animatedDepthMaterial(shaderInfo: CattleShader): THREE.MeshDepthMaterial {
  const mat = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  mat.customProgramCacheKey = () => "baked-cattle-depth";
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uBones = { value: shaderInfo.bones };
    shader.uniforms.uPivotCol = { value: shaderInfo.pivotCol };
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>\n${POSE_GLSL}`)
      .replace(
        "#include <begin_vertex>",
        `vec3 cattleN = normal;
        vec3 transformed;
        cattlePose(transformed, cattleN);`,
      );
  };
  return mat;
}
