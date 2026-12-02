/**
 * Ring dwell controller shared by mouse and hand input.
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
  setSlots: (slots: readonly RingSelection[], keepChordId: string | null) => void;
  /** Returns the latched selection when a dwell completes, else null. */
  feed: (
    candidate: { segment: number; lane: RingLane } | null,
    nowT: number,
  ) => RingSelection | null;
  reset: (initial: RingSelection | null) => void;
}

/**
 * Find the slot for a chord id, or null when no chord is selected.
 *
 * Null means "nothing is latched", which is the app's starting state — NOT a
 * reason to fall back to slots[0], which is how the ring came to start life
 * highlighting Em before anything had been pointed at.
 */
function slotFor(
  slots: readonly RingSelection[],
  chordId: string | null,
): RingSelection | null {
  if (chordId === null) return null;
  return slots.find((s) => s.chordId === chordId) ?? null;
}

export function createRingController(
  initialSlots: readonly RingSelection[],
  initialChordId: string | null,
  cfg: RingConfig = RING_DEFAULTS,
): RingController {
  const c: RingController = {
    state: createRingDwell(slotFor(initialSlots, initialChordId)),
    slots: initialSlots,
    cfg,
    setSlots(slots, keepChordId) {
      c.slots = slots;
      // Keep the chord that is currently selected if it still exists in the new
      // key/mode. If nothing was selected, stay unselected — switching key must
      // not silently latch a chord the player never chose.
      const keep =
        slotFor(slots, keepChordId) ??
        (c.state.committed ? slotFor(slots, c.state.committed.chordId) : null);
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
