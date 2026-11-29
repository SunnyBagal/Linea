// analyze-sync.ts — aggregates bench/results/<sha>/sync-load-raw.jsonl and the
// --instrument capture files into the tables used by sync-report.md.
// Read-only: prints to stdout, writes nothing.
// Run:  npx tsx analyze-sync.ts <sha>

import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const __dir = dirname(fileURLToPath(import.meta.url));
const sha = process.argv[2];
if (!sha) throw new Error("usage: tsx analyze-sync.ts <sha>");
const dir = join(__dir, "results", sha);

interface Row {
  label: string;
  clients: number;
  targetRate: number;
  achievedThroughput: number;
  achievedSendRate: number;
  p50: number;
  p95: number;
  p99: number;
  maxLatency: number;
  dropped: number;
  outOfOrder: number;
  duplicates: number;
  errorFrames: number;
  opAcks: number;
  opAcksProbe?: number;
  opAcksWarmup?: number;
  opAcksMeasured?: number;
  sentMeasured: number;
  harnessVersion?: number;
  runTag?: string;
  date: string;
}

const rows: Row[] = readFileSync(join(dir, "sync-load-raw.jsonl"), "utf8")
  .trim()
  .split("\n")
  .map((l) => JSON.parse(l));

const f = (x: number, d = 1) => (Number.isFinite(x) ? x.toFixed(d) : "n/a");
const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length;
  return m % 2 ? s[(m - 1) / 2]! : (s[m / 2 - 1]! + s[m / 2]!) / 2;
};

console.log("=== SWEEP MATRIX (label=sweep, harness v1/v2) ===");
console.log("| clients | target | achieved thr | p50 | p95 | p99 | drops | ooo | dup | errs |");
console.log("|---|---|---|---|---|---|---|---|---|---|");
for (const r of rows.filter((r) => r.label === "sweep" || r.label === undefined)) {
  console.log(
    `| ${r.clients} | ${r.targetRate} | ${f(r.achievedThroughput)} | ${f(r.p50)} | ${f(r.p95)} | ${f(r.p99)} | ${r.dropped} | ${r.outOfOrder} | ${r.duplicates} | ${r.errorFrames} |`,
  );
}

console.log("\n=== AUDIT CELL (label=audit) ===");
for (const r of rows.filter((r) => r.label === "audit")) {
  console.log(
    `c${r.clients}@${r.targetRate}: thr=${f(r.achievedThroughput)} p50=${f(r.p50)} p95=${f(r.p95)} p99=${f(r.p99)} | acks total=${r.opAcks} probe=${r.opAcksProbe} warmup=${r.opAcksWarmup} measured=${r.opAcksMeasured} | sentMeasured=${r.sentMeasured}`,
  );
}

console.log("\n=== CONFIRMATION WINDOWS (labels confirm/confirm2/taske) ===");
const groups = new Map<string, Row[]>();
for (const r of rows.filter((r) => ["confirm", "confirm2", "taske"].includes(r.label))) {
  const k = `c${r.clients}@${r.targetRate}`;
  groups.set(k, [...(groups.get(k) ?? []), r]);
}
for (const [k, g] of groups) {
  console.log(`\n${k} — ${g.length} windows:`);
  for (const r of g)
    console.log(
      `  [${r.label}${r.runTag ? "/" + r.runTag : ""}] thr=${f(r.achievedThroughput)} p50=${f(r.p50)} p95=${f(r.p95)} p99=${f(r.p99)} max=${f(r.maxLatency)} drops=${r.dropped} ooo=${r.outOfOrder} dup=${r.duplicates} errs=${r.errorFrames}`,
    );
  const confirmOnly = g.filter((r) => r.label !== "taske");
  if (confirmOnly.length >= 3) {
    console.log(
      `  MEDIAN-of-${confirmOnly.length}: thr=${f(median(confirmOnly.map((r) => r.achievedThroughput)))} p50=${f(median(confirmOnly.map((r) => r.p50)))} p95=${f(median(confirmOnly.map((r) => r.p95)))} p99=${f(median(confirmOnly.map((r) => r.p99)))}`,
    );
    const p95s = confirmOnly.map((r) => r.p95);
    const spread = (Math.max(...p95s) - Math.min(...p95s)) / median(p95s);
    console.log(`  p95 spread: ${(spread * 100).toFixed(0)}% of median`);
  }
}

