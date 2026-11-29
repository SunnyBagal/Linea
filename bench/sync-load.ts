// sync-load.ts — WebSocket sync throughput / broadcast-latency benchmark (TASK B).
//
// N scripted clients connect to the REAL ws-backend over the real JWT auth path
// (token signed with JWT_SECRET, delivered as ?token=, exactly like the web
// client). One writer emits ops at a controlled open-loop target rate; every
// other client timestamps receipt of the server-sequenced broadcast.
//
// DEFINITIONS (also stated in the report):
//   * "acked op": an op counted only when the server-sequenced `op` broadcast
//     has been received by ALL other connected clients (N-1 observers). The
//     protocol's op_ack frame (writer-only) is recorded separately but is NOT
//     the completion criterion.
//   * latency: writer-send -> LAST-observer-receive, measured with
//     process.hrtime.bigint() in ONE Node process that hosts all clients —
//     a single monotonic clock source, so no cross-machine/thread clock skew.
//     (Caveat: all client sockets share one event loop; at high fan-out rates
//     the bench process itself adds scheduling delay. Reported as measured.)
//   * dropped op: an op sent inside the measured window whose broadcast did NOT
//     reach all observers within SETTLE_MS after the send window closed.
//   * out-of-order: per-observer count of `op` frames whose seq is <= the
//     previously received seq.
//
// METHOD per cell (clients x rate):
//   1. Wipe the bench room's ops + reset currentSeq (local DB only).
//   2. Spawn a FRESH ws-backend child (real server, port BENCH_WS_PORT) so a
//      saturated previous cell's backlog cannot bleed into this one.
//   3. Connect N clients, join room, send 1 probe op and require all observers
//      to see it (verifies the full path before measuring).
//   4. 60s send window, open-loop pacing at the target rate. Ops sent in the
//      first 10s are warm-up and excluded from all stats.
//   5. Up to SETTLE_MS post-window for stragglers; then count drops.
//   6. Kill the server child, append one JSON line to the results file.
//
// Op payloads come from the same deterministic OpGenerator as Task A (realistic
// CREATE/UPDATE/DELETE mix + undo compensation, ShapeSchema-valid). Each op's
// shapeId is suffixed with a unique per-op index so every broadcast is exactly
// attributable to one send. The server does no state validation on ops (it
// sequences, persists, broadcasts), so its per-op work is unchanged by this.
//
// Run:  DATABASE_URL=... JWT_SECRET=... npx tsx sync-load.ts --clients=4
//       (rates default to 100,200,400,800,1200; override with --rates=csv)

import { spawn, execSync, type ChildProcess } from "node:child_process";
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { cpus, totalmem, release, arch } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import WebSocket from "ws";
import jwt from "jsonwebtoken";
import { prisma } from "@repo/db/client";
import { OpGenerator } from "./op-gen";
import { BENCH_USER_EMAIL, BENCH_USER_USERNAME, assertLocalDb } from "./bench-config";

const __dir = dirname(fileURLToPath(import.meta.url));

// --- args / config -----------------------------------------------------------
function argStr(name: string, def: string): string {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.split("=")[1]! : def;
}
const N_CLIENTS = Number(argStr("clients", "4"));
const RATES = argStr("rates", "100,200,400,800,1200").split(",").map(Number);
const WINDOW_S = Number(argStr("window", "60"));
const DISCARD_S = Number(argStr("discard", "10"));
const SETTLE_MS = Number(argStr("settle", "15000"));
const PORT = Number(argStr("port", "8090"));
const LABEL = argStr("label", "sweep");
const INSTRUMENT = process.argv.includes("--instrument");
// v2: opAcks broken down by send category (probe/warmup/measured) — audit fix.
// Completion/latency/throughput logic is UNCHANGED from v1 (strict: an op
// completes only when ALL N-1 observers received the broadcast).
// v3: probe retry in cell setup (see probe block) — measured stats unaffected.
const HARNESS_VERSION = 3;
const WS_URL = `ws://localhost:${PORT}`;
const ROOM_SLUG = "bench-sync-load";

