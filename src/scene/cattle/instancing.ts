import * as THREE from "three";
import type { CattleCoat } from "./bake";

/**
 * Instanced mesh for one coat, with per-instance attributes:
 *  - aAnim (rowA, rowB, blend, tail swing): the baked animation frame;
 *  - aLook (head yaw, head lift, left ear, right ear), radians;
 *  - aCoat (tint rgb, pattern): see animatedMaterial in bake.ts. Defaults to the plain coat.
 */
export function createCoatMesh(coat: CattleCoat, count: number): THREE.InstancedMesh {
  const n = Math.max(1, count);
  const geometry = coat.geometry.clone();
  const anim = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4);
  anim.setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute("aAnim", anim);
  const look = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4);
  look.setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute("aLook", look);
  const tint = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) tint.set([1, 1, 1, 0], i * 4);
  geometry.setAttribute("aCoat", new THREE.InstancedBufferAttribute(tint, 4));
  const mesh = new THREE.InstancedMesh(geometry, coat.material, n);
  mesh.customDepthMaterial = coat.depthMaterial;
  mesh.count = count;
  mesh.frustumCulled = false;
  return mesh;
}

/** Show frame rowA blended towards rowB by t (texture rows in the coat's bone texture). */
export function setInstanceFrame(mesh: THREE.InstancedMesh, i: number, rowA: number, rowB: number, t: number) {
  const a = mesh.geometry.attributes.aAnim as THREE.InstancedBufferAttribute;
  a.setXYZ(i, rowA, rowB, t);
}

/** Head turn and lift, ear flicks (radians) and tail swing (-1..1) for one animal. */
export function setInstanceLife(mesh: THREE.InstancedMesh, i: number, yaw: number, lift: number, earL: number, earR: number, tail: number) {
  (mesh.geometry.attributes.aLook as THREE.InstancedBufferAttribute).setXYZW(i, yaw, lift, earL, earR);
  (mesh.geometry.attributes.aAnim as THREE.InstancedBufferAttribute).setW(i, tail);
}

/** Coat tint (linear rgb multiplier) and pattern for one animal; set once. */
export function setInstanceCoat(mesh: THREE.InstancedMesh, i: number, tint: THREE.Color, pattern: number) {
  const a = mesh.geometry.attributes.aCoat as THREE.InstancedBufferAttribute;
  a.setXYZW(i, tint.r, tint.g, tint.b, pattern);
  a.needsUpdate = true;
}

export function markFramesDirty(mesh: THREE.InstancedMesh) {
  (mesh.geometry.attributes.aAnim as THREE.InstancedBufferAttribute).needsUpdate = true;
  (mesh.geometry.attributes.aLook as THREE.InstancedBufferAttribute).needsUpdate = true;
  mesh.instanceMatrix.needsUpdate = true;
}
