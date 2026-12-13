import { useFrame, useThree } from "@react-three/fiber";
import { useXR } from "@react-three/xr";
import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { lookBy, recentreLook, setEyeHeight, type Session } from "@/src/game/session";
import { RIDERS } from "@/src/riders";
import { gaitFor } from "@/src/riders/horse";
import { loadBike, type BikeModel } from "./bikeModel";
import { loadHorse, type HorseModel } from "./horse/horseModel";
import {
  BIKE_COLOUR,
  BIKE_MODEL_URL,
  bikeForeGeometry,
  HORSE_MODEL_URL,
  horseForeGeometry,
} from "./models";

const MOUSE_SENSITIVITY = 0.0022;
const WHEEL_SENSITIVITY = 0.003;

// Load once per page; later musters reuse it.
let horsePromise: Promise<HorseModel> | null = null;
const getHorse = () => (horsePromise ??= loadHorse(HORSE_MODEL_URL));
let bikePromise: Promise<BikeModel> | null = null;
const getBike = () => (bikePromise ??= loadBike(BIKE_MODEL_URL));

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
export function RiderView({
  session,
  lookEnabled,
  briefing = false,
  gateView = false,
}: {
  session: Session;
  lookEnabled: boolean;
  /** Play the opening fly-over: the paddock, then the gate and yards, then down into the saddle. */
  briefing?: boolean;
  /** Rise up to a view from above of the rider and the gate (eases in and out). */
  gateView?: boolean;
}) {
  const aerial = useRef(0);
  const briefStart = useRef<number | null>(null);
  const camera = useThree((s) => s.camera);
  const gl = useThree((s) => s.gl);
  const foreRef = useRef<THREE.Group>(null);
  const neckRef = useRef<THREE.Mesh>(null);
  const [horse, setHorse] = useState<HorseModel | null>(null);
  const [bike, setBike] = useState<BikeModel | null>(null);

  const kind = session.riderKind;
  // In VR the headset owns the camera (see VRRig); this only places the horse or bike.
  const inVR = useXR((s) => s.session != null);

  useEffect(() => {
    let live = true;
    if (kind === "horse") {
      getHorse().then(
        (h) => live && setHorse(h),
        (e) =>
          console.warn(
            "Horse model failed to load; using the procedural horse.",
            e,
          ),
      );
    } else if (kind === "bike") {
      getBike().then(
        (b) => live && setBike(b),
        (e) =>
          console.warn(
            "Bike model failed to load; using the procedural bike.",
            e,
          ),
      );
    }
    return () => {
      live = false;
    };
  }, [kind]);

  const useModel = kind === "horse" && horse !== null;
  const useBikeModel = kind === "bike" && bike !== null;
  const eye = useModel
    ? horse.eyeHeight
    : useBikeModel
      ? bike.eyeHeight
      : RIDERS[kind].eyeHeight;

  const fore = useMemo(
    () =>
      kind === "horse"
        ? {
            geo: horseForeGeometry(),
            mat: new THREE.MeshStandardMaterial({
              vertexColors: true,
              roughness: 0.8,
              side: THREE.DoubleSide,
            }),
          }
        : {
            geo: bikeForeGeometry(),
            mat: new THREE.MeshStandardMaterial({
              color: BIKE_COLOUR,
              roughness: 0.4,
            }),
          },
    [kind],
  );

  useEffect(() => {
    if (!lookEnabled) return;
    const onMove = (e: MouseEvent) => {
      if (document.pointerLockElement !== gl.domElement) return;
      lookBy(
        session,
        -e.movementX * MOUSE_SENSITIVITY,
        -e.movementY * MOUSE_SENSITIVITY,
      );
    };
    // Two-finger swipe on a trackpad (or Magic Mouse) also looks around.
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      lookBy(
        session,
        -e.deltaX * WHEEL_SENSITIVITY,
        -e.deltaY * WHEEL_SENSITIVITY,
      );
    };
    window.addEventListener("mousemove", onMove);
    gl.domElement.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      window.removeEventListener("mousemove", onMove);
      gl.domElement.removeEventListener("wheel", onWheel);
    };
  }, [gl, lookEnabled, session]);

  function placeFore(r: Session["riderState"]) {
    const g = foreRef.current;
    if (!g) return;
    g.position.set(r.x, 0, r.z);
    g.rotation.set(0, r.heading, 0);
  }

  function animateFore(time: number, dt: number) {
    const r = session.riderState;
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
      const rate =
        gait === "walk" ? 4 : gait === "trot" ? 9 : gait === "stand" ? 0 : 7;
      const amp =
        gait === "walk"
          ? 0.025
          : gait === "trot"
            ? 0.015
            : gait === "stand"
              ? 0
              : 0.04;
      neckRef.current.rotation.x = Math.sin(time * rate) * amp;
      neckRef.current.position.y = Math.sin(time * rate) * amp * 0.5;
    }
  }

  useFrame((state, dt) => {
    const r = session.riderState;
    setEyeHeight(session, eye);
    if (inVR) {
      placeFore(r);
      animateFore(state.clock.elapsedTime, dt);
      return;
    }
    if (lookEnabled) recentreLook(session, Math.min(dt, 0.1));
    camera.position.set(r.x, eye, r.z);
    // Camera looks down -z; the rider faces (sin h, cos h), so add PI.
    camera.rotation.set(
      session.look.pitch,
      r.heading + Math.PI + session.look.yaw,
      0,
      "YXZ",
    );
    // View from above: ease up into it and back down to the saddle.
    aerial.current = THREE.MathUtils.clamp(
      aerial.current + (gateView ? dt : -dt) / AERIAL_EASE_SECONDS,
      0,
      1,
    );
    if (aerial.current > 0)
      aerialView(
        camera,
        session,
        THREE.MathUtils.smootherstep(aerial.current, 0, 1),
      );
    if (briefing) {
      briefStart.current ??= state.clock.elapsedTime;
      flyOver(
        camera,
        session,
        (state.clock.elapsedTime - briefStart.current) / BRIEFING_SECONDS,
      );
    } else {
      briefStart.current = null;
    }

    placeFore(r);
    animateFore(state.clock.elapsedTime, dt);
  });

  return (
    <group ref={foreRef}>
      {useModel ? (
        <primitive object={horse.root} />
      ) : useBikeModel ? (
        <primitive object={bike.root} />
      ) : kind === "foot" ? null : (
        <mesh ref={neckRef} geometry={fore.geo} material={fore.mat} />
      )}
    </group>
  );
}