const nowMs = () => Number(process.hrtime.bigint()) / 1e6;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return NaN;
  return sorted[Math.max(0, Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1))]!;
}

// --- server lifecycle --------------------------------------------------------
// Direct spawn: one node process running src/index.ts through the tsx loader
// (same runtime as `npx tsx`, minus the npx/cli wrapper processes) so the
// elmon --require preload lands in exactly the server process.
async function startServer(elmonOut: string | null): Promise<ChildProcess> {
  const args = elmonOut ? ["--require", join(__dir, "elmon.cjs")] : [];
  args.push("--import", "tsx", "src/index.ts");
  const child = spawn(process.execPath, args, {
    cwd: join(__dir, "..", "apps", "ws-backend"),
    env: { ...process.env, PORT: String(PORT), ...(elmonOut ? { BENCH_ELMON_OUT: elmonOut } : {}) },
    stdio: ["ignore", "ignore", "pipe"],
  });
  let stderr = "";
  child.stderr!.on("data", (d) => (stderr += d.toString()));
  for (let i = 0; i < 100; i++) {
    await sleep(200);
    if (child.exitCode !== null) throw new Error(`ws-backend exited early (${child.exitCode}): ${stderr.slice(0, 500)}`);
    try {
      const res = await fetch(`http://localhost:${PORT}/health`);
      if (res.ok) return child;
    } catch {
      /* not up yet */
    }
  }
  child.kill("SIGKILL");
  throw new Error(`ws-backend did not become healthy on :${PORT} within 20s. stderr: ${stderr.slice(0, 500)}`);
}

async function stopServer(child: ChildProcess): Promise<void> {
  child.kill("SIGKILL");
  await sleep(300);
}

// --- per-op tracking ---------------------------------------------------------
interface Pending {
  sendT: number; // ms, monotonic
  wallSendT: number; // Date.now() at send — for GC correlation only
  got: number; // observers that received it
  lastT: number; // ms of last receipt
  measured: boolean; // sent inside the measured window?
}

interface CellResult {
  clients: number;
  targetRate: number;
  windowS: number;
  discardS: number;
  sentTotal: number;
  sentMeasured: number;
  achievedSendRate: number; // measured-window sends / measured seconds
  completedMeasured: number;
  achievedThroughput: number; // completed measured ops / measured seconds
  dropped: number;
  outOfOrder: number;
  duplicates: number;
  errorFrames: number;
  opAcks: number;
  opAcksProbe: number;
  opAcksWarmup: number;
  opAcksMeasured: number;
  opAcksUnknown: number;
  label: string;
  harnessVersion: number;
  runTag: string;
  p50: number;
  p95: number;
  p99: number;
  maxLatency: number;
  maxWriterBuffered: number;
  settleUsedMs: number;
}

