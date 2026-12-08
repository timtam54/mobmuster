import { useEffect, useMemo, useState } from "react";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import type { Rock } from "@/src/sim/world";

/** "Namaqualand Boulder 04" from Poly Haven (CC0), simplified to ~5k triangles with 512 px textures. */
const ROCK_URL = "/models/rock.glb";
/** Sunk a little into the ground so they look settled, not placed. */
const SINK = 0.18;

let rockPromise: Promise<{ geometry: THREE.BufferGeometry; material: THREE.Material }> | null = null;

/** Load the boulder once, baked to metres with its base on the ground, centred. */
function loadRock() {
  return (rockPromise ??= new GLTFLoader().loadAsync(ROCK_URL).then((gltf) => {
    gltf.scene.updateMatrixWorld(true);
    let mesh: THREE.Mesh | null = null;
    gltf.scene.traverse((o) => {
      if (!mesh && (o as THREE.Mesh).isMesh) mesh = o as THREE.Mesh;
    });
    const m = mesh as unknown as THREE.Mesh;
    const geometry = m.geometry.clone().applyMatrix4(m.matrixWorld);
    geometry.computeBoundingBox();
    const b = geometry.boundingBox!;
    geometry.translate(-(b.min.x + b.max.x) / 2, -b.min.y - SINK, -(b.min.z + b.max.z) / 2);
    return { geometry, material: m.material as THREE.Material };
  }));
}

/** Every boulder in the paddock, one draw call. */
export function Rocks({ rocks }: { rocks: Rock[] }) {
  const [model, setModel] = useState<{ geometry: THREE.BufferGeometry; material: THREE.Material } | null>(null);

  useEffect(() => {
    if (rocks.length === 0) return;
    let live = true;
    loadRock().then(
      (r) => live && setModel(r),
      (e) => console.warn("Rock model failed to load; no rocks drawn.", e),
    );
    return () => {
      live = false;
    };
  }, [rocks.length]);

  const mesh = useMemo(() => {
    if (!model || rocks.length === 0) return null;
    const im = new THREE.InstancedMesh(model.geometry, model.material, rocks.length);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    rocks.forEach((r, i) => {
      q.setFromAxisAngle(up, r.turn);
      im.setMatrixAt(i, m.compose(new THREE.Vector3(r.x, 0, r.z), q, new THREE.Vector3(r.scale, r.scale * 0.9, r.scale)));
    });
    im.instanceMatrix.needsUpdate = true;
    im.computeBoundingSphere();
    return im;
  }, [model, rocks]);

  useEffect(() => () => mesh?.dispose(), [mesh]);
  return mesh ? <primitive object={mesh} /> : null;
}
