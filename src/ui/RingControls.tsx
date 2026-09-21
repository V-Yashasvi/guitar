/**
 * Ring mode + key controls (M1): 7 key-relative segments or 12 chromatic roots.
 * Plain React — no canvas, no hot path.
 */
import { RING_KEY_PRESETS } from "../domain/constants";
import { useAppStore } from "../store/useAppStore";

export function RingControls() {
  const ringMode = useAppStore((s) => s.ringMode);
  const ringKey = useAppStore((s) => s.ringKey);
  const setRingMode = useAppStore((s) => s.setRingMode);
  const setRingKey = useAppStore((s) => s.setRingKey);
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
    </div>
  );
}
