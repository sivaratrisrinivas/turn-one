// Web Audio effects. Playback shares one envelope builder; the engine keeps one node graph.
type Sweep = { frequency: number; sweep?: readonly [frequency: number, seconds: number] };
type Voice = Sweep & (
  | { kind: "tone"; wave: OscillatorType }
  | { kind: "noise"; filter: BiquadFilterType; q?: number }
);
type Envelope = { peak: number; attack?: number; decay: number; duration: number; floor?: number };
type EngineGraph = {
  oscillators: { node: OscillatorNode; ratio: number; smoothing: number }[];
  filter: BiquadFilterNode;
  gain: GainNode;
  screech: GainNode;
  noise: AudioBufferSourceNode;
};

declare global {
  interface Window { webkitAudioContext?: typeof AudioContext }
}

export class TurnOneAudio {
  private ctx: AudioContext | null = null;
  private muted = false;
  private engine: EngineGraph | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (!this.ctx || !this.engine) return;
    this.engine.gain.gain.setTargetAtTime(muted ? 0 : .04, this.ctx.currentTime, .04);
    if (muted) this.engine.screech.gain.setTargetAtTime(0, this.ctx.currentTime, .03);
  }

  private ensureContext(): AudioContext | null {
    if (typeof window === "undefined") return null;
    const AudioCtx = window.AudioContext ?? window.webkitAudioContext;
    if (!AudioCtx) return null;
    const ctx = this.ctx ??= new AudioCtx();
    if (ctx.state === "suspended") {
      // A browser may deny autoplay until the next user gesture.
      void ctx.resume().catch(() => undefined);
    }
    if (!this.noiseBuffer) {
      this.noiseBuffer = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 1.5), ctx.sampleRate);
      const data = this.noiseBuffer.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    }
    return ctx;
  }

  private effect(voices: readonly Voice[], envelope: Envelope, delay = 0): void {
    if (this.muted) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const {peak, attack = 0, decay, duration, floor = .001} = envelope;
    const time = ctx.currentTime + delay;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(attack ? .001 : peak, time);
    if (attack) gain.gain.linearRampToValueAtTime(peak, time + attack);
    gain.gain.exponentialRampToValueAtTime(floor, time + decay);
    gain.connect(ctx.destination);

    for (const voice of voices) {
      let source: AudioScheduledSourceNode, frequency: AudioParam;
      if (voice.kind === "tone") {
        const oscillator = ctx.createOscillator();
        oscillator.type = voice.wave;
        oscillator.connect(gain);
        source = oscillator; frequency = oscillator.frequency;
      } else {
        const noise = ctx.createBufferSource();
        noise.buffer = this.noiseBuffer;
        const filter = ctx.createBiquadFilter();
        filter.type = voice.filter;
        if (voice.q !== undefined) filter.Q.value = voice.q;
        noise.connect(filter).connect(gain);
        noise.onended = () => { noise.disconnect(); filter.disconnect(); };
        source = noise; frequency = filter.frequency;
      }
      frequency.setValueAtTime(voice.frequency, time);
      if (voice.sweep) frequency.exponentialRampToValueAtTime(voice.sweep[0], time + voice.sweep[1]);
      source.start(time);
      source.stop(time + duration);
    }
  }

  public startEngine(): void {
    const ctx = this.ensureContext();
    if (!ctx || this.engine) return;
    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = 380;
    filter.Q.value = 2.8;
    const gain = ctx.createGain();
    gain.gain.value = this.muted ? 0 : .042;
    filter.connect(gain).connect(ctx.destination);
    const harmonics: readonly {wave: OscillatorType; frequency: number; ratio: number; smoothing: number}[] = [
      {wave: "sawtooth", frequency: 84, ratio: 1, smoothing: .035},
      {wave: "triangle", frequency: 168.5, ratio: 2.008, smoothing: .035},
      {wave: "sine", frequency: 42, ratio: .5, smoothing: .04},
    ];
    const oscillators = harmonics.map(({wave, frequency, ratio, smoothing}) => {
      const node = ctx.createOscillator();
      node.type = wave;
      node.frequency.value = frequency;
      node.connect(filter);
      node.start();
      return {node, ratio, smoothing};
    });
    const noise = ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    noise.loop = true;
    const band = ctx.createBiquadFilter();
    band.type = "bandpass";
    band.frequency.value = 1520;
    band.Q.value = 7;
    const screech = ctx.createGain();
    screech.gain.value = 0;
    noise.connect(band).connect(screech).connect(ctx.destination);
    noise.start();
    this.engine = {oscillators, gain, filter, noise, screech};
  }

  public updateEngine(speedMs: number, braking: boolean, active: boolean): void {
    if (!this.ctx || !this.engine) return;
    const {gain, screech, filter, oscillators} = this.engine;
    const now = this.ctx.currentTime;
    if (!active || this.muted) {
      gain.gain.setTargetAtTime(0, now, .05);
      screech.gain.setTargetAtTime(0, now, .04);
      return;
    }
    const norm = Math.max(0, Math.min(1.15, (speedMs - 24) / 50));
    const baseFreq = 68 + norm * 124;
    for (const {node, ratio, smoothing} of oscillators) node.frequency.setTargetAtTime(baseFreq * ratio, now, smoothing);
    filter.frequency.setTargetAtTime(240 + norm * 740, now, .045);
    gain.gain.setTargetAtTime(.038 + norm * .022, now, .045);
    screech.gain.setTargetAtTime(braking && speedMs > 30 ? .042 : 0, now, .035);
  }

  public playLightBeep(): void {
    this.effect([{kind:"tone", wave:"sine", frequency:440}], {peak:.09, attack:.006, decay:.085, duration:.09});
  }

  public playLightsOut(quality: "perfect" | "normal" | "bog"): void {
    const voices = {
      perfect: {kind:"tone", wave:"triangle", frequency:1046.5, sweep:[1318.5,.14]},
      normal: {kind:"tone", wave:"triangle", frequency:880},
      bog: {kind:"tone", wave:"sawtooth", frequency:220},
    } satisfies Record<typeof quality, Voice>;
    this.effect([voices[quality]], {peak:.11, attack:.008, decay:.22, duration:.24});
  }

  public playOvertake(newPosition: number): void {
    const scale = [0,2,4,7,9,12,14,16,19,21,24,26,28,31,36];
    const semitones = scale[Math.max(0, Math.min(14, 15 - newPosition))] ?? 12;
    const frequency = 330 * 2 ** (semitones / 12);
    this.effect([{kind:"tone",wave:"triangle",frequency,sweep:[frequency*1.02,.09]}],
      {peak:.065,attack:.01,decay:.14,duration:.15,floor:.0008});
  }

  public playNearMiss(streak: number): void {
    this.effect([{kind:"noise",filter:"bandpass",frequency:2200,sweep:[420,.16],q:2.4}], {peak:.11,attack:.025,decay:.17,duration:.18});
    const frequency = 587.33 * 2 ** (Math.min(18, Math.max(0, streak-1)) / 12);
    this.effect([{kind:"tone",wave:"sine",frequency,sweep:[frequency*1.06,.08]}, {kind:"tone",wave:"triangle",frequency:frequency*1.5}],
      {peak:.085,attack:.008,decay:.19,duration:.2,floor:.0008});
  }

  public playCrash(): void {
    this.effect([{kind:"noise",filter:"highpass",frequency:3400}], {peak:.24,decay:.022,duration:.025});
    this.effect([{kind:"tone",wave:"sawtooth",frequency:135,sweep:[30,.22]}], {peak:.21,decay:.25,duration:.26});
    this.effect([{kind:"noise",filter:"bandpass",frequency:980,sweep:[280,.26],q:1.6}], {peak:.16,decay:.28,duration:.3});
  }

  public playRepairChime(): void {
    [587.33,739.99,880].forEach((frequency, i) => this.effect([{kind:"tone",wave:"sine",frequency}], {peak:.085,attack:.015,decay:.28,duration:.3}, i*.055));
  }

  public playFinish(): void {
    [523.25,659.25,783.99,1046.5].forEach((frequency, i) => this.effect([{kind:"tone",wave:"triangle",frequency}], {peak:.085,attack:.015,decay:.42,duration:.45}, i*.05));
  }

  public dispose(): void {
    // Closing the context stops all nodes, including transient sounds.
    if (this.ctx && this.ctx.state !== "closed") void this.ctx.close();
    this.engine = null;
    this.ctx = null;
    this.noiseBuffer = null;
  }
}
