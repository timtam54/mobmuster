import { Html } from "@react-three/drei";
import { findGroups } from "@/src/sim/metrics";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { XR } from "@react-three/xr";
import { xrStore } from "@/src/game/vr";
import { IS_TOUCH } from "@/src/game/device";
import { useCallback, useEffect, useMemo, useState } from "react";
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
import { Soundscape } from "@/src/game/audio/PaddockSound";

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

/**
 * Time of day. undefined keeps the original look (sun where the panorama photo has it).
 *  - "morning": low warm sun (about 12 degrees up) from the photo's sun bearing, long shadows,
 *    warmer, softer haze.
 *  - "midday": high white sun (about 72 degrees up), short shadows, a touch more exposure
 *    (glare) and a paler, nearer heat haze.
 * The panorama photo itself doesn't change, only the light, haze and fog.
 */
export type TimeOfDay = "morning" | "midday";
/**
 * Rendering quality.
 *  - "high" (desktop default): a shadow-casting sun with a 2048 px shadow map that follows
 *    the rider (cattle, near trees, rocks and fence posts within ~45 m cast real shadows;
 *    blob shadows stay faint as contact shade), full grass and dust.
 *  - "vr" (phone default; use in the headset): no shadow map, blob shadows only, fewer
 *    and sparser grass tussocks, a smaller dust pool and a smaller ground map.
 */
export type SceneQuality = "high" | "vr";

interface Look {
  elevation: number | null;
  sun: string;
  sunPano: number;
  sunPlain: number;
  hemiScale: number;
  hemiSky: string;
  hemiGround: string;
  /** Mix the fog colour towards this, by this much. */
  fogTint: string;
  fogTintAmount: number;
  fogNear: number;
  fogFar: number;
  sky: string;
  exposure: number;
}

const LOOKS: Record<TimeOfDay | "default", Look> = {
  default: {
    elevation: null, sun: "#fff0d6", sunPano: 3.2, sunPlain: 2.2, hemiScale: 1, hemiSky: "#e6efff", hemiGround: "#b39a6a",
    fogTint: HAZE, fogTintAmount: 0, fogNear: 250, fogFar: 1700, sky: SKY, exposure: 1,
  },
  morning: {
    elevation: 0.21, sun: "#ffc890", sunPano: 4.2, sunPlain: 3.2, hemiScale: 0.95, hemiSky: "#c9d6f0", hemiGround: "#8f6a48",
    fogTint: "#e9cfae", fogTintAmount: 0.35, fogNear: 160, fogFar: 1400, sky: "#c4d3e6", exposure: 0.97,
  },
  midday: {
    elevation: 1.25, sun: "#fffaf2", sunPano: 3.6, sunPlain: 2.7, hemiScale: 1.1, hemiSky: "#eef3ff", hemiGround: "#b8a07a",
    fogTint: "#e8e6df", fogTintAmount: 0.4, fogNear: 120, fogFar: 1300, sky: "#c6d9ee", exposure: 1.08,
  },
};

function applySkyAndExposure(scene: THREE.Scene, gl: THREE.WebGLRenderer, sky: string | null, exposure: number) {
  if (sky) scene.background = new THREE.Color(sky);
  gl.toneMappingExposure = exposure;
}

/** Half-width of the square around the rider that gets real shadows, m. */
const SHADOW_RADIUS = 45;

