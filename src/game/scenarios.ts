import type { HerdConfig } from "@/src/sim/config";
import { mismotheredCount } from "@/src/sim/herd";
import { mobMood } from "./coach";
import type { Session } from "./session";

/**
 * Short exercises that practise one skill each, chosen as the Exercise in Muster setup alongside
 * the full paddock muster and yard work. Each sets up the mob, says what "done" is, and how long a
 * quiet job should take (for the score).
 */
export type ScenarioId = "ring" | "lead" | "gate" | "mother";

export interface Scenario {
  id: ScenarioId;
  label: string;
  /** One line for the setup list and the start of the exercise. */
  hint: string;
  /** What the result screen says when it's done. */
  doneText: string;
  /** A quiet job takes less than this, minutes. */
  quietMinutes: number;
  /** Does it end with the cattle in the yard (show the yarded count)? */
  yarding: boolean;
  /** Herd settings for the start (one mob, no strays, ...). */
  herd: Partial<HerdConfig>;
  /** A narrower paddock gate, m. */
  gateWidth?: number;
  /** Arrange the mob and the rider. */
  prepare(s: Session): void;
  /** Finished? (Yarding exercises use the usual 90% yarded.) */
  done?(s: Session): boolean;
}

/** Settle every animal: calm, a little trained, no breakaway under way. */
function settle(s: Session, trained = 0.4): void {
  const h = s.herd;
  for (let i = 0; i < h.count; i++) {
    h.brk.calm[i] = 1e4;
    h.trained[i] = trained;
    h.agitation[i] = 0;
  }
}

/** The mob's centre. */
function centre(s: Session): { x: number; z: number } {
  const h = s.herd;
  let x = 0;
  let z = 0;
  for (let i = 0; i < h.count; i++) {
    x += h.x[i];
    z += h.z[i];
  }
  return { x: x / h.count, z: z / h.count };
}

/** Line the mob up as a column walking at (cx, cz) towards the gate, 2–3 wide; the rider on the tail. */
function column(s: Session, cx: number, cz: number, width: number): { dx: number; dz: number } {
  const h = s.herd;
  const g = s.world.gate;
  const d = Math.hypot(g.x - cx, g.z - cz) || 1;
  const dx = (g.x - cx) / d;
  const dz = (g.z - cz) / d;
  const rows = Math.ceil(h.count / width);
  for (let i = 0; i < h.count; i++) {
    const row = Math.floor(i / width);
    const col = (i % width) - (width - 1) / 2;
    const back = (row - rows / 2) * -2.6;
    h.x[i] = cx + dx * back + dz * col * 2.2;
    h.z[i] = cz + dz * back - dx * col * 2.2;
    h.heading[i] = Math.atan2(dx, dz);
    h.speed[i] = 1.1;
  }
  const r = s.riderState;
  r.x = cx - dx * (rows * 1.3 + 14);
  r.z = cz - dz * (rows * 1.3 + 14);
  r.heading = Math.atan2(dx, dz);
  return { dx, dz };
}

const motherTimer = new WeakMap<Session, number>();

export const SCENARIOS: Scenario[] = [
  {
    id: "ring",
    label: "Ring a fresh mob",
    hint: "One fresh mob: hold them up, ring them, and stay until they're settled",
    doneText: "Settled: they're ringing at a walk and slowing down.",
    quietMinutes: 8,
    yarding: false,
    herd: { initialGroups: 1, strayFraction: 0 },
    prepare(s) {
      // Start 60 m off the mob, facing it.
      const c = centre(s);
      const r = s.riderState;
      const a = Math.atan2(r.x - c.x, r.z - c.z);
      r.x = c.x + Math.sin(a) * 60;
      r.z = c.z + Math.cos(a) * 60;
      r.heading = a + Math.PI;
    },
    done: (s) => mobMood(s).label === "settled",
  },
  {
    id: "lead",
    label: "Roll a fast lead",
    hint: "A settled mob walking to the gate, with a few fresh cattle in the lead wanting to take off",
    doneText: "In the yard without the lead getting away.",
    quietMinutes: 10,
    yarding: true,
    herd: { initialGroups: 1, strayFraction: 0 },
    prepare(s) {
      settle(s, 0.5);
      const p = s.world.paddock;
      column(s, (p.minX + p.maxX) / 2, p.maxZ - 70, 3);
      // The front few: fresh and fast.
      const h = s.herd;
      for (let i = 0; i < Math.min(8, h.count); i++) {
        h.temperament[i] = 1;
        h.pace[i] = 1.35;
        h.brk.calm[i] = 0;
        h.trained[i] = 0;
      }
    },
  },
  {
    id: "gate",
    label: "Through a tight gate",
    hint: "A settled mob in front of a narrow gate: keep them flowing through without banking up or spilling",
    doneText: "Through the gate and in.",
    quietMinutes: 8,
    yarding: true,
    herd: { initialGroups: 1, strayFraction: 0 },
    gateWidth: 5,
    prepare(s) {
      settle(s, 0.5);
      const g = s.world.gate;
      // 60 m out from the gate, on the paddock side.
      column(s, g.x - g.nx * 60, g.z - g.nz * 60, 6);
    },
  },
  {
    id: "mother",
    label: "Mother up a mob",
    hint: "Calves have been split from their mothers: take the pressure off and let them mother up",
    doneText: "All mothered up.",
    quietMinutes: 6,
    yarding: false,
    herd: { initialGroups: 1, strayFraction: 0 },
    prepare(s) {
      settle(s, 0.3);
      // Carry several calves 35–45 m out from the mob, away from their mothers.
      const h = s.herd;
      const c = centre(s);
      let moved = 0;
      for (let i = 0; i < h.count && moved < 8; i++) {
        if (h.mother[i] < 0) continue;
        const a = (moved / 8) * Math.PI * 2;
        h.x[i] = c.x + Math.sin(a) * 40;
        h.z[i] = c.z + Math.cos(a) * 40;
        h.mumLost[i] = 5;
        moved++;
      }
      const r = s.riderState;
      r.x = c.x;
      r.z = c.z + 70;
      r.heading = Math.PI;
    },
    // Done once no calf has been lost for 10 s running.
    done(s) {
      const since = motherTimer.get(s) ?? s.elapsed;
      if (mismotheredCount(s.herd) > 0 || s.elapsed < 5) {
        motherTimer.set(s, s.elapsed);
        return false;
      }
      motherTimer.set(s, since);
      return s.elapsed - since > 10;
    },
  },
];

export function scenarioFor(exercise: string): Scenario | undefined {
  return SCENARIOS.find((sc) => sc.id === exercise);
}
