import type { AttemptRecord, GameMode, SessionState } from "./types.ts";
import { getTrack } from "./tracks.ts";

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
  return lines.join("\n");
}

const STORAGE_PREFIX = "turn-one-session-v1:";

export function loadSession(mode: GameMode): SessionState {
  if (typeof window === "undefined") return createEmptySession(mode);
  try {
    const raw = window.localStorage.getItem(STORAGE_PREFIX + getModeKey(mode));
    if (!raw) return createEmptySession(mode);
    const parsed = JSON.parse(raw) as SessionState;
    if (!parsed || !Array.isArray(parsed.attempts)) return createEmptySession(mode);
    return parsed;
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
