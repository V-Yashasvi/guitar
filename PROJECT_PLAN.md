# GhostFret — Virtual Guitar Player
## Project Plan & Technical Design Document

| Field | Value |
|---|---|
| **Working title** | GhostFret (a placeholder — see §14 for alternatives, to avoid clashing with prior art) |
| **Doc status** | Draft v1.0 — for review before implementation |
| **Author** | Yashasvi (with Cline) |
| **Date** | 19 Sep 2026 |
| **Repository** | https://github.com/V-Yashasvi/guitar |
| **Target platform** | Desktop web browser (Chrome/Edge), front-facing webcam |
| **Deliverable of this phase** | This plan only — no application code written yet |

> ### ⚠️ Partially superseded — read this first
> A **revised design** was proposed after this plan: an on-screen **chord ring + 6-string panel** where the UI itself provides the reference frame for the hands.
> → **[PLAN_V2_RING_AND_STRINGS.md](./PLAN_V2_RING_AND_STRINGS.md)**
>
> **Deleted by v2:** §3.2 (strum FSM) and §3.3 (the chord-recognition ladder L0–L3) — the screen removes the ambiguity those sections worked around.
> **Still fully valid and reused by v2:** §2 (latency/threading), §3.1 (tracking setup), §3.4 (stabilisation), §3.5 (rhythm), §3.6 (chord data), §4 (audio), §5's design system and UX principles, §6 (stack), §7 (architecture), §9 (testing), §11–12, §16–17.
> See v2 §12.4 for the complete reuse map.

### Contents

