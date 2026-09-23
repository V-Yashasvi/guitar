/**
 * Pattern coach (PLAN_V2 M2): judges strokes against a strum pattern.
 *
 * PURE domain logic — no DOM, no audio, no React (see domain/types.ts header).
 * The metronome calls `onCoachStep` for every 8th-note step (delivered at
 * schedule time with its analytically-correct performance.now target), the
 * store calls `judgeStroke` for every finished stroke.
 *
 * Verdicts per pattern step:
 *   hit    — stroke in the window with the expected direction
 *   wrong  — stroke in the window with the opposite direction
 *   missed — window closed with no stroke (settled when the next step lands)
 *   extra  — stroke on a rest, or a second stroke in an already-judged window
 *
 * A stroke is judged against the NEAREST step (recorded, plus one extrapolated
 * from the rolling step duration so a stroke can never arrive "before" its
 * step record), within ±toleranceMs; anything further out is ignored — it is
 * a wind-up or free playing, not a mistake.
 */
import type { CrossingDirection } from "../types";
import type { PatternStep } from "./patterns";

export type StepVerdict = "hit" | "wrong" | "missed" | "extra";

export interface CoachStats {
  hit: number;
  wrong: number;
  missed: number;
  extra: number;
}

interface RecordedStep {
  /** Absolute step index from transport start (count-in included). */
  abs: number;
  /** performance.now() ms target of the step. */
  t: number;
  /** Index into the pattern, or null during the count-in. */
  patternIdx: number | null;
}

export interface CoachState {
  steps: readonly PatternStep[];
  toleranceMs: number;
  countInSteps: number;
  /** True once the transport has reached the first pattern step. */
  started: boolean;
  lastStepAbs: number;
  lastStepT: number;
  /** Rolling estimate of step duration (ms) for extrapolation. */
  stepDurMs: number;
  recent: RecordedStep[];
  /** Current-loop verdict per pattern step; reset on every wrap. */
  verdicts: (StepVerdict | null)[];
  /** Cumulative across loops; reset when a practice run starts. */
  stats: CoachStats;
}

export function createCoach(
  steps: readonly PatternStep[],
  toleranceMs: number,
  countInSteps: number,
): CoachState {
  return {
    steps,
    toleranceMs,
    countInSteps,
    started: false,
    lastStepAbs: -1,
    lastStepT: 0,
    stepDurMs: 400,
    recent: [],
    verdicts: new Array<StepVerdict | null>(steps.length).fill(null),
    stats: { hit: 0, wrong: 0, missed: 0, extra: 0 },
  };
}

function patternIndexOf(c: CoachState, abs: number): number | null {
  if (abs < c.countInSteps) return null;
  const len = c.steps.length;
  return ((abs - c.countInSteps) % len + len) % len;
}

/** Transport tick: advance to `abs` (at perf time `t`), closing the previous step. */
export function onCoachStep(c: CoachState, abs: number, t: number): void {
  // 1. Learn the step duration (used to extrapolate the *next* step for judging).
  if (c.lastStepAbs >= 0 && t > c.lastStepT) {
    const d = t - c.lastStepT;
    // Average the last two deltas so a jittery first delta cannot skew judging.
    c.stepDurMs = c.stepDurMs === 400 ? d : (c.stepDurMs + d) / 2;
  }
  // 2. Close the previous step's window (its time is definitely over: the
  //    next step arrives one full step later, and tolerance < step duration).
  const prevIdx = c.lastStepAbs >= 0 ? patternIndexOf(c, c.lastStepAbs) : null;
  if (c.started && prevIdx !== null && c.verdicts[prevIdx] === null) {
    if (c.steps[prevIdx] !== "-") {
      c.verdicts[prevIdx] = "missed";
      c.stats.missed++;
    }
    // A rest that stayed silent needs no verdict (it was played correctly).
  }
  // 3. Enter the new step.
  const idx = patternIndexOf(c, abs);
  if (idx !== null) {
    if (!c.started) c.started = true;
    // Wrap: a new bar begins — fresh verdicts for the new loop.
    if (idx === 0) c.verdicts = new Array(c.steps.length).fill(null);
  }
  c.recent.push({ abs, t, patternIdx: idx });
  if (c.recent.length > 4) c.recent.shift();
  c.lastStepAbs = abs;
  c.lastStepT = t;
}

export interface JudgeResult {
  verdict: StepVerdict;
  /** Pattern step that was judged. */
  patternIdx: number;
}

/**
 * Judge one stroke (its first pluck time, performance.now() domain).
 * Returns null for "ignored" (outside every window / during count-in).
 */
export function judgeStroke(
  c: CoachState,
  direction: CrossingDirection,
  t: number,
): JudgeResult | null {
  if (!c.started) return null;
  const len = c.steps.length;
  // Candidates: recorded pattern steps + one extrapolated future step, so a
  // stroke arriving in the same tick as (but before) its step's delivery can
  // still find its window.
  const candidates: { t: number; patternIdx: number }[] = [];
  for (const r of c.recent) {
    if (r.patternIdx !== null) candidates.push({ t: r.t, patternIdx: r.patternIdx });
  }
  const nextAbs = c.lastStepAbs + 1;
  const nextIdx = patternIndexOf(c, nextAbs);
  if (nextIdx !== null && c.lastStepT > 0) {
    candidates.push({ t: c.lastStepT + c.stepDurMs, patternIdx: nextIdx });
  }
  let best: { t: number; patternIdx: number } | null = null;
  let bestDist = Infinity;
  for (const cand of candidates) {
    const d = Math.abs(t - cand.t);
    if (d < bestDist) { bestDist = d; best = cand; }
  }
  if (!best || bestDist > c.toleranceMs) return null; // outside every window
  const idx = best.patternIdx % len;
  if (c.verdicts[idx] !== null) {
    // Window already settled by an earlier stroke: this is an extra.
    c.verdicts[idx] = "extra";
    c.stats.extra++;
    return { verdict: "extra", patternIdx: idx };
  }
  const want = c.steps[idx];
  let verdict: StepVerdict;
  if (want === "-") verdict = "extra";
  else if ((want === "D") === (direction === "down")) verdict = "hit";
  else verdict = "wrong";
  c.verdicts[idx] = verdict;
  c.stats[verdict]++;
  return { verdict, patternIdx: idx };
}

/** Hit rate over decided strokes: hit / (hit + wrong + missed). Null = no data. */
export function accuracy(stats: CoachStats): number | null {
  const total = stats.hit + stats.wrong + stats.missed;
  return total === 0 ? null : stats.hit / total;
}

