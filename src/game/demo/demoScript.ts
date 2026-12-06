import { BREAK_NONE } from "@/src/sim/breakaway";
import { mobMood } from "../coach";
import type { Session } from "../session";
import { mainMob, mobRadius, stageBreakaway, type Behaviour } from "./autopilot";

/**
 * The guided demo: a muster ridden by the autopilot in the real game, one
 * step at a time. Each step's `id` is also its voice-over file,
 * /audio/demo/<id>.m4a (Clancy's voice); without the file it plays silently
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
  /** If one breaks during this step: leave it be (ringing), or roll it back (walking off). Default leave it. */
  onBolt?: "leave" | "roll";
}

export interface DemoContext {
  /** Turned-back count when the current step started. */
  turnedAtStart: number;
  staged: number;
}

/** Seed for the demo's herd, so it always starts the same. */
export const DEMO_SEED = 20261206;

/** The demo starts from one fresh mob already blocked up (Clancy's ringing videos start there), not scattered groups. */
export const DEMO_HERD = { initialGroups: 1, strayFraction: 0 };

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
      "Ring them: any little bubble that comes off the edge, pick it up and carry it round the mob. They start following each other round instead of looking for a gap.",
    behaviour: { kind: "ring", radius: 18, speed: 2.4, clockwise: true },
    minTime: 22,
    maxTime: 30,
  },
  {
    id: "blowout",
    title: "One blows out",
    caption:
      "A weaner's blown out. Don't chase it: get on the blade of it and you'll just chase it away. One or two blowing out isn't a big deal. Keep ringing.",
    behaviour: { kind: "ring", radius: 18, speed: 1.8, clockwise: true },
    minTime: 6,
    maxTime: 20,
    onEnter: (s, ctx) => {
      ctx.staged = stageBreakaway(s);
      // Staged walkthrough: after this one the ringing has done its job and the rest test far less
      // (normal play keeps the full break behaviour).
      s.config.breakRate *= 0.15;
    },
    // Moves on once it has pulled up and is standing off the mob.
    done: (s, ctx) => ctx.staged < 0 || (s.herd.brk.stray[ctx.staged] === 1 && s.herd.brk.state[ctx.staged] === BREAK_NONE),
  },
  {
    id: "standoff",
    title: "Let it settle",
    caption: "It's stood off about 50 metres out on its own. Let it settle and think about it. With no mates out there, it'll want to come back.",
    behaviour: { kind: "ring", radius: 20, speed: 1.8, clockwise: true },
    minTime: 10,
    maxTime: 14,
  },
  {
    id: "fetch",
    title: "Bring it back quietly",
    caption: "Now it's settled, sneak out round it and bring it back quietly. It's learnt that leaving the mob doesn't pay.",
    behaviour: { kind: "fetch", speed: 1.8 },
    minTime: 6,
    maxTime: 40,
    done: (s, ctx) => ctx.staged < 0 || s.herd.brk.stray[ctx.staged] === 0,
  },
  {
    id: "settle",
    title: "Settled and connected",
    caption: "Keep ringing until they're settled and connected: when they ring at a walk and start to slow down, they're telling you they're ready. (Time-lapse.)",
    behaviour: { kind: "ring", radius: 20, speed: 2.2, clockwise: true },
    timeScale: 3,
    minTime: 8,
    maxTime: 45,
    done: (s) => mobMood(s).settledFraction > 0.6,
  },
  {
    id: "backoff",
    title: "Ease off",
    caption: "They're ready. Back off and let them settle. Taking the pressure off is their reward.",
    behaviour: { kind: "backOff", distance: 20, speed: 1.5 },
    minTime: 6,
    maxTime: 14,
  },
  {
    id: "wing",
    title: "Ride the wing",
    caption:
      "Change their shape: weight on the front, take a cut forward, and they go from a circle to strung out and marching. Ride the wing towards the gate. (Time-lapse.)",
    behaviour: { kind: "wing", side: "left", distance: 12, speed: 1.8 },
    onBolt: "roll",
    timeScale: 3,
    minTime: 10,
    maxTime: 90,
    done: (s) => {
      const m = mainMob(s);
      return !m || Math.hypot(m.cx - s.world.gate.x, m.cz - s.world.gate.z) < 40;
    },
  },
  {
    id: "gate",
    title: "Through the gate",
    caption: "At the gate, hold the wing so they can't spill past, and let them draw through. Don't crowd the tail. (Time-lapse.)",
    behaviour: { kind: "gate", speed: 1.8 },
    onBolt: "roll",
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
    caption: "That's the job: read the mob, ring them till they're connected, let the testers settle and bring them back quietly, then walk them in. Now it's your turn.",
    behaviour: { kind: "stand" },
    minTime: 8,
    maxTime: 10,
  },
];
