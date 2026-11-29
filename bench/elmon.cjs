// elmon.cjs — in-process monitor preloaded into the ws-backend child via
// `node --require` (TASK E). Samples once per second:
//   - event-loop delay (perf_hooks.monitorEventLoopDelay): mean/p95/max per 1s
//   - process CPU %: delta of process.cpuUsage() over the wall interval
// and records every GC pause via a PerformanceObserver('gc') with a wall-clock
// timestamp so latency spikes in the bench process can be correlated in time.
// Writes JSON to $BENCH_ELMON_OUT every second (atomic-enough for one writer).
// No-op when BENCH_ELMON_OUT is unset.
"use strict";
const { monitorEventLoopDelay, PerformanceObserver, performance } = require("node:perf_hooks");
const fs = require("node:fs");

const out = process.env.BENCH_ELMON_OUT;
if (out) {
  const h = monitorEventLoopDelay({ resolution: 10 });
  h.enable();
  let lastCpu = process.cpuUsage();
  let lastT = Date.now();
  const samples = [];
  const gcEvents = [];

  const obs = new PerformanceObserver((list) => {
    for (const e of list.getEntries()) {
      gcEvents.push({
        wallT: Math.round(performance.timeOrigin + e.startTime),
        durMs: +e.duration.toFixed(2),
        kind: (e.detail && e.detail.kind) ?? null,
      });
    }
  });
  obs.observe({ entryTypes: ["gc"] });

  setInterval(() => {
    const now = Date.now();
    const cpu = process.cpuUsage();
    const dtUs = (now - lastT) * 1000;
    const cpuPct = dtUs > 0 ? ((cpu.user - lastCpu.user + (cpu.system - lastCpu.system)) / dtUs) * 100 : 0;
    samples.push({
      wallT: now,
      cpuPct: +cpuPct.toFixed(1),
      elMeanMs: +(h.mean / 1e6).toFixed(3),
      elP95Ms: +(h.percentile(95) / 1e6).toFixed(3),
      elMaxMs: +(h.max / 1e6).toFixed(3),
    });
    h.reset();
    lastCpu = cpu;
    lastT = now;
    try {
      fs.writeFileSync(out, JSON.stringify({ pid: process.pid, samples, gcEvents }));
    } catch {
      /* keep sampling */
    }
  }, 1000).unref();
}
