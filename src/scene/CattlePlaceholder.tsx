import { useFrame } from "@react-three/fiber";
import { useLayoutEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { GRAZING, type Herd } from "@/src/sim/herd";
import { blobShadowTexture, CATTLE_NECK, cattleBodyGeometry, cattleHeadGeometry, COAT_BASE } from "./models";

/**
 * Fallback herd (procedural shapes) used if the cattle model fails to load.
 * Whole herd in three draw calls: bodies, heads (so they can drop to graze)
 * and blob shadows. Reads the herd's typed arrays directly every frame.
 */
export function CattlePlaceholder({ herd }: { herd: Herd }) {
  const n = herd.count;
  const bodyRef = useRef<THREE.InstancedMesh>(null);
  const headRef = useRef<THREE.InstancedMesh>(null);
  const shadowRef = useRef<THREE.InstancedMesh>(null);

  const assets = useMemo(() => {
    const shadowGeo = new THREE.PlaneGeometry(1, 1);
    shadowGeo.rotateX(-Math.PI / 2);
    return {
      body: cattleBodyGeometry(),
      head: cattleHeadGeometry(),
      shadowGeo,
      material: new THREE.MeshStandardMaterial({ roughness: 0.85, metalness: 0 }),
      shadowMat: new THREE.MeshBasicMaterial({ map: blobShadowTexture(), transparent: true, depthWrite: false }),
    };
  }, []);

  // Per-animal colour, a little jitter on the coat base so the mob isn't uniform.
  useLayoutEffect(() => {
    const c = new THREE.Color();
    const hsl = { h: 0, s: 0, l: 0 };
    for (let i = 0; i < n; i++) {
      c.set(COAT_BASE[herd.coat[i]]);
      c.getHSL(hsl);
      const j = Math.sin(i * 12.9898) * 43758.5453;
      const r = j - Math.floor(j);
      c.setHSL(hsl.h + (r - 0.5) * 0.03, hsl.s * (0.8 + r * 0.4), hsl.l * (0.85 + r * 0.3));
      bodyRef.current!.setColorAt(i, c);
      headRef.current!.setColorAt(i, c);
    }
    bodyRef.current!.instanceColor!.needsUpdate = true;
    headRef.current!.instanceColor!.needsUpdate = true;
  }, [herd, n]);

  // Per-frame scratch space, mutated in useFrame (kept in a ref so React treats it as mutable).
  const scratch = useRef<ReturnType<typeof makeScratch> | null>(null);

  useFrame((state, dt) => {
    const body = bodyRef.current!;
    const head = headRef.current!;
    const shadow = shadowRef.current!;
    const t = state.clock.elapsedTime;
    if (scratch.current?.headPitch.length !== n) scratch.current = makeScratch(n);
    const tmp = scratch.current;
    const { m, local, pitch, q, p, s, up, headPitch } = tmp;
    for (let i = 0; i < n; i++) {
      const sp = herd.speed[i];
      const size = herd.size[i];
      // Walking bob; placeholder until animated models.
      const bob = sp > 0.3 ? Math.abs(Math.sin(t * (3 + sp * 1.5) + i)) * 0.04 * Math.min(1, sp) : 0;
      p.set(herd.x[i], bob, herd.z[i]);
      q.setFromAxisAngle(up, herd.heading[i]);
      s.setScalar(size);
      m.compose(p, q, s);
      body.setMatrixAt(i, m);

      // Head down when grazing, up and slightly forward when moving.
      const target = herd.state[i] === GRAZING ? 1.0 : sp > 2 ? -0.1 : 0.1;
      headPitch[i] += (target - headPitch[i]) * Math.min(1, dt * 2);
      local.makeTranslation(CATTLE_NECK.x, CATTLE_NECK.y, CATTLE_NECK.z);
      pitch.makeRotationX(headPitch[i]);
      tmp.head.multiplyMatrices(m, local).multiply(pitch);
      head.setMatrixAt(i, tmp.head);

      p.set(herd.x[i], 0.03, herd.z[i]);
      q.identity();
      s.set(1.4 * size, 1, 2.6 * size);
      q.setFromAxisAngle(up, herd.heading[i]);
      m.compose(p, q, s);
      shadow.setMatrixAt(i, m);
    }
    body.instanceMatrix.needsUpdate = true;
    head.instanceMatrix.needsUpdate = true;
    shadow.instanceMatrix.needsUpdate = true;
  });

  return (
    <>
      <instancedMesh ref={shadowRef} args={[assets.shadowGeo, assets.shadowMat, n]} frustumCulled={false} renderOrder={1} />
      <instancedMesh ref={bodyRef} args={[assets.body, assets.material, n]} frustumCulled={false} />
      <instancedMesh ref={headRef} args={[assets.head, assets.material, n]} frustumCulled={false} />
    </>
  );
}

function makeScratch(n: number) {
  return {
    m: new THREE.Matrix4(),
    head: new THREE.Matrix4(),
    local: new THREE.Matrix4(),
    pitch: new THREE.Matrix4(),
    q: new THREE.Quaternion(),
    p: new THREE.Vector3(),
    s: new THREE.Vector3(),
    up: new THREE.Vector3(0, 1, 0),
    headPitch: new Float32Array(n),
  };
}
