/**
 * Turning a chord shape into sound and into on-screen labels.
 *
 * `stringIndex` 0 = low E. Notes are DERIVED from OPEN_STRING_MIDI rather than
 * hardcoded, so retuning later is a one-line change.
 */

import { OPEN_STRING_MIDI, STRING_COUNT } from "../constants";
import { midiToNoteName } from "../math";
import type { ChordShape } from "../types";

/** The fret to hold on a string, or null when the string is muted. */
export function fretOf(shape: ChordShape, stringIndex: number): number | null {
  const value = shape.strings[stringIndex];
  if (value === undefined || value === "x") return null;
  return value;
}

export function isMuted(shape: ChordShape, stringIndex: number): boolean {
  return fretOf(shape, stringIndex) === null;
}

/** MIDI note that sounds for this string, or null when muted. */
export function midiFor(shape: ChordShape, stringIndex: number): number | null {
  const fret = fretOf(shape, stringIndex);
  if (fret === null) return null;
  const open = OPEN_STRING_MIDI[stringIndex];
  if (open === undefined) return null;
  return open + fret;
}

/** e.g. "E3" — used for the per-string labels on the panel. */
export function noteNameFor(shape: ChordShape, stringIndex: number): string | null {
  const midi = midiFor(shape, stringIndex);
  return midi === null ? null : midiToNoteName(midi);
}

/** Every string index that actually sounds in this shape. */
export function soundingStrings(shape: ChordShape): number[] {
  const out: number[] = [];
  for (let i = 0; i < STRING_COUNT; i++) {
    if (!isMuted(shape, i)) out.push(i);
  }
  return out;
}

/** The shape written the way guitarists write it, e.g. "x-3-2-0-1-0". */
export function shapeToString(shape: ChordShape): string {
  return shape.strings.join("-");
}

/**
 * Fingering diagram as digits, e.g. "x32010". Empty string when the library
 * does not carry fingering data for this shape.
 */
export function fingeringDigits(shape: ChordShape): string {
  if (!shape.fingers) return "";
  return shape.fingers
    .map((f, i) => (isMuted(shape, i) ? "x" : String(f)))
    .join("");
}
