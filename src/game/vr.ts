import { createXRStore } from "@react-three/xr";
import { useEffect, useState } from "react";

/**
 * The VR headset session (Meta Quest browser, WebXR). One store for the app: the start screen's
 * "Ride in VR" button enters it, and the scene's VRRig puts the headset in the saddle.
 */
export const xrStore = createXRStore({
  // Never pretend to be a headset on the computer (the library's default on localhost).
  emulate: false,
  // Lower detail at the edges of each lens, where the eye barely sees it: a big saving on the Quest.
  foveation: 1,
  // Controllers show with a pointing ray (to drag the info panel about), but no grabbing or teleporting:
  // riding is on the thumbstick.
  controller: { grabPointer: false, teleportPointer: false },
  hand: { rayPointer: false, grabPointer: false, touchPointer: false, teleportPointer: false },
  offerSession: false,
});

/** True once we know this browser can do immersive VR (the Quest's browser; not phones or computers). */
export function useVRSupported(): boolean {
  const [ok, setOk] = useState(false);
  useEffect(() => {
    let live = true;
    const xr = (navigator as Navigator & { xr?: { isSessionSupported(m: string): Promise<boolean> } }).xr;
    xr?.isSessionSupported("immersive-vr").then(
      (yes) => live && setOk(yes),
      () => {},
    );
    return () => {
      live = false;
    };
  }, []);
  return ok;
}

/** True while the headset is in VR. */
export function useInVR(): boolean {
  const [inVR, setInVR] = useState(() => xrStore.getState().session != null);
  useEffect(() => xrStore.subscribe((s) => setInVR(s.session != null)), []);
  return inVR;
}

/**
 * How you ride in VR: the thumbstick, or your hands (reins on the horse, handlebars on the bike,
 * walking round the room on foot). Either way the thumbstick still works when your hands are free.
 */
export type VRControl = "stick" | "hands";
const CONTROL_KEY = "muster-vr-control";

export function loadVRControl(): VRControl {
  try {
    return localStorage.getItem(CONTROL_KEY) === "hands" ? "hands" : "stick";
  } catch {
    return "stick";
  }
}

export function saveVRControl(c: VRControl): void {
  try {
    localStorage.setItem(CONTROL_KEY, c);
  } catch {
    // Not remembered; fine.
  }
}

/** What "hands" means for this rider. */
export function handsLabel(kind: string): string {
  return kind === "bike" ? "Handlebars" : kind === "foot" ? "Walk" : "Reins";
}
