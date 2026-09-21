# GhostFret — Virtual Guitar Player

Play an invisible guitar in front of your webcam: **chords on a ring, six strings you pluck or strum with your hand** — with real sampled guitar sound, a metronome, strumming patterns, and tablature practice.

> **Status: M0 built.** Open `npm run dev`, click **enable sound**, pick a chord, and sweep across the six lines — what you hear is the product's entire sound path.

>
> 📄 **Start here → [PLAN_V2_RING_AND_STRINGS.md](./PLAN_V2_RING_AND_STRINGS.md)** — the current design (on-screen chord ring + 6-string panel).
> 📄 [PROJECT_PLAN.md](./PROJECT_PLAN.md) — the earlier design, now **partially superseded** (it still supplies the audio engine, architecture, tracking setup and testing strategy; see its banner and v2 §12.4).

---

## The idea in four lines

* **Left panel — a chord ring.** Angle picks the chord letter; a radial lane picks **major** (outer) or **minor** (inner). 7 key-relative segments for beginners, or all 12 chromatic roots × 2 lanes for everyone.
* **Right panel — six strings.** Your hand is the pick: **every string line you cross is plucked**, so a fast sweep is a down/up stroke and a single crossing is one note. No separate strum detector exists.
* **Sound:** real sampled acoustic guitar, one note per string, with strum spread that emerges from your actual hand speed.
* **Input:** webcam hand tracking — **or a mouse.** The whole instrument works without a camera, which is why it can be built and validated before any tracking code exists.

## Why this design (the honest summary)

The first plan tried to read real chord *shapes* out of a bare hand. A single camera cannot see which string a finger presses, so `Em` and `Am` look nearly identical — that forced a whole 4-level recognition ladder to work around an unsolvable problem. **Drawing the strings on screen removes the ambiguity entirely**, and individual strings become playable, which unlocks arpeggios, fingerpicking and riffs.

**The one real limitation:** two pointing hands give two degrees of freedom, so six simultaneous `(string, fret)` decisions — a full guitar tab — are impossible. Pattern/arpeggio tabs and single-note riffs are playable *exactly*; full polyphonic tabs are handled by automatic arrangement reduction at three difficulty levels. See v2 §4.

## Planned stack

| Purpose | Choice |
|---|---|
| App | Vite `8.3.0` + React `19.3.0` + TypeScript `7.0.2` + Tailwind `4.3.3` |
| Hand tracking | `@mediapipe/tasks-vision` `1.0.1` (Hand Landmarker, GPU delegate, in a Web Worker) |
| Guitar audio | `smplr` `1.0.0` (General MIDI guitar soundfonts over Web Audio) |
| Tablature (later) | `@coderline/alphatab` `1.8.4` (Guitar Pro / MusicXML rendering + playhead) |
| State | `zustand` `5.0.15` |
| Tests | `vitest` `5.0.1` + `@testing-library/react` `16.3.3` |

## Build order (mouse first)

| Milestone | Time | Deliverable |
|---|---|---|
| **M0** Crossing detector + audio engine + string panel | 1–2 days | A mouse-playable instrument that strums convincingly |
| **M1** The chord ring | 2–3 days | Chord changes + the full instrument loop |
| **M2** Pattern practice | 2–3 days | Metronome, strumming/fingerpicking patterns, scoring |
| **M3** Hand tracking | 3–4 days | The same instrument, played in the air |
| **M4** Ship | 2–3 days | Onboarding, settings, error states, deploy |
| M5–M6 | 2–3 weeks | Lead mode (single-note tabs) and real tablature |

**~2 weeks to a shippable, hand-played product** — with a mouse fallback at every step.

## Getting started (once implementation begins)

```bash
npm install
npm run dev      # http://localhost:5173 — localhost is required; the camera needs a secure context
npm run test
npm run build
```

Testing from another device (phone or another laptop) needs HTTPS, not a bare LAN IP — `getUserMedia` will refuse otherwise. See `PROJECT_PLAN.md` §12.

## Prior art worth knowing

**Nimbus** (radial chord wheel + pinch-and-sweep strings), **Chordion** (key-generated 7-or-12 chord panel + melody keyboard), and **Air Harp** (crossing-based plucks, velocity, fist-to-silence gate) all ship pieces of this interaction — none combines them with tablature practice. Details in v2 §3.