import { describe, expect, it } from "vitest";
import { HERD_CONFIG } from "../config";
import type { Herd, PressureSource } from "../herd";
import { stepHerd } from "../herd";
import { blockOf, centroid, DT, placedHerd, run } from "./helpers";

/** Rider orbiting (cx, cz) at radius r and speed v; dir +1 or -1. */
function orbiter(cx: number, cz: number, r: number, v: number, dir: number) {
  let a = 0;
  return (t: number): PressureSource[] => {
    a = (dir * v * t) / r;
    return [
      {
        x: cx + Math.cos(a) * r,
        z: cz + Math.sin(a) * r,
        vx: -Math.sin(a) * v * dir,
        vz: Math.cos(a) * v * dir,
        pressure: 0.9,
      },
    ];
  };
}

/** Mean angular velocity of the herd around its own centroid (rad/s, sign = direction). */
function spin(herd: Herd): number {
  const c = centroid(herd);
  let w = 0;
  for (let i = 0; i < herd.count; i++) {
    const ax = herd.x[i] - c.x;
    const az = herd.z[i] - c.z;
    const r2 = ax * ax + az * az || 1;
    const vx = Math.sin(herd.heading[i]) * herd.speed[i];
    const vz = Math.cos(herd.heading[i]) * herd.speed[i];
    w += (ax * vz - az * vx) / r2;
  }
  return w / herd.count;
}

describe("milling (ringing)", () => {
  const ringed = (millWeight: number, dir: number) => {
    const herd = placedHerd(blockOf(64, 0, 0, 2.4), { millWeight });
    const start = centroid(herd);
    const rider = orbiter(0, 0, 24, 3, dir);
    run(herd, 60, rider);
    const s = spin(herd);
    const end = centroid(herd);
    return { s, drift: Math.hypot(end.x - start.x, end.z - start.z) };
  };

  it("a rider circling the mob sets it milling the same way round", () => {
    const cw = ringed(HERD_CONFIG.millWeight, 1);
    const ccw = ringed(HERD_CONFIG.millWeight, -1);
    expect(cw.s).toBeGreaterThan(0.02);
    expect(ccw.s).toBeLessThan(-0.02);
  });

  it("milling holds the mob in place instead of pushing it away", () => {
    const withMill = ringed(HERD_CONFIG.millWeight, 1);
    const without = ringed(0, 1);
    expect(withMill.s).toBeGreaterThan(Math.abs(without.s) * 2);
    expect(withMill.drift).toBeLessThan(25);
  });

  it("the ring keeps turning for a while after the rider stops", () => {
    const herd = placedHerd(blockOf(64, 0, 0, 2.4), { millWeight: HERD_CONFIG.millWeight });
    run(herd, 40, orbiter(0, 0, 24, 3, 1));
    run(herd, 4);
    expect(spin(herd)).toBeGreaterThan(0.01);
  });
});

describe("no ringing without a rider going round them", () => {
  it("riding straight past a mob doesn't set it ringing", () => {
    const herd = placedHerd(blockOf(64, 0, 0, 2.4), { millWeight: HERD_CONFIG.millWeight });
    // A rider trotting past in a straight line, 20 m off the mob's centre.
    let mostRinging = 0;
    for (let k = 0; k < 40 / DT; k++) {
      const t = k * DT;
      stepHerd(herd, [{ x: -60 + 3 * t, z: 20, vx: 3, vz: 0, pressure: 0.9 }], DT);
      let n = 0;
      for (let i = 0; i < herd.count; i++) if (herd.millAmt[i] > 0.2) n++;
      mostRinging = Math.max(mostRinging, n);
    }
    expect(mostRinging).toBe(0);
  });

  it("a mob nobody is near never rings", () => {
    const herd = placedHerd(blockOf(64, 0, 0, 2.4), { millWeight: HERD_CONFIG.millWeight });
    // The rider circles a different spot, 150 m away.
    run(herd, 60, orbiter(150, 0, 24, 3, 1));
    let n = 0;
    for (let i = 0; i < herd.count; i++) if (herd.millAmt[i] > 0.05) n++;
    expect(n).toBe(0);
  });
});
