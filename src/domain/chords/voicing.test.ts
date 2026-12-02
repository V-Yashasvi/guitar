import { describe, expect, it } from "vitest";
import { OPEN_STRING_MIDI } from "../constants";
import { getChord, requireChord } from "./chordData";
import {
  fretOf,
  isMuted,
  midiFor,
  noteNameFor,
  shapeToString,
  soundingStrings,
} from "./voicing";

describe("chordData + voicing", () => {
  it("derives MIDI from open strings plus frets", () => {
    const em = requireChord("Em");
    expect(shapeToString(em)).toBe("0-2-2-0-0-0");
    // Low E open = 40, A string fret 2 = 45 + 2 = 47.
    expect(midiFor(em, 0)).toBe(OPEN_STRING_MIDI[0]);
    expect(midiFor(em, 1)).toBe(47);
  });

  it("muted strings produce null", () => {
    const c = requireChord("C");
    expect(isMuted(c, 0)).toBe(true);
    expect(midiFor(c, 0)).toBeNull();
    expect(noteNameFor(c, 0)).toBeNull();
    expect(fretOf(c, 1)).toBe(3);
  });

  it("labels strings with real note names", () => {
    const em = requireChord("Em");
    // Low E open = E2.
    expect(noteNameFor(em, 0)).toBe("E2");
    expect(soundingStrings(em)).toEqual([0, 1, 2, 3, 4, 5]);
    expect(soundingStrings(requireChord("D"))).toEqual([2, 3, 4, 5]);
  });

  it("looks up chords by id and throws on unknown ids", () => {
    expect(getChord("G")?.name).toBe("G major");
    expect(getChord("Nope")).toBeUndefined();
    expect(() => requireChord("Nope")).toThrow();
  });
});
