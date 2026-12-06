import { describe, expect, it } from "vitest";
import { createHorse, gaitFor, HORSE_CONFIG } from "../horse";
import { createRiderState } from "../types";

const DT = 1 / 60;

describe("horse", () => {
  it("works up through the gaits to a capped gallop", () => {
    const horse = createHorse();
    const s = createRiderState();
    const seen = new Set<string>();
    for (let i = 0; i < 60 * 20; i++) {
      horse.step(s, { throttle: 1, brake: 0, steer: 0 }, DT);
      seen.add(gaitFor(s.speed));
    }
    expect([...seen]).toEqual(["stand", "walk", "trot", "canter", "gallop"]);
    expect(s.speed).toBeLessThanOrEqual(HORSE_CONFIG.maxSpeed);
  });

  it("pivots at a stand and turns tighter at a walk than a gallop", () => {
    const turnAfter = (speed: number) => {
      const horse = createHorse();
      const s = createRiderState();
      s.speed = speed;
      const throttle = speed > 0 ? 1 : 0;
      for (let i = 0; i < 30; i++) {
        horse.step(s, { throttle, brake: 0, steer: 1 }, DT);
        s.speed = speed;
      }
      return Math.abs(s.heading);
    };
    expect(turnAfter(0)).toBeGreaterThan(0.2);
    expect(turnAfter(1.7)).toBeGreaterThan(turnAfter(10));
  });

  it("rein right turns right", () => {
    const horse = createHorse();
    const s = createRiderState(); // facing +z, rider's right is -x
    s.speed = 3;
    for (let i = 0; i < 60; i++) horse.step(s, { throttle: 0.5, brake: 0, steer: 1 }, DT);
    expect(s.x).toBeLessThan(-0.3);
  });

  it("checks down to a stand and settles without input", () => {
    const horse = createHorse();
    const s = createRiderState();
    s.speed = 9;
    for (let i = 0; i < 60 * 4; i++) horse.step(s, { throttle: 0, brake: 1, steer: 0 }, DT);
    expect(s.speed).toBeLessThanOrEqual(0);
    s.speed = 4;
    for (let i = 0; i < 60 * 8; i++) horse.step(s, { throttle: 0, brake: 0, steer: 0 }, DT);
    expect(s.speed).toBe(0);
  });

  it("puts less pressure on cattle than a bike", () => {
    expect(createHorse().pressure).toBeLessThan(1);
  });
});
