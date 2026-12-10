import { describe, expect, it } from "vitest";
import { musterResult } from "../goal";
import { advanceSession, createSession, type Session } from "../session";

/** A bike heading straight at a single rock 6 m ahead, at a set speed (or glancing past it). */
function rideAtRock(speed: number, offset = 0): Session {
  const s = createSession("bike", 3, { breakRate: 0 }, { mobSize: 20, timber: "none", rocks: "scattered", yards: 1, exercise: "paddock" });
  const r = s.riderState;
  r.x = 0;
  r.z = 60;
  r.heading = Math.PI; // facing -z
  r.speed = speed;
  s.world.rocks = [{ x: offset, z: 54, radius: 1.2, variant: 0, scale: 1, turn: 0 }];
  // Hold the speed on the way in.
  for (let t = 0; t < 3; t += 1 / 60) {
    s.controls.throttle = s.riderState.speed < speed ? 1 : 0;
    advanceSession(s, 1 / 60);
  }
  return s;
}

describe("crashing into trees and rocks", () => {
  it("is only a bump at a walking pace", () => {
    const s = rideAtRock(2);
    expect(s.crashes).toHaveLength(0);
    expect(Math.hypot(s.riderState.x - 0, s.riderState.z - 54)).toBeGreaterThan(1.9); // stopped at the rock, not through it
  });

  it("is a crash at a canter or trot: down for a moment and a star off", () => {
    const s = rideAtRock(5);
    expect(s.crashes).toHaveLength(1);
    expect(s.crashes[0]).toMatchObject({ kind: "rock", severity: "crash" });
    expect(s.downFor).toBeGreaterThan(0);
    // A quiet muster that would have been three stars is two.
    s.elapsed = 600;
    expect(musterResult(s).stars).toBe(2);
  });

  it("ends the muster at high speed", () => {
    const s = rideAtRock(10);
    expect(s.crashes[0]?.severity).toBe("bad");
    const r = musterResult(s);
    expect(r.stars).toBe(0);
    expect(r.endedBy?.kind).toBe("rock");
    expect(r.verdict).toMatch(/Muster over/);
  });

  it("glancing past the edge isn't a crash", () => {
    const s = rideAtRock(8, 1.9);
    expect(s.crashes).toHaveLength(0);
  });
});
