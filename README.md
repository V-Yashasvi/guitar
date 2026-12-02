# AirGuitar v1

AirGuitar is a browser-based virtual guitar. Choose chords on the left-hand ring and play notes by crossing the six strings with a mouse or tracked hand.

## What you can do

- **Choose chords:** point with your left index finger and hold briefly to select. The ring offers major and minor chords for seven roots in C major; the outer lane is major and the inner lane is minor. The mouse can also select chords by hovering over the ring.
- **Play strings:** each string crossing plucks one note. With a mouse, click and drag across the strings. With hand tracking, use your right hand.
- **Strum with gestures:** an open right hand moving down plays a downstroke; a closed fist moving up plays an upstroke. The other shape/direction combinations are silent.
- **Play open strings:** until a chord is selected, the strings use standard guitar tuning.
- **Enable features as needed:** the startup setup dialog lets you turn on sound and optionally allow camera access. The camera video is hidden; the app displays hand skeletons over the chord ring and strings.

The current v1 focuses on the chord ring, six strings, hand tracking, and mouse input. It does not include tablature import or pattern-practice controls.

## Getting started

Requires Node.js and npm.

```bash
npm install
npm run dev
```

Open the local URL printed by Vite (normally `http://localhost:5173`). In the setup dialog, choose **Enable sound** and, if you want to play with your hands, **Allow camera**. Camera access is optional; mouse input works without it.

Camera access requires a secure browser context: `localhost` during development or HTTPS when hosted.

## Controls

| Action | Mouse | Hand tracking |
|---|---|---|
| Choose a chord | Hover over a ring segment | Point with the left index finger |
| Play a downstroke | Hold the mouse button and drag down across the strings | Move an open right hand down |
| Play an upstroke | Hold the mouse button and drag up across the strings | Move a closed right fist up |

Move across the horizontal string lines in the strings panel to play them. A mouse drag must start with the button held. For hand input, the left hand selects chords and the right hand strums.

## Project structure

- `src/ui/` — chord ring, strings panel, and sound/camera setup controls.
- `src/audio/` — sampled guitar audio.
- `src/engine/` — routes string crossings to chord notes and audio.
- `src/domain/` — chord, ring, and string-crossing logic.
- `src/input/` — mouse and hand pointer adapters.
- `src/tracking/` — MediaPipe hand tracking, gesture gating, coordinate mapping, and skeleton drawing.
- `public/models/` and `public/wasm/` — local hand-landmarker model and MediaPipe runtime assets.

## Development commands

```bash
npm run dev        # Start the Vite development server
npm run test       # Run the test suite
npm run typecheck  # Run TypeScript checks
npm run build      # Type-check and create a production build in dist/
npm run preview    # Preview the production build locally
```