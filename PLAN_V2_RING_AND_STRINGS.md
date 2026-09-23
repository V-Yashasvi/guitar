# GhostFret v2 — "Ring & Strings"
## Revised Technical Plan: On-Screen Chord Ring + 6-String Panel

| Field | Value |
|---|---|
| **Status** | Draft v1.0 — supersedes parts of `PROJECT_PLAN.md` (see §12.4 reuse map) |
| **Date** | 19 Sep 2026 |
| **Concept author** | Yashasvi |
| **What changed** | The on-screen UI becomes the *reference frame* for the hands, replacing the ambiguous "read chord shapes out of thin air" model |
| **Verdict** | ✅ **This is the better design. Build this one.** It removes the project's biggest technical risk (§2.1) |

---

## 0. TL;DR

Two panels on screen. **Left: a chord ring** — 7–12 segments around a dial, with major and minor as two lanes within each segment. **Right: six strings** — labelled horizontal lines you cross with your hand, one pluck per crossing, or a fast sweep for a full down/up stroke.

| The three things that make this better | Why |
|---|---|
| **The screen supplies the missing information** | The old plan's fatal flaw was that a webcam cannot tell *which string* a finger presses, making `Em` and `Am` nearly identical. Now the strings are *drawn on screen* and the hand's 2-D position *is* the answer. The whole Chord-Recognition-Ladder (L0→L3) is deleted. |
| **"Full stroke" and "individual string" become one mechanism** | A string crossing is a pluck. Sweep through 6 lines in 100 ms → that's a downstroke. Cross one line → that's a single pluck. Exactly how a real pick works — **no separate strum detector needed at all.** |
| **It works with a mouse, too** | Both panels consume a generic *pointer* (position + velocity + armed flag). Mouse, touch, pen and each tracked hand are interchangeable inputs. So the app is fully playable, testable in CI, and usable by people with no camera — before a single line of tracking code exists. |

**The one thing to be realistic about:** true note-for-note polyphonic tablature is **not** achievable with two pointing hands (§4). But three quarters of what people mean by "play tabs" *is* — see the feasibility tiers in §4, including an automatic arrangement-reduction feature that makes real Guitar Pro files playable.

---

## 1. The Concept, Restated Precisely

```
+-------------------------------------------------------------------------------+
|  [logo]  GhostFret        KEY: C v      BPM 80  >=====|  [play]  (set) (?)     |
+----------------------------------+--------------------------------------------+
|           CHORD RING             |                 STRINGS                    |
|   (12 segments x 2 lanes, or     |     6 lines, each pluckable independently    |
|    7 key-diatonic segments)      |     or swept as one full stroke              |
+----------------------------------+--------------------------------------------+
```

* **Left panel — the ring.** A dial. Angular position = which chord. Radial position inside a segment = major (outer lane) or minor (inner lane). Total coverage: 14–24 chords, i.e. everything a song needs.
* **Right panel — the strings.** Six horizontal lines. Your hand is a pick: **every line you cross is plucked, in the order you cross it.** Crossing all six quickly = a strum; crossing one = a single note.
* **Feedback.** The ring centre shows the selected chord, its real fingering, and its notes. Each string line shows its string name, the fret for the current chord, and the note it will sound. Every pluck flashes with a ripple; every stroke is drawn as a trail.

---

## 2. Assessment: What This Fixes, and What It Costs

### 2.1 The five wins

| # | Win | Detail |
|---|---|---|
| **W1** | **The unsolvable problem is now solved by design.** | `PROJECT_PLAN.md` §3.3 documented that Em (0-2-2-0-0-0) and Am (x-0-2-2-1-0) are nearly identical in a 2-D hand image, and proposed a 4-level ladder (postures → ghost fretboard → k-NN → ML) to work around it. **All of that is gone.** The hand's position over an explicitly drawn string panel is unambiguous. Accuracy goes from "70–95% with per-user training" to **~99% with no training at all**. |
| **W2** | **Musical capability goes way up.** | The old design could only do "one strum = one chord". Now: individual strings, arpeggios, fingerpicking patterns, bass-note + chord patterns, riffs, and strums — it becomes an actual instrument rather than a chord button. This directly enables the "play songs" goal. |
| **W3** | **~70% of the old plan is reusable unchanged.** | The audio engine, latency strategy, stabilisation principles, architecture, testing approach, privacy stance and onboarding philosophy all carry over (§12.4). |
| **W4** | **The camera becomes optional.** | Because the UI consumes generic pointers, the app is fully functional with mouse/touch. That means instant usability, no lighting problems, works on any device, testable in CI — and the webcam becomes an *upgrade* rather than a *requirement*. The single biggest de-risking move in the project. |
| **W5** | **Real strum physics come free.** | v1 had to fake a strum with a fixed 12 ms-per-string stagger (§4.4 of the old plan). Here each crossing is interpolated to its own timestamp, so a fast sweep has tight spacing and a slow sweep wide spacing — **real, emergent strum spread**, with no tuning constant. |

### 2.2 The four costs (be honest about these)

| # | Cost | Severity | Mitigation |
|---|---|---|---|
| **C1** | **It is no longer "air guitar" — it is a gesture-controlled instrument with a screen.** You lose some of the "I played a guitar out of nothing" magic. | Medium (product identity, not technical) | Offer both: a **"Free air"** mode (old concept, postures only, no on-screen panels) and **"Guided"** mode (this design). Ship Guided as the default *because it works*. |
| **C2** | **Gorilla arm.** Holding a hand at a precise screen location is more tiring than waving it; fatigue within minutes. | Medium-High | Few, large targets; dwell-based selection (no precision hold); generous margins; single-hand mode; mouse mode as the low-effort path; design lessons to be 1–2 minutes long. |
| **C3** | **The screen↔space mapping must be solved.** The camera sees a 3-D volume; the UI is a 2-D plane. Parallax, FOV and body drift corrupt the mapping. | Medium | Show the mapped hand position as a **ghost cursor**, so the user sees exactly where the system thinks they are (self-correcting, like a mirror); optional 4-corner reach calibration; depth gating so play happens on one calibrated plane (§5.3). |
| **C4** | **Accidental plucks while repositioning.** If crossing always plucks, simply moving your hand strums. | Medium | An **armed gate**: fist/pinch = disarmed, open hand = armed (validated by two prior-art tools, §3). Plus dead-zone margins around the panel and per-string refractory + hysteresis (§7.4). |

---

## 3. Prior Art That Validates This Exact Design

I checked whether this has been built. It has — three times, in three different ways. All three lessons are worth stealing.

| Product | Overlap with your idea | What to take from it |
|---|---|---|
| **Nimbus** (nimbuscv.com — $39.99, hand-tracked MIDI, VST3/AU/standalone) | **"Strings** — one hand picks and strums: *pinch like you're holding a pick and sweep across the strings*. The other shapes chords by signing 1–5, each mapped from a 12-chord library." And separately: **"Chord Player** — left hand picks root notes A–G **from a radial wheel**; right hand selects variations — maj, min, sus, dim, aug, 5ths, 6ths, 9ths." | **(a) Your ring is validated as a shipping interaction.** **(b) `A–G` alone needs a second axis for accidentals/variations** — Nimbus spends the *other hand* on variations, but we don't have that hand free, so we use radial lanes instead (§6.3). **(c) Pinch-as-pick is a proven pluck gate.** **(d)** Tracking costs **8–15% of one core** on a 2020 laptop, on a background thread — matching our worker design. |
| **Chordion** (Olympia Noise Co., iPad) | Left = chord **hexagons**; right = a keyboard for melodies. Its custom layout offers **"7 or 12 hexagons … and 1 or 2 chords in each hexagon"**, plus layouts generated **from a chosen key**. | **This is the exact answer to the `A–G` accidentals gap.** "12 hexagons" = chromatic coverage; "7 hexagons + 2 chords each" = the 7 diatonic chords of a key with a major/minor pair per slot. Also steal: the keyboard's **AUTO mode limited to the current chord's notes** ("so you never hit a wrong note"), **PLUCK vs SUSTAIN** envelopes, and its **arpeggiator rows = the chord's voicing notes low→high** (fingerpicking patterns over a held chord). |
| **"Air Harp"** (jasperbernaers.com/hand-tracking-instrument — free browser tool) | *"Vertical strings are drawn across the frame, one per note of your scale. Any extended fingertip that sweeps through a string plucks it… Each crossing plucks a note, and moving faster plays it louder. Close your hand into a fist to move back silently."* | **Validates crossing-based plucking + velocity mapping, and gives us the gate: `fist = silent`, open hand = playing.** Also confirms our latency budget (**"roughly 50 to 120 milliseconds on a typical laptop"**), warns that **Bluetooth headphones add 100–200 ms**, and supplies three onboarding rules: *light in front of you, not behind*; keep the whole hand inside the frame; pick a "safe scale" so no note sounds wrong. |

