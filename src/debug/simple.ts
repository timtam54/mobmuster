import { HERD_CONFIG, type HerdConfig } from "@/src/sim/config";
import { SETTINGS, tidy, type Highlight } from "./settings";

/**
 * The Simple page's sliders. Each one turns a few settings up or down together, as a multiplier
 * on Clancy's defaults: at 1× they're the defaults, at 2× each key is doubled (or halved, for the
 * ones marked -1, where a smaller number means more of the thing). Values are kept inside each
 * key's Advanced slider range.
 */
export interface SimpleSlider {
  id: string;
  label: string;
  /** Words for the two ends: [turned down, turned up]. */
  ends: [string, string];
  /** The settings it moves, and which way (1: with the slider, -1: against it). */
  keys: [keyof HerdConfig, 1 | -1][];
  /** Multiplier range, low and high. */
  range: [number, number];
  shows?: Highlight;
}

export const SIMPLE_SLIDERS: SimpleSlider[] = [
  {
    id: "flighty",
    label: "How flighty",
    ends: ["Calmer", "Flightier"],
    keys: [
      ["flightRadius", 1],
      ["flightFreshScale", 1],
    ],
    range: [0.4, 2.5],
    shows: "flight",
  },
  {
    id: "stir",
    label: "How easily stirred up",
    ends: ["Steadier", "Stir easier"],
    keys: [
      ["agitationGain", 1],
      ["agitationSpeedFactor", 1],
      ["agitationContagion", 1],
    ],
    range: [0.25, 3],
    shows: "flight",
  },
  {
    id: "test",
    label: "How much they test you",
    ends: ["Test less", "Test more"],
    keys: [
      ["breakRate", 1],
      ["breakHardChance", 1],
      ["breakJoinChance", 1],
    ],
    range: [0.25, 3],
    shows: "headoff",
  },
  {
    id: "follow",
    label: "How strongly they follow",
    ends: ["Looser, wander", "Follow tighter"],
    keys: [
      ["followWeight", 1],
      ["alignmentWeight", 1],
      ["cohesionWeight", 1],
    ],
    range: [0.25, 2.5],
    shows: "follow",
  },
  {
    id: "pace",
    label: "Walking pace",
    ends: ["Slower", "Faster"],
    keys: [["walkSpeed", 1]],
    range: [0.6, 1.6],
  },
  {
    id: "settle",
    label: "How quickly they settle",
    ends: ["Settle slower", "Settle faster"],
    keys: [
      ["agitationDecay", 1],
      ["breakSettleTime", -1],
    ],
    range: [0.33, 3],
  },
  {
    id: "keepWalking",
    label: "How long they keep walking",
    ends: ["Stop sooner", "Walk on longer"],
    keys: [
      ["driveDecay", -1],
      ["momentumGain", 1],
    ],
    range: [0.33, 3],
  },
];

/** A key's value at multiplier m, kept inside its slider range. */
function scaled(key: keyof HerdConfig, dir: 1 | -1, m: number): number {
  const v = (HERD_CONFIG[key] as number) * m ** dir;
  const st = SETTINGS.get(key);
  return tidy(st ? Math.min(st.max, Math.max(st.min, v)) : v);
}

/** The settings a simple slider sets at multiplier m. */
export function applySimple(sl: SimpleSlider, m: number): Partial<HerdConfig> {
  return Object.fromEntries(sl.keys.map(([k, dir]) => [k, scaled(k, dir, m)]));
}

/**
 * Where a simple slider sits for the current settings: the multiplier its first key implies, and
 * whether its keys disagree (one was changed on its own in Advanced, or by a preset).
 */
export function readSimple(sl: SimpleSlider, cfg: HerdConfig): { m: number; mixed: boolean } {
  const [k0, d0] = sl.keys[0];
  const ratio = (cfg[k0] as number) / (HERD_CONFIG[k0] as number);
  const m = ratio > 0 ? Math.min(sl.range[1], Math.max(sl.range[0], ratio ** d0)) : sl.range[0];
  const mixed = sl.keys.some(([k, dir]) => Math.abs((cfg[k] as number) - scaled(k, dir, m)) > Math.abs(HERD_CONFIG[k] as number) * 0.04);
  return { m, mixed };
}

/** The multiplier in words, e.g. "Flightier ×1.5", "As Clancy set it". */
export function describeSimple(sl: SimpleSlider, m: number): string {
  if (m > 0.95 && m < 1.05) return "As Clancy set it";
  return `${sl.ends[m > 1 ? 1 : 0]} ×${m.toFixed(m < 1 ? 2 : 1)}`;
}
