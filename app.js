import {
  TUNINGS,
  buildQuestionPool,
  formatPitchClass,
  getNoteChoices,
  getStringInfo,
  midiToFreq,
  midiToPitchClass,
} from './theory.js';

// =========================================================
// DEFAULT SETTINGS — Edit defaults here anytime
// =========================================================
const STORAGE_KEY = 'fretboard_trainer_v1_settings';

const DEFAULT_SETTINGS = {
  mode: 'identify',       // 'identify' (Name That Note) | 'find' (Note Finder)
  tuning: 'standard',
  minFret: 0,
  maxFret: 12,
  activeStrings: [0, 1, 2, 3, 4, 5],
  accidentalMode: 'both', // 'both' | 'sharps' | 'flats' | 'natural'
  specifyString: true,
  leftHanded: false,
  soundEnabled: true,
  autoAdvance: true,
  autoAdvanceMs: 950,
};

// =========================================================
// PLUCKED GUITAR SYNTHESIZER (Pure Web Audio Karplus-Strong)
// =========================================================
class GuitarSynth {
  constructor() {
    this.ctx = null;
    this.bufferCache = new Map();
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

    // Fractional delay compensates for the 0.5-sample phase lag of the averaging filter
    const exactDelay = Math.max(4, sr / freq - 0.5);
    const delayInt = Math.floor(exactDelay);
    const frac = exactDelay - delayInt;
    const initLen = Math.min(length, delayInt + 2);

    // Warm low-passed noise burst for initial string pluck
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

    // Frequency-aware decay so low and high notes ring naturally
    const t60 = midi < 52 ? 2.4 : midi < 66 ? 1.9 : 1.5;
    const decay = Math.min(0.9985, Math.max(0.972, Math.exp(-6.9078 / (freq * t60))));

    // Karplus-Strong waveguide loop with linear fractional interpolation
    for (let i = initLen; i < length; i++) {
      const s0 = out[i - delayInt] * (1 - frac) + out[i - delayInt - 1] * frac;
      const s1 = out[i - delayInt - 1] * (1 - frac) + out[i - delayInt - 2] * frac;
      out[i] = decay * 0.5 * (s0 + s1);
    }

    // Normalize peak and apply micro fade-in / fade-out to prevent clicks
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

  playMidi(midi) {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.getPluckBuffer(ctx, midi);

    // Gentle guitar body warmth filter
    const tone = ctx.createBiquadFilter();
    tone.type = 'lowpass';
    tone.frequency.setValueAtTime(3600, now);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.65, now);

    src.connect(tone);
    tone.connect(gain);
    gain.connect(ctx.destination);
    src.start(now);
  }
}

// =========================================================
// APPLICATION STATE
// =========================================================
const synth = new GuitarSynth();
let settings = loadSettings();
let stats = { correct: 0, total: 0, streak: 0 };
let currentQuestion = null;
let questionFailedOnce = false;
let isLocked = false;
let autoAdvanceTimer = null;
let activeMarkers = []; // [{ stringIndex, fret, color, label, pulse }]

