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

const CHALK_COLORS: Record<Archetype, string> = {
  "early-braker": "#ff5d67",
  "inside-divebomber": "#ff922b",
  "late-apex-weaver": "#22d3ee",
  "spinout-hazard": "#f472b6",
  "clean-leader": "#4ade80",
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
  ctx.beginPath();
  for (let i = 0; i < samples.length; i += 2) {
    const s = samples[i];
    const nx = -Math.sin(s.heading);
    const ny = Math.cos(s.heading);
    const x = s.x - nx * (s.halfWidth + 3.2);
    const y = s.y - ny * (s.halfWidth + 3.2);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  for (let i = samples.length - 1; i >= 0; i -= 2) {
    const s = samples[i];
    const nx = -Math.sin(s.heading);
    const ny = Math.cos(s.heading);
    ctx.lineTo(s.x + nx * (s.halfWidth + 3.2), s.y + ny * (s.halfWidth + 3.2));
  }
  ctx.closePath();
  ctx.fillStyle = track.isWet ? "#121a21" : "#1f242b";
  ctx.fill();

  ctx.beginPath();
  for (let i = 0; i < leftEdge.length; i++) {
    if (i === 0) ctx.moveTo(leftEdge[i].x, leftEdge[i].y);
    else ctx.lineTo(leftEdge[i].x, leftEdge[i].y);
  }
  for (let i = rightEdge.length - 1; i >= 0; i--) {
    ctx.lineTo(rightEdge[i].x, rightEdge[i].y);
  }
  ctx.closePath();
  ctx.fillStyle = track.isWet ? "#131922" : "#1c1f26";
  ctx.fill();

  ctx.beginPath();
  for (let i = 0; i < samples.length; i += 4) {
    const s = samples[i];
    if (i === 0) ctx.moveTo(s.x, s.y);
    else ctx.lineTo(s.x, s.y);
  }
  ctx.strokeStyle = track.isWet ? "rgba(120, 175, 220, 0.09)" : "rgba(255, 255, 255, 0.035)";
  ctx.lineWidth = 6.5;
  ctx.stroke();

  ctx.beginPath();
  for (let i = 0; i < samples.length; i += 4) {
    const s = samples[i];
    if (i === 0) ctx.moveTo(s.x, s.y);
    else ctx.lineTo(s.x, s.y);
  }
  ctx.setLineDash([4, 8]);
  ctx.strokeStyle = "rgba(255, 255, 255, 0.09)";
  ctx.lineWidth = 0.25;
  ctx.stroke();
  ctx.setLineDash([]);

  for (let i = 0; i < samples.length - 4; i += 4) {
    const s0 = samples[i];
    const s1 = samples[i + 4];
    if (Math.abs(s0.curvature) < 0.003) continue;
    const isRed = Math.floor(i / 4) % 2 === 0;
    const curbColor = isRed ? "#e5484d" : "#f1f5f9";
    for (const side of [-1, 1] as const) {
      const nx0 = -Math.sin(s0.heading) * side;
      const ny0 = Math.cos(s0.heading) * side;
      const nx1 = -Math.sin(s1.heading) * side;
      const ny1 = Math.cos(s1.heading) * side;
      ctx.beginPath();
      ctx.moveTo(s0.x + nx0 * (s0.halfWidth + 0.45), s0.y + ny0 * (s0.halfWidth + 0.45));
      ctx.lineTo(s1.x + nx1 * (s1.halfWidth + 0.45), s1.y + ny1 * (s1.halfWidth + 0.45));
      ctx.strokeStyle = curbColor;
      ctx.lineWidth = 1.05;
      ctx.stroke();
    }
  }

  ctx.beginPath();
  for (let i = 0; i < leftEdge.length; i++) {
    if (i === 0) ctx.moveTo(leftEdge[i].x, leftEdge[i].y);
    else ctx.lineTo(leftEdge[i].x, leftEdge[i].y);
  }
  ctx.strokeStyle = "rgba(241, 245, 249, 0.85)";
  ctx.lineWidth = 0.35;
  ctx.stroke();

  ctx.beginPath();
  for (let i = 0; i < rightEdge.length; i++) {
    if (i === 0) ctx.moveTo(rightEdge[i].x, rightEdge[i].y);
    else ctx.lineTo(rightEdge[i].x, rightEdge[i].y);
  }
  ctx.stroke();

  const boards = [
    { s: track.apexS - 150, label: "150" },
    { s: track.apexS - 100, label: "100" },
    { s: track.apexS - 50, label: "50" },
  ];
  for (const b of boards) {
    if (b.s < 20) continue;
    const w = trackToWorld(track, b.s, -(trackToWorld(track, b.s, 0).halfWidth + 2.3));
    ctx.save();
    ctx.translate(w.x, w.y);
    ctx.fillStyle = "#f8fafc";
    ctx.fillRect(-1.7, -0.9, 3.4, 1.8);
    ctx.fillStyle = "#0f172a";
    ctx.font = "bold 1.2px monospace";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(b.label, 0, 0.1);
    ctx.restore();
  }

  const fin = trackToWorld(track, track.finishS, 0);
  const squares = 14;
  const sqW = (fin.halfWidth * 2) / squares;
  ctx.save();
  ctx.translate(fin.x, fin.y);
  ctx.rotate(fin.heading + Math.PI / 2);
  for (let row = 0; row < 2; row++) {
    for (let col = 0; col < squares; col++) {
      ctx.fillStyle = (row + col) % 2 === 0 ? "#ffffff" : "#111318";
      ctx.fillRect(-fin.halfWidth + col * sqW, -1.2 + row * 1.2, sqW, 1.2);
    }
  }
  ctx.restore();
  ctx.restore();
}

function drawCrashScars(ctx: CanvasRenderingContext2D, scars: CrashScar[]): void {
  if (scars.length === 0) return;

  ctx.save();
  for (const scar of scars) {
    // Dual dark rubber skidmarks leading into crash site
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
        ctx.strokeStyle = "rgba(8, 10, 14, 0.65)";
        ctx.lineWidth = 0.42;
        ctx.lineCap = "round";
        ctx.stroke();
      }
    }

    // Numbered chalk X marker at crash coordinates
    ctx.save();
    ctx.translate(scar.x, scar.y);
    ctx.strokeStyle = "rgba(251, 113, 133, 0.78)";
    ctx.lineWidth = 0.34;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(-1.15, -1.15);
    ctx.lineTo(1.15, 1.15);
    ctx.moveTo(1.15, -1.15);
    ctx.lineTo(-1.15, 1.15);
    ctx.stroke();

    // Subtle numbered chalk badge beside X
    ctx.fillStyle = "rgba(15, 18, 24, 0.85)";
    ctx.beginPath();
    ctx.arc(1.75, -1.45, 0.95, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "rgba(251, 113, 133, 0.75)";
    ctx.lineWidth = 0.16;
    ctx.stroke();

    ctx.fillStyle = "#fda4af";
    ctx.font = "bold 1.1px monospace";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(String(scar.attemptNumber), 1.75, -1.4);
    ctx.restore();
  }
  ctx.restore();
}

