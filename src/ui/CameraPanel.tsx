import type { RefObject } from "react";
import type { CameraStatus } from "../hooks/useCameraTracking";

/** Always-visible webcam preview. Hidden until the camera runs. */
export function CameraPreview({ videoRef, status }: {
  videoRef: RefObject<HTMLVideoElement | null>;
  status: CameraStatus;
}) {
  return (
    <div className="relative h-full w-full overflow-hidden rounded-xl border border-border bg-surface">
      <video
        ref={videoRef}
        playsInline
        muted
        className="h-full w-full -scale-x-100 object-cover"
      />
      {status !== "ready" && (
        <div className="absolute inset-0 flex items-center justify-center p-4 text-center text-sm text-muted">
          camera off — hands cannot drive the instrument yet
        </div>
      )}
    </div>
  );
}

/** Start/stop + status line for the camera. Errors are shown honestly. */
export function CameraControls({ status, detail, onStart, onStop }: {
  status: CameraStatus;
  detail: string | null;
  onStart: () => void;
  onStop: () => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2 text-xs">
      {status === "ready" ? (
        <button
          onClick={onStop}
          className="rounded-lg border border-border px-3 py-1.5 font-medium"
        >
          ⏹ stop camera
        </button>
      ) : status === "requesting" || status === "loading-model" ? (
        <span className="tnum text-warn">
          {status === "requesting" ? "requesting camera…" : "loading hand model (~30 MB)…"}
        </span>
      ) : (
        <button
          onClick={onStart}
          className="rounded-lg border border-accent bg-accent/15 px-3 py-1.5 font-medium"
        >
          📷 enable camera — play with your hands
        </button>
      )}
      <span className="tnum text-muted">hands: {status}</span>
      {status === "denied" && (
        <span className="text-err">camera blocked — allow access in the browser bar, then retry</span>
      )}
      {status === "model-missing" && (
        <span className="text-err">hand model not found at /models/hand_landmarker.task</span>
      )}
      {detail && status !== "ready" && (
        <span className="tnum text-muted">{detail}</span>
      )}
    </div>
  );
}

/** The model file is large (~30MB); this explains a slow load honestly. */
export function LoadingOverlay({ visible }: { visible: boolean }) {
  if (!visible) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-void/80">
      <div className="tnum text-sm text-muted">loading hand-tracking model…</div>
    </div>
  );
}
