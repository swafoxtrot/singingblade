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
// DEFAULT SETTINGS — Bumped to v2 so new defaults take effect
// =========================================================
const STORAGE_KEY = 'fretboard_trainer_v2_settings';

const DEFAULT_SETTINGS = {
  mode: 'identify',          // 'identify' (Name That Note) | 'find' (Note Finder)
  tuning: 'standard',
  // Horizontal / Desktop range (strictly 0–12)
  minFret: 0,
  maxFret: 12,
  // Vertical / Phone Portrait range (strictly 0–5)
  verticalMinFret: 0,
  verticalMaxFret: 5,
  activeStrings: [0, 1, 2, 3, 4, 5],
  accidentalMode: 'natural', // Default: Natural Notes Only in both modes
  specifyString: true,
  leftHanded: false,
  soundEnabled: true,
  autoAdvance: true,
  autoAdvanceMs: 900,
};

// =========================================================
// ORIENTATION & ACTIVE FRET RANGE DETECTION
// Portrait phone (H > W and W <= 900): Vertical board, frets 0–5
// Landscape phone or Desktop browser:  Horizontal board, frets 0–12
// =========================================================
function isVerticalLayout() {
  return window.innerHeight > window.innerWidth && window.innerWidth <= 900;
}

function getActiveFretRange() {
  if (isVerticalLayout()) {
    return {
      minFret: settings.verticalMinFret,
      maxFret: settings.verticalMaxFret,
      limit: 5,
      vertical: true,
    };
  }
  return {
    minFret: settings.minFret,
    maxFret: settings.maxFret,
    limit: 12,
    vertical: false,
  };
}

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

  playMidi(midi) {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.getPluckBuffer(ctx, midi);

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
let currentView = 'menu'; // 'menu' | 'drill'
let lastWasVertical = isVerticalLayout();
let stats = { correct: 0, total: 0, streak: 0 };
let currentQuestion = null;
let questionFailedOnce = false;
let isLocked = false;
let autoAdvanceTimer = null;
let activeMarkers = [];

// =========================================================
// DOM REFERENCES
// =========================================================
const el = {
  backToMenuBtn: document.getElementById('backToMenuBtn'),
  topbarBrand: document.getElementById('topbarBrand'),
  topbarTitle: document.getElementById('topbarTitle'),
  topbarStats: document.getElementById('topbarStats'),
  statScore: document.getElementById('statScore'),
  statStreak: document.getElementById('statStreak'),
  resetStatsBtn: document.getElementById('resetStatsBtn'),
  soundToggleBtn: document.getElementById('soundToggleBtn'),
  openSettingsBtn: document.getElementById('openSettingsBtn'),

  menuView: document.getElementById('menuView'),
  menuEnvBadge: document.getElementById('menuEnvBadge'),
  startIdentifyBtn: document.getElementById('startIdentifyBtn'),
  startFindBtn: document.getElementById('startFindBtn'),
  menuSettingsBtn: document.getElementById('menuSettingsBtn'),

  drillView: document.getElementById('drillView'),
  promptTarget: document.getElementById('promptTarget'),
  feedbackInline: document.getElementById('feedbackInline'),
  replaySoundBtn: document.getElementById('replaySoundBtn'),
  nextBtn: document.getElementById('nextBtn'),
  fretboardSvg: document.getElementById('fretboardSvg'),
  answerKeypad: document.getElementById('answerKeypad'),
  finderHint: document.getElementById('finderHint'),

  settingsBackdrop: document.getElementById('settingsBackdrop'),
  settingsDrawer: document.getElementById('settingsDrawer'),
  closeSettingsBtn: document.getElementById('closeSettingsBtn'),
  doneSettingsBtn: document.getElementById('doneSettingsBtn'),
  resetSettingsBtn: document.getElementById('resetSettingsBtn'),
  settingTuning: document.getElementById('settingTuning'),
  rangeModeHint: document.getElementById('rangeModeHint'),
  settingMinFret: document.getElementById('settingMinFret'),
  settingMaxFret: document.getElementById('settingMaxFret'),
  rangePresetChips: document.getElementById('rangePresetChips'),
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
function clampInt(val, min, max, fallback) {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.floor(n)));
}

