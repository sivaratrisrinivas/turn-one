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
  getPracticeMode,
  getTodayDateStr,
} from "@/game/tracks";
import {
  countTotalMedals,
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
import { readText, writeText } from "@/game/storage";
import { blankInput, driveKey, PADDLES } from "@/game/controls";
import { isArcadeMode, hasReactivePack, isTacticalMode } from "@/game/dailyRules";
import { getTurnIndex, progressiveStage } from "@/game/raceStages";
import {ARCADE_RETRIES} from "@/game/arcade";
import {createIncidentReview,incidentLesson,rememberReviewFrame,reviewDuration,reviewFrame,type IncidentReview} from "@/game/incidentReview";
import { DEFAULT_RENDER_OPTIONS, QUALITY_DPR, type RenderOptions, type VisualQuality } from "@/game/circuitArt";
import { TurnOneAudio } from "@/game/audio";
import { GameButton, Metric, RaceCard, StatusLine, TrackBadges } from "./gameUi";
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
  GameMode,
  GauntletBest,
  GhostReplay,
  InputState,
  LaunchQuality,
  SessionState,
  SimState,
} from "@/game/types";

function snapshot(sim: SimState) {
  const hunter=sim.arcade?.kind==="tactical"?sim.arcade.hunter:null;
  return {
    status: sim.status, position: sim.position, time: sim.time,
    progress: Math.max(0, Math.min(1, sim.player.s / sim.track.finishS)),
    crash: sim.crash, gauntlet: sim.gauntlet ? {...sim.gauntlet} : null,
    retriesLeft: sim.arcade?.retriesLeft ?? null,
    hunter: hunter && {id:hunter.id,gap:Math.round(hunter.s-sim.player.s)},
  };
}
type Gantry = { kind: "idle" } | { kind: "counting"; lit: number } | { kind: "go"; since: number };
type Overlay =
  | { kind: "tour" | "league" | "swarm" }
  | { kind: "drill"; drill: PracticeDrill }
  | { kind: "pit"; link: PitLink; invite: boolean };

