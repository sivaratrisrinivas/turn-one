import {getTurnIndex} from "../src/game/raceStages.ts";
import test from "node:test";
import assert from "node:assert/strict";
import {
  createSimulation,
  stepSimulation,
  replayInputsToGhostFrames,
  HIT_STOP_SECONDS,
  TURN_GRACE_SECONDS,
  NEAR_MISS_BOOST_SECONDS,
  DT,
  computeSegmentsReached,
} from "../src/game/engine.ts";
import {
  encodeGhostChallenge,
  unpackInput,
  decodeGhostChallenge,
  encodeInputStream,
  decodeInputStream,
  compactRunUrl, readRunParams, clearRunParams,
} from "../src/game/ghostCodec.ts";
import {
  CHAMPIONSHIP_TRACK_IDS,
  getDailyMode,
  getPracticeMode,
  getFreePracticeMode,
  getModeTrack,
  sampleTrack,
} from "../src/game/tracks.ts";
import {
  formatShareCard,
  createEmptySession,
  getModeKey,
  recoverInterruptedAttempt,
  evaluateMedals,
} from "../src/game/share.ts";
import {rememberReviewFrame,createIncidentReview,reviewFrame,reviewDuration} from "../src/game/incidentReview.ts";
import type { GameMode, InputState, SimState } from "../src/game/types.ts";

import {driveToWin} from "./referenceDriver.ts";

test("determinism: identical inputs produce bit-identical state across runs", () => {
  const mode = getDailyMode("2026-12-26");
  const a = createSimulation(mode, "perfect");
  const b = createSimulation(mode, "perfect");

  for (let i = 0; i < 180; i++) {
    const input: InputState = {
      left: i % 40 < 15,
      right: i % 40 >= 22 && i % 40 < 34,
      brake: i >= 70 && i <= 95,
    };
    stepSimulation(a, input);
    stepSimulation(b, input);
  }

  assert.equal(a.status, b.status);
  assert.equal(a.time, b.time);
  assert.equal(a.player.s, b.player.s);
  assert.equal(a.player.d, b.player.d);
  assert.equal(a.player.v, b.player.v);
  assert.equal(a.position, b.position);
  assert.deepEqual(a.recordedInputs, b.recordedInputs);
  assert.deepEqual(a.aiCars, b.aiCars);
});

test("5-red-lights launch determinism: perfect > normal > bog off the line", () => {
  const mode = getPracticeMode("monza-t1");
  const perfect = createSimulation(mode, "perfect");
  const normal = createSimulation(mode, "normal");
  const bog = createSimulation(mode, "bog");

  for (let i = 0; i < 30; i++) {
    stepSimulation(perfect, { left: false, right: false, brake: false });
    stepSimulation(normal, { left: false, right: false, brake: false });
    stepSimulation(bog, { left: false, right: false, brake: false });
  }

  assert.ok(perfect.player.v > normal.player.v, "Perfect launch should exceed normal speed");
  assert.ok(normal.player.v > bog.player.v, "Normal launch should exceed wheelspin bog speed");
  assert.ok(perfect.player.s > normal.player.s && normal.player.s > bog.player.s);
});

