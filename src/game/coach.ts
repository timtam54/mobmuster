import { AGE_NAMES, BREAK_ALERT, BREAK_BOLT, BREAK_NONE } from "@/src/sim/breakaway";
import type { Session } from "./session";

/**
 * In-saddle coaching: picks the most useful tip for what's happening right
 * now, in the words a musterer would use. Each tip has an id; if
 * /audio/coach/<id>.mp3 exists it's played as well, so recorded voice-over
 * (e.g. the instructor's) can be dropped in without code changes.
 *
 * Tips are based on the technique in the reference footage: ring a fresh mob
 * first, hold the side a spill is heading for, head bolters by getting ahead
 * of their shoulder (never chase from behind), ease off when they settle, then
 * let the lead string out towards the gate with steady wing pressure.
 */

export type CoachTipId =
  | "ring"
  | "tell"
  | "spill"
  | "bolt"
  | "chasing"
  | "too-fast"
  | "stray"
  | "settled"
  | "drive"
  | "gate";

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
  chasing: 8,
  "too-fast": 15,
  stray: 20,
  settled: 30,
  drive: 40,
  gate: 30,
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
      // Behind it and following, not getting ahead?
      const fx = Math.sin(h.heading[bolter]);
      const fz = Math.cos(h.heading[bolter]);
      const ahead = ((r.x - h.x[bolter]) * fx + (r.z - h.z[bolter]) * fz) / (bolterD || 1);
      this.chasingFor = ahead < -0.3 && bolterD < 30 ? this.chasingFor + dt : 0;
      if (this.chasingFor > 2.5) {
        out.push({ id: "chasing", text: "You're chasing it. Swing wide and get out in front of its shoulder." });
      }
      out.push({
        id: "bolt",
        text: `Bolter ${side(s, h.x[bolter], h.z[bolter])}! Get ahead of its shoulder and turn it back along the mob. Don't chase from behind.`,
      });
    } else {
      this.chasingFor = 0;
    }

    if (tell >= 0) {
      out.push({
        id: "tell",
        text: `A ${AGE_NAMES[b.ageClass[tell]]} is eyeing off ${side(s, h.x[tell], h.z[tell])}: head up, facing out. Ease off, or be ready to head it.`,
      });
    }
    if (spill >= 0) {
      out.push({ id: "spill", text: `A few drifting out ${side(s, h.x[spill], h.z[spill])}. Hold that side and they'll come back in.` });
    }
    if (nearCount > 5 && agSum / nearCount > 0.35 && Math.abs(r.speed) > 4) {
      out.push({ id: "too-fast", text: "Too much pressure, they're stirred up. Ease back to a walk and give them room." });
    }
    if (stray >= 0 && bolter < 0) {
      out.push({
        id: "stray",
        text: `Stray ${side(s, h.x[stray], h.z[stray])}, ${Math.round(strayD)} m. Fetch it back round the outside, quietly.`,
      });
    }

    const mood = mobMood(s);
    const gd = Math.hypot(s.world.gate.x - r.x, s.world.gate.z - r.z);
    if (mood.label === "fresh" && nearCount > 10) {
      out.push({
        id: "ring",
        text: "Fresh mob: ring them first. Walk a steady circle round them, clockwise, 10–20 m off the edge, and turn back anything that leaves.",
      });
    } else if (mood.label === "settled" && gd > 60) {
      out.push({
        id: "settled",
        text: `They've settled. Back off to 15–20 m and let the lead string out towards the gate ${side(s, s.world.gate.x, s.world.gate.z)}.`,
      });
      out.push({ id: "drive", text: "Ride the wing, not the tail. Steady pressure from the side keeps the lead thin and the mob connected." });
    }
    if (gd < 60 && nearCount > 10) {
      out.push({ id: "gate", text: "At the gate: hold the wings so they can't spill past, and don't crowd the tail. Let them draw through." });
    }
    return out;
  }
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

// --- optional recorded voice-over ---

const audioState = new Map<CoachTipId, HTMLAudioElement | null | "checking">();

/** Play /audio/coach/<id>.mp3 if it exists (checked once); silent otherwise. */
export function playCoachAudio(id: CoachTipId) {
  const st = audioState.get(id);
  if (st instanceof HTMLAudioElement) {
    st.currentTime = 0;
    void st.play().catch(() => {});
    return;
  }
  if (st === null || st === "checking") return;
  audioState.set(id, "checking");
  const url = `/audio/coach/${id}.mp3`;
  fetch(url, { method: "HEAD" })
    .then((res) => {
      // Dev servers answer unknown paths with the app's HTML; only accept real audio.
      if (res.ok && (res.headers.get("content-type") ?? "").startsWith("audio")) {
        const el = new Audio(url);
        audioState.set(id, el);
        void el.play().catch(() => {});
      } else {
        audioState.set(id, null);
      }
    })
    .catch(() => audioState.set(id, null));
}
