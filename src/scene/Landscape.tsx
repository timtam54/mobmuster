import { useLayoutEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { createRng } from "@/src/sim/random";
import { inRect, type World } from "@/src/sim/world";
import { groundMask } from "./groundMask";
import { groundMaterial, treeCanopyGeometry, treeTrunkGeometry } from "./models";

const GROUND_SIZE = 3000;

/**
 * Ground, sparse eucalypts and low ranges on the horizon, matching the
 * savanna in the reference footage. Trees stay outside the fences so the
 * cattle never need to path around them. Until the panorama lands (step 4)
 * the ranges give the horizon some shape. With a panorama the photo supplies
 * the horizon and trees, so the placeholder trees and ranges are hidden.
 */
export function Landscape({
  world,
  hasPanorama,
  quality = "high",
}: {
  world: World;
  hasPanorama: boolean;
  /** "vr": a smaller ground map and no shadow receiving. */
  quality?: "high" | "vr";
}) {
  const ground = useMemo(() => {
    // Photo-scanned grass texture for detail; large, gentle colour patches in
    // the vertex colours so the paddock isn't one uniform tile.
    const g = new THREE.PlaneGeometry(GROUND_SIZE, GROUND_SIZE, 96, 96);
    g.rotateX(-Math.PI / 2);
    const pos = g.attributes.position;
    const colours = new Float32Array(pos.count * 3);
    const c = new THREE.Color();
    const straw = new THREE.Color(0.95, 0.93, 0.88);
    const dirt = new THREE.Color(0.85, 0.74, 0.62);
    const pale = new THREE.Color(1, 1, 0.94);
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const n1 = Math.sin(x * 0.013 + Math.cos(z * 0.011) * 2) * 0.5 + 0.5;
      const n2 = Math.sin(z * 0.021 + x * 0.007 + 1.3) * 0.5 + 0.5;
      c.copy(straw).lerp(dirt, Math.max(0, n1 * n2 - 0.35) * 1.2).lerp(pale, Math.max(0, n2 - 0.75));
      colours.set([c.r, c.g, c.b], i * 3);
    }
    g.setAttribute("color", new THREE.BufferAttribute(colours, 3));
    return { geo: g, mat: groundMaterial(GROUND_SIZE, groundMask(world, quality === "vr" ? 1024 : 2048)) };
  }, [world, quality]);

  const trees = useMemo(() => {
    const rng = createRng(21);
    const out: { x: number; z: number; s: number; r: number }[] = [];
    const keepOut = {
      minX: world.bounds.minX - 8,
      maxX: world.bounds.maxX + 8,
      minZ: world.bounds.minZ - 8,
      maxZ: world.bounds.maxZ + 8,
    };
    while (out.length < 320) {
      const a = rng() * Math.PI * 2;
      const d = 160 + Math.pow(rng(), 0.7) * 900;
      const x = Math.cos(a) * d;
      const z = Math.sin(a) * d;
      if (inRect(keepOut, x, z)) continue;
      out.push({ x, z, s: 0.7 + rng() * 0.8, r: rng() * Math.PI * 2 });
    }
    return out;
  }, [world]);

  const treeAssets = useMemo(
    () => ({
      trunk: treeTrunkGeometry(),
      canopy: treeCanopyGeometry(),
      trunkMat: new THREE.MeshStandardMaterial({ color: "#d9d2c4" }),
      canopyMat: new THREE.MeshStandardMaterial({ color: "#7d8a4e", flatShading: true }),
    }),
    [],
  );

  const ranges = useMemo(() => {
    const rng = createRng(4);
    const parts: { x: number; z: number; w: number; h: number; r: number }[] = [];
    for (let i = 0; i < 26; i++) {
      const a = rng() * Math.PI * 2;
      const d = 1100 + rng() * 300;
      parts.push({ x: Math.cos(a) * d, z: Math.sin(a) * d, w: 80 + rng() * 220, h: 18 + rng() * 45, r: rng() * Math.PI });
    }
    const geo = new THREE.CylinderGeometry(0.55, 1, 1, 7, 1);
    geo.translate(0, 0.5, 0);
    return { parts, geo, mat: new THREE.MeshStandardMaterial({ color: "#a8755a", flatShading: true }) };
  }, []);


  const trunkRef = useRef<THREE.InstancedMesh>(null);
  const canopyRef = useRef<THREE.InstancedMesh>(null);
  const rangeRef = useRef<THREE.InstancedMesh>(null);

  useLayoutEffect(() => {
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const v = new THREE.Vector3();
    const s = new THREE.Vector3();
    trees.forEach((t, i) => {
      q.setFromAxisAngle(up, t.r);
      m.compose(v.set(t.x, 0, t.z), q, s.setScalar(t.s));
      trunkRef.current!.setMatrixAt(i, m);
      canopyRef.current!.setMatrixAt(i, m);
    });
    ranges.parts.forEach((r, i) => {
      q.setFromAxisAngle(up, r.r);
      m.compose(v.set(r.x, -2, r.z), q, s.set(r.w, r.h, r.w * 0.5));
      rangeRef.current!.setMatrixAt(i, m);
    });
    for (const ref of [trunkRef, canopyRef, rangeRef]) {
      ref.current!.instanceMatrix.needsUpdate = true;
      ref.current!.computeBoundingSphere();
    }
  }, [trees, ranges]);

  return (
    <>
      <mesh geometry={ground.geo} material={ground.mat} receiveShadow={quality === "high"} />
      <instancedMesh ref={trunkRef} args={[treeAssets.trunk, treeAssets.trunkMat, trees.length]} visible={!hasPanorama} />
      <instancedMesh ref={canopyRef} args={[treeAssets.canopy, treeAssets.canopyMat, trees.length]} visible={!hasPanorama} />
      <instancedMesh ref={rangeRef} args={[ranges.geo, ranges.mat, ranges.parts.length]} visible={!hasPanorama} />
    </>
  );
}
