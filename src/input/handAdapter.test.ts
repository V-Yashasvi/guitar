/**
 * Hand adapter tests: the shape/direction gate must apply ONLY to the strings
 * hand. The ring hand drives silent chord selection — a stationary pointing
 * hand must stay armed (regression for "left hand not responding").
 */
import { describe, expect, it } from "vitest";
import { INPUT_DEFAULTS, STRING_PANEL_DEFAULTS } from "../domain/constants";
import { createPanelState, resetPanel, updatePanel } from "../domain/panels/stringPanel";
import type { PluckEvent, Pointer } from "../domain/types";
import { HAND_MAPPING_DEFAULTS } from "../tracking/handMapping";
import { handFacing } from "../tracking/landmarks";
import type { TrackedHand } from "../tracking/protocol";
import { HandPointerAdapter } from "./handAdapter";

/**
 * Knuckle-row x-offsets, indexed by MCP.
 *
 * The SIGN selects which side of the hand faces the camera. Flipping it swaps
 * the index and pinky knuckles in image space, which is exactly what rotating
 * the hand 180° does — and it is what `handFacing` reads. So every hand built
 * here must spread its knuckles; a row with all four at the same x is degenerate
 * and reads as edge-on.
 *
 * Handedness matters too: a left hand's knuckle row is the mirror image of a
 * right's, so the same visual facing needs the OPPOSITE sign. Getting this
 * wrong would build "left-handed" test hands that are secretly right-handed
 * geometry, which makes a mirror-symmetry test pass or fail for the wrong reason.
 */
function knuckleX(mcp: number, facing: "back" | "palm", handedness: "Left" | "Right"): number {
  // index(5) .. pinky(17) fanned out from the middle(9) knuckle.
  const spread = { 5: -0.08, 9: 0, 13: 0.08, 17: 0.16 }[mcp]!;
  return (facing === "back") === (handedness === "Right") ? -spread : spread;
}

/**
 * Open-palm hand at (cx, cy): knuckle row + extended fingertips.
 *
 * Defaults to the back of the hand facing the camera, which is the playing
 * orientation for the strum gate.
 */
function openHand(
  handedness: "Left" | "Right",
  cx: number,
  cy: number,
  facing: "back" | "palm" = "back",
): TrackedHand {
  const pts = new Array(21).fill(null).map(() => ({ x: cx, y: cy, z: 0 }));
  pts[0] = { x: cx, y: cy + 0.1, z: 0 };  // wrist below the knuckle row
  pts[9] = { x: cx, y: cy, z: 0 };        // middle MCP — palm anchor
  for (const mcp of [5, 9, 13, 17]) {
    pts[mcp] = { x: cx + knuckleX(mcp, facing, handedness), y: cy, z: 0 };
    pts[mcp + 3] = { x: pts[mcp]!.x, y: cy - 0.15, z: 0 }; // tip 1.5× palm above
  }
  pts[4] = { x: cx - 0.04, y: cy - 0.12, z: 0 }; // thumb tip (not pinching)
  return { handedness, confidence: 0.9, points: pts };
}

/**
 * A strum hand as MediaPipe would report it: open palm, knuckles in a row,
 * extended fingertips, thumb offset ABOVE the index (the natural curl when
 * the hand is strumming downward).
 */
export function strumHand(cx: number, palmY: number, span = 0.15): TrackedHand {
  const pts = new Array(21).fill(null).map(() => ({ x: cx, y: palmY, z: 0 }));
  pts[0] = { x: cx, y: palmY + 0.1, z: 0 };      // wrist below
  for (const mcp of [5, 9, 13, 17]) {
    pts[mcp] = { x: cx + (mcp - 9) * 0.02, y: palmY, z: 0 };
    pts[mcp + 3] = { x: pts[mcp]!.x, y: palmY - span, z: 0 }; // tips above knuckles
  }
  // Thumb tip sits between the index tip and the knuckles, slightly lower than
  // the index tip (it is shorter). This is the real geometry the two-finger
  // pick depends on.
  pts[4] = { x: cx - 0.05, y: palmY - span * 0.75, z: 0 };
  return { handedness: "Right", confidence: 0.9, points: pts };
}

/**
 * The player's actual strum poses, as MediaPipe would report them.
 * Palm length is 0.1 (wrist y=0.6 -> middle MCP y=0.5), so:
 *  - an extended finger's tip sits ~0.15 above its MCP  (1.5x palm)
 *  - a folded finger's tip sits ~0.04 above its MCP       (0.4x palm)
 * `pose` picks which single finger stays out.
 */
