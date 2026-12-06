import { Canvas, useFrame } from "@react-three/fiber";
import { IS_TOUCH } from "@/src/game/device";
import { useCallback, useState } from "react";
import * as THREE from "three";
import { advanceSession, type Session } from "@/src/game/session";
import { Cattle } from "./Cattle";
import { Dust } from "./Dust";
import { Fences } from "./Fences";
import { Grass } from "./Grass";
import { Landscape } from "./Landscape";
import type { PanoramaInfo } from "./models";
import { Panorama } from "./Panorama";
import { RiderView } from "./RiderView";

const SKY = "#b9d3ea";
const HAZE = "#d9dfd8";
const SUN = new THREE.Vector3(-0.5, 0.65, 0.35).normalize();

function SimDriver({ session, running }: { session: Session; running: boolean }) {
  useFrame((_, dt) => {
    if (running) advanceSession(session, dt);
  });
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
export function MusterScene({ session, running }: { session: Session; running: boolean }) {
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
      <SimDriver session={session} running={running} />
      <Panorama onLoaded={onPano} />
      <Atmosphere pano={pano} />
      <Landscape world={session.world} hasPanorama={pano !== null} />
      <Fences world={session.world} />
      <Grass session={session} />
      <Cattle herd={session.herd} />
      <Dust herd={session.herd} />
      <RiderView session={session} lookEnabled={running} />
    </Canvas>
  );
}
