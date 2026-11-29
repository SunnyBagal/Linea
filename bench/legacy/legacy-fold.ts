// legacy-fold.ts — the PRE-OPTIMIZATION hydration fold, extracted from git
// history (code only, no branch switching). Provenance:
//
//   commit d770340 ("Finally done") = 868f3f8^
//   - applyOp: apps/web/lib/canvas/canvas.ts — extracted VERBATIM below.
//     (Byte-identical to the applyOp still exported at HEAD; verified by diff.)
//   - the fold itself: apps/web/app/components/canvas/CanvasBoard.tsx, loadOps():
//         let shapes: Shape[] = [];
//         for (const op of ops) shapes = applyOp(shapes, op);
//     i.e. a per-op fold where CREATE spreads the whole array, UPDATE maps it,
//     DELETE filters it -> O(n * live-set) ~ O(n^2) overall.
//
// legacyFold() below reproduces that loop exactly, calling the extracted
// applyOp. Nothing here is reconstructed from imagination.

import type { Shape } from "@repo/common/types";
import type { CanvasOp } from "../../apps/web/lib/canvas/types";

// --- BEGIN verbatim extract: applyOp @ d770340 (apps/web/lib/canvas/canvas.ts)
export function applyOp(shapes: Shape[], op: CanvasOp): Shape[] {
  if (op.opType === "CREATE"){
    const next = op.payload;
    if (!next) {
      return shapes;
    }
    if (shapes.some((s) => s.id === op.shapeId)) {
      return shapes;
    }
    return [...shapes, next];
  }

  if (op.opType === "UPDATE") {
    const next = op.payload;
    if (!next) {
      return shapes;
    }
    return shapes.map((s) => (s.id === op.shapeId ? next : s));
  }

  if (op.opType === "DELETE"){
    return shapes.filter((s) => s.id !== op.shapeId);
  }
  return shapes;

}
// --- END verbatim extract

// The hydration loop as written in CanvasBoard.tsx @ d770340.
export function legacyFold(ops: CanvasOp[]): Shape[] {
  let shapes: Shape[] = [];
  for (const op of ops) shapes = applyOp(shapes, op);
  return shapes;
}
