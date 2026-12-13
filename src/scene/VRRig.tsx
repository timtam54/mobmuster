import { Text } from "@react-three/drei";
import { useFrame, type ThreeEvent } from "@react-three/fiber";
import { XROrigin, useXR, useXRInputSourceState } from "@react-three/xr";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { setBodyOffset, setRiderControls, type Session } from "@/src/game/session";
import type { VRControl } from "@/src/game/vr";
import { RIDERS } from "@/src/riders";

/** What the panel in front of the rider says (the flat screen's corner info, tips and messages). */
export interface VRPanel {
  title?: string;
  lines: string[];
  tone?: "normal" | "bad" | "good";
}

/** Controller buttons the app reacts to in VR. */
export interface VRButtons {
  /** A (right controller). */
  onA?: () => void;
  /** B (right controller). */
  onB?: () => void;
  /** X (left controller). */
  onX?: () => void;
  /** Clicking the left thumbstick in. */
  onLeftStick?: () => void;
  /** Clicking the right thumbstick in. */
  onRightStick?: () => void;
}

const DEADZONE = 0.15;
/**
 * Where the panel floats relative to the head when recentred (m: right, up, forward is -z):
 * low and to the left, out of the way of the cattle. The player can drag it anywhere.
 */
const PANEL_DEFAULT = new THREE.Vector3(-0.55, -0.5, -1.25);
const PANEL_KEY = "muster-vr-panel";

function loadPanelOffset(): THREE.Vector3 {
  try {
    const raw = localStorage.getItem(PANEL_KEY);
    if (raw) {
      const [x, y, z] = JSON.parse(raw) as number[];
      if ([x, y, z].every(Number.isFinite)) return new THREE.Vector3(x, y, z);
    }
  } catch {
    // Storage blocked: use the default spot.
  }
  return PANEL_DEFAULT.clone();
}

function savePanelOffset(v: THREE.Vector3): void {
  try {
    localStorage.setItem(PANEL_KEY, JSON.stringify([v.x, v.y, v.z].map((n) => Math.round(n * 100) / 100)));
  } catch {
    // Not remembered; fine.
  }
}

const UP = new THREE.Vector3(0, 1, 0);
type PointerArg = ThreeEvent<PointerEvent>;

/**
 * VR: puts the headset in the saddle and rides with the controllers.
 *
 * - The player's room is carried along with the horse (or bike, or on foot), turned with it, so
 *   looking about is the player's own head and riding is the left thumbstick: forward urges on,
 *   back checks, left and right rein. On foot, push it right out to run.
 * - Y on the left controller recentres: wherever you're facing becomes straight over the ears,
 *   and your head goes back to the saddle (also done on entering VR, so it works seated or standing).
 * - The controllers buzz when you crash.
 * - Comfort: the edges of the view dim a little while turning or speeding up or slowing down,
 *   the standard way to cut motion sickness. The camera itself never bobs.
 */
