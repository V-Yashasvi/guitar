/**
 * Chord library — the single source of truth for sound *and* pictures
 * The chord library is the source of truth for selectable chord shapes.
 *
 * String order is ALWAYS low E -> high E (index 0..5), matching
 * OPEN_STRING_MIDI in constants.ts. The on-screen display order is a separate
 * concern and lives in the panel layout.
 *
 * Every voicing here was hand-verified note-by-note: standard tuning,
 * first-position or nearest barre shape. Barre shapes are marked difficulty 3
 * because they are physically harder on a real guitar — even though this
 * instrument does not care, the UI should teach honestly.
 */

import type { ChordShape, ChordStrings } from "../types";

function chord(
  id: string,
  name: string,
  strings: ChordStrings,
  difficulty: ChordShape["difficulty"],
  fingers?: number[],
): ChordShape {
  return fingers ? { id, name, strings, difficulty, fingers } : { id, name, strings, difficulty };
}

/* ------------------------------------------------------------------ majors --- */
//                                             low E  A  D  G  B  e
const MAJORS: ChordShape[] = [
  chord("C", "C major", ["x", 3, 2, 0, 1, 0], 2, [0, 3, 2, 0, 1, 0]),
  chord("C#", "C# major", ["x", 4, 6, 6, 6, 4], 3),
  chord("D", "D major", ["x", "x", 0, 2, 3, 2], 2, [0, 0, 0, 1, 3, 2]),
  chord("D#", "D# major", ["x", 6, 8, 8, 8, 6], 3),
  chord("E", "E major", [0, 2, 2, 1, 0, 0], 2, [0, 2, 3, 1, 0, 0]),
  chord("F", "F major", [1, 3, 3, 2, 1, 1], 3),
  chord("F#", "F# major", [2, 4, 4, 3, 2, 2], 3),
  chord("G", "G major", [3, 2, 0, 0, 0, 3], 2, [2, 1, 0, 0, 0, 3]),
  chord("G#", "G# major", [4, 6, 6, 5, 4, 4], 3),
  chord("A", "A major", ["x", 0, 2, 2, 2, 0], 2, [0, 0, 1, 2, 3, 0]),
  chord("A#", "A# major", ["x", 1, 3, 3, 3, 1], 3),
  chord("B", "B major", ["x", 2, 4, 4, 4, 2], 3),
];

/* ------------------------------------------------------------------ minors --- */
const MINORS: ChordShape[] = [
  chord("Cm", "C minor", ["x", 3, 5, 5, 4, 3], 3),
  chord("C#m", "C# minor", ["x", 4, 6, 6, 5, 4], 3),
  chord("Dm", "D minor", ["x", "x", 0, 2, 3, 1], 2, [0, 0, 0, 2, 3, 1]),
  chord("D#m", "D# minor", ["x", 6, 8, 8, 7, 6], 3),
  chord("Em", "E minor", [0, 2, 2, 0, 0, 0], 1, [0, 2, 3, 0, 0, 0]),
  chord("Fm", "F minor", [1, 3, 3, 1, 1, 1], 3),
  chord("F#m", "F# minor", [2, 4, 4, 2, 2, 2], 3),
  chord("Gm", "G minor", [3, 5, 5, 3, 3, 3], 3),
  chord("G#m", "G# minor", [4, 6, 6, 4, 4, 4], 3),
  chord("Am", "A minor", ["x", 0, 2, 2, 1, 0], 2, [0, 0, 2, 3, 1, 0]),
  chord("A#m", "A# minor", ["x", 1, 3, 3, 2, 1], 3),
  chord("Bm", "B minor", ["x", 2, 4, 4, 3, 2], 3),
];

export const CHORD_LIBRARY: readonly ChordShape[] = [...MAJORS, ...MINORS];

const BY_ID = new Map(CHORD_LIBRARY.map((c) => [c.id, c]));

/**
 * The shape used when NO chord is selected: every string open.
 *
 * This is a real, playable state rather than dead silence. With nothing fretted
 * a guitar sounds its open strings, so "no chord selected" should strum open
 * strings — the player can make a sound immediately instead of wondering why
 * their strum did nothing, and the ring's "nothing latched yet" reading stays
 * musical.
 */
export const OPEN_STRINGS: ChordShape = chord("open", "Open strings", [0, 0, 0, 0, 0, 0], 1);

/**
 * The initial chord is NONE.
 *
 * The app used to start with Em pre-selected, which meant a chord was latched
 * before the player had pointed at anything — the ring appeared to be "on" a
 * chord while the pointer sat in the middle. Starting with nothing selected
 * matches where the pointer actually is.
 */
export const DEFAULT_CHORD_ID: string | null = null;

export function getChord(id: string): ChordShape | undefined {
  return BY_ID.get(id);
}

/** Throws if the id is unknown — chord ids come from our own data, not the user. */
export function requireChord(id: string): ChordShape {
  const found = BY_ID.get(id);
  if (!found) throw new Error(`Unknown chord id: ${id}`);
  return found;
}

/**
 * Resolve the selected chord, falling back to open strings for "none selected".
 *
 * The one place that decides what an unselected chord sounds like, so the panel
 * labels, the audio engine and the UI readout can never disagree about it.
 */
export function getChordOrOpen(id: string | null | undefined): ChordShape {
  if (id == null) return OPEN_STRINGS;
  return BY_ID.get(id) ?? OPEN_STRINGS;
}
