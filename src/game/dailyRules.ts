// One versioned table owns daily tracks, seeds, storage keys and runtime rules.
// Historic versions stay frozen so shared input recordings replay exactly.
export const DAILY_RULES = {
  classic:     { version: 2, layout: "single", seedSuffix: "",               key: "daily",            behavior: "scripted" },
  "three-turn":{ version: 3, layout: "three", seedSuffix: "-three-turn-v1",  key: "daily-three-turn", behavior: "scripted" },
  reactive:    { version: 5, layout: "three", seedSuffix: "-three-turn-v1",  key: "daily-reactive",   behavior: "reactive" },
  endurance:   { version: 6, layout: "grand", seedSuffix: "-endurance-v1",   key: "daily-endurance",  behavior: "reactive" },
  arcade:      { version: 7, layout: "grand", seedSuffix: "-endurance-v1",   key: "daily-arcade",     behavior: "continuous" },
  progressive: { version: 8, layout: "progressive", seedSuffix: "-endurance-v1",  key: "daily-progressive",behavior: "progressive" },
  tactical:    { version: 9, layout: "progressive", seedSuffix: "-endurance-v1", key: "daily-tactical", behavior: "progressive" },
} as const;

export type DailyRoute = keyof typeof DAILY_RULES;
import type { GameMode } from "./types.ts";

function isDailyRoute(key: string): key is DailyRoute { return Object.hasOwn(DAILY_RULES, key); }

export function dailyRouteForVersion(version: number): DailyRoute | undefined {
  if (version === 1) return "classic";
  return Object.keys(DAILY_RULES).filter(isDailyRoute).find(key => DAILY_RULES[key].version === version);
}

export function isArcadeMode(mode: GameMode): mode is Extract<GameMode, {kind: "daily"}> & {route: "arcade" | "progressive" | "tactical"} {
  return mode.kind === "daily" && DAILY_RULES[mode.route].version >= 7;
}

export function isTacticalMode(mode: GameMode): boolean { return mode.kind === "daily" && mode.route === "tactical"; }

export function hasReactivePack(mode: GameMode): boolean {
  return mode.kind === "daily" && DAILY_RULES[mode.route].behavior !== "scripted";
}
