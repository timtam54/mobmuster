import { useFrame } from "@react-three/fiber";
import { useMemo } from "react";
import * as THREE from "three";
import type { Session } from "@/src/game/session";
import { createRng } from "@/src/sim/random";
import { grassTussockGeometry } from "./models";
import { IS_TOUCH } from "@/src/game/device";

/** Side of the square of grass kept around the rider, metres. */
const AREA = 110;
// Phones get half the grass.
const COUNT = IS_TOUCH ? 3000 : 6000;

/**
 * Dry tussock grass around the rider, one draw call. Each tussock has a fixed
 * offset inside an AREA-sized tile; the vertex shader wraps that tile around
 * the rider so the grass never runs out, fades it at the edge so nothing pops,
 * and sways the blade tips in the wind.
 */
export function Grass({ session }: { session: Session }) {
  const field = useMemo(() => new GrassField(), []);
  useFrame((state) => field.update(session.riderState.x, session.riderState.z, state.clock.elapsedTime));
  return <primitive object={field.mesh} />;
}

class GrassField {
  readonly mesh: THREE.InstancedMesh;
  private readonly uniforms = {
    uCenter: { value: new THREE.Vector2() },
    uTime: { value: 0 },
    uArea: { value: AREA },
  };

  constructor() {
    const geo = grassTussockGeometry(26, 7);
    const rng = createRng(99);
    // Grass grows in patches, not a grid: scatter tussocks around patch centres,
    // with a few loners in between.
    const offsets = new Float32Array(COUNT * 4);
    const patches = Array.from({ length: 700 }, () => [rng() * AREA, rng() * AREA, 0.8 + rng() * 2.5]);
    for (let i = 0; i < COUNT; i++) {
      let x: number, z: number;
      if (rng() < 0.85) {
        const [px, pz, pr] = patches[Math.floor(rng() * patches.length)];
        const a = rng() * Math.PI * 2;
        const r = pr * Math.sqrt(rng());
        x = (px + Math.cos(a) * r + AREA) % AREA;
        z = (pz + Math.sin(a) * r + AREA) % AREA;
      } else {
        x = rng() * AREA;
        z = rng() * AREA;
      }
      offsets[i * 4] = x;
      offsets[i * 4 + 1] = z;
      offsets[i * 4 + 2] = rng() * Math.PI * 2;
      offsets[i * 4 + 3] = 0.5 + rng() * 0.9;
    }
    geo.setAttribute("aOffset", new THREE.InstancedBufferAttribute(offsets, 4));

    const uniforms = this.uniforms;
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.95 });
    mat.customProgramCacheKey = () => "grass-tussock";
    mat.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, uniforms);
      shader.vertexShader = shader.vertexShader
        .replace(
          "#include <common>",
          `#include <common>
          attribute vec4 aOffset;
          uniform vec2 uCenter;
          uniform float uTime;
          uniform float uArea;`,
        )
        .replace(
          "#include <begin_vertex>",
          `#include <begin_vertex>
          vec2 wp = mod(aOffset.xy - uCenter + 0.5 * uArea, uArea) - 0.5 * uArea + uCenter;
          float edge = 1.0 - smoothstep(0.32 * uArea, 0.5 * uArea, length(wp - uCenter));
          float cr = cos(aOffset.z), sr = sin(aOffset.z);
          vec3 p = transformed * aOffset.w * edge;
          p.xz = mat2(cr, -sr, sr, cr) * p.xz;
          float tip = clamp(position.y / 0.7, 0.0, 1.0);
          float gust = sin(uTime * 1.6 + wp.x * 0.31 + wp.y * 0.17) * 0.6 + sin(uTime * 3.1 + wp.x * 0.83 - wp.y * 0.4) * 0.25;
          p.x += gust * 0.07 * tip * tip;
          p.z += gust * 0.035 * tip * tip;
          transformed = p + vec3(wp.x, 0.0, wp.y);`,
        );
    };
    this.mesh = new THREE.InstancedMesh(geo, mat, COUNT);
    this.mesh.frustumCulled = false;
  }

  update(x: number, z: number, time: number) {
    this.uniforms.uCenter.value.set(x, z);
    this.uniforms.uTime.value = time;
  }
}
