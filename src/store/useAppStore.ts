/**
 * App store: the ONLY React state the hot path touches (PLAN_V2 §12.2).
 * Per-frame pointers live outside React; the store holds committed musical
 * state (current chord, audio status, last stroke) updated at most ~10Hz.
 */
import { create } from "zustand";
import { DEFAULT_CHORD_ID, getChord, requireChord } from "../domain/chords/chordData";
import { INPUT_DEFAULTS, type InputConfig } from "../domain/constants";
import type { RingMode } from "../domain/types";
import type { Stroke } from "../domain/types";
import type { AudioStatus } from "../audio/engine";
export type InputSource = "mouse" | "hands";
export type CameraStatus = "off" | "starting" | "no-model" | "denied" | "running" | "error";
interface AppState {
  chordId: string;
  ringMode: RingMode;
  ringKey: string;
  audioStatus: AudioStatus;
  lastStroke: Stroke | null;
  strokeCount: number;
  /** Which device drives the panels. Mouse always works; hands take over. */
  inputSource: InputSource;
  /** Camera lifecycle: shown in the header, drives the preview panel. */
  cameraStatus: CameraStatus;
  /** Human detail for camera errors (permission, missing model...). */
  cameraDetail: string | null;
  /** Mirror the camera for a selfie view (hand mapping). */
  mirrorHands: boolean;
  /** Swap which physical hand drives ring vs strings (left-handed players). */
  swapHands: boolean;
  /** Arming gate for tracked hands (PLAN_V2 §5.4). */
  handGate: InputConfig["gate"];
  setChord: (id: string) => void;
  setRingMode: (m: RingMode) => void;
  setRingKey: (k: string) => void;
  setAudioStatus: (s: AudioStatus) => void;
  pushStroke: (s: Stroke) => void;
  setInputSource: (s: InputSource) => void;
  setCamera: (status: CameraStatus, detail?: string | null) => void;
  setMirrorHands: (b: boolean) => void;
  setSwapHands: (b: boolean) => void;
  setHandGate: (g: InputConfig["gate"]) => void;
}
export const useAppStore = create<AppState>((set) => ({
  chordId: DEFAULT_CHORD_ID,
  ringMode: "key",
  ringKey: "C",
  audioStatus: "idle",
  lastStroke: null,
  strokeCount: 0,
  inputSource: "mouse",
  cameraStatus: "off" as CameraStatus,
  cameraDetail: null,
  mirrorHands: true,
  swapHands: false,
  handGate: INPUT_DEFAULTS.gate,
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
  setInputSource: (inputSource) => set({ inputSource }),
  setCamera: (cameraStatus, cameraDetail = null) => set({ cameraStatus, cameraDetail }),
  setMirrorHands: (mirrorHands) => set({ mirrorHands }),
  setSwapHands: (swapHands) => set({ swapHands }),
  setHandGate: (handGate) => set({ handGate }),
}));
export function useChordShape() {
  const chordId = useAppStore((s) => s.chordId);
  return requireChord(chordId);
}
/** Guard for chord ids arriving from ring slots (library is the source of truth). */
export function isKnownChord(id: string): boolean {
  return getChord(id) !== undefined;
}
