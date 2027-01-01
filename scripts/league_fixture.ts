// A test-only fixture: genuine successful input streams from the deterministic reference driver.
import {getLeagueMode,LEAGUE_CHAPTERS} from "../src/game/league.ts";
import {createEmptySession} from "../src/game/share.ts";
import {encodeInputStream} from "../src/game/ghostCodec.ts";
import {driveToWin} from "../tests/referenceDriver.ts";
const fixtures=[];
for(let i=0;i<LEAGUE_CHAPTERS.length;i++){
  const mode=getLeagueMode(i)!;
  const sim=driveToWin(mode);
  if(sim.status!=="finished"||sim.position!==1)throw new Error("Fixture did not win");
  fixtures.push({
    ...createEmptySession(mode),attempts:[{
      attemptNumber:1,won:true,position:1,time:sim.time,maxS:sim.track.finishS,segmentsReached:6,crashMessage:null,
      rleInputs:encodeInputStream(sim.recordedInputs),launchQuality:sim.launchQuality,crashScar:null,
      nearMissCount:sim.nearMissCount,closestShaveMeters:sim.closestShaveMeters,closestShaveCarId:sim.closestShaveCarId
    }],won:true,completed:true,bestS:sim.track.finishS,bestPath:sim.pathHistory,unlockedChalkS:sim.track.finishS
  });
}
console.log(JSON.stringify(fixtures));
