/**
 * Landmark -> Pointer mapping (M3): MediaPipe wrists to screen pointers.
 *
 * Two hands, two jobs (PLAN_V2 §5.1): left = chord ring, right = strings.
 * `handedness` arrives from HandLandmarker; the user mirrors it with the
 * `swapHands` toggle (left-handed players), persisted in the store.
 *
 * Camera frame x is mirrored for a selfie view; handedness labels stay as
 * reported, only the position is flipped (mirroring changes appearance,
 * not which hand is which).
 */
import type { Pointer } from "../domain/types";

export interface HandObservation {
  /** "Left" | "Right" as reported by HandLandmarker (may be undefined). */
  handedness: string | undefined;
  /** 0..1 tracking confidence. */
  confidence: number;
  /** Wrist/palm landmark in normalized camera space (x right, y down). */
  x: number;
  y: number;
  /** Palm-size depth proxy: 0 = on the playing plane; see depthFromPalm. */
  z: number;
  /** True when the hand makes a fist (used by the fistOpen gate). */
  fist: boolean;
  /** True when thumb+index are pinched (used by the pinch gate). */
  pinch: boolean;
  /** Thumb-index pinch ratio — hysteresis input for the pinch gate. */
  pinchRatio?: number;
  /** Monotonic timestamp in ms (performance.now() domain). */
  tMono: number;
}

export interface HandMappingConfig {
  /** Mirror x for a selfie view. */
  mirrorX: boolean;
  /** Swap which physical hand drives which panel. */
  swapHands: boolean;
  /** Velocity smoothing factor 0..1 (higher = smoother, laggier). */
  velocityAlpha: number;
  /**
   * Reach calibration (M3): camera-space y range that maps onto the full
   * panel. Default [0,1] = no remap; calibrated from a 3s strum so all six
   * strings lie inside the frame the camera actually sees.
   */
  reachYMin: number;
  reachYMax: number;
  /**
   * Ring-hand positional gain: small fingertip motion sweeps chord sectors.
   * Store default 1.4; 1 = off (keeps tests/mouse inert). Strings hand never scaled.
   */
  ringGain: number;
}

export const HAND_MAPPING_DEFAULTS: HandMappingConfig = {
  mirrorX: true,
  swapHands: false,
  velocityAlpha: 0.35,
  reachYMin: 0,
  reachYMax: 1,
  ringGain: 1, // App supplies the store default (1.4); 1 keeps tests/mouse inert
};

/** Ring cursor clamp: inside the shrunk ring (rOuter 0.36), above rInner 0.14. */
export const RING_CLAMP_R = 0.34;

interface VelState {
  x: number;
  y: number;
  t: number;
  vx: number;
  vy: number;
}

/**
 * Map one frame of hand observations to Pointers.
 * Keeps per-hand velocity state in the provided map (mutated in place).
 * Pure apart from the state map — fully unit-testable with fake landmarks.
 */
export function mapHandsToPointers(
  hands: HandObservation[],
  prev: Map<string, VelState>,
  cfg: HandMappingConfig = HAND_MAPPING_DEFAULTS,
): Pointer[] {
  const out: Pointer[] = [];
  const seen = new Set<string>();
  for (const h of hands) {
    const label = (h.handedness ?? "").toLowerCase();
    const isLeft = label.startsWith("left");
    const isRight = label.startsWith("right");
    // Unknown handedness: assign to whichever role is still free this frame.
    let role: "hand-left" | "hand-right";
    if (isLeft && isRight) continue; // cannot happen; skip defensively
    if (isLeft) role = cfg.swapHands ? "hand-right" : "hand-left";
    else if (isRight) role = cfg.swapHands ? "hand-left" : "hand-right";
    else role = seen.has("hand-left") ? "hand-right" : "hand-left";
    if (seen.has(role)) continue; // two "left" reports: keep the first
    seen.add(role);

    let x = cfg.mirrorX ? 1 - h.x : h.x;
    // Reach remap: camera y -> the FULL panel span (calibrated range, default none).
    const span = Math.max(cfg.reachYMax - cfg.reachYMin, 0.15);
    let y = (h.y - cfg.reachYMin) / span;
    y = y < 0 ? 0 : y > 1 ? 1 : y;
    // Ring-hand gain: scale motion about the centre so chord sectors need less
    // travel; clamp so the cursor can never fall outside the ring annulus.
    if (role === "hand-left" && cfg.ringGain !== 1) {
      const gx = (x - 0.5) * cfg.ringGain;
      const gy = (y - 0.5) * cfg.ringGain;
      const r = Math.hypot(gx, gy);
      const k = r > RING_CLAMP_R ? RING_CLAMP_R / r : 1;
      x = 0.5 + gx * k;
      y = 0.5 + gy * k;
    }
    const s = prev.get(role);
    const dt = s ? Math.max((h.tMono - s.t) / 1000, 1e-3) : 1e-3;
    const instVx = s ? (x - s.x) / dt : 0;
    const instVy = s ? (y - s.y) / dt : 0;
    const a = cfg.velocityAlpha;
    const vx = s ? s.vx + a * (instVx - s.vx) : 0;
    const vy = s ? s.vy + a * (instVy - s.vy) : 0;
    prev.set(role, { x, y, t: h.tMono, vx, vy });
    out.push({
      id: role, x, y, vx, vy, z: h.z,
      armed: true, // gates applied downstream from fist/pinch/depth
      confidence: h.confidence, tMono: h.tMono,
    });
  }
  // Drop velocity state for hands that disappeared (fresh start on return).
  for (const k of [...prev.keys()]) {
    if (!seen.has(k)) prev.delete(k);
  }
  return out;
}
