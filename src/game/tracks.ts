import type { GameMode, OilPatch, RaceSector, TrackDef, TrackId, TrackSample } from "./types.ts";
import { hashString } from "./prng.ts";

const EPOCH_UTC = Date.UTC(2026, 11, 26); // 2026-12-26 = TURN ONE #1

function smoothBump(s: number, center: number, halfSpan: number): number {
  const x = (s - center) / halfSpan;
  if (x <= -1 || x >= 1) return 0;
  return 0.5 * (1 + Math.cos(Math.PI * x));
}

interface TrackBlueprint {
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
  curvatureFn: (s: number) => number;
  halfWidthFn: (s: number) => number;
  sectors?: readonly RaceSector[];
}

function buildTrack(bp: TrackBlueprint): TrackDef {
  const minS = -60;
  const maxS = bp.finishS + 140;
  const step = 0.5;
  const count = Math.ceil((maxS - minS) / step) + 1;
  const samples: TrackSample[] = [];

  const zeroIdx = Math.round((0 - minS) / step);
  const xs = new Float64Array(count);
  const ys = new Float64Array(count);
  const hs = new Float64Array(count);
  const ks = new Float64Array(count);
  const ws = new Float64Array(count);

  for (let i = 0; i < count; i++) {
    const s = minS + i * step;
    ks[i] = bp.curvatureFn(s);
    ws[i] = bp.halfWidthFn(s);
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
    id: bp.id,
    order: bp.order,
    countryCode: bp.countryCode,
    name: bp.name,
    subtitle: bp.subtitle,
    finishS: bp.finishS,
    grip: bp.grip,
    isWet: bp.isWet,
    streetWalls: bp.streetWalls,
    wallName: bp.wallName,
    oilPatch: bp.oilPatch,
    hasChainReaction: bp.hasChainReaction,
    parTimeMs: bp.parTimeMs,
    brakingZoneStartS: bp.brakingZoneStartS,
    brakingZoneEndS: bp.brakingZoneEndS,
    apexS: bp.apexS,
    samples,
    sampleStep: step,
    minS,
    sectors: bp.sectors,
  };
}

