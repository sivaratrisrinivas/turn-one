"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  DT,
  MAX_ATTEMPTS,
  computeSegmentsReached,
  createSimulation,
  replayInputsToGhostFrames,
  stepSimulation,
} from "@/game/engine";
import {
  decodeGhostChallenge,
  decodeInputStream,
  encodeGhostChallenge,
  encodeInputStream,
} from "@/game/ghostCodec";
import {
  getDailyMode,
  getGauntletMode,
  getPracticeMode,
  getTodayDateStr,
  getTrack,
} from "@/game/tracks";
import {
  countTotalMedals,
  createEmptyChampionship,
  createEmptySession,
  evaluateMedals,
  formatGauntletShareCard,
  formatShareCard,
  loadChampionshipProgress,
  loadGauntletBest,
  loadSession,
  recordChampionshipWin,
  saveGauntletBest,
  saveSession,
} from "@/game/share";
import { hashString } from "@/game/prng";
import { renderSimulation } from "@/game/renderer";
import { DEFAULT_RENDER_OPTIONS, QUALITY_DPR, type RenderOptions, type VisualQuality } from "@/game/circuitArt";
import { TurnOneAudio } from "@/game/audio";
import ChampionshipModal from "@/components/ChampionshipModal";
import SwarmReplayModal from "@/components/SwarmReplayModal";
import type {
  AttemptRecord,
  ChampionshipProgress,
  CrashScar,
  GameMode,
  GauntletBest,
  GauntletState,
  GhostReplay,
  InputState,
  LaunchQuality,
  SessionState,
  SimState,
} from "@/game/types";

interface HudSnapshot {
  status: SimState["status"];
  position: number;
  speedKmh: number;
  time: number;
  progress: number;
  crashMessage: string | null;
  crashTime: number | null;
  hitStopActive: boolean;
  nearMissCount: number;
  boostActive: boolean;
  gauntlet: GauntletState | null;
}

type GantryPhase = "idle" | "counting" | "go";

