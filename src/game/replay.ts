import { CALF, type BreakEventKind } from "@/src/sim/breakaway";
import type { Session } from "./session";

/**
 * A recording of a muster for watching it back afterwards from above: once a second, where the
 * rider was and every animal's position and how stirred up it was, plus the moments that matter
 * (blow-outs, ones brought back or chased away, crashes). About 1 KB a second for 130 head.
 */
export interface ReplayFrame {
  t: number;
  rx: number;
  rz: number;
  rh: number;
  /** Cattle positions, x then z, in decimetres. */
  pos: Int16Array;
  /** How stirred up each animal is, 0–255. */
  ag: Uint8Array;
}

export type ReplayEventKind = "break" | "spill" | "turned" | "escaped" | "chased" | "crash";

export interface ReplayEvent {
  t: number;
  kind: ReplayEventKind;
  x: number;
  z: number;
}

export interface Replay {
  frames: ReplayFrame[];
  events: ReplayEvent[];
  /** Calves (drawn smaller). */
  calf: Uint8Array;
}

const KEPT: Partial<Record<BreakEventKind, ReplayEventKind>> = { break: "break", spill: "spill", turned: "turned", escaped: "escaped" };

export class ReplayRecorder {
  private frames: ReplayFrame[] = [];
  private events: ReplayEvent[] = [];
  private next = 0;
  private seenBreaks = 0;
  private seenCrashes = 0;
  private chased = 0;

  constructor(private readonly session: Session) {}

  /** Call a few times a second; takes a frame each sim second. */
  update(): void {
    const s = this.session;
    const h = s.herd;
    const r = s.riderState;
    const ev = h.brk.events;
    if (this.seenBreaks > ev.length) this.seenBreaks = 0;
    for (let k = this.seenBreaks; k < ev.length; k++) {
      const kind = KEPT[ev[k].kind];
      if (kind) this.events.push({ t: ev[k].time, kind, x: ev[k].x, z: ev[k].z });
    }
    this.seenBreaks = ev.length;
    // Chased away: the stats count it; mark it where the rider was.
    if (h.brk.stats.chased > this.chased) {
      this.chased = h.brk.stats.chased;
      this.events.push({ t: s.elapsed, kind: "chased", x: r.x, z: r.z });
    }
    for (let k = this.seenCrashes; k < s.crashes.length; k++) this.events.push({ t: s.elapsed, kind: "crash", x: r.x, z: r.z });
    this.seenCrashes = s.crashes.length;

    if (s.elapsed < this.next) return;
    this.next = Math.floor(s.elapsed) + 1;
    const pos = new Int16Array(h.count * 2);
    const ag = new Uint8Array(h.count);
    for (let i = 0; i < h.count; i++) {
      pos[i * 2] = Math.round(h.x[i] * 10);
      pos[i * 2 + 1] = Math.round(h.z[i] * 10);
      ag[i] = Math.round(Math.min(1, h.agitation[i]) * 255);
    }
    this.frames.push({ t: s.elapsed, rx: r.x, rz: r.z, rh: r.heading, pos, ag });
  }

  replay(): Replay {
    const h = this.session.herd;
    const calf = new Uint8Array(h.count);
    for (let i = 0; i < h.count; i++) calf[i] = h.brk.ageClass[i] === CALF ? 1 : 0;
    return { frames: this.frames, events: this.events, calf };
  }
}
