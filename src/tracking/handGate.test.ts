/** Verify gesture gates arm and disarm as expected. */
import { describe, expect, it } from "vitest";
import { INPUT_DEFAULTS } from "../domain/constants";
import { createGate, updateGate, type GateSample } from "./handGate";

const BASE: GateSample = {
  z: 0, x: 0.5, y: 0.5, vy: 0, fist: false, pinch: false, confidence: 0.9,
};

describe("fingerStrum gate: POSE selects the stroke", () => {
  const cfg = { ...INPUT_DEFAULTS, gate: "fingerStrum" as const };

  it("fist with ONLY the index out is a DOWNSTROKE and is armed", () => {
    // The player's actual pose. Must play, and must be recognised as "down".
    expect(updateGate(createGate(false), { ...BASE, strumPose: "down" }, cfg)).toBe(true);
  });

  it("fist with ONLY the thumb out is an UPSTROKE and is armed", () => {
    expect(updateGate(createGate(false), { ...BASE, strumPose: "up" }, cfg)).toBe(true);
  });

  it("any other shape is silent — a relaxed open hand cannot play", () => {
    // The whole point of pose-selecting: reaching for water must not sound a note.
    expect(updateGate(createGate(true), { ...BASE, strumPose: "none" }, cfg)).toBe(false);
  });

  it("a CLOSED hand is NOT treated as a fist-silencer (the original bug)", () => {
    // isFist() calls a fist+index-out hand a "fist", because 3 fingers are
    // curled. Gating on `fist` therefore silenced BOTH strum poses and the
    // fingers were never read. The pose must win over the fist flag.
    expect(updateGate(createGate(true), { ...BASE, strumPose: "down", fist: true }, cfg)).toBe(true);
    expect(updateGate(createGate(true), { ...BASE, strumPose: "up", fist: true }, cfg)).toBe(true);
  });

  it("does not require a pinch", () => {
    expect(updateGate(createGate(false), { ...BASE, strumPose: "down", pinch: false, pinchRatio: 0.9 }, cfg)).toBe(true);
  });

  it("low confidence still disarms", () => {
    expect(updateGate(createGate(true), { ...BASE, strumPose: "down", confidence: 0.2 }, cfg)).toBe(false);
  });

  it("the pose decides the stroke, not the direction of travel", () => {
    // A downstroke pose swept slightly upward is STILL a downstroke — movement
    // must not override the pose the player is holding.
    expect(updateGate(createGate(false), { ...BASE, strumPose: "down", vy: -0.9 }, cfg)).toBe(true);
    expect(updateGate(createGate(false), { ...BASE, strumPose: "up", vy: 0.9 }, cfg)).toBe(true);
  });
});

describe("sweepStrum gate: open = down, fist = up, complete strokes only", () => {
  const cfg = { ...INPUT_DEFAULTS, gate: "sweepStrum" as const };

  it("is armed only while a synthesized stroke is running", () => {
    expect(updateGate(createGate(false), { ...BASE, sweeping: true }, cfg)).toBe(true);
    expect(updateGate(createGate(true), { ...BASE, sweeping: false }, cfg)).toBe(false);
  });

  it("a still hand is silent — a held open hand must not drone", () => {
    // This is the whole point of gating on `sweeping`: the shape alone never
    // makes sound, so resting your hand open by the camera is harmless.
    expect(updateGate(createGate(false), { ...BASE, sweeping: false, fist: false }, cfg)).toBe(false);
  });

  it("a fist is the UP pose here, so it is NOT a silencer", () => {
    // Testing `fist` to disarm — correct for every other gate — would silence
    // half this instrument.
    expect(updateGate(createGate(false), { ...BASE, sweeping: true, fist: true }, cfg)).toBe(true);
  });

  it("low confidence still disarms mid-stroke", () => {
    expect(updateGate(createGate(true), { ...BASE, sweeping: true, confidence: 0.2 }, cfg)).toBe(false);
  });
});

