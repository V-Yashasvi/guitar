/** Plain-data contract shared by the camera tracker and hand adapter. */

/** One hand's worth of landmarks, as plain arrays. */
export interface TrackedHand {
  handedness: string | undefined;
  confidence: number;
  /** 21 landmarks in normalized camera space. */
  points: Array<{ x: number; y: number; z: number }>;
}