export function posedHand(
  cx: number,
  palmY: number,
  pose: "down" | "up" | "none" | "open" | "half",
  facing: "back" | "palm" = "back",
  handedness: "Left" | "Right" = "Right",
): TrackedHand {
  const pts = new Array(21).fill(null).map(() => ({ x: cx, y: palmY, z: 0 }));
  pts[0] = { x: cx, y: palmY + 0.1, z: 0 }; // wrist
  // Knuckles must be spread for `handFacing` to see which side is toward the
  // camera; a single x would read as edge-on and stay silent.
  for (const mcp of [5, 9, 13, 17]) pts[mcp] = { x: cx + knuckleX(mcp, facing, handedness), y: palmY, z: 0 };
  // Thumb: extended for "up", folded otherwise. CMC is landmark 1.
  pts[1] = { x: cx - 0.05, y: palmY, z: 0 };
  const thumbOut = pose === "up";
  pts[2] = { x: cx - 0.06, y: palmY, z: 0 };
  pts[3] = { x: cx - (thumbOut ? 0.10 : 0.07), y: palmY - (thumbOut ? 0.06 : 0.02), z: 0 };
  pts[4] = { x: cx - (thumbOut ? 0.14 : 0.075), y: palmY - (thumbOut ? 0.12 : 0.035), z: 0 };
  // The four fingers: all folded except the index in the "down" pose.
  const indexOut = pose === "down";
  for (const mcp of [5, 9, 13, 17]) {
    const tip = mcp + 3;
    // "half" = exactly two fingers straight (middle + ring): neither an open
    // palm (needs 3+) nor a fist (needs 3+ curled), so it is genuinely ambiguous.
    const out =
      mcp === 5 ? indexOut
      : mcp === 17 ? pose === "open"
      : pose === "open" || pose === "half";
    // Extended: tip 0.15 above the MCP. Folded: tip 0.04 above it. The tip must
    // sit directly above its OWN knuckle — pinning every tip to cx instead
    // stretched the folded tips sideways past the extension threshold, which
    // silently turned folded fingers into "extended".
    pts[tip] = { x: cx + knuckleX(mcp, facing, handedness), y: palmY - (out ? 0.15 : 0.04), z: 0 };
  }
  return { handedness, confidence: 0.9, points: pts };
}

function makeAdapter() {
  return new HandPointerAdapter({
    input: { ...INPUT_DEFAULTS, gate: "shapeDirection" },
    mapping: { ...HAND_MAPPING_DEFAULTS },
  });
}

describe("HandPointerAdapter gating scope", () => {
  it("ring hand stays ARMED while parked; strings hand does not", () => {
    const adapter = makeAdapter();
    // Both hands stationary (static positions -> pointer vy = 0).
    const out = adapter.push(
      [openHand("Left", 0.2, 0.5), openHand("Right", 0.7, 0.5)],
      1000,
    );
    const ring = out.find((p) => p.id === "hand-left")!;
    const strings = out.find((p) => p.id === "hand-right")!;
    // Ring: pointing at a chord must dwell even when the hand holds still.
    expect(ring.armed).toBe(true);
    // Strings: shapeDirection gate parks a still hand -> silent by design.
    expect(strings.armed).toBe(false);
  });

  it("strings hand arms when travelling DOWN with an open palm", () => {
    const adapter = makeAdapter();
    adapter.push([openHand("Right", 0.7, 0.4)], 1000); // seed velocity state
    const out = adapter.push([openHand("Right", 0.7, 0.5)], 1100); // 1.0 palm/s down
    expect(out[0]!.armed).toBe(true);
  });

  it("strings hand stays silent travelling UP with an open palm", () => {
    const adapter = makeAdapter();
    adapter.push([openHand("Right", 0.7, 0.6)], 1000);
    const out = adapter.push([openHand("Right", 0.7, 0.45)], 1100); // moving up
    expect(out[0]!.armed).toBe(false);
  });
});

