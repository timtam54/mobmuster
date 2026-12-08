import type { RiderControls, RiderModel, RiderState } from "./types";

export interface FootConfig {
  /** Walking pace, m/s (about 5 km/h). */
  walkSpeed: number;
  /** Running pace, m/s (about 16 km/h). */
  runSpeed: number;
  /** Stepping backwards, m/s. */
  backSpeed: number;
  /** How quickly you get up to pace or pull up (m/s^2). */
  accel: number;
  /** Turn rates (deg/s): on the spot or walking, and running. */
  turnWalk: number;
  turnRun: number;
  /** Flight-zone multiplier on cattle. A person on foot moves cattle more than a horse does, close up. */
  pressure: number;
}

export const FOOT_CONFIG: FootConfig = {
  walkSpeed: 1.4,
  runSpeed: 4.5,
  backSpeed: 0.8,
  accel: 4,
  turnWalk: 140,
  turnRun: 80,
  pressure: 1.15,
};

/**
 * On foot, for yard work: walk (or run with Shift), stop when you let go,
 * turn on the spot, step back. No momentum to fight, like a person.
 */
export function createFoot(config: FootConfig = FOOT_CONFIG): RiderModel & { config: FootConfig } {
  return {
    kind: "foot",
    pressure: config.pressure,
    config,
    step(s: RiderState, ctl: RiderControls, dt: number) {
      const c = config;
      const want = ctl.throttle > 0 ? (ctl.run ? c.runSpeed : c.walkSpeed) * ctl.throttle : ctl.brake > 0 ? -c.backSpeed * ctl.brake : 0;
      const prev = s.speed;
      const dv = want - s.speed;
      const step = c.accel * dt;
      s.speed += Math.abs(dv) <= step ? dv : Math.sign(dv) * step;
      const running = Math.max(0, s.speed - c.walkSpeed) / (c.runSpeed - c.walkSpeed);
      const turn = ((c.turnWalk + (c.turnRun - c.turnWalk) * running) * Math.PI) / 180;
      s.yawRate = -ctl.steer * turn;
      s.heading += s.yawRate * dt;
      s.x += Math.sin(s.heading) * s.speed * dt;
      s.z += Math.cos(s.heading) * s.speed * dt;
      s.accel = (s.speed - prev) / dt;
    },
  };
}