async function runCell(roomId: number, token: string, rate: number, outDir: string, runTag: string): Promise<CellResult> {
  // fresh room state
  await prisma.operation.deleteMany({ where: { roomId } });
  await prisma.room.update({ where: { id: roomId }, data: { currentSeq: 0 } });

  const elmonOut = INSTRUMENT ? join(outDir, `instr-elmon-${runTag}.json`) : null;
  const server = await startServer(elmonOut);

  // --instrument samplers (TASK E): pg_stat_database deltas 1/s from this
  // process; Postgres container CPU via `docker stats --no-stream` in a loop
  // (each invocation takes ~2s, so ~1 sample per 2s — reported as-is).
  const pgSamples: Array<{ wallT: number; xactCommit: number; blksRead: number; blksHit: number }> = [];
  let pgTimer: ReturnType<typeof setInterval> | null = null;
  let dockerSampler: ChildProcess | null = null;
  if (INSTRUMENT) {
    pgTimer = setInterval(() => {
      // NOTE: blks_written (as named in the task spec) is not a column of
      // pg_stat_database; we capture blks_read/blks_hit there instead.
      prisma
        .$queryRaw<Array<{ xact_commit: bigint; blks_read: bigint; blks_hit: bigint }>>`
          SELECT xact_commit, blks_read, blks_hit FROM pg_stat_database WHERE datname = current_database()`
        .then((rows) => {
          if (rows[0])
            pgSamples.push({ wallT: Date.now(), xactCommit: Number(rows[0].xact_commit), blksRead: Number(rows[0].blks_read), blksHit: Number(rows[0].blks_hit) });
        })
        .catch((e) => console.warn("pg_stat sample failed:", (e as Error).message.slice(0, 120)));
    }, 1000);
    dockerSampler = spawn("sh", ["-c", `while :; do echo "$(date +%s) $(docker stats --no-stream --format '{{.CPUPerc}}' linea-bench-pg)"; done > ${join(outDir, `instr-pgcpu-${runTag}.txt`)}`], { stdio: "ignore" });
  }
  try {
    // connect N clients over the real auth path
    const clients: WebSocket[] = [];
    await Promise.all(
      Array.from({ length: N_CLIENTS }, (_, i) => {
        const ws = new WebSocket(`${WS_URL}?token=${token}`);
        clients.push(ws);
        return new Promise<void>((resolve, reject) => {
          ws.once("open", () => resolve());
          ws.once("close", () => reject(new Error(`client ${i} closed before open (auth rejected?)`)));
          ws.once("error", (e) => reject(e));
        });
      }),
    );
    const writer = clients[0]!;
    const observers = clients.slice(1);

    const pending = new Map<string, Pending>();
    const latencies: number[] = [];
    let outOfOrder = 0;
    let duplicates = 0;
    let errorFrames = 0;
    let opAcks = 0;
    let completedMeasured = 0;
    const seen: Array<Set<string>> = observers.map(() => new Set());
    const lastSeq: number[] = observers.map(() => -Infinity);

    // Audit fix (harness v2): categorize every op_ack by which send it acks.
    // opCategory is written at send time; op_ack frames carry shapeId.
    const opCategory = new Map<string, "probe" | "warmup" | "measured">();
    const acksByCat = { probe: 0, warmup: 0, measured: 0, unknown: 0 };
    // Spike log for GC correlation (TASK E): measured ops slower than 30ms,
    // with wall-clock send time comparable to elmon's GC event timestamps.
    const spikes: Array<{ wallSendT: number; latencyMs: number }> = [];
    const wallAtSend = () => Date.now();

    writer.on("message", (raw) => {
      try {
        const f = JSON.parse(raw.toString()) as { type?: string; shapeId?: string };
        if (f.type === "op_ack") {
          opAcks++;
          const cat = f.shapeId ? opCategory.get(f.shapeId) : undefined;
          if (cat) acksByCat[cat]++;
          else acksByCat.unknown++;
        } else if (f.type === "error") errorFrames++;
      } catch {
        /* ignore */
      }
    });

    observers.forEach((ws, j) => {
      ws.on("message", (raw) => {
        const t = nowMs();
        let f: { type?: string; shapeId?: string; seq?: number };
        try {
          f = JSON.parse(raw.toString());
        } catch {
          return;
        }
        if (f.type !== "op" || !f.shapeId) return;
        if (typeof f.seq === "number") {
          if (f.seq <= lastSeq[j]!) outOfOrder++;
          else lastSeq[j] = f.seq;
        }
        if (seen[j]!.has(f.shapeId)) {
          duplicates++;
          return;
        }
        seen[j]!.add(f.shapeId);
        const p = pending.get(f.shapeId);
        if (!p) return;
        p.got++;
        p.lastT = t;
        if (p.got === observers.length) {
          if (p.measured) {
            const lat = p.lastT - p.sendT;
            latencies.push(lat);
            completedMeasured++;
            if (lat > 30) spikes.push({ wallSendT: p.wallSendT, latencyMs: +lat.toFixed(2) });
          }
          pending.delete(f.shapeId);
        }
      });
    });

    // join + probe: all observers must see one op end-to-end before measuring
    for (const ws of clients) ws.send(JSON.stringify({ type: "join_room", roomId }));
    await sleep(500);
    // Probes are retried: a freshly spawned server resolves each join_room via
    // a cold DB lookup, so the first probe can race an observer's join. A cell
    // begins only once ONE probe reaches ALL observers; probes never enter
    // measured stats. (Harness v3 — setup-only change.)
    let probeOk = false;
    for (let attempt = 0; attempt < 10 && !probeOk; attempt++) {
      const probeId = `probe-op-${attempt}`;
      opCategory.set(probeId, "probe");
      pending.set(probeId, { sendT: nowMs(), wallSendT: wallAtSend(), got: 0, lastT: 0, measured: false });
      writer.send(
        JSON.stringify({
          type: "op",
          roomId,
          opType: "CREATE",
          shapeId: probeId,
          payload: { id: probeId, type: "rect", x: 0, y: 0, width: 10, height: 10 },
        }),
      );
      const probeDeadline = nowMs() + 1_500;
      while (pending.has(probeId) && nowMs() < probeDeadline) await sleep(50);
      probeOk = !pending.has(probeId);
      if (!probeOk && attempt > 0) console.warn(`  probe attempt ${attempt + 1} incomplete; retrying`);
    }
    if (!probeOk) throw new Error("no probe op reached all observers after 10 attempts — aborting cell");

    // send window: open-loop pacing at `rate` ops/sec
    const gen = new OpGenerator();
    let opIdx = 0;
    let sentTotal = 0;
    let sentMeasured = 0;
    let maxWriterBuffered = 0;
    const windowStart = nowMs();
    const measuredFrom = windowStart + DISCARD_S * 1000;
    const windowEnd = windowStart + WINDOW_S * 1000;

    await new Promise<void>((resolve) => {
      const tick = () => {
        const t = nowMs();
        if (t >= windowEnd) return resolve();
        const due = Math.floor(((t - windowStart) / 1000) * rate);
        while (sentTotal < due) {
          const op = gen.next();
          opIdx++;
          const uid = `${op.shapeId}#${opIdx}`;
          const payload = op.payload ? { ...op.payload, id: uid } : null;
          const measured = nowMs() >= measuredFrom;
          opCategory.set(uid, measured ? "measured" : "warmup");
          pending.set(uid, { sendT: nowMs(), wallSendT: wallAtSend(), got: 0, lastT: 0, measured });
          writer.send(JSON.stringify({ type: "op", roomId, opType: op.opType, shapeId: uid, payload }));
          sentTotal++;
          if (measured) sentMeasured++;
          if (writer.bufferedAmount > maxWriterBuffered) maxWriterBuffered = writer.bufferedAmount;
        }
        setTimeout(tick, 2);
      };
      tick();
    });

    // settle: wait for stragglers, then everything left pending = dropped
    const settleStart = nowMs();
    while (nowMs() - settleStart < SETTLE_MS) {
      if ([...pending.values()].every((p) => !p.measured)) break;
      await sleep(250);
    }
    const settleUsedMs = nowMs() - settleStart;
    const dropped = [...pending.values()].filter((p) => p.measured).length;

    for (const ws of clients) ws.terminate();

    if (INSTRUMENT) {
      writeFileSync(
        join(outDir, `instr-bench-${runTag}.json`),
        JSON.stringify({ runTag, spikesOver30ms: spikes, pgStatSamples: pgSamples }, null, 2),
      );
    }

    latencies.sort((a, b) => a - b);
    const measuredS = WINDOW_S - DISCARD_S;
    return {
      clients: N_CLIENTS,
      targetRate: rate,
      windowS: WINDOW_S,
      discardS: DISCARD_S,
      sentTotal,
      sentMeasured,
      achievedSendRate: sentMeasured / measuredS,
      completedMeasured,
      achievedThroughput: completedMeasured / measuredS,
      dropped,
      outOfOrder,
      duplicates,
      errorFrames,
      opAcks,
      opAcksProbe: acksByCat.probe,
      opAcksWarmup: acksByCat.warmup,
      opAcksMeasured: acksByCat.measured,
      opAcksUnknown: acksByCat.unknown,
      label: LABEL,
      harnessVersion: HARNESS_VERSION,
      runTag,
      p50: percentile(latencies, 50),
      p95: percentile(latencies, 95),
      p99: percentile(latencies, 99),
      maxLatency: latencies.length ? latencies[latencies.length - 1]! : NaN,
      maxWriterBuffered,
      settleUsedMs,
    };
  } finally {
    if (pgTimer) clearInterval(pgTimer);
    if (dockerSampler) dockerSampler.kill("SIGKILL");
    await stopServer(server);
  }
}

