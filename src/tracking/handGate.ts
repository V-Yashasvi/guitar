/**
 * Hand gate: when may a tracked hand make sound?
 *
 * The mouse is always armed. A hand in mid-air is not: reaching for water
 * must not strum. Gates:
 *  - shapeDirection (DEFAULT): the hand SHAPE and the direction of TRAVEL must AGREE.
 *    Open hand moving DOWN = downstroke; a closed fist moving UP = upstroke. An
 *    open hand moving up, or a fist moving down, is SILENT — the return sweep of
 *    a strum requires closing the hand first. The stroke is synthesized across
 *    all six strings, so it always sounds every string.
 *  - fingerStrum: POSE selects the stroke, as a real strummer holds
 *    it — a closed fist with ONLY the index extended is a DOWNstroke (the pick
 *    rides the index), and a closed fist with ONLY the thumb extended is an
 *    UPstroke (the pick rides the thumb). Anything else is silent. A relaxed
 *    open hand cannot play, so reaching for a drink never sounds a note.
 *  - pinch: thumb+index together arms BOTH directions (the stroke direction comes
 *    from the crossing itself); open the hand to wind up silently.
 *  - sweepStrum: hand SHAPE selects the generated stroke. Open palm moving DOWN
 *    makes a downstroke; fist moving UP makes an upstroke. The full string sweep
 *    is synthesized after a movement is detected.
 *  - fistOpen: open hand plays any direction; fist is always silent.
 *  - depthAndMargins / always / mouseButton.
 */
import { GATE_VY_MIN, type InputConfig } from "../domain/constants";
import { PINCH_OFF, PINCH_ON, type StrumPose } from "./landmarks";

export interface GateSample {
  /** Depth proxy |z|: 0 = on the playing plane. */
  z: number;
  /** Normalized position: margins near the frame edge disarm. */
  x: number;
  y: number;
  /** Smoothed vertical speed, screen units/s, POSITIVE = downward. */
  vy: number;
  /** Gesture flags from landmark analysis. */
  fist: boolean;
  pinch: boolean;
  /**
   * Strum POSE for the "fingerStrum" gate: "down" = fist with only the index
   * out, "up" = fist with only the thumb out, "none" = neither. This is what
   * selects the stroke, so it — not the movement — decides both arming and which
   * finger the pick rides.
   */
  strumPose?: StrumPose;
  /**
   * True while a SYNTHESIZED strum stroke is in flight under the "sweepStrum"
   * gate (see strumSweep.ts). The stroke supplies its own travel, so the gate's
   * job here is only "is the hand in a strum shape" — the motion requirement is
   * already satisfied by the movement that began the stroke.
   */
  sweeping?: boolean;
  /** Thumb-index pinch ratio (pinchRatio) — hysteresis input, when available. */
  pinchRatio?: number;
  /** Model confidence 0..1. */
  confidence: number;
  /** Mouse button held (only used by the mouseButton gate). */
  mouseDown?: boolean;
}

export interface GateState {
  armed: boolean;
  /** Pinch hysteresis state: engages ≤PINCH_ON, releases ≥PINCH_OFF. */
  pinchHeld: boolean;
  /** Speed hysteresis: engages ≥GATE_VY_MIN, releases ≤GATE_VY_MIN_OFF. */
  moving: boolean;
}

export function createGate(armed = true): GateState {
  // pinchHeld/moving start false: a hand must ACTIVELY pinch and get moving
  // to arm — an ambiguous first frame can never open the gate by itself.
  return { armed, pinchHeld: false, moving: false };
}

/** Fraction of the frame edge that counts as "margin" (disarmed). */
export const GATE_MARGIN = 0.06;
/** Minimum model confidence to stay armed. */
export const GATE_MIN_CONFIDENCE = 0.4;
/**
 * Speed-hysteresis release (the floor is GATE_VY_MIN): once travelling, the
 * pick STAYS armed until the hand nearly stops. At the pendulum's reversal
 * raw |vy| passes through ~0 — with a single hard floor that deafened the
 * first (bottom) strings of every upstroke; the band keeps the stroke alive
 * through the turn while a genuinely parked hand still goes silent.
 */
export const GATE_VY_MIN_OFF = 0.05;

