import { describe, expect, it } from "vitest";
import { STRING_PANEL_DEFAULTS } from "../constants";
import type { StringPanelLayout } from "../types";
import {
  resetPanel,
  updatePanel,
  velocityFromSpeed,
  createPanelState,
} from "./stringPanel";

/** Six evenly spaced lines, top = low E (D-V2-1 option (a)). */
function layout(): StringPanelLayout {
  return {
    // Index 0 = low E at the top, index 5 = high E at the bottom.
    lineY: [0.2, 0.3, 0.4, 0.5, 0.6, 0.7],
    xMin: 0.5,
    xMax: 1.0,
    ySlack: 0.05,
  };
}

const CFG = STRING_PANEL_DEFAULTS;

describe("stringPanel crossing detector", () => {
  it("a fast full-panel sweep fires all six strings in order with monotonic times", () => {
    const state = createPanelState();
    const L = layout();

    // Prime: start above the top line.
    updatePanel(state, { x: 0.75, y: 0.1, t: 0, armed: true }, L, CFG);
    // One frame later the pointer is below the bottom line: ~3 samples in
    // real life, here compressed to a single segment on purpose — the CCD
    // design must still catch every line.
    const plucks = updatePanel(state, { x: 0.75, y: 0.8, t: 33, armed: true }, L, CFG);

    expect(plucks.map((p) => p.stringIndex)).toEqual([0, 1, 2, 3, 4, 5]);
    for (let i = 1; i < plucks.length; i++) {
      expect(plucks[i]!.tCross).toBeGreaterThan(plucks[i - 1]!.tCross);
    }
    // Interpolated times sit strictly between the two samples, not on a frame edge.
    for (const p of plucks) {
      expect(p.tCross).toBeGreaterThan(0);
      expect(p.tCross).toBeLessThan(33);
    }
    expect(plucks.every((p) => p.crossingDirection === "down")).toBe(true);
  });

  it("an upward sweep reverses the order and direction", () => {
    const state = createPanelState();
    const L = layout();
    updatePanel(state, { x: 0.75, y: 0.8, t: 0, armed: true }, L, CFG);
    const plucks = updatePanel(state, { x: 0.75, y: 0.1, t: 33, armed: true }, L, CFG);

    expect(plucks.map((p) => p.stringIndex)).toEqual([5, 4, 3, 2, 1, 0]);
    expect(plucks.every((p) => p.crossingDirection === "up")).toBe(true);
  });

  it("a slow descent onto one line plays exactly one note", () => {
    const state = createPanelState();
    const L = layout();
    // Approach the D string (index 2, y=0.4) from above in small steps.
    updatePanel(state, { x: 0.75, y: 0.3, t: 0, armed: true }, L, CFG);
    updatePanel(state, { x: 0.75, y: 0.36, t: 33, armed: true }, L, CFG);
    const plucks = updatePanel(state, { x: 0.75, y: 0.44, t: 66, armed: true }, L, CFG);

    expect(plucks).toHaveLength(1);
    expect(plucks[0]!.stringIndex).toBe(2);
  });

  it("jitter around a line produces one pluck, not five (dead band + refractory)", () => {
    const state = createPanelState();
    const L = layout();
    updatePanel(state, { x: 0.75, y: 0.33, t: 0, armed: true }, L, CFG);
    const first = updatePanel(state, { x: 0.75, y: 0.44, t: 33, armed: true }, L, CFG);
    expect(first).toHaveLength(1);

    // Wobble back and forth across the D line (y=0.4) inside ~50ms.
    let extra = 0;
    let t = 40;
    for (const y of [0.38, 0.42, 0.39, 0.41, 0.395, 0.405]) {
      extra += updatePanel(state, { x: 0.75, y, t, armed: true }, L, CFG).length;
      t += 8;
    }
    expect(extra).toBe(0);
  });

  it("stays silent while the pointer is disarmed, and does not backfill on re-arm", () => {
    const state = createPanelState();
    const L = layout();
    updatePanel(state, { x: 0.75, y: 0.1, t: 0, armed: false }, L, CFG);
    const during = updatePanel(state, { x: 0.75, y: 0.8, t: 33, armed: false }, L, CFG);
    expect(during).toEqual([]);

    // Re-arming below the lines must not retroactively fire the crossed strings.
    const after = updatePanel(state, { x: 0.75, y: 0.82, t: 66, armed: true }, L, CFG);
    expect(after).toEqual([]);
  });

  it("sliding in from outside the panel x-range cannot trigger a strum", () => {
    const state = createPanelState();
    const L = layout();
    updatePanel(state, { x: 0.25, y: 0.1, t: 0, armed: true }, L, CFG);
    const plucks = updatePanel(state, { x: 0.75, y: 0.8, t: 33, armed: true }, L, CFG);
    expect(plucks).toEqual([]);
  });

  it("resetPanel forgets history after a pointer is lost", () => {
    const state = createPanelState();
    const L = layout();
    updatePanel(state, { x: 0.75, y: 0.1, t: 0, armed: true }, L, CFG);
    resetPanel(state);
    // First sample after reset only seeds state — no pluck even mid-panel.
    const plucks = updatePanel(state, { x: 0.75, y: 0.5, t: 100, armed: true }, L, CFG);
    expect(plucks).toEqual([]);
  });

  it("faster crossings map to higher velocities", () => {
    expect(velocityFromSpeed(0.0001, CFG)).toBe(CFG.velocityFloor);
    expect(velocityFromSpeed(99, CFG)).toBe(CFG.velocityCeiling);
    expect(velocityFromSpeed(0.0075, CFG)).toBeGreaterThan(velocityFromSpeed(0.001, CFG));
  });
});
