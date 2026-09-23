/**
 * Audio engine: one AudioContext, one smplr guitar, per-note plucks (§8).
 * Timing: PluckEvent.tCross is performance.now() ms; smplr schedules on
 * AudioContext.currentTime seconds. Each stroke is shifted into the future
 * by ONE offset preserving internal intervals (§8.2).
 */
import { Soundfont } from "smplr";
import { AUDIO_DEFAULTS, type AudioConfig } from "../domain/constants";
import { midiToNoteName } from "../domain/math";
import { OPEN_STRING_MIDI } from "../domain/constants";
import { STRING_COUNT } from "../domain/constants";
import type { PluckEvent } from "../domain/types";
export type AudioStatus = "idle" | "loading" | "ready" | "suspended" | "failed";
export interface ScheduledNote {
  midi: number; atCtxSec: number; velocity: number; stringIndex: number;
}
/** Minimal handle to a started voice: smplr's StopFn — call with a time to damp early. */
type StopHandle = (time?: number) => void;

/** Palm-mute "chunk": short, low-velocity, percussive (§8.3). */
function muteNoteFor(stringIndex: number): string {
  return midiToNoteName(OPEN_STRING_MIDI[stringIndex] ?? 40);
}
export const PALM_MUTE_SEC = 0.07;
export const PALM_MUTE_VELOCITY = 55;
export class GuitarAudioEngine {
  private ctx: AudioContext | null = null;
  private instrument: Soundfont | null = null;
  private master: GainNode | null = null;
  private status: AudioStatus = "idle";
  private listeners = new Set<(s: AudioStatus) => void>();
  private detuneSeed = 1;
  /** Per-string active voice handles — new plucks damp the previous one (§8.3). */
  private voices: (StopHandle | null)[] = new Array(STRING_COUNT).fill(null);
  constructor(private readonly cfg: AudioConfig = AUDIO_DEFAULTS) {}
  getStatus(): AudioStatus { return this.status; }
  onStatus(l: (s: AudioStatus) => void): () => void {
    this.listeners.add(l); return () => { this.listeners.delete(l); };
  }
  private setStatus(n: AudioStatus): void {
    this.status = n; for (const l of this.listeners) l(n);
  }
  /** Create context + load samples. Call from a user gesture. Idempotent. */
  async ensureReady(): Promise<void> {
    if (this.status === "ready") {
      if (this.ctx?.state === "suspended") await this.ctx.resume();
      return;
    }
    if (this.status === "loading") return;
    this.setStatus("loading");
    try {
      this.ctx = new AudioContext({ latencyHint: this.cfg.latencyHint });
      this.master = this.ctx.createGain();
      this.master.gain.value = this.cfg.masterGain;
      const limiter = this.ctx.createDynamicsCompressor();
      limiter.threshold.value = -12; limiter.knee.value = 20;
      limiter.ratio.value = 12; limiter.attack.value = 0.002;
      limiter.release.value = 0.12;
      this.master.connect(limiter); limiter.connect(this.ctx.destination);
      const inst = Soundfont(this.ctx, {
        instrument: this.cfg.instrument, kit: this.cfg.kit,
        destination: this.master,
      });
      await inst.load;
      this.instrument = inst;
      this.voices = new Array(STRING_COUNT).fill(null);
      if (this.ctx.state === "suspended") await this.ctx.resume();
      this.setStatus("ready");
    } catch (err) {
      console.error("[audio] init failed", err);
      this.setStatus("failed"); throw err;
    }
  }
  nowCtxSec(): number | null { return this.ctx ? this.ctx.currentTime : null; }
  /** The live AudioContext (for the M2 metronome), or null until ensureReady. */
  audioContext(): AudioContext | null { return this.ctx; }
  /** Schedule one stroke; returns notes for the UI trail ([] when not ready). */
  scheduleStroke(
    plucks: readonly PluckEvent[],
    resolveMidi: (s: number) => number | null,
    velocities: (p: PluckEvent) => number,
  ): ScheduledNote[] {
    if (plucks.length === 0) return [];
    if (!this.ctx || !this.instrument || this.status !== "ready") return [];
    const oldest = Math.min(...plucks.map((p) => p.tCross));
    const offsetMs = (this.ctx.currentTime + this.cfg.lookaheadSec) * 1000 - oldest;
    const out: ScheduledNote[] = [];
    const nowSec = this.ctx.currentTime;
    // Real-guitar behaviour: a new stroke physically sweeps through the
    // strings — the pick/palm touching them cuts whatever was still ringing,
    // even strings the new stroke does not re-pluck. Without this, an
    // upstroke after a downstroke leaves a muddy blend of both chords.
    const firstAt = Math.max((oldest + offsetMs) / 1000, nowSec + 0.001);
    const plucked = new Set(plucks.map((p) => p.stringIndex));
    for (let s = 0; s < STRING_COUNT; s++) {
      if (plucked.has(s)) continue; // re-plucked strings are damped per-note below
      const prev = this.voices[s];
      if (prev && firstAt > nowSec + 0.001) {
        try { prev(Math.max(firstAt - 0.012, nowSec + 0.001)); } catch { /* ended */ }
        this.voices[s] = null;
      }
    }
    for (const p of plucks) {
      const midi = resolveMidi(p.stringIndex);
      const velocity = velocities(p);
      const at = Math.max((p.tCross + offsetMs) / 1000, nowSec + 0.001);
      const idx = p.stringIndex;
      const isMute = midi === null;
      // Real-guitar behaviour (§8.3): plucking a string stops whatever that
      // string was still ringing. Damp the previous voice just before the new
      // one starts, so an upstroke cuts the downstroke's tail.
      const prev = this.voices[idx];
      if (prev && at > nowSec + 0.001) {
        try { prev(Math.max(at - 0.012, nowSec + 0.001)); } catch { /* already ended */ }
        this.voices[idx] = null;
      }
      if (isMute) {
        // Palm-mute "chunk": the string IS struck, briefly, dead.
        this.voices[idx] = this.instrument.start({
          note: muteNoteFor(idx), velocity: PALM_MUTE_VELOCITY,
          time: at, duration: PALM_MUTE_SEC,
        });
      } else {
        this.detuneSeed = (this.detuneSeed * 16807) % 2147483647;
        this.voices[idx] = this.instrument.start({
          note: midiToNoteName(midi), velocity, time: at,
        });
      }
      out.push({ midi: midi ?? -1, atCtxSec: at, velocity, stringIndex: idx });
    }
    return out;
  }
  static computeOffsetMs(oldest: number, nowSec: number, look: number): number {
    return (nowSec + look) * 1000 - oldest;
  }
}
export type AudioEngine = GuitarAudioEngine;
