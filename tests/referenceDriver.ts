import {createSimulation,stepSimulation} from "../src/game/engine.ts";
import {sampleTrack} from "../src/game/tracks.ts";
import type {GameMode,LaunchQuality,SimState,InputState} from "../src/game/types.ts";
export function driveToWin(mode: GameMode, launchQuality: LaunchQuality = "normal", speedCap=Infinity): SimState {
  return driveToFinish(createSimulation(mode, launchQuality),speedCap);
}

export function driveToFinish(sim: SimState, speedCap=Infinity): SimState {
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

  for (let step = 0; step < ((sim.track.sectors?.length??1)>3?12000:3300); step++) {
    if (sim.status === "finished" || sim.status === "crashed") break;

    const p = sim.player;
    const lookAheadS = p.s + 10;
    const ref = desiredAtS(lookAheadS);
    let targetD = ref.d;

    for (const car of sim.arcade?[...sim.aiCars,...sim.arcade.trafficCars]:sim.aiCars) {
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
      brake: p.v > Math.min(ref.v,speedCap) + 2.5,
    };

    stepSimulation(sim, input);
  }

  return sim;
}
