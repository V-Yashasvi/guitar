/**
 * Hand gate: when may a tracked hand make sound? (PLAN_V2 §5.4)
 *
 * The mouse is always armed. A hand in mid-air is not: reaching for water
 * must not strum. Gates, escalating strictness:
 *  - shapeDirection (default): hand SHAPE selects the stroke. Open palm
 *    plays while moving DOWN (downstroke); fist plays while moving UP
 *    (upstroke); a mismatched shape+direction, or a parked hand, is silent
 *    repositioning. You can curl into a fist WHILE travelling back up —
 *    the upstroke fires the moment the shape registers. No waiting.
 *  - fistOpen: open hand plays any direction; fist is always silent.
 *  - pinch / depthAndMargins / always / mouseButton.
 */
import { GATE_VY_MIN, type InputConfig } from "../domain/constants";

export interface GateSample {
  /** Depth proxy |z|: 0 = on the playing plane. */
  z: number;
  /** Normalized position: margins near the frame edge disarm. */
  x: number;
  y: number;
  /** Smoothed vertical speed, screen units/s, POSITIVE = downward. */
  vy: number;
  /** Gesture flags from landmark analysis. */
  fist: boolean;
  pinch: boolean;
  /** Model confidence 0..1. */
  confidence: number;
  /** Mouse button held (only used by the mouseButton gate). */
  mouseDown?: boolean;
}

export interface GateState {
  armed: boolean;
}

export function createGate(armed = true): GateState {
  return { armed };
}

/** Fraction of the frame edge that counts as "margin" (disarmed). */
export const GATE_MARGIN = 0.06;
/** Minimum model confidence to stay armed. */
export const GATE_MIN_CONFIDENCE = 0.4;

export function updateGate(
  state: GateState,
  s: GateSample,
  cfg: InputConfig,
): boolean {
  switch (cfg.gate) {
    case "always":
      state.armed = true;
      return true;
    case "mouseButton":
      state.armed = s.mouseDown === true;
      return state.armed;
    case "fistOpen":
      // Open hand plays; making a fist moves silently.
      state.armed = !s.fist && s.confidence >= GATE_MIN_CONFIDENCE;
      return state.armed;
    case "shapeDirection": {
      // Shape selects the stroke: open = downstroke, fist = upstroke.
      // The parked hand (|vy| below threshold) is silent — no drift plucks.
      if (s.confidence < GATE_MIN_CONFIDENCE) {
        state.armed = false;
        return false;
      }
      const travelling = Math.abs(s.vy) >= GATE_VY_MIN;
      state.armed =
        travelling &&
        (s.fist ? s.vy < 0 : s.vy > 0);
      return state.armed;
    }
    case "pinch":
      state.armed = s.pinch && s.confidence >= GATE_MIN_CONFIDENCE;
      return state.armed;
    case "depthAndMargins": {
      const inMargin =
        s.x < GATE_MARGIN || s.x > 1 - GATE_MARGIN ||
        s.y < GATE_MARGIN || s.y > 1 - GATE_MARGIN;
      if (inMargin || s.confidence < GATE_MIN_CONFIDENCE) {
        state.armed = false;
        return false;
      }
      // Hysteresis on depth: arm entering the band, disarm leaving it.
      if (!state.armed && Math.abs(s.z) <= cfg.armAt) state.armed = true;
      else if (state.armed && Math.abs(s.z) >= cfg.disarmAt) state.armed = false;
      return state.armed;
    }
  }
}
