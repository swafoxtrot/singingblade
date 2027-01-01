import {
  INTERVALS,
  INTERVAL_PRESETS,
  TUNINGS,
  buildIntervalQuestionMap,
  buildQuestionPool,
  formatMidiNote,
  formatPitchClass,
  getIntervalBySemitones,
  getIntervalChoices,
  getNoteChoices,
  getStringInfo,
  midiToFreq,
  midiToPitchClass,
} from './theory.js';

// =========================================================
// DEFAULT SETTINGS
// =========================================================
const STORAGE_KEY = 'fretboard_trainer_v2_settings';

const DEFAULT_SETTINGS = {
  mode: 'identify',          // 'identify' | 'find' | 'intervalIdentify' | 'intervalFind'
  tuning: 'standard',
  // Horizontal / Desktop range (strictly 0–12)
  minFret: 0,
  maxFret: 12,
  // Vertical / Phone Portrait range (strictly 0–5)
  verticalMinFret: 0,
  verticalMaxFret: 5,
  activeStrings: [0, 1, 2, 3, 4, 5],
  accidentalMode: 'natural', // Default: Natural Notes Only in note modes
  intervalDirection: 'asc',  // 'asc' | 'desc' | 'both'
  activeIntervals: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
  specifyString: true,
  leftHanded: false,
  soundEnabled: true,
  autoAdvance: true,
  autoAdvanceMs: 950,
};

const VALID_MODES = ['identify', 'find', 'intervalIdentify', 'intervalFind'];

// =========================================================
// VIEWPORT HEIGHT SYNC & ORIENTATION DETECTION
// Fixes Firefox Android landscape toolbar clipping
// =========================================================
function syncViewportHeight() {
  const h = window.visualViewport ? window.visualViewport.height : window.innerHeight;
  document.documentElement.style.setProperty('--app-h', `${Math.floor(h)}px`);
}

