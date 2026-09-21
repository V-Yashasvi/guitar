/**
 * String panel: crossing detection (PLAN_V2 §7.3).
 *
 * The model, in one sentence: **the pointer is a pick — every string line it
 * crosses is plucked, at the moment of crossing, at the speed of that crossing.**
 * A fast sweep through six lines is therefore a downstroke; a single crossing is
 * a single note. There is no separate strum detector, and no tunable "strum
 * spread" constant: real spacing falls out of the crossings themselves.
 *
 * The important part: we test the SEGMENT between the previous and the current
 * sample against every line, instead of asking "which zone is the pointer in
 * now?". At 30fps a whole-panel sweep gives only ~3 samples, so zone-based
 * detection would drop strings and clump every note onto frame boundaries.
 *
 * Pure module: no DOM, no audio, no React. Testable with plain numbers.
 */

import { STRING_COUNT } from "../constants";
import type { StringPanelConfig } from "../constants";
import { clamp, mapRange } from "../math";
import type {
  PanelState,
  PluckEvent,
  StringPanelLayout,
  StringState,
} from "../types";

/* ------------------------------------------------------------- construction --- */

export function createPanelState(): PanelState {
  return { strings: [], prev: null };
}

function seedString(y: number, t: number, yLine: number): StringState {
  const d = y - yLine;
  return {
    // Exactly on the line counts as "above"; the first real movement resolves it.
    side: d > 0 ? 1 : -1,
    lastOutsideY: y,
    lastOutsideT: t,
    lastPluckT: Number.NEGATIVE_INFINITY,
  };
}

/* -------------------------------------------------------------- the detector --- */

/**
 * Feed one pointer sample to one string. Returns a pluck if the pointer crossed
 * that string's line since the previous sample.
 *
 * @param enabled false when the pointer is disarmed or outside the panel. State
 *   still advances (so nothing sounds retroactively on re-entry), but no event
 *   is emitted.
 */
export function updateString(
  st: StringState,
  yLine: number,
  y: number,
  t: number,
  enabled: boolean,
  stringIndex: number,
  cfg: StringPanelConfig,
): PluckEvent | null {
  const d = y - yLine;

  // Inside the dead band we are undecided: hold the previous side. This is the
  // Schmitt trigger that stops jitter on a line from machine-gunning plucks.
  if (Math.abs(d) <= cfg.deadBand) return null;

  const side: -1 | 1 = d > 0 ? 1 : -1;

  if (side === st.side) {
    st.lastOutsideY = y;
    st.lastOutsideT = t;
    return null;
  }

  // The pointer has emerged on the far side, so a crossing really happened.
  const y0 = st.lastOutsideY;
  const t0 = st.lastOutsideT;
  const a = Math.abs(y0 - yLine);
  const b = Math.abs(y - yLine);
  const dt = Math.max(t - t0, 1e-6);

  // Interpolate WHEN it crossed. Without this, every note lands on a frame
  // boundary and a fast strum collapses into a single clump.
  const frac = a / (a + b || 1);
  const tCross = t0 + (t - t0) * frac;
  const speed = (a + b) / dt;

  const debounced = t - st.lastPluckT < cfg.refractoryMs;

  st.side = side;
  st.lastOutsideY = y;
  st.lastOutsideT = t;

  if (!enabled || debounced) return null;

  st.lastPluckT = t;
  return {
    stringIndex,
    tCross,
    speed,
    // Screen-space travel direction at the crossing. The musical up/downstroke
    // direction is derived later from string ORDER (see strokeGrouper.ts), so
    // this stays correct regardless of the panel's display order.
    crossingDirection: side === 1 ? "down" : "up",
  };
}

/* ----------------------------------------------------------------- the panel --- */

export interface PanelSample {
  x: number;
  y: number;
  /** Monotonic ms, in the `performance.now()` domain. */
  t: number;
  armed: boolean;
}

/** True when x lies within the panel's horizontal bounds. */
export function isOverPanel(x: number, layout: StringPanelLayout): boolean {
  return x >= layout.xMin && x <= layout.xMax;
}

/**
 * Feed one sample to the whole panel.
 *
 * The gate is horizontal: if the pick is moving vertically anywhere within the
 * panel's x range, it is playing. The start and end of a strum therefore fall
 * naturally outside the string stack without needing extra margins.
 */
export function updatePanel(
  state: PanelState,
  sample: PanelSample,
  layout: StringPanelLayout,
  cfg: StringPanelConfig,
): PluckEvent[] {
  const count = Math.min(layout.lineY.length, STRING_COUNT);
  if (count === 0) return [];

  // First sample of a session: learn which side of each line we start on.
  if (state.prev === null) {
    state.strings = [];
    for (let i = 0; i < count; i++) {
      const yLine = layout.lineY[i];
      if (yLine === undefined) continue;
      state.strings[i] = seedString(sample.y, sample.t, yLine);
    }
    state.prev = { x: sample.x, y: sample.y, t: sample.t };
    return [];
  }

  const prev = state.prev;
  // Both endpoints must be over the panel, so sliding in from the chord ring can
  // never trigger a strum.
  const enabled = sample.armed && isOverPanel(sample.x, layout) && isOverPanel(prev.x, layout);

  const plucks: PluckEvent[] = [];
  for (let i = 0; i < count; i++) {
    const st = state.strings[i];
    const yLine = layout.lineY[i];
    if (st === undefined || yLine === undefined) continue;
    const pluck = updateString(st, yLine, sample.y, sample.t, enabled, i, cfg);
    if (pluck) plucks.push(pluck);
  }

  state.prev = { x: sample.x, y: sample.y, t: sample.t };

  // One sample gap can cross several lines; order them by when they happened.
  if (plucks.length > 1) plucks.sort((p, q) => p.tCross - q.tCross);
  return plucks;
}

/** Forgets the previous sample. Call when a pointer is lost or arming changes. */
export function resetPanel(state: PanelState): void {
  state.prev = null;
  state.strings = [];
}


/** Crossing speed (normalized units/ms) -> MIDI velocity. */
export function velocityFromSpeed(speed: number, cfg: StringPanelConfig): number {
  const raw = mapRange(speed, cfg.speedFloor, cfg.speedCeil, cfg.velocityFloor, cfg.velocityCeiling);
  return Math.round(clamp(raw, cfg.velocityFloor, cfg.velocityCeiling));
}
