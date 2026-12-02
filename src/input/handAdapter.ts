/**
 * Hand adapter: tracked hands -> Pointer[].
 * Left hand drives the chord ring, right hand drives the strings.
 * Consumes results from useCameraTracking and owns per-hand velocity state
 * and gates. The panels never know the input source.
 */
import { INPUT_DEFAULTS, type InputConfig } from "../domain/constants";
import type { Pointer, PointerSource } from "../domain/types";
import { createGate, updateGate, GATE_MIN_CONFIDENCE, type GateState } from "../tracking/handGate";
import {
  HAND_MAPPING_DEFAULTS,
  mapHandsToPointers,
  type HandMappingConfig,
  type HandObservation,
  type HandRole,
  reachRemap,
  resolveHandRole,
} from "../tracking/handMapping";
import {
  depthFromPalm,
  handFacing,
  isFist,
  isOpenHand,
  isPinch,
  pinchRatio,
  pickPoint,
  pickPointFor,
  ringPoint,
  strumPose,
  type HandFacing,
  type Landmark3D,
  type StrumPose,
} from "../tracking/landmarks";
import type { TrackedHand } from "../tracking/protocol";
import {
  beginSweep,
  shouldArm,
  sweepFinished,
  sweepYAt,
  SWEEP_TRIGGER_VY_OFF,
  type SweepState,
} from "../tracking/strumSweep";
import type { InputAdapter } from "./types";

interface HandRuntime {
  gate: GateState;
  /** Smoothed resting y (reach-remapped) of the STRUM hand; see strumCentreY. */
  restY: number;
  /** True once restY has seen enough still frames to be trusted. */
  restSeen: number;
  /**
   * Committed stroke direction for the STRUM hand: +1 down (index leads),
   * -1 up (thumb leads), 0 unknown.
   *
   * Latched, not recomputed per frame, so the pick cannot flicker between
   * fingers on a jittery frame or mid-stroke. It is resolved from the
   * PREVIOUS frame's movement (see `resolveStrokeDir`) and never falls back
   * across fingers: 0 means "no direction yet", and `pickPointFor` uses the
   * stable palm blend for that frame rather than guessing.
   */
  strokeDir: -1 | 0 | 1;
  /**
   * "sweepStrum": the synthesized stroke in flight, or null. See strumSweep.ts —
   * the stroke is generated rather than traced, which is what guarantees all six
   * strings sound on every wrist movement.
   */
  sweep: SweepState | null;
  /** "sweepStrum": when the last stroke began, for the refractory period. */
  lastSweepT: number;
  /**
   * "sweepStrum": re-arm latch. True while the hand is in a strumming motion,
   * false once it settles. Guarantees one stroke per physical gesture — without
   * it, decaying smoothed velocity re-triggered extra strokes after a flick.
   */
  sweepArmed: boolean;
  /**
   * "sweepStrum": has this hand been observed at rest at least once since it
   * appeared? A hand entering the frame is moving — it is being raised into
   * position — and that transient was firing a strum before the player had done
   * anything. No stroke may start until the hand has settled once.
   */
  wasStill: boolean;
  /**
   * "sweepStrum": the direction of the last stroke that fired, and whether the
   * hand has since shown a DIFFERENT shape.
   *
   * This is what makes one gesture fire exactly one stroke. The re-arm latch
   * alone was not enough: after a downstroke the smoothed velocity keeps decaying
   * while still reading as "downward", so it re-matched the open-hand shape and
   * fired again — one flick could strum two or three times. Requiring the shape
   * to LEAVE (open -> fist, or fist -> half) and come back is a gesture boundary
   * that velocity decay cannot fake, because in this mode the shape and the
   * travel direction must already agree to play at all.
   */
  lastFiredDir: -1 | 0 | 1;
  sawOtherShape: boolean;
}

export interface HandAdapterConfig {
  input: InputConfig;
  mapping: HandMappingConfig;
}

export const HAND_ADAPTER_DEFAULTS: HandAdapterConfig = {
  input: INPUT_DEFAULTS,
  mapping: HAND_MAPPING_DEFAULTS,
};

/**
 * How fast the strum hand's resting point is learned, and how still a hand must
 * be to count as "at rest".
 *
 * SLOW on purpose. The centre must not chase the hand mid-strum, or every stroke
 * would drag the pivot around and the strings would swim. It only moves while
 * the hand is nearly parked, so it converges to wherever the player actually
 * holds their hand between strokes and stays there.
 */
