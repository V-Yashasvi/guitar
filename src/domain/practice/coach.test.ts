/**
 * Coach tests (M2): every verdict path, the timing windows, loop wrap,
 * and the count-in — with synthetic clocks (pure domain, no DOM/audio).
 */
import { describe, expect, it } from "vitest";
import {
  accuracy, createCoach, judgeStroke, onCoachStep, type CoachState,
} from "./coach";
import {
  DEFAULT_PATTERN_ID, getPattern, PRACTICE_DEFAULTS, stepDurMs, STRUM_PATTERNS,
} from "./patterns";

/** Coach on the "D D U U" pattern (D-D-U-U-): steps at 0,2,4,6 are D,D,U,U. */
function makeCoach(): CoachState {
  const p = getPattern("dduu")!;
  return createCoach(p.steps, PRACTICE_DEFAULTS.toleranceMs, PRACTICE_DEFAULTS.countInSteps);
}

/** Run the transport through the count-in and up to (not past) `absInclusive`. */
function transport(c: CoachState, absInclusive: number, stepMs = 400): void {
  for (let a = c.lastStepAbs + 1; a <= absInclusive; a++) {
    onCoachStep(c, a, (a + 1) * stepMs); // t of step a; index 0 at t=400
  }
}

const CI = PRACTICE_DEFAULTS.countInSteps; // 8

describe("patterns", () => {
  it("every pattern is a valid 8-step bar", () => {
    for (const p of STRUM_PATTERNS) {
      expect(p.steps).toHaveLength(8);
      for (const s of p.steps) expect(["D", "U", "-"]).toContain(s);
    }
  });
  it("defaults resolve", () => {
    expect(getPattern(DEFAULT_PATTERN_ID)).toBeDefined();
    expect(stepDurMs(60)).toBe(500);
    expect(stepDurMs(120)).toBe(250);
  });
});

describe("onCoachStep / judgeStroke", () => {
  it("ignores strokes during the count-in", () => {
    const c = makeCoach();
    transport(c, 4); // still counting in
    expect(c.started).toBe(false);
    expect(judgeStroke(c, "down", (5) * 400)).toBeNull();
  });

  it("hits a downstroke in the window of pattern step 0 (abs 8)", () => {
    const c = makeCoach();
    transport(c, CI); // first pattern step just landed
    const r = judgeStroke(c, "down", (CI + 1) * 400); // exactly on time
    expect(r).toEqual({ verdict: "hit", patternIdx: 0 });
    expect(c.stats.hit).toBe(1);
  });

  it("tolerates ±toleranceMs, ignores beyond it", () => {
    const c = makeCoach();
    transport(c, CI);
    const onTime = (CI + 1) * 400;
    expect(judgeStroke(c, "down", onTime + PRACTICE_DEFAULTS.toleranceMs)?.verdict).toBe("hit");
    const c2 = makeCoach();
    transport(c2, CI);
    expect(judgeStroke(c2, "down", (CI + 1) * 400 + PRACTICE_DEFAULTS.toleranceMs + 1)).toBeNull();
  });

  it("wrong direction is 'wrong', not a miss", () => {
    const c = makeCoach();
    transport(c, CI);
    // Pattern D-D-U-U-: step abs=8 expects D. Give it an upstroke.
    const r = judgeStroke(c, "up", (CI + 1) * 400);
    expect(r?.verdict).toBe("wrong");
    expect(c.stats.wrong).toBe(1);
  });

  it("an unplayed window settles as 'missed' when the next step lands", () => {
    const c = makeCoach();
    transport(c, CI + 1); // step 8 never judged; step 9 arrives
    expect(c.verdicts[0]).toBe("missed");
    expect(c.stats.missed).toBe(1);
  });

  it("a rest window with no stroke stays unjudged (correct silence)", () => {
    const c = makeCoach();
    // D-D-U-U- has rests at 1,3,5,7 — advance past abs 9 (pattern idx 1 = rest)
    transport(c, CI + 2);
    expect(c.verdicts[0]).toBe("missed"); // 0 unplayed
    expect(c.verdicts[1]).toBeNull();      // rest: silence was right
    expect(c.stats.missed).toBe(1);
  });

  it("a stroke on a rest is 'extra'; a second stroke in a window is 'extra'", () => {
    const c = makeCoach();
    transport(c, CI + 1); // abs 8 judged path; abs 9 = pattern idx 1 = REST
    const restTime = (CI + 2) * 400;
    expect(judgeStroke(c, "up", restTime)).toEqual({ verdict: "extra", patternIdx: 1 });
    // Now double-strike step 2 (abs 10, expects D — pattern D-D-U-U- idx 2 = D)
    transport(c, CI + 2);
    const t10 = (CI + 3) * 400;
    expect(judgeStroke(c, "down", t10)?.verdict).toBe("hit");
    expect(judgeStroke(c, "down", t10)?.verdict).toBe("extra");
    expect(c.stats.extra).toBe(2);
  });

  it("judges a stroke landing before its step's delivery (extrapolation)", () => {
    const c = makeCoach();
    transport(c, CI); // last recorded = abs 8, next = 9 extrapolated
    // Stroke arrives slightly EARLY for abs 9 (pattern idx 1 = rest → extra),
    // before onCoachStep(9) has been delivered.
    const t = (CI + 1) * 400 + 400 - 50;
    const r = judgeStroke(c, "down", t);
    expect(r).toEqual({ verdict: "extra", patternIdx: 1 });
  });

  it("picks the NEAREST window when between steps", () => {
    const c = makeCoach();
    transport(c, CI + 1); // windows at abs 8 and 9 recorded
    const t8 = (CI + 1) * 400;
    // 200ms after step 8, 200ms before step 9 (step = 400ms): closer to 9 by 0
    // — use an asymmetric time: clearly nearer step 9.
    const near9 = t8 + 400 - 40;
    expect(judgeStroke(c, "up", near9)?.patternIdx).toBe(1); // rest → but idx from nearest
  });

  it("wraps to a fresh verdict array each bar, keeping cumulative stats", () => {
    const c = makeCoach();
    transport(c, CI);                 // abs 8 = pattern idx 0
    judgeStroke(c, "down", (CI + 1) * 400); // hit on first bar
    transport(c, CI + 8);             // wraps: abs 16 = idx 0 of bar 2
    expect(c.verdicts[0]).toBeNull(); // fresh loop
    expect(c.stats.hit).toBe(1);      // stats survive the wrap
    // Bar 1: only idx 0 was played (hit). The other D/U steps (2, 4, 6)
    // settled as missed; the rests (1, 3, 5, 7) correctly added nothing.
    expect(c.stats.missed).toBe(3);
  });

  it("accuracy = hit / (hit + wrong + missed); null with no data", () => {
    expect(accuracy({ hit: 0, wrong: 0, missed: 0, extra: 0 })).toBeNull();
    expect(accuracy({ hit: 8, wrong: 1, missed: 1, extra: 3 })).toBeCloseTo(0.8);
  });
});
