"use client";
import IsolatedDrive from "./IsolatedDrive";
import type {PracticeDrill} from "@/game/practiceLab";
import type {RenderOptions} from "@/game/circuitArt";

export default function SecondChanceModal({drill,options,onClose}:{drill:PracticeDrill;options:RenderOptions;onClose:()=>void}){
  return <div data-testid="second-chance-modal" role="dialog" aria-modal="true" aria-label="Second Chance" className="fixed inset-0 z-50 flex items-center justify-center bg-[#071019]/90 p-2 sm:p-5">
    <section className="max-h-full w-full max-w-4xl overflow-y-auto rounded-xl border border-white/15 bg-[#0e151e] p-3 sm:p-5">
      <header className="mb-3 flex items-start justify-between gap-3">
        <div><p className="font-mono text-[10px] tracking-widest text-[#ffb020]">TURN ONE · TRAINING</p><h2 className="text-xl font-bold text-white">Second Chance</h2><p className="text-xs text-slate-300">Your old ghost follows the exact failed drive. Escape it.</p></div>
        <button aria-label="Close Second Chance" onClick={onClose} className="rounded border border-white/15 px-3 py-2 text-sm text-white">Close</button>
      </header>
      <IsolatedDrive kind="drill" drill={drill} options={options} onClose={onClose}/>
    </section>
  </div>;
}
