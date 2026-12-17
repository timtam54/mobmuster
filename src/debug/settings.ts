import { HERD_CONFIG, type HerdConfig } from "@/src/sim/config";

/**
 * The herd settings page's sliders, in plain English: each tuning value with a human name, a
 * one-line description (from its doc comment in src/sim/config.ts), its slider range, and what to
 * light up on the map while the pointer is over it.
 */

/** Things the map can draw to show what a slider does. */
export type Highlight =
  | "flight"
  | "balance"
  | "follow"
  | "neighbours"
  | "merge"
  | "worked"
  | "water"
  | "shade"
  | "headoff"
  | "leadRoll"
  | "mother"
  | "gate"
  | "ring";

/** What the map shows for each highlight (a caption under the map while it's lit). */
export const HIGHLIGHT_CAPTIONS: Record<Highlight, string> = {
  flight: "Rings: each animal's flight zone (fresh cattle orange). Inner rider ring: \"too close\".",
  balance: "Wedges on the nearest cattle: rider in amber turns them back, in blue drives them on.",
  follow: "Cones on the nearest cattle: the animals ahead they follow.",
  neighbours: "Nearest cattle: outer ring is who they pay attention to, inner ring their personal space.",
  merge: "Shaded halos: where halos of two mobs touch, they're within merge distance and draw together.",
  worked: "Ring round the rider: cattle inside it are being worked and won't drift to water or shade.",
  water: "Rings round the dam: the outer one is how far it draws cattle, the inner one where they've arrived.",
  shade: "Rings round the trees: where idle cattle drift to for shade.",
  headoff: "Ring round the rider: get ahead of a breakaway's shoulder inside it to head it off.",
  leadRoll: "Ring round the rider: a lead animal with the rider this close ahead of its shoulder gets rolled back.",
  mother: "Calves joined to their mothers: red lines are mismothered (too far apart).",
  gate: "Ring round the gate: moving cattle inside it are drawn through.",
  ring: "Ring round the rider: circle within this of a group's edge to set it ringing.",
};

export interface Setting {
  key: keyof HerdConfig;
  label: string;
  /** One plain line on what it does. */
  desc: string;
  min: number;
  max: number;
  step: number;
  /** What to draw on the map while this slider is hovered or focused. */
  shows?: Highlight;
}

export interface SettingGroup {
  id: string;
  title: string;
  /** Shown under the heading. */
  note?: string;
  /** What to draw on the map while the group's heading is hovered. */
  shows?: Highlight;
  settings: Setting[];
}

const s = (
  key: keyof HerdConfig,
  label: string,
  desc: string,
  min: number,
  max: number,
  step: number,
  shows?: Highlight,
): Setting => ({ key, label, desc, min, max, step, shows });

