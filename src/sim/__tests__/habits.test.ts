import { describe, expect, it } from "vitest";
import { HERD_CONFIG } from "../config";
import { createHerd, meanTrained, mismotheredCount, type PressureSource } from "../herd";
import { createWorld } from "../world";
import { blockOf, centroid, placedHerd, run, stationary } from "./helpers";

describe("ringing trains the mob", () => {
  it("a mob that's been rung learns, and trained cattle test the rider far less", () => {
    // Ring a mob for two minutes: it should come away trained.
    const herd = placedHerd(blockOf(49, 0, 0, 2.4), { millWeight: HERD_CONFIG.millWeight });
    run(herd, 120, (t) => {
      const a = (3 * t) / 24;
      return [{ x: Math.cos(a) * 24, z: Math.sin(a) * 24, vx: -Math.sin(a) * 3, vz: Math.cos(a) * 3, pressure: 0.9 }];
    });
    expect(meanTrained(herd)).toBeGreaterThan(0.3);

    // Same fresh mob, same pressure on its edge: trained vs not, count the breaks.
    const breaks = (trained: number) => {
      let total = 0;
      for (let seed = 1; seed <= 2; seed++) {
        const h = createHerd({ ...HERD_CONFIG, initialGroups: 1, strayFraction: 0, freshFraction: 1, weanerFraction: 1 }, createWorld(), seed);
        h.trained.fill(trained);
        const c = centroid(h);
        // Steady, moderate pressure on one side (not so hard that every animal breaks regardless).
        run(h, 40, () => [{ x: c.x + 30, z: c.z, vx: 0, vz: 0, pressure: 0.9 }]);
        total += h.brk.stats.breaks + h.brk.stats.spills;
      }
      return total;
    };
    // Up close and hard, even trained cattle spill; under steady, moderate pressure they barely test.
    expect(breaks(1)).toBeLessThan(breaks(0) * 0.3);
  }, 60000);
});

describe("rolling the lead", () => {
  it("getting out in front of a fast lead rolls it back, and it comes away slower for good", () => {
    // A walking line heading north (-z), the front one fast.
    const herd = placedHerd(
      Array.from({ length: 12 }, (_, k) => ({ x: (k % 2) * 2, z: k * 2.5, heading: Math.PI })),
      { followWeight: HERD_CONFIG.followWeight },
    );
    for (let i = 0; i < herd.count; i++) herd.drive[i] = 0.8;
    herd.pace[0] = 1.5;
    const before = herd.pace[0];
    // Rider sits up ahead of the lead's shoulder.
    run(herd, 12, () => [{ x: 6, z: herd.z[0] - 10, vx: 0, vz: 0, pressure: 1 } as PressureSource]);
    expect(herd.leadRolls).toBeGreaterThan(0);
    expect(herd.pace[0]).toBeLessThan(before);
  });
});

describe("mothering", () => {
  it("left alone, a cow walks back for her lost calf; pushing her slows the mothering up", () => {
    const setup = () => {
      const herd = placedHerd([{ x: 0, z: 0 }, { x: 40, z: 0 }]);
      herd.mother[1] = 0;
      herd.brk.ageClass[1] = 2;
      return herd;
    };
    const apart = (h: ReturnType<typeof setup>) => Math.hypot(h.x[0] - h.x[1], h.z[0] - h.z[1]);
    const quiet = setup();
    run(quiet, 8);
    expect(mismotheredCount(quiet)).toBe(1);
    run(quiet, 22);
    // A rider sitting on the cow, between her and the calf.
    const pushed = setup();
    run(pushed, 30, () => [stationary(pushed.x[0] + 6, pushed.z[0])]);
    expect(apart(quiet)).toBeLessThan(6);
    expect(apart(pushed)).toBeGreaterThan(apart(quiet) + 8);
  });
});

