/**
 * String panel canvas (M0): six lines + ghost cursor + stroke trail (§7.6).
 * Canvas-drawn at 60fps; React only re-renders the readout header.
 * Pointer -> normalized coords; layout derived from canvas size.
 */
import { useEffect, useRef } from "react";
import { requireChord } from "../domain/chords/chordData";
import { noteNameFor } from "../domain/chords/voicing";
import { STRING_COUNT, STRING_NAMES } from "../domain/constants";
import type { StringPanelLayout } from "../domain/types";
import { useAppStore } from "../store/useAppStore";
export function layoutForRect(_w: number, h: number): StringPanelLayout {
  const top = 0.12 * h, bottom = 0.88 * h;
  const lineY: number[] = [];
  for (let i = 0; i < STRING_COUNT; i++) {
    lineY.push((top + ((bottom - top) * i) / (STRING_COUNT - 1)) / h);
  }
  return { lineY, xMin: 0.04, xMax: 0.96, ySlack: 0.05 };
}
interface Props {
  onCursor: (x: number, y: number) => void;
  layoutRef: React.MutableRefObject<StringPanelLayout>;
  /** Imperative feed for the tracked right hand (invisible-DOM path). */
  onApi?: (api: { setExternal: (p: { x: number; y: number; armed: boolean } | null) => void }) => void;
}
export function StringPanel({ onCursor, layoutRef, onApi }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const chordId = useAppStore((s) => s.chordId);
  const lastStroke = useAppStore((s) => s.lastStroke);
  const cursor = useRef<{ x: number; y: number; armed: boolean } | null>(null);
  /** Tracked-hand pick ghost (separate from the mouse cursor). */
  const external = useRef<{ x: number; y: number; armed: boolean } | null>(null);
  const trail = useRef<{ x: number; y: number; t: number; armed: boolean }[]>([]);
  useEffect(() => {
    onApi?.({
      setExternal: (p) => {
        external.current = p;
        if (p) {
          trail.current.push({ ...p, t: performance.now() });
          trail.current = trail.current.filter((q) => performance.now() - q.t < 450);
        } else {
          trail.current = [];
        }
      },
    });
    return () => onApi?.({ setExternal: () => {} });
  }, [onApi]);
  const ripples = useRef<{ y: number; t0: number; x: number }[]>([]);
  useEffect(() => {
    if (lastStroke) {
      const now = performance.now();
      const L = layoutRef.current;
      for (const p of lastStroke.plucks) {
        const y = (L.lineY[p.stringIndex] ?? 0.5);
        ripples.current.push({ y, t0: now, x: 0.5 });
      }
      ripples.current = ripples.current.slice(-24);
    }
  }, [lastStroke, layoutRef]);
  useEffect(() => {
    const canvas = canvasRef.current!;
    const ctx = canvas.getContext("2d")!;
    let raf = 0;
    const draw = () => {
      raf = requestAnimationFrame(draw);
      const r = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      if (canvas.width !== Math.round(r.width * dpr)) {
        canvas.width = Math.round(r.width * dpr);
        canvas.height = Math.round(r.height * dpr);
      }
      layoutRef.current = layoutForRect(r.width, r.height);
      const W = canvas.width, H = canvas.height;
      ctx.clearRect(0, 0, W, H);
      const shape = requireChord(useAppStore.getState().chordId);
      const L = layoutRef.current;
      ctx.save(); ctx.scale(dpr, dpr);
      const w = r.width, h = r.height;
      ripples.current = ripples.current.filter((rp) => performance.now() - rp.t0 < 600);
      for (let i = 0; i < STRING_COUNT; i++) {
        const yN = L.lineY[i] ?? 0.5;
        const y = yN * h;
        const ringing = ripples.current.some((rp) => Math.abs(rp.y - yN) < 1e-6);
        ctx.strokeStyle = ringing ? "#f59e0b" : "#3a4350";
        ctx.lineWidth = ringing ? 3 : 1.5;
        ctx.beginPath(); ctx.moveTo(L.xMin * w, y); ctx.lineTo(L.xMax * w, y); ctx.stroke();
        const label = `${STRING_NAMES[i]} · ${shape.strings[i]} · ${noteNameFor(shape, i) ?? "×"}`;
        ctx.fillStyle = "#9aa4b2"; ctx.font = "12px ui-monospace, monospace";
        ctx.fillText(label, 8, y - 6);
      }
      for (const rp of ripples.current) {
        const age = (performance.now() - rp.t0) / 600;
        ctx.strokeStyle = `rgba(245,158,11,${1 - age})`;
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(rp.x * w, rp.y * h, 6 + age * 46, 0, Math.PI * 2); ctx.stroke();
      }
      // Nearest-string highlight for the hand pick: shows WHICH string you're on.
      const e = external.current;
      if (e) {
        let nearest = -1;
        let bestD = Infinity;
        for (let i = 0; i < STRING_COUNT; i++) {
          const d = Math.abs((L.lineY[i] ?? 0.5) - e.y);
          if (d < bestD) { bestD = d; nearest = i; }
        }
        if (nearest >= 0 && bestD < 0.06) {
          const yN = L.lineY[nearest] ?? 0.5;
          ctx.strokeStyle = e.armed ? "rgba(34,211,238,0.65)" : "rgba(107,124,142,0.5)";
          ctx.lineWidth = 2;
          ctx.setLineDash([6, 4]);
          ctx.beginPath();
          ctx.moveTo(L.xMin * w, yN * h); ctx.lineTo(L.xMax * w, yN * h);
          ctx.stroke();
          ctx.setLineDash([]);
        }
      }
      // Hand trail: last ~450ms of pick movement.
      for (let i = 1; i < trail.current.length; i++) {
        const a = trail.current[i - 1]!;
        const b = trail.current[i]!;
        const age = (performance.now() - b.t) / 450;
        ctx.strokeStyle = b.armed
          ? `rgba(34,211,238,${(1 - age) * 0.6})`
          : `rgba(107,124,142,${(1 - age) * 0.3})`;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(a.x * w, a.y * h); ctx.lineTo(b.x * w, b.y * h);
        ctx.stroke();
      }
      // Hand pick ghost: a triangle pick — solid when armed (will pluck),
      // hollow grey when disarmed (moving silently).
      if (e) {
        const px = e.x * w, py = e.y * h;
        ctx.save();
        ctx.translate(px, py);
        ctx.beginPath();
        ctx.moveTo(0, 12); ctx.lineTo(-8, -6); ctx.lineTo(8, -6);
        ctx.closePath();
        if (e.armed) {
          ctx.fillStyle = "#22d3ee";
          ctx.fill();
          ctx.strokeStyle = "#0e7490";
        } else {
          ctx.strokeStyle = "#6b7c8e";
          ctx.setLineDash([4, 3]);
        }
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.restore();
        if (!e.armed) {
          ctx.fillStyle = "#6b7c8e";
          ctx.font = "10px ui-monospace, monospace";
          // Say WHY it's silent, for the current gate — instructional, not generic.
          const gate = useAppStore.getState().handGate;
          ctx.fillText(
            gate === "pinch" ? "pinch to play" :
            gate === "shapeDirection" ? "open↓ fist↑" :
            gate === "fistOpen" ? "open hand plays" :
            "silent (gate)",
            px + 12, py - 8,
          );
        }
      }
      const c = cursor.current;
      if (c) {
        ctx.fillStyle = c.armed ? "#22d3ee" : "#4b5563";
        ctx.beginPath(); ctx.arc(c.x * w, c.y * h, 8, 0, Math.PI * 2); ctx.fill();
      }
      ctx.restore();
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [layoutRef]);
  return (
    <div className="relative h-full w-full">
      <canvas
        ref={canvasRef}
        className="h-full w-full touch-none rounded-xl border border-border bg-surface"
        onPointerMove={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          const x = (e.clientX - r.left) / r.width;
          const y = (e.clientY - r.top) / r.height;
          cursor.current = { x, y, armed: true };
          onCursor(x, y);
        }}
        onPointerLeave={() => { cursor.current = null; }}
      />
      <div className="pointer-events-none absolute left-3 top-2 text-sm text-muted">
        chord <span className="tnum text-text">{chordId}</span>
        <span className="ml-3 text-xs">sweep ↓↑ across the lines — every crossing plucks</span>
      </div>
    </div>
  );
}
