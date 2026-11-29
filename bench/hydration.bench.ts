// hydration.bench.ts — hydration fold scaling benchmark (TASK A).
//
// Measures ONLY the in-memory fold of an op log into canvas state — the exact
// function the client runs on reload hydration (foldOps, CanvasBoard.tsx
// loadOps) — against deterministic synthetic op logs. No DB, no network.
//
//   sizes    : 1k / 5k / 10k / 50k / 100k ops (legacy capped to 1k/5k/10k)
//   op mix   : OpGenerator (bench/op-gen.ts) — CREATE/UPDATE(move)/DELETE plus
//              ~10% compensating-op undos, ShapeSchema-valid payloads, fixed
//              seed 0x1117ea -> byte-identical logs on every run
//   timing   : 5 warm-up runs (discarded), 20 measured runs,
//              process.hrtime.bigint(); reports median/p95/min/max
//   correct  : foldOps output must deep-equal a naive reference fold
//              (ops.reduce(applyOp, [])) or the whole benchmark ABORTS
//   legacy   : bench/legacy/legacy-fold.ts (extracted from commit d770340),
//              wall-clock capped at 60s per size — partial runs reported as such
//   fit      : least-squares slope of log(median) vs log(n) per implementation
//
// Run:  pnpm --filter bench hydration
// Raw output: bench/results/<sha>/hydration-raw.json (written by this script)

import { execSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { cpus, totalmem, release, arch } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import type { Shape } from "@repo/common/types";
import { applyOp, foldOps } from "../apps/web/lib/canvas/canvas";
import type { CanvasOp } from "../apps/web/lib/canvas/types";
import { OpGenerator } from "./op-gen";
import { legacyFold } from "./legacy/legacy-fold";

const SIZES = [1_000, 5_000, 10_000, 50_000, 100_000];
const LEGACY_SIZES = [1_000, 5_000, 10_000];
const WARMUPS = 5;
const RUNS = 20;
const LEGACY_CAP_MS = 60_000;
const SEED = 0x1117ea;

const __dir = dirname(fileURLToPath(import.meta.url));

// --- deterministic log generation -------------------------------------------
function generateLog(n: number): CanvasOp[] {
  const gen = new OpGenerator(SEED);
  const ops: CanvasOp[] = [];
  for (let i = 0; i < n; i++) {
    const op = gen.next();
    ops.push({ opType: op.opType, shapeId: op.shapeId, payload: op.payload, seq: i + 1 });
  }
  return ops;
}

// Naive reference fold — the semantic ground truth per applyOp.
function referenceFold(ops: CanvasOp[]): Shape[] {
  return ops.reduce<Shape[]>((shapes, op) => applyOp(shapes, op), []);
}

function deepEqualShapes(a: Shape[], b: Shape[]): string | null {
  if (a.length !== b.length) return `length mismatch: ${a.length} vs ${b.length}`;
  for (let i = 0; i < a.length; i++) {
    if (JSON.stringify(a[i]) !== JSON.stringify(b[i])) return `element ${i} differs`;
  }
  return null;
}

// --- timing ------------------------------------------------------------------
interface Stats {
  n: number;
  runs: number;
  warmups: number;
  medianMs: number;
  p95Ms: number;
  minMs: number;
  maxMs: number;
  capped: boolean;
  samplesMs: number[];
}

function median(sorted: number[]): number {
  const m = sorted.length;
  return m % 2 === 1 ? sorted[(m - 1) / 2]! : (sorted[m / 2 - 1]! + sorted[m / 2]!) / 2;
}
function p95(sorted: number[]): number {
  return sorted[Math.min(sorted.length - 1, Math.ceil(0.95 * sorted.length) - 1)]!;
}

// sink prevents dead-code elimination of the fold result.
let sink = 0;

function bench(fold: (ops: CanvasOp[]) => Shape[], ops: CanvasOp[], capMs: number | null): Stats {
  const wallStart = process.hrtime.bigint();
  const elapsedMs = () => Number(process.hrtime.bigint() - wallStart) / 1e6;

  let warmups = 0;
  for (let i = 0; i < WARMUPS; i++) {
    if (capMs !== null && elapsedMs() > capMs) break;
    sink += fold(ops).length;
    warmups++;
  }
  const samples: number[] = [];
  for (let i = 0; i < RUNS; i++) {
    if (capMs !== null && elapsedMs() > capMs) break;
    const t0 = process.hrtime.bigint();
    sink += fold(ops).length;
    samples.push(Number(process.hrtime.bigint() - t0) / 1e6);
  }
  const capped = samples.length < RUNS;
  const sorted = [...samples].sort((x, y) => x - y);
  return {
    n: ops.length,
    runs: samples.length,
    warmups,
    medianMs: sorted.length ? median(sorted) : NaN,
    p95Ms: sorted.length ? p95(sorted) : NaN,
    minMs: sorted.length ? sorted[0]! : NaN,
    maxMs: sorted.length ? sorted[sorted.length - 1]! : NaN,
    capped,
    samplesMs: samples,
  };
}

// Least-squares slope of log(median) vs log(n). Slope ~1 => O(n), ~2 => O(n^2).
function logLogSlope(points: { n: number; medianMs: number }[]): number {
  const pts = points.filter((p) => Number.isFinite(p.medianMs) && p.medianMs > 0);
  if (pts.length < 2) return NaN;
  const xs = pts.map((p) => Math.log(p.n));
  const ys = pts.map((p) => Math.log(p.medianMs));
  const mx = xs.reduce((a, b) => a + b, 0) / xs.length;
  const my = ys.reduce((a, b) => a + b, 0) / ys.length;
  let num = 0;
  let den = 0;
  for (let i = 0; i < xs.length; i++) {
    num += (xs[i]! - mx) * (ys[i]! - my);
    den += (xs[i]! - mx) ** 2;
  }
  return num / den;
}

function hardwareSnapshot() {
  let cpu = cpus()[0]?.model ?? "unknown";
  let osVer = `${process.platform} ${release()}`;
  try {
    cpu = execSync("sysctl -n machdep.cpu.brand_string").toString().trim();
    osVer = "macOS " + execSync("sw_vers -productVersion").toString().trim() + ` (Darwin ${release()})`;
  } catch {
    /* non-macOS: keep os.cpus() values */
  }
  return {
    cpu,
    cores: cpus().length,
    ramGB: Math.round(totalmem() / 1024 ** 3),
    os: osVer,
    arch: arch(),
    node: process.version,
  };
}

const fmt = (x: number) => (Number.isFinite(x) ? x.toFixed(3) : "n/a");

function main() {
  const sha = execSync("git rev-parse HEAD", { cwd: __dir }).toString().trim();
  const hw = hardwareSnapshot();
  console.log(`hydration fold benchmark  @ ${sha.slice(0, 7)}`);
  console.log(`  ${hw.cpu} | ${hw.cores} cores | ${hw.ramGB} GB | ${hw.os} | node ${hw.node}`);
  console.log(`  seed ${SEED} | ${WARMUPS} warmups + ${RUNS} runs | clock process.hrtime.bigint()\n`);

  // 1) generate logs + correctness gate (foldOps vs naive reference fold)
  console.log("correctness gate: foldOps(ops) must deep-equal ops.reduce(applyOp, [])");
  const logs = new Map<number, CanvasOp[]>();
  for (const n of SIZES) {
    const ops = generateLog(n);
    logs.set(n, ops);
    const err = deepEqualShapes(foldOps(ops), referenceFold(ops));
    if (err) {
      console.error(`  ${n} ops: FAIL — ${err}\nABORTING: reduced state diverges from reference.`);
      process.exit(1);
    }
    console.log(`  ${String(n).padStart(6)} ops: PASS (${foldOps(ops).length} live shapes)`);
  }
  // legacyFold must agree too (same semantics, different cost curve)
  for (const n of LEGACY_SIZES) {
    const ops = logs.get(n)!;
    const err = deepEqualShapes(legacyFold(ops), referenceFold(ops));
    if (err) {
      console.error(`  legacy ${n} ops: FAIL — ${err}\nABORTING.`);
      process.exit(1);
    }
  }
  console.log("  legacy fold agrees at 1k/5k/10k: PASS\n");

  // 2) current foldOps at all sizes
  console.log("current foldOps (O(n) Map fold) — ms per full fold");
  console.log("       n |   median |      p95 |      min |      max | runs");
  const current: Stats[] = [];
  for (const n of SIZES) {
    const s = bench(foldOps, logs.get(n)!, null);
    current.push(s);
    console.log(
      `  ${String(n).padStart(6)} | ${fmt(s.medianMs).padStart(8)} | ${fmt(s.p95Ms).padStart(8)} | ${fmt(s.minMs).padStart(8)} | ${fmt(s.maxMs).padStart(8)} | ${s.runs}`,
    );
  }

  // 3) legacy fold (from d770340) at 1k/5k/10k, 60s cap per size
  console.log("\nlegacy fold (per-op applyOp loop @ d770340) — ms per full fold, 60s cap/size");
  console.log("       n |   median |      p95 |      min |      max | runs");
  const legacy: Stats[] = [];
  for (const n of LEGACY_SIZES) {
    const s = bench(legacyFold, logs.get(n)!, LEGACY_CAP_MS);
    legacy.push(s);
    console.log(
      `  ${String(n).padStart(6)} | ${fmt(s.medianMs).padStart(8)} | ${fmt(s.p95Ms).padStart(8)} | ${fmt(s.minMs).padStart(8)} | ${fmt(s.maxMs).padStart(8)} | ${s.runs}${s.capped ? " (CAPPED at 60s)" : ""}`,
    );
  }

  // 4) log-log slope fit
  const slopeCurrent = logLogSlope(current);
  const slopeLegacy = logLogSlope(legacy);
  console.log(`\nlog-log slope (median vs n): foldOps ${fmt(slopeCurrent)}  (1.0 = O(n))`);
  console.log(`log-log slope (median vs n): legacy  ${fmt(slopeLegacy)}  (2.0 = O(n^2))`);

  // 5) raw output
  const outDir = join(__dir, "results", sha);
  mkdirSync(outDir, { recursive: true });
  const raw = {
    task: "A-hydration-fold",
    sha,
    date: new Date().toISOString(),
    hardware: hw,
    config: { sizes: SIZES, legacySizes: LEGACY_SIZES, warmups: WARMUPS, runs: RUNS, seed: SEED, legacyCapMs: LEGACY_CAP_MS, clock: "process.hrtime.bigint()" },
    correctness: "foldOps and legacyFold deep-equal ops.reduce(applyOp, []) at all tested sizes",
    current,
    legacy,
    slopes: { foldOps: slopeCurrent, legacy: slopeLegacy },
    sink,
  };
  const outFile = join(outDir, "hydration-raw.json");
  writeFileSync(outFile, JSON.stringify(raw, null, 2));
  console.log(`\nraw results -> ${outFile}`);
}

main();