const REST_SMOOTHING = 0.04;   // ~1.5s time constant at 30fps
const REST_SEED_FRAMES = 12;   // ignore the first frames (hand still entering)
const REST_VY_MAX = 0.15;      // screen-units/s — below this we call it parked

/**
 * NOTE: there is deliberately no velocity threshold for choosing a strum
 * finger any more. The POSE selects the stroke (fist + only index out = down,
 * fist + only thumb out = up), so movement cannot and must not override it —
 * a downstroke swept slightly upward is still a downstroke.
 */

/**
 * Which way the strum hand must be turned to play ("sweepStrum" gate).
 *
 * "back" = the back of the hand faces the camera, which is how a strumming hand
 * actually sits (palm down toward the floor). "palm" is the opposite, and "any"
 * disables the check entirely.
 *
 * Flip this to "palm" if the app plays when you show your palm — `handFacing`
 * is deliberately the only thing that decides it, so this is a one-line change
 * rather than a hunt through the trigger logic.
 */
const STRUM_FACING: HandFacing = "back";

function toObservation(
  h: TrackedHand,
  tMono: number,
  /** True when this hand will drive the RING: use the index fingertip. */
  ringDriver: boolean,
  /** Stroke direction for the strum hand; selects index (down) vs thumb (up). */
  strokeDir: -1 | 0 | 1,
  /** "fingerStrum" gate: ride the leading finger instead of the palm blend. */
  leadingFinger: boolean,
): HandObservation | null {
  const lm = h.points as Landmark3D[];
  if (lm.length < 21) return null;
  // The chord hand points with its index fingertip (aiming feels 1:1).
  //
  // The strum hand uses the finger that the POSE says is leading: index when
  // the player holds a fist with only the index out (a downstroke), thumb when
  // only the thumb is out (an upstroke). Other gates use the stable palm blend.
  const p = ringDriver
    ? ringPoint(lm)
    : leadingFinger
      ? pickPointFor(lm, strokeDir)
      : pickPoint(lm);
  return {
    handedness: h.handedness,
    confidence: h.confidence,
    x: p.x, y: p.y,
    z: depthFromPalm(lm, null),
    fist: isFist(lm),
    pinch: isPinch(lm),
    pinchRatio: pinchRatio(lm),
    tMono,
    strokeDir,
  };
}

export class HandPointerAdapter implements InputAdapter {
  readonly id = "combined" as const;
  private cb: ((p: Pointer[], tMono: number) => void) | null = null;
  private runtime = new Map<string, HandRuntime>();
  private velMap = new Map<string, { x: number; y: number; t: number; vx: number; vy: number }>();
  /**
   * The raw landmarks behind each role emitted by the last push(), so the UI
   * can draw the skeleton that produced each pointer. Resolved with the SAME
   * `resolveHandRole` the pointer path uses, so overlay and routing agree.
   */
  private handsByRole = new Map<HandRole, TrackedHand>();
  constructor(private readonly cfg: HandAdapterConfig = HAND_ADAPTER_DEFAULTS) {}
  start(): void { /* driven by push() from the camera hook */ }
  stop(): void {
    this.cb = null;
    this.runtime.clear();
    this.velMap.clear();
    this.handsByRole.clear();
  }
  /** Landmarks for the role the pointer was just emitted for, used by overlays. */
  handsForRole(): ReadonlyMap<HandRole, TrackedHand> {
    return this.handsByRole;
  }
  /** The live mapping config, so overlays map landmarks exactly as pointers. */
  mappingConfig(): HandMappingConfig {
    return this.cfg.mapping;
  }
  /** Which finger is currently leading the strum (+1 index/down, -1 thumb/up). */
  strokeDirFor(role: HandRole): -1 | 0 | 1 {
    return this.runtime.get(role)?.strokeDir ?? 0;
  }
  /**
   * Resolve the strum direction from the hand POSE, not from movement.
   *
   *   fist with only the INDEX out -> +1 (downstroke, index leads)
   *   fist with only the THUMB out -> -1 (upstroke,   thumb leads)
   *   anything else (or a non-fingerStrum gate) -> 0, no finger committed
   *
   * The pose is the source of truth because that is how the player selects the
   * stroke. Deriving it from velocity instead meant a held pose still had to
   * agree with the movement, and — worse — `isFist` classified BOTH poses as a
   * plain fist, so the gate silenced them and the fingers were never read.
   */
  private resolveStrokeDir(role: HandRole, pose: StrumPose): void {
    if (role !== "hand-right" || this.cfg.input.gate !== "fingerStrum") return;
    const rt = this.runtime.get(role);
    if (!rt) return;
    rt.strokeDir = pose === "down" ? 1 : pose === "up" ? -1 : 0;
  }

