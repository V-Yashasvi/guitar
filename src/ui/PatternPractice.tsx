/**
 * Pattern practice bar (M2, PLAN_V2 §13): transport, pattern chips, live
 * step highlight + per-step verdicts, running accuracy.
 *
 * Plain React over the store (~2–4 updates/s at 8th-note resolution) — the
 * 60fps hot path never touches it. Judging happens in pushStroke → coach.
 * Requires sound (the click lives in the AudioContext); the mouse already
 * plays, so practice works with no camera — matching the M2 exit criteria.
 */
import { useEffect, useRef } from "react";
import type { GuitarAudioEngine } from "../audio/engine";
import { Metronome } from "../audio/metronome";
import { accuracy, type StepVerdict } from "../domain/practice/coach";
import {
  PRACTICE_DEFAULTS, STRUM_PATTERNS, getPattern,
} from "../domain/practice/patterns";
import { useAppStore } from "../store/useAppStore";

const ARROW = { D: "↓", U: "↑", "-": "·" } as const;
const GLYPH: Record<StepVerdict, string> = {
  hit: "✓", wrong: "✗", missed: "–", extra: "!",
};

export function PatternPractice({ engine }: { engine: GuitarAudioEngine }) {
  const running = useAppStore((s) => s.practiceRunning);
  const bpm = useAppStore((s) => s.practiceBpm);
  const patternId = useAppStore((s) => s.patternId);
  const stepAbs = useAppStore((s) => s.stepAbs);
  const verdicts = useAppStore((s) => s.verdicts);
  const stats = useAppStore((s) => s.practiceStats);
  const audioStatus = useAppStore((s) => s.audioStatus);
  const taps = useRef<number[]>([]);
  const pattern = getPattern(patternId) ?? STRUM_PATTERNS[0]!;

  // Transport lifecycle. BPM is read live from the store inside the scheduler,
  // so tempo changes never restart the run (and never reset the verdicts).
  useEffect(() => {
    if (!running) return;
    const ctx = engine.audioContext();
    if (!ctx) return;
    const m = new Metronome(ctx, {
      getBpm: () => useAppStore.getState().practiceBpm,
      countInSteps: PRACTICE_DEFAULTS.countInSteps,
      onStep: (abs, t) => useAppStore.getState().practiceStep(abs, t),
    });
    m.start();
    return () => m.stop();
  }, [running, engine]);

  const toggle = () => {
    if (!running && audioStatus !== "ready") return;
    useAppStore.getState().setPracticeRunning(!running);
  };
  const setBpm = (v: number) => useAppStore.getState().setPracticeBpm(v);
  const tap = () => {
    const now = performance.now();
    const t = taps.current;
    if (t.length > 0 && now - t[t.length - 1]! > 2000) t.length = 0; // stale
    t.push(now);
    if (t.length > 4) t.shift();
    if (t.length >= 2) {
      let sum = 0;
      for (let i = 1; i < t.length; i++) sum += t[i]! - t[i - 1]!;
      setBpm(60000 / (sum / (t.length - 1)));
    }
  };

  const CI = PRACTICE_DEFAULTS.countInSteps;
  const inCountIn = running && stepAbs >= 0 && stepAbs < CI;
  const activeIdx =
    running && stepAbs >= CI ? (stepAbs - CI) % pattern.steps.length : null;
  const acc = accuracy(stats);
  const hasStats = stats.hit + stats.wrong + stats.missed + stats.extra > 0;
  const btn =
    "rounded-md border px-2 py-1 font-mono text-xs transition-colors disabled:opacity-40";
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      <span className="font-mono text-xs text-muted">practice</span>

      <button
        onClick={toggle}
        disabled={!running && audioStatus !== "ready"}
        title={
          audioStatus === "ready"
            ? "Start/stop the metronome and scoring"
            : "Enable sound first (the click needs the AudioContext)"
        }
        className={`${btn} ${
          running
            ? "border-accent bg-accent/20 text-text"
            : "border-border text-muted hover:text-text"
        }`}
      >
        {running ? "■ stop" : "▶ play"}
      </button>

      <div className="flex items-center gap-1 rounded-lg border border-border px-1">
        <button
          onClick={() => setBpm(bpm - 5)}
          className="px-1.5 py-1 font-mono text-xs text-muted hover:text-text"
          aria-label="slower"
        >
          −
        </button>
        <span className="w-8 text-center font-mono text-xs text-text">{bpm}</span>
        <button
          onClick={() => setBpm(bpm + 5)}
          className="px-1.5 py-1 font-mono text-xs text-muted hover:text-text"
          aria-label="faster"
        >
          +
        </button>
      </div>
      <button onClick={tap} className={`${btn} border-border text-muted hover:text-text`} title="tap tempo">
        tap
      </button>

      <div className="flex overflow-hidden rounded-lg border border-border">
        {STRUM_PATTERNS.map((p) => (
          <button
            key={p.id}
            onClick={() => useAppStore.getState().setPatternId(p.id)}
            title={`${p.name}: ${p.steps.join("")}`}
            className={`px-2.5 py-1 font-mono text-xs ${
              p.id === patternId ? "bg-accent/20 text-text" : "text-muted hover:text-text"
            }`}
          >
            {p.name}
          </button>
        ))}
      </div>

      {/* Live bar: current pattern with per-step verdicts */}
      <div className="flex items-center gap-1">
        {inCountIn && (
          <span className="mr-1 font-mono text-xs text-accent">
            count-in {4 - Math.floor(stepAbs / 2)}
          </span>
        )}
        {pattern.steps.map((s, i) => {
          const v = verdicts[i] ?? null;
          const active = activeIdx === i;
          const tone =
            v === "hit"
              ? "border-ok text-ok"
              : v === "wrong" || v === "missed"
                ? "border-err text-err"
                : v === "extra"
                  ? "border-warn text-warn"
                  : active
                    ? "border-accent text-text"
                    : "border-border text-muted";
          return (
            <span
              key={i}
              title={v ? `${ARROW[s]} ${v}` : ARROW[s]}
              className={`relative flex h-7 w-7 items-center justify-center rounded-md border font-mono text-sm ${tone} ${
                active ? "bg-accent/15 shadow-[0_0_8px_rgba(245,158,11,0.45)]" : ""
              } ${running && stepAbs < CI ? "opacity-40" : ""}`}
            >
              {ARROW[s]}
              {v && (
                <span className="absolute -right-1 -top-1.5 text-[9px] leading-none">
                  {GLYPH[v]}
                </span>
              )}
            </span>
          );
        })}
      </div>

      {hasStats && (
        <span className="font-mono text-xs text-muted">
          {acc !== null && <span className="text-text">acc {Math.round(acc * 100)}%</span>} ·
          {" "}✓{stats.hit} ✗{stats.wrong} –{stats.missed} !{stats.extra}
        </span>
      )}
    </div>
  );
}
