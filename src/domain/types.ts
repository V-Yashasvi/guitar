/**
 * The vocabulary of the whole app.
 *
 * Everything in `domain/` is PURE: no DOM, no AudioContext, no camera, no React.
 * That is what makes the instrument's logic testable in milliseconds with plain
 * numbers, and what lets the panels be driven by a mouse, a finger, or a hand
 * without knowing the difference.
 */

/* ------------------------------------------------------------------ input --- */

export type PointerSource = "mouse" | "touch" | "pen" | "hand-left" | "hand-right";

/**
 * A single pointing device, in **normalized screen space**.
 * All input adapters (mouse, touch, hand tracking) produce this, and nothing
 * downstream may know which one it came from.
 */
export interface Pointer {
  id: PointerSource;
  /** 0 = left edge of the viewport, 1 = right edge. */
  x: number;
  /** 0 = top edge, 1 = bottom edge. */
  y: number;
  /** Horizontal speed in screen-units per second (smoothed). */
  vx: number;
  /** Vertical speed in screen-units per second (smoothed). Positive = downward. */
  vy: number;
  /** 0 = on the calibrated playing plane, >0 = further from the camera. */
  z: number;
  /** Gate state: false means "move freely, do not play". */
  armed: boolean;
  /** 1 for mouse/touch; tracking confidence for hands. */
  confidence: number;
  /** Monotonic timestamp in ms (`performance.now()` domain). */
  tMono: number;
  /**
   * Set on the FIRST sample of a synthesized strum stroke ("sweepStrum" gate).
   *
   * The panel remembers which side of each line the pointer was last on, so a
   * stroke that begins by jumping to one end of the string stack would
   * otherwise be read as a burst of crossings from wherever the hand happened
   * to be. This tells the panel to forget that history and re-seed from this
   * sample, so the stroke sounds exactly the strings the sweep crosses — no
   * more, no fewer.
   */
  strokeStart?: boolean;
  /**
   * True while the pick is a SYNTHESIZED strum sweep ("sweepStrum" gate).
   *
   * Distinct from `strokeStart`, which is true only on a stroke's FIRST sample.
   * This stays true for the whole stroke, so the UI can tell "the instrument is
   * playing a generated sweep here, not tracking my hand" — which is what keeps
   * the drawn aim marker on the pick instead of on the hand.
   */
  sweeping?: boolean;
}

/* ------------------------------------------------------------- string panel --- */

export type CrossingDirection = "down" | "up";

/** One string being crossed by the pointer: exactly one pluck. */
export interface PluckEvent {
  /** 0 = low E, 5 = high E (see OPEN_STRING_MIDI in constants.ts). */
  stringIndex: number;
  /** Interpolated crossing time, ms in the `performance.now()` domain. */
  tCross: number;
  /** Distance travelled across the line per ms (normalized units/ms). */
  speed: number;
  /** Screen-space travel direction of the pointer at the crossing. */
  crossingDirection: CrossingDirection;
}

/**
 * Per-string Schmitt-trigger state. Kept as plain mutable data so the detector
 * stays allocation-free on the hot path.
 */
export interface StringState {
  /** Last confidently confirmed side of the line: -1 above, +1 below. */
  side: -1 | 1;
  /** Last sample that was outside the dead band. */
  lastOutsideY: number;
  lastOutsideT: number;
  /** Timestamp of the last emitted pluck, for the refractory period. */
  lastPluckT: number;
}

export interface PanelState {
  /** Index 0 = low E. Always the same six strings, never reordered. */
  strings: StringState[];
  /** Previous pointer position, or null before the first sample. */
  prev: { x: number; y: number; t: number } | null;
}

/** The six string lines as normalized screen coordinates. */
export interface StringPanelLayout {
  /** y of each string line, index 0 = low E. */
  lineY: number[];
  /** Horizontal bounds of the panel; a crossing outside these does not play. */
  xMin: number;
  xMax: number;
  /** Extra vertical slack so a strum may start/end slightly outside the lines. */
  ySlack: number;
}

/* ----------------------------------------------------------------- strokes --- */

/** Plucks that belong to one physical sweep, used for audio and the UI trail. */
export interface Stroke {
  /** Earliest pluck time in the stroke, ms. */
  startT: number;
  /** Latest pluck time in the stroke, ms. */
  endT: number;
  /** Derives from string order, not from hand direction. */
  direction: CrossingDirection;
  plucks: PluckEvent[];
  /** How many strings were crossed. 1 = a single-note pluck, not a strum. */
  stringSpan: number;
  /** Fastest crossing in the stroke — drives stroke loudness. */
  peakSpeed: number;
  /** Highest MIDI velocity among the plucks. */
  velocity: number;
}

/* ------------------------------------------------------------------ chords --- */

/** A fret number, or "x" for a muted string. */
export type StringStateValue = number | "x";

/** Index 0 = low E (6th string), index 5 = high E (1st string). */
export type ChordStrings = [StringStateValue, StringStateValue, StringStateValue, StringStateValue, StringStateValue, StringStateValue];

export interface ChordShape {
  /** Display id, e.g. "Em". */
  id: string;
  /** Long name, e.g. "E minor". */
  name: string;
  /** Frets low E -> high E. */
  strings: ChordStrings;
  /** Optional fingering: 1 = index ... 4 = pinky, 0 = open/none. */
  fingers?: number[];
  /** 1 = beginner. Used to sort and filter the UI. */
  difficulty: 1 | 2 | 3;
}

/** Which chord each (segment, lane) of the ring holds. lane 0 = outer (major). */
export interface RingSlot {
  segment: number;
  lane: 0 | 1;
  chordId: string;
}

/* -------------------------------------------------------------------- ring --- */

/** Ring slot layout supported by the chord ring domain helpers. */
export type RingMode = "key" | "chromatic";

/** Major = outer lane (0), minor = inner lane (1). Rotation-invariant. */
export type RingLane = 0 | 1;

/** Geometry of the ring in normalized panel coordinates (0..1). */
export interface RingGeometry {
  /** Center of the dial. */
  cx: number;
  cy: number;
  /** Outer edge of the major lane (normalized units of panel height). */
  rOuter: number;
  /** Boundary between major and minor lanes. */
  rMid: number;
  /** Inner edge of the minor lane. */
  rInner: number;
  /** Radius below which the pointer is in the dead-zone hub. */
  rDead: number;
  /** Number of segments (7 or 12). */
  segments: number;
  /** Clockwise rotation of segment 0's boundary from 12 o'clock, radians. */
  rotation: number;
  /**
   * Panel width / height.
   *
   * The radii above are in units of panel HEIGHT (the ring is drawn with
   * `unit = h`), but a pointer's x arrives normalized by panel WIDTH. Without
   * this factor, dx and dy are in different units and the radius is wrong: on a
   * wide panel the ring's left/right edges compute too small an r, fall below
   * rInner, and become unselectable. Defaults to 1 (square panel).
   */
  aspect: number;
}

/** A committed or candidate ring selection. */
export interface RingSelection {
  segment: number;
  lane: RingLane;
  chordId: string;
}
