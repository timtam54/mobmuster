import * as THREE from "three";
import type { CattleCoat } from "./bake";

/** Instanced mesh for one coat, with a per-instance animation frame attribute. */
export function createCoatMesh(coat: CattleCoat, count: number): THREE.InstancedMesh {
  const geometry = coat.geometry.clone();
  const anim = new THREE.InstancedBufferAttribute(new Float32Array(Math.max(1, count) * 3), 3);
  anim.setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute("aAnim", anim);
  const mesh = new THREE.InstancedMesh(geometry, coat.material, Math.max(1, count));
  mesh.count = count;
  mesh.frustumCulled = false;
  return mesh;
}

/** Show frame rowA blended towards rowB by t (texture rows in the coat's bone texture). */
export function setInstanceFrame(mesh: THREE.InstancedMesh, i: number, rowA: number, rowB: number, t: number) {
  const a = mesh.geometry.attributes.aAnim as THREE.InstancedBufferAttribute;
  a.setXYZ(i, rowA, rowB, t);
}

export function markFramesDirty(mesh: THREE.InstancedMesh) {
  (mesh.geometry.attributes.aAnim as THREE.InstancedBufferAttribute).needsUpdate = true;
  mesh.instanceMatrix.needsUpdate = true;
}
