import { useLayoutEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import type { World } from "@/src/sim/world";
import { fencePostGeometry, fenceRailGeometry, woodMaterial } from "./models";

const POST_SPACING = 4;
const RAIL_HEIGHTS = [0.55, 0.95, 1.3];

/** Post-and-rail fences along every world fence segment, two draw calls total. */
export function Fences({ world }: { world: World }) {
  const { posts, rails } = useMemo(() => {
    const posts: [number, number][] = [];
    const rails: { x: number; z: number; y: number; angle: number; len: number }[] = [];
    for (const f of world.fences) {
      const len = Math.hypot(f.bx - f.ax, f.bz - f.az);
      const count = Math.max(1, Math.round(len / POST_SPACING));
      const angle = Math.atan2(f.bx - f.ax, f.bz - f.az);
      const span = len / count;
      for (let k = 0; k <= count; k++) {
        const t = k / count;
        const x = f.ax + (f.bx - f.ax) * t;
        const z = f.az + (f.bz - f.az) * t;
        posts.push([x, z]);
        // One rail per span (not per segment) so the wood texture isn't stretched.
        if (k < count) for (const y of RAIL_HEIGHTS) rails.push({ x, z, y, angle, len: span });
      }
    }
    return { posts, rails };
  }, [world]);

  const assets = useMemo(
    () => ({
      post: fencePostGeometry(),
      rail: fenceRailGeometry(),
      mat: woodMaterial(),
    }),
    [],
  );

  const postRef = useRef<THREE.InstancedMesh>(null);
  const railRef = useRef<THREE.InstancedMesh>(null);

  useLayoutEffect(() => {
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    posts.forEach(([x, z], i) => {
      m.makeTranslation(x, 0, z);
      postRef.current!.setMatrixAt(i, m);
    });
    rails.forEach((r, i) => {
      q.setFromAxisAngle(up, r.angle);
      m.compose(new THREE.Vector3(r.x, r.y, r.z), q, new THREE.Vector3(1, 1, r.len));
      railRef.current!.setMatrixAt(i, m);
    });
    postRef.current!.instanceMatrix.needsUpdate = true;
    railRef.current!.instanceMatrix.needsUpdate = true;
    postRef.current!.computeBoundingSphere();
    railRef.current!.computeBoundingSphere();
  }, [posts, rails]);

  return (
    <>
      <instancedMesh ref={postRef} args={[assets.post, assets.mat, posts.length]} />
      <instancedMesh ref={railRef} args={[assets.rail, assets.mat, rails.length]} />
    </>
  );
}