function loadSettings() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return structuredClone(DEFAULT_SETTINGS);
    return sanitizeSettings({ ...DEFAULT_SETTINGS, ...JSON.parse(raw) });
  } catch {
    return structuredClone(DEFAULT_SETTINGS);
  }
}

function sanitizeSettings(s) {
  if (!TUNINGS[s.tuning]) s.tuning = DEFAULT_SETTINGS.tuning;
  const totalStrings = TUNINGS[s.tuning].midis.length;

  // Horizontal range strictly 0–12
  s.minFret = clampInt(s.minFret, 0, 12, 0);
  s.maxFret = clampInt(s.maxFret, 0, 12, 12);
  if (s.minFret > s.maxFret) [s.minFret, s.maxFret] = [s.maxFret, s.minFret];

  // Vertical range strictly 0–5
  s.verticalMinFret = clampInt(s.verticalMinFret, 0, 5, 0);
  s.verticalMaxFret = clampInt(s.verticalMaxFret, 0, 5, 5);
  if (s.verticalMinFret > s.verticalMaxFret) {
    [s.verticalMinFret, s.verticalMaxFret] = [s.verticalMaxFret, s.verticalMinFret];
  }

  const validStrings = Array.isArray(s.activeStrings)
    ? [...new Set(s.activeStrings.filter((i) => Number.isInteger(i) && i >= 0 && i < totalStrings))].sort((a, b) => a - b)
    : [];
  s.activeStrings = validStrings.length > 0
    ? validStrings
    : Array.from({ length: totalStrings }, (_, i) => i);

  if (!['identify', 'find'].includes(s.mode)) s.mode = 'identify';
  if (!['natural', 'both', 'sharps', 'flats'].includes(s.accidentalMode)) {
    s.accidentalMode = 'natural';
  }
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
// TOP-LEVEL NAVIGATION (MENU <-> DRILL)
// =========================================================
function updateMenuEnvBadge() {
  const { minFret, maxFret, vertical } = getActiveFretRange();
  const orientLabel = vertical ? 'Portrait' : 'Landscape / Desktop';
  const accLabels = {
    natural: 'Natural Notes',
    both: 'Sharps & Flats',
    sharps: 'Sharps Only',
    flats: 'Flats Only',
  };
  el.menuEnvBadge.textContent = `${orientLabel} · Frets ${minFret}–${maxFret} · ${accLabels[settings.accidentalMode]}`;
}

function showMenu() {
  clearAutoAdvance();
  currentView = 'menu';
  el.menuView.classList.remove('hidden');
  el.drillView.classList.add('hidden');
  el.backToMenuBtn.classList.add('hidden');
  el.topbarStats.classList.add('hidden');
  el.topbarBrand.classList.remove('hidden');
  el.topbarTitle.textContent = 'Fretboard';
  updateMenuEnvBadge();
}

function startMode(mode) {
  synth.ensureContext();
  settings.mode = mode;
  saveSettings();
  currentView = 'drill';

  el.menuView.classList.add('hidden');
  el.drillView.classList.remove('hidden');
  el.backToMenuBtn.classList.remove('hidden');
  el.topbarStats.classList.remove('hidden');
  el.topbarBrand.classList.add('hidden');

  renderAnswerKeypad();
  pickNextQuestion();
}

// =========================================================
// AUTO-SCALED SVG FRETBOARD RENDERER (VERTICAL + HORIZONTAL)
// =========================================================
const SVG_NS = 'http://www.w3.org/2000/svg';
const SINGLE_INLAYS = new Set([3, 5, 7, 9]);
const DOUBLE_INLAYS = new Set([12]);

function svgEl(tag, attrs = {}, text = null) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    node.setAttribute(k, String(v));
  }
  if (text !== null) node.textContent = text;
  return node;
}

function renderFretboard() {
  const range = getActiveFretRange();
  if (range.vertical) {
    renderVerticalFretboard(range.minFret, range.maxFret);
  } else {
    renderHorizontalFretboard(range.minFret, range.maxFret);
  }
}

