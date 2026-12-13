import { Html } from "@react-three/drei";
import { findGroups } from "@/src/sim/metrics";
import { Canvas, useFrame } from "@react-three/fiber";
import { XR } from "@react-three/xr";
import { xrStore } from "@/src/game/vr";
import { IS_TOUCH } from "@/src/game/device";
import { useCallback, useEffect, useState } from "react";
import * as THREE from "three";
import { advanceSession, type Session } from "@/src/game/session";
import { engineSound } from "@/src/game/audio/engineSound";
import { Cattle } from "./Cattle";
import { Dust } from "./Dust";
import { Fences } from "./Fences";
import { Grass } from "./Grass";
import { Landscape } from "./Landscape";
import type { PanoramaInfo } from "./models";
import { Panorama } from "./Panorama";
import { RiderView } from "./RiderView";
import { Rocks } from "./Rocks";
import { Trees } from "./Trees";
import { VRRig, type VRButtons, type VRPanel } from "./VRRig";
import type { VRControl } from "@/src/game/vr";
import { Water } from "./Water";

const SKY = "#b9d3ea";
const HAZE = "#d9dfd8";
const SUN = new THREE.Vector3(-0.5, 0.65, 0.35).normalize();

function SimDriver({ session, running }: { session: Session; running: boolean }) {
  // Paused whenever the rider isn't riding (start screen, briefing, view from above).
  useFrame((_, dt) => {
    if (running) advanceSession(session, dt);
    // The bike's engine runs while riding it (not in the demo, which is always on the horse).
    const engineOn = running && session.riderKind === "bike" && !session.driver;
    engineSound.setRunning(engineOn);
    if (engineOn) engineSound.update(session.controls.throttle, session.riderState.speed, Math.min(dt, 0.1));
  });
  useEffect(() => () => engineSound.setRunning(false), []);
  return null;
}

/** Fog and sun follow the panorama once it has loaded. */
function Atmosphere({ pano }: { pano: PanoramaInfo | null }) {
  const dir = pano?.sunDir ?? SUN;
  return (
    <>
      {/* Fog fades the 3D ground into the photo's horizon before the ground plane ends. */}
      {pano ? (
        <fog key="pano" attach="fog" args={[pano.horizon, 200, 1400]} />
      ) : (
        <fog key="plain" attach="fog" args={[HAZE, 250, 1700]} />
      )}
      {/* With a panorama most light comes from the photo (environment map); the sun adds direction. */}
      <hemisphereLight args={["#e6efff", "#b39a6a", pano ? 0.35 : 1.4]} />
      <directionalLight position={[dir.x * 500, dir.y * 500, dir.z * 500]} intensity={pano ? 3.2 : 2.2} color="#fff0d6" />
    </>
  );
}

/**
 * The 3D paddock. Mount order matters: SimDriver's useFrame runs first, so
 * everything else draws this frame's sim state.
 */
export function MusterScene({
  session,
  running,
  briefing = false,
  gateView = false,
  vrPanel = null,
  vrButtons = {},
  vrControl = "stick",
}: {
  vrControl?: VRControl;
  session: Session;
  running: boolean;
  /** In VR: the panel in front of the rider, and what the controller buttons do. */
  vrPanel?: VRPanel | null;
  vrButtons?: VRButtons;
  /** Opening fly-over: shows where the gate and yards are. */
  briefing?: boolean;
  /** G: a paused look from above at the rider, the gate and the mobs. */
  gateView?: boolean;
}) {
  const [pano, setPano] = useState<PanoramaInfo | null>(null);
  const onPano = useCallback((info: PanoramaInfo) => setPano(info), []);
  return (
    <Canvas
      // Phones have very dense screens; full resolution would cost too much frame rate.
      dpr={IS_TOUCH ? [0.75, 1] : [1, 1.5]}
      camera={{ fov: 70, near: 0.1, far: 2500 }}
      gl={{ antialias: true, powerPreference: "high-performance" }}
      onCreated={({ scene }) => {
        scene.background = new THREE.Color(SKY);
      }}
    >
      <XR store={xrStore}>
      <SimDriver session={session} running={running && !gateView} />
      <Panorama onLoaded={onPano} />
      <Atmosphere pano={pano} />
      <Landscape world={session.world} hasPanorama={pano !== null} />
      <Fences world={session.world} />
      <Trees trees={session.world.trees} />
      <Rocks rocks={session.world.rocks} deadwood={session.world.deadwood} />
      <Water water={session.world.water} />
      <Grass session={session} />
      <Cattle herd={session.herd} />
      <Dust herd={session.herd} />
      <RiderView session={session} lookEnabled={running && !gateView} briefing={briefing} gateView={gateView} />
      {(briefing || gateView) && <GoalLabels session={session} showRider={gateView} />}
      <VRRig session={session} running={running} panel={vrPanel} buttons={vrButtons} aerial={gateView} control={vrControl} />
      </XR>
    </Canvas>
  );
}

/** Labels over the gate, the yards, each mob and (from above) the rider. Never shown while riding. */
function GoalLabels({ session, showRider }: { session: Session; showRider: boolean }) {
  const { gate, yard, holding, innerGate } = session.world;
  const yardWork = session.setup.exercise === "yards";
  // The mobs as they stand now (the muster is paused while these are shown).
  const [mobs] = useState(() => findGroups(session.herd, 12).filter((g) => g.size >= 3));
  const label = "pointer-events-none whitespace-nowrap rounded-full px-3 py-1 text-sm font-semibold shadow-lg";
  return (
    <>
      {!yardWork && (
        <Html position={[gate.x, 3, gate.z]} center>
          <div className={`${label} bg-amber-500 text-black`}>Open gate</div>
        </Html>
      )}
      {holding && innerGate && (
        <>
          <Html position={[(holding.minX + holding.maxX) / 2, 14, (holding.minZ + holding.maxZ) / 2 + 8]} center>
            <div className={`${label} bg-black/55 text-xs text-stone-100`}>Holding yard</div>
          </Html>
          <Html position={[innerGate.x, 3, innerGate.z]} center>
            <div className={`${label} bg-amber-500 text-black`}>Narrow gate</div>
          </Html>
        </>
      )}
      <Html position={[(yard.minX + yard.maxX) / 2, 22, (yard.minZ + yard.maxZ) / 2]} center>
        <div className={`${label} bg-black/70 text-stone-100`}>
          {holding ? "Final yard: bring them in here" : "Yards: bring them in here"}
        </div>
      </Html>
      {showRider && (
        <Html position={[session.riderState.x, 8, session.riderState.z]} center>
          <div className={`${label} bg-sky-500 text-black`}>You</div>
        </Html>
      )}
      {mobs.map((g, k) => (
        <Html key={k} position={[g.cx, 10, g.cz]} center>
          <div className={`${label} bg-black/55 text-xs text-stone-100`}>{g.size} head</div>
        </Html>
      ))}
    </>
  );
}