function isVerticalLayout() {
  const w = window.visualViewport ? window.visualViewport.width : window.innerWidth;
  const h = window.visualViewport ? window.visualViewport.height : window.innerHeight;
  return h > w && w <= 900;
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

  playMidi(midi, volume = 0.65) {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.getPluckBuffer(ctx, midi);

    const tone = ctx.createBiquadFilter();
    tone.type = 'lowpass';
    tone.frequency.setValueAtTime(3600, now);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(volume, now);

    src.connect(tone);
    tone.connect(gain);
    gain.connect(ctx.destination);
    src.start(now);
  }

  playInterval(rootMidi, targetMidi, delayMs = 360) {
    this.stopPending();
    this.playMidi(rootMidi, 0.58);
    const id = setTimeout(() => {
      this.playMidi(targetMidi, 0.58);
    }, delayMs);
    this.pendingTimers.push(id);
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
let activeConnector = null; // { from: { stringIndex, fret }, to: { stringIndex, fret }, color }
let lastViewBox = { w: 800, h: 200 };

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
  startIntervalIdentifyBtn: document.getElementById('startIntervalIdentifyBtn'),
  startIntervalFindBtn: document.getElementById('startIntervalFindBtn'),
  menuSettingsBtn: document.getElementById('menuSettingsBtn'),

  drillView: document.getElementById('drillView'),
  promptTarget: document.getElementById('promptTarget'),
  feedbackInline: document.getElementById('feedbackInline'),
  replaySoundBtn: document.getElementById('replaySoundBtn'),
  nextBtn: document.getElementById('nextBtn'),
  fretboardFit: document.getElementById('fretboardFit'),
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
  settingIntervalDirection: document.getElementById('settingIntervalDirection'),
  intervalPresetChips: document.getElementById('intervalPresetChips'),
  settingIntervals: document.getElementById('settingIntervals'),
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

  s.minFret = clampInt(s.minFret, 0, 12, 0);
  s.maxFret = clampInt(s.maxFret, 0, 12, 12);
  if (s.minFret > s.maxFret) [s.minFret, s.maxFret] = [s.maxFret, s.minFret];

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

  const validIntervals = Array.isArray(s.activeIntervals)
    ? [...new Set(s.activeIntervals.filter((n) => Number.isInteger(n) && n >= 1 && n <= 12))].sort((a, b) => a - b)
    : [];
  s.activeIntervals = validIntervals.length > 0
    ? validIntervals
    : [...DEFAULT_SETTINGS.activeIntervals];

  if (!VALID_MODES.includes(s.mode)) s.mode = 'identify';
  if (!['natural', 'both', 'sharps', 'flats'].includes(s.accidentalMode)) {
    s.accidentalMode = 'natural';
  }
  if (!['asc', 'desc', 'both'].includes(s.intervalDirection)) {
    s.intervalDirection = 'asc';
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
  synth.stopPending();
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
  requestAnimationFrame(fitFretboardSvg);
}

// =========================================================
// PIXEL-EXACT SVG FITTING (Fixes Landscape Clipping)
// =========================================================
function fitFretboardSvg() {
  if (currentView !== 'drill') return;
  const rect = el.fretboardFit.getBoundingClientRect();
  if (rect.width < 12 || rect.height < 12) return;

  const { w: vbW, h: vbH } = lastViewBox;
  const scale = Math.min(rect.width / vbW, rect.height / vbH);
  const drawW = Math.max(1, Math.floor(vbW * scale));
  const drawH = Math.max(1, Math.floor(vbH * scale));

  el.fretboardSvg.style.width = `${drawW}px`;
  el.fretboardSvg.style.height = `${drawH}px`;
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

function appendSvgDefs(svg, isVertical) {
  const defs = svgEl('defs');

  const grad = svgEl('linearGradient', {
    id: isVertical ? 'woodGradV' : 'woodGradH',
    x1: '0',
    y1: '0',
    x2: isVertical ? '1' : '0',
    y2: isVertical ? '0' : '1',
  });
  grad.append(
    svgEl('stop', { offset: '0%', 'stop-color': 'var(--wood-top)' }),
    svgEl('stop', { offset: '100%', 'stop-color': 'var(--wood-bottom)' })
  );
  defs.append(grad);

  // Subtle drop shadow for SVG fretboard labels
  const filter = svgEl('filter', {
    id: 'svgTextShadow',
    x: '-25%',
    y: '-25%',
    width: '150%',
    height: '150%',
  });
  filter.append(
    svgEl('feDropShadow', {
      dx: '0',
      dy: '1',
      stdDeviation: '1',
      'flood-color': '#050814',
      'flood-opacity': '0.82',
    })
  );
  defs.append(filter);

  svg.append(defs);
}

function renderFretboard() {
  const range = getActiveFretRange();
  if (range.vertical) {
    renderVerticalFretboard(range.minFret, range.maxFret);
  } else {
    renderHorizontalFretboard(range.minFret, range.maxFret);
  }
  fitFretboardSvg();
}

function renderVerticalFretboard(minFret, maxFret) {
  const svg = el.fretboardSvg;
  svg.innerHTML = '';

  const tuning = TUNINGS[settings.tuning];
  const totalStrings = tuning.midis.length;
  const frets = [];
  for (let f = minFret; f <= maxFret; f++) frets.push(f);

  const LEFT_GUTTER = 44;
  const RIGHT_PAD = 12;
  const TOP_GUTTER = 26;
  const BOTTOM_PAD = 12;
  const STRING_GAP = 54;
  const FRET_H = 66;

  const neckW = totalStrings * STRING_GAP;
  const neckH = frets.length * FRET_H;
  const totalW = LEFT_GUTTER + neckW + RIGHT_PAD;
  const totalH = TOP_GUTTER + neckH + BOTTOM_PAD;
  const boardLeft = LEFT_GUTTER;
  const boardTop = TOP_GUTTER;

  lastViewBox = { w: totalW, h: totalH };
  svg.setAttribute('viewBox', `0 0 ${totalW} ${totalH}`);
  svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
  appendSvgDefs(svg, true);

  const stringCol = (s) => (settings.leftHanded ? totalStrings - 1 - s : s);
  const stringX = (s) => boardLeft + (stringCol(s) + 0.5) * STRING_GAP;
  const fretRow = (fret) => {
    const row = fret - minFret;
    const y = boardTop + row * FRET_H;
    return { y, cy: y + FRET_H / 2, bottom: y + FRET_H };
  };

  // Wood neck (excludes open-string row 0)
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
        stroke: '#160d0b',
        'stroke-width': 1.5,
      })
    );
  }

  // Fret inlays (3rd & 5th)
  for (const fret of frets) {
    if (fret === 0) continue;
    const { cy } = fretRow(fret);
    if (SINGLE_INLAYS.has(fret)) {
      svg.append(svgEl('circle', { cx: boardLeft + neckW / 2, cy, r: 8, fill: 'var(--inlay-color)' }));
    }
  }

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

  // Nut & fret wires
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
          'stroke-width': 2.4,
        })
      );
    }
  }

  // Vertical strings & string labels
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
        opacity: isActive ? 0.9 : 0.22,
      })
    );

    svg.append(
      svgEl(
        'text',
        {
          x,
          y: TOP_GUTTER - 8,
          'text-anchor': 'middle',
          fill: isActive ? 'var(--accent)' : 'var(--text-muted)',
          opacity: isActive ? 1 : 0.4,
          'font-size': '15',
          'font-weight': '800',
          filter: 'url(#svgTextShadow)',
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
          x: LEFT_GUTTER - 9,
          y: cy + 5,
          'text-anchor': 'end',
          fill: isAccentFret ? 'var(--secondary)' : 'var(--text-muted)',
          'font-size': fret === 0 ? '12' : '14',
          'font-weight': isAccentFret ? '800' : '600',
          filter: 'url(#svgTextShadow)',
        },
        fret === 0 ? 'Open' : String(fret)
      )
    );
  }

  // Tap targets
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

  // Interval shape connector line
  if (
    activeConnector &&
    activeConnector.from.fret >= minFret &&
    activeConnector.from.fret <= maxFret &&
    activeConnector.to.fret >= minFret &&
    activeConnector.to.fret <= maxFret
  ) {
    svg.append(
      svgEl('line', {
        x1: stringX(activeConnector.from.stringIndex),
        y1: fretRow(activeConnector.from.fret).cy,
        x2: stringX(activeConnector.to.stringIndex),
        y2: fretRow(activeConnector.to.fret).cy,
        stroke: activeConnector.color || '#CC7044',
        'stroke-width': 4,
        'stroke-dasharray': '7 5',
        'stroke-linecap': 'round',
        opacity: 0.9,
        style: 'pointer-events: none;',
      })
    );
  }

  // Note / interval markers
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

  // Sleek horizontal aspect ratio (~4.06:1) so all 6 strings fit comfortably in phone landscape
  const FRET_W = 58;
  const GUTTER_W = 34;
  const END_PAD = 12;
  const TOP_PAD = 15;
  const BOTTOM_PAD = 23;
  const STRING_GAP = 32;

  const neckH = (totalStrings - 1) * STRING_GAP;
  const neckW = frets.length * FRET_W;
  const totalW = GUTTER_W + neckW + END_PAD;
  const totalH = TOP_PAD + neckH + BOTTOM_PAD;

  const boardLeft = settings.leftHanded ? END_PAD : GUTTER_W;
  const boardTop = TOP_PAD - 11;
  const boardH = neckH + 22;

  lastViewBox = { w: totalW, h: totalH };
  svg.setAttribute('viewBox', `0 0 ${totalW} ${totalH}`);
  svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
  appendSvgDefs(svg, false);

  const fretSlot = (fret) => {
    const idx = fret - minFret;
    const col = settings.leftHanded ? frets.length - 1 - idx : idx;
    const x = boardLeft + col * FRET_W;
    return { x, cx: x + FRET_W / 2, right: x + FRET_W };
  };

  const stringY = (s) => TOP_PAD + (totalStrings - 1 - s) * STRING_GAP;

  // Wood neck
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
        stroke: '#160d0b',
        'stroke-width': 1.5,
      })
    );
  }

  // Fret inlays
  for (const fret of frets) {
    if (fret === 0) continue;
    const { cx } = fretSlot(fret);
    if (SINGLE_INLAYS.has(fret)) {
      svg.append(svgEl('circle', { cx, cy: TOP_PAD + neckH / 2, r: 5.5, fill: 'var(--inlay-color)' }));
    } else if (DOUBLE_INLAYS.has(fret)) {
      svg.append(svgEl('circle', { cx, cy: TOP_PAD + neckH * 0.25, r: 5, fill: 'var(--inlay-color)' }));
      svg.append(svgEl('circle', { cx, cy: TOP_PAD + neckH * 0.75, r: 5, fill: 'var(--inlay-color)' }));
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
          'stroke-width': 2.2,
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

  // Strings & edge string labels
  const activeSet = new Set(settings.activeStrings);
  const labelX = settings.leftHanded ? boardLeft + neckW + 17 : GUTTER_W - 17;

  for (let s = 0; s < totalStrings; s++) {
    const y = stringY(s);
    const isActive = activeSet.has(s);
    const thickness = 1.3 + ((totalStrings - 1 - s) / Math.max(1, totalStrings - 1)) * 2.1;
    const info = getStringInfo(tuning.midis, s, settings.accidentalMode);

    svg.append(
      svgEl('line', {
        x1: boardLeft,
        y1: y,
        x2: boardLeft + neckW,
        y2: y,
        stroke: 'var(--string-color)',
        'stroke-width': thickness.toFixed(2),
        opacity: isActive ? 0.9 : 0.22,
      })
    );

    svg.append(
      svgEl(
        'text',
        {
          x: labelX,
          y: y + 4.5,
          'text-anchor': 'middle',
          fill: isActive ? 'var(--accent)' : 'var(--text-muted)',
          opacity: isActive ? 1 : 0.4,
          'font-size': '13',
          'font-weight': '800',
          filter: 'url(#svgTextShadow)',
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
          y: TOP_PAD + neckH + 19,
          'text-anchor': 'middle',
          fill: isMarkerFret ? 'var(--secondary)' : 'var(--text-muted)',
          'font-size': '11.5',
          'font-weight': isMarkerFret ? '800' : '600',
          filter: 'url(#svgTextShadow)',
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

  // Interval shape connector line
  if (
    activeConnector &&
    activeConnector.from.fret >= minFret &&
    activeConnector.from.fret <= maxFret &&
    activeConnector.to.fret >= minFret &&
    activeConnector.to.fret <= maxFret
  ) {
    svg.append(
      svgEl('line', {
        x1: fretSlot(activeConnector.from.fret).cx,
        y1: stringY(activeConnector.from.stringIndex),
        x2: fretSlot(activeConnector.to.fret).cx,
        y2: stringY(activeConnector.to.stringIndex),
        stroke: activeConnector.color || '#CC7044',
        'stroke-width': 3.5,
        'stroke-dasharray': '6 4',
        'stroke-linecap': 'round',
        opacity: 0.92,
        style: 'pointer-events: none;',
      })
    );
  }

  // Markers
  for (const marker of activeMarkers) {
    if (marker.fret < minFret || marker.fret > maxFret) continue;
    const { cx } = fretSlot(marker.fret);
    const cy = stringY(marker.stringIndex);
    appendMarkerCircle(svg, cx, cy, 13.5, marker);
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
      stroke: marker.stroke || '#0c1322',
      'stroke-width': 2.4,
    })
  );

  const label = String(marker.label);
  const fontSize = label.length > 3 ? (radius > 15 ? 10.5 : 8.5) : (radius > 15 ? 14.5 : 11.5);
  g.append(
    svgEl(
      'text',
      {
        x: cx,
        y: cy + fontSize * 0.35,
        'text-anchor': 'middle',
        fill: marker.textColor || '#0c1322',
        'font-size': String(fontSize),
        'font-weight': '900',
      },
      label
    )
  );
  svg.append(g);
}

// =========================================================
// QUIZ ENGINE (NOTES + INTERVALS)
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
  container.classList.remove('natural-only', 'chromatic', 'intervals-grid');

  if (settings.mode === 'find' || settings.mode === 'intervalFind') {
    container.classList.add('hidden');
    el.finderHint.classList.remove('hidden');
    el.finderHint.textContent = settings.mode === 'intervalFind'
      ? 'Gold R = Root. Tap any active fret that forms the target interval.'
      : 'Tap the matching fret on the fretboard above.';
    requestAnimationFrame(fitFretboardSvg);
    return;
  }

  container.classList.remove('hidden');
  el.finderHint.classList.add('hidden');

  if (settings.mode === 'identify') {
    const isNatural = settings.accidentalMode === 'natural';
    container.classList.add(isNatural ? 'natural-only' : 'chromatic');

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
  } else if (settings.mode === 'intervalIdentify') {
    container.classList.add('intervals-grid');
    const choices = getIntervalChoices(settings.activeIntervals);
    const portraitCols = choices.length <= 6 ? choices.length : Math.ceil(choices.length / 2);
    container.style.setProperty('--interval-cols-portrait', String(portraitCols));
    container.style.setProperty('--interval-cols-wide', String(choices.length));

    const perfectSet = new Set([5, 7, 12]);
    for (const item of choices) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `note-btn interval-key${perfectSet.has(item.semitones) ? ' perfect-key' : ''}`;
      btn.dataset.semitones = String(item.semitones);
      btn.title = item.name;
      btn.textContent = item.short;
      btn.addEventListener('click', () => handleIntervalGuess(item.semitones, btn));
      container.append(btn);
    }
  }

  requestAnimationFrame(fitFretboardSvg);
}

function pickNextQuestion() {
  clearAutoAdvance();
  synth.stopPending();
  isLocked = false;
  questionFailedOnce = false;
  activeMarkers = [];
  activeConnector = null;
  setFeedback('');

  el.answerKeypad.querySelectorAll('.note-btn').forEach((b) => {
    b.classList.remove('correct', 'wrong');
  });

  const activeRange = getActiveFretRange();
  const rangedSettings = {
    ...settings,
    minFret: activeRange.minFret,
    maxFret: activeRange.maxFret,
  };

  if (settings.mode === 'identify' || settings.mode === 'find') {
    pickNoteQuestion(rangedSettings);
  } else {
    pickIntervalQuestion(rangedSettings);
  }
}

function pickNoteQuestion(rangedSettings) {
  const pool = buildQuestionPool(rangedSettings);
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
        currentQuestion.type === 'identify' &&
        candidate.stringIndex === currentQuestion.stringIndex &&
        candidate.fret === currentQuestion.fret;
      const sameFind =
        settings.mode === 'find' &&
        currentQuestion.type === 'find' &&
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
        color: '#D8EEEE',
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

function pickIntervalQuestion(rangedSettings) {
  const poolMap = buildIntervalQuestionMap(rangedSettings);
  const availableSemitones = [...poolMap.keys()];

  if (availableSemitones.length === 0) {
    currentQuestion = null;
    el.promptTarget.textContent = 'No playable intervals in current range';
    setFeedback('Enable more strings, frets, or intervals in ⚙️ Settings');
    renderFretboard();
    return;
  }

  // Pick interval uniformly first, then a random playable voicing for that interval
  let chosenSemitones = availableSemitones[Math.floor(Math.random() * availableSemitones.length)];
  if (availableSemitones.length > 1 && currentQuestion?.semitones === chosenSemitones) {
    const others = availableSemitones.filter((s) => s !== currentQuestion.semitones);
    chosenSemitones = others[Math.floor(Math.random() * others.length)];
  }

  const pairs = poolMap.get(chosenSemitones);
  let pair = pairs[Math.floor(Math.random() * pairs.length)];
  if (pairs.length > 1 && currentQuestion?.root) {
    for (let tries = 0; tries < 8; tries++) {
      const sameRoot =
        pair.root.stringIndex === currentQuestion.root.stringIndex &&
        pair.root.fret === currentQuestion.root.fret;
      if (!sameRoot) break;
      pair = pairs[Math.floor(Math.random() * pairs.length)];
    }
  }

  const intervalDef = getIntervalBySemitones(pair.semitones);
  const dirWord = pair.direction === 'asc' ? 'above' : 'below';
  const dirTag = pair.direction === 'asc' ? 'Ascending' : 'Descending';

  if (settings.mode === 'intervalIdentify') {
    currentQuestion = {
      type: 'intervalIdentify',
      root: pair.root,
      target: pair.target,
      semitones: pair.semitones,
      signedSemitones: pair.signedSemitones,
      direction: pair.direction,
    };

    el.promptTarget.textContent = `Identify Interval · ${dirTag} (R → ?)`;
    activeConnector = {
      from: pair.root,
      to: pair.target,
      color: '#CC7044',
    };
    activeMarkers = [
      {
        stringIndex: pair.root.stringIndex,
        fret: pair.root.fret,
        color: '#EAAA67',
        label: 'R',
      },
      {
        stringIndex: pair.target.stringIndex,
        fret: pair.target.fret,
        color: '#D8EEEE',
        label: '?',
      },
    ];

    renderFretboard();
    if (settings.soundEnabled) {
      synth.playInterval(pair.root.midi, pair.target.midi, 360);
    }
  } else {
    currentQuestion = {
      type: 'intervalFind',
      root: pair.root,
      sampleTarget: pair.target,
      semitones: pair.semitones,
      signedSemitones: pair.signedSemitones,
      direction: pair.direction,
      expectedMidi: pair.root.midi + pair.signedSemitones,
    };

    const rootNote = formatMidiNote(pair.root.midi, settings.accidentalMode);
    el.promptTarget.textContent = `Find ${intervalDef.short} (${intervalDef.name}) ${dirWord} R (${rootNote})`;
    activeMarkers = [
      {
        stringIndex: pair.root.stringIndex,
        fret: pair.root.fret,
        color: '#EAAA67',
        label: 'R',
      },
    ];

    renderFretboard();
    if (settings.soundEnabled) {
      synth.playMidi(pair.root.midi);
    }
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
    recordOutcome(true);

    activeMarkers = [
      {
        stringIndex: currentQuestion.stringIndex,
        fret: currentQuestion.fret,
        color: '#34d399',
        label: noteName,
      },
    ];
    renderFretboard();
    setFeedback(`Correct! ${noteName}`, 'is-correct');

    if (settings.soundEnabled) synth.playMidi(currentQuestion.midi);
    scheduleAutoAdvance();
  } else {
    questionFailedOnce = true;
    buttonEl.classList.add('wrong');
    setFeedback(`Not ${formatPitchClass(guessedPc, settings.accidentalMode)} — try again`, 'is-wrong');
  }
}

function handleIntervalGuess(guessedSemitones, buttonEl) {
  if (!currentQuestion || currentQuestion.type !== 'intervalIdentify' || isLocked) return;

  synth.ensureContext();
  const targetDef = getIntervalBySemitones(currentQuestion.semitones);
  const guessedDef = getIntervalBySemitones(guessedSemitones);

  if (guessedSemitones === currentQuestion.semitones) {
    isLocked = true;
    buttonEl.classList.add('correct');
    recordOutcome(true);

    const rootName = formatPitchClass(currentQuestion.root.pitchClass, settings.accidentalMode);
    const targetName = formatPitchClass(currentQuestion.target.pitchClass, settings.accidentalMode);

    activeConnector = {
      from: currentQuestion.root,
      to: currentQuestion.target,
      color: '#34d399',
    };
    activeMarkers = [
      {
        stringIndex: currentQuestion.root.stringIndex,
        fret: currentQuestion.root.fret,
        color: '#EAAA67',
        label: rootName,
      },
      {
        stringIndex: currentQuestion.target.stringIndex,
        fret: currentQuestion.target.fret,
        color: '#34d399',
        label: targetDef.short,
      },
    ];
    renderFretboard();
    setFeedback(`Correct! ${targetDef.name} (${rootName} → ${targetName})`, 'is-correct');

    if (settings.soundEnabled) {
      synth.playInterval(currentQuestion.root.midi, currentQuestion.target.midi, 180);
    }
    scheduleAutoAdvance();
  } else {
    questionFailedOnce = true;
    buttonEl.classList.add('wrong');
    setFeedback(`Not ${guessedDef.name} — try again`, 'is-wrong');
  }
}

function handleFretClick(stringIndex, fret) {
  const tuning = TUNINGS[settings.tuning];
  const tappedMidi = tuning.midis[stringIndex] + fret;

  if (settings.soundEnabled) {
    synth.playMidi(tappedMidi);
  }

  if (!currentQuestion || isLocked) return;

  if (currentQuestion.type === 'find') {
    handleNoteFinderTap(stringIndex, fret, tappedMidi, tuning);
  } else if (currentQuestion.type === 'intervalFind') {
    handleIntervalFinderTap(stringIndex, fret, tappedMidi);
  }
}

function handleNoteFinderTap(stringIndex, fret, tappedMidi, tuning) {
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
    recordOutcome(true);

    activeMarkers = [
      {
        stringIndex,
        fret,
        color: '#34d399',
        label: tappedName,
      },
    ];
    renderFretboard();
    setFeedback(`Nice! ${targetName} (fret ${fret})`, 'is-correct');
    scheduleAutoAdvance();
  } else {
    questionFailedOnce = true;
    activeMarkers = [
      {
        stringIndex,
        fret,
        color: '#e05a47',
        textColor: '#ffffff',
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

function handleIntervalFinderTap(stringIndex, fret, tappedMidi) {
  const activeSet = new Set(settings.activeStrings);
  const root = currentQuestion.root;
  const targetDef = getIntervalBySemitones(currentQuestion.semitones);
  const dirWord = currentQuestion.direction === 'asc' ? 'above' : 'below';

  if (!activeSet.has(stringIndex)) {
    setFeedback('That string is disabled in Settings', 'is-wrong');
    return;
  }

  if (tappedMidi === currentQuestion.expectedMidi) {
    isLocked = true;
    recordOutcome(true);

    const rootName = formatPitchClass(root.pitchClass, settings.accidentalMode);
    const targetName = formatPitchClass(midiToPitchClass(tappedMidi), settings.accidentalMode);

    activeConnector = {
      from: root,
      to: { stringIndex, fret },
      color: '#34d399',
    };
    activeMarkers = [
      {
        stringIndex: root.stringIndex,
        fret: root.fret,
        color: '#EAAA67',
        label: rootName,
      },
      {
        stringIndex,
        fret,
        color: '#34d399',
        label: targetDef.short,
      },
    ];
    renderFretboard();
    setFeedback(`Nice! ${targetDef.name} (${rootName} → ${targetName})`, 'is-correct');
    scheduleAutoAdvance();
    return;
  }

  questionFailedOnce = true;
  const delta = tappedMidi - root.midi;
  const absDelta = Math.abs(delta);
  const tappedInterval = getIntervalBySemitones(absDelta);
  const tappedLabel = delta === 0
    ? 'R'
    : tappedInterval
      ? tappedInterval.short
      : `${delta > 0 ? '+' : ''}${delta}`;

  activeConnector = {
    from: root,
    to: { stringIndex, fret },
    color: '#e05a47',
  };
  activeMarkers = [
    {
      stringIndex: root.stringIndex,
      fret: root.fret,
      color: '#EAAA67',
      label: 'R',
    },
    {
      stringIndex,
      fret,
      color: '#e05a47',
      textColor: '#ffffff',
      label: tappedLabel,
    },
  ];
  renderFretboard();

  if (delta === 0) {
    setFeedback(`That's the Root (unison) — find ${targetDef.short} ${dirWord} R`, 'is-wrong');
  } else if ((currentQuestion.direction === 'asc' && delta < 0) || (currentQuestion.direction === 'desc' && delta > 0)) {
    const wrongDir = delta > 0 ? 'above' : 'below';
    setFeedback(
      `That's ${tappedInterval ? tappedInterval.short : `${absDelta} st`} ${wrongDir} R — go ${dirWord} R`,
      'is-wrong'
    );
  } else if (tappedInterval) {
    setFeedback(`Tapped ${tappedInterval.short} (${tappedInterval.name}) — find ${targetDef.short}`, 'is-wrong');
  } else {
    setFeedback(`Too far (${absDelta} semitones) — find ${targetDef.short} (${currentQuestion.semitones} st)`, 'is-wrong');
  }
}

function recordOutcome(solved) {
  if (!solved) return;
  stats.total += 1;
  if (!questionFailedOnce) {
    stats.correct += 1;
    stats.streak += 1;
  } else {
    stats.streak = 0;
  }
  updateStatsUI();
}

function scheduleAutoAdvance() {
  if (settings.autoAdvance) {
    autoAdvanceTimer = setTimeout(pickNextQuestion, settings.autoAdvanceMs);
  }
}

// =========================================================
// ORIENTATION & RESIZE HANDLER
// =========================================================
function handleOrientationOrResize() {
  syncViewportHeight();
  const nowVertical = isVerticalLayout();

  if (nowVertical !== lastWasVertical) {
    lastWasVertical = nowVertical;
    updateMenuEnvBadge();

    if (!el.settingsDrawer.classList.contains('hidden')) {
      populateRangeSettingsUI();
    }

    if (currentView === 'drill') {
      const { minFret, maxFret } = getActiveFretRange();
      const questionFrets = [];
      if (currentQuestion?.type === 'identify') questionFrets.push(currentQuestion.fret);
      else if (currentQuestion?.type === 'find') questionFrets.push(currentQuestion.sampleFret);
      else if (currentQuestion?.type === 'intervalIdentify') {
        questionFrets.push(currentQuestion.root.fret, currentQuestion.target.fret);
      } else if (currentQuestion?.type === 'intervalFind') {
        questionFrets.push(currentQuestion.root.fret, currentQuestion.sampleTarget.fret);
      }

      const outOfRange =
        questionFrets.length === 0 ||
        questionFrets.some((f) => f < minFret || f > maxFret);

      if (outOfRange) {
        pickNextQuestion();
      } else {
        renderFretboard();
      }
    }
  }

  requestAnimationFrame(fitFretboardSvg);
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

function renderIntervalSettingsUI() {
  el.intervalPresetChips.innerHTML = '';
  for (const preset of INTERVAL_PRESETS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'chip-btn';
    btn.textContent = preset.label;
    btn.addEventListener('click', () => {
      settings.activeIntervals = [...preset.semitones];
      applySettingsChange();
      renderIntervalTogglePills();
    });
    el.intervalPresetChips.append(btn);
  }
  renderIntervalTogglePills();
}

function renderIntervalTogglePills() {
  const activeSet = new Set(settings.activeIntervals);
  el.settingIntervals.innerHTML = '';

  for (const item of INTERVALS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `interval-pill${activeSet.has(item.semitones) ? ' active' : ''}`;
    btn.textContent = item.short;
    btn.title = item.name;
    btn.addEventListener('click', () => {
      const next = new Set(settings.activeIntervals);
      if (next.has(item.semitones)) {
        if (next.size === 1) return; // Always keep at least 1 active interval
        next.delete(item.semitones);
      } else {
        next.add(item.semitones);
      }
      settings.activeIntervals = [...next].sort((a, b) => a - b);
      applySettingsChange();
      renderIntervalTogglePills();
    });
    el.settingIntervals.append(btn);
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
  el.settingIntervalDirection.value = settings.intervalDirection;
  el.settingSpecifyString.checked = settings.specifyString;
  el.settingLeftHanded.checked = settings.leftHanded;
  el.settingSound.checked = settings.soundEnabled;
  el.settingAutoAdvance.checked = settings.autoAdvance;

  renderStringTogglePills();
  renderIntervalSettingsUI();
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
  el.startIntervalIdentifyBtn.addEventListener('click', () => startMode('intervalIdentify'));
  el.startIntervalFindBtn.addEventListener('click', () => startMode('intervalFind'));
  el.backToMenuBtn.addEventListener('click', showMenu);
  el.menuSettingsBtn.addEventListener('click', openDrawer);

  // Topbar & drill controls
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
    if (currentQuestion.type === 'identify') {
      synth.playMidi(currentQuestion.midi);
    } else if (currentQuestion.type === 'find') {
      synth.playMidi(currentQuestion.sampleMidi);
    } else if (currentQuestion.type === 'intervalIdentify') {
      synth.playInterval(currentQuestion.root.midi, currentQuestion.target.midi, 360);
    } else if (currentQuestion.type === 'intervalFind') {
      if (isLocked) {
        synth.playInterval(currentQuestion.root.midi, currentQuestion.expectedMidi, 260);
      } else {
        synth.playMidi(currentQuestion.root.midi);
      }
    }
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

  el.settingIntervalDirection.addEventListener('change', (e) => {
    settings.intervalDirection = e.target.value;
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

  // Viewport & ResizeObserver reactivity (guarantees zero landscape clipping)
  window.addEventListener('resize', handleOrientationOrResize);
  window.addEventListener('orientationchange', () => {
    setTimeout(handleOrientationOrResize, 140);
  });
  if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', handleOrientationOrResize);
  }
  if ('ResizeObserver' in window) {
    const ro = new ResizeObserver(() => fitFretboardSvg());
    ro.observe(el.fretboardFit);
  }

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

syncViewportHeight();
populateSettingsUI();
updateStatsUI();
initEvents();
showMenu();