function renderVerticalFretboard(minFret, maxFret) {
  const svg = el.fretboardSvg;
  svg.innerHTML = '';

  const tuning = TUNINGS[settings.tuning];
  const totalStrings = tuning.midis.length;
  const frets = [];
  for (let f = minFret; f <= maxFret; f++) frets.push(f);

  const LEFT_GUTTER = 44;
  const RIGHT_PAD = 14;
  const TOP_GUTTER = 28;
  const BOTTOM_PAD = 14;
  const STRING_GAP = 54;
  const FRET_H = 68;

  const neckW = totalStrings * STRING_GAP;
  const neckH = frets.length * FRET_H;
  const totalW = LEFT_GUTTER + neckW + RIGHT_PAD;
  const totalH = TOP_GUTTER + neckH + BOTTOM_PAD;
  const boardLeft = LEFT_GUTTER;
  const boardTop = TOP_GUTTER;

  svg.setAttribute('viewBox', `0 0 ${totalW} ${totalH}`);
  svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
  svg.removeAttribute('width');
  svg.removeAttribute('height');

  const defs = svgEl('defs');
  const grad = svgEl('linearGradient', { id: 'woodGradV', x1: '0', y1: '0', x2: '1', y2: '0' });
  grad.append(
    svgEl('stop', { offset: '0%', 'stop-color': 'var(--wood-top)' }),
    svgEl('stop', { offset: '100%', 'stop-color': 'var(--wood-bottom)' })
  );
  defs.append(grad);
  svg.append(defs);

  const stringCol = (s) => (settings.leftHanded ? totalStrings - 1 - s : s);
  const stringX = (s) => boardLeft + (stringCol(s) + 0.5) * STRING_GAP;
  const fretRow = (fret) => {
    const row = fret - minFret;
    const y = boardTop + row * FRET_H;
    return { y, cy: y + FRET_H / 2, bottom: y + FRET_H };
  };

  // Wood background (excludes open-string row 0)
  const hasOpen = minFret === 0;
  if (frets.length > (hasOpen ? 1 : 0)) {
    const woodTop = hasOpen ? boardTop + FRET_H : boardTop;
    const woodH = hasOpen ? neckH - FRET_H : neckH;
    svg.append(
      svgEl('rect', {
        x: boardLeft,
        y: woodTop,
        width: neckW,
        height: woodH,
        rx: 5,
        fill: 'url(#woodGradV)',
        stroke: '#160d08',
        'stroke-width': 1.5,
      })
    );
  }

  // Fret inlays (3rd & 5th frets)
  for (const fret of frets) {
    if (fret === 0) continue;
    const { cy } = fretRow(fret);
    if (SINGLE_INLAYS.has(fret)) {
      svg.append(
        svgEl('circle', {
          cx: boardLeft + neckW / 2,
          cy,
          r: 8,
          fill: 'var(--inlay-color)',
        })
      );
    }
  }

  // Horizontal nut & fret wires
  if (!hasOpen) {
    svg.append(
      svgEl('line', {
        x1: boardLeft,
        y1: boardTop,
        x2: boardLeft + neckW,
        y2: boardTop,
        stroke: 'var(--fret-wire)',
        'stroke-width': 2.5,
        opacity: 0.7,
      })
    );
  }

  for (const fret of frets) {
    const { bottom } = fretRow(fret);
    if (fret === 0) {
      svg.append(
        svgEl('rect', {
          x: boardLeft,
          y: bottom - 4,
          width: neckW,
          height: 8,
          rx: 2,
          fill: 'var(--nut-color)',
        })
      );
    } else {
      svg.append(
        svgEl('line', {
          x1: boardLeft,
          y1: bottom,
          x2: boardLeft + neckW,
          y2: bottom,
          stroke: 'var(--fret-wire)',
          'stroke-width': 2.5,
        })
      );
    }
  }

  // Vertical strings & top string labels
  const activeSet = new Set(settings.activeStrings);
  for (let s = 0; s < totalStrings; s++) {
    const x = stringX(s);
    const isActive = activeSet.has(s);
    const thickness = 1.5 + ((totalStrings - 1 - s) / Math.max(1, totalStrings - 1)) * 2.4;
    const info = getStringInfo(tuning.midis, s, settings.accidentalMode);

    svg.append(
      svgEl('line', {
        x1: x,
        y1: boardTop,
        x2: x,
        y2: boardTop + neckH,
        stroke: 'var(--string-color)',
        'stroke-width': thickness.toFixed(2),
        opacity: isActive ? 0.92 : 0.24,
      })
    );

    svg.append(
      svgEl(
        'text',
        {
          x,
          y: TOP_GUTTER - 9,
          'text-anchor': 'middle',
          fill: isActive ? 'var(--text)' : 'var(--text-muted)',
          opacity: isActive ? 1 : 0.4,
          'font-size': '15',
          'font-weight': '800',
        },
        info.shortLabel
      )
    );
  }

  // Left-margin fret labels
  for (const fret of frets) {
    const { cy } = fretRow(fret);
    const isAccentFret = fret === 0 || SINGLE_INLAYS.has(fret);
    svg.append(
      svgEl(
        'text',
        {
          x: LEFT_GUTTER - 10,
          y: cy + 5,
          'text-anchor': 'end',
          fill: isAccentFret ? 'var(--text)' : 'var(--text-muted)',
          'font-size': fret === 0 ? '12' : '14',
          'font-weight': isAccentFret ? '800' : '600',
        },
        fret === 0 ? 'Open' : String(fret)
      )
    );
  }

  // Full-cell interactive tap targets
  for (let s = 0; s < totalStrings; s++) {
    const cellX = boardLeft + stringCol(s) * STRING_GAP;
    for (const fret of frets) {
      const { y } = fretRow(fret);
      const hit = svgEl('rect', {
        x: cellX,
        y,
        width: STRING_GAP,
        height: FRET_H,
        class: 'fret-hit',
      });
      hit.addEventListener('click', () => handleFretClick(s, fret));
      svg.append(hit);
    }
  }

  // Note markers
  for (const marker of activeMarkers) {
    if (marker.fret < minFret || marker.fret > maxFret) continue;
    const cx = stringX(marker.stringIndex);
    const { cy } = fretRow(marker.fret);
    appendMarkerCircle(svg, cx, cy, 19, marker);
  }
}

