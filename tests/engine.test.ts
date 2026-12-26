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
  decodeGhostChallenge,
  encodeInputStream,
  decodeInputStream,
} from "../src/game/ghostCodec.ts";
import {
  CHAMPIONSHIP_TRACK_IDS,
  getDailyMode,
  getPracticeMode,
  sampleTrack,
} from "../src/game/tracks.ts";
import {
  formatShareCard,
  createEmptySession,
  evaluateMedals,
} from "../src/game/share.ts";
import type { GameMode, InputState, LaunchQuality, SimState } from "../src/game/types.ts";

function driveToWin(mode: GameMode, launchQuality: LaunchQuality = "normal"): SimState {
  const sim = createSimulation(mode, launchQuality);
  const wps = sim.safeControlWaypoints;

  function desiredAtS(s: number): { d: number; v: number } {
    if (s <= wps[0].s) return { d: wps[0].d, v: wps[0].targetV };
    for (let i = 0; i < wps.length - 1; i++) {
      const a = wps[i];
      const b = wps[i + 1];
      if (s <= b.s) {
        const t = (s - a.s) / Math.max(1, b.s - a.s);
        const u = t * t * (3 - 2 * t);
        return {
          d: a.d + (b.d - a.d) * u,
          v: a.targetV + (b.targetV - a.targetV) * u,
        };
      }
    }
    const last = wps[wps.length - 1];
    return { d: last.d, v: last.targetV };
  }

  for (let step = 0; step < 640; step++) {
    if (sim.status === "finished" || sim.status === "crashed") break;

    const p = sim.player;
    const lookAheadS = p.s + 10;
    const ref = desiredAtS(lookAheadS);
    let targetD = ref.d;

    for (const car of sim.aiCars) {
      const ds = car.s - p.s;
      if (ds > -3.5 && ds < 16) {
        const dd = targetD - car.d;
        if (Math.abs(dd) < 3.0) {
          const pushDir = dd >= 0 ? 1 : -1;
          const hw = sampleTrack(sim.track, lookAheadS).halfWidth;
          const candidate = car.d + pushDir * 3.3;
          if (Math.abs(candidate) < hw - 1.5) {
            targetD = candidate;
          } else {
            targetD = car.d - pushDir * 3.3;
          }
        }
      }
    }

    const hwNow = sampleTrack(sim.track, p.s).halfWidth;
    targetD = Math.max(-(hwNow - 1.6), Math.min(hwNow - 1.6, targetD));

    const errD = targetD - (p.d + p.vd * 0.14);
    const input: InputState = {
      left: errD < -0.25,
      right: errD > 0.25,
      brake: p.v > ref.v + 2.5,
    };

    stepSimulation(sim, input);
  }

  return sim;
}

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
  assert.equal(sim.status, "crashed");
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
  const mode = getDailyMode("2026-12-26");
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
    const mode = getDailyMode(dateStr);
    const result = driveToWin(mode);
    assert.equal(
      result.status,
      "finished",
      `Daily seed ${dateStr} (#${mode.kind === "daily" ? mode.dayNumber : 0}, ${mode.trackId}) failed: status=${result.status}, crash=${result.crash?.message}`
    );
    assert.equal(result.position, 1, `Daily seed ${dateStr} finished P${result.position} instead of P1`);
  }
});
