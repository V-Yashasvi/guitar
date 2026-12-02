/**
 * Pick-point + gesture helpers: 21 landmarks -> the numbers the panels need.
 *
 * Landmark indices (MediaPipe): 0 wrist, 4 thumb tip, 8 index tip, 5/6/7/8
 * index chain, 9 middle MCP, 12 middle tip, 13 ring MCP, 16 ring tip,
 * 17 pinky MCP, 20 pinky tip.
 */

/** A single normalized landmark (x right, y down, z toward viewer). */
export interface Landmark3D { x: number; y: number; z: number }

const WRIST = 0;
const INDEX_MCP = 5;
const INDEX_TIP = 8;
const MIDDLE_MCP = 9;
const MIDDLE_TIP = 12;
const RING_MCP = 13;
const RING_TIP = 16;
const PINKY_MCP = 17;
const PINKY_TIP = 20;
const THUMB_TIP = 4;

/** Blend of wrist and index-MCP: rides between hand centre and pointing tip. */
export function pickPoint(lm: readonly Landmark3D[]): { x: number; y: number } {
  const w = lm[WRIST]!;
  const m = lm[INDEX_MCP]!;
  return { x: w.x * 0.35 + m.x * 0.65, y: w.y * 0.35 + m.y * 0.65 };
}

/**
 * Ring-driver point: the index FINGERTIP. Used by the chord hand so pointing
 * at a ring segment feels like touching it (the wrist blend sits ~1/3 of the
 * hand away from where the user aims). Note: an extended index does NOT
 * false-trigger isFist (3 of 4 fingers must curl), so pointing and the fist
 * gate coexist.
 */
export function ringPoint(lm: readonly Landmark3D[]): { x: number; y: number } {
  const t = lm[INDEX_TIP]!;
  return { x: t.x, y: t.y };
}

/**
 * Pick points for the strum hand, one per stroke direction.
 *
 * A real strum is not one fixed point. Going DOWN you lead with the INDEX
 * fingertip; coming back UP you lead with the THUMB. The two are used strictly
 * and exclusively — index for down, thumb for up, never the other way round.
 * See `pickPointFor` for the exact contract.
 */
export function downPickPoint(lm: readonly Landmark3D[]): { x: number; y: number } {
  const t = lm[INDEX_TIP]!;
  return { x: t.x, y: t.y };
}

export function upPickPoint(lm: readonly Landmark3D[]): { x: number; y: number } {
  const t = lm[THUMB_TIP]!;
  return { x: t.x, y: t.y };
}

/**
 * Pick point for a stroke travelling in `dir`.
 *
 * STRICT, non-negotiable mapping — this is the whole point of the mode:
 *   dir  +1 (down) -> INDEX fingertip.  Never the thumb.
 *   dir  -1 (up)   -> THUMB tip.       Never the index.
 *   dir   0        -> direction unknown; the caller is mid-transition, so use
 *                     the stable palm blend rather than guessing a finger and
 *                     placing the pick on the wrong one for a frame.
 *
 * There is deliberately NO fallback from "up" to the index (or vice versa). A
 * crossover would put the pick on the wrong finger at the exact moment the
 * stroke reverses, which reads as the string buzzing on the wrong contact.
 */
export function pickPointFor(lm: readonly Landmark3D[], dir: -1 | 0 | 1): { x: number; y: number } {
  if (dir > 0) return downPickPoint(lm);
  if (dir < 0) return upPickPoint(lm);
  return pickPoint(lm);
}

/**
 * Palm-size depth proxy: |z| ~ 0 on the calibrated plane.
 * Calibrate once (open hand at rest over the panels); nearer/farther reads as
 * negative/positive. Without calibration the raw value still works as a
 * relative gate because only *changes* matter (hysteresis in the gate).
 */
export function depthFromPalm(
  lm: readonly Landmark3D[],
  calibrate: { ref: number } | null,
): number {
  const w = lm[WRIST]!;
  const m = lm[MIDDLE_MCP]!;
  const size = Math.hypot(m.x - w.x, m.y - w.y);
  if (!calibrate) return 0;
  if (size <= 1e-6 || calibrate.ref <= 1e-6) return 0;
  return (calibrate.ref - size) / calibrate.ref;
}

/** Which way a hand is turned: palm to camera, back of hand to camera, or edge-on. */
export type HandFacing = "palm" | "back" | "side";

/**
 * |sin| of the palm triangle's angle below which a hand counts as edge-on.
 *
 * Face-on sits around 0.3-0.4; fully edge-on collapses the index and pinky
 * knuckles onto each other and the value approaches 0. 0.12 leaves a comfortable
 * margin either way, so a hand tilted mid-rotation reads "side" (and is
 * therefore silent) instead of flickering between the two playing states.
 */
const FACING_EDGE_ON = 0.12;

