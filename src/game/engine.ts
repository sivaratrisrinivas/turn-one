import type {
  AiCarSpec,
  AiCarState,
  Archetype,
  ChainReactionIncident,
  ChalkArrow,
  CrashInfo,
  GameMode,
  GauntletState,
  RaceRules,
  GhostFrame,
  InputState,
  LaunchQuality,
  SimState,
  TrackDef,
} from "./types.ts";
import { createPrng, randRange } from "./prng.ts";
import { CHAMPIONSHIP_TRACK_IDS, getModeTrack, getTrack, sampleTrack, trackToWorld } from "./tracks.ts";
import { LEAGUE_CHAPTERS, LEAGUE_RIVALS } from "./league.ts";
import { ARCADE_TELL_TICKS, createArcadeRun, recoverArcadeImpact, updateArcadeTraffic, updateHunter } from "./arcade.ts";
import { isArcadeMode, hasReactivePack, isTacticalMode } from "./dailyRules.ts";
import { smoothstep, waypointAt, type Waypoint } from "./waypoints.ts";
import { progressiveStage } from "./raceStages.ts";
import { reactToApproach } from "./reactivePack.ts";
import { packInput, unpackInput } from "./ghostCodec.ts";

export const DT = 1 / 60;
export const HIT_STOP_SECONDS = 0.18;
export const TURN_GRACE_SECONDS = 0.12;
export const NEAR_MISS_BOOST_SECONDS = 0.35;
export const NEAR_MISS_BAND_METERS = 1.15;
export const MAX_ATTEMPTS = 6;
export const GAUNTLET_MAX_LIVES = 3;
export const GAUNTLET_INVULN_SECONDS = 1.2;
export const GAUNTLET_MAX_PACE = 1.65;

const PLAYER_START_V = 50; // m/s (~180 km/h rolling Turn-1 launch)
const PLAYER_MAX_V = 73; // m/s (~263 km/h)
const PLAYER_BOOST_BONUS_V = 7.5; // m/s (~+27 km/h brief slipstream kick)
const PLAYER_MIN_V = 25; // m/s (~90 km/h)
const CAR_HALF_LENGTH = 2.05;
const CAR_HALF_WIDTH = 0.96;

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

interface SafeProfile {
  waypoints: [Waypoint, ...Waypoint[]];
  evalAtS: (s: number) => { d: number; targetV: number };
  evalAtTime: (t: number) => { s: number; d: number; v: number };
}

function buildSafeCorridor(track: TrackDef, rng: () => number): SafeProfile {
  const d1 = (rng() < 0.5 ? -1 : 1) * randRange(rng, 2.4, 4.2);
  const d2 = -Math.sign(d1) * randRange(rng, 2.2, 4.0);
  const d3 = (rng() < 0.5 ? -1 : 1) * randRange(rng, 2.0, 3.6);
  const d4 = -Math.sign(d3) * randRange(rng, 1.8, 3.4);

  const waypoints: [Waypoint, ...Waypoint[]] = [
    { s: 0, d: 0, targetV: 66 },
    { s: 75, d: d1, targetV: 71 },
    { s: 155, d: d2, targetV: 68 },
    { s: track.apexS, d: d3, targetV: track.isWet ? 49 : 53 },
    { s: track.apexS + 95, d: d4, targetV: 63 },
  ];
  if (track.sectors) {
    // Repeat the learnable motif, with brake points and safe lateral setup for each corner.
    for (const sector of track.sectors.slice(1)) {
      const a = (rng() < .5 ? -1 : 1) * randRange(rng,2,3.6);
      waypoints.push(
        { s: sector.startS + 25, d: a * .35, targetV: 71 },
        { s: sector.apexS - 60, d: -a, targetV: 68 },
        { s: sector.apexS, d: a, targetV: sector.targetV },
        { s: sector.apexS + 120, d: -a*.85, targetV: 63 },
        { s: sector.endS - 25, d: a*.25, targetV: 71 },
      );
    }
  }
  waypoints.push({ s: track.finishS + 30, d: d4*.5, targetV: 71 });

  for (const wp of waypoints) {
    const hw = sampleTrack(track, wp.s).halfWidth;
    wp.d = clamp(wp.d, -(hw - 2.9), hw - 2.9);
    // Keep safe corridor cleanly off any oil patch
    if (track.oilPatch && wp.s >= track.oilPatch.startS - 15 && wp.s <= track.oilPatch.endS + 15) {
      const distOil = wp.d - track.oilPatch.dCenter;
      if (Math.abs(distOil) < track.oilPatch.halfWidth + 1.2) {
        wp.d = clamp(
          track.oilPatch.dCenter - Math.sign(track.oilPatch.dCenter || 1) * (track.oilPatch.halfWidth + 2.2),
          -(hw - 2.9),
          hw - 2.9
        );
      }
    }
  }

  const evalAtS = (s: number) => {
    const {d, targetV} = waypointAt(waypoints, s);
    return {d, targetV};
  };

  const timeline: { s: number; d: number; v: number }[] = [];
  let s = 0;
  let v = PLAYER_START_V;
  for (let tick = 0; tick <= ((track.sectors?.length??0)>3 ? 7200 : track.sectors ? 2400 : 660); tick++) {
    const ref = evalAtS(s);
    if (v < ref.targetV) {
      v = Math.min(ref.targetV, v + 22 * track.grip * DT);
    } else if (v > ref.targetV + 1.5) {
      v = Math.max(ref.targetV, v - 38 * track.grip * DT);
    }
    timeline.push({ s, d: ref.d, v });
    s += v * DT;
  }

  function evalAtTime(t: number): { s: number; d: number; v: number } {
    const idx = clamp(Math.round(t / DT), 0, timeline.length - 1);
    return timeline[idx];
  }

  return { waypoints, evalAtS, evalAtTime };
}

