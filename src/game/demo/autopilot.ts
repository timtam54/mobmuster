import type { RiderControls } from "@/src/riders/types";
import { BREAK_BOLT, BREAK_NONE } from "@/src/sim/breakaway";
import { findGroups, type MobGroup } from "@/src/sim/metrics";
import type { Session } from "../session";

/**
 * Rides the horse for the guided demo, the way a musterer would: go to a
 * spot, ring the mob, head a bolter, ride the wing towards the gate. Each
 * behaviour turns a goal point and speed into the same urge / check / rein
 * controls a player uses, so the demo runs on the real game.
 */

export type Behaviour =
  | { kind: "stand" }
  | { kind: "goto"; x: number; z: number; speed: number }
  | { kind: "approach"; distance: number; speed: number }
  | { kind: "ring"; radius: number; speed: number; clockwise: boolean }
  | { kind: "headOff"; speed: number }
  | { kind: "fetch"; speed: number }
  | { kind: "backOff"; distance: number; speed: number }
  | { kind: "wing"; side: "left" | "right"; distance: number; speed: number }
  | { kind: "gate"; speed: number };

/** The biggest group still out in the paddock (the mob being worked). */
export function mainMob(s: Session): MobGroup | null {
  const groups = findGroups(s.herd, 12);
  const yard = s.world.yard;
  for (const g of groups) {
    const inYard = g.cx >= yard.minX && g.cx <= yard.maxX && g.cz >= yard.minZ && g.cz <= yard.maxZ;
    if (!inYard && g.size >= 5) return g;
  }
  return groups[0] ?? null;
}

/** Radius of a mob of this many head, from a milling density of about 2 m² per head. */
export function mobRadius(size: number): number {
  return Math.sqrt((size * 2.2) / Math.PI) + 2;
}

/** Nearest committed bolter, or -1. */
export function nearestBolter(s: Session): number {
  const h = s.herd;
  const r = s.riderState;
  let best = -1;
  let bestD = Infinity;
  for (let i = 0; i < h.count; i++) {
    if (h.brk.state[i] !== BREAK_BOLT || !h.brk.hard[i]) continue;
    const d = Math.hypot(h.x[i] - r.x, h.z[i] - r.z);
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  }
  return best;
}

export class Autopilot {
  /** Ring progress angle, kept so the circle carries on smoothly. */
  private ringAngle: number | null = null;
  /** The mob, looked up a few times a second rather than every sim step. */
  private mob: MobGroup | null = null;
  private mobAge = Infinity;
  /** Smoothed goal point, so the horse holds a steady line instead of chasing every shuffle of the mob. */
  private goal: { x: number; z: number } | null = null;

  /** Set the controls for one sim step of dt seconds. */
  drive(s: Session, b: Behaviour, out: RiderControls, dt = 1 / 60): void {
    this.mobAge += dt;
    if (this.mobAge > 0.25) {
      this.mob = mainMob(s);
      this.mobAge = 0;
    }
    if (b.kind === "wing" && this.mob) {
      this.walkOn(s, this.mob, b.distance, b.speed, out);
      return;
    }
    const target = this.target(s, b);
    if (!target) {
      this.goal = null;
      out.throttle = 0;
      out.brake = Math.abs(s.riderState.speed) > 0.2 ? 1 : 0;
      out.steer = 0;
      return;
    }
    // Behaviours that follow the mob get a smoothed goal; the rest aim straight at theirs.
    const follow = b.kind === "wing" || b.kind === "gate";
    if (!follow || !this.goal || Math.hypot(target.x - this.goal.x, target.z - this.goal.z) > 30) {
      this.goal = { x: target.x, z: target.z };
    } else {
      const k = 1 - Math.exp(-dt / 2);
      this.goal.x += (target.x - this.goal.x) * k;
      this.goal.z += (target.z - this.goal.z) * k;
    }
    const r = s.riderState;
    const mob = this.mob;
    if (follow && mob) {
      // Getting round to the tail: swing wide round the mob at a trot, outside its
      // flight zone, rather than cutting past it and pushing it the wrong way.
      const wide = mobRadius(mob.size) + 22;
      const ra = Math.atan2(r.x - mob.cx, r.z - mob.cz);
      const ga = Math.atan2(this.goal.x - mob.cx, this.goal.z - mob.cz);
      const gap = Math.atan2(Math.sin(ga - ra), Math.cos(ga - ra));
      if (Math.abs(gap) > 0.5) {
        const a = ra + Math.sign(gap) * 0.45;
        steerTo(s, mob.cx + Math.sin(a) * wide, mob.cz + Math.cos(a) * wide, 3.2, out);
        return;
      }
    }
    if (follow && mob && Math.hypot(this.goal.x - r.x, this.goal.z - r.z) < 6) {
      // In position: face the mob and walk on with it, rather than circling the spot.
      steerTo(s, mob.cx, mob.cz, target.speed, out);
      return;
    }
    steerTo(s, this.goal.x, this.goal.z, target.speed, out);
  }

