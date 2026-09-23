/**
 * Hand adapter: tracked hands -> Pointer[] (M3, PLAN_V2 §5).
 * Left hand drives the chord ring, right hand drives the strings.
 * Consumes TrackingResults from useCameraTracking; owns per-hand velocity
 * state + per-hand gates. The panels never know the source (§12.3).
 */
import { INPUT_DEFAULTS, type InputConfig } from "../domain/constants";
import type { Pointer, PointerSource } from "../domain/types";
import { createGate, updateGate, GATE_MIN_CONFIDENCE, type GateState } from "../tracking/handGate";
import {
  HAND_MAPPING_DEFAULTS,
  mapHandsToPointers,
  type HandMappingConfig,
  type HandObservation,
} from "../tracking/handMapping";
import {
  depthFromPalm,
  isFist,
  isPinch,
  pinchRatio,
  pickPoint,
  ringPoint,
  type Landmark3D,
} from "../tracking/landmarks";
import type { TrackedHand } from "../tracking/protocol";
import type { InputAdapter } from "./types";

interface HandRuntime {
  vel: { x: number; y: number; t: number; vx: number; vy: number };
  gate: GateState;
}

export interface HandAdapterConfig {
  input: InputConfig;
  mapping: HandMappingConfig;
}

export const HAND_ADAPTER_DEFAULTS: HandAdapterConfig = {
  input: INPUT_DEFAULTS,
  mapping: HAND_MAPPING_DEFAULTS,
};

function toObservation(
  h: TrackedHand,
  tMono: number,
  /** True when this hand will drive the RING: use the index fingertip. */
  ringDriver: boolean,
): HandObservation | null {
  const lm = h.points as Landmark3D[];
  if (lm.length < 21) return null;
  // The chord hand points with its index fingertip (aiming feels 1:1); the
  // pick hand keeps the wrist/knuckle blend (a fingertip would swing wildly
  // with the strum). ringPoint coexists with the fist gate: an extended index
  // does not false-trigger isFist (3 of 4 fingers must curl).
  const p = ringDriver ? ringPoint(lm) : pickPoint(lm);
  return {
    handedness: h.handedness,
    confidence: h.confidence,
    x: p.x, y: p.y,
    z: depthFromPalm(lm, null),
    fist: isFist(lm),
    pinch: isPinch(lm),
    pinchRatio: pinchRatio(lm),
    tMono,
  };
}

export class HandPointerAdapter implements InputAdapter {
  readonly id = "combined" as const;
  private cb: ((p: Pointer[], tMono: number) => void) | null = null;
  private runtime = new Map<string, HandRuntime>();
  private velMap = new Map<string, { x: number; y: number; t: number; vx: number; vy: number }>();
  constructor(private readonly cfg: HandAdapterConfig = HAND_ADAPTER_DEFAULTS) {}
  start(): void { /* driven by push() from the camera hook */ }
  stop(): void {
    this.cb = null;
    this.runtime.clear();
    this.velMap.clear();
  }
  onPointers(cb: (p: Pointer[], tMono: number) => void): () => void {
    this.cb = cb;
    return () => { this.cb = null; };
  }
  /** Feed one worker result; emits gated Pointers. */
  push(hands: TrackedHand[], tMono: number): Pointer[] {
    const observations: HandObservation[] = [];
    for (const h of hands) {
      // The chord hand is the one whose *reported* side is "left" (swapHands
      // only re-routes which panel it drives — the aiming hand is the same
      // physical hand). Point with the index fingertip there.
      const isChordHand = (h.handedness ?? "").toLowerCase().startsWith("left");
      const o = toObservation(h, tMono, isChordHand);
      if (o) observations.push(o);
    }
    const pointers = mapHandsToPointers(observations, this.velMap, this.cfg.mapping);
    const gated: Pointer[] = pointers.map((p) => {
      let rt = this.runtime.get(p.id);
      if (!rt) {
        rt = { vel: { x: p.x, y: p.y, t: p.tMono, vx: 0, vy: 0 }, gate: createGate(true) };
        this.runtime.set(p.id, rt);
      }
      const obs = observations.find((o) =>
        (p.id === "hand-left" && (o.handedness ?? "").toLowerCase().startsWith(this.cfg.mapping.swapHands ? "right" : "left")) ||
        (p.id === "hand-right" && (o.handedness ?? "").toLowerCase().startsWith(this.cfg.mapping.swapHands ? "left" : "right")),
      );
      // The shape/direction gate exists to stop ACCIDENTAL SOUND, so it only
      // applies to the strings hand. The ring makes no sound: chord selection
      // stays armed while tracking is confident — gating it here is what made
      // the left hand "not respond" (a hovering hand is stationary, so the
      // direction gate would disarm it before every dwell).
      const isStringsRole = p.id === "hand-right";
      const armed = isStringsRole
        ? updateGate(rt.gate, {
            z: p.z, x: p.x, y: p.y,
            vy: p.vy,
            fist: obs?.fist ?? false,
            pinch: obs?.pinch ?? false,
            pinchRatio: obs?.pinchRatio,
            confidence: p.confidence,
          }, this.cfg.input)
        : p.confidence >= GATE_MIN_CONFIDENCE;
      return { ...p, armed };
    });
    // Forget hands that vanished so a return starts fresh.
    const live = new Set(gated.map((p) => p.id as string));
    for (const k of [...this.runtime.keys()]) {
      if (!live.has(k)) {
        this.runtime.delete(k);
        this.velMap.delete(k);
      }
    }
    this.cb?.(gated, tMono);
    return gated;
  }
  setConfig(cfg: HandAdapterConfig): void {
    this.cfg.input = cfg.input;
    this.cfg.mapping = cfg.mapping;
  }
}
export type { PointerSource };
