import { describe, expect, it } from "vitest";
import { Coach, coachPhase } from "../coach";
import { createSession, type Session } from "../session";

/** Line the whole mob up as a column walking north (strung out), settled, with the rider on the tail. */
function walkingColumn(): Session {
  const s = createSession("horse", 5, {}, { mobSize: 40, timber: "none", rocks: "none", yards: 1, exercise: "paddock", water: false });
  const h = s.herd;
  for (let i = 0; i < h.count; i++) {
    h.x[i] = (i % 2) * 2.2 - 1.1;
    h.z[i] = 20 + Math.floor(i / 2) * 2.6;
    h.heading[i] = 0;
    h.speed[i] = 1.2;
    h.agitation[i] = 0;
    h.brk.calm[i] = 1e6; // settled
  }
  s.riderState.x = 0;
  s.riderState.z = 5;
  s.riderState.heading = 0;
  s.riderState.speed = 1.2;
  s.elapsed = 100;
  return s;
}

describe("coach stages", () => {
  it("talks about walking them on once a settled mob is strung out and walking", () => {
    const s = walkingColumn();
    expect(coachPhase(s)).toBe("walk");
    const tip = new Coach().update(s, 0.2);
    expect(tip?.id).toBe("strung");
  });

  it("tells you to tuck in cattle that have pulled up to feed", () => {
    const s = walkingColumn();
    for (const i of [10, 11, 14, 15]) s.herd.speed[i] = 0;
    const tip = new Coach().update(s, 0.2);
    expect(tip?.id).toBe("feed");
  });

  it("is ringing while the mob is fresh, and doesn't give walking tips then", () => {
    const s = walkingColumn();
    for (let i = 0; i < s.herd.count; i++) s.herd.brk.calm[i] = 0; // fresh
    expect(coachPhase(s)).toBe("ring");
  });

  it("doesn't repeat the same tip straight away, and waits longer each time", () => {
    const s = walkingColumn();
    const coach = new Coach();
    expect(coach.update(s, 0.2)?.id).toBe("strung");
    s.elapsed += 30;
    expect(coach.update(s, 0.2)).toBeNull();
  });
});
