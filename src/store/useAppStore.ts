/**
 * App store: the ONLY React state the hot path touches (PLAN_V2 §12.2).
 * Per-frame pointers live outside React; the store holds committed musical
 * state (current chord, audio status, last stroke) updated at most ~10Hz.
 */
import { create } from "zustand";
import { DEFAULT_CHORD_ID, getChord, requireChord } from "../domain/chords/chordData";
import type { RingMode } from "../domain/types";
import type { Stroke } from "../domain/types";
import type { AudioStatus } from "../audio/engine";
interface AppState {
  chordId: string;
  ringMode: RingMode;
  ringKey: string;
  audioStatus: AudioStatus;
  lastStroke: Stroke | null;
  strokeCount: number;
  setChord: (id: string) => void;
  setRingMode: (m: RingMode) => void;
  setRingKey: (k: string) => void;
  setAudioStatus: (s: AudioStatus) => void;
  pushStroke: (s: Stroke) => void;
}
export const useAppStore = create<AppState>((set) => ({
  chordId: DEFAULT_CHORD_ID,
  ringMode: "key",
  ringKey: "C",
  audioStatus: "idle",
  lastStroke: null,
  strokeCount: 0,
  setChord: (id) => {
    requireChord(id);
    set({ chordId: id });
  },
  setRingMode: (ringMode) => set({ ringMode }),
  setRingKey: (ringKey) => set({ ringKey }),
  setAudioStatus: (audioStatus) => set({ audioStatus }),
  pushStroke: (s) => set((st) => ({
    lastStroke: s, strokeCount: st.strokeCount + 1,
  })),
}));
export function useChordShape() {
  const chordId = useAppStore((s) => s.chordId);
  return requireChord(chordId);
}
/** Guard for chord ids arriving from ring slots (library is the source of truth). */
export function isKnownChord(id: string): boolean {
  return getChord(id) !== undefined;
}
