import type { ButtonHTMLAttributes, ReactNode } from "react";
import type { TrackDef } from "@/game/types";

const BUTTON_COLORS = {
  neutral: "border-white/15 bg-[#161a22] text-slate-200 hover:bg-white/10",
  orange: "border-[#FF5500] bg-[#FF5500] text-[#0B0D10] hover:bg-[#ff6a1f]",
  green: "border-emerald-400/50 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25",
  cyan: "border-cyan-400/50 bg-cyan-500/15 text-cyan-300 hover:bg-cyan-500/25",
  amber: "border-[#FFB020]/45 bg-[#FFB020]/10 text-[#FFB020]",
} as const;

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  tone?: keyof typeof BUTTON_COLORS;
  compact?: boolean;
};

export function GameButton({tone = "neutral", compact, className = "", ...props}: ButtonProps) {
  const size = compact ? "px-2.5 py-1 text-[10px]" : "px-3 py-2.5 text-[11px]";
  return <button type="button" className={`rounded border font-mono font-bold tracking-wider transition ${size} ${BUTTON_COLORS[tone]} ${className}`} {...props} />;
}

export function Metric({label, children, bordered = true}: {label: string; children: ReactNode; bordered?: boolean}) {
  return <div className={`flex flex-col ${bordered ? "border-l border-white/15 pl-3" : ""}`}>
    <span className="text-[9px] font-bold tracking-widest text-slate-400">{label}</span>
    {children}
  </div>;
}

export function RaceCard({children, testId, launch}: {children: ReactNode; testId?: string; launch?: boolean}) {
  return <div className={`absolute inset-0 flex items-center justify-center px-4 ${launch
    ? "z-10 bg-[#0B0D10]/50 pb-4 pt-28 backdrop-blur-[1.5px] sm:py-4"
    : "z-20 bg-[#0B0D10]/75 p-4 backdrop-blur-sm"}`}>
    <section data-testid={testId} className="max-h-full w-full max-w-md overflow-y-auto rounded-lg border border-white/[0.14] bg-[#0E1116]/95 p-4 shadow-[0_24px_80px_rgba(0,0,0,0.8)] sm:p-6">
      {children}
    </section>
  </div>;
}

export function StatusLine({left, right, tone = "amber"}: {left: ReactNode; right: ReactNode; tone?: "amber" | "green" | "red"}) {
  const color = {amber:"text-[#FFB020]",green:"text-emerald-400",red:"text-[#FF3B30]"}[tone];
  return <div className="flex items-center justify-between gap-2 border-b border-white/[0.08] pb-3 font-mono text-[10px] tracking-widest">
    <span className={color}>{left}</span><span className="text-slate-400">{right}</span>
  </div>;
}

export function TrackBadges({track, compact = false}: {track: TrackDef; compact?: boolean}) {
  const badges = [
    {show: !compact, text: `PAR ${(track.parTimeMs / 1000).toFixed(2)}S`, color: "border-white/10 bg-[#141820] text-slate-300"},
    {show: track.isWet, text: compact ? "WET" : "WET NIGHT", color: "border-sky-400/40 bg-sky-500/15 text-sky-300"},
    {show: track.streetWalls, text: compact ? "WALLS" : "STREET WALLS", color: "border-rose-400/40 bg-rose-500/15 text-rose-300"},
    {show: Boolean(track.oilPatch), text: compact ? "OIL" : "OIL PATCH", color: "border-violet-400/40 bg-violet-500/15 text-violet-300"},
    {show: track.hasChainReaction, text: compact ? "INCIDENT" : "CHAIN INCIDENT", color: "border-amber-400/40 bg-amber-500/15 text-amber-300"},
  ];
  return <div className={`flex flex-wrap gap-1.5 font-mono tracking-wider ${compact ? "text-[9px]" : "mt-3 text-[10px]"}`}>
    {badges.filter(badge => badge.show).map(({text, color}) =>
      <span key={text} className={`rounded border px-2 py-0.5 ${color}`}>{text}</span>)}
  </div>;
}