function buildAiSpecs(
  track: TrackDef,
  rng: () => number,
  safe: SafeProfile,
  leagueFocus?: Archetype | null
): { specs: AiCarSpec[]; chainReaction: ChainReactionIncident | null } {
  const pool: Archetype[] = [
    "early-braker",
    "early-braker",
    "early-braker",
    "inside-divebomber",
    "inside-divebomber",
    "inside-divebomber",
    "late-apex-weaver",
    "late-apex-weaver",
    "late-apex-weaver",
    "spinout-hazard",
    "spinout-hazard",
    "spinout-hazard",
    "clean-leader",
    "clean-leader",
  ];

  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = pool[i];
    pool[i] = pool[j];
    pool[j] = tmp;
  }

  const specs: AiCarSpec[] = [];

  for (let id = 1; id <= 15; id++) {
    // Named league rivals retain their habits throughout the campaign.
    // Supporting cars reinforce the chapter lesson; legacy modes stay unchanged.
    const archetype: Archetype = id === 1 ? "clean-leader"
      : leagueFocus !== undefined ? (LEAGUE_RIVALS[id] ?? (leagueFocus && [14,12,10].includes(id) ? leagueFocus : leagueFocus === null ? pool[id - 2] : "clean-leader"))
      : pool[id - 2];

    const rankFromBack = 16 - id;
    const s0 = 17 + rankFromBack * 11.0 + randRange(rng, -1.0, 1.0);

    const targetFinishT = id === 1 ? 8.15 : 8.35 + (id - 1) * 0.16 + randRange(rng, -0.05, 0.05);
    // Spread passes throughout the full daily, not just the opening straight.
    const long=(track.sectors?.length??0)>3;
    const desiredPassT = long ? 3+(15-id)*((track.finishS/65*.91-3)/14) : 2.0 + (15-id) * 1.29;
    const passTarget = safe.evalAtTime(desiredPassT);
    const longPace=track.isWet?65.2:66.25;
    const loss=archetype==="early-braker"?10.5:archetype==="spinout-hazard"?12:0;
    const baseSpeed = long ? Math.max(30,longPace-(s0-loss)/desiredPassT)
      : track.sectors ? Math.max(30, (passTarget.s - s0) / desiredPassT) : (track.finishS - s0) / targetFinishT;

    const passRef = long
      ? {s:longPace*desiredPassT,...safe.evalAtS(longPace*desiredPassT)}
      : closestPass(safe, track.sectors ? 1920 : 560, s0, baseSpeed, archetype);
    const passHw = sampleTrack(track, passRef.s).halfWidth;

    const roomRight = passHw - 1.5 - passRef.d;
    const roomLeft = passRef.d - (-(passHw - 1.5));
    let targetSide: -1 | 1;
    if (roomRight > roomLeft + 1.0) {
      targetSide = 1;
    } else if (roomLeft > roomRight + 1.0) {
      targetSide = -1;
    } else {
      targetSide = rng() < 0.5 ? -1 : 1;
    }

    const minClearance = archetype === "spinout-hazard" ? 4.3 : 3.8;
    let dTarget = clamp(
      passRef.d + targetSide * (minClearance + randRange(rng, 0.2, 1.4)),
      -(passHw - 1.5),
      passHw - 1.5
    );

    const initialOffset: Record<Archetype, readonly [number,number]> = {
      "inside-divebomber":[2.2,3.6], "late-apex-weaver":[2,3.4], "spinout-hazard":[1,2.2],
      "early-braker":[-.7,.7], "clean-leader":[-.7,.7],
    };
    const [lo,hi] = initialOffset[archetype];
    const direction = lo < 0 ? 1 : targetSide;
    let d0 = clamp(dTarget + direction*randRange(rng,lo,hi), -(passHw-1.5), passHw-1.5);
    if (archetype === "inside-divebomber" && Math.abs(d0-dTarget)<1.8) {
      d0 = clamp(dTarget-targetSide*2.2, -(passHw-1.5), passHw-1.5);
    }

    if (id >= 14 && Math.abs(d0) < 2.6) {
      d0 = targetSide * 3.6;
    }

    const eventDuration = archetype === "spinout-hazard" ? 1.35 : 0.95;
    const eventS = clamp(passRef.s - baseSpeed * 0.75, 22, track.finishS - 35);
    const spinDir: -1 | 1 = targetSide;

    const spec: AiCarSpec = {
      id,
      archetype,
      s0,
      baseSpeed,
      d0,
      dTarget,
      eventS,
      eventDuration,
      spinDir,
      ...(track.sectors ? { corridor:{side:targetSide,waypoints:safe.waypoints} } : {}),
    };

    auditCorridorClearance(track, spec, safe, passRef.s, targetSide);
    specs.push(spec);
  }

  // Script deterministic mid-pack chain-reaction incident on eligible circuits
  let chainReaction: ChainReactionIncident | null = null;
  if (track.hasChainReaction) {
    const culprit = specs.find((s) => s.id === 6);
    const victim = specs.find((s) => s.id === 7);
    if (culprit && victim) {
      const triggerTime = 2.95;
      const cState = evaluateAiCar(track, culprit, triggerTime);
      const refAtTrigger = safe.evalAtTime(triggerTime);
      // Deflect victim away from safe corridor (toward the outer barrier on its side)
      const awaySign = cState.d >= refAtTrigger.d ? 1 : -1;
      const deflectionD = awaySign * 2.2;
      victim.chainReaction = {time: triggerTime, deflectD: deflectionD};
      // Re-audit victim so deflection never violates safe corridor
      auditCorridorClearance(track, victim, safe, cState.s, awaySign);
      const vImpact = evaluateAiCar(track, victim, triggerTime);
      chainReaction = {
        triggerTime,
        triggerS: vImpact.s,
        culpritCarId: culprit.id,
        victimCarId: victim.id,
        impactX: vImpact.x,
        impactY: vImpact.y,
        deflectionD,
        label: `⚠ INCIDENT @ ${triggerTime.toFixed(1)}S · #${culprit.id} × #${victim.id}`,
      };
    }
  }

  return { specs, chainReaction };
}

