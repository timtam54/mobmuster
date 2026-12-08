import { describe, expect, it } from "vitest";
import { advanceSession, createSession } from "@/src/game/session";
import { stepHerd } from "../herd";
import { createWorld, inRect, treeBlocksSight } from "../world";
import { DT, placedHerd } from "./helpers";

describe("timber", () => {
  it("grows more trees for heavy timber, none for none, and keeps them clear of the gate", () => {
    const none = createWorld({ timber: "none", seed: 3 });
    const some = createWorld({ timber: "scattered", seed: 3 });
    const lots = createWorld({ timber: "heavy", seed: 3 });
    expect(none.trees.length).toBe(0);
    expect(some.trees.length).toBeGreaterThan(10);
    expect(lots.trees.length).toBeGreaterThan(some.trees.length * 2);
    for (const t of lots.trees) expect(Math.hypot(t.x - lots.gate.x, t.z - lots.gate.z)).toBeGreaterThan(45);
  });

  it("hides a rider behind a tree", () => {
    const w = createWorld({ timber: "scattered", seed: 3 });
    const t = w.trees[0];
    expect(treeBlocksSight(w, t.x - 20, t.z, t.x + 20, t.z)).toBe(true);
    // Out past the paddock fence there are no trees in the way.
    const out = w.paddock.maxZ + 40;
    expect(treeBlocksSight(w, -100, out, 100, out)).toBe(false);
  });

  it("never lets cattle stand inside a trunk", () => {
    const w = createWorld({ timber: "heavy", seed: 5 });
    const t = w.trees[0];
    // Drive a line of cattle straight through a tree.
    const herd = placedHerd(
      Array.from({ length: 8 }, (_, k) => ({ x: t.x - 1.5 + (k % 2) * 3, z: t.z + 14 + k * 1.5, heading: Math.PI })),
      {},
      w,
    );
    let closest = Infinity;
    for (let s = 0; s < 30 / DT; s++) {
      stepHerd(herd, [{ x: t.x, z: t.z + 30, vx: 0, vz: -1.5, pressure: 1.5 }], DT);
      for (let i = 0; i < herd.count; i++) {
        for (const tr of w.trees) closest = Math.min(closest, Math.hypot(herd.x[i] - tr.x, herd.z[i] - tr.z) - tr.trunk);
      }
    }
    expect(closest).toBeGreaterThan(0.2);
  }, 60000);
});

describe("two yards", () => {
  it("lays out a holding yard with a narrow gate into the final yard", () => {
    const w = createWorld({ yards: 2 });
    expect(w.holding).not.toBeNull();
    expect(w.innerGate!.width).toBeLessThan(w.gate.width);
    expect(w.yard.maxZ).toBe(w.holding!.minZ);
    expect(w.stages.map((s) => s.gate)).toEqual([w.gate, w.innerGate]);
  });

  it("yard work: walking the holding yard from the back puts cattle through into the next yard", () => {
    const s = createSession("horse", 11, { breakRate: 0 }, { mobSize: 40, timber: "none", rocks: "none", yards: 2, exercise: "yards" });
    const y = s.world.holding!;
    for (let i = 0; i < s.herd.count; i++) expect(inRect(y, s.herd.x[i], s.herd.z[i])).toBe(true);
    // Walk slowly up the middle of the holding yard towards the narrow gate, then wait.
    const target = { x: 0, z: y.minZ + 8 };
    for (let t = 0; t < 240; t += 1 / 30) {
      const r = s.riderState;
      const dx = target.x - r.x;
      const dz = target.z - r.z;
      const err = Math.atan2(Math.sin(Math.atan2(dx, dz) - r.heading), Math.cos(Math.atan2(dx, dz) - r.heading));
      s.controls.steer = Math.max(-1, Math.min(1, -err * 2));
      s.controls.throttle = Math.hypot(dx, dz) > 3 && r.speed < 1 ? 1 : 0;
      s.controls.brake = r.speed > 1.3 ? 1 : 0;
      advanceSession(s, 1 / 30);
    }
    let yarded = 0;
    for (let i = 0; i < s.herd.count; i++) yarded += s.herd.yarded[i];
    expect(yarded).toBeGreaterThan(s.herd.count * 0.5);
    // Nobody got back out into the paddock: its gate is shut for yard work.
    for (let i = 0; i < s.herd.count; i++) expect(inRect(s.world.paddock, s.herd.x[i], s.herd.z[i])).toBe(false);
  }, 60000);
});

describe("mob size", () => {
  it("runs a 500-head mob", () => {
    const s = createSession("horse", 2, {}, { mobSize: 500, timber: "scattered", rocks: "lots", yards: 1, exercise: "paddock" });
    expect(s.herd.count).toBe(500);
    for (let t = 0; t < 5; t += 1 / 30) advanceSession(s, 1 / 30);
    for (let i = 0; i < s.herd.count; i++) expect(Number.isFinite(s.herd.x[i])).toBe(true);
  });
});
