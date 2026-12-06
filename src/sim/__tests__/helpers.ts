import { cloneConfig, type HerdConfig } from "../config";
import { createHerd, stepHerd, type Herd, type PressureSource } from "../herd";
import { createWorld, type World } from "../world";

export const DT = 1 / 30;

/** Config with randomness that would blur a behaviour test switched off. */
export function testConfig(overrides: Partial<HerdConfig> = {}): HerdConfig {
  return cloneConfig({
    calfFraction: 0,
    strayFraction: 0,
    freshFraction: 0,
    paceSpread: 0,
    grazeSpeed: 0,
    wanderWeight: 0,
    initialGroups: 1,
    weanerFraction: 0,
    breakRate: 0,
    millWeight: 0,
    ...overrides,
  });
}

export interface Placement {
  x: number;
  z: number;
  heading?: number;
  temperament?: number;
}

/** Herd with animals at exact positions; everything else as createHerd sets it. */
export function placedHerd(placements: Placement[], overrides: Partial<HerdConfig> = {}, world?: World): Herd {
  const config = testConfig({ count: placements.length, ...overrides });
  const herd = createHerd(config, world ?? createWorld(), 7);
  placements.forEach((p, i) => {
    herd.x[i] = p.x;
    herd.z[i] = p.z;
    herd.heading[i] = p.heading ?? 0;
    herd.temperament[i] = p.temperament ?? 0;
    herd.speed[i] = 0;
    herd.drive[i] = 0;
    herd.agitation[i] = 0;
  });
  return herd;
}

/** A compact, settled block of animals all facing `heading`. */
export function blockOf(count: number, cx: number, cz: number, spacing = 2.4, heading = 0): Placement[] {
  const side = Math.ceil(Math.sqrt(count));
  const out: Placement[] = [];
  for (let i = 0; i < count; i++) {
    const r = Math.floor(i / side);
    const c = i % side;
    out.push({
      x: cx + (c - (side - 1) / 2) * spacing + ((r % 2) * spacing) / 2,
      z: cz + (r - (side - 1) / 2) * spacing,
      heading,
    });
  }
  return out;
}

export function stationary(x: number, z: number): PressureSource {
  return { x, z, vx: 0, vz: 0, pressure: 1 };
}

export function run(herd: Herd, seconds: number, sources: (t: number) => PressureSource[] = () => []): void {
  const steps = Math.round(seconds / DT);
  for (let s = 0; s < steps; s++) stepHerd(herd, sources(herd.time), DT);
}

export function centroid(herd: Herd): { x: number; z: number } {
  let x = 0, z = 0;
  for (let i = 0; i < herd.count; i++) {
    x += herd.x[i];
    z += herd.z[i];
  }
  return { x: x / herd.count, z: z / herd.count };
}

export function headingDeg(herd: Herd, i: number): number {
  return (herd.heading[i] * 180) / Math.PI;
}
