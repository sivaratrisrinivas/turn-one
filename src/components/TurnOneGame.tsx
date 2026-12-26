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
  PRACTICE_TRACK_IDS,
  getDailyMode,
  getPracticeMode,
  getTodayDateStr,
  getTrack,
} from "@/game/tracks";
import {
  createEmptySession,
  formatShareCard,
  loadSession,
  saveSession,
} from "@/game/share";
import { renderSimulation } from "@/game/renderer";
import { TurnOneAudio } from "@/game/audio";
import type {
  AttemptRecord,
  CrashScar,
  GameMode,
  GhostReplay,
  InputState,
  SessionState,
  SimState,
  TrackId,
} from "@/game/types";

interface HudSnapshot {
  status: SimState["status"];
  position: number;
  speedKmh: number;
  time: number;
  progress: number;
  crashMessage: string | null;
  hitStopActive: boolean;
  nearMissCount: number;
  boostActive: boolean;
}

export default function TurnOneGame() {
  const [dateStr] = useState<string>(() => getTodayDateStr());
  const [mode, setMode] = useState<GameMode>(() => getDailyMode(getTodayDateStr()));
  const [session, setSession] = useState<SessionState>(() =>
    createEmptySession(getDailyMode(getTodayDateStr()))
  );
  const [muted, setMuted] = useState<boolean>(false);
  const [showGhosts, setShowGhosts] = useState<boolean>(true);
  const [copiedCard, setCopiedCard] = useState<boolean>(false);
  const [copiedLink, setCopiedLink] = useState<boolean>(false);
  const [challengerGhost, setChallengerGhost] = useState<GhostReplay | null>(null);
  const [hud, setHud] = useState<HudSnapshot>({
    status: "ready",
    position: 16,
    speedKmh: 180,
    time: 0,
    progress: 0,
    crashMessage: null,
    hitStopActive: false,
    nearMissCount: 0,
    boostActive: false,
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

  const track = useMemo(() => getTrack(mode.trackId), [mode.trackId]);

  const syncHudFromSim = useCallback((sim: SimState) => {
    setHud({
      status: sim.status,
      position: sim.position,
      speedKmh: Math.round(sim.player.v * 3.6),
      time: sim.time,
      progress: Math.max(0, Math.min(1, sim.player.s / sim.track.finishS)),
      crashMessage: sim.crash?.message ?? null,
      hitStopActive: sim.hitStopTimer > 0,
      nearMissCount: sim.nearMissCount,
      boostActive: sim.player.boostTimer > 0,
    });
  }, []);

  // Build attempt ghost pack & crash scars whenever session or mode updates
  const rebuildSessionVisuals = useCallback((activeMode: GameMode, sess: SessionState) => {
    const scars: CrashScar[] = [];
    const ghosts: GhostReplay[] = [];

    for (const att of sess.attempts) {
      if (!att.won && att.crashScar) {
        scars.push(att.crashScar);
      }
      if (!att.won && att.rleInputs) {
        const inputs = decodeInputStream(att.rleInputs);
        if (inputs && inputs.length > 0) {
          const replay = replayInputsToGhostFrames(activeMode, inputs);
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

  // Check ?ghost=... URL parameter on initial mount
  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      const params = new URLSearchParams(window.location.search);
      const rawGhost = params.get("ghost");
      if (!rawGhost) return;
      const decoded = decodeGhostChallenge(rawGhost);
      if (!decoded) return; // Gracefully ignore invalid/corrupt params

      const replay = replayInputsToGhostFrames(decoded.mode, decoded.inputs);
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

  // Keep refs in sync
  useEffect(() => {
    showGhostsRef.current = showGhosts;
  }, [showGhosts]);

  useEffect(() => {
    challengerGhostRef.current = challengerGhost;
  }, [challengerGhost]);

  // Load persisted session when mode changes
  useEffect(() => {
    const loaded = loadSession(mode);
    sessionRef.current = loaded;
    setSession(loaded);
    rebuildSessionVisuals(mode, loaded);
    const fresh = createSimulation(mode);
    simRef.current = fresh;
    recordedRunRef.current = false;
    setCopiedCard(false);
    setCopiedLink(false);
    syncHudFromSim(fresh);
  }, [mode, rebuildSessionVisuals, syncHudFromSim]);

  // Audio lifecycle
  useEffect(() => {
    audioRef.current = new TurnOneAudio();
    return () => {
      audioRef.current?.dispose();
      audioRef.current = null;
    };
  }, []);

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
      setMode(nextMode);
    },
    [clearChallenger]
  );

  const startAttempt = useCallback(() => {
    if (sessionRef.current.completed) return;
    audioRef.current?.startEngine();
    const sim = createSimulation(mode);
    sim.status = "running";
    simRef.current = sim;
    recordedRunRef.current = false;
    syncHudFromSim(sim);
  }, [mode, syncHudFromSim]);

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
    syncHudFromSim(fresh);
  }, [mode, rebuildSessionVisuals, syncHudFromSim]);

  const finalizeRun = useCallback(
    (sim: SimState) => {
      if (recordedRunRef.current) return;
      recordedRunRef.current = true;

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
    },
    [mode, rebuildSessionVisuals]
  );

  // Keyboard controls
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Space", " "].includes(e.key)) {
        e.preventDefault();
      }
      const k = e.key.toLowerCase();
      if (k === "arrowleft" || k === "a") inputRef.current.left = true;
      if (k === "arrowright" || k === "d") inputRef.current.right = true;
      if (k === "arrowdown" || k === "s") inputRef.current.brake = true;

      const sim = simRef.current;
      if (
        (k === " " || k === "enter" || k === "r") &&
        (sim.status === "ready" || (sim.status === "crashed" && sim.hitStopTimer <= 0))
      ) {
        startAttempt();
      } else if (
        sim.status === "ready" &&
        (k === "arrowleft" ||
          k === "arrowright" ||
          k === "a" ||
          k === "d" ||
          k === "arrowup" ||
          k === "w")
      ) {
        startAttempt();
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
  }, [startAttempt]);

  // Fixed-timestep 60Hz loop + high-DPI Canvas render
  useEffect(() => {
    let rafId = 0;
    let lastTime = performance.now();
    let accumulator = 0;
    let frameCounter = 0;

    const frame = (now: number) => {
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;
      accumulator += dt;

      const sim = simRef.current;
      while (accumulator >= DT) {
        const prevStatus = sim.status;
        const prevOvertakes = sim.overtakeEvents.length;
        const prevNearMisses = sim.nearMissEvents.length;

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
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        const rect = canvas.getBoundingClientRect();
        const w = Math.max(300, Math.floor(rect.width));
        const h = Math.max(300, Math.floor(rect.height));
        if (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(h * dpr)) {
          canvas.width = Math.floor(w * dpr);
          canvas.height = Math.floor(h * dpr);
        }
        const ctx = canvas.getContext("2d");
        if (ctx) {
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
            challengerGhostRef.current
          );
        }
      }

      rafId = requestAnimationFrame(frame);
    };

    rafId = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(rafId);
  }, [finalizeRun, syncHudFromSim]);

  const shareText = useMemo(() => formatShareCard(mode, session), [mode, session]);

  const bestShareableAttempt = useMemo(() => {
    const winAtt = session.attempts.find((a) => a.won && a.rleInputs);
    if (winAtt) return winAtt;
    const withInputs = session.attempts.filter((a) => a.rleInputs);
    if (withInputs.length === 0) return null;
    return withInputs.reduce((best, cur) => (cur.maxS > best.maxS ? cur : best), withInputs[0]);
  }, [session.attempts]);

  const challengeUrl = useMemo(() => {
    if (!bestShareableAttempt?.rleInputs) return "";
    const inputs = decodeInputStream(bestShareableAttempt.rleInputs);
    if (!inputs || inputs.length === 0) return "";
    const encoded = encodeGhostChallenge(mode, bestShareableAttempt.time, inputs);
    const origin =
      typeof window !== "undefined" ? window.location.origin : "https://turn-one-zeta.vercel.app";
    return `${origin}/?ghost=${encoded}`;
  }, [bestShareableAttempt, mode]);

  const copyShareCard = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(shareText);
      setCopiedCard(true);
      setTimeout(() => setCopiedCard(false), 2000);
    } catch {
      setCopiedCard(false);
    }
  }, [shareText]);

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

  const nextAttemptNumber = Math.min(MAX_ATTEMPTS, session.attempts.length + 1);
  const activeSegments = Math.min(6, Math.floor(hud.progress * 6));

  return (
    <main className="relative flex h-dvh w-screen flex-col overflow-hidden bg-[#0d0f13] text-slate-100 select-none">
      {/* Top Bar */}
      <header className="z-20 flex flex-wrap items-center justify-between gap-2 border-b border-white/10 bg-[#11141a]/95 px-3 py-2 backdrop-blur sm:px-5">
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-2">
            <span className="inline-block h-2.5 w-2.5 rounded-full bg-lime-400" />
            <h1 className="font-mono text-sm font-bold tracking-wider text-white sm:text-base">
              TURN ONE
            </h1>
          </div>
          <span className="hidden rounded bg-white/10 px-2 py-0.5 font-mono text-xs text-slate-300 sm:inline">
            {mode.kind === "daily"
              ? `DAILY #${mode.dayNumber} · ${track.name}`
              : `PRACTICE · ${track.name}`}
          </span>
        </div>

        {/* Mode Switcher & Toggles */}
        <nav aria-label="Track modes" className="flex items-center gap-1 overflow-x-auto">
          <button
            type="button"
            onClick={() => switchMode(getDailyMode(dateStr))}
            className={`rounded px-2.5 py-1 font-mono text-xs font-semibold transition ${
              mode.kind === "daily"
                ? "bg-lime-400 text-slate-950"
                : "bg-white/5 text-slate-300 hover:bg-white/10"
            }`}
          >
            Daily
          </button>
          {PRACTICE_TRACK_IDS.map((id: TrackId) => {
            const t = getTrack(id);
            const active = mode.kind === "practice" && mode.trackId === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => switchMode(getPracticeMode(id))}
                className={`whitespace-nowrap rounded px-2.5 py-1 font-mono text-xs font-semibold transition ${
                  active
                    ? "bg-lime-400 text-slate-950"
                    : "bg-white/5 text-slate-300 hover:bg-white/10"
                }`}
              >
                {t.name}
              </button>
            );
          })}
          <button
            type="button"
            data-testid="ghosts-toggle-btn"
            onClick={() => setShowGhosts((g) => !g)}
            className={`ml-1 whitespace-nowrap rounded px-2.5 py-1 font-mono text-xs transition ${
              showGhosts
                ? "bg-white/10 text-lime-300 hover:bg-white/15"
                : "bg-white/5 text-slate-400 hover:bg-white/10"
            }`}
          >
            Ghosts: {showGhosts ? "ON" : "OFF"}
          </button>
          <button
            type="button"
            onClick={toggleMute}
            aria-label={muted ? "Unmute audio" : "Mute audio"}
            className="rounded bg-white/5 px-2.5 py-1 font-mono text-xs text-slate-300 hover:bg-white/10"
          >
            {muted ? "Muted" : "Audio"}
          </button>
        </nav>
      </header>

      {/* Telemetry HUD Strip */}
      <div className="z-20 flex items-center justify-between gap-3 border-b border-white/5 bg-[#0f1217]/90 px-3 py-1.5 font-mono text-xs sm:px-5">
        <div className="flex items-center gap-3 tabular-nums sm:gap-4">
          <div>
            <span className="text-slate-500">POS </span>
            <span
              data-testid="hud-position"
              className={`text-base font-bold ${hud.position === 1 ? "text-lime-400" : "text-white"}`}
            >
              P{hud.position}
            </span>
          </div>
          <div>
            <span className="text-slate-500">SPD </span>
            <span
              data-testid="hud-speed"
              className={`font-semibold ${hud.boostActive ? "text-yellow-300" : "text-slate-200"}`}
            >
              {hud.speedKmh}
            </span>
            <span className="text-slate-500"> km/h</span>
          </div>
          <div>
            <span className="text-slate-500">TIME </span>
            <span data-testid="hud-time" className="font-semibold text-slate-200">
              {hud.time.toFixed(2)}s
            </span>
          </div>
          {hud.nearMissCount > 0 && (
            <span
              data-testid="hud-nearmiss"
              className={`rounded px-1.5 py-0.5 text-[11px] font-bold ${
                hud.boostActive
                  ? "bg-yellow-400/25 text-yellow-300"
                  : "bg-white/5 text-yellow-400/90"
              }`}
            >
              ⚡ {hud.nearMissCount}
            </span>
          )}
          {challengerGhost && (
            <span
              data-testid="challenger-badge"
              className="inline-flex items-center gap-1.5 rounded border border-sky-400/40 bg-sky-500/15 px-2 py-0.5 text-[11px] font-semibold text-sky-300"
            >
              <span>vs. {(challengerGhost.finishTime ?? 0).toFixed(2)}s Ghost</span>
              <button
                type="button"
                aria-label="Clear challenger ghost"
                onClick={clearChallenger}
                className="text-sky-200 hover:text-white"
              >
                ×
              </button>
            </span>
          )}
        </div>

        {/* 6-Segment Live Progress + Attempt Pips */}
        <div className="flex items-center gap-3">
          <div className="hidden items-center gap-1 sm:flex" aria-label="Track progress">
            {[0, 1, 2, 3, 4, 5].map((idx) => (
              <span
                key={idx}
                className={`h-2 w-5 rounded-sm transition-colors ${
                  idx < activeSegments ? "bg-lime-400" : "bg-white/10"
                }`}
              />
            ))}
          </div>
          <div className="flex items-center gap-1" aria-label="Attempts">
            {[1, 2, 3, 4, 5, 6].map((n) => {
              const rec = session.attempts[n - 1];
              const color = rec
                ? rec.won
                  ? "bg-lime-400"
                  : "bg-rose-500"
                : n === nextAttemptNumber && !session.completed
                ? "bg-white/50"
                : "bg-white/10";
              return <span key={n} className={`h-2.5 w-2.5 rounded-full ${color}`} />;
            })}
          </div>
        </div>
      </div>

      {/* Main Canvas Viewport */}
      <div className="relative flex-1 overflow-hidden">
        <canvas
          ref={canvasRef}
          data-testid="game-canvas"
          className="block h-full w-full touch-none"
        />

        {/* Chalk Legend (shown once chalk is unlocked) */}
        {session.unlockedChalkS > 0 && hud.status === "running" && (
          <div className="pointer-events-none absolute top-3 left-3 hidden rounded border border-white/10 bg-[#0f1217]/80 px-2.5 py-1.5 font-mono text-[11px] text-slate-300 backdrop-blur sm:block">
            <div className="mb-1 text-[10px] uppercase tracking-wider text-slate-400">
              Chalk unlocked: {Math.round(Math.min(track.finishS, session.unlockedChalkS))}m
            </div>
            <div className="flex items-center gap-2.5">
              <span className="text-[#ff5d67]">■ Brake</span>
              <span className="text-[#ff922b]">■ Dive</span>
              <span className="text-[#22d3ee]">■ Weave</span>
              <span className="text-[#f472b6]">■ Spin</span>
            </div>
          </div>
        )}

        {/* Ready Overlay */}
        {hud.status === "ready" && !session.completed && (
          <div className="absolute inset-0 z-10 flex items-center justify-center bg-black/45 p-4 backdrop-blur-[1px]">
            <div className="w-full max-w-md rounded-xl border border-white/15 bg-[#12161e]/95 p-6 text-center shadow-2xl">
              <p className="font-mono text-xs uppercase tracking-widest text-lime-400">
                Attempt {nextAttemptNumber} of {MAX_ATTEMPTS} ·{" "}
                {challengerGhost
                  ? `vs. ${(challengerGhost.finishTime ?? 0).toFixed(2)}s Ghost`
                  : session.unlockedChalkS > 0
                  ? "Chalk Active"
                  : "Blind Turn 1"}
              </p>
              <h2 className="mt-1 text-2xl font-bold tracking-tight text-white">
                {track.name}
              </h2>
              <p className="mt-1.5 text-sm text-slate-300">{track.subtitle}</p>
              <p className="mt-3 rounded-lg bg-white/5 px-3 py-2 font-mono text-xs text-slate-300">
                Weave from P16 to P1 untouched. Graze rivals for a slipstream kick. Crashes paint chalk &amp; scars onto the tarmac.
              </p>
              <button
                type="button"
                data-testid="launch-btn"
                onClick={startAttempt}
                className="mt-5 w-full rounded-lg bg-lime-400 px-5 py-3 font-mono text-sm font-bold tracking-wider text-slate-950 transition hover:bg-lime-300 active:scale-[0.99]"
              >
                LAUNCH ATTEMPT {nextAttemptNumber} (SPACE)
              </button>
              <p className="mt-3 font-mono text-[11px] text-slate-400">
                Steer: ← / → or A / D · Brake: ↓ or S
              </p>
            </div>
          </div>
        )}

        {/* Forensic Crash Banner */}
        {hud.status === "crashed" && !session.completed && (
          <div className="absolute inset-x-0 bottom-24 z-20 flex justify-center px-4 sm:bottom-8">
            <div
              data-testid="forensic-banner"
              className="w-full max-w-lg rounded-xl border border-rose-500/40 bg-[#151118]/95 p-4 shadow-2xl backdrop-blur"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="font-mono text-[11px] uppercase tracking-wider text-rose-400">
                    Attempt {session.attempts.length}/{MAX_ATTEMPTS} Crashed · Chalk &amp; Scar Saved
                  </p>
                  <p className="mt-1 text-base font-semibold text-white">
                    {hud.crashMessage}
                  </p>
                </div>
                <button
                  type="button"
                  data-testid="next-attempt-btn"
                  onClick={startAttempt}
                  className="shrink-0 rounded-lg bg-lime-400 px-4 py-2 font-mono text-xs font-bold text-slate-950 hover:bg-lime-300"
                >
                  TRY {nextAttemptNumber}/6
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Completed Summary / Share Card Modal */}
        {session.completed && (
          <div className="absolute inset-0 z-20 flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm">
            <div
              data-testid="summary-modal"
              className="w-full max-w-md rounded-xl border border-white/15 bg-[#12161e] p-6 shadow-2xl"
            >
              <p className="font-mono text-xs uppercase tracking-widest text-lime-400">
                {session.won ? "Checkered Flag · P1 Untouched" : "Out of Attempts"}
              </p>
              <h2 className="mt-1 text-2xl font-bold text-white">
                {session.won
                  ? `Solved in ${session.attempts.length}/6`
                  : `Best: P${Math.min(...session.attempts.map((a) => a.position))}`}
              </h2>

              {winningAttempt && (
                <div
                  data-testid="nearmiss-summary"
                  className="mt-2 flex flex-wrap items-center gap-2 font-mono text-xs text-yellow-300"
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
                className="mt-4 overflow-x-auto rounded-lg border border-white/10 bg-[#0b0e14] p-3 font-mono text-xs leading-relaxed text-slate-200"
              >
                {shareText}
              </pre>

              {session.attempts[session.attempts.length - 1]?.crashMessage && !session.won && (
                <p className="mt-2 font-mono text-xs text-rose-400">
                  Last run: {session.attempts[session.attempts.length - 1].crashMessage}
                </p>
              )}

              <div className="mt-5 flex flex-wrap gap-2">
                <button
                  type="button"
                  data-testid="copy-share-btn"
                  onClick={copyShareCard}
                  className="flex-1 rounded-lg bg-lime-400 px-3 py-2.5 font-mono text-xs font-bold text-slate-950 transition hover:bg-lime-300"
                >
                  {copiedCard ? "COPIED CARD" : "COPY SHARE CARD"}
                </button>
                {challengeUrl && (
                  <button
                    type="button"
                    data-testid="copy-challenge-btn"
                    onClick={copyChallengeLink}
                    className="flex-1 rounded-lg border border-sky-400/40 bg-sky-500/20 px-3 py-2.5 font-mono text-xs font-bold text-sky-200 transition hover:bg-sky-500/30"
                  >
                    {copiedLink ? "LINK COPIED" : "COPY CHALLENGE LINK"}
                  </button>
                )}
                {mode.kind === "practice" ? (
                  <button
                    type="button"
                    onClick={resetPracticeSession}
                    className="rounded-lg bg-white/10 px-3 py-2.5 font-mono text-xs font-semibold text-white hover:bg-white/15"
                  >
                    REPLAY
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => switchMode(getPracticeMode("monza-t1"))}
                    className="rounded-lg bg-white/10 px-3 py-2.5 font-mono text-xs font-semibold text-white hover:bg-white/15"
                  >
                    PRACTICE
                  </button>
                )}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Responsive Mobile Touch Controls */}
      <div className="z-20 grid grid-cols-3 gap-2 border-t border-white/10 bg-[#11141a] p-2.5 sm:hidden">
        <button
          type="button"
          aria-label="Steer Left"
          onPointerDown={() => {
            inputRef.current.left = true;
            if (simRef.current.status === "ready") startAttempt();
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
          className="touch-none rounded-lg bg-white/10 py-4 font-mono text-sm font-bold text-white active:bg-lime-400 active:text-slate-950"
        >
          ◀ LEFT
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
          className="touch-none rounded-lg bg-rose-500/20 py-4 font-mono text-sm font-bold text-rose-300 active:bg-rose-500 active:text-white"
        >
          BRAKE
        </button>
        <button
          type="button"
          aria-label="Steer Right"
          onPointerDown={() => {
            inputRef.current.right = true;
            if (simRef.current.status === "ready") startAttempt();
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
          className="touch-none rounded-lg bg-white/10 py-4 font-mono text-sm font-bold text-white active:bg-lime-400 active:text-slate-950"
        >
          RIGHT ▶
        </button>
      </div>
    </main>
  );
}
