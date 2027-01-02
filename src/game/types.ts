import type { RouteLine } from "./waypoints.ts";
import type { DailyRoute } from "./dailyRules.ts";

export type TrackId =
  | "monza-t1"
  | "spa-la-source"
  | "monaco-sainte-devote"
  | "suzuka-esses"
  | "interlagos-senna-s"
  | "singapore-wet"
  | "baku-castle"
  | "silverstone-maggotts"
  | "red-bull-crest"
  | "cota-climb"
  | "yas-marina-hairpin"
  | "las-vegas-strip";

export type LaunchQuality = "perfect" | "normal" | "bog";

export type GameMode =
  | { kind: "daily"; dateStr: string; dayNumber: number; trackId: TrackId; seed: string; route: DailyRoute }
  | { kind: "practice"; trackId: TrackId; label: string; seed: string }
  | { kind: "free-practice"; trackId: TrackId; label: string; seed: string }
  | { kind: "gauntlet"; trackId: TrackId; seed: string }
  | { kind: "league"; chapter: number; trackId: TrackId; label: string; seed: string };

export type Archetype =
  | "early-braker"
  | "inside-divebomber"
  | "late-apex-weaver"
  | "spinout-hazard"
  | "clean-leader";

export interface InputState {
  left: boolean;
  right: boolean;
  brake: boolean;
  throttle?: boolean;
}

export interface TrackSample {
  s: number;
  x: number;
  y: number;
  heading: number;
  curvature: number;
  halfWidth: number;
}

export interface OilPatch {
  startS: number;
  endS: number;
  dCenter: number;
  halfWidth: number;
}

export interface RaceSector {
  name: string;
  startS: number;
  endS: number;
  apexS: number;
  targetV: number;
}

export interface TrackDef {
  id: TrackId;
  order: number;
  countryCode: string;
  name: string;
  subtitle: string;
  finishS: number;
  grip: number;
  isWet: boolean;
  streetWalls: boolean;
  wallName?: string;
  oilPatch?: OilPatch;
  hasChainReaction: boolean;
  parTimeMs: number;
  brakingZoneStartS: number;
  brakingZoneEndS: number;
  apexS: number;
  samples: TrackSample[];
  sampleStep: number;
  minS: number;
  sectors?: readonly RaceSector[];
}

export interface AiCarSpec {
  id: number; // 1..15 (#1 is leader, #15 is closest to player)
  archetype: Archetype;
  s0: number;
  baseSpeed: number;
  d0: number;
  dTarget: number;
  eventS: number;
  eventDuration: number;
  spinDir: -1 | 1;
  chainReaction?: { time: number; deflectD: number };
  corridor?: { side: -1 | 1; waypoints: RouteLine };
}

export interface AiCarState {
  id: number;
  archetype: Archetype;
  s: number;
  d: number;
  v: number;
  x: number;
  y: number;
  heading: number;
  yawOffset: number;
  isBraking: boolean;
  isSpinning: boolean;
  defending?: -1 | 1;
  reactionBrake?: boolean;
  traffic?: boolean;
}

export interface ChainReactionIncident {
  triggerTime: number;
  triggerS: number;
  culpritCarId: number;
  victimCarId: number;
  impactX: number;
  impactY: number;
  deflectionD: number;
  label: string;
}

export interface ChalkArrow {
  carId: number;
  archetype: Archetype;
  startS: number;
  endS: number;
  points: { x: number; y: number; s: number }[];
  label: string;
}

export interface NearMissEvent {
  tick: number;
  carId: number;
  streak: number;
  shaveMeters: number;
  x: number;
  y: number;
}

export interface PlayerState {
  s: number;
  d: number;
  v: number;
  vd: number;
  x: number;
  y: number;
  heading: number;
  isBraking: boolean;
  steerBufferDir: -1 | 0 | 1;
  steerBufferTimer: number;
  boostTimer: number;
  launchSurgeTimer: number;
  bogTimer: number;
}

export interface CameraState {
  x: number;
  y: number;
  zoom: number;
  shakeTimer: number;
  shakeIntensity: number;
}

