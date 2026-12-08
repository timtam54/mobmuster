import type { HerdConfig } from "@/src/sim/config";

/**
 * Herd tuning saved from the /debug page. It lives in this browser only
 * (there's no server), and is applied to /debug and to the game's musters,
 * not to Clancy's guided demo, which stays on the built-in values. To make
 * values the defaults for everyone, they go into src/sim/config.ts.
 */
const KEY = "muster-tuning";

export function loadTuning(): Partial<HerdConfig> {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as Partial<HerdConfig>) : {};
  } catch {
    return {};
  }
}

/** Save the values that differ from the defaults (an empty object clears the saved tuning). */
export function saveTuning(diff: Partial<HerdConfig>): boolean {
  try {
    if (Object.keys(diff).length === 0) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, JSON.stringify(diff));
    return true;
  } catch {
    return false;
  }
}
