/**
 * Strumming patterns for M2 practice (PLAN_V2 §13 M2).
 *
 * One char = one 8th-note step; 8 steps = one bar of 4/4.
 *   D = strum down, U = strum up, - = rest (no stroke expected).
 * The metronome clicks quarter steps (every even index), accented at index 0.
 *
 * Extensible by design: arpeggio/fingerpicking patterns (per-string steps)
 * arrive with M5 lead mode — a PatternStep there can widen to include string
 * ids without touching the coach's timing logic.
 */
export type PatternStep = "D" | "U" | "-";

export interface StrumPattern {
  id: string;
  /** Human name shown on the chip. */
  name: string;
  /** 8 steps, one bar. */
  steps: PatternStep[];
}

export const PRACTICE_DEFAULTS = {
  /** Stroke must land within ±toleranceMs of its step time. */
  toleranceMs: 150,
  /** BPM for a first-time player. */
  defaultBpm: 80,
  /** One bar of silent clicks before the pattern starts (8 × 8th = 4 beats). */
  countInSteps: 8,
  /** Allowed BPM range (8th-step scheduler bounds). */
  minBpm: 40,
  maxBpm: 180,
} as const;

export const STRUM_PATTERNS: readonly StrumPattern[] = [
  { id: "downs", name: "All down", steps: "D-D-D-D-".split("") as PatternStep[] },
  { id: "du", name: "D … U", steps: "D---U---".split("") as PatternStep[] },
  { id: "dduu", name: "D D U U", steps: "D-D-U-U-".split("") as PatternStep[] },
  { id: "eighths", name: "Down-Up 8ths", steps: "DUDUDUDU".split("") as PatternStep[] },
  { id: "classic", name: "Classic pop", steps: "D-DU-UDU".split("") as PatternStep[] },
];

export function getPattern(id: string): StrumPattern | undefined {
  return STRUM_PATTERNS.find((p) => p.id === id);
}

/** First pattern is the default; guards against an empty list. */
export const DEFAULT_PATTERN_ID: string =
  STRUM_PATTERNS[0]?.id ?? "downs";

/** Duration of one 8th-note step in ms at a given BPM. */
export function stepDurMs(bpm: number): number {
  return 30000 / Math.max(1, bpm);
}