// =========================================================
// DOM REFERENCES
// =========================================================
const el = {
  soundToggleBtn: document.getElementById('soundToggleBtn'),
  openSettingsBtn: document.getElementById('openSettingsBtn'),
  closeSettingsBtn: document.getElementById('closeSettingsBtn'),
  doneSettingsBtn: document.getElementById('doneSettingsBtn'),
  resetSettingsBtn: document.getElementById('resetSettingsBtn'),
  settingsBackdrop: document.getElementById('settingsBackdrop'),
  settingsDrawer: document.getElementById('settingsDrawer'),

  modeIdentifyBtn: document.getElementById('modeIdentifyBtn'),
  modeFindBtn: document.getElementById('modeFindBtn'),
  statScore: document.getElementById('statScore'),
  statAccuracy: document.getElementById('statAccuracy'),
  statStreak: document.getElementById('statStreak'),
  resetStatsBtn: document.getElementById('resetStatsBtn'),

  promptLabel: document.getElementById('promptLabel'),
  promptTarget: document.getElementById('promptTarget'),
  replaySoundBtn: document.getElementById('replaySoundBtn'),
  nextBtn: document.getElementById('nextBtn'),
  feedbackBanner: document.getElementById('feedbackBanner'),

  fretboardScroll: document.getElementById('fretboardScroll'),
  fretboardSvg: document.getElementById('fretboardSvg'),
  metaTuning: document.getElementById('metaTuning'),
  metaRange: document.getElementById('metaRange'),
  answerKeypad: document.getElementById('answerKeypad'),
  finderHint: document.getElementById('finderHint'),

  settingTuning: document.getElementById('settingTuning'),
  settingMinFret: document.getElementById('settingMinFret'),
  settingMaxFret: document.getElementById('settingMaxFret'),
  settingStrings: document.getElementById('settingStrings'),
  settingAccidentals: document.getElementById('settingAccidentals'),
  settingSpecifyString: document.getElementById('settingSpecifyString'),
  settingLeftHanded: document.getElementById('settingLeftHanded'),
  settingSound: document.getElementById('settingSound'),
  settingAutoAdvance: document.getElementById('settingAutoAdvance'),
};

// =========================================================
// SETTINGS PERSISTENCE & VALIDATION
// =========================================================
function loadSettings() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return structuredClone(DEFAULT_SETTINGS);
    const parsed = { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
    return sanitizeSettings(parsed);
  } catch {
    return structuredClone(DEFAULT_SETTINGS);
  }
}

function sanitizeSettings(s) {
  if (!TUNINGS[s.tuning]) s.tuning = DEFAULT_SETTINGS.tuning;
  const totalStrings = TUNINGS[s.tuning].midis.length;

  s.minFret = Math.max(0, Math.min(24, Number.isFinite(Number(s.minFret)) ? Math.floor(Number(s.minFret)) : 0));
  s.maxFret = Math.max(0, Math.min(24, Number.isFinite(Number(s.maxFret)) ? Math.floor(Number(s.maxFret)) : 12));
  if (s.minFret > s.maxFret) [s.minFret, s.maxFret] = [s.maxFret, s.minFret];

  const validStrings = Array.isArray(s.activeStrings)
    ? [...new Set(s.activeStrings.filter((i) => Number.isInteger(i) && i >= 0 && i < totalStrings))].sort((a, b) => a - b)
    : [];
  s.activeStrings = validStrings.length > 0
    ? validStrings
    : Array.from({ length: totalStrings }, (_, i) => i);

  if (!['identify', 'find'].includes(s.mode)) s.mode = 'identify';
  if (!['both', 'sharps', 'flats', 'natural'].includes(s.accidentalMode)) s.accidentalMode = 'both';
  return s;
}

function saveSettings() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage quota / private-mode errors
  }
}

// =========================================================
// SVG FRETBOARD RENDERER
// =========================================================
const SVG_NS = 'http://www.w3.org/2000/svg';
const SINGLE_INLAYS = new Set([3, 5, 7, 9, 15, 17, 19, 21]);
const DOUBLE_INLAYS = new Set([12, 24]);

function svgEl(tag, attrs = {}, text = null) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    node.setAttribute(k, String(v));
  }
  if (text !== null) node.textContent = text;
  return node;
}

