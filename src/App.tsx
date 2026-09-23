/**
 * App shell (M3): audio gate + camera gate; ring + strings side by side.
 * The mouse always works. When the camera is ready, the LEFT hand drives the
 * chord ring and the RIGHT hand drives the strings — through the same Pointer
 * path as the mouse, so panels never know the source (PLAN_V2 §12.3).
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { GuitarAudioEngine } from "./audio/engine";
import { Instrument } from "./engine/instrument";
import { createRingController } from "./domain/panels/ringController";
import { ringSlots } from "./domain/panels/ringPanel";
import { INPUT_DEFAULTS } from "./domain/constants";
import { HAND_MAPPING_DEFAULTS } from "./tracking/handMapping";
import type { Pointer, StringPanelLayout } from "./domain/types";
import { MousePointerAdapter } from "./input/mouseAdapter";
import { HandPointerAdapter } from "./input/handAdapter";
import { pickPoint } from "./tracking/landmarks";
import { useCameraTracking } from "./hooks/useCameraTracking";
import { useAppStore } from "./store/useAppStore";
import type { CameraStatus } from "./hooks/useCameraTracking";
import { ChordRing } from "./ui/ChordRing";
import { StringPanel } from "./ui/StringPanel";
import { RingControls } from "./ui/RingControls";
import { PatternPractice } from "./ui/PatternPractice";
import { CameraControls, CameraPreview } from "./ui/CameraPanel";

/** Map a viewport-normalized point into an element's local [0,1]² space. */
function toLocal(p: { x: number; y: number }, el: HTMLElement | null) {
  if (!el) return null;
  const r = el.getBoundingClientRect();
  if (r.width < 1 || r.height < 1) return null;
  return {
    x: (p.x * window.innerWidth - r.left) / r.width,
    y: (p.y * window.innerHeight - r.top) / r.height,
  };
}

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
  const [camStatus, setCamStatus] = useState<CameraStatus>("off");
  void camStatus; // tracked for future UI badges; controls derive from camStat

  // Shared dwell brain: the ring canvas (mouse) and the hand path both feed it.
  const ringMode = useAppStore((s) => s.ringMode);
  const ringKey = useAppStore((s) => s.ringKey);
  const ringController = useMemo(
    () => createRingController(ringSlots(ringMode, ringKey), useAppStore.getState().chordId),
    [], // setSlots keeps it in sync on mode/key changes
  );

  // Hand adapter + camera hook. onResult routes: hand-left -> ring, hand-right -> strings.
  const handAdapter = useMemo(() => new HandPointerAdapter(), []);
  const ringEl = useRef<HTMLDivElement | null>(null);
  const stringsEl = useRef<HTMLDivElement | null>(null);
  const ringApi = useRef<{ feedExternal: (x: number, y: number, t: number, armed: boolean) => void; clearExternal: () => void } | null>(null);
  const stringsApi = useRef<{ setExternal: (p: { x: number; y: number; armed: boolean } | null) => void } | null>(null);
  const { videoRef, status: camStat, detail: camDetail, snapshot: camSnap, start: startCam, stop: stopCam, onResult } =
    useCameraTracking();

  // Camera results -> hand adapter -> per-hand routing into the panels.
  useEffect(() => {
    const off = onResult((snap) => {
      // Reach calibration: sample the camera-y range of both role points
      // (palm for strumming, fingertip for the ring) while it runs.
      const stReach = useAppStore.getState();
      if (stReach.reachCalibrating) {
        for (const h of snap.hands) {
          stReach.feedReachSample(pickPoint(h.points).y);
          stReach.feedReachSample(h.points[8]?.y ?? pickPoint(h.points).y);
        }
      }
      const pts = handAdapter.push(snap.hands, snap.tMono);
      let anyHand = false;
      let ringHandLive = false;
      for (const p of pts) {
        anyHand = true;
        if (p.id === "hand-left") {
          ringHandLive = true;
          const loc = toLocal(p, ringEl.current);
          if (loc && ringApi.current) {
            ringApi.current.feedExternal(loc.x, loc.y, p.tMono, p.armed);
          }
        } else if (p.id === "hand-right") {
          const loc = toLocal(p, stringsEl.current);
          if (loc) {
            const local: Pointer = { ...p, x: loc.x, y: loc.y };
            // Show the pick on the panel (position + armed state), then play.
            stringsApi.current?.setExternal({ x: loc.x, y: loc.y, armed: p.armed });
            instrument.feed(local);
          }
        }
      }
      if (!ringHandLive) ringApi.current?.clearExternal();
      if (!anyHand) stringsApi.current?.setExternal(null);
      instrument.idleFlush(snap.tMono);
    });
    return off;
  }, [onResult, handAdapter, instrument]);

  // Store settings (gate, mirror, swap) -> hand adapter, live.
  useEffect(() => {
    const unsub = useAppStore.subscribe((s) => {
      handAdapter.setConfig({
        input: { ...INPUT_DEFAULTS, gate: s.handGate },
        mapping: {
          ...HAND_MAPPING_DEFAULTS,
          mirrorX: s.mirrorHands,
          swapHands: s.swapHands,
          reachYMin: s.reachYMin,
          reachYMax: s.reachYMax,
          ringGain: s.ringGain,
        },
      });
    });
    const s = useAppStore.getState();
    handAdapter.setConfig({
      input: { ...INPUT_DEFAULTS, gate: s.handGate },
      mapping: { ...HAND_MAPPING_DEFAULTS, mirrorX: s.mirrorHands, swapHands: s.swapHands, reachYMin: s.reachYMin, reachYMax: s.reachYMax, ringGain: s.ringGain },
    });
    return unsub;
  }, [handAdapter]);
  const mirrorHands = useAppStore((s) => s.mirrorHands);
  const swapHands = useAppStore((s) => s.swapHands);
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
          GhostFret <span className="text-sm font-normal text-muted">M2 · ring + strings + practice</span>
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
      <PatternPractice engine={audio} />
      <CameraControls
        status={camStat}
        detail={camDetail}
        onStart={() => { setCamStatus("requesting"); void startCam(); }}
        onStop={() => { stopCam(); setCamStatus("off"); }}
      />
      <div className="grid min-h-0 flex-1 grid-cols-1 gap-3 md:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <div className="flex min-h-0 flex-col gap-3">
          <div className="min-h-48 flex-1" ref={ringEl}>
            <ChordRing
              controller={ringController}
              onApi={(api) => { ringApi.current = api; }}
              onPointer={(p) => { instrument.idleFlush(p.tMono); }}
            />
          </div>
        </div>
        <div className="flex min-h-0 flex-col gap-3">
          <CameraPreview
            videoRef={videoRef}
            status={camStat}
            hands={camSnap.hands}
            mirror={mirrorHands}
            swapHands={swapHands}
          />
          <div className="min-h-48 flex-1" ref={stringsEl}>
            <StringPanel
              layoutRef={layoutRef}
              onApi={(api) => { stringsApi.current = api; }}
              onCursor={(x, y) => { cursorMirror.current = { x, y }; }}
            />
          </div>
        </div>
      </div>
      <footer className="tnum text-xs text-muted">
        hands tracked: {camSnap.hands.length}{camStat === "ready" ? "" : " (camera off)"} ·{" "}
        {lastStroke
          ? `last: ${lastStroke.direction} · ${lastStroke.stringSpan} string${lastStroke.stringSpan === 1 ? "" : "s"} · vel ${lastStroke.velocity}`
          : "move across the lines to play — no camera needed yet"}
      </footer>
    </div>
  );
}
