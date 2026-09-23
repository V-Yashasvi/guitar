/**
 * Ring mode + key controls (M1): 7 key-relative segments or 12 chromatic roots.
 * Plain React — no canvas, no hot path.
 */
import { useEffect, useState } from "react";
import { RING_KEY_PRESETS } from "../domain/constants";
import { useAppStore } from "../store/useAppStore";

export function RingControls() {
  const ringMode = useAppStore((s) => s.ringMode);
  const ringKey = useAppStore((s) => s.ringKey);
  const setRingMode = useAppStore((s) => s.setRingMode);
  const setRingKey = useAppStore((s) => s.setRingKey);
  const handGate = useAppStore((s) => s.handGate);
  const setHandGate = useAppStore((s) => s.setHandGate);
  const reachYMin = useAppStore((s) => s.reachYMin);
  const reachYMax = useAppStore((s) => s.reachYMax);
  const reachCalibrating = useAppStore((s) => s.reachCalibrating);
  const ringGain = useAppStore((s) => s.ringGain);
  const setRingGain = useAppStore((s) => s.setRingGain);
  const [calLeft, setCalLeft] = useState(0);
  // 3s countdown: sample while it runs, then commit the range.
  useEffect(() => {
    if (calLeft <= 0) return;
    const id = window.setTimeout(() => {
      if (calLeft === 1) {
        useAppStore.getState().finishReachCal();
        setCalLeft(0);
      } else {
        setCalLeft(calLeft - 1);
      }
    }, 1000);
    return () => window.clearTimeout(id);
  }, [calLeft]);
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      <div className="flex overflow-hidden rounded-lg border border-border">
        {(["key", "chromatic"] as const).map((m) => (
          <button
            key={m}
            onClick={() => setRingMode(m)}
            className={`px-3 py-1.5 font-mono text-xs ${
              m === ringMode ? "bg-accent/20 text-text" : "text-muted hover:text-text"
            }`}
          >
            {m === "key" ? "7 · key" : "12 · chromatic"}
          </button>
        ))}
      </div>
      {ringMode === "key" && (
        <div className="flex flex-wrap gap-1">
          {Object.keys(RING_KEY_PRESETS).map((k) => (
            <button
              key={k}
              onClick={() => setRingKey(k)}
              className={`rounded-md border px-2 py-1 font-mono text-xs ${
                k === ringKey
                  ? "border-accent bg-accent/15 text-text"
                  : "border-border text-muted hover:text-text"
              }`}
            >
              {k}
            </button>
          ))}
        </div>
      )}
      <select
        value={handGate}
        onChange={(e) => setHandGate(e.target.value as typeof handGate)}
        className="rounded-md border border-border bg-surface px-2 py-1 font-mono text-xs text-muted"
        title="When do hands make sound? pinch = thumb+index held (hold the pick), open hand = silent wind-up"
      >
        <option value="pinch">gate: pinch = pick held (↑↓ play) · open = silent</option>
        <option value="shapeDirection">gate: open↓ · fist↑ (shape picks stroke)</option>
        <option value="fistOpen">gate: open hand plays · fist silent</option>
        <option value="depthAndMargins">gate: depth + margins</option>
        <option value="always">gate: always (return strokes pluck!)</option>
      </select>
      <button
        onClick={() => {
          if (calLeft > 0) {
            setCalLeft(0);
            useAppStore.getState().cancelReachCal();
          } else {
            useAppStore.getState().startReachCal();
            setCalLeft(3);
          }
        }}
        className={`rounded-md border px-2 py-1 font-mono text-xs ${
          calLeft > 0 || reachCalibrating
            ? "border-accent bg-accent/15 text-accent"
            : "border-border text-muted hover:text-text"
        }`}
        title="3s reach calibration — strum the FULL range (top string to bottom string) while it counts down. Maps the camera-y range your hand actually travels onto all six strings (fixes a high camera hiding the lower strings)."
      >
        {calLeft > 0 ? `strum! ${calLeft}s` : "reach"}
      </button>
      <span
        className="font-mono text-xs text-muted"
        title="calibrated camera-y range (0 = top of frame, 1 = bottom)"
      >
        y {reachYMin.toFixed(2)}–{reachYMax.toFixed(2)}
      </span>
      <button
        onClick={() => useAppStore.getState().resetReach()}
        disabled={reachYMin === 0 && reachYMax === 1}
        className="rounded-md border border-border px-2 py-1 font-mono text-xs text-muted hover:text-text disabled:opacity-40"
        title="reset reach calibration (map the full frame again)"
      >
        ↺
      </button>
      <label
        className="flex items-center gap-1 font-mono text-xs text-muted"
        title="ring-hand motion gain — higher = less hand travel to switch chords"
      >
        gain
        <input
          type="range"
          min={1}
          max={2.5}
          step={0.1}
          value={ringGain}
          onChange={(e) => setRingGain(Number(e.target.value))}
          className="w-20"
        />
        {ringGain.toFixed(1)}×
      </label>
    </div>
  );
}