function renderHorizontalFretboard(minFret, maxFret) {
  const svg = el.fretboardSvg;
  svg.innerHTML = '';

  const tuning = TUNINGS[settings.tuning];
  const totalStrings = tuning.midis.length;
  const frets = [];
  for (let f = minFret; f <= maxFret; f++) frets.push(f);

  const FRET_W = 62;
  const GUTTER_W = 38;
  const END_PAD = 14;
  const TOP_PAD = 18;
  const BOTTOM_PAD = 26;
  const STRING_GAP = 40;

  const neckH = (totalStrings - 1) * STRING_GAP;
  const neckW = frets.length * FRET_W;
  const totalW = GUTTER_W + neckW + END_PAD;
  const totalH = TOP_PAD + neckH + BOTTOM_PAD;

  const boardLeft = settings.leftHanded ? END_PAD : GUTTER_W;
  const boardTop = TOP_PAD - 14;
  const boardH = neckH + 28;

  svg.setAttribute('viewBox', `0 0 ${totalW} ${totalH}`);
  svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
  svg.removeAttribute('width');
  svg.removeAttribute('height');

  const defs = svgEl('defs');
  const grad = svgEl('linearGradient', { id: 'woodGradH', x1: '0', y1: '0', x2: '0', y2: '1' });
  grad.append(
    svgEl('stop', { offset: '0%', 'stop-color': 'var(--wood-top)' }),
    svgEl('stop', { offset: '100%', 'stop-color': 'var(--wood-bottom)' })
  );
  defs.append(grad);
  svg.append(defs);

  const fretSlot = (fret) => {
    const idx = fret - minFret;
    const col = settings.leftHanded ? frets.length - 1 - idx : idx;
    const x = boardLeft + col * FRET_W;
    return { x, cx: x + FRET_W / 2, right: x + FRET_W };
  };

  const stringY = (s) => TOP_PAD + (totalStrings - 1 - s) * STRING_GAP;

  // Wood background
  const hasOpen = minFret === 0;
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
        fill: 'url(#woodGradH)',
        stroke: '#160d08',
        'stroke-width': 1.5,
      })
    );
  }

  // Fret inlays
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

  // Nut & fret wires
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

  // Strings & edge labels
  const activeSet = new Set(settings.activeStrings);
  const labelX = settings.leftHanded ? boardLeft + neckW + 20 : GUTTER_W - 20;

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
        opacity: isActive ? 0.92 : 0.24,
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
          'font-weight': '800',
        },
        info.shortLabel
      )
    );
  }

  // Bottom fret numbers
  for (const fret of frets) {
    const { cx } = fretSlot(fret);
    const isMarkerFret = fret === 0 || SINGLE_INLAYS.has(fret) || DOUBLE_INLAYS.has(fret);
    svg.append(
      svgEl(
        'text',
        {
          x: cx,
          y: TOP_PAD + neckH + 22,
          'text-anchor': 'middle',
          fill: isMarkerFret ? 'var(--text)' : 'var(--text-muted)',
          'font-size': '12',
          'font-weight': isMarkerFret ? '800' : '500',
        },
        fret === 0 ? 'Open' : String(fret)
      )
    );
  }

  // Tap targets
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
      });
      hit.addEventListener('click', () => handleFretClick(s, fret));
      svg.append(hit);
    }
  }

  // Note markers
  for (const marker of activeMarkers) {
    if (marker.fret < minFret || marker.fret > maxFret) continue;
    const { cx } = fretSlot(marker.fret);
    const cy = stringY(marker.stringIndex);
    appendMarkerCircle(svg, cx, cy, 15.5, marker);
  }
}

