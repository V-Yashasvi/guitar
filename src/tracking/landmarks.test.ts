/**
 * Landmark helper tests (M3): pick-point blend, fist/pinch heuristics.
 * Synthetic landmarks — no model, no camera.
 */
import { describe, expect, it } from "vitest";
import { depthFromPalm, isFist, isPinch, pinchRatio, pickPoint, type Landmark3D } from "./landmarks";

function blank(): Landmark3D[] {
  return Array.from({ length: 21 }, () => ({ x: 0.5, y: 0.5, z: 0 }));
}

describe("pickPoint", () => {
  it("blends wrist and index-MCP 35/65", () => {
    const lm = blank();
    lm[0] = { x: 0.2, y: 0.8, z: 0 };
    lm[5] = { x: 0.4, y: 0.4, z: 0 };
    const p = pickPoint(lm);
    expect(p.x).toBeCloseTo(0.2 * 0.35 + 0.4 * 0.65);
    expect(p.y).toBeCloseTo(0.8 * 0.35 + 0.4 * 0.65);
  });
});

describe("depthFromPalm", () => {
  it("returns 0 without calibration, and 0 at the calibrated size", () => {
    const lm = blank();
    lm[0] = { x: 0.4, y: 0.6, z: 0 };
    lm[9] = { x: 0.4, y: 0.4, z: 0 };
    expect(depthFromPalm(lm, null)).toBe(0);
    expect(depthFromPalm(lm, { ref: 0.2 })).toBeCloseTo(0);
  });

  it("nearer (bigger palm) reads negative, farther reads positive", () => {
    const lm = blank();
    lm[0] = { x: 0.4, y: 0.6, z: 0 };
    lm[9] = { x: 0.4, y: 0.3, z: 0 }; // size 0.3 vs ref 0.2
    expect(depthFromPalm(lm, { ref: 0.2 })).toBeLessThan(0);
  });
});

describe("isFist / isPinch", () => {
  it("open hand is neither", () => {
    const lm = blank();
    // Spread fingertips far from MCPs. Palm = wrist(0.5,0.8) -> MCP(0.5,0.6) = 0.2.
    lm[0] = { x: 0.5, y: 0.8, z: 0 };
    lm[5] = { x: 0.4, y: 0.6, z: 0 }; lm[8] = { x: 0.4, y: 0.2, z: 0 };
    lm[9] = { x: 0.5, y: 0.6, z: 0 }; lm[12] = { x: 0.5, y: 0.2, z: 0 };
    lm[13] = { x: 0.6, y: 0.6, z: 0 }; lm[16] = { x: 0.6, y: 0.2, z: 0 };
    lm[17] = { x: 0.7, y: 0.6, z: 0 }; lm[20] = { x: 0.7, y: 0.2, z: 0 };
    lm[4] = { x: 0.3, y: 0.5, z: 0 };
    expect(isFist(lm)).toBe(false);
    expect(isPinch(lm)).toBe(false);
  });

  it("curled fingertips read as fist, touching thumb+index as pinch", () => {
    const lm = blank();
    lm[0] = { x: 0.5, y: 0.8, z: 0 }; lm[9] = { x: 0.5, y: 0.6, z: 0 }; // palm 0.2
    lm[5] = { x: 0.4, y: 0.4, z: 0 }; lm[8] = { x: 0.41, y: 0.41, z: 0 };
    lm[9] = { x: 0.5, y: 0.4, z: 0 }; lm[12] = { x: 0.51, y: 0.41, z: 0 };
    lm[13] = { x: 0.6, y: 0.4, z: 0 }; lm[16] = { x: 0.61, y: 0.41, z: 0 };
    lm[17] = { x: 0.7, y: 0.4, z: 0 }; lm[20] = { x: 0.71, y: 0.41, z: 0 };
    lm[4] = { x: 0.41, y: 0.41, z: 0 };
    expect(isFist(lm)).toBe(true);
    expect(isPinch(lm)).toBe(true);
  });

  it("a relaxed OPEN hand (0.30 palm thumb-index) is NOT a pinch (hysteresis fix)", () => {
    // Live play: a semi-curled hand held up reads ~0.25–0.40 palm — the old
    // hard 0.35 threshold straddled that range and strummed unasked.
    const lm = blank();
    lm[0] = { x: 0.5, y: 0.8, z: 0 }; lm[9] = { x: 0.5, y: 0.6, z: 0 }; // palm 0.2
    lm[4] = { x: 0.34, y: 0.5, z: 0 };
    lm[8] = { x: 0.4, y: 0.5, z: 0 }; // dist 0.06 = 0.30 palm
    expect(pinchRatio(lm)).toBeCloseTo(0.3, 5);
    expect(isPinch(lm)).toBe(false);
    // …while a genuine light touch (0.12 palm) still reads pinch:
    lm[4] = { x: 0.376, y: 0.5, z: 0 };
    expect(pinchRatio(lm)).toBeCloseTo(0.12, 5);
    expect(isPinch(lm)).toBe(true);
  });

  it("pinchRatio is scale-invariant: same ratio near or far from the camera", () => {
    const near = blank();
    near[0] = { x: 0.5, y: 0.7, z: 0 }; near[9] = { x: 0.5, y: 0.5, z: 0 }; // palm 0.2
    near[4] = { x: 0.44, y: 0.5, z: 0 }; near[8] = { x: 0.5, y: 0.5, z: 0 }; // 0.30 palm
    const far = blank();
    far[0] = { x: 0.5, y: 0.54, z: 0 }; far[9] = { x: 0.5, y: 0.5, z: 0 }; // palm 0.04
    far[4] = { x: 0.488, y: 0.5, z: 0 }; far[8] = { x: 0.5, y: 0.5, z: 0 }; // 0.30 palm
    expect(pinchRatio(far)).toBeCloseTo(pinchRatio(near), 3);
    expect(isPinch(near)).toBe(false);
    expect(isPinch(far)).toBe(false);
    // Degenerate palm (all points identical) must not divide by zero:
    expect(pinchRatio(blank())).toBe(Infinity);
    expect(isPinch(blank())).toBe(false);
  });

  it("fist detection is scale-invariant: a small open hand is NOT a fist", () => {
    // The old fixed 0.06 threshold misread a hand far from the camera.
    const lm = blank();
    lm[0] = { x: 0.5, y: 0.62, z: 0 }; lm[9] = { x: 0.5, y: 0.58, z: 0 }; // palm 0.04
    lm[5] = { x: 0.48, y: 0.58, z: 0 }; lm[8] = { x: 0.48, y: 0.54, z: 0 };
    lm[12] = { x: 0.5, y: 0.54, z: 0 };
    lm[13] = { x: 0.52, y: 0.58, z: 0 }; lm[16] = { x: 0.52, y: 0.54, z: 0 };
    lm[17] = { x: 0.54, y: 0.58, z: 0 }; lm[20] = { x: 0.54, y: 0.54, z: 0 };
    expect(isFist(lm)).toBe(false); // tips 100% of palm away — extended
  });
});
