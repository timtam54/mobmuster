import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { lookBy, recentreLook, type Session } from "@/src/game/session";
import { RIDERS } from "@/src/riders";
import { gaitFor } from "@/src/riders/horse";
import { loadHorse, type HorseModel } from "./horse/horseModel";
import { BIKE_COLOUR, bikeForeGeometry, HORSE_MODEL_URL, horseForeGeometry } from "./models";

const MOUSE_SENSITIVITY = 0.0022;
const WHEEL_SENSITIVITY = 0.003;

// Load once per page; later musters reuse it.
let horsePromise: Promise<HorseModel> | null = null;
const getHorse = () => (horsePromise ??= loadHorse(HORSE_MODEL_URL));

/**
 * First-person desktop view from the saddle (or bike seat). The camera sits
 * at the rider's eye height and turns with the horse; the mouse adds look
 * yaw/pitch on top. No bob or sway is applied to the camera: the only camera
 * motion is what the player's own steering and looking cause. The horse's
 * head and neck move with its own walk/idle animation instead.
 *
 * Uses the rigged horse model when it loads, with the procedural horse as
 * the fallback (and for the moment while it loads).
 */
export function RiderView({ session, lookEnabled }: { session: Session; lookEnabled: boolean }) {
  const camera = useThree((s) => s.camera);
  const gl = useThree((s) => s.gl);
  const foreRef = useRef<THREE.Group>(null);
  const neckRef = useRef<THREE.Mesh>(null);
  const [horse, setHorse] = useState<HorseModel | null>(null);

  const kind = session.riderKind;

  useEffect(() => {
    if (kind !== "horse") return;
    let live = true;
    getHorse().then(
      (h) => live && setHorse(h),
      (e) => console.warn("Horse model failed to load; using the procedural horse.", e),
    );
    return () => {
      live = false;
    };
  }, [kind]);

  const useModel = kind === "horse" && horse !== null;
  const eye = useModel ? horse.eyeHeight : RIDERS[kind].eyeHeight;

  const fore = useMemo(
    () =>
      kind === "horse"
        ? { geo: horseForeGeometry(), mat: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, side: THREE.DoubleSide }) }
        : { geo: bikeForeGeometry(), mat: new THREE.MeshStandardMaterial({ color: BIKE_COLOUR, roughness: 0.4 }) },
    [kind],
  );

  useEffect(() => {
    if (!lookEnabled) return;
    const onMove = (e: MouseEvent) => {
      if (document.pointerLockElement !== gl.domElement) return;
      lookBy(session, -e.movementX * MOUSE_SENSITIVITY, -e.movementY * MOUSE_SENSITIVITY);
    };
    // Two-finger swipe on a trackpad (or Magic Mouse) also looks around.
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      lookBy(session, -e.deltaX * WHEEL_SENSITIVITY, -e.deltaY * WHEEL_SENSITIVITY);
    };
    window.addEventListener("mousemove", onMove);
    gl.domElement.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      window.removeEventListener("mousemove", onMove);
      gl.domElement.removeEventListener("wheel", onWheel);
    };
  }, [gl, lookEnabled, session]);

  useFrame((state, dt) => {
    const r = session.riderState;
    if (lookEnabled) recentreLook(session, Math.min(dt, 0.1));
    camera.position.set(r.x, eye, r.z);
    // Camera looks down -z; the rider faces (sin h, cos h), so add PI.
    camera.rotation.set(session.look.pitch, r.heading + Math.PI + session.look.yaw, 0, "YXZ");

    const g = foreRef.current!;
    g.position.set(r.x, 0, r.z);
    g.rotation.set(0, r.heading, 0);

    if (useModel) {
      // Blend idle -> walk with speed, and play the walk faster as the horse speeds up.
      const sp = Math.abs(r.speed);
      const w = Math.min(1, sp / 0.6);
      horse.walk?.setEffectiveWeight(w);
      horse.idle?.setEffectiveWeight(1 - w);
      horse.walk?.setEffectiveTimeScale(Math.min(2.8, Math.max(0.5, sp / 1.7)));
      horse.mixer.update(Math.min(dt, 0.1));
    } else if (kind === "horse" && neckRef.current) {
      // Procedural fallback: head nod with gait, on the model only.
      const gait = gaitFor(r.speed);
      const rate = gait === "walk" ? 4 : gait === "trot" ? 9 : gait === "stand" ? 0 : 7;
      const amp = gait === "walk" ? 0.025 : gait === "trot" ? 0.015 : gait === "stand" ? 0 : 0.04;
      neckRef.current.rotation.x = Math.sin(state.clock.elapsedTime * rate) * amp;
      neckRef.current.position.y = Math.sin(state.clock.elapsedTime * rate) * amp * 0.5;
    }
  });

  return (
    <group ref={foreRef}>
      {useModel ? <primitive object={horse.root} /> : <mesh ref={neckRef} geometry={fore.geo} material={fore.mat} />}
    </group>
  );
}