function appendMarkerCircle(svg, cx, cy, radius, marker) {
  const g = svgEl('g', { style: 'pointer-events: none;' });
  g.append(
    svgEl('circle', {
      cx,
      cy,
      r: radius,
      fill: marker.color,
      stroke: '#0b0f16',
      'stroke-width': 2.5,
    })
  );
  const fontSize = marker.label.length > 3 ? (radius > 16 ? 11 : 9.5) : (radius > 16 ? 15 : 13);
  g.append(
    svgEl(
      'text',
      {
        x: cx,
        y: cy + fontSize * 0.35,
        'text-anchor': 'middle',
        fill: '#06131c',
        'font-size': String(fontSize),
        'font-weight': '800',
      },
      marker.label
    )
  );
  svg.append(g);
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
  el.feedbackInline.textContent = text;
  el.feedbackInline.className = 'feedback-inline';
  if (tone) el.feedbackInline.classList.add(tone);
}

function updateStatsUI() {
  const acc = stats.total > 0 ? ` (${Math.round((stats.correct / stats.total) * 100)}%)` : '';
  el.statScore.textContent = `${stats.correct}/${stats.total}${acc}`;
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

  const isNatural = settings.accidentalMode === 'natural';
  container.classList.toggle('natural-only', isNatural);
  container.classList.toggle('chromatic', !isNatural);

  const choices = getNoteChoices(settings.accidentalMode);
  for (const choice of choices) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `note-btn${choice.isAccidental ? ' accidental' : ' natural'}`;
    btn.dataset.pc = String(choice.pitchClass);

    if (choice.label.includes('/')) {
      const [sharpPart, flatPart] = choice.label.split('/');
      const top = document.createElement('span');
      top.textContent = sharpPart;
      const bot = document.createElement('span');
      bot.className = 'acc-bot';
      bot.textContent = flatPart;
      btn.append(top, bot);
    } else {
      btn.textContent = choice.label;
    }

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

  el.answerKeypad.querySelectorAll('.note-btn').forEach((b) => {
    b.classList.remove('correct', 'wrong');
  });

  const activeRange = getActiveFretRange();
  const pool = buildQuestionPool({
    ...settings,
    minFret: activeRange.minFret,
    maxFret: activeRange.maxFret,
  });

  if (pool.length === 0) {
    currentQuestion = null;
    el.promptTarget.textContent = 'No matching notes in range';
    setFeedback('Adjust fret range or notes in ⚙️ Settings');
    renderFretboard();
    return;
  }

  let candidate = pool[Math.floor(Math.random() * pool.length)];
  if (pool.length > 1 && currentQuestion) {
    for (let tries = 0; tries < 10; tries++) {
      const sameIdentify =
        settings.mode === 'identify' &&
        candidate.stringIndex === currentQuestion.stringIndex &&
        candidate.fret === currentQuestion.fret;
      const sameFind =
        settings.mode === 'find' &&
        candidate.pitchClass === currentQuestion.targetPitchClass &&
        (!settings.specifyString || candidate.stringIndex === currentQuestion.targetStringIndex);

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
    if (settings.soundEnabled) synth.playMidi(candidate.midi);
  } else {
    currentQuestion = {
      type: 'find',
      targetPitchClass: candidate.pitchClass,
      targetStringIndex: settings.specifyString ? candidate.stringIndex : null,
      sampleMidi: candidate.midi,
      sampleFret: candidate.fret,
    };

    const noteName = formatPitchClass(candidate.pitchClass, settings.accidentalMode);
    if (settings.specifyString) {
      const sInfo = getStringInfo(tuning.midis, candidate.stringIndex, settings.accidentalMode);
      el.promptTarget.textContent = `Find ${noteName} · ${sInfo.promptLabel}`;
    } else {
      el.promptTarget.textContent = `Find ${noteName} · any active string`;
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
    setFeedback(`Correct! ${noteName}`, 'is-correct');

    if (settings.soundEnabled) synth.playMidi(currentQuestion.midi);
    if (settings.autoAdvance) {
      autoAdvanceTimer = setTimeout(pickNextQuestion, settings.autoAdvanceMs);
    }
  } else {
    questionFailedOnce = true;
    buttonEl.classList.add('wrong');
    setFeedback(`Not ${formatPitchClass(guessedPc, settings.accidentalMode)} — try again`, 'is-wrong');
  }
}

function handleFretClick(stringIndex, fret) {
  const tuning = TUNINGS[settings.tuning];
  const tappedMidi = tuning.midis[stringIndex] + fret;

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
    setFeedback(`Nice! ${targetName} (fret ${fret})`, 'is-correct');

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
      setFeedback(`Wrong string — tap ${targetInfo.promptLabel}`, 'is-wrong');
    } else if (!rightString) {
      setFeedback('That string is disabled in Settings', 'is-wrong');
    } else {
      setFeedback(`Tapped ${tappedName} (fret ${fret}) — find ${targetName}`, 'is-wrong');
    }
  }
}