const BLUEPRINTS: TrackBlueprint[] = [
  {
    id: "monza-t1",
    order: 1,
    countryCode: "ITA",
    name: "Monza Bottleneck",
    subtitle: "Heavy braking straight into a tight right-left chicane",
    finishS: 470,
    grip: 1.0,
    isWet: false,
    streetWalls: false,
    hasChainReaction: true,
    parTimeMs: 7850,
    brakingZoneStartS: 155,
    brakingZoneEndS: 220,
    apexS: 245,
    curvatureFn: (s) => 0.0155 * smoothBump(s, 232, 54) - 0.0145 * smoothBump(s, 326, 56),
    halfWidthFn: (s) => 10.6 - 1.4 * smoothBump(s, 275, 90),
  },
  {
    id: "spa-la-source",
    order: 2,
    countryCode: "BEL",
    name: "Spa La Source",
    subtitle: "Wide braking funnel pinching into a tight late hairpin",
    finishS: 455,
    grip: 1.0,
    isWet: false,
    streetWalls: false,
    hasChainReaction: true,
    parTimeMs: 7750,
    brakingZoneStartS: 145,
    brakingZoneEndS: 210,
    apexS: 255,
    curvatureFn: (s) => 0.0185 * smoothBump(s, 255, 84),
    halfWidthFn: (s) => 10.4 + 1.8 * smoothBump(s, 175, 45) - 1.7 * smoothBump(s, 265, 65),
  },
  {
    id: "monaco-sainte-devote",
    order: 3,
    countryCode: "MCO",
    name: "Monaco Sainte Dévote",
    subtitle: "Zero-margin concrete street walls into a blind uphill right",
    finishS: 450,
    grip: 0.98,
    isWet: false,
    streetWalls: true,
    wallName: "Sainte Dévote street wall",
    hasChainReaction: false,
    parTimeMs: 7650,
    brakingZoneStartS: 140,
    brakingZoneEndS: 205,
    apexS: 235,
    curvatureFn: (s) => 0.0168 * smoothBump(s, 235, 58) - 0.006 * smoothBump(s, 330, 50),
    halfWidthFn: (s) => 9.6 - 0.9 * smoothBump(s, 240, 80),
  },
  {
    id: "suzuka-esses",
    order: 4,
    countryCode: "JPN",
    name: "Suzuka Esses",
    subtitle: "High-speed flowing left-right-left S-curve weave",
    finishS: 480,
    grip: 1.02,
    isWet: false,
    streetWalls: false,
    hasChainReaction: false,
    parTimeMs: 7900,
    brakingZoneStartS: 150,
    brakingZoneEndS: 200,
    apexS: 220,
    curvatureFn: (s) =>
      -0.011 * smoothBump(s, 195, 48) +
      0.0125 * smoothBump(s, 275, 48) -
      0.011 * smoothBump(s, 355, 48),
    halfWidthFn: (s) => 10.5 - 0.8 * smoothBump(s, 275, 110),
  },
  {
    id: "interlagos-senna-s",
    order: 5,
    countryCode: "BRA",
    name: "Interlagos Senna S",
    subtitle: "Downhill left-right-left braking plunge with mid-pack chaos",
    finishS: 465,
    grip: 0.98,
    isWet: false,
    streetWalls: false,
    hasChainReaction: true,
    parTimeMs: 7800,
    brakingZoneStartS: 145,
    brakingZoneEndS: 215,
    apexS: 235,
    curvatureFn: (s) =>
      -0.015 * smoothBump(s, 225, 52) +
      0.0145 * smoothBump(s, 315, 54) -
      0.008 * smoothBump(s, 395, 42),
    halfWidthFn: (s) => 10.6 - 1.2 * smoothBump(s, 265, 85),
  },
  {
    id: "singapore-wet",
    order: 6,
    countryCode: "SGP",
    name: "Singapore Wet Night",
    subtitle: "Wet tarmac sheen, longer braking, slick spinout arcs",
    finishS: 465,
    grip: 0.84,
    isWet: true,
    streetWalls: false,
    hasChainReaction: false,
    parTimeMs: 8050,
    brakingZoneStartS: 140,
    brakingZoneEndS: 215,
    apexS: 245,
    curvatureFn: (s) => -0.0135 * smoothBump(s, 225, 56) + 0.0152 * smoothBump(s, 325, 58),
    halfWidthFn: (s) => 10.8 - 1.2 * smoothBump(s, 275, 95),
  },
  {
    id: "baku-castle",
    order: 7,
    countryCode: "AZE",
    name: "Baku Castle Squeeze",
    subtitle: "Ultra-narrow concrete canyon squeezing into a sharp left-right",
    finishS: 460,
    grip: 0.97,
    isWet: false,
    streetWalls: true,
    wallName: "Baku Castle concrete wall",
    hasChainReaction: true,
    parTimeMs: 7750,
    brakingZoneStartS: 150,
    brakingZoneEndS: 220,
    apexS: 245,
    curvatureFn: (s) => -0.0155 * smoothBump(s, 240, 52) + 0.013 * smoothBump(s, 330, 50),
    halfWidthFn: (s) => 9.8 - 1.3 * smoothBump(s, 250, 75),
  },
  {
    id: "silverstone-maggotts",
    order: 8,
    countryCode: "GBR",
    name: "Silverstone Maggotts",
    subtitle: "Blistering high-speed sweeping double apex at full commit",
    finishS: 490,
    grip: 1.03,
    isWet: false,
    streetWalls: false,
    hasChainReaction: false,
    parTimeMs: 8000,
    brakingZoneStartS: 170,
    brakingZoneEndS: 225,
    apexS: 255,
    curvatureFn: (s) => -0.0115 * smoothBump(s, 235, 62) + 0.013 * smoothBump(s, 335, 62),
    halfWidthFn: (s) => 11.0 - 0.9 * smoothBump(s, 285, 100),
  },
  {
    id: "red-bull-crest",
    order: 9,
    countryCode: "AUT",
    name: "Red Bull Ring Crest",
    subtitle: "Uphill braking compression with an outside oil patch at the exit",
    finishS: 465,
    grip: 0.99,
    isWet: false,
    streetWalls: false,
    oilPatch: { startS: 265, endS: 335, dCenter: -4.2, halfWidth: 3.1 },
    hasChainReaction: false,
    parTimeMs: 7800,
    brakingZoneStartS: 155,
    brakingZoneEndS: 225,
    apexS: 250,
    curvatureFn: (s) => 0.0165 * smoothBump(s, 250, 62),
    halfWidthFn: (s) => 10.7 - 1.1 * smoothBump(s, 255, 80),
  },
  {
    id: "cota-climb",
    order: 10,
    countryCode: "USA",
    name: "COTA Blind Climb",
    subtitle: "Wide entry funnel narrowing sharply into a blind uphill left apex",
    finishS: 465,
    grip: 0.99,
    isWet: false,
    streetWalls: false,
    hasChainReaction: true,
    parTimeMs: 7850,
    brakingZoneStartS: 150,
    brakingZoneEndS: 215,
    apexS: 248,
    curvatureFn: (s) => -0.018 * smoothBump(s, 252, 76),
    halfWidthFn: (s) => 10.5 + 2.0 * smoothBump(s, 175, 48) - 1.8 * smoothBump(s, 265, 65),
  },
  {
    id: "yas-marina-hairpin",
    order: 11,
    countryCode: "ARE",
    name: "Yas Marina Hairpin",
    subtitle: "Heavy late-braking night hairpin under stadium floodlights",
    finishS: 460,
    grip: 1.0,
    isWet: false,
    streetWalls: false,
    oilPatch: { startS: 290, endS: 350, dCenter: 4.0, halfWidth: 2.8 },
    hasChainReaction: false,
    parTimeMs: 7800,
    brakingZoneStartS: 150,
    brakingZoneEndS: 220,
    apexS: 255,
    curvatureFn: (s) => -0.0175 * smoothBump(s, 255, 80) + 0.008 * smoothBump(s, 360, 48),
    halfWidthFn: (s) => 10.6 - 1.3 * smoothBump(s, 260, 80),
  },
  {
    id: "las-vegas-strip",
    order: 12,
    countryCode: "USA",
    name: "Las Vegas Strip",
    subtitle: "260+ km/h neon straight into a late 90° street-wall chicane",
    finishS: 485,
    grip: 0.96,
    isWet: false,
    streetWalls: true,
    wallName: "Las Vegas Strip street wall",
    hasChainReaction: true,
    parTimeMs: 8000,
    brakingZoneStartS: 195,
    brakingZoneEndS: 260,
    apexS: 285,
    curvatureFn: (s) => -0.0165 * smoothBump(s, 285, 50) + 0.0155 * smoothBump(s, 365, 52),
    halfWidthFn: (s) => 10.2 - 1.1 * smoothBump(s, 315, 75),
  },
];

