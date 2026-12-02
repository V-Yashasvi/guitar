/**
 * Instrument: ring + strings orchestration.
 * Owns the mutable hot-path state (panel state, grouper) OUTSIDE React,
 * feeds Pointer samples in, and routes finished strokes to audio + store.
 * The selected chord comes from the store; the panels only provide pointers.
 */
import { GuitarAudioEngine } from "../audio/engine";
import { getChordOrOpen } from "../domain/chords/chordData";
import { midiFor } from "../domain/chords/voicing";
import { STRING_PANEL_DEFAULTS } from "../domain/constants";
import { createPanelState, resetPanel, updatePanel, velocityFromSpeed } from "../domain/panels/stringPanel";
import { createStrokeGrouper, flushStroke, pushPluck } from "../domain/panels/strokeGrouper";
import type { PanelState, Pointer, Stroke, StringPanelLayout } from "../domain/types";
import type { StrokeGrouperState } from "../domain/panels/strokeGrouper";
import { useAppStore } from "../store/useAppStore";
/** Rebuild a Stroke view for the UI trail from its plucks. */
function strokeFromPlucks(plucks: Stroke["plucks"]): Stroke {
  const sorted = [...plucks].sort((a, b) => a.tCross - b.tCross);
  const first = sorted[0]!;
  const last = sorted[sorted.length - 1]!;
  const direction =
    last.stringIndex > first.stringIndex ? "down"
    : last.stringIndex < first.stringIndex ? "up"
    : first.crossingDirection;
  const peakSpeed = Math.max(...sorted.map((p) => p.speed));
  const cfg = STRING_PANEL_DEFAULTS;
  return {
    startT: first.tCross, endT: last.tCross, direction,
    plucks: sorted,
    stringSpan: new Set(sorted.map((p) => p.stringIndex)).size,
    peakSpeed, velocity: velocityFromSpeed(peakSpeed, cfg),
  };
}
export class Instrument {
  private panel: PanelState = createPanelState();
  private grouper: StrokeGrouperState = createStrokeGrouper();
  private lastFlush = 0;
  constructor(
    private readonly audio: GuitarAudioEngine,
    private readonly layout: () => StringPanelLayout,
  ) {}
  /** Feed one pointer sample; call per adapter callback + per rAF flush. */
  feed(p: Pointer): void {
    const cfg = STRING_PANEL_DEFAULTS;
    // A synthesized stroke teleports the pick to one end of the string stack.
    // Forget which side of each line we were on, and re-seed from the sample
    // itself, so the jump is not mistaken for a burst of crossings.
    if (p.strokeStart) resetPanel(this.panel);
    const plucks = updatePanel(
      this.panel,
      { x: p.x, y: p.y, t: p.tMono, armed: p.armed },
      this.layout(), cfg,
    );
    for (const pluck of plucks) {
      const done = pushPluck(this.grouper, pluck);
      if (done) this.emit(done.plucks);
    }
  }
  private emit(plucks: Stroke["plucks"]): void {
    const { chordId } = useAppStore.getState();
    // No chord selected -> open strings, so a strum always makes a sound.
    const shape = getChordOrOpen(chordId);
    const cfg = STRING_PANEL_DEFAULTS;
    this.audio.scheduleStroke(
      plucks,
      (s) => midiFor(shape, s),
      (p) => velocityFromSpeed(p.speed, cfg),
    );
    useAppStore.getState().pushStroke(strokeFromPlucks(plucks));
  }
  /** Flush an idle grouper tail; call on a ~120ms interval or rAF. */
  idleFlush(nowMono: number): void {
    if (nowMono - this.lastFlush < 120) return;
    this.lastFlush = nowMono;
    const tail = flushStroke(this.grouper);
    if (tail && tail.plucks.length > 0) this.emit(tail.plucks);
  }
  reset(): void {
    this.panel = createPanelState();
    this.grouper = createStrokeGrouper();
  }
}