/** Every slider on the Advanced page, under the same headings as src/sim/config.ts. */
export const GROUPS: SettingGroup[] = [
  {
    id: "flight",
    title: "Flight zone & point of balance",
    shows: "flight",
    settings: [
      s("flightRadius", "Flight zone", "How close (m) a quiet animal lets the rider come before it moves away.", 4, 40, 1, "flight"),
      s("flightFreshScale", "Fresh cattle's extra flight zone", "How much bigger a fresh animal's flight zone is (1 = twice as big).", 0, 3, 0.1, "flight"),
      s("flightAgitationScale", "Stirred-up cattle's extra flight zone", "How much the flight zone grows when an animal is fully stirred up.", 0, 2, 0.05, "flight"),
      s("balanceAngle", "Point of balance", "Angle (°) from the nose back to the shoulder: ahead of it turns them, behind drives them.", 45, 135, 5, "balance"),
      s("driveForwardBias", "Drive straight on", "Rider behind the shoulder: 1 keeps them on their own line, 0 sends them straight away.", 0, 1, 0.05, "balance"),
    ],
  },
  {
    id: "moving",
    title: "Moving & following",
    shows: "follow",
    settings: [
      s("walkSpeed", "Walking pace", "Normal walking speed, m/s (1.2 matches the footage).", 0.5, 2.5, 0.05),
      s("runSpeed", "Gallop speed", "Flat-out speed of a panicked or bolting animal, m/s.", 2, 10, 0.5),
      s("drivePressureGain", "Pressure gets them moving", "How quickly rider pressure makes an animal want to walk.", 0, 4, 0.1, "flight"),
      s("driveDecay", "Stop when left alone", "How quickly a mob stops walking once the pressure's off.", 0, 0.5, 0.01),
      s("driveContagion", "Walking spreads", "How quickly the urge to walk spreads from moving cattle to their mates.", 0, 3, 0.1, "neighbours"),
      s("startQuorum", "How many must move first", "Share of its neighbours that must be walking before a standing animal joins in.", 0, 1, 0.05, "neighbours"),
      s("momentumGain", "Walking mindset builds", "How fast a strung-out walking mob gets into the habit of walking.", 0, 0.1, 0.005),
      s("momentumHold", "Walking mindset holds", "How much longer a mob in the walking habit keeps going on its own (0.8 = five times).", 0, 1, 0.05),
      s("neighbourRadius", "Neighbour distance", "How far (m) an animal pays attention to other cattle.", 3, 20, 0.5, "neighbours"),
      s("separationRadius", "Personal space", "Closer than this (m) and it steps away from its mate.", 1, 5, 0.1, "neighbours"),
      s("separationWeight", "Keep personal space", "How strongly cattle keep their personal space.", 0, 6, 0.1, "neighbours"),
      s("cohesionWeight", "Pull together", "Pull towards the middle of its mates. Low, so the mob can string out.", 0, 0.5, 0.01, "neighbours"),
      s("alignmentWeight", "Head the same way", "How much it copies the direction its moving mates are heading.", 0, 3, 0.05, "follow"),
      s("followWeight", "Follow the leaders", "Steer after moving cattle in front: this makes a lead and a column.", 0, 3, 0.05, "follow"),
      s("followConeAngle", "Follow cone", "How wide (°, each side of the nose) an animal looks for cattle to follow.", 10, 90, 5, "follow"),
    ],
  },
  {
    id: "stirring",
    title: "Stirring up",
    shows: "flight",
    settings: [
      s("agitationGain", "Stirred by pressure", "How fast steady pressure from a quiet rider stirs cattle up.", 0, 0.3, 0.01, "flight"),
      s("agitationSpeedFactor", "Stirred by riding fast", "Extra stirring for every m/s the rider comes in faster than a walk.", 0, 4, 0.1),
      s("agitationCloseFactor", "Stirred by crowding", "Extra stirring when the rider is \"too close\" (inside the inner ring).", 0, 10, 0.5, "flight"),
      s("agitationDecay", "Settle down", "How fast a stirred-up animal settles (0.06: a stirred lead runs ~15 s).", 0, 0.3, 0.01),
      s("agitationContagion", "Stirring spreads", "How fast being stirred up spreads to calmer mates.", 0, 2, 0.05, "neighbours"),
      s("scatterThreshold", "Scatter point", "How stirred up (0–1) before cattle split off each on their own escape line.", 0.1, 1, 0.05),
    ],
  },
  {
    id: "breaks",
    title: "Breakaways",
    shows: "headoff",
    settings: [
      s("breakRate", "How often they test", "Breaks per second for a real tester on the open edge under full pressure. 0 turns them off.", 0, 1, 0.02),
      s("breakHardChance", "Bolts rather than spills", "Chance a break is a committed bolt instead of a short spill.", 0, 1, 0.05),
      s("breakReactScale", "Testing distance", "How close the rider must be to set off a test, in flight zones.", 0.5, 3, 0.1, "flight"),
      s("breakSettleTime", "Settling in the mob", "Seconds of quiet in the mob that cut testing by about two thirds.", 10, 400, 10),
      s("breakJoinChance", "Mates go with it", "Chance a nearby mate takes off with a breakaway.", 0, 1, 0.05),
      s("breakHeadOffDistance", "Heading-off distance", "How close (m) the rider must get ahead of a bolter's shoulder to turn it.", 5, 60, 1, "headoff"),
      s("breakTurnLearn", "Lesson from being turned", "Testing left after being headed off (0.45 = less than half).", 0, 1, 0.05),
      s("breakEscapeLearn", "Lesson from getting away", "Testing added when a bolter is chased away: running worked.", 0, 1, 0.05),
    ],
  },
  {
    id: "ringing",
    title: "Ringing & training",
    shows: "ring",
    settings: [
      s("millWeight", "Ringing strength", "How strongly cattle circle when the rider rings them. 0 turns it off.", 0, 4, 0.1, "ring"),
      s("millRiderRange", "Ringing distance", "Circle within this (m) of a group's edge to set it ringing.", 10, 60, 1, "ring"),
      s("trainRate", "Learn from ringing", "How fast cattle learn to follow and tuck in while being rung.", 0, 0.1, 0.005),
      s("trainedFollowBoost", "Trained cattle follow", "How much harder fully trained cattle follow and hold together (1 = twice).", 0, 2, 0.1, "follow"),
      s("trainedCalm", "Trained cattle are quiet", "How much less flighty, less stirred and less testing trained cattle are.", 0, 1, 0.05),
      s("trainedRollIn", "Tuck and roll in", "How strongly trained cattle pushed on the edge turn back into the mob.", 0, 3, 0.1),
    ],
  },
  {
    id: "lead",
    title: "Lead & mothering",
    shows: "leadRoll",
    settings: [
      s("leadRollDistance", "Rolling-the-lead distance", "Rider this close (m) ahead of a lead animal's shoulder rolls it back.", 5, 50, 1, "leadRoll"),
      s("leadPaceLearn", "Rolled leaders slow for good", "Each roll takes this share off an animal's pace, so softer cattle end up leading.", 0, 0.15, 0.01, "leadRoll"),
      s("mismotherDistance", "Mismothered distance", "A calf this far (m) from its mother is lost.", 10, 60, 1, "mother"),
      s("motherReturnWeight", "Cows go back for calves", "How strongly a cow walks back for her lost calf when not pushed.", 0, 4, 0.1, "mother"),
    ],
  },
  {
    id: "attract",
    title: "Water, shade & merging",
    shows: "water",
    settings: [
      s("workedDistance", "Being worked", "Rider closer than this (m): the mob is being worked and won't drift off.", 20, 200, 5, "worked"),
      s("arriveDistance", "Arrived", "Within this (m) of the dam or a tree's shade, they stop walking to it.", 2, 30, 1, "water"),
      s("waterWeight", "Pull of water", "How strongly cattle left alone walk to the dam.", 0, 2, 0.05, "water"),
      s("waterRange", "Water range", "Cattle within this (m) of a dam can be drawn to it.", 20, 300, 10, "water"),
      s("shadeDelay", "Time before shade", "Seconds left alone before idle cattle drift to shade.", 10, 300, 10, "shade"),
      s("shadeWeight", "Pull of shade", "How strongly idle cattle walk to nearby timber.", 0, 2, 0.05, "shade"),
      s("mergeDistance", "Merge distance", "Mobs closer than this (m) draw together into one.", 0, 200, 5, "merge"),
      s("mergeWeight", "Pull between mobs", "How strongly cattle left alone walk to another mob in range.", 0, 2, 0.05, "merge"),
    ],
  },
  {
    id: "yard",
    title: "Yard",
    shows: "gate",
    settings: [
      s("gateAttractRadius", "Gate draw distance", "Moving cattle within this (m) of an open gate are drawn through.", 5, 80, 1, "gate"),
      s("gateFunnelWeight", "Gate pull", "How strongly the gate draws them in.", 0, 6, 0.1, "gate"),
      s("yardDrawBoost", "Pull of the yard", "Cattle already in the yard draw the rest through the gate (full effect at 20 in).", 0, 3, 0.1, "gate"),
    ],
  },
  {
    id: "mob",
    title: "The mob",
    note: "Used when a herd is made: press restart to see a change.",
    settings: [
      s("calfFraction", "Calves", "Share of the mob that are calves (follow their mothers, a bit flightier).", 0, 0.5, 0.05, "mother"),
      s("weanerFraction", "Weaners", "Share of the adults that are weaners: young, independent, the usual testers.", 0, 1, 0.05),
      s("freshFraction", "Fresh cattle", "Share that are fresh: bigger flight zones, stir quicker, walk into the lead.", 0, 1, 0.05, "flight"),
    ],
  },
];

/** Every slider by key. */
export const SETTINGS = new Map<keyof HerdConfig, Setting>(GROUPS.flatMap((g) => g.settings.map((x) => [x.key, x] as const)));

/** A human name for any setting (the code key if it has no slider). */
export function labelFor(key: keyof HerdConfig): string {
  return SETTINGS.get(key)?.label ?? key;
}

/** A setting's value for showing: short, no float noise. */
export function formatValue(v: unknown): string {
  if (typeof v !== "number") return JSON.stringify(v);
  if (v >= 1e5) return "off";
  return String(Number(v.toPrecision(3)));
}

/** Round to 3 significant figures, so scaled values stay readable. */
export function tidy(v: number): number {
  return Number(v.toPrecision(3));
}

/** The settings that differ from the defaults (mob size is the muster setup's, not tuning). */
export function changedKeys(cfg: HerdConfig): (keyof HerdConfig)[] {
  return (Object.keys(cfg) as (keyof HerdConfig)[]).filter(
    (k) => k !== "count" && JSON.stringify(cfg[k]) !== JSON.stringify(HERD_CONFIG[k]),
  );
}
