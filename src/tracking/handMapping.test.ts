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
