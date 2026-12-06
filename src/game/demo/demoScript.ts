import { BREAK_BOLT } from "@/src/sim/breakaway";
import { mobMood } from "../coach";
import type { Session } from "../session";
import { mainMob, mobRadius, stageBreakaway, type Behaviour } from "./autopilot";

/**
 * The guided demo: a muster ridden by the autopilot in the real game, one
 * step at a time. Each step's `id` is also its voice-over file,
 * /audio/demo/<id>.mp3 (Clancy's voice); without the file it plays silently
 * with the caption.
 */
export interface DemoStep {
  id: string;
  title: string;
  caption: string;
  behaviour: Behaviour;
  /** Real seconds before it may move on, and the most it waits. */
  minTime: number;
  maxTime: number;
  /** Move on early (after minTime) once this is true. */
  done?: (s: Session, ctx: DemoContext) => boolean;
  /** Sim speed for this step (time-lapse long stretches). */
  timeScale?: number;
  onEnter?: (s: Session, ctx: DemoContext) => void;
}

export interface DemoContext {
  /** Turned-back count when the current step started. */
  turnedAtStart: number;
  staged: number;
}

/** Seed for the demo's herd, so it always starts the same. */
export const DEMO_SEED = 20261206;

const nearMob = (dist: number) => (s: Session) => {
  const m = mainMob(s);
  if (!m) return true;
  const d = Math.hypot(s.riderState.x - m.cx, s.riderState.z - m.cz) - mobRadius(m.size);
  return d < dist;
};

export const DEMO_STEPS: DemoStep[] = [
  {
    id: "intro",
    title: "A fresh mob",
    caption:
      "A fresh mob of Brahman cows, weaners and calves. The job: settle them, then walk them through the gate into the yard, quietly.",
    behaviour: { kind: "stand" },
    minTime: 7,
    maxTime: 9,
  },
  {
    id: "approach",
    title: "Come in quietly",
    caption:
      "Come in at a walk. The mob tells you how close you can get: heads up and facing you means you're at the edge of their flight zone.",
    behaviour: { kind: "approach", distance: 28, speed: 2.2 },
    minTime: 6,
    maxTime: 40,
    done: nearMob(32),
  },
  {
    id: "ring",
    title: "Ring them",
    caption:
      "Ring them: walk a steady circle round the mob, clockwise. Instead of looking for a gap, they start to follow each other round.",
    behaviour: { kind: "ring", radius: 14, speed: 2.4, clockwise: true },
    minTime: 22,
    maxTime: 30,
  },
  {
    id: "tell",
    title: "The tell",
    caption: "Watch the edge. That weaner has stopped, head up, facing out. That's the tell: it's about to test you.",
    behaviour: { kind: "ring", radius: 14, speed: 1.6, clockwise: true },
    minTime: 2.5,
    maxTime: 8,
    onEnter: (s, ctx) => {
      ctx.staged = stageBreakaway(s);
    },
    done: (s, ctx) => ctx.staged < 0 || s.herd.brk.state[ctx.staged] === BREAK_BOLT,
  },
  {
    id: "headoff",
    title: "Head it, don't chase it",
    caption: "It's gone. Don't chase it from behind: get out in front of its shoulder and turn it back along the mob.",
    behaviour: { kind: "headOff", speed: 10 },
    minTime: 3,
    maxTime: 25,
    done: (s, ctx) => s.herd.brk.stats.turned > ctx.turnedAtStart,
  },
  {
    id: "lesson",
    title: "A lesson learnt",
    caption: "Turned back. It's learnt that leaving the mob means a chase, so it's less likely to try again. Back to ringing.",
    behaviour: { kind: "ring", radius: 16, speed: 2.2, clockwise: true },
    minTime: 8,
    maxTime: 12,
  },
  {
    id: "settle",
    title: "Settled and connected",
    caption: "Keep ringing until they're settled: calm, tucked in and following each other. (Time-lapse.)",
    behaviour: { kind: "ring", radius: 16, speed: 2.2, clockwise: true },
    timeScale: 3,
    minTime: 8,
    maxTime: 45,
    done: (s) => mobMood(s).settledFraction > 0.6,
  },
  {
    id: "backoff",
    title: "Ease off",
    caption: "Settled. Now ease off to 15–20 m. Taking the pressure off is their reward.",
    behaviour: { kind: "backOff", distance: 20, speed: 1.5 },
    minTime: 6,
    maxTime: 14,
  },
  {
    id: "wing",
    title: "Ride the wing",
    caption:
      "Ride the wing, not the tail. Let the lead string out towards the gate; steady pressure from the side keeps them moving and connected. (Time-lapse.)",
    behaviour: { kind: "wing", side: "left", distance: 12, speed: 1.8 },
    timeScale: 3,
    minTime: 10,
    maxTime: 90,
    done: (s) => {
      const m = mainMob(s);
      return !m || Math.hypot(m.cx - s.world.gate.x, m.cz - s.world.gate.z) < 55;
    },
  },
  {
    id: "gate",
    title: "Through the gate",
    caption: "At the gate, hold the wing so they can't spill past, and let them draw through. Don't crowd the tail. (Time-lapse.)",
    behaviour: { kind: "gate", speed: 2 },
    timeScale: 2.5,
    minTime: 10,
    maxTime: 70,
    done: (s) => {
      let y = 0;
      for (let i = 0; i < s.herd.count; i++) y += s.herd.yarded[i];
      return y / s.herd.count > 0.7;
    },
  },
  {
    id: "end",
    title: "Yarded",
    caption: "That's the job: read the mob, ring them, turn back the testers, and walk them in quietly. Now it's your turn.",
    behaviour: { kind: "stand" },
    minTime: 8,
    maxTime: 10,
  },
];
