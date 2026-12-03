// Procedural spatial audio via Web Audio (no audio files): wind/bird ambience,
// rain, waterfall, jeep engine, synthesized animal calls (HRTF-panned), UI cues,
// and spoken narration through the device's speech synthesis.
// These synthesized sounds are placeholders for recorded, licensed wildlife audio.
/* eslint-disable ts-patterns/no-magic-numbers -- synthesis frequencies, gains and envelope times */
import type { CallKind } from '../sim/species';

type V3 = { x: number; y: number; z: number };

export class AudioSys {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private wind!: GainNode;
  private rain!: GainNode;
  private waterPanner!: PannerNode;
  private engine: { osc: OscillatorNode; gain: GainNode; filter: BiquadFilterNode } | null = null;
  private birdTimer = 0;
  volume = 0.7;
  narration = true;

  /** Must be called from a user gesture (browser autoplay rules). */
  start(): void {
    if (this.ctx) { void this.ctx.resume(); return; }
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return;
    const ctx = new Ctor();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = this.volume;
    this.master.connect(ctx.destination);
    const noise = this.noiseBuffer(ctx);
    this.wind = this.loopNoise(noise, 'lowpass', 400, 0.06);
    this.rain = this.loopNoise(noise, 'highpass', 1200, 0);
    this.waterPanner = this.panner();
    this.waterPanner.connect(this.master);
    this.loopNoise(noise, 'bandpass', 900, 0.5, this.waterPanner);
  }

  get running(): boolean { return this.ctx?.state === 'running'; }

  setVolume(v: number): void {
    this.volume = v;
    if (this.ctx) this.master.gain.value = v;
  }

  private noiseBuffer(ctx: AudioContext): AudioBuffer {
    const buf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = buf.getChannelData(0);
    let b = 0;
    d.forEach((_, i) => { b = 0.97 * b + 0.03 * (Math.random() * 2 - 1); d[i] = b * 6 + (Math.random() * 2 - 1) * 0.2; });
    return buf;
  }

  private loopNoise(buf: AudioBuffer, type: BiquadFilterType, freq: number, gain: number, dest?: AudioNode): GainNode {
    const ctx = this.ctx as AudioContext;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.value = gain;
    src.connect(f).connect(g).connect(dest ?? this.master);
    src.start();
    return g;
  }

  private panner(pos?: V3): PannerNode {
    const ctx = this.ctx as AudioContext;
    const p = ctx.createPanner();
    p.panningModel = 'HRTF';
    p.distanceModel = 'inverse';
    p.refDistance = 6;
    p.maxDistance = 400;
    p.rolloffFactor = 1.2;
    if (pos) { p.positionX.value = pos.x; p.positionY.value = pos.y; p.positionZ.value = pos.z; }
    return p;
  }