export function updateGate(
  state: GateState,
  s: GateSample,
  cfg: InputConfig,
): boolean {
  switch (cfg.gate) {
    case "always":
      state.armed = true;
      return true;
    case "mouseButton":
      state.armed = s.mouseDown === true;
      return state.armed;
    case "fistOpen":
      // Open hand plays; making a fist moves silently.
      state.armed = !s.fist && s.confidence >= GATE_MIN_CONFIDENCE;
      return state.armed;
    case "shapeDirection": {
      // Shape selects the stroke: open = downstroke, fist = upstroke.
      // The parked hand (|vy| below threshold) is silent — no drift plucks.
      if (s.confidence < GATE_MIN_CONFIDENCE) {
        state.armed = false;
        return false;
      }
      const travelling = Math.abs(s.vy) >= GATE_VY_MIN;
      state.armed =
        travelling &&
        (s.fist ? s.vy < 0 : s.vy > 0);
      return state.armed;
    }
    case "sweepStrum": {
      // Armed ONLY while a synthesized stroke is in flight. Two things must be
      // true, and the adapter enforces both: the hand is in a strum shape (open
      // = down, fist = up, which is what `sweeping` encodes) AND the player
      // flicked a wrist to start it. A held hand, or a hand in neither shape,
      // never opens this gate — so reaching for a drink still cannot strum.
      //
      // Note there is no `fist` test here: a fist is the UP-stroke pose in this
      // mode, so testing for one to silence the hand would silence half the
      // instrument.
      if (s.confidence < GATE_MIN_CONFIDENCE) {
        state.armed = false;
        return false;
      }
      state.armed = s.sweeping === true;
      return state.armed;
    }
    case "fingerStrum": {
      // Pose-selected strum, exactly as the player holds it:
      //   closed fist, ONLY the index out  -> "down" stroke (index leads)
      //   closed fist, ONLY the thumb out  -> "up"   stroke (thumb leads)
      //   anything else                    -> silent
      //
      // The pose ALREADY encodes the direction, so this deliberately ignores vy
      // for arming — sweeping the wrong way while holding the "down" pose would
      // otherwise be a silent no-op that feels broken. The finger that leads is
      // the same one the pick rides (see handAdapter.toObservation), so
      // index-out plays on the index and thumb-out on the thumb, no crossover.
      //
      // `fist` is NOT consulted here: a closed hand IS a fist by `isFist`'s own
      // definition, so testing it silenced every strum pose. That was the bug.
      if (s.confidence < GATE_MIN_CONFIDENCE) {
        state.armed = false;
        return false;
      }
      state.armed = s.strumPose === "down" || s.strumPose === "up";
      return state.armed;
    }
    case "pinch": {
      // "Hold the pick": one static pose for BOTH directions — direction
      // comes from the crossing, not the shape. Open = lift the pick
      // (silent wind-up). BOTH discriminators are hysteretic so nothing
      // flickers mid-stroke:
      //  - pinch engages ≤cfg.pinchOn / releases ≥cfg.pinchOff (hysteresis;
      //    thresholds are CALIBRATED per user — measured open/pinched gaps,
      //    not guesses — so motion blur and relaxed-hand geometry can't
      //    flicker the pick open/closed mid-stroke);
      //  - speed engages ≥GATE_VY_MIN / releases ≤GATE_VY_MIN_OFF (the pick
      //    rides through the reversal dip; a parked hand stays silent).
      if (typeof s.pinchRatio === "number") {
        const on = cfg.pinchOn ?? PINCH_ON;
        const off = cfg.pinchOff ?? PINCH_OFF;
        if (!state.pinchHeld && s.pinchRatio <= on) state.pinchHeld = true;
        else if (state.pinchHeld && s.pinchRatio >= off) state.pinchHeld = false;
      } else {
        state.pinchHeld = s.pinch; // legacy boolean-only samples
      }
      const speed = Math.abs(s.vy);
      if (!state.moving && speed >= GATE_VY_MIN) state.moving = true;
      else if (state.moving && speed <= GATE_VY_MIN_OFF) state.moving = false;
      state.armed =
        state.pinchHeld &&
        state.moving &&
        s.confidence >= GATE_MIN_CONFIDENCE;
      return state.armed;
    }
    case "depthAndMargins": {
      const inMargin =
        s.x < GATE_MARGIN || s.x > 1 - GATE_MARGIN ||
        s.y < GATE_MARGIN || s.y > 1 - GATE_MARGIN;
      if (inMargin || s.confidence < GATE_MIN_CONFIDENCE) {
        state.armed = false;
        return false;
      }
      // Hysteresis on depth: arm entering the band, disarm leaving it.
      if (!state.armed && Math.abs(s.z) <= cfg.armAt) state.armed = true;
      else if (state.armed && Math.abs(s.z) >= cfg.disarmAt) state.armed = false;
      return state.armed;
    }
  }
}