export default function TurnOneGame() {
  const [dateStr] = useState<string>(() => getTodayDateStr());
  const [mode, setMode] = useState<GameMode>(() => getDailyMode(getTodayDateStr()));
  const [session, setSession] = useState<SessionState>(() =>
    createEmptySession(getDailyMode(getTodayDateStr()))
  );
  const [championship, setChampionship] = useState<ChampionshipProgress>({});
  const [gauntletBest, setGauntletBest] = useState<GauntletBest>(() => ({
    bestScore: 0,
    bestSectors: 0,
    bestCircuitName: "Monza Bottleneck",
    bestTime: 0,
  }));
  const [gauntletNewPb, setGauntletNewPb] = useState<boolean>(false);

  const [overlay, setOverlay] = useState<Overlay | null>(null);
  const [leagueProgress,setLeagueProgress]=useState<LeagueProgress>({});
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
    const saved = readText("turn-one-visual-quality");
    if (saved==="low"||saved==="balanced"||saved==="high") setVisualQuality(saved);
    else if (window.matchMedia("(max-width: 640px)").matches) setVisualQuality("balanced");
    return () => motion.removeEventListener("change", update);
  }, []);
  useEffect(() => {
    renderOptionsRef.current = {quality:visualQuality,reducedMotion};
  }, [visualQuality,reducedMotion]);
  const changeQuality = (quality: VisualQuality) => {
    setVisualQuality(quality);
    writeText("turn-one-visual-quality", quality);
  };
  const [showGhosts, setShowGhosts] = useState<boolean>(true);
  const [copiedCard, setCopiedCard] = useState<boolean>(false);
  const [copiedLink, setCopiedLink] = useState<boolean>(false);
  const [challengerGhost, setChallengerGhost] = useState<GhostReplay | null>(null);

  // 5-Red-Lights F1 Gantry state
  const [gantry, setGantryState] = useState<Gantry>({kind:"idle"});
  const gantryRef = useRef<Gantry>(gantry);
  const setGantry = useCallback((next: Gantry) => { gantryRef.current = next; setGantryState(next); }, []);
  const gantryPhase = gantry.kind;
  const [launchCallout, setLaunchCallout] = useState<string | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [initialSimulation] = useState(() => createSimulation(mode));
  const simRef = useRef<SimState>(initialSimulation);
  const [hud, setHud] = useState(() => snapshot(initialSimulation));
  const reviewFramesRef = useRef<SimState[]>([]);
  const incidentReviewRef = useRef<IncidentReview | null>(null);
  const [reviewing,setReviewing] = useState(false);
  const endReview = useCallback(() => {
    incidentReviewRef.current=null;
    setReviewing(false);
  }, []);
  const sessionRef = useRef<SessionState>(session);
  const inputRef = useRef<InputState>(blankInput());
  const audioRef = useRef<TurnOneAudio | null>(null);
  const recordedRunRef = useRef<boolean>(false);
  const showGhostsRef = useRef<boolean>(true);
  const attemptGhostsRef = useRef<GhostReplay[]>([]);
  const crashScarsRef = useRef<CrashScar[]>([]);
  const challengerGhostRef = useRef<GhostReplay | null>(null);

  const gantryTimersRef = useRef<number[]>([]);

  const track = useMemo(() => getModeTrack(mode), [mode]);
  const totalMedals = useMemo(() => countTotalMedals(championship), [championship]);
  const isGauntlet = mode.kind === "gauntlet";
  const isArcade=isArcadeMode(mode);
  const isFreePractice = mode.kind === "free-practice";
  const leagueChapter=mode.kind==="league"?LEAGUE_CHAPTERS[mode.chapter]:null;

  const clearGantryTimers = useCallback(() => {
    for (const id of gantryTimersRef.current) {
      window.clearTimeout(id);
    }
    gantryTimersRef.current = [];
  }, []);

  const syncHudFromSim = useCallback((sim: SimState) => setHud(snapshot(sim)), []);
  const replaceSimulation = useCallback((sim: SimState) => {
    simRef.current = sim;
    recordedRunRef.current = false;
    syncHudFromSim(sim);
  }, [syncHudFromSim]);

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

    {
      const params = readRunParams(new URL(window.location.href));
      if(params.has("pit")){
        const link=parsePitLink(params);
        if(link)setOverlay({kind:"pit",link,invite:false});
        else setExperimentError("This Pit Wall link is incomplete or invalid.");
        return;
      }
      const rawGhost = params.get("ghost");
      if (!rawGhost) {
        setMode(getDailyMode(getTodayDateStr()));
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
    inputRef.current=blankInput();
    setGantry({kind:"idle"});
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
    replaceSimulation(createSimulation(mode));
    setCopiedCard(false);
    setCopiedLink(false);
    setOverlay(current => current?.kind === "pit" ? current : null);
  }, [clearGantryTimers, endReview, mode, rebuildSessionVisuals, setGantry, replaceSimulation]);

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
      setOverlay(null);
      setExperimentError(null);
      setMode(nextMode);
    },
    [clearChallenger]
  );

  const launchRunNow = useCallback(
    (quality: LaunchQuality) => {
      clearGantryTimers();
      setGantry({kind:"idle"});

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
      replaceSimulation(sim);
      setGauntletNewPb(false);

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
    [clearGantryTimers, mode, setGantry, replaceSimulation]
  );

  const startGantrySequence = useCallback(() => {
    if (mode.kind !== "gauntlet" && sessionRef.current.completed) return;
    if (gantryRef.current.kind !== "idle") return;

    endReview();
    reviewFramesRef.current=[];
    clearGantryTimers();
    if(isArcadeMode(mode)){launchRunNow("normal");return;}
    setLaunchCallout(null);
    setCopiedCard(false);

    replaceSimulation(createSimulation(mode, "normal"));

    setGantry({kind:"counting",lit:1});
    audioRef.current?.playLightBeep();

    for (let i = 2; i <= 5; i++) {
      const tid = window.setTimeout(() => {
        if (gantryRef.current.kind !== "counting") return;
        setGantry({kind:"counting",lit:i});
        audioRef.current?.playLightBeep();
      }, (i - 1) * 130);
      gantryTimersRef.current.push(tid);
    }

    const holdOffset = hashString(`${mode.seed}-${sessionRef.current.attempts.length}`) % 65;
    const lightsOutMs = 4 * 130 + 165 + holdOffset;

    const goTid = window.setTimeout(() => {
      if (gantryRef.current.kind !== "counting") return;
      setGantry({kind:"go",since:performance.now()});

      const autoTid = window.setTimeout(() => {
        if (gantryRef.current.kind === "go") {
          launchRunNow("normal");
        }
      }, 185);
      gantryTimersRef.current.push(autoTid);
    }, lightsOutMs);
    gantryTimersRef.current.push(goTid);
  }, [clearGantryTimers, endReview, launchRunNow, mode, setGantry, replaceSimulation]);

  const handleLaunchReaction = useCallback(() => {
    if (gantryRef.current.kind === "counting") {
      launchRunNow("bog");
    } else if (gantryRef.current.kind === "go") {
      const delta = performance.now() - gantryRef.current.since;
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
    replaceSimulation(createSimulation(mode));
    setCopiedCard(false);
    setCopiedLink(false);
    setOverlay(null);
  }, [endReview, mode, rebuildSessionVisuals, replaceSimulation]);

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
      if (overlay !== null || e.target instanceof HTMLSelectElement || e.target instanceof HTMLInputElement) return;
      if (["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Space", " "].includes(e.key)) {
        e.preventDefault();
      }
      const k = e.key.toLowerCase();
      const control = driveKey(k);
      if (control) inputRef.current[control] = true;

      if (
        (gantryRef.current.kind === "counting" || gantryRef.current.kind === "go") &&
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
      const control = driveKey(e.key);
      if (control) inputRef.current[control] = false;
    };

    const onBlur = () => { inputRef.current = blankInput(); };
    window.addEventListener("blur", onBlur);
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    return () => {
      window.removeEventListener("blur", onBlur);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
    };
  }, [endReview, handleLaunchReaction, overlay, startGantrySequence]);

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
          renderSimulation(ctx, w, h, shownSim, {
            options, scars: crashScarsRef.current,
            ...(activeReview ? {overlay:{kind:"review",impact:activeReview.impact}} : {
              clues: {unlockedS:sessionRef.current.unlockedChalkS,path:sessionRef.current.bestPath},
              ghosts: [...(showGhostsRef.current ? attemptGhostsRef.current : []), ...(challengerGhostRef.current ? [challengerGhostRef.current] : [])],
            }),
          });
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

  const failedAttempt=session.attempts.findLast(a=>!a.won&&a.rleInputs);
  const drillAttempt=session.attempts.findLast(a=>!a.won&&a.rleInputs&&a.crashScar);
  const openDrill=()=>{
    if(!drillAttempt)return;
    const next=makeDrill(mode,drillAttempt);
    if(!next){setExperimentError("This run has no replayable physical crash.");return;}
    endReview();inputRef.current=blankInput();
    setExperimentError(null);setOverlay({kind:"drill",drill:next});
  };
  const openPit=()=>{
    if(!failedAttempt)return;
    const link=pitRequest(mode,failedAttempt);
    if(!link){setExperimentError("Couldn't open that failed run. Try another recorded crash.");return;}
    endReview();inputRef.current=blankInput();
    setExperimentError(null);setOverlay({kind:"pit",link,invite:true});
  };
  const closePit=()=>{
    if(overlay?.kind==="pit"&&!overlay.invite){
      const url=new URL(window.location.href);
      clearRunParams(url,["pit","mark","result"]);
      window.history.replaceState({}, "", url);
    }
    setOverlay(null);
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
  const stage = progressiveStage(mode, track, hud.progress * track.finishS);
  const retriesLeft = session.completed ? (session.attempts.at(-1)?.retriesLeft??0) : (hud.retriesLeft??ARCADE_RETRIES);
  const attemptText = isArcade ? `${retriesLeft} LEFT` : isFreePractice ? "UNLIMITED" : session.completed && !session.won ? "0 LEFT" : hud.status==="crashed" ? `${attemptsLeft} LEFT` : session.won ? `WON IN ${attemptsUsed}` : `TRY ${nextAttemptNumber}/${MAX_ATTEMPTS}`;

  // Exactly one race screen. A recovery or a level change leaves it in "drive".
  const g = hud.gauntlet;
  const screen = gantry.kind !== "idle" ? "gantry"
    : reviewing ? "review"
    : g && hud.status === "crashed" ? "gauntlet-result"
    : session.completed ? "summary"
    : hud.status === "ready" ? "launch"
    : hud.status === "crashed" && !isArcade ? "incident" : "drive";
  const activeOptions = {quality: visualQuality, reducedMotion};
  const nav = [
    {label:"DAILY", active: mode.kind==="daily", tone:"orange", click:()=>switchMode(getDailyMode(dateStr))},
    {label:"LEAGUE", id:"league-btn", active:mode.kind==="league", tone:"amber", click:()=>setOverlay({kind:"league"})},
    {label:"PRACTICE", id:"practice-btn", active:isFreePractice, tone:"cyan", click:()=>switchMode(getFreePracticeMode(track.id))},
    {label:`TOUR (${totalMedals}/36)`, id:"tour-btn", active:mode.kind==="practice", tone:"amber", click:()=>setOverlay({kind:"tour"})},
    {label:"GAUNTLET", id:"gauntlet-btn", active:isGauntlet, tone:"green", click:()=>switchMode(getGauntletMode(`gauntlet-${Date.now()}`))},
  ] satisfies {label:string;id?:string;active:boolean;tone:"orange"|"amber"|"cyan"|"green";click:()=>void}[];

  const attemptTools = (fullLabel = false) => (drillAttempt || failedAttempt) && <div className="mt-3 flex flex-wrap gap-2 border-t border-white/10 pt-2">
    {drillAttempt && <GameButton data-testid="second-chance-btn" tone="amber" className="flex-1" onClick={openDrill}>SECOND CHANCE</GameButton>}
    {failedAttempt && <GameButton data-testid="pit-wall-btn" tone="cyan" className="flex-1" onClick={openPit}>{fullLabel ? "ASK A FRIEND · PIT WALL" : "PIT WALL"}</GameButton>}
  </div>;

  const resultPosition = session.attempts.at(-1)?.position ?? 1;
  const retryMode = mode.kind === "practice" || isFreePractice || isArcade;
  const resultTitle = isArcade ? session.won ? `Finished P${resultPosition}!` : "Game over"
    : !session.won ? "No tries left" : isFreePractice ? "Finished first!" : `Finished first in ${attemptsUsed}/6 tries`;
  const medal = earnedMedals?.gold ? {label:"🥇 GOLD", color:"text-yellow-300"}
    : earnedMedals?.silver ? {label:"🥈 SILVER", color:"text-slate-200"}
    : earnedMedals ? {label:"🥉 BRONZE", color:"text-amber-400"} : null;

  return <main className="relative flex h-dvh w-screen flex-col overflow-hidden bg-[#0B0D10] text-[#E8EBF0] select-none">
    <header data-testid="top-hud" className="absolute inset-x-0 top-0 z-20 flex flex-wrap items-center justify-between gap-2 border-b border-white/10 bg-[#101923]/95 px-3 py-2 sm:px-5">
      <div className="flex flex-wrap items-center gap-3 font-mono tabular-nums sm:gap-4">
        <div data-testid="hud-brand" className={isDriving ? "hidden" : "hidden items-center gap-2 sm:flex"}>
          <span className="h-2 w-2 rounded-full bg-[#FF5500] shadow-[0_0_8px_rgba(255,85,0,0.85)]" />
          <h1 className="text-xs font-bold tracking-[0.2em]">TURN ONE</h1>
        </div>
        {g ? <div className="flex items-center gap-3">
          <div data-testid="gauntlet-lives" className="flex items-center gap-1.5" aria-label="Chassis lives">
            {[1,2,3].map(life => <span key={life} className={`h-2.5 w-2.5 rounded-full ${life > g.lives ? "border border-[#FF3B30]/50 bg-[#FF3B30]/15" : g.lives===1 ? "bg-[#FFB020]" : "bg-emerald-400"}`}/>)}
          </div>
          <span data-testid="gauntlet-sector" className="text-xs font-bold text-[#FFB020]">S{g.sector}</span>
          <span data-testid="gauntlet-score" className="text-sm font-bold text-white">{g.score.toLocaleString("en-US")}</span>
          {g.combo > 1 && <span data-testid="gauntlet-combo" className="rounded border border-yellow-300/50 bg-yellow-400/15 px-1.5 text-[11px] font-bold text-yellow-300">×{g.combo}</span>}
        </div> : <div className="flex flex-wrap items-center gap-x-3 gap-y-1 sm:gap-x-5">
          <Metric label={isArcade ? "REACH FINISH" : "FINISH FIRST"} bordered={false}>
            <span data-testid="hud-position" className={`text-sm font-bold ${hud.position===1 ? "text-emerald-400" : "text-white"}`}>POSITION {hud.position}/16</span>
            {hud.hunter&&<span data-testid="hud-hunter" className="text-[10px] font-bold text-amber-300">HUNTER #{hud.hunter.id} · {Math.abs(hud.hunter.gap)}m {hud.hunter.gap>0?"AHEAD":"BEHIND"}</span>}
          </Metric>
          <Metric label={isArcade ? "RETRIES" : isFreePractice ? "PRACTICE" : "ATTEMPTS"}>
            <span data-testid="hud-attempts" className="text-sm font-bold text-[#FFB020]">{attemptText}</span>
          </Metric>
          <Metric label="COURSE">
            <span data-testid="hud-turn" className="text-sm font-bold text-slate-200">TURN {turnIndex}/{turnCount}</span>
            {stage && <span data-testid="hud-level" className="text-[10px] font-bold text-amber-300">LEVEL {stage.level}/3 · {stage.name}</span>}
          </Metric>
          <span data-testid="hud-time" className="hidden text-xs font-semibold text-slate-400 sm:inline">{hud.time.toFixed(2)}s</span>
          {challengerGhost && <span data-testid="challenger-badge" className="inline-flex items-center gap-1 rounded border border-cyan-400/40 bg-cyan-500/10 px-2 py-0.5 text-[10px] font-semibold text-cyan-300">
            vs. {(challengerGhost.finishTime ?? 0).toFixed(2)}s Ghost
            {!isDriving && <button type="button" aria-label="Clear challenger ghost" onClick={clearChallenger}>×</button>}
          </span>}
        </div>}
      </div>
      <nav data-testid="hud-controls" aria-label="Track modes" className={`flex max-w-full flex-wrap items-center gap-1 ${isDriving || gantry.kind !== "idle" ? "hidden" : ""}`}>
        {nav.map(item => <GameButton key={item.label} data-testid={item.id} compact tone={item.active ? item.tone : "neutral"} onClick={item.click}>{item.label}</GameButton>)}
        {!isGauntlet && <GameButton data-testid="ghosts-toggle-btn" compact tone={showGhosts ? "green" : "neutral"} onClick={()=>setShowGhosts(value=>!value)}>GHOSTS: {showGhosts ? "ON" : "OFF"}</GameButton>}
        <GameButton compact aria-label={muted ? "Unmute audio" : "Mute audio"} onClick={toggleMute}>{muted ? "MUTE" : "AUDIO"}</GameButton>
      </nav>
      {!g && <div data-testid="race-progress" aria-label={`Race progress ${Math.round(hud.progress*100)} percent`} className="flex h-1 w-full overflow-hidden rounded bg-white/10" role="progressbar" aria-valuenow={Math.round(hud.progress*100)} aria-valuemin={0} aria-valuemax={100}>
        {(track.sectors ?? [{startS:0,endS:track.finishS}]).map((sector, i) => {
          const length = sector.endS - sector.startS;
          const progress = Math.max(0, Math.min(1, (hud.progress*track.finishS - sector.startS)/length));
          return <div key={i} className="relative mr-px h-full bg-white/10" style={{width:`${length/track.finishS*100}%`}}>
            <div className="h-full bg-[#FFB020]" style={{width:`${progress*100}%`}}/>
          </div>;
        })}
      </div>}
    </header>

    <div className="relative flex-1 overflow-hidden bg-[#14202a]">
      <canvas ref={canvasRef} data-testid="game-canvas" className="mx-auto block h-full w-full max-w-[960px] touch-none"/>
      {launchCallout && <div className="pointer-events-none absolute inset-x-0 top-12 z-20 flex justify-center">
        <span data-testid="launch-callout" className={`rounded border px-3 py-1 font-mono text-xs font-bold ${launchCallout.includes("PERFECT") ? "border-cyan-400/60 bg-cyan-500/20 text-cyan-200" : "border-[#FF3B30]/60 bg-[#FF3B30]/20 text-[#FF3B30]"}`}>{launchCallout}</span>
      </div>}
      {screen === "gantry" && <div data-testid="f1-gantry" onPointerDown={handleLaunchReaction} className="absolute inset-x-0 top-28 z-30 flex justify-center px-4 sm:top-16">
        <div className="rounded-lg border border-white/15 bg-[#0E1116]/95 px-6 py-4 shadow-2xl">
          <div className="flex items-center gap-3">
            {[1,2,3,4,5].map(pod => <div key={pod} className="flex h-10 w-10 items-center justify-center rounded border border-white/10 bg-[#080A0D]">
              <span className={`h-6 w-6 rounded-full ${gantry.kind==="counting" && pod<=gantry.lit ? "bg-[#FF2A3B] shadow-[0_0_18px_rgba(255,42,59,0.95)]" : gantry.kind==="go" ? "bg-emerald-400" : "bg-white/[0.06]"}`}/>
            </div>)}
          </div>
          <p className="mt-2.5 text-center font-mono text-[10px] font-bold tracking-widest text-slate-400">{gantry.kind==="go" ? "LIGHTS OUT · TAP SPACE / ↑ NOW!" : "HOLD FOR LIGHTS OUT..."}</p>
        </div>
      </div>}
      {screen === "launch" && <RaceCard launch>
        <StatusLine tone={isGauntlet?"green":"amber"}
          left={isGauntlet ? "ENDLESS SURVIVAL · 3 CHASSIS LIVES" : isArcade ? `3 RETRIES · ${track.countryCode}` : isFreePractice ? "FREE PRACTICE · UNLIMITED RETRIES" : `${attemptsLeft} TRIES LEFT · ${track.countryCode}`}
          right={isGauntlet ? gauntletBest.bestScore > 0 ? `PB ${gauntletBest.bestScore.toLocaleString("en-US")}` : "12 SECTORS LOOP" : challengerGhost ? `VS ${(challengerGhost.finishTime??0).toFixed(2)}S GHOST` : session.unlockedChalkS > 0 ? "ROAD CLUES ACTIVE" : `${turnCount} TURN${turnCount===1?"":"S"}`}/>
        <h2 className="mt-3 text-2xl font-bold tracking-tight text-white">{isGauntlet ? "Endless Night Gauntlet" : leagueChapter?.title ?? track.name}</h2>
        <p className="mt-1 text-sm text-slate-400">{isGauntlet ? "Chain all 12 night circuits non-stop at escalating pace. Clear 3 clean sectors to repair +1 chassis life." : leagueChapter ? `${track.name} · ${leagueChapter.rival}` : track.subtitle}</p>
        {leagueChapter && <div data-testid="league-lesson" className="mt-2 rounded border border-cyan-400/25 bg-cyan-500/5 p-2 text-xs text-cyan-100">
          <span className="font-mono font-bold text-cyan-300">RIVAL BRIEF · {leagueChapter.rival}</span>
          <p className="mt-1">{leagueChapter.lesson}</p>
        </div>}
        {!isGauntlet && <>
          <div data-testid="race-objective" className="mt-3 rounded border border-[#FFB020]/25 bg-[#FFB020]/8 p-3">
            <p className="text-lg font-extrabold text-white">{isArcade ? "Reach the finish. Race the pack." : "Start last. Finish first."}</p>
            <p className="mt-1 text-sm text-amber-100">{isArcade ? "3 automatic retries." : isFreePractice ? "Unlimited tries." : `${attemptsLeft} of 6 tries left for the whole race.`} {turnCount>1 ? `${turnCount} linked turns.` : "One short corner."}</p>
            <p className="mt-1 text-xs text-slate-300">{isArcade ? "Crash? Recover on the road and keep going. A fourth crash ends the race." : isFreePractice ? "Every crash leaves a clue. Practice never spends daily tries." : "A lost or abandoned run spends a try. Crashes leave clues on the road."}</p>
            {hasReactivePack(mode) && <p data-testid="reactive-hint" className="mt-1 text-xs text-amber-200">{isTacticalMode(mode) ? "Watch moving gaps in traffic; brake to time the opening. When you take first, a rival hunts you. Three retries across all levels." : stage ? "Three levels: light traffic, defending rivals, then tighter turns. Your retries carry through." : "Rivals defend the side you approach. Watch their arrows, then take the open line."}</p>}
          </div>
          <TrackBadges track={track}/>
        </>}
        <GameButton data-testid="launch-btn" tone={isGauntlet?"green":"orange"} className="mt-4 w-full py-3" onClick={startGantrySequence}>
          {isGauntlet ? "START GAUNTLET · SPACE" : isArcade ? "START RACE · SPACE" : isFreePractice ? "PRACTICE NOW · SPACE" : `RACE · TRY ${nextAttemptNumber} OF 6 (SPACE)`}
        </GameButton>
        <div className="mt-3 flex justify-between font-mono text-[10px] tracking-wider text-slate-400"><span>STEER: ← → / A D</span><span>BRAKE: ↓ / S</span></div>
        {!isGauntlet && !isFreePractice && <button type="button" data-testid="practice-from-launch" onClick={()=>switchMode(getFreePracticeMode(track.id))} className="mt-2 w-full py-1.5 text-xs text-cyan-200">Not ready? Practice one corner without limits</button>}
        <label className="mt-3 flex items-center justify-between border-t border-white/10 pt-3 font-mono text-[10px] tracking-widest text-slate-400">
          VISUAL QUALITY
          <select aria-label="Visual quality" data-testid="visual-quality" value={visualQuality} onChange={e=>{const value=e.currentTarget.value;if(value==="low"||value==="balanced"||value==="high")changeQuality(value);}} className="rounded border border-white/15 bg-[#16212a] px-2 py-1.5 text-slate-100">
            <option value="low">PERFORMANCE</option><option value="balanced">BALANCED</option><option value="high">CINEMATIC</option>
          </select>
        </label>
      </RaceCard>}
      {screen === "review" && <div data-testid="incident-review" className="absolute inset-x-0 top-28 z-30 flex justify-center px-3 sm:top-20">
        <div className="flex max-w-lg items-center gap-3 rounded border border-[#FFB020]/60 bg-[#111722]/95 px-3 py-2 shadow-xl">
          <div><p className="font-mono text-[10px] font-bold text-[#FFB020]">LAST MOMENT · ½ SPEED</p><p className="text-xs text-slate-200">{hud.crash?.message}</p></div>
          <GameButton data-testid="skip-review" onClick={endReview}>SKIP</GameButton>
        </div>
      </div>}
      {screen === "incident" && <div className="absolute inset-x-0 top-32 z-20 flex justify-center px-3 sm:top-20">
        <section data-testid="forensic-banner" className="w-full max-w-xl rounded-lg border border-[#FF3B30]/50 bg-[#0E1116]/95 p-4 shadow-2xl">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <p className="font-mono text-[10px] font-bold tracking-wider text-[#FF3B30]">{hud.crash?.culpritArchetype==="pace" ? "FINISHED, NOT FIRST" : "CRASH RECORDED"} · {isFreePractice ? "UNLIMITED PRACTICE" : `${attemptsLeft} TRIES LEFT`}</p>
              <p className="mt-1.5 font-mono text-sm font-semibold uppercase text-white">{hud.crash?.message}</p>
              <p data-testid="incident-lesson" className="mt-1 text-xs text-slate-300">{incidentLesson(hud.crash)}</p>
            </div>
            <GameButton data-testid="next-attempt-btn" tone="orange" className="shrink-0" onClick={startGantrySequence}>{isFreePractice ? "TRY AGAIN" : `TRY ${nextAttemptNumber}/6`} · SPACE</GameButton>
          </div>
          {attemptTools(true)}
        </section>
      </div>}
      {screen === "gauntlet-result" && g && <RaceCard testId="gauntlet-summary-modal">
        <StatusLine tone="red" left="CHASSIS DESTROYED · 0/3 LIVES" right="GAUNTLET TELEMETRY"/>
        <div className="mt-3 flex justify-between gap-2">
          <div><p className="font-mono text-[10px] text-slate-400">TOTAL SCORE</p><h2 className="font-mono text-3xl font-bold text-white">{g.score.toLocaleString("en-US")}</h2></div>
          <span className="font-mono text-xs text-emerald-300">{gauntletNewPb ? "NEW PB!" : `PB ${gauntletBest.bestScore.toLocaleString("en-US")}`}</span>
        </div>
        <div className="mt-4 grid grid-cols-2 gap-2 font-mono">
          {[
            ["SECTORS CLEARED", `${g.sectorsCleared} (${g.furthestCircuitName})`],
            ["SURVIVAL TIME", `${hud.time.toFixed(1)}s`],
            ["OVERTAKES", g.totalOvertakes],
            ["MAX STREAK", `×${g.maxCombo}`],
          ].map(([label,value])=><div key={label} className="rounded border border-white/10 bg-[#131720] p-2.5">
            <p className="text-[10px] text-slate-400">{label}</p><p className="text-xs font-bold text-white">{value}</p>
          </div>)}
        </div>
        <pre data-testid="gauntlet-card-preview" className="mt-4 overflow-x-auto rounded border border-white/10 bg-[#080A0D] p-3 font-mono text-[11px] text-slate-200">{gauntletShareText}</pre>
        <div className="mt-4 flex gap-2">
          <GameButton data-testid="copy-gauntlet-btn" tone="orange" className="flex-1" onClick={copyShareCard}>{copiedCard ? "COPIED CARD" : "COPY GAUNTLET CARD"}</GameButton>
          <GameButton data-testid="drive-again-btn" tone="green" className="flex-1" onClick={startGantrySequence}>DRIVE AGAIN (SPACE)</GameButton>
        </div>
      </RaceCard>}
      {screen === "summary" && <RaceCard testId="summary-modal">
        <StatusLine tone={session.won?"green":"red"} left={session.won?`CHECKERED FLAG · P${resultPosition}`:"SESSION COMPLETE · DNF"} right="TIMING SHEET"/>
        <div className="mt-3 flex items-baseline justify-between gap-2">
          <h2 className="text-2xl font-bold tracking-tight text-white">{resultTitle}</h2>
          {medal && <span className={`font-mono text-xs font-bold ${medal.color}`}>{medal.label}</span>}
        </div>
        {mode.kind==="league" && <>
          {session.won && <p className="mt-2 text-sm text-emerald-300" data-testid="league-win">{nextLeagueChapter!==null ? `${LEAGUE_CHAPTERS[nextLeagueChapter].title} unlocked!` : mode.chapter===LEAGUE_CHAPTERS.length-1 && leagueProgress[mode.chapter] ? "You beat the Night Final. Rival League complete!" : "First place! Finish earlier chapters to progress in the league."}</p>}
          <div className="mt-3 flex gap-2">
            {nextLeagueChapter!==null ? <GameButton data-testid="next-league-chapter" tone="orange" className="flex-1" onClick={()=>enterLeague(nextLeagueChapter)}>NEXT RIVAL →</GameButton> : <GameButton data-testid="retry-league-session" tone="orange" className="flex-1" onClick={resetPracticeSession}>{session.won ? "REPLAY CHAPTER" : "NEW LEAGUE SESSION"}</GameButton>}
            <GameButton onClick={()=>setOverlay({kind:"league"})}>LEAGUE</GameButton>
          </div>
        </>}
        {isArcade ? <p className="mt-2 text-sm text-slate-300" data-testid="arcade-result-detail">{session.won ? "Destination reached." : "Destination not reached."} {retriesLeft}/3 retries left.</p>
          : !session.won && <p className="mt-2 text-sm text-slate-300">Best position: {Math.min(16,...session.attempts.map(a=>a.position))}/16. You can still practice without using daily tries.</p>}
        {winningAttempt && <div data-testid="nearmiss-summary" className="mt-2 font-mono text-xs text-[#FFB020]">
          ⚡ {winningAttempt.nearMissCount ?? 0} near-miss{winningAttempt.nearMissCount===1?"":"es"}
          {winningAttempt.closestShaveMeters != null && <span className="text-slate-300"> · {Math.max(1,Math.round(winningAttempt.closestShaveMeters*100))}cm shave {winningAttempt.closestShaveCarId && `(Car #${winningAttempt.closestShaveCarId})`}</span>}
        </div>}
        <pre data-testid="share-card-preview" className="mt-4 overflow-x-auto rounded border border-white/10 bg-[#080A0D] p-3 font-mono text-xs text-slate-200">{shareText}</pre>
        {session.attempts.some(a=>a.rleInputs) && <GameButton data-testid="open-swarm-btn" tone="green" className="mt-3 w-full" onClick={()=>setOverlay({kind:"swarm"})}>▶ WATCH SWARM REPLAY &amp; SAVE CLIP</GameButton>}
        {attemptTools()}
        <div className="mt-3 flex flex-wrap gap-2">
          <GameButton data-testid="copy-share-btn" tone={session.won?"orange":"neutral"} className="flex-1" onClick={copyShareCard}>{copiedCard ? "COPIED CARD" : "COPY SHARE CARD"}</GameButton>
          {challengeUrl && <GameButton data-testid="copy-challenge-btn" tone="cyan" className="flex-1" onClick={copyChallengeLink}>{copiedLink ? "LINK COPIED" : "COPY CHALLENGE LINK"}</GameButton>}
          <GameButton tone={!retryMode&&!session.won?"orange":"neutral"} onClick={retryMode ? resetPracticeSession : ()=>switchMode(getFreePracticeMode(track.id))}>{isArcade ? "PLAY AGAIN" : retryMode ? "REPLAY" : "FREE PRACTICE"}</GameButton>
        </div>
      </RaceCard>}
    </div>
    {overlay?.kind==="league" && <LeagueModal progress={leagueProgress} onSelect={enterLeague} onClose={()=>setOverlay(null)}/>}
    {overlay?.kind==="drill" && <SecondChanceModal drill={overlay.drill} options={activeOptions} onClose={()=>setOverlay(null)}/>}
    {overlay?.kind==="pit" && <PitWallModal link={overlay.link} invite={overlay.invite} options={activeOptions} onClose={closePit}/>}
    {overlay?.kind==="tour" && <ChampionshipModal progress={championship} activeTrackId={mode.trackId} isDailyActive={mode.kind==="daily"} onSelectCircuit={id=>switchMode(getPracticeMode(id))} onClose={()=>setOverlay(null)}/>}
    {overlay?.kind==="swarm" && <SwarmReplayModal mode={mode} session={session} renderOptions={activeOptions} onClose={()=>setOverlay(null)}/>}
    {experimentError && <div role="alert" className="absolute inset-x-0 bottom-24 z-40 flex justify-center px-3"><div className="flex items-center gap-2 rounded bg-[#15202a] p-3 text-sm text-slate-200">{experimentError}<button onClick={()=>setExperimentError(null)} className="p-1 text-white">✕</button></div></div>}
      <div className="z-20 grid grid-cols-3 gap-2 border-t border-white/[0.08] bg-[#0E1116] p-2.5 sm:hidden">
        {PADDLES.map(({key, label, accessible}) => {
          const release = () => { inputRef.current[key] = false; };
          return <button key={key} type="button" aria-label={accessible}
            onPointerDown={e => {
              e.currentTarget.setPointerCapture(e.pointerId);
              inputRef.current[key] = true;
              if (key !== "brake" && simRef.current.status === "ready" && gantryRef.current.kind === "idle") startGantrySequence();
            }}
            onPointerUp={release} onPointerCancel={release} onLostPointerCapture={release}
            className={`touch-none rounded border py-4 font-mono text-xs font-bold tracking-widest ${key === "brake"
              ? "border-[#FF3B30]/35 bg-[#FF3B30]/10 text-[#FF3B30] active:bg-[#FF3B30] active:text-white"
              : "border-white/10 bg-[#151922] text-slate-200 active:border-[#FFB020] active:bg-[#FFB020]/20 active:text-[#FFB020]"}`}>
            {label}
          </button>;
        })}
      </div>
    </main>
}