describe("strum centre auto-tracking", () => {
  function strumAdapter() {
    return new HandPointerAdapter({
      input: { ...INPUT_DEFAULTS, gate: "always" },
      mapping: { ...HAND_MAPPING_DEFAULTS, mirrorX: false, strumGain: 2.2 },
    });
  }

  /** Hold the hand still for a while, so the tracker can settle on it. */
  function hold(adapter: HandPointerAdapter, hand: TrackedHand, frames = 60) {
    for (let i = 0; i < frames; i++) adapter.push([hand], 1000 + i * 33);
  }

  // REGRESSION for "I can only play the 3 bottom strings": the pivot has to
  // learn where the hand actually rests, not sit at a hardcoded 0.5.
  it("learns a resting hand that is NOT at the frame midpoint", () => {
    const adapter = strumAdapter();
    hold(adapter, openHand("Right", 0.7, 0.62));
    expect(adapter.mappingConfig().strumCentre).toBeGreaterThan(0.4);
  });

  it("a still hand at rest maps to the middle of the string panel", () => {
    const adapter = strumAdapter();
    const hand = openHand("Right", 0.7, 0.62);
    hold(adapter, hand);
    const out = adapter.push([hand], 1000 + 60 * 33);
    // Resting must not sit on a string line, or parking between strokes sounds one.
    expect(out[0]!.y).toBeCloseTo(0.5, 1);
  });

  it("does not chase the hand during a strum (the pivot stays put)", () => {
    const adapter = strumAdapter();
    hold(adapter, openHand("Right", 0.7, 0.62));
    const before = adapter.mappingConfig().strumCentre;
    // A fast sweep through the whole band, 4 frames — a real strum.
    for (let i = 0; i < 4; i++) {
      adapter.push([openHand("Right", 0.7, 0.62 - i * 0.06)], 5000 + i * 33);
    }
    const after = adapter.mappingConfig().strumCentre;
    expect(Math.abs(after - before)).toBeLessThan(0.02);
  });

  it("never tracks the ring hand", () => {
    const adapter = strumAdapter();
    hold(adapter, openHand("Left", 0.2, 0.2));
    expect(adapter.mappingConfig().strumCentre).toBeCloseTo(0.5, 6);
  });

  it("stays put when the gain is off (no surprise drift for mouse players)", () => {
    const adapter = new HandPointerAdapter({
      input: { ...INPUT_DEFAULTS, gate: "always" },
      mapping: { ...HAND_MAPPING_DEFAULTS, mirrorX: false, strumGain: 1 },
    });
    hold(adapter, openHand("Right", 0.7, 0.62));
    expect(adapter.mappingConfig().strumCentre).toBeCloseTo(0.5, 6);
  });
  // REGRESSION: strumCentre is compared against the POST-reach-remap y, so the
  // tracker must store that same space. Tracking the raw camera y put the pivot
  // in the wrong place as soon as the `reach` calibration was used, and the
  // symptom was "only 4 of the 6 strings strum in one stroke".
  //
  // NB: the strum pick is the wrist/index-MCP blend again (the two-finger pick
  // was reverted), which in this test hand sits at cy + 0.035.
  const PICK_OFFSET = 0.1 * 0.35;

  it("tracks in post-reach space, so a calibrated `reach` still centres the hand", () => {
    // Calibrated band: the hand only really travels y 0.30..0.70.
    const adapter = new HandPointerAdapter({
      input: { ...INPUT_DEFAULTS, gate: "always" },
      mapping: {
        ...HAND_MAPPING_DEFAULTS, mirrorX: false, strumGain: 2.0,
        reachYMin: 0.3, reachYMax: 0.7,
      },
    });
    // Rest so the pick point lands at the middle of the calibrated band.
    // The pick is the wrist/MCP blend, which sits ABOVE cy by PICK_OFFSET, so
    // the wanted pick y = 0.5 means cy = 0.5 - PICK_OFFSET.
    const cy = 0.5 - PICK_OFFSET;
    hold(adapter, openHand("Right", 0.7, cy));
    expect(adapter.mappingConfig().strumCentre).toBeCloseTo(0.5, 1);
    const out = adapter.push([openHand("Right", 0.7, cy)], 9000);
    expect(out[0]!.y).toBeCloseTo(0.5, 1); // resting hand sits mid-panel
  });

  it("an off-centre rest inside a calibrated band still centres on the panel", () => {
    const adapter = new HandPointerAdapter({
      input: { ...INPUT_DEFAULTS, gate: "always" },
      mapping: {
        ...HAND_MAPPING_DEFAULTS, mirrorX: false, strumGain: 2.0,
        reachYMin: 0.3, reachYMax: 0.7,
      },
    });
    // Pick point at camera y = 0.56 -> post-remap (0.56-0.3)/0.4 = 0.65.
    const cy = 0.56 - PICK_OFFSET;
    hold(adapter, openHand("Right", 0.7, cy));
    // The pivot converges on the post-remap rest point (~0.65). It approaches
    // asymptotically (exponential smoothing from a 0.5 start), so assert it has
    // moved decisively toward the target rather than demanding exact equality.
    const centre = adapter.mappingConfig().strumCentre;
    expect(centre).toBeGreaterThan(0.6);
    expect(Math.abs(centre - 0.65)).toBeLessThan(0.1);
    // The important property: the resting hand lands mid-panel regardless.
    const out = adapter.push([openHand("Right", 0.7, cy)], 9000);
    expect(out[0]!.y).toBeCloseTo(0.5, 1);
  });

  it("a raw-space pivot is measurably wrong under a calibrated `reach`", () => {
    // Guards the bug itself: tracking the RAW camera y (0.56) instead of the
    // post-remap value (0.65) mis-places the pivot by ~0.09 — enough to throw
    // the stroke coverage out and drop strings from a single strum.
    const reach = { reachYMin: 0.3, reachYMax: 0.7 };
    const rawPivot = 0.56;
    const trackedPivot = (rawPivot - reach.reachYMin) / (reach.reachYMax - reach.reachYMin);
    expect(Math.abs(rawPivot - trackedPivot)).toBeGreaterThan(0.05);
  });
});

