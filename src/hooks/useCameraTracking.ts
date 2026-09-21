/**
 * Camera tracking (M3) — MAIN-THREAD Hand Landmarker.
 *
 * History: this first shipped as a module worker, but MediaPipe's loader
 * defines its WASM factory via `importScripts`, which does not exist in
 * module workers — the notorious "ModuleFactory not set" error. On the main
 * thread the loader is injected as a plain <script> tag, which always works.
 * GPU inference is ~12 ms/frame (official benchmark), so the rAF loop stays
 * smooth; if this ever becomes a problem the fix is a CLASSIC worker, not a
 * module one.
 *
 * WASM runtime is self-hosted at /wasm (copied from the installed package),
 * the model at /models — nothing loads from a CDN.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { FilesetResolver, HandLandmarker } from "@mediapipe/tasks-vision";
import type { TrackedHand } from "../tracking/protocol";

export type CameraStatus =
  | "off"
  | "requesting"
  | "loading-model"
  | "ready"
  | "model-missing"
  | "denied"
  | "error";

export interface TrackingSnapshot {
  hands: TrackedHand[];
  tMono: number;
  inferMs: number;
}

interface Options {
  modelUrl?: string;
  wasmUrl?: string;
  numHands?: 1 | 2;
  pumpFps?: number;
}

const DEFAULT_MODEL_URL = "/models/hand_landmarker.task";
const DEFAULT_WASM_URL = "/wasm";

export function useCameraTracking(opts: Options = {}) {
  const {
    modelUrl = DEFAULT_MODEL_URL,
    wasmUrl = DEFAULT_WASM_URL,
    numHands = 2,
    pumpFps = 30,
  } = opts;
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const landmarkerRef = useRef<HandLandmarker | null>(null);
  const pumpRef = useRef<number>(0);
  const runningRef = useRef(false);
  const lastVideoTimeRef = useRef(-1);
  const lastTsRef = useRef(0);
  const lastSentRef = useRef(0);
  const [status, setStatus] = useState<CameraStatus>("off");
  const [detail, setDetail] = useState<string | null>(null);
  const [snapshot, setSnapshot] = useState<TrackingSnapshot>({ hands: [], tMono: 0, inferMs: 0 });
  const onResultRef = useRef<((s: TrackingSnapshot) => void) | null>(null);
  const onResult = useCallback((cb: (s: TrackingSnapshot) => void) => {
    onResultRef.current = cb;
    return () => { onResultRef.current = null; };
  }, []);
  const stop = useCallback(() => {
    runningRef.current = false;
    cancelAnimationFrame(pumpRef.current);
    pumpRef.current = 0;
    try { landmarkerRef.current?.close(); } catch { /* already closed */ }
    landmarkerRef.current = null;
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    const v = videoRef.current;
    if (v) v.srcObject = null;
    lastVideoTimeRef.current = -1;
    setStatus("off");
    setDetail(null);
    setSnapshot({ hands: [], tMono: 0, inferMs: 0 });
  }, []);

  const start = useCallback(async () => {
    if (runningRef.current) return;
    runningRef.current = true;
    setStatus("requesting");
    setDetail(null);
    try {
      // 1. Camera.
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: "user" },
        audio: false,
      });
      if (!runningRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      streamRef.current = stream;
      const video = videoRef.current;
      if (!video) throw new Error("video element not mounted");
      video.srcObject = stream;
      video.muted = true;
      try { await video.play(); } catch { /* muted play usually ok */ }

      // 2. Model. GPU first; CPU is the honest fallback.
      setStatus("loading-model");
      const vision = await FilesetResolver.forVisionTasks(wasmUrl);
      const base = { modelAssetPath: modelUrl };
      const shared = {
        runningMode: "VIDEO" as const,
        numHands,
        minHandDetectionConfidence: 0.5,
        minHandPresenceConfidence: 0.5,
        minTrackingConfidence: 0.5,
      };
      let landmarker: HandLandmarker;
      let delegate: "GPU" | "CPU" = "GPU";
      try {
        landmarker = await HandLandmarker.createFromOptions(vision, {
          baseOptions: { ...base, delegate: "GPU" }, ...shared,
        });
      } catch {
        delegate = "CPU";
        landmarker = await HandLandmarker.createFromOptions(vision, {
          baseOptions: { ...base, delegate: "CPU" }, ...shared,
        });
      }
      if (!runningRef.current) {
        try { landmarker.close(); } catch { /* gone */ }
        return;
      }
      landmarkerRef.current = landmarker;
      setDetail(`delegate: ${delegate.toLowerCase()}`);
      setStatus("ready");
      // 3. Pump: detect only on NEW frames, at ~pumpFps.
      const interval = 1000 / pumpFps;
      const pump = () => {
        if (!runningRef.current) return;
        pumpRef.current = requestAnimationFrame(pump);
        const v = videoRef.current;
        const lm = landmarkerRef.current;
        if (!v || !lm || v.readyState < 2 || v.videoWidth === 0) return;
        const now = performance.now();
        if (now - lastSentRef.current < interval) return;
        if (v.currentTime === lastVideoTimeRef.current) return;
        lastSentRef.current = now;
        lastVideoTimeRef.current = v.currentTime;
        // detectForVideo wants a strictly increasing MONOTONIC timestamp.
        let ts = Math.round(now);
        if (ts <= lastTsRef.current) ts = lastTsRef.current + 1;
        lastTsRef.current = ts;
        try {
          const t0 = performance.now();
          const res = lm.detectForVideo(v, ts);
          const inferMs = performance.now() - t0;
          const hands: TrackedHand[] = (res.landmarks ?? []).map((points, i) => ({
            handedness: res.handedness?.[i]?.[0]?.categoryName,
            confidence: res.handedness?.[i]?.[0]?.score ?? 0,
            points: points.map((p) => ({ x: p.x, y: p.y, z: p.z ?? 0 })),
          }));
          const snap: TrackingSnapshot = { hands, tMono: now, inferMs };
          setSnapshot(snap);
          onResultRef.current?.(snap);
        } catch (err) {
          // A bad frame must never kill the loop — note it and move on.
          setDetail(err instanceof Error ? err.message : String(err));
        }
      };
      pumpRef.current = requestAnimationFrame(pump);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (/denied|permission|notallowed/i.test(message)) setStatus("denied");
      else if (/fetch|404|load|network|wasm/i.test(message)) setStatus("model-missing");
      else setStatus("error");
      setDetail(message);
      runningRef.current = false;
    }
  }, [modelUrl, wasmUrl, numHands, pumpFps]);

  useEffect(() => () => {
    runningRef.current = false;
    cancelAnimationFrame(pumpRef.current);
    try { landmarkerRef.current?.close(); } catch { /* gone */ }
    streamRef.current?.getTracks().forEach((t) => t.stop());
  }, []);

  return { videoRef, status, detail, snapshot, start, stop, onResult };
}
export type { TrackedHand };
