/**
 * Ring dwell controller: shared brain for mouse AND hand input (M3 fix).
 * ChordRing.tsx owned this logic inline, so only the mouse could latch
 * chords. Now both sources feed the same controller: hand-left dwells on a
 * segment to latch it, the mouse does the same when hands are absent.
 */
import { RING_DEFAULTS, type RingConfig } from "../constants";
import type { RingLane, RingSelection } from "../types";
import {
  createRingDwell,
  updateRingDwell,
  type RingDwellState,
} from "./ringPanel";

export interface RingController {
  state: RingDwellState;
  slots: readonly RingSelection[];
  cfg: RingConfig;
  setSlots: (slots: readonly RingSelection[], keepChordId: string) => void;
  /** Returns the latched selection when a dwell completes, else null. */
  feed: (
    candidate: { segment: number; lane: RingLane } | null,
    nowT: number,
  ) => RingSelection | null;
  reset: (initial: RingSelection) => void;
}

export function createRingController(
  initialSlots: readonly RingSelection[],
  initialChordId: string,
  cfg: RingConfig = RING_DEFAULTS,
): RingController {
  const initial =
    initialSlots.find((s) => s.chordId === initialChordId) ?? initialSlots[0]!;
  const c: RingController = {
    state: createRingDwell(initial),
    slots: initialSlots,
    cfg,
    setSlots(slots, keepChordId) {
      c.slots = slots;
      const keep =
        slots.find((s) => s.chordId === keepChordId) ??
        slots.find((s) => s.chordId === c.state.committed.chordId) ??
        slots[0]!;
      c.state = createRingDwell(keep);
    },
    feed(candidate, nowT) {
      return updateRingDwell(c.state, candidate, c.slots, nowT, c.cfg);
    },
    reset(initialSel) {
      c.state = createRingDwell(initialSel);
    },
  };
  return c;
}
