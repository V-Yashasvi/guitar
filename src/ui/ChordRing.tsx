/**
 * Chord ring canvas (M1): N segments x 2 lanes, dwell-to-latch (PLAN_V2 §6).
 * Canvas-drawn; React only re-renders the centre readout.
 * In M1 the same mouse drives both panels (role switches by panel, tabs in M3).
 */
import { useEffect, useMemo, useRef } from "react";
import { getChord } from "../domain/chords/chordData";
import { RING_DEFAULTS } from "../domain/constants";
import {
  createRingDwell,
  defaultRingGeometry,
  ringCandidate,
  ringSlots,
  updateRingDwell,
  type RingDwellState,
} from "../domain/panels/ringPanel";
import type { Pointer, RingGeometry, RingSelection } from "../domain/types";
import { useAppStore } from "../store/useAppStore";

export const TAU = Math.PI * 2;

/** Square dial centred in the rect; radii in height-normalized units. */
export function geometryForRect(w: number, h: number, segments: number): RingGeometry {
  const base = defaultRingGeometry(segments);
  const aspect = w > 0 && h > 0 ? w / h : 1;
  return { ...base, cx: 0.5, cy: 0.5, rOuter: Math.min(0.46, 0.46 * aspect) };
}

interface Props {
  onPointer: (p: Pointer) => void;
}

export function ChordRing({ onPointer }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const ringMode = useAppStore((s) => s.ringMode);
  const ringKey = useAppStore((s) => s.ringKey);
  const chordId = useAppStore((s) => s.chordId);
  const slots = useMemo(() => ringSlots(ringMode, ringKey), [ringMode, ringKey]);
  const segments = ringMode === "key" ? 7 : 12;
  const geoRef = useRef<RingGeometry>(defaultRingGeometry(segments));
  const dwellRef = useRef<RingDwellState | null>(null);
  const cursor = useRef<{ x: number; y: number } | null>(null);

  // Reseed dwell when the slot map changes; keep the selection when possible.
  useEffect(() => {
    const prev = dwellRef.current?.committed;
    const keep =
      prev && slots.some((s) => s.chordId === prev.chordId) ? prev : slots[0]!;
    dwellRef.current = createRingDwell(keep);
  }, [slots]);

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
      const geo = geometryForRect(r.width, r.height, segments);
      geoRef.current = geo;
      const dwell = dwellRef.current;
      const cur = useAppStore.getState().chordId;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.save();
      ctx.scale(dpr, dpr);
      const w = r.width, h = r.height;
      const cx = geo.cx * w, cy = geo.cy * h;
      const unit = h;
      const step = TAU / segments;
      for (const slot of slots) {
        const mid = slot.segment * step + geo.rotation;
        const a0 = -Math.PI / 2 + mid - step / 2;
        const a1 = -Math.PI / 2 + mid + step / 2;
        const rO = (slot.lane === 0 ? geo.rOuter : geo.rMid) * unit;
        const rI = (slot.lane === 0 ? geo.rMid : geo.rInner) * unit;
        const isCur = slot.chordId === cur;
        const isCand =
          dwell?.candidate?.segment === slot.segment &&
          dwell?.candidate?.lane === slot.lane;
        ctx.beginPath();
        ctx.arc(cx, cy, rO, a0, a1);
        ctx.arc(cx, cy, rI, a1, a0, true);
        ctx.closePath();
        ctx.fillStyle = isCur
          ? "rgba(245,158,11,0.32)"
          : isCand
            ? "rgba(34,211,238,0.22)"
            : slot.lane === 0
              ? "rgba(58,67,80,0.5)"
              : "rgba(46,53,64,0.5)";
        ctx.fill();
        ctx.strokeStyle = isCur ? "#f59e0b" : "#232b36";
        ctx.lineWidth = isCur ? 2 : 1;
        ctx.stroke();
        const rL = (rO + rI) / 2;
        const lx = cx + rL * Math.cos((a0 + a1) / 2);
        const ly = cy + rL * Math.sin((a0 + a1) / 2);
        ctx.fillStyle = isCur ? "#fbbf24" : "#9aa4b2";
        ctx.font = `${slot.lane === 0 ? 13 : 11}px ui-monospace, monospace`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(slot.chordId, lx, ly);
      }
      ctx.beginPath();
      ctx.arc(cx, cy, geo.rDead * unit, 0, TAU);
      ctx.fillStyle = "#11161d";
      ctx.fill();
      ctx.strokeStyle = "#232b36";
      ctx.stroke();
      const c = cursor.current;
      if (c && dwell && dwell.progress > 0) {
        ctx.beginPath();
        ctx.arc(c.x * w, c.y * h, 14, -Math.PI / 2, -Math.PI / 2 + dwell.progress * TAU);
        ctx.strokeStyle = "#22d3ee";
        ctx.lineWidth = 3;
        ctx.stroke();
      }
      if (c) {
        ctx.beginPath();
        ctx.arc(c.x * w, c.y * h, 6, 0, TAU);
        ctx.fillStyle = "#22d3ee";
        ctx.fill();
      }
      ctx.restore();
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [segments, slots]);

  return (
    <div className="relative h-full w-full">
      <canvas
        ref={canvasRef}
        className="h-full w-full touch-none rounded-xl border border-border bg-surface"
        onPointerMove={(e) => {
          const el = e.currentTarget;
          const r = el.getBoundingClientRect();
          const x = (e.clientX - r.left) / r.width;
          const y = (e.clientY - r.top) / r.height;
          cursor.current = { x, y };
          const cand = ringCandidate(x, y, true, geoRef.current);
          const dwell = dwellRef.current;
          if (!dwell) return;
          const latched = updateRingDwell(dwell, cand, slots, performance.now(), RING_DEFAULTS);
          if (latched && latched.chordId !== useAppStore.getState().chordId) {
            const next: RingSelection = getChord(latched.chordId)
              ? latched
              : { ...latched, chordId: useAppStore.getState().chordId };
            useAppStore.getState().setChord(next.chordId);
          }
          onPointer({
            id: "mouse", x, y, vx: 0, vy: 0, z: 0,
            armed: true, confidence: 1, tMono: performance.now(),
          });
        }}
        onPointerLeave={() => {
          cursor.current = null;
          const dwell = dwellRef.current;
          if (dwell) updateRingDwell(dwell, null, slots, performance.now(), RING_DEFAULTS);
        }}
      />
      <div className="pointer-events-none absolute left-3 top-2 text-sm text-muted">
        chord <span className="tnum text-text">{chordId}</span>
        <span className="ml-2 text-xs">hover 240 ms to latch</span>
      </div>
    </div>
  );
}
