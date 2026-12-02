/**
 * Hand skeleton overlay, drawn on the chord and strings panels.
 *
 * Both panels draw the skeleton in PANEL-LOCAL normalized coordinates, using
 * the very same mapping the pointer for that hand went through (see
 * `mapHandLandmarks` in handMapping). That is the whole point: the ringed
 * "aim point" must land exactly on the ghost/crosshair the panel is already
 * drawing, so what you see is where the instrument thinks your hand is.
 * Drawing raw camera landmarks here would put the hand somewhere the panel
 * does not, which is the most confusing thing this overlay could do.
 *
 * The panel is a dark surface, so strokes are drawn light-on-dark.
 */
import { pickPoint, pickPointFor, ringPoint, type Landmark3D } from "./landmarks";

/** MediaPipe hand skeleton topology (21 landmarks). */
const HAND_BONES: ReadonlyArray<readonly [number, number]> = [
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
const THUMB_TIP = 4;

/** "C" drives the chord ring, "S" drives the strings. */
export type HandRole = "C" | "S";
export const ROLE_COLORS: Record<HandRole, string> = { C: "#22d3ee", S: "#f59e0b" };

export interface HandOverlay {
  points: Landmark3D[];
  armed: boolean;
  strokeDir?: -1 | 0 | 1;
  leadingFinger?: boolean;
}

/**
 * The landmark that actually drives the panel.
 *
 * For the strum hand this is direction-dependent — index leading a downstroke,
 * thumb leading an upstroke — and it calls the same `pickPointFor` the adapter
 * uses, so the ringed marker can never disagree with the pointer.
 */
export function aimPointFor(
  role: HandRole,
  points: readonly Landmark3D[],
  strokeDir: -1 | 0 | 1 = 0,
  leadingFinger = false,
) {
  if (role === "C") return ringPoint(points);
  // Under the "fingerStrum" gate the pick rides the finger the POSE selects —
  // the index for a "down" pose, the thumb for an "up" one, and the neutral palm
  // blend while no pose is held. Must match handAdapter.toObservation exactly
  // or the ringed marker drifts off the pick the panel is actually using.
  return leadingFinger ? pickPointFor(points, strokeDir) : pickPoint(points);
}

export interface SkeletonStyle {
  /** Panel size in CSS px; points are normalized 0..1 against it. */
  w: number;
  h: number;
  role: HandRole;
  /** Gate state: dimmed while the hand is moving silently. */
  armed: boolean;
  /** Strum hand only: the pose's finger (+1 down/index, -1 up/thumb, 0 = no pose). */
  strokeDir?: -1 | 0 | 1;
  /** Strum hand only: "fingerStrum" gate — the pick is the leading finger. */
  leadingFinger?: boolean;
  /**
   * Panel-local point the panel is ACTUALLY acting on, when it is not simply the
   * hand's own aim point.
   *
   * Needed for the "sweepStrum" gate, where the pick is a synthesized sweep: the
   * hand stays where the player put it while the pick travels the strings. The
   * ringed marker must ride the PICK, not the hand, or the overlay's central
   * promise — "the ring is where the instrument thinks you are" — breaks exactly
   * when the player is looking at it. A dashed leader joins the two so the
   * offset reads as intentional.
   */
  aimOverride?: { x: number; y: number } | null;
}

/**
 * Draw one hand. Assumes the caller has already scaled the context by dpr
 * (every panel's draw loop does) and is inside a save()/restore().
 */
export function drawHandSkeleton(
  ctx: CanvasRenderingContext2D,
  points: readonly Landmark3D[],
  { w, h, role, armed, strokeDir = 0, leadingFinger = false, aimOverride = null }: SkeletonStyle,
): void {
  if (points.length < 21) return;
  const color = ROLE_COLORS[role];
  const alpha = armed ? 1 : 0.45;
  const bone = `rgba(226,232,240,${0.55 * alpha})`;
  const joint = `rgba(226,232,240,${0.8 * alpha})`;
  const p = (i: number) => ({ x: points[i]!.x * w, y: points[i]!.y * h });

  // Bones. The index finger is the aiming ray — draw it in the role colour.
  ctx.lineWidth = 2;
  ctx.lineCap = "round";
  for (const [a, b] of HAND_BONES) {
    const pa = p(a), pb = p(b);
    ctx.strokeStyle = INDEX_BONES.has(`${a}-${b}`) ? color : bone;
    ctx.beginPath();
    ctx.moveTo(pa.x, pa.y);
    ctx.lineTo(pb.x, pb.y);
    ctx.stroke();
  }

  // Landmark dots — every joint MediaPipe tracks.
  ctx.fillStyle = joint;
  for (let i = 0; i < points.length; i++) {
    const q = p(i);
    ctx.beginPath();
    ctx.arc(q.x, q.y, 2, 0, Math.PI * 2);
    ctx.fill();
  }

  // Fingertips; the index tip leads the hand, so it gets the emphasis.
  for (const tip of FINGERTIPS) {
    const q = p(tip);
    ctx.beginPath();
    ctx.fillStyle = color;
    ctx.globalAlpha = alpha;
    ctx.arc(q.x, q.y, tip === INDEX_TIP ? 5 : 3.5, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  // The aim point: the exact pixel the panel acts on. Ringed so the eye can
  // lock the hand onto the ghost/crosshair underneath it.
  //
  // `aimOverride` wins when supplied — under "sweepStrum" the pick is a generated
  // sweep, so the hand's own landmarks are NOT where the instrument is acting.
  // Deriving the ring from the hand there would show the pick in one place while
  // the panel heard it in another, which is the single most misleading thing
  // this overlay could draw.
  const handAim = aimPointFor(role, points, strokeDir, leadingFinger);
  const aim = aimOverride ?? handAim;
  const ax = aim.x * w, ay = aim.y * h;
  // Leader from the hand's true aim point to the pick, so a detached pick reads
  // as "your hand is here, the stroke is there" rather than as a glitch.
  if (aimOverride && (Math.abs(aimOverride.x - handAim.x) > 0.005 || Math.abs(aimOverride.y - handAim.y) > 0.005)) {
    ctx.beginPath();
    ctx.moveTo(handAim.x * w, handAim.y * h);
    ctx.lineTo(ax, ay);
    ctx.strokeStyle = "rgba(245,158,11,0.5)";
    ctx.lineWidth = 1.5;
    ctx.setLineDash([4, 4]);
    ctx.stroke();
    ctx.setLineDash([]);
  }
  // Under the fingerStrum gate, ring the POSE's finger so it is obvious which
  // one is playing — that is the whole point of the mode. A "down" pose (fist,
  // only the index out) rings the INDEX; an "up" pose (fist, only the thumb out)
  // rings the THUMB. Nothing is ringed while no pose is held (strokeDir 0): the
  // player has not committed to a finger, so the pick is the neutral palm blend.
  if (role === "S" && leadingFinger && strokeDir !== 0) {
    const lead = p(strokeDir < 0 ? THUMB_TIP : INDEX_TIP);
    ctx.beginPath();
    ctx.arc(lead.x, lead.y, 9, 0, Math.PI * 2);
    ctx.strokeStyle = "rgba(255,255,255,0.6)";
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.arc(ax, ay, 7, 0, Math.PI * 2);
  ctx.strokeStyle = armed ? "#ffffff" : "rgba(226,232,240,0.5)";
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // Role letter at the wrist, so it is obvious which hand drives what.
  const wrist = p(0);
  ctx.font = "bold 12px ui-monospace, monospace";
  ctx.textAlign = "center";
  ctx.textBaseline = "bottom";
  ctx.fillStyle = color;
  ctx.globalAlpha = alpha;
  ctx.fillText(role, wrist.x, wrist.y - 10);
  ctx.globalAlpha = 1;
}