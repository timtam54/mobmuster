/**
 * All herd tuning values in one place. Distances in metres, speeds in m/s,
 * angles in degrees, rates per second. The sim reads this object every step,
 * so mutating a field at runtime (debug sliders, headset tuning) takes effect
 * immediately.
 *
 * Model in one paragraph: each animal has a heading, a speed, a "drive" (how
 * much it wants to be moving, 0..1) and an "agitation" (how stirred up it is,
 * 0..1). Drive sets walking speed; agitation lifts it towards trot and run and
 * loosens the mob. Direction comes from a weighted blend of steering terms
 * (inertia, follow-the-leader, alignment, cohesion, separation, rider pressure,
 * fences, gate). An animal turns to face its desired direction before it
 * speeds up, so heads turn before feet move.
 */
export interface HerdConfig {
  count: number;
  /** Fraction of animals that are calves (follow their mother, smaller, a bit flightier). */
  calfFraction: number;
  /** Fraction of the adults that are weaners: young, independent, the usual breakaways. */
  weanerFraction: number;
  /** Fraction of "fresh" cattle: bigger flight zones, quicker to stir, walk faster so they end up in the lead. */
  freshFraction: number;
  /** Coat mix, weights for [grey/white, red/tan, dark]. */
  coatWeights: [number, number, number];
  /** Number of scattered groups the mob starts in. */
  initialGroups: number;
  /** Fraction of animals that start alone as stragglers. */
  strayFraction: number;
  /** Keep starting groups at least this far from fences. */
  spawnMargin: number;

  // --- speeds ---
  grazeSpeed: number;
  walkSpeed: number;
  /** Speed above which an animal counts as trotting. */
  trotThreshold: number;
  runSpeed: number;
  /** Per-animal pace multiplier spread (+/- half this). Faster walkers drift to the lead. */
  paceSpread: number;
  /** Extra pace for a fully fresh animal. */
  freshPaceBonus: number;
  /** How quickly speed tracks its target (1/s). */
  speedResponse: number;
  /** Turn rate when standing (deg/s); falls towards turnRateMoving at run speed. */
  turnRateStanding: number;
  turnRateMoving: number;
  /** Heading error (deg) at which an animal stops moving forward and just turns. */
  turnInPlaceAngle: number;
  /** Below this speed for grazeDelay seconds an animal drops its head and grazes. */
  grazeThreshold: number;
  grazeDelay: number;

  // --- drive (wanting to move) ---
  /** Drive gained per second at full rider pressure. */
  drivePressureGain: number;
  /** Drive lost per second (fraction of current). Sets how long a mob keeps walking after pressure stops. */
  driveDecay: number;
  /** Fresh cattle hold their drive longer: decay * (1 - this * temperament). */
  freshDriveHold: number;
  /** How fast drive spreads from moving neighbours (1/s). */
  driveContagion: number;
  /** A standing animal only picks up drive from neighbours once this fraction of them is moving. */
  startQuorum: number;
  /** Drive gained per second when a moving animal walks into this one from behind. */
  bumpDriveGain: number;
  /** Drive below this: graze/stand. */
  driveWalkThreshold: number;
  /** Drive at which an animal reaches its full walking pace. */
  driveFullWalk: number;

  // --- steering weights ---
  inertiaWeight: number;
  neighbourRadius: number;
  separationRadius: number;
  separationWeight: number;
  cohesionWeight: number;
  /** Cap on the cohesion term. */
  cohesionMax: number;
  alignmentWeight: number;
  /** Extra alignment weight for neighbours in front: followers copy the animals ahead. */
  followFrontBias: number;
  /** Half-angle (deg) of the cone in front of an animal it follows. */
  followConeAngle: number;
  /** Steer towards moving animals inside the follow cone (makes leads and columns). */
  followWeight: number;
  /** Isolated animals (fewer than this many neighbours) look further out for the mob and walk to it. */
  isolatedNeighbourCount: number;
  rejoinRadius: number;
  rejoinWeight: number;
  calfFollowWeight: number;
  wanderWeight: number;

