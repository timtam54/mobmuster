import { sessionYarded, type Crash, type Session } from "./session";

/** The muster is done when this share of the cattle are in the yards. */
export const GOAL_FRACTION = 0.9;

export function goalCount(s: Session): number {
  return Math.ceil(s.herd.count * GOAL_FRACTION);
}

export function goalReached(s: Session): boolean {
  return sessionYarded(s) >= goalCount(s);
}

export interface MusterResult {
  yarded: number;
  total: number;
  seconds: number;
  blownOut: number;
  broughtBack: number;
  chased: number;
  /** Crashes into trees or rocks. */
  crashes: number;
  /** A bad crash that ended the muster early. */
  endedBy: Crash | null;
  /** 0 only when a bad crash ended it. */
  stars: 0 | 1 | 2 | 3;
  verdict: string;
}

/**
 * Score a finished muster the way Clancy would: getting them in matters, but
 * how quietly you did it matters more. Blow-outs happen with weaners; chasing
 * them is the mistake.
 */
export function musterResult(s: Session): MusterResult {
  const st = s.herd.brk.stats;
  const yarded = sessionYarded(s);
  const total = s.herd.count;
  const blownOut = st.breaks;
  const broughtBack = st.turned + st.fetched;
  const chased = st.chased;
  const minutes = s.elapsed / 60;
  const crashes = s.crashes.length;
  const endedBy = s.crashes.find((c) => c.severity === "bad") ?? null;
  const what = (c: Crash) => (c.kind === "tree" ? "a tree" : "a rock");
  if (endedBy) {
    return {
      yarded,
      total,
      seconds: s.elapsed,
      blownOut,
      broughtBack,
      chased,
      crashes,
      endedBy,
      stars: 0,
      verdict: `Muster over: you hit ${what(endedBy)} at ${endedBy.kmh} km/h. In timber and rocks, slow down and look where you're going: a hurt horse or rider ends the day.`,
    };
  }

  let stars: 1 | 2 | 3 = 1;
  let verdict: string;
  if (chased === 0 && blownOut <= 4 && minutes <= 20) {
    stars = 3;
    verdict =
      "A quiet muster. They walked in like they'd been doing it all their lives. That's what we're after.";
  } else if (chased <= 2 && blownOut <= 10) {
    stars = 2;
    verdict =
      chased > 0
        ? "Got them in, but you got on the tail of a couple. Let a blow-out settle and bring it back quietly."
        : "Got them in. A few too many blew out: take your time, ring them and let them settle before you walk off.";
  } else {
    verdict =
      chased > 2
        ? "They're in, but there was a lot of chasing. Chasing teaches them that running works. Let them stand off and think about it."
        : "They're in, but they were stirred up. Slow down, give them room, and let the mob tell you when it's ready.";
  }
  // Each crash costs a star (but a finished muster always gets at least one).
  if (crashes > 0) {
    stars = Math.max(1, stars - crashes) as 1 | 2 | 3;
    verdict += ` You crashed ${crashes === 1 ? "once" : `${crashes} times`}: watch the trees and rocks.`;
  }
  return {
    yarded,
    total,
    seconds: s.elapsed,
    blownOut,
    broughtBack,
    chased,
    crashes,
    endedBy: null,
    stars,
    verdict,
  };
}
