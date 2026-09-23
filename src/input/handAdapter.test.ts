/**
 * Hand adapter tests: the shape/direction gate must apply ONLY to the strings
 * hand. The ring hand drives silent chord selection — a stationary pointing
 * hand must stay armed (regression for "left hand not responding").
 */
import { describe, expect, it } from "vitest";
import { INPUT_DEFAULTS } from "../domain/constants";
import { HAND_MAPPING_DEFAULTS } from "../tracking/handMapping";
import type { TrackedHand } from "../tracking/protocol";
import { HandPointerAdapter } from "./handAdapter";

/** Open-palm hand at (cx, cy): knuckle row + extended fingertips. */
function openHand(handedness: "Left" | "Right", cx: number, cy: number): TrackedHand {
  const pts = new Array(21).fill(null).map(() => ({ x: cx, y: cy, z: 0 }));
  pts[0] = { x: cx, y: cy + 0.1, z: 0 };  // wrist below the knuckle row
  pts[9] = { x: cx, y: cy, z: 0 };        // middle MCP — palm anchor
  for (const mcp of [5, 9, 13, 17]) {
    pts[mcp] = { x: cx + (mcp - 9) * 0.02, y: cy, z: 0 };
    pts[mcp + 3] = { x: pts[mcp]!.x, y: cy - 0.15, z: 0 }; // tip 1.5× palm above
  }
  pts[4] = { x: cx - 0.04, y: cy - 0.12, z: 0 }; // thumb tip (not pinching)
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
