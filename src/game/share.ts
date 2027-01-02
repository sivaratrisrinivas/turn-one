import { finiteNumber, textValue, recordValue, parseList, readObject, writeObject } from "./storage.ts";
import { DAILY_RULES, isArcadeMode } from "./dailyRules.ts";
import type {
  AttemptRecord,
  ChampionshipProgress,
  CrashScar,
  LaunchQuality,
  GameMode,
  GauntletBest,
  GauntletState,
  MedalProgress,
  SessionState,
  TrackId,
} from "./types.ts";
import { MAX_ATTEMPTS } from "./engine.ts";
import { CHAMPIONSHIP_TRACK_IDS, getModeTrack, getTrack } from "./tracks.ts";

export function getModeKey(mode: GameMode): string {
  if (mode.kind === "daily") return `${DAILY_RULES[mode.route].key}:${mode.dateStr}`;
  if (mode.kind === "league") return `league:${mode.chapter}`;
  if (mode.kind === "free-practice") return `free-practice:${mode.trackId}`;
  if (mode.kind === "gauntlet") return `gauntlet:${mode.seed}`;
  return `practice:${mode.trackId}`;
}

export function createEmptySession(mode: GameMode): SessionState {
  return {
    modeKey: getModeKey(mode),
    attempts: [],
    unlockedChalkS: 0,
    bestS: 0,
    bestPath: [],
    completed: false,
    won: false,
  };
}

export function formatAttemptRow(attempt: AttemptRecord): string {
  if (attempt.won) {
    return `${attempt.attemptNumber}: 🟩🟩🟩🟩🟩🏁 P${attempt.position} · ${attempt.time.toFixed(2)}s`;
  }
  if (attempt.crashMessage === "Run interrupted (try used)") return `${attempt.attemptNumber}: ⏭ Abandoned (try used)`;
  const greenCount = Math.max(0, Math.min(5, attempt.segmentsReached));
  const blacks = Math.max(0, 5 - greenCount);
  const bar = "🟩".repeat(greenCount) + "💥" + "⬛".repeat(blacks);
  return `${attempt.attemptNumber}: ${bar} P${attempt.position} (${attempt.time.toFixed(1)}s)`;
}

export function formatShareCard(mode: GameMode, session: SessionState): string {
  const track = getModeTrack(mode);
  const headerTitle =
    mode.kind === "daily"
      ? `TURN ONE #${mode.dayNumber} · ${track.name}`
      : `TURN ONE · ${track.name} (${mode.kind==="free-practice"?"Free Practice":mode.kind==="league"?"Rival League":"Tour"})`;
  const arcade=isArcadeMode(mode);
  const last=session.attempts.at(-1);
  if(arcade&&last)return `TURN ONE #${mode.dayNumber} · ${track.name} · ${last.won?"FINISHED":"DNF"} · P${last.position}\n${last.time.toFixed(2)}s · ${last.retriesLeft??0}/3 retries left · ${Math.min(100,Math.round(last.maxS/track.finishS*100))}% of course`;
  const score = mode.kind==="free-practice" ? `${session.attempts.at(-1)?.attemptNumber??0} runs${session.won?" 🏁":""}` : session.won ? `${session.attempts.length}/6 🏁` : `X/6 💥`;
  const lines = [`${headerTitle} · ${score}`];
  for (const att of session.attempts) {
    lines.push(formatAttemptRow(att));
  }
  const winningAttempt = session.attempts.find((a) => a.won);
  if (winningAttempt && (winningAttempt.nearMissCount ?? 0) > 0) {
    const count = winningAttempt.nearMissCount ?? 0;
    const cm =
      winningAttempt.closestShaveMeters !== null &&
      winningAttempt.closestShaveMeters !== undefined
        ? Math.max(1, Math.round(winningAttempt.closestShaveMeters * 100))
        : null;
    const label = count === 1 ? "1 near-miss" : `${count} near-misses`;
    lines.push(cm !== null ? `⚡ ${label} · ${cm}cm shave` : `⚡ ${label}`);
  }
  return lines.join("\n");
}

export function evaluateMedals(
  trackId: TrackId,
  attemptNumber: number,
  finishTimeSeconds: number,
  nearMissCount: number,
  won: boolean
): { bronze: boolean; silver: boolean; gold: boolean } {
  if (!won || attemptNumber > 6) {
    return { bronze: false, silver: false, gold: false };
  }
  const track = getTrack(trackId);
  const finishMs = Math.round(finishTimeSeconds * 1000);
  const bronze = true;
  const silver = attemptNumber <= 3 || finishMs <= track.parTimeMs;
  const gold = attemptNumber === 1 || (nearMissCount >= 4 && finishMs <= track.parTimeMs);
  return { bronze, silver, gold };
}