  // --- flight zone and point of balance ---
  flightRadius: number;
  /** Flight radius multiplier added for a fully fresh animal: radius * (1 + this * temperament). */
  flightFreshScale: number;
  /** Flight radius multiplier added at full agitation. */
  flightAgitationScale: number;
  /** Angle from the animal's nose to its point of balance (the shoulder). */
  balanceAngle: number;
  /** Rider behind the point of balance: how much the animal keeps to its own heading (1) vs moving straight away (0). */
  driveForwardBias: number;
  pressureWeight: number;
  /** Close pressure lifts speed: up to walk * (1 + this) at the rider's feet. */
  pressureSpeedGain: number;

  // --- agitation (what splits a mob) ---
  /** Agitation per second at full pressure from a slow rider. */
  agitationGain: number;
  /** Rider closing speed (m/s) above which pressure counts as "too fast". */
  calmApproachSpeed: number;
  /** Extra agitation multiplier per m/s of closing speed above calmApproachSpeed. */
  agitationSpeedFactor: number;
  /** Inside this fraction of the flight radius, pressure counts as "too close". */
  criticalDistanceFraction: number;
  agitationCloseFactor: number;
  /** Agitation lost per second (fraction of current). 0.06 means a stirred lead runs for ~15 s. */
  agitationDecay: number;
  /** How fast agitation spreads to calmer neighbours (1/s). */
  agitationContagion: number;
  /** Agitation at which an animal starts lifting from walk towards run. */
  agitationRunStart: number;
  /** Above this agitation, animals break from the mob along their own escape angle. */
  scatterThreshold: number;
  /** Max per-animal escape angle offset (deg) when scattering. */
  scatterAngle: number;
  /** How much cohesion, follow and alignment fade at full agitation (0..1). */
  agitationCohesionLoss: number;

  // --- breakaways (see breakaway.ts) ---
  /** Starting tendency to test the rider, by age; scaled per animal by temperament and chance. */
  breakTendencyCow: number;
  breakTendencyWeaner: number;
  breakTendencyCalf: number;
  /** Breaks per second for a full-tendency animal on the open edge under full pressure. 0 disables breakaways. */
  breakRate: number;
  /** Rider distance that can trigger a break, as a multiple of the flight radius. */
  breakReactScale: number;
  /** Seconds of quiet time in the mob that cut the break chance by ~63%. */
  breakSettleTime: number;
  /** The tell (head up, facing out) lasts this long before it bolts; easing off in this window defuses it. */
  breakAlertMin: number;
  breakAlertMax: number;
  /** Chance a break is a committed bolt rather than a spill (scaled up by tendency and agitation; calves only spill). */
  breakHardChance: number;
  /** How far a spill typically goes before drifting back (m), and how close a rider on that side must be to hold it. */
  breakSpillDistance: number;
  breakSpillHold: number;
  /** Mates within this distance may bolt with it. */
  breakJoinRadius: number;
  breakJoinChance: number;
  /** Gallop speed as a fraction of runSpeed, and how fast it tires (stamina per second) and recovers. */
  breakSpeed: number;
  breakStaminaDrain: number;
  breakStaminaRecover: number;
  /** Heading off: rider within this distance (scaled by rider pressure), ahead of the shoulder (cos of angle from the nose). */
  breakHeadOffDistance: number;
  breakHeadOffAhead: number;
  /** A bolter runs this far (m) or this long (s) before pulling up to stand off the mob as a stray. */
  breakEscapeDistance: number;
  breakMaxTime: number;
  /** A bolter chased from behind runs this many times further (and comes away bolder). */
  breakChaseFactor: number;
  /** Tendency multiplier after a lesson (headed off, or fetched back quietly), and tendency added after being chased away. */
  breakTurnLearn: number;
  breakEscapeLearn: number;
  /** How far a turned animal looks for the mob to rejoin. */
  breakReturnSearch: number;
  /** Strength of a breakaway's own line against everything else steering it (fences still win). */
  breakSteerWeight: number;

  // --- milling ("ringing") ---
  /** Strength of circulating around the group's centre when a rider circles it. 0 disables. */
  millWeight: number;
  /** How far an animal looks for the rest of its group when milling, m. */
  millSearch: number;
  /** A rider within this distance of the group's edge, circling at least millMinOrbit m/s, sets it milling. */
  millRiderRange: number;
  millMinOrbit: number;
  /** How fast milling builds and fades (1/s). Fading slowly means the ring carries on after the rider stops. */
  millRise: number;
  millDecay: number;

