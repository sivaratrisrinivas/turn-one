import type {
  AiCarState,
  Archetype,
  ChalkArrow,
  CrashScar,
  GhostReplay,
  SimState,
  TrackDef,
} from "./types.ts";
import { trackToWorld } from "./tracks.ts";

const PX_PER_METER = 10.5;

const TELEMETRY_COLORS: Record<Archetype, string> = {
  "early-braker": "#ff4d5a",
  "inside-divebomber": "#ffb020",
  "late-apex-weaver": "#ff9f1c",
  "spinout-hazard": "#ff6b35",
  "clean-leader": "#34d399",
};

function drawTrackSurface(ctx: CanvasRenderingContext2D, track: TrackDef): void {
  const samples = track.samples;
  const leftEdge: { x: number; y: number }[] = [];
  const rightEdge: { x: number; y: number }[] = [];

  for (let i = 0; i < samples.length; i += 2) {
    const s = samples[i];
    const nx = -Math.sin(s.heading);
    const ny = Math.cos(s.heading);
    leftEdge.push({ x: s.x - nx * s.halfWidth, y: s.y - ny * s.halfWidth });
    rightEdge.push({ x: s.x + nx * s.halfWidth, y: s.y + ny * s.halfWidth });
  }

  ctx.save();

  // Runoff / barrier apron
  ctx.beginPath();
  for (let i = 0; i < samples.length; i += 2) {
    const s = samples[i];
    const nx = -Math.sin(s.heading);
    const ny = Math.cos(s.heading);
    const x = s.x - nx * (s.halfWidth + 3.6);
    const y = s.y - ny * (s.halfWidth + 3.6);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  for (let i = samples.length - 1; i >= 0; i -= 2) {
    const s = samples[i];
    const nx = -Math.sin(s.heading);
    const ny = Math.cos(s.heading);
    ctx.lineTo(s.x + nx * (s.halfWidth + 3.6), s.y + ny * (s.halfWidth + 3.6));
  }
  ctx.closePath();
  ctx.fillStyle = track.isWet ? "#0d1118" : "#101319";
  ctx.fill();

  // Main dark wet-sheen night tarmac ribbon
  ctx.beginPath();
  for (let i = 0; i < leftEdge.length; i++) {
    if (i === 0) ctx.moveTo(leftEdge[i].x, leftEdge[i].y);
    else ctx.lineTo(leftEdge[i].x, leftEdge[i].y);
  }
  for (let i = rightEdge.length - 1; i >= 0; i--) {
    ctx.lineTo(rightEdge[i].x, rightEdge[i].y);
  }
  ctx.closePath();
  ctx.fillStyle = track.isWet ? "#0f141d" : "#12151b";
  ctx.fill();

  // Overhead track floodlight pools spaced every 48m along the circuit
  for (let s = 0; s <= track.finishS + 40; s += 48) {
    const pt = trackToWorld(track, s, 0);
    const rad = track.isWet ? 24 : 21;
    const grad = ctx.createRadialGradient(pt.x, pt.y, 1, pt.x, pt.y, rad);
    grad.addColorStop(
      0,
      track.isWet ? "rgba(186, 224, 255, 0.11)" : "rgba(226, 236, 255, 0.068)"
    );
    grad.addColorStop(0.55, "rgba(180, 205, 245, 0.025)");
    grad.addColorStop(1, "rgba(18, 21, 27, 0)");
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, rad, 0, Math.PI * 2);
    ctx.fill();

    // Specular wet reflection band on Rainy Chicane
    if (track.isWet) {
      ctx.save();
      ctx.translate(pt.x, pt.y);
      ctx.rotate(pt.heading);
      ctx.fillStyle = "rgba(148, 205, 255, 0.055)";
      ctx.fillRect(-10, -2.4, 20, 4.8);
      ctx.restore();
    }
  }

  // Subtle racing rubber groove
  ctx.beginPath();
  for (let i = 0; i < samples.length; i += 4) {
    const s = samples[i];
    if (i === 0) ctx.moveTo(s.x, s.y);
    else ctx.lineTo(s.x, s.y);
  }
  ctx.strokeStyle = track.isWet
    ? "rgba(120, 185, 235, 0.075)"
    : "rgba(255, 255, 255, 0.028)";
  ctx.lineWidth = 6.2;
  ctx.stroke();

  // Faint precision telemetry distance ticks every 25m
  for (let s = 25; s < track.finishS; s += 25) {
    const pt = trackToWorld(track, s, 0);
    const nx = -Math.sin(pt.heading);
    const ny = Math.cos(pt.heading);
    const isMajor = s % 50 === 0;
    ctx.beginPath();
    ctx.moveTo(pt.x - nx * (pt.halfWidth - 0.5), pt.y - ny * (pt.halfWidth - 0.5));
    ctx.lineTo(pt.x + nx * (pt.halfWidth - 0.5), pt.y + ny * (pt.halfWidth - 0.5));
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
    const curbColor = isRed ? "#FF3B30" : "#E8EBF0";
    for (const side of [-1, 1] as const) {
      const nx0 = -Math.sin(s0.heading) * side;
      const ny0 = Math.cos(s0.heading) * side;
      const nx1 = -Math.sin(s1.heading) * side;
      const ny1 = Math.cos(s1.heading) * side;
      ctx.beginPath();
      ctx.moveTo(s0.x + nx0 * (s0.halfWidth + 0.5), s0.y + ny0 * (s0.halfWidth + 0.5));
      ctx.lineTo(s1.x + nx1 * (s1.halfWidth + 0.5), s1.y + ny1 * (s1.halfWidth + 0.5));
      ctx.strokeStyle = curbColor;
      ctx.lineWidth = 1.15;
      ctx.stroke();
    }
  }

  // Crisp track boundary lines
  ctx.beginPath();
  for (let i = 0; i < leftEdge.length; i++) {
    if (i === 0) ctx.moveTo(leftEdge[i].x, leftEdge[i].y);
    else ctx.lineTo(leftEdge[i].x, leftEdge[i].y);
  }
  ctx.strokeStyle = "rgba(232, 235, 240, 0.78)";
  ctx.lineWidth = 0.28;
  ctx.stroke();

  ctx.beginPath();
  for (let i = 0; i < rightEdge.length; i++) {
    if (i === 0) ctx.moveTo(rightEdge[i].x, rightEdge[i].y);
    else ctx.lineTo(rightEdge[i].x, rightEdge[i].y);
  }
  ctx.stroke();

  // Illuminated pit-wall braking distance boards (150M / 100M / 50M)
  const boards = [
    { s: track.apexS - 150, label: "150M" },
    { s: track.apexS - 100, label: "100M" },
    { s: track.apexS - 50, label: "50M" },
  ];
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
      ctx.strokeStyle = "#475569";
      ctx.lineWidth = 1.1;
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

function drawCrashScars(ctx: CanvasRenderingContext2D, scars: CrashScar[]): void {
  if (scars.length === 0) return;

  ctx.save();
  for (const scar of scars) {
    // Dual dark rubber skid streaks
    if (scar.skidTrail.length >= 2) {
      for (const side of [-0.72, 0.72]) {
        ctx.beginPath();
        scar.skidTrail.forEach((pt, idx) => {
          const nx = -Math.sin(pt.heading) * side;
          const ny = Math.cos(pt.heading) * side;
          const px = pt.x + nx;
          const py = pt.y + ny;
          if (idx === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        });
        ctx.strokeStyle = "rgba(4, 6, 9, 0.78)";
        ctx.lineWidth = 0.4;
        ctx.lineCap = "round";
        ctx.stroke();
      }
    }

    // Stamped amber/red numbered crash scar marker (X1, X2, X3)
    ctx.save();
    ctx.translate(scar.x, scar.y);
    ctx.strokeStyle = "rgba(255, 59, 48, 0.82)";
    ctx.lineWidth = 0.28;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(-1.0, -1.0);
    ctx.lineTo(1.0, 1.0);
    ctx.moveTo(1.0, -1.0);
    ctx.lineTo(-1.0, 1.0);
    ctx.stroke();

    ctx.fillStyle = "rgba(11, 13, 16, 0.9)";
    ctx.strokeStyle = "rgba(255, 176, 32, 0.75)";
    ctx.lineWidth = 0.14;
    ctx.fillRect(1.15, -2.05, 2.25, 1.45);
    ctx.strokeRect(1.15, -2.05, 2.25, 1.45);

    ctx.fillStyle = "#ffb020";
    ctx.font = "bold 0.98px monospace";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(`X${scar.attemptNumber}`, 2.28, -1.3);
    ctx.restore();
  }
  ctx.restore();
}

function drawTelemetryVectors(
  ctx: CanvasRenderingContext2D,
  arrows: ChalkArrow[],
  unlockedChalkS: number
): void {
  if (unlockedChalkS <= 0) return;

  ctx.save();
  for (const arrow of arrows) {
    if (arrow.startS > unlockedChalkS) continue;
    const visiblePts = arrow.points.filter((p) => p.s <= unlockedChalkS);
    if (visiblePts.length < 2) continue;

    const color = TELEMETRY_COLORS[arrow.archetype];
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.globalAlpha = 0.78;
    ctx.lineWidth = arrow.archetype === "clean-leader" ? 0.24 : 0.42;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";

    if (arrow.archetype === "early-braker") {
      ctx.setLineDash([0.9, 0.9]);
    } else if (arrow.archetype === "inside-divebomber") {
      ctx.setLineDash([1.6, 0.75]);
    } else if (arrow.archetype === "late-apex-weaver") {
      ctx.setLineDash([1.4, 0.8]);
    } else if (arrow.archetype === "spinout-hazard") {
      ctx.setLineDash([0.5, 0.85]);
    } else {
      ctx.setLineDash([2.0, 1.8]);
    }

    ctx.beginPath();
    visiblePts.forEach((p, idx) => {
      if (idx === 0) ctx.moveTo(p.x, p.y);
      else ctx.lineTo(p.x, p.y);
    });
    ctx.stroke();
    ctx.setLineDash([]);

    // Early braker: crisp [===] braking-point bracket at start
    if (arrow.archetype === "early-braker" && visiblePts.length >= 2) {
      const p0 = visiblePts[0];
      const p1 = visiblePts[1];
      const ang = Math.atan2(p1.y - p0.y, p1.x - p0.x);
      ctx.save();
      ctx.translate(p0.x, p0.y);
      ctx.rotate(ang);
      ctx.lineWidth = 0.28;
      ctx.beginPath();
      ctx.moveTo(0.4, -1.45);
      ctx.lineTo(0, -1.45);
      ctx.lineTo(0, 1.45);
      ctx.lineTo(0.4, 1.45);
      ctx.stroke();
      ctx.restore();
    }

    // Inside divebomber: mid-vector velocity chevrons
    if (arrow.archetype === "inside-divebomber" && visiblePts.length >= 5) {
      for (const idx of [Math.floor(visiblePts.length * 0.4), Math.floor(visiblePts.length * 0.7)]) {
        const prev = visiblePts[idx - 1];
        const cur = visiblePts[idx];
        const ang = Math.atan2(cur.y - prev.y, cur.x - prev.x);
        ctx.save();
        ctx.translate(cur.x, cur.y);
        ctx.rotate(ang);
        ctx.lineWidth = 0.28;
        ctx.beginPath();
        ctx.moveTo(-0.55, -0.65);
        ctx.lineTo(0.25, 0);
        ctx.lineTo(-0.55, 0.65);
        ctx.stroke();
        ctx.restore();
      }
    }

    // Arrowhead
    const p1 = visiblePts[visiblePts.length - 2];
    const p2 = visiblePts[visiblePts.length - 1];
    const ang = Math.atan2(p2.y - p1.y, p2.x - p1.x);
    ctx.save();
    ctx.translate(p2.x, p2.y);
    ctx.rotate(ang);
    ctx.beginPath();
    ctx.moveTo(0.85, 0);
    ctx.lineTo(-0.95, -0.72);
    ctx.lineTo(-0.95, 0.72);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    // Spinout Hazard: dotted spinout envelope
    if (arrow.archetype === "spinout-hazard" && visiblePts.length >= 4) {
      const mid = visiblePts[Math.floor(visiblePts.length / 2)];
      ctx.save();
      ctx.translate(mid.x, mid.y);
      ctx.setLineDash([0.55, 0.55]);
      ctx.lineWidth = 0.3;
      ctx.beginPath();
      ctx.arc(0, 0, 1.9, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
    }

    // Burned phosphor-amber telemetry label
    const first = visiblePts[0];
    ctx.save();
    ctx.translate(first.x, first.y);
    ctx.globalAlpha = 0.9;
    ctx.font = "bold 1.15px monospace";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = color;
    ctx.fillText(arrow.label, 0, -1.65);
    ctx.restore();
  }
  ctx.restore();
}

function drawBestLine(
  ctx: CanvasRenderingContext2D,
  bestPath: { x: number; y: number; s: number }[]
): void {
  if (bestPath.length < 2) return;
  ctx.save();
  ctx.beginPath();
  bestPath.forEach((p, idx) => {
    if (idx === 0) ctx.moveTo(p.x, p.y);
    else ctx.lineTo(p.x, p.y);
  });
  ctx.strokeStyle = "rgba(52, 211, 153, 0.24)";
  ctx.lineWidth = 0.32;
  ctx.setLineDash([1.4, 1.6]);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.restore();
}

function drawCarLights(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  heading: number,
  isBraking: boolean,
  isPlayer: boolean
): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(heading);

  // Forward headlight cone illuminating the night tarmac
  const beamLen = isPlayer ? 24 : 13.5;
  const beamHalfEnd = isPlayer ? 5.6 : 3.2;
  const grad = ctx.createLinearGradient(1.8, 0, 1.8 + beamLen, 0);
  if (isPlayer) {
    grad.addColorStop(0, "rgba(240, 249, 255, 0.34)");
    grad.addColorStop(0.45, "rgba(210, 232, 255, 0.14)");
    grad.addColorStop(1, "rgba(180, 215, 255, 0)");
  } else {
    grad.addColorStop(0, "rgba(255, 244, 218, 0.2)");
    grad.addColorStop(0.55, "rgba(255, 232, 190, 0.07)");
    grad.addColorStop(1, "rgba(255, 220, 170, 0)");
  }

  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.moveTo(1.9, -0.75);
  ctx.lineTo(1.9 + beamLen, -beamHalfEnd);
  ctx.lineTo(1.9 + beamLen, beamHalfEnd);
  ctx.lineTo(1.9, 0.75);
  ctx.closePath();
  ctx.fill();

  // Vivid ruby brake-light bloom washing behind rear wing
  if (isBraking) {
    const bGrad = ctx.createRadialGradient(-2.6, 0, 0.3, -4.4, 0, 6.2);
    bGrad.addColorStop(0, "rgba(255, 42, 59, 0.62)");
    bGrad.addColorStop(0.45, "rgba(255, 42, 59, 0.22)");
    bGrad.addColorStop(1, "rgba(255, 42, 59, 0)");
    ctx.fillStyle = bGrad;
    ctx.beginPath();
    ctx.arc(-4.2, 0, 6.2, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}

function drawGhostCar(
  ctx: CanvasRenderingContext2D,
  ghost: GhostReplay,
  tick: number,
  playerS: number,
  playerV: number
): void {
  if (ghost.frames.length === 0) return;
  const pastEnd = tick - (ghost.frames.length - 1);
  if (ghost.kind === "attempt" && pastEnd > 24) return;

  const frameIdx = Math.max(0, Math.min(tick, ghost.frames.length - 1));
  const frame = ghost.frames[frameIdx];

  const isChallenger = ghost.kind === "challenger";
  let alpha = isChallenger ? 0.8 : 0.44;
  if (ghost.kind === "attempt" && pastEnd > 0) {
    alpha *= Math.max(0, 1 - pastEnd / 24);
  }

  ctx.save();

  // Oscilloscope trail behind ghost (last 18 frames)
  const trailStart = Math.max(0, frameIdx - 18);
  if (frameIdx > trailStart) {
    ctx.beginPath();
    for (let i = trailStart; i <= frameIdx; i++) {
      const f = ghost.frames[i];
      if (i === trailStart) ctx.moveTo(f.x, f.y);
      else ctx.lineTo(f.x, f.y);
    }
    ctx.strokeStyle = isChallenger
      ? "rgba(34, 211, 238, 0.45)"
      : "rgba(52, 211, 153, 0.36)";
    ctx.lineWidth = isChallenger ? 0.36 : 0.26;
    ctx.stroke();
  }

  ctx.globalAlpha = alpha;
  ctx.translate(frame.x, frame.y);

  ctx.save();
  ctx.rotate(frame.heading);

  const strokeCol = isChallenger ? "#22D3EE" : "#34D399";
  const fillCol = isChallenger
    ? "rgba(34, 211, 238, 0.24)"
    : "rgba(52, 211, 153, 0.16)";

  ctx.shadowColor = strokeCol;
  ctx.shadowBlur = isChallenger ? 1.8 : 0.9;
  ctx.fillStyle = fillCol;
  ctx.strokeStyle = strokeCol;
  ctx.lineWidth = isChallenger ? 0.24 : 0.18;

  // Wireframe open-wheel silhouette
  ctx.beginPath();
  ctx.moveTo(2.25, 0);
  ctx.lineTo(1.25, -0.68);
  ctx.lineTo(-0.35, -0.96);
  ctx.lineTo(-1.95, -0.82);
  ctx.lineTo(-2.15, 0.82);
  ctx.lineTo(-0.35, 0.96);
  ctx.lineTo(1.25, 0.68);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Front wing bar
  ctx.fillStyle = strokeCol;
  ctx.fillRect(1.85, -1.08, 0.35, 2.16);

  ctx.restore();

  // Tag / Live Time-Gap Delta Pill for Challenger
  if (isChallenger) {
    const gapSec = (playerS - frame.s) / Math.max(35, playerV);
    const sign = gapSec >= 0 ? "+" : "-";
    const deltaLabel = `${sign}${Math.abs(gapSec).toFixed(2)}s`;
    ctx.globalAlpha = 0.95;
    ctx.fillStyle = "rgba(11, 13, 16, 0.9)";
    ctx.strokeStyle = "#22D3EE";
    ctx.lineWidth = 0.14;
    ctx.fillRect(-2.45, -3.15, 4.9, 1.55);
    ctx.strokeRect(-2.45, -3.15, 4.9, 1.55);
    ctx.font = "bold 1.0px monospace";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = gapSec >= 0 ? "#34D399" : "#22D3EE";
    ctx.fillText(deltaLabel, 0, -2.35);
  } else {
    ctx.font = "bold 1.05px monospace";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = "#6ee7b7";
    ctx.fillText(ghost.label, 0, -1.85);
  }

  ctx.restore();
}

function drawSculptedCar(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  heading: number,
  bodyColor: string,
  accentColor: string,
  label: string,
  isBraking: boolean,
  isPlayer: boolean,
  isSpinning: boolean,
  archetype: Archetype | "player",
  boostActive: boolean = false
): void {
  ctx.save();
  ctx.translate(x, y);

  if (isSpinning) {
    ctx.save();
    ctx.fillStyle = "rgba(255, 176, 32, 0.18)";
    ctx.beginPath();
    ctx.arc(0, 0, 2.8, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  ctx.save();
  ctx.rotate(heading);

  // Slipstream speed streaks behind player
  if (isPlayer && boostActive) {
    ctx.save();
    ctx.strokeStyle = "rgba(253, 224, 71, 0.9)";
    ctx.lineWidth = 0.24;
    ctx.beginPath();
    ctx.moveTo(-2.6, -0.75);
    ctx.lineTo(-6.4, -0.75);
    ctx.moveTo(-2.6, 0);
    ctx.lineTo(-7.6, 0);
    ctx.moveTo(-2.6, 0.75);
    ctx.lineTo(-6.4, 0.75);
    ctx.stroke();
    ctx.restore();
  }

  if (isPlayer) {
    ctx.shadowColor = boostActive
      ? "rgba(253, 224, 71, 0.85)"
      : "rgba(232, 235, 240, 0.45)";
    ctx.shadowBlur = boostActive ? 2.4 : 1.2;
  }

  // Four matte slick tires with subtle rim edge
  ctx.fillStyle = "#06080b";
  ctx.fillRect(0.82, -1.24, 0.98, 0.44);
  ctx.fillRect(0.82, 0.8, 0.98, 0.44);
  ctx.fillRect(-1.78, -1.26, 1.08, 0.48);
  ctx.fillRect(-1.78, 0.78, 1.08, 0.48);

  // Front wing with endplates
  ctx.fillStyle = boostActive ? "#FDE047" : accentColor;
  ctx.fillRect(1.82, -1.14, 0.44, 2.28);
  ctx.fillStyle = "#0B0D10";
  ctx.fillRect(1.74, -1.18, 0.56, 0.14);
  ctx.fillRect(1.74, 1.04, 0.56, 0.14);

  // Sculpted F1 / GT tapered fuselage + sidepods
  ctx.fillStyle = bodyColor;
  ctx.beginPath();
  ctx.moveTo(2.26, 0); // Nose tip
  ctx.lineTo(1.25, -0.44);
  ctx.lineTo(0.45, -0.96); // Front sidepod shoulder
  ctx.lineTo(-1.15, -0.92); // Rear sidepod taper
  ctx.lineTo(-2.05, -0.58);
  ctx.lineTo(-2.05, 0.58);
  ctx.lineTo(-1.15, 0.92);
  ctx.lineTo(0.45, 0.96);
  ctx.lineTo(1.25, 0.44);
  ctx.closePath();
  ctx.fill();

  // Subtle top metallic edge highlight
  ctx.strokeStyle = "rgba(255, 255, 255, 0.28)";
  ctx.lineWidth = 0.1;
  ctx.stroke();

  // Archetype nose stripe cue (e.g., divebomber signal orange, spinout hazard amber)
  if (archetype === "inside-divebomber") {
    ctx.fillStyle = "#FFB020";
    ctx.fillRect(0.95, -0.18, 1.05, 0.36);
  } else if (archetype === "spinout-hazard") {
    ctx.fillStyle = "#FFB020";
    ctx.fillRect(-1.45, -0.78, 0.35, 1.56);
  }

  // Dark cockpit canopy + halo
  ctx.fillStyle = "#090d14";
  ctx.beginPath();
  ctx.ellipse(-0.15, 0, 0.72, 0.38, 0, 0, Math.PI * 2);
  ctx.fill();

  // Rear wing with DRS flap line
  ctx.fillStyle = "#0E1116";
  ctx.fillRect(-2.34, -1.06, 0.48, 2.12);
  ctx.fillStyle = "rgba(255, 255, 255, 0.22)";
  ctx.fillRect(-2.05, -1.02, 0.1, 2.04);

  // Vivid ruby brake-light bar
  if (isBraking) {
    ctx.shadowColor = "#FF2A3B";
    ctx.shadowBlur = 1.8;
    ctx.fillStyle = "#FF2A3B";
    ctx.fillRect(-2.42, -0.82, 0.22, 1.64);
  }

  ctx.restore();

  // Crisp upright monospace car number
  ctx.font = isPlayer ? "bold 1.2px monospace" : "bold 1.15px monospace";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = isPlayer ? "#0B0D10" : "#FFFFFF";
  ctx.strokeStyle = "rgba(11, 13, 16, 0.85)";
  ctx.lineWidth = 0.26;
  if (!isPlayer) ctx.strokeText(label, 0, 0.04);
  ctx.fillText(label, 0, 0.04);

  ctx.restore();
}

export function renderSimulation(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  state: SimState,
  unlockedChalkS: number,
  bestPath: { x: number; y: number; s: number }[],
  crashScars: CrashScar[],
  attemptGhosts: GhostReplay[],
  showAttemptGhosts: boolean,
  challengerGhost: GhostReplay | null,
  replayWatermark?: { title: string; speedKmh: number; time: number; position: number }
): void {
  // Matte carbon-slate surround
  ctx.fillStyle = "#0B0D10";
  ctx.fillRect(0, 0, width, height);

  ctx.save();

  let shakeX = 0;
  let shakeY = 0;
  if (state.camera.shakeTimer > 0) {
    const mag = state.camera.shakeIntensity * (state.camera.shakeTimer / 0.28);
    shakeX = Math.sin(state.camera.shakeTimer * 95) * mag;
    shakeY = Math.cos(state.camera.shakeTimer * 120) * mag;
  }

  const scale =
    PX_PER_METER *
    state.camera.zoom *
    Math.min(1.15, Math.max(0.75, Math.min(width, height) / 720));
  ctx.translate(width * 0.5 + shakeX, height * 0.74 + shakeY);
  ctx.scale(scale, scale);
  ctx.translate(-state.camera.x, -state.camera.y);

  // 1. Track surface, floodlights, curbs, distance boards, finish gantry
  drawTrackSurface(ctx, state.track);

  // 2. Permanent crash scars (dark rubber skidmarks + X1/X2/X3 markers)
  drawCrashScars(ctx, crashScars);

  // 3. Previous best subtle reference line
  drawBestLine(ctx, bestPath);

  // 4. Burned phosphor-amber telemetry vectors (unlocked on crash, or dynamic 200m preview in Gauntlet)
  const effectiveChalkS = state.gauntlet ? state.player.s + 205 : unlockedChalkS;
  drawTelemetryVectors(ctx, state.chalkArrows, effectiveChalkS);


  // 4b. Mid-pack chain-reaction telemetry zone (unlocked with chalk) + live impact debris
  if (state.chainReaction) {
    const cr = state.chainReaction;
    if (effectiveChalkS >= cr.triggerS - 25) {
      ctx.save();
      ctx.translate(cr.impactX, cr.impactY);
      ctx.strokeStyle = "rgba(255, 176, 32, 0.78)";
      ctx.fillStyle = "rgba(255, 176, 32, 0.11)";
      ctx.setLineDash([0.8, 0.6]);
      ctx.lineWidth = 0.24;
      ctx.beginPath();
      ctx.arc(0, 0, 3.6, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = "#FFB020";
      ctx.font = "bold 1.05px monospace";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(cr.label, 0, -4.6);
      ctx.restore();
    }

    const crAge = state.time - cr.triggerTime;
    if (crAge >= 0 && crAge <= 0.65) {
      const p = crAge / 0.65;
      ctx.save();
      ctx.translate(cr.impactX, cr.impactY);
      ctx.globalAlpha = 1 - p;
      for (let i = 0; i < 14; i++) {
        const ang = (Math.PI * 2 * i) / 14 + p * 0.4;
        const r0 = 0.4 + p * 1.4;
        const r1 = 1.6 + p * 4.2;
        ctx.strokeStyle = i % 3 === 0 ? "#FFFFFF" : i % 3 === 1 ? "#FFB020" : "#FF3B30";
        ctx.lineWidth = 0.22;
        ctx.beginPath();
        ctx.moveTo(Math.cos(ang) * r0, Math.sin(ang) * r0);
        ctx.lineTo(Math.cos(ang) * r1, Math.sin(ang) * r1);
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  // 5. Dynamic headlight cones & ruby brake-light blooms (cast onto dark tarmac)
  for (const car of state.aiCars as AiCarState[]) {
    drawCarLights(ctx, car.x, car.y, car.heading, car.isBraking, false);
  }
  drawCarLights(
    ctx,
    state.player.x,
    state.player.y,
    state.player.heading,
    state.player.isBraking,
    true
  );

  // 6. Phosphor-green multi-attempt ghosts + electric cyan challenger ghost
  if (showAttemptGhosts) {
    for (const ghost of attemptGhosts) {
      drawGhostCar(ctx, ghost, state.tick, state.player.s, state.player.v);
    }
  }
  if (challengerGhost) {
    drawGhostCar(ctx, challengerGhost, state.tick, state.player.s, state.player.v);
  }

  // 7. 15 AI Sculpted Silhouettes
  for (const car of state.aiCars as AiCarState[]) {
    drawSculptedCar(
      ctx,
      car.x,
      car.y,
      car.heading,
      car.color,
      car.accent,
      String(car.id),
      car.isBraking,
      false,
      car.isSpinning,
      car.archetype
    );
  }

  // 8. Player Car (with 1.2s invulnerability flicker + cyan shield ring in Gauntlet)
  const isInvuln = Boolean(state.gauntlet && state.gauntlet.invulnTimer > 0);
  const flickerHide = isInvuln && Math.floor(state.tick / 4) % 2 === 1;
  ctx.save();
  if (flickerHide) ctx.globalAlpha = 0.35;
  drawSculptedCar(
    ctx,
    state.player.x,
    state.player.y,
    state.player.heading,
    "#E8EBF0",
    "#FF5500",
    "YOU",
    state.player.isBraking,
    true,
    false,
    "player",
    state.player.boostTimer > 0
  );
  if (isInvuln) {
    ctx.strokeStyle = "rgba(34, 211, 238, 0.7)";
    ctx.lineWidth = 0.22;
    ctx.beginPath();
    ctx.arc(state.player.x, state.player.y, 2.75, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.restore();

  // 9. Directional Hot Titanium Near-Miss Sparks + XX CM Telemetry Callout
  for (const ev of state.nearMissEvents) {
    const age = state.tick - ev.tick;
    if (age < 0 || age > 26) continue;
    const progress = age / 26;
    ctx.save();
    ctx.translate(ev.x, ev.y);
    ctx.globalAlpha = Math.max(0, 1 - progress);

    // Directional sparks cooling from white-hot -> gold -> ember orange
    if (age <= 18) {
      const spProg = age / 18;
      const sparkColor =
        spProg < 0.25 ? "#FFFFFF" : spProg < 0.6 ? "#FDE047" : "#F97316";
      ctx.strokeStyle = sparkColor;
      ctx.lineWidth = 0.22;
      for (let i = 0; i < 10; i++) {
        const spread = ((i - 4.5) / 4.5) * 0.85;
        const baseAng = state.player.heading + Math.PI + spread;
        const r0 = 0.3 + spProg * 1.4;
        const r1 = 1.4 + spProg * 3.4 + (i % 3) * 0.5;
        ctx.beginPath();
        ctx.moveTo(Math.cos(baseAng) * r0, Math.sin(baseAng) * r0);
        ctx.lineTo(Math.cos(baseAng) * r1, Math.sin(baseAng) * r1);
        ctx.stroke();
      }
    }

    // Crisp "14 CM" shave callout
    const cm = Math.max(1, Math.round(ev.shaveMeters * 100));
    ctx.fillStyle = "#FDE047";
    ctx.font = "bold 1.15px monospace";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(`${cm} CM`, 0, -2.1 - progress * 1.4);
    ctx.restore();
  }

  // 10. Precision Impact Reticle & Crash Sparks
  if (state.status === "crashed" && state.crash) {
    ctx.save();
    ctx.translate(state.crash.x, state.crash.y);

    // Precision impact target reticle
    ctx.strokeStyle = "#FF3B30";
    ctx.lineWidth = 0.2;
    ctx.beginPath();
    ctx.arc(0, 0, 3.2, 0, Math.PI * 2);
    ctx.stroke();

    for (const a of [0, Math.PI / 2, Math.PI, (3 * Math.PI) / 2]) {
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * 2.4, Math.sin(a) * 2.4);
      ctx.lineTo(Math.cos(a) * 4.1, Math.sin(a) * 4.1);
      ctx.stroke();
    }

    for (let i = 0; i < 12; i++) {
      const ang = (Math.PI * 2 * i) / 12 + 0.25;
      const len = 1.8 + (i % 3) * 1.2;
      ctx.strokeStyle = i % 2 === 0 ? "#FFFFFF" : "#FF5500";
      ctx.lineWidth = 0.24;
      ctx.beginPath();
      ctx.moveTo(Math.cos(ang) * 0.45, Math.sin(ang) * 0.45);
      ctx.lineTo(Math.cos(ang) * len, Math.sin(ang) * len);
      ctx.stroke();
    }
    ctx.restore();
  }

  ctx.restore();

  // Screen-space atmospheric & optical telemetry overlays

  // Fine diagonal rain streaks on Rainy Chicane
  if (state.track.isWet) {
    ctx.save();
    ctx.strokeStyle = "rgba(186, 224, 255, 0.16)";
    ctx.lineWidth = 1.1;
    const t = state.time * 460;
    for (let i = 0; i < 52; i++) {
      const rx = ((i * 97 + t * 0.35) % (width + 80)) - 40;
      const ry = ((i * 151 + t) % (height + 80)) - 40;
      ctx.beginPath();
      ctx.moveTo(rx, ry);
      ctx.lineTo(rx - 7, ry + 20);
      ctx.stroke();
    }
    ctx.restore();
  }

  // Subtle slipstream speed-line vignette while boostTimer > 0
  if (state.player.boostTimer > 0 && state.status === "running") {
    ctx.save();
    const bAlpha = Math.min(1, state.player.boostTimer / 0.35) * 0.22;
    const edgeGrad = ctx.createRadialGradient(
      width * 0.5,
      height * 0.5,
      Math.min(width, height) * 0.32,
      width * 0.5,
      height * 0.5,
      Math.max(width, height) * 0.65
    );
    edgeGrad.addColorStop(0, "rgba(253, 224, 71, 0)");
    edgeGrad.addColorStop(1, `rgba(253, 224, 71, ${bAlpha.toFixed(3)})`);
    ctx.fillStyle = edgeGrad;
    ctx.fillRect(0, 0, width, height);
    ctx.restore();
  }

  // Optical Shutter Snap on crash (brief 1-frame flash + corner viewfinder brackets)
  if (state.status === "crashed") {
    ctx.save();
    if (state.hitStopTimer > 0.14) {
      ctx.fillStyle = "rgba(255, 255, 255, 0.16)";
      ctx.fillRect(0, 0, width, height);
    }
    const pad = 22;
    const arm = 26;
    ctx.strokeStyle = "rgba(255, 59, 48, 0.72)";
    ctx.lineWidth = 1.5;
    // Top-left
    ctx.beginPath();
    ctx.moveTo(pad, pad + arm);
    ctx.lineTo(pad, pad);
    ctx.lineTo(pad + arm, pad);
    // Top-right
    ctx.moveTo(width - pad - arm, pad);
    ctx.lineTo(width - pad, pad);
    ctx.lineTo(width - pad, pad + arm);
    // Bottom-left
    ctx.moveTo(pad, height - pad - arm);
    ctx.lineTo(pad, height - pad);
    ctx.lineTo(pad + arm, height - pad);
    // Bottom-right
    ctx.moveTo(width - pad - arm, height - pad);
    ctx.lineTo(width - pad, height - pad);
    ctx.lineTo(width - pad, height - pad - arm);
    ctx.stroke();
    ctx.restore();
  }


  // Non-blocking pit-wall telemetry flash on Gauntlet sector transition / repair / hit
  if (state.gauntlet && state.gauntlet.bannerText && state.gauntlet.bannerTimer > 0 && !replayWatermark) {
    ctx.save();
    const alpha = Math.min(1, state.gauntlet.bannerTimer / 0.45);
    ctx.globalAlpha = alpha;
    const text = state.gauntlet.bannerText;
    ctx.font = "bold 11px monospace";
    const tw = ctx.measureText(text).width;
    const bw = tw + 28;
    const bx = (width - bw) * 0.5;
    const by = 48;
    const isRepair = text.includes("REPAIRED");
    const isHit = text.includes("CHASSIS HIT");
    const accent = isRepair ? "#34D399" : isHit ? "#FF3B30" : "#FFB020";

    ctx.fillStyle = "rgba(11, 13, 16, 0.86)";
    ctx.strokeStyle = accent;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(bx, by, bw, 26, 4);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = accent;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(text, width * 0.5, by + 13);
    ctx.restore();
  }

  // Optional baked-in pit-wall telemetry header for Swarm Replay & 8s WebM Clip Export
  if (replayWatermark) {
    ctx.save();
    ctx.fillStyle = "rgba(11, 13, 16, 0.85)";
    ctx.fillRect(0, 0, width, 34);
    ctx.fillStyle = "rgba(255, 255, 255, 0.08)";
    ctx.fillRect(0, 34, width, 1);

    ctx.font = "bold 11px monospace";
    ctx.textBaseline = "middle";
    ctx.fillStyle = "#FF5500";
    ctx.fillText("● TURN ONE REPLAY", 14, 17);

    ctx.fillStyle = "#E8EBF0";
    ctx.fillText(replayWatermark.title.toUpperCase(), 148, 17);

    const stats = `P${String(replayWatermark.position).padStart(2, "0")}   T+ ${replayWatermark.time.toFixed(2)}s   ${replayWatermark.speedKmh} KPH`;
    ctx.textAlign = "right";
    ctx.fillStyle = "#FFB020";
    ctx.fillText(stats, width - 14, 17);
    ctx.restore();
  }
}
