import { describe, expect, it } from "vitest";
import { HERD_CONFIG } from "../config";
import { createHerd, GRAZING, stepHerd, TROTTING, WALKING, yardedCount, type Herd, type PressureSource } from "../herd";
import { measureHerd } from "../metrics";
import { createWorld, inRect } from "../world";
import { blockOf, centroid, DT, placedHerd, run, stationary } from "./helpers";

const NORTH = Math.PI; // forward = (sin h, cos h); north is -z

describe("flight zone", () => {
  it("moves an animal away when the rider is inside its flight zone", () => {
    const herd = placedHerd([{ x: 0, z: 0, heading: 0 }]);
    run(herd, 4, () => [stationary(0, -8)]);
    expect(herd.z[0]).toBeGreaterThan(3);
    expect(herd.state[0]).toBe(WALKING);
  });

  it("ignores a rider outside the flight zone", () => {
    const herd = placedHerd([{ x: 0, z: 0, heading: 0 }]);
    run(herd, 10, () => [stationary(0, -HERD_CONFIG.flightRadius - 10)]);
    expect(Math.hypot(herd.x[0], herd.z[0])).toBeLessThan(0.5);
    expect(herd.state[0]).toBe(GRAZING);
  });

  it("settles and goes back to grazing once pressure stops", () => {
    const herd = placedHerd([{ x: 0, z: 0, heading: 0 }]);
    run(herd, 3, () => [stationary(0, -6)]);
    expect(herd.speed[0]).toBeGreaterThan(0.8);
    run(herd, 60);
    expect(herd.speed[0]).toBeLessThan(HERD_CONFIG.grazeThreshold);
    expect(herd.state[0]).toBe(GRAZING);
  });

  it("gives fresh cattle a bigger flight zone", () => {
    const quiet = placedHerd([{ x: 0, z: 0, temperament: 0 }]);
    const fresh = placedHerd([{ x: 0, z: 0, temperament: 1 }]);
    const rider = () => [stationary(0, -20)];
    run(quiet, 4, rider);
    run(fresh, 4, rider);
    expect(Math.hypot(quiet.x[0], quiet.z[0])).toBeLessThan(0.5);
    expect(fresh.z[0]).toBeGreaterThan(2);
  });
});

describe("point of balance", () => {
  it("rider behind the shoulder drives the animal forward along its heading", () => {
    const herd = placedHerd([{ x: 0, z: 0, heading: 0 }]);
    run(herd, 4, () => [stationary(0, -8)]);
    expect(herd.z[0]).toBeGreaterThan(3);
    expect(Math.abs(herd.x[0])).toBeLessThan(1);
    expect(Math.abs(herd.heading[0])).toBeLessThan(0.35);
  });

  it("rider ahead of the shoulder stops the animal and turns it back", () => {
    const herd = placedHerd([{ x: 0, z: 0, heading: 0 }]);
    let maxForward = 0;
    run(herd, 6, () => {
      maxForward = Math.max(maxForward, herd.z[0]);
      return [stationary(0, 8)];
    });
    // It never walks on towards the rider...
    expect(maxForward).toBeLessThan(0.5);
    // ...turns round and moves off the other way.
    expect(Math.cos(herd.heading[0])).toBeLessThan(-0.7);
    expect(herd.z[0]).toBeLessThan(-1);
  });

  it("approach angle steers the animal: rider on the left wing pushes it right and vice versa", () => {
    // Facing +z, the animal's left is +x.
    const fromLeft = placedHerd([{ x: 0, z: 0, heading: 0 }]);
    const fromRight = placedHerd([{ x: 0, z: 0, heading: 0 }]);
    run(fromLeft, 4, () => [stationary(5, -5)]);
    run(fromRight, 4, () => [stationary(-5, -5)]);
    expect(fromLeft.x[0]).toBeLessThan(-0.5);
    expect(fromRight.x[0]).toBeGreaterThan(0.5);
    // Both still go forward rather than straight sideways.
    expect(fromLeft.z[0]).toBeGreaterThan(1);
    expect(fromRight.z[0]).toBeGreaterThan(1);
  });
});

