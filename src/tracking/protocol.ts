/**
 * Tracking worker protocol (M3): the UI thread owns video + canvas, the worker
 * owns the HandLandmarker. Structured-clone messages only — landmarks are
 * plain arrays, never class instances.
 */

export interface TrackingInit {
  type: "init";
  /** Absolute URL of hand_landmarker.task (self-hosted under /models). */
  modelUrl: string;
  numHands: 1 | 2;
}

export interface TrackingFrame {
  type: "frame";
  /** Video frame to detect on. Transferable — zero copy. */
  bitmap: ImageBitmap;
  /** performance.now() captured when the frame was grabbed. */
  tMono: number;
}

export interface TrackingClose {
  type: "close";
}

/** One hand's worth of landmarks, as plain arrays. */
export interface TrackedHand {
  handedness: string | undefined;
  confidence: number;
  /** 21 landmarks in normalized camera space. */
  points: Array<{ x: number; y: number; z: number }>;
}

export interface TrackingResult {
  type: "result";
  tMono: number;
  hands: TrackedHand[];
  /** Worker-side inference time, ms (for the perf readout). */
  inferMs: number;
}

export interface TrackingReady {
  type: "ready";
}

export interface TrackingError {
  type: "error";
  message: string;
}

export type WorkerIn = TrackingInit | TrackingFrame | TrackingClose;
export type WorkerOut = TrackingReady | TrackingResult | TrackingError;
