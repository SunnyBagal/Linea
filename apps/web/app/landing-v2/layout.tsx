import type { Metadata } from "next";
import { IBM_Plex_Mono, Onest, Shantell_Sans } from "next/font/google";
import type { ReactNode } from "react";

const display = Shantell_Sans({ subsets: ["latin"], axes: ["BNCE", "INFM"], variable: "--f-display" });
const sans = Onest({ subsets: ["latin"], variable: "--f-sans" });
const mono = IBM_Plex_Mono({ subsets: ["latin"], weight: ["400", "500"], variable: "--f-mono" });

export const metadata: Metadata = {
  title: "Linea",
  description: "A real-time collaborative whiteboard built on an append-only operation log.",
  icons: { icon: "/linea-mark-tally.svg" },
};

export default function Layout({ children }: { children: ReactNode }) {
  return <div className={`${display.variable} ${sans.variable} ${mono.variable}`}>{children}</div>;
}
