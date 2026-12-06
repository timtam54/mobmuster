import type { RiderControls, RiderModel, RiderState } from "./types";

export interface HorseConfig {
  /** Gallop top speed, m/s (11 = ~40 km/h). */
  maxSpeed: number;
  /** Slow back-up when held back at a stand. */
  maxReverse: number;
  /** Speed gained per second with full urging (m/s^2). */
  urge: number;
  /** Speed lost per second when checked (m/s^2). */
  check: number;
  /** Without input the horse eases back to a walk rather than stopping dead. */
  idleSpeed: number;
  idleDecel: number;
  /** Turn rates (deg/s): pivot at a stand, at a walk, and at a gallop. */
  turnStanding: number;
  turnWalk: number;
  turnGallop: number;
  /** How quickly rein input takes effect (1/s). */
  reinResponse: number;
  /** Rider's eye height above ground, m. */
  eyeHeight: number;
  /** Flight-zone multiplier on cattle. Cattle are calmer around horses than bikes. */
  pressure: number;
}

export const HORSE_CONFIG: HorseConfig = {
  maxSpeed: 11,
  maxReverse: 0.8,
  urge: 2.2,
  check: 3.5,
  idleSpeed: 0,
  idleDecel: 0.8,
  turnStanding: 70,
  turnWalk: 75,
  turnGallop: 35,
  reinResponse: 5,
  eyeHeight: 2.4,
  pressure: 0.9,
};

export type Gait = "stand" | "walk" | "trot" | "canter" | "gallop";

export const GAIT_SPEEDS: Record<Gait, number> = { stand: 0, walk: 1.7, trot: 3.6, canter: 6, gallop: 9 };

export function gaitFor(speed: number): Gait {
  const s = Math.abs(speed);
  if (s < 0.3) return "stand";
  if (s < 2.6) return "walk";
  if (s < 4.8) return "trot";
  if (s < 7.5) return "canter";
  return "gallop";
}

/**
 * Forgiving horse: urge (throttle) to go faster, check (brake) to slow, rein
 * (steer) to turn. Unlike the bike it can pivot at a stand, and turns tighter
 * at a walk than at a gallop.
 */
export function createHorse(config: HorseConfig = HORSE_CONFIG): RiderModel & { config: HorseConfig } {
  let rein = 0;
  return {
    kind: "horse",
    get pressure() {
      return config.pressure;
    },
    config,
    step(s: RiderState, ctl: RiderControls, dt: number) {
      const c = config;
      rein += (ctl.steer - rein) * (1 - Math.exp(-c.reinResponse * dt));
      const prev = s.speed;
      let v = s.speed;
      if (ctl.throttle > 0) v += c.urge * ctl.throttle * (1 - Math.max(0, v) / c.maxSpeed) * dt;
      if (ctl.brake > 0) {
        if (v > 0.05) v = Math.max(0, v - c.check * ctl.brake * dt);
        else v = Math.max(-c.maxReverse, v - 0.8 * ctl.brake * dt);
      }
      if (ctl.throttle === 0 && ctl.brake === 0 && v !== c.idleSpeed) {
        const drop = c.idleDecel * dt;
        v = Math.abs(v - c.idleSpeed) <= drop ? c.idleSpeed : v - Math.sign(v - c.idleSpeed) * drop;
      }
      v = Math.min(c.maxSpeed, Math.max(-c.maxReverse, v));

      const a = Math.abs(v);
      const walk = GAIT_SPEEDS.walk;
      const rateDeg =
        a < walk ? c.turnStanding + (c.turnWalk - c.turnStanding) * (a / walk) : c.turnWalk + (c.turnGallop - c.turnWalk) * Math.min(1, (a - walk) / (c.maxSpeed - walk));
      // Heading increases to the rider's left, so a right rein is negative yaw.
      const yaw = -rein * rateDeg * (Math.PI / 180);
      s.heading += yaw * dt;
      s.x += Math.sin(s.heading) * v * dt;
      s.z += Math.cos(s.heading) * v * dt;
      s.speed = v;
      s.yawRate = yaw;
      s.accel = (v - prev) / dt;
    },
  };
}