export default function TurnOneGame() {
  const [dateStr] = useState<string>(() => getTodayDateStr());
  const [mode, setMode] = useState<GameMode>(() => getDailyMode(getTodayDateStr()));
  const [session, setSession] = useState<SessionState>(() =>
    createEmptySession(getDailyMode(getTodayDateStr()))
  );
  const [championship, setChampionship] = useState<ChampionshipProgress>(() =>
    createEmptyChampionship()
  );
  const [gauntletBest, setGauntletBest] = useState<GauntletBest>(() => ({
    bestScore: 0,
    bestSectors: 0,
    bestCircuitName: "Monza Bottleneck",
    bestTime: 0,
  }));
  const [gauntletNewPb, setGauntletNewPb] = useState<boolean>(false);

  const [showTourModal, setShowTourModal] = useState<boolean>(false);
  const [showSwarmModal, setShowSwarmModal] = useState<boolean>(false);
  const [muted, setMuted] = useState<boolean>(false);
  const [visualQuality, setVisualQuality] = useState<VisualQuality>("high");
  const [reducedMotion, setReducedMotion] = useState(false);
  const renderOptionsRef = useRef<RenderOptions>(DEFAULT_RENDER_OPTIONS);
  useEffect(() => {
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReducedMotion(motion.matches);
    update();
    motion.addEventListener("change", update);
    try {
      const saved = localStorage.getItem("turn-one-visual-quality");
      if (saved==="low"||saved==="balanced"||saved==="high") setVisualQuality(saved);
      else if (window.matchMedia("(max-width: 640px)").matches) setVisualQuality("balanced");
    } catch { /* Preferences are optional; the game works with storage denied. */ }
    return () => motion.removeEventListener("change", update);
  }, []);
  useEffect(() => {
    renderOptionsRef.current = {quality:visualQuality,reducedMotion};
  }, [visualQuality,reducedMotion]);
  const changeQuality = (quality: VisualQuality) => {
    setVisualQuality(quality);
    try { localStorage.setItem("turn-one-visual-quality",quality); } catch {}
  };
  const [showGhosts, setShowGhosts] = useState<boolean>(true);
  const [copiedCard, setCopiedCard] = useState<boolean>(false);
  const [copiedLink, setCopiedLink] = useState<boolean>(false);
  const [challengerGhost, setChallengerGhost] = useState<GhostReplay | null>(null);

  // 5-Red-Lights F1 Gantry state
  const [gantryPhase, setGantryPhase] = useState<GantryPhase>("idle");
  const [lightsLit, setLightsLit] = useState<number>(0);
  const [launchCallout, setLaunchCallout] = useState<string | null>(null);

  const [hud, setHud] = useState<HudSnapshot>({
    status: "ready",
    position: 16,
    speedKmh: 180,
    time: 0,
    progress: 0,
    crashMessage: null,
    crashTime: null,
    hitStopActive: false,
    nearMissCount: 0,
    boostActive: false,
    gauntlet: null,
  });

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const simRef = useRef<SimState>(createSimulation(mode));
  const sessionRef = useRef<SessionState>(session);
  const inputRef = useRef<InputState>({ left: false, right: false, brake: false });
  const audioRef = useRef<TurnOneAudio | null>(null);
  const recordedRunRef = useRef<boolean>(false);
  const showGhostsRef = useRef<boolean>(true);
  const attemptGhostsRef = useRef<GhostReplay[]>([]);
  const crashScarsRef = useRef<CrashScar[]>([]);
  const challengerGhostRef = useRef<GhostReplay | null>(null);

  const gantryTimersRef = useRef<number[]>([]);
  const gantryPhaseRef = useRef<GantryPhase>("idle");
  const lightsOutTimestampRef = useRef<number>(0);
  const jumpedEarlyRef = useRef<boolean>(false);

  const track = useMemo(() => getTrack(mode.trackId), [mode.trackId]);
  const totalMedals = useMemo(() => countTotalMedals(championship), [championship]);
  const isGauntlet = mode.kind === "gauntlet";

  const clearGantryTimers = useCallback(() => {
    for (const id of gantryTimersRef.current) {
      window.clearTimeout(id);
    }
    gantryTimersRef.current = [];
  }, []);

  const syncHudFromSim = useCallback((sim: SimState) => {
    setHud({
      status: sim.status,
      position: sim.position,
      speedKmh: Math.round(sim.player.v * 3.6),
      time: sim.time,
      progress: Math.max(0, Math.min(1, sim.player.s / sim.track.finishS)),
      crashMessage: sim.crash?.message ?? null,
      crashTime: sim.crash?.time ?? null,
      hitStopActive: sim.hitStopTimer > 0,
      nearMissCount: sim.nearMissCount,
      boostActive: sim.player.boostTimer > 0,
      gauntlet: sim.gauntlet ? { ...sim.gauntlet } : null,
    });
  }, []);

  const rebuildSessionVisuals = useCallback((activeMode: GameMode, sess: SessionState) => {
    if (activeMode.kind === "gauntlet") {
      crashScarsRef.current = [];
      attemptGhostsRef.current = [];
      return;
    }
    const scars: CrashScar[] = [];
    const ghosts: GhostReplay[] = [];

    for (const att of sess.attempts) {
      if (!att.won && att.crashScar) {
        scars.push(att.crashScar);
      }
      if (!att.won && att.rleInputs) {
        const inputs = decodeInputStream(att.rleInputs);
        if (inputs && inputs.length > 0) {
          const replay = replayInputsToGhostFrames(
            activeMode,
            inputs,
            att.launchQuality ?? "normal"
          );
          ghosts.push({
            label: `#${att.attemptNumber}`,
            kind: "attempt",
            attemptNumber: att.attemptNumber,
            finishTime: replay.finishTime,
            frames: replay.frames,
          });
        }
      }
    }

    crashScarsRef.current = scars;
    attemptGhostsRef.current = ghosts;
  }, []);

  // Load championship progress, gauntlet PB & ?ghost=... on mount
  useEffect(() => {
    if (typeof window === "undefined") return;
    setChampionship(loadChampionshipProgress());
    setGauntletBest(loadGauntletBest());

    try {
      const params = new URLSearchParams(window.location.search);
      const rawGhost = params.get("ghost");
      if (!rawGhost) return;
      const decoded = decodeGhostChallenge(rawGhost);
      if (!decoded) return;

      const replay = replayInputsToGhostFrames(
        decoded.mode,
        decoded.inputs,
        decoded.launchQuality
      );
      const timeSec = decoded.finishTimeMs > 0 ? decoded.finishTimeMs / 1000 : replay.finishTime;
      const ghost: GhostReplay = {
        label: `${timeSec.toFixed(2)}s`,
        kind: "challenger",
        finishTime: timeSec,
        frames: replay.frames,
      };
      challengerGhostRef.current = ghost;
      setChallengerGhost(ghost);
      setMode(decoded.mode);
    } catch {
      // Ignore malformed query strings
    }
  }, []);

  useEffect(() => {
    showGhostsRef.current = showGhosts;
  }, [showGhosts]);

  useEffect(() => {
    challengerGhostRef.current = challengerGhost;
  }, [challengerGhost]);

  useEffect(() => {
    clearGantryTimers();
    gantryPhaseRef.current = "idle";
    setGantryPhase("idle");
    setLightsLit(0);
    setLaunchCallout(null);
    setGauntletNewPb(false);

    const loaded = mode.kind === "gauntlet" ? createEmptySession(mode) : loadSession(mode);
    sessionRef.current = loaded;
    setSession(loaded);
    rebuildSessionVisuals(mode, loaded);
    const fresh = createSimulation(mode);
    simRef.current = fresh;
    recordedRunRef.current = false;
    setCopiedCard(false);
    setCopiedLink(false);
    setShowSwarmModal(false);
    syncHudFromSim(fresh);
  }, [clearGantryTimers, mode, rebuildSessionVisuals, syncHudFromSim]);

  useEffect(() => {
    audioRef.current = new TurnOneAudio();
    return () => {
      clearGantryTimers();
      audioRef.current?.dispose();
      audioRef.current = null;
    };
  }, [clearGantryTimers]);

  const toggleMute = useCallback(() => {
    setMuted((prev) => {
      const next = !prev;
      audioRef.current?.setMuted(next);
      return next;
    });
  }, []);

  const clearChallenger = useCallback(() => {
    challengerGhostRef.current = null;
    setChallengerGhost(null);
    if (typeof window !== "undefined") {
      const url = new URL(window.location.href);
      url.searchParams.delete("ghost");
      window.history.replaceState({}, "", url.toString());
    }
  }, []);

  const switchMode = useCallback(
    (nextMode: GameMode) => {
      clearChallenger();
      setShowTourModal(false);
      setMode(nextMode);
    },
    [clearChallenger]
  );

  const launchRunNow = useCallback(
    (quality: LaunchQuality) => {
      clearGantryTimers();
      gantryPhaseRef.current = "idle";
      setGantryPhase("idle");
      setLightsLit(0);

      audioRef.current?.playLightsOut(quality);
      audioRef.current?.startEngine();

      const sim = createSimulation(mode, quality);
      sim.status = "running";
      simRef.current = sim;
      recordedRunRef.current = false;
      setGauntletNewPb(false);
      syncHudFromSim(sim);

      if (quality === "perfect") {
        setLaunchCallout("PERFECT LAUNCH · +14 KPH");
        window.setTimeout(() => setLaunchCallout(null), 1300);
      } else if (quality === "bog") {
        setLaunchCallout("JUMP START · WHEELSPIN BOG");
        window.setTimeout(() => setLaunchCallout(null), 1300);
      } else {
        setLaunchCallout(null);
      }
    },
    [clearGantryTimers, mode, syncHudFromSim]
  );

  const startGantrySequence = useCallback(() => {
    if (mode.kind !== "gauntlet" && sessionRef.current.completed) return;
    if (gantryPhaseRef.current !== "idle") return;

    clearGantryTimers();
    jumpedEarlyRef.current = false;
    setLaunchCallout(null);
    setCopiedCard(false);

    const previewSim = createSimulation(mode, "normal");
    simRef.current = previewSim;
    recordedRunRef.current = false;
    syncHudFromSim(previewSim);

    gantryPhaseRef.current = "counting";
    setGantryPhase("counting");
    setLightsLit(1);
    audioRef.current?.playLightBeep();

    for (let i = 2; i <= 5; i++) {
      const tid = window.setTimeout(() => {
        if (gantryPhaseRef.current !== "counting") return;
        setLightsLit(i);
        audioRef.current?.playLightBeep();
      }, (i - 1) * 130);
      gantryTimersRef.current.push(tid);
    }

    const holdOffset = hashString(`${mode.seed}-${sessionRef.current.attempts.length}`) % 65;
    const lightsOutMs = 4 * 130 + 165 + holdOffset;

    const goTid = window.setTimeout(() => {
      if (gantryPhaseRef.current !== "counting") return;
      if (jumpedEarlyRef.current) {
        launchRunNow("bog");
        return;
      }
      gantryPhaseRef.current = "go";
      setGantryPhase("go");
      setLightsLit(0);
      lightsOutTimestampRef.current = performance.now();

      const autoTid = window.setTimeout(() => {
        if (gantryPhaseRef.current === "go") {
          launchRunNow("normal");
        }
      }, 185);
      gantryTimersRef.current.push(autoTid);
    }, lightsOutMs);
    gantryTimersRef.current.push(goTid);
  }, [clearGantryTimers, launchRunNow, mode, syncHudFromSim]);

  const handleLaunchReaction = useCallback(() => {
    if (gantryPhaseRef.current === "counting") {
      jumpedEarlyRef.current = true;
      launchRunNow("bog");
    } else if (gantryPhaseRef.current === "go") {
      const delta = performance.now() - lightsOutTimestampRef.current;
      launchRunNow(delta <= 185 ? "perfect" : "normal");
    }
  }, [launchRunNow]);

  const resetPracticeSession = useCallback(() => {
    const empty = createEmptySession(mode);
    sessionRef.current = empty;
    setSession(empty);
    saveSession(mode, empty);
    rebuildSessionVisuals(mode, empty);
    const fresh = createSimulation(mode);
    simRef.current = fresh;
    recordedRunRef.current = false;
    setCopiedCard(false);
    setCopiedLink(false);
    setShowSwarmModal(false);
    syncHudFromSim(fresh);
  }, [mode, rebuildSessionVisuals, syncHudFromSim]);

  const finalizeRun = useCallback(
    (sim: SimState) => {
      if (recordedRunRef.current) return;
      recordedRunRef.current = true;

      if (sim.gauntlet) {
        const { best, isNewPb } = saveGauntletBest(sim.gauntlet, sim.time);
        setGauntletBest(best);
        setGauntletNewPb(isNewPb);
        return;
      }

      const cur = sessionRef.current;
      if (cur.completed) return;

      const won = sim.status === "finished" && sim.position === 1;
      const attemptNum = cur.attempts.length + 1;
      const maxS = won ? sim.track.finishS : sim.player.s;

      const crashScar: CrashScar | null =
        !won && sim.crash
          ? {
              attemptNumber: attemptNum,
              x: sim.crash.x,
              y: sim.crash.y,
              heading: sim.crash.heading,
              skidTrail: sim.recentTrail.slice(-12),
            }
          : null;

      const record: AttemptRecord = {
        attemptNumber: attemptNum,
        won,
        position: sim.position,
        time: sim.time,
        maxS,
        segmentsReached: computeSegmentsReached(maxS, sim.track.finishS, won),
        crashMessage: sim.crash?.message ?? null,
        rleInputs: encodeInputStream(sim.recordedInputs),
        launchQuality: sim.launchQuality,
        crashScar,
        nearMissCount: sim.nearMissCount,
        closestShaveMeters: sim.closestShaveMeters,
        closestShaveCarId: sim.closestShaveCarId,
      };

      const nextUnlockedChalk = won
        ? sim.track.finishS
        : Math.max(cur.unlockedChalkS, maxS + 38);

      const isNewBest = maxS >= cur.bestS;
      const nextSession: SessionState = {
        ...cur,
        attempts: [...cur.attempts, record],
        unlockedChalkS: nextUnlockedChalk,
        bestS: isNewBest ? maxS : cur.bestS,
        bestPath: isNewBest ? [...sim.pathHistory] : cur.bestPath,
        won: cur.won || won,
        completed: cur.won || won || attemptNum >= MAX_ATTEMPTS,
      };

      sessionRef.current = nextSession;
      setSession(nextSession);
      saveSession(mode, nextSession);
      rebuildSessionVisuals(mode, nextSession);

      if (won) {
        const updatedChamp = recordChampionshipWin(
          mode.trackId,
          attemptNum,
          sim.time,
          sim.nearMissCount
        );
        setChampionship(updatedChamp);
      }
    },
    [mode, rebuildSessionVisuals]
  );

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (showTourModal || showSwarmModal || e.target instanceof HTMLSelectElement) return;
      if (["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Space", " "].includes(e.key)) {
        e.preventDefault();
      }
      const k = e.key.toLowerCase();
      if (k === "arrowleft" || k === "a") inputRef.current.left = true;
      if (k === "arrowright" || k === "d") inputRef.current.right = true;
      if (k === "arrowdown" || k === "s") inputRef.current.brake = true;

      if (
        (gantryPhaseRef.current === "counting" || gantryPhaseRef.current === "go") &&
        (k === " " || k === "arrowup" || k === "w" || k === "enter") &&
        !e.repeat
      ) {
        handleLaunchReaction();
        return;
      }

      const sim = simRef.current;
      if (
        (k === " " || k === "enter" || k === "r") &&
        !e.repeat &&
        (sim.status === "ready" || (sim.status === "crashed" && sim.hitStopTimer <= 0))
      ) {
        startGantrySequence();
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      if (k === "arrowleft" || k === "a") inputRef.current.left = false;
      if (k === "arrowright" || k === "d") inputRef.current.right = false;
      if (k === "arrowdown" || k === "s") inputRef.current.brake = false;
    };

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
    };
  }, [handleLaunchReaction, showSwarmModal, showTourModal, startGantrySequence]);

  useEffect(() => {
    let rafId = 0;
    let lastTime = performance.now();
    let accumulator = 0;
    let frameCounter = 0;
    let lastRenderKey: string | undefined;
    let lastRenderState: SimState | undefined;
    let lastRenderSession: SessionState | undefined;
    let lastChallenger: GhostReplay | null | undefined;

    const frame = (now: number) => {
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;
      accumulator += dt;

      const sim = simRef.current;
      while (accumulator >= DT) {
        const prevStatus = sim.status;
        const prevOvertakes = sim.overtakeEvents.length;
        const prevNearMisses = sim.nearMissEvents.length;
        const prevDamages = sim.gauntlet?.damageEvents ?? 0;
        const prevRepairs = sim.gauntlet?.repairEvents ?? 0;

        if (sim.status === "running" || sim.hitStopTimer > 0) {
          stepSimulation(sim, inputRef.current);
        }

        if (sim.overtakeEvents.length > prevOvertakes) {
          const latest = sim.overtakeEvents[sim.overtakeEvents.length - 1];
          audioRef.current?.playOvertake(latest.newPosition);
        }

        if (sim.nearMissEvents.length > prevNearMisses) {
          const latest = sim.nearMissEvents[sim.nearMissEvents.length - 1];
          audioRef.current?.playNearMiss(latest.streak);
        }

        if (sim.gauntlet && sim.gauntlet.damageEvents > prevDamages && sim.status === "running") {
          audioRef.current?.playCrash();
          syncHudFromSim(sim);
        }

        if (sim.gauntlet && sim.gauntlet.repairEvents > prevRepairs) {
          audioRef.current?.playRepairChime();
          syncHudFromSim(sim);
        }

        if (prevStatus === "running" && sim.status === "crashed") {
          audioRef.current?.playCrash();
          finalizeRun(sim);
          syncHudFromSim(sim);
        } else if (prevStatus === "running" && sim.status === "finished") {
          audioRef.current?.playFinish();
          finalizeRun(sim);
          syncHudFromSim(sim);
        }

        accumulator -= DT;
      }

      audioRef.current?.updateEngine(
        sim.player.v,
        sim.player.isBraking,
        sim.status === "running"
      );

      frameCounter += 1;
      if (frameCounter % 3 === 0 && (sim.status === "running" || sim.hitStopTimer > 0)) {
        syncHudFromSim(sim);
      }

      const canvas = canvasRef.current;
      if (canvas) {
        const options = renderOptionsRef.current;
        const dpr = Math.min(QUALITY_DPR[options.quality], window.devicePixelRatio || 1);
        const rect = canvas.getBoundingClientRect();
        const w = Math.max(300, Math.floor(rect.width));
        const h = Math.max(300, Math.floor(rect.height));
        if (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(h * dpr)) {
          canvas.width = Math.floor(w * dpr);
          canvas.height = Math.floor(h * dpr);
        }
        const ctx = canvas.getContext("2d", { alpha: false });
        const key = [w,h,dpr,sim.tick,sim.status,sim.hitStopTimer,options.quality,options.reducedMotion,showGhostsRef.current,challengerGhostRef.current?.label].join(":");
        if (ctx && (sim.status==="running" || lastRenderState!==sim || lastRenderSession!==sessionRef.current || lastChallenger!==challengerGhostRef.current || lastRenderKey!==key)) {
          lastRenderState=sim;lastRenderSession=sessionRef.current;lastChallenger=challengerGhostRef.current;lastRenderKey=key;
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          renderSimulation(
            ctx,
            w,
            h,
            sim,
            sessionRef.current.unlockedChalkS,
            sessionRef.current.bestPath,
            crashScarsRef.current,
            attemptGhostsRef.current,
            showGhostsRef.current,
            challengerGhostRef.current,
            undefined,
            options
          );
        }
      }

      rafId = requestAnimationFrame(frame);
    };

    rafId = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(rafId);
  }, [finalizeRun, syncHudFromSim]);

  const shareText = useMemo(() => formatShareCard(mode, session), [mode, session]);

  const gauntletShareText = useMemo(() => {
    if (!hud.gauntlet) return "";
    return formatGauntletShareCard(hud.gauntlet, hud.time);
  }, [hud.gauntlet, hud.time]);

  const bestShareableAttempt = useMemo(() => {
    const winAtt = session.attempts.find((a) => a.won && a.rleInputs);
    if (winAtt) return winAtt;
    const withInputs = session.attempts.filter((a) => a.rleInputs);
    if (withInputs.length === 0) return null;
    return withInputs.reduce((best, cur) => (cur.maxS > best.maxS ? cur : best), withInputs[0]);
  }, [session.attempts]);

  const challengeUrl = useMemo(() => {
    if (mode.kind === "gauntlet" || !bestShareableAttempt?.rleInputs) return "";
    const inputs = decodeInputStream(bestShareableAttempt.rleInputs);
    if (!inputs || inputs.length === 0) return "";
    const encoded = encodeGhostChallenge(
      mode,
      bestShareableAttempt.time,
      inputs,
      bestShareableAttempt.launchQuality ?? "normal"
    );
    const origin =
      typeof window !== "undefined" ? window.location.origin : "https://turn-one-zeta.vercel.app";
    return `${origin}/?ghost=${encoded}`;
  }, [bestShareableAttempt, mode]);

  const copyShareCard = useCallback(async () => {
    const text = isGauntlet ? gauntletShareText : shareText;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedCard(true);
      setTimeout(() => setCopiedCard(false), 2000);
    } catch {
      setCopiedCard(false);
    }
  }, [gauntletShareText, isGauntlet, shareText]);

  const copyChallengeLink = useCallback(async () => {
    if (!challengeUrl) return;
    try {
      await navigator.clipboard.writeText(challengeUrl);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      setCopiedLink(false);
    }
  }, [challengeUrl]);

  const winningAttempt = useMemo(
    () => session.attempts.find((a) => a.won) ?? null,
    [session.attempts]
  );

  const earnedMedals = useMemo(() => {
    if (!winningAttempt || mode.kind === "gauntlet") return null;
    return evaluateMedals(
      mode.trackId,
      winningAttempt.attemptNumber,
      winningAttempt.time,
      winningAttempt.nearMissCount ?? 0,
      true
    );
  }, [mode.kind, mode.trackId, winningAttempt]);

  const nextAttemptNumber = Math.min(MAX_ATTEMPTS, session.attempts.length + 1);
  // Contextual Focus: strip ALL non-essential chrome while actively driving!
  const isDriving = hud.status === "running" && gantryPhase === "idle";
  const speedBarsLit = Math.min(10, Math.max(1, Math.round(((hud.speedKmh - 80) / 210) * 10)));
  const formattedPos = `P${String(hud.position).padStart(2, "0")}`;

  return (
    <main className="relative flex h-dvh w-screen flex-col overflow-hidden bg-[#0B0D10] text-[#E8EBF0] select-none">
      {/* Contextual-Focus Top Telemetry Strip (melts away completely while driving!) */}
      <header
        data-testid="top-hud"
        className={`absolute inset-x-0 top-0 z-20 flex flex-wrap items-center justify-between gap-2 px-3 py-2 transition-all duration-200 sm:px-5 ${
          isDriving
            ? "border-b border-transparent bg-transparent backdrop-blur-none"
            : "border-b border-white/[0.08] bg-[#0E1116]/95 backdrop-blur-md"
        }`}
      >
        {/* Left: High-signal driving readouts */}
        <div className="flex items-center gap-3 font-mono tabular-nums sm:gap-4">
          {/* Brand wordmark (fades out while driving) */}
          <div
            data-testid="hud-brand"
            className={`flex items-center gap-2 transition-opacity duration-200 ${
              isDriving ? "pointer-events-none hidden opacity-0 sm:flex sm:opacity-0" : "opacity-100"
            }`}
          >
            <span className="h-2 w-2 rounded-full bg-[#FF5500] shadow-[0_0_8px_rgba(255,85,0,0.85)]" />
            <h1 className="text-xs font-bold tracking-[0.2em] text-[#E8EBF0]">TURN ONE</h1>
            <div className="ml-1 h-4 w-px bg-white/10" />
          </div>

          {isGauntlet && hud.gauntlet ? (
            /* Ultra-minimal Gauntlet Driving HUD: 3 Chassis LEDs + Sector + Score + Combo */
            <div className="flex items-center gap-3">
              {/* 3 Glowing Chassis Life LEDs */}
              <div
                data-testid="gauntlet-lives"
                className="flex items-center gap-1.5"
                aria-label="Chassis lives"
              >
                {[1, 2, 3].map((lifeIdx) => {
                  const alive = lifeIdx <= hud.gauntlet!.lives;
                  return (
                    <span
                      key={lifeIdx}
                      className={`h-2.5 w-2.5 rounded-full transition-all ${
                        alive
                          ? hud.gauntlet!.lives === 1
                            ? "bg-[#FFB020] shadow-[0_0_8px_rgba(255,176,32,0.9)]"
                            : "bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.9)]"
                          : "border border-[#FF3B30]/50 bg-[#FF3B30]/15"
                      }`}
                    />
                  );
                })}
              </div>

              <span
                data-testid="gauntlet-sector"
                className="text-xs font-bold tracking-wider text-[#FFB020]"
              >
                S{hud.gauntlet.sector}
              </span>

              <span
                data-testid="gauntlet-score"
                className="text-sm font-bold text-white"
              >
                {hud.gauntlet.score.toLocaleString("en-US")}
              </span>

              {hud.gauntlet.combo > 1 && (
                <span
                  data-testid="gauntlet-combo"
                  className="rounded border border-yellow-300/50 bg-yellow-400/15 px-1.5 py-0.5 text-[11px] font-bold text-yellow-300"
                >
                  ×{hud.gauntlet.combo}
                </span>
              )}
            </div>
          ) : (
            /* Ultra-minimal Daily / Tour Driving HUD: POS + T+ timer */
            <div className="flex items-center gap-3 sm:gap-4">
              <div className="flex items-baseline gap-1.5">
                <span className="text-[10px] tracking-widest text-slate-500">POS</span>
                <span
                  data-testid="hud-position"
                  className={`text-sm font-bold tracking-wider ${
                    hud.position === 1 ? "text-emerald-400" : "text-white"
                  }`}
                >
                  {formattedPos}
                </span>
              </div>

              <div className="flex items-baseline gap-1.5">
                <span className="text-[10px] tracking-widest text-slate-500">T+</span>
                <span data-testid="hud-time" className="text-sm font-semibold text-slate-200">
                  {hud.time.toFixed(2)}s
                </span>
              </div>

              {/* Speed LED Bar (fades out while driving so 100% focus stays on headlights) */}
              <div
                className={`hidden items-center gap-2 transition-opacity duration-200 md:flex ${
                  isDriving ? "pointer-events-none opacity-0" : "opacity-100"
                }`}
              >
                <div className="flex items-center gap-[2px]" aria-label="Speed LED meter">
                  {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((idx) => {
                    const lit = idx < speedBarsLit;
                    const ledCol = !lit
                      ? "bg-white/[0.08]"
                      : idx >= 8
                      ? "bg-[#FF3B30] shadow-[0_0_6px_rgba(255,59,48,0.7)]"
                      : idx >= 5
                      ? "bg-[#FFB020]"
                      : "bg-[#E8EBF0]";
                    return <span key={idx} className={`h-3 w-1 rounded-[1px] ${ledCol}`} />;
                  })}
                </div>
                <span data-testid="hud-speed" className="w-14 text-right text-xs font-semibold text-slate-300">
                  {hud.speedKmh} <span className="text-[10px] text-slate-500">KPH</span>
                </span>
              </div>

              {challengerGhost && (
                <span
                  data-testid="challenger-badge"
                  className="inline-flex items-center gap-1.5 rounded border border-cyan-400/40 bg-cyan-500/10 px-2 py-0.5 text-[10px] font-semibold tracking-wider text-cyan-300"
                >
                  <span>vs. {(challengerGhost.finishTime ?? 0).toFixed(2)}s Ghost</span>
                  {!isDriving && (
                    <button
                      type="button"
                      aria-label="Clear challenger ghost"
                      onClick={clearChallenger}
                      className="text-cyan-200 hover:text-white"
                    >
                      ×
                    </button>
                  )}
                </span>
              )}
            </div>
          )}
        </div>

        {/* Right: Non-essential controls — fade out completely (opacity-0 pointer-events-none) while driving! */}
        <div
          data-testid="hud-controls"
          className={`flex max-w-full flex-wrap items-center gap-2 sm:gap-3 transition-opacity duration-200 ${
            isDriving ? "pointer-events-none opacity-0" : "opacity-100"
          }`}
        >
          {!isGauntlet && (
            <>
              <div className="flex items-center gap-1.5" aria-label="Attempts">
                {[1, 2, 3, 4, 5, 6].map((n) => {
                  const rec = session.attempts[n - 1];
                  const isCurrent = n === nextAttemptNumber && !session.completed;
                  const style = rec
                    ? rec.won
                      ? "bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.8)]"
                      : "bg-[#FF3B30] shadow-[0_0_6px_rgba(255,59,48,0.6)]"
                    : isCurrent
                    ? "led-active bg-[#FFB020]"
                    : "bg-white/[0.12]";
                  return <span key={n} className={`h-2 w-2 rounded-full ${style}`} />;
                })}
              </div>
              <div className="hidden h-4 w-px bg-white/10 sm:block" />
            </>
          )}

          <nav aria-label="Track modes" className="flex max-w-full flex-wrap items-center gap-1 font-mono">
            <button
              type="button"
              onClick={() => switchMode(getDailyMode(dateStr))}
              className={`rounded border px-2.5 py-1 text-[10px] font-bold tracking-widest transition ${
                mode.kind === "daily"
                  ? "border-[#FF5500] bg-[#FF5500] text-[#0B0D10]"
                  : "border-white/10 bg-[#141820] text-slate-400 hover:border-white/20 hover:text-slate-200"
              }`}
            >
              DAILY
            </button>

            <button
              type="button"
              data-testid="tour-btn"
              onClick={() => setShowTourModal(true)}
              className={`whitespace-nowrap rounded border px-2.5 py-1 text-[10px] font-bold tracking-widest transition ${
                mode.kind === "practice"
                  ? "border-[#FFB020] bg-[#FFB020]/15 text-[#FFB020]"
                  : "border-white/10 bg-[#141820] text-slate-300 hover:border-white/25 hover:text-white"
              }`}
            >
              TOUR ({totalMedals}/36)
            </button>

            <button
              type="button"
              data-testid="gauntlet-btn"
              onClick={() => switchMode(getGauntletMode(`gauntlet-${Date.now()}`))}
              className={`whitespace-nowrap rounded border px-2.5 py-1 text-[10px] font-bold tracking-widest transition ${
                isGauntlet
                  ? "border-emerald-400 bg-emerald-400 text-[#0B0D10]"
                  : "border-white/10 bg-[#141820] text-slate-300 hover:border-emerald-400/50 hover:text-emerald-300"
              }`}
            >
              GAUNTLET
            </button>

            {!isGauntlet && (
              <button
                type="button"
                data-testid="ghosts-toggle-btn"
                onClick={() => setShowGhosts((g) => !g)}
                className={`ml-1 inline-flex items-center gap-1.5 whitespace-nowrap rounded border px-2 py-1 text-[10px] font-bold tracking-widest transition ${
                  showGhosts
                    ? "border-emerald-400/40 bg-emerald-500/10 text-emerald-300"
                    : "border-white/10 bg-[#141820] text-slate-500 hover:text-slate-300"
                }`}
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    showGhosts ? "bg-emerald-400" : "bg-slate-600"
                  }`}
                />
                GHOSTS: {showGhosts ? "ON" : "OFF"}
              </button>
            )}

            <button
              type="button"
              onClick={toggleMute}
              aria-label={muted ? "Unmute audio" : "Mute audio"}
              className={`rounded border px-2 py-1 text-[10px] font-bold tracking-widest transition ${
                muted
                  ? "border-white/10 bg-[#141820] text-slate-500"
                  : "border-white/15 bg-[#161b24] text-slate-300 hover:text-white"
              }`}
            >
              {muted ? "MUTE" : "AUDIO"}
            </button>
          </nav>
        </div>
      </header>

      {/* Main Full-Bleed Night Circuit Canvas Viewport */}
      <div className="relative flex-1 overflow-hidden">
        <canvas
          ref={canvasRef}
          data-testid="game-canvas"
          className="block h-full w-full touch-none"
        />

        {/* Launch Quality Micro-Callout */}
        {launchCallout && (
          <div className="pointer-events-none absolute inset-x-0 top-12 z-20 flex justify-center">
            <span
              data-testid="launch-callout"
              className={`rounded border px-3 py-1 font-mono text-xs font-bold tracking-[0.18em] shadow-lg backdrop-blur ${
                launchCallout.includes("PERFECT")
                  ? "border-cyan-400/60 bg-cyan-500/20 text-cyan-200"
                  : "border-[#FF3B30]/60 bg-[#FF3B30]/20 text-[#FF3B30]"
              }`}
            >
              {launchCallout}
            </span>
          </div>
        )}

        {/* 5-Red-Lights F1 Gantry Overlay */}
        {gantryPhase !== "idle" && (
          <div
            data-testid="f1-gantry"
            onPointerDown={handleLaunchReaction}
            className="absolute inset-x-0 top-16 z-30 flex flex-col items-center px-4"
          >
            <div className="rounded-lg border border-white/15 bg-[#0E1116]/95 px-6 py-4 shadow-[0_24px_80px_rgba(0,0,0,0.9)] backdrop-blur-md">
              <div className="flex items-center gap-3">
                {[1, 2, 3, 4, 5].map((pod) => {
                  const lit = gantryPhase === "counting" && pod <= lightsLit;
                  return (
                    <div
                      key={pod}
                      className="flex h-10 w-10 items-center justify-center rounded border border-white/10 bg-[#080A0D]"
                    >
                      <span
                        className={`h-6 w-6 rounded-full transition-all duration-75 ${
                          lit
                            ? "bg-[#FF2A3B] shadow-[0_0_18px_rgba(255,42,59,0.95)]"
                            : gantryPhase === "go"
                            ? "bg-emerald-400 shadow-[0_0_18px_rgba(52,211,153,0.95)]"
                            : "bg-white/[0.06]"
                        }`}
                      />
                    </div>
                  );
                })}
              </div>
              <p className="mt-2.5 text-center font-mono text-[10px] font-bold tracking-[0.2em] text-slate-400">
                {gantryPhase === "go"
                  ? "LIGHTS OUT · TAP SPACE / ↑ NOW!"
                  : "HOLD FOR LIGHTS OUT..."}
              </p>
            </div>
          </div>
        )}

        {/* Launch Card (Daily / Tour / Gauntlet) */}
        {hud.status === "ready" && gantryPhase === "idle" && (isGauntlet || !session.completed) && (
          <div className="absolute inset-0 z-10 flex items-center justify-center bg-[#0B0D10]/50 p-4 backdrop-blur-[1.5px]">
            <div className="w-full max-w-md rounded-lg border border-white/[0.12] bg-[#0E1116]/95 p-6 shadow-[0_24px_80px_rgba(0,0,0,0.8)]">
              <div className="flex items-center justify-between border-b border-white/[0.08] pb-3 font-mono text-[10px] tracking-[0.2em]">
                <span className={isGauntlet ? "text-emerald-400" : "text-[#FFB020]"}>
                  {isGauntlet
                    ? "ENDLESS SURVIVAL · 3 CHASSIS LIVES"
                    : `RUN 0${nextAttemptNumber} / 0${MAX_ATTEMPTS} · ${track.countryCode}`}
                </span>
                <span className="text-slate-400">
                  {isGauntlet
                    ? gauntletBest.bestScore > 0
                      ? `PB ${gauntletBest.bestScore.toLocaleString("en-US")}`
                      : "12 SECTORS LOOP"
                    : challengerGhost
                    ? `VS ${(challengerGhost.finishTime ?? 0).toFixed(2)}S GHOST`
                    : session.unlockedChalkS > 0
                    ? "TELEMETRY ACTIVE"
                    : "BLIND TURN 1"}
                </span>
              </div>

              <h2 className="mt-4 text-2xl font-bold tracking-tight text-white">
                {isGauntlet ? "Endless Night Gauntlet" : track.name}
              </h2>
              <p className="mt-1 text-sm text-slate-400">
                {isGauntlet
                  ? "Chain all 12 night circuits non-stop at escalating pace. Clear 3 clean sectors to repair +1 chassis life."
                  : track.subtitle}
              </p>

              {!isGauntlet && (
                <div className="mt-3 flex flex-wrap gap-1.5 font-mono text-[10px] tracking-wider">
                  <span className="rounded border border-white/10 bg-[#141820] px-2 py-0.5 text-slate-300">
                    PAR {(track.parTimeMs / 1000).toFixed(2)}S
                  </span>
                  {track.isWet && (
                    <span className="rounded border border-sky-400/40 bg-sky-500/15 px-2 py-0.5 text-sky-300">
                      WET NIGHT
                    </span>
                  )}
                  {track.streetWalls && (
                    <span className="rounded border border-rose-400/40 bg-rose-500/15 px-2 py-0.5 text-rose-300">
                      STREET WALLS
                    </span>
                  )}
                  {track.oilPatch && (
                    <span className="rounded border border-violet-400/40 bg-violet-500/15 px-2 py-0.5 text-violet-300">
                      OIL PATCH
                    </span>
                  )}
                  {track.hasChainReaction && (
                    <span className="rounded border border-amber-400/40 bg-amber-500/15 px-2 py-0.5 text-amber-300">
                      CHAIN INCIDENT
                    </span>
                  )}
                </div>
              )}

              <button
                type="button"
                data-testid="launch-btn"
                onClick={startGantrySequence}
                className={`mt-5 w-full rounded px-5 py-3 font-mono text-xs font-bold tracking-[0.18em] text-[#0B0D10] transition active:scale-[0.99] ${
                  isGauntlet
                    ? "bg-emerald-400 shadow-[0_0_24px_rgba(52,211,153,0.3)] hover:bg-emerald-300"
                    : "bg-[#FF5500] shadow-[0_0_24px_rgba(255,85,0,0.3)] hover:bg-[#ff6a1f]"
                }`}
              >
                {isGauntlet
                  ? "START GAUNTLET · SPACE"
                  : `LIGHTS OUT · RUN 0${nextAttemptNumber} (SPACE)`}
              </button>

              <div className="mt-3 flex items-center justify-between font-mono text-[10px] tracking-wider text-slate-500">
                <span>STEER: ← → / A D</span>
                <span>BRAKE: ↓ / S</span>
              </div>
              <label className="mt-3 flex items-center justify-between border-t border-white/10 pt-3 font-mono text-[10px] tracking-widest text-slate-400">
                VISUAL QUALITY
                <select aria-label="Visual quality" data-testid="visual-quality" value={visualQuality}
                  onChange={e=>{const v=e.currentTarget.value;if(v==="low"||v==="balanced"||v==="high")changeQuality(v);}}
                  className="rounded border border-white/15 bg-[#16212a] px-2 py-1.5 text-slate-100">
                  <option value="low">PERFORMANCE</option>
                  <option value="balanced">BALANCED</option>
                  <option value="high">CINEMATIC</option>
                </select>
              </label>
            </div>
          </div>
        )}

        {/* Forensic Incident Alert Strip (Daily / Tour) */}
        {!isGauntlet && hud.status === "crashed" && gantryPhase === "idle" && !session.completed && (
          <div className="absolute inset-x-0 bottom-24 z-20 flex justify-center px-4 sm:bottom-8">
            <div
              data-testid="forensic-banner"
              className="w-full max-w-xl rounded-lg border border-[#FF3B30]/50 bg-[#0E1116]/95 p-4 shadow-[0_20px_60px_rgba(0,0,0,0.85)] backdrop-blur-md"
            >
              <div className="flex items-center justify-between gap-4">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 font-mono text-[10px] font-bold tracking-[0.18em] text-[#FF3B30]">
                    <span className="h-1.5 w-1.5 rounded-full bg-[#FF3B30]" />
                    <span>
                      INCIDENT · {(hud.crashTime ?? hud.time).toFixed(2)}S · SCAR X
                      {session.attempts.length} LOGGED
                    </span>
                  </div>
                  <p className="mt-1.5 font-mono text-sm font-semibold uppercase tracking-wide text-white">
                    {hud.crashMessage}
                  </p>
                </div>
                <button
                  type="button"
                  data-testid="next-attempt-btn"
                  onClick={startGantrySequence}
                  className="shrink-0 rounded bg-[#FF5500] px-4 py-2.5 font-mono text-[11px] font-bold tracking-[0.15em] text-[#0B0D10] transition hover:bg-[#ff6a1f]"
                >
                  RUN #{nextAttemptNumber} · SPACE
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Gauntlet Telemetry Summary Modal (at 0 lives) */}
        {isGauntlet && hud.status === "crashed" && hud.gauntlet && (
          <div className="absolute inset-0 z-20 flex items-center justify-center bg-[#0B0D10]/80 p-4 backdrop-blur-sm">
            <div
              data-testid="gauntlet-summary-modal"
              className="w-full max-w-md rounded-lg border border-white/[0.14] bg-[#0E1116] p-6 shadow-[0_28px_90px_rgba(0,0,0,0.9)]"
            >
              <div className="flex items-center justify-between border-b border-white/[0.08] pb-3 font-mono text-[10px] tracking-[0.2em]">
                <span className="text-[#FF3B30]">CHASSIS DESTROYED · 0/3 LIVES</span>
                <span className="text-slate-500">GAUNTLET TELEMETRY</span>
              </div>

              <div className="mt-3 flex items-baseline justify-between gap-2">
                <div>
                  <p className="font-mono text-[10px] tracking-widest text-slate-400">TOTAL SCORE</p>
                  <h2 className="font-mono text-3xl font-bold tabular-nums text-white">
                    {hud.gauntlet.score.toLocaleString("en-US")}
                  </h2>
                </div>
                {gauntletNewPb ? (
                  <span className="rounded border border-emerald-400/50 bg-emerald-500/15 px-2.5 py-1 font-mono text-[10px] font-bold tracking-widest text-emerald-300">
                    NEW PB!
                  </span>
                ) : (
                  <span className="font-mono text-xs text-slate-400">
                    PB {gauntletBest.bestScore.toLocaleString("en-US")}
                  </span>
                )}
              </div>

              <div className="mt-4 grid grid-cols-2 gap-2 font-mono text-xs">
                <div className="rounded border border-white/[0.07] bg-[#131720] p-2.5">
                  <div className="text-[10px] text-slate-500">SECTORS CLEARED</div>
                  <div className="mt-0.5 font-bold text-[#FFB020]">
                    {hud.gauntlet.sectorsCleared}{" "}
                    <span className="text-[10px] font-normal text-slate-400">
                      ({hud.gauntlet.furthestCircuitName})
                    </span>
                  </div>
                </div>
                <div className="rounded border border-white/[0.07] bg-[#131720] p-2.5">
                  <div className="text-[10px] text-slate-500">SURVIVAL TIME</div>
                  <div className="mt-0.5 font-bold text-white">{hud.time.toFixed(1)}s</div>
                </div>
                <div className="rounded border border-white/[0.07] bg-[#131720] p-2.5">
                  <div className="text-[10px] text-slate-500">OVERTAKES</div>
                  <div className="mt-0.5 font-bold text-white">{hud.gauntlet.totalOvertakes}</div>
                </div>
                <div className="rounded border border-white/[0.07] bg-[#131720] p-2.5">
                  <div className="text-[10px] text-slate-500">MAX STREAK</div>
                  <div className="mt-0.5 font-bold text-yellow-300">×{hud.gauntlet.maxCombo}</div>
                </div>
              </div>

              <pre
                data-testid="gauntlet-card-preview"
                className="mt-4 overflow-x-auto rounded border border-white/[0.08] bg-[#080A0D] p-3 font-mono text-[11px] leading-relaxed text-slate-200"
              >
                {gauntletShareText}
              </pre>

              <div className="mt-4 flex gap-2">
                <button
                  type="button"
                  data-testid="copy-gauntlet-btn"
                  onClick={copyShareCard}
                  className="flex-1 rounded bg-[#FF5500] px-3 py-2.5 font-mono text-[11px] font-bold tracking-[0.14em] text-[#0B0D10] transition hover:bg-[#ff6a1f]"
                >
                  {copiedCard ? "COPIED CARD" : "COPY GAUNTLET CARD"}
                </button>
                <button
                  type="button"
                  data-testid="drive-again-btn"
                  onClick={startGantrySequence}
                  className="flex-1 rounded border border-emerald-400/50 bg-emerald-500/15 px-3 py-2.5 font-mono text-[11px] font-bold tracking-[0.14em] text-emerald-300 transition hover:bg-emerald-500/25"
                >
                  DRIVE AGAIN (SPACE)
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Daily / Tour Timing Sheet Modal */}
        {!isGauntlet && session.completed && (
          <div className="absolute inset-0 z-20 flex items-center justify-center bg-[#0B0D10]/75 p-4 backdrop-blur-sm">
            <div
              data-testid="summary-modal"
              className="w-full max-w-md rounded-lg border border-white/[0.14] bg-[#0E1116] p-6 shadow-[0_28px_90px_rgba(0,0,0,0.9)]"
            >
              <div className="flex items-center justify-between border-b border-white/[0.08] pb-3 font-mono text-[10px] tracking-[0.2em]">
                <span className={session.won ? "text-emerald-400" : "text-[#FF3B30]"}>
                  {session.won ? "CHECKERED FLAG · P01" : "SESSION COMPLETE · DNF"}
                </span>
                <span className="text-slate-500">TIMING SHEET</span>
              </div>

              <div className="mt-3 flex items-baseline justify-between gap-2">
                <h2 className="text-2xl font-bold tracking-tight text-white">
                  {session.won
                    ? `Cleared in ${session.attempts.length}/6`
                    : `Best: P${String(Math.min(...session.attempts.map((a) => a.position))).padStart(2, "0")}`}
                </h2>
                {earnedMedals && (
                  <div className="flex items-center gap-1.5 font-mono text-[10px] font-bold">
                    {earnedMedals.gold ? (
                      <span className="rounded border border-yellow-400/50 bg-yellow-400/15 px-2 py-0.5 text-yellow-300">
                        🥇 GOLD
                      </span>
                    ) : earnedMedals.silver ? (
                      <span className="rounded border border-slate-300/40 bg-slate-200/15 px-2 py-0.5 text-slate-200">
                        🥈 SILVER
                      </span>
                    ) : (
                      <span className="rounded border border-amber-600/50 bg-amber-600/15 px-2 py-0.5 text-amber-400">
                        🥉 BRONZE
                      </span>
                    )}
                  </div>
                )}
              </div>

              {winningAttempt && (
                <div
                  data-testid="nearmiss-summary"
                  className="mt-2 flex flex-wrap items-center gap-2 font-mono text-xs text-[#FFB020]"
                >
                  <span>
                    ⚡ {winningAttempt.nearMissCount ?? 0}{" "}
                    {(winningAttempt.nearMissCount ?? 0) === 1 ? "near-miss" : "near-misses"}
                  </span>
                  {winningAttempt.closestShaveMeters !== null &&
                    winningAttempt.closestShaveMeters !== undefined && (
                      <span className="text-slate-300">
                        · {Math.max(1, Math.round(winningAttempt.closestShaveMeters * 100))}cm shave
                        {winningAttempt.closestShaveCarId
                          ? ` (Car #${winningAttempt.closestShaveCarId})`
                          : ""}
                      </span>
                    )}
                </div>
              )}

              <pre
                data-testid="share-card-preview"
                className="mt-4 overflow-x-auto rounded border border-white/[0.08] bg-[#080A0D] p-3.5 font-mono text-xs leading-relaxed text-slate-200"
              >
                {shareText}
              </pre>

              {session.attempts.some((a) => a.rleInputs) && (
                <button
                  type="button"
                  data-testid="open-swarm-btn"
                  onClick={() => setShowSwarmModal(true)}
                  className="mt-3 w-full rounded border border-emerald-400/40 bg-emerald-500/15 px-3 py-2 font-mono text-[11px] font-bold tracking-[0.14em] text-emerald-300 transition hover:bg-emerald-500/25"
                >
                  ▶ WATCH SWARM REPLAY &amp; SAVE 8S CLIP
                </button>
              )}

              <div className="mt-3 flex flex-wrap gap-2">
                <button
                  type="button"
                  data-testid="copy-share-btn"
                  onClick={copyShareCard}
                  className="flex-1 rounded bg-[#FF5500] px-3 py-2.5 font-mono text-[11px] font-bold tracking-[0.14em] text-[#0B0D10] transition hover:bg-[#ff6a1f]"
                >
                  {copiedCard ? "COPIED CARD" : "COPY SHARE CARD"}
                </button>
                {challengeUrl && (
                  <button
                    type="button"
                    data-testid="copy-challenge-btn"
                    onClick={copyChallengeLink}
                    className="flex-1 rounded border border-cyan-400/50 bg-cyan-500/15 px-3 py-2.5 font-mono text-[11px] font-bold tracking-[0.12em] text-cyan-300 transition hover:bg-cyan-500/25"
                  >
                    {copiedLink ? "LINK COPIED" : "COPY CHALLENGE LINK"}
                  </button>
                )}
                {mode.kind === "practice" ? (
                  <button
                    type="button"
                    onClick={resetPracticeSession}
                    className="rounded border border-white/15 bg-[#161a22] px-3 py-2.5 font-mono text-[11px] font-bold tracking-[0.12em] text-slate-200 hover:bg-white/10"
                  >
                    REPLAY
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setShowTourModal(true)}
                    className="rounded border border-white/15 bg-[#161a22] px-3 py-2.5 font-mono text-[11px] font-bold tracking-[0.12em] text-slate-200 hover:bg-white/10"
                  >
                    TOUR
                  </button>
                )}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* 12-Circuit Championship Modal */}
      {showTourModal && (
        <ChampionshipModal
          progress={championship}
          activeTrackId={mode.trackId}
          isDailyActive={mode.kind === "daily"}
          onSelectCircuit={(id) => switchMode(getPracticeMode(id))}
          onClose={() => setShowTourModal(false)}
        />
      )}

      {/* Swarm Replay + 8s Clip Export Modal */}
      {showSwarmModal && (
        <SwarmReplayModal
          mode={mode}
          session={session}
          renderOptions={{quality:visualQuality,reducedMotion}}
          onClose={() => setShowSwarmModal(false)}
        />
      )}

      {/* Machined Capacitive Mobile Touch Paddles */}
      <div className="z-20 grid grid-cols-3 gap-2 border-t border-white/[0.08] bg-[#0E1116] p-2.5 sm:hidden">
        <button
          type="button"
          aria-label="Steer Left"
          onPointerDown={() => {
            inputRef.current.left = true;
            if (simRef.current.status === "ready" && gantryPhaseRef.current === "idle") {
              startGantrySequence();
            }
          }}
          onPointerUp={() => {
            inputRef.current.left = false;
          }}
          onPointerLeave={() => {
            inputRef.current.left = false;
          }}
          onPointerCancel={() => {
            inputRef.current.left = false;
          }}
          className="touch-none rounded border border-white/10 bg-[#151922] py-4 font-mono text-xs font-bold tracking-widest text-slate-200 active:border-[#FFB020] active:bg-[#FFB020]/20 active:text-[#FFB020]"
        >
          ◄ STEER
        </button>
        <button
          type="button"
          aria-label="Brake"
          onPointerDown={() => {
            inputRef.current.brake = true;
          }}
          onPointerUp={() => {
            inputRef.current.brake = false;
          }}
          onPointerLeave={() => {
            inputRef.current.brake = false;
          }}
          onPointerCancel={() => {
            inputRef.current.brake = false;
          }}
          className="touch-none rounded border border-[#FF3B30]/35 bg-[#FF3B30]/10 py-4 font-mono text-xs font-bold tracking-widest text-[#FF3B30] active:bg-[#FF3B30] active:text-white"
        >
          BRAKE
        </button>
        <button
          type="button"
          aria-label="Steer Right"
          onPointerDown={() => {
            inputRef.current.right = true;
            if (simRef.current.status === "ready" && gantryPhaseRef.current === "idle") {
              startGantrySequence();
            }
          }}
          onPointerUp={() => {
            inputRef.current.right = false;
          }}
          onPointerLeave={() => {
            inputRef.current.right = false;
          }}
          onPointerCancel={() => {
            inputRef.current.right = false;
          }}
          className="touch-none rounded border border-white/10 bg-[#151922] py-4 font-mono text-xs font-bold tracking-widest text-slate-200 active:border-cyan-400 active:bg-cyan-500/20 active:text-cyan-300"
        >
          STEER ►
        </button>
      </div>
    </main>
  );
}
