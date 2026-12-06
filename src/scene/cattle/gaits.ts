import * as THREE from "three";

/**
 * Gait clips baked for the herd. walk comes from the model's own animation;
 * the rest are generated here by posing the skeleton's bones each frame.
 */
export const CLIP_NAMES = ["idle", "graze", "walk", "trot", "canter", "gallop"] as const;
export type ClipName = (typeof CLIP_NAMES)[number];

/** Metres covered per full gait cycle, so feet stay planted as the animal moves. */
export const STRIDE: Record<ClipName, number> = { idle: 0, graze: 0, walk: 1.6, trot: 2.4, canter: 3.4, gallop: 4.8 };

/** Seconds per cycle for the on-the-spot clips. */
export const IN_PLACE_PERIOD: Partial<Record<ClipName, number>> = { idle: 5, graze: 6 };

/**
 * Speed thresholds (m/s) for choosing a gait, with a little hysteresis so an
 * animal near a boundary doesn't flicker between gaits.
 */
export const GAIT_SPEEDS = { walk: 0.3, trot: 2.0, canter: 3.6, gallop: 5.2 };
export const GAIT_HYSTERESIS = 0.25;

type Leg = "FL" | "FR" | "HL" | "HR";

interface GaitDef {
  /** Fraction of the cycle each foot is on the ground. */
  duty: number;
  /** Leg swing amplitude at the shoulder/hip (radians). */
  swing: number;
  /** Peak knee/hock flex during the swing (radians). */
  knee: number;
  /** When each leg's stance starts, as a fraction of the cycle. */
  legs: Record<Leg, number>;
  /** Body rocking (pitch) and vertical bob. */
  rock: number;
  bob: number;
  /** Head nod (radians). */
  nod: number;
}

/**
 * Footfall patterns:
 *  - trot: two-beat, diagonal pairs together
 *  - canter: three-beat, rocking (hind, then diagonal pair, then leading fore)
 *  - gallop: four-beat with a moment of suspension
 */
export const GAITS: Record<"trot" | "canter" | "gallop", GaitDef> = {
  trot: { duty: 0.5, swing: 0.3, knee: 0.85, legs: { FL: 0, HR: 0, FR: 0.5, HL: 0.5 }, rock: 0.015, bob: 0.03, nod: 0.03 },
  canter: { duty: 0.42, swing: 0.42, knee: 1.05, legs: { HL: 0, HR: 0.3, FL: 0.3, FR: 0.55 }, rock: 0.07, bob: 0.06, nod: 0.08 },
  gallop: { duty: 0.32, swing: 0.58, knee: 1.25, legs: { HL: 0, HR: 0.1, FL: 0.42, FR: 0.52 }, rock: 0.11, bob: 0.08, nod: 0.12 },
};

/**
 * How this particular rig bends. Bones point along their local +Y; limbs
 * hinge about local X. Signs are set by eye in the cattle lab page (/cattle).
 */
export const RIG_TUNING = {
  hinge: new THREE.Vector3(1, 0, 0),
  frontSwingSign: 1,
  hindSwingSign: 1,
  frontKneeSign: -1,
  hindKneeSign: 1,
  spineSign: 1,
  neckDownSign: 1,
};

export interface RigBones {
  get(name: string): THREE.Bone | undefined;
  rest: Map<THREE.Bone, THREE.Quaternion>;
}

const q = new THREE.Quaternion();

function bend(rig: RigBones, name: string, angle: number) {
  const bone = rig.get(name);
  if (!bone || angle === 0) return;
  q.setFromAxisAngle(RIG_TUNING.hinge, angle);
  bone.quaternion.copy(rig.rest.get(bone)!).multiply(q);
}

export function resetPose(rig: RigBones) {
  for (const [bone, rest] of rig.rest) bone.quaternion.copy(rest);
}

const LEG_BONES: Record<Leg, { upper: string; lower: string; foot: string; front: boolean }> = {
  FL: { upper: "upper_arm.L", lower: "forearm.L", foot: "forefoot.L", front: true },
  FR: { upper: "upper_arm.R", lower: "forearm.R", foot: "forefoot.R", front: true },
  HL: { upper: "thigh.L", lower: "lower_leg.L", foot: "hind_foot.L", front: false },
  HR: { upper: "thigh.R", lower: "lower_leg.R", foot: "hind_foot.R", front: false },
};

/**
 * Pose a procedural gait at phase p (0..1). Returns the body's vertical bob
 * (metres, in model units before normalisation it's applied by the baker).
 */
export function poseGait(rig: RigBones, gait: keyof typeof GAITS, p: number): number {
  const g = GAITS[gait];
  const t = RIG_TUNING;
  resetPose(rig);
  for (const leg of Object.keys(LEG_BONES) as Leg[]) {
    const b = LEG_BONES[leg];
    const local = (((p - g.legs[leg]) % 1) + 1) % 1;
    let upper: number;
    let lower: number;
    if (local < g.duty) {
      // Stance: foot planted, leg sweeps from forward to back.
      const s = local / g.duty;
      upper = g.swing * (1 - 2 * s);
      lower = 0.08 * g.knee * Math.sin(Math.PI * s);
    } else {
      // Swing: leg returns forward with the knee/hock folded.
      const s = (local - g.duty) / (1 - g.duty);
      const eased = s * s * (3 - 2 * s);
      upper = g.swing * (-1 + 2 * eased);
      lower = g.knee * Math.sin(Math.PI * s);
    }
    const swingSign = b.front ? t.frontSwingSign : t.hindSwingSign;
    const kneeSign = b.front ? t.frontKneeSign : t.hindKneeSign;
    bend(rig, b.upper, upper * swingSign);
    bend(rig, b.lower, lower * kneeSign);
    bend(rig, b.foot, -0.5 * lower * kneeSign);
  }
  const wave = Math.sin(p * Math.PI * 2);
  bend(rig, "spine.001", g.rock * wave * t.spineSign);
  bend(rig, "spine.004", -g.rock * 0.6 * wave * t.spineSign);
  bend(rig, "neck.001", g.nod * Math.sin(p * Math.PI * 2 + 1.2) * t.neckDownSign);
  // Two bobs per cycle for trot (each diagonal pair), one for canter/gallop.
  return gait === "trot" ? g.bob * Math.abs(Math.cos(p * Math.PI * 2)) : g.bob * (0.5 + 0.5 * Math.cos(p * Math.PI * 2));
}

/**
 * Head down to graze: the neck drops from its base with the head held fairly
 * straight (a curled neck reads as a bull about to charge), plus a slow
 * chewing nod and a front leg eased forward.
 */
export function poseGraze(rig: RigBones, p: number) {
  resetPose(rig);
  const s = RIG_TUNING.neckDownSign;
  const chew = Math.sin(p * Math.PI * 2 * 6) * 0.03;
  bend(rig, "spine.006", 0.22 * s);
  bend(rig, "neck.001", 1.1 * s);
  bend(rig, "neck.002", 0.35 * s);
  bend(rig, "neck.003", 0.05 * s);
  bend(rig, "neck.004", -0.25 * s);
  bend(rig, "head", (-0.35 + chew) * s);
  bend(rig, "upper_arm.L", 0.08 * RIG_TUNING.frontSwingSign);
}

/** Standing, with a slow look around. */
export function poseIdle(rig: RigBones, p: number) {
  resetPose(rig);
  bend(rig, "neck.002", -0.06 * RIG_TUNING.neckDownSign * Math.sin(p * Math.PI * 2));
  bend(rig, "head", 0.05 * Math.sin(p * Math.PI * 4));
}
