/// <reference lib="webworker" />
/**
 * Tracking worker (M3): HandLandmarker off the main thread.
 *
 * Main thread pumps ImageBitmaps (~30fps, TRANSFERABLE). The worker detects
 * and posts back plain landmark arrays. Inference never blocks rendering or
 * audio scheduling.
 *
 * The model file must be self-hosted: copy hand_landmarker.task into
 * public/models/ (see PLAN_V2 §11). Vite serves it verbatim at /models/...
 */
import { FilesetResolver, HandLandmarker } from "@mediapipe/tasks-vision";
import type { TrackedHand, WorkerIn, WorkerOut } from "./protocol";

let landmarker: HandLandmarker | null = null;
let closed = false;

function post(msg: WorkerOut, transfer: Transferable[] = []): void {
  self.postMessage(msg, { transfer } as StructuredSerializeOptions);
}

self.onmessage = async (ev: MessageEvent<WorkerIn>) => {
  const msg = ev.data;
  if (msg.type === "close") {
    closed = true;
    try { landmarker?.close(); } catch { /* already closed */ }
    landmarker = null;
    return;
  }
  if (msg.type === "init") {
    try {
      const vision = await FilesetResolver.forVisionTasks(
        // WASM runtime, pinned to the installed package version. (A bare
        // `new URL("@mediapipe/tasks-vision/wasm", import.meta.url)` does NOT
        // resolve a node_modules specifier in the browser — it 404s.)
        "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.0.1/wasm",
      );
      landmarker = await HandLandmarker.createFromOptions(vision, {
        baseOptions: {
          modelAssetPath: msg.modelUrl,
          delegate: "GPU",
        },
        runningMode: "VIDEO",
        numHands: msg.numHands,
        minHandDetectionConfidence: 0.5,
        minHandPresenceConfidence: 0.5,
        minTrackingConfidence: 0.5,
      });
      post({ type: "ready" });
    } catch (err) {
      post({
        type: "error",
        message: err instanceof Error ? err.message : String(err),
      });
    }
    return;
  }
  if (msg.type === "frame") {
    if (closed || !landmarker) {
      msg.bitmap.close();
      return;
    }
    try {
      const t0 = performance.now();
      // detectForVideo needs a MONOTONIC timestamp; the capture time is the
      // truthful one (not arrival time) — keeps interpolation honest.
      const res = landmarker.detectForVideo(msg.bitmap, msg.tMono);
      const inferMs = performance.now() - t0;
      const hands: TrackedHand[] = (res.landmarks ?? []).map((lm, i) => ({
        handedness: res.handedness?.[i]?.[0]?.categoryName,
        confidence: res.handedness?.[i]?.[0]?.score ?? 0,
        points: lm.map((p) => ({ x: p.x, y: p.y, z: p.z ?? 0 })),
      }));
      msg.bitmap.close();
      // Landmark count is small (~2x21x3 numbers); plain post is fine.
      post({ type: "result", tMono: msg.tMono, hands, inferMs });
    } catch (err) {
      msg.bitmap.close();
      post({
        type: "error",
        message: err instanceof Error ? err.message : String(err),
      });
    }
  }
};

export {};
