/**
 * Input adapters: every device becomes Pointer[] (PLAN_V2 §5.2, §12.2).
 * Panels consume Pointers and never know which device produced them (§12.3).
 */
import type { Pointer, PointerSource } from "../domain/types";
export interface InputAdapter {
  readonly id: PointerSource | "combined";
  start(): Promise<void> | void;
  stop(): void;
  onPointers(cb: (p: Pointer[], tMono: number) => void): () => void;
}
export type { Pointer, PointerSource };