function drawChalkArrows(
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

    const color = CHALK_COLORS[arrow.archetype];
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.globalAlpha = 0.72;
    ctx.lineWidth = arrow.archetype === "clean-leader" ? 0.32 : 0.55;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";

    if (arrow.archetype === "early-braker") {
      ctx.setLineDash([1.1, 0.9]);
    } else if (arrow.archetype === "late-apex-weaver") {
      ctx.setLineDash([1.8, 0.9]);
    } else if (arrow.archetype === "clean-leader") {
      ctx.setLineDash([2.2, 1.6]);
    } else {
      ctx.setLineDash([]);
    }

    ctx.beginPath();
    visiblePts.forEach((p, idx) => {
      if (idx === 0) ctx.moveTo(p.x, p.y);
      else ctx.lineTo(p.x, p.y);
    });
    ctx.stroke();
    ctx.setLineDash([]);

    const p1 = visiblePts[visiblePts.length - 2];
    const p2 = visiblePts[visiblePts.length - 1];
    const ang = Math.atan2(p2.y - p1.y, p2.x - p1.x);
    ctx.save();
    ctx.translate(p2.x, p2.y);
    ctx.rotate(ang);
    ctx.beginPath();
    ctx.moveTo(0.8, 0);
    ctx.lineTo(-1.1, -0.85);
    ctx.lineTo(-1.1, 0.85);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    if (arrow.archetype === "spinout-hazard" && visiblePts.length >= 4) {
      const mid = visiblePts[Math.floor(visiblePts.length / 2)];
      ctx.save();
      ctx.translate(mid.x, mid.y);
      ctx.lineWidth = 0.4;
      ctx.beginPath();
      ctx.arc(0, 0, 1.6, 0, Math.PI * 1.45);
      ctx.stroke();
      ctx.restore();
    }

    const first = visiblePts[0];
    ctx.save();
    ctx.translate(first.x, first.y);
    ctx.globalAlpha = 0.88;
    ctx.font = "bold 1.35px monospace";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = color;
    ctx.fillText(arrow.label, 0, -1.5);
    ctx.restore();
  }
  ctx.restore();
}

