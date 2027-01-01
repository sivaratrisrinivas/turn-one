import { createSimulation, replayInputsToGhostFrames, stepSimulation } from "./engine.ts";
import { decodeInputStream, unpackInput, type DecodedGhostChallenge } from "./ghostCodec.ts";
import type { AttemptRecord, CrashScar, GameMode, GhostReplay, LaunchQuality, SimState } from "./types.ts";

export function reconstructRun(mode: GameMode, inputs: readonly number[], launch: LaunchQuality, tick=inputs.length):SimState {
  const sim=createSimulation(mode,launch);
  for(let i=0;i<Math.min(tick,inputs.length);i++){
    if(sim.status==="crashed"||sim.status==="finished")break;
    stepSimulation(sim,unpackInput(inputs[i]));
  }
  return sim;
}

export interface PracticeDrill {
  mode: GameMode;
  inputs: number[];
  launch: LaunchQuality;
  startTick: number;
  targetS: number;
  crash: NonNullable<SimState["crash"]>;
  originalGhost: GhostReplay;
  scar: CrashScar;
}

/** Only physical impacts can be rewound. A finish outside P1 is not a crash drill. */
export function makeDrill(mode: GameMode, run: AttemptRecord): PracticeDrill | null {
  if(mode.kind==="gauntlet"||run.won||!run.rleInputs)return null;
  const inputs=decodeInputStream(run.rleInputs);
  if(!inputs?.length)return null;
  const launch=run.launchQuality??"normal";
  const original=reconstructRun(mode,inputs,launch);
  if(!original.crash||original.crash.culpritArchetype==="pace"||original.status!=="crashed")return null;
  const ghost=replayInputsToGhostFrames(mode,inputs,launch);
  return {
    mode,inputs,launch,startTick:Math.max(0,original.tick-120),
    targetS:Math.min(original.track.finishS,original.crash.s+14),
    crash:original.crash,
    originalGhost:{kind:"attempt",label:"OLD",attemptNumber:run.attemptNumber,frames:ghost.frames,finishTime:ghost.finishTime},
    scar:{attemptNumber:run.attemptNumber,x:original.crash.x,y:original.crash.y,heading:original.crash.heading,skidTrail:original.recentTrail.slice(-12)},
  };
}

export function drillCleared(sim: SimState,targetS:number):boolean{
  return sim.player.s>=targetS && (sim.status!=="crashed"||sim.crash?.culpritArchetype==="pace");
}

export function ghostForRun(run:DecodedGhostChallenge,label="OLD"):GhostReplay {
  const replay=replayInputsToGhostFrames(run.mode,run.inputs,run.launchQuality);
  return {kind:"attempt",label,frames:replay.frames,finishTime:replay.finishTime};
}
