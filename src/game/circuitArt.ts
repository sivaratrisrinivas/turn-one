import type { TrackDef, TrackSample } from "./types.ts";
import { trackToWorld } from "./tracks.ts";

export type VisualQuality = "low" | "balanced" | "high";
export interface RenderOptions {
  quality: VisualQuality;
  reducedMotion: boolean;
}
export const DEFAULT_RENDER_OPTIONS: RenderOptions = {
  quality: "high",
  reducedMotion: false,
};
export const QUALITY_DPR: Record<VisualQuality, number> = {
  low: 1,
  balanced: 1.5,
  high: 2,
};

type Point = { x: number; y: number };
interface Atlas {
  canvas: HTMLCanvasElement;
  track: TrackDef;
  quality: VisualQuality;
  x: number;
  y: number;
  w: number;
  h: number;
  edge: Path2D;
}
const atlasCache = new WeakMap<CanvasRenderingContext2D, Atlas>();

// Fixed screen-independent seed: all textures and track furniture stay attached to the world.
function noise(n: number): number {
  let h = Math.imul(n ^ 0x9e3779b9, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function offset(s: TrackSample, d: number): Point {
  return { x: s.x - Math.sin(s.heading) * d, y: s.y + Math.cos(s.heading) * d };
}

// A closed ribbon follows both exact road edges in reverse sample order.
function ribbon(samples: TrackSample[], extra: number): Path2D {
  const p = new Path2D();
  samples.forEach((s, i) => {
    const q = offset(s, -(s.halfWidth + extra));
    if (i === 0) p.moveTo(q.x, q.y);
    else p.lineTo(q.x, q.y);
  });
  for (let i = samples.length - 1; i >= 0; i--) {
    const s = samples[i];
    const q = offset(s, s.halfWidth + extra);
    p.lineTo(q.x, q.y);
  }
  p.closePath();
  return p;
}

function terrainPattern(
  ctx: CanvasRenderingContext2D,
  road: boolean,
  wet: boolean,
): CanvasPattern | null {
  const tex = document.createElement("canvas");
  tex.width = 128;
  tex.height = 128;
  const c = tex.getContext("2d");
  if (!c) return null;
  c.fillStyle = road
    ? wet
      ? "#293641"
      : "#292f35"
    : wet
      ? "#142128"
      : "#16241f";
  c.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 1800; i++) {
    const v = noise(i * 3);
    c.fillStyle =
      v > 0.5
        ? `rgba(200,220,225,${(v - 0.5) * 0.19})`
        : `rgba(0,4,8,${(0.5 - v) * 0.34})`;
    const size = road ? 1.3 : 2.1;
    c.fillRect(
      noise(i * 3 + 1) * 128,
      noise(i * 3 + 2) * 128,
      size,
      size * 0.75,
    );
  }
  const pattern = ctx.createPattern(tex, "repeat");
  pattern?.setTransform(new DOMMatrix().scale(0.19));
  return pattern;
}

function pool(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  warm: boolean,
  wet: boolean,
): void {
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  const color = warm ? "255,179,111" : "167,218,244";
  g.addColorStop(0, `rgba(${color},${wet ? 0.22 : 0.16})`);
  g.addColorStop(0.25, `rgba(${color},0.105)`);
  g.addColorStop(0.62, `rgba(${color},0.035)`);
  g.addColorStop(1, `rgba(${color},0)`);
  ctx.fillStyle = g;
  ctx.fillRect(x - r, y - r, 2 * r, 2 * r);
}

const treeSprites = new Map<number, HTMLCanvasElement>();
function treeSprite(variant: number): HTMLCanvasElement {
  const saved = treeSprites.get(variant);
  if (saved) return saved;
  const canvas = document.createElement("canvas");
  canvas.width = 64;
  canvas.height = 64;
  const c = canvas.getContext("2d");
  if (c) {
    c.translate(30, 29);
    const shadow = c.createRadialGradient(7, 8, 2, 7, 8, 25);
    shadow.addColorStop(0, "rgba(3,9,12,.65)");
    shadow.addColorStop(1, "rgba(3,9,12,0)");
    c.fillStyle = shadow;
    c.fillRect(-30, -29, 64, 64);
    const g = c.createRadialGradient(-7, -8, 0.1, 0, 0, 22);
    g.addColorStop(0, variant % 3 === 0 ? "#465b45" : "#344c40");
    g.addColorStop(0.6, "#223a30");
    g.addColorStop(1, "#172a24");
    c.fillStyle = g;
    c.beginPath();
    for (let k = 0; k < 14; k++) {
      const a = (k * Math.PI) / 7,
        r = 20 * (0.83 + noise(variant * 111 + k) * 0.25);
      const x = Math.cos(a) * r,
        y = Math.sin(a) * r;
      if (k === 0) c.moveTo(x, y);
      else c.lineTo(x, y);
    }
    c.closePath();
    c.fill();
  }
  treeSprites.set(variant, canvas);
  return canvas;
}

// Exterior is intentionally darker than the playable surface. Furniture never crosses collision lines.
function drawTrackside(
  ctx: CanvasRenderingContext2D,
  track: TrackDef,
  detail: boolean,
): void {
  for (let s = -48; s < track.finishS + 90; s += 12) {
    const p = trackToWorld(track, s, 0);
    for (const side of [-1, 1]) {
      const n = trackToWorld(track, s, side * (p.halfWidth + 9));
      ctx.save();
      ctx.translate(n.x, n.y);
      ctx.rotate(n.heading);
      if (track.streetWalls) {
        // Rooftops and window rows in city circuits, separated by a service alley.
        const w = 9 + noise(s * 17 + side) * 6,
          h = 8 + noise(s * 31 + side) * 4;
        ctx.fillStyle = "#0b141e";
        ctx.fillRect(-w / 2 + 1, -h / 2 + side * 3, w, h);
        ctx.fillStyle = side === 1 ? "#22303a" : "#26343d";
        ctx.fillRect(-w / 2, -h / 2, w, h);
        ctx.fillStyle = "#33454f";
        ctx.fillRect(-w / 2, -h / 2, w, 0.35);
        ctx.fillStyle = "#101c26";
        ctx.fillRect(-w / 2 + 0.7, -h / 2 + 0.8, w - 1.4, h - 1.6);
        // HVAC units, rooftop seams, and a second block beyond the service street.
        ctx.fillStyle = "#42515a";
        ctx.fillRect(-w * 0.25, -h * 0.25, 1.4, 1.05);
        ctx.fillRect(w * 0.13, h * 0.17, 1.1, 0.9);
        ctx.fillStyle = "#0d1820";
        ctx.fillRect(-w / 2 - 1, side * 14 - h / 2, w + 4, h + 4);
        ctx.fillStyle = "#26343d";
        ctx.fillRect(-w / 2 - 1.5, side * 14 - h / 2 - 1, w + 3, h + 3);
        ctx.fillStyle = "#17232d";
        ctx.fillRect(-w / 2, side * 14 - h / 2, w, h + 1);
        ctx.fillStyle = "#34444e";
        ctx.fillRect(-w / 2, side * 14 - h / 2, w, 0.26);
        if (detail) {
          ctx.fillStyle = "#876d4a";
          for (let i = 0; i < Math.floor(w / 1.6); i++)
            if (noise(i + s * 13 + side) > 0.42)
              ctx.fillRect(
                -w / 2 + 0.8 + i * 1.6,
                side * (h / 2 - 0.9) - 0.2,
                0.75,
                0.35,
              );
        }
      } else {
        const base = 1.6 + noise(s * 3 + side) * 1.25;
        for (let i = 0; i < (detail ? 6 : 3); i++) {
          const x = (noise(s * 47 + i * 4 + side) - 0.5) * 13;
          const y = side * (4 + noise(s * 81 + i + side) * 33);
          const tree = base * (0.7 + noise(s * 7 + i * 11 + side) * 0.8);
          const tex = treeSprite(Math.floor(noise(s * 13 + i * 17 + side) * 6));
          ctx.drawImage(
            tex,
            x - tree * 1.5,
            y - tree * 1.45,
            tree * 3.2,
            tree * 3.2,
          );
        }
      }
      ctx.restore();
    }
  }
  // A few grandstands on permanent circuits; not simulated obstacles.
  if (!track.streetWalls)
    for (const s of [42, 108, track.apexS + 28, track.finishS - 30]) {
      const p = trackToWorld(track, s, 0);
      const side = s === 108 ? 1 : -1;
      const stand = trackToWorld(track, s, side * (p.halfWidth + 10));
      ctx.save();
      ctx.translate(stand.x, stand.y);
      ctx.rotate(stand.heading);
      ctx.fillStyle = "#0c141a";
      ctx.fillRect(-12, -3, 25, 8);
      ctx.fillStyle = "#35444c";
      ctx.fillRect(-12, -3.4, 24, 6.8);
      for (let row = 0; row < 5; row++) {
        ctx.fillStyle = row % 2 ? "#273b46" : "#41545d";
        ctx.fillRect(-11, -2.9 + row * 1.1, 22, 0.76);
        if (detail) {
          ctx.fillStyle = "rgba(207,176,131,.40)";
          for (let i = 0; i < 24; i++)
            if (noise(i + row * 89 + Math.round(s) * 5) > 0.5)
              ctx.fillRect(-10.8 + i * 0.9, -2.8 + row * 1.1, 0.22, 0.24);
        }
      }
      ctx.fillStyle = "#64737b";
      ctx.fillRect(-12, -3.4, 24, 0.24);
      ctx.restore();
    }
}

function drawTrackSurface(
  ctx: CanvasRenderingContext2D,
  track: TrackDef,
  quality: VisualQuality,
): void {
  const samples = track.samples;
  const detail = quality !== "low";
  const road = ribbon(samples, 0);
  const apron = ribbon(samples, track.streetWalls ? 2.8 : 4.2);
  const outside = ribbon(samples, 64);
  ctx.save();
  ctx.fillStyle = terrainPattern(ctx, false, track.isWet) ?? "#182822";
  ctx.fill(outside);
  drawTrackside(ctx, track, detail);
  // Runoff, shoulder and contact-occlusion bands.
  ctx.strokeStyle = "rgba(0,0,0,0.42)";
  ctx.lineWidth = 1.7;
  ctx.stroke(apron);
  ctx.fillStyle = track.streetWalls ? "#35414a" : "#38453c";
  ctx.fill(apron);
  ctx.strokeStyle = track.streetWalls ? "#151e28" : "#1b2928";
  ctx.lineWidth = 1.5;
  ctx.stroke(road);
  ctx.fillStyle = terrainPattern(ctx, true, track.isWet) ?? "#29313a";
  ctx.fill(road);
  // Tire-polished racing grooves; restrained enough to avoid false steering cues.
  ctx.save();
  ctx.clip(road);
  for (const d of [-3.3, 3.3]) {
    ctx.beginPath();
    samples.forEach((s, i) => {
      const p = offset(s, d);
      if (i === 0) ctx.moveTo(p.x, p.y);
      else ctx.lineTo(p.x, p.y);
    });
    ctx.strokeStyle = "rgba(7,12,17,0.15)";
    ctx.lineWidth = 2.1;
    ctx.stroke();
    ctx.strokeStyle = "rgba(130,158,177,0.055)";
    ctx.lineWidth = 0.42;
    ctx.stroke();
  }
  // Light pools are baked in world space, not following the camera.
  for (let s = -28; s <= track.finishS + 90; s += 35) {
    const p = trackToWorld(track, s, 0),
      side = Math.floor((s + 28) / 35) % 2 === 0 ? -1 : 1;
    const source = trackToWorld(track, s, side * (p.halfWidth + 3.2));
    pool(ctx, source.x, source.y, 25, side === 1, track.isWet);
    if (track.isWet && detail) {
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.heading);
      const g = ctx.createLinearGradient(-15, 0, 15, 0);
      g.addColorStop(0, "rgba(147,194,227,0)");
      g.addColorStop(0.45, "rgba(147,194,227,.20)");
      g.addColorStop(0.55, "rgba(207,231,237,.27)");
      g.addColorStop(1, "rgba(147,194,227,0)");
      ctx.fillStyle = g;
      for (let i = 0; i < 10; i++) {
        const y = side * (2 + i * 0.65);
        ctx.fillRect(
          -12 + noise(s * 7 + i) * 6,
          y,
          18 - noise(s + i) * 5,
          0.3 + noise(i + s) * 0.3,
        );
      }
      ctx.restore();
    }
  }
  ctx.restore();
  // Physical guardrail and repeated floodlight fixtures beyond the road edges.
  if (!track.streetWalls)
    for (const side of [-1, 1]) {
      ctx.beginPath();
      samples.forEach((s, i) => {
        const p = offset(s, side * (s.halfWidth + 2.75));
        if (i === 0) ctx.moveTo(p.x, p.y);
        else ctx.lineTo(p.x, p.y);
      });
      ctx.strokeStyle = "#0c151a";
      ctx.lineWidth = 0.92;
      ctx.stroke();
      ctx.strokeStyle = "#5b6e70";
      ctx.lineWidth = 0.34;
      ctx.stroke();
    }
  for (let s = -28; s <= track.finishS + 90; s += 35) {
    const p = trackToWorld(track, s, 0),
      side = Math.floor((s + 28) / 35) % 2 === 0 ? -1 : 1;
    const source = trackToWorld(track, s, side * (p.halfWidth + 3.2));
    ctx.save();
    ctx.translate(source.x, source.y);
    ctx.rotate(source.heading);
    const warm = side === 1;
    // Mast shadow, arm, and four warm/cool floodlight cells.
    ctx.fillStyle = "rgba(4,8,12,.55)";
    ctx.fillRect(0.35, -0.2, 1.6, 1.8);
    ctx.fillStyle = "#637782";
    ctx.fillRect(-0.14, -0.14, 0.28, side * 1.1);
    ctx.fillStyle = "#121b23";
    ctx.fillRect(-0.95, -0.42, 1.9, 0.85);
    for (let i = 0; i < 4; i++) {
      ctx.fillStyle = warm ? "#f2c38e" : "#cceaf3";
      ctx.fillRect(-0.8 + i * 0.43, -0.27, 0.32, 0.55);
    }
    pool(ctx, 0, 0, 3.4, warm, track.isWet);
    ctx.restore();
  }
  // Subtle racing rubber groove
  ctx.beginPath();
  for (let i = 0; i < samples.length; i += 4) {
    const s = samples[i];
    if (i === 0) ctx.moveTo(s.x, s.y);
    else ctx.lineTo(s.x, s.y);
  }
  ctx.strokeStyle = track.isWet
    ? "rgba(4, 11, 18, 0.16)"
    : "rgba(0, 0, 0, 0.14)";
  ctx.lineWidth = 6.2;
  ctx.stroke();

  // Faint precision telemetry distance ticks every 25m
  for (let s = 25; s < track.finishS; s += 25) {
    const pt = trackToWorld(track, s, 0);
    const nx = -Math.sin(pt.heading);
    const ny = Math.cos(pt.heading);
    const isMajor = s % 50 === 0;
    ctx.beginPath();
    ctx.moveTo(
      pt.x - nx * (pt.halfWidth - 0.5),
      pt.y - ny * (pt.halfWidth - 0.5),
    );
    ctx.lineTo(
      pt.x + nx * (pt.halfWidth - 0.5),
      pt.y + ny * (pt.halfWidth - 0.5),
    );
    ctx.strokeStyle = isMajor
      ? "rgba(255, 255, 255, 0.075)"
      : "rgba(255, 255, 255, 0.03)";
    ctx.lineWidth = isMajor ? 0.16 : 0.1;
    ctx.stroke();
  }

  // Subtle center reference hair-dashes
  ctx.beginPath();
  for (let i = 0; i < samples.length; i += 4) {
    const s = samples[i];
    if (i === 0) ctx.moveTo(s.x, s.y);
    else ctx.lineTo(s.x, s.y);
  }
  ctx.setLineDash([3, 9]);
  ctx.strokeStyle = "rgba(255, 255, 255, 0.07)";
  ctx.lineWidth = 0.18;
  ctx.stroke();
  ctx.setLineDash([]);

  // High-contrast pit-wall apex curbs (signal vermilion #FF3B30 + warm off-white #E8EBF0)
  for (let i = 0; i < samples.length - 4; i += 4) {
    const s0 = samples[i];
    const s1 = samples[i + 4];
    if (Math.abs(s0.curvature) < 0.0028) continue;
    const isRed = Math.floor(i / 4) % 2 === 0;
    const curbColor = isRed ? "#c34c42" : "#bdc9cd";
    for (const side of [-1, 1] as const) {
      const nx0 = -Math.sin(s0.heading) * side;
      const ny0 = Math.cos(s0.heading) * side;
      const nx1 = -Math.sin(s1.heading) * side;
      const ny1 = Math.cos(s1.heading) * side;
      ctx.beginPath();
      ctx.moveTo(
        s0.x + nx0 * (s0.halfWidth + 0.5),
        s0.y + ny0 * (s0.halfWidth + 0.5),
      );
      ctx.lineTo(
        s1.x + nx1 * (s1.halfWidth + 0.5),
        s1.y + ny1 * (s1.halfWidth + 0.5),
      );
      ctx.strokeStyle = curbColor;
      ctx.lineWidth = 1.15;
      ctx.stroke();
    }
  }

  // Concrete street walls (Monaco / Baku / Las Vegas)
  if (track.streetWalls) {
    for (const side of [-1, 1] as const) {
      ctx.beginPath();
      for (let i = 0; i < samples.length; i += 2) {
        const s = samples[i];
        const nx = -Math.sin(s.heading) * side;
        const ny = Math.cos(s.heading) * side;
        const x = s.x + nx * (s.halfWidth + 0.85);
        const y = s.y + ny * (s.halfWidth + 0.85);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = "#131e28";
      ctx.lineWidth = 2.3;
      ctx.stroke();
      ctx.strokeStyle = "#677982";
      ctx.lineWidth = 1.05;
      ctx.stroke();
      ctx.strokeStyle = "#aab9bb";
      ctx.lineWidth = 0.16;
      ctx.stroke();

      ctx.setLineDash([2.4, 2.4]);
      ctx.strokeStyle = "rgba(255, 176, 32, 0.72)";
      ctx.lineWidth = 0.28;
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }

  // Iridescent oil / low-grip patch (Red Bull Ring / Yas Marina)
  if (track.oilPatch) {
    const oil = track.oilPatch;
    const midS = (oil.startS + oil.endS) * 0.5;
    const lenS = oil.endS - oil.startS;
    const pt = trackToWorld(track, midS, oil.dCenter);
    ctx.save();
    ctx.translate(pt.x, pt.y);
    ctx.rotate(pt.heading);
    const oilGrad = ctx.createRadialGradient(0, 0, 1, 0, 0, lenS * 0.52);
    oilGrad.addColorStop(0, "rgba(139, 92, 246, 0.26)");
    oilGrad.addColorStop(0.45, "rgba(34, 211, 238, 0.18)");
    oilGrad.addColorStop(0.75, "rgba(251, 191, 36, 0.12)");
    oilGrad.addColorStop(1, "rgba(18, 21, 27, 0)");
    ctx.fillStyle = oilGrad;
    ctx.beginPath();
    ctx.ellipse(0, 0, lenS * 0.5, oil.halfWidth, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "rgba(167, 139, 250, 0.35)";
    ctx.setLineDash([1.2, 1.2]);
    ctx.lineWidth = 0.18;
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();
  }

  ctx.restore();
}

// Semantically important lettering and the finish remain crisp at every preset.
function drawTrackLabels(ctx: CanvasRenderingContext2D, track: TrackDef): void {
  ctx.save();
  // Illuminated pit-wall braking distance boards (150M / 100M / 50M)
  const boards = (track.sectors??[{apexS:track.apexS}]).flatMap(sector=>[150,100,50].map(distance=>({s:sector.apexS-distance,label:`${distance}M`})));
  for(const [index,sector] of (track.sectors??[]).entries()){
    if(!index)continue;
    const p=trackToWorld(track,sector.startS,0);
    ctx.save();ctx.translate(p.x,p.y);ctx.rotate(p.heading);
    ctx.strokeStyle="rgba(56,189,248,.72)";ctx.lineWidth=.22;ctx.setLineDash([.8,.55]);
    ctx.beginPath();ctx.moveTo(0,-p.halfWidth);ctx.lineTo(0,p.halfWidth);ctx.stroke();ctx.setLineDash([]);
    ctx.rotate(-p.heading);ctx.fillStyle="#101922";ctx.fillRect(-4.4,-2.8,8.8,1.8);
    ctx.fillStyle="#7dd3fc";ctx.font="bold 1.1px monospace";ctx.textAlign="center";ctx.textBaseline="middle";ctx.fillText(`TURN ${index+1}/3`,0,-1.9);ctx.restore();
  }
  for (const b of boards) {
    if (b.s < 20) continue;
    const hw = trackToWorld(track, b.s, 0).halfWidth;
    const w = trackToWorld(track, b.s, -(hw + 2.65));
    ctx.save();
    ctx.translate(w.x, w.y);
    ctx.fillStyle = "#161a22";
    ctx.strokeStyle = "rgba(255, 176, 32, 0.55)";
    ctx.lineWidth = 0.16;
    ctx.fillRect(-2.1, -0.95, 4.2, 1.9);
    ctx.strokeRect(-2.1, -0.95, 4.2, 1.9);
    ctx.fillStyle = "#ffb020";
    ctx.font = "bold 1.15px monospace";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(b.label, 0, 0.08);
    ctx.restore();
  }

  // Checkered finish gantry line
  const fin = trackToWorld(track, track.finishS, 0);
  const squares = 16;
  const sqW = (fin.halfWidth * 2) / squares;
  ctx.save();
  ctx.translate(fin.x, fin.y);
  ctx.rotate(fin.heading + Math.PI / 2);
  for (let row = 0; row < 2; row++) {
    for (let col = 0; col < squares; col++) {
      ctx.fillStyle = (row + col) % 2 === 0 ? "#E8EBF0" : "#0B0D10";
      ctx.fillRect(-fin.halfWidth + col * sqW, -1.1 + row * 1.1, sqW, 1.1);
    }
  }
  ctx.restore();
  ctx.restore();
}

// One bounded, track-local atlas per destination canvas. No growing cache across Gauntlet sectors.
export function drawCircuit(
  ctx: CanvasRenderingContext2D,
  track: TrackDef,
  quality: VisualQuality,
): void {
  let a = atlasCache.get(ctx);
  if (!a || a.track !== track || a.quality !== quality) {
    const margin = 82;
    const x = Math.min(...track.samples.map((s) => s.x)) - margin;
    const y = Math.min(...track.samples.map((s) => s.y)) - margin;
    const w = Math.max(...track.samples.map((s) => s.x)) + margin - x;
    const h = Math.max(...track.samples.map((s) => s.y)) + margin - y;
    // Cap the backing store by preset, independent of device pixel ratio.
    const desired = quality === "high" ? 6 : quality === "balanced" ? 4 : 2.8;
    const cap =
      quality === "high"
        ? 3_145_728
        : quality === "balanced"
          ? 1_800_000
          : 900_000;
    const p = Math.min(
      desired,
      4096 / Math.max(w, h),
      Math.sqrt(cap / (w * h)),
    );
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.floor(w * p));
    canvas.height = Math.max(1, Math.floor(h * p));
    const c = canvas.getContext("2d", { alpha: false });
    if (!c) return;
    c.fillStyle = track.streetWalls
      ? "#101a23"
      : track.isWet
        ? "#142128"
        : "#16241f";
    c.fillRect(0, 0, canvas.width, canvas.height);
    c.setTransform(
      canvas.width / w,
      0,
      0,
      canvas.height / h,
      (-x * canvas.width) / w,
      (-y * canvas.height) / h,
    );
    drawTrackSurface(c, track, quality);
    const edge = new Path2D();
    for (const side of [-1, 1])
      track.samples.forEach((s, i) => {
        const p = offset(s, side * s.halfWidth);
        if (!i) edge.moveTo(p.x, p.y);
        else edge.lineTo(p.x, p.y);
      });
    a = { canvas, track, quality, x, y, w, h, edge };
    atlasCache.set(ctx, a);
  }
  // Crop before drawing: no sampling or compositing of hundreds of invisible metres.
  const m = ctx.getTransform();
  const left = Math.max(a.x, -m.e / m.a),
    top = Math.max(a.y, -m.f / m.d);
  const right = Math.min(a.x + a.w, (ctx.canvas.width - m.e) / m.a),
    bottom = Math.min(a.y + a.h, (ctx.canvas.height - m.f) / m.d);
  if (right > left && bottom > top) {
    const sx = a.canvas.width / a.w,
      sy = a.canvas.height / a.h;
    ctx.drawImage(
      a.canvas,
      (left - a.x) * sx,
      (top - a.y) * sy,
      (right - left) * sx,
      (bottom - top) * sy,
      left,
      top,
      right - left,
      bottom - top,
    );
  }
  ctx.save();
  ctx.strokeStyle = "rgba(222,234,235,.86)";
  ctx.lineWidth = 0.24;
  ctx.stroke(a.edge);
  ctx.restore();
  drawTrackLabels(ctx, track);
}
