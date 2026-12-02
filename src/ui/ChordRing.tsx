/**
 * Chord ring canvas: seven segments with major/minor lanes and dwell selection.
 * Canvas-drawn; React only re-renders the centre readout.
 * The dwell brain lives in the shared RingController: the mouse here and the
 * LEFT HAND from App both go through controller.feed, so they behave the same.
 */
import { useEffect, useRef } from "react";
import { getChord } from "../domain/chords/chordData";
import {
  defaultRingGeometry,
  ringCandidate,
  ringSlots,
} from "../domain/panels/ringPanel";
import type {
  Pointer,
  RingGeometry,
  RingLane,
} from "../domain/types";
import type { RingController } from "../domain/panels/ringController";
import { useAppStore } from "../store/useAppStore";
import { drawHandSkeleton, type HandOverlay } from "../tracking/skeletonDraw";

export const TAU = Math.PI * 2;
const SLOTS = ringSlots("key", "C");

/** Square dial centred in the rect; radii in height-normalized units. */
export function geometryForRect(w: number, h: number, segments: number): RingGeometry {
  const base = defaultRingGeometry(segments);
  const aspect = w > 0 && h > 0 ? w / h : 1;
  return { ...base, cx: 0.5, cy: 0.5, rOuter: Math.min(0.36, 0.36 * aspect) };
}

interface Props {
  /** Shared dwell brain: mouse here, hand-left from App, both latch the same. */
  controller: RingController;
  onPointer?: (p: Pointer) => void;
  /** App registers the external (hand) entry point once, on mount. */
  onApi?: (api: {
    feedExternal: (x: number, y: number, t: number, armed: boolean) => void;
    clearExternal: () => void;
  }) => void;
  handRef?: { current: HandOverlay | null };
}

function latch(chordId: string): void {
  if (getChord(chordId)) useAppStore.getState().setChord(chordId);
}

export function ChordRing({ controller, onPointer, onApi, handRef }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const chordId = useAppStore((s) => s.chordId);
  const slots = SLOTS;
  const segments = 7;
  const geoRef = useRef<RingGeometry>(defaultRingGeometry(segments));
  const cursor = useRef<{ x: number; y: number; hand?: boolean } | null>(null);

  // Keep the shared controller's slot map in sync with its fixed C-key layout.
  useEffect(() => {
    controller.setSlots(slots, useAppStore.getState().chordId);
  }, [slots, controller]);

  // External (hand) entry: same candidate -> feed -> latch path as the mouse.
  useEffect(() => {
    onApi?.({
      feedExternal: (x, y, t, armed) => {
        cursor.current = { x, y, hand: true };
        const cand = ringCandidate(x, y, armed, geoRef.current);
        const latched = controller.feed(
          cand as { segment: number; lane: RingLane } | null,
          t,
        );
        if (latched) latch(latched.chordId);
      },
      clearExternal: () => { cursor.current = null; },
    });
    return () => onApi?.({ feedExternal: () => {}, clearExternal: () => {} });
  }, [controller, onApi]);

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
      const dwell = controller.state;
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
        const px = c.x * w, py = c.y * h;
        if (c.hand) {
          // Always-on glowing crosshair: "your finger is HERE on the ring".
          ctx.save();
          ctx.strokeStyle = "rgba(34,211,238,0.35)";
          ctx.lineWidth = 1;
          ctx.setLineDash([4, 4]);
          ctx.beginPath();
          ctx.moveTo(0, py); ctx.lineTo(w, py);   // horizontal guide
          ctx.moveTo(px, 0); ctx.lineTo(px, h);   // vertical guide
          ctx.stroke();
          ctx.setLineDash([]);
          // Outer glow halo.
          const halo = ctx.createRadialGradient(px, py, 0, px, py, 18);
          halo.addColorStop(0, "rgba(34,211,238,0.55)");
          halo.addColorStop(1, "rgba(34,211,238,0)");
          ctx.fillStyle = halo;
          ctx.beginPath(); ctx.arc(px, py, 18, 0, TAU); ctx.fill();
          ctx.restore();
        }
        ctx.beginPath();
        ctx.arc(px, py, c.hand ? 7 : 6, 0, TAU);
        ctx.fillStyle = "#22d3ee";
        ctx.fill();
        if (c.hand) {
          ctx.strokeStyle = "#ffffff";
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(px, py, 7, 0, TAU);
          ctx.stroke();
        }
      }
      const hand = handRef?.current;
      if (hand) {
        drawHandSkeleton(ctx, hand.points, {
          w, h, role: "C", armed: hand.armed,
          strokeDir: hand.strokeDir, leadingFinger: hand.leadingFinger,
        });
      }
      ctx.restore();
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [handRef, segments, slots]);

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
          const latched = controller.feed(cand, performance.now());
          if (latched && latched.chordId !== useAppStore.getState().chordId) {
            latch(latched.chordId);
          }
          onPointer?.({
            id: "mouse", x, y, vx: 0, vy: 0, z: 0,
            armed: true, confidence: 1, tMono: performance.now(),
          });
        }}
        onPointerLeave={() => {
          cursor.current = null;
          controller.feed(null, performance.now());
        }}
      />
      <div className="pointer-events-none absolute left-3 top-2 text-sm text-muted">
        chord <span className="tnum text-text">{chordId}</span>
        <span className="ml-2 text-xs">point with your left index finger to choose</span>
      </div>
    </div>
  );
}
