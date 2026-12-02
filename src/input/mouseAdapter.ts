/** Mouse adapter for dragging a pointer across the strings panel. */
import type { Pointer } from "../domain/types";
import type { InputAdapter } from "./types";
export class MousePointerAdapter implements InputAdapter {
  readonly id = "mouse" as const;
  private el: HTMLElement | null = null;
  private cb: ((p: Pointer[], t: number) => void) | null = null;
  private down = false;
  private last: Pointer | null = null;
  constructor(private readonly target: () => HTMLElement | null) {}
  start(): void { this.attach(); }
  stop(): void { this.detach(); }
  private onMove = (e: PointerEvent): void => {
    if (!this.cb || e.pointerType !== "mouse") return;
    const el = this.el; if (!el) return;
    const r = el.getBoundingClientRect();
    const x = (e.clientX - r.left) / Math.max(r.width, 1);
    const y = (e.clientY - r.top) / Math.max(r.height, 1);
    const t = performance.now();
    const prev = this.last;
    const dt = prev ? Math.max((t - prev.tMono) / 1000, 1e-3) : 1e-3;
    const vx = prev ? (x - prev.x) / dt : 0;
    const vy = prev ? (y - prev.y) / dt : 0;
    const p: Pointer = {
      id: "mouse", x, y, vx, vy, z: 0,
      armed: this.down, confidence: 1, tMono: t,
    };
    this.last = p;
    this.cb([p], t);
  };
  private onDown = (): void => { this.down = true; };
  private onUp = (): void => { this.down = false; };
  private attach(): void {
    this.el = this.target();
    if (!this.el) return;
    this.el.addEventListener("pointermove", this.onMove as EventListener);
    window.addEventListener("pointerdown", this.onDown);
    window.addEventListener("pointerup", this.onUp);
  }
  private detach(): void {
    this.el?.removeEventListener("pointermove", this.onMove as EventListener);
    window.removeEventListener("pointerdown", this.onDown);
    window.removeEventListener("pointerup", this.onUp);
    this.el = null; this.cb = null; this.last = null; this.down = false;
  }
  onPointers(cb: (p: Pointer[], t: number) => void): () => void {
    this.cb = cb;
    return () => { this.cb = null; };
  }
}
