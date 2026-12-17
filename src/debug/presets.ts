import { MOB_SIZE_MAX } from "@/src/game/setup";
import type { HerdConfig } from "@/src/sim/config";

/**
 * One-click starting points on the herd settings page. Each is laid over Clancy's defaults
 * (src/sim/config.ts), so anything a preset doesn't name goes back to its default. The mob make-up
 * (calves, weaners, fresh cattle) is used when a herd is made, so choosing one starts the herd
 * again. A preset can also set the mob size (part of the Muster setup, shared with the game).
 */
export interface Preset {
  id: string;
  label: string;
  /** One line under the button. */
  note: string;
  config: Partial<HerdConfig>;
  mobSize?: number;
}

export const PRESETS: Preset[] = [
  {
    // Clancy's own numbers, unchanged.
    id: "defaults",
    label: "Clancy's settings",
    note: "The defaults, as Clancy set them",
    config: {},
  },
  {
    // Handled weaners: nearly all young cattle with no calves, but they've been worked before, so
    // smaller flight zones, slow to stir, and they follow well. They still test a bit (weaners do)
    // but settle quickly in the mob.
    id: "quiet-weaners",
    label: "Quiet weaners",
    note: "Handled young cattle: test a little, settle fast",
    config: {
      calfFraction: 0,
      weanerFraction: 0.85,
      freshFraction: 0.05,
      flightRadius: 10,
      flightFreshScale: 0.6,
      agitationGain: 0.03,
      agitationDecay: 0.09,
      breakRate: 0.08,
      breakSettleTime: 60,
      followWeight: 1.1,
      alignmentWeight: 1,
    },
  },
  {
    // A wild, unhandled mob: lots of fresh cattle with big flight zones, stirred quickly and slow to
    // settle, testing often and taking mates with them. Hard to hold together.
    id: "fresh-mob",
    label: "Fresh mob",
    note: "Wild cattle: big flight zones, test often",
    config: {
      freshFraction: 0.5,
      weanerFraction: 0.35,
      flightRadius: 20,
      flightFreshScale: 1.3,
      agitationGain: 0.06,
      agitationContagion: 0.45,
      agitationDecay: 0.04,
      breakRate: 0.2,
      breakHardChance: 0.5,
      breakJoinChance: 0.65,
      breakSettleTime: 150,
      followWeight: 0.7,
    },
  },
  {
    // A big breeder mob: the most head the game allows, mostly cows with calves at foot. Quiet and
    // slow, few testers, but calves get mismothered and cows go back for them.
    id: "big-cows",
    label: "Big mob of cows",
    note: "250 cows and calves: quiet, slow, mothering up",
    mobSize: MOB_SIZE_MAX,
    config: {
      calfFraction: 0.3,
      weanerFraction: 0.05,
      freshFraction: 0.1,
      flightRadius: 12,
      walkSpeed: 1,
      breakRate: 0.08,
      motherReturnWeight: 1.8,
      mergeDistance: 100,
    },
  },
];
