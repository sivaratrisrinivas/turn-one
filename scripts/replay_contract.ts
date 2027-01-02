import {createHash} from "node:crypto";
import {getDailyMode, getPracticeMode, getFreePracticeMode, getGauntletMode} from "../src/game/tracks.ts";
import {getLeagueMode} from "../src/game/league.ts";
import {createSimulation, stepSimulation} from "../src/game/engine.ts";
import {encodeGhostChallenge, decodeGhostChallenge} from "../src/game/ghostCodec.ts";
import {driveToWin} from "../tests/referenceDriver.ts";
import type {AiCarState, SimState, GameMode} from "../src/game/types.ts";

const digest = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const car = (c: AiCarState) => [c.id,c.archetype,c.s,c.d,c.v,c.x,c.y,c.heading,c.yawOffset,c.isBraking,c.isSpinning,c.defending,c.reactionBrake,c.traffic];
function frame(s: SimState) {
  const p=s.player, a=s.arcade;
  return [
    s.status,s.time,s.position,s.crash,s.hitStopTimer,s.camera,
    [p.s,p.d,p.v,p.vd,p.x,p.y,p.heading,p.isBraking,p.steerBufferDir,p.steerBufferTimer,p.boostTimer,p.launchSurgeTimer,p.bogTimer],
    s.aiCars.map(car), s.gauntlet, a && [a.retriesLeft,a.invulnTimer,a.nextSpawnS,a.nextTrafficId,a.trafficCars.map(car),a.scars,a.lastImpact],
    s.overtakeEvents,s.nearMissEvents,s.packMoves,
  ];
}
export function legacyReplayContract() {
  const modes: GameMode[] = [
    ...(["classic","three-turn","reactive","endurance","arcade","progressive"] as const).flatMap(route =>
      ["2027-01-02","2027-01-08","2027-01-15"].map(date=>getDailyMode(date,route))),
    getPracticeMode("monaco-sainte-devote"), getFreePracticeMode("singapore-wet"), getGauntletMode(),
  ];
  for(let i=0;i<5;i++){const mode=getLeagueMode(i);if(mode)modes.push(mode);}
  return modes.flatMap(mode => (["normal","bog","perfect"] as const).map(launch => {
    const sim=createSimulation(mode,launch),frames:unknown[]=[];
    for(let i=0;i<600;i++){
      stepSimulation(sim,{left:i%60<18,right:i%60>35,brake:i%120<25});
      if(i%40===0)frames.push(frame(sim));
    }
    const driven=mode.kind==="gauntlet"?sim:driveToWin(mode,launch);
    const code=mode.kind==="gauntlet"?"":encodeGhostChallenge(mode,driven.time,driven.recordedInputs,launch);
    return {mode,launch,digest:digest([frames,frame(driven),driven.recordedInputs,code,code&&decodeGhostChallenge(code)])};
  }));
}