function renderFretboard() {
  const svg = el.fretboardSvg;
  svg.innerHTML = '';

  const tuning = TUNINGS[settings.tuning];
  const totalStrings = tuning.midis.length;
  const frets = [];
  for (let f = settings.minFret; f <= settings.maxFret; f++) frets.push(f);

  const FRET_W = 66;
  const GUTTER_W = 46;
  const END_PAD = 20;
  const TOP_PAD = 22;
  const BOTTOM_PAD = 30;
  const STRING_GAP = 36;

  const neckH = (totalStrings - 1) * STRING_GAP;
  const neckW = frets.length * FRET_W;
  const totalW = GUTTER_W + neckW + END_PAD;
  const totalH = TOP_PAD + neckH + BOTTOM_PAD;

  const boardLeft = settings.leftHanded ? END_PAD : GUTTER_W;
  const boardTop = TOP_PAD - 14;
  const boardH = neckH + 28;

  svg.setAttribute('viewBox', `0 0 ${totalW} ${totalH}`);
  svg.setAttribute('width', String(totalW));
  svg.setAttribute('height', String(totalH));

  // Gradient for rosewood/ebony neck
  const defs = svgEl('defs');
  const grad = svgEl('linearGradient', { id: 'woodGrad', x1: '0', y1: '0', x2: '0', y2: '1' });
  grad.append(
    svgEl('stop', { offset: '0%', 'stop-color': 'var(--wood-top)' }),
    svgEl('stop', { offset: '100%', 'stop-color': 'var(--wood-bottom)' })
  );
  defs.append(grad);
  svg.append(defs);

  // Helper to get horizontal slot geometry for any fret
  const fretSlot = (fret) => {
    const idx = fret - settings.minFret;
    const col = settings.leftHanded ? frets.length - 1 - idx : idx;
    const x = boardLeft + col * FRET_W;
    return { x, cx: x + FRET_W / 2, right: x + FRET_W };
  };

  // Helper to get vertical coordinate for any stringIndex (0 = lowest pitch = bottom)
  const stringY = (stringIndex) => {
    const row = totalStrings - 1 - stringIndex;
    return TOP_PAD + row * STRING_GAP;
  };

  // Draw wood neck background (exclude open-string fret 0 zone)
  const hasOpen = settings.minFret === 0;
  if (frets.length > (hasOpen ? 1 : 0)) {
    const woodStartX = hasOpen
      ? (settings.leftHanded ? boardLeft : boardLeft + FRET_W)
      : boardLeft;
    const woodWidth = hasOpen ? neckW - FRET_W : neckW;
    svg.append(
      svgEl('rect', {
        x: woodStartX,
        y: boardTop,
        width: woodWidth,
        height: boardH,
        rx: 4,
        fill: 'url(#woodGrad)',
        stroke: '#160d08',
        'stroke-width': 1.5,
      })
    );
  }

  // Draw fret inlays (dots)
  for (const fret of frets) {
    if (fret === 0) continue;
    const { cx } = fretSlot(fret);
    if (SINGLE_INLAYS.has(fret)) {
      svg.append(svgEl('circle', { cx, cy: TOP_PAD + neckH / 2, r: 6.5, fill: 'var(--inlay-color)' }));
    } else if (DOUBLE_INLAYS.has(fret)) {
      svg.append(svgEl('circle', { cx, cy: TOP_PAD + neckH * 0.25, r: 6, fill: 'var(--inlay-color)' }));
      svg.append(svgEl('circle', { cx, cy: TOP_PAD + neckH * 0.75, r: 6, fill: 'var(--inlay-color)' }));
    }
  }

  // Draw fret wires and nut
  for (const fret of frets) {
    const { x, right } = fretSlot(fret);
    const wireX = settings.leftHanded ? x : right;

    if (fret === 0) {
      svg.append(
        svgEl('rect', {
          x: wireX - 3.5,
          y: boardTop,
          width: 7,
          height: boardH,
          rx: 1.5,
          fill: 'var(--nut-color)',
        })
      );
    } else {
      svg.append(
        svgEl('line', {
          x1: wireX,
          y1: boardTop,
          x2: wireX,
          y2: boardTop + boardH,
          stroke: 'var(--fret-wire)',
          'stroke-width': 2.5,
        })
      );
    }
  }

  // Draw outer boundary wire when fret 0 is not visible
  if (!hasOpen) {
    const edgeX = settings.leftHanded ? boardLeft + neckW : boardLeft;
    svg.append(
      svgEl('line', {
        x1: edgeX,
        y1: boardTop,
        x2: edgeX,
        y2: boardTop + boardH,
        stroke: 'var(--fret-wire)',
        'stroke-width': 2,
        opacity: 0.65,
      })
    );
  }

  // Draw strings & edge string labels
  const activeSet = new Set(settings.activeStrings);
  const labelX = settings.leftHanded ? boardLeft + neckW + 22 : GUTTER_W - 22;

  for (let s = 0; s < totalStrings; s++) {
    const y = stringY(s);
    const isActive = activeSet.has(s);
    const thickness = 1.4 + ((totalStrings - 1 - s) / Math.max(1, totalStrings - 1)) * 2.2;
    const info = getStringInfo(tuning.midis, s, settings.accidentalMode);

    svg.append(
      svgEl('line', {
        x1: boardLeft,
        y1: y,
        x2: boardLeft + neckW,
        y2: y,
        stroke: 'var(--string-color)',
        'stroke-width': thickness.toFixed(2),
        opacity: isActive ? 0.92 : 0.25,
      })
    );

    svg.append(
      svgEl(
        'text',
        {
          x: labelX,
          y: y + 5,
          'text-anchor': 'middle',
          fill: isActive ? 'var(--text)' : 'var(--text-muted)',
          opacity: isActive ? 1 : 0.4,
          'font-size': '14',
          'font-weight': '700',
        },
        info.shortLabel
      )
    );
  }

  // Draw fret numbers along the bottom
  for (const fret of frets) {
    const { cx } = fretSlot(fret);
    const isMarkerFret = fret === 0 || SINGLE_INLAYS.has(fret) || DOUBLE_INLAYS.has(fret);
    svg.append(
      svgEl(
        'text',
        {
          x: cx,
          y: TOP_PAD + neckH + 24,
          'text-anchor': 'middle',
          fill: isMarkerFret ? 'var(--text)' : 'var(--text-muted)',
          'font-size': '12',
          'font-weight': isMarkerFret ? '700' : '500',
        },
        fret === 0 ? 'Open' : String(fret)
      )
    );
  }

  // Draw interactive tap targets for every (string, fret) cell
  for (let s = 0; s < totalStrings; s++) {
    const y = stringY(s);
    for (const fret of frets) {
      const { x } = fretSlot(fret);
      const hit = svgEl('rect', {
        x,
        y: y - STRING_GAP / 2,
        width: FRET_W,
        height: STRING_GAP,
        class: 'fret-hit',
        'data-string': s,
        'data-fret': fret,
      });
      hit.addEventListener('click', () => handleFretClick(s, fret));
      svg.append(hit);
    }
  }

  // Draw active note markers on top
  for (const marker of activeMarkers) {
    if (marker.fret < settings.minFret || marker.fret > settings.maxFret) continue;
    const { cx } = fretSlot(marker.fret);
    const cy = stringY(marker.stringIndex);

    const g = svgEl('g', { style: 'pointer-events: none;' });
    g.append(
      svgEl('circle', {
        cx,
        cy,
        r: 15,
        fill: marker.color,
        stroke: '#0b0f16',
        'stroke-width': 2.5,
      })
    );
    g.append(
      svgEl(
        'text',
        {
          x: cx,
          y: cy + 4.5,
          'text-anchor': 'middle',
          fill: '#06131c',
          'font-size': marker.label.length > 3 ? '10' : '12',
          'font-weight': '800',
        },
        marker.label
      )
    );
    svg.append(g);
  }

  // Update footer metadata
  el.metaTuning.textContent = tuning.name;
  el.metaRange.textContent = `Frets ${settings.minFret}–${settings.maxFret}${settings.leftHanded ? ' · Left-Handed' : ''}`;
}

