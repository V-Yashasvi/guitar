/**
 * Maps MediaPipe hand landmarks to screen pointers.
 *
 * Two hands, two jobs: left = chord ring, right = strings.
 * `handedness` arrives from HandLandmarker; `swapHands` can reverse the roles.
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
  /**
   * Which way the hand is travelling, from the sign of its smoothed vertical
   * velocity. +1 = downstroke, -1 = upstroke, 0 = parked.
   *
   * Drives the pick point: a real downstroke leads with the index fingertip and
   * an upstroke leads with the thumb, so the contact point differs per
   * direction. 0 means "no travel yet" and the caller should keep the previous
   * pick rather than flip.
   */
  strokeDir: -1 | 0 | 1;
}

export interface HandMappingConfig {
  /** Mirror x for a selfie view. */
  mirrorX: boolean;
  /** Swap which physical hand drives which panel. */
  swapHands: boolean;
  /** Velocity smoothing factor 0..1 (higher = smoother, laggier). */
  velocityAlpha: number;
  /**
   * Camera-space y range mapped onto the full panel. Default [0,1] means no
   * remapping.
   */
  reachYMin: number;
  reachYMax: number;
  /**
   * X-axis reach (optional, same calibration as Y): a finger traces an ARC
   * in the air — each axis alone hits the edges but corners stay out of
   * reach until BOTH ranges are captured and expanded onto the panel.
   * Defaults [0,1] = no remap.
   */
  reachXMin?: number;
  reachXMax?: number;
  /**
   * Ring-hand positional gain: small fingertip motion sweeps chord sectors.
   * Store default 1.4; 1 = off (keeps tests/mouse inert). Strings hand never scaled.
   */
  ringGain: number;
  /**
   * Strum-hand vertical gain: compresses the hand travel needed to cross all six
   * strings, so a strum is a wrist flick rather than a full arm sweep.
   *
   * Vertical ONLY (x is untouched): a strum is an up/down stroke, so amplifying
   * x as well would slide the pick sideways and feel wrong. Applied about
   * `strumCentre` (below), so the hand still crosses the same lines in the same
   * order — only the distance needed to reach them shrinks. 1 = off (keeps
   * tests/mouse inert).
   *
   * Separate from `reachYMin/Max` on purpose: reach picks WHICH band of the
   * camera maps onto the panel (a calibration); this scales motion WITHIN that
   * band. At the [0,1] reach default a strum needs a full-frame sweep; at 1.8
   * the same six strings cost a fraction of that.
   */
  strumGain: number;
  /**
   * The strum hand's resting position in REACH-REMAPPED camera space (i.e. the
   * 0..1 value produced by the reach remap, before the gain), and the pivot the
   * strum gain expands around.
   *
   * This MUST be the player's actual resting position, not a hardcoded 0.5. A
   * comfortable wrist strum spans only a band of the camera frame, and the gain
   * has to expand that band symmetrically about where the hand actually sits.
   * Pinned at 0.5, a hand that rests low needs several times more travel to
   * reach the top strings than the bottom ones, and the far end drops out of a
   * single stroke — measured at gain 2.2, a hand resting at 0.6 needed 0.272 of
   * travel up to the top string against 0.060 down to the bottom, so only the
   * bottom 3 strings played ("I can only play 3 bottom strings").
   *
   * Tracked slowly by HandPointerAdapter while the hand is parked, so it
   * converges to wherever the player holds their hand between strokes.
   */
  strumCentre: number;
}

export const HAND_MAPPING_DEFAULTS: HandMappingConfig = {
  mirrorX: true,
  swapHands: false,
  velocityAlpha: 0.35,
  reachYMin: 0,
  reachYMax: 1,
  reachXMin: 0,
  reachXMax: 1,
  ringGain: 1,
  strumGain: 1,
  strumCentre: 0.5, // neutral; HandPointerAdapter auto-tracks the real rest point
};

/** The two jobs a tracked hand can do. */
export type HandRole = "hand-left" | "hand-right";

/** Per-call switches for `mapCameraPoint`. */
export interface MapPointOptions {
  /**
   * Apply the ring-hand sensitivity gain. ON for the pointer, OFF for the drawn
   * skeleton.
   *
   * The gain is a *radial* transform: it scales a point about the panel centre
   * by `ringGain`. Applied to the pointer (a single point) that is exactly what
   * "less hand travel per chord change" means. Applied to all 21 landmarks it
   * becomes a position-dependent distortion — landmarks further from the centre
   * travel further — so the drawn hand shears and appears to rotate as it
   * moves. The skeleton must show the hand undistorted, so it opts out.
   */
  ringGain?: boolean;
  /**
   * Apply the strum-hand vertical gain. ON for the pointer, OFF for the drawn
   * skeleton.
   *
   * The skeleton MUST opt out. Any vertical gain scales all 21 landmarks, so
   * the drawn hand is stretched by the full gain factor — at 3.6x the right hand
   * renders as a huge smeared shape, which is exactly what the player reported
   * as "the right hand is enlarged, looks very weird". Only the single pick
   * point is amplified; the hand itself is drawn at true proportions.
   */
  strumGain?: boolean;
}

/**
 * Which job a hand does, from its reported handedness.
 *
 * Extracted from `mapHandsToPointers` so the skeleton overlay and the pointer
 * routing can NEVER disagree about who is who — that disagreement would show
 * the hand skeleton on one panel while the other panel's cursor moved.
 */
