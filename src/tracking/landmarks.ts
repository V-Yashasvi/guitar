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