**What none of them has done:** a webcam instrument where *both* an on-screen chord dial **and** individually-pluckable string lines are driven simultaneously, with tablature practice layered on top. That is the gap you are filling — and it is a real gap, not a re-tread.

> **Also worth knowing:** the old plan's chord-shape route is a crowded, low-quality space (several MediaPipe chord-classifier projects, all with documented accuracy limits), whereas this design sits in a space with three *working* commercial products proving the interaction but none combining it with tab practice. Better neighbourhood.

---

## 4. Feasibility: What Is Actually Playable (Read This Before Promising "Tabs")

### 4.1 What the instrument can physically produce

The design gives you exactly this: **one chord selected at a time** (6 predetermined notes), plus **free choice of which of those 6 notes to pluck, in what order, and when.** That is the whole instrument.

So the playable set = *the 6 notes of the selected chord voicing*. This is genuinely a lot (strums, arpeggios, fingerpicking, bass-plus-chord, riffs within a shape), but it is a real boundary.

### 4.2 Why full tablature is out of reach (the honest reason)

A tablature bar like this needs **six independent `(string, fret)` decisions at once**:

```
e|--0-----0-----0---|
B|--1-----1-----1---|
G|--0-----0-----0---|
D|--2-----2-----2---|
A|--3-----3-----3---|
E|--x-----x-----x---|
```

Two hands in the air give you **two pointers = at most two independent continuous parameters at any instant.** You cannot place six fingers on six different frets with two hand positions. This is not an implementation limitation to be engineered away — it is a property of the input device. (This is exactly why Nimbus markets *chords + strings*, not tab playback, and why Chordion has a chord panel plus a melody keyboard.)

### 4.3 The three tiers of tablature — and what to promise

| Tier | What it is | Playable? | How |
|---|---|---|---|
| **T1 — Pattern tabs** | Arpeggios, fingerpicking patterns (P-i-m-a, Travis picking), strumming patterns, bass-note + chord patterns, over a chord progression | ✅ **Exactly, 100%** | Ring selects the chord; you pluck the required strings in the required order. This is the majority of beginner-guitar content. |
| **T2 — Single-note tabs** | Melodies, riffs, vocal lines, basslines — anything with **one note at a time** | ✅ **Exactly, via Lead mode** | Left hand sets the fret (0–12) on a vertical strip; right hand crosses the string → that exact note. One note at a time is exactly one pointer pair (§10). |
| **T3 — Full polyphonic tabs** | Chord-melody arrangements, two-handed tapping, classical guitar | ❌ **Not note-for-note** | Two legitimate paths, below. |

Tier 2 matters more than it looks: *"play the riff from this song"* and *"play this melody"* are among the most common beginner desires, and they are single-note by nature — so they are fully playable, exactly, with no simplification.

### 4.4 Two legitimate paths for Tier 3 (both are real products, not consolation prizes)

**(a) Automatic arrangement reduction — the flagship idea.**
Every printed beginner guitar book contains *simplified arrangements* rather than transcriptions; it's an accepted, well-loved form. We can automate it:

1. Load a real Guitar Pro file with alphaTab.
2. For each beat, choose from our chord library the chord whose voicing **best covers** that beat's notes (score = number of notes covered, minus fret-distance error, minus chord-change penalty).
3. Require the player to perform only the notes the chosen voicing covers, in tab order; **the app plays the rest as backing** through alphaTab's own synthesiser.
4. Show the original tab with the covered notes highlighted and the dropped notes dimmed, so the player can see exactly how the arrangement relates to the real thing — which is *educationally* better than a plain transcription.

Result: **"Play this real song with these 4 chords and this pattern"** — which is precisely what a guitar teacher gives a beginner on day one.

**(b) Play-along (karaoke) mode.**
alphaTab plays the full arrangement (its built-in SoundFont synth handles guitar, bass, drums); the player performs the chord changes and strumming/arpeggio pattern on top and is scored on *timing and pattern accuracy*, not note-for-note pitch. Much easier to build and surprisingly satisfying — this is what Rocksmith-style "rhythm" scoring does.

**Recommended sequence:** build T1 (patterns) first — it is the highest value per unit of work and needs no new library. Add alphaTab + arrangement reduction in a later milestone. Treat T3-exact as permanently out of scope, and say so in the marketing copy.

---

## 5. Interaction Model

### 5.1 The mental model: "the screen is a virtual touch surface"

Tell the user one sentence: **"Your hand is the pick. Bring it to the screen and play."**

The screen mirrors the camera view, so the user can *see* their hand aligned with the panels. This is the crucial ergonomic trick: **there is no abstract mapping to learn, because the user sees the correspondence directly** — exactly like a mirror. The webcam preview *is* the alignment reference, which means the first version needs **no calibration at all**.

Rendering layers, bottom to top:
1. Mirrored camera feed, darkened and desaturated (so the user looks good and the UI pops).
2. A faint hand skeleton + a bright **ghost cursor** at the *mapped* screen position — this teaches the mapping and exposes any offset or drift immediately.
3. The ring and string panels (crisp, high-contrast, canvas-drawn).
4. Feedback layer: pluck ripples, stroke trails, dwell progress arcs, the chord name.

### 5.2 The Pointer abstraction (the key architectural decision)

Every input device — mouse, touch, pen, or a tracked hand — is reduced to the same thing. **This is what makes the design buildable and testable.**

```ts
// domain/input/types.ts — one type for every input device
export type PointerSource = "mouse" | "touch" | "pen" | "hand-left" | "hand-right";

export interface Pointer {
  id: PointerSource;          // stable identity: "hand-left" persists across frames
  x: number;                  // normalized SCREEN space [0,1]; 0 = left edge
  y: number;                  // normalized screen space [0,1]; 0 = top
  vx: number; vy: number;     // screen units / second (One-Euro smoothed)
  z: number;                  // 0 = on the playing plane, +1 = far away (palm-size proxy)
  armed: boolean;             // gate: pinch / fist resolution (§5.3)
  confidence: number;         // 1.0 for mouse/touch; tracking confidence for hands
  tMono: number;              // performance.now() at sample time
  available: boolean;         // false when the hand is out of frame / lost
}

export interface InputAdapter {
  readonly id: PointerSource | "combined";
  start(): Promise<void>;
  stop(): void;
  onPointers(cb: (p: Pointer[], tMono: number) => void): () => void;
}
```

Implementations, in **build order**:

| Adapter | Produces | Build effort | Why it matters |
|---|---|---|---|
| `MousePointerAdapter` | 1 pointer from `pointermove` on the canvas; `armed` = button held (or always true) | **~30 lines** | Lets you build and tune **the entire ring, string panel, audio engine, scoring and UI on day one** — no camera, no lighting, no worker, no model download. Also the accessibility fallback. |
| `TouchPointerAdapter` | N pointers from `pointerdown/move/up` | ~40 lines | Two fingers = two hands; works on tablets; makes the app usable by anyone. |
| `HandPointerAdapter` | 1–2 pointers from MediaPipe landmarks (unchanged from v1 §3.1) | M2 work | The "wow" input. Purely additive — the panels never know the difference. |

Consequence: **if hand tracking fails, the product still ships.** That property makes this design dramatically less risky than v1, where tracking *was* the product.

### 5.3 Depth: the third dimension (use it, don't fight it)

Landmarks are normalized 2-D, so depth is the only remaining ambiguity. Two uses:

1. **Palm-size proxy for z.** `palmSize = dist(wrist, middleMCP)` in image space is inversely proportional to distance from the camera — a far more stable depth signal than the landmark `z` value. Define `z = normalize(palmSize)` against a calibrated min/max. Cheap and robust.
2. **Depth gating (the "playing plane").** Only register input when `z` is inside a calibrated band, e.g. `|z| < 0.35`. Outside the band the pointer is drawn dimmed and labelled *"move closer to play"*. This fixes the parallax problem (the mapping is only correct at one depth) **and** gives a natural "touch the screen" metaphor.
   - Use hysteresis on the band (arm at `0.30`, disarm at `0.40`) so it cannot flicker.

### 5.4 Arming gates — the fix for accidental plucks

Crossing a line always plucks, so we need a way to reposition silently. Validated options from prior art, in recommended order:

