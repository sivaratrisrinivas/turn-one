import type { GameMode, TrackDef, TrackId, TrackSample } from "./types.ts";
import { hashString } from "./prng.ts";

const EPOCH_UTC = Date.UTC(2026, 11, 26); // 2026-12-26 = TURN ONE #1

function smoothBump(s: number, center: number, halfSpan: number): number {
  const x = (s - center) / halfSpan;
  if (x <= -1 || x >= 1) return 0;
  return 0.5 * (1 + Math.cos(Math.PI * x));
}

function buildTrack(
  id: TrackId,
  name: string,
  subtitle: string,
  finishS: number,
  grip: number,
  isWet: boolean,
  brakingZoneStartS: number,
  brakingZoneEndS: number,
  apexS: number,
  curvatureFn: (s: number) => number,
  halfWidthFn: (s: number) => number
): TrackDef {
  const minS = -60;
  const maxS = finishS + 140;
  const step = 0.5;
  const count = Math.ceil((maxS - minS) / step) + 1;
  const samples: TrackSample[] = [];

  // Integrate forward from s = 0, then backward from s = 0 so s = 0 is always (0, 0, -PI/2)
  const zeroIdx = Math.round((0 - minS) / step);
  const xs = new Float64Array(count);
  const ys = new Float64Array(count);
  const hs = new Float64Array(count);
  const ks = new Float64Array(count);
  const ws = new Float64Array(count);

  for (let i = 0; i < count; i++) {
    const s = minS + i * step;
    ks[i] = curvatureFn(s);
    ws[i] = halfWidthFn(s);
  }

  xs[zeroIdx] = 0;
  ys[zeroIdx] = 0;
  hs[zeroIdx] = -Math.PI / 2;

  for (let i = zeroIdx + 1; i < count; i++) {
    const kMid = 0.5 * (ks[i - 1] + ks[i]);
    const hPrev = hs[i - 1];
    const hMid = hPrev + 0.5 * kMid * step;
    xs[i] = xs[i - 1] + Math.cos(hMid) * step;
    ys[i] = ys[i - 1] + Math.sin(hMid) * step;
    hs[i] = hPrev + kMid * step;
  }

  for (let i = zeroIdx - 1; i >= 0; i--) {
    const kMid = 0.5 * (ks[i] + ks[i + 1]);
    const hNext = hs[i + 1];
    const hMid = hNext - 0.5 * kMid * step;
    xs[i] = xs[i + 1] - Math.cos(hMid) * step;
    ys[i] = ys[i + 1] - Math.sin(hMid) * step;
    hs[i] = hNext - kMid * step;
  }

  for (let i = 0; i < count; i++) {
    samples.push({
      s: minS + i * step,
      x: xs[i],
      y: ys[i],
      heading: hs[i],
      curvature: ks[i],
      halfWidth: ws[i],
    });
  }

  return {
    id,
    name,
    subtitle,
    finishS,
    grip,
    isWet,
    brakingZoneStartS,
    brakingZoneEndS,
    apexS,
    samples,
    sampleStep: step,
    minS,
  };
}

const TRACK_CACHE: Record<TrackId, TrackDef> = {
  "monza-t1": buildTrack(
    "monza-t1",
    "Monza T1",
    "Fast straight into a tight right-left chicane",
    470,
    1.0,
    false,
    155,
    220,
    245,
    (s) =>
      0.0155 * smoothBump(s, 232, 54) -
      0.0145 * smoothBump(s, 326, 56),
    (s) => 10.6 - 1.4 * smoothBump(s, 275, 90)
  ),
  "hairpin-squeeze": buildTrack(
    "hairpin-squeeze",
    "Hairpin Squeeze",
    "Wide braking funnel pinching into a sharp hairpin",
    455,
    1.0,
    false,
    145,
    210,
    255,
    (s) => 0.0185 * smoothBump(s, 255, 84),
    (s) => 10.4 + 1.8 * smoothBump(s, 175, 45) - 1.7 * smoothBump(s, 265, 65)
  ),
  "rainy-chicane": buildTrack(
    "rainy-chicane",
    "Rainy Chicane",
    "Wet tarmac, longer braking, slick spinout arcs",
    465,
    0.84,
    true,
    140,
    215,
    245,
    (s) =>
      -0.0135 * smoothBump(s, 225, 56) +
      0.0152 * smoothBump(s, 325, 58),
    (s) => 10.8 - 1.2 * smoothBump(s, 275, 95)
  ),
};

export const PRACTICE_TRACK_IDS: TrackId[] = [
  "monza-t1",
  "hairpin-squeeze",
  "rainy-chicane",
];

export function getTrack(id: TrackId): TrackDef {
  return TRACK_CACHE[id];
}

export function sampleTrack(track: TrackDef, s: number): TrackSample {
  const f = (s - track.minS) / track.sampleStep;
  const maxIdx = track.samples.length - 1;
  if (f <= 0) return track.samples[0];
  if (f >= maxIdx) return track.samples[maxIdx];
  const i0 = Math.floor(f);
  const t = f - i0;
  const a = track.samples[i0];
  const b = track.samples[i0 + 1];
  return {
    s,
    x: a.x + (b.x - a.x) * t,
    y: a.y + (b.y - a.y) * t,
    heading: a.heading + (b.heading - a.heading) * t,
    curvature: a.curvature + (b.curvature - a.curvature) * t,
    halfWidth: a.halfWidth + (b.halfWidth - a.halfWidth) * t,
  };
}

export function trackToWorld(
  track: TrackDef,
  s: number,
  d: number
): { x: number; y: number; heading: number; curvature: number; halfWidth: number } {
  const pt = sampleTrack(track, s);
  const nx = -Math.sin(pt.heading);
  const ny = Math.cos(pt.heading);
  return {
    x: pt.x + nx * d,
    y: pt.y + ny * d,
    heading: pt.heading,
    curvature: pt.curvature,
    halfWidth: pt.halfWidth,
  };
}

export function getTodayDateStr(now: Date = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function getDailyMode(dateStr: string): GameMode {
  const [y, m, d] = dateStr.split("-").map(Number);
  const utc = Date.UTC(y, (m || 1) - 1, d || 1);
  const dayNumber = Math.max(1, Math.floor((utc - EPOCH_UTC) / 86400000) + 1);
  const trackIdx = hashString(`turn-one-track-${dateStr}`) % PRACTICE_TRACK_IDS.length;
  const trackId = PRACTICE_TRACK_IDS[trackIdx];
  return {
    kind: "daily",
    dateStr,
    dayNumber,
    trackId,
    seed: `daily-${dateStr}`,
  };
}

export function getPracticeMode(trackId: TrackId): GameMode {
  const track = getTrack(trackId);
  return {
    kind: "practice",
    trackId,
    label: track.name,
    seed: `practice-${trackId}-v1`,
  };
}
