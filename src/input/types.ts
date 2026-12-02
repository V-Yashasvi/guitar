/** Input adapters convert devices into pointers understood by both panels. */
import type { Pointer, PointerSource } from "../domain/types";
export interface InputAdapter {
  readonly id: PointerSource | "combined";
  start(): Promise<void> | void;
  stop(): void;
  onPointers(cb: (p: Pointer[], tMono: number) => void): () => void;
}
export type { Pointer, PointerSource };