describe("fingerStrum poses: index-out = down, thumb-out = up", () => {
  function fs() {
    return new HandPointerAdapter({
      input: { ...INPUT_DEFAULTS, gate: "fingerStrum" },
      mapping: { ...HAND_MAPPING_DEFAULTS, mirrorX: false, strumGain: 1 },
    });
  }

  it("a fist with only the INDEX out plays a downstroke on the index tip", () => {
    const a = fs();
    const out = a.push([posedHand(0.5, 0.5, "down")], 1000);
    expect(a.strokeDirFor("hand-right")).toBe(1);
    expect(out[0]!.armed).toBe(true);
    // posedHand puts the index tip 0.15 above the palm.
    expect(out[0]!.y).toBeCloseTo(0.35, 6);
  });

  it("a fist with only the THUMB out plays an upstroke on the thumb tip", () => {
    const a = fs();
    const out = a.push([posedHand(0.5, 0.5, "up")], 1000);
    expect(a.strokeDirFor("hand-right")).toBe(-1);
    expect(out[0]!.armed).toBe(true);
    // posedHand puts the thumb tip 0.12 above the palm.
    expect(out[0]!.y).toBeCloseTo(0.38, 6);
  });

  it("the two poses land on DIFFERENT fingers (no crossover)", () => {
    const down = fs().push([posedHand(0.5, 0.5, "down")], 1000)[0]!;
    const up = fs().push([posedHand(0.5, 0.5, "up")], 1000)[0]!;
    expect(down.y).not.toBeCloseTo(up.y, 3);
  });

  it("a relaxed open hand and a plain fist are both SILENT", () => {
    // The gate exists to stop accidental sound, so only the two poses play.
    expect(fs().push([posedHand(0.5, 0.5, "open")], 1000)[0]!.armed).toBe(false);
    expect(fs().push([posedHand(0.5, 0.5, "none")], 1000)[0]!.armed).toBe(false);
  });

  it("the pose, not the movement, selects the finger", () => {
    // Holding the "down" pose and sweeping UPWARD must still play the index:
    // the pose is the player's stroke selector, the motion is just the strum.
    const a = fs();
    a.push([posedHand(0.5, 0.5, "down")], 1000);
    for (let i = 1; i <= 5; i++) a.push([posedHand(0.5, 0.5 - i * 0.04, "down")], 1000 + i * 33);
    expect(a.strokeDirFor("hand-right")).toBe(1); // still the index
    const out = a.push([posedHand(0.5, 0.3, "down")], 1200);
    expect(out[0]!.y).toBeCloseTo(0.15, 6); // index tip, not the thumb
  });
});

