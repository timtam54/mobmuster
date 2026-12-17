/**
 * How each person is getting on: for each exercise, their best stars, how many musters, and the
 * last few results. Saved in this browser and (with a profile picked) to their name on the server
 * along with their other settings (see profile.ts), so it follows them between devices.
 */
const KEY = "muster-progress";
const KEEP = 20;

export interface ExerciseProgress {
  best: number;
  runs: number;
  /** Most recent last: date (ms), stars, seconds. */
  recent: { at: number; stars: number; seconds: number }[];
}

export type Progress = Record<string, ExerciseProgress>;

export function loadProgress(): Progress {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "{}") as Progress;
  } catch {
    return {};
  }
}

/** Add a finished muster; returns the updated progress for that exercise. */
export function recordResult(exercise: string, stars: number, seconds: number): ExerciseProgress {
  const all = loadProgress();
  const p = all[exercise] ?? { best: 0, runs: 0, recent: [] };
  p.best = Math.max(p.best, stars);
  p.runs++;
  p.recent = [...p.recent, { at: Date.now(), stars, seconds: Math.round(seconds) }].slice(-KEEP);
  all[exercise] = p;
  try {
    localStorage.setItem(KEY, JSON.stringify(all));
  } catch {
    // Not remembered; fine.
  }
  return p;
}
