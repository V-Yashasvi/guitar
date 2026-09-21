/**
 * Chord ring geometry + dwell state (PLAN_V2 §6 — M1).
 *
 * The ring is pure geometry: a pointer position resolves to a (segment, lane)
 * candidate deterministically (§6.1), and holding the candidate still for
 * `dwellMs` latches it as the committed selection (§6.4).
 *
 * Angle convention: segment s covers [s*step, (s+1)*step) clockwise from
 * 12 o'clock, so segment 0 is the top-centre wedge — the resting-side default.
 * Lane convention: major = outer lane (0), minor = inner lane (1).
 */
import {
  CHROMATIC_FIFTHS_ORDER,
  CHROMATIC_ROOTS,
  RING_DEFAULTS,
  RING_KEY_PRESETS,
  type RingConfig,
} from "../constants";
import type {
  RingGeometry,
  RingLane,
  RingMode,
  RingSelection,
} from "../types";

/** Which chord each (segment, lane) holds, given mode + key. */
export function ringSlots(mode: RingMode, key: string): RingSelection[] {
  if (mode === "key") {
    const triads = RING_KEY_PRESETS[key] ?? RING_KEY_PRESETS["C"]!;
    return triads.flatMap((diatonic, segment) => {
      // Each segment offers both flavours of its root: outer = major, inner = minor.
      const minor = diatonic.endsWith("m");
      const root = minor ? diatonic.slice(0, -1) : diatonic;
      return [
        { segment, lane: 0 as RingLane, chordId: root },
        { segment, lane: 1 as RingLane, chordId: `${root}m` },
      ];
    });
  }
  // Chromatic: 12 roots in circle-of-fifths display order, each with both lanes.
  return CHROMATIC_FIFTHS_ORDER.flatMap((rootIdx, segment) => {
    const root = CHROMATIC_ROOTS[rootIdx]!;
    return [
      { segment, lane: 0 as RingLane, chordId: root },
      { segment, lane: 1 as RingLane, chordId: `${root}m` },
    ];
  });
}

/** Default geometry for a ring centred in its panel. */
export function defaultRingGeometry(segments: number): RingGeometry {
  return {
    cx: 0.5, cy: 0.5,
    rOuter: 0.46, rMid: 0.32, rInner: 0.18,
    rDead: RING_DEFAULTS.deadZone,
    segments, rotation: 0,
  };
}

/**
 * Resolve a pointer to a (segment, lane) candidate — null when parked in the
 * dead-zone hub, or when the pointer is disarmed, or outside the ring.
 */
export function ringCandidate(
  x: number,
  y: number,
  armed: boolean,
  geo: RingGeometry,
): { segment: number; lane: RingLane } | null {
  if (!armed) return null;
  const dx = x - geo.cx;
  const dy = geo.cy - y; // screen y is down; math angle is up-positive
  const r = Math.hypot(dx, dy);
  if (r < geo.rDead || r > geo.rOuter + 1e-9) return null;
  if (r < geo.rInner) return null; // hub side of the minor lane
  const lane: RingLane = r >= geo.rMid ? 0 : 1;
  // Clockwise-from-12 angle in [0, 2π).
  let angle = Math.atan2(dx, dy) - geo.rotation;
  const TAU = Math.PI * 2;
  angle = ((angle % TAU) + TAU) % TAU;
  // Segment 0 is centred on 12 o'clock: shift by half a step so the boundary
  // sits at the wedge edge, not through the middle of the top wedge.
  const step = TAU / geo.segments;
  const segment = Math.floor((((angle + step / 2) % TAU) + TAU) % TAU / step) % geo.segments;
  return { segment, lane };
}

export interface RingDwellState {
  /** Currently committed selection. */
  committed: RingSelection;
  /** Candidate being dwelled on, if any. */
  candidate: { segment: number; lane: RingLane; sinceT: number } | null;
  /** 0..1 progress of the current dwell (for the progress arc). */
  progress: number;
}

export function createRingDwell(initial: RingSelection): RingDwellState {
  return { committed: initial, candidate: null, progress: 0 };
}

/**
 * Advance dwell by one pointer sample. Returns the newly committed selection
 * when a dwell completes, else null. Moving to a different candidate restarts
 * the timer; parking (null candidate) freezes the committed chord.
 */
export function updateRingDwell(
  state: RingDwellState,
  candidate: { segment: number; lane: RingLane } | null,
  slots: readonly RingSelection[],
  nowT: number,
  cfg: RingConfig = RING_DEFAULTS,
): RingSelection | null {
  if (!candidate) {
    state.candidate = null;
    state.progress = 0;
    return null;
  }
  const same =
    state.candidate !== null &&
    state.candidate.segment === candidate.segment &&
    state.candidate.lane === candidate.lane;
  if (!same) {
    state.candidate = { ...candidate, sinceT: nowT };
    state.progress = 0;
    return null;
  }
  const elapsed = nowT - (state.candidate?.sinceT ?? nowT);
  state.progress = Math.min(1, elapsed / Math.max(cfg.dwellMs, 1));
  if (elapsed < cfg.dwellMs) return null;
  const slot = slots.find(
    (s) => s.segment === candidate.segment && s.lane === candidate.lane,
  );
  if (!slot) return null;
  if (slot.chordId === state.committed.chordId) {
    state.candidate = null;
    state.progress = 0;
    return null;
  }
  state.committed = slot;
  state.candidate = null;
  state.progress = 0;
  return slot;
}
