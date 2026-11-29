"use client";
import rough from "roughjs";
import type { PathInfo } from "roughjs/bin/core";
import { useEffect, useMemo, useState } from "react";
import { DEMO_OPS, stateAtSeq, type Author, type DemoShape } from "./demo";
import s from "./landing.module.css";

const W = 560;
const H = 340;
const MAX = DEMO_OPS.length;
export const INK: Record<Author, string> = { A: "#7cc8ff", B: "#ffb86b" };

const gen = rough.generator();
const pathCache = new Map<string, PathInfo[]>();

/* Seed derived from the shape id so a shape never re-rolls its jitter (same trick as the real renderer). */
function seedOf(id: string) {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  return (h >>> 0) % 2 ** 31 || 1;
}

function pathsFor(sh: Exclude<DemoShape, { kind: "text" }>): PathInfo[] {
  const key = JSON.stringify(sh);
  const hit = pathCache.get(key);
  if (hit) return hit;
  const o = { stroke: INK[sh.by], strokeWidth: 2, roughness: 1.2, seed: seedOf(sh.id) };
  let out: PathInfo[] = [];
  switch (sh.kind) {
    case "rect":
      out = gen.toPaths(gen.rectangle(sh.x, sh.y, sh.w, sh.h,
        sh.fill ? { ...o, fill: INK[sh.by], fillStyle: "hachure", hachureGap: 8, fillWeight: 1 } : o));
      break;
    case "circle":
      out = gen.toPaths(gen.circle(sh.cx, sh.cy, sh.r * 2, o));
      break;
    case "arrow": {
      const a = Math.atan2(sh.y2 - sh.y1, sh.x2 - sh.x1);
      const L = 13;
      out = [
        ...gen.toPaths(gen.line(sh.x1, sh.y1, sh.x2, sh.y2, o)),
        ...gen.toPaths(gen.linearPath([
          [sh.x2 - L * Math.cos(a - 0.5), sh.y2 - L * Math.sin(a - 0.5)],
          [sh.x2, sh.y2],
          [sh.x2 - L * Math.cos(a + 0.5), sh.y2 - L * Math.sin(a + 0.5)],
        ], { ...o, roughness: 0.6 })),
      ];
      break;
    }
    case "pencil":
      out = gen.toPaths(sh.sharp
        ? gen.linearPath(sh.points, { ...o, roughness: 0.5 })
        : gen.curve(sh.points, { ...o, roughness: 0.3 }));
      break;
  }
  pathCache.set(key, out);
  return out;
}

function Board({ shapes, who, flash }: { shapes: DemoShape[]; who: Author; flash: number }) {
  return (
    <div className={s.boardCard}>
      <div className={s.boardTab}>
        <i style={{ background: INK[who] }} /> client {who}
        <span>{shapes.length} shapes</span>
      </div>
      <div className={s.boardSurface}>
        {flash > 0 && <span key={flash} className={s.boardFlash} style={{ ["--c" as string]: INK[who === "A" ? "B" : "A"] }} />}
        <svg viewBox={`0 0 ${W} ${H}`} className={s.boardSvg} role="img" aria-label={`Client ${who}'s board with ${shapes.length} shapes`}>
          {shapes.map((sh) =>
            sh.kind === "text" ? (
              <text key={sh.id + sh.text} x={sh.x} y={sh.y} className={s.inkText}
                fill={INK[sh.by]} fontSize={sh.size ?? 26}>{sh.text}</text>
            ) : (
              <g key={JSON.stringify(sh)} className={s.inkIn}>
                {pathsFor(sh).map((p, i) => (
                  <path key={i} d={p.d} stroke={p.stroke} strokeWidth={p.strokeWidth} fill={p.fill ?? "none"}
                    strokeLinecap="round" strokeLinejoin="round" pathLength={1}
                    opacity={p.stroke === INK[sh.by] && p.strokeWidth < 1.5 ? 0.55 : 1} />
                ))}
              </g>
            ),
          )}
        </svg>
      </div>
    </div>
  );
}

type Pkt = { id: number; dir: "fwd" | "rev"; label: string; kind: "op" | "seq" | "ack" };
type Sim = { a: number; b: number; srv: number; cur: number; stage: number; left: Pkt[]; right: Pkt[]; flashA: number; flashB: number };

const START: Sim = { a: 0, b: 0, srv: 0, cur: 1, stage: 0, left: [], right: [], flashA: 0, flashB: 0 };
const STAGE_MS = [420, 560, 160, 560, 620];
let pid = 0;

function step(p: Sim): Sim {
  if (p.cur > MAX) return { ...START };
  const op = DEMO_OPS[p.cur - 1]!;
  const byA = op.by === "A";
  const n = p.cur;
  // left wire joins A and the server; right wire joins the server and B. "fwd" = left-to-right.
  switch (p.stage) {
    case 0: // author applies optimistically
      return { ...p, ...(byA ? { a: n } : { b: n }), stage: 1 };
    case 1: { // op travels to the server
      const pk: Pkt = { id: ++pid, dir: byA ? "fwd" : "rev", label: "op", kind: "op" };
      return { ...p, ...(byA ? { left: [pk] } : { right: [pk] }), stage: 2 };
    }
    case 2: // transaction assigns seq
      return { ...p, srv: n, left: [], right: [], stage: 3 };
    case 3: { // broadcast to the peer, ack to the author
      const out: Pkt = { id: ++pid, dir: byA ? "fwd" : "rev", label: `seq ${n}`, kind: "seq" };
      const ack: Pkt = { id: ++pid, dir: byA ? "rev" : "fwd", label: "ack", kind: "ack" };
      return { ...p, left: [byA ? ack : out], right: [byA ? out : ack], stage: 4 };
    }
    default: // peer folds it in
      return {
        ...p, ...(byA ? { b: n, flashB: p.flashB + 1 } : { a: n, flashA: p.flashA + 1 }),
        left: [], right: [], cur: n + 1, stage: 0,
      };
  }
}