| Gate | Behaviour | Pros | Cons |
|---|---|---|---|
| **A — fist / pinch ("not holding the pick")** | Closed fist or pinch = disarmed: crossings ignored, hand moves freely. Open hand = armed. | Zero learning; matches "put the pick down"; validated by Air Harp (*fist = move back silently*) and Nimbus (*pinch like you're holding a pick*) | User must remember to open/close |
| **B — depth band** | Outside the `z` band = disarmed (§5.3) | Invisible; doubles as parallax protection | Arm/disarm can feel tiring; needs calibration |
| **C — dead-zone margins** | The panel has padding; everything outside it is silent, so reposition there | Free, always correct, no gesture to learn | Limits usable area |
| **D — always armed** | No gate; rely on debouncing alone | Simplest for experts | Accidental strums when moving |

**Recommendation: ship B + C by default, with A as a one-toggle option.** B + C require nothing from the user; add A in the first tuning pass, since the prior art suggests it is the most robust in practice. Expose all four under one "Sensitivity & control" panel — this is precisely the kind of decision that must be tunable per user rather than fixed in the abstract.

### 5.5 Selection costs: dwell vs immediacy

| Panel | Interaction | Stabilisation |
|---|---|---|
| **Ring (chord selection)** | Hover highlights a segment/lane instantly (visual only). **Dwell 130 ms** inside one lane commits it. A thin progress arc fills during the dwell so it reads as deliberate. | Dwell + boundary hysteresis: to leave a segment you must reach the *middle* of the neighbour, not just graze its edge. |
| **Strings (plucking)** | Crossing a line is instantaneous — **no dwell**. A pluck must feel immediate. | Per-string Schmitt trigger (dead band around each line) + refractory period + armed gate (§7.4). |

This asymmetry is deliberate: **selection is slow and deliberate; playing is fast and immediate.** Never make the user wait to make a sound.

---

## 6. The Chord Ring

### 6.1 One gap in the original idea: `A–G` is 14 chords, not "all chords"

Seven letters × (major | minor) = **14 chords**: C, Cm, D, Dm, E, Em, F, Fm, G, Gm, A, Am, B, Bm.

Those 14 are common, but they **cannot cover songs in many keys.** The moment F#m, Bb, Eb, C#m, G#m or Ab appear — and F#m alone shows up in a huge number of guitar songs (it is the ii chord in D major) — you are stuck. So the ring needs one more axis of coverage. There are three ways; pick one (I recommend the first).

### 6.2 Coverage modes

| Mode | Layout | Chords available | Best for |
|---|---|---|---|
| **① Key-relative (recommended default)** | Choose a **key** (C, G, D, A, E, F, Bb…). The 7 segments become that key's **7 diatonic chords**: e.g. in C → `C, Dm, Em, F, G, Am, B°`; in D → `D, Em, F#m, G, A, Bm, C#°`; in Bb → `Bb, Cm, Dm, Eb, F, Gm, A°`. | 7 per key × 2 lanes = **14 at a time**, and **every key is reachable** by changing the key | **Beginners.** Big targets, musically correct (any two chords in a key sound decent together), and it teaches keys and Roman numerals. This is exactly what Chordion does with its "7 hexagons, generated from a chosen key". |
| **② Chromatic 12** | 12 evenly-spaced segments, one per pitch class: `C, C#/Db, D, D#/Eb, E, F, F#/Gb, G, G#/Ab, A, A#/Bb, B` | **24 chords, all of them, always visible** | Power users who want any chord instantly without changing key. |
| **③ Key-relative + borrowed** | As ①, but each segment's inner lane is the *parallel* chord (Cmaj ↔ Cmin) rather than the diatonic pair | 14 per key including modal mixture | Intermediate players who want minor-vs-major swaps on the same root. |

**Recommendation:** implement ② as the primitive (the ring is just "N segments × 2 lanes, filled from a chord list"), then ship ① as the default preset and ② as a toggle. Same code, two configurations:

```ts
interface RingConfig {
  segmentCount: 7 | 12;
  // One chord per (segment, lane). lane 0 = outer, lane 1 = inner.
  slots: Array<[string, string]>;   // e.g. [["C","Cm"],["Dm","D"],...]
  ordering: "scale" | "chromatic" | "circleOfFifths";
}
```
Because the code is generic, adding orderings is free. **Circle of fifths** ordering is worth offering because it makes common progressions (I–IV–V, ii–V–I) land on *adjacent* segments — so the hand travels less during a song.

### 6.3 Major / minor: why the lanes must be radial

Your idea — "major higher, minor a little lower on the same segment" — is right, but "higher on the screen" breaks around a circle: at the **top** of the ring, up = outward; at the **bottom**, up = inward. So a screen-vertical offset would invert halfway around.

**Fix: make the two zones radial — concentric lanes within each segment.** Outer lane = **major**, inner lane = **minor**. This is rotation-invariant (works at every angle), it reads visually as "the same segment, two depths" — which is exactly your intent — and it maps to one clean rule the user learns in five seconds:

> **Same slice, further out = major. Closer in = minor.**

Draw each lane with its own label (`C` on the outer arc, `Cm` on the inner arc) so the rule is always visible rather than memorised.

### 6.4 Geometry & wireframe

**The ring, described as a cross-section** (the clearest way to show a radial lane model):

```
   One slice, cut along its radius:

   r = R_out   +--------------------------------------+
               |  OUTER LANE  ->  MAJOR  (e.g. "C")   |  ~70px thick
   r = R_mid   +--------------------------------------+
               |  INNER LANE  ->  MINOR  (e.g. "Cm")  |  ~60px thick
   r = R_in    +--------------------------------------+
               |  CENTRE HOLE ->  MUTE                |  chord readout lives here
               +--------------------------------------+

   ...and that pattern repeats around the whole circle, like pizza slices.
   Sliced clockwise from the top, in the key of C:

                              slice 0 (C)
                     slice 6              slice 1
                     (Bdim)                (Dm)
                          +---------------+
                          |               |
              slice 5     |   [   C   ]   |     slice 2
              (Am)        |  x-3-2-0-1-0  |     (Em)
                          |   C E G C E   |
                          |               |
                          +---------------+
                     slice 4              slice 3
                     (G)                  (F)

   angle  -> which slice      (theta / (2*PI/N))
   radius -> which lane       (r > R_mid ? MAJOR : MINOR)
   r < R_in -> MUTE           (a deliberate, discoverable "chug" state)
```

```
   The right-hand strings panel:

      e |-------------|-------------|-------------|    high E
      B |-------------|-------------|-------------|    |
      G |-------------|-------------|-------------|    | hand sweeps up/down
      D |-------------|-------------|-------------|    v crossing a line plucks it
      A |-------------|-------------|-------------|
      E |-------------|-------------|-------------|    low E
        ^ string name, fret for the current chord, note that will sound
```

Concrete geometry for a 1280×800 viewport:

| Parameter | Value | Note |
|---|---|---|
| Ring centre | `(0.26 W, 0.52 H)` | Left panel, slightly below centre so the arm rests comfortably |
| `R_out` | `0.34 × min(panelW, panelH)` | ~230 px on an 800 px-tall window; a lane is ~70 px thick |
| `R_mid` | `0.72 × R_out` | The major/minor split — the outer lane is slightly wider, as it is used most |
| `R_in` (hole) | `0.44 × R_out` | Holds the chord readout: name, fingering, note names |
| Segment arc | `360° / N` | 51° for 7 segments (**~205 px** of arc — a huge target); 30° for 12 (**~120 px**) |
| Dead zone | 24 px outside `R_out`, 12 px inside `R_in` | Prevents edge chatter |

**Both ring sizes give comfortably large targets.** At 7 segments a slice is roughly a playing card at arm's length; even 12 segments beat a typical mobile button. Pointing accuracy will *not* be the limiting factor — jitter and arm fatigue will be, which is why dwell + hysteresis matter more than target size.

### 6.5 Selection algorithm

```ts
// Pure function — no DOM. Unit-testable with plain numbers.
function ringHit(p: Pointer, g: RingGeometry, cfg: RingConfig): RingSlot | "mute" | null {
  const dx = p.x - g.cx, dy = p.y - g.cy;
  const r = Math.hypot(dx, dy);

  if (r < g.rIn) return "mute";                 // centre hole = muted chug
  if (r < g.rIn + g.innerDead || r > g.rOut + g.outerDead) return null;  // dead zones / outside

  let a = Math.atan2(dy, dx) - g.rotation;      // radians
  a = ((a % TAU) + TAU) % TAU;                  // 0..2PI
  const seg = Math.floor(a / (TAU / cfg.segmentCount));
  const lane = r > g.rMid ? 0 : 1;              // 0 = outer (major), 1 = inner (minor)
  const chordId = cfg.slots[seg][lane];

  return { seg, lane, chordId, insideRadius: r, angle: a };
}
```

Stabilisation (reusing `stabilizeChord` from `PROJECT_PLAN.md` §3.4 — same function, new inputs):

| Rule | Value | Purpose |
|---|---|---|
| Hover preview | immediate | Visual only — segments brighten under the pointer. Feels alive. |
| Commit dwell | **130 ms** in the same `(seg, lane)` | Kills accidental changes while sweeping past |
| Boundary hysteresis | must travel 60% into the neighbour's arc to leave | Prevents flicker at segment edges |
| Tracking grace | **400 ms** — if the pointer is lost, keep the current chord | The single most important stability rule (unchanged from v1) |
| Mute zone | `r < R_in` | Deliberate "no chord" — palm-muted strums, and a safe place to park |

**Centre hole content** (this is where real learning happens): the committed chord's name in large type, its **fingering diagram** (e.g. `x-3-2-0-1-0`), the finger numbers, and the note names per string. The user is therefore *seeing the real guitar shape* on every chord change, even though they are not physically fingering it — the app still teaches guitar.

---

## 7. The Six-String Panel

### 7.1 Layout and the string-order question

Six **horizontal** lines, stacked, spanning the right panel. Horizontal (not vertical) because you asked for **up/down strokes** — and a vertical sweep across stacked lines crosses them in sequence, which *is* a strum. (A vertical-string layout, as in "Air Harp", requires sideways sweeps instead. Wrong fit for your goal.)

Each line carries four pieces of information, which is what turns this from a toy into a teaching tool:

| Shown | Example | Why |
|---|---|---|
| String name | `A` | Removes all ambiguity about which line is which |
| Fret for the current chord | `3` | **Teaches the real guitar shape** — the panel doubles as a chord diagram |
| The note that will sound | `C3` | Ear training: you see what you're about to hear |
| Live state | glow / ripple / dim | Instant feedback; also proves the tracker sees you |

**⚠️ One decision to make (D-V2-1): string order vs. tablature convention.**

| Option | Layout | Consequence |
|---|---|---|
| **(a) Player's view — low E at the TOP** *(recommended)* | `E A D G B e` top→bottom | Moving your hand **down** = a real **downstroke** (low E → high E). Physically correct and intuitive, and it matches how you see a real guitar when holding it. |
| **(b) Tablature order — low E at the BOTTOM** | `e B G D A E` top→bottom | Matches standard tab and alphaTab's `Note.string` convention (documented as *"1 is the lowest string… and the bottom line on the tablature"*). But a **downward hand sweep becomes an upstroke**, which is confusing for strumming. |

**Recommendation:** default to **(a)**, because "move your hand down to do a downstroke" is the single most important physical intuition — and therefore make the **tab renderer** optionally mirror too, or (better) render tabs in tab order but with the **playhead highlighting the strings to pluck**, so the mapping is taught visually rather than assumed. Every string is labelled either way, so nothing is ambiguous; only the direction convention flips. Make it a setting and user-test it in the first week — it is a 5-minute change with an outsized effect on how "right" the instrument feels.

### 7.2 The pluck model: **crossing = pluck** (no separate strum detector)

Your instinct that this should support both individual strings and full strokes is exactly right, and the elegant part is that **both emerge from one mechanism**:

> The pointer is a pick. **Every string line it crosses is plucked, at the moment of crossing, with the speed of that crossing.** The *number* of strings in a stroke is emergent.

| User action | What the system sees | Result |
|---|---|---|
| Move down through lines E, A, D | 3 crossings, in order, ~60 ms apart | A partial downstrum of 3 strings |
| Fast sweep down through all 6 | 6 crossings in ~90 ms | **A full downstroke** |
| Sweep back up | 6 crossings in reverse order | **A full upstroke** |
| Descend onto one line and stop | 1 crossing | **A single pluck** of that string |
| Oscillate across one line | N crossings of one line | Repeated plucks of that string (like picking fast) |
| Move in the gaps between lines | 0 crossings | Silence — no accidental plucks |

This is precisely how a real pick behaves, so it needs **no explanation to the user** and **no separate strumming state machine, no fixed spread constant, and no per-string timing heuristics**. It also means the arm's fatigue problem is partly self-solving: single-string playing barely moves the arm.

### 7.3 Crossing detection — the algorithm that makes this work

**The problem:** at 30 fps, a 90 ms sweep across the whole panel yields only **~3 pointer samples**. If you detected plucks by "which string zone is the pointer in right now", you would miss half the strings and every note's timing would snap to frame boundaries — the strum would sound broken and clumped. This is the failure mode that kills naive implementations.

**The fix: continuous collision detection between frames.** Treat consecutive samples as a **line segment**, and test that segment against every string line. A segment that crosses four lines produces four plucks *in one frame*, each with an interpolated timestamp. This is standard practice in games and physics engines, and it is exactly what this panel needs.

```ts
// domain/input/stringPanel.ts — pure, no DOM. Unit-testable.
const DEAD_BAND = 0.004;      // ±3px on an 800px window: kills jitter chatter
const REFRACTORY_MS = 55;     // min gap between plucks of the same string

interface StringState {
  side: -1 | 1;               // last confirmed side of the line (Schmitt state)
  lastOutsideY: number;       // last sample outside the dead band
  lastOutsideT: number;       // ...and its timestamp
  lastPluckT: number;         // for the refractory period
}

/**
 * Called once per (pointer sample, string). Returns a pluck if the pointer
 * crossed that string's line since the previous sample.
 */
function updateString(
  st: StringState,
  yLine: number,              // this string's y position (normalized screen space)
  y: number,                  // current pointer y
  t: number,                  // current time (performance.now(), ms)
  armed: boolean,             // gate from §5.4
  stringIndex: number,
): PluckEvent | null {
  const d = y - yLine;
  if (Math.abs(d) <= DEAD_BAND) return null;          // inside the dead band: undecided

  const side: -1 | 1 = d > 0 ? 1 : -1;

  if (side === st.side) {                             // still on the same side
    st.lastOutsideY = y; st.lastOutsideT = t;
    return null;
  }

  // The pointer has emerged on the far side -> a crossing happened.
  if (!armed || t - st.lastPluckT < REFRACTORY_MS) {  // gated or debounced
    st.side = side; st.lastOutsideY = y; st.lastOutsideT = t;
    return null;
  }

  // Interpolate WHEN the crossing happened, between the last known outside
  // sample and the current one. No interpolation => timing clumps to frames.
  const y0 = st.lastOutsideY, t0 = st.lastOutsideT;
  const a = Math.abs(y0 - yLine), b = Math.abs(y - yLine);
  const frac = a / ((a + b) || 1);                    // 0..1
  const tCross = t0 + (t - t0) * frac;
  const speed = (a + b) / Math.max(t - t0, 1);        // normalized units per ms

  st.side = side; st.lastOutsideY = y; st.lastOutsideT = t; st.lastPluckT = t;

  return {
    stringIndex,
    tCross,                                           // sub-frame accurate
    speed,                                            // -> MIDI velocity
    crossingDirection: side === 1 ? "down" : "up",    // pointer's travel direction
  };
}
```

**What interpolation buys you (three separate wins):**

| Win | Without interpolation | With interpolation |
|---|---|---|
| **Completeness** | Fast sweeps lose strings (6-string strum plays 3 notes) | **All crossed strings fire**, always |
| **Tuning** | Note times snap to 33 ms frame boundaries → clumped, robotic chords | **Sub-frame times** → smooth, physically truthful strum spread |
| **Rhythm scoring** | Timing error up to ±33 ms per note | Error ~±5 ms, bounded by hand-path linearity |

**Why per-string refractory (55 ms) and not a global one:** you must be able to pluck the same string ~18 times/second, but you must *not* be able to trigger the same string twice from one jittery crossing. A per-string refractory with an across-all-strings exception is exactly right — the sweep still passes through all six because each has its own timer.

**Known limit, and how to handle it honestly:** if the hand **reverses direction between two samples** (a tiny flick inside one 33 ms window), the straight-line segment misses the excursion. Mitigations: (1) request `frameRate: { ideal: 60, max: 60 }` where the camera supports it — halving the window; (2) accept it, because a reversal that fast is not a musical gesture anyone intends; (3) the One-Euro filter must be tuned so it does not itself create synthetic reversals.

### 7.4 Stroke grouping: from plucks to *strokes*

The panels emit individual `PluckEvent`s. Rhythm scoring, chord detection and the visual trail think in **strokes**, so group plucks that belong together:

```ts
interface Stroke {
  startT: number;
  endT: number;
  direction: "down" | "up";   // from the ordering of string indices, not raw motion
  plucks: PluckEvent[];
  stringSpan: number;         // how many strings were crossed (1 = single pluck)
  peakSpeed: number;          // -> stroke loudness
}

// Grouping rule: plucks within STROKE_WINDOW_MS (default 140 ms) whose string
// indices are monotonically increasing = one downstroke; decreasing = one upstroke.
```

Design notes:
* **Direction comes from string order, not hand direction** — this makes the semantics independent of the D-V2-1 layout choice (§7.1) and robust if the user's sweep is slightly diagonal.
* `stringSpan === 1` → it was a **single-string pluck**, not a strum. This distinction is what lets one panel serve both purposes and lets scoring judge "you played one note instead of a chord".
* A stroke's **loudness** = `peakSpeed` across its plucks (a fast sweep is loud), mapped through the same velocity curve as v1 (§3.2): `velocity = clamp(40 + 87 × (speed − floor) / (calibratedPeak − floor), 40, 127)`.
* Because each pluck already carries its own `speed`, an *uneven* sweep naturally produces an uneven, human-sounding strum — a real expressive detail you get for free.

### 7.5 Anti-accident summary (all four mechanisms, in one place)

| Mechanism | Setting | Stops |
|---|---|---|
| Dead band (Schmitt) | ±0.004 normalized (~3 px) | Jitter around a line causing repeated plucks |
| Per-string refractory | 55 ms | Double-triggers from one crossing |
| Stroke window | 140 ms | One physical sweep registering as two strokes |
| Arming gate + dead zones | §5.4 | Plucks while repositioning the hand |

### 7.6 Visual feedback per string (this is where trust comes from)

Each line has five states, and the transitions between them must be visible within one frame:

| State | Visual |
|---|---|
| Idle | Dim line, string name + fret + note in muted text |
| Hovered (pointer near, not crossed) | Line brightens, slight thickness increase |
| Just plucked | **Ripple** expanding from the crossing point + the note name flashes + the line pulses |
| Ringing | A brief glow that decays over ~600 ms (matches the note's audible decay) |
| Muted (no chord / mute zone) | Line turns grey-dashed; a pluck produces the dead "chunk" sound |

Plus a **stroke trail**: the last ~6 strokes drawn as arrows on the panel edge (`↓ ↓ ↑ ↓↑↓`), which makes both detection and *direction* observable. In v1 this was the single most valuable debug-and-delight feature; here it doubles as strumming-pattern teaching.

---

## 8. Audio Changes vs. v1 (small)

Everything in `PROJECT_PLAN.md` §4 still applies — `smplr` soundfonts, one `AudioContext`, the compressor/limiter chain, reverb, and the "never put per-frame data in React state" rule. Only three things change:

**8.1 Per-note plucks instead of one chord trigger.** Trivial with smplr: `inst.start({ note: midi, velocity, time })`. Derive the MIDI note per string from the chord voicing:

```ts
const OPEN_STRING_MIDI = [40, 45, 50, 55, 59, 64]; // E2 A2 D3 G3 B3 E4, low E first
const midiFor = (shape: ChordShape, stringIndex: number) =>
  OPEN_STRING_MIDI[stringIndex] + fretOf(shape, stringIndex);
```

**8.2 The scheduling offset — a subtle but critical detail.** Interpolated crossing times are *in the past* by the time we process them (frame interval + pipeline latency). Scheduling in the past makes the browser play everything instantly, which would collapse the strum spread into a single clump. So shift the whole stroke into the future while **preserving its internal intervals exactly**:

```ts
// engine/timing.ts keeps ctx.currentTime in sync with performance.now():
//   ctxSecPerfMs = ctx.currentTime - performance.now() / 1000   (refreshed periodically)

function scheduleStroke(inst: Smplr, plucks: PluckEvent[], ctx: AudioContext, tNowPerf: number) {
  const LOOKAHEAD = 0.020;                                   // 20 ms, per v1 §4.5
  const oldest = Math.min(...plucks.map(p => p.tCross));
  const offsetMs = (ctx.currentTime + LOOKAHEAD) * 1000 - oldest;   // >= LOOKAHEAD
  // ^ one shift for the whole stroke: relative timing (the strum's feel) is untouched.
  for (const p of plucks) {
    inst.start({
      note: midiOf(p),
      velocity: p.velocity,
      time: (p.tCross + offsetMs) / 1000,                    // absolute ctx time
      duration: null,
    });
  }
}
```

**8.3 No synthetic strum spread needed.** v1 required a hand-tuned `STRUM_SPREAD_MS = 12` to fake a guitar strum. That constant is now **deleted** — the spread is the real, measured, interpolated crossing spacing (§2.1 W5). Keep only the small detune jitter (±3 cents) so repeated strums do not sound robotic.

**8.4 Muted strums.** In the mute zone (§6.5) or with no chord selected, plucks produce a short, dead percussive sound (short envelope + `ampRelease ≈ 0.05`, or the `electric_guitar_muted` soundfont). This is a genuine rhythm-practice tool, not a fallback.

---

## 9. Tablature Integration

### 9.1 The verified path: alphaTab

`@coderline/alphatab@1.8.4` (MPL-2.0) does the hard part already. I inspected its type definitions to confirm exactly what we can rely on:

| Capability | Verified detail |
|---|---|
| **File formats** | Guitar Pro 3–8, MusicXML, Capella, and its own `alphaTex` text format — so users can bring **real songs**, and we can also ship our own content cheaply |
| **Rendering** | Guitar tablature, standard notation, drum tabs, numbered notation, slash notation; horizontal or vertical layout; zoom; responsive |
| **Loading API** | `ScoreLoader.loadScoreFromBytes(data: Uint8Array, settings?)` and `loadScoreAsync(path, …)` |
| **Rendering API** | `new alphaTab.AlphaTabApi(element, settings)` with `render()`, `tex(...)` |
| **Playback** | `playPause()`, plus events `playerReady`, `playerStateChanged`, `playerPositionChanged`, `playerFinished`, and `beatMouseDown`; `tickPosition` / `timePosition` expose the playhead |
| **Score model** | `Score → Track → Staff → Bar → Voice → Beat(notes: Note[]) → Note` |
| **Per-note data** | `Note.string` (documented: *"1 is the lowest string on the guitar and the bottom line on the tablature"*), `Note.fret`, `Note.realValue` (MIDI key), `Note.isStringed` — **everything needed to score a player against a real tab** |
| **Backing audio** | Built-in synthesiser (SoundFont2/3), tempo control, looping, transposing, per-track volume/pan |

**Division of labour, and why it matters:**

| Concern | Owner |
|---|---|
| Reading & rendering the tab, and synchronising a playhead | **alphaTab** |
| Backing tracks (bass, drums, any notes we are *not* asking the player to perform) | **alphaTab's synth** |
| The player's own instrument sound (the 6 strings, per-string velocity and timing) | **our `smplr` engine** |

Keeping the player's sound in *our* engine is deliberate: our scoring needs the exact `(string, fret, time)` of every pluck, and mixing the two synths keeps the player's signal separable, scorable, and independently mixed.

### 9.2 Practice modes (build in this order)

| Mode | Behaviour | Difficulty to build | Value |
|---|---|---|---|
| **1. Follow** | A playhead scrolls at tempo; you play along. Scoring happens after. | Low | Feels like playing a song instantly |
| **2. Wait-for-me** ⭐ | The playhead **waits** at each event until you play it correctly, then advances. Optionally with a count-in and a tempo ramp. | **Low-Medium** | **The single best learning mechanic available**, and it is forgiving of latency (no timing pressure while you hunt for the right string). This is what Synthesia made famous. |
| **3. Loop & ramp** | Loop one bar; after N clean passes, +5 BPM. | Low (reuses v1 §3.5) | Builds speed |
| **4. Rhythm score** | Real-time; scored on timing + direction + pattern adherence, not exact pitch | Medium (reuses v1 scoring) | Satisfying, game-like |
| **5. Note score** | Real-time; scored on exact `(string, fret)` correctness | Medium | For Tier 2 lead playing |

**Recommendation:** ship **Follow + Wait-for-me** first. Wait-for-me is the highest-value per hour of work in the entire tablature feature, because it removes the timing pressure that makes beginners fail — and our 60–120 ms latency, which is the enemy of modes 4/5, simply does not matter in wait mode.

### 9.3 What we ask the player to perform (the arrangement layer)

This is where §4's honesty gets implemented. Given a tab and a playable instrument, the system decides *what the player is responsible for* and *what the app plays for them*:

```ts
interface PracticeScript {
  sections: Array<{
    barIndex: number;
    chordId: string;                    // from the ring library
    events: Array<{
      tTicks: number;
      require: PluckRequirement[];      // what the PLAYER must do
      autoPlay: NoteRef[];              // what the APP plays (backing)
    }>;
  }>;
}
interface PluckRequirement { stringIndex: number; fret: number; direction?: "down" | "up"; }
```

Rules for generating it from a real tab:

1. **Group** each beat's notes by string and pick the chord from the ring library whose voicing covers the most of them (tie-break: fewest fret errors, then closest to the previously selected chord, to minimise hand travel).
2. **Require** the covered notes; **auto-play** the rest. Show covered notes highlighted and dropped notes dimmed in the rendered tab, so the player sees exactly what was simplified — this teaches, rather than hides, the arrangement.
3. **Never require more than the instrument can do**: if a beat needs 4 simultaneous notes at different frets, the player plays the chord and the app plays the melody (or vice-versa, if the melody is single-note and therefore Tier 2/Lead-mode playable).
4. **Expose the reduction level** as a user setting: "Easy (chords only) / Medium (chords + bass note) / Hard (all playable notes)". One dial from beginner to intermediate, on the same song file.

That last point is the product's real promise: **the same real song, playable at three levels, using the same 7-chord ring.** No printed book does that.

---

## 10. Lead Mode — Playing Real Single-Note Tablature

Tier 2 from §4.3. A separate mode with a different left panel:

```
+----------------------------------+------------------------------------------+
|  LEAD MODE                       |               STRINGS                    |
|                                  |                                          |
|   FRET  (0 - 12)                 |   e |----|----|----|----|----|----|      |
|   +---+                          |   B |----|----|----|----|----|----|      |
|   | 0 |  <- open strings         |   G |----|----|----|----|----|----|      |
|   | 1 |                          |   D |----|----|----|----|----|----|      |
|   | 2 |                          |   A |----|----|----|----|----|----|      |
|   | 3 |  <- current fret          |   E |----|----|----|----|----|----|      |
|   | 4 |     highlighted           |                                          |
|   |...|                          |  crossing a string plays:                 |
|   | 12|                          |     OPEN_STRING_MIDI[string] + fret       |
|   +---+                          |                                          |
|                                  |  a melody = one string at a time         |
|   shows the note for each string |                                          |
|   at the selected fret           |                                          |
+----------------------------------+------------------------------------------+
```

* **Left hand** points at a fret on a vertical ladder (13 large targets, dwell 130 ms to commit — the same dwell machinery as the ring).
* **Right hand** crosses a string → **one note**: `openStringMidi[stringIndex] + fret`.
* **Why this works:** a melody is *one note at a time*, so one pointer pair provides exactly enough degrees of freedom. This is not a compromise — it is the correct model.
* **Bonus affordances:** the panel shows what note each string *would* make at the selected fret, so the user learns the fretboard. Selecting a fret and sweeping all six strings gives a **barre chord at that fret** — a free bonus that teaches movable shapes.
* **Switching modes:** `Tab` key, an explicit toggle in the top bar, or a deliberate gesture (left hand held out of the ring zone for >600 ms). Keep it explicit — modes that switch by accident are infuriating.

**Content this unlocks immediately:** every riff, hook, bassline and vocal line in the tab libraries, played exactly, with real string/fret fidelity.

---

## 11. Screens & First-Run Flow

### 11.1 Screen inventory

| # | Screen | Notes | Priority |
|---|---|---|---|
| 1 | **Landing** | One sentence, one 5-second looping demo, one Start button | P0 |
| 2 | **Camera permission** | Explain before the OS prompt; "nothing leaves your device" | P0 |
| 3 | **Audio unlock / "tuning up"** | `ctx.resume()` + soundfont load progress | P0 |
| 4 | **Mode picker** | Guided (ring + strings) · Lead · Free air · Mouse | P0 |
| 5 | **Play screen** | The instrument (below) | P0 |
| 6 | **Pattern practice** | Metronome + strumming/arpeggio patterns + accuracy | P1 |
| 7 | **Song / tab view** | alphaTab render + playhead + wait-for-me | P1 |
| 8 | **Settings** | Key, ring layout (7/12), string order, gates, sensitivity, timing offset, tone, volume | P0 |
| 9 | **Help / chord reference** | One keypress away, always | P0 |
| 10 | **Debug overlay** | Ghost cursor, hit zones, raw signals, FPS, latency — behind `?debug=1` | P0 (dev) |

### 11.2 Play screen layout

```
+-------------------------------------------------------------------------------+
| [logo] GhostFret  MODE: Guided v  KEY: C v  BPM 80 >==|  [play]  (set)  (?)   |
+---------------------------------+---------------------------------------------+
|                                 |   STRINGS          e  |--0--0--0--0--|      |
|  CHORD RING (key of C)          |                    B  |--1--1--1--1--|      |
|                                 |                    G  |--0--0--0--0--|      |
|         C          Dm           |                    D  |--2--2--2--2--|      |
|    Bdim      +--------+   Em    |                    A  |--3--3--3--3--|      |
|              |   C    |         |                    E  |--x--x--x--x--|      |
|    Am        | x32010 |   F     |                                            |
|              | C E G  |         |   STROKES  v v ^ v^v          (last 6)     |
|         G          Dm           |   PLUCKED  A3 - 3rd fret - vel 92          |
|                                 |                                            |
+---------------------------------+---------------------------------------------+
|  GHOST CURSORS: (o) left hand   (o) right hand   | fps 30  infer 11ms  lat 74ms|
+-------------------------------------------------------------------------------+
```

The **ghost cursors are not optional** — they are the user's only way to see the camera→screen mapping, and the first thing to check when something "doesn't work".

### 11.3 First-run flow (the 60-second promise still holds)

| Step | What the user does | Target |
|---|---|---|
| 1 | Landing → Start | 5 s |
| 2 | Camera permission (with explanation first) | 10 s |
| 3 | "Enable sound" → soundfont loads ("tuning up…") | 5–15 s |
| 4 | **Mouse warm-up:** *"Sweep your cursor across the strings."* They hear a strum. | **15 s** |
| 5 | *"Now point at G on the ring, then sweep again."* They change chord and strum. | 30 s |
| 6 | Camera switches on: *"Now do the same with your hand."* Ghost cursors appear. | 30 s |
| 7 | Gate explained in one line: *"Close your fist to move without playing."* | 15 s |
| 8 | Optional: pick a key and try the 4-chord progression loop | 60 s |

**Step 4 is the trick.** By proving the instrument works *with a mouse* before hand tracking is involved, the user learns the instrument without also fighting the tracking. Any failure after that point is unambiguously a camera issue — which cuts support burden dramatically and makes onboarding far less scary. This is the same "keyboard mode" idea from v1 §4.5, now promoted to the front of the funnel where it does the most good.

---

## 12. Architecture

### 12.1 Layering (unchanged from v1 §7.1, one addition)

```
   ui/ --------+                 The new input layer is just another
   audio/ -----+                 ADAPTER feeding `Pointer[]` in:
   vision/ ---------> engine/ ---------> domain/
   input/ -----+      (orchestration)     (pure logic)          <- NEW layer
   app/ -------+
```

`input/` produces pointers; `domain/` consumes them and knows nothing about cameras or mice. Everything in v1 §7.1 about pure domain logic and inward-only dependencies still holds, and the payoff is now even larger: **the entire instrument is unit-testable with synthetic pointer streams.**

### 12.2 Folder structure (delta from v1 §7.2)

```
src/
├─ input/                          # NEW — the pointer abstraction
│  ├─ types.ts                     # Pointer, InputAdapter
│  ├─ MousePointerAdapter.ts
│  ├─ TouchPointerAdapter.ts
│  ├─ HandPointerAdapter.ts        # wraps the MediaPipe worker (from v1 vision/)
│  ├─ handToScreen.ts              # image-space -> screen-space mapping + calibration
│  ├─ arming.ts                    # fist/pinch gate resolution
│  └─ combinePointers.ts
├─ domain/
│  ├─ panels/                      # NEW — pure panel logic
│  │  ├─ ringGeometry.ts           # geometry maths (§6.4)
│  │  ├─ ringHit.ts                # pointer -> (segment, lane) (§6.5)
│  │  ├─ ringConfig.ts             # 7/12 segment presets, key -> diatonic chords
│  │  ├─ stringPanel.ts            # crossing detector (§7.3)
│  │  ├─ strokeGrouper.ts          # plucks -> strokes (§7.4)
│  │  └─ leadFretPanel.ts          # §10
│  ├─ chords/                      # v1 — chord library, voicings, keys, diatonic sets
│  ├─ rhythm/                      # v1 — metronome, patterns, scoring (+ stroke input)
│  └─ tab/                         # NEW — practice scripts, arrangement reduction (§9.3)
├─ engine/
│  ├─ PointerHub.ts                # replaces v1 FrameHub (pointers, preallocated)
│  ├─ Instrument.ts                # ring + strings orchestration
│  ├─ AudioEngine.ts               # v1 + per-note plucks + scheduleStroke (§8.2)
│  └─ timing.ts                    # perf-clock <-> audio-clock mapping
├─ ui/
│  ├─ panels/RingPanel.tsx         # canvas
│  ├─ panels/StringPanel.tsx       # canvas
│  ├─ panels/LeadPanel.tsx
│  ├─ tab/TabView.tsx              # alphaTab host + playhead overlay
│  └─ dev/DebugOverlay.tsx         # ghost cursors, hit zones, raw signals
└─ store/useAppStore.ts
```

### 12.3 The one architectural risk to avoid

**Do not let the panels read pixels, DOM events, or camera state.** They must be pure functions of `(Pointer[], state)` → `(events, draw commands)`. If you ever find yourself writing `if (isHandMode)` inside a panel, the abstraction has been broken and the mouse-first build strategy — your biggest de-risking asset — will quietly rot.

### 12.4 Reuse map from `PROJECT_PLAN.md` (v1)

| v1 section | Status |
|---|---|
| §2.2 Latency budget | ✅ **Keep as-is** (independently confirmed by prior art at 50–120 ms) |
| §2.3 Threading (worker + GPU delegate) | ✅ **Keep as-is** |
| §3.1 Hand tracking setup, landmark indices | ✅ **Keep as-is** (verified APIs and the handedness gotcha still apply) |
| §3.2 Strum detection FSM | ❌ **Deleted** — replaced by crossing detection (§7.3 of this doc). No calibration-for-velocity needed either; crossing speed gives it directly. |
| §3.3 Chord recognition ladder (L0–L3) | ❌ **Deleted entirely** — this was the hard, risky part; the ring removes the need for it |
| §3.4 Stabilisation | ✅ **Keep** — same functions, new inputs (ring dwell, stroke grouping) |
| §3.5 Rhythm mode & quantisation | ✅ **Keep** — scoring now consumes *strokes* instead of strums |
| §3.6 Chord voicing data | ✅ **Keep** — and it becomes more central: it now also drives the fret/note labels on the string panel and the diatonic ring presets |
| §4 Audio engine | ✅ **Keep**, with the four small changes in §8 of this doc |
| §5 UI design principles, design system | ✅ **Keep** the principles, tokens and accessibility rules; §11 replaces the layout |
| §6 Tech stack | ✅ **Keep**, plus `@coderline/alphatab` (later milestone) |
| §7 Architecture & types | ✅ **Keep**, plus the `input/` layer (§12.2) |
| §8 Milestones | ♻️ **Replaced** (§13 below) — the mouse-first ordering changes everything |
| §9 Testing strategy | ✅ **Keep**, and it gets *easier*: pointer streams are trivially synthesised, so ring hits and crossing detection are fully unit-testable |
| §10 Risks | ♻️ **Partly replaced** (§14 below) |
| §11 Privacy, §12 Setup, §16/§17 appendices | ✅ **Keep** |

Net effect: **the risky, uncertain 30% of v1 (chord recognition + strum feel tuning) is deleted, and the solid 70% (audio, architecture, testing, tracking plumbing) is retained.**

---

## 13. Build Plan (v2)

Sequencing principle: **build the instrument before the input device.** Because panels consume generic pointers, the whole thing works with a mouse first — so you can hear, tune and validate the instrument in *days*, and the hand tracking becomes an additive upgrade rather than a prerequisite.

### M0 — Playable instrument with a mouse (1–2 days)
* Scaffold (Vite + React + TS + Tailwind + Vitest), `Pointer` types, `MousePointerAdapter`.
* `stringPanel.ts` crossing detector (§7.3) **with unit tests first** — this is the core algorithm.
* `AudioEngine` on `smplr` (`acoustic_guitar_steel`), per-note plucks, `scheduleStroke` (§8.2), limiter.
* Minimal string panel as a canvas with the six lines and a stroke trail.

**Exit criteria:** sweeping your mouse down the strings produces a convincing, correctly-spaced, velocity-sensitive strum. Sweeping up reverses the note order. A slow descent onto one line plays one note. Unit tests cover: fast sweep (all six notes, correct order, monotonic timestamps), single crossing, jitter at a line (one pluck, not five), and gate-disarmed crossings (silence).

### M1 — The chord ring (2–3 days)
* `chordData`, `voicing.ts`, key → diatonic chord sets (`ringConfig.ts`), 7- and 12-segment layouts.
* `ringGeometry.ts` + `ringHit.ts` + dwell/boundary hysteresis (§6.5).
* Ring rendering: slices, two radial lanes, labels, hover highlight, dwell progress arc, centre readout with fingering diagram and note names.
* String lines now show the fret and note name for the current chord.
* Circle-of-fifths and scale orderings; key selector; mute zone.

**Exit criteria:** changing chords with the mouse is instant and never wrong; the fret/note labels update correctly for every chord; you can play a I–V–vi–IV progression and it *sounds* like music.

### M2 — Pattern practice (2–3 days)
* Metronome (Web Audio click), BPM + tap tempo, count-in.
* `patterns.ts`: strumming patterns (`D---D---`, `D-DU-UDU`) **and** arpeggio/fingerpicking patterns over a held chord (straight from Chordion's validated model).
* `strokeGrouper` + scoring (right stroke, wrong direction, extra, missed) + the bottom pattern bar + loop & tempo ramp.

**Exit criteria:** you can play a strumming pattern in time and be scored on it — still with no camera. This is the milestone where it stops being a tech demo and becomes a practice tool.

**Status (play-test):** built — transport (metronome, BPM ±/tap, count-in), 5 strum patterns, 4-verdict scoring, loop, live accuracy. Arpeggio/fingerpicking patterns deferred (type is ready for them).

### M3 — Hand tracking (3–4 days)
* `HandPointerAdapter`: the MediaPipe worker from v1 §2.3 (unchanged), landmark → pointer, One-Euro smoothing on screen coordinates.
* `handToScreen.ts`: mapping + the optional 4-corner reach calibration; z from the palm-size proxy; the playing-plane depth band.
* `arming.ts`: fist/pinch gate; `combinePointers`.
* Ghost cursors, hit-zone debug view, single-hand mode (one hand controls whichever panel it is in).
* Latency HUD (inference ms, pipeline ms, `baseLatency`, measured motion→sound).

**Exit criteria:** ≥ 95% of intended plucks register; false plucks while repositioning < 1 per minute on the default gate; the ghost cursor matches your hand closely enough that you stop noticing it; latency measured and reported.

### M4 — Ship v1 (2–3 days)
* The mouse-warm-up onboarding flow (§11.3); settings panel (key, layout, string order, gate, sensitivity, timing offset, tone, volume).
* Touch adapter; error states (camera denied, no camera, low light, low FPS, suspended audio) each with a recovery path and a "play with mouse instead" escape hatch.
* README, privacy page, licence/credits. Deploy. Watch 5 real people use it.

**Exit criteria:** a stranger is playing music within 60 seconds, with or without a working camera.

### M5 — Lead mode (3–4 days)
Fret ladder (§10), single-note scoring, and a set of built-in riffs to teach it.

### M6 — Real tablature (1–2 weeks)
* alphaTab integration: render `.gp`/MusicXML/`alphaTex`, playhead sync, loop selection.
* **Follow** and **wait-for-me** modes (§9.2).
* `tab/arrangement.ts`: the reduction algorithm (§9.3) + the Easy/Medium/Hard level dial.

### 13.1 Timeline

| Phase | Milestones | Time | Cumulative | What you have |
|---|---|---|---|---|
| **Instrument** | M0–M2 | 5–8 days | ~1 week | A complete, tunable instrument you can play with a mouse, with pattern scoring — **before touching a webcam** |
| **Hands** | M3–M4 | 5–7 days | **~2 weeks** | The full product: hands in the air, shippable, with a mouse fallback |
| **Depth** | M5–M6 | 2–3 weeks | ~4–5 weeks | Lead mode + real tablature with automatic arrangement |

That is **faster than v1's 3.5–4.5 weeks**, with dramatically less risk — because the hardest, least predictable work (chord recognition, strum-feel tuning) no longer exists, and because the first two milestones are camera-independent.

---

## 14. Risks & Mitigations (v2)

New risks (v1's R1/R3/R4 — chord-shape ambiguity, strum false-positives, and recognition accuracy — are now largely eliminated by design).

| # | Risk | Prob. | Impact | Mitigation |
|---|---|---|---|---|
| **R1** | **Gorilla arm.** Pointing at screen regions is tiring; sessions may end after 3–5 minutes. | **High** | **High** — the main threat to retention | Few, large targets; dwell instead of precision holds; single-hand mode; short lessons by design; generous rest areas in the dead zones; **mouse/touch mode as the low-effort path**; log session length in v1 telemetry and design around the real number. |
| **R2** | **Screen↔space mapping is wrong or drifts** (parallax, camera FOV, body movement, lens distortion at frame edges). | High | High | Ghost cursor always visible (self-diagnosing); optional 4-corner reach calibration producing an affine map; depth band so play happens on one calibrated plane; keep targets away from frame edges, where landmark accuracy degrades. |
| **R3** | **Reference point discontinuity.** If the tracked point jumps between landmarks (fingertip ↔ palm when fingers curl), synthetic crossings fire and phantom notes appear. | Medium-High | High | Use **one fixed blend** for the pick point (e.g. `0.5 × wrist + 0.5 × indexMCP`, as in v1) and never switch landmarks based on pose; smooth in screen space; the arming gate covers pose changes. *This is the single subtlest bug in the design — write a test for it.* |
| **R4** | **Over-promising tablature** → users expect note-perfect playback, feel cheated. | High | Medium-High | The §4 tiers, stated in the UI itself, not just the marketing; show the arrangement reduction explicitly (highlighted vs dimmed notes); never pretend "exact" for Tier 3. |
| **R5** | **Dead-band trade-off:** too small → jitter plucks; too big → small intentional movements missed. | Medium | Medium | Expose it as a "sensitivity" slider mapped to the dead band; calibrate on first run by measuring the user's own jitter (2 s of stillness); default 0.004 normalized. |
| **R6** | **Both hands in frame** reduces per-hand tracking quality, and role assignment may be wrong. | Medium | Medium | Hands are naturally in different screen halves (left ring, right strings); allow role swap; degrade gracefully by hiding the panels' dependence on a specific hand (single-hand mode). |
| **R7** | **Latency** (60–120 ms) hurts real-time scoring and makes fast passages feel drunk. | Medium-High | Medium | Unchanged from v1: fire early, quantise in rhythm mode; **prioritise wait-for-me over real-time scoring** (§9.2) where latency is irrelevant. |
| **R8** | **alphaTab integration cost** (bundle size, API learning, MPL-2.0 licence) and content licensing. | Medium | Medium | Defer to M6; ship an internal lightweight tab format (`alphaTex` or our own JSON) for our own lessons first; let users load their own files and never ship copyrighted tabs. |
| **R9** | **Mouse-first mentality leaks** — panels get hand-specific code and the abstraction rots (§12.3). | Medium | Medium-High | Enforce with an ESLint `no-restricted-imports` rule: `domain/panels/**` may not import from `input/`, `vision/`, or `ui/`. Keep a mouse-only unit test suite that fails if the abstraction breaks. |
| **R10** | **Scope creep** (three modes + tabs + patterns + lead mode is a lot). | High | Medium | Milestone exit criteria; ship M0–M4 and *stop* before M5/M6 if time is short — M0–M4 is already a complete product. |

**Anti-personas to test against (v2):** the user who holds their hand too close to the camera (depth band must be forgiving or they'll be stuck outside it); the user who rests their forearm on the desk and only moves their hand (frame-edge landmarks degrade — check); the user with a small laptop screen (panels must scale down without becoming unhittable); the left-handed user (roles must swap); the user who plays with one hand because their other hand is holding a coffee.

---

## 15. Open Decisions (v2)

| # | Decision | Options | My recommendation |
|---|---|---|---|
| **D-V2-1** | **String order** | (a) Player's view — low E at top, so hand-down = downstroke. (b) Tab order — low E at bottom, matching standard tab. | **(a)**, with a toggle and a mirrored-tab option. Physical intuition beats reading convention for a first-time player; every string is labelled either way. |
| **D-V2-2** | **Ring coverage** | ① 7 key-relative diatonic segments (change key to reach other chords). ② 12 chromatic segments × 2 lanes (all 24 chords at once). ③ Hybrid, user-switchable. | **③ Hybrid**: implement the generic N-segment ring, default to **①** for beginners, expose **②** in Settings. Nearly free given the generic data structure. |
| **D-V2-3** | **Default arming gate** | (a) Depth band + dead zones. (b) Open hand armed / fist disarmed. (c) Pinch as pick. (d) Always armed. | **RESOLVED by play-test: (c) pinch as pick.** A gate whose pose must TOGGLE twice per strum cycle ((b) and its `shapeDirection` variant) drops strokes — 60–120 ms webcam latency cannot track a shape change every ~250 ms at tempo. Pinch is ONE static pose while playing; direction comes from the crossing. Expose all options in Settings. |
| **D-V2-4** | **Major/minor encoding** | (a) Radial lanes — outer = major, inner = minor (**rotation-invariant**). (b) Vertical offset within the slice, per the original sketch. | **(a)** — (b) inverts at the bottom of the ring (§6.3). Labelled arcs make (a) unambiguous. |
| **D-V2-5** | **Hand roles** | (a) Fixed: left = ring, right = strings. (b) By screen half. (c) User-assigned. | **(b) by screen half**, with a swap toggle — automatically correct for left-handed users and robust when only one hand is visible. |
| **D-V2-6** | **The "pick point"** | (a) Fixed blend of wrist + index MCP. (b) Index fingertip. (c) Palm centre. | **(a)** — most stable, and stability is what prevents phantom crossings (R3). Offer (b) for precision users, but never auto-switch between them. |
| **D-V2-7** | **Build order** | (a) Mouse → ring → patterns → hands (M0–M4). (b) Hands first. | **(a), unconditionally.** The single biggest risk reduction available, and it gives you a playable, tunable instrument in under a week. |
| **D-V2-8** | **Tablature ambition** | (a) Pattern/arpeggio practice only (T1). (b) T1 + Lead-mode single-note tabs (T2). (c) Also alphaTab + automatic arrangement (T3-lite). | **(a) now, (b) as M5, (c) as M6** — in that order, and only if M0–M4 lands. |
| **D-V2-9** | **Keep the v1 "Free air" mode?** | (a) Drop it (one strong design). (b) Keep it as a secondary mode. | **(b) Keep it, but demote it** to a bonus mode. It costs little (v1's posture map is ~2 days) and preserves the original "magic" for people who love it — but it must never be the default. |

---

## 16. Appendix

### 16.1 Ready-to-use constants

```ts
export const RING_DEFAULTS = {
  segmentCount: 7,           // 7 = key-diatonic (beginner), 12 = chromatic
  laneSplit: 0.72,           // R_mid / R_out ; outer lane (major) is slightly wider
  holeRatio: 0.44,           // R_in / R_out
  rotation: -Math.PI / 2,    // slice 0 at the top
  deadOuterPx: 24,
  deadInnerPx: 12,
  dwellMs: 130,              // commit a chord
  boundaryHysteresis: 0.60,  // must travel 60% into the neighbour to leave
  trackingGraceMs: 400,      // keep the chord through a dropout (from v1 §3.4)
} as const;

export const STRING_PANEL_DEFAULTS = {
  order: "playerView",       // "playerView" (low E top) | "tabOrder" (low E bottom)
  deadBand: 0.004,           // normalized; ~3 px on an 800 px window
  refractoryMs: 55,          // per string
  strokeWindowMs: 140,
  velocityFloor: 40,
  velocityCeiling: 127,
  minGapToPanelEdge: 0.04,   // stay away from frame edges, where landmarks degrade (R2)
} as const;

export const INPUT_DEFAULTS = {
  gate: "pinch",             // "pinch" | "shapeDirection" | "fistOpen" | "depthAndMargins" | "always"
  depthBand: 0.35,           // |z| inside this = armed (z from the palm-size proxy)
  depthArmAt: 0.30,
  depthDisarmAt: 0.40,       // hysteresis
  oneEuro: { minCutoff: 1.0, beta: 0.007, dCutoff: 1.0 },   // reuse v1 §3.2 values
  pickPoint: "wristIndexMcpBlend",
  calibration: "none",       // "none" | "fourCorner"
} as const;
```

### 16.2 Tuning guide: symptom → knob

| Symptom | Change |
|---|---|
| Notes trigger while merely moving the hand | `gate` → `fistOpen`; raise `deadBand`; tighten the depth band |
| Small deliberate movements do not register | Lower `deadBand`; widen the depth band |
| **A strum drops strings** | Not a tuning problem — the interpolation path (§7.3) is not running correctly |
| Chord changes while you sweep past the ring | Raise `dwellMs`; raise `boundaryHysteresis` |
| Chord changes feel sluggish | Lower `dwellMs` to ~90 ms |
| One sweep counts as two strokes | Raise `strokeWindowMs` |
| Arm aches after two minutes | Shrink the ring, pull both panels inward, enable single-hand mode, or use the mouse |
| Phantom notes with no hand movement | Check R3 — the pick point is probably jumping between landmarks |

### 16.3 One-page summary

* **What it is:** a chord ring on the left (angle = chord, radial lane = major/minor) and six pluckable strings on the right (hand = pick; crossing a line plucks it), driven by webcam hand tracking — **or a mouse**.
* **Why it beats v1:** the screen provides the reference frame, so the unsolvable "which string is the finger on" problem disappears — and with it the entire L0→L3 chord-recognition ladder. Individual strings become possible, unlocking arpeggios, fingerpicking and riffs. And the app works with no camera at all.
* **The one honest limitation:** two pointing hands provide two degrees of freedom, so a real tab's six simultaneous `(string, fret)` decisions are impossible. Pattern/arpeggio tabs and single-note tabs (Lead mode) are playable *exactly*; full polyphonic tabs are handled by **automatic arrangement reduction** at three difficulty levels, plus an alphaTab-rendered play-along.
* **The three technical keys:** (1) **crossing = pluck**, so a strum is emergent and needs no strum detector; (2) **continuous collision detection with timestamp interpolation**, so a 30 fps camera still yields all six notes with sub-frame timing — and real strum spread for free; (3) **the pointer abstraction**, so the entire instrument is built and tuned with a mouse before any tracking code exists.
* **The idea is validated:** Nimbus ships a radial chord wheel plus pinch-and-sweep strings, Chordion ships a key-generated 7-or-12 chord panel, and Air Harp ships crossing-based plucking with velocity and a fist gate. Nobody has combined them with tab practice — that is the opportunity.
* **Plan:** M0 instrument with a mouse (1–2 days) → M1 ring (2–3) → M2 pattern practice (2–3) → M3 hands (3–4) → M4 ship (**~2 weeks total**) → M5 Lead mode → M6 real tablature.
* **Biggest new risk:** arm fatigue ("gorilla arm"), *not* accuracy. Design for 3-minute sessions, big targets, and a mouse fallback.

---

*End of the v2 plan. Nothing has been implemented yet. Answer the D-V2 decisions in §15 — or just say "go with your recommendations" — and I'll start at M0: the crossing detector, the audio engine, and a mouse-playable instrument you can actually hear within a day.*