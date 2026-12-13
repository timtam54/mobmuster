import { OrbitControls } from "@react-three/drei";
import { Canvas, useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useState } from "react";
import * as THREE from "three";
import { loadBakedCattle, type BakedCattle } from "@/src/scene/cattle/bake";
import { CLIP_NAMES, IN_PLACE_PERIOD, STRIDE, type ClipName } from "@/src/scene/cattle/gaits";
import { createCoatMesh, markFramesDirty, setInstanceFrame } from "@/src/scene/cattle/instancing";
import { CATTLE_MODEL_URL } from "@/src/scene/models";
import { GuidePopup } from "@/src/game/GuidePopup";
import { MODEL_SETS, ModelViewer, type ModelSet } from "./ModelViewer";

/** Ground speed each clip is previewed at (m/s), so leg speed matches a real animal. */
const PREVIEW_SPEED: Record<ClipName, number> = { idle: 0, graze: 0, walk: 1.2, trot: 2.8, canter: 4.4, gallop: 7 };

/**
 * The 3D models page (/cattle): the cattle's baked gaits, one cow per clip side by side animating
 * on the spot, and a tab for each of the game's other models (horse, bike, gum tree, rocks).
 */
export default function CattleLab() {
  const [helpOpen, setHelpOpen] = useState(false);
  const [tab, setTab] = useState<"cattle" | ModelSet>("cattle");
  const [baked, setBaked] = useState<BakedCattle | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [slow, setSlow] = useState(1);

  useEffect(() => {
    loadBakedCattle(CATTLE_MODEL_URL).then(setBaked, (e) => setError(String(e)));
  }, []);

  return (
    <div className="relative h-screen w-full bg-[#2b2a24] font-mono text-xs text-stone-200">
      <div className="absolute left-3 top-3 z-10 flex flex-wrap gap-1 font-sans text-sm">
        {(["cattle", ...(Object.keys(MODEL_SETS) as ModelSet[])] as const).map((t) => (
          <button
            key={t}
            onClick={() => setTab(t)}
            className={`rounded-full px-3 py-1 font-semibold ${tab === t ? "bg-amber-500 text-black" : "bg-black/60 text-stone-100 hover:bg-black/75"}`}
          >
            {t === "cattle" ? "Cattle gaits" : MODEL_SETS[t].label}
          </button>
        ))}
        <button onClick={() => setHelpOpen(true)} className="rounded-full bg-black/60 px-3 py-1 font-semibold text-stone-100 hover:bg-black/75">
          ? Help
        </button>
      </div>
      {tab !== "cattle" ? (
        <ModelViewer key={tab} set={tab} />
      ) : (
        <>
      <Canvas camera={{ position: [0, 2.4, 13], fov: 45 }}>
        <color attach="background" args={["#9fb7c9"]} />
        <hemisphereLight args={["#ffffff", "#8a7a5a", 1.6]} />
        <directionalLight position={[4, 8, 6]} intensity={2.2} />
        <mesh rotation-x={-Math.PI / 2}>
          <planeGeometry args={[40, 20]} />
          <meshStandardMaterial color="#b9a77f" />
        </mesh>
        <gridHelper args={[40, 40, "#8a7a5a", "#a8946c"]} position-y={0.005} />
        {baked && <Gaits baked={baked} slow={slow} />}
        <OrbitControls target={[0, 0.8, 0]} />
      </Canvas>
      <div className="absolute left-3 top-14 space-y-1 rounded bg-black/60 p-3">
        <div>Cattle gait lab (left to right): {CLIP_NAMES.join(" · ")}</div>
        <div>{error ? `Failed: ${error}` : baked ? `Loaded ${baked.coats.length} coats` : "Loading model…"}</div>
        <div className="flex gap-1">
          {[1, 0.5, 0.25, 0.1].map((s) => (
            <button key={s} onClick={() => setSlow(s)} className={`rounded px-2 py-1 ${slow === s ? "bg-amber-600 text-black" : "bg-stone-700"}`}>
              ×{s}
            </button>
          ))}
        </div>
      </div>
        </>
      )}
      <a href="/" className="absolute right-3 top-3 rounded bg-amber-500 px-2 py-1 font-sans font-semibold text-black hover:bg-amber-400">
        ← Back to the game
      </a>
      {helpOpen && <GuidePopup page="/cattle-guide.html" title="3D models" onClose={() => setHelpOpen(false)} />}
    </div>
  );
}

function Gaits({ baked, slow }: { baked: BakedCattle; slow: number }) {
  const meshes = useMemo(() => {
    // One mesh per clip; coats cycle so all three get checked.
    return CLIP_NAMES.map((clip, i) => {
      const mesh = createCoatMesh(baked.coats[i % baked.coats.length], 1);
      const m = new THREE.Matrix4().makeTranslation((i - (CLIP_NAMES.length - 1) / 2) * 2.6, 0, 0);
      // Side-on to the camera, facing right.
      m.multiply(new THREE.Matrix4().makeRotationY(Math.PI / 2));
      mesh.setMatrixAt(0, m);
      return { clip, mesh };
    });
  }, [baked]);

  const phases = useMemo(() => new Float32Array(CLIP_NAMES.length), []);

  useFrame((_, dt) => {
    meshes.forEach(({ clip, mesh }, i) => {
      const rate = STRIDE[clip] > 0 ? PREVIEW_SPEED[clip] / STRIDE[clip] : 1 / (IN_PLACE_PERIOD[clip] ?? 4);
      phases.set([(phases[i] + dt * rate * slow) % 1], i);
      const f = phases[i] * baked.frames;
      const a = Math.floor(f);
      setInstanceFrame(mesh, 0, baked.clipRow[clip] + a, baked.clipRow[clip] + ((a + 1) % baked.frames), f - a);
      markFramesDirty(mesh);
    });
  });

  return (
    <>
      {meshes.map(({ clip, mesh }) => (
        <primitive key={clip} object={mesh} />
      ))}
    </>
  );
}