function closestPass(safe: SafeProfile, maxTick: number, s0: number, baseSpeed: number, archetype: Archetype) {
  let bestT = 1, bestDs = Infinity;
  const loss = archetype === "early-braker" || archetype === "spinout-hazard" ? 6 : 0;
  for (let tick = 10; tick <= maxTick; tick += 2) {
    const t = tick * DT;
    const ds = Math.abs(s0 + baseSpeed*t - loss - safe.evalAtTime(t).s);
    if (ds < bestDs) { bestDs = ds; bestT = t; }
  }
  return safe.evalAtTime(bestT);
}

function auditCorridorClearance(
  track: TrackDef,
  spec: AiCarSpec,
  safe: SafeProfile,
  passS: number,
  defaultSign: number
): void {
  for (let iter = 0; iter < 5; iter++) {
    let worstOverlap = 0;
    let pushSign = defaultSign || 1;
    for (let tick = 0; tick <= ((track.sectors?.length??0)>3 ? 6000 : track.sectors ? 1920 : 560); tick += 2) {
      const t = tick * DT;
      const ref = safe.evalAtTime(t);
      const st = evaluateAiCar(track, spec, t);
      if (Math.abs(st.s - ref.s) < 11.0) {
        const req = st.isSpinning ? 4.3 : 3.7;
        const dist = Math.abs(st.d - ref.d);
        if (dist < req) {
          const overlap = req - dist;
          if (overlap > worstOverlap) {
            worstOverlap = overlap;
            pushSign = st.d >= ref.d ? 1 : -1;
          }
        }
      }
    }
    if (worstOverlap <= 0.01) break;
    const hw = sampleTrack(track, passS).halfWidth;
    spec.dTarget = clamp(spec.dTarget + pushSign * (worstOverlap + 0.5), -(hw - 1.45), hw - 1.45);
    spec.d0 = clamp(spec.d0 + pushSign * (worstOverlap + 0.35), -(hw - 1.45), hw - 1.45);
  }
}

