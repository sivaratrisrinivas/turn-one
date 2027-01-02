import assert from "node:assert/strict";
import test from "node:test";
import {createSimulation,stepSimulation,DT} from "../src/game/engine.ts";
import {getDailyMode,sampleTrack} from "../src/game/tracks.ts";
import {doorPhase} from "../src/game/arcade.ts";
import {waypointAt} from "../src/game/waypoints.ts";
import {unpackInput,encodeGhostChallenge,decodeGhostChallenge} from "../src/game/ghostCodec.ts";
import {getModeKey} from "../src/game/share.ts";
import {raceStage} from "../src/game/raceStages.ts";
import {driveToWin} from "./referenceDriver.ts";
import type {SimState} from "../src/game/types.ts";

type TacticalRun = Extract<NonNullable<SimState["arcade"]>,{kind:"tactical"}>;

test("moving doors are signalled at least 400ms before changing width",()=>{
  assert.deepEqual(doorPhase(0,0),{openness:0,cue:"OPENING"});
  assert.equal(doorPhase(0,24).openness,0);
  assert.equal(doorPhase(0,60).openness,1);
  assert.equal(doorPhase(0,186).cue,"CLOSING");
  assert.equal(doorPhase(0,210).openness,1);
  assert.equal(doorPhase(0,246).openness,0);
  assert.equal(doorPhase(0,299).cue,"NARROW");
  assert.deepEqual(doorPhase(0,300),doorPhase(0,0));
});

test("48 V9 races across all circuits: moving doors, physical hunter, attainable clean P1 and continuous traffic",()=>{
  const tracks=new Set<string>();
  let captures=0,reclaims=0;
  for(let i=0;i<48;i++){
    const date=new Date(Date.UTC(2027,0,2+i)).toISOString().slice(0,10);
    const mode=getDailyMode(date),run=driveToWin(mode),sim=createSimulation(mode);
    assert.equal(mode.route,"tactical");
    assert.equal(run.status,"finished",date);
    assert.equal(run.position,1,date);
    assert.equal(run.arcade?.retriesLeft,3,date);
    tracks.add(run.track.id);
    assert.ok(sim.arcade?.kind==="tactical");
    const pairs=new Set<number>();
    let oldPosition=16,hasLed=false,narrowest=Infinity,widest=0;
    for(const bits of run.recordedInputs){
      const oldHunter:TacticalRun["hunter"]=sim.arcade.hunter&&{...sim.arcade.hunter};
      stepSimulation(sim,unpackInput(bits));
      const hunter:TacticalRun["hunter"]=sim.arcade.hunter;
      if(hunter){
        const car:SimState["aiCars"][number]|undefined=sim.aiCars.find(c=>c.id===hunter.id);
        assert.ok(car);
        assert.equal(car.s,hunter.s);assert.equal(car.d,hunter.d);assert.equal(car.v,hunter.v);
        if(oldHunter){
          assert.equal(oldHunter.id,hunter.id);
          assert.ok(Math.abs(hunter.v-oldHunter.v)<=12*DT+1e-9);
          assert.ok(Math.abs(hunter.s-oldHunter.s-hunter.v*DT)<1e-8);
          assert.ok(hunter.v<=76+1e-9);
        }else assert.equal(sim.position,1);
      }
      if(oldPosition===1&&sim.position>1)captures++;
      if(hasLed&&oldPosition>1&&sim.position===1)reclaims++;
      if(sim.position===1)hasLed=true;
      oldPosition=sim.position;
      for(const c of sim.arcade.trafficCars){
        if(c.kind!=="door"||c.id!==c.pairId)continue;
        pairs.add(c.pairId);
        const peer:TacticalRun["trafficCars"][number]|undefined=sim.arcade.trafficCars.find(x=>x.id===c.pairId+1);
        assert.ok(peer);
        assert.ok(peer.kind==="door"&&peer.pairId===c.pairId&&peer.side!==c.side);
        assert.equal(c.s,peer.s);assert.equal(c.v,peer.v);
        const separation=Math.abs(c.d-peer.d);
        narrowest=Math.min(narrowest,separation);widest=Math.max(widest,separation);
        assert.ok(separation>=7.2-1e-9&&separation<=10.9+1e-9);
        assert.ok(Math.abs(c.d)<=sampleTrack(sim.track,c.s).halfWidth-1.4+1e-9);
      }
      if(sim.player.s>500&&sim.player.s<sim.track.finishS)
        assert.ok(sim.arcade.trafficCars.some(c=>c.s-sim.player.s>=-8&&c.s-sim.player.s<=72),date);
      assert.ok(sim.arcade.trafficCars.length<=12,date);
    }
    assert.ok(hasLed&&pairs.size>=5,date);
    assert.ok(narrowest<7.3&&widest>10.8,date);
    assert.equal(raceStage(sim.track,sim.player.s).level,3);
  }
  assert.equal(tracks.size,12);
  assert.ok(captures>10&&reclaims>10,"hunter must actually take the lead and be repassed");
});

