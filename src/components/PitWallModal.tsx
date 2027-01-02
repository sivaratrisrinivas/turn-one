"use client";
import {useEffect,useMemo,useRef,useState} from "react";
import type {RenderOptions} from "@/game/circuitArt";
import {QUALITY_DPR} from "@/game/circuitArt";
import {DT,stepSimulation} from "@/game/engine";
import {encodeGhostChallenge,unpackInput,type DecodedGhostChallenge} from "@/game/ghostCodec";
import {ghostForRun,reconstructRun} from "@/game/practiceLab";
import {comparePitRuns,locatePitMark,pitUrl,PIT_ACTION_LABELS,type PitAction,type PitLink,type PitMark,type PitWorldMark} from "@/game/pitWall";
import type {SimState} from "@/game/types";
import {renderSimulation} from "@/game/renderer";
import IsolatedDrive from "./IsolatedDrive";
import ShareLink from "./ShareLink";

interface ReplayProps{
  primary:DecodedGhostChallenge;
  original?:DecodedGhostChallenge;
  marker?:PitWorldMark;
  options:RenderOptions;
  onMark?:(mark:PitMark)=>void;
}
function PitReplay({primary,original,marker,options,onMark}:ReplayProps){
  const total=primary.inputs.length;
  const [initial]=useState(()=>reconstructRun(primary.mode,primary.inputs,primary.launchQuality,Math.max(0,total-60)));
  const simRef=useRef(initial);
  const canvasRef=useRef<HTMLCanvasElement|null>(null);
  const playRef=useRef(false);
  const [playing,setPlaying]=useState(false);
  const [tick,setTick]=useState(initial.tick);
  const [position,setPosition]=useState(initial.position);
  const originalGhost=useMemo(()=>original?ghostForRun(original):null,[original]);
  const markerRef=useRef(marker);markerRef.current=marker;
  const optionsRef=useRef(options);optionsRef.current=options;
  function seek(n:number){
    playRef.current=false;setPlaying(false);
    simRef.current=reconstructRun(primary.mode,primary.inputs,primary.launchQuality,n);
    setTick(simRef.current.tick);setPosition(simRef.current.position);
  }
  function togglePlay(){
    if(playRef.current){playRef.current=false;setPlaying(false);return;}
    if(simRef.current.tick>=total)seek(0);
    playRef.current=true;setPlaying(true);
  }
  function markHere(action:PitAction){
    const t=Math.min(total-1,simRef.current.tick);
    seek(t);onMark?.({tick:t,action});
  }
  useEffect(()=>{
    let raf=0,last=performance.now(),acc=0,lastKey="",lastSim:SimState|undefined,lastMarker:PitWorldMark|undefined;
    const frame=(now:number)=>{
      const elapsed=Math.min(.05,(now-last)/1000);last=now;
      const sim=simRef.current;
      if(playRef.current){
        acc+=elapsed;
        while(acc>=DT&&playRef.current){
          if(sim.tick>=total||sim.status==="crashed"||sim.status==="finished"){
            playRef.current=false;setPlaying(false);setTick(sim.tick);setPosition(sim.position);break;
          }
          stepSimulation(sim,unpackInput(primary.inputs[sim.tick]));acc-=DT;
          if(sim.tick%3===0){setTick(sim.tick);setPosition(sim.position);}
        }
      }else acc=0;
      const canvas=canvasRef.current;
      if(canvas){
        const o=optionsRef.current,mark=markerRef.current;
        const rect=canvas.getBoundingClientRect(),w=Math.max(240,Math.floor(rect.width)),h=Math.max(240,Math.floor(rect.height));
        const d=Math.min(devicePixelRatio||1,QUALITY_DPR[o.quality]),cw=Math.floor(w*d),ch=Math.floor(h*d);
        if(canvas.width!==cw||canvas.height!==ch){canvas.width=cw;canvas.height=ch;}
        const c=canvas.getContext("2d",{alpha:false});
        const key=[w,h,d,sim.tick,o.quality,o.reducedMotion].join(":");
        if(c&&(key!==lastKey||lastSim!==sim||lastMarker!==mark)){
          lastKey=key;lastSim=sim;lastMarker=mark;c.setTransform(d,0,0,d,0,0);
          renderSimulation(c,w,h,sim,0,[],[],originalGhost?[originalGhost]:[],Boolean(originalGhost),null,undefined,o,undefined,mark);
        }
      }
      raf=requestAnimationFrame(frame);
    };
    raf=requestAnimationFrame(frame);
    return()=>cancelAnimationFrame(raf);
  },[primary,total,originalGhost]);
  return <div>
    <div className="mb-2 flex justify-between gap-2 font-mono text-xs text-slate-300">
      <span>POSITION {position}/16</span><span data-testid="pit-replay-time">{(tick*DT).toFixed(2)} / {(total*DT).toFixed(2)}s</span>
    </div>
    <div className="h-[42dvh] min-h-[220px] max-h-[440px] overflow-hidden rounded-lg border border-white/15 bg-[#142128] sm:h-[52dvh]">
      <canvas ref={canvasRef} aria-label="Pit Wall replay" className="block h-full w-full"/>
    </div>
    <div className="mt-2 flex items-center gap-3">
      <button data-testid="pit-play" type="button" onClick={togglePlay} className="rounded border border-white/20 px-4 py-2 font-bold text-white">{playing?"PAUSE":"PLAY"}</button>
      <input data-testid="pit-scrub" aria-label="Replay moment" type="range" min={0} max={total} step={1} value={tick} onChange={e=>seek(Number(e.currentTarget.value))} className="min-w-0 flex-1 accent-cyan-400"/>
    </div>
    {onMark&&<div className="mt-3">
      <p className="text-xs text-slate-300">Pause at the moment that matters. Choose one instruction. You can replace it, not add a second.</p>
      <div className="mt-2 grid grid-cols-3 gap-2">
        {(["left","brake","right"] as const).map(action=><button type="button" key={action} data-testid={`pit-mark-${action}`} onClick={()=>markHere(action)}
          className={`rounded border px-2 py-3 text-xs font-bold ${marker?.action===action&&marker.tick===tick?"border-cyan-300 bg-cyan-400/25 text-cyan-200":"border-white/15 bg-[#16212d] text-white hover:bg-cyan-400/15"}`}>{PIT_ACTION_LABELS[action]}</button>)}
      </div>
    </div>}
  </div>;
}