describe("mob behaviour", () => {
  /** Rider holds a set distance behind the mob, matching its pace. */
  function steadyFromBehind(herd: Herd, dirX: number, dirZ: number, gap: number) {
    const rider = { x: 0, z: 0 };
    let init = false;
    return (): PressureSource[] => {
      const c = centroid(herd);
      const m = measureHerd(herd);
      const tx = c.x - dirX * (m.spread * 1.6 + gap);
      const tz = c.z - dirZ * (m.spread * 1.6 + gap);
      if (!init) {
        rider.x = tx;
        rider.z = tz;
        init = true;
      }
      const dx = tx - rider.x;
      const dz = tz - rider.z;
      const d = Math.hypot(dx, dz);
      const step = Math.min(d, 2 * DT);
      const vx = d > 0 ? (dx / d) * 2 : 0;
      const vz = d > 0 ? (dz / d) * 2 : 0;
      if (d > 0) {
        rider.x += (dx / d) * step;
        rider.z += (dz / d) * step;
      }
      return [{ x: rider.x, z: rider.z, vx, vz, pressure: 1 }];
    };
  }

  /** Rider tears back and forth through the middle of the mob at bike top speed. */
  function chargeThrough(herd: Herd) {
    const rider = { x: 0, z: 0, dir: 1 };
    let init = false;
    return (): PressureSource[] => {
      const c = centroid(herd);
      if (!init) {
        rider.x = c.x - 30;
        rider.z = c.z;
        init = true;
      }
      if (rider.x > c.x + 30) rider.dir = -1;
      if (rider.x < c.x - 30) rider.dir = 1;
      rider.x += rider.dir * 11 * DT;
      rider.z += (c.z - rider.z) * 0.05;
      return [{ x: rider.x, z: rider.z, vx: rider.dir * 11, vz: 0, pressure: 1 }];
    };
  }

  it("steady pressure from behind moves the mob as one and keeps it calm", () => {
    const herd = placedHerd(blockOf(50, 0, -60));
    const start = centroid(herd);
    let maxAg = 0;
    const rider = steadyFromBehind(herd, 0, 1, 8);
    run(herd, 60, () => {
      for (let i = 0; i < herd.count; i++) maxAg = Math.max(maxAg, herd.agitation[i]);
      return rider();
    });
    const m = measureHerd(herd);
    expect(centroid(herd).z - start.z).toBeGreaterThan(25);
    expect(m.groups[0].size / herd.count).toBeGreaterThanOrEqual(0.9);
    expect(maxAg).toBeLessThan(HERD_CONFIG.scatterThreshold);
  }, 30000);

  it("fast, close pressure stirs the mob up, sets it trotting and splits it", () => {
    const herd = placedHerd(blockOf(50, 0, -40));
    let maxAg = 0;
    let maxTrotting = 0;
    const rider = chargeThrough(herd);
    run(herd, 20, () => {
      let trotting = 0;
      for (let i = 0; i < herd.count; i++) {
        maxAg = Math.max(maxAg, herd.agitation[i]);
        if (herd.state[i] === TROTTING) trotting++;
      }
      maxTrotting = Math.max(maxTrotting, trotting);
      return rider();
    });
    const m = measureHerd(herd);
    expect(maxAg).toBeGreaterThan(HERD_CONFIG.scatterThreshold);
    expect(maxTrotting).toBeGreaterThan(10);
    expect(m.groups.length).toBeGreaterThan(1);
    expect(m.groups[0].size / herd.count).toBeLessThan(0.85);
  });

  it("a driven mob strings out behind its leaders", () => {
    const herd = placedHerd(blockOf(50, 0, -60));
    // Give the mob some faster walkers.
    for (let i = 0; i < herd.count; i++) herd.pace[i] = 0.85 + (i % 7) * 0.05;
    const before = measureHerd(herd).groups[0].elongation;
    run(herd, 60, steadyFromBehind(herd, 0, 1, 8));
    const after = measureHerd(herd).groups[0].elongation;
    expect(after).toBeGreaterThan(before * 1.3);
  });
});

