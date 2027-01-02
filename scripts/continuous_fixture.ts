import { getDailyMode } from "../src/game/tracks.ts";
import { driveToWin } from "../tests/referenceDriver.ts";
import { reconstructRun } from "../src/game/practiceLab.ts";
import { stepSimulation } from "../src/game/engine.ts";
import { encodeGhostChallenge } from "../src/game/ghostCodec.ts";
const mode=getDailyMode("2027-01-02","arcade"),win=driveToWin(mode);
const fail=reconstructRun(mode,win.recordedInputs.slice(0,Math.floor(60*60)),"normal");
while(fail.status==="running"&&fail.tick<win.tick+300)stepSimulation(fail,{left:true,right:false,brake:true});
if(fail.status!=="crashed"||fail.arcade!.retriesLeft!==0)throw Error("Expected exhausted real late failure");
const old=getDailyMode("2027-01-02","endurance"),oldWin=driveToWin(old);
console.log(JSON.stringify({pit:encodeGhostChallenge(mode,fail.time,fail.recordedInputs),
  lateTick:3600,failTick:fail.tick,firstRecoveryTick:fail.arcade!.scars[0].crashTick,
  oldGhost:encodeGhostChallenge(old,oldWin.time,oldWin.recordedInputs),oldDate:"2027-01-02"}));
