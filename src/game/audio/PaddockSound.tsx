import { useFrame, useThree } from "@react-three/fiber";
import { useEffect } from "react";
import type { Session } from "@/src/game/session";
import { soundscape } from "./soundscape";

/**
 * The paddock's sound (ambience, cattle, the horse under you). Mount inside the R3F <Canvas>;
 * the listener is the camera, so in VR you hear things where they are as you turn your head.
 * Silent unless `running`. Call `soundscape.unlock()` from the Ride click first (browsers only
 * start audio from a user gesture); `soundscape.setVolume(0..1)` / `soundscape.setMuted(bool)`
 * for a UI toggle.
 */
export function Soundscape({ session, running }: { session: Session; running: boolean }) {
  const camera = useThree((s) => s.camera);
  useFrame((_, dt) => soundscape.update(session, running, camera, dt));
  useEffect(() => () => soundscape.setRunning(false), []);
  return null;
}

/** Start the soundscape's audio (call from a click or tap). */
export function unlockSoundscape() {
  soundscape.unlock();
}
