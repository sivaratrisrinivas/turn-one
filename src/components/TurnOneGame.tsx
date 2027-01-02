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
  compactRunUrl, readRunParams, clearRunParams,
  decodeInputStream,
  encodeGhostChallenge,
  encodeInputStream,
} from "@/game/ghostCodec";
import {
  getDailyMode,
  getGauntletMode,
  getFreePracticeMode,
  getModeTrack,
  getTurnIndex,
  getPracticeMode,
  getTodayDateStr,
} from "@/game/tracks";
import {
  countTotalMedals,
  currentDailyMode,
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
import {ARCADE_RETRIES} from "@/game/arcade";
import {createIncidentReview,incidentLesson,rememberReviewFrame,reviewDuration,reviewFrame,type IncidentReview} from "@/game/incidentReview";
import { DEFAULT_RENDER_OPTIONS, QUALITY_DPR, type RenderOptions, type VisualQuality } from "@/game/circuitArt";
import { TurnOneAudio } from "@/game/audio";
import ChampionshipModal from "@/components/ChampionshipModal";
import LeagueModal from "@/components/LeagueModal";
import SecondChanceModal from "@/components/SecondChanceModal";
import PitWallModal from "@/components/PitWallModal";
import {canEnterLeague,getLeagueMode,leagueWin,LEAGUE_CHAPTERS,loadLeagueProgress,saveLeagueProgress,type LeagueProgress} from "@/game/league";
import {makeDrill,reconstructRun,type PracticeDrill} from "@/game/practiceLab";
import {parsePitLink,pitRequest,type PitLink} from "@/game/pitWall";
import SwarmReplayModal from "@/components/SwarmReplayModal";
import type {
  AttemptRecord,
  ChampionshipProgress,
  CrashScar,
  CrashInfo,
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
  crash: CrashInfo | null;
  hitStopActive: boolean;
  nearMissCount: number;
  boostActive: boolean;
  gauntlet: GauntletState | null;
  retriesLeft: number | null;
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
  const [showLeague,setShowLeague]=useState(false);
  const [leagueProgress,setLeagueProgress]=useState<LeagueProgress>({});
  const [drill,setDrill]=useState<PracticeDrill|null>(null);
  const [pitPanel,setPitPanel]=useState<{link:PitLink;invite:boolean}|null>(null);
  const [experimentError,setExperimentError]=useState<string|null>(null);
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
    crash: null,
    hitStopActive: false,
    nearMissCount: 0,
    boostActive: false,
    gauntlet: null,
    retriesLeft: ARCADE_RETRIES,
  });

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [initialSimulation] = useState(() => createSimulation(mode));
  const simRef = useRef<SimState>(initialSimulation);
  const reviewFramesRef = useRef<SimState[]>([]);
  const incidentReviewRef = useRef<IncidentReview | null>(null);
  const [reviewing,setReviewing] = useState(false);
  const endReview = useCallback(() => {
    incidentReviewRef.current=null;
    setReviewing(false);
  }, []);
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

  const track = useMemo(() => getModeTrack(mode), [mode]);
  const totalMedals = useMemo(() => countTotalMedals(championship), [championship]);
  const isGauntlet = mode.kind === "gauntlet";
  const isArcade=mode.kind==="daily"&&mode.route==="arcade";
  const isFreePractice = mode.kind === "free-practice";
  const leagueChapter=mode.kind==="league"?LEAGUE_CHAPTERS[mode.chapter]:null;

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
      crash: sim.crash,
      hitStopActive: sim.hitStopTimer > 0,
      nearMissCount: sim.nearMissCount,
      boostActive: sim.player.boostTimer > 0,
      gauntlet: sim.gauntlet ? { ...sim.gauntlet } : null,
      retriesLeft: sim.arcade?.retriesLeft??null,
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
    setLeagueProgress(loadLeagueProgress());

    try {
      const params = readRunParams(new URL(window.location.href));
      if(params.has("pit")){
        const link=parsePitLink(params);
        if(link)setPitPanel({link,invite:false});
        else setExperimentError("This Pit Wall link is incomplete or invalid.");
        return;
      }
      const rawGhost = params.get("ghost");
      if (!rawGhost) {
        setMode(currentDailyMode(getTodayDateStr()));
        return;
      }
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
    endReview();
    reviewFramesRef.current=[];
    inputRef.current={left:false,right:false,brake:false};
    gantryPhaseRef.current = "idle";
    setGantryPhase("idle");
    setLightsLit(0);
    setLaunchCallout(null);
    setGauntletNewPb(false);

    const loaded = mode.kind === "gauntlet" ? createEmptySession(mode) : loadSession(mode);
    sessionRef.current = loaded;
    setSession(loaded);
    // Repair a progress write interrupted after an actual won session was stored.
    if(mode.kind==="league" && loaded.won){
      const win=loaded.attempts.find(a=>a.won&&a.rleInputs);
      const inputs=win?.rleInputs?decodeInputStream(win.rleInputs):null;
      if(win&&inputs){
        const proof=reconstructRun(mode,inputs,win.launchQuality??"normal");
        if(proof.status==="finished"&&proof.position===1&&Math.abs(proof.time-win.time)<.001){
          const progress=leagueWin(loadLeagueProgress(),mode.chapter,win.attemptNumber,proof.time);
          setLeagueProgress(progress);saveLeagueProgress(progress);
        }
      }
    }
    rebuildSessionVisuals(mode, loaded);
    const fresh = createSimulation(mode);
    simRef.current = fresh;
    recordedRunRef.current = false;
    setCopiedCard(false);
    setCopiedLink(false);
    setShowSwarmModal(false);
    setDrill(null);
    syncHudFromSim(fresh);
  }, [clearGantryTimers, endReview, mode, rebuildSessionVisuals, syncHudFromSim]);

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
      clearRunParams(url,["ghost"]);
      window.history.replaceState({}, "", url.toString());
    }
  }, []);

  const switchMode = useCallback(
    (nextMode: GameMode) => {
      clearChallenger();
      setShowTourModal(false);
      setShowLeague(false);
      setExperimentError(null);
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
      if(mode.kind==="daily"||mode.kind==="practice"||mode.kind==="league"){
        const current=sessionRef.current;
        const pendingAttempt={attemptNumber:(current.attempts.at(-1)?.attemptNumber??0)+1,launchQuality:quality};
        const reserved={...current,pendingAttempt};
        sessionRef.current=reserved;
        setSession(reserved);
        saveSession(mode,reserved);
      }
      reviewFramesRef.current=[];
      rememberReviewFrame(reviewFramesRef.current,sim);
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

    endReview();
    reviewFramesRef.current=[];
    clearGantryTimers();
    if(mode.kind==="daily"&&mode.route==="arcade"){launchRunNow("normal");return;}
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
  }, [clearGantryTimers, endReview, launchRunNow, mode, syncHudFromSim]);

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
    endReview();
    reviewFramesRef.current=[];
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
  }, [endReview, mode, rebuildSessionVisuals, syncHudFromSim]);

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

      const won = sim.status === "finished" && (sim.arcade!==null || sim.position === 1);
      const attemptNum = (cur.attempts.at(-1)?.attemptNumber ?? 0) + 1;
      const maxS = won ? sim.track.finishS : sim.player.s;

      const crashScar: CrashScar | null =
        !won && sim.crash && sim.crash.culpritArchetype !== "pace"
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
        retriesLeft:sim.arcade?.retriesLeft,
        closestShaveMeters: sim.closestShaveMeters,
        closestShaveCarId: sim.closestShaveCarId,
      };

      const nextUnlockedChalk = won
        ? sim.track.finishS
        : Math.max(cur.unlockedChalkS, maxS + 38);

      const isNewBest = maxS >= cur.bestS;
      const nextSession: SessionState = {
        ...cur,
        pendingAttempt: undefined,
        attempts: mode.kind==="free-practice" ? [...cur.attempts,record].slice(-6) : [...cur.attempts, record],
        unlockedChalkS: nextUnlockedChalk,
        bestS: isNewBest ? maxS : cur.bestS,
        bestPath: isNewBest ? [...sim.pathHistory] : cur.bestPath,
        won: cur.won || won,
        completed: Boolean(sim.arcade) || cur.won || won || (mode.kind!=="free-practice" && attemptNum >= MAX_ATTEMPTS),
      };

      sessionRef.current = nextSession;
      setSession(nextSession);
      saveSession(mode, nextSession);
      rebuildSessionVisuals(mode, nextSession);

      if(won && mode.kind==="league"){
        const progress=leagueWin(loadLeagueProgress(),mode.chapter,attemptNum,sim.time);
        setLeagueProgress(progress);saveLeagueProgress(progress);
      }
      if (won && (mode.kind==="practice" || (mode.kind==="daily" && mode.route==="classic"))) {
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
      if (showTourModal || showSwarmModal || showLeague || drill || pitPanel || e.target instanceof HTMLSelectElement || e.target instanceof HTMLInputElement) return;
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
      if (incidentReviewRef.current && (k===" "||k==="enter"||k==="r") && !e.repeat) {
        endReview();return;
      }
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
  }, [endReview, handleLaunchReaction, showSwarmModal, showTourModal, showLeague, drill, pitPanel, startGantrySequence]);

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
        const prevTick = sim.tick;
        const prevOvertakes = sim.overtakeEvents.length;
        const prevNearMisses = sim.nearMissEvents.length;
        const prevDamages = sim.gauntlet?.damageEvents ?? sim.arcade?.damageEvents ?? 0;
        const prevRepairs = sim.gauntlet?.repairEvents ?? 0;

        if (sim.status === "running" || sim.hitStopTimer > 0) {
          stepSimulation(sim, inputRef.current);
          if (sim.tick!==prevTick && !sim.gauntlet && !sim.arcade) rememberReviewFrame(reviewFramesRef.current,sim);
        }

        if (sim.overtakeEvents.length > prevOvertakes) {
          const latest = sim.overtakeEvents[sim.overtakeEvents.length - 1];
          audioRef.current?.playOvertake(latest.newPosition);
        }

        if (sim.nearMissEvents.length > prevNearMisses) {
          const latest = sim.nearMissEvents[sim.nearMissEvents.length - 1];
          audioRef.current?.playNearMiss(latest.streak);
        }

        if ((sim.gauntlet?.damageEvents??sim.arcade?.damageEvents??0)>prevDamages && sim.status === "running") {
          audioRef.current?.playCrash();
          syncHudFromSim(sim);
        }

        if (sim.gauntlet && sim.gauntlet.repairEvents > prevRepairs) {
          audioRef.current?.playRepairChime();
          syncHudFromSim(sim);
        }

        if (prevStatus === "running" && sim.status === "crashed") {
          if(sim.crash?.culpritArchetype==="pace")audioRef.current?.playFinish();
          else audioRef.current?.playCrash();
          if(!sim.gauntlet && !sim.arcade && !renderOptionsRef.current.reducedMotion) {
            const review=createIncidentReview(reviewFramesRef.current,sim);
            if(review){incidentReviewRef.current=review;setReviewing(true);}
          }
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

      const review=incidentReviewRef.current;
      if(review && (renderOptionsRef.current.reducedMotion || review.elapsed>=reviewDuration(review))) endReview();
      else if(review && sim.hitStopTimer<=0) review.elapsed+=dt;
      const activeReview=incidentReviewRef.current && sim.hitStopTimer<=0 ? incidentReviewRef.current : null;
      const shownSim=activeReview ? reviewFrame(activeReview) : sim;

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
        const key = [w,h,dpr,shownSim.tick,shownSim.status,shownSim.hitStopTimer,options.quality,options.reducedMotion,showGhostsRef.current,challengerGhostRef.current?.label].join(":");
        if (ctx && (shownSim.status==="running" || lastRenderState!==shownSim || lastRenderSession!==sessionRef.current || lastChallenger!==challengerGhostRef.current || lastRenderKey!==key)) {
          lastRenderState=shownSim;lastRenderSession=sessionRef.current;lastChallenger=challengerGhostRef.current;lastRenderKey=key;
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          renderSimulation(
            ctx,
            w,
            h,
            shownSim,
            activeReview ? 0 : sessionRef.current.unlockedChalkS,
            activeReview ? [] : sessionRef.current.bestPath,
            crashScarsRef.current,
            activeReview ? [] : attemptGhostsRef.current,
            !activeReview && showGhostsRef.current,
            activeReview ? null : challengerGhostRef.current,
            undefined,
            options,
            activeReview?.impact
          );
        }
      }

      rafId = requestAnimationFrame(frame);
    };

    rafId = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(rafId);
  }, [endReview, finalizeRun, syncHudFromSim]);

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
    const url=new URL(origin);url.searchParams.set("ghost",encoded);return compactRunUrl(url);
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
    if (!winningAttempt || (mode.kind !== "practice" && !(mode.kind === "daily" && mode.route === "classic"))) return null;
    return evaluateMedals(
      mode.trackId,
      winningAttempt.attemptNumber,
      winningAttempt.time,
      winningAttempt.nearMissCount ?? 0,
      true
    );
  }, [mode, winningAttempt]);

  const failedAttempt=[...session.attempts].reverse().find(a=>!a.won&&a.rleInputs);
  const drillAttempt=[...session.attempts].reverse().find(a=>!a.won&&a.rleInputs&&a.crashScar);
  const openDrill=()=>{
    if(!drillAttempt)return;
    const next=makeDrill(mode,drillAttempt);
    if(!next){setExperimentError("This run has no replayable physical crash.");return;}
    endReview();inputRef.current={left:false,right:false,brake:false};
    setExperimentError(null);setDrill(next);
  };
  const openPit=()=>{
    if(!failedAttempt)return;
    const link=pitRequest(mode,failedAttempt);
    if(!link){setExperimentError("Couldn't open that failed run. Try another recorded crash.");return;}
    endReview();inputRef.current={left:false,right:false,brake:false};
    setExperimentError(null);setPitPanel({link,invite:true});
  };
  const closePit=()=>{
    if(pitPanel&&!pitPanel.invite){
      const url=new URL(window.location.href);
      clearRunParams(url,["pit","mark","result"]);
      window.history.replaceState({}, "", url);
    }
    setPitPanel(null);
  };
  const enterLeague=(index:number)=>{
    if(!canEnterLeague(leagueProgress,index))return;
    const next=getLeagueMode(index);
    if(next)switchMode(next);
  };
  const nextLeagueChapter=mode.kind==="league"&&session.won&&canEnterLeague(leagueProgress,mode.chapter+1)?mode.chapter+1:null;

  const attemptsUsed = session.attempts.at(-1)?.attemptNumber ?? 0;
  const nextAttemptNumber = isFreePractice ? attemptsUsed + 1 : Math.min(MAX_ATTEMPTS, attemptsUsed + 1);
  const attemptsLeft = Math.max(0,MAX_ATTEMPTS-attemptsUsed);
  const isDriving = hud.status === "running" && gantryPhase === "idle";
  const turnCount = track.sectors?.length ?? 1;
  const turnIndex = getTurnIndex(track,hud.progress*track.finishS);
  const retriesLeft = session.completed ? (session.attempts.at(-1)?.retriesLeft??0) : (hud.retriesLeft??ARCADE_RETRIES);
  const attemptText = isArcade ? `${retriesLeft} LEFT` : isFreePractice ? "UNLIMITED" : session.completed && !session.won ? "0 LEFT" : hud.status==="crashed" ? `${attemptsLeft} LEFT` : session.won ? `WON IN ${attemptsUsed}` : `TRY ${nextAttemptNumber}/${MAX_ATTEMPTS}`;

  return (
    <main className="relative flex h-dvh w-screen flex-col overflow-hidden bg-[#0B0D10] text-[#E8EBF0] select-none">
      {/* Contextual-Focus Top Telemetry Strip (melts away completely while driving!) */}
      <header
        data-testid="top-hud"
        className={`absolute inset-x-0 top-0 z-20 flex flex-wrap items-center justify-between gap-2 px-3 py-2 transition-all duration-200 sm:px-5 ${
          isDriving
            ? "border-b border-white/10 bg-[#101923]/95 backdrop-blur-none"
            : "border-b border-white/[0.08] bg-[#0E1116]/95 backdrop-blur-md"
        }`}
      >
        {/* Left: High-signal driving readouts */}
        <div className="flex items-center gap-3 font-mono tabular-nums sm:gap-4">
          {/* Brand wordmark (fades out while driving) */}
          <div
            data-testid="hud-brand"
            className={`items-center gap-2 ${isDriving?"hidden":"hidden sm:flex"}`}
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
            /* The game goal and remaining attempts are essential, even in motion. */
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 sm:gap-x-5">
              <div className="flex flex-col">
                <span className="text-[9px] font-bold tracking-widest text-slate-400">{isArcade?"REACH FINISH":"FINISH FIRST"}</span>
                <span data-testid="hud-position" className={`text-sm font-bold ${hud.position===1?"text-emerald-400":"text-white"}`}>POSITION {hud.position}/16</span>
              </div>
              <div className="flex flex-col border-l border-white/15 pl-3">
                <span className="text-[9px] font-bold tracking-widest text-slate-400">{isArcade?"RETRIES":isFreePractice?"PRACTICE":"ATTEMPTS"}</span>
                <span data-testid="hud-attempts" className="font-bold text-sm text-[#FFB020]">{attemptText}</span>
              </div>
              <div className="flex flex-col border-l border-white/15 pl-3">
                <span className="text-[9px] font-bold tracking-widest text-slate-400">COURSE</span>
                <span data-testid="hud-turn" className="font-bold text-sm text-slate-200">TURN {turnIndex}/{turnCount}</span>
              </div>
              <span data-testid="hud-time" className="hidden text-xs font-semibold text-slate-400 sm:inline">{hud.time.toFixed(2)}s</span>
              {challengerGhost && (
                <span data-testid="challenger-badge" className="inline-flex items-center gap-1 rounded border border-cyan-400/40 bg-cyan-500/10 px-2 py-0.5 text-[10px] font-semibold text-cyan-300">
                  <span>vs. {(challengerGhost.finishTime ?? 0).toFixed(2)}s Ghost</span>
                  {!isDriving && <button type="button" aria-label="Clear challenger ghost" onClick={clearChallenger}>×</button>}
                </span>
              )}
            </div>
          )}
        </div>

        {/* Right: Non-essential controls — fade out completely (opacity-0 pointer-events-none) while driving! */}
        <div
          data-testid="hud-controls"
          className={`flex max-w-full flex-wrap items-center gap-2 sm:gap-3 transition-opacity duration-200 ${
            isDriving || gantryPhase!=="idle" ? "hidden" : "opacity-100"
          }`}
        >
          <nav aria-label="Track modes" className="flex max-w-full flex-wrap items-center gap-1 font-mono">
            <button
              type="button"
              onClick={() => switchMode(currentDailyMode(dateStr))}
              className={`rounded border px-2.5 py-1 text-[10px] font-bold tracking-widest transition ${
                mode.kind === "daily"
                  ? "border-[#FF5500] bg-[#FF5500] text-[#0B0D10]"
                  : "border-white/10 bg-[#141820] text-slate-400 hover:border-white/20 hover:text-slate-200"
              }`}
            >
              DAILY
            </button>

            <button type="button" data-testid="league-btn" onClick={()=>setShowLeague(true)}
              className={`rounded border px-2.5 py-1 text-[10px] font-bold tracking-widest ${mode.kind==="league"?"border-[#FFB020] bg-[#FFB020]/20 text-[#FFB020]":"border-white/10 bg-[#141820] text-slate-200"}`}>LEAGUE</button>

            <button
              type="button"
              data-testid="practice-btn"
              onClick={()=>switchMode(getFreePracticeMode(track.id))}
              className={`rounded border px-2.5 py-1 text-[10px] font-bold tracking-widest ${isFreePractice?"border-cyan-400/60 bg-cyan-500/20 text-cyan-200":"border-white/10 bg-[#141820] text-slate-300"}`}
            >PRACTICE</button>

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
        {!isGauntlet && (
          <div data-testid="race-progress" aria-label={`Race progress ${Math.round(hud.progress*100)} percent`} className="flex h-1 w-full overflow-hidden rounded bg-white/10" role="progressbar" aria-valuenow={Math.round(hud.progress*100)} aria-valuemin={0} aria-valuemax={100}>
            {(track.sectors??[{startS:0,endS:track.finishS}]).map((sector,i)=>{
              const length=sector.endS-sector.startS;
              const percent=Math.max(0,Math.min(1,(hud.progress*track.finishS-sector.startS)/length))*100;
              return <div key={i} className="relative mr-px h-full bg-white/10" style={{width:`${length/track.finishS*100}%`}}><div className="h-full bg-[#FFB020]" style={{width:`${percent}%`}} /></div>
            })}
          </div>
        )}
      </header>

      {/* Centered arcade racing viewport */}
      <div className="relative flex-1 overflow-hidden bg-[#14202a]">
        <canvas
          ref={canvasRef}
          data-testid="game-canvas"
          className="mx-auto block h-full w-full max-w-[960px] touch-none"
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
            className="absolute inset-x-0 top-24 z-30 sm:top-16 flex flex-col items-center px-4"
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
          <div className="absolute inset-0 z-10 flex items-center justify-center bg-[#0B0D10]/50 px-4 pb-4 pt-24 backdrop-blur-[1.5px] sm:py-4">
            <div className="w-full max-w-md max-h-full overflow-y-auto rounded-lg border border-white/[0.12] bg-[#0E1116]/95 p-4 sm:max-h-none sm:p-6 shadow-[0_24px_80px_rgba(0,0,0,0.8)]">
              <div className="flex items-center justify-between border-b border-white/[0.08] pb-3 font-mono text-[10px] tracking-[0.2em]">
                <span className={isGauntlet ? "text-emerald-400" : "text-[#FFB020]"}>
                  {isGauntlet
                    ? "ENDLESS SURVIVAL · 3 CHASSIS LIVES"
                    : isArcade ? `3 RETRIES · ${track.countryCode}` : isFreePractice ? "FREE PRACTICE · UNLIMITED RETRIES" : `${attemptsLeft} TRIES LEFT · ${track.countryCode}`}
                </span>
                <span className="text-slate-400">
                  {isGauntlet
                    ? gauntletBest.bestScore > 0
                      ? `PB ${gauntletBest.bestScore.toLocaleString("en-US")}`
                      : "12 SECTORS LOOP"
                    : challengerGhost
                    ? `VS ${(challengerGhost.finishTime ?? 0).toFixed(2)}S GHOST`
                    : session.unlockedChalkS > 0
                    ? "ROAD CLUES ACTIVE"
                    : `${turnCount} TURN${turnCount===1?"":"S"}`}
                </span>
              </div>

              <h2 className="mt-3 text-2xl font-bold tracking-tight text-white">
                {isGauntlet ? "Endless Night Gauntlet" : leagueChapter ? leagueChapter.title : track.name}
              </h2>
              <p className="mt-1 text-sm text-slate-400">
                {isGauntlet
                  ? "Chain all 12 night circuits non-stop at escalating pace. Clear 3 clean sectors to repair +1 chassis life."
                  : leagueChapter ? `${track.name} · ${leagueChapter.rival}` : track.subtitle}
              </p>
              {leagueChapter&&<div data-testid="league-lesson" className="mt-2 rounded border border-cyan-400/25 bg-cyan-500/5 p-2 text-xs leading-relaxed text-cyan-100"><span className="font-mono font-bold text-cyan-300">RIVAL BRIEF · {leagueChapter.rival}</span><p className="mt-1">{leagueChapter.lesson}</p></div>}
              {!isGauntlet && (
                <div data-testid="race-objective" className="mt-3 rounded border border-[#FFB020]/25 bg-[#FFB020]/8 p-3">
                  <p className="text-lg font-extrabold leading-tight text-white">{isArcade?"Reach the finish. Race the pack.":"Start last. Finish first."}</p>
                  <p className="mt-1 text-sm text-amber-100">{isArcade?"3 automatic retries.":isFreePractice?"Unlimited tries.":`${attemptsLeft} of 6 tries left for the whole race.`} {turnCount>1?`${turnCount} linked turns.`:"One short corner."}</p>
                  <p className="mt-1 text-xs text-slate-300">{isArcade?"Crash? Recover on the road and keep going. A fourth crash ends the race.":isFreePractice?"Every crash leaves a clue. Practice never spends daily tries.":"A lost or abandoned run spends a try. Crashes leave clues on the road."}</p>
                  {mode.kind==="daily"&&(mode.route==="reactive"||mode.route==="endurance"||mode.route==="arcade")&&<p data-testid="reactive-hint" className="mt-1 text-xs text-amber-200">Rivals defend the side you approach. Watch their arrows, then take the open line.</p>}
                </div>
              )}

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
                  : isArcade?"START RACE · SPACE":isFreePractice ? "PRACTICE NOW · SPACE" : `RACE · TRY ${nextAttemptNumber} OF 6 (SPACE)`}
              </button>

              <div className="mt-3 flex items-center justify-between font-mono text-[10px] tracking-wider text-slate-500">
                <span>STEER: ← → / A D</span>
                <span>BRAKE: ↓ / S</span>
              </div>
              {!isGauntlet&&!isFreePractice&&<button type="button" data-testid="practice-from-launch" onClick={()=>switchMode(getFreePracticeMode(track.id))} className="mt-2 w-full py-1.5 text-xs text-cyan-200 hover:text-white">Not ready? Practice one corner without limits</button>}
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

        {!isGauntlet && !isArcade && reviewing && (
          <div data-testid="incident-review" className="pointer-events-none absolute inset-x-0 top-24 z-30 flex justify-center px-3 sm:top-20">
            <div className="pointer-events-auto flex max-w-lg items-center gap-3 rounded border border-[#FFB020]/60 bg-[#111722]/95 px-3 py-2 shadow-xl">
              <div><p className="font-mono text-[10px] font-bold tracking-wider text-[#FFB020]">LAST MOMENT · ½ SPEED</p><p className="text-xs text-slate-200">{hud.crashMessage}</p></div>
              <button data-testid="skip-review" type="button" onClick={endReview} className="shrink-0 rounded border border-white/20 px-3 py-2 text-xs font-bold text-white">SKIP</button>
            </div>
          </div>
        )}

        {/* Forensic Incident Alert Strip (Daily / Tour) */}
        {!isGauntlet && !isArcade && !reviewing && hud.status === "crashed" && gantryPhase === "idle" && !session.completed && (
          <div className="absolute inset-x-0 top-32 z-20 flex justify-center px-3 sm:top-20">
            <div
              data-testid="forensic-banner"
              className="w-full max-w-xl rounded-lg border border-[#FF3B30]/50 bg-[#0E1116]/95 p-4 shadow-[0_20px_60px_rgba(0,0,0,0.85)] backdrop-blur-md"
            >
              <div className="flex flex-col items-stretch gap-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 font-mono text-[10px] font-bold tracking-[0.18em] text-[#FF3B30]">
                    <span className="h-1.5 w-1.5 rounded-full bg-[#FF3B30]" />
                    <span>
                      {hud.crash?.culpritArchetype==="pace"?"FINISHED, NOT FIRST":"CRASH RECORDED"} · {isFreePractice?"UNLIMITED PRACTICE":`${attemptsLeft} TRIES LEFT`}
                    </span>
                  </div>
                  <p className="mt-1.5 font-mono text-sm font-semibold uppercase tracking-wide text-white">
                    {hud.crashMessage}
                  </p>
                  <p data-testid="incident-lesson" className="mt-1 text-xs leading-relaxed text-slate-300">{incidentLesson(hud.crash)}</p>
                </div>
                <button
                  type="button"
                  data-testid="next-attempt-btn"
                  onClick={startGantrySequence}
                  className="w-full shrink-0 rounded bg-[#FF5500] sm:w-auto px-4 py-2.5 font-mono text-[11px] font-bold tracking-[0.15em] text-[#0B0D10] transition hover:bg-[#ff6a1f]"
                >
                  {isFreePractice?"TRY AGAIN":`TRY ${nextAttemptNumber}/6`} · SPACE
                </button>
              </div>
              <div className="mt-3 flex flex-wrap gap-2 border-t border-white/10 pt-2">
                {drillAttempt&&<button type="button" data-testid="second-chance-btn" onClick={openDrill} className="flex-1 rounded border border-[#FFB020]/45 bg-[#FFB020]/10 px-2 py-2 text-xs font-bold text-[#FFB020]">↶ SECOND CHANCE</button>}
                {failedAttempt&&<button type="button" data-testid="pit-wall-btn" onClick={openPit} className="flex-1 rounded border border-cyan-400/35 bg-cyan-500/10 px-2 py-2 text-xs font-bold text-cyan-200">ASK A FRIEND · PIT WALL</button>}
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
        {!isGauntlet && !reviewing && session.completed && (
          <div className="absolute inset-0 z-20 flex items-center justify-center bg-[#0B0D10]/75 p-4 backdrop-blur-sm">
            <div
              data-testid="summary-modal"
              className="w-full max-w-md max-h-full overflow-y-auto rounded-lg border border-white/[0.14] bg-[#0E1116] p-6 shadow-[0_28px_90px_rgba(0,0,0,0.9)]"
            >
              <div className="flex items-center justify-between border-b border-white/[0.08] pb-3 font-mono text-[10px] tracking-[0.2em]">
                <span className={session.won ? "text-emerald-400" : "text-[#FF3B30]"}>
                  {session.won ? `CHECKERED FLAG · P${session.attempts.at(-1)?.position??1}` : "SESSION COMPLETE · DNF"}
                </span>
                <span className="text-slate-500">TIMING SHEET</span>
              </div>

              <div className="mt-3 flex items-baseline justify-between gap-2">
                <h2 className="text-2xl font-bold tracking-tight text-white">
                  {isArcade ? session.won ? `Finished P${session.attempts.at(-1)?.position??1}!` : "Game over" : session.won
                    ? isFreePractice ? "Finished first!" : `Finished first in ${attemptsUsed}/6 tries`
                    : "No tries left"}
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

              {mode.kind==="league" && session.won && <p className="mt-2 text-sm text-emerald-300" data-testid="league-win">{nextLeagueChapter!==null?`${LEAGUE_CHAPTERS[nextLeagueChapter].title} unlocked!`: mode.chapter===LEAGUE_CHAPTERS.length-1 && leagueProgress[mode.chapter] ? "You beat the Night Final. Rival League complete!" : "First place! Finish earlier chapters to progress in the league."}</p>}
              {mode.kind==="league"&&<div className="mt-3 flex gap-2">
                {nextLeagueChapter!==null?<button data-testid="next-league-chapter" onClick={()=>enterLeague(nextLeagueChapter)} className="flex-1 rounded bg-[#ff5500] px-3 py-3 text-sm font-bold text-[#0B0D10]">NEXT RIVAL →</button>:<button data-testid="retry-league-session" onClick={resetPracticeSession} className="flex-1 rounded bg-[#ff5500] px-3 py-3 text-sm font-bold text-[#0B0D10]">{session.won?"REPLAY CHAPTER":"NEW LEAGUE SESSION"}</button>}
                <button onClick={()=>setShowLeague(true)} className="rounded border border-white/15 px-3 text-xs font-bold text-slate-200">LEAGUE</button>
              </div>}
              {isArcade&&<p className="mt-2 text-sm text-slate-300" data-testid="arcade-result-detail">{session.won?"Destination reached.":"Destination not reached."} {retriesLeft}/3 retries left.</p>}
              {!isArcade&&!session.won && <p className="mt-2 text-sm text-slate-300">Best position: {Math.min(16,...session.attempts.map(a=>a.position))}/16. You can still practice without using daily tries.</p>}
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
                  ▶ WATCH SWARM REPLAY &amp; SAVE CLIP
                </button>
              )}

              {(drillAttempt||failedAttempt)&&<div className="mt-2 flex gap-2">
                {drillAttempt&&<button type="button" data-testid="second-chance-btn" onClick={openDrill} className="flex-1 rounded border border-[#FFB020]/50 bg-[#FFB020]/10 p-2 text-xs font-bold text-[#FFB020]">SECOND CHANCE</button>}
                {failedAttempt&&<button type="button" data-testid="pit-wall-btn" onClick={openPit} className="flex-1 rounded border border-cyan-400/40 bg-cyan-500/10 p-2 text-xs font-bold text-cyan-200">PIT WALL</button>}
              </div>}
              <div className="mt-3 flex flex-wrap gap-2">
                <button
                  type="button"
                  data-testid="copy-share-btn"
                  onClick={copyShareCard}
                  className={`flex-1 rounded px-3 py-2.5 font-mono text-[11px] font-bold tracking-[0.14em] transition ${session.won?"bg-[#FF5500] text-[#0B0D10] hover:bg-[#ff6a1f]":"border border-white/15 bg-[#161a22] text-slate-200 hover:bg-white/10"}`}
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
                {mode.kind === "practice" || isFreePractice || isArcade ? (
                  <button
                    type="button"
                    onClick={resetPracticeSession}
                    className="rounded border border-white/15 bg-[#161a22] px-3 py-2.5 font-mono text-[11px] font-bold tracking-[0.12em] text-slate-200 hover:bg-white/10"
                  >
                    {isArcade?"PLAY AGAIN":"REPLAY"}
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => switchMode(getFreePracticeMode(track.id))}
                    className={`rounded px-3 py-2.5 font-mono text-[11px] font-bold tracking-[0.12em] ${!session.won?"bg-[#FF5500] text-[#0B0D10] hover:bg-[#ff6a1f]":"border border-white/15 bg-[#161a22] text-slate-200 hover:bg-white/10"}`}
                  >
                    FREE PRACTICE
                  </button>
                )}
              </div>
            </div>
          </div>
        )}
      </div>

      {showLeague&&<LeagueModal progress={leagueProgress} onSelect={enterLeague} onClose={()=>setShowLeague(false)}/>}
      {drill&&<SecondChanceModal drill={drill} options={{quality:visualQuality,reducedMotion}} onClose={()=>setDrill(null)}/>}
      {pitPanel&&<PitWallModal link={pitPanel.link} invite={pitPanel.invite} options={{quality:visualQuality,reducedMotion}} onClose={closePit}/>}
      {experimentError&&<div role="alert" className="absolute inset-x-0 bottom-24 z-40 flex justify-center px-3"><div className="flex items-center gap-2 rounded bg-[#15202a] p-3 text-sm text-slate-200">{experimentError}<button onClick={()=>setExperimentError(null)} className="p-1 text-white">✕</button></div></div>}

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
