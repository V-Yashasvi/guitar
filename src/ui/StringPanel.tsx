/**
 * String panel canvas (M0): six lines + ghost cursor + stroke trail (§7.6).
 * Canvas-drawn at 60fps; React only re-renders the readout header.
 * Pointer -> normalized coords; layout derived from canvas size.
 */
import { useEffect, useRef } from "react";
import { BEGINNER_CHORD_IDS, requireChord } from "../domain/chords/chordData";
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
}
export function StringPanel({ onCursor, layoutRef }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const chordId = useAppStore((s) => s.chordId);
  const lastStroke = useAppStore((s) => s.lastStroke);
  const cursor = useRef<{ x: number; y: number; armed: boolean } | null>(null);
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
export function ChordPicker() {
  const chordId = useAppStore((s) => s.chordId);
  const setChord = useAppStore((s) => s.setChord);
  return (
    <div className="flex flex-wrap gap-2">
      {BEGINNER_CHORD_IDS.map((id) => (
        <button
          key={id}
          onClick={() => setChord(id)}
          className={`rounded-lg border px-3 py-1.5 font-mono text-sm ${
            id === chordId
              ? "border-accent bg-accent/15 text-text"
              : "border-border bg-surface text-muted hover:text-text"
          }`}
        >
          {id}
        </button>
      ))}
    </div>
  );
}