export function resolveHandRole(
  handedness: string | undefined,
  swapHands: boolean,
  /** Roles already claimed this frame (for unknown-handedness fallback). */
  taken: ReadonlySet<HandRole>,
): HandRole | null {
  const label = (handedness ?? "").toLowerCase();
  const isLeft = label.startsWith("left");
  const isRight = label.startsWith("right");
  const want: HandRole = isLeft
    ? (swapHands ? "hand-right" : "hand-left")
    : isRight
      ? (swapHands ? "hand-left" : "hand-right")
      : // Unknown handedness: whichever role is still free this frame.
        (taken.has("hand-left") ? "hand-right" : "hand-left");
  return taken.has(want) ? null : want;
}

/**
 * Apply the reach calibration to a raw camera y.
 *
 * Exported because the strum-centre tracker must live in exactly this space:
 * `strumCentre` is compared against the POST-remap value inside
 * `mapCameraPoint`, so tracking the raw camera y would compare two different
 * spaces and the pivot would sit in the wrong place whenever `reach` had been
 * calibrated (reachYMin/Max != 0/1) — the hand would then need unequal travel in
 * each direction and only part of the strings would sound in one stroke.
 */
export function reachRemap(y: number, cfg: HandMappingConfig): number {
  const span = Math.max(cfg.reachYMax - cfg.reachYMin, 0.15);
  const v = (y - cfg.reachYMin) / span;
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

/**
 * Camera-normalized point -> panel-normalized point.
 *
 * The one and only place the mirror / reach / ring-gain transform lives. The
 * pointer path and the skeleton overlay both call it, which is what keeps the
 * drawn hand glued to the cursor it is driving.
 */
export function mapCameraPoint(
  x: number,
  y: number,
  role: HandRole,
  cfg: HandMappingConfig,
  opts: MapPointOptions = {},
): { x: number; y: number } {
  let px = cfg.mirrorX ? 1 - x : x;
  // Reach remap: camera y -> the FULL panel span (calibrated range, default none).
  let py = reachRemap(y, cfg);
  // Ring-hand gain: scale motion about the centre so chord sectors need less
  // travel. A plain uniform scale — deliberately NOT clamped to a radius here.
  // An earlier version clamped it to RING_CLAMP_R, but that clamp was centred on
  // the VIEWPORT while the ring panel is a sub-rect on the left of it, so the
  // clamp's left edge cut across the ring and made the left-hand segments
  // impossible to reach. `ringCandidate` already returns null outside rOuter,
  // which is the geometry-aware way to reject an out-of-ring pointer.
  if (role === "hand-left" && cfg.ringGain !== 1 && opts.ringGain !== false) {
    px = 0.5 + (px - 0.5) * cfg.ringGain;
    py = 0.5 + (py - 0.5) * cfg.ringGain;
  }
  // Strum-hand vertical gain: compresses the wrist travel needed to cover all
  // six strings. VERTICAL ONLY (x untouched) — a strum is an up/down stroke, so
  // amplifying x would slide the pick sideways and feel wrong.
  //
  // `strumCentre` is the player's resting hand in PRE-gain space; it is mapped to
  // the PANEL CENTRE (0.5), not to itself. That matters: a hand at rest must land
  // between the two middle strings, otherwise it parks sitting on a string line
  // and every small drift sounds a note.
  //
  // The result is CLAMPED to the panel. The gain multiplies, so without a clamp a
  // hand near the frame edge lands far outside 0..1 (measured: y = -0.20 with the
  // default 2.0x). The panel only tests crossings, and a pointer parked off the
  // top edge never crosses the top strings, so the outer strings went silent.
  // Clamping parks the pick just outside the last line, which still registers the
  // crossing and leaves the rest of the travel for the strings in between.
  //
  // The drawn skeleton opts out (`opts.strumGain === false`): the gain scales
  // ALL 21 landmarks, so applying it to the drawing stretches the hand by the
  // full factor. Only the single pick point is amplified.
  if (role === "hand-right" && cfg.strumGain !== 1 && opts.strumGain !== false) {
    py = 0.5 + (py - cfg.strumCentre) * cfg.strumGain;
    py = py < 0 ? 0 : py > 1 ? 1 : py;
  }
  return { x: px, y: py };
}

/**
 * All 21 landmarks of one hand through `mapCameraPoint`, so the drawn skeleton
 * shares the pointer's exact mapping (including the ring-hand gain that would
 * otherwise leave the hand visibly out of step with its own cursor).
 */
export function mapHandLandmarks(
  points: ReadonlyArray<{ x: number; y: number; z: number }>,
  role: HandRole,
  cfg: HandMappingConfig,
  opts: MapPointOptions = {},
): Array<{ x: number; y: number; z: number }> {
  return points.map((p) => {
    const m = mapCameraPoint(p.x, p.y, role, cfg, opts);
    return { x: m.x, y: m.y, z: p.z };
  });
}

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
  const seen = new Set<HandRole>();
  for (const h of hands) {
    const role = resolveHandRole(h.handedness, cfg.swapHands, seen);
    if (!role) continue; // duplicate/unusable report: keep the first
    seen.add(role);

    const { x, y } = mapCameraPoint(h.x, h.y, role, cfg);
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
  for (const k of [...prev.keys()] as HandRole[]) {
    if (!seen.has(k)) prev.delete(k);
  }
  return out;
}
