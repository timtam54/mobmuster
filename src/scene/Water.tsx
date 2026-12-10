import { useMemo } from "react";
import * as THREE from "three";
import type { Water as Dam } from "@/src/sim/world";

/**
 * The paddock dam: a sheet of still, muddy water that picks up the sky, inside a ring of
 * trampled wet mud where the cattle come down to drink.
 */
export function Water({ water }: { water: Dam[] }) {
  const parts = useMemo(() => {
    const surface = new THREE.MeshStandardMaterial({ color: "#5a5a44", roughness: 0.08, metalness: 0.55, envMapIntensity: 1.2 });
    const mud = new THREE.MeshStandardMaterial({ color: "#4b3a28", roughness: 0.95 });
    return water.map((d) => ({
      d,
      surface: new THREE.CircleGeometry(d.radius, 48).rotateX(-Math.PI / 2),
      bank: new THREE.RingGeometry(d.radius * 0.97, d.radius + 3.5, 48, 1).rotateX(-Math.PI / 2),
      surfaceMat: surface,
      mudMat: mud,
    }));
  }, [water]);
  return (
    <>
      {parts.map(({ d, surface, bank, surfaceMat, mudMat }, i) => (
        <group key={i} position={[d.x, 0, d.z]}>
          <mesh geometry={bank} material={mudMat} position-y={0.04} />
          <mesh geometry={surface} material={surfaceMat} position-y={0.06} />
        </group>
      ))}
    </>
  );
}
