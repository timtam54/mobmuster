import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import * as THREE from "three";
import type { Herd } from "@/src/sim/herd";
import { dustTexture } from "./models";

/** Particle budget, kinds and lifetimes. */
const BUDGET = { high: { puffs: 420, haze: 36 }, vr: { puffs: 160, haze: 12 } } as const;
const PUFF_LIFE = 2.6;
const HAZE_LIFE = 9;
/** Below this speed (m/s) hooves don't lift dust. */
const KICK_SPEED = 1.6;

/**
 * Dust kicked up by moving cattle: small low puffs at the hooves of anything
 * trotting or faster (more the faster it goes), and a faint, slow, wide haze
 * hanging over a stirred-up mob. Drawn as camera-facing quads from one fixed
 * pool (one draw call, nothing allocated per frame), which keeps their size
 * right in each eye in VR (points can't).
 */
export function Dust({ herd, quality = "high" }: { herd: Herd; quality?: "high" | "vr" }) {
  const dust = useMemo(() => new DustCloud(BUDGET[quality].puffs, BUDGET[quality].haze), [quality]);
  useEffect(() => () => dust.dispose(), [dust]);
  useFrame((state, dt) => dust.update(herd, Math.min(dt, 0.05), state.clock.elapsedTime));
  return <primitive object={dust.mesh} />;
}

class DustCloud {
  readonly mesh: THREE.Mesh;
  private readonly max: number;
  private readonly pos: Float32Array;
  /** x: life 0..1 (-1 = free), y: size at end of life (m), z: peak opacity, w: start size (m). */
  private readonly info: Float32Array;
  private readonly vel: Float32Array;
  private readonly kind: Uint8Array;
  private readonly lifeSpan: Float32Array;
  private readonly geo: THREE.InstancedBufferGeometry;
  private readonly material: THREE.ShaderMaterial;
  private hazeCount = 0;
  private nextFree = 0;

