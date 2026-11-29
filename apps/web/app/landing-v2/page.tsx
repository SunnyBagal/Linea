"use client";
import Link from "next/link";
import rough from "roughjs";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { FoldChart } from "./FoldChart";
import { LOGO_VARIANTS, LineaLockup, LineaMark, LogoContext, type LogoVariant } from "./Logo";
import { SyncDemo } from "./SyncDemo";
import s from "./landing.module.css";

const REPO = "https://github.com/SunnyBagal/Graphite";

/* Flips to true once the element scrolls into view; CSS keys every entrance animation off s.in. */
function useInView<T extends HTMLElement>(threshold = 0.2) {
  const ref = useRef<T>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => {
      if (e?.isIntersecting) { setSeen(true); io.disconnect(); }
    }, { threshold });
    io.observe(el);
    return () => io.disconnect();
  }, [threshold]);
  return [ref, seen] as const;
}

function Reveal({ children, className = "", delay = 0 }: { children: ReactNode; className?: string; delay?: number }) {
  const [ref, seen] = useInView<HTMLDivElement>(0.15);
  return (
    <div ref={ref} className={`${s.reveal} ${seen ? s.in : ""} ${className}`} style={{ transitionDelay: `${delay}ms` }}>
      {children}
    </div>
  );
}

/* Rough.js output can differ by a float between server and client, so hand-drawn bits render after mount. */
function useMounted() {
  const [m, setM] = useState(false);
  useEffect(() => setM(true), []);
  return m;
}

