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
import {
  createCoach, judgeStroke, onCoachStep, type CoachState, type CoachStats, type StepVerdict,
} from "../domain/practice/coach";
import {
  DEFAULT_PATTERN_ID, getPattern, PRACTICE_DEFAULTS,
} from "../domain/practice/patterns";
export type InputSource = "mouse" | "hands";
export type CameraStatus = "off" | "starting" | "no-model" | "denied" | "running" | "error";

/** M2 coach: module-scoped (hot path — never inside React state). */
function freshCoach(patternId: string): CoachState {
  const pattern = getPattern(patternId) ?? getPattern(DEFAULT_PATTERN_ID)!;
  return createCoach(
    pattern.steps,
    PRACTICE_DEFAULTS.toleranceMs,
    PRACTICE_DEFAULTS.countInSteps,
  );
}
let coach: CoachState = freshCoach(DEFAULT_PATTERN_ID);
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
  /* ---- M2 pattern practice ---- */
  practiceRunning: boolean;
  practiceBpm: number;
  patternId: string;
  /** Absolute 8th-step from transport start; -1 = never started. */
  stepAbs: number;
  /** Current-loop verdict per pattern step (mirror of the coach). */
  verdicts: (StepVerdict | null)[];
  practiceStats: CoachStats;
  setPracticeRunning: (r: boolean) => void;
  setPracticeBpm: (bpm: number) => void;
  setPatternId: (id: string) => void;
  /** Metronome tick (delivered at schedule time). */
  practiceStep: (abs: number, tPerfMs: number) => void;
}
export const useAppStore = create<AppState>((set, get) => ({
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
  pushStroke: (s) => set((st) => {
    let verdicts = st.verdicts;
    let practiceStats = st.practiceStats;
    if (st.practiceRunning && judgeStroke(coach, s.direction, s.startT)) {
      verdicts = [...coach.verdicts];
      practiceStats = { ...coach.stats };
    }
    return { lastStroke: s, strokeCount: st.strokeCount + 1, verdicts, practiceStats };
  }),
  setInputSource: (inputSource) => set({ inputSource }),
  setCamera: (cameraStatus, cameraDetail = null) => set({ cameraStatus, cameraDetail }),
  setMirrorHands: (mirrorHands) => set({ mirrorHands }),
  setSwapHands: (swapHands) => set({ swapHands }),
  setHandGate: (handGate) => set({ handGate }),
  practiceRunning: false,
  practiceBpm: PRACTICE_DEFAULTS.defaultBpm,
  patternId: DEFAULT_PATTERN_ID,
  stepAbs: -1,
  verdicts: [],
  practiceStats: { hit: 0, wrong: 0, missed: 0, extra: 0 },
  setPracticeRunning: (r) => {
    if (r) {
      coach = freshCoach(get().patternId);
      set({
        practiceRunning: true,
        stepAbs: 0,
        verdicts: [...coach.verdicts],
        practiceStats: { ...coach.stats },
      });
    } else {
      set({ practiceRunning: false });
    }
  },
  setPracticeBpm: (bpm) =>
    set({
      practiceBpm: Math.min(
        PRACTICE_DEFAULTS.maxBpm,
        Math.max(PRACTICE_DEFAULTS.minBpm, Math.round(bpm)),
      ),
    }),
  setPatternId: (id) => {
    if (!getPattern(id)) return;
    coach = freshCoach(id);
    set({
      patternId: id,
      verdicts: [...coach.verdicts],
      practiceStats: { ...coach.stats },
      stepAbs: -1,
    });
  },
  practiceStep: (abs, tPerfMs) => {
    if (!get().practiceRunning) return;
    onCoachStep(coach, abs, tPerfMs);
    set({ stepAbs: abs, verdicts: [...coach.verdicts], practiceStats: { ...coach.stats } });
  },
}));
export function useChordShape() {
  const chordId = useAppStore((s) => s.chordId);
  return requireChord(chordId);
}
/** Guard for chord ids arriving from ring slots (library is the source of truth). */
export function isKnownChord(id: string): boolean {
  return getChord(id) !== undefined;
}