/**
 * Is the palm toward the camera, or the back of the hand?
 *
 * Uses the palm triangle (wrist, index MCP, pinky MCP): rotating the hand 180°
 * about its vertical axis SWAPS which knuckle is left and right in image space,
 * which flips the sign of the triangle's signed area. So the sign of that cross
 * product is a direct, cheap read of which side is facing the lens.
 *
 * The test is scale-invariant (the area is divided by the two edge lengths), so
 * it is unaffected by how far away the hand is, and it uses only x/y — no
 * reliance on MediaPipe's z, which is the noisiest channel.
 *
 * SIGN CONVENTION: for a RIGHT hand held palm-toward-camera the index MCP lies
 * to the LEFT of the pinky MCP in image space (the thumb is on the outside of
 * the right hand, which is the viewer's left), giving a positive cross product.
 * A left hand mirrors it. This was derived analytically and is exercised by unit
 * tests, but it is worth one glance on a real camera: if `handFacing` reports
 * the opposite of what you see, flip `FACING_PALM_IS_POSITIVE` rather than
 * editing the maths.
 */
const FACING_PALM_IS_POSITIVE = true;

export function handFacing(
  lm: readonly Landmark3D[],
  isRightHand: boolean,
): HandFacing {
  const a = lm[WRIST]!, b = lm[INDEX_MCP]!, c = lm[PINKY_MCP]!;
  const abx = b.x - a.x, aby = b.y - a.y;
  const acx = c.x - a.x, acy = c.y - a.y;
  const cross = abx * acy - aby * acx;
  const denom = Math.hypot(abx, aby) * Math.hypot(acx, acy);
  if (denom < 1e-6) return "side";
  const s = cross / denom;
  if (Math.abs(s) < FACING_EDGE_ON) return "side";
  const palmPositive = FACING_PALM_IS_POSITIVE ? s > 0 : s < 0;
  const palm = isRightHand ? palmPositive : !palmPositive;
  return palm ? "palm" : "back";
}

/** One of the five fingers MediaPipe tracks. */
export type FingerName = "thumb" | "index" | "middle" | "ring" | "pinky";

/**
 * Per-finger extension test: is this finger straight or folded?
 *
 * Scale-invariant in the same way `isFist` is — the tip-to-MCP distance is
 * compared against the hand's own palm length (wrist -> middle MCP), so it
 * works near or far from the camera. A folded finger's tip collapses back
 * toward its knuckle; a straight one reaches out past it.
 *
 * Needed because the player selects the stroke with a POSE (a closed hand with
 * exactly one finger out), and `isFist` cannot tell a fist-with-index-out from
 * a fist-with-thumb-out — both read as "3+ fingers curled", so both were
 * silenced. That is precisely the bug this replaces.
 */
const FINGER_MCP: Record<FingerName, number> = {
  thumb: 1, // thumb CMC: the thumb's own knuckle
  index: INDEX_MCP,
  middle: MIDDLE_MCP,
  ring: RING_MCP,
  pinky: PINKY_MCP,
};
const FINGER_TIP: Record<FingerName, number> = {
  thumb: THUMB_TIP,
  index: INDEX_TIP,
  middle: MIDDLE_TIP,
  ring: RING_TIP,
  pinky: PINKY_TIP,
};

/** Folded below this fraction of palm length, straight above it (gap in between). */
export const FINGER_CURL_ON = 0.6;
export const FINGER_CURL_OFF = 0.85;

/** True when `finger` is straight rather than folded into the palm. */
export function isFingerExtended(lm: readonly Landmark3D[], finger: FingerName): boolean {
  const w = lm[WRIST]!;
  const palm = Math.hypot(lm[MIDDLE_MCP]!.x - w.x, lm[MIDDLE_MCP]!.y - w.y);
  if (palm < 1e-5) return false;
  const tip = lm[FINGER_TIP[finger]]!;
  const mcp = lm[FINGER_MCP[finger]]!;
  return Math.hypot(tip.x - mcp.x, tip.y - mcp.y) > palm * FINGER_CURL_OFF;
}

/**
 * True when the hand is genuinely OPEN (palm spread), as opposed to closed.
 *
 * The mirror image of `isFist`, and needed because "sweepStrum" uses the two as
 * the two stroke directions: open = down, fist = up. `isFist` alone is not
 * enough — a half-curled hand is neither a fist nor an open palm, and treating
 * that ambiguous middle as "down" would fire downstrokes while the player was
 * still forming an upstroke.
 *
 * Requires 3 of the 4 fingers straight, matching `isFist`'s 3-of-4 leniency so
 * the two are symmetric and a hand passing between them lands in `none`.
 */
export function isOpenHand(lm: readonly Landmark3D[]): boolean {
  return extendedFingerCount(lm) >= 3 && !isFist(lm);
}

/**
 * How many of the four fingers are straight, 0..4.
 *
 * Shares the scale-invariant measure with `isFist` (tip-to-knuckle distance over
 * palm length) so "straight" and "curled" are judged against the same yardstick
 * and cannot disagree about a borderline hand.
 */