const TRACK_CACHE: Record<TrackId, TrackDef> = Object.fromEntries(
  BLUEPRINTS.map((bp) => [bp.id, buildTrack(bp)])
) as Record<TrackId, TrackDef>;

export const CHAMPIONSHIP_TRACK_IDS: TrackId[] = BLUEPRINTS.map((b) => b.id);

// Alias for legacy callers
export const PRACTICE_TRACK_IDS: TrackId[] = CHAMPIONSHIP_TRACK_IDS;

const LEGACY_TRACK_MAP: Record<string, TrackId> = {
  "hairpin-squeeze": "spa-la-source",
  "rainy-chicane": "singapore-wet",
};

export function normalizeTrackId(id: string): TrackId {
  if (id in TRACK_CACHE) return id as TrackId;
  if (id in LEGACY_TRACK_MAP) return LEGACY_TRACK_MAP[id];
  return "monza-t1";
}

export function getTrack(id: TrackId | string): TrackDef {
  return TRACK_CACHE[normalizeTrackId(id)];
}

// A daily circuit keeps the original corner, then adds two continuous, differently
// shaped challenges. It is a different ruleset, not a mutation of legacy ghost tracks.
const extendedCache = new Map<TrackId, TrackDef>();
function buildExtendedTrack(trackId: TrackId): TrackDef {
  const cached = extendedCache.get(trackId);
  if (cached) return cached;
  const bp = BLUEPRINTS.find(b => b.id === trackId);
  if (!bp) throw new Error("Unknown daily circuit");
  const first = bp.finishS;
  const second = first + 450;
  const finish = second + 460;
  // Counter the initial turn direction; avoid curling back over the first section.
  const initialDirection = Math.sign(bp.curvatureFn(bp.apexS)) || 1;
  const secondApex = first + 155;
  const thirdApex = second + 178;
  const sectors: RaceSector[] = [
    { name: "Opening corner", startS: 0, endS: first, apexS: bp.apexS, targetV: bp.isWet ? 49 : 53 },
    { name: "Fast chicane", startS: first, endS: second, apexS: secondApex, targetV: bp.isWet ? 53 : 57 },
    { name: "Final overtaking corner", startS: second, endS: finish, apexS: thirdApex, targetV: bp.isWet ? 51 : 55 },
  ];
  const t = buildTrack({
    ...bp,
    name: bp.name + " · Three Turns",
    subtitle: "Opening corner → fast chicane → final overtaking corner",
    finishS: finish,
    parTimeMs: Math.round(finish / 62 * 1000),
    sectors,
    curvatureFn: s => s <= first ? bp.curvatureFn(s) :
      s <= second ? initialDirection * (-.0105 * smoothBump(s, secondApex, 68) + .0105 * smoothBump(s, secondApex + 135, 62)) :
      -initialDirection * .014 * smoothBump(s, thirdApex, 79),
    halfWidthFn: s => {
      if (s <= first) return bp.halfWidthFn(s);
      const transition = Math.min(1, (s-first)/42);
      const width = s <= second ? 11.2 - 1.15*smoothBump(s,secondApex+48,120) : 11.2 + .6*smoothBump(s,thirdApex,105);
      return bp.halfWidthFn(first)*(1-transition) + width*transition;
    },
  });
  extendedCache.set(trackId,t);
  return t;
}

