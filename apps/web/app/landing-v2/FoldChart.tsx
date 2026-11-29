"use client";
import { useState } from "react";
import s from "./landing.module.css";

/* Medians of 20 timed runs (5 warm-ups discarded), bench/results/0f574e33…/report.md. */
const SERIES = [
  {
    key: "fold", label: "foldOps · O(n)", slope: "1.17", color: "#62a833", dash: undefined,
    pts: [[1000, 0.035], [5000, 0.219], [10000, 0.53], [50000, 3.381], [100000, 7.622]] as [number, number][],
  },
  {
    key: "legacy", label: "legacy reduce · O(n²)", slope: "2.12", color: "#8a78f0", dash: "6 5",
    pts: [[1000, 1.396], [5000, 40.479], [10000, 185.124]] as [number, number][],
  },
];

const VW = 560, VH = 300, PL = 58, PR = 20, PT = 18, PB = 42;
const X0 = Math.log10(800), X1 = Math.log10(125000);
const Y0 = Math.log10(0.02), Y1 = Math.log10(400);
const x = (n: number) => PL + ((Math.log10(n) - X0) / (X1 - X0)) * (VW - PL - PR);
const y = (ms: number) => PT + (1 - (Math.log10(ms) - Y0) / (Y1 - Y0)) * (VH - PT - PB);
const fmtN = (n: number) => (n >= 1000 ? `${n / 1000}k` : String(n));
const fmtMs = (ms: number) => (ms < 1 ? ms.toFixed(ms < 0.1 ? 3 : 2) : ms.toFixed(1)) + " ms";

export function FoldChart() {
  const [hover, setHover] = useState<{ n: number; ms: number; label: string; px: number; py: number } | null>(null);
  const [table, setTable] = useState(false);

  return (
    <figure className={s.chart}>
      <figcaption className={s.chartHead}>
        <div>
          <div className={s.chartTitle}>Reload hydration: time to fold the whole log</div>
          <div className={s.chartSub}>median of 20 runs · log–log axes · lower is better</div>
        </div>
        <button type="button" className={s.chartToggle} onClick={() => setTable((t) => !t)}>
          {table ? "Chart" : "Table"}
        </button>
      </figcaption>

      <div className={s.chartLegend}>
        {SERIES.map((se) => (
          <span key={se.key}>
            <svg width="22" height="8" aria-hidden="true"><line x1="1" y1="4" x2="21" y2="4" stroke={se.color} strokeWidth="2" strokeDasharray={se.dash} strokeLinecap="round" /></svg>
            {se.label} <em>slope {se.slope}</em>
          </span>
        ))}
      </div>

      {table ? (
        <table className={s.dataTable}>
          <thead><tr><th>ops</th><th>foldOps</th><th>legacy</th><th>speedup</th></tr></thead>
          <tbody>
            {SERIES[0]!.pts.map(([n, ms]) => {
              const leg = SERIES[1]!.pts.find((p) => p[0] === n)?.[1];
              return (
                <tr key={n}>
                  <td>{n.toLocaleString()}</td><td>{fmtMs(ms)}</td>
                  <td>{leg ? fmtMs(leg) : "not run"}</td>
                  <td>{leg ? `${Math.round(leg / ms)}×` : "—"}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      ) : (
        <div className={s.chartPlot}>
          <svg viewBox={`0 0 ${VW} ${VH}`} role="img" aria-label="Log-log chart: foldOps scales near-linearly, the legacy reducer quadratically">
            {[0.1, 1, 10, 100].map((t) => (
              <g key={t}>
                <line x1={PL} x2={VW - PR} y1={y(t)} y2={y(t)} className={s.grid} />
                <text x={PL - 8} y={y(t)} className={s.tickY}>{t < 1 ? t : t} ms</text>
              </g>
            ))}
            {[1000, 5000, 10000, 50000, 100000].map((n) => (
              <text key={n} x={x(n)} y={VH - PB + 20} className={s.tickX}>{fmtN(n)}</text>
            ))}
            <text x={(PL + VW - PR) / 2} y={VH - 4} className={s.axisLabel}>operations in the log</text>

            {SERIES.map((se) => (
              <g key={se.key} className={s.chartSeries}>
                <polyline fill="none" stroke={se.color} strokeWidth="2" strokeDasharray={se.dash}
                  strokeLinejoin="round" strokeLinecap="round"
                  points={se.pts.map(([n, ms]) => `${x(n)},${y(ms)}`).join(" ")} />
                {se.pts.map(([n, ms]) => (
                  <g key={n}>
                    <circle className={s.chartDot} cx={x(n)} cy={y(ms)} r="4.5" fill={se.color} stroke="#131715" strokeWidth="2" />
                    <circle cx={x(n)} cy={y(ms)} r="14" fill="transparent"
                      onMouseEnter={() => setHover({ n, ms, label: se.label, px: x(n), py: y(ms) })}
                      onMouseLeave={() => setHover(null)} />
                  </g>
                ))}
              </g>
            ))}

            <text className={`${s.direct} ${s.chartAnno}`} x={x(10000) + 10} y={y(185.124) + 4}>185.1 ms</text>
            <text className={`${s.direct} ${s.chartAnno}`} x={x(10000) + 10} y={y(0.53) + 16}>0.53 ms</text>
            <text className={`${s.directEnd} ${s.chartAnno}`} x={x(100000) - 8} y={y(7.622) - 12}>7.6 ms</text>
          </svg>
          {hover && (
            <div className={s.tip} style={{ left: `${(hover.px / VW) * 100}%`, top: `${(hover.py / VH) * 100}%` }}>
              <b>{fmtMs(hover.ms)}</b>
              <span>{hover.n.toLocaleString()} ops · {hover.label}</span>
            </div>
          )}
        </div>
      )}
    </figure>
  );
}