describe("wanting to go somewhere", () => {
  it("cattle left alone drift to the dam and drink at its edge, never in it", () => {
    const world = createWorld({ water: true, seed: 4 });
    const dam = world.water[0];
    const herd = placedHerd(blockOf(9, dam.x + 70, dam.z, 2.4), {}, world);
    const start = Math.hypot(centroid(herd).x - dam.x, centroid(herd).z - dam.z);
    run(herd, 240);
    const end = Math.hypot(centroid(herd).x - dam.x, centroid(herd).z - dam.z);
    expect(end).toBeLessThan(start - 30);
    for (let i = 0; i < herd.count; i++) expect(Math.hypot(herd.x[i] - dam.x, herd.z[i] - dam.z)).toBeGreaterThanOrEqual(dam.radius - 0.01);
  }, 30000);

  it("a mob being worked goes where it's pushed, not off to the dam", () => {
    const dam = createWorld({ water: true, seed: 4 }).water[0];
    // A mob 50 m from the dam, walked on from behind for 2 minutes, with and without the dam there.
    const push = (water: boolean) => {
      const herd = placedHerd(blockOf(25, dam.x + 50, dam.z, 2.4, 0), { shadeDelay: 10 }, createWorld({ water, seed: 4 }));
      run(herd, 120, () => {
        const c = centroid(herd);
        return [{ x: c.x, z: c.z - 18, vx: 0, vz: 1.1, pressure: 1 }];
      });
      return centroid(herd);
    };
    const withDam = push(true);
    const noDam = push(false);
    expect(Math.hypot(withDam.x - noDam.x, withDam.z - noDam.z)).toBeLessThan(5);
  }, 30000);

  it("cattle that reach the dam stop there instead of milling round it", () => {
    const world = createWorld({ water: true, seed: 4 });
    const dam = world.water[0];
    const herd = placedHerd(blockOf(25, dam.x + 70, dam.z, 2.4), {}, world);
    run(herd, 400);
    let moving = 0;
    for (let i = 0; i < herd.count; i++) if (herd.speed[i] > 0.6) moving++;
    expect(moving).toBeLessThan(herd.count * 0.2);
  }, 30000);

  it("a mob that's been walking strung keeps walking after the pressure stops", () => {
    const walkFor = (momentumGain: number) => {
      const herd = placedHerd(
        Array.from({ length: 16 }, (_, k) => ({ x: (k % 2) * 2, z: k * 2.6, heading: Math.PI })),
        { momentumGain, followWeight: HERD_CONFIG.followWeight, alignmentWeight: HERD_CONFIG.alignmentWeight },
      );
      // Walk them on from behind for a minute, then leave them.
      run(herd, 60, () => {
        let tail = -Infinity;
        for (let i = 0; i < herd.count; i++) tail = Math.max(tail, herd.z[i]);
        return [{ x: 1, z: tail + 12, vx: 0, vz: -1.2, pressure: 1 }];
      });
      run(herd, 120);
      // How keen they still are to walk, two minutes after the rider stopped.
      let d = 0;
      for (let i = 0; i < herd.count; i++) d += herd.drive[i];
      return d / herd.count;
    };
    expect(walkFor(HERD_CONFIG.momentumGain)).toBeGreaterThan(walkFor(0));
  }, 30000);
});

describe("Clancy's observations", () => {
  it("once they're being moved, the whole mob counts as worked, not just the cattle near the rider", () => {
    // A camped mob (left alone a long while). The rider only reaches the near end (15 m here), like
    // working the tail of a big mob: the far end must stop wanting water and shade too.
    const leftAlone = (handledSpread: number) => {
      const herd = placedHerd(blockOf(49, 0, 0, 2.4), { workedDistance: 15, handledSpread });
      herd.idle.fill(300);
      run(herd, 20, () => [{ x: -22, z: 0, vx: 0.5, vz: 0, pressure: 1 }]);
      return Math.max(...herd.idle);
    };
    // Well under the 45 s before cattle head for water, right across the mob.
    expect(leftAlone(HERD_CONFIG.handledSpread)).toBeLessThan(HERD_CONFIG.shadeDelay * 0.5);
    // Without it, the far end still counts as left alone.
    expect(leftAlone(1e6)).toBeGreaterThan(300);
  }, 60000);

  it("mobs within about 80 m draw together into one; further apart they don't", () => {
    const gap = (apart: number) => {
      const herd = placedHerd([...blockOf(16, -apart / 2, 0, 2.4), ...blockOf(16, apart / 2, 0, 2.4)]);
      run(herd, 150);
      let a = 0, b = 0;
      for (let i = 0; i < 16; i++) a += herd.x[i];
      for (let i = 16; i < 32; i++) b += herd.x[i];
      return (b - a) / 16;
    };
    expect(gap(60)).toBeLessThan(25);
    expect(gap(120)).toBeGreaterThan(100);
  }, 60000);
});