  // --- fences, gate, yard ---
  fenceAvoidDistance: number;
  fenceAvoidWeight: number;
  bodyRadius: number;
  gateAttractRadius: number;
  gateFunnelWeight: number;
  /** Cattle within this distance of the gate's fence line slide along it towards the opening (m). */
  gateFenceTrace: number;
  // --- timber ---
  /** A rider hidden behind a tree's canopy puts only this share of their pressure on an animal. */
  timberHidePressure: number;
  /** Cattle start steering round a tree trunk this far out from it, m. */
  treeAvoidDistance: number;
  // --- training: ringing teaches a mob to follow ---
  /** How fast an animal learns while it's being rung (per second at a full ring). */
  trainRate: number;
  /** How fast quiet, trained cattle pass it on to untrained ones around them (per second). */
  trainSpread: number;
  /** Fully trained cattle follow and hold together this much harder (1 = twice as hard). */
  trainedFollowBoost: number;
  /** Fully trained cattle: this much less flighty, less easily stirred, and less likely to test. */
  trainedCalm: number;
  /** Trained cattle pushed on the edge turn back into the mob ("tuck and roll in") this strongly. */
  trainedRollIn: number;
  // --- rolling the lead ---
  /** A rider within this far, ahead of a lead animal's shoulder, rolls it back down the wing, m. */
  leadRollDistance: number;
  /** Seconds a rolled lead animal stays steadied (walks slower and drops back into the mob). */
  leadResetTime: number;
  /** How much slower a rolled lead animal walks while steadied (0.25 = 25% slower). */
  leadResetSlow: number;
  /** Each roll takes this share off an animal's natural pace for good, so softer cattle end up leading. */
  leadPaceLearn: number;
  // --- mothering ---
  /** A calf this far from its mother is mismothered, m. */
  mismotherDistance: number;
  /** A mismothered cow walks back for her calf this strongly when the rider isn't pushing. */
  motherReturnWeight: number;
  /** A mismothered calf's agitation rise per second (bawling, running about). */
  mismotherAgitation: number;
  // --- walking mindset and attractions ---
  /** How fast a walking, strung mob builds a walking mindset (per second). */
  momentumGain: number;
  /** At full walking mindset, drive fades this much more slowly (0.8 = five times slower). */
  momentumHold: number;
  /** A rider closer than this, m, means the mob is being worked: no drifting off to water or shade. */
  workedDistance: number;
  /** Within this of the dam's edge or a tree's canopy, m, they've arrived and stop walking to it. */
  arriveDistance: number;
  /**
   * Being worked spreads through a mob: an animal counts as worked if its neighbour was, this many
   * seconds per animal away. So the whole of a moving mob leaves water and shade behind, not just the
   * cattle near the rider (Clancy: once they're moving, they come out of the trees and off the water).
   */
  handledSpread: number;
  /** Mobs closer than this (m) draw together into one (Clancy). */
  mergeDistance: number;
  /** How strongly cattle left alone walk towards another mob within mergeDistance. */
  mergeWeight: number;
  /** Seconds left alone before idle cattle drift to shade in the timber. */
  shadeDelay: number;
  /** Pull of nearby timber on idle cattle. */
  shadeWeight: number;
  /** Pull of a dam on cattle within waterRange. */
  waterWeight: number;
  /** Cattle within this distance of a dam can be drawn to it, m. */
  waterRange: number;
  /** Cattle already in the yard draw others through the gate: extra gate pull at 20+ yarded. */
  yardDrawBoost: number;
  /** Animals in the yard drift away from the gate towards the yard centre. */
  yardSettleWeight: number;
}