| § | Section | Read it if you want… |
|---|---|---|
| **0** | [TL;DR](#0-tldr) | The whole idea in one screen |
| **1** | [Product Vision & Scope](#1-product-vision--scope) | What v1 is, and explicitly what it is not |
| **2** | [How It Works, End to End](#2-how-it-works-end-to-end) | The pipeline and the latency budget |
| **3** | [Core Algorithms](#3-core-algorithms-the-hard-part) | Tracking, strum detection, chord recognition, stabilisation, rhythm |
| **4** | [Audio Engine](#4-audio-engine) | How the guitar sound is produced |
| **5** | [Interface Design](#5-interface-design--what-it-looks-like-and-why) | **Wireframes, screens, design system** |
| **6** | [Tech Stack](#6-tech-stack) | Every library and version, with justification |
| **7** | [Architecture & Project Structure](#7-architecture--project-structure) | Folder layout and core type contracts |
| **8** | [Build Plan — Milestones](#8-build-plan--milestones) | M0–M9 with exit criteria and a timeline |
| **9–12** | [Testing](#9-testing-strategy) · [Risks](#10-risks--mitigations) · [Privacy](#11-privacy--permissions) · [Dev setup](#12-developer-setup) | How to verify, what can go wrong, how to run it |
| **13–14** | [Stretch goals](#13-stretch-goals--future-ideas) · [Prior art](#14-naming--prior-art) | Where this could go next, and what to learn from existing projects |
| **15** | [**Open Decisions (D1–D8)**](#15-open-decisions--what-i-need-from-you-before-writing-code) | **← the choices I need from you** |
| **16–18** | [Glossary](#16-appendix--glossary) · [Tunable constants](#17-appendix--ready-to-use-constants) · [One-page summary](#18-one-page-summary-if-you-only-read-one-thing) | Reference material |

---

## 0. TL;DR

You play an invisible guitar in front of your laptop webcam:

* **Right hand** strums up/down in the air → detected as a fast, directional vertical motion → triggers a chord.
* **Left hand** holds a shape → detected as a chord → is remembered as the "currently selected" chord.
* **Sound** comes out of the browser speakers in real time (sampled guitar, string-by-string strum so it sounds like a real guitar).
* **Screen** shows your camera feed with a hand overlay, a live chord readout, a strum gauge, a virtual fretboard, and (later) song charts + strumming patterns.

Everything is **100% on-device** — video never leaves the browser.

Three facts drive the whole plan:

| # | Fact | Consequence |
|---|---|---|
| 1 | MediaPipe Hand Landmarker runs at **12–17 ms** per frame on a Pixel 6 → far faster on a laptop GPU | Tracking is *not* the bottleneck. Real-time is achievable. |
| 2 | Camera capture + inference adds **40–90 ms** of unavoidable delay between your hand moving and the result being known | We must trigger on **peak velocity early in the motion** (anticipatory onset detection), not on "end of stroke", and quantise rhythm mode to a grid. |
| 3 | A single camera **cannot tell which string your finger is pressing** — only approximately where it is in 2D | "Read real chord shapes like Em vs Am" is genuinely ambiguous. The plan builds a **4-level Chord Recognition Ladder** (§3.3) and ships the reliable levels first. |

---

## 1. Product Vision & Scope

### 1.1 One-liner
> *"Play a guitar with your hands, with no guitar."* Point your webcam at your hands, form chord shapes with your left hand, strum the air with your right, and hear real guitar sound instantly — then learn songs one strumming pattern at a time.

### 1.2 Who it's for
* **Primary:** beginner/aspiring guitarists who want to build rhythm & chord instincts without owning or carrying an instrument (commuting, small flats, RSI, or "I want to know if I'll stick with it before buying a guitar").
* **Secondary:** casual/musical-toy users who want a 30-second "wow" moment (this is the acquisition funnel — the demo must be delightful in under 60 s).
* **Tertiary (later):** content creators making air-guitar videos, and teachers using it for rhythm drilling.

### 1.3 What v1 (MVP) IS
| In scope | Detail |
|---|---|
| Two-hand tracking | MediaPipe HandLandmarker, `numHands: 2`, GPU delegate |
| Right-hand strumming | Down + up strokes, velocity-sensitive loudness, strum "spread" across 6 strings |
| 4–6 chords | Left hand selects a chord. Exact set depends on the recognition level chosen (§3.3), default: **Em, G, C, D, Am, E** |
| Real-time audio | Sampled acoustic guitar via `smplr` soundfonts, WAF, no perceptible glitch |
| Free-play mode | Zero-latency "just make sound" mode |
| Rhythm mode | Metronome + 3 built-in strumming patterns (e.g. `D`, `D DU`, `D DU UDU`), grid-quantised |
| Trunk-showing UI | Camera feed + hand overlay, chord readout, strum gauge, virtual fretboard, chord cards, metronome bar, settings |
| Calibration wizard | 3-step: mirror/lighting check → strum sensitivity → chord-hands assignment |
| On-device only | No server, no video upload, no accounts |

### 1.4 What v1 explicitly is NOT (non-goals)
* ❌ **No individual string picking / fingerstyle / arpeggios.** The whole instrument is "one strum event → 6-note chord". (This is the single biggest simplification and it is deliberate.)
* ❌ No capo, no alternate tunings, no bends/slides/hammer-ons, no palm muting dynamics beyond a simple mute toggle.
* ❌ No barre chords, no chord inversions above first position, no fret-position awareness (all shapes are "first position" abstractions).
* ❌ No multi-instrument band, no audio input (we never listen to the mic), no MIDI hardware.
* ❌ No mobile/touch-first design (mobile may work; it is not a target until post-MVP).
* ❌ No social/multiplayer, no accounts, no cloud saves.

### 1.5 Success criteria (measurable, so we know when v1 is done)
| Metric | Target | How we measure |
|---|---|---|
| Motion → sound latency (median) | **< 120 ms** | Instrumented timestamp log: `performance.now()` at strike-detection minus `audioContext.getOutputTimestamp()`/scheduled start |
| Tracking rate | **≥ 25 fps** sustained, both hands, on a 2019+ laptop | Built-in FPS counter, 60 s session |
| False strum rate (hands still) | **< 0.2 / minute** | 2-min "keep hands still" test |
| Missed strum rate (intentional strums) | **< 5%** | 50 strums, counted manually |
| Chord misclassification (chosen recognition level) | **< 5%** | 40 shape changes per chord, confusion matrix |
| Time to first sound for a new user | **< 60 s** from landing on the page | Stopwatch test, 5 testers |
| Audio glitches/dropouts | **0 per 5 min** | Glitch counter (detect `AudioContext` state changes + watchdog timer) |

---

## 2. How It Works, End to End

### 2.1 The pipeline

```
  ┌───────────────────┐    ┌────────────────────────────┐    ┌─────────────────────┐
  │  Webcam           │    │  MediaPipe Hand Landmarker │    │  Gesture Layer      │
  │  getUserMedia     │───▶│  (Web Worker, GPU delegate,│───▶│  (pure TS, ~1–2 ms) │
  │  640×480 @ 30 fps │    │   numHands: 2)             │    │                     │
  └───────────────────┘    └────────────────────────────┘    └──────────┬──────────┘
                                                                        │
                     ┌──────────────────────────────────────────────────┘
                     │
        ┌────────────▼──────────────┐          ┌──────────────────────────────┐
        │  RIGHT hand → StrumDetector│          │ LEFT hand → ChordClassifier  │
        │  • One-Euro filter        │          │ • finger extension states    │
        │  • velocity + direction   │          │ • band / zone matching       │
        │  • hysteresis FSM         │          │ • hold + hysteresis          │
        │  ⇒ StrumEvent{dir, vel}   │          │ ⇒ ChordGuess{chord, conf}    │
        └────────────┬──────────────┘          └───────────────┬──────────────┘
                     │                                         │
                     └──────────────────┬──────────────────────┘
                                        ▼
                        ┌──────────────────────────────┐
                        │  MusicalState (zustand store)│
                        │  currentChord, lastStrum,    │
                        │  patternStep, isPlaying, …   │
                        └───────┬──────────────┬───────┘
                                │              │
               ┌────────────────▼──┐    ┌──────▼─────────────────────────┐
               │  AudioEngine      │    │  UI (React + Canvas 2D)        │
               │  smplr Soundfont  │    │  hand overlay, chord cards,    │
               │  + FX chain       │    │  fretboard, strum gauge        │
               │  ⇒ speakers       │    │                                │
               └───────────────────┘    └────────────────────────────────┘
```

### 2.2 Latency budget (the number that decides whether this feels good)

Perceived latency = *time from your hand actually moving* → *sound leaving the speakers*.

| Stage | Typical | Notes / how we reduce it |
|---|---|---|
| Camera capture (exposure + frame buffer + encode) | 15–50 ms | Ask for `640×480` and `frameRate: { ideal: 30, max: 60 }`. Bigger resolution = slower. |
| `detectForVideo()` inference | **12 ms GPU / 17 ms CPU** (official Pixel 6 benchmark) | Laptop M-series GPU is typically faster. Run in a **Web Worker** so the UI thread never stalls. |
| Post-processing (filters, FSM, classifier) | 1–2 ms | Pure arithmetic on 21 points × 2 hands. |
| Trigger detection heuristic | **0 ms added** (by design) | We fire on the *early* velocity crossing, not the end of the stroke — this buys back the camera delay. |
| Audio scheduling lookahead | 10–20 ms | Schedule at `ctx.currentTime + 0.02` so the buffer is always ready (see §4.5). |
| `AudioContext` output latency | 5–25 ms | `new AudioContext({ latencyHint: "interactive" })`; read `ctx.baseLatency` + `ctx.outputLatency`. |
| **Total (median)** | **≈ 60–120 ms** | Feels "loose but playable". Rhythm mode hides the remainder by quantising to the grid. |

**Honest caveat:** this will never feel like a real guitar (which is <10 ms). The plan's answer is not "eliminate latency" — it is:
1. **Fire early.** The strum FSM triggers the instant velocity crosses a threshold in a direction (the hand is still moving), so sound is emitted while your hand is mid-swing.
2. **Never lie about timing.** In Rhythm mode the *musical* timing is exact (quantised to the grid), so songs still sound right even if your physical stroke is 80 ms late.
3. **Be predictable.** Online-jitter is far more damaging than a constant offset. A stable 100 ms feels better than 30–150 ms. The One-Euro filter (§3.2) is chosen specifically for stable lag.
4. **Optional manual offset.** A "Timing offset" slider (±150 ms) lets the user compensate for their specific camera/Bluetooth-speaker chain.

### 2.3 Threading model

| Thread | Responsibility | Why |
|---|---|---|
| **Main thread** | React UI, Canvas overlay drawing, `AudioContext` + `smplr` scheduling | Web Audio must be on a page that owns an `AudioContext`; drawing is cheap. |
| **Worker** (`handTracking.worker.ts`) | `HandLandmarker.createFromOptions(...)`, `detectForVideo(videoFrame, ts)` | Inference is the only expensive CPU/GPU step; keeping it off the main thread keeps the UI at 60 fps and prevents GC hitches from glitching audio. The official MediaPipe web sample uses exactly this `Worker(new URL('../workers/x.worker.ts', import.meta.url), { type: 'module' })` pattern. |

Two viable ways to get frames into the worker, in order of preference:
1. **`ImageBitmap` transfer** — main thread calls `createImageBitmap(videoEl)` and `postMessage(bitmap, [bitmap])`. Simple, works everywhere, costs one copy.
2. **`MediaStreamTrackProcessor` → `VideoFrame`** — lowest overhead, but Safari support is still patchy.

> **Fallback rule:** if worker + GPU setup fails (some Safari/iOS builds), fall back to main-thread detection with the CPU delegate and a reduced frame rate. Log which path was used in the settings panel.

---

## 3. Core Algorithms (the hard part)

### 3.1 Hand tracking setup

**Package:** `@mediapipe/tasks-vision@1.0.1` (verified current version).
**Model:** `https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task`
**WASM:** ship the npm package's `wasm/` folder locally (verified contents: `vision_wasm_internal.{js,wasm}`, `vision_wasm_module_internal.{js,wasm}`, `vision_wasm_nosimd_internal.{js,wasm}`) — **do not** load WASM from a CDN in production.

```ts
import {
  FilesetResolver,
  HandLandmarker,
  type HandLandmarkerResult,
} from "@mediapipe/tasks-vision";

const fileset = await FilesetResolver.forVisionTasks(WASM_BASE_PATH); // e.g. "/mediapipe/wasm"
const handLandmarker = await HandLandmarker.createFromOptions(fileset, {
  baseOptions: {
    modelAssetPath: MODEL_URL,
    delegate: "GPU",            // verified: BaseOptions.delegate is "CPU" | "GPU"
  },
  runningMode: "VIDEO",          // "IMAGE" | "VIDEO"
  numHands: 2,
  minHandDetectionConfidence: 0.5, // raise to 0.6–0.7 after calibration for fewer ghosts
  minHandPresenceConfidence: 0.5,
  minTrackingConfidence: 0.5,
});

// Verified signature in 1.0.1 — timestamp is REQUIRED, in ms, monotonic:
//   detectForVideo(videoFrame: ImageSource, timestamp: number,
//                  imageProcessingOptions?: ImageProcessingOptions): HandLandmarkerResult
function tick() {
  if (video.currentTime !== lastVideoTime) {           // guard: don't re-run on a duplicate frame
    const now = performance.now();                     // monotonic clock
    const result: HandLandmarkerResult = handLandmarker.detectForVideo(video, now);
    postProcess(result, now);                          // → message to main thread
    lastVideoTime = video.currentTime;
  }
  requestAnimationFrame(tick);
}
```

**Result shape (verified):**
```ts
result.landmarks      // 21 × {x, y, z}; x,y normalized to [0,1] by image width/height; z ≈ depth, wrist origin
result.worldLandmarks // 21 × {x, y, z} in metres, origin at the hand's geometric centre
result.handednesses   // one array per hand: [{ categoryName: "Left"|"Right", score, index, displayName }]
```

**Landmark index reference (memorise this — everything depends on it):**

| Index | Point | Index | Point | Index | Point |
|---|---|---|---|---|---|
| 0 | Wrist | 8 | Index TIP | 16 | Ring TIP |
| 1 | Thumb CMC | 9 | Middle MCP | 17 | Pinky MCP |
| 2 | Thumb MCP | 10 | Middle PIP | 18 | Pinky PIP |
| 3 | Thumb IP | 11 | Middle DIP | 19 | Pinky DIP |
| 4 | Thumb TIP | 12 | Middle TIP | 20 | Pinky TIP |
| 5 | Index MCP | 13 | Ring MCP | | |
| 6 | Index PIP | 14 | Ring PIP | | |
| 7 | Index DIP | 15 | Ring DIP | | |

#### ⚠️ The handedness mirroring gotcha (plan for it, don't discover it)
MediaPipe determines handedness **assuming a mirrored (selfie) image**. Browser `getUserMedia` gives you the *unmirrored* stream (we mirror it for the user with CSS `transform: scaleX(-1)`). Therefore the `categoryName` you receive **may be swapped** relative to your user's real hands.

**Mitigation (cheap, do it on day 1):**
* Isolate the decision in **one** function: `resolveRole(handedness, cfg: { mode: "auto" | "swap" | "byPosition" }): "left" | "right"`. Never read `categoryName` anywhere else.
* Ship a **"Debug: show hands"** toggle in Settings that labels each detected hand on screen, plus a **"Swap hands"** switch. If a user's roles are backwards they flip one toggle — 10 seconds, no code change, no bug report.
* Best default: **"Assign by position"** — the hand consistently on the left side of the frame is the fretting hand. Robust to the swap bug *and* automatically correct for left-handed players.

#### Resolution, mirroring and camera hygiene
* Request `{ width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 30, max: 60 }, facingMode: "user" }`. If FPS drops below 20 for 3 s, downscale resolution/frame rate automatically.
* Mirror the **preview only** (`scaleX(-1)` on the `<video>`). Overlay coordinates must then be mirrored when drawing — do that flip **once**, inside the draw call, and never in the gesture math.
* Reject bad lighting proactively: sample the frame into a 16×16 offscreen canvas, compute mean luminance. If `< 20%`, show *"It's a bit dark — try a brighter spot or turn on a lamp."* This one check prevents the majority of "it doesn't work for me" cases.

---

### 3.2 Right hand → Strum detection

#### What we measure
The **strum axis** is a calibrated 1-D direction (default: straight down/up in image space). We sample a **strum point** that averages the wrist (0) and index MCP (5) — averaging two joints cancels a lot of single-joint jitter:

```
s_t = ( y(wrist) + y(indexMCP) ) / 2          // normalized [0,1]; 1 = bottom of frame
v_t = ( s_t − s_{t−Δt} ) / Δt                 // signed speed; "downward" = positive
```

#### Why velocity, not position
Absolute hand position is meaningless — people drift during a session. And raw landmarks jitter, which causes false triggers. So:

1. **Smooth** with a **One-Euro filter** (Casiez et al., 2012 — the standard for interactive vision systems): `minCutoff ≈ 1.0 Hz`, `beta ≈ 0.007`, `dCutoff ≈ 1.0 Hz`. Chosen over a moving average because it *adapts*: heavy smoothing when the hand is still (killing jitter → no false strums), almost none when the hand moves fast (preserving the sharp attack we need to detect). Implement as `class OneEuroFilter { filter(x: number, tSec: number): number }` — ~40 lines, zero dependencies, fully unit-testable.
2. **Detect directional velocity impulses, not positions.** A strum is a velocity spike followed by a reversal. That is precisely what a hysteresis state machine captures.

#### Strum state machine

```
                 v crosses +V_enter (down)                |v| falls below V_exit
    IDLE -------------------------------> STRIKING ------------------------> ARMED
      ^                                       |                                |
      |                                       |  refractory timer expires      |
      |  v crosses -V_enter (up)              |  (default 90 ms)              |
      +---------------------------------------+--------------------------------+

      Each STRIKING -> ARMED transition emits exactly ONE StrumEvent.
```

| Rule | Initial value | Why |
|---|---|---|
| `V_enter` (trigger) | `k × userPeakVelocity`, `k = 0.35` | **Calibrated per user** (3 hard strums → median peak). Hand size and camera distance vary enormously — never ship a magic constant. |
| `V_exit` (re-arm) | `0.4 × V_enter` | Hysteresis: stops one stroke emitting 3 events while velocity wobbles around the threshold. |
| Refractory period | `90 ms` (configurable 60–200) | Ceiling of ~11 strums/s; kills double-triggers. |
| Max stroke duration | `500 ms` | If a "stroke" lasts longer, it was a hand wave → discard. |
| Direction | sign of `v` at trigger | `+` = down strum (low E → high E), `−` = up strum (high E → low E). |
| Velocity → loudness | `vel = clamp(40 + 87 × (|v| − V_enter)/(V_peak − V_enter), 40, 127)` | Soft strums are soft; hard strums are loud. |
| Confidence gate | `handedness.score > 0.6` | Ignore a hand that appeared for a single frame. |

**Deliberate simplification:** we do *not* measure swing angle or track the index finger across an imaginary fretboard. Detecting a directional velocity impulse is far more reliable — that is exactly what the prior art (AirGuitar-style Python projects) does; our refinements are per-user calibration, hysteresis, and a real velocity curve.

#### StrumEvent contract
```ts
type StrumDirection = "down" | "up";
interface StrumEvent {
  direction: StrumDirection;
  velocity: number;      // 1..127 (MIDI)
  speed: number;         // smoothed |v|, normalized units/s (used for strum spread)
  tDetected: number;     // performance.now() at trigger
  handId: "left" | "right";
}
```

#### Calibration flow (a feature, not a footnote — build it in M3)
1. *"Hold your strumming hand in the middle of the frame, still, for 2 s."* → measures jitter → sets the noise floor.
2. *"Strum down hard, three times."* → collects peak velocities → `V_peak = median`.
3. *"Now strum gently, three times."* → sets the low end of the velocity curve.
4. Persist as a versioned `CalibrationProfile` in `localStorage`; re-runnable from Settings.

---

### 3.3 Left hand → Chord recognition (the honest version)

#### The fundamental problem
A single webcam gives you a **2-D silhouette of a hand**. It cannot see:
* **which string** a fingertip is pushing against,
* **which fret** it is behind,
* whether a finger is *pressing* or merely hovering.

That is why "read a real chord shape" is genuinely ambiguous: the visual difference between **Em (0-2-2-0-0-0)** and **Am (x-0-2-2-1-0)**, or between **A, Am and Em**, is mostly *which string* the fingers land on — information that barely exists in the image. Any project claiming 95%+ accuracy on real shapes from one camera and a bare hand is using a fretboard prop, a depth camera, or a tiny staged dataset. Known prior art admits this outright: *"It does not take into account fret position — all barre chords will be considered F."*

#### What a camera *does* see reliably
| Signal | Reliability | Use |
|---|---|---|
| Finger extended vs curled | ***** | Primary classification signal, at every level |
| Which fingers are down | ***** | Chord templates, finger-count encodings |
| Relative vertical ordering of fingertips | **** | Fret-band estimation (L1+) |
| Thumb abduction (out / across) | **** | Major/minor and "add" modifiers |
| Hand tilt / rotation / palm facing | **** | Chord quality, muting |
| Hand 2-D position in frame | ***** | Octave / voicing, mute zones |
| Exact string + fret contact | -- | **Not available. Design around it.** |

#### The Chord Recognition Ladder

| Level | Name | How it works | Accuracy | Build effort | Feels like a guitar? |
|---|---|---|---|---|---|
| **L0** | **Posture-encoded chords** (v1 default) | A mapping the user *learns*: `fist = Em`, `1 finger = C`, `2 = G`, `3 = Am`, `4 = D`, `open palm = mute`, `+thumb out = E`. Finger states only. | **~99%** | 2-3 days | Low (a gesture controller) — but playable in 60 s |
| **L1** | **Ghost-fretboard band matching** | Draw a translucent virtual fretboard; the user aligns their fretting hand to it. Each fingertip is projected onto 4-5 vertical **bands** (frets) and matched to templates that need *band* positions, not strings. | 70-85% | 1-2 weeks | Medium |
| **L2** | **Per-user kNN — "Record my shapes"** | User records ~15 samples per chord; store normalized 63-D landmark feature vectors; classify with k-NN (k=5), confidence = vote share. | 85-95% | +4-6 days on top of L1 | High |
| **L3** | **Generalised ML + barres/inversions** | Trained MLP/CNN over landmark features (+ depth if available). Needs a multi-user labelled dataset. Only worth doing once you have real usage data. | TBD | 4-6 weeks + data | High |

> **Recommendation: ship L0 (always on) + L1 (optional "Guided shape" mode) in the MVP, and make L2 the flagship M7 feature.**
> L0 makes the product work for everyone on day one. L1/L2 make it *feel* like a guitar for users who invest 5 minutes in calibration. Build all three behind **one interface** so they are swappable implementations rather than rewrites — this is the single most important architectural decision in the project, because it lets you ship a reliable product now and improve authenticity later without touching the audio or UI layers.

#### The swappable adapter interface

```ts
interface ChordInputAdapter {
  readonly id: "posture" | "ghostFretboard" | "knn";
  calibrate(samples: CalibrationSample[]): Promise<void>;
  infer(landmarks: Landmark[], ctx: InferContext): ChordGuess | null;
}

interface ChordGuess {
  chordId: string;                 // "C" | "Em" | "G" | "D" | "Am" | "E" | "mute"
  confidence: number;              // 0..1
  fingerStates: FingerState[];     // for UI feedback + debugging
  bands?: number[];                // detected fret bands, when available (L1+)
}
```

#### Shared feature extraction (used by L0 → L2 — build it once)

**Hand-local normalisation** — kills the hand-size / camera-distance problem:

```ts
const palmSize = dist(landmarks[0], landmarks[9]) || 1e-6;   // wrist -> middle MCP
const local = landmarks.map(p => ({                          // origin = wrist
  x: (p.x - landmarks[0].x) / palmSize,
  y: (p.y - landmarks[0].y) / palmSize,
  z: (p.z - landmarks[0].z) / palmSize,
}));
```

Then *rotate* the local frame so the wrist -> middle-MCP vector points "up". Now the same shape produces near-identical numbers regardless of how far the user is from the camera.

**Finger curl ratio** — the workhorse:

```ts
// ratio < ~1.35 => curled; ratio > ~1.95 => extended; in between => ambiguous
const curl = (tip: Landmark, pip: Landmark) =>
  (dist(tip, wrist) - dist(pip, wrist)) / palmSize;
```

Add a **joint-angle check** (PIP interior angle) to catch a finger that is straight but pressed back. Two independent signals ANDed beat one over-tuned threshold.

**Hysteresis on finger state** — this is what stops chord flicker:

```
CURLED   --(curl > 1.95 for 2 consecutive frames)--> EXTENDED
EXTENDED --(curl < 1.35 for 2 consecutive frames)--> CURLED
otherwise: keep previous state
```

Note the asymmetry: the "become extended" threshold is *higher* than the "become curled" threshold, so a finger hovering near the boundary cannot oscillate between states.

**Thumb**: compare thumb TIP vs thumb IP on the **horizontal** axis (signed by handedness). Never use raw `y` — the thumb moves sideways, so a vertical test gives nonsense.

**Fret bands (L1+):** project each fingertip onto the hand-local vertical axis and quantise into 4 bands (`0 = nut side ... 3 = far side`). Calibrate in ~10 s: *"Hold your fretting hand where the neck would be, then curl one finger per fret, slowly, five times."* Templates then match **band patterns** such as `[1,2,2,-]`, which captures "1-2-2" style shapes (C, G, F-family) without needing to know the strings.

#### Default L0 chord map (ships as editable JSON, never hardcoded logic)

| Posture | Chord | Fingering shown in the UI |
|---|---|---|
| Fist (0 fingers) | **Em** | 0-2-2-0-0-0 |
| 1 finger (index) | **C** | x-3-2-0-1-0 |
| 2 fingers (index+middle) | **G** | 3-2-0-0-0-3 |
| 3 fingers (+ring) | **Am** | x-0-2-2-1-0 |
| 4 fingers | **D** | x-x-0-2-3-2 |
| 4 fingers + thumb out | **E** | 0-2-2-1-0-0 |
| Open palm | **mute / palm mute** | — |

The mapping lives in `src/domain/chords/postureMap.ts` so it can be remapped (or user-taught) without touching classifier code. String order is always **low E → high E**.

---

### 3.4 State stabilisation — the difference between "demo" and "usable"

Frames are noisy. Without stabilisation the app machine-guns chords and produces phantom strums. Five mechanisms, all cheap:

| Mechanism | Where | Rationale / numbers |
|---|---|---|
| **Hysteresis** (asymmetric thresholds) | Finger state, strum FSM | Prevents oscillation for signals hovering at a boundary. |
| **Consecutive-frame confirmation** | Finger state, chord change | Require the *same* new state for N frames (`chordHoldMs = 150`) before committing. A single lucky/unlucky frame can never change the chord. |
| **Debounce / refractory** | Strum emission | `90 ms` minimum between strums (see §3.2). |
| **Loss-of-tracking grace window** | Chord hold | `trackingGraceMs = 400`: if the hand vanishes (motion blur, occlusion, someone walks past) keep the **last chord** for 400 ms rather than instantly muting. Instant mute on a 1-frame dropout is the #1 cause of "why did the sound cut out?". |
| **Confidence gate + fallback** | Both | Below `confidenceMin` (default 0.55) do not act on the new value at all; keep the previous committed state. Silent stability beats visible flicker. |

These exact values are the ones the closest prior art converged on (a 150 ms chord-hold and a 400 ms null/idle grace window appear in gesture-driven synthesis projects), and they map cleanly onto a small, testable pure function:

```ts
// Pure, deterministic, unit-testable with scripted frame sequences — no camera needed.
function stabilizeChord(
  raw: ChordGuess | null,
  state: StabilizerState,
  now: number,
  cfg: StabilizerConfig, // { chordHoldMs: 150, trackingGraceMs: 400, confidenceMin: 0.55 }
): { committed: ChordGuess | null; next: StabilizerState };
```

**Design note for testability:** all of §3.1–§3.4 is pure TypeScript operating on arrays of numbers. It has **zero** dependency on the DOM, MediaPipe, or the audio engine. Practically all of it can be unit tested with recorded landmark JSON fixtures — no webcam required, runs in milliseconds in Vitest. Anything that isn't pure (camera, worker, audio, canvas) lives behind an interface that the pure code never imports. This is what makes the project's riskiest logic cheap to verify.

---

### 3.5 Rhythm mode — the feature that makes it a *learning* tool

Free-play mode triggers on your physical stroke. Rhythm mode adds a **grid**, which does three useful things at once: it hides residual latency (§2.2), it makes playing in time actually possible, and it becomes the teaching mechanic.

* **Metronome:** a Web Audio click on each beat, generated with a short oscillator envelope (no sample needed, sample-accurate).
* **BPM:** default 80, range 40–200, tap-tempo button.
* **Strumming patterns** as strings, one character per 1/8 note:
  | Pattern | Meaning |
  |---|---|
  | `D---------` | One down strum per bar (four-on-the-floor of strumming) |
  | `D---D---` | Two per bar — the first thing a beginner learns |
  | `D-D-D-D-` | Straight eighths |
  | `D-DU-UDU` | The classic "D DU UDU" — the actual goal |
  | `-` | rest (no strum) |

* **Quantisation:** each pattern step is a 1/8 note grid. When a detected strum lands within `±(grid/2)` of a step, snap its **audio time** to the exact grid position. This means your strum's *musical* timing is perfect even though your *physical* stroke is ~80 ms late.
* **Scoring:** compare detected strums against the pattern. Correct step + correct direction = hit; correct step + wrong direction = "wrong direction"; extra strum = "extra"; missed step = "missed". Show running accuracy %, a per-step hit light (green/amber/red), and a streak counter.
* **Loop trainer:** let the user loop a **single bar** at 60% tempo, and auto-increase tempo in +5 BPM steps after 4 clean bars (the classic practice-progression trick).
* **Song mode (stretch):** chord chart + pattern per section (`src/data/songs/*.json`), lyric-less, with a "next chord" countdown bar so the user can move shapes in time.

```ts
interface StrummingPattern {
  id: string;
  name: string;
  grid: "1/8" | "1/16";
  bpmDefault: number;
  beatsPerBar: number;
  steps: Array<"D" | "U" | "-">;   // one entry per grid slot
}
```

---

### 3.6 Chord voice data — one source of truth for sound *and* pictures

Every part of the app (audio, fretboard diagram, chord cards, song charts) reads from the **same** chord data. This prevents the classic bug where the diagram says one thing and the audio plays another.

```ts
type StringState = number | "x";   // fret number, or "x" = muted

interface ChordShape {
  id: string;                 // "C"
  name: string;               // "C major"
  strings: [StringState, StringState, StringState,
            StringState, StringState, StringState]; // low E -> high E
  fingers?: (number | 0)[];   // which finger per string: 1=index..4=pinky, 0=none, optional
  baseFret?: number;          // 1 for open-position shapes (future: higher positions)
  difficulty: 1 | 2 | 3;      // 1 = beginner (used to sort / filter the UI)
  aliases?: string[];
}
```

**MVP chord set** (needs ≥ 2 chords that share notes to make progressions sound good):

| Chord | Strings (E A D G B e) | Difficulty | Notes from `<low E>` |
|---|---|---|---|
| **Em** | `0 2 2 0 0 0` | 1 | E B E G B E |
| **G** | `3 2 0 0 0 3` | 2 | G B D G B G |
| **C** | `x 3 2 0 1 0` | 2 | C E G C E |
| **D** | `x x 0 2 3 2` | 2 | D A D F# |
| **Am** | `x 0 2 2 1 0` | 2 | A E A C E |
| **E** | `0 2 2 1 0 0` | 2 | E B E G# B E |

(Em/E/Am/C/G/D form the classic beginner progression set — `Em–C–G–D` and `G–D–Em–C` are what the song templates will use.)

**Note derivation:** compute MIDI numbers at runtime from standard tuning `E2 A2 D3 G3 B3 E4` = `[40, 45, 50, 55, 59, 64]`, i.e. `midi = openStringMidi + fret`. Derive these rather than hardcoding note names, so a tuning change later is a one-line edit. For display, use a tiny note-name util (`midiToNoteName`), not a music-theory library — v1 does not need one.

**Where the data lives:** `src/data/chords.ts`, validated at build/startup by a Zod schema (`ChordShapeSchema`). Invalid chord data should fail loudly in dev, not silently produce silence in the browser.

---

## 4. Audio Engine

### 4.1 Library choice: `smplr` (verified `smplr@1.0.0`)

| Option | Verdict |
|---|---|
| **`smplr`** | ✅ **Chosen.** Purpose-built multi-sample instruments over raw Web Audio, GM soundfonts including **four guitar variants**, `.sf2` support, own `Scheduler`, offline WAV rendering, and `start({ note, velocity, time, duration, ... })` — everything the strum synthesiser needs, with no framework weight. |
| `Tone.js` (`tone@15.1.22`) | Viable alternative, more powerful (full Transport, effects). Rejected for v1: it wants to *own* the global `AudioContext` and its Transport model is more machinery than a 6-note chord burst needs. If the project later needs a real sequencer/effects rack, revisit. |
| `soundfont-player` | Dated, superseded by smplr. Rejected. |
| Hand-rolled `AudioBufferSourceNode` | Maximum control, weeks of extra work (decoding, looping, release envelopes, voice stealing). Rejected for v1 — but note `smplr` is thin enough that we can drop to raw Web Audio for the metronome click. |

### 4.2 Instrument & loading strategy

```ts
import { Soundfont, getSoundfontNames, getSoundfontKits } from "smplr";

const ctx = new AudioContext({ latencyHint: "interactive" });   // lowest-latency class
await ctx.resume();                                             // MUST follow a user gesture

const acoustic = Soundfont(ctx, {
  instrument: "acoustic_guitar_steel",   // verified GM name
  kit: "MusyngKite",                     // verified default kit; "FluidR3_GM" also available
  volume: 100,
  onLoadProgress: (p) => setLoadProgress(p.loaded / p.total),
});
await acoustic.ready;                    // resolves when playable
```

**Verified GM guitar instruments** available from `getSoundfontNames()`:

| Instrument | Used for |
|---|---|
| `acoustic_guitar_steel` | **Default** — bright, cuts through laptop speakers |
| `acoustic_guitar_nylon` | "Soft / classical" option |
| `electric_guitar_clean` | Clean electric option |
| `electric_guitar_muted` | Palm-mute / chug sound |
| `guitar_fret_noise` | Fret squeak on chord changes (a lovely authenticity detail, P2) |
| `distortion_guitar`, `overdriven_guitar`, `electric_guitar_jazz`, `guitar_harmonics` | Post-MVP tones |

**Loading plan (this is a launch-critical detail):**
1. Samples stream from `https://gleitz.github.io/midi-js-soundfonts/{kit}/{instrument}-{ogg|mp3}.js` (verified URL builder; smplr picks `ogg` when supported). That is a **third-party CDN** — for production, **self-host a trimmed soundfont** containing only the notes we need (roughly MIDI 40–67 is enough for first-position open chords) plus loop data. `Soundfont` accepts `instrumentUrl`, so pointing it at our own asset is a config change.
2. Show a **"Tuning up… (x%)"** progress screen. Never let the user strum into silence — gate free play on `await instrument.ready` and show a disabled state with the progress bar.
3. `localStorage`/CacheStorage: smplr accepts a `storage` option (`HttpStorage` / `CacheStorage`) — use caching so the second visit is instant.
4. **Fallback:** if loading fails (offline, blocked CDN), switch to a **Karplus–Strong plucked-string synth** built on `AudioBufferSourceNode` + `DelayNode` + `BiquadFilterNode` (~60 lines) so the app still makes a guitar-ish sound. Better a slightly synthetic guitar than an error page.

### 4.3 From chord data to notes

```ts
const OPEN_STRING_MIDI = [40, 45, 50, 55, 59, 64]; // E2 A2 D3 G3 B3 E4, low E first

function voicingMidi(shape: ChordShape): { midi: number; stringIndex: number }[] {
  return shape.strings
    .map((s, i) => (s === "x" ? null : { midi: OPEN_STRING_MIDI[i] + s, stringIndex: i }))
    .filter((x): x is { midi: number; stringIndex: number } => x !== null);
}
```

The `stringIndex` is preserved all the way to the audio layer because **strum order depends on it** (§4.4) — a down strum must sweep string 0 → 5, an up strum 5 → 0. Losing that index is the most common way projects end up with a "block chord" that sounds like a synth pad instead of a strum.

### 4.4 Strum synthesis — why this sounds like a guitar and not a keyboard

A real strum is **not** six simultaneous notes. A pick sweeps across the strings over roughly **30–120 ms**, so each string starts a few milliseconds after the last. That micro-spread is the single most important cue that says "guitar" to the ear — and it is the cheapest thing to implement.

```ts
const STRUM_SPREAD_MS = 12;    // per string, default; tuned by feel
const SPREAD_MIN_MS   = 6;     // fast strum
const SPREAD_MAX_MS   = 30;    // slow, deliberate strum

function strum(
  inst: Soundfont,
  shape: ChordShape,
  ev: StrumEvent,
  ctxTimeAtTrigger: number,
): void {
  const notes = voicingMidi(shape);
  // Down strum sweeps low E -> high E; up strum sweeps high E -> low E.
  const ordered = ev.direction === "down" ? notes : [...notes].reverse();

  // Fast strums are tighter, slow strums are lazier (normalized speed -> ms).
  const speed01 = clamp01(ev.speed);
  const spreadMs = SPREAD_MIN_MS + (SPREAD_MAX_MS - SPREAD_MIN_MS) * (1 - speed01);

  ordered.forEach((n, i) => {
    const jitter = (Math.random() - 0.5) * 3;            // humanise: ±1.5 ms
    const offsetSec = (i * spreadMs + jitter) / 1000;
    inst.start({
      note: n.midi,                                       // verified: string | number
      velocity: ev.velocity,                              // 1..127
      time: ctxTimeAtTrigger + offsetSec,                 // verified: ABSOLUTE ctx time, seconds
      duration: null,                                     // null = let it ring; smplr applies release
      detune: (Math.random() - 0.5) * 6,                  // ±3 cents — stops robotic repetition
    });
  });
}
```

**Sound-design details that matter:**
| Detail | Value | Why |
|---|---|---|
| Strum spread | 6–30 ms / string | The core "it's a guitar" cue. |
| Direction reversal | swap the array | Up strums genuinely sound different on a real guitar, and users *notice*. |
| Humanising jitter | ±1.5 ms per string | Repeated identical strums sound like a machine; tiny variance fixes it. |
| Detune jitter | ±3 cents | Same reason; also thickens the sound. |
| Velocity curve | strum speed → MIDI 40–127 | Dynamics = expression. Never play every strum at one level. |
| Ring vs choke | `duration: null` (ring) vs a short duration for muted | `mute` posture → short `duration` + `ampRelease` ≈ 0.05 s, and swap in `electric_guitar_muted`. |
| Voice limit | cap ≈ 4 overlapping chord tails | 6 notes × 11 strums/s = 66 voices/s. Uncapped, fast patterns turn to mud and risk glitching. Keep the last N `StopFn`s returned by `start()` and stop the oldest with a short fade. |

### 4.5 Scheduling, latency and the audio clock

* Create the context with `new AudioContext({ latencyHint: "interactive" })` (verified: `"balanced" | "interactive" | "playback"`, or a number of seconds) and read back `ctx.baseLatency` + `ctx.outputLatency` to *measure* rather than assume. Surface both in a dev/debug panel.
* **Always schedule slightly in the future.** Use `time = ctx.currentTime + 0.02` (20 ms lookahead) so the audio graph is definitely ready; scheduling in the past causes clicks or dropped notes.
* **Timing offset slider** (±150 ms, step 5 ms, persisted). Users on Bluetooth headsets or with slow webcams can slide the whole instrument earlier/later so *their* perception lines up. This one control defuses most "it feels laggy" complaints without any engineering.
* **Master gain + limiter.** Fast strumming of a 6-note chord clips badly. Everything goes through:
  `instrument.output → masterGain (0.8) → DynamicsCompressor (threshold −6 dB, ratio 12, attack 0.003, release 0.15) → destination`.
* **Exactly one `AudioContext` per app**, created lazily on the first user gesture and owned by `AudioEngine`. Multiple contexts each add their own output latency and browsers cap them per tab (Chrome historically 6).
* **Autoplay policy:** a context starts `suspended` until a user gesture. The Start button must `await ctx.resume()` and then await `instrument.ready` before enabling play. Also listen for `statechange` to detect the context being suspended later (tab backgrounded, OS audio device change) and show a "click to resume audio" chip.

### 4.6 Effects chain (small, tasteful, mostly P2)

```
instrument.output ─┬─> [wet] ConvolverNode (short room IR, ~1.2 s) ─┬─> masterGain
                   └─> [dry] ───────────────────────────────────────┘
                                        │
                                        └─> DynamicsCompressor ──> ctx.destination
```

* **Reverb:** ~15% wet makes air guitar far more convincing, because real guitars are always heard in a room. Generate the impulse response procedurally (exponentially decaying noise) instead of shipping an IR file — about 20 lines, zero assets. smplr also ships a `Reverb` helper if you prefer.
* **Explicitly out of scope for v1:** amp sims, distortion, wah, tempo-synced delay, pedalboard UI. These are the natural v2 expansion, but pure scope creep right now.

### 4.7 Audio failure modes & guards

| Failure | Guard |
|---|---|
| Context suspended (autoplay policy, backgrounded tab) | `statechange` listener + prominent "Resume audio" affordance. |
| Soundfont CDN blocked or offline | Fall back to the Karplus–Strong synth (§4.2). |
| Clipping on hard/fast strums | Compressor + gain staging + capped velocity curve. |
| Main-thread jank (React re-render storms) delaying scheduling | Trigger audio **imperatively** from the tracking pipeline; let React *observe* state, never drive timing. |
| Voice pile-up | Voice cap with oldest-first fade (§4.4). |
| Bluetooth headset adds 150–250 ms | Timing offset slider (§4.5) + honest documentation of expected latency. |

---

## 5. Interface Design — what it looks like and why

You said you have no clue what the UI should look like, so here is a concrete proposal with reasoning, not just a sketch.

### 5.1 The one organising principle

> **The camera feed is the instrument. Everything else is feedback *around* it.**

Two consequences:
1. **The video is always the visual centre.** It is where the user's hands are, and their eyes track their own hands. Any layout that pushes the video into a corner makes the app feel like a form with a video stuck to it.
2. **Nobody wants to see a webcam picture of themselves.** So the video must be **stylised**: desaturated/darkened, with the hand skeleton drawn bright on top. This makes users look *good* (a hands-only silhouette — the "Minority Report" aesthetic), makes the landmarks the visual hero, and hides the unflattering bedroom-webcam reality. This single decision is the difference between "looks like a prototype" and "looks like a product".

### 5.2 Screen inventory

| # | Screen | Purpose | Priority |
|---|---|---|---|
| 1 | **Landing** | Someone who has never heard of this understands it in 5 seconds and clicks Start | P0 |
| 2 | **Camera permission** | Pre-empt the OS prompt with an explanation so the prompt isn't scary | P0 |
| 3 | **Audio "unlock"** | One explicit tap to satisfy autoplay policy + load the soundfont | P0 |
| 4 | **Calibration wizard** (3 steps) | Get a *personalised* instrument instead of a demo | P0 |
| 5 | **Play screen** (the main event) | The instrument itself | P0 |
| 6 | **Chord reference / help overlay** | "Which posture is which chord?" — one keypress away, always | P0 |
| 7 | **Settings** | Sensitivity, timing offset, mirror/swap, tone, instrument | P0 |
| 8 | **Learn / Song mode** | Patterns, lessons, chord charts, scoring | P1 (M6–M7) |
| 9 | **Debug / telemetry overlay** | Landmarks, FPS, latency, raw signals (hidden behind `?debug=1` or `Cmd/Ctrl+Shift+D`) | P0 (dev tool, invaluable) |
| 10 | **Credits / licences / privacy** | The on-device claim, soundfont attribution, licences | P1 |

### 5.3 Screen 5 — the Play screen, laid out

Target viewport 1280×800 (laptop), 3-column grid:

```
+-------------------------------------------------------------------------------+
| [logo] GhostFret          BPM 80  >=========|  [Play/Stop]  (set) (keys) (?)  |  <- Top bar 56px
+--------------+----------------------------------------------+-----------------+
| CURRENT      |        +----------------------------+         |  CHORD CARDS    |
| CHORD        |        |   CAMERA FEED              |         |  +----+ +----+  |
|              |        |   (stylised: darkened,     |         |  | Em | | G  |  |
|  +------+    |        |    hands glowing)          |         |  +----+ +----+  |
|  |  Em  |    |        |                            |         |  +----+ +----+  |
|  +------+    |        |   +------------------+     |         |  | C  | | Am |  |
|              |        |   | GHOST FRETBOARD  |     |         |  +----+ +----+  |
|  "E minor"   |        |   | (translucent,    |     |         |  +----+ +----+  |
|              |        |   |  aligned to the  |     |         |  | D  | | E  |  |
|  confidence  |        |   |  left hand)      |     |         |  +----+ +----+  |
|  *****- 92%  |        |   +------------------+     |         |                 |
|              |        |                            |         |  active card is |
|  fingers     |        |      * hand markers        |         |  enlarged+glow  |
|  **---       |        +----------------------------+         |                 |
|              |                                              |  +-------------+|
|  ---TONE---  |        +----------------------------+         |  | mini chart  ||
| [Acoustic v] |        |  STRUM TELEMETRY           |         |  | (optional)  ||
| vol ****-    |        |  vv  ^  vv   v^v           |         |  +-------------+|
|              |        |  (trail of last 8 strokes) |         |                 |
+--------------+----------------------------------------------+-----------------+
| PATTERN: [ D   -   D U   -   U D U ]  <- current step highlighted, loops       |  <- Bottom bar 72px
| accuracy 87%   streak 12   missed 1   step 4/8                                 |
+-------------------------------------------------------------------------------+
```

#### Why each element is there (and what breaks if you remove it)

| Element | Why it exists | Remove it and… |
|---|---|---|
| **Current chord panel** (left, large) | The most important feedback in the app: "what does it think I'm playing?" Must be glanceable from 2 m away. | Users cannot distinguish a recognition failure from an audio failure; self-diagnosis becomes impossible. |
| **Confidence meter** | Turns an invisible probabilistic decision into an honest signal, explaining *why* nothing happened. | You get "it's broken" instead of "hold the shape more clearly". |
| **Finger-state dots** (5 per hand) | Fine-grained, immediate feedback: a dot lights the moment the classifier sees a finger — *before* the chord commits. This makes the 150 ms hold window feel responsive rather than laggy. | The deliberate stabilisation delay feels like unresponsive software. |
| **Camera feed + hand overlay** | Trust ("it can see me") and it is the fun part. | Users poke at the camera, unsure whether it is even on. |
| **Ghost fretboard** | Teaches real shapes; it is what the L1 classifier aligns to. Doubles as the learn-mode visual. | The app never feels like it teaches guitar — it's just a gesture toy. |
| **Chord cards** | Zero-friction switching/discovery for mouse users, and they double as the posture legend (shape + finger pattern + fingering digits). | Every chord requires memorising a posture — impossible for a first-timer. |
| **Strum telemetry trail** | Strum detection is inherently invisible. A rolling trail of the last ~8 strokes with direction arrows makes it observable, tunable, and game-like. | Users can't tell a missed strum from a missed detection — the #1 complaint in gesture apps. |
| **Pattern bar + step highlight + accuracy** | Converts rhythm practice into a tight feedback loop; the moving highlight is what creates the "in time" sensation. | Rhythm mode becomes a blind guess. |
| **Metronome (audible + visual pulse)** | The visual pulse helps users who struggle to hear timing and works while muted. | Timing is far harder to learn. |
| **Settings access** | Every hand, camera, and room differs; some exposed sensitivity is mandatory. | The app is unplayable for a meaningful slice of users. |
| **Instrument selector + volume** | Cheap, high perceived value; lets users pick a tone suited to their taste/headphones. | The app feels unfinished. |
| **FPS/latency chip** | Honest performance signal, and the first thing you'll want when debugging on a user's machine. | You guess at performance problems. |

#### Feedback & motion principles

1. **Every input produces visible output within one frame** — even if audio follows a few ms later. Latency is tolerated; *silence with no visible reason* is not.
2. **Two-track feedback:** *instant faint* response (finger dots lighting, card hover) vs *committed strong* response (chord commit, strum flash). Users read the first as "it sees me" and the second as "it did it".
3. **Colour means something, always.** Green = recognised/committed, amber = uncertain/ambiguous, red = failed/missed, grey = idle. This same triad recurs in finger dots, chord cards, pattern steps, and the accuracy bar.
4. **No spinners for the tracking loop.** A steady overlay with an FPS chip is honest; a spinner implies blocking work that isn't happening.
5. **Motion is short and physical** (80–150 ms, ease-out). Cards scale 1.0 → 1.06 and glow; strums emit a brief streak on the gauge. Nothing bounces, spins, or takes longer than ~200 ms.

### 5.4 Design system (tokens to implement, not a mood board)

**Theme: "dark studio".** Dark UI makes the bright glowing hand skeleton the only bright thing on screen, which is exactly the hierarchy we want. Wood-amber accent nods to a guitar body without being kitsch.

| Token | Value | Use |
|---|---|---|
| `--bg` | `#0B0D10` | App background |
| `--surface` | `#14181D` | Panels, cards |
| `--surface-2` | `#1B2027` | Raised/hover |
| `--border` | `#232A32` | Dividers, card edges |
| `--text` | `#E8EAED` | Primary text |
| `--text-muted` | `#9AA4B2` | Labels, secondary |
| `--ok` / `--warn` / `--err` / `--idle` | `#34D399` / `#FBBF24` / `#F87171` / `#4B5563` | The meaning triad + idle |
| `--accent` | `#F59E0B` (amber) | Brand, active chord, metronome beat |
| `--hand` | `#22D3EE` (cyan) | Hand skeleton/landmarks (distinct from all state colours) |
| Radius / spacing / type | `12px` / 4 px scale (`4,8,12,16,24,32`) / 12–16 body, 14 labels, 20–48 display | Consistency without a design tool |
| Fonts | **Inter** for UI; **JetBrains Mono** (tabular numerals) for BPM, counters, latency | Numbers that jitter visually hurt readability; tabular figures fix that |

**Keyboard shortcuts** (every one of these also serves as a testing tool):

| Key | Action |
|---|---|
| `Space` | Play / stop (also the audio unlock) |
| `1`–`6` | Select chord manually (bypasses the classifier entirely) |
| `M` | Mute / palm-mute chord |
| `←` `→` | BPM ∓5 |
| `C` | Re-run calibration |
| `D` | Toggle debug overlay |
| `?` | Chord reference/help overlay |
| `Esc` | Close overlay / stop |

> **Build a full "keyboard mode"** (play chords and strums with number keys + `↑`/`↓`) — not as an accessibility afterthought, but as a **first-class dev tool and fallback**. It lets you develop and test the entire audio engine, stabiliser, rhythm scoring, and UI *before* the hand tracking works, on a machine with no camera, in CI. It is also the honest accessibility answer for users who cannot use a webcam. This is the highest-leverage non-obvious decision in the whole build.

**Accessibility (WCAG 2.1 AA minimum):**
* Never encode state in colour alone — always colour **+** text **+** shape (the strum trail uses arrows `v`/`^`, pattern steps use `D`/`U`/`-`, chord panels show the chord name).
* Contrast ≥ 4.5:1 for text on the dark tokens above (verify with a checker, don't eyeball).
* `prefers-reduced-motion` → disable card scaling/glow flashes; keep only instant state changes.
* `aria-live="polite"` region announcing chord changes and rhythm hits ("Em", "hit", "missed") for screen readers.
* Full keyboard navigability; visible focus rings; no keyboard traps in overlays.
* Big hit targets (≥ 44 px) — users may be reaching for the mouse while holding a posture mid-air.

### 5.5 UI state machine (model it explicitly — do not use 5 booleans)

```
   +---------+  Start   +---------------+  grant   +--------------+
   | LANDING |--------->| CAM_PERMISSION|--------->| AUDIO_UNLOCK |
   +---------+          +-------+-------+          +------+-------+
                                | deny                    | ctx.resume()
                                v                         v
                        +---------------+         +------------------+
                        | CAMERA_DENIED |         | LOADING_SAMPLES  |
                        | help + retry  |         | (progress bar)   |
                        +---------------+         +--------+---------+
                                                         | ready
                                                         v
                                 +---------------------+  +---------+
                                 | CALIBRATION (3 steps)|>|  READY  |
                                 +---------------------+  +----+----+
                                                    play  ^    | pause
                                                          |    v
                                                   +--------------+
                                                   |   PLAYING    |
                                                   +--------------+
```
Plus orthogonal, always-available overlays: `HELP`, `SETTINGS`, `DEBUG`, and an error banner layer (`AUDIO_SUSPENDED`, `LOW_FPS`, `DARK_ROOM`) that can appear over any state without changing it.

**Why explicit:** every one of these states has distinct UI *and* distinct failure recovery. Modelling them as booleans (`isReady && !isLoading && hasAudio && …`) produces impossible combinations — e.g. "playing" with no audio context — and is the most common source of un-debuggable UI bugs in media apps. A discriminated union in the zustand store (`phase: "idle" | "requestingCamera" | …`) plus a typed reducer keeps it correct and testable.

### 5.6 Rendering & data-flow strategy (where real-time web apps usually break)

**The cardinal rule: never put per-frame landmark data into React state.**

At 30 fps × 2 hands × 21 landmarks you have ~1260 numbers per second flowing in. If each frame triggers a React re-render, you will (a) burn the frame budget, (b) cause GC pressure, and (c) glitch the audio scheduling — the exact failure this project cannot afford. Instead, one mutable "hot path" with three different consumers:

```
                    worker: detectForVideo()
                              │  (transferable ImageBitmap / plain Float32Array)
                              ▼
             ┌────────────────────────────────────┐
             │  FrameHub (mutable, non-React)     │
             │  • latest FramePacket              │
             │  • preallocated Float32Array(63)×2 │
             │  • ring buffers for trails         │
             └───┬──────────────┬─────────────────┘
                 │              │
      (1) Canvas overlay   (2) Audio triggers        (3) React UI snapshot
           drawn in rAF        imperative call            throttled to ~10 Hz
           full 60 fps         0 ms delay                 zustand store, text only
```

| Consumer | Update rate | Mechanism | What it shows |
|---|---|---|---|
| **(1) Canvas overlay** | Every display frame (60 fps) | Reads `FrameHub` in a `requestAnimationFrame` loop; **no React involved at all** | Hand skeletons, ghost fretboard, strum streaks, metronome pulse |
| **(2) Audio engine** | Immediately on event | Direct imperative function call from the pipeline | Sound (must never wait for React) |
| **(3) React UI** | Throttled to ~10 Hz | `useSyncExternalStore`/zustand subscription | Chord name, confidence %, counters, FPS, latency, pattern step |

The 10 Hz throttle for text is imperceptible to users (nobody reads a number changing 30×/s) and cuts re-renders by ~97%. Meanwhile the canvas — the part the eye actually tracks — is perfectly smooth at 60 fps by interpolating/drawing the latest available landmarks.

**Concrete techniques:**
* **Composite the video with CSS, not canvas.** Keep the `<video>` as a DOM layer and *style* it (`filter: saturate(0.35) brightness(0.72) contrast(1.08)`, `transform: scaleX(-1)`). The GPU does this for free; drawing video to a canvas via `drawImage` every frame costs real milliseconds.
* **Canvas 2D is sufficient.** 42 landmarks + ~40 connector lines is nothing. Do **not** pull in Three.js/WebGL for the overlay in v1. If the fretboard later becomes a 3D fretboard (a plausible v2 upgrade), revisit.
* **Batch the skeleton draw:** one `beginPath()`, all connectors as subpaths, one `stroke()`; then one `fill()` pass for the dots. Two draw calls per hand.
* **Preallocate everything on the hot path.** Reuse `Float32Array(63)` buffers, reuse objects, avoid `.map`/spread in the per-frame code. Garbage collection pauses are the most common cause of mysterious audio dropouts in real-time web apps.
* **`devicePixelRatio`:** set `canvas.width = cssWidth * dpr` once (and on resize), then `ctx.scale(dpr, dpr)`. Otherwise the overlay looks blurry on any modern laptop.
* **Degrade tracking, not rendering.** If the frame budget is exceeded, reduce the *tracking/inference* rate (30 → 20 → 15 fps) and keep the overlay at display refresh. Users notice choppy visuals far more than a 20 fps gesture sample rate — and 20 fps is still ample for strum detection (a 100 ms stroke gives ~2 samples, which is why the FSM works on velocity thresholds rather than fitting a curve).
* **Instrument it.** Rolling p50/p95 for: inference ms, pipeline ms, `ctx.baseLatency`, `ctx.outputLatency`, dropped frames. Draw it in the debug overlay, and put it behind `?debug=1` so you can ask a user to screenshot it.

### 5.7 First-run flow (engineered for the under-60-seconds promise)

| Step | What the user sees | Target time | Notes |
|---|---|---|---|
| 1 | Landing: one sentence, one animated loop of hands making sound, one big **Start** button | 5 s | No signup, no email, no tour. |
| 2 | "We need your camera to see your hands. **Nothing leaves your device.**" | 10 s | Explain *before* the OS prompt; the browser prompt is less scary with context. |
| 3 | OS permission prompt | — | If denied: clear recovery screen with per-browser instructions and a screenshot. |
| 4 | Big **Enable sound** button → context resume + soundfont load with progress | 5–15 s | The one mandatory button click (autoplay policy). Frame it as "tuning up", not a technical requirement. |
| 5 | Guided play: *"Hold a fist — that's Em. Now strum down."* → **sound plays** within the first 30 s | 20 s | The single most important moment in the product. Guarantee it works before anything else. |
| 6 | Calibration: stillness → 3 hard strums → 3 soft strums, with a visible sensitivity meter | 30 s | Optional "Skip" (uses sensible defaults) but strongly encouraged. |
| 7 | Teach the remaining postures one at a time (one card per chord, "hold it, now strum") | 60 s | Learn-by-doing; end with a 4-chord progression loop so the user *plays a song* on day one. |
| 8 | Rhythm mode tutorial with the simplest pattern (`D---D---`) | — | Optional, offered once the user is comfortable. |

This flow is the product's real differentiator. The technical pipeline is impressive, but the *onboarding* is what determines whether someone ever reaches the fun part.

---

## 6. Tech Stack

All versions below were **verified against the npm registry on 19 Sep 2026**:

| Layer | Choice | Version | Why / notes |
|---|---|---|---|
| Language | **TypeScript** | `7.0.2` | Non-negotiable here: the domain is full of coordinate maths, discriminated unions, and unit-bearing values. Types are the cheapest correctness you will ever buy. |
| Build | **Vite** | `8.3.0` | Instant HMR, native ESM, and — critically — first-class **Web Worker** support (`new Worker(new URL('./x.worker.ts', import.meta.url), { type: 'module' })`), the same pattern MediaPipe's own web sample uses. Bundles the `wasm/` assets cleanly. |
| UI framework | **React** | `19.3.0` | Used only for *chrome* (panels, cards, menus, overlays). The hot path deliberately bypasses React (§5.6). |
| State | **Zustand** | `5.0.15` | Tiny, no provider boilerplate, and it supports **imperative subscriptions** (`store.subscribe`) so the hot path can write state without re-rendering React. Context/Redux would be actively harmful here. |
| Styling | **Tailwind CSS** | `4.3.3` | Fast iteration, no CSS files to babysit, and the §5.4 tokens map 1:1 onto a `@theme` block. |
| Hand tracking | **`@mediapipe/tasks-vision`** | `1.0.1` | Verified API (§3.1). GPU delegate via WebGL; runs in a worker. |
| Audio | **`smplr`** | `1.0.0` | Verified API (§4). GM guitar soundfonts + offline WAV render. |
| Validation | **Zod** | latest 4.x | Validate chord / song / pattern JSON loudly at startup instead of failing silently in production. |
| Testing | **Vitest** | `5.0.1` | Shares Vite's transform pipeline → zero config, fast. |
| Testing (UI) | **@testing-library/react** | `16.3.3` | For panels and overlays only; the hot path is tested as pure functions. |
| Icons | `lucide-react` | latest | Small, consistent, tree-shakeable. |

**Deliberately NOT in v1** (each with a trigger for reconsidering):

| Excluded | Reconsider when… |
|---|---|
| Three.js / React-Three-Fiber | The ghost fretboard needs to be genuinely 3D/perspective. |
| Tone.js | You need a real sequencer, tempo-synced effects, or an amp/pedalboard. |
| `@tonaljs/tonal` | You add scales, transposition, or chord derivation beyond first position. For 6 hardcoded chords, a note-name util is ~10 lines. |
| `@tombatossals/chords-db` (`0.5.1`) | You want a large chord library *and* the L1 ghost-fretboard matcher. Useful reference data for fingering diagrams and for validating our chord table. |
| `@tonejs/midi` (`2.0.28`) | You implement MIDI export of a recorded performance (a strong post-MVP feature: "download my riff as MIDI"). |
| A backend | Never, for the core experience. Only if you add accounts or cloud song sharing. |
| WebXR / depth camera | You target headsets or depth-sensing devices — that would dissolve the ambiguity in §3.3. Revisit only then. |

### 6.1 Browser support & deployment

| Browser | v1 status | Notes |
|---|---|---|
| **Chrome / Edge (desktop)** | ✅ Primary, fully supported | Best `AudioContext` latency, reliable WebGL delegate, `OffscreenCanvas` in workers. |
| **Safari (macOS)** | ⚠️ Supported with fallbacks | Worker + GPU delegate can be flaky → fall back to main-thread + CPU delegate. Audio latency differs, so the timing-offset slider matters more. |
| **Firefox (desktop)** | ⚠️ Likely works, lower priority | Verify WebGL delegate performance. |
| **Chrome (Android)** | 🔸 Best-effort | Performance varies wildly by device; the v1 UI is not designed for touch/portrait. |
| **iOS Safari** | ❌ Not supported in v1 | `getUserMedia` + worker + `AudioContext` interactions are too inconsistent to promise. Say so explicitly rather than shipping something broken. |

* **Hard requirement: a secure context.** `getUserMedia` needs `https://` or `localhost`. `npm run dev` on `localhost` is fine; a LAN IP such as `192.168.x.x` is **not** a secure origin, so testing from another device needs HTTPS or a tunnel (e.g. `ngrok`). Put this in the README — it will confuse you at least once.
* **Deployment:** a static bundle on any CDN (Vercel / Netlify / Cloudflare Pages / GitHub Pages). Self-host the MediaPipe `wasm/` folder and the trimmed soundfont, with long cache headers (content-hashed, immutable). No server runtime required.
* **PWA:** worth adding for offline play and an installed-app feel, strictly post-MVP.

---

## 7. Architecture & Project Structure

### 7.1 Layering rule (one sentence, enforced by lint)

> **Domain code (pure) must never import from `infra/`, `ui/`, `audio/`, or `vision/`. Dependency direction is always inward.**

```
   ui/  --------+
   audio/ ------+
   vision/ ---------->  engine/  --------->  domain/
   app/ ---------+      (orchestration)      (pure logic, zero deps)
```

* **`domain/`** — pure functions and types: chord data, filters, classifiers, strum FSM, stabiliser, pattern scoring. No DOM, no outward imports. Fully unit-testable in Node.
* **`engine/`** — orchestration: owns the pipeline loop, wires vision → domain → audio/UI, holds `FrameHub`. Depends only on `domain/`.
* **`vision/`, `audio/`, `ui/`, `app/`** — adapters and surfaces. May depend on `engine/` + `domain/`, never sideways (the audio engine must not import vision).

Why this matters practically: you can test the **entire musical logic** with JSON fixtures and a fake clock, and you can replace MediaPipe or smplr without touching the logic that gives the app its feel.

### 7.2 Folder structure

```
guitar/
├─ index.html
├─ package.json
├─ tsconfig.json
├─ vite.config.ts              # worker format: 'es', asset handling, HTTPS for LAN dev
├─ vitest.config.ts
├─ README.md
├─ PROJECT_PLAN.md             # this document
├─ public/
│  ├─ mediapipe/wasm/          # copied from node_modules/@mediapipe/tasks-vision/wasm
│  │  └─ vision_wasm_internal.{js,wasm}   (+ module / nosimd variants)
│  ├─ models/
│  │  └─ hand_landmarker.task  # self-hosted (or Google CDN in dev)
│  └─ soundfonts/
│     └─ acoustic_guitar_steel.{js,ogg}   # trimmed to the notes we need
└─ src/
   ├─ main.tsx                 # React root (UI only)
   ├─ app/
   │  ├─ App.tsx               # screen router driven by the phase machine
   │  ├─ routes.ts
   │  └─ phaseMachine.ts       # discriminated union + reducer (§5.5)
   ├─ domain/                  # * PURE. no DOM, no outward imports
   │  ├─ types.ts              # Landmark, StrumEvent, ChordGuess, FramePacket...
   │  ├─ chords/
   │  │  ├─ chordData.ts       # ChordShape definitions (§3.6)
   │  │  ├─ chordSchema.ts     # Zod validation
   │  │  ├─ voicing.ts         # ChordShape -> MIDI notes + stringIndex
   │  │  ├─ postureMap.ts      # L0 posture -> chord mapping (§3.3)
   │  │  └─ noteNames.ts       # midiToNoteName
   │  ├─ gestures/
   │  │  ├─ oneEuroFilter.ts   # §3.2
   │  │  ├─ fingerState.ts     # curl ratio + joint angles + hysteresis
   │  │  ├─ handNormalize.ts   # hand-local frame transform
   │  │  ├─ strumFsm.ts        # §3.2 state machine
   │  │  ├─ chordClassifierL0.ts  # posture encoding
   │  │  ├─ chordClassifierL1.ts  # band matching (ghost fretboard)
   │  │  ├─ stabilizer.ts      # §3.4 hold / grace / confidence logic
   │  │  └─ handRoles.ts       # handedness resolveRole() (§3.1)
   │  ├─ rhythm/
   │  │  ├─ metronome.ts       # pure tick scheduler maths
   │  │  ├─ patterns.ts        # StrummingPattern definitions
   │  │  └─ scoring.ts         # detected vs pattern -> hits / misses / accuracy
   │  └─ math.ts               # clamp, dist, lerp, median, ring buffer
   ├─ engine/
   │  ├─ FrameHub.ts           # mutable latest-frame holder + preallocated buffers
   │  ├─ Pipeline.ts           # per-frame orchestration (§2.1)
   │  ├─ AudioEngine.ts        # smplr wrapper, strum(), limiter, metronome, voice cap
   │  ├─ CalibrationService.ts # collect samples -> CalibrationProfile
   │  └─ timing.ts             # performance.now() <-> ctx.currentTime mapping
   ├─ vision/
   │  ├─ camera.ts             # getUserMedia, constraints, luminance check, fps watch
   │  ├─ handTracking.worker.ts# MediaPipe HandLandmarker, GPU delegate (§2.3)
   │  ├─ workerClient.ts       # typed postMessage protocol + main-thread fallback
   │  └─ protocol.ts           # message/payload types
   ├─ ui/
   │  ├─ layout/               # AppShell, TopBar, BottomPatternBar
   │  ├─ camera/VideoStage.tsx # <video> + overlay canvas + ghost fretboard
   │  ├─ overlay/SkeletonCanvas.tsx  # rAF draw loop, no React state (§5.6)
   │  ├─ panels/CurrentChordPanel.tsx
   │  ├─ panels/ChordCards.tsx
   │  ├─ panels/StrumTrail.tsx
   │  ├─ panels/TonePanel.tsx
   │  ├─ screens/Landing.tsx
   │  ├─ screens/PermissionScreen.tsx
   │  ├─ screens/AudioUnlock.tsx
   │  ├─ screens/CalibrationWizard.tsx
   │  ├─ screens/PlayScreen.tsx
   │  ├─ screens/Settings.tsx
   │  ├─ screens/HelpOverlay.tsx
   │  ├─ dev/DebugOverlay.tsx  # ?debug=1
   │  ├─ hooks/useStoreSnapshot.ts  # throttled ~10 Hz bridge engine -> React
   │  └─ theme/tokens.css      # §5.4
   ├─ store/
   │  └─ useAppStore.ts        # zustand: phase, chord, stats, settings
   └─ data/
      ├─ songs/                # chord charts + patterns (P1)
      └─ presets.ts            # tone presets, calibration defaults
```

### 7.3 Core type contracts (write these first)

```ts
// domain/types.ts — the vocabulary of the whole app
export interface Landmark { x: number; y: number; z: number }
export type HandId = "left" | "right";

export interface HandFrame {
  id: HandId;                 // resolved ROLE, not raw handedness (§3.1)
  score: number;              // handedness confidence
  landmarks: Landmark[];      // 21, normalized image coords
  world: Landmark[];          // 21, metres
}

export interface FramePacket {
  tMono: number;              // performance.now() at inference
  hands: HandFrame[];         // 0..2
  inferMs: number;            // instrumentation
}

export interface StrumEvent {          // §3.2
  direction: "down" | "up";
  velocity: number;                    // 1..127
  speed: number;
  tDetected: number;
}

export interface FingerState {
  finger: "thumb" | "index" | "middle" | "ring" | "pinky";
  extended: boolean;
  curl: number;               // raw ratio, for the debug UI
}

export interface ChordGuess {          // §3.3
  chordId: string;
  confidence: number;
  fingerStates: FingerState[];
  bands?: number[];
}

export type MusicalIntent =
  | { kind: "strum"; event: StrumEvent }
  | { kind: "chordChange"; chordId: string; confidence: number }
  | { kind: "mute" }
  | { kind: "noop" };
```

`MusicalIntent` is the **seam** of the whole architecture: the tracking half produces it, the audio and UI halves consume it, and tests (or keyboard mode) can produce it directly with **no camera in the loop**. If you write only one interface first, write this one.

---

## 8. Build Plan — Milestones

Sequencing principle: **walking skeleton first.** Get a signal travelling end-to-end through all layers (camera → fake gesture → real sound) as early as possible, then deepen each layer. Every milestone ends in something you can show someone, and each has explicit exit criteria so you always know whether you're done.

### M0 — Walking skeleton (2–3 days)
**Goal:** prove the riskiest integration points (camera, worker, audio, canvas) work at all, on your machine.
* Vite + React + TS + Tailwind + Vitest scaffold; strict `tsconfig`; path aliases.
* `camera.ts`: camera preview, mirrored, with constraints + luminance check.
* `handTracking.worker.ts`: HandLandmarker in a worker, GPU delegate, `detectForVideo` → landmarks back to the main thread. **Verify the timestamp requirement and the `video.currentTime` duplicate-frame guard.**
* `SkeletonCanvas`: draw 21 landmarks + connectors at 60 fps, DPR-correct.
* `AudioEngine`: `AudioContext` → **hardcoded Em** → `smplr` `acoustic_guitar_steel` → speakers on a button click.
* Debug overlay: FPS, inference ms.

**Exit criteria:** on your laptop, a live mirrored camera image with a hand skeleton drawn on it, and a button that plays an Em chord. Both hands detected while both are in frame.

### M1 — Make a sound from a gesture (3–4 days)
**Goal:** the first real "I'm playing an instrument" moment.
* `oneEuroFilter.ts` + unit tests (step response, jitter rejection).
* `handRoles.ts` with `resolveRole()` + swap/by-position modes.
* `strumFsm.ts`: velocity-based down/up detection, hysteresis, refractory.
* Keyboard mode (`↑`/`↓` emit `StrumEvent`, `1`–`6` select chords) — build the consumer before the producer's quality matters.
* `AudioEngine.strum()` with string-ordered spread, jitter, detune, velocity curve; voice cap; compressor.

**Exit criteria:** strumming your right hand plays a convincing multi-string strum whose direction and loudness match your motion. Keyboard mode produces identical audio with no camera at all. No audio glitches over a 5-minute session.

### M2 — Left hand selects the chord (3–4 days)
**Goal:** the two-hand instrument works.
* `handNormalize.ts`, `fingerState.ts` (curl ratio + joint angle + hysteresis), thumb logic.
* `chordClassifierL0.ts` + `postureMap.ts` for the 6 chords + mute.
* `stabilizer.ts`: 150 ms hold, 400 ms tracking grace, confidence gate — **with table-driven unit tests using scripted frame sequences.**
* `CurrentChordPanel` with confidence + finger dots; chord cards; help overlay.

**Exit criteria:** ≥ 95% correct chord selection across 40 posture changes; zero flicker while holding a posture for 30 s; a chord held through a deliberate 1-frame hand dropout is *not* lost.

### M3 — Calibration + play screen polish (3–4 days)
* `CalibrationService` + `CalibrationWizard` (stillness → hard strums → soft strums); persist a versioned profile.
* Full Play screen per §5.3: strum telemetry trail, tone panel, FPS/latency chip, settings drawer (sensitivity, timing offset, mirror/swap, instrument).
* Motion/feedback polish per §5.4 principles; reduced-motion + a11y pass.

**Exit criteria:** a stranger (not you) can go from landing page to playing music in under 60 seconds without help. The timing offset slider measurably improves their perception of latency.

### M4 — Rhythm mode (4–5 days)
* `metronome.ts` (Web Audio click, sample-accurate), BPM control + tap tempo.
* `patterns.ts` with the 5 patterns from §3.5; `scoring.ts` (hit / wrong direction / extra / missed).
* Grid quantisation of strum onset; bottom pattern bar with step highlight, accuracy %, streaks.
* Loop trainer with tempo ramp.

**Exit criteria:** playing `D---D---` at 80 BPM reports >80% accuracy when you deliberately play in time, and the audio is audibly locked to the click. The pattern sounds *musical*, not mechanical.

### M5 — Ship v1 (3–4 days)
* Soundfont loader screen with progress, caching, and the Karplus–Strong fallback.
* Error states: camera denied, no camera, audio suspended, low FPS, dark room — each with a recovery path.
* README (setup, the `localhost`/HTTPS gotcha, browser support), licence/credits page, privacy statement.
* Deploy to a CDN. Ask 5 people to try it unassisted and **watch them** (not their feedback — their behaviour).

**Exit criteria:** deployed, publicly usable, and the §1.5 success metrics hit or explained. Onboarding works without you in the room.

### M6 — "Guided shape" mode, L1 classifier (1–2 weeks)
* Ghost fretboard overlay with alignment guidance.
* `chordClassifierL1.ts`: fingertip → band projection + template matching + confidence.
* Side-by-side training/demo screen for L0 vs L1, so users can see which suits them.

### M7 — "Record my shapes" kNN, L2 (4–6 days)
* Sample capture UI (15 samples × 6 chords), feature vector storage in `localStorage`.
* k-NN (k=5) with vote-share confidence + per-chord confusion display.
* Export/import a profile as JSON so users can share calibrations.

### M8 — Song mode (1 week)
* `data/songs/*.json`: chord chart + pattern per section, with a "next chord" countdown.
* Progress tracking, simple practice log.
* Optional: record + export the performance as MIDI (`@tonejs/midi`).

### M9+ — Ideas parked for later (do not start before v1 ships)
Barre chords and higher positions (needs L3 data), individual string picking / fingerstyle (needs a fundamentally better input — see the stretch section), microphone input so a real guitar can be played along with, MIDI-out to a DAW, mobile/touch layout, multiplayer "jam room", a 3D fretboard, palm-mute zone, hammer-on/pull-off gestures, capo/alternate tuning, backing tracks per song, streaks/achievements, a webcam-free "mouse as pick" mode.

### 8.1 Timeline summary

| Phase | Milestones | Est. focused time | Cumulative | Deliverable |
|---|---|---|---|---|
| **v1 core** | M0–M2 | 8–11 days | ~2 weeks | A playable two-hand instrument with 6 chords (the risky part, proven) |
| **v1 polish** | M3–M5 | 10–13 days | **~3.5–4.5 weeks** | Shipped, deployable, calibrated, with rhythm mode |
| **v2** | M6–M8 | 3–4 weeks | ~7–8 weeks | Ghost fretboard, learned shapes, song mode |

Estimates assume focused work and no unexpected browser/platform fights. The realistic overrun risks are: hand-tracker mirroring/worker issues on Safari (M0), and tuning the strum feel (M1) — feel-tuning always takes longer than expected because it is subjective and iterative. If you want a hard date, cut M4 (rhythm mode) rather than cutting M3 (calibration) — an uncalibrated instrument is unusable, whereas an instrument that doesn't score your timing is still fun.

---

## 9. Testing Strategy

The architecture is designed so that **almost everything important is testable without a camera, a microphone, or a speaker.**

| Layer | How it is tested | Why it works |
|---|---|---|
| **`domain/` pure logic** | Vitest unit tests with synthetic and recorded landmark fixtures; fake clock (`vi.setSystemTime` / injected `now`) | Deterministic and instant. This is where the real correctness lives: filters, FSM, classifiers, stabiliser, scoring. |
| **Golden fixtures** | Record real landmark JSON (a `?debug=1` "record session" button that dumps frames to a download) and commit a few short clips as fixtures | Turns "it felt wrong yesterday" into a reproducible regression test. **Do this from M1 onward** — it is the single highest-value testing investment here. |
| **Visual/UI** | `@testing-library/react` on panels and overlays with a mocked store | Verifies labels/state rendering without pixel testing. |
| **Audio** | Assert on **scheduled calls**, not on sound: inject a fake `Smplr`-like instrument that records `start({note, velocity, time, ...})` calls | Lets you assert "a down strum of Em at velocity 100 schedules MIDI [40,47,52,55,59,64] with 12 ms spacing in ascending order" in milliseconds. |
| **Rhythm scoring** | Pure function tests over scripted `(strumTime, pattern, bpm)` cases, including boundary cases at exactly ±half a grid step | The trickiest maths in the app, and it is trivially testable. |
| **Manual QA checklist** | A short script anyone can run: lighting, distance, both-handedness, glasses/reflective surfaces, backgrounded tab, muted tab, Bluetooth audio, window resize, laptop on battery | Human-reviewable acceptance test; also the basis of your bug-report template. |
| **Performance** | Automated smoke test asserting ≥ 25 fps and inference < 25 ms p95 over a 60 s synthetic run; manual latency measurement per §2.2 | Catches regressions in the hot path. |

**Highest-risk things to test first (in order):**
1. `stabilizer.ts` against scripted frame sequences — includes flicker, dropouts, and confidence dips.
2. `strumFsm.ts` against recorded velocity traces — false positives (hands still) and false negatives (real strums) are the two failure modes that destroy the experience.
3. `oneEuroFilter.ts` — step response and lag/jitter trade-off.
4. `scoring.ts` — boundary conditions at half-grid and pattern wrap-around.
5. `voicing.ts` — every chord's MIDI output matches a hand-checked expectation table.

---

## 10. Risks & Mitigations

Ordered by expected damage × probability. The first four are the ones that can actually kill the project.

| # | Risk | Prob. | Impact | Mitigation |
|---|---|---|---|---|
| **R1** | **Users expect real chord shapes; postures feel like a toy.** They say "this isn't a guitar, it's a game controller." | High | Fatal to the value proposition | Be explicit in the UI that v1 is "posture mode" with a clear upgrade path; ship L1 ghost fretboard and L2 "record my shapes" as fast as possible; make the chord fingering diagrams prominent so the app still *teaches* real shapes even when it isn't reading them. |
| **R2** | **Latency feels unusable** (~100 ms makes rhythmic playing feel drunk). | Medium-High | Severe | Fire on early velocity crossing; rhythm-mode quantisation; timing-offset slider; honest published latency; recommend wired headphones. Measure p50/p95 from day one so this is data, not opinion. |
| **R3** | **False or missed strums** — the classic gesture-app killer. | Medium-High | Severe | Per-user calibration (never fixed thresholds); One-Euro smoothing; hysteresis + refractory; the strum telemetry trail so failures are *visible* and tunable; a sensitivity slider as a user-facing escape hatch. |
| **R4** | **Chord recognition ambiguity** (§3.3) makes C/Am/Em/G confusable. | High (for L1) | High | Ship L0 (near-100% reliable) as the default; treat L1/L2 as opt-in; always show a confidence value instead of pretending certainty; per-user kNN absorbs individual hand geometry. |
| **R5** | Browser variance (Safari worker/GPU, Android perf, iOS unsupported). | High | Medium | Explicit support matrix; automatic fallback to main-thread + CPU delegate; feature-detect and degrade loudly ("running in compatibility mode") rather than silently misbehaving. |
| **R6** | Camera/permission/lighting failures produce "it doesn't work" complaints. | High | Medium | Pre-permission explanation screen; luminance check with actionable copy; per-browser recovery instructions; a "Try keyboard mode" escape hatch on every error screen. |
| **R7** | Audio glitches: dropouts, clipping, or a suspended context. | Medium | High | Worker keeps inference off the main thread; preallocated hot path; compressor + gain staging; voice cap; `statechange` monitoring; explicit resume affordance. |
| **R8** | Scope creep (amp sims, fingerstyle, mobile, multiplayer, accounts). | High | Medium | The §1.4 non-goals list and the M9 "parked" list are binding. Any new idea goes on the parked list, not into v1. |
| **R9** | Soundfont licensing/attribution or CDN dependency. | Medium | Medium | Verify and document the licence of the soundfont you ship; self-host the trimmed asset; keep the offline synth fallback. |
| **R10** | Privacy perception — "is this recording me?" | Medium | Medium | State plainly that all inference is on-device and no video is uploaded; no network calls containing frames (easy to prove by inspecting the Network tab); a privacy page. |
| **R11** | Solo-dev burnout from an open-ended feature set. | Medium | High | Milestones with exit criteria; ship at M5 rather than extending v1; every milestone demos to someone real. |
| **R12** | Ergonomics — holding arms up is tiring; users fatigue in minutes. | Medium | Medium | Keep sessions short by design (pattern loops, one-bar drills); suggest resting the strumming hand low between strokes; consider a "low-effort mode" with reduced velocity thresholds later. |

### 10.1 Anti-personas / failure scenarios to design against
* **The "waving" user** who moves both hands continuously → false strums, chord chaos. *Mitigation:* gestures require *both* a recognised posture *and* a strum; a wave (long, non-directional motion) is discarded by the max-stroke-duration rule.
* **The "close to camera" user** whose hand fills the frame → landmark distortion. *Mitigation:* hand-local normalisation + an "move back a bit" hint when palm size exceeds a threshold.
* **The "dark room" user** → tracking fails. *Mitigation:* luminance check with explicit instructions.
* **The left-handed player** → all roles inverted. *Mitigation:* "assign by position" role mode (default).
* **The two-people-in-frame user** → extra hands. *Mitigation:* `numHands: 2` limits to the most confident pair; ignore low-confidence hands; optionally bind to "position" roles so the closest-to-camera/largest hands win.

---

## 11. Privacy & Permissions

Camera access is the single biggest trust hurdle, so treat it as a product feature, not a compliance checkbox.

| Principle | Implementation |
|---|---|
| **On-device only** | Inference runs in the browser via WASM/WebGL. Frames are never uploaded. Verify and state this in the UI: *"Your camera never leaves your device."* |
| **No recording by default** | Nothing is stored unless the user explicitly uses a "record a clip" feature (post-MVP, and then with a visible REC indicator). |
| **Explain before asking** | Custom screen before `getUserMedia`; the OS prompt is far less alarming with context. |
| **Least privilege** | Request `video` only — never `audio`, never location, never notifications. No mic is needed for v1 (all sound is synthesised). |
| **Ask for the smallest stream** | `640×480`, target 30 fps, `facingMode: "user"`. |
| **Local persistence only** | Calibration profile, settings, and any recorded samples live in `localStorage`; no accounts, no sync, no cookies beyond that. |
| **Clean teardown** | Stop all `MediaStreamTrack`s and close the worker on unmount / navigation; the camera indicator light should go out. |
| **Licence honesty** | Attribute the soundfont and MediaPipe per their licences; state the browser-support matrix plainly. |

---

## 12. Developer Setup

```bash
# 1. Scaffold (from the repo root)
npm create vite@latest . -- --template react-ts     # into the existing repo
npm install

# 2. Runtime dependencies (versions verified 19 Sep 2026)
npm install @mediapipe/tasks-vision@1.0.1 smplr@1.0.0 zustand@5.0.15 zod lucide-react

# 3. Dev dependencies
npm install -D tailwindcss@4.3.3 @tailwindcss/vite vitest@5.0.1 \
  @testing-library/react@16.3.3 @testing-library/jest-dom jsdom

# 4. Run
npm run dev          # http://localhost:5173  (secure context — camera works)
npm run test         # Vitest watch
npm run build        # production bundle
npm run preview      # serve the built bundle locally
```

**Two setup details that will save you hours:**

```bash
# A. Self-host the MediaPipe WASM (do not depend on a CDN in production)
mkdir -p public/mediapipe/wasm
cp node_modules/@mediapipe/tasks-vision/wasm/* public/mediapipe/wasm/
ls public/mediapipe/wasm
#   -> vision_wasm_internal.js / .wasm
#   -> vision_wasm_module_internal.js / .wasm
#   -> vision_wasm_nosimd_internal.js / .wasm

# B. (dev only) download the hand landmarker model so startup is offline-capable
curl -L -o public/models/hand_landmarker.task \
  https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task
```

Then point the code at the local assets:
```ts
const fileset = await FilesetResolver.forVisionTasks("/mediapipe/wasm");
const modelAssetPath = "/models/hand_landmarker.task";
```

**Testing on another device** (phone, another laptop) requires HTTPS — `localhost` only works on the machine running the dev server. Use `vite --host` **plus** a tunnel (`ngrok http 5173`) or Vite's HTTPS option, otherwise `getUserMedia` refuses and you'll waste an hour wondering why.

---

## 13. Stretch Goals & Future Ideas

Three tiers, by how much new engineering each needs.

**Tier 1 — cheap wins on the existing architecture (days each)**
* **MIDI export** of a recorded performance (`@tonejs/midi`) → "download my riff" is delightful and shareable.
* **Backing tracks / metronome variants** (a simple generated bass + kick with Web Audio) so rhythm practice feels like music.
* **Chord progression presets** (`Em–C–G–D`, `G–D–Em–C`, 12-bar blues) as one-click practice loops.
* **Practice log & streaks** in `localStorage` — the cheapest retention mechanic that exists.
* **Tone presets** (Nylon / Steel / Clean Electric / Muted) — all already available in the soundfont list.
* **"Add your own chord"** — let users define postures and fingerings, turning L0 into a personal instrument.

**Tier 2 — meaningful new engineering (weeks)**
* **Microphone mode:** detect a *real* guitar's pitch (FFT + autocorrelation/YIN) and score the user's actual playing. This changes the product from a toy into a genuine practice tool.
* **Song mode at scale:** 50 songs with charts, sections, loop points, difficulty ratings.
* **3D fretboard / WebXR** — a perspective neck your hand appears to grip.
* **Mobile/touch layout** with a dedicated posture palette.
* **MIDI-out** to a DAW, so the app becomes a controller.

**Tier 3 — research only, and only with user data**
* **The honest solution to individual strings.** A single RGB camera fundamentally cannot see string contact (§3.3). Real options: (a) a **depth camera** (iPhone LiDAR, Intel RealSense) for true 3D finger positions; (b) a **physical prop neck** with fiducial markers or capacitive sensing; (c) **per-user ML** trained on thousands of real samples (L3). Pursue only with evidence that users want it.
* **Fingerpicking / arpeggios** — unlockable only once individual-string input exists.
* **Generative accompaniment** — drums and bass that follow your strumming dynamics.

---

## 14. Naming & Prior Art

**Naming:** "GhostFret" is a placeholder. `AirGuitar`, `Guitar-Learner`, and `StrumSpace` are already taken by similar projects, so pick something distinct before publishing. Candidates leaning into the invisible/air idea: **GhostFret**, **InvisibleNeck**, **AirChord**, **SilentSix**, **AerialSix**, **PhantomNeck**. (Avoid "Fretless" — it is a real instrument term and will confuse guitarists.)

**Prior art worth studying before you start** (each teaches something specific):

| Project | What it does | What to take from it |
|---|---|---|
| MediaPipe Hand Landmarker web sample (`google-ai-edge/mediapipe-samples-web`) | Official reference implementation | The exact `FilesetResolver` + `createFromOptions` + **worker** wiring and `detectForVideo` loop. Copy this structure. |
| `agneya-1402/AirGuitar` (Python/OpenCV/Pygame) | Finger count → chord; hand motion → strum | Confirms the L0 posture approach works and is the pragmatic first version. Shows how simple strum detection can start. |
| `sunman91/Visual-Guitar-Ukulele-Chord-Recognition-using-MediaPipe` | Trained classifier on landmark data | Its honestly documented limitations ("does not take into account fret position; all barre chords considered F") are precisely the ambiguity analysed in §3.3. Read it before promising shape recognition. |
| `LuhemRevorg/StrumSpace` (React + Express + Python CV + YOLO + Three.js) | Full-stack chord detection with a 3D fretboard | Useful architecture comparison — and a cautionary tale about a Python CV service over WebSocket. **We deliberately keep everything in-browser** to avoid exactly that latency and deployment complexity. |
| `ericwei97-cloud/gesture-synth` | Gesture → synth with documented stabilisation | The 150 ms chord-hold and 400 ms tracking-grace values in §3.4 come from the convergence of approaches like this. Its finger-extension and tilt logic is a good sanity check for ours. |

---

## 15. Open Decisions — what I need from you before writing code

These are the choices that most change the build. My recommendations are included; tell me which you want and I'll adjust the plan.

| # | Decision | Options | My recommendation |
|---|---|---|---|
| **D1** | **v1 chord input mode** | (a) L0 postures only — reliable, ships fast. (b) L0 + L1 ghost fretboard — more guitar-like, ~1–2 weeks extra. | **(a) L0 first, L1 as M6.** Get a working instrument before chasing authenticity. |
| **D2** | **Chord set for v1** | 4 chords (faster to learn) vs 6 (Em, G, C, D, Am, E) | **6** — Em/C/G/D covers hundreds of songs and the posture map scales trivially. |
| **D3** | **Instrument sound** | (a) Steel acoustic only. (b) Steel + nylon + clean electric + muted, with a selector. | **(b)** — nearly free and boosts perceived polish. |
| **D4** | **Rhythm mode in v1?** | (a) Yes, M4, +4–5 days. (b) Cut from v1, add later. | **Yes** — but cut it first if the schedule slips. It is what makes this a *learning* tool rather than a toy. |
| **D5** | **Repo layout** | (a) Single app at the repo root. (b) `packages/core` + `packages/app` monorepo. | **(a)** — a monorepo adds overhead with no benefit until the core logic is published separately. Keep `src/domain/` clean instead so extraction later is trivial. |
| **D6** | **Left/right role assignment default** | (a) MediaPipe handedness. (b) Assign by frame position. | **(b) by position**, with a swap toggle — robust to the mirroring gotcha *and* to left-handed players (§3.1). |
| **D7** | **Where the sound comes from** | (a) CDN soundfont (fast to build, third-party dependency). (b) Self-hosted trimmed soundfont (extra build step). | **(a) during development, (b) before shipping.** |
| **D8** | **What "done" means for v1** | (a) M0–M2 (playable instrument). (b) M0–M5 (calibrated, scored, deployed). | **(b) M0–M5.** Only a deployed, calibrated app teaches you whether the idea works. |

---

## 16. Appendix — Glossary

| Term | Meaning |
|---|---|
| **Landmark** | One of the 21 points MediaPipe outputs per hand; indices are listed in §3.1. |
| **Strum axis / strum point** | The calibrated 1-D direction, and the multi-joint averaged position, used to measure strum velocity (§3.2). |
| **Hysteresis** | Using different thresholds to enter and leave a state, so a signal hovering at the boundary cannot oscillate. |
| **Refractory period** | A minimum enforced gap between two events of the same kind (here, 90 ms between strums). |
| **One-Euro filter** | An adaptive low-pass filter that smooths slow signals heavily and fast signals barely — ideal for interactive tracking (Casiez et al., 2012). |
| **Fret band** | A quantised vertical zone in hand-local space, used by L1 to approximate fret positions without knowing the strings. |
| **Voicing** | The specific set of strings/frets a chord is played with (e.g. C as `x-3-2-0-1-0`). |
| **Strum spread** | The intentional few-millisecond stagger between strings in one strum — the key cue that makes it sound like a guitar (§4.4). |
| **Quantisation** | Snapping a detected strum's audio time to the nearest rhythm-grid position, so musical timing is exact even when physical timing is not (§3.5). |
| **Walking skeleton** | The M0 practice of building a thin end-to-end slice (camera → fake gesture → real sound) before deepening any layer. |
| **Secure context** | An origin browsers trust for privileged APIs: `https://` or `localhost`. Camera access requires one. |
| **L0/L1/L2/L3** | The four levels of the Chord Recognition Ladder (§3.3). |
| **`MusicalIntent`** | The single type separating "what the user did" from "what the app does about it" (§7.3). |

---

## 17. Appendix — Ready-to-use constants

Starting values for everything you will want to tune. Put them in `src/data/presets.ts` so tuning is one file, not a hunt.

```ts
export const DEFAULT_CONSTANTS = {
  // Tracking (§3.1)
  camera: { width: 640, height: 480, frameRate: 30, maxFrameRate: 60 },
  minHandDetectionConfidence: 0.5,   // raise to 0.6-0.7 after calibration
  minHandPresenceConfidence: 0.5,
  minTrackingConfidence: 0.5,

  // Smoothing (§3.2)
  oneEuro: { minCutoff: 1.0, beta: 0.007, dCutoff: 1.0 },

  // Strum FSM (§3.2)
  strum: {
    enterFactor: 0.35,        // V_enter = enterFactor * userPeakVelocity
    exitFactor: 0.4,          // V_exit  = exitFactor  * V_enter
    refractoryMs: 90,
    maxStrokeMs: 500,
    velocityFloor: 40,
    velocityCeiling: 127,
    confidenceGate: 0.6,
  },

  // Finger / posture (§3.3)
  finger: {
    curlCurl: 1.35,           // below this => curled
    curlExtend: 1.95,         // above this => extended
    confirmFrames: 2,
  },

  // Stabilisation (§3.4)
  stabilizer: { chordHoldMs: 150, trackingGraceMs: 400, confidenceMin: 0.55 },

  // Audio (§4)
  audio: { latencyHint: "interactive", lookaheadSec: 0.02, masterGain: 0.8 },
  strumSpread: { minMs: 6, maxMs: 30, jitterMs: 3, detuneCents: 6, maxVoices: 24 },

  // Rhythm (§3.5)
  rhythm: { bpmDefault: 80, bpmMin: 40, bpmMax: 200, countInBars: 1 },

  // UX
  ui: { snapshotHz: 10, overlayTargetFps: 60, fpsWarnBelow: 20 },
} as const;
```

**Where to tune first when it "feels wrong" — in this order:**

| Symptom | Change |
|---|---|
| Strumming feels unreliable | `strum.enterFactor` down (easier to trigger), `strum.refractoryMs` down |
| Chord flickers between states | `stabilizer.chordHoldMs` up, `finger.confirmFrames` up |
| Sound cuts out on quick movements | `stabilizer.trackingGraceMs` up |
| Slow hand movements trigger false strums | `oneEuro.beta` down, `strum.enterFactor` up |
| Repeated strums sound robotic | `strumSpread.jitterMs` up, `strumSpread.detuneCents` up |
| Fast strumming turns to mud / glitches | `strumSpread.maxVoices` down, `audio.masterGain` down |

---

## 18. One-page summary (if you only read one thing)

* **What:** strum the air with your right hand, hold `Em`/`C`/`G`/`D`/`Am`/`E` postures with your left, hear a real sampled acoustic guitar from the browser speakers, then learn actual strumming patterns against a metronome.
* **Stack:** Vite + React + TypeScript, `@mediapipe/tasks-vision@1.0.1` (Hand Landmarker in a Web Worker with the GPU delegate), `smplr@1.0.0` (GM guitar soundfonts), zustand, Tailwind, Vitest. 100% client-side, no backend, no video ever leaves the device.
* **The three facts that shape everything:** hand tracking is fast (12–17 ms) and not the bottleneck; camera latency (~60–120 ms end-to-end) means we must **fire on early velocity** and quantise rhythm mode; and a single camera **cannot see which string a finger presses**, so chord recognition ships as a ladder (L0 postures → L1 ghost fretboard → L2 learned shapes → L3 ML) rather than chasing an impossible promise.
* **The three design decisions that carry the project:** (1) the swappable `ChordInputAdapter` so recognition can improve without a rewrite; (2) the `MusicalIntent` seam plus **keyboard mode**, so the entire audio/UI/scoring stack is testable and buildable with no camera; (3) never putting per-frame landmarks into React state.
* **Plan:** M0 walking skeleton (2–3 d) → M1 gesture → sound (3–4 d) → M2 left-hand chords (3–4 d) → M3 calibration + play screen (3–4 d) → M4 rhythm mode (4–5 d) → M5 ship (~3.5–4.5 weeks total for v1).
* **The real make-or-break is not the CV — it is feel.** Per-user calibration, hysteresis, strum spread, and an honest timing-offset slider are what turn a demo into an instrument.

---

*End of plan. Nothing has been implemented yet — this document is the deliverable for this phase. Answer the D1–D8 decisions in §15 (or just say "go with your recommendations") and I'll start with M0: scaffold, camera, worker-based hand tracking, skeleton overlay, and the first sampled Em chord.*