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
  numHands?: 1 | 2;
  pumpFps?: number;
}

const DEFAULT_MODEL_URL = "/models/hand_landmarker.task";

import { useCallback, useEffect, useRef, useState } from "react";
import type { TrackedHand, WorkerIn, WorkerOut } from "../tracking/protocol";

export function useCameraTracking(opts: Options = {}) {
  const { modelUrl = DEFAULT_MODEL_URL, numHands = 2, pumpFps = 30 } = opts;
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const workerRef = useRef<Worker | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const pumpRef = useRef<number>(0);
  const lastSentRef = useRef<number>(0);
  const [status, setStatus] = useState<CameraStatus>("off");
  const [detail, setDetail] = useState<string | null>(null);
  const [snapshot, setSnapshot] = useState<TrackingSnapshot>({ hands: [], tMono: 0, inferMs: 0 });
  const onResultRef = useRef<((s: TrackingSnapshot) => void) | null>(null);
  const onResult = useCallback((cb: (s: TrackingSnapshot) => void) => {
    onResultRef.current = cb;
    return () => { onResultRef.current = null; };
  }, []);

  const stop = useCallback(() => {
    cancelAnimationFrame(pumpRef.current);
    pumpRef.current = 0;
    try {
      workerRef.current?.postMessage({ type: "close" } satisfies WorkerIn);
      workerRef.current?.terminate();
    } catch { /* already gone */ }
    workerRef.current = null;
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    const v = videoRef.current;
    if (v) v.srcObject = null;
    setStatus("off");
    setDetail(null);
    setSnapshot({ hands: [], tMono: 0, inferMs: 0 });
  }, []);

  const start = useCallback(async () => {
    if (pumpRef.current || workerRef.current) return;
    setStatus("requesting");
    setDetail(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: "user" },
        audio: false,
      });
      streamRef.current = stream;
      const video = videoRef.current;
      if (!video) throw new Error("video element not mounted");
      video.srcObject = stream;
      video.muted = true;
      try { await video.play(); } catch { /* muted play usually ok */ }
      setStatus("loading-model");
      const worker = new Worker(
        new URL("../tracking/tracking.worker.ts", import.meta.url),
        { type: "module" },
      );
      workerRef.current = worker;
      const ready = new Promise<void>((resolve, reject) => {
        const timeout = window.setTimeout(() => reject(new Error("model load timeout")), 30000);
        const onMsg = (ev: MessageEvent<WorkerOut>) => {
          const msg = ev.data;
          if (msg.type === "ready") {
            window.clearTimeout(timeout);
            worker.removeEventListener("message", onMsg);
            resolve();
          } else if (msg.type === "error") {
            window.clearTimeout(timeout);
            worker.removeEventListener("message", onMsg);
            reject(new Error(msg.message));
          }
        };
        worker.addEventListener("message", onMsg);
      });
      worker.postMessage({ type: "init", modelUrl, numHands } satisfies WorkerIn);
      worker.addEventListener("message", (ev: MessageEvent<WorkerOut>) => {
        const msg = ev.data;
        if (msg.type === "result") {
          const snap: TrackingSnapshot = { hands: msg.hands, tMono: msg.tMono, inferMs: msg.inferMs };
          setSnapshot(snap);
          onResultRef.current?.(snap);
        } else if (msg.type === "error") {
          setDetail(msg.message);
        }
      });
      try {
        await ready;
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        if (/fetch|404|load|network/i.test(message)) setStatus("model-missing");
        else setStatus("error");
        setDetail(message);
        return;
      }
      setStatus("ready");
      const interval = 1000 / pumpFps;
      const pump = () => {
        pumpRef.current = requestAnimationFrame(pump);
        const v = videoRef.current;
        const w = workerRef.current;
        if (!v || !w || v.readyState < 2 || v.videoWidth === 0) return;
        const now = performance.now();
        if (now - lastSentRef.current < interval) return;
        lastSentRef.current = now;
        try {
          createImageBitmap(v).then((bitmap) => {
            workerRef.current?.postMessage(
              { type: "frame", bitmap, tMono: performance.now() } satisfies WorkerIn,
              [bitmap],
            );
          }).catch(() => { /* frame skipped */ });
        } catch { /* frame skipped */ }
      };
      pumpRef.current = requestAnimationFrame(pump);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (/denied|permission|notallowed/i.test(message)) setStatus("denied");
      else setStatus("error");
      setDetail(message);
    }
  }, [modelUrl, numHands, pumpFps]);

  useEffect(() => () => {
    cancelAnimationFrame(pumpRef.current);
    try { workerRef.current?.terminate(); } catch { /* gone */ }
    streamRef.current?.getTracks().forEach((t) => t.stop());
  }, []);

  return { videoRef, status, detail, snapshot, start, stop, onResult };
}
export type { TrackedHand };

