import { describe, expect, it } from "vitest";
import { createSession } from "@/src/game/session";
import { GRAZING, TROTTING, WALKING } from "@/src/sim/herd";
import { GAIT_BEATS, herdMix, hoofPattern, isMismotheredCalf, mobCallRate } from "../soundscapeLogic";

function quietMob() {
  const s = createSession("horse", 3, {}, { mobSize: 30, timber: "none", rocks: "none", yards: 1, exercise: "paddock", water: false });
  const h = s.herd;
  for (let i = 0; i < h.count; i++) {
    h.x[i] = 40 + (i % 6) * 2;
    h.z[i] = Math.floor(i / 6) * 2;
    h.speed[i] = 0;
    h.state[i] = GRAZING;
    h.agitation[i] = 0;
    h.mumLost[i] = 0;
  }
  return s;
}

describe("horse footfalls", () => {
  it("is silent standing and picks the gait from speed", () => {
    expect(hoofPattern(0)).toBeNull();
    expect(hoofPattern(1.7)?.gait).toBe("walk");
    expect(hoofPattern(3.6)?.gait).toBe("trot");
    expect(hoofPattern(6)?.gait).toBe("canter");
    expect(hoofPattern(10)?.gait).toBe("gallop");
  });

  it("walks four even beats, trots two diagonal pairs, canters three, gallops four", () => {
    expect(GAIT_BEATS.walk.map((b) => b.at)).toEqual([0, 0.25, 0.5, 0.75]);
    const loudTrot = GAIT_BEATS.trot.filter((b) => b.gain >= 0.9).map((b) => b.at);
    expect(loudTrot).toEqual([0, 0.5]);
    // Canter: the diagonal pair lands together, so three distinct beats.
    const canterBeats = new Set(GAIT_BEATS.canter.map((b) => Math.round(b.at * 10)));
    expect(canterBeats.size).toBe(3);
    // Gallop: four beats bunched into the first part of the stride, then time in the air.
    const g = GAIT_BEATS.gallop.map((b) => b.at);
    expect(g).toHaveLength(4);
    expect(1 - g[3]).toBeGreaterThan(0.5);
  });

  it("quickens the footfalls as the horse goes faster", () => {
    const beatsPerSec = (v: number) => {
      const p = hoofPattern(v)!;
      return p.hz * p.beats.filter((b) => b.gain >= 0.7).length;
    };
    expect(beatsPerSec(9)).toBeGreaterThan(beatsPerSec(6));
    expect(hoofPattern(10)!.hz).toBeGreaterThan(hoofPattern(1.7)!.hz);
    expect(hoofPattern(10)!.gain).toBeGreaterThan(hoofPattern(1.7)!.gain);
  });
});

describe("the mob's hooves", () => {
  it("is quiet when the cattle are grazing", () => {
    const s = quietMob();
    const m = herdMix(s.herd, 0, 0);
    expect(m.walk).toBe(0);
    expect(m.run).toBe(0);
    expect(m.near).toBe(30);
  });

  it("walking cattle fill the walking bed, from their direction", () => {
    const s = quietMob();
    const h = s.herd;
    for (let i = 0; i < h.count; i++) {
      h.speed[i] = 1.2;
      h.state[i] = WALKING;
    }
    const m = herdMix(h, 0, 0);
    expect(m.walk).toBeGreaterThan(0.1);
    expect(m.run).toBeLessThan(0.01);
    // The mob is off to +x.
    expect(m.walkDir.x).toBeGreaterThan(0.9);
    expect(m.walkDir.focus).toBeGreaterThan(0.9);
  });

  it("running cattle are louder in the running bed, and closer is louder", () => {
    const s = quietMob();
    const h = s.herd;
    for (let i = 0; i < h.count; i++) {
      h.speed[i] = 5;
      h.state[i] = TROTTING;
    }
    const near = herdMix(h, 30, 4);
    const far = herdMix(h, -60, 4);
    expect(near.run).toBeGreaterThan(far.run);
    expect(near.run).toBeGreaterThan(near.walk);
  });

  it("all round you, the direction is vague", () => {
    const s = quietMob();
    const h = s.herd;
    for (let i = 0; i < h.count; i++) {
      const a = (i / h.count) * Math.PI * 2;
      h.x[i] = Math.sin(a) * 10;
      h.z[i] = Math.cos(a) * 10;
      h.speed[i] = 1.2;
      h.state[i] = WALKING;
    }
    expect(herdMix(h, 0, 0).walkDir.focus).toBeLessThan(0.1);
  });
});

describe("cattle calls", () => {
  it("stirred-up cattle call far more often than quiet ones", () => {
    expect(mobCallRate(0, 0)).toBe(0);
    expect(mobCallRate(40, 0.6)).toBeGreaterThan(mobCallRate(40, 0) * 3);
    expect(mobCallRate(1000, 1)).toBeLessThan(2);
  });

  it("knows a mismothered calf", () => {
    const s = quietMob();
    const h = s.herd;
    const calf = Array.from({ length: h.count }, (_, i) => i).find((i) => h.mother[i] >= 0);
    expect(calf).toBeDefined();
    expect(isMismotheredCalf(h, calf!)).toBe(false);
    h.mumLost[calf!] = 5;
    expect(isMismotheredCalf(h, calf!)).toBe(true);
  });
});
