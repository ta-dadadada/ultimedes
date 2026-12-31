import type { AudioEvent, ISoundEngine } from '../types';

interface Voice {
  frequency: number;
  duration: number;
  volume: number;
  delay?: number;
  wave?: OscillatorType;
}

const SOUNDS: Record<Exclude<AudioEvent, 'click'>, readonly Voice[]> = {
  step_complete: [{ frequency: 392, duration: 0.09, volume: 0.018 }],
  digit_lock: [
    { frequency: 784, duration: 0.52, volume: 0.054 },
    { frequency: 1174.66, duration: 0.38, volume: 0.027, delay: 0.07 },
    { frequency: 2350, duration: 0.19, volume: 0.012 },
  ],
  upgrade: [
    { frequency: 440, duration: 0.27, volume: 0.032, wave: 'triangle' },
    { frequency: 587.33, duration: 0.34, volume: 0.032, delay: 0.06 },
  ],
  phase_shift: [
    { frequency: 261.63, duration: 0.95, volume: 0.04 },
    { frequency: 392, duration: 0.9, volume: 0.036, delay: 0.095 },
    { frequency: 523.25, duration: 0.85, volume: 0.032, delay: 0.19 },
    { frequency: 659.25, duration: 0.8, volume: 0.025, delay: 0.27 },
  ],
  unleash: [
    { frequency: 130.81, duration: 1.4, volume: 0.055, wave: 'triangle' },
    { frequency: 261.63, duration: 1.1, volume: 0.04, delay: 0.1 },
    { frequency: 392, duration: 1.05, volume: 0.036, delay: 0.16, wave: 'triangle' },
    { frequency: 783.99, duration: 0.9, volume: 0.033, delay: 0.26 },
  ],
  milestone: [
    { frequency: 523.25, duration: 0.76, volume: 0.043 },
    { frequency: 659.25, duration: 0.71, volume: 0.035, delay: 0.1 },
    { frequency: 880, duration: 0.64, volume: 0.026, delay: 0.23 },
  ],
  ending: [
    { frequency: 130.81, duration: 3.9, volume: 0.044 },
    { frequency: 196, duration: 3.7, volume: 0.04, delay: 0.16 },
    { frequency: 261.63, duration: 3.4, volume: 0.036, delay: 0.38 },
    { frequency: 329.63, duration: 3, volume: 0.026, delay: 0.65 },
  ],
};

/** 外部素材を読み込まずに、計算と進行に合わせた短い効果音を鳴らす。 */
export class SoundEngine implements ISoundEngine {
  private muted = false;
  private ctx: AudioContext | null = null;
  private output: GainNode | null = null;
  private chalk: AudioBuffer | null = null;
  private lastPlayed = new Map<AudioEvent, number>();

  unlock(): void {
    if (!this.ctx && typeof AudioContext !== 'undefined') {
      try {
        this.ctx = new AudioContext();
        this.output = this.ctx.createGain();
        this.output.gain.value = this.muted ? 0 : 1;
        this.output.connect(this.ctx.destination);
        this.chalk = this.ctx.createBuffer(1, Math.ceil(this.ctx.sampleRate * 0.055), this.ctx.sampleRate);
        const samples = this.chalk.getChannelData(0);
        for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
      } catch {
        return;
      }
    }
    if (this.ctx?.state === 'suspended') void this.ctx.resume().catch(() => {});
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.ctx && this.output) this.output.gain.setTargetAtTime(muted ? 0 : 1, this.ctx.currentTime, 0.015);
  }

  isMuted(): boolean {
    return this.muted;
  }

  play(event: AudioEvent, intensity = 1): void {
    const ctx = this.ctx;
    const output = this.output;
    if (this.muted || !ctx || !output || ctx.state === 'closed') return;
    const now = ctx.currentTime;
    if (now - (this.lastPlayed.get(event) ?? -Infinity) < (event === 'click' ? 0.035 : 0.18)) return;
    this.lastPlayed.set(event, now);
    const level = Math.max(0, Math.min(1, intensity));
    if (event === 'click') {
      const noise = ctx.createBufferSource();
      noise.buffer = this.chalk;
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = 1850;
      noise.connect(filter);
      filter.connect(this.envelope(ctx, output, now, 0.055, 0.18 * level, 0.003));
      noise.start(now);
      return;
    }
    for (const voice of SOUNDS[event]) {
      const start = now + (voice.delay ?? 0);
      const tone = ctx.createOscillator();
      tone.type = voice.wave ?? 'sine';
      tone.frequency.value = voice.frequency;
      tone.connect(this.envelope(ctx, output, start, voice.duration, voice.volume * level, event === 'ending' ? 0.3 : 0.02));
      tone.start(start);
      tone.stop(start + voice.duration);
    }
  }

  private envelope(ctx: AudioContext, output: GainNode, start: number, duration: number, level: number, attack: number): GainNode {
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.0001, level), start + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    gain.connect(output);
    return gain;
  }
}
