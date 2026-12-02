/** Instrument tuning values and defaults. */

/**
 * Standard tuning, low E first. Derive notes from this rather than hardcoding
 * note names, so an alternate tuning later is a one-line change.
 * E2 = 40, A2 = 45, D3 = 50, G3 = 55, B3 = 59, E4 = 64.
 */
export const OPEN_STRING_MIDI: readonly number[] = [40, 45, 50, 55, 59, 64];

/** Human labels for the six lines, low E first. */
export const STRING_NAMES: readonly string[] = ["E", "A", "D", "G", "B", "e"];

export const STRING_COUNT = 6;

/* --------------------------------------------------------- string panel --- */

export interface StringPanelConfig {
  /**
   * Half-height of the dead band around each line, in normalized screen units.
   * Bigger = fewer jitter plucks, but small deliberate movements get missed.
   * 0.004 is ~3px on an 800px-tall window.
   */
  deadBand: number;
  /** Minimum gap between plucks of the SAME string, ms. */
  refractoryMs: number;
  /** Plucks closer than this (and continuing in one direction) are one stroke. */
  strokeWindowMs: number;
  /** Speed (normalized units/ms) that maps to the velocity floor. */
  speedFloor: number;
  /** Speed that maps to the velocity ceiling. */
  speedCeil: number;
  velocityFloor: number;
  velocityCeiling: number;
}

/**
 * Vertical extent of the string stack in panel-normalized coordinates.
 *
 * SINGLE SOURCE OF TRUTH: `StringPanel.layoutForRect` places the lines from
 * STRING_SPAN_Y_MIN to STRING_SPAN_Y_MAX, and the hand adapter's synthesized
 * strum sweep brackets these with margin. The sweep MUST start and end wider
 * than the outermost line, or it cannot cross them and the stroke drops
 * strings — so if you change the layout, change these, not one and not the other.
 */
export const STRING_SPAN_Y_MIN = 0.12;
export const STRING_SPAN_Y_MAX = 0.88;

export const STRING_PANEL_DEFAULTS: StringPanelConfig = {
  deadBand: 0.004,
  refractoryMs: 55,
  strokeWindowMs: 140,
  // A full-panel sweep (~0.75 of the screen height) in 500ms is ~0.0015/ms;
  // a fast flick in 80ms is ~0.009/ms. Map between those.
  speedFloor: 0.0006,
  speedCeil: 0.0075,
  velocityFloor: 40,
  velocityCeiling: 127,
};

/* ----------------------------------------------------------------- input --- */

export interface InputConfig {
  /**
   * Which gesture disarms the pointer.
   *
   * "sweepStrum": the hand SHAPE and the direction of TRAVEL must both
   * agree, and the stroke is then COMPLETE:
   *
   *                travelling DOWN   travelling UP
   *     open hand   strum, all six   silent
   *     fist        silent           strum, all six
   *
   * Anything else — a mismatch, or a half-curled hand — is silent. So a
   * down-and-up strum is an open hand sweeping down, then the hand CLOSING to a
   * fist for the return sweep up; bringing the open hand back up plays nothing.
   * The stroke is generated rather than traced from the hand, so it always
   * sounds all six strings no matter how small the wrist movement was.
   *
   * "fingerStrum": POSE selects the stroke, as a real strummer holds
   * it. A closed fist with ONLY the index extended is a DOWNstroke and the
   * pick rides the index; a closed fist with ONLY the thumb extended is an
   * UPstroke and the pick rides the thumb. Any other hand shape is silent, so
   * a relaxed open palm can never play. No pinch to hold, and the two fingers
   * never cross over.
   *
   * "pinch": thumb+index = "holding the pick" — armed for BOTH
   * directions (stroke direction comes from the crossing itself); open the
   * hand to wind up silently. One STATIC pose while playing.
   * "shapeDirection" (default): an open hand moving down plays a downstroke;
   * a fist moving up plays an upstroke. Mismatches and a still hand are silent.
   */
  gate:
    | "always"
    | "mouseButton"
    | "fistOpen"
    | "shapeDirection"
    | "pinch"
    | "fingerStrum"
    | "sweepStrum"
    | "depthAndMargins";
  /** |z| inside this band counts as "on the playing plane". */
  depthBand: number;
  /** Arm below this |z|, disarm above the higher one (hysteresis). */
  armAt: number;
  disarmAt: number;
  /** Pinch-gate hysteresis thresholds. */
  pinchOn?: number;
  pinchOff?: number;
}

export const INPUT_DEFAULTS: InputConfig = {
  // Open hand moving down plays a downstroke; fist moving up plays an upstroke.
  gate: "shapeDirection",
  depthBand: 0.35,
  armAt: 0.3,
  disarmAt: 0.4,
  pinchOn: 0.18,
  pinchOff: 0.26,
};

/**
 * Minimum smoothed vertical speed (normalized screen units / second) for a
 * gate to consider the hand "travelling". Below this the pick is parked
 * (silent), which also stops slow drift from re-triggering a string.
 * A medium strum is ~0.5–1.5/s; slow drift is ~0.05/s.
 */
export const GATE_VY_MIN = 0.12;

/* ----------------------------------------------------------------- audio --- */

export interface AudioConfig {
  latencyHint: AudioContextLatencyCategory;
  /** Seconds of headroom before the first scheduled note. */
  lookaheadSec: number;
  masterGain: number;
  instrument: string;
  kit: string;
}

export const AUDIO_DEFAULTS: AudioConfig = {
  latencyHint: "interactive",
  lookaheadSec: 0.02,
  masterGain: 0.8,
  instrument: "acoustic_guitar_steel",
  kit: "MusyngKite",
};

/* -------------------------------------------------------------------- ring --- */

export interface RingConfig {
  /** Hover time (ms) before a pointed chord latches. */
  dwellMs: number;
  /**
   * Radius of the unselectable hub at the ring's centre, in height-normalized
   * units.
   *
   * Deliberately tiny, and NOT a rest area. It exists only because the segment
   * angle comes from atan2, which is ill-conditioned at r = 0 and would flicker
   * between segments if a hand rested exactly on the centre. It was 0.11, which
   * combined with a hardcoded rInner of 0.14 made the middle 39% of the dial
   * unselectable — very noticeable once the ring mapped the fingertip 1:1, as
   * "I point at the middle of the ring and nothing happens". Keep this small; the
   * selectable band should start just outside the hub.
   */
  deadZone: number;
}

export const RING_DEFAULTS: RingConfig = {
  dwellMs: 240,
  deadZone: 0.05,
};

/** Seven diatonic chord roots for each supported major key. */
export const RING_KEY_PRESETS: Readonly<Record<string, readonly string[]>> = {
  C: ["C", "Dm", "Em", "F", "G", "Am", "B"],
  G: ["G", "Am", "Bm", "C", "D", "Em", "F#"],
  D: ["D", "Em", "F#m", "G", "A", "Bm", "C#"],
  A: ["A", "Bm", "C#m", "D", "E", "F#m", "G#"],
  E: ["E", "F#m", "G#m", "A", "B", "C#m", "D#"],
  F: ["F", "Gm", "Am", "A#", "C", "Dm", "E"],
  "A#": ["A#", "Cm", "Dm", "D#", "F", "Gm", "A"],
};

/** Chromatic roots in semitone order C..B. */
export const CHROMATIC_ROOTS: readonly string[] = [
  "C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B",
];

/** Display order for the 12 chromatic roots: circle of fifths from C. */
export const CHROMATIC_FIFTHS_ORDER: readonly number[] = [0, 7, 2, 9, 4, 11, 6, 1, 8, 3, 10, 5];
