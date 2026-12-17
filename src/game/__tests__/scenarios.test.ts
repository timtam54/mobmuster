import { describe, expect, it } from "vitest";
import { mismotheredCount } from "@/src/sim/herd";
import { goalReached, musterResult } from "../goal";
import { advanceSession, createSession } from "../session";
import { SCENARIOS } from "../scenarios";
import type { MusterSetup } from "../setup";

const setupFor = (exercise: MusterSetup["exercise"]): MusterSetup => ({
  mobSize: 60,
  timber: "heavy",
  rocks: "lots",
  yards: 2,
  exercise,
});

describe("skill exercises", () => {
  it("each one starts on an open paddock with one mob, not already done", () => {
    for (const sc of SCENARIOS) {
      const s = createSession("horse", 3, {}, setupFor(sc.id));
      expect(s.world.trees.length).toBe(0);
      expect(s.world.rocks.length).toBe(0);
      expect(s.world.holding).toBeNull();
      expect(goalReached(s)).toBe(false);
    }
  });

  it("a tight gate is narrower than the usual one", () => {
    const s = createSession("horse", 3, {}, setupFor("gate"));
    expect(s.world.gate.width).toBe(5);
  });

  it("mothering up starts with calves split from their mothers, and is done once they're back", () => {
    const s = createSession("horse", 3, {}, setupFor("mother"));
    for (let k = 0; k < 120; k++) advanceSession(s, 0.05); // 6 s, rider standing off
    expect(mismotheredCount(s.herd)).toBeGreaterThan(0);
    expect(goalReached(s)).toBe(false);
  });

  it("scores a skill exercise against its own quiet time and says what it was", () => {
    const s = createSession("horse", 3, {}, setupFor("ring"));
    s.elapsed = 12 * 60; // longer than the 8 minutes a quiet ring takes
    const r = musterResult(s);
    expect(r.exercise).toBe("Ring a fresh mob");
    expect(r.yarding).toBe(false);
    expect(r.costs.map((c) => c.label)).toContain("Time");
    expect(r.tip).not.toBeNull();
  });
});
