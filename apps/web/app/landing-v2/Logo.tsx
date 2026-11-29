"use client";
import { createContext, useContext, type CSSProperties } from "react";
import s from "./landing.module.css";

export type LogoVariant = "fold" | "ring" | "tally" | "tally-color";
export type LogoTone = "dark" | "light";

export const LOGO_VARIANTS: { id: LogoVariant; name: string; idea: string; why: string }[] = [
  {
    id: "fold",
    name: "Fold",
    idea: "Operations fold into a line.",
    why: "Three dots are entries in the log. They curve into one continuous pen stroke, the board you see, just as the reducer folds ops into state. Read top to bottom, it is also an L.",
  },
  {
    id: "ring",
    name: "Fold, closed",
    idea: "The board and its history are one loop.",
    why: "The same three dots start it, then the stroke carries on around a perfect circle and comes back to where the dots begin. Replay the log and you get the board; the board is nothing but the log. The gaps stay even all the way round, so it reads as one line.",
  },
  {
    id: "tally",
    name: "Tally",
    idea: "The oldest append-only log.",
    why: "Tally marks only ever grow: you add a mark, you never erase one. That is exactly how Linea's log works, and why undo appends instead of deleting. The lime stroke that crosses them is the fold that turns counted entries into something whole.",
  },
  {
    id: "tally-color",
    name: "Tally, in colour",
    idea: "Everyone's marks, one order.",
    why: "Each mark is drawn in its own colour, like ops arriving from different collaborators. The neon stroke is the one thing they all share: the server's single sequence that folds everyone's entries into the same board.",
  },
];

const TONES = {
  dark: { ink: "#ecebe4", lime: "#a6ff5e", bg: "#0c0e0d", marks: ["#ff4a4a", "#3d8bff", "#ff9b1a", "#ff4fc8"] },
  light: { ink: "#16181a", lime: "#3f8f0e", bg: "#ffffff", marks: ["#e02424", "#1f66e5", "#e67c00", "#e0249f"] },
};

const d = (sec: number) => ({ ["--d" as string]: `${sec}s` }) as CSSProperties;

function Fold({ c }: { c: (typeof TONES)["dark"] }) {
  return (
    <>
      <circle className={s.lgDot} style={d(0.05)} cx="8" cy="5.5" r="2.4" fill={c.ink} opacity="0.45" />
      <circle className={s.lgDot} style={d(0.18)} cx="8" cy="11.5" r="2.4" fill={c.ink} opacity="0.7" />
      <circle className={s.lgDot} style={d(0.31)} cx="8" cy="17.5" r="2.4" fill={c.ink} />
      <path className={s.lgStroke} style={d(0.42)} d="M8 23.2 C 8.6 27.4, 13 28.4, 17.6 26.6 C 21.6 25, 24.4 21.2, 26.6 15.6"
        stroke={c.lime} strokeWidth="3.2" strokeLinecap="round" pathLength={1} />
      <circle className={s.lgDot} style={d(0.95)} cx="26.6" cy="15.6" r="2.6" fill={c.lime} />
    </>
  );
}

/* Fold closed into a circle (r=11): dots 30deg apart down the left side, then a 247.5deg arc that
   leaves the same gap after the last dot and before the first one. */
function Ring({ c }: { c: (typeof TONES)["dark"] }) {
  return (
    <>
      <circle className={s.lgDot} style={d(0.05)} cx="6.474" cy="10.5" r="2.3" fill={c.ink} opacity="0.45" />
      <circle className={s.lgDot} style={d(0.18)} cx="5" cy="16" r="2.3" fill={c.ink} opacity="0.7" />
      <circle className={s.lgDot} style={d(0.31)} cx="6.474" cy="21.5" r="2.3" fill={c.ink} />
      <path className={s.lgStroke} style={{ ...d(0.42), animationDuration: "0.8s" }} d="M9.887 25.145 A 11 11 0 1 0 9.887 6.855"
        stroke={c.lime} strokeWidth="3.2" strokeLinecap="round" pathLength={1} />
    </>
  );
}

const TALLY_MARKS = [
  "M7.5 6 C 7.9 12, 7.1 19, 7.6 26",
  "M12.5 5.5 C 12.9 12.5, 12.2 19, 12.6 26.5",
  "M17.5 6 C 17.1 12, 17.8 19.5, 17.4 26",
  "M22.5 5.5 C 22.8 12, 22.2 19, 22.7 26.5",
];

function TallyMarks({ c, colors }: { c: (typeof TONES)["dark"]; colors: string[] }) {
  return (
    <>
      {TALLY_MARKS.map((m, i) => (
        <path key={i} className={s.lgStroke} style={d(0.05 + i * 0.14)} d={m}
          stroke={colors[i]} strokeWidth="2.6" strokeLinecap="round" pathLength={1} />
      ))}
      <path className={s.lgStroke} style={d(0.72)} d="M3.5 21 C 11 18.5, 19 14, 28.5 9.5"
        stroke={c.lime} strokeWidth="3.4" strokeLinecap="round" pathLength={1} />
    </>
  );
}

function Tally({ c }: { c: (typeof TONES)["dark"] }) {
  return <TallyMarks c={c} colors={[c.ink, c.ink, c.ink, c.ink]} />;
}

function TallyColor({ c }: { c: (typeof TONES)["dark"] }) {
  return <TallyMarks c={c} colors={c.marks} />;
}

const MARKS = { fold: Fold, ring: Ring, tally: Tally, "tally-color": TallyColor };

export const LogoContext = createContext<LogoVariant>("tally");

export function LineaMark({ size = 32, animated = false, variant, tone = "dark" }: {
  size?: number; animated?: boolean; variant?: LogoVariant; tone?: LogoTone;
}) {
  const ctx = useContext(LogoContext);
  const Mark = MARKS[variant ?? ctx];
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" fill="none" aria-hidden="true"
      className={animated ? s.markAnim : undefined}>
      <Mark c={TONES[tone]} />
    </svg>
  );
}

export function LineaLockup({ size = 30, variant, tone = "dark" }: { size?: number; variant?: LogoVariant; tone?: LogoTone }) {
  return (
    <span className={s.lockup} style={{ ["--mark" as string]: `${size}px` } as CSSProperties}>
      <LineaMark size={size} animated variant={variant} tone={tone} />
      <span className={s.wordmark} style={tone === "light" ? { color: TONES.light.ink } : undefined}>Linea</span>
    </span>
  );
}