export function evaluateAiCar(
  track: TrackDef,
  spec: AiCarSpec,
  t: number
): AiCarState {
  const eventT = Math.max(0.25, (spec.eventS - spec.s0) / Math.max(18, spec.baseSpeed));
  const u = smoothstep(eventT, eventT + spec.eventDuration, t);

  let s = spec.s0 + spec.baseSpeed * t;
  let v = spec.baseSpeed;
  let d = spec.d0 + (spec.dTarget - spec.d0) * u;
  let yawOffset = 0;
  let isBraking = false;
  let isSpinning = false;

  if (spec.archetype === "early-braker") {
    const brakeWindow = smoothstep(eventT - 0.15, eventT + 0.15, t) * (1 - smoothstep(eventT + 0.85, eventT + 1.35, t));
    isBraking = brakeWindow > 0.25;
    const dip = 10.5 * smoothstep(eventT, eventT + 0.8, t);
    s -= dip;
    v = Math.max(20, spec.baseSpeed - (isBraking ? 14 : 0));
  } else if (spec.archetype === "inside-divebomber") {
    const lunge = smoothstep(eventT + 0.15, eventT + 0.72, t);
    d = spec.d0 + (spec.dTarget - spec.d0) * lunge;
    if (lunge > 0.05 && lunge < 0.95) {
      yawOffset = Math.sign(spec.dTarget - spec.d0) * 0.28 * Math.sin(Math.PI * lunge);
      isBraking = lunge > 0.45;
    }
  } else if (spec.archetype === "late-apex-weaver") {
    const weave = smoothstep(eventT, eventT + 1.25, t);
    const sCurve = Math.sin(Math.PI * weave) * 1.15 * Math.sign(spec.dTarget - spec.d0 || 1);
    d = spec.d0 + (spec.dTarget - spec.d0) * weave + sCurve * 0.35;
    if (weave > 0.05 && weave < 0.95) {
      yawOffset = Math.cos(Math.PI * weave) * 0.22 * Math.sign(spec.dTarget - spec.d0 || 1);
    }
  } else if (spec.archetype === "spinout-hazard") {
    const spinU = smoothstep(eventT, eventT + 1.3, t);
    isSpinning = spinU > 0.08 && spinU < 0.92;
    isBraking = isSpinning;
    if (isSpinning) {
      yawOffset = spec.spinDir * spinU * Math.PI * 1.65;
    } else if (spinU >= 0.92) {
      yawOffset = spec.spinDir * 0.45;
    }
    s -= 12 * spinU;
    v = Math.max(16, spec.baseSpeed - (isSpinning ? 16 : 6 * spinU));
  } else if (spec.archetype === "clean-leader") {
    const apexBrake = smoothstep(track.brakingZoneStartS, track.brakingZoneEndS, s) * (1 - smoothstep(track.apexS, track.apexS + 45, s));
    isBraking = apexBrake > 0.4;
    if (isBraking) {
      v = spec.baseSpeed * 0.92;
    }
  }

  // Mid-pack chain-reaction deflection after triggerTime
  const reaction = spec.chainReaction;
  if (reaction && t >= reaction.time) {
    const crU = smoothstep(reaction.time, reaction.time + 0.65, t);
    d += reaction.deflectD * crU;
    s -= 4.5 * crU;
    isBraking = true;
    if (crU > 0.05 && crU < 0.9) {
      yawOffset += Math.sign(reaction.deflectD) * 0.36 * Math.sin(Math.PI * crU);
    }
  }

  if(spec.corridor) {
    // Course-authored AI line: keep the planned passing corridor open. This is
    // based on world distance, never on the player's actual position/input.
    const {waypoints,side}=spec.corridor;
    const lane = waypointAt(waypoints, s + 10).d;
    const gap=spec.archetype==="spinout-hazard"?5.2:4.7;
    d=side===1?Math.max(d,lane+gap):Math.min(d,lane-gap);
  }
  const pt = trackToWorld(track, s, d);
  const clampedD = clamp(d, -(pt.halfWidth - 1.35), pt.halfWidth - 1.35);
  const world = clampedD === d ? pt : trackToWorld(track, s, clampedD);

  return {
    id: spec.id,
    archetype: spec.archetype,
    s,
    d: clampedD,
    v,
    x: world.x,
    y: world.y,
    heading: world.heading + yawOffset,
    yawOffset,
    isBraking,
    isSpinning,
  };
}

function buildChalkArrows(track: TrackDef, specs: AiCarSpec[]): ChalkArrow[] {
  const arrows: ChalkArrow[] = [];
  for (const spec of specs) {
    const eventT = Math.max(0.25, (spec.eventS - spec.s0) / Math.max(18, spec.baseSpeed));
    const tStart = Math.max(0, eventT - 0.25);
    const tEnd = eventT + spec.eventDuration + 0.3;
    const pts: { x: number; y: number; s: number }[] = [];
    const steps = 10;
    for (let i = 0; i <= steps; i++) {
      const t = tStart + ((tEnd - tStart) * i) / steps;
      const st = evaluateAiCar(track, spec, t);
      pts.push({ x: st.x, y: st.y, s: st.s });
    }
    const labelMap: Record<Archetype, string> = {
      "early-braker": `#${spec.id} BRAKE`,
      "inside-divebomber": `#${spec.id} DIVE`,
      "late-apex-weaver": `#${spec.id} WEAVE`,
      "spinout-hazard": `#${spec.id} SPIN`,
      "clean-leader": `#${spec.id} LINE`,
    };
    arrows.push({
      carId: spec.id,
      archetype: spec.archetype,
      startS: pts[0].s,
      endS: pts[pts.length - 1].s,
      points: pts,
      label: labelMap[spec.archetype],
    });
  }
  return arrows;
}

export function createSimulation(
  mode: GameMode,
  launchQuality: LaunchQuality = "normal"
): SimState {
  const track = getModeTrack(mode);
  const rng = createPrng(mode.seed);
  const safe = buildSafeCorridor(track, rng);
  const { specs: aiSpecs, chainReaction } = buildAiSpecs(track, rng, safe, mode.kind==="league"?LEAGUE_CHAPTERS[mode.chapter]?.focus:undefined);
  const aiCars = aiSpecs.map((spec) => evaluateAiCar(track, spec, 0));
  const chalkArrows = buildChalkArrows(track, aiSpecs);
  const startWorld = trackToWorld(track, 0, 0);

  const startV =
    launchQuality === "perfect"
      ? PLAYER_START_V + 4.0
      : launchQuality === "bog"
      ? PLAYER_START_V - 7.5
      : PLAYER_START_V;

  return {
    mode,
    track,
    launchQuality,
    status: "ready",
    time: 0,
    tick: 0,
    hitStopTimer: 0,
    player: {
      s: 0,
      d: 0,
      v: startV,
      vd: 0,
      x: startWorld.x,
      y: startWorld.y,
      heading: startWorld.heading,
      isBraking: false,
      steerBufferDir: 0,
      steerBufferTimer: 0,
      boostTimer: 0,
      launchSurgeTimer: launchQuality === "perfect" ? 0.3 : 0,
      bogTimer: launchQuality === "bog" ? 0.45 : 0,
    },
    aiSpecs,
    aiCars,
    packMoves: [],
    chainReaction,
    chalkArrows,
    position: 16,
    overtakeEvents: [],
    nearMissCarIds: [],
    nearMissCount: 0,
    closestShaveMeters: null,
    closestShaveCarId: null,
    nearMissEvents: [],
    camera: {
      x: startWorld.x,
      y: startWorld.y - 16,
      zoom: 0.92,
      shakeTimer: 0,
      shakeIntensity: 0,
    },
    crash: null,
    pathHistory: [{ x: startWorld.x, y: startWorld.y, s: 0 }],
    recentTrail: [{ x: startWorld.x, y: startWorld.y, heading: startWorld.heading }],
    recordedInputs: [],
    ...createRaceRules(mode, track),
    safeControlWaypoints: safe.waypoints,
  };
}

