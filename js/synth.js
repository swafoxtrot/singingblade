// =========================================================
// PLUCKED GUITAR SYNTHESIZER (Pure Web Audio Karplus-Strong)
// Supports single notes, melodic intervals, chords, and scales
// =========================================================
import { midiToFreq } from './theory.js';

export class GuitarSynth {
  constructor() {
    this.ctx = null;
    this.bufferCache = new Map();
    this.pendingTimers = [];
  }

  ensureContext() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  stopPending() {
    while (this.pendingTimers.length > 0) {
      clearTimeout(this.pendingTimers.pop());
    }
  }

  getPluckBuffer(ctx, midi) {
    const cacheKey = `${ctx.sampleRate}:${midi}`;
    if (this.bufferCache.has(cacheKey)) {
      return this.bufferCache.get(cacheKey);
    }

    const freq = midiToFreq(midi);
    const sr = ctx.sampleRate;
    const duration = 1.7;
    const length = Math.floor(sr * duration);
    const buffer = ctx.createBuffer(1, length, sr);
    const out = buffer.getChannelData(0);

    const exactDelay = Math.max(4, sr / freq - 0.5);
    const delayInt = Math.floor(exactDelay);
    const frac = exactDelay - delayInt;
    const initLen = Math.min(length, delayInt + 2);

    let prevNoise = 0;
    let mean = 0;
    for (let i = 0; i < initLen; i++) {
      const white = Math.random() * 2 - 1;
      prevNoise = 0.65 * white + 0.35 * prevNoise;
      out[i] = prevNoise;
      mean += prevNoise;
    }
    mean /= initLen;
    for (let i = 0; i < initLen; i++) {
      out[i] -= mean;
    }

    const t60 = midi < 52 ? 2.4 : midi < 66 ? 1.9 : 1.5;
    const decay = Math.min(0.9985, Math.max(0.972, Math.exp(-6.9078 / (freq * t60))));

    for (let i = initLen; i < length; i++) {
      const s0 = out[i - delayInt] * (1 - frac) + out[i - delayInt - 1] * frac;
      const s1 = out[i - delayInt - 1] * (1 - frac) + out[i - delayInt - 2] * frac;
      out[i] = decay * 0.5 * (s0 + s1);
    }

    let peak = 0;
    for (let i = 0; i < length; i++) {
      const a = Math.abs(out[i]);
      if (a > peak) peak = a;
    }
    const scale = peak > 0 ? 0.85 / peak : 1;
    const fadeIn = Math.min(Math.floor(sr * 0.002), length);
    const fadeOut = Math.min(Math.floor(sr * 0.08), length);

    for (let i = 0; i < length; i++) {
      let env = 1;
      if (i < fadeIn) env = i / fadeIn;
      else if (i > length - fadeOut) env = (length - i) / fadeOut;
      out[i] = out[i] * scale * env;
    }

    this.bufferCache.set(cacheKey, buffer);
    return buffer;
  }

  playMidi(midi, gainLevel = 0.65) {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.getPluckBuffer(ctx, midi);

    const tone = ctx.createBiquadFilter();
    tone.type = 'lowpass';
    tone.frequency.setValueAtTime(3600, now);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(gainLevel, now);

    src.connect(tone);
    tone.connect(gain);
    gain.connect(ctx.destination);
    src.start(now);
  }

  playInterval(rootMidi, targetMidi, gapMs = 420) {
    this.stopPending();
    this.playMidi(rootMidi, 0.65);
    this.pendingTimers.push(
      setTimeout(() => {
        this.playMidi(targetMidi, 0.65);
      }, gapMs)
    );
  }

  playIntervalMelodicThenHarmonic(rootMidi, targetMidi, gapMs = 380, harmonicDelayMs = 880) {
    this.stopPending();
    this.playMidi(rootMidi, 0.62);
    this.pendingTimers.push(
      setTimeout(() => {
        this.playMidi(targetMidi, 0.62);
      }, gapMs)
    );
    this.pendingTimers.push(
      setTimeout(() => {
        this.playMidi(rootMidi, 0.48);
        this.playMidi(targetMidi, 0.48);
      }, harmonicDelayMs)
    );
  }

  playChord(midis, strumMs = 55) {
    this.stopPending();
    midis.forEach((m, idx) => {
      this.pendingTimers.push(
        setTimeout(() => {
          this.playMidi(m, 0.5);
        }, idx * strumMs)
      );
    });
  }

  playScale(midis, stepMs = 195) {
    this.stopPending();
    midis.forEach((m, idx) => {
      this.pendingTimers.push(
        setTimeout(() => {
          this.playMidi(m, 0.52);
        }, idx * stepMs)
      );
    });
  }
}