// =========================================================
// ORIENTATION CHANGE HANDLER
// =========================================================
function handleOrientationOrResize() {
  const nowVertical = isVerticalLayout();
  if (nowVertical === lastWasVertical) return;

  lastWasVertical = nowVertical;
  updateMenuEnvBadge();

  if (!el.settingsDrawer.classList.contains('hidden')) {
    populateRangeSettingsUI();
  }

  if (currentView !== 'drill') return;

  const { minFret, maxFret } = getActiveFretRange();
  const qFret = currentQuestion?.type === 'identify'
    ? currentQuestion.fret
    : currentQuestion?.sampleFret;

  // If current question falls outside the new orientation's range, pick a valid one
  if (qFret === undefined || qFret < minFret || qFret > maxFret) {
    pickNextQuestion();
  } else {
    renderFretboard();
  }
}

// =========================================================
// SETTINGS UI WIRING
// =========================================================
function populateRangeSettingsUI() {
  const { minFret, maxFret, limit, vertical } = getActiveFretRange();

  el.rangeModeHint.textContent = vertical
    ? 'Portrait mode: frets 0–5 only (rotate phone for 0–12)'
    : 'Landscape / Desktop mode: frets 0–12 enabled';

  el.settingMinFret.min = '0';
  el.settingMinFret.max = String(limit);
  el.settingMaxFret.min = '0';
  el.settingMaxFret.max = String(limit);
  el.settingMinFret.value = String(minFret);
  el.settingMaxFret.value = String(maxFret);

  const presets = vertical
    ? [
        { label: '0–3', min: 0, max: 3 },
        { label: '0–5 (All)', min: 0, max: 5 },
        { label: '1–5', min: 1, max: 5 },
      ]
    : [
        { label: '0–5', min: 0, max: 5 },
        { label: '0–12 (All)', min: 0, max: 12 },
        { label: '5–12', min: 5, max: 12 },
        { label: '7–12', min: 7, max: 12 },
      ];

  el.rangePresetChips.innerHTML = '';
  for (const p of presets) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'chip-btn';
    btn.textContent = p.label;
    btn.addEventListener('click', () => {
      if (isVerticalLayout()) {
        settings.verticalMinFret = p.min;
        settings.verticalMaxFret = p.max;
      } else {
        settings.minFret = p.min;
        settings.maxFret = p.max;
      }
      applySettingsChange();
    });
    el.rangePresetChips.append(btn);
  }
}