describe("updateGate", () => {
  it("shapeDirection is the default gate", () => {
    expect(INPUT_DEFAULTS.gate).toBe("shapeDirection");
  });

  it("always is always armed", () => {
    const g = createGate(false);
    expect(updateGate(g, BASE, { ...INPUT_DEFAULTS, gate: "always" })).toBe(true);
  });

  it("mouseButton follows the button", () => {
    const g = createGate(false);
    const cfg = { ...INPUT_DEFAULTS, gate: "mouseButton" as const };
    expect(updateGate(g, { ...BASE, mouseDown: false }, cfg)).toBe(false);
    expect(updateGate(g, { ...BASE, mouseDown: true }, cfg)).toBe(true);
  });

  it("fistOpen: open plays, fist silences", () => {
    const g = createGate(true);
    const cfg = { ...INPUT_DEFAULTS, gate: "fistOpen" as const };
    expect(updateGate(g, { ...BASE, fist: true }, cfg)).toBe(false);
    expect(updateGate(g, { ...BASE, fist: false }, cfg)).toBe(true);
  });

  it("pinch: pinched + travelling plays BOTH directions", () => {
    const cfg = { ...INPUT_DEFAULTS, gate: "pinch" as const };
    expect(updateGate(createGate(false), { ...BASE, pinch: true, vy: 0.8 }, cfg)).toBe(true);
    expect(updateGate(createGate(false), { ...BASE, pinch: true, vy: -0.8 }, cfg)).toBe(true);
  });

  it("pinch: open hand, parked hand, or low confidence is silent", () => {
    const g = createGate(true);
    const cfg = { ...INPUT_DEFAULTS, gate: "pinch" as const };
    expect(updateGate(g, { ...BASE, pinch: false, vy: 0.8 }, cfg)).toBe(false);
    expect(updateGate(g, { ...BASE, pinch: true, vy: 0.03 }, cfg)).toBe(false);
    expect(updateGate(g, { ...BASE, pinch: true, vy: 0.8, confidence: 0.2 }, cfg)).toBe(false);
  });

  it("pinch RATIO hysteresis: open never arms; the band holds once armed/released", () => {
    const cfg = { ...INPUT_DEFAULTS, gate: "pinch" as const };
    const g = createGate(false);
    const S = (r: number): GateSample => ({
      ...BASE, pinchRatio: r, pinch: r <= 0.18, vy: 0.5,
    });
    expect(updateGate(g, S(0.3), cfg)).toBe(false);  // relaxed open hand: no arm
    expect(updateGate(g, S(0.22), cfg)).toBe(false); // ambiguous, was off: stays off
    expect(updateGate(g, S(0.1), cfg)).toBe(true);   // real pinch: arms
    expect(updateGate(g, S(0.22), cfg)).toBe(true);  // band, was on: HOLDS (no flicker)
    expect(updateGate(g, S(0.3), cfg)).toBe(false);  // clearly open: releases
  });

  it("speed hysteresis keeps the pick armed through the reversal dip", () => {
    const cfg = { ...INPUT_DEFAULTS, gate: "pinch" as const };
    const g = createGate(false);
    const S = (vy: number): GateSample => ({
      ...BASE, pinchRatio: 0.05, pinch: true, vy,
    });
    expect(updateGate(g, S(0.8), cfg)).toBe(true);   // strumming
    expect(updateGate(g, S(0.08), cfg)).toBe(true);  // |vy| dips in band: HOLDS
    expect(updateGate(g, S(0.03), cfg)).toBe(false); // parked: silent
    expect(updateGate(g, S(0.08), cfg)).toBe(false); // slow creep from off: silent
    expect(updateGate(g, S(0.3), cfg)).toBe(true);   // next strum re-arms
  });

  it("shapeDirection: open palm + moving down = downstroke armed", () => {
    const g = createGate(false);
    const cfg = { ...INPUT_DEFAULTS, gate: "shapeDirection" as const };
    expect(updateGate(g, { ...BASE, fist: false, vy: 0.8 }, cfg)).toBe(true);
  });

  it("shapeDirection: fist + moving up = upstroke armed", () => {
    const g = createGate(false);
    const cfg = { ...INPUT_DEFAULTS, gate: "shapeDirection" as const };
    expect(updateGate(g, { ...BASE, fist: true, vy: -0.8 }, cfg)).toBe(true);
  });

  it("shapeDirection: mismatched shape+direction is silent", () => {
    const g = createGate(true);
    const cfg = { ...INPUT_DEFAULTS, gate: "shapeDirection" as const };
    // Open hand travelling UP: silent (this is the old forced-upstroke path).
    expect(updateGate(g, { ...BASE, fist: false, vy: -0.8 }, cfg)).toBe(false);
    // Fist travelling DOWN: silent too.
    expect(updateGate(g, { ...BASE, fist: true, vy: 0.8 }, cfg)).toBe(false);
  });

  it("shapeDirection: a parked or drifting hand is silent", () => {
    const g = createGate(true);
    const cfg = { ...INPUT_DEFAULTS, gate: "shapeDirection" as const };
    expect(updateGate(g, { ...BASE, fist: false, vy: 0.05 }, cfg)).toBe(false);
    expect(updateGate(g, { ...BASE, fist: true, vy: 0 }, cfg)).toBe(false);
  });

  it("shapeDirection: low confidence disarms regardless", () => {
    const g = createGate(true);
    const cfg = { ...INPUT_DEFAULTS, gate: "shapeDirection" as const };
    expect(
      updateGate(g, { ...BASE, fist: false, vy: 0.8, confidence: 0.2 }, cfg),
    ).toBe(false);
  });

  it("depthAndMargins: hysteresis on depth, hard cut on margins/confidence", () => {
    const g = createGate(false);
    const cfg = { ...INPUT_DEFAULTS, gate: "depthAndMargins" as const };
    expect(updateGate(g, { ...BASE, z: 0.2 }, cfg)).toBe(true); // inside arm band
    expect(updateGate(g, { ...BASE, z: 0.35 }, cfg)).toBe(true); // hysteresis holds
    expect(updateGate(g, { ...BASE, z: 0.5 }, cfg)).toBe(false); // past disarm
    expect(updateGate(g, { ...BASE, z: 0.2, x: 0.01 }, cfg)).toBe(false); // margin
    expect(updateGate(g, { ...BASE, z: 0.2, confidence: 0.1 }, cfg)).toBe(false); // lost
  });
});
