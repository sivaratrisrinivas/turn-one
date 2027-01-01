"use client";

import { canEnterLeague, LEAGUE_CHAPTERS, type LeagueProgress } from "@/game/league";

interface Props {progress:LeagueProgress; onSelect:(chapter:number)=>void; onClose:()=>void}

export default function LeagueModal({progress,onSelect,onClose}:Props){
  const won=LEAGUE_CHAPTERS.filter((_,i)=>Boolean(progress[i])).length;
  return <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#071019]/90 p-3 sm:p-6" data-testid="league-modal" role="dialog" aria-modal="true" aria-label="Rival League">
    <section className="max-h-full w-full max-w-2xl overflow-y-auto rounded-xl border border-white/15 bg-[#0e151e] p-4 shadow-2xl sm:p-6">
      <header className="flex items-start justify-between gap-3 border-b border-white/10 pb-3">
        <div><p className="font-mono text-xs tracking-widest text-[#ffb020]">CHAMPIONSHIP · {won}/{LEAGUE_CHAPTERS.length} WINS</p>
          <h2 className="mt-1 text-2xl font-bold text-white">Rival League</h2>
          <p className="mt-1 text-sm text-slate-300">Your understanding is your upgrade. Beat each rival to unlock the next.</p></div>
        <button aria-label="Close league" onClick={onClose} className="rounded border border-white/15 px-3 py-2 text-sm text-slate-200">Close</button>
      </header>
      <div className="mt-3 space-y-2.5">
        {LEAGUE_CHAPTERS.map((chapter,i)=>{
          const unlocked=canEnterLeague(progress,i),best=progress[i];
          return <button type="button" key={chapter.title} data-testid={`league-chapter-${i}`} disabled={!unlocked} onClick={()=>onSelect(i)}
            className={`flex w-full items-center gap-3 rounded-lg border p-3 text-left transition ${!unlocked?"border-white/5 bg-white/[.02] opacity-50":best?"border-emerald-400/35 bg-emerald-400/[.06] hover:bg-emerald-400/10":"border-[#ffb020]/45 bg-[#ffb020]/[.07] hover:bg-[#ffb020]/10"}`}>
              <span className="grid h-11 w-11 shrink-0 place-items-center rounded-md border border-white/10 bg-[#0a1018] font-mono font-bold text-[#ffb020]">{String(i+1).padStart(2,"0")}</span>
              <span className="min-w-0 flex-1"><span className="block font-bold text-white">{chapter.title}</span><span className="mt-1 block text-xs leading-relaxed text-slate-300">{chapter.lesson}</span>
              {best&&<span className="mt-1 block text-[10px] font-bold text-emerald-300">P1 · {best.attempts} {best.attempts===1?"try":"tries"} · {best.time.toFixed(2)}s</span>}</span>
              <span className="shrink-0 font-mono text-[10px] font-bold text-slate-300">{!unlocked?"LOCKED":best?"REPLAY":"RACE →"}</span>
          </button>
        })}
      </div>
      {won===LEAGUE_CHAPTERS.length&&<p className="mt-3 rounded bg-emerald-400/10 p-3 text-center font-bold text-emerald-300" data-testid="league-champion">🏁 Night champion. You learned every rival.</p>}
      <p className="mt-3 text-xs text-slate-400">Six tries per session. If you run out, practice the mistakes and begin a new session. Progress is saved on this device.</p>
    </section>
  </div>
}