export function VRRig({
  session,
  running,
  panel,
  buttons,
  aerial = false,
  control = "stick",
}: {
  /** Ride on the thumbstick, or with your hands (reins, handlebars, or walking round the room on foot). */
  control?: VRControl;
  session: Session;
  running: boolean;
  /** The view from above (G): lift the player high behind the rider, facing the gate. */
  aerial?: boolean;
  panel: VRPanel | null;
  buttons: VRButtons;
}) {
  const inVR = useXR((s) => s.session != null);
  const originSpace = useXR((s) => s.originReferenceSpace);
  const left = useXRInputSourceState("controller", "left");
  const right = useXRInputSourceState("controller", "right");
  const origin = useRef<THREE.Group>(null);
  const panelRef = useRef<THREE.Group>(null);
  /** The panel's place relative to the recentred head (head's own frame), and any drag under way. */
  const panelOffset = useRef<THREE.Vector3 | null>(null);
  const drag = useRef<{ pointerId: number; from: THREE.Vector3; start: THREE.Vector3 } | null>(null);
  /** Head pose (in the player's room) when last recentred: it maps to the rider's eyes. */
  const calib = useRef<{ x: number; y: number; z: number; yaw: number } | null>(null);
  const wantRecentre = useRef(true);
  const pressed = useRef<Record<string, boolean>>({});
  const crashesSeen = useRef(session.crashes.length);
  const motion = useRef({ heading: NaN, speed: 0, dim: 0 });
  /** Hands on the reins or bars: where they were when taken up (the neutral position). */
  const held = useRef<{ l: number; r: number; bar: number; pitch: number } | null>(null);
  const buttonsRef = useRef(buttons);
  useEffect(() => {
    buttonsRef.current = buttons;
  }, [buttons]);
  const vignette = useMemo(() => makeVignette(), []);
  useEffect(() => () => vignette.geometry.dispose(), [vignette]);

  useEffect(() => {
    // Let go of the reins when leaving VR.
    if (!inVR) {
      calib.current = null;
      wantRecentre.current = true;
      setBodyOffset(session, null);
    }
  }, [inVR, session]);

  useFrame((_, dt, frame?: XRFrame) => {
    setVignette(vignette, inVR, motion.current.dim);
    if (!inVR) return;
    const r = session.riderState;
    const eye = session.eyeHeight ?? RIDERS[session.riderKind].eyeHeight;

    // --- recentre: the head's current place and facing become the rider's eyes ---
    if (wantRecentre.current && frame && originSpace) {
      const pose = frame.getViewerPose(originSpace);
      if (pose) {
        const p = pose.transform.position;
        const q = pose.transform.orientation;
        const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(new THREE.Quaternion(q.x, q.y, q.z, q.w));
        calib.current = { x: p.x, y: p.y, z: p.z, yaw: Math.atan2(-fwd.x, -fwd.z) };
        wantRecentre.current = false;
      }
    }

    // --- carry the room with the rider ---
    const c = calib.current;
    const o = origin.current;
    if (c && o) {
      // The room's -z (straight ahead when recentred) turns to face where the horse faces.
      const rot = r.heading + Math.PI - c.yaw;
      const cos = Math.cos(rot);
      const sin = Math.sin(rot);
      const hx = c.x * cos + c.z * sin;
      const hz = -c.x * sin + c.z * cos;
      o.position.set(r.x - hx, eye - c.y, r.z - hz);
      o.rotation.set(0, rot, 0);
      if (aerial) {
        // High behind the rider, turned to face the gate: look down to see the rider, the mob and the gate.
        const g = session.world.gate;
        const dx = g.x - r.x;
        const dz = g.z - r.z;
        const dist = Math.hypot(dx, dz) || 1;
        const back = Math.max(25, dist * 0.35);
        const ax = r.x - (dx / dist) * back;
        const az = r.z - (dz / dist) * back;
        const arot = Math.atan2(dx, dz) + Math.PI - c.yaw;
        const ac = Math.cos(arot);
        const as = Math.sin(arot);
        o.position.set(ax - (c.x * ac + c.z * as), Math.max(50, dist * 0.75) - c.y, az - (-c.x * as + c.z * ac));
        o.rotation.set(0, arot, 0);
      }
      const pg = panelRef.current;
      if (pg) {
        panelOffset.current ??= loadPanelOffset();
        // In the room: the head's spot plus the offset turned to where the head faced.
        const off = _v.copy(panelOffset.current).applyAxisAngle(UP, c.yaw);
        pg.position.set(c.x + off.x, c.y + off.y, c.z + off.z);
        // Always turned to face the eyes.
        o.updateMatrixWorld();
        pg.lookAt(o.localToWorld(_head.set(c.x, c.y, c.z)));
      }
    }

    // --- ride: hands on the reins or bars if they're held, else the left thumbstick ---
    let usedHands = false;
    if (running && !session.driver && control === "hands" && c && frame && originSpace && session.riderKind !== "foot") {
      const gripL = left?.gamepad["xr-standard-squeeze"]?.state === "pressed";
      const gripR = right?.gamepad["xr-standard-squeeze"]?.state === "pressed";
      const pl = gripL && left?.inputSource.gripSpace ? frame.getPose(left.inputSource.gripSpace, originSpace) : undefined;
      const pr = gripR && right?.inputSource.gripSpace ? frame.getPose(right.inputSource.gripSpace, originSpace) : undefined;
      if (pl && pr) {
        // Hand positions in the head's frame (recentred facing): forward and to the right, m.
        const fx = -Math.sin(c.yaw);
        const fz = -Math.cos(c.yaw);
        const fwd = (p: DOMPointReadOnly) => (p.x - c.x) * fx + (p.z - c.z) * fz;
        const side = (p: DOMPointReadOnly) => (p.x - c.x) * -fz + (p.z - c.z) * fx;
        const L = pl.transform.position;
        const R = pr.transform.position;
        const bar = Math.atan2(fwd(R) - fwd(L), side(R) - side(L));
        const q = pr.transform.orientation;
        const point = _v.set(0, 0, -1).applyQuaternion(_q.set(q.x, q.y, q.z, q.w));
        const pitch = Math.asin(THREE.MathUtils.clamp(point.y, -1, 1));
        if (!held.current) {
          held.current = { l: fwd(L), r: fwd(R), bar, pitch };
          // A little tick in both hands: you've got them.
          for (const hand of [left, right]) haptic(hand?.inputSource, 0.3, 40);
        }
        const h = held.current;
        const clamp1 = (v: number) => THREE.MathUtils.clamp(v, -1, 1);
        if (session.riderKind === "horse") {
          // Reins: pull one hand back to rein that way, both back to check, both forward to urge on.
          const pullL = h.l - fwd(L);
          const pullR = h.r - fwd(R);
          const back = Math.min(pullL, pullR);
          const give = -Math.max(pullL, pullR);
          setRiderControls(
            session,
            clamp1((pullR - pullL) / REIN_FULL),
            give > REIN_DEAD ? clamp1((give - REIN_DEAD) / REIN_FULL) : 0,
            back > REIN_DEAD ? clamp1((back - REIN_DEAD) / REIN_FULL) : 0,
          );
        } else {
          // Handlebars: turn them like real bars (right grip forward turns left), twist the right
          // grip back for throttle, triggers brake.
          const trig = Math.max(right?.gamepad["xr-standard-trigger"]?.button ?? 0, left?.gamepad["xr-standard-trigger"]?.button ?? 0);
          const twist = pitch - h.pitch;
          setRiderControls(session, clamp1(-(bar - h.bar) / BAR_FULL), twist > 0.08 ? clamp1((twist - 0.08) / 0.5) : 0, trig > 0.1 ? trig : 0);
        }
        usedHands = true;
      }
    }
    if (!usedHands) held.current = null;
    if (running && !session.driver && !usedHands) {
      const stick = left?.gamepad["xr-standard-thumbstick"];
      const x = stick?.xAxis ?? 0;
      const y = stick?.yAxis ?? 0;
      const dz = (v: number) => (Math.abs(v) < DEADZONE ? 0 : (v - Math.sign(v) * DEADZONE) / (1 - DEADZONE));
      setRiderControls(session, dz(x), Math.max(0, dz(-y)), Math.max(0, dz(y)), Math.hypot(x, y) > 0.9);
    }

    // --- on foot, walking round the room: the cattle feel you where you actually stand ---
    if (control === "hands" && session.riderKind === "foot" && c && o && frame && originSpace) {
      const pose = frame.getViewerPose(originSpace);
      if (pose) {
        const p = pose.transform.position;
        const dx = p.x - c.x;
        const dz2 = p.z - c.z;
        const rot = o.rotation.y;
        // The room offset turned into the paddock, capped at a big room's worth.
        let wx = dx * Math.cos(rot) + dz2 * Math.sin(rot);
        let wz = -dx * Math.sin(rot) + dz2 * Math.cos(rot);
        const d = Math.hypot(wx, wz);
        if (d > 4) {
          wx *= 4 / d;
          wz *= 4 / d;
        }
        setBodyOffset(session, { x: wx, z: wz });
      }
    } else if (session.bodyOffset) setBodyOffset(session, null);

    // --- buttons (on the press, not while held) ---
    const press = (id: string, state: string | undefined) => {
      const down = state === "pressed";
      const was = pressed.current[id] ?? false;
      pressed.current[id] = down;
      return down && !was;
    };
    if (press("a", right?.gamepad["a-button"]?.state)) buttonsRef.current.onA?.();
    if (press("b", right?.gamepad["b-button"]?.state)) buttonsRef.current.onB?.();
    if (press("x", left?.gamepad["x-button"]?.state)) buttonsRef.current.onX?.();
    if (press("y", left?.gamepad["y-button"]?.state)) wantRecentre.current = true;
    if (press("ls", left?.gamepad["xr-standard-thumbstick"]?.state)) buttonsRef.current.onLeftStick?.();
    if (press("rs", right?.gamepad["xr-standard-thumbstick"]?.state)) buttonsRef.current.onRightStick?.();

    // --- buzz on a crash ---
    if (crashesSeen.current > session.crashes.length) crashesSeen.current = 0;
    if (session.crashes.length > crashesSeen.current) {
      const bad = session.crashes[session.crashes.length - 1].severity === "bad";
      for (const hand of [left, right]) haptic(hand?.inputSource, bad ? 1 : 0.7, bad ? 600 : 300);
      crashesSeen.current = session.crashes.length;
    }

    // --- comfort: dim the edges while turning or changing speed ---
    const m = motion.current;
    const step = Math.max(dt, 1e-3);
    let turn = 0;
    if (!Number.isNaN(m.heading)) {
      let d = r.heading - m.heading;
      if (d > Math.PI) d -= 2 * Math.PI;
      if (d < -Math.PI) d += 2 * Math.PI;
      turn = Math.abs(d) / step;
    }
    const accel = Math.abs(r.speed - m.speed) / step;
    m.heading = r.heading;
    m.speed = r.speed;
    const target = Math.min(0.85, turn * 0.9 + accel * 0.15);
    m.dim += (target - m.dim) * (1 - Math.exp(-(target > m.dim ? 8 : 2) * step));
  });

  const colour = panel?.tone === "bad" ? "#ff8a7a" : panel?.tone === "good" ? "#ffd27a" : "#f5f1e8";
  return (
    <>
      <XROrigin ref={origin}>
        {panel && (
          <group ref={panelRef}>
            <mesh
              position={[0, 0, -0.005]}
              // Point at the panel with a controller, hold the trigger and move it: it stays where you leave it.
              onPointerDown={(e: PointerArg) => {
                const c = calib.current;
                const o = origin.current;
                if (!c || !o || !panelOffset.current) return;
                (e.target as unknown as { setPointerCapture(id: number): void }).setPointerCapture(e.pointerId);
                drag.current = { pointerId: e.pointerId, from: o.worldToLocal(e.point.clone()), start: panelOffset.current.clone() };
              }}
              onPointerMove={(e: PointerArg) => {
                const d = drag.current;
                const c = calib.current;
                const o = origin.current;
                if (!d || d.pointerId !== e.pointerId || !c || !o) return;
                // How far the pointed-at spot has moved in the room, turned back into the head's frame.
                const moved = o.worldToLocal(e.point.clone()).sub(d.from).applyAxisAngle(UP, -c.yaw);
                panelOffset.current = d.start.clone().add(moved);
              }}
              onPointerUp={(e: PointerArg) => {
                if (drag.current?.pointerId !== e.pointerId) return;
                drag.current = null;
                if (panelOffset.current) savePanelOffset(panelOffset.current);
              }}
            >
              <planeGeometry args={[0.95, 0.34]} />
              <meshBasicMaterial color="#1c1a16" transparent opacity={0.78} depthWrite={false} />
            </mesh>
            <Text
              position={[0, 0.13, 0]}
              fontSize={0.045}
              maxWidth={0.88}
              anchorX="center"
              anchorY="top"
              textAlign="center"
              color={colour}
              lineHeight={1.25}
            >
              {[panel.title, ...panel.lines].filter(Boolean).join("\n")}
            </Text>
          </group>
        )}
      </XROrigin>
      <primitive object={vignette} />
    </>
  );
}

