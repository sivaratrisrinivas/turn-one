import type {
  AttemptRecord,
  ChampionshipProgress,
  GameMode,
  MedalProgress,
  SessionState,
  TrackId,
} from "./types.ts";
import { CHAMPIONSHIP_TRACK_IDS, getTrack } from "./tracks.ts";

export function getModeKey(mode: GameMode): string {
  return mode.kind === "daily" ? `daily:${mode.dateStr}` : `practice:${mode.trackId}`;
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
    return `${attempt.attemptNumber}: 🟩🟩🟩🟩🟩🏁 P1 · ${attempt.time.toFixed(2)}s`;
  }
  const greenCount = Math.max(0, Math.min(5, attempt.segmentsReached));
  const blacks = Math.max(0, 5 - greenCount);
  const bar = "🟩".repeat(greenCount) + "💥" + "⬛".repeat(blacks);
  return `${attempt.attemptNumber}: ${bar} P${attempt.position} (${attempt.time.toFixed(1)}s)`;
}

export function formatShareCard(mode: GameMode, session: SessionState): string {
  const track = getTrack(mode.trackId);
  const headerTitle =
    mode.kind === "daily"
      ? `TURN ONE #${mode.dayNumber} · ${track.name}`
      : `TURN ONE · ${track.name} (Practice)`;
  const score = session.won ? `${session.attempts.length}/6 🏁` : `X/6 💥`;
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
  let total = 0;
  for (const id of CHAMPIONSHIP_TRACK_IDS) {
    const m = progress[id];
    if (!m) continue;
    if (m.bronze) total += 1;
    if (m.silver) total += 1;
    if (m.gold) total += 1;
  }
  return total;
}

export function createEmptyChampionship(): ChampionshipProgress {
  const out = {} as ChampionshipProgress;
  for (const id of CHAMPIONSHIP_TRACK_IDS) {
    out[id] = {
      bronze: false,
      silver: false,
      gold: false,
      bestTimeMs: null,
      bestAttempts: null,
    };
  }
  return out;
}

const STORAGE_PREFIX = "turn-one-session-v1:";
const CHAMPIONSHIP_STORAGE_ID = "turn-one-championship-v3";

export function loadSession(mode: GameMode): SessionState {
  if (typeof window === "undefined") return createEmptySession(mode);
  try {
    const raw = window.localStorage.getItem(STORAGE_PREFIX + getModeKey(mode));
    if (!raw) return createEmptySession(mode);
    const parsed = JSON.parse(raw) as Partial<SessionState>;
    if (!parsed || !Array.isArray(parsed.attempts)) return createEmptySession(mode);
    return {
      modeKey: parsed.modeKey ?? getModeKey(mode),
      attempts: parsed.attempts.map((a) => ({
        ...a,
        rleInputs: typeof a.rleInputs === "string" ? a.rleInputs : undefined,
        launchQuality: a.launchQuality ?? "normal",
        crashScar: a.crashScar ?? null,
        nearMissCount: typeof a.nearMissCount === "number" ? a.nearMissCount : 0,
        closestShaveMeters:
          typeof a.closestShaveMeters === "number" ? a.closestShaveMeters : null,
        closestShaveCarId:
          typeof a.closestShaveCarId === "number" ? a.closestShaveCarId : null,
      })),
      unlockedChalkS: typeof parsed.unlockedChalkS === "number" ? parsed.unlockedChalkS : 0,
      bestS: typeof parsed.bestS === "number" ? parsed.bestS : 0,
      bestPath: Array.isArray(parsed.bestPath) ? parsed.bestPath : [],
      completed: Boolean(parsed.completed),
      won: Boolean(parsed.won),
    };
  } catch {
    return createEmptySession(mode);
  }
}

export function saveSession(mode: GameMode, session: SessionState): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_PREFIX + getModeKey(mode), JSON.stringify(session));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadChampionshipProgress(): ChampionshipProgress {
  const base = createEmptyChampionship();
  if (typeof window === "undefined") return base;
  try {
    const raw = window.localStorage.getItem(CHAMPIONSHIP_STORAGE_ID);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<Record<TrackId, Partial<MedalProgress>>>;
      for (const id of CHAMPIONSHIP_TRACK_IDS) {
        const cur = parsed[id];
        if (cur) {
          base[id] = {
            bronze: Boolean(cur.bronze),
            silver: Boolean(cur.silver),
            gold: Boolean(cur.gold),
            bestTimeMs: typeof cur.bestTimeMs === "number" ? cur.bestTimeMs : null,
            bestAttempts: typeof cur.bestAttempts === "number" ? cur.bestAttempts : null,
          };
        }
      }
    }
  } catch {
    // Ignore corrupt championship cache
  }
  return base;
}

export function recordChampionshipWin(
  trackId: TrackId,
  attemptNumber: number,
  finishTimeSeconds: number,
  nearMissCount: number
): ChampionshipProgress {
  const prog = loadChampionshipProgress();
  const cur = prog[trackId] ?? {
    bronze: false,
    silver: false,
    gold: false,
    bestTimeMs: null,
    bestAttempts: null,
  };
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

  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(CHAMPIONSHIP_STORAGE_ID, JSON.stringify(prog));
    } catch {
      // Ignore quota errors
    }
  }
  return prog;
}