  /**
   * Nudge the strum pivot toward wherever the hand is actually resting, so the
   * strum gain expands around the player instead of around the frame midpoint.
   *
   * `remappedY` MUST already be reach-remapped: `strumCentre` is compared
   * against the post-remap value inside `mapCameraPoint`, so feeding it a raw
   * camera y would mix two coordinate spaces. That silently mis-places the pivot
   * whenever the `reach` calibration has been used.
   *
   * `vy` must be the RAW camera-space velocity, not the gain-inflated pointer
   * velocity. The gain multiplies by 2-3x, so an ordinary strum read through it
   * looks like fast movement and the pivot would be permanently frozen at its
   * seed — which is exactly the state that left the outer strings unreachable.
   *
   * Only runs while the hand is nearly parked and past the seed window, so the
   * pivot is never dragged around by the very stroke it amplifies.
   */
  private trackStrumCentre(remappedY: number, camVy: number, role: HandRole): void {
    if (role !== "hand-right" || this.cfg.mapping.strumGain === 1) return;
    const rt = this.runtime.get(role);
    if (!rt) return;
    if (rt.restSeen < REST_SEED_FRAMES) {
      rt.restSeen++;
      // Keep converging on the current position while parked; never overwrite
      // with a single frame (that is what pinned the pivot at its seed value).
      if (Math.abs(camVy) <= REST_VY_MAX) {
        rt.restY = rt.restSeen === 1 ? remappedY : rt.restY + (remappedY - rt.restY) * REST_SMOOTHING;
        this.cfg.mapping.strumCentre = rt.restY;
      }
      return;
    }
    if (Math.abs(camVy) > REST_VY_MAX) return; // mid-stroke: hold the pivot still
    rt.restY += (remappedY - rt.restY) * REST_SMOOTHING;
    this.cfg.mapping.strumCentre = rt.restY;
  }
  /**
   * Advance (or start) the synthesized stroke for the strum hand.
   *
   * The stroke is selected by the hand's SHAPE **and** the direction the wrist is
   * actually travelling, and both must agree:
   *
   *              travelling DOWN   travelling UP
   *   open hand   DOWNSTROKE       silent
   *   fist        silent            UPSTROKE
   *
   * So a down-and-up strum is: open hand sweeping down (all six strings, once),
   * then the hand CLOSES to a fist for the return sweep up (all six, once).
   * Bringing an open hand back up is silent, and pushing a closed fist back down
   * is silent. An earlier version keyed on shape alone and fired in whichever
   * direction the shape implied, ignoring the travel entirely — which meant an
   * open hand coming back up strummed a second time instead of staying silent.
   *
   * A shape that is neither (a half-curled hand) starts nothing.
   */
  private updateSweep(role: HandRole, lm: Landmark3D[], t: number, isRightHand: boolean): void {
    const rt = this.runtime.get(role);
    if (!rt) return;
    // A stroke already in flight just runs to completion; its direction was
    // fixed when it began and must not be re-decided mid-strum. It is held for
    // one extra frame after its duration so the final position is actually
    // emitted — camera frames rarely land exactly on the stroke's end, and
    // releasing early cost the outermost string its crossing.
    if (rt.sweep) {
      if (sweepFinished(rt.sweep, t)) {
        if (rt.sweep.emittedEnd) rt.sweep = null;
        else rt.sweep.emittedEnd = true;
      }
      return;
    }
    // RAW camera velocity, not the pointer's: under this gate the pointer is a
    // synthesized sweep, so its own velocity would be the stroke reading itself.
    const camVy = this.velMap.get(role)?.vy ?? 0;
    // (2) A hand only becomes eligible once it has been seen at rest. Raising
    // your hands into frame at the start of a session is a large, deliberate
    // movement, and it was firing a strum before the player had done anything.
    if (Math.abs(camVy) <= SWEEP_TRIGGER_VY_OFF) rt.wasStill = true;
    if (!rt.wasStill) return;
    // (1) The hand must be turned the right way. Shape alone was not enough:
    // rotating the wrist to show the back of the hand still read as a play
    // shape and strummed down. Edge-on is silent too, so a hand caught
    // mid-rotation cannot fire.
    if (handFacing(lm, isRightHand) !== STRUM_FACING) return;
    const dir: -1 | 1 | 0 = isFist(lm) ? -1 : isOpenHand(lm) ? 1 : 0;
    // (3) Any shape different from the one that last fired counts as having
    // "left" that state, re-arming a single stroke in that direction.
    if (dir !== rt.lastFiredDir) rt.sawOtherShape = true;
    if (dir === 0) return;
    if (!rt.sawOtherShape) return; // same shape still held: already strummed once
    rt.sweepArmed = shouldArm(rt.sweepArmed, camVy);
    if (!rt.sweepArmed) return; // hand has settled: wait for a fresh flick
    // The wrist must travel the way the shape says. Open hand going UP, or a
    // fist going DOWN, is a mismatch and must stay SILENT — that is the whole
    // point of the mode, and the reason the travel direction is checked at all.
    const travel: -1 | 1 = camVy > 0 ? 1 : -1;
    if (travel !== dir) return;
    const next = beginSweep(null, dir, t, camVy, rt.lastSweepT);
    if (next) {
      rt.sweep = next;
      rt.lastSweepT = t;
      rt.lastFiredDir = dir;
      rt.sawOtherShape = false;
    }
  }