export default function PitWallModal({link,invite,options,onClose}:{link:PitLink;invite?:boolean;options:RenderOptions;onClose:()=>void}){
  const [mark,setMark]=useState<PitMark|null>(link.kind==="coach"?null:link.mark);
  const [resultCode,setResultCode]=useState<string|null>(null);
  const marker=useMemo(()=>mark?locatePitMark(link.original,mark):undefined,[link.original,mark]);
  const compare=useMemo(()=>link.kind==="result"?comparePitRuns(link.original,link.result):null,[link]);
  const base=typeof window!=="undefined"?window.location.href:"http://localhost/";
  function recordResult(sim:SimState){
    setResultCode(encodeGhostChallenge(sim.mode,sim.time,sim.recordedInputs,sim.launchQuality));
  }
  const title=invite?"Send a mistake":link.kind==="coach"?"You're the race engineer":link.kind==="drive"?"Your friend saw something": "Did the advice help?";
  return <div data-testid="pit-wall-modal" role="dialog" aria-modal="true" aria-label="Pit Wall" className="fixed inset-0 z-50 flex items-center justify-center bg-[#071019]/90 p-2 sm:p-5">
    <section className="max-h-full w-full max-w-4xl overflow-y-auto rounded-xl border border-cyan-400/20 bg-[#0e151e] p-3 sm:p-5">
      <header className="mb-3 flex items-start justify-between gap-3">
        <div><p className="font-mono text-[10px] tracking-widest text-cyan-300">PIT WALL · ONE CLUE</p>
          <h2 className="text-xl font-bold text-white">{title}</h2>
          <p className="mt-1 text-xs text-slate-300">{invite?"A friend watches your failed race and puts one marker on the road.":link.kind==="coach"?"Watch the real failed run. Place one piece of advice and send it back.":link.kind==="drive"?"Race the same start and rivals, with just their one marker. No daily try is used.":"Watch the new run next to the original. Green ghost = old attempt."}</p></div>
        <button aria-label="Close Pit Wall" onClick={onClose} className="shrink-0 rounded border border-white/15 px-3 py-2 text-sm text-white">Close</button>
      </header>
      {invite?<ShareLink url={pitUrl(base,link.originalCode)} label="Your friend's coaching link" testId="pit-request-link"/>:
      link.kind==="coach"?<>
        <PitReplay primary={link.original} marker={marker} options={options} onMark={setMark}/>
        {mark?<ShareLink url={pitUrl(base,link.originalCode,mark)} label={`One marker: ${PIT_ACTION_LABELS[mark.action]} at ${(mark.tick*DT).toFixed(2)}s`} testId="pit-advice-link"/>:<p className="mt-3 text-center text-sm text-slate-400">No advice yet. Choose a moment and one instruction.</p>}
      </>:link.kind==="drive"&&marker?<>
        <div data-testid="pit-coach-note" className="mb-3 rounded border border-cyan-400/35 bg-cyan-400/10 p-2 text-center text-sm font-bold text-cyan-200">{PIT_ACTION_LABELS[link.mark.action]} at {(link.mark.tick*DT).toFixed(2)}s in the original run</div>
        <IsolatedDrive kind="coached" original={link.original} marker={marker} options={options} onResult={recordResult}/>
        {resultCode&&<ShareLink url={pitUrl(base,link.originalCode,link.mark,resultCode)} label="Send your coached result back" testId="pit-result-link"/>}
      </>:link.kind==="result"&&compare?<>
        <div data-testid="pit-comparison" className="mb-3 grid grid-cols-2 gap-2">
          <div className="rounded border border-white/10 p-2"><p className="text-xs text-slate-400">BEFORE</p><p className="text-sm font-bold text-white">{compare.oldS.toFixed(1)} m · P{compare.oldPosition}</p></div>
          <div className="rounded border border-cyan-400/30 bg-cyan-500/5 p-2"><p className="text-xs text-cyan-200">AFTER</p><p className="text-sm font-bold text-white">{compare.newS.toFixed(1)} m · P{compare.newPosition}</p></div>
          <p className="col-span-2 text-center text-sm text-cyan-200">{compare.won?compare.newPosition===1?"🏁 Finished first!":`🏁 Finished P${compare.newPosition}!`:compare.distanceDelta>.5?`+ ${compare.distanceDelta.toFixed(1)} m further`:compare.distanceDelta<-.5?`${Math.abs(compare.distanceDelta).toFixed(1)} m shorter this time`:"Same distance this time"}</p>
        </div>
        <PitReplay primary={link.result} original={link.original} marker={marker} options={options}/>
      </>:null}
    </section>
  </div>;
}
