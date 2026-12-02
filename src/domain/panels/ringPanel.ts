/**
 * Chord ring geometry + dwell state.
 *
 * The ring is pure geometry: a pointer position resolves to a (segment, lane)
 * candidate deterministically, and holding the candidate still for `dwellMs`
 * latches it as the committed selection.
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

/**
 * Default geometry for a ring centred in its panel.
 *
 * The radii are DERIVED, not hand-picked, so the two lanes can never end up
 * different widths by accident and the hub can never grow back over the band.
 *
 *   rOuter  outermost edge of the major lane
 *   rInner  innermost selectable radius (minor lane starts here)
 *   rMid    the major/minor boundary — the midpoint, so both lanes are equal
 *   rDead   tiny hub, kept only because atan2 is ill-conditioned at r = 0
 *
 * rInner used to be a hardcoded 0.14, which made the middle 39% of the dial
 * unselectable. The ring `gain` had been quietly compensating by pushing pointers
 * outward past that hole; with the gain corrected to 1.0 (so the crosshair sits
 * on the fingertip) the hole became visible as "pointing at the middle of the
 * ring selects nothing". Deriving the radii keeps the selectable band
 * continuous from just outside the hub all the way out.
 */
export function defaultRingGeometry(segments: number): RingGeometry {
  const rOuter = 0.36;
  const rDead = RING_DEFAULTS.deadZone;
  // A thin visual gap so the hub reads as a hub, not as a selectable lane.
  const rInner = rDead + 0.02;
  return {
    cx: 0.5, cy: 0.5,
    rOuter, rMid: (rInner + rOuter) / 2, rInner,
    rDead,
    segments, rotation: 0,
    aspect: 1, // square panel; ChordRing.geometryForRect overrides this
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
  // Radii are height-normalized (the ring is drawn with unit = h) while the
  // pointer's x is width-normalized, so dx must be converted before it is
  // compared against them. Without this the left/right edges of a wide panel
  // compute too small a radius and fall inside rInner -> unselectable.
  const dx = (x - geo.cx) * geo.aspect;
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
  /**
   * Currently committed selection, or null when NOTHING is selected.
   *
   * Null is a legitimate, resting state: the pointer is in the hub and no chord
   * has been pointed at yet. It is not "uninitialised" — the app starts here, so
   * the ring and the pointer always agree about whether a chord is latched.
   */
  committed: RingSelection | null;
  /** Candidate being dwelled on, if any. */
  candidate: { segment: number; lane: RingLane; sinceT: number } | null;
  /** 0..1 progress of the current dwell (for the progress arc). */
  progress: number;
}

export function createRingDwell(initial: RingSelection | null): RingDwellState {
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
  // Already latched: nothing to announce. Handles the "nothing selected yet"
  // case, where a dwell on the slot that happens to sit where the pointer rests
  // must still latch the first time.
  if (state.committed !== null && slot.chordId === state.committed.chordId) {
    state.candidate = null;
    state.progress = 0;
    return null;
  }
  state.committed = slot;
  state.candidate = null;
  state.progress = 0;
  return slot;
}
