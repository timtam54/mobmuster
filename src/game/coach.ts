import { findGroups, type MobGroup } from "@/src/sim/metrics";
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
  | "mother"
  | "merge"
  // Walking them on (strung out, towards the gate)
  | "strung"
  | "thin-lead"
  | "lead-pull"
  | "feed"
  | "tail"
  | "lean";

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

/**
 * Seconds before a tip can be said again. Each repeat then waits twice as long as the last
 * (up to 8x), so the coach doesn't nag about the same thing.
 */
const COOLDOWN: Record<CoachTipId, number> = {
  ring: 60,
  tell: 30,
  spill: 30,
  bolt: 25,
  roll: 30,
  chasing: 20,
  "too-fast": 45,
  stray: 60,
  settled: 90,
  drive: 90,
  gate: 60,
  mother: 60,
  merge: 120,
  strung: 150,
  "thin-lead": 45,
  "lead-pull": 60,
  feed: 40,
  tail: 45,
  lean: 45,
};
/** Seconds between any two tips (urgent ones can cut in sooner). */
const GAP = 12;
const URGENT_GAP = 6;

/** Tips Clancy has a recorded line for (static/audio/coach/<id>.m4a). The rest show as text even in voice mode. */
export const VOICED = new Set<CoachTipId>([
  "ring", "tell", "spill", "bolt", "roll", "chasing", "too-fast", "stray", "settled", "drive", "gate",
  "strung", "thin-lead", "lead-pull", "feed", "tail", "lean",
]);

/** Which stage of the muster the coach is talking about: ringing a fresh mob, walking them on, or the gate. */
export type CoachPhase = "ring" | "walk" | "gate";
/** Tips for ringing a fresh mob: not said once they're walking on (unless one actually breaks). */
const RING_ONLY = new Set<CoachTipId>(["ring", "tell", "spill", "settled", "drive"]);
const WALK_ONLY = new Set<CoachTipId>(["strung", "thin-lead", "lead-pull", "feed", "tail", "lean"]);

export class Coach {
  private lastShown = new Map<CoachTipId, number>();
  private timesShown = new Map<CoachTipId, number>();
  private lastAny = -Infinity;
  private chasingFor = 0;

