import { describe, expect, it } from "vitest";
import type { PluckEvent } from "../types";
import { createStrokeGrouper, flushStroke, pushPluck } from "./strokeGrouper";

function pluck(stringIndex: number, tCross: number, speed = 0.002): PluckEvent {
  return { stringIndex, tCross, speed, crossingDirection: "down" };
}

describe("strokeGrouper", () => {
  it("groups a six-string sweep into one downstroke", () => {
    const g = createStrokeGrouper();
    let finished = null;
    for (let i = 0; i < 6; i++) {
      const s = pushPluck(g, pluck(i, i * 15));
      if (s) finished = s;
    }
    const tail = flushStroke(g);
    const stroke = finished ?? tail;
    expect(stroke).not.toBeNull();
    expect(stroke!.direction).toBe("down");
    expect(stroke!.plucks.map((p) => p.stringIndex)).toEqual([0, 1, 2, 3, 4, 5]);
    expect(stroke!.stringSpan).toBe(6);
  });

  it("a direction reversal starts a new stroke", () => {
    const g = createStrokeGrouper();
    pushPluck(g, pluck(0, 0));
    pushPluck(g, pluck(1, 15));
    const split = pushPluck(g, pluck(2, 30));
    // A reversal, not a continuation: the excursion back to string 0 opens
    // a new stroke, and the tail holds just that single pluck.
    const tail = pushPluck(g, pluck(0, 45));
    expect(split).toBeNull();
    expect(tail).not.toBeNull();
    expect(tail!.direction).toBe("down");
    expect(tail!.plucks.map((p) => p.stringIndex)).toEqual([0, 1, 2]);
    const rest = flushStroke(g);
    expect(rest!.plucks.map((p) => p.stringIndex)).toEqual([0]);
  });

  it("a long pause splits strokes", () => {
    const g = createStrokeGrouper();
    pushPluck(g, pluck(0, 0));
    const split = pushPluck(g, pluck(1, 500));
    expect(split).not.toBeNull();
    expect(split!.plucks).toHaveLength(1);
  });

  it("a single-string pluck is a stroke with stringSpan 1", () => {
    const g = createStrokeGrouper();
    pushPluck(g, { stringIndex: 2, tCross: 0, speed: 0.001, crossingDirection: "up" });
    const stroke = flushStroke(g);
    expect(stroke!.stringSpan).toBe(1);
    expect(stroke!.direction).toBe("up");
  });

  it("flush on an empty grouper returns null", () => {
    expect(flushStroke(createStrokeGrouper())).toBeNull();
  });
});