function drawGhostLine(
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
  ctx.strokeStyle = "rgba(163, 230, 53, 0.34)";
  ctx.lineWidth = 0.45;
  ctx.setLineDash([1.6, 1.4]);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.restore();
}

function drawGhostCar(
  ctx: CanvasRenderingContext2D,
  ghost: GhostReplay,
  tick: number
): void {
  if (ghost.frames.length === 0) return;
  const pastEnd = tick - (ghost.frames.length - 1);
  if (ghost.kind === "attempt" && pastEnd > 24) return;

  const frameIdx = Math.max(0, Math.min(tick, ghost.frames.length - 1));
  const frame = ghost.frames[frameIdx];

  const isChallenger = ghost.kind === "challenger";
  let alpha = isChallenger ? 0.68 : 0.36;
  if (ghost.kind === "attempt" && pastEnd > 0) {
    alpha *= Math.max(0, 1 - pastEnd / 24);
  }

  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(frame.x, frame.y);

  ctx.save();
  ctx.rotate(frame.heading);

  if (isChallenger) {
    ctx.shadowColor = "rgba(56, 189, 248, 0.7)";
    ctx.shadowBlur = 1.6;
    // Translucent cyan chassis with crisp gold telemetry outline
    ctx.fillStyle = "rgba(56, 189, 248, 0.38)";
    ctx.strokeStyle = "#facc15";
    ctx.lineWidth = 0.24;
    ctx.beginPath();
    ctx.roundRect(-2.15, -0.96, 4.35, 1.92, 0.45);
    ctx.fill();
    ctx.stroke();

    // Gold front wing
    ctx.fillStyle = "#facc15";
    ctx.fillRect(1.75, -1.1, 0.48, 2.2);
  } else {
    ctx.fillStyle = "rgba(163, 230, 53, 0.35)";
    ctx.strokeStyle = "rgba(217, 249, 157, 0.85)";
    ctx.lineWidth = 0.18;
    ctx.beginPath();
    ctx.roundRect(-2.15, -0.96, 4.35, 1.92, 0.45);
    ctx.fill();
    ctx.stroke();
  }

  ctx.restore();

  // Ghost tag (#1, #2, or VS)
  ctx.font = isChallenger ? "bold 1.25px monospace" : "bold 1.15px monospace";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = isChallenger ? "#fef08a" : "#ecfccb";
  ctx.fillText(ghost.label, 0, -1.85);

  ctx.restore();
}

