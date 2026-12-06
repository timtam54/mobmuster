import { describe, expect, it } from "vitest";
import { BIKE_CONFIG, createBike } from "../bike";
import { createRiderState } from "../types";

const DT = 1 / 60;

describe("bike", () => {
  it("accelerates smoothly to a capped top speed of about 40 km/h", () => {
    const bike = createBike();
    const s = createRiderState();
    let prev = 0;
    for (let i = 0; i < 60 * 20; i++) {
      bike.step(s, { throttle: 1, brake: 0, steer: 0 }, DT);
      expect(s.speed).toBeGreaterThanOrEqual(prev);
      expect(s.accel).toBeLessThanOrEqual(BIKE_CONFIG.accel + 1e-6);
      prev = s.speed;
    }
    expect(s.speed).toBeLessThanOrEqual(BIKE_CONFIG.maxSpeed);
    expect(s.speed).toBeGreaterThan(BIKE_CONFIG.maxSpeed * 0.9);
  });

  it("brakes to a stop and coasts down without input", () => {
    const bike = createBike();
    const s = createRiderState();
    s.speed = 10;
    for (let i = 0; i < 60 * 3; i++) bike.step(s, { throttle: 0, brake: 1, steer: 0 }, DT);
    expect(s.speed).toBeLessThanOrEqual(0);
    s.speed = 5;
    for (let i = 0; i < 60 * 6; i++) bike.step(s, { throttle: 0, brake: 0, steer: 0 }, DT);
    expect(s.speed).toBe(0);
  });

  it("steer right turns right", () => {
    const bike = createBike();
    const s = createRiderState(); // facing +z, rider's right is -x
    s.speed = 5;
    for (let i = 0; i < 60; i++) bike.step(s, { throttle: 0.3, brake: 0, steer: 1 }, DT);
    expect(s.x).toBeLessThan(-0.5);
    expect(s.yawRate).toBeLessThan(0);
  });

  it("cannot spin on the spot", () => {
    const bike = createBike();
    const s = createRiderState();
    for (let i = 0; i < 60; i++) bike.step(s, { throttle: 0, brake: 0, steer: 1 }, DT);
    expect(s.heading).toBe(0);
  });
});