describe("fences and gate", () => {
  it("never lets an animal through a fence, even under hard pressure", () => {
    const world = createWorld();
    const herd = createHerd({ ...HERD_CONFIG }, world, 11);
    const p = world.paddock;
    for (let s = 0; s < 120 / DT; s++) {
      const t = s * DT;
      // Rider sweeps big fast circles, driving cattle into fences and corners.
      const a = t * 0.12;
      const rx = Math.cos(a) * 110;
      const rz = Math.sin(a) * 110;
      stepHerd(herd, [{ x: rx, z: rz, vx: -Math.sin(a) * 13, vz: Math.cos(a) * 13, pressure: 1.5 }], DT);
      for (let i = 0; i < herd.count; i++) {
        const inside = inRect(p, herd.x[i], herd.z[i]) || inRect(world.yard, herd.x[i], herd.z[i]);
        if (!inside) throw new Error(`animal ${i} escaped at t=${t.toFixed(1)}: ${herd.x[i]}, ${herd.z[i]}`);
      }
    }
  }, 60000); // two minutes of a full mob driven hard: slow on a busy machine

  it("a mob pushed steadily at the gate funnels through into the yard", () => {
    const herd = placedHerd(blockOf(30, 0, -120, 2.4, NORTH));
    const rider = { x: 0, z: -90 };
    run(herd, 150, () => {
      // Follow the tail of the mob still in the paddock, staying ~10 m back.
      let tail = -Infinity;
      for (let i = 0; i < herd.count; i++) if (!herd.yarded[i]) tail = Math.max(tail, herd.z[i]);
      const target = Number.isFinite(tail) ? Math.min(tail + 10, -90) : -140;
      const dz = target - rider.z;
      const vz = Math.sign(dz) * Math.min(1.5, Math.abs(dz) / DT);
      rider.z += vz * DT;
      rider.x += (centroid(herd).x - rider.x) * 0.02;
      return [{ x: rider.x, z: rider.z, vx: 0, vz, pressure: 1 }];
    });
    expect(yardedCount(herd)).toBeGreaterThanOrEqual(Math.ceil(herd.count * 0.8));
  });
});

describe("determinism and setup", () => {
  it("the same seed gives the same herd and the same result", () => {
    const a = createHerd({ ...HERD_CONFIG }, createWorld(), 42);
    const b = createHerd({ ...HERD_CONFIG }, createWorld(), 42);
    const src = [stationary(0, 0)];
    for (let s = 0; s < 300; s++) {
      stepHerd(a, src, DT);
      stepHerd(b, src, DT);
    }
    expect(Array.from(a.x)).toEqual(Array.from(b.x));
    expect(Array.from(a.z)).toEqual(Array.from(b.z));
  });

  it("starts as scattered grazing groups inside the paddock, clear of the gate", () => {
    const world = createWorld();
    const herd = createHerd({ ...HERD_CONFIG }, world, 5);
    const m = measureHerd(herd);
    expect(herd.count).toBe(HERD_CONFIG.count);
    expect(m.grazing).toBe(herd.count);
    expect(m.groups.length).toBeGreaterThanOrEqual(HERD_CONFIG.initialGroups);
    for (let i = 0; i < herd.count; i++) {
      expect(inRect(world.paddock, herd.x[i], herd.z[i])).toBe(true);
      expect(Math.hypot(herd.x[i] - world.gate.x, herd.z[i] - world.gate.z)).toBeGreaterThan(60);
    }
  });
});