function centerFretInView(fret) {
  const totalFrets = settings.maxFret - settings.minFret + 1;
  const idx = fret - settings.minFret;
  const col = settings.leftHanded ? totalFrets - 1 - idx : idx;
  const targetX = 46 + col * 66 + 33;
  const scrollContainer = el.fretboardScroll;
  const desiredLeft = Math.max(0, targetX - scrollContainer.clientWidth / 2);
  scrollContainer.scrollTo({ left: desiredLeft, behavior: 'smooth' });
}

// =========================================================
// QUIZ ENGINE
// =========================================================
function clearAutoAdvance() {
  if (autoAdvanceTimer !== null) {
    clearTimeout(autoAdvanceTimer);
    autoAdvanceTimer = null;
  }
}

function setFeedback(text, tone = '') {
  el.feedbackBanner.textContent = text;
  el.feedbackBanner.className = 'feedback-banner';
  if (tone) el.feedbackBanner.classList.add(tone);
}

function updateStatsUI() {
  el.statScore.textContent = `${stats.correct}/${stats.total}`;
  el.statAccuracy.textContent = stats.total > 0
    ? `${Math.round((stats.correct / stats.total) * 100)}%`
    : '—';
  el.statStreak.textContent = String(stats.streak);
}

function renderAnswerKeypad() {
  const container = el.answerKeypad;
  container.innerHTML = '';

  if (settings.mode !== 'identify') {
    container.classList.add('hidden');
    el.finderHint.classList.remove('hidden');
    return;
  }

  container.classList.remove('hidden');
  el.finderHint.classList.add('hidden');
  container.classList.toggle('natural-only', settings.accidentalMode === 'natural');

  const choices = getNoteChoices(settings.accidentalMode);
  for (const choice of choices) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `note-btn${choice.isAccidental ? ' accidental' : ''}`;
    btn.textContent = choice.label;
    btn.dataset.pc = String(choice.pitchClass);
    btn.addEventListener('click', () => handleNoteGuess(choice.pitchClass, btn));
    container.append(btn);
  }
}

