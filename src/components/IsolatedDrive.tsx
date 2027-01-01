"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { DT, stepSimulation } from "@/game/engine";
import { reconstructRun, drillCleared, type PracticeDrill, ghostForRun } from "@/game/practiceLab";
import type { DecodedGhostChallenge } from "@/game/ghostCodec";
import type { PitWorldMark } from "@/game/pitWall";
import { renderSimulation } from "@/game/renderer";
import { QUALITY_DPR, type RenderOptions } from "@/game/circuitArt";
import type { InputState, SimState } from "@/game/types";

type DrillProps={kind:"drill";drill:PracticeDrill};
type CoachProps={kind:"coached";original:DecodedGhostChallenge;marker:PitWorldMark;onResult:(sim:SimState)=>void};
type Props=(DrillProps|CoachProps)&{options:RenderOptions;onClose?:()=>void};

type DrivePhase="ready"|"running"|"success"|"failed";
const blankInput=():InputState=>({left:false,right:false,brake:false});

export default function IsolatedDrive(props:Props){
  const mode=props.kind==="drill"?props.drill.mode:props.original.mode;
  const launch=props.kind==="drill"?props.drill.launch:props.original.launchQuality;
  const originalInputs=props.kind==="drill"?props.drill.inputs:props.original.inputs;
  const startTick=props.kind==="drill"?props.drill.startTick:0;
  const targetS=props.kind==="drill"?props.drill.targetS:Infinity;
  const [origin]=useState(()=>reconstructRun(mode,originalInputs,launch,startTick));
  const [ghost]=useState(()=>props.kind==="drill"?props.drill.originalGhost:ghostForRun(props.original));
  const simRef=useRef(origin);
  const canvasRef=useRef<HTMLCanvasElement|null>(null);
  const inputRef=useRef<InputState>(blankInput());
  const phaseRef=useRef<DrivePhase>("ready");
  const [phase,setPhase]=useState<DrivePhase>("ready");
  const [hud,setHud]=useState({tick:origin.tick,s:origin.player.s,position:origin.position,time:origin.time,status:origin.status,message:""});
  const resultRef=useRef<(sim:SimState)=>void>(()=>{});
  resultRef.current=props.kind==="coached"?props.onResult:()=>{};
  const updateHud=useCallback((s:SimState)=>setHud({tick:s.tick,s:s.player.s,position:s.position,time:s.time,status:s.status,message:s.crash?.message??""}),[]);
  const reset=useCallback(()=>{
    inputRef.current=blankInput();
    simRef.current=reconstructRun(mode,originalInputs,launch,startTick);
    phaseRef.current="ready";setPhase("ready");updateHud(simRef.current);
  },[mode,originalInputs,launch,startTick,updateHud]);
  const begin=useCallback(()=>{
    if(phaseRef.current!=="ready")return;
    simRef.current.status="running";
    phaseRef.current="running";setPhase("running");
  },[]);
  useEffect(()=>{
    const map=(key:string):keyof InputState|null=>
      ["ArrowLeft","a","A"].includes(key)?"left":["ArrowRight","d","D"].includes(key)?"right":["ArrowDown","s","S"].includes(key)?"brake":null;
    const down=(e:KeyboardEvent)=>{
      if(e.target instanceof HTMLInputElement||e.target instanceof HTMLSelectElement)return;
      const k=map(e.key);
      if(k){e.preventDefault();inputRef.current[k]=true;}
      if(e.key===" "&&!(e.target instanceof HTMLButtonElement)){e.preventDefault();begin();}
    };
    const up=(e:KeyboardEvent)=>{const k=map(e.key);if(k)inputRef.current[k]=false;};
    const blur=()=>{inputRef.current=blankInput();};
    window.addEventListener("keydown",down);window.addEventListener("keyup",up);window.addEventListener("blur",blur);
    return()=>{window.removeEventListener("keydown",down);window.removeEventListener("keyup",up);window.removeEventListener("blur",blur);};
  },[begin]);
  useEffect(()=>{
    let raf=0,last=performance.now(),acc=0;
    let drawn:SimState|undefined,lastKey="";
    const frame=(now:number)=>{
      const elapsed=Math.min(.05,(now-last)/1000);last=now;
      const sim=simRef.current;
      if(phaseRef.current==="running"){
        acc+=elapsed;
        while(acc>=DT&&phaseRef.current==="running"){
          stepSimulation(sim,inputRef.current);acc-=DT;
          const passed=props.kind==="drill"&&drillCleared(sim,targetS);
          if(passed||sim.status==="finished"||sim.status==="crashed"){
            const success=passed||(props.kind==="coached"&&sim.status==="finished"&&sim.position===1);
            phaseRef.current=success?"success":"failed";setPhase(phaseRef.current);inputRef.current=blankInput();
            updateHud(sim);resultRef.current(sim);
            break;
          }
          if(sim.tick%4===0)updateHud(sim);
        }
      }else acc=0;
      const canvas=canvasRef.current;
      if(canvas){
        const {width:w0,height:h0}=canvas.getBoundingClientRect();
        const w=Math.max(240,Math.floor(w0)),h=Math.max(240,Math.floor(h0)),d=Math.min(QUALITY_DPR[props.options.quality],devicePixelRatio||1);
        const cw=Math.floor(w*d),ch=Math.floor(h*d);
        if(canvas.width!==cw||canvas.height!==ch){canvas.width=cw;canvas.height=ch;}
        const c=canvas.getContext("2d",{alpha:false});
        const key=[sim.tick,sim.status,w,h,d,props.options.quality,props.options.reducedMotion].join(":");
        if(c&&(drawn!==sim||lastKey!==key)){
          drawn=sim;lastKey=key;c.setTransform(d,0,0,d,0,0);
          renderSimulation(c,w,h,sim,0,[],props.kind==="drill"?[props.drill.scar]:[],[ghost],true,null,undefined,props.options,undefined,props.kind==="coached"?props.marker:undefined);
        }
      }
      raf=requestAnimationFrame(frame);
    };
    raf=requestAnimationFrame(frame);
    return()=>cancelAnimationFrame(raf);
  },[ghost,props.kind,props.options.quality,props.options.reducedMotion,targetS,updateHud]);
  const press=(key:"left"|"right"|"brake",e:React.PointerEvent<HTMLButtonElement>)=>{
    e.currentTarget.setPointerCapture(e.pointerId);inputRef.current[key]=true;
  };
  const release=(key:"left"|"right"|"brake")=>{inputRef.current[key]=false;};
  const controls=(["left","brake","right"] as const);
  return <div data-testid={props.kind==="drill"?"second-chance-drive":"pit-coached-drive"} className="min-w-0">
    <div className="mb-2 flex flex-wrap items-center justify-between gap-2 font-mono text-xs">
      <span className="text-[#ffb020] font-bold">{props.kind==="drill"?"REWIND PRACTICE · NO TRY USED":"COACHED RUN · UNRANKED"}</span>
      <span className="text-white">POSITION {hud.position}/16 · {hud.time.toFixed(2)}s</span>
    </div>
    <div className="relative h-[48dvh] min-h-[250px] max-h-[520px] overflow-hidden rounded-lg border border-white/15 bg-[#142128] sm:h-[54dvh]">
      <canvas ref={canvasRef} aria-label="Practice race" className="block h-full w-full touch-none"/>
      <div className="pointer-events-none absolute bottom-2 left-2 rounded bg-black/65 px-2 py-1 font-mono text-[10px] text-emerald-300">GREEN GHOST = OLD ATTEMPT</div>
      {phase!=="running"&&<div className="absolute inset-0 flex items-center justify-center bg-[#071019]/55 p-3">
        <div className="w-full max-w-sm rounded-lg border border-white/15 bg-[#0c141e]/95 p-4 text-center shadow-xl">
          {phase==="ready"?<>
            <h3 className="text-xl font-bold text-white">{props.kind==="drill"?"Change the ending":"Race with your friend's clue"}</h3>
            <p className="mt-2 text-sm text-slate-300">{props.kind==="drill"?`Rewound ${(props.drill.crash.time-startTick*DT).toFixed(1)}s. Get past the old crash mark.`:"Same track, rivals and launch as the failed run. The cyan mark is the one piece of advice."}</p>
            <button data-testid="isolated-start" onClick={begin} className="mt-3 w-full rounded bg-[#ff5500] p-3 font-bold text-[#091018]">{props.kind==="drill"?"TRY THE MOMENT":"START COACHED RUN"}</button>
          </>:<>
            <p className={`text-[10px] font-mono tracking-widest ${phase==="success"?"text-emerald-300":"text-[#ffb020]"}`}>{props.kind==="drill"?"DRILL COMPLETE":"RUN COMPLETE"}</p>
            <h3 data-testid="isolated-outcome" className="mt-1 text-xl font-bold text-white">{props.kind==="drill"?(phase==="success"?"YOU BEAT THE MISTAKE!":"Another way through?"):(phase==="success"?"FINISHED FIRST!":"Your coached run is recorded.")}</h3>
            <p className="mt-2 text-sm text-slate-300">{props.kind==="drill"?(phase==="success"?"Now try the entire race, without rewinding. Your real tries are unchanged.":hud.message||"Try another line. This does not spend a try."):hud.message||"Compare this run with the original in your return link."}</p>
            {props.kind==="drill"&&<button data-testid="isolated-retry" onClick={reset} className="mt-3 rounded border border-white/20 px-3 py-2 text-sm font-bold text-white">Retry moment</button>}
            {props.onClose&&<button data-testid="isolated-return" onClick={props.onClose} className="mt-3 ml-2 rounded bg-[#ff5500] px-3 py-2 font-bold text-[#091018]">Return to race</button>}
          </>}
        </div>
      </div>}
    </div>
    <div className="mt-2 grid grid-cols-3 gap-2">
      {controls.map(key=><button key={key} aria-label={key==="left"?"Practice left":key==="right"?"Practice right":"Practice brake"} type="button" onPointerDown={e=>press(key,e)} onPointerUp={()=>release(key)} onPointerCancel={()=>release(key)} onLostPointerCapture={()=>release(key)} className="touch-none rounded border border-white/15 bg-[#16212d] py-3 text-sm font-bold text-white active:bg-[#ff5500] active:text-black">{key==="left"?"◀ LEFT":key==="right"?"RIGHT ▶":"BRAKE"}</button>)}
    </div>
    <p className="mt-1 text-center text-[11px] text-slate-400">Arrow keys or touch paddles · automatic throttle · no ranked attempts spent.</p>
  </div>;
}