function createRaceRules(mode: GameMode, track: TrackDef): RaceRules {
  if (isArcadeMode(mode)) return {runKind:"arcade", gauntlet:null, arcade:createArcadeRun(isTacticalMode(mode))};
  if (mode.kind !== "gauntlet") return {runKind:"ranked", gauntlet:null, arcade:null};
  return {runKind:"gauntlet", arcade:null, gauntlet: {
    sector: 1, sectorsCleared: 0,
    lives: GAUNTLET_MAX_LIVES, maxLives: GAUNTLET_MAX_LIVES,
    invulnTimer: 0, paceMultiplier: 1,
    score: 0, combo: 1, maxCombo: 1, totalOvertakes: 0, cleanSectorStreak: 0,
    tookDamageInSector: false, sectorStartTime: 0,
    furthestCircuitName: track.name,
    bannerText: `SECTOR 1 · ${track.name.toUpperCase()}`, bannerTimer: 2,
    repairEvents: 0, damageEvents: 0,
  }};
}

function formatForensicCarMessage(car: AiCarState, time: number): string {
  const t = time.toFixed(1);
  if (car.defending) return `Car #${car.id} defended the ${car.defending < 0 ? "left" : "right"} line at ${t}s`;
  if (car.reactionBrake) return `Car #${car.id} braked as the pack shifted at ${t}s`;
  switch (car.archetype) {
    case "inside-divebomber":
      return `Car #${car.id} divebombed inside at ${t}s`;
    case "early-braker":
      return `Car #${car.id} braked early in your lane at ${t}s`;
    case "late-apex-weaver":
      return `Car #${car.id} cut across the exit line at ${t}s`;
    case "spinout-hazard":
      return `Car #${car.id} spun across the tarmac at ${t}s`;
    case "clean-leader":
      return `Clipped Car #${car.id} fighting for the lead at ${t}s`;
  }
}

