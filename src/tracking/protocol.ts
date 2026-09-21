/**
 * Tracking data types (M3). Originally a worker protocol; tracking now runs
 * on the main thread (see useCameraTracking for why). The plain-data shapes
 * are kept as the shared contract between the tracker and the hand adapter.
 */

/** One hand's worth of landmarks, as plain arrays. */
export interface TrackedHand {
  handedness: string | undefined;
  confidence: number;
  /** 21 landmarks in normalized camera space. */
  points: Array<{ x: number; y: number; z: number }>;
}
