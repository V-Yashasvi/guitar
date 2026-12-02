/**
 * Instrument test: pointer sweeps produce plucks and scheduled notes.
 * Uses a fake audio engine (no AudioContext) to assert the wiring:
 * fast sweep = 6 notes in order, single descent = 1 note.
 */
import { describe, expect, it, vi } from "vitest";
import { getChordOrOpen, requireChord } from "../domain/chords/chordData";
import { midiFor } from "../domain/chords/voicing";
import { useAppStore } from "../store/useAppStore";
import type { PluckEvent, Pointer, StringPanelLayout } from "../domain/types";
import { Instrument } from "./instrument";

function layout(): StringPanelLayout {
  return {
    lineY: [0.2, 0.3, 0.4, 0.5, 0.6, 0.7],
    xMin: 0.0, xMax: 1.0, ySlack: 0.05,
  };
}

function pointer(y: number, t: number): Pointer {
  return {
    id: "mouse", x: 0.5, y, vx: 0, vy: 0, z: 0,
    armed: true, confidence: 1, tMono: t,
  };
}

function fakeAudio() {
  const calls: { midi: (number | null)[] }[] = [];
  return {
    calls,
    scheduleStroke(
      plucks: readonly PluckEvent[],
      resolveMidi: (s: number) => number | null,
    ) {
      calls.push({ midi: plucks.map((p) => resolveMidi(p.stringIndex)) });
      return [];
    },
  };
}

describe("Instrument", () => {
  it("a full sweep schedules all six Em notes low-E first", () => {
    // Set the chord EXPLICITLY rather than relying on the store default: the app
    // now starts with nothing selected, so a test named after Em that leaned on
    // "Em happens to be the default" would silently start testing open strings.
    useAppStore.getState().setChord("Em");
    const audio = fakeAudio();
    const inst = new Instrument(
      audio as unknown as ConstructorParameters<typeof Instrument>[0],
      layout,
    );
    inst.feed(pointer(0.1, 0));
    inst.feed(pointer(0.8, 33));
    inst.idleFlush(500);

    const midis = audio.calls.flatMap((c) => c.midi);
    expect(midis).toHaveLength(6);
    const em = requireChord("Em");
    expect(midis).toEqual([0, 1, 2, 3, 4, 5].map((s) => midiFor(em, s)));
    // Low E open first, high E open last: a real downstroke.
    expect(midis[0]).toBe(40);
    expect(midis[5]).toBe(64);
  });

  it("with NO chord selected a sweep sounds open strings", () => {
    // The starting state must still be playable: nothing fretted means open
    // strings, not silence. A silent strum here would read as a broken app.
    useAppStore.getState().setChord(null);
    const audio = fakeAudio();
    const inst = new Instrument(
      audio as unknown as ConstructorParameters<typeof Instrument>[0],
      layout,
    );
    inst.feed(pointer(0.1, 0));
    inst.feed(pointer(0.8, 33));
    inst.idleFlush(500);

    const midis = audio.calls.flatMap((c) => c.midi);
    expect(midis).toHaveLength(6);
    const open = getChordOrOpen(null);
    expect(midis).toEqual([0, 1, 2, 3, 4, 5].map((s) => midiFor(open, s)));
    // Open strings: E A D G B e in a row, no fretted second.
    expect(midis).toEqual([40, 45, 50, 55, 59, 64]);
  });

  it("a slow descent onto one line schedules exactly one note", () => {
    const audio = fakeAudio();
    const schedule = vi.spyOn(audio, "scheduleStroke");
    const inst = new Instrument(
      audio as unknown as ConstructorParameters<typeof Instrument>[0],
      layout,
    );
    inst.feed(pointer(0.33, 0));
    inst.feed(pointer(0.36, 33));
    inst.feed(pointer(0.44, 66));
    inst.idleFlush(500);
    expect(schedule).toHaveBeenCalledTimes(1);
    expect(audio.calls[0]!.midi).toHaveLength(1);
  });
});