function passDoor(initial:SimState,pairId:number,brakeTicks:number){
  const sim=structuredClone(initial);
  assert.ok(sim.arcade);
  const before=sim.arcade.damageEvents;
  let passed=false;
  for(let i=0;i<180&&sim.status==="running";i++){
    const gate=sim.arcade.trafficCars.find(c=>c.id===pairId);
    if(!gate||sim.player.s>gate.s+6){passed=true;break;}
    const p=sim.player,ref=waypointAt(sim.safeControlWaypoints,p.s+10),hw=sampleTrack(sim.track,p.s).halfWidth;
    const target=Math.max(-hw+1.6,Math.min(hw-1.6,ref.d-2.8));
    const err=target-(p.d+p.vd*.14);
    stepSimulation(sim,{left:err<-.25,right:err>.25,brake:i<brakeTicks||p.v>ref.targetV+2.5});
  }
  return {passed,time:sim.time-initial.time,damage:sim.arcade.damageEvents-before,impact:sim.arcade.lastImpact?.culpritCarId};
}

test("braking for ten ticks can beat rushing a real moving gap and save a retry",()=>{
  const mode=getDailyMode("2027-01-03"),run=driveToWin(mode),sim=createSimulation(mode);
  for(const bits of run.recordedInputs.slice(0,1882))stepSimulation(sim,unpackInput(bits));
  assert.equal(sim.arcade?.damageEvents,0);
  const gate=sim.arcade?.trafficCars.find(c=>c.id===120);
  assert.ok(gate?.kind==="door");
  assert.equal(doorPhase(gate.startTick,sim.tick).cue,"NARROW");
  const rush=passDoor(sim,gate.pairId,0),wait=passDoor(sim,gate.pairId,10);
  assert.ok(rush.passed&&wait.passed);
  assert.equal(rush.impact,121);assert.equal(rush.damage,1);
  assert.equal(wait.damage,0);assert.ok(wait.time<rush.time);
  assert.ok(Math.abs(wait.time-1.4666666666666686)<1e-8);
});

test("V9 links replay the same active hunter and moving pairs; V8 storage remains distinct",()=>{
  const mode=getDailyMode("2027-01-03"),run=driveToWin(mode);
  const decoded=decodeGhostChallenge(encodeGhostChallenge(mode,run.time,run.recordedInputs));
  assert.ok(decoded);
  assert.deepEqual(decoded.mode,mode);
  assert.notEqual(getModeKey(mode),getModeKey(getDailyMode(mode.dateStr,"progressive")));
  const replay=createSimulation(decoded.mode,decoded.launchQuality);
  for(const input of decoded.inputs)stepSimulation(replay,unpackInput(input));
  assert.deepEqual(replay.arcade,run.arcade);
  assert.deepEqual(replay.aiCars,run.aiCars);
  assert.equal(replay.position,run.position);
});

test("slow V9 drivers still meet traffic and can reach the destination",()=>{
  const mode=getDailyMode("2027-01-02"),run=driveToWin(mode,"normal",30),sim=createSimulation(mode);
  assert.equal(run.status,"finished");
  assert.ok(sim.arcade);
  for(const input of run.recordedInputs){
    stepSimulation(sim,unpackInput(input));
    if(sim.player.s>500&&sim.player.s<sim.track.finishS)
      assert.ok(sim.arcade.trafficCars.some(c=>c.s-sim.player.s>=-8&&c.s-sim.player.s<=72));
  }
});
