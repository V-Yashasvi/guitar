/**
 * App shell (M1): enable-audio gate -> ring + string panel side by side.
 * M2 patterns; M3 hand tracking.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { GuitarAudioEngine } from "./audio/engine";
import { Instrument } from "./engine/instrument";
import type { StringPanelLayout } from "./domain/types";
import { MousePointerAdapter } from "./input/mouseAdapter";
import { useAppStore } from "./store/useAppStore";
import { ChordRing } from "./ui/ChordRing";
import { StringPanel } from "./ui/StringPanel";
import { RingControls } from "./ui/RingControls";
export function App() {
  const audio = useMemo(() => new GuitarAudioEngine(), []);
  const layoutRef = useRef<StringPanelLayout>({
    lineY: [0.12, 0.27, 0.42, 0.57, 0.72, 0.88],
    xMin: 0.04, xMax: 0.96, ySlack: 0.05,
  });
  const instrument = useMemo(
    () => new Instrument(audio, () => layoutRef.current),
    [audio],
  );
  const status = useAppStore((s) => s.audioStatus);
  const setStatus = useAppStore((s) => s.setAudioStatus);
  const lastStroke = useAppStore((s) => s.lastStroke);
  const strokeCount = useAppStore((s) => s.strokeCount);
  const [error, setError] = useState<string | null>(null);
  const panelEl = useRef<HTMLDivElement>(null);
  // Mirror of the cursor for the canvas ghost dot. The adapter feeds the
  // instrument; the canvas only *displays* this mirror (never drives logic).
  const cursorMirror = useRef<{ x: number; y: number } | null>(null);
  // The adapter owns the DOM listeners; StringPanel stays a dumb canvas that
  // renders cursors + strings. Panels never read events directly (§12.3).
  useEffect(() => {
    const adapter = new MousePointerAdapter(() => panelEl.current);
    adapter.start();
    const off = adapter.onPointers((ps, t) => {
      const p = ps[0];
      if (p) {
        instrument.feed(p);
        instrument.idleFlush(t);
      }
    });
    const timer = window.setInterval(() => instrument.idleFlush(performance.now()), 120);
    return () => {
      window.clearInterval(timer);
      off();
      adapter.stop();
    };
  }, [instrument]);
  const enable = async () => {
    setError(null);
    setStatus("loading");
    try {
      audio.onStatus(setStatus);
      await audio.ensureReady();
    } catch {
      setError("Audio failed to load (samples need network). You can still move the pointer and watch detection.");
      setStatus("failed");
    }
  };
  return (
    <div className="flex h-full flex-col gap-3 p-4">
      <header className="flex items-center justify-between">
        <h1 className="text-lg font-semibold tracking-tight">
          GhostFret <span className="text-sm font-normal text-muted">M1 · ring + strings</span>
        </h1>
        <div className="tnum text-xs text-muted">
          audio: <span className={status === "ready" ? "text-ok" : status === "failed" ? "text-err" : "text-warn"}>{status}</span>
          {strokeCount > 0 && <span className="ml-3">strokes: {strokeCount}</span>}
        </div>
      </header>
      {status !== "ready" && (
        <button
          onClick={enable}
          className="w-fit rounded-lg border border-accent bg-accent/15 px-4 py-2 text-sm font-medium"
        >
          {status === "loading" ? "loading guitar samples…" : "🔊 enable sound"}
        </button>
      )}
      {error && <p className="text-sm text-err">{error}</p>}
      <RingControls />
      <div className="grid min-h-0 flex-1 grid-cols-1 gap-3 md:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <ChordRing
          onPointer={(p) => {
            instrument.idleFlush(p.tMono);
          }}
        />
        <div className="min-h-0" ref={panelEl}>
          <StringPanel
            layoutRef={layoutRef}
            onCursor={(x, y) => {
              cursorMirror.current = { x, y };
            }}
          />
        </div>
      </div>
      <footer className="tnum text-xs text-muted">
        {lastStroke
          ? `last: ${lastStroke.direction} · ${lastStroke.stringSpan} string${lastStroke.stringSpan === 1 ? "" : "s"} · vel ${lastStroke.velocity}`
          : "move across the lines to play — no camera needed yet"}
      </footer>
    </div>
  );
}