export function stepSimulation(state: SimState, input: InputState): void {
  if (state.hitStopTimer > 0) {
    state.hitStopTimer = Math.max(0, state.hitStopTimer - DT);
    if (state.camera.shakeTimer > 0) {
      state.camera.shakeTimer = Math.max(0, state.camera.shakeTimer - DT);
    }
    return;
  }

  if (state.status === "ready") {
    state.status = "running";
  }

  if (state.status !== "running") {
    return;
  }

  state.recordedInputs.push(packInput(input));
  state.tick += 1;
  state.time = state.tick * DT;

  const { player, track } = state;

  // Turn Grace (120ms steering input buffer)
  const rawSteer: -1 | 0 | 1 =
    input.left && !input.right ? -1 : input.right && !input.left ? 1 : 0;

  if (rawSteer !== 0) {
    player.steerBufferDir = rawSteer;
    player.steerBufferTimer = TURN_GRACE_SECONDS;
  } else if (player.steerBufferTimer > 0) {
    player.steerBufferTimer = Math.max(0, player.steerBufferTimer - DT);
    if (player.steerBufferTimer === 0) {
      player.steerBufferDir = 0;
    }
  }

  let effectiveSteer: number = rawSteer;
  if (rawSteer === 0 && player.steerBufferTimer > 0) {
    effectiveSteer =
      player.steerBufferDir * 0.45 * (player.steerBufferTimer / TURN_GRACE_SECONDS);
  }

  // Timers decay
  for (const timer of ["boostTimer", "launchSurgeTimer", "bogTimer"] as const) player[timer] = Math.max(0, player[timer] - DT);

  // Oil patch traction check
  const oil = track.oilPatch;
  const onOil = Boolean(
    oil &&
      player.s >= oil.startS &&
      player.s <= oil.endS &&
      Math.abs(player.d - oil.dCenter) <= oil.halfWidth
  );
  const localGrip = onOil ? track.grip * 0.58 : track.grip;

  const g = state.gauntlet;
  if (g) {
    if (g.invulnTimer > 0) g.invulnTimer = Math.max(0, g.invulnTimer - DT);
    if (g.bannerTimer > 0) {
      g.bannerTimer = Math.max(0, g.bannerTimer - DT);
      if (g.bannerTimer === 0) g.bannerText = null;
    }
  }
  const arcade=state.arcade;
  if(arcade)arcade.invulnTimer=Math.max(0,arcade.invulnTimer-DT);
  const pace = g ? g.paceMultiplier : 1.0;

  // Longitudinal speed physics
  player.isBraking = input.brake;
  const baseMaxV = PLAYER_MAX_V * (1 + (pace - 1) * 0.55);
  const maxAllowedV =
    player.boostTimer > 0 ? baseMaxV + PLAYER_BOOST_BONUS_V : baseMaxV;
  if (input.brake) {
    player.v = Math.max(PLAYER_MIN_V, player.v - 48 * localGrip * DT);
  } else if (player.bogTimer > 0) {
    player.v = Math.min(PLAYER_MAX_V, player.v + 9 * localGrip * DT);
  } else if (player.boostTimer > 0) {
    player.v = Math.min(maxAllowedV, player.v + 42 * localGrip * DT);
  } else if (player.launchSurgeTimer > 0) {
    player.v = Math.min(PLAYER_MAX_V + 3.0, player.v + 32 * localGrip * DT);
  } else if (player.v > baseMaxV) {
    player.v = Math.max(baseMaxV, player.v - 18 * DT);
  } else {
    player.v = Math.min(baseMaxV, player.v + 23 * localGrip * pace * DT);
  }

  // Lateral steering + cornering centrifugal drift
  const sample = sampleTrack(track, player.s);
  const maxLatSpeed = 14.5 * localGrip;
  const targetVd = effectiveSteer * maxLatSpeed;
  const latResponsiveness = rawSteer !== 0 ? 15.5 * localGrip : 11.5 * localGrip;
  player.vd += (targetVd - player.vd) * Math.min(1, latResponsiveness * DT);

  const excessSpeed = Math.max(0, player.v - (track.isWet ? 50 : 55));
  const centrifugal = -sample.curvature * excessSpeed * excessSpeed * 0.24;

  player.s += player.v * DT;
  player.d += (player.vd + centrifugal) * DT;

  const world = trackToWorld(track, player.s, player.d);
  player.x = world.x;
  player.y = world.y;
  player.heading = world.heading + Math.atan2(player.vd, Math.max(22, player.v)) * 0.72;

  if (state.tick % 3 === 0) {
    state.pathHistory.push({ x: player.x, y: player.y, s: player.s });
  }
  state.recentTrail.push({ x: player.x, y: player.y, heading: player.heading });
  if (state.recentTrail.length > 16) {
    state.recentTrail.shift();
  }

  // Update 15 deterministic AI cars (scaled by sector time & pace in Gauntlet)
  const aiTime = g ? (state.time - g.sectorStartTime) * g.paceMultiplier : state.time;
  let carsAhead = 0;
  for (let i = 0; i < state.aiSpecs.length; i++) {
    const car = evaluateAiCar(track, state.aiSpecs[i], aiTime);
    state.aiCars[i] = car;
  }
  if (hasReactivePack(state.mode)) {
    const defend = progressiveStage(state.mode, track, player.s)?.defend ?? true;
    const hunterId = arcade?.kind==="tactical" ? arcade.hunter?.id : undefined;
    const pack = hunterId === undefined ? state.aiCars : state.aiCars.filter(car=>car.id!==hunterId);
    reactToApproach(track, player, pack, state.tick, state.packMoves, arcade ? ARCADE_TELL_TICKS : undefined, defend);
  }
  updateHunter(state,DT);
  for (const car of state.aiCars) if (car.s > player.s) carsAhead += 1;
  if(arcade)updateArcadeTraffic(state,DT);

  const gained = state.position - (carsAhead + 1);
  state.position = carsAhead + 1;
  if (gained > 0) {
    state.overtakeEvents.push({ tick: state.tick, newPosition: state.position });
    if (g) {
      g.totalOvertakes += gained;
      g.score += gained * 120 * g.combo;
    }
  }
  if (g) {
    g.score += Math.round(player.v * DT * 2.2 * g.combo);
  }

  // Speed changes the lens
  const speedNorm = clamp((player.v - 30) / (PLAYER_MAX_V - 30), 0, 1);
  const targetZoom = clamp(1.13 - speedNorm * 0.36, 0.76, 1.13);
  state.camera.zoom += (targetZoom - state.camera.zoom) * 0.1;

  const lookAhead = 10 + speedNorm * 12;
  const targetCamX = player.x + Math.cos(world.heading) * lookAhead;
  const targetCamY = player.y + Math.sin(world.heading) * lookAhead;
  state.camera.x += (targetCamX - state.camera.x) * 0.18;
  state.camera.y += (targetCamY - state.camera.y) * 0.18;

  // Barrier / Street Wall collision check
  const maxSafeD = world.halfWidth - CAR_HALF_WIDTH - (track.streetWalls ? 0.05 : 0.15);
  if (Math.abs(player.d) > maxSafeD) {
    if (arcade && arcade.invulnTimer>0) {
      player.d=Math.sign(player.d)*(maxSafeD-.15);player.vd=0;
      const clamped=trackToWorld(track,player.s,player.d);player.x=clamped.x;player.y=clamped.y;player.heading=clamped.heading;
    } else if (g && g.invulnTimer > 0) {
      // Clamp cleanly inside wall during invulnerability recovery
      player.d = Math.sign(player.d) * (maxSafeD - 0.15);
      player.vd = 0;
    } else {
      const isInside =
        Math.abs(world.curvature) > 0.003 &&
        Math.sign(player.d) === Math.sign(world.curvature);
      const sideLabel =
        track.streetWalls && track.wallName
          ? track.wallName
          : isInside
          ? "inside apex barrier"
          : Math.abs(world.curvature) > 0.003
          ? "outside corner wall"
          : player.d < 0
          ? "left track barrier"
          : "right track barrier";
      const crashInfo: CrashInfo = {
        time: state.time,
        s: player.s,
        position: state.position,
        message: `Clipped the ${sideLabel} at ${state.time.toFixed(1)}s`,
        culpritCarId: null,
        culpritArchetype: "barrier",
        x: player.x,
        y: player.y,
        heading: player.heading,
      };
      if (!applyImpact(state, crashInfo, -Math.sign(player.d || 1) * 2.4)) return;
    }
  }

  // Car-to-car collision check (skipped during Gauntlet invulnerability flicker)
  if ((!g || g.invulnTimer <= 0) && (!arcade || arcade.invulnTimer<=0)) {
    for (const car of arcade?[...state.aiCars,...arcade.trafficCars]:state.aiCars) {
      const ds = Math.abs(player.s - car.s);
      if (ds > CAR_HALF_LENGTH * 2.15) continue;
      const dd = Math.abs(player.d - car.d);
      const extraSpinWidth = car.isSpinning ? 0.55 : 0;
      const normS = ds / (CAR_HALF_LENGTH * 1.95);
      const normD = dd / (CAR_HALF_WIDTH * 1.95 + extraSpinWidth);
      if (normS * normS + normD * normD < 1.0) {
        const crashInfo: CrashInfo = {
          time: state.time,
          s: player.s,
          position: state.position,
          message: car.traffic? `Hit traffic at ${state.time.toFixed(1)}s` : formatForensicCarMessage(car, state.time),
          culpritCarId: car.id,
          culpritArchetype: car.archetype,
          x: (player.x + car.x) * 0.5,
          y: (player.y + car.y) * 0.5,
          heading: player.heading,
        };
        if (!applyImpact(state, crashInfo, (player.d >= car.d ? 1 : -1) * 2.2)) return;
        break;
      }
    }
  }

  // Slipstream & Near-Miss graze detection (once per rival car per run)
  for (const car of state.aiCars) {
    const ds = Math.abs(player.s - car.s);
    if (ds > CAR_HALF_LENGTH * 1.9) continue;
    if (state.nearMissCarIds.includes(car.id)) continue;

    const dd = Math.abs(player.d - car.d);
    const extraSpinWidth = car.isSpinning ? 0.55 : 0;
    const collisionWidth = CAR_HALF_WIDTH * 1.95 + extraSpinWidth;
    const edgeGap = dd - collisionWidth;
    if (edgeGap >= 0 && edgeGap <= NEAR_MISS_BAND_METERS) {
      const shaveMeters = Math.max(0.02, edgeGap);
      state.nearMissCarIds.push(car.id);
      state.nearMissCount += 1;
      player.boostTimer = NEAR_MISS_BOOST_SECONDS;

      if (state.closestShaveMeters === null || shaveMeters < state.closestShaveMeters) {
        state.closestShaveMeters = shaveMeters;
        state.closestShaveCarId = car.id;
      }

      if (g) {
        g.combo += 1;
        g.maxCombo = Math.max(g.maxCombo, g.combo);
        g.score += 250 * g.combo;
      }
      state.nearMissEvents.push({
        tick: state.tick,
        carId: car.id,
        streak: g ? g.combo - 1 : state.nearMissCount,
        shaveMeters,
        x: (player.x + car.x) * 0.5,
        y: (player.y + car.y) * 0.5,
      });
    }
  }

  // Checkered line check
  if (player.s >= track.finishS) {
    if (g) {
      advanceGauntletSector(state, g);
    } else if (arcade || state.position === 1) {
      state.status = "finished";
    } else {
      triggerCrash(state, {
        time: state.time,
        s: track.finishS,
        position: state.position,
        message: `Crossed P${state.position} at ${state.time.toFixed(2)}s — brake less to beat Car #1`,
        culpritCarId: 1,
        culpritArchetype: "pace",
        x: player.x,
        y: player.y,
        heading: player.heading,
      });
    }
  }
}