/** Length of the opening fly-over, seconds. */
export const BRIEFING_SECONDS = 12;

const _from = new THREE.Vector3();
const _to = new THREE.Vector3();
const _look = new THREE.Vector3();
const _lookTo = new THREE.Vector3();

/**
 * The opening fly-over, t from 0 to 1: high over the whole paddock, across to
 * the gate and yards, then down into the saddle. The camera already holds the
 * rider's view, which is the last shot. Only used for the briefing; the ride
 * itself is always from the saddle.
 */
function flyOver(camera: THREE.Camera, session: Session, t: number) {
  if (t >= 1) return;
  const w = session.world;
  const gx = w.gate.x;
  const gz = w.gate.z;
  const span = w.paddock.maxZ - w.paddock.minZ;
  // Rider's own view: where the camera is now, looking where it's looking.
  const eye = camera.position.clone();
  const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
  const riderLook = eye.clone().addScaledVector(fwd, 20);
  const yards = session.setup.exercise === "yards" && w.holding;
  const hx = yards ? (w.holding!.minX + w.holding!.maxX) / 2 : 0;
  const hz = yards ? (w.holding!.minZ + w.holding!.maxZ) / 2 - 12 : 0;
  const shots: [number, THREE.Vector3, THREE.Vector3][] = yards
    ? [
        // Yard work: look over the holding yard and the final yard, then down to where you stand.
        [
          0,
          new THREE.Vector3(hx + 55, 70, hz + 75),
          new THREE.Vector3(hx, 0, hz),
        ],
        [
          0.5,
          new THREE.Vector3(hx + 35, 45, hz + 55),
          new THREE.Vector3(hx, 0, hz),
        ],
        [1, eye, riderLook],
      ]
    : [
        [
          0,
          new THREE.Vector3(0, span * 0.5, w.paddock.maxZ + span * 0.12),
          new THREE.Vector3(0, 0, -span * 0.12),
        ],
        [
          0.28,
          new THREE.Vector3(0, span * 0.45, w.paddock.maxZ),
          new THREE.Vector3(0, 0, -span * 0.2),
        ],
        [
          0.55,
          new THREE.Vector3(gx + 60, 55, gz + 70),
          new THREE.Vector3(gx, 0, gz - 15),
        ],
        [
          0.7,
          new THREE.Vector3(gx + 50, 45, gz + 60),
          new THREE.Vector3(gx, 0, gz - 15),
        ],
        [1, eye, riderLook],
      ];
  let k = 0;
  while (k < shots.length - 2 && t > shots[k + 1][0]) k++;
  const [t0, p0, l0] = shots[k];
  const [t1, p1, l1] = shots[k + 1];
  const u = THREE.MathUtils.smootherstep((t - t0) / (t1 - t0), 0, 1);
  camera.position.copy(_from.copy(p0).lerp(_to.copy(p1), u));
  camera.lookAt(_look.copy(l0).lerp(_lookTo.copy(l1), u));
}

/** Seconds to rise up to the view from above, or come back down. */
const AERIAL_EASE_SECONDS = 1.2;

const _q0 = new THREE.Quaternion();
const _aerialPos = new THREE.Vector3();
const _aerialLook = new THREE.Vector3();
// A camera, not a plain Object3D: lookAt points a camera's -z at the target.
const _aerialCam = new THREE.PerspectiveCamera();

/**
 * The G view: from above and behind the rider, looking toward the gate so
 * both are in frame, blended with the rider's own view by u (0..1).
 */
function aerialView(camera: THREE.Camera, session: Session, u: number) {
  const r = session.riderState;
  const { gate } = session.world;
  const dx = gate.x - r.x;
  const dz = gate.z - r.z;
  const dist = Math.hypot(dx, dz) || 1;
  const height = Math.max(50, dist * 0.75);
  const back = Math.max(25, dist * 0.35);
  _aerialPos.set(r.x - (dx / dist) * back, height, r.z - (dz / dist) * back);
  _aerialLook.set(r.x + dx * 0.5, 0, r.z + dz * 0.5);
  _aerialCam.position.copy(_aerialPos);
  _aerialCam.lookAt(_aerialLook);
  _q0.copy(camera.quaternion);
  camera.position.lerp(_aerialPos, u);
  camera.quaternion.copy(_q0.slerp(_aerialCam.quaternion, u));
}
