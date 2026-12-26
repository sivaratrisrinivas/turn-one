export type TrackId = "monza-t1" | "hairpin-squeeze" | "rainy-chicane";

export type GameMode =
  | { kind: "daily"; dateStr: string; dayNumber: number; trackId: TrackId; seed: string }
  | { kind: "practice"; trackId: TrackId; label: string; seed: string };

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

export interface TrackDef {
  id: TrackId;
  name: string;
  subtitle: string;
  finishS: number;
  grip: number;
  isWet: boolean;
  brakingZoneStartS: number;
  brakingZoneEndS: number;
  apexS: number;
  samples: TrackSample[];
  sampleStep: number;
  minS: number;
}

export interface AiCarSpec {
  id: number; // 1..15 (#1 is leader, #15 is closest to player)
  archetype: Archetype;
  color: string;
  accent: string;
  s0: number;
  baseSpeed: number;
  d0: number;
  dTarget: number;
  eventS: number; // longitudinal s where signature maneuver happens
  eventDuration: number; // seconds
  spinDir: -1 | 1;
}

export interface AiCarState {
  id: number;
  archetype: Archetype;
  color: string;
  accent: string;
  s: number;
  d: number;
  v: number;
  x: number;
  y: number;
  heading: number;
  yawOffset: number;
  isBraking: boolean;
  isSpinning: boolean;
  maneuverActive: boolean;
}

export interface ChalkArrow {
  carId: number;
  archetype: Archetype;
  startS: number;
  endS: number;
  points: { x: number; y: number; s: number }[];
  label: string;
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
}

export interface SimState {
  mode: GameMode;
  track: TrackDef;
  status: RunStatus;
  time: number;
  tick: number;
  hitStopTimer: number;
  player: PlayerState;
  aiSpecs: AiCarSpec[];
  aiCars: AiCarState[];
  chalkArrows: ChalkArrow[];
  position: number; // 1..16
  lastPosition: number;
  overtakeEvents: { tick: number; newPosition: number }[];
  camera: CameraState;
  crash: CrashInfo | null;
  pathHistory: { x: number; y: number; s: number }[];
  safeControlWaypoints: { s: number; d: number; targetV: number }[];
}

export interface AttemptRecord {
  attemptNumber: number; // 1..6
  won: boolean;
  position: number; // 1..16
  time: number; // seconds
  maxS: number;
  segmentsReached: number; // 0..6
  crashMessage: string | null;
}

export interface SessionState {
  modeKey: string;
  attempts: AttemptRecord[];
  unlockedChalkS: number;
  bestS: number;
  bestPath: { x: number; y: number; s: number }[];
  completed: boolean;
  won: boolean;
}