/** Fog and sun follow the panorama once it has loaded, shaped by the time of day. */
function Atmosphere({
  pano,
  timeOfDay,
  shadows,
  rider,
}: {
  pano: PanoramaInfo | null;
  timeOfDay?: TimeOfDay;
  shadows: boolean;
  rider: () => { x: number; z: number };
}) {
  const look = LOOKS[timeOfDay ?? "default"];
  const dir = useMemo(() => {
    const base = (pano?.sunDir ?? SUN).clone();
    if (look.elevation === null) return base;
    // Keep the photo's sun bearing; set the height for the time of day.
    const az = Math.atan2(base.z, base.x);
    return new THREE.Vector3(Math.cos(az) * Math.cos(look.elevation), Math.sin(look.elevation), Math.sin(az) * Math.cos(look.elevation));
  }, [pano, look]);
  const fogColour = useMemo(
    () => new THREE.Color(pano ? pano.horizon : HAZE).lerp(new THREE.Color(look.fogTint), look.fogTintAmount),
    [pano, look],
  );

  const scene = useThree((s) => s.scene);
  const gl = useThree((s) => s.gl);
  useEffect(() => applySkyAndExposure(scene, gl, pano ? null : look.sky, look.exposure), [scene, gl, pano, look]);

  const sun = useMemo(() => {
    const light = new THREE.DirectionalLight();
    light.shadow.mapSize.set(2048, 2048);
    const cam = light.shadow.camera;
    cam.left = cam.bottom = -SHADOW_RADIUS;
    cam.right = cam.top = SHADOW_RADIUS;
    cam.near = 1;
    cam.far = 600;
    light.shadow.bias = -0.0004;
    light.shadow.normalBias = 0.04;
    cam.updateProjectionMatrix();
    return light;
  }, []);
  useEffect(() => () => sun.dispose(), [sun]);
  // The light (and its shadow box) follows the rider, snapped to whole shadow texels so edges don't crawl.
  const snap = (2 * SHADOW_RADIUS) / 2048;
  useFrame(() => {
    const r = rider();
    const x = Math.round(r.x / snap) * snap;
    const z = Math.round(r.z / snap) * snap;
    sun.target.position.set(x, 0, z);
    sun.position.set(x + dir.x * 300, dir.y * 300, z + dir.z * 300);
    sun.target.updateMatrixWorld();
  });

  return (
    <>
      {/* Fog fades the 3D ground into the photo's horizon before the ground plane ends. */}
      <fog key={timeOfDay ?? "plain"} attach="fog" args={[fogColour, look.fogNear, look.fogFar]} />
      {/* With a panorama most light comes from the photo (environment map); the sun adds direction. */}
      <hemisphereLight args={[look.hemiSky, look.hemiGround, (pano ? 0.35 : 1.4) * look.hemiScale]} />
      <primitive object={sun} color={look.sun} intensity={pano ? look.sunPano : look.sunPlain} castShadow={shadows} />
      <primitive object={sun.target} />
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
  timeOfDay,
  quality = IS_TOUCH ? "vr" : "high",
}: {
  /** Light and haze for the time of day; undefined keeps the original look. See TimeOfDay. */
  timeOfDay?: TimeOfDay;
  /** "high": real sun shadows near the rider, full grass/dust. "vr": blob shadows, lighter load. See SceneQuality. */
  quality?: SceneQuality;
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
  const rider = useCallback(() => session.riderState, [session]);
  const shadows = quality === "high";
  return (
    <Canvas
      // Phones have very dense screens; full resolution would cost too much frame rate.
      dpr={IS_TOUCH ? [0.75, 1] : [1, 1.5]}
      camera={{ fov: 70, near: 0.1, far: 2500 }}
      gl={{ antialias: true, powerPreference: "high-performance" }}
      shadows={shadows ? "percentage" : false}
      onCreated={({ scene }) => {
        scene.background = new THREE.Color(SKY);
      }}
    >
      <XR store={xrStore}>
      <SimDriver session={session} running={running && !gateView} />
      {/* Paddock sound: wind, birds, the cattle and the horse (not under Clancy's demo voiceover). */}
      <Soundscape session={session} running={running && !gateView && !session.driver} />
      <Panorama onLoaded={onPano} />
      <Atmosphere pano={pano} timeOfDay={timeOfDay} shadows={shadows} rider={rider} />
      <Landscape world={session.world} hasPanorama={pano !== null} quality={quality} />
      <Fences world={session.world} shadows={shadows} />
      <Trees trees={session.world.trees} shadows={shadows} />
      <Rocks rocks={session.world.rocks} deadwood={session.world.deadwood} shadows={shadows} />
      <Water water={session.world.water} />
      <Grass session={session} quality={quality} />
      <Cattle herd={session.herd} rider={rider} shadows={shadows} />
      <Dust herd={session.herd} quality={quality} />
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
