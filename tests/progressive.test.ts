import assert from "node:assert/strict";
import test from "node:test";
import {getDailyMode, getModeTrack} from "../src/game/tracks.ts";
import {createSimulation, stepSimulation} from "../src/game/engine.ts";
import {encodeGhostChallenge,decodeGhostChallenge,unpackInput} from "../src/game/ghostCodec.ts";
import {raceStage,stageForTurn} from "../src/game/raceStages.ts";
import {getModeKey,parseSession,recoverInterruptedAttempt} from "../src/game/share.ts";
import {MATERIALS,ggx,fresnel,shadeMaterial} from "../src/game/materials.ts";
import {driveToFinish,driveToWin} from "./referenceDriver.ts";

test("progressive daily: 48 seeds, all 12 circuits, escalating traffic, no early defenses, no empty roads", () => {
  const seen = new Set<string>();
  for(let i=0;i<48;i++){
    const date=new Date(Date.UTC(2027,0,2+i)).toISOString().slice(0,10);
    const mode=getDailyMode(date,"progressive"), win=driveToWin(mode), sim=createSimulation(mode);
    assert.equal(mode.route,"progressive");
    assert.equal(win.status,"finished",date);assert.equal(win.position,1,date);
    assert.equal(win.arcade?.retriesLeft,3,date);
    seen.add(win.track.id);
    const sectors=win.track.sectors;
    assert.ok(sectors && sectors.length===10 && sim.arcade);
    const count=[0,0,0], ids=new Set<number>(), levels=new Set<number>();
    let stage2Tick=0;
    for(const input of win.recordedInputs){
      stepSimulation(sim,unpackInput(input));
      const stage=raceStage(sim.track,sim.player.s);
      levels.add(stage.level);
      if(stage.level===2&&!stage2Tick)stage2Tick=sim.tick;
      for(const c of sim.arcade.trafficCars){
        if(ids.has(c.id))continue;
        ids.add(c.id);count[stage.level-1]++;
      }
      if(sim.player.s>500&&sim.player.s<sim.track.finishS)
        assert.ok(sim.arcade.trafficCars.some(c=>c.s-sim.player.s>=-8&&c.s-sim.player.s<=72),`${date} at ${sim.player.s}m`);
      assert.ok(sim.arcade.trafficCars.length<=12);
    }
    const lengths=[sectors[2].endS, sectors[5].endS-sectors[2].endS, win.track.finishS-sectors[5].endS];
    const density=count.map((n,j)=>n/lengths[j]);
    assert.ok(density[0]<density[1]&&density[1]<density[2],date);
    assert.deepEqual([...levels],[1,2,3]);
    assert.ok(sim.packMoves.every(move=>move.startTick>=stage2Tick),date);
    assert.ok(sim.packMoves.length>0,date);
    const back=decodeGhostChallenge(encodeGhostChallenge(mode,win.time,win.recordedInputs));
    assert.ok(back);
    assert.deepEqual(back.mode,mode);
    assert.deepEqual(back.inputs,win.recordedInputs);
    assert.notEqual(getModeKey(mode),getModeKey(getDailyMode(date,"arcade")));
  }
  assert.equal(seen.size,12);
  assert.equal(stageForTurn(3).level,1);assert.equal(stageForTurn(4).level,2);assert.equal(stageForTurn(7).level,3);
});

test("one early crash does not reset retries at later stages",()=>{
  const sim=createSimulation(getDailyMode("2027-01-02","progressive"));
  assert.ok(sim.arcade);
  while(sim.arcade.retriesLeft===3&&sim.tick<300)stepSimulation(sim,{left:true,right:false,brake:false});
  assert.equal(sim.arcade.retriesLeft,2);
  assert.equal(raceStage(sim.track,sim.player.s).level,1);
  const finish=driveToFinish(sim);
  assert.equal(finish.status,"finished");
  assert.equal(finish.arcade?.retriesLeft,2);
  assert.equal(raceStage(finish.track,finish.player.s).level,3);
});

test("progressive course geometry has no nonlocal road overlap on all 12 tracks",()=>{
  const tracks=new Set<string>();
  for(let i=0;i<48;i++){
    const track=getModeTrack(getDailyMode(new Date(Date.UTC(2027,0,2+i)).toISOString().slice(0,10),"progressive"));
    if(tracks.has(track.id))continue;
    tracks.add(track.id);
    const samples=track.samples.filter((_,n)=>n%12===0);
    for(let a=0;a<samples.length;a++)for(let b=a+12;b<samples.length;b++){
      const p=samples[a],q=samples[b];
      assert.ok(Math.hypot(p.x-q.x,p.y-q.y)>p.halfWidth+q.halfWidth+1,`${track.id}: ${p.s}, ${q.s}`);
    }
  }
  assert.equal(tracks.size,12);
});

test("material response: rough rubber, glossy water/glass, tinted metallic highlights, finite colors",()=>{
  assert.ok(ggx(MATERIALS.glass.roughness,1)>ggx(MATERIALS.rubber.roughness,1)*100);
  assert.ok(ggx(MATERIALS.glass.roughness,.6)<ggx(MATERIALS.rubber.roughness,.6));
  assert.equal(fresnel(.04,1),.04);assert.equal(fresnel(.04,0),1);
  const normal=[-.18,-.2,.96] as const;
  assert.notEqual(shadeMaterial("#555962",MATERIALS.asphalt,normal),shadeMaterial("#555962",MATERIALS.wetAsphalt,normal));
  assert.notEqual(shadeMaterial("#ee4c3b",MATERIALS.paint,[0,0,1]),shadeMaterial("#ee4c3b",MATERIALS.paint,[0,.7,.7]));
  for(const m of Object.values(MATERIALS)){
    for(const n of [[0,0,1],[0,.9,.1],[-.5,.5,.7]] as const){
      const rgb=shadeMaterial("#ee4c3b",m,n).match(/\d+/g)?.map(Number);
      assert.ok(rgb && rgb.length===3 && rgb.every(v=>Number.isInteger(v)&&v>=0&&v<=255));
    }
  }
});

test("local persistence parses unknown data, preserves pending tries and valid legacy records",()=>{
  const mode=getDailyMode("2027-01-02","arcade");
  const parsed=parseSession(mode,{modeKey:"other-mode",attempts:[null,{attemptNumber:1,position:16,time:2,maxS:100,segmentsReached:0,won:false,crashMessage:"test",crashScar:{attemptNumber:1,x:3,y:4,heading:1,skidTrail:[{x:1,y:2,heading:1},null]}}],bestPath:[{}, {x:1,y:2,s:3}],pendingAttempt:{attemptNumber:2,launchQuality:"normal"}});
  assert.equal(parsed.modeKey,getModeKey(mode));assert.equal(parsed.attempts.length,1);
  assert.equal(parsed.bestPath.length,1);assert.equal(parsed.attempts[0].crashScar?.skidTrail.length,1);
  assert.equal(recoverInterruptedAttempt(mode,parsed).completed,true);
  assert.deepEqual(parseSession(mode,["invalid"]).attempts,[]);
});

test("slow driver still has traffic throughout the progressive race",()=>{
  const mode=getDailyMode("2027-01-02","progressive"),run=driveToWin(mode,"normal",30),sim=createSimulation(mode);
  assert.equal(run.status,"finished");
  assert.ok(sim.arcade);
  for(const input of run.recordedInputs){
    stepSimulation(sim,unpackInput(input));
    if(sim.player.s>500&&sim.player.s<sim.track.finishS)
      assert.ok(sim.arcade.trafficCars.some(c=>c.s-sim.player.s>=-8&&c.s-sim.player.s<=72));
  }
});