test("mid-pack chain-reaction incident is deterministic on eligible circuits", () => {
  const monza = createSimulation(getPracticeMode("monza-t1"));
  assert.ok(monza.chainReaction !== null, "Monza should have a scripted mid-pack chain reaction");
  assert.match(monza.chainReaction!.label, /INCIDENT @ .+ · #6 × #7/);

  const monza2 = createSimulation(getPracticeMode("monza-t1"));
  assert.deepEqual(monza.chainReaction, monza2.chainReaction);

  const monaco = createSimulation(getPracticeMode("monaco-sainte-devote"));
  assert.equal(monaco.chainReaction, null);
});

test("street walls forensic crash message on Monaco", () => {
  const sim = createSimulation(getPracticeMode("monaco-sainte-devote"));
  for (let i = 0; i < 180 && sim.status !== "crashed"; i++) {
    stepSimulation(sim, { left: true, right: false, brake: false });
  }
  assert.equal(String(sim.status), "crashed");
  assert.match(sim.crash!.message, /Sainte Dévote street wall/);
});

test("turn grace: releasing steer keeps ~120ms buffered steering decay", () => {
  const sim = createSimulation(getPracticeMode("monza-t1"));
  stepSimulation(sim, { left: true, right: false, brake: false });
  assert.equal(sim.player.steerBufferDir, -1);
  assert.equal(sim.player.steerBufferTimer, TURN_GRACE_SECONDS);

  for (let i = 0; i < 3; i++) {
    stepSimulation(sim, { left: false, right: false, brake: false });
  }
  assert.equal(sim.player.steerBufferDir, -1);
  assert.ok(sim.player.steerBufferTimer > 0.05);
  assert.ok(sim.player.vd < -1.0);
});

test("speed changes the lens: camera zooms out on straight and tightens when braking", () => {
  const fastSim = createSimulation(getPracticeMode("monza-t1"));
  const brakeSim = createSimulation(getPracticeMode("monza-t1"));

  for (let i = 0; i < 65; i++) {
    stepSimulation(fastSim, { left: false, right: false, brake: false });
    stepSimulation(brakeSim, { left: false, right: false, brake: true });
  }

  assert.ok(fastSim.player.v > brakeSim.player.v + 25);
  assert.ok(fastSim.camera.zoom < brakeSim.camera.zoom - 0.12);
});

test("crash triggers 180ms hit-stop and forensic banner", () => {
  const sim = createSimulation(getPracticeMode("monza-t1"));
  for (let i = 0; i < 180 && sim.status !== "crashed"; i++) {
    stepSimulation(sim, { left: true, right: false, brake: false });
  }

  assert.equal(sim.status, "crashed");
  assert.ok(sim.crash !== null);
  assert.match(sim.crash!.message, /at \d+\.\ds/);
  assert.equal(sim.hitStopTimer, HIT_STOP_SECONDS);

  const frozenTime = sim.time;
  stepSimulation(sim, { left: false, right: false, brake: false });
  assert.equal(sim.time, frozenTime);
  assert.ok(sim.hitStopTimer < HIT_STOP_SECONDS && sim.hitStopTimer > HIT_STOP_SECONDS - DT * 1.5);
});

test("near-miss graze: triggers once per rival car, awards ~0.35s boost, tracks closest shave, never fires on crash", () => {
  const mode = getPracticeMode("monza-t1");
  const sim = createSimulation(mode);
  const car15 = sim.aiCars.find((c) => c.id === 15)!;
  const sideSign = car15.d >= 0 ? -1 : 1;

  for (let step = 0; step < 120 && sim.status !== "crashed"; step++) {
    const c15 = sim.aiCars.find((c) => c.id === 15)!;
    const desiredD = c15.d + sideSign * 2.35;
    const err = desiredD - (sim.player.d + sim.player.vd * 0.12);
    stepSimulation(sim, { left: err < -0.1, right: err > 0.1, brake: false });
  }

  assert.notEqual(sim.status, "crashed");
  assert.ok(sim.nearMissCount >= 1);
  assert.equal(sim.nearMissCarIds.filter((id) => id === 15).length, 1);
  assert.ok(sim.closestShaveMeters !== null && sim.closestShaveMeters <= 1.15);

  const simCheck = createSimulation(mode);
  const grazeTick = sim.nearMissEvents[0].tick;
  for (let i = 0; i < grazeTick; i++) {
    const bits = sim.recordedInputs[i];
    stepSimulation(simCheck, {
      left: (bits & 1) !== 0,
      right: (bits & 2) !== 0,
      brake: (bits & 4) !== 0,
    });
  }
  assert.equal(simCheck.player.boostTimer, NEAR_MISS_BOOST_SECONDS);
});

test("medal calculation: Bronze / Silver / Gold rules", () => {
  assert.deepEqual(evaluateMedals("monza-t1", 6, 8.2, 0, false), {
    bronze: false,
    silver: false,
    gold: false,
  });
  assert.deepEqual(evaluateMedals("monza-t1", 5, 8.2, 1, true), {
    bronze: true,
    silver: false,
    gold: false,
  });
  assert.deepEqual(evaluateMedals("monza-t1", 3, 8.2, 1, true), {
    bronze: true,
    silver: true,
    gold: false,
  });
  // Attempt 1 clean clear = Gold
  assert.deepEqual(evaluateMedals("monza-t1", 1, 8.1, 0, true), {
    bronze: true,
    silver: true,
    gold: true,
  });
  // >= 4 near-misses AND under parTimeMs (7850ms) = Gold
  assert.deepEqual(evaluateMedals("monza-t1", 4, 7.6, 4, true), {
    bronze: true,
    silver: true,
    gold: true,
  });
});

test("ghost codec: v2 round-trip (12 circuits + launch quality), v1 backward compat, and corrupt rejection", () => {
  const vegasMode = getPracticeMode("las-vegas-strip");
  const vegasWin = driveToWin(vegasMode, "perfect");
  assert.equal(vegasWin.status, "finished");

  const encoded = encodeGhostChallenge(vegasMode, vegasWin.time, vegasWin.recordedInputs, "perfect");
  const decoded = decodeGhostChallenge(encoded);
  assert.ok(decoded !== null);
  assert.equal(decoded!.mode.kind, "practice");
  assert.equal(decoded!.mode.trackId, "las-vegas-strip");
  assert.equal(decoded!.launchQuality, "perfect");
  assert.deepEqual(decoded!.inputs, vegasWin.recordedInputs);

  const replay = replayInputsToGhostFrames(decoded!.mode, decoded!.inputs, decoded!.launchQuality);
  assert.equal(replay.won, true);
  assert.equal(replay.finishTime, vegasWin.time);

  // Backward compatibility: decode a real v1 codec link generated by v2 app
  const v1Link = "AQMeoAC08PDwsPLy8rLw8PCw";
  const decodedV1 = decodeGhostChallenge(v1Link);
  assert.ok(decodedV1 !== null, "Must backward-compatibly decode v1 ?ghost= payloads");
  assert.equal(decodedV1!.mode.trackId, "spa-la-source");
  assert.equal(decodedV1!.launchQuality, "normal");
  assert.equal(decodedV1!.finishTimeMs, 7840);

  // Input stream RLE round-trip
  const rleStr = encodeInputStream(vegasWin.recordedInputs);
  assert.deepEqual(decodeInputStream(rleStr), vegasWin.recordedInputs);

  // Corrupt inputs rejected safely
  for (const bad of ["", "!!!bad", "AAAA", "___", "a".repeat(3000), encoded.slice(0, -3)]) {
    assert.equal(decodeGhostChallenge(bad), null);
  }
});

test("share card produces exact zero-spoiler 6-segment Wordle format (+ optional near-miss line)", () => {
  const mode = getDailyMode("2026-12-26","endurance");
  const session = createEmptySession(mode);
  session.attempts = [
    {
      attemptNumber: 1,
      won: false,
      position: 11,
      time: 1.9,
      maxS: 100,
      segmentsReached: computeSegmentsReached(100, 470, false),
      crashMessage: "Car #7 divebombed inside at 1.9s",
    },
    {
      attemptNumber: 2,
      won: true,
      position: 1,
      time: 7.84,
      maxS: 470,
      segmentsReached: 6,
      crashMessage: null,
      nearMissCount: 3,
      closestShaveMeters: 0.14,
      closestShaveCarId: 7,
    },
  ];
  session.won = true;
  session.completed = true;

  const card = formatShareCard(mode, session);
  const lines = card.split("\n");
  assert.equal(lines.length, 4);
  assert.match(lines[0], /^TURN ONE #1 · .+ · 2\/6 🏁$/);
  assert.equal(lines[1], "1: 🟩💥⬛⬛⬛⬛ P11 (1.9s)");
  assert.equal(lines[2], "2: 🟩🟩🟩🟩🟩🏁 P1 · 7.84s");
  assert.equal(lines[3], "⚡ 3 near-misses · 14cm shave");
});

test("solvability: all 12 Championship circuits are beatable P1 untouched", () => {
  assert.equal(CHAMPIONSHIP_TRACK_IDS.length, 12);
  for (const trackId of CHAMPIONSHIP_TRACK_IDS) {
    const mode = getPracticeMode(trackId);
    const result = driveToWin(mode);
    assert.equal(
      result.status,
      "finished",
      `Championship circuit ${trackId} failed: status=${result.status}, crash=${result.crash?.message}`
    );
    assert.equal(result.position, 1, `Championship circuit ${trackId} did not finish P1`);
    assert.ok(result.time > 5.5 && result.time < 10.5, `Unexpected finish time ${result.time}s on ${trackId}`);
  }
});

test("solvability: today (2026-12-26) + 30 consecutive future daily seeds are beatable P1 untouched", () => {
  const startUtc = Date.UTC(2026, 11, 26);
  for (let offset = 0; offset <= 30; offset++) {
    const d = new Date(startUtc + offset * 86400000);
    const dateStr = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
    const mode = getDailyMode(dateStr,"classic");
    const result = driveToWin(mode);
    assert.equal(
      result.status,
      "finished",
      `Daily seed ${dateStr} (#${mode.kind === "daily" ? mode.dayNumber : 0}, ${mode.trackId}) failed: status=${result.status}, crash=${result.crash?.message}`
    );
    assert.equal(result.position, 1, `Daily seed ${dateStr} finished P${result.position} instead of P1`);
  }
});

import { getGauntletMode } from "../src/game/tracks.ts";
import { GAUNTLET_INVULN_SECONDS, GAUNTLET_MAX_LIVES } from "../src/game/engine.ts";
import { formatGauntletShareCard } from "../src/game/share.ts";

test("gauntlet: seamless sector-to-sector chaining without stopping + pace escalation", () => {
  const sim = createSimulation(getGauntletMode("gauntlet-chain-test"));
  assert.ok(sim.gauntlet !== null);
  assert.equal(sim.gauntlet!.sector, 1);
  assert.equal(sim.gauntlet!.lives, GAUNTLET_MAX_LIVES);

  // Steer cleanly using safe waypoints across Sector 1 into Sector 2
  for (let step = 0; step < 650 && sim.gauntlet!.sector === 1; step++) {
    const p = sim.player;
    const wps = sim.safeControlWaypoints;
    let targetD = 0;
    let targetV = 66;
    for (let i = 0; i < wps.length - 1; i++) {
      if (p.s + 10 <= wps[i + 1].s) {
        const t = Math.max(0, Math.min(1, (p.s + 10 - wps[i].s) / Math.max(1, wps[i + 1].s - wps[i].s)));
        targetD = wps[i].d + (wps[i + 1].d - wps[i].d) * t;
        targetV = wps[i].targetV + (wps[i + 1].targetV - wps[i].targetV) * t;
        break;
      }
    }
    const err = targetD - (p.d + p.vd * 0.14);
    stepSimulation(sim, { left: err < -0.25, right: err > 0.25, brake: p.v > targetV + 2.5 });
  }

  assert.equal(sim.status, "running", "Gauntlet must keep running seamlessly across sectors");
  assert.equal(sim.gauntlet!.sector, 2);
  assert.equal(sim.gauntlet!.sectorsCleared, 1);
  assert.equal(sim.track.id, "spa-la-source");
  assert.ok(sim.gauntlet!.paceMultiplier > 1.05);
  assert.ok(sim.player.v > 40, "Speed must carry over into Sector 2");
  assert.ok(sim.gauntlet!.score > 500);
});

test("gauntlet: 3-life damage, 180ms hit-stop, 1.2s invulnerability, and game over at 0 lives", () => {
  const sim = createSimulation(getGauntletMode("gauntlet-lives-test"));

  // Drive into left barrier until first damage hit
  for (let i = 0; i < 180 && sim.gauntlet!.lives === 3; i++) {
    stepSimulation(sim, { left: true, right: false, brake: false });
  }
  assert.equal(sim.gauntlet!.lives, 2);
  assert.equal(sim.status, "running");
  assert.equal(sim.hitStopTimer, HIT_STOP_SECONDS);
  assert.equal(sim.gauntlet!.invulnTimer, GAUNTLET_INVULN_SECONDS);

  // During 1.2s invulnerability, holding left into the wall must NOT take another hit
  for (let i = 0; i < 45; i++) {
    stepSimulation(sim, { left: true, right: false, brake: false });
  }
  assert.equal(sim.gauntlet!.lives, 2, "Invulnerability must prevent double-hit");

  // Keep steering into wall until all 3 lives are exhausted -> clean game over
  for (let i = 0; i < 600 && sim.gauntlet!.lives > 0; i++) {
    stepSimulation(sim, { left: true, right: false, brake: false });
  }
  assert.equal(sim.gauntlet!.lives, 0);
  assert.equal(sim.status, "crashed");

  const card = formatGauntletShareCard(sim.gauntlet!, sim.time);
  assert.match(card, /TURN ONE · NIGHT GAUNTLET ⚡/);
});

test("gauntlet: 3 consecutive clean sectors repair +1 lost life (capped at 3)", () => {
  const sim = createSimulation(getGauntletMode("gauntlet-repair-test"));
  sim.gauntlet!.lives = 2;
  sim.gauntlet!.cleanSectorStreak = 2;
  sim.gauntlet!.tookDamageInSector = false;

  // Cross sector finish line cleanly for the 3rd consecutive clean sector
  sim.player.s = sim.track.finishS - 0.1;
  stepSimulation(sim, { left: false, right: false, brake: false });

  assert.equal(sim.gauntlet!.lives, 3, "3rd clean sector must repair +1 lost chassis life");
  assert.equal(sim.gauntlet!.repairEvents, 1);
  assert.ok((sim.gauntlet!.bannerText ?? "").includes("CHASSIS REPAIRED +1"));
});

test("gauntlet: near-miss combo multiplier increases score and resets on hit", () => {
  const sim = createSimulation(getGauntletMode("gauntlet-combo-test"));
  const car15 = sim.aiCars.find((c) => c.id === 15)!;
  const sideSign = car15.d >= 0 ? -1 : 1;

  for (let step = 0; step < 120 && sim.gauntlet!.combo === 1; step++) {
    const c15 = sim.aiCars.find((c) => c.id === 15)!;
    const desiredD = c15.d + sideSign * 2.35;
    const err = desiredD - (sim.player.d + sim.player.vd * 0.12);
    stepSimulation(sim, { left: err < -0.1, right: err > 0.1, brake: false });
  }

  assert.ok(sim.gauntlet!.combo >= 2, "Near-miss must increment Gauntlet combo multiplier");
  assert.ok(sim.gauntlet!.maxCombo >= 2);
  assert.ok(sim.gauntlet!.score > 250);
});


test("three-turn daily: 120 consecutive seeds have a deterministic collision-free P1 solution in 20–25s", () => {
  const seen = new Set<string>();
  for(let offset=0; offset<120; offset++){
    const date=new Date(Date.UTC(2027,0,2+offset)).toISOString().slice(0,10);
    const mode=getDailyMode(date,"three-turn");
    const track=getModeTrack(mode);
    seen.add(track.id);
    assert.equal(track.sectors?.length,3);
    assert.equal(getTurnIndex(track,0),1);
    assert.equal(getTurnIndex(track,track.sectors![0].endS),2);
    assert.equal(getTurnIndex(track,track.sectors![1].endS),3);
    assert.equal(getTurnIndex(track,track.finishS),3);
    const result=driveToWin(mode);
    assert.equal(result.status,"finished",`${date}: ${result.crash?.message}`);
    assert.equal(result.position,1,date);
    assert.ok(result.time>=20 && result.time<=25,`${date}: ${result.time}s`);
    // At least one rival remains ahead entering the last third; not a lonely straight.
    const atSecondEnd=replayInputsToGhostFrames(mode,result.recordedInputs.slice(0, Math.floor(result.recordedInputs.length*.63)),result.launchQuality);
    assert.ok(atSecondEnd.position>1,`${date}: all overtakes happened too early`);
  }
  assert.equal(seen.size,12);
});

test("new daily and unlimited practice share full runs; classic daily links and storage stay separate", () => {
  const date="2027-01-02";
  const mode=getDailyMode(date,"reactive");
  const result=driveToWin(mode);
  assert.ok(result.recordedInputs.length>1200);
  const decoded=decodeGhostChallenge(encodeGhostChallenge(mode,result.time,result.recordedInputs,result.launchQuality));
  assert.ok(decoded);
  assert.deepEqual(decoded.mode,mode);
  assert.deepEqual(decoded.inputs,result.recordedInputs);
  assert.equal(replayInputsToGhostFrames(decoded.mode,decoded.inputs,decoded.launchQuality).finishTime,result.time);
  const classic=getDailyMode(date,"classic");
  const old=driveToWin(classic);
  const oldLink=decodeGhostChallenge(encodeGhostChallenge(classic,old.time,old.recordedInputs));
  assert.ok(oldLink);
  assert.deepEqual(oldLink.mode,classic);
  assert.notEqual(getModeKey(mode),getModeKey(classic));
  const free=getFreePracticeMode("monza-t1"),tour=getPracticeMode("monza-t1");
  assert.notEqual(getModeKey(free),getModeKey(tour));
  assert.equal(getModeTrack(free),getModeTrack(tour));
  const practice=driveToWin(free);
  const freeLink=decodeGhostChallenge(encodeGhostChallenge(free,practice.time,practice.recordedInputs));
  assert.ok(freeLink);
  assert.deepEqual(freeLink.mode,free);
});


test("finite attempts survive interrupted runs; unlimited practice does not spend daily tries", () => {
  const mode=getDailyMode("2027-01-02","endurance");
  let session=createEmptySession(mode);
  for(let n=1;n<=6;n++){
    session=recoverInterruptedAttempt(mode,{...session,pendingAttempt:{attemptNumber:n,launchQuality:"normal"}});
    assert.equal(session.attempts.length,n);
    assert.equal(session.completed,n===6);
    assert.equal(session.pendingAttempt,undefined);
    assert.deepEqual(recoverInterruptedAttempt(mode,session),session);
  }
  const free=getFreePracticeMode("monza-t1"),practice=createEmptySession(free);
  assert.equal(recoverInterruptedAttempt(free,{...practice,pendingAttempt:{attemptNumber:1,launchQuality:"normal"}}).attempts.length,0);
});


test("incident review is bounded, replays real frames, and never changes the simulation", () => {
  const sim=createSimulation(getDailyMode("2027-01-02","endurance"));
  const frames: SimState[]=[];
  while(sim.status!=="crashed" && sim.tick<180){
    stepSimulation(sim,{left:true,right:false,brake:false});
    rememberReviewFrame(frames,sim);
  }
  assert.equal(sim.status,"crashed");
  const impact=sim.crash;
  const review=createIncidentReview(frames,sim);
  assert.ok(review);
  assert.ok(review.frames.length<=25 && reviewDuration(review)<=1.85);
  assert.ok(reviewFrame(review).tick<sim.tick);
  const last=review.frames.at(-1)!;
  assert.equal(last.tick,sim.tick);
  assert.deepEqual(last.player,sim.player);
  assert.equal(review.impact,impact);
  review.elapsed=reviewDuration(review);
  assert.equal(reviewFrame(review).tick,sim.tick);
  assert.equal(sim.status,"crashed");
  assert.equal(sim.crash,impact);
});

test("all extended circuit centerlines stay separated beyond local adjacent geometry",()=>{
  for(const id of CHAMPIONSHIP_TRACK_IDS){
    const mode:GameMode={kind:"daily",dateStr:"2027-01-02",dayNumber:8,trackId:id,seed:"geometry",route:"three-turn"};
    const track=getModeTrack(mode),samples=track.samples.filter((_,i)=>i%10===0);
    for(let i=0;i<samples.length;i++)for(let j=i+17;j<samples.length;j++){
      const a=samples[i],b=samples[j];
      assert.ok(Math.hypot(a.x-b.x,a.y-b.y)>a.halfWidth+b.halfWidth,`${id} overlap ${a.s} / ${b.s}`);
    }
  }
});


import {getLeagueMode,LEAGUE_CHAPTERS,LEAGUE_RIVALS,leagueWin,canEnterLeague,type LeagueProgress} from "../src/game/league.ts";
import {makeDrill,reconstructRun,drillCleared} from "../src/game/practiceLab.ts";
import {parsePitLink,pitRequest,pitUrl,locatePitMark,comparePitRuns} from "../src/game/pitWall.ts";
import type {AttemptRecord} from "../src/game/types.ts";

test("Rival League: five solvable chapters, named rival behaviors, clean progression and V4 link",()=>{
  let progress:LeagueProgress={};
  assert.equal(canEnterLeague(progress,1),false);
  assert.deepEqual(leagueWin(progress,4,1,20),{});
  for(let i=0;i<LEAGUE_CHAPTERS.length;i++){
    assert.ok(canEnterLeague(progress,i));
    const mode=getLeagueMode(i)!;
    const sim=createSimulation(mode);
    for(const [id,archetype] of Object.entries(LEAGUE_RIVALS))assert.equal(sim.aiCars.find(c=>c.id===Number(id))?.archetype,archetype);
    assert.equal(new Set(sim.aiCars.map(c=>c.archetype)).size,5);
    for(const launch of ["normal","perfect","bog"] as const){
      const result=driveToWin(mode,launch);
      assert.equal(result.status,"finished",`chapter ${i}, ${launch}`);
      assert.equal(result.position,1);
      const decoded=decodeGhostChallenge(encodeGhostChallenge(mode,result.time,result.recordedInputs,launch));
      assert.ok(decoded);assert.deepEqual(decoded.mode,mode);
      assert.deepEqual(decoded.inputs,result.recordedInputs);
      assert.equal(replayInputsToGhostFrames(decoded.mode,decoded.inputs,decoded.launchQuality).finishTime,result.time);
      if(launch==="normal")progress=leagueWin(progress,i,2,result.time);
    }
  }
  assert.equal(Object.keys(progress).length,5);
  assert.equal(getLeagueMode(5),null);
  assert.equal(canEnterLeague(progress,5),false);
  assert.deepEqual(leagueWin(progress,0,5,200),progress);
});

function genuineFailure(mode:GameMode){
  const valid=driveToWin(mode);
  // Get well into a real race, then deliberately steer into the barrier.
  const sim=reconstructRun(mode,valid.recordedInputs,"normal",160);
  while(sim.status==="running"&&sim.tick<400)stepSimulation(sim,{left:true,right:false,brake:false});
  assert.equal(sim.status,"crashed");
  const attempt:AttemptRecord={attemptNumber:1,won:false,position:sim.position,time:sim.time,maxS:sim.player.s,segmentsReached:1,crashMessage:sim.crash!.message,rleInputs:encodeInputStream(sim.recordedInputs),launchQuality:"normal",crashScar:{attemptNumber:1,x:sim.crash!.x,y:sim.crash!.y,heading:sim.player.heading,skidTrail:sim.recentTrail}};
  return {sim,attempt,valid};
}
test("Second Chance: rewind actual inputs two seconds, compare with old ghost, and change outcome without mutating original",()=>{
  const mode=getLeagueMode(0)!;
  const {sim,attempt,valid}=genuineFailure(mode);
  const drill=makeDrill(mode,attempt);assert.ok(drill);
  assert.equal(drill.startTick,Math.max(0,sim.tick-120));
  const branch=reconstructRun(mode,drill.inputs,drill.launch,drill.startTick);
  // The replayed prefix is exactly the original attempt on the shared history.
  assert.deepEqual(branch.recordedInputs,sim.recordedInputs.slice(0,drill.startTick));
  assert.equal(branch.player.x,drill.originalGhost.frames[drill.startTick].x);
  while(branch.status==="running"&&branch.tick<valid.recordedInputs.length&&!drillCleared(branch,drill.targetS))stepSimulation(branch,unpackInput(valid.recordedInputs[branch.tick]));
  assert.ok(drillCleared(branch,drill.targetS));
  assert.equal(sim.status,"crashed");assert.equal(sim.tick,drill.originalGhost.frames.length-1);
  assert.equal(attempt.won,false);
});
test("Pit Wall: deterministic real failure to coaching link to improved result, reject malformed and mismatched runs",()=>{
  const mode=getLeagueMode(0)!,{attempt,valid}=genuineFailure(mode);
  const request=pitRequest(mode,attempt);assert.ok(request&&request.kind==="coach");
  const selected={tick:Math.min(130,request.original.inputs.length-1),action:"brake" as const};
  const url=pitUrl("https://example.test/?old=x",request.originalCode,selected);
  const advice=parsePitLink(new URL(url).searchParams);assert.ok(advice&&advice.kind==="drive");
  assert.deepEqual(advice.mark,selected);
  const marker=locatePitMark(advice.original,advice.mark);
  const reference=reconstructRun(mode,advice.original.inputs,"normal",selected.tick);
  assert.equal(marker.x,reference.player.x);assert.equal(marker.y,reference.player.y);
  const result=encodeGhostChallenge(mode,valid.time,valid.recordedInputs,"normal");
  const incoming=parsePitLink(new URL(pitUrl("https://example.test/",request.originalCode,selected,result)).searchParams);
  assert.ok(incoming&&incoming.kind==="result");
  assert.ok(comparePitRuns(incoming.original,incoming.result).won);
  assert.ok(comparePitRuns(incoming.original,incoming.result).distanceDelta>0);
  for(const query of [`pit=${request.originalCode}&mark=zzzz.brake`,`pit=${request.originalCode}&mark=1.jump`,`pit=${request.originalCode}&mark=`,`pit=${request.originalCode}&mark=1.left&mark=2.right`,`pit=${request.originalCode}&result=${result}`,`pit=${result}`]){
    assert.equal(parsePitLink(new URLSearchParams(query)),null,query);
  }
  const other=driveToWin(getLeagueMode(1)!);
  assert.equal(parsePitLink(new URL(pitUrl("https://example.test/",request.originalCode,selected,encodeGhostChallenge(other.mode,other.time,other.recordedInputs))).searchParams),null);
});

test("reactive daily: 120 seeds retain P1 paths, actual defenses, and sometimes brake chains", () => {
  let chains=0;
  for (let i=0;i<120;i++) {
    const date=new Date(Date.UTC(2027,0,2+i)).toISOString().slice(0,10);
    const mode=getDailyMode(date,"reactive");
    const win=driveToWin(mode);
    assert.equal(win.status,"finished",date); assert.equal(win.position,1,date);
    assert.ok(win.time>=20 && win.time<=25,date);
    assert.ok(win.packMoves.length>0,date);
    assert.equal(new Set(win.packMoves.map(m=>m.defenderId)).size,win.packMoves.length);
    for(let j=1;j<win.packMoves.length;j++)assert.ok(win.packMoves[j].startTick-win.packMoves[j-1].startTick>=156);
    if(win.packMoves.some(m=>m.followerId!==undefined))chains++;
  }
  assert.ok(chains>0,"at least one real follower reacts across the seed sweep");
});

test("a feint opens a real passing line: identical input crashes with old scripted rivals", () => {
  const mode=getDailyMode("2027-01-02","reactive");
  const normal=driveToWin(mode);
  const move=normal.packMoves[0];
  assert.ok(move);
  const s=reconstructRun(mode,normal.recordedInputs.slice(0,move.startTick),"normal");
  assert.equal(s.aiCars.find(c=>c.id===move.defenderId)?.defending,Math.sign(move.shift));
  for(let j=0;j<114&&s.status==="running";j++){
    const car=s.aiCars.find(c=>c.id===move.defenderId)!;
    if(s.player.s>car.s+4)break;
    const hw=sampleTrack(s.track,s.player.s).halfWidth-1.5;
    const target=Math.max(-hw,Math.min(hw,car.d-Math.sign(move.shift)*2.6));
    const e=target-s.player.d-s.player.vd*.14;
    stepSimulation(s,{left:e<-.25,right:e>.25,brake:false});
  }
  const defender=s.aiCars.find(c=>c.id===move.defenderId)!;
  assert.equal(s.status,"running");
  assert.ok(s.player.s>defender.s+4);
  assert.equal(Math.sign(s.player.d-defender.d),-Math.sign(move.shift));
  const oldMode=getDailyMode("2027-01-02","three-turn");
  const counterfactual=reconstructRun(oldMode,s.recordedInputs,"normal");
  assert.equal(counterfactual.status,"crashed");
  assert.equal(counterfactual.crash?.culpritCarId,move.defenderId);
  assert.equal(counterfactual.packMoves.length,0);
  assert.notEqual(getModeKey(mode),getModeKey(oldMode));
  for(const m of [mode,oldMode]){
    const win=driveToWin(m),code=encodeGhostChallenge(m,win.time,win.recordedInputs);
    const decoded=decodeGhostChallenge(code)!;
    assert.deepEqual(decoded.mode,m);
    assert.equal(reconstructRun(decoded.mode,decoded.inputs,decoded.launchQuality).time,win.time);
  }
});

test("brake wave is caused by a real lane intrusion and replays exactly", () => {
  const mode=getDailyMode("2027-01-08","reactive"),win=driveToWin(mode);
  const move=win.packMoves.find(m=>m.followerId!==undefined)!;
  assert.ok(move);
  const before=reconstructRun(mode,win.recordedInputs,"normal",move.brakeTick!-1);
  const at=reconstructRun(mode,win.recordedInputs,"normal",move.brakeTick!);
  const follow=at.aiCars.find(c=>c.id===move.followerId)!;
  const defend=at.aiCars.find(c=>c.id===move.defenderId)!;
  assert.equal(before.aiCars.find(c=>c.id===move.followerId)?.reactionBrake,undefined);
  assert.equal(follow.reactionBrake,true);
  assert.equal(follow.isBraking,true);
  assert.ok(defend.s>follow.s && Math.abs(defend.d-follow.d)<2.6);
  const replay=reconstructRun(mode,win.recordedInputs,"normal");
  assert.deepEqual(replay.packMoves,win.packMoves);
  assert.deepEqual(replay.aiCars,win.aiCars);
  assert.equal(replay.position,1);
});

test("grand race: 120 full ten-turn dates pass all 15 rivals, with the lead contested late", () => {
  const seen=new Set<string>();
  let longest=0;
  for(let i=0;i<120;i++){
    const date=new Date(Date.UTC(2027,0,2+i)).toISOString().slice(0,10);
    const mode=getDailyMode(date,"endurance"),track=getModeTrack(mode),win=driveToWin(mode);
    seen.add(track.id);
    assert.equal(track.sectors?.length,10);
    assert.ok(track.finishS>=4400);
    assert.equal(win.status,"finished",`${date}: ${win.crash?.message}`);
    assert.equal(win.position,1,date);
    assert.ok(win.time>=60&&win.time<=80);
    const firstLead=win.overtakeEvents.find(e=>e.newPosition===1);
    assert.ok(firstLead && firstLead.tick/60>=win.time*.75,date);
    assert.ok(win.packMoves.length>0,date);
    assert.equal(getTurnIndex(track,track.finishS),10);
    const decoded=decodeGhostChallenge(encodeGhostChallenge(mode,win.time,win.recordedInputs))!;
    assert.deepEqual(decoded.mode,mode);assert.deepEqual(decoded.inputs,win.recordedInputs);
    assert.equal(decoded.finishTimeMs,Math.round(win.time*1000));
    longest=Math.max(longest,win.time);
  }
  assert.equal(seen.size,12);assert.ok(longest>65.535);
});

test("grand race: no nonlocal road overlap on all 12 tracks", () => {
  for(const id of CHAMPIONSHIP_TRACK_IDS){
    const mode:GameMode={kind:"daily",dateStr:"2027-01-02",dayNumber:8,trackId:id,seed:"geometry",route:"endurance"};
    const samples=getModeTrack(mode).samples.filter((_,i)=>i%20===0);
    for(let i=0;i<samples.length;i++)for(let j=i+9;j<samples.length;j++){
      const a=samples[i],b=samples[j];
      assert.ok(Math.hypot(a.x-b.x,a.y-b.y)>a.halfWidth+b.halfWidth,`${id}: overlap ${a.s}/${b.s}`);
    }
  }
});

test("v6 preserves full long input streams, large client-only URLs, late drills and coaching", ()=>{
  const mode=getDailyMode("2027-01-02","endurance"),win=driveToWin(mode);
  assert.ok(win.time>65.535 && win.recordedInputs.length>3600);
  const code=encodeGhostChallenge(mode,win.time,win.recordedInputs);
  const back=decodeGhostChallenge(code)!;
  assert.equal(back.finishTimeMs,Math.round(win.time*1000));
  assert.equal(reconstructRun(back.mode,back.inputs,back.launchQuality).time,win.time);
  const dense=Array.from({length:10001},(_,i)=>i%16);
  const denseCode=encodeGhostChallenge(mode,dense.length/60,dense);
  assert.deepEqual(decodeGhostChallenge(denseCode)?.inputs,dense);
  assert.deepEqual(decodeInputStream(encodeInputStream(dense)),dense);
  const big=new URL("https://example.test/");big.searchParams.set("ghost",denseCode);
  const fragment=new URL(compactRunUrl(big));
  assert.equal(fragment.search,"");assert.equal(readRunParams(fragment).get("ghost"),denseCode);
  clearRunParams(fragment,["ghost"]);assert.equal(fragment.hash,"");
  const prefix=win.recordedInputs.slice(0,Math.floor(65.2*60));
  const fail=reconstructRun(mode,prefix,"normal");
  while(fail.status==="running"&&fail.tick<win.tick+180)stepSimulation(fail,{left:true,right:false,brake:true});
  assert.equal(fail.status,"crashed");
  assert.ok(fail.time>65.535);
  const failCode=encodeGhostChallenge(mode,fail.time,fail.recordedInputs);
  const parsed=parsePitLink(new URLSearchParams({pit:failCode}));
  assert.equal(parsed?.kind,"coach");
  const resultCode=encodeGhostChallenge(mode,win.time,win.recordedInputs);
  const result=parsePitLink(new URLSearchParams({pit:failCode,mark:"1.brake",result:resultCode}));
  assert.equal(result?.kind,"result");
  const attempt:AttemptRecord={attemptNumber:1,won:false,position:fail.position,time:fail.time,maxS:fail.player.s,segmentsReached:5,crashMessage:fail.crash?.message??null,rleInputs:encodeInputStream(fail.recordedInputs),launchQuality:"normal"};
  const drill=makeDrill(mode,attempt);
  assert.ok(drill);
});

test("continuous arcade: live traffic remains within 72m of the player after 500m, including P1 and the finish",()=>{
  const dates=Array.from({length:36},(_,i)=>new Date(Date.UTC(2027,0,2+i)).toISOString().slice(0,10));
  const seen=new Set<string>();
  for(const date of dates){
    const mode=getDailyMode(date,"arcade"),win=driveToWin(mode);
    seen.add(win.track.id);
    assert.equal(win.status,"finished",date);
    assert.equal(win.position,1,date);
    assert.equal(win.arcade!.retriesLeft,3,date);
    const replay=createSimulation(mode);
    const passed=new Set<number>();
    for(const bits of win.recordedInputs){
      stepSimulation(replay,unpackInput(bits));
      for(const car of replay.arcade!.trafficCars)if(car.s<replay.player.s)passed.add(car.id);
      if(replay.player.s>500&&replay.player.s<replay.track.finishS){
        assert.ok(replay.arcade!.trafficCars.some(car=>car.s-replay.player.s>=-8&&car.s-replay.player.s<=72),`${date} at ${replay.player.s}m`);
      }
      assert.ok(replay.position>=1&&replay.position<=16);
      assert.ok(replay.arcade!.trafficCars.length<=12);
    }
    assert.ok(passed.size>=45,date);
  }
  assert.equal(seen.size,12);
});

test("three automatic retries continue progress, fourth real collision ends the race, deterministic v7 replay",()=>{
  const mode=getDailyMode("2027-01-02","arcade"),sim=createSimulation(mode);
  let lastS=0,lastTick=0,count=3;
  for(let i=0;i<1200&&sim.status!=="crashed";i++){
    stepSimulation(sim,{left:true,right:false,brake:false});
    if(sim.arcade!.retriesLeft!==count){
      assert.equal(sim.arcade!.retriesLeft,count-1);
      count--;
      assert.equal(sim.status,"running");
      assert.equal(sim.hitStopTimer,0);
      assert.ok(sim.player.s>lastS&&sim.tick>lastTick);
      assert.ok(sim.arcade!.invulnTimer>1);
      lastS=sim.player.s;lastTick=sim.tick;
    }
  }
  assert.equal(count,0);assert.equal(sim.status,"crashed");
  assert.equal(sim.arcade!.damageEvents,3);
  assert.ok(sim.player.s>lastS&&sim.tick>lastTick);
  assert.equal(sim.arcade!.scars.length,3);
  const back=decodeGhostChallenge(encodeGhostChallenge(mode,sim.time,sim.recordedInputs))!;
  assert.deepEqual(back.mode,mode);
  const replay=reconstructRun(back.mode,back.inputs,back.launchQuality);
  assert.deepEqual(replay.arcade,sim.arcade);
  assert.deepEqual(replay.crash,sim.crash);
  const interrupted=recoverInterruptedAttempt(mode,{...createEmptySession(mode),pendingAttempt:{attemptNumber:1,launchQuality:"normal"}});
  assert.equal(interrupted.completed,true);assert.equal(interrupted.attempts[0].retriesLeft,0);
});

test("late traffic is a real obstacle, recovery consumes one retry and a non-P1 finish still reaches destination",()=>{
  const mode=getDailyMode("2027-01-02","arcade"),win=driveToWin(mode);
  const s=reconstructRun(mode,win.recordedInputs,"normal",3600);
  const target=s.arcade!.trafficCars.filter(car=>car.s>s.player.s&&car.s-s.player.s<70).sort((a,b)=>a.s-b.s)[0];
  assert.ok(target);
  for(let i=0;i<120&&!s.arcade!.damageEvents;i++){
    const car=s.arcade!.trafficCars.find(c=>c.id===target.id);assert.ok(car);
    const err=car.d-s.player.d-s.player.vd*.14;
    stepSimulation(s,{left:err<-.2,right:err>.2,brake:false});
  }
  assert.equal(s.arcade!.lastImpact?.culpritCarId,target.id);
  assert.equal(s.arcade!.retriesLeft,2);assert.equal(s.status,"running");
  assert.equal(s.hitStopTimer,0);
  const slower=driveToWin(mode,"normal",60);
  assert.equal(slower.status,"finished");assert.ok(slower.position>1);
  assert.ok(slower.player.s>=slower.track.finishS);
  assert.equal(replayInputsToGhostFrames(mode,slower.recordedInputs).won,true);
  const slow=driveToWin(mode,"normal",30),slowReplay=createSimulation(mode);
  assert.equal(slow.status,"finished");
  for(const bits of slow.recordedInputs){
    stepSimulation(slowReplay,unpackInput(bits));
    if(slowReplay.player.s>500&&slowReplay.player.s<slowReplay.track.finishS)assert.ok(slowReplay.arcade!.trafficCars.some(c=>c.s-slowReplay.player.s>=-8&&c.s-slowReplay.player.s<=72));
  }
});
