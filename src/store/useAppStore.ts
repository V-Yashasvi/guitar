/**
 * App store: the ONLY React state the hot path touches (PLAN_V2 §12.2).
 * Per-frame pointers live outside React; the store holds committed musical
 * state (current chord, audio status, last stroke) updated at most ~10Hz.
 */
import { create } from "zustand";
import { DEFAULT_CHORD_ID, requireChord } from "../domain/chords/chordData";
import type { Stroke } from "../domain/types";
import type { AudioStatus } from "../audio/engine";
interface AppState {
  chordId: string;
  audioStatus: AudioStatus;
  lastStroke: Stroke | null;
  strokeCount: number;
  setChord: (id: string) => void;
  setAudioStatus: (s: AudioStatus) => void;
  pushStroke: (s: Stroke) => void;
}
export const useAppStore = create<AppState>((set) => ({
  chordId: DEFAULT_CHORD_ID,
  audioStatus: "idle",
  lastStroke: null,
  strokeCount: 0,
  setChord: (id) => {
    requireChord(id);
    set({ chordId: id });
  },
  setAudioStatus: (audioStatus) => set({ audioStatus }),
  pushStroke: (s) => set((st) => ({
    lastStroke: s, strokeCount: st.strokeCount + 1,
  })),
}));
export function useChordShape() {
  const chordId = useAppStore((s) => s.chordId);
  return requireChord(chordId);
}