function CountUp({ to, decimals = 0, active }: { to: number; decimals?: number; active: boolean }) {
  const [v, setV] = useState(0);
  useEffect(() => {
    if (!active) return;
    let raf = 0;
    const t0 = performance.now();
    const tick = (t: number) => {
      const k = Math.min(1, (t - t0) / 1400);
      setV(to * (1 - Math.pow(1 - k, 4)));
      if (k < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [active, to]);
  return <>{v.toFixed(decimals)}</>;
}

/* Hand-drawn doodles that ink themselves in around the hero, then drift. */
function Doodles() {
  const mounted = useMounted();
  const items = useMemo(() => {
    const g = rough.generator();
    const o = { roughness: 1.4, strokeWidth: 2 };
    const sq: [number, number][] = [];
    for (let x = 0; x <= 150; x += 8) sq.push([x + 6, 22 + Math.sin(x / 11) * 12]);
    return [
      { cls: s.d1, w: 170, h: 50, paths: g.toPaths(g.curve(sq, { ...o, stroke: "#7cc8ff", seed: 3 })) },
      { cls: s.d2, w: 110, h: 110, paths: g.toPaths(g.circle(55, 55, 86, { ...o, stroke: "#ffb86b", fill: "#ffb86b", fillStyle: "hachure", hachureGap: 9, fillWeight: 1, seed: 7 })) },
      { cls: s.d3, w: 120, h: 90, paths: g.toPaths(g.rectangle(10, 10, 100, 66, { ...o, stroke: "#a6ff5e", seed: 11 })) },
      { cls: s.d4, w: 110, h: 110, paths: g.toPaths(g.polygon([[55, 8], [67, 42], [102, 42], [74, 63], [85, 98], [55, 77], [25, 98], [36, 63], [8, 42], [43, 42]], { ...o, stroke: "#ecebe4", seed: 5 })) },
    ];
  }, []);
  if (!mounted) return null;
  return (
    <div className={s.doodles} aria-hidden="true">
      {items.map((d, i) => (
        <svg key={i} className={`${s.doodle} ${d.cls}`} viewBox={`0 0 ${d.w} ${d.h}`} width={d.w} height={d.h}>
          {d.paths.map((p, j) => (
            <path key={j} d={p.d} stroke={p.stroke} strokeWidth={p.strokeWidth} fill="none" pathLength={1}
              strokeLinecap="round" opacity={p.strokeWidth < 1.5 ? 0.5 : 1} style={{ animationDelay: `${0.5 + i * 0.25}s` }} />
          ))}
        </svg>
      ))}
    </div>
  );
}

/* A rough ellipse that circles the word "log", like someone marked it with a pen. */
function PenCircle() {
  const mounted = useMounted();
  const paths = useMemo(() => {
    const g = rough.generator();
    return g.toPaths(g.ellipse(100, 50, 188, 88, { stroke: "#a6ff5e", strokeWidth: 3, roughness: 1.6, seed: 9 }));
  }, []);
  if (!mounted) return null;
  return (
    <svg className={s.penCircle} viewBox="0 0 200 100" preserveAspectRatio="none" aria-hidden="true">
      {paths.map((p, i) => <path key={i} d={p.d} fill="none" stroke={p.stroke} strokeWidth={p.strokeWidth} strokeLinecap="round" pathLength={1} />)}
    </svg>
  );
}

const TAPE = ["C", "C", "U", "C", "D", "C", "U"];

function Tape({ variant }: { variant: "replay" | "live" | "undo" | "travel" }) {
  return (
    <div className={`${s.tapeDemo} ${s[`v_${variant}`]}`} aria-hidden="true">
      {(variant === "undo" ? TAPE.slice(0, 6) : TAPE).map((c, i) => (
        <span key={i} className={`${s.cell} ${s[`c${c}`]}`} style={{ ["--i" as string]: i }}>{c}</span>
      ))}
      {variant === "live" && <span className={`${s.cell} ${s.cC} ${s.cellNew}`}>C</span>}
      {variant === "undo" && (
        <>
          <span className={`${s.cell} ${s.cD} ${s.cellNew}`}>D</span>
          <svg className={s.undoArc} viewBox="0 0 60 26"><path d="M52 24 C 48 4, 16 2, 8 22" pathLength={1} /><path d="M3 16 L8 23 L14 17" pathLength={1} /></svg>
        </>
      )}
      {variant === "travel" && <span className={s.travelMask} />}
    </div>
  );
}

const READS = [
  { v: "replay" as const, t: "Reload", d: "Replay the log from the start." },
  { v: "live" as const, t: "Live sync", d: "Send the newest entry to everyone else." },
  { v: "undo" as const, t: "Undo", d: "Append the inverse. Nothing is erased." },
  { v: "travel" as const, t: "Time-travel", d: "Replay up to a point, then stop." },
];

const TOOLS = [
  { n: "Freehand", d: "M4 17 C 7 7, 10 7, 12 12 S 17 18, 20 7" },
  { n: "Rectangle", d: "M4 6 H20 V18 H4 Z" },
  { n: "Circle", d: "M12 4 A8 8 0 1 1 11.99 4 Z" },
  { n: "Line", d: "M4 19 L20 5" },
  { n: "Arrow", d: "M4 19 L20 5 M12 5 H20 V13" },
  { n: "Text", d: "M5 6 H19 M12 6 V19 M9 19 H15" },
];

function Toolbar() {
  const [active, setActive] = useState(0);
  const [hover, setHover] = useState<number | null>(null);
  useEffect(() => {
    if (hover !== null) return;
    const t = setInterval(() => setActive((a) => (a + 1) % TOOLS.length), 1500);
    return () => clearInterval(t);
  }, [hover]);
  const cur = hover ?? active;
  return (
    <div className={s.toolbar}>
      {TOOLS.map((t, i) => (
        <button key={t.n} type="button" className={i === cur ? s.toolOn : s.tool}
          onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)} onFocus={() => setHover(i)} onBlur={() => setHover(null)}>
          <svg key={i === cur ? `on-${cur}-${active}` : "off"} width="26" height="26" viewBox="0 0 24 24" aria-hidden="true">
            <path d={t.d} pathLength={1} />
          </svg>
          <span>{t.n}</span>
        </button>
      ))}
    </div>
  );
}

function Bench() {
  const [ref, seen] = useInView<HTMLDivElement>(0.25);
  return (
    <div ref={ref} className={`${s.benchGrid} ${seen ? s.in : ""}`}>
      <div className={s.benchChart}><FoldChart /></div>
      <div className={s.statCol}>
        <div className={s.stat}>
          <div className={s.statNum}><CountUp to={349} active={seen} /><span>×</span></div>
          <div className={s.statLabel}>faster reload at 10,000 ops<br /><em>185.1 ms → 0.53 ms</em></div>
        </div>
        <div className={s.stat}>
          <div className={s.statNum}><CountUp to={7.6} decimals={1} active={seen} /><span>ms</span></div>
          <div className={s.statLabel}>to replay 100,000 ops</div>
        </div>
        <div className={s.stat}>
          <div className={s.statNum}><CountUp to={400} active={seen} /><span>ops/s</span></div>
          <div className={s.statLabel}>live sync, p95 ≈ 5 ms, zero drops</div>
        </div>
      </div>
    </div>
  );
}

/* Floating picker, shown only when the page is opened with ?logo=, for comparing marks in context. */
function LogoSwitcher({ value, onChange }: { value: LogoVariant; onChange: (v: LogoVariant) => void }) {
  return (
    <div className={s.switcher}>
      <span>logo</span>
      {LOGO_VARIANTS.map((v) => (
        <button key={v.id} type="button" className={v.id === value ? s.swOn : s.sw} onClick={() => onChange(v.id)} title={v.name}>
          <LineaMark key={value === v.id ? "on" : "off"} size={22} variant={v.id} animated={v.id === value} />
        </button>
      ))}
      <Link href="/landing-v2/logos" className={s.swLink}>compare</Link>
    </div>
  );
}

export default function LandingV2() {
  const [logo, setLogo] = useState<LogoVariant>("tally");
  const [showSwitcher, setShowSwitcher] = useState(false);

  useEffect(() => {
    const html = document.documentElement;
    const prev = html.style.background;
    html.style.background = "#0c0e0d";
    const q = new URLSearchParams(window.location.search).get("logo");
    if (q !== null) {
      setShowSwitcher(true);
      if (LOGO_VARIANTS.some((v) => v.id === q)) setLogo(q as LogoVariant);
    }
    return () => { html.style.background = prev; };
  }, []);

  const pickLogo = (v: LogoVariant) => {
    setLogo(v);
    const url = new URL(window.location.href);
    url.searchParams.set("logo", v);
    window.history.replaceState(null, "", url);
  };

  /* Keep the tab icon in sync; Next can insert its own icon link after hydration, so re-apply on head changes. */
  useEffect(() => {
    const href = `/linea-mark-${logo}.svg`;
    const apply = () => document.querySelectorAll<HTMLLinkElement>('link[rel~="icon"]').forEach((l) => {
      if (l.getAttribute("href") !== href) l.setAttribute("href", href);
    });
    apply();
    const mo = new MutationObserver(apply);
    mo.observe(document.head, { childList: true, subtree: true, attributes: true, attributeFilter: ["href"] });
    return () => mo.disconnect();
  }, [logo]);

  return (
    <LogoContext.Provider value={logo}>
    <div className={s.page}>
      {showSwitcher && <LogoSwitcher value={logo} onChange={pickLogo} />}
      <header className={s.nav}>
        <Link href="/" aria-label="Linea home"><LineaLockup key={logo} /></Link>
        <nav className={s.navLinks}>
          <a href="#how">How it works</a>
          <a href="#bench">Benchmarks</a>
          <a href={REPO} target="_blank" rel="noreferrer">GitHub</a>
        </nav>
        <Link href="/signin" className={s.btnSmall}>Sign in</Link>
      </header>

      <section className={s.hero}>
        <Doodles />
        <h1 className={s.h1}>
          <span className={s.line1}>A board isn&apos;t a picture.</span>
          <span className={s.line2}>It&apos;s a <span className={s.logWord}>log<PenCircle /></span>.</span>
        </h1>
        <p className={s.lede}>
          Linea is a real-time collaborative whiteboard. Every stroke, move and delete is an entry in an append-only log,
          so sync, undo and time-travel all come from replaying it.
        </p>
        <div className={s.ctas}>
          <Link href="/signup" className={s.btnPrimary}>Start drawing <span aria-hidden="true">→</span></Link>
          <a href={REPO} target="_blank" rel="noreferrer" className={s.btnGhost}>Read the code</a>
        </div>

        <div className={s.demoFrame}>
          <SyncDemo />
          <div className={s.scrubHint} aria-hidden="true">
            <svg width="54" height="40" viewBox="0 0 54 40"><path d="M50 36 C 40 34, 22 30, 10 8" pathLength={1} /><path d="M4 15 L10 7 L17 13" pathLength={1} /></svg>
            <span>drag to time-travel</span>
          </div>
        </div>
      </section>

      <section id="how" className={s.section}>
        <Reveal>
          <h2 className={s.h2}>One log. <span className={s.hl}>Everything else is a replay.</span></h2>
        </Reveal>
        <div className={s.reads}>
          {READS.map((r, i) => (
            <Reveal key={r.v} className={s.read} delay={i * 90}>
              <Tape variant={r.v} />
              <h3>{r.t}</h3>
              <p>{r.d}</p>
            </Reveal>
          ))}
        </div>
      </section>

      <section className={s.section}>
        <Reveal className={s.toolsWrap}>
          <h2 className={s.h2Small}>And the whiteboard bits you&apos;d expect.</h2>
          <Toolbar />
          <p className={s.toolsNote}>Infinite canvas · zoom to cursor · per-user undo · dark and light · crisp on retina</p>
        </Reveal>
      </section>

      <section id="bench" className={s.section}>
        <Reveal>
          <h2 className={s.h2}>Then I measured it, <span className={s.hl}>and found an O(n²).</span></h2>
          <p className={s.sectionLede}>
            Reload was rebuilding the whole shape array for every op. A single-pass fold, checked against the old one at every size, fixed the curve.
          </p>
        </Reveal>
        <Bench />
        <Reveal className={s.killed}>
          <div className={s.killedLeft}>
            <span className={s.struck}>800 ops/s at p95 &lt; 30 ms</span>
            <span className={s.stamp}>not claimed</span>
          </div>
          <p>
            One run said so. Repeated runs swung p95 from 25 ms to 604 ms, so that number isn&apos;t on this page.
            Throughput does hold at 800 with zero drops.
          </p>
        </Reveal>
        <p className={s.benchFoot}>Measured locally on an M1 Pro with Postgres 16. Raw data and re-run commands are in <code>bench/results</code>.</p>
      </section>

      <section className={s.final}>
        <Reveal>
          <div className={s.finalMark}><LineaMark key={logo} size={72} animated /></div>
          <h2 className={s.finalH}>Grab a pen.</h2>
          <div className={s.ctas}>
            <Link href="/signup" className={s.btnPrimary}>Start drawing <span aria-hidden="true">→</span></Link>
            <a href={REPO} target="_blank" rel="noreferrer" className={s.btnGhost}>View on GitHub</a>
          </div>
        </Reveal>
      </section>

      <footer className={s.footer}>
        <LineaLockup key={logo} size={22} />
        <span>Canvas engine, sync layer and backend written by hand. This page was made with AI.</span>
      </footer>
    </div>
    </LogoContext.Provider>
  );
}
