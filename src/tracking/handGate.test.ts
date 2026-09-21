/**
 * Gate tests (M3): every gate arms/disarms exactly when it should.
 */
import { describe, expect, it } from "vitest";
import { INPUT_DEFAULTS } from "../domain/constants";
import { createGate, updateGate, type GateSample } from "./handGate";

const BASE: GateSample = {
  z: 0, x: 0.5, y: 0.5, fist: false, pinch: false, confidence: 0.9,
};

describe("updateGate", () => {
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

  it("pinch: only pinched plays", () => {
    const g = createGate(false);
    const cfg = { ...INPUT_DEFAULTS, gate: "pinch" as const };
    expect(updateGate(g, { ...BASE, pinch: false }, cfg)).toBe(false);
    expect(updateGate(g, { ...BASE, pinch: true }, cfg)).toBe(true);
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