  setListener(pos: V3, forward: V3): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const l = ctx.listener;
    if (l.positionX) {
      l.positionX.value = pos.x; l.positionY.value = pos.y; l.positionZ.value = pos.z;
      l.forwardX.value = forward.x; l.forwardY.value = forward.y; l.forwardZ.value = forward.z;
      l.upX.value = 0; l.upY.value = 1; l.upZ.value = 0;
    }
  }

  update(dt: number, s: { daylight: number; raining: number; waterfall: V3; engineSpeed: number | null; muted: boolean }): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const now = ctx.currentTime;
    this.master.gain.setTargetAtTime(s.muted ? 0 : this.volume, now, 0.1);
    this.wind.gain.setTargetAtTime(0.04 + s.raining * 0.05, now, 0.5);
    this.rain.gain.setTargetAtTime(s.raining * 0.25, now, 0.5);
    this.waterPanner.positionX.value = s.waterfall.x;
    this.waterPanner.positionY.value = s.waterfall.y;
    this.waterPanner.positionZ.value = s.waterfall.z;
    this.birdTimer -= dt;
    if (this.birdTimer <= 0) {
      this.birdTimer = 1.5 + Math.random() * 4;
      if (s.daylight > 0.3 && s.raining < 0.5) this.chirp();
      else if (s.daylight < 0.2) this.cricket();
    }
    if (s.engineSpeed !== null) {
      if (!this.engine) {
        const osc = ctx.createOscillator();
        osc.type = 'sawtooth';
        const filter = ctx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.value = 500;
        const gain = ctx.createGain();
        gain.gain.value = 0;
        osc.connect(filter).connect(gain).connect(this.master);
        osc.start();
        this.engine = { osc, gain, filter };
      }
      const sp = Math.abs(s.engineSpeed);
      this.engine.osc.frequency.setTargetAtTime(38 + sp * 5.5, now, 0.1);
      this.engine.filter.frequency.setTargetAtTime(300 + sp * 60, now, 0.1);
      this.engine.gain.gain.setTargetAtTime(0.06 + sp * 0.006, now, 0.1);
    } else if (this.engine) {
      this.engine.gain.gain.setTargetAtTime(0, now, 0.2);
      const e = this.engine;
      this.engine = null;
      setTimeout(() => e.osc.stop(), 600);
    }
  }

  private tone(type: OscillatorType, f0: number, f1: number, dur: number, gain: number, dest: AudioNode, delay = 0, vibrato = 0): void {
    const ctx = this.ctx as AudioContext;
    const t = ctx.currentTime + delay;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + Math.min(0.05, dur / 4));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    if (vibrato > 0) {
      const lfo = ctx.createOscillator();
      lfo.frequency.value = 7;
      const lg = ctx.createGain();
      lg.gain.value = vibrato;
      lfo.connect(lg).connect(o.frequency);
      lfo.start(t);
      lfo.stop(t + dur);
    }
    o.connect(g).connect(dest);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  private chirp(): void {
    const p = this.panner({ x: (Math.random() - 0.5) * 80, y: 8, z: (Math.random() - 0.5) * 80 });
    p.connect(this.master);
    const base = 2200 + Math.random() * 1800;
    const n = 2 + Math.floor(Math.random() * 3);
    Array.from({ length: n }, (_, i) => this.tone('sine', base, base * 1.3, 0.09, 0.04, p, i * 0.13));
  }

  private cricket(): void {
    const p = this.panner({ x: (Math.random() - 0.5) * 40, y: 0, z: (Math.random() - 0.5) * 40 });
    p.connect(this.master);
    Array.from({ length: 4 }, (_, i) => this.tone('square', 4200, 4100, 0.03, 0.01, p, i * 0.06));
  }

  /** Synthesised call for a species at a world position. */
  call(kind: CallKind, pos: V3, scale = 1): void {
    if (!this.ctx) return;
    const p = this.panner(pos);
    p.connect(this.master);
    const k = 1 / Math.max(0.4, scale);
    const calls: Record<CallKind, () => void> = {
      trumpet: () => { this.tone('sawtooth', 380 * k, 720 * k, 0.9, 0.18, p, 0, 25); this.tone('square', 190 * k, 360 * k, 0.9, 0.05, p); },
      roar: () => { this.tone('sawtooth', 110, 60, 1.6, 0.25, p, 0, 8); this.tone('triangle', 70, 45, 1.8, 0.2, p); },
      grunt: () => { this.tone('sawtooth', 90, 60, 0.4, 0.15, p); this.tone('sawtooth', 85, 55, 0.35, 0.12, p, 0.5); },
      bray: () => { Array.from({ length: 4 }, (_, i) => this.tone('sawtooth', i % 2 ? 520 : 900, i % 2 ? 480 : 820, 0.2, 0.1, p, i * 0.22)); },
      bleat: () => this.tone('sawtooth', 620 * k, 560 * k, 0.6, 0.1, p, 0, 40),
      baa: () => this.tone('sawtooth', 300 * k, 260 * k, 0.7, 0.12, p, 0, 22),
      quack: () => { this.tone('square', 480, 380, 0.14, 0.08, p); this.tone('square', 470, 360, 0.14, 0.08, p, 0.2); },
      squeak: () => this.tone('sine', 1800, 2400, 0.12, 0.05, p),
      hum: () => this.tone('sine', 92, 88, 1.2, 0.12, p),
    };
    calls[kind]();
  }

  ui(kind: 'click' | 'success' | 'error' | 'shutter' | 'mission'): void {
    if (!this.ctx) return;
    const d = this.master;
    const cues: Record<typeof kind, () => void> = {
      click: () => this.tone('sine', 880, 880, 0.06, 0.05, d),
      success: () => { this.tone('sine', 660, 660, 0.12, 0.08, d); this.tone('sine', 990, 990, 0.18, 0.08, d, 0.1); },
      error: () => this.tone('square', 220, 180, 0.2, 0.05, d),
      shutter: () => { this.tone('square', 3000, 800, 0.05, 0.06, d); this.tone('square', 2500, 700, 0.05, 0.05, d, 0.07); },
      mission: () => [523, 659, 784, 1046].forEach((f, i) => this.tone('triangle', f, f, 0.25, 0.08, d, i * 0.12)),
    };
    cues[kind]();
  }

  thunder(): void {
    if (!this.ctx) return;
    this.tone('sawtooth', 60, 30, 2.5, 0.3, this.master, 0.3, 6);
  }

  speak(text: string, lang: 'en' | 'ml'): void {
    if (!this.narration || !('speechSynthesis' in window)) return;
    const u = new SpeechSynthesisUtterance(text);
    u.lang = lang === 'ml' ? 'ml-IN' : 'en-GB';
    u.rate = 0.95;
    const voice = speechSynthesis.getVoices().find((v) => v.lang.startsWith(lang === 'ml' ? 'ml' : 'en'));
    if (voice) u.voice = voice;
    speechSynthesis.cancel();
    speechSynthesis.speak(u);
  }
}
