/**
 * Synthesized strum strokes ("sweepStrum" gate).
 *
 * THE PROBLEM THIS SOLVES
 * The string panel plucks on CROSSINGS: a string sounds only when the pick's y
 * passes through that string's line. Tracing the player's real hand path
 * therefore means a stroke can only ever sound the strings the hand physically
 * reached. Lines sit at panel-y 0.12..0.88, and a comfortable wrist flick covers
 * a fraction of that, so the real path gave "3 strings sometimes, all 6
 * sometimes, none sometimes" — and no amount of gain fixes it, because the
 * limit is the player's wrist travel, not the mapping.
 *
 * THE FIX
 * Stop tracing the hand. On a stroke, GENERATE one: sweep a virtual pick from
 * beyond one end of the string stack to beyond the other, over a fixed time.
 * Every line is crossed by construction, so every stroke is all six strings, in
 * order, at the right relative timing — and the hand's actual travel only has
 * to be big enough to be SEEN as a stroke.
 *
 * The shape of the hand picks the direction (open = down, fist = up); the
 * synthesized sweep supplies the travel. The hand is still drawn, and the
 * player's real speed still picks the sweep's duration, so a fast flick is a
 * fast strum and a slow one is slow — it just can no longer come up short.
 */

import { GATE_VY_MIN, STRING_SPAN_Y_MAX, STRING_SPAN_Y_MIN } from "../domain/constants";

/** How long one synthesized stroke takes, ms. Roughly a natural strum. */
export const SWEEP_MS = 220;

/**
 * How far the virtual pick starts/ends BEYOND the outermost string lines.
 *
 * It must overshoot both ends, or the first and last strings would be only
 * touched rather than crossed, and `updateString` needs a side CHANGE to fire.
 */
const OVERSHOOT = 0.08;

export const SWEEP_START_DOWN = STRING_SPAN_Y_MIN - OVERSHOOT;
export const SWEEP_END_DOWN = STRING_SPAN_Y_MAX + OVERSHOOT;
export const SWEEP_START_UP = SWEEP_END_DOWN;
export const SWEEP_END_UP = SWEEP_START_DOWN;

/** A synthesized stroke in flight. */
export interface SweepState {
  /** +1 down (top line first), -1 up (bottom line first). */
  dir: -1 | 1;
  /** performance.now()-domain ms at which this stroke began. */
  t0: number;
  /**
   * True once the sweep's final position has been emitted.
   *
   * Necessary because the pick is only sampled once per camera FRAME, and frames
   * never land exactly on the stroke's end: at 30fps a 220ms stroke is sampled
   * at ~207ms, short of the last string, and the stroke would release one string
   * early. Emitting the end point on the following frame guarantees the
   * outermost line is genuinely crossed, rather than merely approached.
   */
  emittedEnd: boolean;
}

/** True once this stroke has run past its duration. */
export function sweepFinished(sweep: SweepState, t: number): boolean {
  return t - sweep.t0 >= SWEEP_MS;
}

/**
 * The pick's y at time `t`, clamped to the stroke's endpoints.
 *
 * Always returns a position: releasing the stroke is the caller's decision (see
 * `emittedEnd`), not this function's, so the final sample can never be skipped.
 */
export function sweepYAt(sweep: SweepState, t: number): number {
  const p = clamp01((t - sweep.t0) / SWEEP_MS);
  return sweep.dir > 0
    ? SWEEP_START_DOWN + (SWEEP_END_DOWN - SWEEP_START_DOWN) * p
    : SWEEP_START_UP + (SWEEP_END_UP - SWEEP_START_UP) * p;
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

/**
 * Wrist speed (screen-units/s) that counts as "the player meant to strum".
 *
 * Deliberately the SAME bar as GATE_VY_MIN — the threshold the rest of the app
 * already uses to mean "this hand is deliberately moving". Reusing it is what
 * makes the guarantee hold in the right direction: any movement that would have
 * triggered a stroke under the old traced gates still triggers one here, so this
 * mode can only ever ADD strokes, never silently swallow them. An earlier
 * draft used a larger, invented threshold, which quietly rejected small
 * deliberate flicks — the exact movement this mode exists to serve.
 */
export const SWEEP_TRIGGER_VY = GATE_VY_MIN;

/**
 * Ignore new strokes for this long after one starts, ms.
 *
 * A floor against machine-gunning within one gesture, but NOT the whole story:
 * smoothed velocity decays slowly, so a hand that flicked and then stopped can
 * still read as "moving" for a few frames. `shouldArm` is what actually
 * guarantees one stroke per gesture.
 */
export const SWEEP_REFRACTORY_MS = SWEEP_MS + 80;

/**
 * Speed below which a hand counts as re-armed for the next stroke.
 *
 * Lower than SWEEP_TRIGGER_VY, so the pair forms a hysteresis band: a stroke
 * arms on a firm flick and only re-arms once the hand has genuinely settled.
 * Without this, one physical flick could fire two or three strokes as the
 * smoothed velocity decayed through the trigger threshold.
 */
export const SWEEP_TRIGGER_VY_OFF = SWEEP_TRIGGER_VY * 0.5;

/**
 * Update the re-arm latch for the next stroke.
 *
 * Armed while the hand is moving (so a continuous strum keeps firing), and only
 * re-armed from a settled hand. This is what makes "one wrist movement = one
 * stroke" true regardless of how the velocity smoothing decays afterwards.
 */
export function shouldArm(wasArmed: boolean, camVy: number): boolean {
  const speed = Math.abs(camVy);
  return wasArmed ? speed > SWEEP_TRIGGER_VY_OFF : speed >= SWEEP_TRIGGER_VY;
}

/**
 * Start a stroke if this movement qualifies as one.
 *
 * Returns the new state, or the current one to leave it alone. `lastT` is when
 * the previous stroke started (or -Infinity), used for the refractory.
 */
export function beginSweep(
  current: SweepState | null,
  dir: -1 | 1,
  t: number,
  camVy: number,
  lastT: number,
): SweepState | null {
  if (current) return current;                        // one stroke at a time
  if (Math.abs(camVy) < SWEEP_TRIGGER_VY) return null; // not a flick
  if (t - lastT < SWEEP_REFRACTORY_MS) return null;    // still refractory
  return { dir, t0: t, emittedEnd: false };
}
