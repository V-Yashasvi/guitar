/** Landmark tests use synthetic points, without a model or camera. */
import { describe, expect, it } from "vitest";
import {
  depthFromPalm, isFingerExtended, isFist, isPinch, pinchRatio,
  pickPoint, pickPointFor, strumPose,
  type FingerName, type Landmark3D,
} from "./landmarks";

function blank(): Landmark3D[] {
  return Array.from({ length: 21 }, () => ({ x: 0.5, y: 0.5, z: 0 }));
}

describe("strumPose: fist + exactly one finger out", () => {
  /**
   * Build a hand from a per-finger "is it out" map. Palm length is 0.1, so an
   * out finger's tip sits 0.15 above its MCP (1.5x palm) and a folded one 0.04
   * (0.4x) — comfortably either side of the 0.85 threshold.
   */
  function hand(out: Partial<Record<FingerName, boolean>>): Landmark3D[] {
    const lm = new Array(21).fill(null).map(() => ({ x: 0.5, y: 0.5, z: 0 })) as Landmark3D[];
    lm[0] = { x: 0.5, y: 0.6, z: 0 };   // wrist
    lm[1] = { x: 0.45, y: 0.5, z: 0 };  // thumb CMC
    lm[2] = { x: 0.44, y: 0.5, z: 0 };
    for (const mcp of [5, 9, 13, 17]) lm[mcp] = { x: 0.5, y: 0.5, z: 0 };
    const names: FingerName[] = ["thumb", "index", "middle", "ring", "pinky"];
    for (const n of names) {
      const isOut = out[n] ?? false;
      if (n === "thumb") {
        lm[3] = { x: 0.43, y: isOut ? 0.44 : 0.48, z: 0 };
        lm[4] = { x: 0.4, y: isOut ? 0.38 : 0.46, z: 0 };  // 1.2x palm when out
      } else {
        const mcp = { index: 5, middle: 9, ring: 13, pinky: 17 }[n];
        lm[mcp + 1] = { x: 0.5, y: isOut ? 0.45 : 0.48, z: 0 };
        lm[mcp + 2] = { x: 0.5, y: isOut ? 0.4 : 0.47, z: 0 };
        lm[mcp + 3] = { x: 0.5, y: isOut ? 0.35 : 0.46, z: 0 };  // 1.5x vs 0.4x palm
      }
    }
    return lm;
  }

  it("only the index out -> 'down'", () => {
    expect(strumPose(hand({ index: true }))).toBe("down");
  });

  it("only the thumb out -> 'up'", () => {
    expect(strumPose(hand({ thumb: true }))).toBe("up");
  });

  it("index AND thumb out -> 'none' (ambiguous, must not play)", () => {
    expect(strumPose(hand({ index: true, thumb: true }))).toBe("none");
  });

  it("a relaxed open hand -> 'none'", () => {
    expect(strumPose(hand({ index: true, middle: true, ring: true, pinky: true, thumb: true }))).toBe("none");
  });

  it("a plain closed fist -> 'none'", () => {
    expect(strumPose(hand({}))).toBe("none");
  });

  it("index out plus a middle finger out -> 'none' (not a clean pose)", () => {
    expect(strumPose(hand({ index: true, middle: true }))).toBe("none");
  });

  it("the two poses are distinguishable from each other and from 'none'", () => {
    expect(strumPose(hand({ index: true }))).not.toBe(strumPose(hand({ thumb: true })));
    expect(strumPose(hand({}))).not.toBe(strumPose(hand({ index: true })));
  });
});

describe("isFingerExtended", () => {
  it("reads a straight finger as extended and folded ones as not", () => {
    // The regression that motivated this: isFist() cannot tell these apart.
    const fistIndex = new Array(21).fill(null).map(() => ({ x: 0.5, y: 0.5, z: 0 }));
    fistIndex[0] = { x: 0.5, y: 0.6, z: 0 };
    fistIndex[5] = { x: 0.5, y: 0.5, z: 0 };
    fistIndex[8] = { x: 0.5, y: 0.35, z: 0 };   // index straight out
    for (const mcp of [9, 13, 17]) {
      fistIndex[mcp] = { x: 0.5, y: 0.5, z: 0 };
      fistIndex[mcp + 3] = { x: 0.5, y: 0.46, z: 0 }; // others folded
    }
    expect(isFingerExtended(fistIndex, "index")).toBe(true);
    expect(isFingerExtended(fistIndex, "middle")).toBe(false);
    expect(isFingerExtended(fistIndex, "ring")).toBe(false);
    // And this hand IS a fist by the old test — which is exactly why gating on
    // `fist` silenced the strum pose.
    expect(isFist(fistIndex)).toBe(true);
  });
});

describe("pickPointFor: STRICT index-down / thumb-up", () => {
  /** Distinct landmark positions so a crossover is impossible to miss. */
  const lm = new Array(21).fill(null).map(() => ({ x: 0.5, y: 0.5, z: 0 }));
  lm[8] = { x: 0.5, y: 0.30, z: 0 };  // index tip — high on screen
  lm[4] = { x: 0.5, y: 0.45, z: 0 };  // thumb tip  — lower
  lm[0] = { x: 0.5, y: 0.70, z: 0 };  // wrist
  lm[5] = { x: 0.5, y: 0.60, z: 0 };  // index MCP

  it("down (+1) is the INDEX tip and never the thumb", () => {
    expect(pickPointFor(lm, 1).y).toBe(0.30);
    expect(pickPointFor(lm, 1).y).not.toBe(pickPointFor(lm, -1).y);
  });

  it("up (-1) is the THUMB tip and never the index", () => {
    expect(pickPointFor(lm, -1).y).toBe(0.45);
    expect(pickPointFor(lm, -1).y).not.toBe(pickPointFor(lm, 1).y);
  });

  it("unknown (0) uses the neutral palm blend, guessing neither finger", () => {
    const blend = lm[0]!.y * 0.35 + lm[5]!.y * 0.65;
    expect(pickPointFor(lm, 0).y).toBe(blend);
    // Explicitly NOT either fingertip — this is what stops an upstroke from
    // beginning on the index.
    expect(pickPointFor(lm, 0).y).not.toBe(0.30);
    expect(pickPointFor(lm, 0).y).not.toBe(0.45);
  });

  it("the three directions give three distinct points (no silent fallback)", () => {
    const ys = [1, 0, -1].map((d) => pickPointFor(lm, d as -1 | 0 | 1).y);
    expect(new Set(ys).size).toBe(3);
  });
});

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