export function countTotalMedals(progress: ChampionshipProgress): number {
  return Object.values(progress).reduce((total, medal) =>
    total + Number(medal.bronze) + Number(medal.silver) + Number(medal.gold), 0);
}

export const EMPTY_MEDAL: MedalProgress = {
  bronze: false, silver: false, gold: false, bestTimeMs: null, bestAttempts: null,
};

const STORAGE_PREFIX = "turn-one-session-v1:";
const CHAMPIONSHIP_STORAGE_ID = "turn-one-championship-v3";

/** A finite run is reserved at lights-out. Reloading cannot restore a spent try. */
export function recoverInterruptedAttempt(mode: GameMode, session: SessionState): SessionState {
  const pending=session.pendingAttempt;
  if(!pending)return session;
  const updated={...session,pendingAttempt:undefined};
  if(mode.kind==="free-practice"||mode.kind==="gauntlet"||session.completed)return updated;
  const next=(session.attempts.at(-1)?.attemptNumber??0)+1;
  if(pending.attemptNumber!==next || next>MAX_ATTEMPTS)return updated;
  return {...updated,attempts:[...session.attempts,{
    attemptNumber:next,won:false,position:16,time:0,maxS:0,segmentsReached:0,
    crashMessage:"Run interrupted (try used)",launchQuality:pending.launchQuality,crashScar:null,
    ...(isArcadeMode(mode)?{retriesLeft:0}:{})
  }],completed:(isArcadeMode(mode))||next>=MAX_ATTEMPTS};
}

function launchQuality(value: unknown): LaunchQuality {
  return value === "perfect" || value === "bog" ? value : "normal";
}

function parsePoint(value: unknown) {
  const point = recordValue(value);
  const x = finiteNumber(point?.x), y = finiteNumber(point?.y), s = finiteNumber(point?.s);
  return x === null || y === null || s === null ? null : {x,y,s};
}

function parseTrailPoint(value: unknown) {
  const point = recordValue(value);
  const x = finiteNumber(point?.x), y = finiteNumber(point?.y), heading = finiteNumber(point?.heading);
  return x === null || y === null || heading === null ? null : {x,y,heading};
}

function parseScar(value: unknown): CrashScar | null {
  const point = parseTrailPoint(value), record = recordValue(value);
  const attemptNumber = finiteNumber(record?.attemptNumber);
  return point && attemptNumber !== null ? {
    ...point, attemptNumber, skidTrail: parseList(record?.skidTrail, parseTrailPoint),
    crashTick: finiteNumber(record?.crashTick) ?? undefined,
  } : null;
}

function parseAttempt(value: unknown): AttemptRecord | null {
  const a = recordValue(value);
  if (!a) return null;
  const attemptNumber = finiteNumber(a.attemptNumber), position = finiteNumber(a.position);
  if (attemptNumber === null || position === null || !Number.isInteger(attemptNumber) || !Number.isInteger(position) || attemptNumber < 1 || position < 1 || position > 16) return null;
  return {
    attemptNumber, position, won: a.won === true,
    time: finiteNumber(a.time) ?? 0, maxS: finiteNumber(a.maxS) ?? 0,
    segmentsReached: finiteNumber(a.segmentsReached) ?? 0,
    crashMessage: textValue(a.crashMessage), crashScar: parseScar(a.crashScar),
    rleInputs: textValue(a.rleInputs) ?? undefined, launchQuality: launchQuality(a.launchQuality),
    nearMissCount: finiteNumber(a.nearMissCount) ?? 0, retriesLeft: finiteNumber(a.retriesLeft) ?? undefined,
    closestShaveMeters: finiteNumber(a.closestShaveMeters), closestShaveCarId: finiteNumber(a.closestShaveCarId),
  };
}