function pickNextQuestion() {
  clearAutoAdvance();
  isLocked = false;
  questionFailedOnce = false;
  activeMarkers = [];
  setFeedback('');

  // Clear button states
  el.answerKeypad.querySelectorAll('.note-btn').forEach((b) => {
    b.classList.remove('correct', 'wrong');
  });

  const pool = buildQuestionPool(settings);
  if (pool.length === 0) {
    currentQuestion = null;
    el.promptLabel.textContent = 'No matching notes';
    el.promptTarget.textContent = 'Widen fret range or allow accidentals';
    renderFretboard();
    return;
  }

  // Avoid repeating the exact same prompt twice in a row
  let candidate = pool[Math.floor(Math.random() * pool.length)];
  if (pool.length > 1 && currentQuestion) {
    for (let tries = 0; tries < 10; tries++) {
      const sameIdentify =
        settings.mode === 'identify' &&
        candidate.stringIndex === currentQuestion.stringIndex &&
        candidate.fret === currentQuestion.fret;
      const sameFind =
        settings.mode === 'find' &&
        candidate.pitchClass === currentQuestion.pitchClass &&
        (!settings.specifyString || candidate.stringIndex === currentQuestion.stringIndex);

      if (!sameIdentify && !sameFind) break;
      candidate = pool[Math.floor(Math.random() * pool.length)];
    }
  }

  const tuning = TUNINGS[settings.tuning];

  if (settings.mode === 'identify') {
    currentQuestion = {
      type: 'identify',
      stringIndex: candidate.stringIndex,
      fret: candidate.fret,
      midi: candidate.midi,
      pitchClass: candidate.pitchClass,
    };

    const sInfo = getStringInfo(tuning.midis, candidate.stringIndex, settings.accidentalMode);
    el.promptLabel.textContent = 'Name That Note';
    el.promptTarget.textContent = `${sInfo.promptLabel} · ${candidate.fret === 0 ? 'Open' : `Fret ${candidate.fret}`}`;

    activeMarkers = [
      {
        stringIndex: candidate.stringIndex,
        fret: candidate.fret,
        color: '#38bdf8',
        label: '?',
      },
    ];

    renderFretboard();
    centerFretInView(candidate.fret);

    if (settings.soundEnabled) {
      synth.playMidi(candidate.midi);
    }
  } else {
    currentQuestion = {
      type: 'find',
      targetPitchClass: candidate.pitchClass,
      targetStringIndex: settings.specifyString ? candidate.stringIndex : null,
      sampleMidi: candidate.midi,
    };

    const noteName = formatPitchClass(candidate.pitchClass, settings.accidentalMode);
    el.promptLabel.textContent = 'Note Finder';

    if (settings.specifyString) {
      const sInfo = getStringInfo(tuning.midis, candidate.stringIndex, settings.accidentalMode);
      el.promptTarget.textContent = `Find ${noteName} on ${sInfo.promptLabel}`;
    } else {
      el.promptTarget.textContent = `Find ${noteName} on any active string`;
    }

    renderFretboard();
  }
}

