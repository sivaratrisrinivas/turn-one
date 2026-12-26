import test from "node:test";
import assert from "node:assert/strict";
import {
  createSimulation,
  stepSimulation,
  HIT_STOP_SECONDS,
  TURN_GRACE_SECONDS,
  DT,
  computeSegmentsReached,
} from "../src/game/engine.ts";
import {
  getDailyMode,
  getPracticeMode,
  PRACTICE_TRACK_IDS,
  sampleTrack,
} from "../src/game/tracks.ts";
import { formatShareCard, createEmptySession } from "../src/game/share.ts";
import type { GameMode, InputState, SimState } from "../src/game/types.ts";

/**
 * Closed-loop arcade test driver that only uses legal player inputs
 * (left, right, brake) to follow the open racing corridor and dodge nearby AI cars.
 */
function driveToWin(mode: GameMode): SimState {
  const sim = createSimulation(mode);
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

  for (let step = 0; step < 620; step++) {
    if (sim.status === "finished" || sim.status === "crashed") break;

    const p = sim.player;
    const lookAheadS = p.s + 10;
    const ref = desiredAtS(lookAheadS);
    let targetD = ref.d;

    // Local reactive avoidance if any AI car is close ahead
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
  const a = createSimulation(mode);
  const b = createSimulation(mode);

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
  assert.deepEqual(a.aiCars, b.aiCars);
});

test("turn grace: releasing steer keeps ~120ms buffered steering decay", () => {
  const mode = getPracticeMode("monza-t1");
  const sim = createSimulation(mode);

  stepSimulation(sim, { left: true, right: false, brake: false });
  assert.equal(sim.player.steerBufferDir, -1);
  assert.equal(sim.player.steerBufferTimer, TURN_GRACE_SECONDS);

  // Release steer for 3 ticks (50ms < 120ms)
  for (let i = 0; i < 3; i++) {
    stepSimulation(sim, { left: false, right: false, brake: false });
  }
  assert.equal(sim.player.steerBufferDir, -1);
  assert.ok(sim.player.steerBufferTimer > 0.05);
  assert.ok(sim.player.vd < -1.0, "buffered steer should maintain leftward lateral motion");
});

test("speed changes the lens: camera zooms out on straight and tightens when braking", () => {
  const mode = getPracticeMode("monza-t1");
  const fastSim = createSimulation(mode);
  const brakeSim = createSimulation(mode);

  for (let i = 0; i < 65; i++) {
    stepSimulation(fastSim, { left: false, right: false, brake: false });
    stepSimulation(brakeSim, { left: false, right: false, brake: true });
  }

  assert.ok(fastSim.player.v > brakeSim.player.v + 25);
  assert.ok(
    fastSim.camera.zoom < brakeSim.camera.zoom - 0.12,
    `expected fast zoom (${fastSim.camera.zoom}) < brake zoom (${brakeSim.camera.zoom})`
  );
});

test("crash triggers 180ms hit-stop and forensic banner", () => {
  const mode = getPracticeMode("monza-t1");
  const sim = createSimulation(mode);

  // Steer hard left into barrier
  for (let i = 0; i < 180 && sim.status !== "crashed"; i++) {
    stepSimulation(sim, { left: true, right: false, brake: false });
  }

  assert.equal(sim.status, "crashed");
  assert.ok(sim.crash !== null);
  assert.match(sim.crash!.message, /at \d+\.\ds/);
  assert.equal(sim.hitStopTimer, HIT_STOP_SECONDS);

  // During hit-stop, simulation time stays frozen
  const frozenTime = sim.time;
  stepSimulation(sim, { left: false, right: false, brake: false });
  assert.equal(sim.time, frozenTime);
  assert.ok(sim.hitStopTimer < HIT_STOP_SECONDS && sim.hitStopTimer > HIT_STOP_SECONDS - DT * 1.5);
});

test("share card produces exact zero-spoiler 6-segment Wordle format", () => {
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
    },
  ];
  session.won = true;
  session.completed = true;

  const card = formatShareCard(mode, session);
  const lines = card.split("\n");
  assert.equal(lines.length, 3);
  assert.match(lines[0], /^TURN ONE #1 · .+ · 2\/6 🏁$/);
  assert.equal(lines[1], "1: 🟩💥⬛⬛⬛⬛ P11 (1.9s)");
  assert.equal(lines[2], "2: 🟩🟩🟩🟩🟩🏁 P1 · 7.84s");
});

test("solvability: all 3 practice corners are beatable P1 untouched", () => {
  for (const trackId of PRACTICE_TRACK_IDS) {
    const mode = getPracticeMode(trackId);
    const result = driveToWin(mode);
    assert.equal(
      result.status,
      "finished",
      `Practice corner ${trackId} failed: status=${result.status}, crash=${result.crash?.message}`
    );
    assert.equal(result.position, 1, `Practice corner ${trackId} did not finish P1`);
    assert.ok(result.time > 5.5 && result.time < 10.5, `Unexpected finish time ${result.time}s`);
  }
});

test("solvability: today (2026-12-26) + 30 consecutive future daily seeds are beatable P1 untouched", () => {
  const startUtc = Date.UTC(2026, 11, 26); // 2026-12-26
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