  /**
   * Walk a mob on from the tail: always face a point just ahead of the mob on
   * the gate side (so the pressure line runs through the mob to the gate), walk
   * on when dropping back past `distance` off the tail, check up when closer.
   */
  private walkOn(s: Session, mob: MobGroup, distance: number, speed: number, out: RiderControls) {
    const r = s.riderState;
    const g = s.world.gate;
    const gd = Math.hypot(g.x - mob.cx, g.z - mob.cz) || 1;
    const ux = (g.x - mob.cx) / gd;
    const uz = (g.z - mob.cz) / gd;
    // Where the rider sits relative to the line from the gate through the mob:
    // `behind` along it (positive = on the tail side), `side` across it.
    const rx = r.x - mob.cx;
    const rz = r.z - mob.cz;
    const behind = -(rx * ux + rz * uz);
    const side = rx * uz - rz * ux;
    const tail = mobRadius(mob.size) + distance;
    let ax: number;
    let az: number;
    let want: number;
    if (behind < tail * 0.6) {
      // Drifted round the side: drop back to the tail first, without pushing.
      ax = mob.cx - ux * tail * 1.3 + uz * Math.sign(side || 1) * tail;
      az = mob.cz - uz * tail * 1.3 - ux * Math.sign(side || 1) * tail;
      want = speed;
    } else {
      // On the tail: aim just ahead of the mob, leaning back towards the line so we stay behind it.
      ax = mob.cx + ux * 12 - uz * side * 0.8;
      az = mob.cz + uz * 12 + ux * side * 0.8;
      const gap = Math.hypot(rx, rz) - tail;
      // Keep steady weight on (that's what breaks a ring and strings them out); only stop right up on them.
      want = gap < -6 ? 0 : Math.max(0.8, Math.min(speed, 0.9 + gap * 0.25));
    }
    const err = Math.atan2(Math.sin(Math.atan2(ax - r.x, az - r.z) - r.heading), Math.cos(Math.atan2(ax - r.x, az - r.z) - r.heading));
    out.steer = Math.max(-1, Math.min(1, -err * 1.2));
    out.throttle = r.speed < want - 0.15 ? 1 : 0;
    out.brake = r.speed > want + 0.4 ? Math.min(1, (r.speed - want) / 2) : 0;
  }

  reset() {
    this.ringAngle = null;
    this.goal = null;
    this.mobAge = Infinity;
  }

  private target(s: Session, b: Behaviour): { x: number; z: number; speed: number } | null {
    const r = s.riderState;
    const mob = b.kind === "stand" || b.kind === "goto" || b.kind === "headOff" ? null : this.mob;
    switch (b.kind) {
      case "stand":
        return null;
      case "goto":
        return { x: b.x, z: b.z, speed: b.speed };
      case "approach":
      case "backOff": {
        if (!mob) return null;
        // Stop on the line between rider and mob, `distance` off the mob's edge.
        const dx = r.x - mob.cx;
        const dz = r.z - mob.cz;
        const d = Math.hypot(dx, dz) || 1;
        const want = mobRadius(mob.size) + b.distance;
        if (Math.abs(d - want) < 2) return null;
        return { x: mob.cx + (dx / d) * want, z: mob.cz + (dz / d) * want, speed: b.speed };
      }
      case "ring": {
        if (!mob) return null;
        // Clockwise as seen from above with north up: x east, z south, so the angle increases.
        const dir = b.clockwise ? 1 : -1;
        const a = Math.atan2(r.z - mob.cz, r.x - mob.cx);
        if (this.ringAngle === null) this.ringAngle = a;
        // Aim a little ahead round the circle.
        this.ringAngle = a + dir * 0.45;
        const rad = mobRadius(mob.size) + b.radius;
        return { x: mob.cx + Math.cos(this.ringAngle) * rad, z: mob.cz + Math.sin(this.ringAngle) * rad, speed: b.speed };
      }
      case "headOff": {
        const i = nearestBolter(s);
        if (i < 0) return null;
        const h = s.herd;
        // Get out in front of its shoulder, on the side the rider is already on.
        const fx = Math.sin(h.heading[i]);
        const fz = Math.cos(h.heading[i]);
        const side = Math.sign((r.x - h.x[i]) * fz - (r.z - h.z[i]) * fx) || 1;
        return { x: h.x[i] + fx * 14 + fz * side * 6, z: h.z[i] + fz * 14 - fx * side * 6, speed: b.speed };
      }
      case "fetch": {
        // Ride quietly round behind the nearest stray (far side from the mob) and ease it back in.
        const h = s.herd;
        let best = -1;
        let bestD = Infinity;
        for (let i = 0; i < h.count; i++) {
          if (!h.brk.stray[i]) continue;
          const d = Math.hypot(h.x[i] - r.x, h.z[i] - r.z);
          if (d < bestD) {
            bestD = d;
            best = i;
          }
        }
        if (best < 0 || !mob) return null;
        const ox = h.x[best] - mob.cx;
        const oz = h.z[best] - mob.cz;
        const od = Math.hypot(ox, oz) || 1;
        return { x: h.x[best] + (ox / od) * 16, z: h.z[best] + (oz / od) * 16, speed: b.speed };
      }
      case "wing": {
        if (!mob) return null;
        // Beside and a little behind the mob, relative to the gate.
        const g = s.world.gate;
        const gx = g.x - mob.cx;
        const gz = g.z - mob.cz;
        const gd = Math.hypot(gx, gz) || 1;
        const ux = gx / gd;
        const uz = gz / gd;
        const sideSign = b.side === "left" ? 1 : -1;
        // Left of the direction of travel is +90° (heading increases to the left).
        const px = uz * sideSign;
        const pz = -ux * sideSign;
        // On the tail, about 20° out to one side: steady pressure from there walks them on towards the gate.
        const rad = mobRadius(mob.size) + b.distance;
        const back = Math.cos(0.35);
        const out = Math.sin(0.35);
        return { x: mob.cx - ux * rad * back + px * rad * out, z: mob.cz - uz * rad * back + pz * rad * out, speed: b.speed };
      }
      case "gate": {
        // Hold the far wing: sit on the side of the mob away from the gate, along the fence,
        // so they walk along the fence and into the opening instead of spilling past.
        if (!mob) return null;
        const g = s.world.gate;
        const along = Math.sign(mob.cx - g.x) || 1;
        const rad = mobRadius(mob.size);
        return { x: mob.cx + along * (rad + 8), z: mob.cz - g.nz * 10, speed: b.speed };
      }
    }
  }
}

