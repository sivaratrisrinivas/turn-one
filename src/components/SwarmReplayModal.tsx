"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  DT,
  createSimulation,
  replayInputsToGhostFrames,
  stepSimulation,
} from "@/game/engine";
import { decodeInputStream, unpackInput } from "@/game/ghostCodec";
import { renderSimulation } from "@/game/renderer";
import type { RenderOptions } from "@/game/circuitArt";
import { getModeTrack } from "@/game/tracks";
import type {
  CrashScar,
  GameMode,
  GhostReplay,
  SessionState,
  SimState,
} from "@/game/types";

interface Props {
  mode: GameMode;
  session: SessionState;
  renderOptions: RenderOptions;
  onClose: () => void;
}

export default function SwarmReplayModal({ mode, session, renderOptions, onClose }: Props) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [playing, setPlaying] = useState<boolean>(true);
  const [slowMo, setSlowMo] = useState<boolean>(false);
  const [swarmOn, setSwarmOn] = useState<boolean>(true);
  const [curTick, setCurTick] = useState<number>(0);
  const [recording, setRecording] = useState<boolean>(false);
  const [recordSeconds, setRecordSeconds] = useState<number>(0);
  const [exportError, setExportError] = useState<string | null>(null);

  const track = useMemo(() => getModeTrack(mode), [mode]);

  // Pre-compute primary run states (tick-by-tick snapshots or deterministic replay) and all prior attempt ghosts
  const replayBundle = useMemo(() => {
    const primaryAttempt =
      session.attempts.find((a) => a.won && a.rleInputs) ??
      [...session.attempts].reverse().find((a) => a.rleInputs) ??
      null;

    const primaryInputs = primaryAttempt?.rleInputs
      ? decodeInputStream(primaryAttempt.rleInputs) ?? []
      : [];
    const primaryLaunch = primaryAttempt?.launchQuality ?? "normal";

    // Build all other failed attempts as Swarm Ghosts
    const swarmGhosts: GhostReplay[] = [];
    for (const att of session.attempts) {
      if (att.attemptNumber === primaryAttempt?.attemptNumber) continue;
      if (!att.rleInputs) continue;
      const inp = decodeInputStream(att.rleInputs);
      if (!inp || inp.length === 0) continue;
      const rep = replayInputsToGhostFrames(mode, inp, att.launchQuality ?? "normal");
      swarmGhosts.push({
        label: `#${att.attemptNumber}`,
        kind: "attempt",
        attemptNumber: att.attemptNumber,
        finishTime: rep.finishTime,
        crashScar: att.crashScar
          ? { ...att.crashScar, crashTick: rep.frames.length - 1 }
          : null,
        frames: rep.frames,
      });
    }

    const totalTicks = Math.max(
      primaryInputs.length,
      ...swarmGhosts.map((g) => g.frames.length)
    );

    return {
      primaryAttempt,
      primaryInputs,
      primaryLaunch,
      swarmGhosts,
      totalTicks: Math.max(1, totalTicks),
    };
  }, [mode, session.attempts]);

  const [initialSim] = useState(() => createSimulation(mode, replayBundle.primaryLaunch));
  const simCacheRef = useRef<SimState>(initialSim);
  const tickRef = useRef<number>(0);
  const playingRef = useRef<boolean>(true);
  const slowMoRef = useRef<boolean>(false);
  const swarmOnRef = useRef<boolean>(true);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);

  useEffect(() => {
    playingRef.current = playing;
  }, [playing]);
  useEffect(() => {
    slowMoRef.current = slowMo;
  }, [slowMo]);
  useEffect(() => {
    swarmOnRef.current = swarmOn;
  }, [swarmOn]);

  const seekToTick = useCallback(
    (targetTick: number) => {
      const clamped = Math.max(0, Math.min(replayBundle.totalTicks, targetTick));
      const sim = createSimulation(mode, replayBundle.primaryLaunch);
      for (let i = 0; i < clamped && i < replayBundle.primaryInputs.length; i++) {
        if (sim.status === "crashed" || sim.status === "finished") break;
        stepSimulation(sim, unpackInput(replayBundle.primaryInputs[i]));
      }
      simCacheRef.current = sim;
      tickRef.current = clamped;
      setCurTick(clamped);
    },
    [mode, replayBundle]
  );

  // Initialize at tick 0
  useEffect(() => {
    seekToTick(0);
  }, [seekToTick]);

  // Stop MediaRecorder cleanly on unmount
  useEffect(() => {
    return () => {
      if (recorderRef.current && recorderRef.current.state !== "inactive") {
        recorderRef.current.stop();
      }
    };
  }, []);

  // 60Hz Replay Render Loop
  useEffect(() => {
    let rafId = 0;
    let lastNow = performance.now();
    let acc = 0;

    const loop = (now: number) => {
      const dt = Math.min(0.05, (now - lastNow) / 1000);
      lastNow = now;
      const rate = slowMoRef.current ? 0.5 : 1.0;

      if (playingRef.current) {
        acc += dt * rate;
        while (acc >= DT) {
          acc -= DT;
          if (tickRef.current < replayBundle.totalTicks) {
            const sim = simCacheRef.current;
            const idx = tickRef.current;
            if (
              idx < replayBundle.primaryInputs.length &&
              sim.status !== "crashed" &&
              sim.status !== "finished"
            ) {
              stepSimulation(sim, unpackInput(replayBundle.primaryInputs[idx]));
            }
            tickRef.current += 1;
          } else {
            // End of replay: if recording, finalize clip; otherwise loop
            if (recorderRef.current && recorderRef.current.state === "recording") {
              recorderRef.current.stop();
              setPlaying(false);
            } else {
              seekToTick(0);
            }
            break;
          }
        }
        setCurTick(tickRef.current);
        if (recorderRef.current && recorderRef.current.state === "recording") {
          setRecordSeconds(tickRef.current * DT);
        }
      }

      const canvas = canvasRef.current;
      if (canvas) {
        const w = 900;
        const h = 480;
        if (canvas.width !== w || canvas.height !== h) {
          canvas.width = w;
          canvas.height = h;
        }
        const ctx = canvas.getContext("2d", { alpha: false });
        if (ctx) {
          const sim = simCacheRef.current;
          // Show crash scars dynamically at the exact tick each swarm ghost wrecks
          const activeScars: CrashScar[] = [];
          if (swarmOnRef.current) {
            for (const g of replayBundle.swarmGhosts) {
              if (
                g.crashScar &&
                g.crashScar.crashTick !== undefined &&
                tickRef.current >= g.crashScar.crashTick
              ) {
                activeScars.push(g.crashScar);
              }
            }
          }

          renderSimulation(
            ctx,
            w,
            h,
            sim,
            session.unlockedChalkS,
            session.bestPath,
            activeScars,
            replayBundle.swarmGhosts,
            swarmOnRef.current,
            null,
            {
              title: track.name,
              speedKmh: Math.round(sim.player.v * 3.6),
              time: tickRef.current * DT,
              position: sim.position,
            },
            renderOptions
          );
        }
      }

      rafId = requestAnimationFrame(loop);
    };

    rafId = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(rafId);
  }, [replayBundle, seekToTick, session.bestPath, session.unlockedChalkS, track.name, renderOptions.quality, renderOptions.reducedMotion]);

  const handleSaveClip = useCallback(() => {
    setExportError(null);
    const canvas = canvasRef.current;
    if (!canvas || typeof MediaRecorder === "undefined" || !canvas.captureStream) {
      setExportError("Video export is not supported in this browser.");
      return;
    }

    const mimeCandidates = [
      "video/webm;codecs=vp9",
      "video/webm;codecs=vp8",
      "video/webm",
    ];
    const mimeType = mimeCandidates.find((m) => MediaRecorder.isTypeSupported(m)) ?? "";

    try {
      const stream = canvas.captureStream(30);
      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 3_500_000 })
        : new MediaRecorder(stream);

      chunksRef.current = [];
      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) chunksRef.current.push(e.data);
      };
      recorder.onstop = () => {
        setRecording(false);
        const blob = new Blob(chunksRef.current, { type: mimeType || "video/webm" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        const timeTag = (replayBundle.primaryAttempt?.time ?? replayBundle.totalTicks * DT).toFixed(2);
        a.href = url;
        a.download = `turn-one-${track.id}-${timeTag}s.webm`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 5000);
      };

      recorderRef.current = recorder;
      setSlowMo(false);
      slowMoRef.current = false;
      seekToTick(0);
      setRecording(true);
      setRecordSeconds(0);
      setPlaying(true);
      playingRef.current = true;
      recorder.start(100);
    } catch {
      setExportError("Could not start clip recording in this browser.");
      setRecording(false);
    }
  }, [replayBundle, seekToTick, track.id]);

  return (
    <div
      data-testid="swarm-replay-modal"
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B0D10]/90 p-3 backdrop-blur-md sm:p-6"
    >
      <div className="flex w-full max-w-4xl flex-col overflow-hidden rounded-lg border border-white/[0.14] bg-[#0E1116] shadow-[0_32px_100px_rgba(0,0,0,0.95)]">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-white/[0.08] px-4 py-3">
          <div className="flex items-center gap-3 font-mono text-xs">
            <span className="h-2 w-2 rounded-full bg-emerald-400" />
            <span className="font-bold tracking-widest text-white">
              SWARM TELEMETRY REPLAY
            </span>
            <span className="hidden text-slate-400 sm:inline">
              · {track.name} ({session.attempts.length} attempts)
            </span>
          </div>
          <div className="flex items-center gap-2">
            {recording && (
              <span className="rounded border border-[#FF3B30]/50 bg-[#FF3B30]/20 px-2 py-0.5 font-mono text-[10px] font-bold text-[#FF3B30]">
                ● REC {recordSeconds.toFixed(1)}s...
              </span>
            )}
            <button
              type="button"
              data-testid="close-swarm-btn"
              onClick={onClose}
              className="rounded border border-white/15 bg-[#161a22] px-2.5 py-1 font-mono text-xs font-bold text-slate-300 hover:text-white"
            >
              CLOSE ×
            </button>
          </div>
        </div>

        {/* Canvas Stage */}
        <div className="relative bg-[#0B0D10]">
          <canvas
            ref={canvasRef}
            data-testid="swarm-canvas"
            className="block aspect-[15/8] w-full"
          />
        </div>

        {/* Controls Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.08] bg-[#0E1116] px-4 py-3">
          <div className="flex items-center gap-2">
            <button
              type="button"
              data-testid="swarm-play-btn"
              onClick={() => setPlaying((p) => !p)}
              className="rounded bg-[#FF5500] px-3 py-1.5 font-mono text-[11px] font-bold tracking-wider text-[#0B0D10] hover:bg-[#ff6a1f]"
            >
              {playing ? "PAUSE" : "PLAY"}
            </button>
            <button
              type="button"
              data-testid="swarm-speed-btn"
              onClick={() => setSlowMo((s) => !s)}
              className={`rounded border px-2.5 py-1.5 font-mono text-[11px] font-bold tracking-wider ${
                slowMo
                  ? "border-[#FFB020] bg-[#FFB020]/20 text-[#FFB020]"
                  : "border-white/15 bg-[#161a22] text-slate-300"
              }`}
            >
              {slowMo ? "0.5× SLOW-MO" : "1.0×"}
            </button>
            <button
              type="button"
              data-testid="swarm-toggle-btn"
              onClick={() => setSwarmOn((s) => !s)}
              className={`rounded border px-2.5 py-1.5 font-mono text-[11px] font-bold tracking-wider ${
                swarmOn
                  ? "border-emerald-400/40 bg-emerald-500/15 text-emerald-300"
                  : "border-white/15 bg-[#161a22] text-slate-500"
              }`}
            >
              SWARM: {swarmOn ? "ON" : "OFF"}
            </button>
          </div>

          {/* Scrubber */}
          <div className="flex flex-1 items-center gap-2.5 font-mono text-[11px] tabular-nums text-slate-300">
            <span>{(curTick * DT).toFixed(2)}s</span>
            <input
              type="range"
              aria-label="Replay progress"
              min={0}
              max={replayBundle.totalTicks}
              value={curTick}
              onChange={(e) => {
                setPlaying(false);
                seekToTick(Number(e.target.value));
              }}
              className="h-1.5 flex-1 accent-[#FF5500]"
            />
            <span className="text-slate-500">{(replayBundle.totalTicks * DT).toFixed(2)}s</span>
          </div>

          {/* 1-Click 8s Clip Export */}
          <button
            type="button"
            data-testid="save-clip-btn"
            disabled={recording}
            onClick={handleSaveClip}
            className="rounded border border-cyan-400/50 bg-cyan-500/15 px-3 py-1.5 font-mono text-[11px] font-bold tracking-wider text-cyan-300 transition hover:bg-cyan-500/25 disabled:opacity-50"
          >
            {recording ? "RECORDING..." : "SAVE REPLAY CLIP"}
          </button>
        </div>

        {exportError && (
          <div className="border-t border-rose-500/30 bg-rose-500/10 px-4 py-2 font-mono text-[11px] text-rose-300">
            {exportError}
          </div>
        )}
      </div>
    </div>
  );
}
