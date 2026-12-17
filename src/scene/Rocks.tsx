import { useEffect, useMemo, useState } from "react";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { toFloat } from "./models";
import type { Deadwood, Rock } from "@/src/sim/world";

/**
 * Boulders, fallen logs and stumps, all from Poly Haven (CC0), simplified to a few thousand
 * triangles with 512 px textures. One draw call per model.
 */
const MODELS = {
  rock0: "/models/rock.glb", // Namaqualand Boulder 04: big and rounded
  rock1: "/models/rock2.glb", // Namaqualand Boulder 02: a long slab
  rock2: "/models/rock3.glb", // Namaqualand Boulder 05: small
  log: "/models/log.glb", // Dead Tree Trunk 02, lying along x
  stump: "/models/stump.glb", // Tree Stump 01
} as const;
type ModelKey = keyof typeof MODELS;
/** Sunk a little into the ground so they look settled, not placed. */
const SINK: Record<ModelKey, number> = { rock0: 0.18, rock1: 0.12, rock2: 0.08, log: 0.12, stump: 0.05 };

interface Loaded {
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
}
const cache = new Map<ModelKey, Promise<Loaded>>();

/** Load a model once, baked to metres with its base on the ground, centred. */
function load(key: ModelKey): Promise<Loaded> {
  let p = cache.get(key);
  if (!p) {
    p = new GLTFLoader().loadAsync(MODELS[key]).then((gltf) => {
      gltf.scene.updateMatrixWorld(true);
      let mesh: THREE.Mesh | null = null;
      gltf.scene.traverse((o) => {
        if (!mesh && (o as THREE.Mesh).isMesh) mesh = o as THREE.Mesh;
      });
      const m = mesh as unknown as THREE.Mesh;
      const geometry = toFloat(m.geometry).applyMatrix4(m.matrixWorld);
      geometry.computeBoundingBox();
      const b = geometry.boundingBox!;
      geometry.translate(-(b.min.x + b.max.x) / 2, -b.min.y - SINK[key], -(b.min.z + b.max.z) / 2);
      return { geometry, material: m.material as THREE.Material };
    });
    cache.set(key, p);
  }
  return p;
}

interface Placed {
  x: number;
  z: number;
  turn: number;
  scale: number;
}

/** Every boulder, log and stump in the paddock. */
export function Rocks({ rocks, deadwood, shadows = false }: { rocks: Rock[]; deadwood: Deadwood[]; shadows?: boolean }) {
  const groups = useMemo(() => {
    const g: Partial<Record<ModelKey, Placed[]>> = {};
    for (const r of rocks) (g[`rock${r.variant}` as ModelKey] ??= []).push(r);
    for (const d of deadwood) (g[d.kind] ??= []).push(d);
    return g;
  }, [rocks, deadwood]);
  return (
    <>
      {(Object.keys(groups) as ModelKey[]).map((k) => (
        <InstancedModel key={k} model={k} items={groups[k]!} shadows={shadows} />
      ))}
    </>
  );
}

function InstancedModel({ model, items, shadows }: { model: ModelKey; items: Placed[]; shadows: boolean }) {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  useEffect(() => {
    let live = true;
    load(model).then(
      (l) => live && setLoaded(l),
      (e) => console.warn(`${model} model failed to load.`, e),
    );
    return () => {
      live = false;
    };
  }, [model]);

  const mesh = useMemo(() => {
    if (!loaded || items.length === 0) return null;
    const im = new THREE.InstancedMesh(loaded.geometry, loaded.material, items.length);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    items.forEach((it, i) => {
      q.setFromAxisAngle(up, it.turn);
      const squash = model.startsWith("rock") ? 0.9 : 1;
      im.setMatrixAt(i, m.compose(new THREE.Vector3(it.x, 0, it.z), q, new THREE.Vector3(it.scale, it.scale * squash, it.scale)));
    });
    im.instanceMatrix.needsUpdate = true;
    im.computeBoundingSphere();
    return im;
  }, [loaded, items, model]);

  useEffect(() => () => mesh?.dispose(), [mesh]);
  return mesh ? <primitive object={mesh} castShadow={shadows} receiveShadow={shadows} /> : null;
}