console.log("\n=== INSTRUMENTATION (label=taske) ===");
for (const file of readdirSync(dir).filter((n) => n.startsWith("instr-elmon-"))) {
  const tag = file.replace("instr-elmon-", "").replace(".json", "");
  const el = JSON.parse(readFileSync(join(dir, file), "utf8")) as {
    samples: Array<{ wallT: number; cpuPct: number; elMeanMs: number; elP95Ms: number; elMaxMs: number }>;
    gcEvents: Array<{ wallT: number; durMs: number; kind: number | null }>;
  };
  const s = el.samples;
  const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / (xs.length || 1);
  console.log(`\n--- ${tag} (ws-backend, ${s.length} 1s samples) ---`);
  console.log(
    `  event-loop delay: mean(of means)=${f(mean(s.map((x) => x.elMeanMs)), 2)}ms  max(of p95s)=${f(Math.max(...s.map((x) => x.elP95Ms)), 2)}ms  max=${f(Math.max(...s.map((x) => x.elMaxMs)), 2)}ms`,
  );
  console.log(`  ws-backend CPU: mean=${f(mean(s.map((x) => x.cpuPct)))}%  peak=${f(Math.max(...s.map((x) => x.cpuPct)))}%  (100% = 1 core)`);
  const gcTotal = el.gcEvents.reduce((a, g) => a + g.durMs, 0);
  const gcMax = Math.max(0, ...el.gcEvents.map((g) => g.durMs));
  console.log(`  GC: ${el.gcEvents.length} pauses, total ${f(gcTotal)}ms, max ${f(gcMax, 2)}ms`);

  const benchFile = join(dir, `instr-bench-${tag}.json`);
  if (existsSync(benchFile)) {
    const b = JSON.parse(readFileSync(benchFile, "utf8")) as {
      spikesOver30ms: Array<{ wallSendT: number; latencyMs: number }>;
      pgStatSamples: Array<{ wallT: number; xactCommit: number; blksRead: number; blksHit: number }>;
    };
    const pg = b.pgStatSamples;
    if (pg.length >= 2) {
      const dSec = (pg[pg.length - 1]!.wallT - pg[0]!.wallT) / 1000;
      const commitsPerSec = (pg[pg.length - 1]!.xactCommit - pg[0]!.xactCommit) / dSec;
      const rates: number[] = [];
      for (let i = 1; i < pg.length; i++) {
        const dt = (pg[i]!.wallT - pg[i - 1]!.wallT) / 1000;
        if (dt > 0) rates.push((pg[i]!.xactCommit - pg[i - 1]!.xactCommit) / dt);
      }
      console.log(
        `  pg_stat_database: ${f(commitsPerSec)} commits/sec overall (per-1s min=${f(Math.min(...rates))} max=${f(Math.max(...rates))}); blks_read delta=${pg[pg.length - 1]!.blksRead - pg[0]!.blksRead}, blks_hit delta=${pg[pg.length - 1]!.blksHit - pg[0]!.blksHit}`,
      );
    }
    const spikes = b.spikesOver30ms;
    console.log(`  latency spikes >30ms (measured ops): ${spikes.length}`);
    if (spikes.length > 0 && el.gcEvents.length > 0) {
      // GC correlation: spike counts within ±50ms of a GC pause >= 5ms
      const bigGc = el.gcEvents.filter((g) => g.durMs >= 5);
      let near = 0;
      for (const sp of spikes) {
        if (bigGc.some((g) => Math.abs(sp.wallSendT + sp.latencyMs - g.wallT) < 50 || Math.abs(sp.wallSendT - g.wallT) < 50)) near++;
      }
      console.log(`  spikes within ±50ms of a GC pause >=5ms (server): ${near}/${spikes.length}  (GC>=5ms pauses: ${bigGc.length})`);
    }
  }
  const cpuFile = join(dir, `instr-pgcpu-${tag}.txt`);
  if (existsSync(cpuFile)) {
    const vals = readFileSync(cpuFile, "utf8")
      .trim()
      .split("\n")
      .map((l) => parseFloat(l.split(" ")[1] ?? ""))
      .filter(Number.isFinite);
    if (vals.length)
      console.log(`  postgres container CPU: mean=${f(vals.reduce((a, b) => a + b, 0) / vals.length)}%  peak=${f(Math.max(...vals))}%  (${vals.length} samples via docker stats)`);
  }
}
