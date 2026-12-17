import { scenarioFor } from "./scenarios";
import { sessionYarded, type Crash, type Session } from "./session";

/** The muster is done when this share of the cattle are in the yards. */
export const GOAL_FRACTION = 0.9;

export function goalCount(s: Session): number {
  return Math.ceil(s.herd.count * GOAL_FRACTION);
}

/** Done: 90% yarded, or a skill exercise's own goal (the mob settled, all mothered up, ...). */
export function goalReached(s: Session): boolean {
  const sc = scenarioFor(s.setup.exercise);
  if (sc?.done) return sc.done(s);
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
  /** What cost stars, worst first (empty for a clean muster). */
  costs: StarCost[];
  /** Clancy's advice for the worst of them. */
  tip: string | null;
  /** The skill exercise, if it was one (its name), and whether it's about yarding them. */
  exercise: string | null;
  yarding: boolean;
}

export interface StarCost {
  label: string;
  detail: string;
  /** How much it counted against you (for ordering). */
  weight: number;
}

/** Clancy's advice for each kind of mistake (from his course videos). */
const TIPS = {
  chased:
    "\u201cThe worst thing you can do is just go and get on the blade of them and try and bring them back straight away. You'll just chase them away, so it's important to let them settle and think about it.\u201d",
  blownOut:
    "\u201cI never get too worried if anything blows out of the mob, especially weaners.\u201d But fewer blow-outs means a better-rung mob: hold them up, let every one have a look at you, and ring them until they're walking quietly before you walk off.",
  slow: "Once they're settled, change their shape: string them out and let them march. A strung-out mob covers ground and you've only got to tuck the odd one in.",
  crash: "In timber and rocks, slow down and look where you're going: a hurt horse or rider ends the day.",
};

/** What cost stars on this muster, worst first, and Clancy's tip for the worst. */
function starCosts(
  chased: number,
  blownOut: number,
  minutes: number,
  quiet: number,
  crashes: number,
): { costs: StarCost[]; tip: string | null } {
  const costs: StarCost[] = [];
  if (chased > 0)
    costs.push({ label: "Chasing", detail: `Chased ${chased} away: each one comes back bolder`, weight: chased * 3 });
  if (blownOut > 4)
    costs.push({ label: "Blow-outs", detail: `${blownOut} blew out (up to 4 is fine with weaners)`, weight: blownOut - 4 });
  if (minutes > quiet)
    costs.push({ label: "Time", detail: `${Math.round(minutes)} minutes (a quiet job here is under ${quiet})`, weight: (minutes - quiet) / 2 });
  if (crashes > 0)
    costs.push({ label: "Crashes", detail: `Crashed ${crashes === 1 ? "once" : `${crashes} times`}: a star each`, weight: crashes * 4 });
  costs.sort((a, b) => b.weight - a.weight);
  const worst = costs[0]?.label;
  const tip =
    worst === "Chasing" ? TIPS.chased : worst === "Blow-outs" ? TIPS.blownOut : worst === "Time" ? TIPS.slow : worst === "Crashes" ? TIPS.crash : null;
  return { costs, tip };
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
  const what = (c: Crash) => `a ${c.kind}`;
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
      costs: [{ label: "Crash", detail: `Hit ${what(endedBy)} at ${endedBy.kmh} km/h: muster over`, weight: 100 }],
      tip: TIPS.crash,
      exercise: scenarioFor(s.setup.exercise)?.label ?? null,
      yarding: scenarioFor(s.setup.exercise)?.yarding ?? true,
    };
  }

  // A skill exercise is shorter than a full muster: a quiet job is quicker.
  const sc = scenarioFor(s.setup.exercise);
  const quiet = sc?.quietMinutes ?? 20;
  let stars: 1 | 2 | 3 = 1;
  let verdict: string;
  if (chased === 0 && blownOut <= 4 && minutes <= quiet) {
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
  if (sc) verdict = `${sc.doneText} ${verdict}`;
  // Each crash costs a star (but a finished muster always gets at least one).
  if (crashes > 0) {
    stars = Math.max(1, stars - crashes) as 1 | 2 | 3;
    verdict += ` You crashed ${crashes === 1 ? "once" : `${crashes} times`}: watch the trees, rocks and logs.`;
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
    ...starCosts(chased, blownOut, minutes, quiet, crashes),
    exercise: sc?.label ?? null,
    yarding: sc?.yarding ?? true,
  };
}
