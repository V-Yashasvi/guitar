/**
 * Camera preview + CV skeleton overlay (M3.2).
 *
 * The overlay draws the standard 21-point hand skeleton most CV demos show:
 * bones between joints, dots on every landmark, enlarged fingertips, and a
 * role letter so the user knows which hand drives which panel. Landmarks are
 * in normalized VIDEO space; the preview uses `object-cover`, so the overlay
 * applies the same cover crop/scale to stay glued to the real hand.
 */
import { useEffect, useRef, type RefObject } from "react";
import type { CameraStatus, TrackedHand } from "../hooks/useCameraTracking";

/** MediaPipe hand skeleton topology (21 landmarks). */
const HAND_BONES: Array<[number, number]> = [
  [0, 1], [1, 2], [2, 3], [3, 4],            // thumb
  [0, 5], [5, 6], [6, 7], [7, 8],            // index
  [5, 9], [9, 10], [10, 11], [11, 12],       // middle
  [9, 13], [13, 14], [14, 15], [15, 16],     // ring
  [13, 17], [17, 18], [18, 19], [19, 20],    // pinky
  [0, 17],                                    // palm base
];
const INDEX_BONES = new Set(["5-6", "6-7", "7-8"]);
const FINGERTIPS = [4, 8, 12, 16, 20];
const INDEX_TIP = 8;

export function CameraPreview({ videoRef, status, hands, mirror, swapHands }: {
  videoRef: RefObject<HTMLVideoElement | null>;
  status: CameraStatus;
  hands: TrackedHand[];
  mirror: boolean;
  swapHands: boolean;
}) {
  return (
    <div className="relative h-full w-full overflow-hidden rounded-xl border border-border bg-surface">
      <video
        ref={videoRef}
        playsInline
        muted
        className="h-full w-full -scale-x-100 object-cover"
      />
      {status === "ready" && <SkeletonOverlay videoRef={videoRef} hands={hands} mirror={mirror} swapHands={swapHands} />}
      {status !== "ready" && (
        <div className="absolute inset-0 flex items-center justify-center p-4 text-center text-sm text-muted">
          camera off — hands cannot drive the instrument yet
        </div>
      )}
      {status === "ready" && (
        <div className="pointer-events-none absolute bottom-1 left-2 text-[10px] text-muted">
          <span style={{ color: "#22d3ee" }}>C</span> chord hand · index tip aims the ring ·{" "}
          <span style={{ color: "#f59e0b" }}>S</span> strum hand
        </div>
      )}
    </div>
  );
}

/** Role letter for a hand: "C" (chords/ring) or "S" (strums/strings). */
function roleLetter(handedness: string | undefined, swapHands: boolean): "C" | "S" {
  const isLeft = (handedness ?? "").toLowerCase().startsWith("left");
  const drivesRing = isLeft !== swapHands; // XOR: swap flips the role
  return drivesRing ? "C" : "S";
}

const ROLE_COLORS: Record<"C" | "S", string> = {
  C: "#22d3ee",
  S: "#f59e0b",
};

/** Canvas overlay: 21-point skeletons drawn cover-cropped onto the video. */
export function SkeletonOverlay({ videoRef, hands, mirror, swapHands }: {
  videoRef: RefObject<HTMLVideoElement | null>;
  hands: TrackedHand[];
  mirror: boolean;
  swapHands: boolean;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = canvasRef.current;
    const video = videoRef.current;
    if (!canvas || !video) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const r = canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const W = Math.round(r.width * dpr), H = Math.round(r.height * dpr);
    if (canvas.width !== W || canvas.height !== H) {
      canvas.width = W; canvas.height = H;
    }
    ctx.clearRect(0, 0, W, H);
    if (!video.videoWidth || !video.videoHeight) return;
    ctx.save();
    ctx.scale(dpr, dpr);
    // object-cover mapping: scale video to cover the box, centre the overflow.
    const scale = Math.max(r.width / video.videoWidth, r.height / video.videoHeight);
    const offX = (r.width - video.videoWidth * scale) / 2;
    const offY = (r.height - video.videoHeight * scale) / 2;
    // The <video> is always CSS-mirrored (-scale-x-100) for a selfie view.
    // MediaPipe x is unmirrored, so flip it here or skeletons land on the
    // opposite hand. `mirror` is the instrument mapping, not this preview.
    const px = (x: number) => ((1 - x) * video.videoWidth) * scale + offX;
    const py = (y: number) => (y * video.videoHeight) * scale + offY;

    for (const hand of hands) {
      const role = roleLetter(hand.handedness, swapHands);
      const color = ROLE_COLORS[role];
      const p = (i: number) => {
        const q = hand.points[i];
        return q ? { x: px(q.x), y: py(q.y) } : null;
      };
      // Bones. Index finger is the aiming ray — draw it in the role color.
      ctx.lineWidth = 2;
      ctx.lineCap = "round";
      for (const [a, b] of HAND_BONES) {
        const pa = p(a), pb = p(b);
        if (!pa || !pb) continue;
        ctx.strokeStyle = INDEX_BONES.has(`${a}-${b}`) ? color : "rgba(255,255,255,0.55)";
        ctx.beginPath();
        ctx.moveTo(pa.x, pa.y); ctx.lineTo(pb.x, pb.y);
        ctx.stroke();
      }
      // Landmark dots — every joint MediaPipe tracks.
      ctx.fillStyle = "rgba(255,255,255,0.85)";
      for (let i = 0; i < hand.points.length; i++) {
        const q = p(i);
        if (!q) continue;
        ctx.beginPath();
        ctx.arc(q.x, q.y, 2.5, 0, Math.PI * 2);
        ctx.fill();
      }
      // Fingertip emphasis. Index tip is the chord-aiming point.
      for (const tip of FINGERTIPS) {
        const q = p(tip);
        if (!q) continue;
        ctx.beginPath();
        ctx.fillStyle = color;
        ctx.arc(q.x, q.y, tip === INDEX_TIP ? 7 : 4.5, 0, Math.PI * 2);
        ctx.fill();
        if (tip === INDEX_TIP) {
          ctx.strokeStyle = "#fff";
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.arc(q.x, q.y, 11, 0, Math.PI * 2);
          ctx.stroke();
        }
      }
      // Role letter at the wrist, "index" at the aiming tip.
      const w0 = p(0);
      if (w0) {
        ctx.font = "bold 12px ui-monospace, monospace";
        ctx.textAlign = "center";
        ctx.textBaseline = "bottom";
        ctx.fillStyle = color;
        ctx.fillText(role, w0.x, w0.y - 10);
      }
      const tip = p(INDEX_TIP);
      if (tip && role === "C") {
        ctx.font = "10px ui-monospace, monospace";
        ctx.textAlign = "left";
        ctx.textBaseline = "middle";
        ctx.fillStyle = color;
        ctx.fillText("index", tip.x + 14, tip.y);
      }
    }
    ctx.restore();
  }, [hands, mirror, swapHands, videoRef]);
  return <canvas ref={canvasRef} className="absolute inset-0 h-full w-full" />;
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
