/**
 * Metronome (PLAN_V2 M2): Web Audio click at 8th-note resolution.
 *
 * Classic lookahead scheduler: a 30ms interval schedules clicks/steps up to
 * LOOKAHEAD_SEC into the AudioContext timeline (sample-accurate), and calls
 * `onStep` SYNCHRONOUSLY at schedule time with the analytically-correct
 * performance.now() target. Delivering early (rather than via setTimeout) is
 * what makes the judge race-free: the step record always exists before the
 * stroke that belongs to it can arrive.
 *
 * Clicks sound on even steps (quarter notes), accented on step 0 of each bar
 * (8 steps = one 4/4 bar). BPM is read from the getter per scheduled step, so
 * tempo changes apply live without restarting the transport.
 */
import { PRACTICE_DEFAULTS } from "../domain/practice/patterns";

const LOOKAHEAD_SEC = 0.12;
const TICK_MS = 30;

export interface MetronomeOpts {
  getBpm: () => number;
  /** Steps of silent clicking before step 0 of the pattern (one bar = 8). */
  countInSteps: number;
  /** Called at schedule time; tPerfMs is the step's performance.now() target. */
  onStep: (absStep: number, tPerfMs: number) => void;
}

export class Metronome {
  private timer: number | null = null;
  private nextAbs = 0;
  private nextCtxT = 0;
  private nodes = new Set<OscillatorNode>();

  constructor(private readonly ctx: AudioContext, private readonly opts: MetronomeOpts) {}

  get running(): boolean { return this.timer !== null; }

  start(): void {
    if (this.timer !== null) return;
    this.nextAbs = 0;
    this.nextCtxT = this.ctx.currentTime + LOOKAHEAD_SEC;
    this.timer = window.setInterval(() => this.tick(), TICK_MS);
    this.tick();
  }

  stop(): void {
    if (this.timer !== null) {
      window.clearInterval(this.timer);
      this.timer = null;
    }
    for (const n of this.nodes) {
      try { n.stop(); } catch { /* already ended */ }
    }
    this.nodes.clear();
  }

  private tick(): void {
    const horizon = this.ctx.currentTime + LOOKAHEAD_SEC;
    while (this.nextCtxT <= horizon) {
      const abs = this.nextAbs;
      const at = this.nextCtxT;
      const bpm = Math.min(
        PRACTICE_DEFAULTS.maxBpm,
        Math.max(PRACTICE_DEFAULTS.minBpm, this.opts.getBpm()),
      );
      const perfMs = performance.now() + Math.max(0, (at - this.ctx.currentTime) * 1000);
      if (abs % 2 === 0) this.click(at, abs % 8 === 0);
      this.opts.onStep(abs, perfMs);
      this.nextAbs++;
      this.nextCtxT = at + stepDurSec(bpm);
    }
  }

  /** One short triangle blip; accent (bar start) is higher and louder. */
  private click(atCtx: number, accent: boolean): void {
    try {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = "triangle";
      osc.frequency.value = accent ? 1660 : 1100;
      gain.gain.setValueAtTime(0.0001, atCtx);
      gain.gain.exponentialRampToValueAtTime(accent ? 0.35 : 0.2, atCtx + 0.002);
      gain.gain.exponentialRampToValueAtTime(0.0001, atCtx + 0.05);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      this.nodes.add(osc);
      osc.onended = () => { this.nodes.delete(osc); osc.disconnect(); gain.disconnect(); };
      osc.start(atCtx);
      osc.stop(atCtx + 0.06);
    } catch {
      /* click is a nicety — never let it break the transport */
    }
  }
}

/** Duration of one 8th step in seconds at `bpm`. */
export function stepDurSec(bpm: number): number {
  return 30 / Math.max(1, bpm);
}