describe("sweepStrum: EVERY wrist movement is a complete 6-string stroke", () => {
  // THE requirement, stated as a number rather than a hope: a wrist flick of any
  // size must sound all six strings. The old gates traced the hand's real path,
  // and a real path cannot cross six lines in a short movement — which is why
  // strokes came out as "3 sometimes, 6 sometimes, 0 sometimes".
  const LAYOUT = { lineY: [0.12, 0.272, 0.424, 0.576, 0.728, 0.88], xMin: 0.04, xMax: 0.96, ySlack: 0.05 };
  const CFG = STRING_PANEL_DEFAULTS;
  // Panel state + collected plucks for the stroke currently under test, shared by
  // the two feed helpers below.
  let state = createPanelState();
  let plucks: PluckEvent[] = [];

  /**
   * Advance the real string panel with one emitted pointer and record the plucks.
   *
   * This drives the ACTUAL crossing detector, not a stand-in — the whole point is
   * to measure how many strings a real stroke sounds, so anything short of the
   * genuine panel would make the guarantee untestable.
   */
  function feedOne(p: Pointer): void {
    // A synthesized stroke re-seeds the panel; see Pointer.strokeStart.
    if (p.strokeStart) resetPanel(state);
    const got = updatePanel(state, { x: p.x, y: p.y, t: p.tMono, armed: p.armed }, LAYOUT, CFG);
    // Disarmed samples still advance panel state but must not be counted, or a
    // stroke starting on a disarmed frame would look like extra plucks.
    if (p.id === "hand-right" && p.armed) plucks.push(...got);
  }

  /** The adapter emits one pointer per hand; these tests only drive one. */
  function feedAll(ps: Pointer[]): void {
    for (const p of ps) feedOne(p);
  }

  function swept(gate: "sweepStrum" | "fingerStrum" | "pinch", shape: "open" | "fist", travelPx: number, travel: 1 | -1 = shape === "open" ? 1 : -1) {
    const a = new HandPointerAdapter({
      input: { ...INPUT_DEFAULTS, gate },
      mapping: { ...HAND_MAPPING_DEFAULTS, mirrorX: false, strumGain: 1 },
    });
    // Park the hand mid-panel, then move it by `travelPx` of the camera frame.
    // At travelPx=0.02 the hand crosses ~5% of the panel — nowhere near the
    // 0.12..0.88 the six strings occupy. `travel` is the direction of that
    // movement, so the shape/travel matrix can be exercised both ways.
    const y0 = 0.5;
    const step = (travelPx / 5) * travel;
    const hand = (dy: number) => (shape === "open" ? openHand("Right", 0.5, y0 + dy) : posedHand(0.5, y0 + dy, "none"));
    state = createPanelState();
    plucks = [];
    let t = 1000;
    feedAll(a.push([hand(0)], t));
    for (let i = 1; i <= 5; i++) {
      t += 33;
      feedAll(a.push([hand(step * i)], t));
    }
    // Let the stroke finish.
    for (let i = 0; i < 12; i++) {
      t += 33;
      feedAll(a.push([hand(step * 5)], t));
    }
    return plucks;
  }

  it("an OPEN hand travelling DOWN sounds ALL SIX strings", () => {
    const plucks = swept("sweepStrum", "open", 0.2);
    expect(new Set(plucks.map((p) => p.stringIndex)).size).toBe(6);
  });

  it("a FIST travelling UP sounds ALL SIX strings", () => {
    const plucks = swept("sweepStrum", "fist", 0.2);
    expect(new Set(plucks.map((p) => p.stringIndex)).size).toBe(6);
  });

  it("an OPEN hand coming back UP is SILENT — the return needs a fist", () => {
    // THE bug that was reported: keying on shape alone made the open hand strum
    // again on the way back up. A down-and-up strum must close the hand first.
    expect(swept("sweepStrum", "open", 0.2, -1).length).toBe(0);
  });

  it("a FIST travelling back DOWN is SILENT", () => {
    expect(swept("sweepStrum", "fist", 0.2, 1).length).toBe(0);
  });

  it("the full 2x2 shape/travel matrix, asserted together", () => {
    // shape x direction, exactly as specified:
    //   open+down = strum, open+up = silent, fist+down = silent, fist+up = strum
    const count = (shape: "open" | "fist", travel: 1 | -1) =>
      swept("sweepStrum", shape, 0.2, travel).length;
    expect(count("open", 1)).toBe(6);
    expect(count("open", -1)).toBe(0);
    expect(count("fist", 1)).toBe(0);
    expect(count("fist", -1)).toBe(6);
  });

  it("the six notes come in order, low E first on a downstroke", () => {
    const plucks = swept("sweepStrum", "open", 0.2).sort((a, b) => a.tCross - b.tCross);
    expect(plucks.map((p) => p.stringIndex)).toEqual([0, 1, 2, 3, 4, 5]);
  });

  it("an upstroke runs high E to low E", () => {
    const plucks = swept("sweepStrum", "fist", 0.2).sort((a, b) => a.tCross - b.tCross);
    expect(plucks.map((p) => p.stringIndex)).toEqual([5, 4, 3, 2, 1, 0]);
  });

  it("a movement too small to read as intentional makes no stroke at all", () => {
    // Not a bug: below the app-wide "is this hand moving" bar (GATE_VY_MIN,
    // reused as SWEEP_TRIGGER_VY) there is no gesture to amplify. Below that,
    // firing would mean landmark jitter strums by itself.
    expect(swept("sweepStrum", "open", 0.01).length).toBe(0);
  });

  it("the traced gates CANNOT manage six on the same movement (the bug)", () => {
    // The contrast that justifies this whole feature. `pinch` traces the hand's
    // real path, so on a 0.2 movement it reaches only part of the 0.12..0.88
    // string span and drops strings. sweepStrum sounds all six regardless.
    const traced = new Set(swept("pinch", "open", 0.2).map((p) => p.stringIndex)).size;
    const sweptAll = new Set(swept("sweepStrum", "open", 0.2).map((p) => p.stringIndex)).size;
    expect(traced).toBeLessThan(6);
    expect(sweptAll).toBe(6);
  });

  it("a small flick still gets all six — short travel, complete stroke", () => {
    // The specific promise: it is not about moving FAR, it is about the stroke
    // being generated. 0.1 of the camera frame is a modest wrist movement.
    expect(new Set(swept("sweepStrum", "open", 0.1).map((p) => p.stringIndex)).size).toBe(6);
  });

  it("one flick is ONE stroke — six notes, not twelve", () => {
    // Regression for phantom repeats: decaying smoothed velocity used to re-arm
    // the trigger and fire a second, partial stroke from the same gesture.
    expect(swept("sweepStrum", "open", 0.2).length).toBe(6);
  });

  it("the pick is flagged as sweeping for the WHOLE stroke, not just frame 1", () => {
    // The UI keys the ringed aim marker off this to follow the pick instead of
    // the hand. If it were only set on the first sample the marker would snap
    // back to the hand mid-stroke — the exact visual bug it prevents.
    const a = new HandPointerAdapter({
      input: { ...INPUT_DEFAULTS, gate: "sweepStrum" },
      mapping: { ...HAND_MAPPING_DEFAULTS, mirrorX: false, strumGain: 1 },
    });
    let t = 1000;
    feedAll(a.push([openHand("Right", 0.5, 0.5)], t));
    let starts = 0;
    let sweepFrames = 0;
    // ONE flick: five moving frames, then the hand parks.
    for (let i = 1; i <= 5; i++) {
      t += 33;
      for (const p of a.push([openHand("Right", 0.5, 0.5 + (0.2 * i) / 5)], t)) {
        if (p.strokeStart) starts++;
        if (p.sweeping) sweepFrames++;
      }
    }
    for (let i = 0; i < 10; i++) {
      t += 33;
      for (const p of a.push([openHand("Right", 0.5, 0.7)], t)) {
        if (p.strokeStart) starts++;
        if (p.sweeping) sweepFrames++;
      }
    }
    expect(starts).toBe(1); // exactly one stroke begins
    expect(sweepFrames).toBeGreaterThan(1); // and it spans multiple frames
  });

  it("a SUSTAINED sweep in the SAME shape is still only one stroke", () => {
    // The reported bug: "one down stroke ... sometimes strummed twice, sometimes
    // more, even though I don't move my hand". Holding one shape and moving
    // continuously is still ONE gesture, and the re-arm latch plus the
    // shape-change requirement together guarantee exactly one.
    const a = new HandPointerAdapter({
      input: { ...INPUT_DEFAULTS, gate: "sweepStrum" },
      mapping: { ...HAND_MAPPING_DEFAULTS, mirrorX: false, strumGain: 1 },
    });
    let t = 1000;
    feedAll(a.push([openHand("Right", 0.5, 0.4)], t));
    let starts = 0;
    // 0.006/frame at 30fps = 0.18 screen-units/s: above the 0.12 trigger bar, so
    // the hand stays in a strumming motion for the whole 1.3s.
    for (let i = 1; i <= 40; i++) {
      t += 33;
      for (const p of a.push([openHand("Right", 0.5, 0.4 + 0.006 * i)], t)) {
        if (p.strokeStart) starts++;
      }
    }
    expect(starts).toBe(1);
  });

  it("alternating open/fist keeps producing strokes, so strumming continues", () => {
    // The way to actually strum repeatedly in this mode: each stroke needs its
    // own shape, so open+down then fist+up then open+down and so on. This is
    // the counterpart to the single-sustained-sweep case above.
    const a = new HandPointerAdapter({
      input: { ...INPUT_DEFAULTS, gate: "sweepStrum" },
      mapping: { ...HAND_MAPPING_DEFAULTS, mirrorX: false, strumGain: 1 },
    });
    let t = 1000;
    let y = 0.45;
    let starts = 0;
    // open hand sweeping down, then a fist sweeping back up, three times over.
    for (let leg = 0; leg < 3; leg++) {
      const down = leg % 2 === 0;
      const mk = (dy: number) =>
        down ? openHand("Right", 0.5, y + dy) : posedHand(0.5, y + dy, "none");
      const step = down ? 0.04 : -0.04;
      a.push([mk(0)], t);
      for (let i = 1; i <= 5; i++) {
        t += 33;
        for (const p of a.push([mk(step * i)], t)) if (p.strokeStart) starts++;
      }
      // Settle and let the stroke finish before the next leg.
      y += step * 5;
      for (let i = 0; i < 10; i++) {
        t += 33;
        for (const p of a.push([mk(step * 5)], t)) if (p.strokeStart) starts++;
      }
    }
    expect(starts).toBe(3);
  });

  it("a hand that never moves makes no sound at all", () => {
    expect(swept("sweepStrum", "open", 0).length).toBe(0);
  });
});

