import { DAILY_RULES } from "./dailyRules.ts";
import type { GameMode, TrackDef } from "./types.ts";

// Difficulty is course data, never a separate race or retry budget.
const STAGES = [
  { level: 1, name: "LEARN", lastTurn: 3, trafficGap: 98, trafficPace: 36, defend: false, widthLoss: 0, curveScale: .9 },
  { level: 2, name: "ADAPT", lastTurn: 6, trafficGap: 76, trafficPace: 33, defend: true, widthLoss: .35, curveScale: 1 },
  { level: 3, name: "SURVIVE", lastTurn: 10, trafficGap: 54, trafficPace: 30, defend: true, widthLoss: .7, curveScale: 1.07 },
] as const;

export function stageForTurn(turn: number) {
  return STAGES.find(stage => turn <= stage.lastTurn) ?? STAGES[2];
}

export function getTurnIndex(track: TrackDef, s: number): number {
  const sectors = track.sectors;
  return !sectors ? 1 : sectors.findIndex(sector=>s<sector.endS)+1 || sectors.length;
}

export function raceStage(track: TrackDef, s: number) {
  return stageForTurn(getTurnIndex(track, s));
}

export function progressiveStage(mode: GameMode, track: TrackDef, s: number) {
  return mode.kind === "daily" && DAILY_RULES[mode.route].layout === "progressive" ? raceStage(track, s) : null;
}
