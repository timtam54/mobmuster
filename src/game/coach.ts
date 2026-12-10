import { AGE_NAMES, BREAK_ALERT, BREAK_BOLT, BREAK_NONE } from "@/src/sim/breakaway";
import type { Session } from "./session";
import { mismotheredCount } from "@/src/sim/herd";

/**
 * In-saddle coaching: picks the most useful tip for what's happening right
 * now, in the words a musterer would use. Each tip has an id, and
 * /audio/coach/<id>.m4a is Clancy saying it (cut from his course videos;
 * see assets-src/clancy/cut_clips.py). A missing file just means no voice.
 *
 * Tips follow Clancy's method from his course videos: block the fresh mob up
 * and let them have a look at you, turn the heads of anything poking out,
 * ring them by picking up each "bubble" off the edge and carrying it round,
 * don't chase a weaner that blows out (let it stand off and settle, then
 * bring it back quietly), back off when they ring at a walk, change their
 * shape to walk off, and roll the lead back on itself if it takes off.
 */

export type CoachTipId =
  | "ring"
  | "tell"
  | "spill"
  | "bolt"
  | "roll"
  | "chasing"
  | "too-fast"
  | "stray"
  | "settled"
  | "drive"
  | "gate"
  | "mother";

export interface CoachTip {
  id: CoachTipId;
  text: string;
}

/** Mob state for the HUD: how many of the (unyarded) cattle have settled. */
export interface MobMood {
  label: "fresh" | "settling" | "settled";
  settledFraction: number;
}

export function mobMood(s: Session): MobMood {
  const h = s.herd;
  const c = h.config;
  let n = 0;
  let calm = 0;
  for (let i = 0; i < h.count; i++) {
    if (h.yarded[i]) continue;
    n++;
    if (h.brk.calm[i] >= c.breakSettleTime * 0.7 && h.brk.state[i] === BREAK_NONE) calm++;
  }
  const f = n ? calm / n : 1;
  return { label: f > 0.7 ? "settled" : f > 0.2 ? "settling" : "fresh", settledFraction: f };
}

const COOLDOWN: Record<CoachTipId, number> = {
  ring: 25,
  tell: 8,
  spill: 10,
  bolt: 6,
  roll: 8,
  chasing: 8,
  "too-fast": 15,
  stray: 20,
  settled: 30,
  drive: 40,
  gate: 30,
  mother: 30,
};

export class Coach {
  private lastShown = new Map<CoachTipId, number>();
  private chasingFor = 0;

  /** Call a few times a second; returns a tip to show now, or null. */
  update(s: Session, dt: number): CoachTip | null {
    const now = s.elapsed;
    const candidates = this.candidates(s, dt);
    for (const tip of candidates) {
      const last = this.lastShown.get(tip.id) ?? -Infinity;
      if (now - last >= COOLDOWN[tip.id]) {
        this.lastShown.set(tip.id, now);
        return tip;
      }
    }
    return null;
  }