  constructor(
    private readonly puffs: number,
    private readonly hazeMax: number,
  ) {
    const max = (this.max = puffs + hazeMax);
    this.pos = new Float32Array(max * 3);
    this.info = new Float32Array(max * 4);
    for (let i = 0; i < max; i++) this.info[i * 4] = -1;
    this.vel = new Float32Array(max * 3);
    this.kind = new Uint8Array(max);
    this.lifeSpan = new Float32Array(max);

    const quad = new THREE.PlaneGeometry(1, 1);
    this.geo = new THREE.InstancedBufferGeometry();
    this.geo.index = quad.index;
    this.geo.setAttribute("position", quad.attributes.position);
    this.geo.setAttribute("uv", quad.attributes.uv);
    this.geo.setAttribute("aPos", new THREE.InstancedBufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute("aInfo", new THREE.InstancedBufferAttribute(this.info, 4).setUsage(THREE.DynamicDrawUsage));
    this.geo.instanceCount = max;
    this.material = new THREE.ShaderMaterial({
      uniforms: {
        map: { value: dustTexture() },
        uColor: { value: new THREE.Color("#dcc7a4") },
      },
      vertexShader: /* glsl */ `
        attribute vec3 aPos;
        attribute vec4 aInfo;
        varying float vAlpha;
        varying vec2 vUv;
        void main() {
          float t = clamp(aInfo.x, 0.0, 1.0);
          float size = aInfo.x < 0.0 ? 0.0 : mix(aInfo.w, aInfo.y, sqrt(t));
          vec4 mv = modelViewMatrix * vec4(aPos, 1.0);
          // Fade out (and collapse) anything right in front of the eye: no full-screen fill.
          float near = smoothstep(0.6, 1.5 + 0.4 * size, -mv.z);
          size *= step(0.001, near);
          mv.xy += position.xy * size;
          vAlpha = aInfo.x < 0.0 ? 0.0 : smoothstep(0.0, 0.12, t) * pow(1.0 - t, 1.2) * aInfo.z * near;
          vUv = uv;
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D map;
        uniform vec3 uColor;
        varying float vAlpha;
        varying vec2 vUv;
        void main() {
          float a = texture2D(map, vUv).a * vAlpha;
          if (a < 0.003) discard;
          gl_FragColor = vec4(uColor, a);
          #include <colorspace_fragment>
        }`,
      transparent: true,
      depthWrite: false,
      fog: false,
    });
    this.mesh = new THREE.Mesh(this.geo, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2;
  }

  private alloc(): number {
    for (let k = 0; k < this.max; k++) {
      const i = (this.nextFree + k) % this.max;
      if (this.info[i * 4] < 0) {
        this.nextFree = (i + 1) % this.max;
        return i;
      }
    }
    return -1;
  }

  private spawn(kind: 0 | 1, x: number, y: number, z: number, vx: number, vy: number, vz: number, start: number, end: number, alpha: number, life: number) {
    const i = this.alloc();
    if (i < 0) return;
    this.pos.set([x, y, z], i * 3);
    this.vel.set([vx, vy, vz], i * 3);
    this.info.set([0, end, alpha, start], i * 4);
    this.kind[i] = kind;
    this.lifeSpan[i] = life;
    if (kind === 1) this.hazeCount++;
  }

  update(herd: Herd, step: number, time: number) {
    const { pos, info, vel } = this;
    // A light breeze carries everything the same way.
    const windX = 0.35 + 0.15 * Math.sin(time * 0.05);
    const windZ = 0.1 * Math.cos(time * 0.04);
    let puffsAlive = 0;
    for (let p = 0; p < this.max; p++) if (info[p * 4] >= 0 && this.kind[p] === 0) puffsAlive++;
    for (let i = 0; i < herd.count; i++) {
      const sp = herd.speed[i];
      if (sp < KICK_SPEED) continue;
      const fx = Math.sin(herd.heading[i]);
      const fz = Math.cos(herd.heading[i]);
      // Hoof puffs: expected puffs per second rises with speed.
      if (puffsAlive < this.puffs && Math.random() < (sp - KICK_SPEED + 0.4) * 1.1 * step) {
        // From one of the feet: front or hind, left or right.
        const along = Math.random() < 0.5 ? 0.6 : -0.6;
        const across = Math.random() < 0.5 ? 0.22 : -0.22;
        const size = herd.size[i];
        const x = herd.x[i] + (fx * along + fz * across) * size;
        const z = herd.z[i] + (fz * along - fx * across) * size;
        const big = Math.min(1, (sp - KICK_SPEED) / 4);
        this.spawn(
          0,
          x,
          0.12,
          z,
          -fx * 0.4 * sp * 0.2 + (Math.random() - 0.5) * 0.5,
          0.25 + Math.random() * 0.35,
          -fz * 0.4 * sp * 0.2 + (Math.random() - 0.5) * 0.5,
          0.5,
          1.6 + 2.2 * big,
          0.6 + 0.2 * big,
          PUFF_LIFE * (0.7 + 0.6 * Math.random()),
        );
        puffsAlive++;
      }
      // Haze: a stirred-up, moving mob slowly raises a wide, faint cloud.
      if (this.hazeCount < this.hazeMax && herd.agitation[i] > 0.35 && Math.random() < 0.04 * herd.agitation[i] * step * sp) {
        this.spawn(
          1,
          herd.x[i] - fx * 2 + (Math.random() - 0.5) * 4,
          1.2,
          herd.z[i] - fz * 2 + (Math.random() - 0.5) * 4,
          (Math.random() - 0.5) * 0.3,
          0.12 + Math.random() * 0.1,
          (Math.random() - 0.5) * 0.3,
          5,
          14 + 6 * Math.random(),
          0.16,
          HAZE_LIFE * (0.8 + 0.4 * Math.random()),
        );
      }
    }
    for (let p = 0; p < this.max; p++) {
      if (info[p * 4] < 0) continue;
      info[p * 4] += step / this.lifeSpan[p];
      if (info[p * 4] >= 1) {
        info[p * 4] = -1;
        if (this.kind[p] === 1) this.hazeCount--;
        continue;
      }
      // Drift with the breeze, settle the initial kick.
      vel[p * 3] += (windX - vel[p * 3]) * 0.5 * step;
      vel[p * 3 + 2] += (windZ - vel[p * 3 + 2]) * 0.5 * step;
      vel[p * 3 + 1] *= 1 - 0.6 * step;
      pos[p * 3] += vel[p * 3] * step;
      pos[p * 3 + 1] += vel[p * 3 + 1] * step;
      pos[p * 3 + 2] += vel[p * 3 + 2] * step;
    }
    this.geo.attributes.aPos.needsUpdate = true;
    this.geo.attributes.aInfo.needsUpdate = true;
  }

  dispose() {
    this.geo.dispose();
    this.material.dispose();
  }
}