function populateSettingsUI() {
  el.settingTuning.innerHTML = '';
  for (const [key, def] of Object.entries(TUNINGS)) {
    const opt = document.createElement('option');
    opt.value = key;
    opt.textContent = def.name;
    el.settingTuning.append(opt);
  }
  el.settingTuning.value = settings.tuning;

  populateRangeSettingsUI();
  el.settingAccidentals.value = settings.accidentalMode;
  el.settingSpecifyString.checked = settings.specifyString;
  el.settingLeftHanded.checked = settings.leftHanded;
  el.settingSound.checked = settings.soundEnabled;
  el.settingAutoAdvance.checked = settings.autoAdvance;

  renderStringTogglePills();
  updateSoundButtonIcon();
}

function renderStringTogglePills() {
  const tuning = TUNINGS[settings.tuning];
  const activeSet = new Set(settings.activeStrings);
  el.settingStrings.innerHTML = '';

  for (let s = tuning.midis.length - 1; s >= 0; s--) {
    const info = getStringInfo(tuning.midis, s, settings.accidentalMode);
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `string-pill${activeSet.has(s) ? ' active' : ''}`;
    btn.textContent = `${info.stringNumber} (${info.shortLabel})`;
    btn.addEventListener('click', () => {
      const next = new Set(settings.activeStrings);
      if (next.has(s)) {
        if (next.size === 1) return;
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

function applySettingsChange() {
  settings = sanitizeSettings(settings);
  saveSettings();
  populateRangeSettingsUI();
  updateSoundButtonIcon();
  updateMenuEnvBadge();

  if (currentView === 'drill') {
    renderAnswerKeypad();
    pickNextQuestion();
  }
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
  const unlockOnce = () => {
    synth.ensureContext();
    window.removeEventListener('pointerdown', unlockOnce);
  };
  window.addEventListener('pointerdown', unlockOnce, { passive: true });

  // Mode menu & back button
  el.startIdentifyBtn.addEventListener('click', () => startMode('identify'));
  el.startFindBtn.addEventListener('click', () => startMode('find'));
  el.backToMenuBtn.addEventListener('click', showMenu);
  el.menuSettingsBtn.addEventListener('click', openDrawer);

  // Topbar controls
  el.soundToggleBtn.addEventListener('click', () => {
    settings.soundEnabled = !settings.soundEnabled;
    saveSettings();
    updateSoundButtonIcon();
  });

  el.resetStatsBtn.addEventListener('click', () => {
    stats = { correct: 0, total: 0, streak: 0 };
    updateStatsUI();
  });

  el.replaySoundBtn.addEventListener('click', () => {
    if (!currentQuestion) return;
    const midi = currentQuestion.type === 'identify'
      ? currentQuestion.midi
      : currentQuestion.sampleMidi;
    synth.playMidi(midi);
  });

  el.nextBtn.addEventListener('click', pickNextQuestion);

  // Settings drawer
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
    const val = Number(e.target.value);
    if (isVerticalLayout()) settings.verticalMinFret = val;
    else settings.minFret = val;
    applySettingsChange();
  });

  el.settingMaxFret.addEventListener('change', (e) => {
    const val = Number(e.target.value);
    if (isVerticalLayout()) settings.verticalMaxFret = val;
    else settings.maxFret = val;
    applySettingsChange();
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
    if (currentView === 'drill') renderFretboard();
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

  // Orientation / resize reactivity
  window.addEventListener('resize', handleOrientationOrResize);
  window.addEventListener('orientationchange', () => {
    setTimeout(handleOrientationOrResize, 120);
  });

  // Keyboard shortcuts
  window.addEventListener('keydown', (e) => {
    if (!el.settingsDrawer.classList.contains('hidden')) {
      if (e.key === 'Escape') closeDrawer();
      return;
    }
    if (currentView !== 'drill') return;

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
initEvents();
showMenu();