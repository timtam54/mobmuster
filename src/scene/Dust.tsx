import { useFrame } from "@react-three/fiber";
import { useMemo } from "react";
import * as THREE from "three";
import type { Herd } from "@/src/sim/herd";
import { dustTexture } from "./models";

const MAX = 500;
const LIFE = 4;

/**
 * Dust kicked up by moving cattle: soft puffs that rise, spread and fade.
 * More dust the faster they go, so a stirred-up mob is visibly dusty.
 * One draw call (points), fixed-size pool, nothing allocated per frame.
 */
export function Dust({ herd }: { herd: Herd }) {
  const dust = useMemo(() => new DustCloud(), []);
  useFrame((state, dt) => {
    // Pixels per metre at 1 m: half the drawing-buffer height times the projection's y scale.
    const scale = state.size.height * state.viewport.dpr * 0.5 * state.camera.projectionMatrix.elements[5];
    dust.update(herd, Math.min(dt, 0.05), scale);
  });
  return <primitive object={dust.points} />;
}

class DustCloud {
  readonly points: THREE.Points;
  private readonly pos = new Float32Array(MAX * 3);
  private readonly life = new Float32Array(MAX).fill(-1);
  private readonly vel = new Float32Array(MAX * 3);
  private readonly geo = new THREE.BufferGeometry();
  private readonly material: THREE.ShaderMaterial;

  constructor() {
    this.geo.setAttribute("position", new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute("aLife", new THREE.BufferAttribute(this.life, 1).setUsage(THREE.DynamicDrawUsage));
    this.material = new THREE.ShaderMaterial({
      uniforms: {
        map: { value: dustTexture() },
        uColor: { value: new THREE.Color("#c9b38a") },
        uScale: { value: 800 },
      },
      vertexShader: `
        attribute float aLife;
        uniform float uScale;
        varying float vAlpha;
        void main() {
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          float t = clamp(aLife, 0.0, 1.0);
          float size = mix(1.2, 5.5, t);
          gl_PointSize = aLife < 0.0 ? 0.0 : size * uScale / -mv.z;
          vAlpha = aLife < 0.0 ? 0.0 : smoothstep(0.0, 0.08, t) * pow(1.0 - t, 1.6) * 0.28;
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: `
        uniform sampler2D map;
        uniform vec3 uColor;
        varying float vAlpha;
        void main() {
          float a = texture2D(map, gl_PointCoord).a * vAlpha;
          if (a < 0.003) discard;
          gl_FragColor = vec4(uColor, a);
          #include <colorspace_fragment>
        }`,
      transparent: true,
      depthWrite: false,
    });
    this.points = new THREE.Points(this.geo, this.material);
    this.points.frustumCulled = false;
  }

  update(herd: Herd, step: number, pointScale: number) {
    const { pos, life, vel } = this;
    this.material.uniforms.uScale.value = pointScale;
    let next = 0;
    for (let i = 0; i < herd.count; i++) {
      const sp = herd.speed[i];
      if (sp < 1.1) continue;
      // Expected puffs per second rises with speed.
      if (Math.random() > (sp - 1) * 0.35 * step) continue;
      while (next < MAX && life[next] >= 0) next++;
      if (next >= MAX) break;
      const fx = Math.sin(herd.heading[i]);
      const fz = Math.cos(herd.heading[i]);
      pos[next * 3] = herd.x[i] - fx * 0.8 + (Math.random() - 0.5) * 0.8;
      pos[next * 3 + 1] = 0.4;
      pos[next * 3 + 2] = herd.z[i] - fz * 0.8 + (Math.random() - 0.5) * 0.8;
      vel[next * 3] = -fx * 0.3 + (Math.random() - 0.5) * 0.4 + 0.25;
      vel[next * 3 + 1] = 0.25 + Math.random() * 0.3;
      vel[next * 3 + 2] = -fz * 0.3 + (Math.random() - 0.5) * 0.4;
      life[next] = 0;
    }
    for (let p = 0; p < MAX; p++) {
      if (life[p] < 0) continue;
      life[p] += step / LIFE;
      if (life[p] >= 1) {
        life[p] = -1;
        continue;
      }
      pos[p * 3] += vel[p * 3] * step;
      pos[p * 3 + 1] += vel[p * 3 + 1] * step;
      pos[p * 3 + 2] += vel[p * 3 + 2] * step;
      vel[p * 3 + 1] *= 1 - 0.4 * step;
    }
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.aLife.needsUpdate = true;
  }
}
