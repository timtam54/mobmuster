import { useEffect } from "react";
import type { RiderControls } from "@/src/riders/types";

/** Desktop input: W/S (or arrows) urge/check, A/D steer, Shift to run on foot. Writes into controls in place. */
export function useKeyboardControls(controls: RiderControls, enabled = true): void {
  useEffect(() => {
    if (!enabled) return;
    const keys = new Set<string>();
    const apply = () => {
      controls.throttle = keys.has("w") || keys.has("arrowup") ? 1 : 0;
      controls.run = keys.has("shift");
      controls.brake = keys.has("s") || keys.has("arrowdown") || keys.has(" ") ? 1 : 0;
      controls.steer =
        (keys.has("d") || keys.has("arrowright") ? 1 : 0) - (keys.has("a") || keys.has("arrowleft") ? 1 : 0);
    };
    const down = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      if (["arrowup", "arrowdown", "arrowleft", "arrowright", " "].includes(k)) e.preventDefault();
      keys.add(k);
      apply();
    };
    const up = (e: KeyboardEvent) => {
      keys.delete(e.key.toLowerCase());
      apply();
    };
    const blur = () => {
      keys.clear();
      apply();
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", blur);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", blur);
      blur();
    };
  }, [controls, enabled]);
}