function extendedFingerCount(lm: readonly Landmark3D[]): number {
  const w = lm[WRIST]!;
  const palm = Math.hypot(lm[MIDDLE_MCP]!.x - w.x, lm[MIDDLE_MCP]!.y - w.y);
  if (palm < 1e-5) return 0;
  const pairs: Array<[number, number]> = [
    [INDEX_TIP, INDEX_MCP],
    [MIDDLE_TIP, MIDDLE_MCP],
    [RING_TIP, RING_MCP],
    [PINKY_TIP, PINKY_MCP],
  ];
  let out = 0;
  for (const [tip, mcp] of pairs) {
    const t = lm[tip]!;
    const mc = lm[mcp]!;
    if (Math.hypot(t.x - mc.x, t.y - mc.y) > palm * FINGER_CURL_OFF) out++;
  }
  return out;
}

/**
 * The two strum poses, as the player actually holds them.
 *
 *  - "down": a closed fist with ONLY the index finger extended.
 *  - "up":   a closed fist with ONLY the thumb extended.
 *  - "none": neither — not a strum pose, so the gate stays shut.
 *
 * `indexOnly`/`thumbOnly` are named for the finger that leads the stroke, which
 * is also the finger the pick rides. Both are strict: the other fingers must
 * actually be folded, so a relaxed open hand is "none" and cannot play.
 */
export type StrumPose = "down" | "up" | "none";

export function strumPose(lm: readonly Landmark3D[]): StrumPose {
  const thumbOut = isFingerExtended(lm, "thumb");
  const indexOut = isFingerExtended(lm, "index");
  const middleOut = isFingerExtended(lm, "middle");
  const ringOut = isFingerExtended(lm, "ring");
  const pinkyOut = isFingerExtended(lm, "pinky");
  const restFolded = !middleOut && !ringOut && !pinkyOut;
  // Exactly one finger out among thumb/index, with the other three folded:
  // that is unambiguously one of the two strum poses.
  if (indexOut && !thumbOut && restFolded) return "down";
  if (thumbOut && !indexOut && restFolded) return "up";
  return "none";
}

/**
 * Fist when all four fingertips are curled near their MCP joints.
 *
 * Scale-invariant: each tip-to-MCP distance is compared against the hand's
 * own palm size (wrist -> middle MCP), so it works near or far from the
 * camera. A curled finger sits at roughly 25-55% of palm length; an extended
 * one at ~90%+. The 0.55 threshold sits in the gap. Requires 3 of 4 fingers
 * so a stray thumb or index doesn't block play.
 */
export function isFist(lm: readonly Landmark3D[]): boolean {
  const w = lm[WRIST]!;
  const m = lm[MIDDLE_MCP]!;
  const palm = Math.hypot(m.x - w.x, m.y - w.y);
  if (palm < 1e-5) return false;
  const pairs: Array<[number, number]> = [
    [INDEX_TIP, INDEX_MCP],
    [MIDDLE_TIP, MIDDLE_MCP],
    [RING_TIP, RING_MCP],
    [PINKY_TIP, PINKY_MCP],
  ];
  let curled = 0;
  for (const [tip, mcp] of pairs) {
    const t = lm[tip]!;
    const mc = lm[mcp]!;
    const d = Math.hypot(t.x - mc.x, t.y - mc.y);
    if (d < palm * 0.6) curled++;
  }
  return curled >= 3;
}

/**
 * Pinch hysteresis: thumb tip ↔ index tip as a fraction of palm size.
 * The gate ENGAGES the pinch at or below PINCH_ON and RELEASES only at or
 * above PINCH_OFF — the band between holds the previous state, so motion
 * blur mid-stroke cannot flicker the pick open/closed (that used to eat
 * fast upstrokes). Thresholds sit below any relaxed open hand (~0.25–0.40
 * palm: fingers held up are semi-curled, not splayed) and above genuine
 * thumb-index contact (~0.02–0.15 palm). Same knife-edge class as the
 * old isFist 0.55 threshold — measured from live play, fixed the same way.
 */
export const PINCH_ON = 0.18;
export const PINCH_OFF = 0.26;

/** Thumb-tip ↔ index-tip distance as a fraction of palm size (0 = touching). */
export function pinchRatio(lm: readonly Landmark3D[]): number {
  const t = lm[THUMB_TIP]!;
  const i = lm[INDEX_TIP]!;
  const w = lm[WRIST]!;
  const m = lm[MIDDLE_MCP]!;
  const palm = Math.hypot(m.x - w.x, m.y - w.y);
  if (palm <= 0) return Infinity;
  return Math.hypot(t.x - i.x, t.y - i.y) / palm;
}

/** Pinch when thumb tip and index tip are clearly together. */
export function isPinch(lm: readonly Landmark3D[]): boolean {
  return pinchRatio(lm) <= PINCH_ON;
}
