/**
 * Hand-mapping tests (M3): handedness -> panel roles, mirror, swap, velocity.
 * Pure numbers — no camera, no model.
 */
import { describe, expect, it } from "vitest";
import {
  HAND_MAPPING_DEFAULTS,
  mapHandsToPointers,
  type HandObservation,
} from "./handMapping";

function obs(partial: Partial<HandObservation> & { handedness: string | undefined }): HandObservation {
  return {
    confidence: 0.9, x: 0.5, y: 0.5, z: 0,
    fist: false, pinch: false, tMono: 1000,
    ...partial,
  };
}

describe("mapHandsToPointers", () => {
  it("left hand -> ring role, right hand -> strings role", () => {
    const out = mapHandsToPointers(
      [obs({ handedness: "Left", x: 0.2 }), obs({ handedness: "Right", x: 0.8 })],
      new Map(),
    );
    expect(out.map((p) => p.id).sort()).toEqual(["hand-left", "hand-right"]);
  });

  it("mirrors x for a selfie view by default", () => {
    const out = mapHandsToPointers([obs({ handedness: "Left", x: 0.2 })], new Map());
    expect(out[0]!.x).toBeCloseTo(0.8);
  });

  it("swapHands exchanges the panel roles", () => {
    const out = mapHandsToPointers(
      [obs({ handedness: "Left", x: 0.2 })],
      new Map(),
      { ...HAND_MAPPING_DEFAULTS, swapHands: true },
    );
    expect(out[0]!.id).toBe("hand-right");
  });

  it("unknown handedness takes the free role", () => {
    const out = mapHandsToPointers(
      [obs({ handedness: undefined, x: 0.3 }), obs({ handedness: undefined, x: 0.7 })],
      new Map(),
    );
    expect(out.map((p) => p.id).sort()).toEqual(["hand-left", "hand-right"]);
  });

  it("smooths velocity across frames", () => {
    const prev = new Map();
    const cfg = { ...HAND_MAPPING_DEFAULTS, mirrorX: false };
    mapHandsToPointers([obs({ handedness: "Right", x: 0.5, tMono: 1000 })], prev, cfg);
    const out = mapHandsToPointers(
      [obs({ handedness: "Right", x: 0.6, tMono: 1100 })],
      prev,
      cfg,
    );
    // Instant velocity would be 1.0/s; alpha 0.35 gives 0.35 on first move.
    expect(out[0]!.vx).toBeCloseTo(0.35, 5);
  });

  it("drops state for hands that disappear", () => {
    const prev = new Map();
    mapHandsToPointers([obs({ handedness: "Right", x: 0.5, tMono: 1000 })], prev);
    expect(prev.size).toBe(1);
    mapHandsToPointers([], prev);
    expect(prev.size).toBe(0);
  });
});

describe("reach remap + ring gain (play-test: high camera, chord-switch travel)", () => {
  it("reach calibration maps the camera range onto the full panel", () => {
    const cfg = { ...HAND_MAPPING_DEFAULTS, reachYMin: 0.2, reachYMax: 0.6 };
    const mid = mapHandsToPointers(
      [obs({ handedness: "Right", x: 0.5, y: 0.4 })], new Map(), cfg,
    );
    expect(mid[0]!.y).toBeCloseTo(0.5); // centre of the calibrated range
    const above = mapHandsToPointers(
      [obs({ handedness: "Right", x: 0.5, y: 0.9 })], new Map(), cfg,
    );
    expect(above[0]!.y).toBe(1); // beyond the top still reaches the last string
    const below = mapHandsToPointers(
      [obs({ handedness: "Right", x: 0.5, y: 0.05 })], new Map(), cfg,
    );
    expect(below[0]!.y).toBe(0);
  });

  it("ring gain shrinks required travel about the centre", () => {
    const cfg = { ...HAND_MAPPING_DEFAULTS, mirrorX: false, ringGain: 1.4 };
    const near = mapHandsToPointers(
      [obs({ handedness: "Left", x: 0.7, y: 0.5 })], new Map(), cfg,
    );
    expect(near[0]!.x).toBeCloseTo(0.5 + 0.2 * 1.4);
    expect(near[0]!.y).toBeCloseTo(0.5);
  });

  it("clamps the ring cursor inside the annulus (never outside rOuter)", () => {
    const cfg = { ...HAND_MAPPING_DEFAULTS, mirrorX: false, ringGain: 1.4 };
    const far = mapHandsToPointers(
      [obs({ handedness: "Left", x: 0.95, y: 0.5 })], new Map(), cfg,
    );
    // Raw scaled radius would be 0.63; must clamp to RING_CLAMP_R = 0.34.
    expect(Math.hypot(far[0]!.x - 0.5, far[0]!.y - 0.5)).toBeCloseTo(0.34, 5);
  });

  it("gain preserves direction (sector under the cursor is unchanged)", () => {
    const cfg = { ...HAND_MAPPING_DEFAULTS, mirrorX: false, ringGain: 1.4 };
    const p = mapHandsToPointers(
      [obs({ handedness: "Left", x: 0.6, y: 0.7 })], new Map(), cfg,
    );
    const before = Math.atan2(0.7 - 0.5, 0.6 - 0.5);
    const after = Math.atan2(p[0]!.y - 0.5, p[0]!.x - 0.5);
    expect(after).toBeCloseTo(before, 5);
  });

  it("ring gain never touches the strings hand", () => {
    const cfg = { ...HAND_MAPPING_DEFAULTS, mirrorX: false, ringGain: 1.4 };
    const p = mapHandsToPointers(
      [obs({ handedness: "Right", x: 0.7, y: 0.5 })], new Map(), cfg,
    );
    expect(p[0]!.x).toBeCloseTo(0.7);
  });
});

