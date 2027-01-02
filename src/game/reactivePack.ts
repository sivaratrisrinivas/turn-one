import { sampleTrack, trackToWorld } from "./tracks.ts";
import type { AiCarState, PlayerState, TrackDef } from "./types.ts";

export interface PackMove {
  defenderId: number;
  startTick: number;
  shift: number;
  followerId?: number;
  brakeTick?: number;
}

const TELL_TICKS = 12; // 200ms of warning before a deliberate move.
const SHIFT_TICKS = 30;
const HOLD_TICKS = 72;
const RETURN_TICKS = 42;
const BRAKE_TICKS = 48;

function smooth(x: number): number {
  const t = Math.max(0, Math.min(1, x));
  return t * t * (3 - 2 * t);
}

function lateralShift(move: PackMove, tick: number, tellTicks:number): number {
  const age = tick - move.startTick;
  return move.shift * smooth((age - tellTicks) / SHIFT_TICKS) *
    (1 - smooth((age - tellTicks - SHIFT_TICKS - HOLD_TICKS) / RETURN_TICKS));
}

/** The pack reacts to the physical approach; no access to raw controls or future inputs. */
export function reactToApproach(track: TrackDef, player: PlayerState, cars: AiCarState[], tick: number, moves: PackMove[],tellTicks=TELL_TICKS, allowNewMove=true): void {
  const endTicks=tellTicks+SHIFT_TICKS+HOLD_TICKS+RETURN_TICKS;
  const active = moves.find(m => tick - m.startTick < endTicks);
  if (!active && allowNewMove) {
    // Only one moving defender at a time. Commit to a side; no chasing the player.
    let candidate: AiCarState | undefined;
    for (const car of cars) {
      const gap = car.s - player.s;
      const sideGap = player.d - car.d;
      if (gap < 23 || gap > 39 || player.v - car.v < 7 || Math.abs(sideGap) < 1.5 ||
          Math.abs(sideGap) > 5.5 || Math.abs(player.vd) < 3 ||
          Math.sign(player.vd) !== Math.sign(sideGap) || car.isSpinning ||
          moves.some(m => m.defenderId === car.id)) continue;
      const width = sampleTrack(track, car.s).halfWidth - 1.35;
      const dir = Math.sign(sideGap);
      if (width - dir * car.d < 1.65) continue;
      if (!candidate || car.s < candidate.s) candidate = car;
    }
    if (candidate) {
      moves.push({ defenderId: candidate.id, startTick: tick, shift: Math.sign(player.d - candidate.d) * 1.65 });
    }
  }

  // First apply the lateral deflection to the actual car used by rendering and collision.
  for (const move of moves) {
    const age = tick - move.startTick;
    const car = cars.find(c => c.id === move.defenderId);
    if (!car || age >= endTicks) continue;
    const width = sampleTrack(track, car.s).halfWidth - 1.35;
    const shift = lateralShift(move, tick,tellTicks);
    car.d = Math.max(-width, Math.min(width, car.d + shift));
    const pt = trackToWorld(track, car.s, car.d);
    car.x = pt.x; car.y = pt.y;
    car.heading = pt.heading + car.yawOffset + Math.atan2((shift - lateralShift(move, tick - 1,tellTicks)) * 60, car.v);
    car.defending = age < tellTicks + SHIFT_TICKS + HOLD_TICKS ? (move.shift < 0 ? -1 : 1) : undefined;
    // An actual adjacent follower brakes when the defender enters its path.
    if (age >= tellTicks && move.followerId === undefined) {
      const follower = cars.filter(c => c.id !== car.id && car.s - c.s >= 5 && car.s - c.s <= 19 &&
        Math.abs(car.d - c.d) < 2.6 && Math.abs(car.d - shift - c.d) >= 2.6 &&
        !moves.some(m => m.followerId === c.id)).sort((a,b) => b.s - a.s)[0];
      if (follower) { move.followerId = follower.id; move.brakeTick = tick; }
    }
  }

  // Brake wave: a bounded 0.8-second speed dip, with the lost distance retained.
  // The derivative of the distance curve is the actual speed reduction.
  for (const move of moves) {
    if (move.followerId === undefined || move.brakeTick === undefined) continue;
    const car = cars.find(c => c.id === move.followerId);
    if (!car) continue;
    const u = Math.max(0, Math.min(1, (tick - move.brakeTick) / BRAKE_TICKS));
    car.s -= 3.2 * smooth(u);
    car.v -= 3.2 * 6 * u * (1 - u) * 60 / BRAKE_TICKS;
    const pt = trackToWorld(track, car.s, car.d);
    car.x = pt.x; car.y = pt.y; car.heading = pt.heading + car.yawOffset;
    if (u < 1) { car.isBraking = true; car.reactionBrake = true; }
  }
}
