import type {
  Archetype,
  ChalkArrow,
  CrashScar,
  GhostReplay,
  SimState,
  TrackDef,
} from "./types.ts";
import { drawCircuit, arcadeGround, DEFAULT_RENDER_OPTIONS, type RenderOptions } from "./circuitArt.ts";
import { RECOVERY_SECONDS,IMPACT_TINT_SECONDS } from "./arcade.ts";
import { drawCarBody, drawCarLights, drawContactShadow } from "./carArt.ts";

const PX_PER_METER = 13;

const TELEMETRY_COLORS: Record<Archetype, string> = {
  "early-braker": "#ff4d5a",
  "inside-divebomber": "#ffb020",
  "late-apex-weaver": "#ff9f1c",
  "spinout-hazard": "#ff6b35",
  "clean-leader": "#34d399",
};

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
  unlockedChalkS: number,
  inView: (x:number,y:number,r:number)=>boolean
): void {
  if (unlockedChalkS <= 0) return;

  ctx.save();
  for (const arrow of arrows) {
    if (arrow.startS > unlockedChalkS) continue;
    const visiblePts = arrow.points.filter((p) => p.s <= unlockedChalkS);
    if (visiblePts.length < 2 || !visiblePts.some(p=>inView(p.x,p.y,12))) continue;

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
  archetype: Archetype | "player" | "traffic",
  boostActive: boolean = false,
  light: number = 0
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

  drawCarBody(ctx, bodyColor, accentColor, archetype, isBraking, boostActive, light);
  ctx.restore();

  // Crisp upright monospace car number
  ctx.font = isPlayer ? "bold 1.2px monospace" : "bold 1.15px monospace";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "#FFFFFF";
  ctx.strokeStyle = "rgba(11, 13, 16, 0.85)";
  ctx.lineWidth = 0.26;
  if(isPlayer) {
    // Crisp player tag below the body, no black-on-black cockpit text.
    ctx.font = "bold 1.0px monospace";
    ctx.strokeText(label, 0, 3.1);
    ctx.fillText(label, 0, 3.1);
  } else {
    ctx.strokeText(label, 0, 0.04);ctx.fillText(label, 0, 0.04);
  }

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
  replayWatermark?: { title: string; speedKmh: number; time: number; position: number },
  options: RenderOptions = DEFAULT_RENDER_OPTIONS,
  reviewImpact?: import("./types.ts").CrashInfo,
  pitMark?: import("./pitWall.ts").PitWorldMark
): void {
  // Matte carbon-slate surround
  ctx.fillStyle = arcadeGround(state.track);
  ctx.fillRect(0, 0, width, height);

  ctx.save();

  let shakeX = 0;
  let shakeY = 0;
  if (!options.reducedMotion && state.crash?.culpritArchetype !== "pace" && state.camera.shakeTimer > 0) {
    const mag = state.camera.shakeIntensity * (state.camera.shakeTimer / 0.28);
    shakeX = Math.sin(state.camera.shakeTimer * 95) * mag;
    shakeY = Math.cos(state.camera.shakeTimer * 120) * mag;
  }

  const scale =
    PX_PER_METER *
    state.camera.zoom *
    Math.min(1.15, Math.max(0.75, Math.min(width, height) / 720));
  const anchorY = Math.min(height * 0.74, height - Math.max(55,5.5*scale) - (state.player.y-state.camera.y)*scale);
  ctx.translate(width * 0.5 + shakeX, anchorY + shakeY);
  ctx.scale(scale, scale);
  ctx.translate(-state.camera.x, -state.camera.y);

  // 1. Track surface, floodlights, curbs, distance boards, finish gantry
  drawCircuit(ctx, state.track, options.quality,state.player.s);

  // Emission belongs below telemetry and solid cars, so clues stay legible.
  const inView = (x:number,y:number,r:number) =>
    Math.abs(x-state.camera.x) < width/(2*scale)+r &&
    y > state.camera.y-anchorY/scale-r &&
    y < state.camera.y+(height-anchorY)/scale+r;
  const visibleCars=[...state.aiCars,...(state.arcade?.trafficCars??[])].filter(car=>inView(car.x,car.y,27));
  for (const car of visibleCars) {
    drawCarLights(ctx,car.x,car.y,car.heading,car.isBraking,false,state.track.isWet);
  }
  drawCarLights(ctx,state.player.x,state.player.y,state.player.heading,state.player.isBraking,true,state.track.isWet);
  for(const car of visibleCars)drawContactShadow(ctx,car.x,car.y,car.heading);
  drawContactShadow(ctx,state.player.x,state.player.y,state.player.heading);
  const lamp = (s:number) => {
    const phase=((s+28)%35+35)%35;
    return Math.exp(-Math.pow(Math.min(phase,35-phase)/10,2));
  };
  // 2. Permanent crash scars (dark rubber skidmarks + X1/X2/X3 markers)
  drawCrashScars(ctx, [...crashScars,...(state.arcade?.scars??[])]);

  // 3. Previous best subtle reference line
  drawBestLine(ctx, bestPath);

  // 4. Burned phosphor-amber telemetry vectors (unlocked on crash, or dynamic 200m preview in Gauntlet)
  const effectiveChalkS = state.gauntlet ? state.player.s + 205 : unlockedChalkS;
  drawTelemetryVectors(ctx, state.chalkArrows, effectiveChalkS, inView);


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
  for (const car of visibleCars) {
    drawSculptedCar(
      ctx,
      car.x,
      car.y,
      car.heading,
      car.color,
      car.accent,
      car.traffic?"T":String(car.id),
      car.isBraking,
      false,
      car.isSpinning,
      car.traffic?"traffic":car.archetype,
      false,
      lamp(car.s)
    );
    // Tell before movement, and brake lights plus a short label on the reacting car.
    if (car.defending || car.reactionBrake) {
      const label = car.defending ? (car.defending < 0 ? "← DEFEND" : "DEFEND →") : "BRAKING";
      ctx.save();
      ctx.translate(car.x, car.y - 3.2);
      ctx.font = "bold 1.35px monospace";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillStyle = "rgba(9,13,18,.94)";
      const w = ctx.measureText(label).width + 1.1;
      ctx.fillRect(-w/2,-.9,w,1.8);
      ctx.fillStyle = car.defending ? "#ffcf70" : "#ff9292";
      ctx.fillText(label,0,0);
      ctx.restore();
    }
  }

  // 8. Player Car (with 1.2s invulnerability flicker + cyan shield ring in Gauntlet)
  const isInvuln = Boolean((state.gauntlet?.invulnTimer??0)>0 || (state.arcade?.invulnTimer??0)>0);
  const flickerHide = !state.arcade && !options.reducedMotion && isInvuln && Math.floor(state.tick / 4) % 2 === 1;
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
    state.player.boostTimer > 0,
    lamp(state.player.s)
  );
  if (isInvuln) {
    ctx.strokeStyle = "rgba(34, 211, 238, 0.7)";
    ctx.lineWidth = 0.22;
    ctx.beginPath();
    ctx.arc(state.player.x, state.player.y, 2.75, 0, Math.PI * 2);
    ctx.stroke();
    if(state.arcade && !options.reducedMotion && state.arcade.invulnTimer>RECOVERY_SECONDS-IMPACT_TINT_SECONDS){
      ctx.strokeStyle="#fff4c6";ctx.lineWidth=.38;ctx.beginPath();ctx.arc(state.player.x,state.player.y,2.2,0,Math.PI*2);ctx.stroke();
    }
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

  // During the half-speed review highlight the actual involved rival or barrier contact.
  if (reviewImpact) {
    const car=state.aiCars.find(candidate=>candidate.id===reviewImpact.culpritCarId);
    const focus=car??reviewImpact;
    ctx.save();
    ctx.translate(focus.x,focus.y);
    ctx.strokeStyle="#ffb020";ctx.lineWidth=.25;
    ctx.setLineDash([.65,.35]);
    ctx.beginPath();ctx.arc(0,0,3.05,0,Math.PI*2);ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();
  }
  if(pitMark && inView(pitMark.x,pitMark.y,10)){
    ctx.save();ctx.translate(pitMark.x,pitMark.y);ctx.strokeStyle="#38bdf8";ctx.lineWidth=.25;
    ctx.setLineDash([.45,.35]);ctx.beginPath();ctx.arc(0,0,2.8,0,Math.PI*2);ctx.stroke();ctx.setLineDash([]);
    ctx.fillStyle="#071a25";ctx.fillRect(-4.5,-4.7,9,1.5);ctx.fillStyle="#7dd3fc";
    ctx.font="bold 1.0px monospace";ctx.textAlign="center";ctx.textBaseline="middle";
    ctx.fillText(pitMark.action==="brake"?"BRAKE HERE":pitMark.action==="left"?"← LEFT HERE":"RIGHT HERE →",0,-3.95);ctx.restore();
  }
  // 10. Precision Impact Reticle & Crash Sparks
  if (state.status === "crashed" && state.crash && state.crash.culpritArchetype !== "pace") {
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

    const phase=1-Math.min(1,state.hitStopTimer/.18);
    if(state.hitStopTimer>0 && !options.reducedMotion){
      const flare=ctx.createRadialGradient(0,0,.1,0,0,4.6);
      flare.addColorStop(0,`rgba(255,214,160,${.38*(1-phase)})`);
      flare.addColorStop(1,"rgba(255,100,35,0)");
      ctx.fillStyle=flare;ctx.fillRect(-5,-5,10,10);
      ctx.globalAlpha=1-phase*.75;
      for (let i=0;i<(options.quality==="low"?8:18);i++){
        const ang=i*2.39996+.25,dist=.6+phase*(2.8+(i%5)*.6),len=1.1*(1-phase)+.25;
        ctx.strokeStyle=i%3===0?"#fff4d6":i%3===1?"#ffb56a":"#ff6535";
        ctx.lineWidth=.13+(i%3)*.035;
        ctx.beginPath();ctx.moveTo(Math.cos(ang)*dist,Math.sin(ang)*dist);
        ctx.lineTo(Math.cos(ang)*(dist+len),Math.sin(ang)*(dist+len));ctx.stroke();
      }
    }
    ctx.restore();
  }

  ctx.restore();

  // Screen-space atmospheric & optical telemetry overlays

  // Peripheral contrast is baked into the terrain; no full-screen vignette pass.

  // Fine diagonal rain streaks on Rainy Chicane
  if (state.track.isWet) {
    ctx.save();
    ctx.strokeStyle = "rgba(186, 224, 255, 0.16)";
    ctx.lineWidth = 1.1;
    const t = options.reducedMotion ? 0 : state.time * 460;
    for (let i = 0; i < (options.quality === "low" ? 20 : 52); i++) {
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
  if (!options.reducedMotion && state.player.boostTimer > 0 && state.status === "running") {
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
  if (state.status === "crashed" && state.crash?.culpritArchetype !== "pace") {
    ctx.save();
    if (!options.reducedMotion && state.hitStopTimer > 0.14) {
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