function drawCar(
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
  boostActive: boolean = false
): void {
  ctx.save();
  ctx.translate(x, y);

  if (isSpinning) {
    ctx.save();
    ctx.fillStyle = "rgba(226, 232, 240, 0.22)";
    ctx.beginPath();
    ctx.arc(0, 0, 2.7, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  ctx.save();
  ctx.rotate(heading);

  // Slipstream near-miss boost speed streaks
  if (isPlayer && boostActive) {
    ctx.save();
    ctx.strokeStyle = "rgba(250, 204, 21, 0.85)";
    ctx.lineWidth = 0.24;
    ctx.beginPath();
    ctx.moveTo(-2.5, -0.8);
    ctx.lineTo(-5.8, -0.8);
    ctx.moveTo(-2.5, 0);
    ctx.lineTo(-6.8, 0);
    ctx.moveTo(-2.5, 0.8);
    ctx.lineTo(-5.8, 0.8);
    ctx.stroke();
    ctx.restore();
  }

  if (isPlayer) {
    ctx.shadowColor = boostActive
      ? "rgba(250, 204, 21, 0.85)"
      : "rgba(163, 230, 53, 0.55)";
    ctx.shadowBlur = boostActive ? 2.2 : 1.4;
  }

  ctx.fillStyle = "#090b0f";
  ctx.fillRect(0.85, -1.2, 0.95, 0.42);
  ctx.fillRect(0.85, 0.78, 0.95, 0.42);
  ctx.fillRect(-1.75, -1.22, 1.05, 0.46);
  ctx.fillRect(-1.75, 0.76, 1.05, 0.46);

  ctx.fillStyle = bodyColor;
  ctx.beginPath();
  ctx.roundRect(-2.15, -0.96, 4.35, 1.92, 0.45);
  ctx.fill();

  ctx.fillStyle = boostActive ? "#facc15" : accentColor;
  ctx.fillRect(1.75, -1.1, 0.48, 2.2);

  ctx.fillStyle = "#111318";
  ctx.fillRect(-2.28, -1.05, 0.45, 2.1);

  ctx.fillStyle = "#0f172a";
  ctx.beginPath();
  ctx.roundRect(-0.65, -0.46, 1.25, 0.92, 0.32);
  ctx.fill();

  if (isBraking) {
    ctx.shadowColor = "#ff2e3b";
    ctx.shadowBlur = 1.5;
    ctx.fillStyle = "#ff3b47";
    ctx.fillRect(-2.35, -0.78, 0.25, 0.5);
    ctx.fillRect(-2.35, 0.28, 0.25, 0.5);
  }

  ctx.restore();

  ctx.font = isPlayer ? "bold 1.35px monospace" : "bold 1.25px monospace";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = isPlayer ? "#0a0d0a" : "#ffffff";
  ctx.strokeStyle = "rgba(0,0,0,0.75)";
  ctx.lineWidth = 0.28;
  if (!isPlayer) ctx.strokeText(label, 0, 0.05);
  ctx.fillText(label, 0, 0.05);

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
  challengerGhost: GhostReplay | null
): void {
  ctx.fillStyle = state.track.isWet ? "#090e14" : "#101318";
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

  // 1. Track surface, curbs, finish line
  drawTrackSurface(ctx, state.track);

  // 2. Permanent crash scars (skidmarks + numbered chalk X markers)
  drawCrashScars(ctx, crashScars);

  // 3. Previous best ghost line
  drawGhostLine(ctx, bestPath);

  // 4. Crash-unlocked asphalt intent chalk arrows
  drawChalkArrows(ctx, state.chalkArrows, unlockedChalkS);

  // 5. Multi-attempt ghost pack (if toggled ON) + Challenger Ghost (?ghost=...)
  if (showAttemptGhosts) {
    for (const ghost of attemptGhosts) {
      drawGhostCar(ctx, ghost, state.tick);
    }
  }
  if (challengerGhost) {
    drawGhostCar(ctx, challengerGhost, state.tick);
  }

  // 6. 15 AI Cars
  for (const car of state.aiCars as AiCarState[]) {
    drawCar(
      ctx,
      car.x,
      car.y,
      car.heading,
      car.color,
      car.accent,
      String(car.id),
      car.isBraking,
      false,
      car.isSpinning
    );
  }

  // 7. Player Car
  drawCar(
    ctx,
    state.player.x,
    state.player.y,
    state.player.heading,
    "#a3e635",
    "#f7fee7",
    "YOU",
    state.player.isBraking,
    true,
    false,
    state.player.boostTimer > 0
  );

  // 8. Near-miss golden spark bursts
  for (const ev of state.nearMissEvents) {
    const age = state.tick - ev.tick;
    if (age < 0 || age > 18) continue;
    const progress = age / 18;
    ctx.save();
    ctx.translate(ev.x, ev.y);
    ctx.globalAlpha = 1 - progress;
    for (let i = 0; i < 8; i++) {
      const ang = (Math.PI * 2 * i) / 8 + progress * 0.6;
      const r0 = 0.3 + progress * 0.6;
      const r1 = 1.2 + progress * 1.9;
      ctx.strokeStyle = i % 2 === 0 ? "#fde047" : "#ffffff";
      ctx.lineWidth = 0.22;
      ctx.beginPath();
      ctx.moveTo(Math.cos(ang) * r0, Math.sin(ang) * r0);
      ctx.lineTo(Math.cos(ang) * r1, Math.sin(ang) * r1);
      ctx.stroke();
    }
    ctx.restore();
  }

  // 9. Crash spark burst
  if (state.status === "crashed" && state.crash) {
    ctx.save();
    ctx.translate(state.crash.x, state.crash.y);
    for (let i = 0; i < 12; i++) {
      const ang = (Math.PI * 2 * i) / 12 + 0.25;
      const len = 1.6 + (i % 3) * 1.1;
      ctx.strokeStyle = i % 2 === 0 ? "#facc15" : "#fb7185";
      ctx.lineWidth = 0.25;
      ctx.beginPath();
      ctx.moveTo(Math.cos(ang) * 0.4, Math.sin(ang) * 0.4);
      ctx.lineTo(Math.cos(ang) * len, Math.sin(ang) * len);
      ctx.stroke();
    }
    ctx.restore();
  }

  ctx.restore();

  if (state.track.isWet) {
    ctx.save();
    ctx.strokeStyle = "rgba(148, 197, 255, 0.16)";
    ctx.lineWidth = 1.2;
    const t = state.time * 420;
    for (let i = 0; i < 42; i++) {
      const rx = ((i * 97 + t * 0.35) % (width + 80)) - 40;
      const ry = ((i * 151 + t) % (height + 80)) - 40;
      ctx.beginPath();
      ctx.moveTo(rx, ry);
      ctx.lineTo(rx - 6, ry + 18);
      ctx.stroke();
    }
    ctx.restore();
  }
}
