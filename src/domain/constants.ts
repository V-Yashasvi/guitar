/**
 * Every tunable number in the instrument, in one file (PLAN_V2 §16.1).
 * If something feels wrong, the tuning guide in §16.2 says which value to change.
 */

/**
 * Standard tuning, low E first. Derive notes from this rather than hardcoding
 * note names, so an alternate tuning later is a one-line change.
 * E2 = 40, A2 = 45, D3 = 50, G3 = 55, B3 = 59, E4 = 64.
 */
export const OPEN_STRING_MIDI: readonly number[] = [40, 45, 50, 55, 59, 64];

/** Human labels for the six lines, low E first. */
export const STRING_NAMES: readonly string[] = ["E", "A", "D", "G", "B", "e"];

/** Full names used in tooltips / the debug view. */
export const STRING_LONG_NAMES: readonly string[] = [
  "low E",
  "A",
  "D",
  "G",
  "B",
  "high E",
];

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
  /** Random detune jitter (cents, peak-to-peak) so repeats don't sound robotic. */
  detuneCents: number;
}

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
  detuneCents: 6,
};

/* ----------------------------------------------------------------- input --- */

export interface InputConfig {
  /**
   * Which gesture disarms the pointer (PLAN_V2 §5.4).
   * "pinch" (default): thumb+index = "holding the pick" — armed for BOTH
   * directions (stroke direction comes from the crossing itself); open the
   * hand to wind up silently. One STATIC pose while playing.
   * "shapeDirection": hand SHAPE selects the stroke — open palm plays moving
   * DOWN (downstroke), fist plays moving UP (upstroke); mismatches and a
   * still hand are silent. Requires a shape TOGGLE twice per strum cycle,
   * which webcam latency cannot track at tempo — kept as an option.
   */
  gate:
    | "always"
    | "mouseButton"
    | "fistOpen"
    | "shapeDirection"
    | "pinch"
    | "depthAndMargins";
  /** |z| inside this band counts as "on the playing plane". */
  depthBand: number;
  /** Arm below this |z|, disarm above the higher one (hysteresis). */
  armAt: number;
  disarmAt: number;
}

export const INPUT_DEFAULTS: InputConfig = {
  // pinch = "hold the pick": thumb+index together arms BOTH directions —
  // stroke direction comes from the crossing, so the hand holds ONE static
  // shape while playing. Open the hand = lift the pick = silent wind-up.
  // (shapeDirection needed a shape toggle twice per cycle: ~60-120ms webcam
  // latency at 30fps drops strokes at tempo — play-test rejected it.)
  gate: "pinch",
  depthBand: 0.35,
  armAt: 0.3,
  disarmAt: 0.4,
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
  onLoadProgress?: (progress: number) => void;
}

export const AUDIO_DEFAULTS: Omit<AudioConfig, "onLoadProgress"> = {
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
  /** Radius below which the pointer is parked (selection frozen). */
  deadZone: number;
}

export const RING_DEFAULTS: RingConfig = {
  dwellMs: 240,
  deadZone: 0.11,
};

/** Key presets: the 7 diatonic triads of each major key, I..vii°.
 * vii° has no diminished shape in the library yet, so the presets carry the
 * plain root there (M1 plays major/minor only); the 7th segment still shows
 * both lanes of that root. Dim support is an M-line item, not an M1 blocker. */
export const RING_KEY_PRESETS: Readonly<Record<string, readonly string[]>> = {
  C: ["C", "Dm", "Em", "F", "G", "Am", "B"],
  G: ["G", "Am", "Bm", "C", "D", "Em", "F#"],
  D: ["D", "Em", "F#m", "G", "A", "Bm", "C#"],
  A: ["A", "Bm", "C#m", "D", "E", "F#m", "G#"],
  E: ["E", "F#m", "G#m", "A", "B", "C#m", "D#"],
  F: ["F", "Gm", "Am", "A#", "C", "Dm", "E"],
  "A#": ["A#", "Cm", "Dm", "D#", "F", "Gm", "A"],
};

/** Chromatic roots in semitone order C..B — displayed in fifths order (§6.3). */
export const CHROMATIC_ROOTS: readonly string[] = [
  "C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B",
];

/** Display order for the 12 chromatic roots: circle of fifths from C. */
export const CHROMATIC_FIFTHS_ORDER: readonly number[] = [0, 7, 2, 9, 4, 11, 6, 1, 8, 3, 10, 5];
