/** AirGuitar v1: the left hand selects chords and the right hand plays strings. */
import { useEffect, useMemo, useRef, useState } from "react";
import { GuitarAudioEngine } from "./audio/engine";
import { Instrument } from "./engine/instrument";
import { createRingController } from "./domain/panels/ringController";
import { ringSlots } from "./domain/panels/ringPanel";
import type { Pointer, StringPanelLayout } from "./domain/types";
import { MousePointerAdapter } from "./input/mouseAdapter";
import { HandPointerAdapter } from "./input/handAdapter";
import { useCameraTracking } from "./hooks/useCameraTracking";
import { useAppStore } from "./store/useAppStore";
import { ChordRing } from "./ui/ChordRing";
import { StringPanel } from "./ui/StringPanel";
import { CameraControls, CameraVideoSource } from "./ui/CameraControls";
import { mapHandLandmarks } from "./tracking/handMapping";
import type { HandOverlay } from "./tracking/skeletonDraw";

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
  const [error, setError] = useState<string | null>(null);
  const [setupOpen, setSetupOpen] = useState(true);

  const ringController = useMemo(
    () => createRingController(ringSlots("key", "C"), useAppStore.getState().chordId),
    [],
  );
  const handAdapter = useMemo(() => new HandPointerAdapter(), []);
  const ringEl = useRef<HTMLDivElement | null>(null);
  const stringsEl = useRef<HTMLDivElement | null>(null);
  const ringApi = useRef<{
    feedExternal: (x: number, y: number, t: number, armed: boolean) => void;
    clearExternal: () => void;
  } | null>(null);
  const stringsApi = useRef<{
    setExternal: (p: { x: number; y: number; armed: boolean } | null) => void;
  } | null>(null);
  const leftHandOverlay = useRef<HandOverlay | null>(null);
  const rightHandOverlay = useRef<HandOverlay | null>(null);
  const {
    videoRef,
    status: camStat,
    detail: camDetail,
    start: startCam,
    stop: stopCam,
    onResult,
  } = useCameraTracking();

  useEffect(() => {
    const off = onResult((snap) => {
      const pts = handAdapter.push(snap.hands, snap.tMono);
      const roles = handAdapter.handsForRole();
      const mapping = handAdapter.mappingConfig();
      let ringHandLive = false;
      let stringsHandLive = false;
      leftHandOverlay.current = null;
      rightHandOverlay.current = null;
      for (const p of pts) {
        if (p.id !== "hand-left" && p.id !== "hand-right") continue;
        const source = roles.get(p.id);
        const overlay: HandOverlay | null = source
          ? {
              points: mapHandLandmarks(source.points, p.id, mapping, {
                ringGain: false,
                strumGain: false,
              }),
              armed: p.armed,
              strokeDir: handAdapter.strokeDirFor(p.id),
              leadingFinger: false,
            }
          : null;
        if (p.id === "hand-left") {
          leftHandOverlay.current = overlay;
          ringHandLive = true;
          const loc = toLocal(p, ringEl.current);
          if (loc && ringApi.current) {
            ringApi.current.feedExternal(loc.x, loc.y, p.tMono, p.armed);
          }
        } else {
          rightHandOverlay.current = overlay;
          stringsHandLive = true;
          const loc = toLocal(p, stringsEl.current);
          if (loc) {
            const local: Pointer = { ...p, x: loc.x, y: loc.y };
            stringsApi.current?.setExternal({ x: loc.x, y: loc.y, armed: p.armed });
            instrument.feed(local);
          }
        }
      }
      if (!ringHandLive) ringApi.current?.clearExternal();
      if (!stringsHandLive) stringsApi.current?.setExternal(null);
      instrument.idleFlush(snap.tMono);
    });
    return off;
  }, [onResult, handAdapter, instrument]);

  useEffect(() => {
    const adapter = new MousePointerAdapter(() => stringsEl.current);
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
      setError("Sound could not load. Check your connection and try again.");
      setStatus("failed");
    }
  };
  const soundLabel = status === "ready" ? "Sound on" : status === "loading" ? "Loading sound" : "Sound off";
  const cameraLabel = camStat === "ready"
    ? "Camera on"
    : camStat === "requesting" || camStat === "loading-model"
      ? "Camera starting"
      : camStat === "denied"
        ? "Camera denied"
        : "Camera off";

  return (
    <div className="flex h-full flex-col gap-3 p-4">
      <CameraVideoSource videoRef={videoRef} />
      <header className="flex items-center justify-between">
        <h1 className="text-lg font-semibold tracking-tight">AirGuitar</h1>
        <div className="flex items-center gap-3">
          <span className="tnum text-xs text-muted" aria-live="polite">
            {soundLabel} · {cameraLabel}
          </span>
          <button
            onClick={() => setSetupOpen(true)}
            className="rounded-lg border border-border px-3 py-1.5 text-sm font-medium hover:border-accent"
          >
            Setup
          </button>
        </div>
      </header>
      <div className="grid min-h-0 flex-1 grid-cols-1 gap-3 md:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <div className="flex min-h-0 flex-col gap-3">
          <div className="min-h-48 flex-1" ref={ringEl}>
            <ChordRing
              controller={ringController}
              handRef={leftHandOverlay}
              onApi={(api) => { ringApi.current = api; }}
              onPointer={(p) => { instrument.idleFlush(p.tMono); }}
            />
          </div>
        </div>
        <div className="flex min-h-0 flex-col gap-3">
          <div className="min-h-48 flex-1" ref={stringsEl}>
            <StringPanel
              layoutRef={layoutRef}
              handRef={rightHandOverlay}
              onApi={(api) => { stringsApi.current = api; }}
            />
          </div>
        </div>
      </div>
      {setupOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="setup-title"
            className="max-h-[calc(100vh-2rem)] w-full max-w-2xl overflow-y-auto rounded-2xl border border-border bg-surface p-5 shadow-2xl"
          >
            <h2 id="setup-title" className="text-xl font-semibold">Set up AirGuitar</h2>
            <p className="mt-1 text-sm text-muted">
              Turn on sound and/or camera. The mouse works without camera access.
            </p>
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <div>
                <h3 className="font-medium">Sound</h3>
                <p className="mt-1 text-sm text-muted">Enable guitar audio.</p>
                <button
                  onClick={enable}
                  disabled={status === "loading" || status === "ready"}
                  className="mt-2 rounded-lg border border-accent bg-accent/15 px-4 py-2 text-sm font-medium disabled:opacity-60"
                >
                  {status === "ready" ? "Sound is on" : status === "loading" ? "Loading sound…" : "Enable sound"}
                </button>
                {error && <p className="mt-2 text-sm text-err" role="alert">{error}</p>}
              </div>
              <div>
                <h3 className="font-medium">Hand tracking</h3>
                <p className="mt-1 text-sm text-muted">
                  Use your hands to choose chords and strum. Camera video is not displayed.
                </p>
                <div className="mt-2">
                  <CameraControls
                    status={camStat}
                    detail={camDetail}
                    onStart={() => { void startCam(); }}
                    onStop={stopCam}
                  />
                </div>
              </div>
            </div>
            <button
              onClick={() => setSetupOpen(false)}
              className="mt-5 w-full rounded-lg bg-accent px-4 py-2.5 font-semibold text-black"
            >
              Start playing
            </button>
          </section>
        </div>
      )}
    </div>
  );
}