/** Steer and urge towards a point at a target speed; slows to arrive. */
export function steerTo(s: Session, tx: number, tz: number, speed: number, out: RiderControls): void {
  const r = s.riderState;
  const dx = tx - r.x;
  const dz = tz - r.z;
  const dist = Math.hypot(dx, dz);
  const want = Math.atan2(dx, dz);
  let err = want - r.heading;
  err = Math.atan2(Math.sin(err), Math.cos(err));
  // Heading increases to the left; steer right is +1 and turns right (negative yaw).
  out.steer = Math.max(-1, Math.min(1, -err * 2.2));
  const v = Math.min(speed, 0.8 + dist * 0.5) * (Math.abs(err) > 1.2 ? 0.5 : 1);
  const cur = r.speed;
  out.throttle = cur < v - 0.2 ? 1 : 0;
  out.brake = cur > v + 0.6 ? Math.min(1, (cur - v) / 3) : 0;
}

/** Make an edge weaner near the rider show the tell and then commit to a bolt (for staging the demo). */
export function stageBreakaway(s: Session): number {
  const h = s.herd;
  const mob = mainMob(s);
  if (!mob) return -1;
  const r = s.riderState;
  let best = -1;
  let bestScore = -Infinity;
  for (let i = 0; i < h.count; i++) {
    if (h.brk.state[i] !== BREAK_NONE || h.yarded[i] || h.brk.ageClass[i] === 2) continue;
    const fromCentre = Math.hypot(h.x[i] - mob.cx, h.z[i] - mob.cz);
    const fromRider = Math.hypot(h.x[i] - r.x, h.z[i] - r.z);
    // On the edge, and in view: ahead of the rider within ~60 m.
    const ax = (h.x[i] - r.x) / (fromRider || 1);
    const az = (h.z[i] - r.z) / (fromRider || 1);
    const ahead = ax * Math.sin(r.heading) + az * Math.cos(r.heading);
    if (fromRider > 70 || ahead < 0.3) continue;
    const score = fromCentre + (h.brk.ageClass[i] === 1 ? 10 : 0) - fromRider * 0.2 + ahead * 5;
    if (score > bestScore) {
      bestScore = score;
      best = i;
    }
  }
  if (best < 0) return -1;
  const b = h.brk;
  const ex = h.x[best] - mob.cx;
  const ez = h.z[best] - mob.cz;
  const el = Math.hypot(ex, ez) || 1;
  b.state[best] = 1; // BREAK_ALERT
  b.timer[best] = 3;
  b.dirX[best] = ex / el;
  b.dirZ[best] = ez / el;
  b.forceHard[best] = 1;
  b.tendency[best] = 1;
  return best;
}

/**
 * Cut to the tail (used where the demo time-lapses): put the horse behind the
 * mob, on the line from the gate through it, facing the mob and standing.
 */
export function placeOnTail(s: Session, distance: number): void {
  const mob = mainMob(s);
  if (!mob) return;
  const g = s.world.gate;
  const gd = Math.hypot(g.x - mob.cx, g.z - mob.cz) || 1;
  const ux = (g.x - mob.cx) / gd;
  const uz = (g.z - mob.cz) / gd;
  const back = mobRadius(mob.size) + distance;
  const r = s.riderState;
  r.x = mob.cx - ux * back;
  r.z = mob.cz - uz * back;
  r.heading = Math.atan2(ux, uz);
  r.speed = 0;
  s.look.yaw = 0;
}
