/**
 * Metronome tests (M2): the pure timing helper — the scheduler itself needs
 * a real AudioContext (verified manually in the browser, see plan exit criteria).
 */
import { describe, expect, it } from "vitest";
import { stepDurSec } from "./metronome";

describe("stepDurSec", () => {
  it("8th-note step = half a quarter note", () => {
    expect(stepDurSec(60)).toBeCloseTo(0.5);   // 500ms
    expect(stepDurSec(120)).toBeCloseTo(0.25); // 250ms
    expect(stepDurSec(80)).toBeCloseTo(0.375); // 375ms
  });
  it("never divides by zero", () => {
    expect(stepDurSec(0)).toBeCloseTo(30);
    expect(stepDurSec(-10)).toBeCloseTo(30);
  });
});