  /**
   * The strum hand's current stroke direction, for tests and the UI.
   * +1 = down, -1 = up, 0 = no stroke. Under "sweepStrum" this is the
   * SYNTHESIZED stroke's direction, which the hand's shape chose.
   */
  sweepDirFor(role: HandRole): -1 | 0 | 1 {
    if (this.cfg.input.gate !== "sweepStrum") return 0;
    return this.runtime.get(role)?.sweep?.dir ?? 0;
  }

  onPointers(cb: (p: Pointer[], tMono: number) => void): () => void {
    this.cb = cb;
    return () => { this.cb = null; };
  }
  /** Feed one worker result; emits gated Pointers. */
  push(hands: TrackedHand[], tMono: number): Pointer[] {
    const observations: HandObservation[] = [];
    // Same role resolution the mapper uses, so the skeleton drawn for a role
    // is always the hand whose pointer that role carries.
    const roleHands = new Map<HandRole, TrackedHand>();
    /** Role paired with its observation, so the centre tracker needs no re-derivation. */
    const roleObs: Array<[HandRole, HandObservation]> = [];
    /** The strum pose read this frame, for the gate sample below. */
    const poseByRole = new Map<HandRole, StrumPose>();
    const taken = new Set<HandRole>();
    for (const h of hands) {
      const role = resolveHandRole(h.handedness, this.cfg.mapping.swapHands, taken);
      if (!role) continue;
      taken.add(role);
      // Runtime entry is created here (before mapping) so the direction latch
      // and the pivot seed are both available for this very first frame.
      if (!this.runtime.has(role)) {
        this.runtime.set(role, {
          gate: createGate(true),
          restY: 0.5, // provisional; overwritten by the pick-point seed below
          restSeen: 0,
          // Start UNKNOWN, not "down". Defaulting to 1 would put the pick on
          // the index at the start of every upstroke — exactly the crossover
          // that must never happen. pickPointFor uses the palm blend at 0.
          strokeDir: 0,
          sweep: null,
          lastSweepT: Number.NEGATIVE_INFINITY,
          sweepArmed: false,
          wasStill: false,
          lastFiredDir: 0,
          sawOtherShape: false,
        });
      }
      // The chord hand is the one whose *reported* side is "left" (swapHands
      // only re-routes which panel it drives — the aiming hand is the same
      // physical hand). Point with the index fingertip there.
      const isChordHand = (h.handedness ?? "").toLowerCase().startsWith("left");
      const rt = this.runtime.get(role)!;
      // The POSE decides the stroke, so it must be read BEFORE the pick point is
      // chosen — that is what guarantees the finger the pick rides is the one
      // the player is actually holding out.
      const pose = strumPose(h.points as Landmark3D[]);
      this.resolveStrokeDir(role, pose);
      // "sweepStrum": the hand SHAPE picks the stroke — open hand = down, closed
      // fist = up — and the travel is synthesized. Read the shape before the
      // pick point so the direction is known for this very frame; a new stroke
      // must not have to wait for a frame boundary to know which way it goes.
      if (role === "hand-right" && this.cfg.input.gate === "sweepStrum") {
        this.updateSweep(
          role,
          h.points as Landmark3D[],
          tMono,
          !(h.handedness ?? "").toLowerCase().startsWith("left"),
        );
      }
      const o = toObservation(
        h, tMono, isChordHand, rt.strokeDir,
        this.cfg.input.gate === "fingerStrum",
      );
      if (!o) continue;
      observations.push(o);
      roleObs.push([role, o]);
      roleHands.set(role, h);
      poseByRole.set(role, pose);
      // Seed the pivot from the observation — the PICK POINT, which is the same
      // value `strumCentre` is compared against. Seeding from the wrist (a
      // different landmark) put the pivot a whole hand-length off, which is
      // exactly what left the outer strings unreachable.
      // STRUM HAND ONLY, and only when the gain is actually on: this value is
      // meaningless for the ring hand, and with the gain off the pivot must not
      // move at all (it would be a no-op that only confuses the tests/user).
      if (
        role === "hand-right" &&
        this.cfg.mapping.strumGain !== 1 &&
        rt.restSeen === 0
      ) {
        rt.restY = reachRemap(o.y, this.cfg.mapping);
        // Publish the seed immediately so this frame already maps around the
        // real rest point rather than the provisional 0.5.
        this.cfg.mapping.strumCentre = rt.restY;
      }
    }
    this.handsByRole = roleHands;
    // Learn the resting hand BEFORE mapping, so the corrected pivot already
    // applies to this frame. The pivot test needs the RAW camera velocity: the
    // pointer's vy is gain-inflated, which made every normal strum look like
    // fast movement and froze the pivot at its seed.
    for (const [role, o] of roleObs) {
      const prev = this.velMap.get(role);
      const camVy = prev ? prev.vy : 0;
      this.trackStrumCentre(reachRemap(o.y, this.cfg.mapping), camVy, role);
    }
    const pointers = mapHandsToPointers(observations, this.velMap, this.cfg.mapping);
    const gated: Pointer[] = pointers.map((p) => {
      // Every role got a runtime entry in the loop above, so this lookup hits.
      const rt = this.runtime.get(p.id)!;
      const obs = observations.find((o) =>
        (p.id === "hand-left" && (o.handedness ?? "").toLowerCase().startsWith(this.cfg.mapping.swapHands ? "right" : "left")) ||
        (p.id === "hand-right" && (o.handedness ?? "").toLowerCase().startsWith(this.cfg.mapping.swapHands ? "left" : "right")),
      );
      // The shape/direction gate exists to stop ACCIDENTAL SOUND, so it only
      // applies to the strings hand. The ring makes no sound: chord selection
      // stays armed while tracking is confident — gating it here is what made
      // the left hand "not respond" (a hovering hand is stationary, so the
      // direction gate would disarm it before every dwell).
      const isStringsRole = p.id === "hand-right";
      // "sweepStrum": while a synthesized stroke is in flight the pick's y comes
      // from the SWEEP, not from the hand. That is the whole point — the hand's
      // travel can be a fraction of the string stack, and the generated sweep is
      // what guarantees every line is crossed. Between strokes the pointer goes
      // back to tracking the hand normally, so the drawn pick and the played
      // stroke are the same object.
      const sweepY = isStringsRole && rt.sweep ? sweepYAt(rt.sweep, p.tMono) : null;
      // The stroke's FIRST sample: the panel must re-seed its per-string sides
      // here, or it would read the jump to the end of the stack as a burst of
      // crossings from wherever the hand happened to be.
      const strokeStart = isStringsRole && rt.sweep !== null && rt.lastSweepT === p.tMono;
      const out: Pointer = sweepY === null
        ? p
        : { ...p, y: sweepY, strokeStart, sweeping: true };
      const armed = isStringsRole
        ? updateGate(rt.gate, {
            z: out.z, x: out.x, y: out.y,
            vy: p.vy,
            fist: obs?.fist ?? false,
            pinch: obs?.pinch ?? false,
            pinchRatio: obs?.pinchRatio,
            // The strum pose drives the fingerStrum gate: it encodes both whether
            // to play AND which stroke, so it must reach the gate verbatim.
            strumPose: isStringsRole ? (poseByRole.get("hand-right") ?? "none") : "none",
            // Armed only while a synthesized stroke runs. The stroke can only
            // have been started from a valid strum shape, so this stays shut for
            // a held hand or one that is neither open nor a fist.
            sweeping: isStringsRole && rt.sweep !== null,
            confidence: p.confidence,
          }, this.cfg.input)
        : p.confidence >= GATE_MIN_CONFIDENCE;
      return { ...out, armed };
    });
    // Forget hands that vanished so a return starts fresh.
    const live = new Set(gated.map((p) => p.id as string));
    for (const k of [...this.runtime.keys()]) {
      if (!live.has(k)) {
        this.runtime.delete(k);
        this.velMap.delete(k);
      }
    }
    this.cb?.(gated, tMono);
    return gated;
  }
}
export type { PointerSource };
