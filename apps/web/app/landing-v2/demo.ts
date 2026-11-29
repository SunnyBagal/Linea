/* Scripted operation log for the landing-page demo.
   Mirrors Linea's model: state = ops.filter(op => op.seq <= N).reduce(applyOp, []). */

export type Author = "A" | "B";
export type OpType = "CREATE" | "UPDATE" | "DELETE";

export type DemoShape =
  | { id: string; kind: "rect"; x: number; y: number; w: number; h: number; fill?: boolean; by: Author }
  | { id: string; kind: "circle"; cx: number; cy: number; r: number; by: Author }
  | { id: string; kind: "arrow"; x1: number; y1: number; x2: number; y2: number; by: Author }
  | { id: string; kind: "text"; x: number; y: number; text: string; size?: number; by: Author }
  | { id: string; kind: "pencil"; points: [number, number][]; sharp?: boolean; by: Author };

export type DemoOp = {
  seq: number;
  type: OpType;
  shapeId: string;
  by: Author;
  payload: DemoShape | null;
  note?: string;
};

function star(cx: number, cy: number, R: number, r: number): [number, number][] {
  const pts: [number, number][] = [];
  for (let i = 0; i <= 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const rad = i % 2 === 0 ? R : r;
    pts.push([cx + Math.cos(a) * rad, cy + Math.sin(a) * rad]);
  }
  return pts;
}

function wave(x0: number, x1: number, y: number): [number, number][] {
  const pts: [number, number][] = [];
  for (let x = x0; x <= x1; x += 10) pts.push([x, y + Math.sin((x - x0) / 14) * 3]);
  return pts;
}

const STAR = star(95, 62, 26, 11);

const raw: Omit<DemoOp, "seq">[] = [
  { type: "CREATE", shapeId: "r_idea", by: "A", payload: { id: "r_idea", kind: "rect", x: 30, y: 122, w: 130, h: 62, by: "A" } },
  { type: "CREATE", shapeId: "t_idea", by: "A", payload: { id: "t_idea", kind: "text", x: 95, y: 153, text: "idea", by: "A" } },
  { type: "CREATE", shapeId: "r_sketch", by: "B", payload: { id: "r_sketch", kind: "rect", x: 215, y: 122, w: 130, h: 62, by: "B" } },
  { type: "CREATE", shapeId: "t_sketch", by: "B", payload: { id: "t_sketch", kind: "text", x: 280, y: 153, text: "sketch", by: "B" } },
  { type: "CREATE", shapeId: "a_1", by: "A", payload: { id: "a_1", kind: "arrow", x1: 166, y1: 153, x2: 208, y2: 153, by: "A" } },
  { type: "CREATE", shapeId: "c_ship", by: "B", payload: { id: "c_ship", kind: "circle", cx: 462, cy: 153, r: 50, by: "B" } },
  { type: "CREATE", shapeId: "t_ship", by: "B", payload: { id: "t_ship", kind: "text", x: 462, y: 153, text: "ship", by: "B" } },
  { type: "CREATE", shapeId: "a_2", by: "A", payload: { id: "a_2", kind: "arrow", x1: 351, y1: 153, x2: 404, y2: 153, by: "A" } },
  { type: "CREATE", shapeId: "p_star", by: "A", payload: { id: "p_star", kind: "pencil", points: STAR, sharp: true, by: "A" } },
  { type: "DELETE", shapeId: "p_star", by: "A", payload: null },
  { type: "CREATE", shapeId: "p_star", by: "A", note: "undo", payload: { id: "p_star", kind: "pencil", points: STAR, sharp: true, by: "A" } },
  { type: "UPDATE", shapeId: "r_sketch", by: "B", payload: { id: "r_sketch", kind: "rect", x: 215, y: 122, w: 130, h: 62, fill: true, by: "B" } },
  { type: "CREATE", shapeId: "t_note", by: "A", payload: { id: "t_note", kind: "text", x: 250, y: 262, text: "v1 by friday?", size: 22, by: "A" } },
  { type: "CREATE", shapeId: "p_under", by: "A", payload: { id: "p_under", kind: "pencil", points: wave(176, 324, 284), by: "A" } },
  { type: "CREATE", shapeId: "a_3", by: "B", payload: { id: "a_3", kind: "arrow", x1: 348, y1: 258, x2: 428, y2: 205, by: "B" } },
  { type: "UPDATE", shapeId: "t_ship", by: "B", payload: { id: "t_ship", kind: "text", x: 462, y: 153, text: "ship!", by: "B" } },
  { type: "UPDATE", shapeId: "t_note", by: "A", payload: { id: "t_note", kind: "text", x: 250, y: 262, text: "v1 by friday!", size: 22, by: "A" } },
];

export const DEMO_OPS: DemoOp[] = raw.map((op, i) => ({ ...op, seq: i + 1 }));

/* Same semantics as Linea's applyOp: CREATE is idempotent, UPDATE replaces by id, DELETE filters. */
export function applyOp(shapes: DemoShape[], op: DemoOp): DemoShape[] {
  switch (op.type) {
    case "CREATE":
      if (!op.payload || shapes.some((s) => s.id === op.shapeId)) return shapes;
      return [...shapes, op.payload];
    case "UPDATE": {
      const next = op.payload;
      if (!next) return shapes;
      return shapes.map((s) => (s.id === op.shapeId ? next : s));
    }
    case "DELETE":
      return shapes.filter((s) => s.id !== op.shapeId);
  }
}

export function stateAtSeq(ops: DemoOp[], maxSeq: number): DemoShape[] {
  return ops.filter((op) => op.seq <= maxSeq).reduce(applyOp, [] as DemoShape[]);
}
