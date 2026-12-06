import type { RiderControls, RiderModel, RiderState } from "./types";

export interface BikeConfig {
  /** m/s; 11.1 = 40 km/h. */
  maxSpeed: number;
  maxReverse: number;
  accel: number;
  brakeDecel: number;
  /** Rolling drag when coasting (m/s^2). */
  coastDecel: number;
  /** Max turn rate at low speed (deg/s). */
  maxTurnRate: number;
  /** Turn rate at top speed as a fraction of maxTurnRate, so it stays stable when fast. */
  turnAtSpeed: number;
  /** How quickly steering input reaches the bars (1/s); smooths jerky input. */
  steerResponse: number;
}

export const BIKE_CONFIG: BikeConfig = {
  maxSpeed: 11.1,
  maxReverse: 2,
  accel: 3,
  brakeDecel: 6,
  coastDecel: 1.2,
  maxTurnRate: 70,
  turnAtSpeed: 0.55,
  steerResponse: 6,
};

/**
 * Forgiving arcade bike: no lean, no falling over, smooth throttle, can't
 * spin on the spot (turning needs some speed, like a real bike).
 */
export function createBike(config: BikeConfig = BIKE_CONFIG): RiderModel & { config: BikeConfig } {
  let bars = 0;
  return {
    kind: "bike",
    pressure: 1,
    config,
    step(s: RiderState, ctl: RiderControls, dt: number) {
      const c = config;
      bars += (ctl.steer - bars) * (1 - Math.exp(-c.steerResponse * dt));
      const prev = s.speed;
      let v = s.speed;
      if (ctl.throttle > 0) {
        // Ease off near top speed.
        v += c.accel * ctl.throttle * (1 - Math.max(0, v) / c.maxSpeed) * dt;
      }
      if (ctl.brake > 0) {
        if (v > 0.05) v = Math.max(0, v - c.brakeDecel * ctl.brake * dt);
        else v = Math.max(-c.maxReverse, v - c.accel * 0.5 * ctl.brake * dt);
      }
      if (ctl.throttle === 0 && ctl.brake === 0) {
        const drop = c.coastDecel * dt;
        v = Math.abs(v) <= drop ? 0 : v - Math.sign(v) * drop;
      }
      v = Math.min(c.maxSpeed, Math.max(-c.maxReverse, v));

      const speedFrac = Math.abs(v) / c.maxSpeed;
      // Needs ~1.5 m/s to reach full low-speed steering.
      const grip = Math.min(1, Math.abs(v) / 1.5);
      const rate = c.maxTurnRate * (Math.PI / 180) * (1 - (1 - c.turnAtSpeed) * speedFrac) * grip;
      // Heading increases to the rider's left (three.js rotation.y), so steering right is negative yaw.
      const yaw = -bars * rate * Math.sign(v || 1);
      s.heading += yaw * dt;
      s.x += Math.sin(s.heading) * v * dt;
      s.z += Math.cos(s.heading) * v * dt;
      s.speed = v;
      s.yawRate = yaw;
      s.accel = (v - prev) / dt;
    },
  };
}
