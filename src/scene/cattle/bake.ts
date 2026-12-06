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
  /** One row per baked frame; each bone is 4 RGBA texels (a column-major 4x4 matrix). */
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
    const width = bones.length * 4;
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
      }
    }
    restoreAll();
    resetPose(rig);

    const boneTexture = new THREE.DataTexture(data, width, rows, THREE.RGBAFormat, THREE.FloatType);
    boneTexture.minFilter = boneTexture.magFilter = THREE.NearestFilter;
    boneTexture.needsUpdate = true;

    const geometry = mesh.geometry.clone();
    for (const name of Object.keys(geometry.attributes)) {
      if (!["position", "normal", "uv", "skinIndex", "skinWeight"].includes(name)) geometry.deleteAttribute(name);
    }
    const src = mesh.material as THREE.MeshStandardMaterial;
    coats.push({
      name: src.name || mesh.name,
      geometry,
      material: animatedMaterial(src, boneTexture),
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

/**
 * Standard PBR material plus GPU skinning from the baked bone texture. Each
 * instance picks its frame with the aAnim attribute: (rowA, rowB, blend).
 */
function animatedMaterial(src: THREE.MeshStandardMaterial, bones: THREE.DataTexture): THREE.MeshStandardMaterial {
  const mat = src.clone();
  mat.side = THREE.FrontSide;
  mat.customProgramCacheKey = () => "baked-cattle";
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uBones = { value: bones };
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
        attribute vec4 skinIndex;
        attribute vec4 skinWeight;
        attribute vec3 aAnim;
        uniform highp sampler2D uBones;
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
        }`,
      )
      .replace(
        "#include <beginnormal_vertex>",
        `mat4 skinM = animSkin(aAnim.x) * (1.0 - aAnim.z) + animSkin(aAnim.y) * aAnim.z;
        vec3 objectNormal = normalize(mat3(skinM) * normal);
        #ifdef USE_TANGENT
          vec3 objectTangent = vec3(tangent.xyz);
        #endif`,
      )
      .replace("#include <begin_vertex>", `vec3 transformed = (skinM * vec4(position, 1.0)).xyz;`);
  };
  return mat;
}