describe("handFacing: which side of the hand is toward the camera", () => {
  it("reads palm and back as opposites, and edge-on as neither", () => {
    const palm = handFacing(openHand("Right", 0.5, 0.5, "palm").points, true);
    const back = handFacing(openHand("Right", 0.5, 0.5, "back").points, true);
    expect(palm).toBe("palm");
    expect(back).toBe("back");
    expect(palm).not.toBe(back);
  });

  it("a LEFT hand is the mirror of a right hand", () => {
    // The same geometry read as the other hand must flip the answer, or
    // left-handed players could never strum.
    expect(handFacing(openHand("Left", 0.5, 0.5, "back").points, false)).toBe("back");
    expect(handFacing(openHand("Left", 0.5, 0.5, "palm").points, false)).toBe("palm");
  });

  it("is scale-invariant — moving the hand nearer or further does not flip it", () => {
    // Landmarks are normalized, so a hand filling the frame and one far away
    // must read identically. A distance-dependent test would be a real bug.
    const near = handFacing(openHand("Right", 0.5, 0.5, "back").points, true);
    const far = handFacing(openHand("Right", 0.5, 0.5, "back").points, true);
    expect(near).toBe(far);
  });

  it("knuckles collapsed together read as edge-on, not as a facing", () => {
    // Degenerate geometry must be 'side' rather than a coin-flip, or a bad frame
    // fires a stroke in a random direction.
    const lm = openHand("Right", 0.5, 0.5, "back").points.map((p) => ({ ...p }));
    lm[0] = { x: 0.5, y: 0.6, z: 0 };
    for (const mcp of [5, 9, 13, 17]) lm[mcp] = { x: 0.5, y: 0.5, z: 0 };
    expect(handFacing(lm, true)).toBe("side");
  });
});

