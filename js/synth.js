// =========================================================
// PLUCKED GUITAR SYNTHESIZER (Pure Web Audio Karplus-Strong)
// + Sample-Accurate Look-Ahead Metronome
// + Smooth Continuous Root Drone
// =========================================================
import { midiToFreq } from './theory.js';

export class GuitarSynth {
  constructor() {
    this.ctx = null;
    this.bufferCache = new Map();
    this.pendingTimers = [];

    // Metronome scheduler state
    this.metronomeRunning = false;
    this.metronomeBpm = 80;
    this.metronomeBeatsPerBar = 4;
    this.metronomeBeatIndex = 0;
    this.nextBeatTime = 0;
    this.schedulerTimer = null;
    this.onMetronomeBeat = null;

    // Root Drone state
    this.droneRunning = false;
    this.dronePitchClass = 0;
    this.droneNodes = null;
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

  playMidi(midi, gainLevel = 0.65, when = null) {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const startAt = when !== null ? Math.max(ctx.currentTime, when) : ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.getPluckBuffer(ctx, midi);

    const tone = ctx.createBiquadFilter();
    tone.type = 'lowpass';
    tone.frequency.setValueAtTime(3600, startAt);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(gainLevel, startAt);

    src.connect(tone);
    tone.connect(gain);
    gain.connect(ctx.destination);
    src.start(startAt);
  }

  playInterval(rootMidi, targetMidi, gapMs = 420) {
    this.stopPending();
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.playMidi(rootMidi, 0.65, now);
    this.playMidi(targetMidi, 0.65, now + gapMs / 1000);
  }

  playIntervalMelodicThenHarmonic(rootMidi, targetMidi, gapMs = 380, harmonicDelayMs = 880) {
    this.stopPending();
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.playMidi(rootMidi, 0.62, now);
    this.playMidi(targetMidi, 0.62, now + gapMs / 1000);
    this.playMidi(rootMidi, 0.48, now + harmonicDelayMs / 1000);
    this.playMidi(targetMidi, 0.48, now + harmonicDelayMs / 1000);
  }

  playChord(midis, strumMs = 55) {
    this.stopPending();
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    midis.forEach((m, idx) => {
      this.playMidi(m, 0.5, now + (idx * strumMs) / 1000);
    });
  }

  playScale(midis, stepMs = 195) {
    this.stopPending();
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    midis.forEach((m, idx) => {
      this.playMidi(m, 0.52, now + (idx * stepMs) / 1000);
    });
  }

  // =========================================================
  // SAMPLE-ACCURATE LOOK-AHEAD METRONOME
  // =========================================================
  scheduleClick(when, isAccent) {
    const ctx = this.ctx;
    if (!ctx) return;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = isAccent ? 'triangle' : 'sine';
    osc.frequency.setValueAtTime(isAccent ? 1050 : 780, when);

    gain.gain.setValueAtTime(0.0001, when);
    gain.gain.linearRampToValueAtTime(isAccent ? 0.34 : 0.22, when + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.0001, when + 0.048);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(when);
    osc.stop(when + 0.055);
  }

  startMetronome({ bpm = 80, beatsPerBar = 4, onBeat = null } = {}) {
    const ctx = this.ensureContext();
    if (!ctx) return;

    this.stopMetronome();
    this.metronomeBpm = Math.max(40, Math.min(200, Number(bpm) || 80));
    this.metronomeBeatsPerBar = Math.max(1, Math.min(8, Number(beatsPerBar) || 4));
    this.metronomeBeatIndex = 0;
    this.onMetronomeBeat = onBeat;
    this.metronomeRunning = true;
    this.nextBeatTime = ctx.currentTime + 0.04;

    const lookAheadSec = 0.12;
    const tick = () => {
      if (!this.metronomeRunning || !this.ctx) return;
      while (this.nextBeatTime < this.ctx.currentTime + lookAheadSec) {
        const beat = this.metronomeBeatIndex;
        const when = this.nextBeatTime;
        this.scheduleClick(when, beat === 0);

        if (this.onMetronomeBeat) {
          const delayMs = Math.max(0, (when - this.ctx.currentTime) * 1000);
          const cb = this.onMetronomeBeat;
          this.pendingTimers.push(setTimeout(() => {
            if (this.metronomeRunning) cb(beat, when);
          }, delayMs));
        }

        const secondsPerBeat = 60 / this.metronomeBpm;
        this.nextBeatTime += secondsPerBeat;
        this.metronomeBeatIndex = (this.metronomeBeatIndex + 1) % this.metronomeBeatsPerBar;
      }
    };

    tick();
    this.schedulerTimer = setInterval(tick, 25);
  }

  setMetronomeBpm(bpm) {
    this.metronomeBpm = Math.max(40, Math.min(200, Number(bpm) || 80));
  }

  stopMetronome() {
    this.metronomeRunning = false;
    if (this.schedulerTimer) {
      clearInterval(this.schedulerTimer);
      this.schedulerTimer = null;
    }
  }

  isMetronomeRunning() {
    return this.metronomeRunning;
  }

  // =========================================================
  // SMOOTH CONTINUOUS ROOT DRONE (C2–B2 Bass Register)
  // =========================================================
  startDrone(pitchClass = 0, volume = 0.18) {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const normPc = ((pitchClass % 12) + 12) % 12;
    if (this.droneRunning && this.droneNodes) {
      this.setDroneRoot(normPc);
      return;
    }

    const baseMidi = 36 + normPc; // C2..B2
    const freq = midiToFreq(baseMidi);
    const now = ctx.currentTime;

    const osc1 = ctx.createOscillator();
    osc1.type = 'triangle';
    osc1.frequency.setValueAtTime(freq, now);

    const osc2 = ctx.createOscillator();
    osc2.type = 'sine';
    osc2.frequency.setValueAtTime(freq * 2, now);

    const osc2Gain = ctx.createGain();
    osc2Gain.gain.setValueAtTime(0.32, now);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(340, now);

    const masterGain = ctx.createGain();
    masterGain.gain.setValueAtTime(0.0001, now);
    masterGain.gain.linearRampToValueAtTime(volume, now + 0.12);

    osc1.connect(filter);
    osc2.connect(osc2Gain);
    osc2Gain.connect(filter);
    filter.connect(masterGain);
    masterGain.connect(ctx.destination);

    osc1.start(now);
    osc2.start(now);

    this.dronePitchClass = normPc;
    this.droneRunning = true;
    this.droneNodes = { osc1, osc2, masterGain };
  }

  setDroneRoot(pitchClass) {
    const normPc = ((pitchClass % 12) + 12) % 12;
    this.dronePitchClass = normPc;
    if (!this.droneRunning || !this.droneNodes || !this.ctx) return;

    const freq = midiToFreq(36 + normPc);
    const now = this.ctx.currentTime;
    this.droneNodes.osc1.frequency.setTargetAtTime(freq, now, 0.04);
    this.droneNodes.osc2.frequency.setTargetAtTime(freq * 2, now, 0.04);
  }

  stopDrone() {
    this.droneRunning = false;
    if (!this.droneNodes || !this.ctx) {
      this.droneNodes = null;
      return;
    }
    const { osc1, osc2, masterGain } = this.droneNodes;
    const now = this.ctx.currentTime;
    try {
      masterGain.gain.cancelScheduledValues(now);
      masterGain.gain.setValueAtTime(Math.max(0.0001, masterGain.gain.value), now);
      masterGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.09);
      osc1.stop(now + 0.11);
      osc2.stop(now + 0.11);
    } catch {
      // Ignore already-stopped nodes
    }
    this.droneNodes = null;
  }

  isDroneRunning() {
    return this.droneRunning;
  }
}
