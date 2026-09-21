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

/** Fist when all four fingertips are curled near their MCP joints. */
export function isFist(lm: readonly Landmark3D[]): boolean {
  const pairs: Array<[number, number]> = [
    [INDEX_TIP, INDEX_MCP],
    [MIDDLE_TIP, MIDDLE_MCP],
    [RING_TIP, RING_MCP],
    [PINKY_TIP, PINKY_MCP],
  ];
  let curled = 0;
  for (const [tip, mcp] of pairs) {
    const t = lm[tip]!;
    const m = lm[mcp]!;
    // Tip below its MCP (screen y down) at less than ~60% of finger length
    // apart means curled. Approximate with a fixed normalized threshold.
    const d = Math.hypot(t.x - m.x, t.y - m.y);
    if (d < 0.06) curled++;
  }
  return curled >= 3;
}

/** Pinch when thumb tip and index tip touch. */
export function isPinch(lm: readonly Landmark3D[]): boolean {
  const t = lm[THUMB_TIP]!;
  const i = lm[INDEX_TIP]!;
  return Math.hypot(t.x - i.x, t.y - i.y) < 0.035;
}