function handleNoteGuess(guessedPc, buttonEl) {
  if (!currentQuestion || currentQuestion.type !== 'identify' || isLocked) return;

  synth.ensureContext();
  const targetPc = currentQuestion.pitchClass;
  const noteName = formatPitchClass(targetPc, settings.accidentalMode);

  if (guessedPc === targetPc) {
    isLocked = true;
    buttonEl.classList.add('correct');

    stats.total += 1;
    if (!questionFailedOnce) {
      stats.correct += 1;
      stats.streak += 1;
    } else {
      stats.streak = 0;
    }
    updateStatsUI();

    activeMarkers = [
      {
        stringIndex: currentQuestion.stringIndex,
        fret: currentQuestion.fret,
        color: '#22c55e',
        label: noteName,
      },
    ];
    renderFretboard();
    setFeedback(`Correct! That note is ${noteName}.`, 'is-correct');

    if (settings.soundEnabled) {
      synth.playMidi(currentQuestion.midi);
    }

    if (settings.autoAdvance) {
      autoAdvanceTimer = setTimeout(pickNextQuestion, settings.autoAdvanceMs);
    }
  } else {
    questionFailedOnce = true;
    buttonEl.classList.add('wrong');
    setFeedback(`Not ${formatPitchClass(guessedPc, settings.accidentalMode)} — try again!`, 'is-wrong');
  }
}

function handleFretClick(stringIndex, fret) {
  const tuning = TUNINGS[settings.tuning];
  const tappedMidi = tuning.midis[stringIndex] + fret;

  // Always play the plucked fret pitch (great ear training in both modes!)
  if (settings.soundEnabled) {
    synth.playMidi(tappedMidi);
  }

  if (!currentQuestion || currentQuestion.type !== 'find' || isLocked) return;

  const activeSet = new Set(settings.activeStrings);
  const tappedPc = midiToPitchClass(tappedMidi);
  const tappedName = formatPitchClass(tappedPc, settings.accidentalMode);
  const targetName = formatPitchClass(currentQuestion.targetPitchClass, settings.accidentalMode);

  const rightString = currentQuestion.targetStringIndex !== null
    ? stringIndex === currentQuestion.targetStringIndex
    : activeSet.has(stringIndex);

  const rightPitch = tappedPc === currentQuestion.targetPitchClass;

  if (rightString && rightPitch) {
    isLocked = true;
    stats.total += 1;
    if (!questionFailedOnce) {
      stats.correct += 1;
      stats.streak += 1;
    } else {
      stats.streak = 0;
    }
    updateStatsUI();

    activeMarkers = [
      {
        stringIndex,
        fret,
        color: '#22c55e',
        label: tappedName,
      },
    ];
    renderFretboard();
    setFeedback(`Nice! ${targetName} at fret ${fret}.`, 'is-correct');

    if (settings.autoAdvance) {
      autoAdvanceTimer = setTimeout(pickNextQuestion, settings.autoAdvanceMs);
    }
  } else {
    questionFailedOnce = true;
    activeMarkers = [
      {
        stringIndex,
        fret,
        color: '#ef4444',
        label: tappedName,
      },
    ];
    renderFretboard();

    if (!rightString && currentQuestion.targetStringIndex !== null) {
      const targetInfo = getStringInfo(tuning.midis, currentQuestion.targetStringIndex, settings.accidentalMode);
      setFeedback(`Wrong string — tap ${targetInfo.promptLabel}.`, 'is-wrong');
    } else if (!rightString) {
      setFeedback('That string is disabled in Settings.', 'is-wrong');
    } else {
      setFeedback(`You tapped ${tappedName} (fret ${fret}) — try again for ${targetName}.`, 'is-wrong');
    }
  }
}

