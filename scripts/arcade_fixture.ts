import { createSimulation,stepSimulation } from "../src/game/engine.ts";
import { getPracticeMode, sampleTrack } from "../src/game/tracks.ts";
import { encodeGhostChallenge, unpackInput } from "../src/game/ghostCodec.ts";
import { driveToWin } from "../tests/referenceDriver.ts";
const fixtures=["monza-t1","monaco-sainte-devote","singapore-wet","yas-marina-hairpin"].map(id=>{
 const mode=getPracticeMode(id),s=createSimulation(mode);
 const proof=driveToWin(mode);
 for(const bits of proof.recordedInputs){
   stepSimulation(s,unpackInput(bits));
   if(s.player.s>100 && Math.abs(sampleTrack(s.track,s.player.s).curvature)>.004)break;
 }
 const captureTick=s.tick;
 while(s.status==="running"&&s.tick<captureTick+240)stepSimulation(s,{left:true,right:false,brake:false});
 if(s.status!=="crashed")throw Error("Expected actual failure");
 return {id,pit:encodeGhostChallenge(mode,s.time,s.recordedInputs),tick:captureTick};
});
console.log(JSON.stringify(fixtures));
