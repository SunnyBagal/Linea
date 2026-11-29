"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { LOGO_VARIANTS, LineaLockup, LineaMark, type LogoVariant } from "../Logo";
import base from "../landing.module.css";
import s from "./logos.module.css";

function Card({ id, name, idea, why, index }: { id: LogoVariant; name: string; idea: string; why: string; index: number }) {
  const [run, setRun] = useState(0);
  return (
    <article className={s.card} style={{ animationDelay: `${index * 90}ms` }}>
      <button type="button" className={s.stage} onMouseEnter={() => setRun((r) => r + 1)} onClick={() => setRun((r) => r + 1)}
        aria-label={`Replay the ${name} mark`}>
        <LineaMark key={run} size={148} variant={id} animated />
        <span className={s.replay}>↻ replay</span>
      </button>

      <div className={s.body}>
        <div className={s.titleRow}>
          <span className={s.num}>{String(index + 1).padStart(2, "0")}</span>
          <h2 className={s.name}>{name}</h2>
          {id === "tally" && <span className={s.current}>chosen</span>}
        </div>
        <p className={s.idea}>{idea}</p>
        <p className={s.why}>{why}</p>

        <div className={s.ladder}>
          {[64, 32, 24, 16].map((px) => (
            <div key={px} className={s.rung}>
              <div className={s.rungBox}><LineaMark size={px} variant={id} /></div>
              <span>{px}px</span>
            </div>
          ))}
        </div>

        <div className={s.contexts}>
          <div className={s.tab}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={`/linea-mark-${id}.svg`} width={16} height={16} alt="" />
            <span>Linea · board</span>
            <i>×</i>
          </div>
          <div className={s.onDark}><LineaLockup key={run} size={26} variant={id} /></div>
          <div className={s.onLight}><LineaLockup key={run} size={26} variant={id} tone="light" /></div>
        </div>

        <Link href={`/landing-v2?logo=${id}`} className={s.preview}>See it on the landing page <span aria-hidden="true">→</span></Link>
      </div>
    </article>
  );
}

export default function LogosPage() {
  useEffect(() => {
    const html = document.documentElement;
    const prev = html.style.background;
    html.style.background = "#0c0e0d";
    return () => { html.style.background = prev; };
  }, []);

  return (
    <div className={base.page}>
      <div className={s.wrap}>
        <Link href="/landing-v2" className={s.back}>← back to the landing page</Link>
        <h1 className={s.h1}>Four marks for Linea</h1>
        <p className={s.lede}>
          Two ideas, two versions of each. Hover a mark to replay how it draws itself,
          then open it on the landing page to see it in the nav, the closing section and the browser tab.
        </p>
        <div className={s.grid}>
          {LOGO_VARIANTS.map((v, i) => <Card key={v.id} {...v} index={i} />)}
        </div>
      </div>
    </div>
  );
}