// One collision policy for barrier and car impacts.
function applyImpact(state: SimState, crash: CrashInfo, nudge: number): boolean {
  if (state.arcade && recoverArcadeImpact(state, state.arcade, crash)) return true;
  if (state.gauntlet && handleGauntletDamage(state, state.gauntlet, nudge)) return true;
  triggerCrash(state, crash);
  return false;
}

function handleGauntletDamage(
  state: SimState,
  g: GauntletState,
  lateralNudge: number
): boolean {
  g.lives = Math.max(0, g.lives - 1);
  g.combo = 1;
  g.cleanSectorStreak = 0;
  g.tookDamageInSector = true;
  g.damageEvents += 1;

  state.hitStopTimer = HIT_STOP_SECONDS;
  state.camera.shakeTimer = 0.28;
  state.camera.shakeIntensity = 7;

  if (g.lives <= 0) return false;

  // Survive: grant 1.2s invulnerability flicker and gently separate from wreck/wall
  g.invulnTimer = GAUNTLET_INVULN_SECONDS;
  const hw = sampleTrack(state.track, state.player.s).halfWidth;
  state.player.d = clamp(state.player.d + lateralNudge, -(hw - 2.2), hw - 2.2);
  state.player.vd = 0;
  state.player.v = Math.max(36, state.player.v * 0.78);
  g.bannerText = `CHASSIS HIT · ${g.lives}/${g.maxLives} LIVES`;
  g.bannerTimer = 1.6;
  return true;
}