// The full-length daily retains the opening corner and adds nine connected
// sections. Alternating S bends continue along the post-opening heading.
const enduranceCache=new Map<TrackId,TrackDef>();
function buildEnduranceTrack(trackId:TrackId):TrackDef {
  const cached=enduranceCache.get(trackId);if(cached)return cached;
  const bp=BLUEPRINTS.find(b=>b.id===trackId)!;
  const first=bp.finishS;
  const sections=Array.from({length:9},(_,i)=>{
    const startS=first+i*440,apexS=startS+145+(i%3)*15;
    return {name:i===8?"Finish sprint":i%3===0?"Sweeping bend":i%3===1?"Fast chicane":"Overtaking bend",
      startS,endS:startS+440,apexS,targetV:bp.isWet?49+(i%3)*2:53+(i%3)*2};
  });
  const sectors:RaceSector[]=[{name:"Opening corner",startS:0,endS:first,apexS:bp.apexS,targetV:bp.isWet?49:53},...sections];
  const finish=sections.at(-1)!.endS;
  const initial=Math.sign(bp.curvatureFn(bp.apexS))||1;
  const t=buildTrack({...bp,
    name:bp.name+" · Grand Race",subtitle:"Ten linked turns · fight through the pack to the finish",
    finishS:finish,parTimeMs:Math.round(finish/62*1000),sectors,
    curvatureFn:s=>{
      if(s<=first)return bp.curvatureFn(s);
      const i=Math.floor((s-first)/440),sector=sections[i];
      if(!sector)return 0;
      const dir=initial*(i%2===0?-1:1);
      const span=[78,48,65][i%3],amp=[.0088,.014,.011][i%3];
      return dir*amp*(smoothBump(s,sector.apexS,span)-smoothBump(s,sector.apexS+2*span+6,span));
    },
    halfWidthFn:s=>{
      if(s<=first)return bp.halfWidthFn(s);
      const i=Math.floor((s-first)/440),sector=sections[i];
      const transition=Math.min(1,(s-first)/42);
      const width=sector?11.4-1.1*smoothBump(s,sector.apexS+50,115):11.4;
      return bp.halfWidthFn(first)*(1-transition)+width*transition;
    }
  });
  enduranceCache.set(trackId,t);return t;
}

export function getModeTrack(mode: GameMode): TrackDef {
  if(mode.kind==="daily"&&(mode.route==="endurance"||mode.route==="arcade"))return buildEnduranceTrack(mode.trackId);
  return (mode.kind === "daily" && mode.route !== "classic") || (mode.kind === "league" && mode.chapter===4)
    ? buildExtendedTrack(mode.trackId)
    : getTrack(mode.trackId);
}

export function getTurnIndex(track: TrackDef, s: number): number {
  const sectors=track.sectors;
  if (!sectors) return 1;
  return sectors.findIndex(sector=>s<sector.endS)+1 || sectors.length;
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

export function getDailyMode(dateStr: string, route: "classic" | "three-turn" | "reactive" | "endurance" | "arcade" = "arcade"): GameMode {
  const [y, m, d] = dateStr.split("-").map(Number);
  const utc = Date.UTC(y, (m || 1) - 1, d || 1);
  const dayNumber = Math.max(1, Math.floor((utc - EPOCH_UTC) / 86400000) + 1);
  const trackIdx = hashString(`turn-one-track-${dateStr}`) % CHAMPIONSHIP_TRACK_IDS.length;
  const trackId = CHAMPIONSHIP_TRACK_IDS[trackIdx];
  return {
    kind: "daily",
    dateStr,
    dayNumber,
    trackId,
    seed: route === "classic" ? `daily-${dateStr}` : (route==="endurance"||route==="arcade") ? `daily-${dateStr}-endurance-v1` : `daily-${dateStr}-three-turn-v1`,
    route,
  };
}

export function getPracticeMode(trackId: TrackId | string): GameMode {
  const normalized = normalizeTrackId(trackId);
  const track = getTrack(normalized);
  return {
    kind: "practice",
    trackId: normalized,
    label: track.name,
    seed: `practice-${normalized}-v1`,
  };
}

export function getFreePracticeMode(trackId: TrackId | string = "monza-t1"): GameMode {
  const normalized = normalizeTrackId(trackId);
  return { kind: "free-practice", trackId: normalized, label: getTrack(normalized).name, seed: `practice-${normalized}-v1` };
}

export function getGauntletMode(seed: string = "gauntlet-v1"): GameMode {
  return {
    kind: "gauntlet",
    trackId: "monza-t1",
    seed,
  };
}