// =========================================================
// SETTINGS UI WIRING
// =========================================================
function populateSettingsUI() {
  // Tuning dropdown
  el.settingTuning.innerHTML = '';
  for (const [key, def] of Object.entries(TUNINGS)) {
    const opt = document.createElement('option');
    opt.value = key;
    opt.textContent = def.name;
    el.settingTuning.append(opt);
  }
  el.settingTuning.value = settings.tuning;

  el.settingMinFret.value = String(settings.minFret);
  el.settingMaxFret.value = String(settings.maxFret);
  el.settingAccidentals.value = settings.accidentalMode;
  el.settingSpecifyString.checked = settings.specifyString;
  el.settingLeftHanded.checked = settings.leftHanded;
  el.settingSound.checked = settings.soundEnabled;
  el.settingAutoAdvance.checked = settings.autoAdvance;

  renderStringTogglePills();
  updateSoundButtonIcon();
  updateModeTabsUI();
}

function renderStringTogglePills() {
  const tuning = TUNINGS[settings.tuning];
  const activeSet = new Set(settings.activeStrings);
  el.settingStrings.innerHTML = '';

  // Display 1st string (highest) first down to lowest string
  for (let s = tuning.midis.length - 1; s >= 0; s--) {
    const info = getStringInfo(tuning.midis, s, settings.accidentalMode);
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `string-pill${activeSet.has(s) ? ' active' : ''}`;
    btn.textContent = `${info.stringNumber} (${info.shortLabel})`;
    btn.addEventListener('click', () => {
      const next = new Set(settings.activeStrings);
      if (next.has(s)) {
        if (next.size === 1) return; // Always keep at least 1 string active
        next.delete(s);
      } else {
        next.add(s);
      }
      settings.activeStrings = [...next].sort((a, b) => a - b);
      applySettingsChange();
      renderStringTogglePills();
    });
    el.settingStrings.append(btn);
  }
}

function updateSoundButtonIcon() {
  el.soundToggleBtn.textContent = settings.soundEnabled ? '🔊' : '🔇';
  el.settingSound.checked = settings.soundEnabled;
}

function updateModeTabsUI() {
  const isIdentify = settings.mode === 'identify';
  el.modeIdentifyBtn.classList.toggle('active', isIdentify);
  el.modeIdentifyBtn.setAttribute('aria-selected', String(isIdentify));
  el.modeFindBtn.classList.toggle('active', !isIdentify);
  el.modeFindBtn.setAttribute('aria-selected', String(!isIdentify));
}

function applySettingsChange() {
  settings = sanitizeSettings(settings);
  saveSettings();
  el.settingMinFret.value = String(settings.minFret);
  el.settingMaxFret.value = String(settings.maxFret);
  updateSoundButtonIcon();
  updateModeTabsUI();
  renderAnswerKeypad();
  pickNextQuestion();
}

function openDrawer() {
  populateSettingsUI();
  el.settingsBackdrop.classList.remove('hidden');
  el.settingsDrawer.classList.remove('hidden');
}

function closeDrawer() {
  el.settingsBackdrop.classList.add('hidden');
  el.settingsDrawer.classList.add('hidden');
}