  /** Call a few times a second; returns a tip to show now, or null. */
  update(s: Session, dt: number): CoachTip | null {
    const now = s.elapsed;
    const candidates = this.candidates(s, dt);
    for (const tip of candidates) {
      if (now - this.lastAny < (URGENT.has(tip.id) ? URGENT_GAP : GAP)) continue;
      const last = this.lastShown.get(tip.id) ?? -Infinity;
      const times = this.timesShown.get(tip.id) ?? 0;
      if (now - last >= COOLDOWN[tip.id] * 2 ** Math.min(3, Math.max(0, times - 1))) {
        this.lastShown.set(tip.id, now);
        this.timesShown.set(tip.id, times + 1);
        this.lastAny = now;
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
    // Another mob close by: Clancy says mobs within about 80 m draw together into one.
    if (nearCount > 5) {
      const groups = findGroups(h, 12).filter((g) => g.size >= 5);
      const mine = groups.reduce<(typeof groups)[number] | null>(
        (best, g) => (!best || Math.hypot(g.cx - r.x, g.cz - r.z) < Math.hypot(best.cx - r.x, best.cz - r.z) ? g : best),
        null,
      );
      const other = mine && groups.find((g) => g !== mine && Math.hypot(g.cx - mine.cx, g.cz - mine.cz) < 100);
      if (other) {
        out.push({
          id: "merge",
          text: `Another mob's close, ${side(s, other.cx, other.cz)}. Mobs within about 80 m draw together into one: let them join up, then ring the lot.`,
        });
      }
    }
    if (gd < 60 && nearCount > 10) {
      out.push({ id: "gate", text: "At the gate: hold the wings so they can't spill past, and don't crowd the tail. Let them draw through." });
    }
    // --- which stage: ringing a fresh mob, walking them on, or at the gate ---
    const phase = coachPhase(s);
    if (phase === "walk") out.push(...walkingTips(s));
    // Ringing tips stop once they're walking on; walking tips only while they are.
    return out.filter((t) => (phase === "walk" || phase === "gate" ? !RING_ONLY.has(t.id) : !WALK_ONLY.has(t.id)));
  }
}

/** The mob the rider is working: the biggest group within 80 m of them (10 head or more). */
function workingMob(s: Session): MobGroup | null {
  const r = s.riderState;
  let best: MobGroup | null = null;
  for (const g of findGroups(s.herd, 12)) {
    if (g.size < 10) continue;
    const near = g.members.some((i) => Math.hypot(s.herd.x[i] - r.x, s.herd.z[i] - r.z) < 80);
    if (near && (!best || g.size > best.size)) best = g;
  }
  return best;
}

/** Ringing a fresh mob, walking them on (settling or settled, and moving), or at the gate. */
export function coachPhase(s: Session): CoachPhase {
  const r = s.riderState;
  if (Math.hypot(s.world.gate.x - r.x, s.world.gate.z - r.z) < 60) return "gate";
  const g = workingMob(s);
  if (!g || mobMood(s).label === "fresh") return "ring";
  let sp = 0;
  for (const i of g.members) sp += s.herd.speed[i];
  return sp / g.size > 0.6 ? "walk" : "ring";
}

/**
 * Walking them on: how the mob near the rider is travelling. Looks along its direction of travel
 * at the lead (front fifth), the tail (back), cattle that have pulled up to feed, and the rider
 * pushing too hard on a wing. Clancy's lines are from his walking videos.
 */
function walkingTips(s: Session): CoachTip[] {
  const g = workingMob(s);
  if (!g) return [];
  const h = s.herd;
  const r = s.riderState;
  const out: CoachTip[] = [];
  // Direction of travel: the members' average velocity.
  let vx = 0;
  let vz = 0;
  for (const i of g.members) {
    vx += Math.sin(h.heading[i]) * h.speed[i];
    vz += Math.cos(h.heading[i]) * h.speed[i];
  }
  const vm = Math.hypot(vx, vz) || 1;
  const dx = vx / vm;
  const dz = vz / vm;
  const along = (i: number) => (h.x[i] - g.cx) * dx + (h.z[i] - g.cz) * dz;
  const across = (i: number) => (h.x[i] - g.cx) * dz - (h.z[i] - g.cz) * dx;
  const sorted = [...g.members].sort((a, b) => along(b) - along(a));
  const lead = sorted.slice(0, Math.max(3, Math.round(g.size * 0.2)));
  const tail = sorted.slice(-Math.max(3, Math.round(g.size * 0.2)));
  const spread = (list: number[]) => Math.max(...list.map(across)) - Math.min(...list.map(across));
  const meanSpeed = (list: number[]) => list.reduce((t, i) => t + h.speed[i], 0) / list.length;

  // Pushing too hard on the wing: close in and stirring them up.
  let close = 0;
  let ag = 0;
  for (const i of g.members) {
    if (Math.hypot(h.x[i] - r.x, h.z[i] - r.z) < 15) {
      close++;
      ag += h.agitation[i];
    }
  }
  if (close >= 3 && ag / close > 0.3 && Math.abs(r.speed) > 2.5) {
    out.push({ id: "lean", text: "Easy on the wing. Don't hit them, just creep in and lean on them." });
  }
  // A few pulled up to feed while the rest walk on.
  const feeding = g.members.filter((i) => h.speed[i] < 0.25).length;
  if (feeding >= 3) {
    out.push({
      id: "feed",
      text: `${feeding} have pulled up for a feed. Tuck them back in early, before two or three turns into twenty.`,
    });
  }
  // The tail dropping off: the back of the mob strung well behind the rest.
  const tailGap = along(tail[0]) - along(tail[tail.length - 1]);
  if (tailGap > Math.max(20, g.size * 0.4) && meanSpeed(tail) < meanSpeed(lead) * 0.7) {
    out.push({ id: "tail", text: "The tail's dropping off. Connect it up quickly so they don't run out of cattle to follow." });
  }
  // A fat lead: too wide to roll back if it gets fast.
  if (spread(lead) > Math.max(12, Math.sqrt(g.size) * 1.6)) {
    out.push({
      id: "thin-lead",
      text: "The lead's getting fat. Keep that wing skinny, or you won't be able to roll the lead if it gets fast.",
    });
  } else if (meanSpeed(lead) < meanSpeed(tail) * 0.8) {
    // A lead that's hanging back: thinned down, it draws the mob along.
    out.push({ id: "lead-pull", text: "Thin that lead down so it draws the mob along: it gives the tail something to follow." });
  }
  // Going well: strung out and walking.
  if (out.length === 0 && g.elongation > 2.5) {
    out.push({
      id: "strung",
      text: "That's it: strung out and walking, in their walking mindset. Now just tuck anything that bubbles out.",
    });
  }
  return out;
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
    if (!el || !this.enabled || !VOICED.has(id)) return;
    const talking = !el.paused && !el.ended && !el.src.startsWith("data:");
    if (talking && !URGENT.has(id)) return;
    el.src = `/audio/coach/${id}.m4a`;
    void el.play().catch(() => {});
  }

  stop() {
    this.el?.pause();
  }
}
