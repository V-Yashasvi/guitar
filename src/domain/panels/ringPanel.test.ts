/**
 * Ring geometry + dwell tests (PLAN_V2 §6.1/§6.4): deterministic mapping and
 * latching behaviour, verified with plain numbers — no DOM, no camera.
 */
import { describe, expect, it } from "vitest";
import { createRingDwell, defaultRingGeometry, ringCandidate, ringSlots, updateRingDwell } from "./ringPanel";

const GEO7 = defaultRingGeometry(7);
const GEO12 = defaultRingGeometry(12);

function pointAt(angleClockwiseFrom12: number, r: number) {
  // Inverse of ringCandidate's convention.
  const dx = r * Math.sin(angleClockwiseFrom12);
  const dy = r * Math.cos(angleClockwiseFrom12);
  return { x: GEO12.cx + dx, y: GEO12.cy - dy };
}

/** Radii derived from the geometry (never hardcoded — survives a ring resize). */
const MAJOR_R = (GEO12.rMid + GEO12.rOuter) / 2; // centre of the outer lane
const MINOR_R = (GEO12.rInner + GEO12.rMid) / 2; // centre of the inner lane

describe("ringCandidate", () => {
  it("top-centre outer point is segment 0, major lane", () => {
    expect(ringCandidate(0.5, 0.5 - MAJOR_R, true, GEO12)).toEqual({ segment: 0, lane: 0 });
  });

  it("same angle inner radius is the minor lane", () => {
    expect(ringCandidate(0.5, 0.5 - MINOR_R, true, GEO12)).toEqual({ segment: 0, lane: 1 });
  });

  it("dead-zone hub and outside the ring return null", () => {
    expect(ringCandidate(0.5, 0.5, true, GEO12)).toBeNull();
    expect(ringCandidate(0.5, 0.01, true, GEO12)).toBeNull();
  });

  it("disarmed pointer never selects", () => {
    expect(ringCandidate(0.5, 0.5 - MAJOR_R, false, GEO12)).toBeNull();
  });

  it("12 segments cover the full circle exactly once", () => {
    const seen = new Set<number>();
    for (let k = 0; k < 12; k++) {
      const p = pointAt((k / 12) * Math.PI * 2, MAJOR_R);
      const c = ringCandidate(p.x, p.y, true, GEO12);
      expect(c?.lane).toBe(0);
      seen.add(c!.segment);
    }
    expect(seen.size).toBe(12);
  });

  it("segment 0 is centred on 12 o'clock (boundary offset)", () => {
    const step = (Math.PI * 2) / 12;
    const left = pointAt(-step * 0.49, MAJOR_R);
    const right = pointAt(step * 0.49, MAJOR_R);
    expect(ringCandidate(left.x, left.y, true, GEO12)?.segment).toBe(0);
    expect(ringCandidate(right.x, right.y, true, GEO12)?.segment).toBe(0);
    const over = pointAt(step * 0.6, MAJOR_R);
    expect(ringCandidate(over.x, over.y, true, GEO12)?.segment).toBe(1);
  });

  it("7-segment geometry also resolves deterministically", () => {
    expect(ringCandidate(0.5, 0.5 - MAJOR_R, true, GEO7)).toEqual({ segment: 0, lane: 0 });
  });
});

describe("ringSlots", () => {
  it("key of C yields 14 slots with the diatonic triads present", () => {
    const slots = ringSlots("key", "C");
    expect(slots).toHaveLength(14);
    const ids = new Set(slots.map((s) => s.chordId));
    for (const want of ["C", "Dm", "Em", "F", "G", "Am"]) expect(ids.has(want)).toBe(true);
  });

  it("chromatic mode yields 24 slots: every root x major/minor", () => {
    const slots = ringSlots("chromatic", "C");
    expect(slots).toHaveLength(24);
    const ids = new Set(slots.map((s) => s.chordId));
    expect(ids.has("F#")).toBe(true);
    expect(ids.has("F#m")).toBe(true);
  });
});

describe("updateRingDwell", () => {
  const slots = ringSlots("chromatic", "C");
  const initial = slots.find((s) => s.chordId === "Em") ?? slots[0]!;

  it("holding a new candidate for dwellMs latches it", () => {
    const st = createRingDwell(initial);
    const target = slots.find((s) => s.chordId === "G")!;
    const cand = { segment: target.segment, lane: target.lane };
    expect(updateRingDwell(st, cand, slots, 0)).toBeNull();
    expect(updateRingDwell(st, cand, slots, 120)).toBeNull();
    expect(st.progress).toBeGreaterThan(0);
    const done = updateRingDwell(st, cand, slots, 240);
    expect(done?.chordId).toBe("G");
    expect(st.committed.chordId).toBe("G");
  });

  it("moving away before dwellMs restarts the timer", () => {
    const st = createRingDwell(initial);
    const a = slots.find((s) => s.chordId === "G")!;
    const b = slots.find((s) => s.chordId === "A")!;
    updateRingDwell(st, { segment: a.segment, lane: a.lane }, slots, 0);
    const res = updateRingDwell(st, { segment: b.segment, lane: b.lane }, slots, 200);
    expect(res).toBeNull();
    expect(st.progress).toBe(0);
  });

  it("parking keeps the committed chord (no mute on exit)", () => {
    const st = createRingDwell(initial);
    expect(updateRingDwell(st, null, slots, 500)).toBeNull();
    expect(st.committed.chordId).toBe(initial.chordId);
  });
});