function advanceGauntletSector(state: SimState, g: GauntletState): void {
  const prevFinishS = state.track.finishS;
  g.sectorsCleared += 1;
  g.score += 500 * g.sector * g.combo;

  let repaired = false;
  if (!g.tookDamageInSector) {
    g.cleanSectorStreak += 1;
    if (g.cleanSectorStreak >= 3) {
      g.cleanSectorStreak = 0;
      if (g.lives < g.maxLives) {
        g.lives += 1;
        g.repairEvents += 1;
        repaired = true;
      }
    }
  } else {
    g.cleanSectorStreak = 0;
  }

  g.sector += 1;
  g.tookDamageInSector = false;
  g.paceMultiplier = Math.min(GAUNTLET_MAX_PACE, 1 + (g.sector - 1) * 0.07);
  g.sectorStartTime = state.time;

  const nextTrackId =
    CHAMPIONSHIP_TRACK_IDS[(g.sector - 1) % CHAMPIONSHIP_TRACK_IDS.length];
  const nextTrack = getTrack(nextTrackId);
  const rng = createPrng(`${state.mode.seed}-sector-${g.sector}`);
  const safe = buildSafeCorridor(nextTrack, rng);
  const { specs: aiSpecs, chainReaction } = buildAiSpecs(nextTrack, rng, safe);

  state.track = nextTrack;
  state.aiSpecs = aiSpecs;
  state.aiCars = aiSpecs.map((spec) => evaluateAiCar(nextTrack, spec, 0));
  state.chainReaction = chainReaction;
  state.chalkArrows = buildChalkArrows(nextTrack, aiSpecs);
  state.safeControlWaypoints = safe.waypoints;
  state.nearMissCarIds = [];
  g.furthestCircuitName = nextTrack.name;

  // Seamlessly carry over player speed & clamped lateral offset with zero pause
  const carryS = Math.max(0, state.player.s - prevFinishS);
  const nextHw = sampleTrack(nextTrack, carryS).halfWidth;
  state.player.s = carryS;
  state.player.d = clamp(state.player.d, -(nextHw - 2.2), nextHw - 2.2);
  const newWorld = trackToWorld(nextTrack, state.player.s, state.player.d);
  state.player.x = newWorld.x;
  state.player.y = newWorld.y;
  state.player.heading = newWorld.heading;

  // Snap camera cleanly onto new sector origin so there is zero camera jump
  state.camera.x = newWorld.x + Math.cos(newWorld.heading) * 16;
  state.camera.y = newWorld.y + Math.sin(newWorld.heading) * 16;
  state.position = 16;

  const pct = Math.round((g.paceMultiplier - 1) * 100);
  g.bannerText = repaired
    ? `SECTOR ${g.sector} · ${nextTrack.name.toUpperCase()} · CHASSIS REPAIRED +1`
    : `SECTOR ${g.sector} · ${nextTrack.name.toUpperCase()} · +${pct}% PACE`;
  g.bannerTimer = 2.4;
}

function triggerCrash(state: SimState, info: CrashInfo): void {
  state.status = "crashed";
  state.crash = info;
  state.hitStopTimer = HIT_STOP_SECONDS;
  state.camera.shakeTimer = 0.28;
  state.camera.shakeIntensity = 7;
}

export function computeSegmentsReached(s: number, finishS: number, won: boolean): number {
  if (won) return 6;
  return clamp(Math.floor((Math.max(0, s) / finishS) * 6), 0, 5);
}

export function replayInputsToGhostFrames(
  mode: GameMode,
  inputs: number[],
  launchQuality: LaunchQuality = "normal"
): { frames: GhostFrame[]; finishTime: number; won: boolean; position: number; status: SimState["status"] } {
  const sim = createSimulation(mode, launchQuality);
  const frames: GhostFrame[] = [
    {
      x: sim.player.x,
      y: sim.player.y,
      heading: sim.player.heading,
      s: sim.player.s,
      v: sim.player.v,
      isBraking: false,
      boostActive: false,
    },
  ];

  for (let i = 0; i < inputs.length; i++) {
    if (sim.status === "crashed" || sim.status === "finished") break;
    stepSimulation(sim, unpackInput(inputs[i]));
    frames.push({
      x: sim.player.x,
      y: sim.player.y,
      heading: sim.player.heading,
      s: sim.player.s,
      v: sim.player.v,
      isBraking: sim.player.isBraking,
      boostActive: sim.player.boostTimer > 0,
    });
  }

  return {
    frames,
    finishTime: sim.time,
    won: sim.status === "finished" && (sim.arcade!==null || sim.position === 1),
    position: sim.position,
    status: sim.status,
  };
}