export function parseSession(mode: GameMode, value: unknown): SessionState {
  const parsed = recordValue(value);
  if (!parsed) return createEmptySession(mode);
  const pending = recordValue(parsed.pendingAttempt);
  const pendingNumber = finiteNumber(pending?.attemptNumber);
  return {
    modeKey: getModeKey(mode), attempts: parseList(parsed.attempts, parseAttempt),
    unlockedChalkS: finiteNumber(parsed.unlockedChalkS) ?? 0, bestS: finiteNumber(parsed.bestS) ?? 0,
    bestPath: parseList(parsed.bestPath, parsePoint),
    completed: parsed.completed === true || parsed.won === true, won: parsed.won === true,
    pendingAttempt: pendingNumber !== null && Number.isInteger(pendingNumber) ? {
      attemptNumber: pendingNumber, launchQuality: launchQuality(pending?.launchQuality),
    } : undefined,
  };
}

export function loadSession(mode: GameMode): SessionState {
  const restored = parseSession(mode, readObject(STORAGE_PREFIX + getModeKey(mode)));
  const recovered = recoverInterruptedAttempt(mode, restored);
  if (restored.pendingAttempt) saveSession(mode, recovered);
  return recovered;
}

export function saveSession(mode: GameMode, session: SessionState): void {
  writeObject(STORAGE_PREFIX + getModeKey(mode), session);
}

export function loadChampionshipProgress(): ChampionshipProgress {
  const raw = readObject(CHAMPIONSHIP_STORAGE_ID);
  const progress: ChampionshipProgress = {};
  for (const id of CHAMPIONSHIP_TRACK_IDS) {
    const medal = recordValue(raw?.[id]);
    if (!medal) continue;
    progress[id] = {
      bronze: medal.bronze === true, silver: medal.silver === true, gold: medal.gold === true,
      bestTimeMs: finiteNumber(medal.bestTimeMs), bestAttempts: finiteNumber(medal.bestAttempts),
    };
  }
  return progress;
}

export function recordChampionshipWin(
  trackId: TrackId,
  attemptNumber: number,
  finishTimeSeconds: number,
  nearMissCount: number
): ChampionshipProgress {
  const prog = loadChampionshipProgress();
  const cur = prog[trackId] ?? EMPTY_MEDAL;
  const earned = evaluateMedals(trackId, attemptNumber, finishTimeSeconds, nearMissCount, true);
  const finishMs = Math.round(finishTimeSeconds * 1000);

  prog[trackId] = {
    bronze: cur.bronze || earned.bronze,
    silver: cur.silver || earned.silver,
    gold: cur.gold || earned.gold,
    bestTimeMs: cur.bestTimeMs === null ? finishMs : Math.min(cur.bestTimeMs, finishMs),
    bestAttempts:
      cur.bestAttempts === null ? attemptNumber : Math.min(cur.bestAttempts, attemptNumber),
  };

  writeObject(CHAMPIONSHIP_STORAGE_ID, prog);
  return prog;
}

const GAUNTLET_PB_STORAGE_ID = "turn-one-gauntlet-pb-v1";

export function formatGauntletShareCard(g: GauntletState, survivalTime: number): string {
  const scoreStr = g.score.toLocaleString("en-US");
  return [
    "TURN ONE · NIGHT GAUNTLET ⚡",
    `Sectors: ${g.sectorsCleared} (${g.furthestCircuitName}) · Score: ${scoreStr}`,
    `Overtakes: ${g.totalOvertakes} · Max Streak: ×${g.maxCombo} · Time: ${survivalTime.toFixed(1)}s`,
  ].join("\n");
}

export function loadGauntletBest(): GauntletBest {
  const raw = readObject(GAUNTLET_PB_STORAGE_ID);
  return {
    bestScore: finiteNumber(raw?.bestScore) ?? 0,
    bestSectors: finiteNumber(raw?.bestSectors) ?? 0,
    bestCircuitName: textValue(raw?.bestCircuitName) ?? "Monza Bottleneck",
    bestTime: finiteNumber(raw?.bestTime) ?? 0,
  };
}

export function saveGauntletBest(
  g: GauntletState,
  survivalTime: number
): { best: GauntletBest; isNewPb: boolean } {
  const cur = loadGauntletBest();
  const isNewPb = g.score > cur.bestScore;
  const next: GauntletBest = {
    bestScore: Math.max(cur.bestScore, g.score),
    bestSectors: Math.max(cur.bestSectors, g.sectorsCleared),
    bestCircuitName:
      g.sectorsCleared >= cur.bestSectors ? g.furthestCircuitName : cur.bestCircuitName,
    bestTime: Math.max(cur.bestTime, survivalTime),
  };
  writeObject(GAUNTLET_PB_STORAGE_ID, next);
  return { best: next, isNewPb };
}
