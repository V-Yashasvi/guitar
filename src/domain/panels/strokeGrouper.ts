/**
 * Stroke grouping: from plucks to *strokes* (PLAN_V2 §7.4).
 *
 * The string panel emits individual PluckEvents. Rhythm scoring, the visual
 * trail, and loudness all think in strokes, so plucks that belong to one
 * physical sweep are grouped together.
 *
 * Grouping rule: plucks within `strokeWindowMs` whose string indices keep
 * moving in one direction form a stroke. Direction comes from STRING ORDER,
 * not from raw hand motion — so the semantics survive the D-V2-1 layout
 * choice and slightly diagonal sweeps.
 *
 * Pure module: no DOM, no audio, no React.
 */

import { STRING_PANEL_DEFAULTS } from "../constants";
import { clamp, mapRange } from "../math";
import type { CrossingDirection, PluckEvent, Stroke } from "../types";

export interface StrokeGrouperState {
  current: PluckEvent[];
  lastT: number;
  lastDirection: CrossingDirection | null;
}

/** A fresh, empty grouper. */
export function createStrokeGrouper(): StrokeGrouperState {
  return { current: [], lastT: Number.NEGATIVE_INFINITY, lastDirection: null };
}

function directionOf(a: number, b: number): CrossingDirection | null {
  if (b > a) return "down";
  if (b < a) return "up";
  return null;
}

/**
 * Feed one pluck (in time order) to the grouper.
 * Returns a finished Stroke when the pluck starts a new stroke, else null.
 * Call `flushStroke` at the end of input / on timeouts to close the tail.
 */
export function pushPluck(
  state: StrokeGrouperState,
  pluck: PluckEvent,
  strokeWindowMs: number = STRING_PANEL_DEFAULTS.strokeWindowMs,
): Stroke | null {
  if (state.current.length === 0) {
    state.current = [pluck];
    state.lastT = pluck.tCross;
    state.lastDirection = null;
    return null;
  }

  const prev = state.current[state.current.length - 1] as PluckEvent;
  const gap = pluck.tCross - state.lastT;
  const step = directionOf(prev.stringIndex, pluck.stringIndex);

  // A reversal, a repeated string, or a long pause all start a new stroke.
  // (Repeated string: oscillating on one line is fast picking, not a strum.)
  const breaksStroke =
    gap > strokeWindowMs || step === null || (state.lastDirection !== null && step !== state.lastDirection);

  if (breaksStroke) {
    const finished = finishStroke(state.current);
    state.current = [pluck];
    state.lastT = pluck.tCross;
    state.lastDirection = null;
    return finished;
  }

  state.current.push(pluck);
  state.lastT = pluck.tCross;
  state.lastDirection = step;
  return null;
}

/** Close the open stroke, if any. Returns null when there is nothing to close. */
export function flushStroke(state: StrokeGrouperState): Stroke | null {
  if (state.current.length === 0) return null;
  const finished = finishStroke(state.current);
  state.current = [];
  state.lastT = Number.NEGATIVE_INFINITY;
  state.lastDirection = null;
  return finished;
}

function finishStroke(plucks: PluckEvent[]): Stroke {
  const sorted = [...plucks].sort((a, b) => a.tCross - b.tCross);
  const first = sorted[0] as PluckEvent;
  const last = sorted[sorted.length - 1] as PluckEvent;
  const peakSpeed = Math.max(...sorted.map((p) => p.speed));
  const direction = strokeDirection(sorted);

  return {
    startT: first.tCross,
    endT: last.tCross,
    direction,
    plucks: sorted,
    stringSpan: new Set(sorted.map((p) => p.stringIndex)).size,
    peakSpeed,
    velocity: velocityFromPeakSpeed(peakSpeed),
  };
}

/**
 * Direction from string order: low E (index 0) -> high E (index 5) is a
 * downstroke. Falls back to the plucks' own crossing direction for
 * single-string strokes, where there is no ordering information.
 */
function strokeDirection(sorted: PluckEvent[]): CrossingDirection {
  const first = sorted[0] as PluckEvent;
  const last = sorted[sorted.length - 1] as PluckEvent;
  if (last.stringIndex > first.stringIndex) return "down";
  if (last.stringIndex < first.stringIndex) return "up";
  return first.crossingDirection;
}

/** Peak crossing speed -> MIDI velocity, using the shared panel curve. */
export function velocityFromPeakSpeed(speed: number): number {
  const cfg = STRING_PANEL_DEFAULTS;
  const raw = mapRange(speed, cfg.speedFloor, cfg.speedCeil, cfg.velocityFloor, cfg.velocityCeiling);
  return Math.round(clamp(raw, cfg.velocityFloor, cfg.velocityCeiling));
}