export const HERD_CONFIG: HerdConfig = {
  count: 130,
  calfFraction: 0.15,
  weanerFraction: 0.25,
  freshFraction: 0.15,
  coatWeights: [0.6, 0.3, 0.1],
  initialGroups: 6,
  strayFraction: 0.05,
  spawnMargin: 25,

  grazeSpeed: 0.25,
  walkSpeed: 1.2,
  trotThreshold: 2.0,
  runSpeed: 6,
  paceSpread: 0.25,
  freshPaceBonus: 0.2,
  speedResponse: 1.5,
  turnRateStanding: 120,
  turnRateMoving: 45,
  turnInPlaceAngle: 75,
  grazeThreshold: 0.35,
  grazeDelay: 4,

  drivePressureGain: 1.2,
  driveDecay: 0.07,
  freshDriveHold: 0.5,
  driveContagion: 0.9,
  startQuorum: 0.3,
  bumpDriveGain: 1.5,
  driveWalkThreshold: 0.12,
  driveFullWalk: 0.4,

  inertiaWeight: 1,
  neighbourRadius: 9,
  separationRadius: 2.2,
  separationWeight: 2,
  cohesionWeight: 0.06,
  cohesionMax: 0.5,
  alignmentWeight: 0.8,
  followFrontBias: 1.5,
  followConeAngle: 45,
  followWeight: 0.9,
  isolatedNeighbourCount: 2,
  rejoinRadius: 70,
  rejoinWeight: 1,
  calfFollowWeight: 1.2,
  wanderWeight: 0.6,

  flightRadius: 14,
  flightFreshScale: 1,
  flightAgitationScale: 0.6,
  balanceAngle: 95,
  driveForwardBias: 0.6,
  pressureWeight: 3,
  pressureSpeedGain: 1,

  agitationGain: 0.04,
  calmApproachSpeed: 3,
  agitationSpeedFactor: 1.5,
  criticalDistanceFraction: 0.4,
  agitationCloseFactor: 5,
  agitationDecay: 0.06,
  agitationContagion: 0.3,
  agitationRunStart: 0.2,
  scatterThreshold: 0.55,
  scatterAngle: 70,
  agitationCohesionLoss: 0.85,

  breakTendencyCow: 0.05,
  breakTendencyWeaner: 0.6,
  breakTendencyCalf: 0.15,
  breakRate: 0.12,
  breakReactScale: 1.4,
  breakSettleTime: 100,
  breakAlertMin: 2,
  breakAlertMax: 4.5,
  breakHardChance: 0.35,
  breakSpillDistance: 22,
  breakSpillHold: 25,
  breakJoinRadius: 6,
  breakJoinChance: 0.5,
  breakSpeed: 1,
  breakStaminaDrain: 0.05,
  breakStaminaRecover: 0.02,
  breakHeadOffDistance: 25,
  breakHeadOffAhead: 0.25,
  breakEscapeDistance: 55,
  breakMaxTime: 15,
  breakChaseFactor: 2.5,
  breakTurnLearn: 0.45,
  breakEscapeLearn: 0.2,
  breakReturnSearch: 70,
  breakSteerWeight: 5,

  millWeight: 1.6,
  millSearch: 40,
  millRiderRange: 30,
  millMinOrbit: 0.6,
  millRise: 0.5,
  millDecay: 0.12,

  fenceAvoidDistance: 6,
  fenceAvoidWeight: 3,
  bodyRadius: 0.7,
  gateAttractRadius: 30,
  gateFunnelWeight: 2.5,
  gateFenceTrace: 10,
  timberHidePressure: 0.3,
  treeAvoidDistance: 3,
  trainRate: 0.025,
  trainSpread: 0.01,
  trainedFollowBoost: 0.8,
  trainedCalm: 0.7,
  trainedRollIn: 1.2,
  leadRollDistance: 22,
  leadResetTime: 45,
  leadResetSlow: 0.25,
  leadPaceLearn: 0.04,
  mismotherDistance: 25,
  motherReturnWeight: 1.4,
  mismotherAgitation: 0.04,
  momentumGain: 0.03,
  momentumHold: 0.8,
  workedDistance: 70,
  arriveDistance: 10,
  handledSpread: 1,
  mergeDistance: 80,
  mergeWeight: 0.6,
  shadeDelay: 90,
  shadeWeight: 0.5,
  waterWeight: 0.45,
  waterRange: 140,
  yardDrawBoost: 1,
  yardSettleWeight: 0.5,
};

export function cloneConfig(overrides: Partial<HerdConfig> = {}): HerdConfig {
  return { ...HERD_CONFIG, coatWeights: [...HERD_CONFIG.coatWeights], ...overrides };
}