// =========================================================
// EVENT LISTENERS
// =========================================================
function initEvents() {
  // Unlock Web Audio on first touch/click anywhere
  const unlockOnce = () => {
    synth.ensureContext();
    window.removeEventListener('pointerdown', unlockOnce);
  };
  window.addEventListener('pointerdown', unlockOnce, { passive: true });

  el.modeIdentifyBtn.addEventListener('click', () => {
    if (settings.mode === 'identify') return;
    settings.mode = 'identify';
    applySettingsChange();
  });

  el.modeFindBtn.addEventListener('click', () => {
    if (settings.mode === 'find') return;
    settings.mode = 'find';
    applySettingsChange();
  });

  el.soundToggleBtn.addEventListener('click', () => {
    settings.soundEnabled = !settings.soundEnabled;
    saveSettings();
    updateSoundButtonIcon();
  });

  el.replaySoundBtn.addEventListener('click', () => {
    if (!currentQuestion) return;
    const midi = currentQuestion.type === 'identify'
      ? currentQuestion.midi
      : currentQuestion.sampleMidi;
    synth.playMidi(midi);
  });

  el.nextBtn.addEventListener('click', pickNextQuestion);

  el.resetStatsBtn.addEventListener('click', () => {
    stats = { correct: 0, total: 0, streak: 0 };
    updateStatsUI();
  });

  el.openSettingsBtn.addEventListener('click', openDrawer);
  el.closeSettingsBtn.addEventListener('click', closeDrawer);
  el.doneSettingsBtn.addEventListener('click', closeDrawer);
  el.settingsBackdrop.addEventListener('click', closeDrawer);

  el.settingTuning.addEventListener('change', (e) => {
    const newTuningKey = e.target.value;
    settings.tuning = newTuningKey;
    const count = TUNINGS[newTuningKey].midis.length;
    settings.activeStrings = Array.from({ length: count }, (_, i) => i);
    renderStringTogglePills();
    applySettingsChange();
  });

  el.settingMinFret.addEventListener('change', (e) => {
    settings.minFret = Number(e.target.value);
    applySettingsChange();
  });

  el.settingMaxFret.addEventListener('change', (e) => {
    settings.maxFret = Number(e.target.value);
    applySettingsChange();
  });

  document.querySelectorAll('.chip-btn[data-range]').forEach((chip) => {
    chip.addEventListener('click', () => {
      const [minF, maxF] = chip.dataset.range.split(',').map(Number);
      settings.minFret = minF;
      settings.maxFret = maxF;
      applySettingsChange();
    });
  });

  el.settingAccidentals.addEventListener('change', (e) => {
    settings.accidentalMode = e.target.value;
    renderStringTogglePills();
    applySettingsChange();
  });

  el.settingSpecifyString.addEventListener('change', (e) => {
    settings.specifyString = e.target.checked;
    applySettingsChange();
  });

  el.settingLeftHanded.addEventListener('change', (e) => {
    settings.leftHanded = e.target.checked;
    saveSettings();
    renderFretboard();
  });

  el.settingSound.addEventListener('change', (e) => {
    settings.soundEnabled = e.target.checked;
    saveSettings();
    updateSoundButtonIcon();
  });

  el.settingAutoAdvance.addEventListener('change', (e) => {
    settings.autoAdvance = e.target.checked;
    saveSettings();
  });

  el.resetSettingsBtn.addEventListener('click', () => {
    settings = structuredClone(DEFAULT_SETTINGS);
    populateSettingsUI();
    applySettingsChange();
  });

  // Handy desktop keyboard shortcuts (R = replay, Space/Enter = next)
  window.addEventListener('keydown', (e) => {
    if (!el.settingsDrawer.classList.contains('hidden')) {
      if (e.key === 'Escape') closeDrawer();
      return;
    }
    if (e.key === 'r' || e.key === 'R') {
      el.replaySoundBtn.click();
    } else if (e.key === ' ' || e.key === 'Enter') {
      if (document.activeElement?.tagName !== 'BUTTON') {
        e.preventDefault();
        pickNextQuestion();
      }
    }
  });
}

// =========================================================
// PWA SERVICE WORKER REGISTRATION & BOOT
// =========================================================
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  });
}

populateSettingsUI();
updateStatsUI();
renderAnswerKeypad();
initEvents();
pickNextQuestion();