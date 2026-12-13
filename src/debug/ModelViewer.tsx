import { OrbitControls } from "@react-three/drei";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { useEffect, useState } from "react";
import * as THREE from "three";
import type { OrbitControls as OrbitControlsImpl } from "three-stdlib";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { loadHorse, type HorseModel } from "@/src/scene/horse/horseModel";
import { BIKE_MODEL_URL, HORSE_MODEL_URL } from "@/src/scene/models";

/** The other models the game uses (the cattle have their own gait view). */
export const MODEL_SETS = {
  horse: { label: "Horse", files: [HORSE_MODEL_URL] },
  bike: { label: "Motorbike", files: [BIKE_MODEL_URL] },
  tree: { label: "Gum tree", files: ["/models/gumtree.glb"] },
  rocks: {
    label: "Rocks, log and stump",
    files: ["/models/rock.glb", "/models/rock2.glb", "/models/rock3.glb", "/models/log.glb", "/models/stump.glb"],
  },
} as const;
export type ModelSet = keyof typeof MODEL_SETS;

interface Loaded {
  root: THREE.Object3D;
  triangles: number;
  size: THREE.Vector3;
}

function countTriangles(root: THREE.Object3D): number {
  let n = 0;
  root.traverse((o) => {
    const g = (o as THREE.Mesh).geometry;
    if ((o as THREE.Mesh).isMesh && g) n += (g.index ? g.index.count : g.getAttribute("position").count) / 3;
  });
  return Math.round(n);
}

/** Sit a model on the ground, centred, and measure it. */
function place(root: THREE.Object3D, x: number): Loaded {
  root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(root);
  const size = box.getSize(new THREE.Vector3());
  const c = box.getCenter(new THREE.Vector3());
  const holder = new THREE.Group();
  root.position.sub(new THREE.Vector3(c.x, box.min.y, c.z));
  holder.add(root);
  holder.position.x = x;
  return { root: holder, triangles: countTriangles(root), size };
}

/**
 * One of the game's models (or a row of them), to look round: drag to orbit, wheel to zoom.
 * The horse plays its idle and walk; the trees and rocks show as they're drawn in the game.
 */
export function ModelViewer({ set }: { set: ModelSet }) {
  const [models, setModels] = useState<Loaded[] | null>(null);
  const [horse, setHorse] = useState<HorseModel | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [walk, setWalk] = useState(false);

  useEffect(() => {
    // (The page remounts this per tab, so it always starts empty.)
    let live = true;
    const files = MODEL_SETS[set].files;
    const load =
      set === "horse"
        ? loadHorse(HORSE_MODEL_URL).then((h) => {
            if (live) setHorse(h);
            return [place(h.root, 0)];
          })
        : Promise.all(files.map((f) => new GLTFLoader().loadAsync(f))).then((gs) => {
            // Lay a row out with a gap between them.
            let x = 0;
            const sizes = gs.map((g) => new THREE.Box3().setFromObject(g.scene).getSize(new THREE.Vector3()).x);
            const total = sizes.reduce((a, b) => a + b, 0) + (sizes.length - 1) * 1.5;
            x = -total / 2;
            return gs.map((g, k) => {
              const m = place(g.scene, x + sizes[k] / 2);
              x += sizes[k] + 1.5;
              return m;
            });
          });
    load.then(
      (m) => live && setModels(m),
      (e) => live && setError(String(e)),
    );
    return () => {
      live = false;
    };
  }, [set]);

  const span = models
    ? Math.max(...models.map((m) => Math.max(m.size.x, m.size.y, m.size.z)), Math.abs(models[0].root.position.x) * 2)
    : 3;
  const height = models ? Math.max(...models.map((m) => m.size.y)) : 1.5;

  return (
    <div className="absolute inset-0">
      <Canvas camera={{ position: [0, 2, 8], fov: 45, near: 0.05, far: 2000 }}>
        <color attach="background" args={["#9fb7c9"]} />
        <hemisphereLight args={["#ffffff", "#8a7a5a", 1.6]} />
        <directionalLight position={[4, 8, 6]} intensity={2.2} />
        <mesh rotation-x={-Math.PI / 2}>
          <planeGeometry args={[400, 400]} />
          <meshStandardMaterial color="#b9a77f" />
        </mesh>
        {models?.map((m, k) => <primitive key={k} object={m.root} />)}
        {horse && <HorseAnim horse={horse} walk={walk} />}
        <Frame span={span} height={height} />
      </Canvas>
      <div className="absolute left-3 top-14 space-y-1 rounded bg-black/60 p-3">
        {error ? (
          <div>Failed: {error}</div>
        ) : !models ? (
          <div>Loading…</div>
        ) : (
          models.map((m, k) => (
            <div key={k}>
              {MODEL_SETS[set].files[k].replace("/models/", "")}: {m.size.x.toFixed(1)} × {m.size.y.toFixed(1)} ×{" "}
              {m.size.z.toFixed(1)} m (as modelled) · {m.triangles.toLocaleString()} triangles
            </div>
          ))
        )}
        {set === "horse" && horse && (
          <div className="flex gap-1 pt-1">
            {[false, true].map((w) => (
              <button
                key={String(w)}
                onClick={() => setWalk(w)}
                className={`rounded px-2 py-1 ${walk === w ? "bg-amber-600 text-black" : "bg-stone-700"}`}
              >
                {w ? "Walk" : "Stand"}
              </button>
            ))}
          </div>
        )}
        <div className="text-stone-400">Drag to turn it round, scroll to zoom.</div>
      </div>
    </div>
  );
}

function HorseAnim({ horse, walk }: { horse: HorseModel; walk: boolean }) {
  useEffect(() => {
    horse.idle?.play();
    horse.walk?.play();
  }, [horse]);
  useFrame((_, dt) => {
    horse.walk?.setEffectiveWeight(walk ? 1 : 0);
    horse.idle?.setEffectiveWeight(walk ? 0 : 1);
    horse.mixer.update(Math.min(dt, 0.1));
  });
  return null;
}

/** Point the camera so the whole model (or row) is in view. */
function Frame({ span, height }: { span: number; height: number }) {
  const camera = useThree((s) => s.camera);
  const controls = useThree((s) => s.controls) as OrbitControlsImpl | null;
  useEffect(() => {
    const d = span * 1.4 + 1;
    camera.position.set(d * 0.35, height * 0.8 + d * 0.15, d);
    controls?.target.set(0, height / 2, 0);
    controls?.update();
  }, [camera, controls, span, height]);
  return <OrbitControls makeDefault target={[0, height / 2, 0]} />;
}
