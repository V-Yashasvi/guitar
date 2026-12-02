/**
 * App store: the ONLY React state the hot path touches.
 * Per-frame pointers live outside React; the store holds committed musical
 * state (current chord, audio status, last stroke) updated at most ~10Hz.
 */
import { create } from "zustand";
import { DEFAULT_CHORD_ID, requireChord } from "../domain/chords/chordData";
import type { Stroke } from "../domain/types";
import type { AudioStatus } from "../audio/engine";
interface AppState {
  /** The latched chord, or null when nothing is selected (open strings). */
  chordId: string | null;
  audioStatus: AudioStatus;
  lastStroke: Stroke | null;
  setChord: (id: string | null) => void;
  setAudioStatus: (s: AudioStatus) => void;
  pushStroke: (s: Stroke) => void;
}
export const useAppStore = create<AppState>((set) => ({
  chordId: DEFAULT_CHORD_ID,
  audioStatus: "idle",
  lastStroke: null,
  setChord: (id) => {
    // null clears the selection (back to open strings / nothing latched); a
    // real id must exist in the library.
    if (id !== null) requireChord(id);
    set({ chordId: id });
  },
  setAudioStatus: (audioStatus) => set({ audioStatus }),
  pushStroke: (lastStroke) => set({ lastStroke }),
}));
