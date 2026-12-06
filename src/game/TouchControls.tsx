import { useEffect, useRef, useState } from "react";
import { lookBy, setRiderControls, type Session } from "./session";

const STICK_RADIUS = 56;
const DEADZONE = 0.12;
const LOOK_SPEED = 0.006;

/**
 * Phone and tablet controls: a thumb stick bottom-left (up urges the horse on,
 * back checks it, left/right reins), drag anywhere else to look around, and
 * pause / coach / guide buttons top-right (no keyboard on a phone).
 */
export function TouchControls({
  session,
  coachOn,
  onPause,
  onToggleCoach,
  onGuide,
}: {
  session: Session;
  coachOn: boolean;
  onPause: () => void;
  onToggleCoach: () => void;
  onGuide: () => void;
}) {
  const [knob, setKnob] = useState({ x: 0, y: 0 });
  const stickId = useRef<number | null>(null);
  const stickCentre = useRef({ x: 0, y: 0 });
  const lookId = useRef<number | null>(null);
  const lookLast = useRef({ x: 0, y: 0 });

  // Let go of the controls if this unmounts mid-touch.
  useEffect(() => () => setRiderControls(session, 0, 0, 0), [session]);

  const setStick = (dx: number, dy: number) => {
    const len = Math.hypot(dx, dy);
    const k = len > STICK_RADIUS ? STICK_RADIUS / len : 1;
    const x = dx * k;
    const y = dy * k;
    setKnob({ x, y });
    const nx = x / STICK_RADIUS;
    const ny = y / STICK_RADIUS;
    setRiderControls(
      session,
      Math.abs(nx) < DEADZONE ? 0 : nx,
      ny < -DEADZONE ? Math.min(1, -ny) : 0,
      ny > DEADZONE ? Math.min(1, ny) : 0,
    );
  };

  return (
    <>
      {/* Look: drag anywhere that isn't a control. */}
      <div
        className="absolute inset-0 touch-none"
        onPointerDown={(e) => {
          if (lookId.current !== null) return;
          lookId.current = e.pointerId;
          lookLast.current = { x: e.clientX, y: e.clientY };
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          if (e.pointerId !== lookId.current) return;
          const dx = e.clientX - lookLast.current.x;
          const dy = e.clientY - lookLast.current.y;
          lookLast.current = { x: e.clientX, y: e.clientY };
          lookBy(session, -dx * LOOK_SPEED, -dy * LOOK_SPEED);
        }}
        onPointerUp={(e) => {
          if (e.pointerId === lookId.current) lookId.current = null;
        }}
        onPointerCancel={(e) => {
          if (e.pointerId === lookId.current) lookId.current = null;
        }}
      />

      {/* Thumb stick. */}
      <div
        className="absolute bottom-6 left-6 h-36 w-36 touch-none rounded-full border-2 border-white/30 bg-black/25 backdrop-blur-sm"
        style={{
          marginBottom: "env(safe-area-inset-bottom, 0px)",
          marginLeft: "env(safe-area-inset-left, 0px)",
        }}
        onPointerDown={(e) => {
          stickId.current = e.pointerId;
          const r = e.currentTarget.getBoundingClientRect();
          stickCentre.current = {
            x: r.left + r.width / 2,
            y: r.top + r.height / 2,
          };
          e.currentTarget.setPointerCapture(e.pointerId);
          setStick(
            e.clientX - stickCentre.current.x,
            e.clientY - stickCentre.current.y,
          );
        }}
        onPointerMove={(e) => {
          if (e.pointerId !== stickId.current) return;
          setStick(
            e.clientX - stickCentre.current.x,
            e.clientY - stickCentre.current.y,
          );
        }}
        onPointerUp={(e) => {
          if (e.pointerId !== stickId.current) return;
          stickId.current = null;
          setStick(0, 0);
        }}
        onPointerCancel={() => {
          stickId.current = null;
          setStick(0, 0);
        }}
        aria-label="Ride: push up to go, back to slow, left or right to steer"
      >
        <span className="pointer-events-none absolute left-1/2 top-2 -translate-x-1/2 text-[10px] font-semibold uppercase tracking-wider text-white/60">
          Go
        </span>
        <span className="pointer-events-none absolute bottom-2 left-1/2 -translate-x-1/2 text-[10px] font-semibold uppercase tracking-wider text-white/60">
          Slow
        </span>
        <div
          className="pointer-events-none absolute left-1/2 top-1/2 h-14 w-14 rounded-full bg-white/70 shadow-lg"
          style={{
            transform: `translate(calc(-50% + ${knob.x}px), calc(-50% + ${knob.y}px))`,
          }}
        />
      </div>

      {/* Buttons that keys do on a computer. */}
      <div
        className="absolute right-3 top-3 flex gap-2"
        style={{
          marginTop: "env(safe-area-inset-top, 0px)",
          marginRight: "env(safe-area-inset-right, 0px)",
        }}
      >
        <button
          onClick={onToggleCoach}
          className="rounded-full bg-black/50 px-3 py-2 text-xs font-semibold text-stone-100 backdrop-blur-sm"
        >
          Coach {coachOn ? "on" : "off"}
        </button>
        <button
          onClick={onGuide}
          className="rounded-full bg-black/50 px-3 py-2 text-xs font-semibold text-stone-100 backdrop-blur-sm"
        >
          Guide
        </button>
        <button
          onClick={onPause}
          className="rounded-full bg-black/50 px-3 py-2 text-xs font-semibold text-stone-100 backdrop-blur-sm"
          aria-label="Pause"
        >
          ❚❚
        </button>
      </div>
    </>
  );
}
