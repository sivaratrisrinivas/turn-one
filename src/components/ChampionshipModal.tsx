"use client";

import React from "react";
import { CHAMPIONSHIP_TRACK_IDS, getTrack } from "@/game/tracks";
import { countTotalMedals } from "@/game/share";
import type { ChampionshipProgress, TrackId } from "@/game/types";

interface Props {
  progress: ChampionshipProgress;
  activeTrackId: TrackId;
  isDailyActive: boolean;
  onSelectCircuit: (trackId: TrackId) => void;
  onClose: () => void;
}

export default function ChampionshipModal({
  progress,
  activeTrackId,
  isDailyActive,
  onSelectCircuit,
  onClose,
}: Props) {
  const totalMedals = countTotalMedals(progress);

  return (
    <div
      data-testid="championship-modal"
      className="fixed inset-0 z-40 flex items-center justify-center bg-[#0B0D10]/85 p-3 backdrop-blur-md sm:p-6"
    >
      <div className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-lg border border-white/[0.14] bg-[#0E1116] shadow-[0_32px_100px_rgba(0,0,0,0.9)]">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-white/[0.08] px-5 py-4">
          <div>
            <div className="flex items-center gap-2 font-mono text-[10px] tracking-[0.2em] text-[#FFB020]">
              <span className="h-1.5 w-1.5 rounded-full bg-[#FFB020]" />
              <span>NIGHT WORLD TOUR · 12 CIRCUITS</span>
            </div>
            <h2 className="mt-1 text-xl font-bold tracking-tight text-white">
              Championship Telemetry
            </h2>
          </div>
          <div className="flex items-center gap-4">
            <div className="rounded border border-white/10 bg-[#141820] px-3 py-1.5 font-mono text-xs">
              <span className="text-slate-400">MEDALS </span>
              <span className="font-bold text-[#FFB020]">{totalMedals} / 36</span>
            </div>
            <button
              type="button"
              data-testid="close-tour-btn"
              onClick={onClose}
              className="rounded border border-white/15 bg-[#161a22] px-3 py-1.5 font-mono text-xs font-bold text-slate-300 hover:bg-white/10 hover:text-white"
            >
              CLOSE ×
            </button>
          </div>
        </div>

        {/* Medal Key */}
        <div className="flex flex-wrap items-center gap-4 border-b border-white/[0.06] bg-[#0B0D10]/60 px-5 py-2 font-mono text-[10px] tracking-wider text-slate-400">
          <span>
            <span className="text-amber-600">● BRONZE</span> Clear P1
          </span>
          <span>
            <span className="text-slate-200">● SILVER</span> ≤3 tries or under Par
          </span>
          <span>
            <span className="text-yellow-400">● GOLD</span> Blind Run #1 or ≥4 grazes under Par
          </span>
        </div>

        {/* 12-Circuit Grid */}
        <div className="grid grid-cols-1 gap-2.5 overflow-y-auto p-5 sm:grid-cols-2 lg:grid-cols-3">
          {CHAMPIONSHIP_TRACK_IDS.map((id) => {
            const t = getTrack(id);
            const m = progress[id] ?? {
              bronze: false,
              silver: false,
              gold: false,
              bestTimeMs: null,
              bestAttempts: null,
            };
            const isSelected = !isDailyActive && activeTrackId === id;

            return (
              <button
                key={id}
                type="button"
                data-testid={`tour-circuit-${id}`}
                onClick={() => onSelectCircuit(id)}
                className={`group flex flex-col justify-between rounded-lg border p-3.5 text-left transition ${
                  isSelected
                    ? "border-[#FF5500] bg-[#FF5500]/10"
                    : "border-white/[0.08] bg-[#131720] hover:border-white/25 hover:bg-[#171c27]"
                }`}
              >
                <div>
                  <div className="flex items-center justify-between font-mono text-[10px] tracking-widest">
                    <span className="text-slate-500">
                      {String(t.order).padStart(2, "0")} · {t.countryCode}
                    </span>
                    {/* 3 Hardware LED Medal Pips */}
                    <div className="flex items-center gap-1.5" aria-label="Medals earned">
                      <span
                        title="Bronze"
                        className={`h-2 w-2 rounded-full ${
                          m.bronze
                            ? "bg-amber-600 shadow-[0_0_6px_rgba(217,119,6,0.8)]"
                            : "bg-white/10"
                        }`}
                      />
                      <span
                        title="Silver"
                        className={`h-2 w-2 rounded-full ${
                          m.silver
                            ? "bg-slate-200 shadow-[0_0_6px_rgba(226,232,240,0.8)]"
                            : "bg-white/10"
                        }`}
                      />
                      <span
                        title="Gold"
                        className={`h-2 w-2 rounded-full ${
                          m.gold
                            ? "bg-yellow-400 shadow-[0_0_8px_rgba(250,204,21,0.9)]"
                            : "bg-white/10"
                        }`}
                      />
                    </div>
                  </div>

                  <h3 className="mt-1.5 font-sans text-sm font-bold text-white group-hover:text-[#FFB020]">
                    {t.name}
                  </h3>
                  <p className="mt-0.5 line-clamp-2 text-[11px] text-slate-400">{t.subtitle}</p>
                </div>

                {/* Condition Badges & Par/Best */}
                <div className="mt-3 flex items-center justify-between gap-2 border-t border-white/[0.06] pt-2 font-mono text-[9px] tracking-wider">
                  <div className="flex flex-wrap gap-1">
                    {t.isWet && (
                      <span className="rounded border border-sky-400/40 bg-sky-500/15 px-1.5 py-0.5 text-sky-300">
                        WET
                      </span>
                    )}
                    {t.streetWalls && (
                      <span className="rounded border border-rose-400/40 bg-rose-500/15 px-1.5 py-0.5 text-rose-300">
                        WALLS
                      </span>
                    )}
                    {t.oilPatch && (
                      <span className="rounded border border-violet-400/40 bg-violet-500/15 px-1.5 py-0.5 text-violet-300">
                        OIL
                      </span>
                    )}
                    {t.hasChainReaction && (
                      <span className="rounded border border-amber-400/40 bg-amber-500/15 px-1.5 py-0.5 text-amber-300">
                        INCIDENT
                      </span>
                    )}
                  </div>
                  <span className="shrink-0 text-slate-400">
                    {m.bestTimeMs !== null
                      ? `BEST ${(m.bestTimeMs / 1000).toFixed(2)}s`
                      : `PAR ${(t.parTimeMs / 1000).toFixed(2)}s`}
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
