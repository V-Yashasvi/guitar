/**
 * Audio engine: one AudioContext, one smplr guitar, per-note plucks (§8).
 * Timing: PluckEvent.tCross is performance.now() ms; smplr schedules on
 * AudioContext.currentTime seconds. Each stroke is shifted into the future
 * by ONE offset preserving internal intervals (§8.2).
 */
import { Soundfont } from "smplr";
import { AUDIO_DEFAULTS, type AudioConfig } from "../domain/constants";
import { midiToNoteName } from "../domain/math";
import type { PluckEvent } from "../domain/types";
export type AudioStatus = "idle" | "loading" | "ready" | "suspended" | "failed";
export interface ScheduledNote {
  midi: number; atCtxSec: number; velocity: number; stringIndex: number;
}
export class GuitarAudioEngine {
  private ctx: AudioContext | null = null;
  private instrument: Soundfont | null = null;
  private master: GainNode | null = null;
  private status: AudioStatus = "idle";
  private listeners = new Set<(s: AudioStatus) => void>();
  private detuneSeed = 1;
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
      if (this.ctx.state === "suspended") await this.ctx.resume();
      this.setStatus("ready");
    } catch (err) {
      console.error("[audio] init failed", err);
      this.setStatus("failed"); throw err;
    }
  }
  nowCtxSec(): number | null { return this.ctx ? this.ctx.currentTime : null; }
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
    for (const p of plucks) {
      const midi = resolveMidi(p.stringIndex);
      const velocity = velocities(p);
      const at = Math.max((p.tCross + offsetMs) / 1000, nowSec + 0.001);
      if (midi === null) {
        this.instrument.start({ note: "E2", velocity: 60, time: at, duration: 0.06 });
      } else {
        this.detuneSeed = (this.detuneSeed * 16807) % 2147483647;
        this.instrument.start({ note: midiToNoteName(midi), velocity, time: at });
      }
      out.push({ midi: midi ?? -1, atCtxSec: at, velocity, stringIndex: p.stringIndex });
    }
    return out;
  }
  static computeOffsetMs(oldest: number, nowSec: number, look: number): number {
    return (nowSec + look) * 1000 - oldest;
  }
}
export type AudioEngine = GuitarAudioEngine;
