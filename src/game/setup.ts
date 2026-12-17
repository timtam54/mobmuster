import type { Rocks, Timber } from "@/src/sim/world";
import type { ScenarioId } from "./scenarios";

/**
 * What kind of muster to set up, chosen on the start screen. Bigger mobs,
 * more timber and a second yard each make it harder.
 */
export interface MusterSetup {
  /** Head of cattle, 20–250 (250 is about what a standalone VR headset can draw smoothly). */
  mobSize: number;
  timber: Timber;
  /** Boulders in the paddock: ride into one (or a tree) at speed and you crash. */
  rocks: Rocks;
  /** A dam in the paddock that idle and walking cattle are drawn to (on unless turned off). */
  water?: boolean;
  /** 1: paddock straight into the yard. 2: a holding yard, then a narrow gate into the final yard. */
  yards: 1 | 2;
  /**
   * "paddock": gather the mob in the paddock and walk it into the yards.
   * "yards": yard work: start in the holding yard with the cattle and put them through into the next yard.
   * Or a short exercise for one skill (scenarios.ts): ring a fresh mob, roll a fast lead, a tight gate, mothering up.
   */
  exercise: "paddock" | "yards" | ScenarioId;
  /** Light and haze: "morning" (low warm sun, long shadows) or midday (the usual look). Looks only. */
  timeOfDay?: "morning" | "midday";
}

export const MOB_SIZE_MIN = 20;
export const MOB_SIZE_MAX = 250;

export const DEFAULT_SETUP: MusterSetup = { mobSize: 130, timber: "none", rocks: "none", yards: 1, exercise: "paddock" };
/** A sensible mob for yard work: a pen-full. */
export const YARD_WORK_MOB = 40;

/** localStorage key, shared by the start screen and the /debug page. */
export const SETUP_KEY = "muster-setup";
const KEY = SETUP_KEY;

export function loadSetup(): MusterSetup {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const s = { ...DEFAULT_SETUP, ...(JSON.parse(raw) as Partial<MusterSetup>) };
      s.mobSize = Math.max(MOB_SIZE_MIN, Math.min(MOB_SIZE_MAX, Math.round(s.mobSize) || DEFAULT_SETUP.mobSize));
      return s;
    }
  } catch {
    // Storage blocked or bad data: use the defaults.
  }
  return { ...DEFAULT_SETUP };
}

export function saveSetup(s: MusterSetup): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    // Private browsing: it just won't be remembered.
  }
}

/** Yard work always has two yards: you're working them from one into the next. */
export function normaliseSetup(s: MusterSetup): MusterSetup {
  if (s.exercise === "yards") return { ...s, yards: 2, timber: "none", rocks: "none" };
  // The skill exercises are on an open paddock with one yard, so it's only about the skill.
  if (s.exercise !== "paddock") return { ...s, yards: 1, timber: "none", rocks: "none", water: false };
  return s;
}