  /** Tips that apply right now, most urgent first. */
  private candidates(s: Session, dt: number): CoachTip[] {
    const h = s.herd;
    const b = h.brk;
    const r = s.riderState;
    const out: CoachTip[] = [];

    // Bolters near the rider.
    let bolter = -1;
    let bolterD = Infinity;
    let tell = -1;
    let spill = -1;
    let stray = -1;
    let strayD = Infinity;
    let nearCount = 0;
    let agSum = 0;
    for (let i = 0; i < h.count; i++) {
      if (h.yarded[i]) continue;
      const d = Math.hypot(h.x[i] - r.x, h.z[i] - r.z);
      if (d < 60) {
        nearCount++;
        agSum += h.agitation[i];
      }
      if (b.state[i] === BREAK_BOLT && b.hard[i] && d < bolterD) {
        bolter = i;
        bolterD = d;
      }
      if (b.state[i] === BREAK_BOLT && !b.hard[i] && d < 80) spill = i;
      if (b.state[i] === BREAK_ALERT && d < 70) tell = i;
      if (b.stray[i] && d < strayD) {
        stray = i;
        strayD = d;
      }
    }

    if (bolter >= 0) {
      // Behind it and on its tail?
      const fx = Math.sin(h.heading[bolter]);
      const fz = Math.cos(h.heading[bolter]);
      const ahead = ((r.x - h.x[bolter]) * fx + (r.z - h.z[bolter]) * fz) / (bolterD || 1);
      this.chasingFor = ahead < -0.3 && bolterD < 30 ? this.chasingFor + dt : 0;
      const walking = mobIsWalking(s);
      if (this.chasingFor > 2 && !walking) {
        out.push({
          id: "chasing",
          text: "You're on the blade of it. Back off, you'll only chase it away. Let it settle and think about it.",
        });
      }
      out.push(
        walking
          ? {
              id: "roll",
              text: `The lead's taken off ${side(s, h.x[bolter], h.z[bolter])}. Roll it: get round to the far side, pick it up and roll it back down the wing onto itself.`,
            }
          : {
              id: "bolt",
              text: `One's blown out ${side(s, h.x[bolter], h.z[bolter])}. Don't chase it. One or two blowing out isn't a big deal: let it stand off and settle. It'll often come back on its own.`,
            },
      );
    } else {
      this.chasingFor = 0;
    }

    if (tell >= 0) {
      out.push({
        id: "tell",
        text: `A ${AGE_NAMES[b.ageClass[tell]]} is poking out ${side(s, h.x[tell], h.z[tell])}, head up. Turn its head back in quietly so it tucks in and gives.`,
      });
    }
    if (spill >= 0) {
      out.push({
        id: "spill",
        text: `A little bubble's come off ${side(s, h.x[spill], h.z[spill])}. Pick it up and carry it round the mob.`,
      });
    }
    if (nearCount > 5 && agSum / nearCount > 0.35 && Math.abs(r.speed) > 4) {
      out.push({ id: "too-fast", text: "Too much pressure, they're stirred up. Ease back to a walk and give them room." });
    }
    // Mismothered calves: the cows can't go back for them while you're pushing.
    const lost = mismotheredCount(h);
    if (lost >= 2 && nearCount > 5) {
      out.push({
        id: "mother",
        text: `${lost} calves have lost their mothers. Stop and take the pressure off: let the mob mother up before you walk on.`,
      });
    }
    if (stray >= 0 && bolter < 0) {
      out.push({
        id: "stray",
        text: `One's standing off ${side(s, h.x[stray], h.z[stray])}, ${Math.round(strayD)} m. Once it's settled, sneak out round it and bring it back quietly.`,
      });
    }

    const mood = mobMood(s);
    const gd = Math.hypot(s.world.gate.x - r.x, s.world.gate.z - r.z);
    if (mood.label === "fresh" && nearCount > 10) {
      out.push({
        id: "ring",
        text: "Fresh mob: hold them up and let every one of them have a look at you. Then ring them: pick up any bubble that comes off the edge and carry it round the mob.",
      });
    } else if (mood.label === "settled" && gd > 60) {
      out.push({
        id: "settled",
        text: "They're ringing at a walk and slowing down: they're telling you they're ready. Back off and let them settle.",
      });
      out.push({
        id: "drive",
        text: `Change their shape: put your weight on the front, take a cut forward, and they'll string out and march. The gate's ${side(s, s.world.gate.x, s.world.gate.z)}.`,
      });
    }
    if (gd < 60 && nearCount > 10) {
      out.push({ id: "gate", text: "At the gate: hold the wings so they can't spill past, and don't crowd the tail. Let them draw through." });
    }
    return out;
  }
}

/** Is the mob on the move (walking off), rather than being ringed or held? */
function mobIsWalking(s: Session): boolean {
  const h = s.herd;
  let sp = 0;
  let n = 0;
  for (let i = 0; i < h.count; i++) {
    if (h.yarded[i] || h.brk.state[i] !== BREAK_NONE) continue;
    sp += h.speed[i];
    n++;
  }
  return n > 0 && sp / n > 0.8 && mobMood(s).label === "settled";
}

/** Which side something is on, from the saddle. */
export function side(s: Session, x: number, z: number): string {
  const r = s.riderState;
  const a = Math.atan2(x - r.x, z - r.z) - r.heading;
  const rel = Math.atan2(Math.sin(a), Math.cos(a));
  if (Math.abs(rel) < Math.PI / 6) return "ahead";
  if (Math.abs(rel) > (5 * Math.PI) / 6) return "behind you";
  return rel > 0 ? "on your left" : "on your right";
}

// --- Clancy's voice for the tips ---

/** Tips urgent enough to cut off whatever he's saying. */
const URGENT = new Set<CoachTipId>(["bolt", "roll", "chasing"]);
/** A 44-byte silent WAV, played from the Ride click to unlock audio. */
const SILENT = "data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=";

/**
 * Plays the coach's voice clips through one audio element. Safari, iOS and the
 * Quest browser only allow sound started by a tap but keep allowing an element
 * that has played once, so call unlock() from the Ride click.
 */
export class CoachVoice {
  private el: HTMLAudioElement | null = null;
  private enabled = true;

  unlock() {
    if (!this.el) {
      this.el = new Audio();
      this.el.preload = "auto";
    }
    this.el.src = SILENT;
    void this.el.play().catch(() => {});
  }

  setEnabled(on: boolean) {
    this.enabled = on;
    if (!on) this.el?.pause();
  }

  /** Speak a tip. Urgent tips interrupt; others are skipped while he's still talking. */
  play(id: CoachTipId) {
    const el = this.el;
    if (!el || !this.enabled) return;
    const talking = !el.paused && !el.ended && !el.src.startsWith("data:");
    if (talking && !URGENT.has(id)) return;
    el.src = `/audio/coach/${id}.m4a`;
    void el.play().catch(() => {});
  }

  stop() {
    this.el?.pause();
  }
}
