/**
 * Camera controls and the hidden video source.
 *
 * There is deliberately NO camera preview any more. The hand skeletons are
 * drawn on the panels themselves (see tracking/skeletonDraw), which puts the
 * hand and the strings/ring it is playing in one coordinate space — and means
 * the player's face and body are never rendered anywhere in the app.
 *
 * The <video> element still has to exist and keep playing: MediaPipe decodes
 * its frames straight off that element, so removing it (or `display:none`ing
 * it) kills hand tracking entirely. It is kept at 1x1 px, fully transparent
 * and non-interactive — present for the decoder, invisible to the user.
 */
import type { RefObject } from "react";
import type { CameraStatus } from "../hooks/useCameraTracking";

/**
 * The off-screen camera source. Mount once and keep it mounted for the app's
 * life — `useCameraTracking` attaches the MediaStream to this element and
 * hands the same element to `detectForVideo` on every frame.
 */
export function CameraVideoSource({ videoRef }: { videoRef: RefObject<HTMLVideoElement | null> }) {
  return (
    <video
      ref={videoRef}
      playsInline
      muted
      aria-hidden
      tabIndex={-1}
      className="pointer-events-none fixed left-0 top-0 opacity-0"
      style={{ width: 1, height: 1 }}
    />
  );
}

/** Start/stop camera access and show concise status or actionable errors. */
export function CameraControls({ status, detail, onStart, onStop }: {
  status: CameraStatus;
  detail: string | null;
  onStart: () => void;
  onStop: () => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-3 text-sm">
      {status === "ready" ? (
        <button
          onClick={onStop}
          className="rounded-lg border border-border px-3 py-1.5 font-medium"
        >
          Turn camera off
        </button>
      ) : status === "requesting" || status === "loading-model" ? (
        <span className="tnum text-warn" role="status">
          {status === "requesting" ? "Waiting for camera access…" : "Starting hand tracking…"}
        </span>
      ) : (
        <button
          onClick={onStart}
          className="rounded-lg border border-accent bg-accent/15 px-3 py-1.5 font-medium"
        >
          Allow camera
        </button>
      )}
      {status === "denied" && (
        <span className="text-err">Camera access was denied. Allow it in your browser settings, then retry.</span>
      )}
      {status === "model-missing" && (
        <span className="text-err">Hand tracking could not load its model.</span>
      )}
      {status === "error" && detail && (
        <span className="text-err">{detail}</span>
      )}
    </div>
  );
}
