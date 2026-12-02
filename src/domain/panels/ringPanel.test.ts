/**
 * Ring geometry + dwell tests: deterministic mapping and
 * latching behaviour, verified with plain numbers — no DOM, no camera.
 */
import { describe, expect, it } from "vitest";
import { createRingDwell, defaultRingGeometry, ringCandidate, ringSlots, updateRingDwell } from "./ringPanel";
import type { RingGeometry } from "../types";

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

  it("the centre of the ring is SELECTABLE, not a dead hole", () => {
    // Reported: "when pointer in the center of ring, no chord selected". The
    // middle of the dial used to be unselectable out to rInner (0.14 of a 0.36
    // radius — 39% of the dial), and the ring `gain` had been masking it by
    // shoving pointers outward. With the gain fixed to 1.0 the hole showed.
    // Only a small hub at the very centre may be unselectable now.
    const rHub = GEO12.rDead;
    for (const angle of [0, 1, 2, 3, 4, 5].map((k) => (k * Math.PI) / 3)) {
      // Just outside the hub, at every angle around the dial.
      const p = pointAt(angle, rHub + 0.03);
      expect(ringCandidate(p.x, p.y, true, GEO12)).not.toBeNull();
    }
  });

  it("the selectable band is continuous from just outside the hub to the rim", () => {
    // No unselectable annulus anywhere between the hub and the outer edge:
    // walk outward in small steps at several angles and never get a null.
    for (const angle of [0, 0.7, 1.9, 3.3, 4.8, 5.6].map((k) => (k * Math.PI) / 3)) {
      for (let r = GEO12.rDead + 0.025; r <= GEO12.rOuter; r += 0.01) {
        const p = pointAt(angle, r);
        expect(ringCandidate(p.x, p.y, true, GEO12)).not.toBeNull();
      }
    }
  });

  it("both lanes are the same width", () => {
    // The radii are derived so this cannot silently drift; assert the invariant
    // rather than the individual numbers.
    const majorWidth = GEO12.rOuter - GEO12.rMid;
    const minorWidth = GEO12.rMid - GEO12.rInner;
    expect(majorWidth).toBeCloseTo(minorWidth, 6);
  });

  it("the hub is small relative to the dial", () => {
    // Guards the specific regression: the unselectable centre must stay a
    // sliver, not creep back to swallowing the middle of the ring.
    expect(GEO12.rDead).toBeLessThan(GEO12.rOuter * 0.2);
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

  // REGRESSION: on a non-square panel the ring's left/right edges were
  // unselectable. Radii are height-normalized (drawn with unit = h) but the
  // pointer's x is width-normalized, so dx needed the aspect factor — without it
  // the horizontal edges computed too small an r, fell inside rInner, and
  // returned null.
  it("selects the ring's extreme left and right edges on a wide panel", () => {
    const aspect = 1.6;
    const geo: RingGeometry = { ...GEO12, aspect, rOuter: Math.min(0.36, 0.36 * aspect) };
    // Visual left/right edge of the ring, in width-normalized panel coords.
    const halfWidth = (geo.rOuter * 1) / aspect; // rOuter*h / w
    // 9 o'clock is segment 9, 3 o'clock is segment 3 (clockwise from 12).
    for (const [x, wantSeg] of [[0.5 - halfWidth, 9], [0.5 + halfWidth, 3]] as const) {
      const c = ringCandidate(x, 0.5, true, geo);
      expect(c, `x=${x} should be selectable`).not.toBeNull();
      expect(c!.segment).toBe(wantSeg);
      expect(c!.lane).toBe(0);
    }
  });

  it("still rejects a pointer genuinely outside the ring", () => {
    const geo: RingGeometry = { ...GEO12, aspect: 1.6, rOuter: Math.min(0.36, 0.36 * 1.6) };
    expect(ringCandidate(0.5 - 0.45, 0.5, true, geo)).toBeNull();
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
    expect(st.committed?.chordId).toBe("G");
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
    expect(st.committed?.chordId).toBe(initial.chordId);
  });

  it("starts with NOTHING selected and latches on the first dwell", () => {
    // The app's starting state. It must be genuinely unselected — not silently
    // defaulting to slots[0] — and the very first dwell must latch normally.
    const st = createRingDwell(null);
    expect(st.committed).toBeNull();
    const target = slots.find((s) => s.chordId === "G")!;
    const cand = { segment: target.segment, lane: target.lane };
    expect(updateRingDwell(st, cand, slots, 0)).toBeNull();
    const done = updateRingDwell(st, cand, slots, 240);
    expect(done?.chordId).toBe("G");
    expect(st.committed?.chordId).toBe("G");
  });

  it("parking with nothing selected stays unselected", () => {
    // Re-asserted because "no chord" must survive a pointer that drifts out of
    // the band; otherwise resting the hand in the hub would latch something.
    const st = createRingDwell(null);
    expect(updateRingDwell(st, null, slots, 500)).toBeNull();
    expect(st.committed).toBeNull();
  });
});
