import type { SoundCue } from '../engine/commands';

const AUDIO_PREF_KEY = 'free_allegiance_audio_prefs_v1';

interface AudioPrefs {
  muted: boolean;
  ambient: boolean;
  volume: number;
}

class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private ambientOsc1: OscillatorNode | null = null;
  private ambientOsc2: OscillatorNode | null = null;
  private ambientGain: GainNode | null = null;
  private prefs: AudioPrefs = { muted: false, ambient: false, volume: 0.45 };
  private lastPlayedAt: Partial<Record<SoundCue, number>> = {};

  constructor() {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        const raw = window.localStorage.getItem(AUDIO_PREF_KEY);
        if (raw) {
          const parsed = JSON.parse(raw) as Partial<AudioPrefs>;
          this.prefs = {
            muted: Boolean(parsed.muted),
            ambient: Boolean(parsed.ambient),
            volume: typeof parsed.volume === 'number' ? Math.max(0, Math.min(1, parsed.volume)) : 0.45,
          };
        }
      }
    } catch {
      // ignore storage errors
    }
  }

  private savePrefs(): void {
    try {
      window.localStorage.setItem(AUDIO_PREF_KEY, JSON.stringify(this.prefs));
    } catch {
      // ignore
    }
  }

  public unlock(): void {
    if (typeof window === 'undefined') return;
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    if (!this.ctx) {
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.prefs.muted ? 0 : this.prefs.volume;
      this.masterGain.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    if (this.prefs.ambient && !this.prefs.muted) {
      this.startAmbient();
    }
  }

  public isMuted(): boolean {
    return this.prefs.muted;
  }

  public isAmbientEnabled(): boolean {
    return this.prefs.ambient;
  }

  public toggleMute(): boolean {
    this.prefs.muted = !this.prefs.muted;
    this.savePrefs();
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(
        this.prefs.muted ? 0 : this.prefs.volume,
        this.ctx.currentTime,
        0.04
      );
    }
    if (this.prefs.muted) {
      this.stopAmbient();
    } else if (this.prefs.ambient) {
      this.unlock();
      this.startAmbient();
    }
    return this.prefs.muted;
  }

  public toggleAmbient(): boolean {
    this.prefs.ambient = !this.prefs.ambient;
    this.savePrefs();
    if (this.prefs.ambient && !this.prefs.muted) {
      this.unlock();
      this.startAmbient();
    } else {
      this.stopAmbient();
    }
    return this.prefs.ambient;
  }

  private startAmbient(): void {
    if (!this.ctx || !this.masterGain || this.ambientOsc1) return;
    const g = this.ctx.createGain();
    g.gain.value = 0.055;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 210;

    const osc1 = this.ctx.createOscillator();
    osc1.type = 'sawtooth';
    osc1.frequency.value = 55;

    const osc2 = this.ctx.createOscillator();
    osc2.type = 'triangle';
    osc2.frequency.value = 82.41;

    osc1.connect(filter);
    osc2.connect(filter);
    filter.connect(g);
    g.connect(this.masterGain);

    osc1.start();
    osc2.start();
    this.ambientOsc1 = osc1;
    this.ambientOsc2 = osc2;
    this.ambientGain = g;
  }

  private stopAmbient(): void {
    try {
      this.ambientOsc1?.stop();
      this.ambientOsc2?.stop();
      this.ambientOsc1?.disconnect();
      this.ambientOsc2?.disconnect();
      this.ambientGain?.disconnect();
    } catch {
      // ignore
    }
    this.ambientOsc1 = null;
    this.ambientOsc2 = null;
    this.ambientGain = null;
  }

  public play(cue: SoundCue): void {
    if (this.prefs.muted) return;
    const nowMs = performance.now();
    const minGap = cue === 'laser' ? 75 : cue === 'click' ? 40 : 120;
    if (nowMs - (this.lastPlayedAt[cue] ?? 0) < minGap) return;
    this.lastPlayedAt[cue] = nowMs;

    this.unlock();
    if (!this.ctx || !this.masterGain) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;

    switch (cue) {
      case 'click':
        this.tone(t, 760, 520, 0.045, 'square', 0.14);
        break;
      case 'build':
        this.tone(t, 280, 420, 0.09, 'triangle', 0.22);
        this.tone(t + 0.07, 420, 620, 0.08, 'square', 0.12);
        break;
      case 'complete':
        this.tone(t, 523.25, 523.25, 0.09, 'triangle', 0.2);
        this.tone(t + 0.09, 659.25, 659.25, 0.09, 'triangle', 0.2);
        this.tone(t + 0.18, 783.99, 783.99, 0.18, 'triangle', 0.24);
        break;
      case 'missile':
        this.noiseBurst(t, 0.32, 900, 0.24);
        this.tone(t, 340, 120, 0.28, 'sawtooth', 0.18);
        break;
      case 'laser':
        this.tone(t, 1480, 440, 0.1, 'sawtooth', 0.16);
        break;
      case 'explosion':
        this.noiseBurst(t, 0.36, 360, 0.34);
        this.tone(t, 120, 38, 0.34, 'sine', 0.28);
        break;
      case 'nuke':
        this.noiseBurst(t, 0.8, 260, 0.45);
        this.tone(t, 95, 24, 0.78, 'sawtooth', 0.32);
        break;
      case 'emp':
        this.tone(t, 1200, 180, 0.35, 'sine', 0.24);
        this.tone(t + 0.04, 880, 140, 0.32, 'square', 0.12);
        break;
      case 'scan':
        this.tone(t, 640, 960, 0.12, 'sine', 0.18);
        this.tone(t + 0.14, 960, 1280, 0.16, 'sine', 0.16);
        break;
      case 'convoy':
        this.tone(t, 392, 392, 0.14, 'triangle', 0.22);
        this.tone(t + 0.15, 523.25, 523.25, 0.14, 'triangle', 0.22);
        this.tone(t + 0.3, 659.25, 659.25, 0.28, 'sine', 0.24);
        break;
      case 'hail':
        this.tone(t, 620, 620, 0.08, 'sine', 0.2);
        this.tone(t + 0.12, 820, 820, 0.12, 'sine', 0.2);
        break;
      case 'alert':
        this.tone(t, 520, 420, 0.16, 'sawtooth', 0.22);
        this.tone(t + 0.2, 520, 420, 0.18, 'sawtooth', 0.22);
        break;
      case 'cash':
        this.tone(t, 880, 1174, 0.08, 'triangle', 0.2);
        this.tone(t + 0.08, 1174, 1568, 0.14, 'triangle', 0.22);
        break;
      case 'spy':
        this.tone(t, 310, 460, 0.14, 'sine', 0.18);
        this.tone(t + 0.15, 460, 380, 0.18, 'triangle', 0.18);
        break;
    }
  }

  private tone(
    startTime: number,
    freqStart: number,
    freqEnd: number,
    duration: number,
    type: OscillatorType,
    peakGain: number
  ): void {
    if (!this.ctx || !this.masterGain) return;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freqStart, startTime);
    if (freqEnd !== freqStart) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), startTime + duration);
    }
    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(peakGain, startTime + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(startTime);
    osc.stop(startTime + duration + 0.02);
  }

  private noiseBurst(startTime: number, duration: number, cutoffHz: number, peakGain: number): void {
    if (!this.ctx || !this.masterGain) return;
    const sampleCount = Math.max(1, Math.floor(this.ctx.sampleRate * duration));
    const buffer = this.ctx.createBuffer(1, sampleCount, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < sampleCount; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(cutoffHz, startTime);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(peakGain, startTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    src.start(startTime);
    src.stop(startTime + duration + 0.02);
  }
}

export const soundEngine = new SoundEngine();