const _v = new THREE.Vector3();
const _q = new THREE.Quaternion();

/** Reins: hand travel (m) beyond a small dead zone that gives full rein, check or urge. */
const REIN_DEAD = 0.03;
const REIN_FULL = 0.12;
/** Handlebars: how far round (radians) is full lock. */
const BAR_FULL = 0.45;

/** A buzz in one controller. */
function haptic(src: XRInputSource | undefined, strength: number, ms: number): void {
  const act = (src?.gamepad as (Gamepad & { hapticActuators?: { pulse(v: number, ms: number): void }[] }) | undefined)
    ?.hapticActuators?.[0];
  act?.pulse(strength, ms);
}
const _head = new THREE.Vector3();

function setVignette(mesh: THREE.Mesh, visible: boolean, strength: number): void {
  mesh.visible = visible;
  (mesh.material as THREE.ShaderMaterial).uniforms.strength.value = strength;
}

/**
 * A sphere round the eyes, see-through in the middle and dark towards the edges, drawn over
 * everything. Placed on each eye's camera just before it's drawn, so it never lags the head.
 */
function makeVignette(): THREE.Mesh {
  const mat = new THREE.ShaderMaterial({
    uniforms: { strength: { value: 0 } },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform float strength;
      varying vec3 vDir;
      void main() {
        float c = dot(normalize(vDir), vec3(0.0, 0.0, -1.0));
        // Clear within ~30 degrees of straight ahead, dark from ~55 degrees out.
        float edge = 1.0 - smoothstep(0.57, 0.87, c);
        gl_FragColor = vec4(0.0, 0.0, 0.0, edge * strength);
      }`,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    side: THREE.BackSide,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(0.3, 24, 16), mat);
  mesh.frustumCulled = false;
  mesh.matrixAutoUpdate = false;
  mesh.renderOrder = 9999;
  mesh.visible = false;
  mesh.onBeforeRender = (_r, _s, camera) => {
    mesh.matrixWorld.copy(camera.matrixWorld);
  };
  return mesh;
}
