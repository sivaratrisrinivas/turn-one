export type Waypoint = { s: number; d: number; targetV: number };
export type RouteLine = readonly [Waypoint, ...Waypoint[]];

export function smoothstep(start: number, end: number, value: number): number {
  const t = Math.max(0, Math.min(1, (value - start) / (end - start)));
  return t * t * (3 - 2 * t);
}

// The player hints, ranked rivals and passing traffic use the same authored line.
export function waypointAt(line: RouteLine, s: number): Waypoint {
  let previous = line[0];
  if (s <= previous.s) return previous;
  for (let i = 1; i < line.length; i++) {
    const next = line[i];
    if (s <= next.s) {
      const u = smoothstep(previous.s, next.s, s);
      return {s, d: previous.d + (next.d - previous.d) * u, targetV: previous.targetV + (next.targetV - previous.targetV) * u};
    }
    previous = next;
  }
  return previous;
}
