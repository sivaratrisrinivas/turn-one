import {getDailyMode} from "../src/game/tracks.ts";
import {createSimulation,stepSimulation} from "../src/game/engine.ts";
import {compactRunUrl,encodeGhostChallenge,unpackInput} from "../src/game/ghostCodec.ts";
import {raceStage} from "../src/game/raceStages.ts";
import {driveToFinish,driveToWin} from "../tests/referenceDriver.ts";

const mode=getDailyMode("2027-01-02"),sim=createSimulation(mode);
if(!sim.arcade)throw new Error("Expected arcade");
while(sim.arcade.retriesLeft===3)stepSimulation(sim,{left:true,right:false,brake:false});
const run=driveToFinish(sim);
if(run.status!=="finished"||run.arcade?.retriesLeft!==2)throw new Error("Fixture must finish with the spent retry");
const replay=createSimulation(mode),marks:Record<number,number>={};
for(const input of run.recordedInputs){
  stepSimulation(replay,unpackInput(input));
  const level=raceStage(replay.track,replay.player.s).level;
  if(!marks[level])marks[level]=replay.tick;
}
function linkFor(run:typeof sim){
  const url=new URL("http://localhost/");
  url.searchParams.set("ghost",encodeGhostChallenge(run.mode,run.time,run.recordedInputs));
  return compactRunUrl(url).replace("http://localhost","");
}
const wet=Array.from({length:48},(_,i)=>getDailyMode(new Date(Date.UTC(2027,0,2+i)).toISOString().slice(0,10))).find(m=>m.trackId==="singapore-wet");
if(!wet)throw new Error("Wet date missing");
const wetRun=driveToWin(wet);
const duel=driveToWin(getDailyMode("2027-01-03"));
console.log(JSON.stringify({link:linkFor(run),inputs:run.recordedInputs,time:run.time,retries:run.arcade.retriesLeft,
  marks:[marks[1]+400,marks[2]+260,marks[3]+240],duel:{link:linkFor(duel),inputs:duel.recordedInputs,time:duel.time},wet:{link:linkFor(wetRun),inputs:wetRun.recordedInputs.slice(0,400)}}));
