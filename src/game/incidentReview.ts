import type { CrashInfo, SimState } from "./types.ts";

const MAX_FRAMES = 25; // 0.8 seconds at 30 sampled frames per second.
export interface IncidentReview {
  frames: SimState[];
  impact: CrashInfo;
  elapsed: number;
}

// Presentation-only. Never writes to the active simulation or advances its clock.
// The engine replaces AI car objects each tick, so copy the array and stateful fields.
export function rememberReviewFrame(frames: SimState[], sim: SimState): void {
  if (sim.status === "running" && sim.tick % 2 !== 0) return;
  frames.push({
    ...sim,
    player: { ...sim.player },
    camera: { ...sim.camera, shakeTimer: 0, shakeIntensity: 0 },
    aiCars: [...sim.aiCars],
    nearMissEvents: [...sim.nearMissEvents],
    hitStopTimer: 0,
  });
  if (frames.length > MAX_FRAMES) frames.shift();
}

export function createIncidentReview(frames: SimState[], sim: SimState): IncidentReview | null {
  if (!sim.crash || sim.crash.culpritArchetype === "pace" || frames.length < 2) return null;
  return { frames: [...frames], impact: sim.crash, elapsed: 0 };
}

export function reviewDuration(review: IncidentReview): number {
  // Half-speed, plus a short final freeze. Cap the automatic pause.
  return Math.min(1.85, (review.frames.length - 1) / 15 + 0.24);
}

export function reviewFrame(review: IncidentReview): SimState {
  const index = Math.min(review.frames.length - 1, Math.floor(review.elapsed * 15));
  return review.frames[index];
}

export function incidentLesson(crash: CrashInfo | null): string {
  if (crash?.message.includes(" defended the ")) return "The rival committed to your approach. Fake one side, then take the open line.";
  if (crash?.message.includes("braked as the pack shifted")) return "A nearby rival moved into its path. Watch the brake lights and leave space.";
  switch (crash?.culpritArchetype) {
    case "barrier": return "You hit the track edge. Use shorter steering taps and brake before tight turns.";
    case "early-braker": return "The car ahead slowed. Leave more space before passing.";
    case "inside-divebomber": return "A car moved across your lane. Wait for the gap to open.";
    case "late-apex-weaver": return "A car changed its line on exit. Watch where it moves.";
    case "spinout-hazard": return "A car spun. Give it a wider berth.";
    case "clean-leader": return "You made contact with another car. Pass with more space.";
    case "pace": return "You crossed the finish, but not first. Try to carry more speed through the turns.";
    default: return "The road remembers this run. Look for the new clues on your next try.";
  }
}