export type RunStatus = "ready" | "running" | "crashed" | "finished";

export interface CrashInfo {
  time: number;
  s: number;
  position: number;
  message: string;
  culpritCarId: number | null;
  culpritArchetype: Archetype | "barrier" | "pace";
  x: number;
  y: number;
  heading: number;
}

export type RaceRules =
  | { runKind: "ranked"; gauntlet: null; arcade: null }
  | { runKind: "gauntlet"; gauntlet: GauntletState; arcade: null }
  | { runKind: "arcade"; gauntlet: null; arcade: import("./arcade.ts").ArcadeRun };

interface SimCore {
  mode: GameMode;
  track: TrackDef;
  launchQuality: LaunchQuality;
  status: RunStatus;
  time: number;
  tick: number;
  hitStopTimer: number;
  player: PlayerState;
  aiSpecs: AiCarSpec[];
  aiCars: AiCarState[];
  packMoves: import("./reactivePack.ts").PackMove[];
  chainReaction: ChainReactionIncident | null;
  chalkArrows: ChalkArrow[];
  position: number; // 1..16
  overtakeEvents: { tick: number; newPosition: number }[];
  nearMissCarIds: number[];
  nearMissCount: number;
  closestShaveMeters: number | null;
  closestShaveCarId: number | null;
  nearMissEvents: NearMissEvent[];
  camera: CameraState;
  crash: CrashInfo | null;
  pathHistory: { x: number; y: number; s: number }[];
  recentTrail: { x: number; y: number; heading: number }[];
  recordedInputs: number[];
  safeControlWaypoints: RouteLine;
}

export type SimState = SimCore & RaceRules;

export interface CrashScar {
  attemptNumber: number;
  x: number;
  y: number;
  heading: number;
  skidTrail: { x: number; y: number; heading: number }[];
  crashTick?: number;
}

export interface GhostFrame {
  x: number;
  y: number;
  heading: number;
  s: number;
  v: number;
  isBraking: boolean;
  boostActive: boolean;
}

export interface GhostReplay {
  label: string;
  kind: "attempt" | "challenger";
  attemptNumber?: number;
  finishTime?: number;
  crashScar?: CrashScar | null;
  frames: GhostFrame[];
}

export interface AttemptRecord {
  attemptNumber: number; // Unlimited in free practice
  won: boolean;
  position: number; // 1..16
  time: number; // seconds
  maxS: number;
  segmentsReached: number; // 0..6
  crashMessage: string | null;
  rleInputs?: string;
  launchQuality?: LaunchQuality;
  crashScar?: CrashScar | null;
  nearMissCount?: number;
  retriesLeft?: number;
  closestShaveMeters?: number | null;
  closestShaveCarId?: number | null;
}

export interface SessionState {
  modeKey: string;
  attempts: AttemptRecord[];
  unlockedChalkS: number;
  bestS: number;
  bestPath: { x: number; y: number; s: number }[];
  completed: boolean;
  won: boolean;
  pendingAttempt?: { attemptNumber: number; launchQuality: LaunchQuality };
}

export interface MedalProgress {
  bronze: boolean;
  silver: boolean;
  gold: boolean;
  bestTimeMs: number | null;
  bestAttempts: number | null;
}

export type ChampionshipProgress = Partial<Record<TrackId, MedalProgress>>;

export interface GauntletState {
  sector: number;
  sectorsCleared: number;
  lives: number;
  maxLives: number;
  invulnTimer: number;
  paceMultiplier: number;
  score: number;
  combo: number;
  maxCombo: number;
  totalOvertakes: number;
  cleanSectorStreak: number;
  tookDamageInSector: boolean;
  sectorStartTime: number;
  furthestCircuitName: string;
  bannerText: string | null;
  bannerTimer: number;
  repairEvents: number;
  damageEvents: number;
}

export interface GauntletBest {
  bestScore: number;
  bestSectors: number;
  bestCircuitName: string;
  bestTime: number;
}