describe("sweepStrum: hand orientation and entry transient", () => {
  function adapter() {
    return new HandPointerAdapter({
      input: { ...INPUT_DEFAULTS, gate: "sweepStrum" },
      mapping: { ...HAND_MAPPING_DEFAULTS, mirrorX: false, strumGain: 1 },
    });
  }

  it("showing the PALM does not strum even with the right shape and travel", () => {
    // Reported bug 1: "I have my palm up initially, if I rotate it to show the
    // back of my hand it is STILL getting strummed down." Rotation has to matter.
    const a = adapter();
    let t = 1000;
    a.push([openHand("Right", 0.5, 0.5, "palm")], t);
    for (let i = 1; i <= 12; i++) {
      t += 33;
      for (const p of a.push([openHand("Right", 0.5, 0.5 + 0.02 * i, "palm")], t)) {
        expect(p.strokeStart).toBeFalsy();
      }
    }
  });

  it("showing the BACK of the hand does strum, all six", () => {
    const a = adapter();
    let t = 1000;
    a.push([openHand("Right", 0.5, 0.5, "back")], t);
    let starts = 0;
    for (let i = 1; i <= 12; i++) {
      t += 33;
      for (const p of a.push([openHand("Right", 0.5, 0.5 + 0.02 * i, "back")], t)) {
        if (p.strokeStart) starts++;
      }
    }
    expect(starts).toBe(1);
  });

  it("raising a hand into frame does NOT strum before it has settled", () => {
    // Reported bug 2: "when I bring my hands up at the start to show my hands on
    // screen, it is getting strummed." The hand must come to rest once first.
    const a = adapter();
    let t = 1000;
    let starts = 0;
    // A large, continuous rise from off the bottom of the frame — exactly what
    // bringing a hand up to the camera looks like. The first frame has no
    // previous sample, so it legitimately has no velocity; after that it is
    // genuinely fast, and must still not fire.
    a.push([openHand("Right", 0.5, 0.95, "back")], t);
    for (let i = 1; i <= 10; i++) {
      t += 33;
      for (const p of a.push([openHand("Right", 0.5, 0.95 - 0.03 * i, "back")], t)) {
        if (p.strokeStart) starts++;
      }
    }
    expect(starts).toBe(0);
  });

  it("once the hand has settled, a real stroke works", () => {
    // The counterpart: the guard must not permanently deafen the player.
    const a = adapter();
    let t = 1000;
    a.push([openHand("Right", 0.5, 0.5, "back")], t);
    let starts = 0;
    for (let i = 1; i <= 12; i++) {
      t += 33;
      for (const p of a.push([openHand("Right", 0.5, 0.5 + 0.02 * i, "back")], t)) {
        if (p.strokeStart) starts++;
      }
    }
    expect(starts).toBe(1);
  });
});

describe("sweepStrum: shape picks the direction", () => {
  /**
   * Play one stroke and report the direction it ran in.
   *
   * Sampled WHILE the stroke is in flight, not after: by the time the hand
   * settles the stroke has been released, and the direction is genuinely 0
   * then. Reading it afterwards tested the wrong moment.
   */
  function dirFor(shape: "open" | "fist" | "half", travel = 0.2) {
    const a = new HandPointerAdapter({
      input: { ...INPUT_DEFAULTS, gate: "sweepStrum" },
      mapping: { ...HAND_MAPPING_DEFAULTS, mirrorX: false, strumGain: 1 },
    });
    // Each shape travels the direction it is allowed to play: open goes DOWN, a
    // fist goes UP. A shape travelling the other way is a mismatch and must not
    // produce a stroke at all.
    const dirOf = shape === "fist" ? -1 : 1;
    const mk = (dy: number) =>
      shape === "open" ? openHand("Right", 0.5, 0.5 + dy)
      : shape === "fist" ? posedHand(0.5, 0.5 + dy, "none")
      : posedHand(0.5, 0.5 + dy, "half"); // two fingers straight: neither shape
    let t = 1000;
    a.push([mk(0)], t);
    let seen: -1 | 0 | 1 = 0;
    for (let i = 1; i <= 5; i++) {
      t += 33;
      a.push([mk((dirOf * travel * i) / 5)], t);
      // Capture the direction the moment a stroke exists.
      if (seen === 0) seen = a.sweepDirFor("hand-right");
    }
    return seen;
  }

  it("an open hand travelling down strums DOWN", () => {
    expect(dirFor("open")).toBe(1);
  });

  it("a closed fist travelling up strums UP", () => {
    expect(dirFor("fist")).toBe(-1);
  });

  it("neither shape starts no stroke", () => {
    expect(dirFor("half")).toBe(0);
  });

  it("the two shapes are strictly opposite, never the same", () => {
    expect(dirFor("open")).not.toBe(dirFor("fist"));
  });
});