function caption(p: Sim): string {
  const n = p.stage === 0 ? p.cur - 1 : p.cur;
  const op = DEMO_OPS[n - 1];
  if (!op) return "empty log";
  const me = `client ${op.by}`;
  const peer = `client ${op.by === "A" ? "B" : "A"}`;
  switch (p.stage) {
    case 1: return `${me} draws. It shows up instantly, before the server replies.`;
    case 2: return `${op.type} goes over the WebSocket to the server.`;
    case 3: return `A database transaction stamps it seq ${n}.`;
    case 4: return `Broadcast to ${peer}. ${me} gets an ack with its seq.`;
    default: return `${peer} applies seq ${n} with the same reducer.`;
  }
}

export function SyncDemo() {
  const [sim, setSim] = useState<Sim>(START);
  const [playing, setPlaying] = useState(true);
  const [started, setStarted] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => setStarted(true), 900);
    return () => clearTimeout(t);
  }, []);

  useEffect(() => {
    if (!playing || !started) return;
    const ms = sim.cur > MAX ? 3600 : STAGE_MS[sim.stage]!;
    const t = setTimeout(() => setSim(step), ms);
    return () => clearTimeout(t);
  }, [playing, started, sim.cur, sim.stage]);

  const shapesA = useMemo(() => stateAtSeq(DEMO_OPS, sim.a), [sim.a]);
  const shapesB = useMemo(() => stateAtSeq(DEMO_OPS, sim.b), [sim.b]);
  const tape = DEMO_OPS.slice(0, sim.srv).slice(-5).reverse();

  const jump = (n: number) => {
    setPlaying(false);
    setSim({ ...START, a: n, b: n, srv: n, cur: n + 1 });
  };

  return (
    <div className={s.sync}>
      <div className={s.syncStage}>
        <Board shapes={shapesA} who="A" flash={sim.flashA} />

        <div className={s.wire} aria-hidden="true">
          {sim.left.map((pk) => (
            <span key={pk.id} className={`${s.packet} ${s[pk.dir]} ${s[`pk_${pk.kind}`]}`}>{pk.label}</span>
          ))}
        </div>

        <div className={s.server}>
          <div className={s.serverHead}>
            <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true"><rect x="1.5" y="2" width="13" height="5" rx="1.5" fill="none" stroke="currentColor" strokeWidth="1.3" /><rect x="1.5" y="9" width="13" height="5" rx="1.5" fill="none" stroke="currentColor" strokeWidth="1.3" /><circle cx="4.5" cy="4.5" r=".9" fill="currentColor" /><circle cx="4.5" cy="11.5" r=".9" fill="currentColor" /></svg>
            server
          </div>
          <div className={s.seqBox}>
            <span className={s.seqLabel}>seq</span>
            <span key={sim.srv} className={s.seqNum}>{sim.srv}</span>
          </div>
          <ol className={s.tape}>
            {tape.map((op) => (
              <li key={op.seq} className={s.tapeRow}>
                <span className={s.tapeSeq}>{op.seq}</span>
                <span className={s[`t${op.type}`]}>{op.note ?? op.type.toLowerCase()}</span>
                <i style={{ background: INK[op.by] }} />
              </li>
            ))}
            {tape.length === 0 && <li className={s.tapeEmpty}>log is empty</li>}
          </ol>
        </div>

        <div className={s.wire} aria-hidden="true">
          {sim.right.map((pk) => (
            <span key={pk.id} className={`${s.packet} ${s[pk.dir]} ${s[`pk_${pk.kind}`]}`}>{pk.label}</span>
          ))}
        </div>

        <Board shapes={shapesB} who="B" flash={sim.flashB} />
      </div>

      <div className={s.controls}>
        <button type="button" className={s.play} aria-label={playing ? "Pause" : "Play"} onClick={() => {
          if (!playing && sim.srv >= MAX) setSim(START);
          else if (!playing) setSim((p) => ({ ...p, a: p.srv, b: p.srv, cur: p.srv + 1, stage: 0 }));
          setStarted(true);
          setPlaying((v) => !v);
        }}>
          {playing ? (
            <svg width="14" height="14" viewBox="0 0 14 14"><rect x="2" y="1" width="3.5" height="12" rx="1" fill="currentColor" /><rect x="8.5" y="1" width="3.5" height="12" rx="1" fill="currentColor" /></svg>
          ) : (
            <svg width="14" height="14" viewBox="0 0 14 14"><path d="M3 1.5v11l9-5.5z" fill="currentColor" /></svg>
          )}
        </button>
        <div className={s.rangeWrap}>
          <input type="range" min={0} max={MAX} value={sim.srv} className={s.range}
            style={{ ["--p" as string]: `${(sim.srv / MAX) * 100}%` }}
            onChange={(e) => jump(Number(e.target.value))} aria-label="Scrub through the operation log" />
          <div className={s.caption} key={playing ? `${sim.cur}-${sim.stage}` : "paused"}>
            {playing
              ? caption(sim)
              : <>Time-travel: both boards show <code>stateAtSeq(ops, {sim.srv})</code>. Press play to go live.</>}
          </div>
        </div>
        <span className={playing ? s.badgeLive : s.badgeTravel}>{playing ? "live" : `seq ${sim.srv}`}</span>
      </div>
    </div>
  );
}
