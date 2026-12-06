import { describe, expect, it } from "vitest";
import { goalCount, goalReached, musterResult } from "../goal";
import { createSession } from "../session";

describe("muster goal", () => {
  it("is reached when 90% are in the yards", () => {
    const s = createSession("horse", 1);
    const need = goalCount(s);
    expect(need).toBe(Math.ceil(s.herd.count * 0.9));
    for (let i = 0; i < need - 1; i++) s.herd.yarded[i] = 1;
    expect(goalReached(s)).toBe(false);
    s.herd.yarded[need - 1] = 1;
    expect(goalReached(s)).toBe(true);
  });

  it("scores a quiet muster three stars and chasing one star", () => {
    const s = createSession("horse", 1);
    s.elapsed = 10 * 60;
    expect(musterResult(s).stars).toBe(3);
    s.herd.brk.stats.breaks = 8;
    s.herd.brk.stats.chased = 4;
    const r = musterResult(s);
    expect(r.stars).toBe(1);
    expect(r.verdict).toMatch(/chasing/);
  });
});
