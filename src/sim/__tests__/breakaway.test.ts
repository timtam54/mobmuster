import { describe, expect, it } from "vitest";
import { BREAK_ALERT, BREAK_BOLT, BREAK_NONE, BREAK_RETURN, WEANER } from "../breakaway";
import { HERD_CONFIG } from "../config";
import { stepHerd, type Herd } from "../herd";
import { blockOf, DT, placedHerd, run, stationary } from "./helpers";

const EAST = Math.PI / 2; // forward = (sin h, cos h)

/** A settled block of 30 with one keen weaner placed on its east edge. */
function mobWithTester(overrides = {}): { herd: Herd; tester: number } {
  // breakHardChance high so breaks are committed bolts unless a test says otherwise.
  const herd = placedHerd([...blockOf(30, 0, -40), { x: 9, z: -40, heading: EAST }], { breakRate: 0.4, breakHardChance: 5, ...overrides });
  const tester = herd.count - 1;
  herd.brk.ageClass[tester] = WEANER;
  herd.brk.tendency.fill(0);
  herd.brk.tendency[tester] = 1;
  return { herd, tester };
}

function bolt(herd: Herd, i: number, dirX: number, dirZ: number, hard = true) {
  herd.brk.state[i] = BREAK_BOLT;
  herd.brk.hard[i] = hard ? 1 : 0;
  herd.brk.spillDist[i] = 20;
  herd.brk.dirX[i] = dirX;
  herd.brk.dirZ[i] = dirZ;
  herd.brk.originX[i] = herd.x[i];
  herd.brk.originZ[i] = herd.z[i];
  herd.brk.timer[i] = 0;
}

