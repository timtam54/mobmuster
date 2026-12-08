import type { PressureSource } from "@/src/sim/herd";

/**
 * Normalised rider input, whatever the device (keyboard, VR handlebars,
 * thumbstick). throttle and brake 0..1, steer -1 (left) .. 1 (right).
 */
export interface RiderControls {
  throttle: number;
  brake: number;
  steer: number;
  /** On foot: run instead of walk (Shift, or the touch stick pushed right out). */
  run?: boolean;
}

/** Ground-plane rider state shared by all rider kinds (bike now, horse later). */
export interface RiderState {
  x: number;
  z: number;
  /** Radians, forward = (sin h, cos h), same convention as the herd. */
  heading: number;
  speed: number;
  /** Signed turn rate this step (rad/s), for comfort vignette and handlebar visuals. */
  yawRate: number;
  /** Signed acceleration this step (m/s^2). */
  accel: number;
}

export interface RiderModel {
  readonly kind: string;
  /** Flight-zone multiplier this rider puts on cattle (1 = bike). */
  readonly pressure: number;
  step(state: RiderState, controls: RiderControls, dt: number): void;
}

export function createRiderState(x = 0, z = 0, heading = 0): RiderState {
  return { x, z, heading, speed: 0, yawRate: 0, accel: 0 };
}

export function toPressureSource(rider: RiderState, model: RiderModel): PressureSource {
  return {
    x: rider.x,
    z: rider.z,
    vx: Math.sin(rider.heading) * rider.speed,
    vz: Math.cos(rider.heading) * rider.speed,
    pressure: model.pressure,
  };
}