// --- main --------------------------------------------------------------------
async function main() {
  const { host } = assertLocalDb(process.argv.slice(2));
  if (!process.env.JWT_SECRET) throw new Error("JWT_SECRET not set");
  if (!Number.isFinite(N_CLIENTS) || N_CLIENTS < 2) throw new Error("--clients must be >= 2");

  const sha = execSync("git rev-parse HEAD", { cwd: __dir }).toString().trim();
  const outDir = join(__dir, "results", sha);
  mkdirSync(outDir, { recursive: true });
  const outFile = join(outDir, "sync-load-raw.jsonl");

  const hw = {
    cpu: (() => {
      try {
        return execSync("sysctl -n machdep.cpu.brand_string").toString().trim();
      } catch {
        return cpus()[0]?.model ?? "unknown";
      }
    })(),
    cores: cpus().length,
    ramGB: Math.round(totalmem() / 1024 ** 3),
    os: `darwin ${release()}`,
    arch: arch(),
    node: process.version,
  };

  console.log(`sync-load @ ${sha.slice(0, 7)} | db ${host} | ws :${PORT} | clients ${N_CLIENTS} | rates ${RATES.join(",")}`);
  console.log(`${hw.cpu} | ${hw.cores} cores | ${hw.ramGB} GB | node ${hw.node}\n`);

  const user = await prisma.user.upsert({
    where: { email: BENCH_USER_EMAIL },
    update: {},
    create: { email: BENCH_USER_EMAIL, username: BENCH_USER_USERNAME, password: "bench-user-no-login", image: "" },
    select: { id: true },
  });
  const room = await prisma.room.upsert({
    where: { slug: ROOM_SLUG },
    update: {},
    create: { slug: ROOM_SLUG, adminId: user.id, currentSeq: 0 },
    select: { id: true },
  });
  const token = jwt.sign({ userId: user.id }, process.env.JWT_SECRET!, { expiresIn: "2h" });

  console.log("clients | target/s | sent/s | done/s | p50ms | p95ms | p99ms | drops | ooo | dup | errs");
  let cellIdx = 0;
  for (const rate of RATES) {
    cellIdx++;
    const runTag = `${LABEL}-c${N_CLIENTS}-r${rate}-${cellIdx}`;
    const r = await runCell(room.id, token, rate, outDir, runTag);
    appendFileSync(outFile, JSON.stringify({ sha, date: new Date().toISOString(), hardware: hw, ...r }) + "\n");
    const f = (x: number) => (Number.isFinite(x) ? x.toFixed(1) : "n/a");
    console.log(
      `${String(r.clients).padStart(7)} | ${String(r.targetRate).padStart(8)} | ${f(r.achievedSendRate).padStart(6)} | ${f(r.achievedThroughput).padStart(6)} | ${f(r.p50).padStart(5)} | ${f(r.p95).padStart(5)} | ${f(r.p99).padStart(5)} | ${String(r.dropped).padStart(5)} | ${String(r.outOfOrder).padStart(3)} | ${String(r.duplicates).padStart(3)} | ${r.errorFrames}`,
    );
  }
  console.log(`\nraw results appended -> ${outFile}`);
  await prisma.$disconnect();
}

main().catch(async (err) => {
  console.error("FATAL:", err);
  await prisma.$disconnect();
  process.exit(1);
});