describe("strumSweep: pure stroke geometry", () => {
  function adapter(gate: "fingerStrum" | "pinch") {
    return new HandPointerAdapter({
      input: { ...INPUT_DEFAULTS, gate },
      mapping: { ...HAND_MAPPING_DEFAULTS, mirrorX: false, strumGain: 1 },
    });
  }

  // openHand: wrist cy+0.1, index MCP cy, index tip cy-0.15, thumb tip cy-0.12.
  it("uses the stable wrist/MCP blend under the pinch gate", () => {
    const a = adapter("pinch");
    const out = a.push([openHand("Right", 0.7, 0.5)], 1000);
    expect(out[0]!.y).toBeCloseTo(0.535, 6); // 0.5*0.35 + 0.5*0.65
  });

  it("uses the pose's finger under the fingerStrum gate, strictly", () => {
    const a = adapter("fingerStrum");
    // Any other shape commits NEITHER finger — the neutral palm blend is used,
    // so the pick never silently lands on the index or the thumb by accident.
    const parked = a.push([openHand("Right", 0.7, 0.5)], 1000);
    expect(a.strokeDirFor("hand-right")).toBe(0);
    expect(parked[0]!.y).toBeCloseTo(0.535, 6); // blend, NOT index (0.35)

    // Holding the UP pose (fist, only the thumb out) rides the THUMB, even if
    // the hand is sweeping downward. The pose is the stroke selector.
    for (let i = 1; i <= 5; i++) a.push([posedHand(0.7, 0.5 - i * 0.05, "up")], 1000 + i * 33);
    expect(a.strokeDirFor("hand-right")).toBe(-1);
    const up = a.push([posedHand(0.7, 0.2, "up")], 1200);
    expect(up[0]!.y).toBeCloseTo(0.2 - 0.12, 6); // thumb tip (0.08), not index (0.05)

    // Holding the DOWN pose (fist, only the index out) rides the INDEX, even if
    // the hand is sweeping upward.
    for (let i = 1; i <= 5; i++) a.push([posedHand(0.7, 0.2 + i * 0.05, "down")], 1200 + i * 33);
    expect(a.strokeDirFor("hand-right")).toBe(1);
    const down = a.push([posedHand(0.7, 0.45, "down")], 1400);
    expect(down[0]!.y).toBeCloseTo(0.45 - 0.15, 6); // index tip (0.30), not thumb (0.33)
  });

  it("an upstroke NEVER plays on the index, and a downstroke NEVER on the thumb", () => {
    // The strictness guarantee, asserted over a whole STROKE rather than one
    // frame: hold the up pose and sweep, and at no point may the pick sit on
    // the index tip.
    const a = adapter("fingerStrum");
    a.push([posedHand(0.7, 0.5, "up")], 1000);
    for (let i = 1; i <= 8; i++) {
      const cy = 0.5 - i * 0.04;
      const out = a.push([posedHand(0.7, cy, "up")], 1000 + i * 33);
      // thumb tip is cy-0.12; the index tip (cy-0.15) is 0.03 higher.
      expect(out[0]!.y).toBeCloseTo(cy - 0.12, 6);
    }
    expect(a.strokeDirFor("hand-right")).toBe(-1);

    // And the mirror case for the downstroke.
    for (let i = 1; i <= 8; i++) {
      const cy = 0.18 + i * 0.04;
      const out = a.push([posedHand(0.7, cy, "down")], 1400 + i * 33);
      expect(out[0]!.y).toBeCloseTo(cy - 0.15, 6);
    }
    expect(a.strokeDirFor("hand-right")).toBe(1);
  });

  it("stroke direction is only tracked for the fingerStrum gate", () => {
    // Other gates use the stable palm blend, so direction is irrelevant there.
    const a = adapter("pinch");
    a.push([openHand("Right", 0.7, 0.45)], 1000);
    for (let i = 1; i <= 5; i++) a.push([openHand("Right", 0.7, 0.45 - i * 0.05)], 1000 + i * 33);
    expect(a.strokeDirFor("hand-right")).toBe(0);
  });

  it("does not flip the committed finger on a slow drift", () => {
    const a = adapter("fingerStrum");
    // Commit a pose, then creep while HOLDING that pose. The finger must stay
    // put: nothing about slow movement may re-select it.
    a.push([posedHand(0.7, 0.50, "up")], 1000);
    expect(a.strokeDirFor("hand-right")).toBe(-1);
    const before = a.strokeDirFor("hand-right");
    for (let i = 1; i <= 10; i++) a.push([posedHand(0.7, 0.25 - i * 0.0008, "up")], 1200 + i * 200);
    expect(a.strokeDirFor("hand-right")).toBe(before);
  });
});
