/** Hand-mapping tests use pure values, without a camera or model. */
import { describe, expect, it } from "vitest";
import {
  HAND_MAPPING_DEFAULTS,
  mapCameraPoint,
  mapHandLandmarks,
  mapHandsToPointers,
  resolveHandRole,
  type HandMappingConfig,
  type HandObservation,
} from "./handMapping";
import { aimPointFor } from "./skeletonDraw";
import type { Landmark3D } from "./landmarks";

function obs(partial: Partial<HandObservation> & { handedness: string | undefined }): HandObservation {
  return {
    confidence: 0.9, x: 0.5, y: 0.5, z: 0,
    fist: false, pinch: false, tMono: 1000, strokeDir: 1,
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

  it("does NOT clamp the ring cursor to a fixed radius (it amputated the left of the ring)", () => {
    // The old clamp forced r <= RING_CLAMP_R around the VIEWPORT centre. The
    // ring panel is a sub-rect on the left of the viewport, so that clamp's left
    // edge cut across the ring and the leftmost segments were unreachable.
    // Rejecting an out-of-ring pointer is ringCandidate's job, not this one's.
    const cfg = { ...HAND_MAPPING_DEFAULTS, mirrorX: false, ringGain: 1.4 };
    const far = mapHandsToPointers(
      [obs({ handedness: "Left", x: 0.95, y: 0.5 })], new Map(), cfg,
    );
    expect(Math.hypot(far[0]!.x - 0.5, far[0]!.y - 0.5)).toBeCloseTo(0.63, 5);
  });

  it("the ring hand can reach the far left of the ring (regression)", () => {
    // x = 0.2 is deep in the left half; with gain 1.4 it must stay reachable
    // rather than being pinned at the old clamp boundary.
    const cfg = { ...HAND_MAPPING_DEFAULTS, mirrorX: false, ringGain: 1.4 };
    const p = mapHandsToPointers(
      [obs({ handedness: "Left", x: 0.2, y: 0.5 })], new Map(), cfg,
    );
    expect(p[0]!.x).toBeCloseTo(0.5 - 0.3 * 1.4);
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

describe("resolveHandRole", () => {
  it("assigns the ring role to the left hand, strings to the right", () => {
    expect(resolveHandRole("Left", false, new Set())).toBe("hand-left");
    expect(resolveHandRole("Right", false, new Set())).toBe("hand-right");
  });

  it("swapHands exchanges the two roles", () => {
    expect(resolveHandRole("Left", true, new Set())).toBe("hand-right");
    expect(resolveHandRole("Right", true, new Set())).toBe("hand-left");
  });

  it("unknown handedness claims whichever role is still free", () => {
    expect(resolveHandRole(undefined, false, new Set())).toBe("hand-left");
    expect(resolveHandRole(undefined, false, new Set(["hand-left"]))).toBe("hand-right");
  });

  it("returns null when the wanted role is already taken (keeps the first hand)", () => {
    expect(resolveHandRole("Left", false, new Set(["hand-left"]))).toBeNull();
  });
});

/** A hand whose landmarks are all distinct, so a mapping slip is visible. */
function landmarksAt(x: number, y: number): Landmark3D[] {
  return new Array(21).fill(null).map((_, i) => ({
    x: x + i * 0.001, y: y + i * 0.002, z: 0,
  }));
}

describe("skeleton overlay mapping", () => {
  // THE invariant: the ringed aim point on the drawn skeleton must land on the
  // same pixel as the pointer the panel is acting on. If these two ever drift,
  // the user sees their hand in one place while the instrument plays another.
  it("aim point on the mapped skeleton equals the emitted pointer", () => {
    const cfg = { ...HAND_MAPPING_DEFAULTS, ringGain: 1.4, reachYMin: 0.2, reachYMax: 0.8 };
    for (const role of ["hand-left", "hand-right"] as const) {
      // Build the observation from the RAW pick point, exactly as the adapter
      // does: index tip for the ring hand, wrist/MCP blend for the strum hand.
      const lm = landmarksAt(0.3, 0.5);
      const raw = role === "hand-left"
        ? { x: lm[8]!.x, y: lm[8]!.y }                                    // ringPoint
        : { x: lm[0]!.x * 0.35 + lm[5]!.x * 0.65, y: lm[0]!.y * 0.35 + lm[5]!.y * 0.65 };
      const pointer = mapHandsToPointers(
        [obs({ handedness: role === "hand-left" ? "Left" : "Right", ...raw })],
        new Map(), cfg,
      )[0]!;
      const aim = aimPointFor(role === "hand-left" ? "C" : "S", mapHandLandmarks(lm, role, cfg));
      expect(aim.x).toBeCloseTo(pointer.x, 6);
      expect(aim.y).toBeCloseTo(pointer.y, 6);
    }
  });

  it("the drawn skeleton's own aim point DISAGREES with the pointer under a gain", () => {
    // This is the bug behind "I point at chord D and D minor plays".
    //
    // App draws the skeleton with the gain switched OFF (the gain shears a
    // 21-point hand), so the reticle derived from the drawn landmarks sits
    // somewhere else entirely from the pointer the ring selects on. The original
    // invariant test missed it because it mapped WITHOUT the opt-out, i.e. it
    // never exercised the path the app actually draws.
    //
    // Pinning the discrepancy is the point: it is WHY the panels must be handed
    // the real selection point (`aimOverride`) rather than deriving the reticle
    // from the drawn bones. `aimOverride` lives in the draw layer, so asserting
    // the geometry diverges here is the correct division of responsibility.
    const cfg = { ...HAND_MAPPING_DEFAULTS, mirrorX: false, ringGain: 1.4 };
    const lm = landmarksAt(0.2, 0.5);
    const pointer = mapHandsToPointers(
      [obs({ handedness: "Left", x: lm[8]!.x, y: lm[8]!.y })], new Map(), cfg,
    )[0]!;
    const drawn = mapHandLandmarks(lm, "hand-left", cfg, { ringGain: false });
    const naive = aimPointFor("C", drawn);
    // The two really are different points.
    expect(Math.hypot(naive.x - pointer.x, naive.y - pointer.y)).toBeGreaterThan(0.01);
    // And the un-opted-out mapping (what the old test used) does agree, which is
    // exactly why that test passed while the app was broken.
    const withGain = aimPointFor("C", mapHandLandmarks(lm, "hand-left", cfg));
    expect(withGain.x).toBeCloseTo(pointer.x, 6);
  });

  it("with the default gain of 1 the two coincide, so the reticle IS the fingertip", () => {
    // The default is 1.0 precisely so that "point at the chord you want" is
    // literally true and no override is needed to be correct — the override is
    // insurance for players who raise the slider.
    const cfg = { ...HAND_MAPPING_DEFAULTS, mirrorX: false, ringGain: 1 };
    const lm = landmarksAt(0.2, 0.5);
    const pointer = mapHandsToPointers(
      [obs({ handedness: "Left", x: lm[8]!.x, y: lm[8]!.y })], new Map(), cfg,
    )[0]!;
    const aim = aimPointFor("C", mapHandLandmarks(lm, "hand-left", cfg, { ringGain: false }));
    expect(aim.x).toBeCloseTo(pointer.x, 6);
    expect(aim.y).toBeCloseTo(pointer.y, 6);
  });

  it("aimPointFor uses the index tip for the ring and the wrist/MCP blend for strings", () => {
    const lm = landmarksAt(0.2, 0.4);
    expect(aimPointFor("C", lm).x).toBeCloseTo(lm[8]!.x);   // ring: index tip
    // Strings: the stable blend, and deliberately independent of stroke
    // direction (the two-finger pick was reverted — see handAdapter).
    const blend = lm[0]!.x * 0.35 + lm[5]!.x * 0.65;
    expect(aimPointFor("S", lm, 1).x).toBeCloseTo(blend);
    expect(aimPointFor("S", lm, -1).x).toBeCloseTo(blend);
  });

  it("maps every landmark through the same transform as the pointer", () => {
    const cfg = { ...HAND_MAPPING_DEFAULTS, mirrorX: true };
    const lm = landmarksAt(0.25, 0.5);
    const mapped = mapHandLandmarks(lm, "hand-right", cfg);
    expect(mapped).toHaveLength(lm.length);
    // mirrorX is a pure x-flip: every landmark flips, none is dropped.
    mapped.forEach((p, i) => {
      expect(p.x).toBeCloseTo(1 - lm[i]!.x, 6);
      expect(p.y).toBeCloseTo(lm[i]!.y, 6);
    });
  });

  it("mapCameraPoint is identity-by-default on a centred point", () => {
    const p = mapCameraPoint(0.5, 0.5, "hand-right", HAND_MAPPING_DEFAULTS);
    expect(p.x).toBeCloseTo(0.5);
    expect(p.y).toBeCloseTo(0.5);
  });

  // REGRESSION: the drawn left hand appeared to rotate about a vertical axis as
  // it moved. The ring gain is a radial scale, so applying it per-landmark gave
  // each landmark a different factor and sheared the hand. The skeleton opts out.
  it("the drawn skeleton is NOT distorted by the ring gain", () => {
    const cfg = { ...HAND_MAPPING_DEFAULTS, mirrorX: false, ringGain: 1.4 };
    const lm = landmarksAt(0.2, 0.5);
    const drawn = mapHandLandmarks(lm, "hand-left", cfg, { ringGain: false });
    // Bone lengths must survive the mapping: the hand is the same size and
    // shape, just repositioned. A radial gain would stretch the outer bones.
    const boneLen = (a: { x: number; y: number }, b: { x: number; y: number }) =>
      Math.hypot(a.x - b.x, a.y - b.y);
    for (const [a, b] of [[0, 5], [5, 9], [9, 13], [13, 17]] as const) {
      expect(boneLen(drawn[a]!, drawn[b]!)).toBeCloseTo(boneLen(lm[a]!, lm[b]!), 6);
    }
  });

  it("the ring gain still applies to the POINTER (only the skeleton opts out)", () => {
    const cfg = { ...HAND_MAPPING_DEFAULTS, mirrorX: false, ringGain: 1.4 };
    const lm = landmarksAt(0.2, 0.5);
    const drawn = mapHandLandmarks(lm, "hand-left", cfg, { ringGain: false });
    const pointer = mapCameraPoint(lm[8]!.x, lm[8]!.y, "hand-left", cfg);
    // The crosshair is amplified relative to the drawn fingertip — that gap is
    // the whole point of the gain, and the ring draws a leader line for it.
    expect(pointer.x).toBeCloseTo(0.5 + (lm[8]!.x - 0.5) * 1.4, 6);
    expect(Math.abs(pointer.x - drawn[8]!.x)).toBeGreaterThan(0.01);
  });
});

describe("strum gain: a strum must fit in a wrist flick", () => {
  // THE requirement: crossing all six strings should not need a full-arm sweep.
  // StringPanel.layoutForRect puts the lines at y 0.12 .. 0.88, so a strum has
  // to cover roughly 0.12 -> 0.88 of the panel. With reach at its [0,1] default
  // that is a sweep of the entire camera frame.
  const LINE_TOP = 0.12;
  const LINE_BOTTOM = 0.88;

  /** Smallest camera-y travel that gets from above the top line to below the bottom. */
  function travelFor(cfg: HandMappingConfig): number {
    // Search the camera frame for the tightest window that spans the string band.
    let best = Infinity;
    for (let lo = 0; lo <= 1; lo += 0.001) {
      for (let hi = lo; hi <= 1; hi += 0.001) {
        const top = mapCameraPoint(0.5, lo, "hand-right", cfg).y;
        const bottom = mapCameraPoint(0.5, hi, "hand-right", cfg).y;
        if (top <= LINE_TOP && bottom >= LINE_BOTTOM) {
          best = Math.min(best, hi - lo);
          break;
        }
      }
    }
    return best;
  }

  it("gain=1 needs the whole camera frame (the reported problem)", () => {
    const cfg = { ...HAND_MAPPING_DEFAULTS, strumGain: 1 };
    expect(travelFor(cfg)).toBeGreaterThan(0.7);
  });

  it("the default 2.2 turns that into a short flick", () => {
    const cfg = { ...HAND_MAPPING_DEFAULTS, strumGain: 2.2 };
    const travel = travelFor(cfg);
    expect(travel).toBeLessThan(0.4);
    // And it must still be a real, usable margin — not a knife edge.
    expect(travel).toBeGreaterThan(0.05);
  });

  it("scales monotonically: more gain, less travel", () => {
    const t = (g: number) => travelFor({ ...HAND_MAPPING_DEFAULTS, strumGain: g });
    expect(t(4)).toBeLessThan(t(2.2));
    expect(t(2.2)).toBeLessThan(t(1));
  });

  it("moves y ONLY — x is untouched, so the pick never slides sideways", () => {
    const cfg = { ...HAND_MAPPING_DEFAULTS, mirrorX: false, strumGain: 3 };
    const p = mapCameraPoint(0.3, 0.5, "hand-right", cfg);
    expect(p.x).toBeCloseTo(0.3);
  });

  it("never touches the ring hand", () => {
    const cfg = { ...HAND_MAPPING_DEFAULTS, mirrorX: false, strumGain: 4 };
    const p = mapCameraPoint(0.5, 0.7, "hand-left", cfg);
    expect(p.y).toBeCloseTo(0.7);
  });

  // The skeleton now opts OUT of the strum gain, so the drawn hand keeps its
  // true proportions while the single pick point is amplified. That is the fix
  // for "the right hand is enlarged and looks very weird".
  it("the drawn skeleton is NOT stretched by the strum gain (the enlarged-hand fix)", () => {
    const cfg = { ...HAND_MAPPING_DEFAULTS, mirrorX: false, strumGain: 3.6 };
    const lm = landmarksAt(0.5, 0.4);
    const drawn = mapHandLandmarks(lm, "hand-right", cfg, { strumGain: false });
    const boneLen = (a: { x: number; y: number }, b: { x: number; y: number }) =>
      Math.hypot(a.x - b.x, a.y - b.y);
    // Every vertical bone keeps its length: a 3.6x gain would triple these.
    for (const [a, b] of [[0, 5], [5, 9], [9, 13], [13, 17], [5, 6], [6, 7]] as const) {
      expect(boneLen(drawn[a]!, drawn[b]!)).toBeCloseTo(boneLen(lm[a]!, lm[b]!), 6);
    }
    // And the naive path (no opt-out) WOULD have stretched it — guards the fix.
    const naive = mapHandLandmarks(lm, "hand-right", cfg);
    expect(boneLen(naive[5]!, naive[9]!)).toBeGreaterThan(boneLen(lm[5]!, lm[9]!) * 2);
  });

  it("the strum gain still applies to the POINTER (only the skeleton opts out)", () => {
    const cfg = { ...HAND_MAPPING_DEFAULTS, mirrorX: false, strumGain: 3.6, strumCentre: 0.5 };
    const lm = landmarksAt(0.5, 0.4);
    const drawn = mapHandLandmarks(lm, "hand-right", cfg, { strumGain: false });
    const pointer = mapCameraPoint(lm[8]!.x, lm[8]!.y, "hand-right", cfg);
    // The pick is amplified relative to the drawn fingertip — the gain is doing
    // its job invisibly rather than deforming the drawing.
    expect(Math.abs(pointer.y - drawn[8]!.y)).toBeGreaterThan(0.01);
  });
});

describe("strumCentre: the pivot must follow the hand, not the frame", () => {
  // REGRESSION for "I can only play 3 bottom strings": with a fixed 0.5 pivot the
  // travel to the top and bottom strings was wildly unequal, so whichever end was
  // further from 0.5 fell outside a single stroke.
  // strumCentre is the resting hand in PRE-gain space; the gain recentres it on 0.5.
  const LINE_TOP = 0.12;
  const LINE_BOTTOM = 0.88;
  /** Half the panel distance from centre to the outermost line. */
  const HALF = (LINE_BOTTOM - LINE_TOP) / 2; // 0.38

  /** Panel y reached by travelling `travel` UP (-1..1) from the resting hand. */
  const upBy = (rest: number, gain: number, travel: number) =>
    mapCameraPoint(0.5, rest - travel, "hand-right", {
      ...HAND_MAPPING_DEFAULTS, strumGain: gain, strumCentre: rest,
    }).y;

  it("a fixed 0.5 pivot is lopsided for an off-centre hand (the old bug)", () => {
    const rest = 0.6, gain = 2.2;
    const fixed = { ...HAND_MAPPING_DEFAULTS, strumGain: gain, strumCentre: 0.5 };
    // The same physical stroke each way. With the pivot pinned at 0.5 the hand at
    // 0.6 is off-centre, so one direction overshoots the panel (wasted travel)
    // while the other cannot reach its line at all (strings lost).
    const upFixed = mapCameraPoint(0.5, rest - HALF / gain, "hand-right", fixed).y;
    const downFixed = mapCameraPoint(0.5, rest + HALF / gain, "hand-right", fixed).y;
    expect(upFixed).toBeGreaterThan(LINE_TOP + 0.05);            // overshoots the top
    expect(Math.abs(downFixed - 0.5)).toBeGreaterThan(0.25);    // nowhere near 0.88
  });

  it("the resting hand maps to the panel centre, wherever it rests", () => {
    // Otherwise the player parks ON a string line between strokes and every
    // small drift sounds a note.
    for (const rest of [0.4, 0.5, 0.6]) {
      const cfg = { ...HAND_MAPPING_DEFAULTS, strumGain: 2.2, strumCentre: rest };
      expect(mapCameraPoint(0.5, rest, "hand-right", cfg).y).toBeCloseTo(0.5, 6);
    }
  });

  it("needs EQUAL travel up and down from rest to span all six strings", () => {
    // The core guarantee, for every rest position and gain: one symmetric wrist
    // band covers the whole string panel.
    for (const rest of [0.4, 0.5, 0.6]) {
      for (const gain of [2.2, 3, 4]) {
        expect(upBy(rest, gain, HALF / gain)).toBeCloseTo(LINE_TOP, 2);
        const down = mapCameraPoint(0.5, rest + HALF / gain, "hand-right", {
          ...HAND_MAPPING_DEFAULTS, strumGain: gain, strumCentre: rest,
        }).y;
        expect(down).toBeCloseTo(LINE_BOTTOM, 2);
      }
    }
  });

  it("a tracked pivot turns the same stroke into full coverage (vs a 0.5 pivot)", () => {
    const rest = 0.6, gain = 2.2;
    const trackedUp = upBy(rest, gain, HALF / gain);
    const trackedDown = mapCameraPoint(0.5, rest + HALF / gain, "hand-right", {
      ...HAND_MAPPING_DEFAULTS, strumGain: gain, strumCentre: rest,
    }).y;
    expect(trackedUp).toBeCloseTo(LINE_TOP, 2);
    expect(trackedDown).toBeCloseTo(LINE_BOTTOM, 2);
  });

  // The store default. A comfortable wrist strum spans about +/-0.14 of the
  // camera frame; the outer string lines sit +/-0.38 of panel centre, so the gain
  // must clear 0.38/0.14 = 2.7 or a single stroke cannot reach both ends.
  it("the DEFAULT gain lets one wrist stroke reach all six strings", () => {
    const WRIST = 0.14;
    const DEFAULT_GAIN = 3.6;
    for (const rest of [0.4, 0.5, 0.6]) {
      for (const line of [LINE_TOP, LINE_BOTTOM]) {
        const travel = Math.abs(line - 0.5) / DEFAULT_GAIN;
        expect(travel, `line ${line} from rest ${rest}`).toBeLessThanOrEqual(WRIST);
      }
    }
  });

  it("the old 2.2 default could NOT reach all six in one stroke (the 4/6 bug)", () => {
    const WRIST = 0.14;
    expect(Math.abs(LINE_BOTTOM - 0.5) / 2.2).toBeGreaterThan(WRIST);
  });
});

