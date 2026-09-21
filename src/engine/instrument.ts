/**
 * Instrument: ring + strings orchestration (PLAN_V2 §12.2 engine/).
 * Owns the mutable hot-path state (panel state, grouper) OUTSIDE React,
 * feeds Pointer samples in, and routes finished strokes to audio + store.
 * M0: chord comes from the store (picker UI); M1 wires the ring panel.
 */
import { GuitarAudioEngine } from "../audio/engine";
import { requireChord } from "../domain/chords/chordData";
import { midiFor } from "../domain/chords/voicing";
import { STRING_PANEL_DEFAULTS } from "../domain/constants";
import { createPanelState, updatePanel, velocityFromSpeed } from "../domain/panels/stringPanel";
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
    const shape = requireChord(chordId);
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