describe("breakaways", () => {
  it("a keen weaner on the open edge tests a rider pressing in: tell first, then a bolt", () => {
    const { herd, tester } = mobWithTester();
    const seen: number[] = [];
    run(herd, 40, () => {
      seen.push(herd.brk.state[tester]);
      return [stationary(22, -40)];
    });
    const kinds = herd.brk.events.filter((e) => e.animal === tester).map((e) => e.kind);
    expect(kinds).toContain("alert");
    expect(kinds).toContain("break");
    expect(kinds.indexOf("alert")).toBeLessThan(kinds.indexOf("break"));
    // The tell lasted at least the configured minimum before the bolt.
    const alertSteps = seen.filter((s) => s === BREAK_ALERT).length;
    expect(alertSteps / 30).toBeGreaterThanOrEqual(HERD_CONFIG.breakAlertMin - 0.1);
  });

  it("animals in the middle of the mob almost never break", () => {
    const herd = placedHerd(blockOf(49, 0, -40), { breakRate: 0.4 });
    herd.brk.tendency.fill(1);
    // Middle animal of the 7x7 block.
    const middle = 24;
    run(herd, 30, () => [stationary(14, -40)]);
    expect(herd.brk.events.filter((e) => e.animal === middle && e.kind === "break")).toHaveLength(0);
  });

  it("easing off during the tell defuses the break", () => {
    const { herd, tester } = mobWithTester();
    herd.brk.state[tester] = BREAK_ALERT;
    herd.brk.timer[tester] = 3;
    herd.brk.dirX[tester] = 1;
    herd.brk.dirZ[tester] = 0;
    run(herd, 1, () => [stationary(200, 200)]);
    expect(herd.brk.state[tester]).toBe(BREAK_NONE);
    expect(herd.brk.stats.settled).toBe(1);
    expect(herd.brk.stats.breaks).toBe(0);
  });

  it("heading a bolter off turns it back to the mob, and it learns", () => {
    const { herd, tester } = mobWithTester();
    herd.x[tester] = 25;
    bolt(herd, tester, 1, 0);
    const before = herd.brk.tendency[tester];
    // Rider out in front of it, on its escape line (counts once it's been running a second).
    run(herd, 1.6, () => [stationary(45, -40)]);
    expect(herd.brk.state[tester]).toBe(BREAK_RETURN);
    expect(herd.brk.stats.turned).toBe(1);
    expect(herd.brk.tendency[tester]).toBeCloseTo(before * HERD_CONFIG.breakTurnLearn, 5);
    // Rider holds the outside; it goes back in and settles.
    run(herd, 40, () => [stationary(45, -40)]);
    expect(herd.brk.state[tester]).toBe(BREAK_NONE);
    expect(herd.x[tester]).toBeLessThan(15);
    expect(herd.brk.events.some((e) => e.animal === tester && e.kind === "rejoined")).toBe(true);
  });

  it("a rider chasing from behind doesn't turn it: it has to be headed", () => {
    const { herd, tester } = mobWithTester();
    herd.x[tester] = 25;
    bolt(herd, tester, 1, 0);
    run(herd, 3, () => [{ x: herd.x[tester] - 8, z: -40, vx: 6, vz: 0, pressure: 1 }]);
    expect(herd.brk.state[tester]).toBe(BREAK_BOLT);
    expect(herd.brk.stats.turned).toBe(0);
  });

  it("a weaner that blows out and is left alone pulls up about 50 m off and settles, no bolder", () => {
    const { herd, tester } = mobWithTester();
    herd.x[tester] = 25;
    herd.brk.tendency[tester] = 0.3;
    bolt(herd, tester, 1, 0);
    run(herd, HERD_CONFIG.breakMaxTime + 3);
    expect(herd.brk.stats.escaped).toBe(1);
    expect(herd.brk.stray[tester]).toBe(1);
    expect(herd.brk.tendency[tester]).toBeCloseTo(0.3, 5);
    expect(herd.x[tester] - 25).toBeGreaterThan(35);
    expect(herd.x[tester] - 25).toBeLessThan(HERD_CONFIG.breakEscapeDistance + 15);
    expect(herd.agitation[tester]).toBeLessThan(0.35);
  });

  it("chasing a blow-out from behind chases it further and makes it bolder", () => {
    const { herd, tester } = mobWithTester();
    herd.x[tester] = 25;
    herd.brk.tendency[tester] = 0.3;
    bolt(herd, tester, 1, 0);
    // Chase it until it pulls up (keep chasing and it just goes again).
    for (let t = 0; t < 60 && herd.brk.stats.escaped === 0; t += DT) {
      stepHerd(herd, [{ x: herd.x[tester] - 9, z: herd.z[tester], vx: 6, vz: 0, pressure: 1 }], DT);
    }
    expect(herd.brk.stats.escaped).toBe(1);
    expect(herd.x[tester] - 25).toBeGreaterThan(HERD_CONFIG.breakEscapeDistance * 1.5);
    expect(herd.brk.tendency[tester]).toBeCloseTo(0.3 + HERD_CONFIG.breakEscapeLearn, 5);
  });

  it("a settled stray brought back quietly learns its lesson", () => {
    // Break chance near zero so the test is only about fetching it back.
    const { herd, tester } = mobWithTester({ breakRate: 1e-9 });
    // Standing off the mob, settled.
    herd.x[tester] = 40;
    herd.brk.stray[tester] = 1;
    herd.brk.tendency[tester] = 0.8;
    herd.agitation[tester] = 0;
    // Rider walks round behind it and eases it back towards the mob.
    run(herd, 60, () => [{ x: Math.max(herd.x[tester] + 14, 25), z: -40, vx: -1, vz: 0, pressure: 0.9 }]);
    expect(herd.brk.stray[tester]).toBe(0);
    expect(herd.brk.stats.fetched).toBe(1);
    expect(herd.brk.tendency[tester]).toBeCloseTo(0.8 * HERD_CONFIG.breakTurnLearn, 5);
  });

  it("a bolter gallops, and slows as it tires", () => {
    const { herd, tester } = mobWithTester();
    herd.x[tester] = 25;
    bolt(herd, tester, 1, 0);
    let peak = 0;
    run(herd, 6, () => {
      peak = Math.max(peak, herd.speed[tester]);
      return [];
    });
    expect(peak).toBeGreaterThan(HERD_CONFIG.runSpeed * 0.75);
    herd.brk.stamina[tester] = 0.05;
    run(herd, 4);
    expect(herd.speed[tester]).toBeLessThan(HERD_CONFIG.trotThreshold * 1.3);
  });

  it("cattle that have settled in the mob test far less often", () => {
    const breaksWith = (calm: number) => {
      let total = 0;
      for (let seed = 0; seed < 6; seed++) {
        const herd = placedHerd(blockOf(36, 0, -40), { breakRate: 0.4 });
        herd.rng = (() => {
          let a = seed + 1;
          return () => ((a = (a * 16807) % 2147483647) / 2147483647);
        })();
        herd.brk.tendency.fill(0.6);
        herd.brk.calm.fill(calm);
        run(herd, 20, () => [stationary(13, -40)]);
        total += herd.brk.stats.breaks;
      }
      return total;
    };
    expect(breaksWith(HERD_CONFIG.breakSettleTime * 2.5)).toBeLessThan(breaksWith(0) * 0.4);
  });

  it("most breaks from a quiet weaner are spills that drift back by themselves", () => {
    const { herd, tester } = mobWithTester({ breakHardChance: 0 });
    herd.x[tester] = 12;
    bolt(herd, tester, 1, 0, false);
    run(herd, 30);
    expect(herd.brk.stats.turned).toBe(0);
    expect(herd.brk.stats.escaped).toBe(0);
    expect(herd.brk.state[tester]).toBe(BREAK_NONE);
    // Went out, came back near the mob.
    expect(herd.x[tester]).toBeLessThan(20);
    expect(herd.brk.events.some((e) => e.animal === tester && e.kind === "rejoined")).toBe(true);
  });

  it("a rider holding the side a spill is heading for turns it early, as a small lesson", () => {
    const { herd, tester } = mobWithTester({ breakHardChance: 0 });
    herd.x[tester] = 12;
    bolt(herd, tester, 1, 0, false);
    run(herd, 1.5, () => [stationary(30, -40)]);
    expect(herd.brk.state[tester]).toBe(BREAK_RETURN);
    expect(herd.brk.tendency[tester]).toBeCloseTo(0.85, 5);
  });

  it("calves only ever spill", () => {
    const { herd, tester } = mobWithTester({ breakHardChance: 5 });
    herd.brk.ageClass[tester] = 2; // CALF
    herd.brk.state[tester] = BREAK_ALERT;
    herd.brk.timer[tester] = 0.01;
    run(herd, 0.2, () => [stationary(22, -40)]);
    expect(herd.brk.hard[tester]).toBe(0);
    expect(herd.brk.stats.spills).toBe(1);
  });
});

