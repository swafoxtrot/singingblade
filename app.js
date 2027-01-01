import {
  INTERVALS,
  INTERVAL_PRESETS,
  TRIAD_INVERSIONS,
  TRIAD_QUALITIES,
  TUNINGS,
  buildIntervalQuestionMap,
  buildQuestionPool,
  buildTriadQuestionPool,
  evaluateTriadSelection,
  formatMidiNote,
  formatPitchClass,
  formatStringSetLabel,
  getIntervalBySemitones,
  getIntervalChoices,
  getNoteChoices,
  getStringInfo,
  getTriadInversion,
  getTriadQuality,
  midiToFreq,
  midiToPitchClass,
} from './theory.js';

// =========================================================
// DEFAULT SETTINGS & STORAGE KEYS
// =========================================================
const SETTINGS_KEY = 'singingblade_v3_settings';
const LEGACY_SETTINGS_KEY = 'fretboard_trainer_v2_settings';
const ANALYTICS_KEY = 'singingblade_v3_analytics';

const VALID_MODES = [
  'identify',
  'find',
  'intervalIdentify',
  'intervalFind',
  'intervalPro',
  'triadTrainer',
];

const DEFAULT_SETTINGS = {
  mode: 'identify',
  tuning: 'standard',
  // Horizontal / Desktop range (strictly 0–12)
  minFret: 0,
  maxFret: 12,
  // Vertical / Phone Portrait range (strictly 0–5)
  verticalMinFret: 0,
  verticalMaxFret: 5,
  activeStrings: [0, 1, 2, 3, 4, 5],
  accidentalMode: 'natural', // Default: Natural Notes Only
  intervalDirection: 'asc',  // 'asc' | 'desc' | 'both'
  activeIntervals: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
  triadQualities: ['major', 'minor'],
  triadInversions: ['root', 'first', 'second', 'any'],
  smartDrilling: true,
  specifyString: true,
  leftHanded: false,
  soundEnabled: true,
  autoAdvance: true,
  autoAdvanceMs: 950,
};

function createEmptyAnalytics() {
  return {
    version: 3,
    frets: {},      // `${tuning}:${s}:${fret}` -> { attempts, correct, totalMs, lastSeen }
    intervals: {},  // `${semitones}` -> { attempts, correct, totalMs }
    modes: {},      // `${mode}` -> { attempts, correct }
  };
}

// =========================================================
// VIEWPORT HEIGHT SYNC & ORIENTATION DETECTION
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

  playMidi(midi, volume = 0.62) {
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

  playInterval(rootMidi, targetMidi, delayMs = 340) {
    this.stopPending();
    this.playMidi(rootMidi, 0.56);
    const id = setTimeout(() => {
      this.playMidi(targetMidi, 0.56);
    }, delayMs);
    this.pendingTimers.push(id);
  }

  playChord(midis, strumMs = 68) {
    this.stopPending();
    const sorted = [...midis].sort((a, b) => a - b);
    sorted.forEach((m, idx) => {
      const id = setTimeout(() => {
        this.playMidi(m, 0.44);
      }, idx * strumMs);
      this.pendingTimers.push(id);
    });
  }
}

// =========================================================
// APPLICATION STATE
// =========================================================
const synth = new GuitarSynth();
let settings = loadSettings();
let analytics = loadAnalytics();

let currentView = 'menu'; // 'menu' | 'drill' | 'heatmap'
let lastWasVertical = isVerticalLayout();
let stats = { correct: 0, total: 0, streak: 0 };

let currentQuestion = null;
let questionFailedOnce = false;
let analyticsLoggedForQuestion = false;
let questionStartTime = performance.now();
let isLocked = false;
let autoAdvanceTimer = null;

let activeMarkers = [];
let activeConnector = null;
let activeHighlightStrings = null; // Set<number> | null

// Interval Pro state
let proState = {
  step: 1, // 1=Root, 2=2nd Note, 3=Interval, 4=Confirm
  rootPc: null,
  targetPc: null,
  semitones: null,
  checks: null, // { root: bool, target: bool, interval: bool } after a failed confirm
};

// Triad Trainer state
let triadSelections = []; // [{ stringIndex, fret }]

// SVG viewBoxes for ResizeObserver fitting
const viewBoxes = {
  drill: { w: 800, h: 200 },
  heat: { w: 800, h: 200 },
};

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
  startIntervalProBtn: document.getElementById('startIntervalProBtn'),
  startTriadBtn: document.getElementById('startTriadBtn'),
  openHeatmapBtn: document.getElementById('openHeatmapBtn'),
  menuSettingsBtn: document.getElementById('menuSettingsBtn'),

  drillView: document.getElementById('drillView'),
  promptTarget: document.getElementById('promptTarget'),
  feedbackInline: document.getElementById('feedbackInline'),
  replaySoundBtn: document.getElementById('replaySoundBtn'),
  nextBtn: document.getElementById('nextBtn'),
  proStepper: document.getElementById('proStepper'),
  fretboardFit: document.getElementById('fretboardFit'),
  fretboardSvg: document.getElementById('fretboardSvg'),
  answerKeypad: document.getElementById('answerKeypad'),
  proConfirmBar: document.getElementById('proConfirmBar'),
  proConfirmSummary: document.getElementById('proConfirmSummary'),
  proEditBtn: document.getElementById('proEditBtn'),
  proConfirmBtn: document.getElementById('proConfirmBtn'),
  triadActionBar: document.getElementById('triadActionBar'),
  triadStatusText: document.getElementById('triadStatusText'),
  triadShowBtn: document.getElementById('triadShowBtn'),
  triadClearBtn: document.getElementById('triadClearBtn'),
  triadConfirmBtn: document.getElementById('triadConfirmBtn'),
  finderHint: document.getElementById('finderHint'),

  heatmapView: document.getElementById('heatmapView'),
  heatmapSummary: document.getElementById('heatmapSummary'),
  heatmapInspect: document.getElementById('heatmapInspect'),
  heatmapFit: document.getElementById('heatmapFit'),
  heatmapSvg: document.getElementById('heatmapSvg'),
  heatmapBackupBtn: document.getElementById('heatmapBackupBtn'),
  heatmapRestoreBtn: document.getElementById('heatmapRestoreBtn'),
  heatmapResetBtn: document.getElementById('heatmapResetBtn'),

  restoreFileInput: document.getElementById('restoreFileInput'),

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
  settingTriadQualities: document.getElementById('settingTriadQualities'),
  settingTriadInversions: document.getElementById('settingTriadInversions'),
  settingSmartDrilling: document.getElementById('settingSmartDrilling'),
  settingSpecifyString: document.getElementById('settingSpecifyString'),
  settingLeftHanded: document.getElementById('settingLeftHanded'),
  settingSound: document.getElementById('settingSound'),
  settingAutoAdvance: document.getElementById('settingAutoAdvance'),
  settingsBackupBtn: document.getElementById('settingsBackupBtn'),
  settingsRestoreBtn: document.getElementById('settingsRestoreBtn'),
  settingsResetAnalyticsBtn: document.getElementById('settingsResetAnalyticsBtn'),
};

// =========================================================
// SETTINGS & ANALYTICS PERSISTENCE
// =========================================================
function clampInt(val, min, max, fallback) {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.floor(n)));
}

function loadSettings() {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY) || localStorage.getItem(LEGACY_SETTINGS_KEY);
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

  const validQualityKeys = new Set(TRIAD_QUALITIES.map((q) => q.key));
  const cleanQualities = Array.isArray(s.triadQualities)
    ? [...new Set(s.triadQualities.filter((k) => validQualityKeys.has(k)))]
    : [];
  s.triadQualities = cleanQualities.length > 0 ? cleanQualities : [...DEFAULT_SETTINGS.triadQualities];

  const validInvKeys = new Set(TRIAD_INVERSIONS.map((inv) => inv.key));
  const cleanInvs = Array.isArray(s.triadInversions)
    ? [...new Set(s.triadInversions.filter((k) => validInvKeys.has(k)))]
    : [];
  s.triadInversions = cleanInvs.length > 0 ? cleanInvs : [...DEFAULT_SETTINGS.triadInversions];

  if (!VALID_MODES.includes(s.mode)) s.mode = 'identify';
  if (!['natural', 'both', 'sharps', 'flats'].includes(s.accidentalMode)) {
    s.accidentalMode = 'natural';
  }
  if (!['asc', 'desc', 'both'].includes(s.intervalDirection)) {
    s.intervalDirection = 'asc';
  }
  s.smartDrilling = Boolean(s.smartDrilling);
  return s;
}

function saveSettings() {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage errors
  }
}

function loadAnalytics() {
  try {
    const raw = localStorage.getItem(ANALYTICS_KEY);
    if (!raw) return createEmptyAnalytics();
    const parsed = JSON.parse(raw);
    return {
      version: 3,
      frets: parsed && typeof parsed.frets === 'object' && parsed.frets ? parsed.frets : {},
      intervals: parsed && typeof parsed.intervals === 'object' && parsed.intervals ? parsed.intervals : {},
      modes: parsed && typeof parsed.modes === 'object' && parsed.modes ? parsed.modes : {},
    };
  } catch {
    return createEmptyAnalytics();
  }
}

function saveAnalytics() {
  try {
    localStorage.setItem(ANALYTICS_KEY, JSON.stringify(analytics));
  } catch {
    // Ignore storage errors
  }
}

function fretKey(stringIndex, fret) {
  return `${settings.tuning}:${stringIndex}:${fret}`;
}

function getFretStat(stringIndex, fret) {
  return analytics.frets[fretKey(stringIndex, fret)] || null;
}

function recordAnalyticsOnce(isFirstTryCorrect, fretPositions = [], intervalSemitones = null) {
  if (analyticsLoggedForQuestion) return;
  analyticsLoggedForQuestion = true;

  const elapsedMs = Math.max(200, Math.min(15000, Math.round(performance.now() - questionStartTime)));
  const now = Date.now();

  for (const pos of fretPositions) {
    if (!pos || pos.stringIndex === undefined || pos.fret === undefined) continue;
    const key = fretKey(pos.stringIndex, pos.fret);
    const rec = analytics.frets[key] || { attempts: 0, correct: 0, totalMs: 0, lastSeen: 0 };
    rec.attempts += 1;
    if (isFirstTryCorrect) rec.correct += 1;
    rec.totalMs += elapsedMs;
    rec.lastSeen = now;
    analytics.frets[key] = rec;
  }

  if (intervalSemitones !== null && intervalSemitones !== undefined) {
    const iKey = String(intervalSemitones);
    const irec = analytics.intervals[iKey] || { attempts: 0, correct: 0, totalMs: 0 };
    irec.attempts += 1;
    if (isFirstTryCorrect) irec.correct += 1;
    irec.totalMs += elapsedMs;
    analytics.intervals[iKey] = irec;
  }

  const mKey = settings.mode;
  const mrec = analytics.modes[mKey] || { attempts: 0, correct: 0 };
  mrec.attempts += 1;
  if (isFirstTryCorrect) mrec.correct += 1;
  analytics.modes[mKey] = mrec;

  saveAnalytics();
}

function getFretWeaknessWeight(stringIndex, fret) {
  const rec = getFretStat(stringIndex, fret);
  if (!rec || rec.attempts === 0) return 2.0; // Encourage exploring unseen frets
  const acc = rec.correct / rec.attempts;
  const avgMs = rec.totalMs / rec.attempts;
  const errorWeight = (1 - acc) * 4.2;
  const speedWeight = Math.min(2.0, Math.max(0, (avgMs - 1200) / 2400));
  return 0.35 + errorWeight + speedWeight;
}

function getIntervalWeaknessWeight(semitones) {
  const rec = analytics.intervals[String(semitones)];
  if (!rec || rec.attempts === 0) return 2.0;
  const acc = rec.correct / rec.attempts;
  const avgMs = rec.totalMs / rec.attempts;
  return 0.4 + (1 - acc) * 4.0 + Math.min(1.8, Math.max(0, (avgMs - 1500) / 2600));
}

function pickWeightedItem(items, weightFn) {
  if (items.length === 0) return null;
  if (!settings.smartDrilling || items.length === 1) {
    return items[Math.floor(Math.random() * items.length)];
  }
  let total = 0;
  const weights = items.map((item) => {
    const w = Math.max(0.05, Number(weightFn(item)) || 1);
    total += w;
    return w;
  });
  let r = Math.random() * total;
  for (let i = 0; i < items.length; i++) {
    r -= weights[i];
    if (r <= 0) return items[i];
  }
  return items[items.length - 1];
}

// =========================================================
// BACKUP & RESTORE JSON
// =========================================================
function exportBackupJson() {
  const payload = {
    app: 'SingingBlade',
    exportedAt: new Date().toISOString(),
    settings,
    analytics,
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const dateStamp = new Date().toISOString().slice(0, 10);
  a.href = url;
  a.download = `singingblade-backup-${dateStamp}.json`;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);

  if (currentView === 'heatmap') {
    el.heatmapInspect.textContent = 'Backup downloaded (singingblade-backup JSON).';
  }
}

function triggerRestoreJson() {
  el.restoreFileInput.value = '';
  el.restoreFileInput.click();
}

function handleRestoreFile(e) {
  const file = e.target.files?.[0];
  if (!file) return;

  const reader = new FileReader();
  reader.onload = () => {
    try {
      const parsed = JSON.parse(String(reader.result || '{}'));
      if (parsed.settings && typeof parsed.settings === 'object') {
        settings = sanitizeSettings({ ...DEFAULT_SETTINGS, ...parsed.settings });
        saveSettings();
      }
      if (parsed.analytics && typeof parsed.analytics === 'object') {
        analytics = {
          version: 3,
          frets: parsed.analytics.frets || {},
          intervals: parsed.analytics.intervals || {},
          modes: parsed.analytics.modes || {},
        };
        saveAnalytics();
      }
      populateSettingsUI();
      updateMenuEnvBadge();
      if (currentView === 'heatmap') {
        renderHeatmapView();
        el.heatmapInspect.textContent = 'Backup restored successfully!';
      } else if (currentView === 'drill') {
        renderAnswerKeypad();
        pickNextQuestion();
      }
    } catch {
      alert('Could not restore backup — please choose a valid SingingBlade JSON file.');
    }
  };
  reader.readAsText(file);
}

function clearAnalyticsHistory() {
  const ok = window.confirm('Clear all saved fretboard heatmap & analytics history?');
  if (!ok) return;
  analytics = createEmptyAnalytics();
  saveAnalytics();
  if (currentView === 'heatmap') {
    renderHeatmapView();
    el.heatmapInspect.textContent = 'Analytics history cleared.';
  }
}

// =========================================================
// TOP-LEVEL NAVIGATION (MENU <-> DRILL <-> HEATMAP)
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
  const smartTag = settings.smartDrilling ? ' · Smart Drill' : '';
  el.menuEnvBadge.textContent = `${orientLabel} · Frets ${minFret}–${maxFret} · ${accLabels[settings.accidentalMode]}${smartTag}`;
}

function showMenu() {
  clearAutoAdvance();
  synth.stopPending();
  currentView = 'menu';

  el.menuView.classList.remove('hidden');
  el.drillView.classList.add('hidden');
  el.heatmapView.classList.add('hidden');
  el.backToMenuBtn.classList.add('hidden');
  el.topbarStats.classList.add('hidden');
  el.topbarBrand.classList.remove('hidden');
  el.topbarTitle.textContent = 'SingingBlade';
  updateMenuEnvBadge();
}

function startMode(mode) {
  synth.ensureContext();
  settings.mode = mode;
  saveSettings();
  currentView = 'drill';

  el.menuView.classList.add('hidden');
  el.heatmapView.classList.add('hidden');
  el.drillView.classList.remove('hidden');
  el.backToMenuBtn.classList.remove('hidden');
  el.topbarStats.classList.remove('hidden');
  el.topbarBrand.classList.add('hidden');

  pickNextQuestion();
  requestAnimationFrame(() => fitSvgToBox(el.fretboardSvg, el.fretboardFit, viewBoxes.drill));
}

function showHeatmap() {
  clearAutoAdvance();
  synth.stopPending();
  currentView = 'heatmap';

  el.menuView.classList.add('hidden');
  el.drillView.classList.add('hidden');
  el.heatmapView.classList.remove('hidden');
  el.backToMenuBtn.classList.remove('hidden');
  el.topbarStats.classList.add('hidden');
  el.topbarBrand.classList.add('hidden');

  renderHeatmapView();
  requestAnimationFrame(() => fitSvgToBox(el.heatmapSvg, el.heatmapFit, viewBoxes.heat));
}

// =========================================================
// PIXEL-EXACT SVG FITTING (Zero Landscape Clipping)
// =========================================================
function fitSvgToBox(svgNode, boxNode, vb) {
  const rect = boxNode.getBoundingClientRect();
  if (rect.width < 12 || rect.height < 12) return;

  const scale = Math.min(rect.width / vb.w, rect.height / vb.h);
  const drawW = Math.max(1, Math.floor(vb.w * scale));
  const drawH = Math.max(1, Math.floor(vb.h * scale));

  svgNode.style.width = `${drawW}px`;
  svgNode.style.height = `${drawH}px`;
}

// =========================================================
// SHARED AUTO-SCALED SVG FRETBOARD RENDERER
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

function appendSvgDefs(svg, idPrefix, isVertical) {
  const defs = svgEl('defs');
  const gradId = `${idPrefix}-woodGrad`;
  const filterId = `${idPrefix}-textShadow`;

  const grad = svgEl('linearGradient', {
    id: gradId,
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

  const filter = svgEl('filter', {
    id: filterId,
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
  return { gradId, filterId };
}

function drawFretboardSvg(svg, options) {
  const {
    idPrefix,
    minFret,
    maxFret,
    vertical,
    markers = [],
    connector = null,
    highlightStrings = null,
    onFretClick = null,
    viewBoxTarget = null,
  } = options;

  svg.innerHTML = '';
  const tuning = TUNINGS[settings.tuning];
  const totalStrings = tuning.midis.length;
  const frets = [];
  for (let f = minFret; f <= maxFret; f++) frets.push(f);

  const { gradId, filterId } = appendSvgDefs(svg, idPrefix, vertical);
  const activeSet = highlightStrings || new Set(settings.activeStrings);
  const isCustomHighlight = Boolean(highlightStrings);

  if (vertical) {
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

    if (viewBoxTarget) {
      viewBoxTarget.w = totalW;
      viewBoxTarget.h = totalH;
    }
    svg.setAttribute('viewBox', `0 0 ${totalW} ${totalH}`);
    svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');

    const stringCol = (s) => (settings.leftHanded ? totalStrings - 1 - s : s);
    const stringX = (s) => boardLeft + (stringCol(s) + 0.5) * STRING_GAP;
    const fretRow = (fret) => {
      const row = fret - minFret;
      const y = boardTop + row * FRET_H;
      return { y, cy: y + FRET_H / 2, bottom: y + FRET_H };
    };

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
          fill: `url(#${gradId})`,
          stroke: '#160d0b',
          'stroke-width': 1.5,
        })
      );
    }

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
          stroke: isCustomHighlight && isActive ? 'var(--secondary)' : 'var(--string-color)',
          'stroke-width': thickness.toFixed(2),
          opacity: isActive ? 0.92 : 0.24,
        })
      );

      svg.append(
        svgEl(
          'text',
          {
            x,
            y: TOP_GUTTER - 8,
            'text-anchor': 'middle',
            fill: isCustomHighlight && isActive ? 'var(--secondary)' : isActive ? 'var(--accent)' : 'var(--text-muted)',
            opacity: isActive ? 1 : 0.38,
            'font-size': '15',
            'font-weight': '800',
            filter: `url(#${filterId})`,
          },
          info.shortLabel
        )
      );
    }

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
            filter: `url(#${filterId})`,
          },
          fret === 0 ? 'Open' : String(fret)
        )
      );
    }

    if (onFretClick) {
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
          hit.addEventListener('click', () => onFretClick(s, fret));
          svg.append(hit);
        }
      }
    }

    if (
      connector &&
      connector.from.fret >= minFret &&
      connector.from.fret <= maxFret &&
      connector.to.fret >= minFret &&
      connector.to.fret <= maxFret
    ) {
      svg.append(
        svgEl('line', {
          x1: stringX(connector.from.stringIndex),
          y1: fretRow(connector.from.fret).cy,
          x2: stringX(connector.to.stringIndex),
          y2: fretRow(connector.to.fret).cy,
          stroke: connector.color || '#CC7044',
          'stroke-width': 4,
          'stroke-dasharray': '7 5',
          'stroke-linecap': 'round',
          opacity: 0.9,
          style: 'pointer-events: none;',
        })
      );
    }

    for (const marker of markers) {
      if (marker.fret < minFret || marker.fret > maxFret) continue;
      const cx = stringX(marker.stringIndex);
      const { cy } = fretRow(marker.fret);
      appendMarkerCircle(svg, cx, cy, 19 * (marker.radiusScale || 1), marker);
    }
  } else {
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

    if (viewBoxTarget) {
      viewBoxTarget.w = totalW;
      viewBoxTarget.h = totalH;
    }
    svg.setAttribute('viewBox', `0 0 ${totalW} ${totalH}`);
    svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');

    const fretSlot = (fret) => {
      const idx = fret - minFret;
      const col = settings.leftHanded ? frets.length - 1 - idx : idx;
      const x = boardLeft + col * FRET_W;
      return { x, cx: x + FRET_W / 2, right: x + FRET_W };
    };

    const stringY = (s) => TOP_PAD + (totalStrings - 1 - s) * STRING_GAP;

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
          fill: `url(#${gradId})`,
          stroke: '#160d0b',
          'stroke-width': 1.5,
        })
      );
    }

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
          stroke: isCustomHighlight && isActive ? 'var(--secondary)' : 'var(--string-color)',
          'stroke-width': thickness.toFixed(2),
          opacity: isActive ? 0.92 : 0.24,
        })
      );

      svg.append(
        svgEl(
          'text',
          {
            x: labelX,
            y: y + 4.5,
            'text-anchor': 'middle',
            fill: isCustomHighlight && isActive ? 'var(--secondary)' : isActive ? 'var(--accent)' : 'var(--text-muted)',
            opacity: isActive ? 1 : 0.38,
            'font-size': '13',
            'font-weight': '800',
            filter: `url(#${filterId})`,
          },
          info.shortLabel
        )
      );
    }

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
            filter: `url(#${filterId})`,
          },
          fret === 0 ? 'Open' : String(fret)
        )
      );
    }

    if (onFretClick) {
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
          hit.addEventListener('click', () => onFretClick(s, fret));
          svg.append(hit);
        }
      }
    }

    if (
      connector &&
      connector.from.fret >= minFret &&
      connector.from.fret <= maxFret &&
      connector.to.fret >= minFret &&
      connector.to.fret <= maxFret
    ) {
      svg.append(
        svgEl('line', {
          x1: fretSlot(connector.from.fret).cx,
          y1: stringY(connector.from.stringIndex),
          x2: fretSlot(connector.to.fret).cx,
          y2: stringY(connector.to.stringIndex),
          stroke: connector.color || '#CC7044',
          'stroke-width': 3.5,
          'stroke-dasharray': '6 4',
          'stroke-linecap': 'round',
          opacity: 0.92,
          style: 'pointer-events: none;',
        })
      );
    }

    for (const marker of markers) {
      if (marker.fret < minFret || marker.fret > maxFret) continue;
      const { cx } = fretSlot(marker.fret);
      const cy = stringY(marker.stringIndex);
      appendMarkerCircle(svg, cx, cy, 13.5 * (marker.radiusScale || 1), marker);
    }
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
      'stroke-width': marker.strokeWidth ?? 2.3,
    })
  );

  const label = String(marker.label ?? '');
  if (label) {
    const fontSize = label.length > 3 ? (radius > 15 ? 9.5 : 8) : (radius > 15 ? 14 : 11);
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
  }
  svg.append(g);
}

function renderDrillFretboard() {
  const range = getActiveFretRange();
  drawFretboardSvg(el.fretboardSvg, {
    idPrefix: 'drill',
    minFret: range.minFret,
    maxFret: range.maxFret,
    vertical: range.vertical,
    markers: activeMarkers,
    connector: activeConnector,
    highlightStrings: activeHighlightStrings,
    onFretClick: handleFretClick,
    viewBoxTarget: viewBoxes.drill,
  });
  fitSvgToBox(el.fretboardSvg, el.fretboardFit, viewBoxes.drill);
}

// =========================================================
// VERSION 3 HEATMAP VIEW
// =========================================================
function getHeatmapDotStyle(rec) {
  if (!rec || rec.attempts === 0) {
    return {
      color: 'rgba(111, 94, 120, 0.34)',
      stroke: 'rgba(216, 238, 238, 0.28)',
      textColor: 'rgba(216, 238, 238, 0.5)',
      label: '·',
      radiusScale: 0.72,
    };
  }
  const acc = rec.correct / rec.attempts;
  const avgMs = rec.totalMs / rec.attempts;
  const pct = `${Math.round(acc * 100)}`;

  if (acc < 0.65 || avgMs > 4600) {
    return { color: '#e05a47', stroke: '#0c1322', textColor: '#ffffff', label: pct, radiusScale: 0.94 };
  }
  if (acc < 0.85 || avgMs > 2600) {
    return { color: '#EAAA67', stroke: '#0c1322', textColor: '#0c1322', label: pct, radiusScale: 0.94 };
  }
  return { color: '#34d399', stroke: '#0c1322', textColor: '#0c1322', label: pct, radiusScale: 0.94 };
}

function renderHeatmapView() {
  const range = getActiveFretRange();
  const tuning = TUNINGS[settings.tuning];
  const markers = [];

  let totalAttempts = 0;
  let totalCorrect = 0;
  let practicedSpots = 0;

  for (let s = 0; s < tuning.midis.length; s++) {
    for (let f = range.minFret; f <= range.maxFret; f++) {
      const rec = getFretStat(s, f);
      if (rec && rec.attempts > 0) {
        totalAttempts += rec.attempts;
        totalCorrect += rec.correct;
        practicedSpots += 1;
      }
      const style = getHeatmapDotStyle(rec);
      markers.push({
        stringIndex: s,
        fret: f,
        ...style,
      });
    }
  }

  const totalSpots = tuning.midis.length * (range.maxFret - range.minFret + 1);
  if (totalAttempts > 0) {
    const overallAcc = Math.round((totalCorrect / totalAttempts) * 100);
    el.heatmapSummary.textContent = `Heatmap (${range.minFret}–${range.maxFret}) · ${overallAcc}% Acc · ${practicedSpots}/${totalSpots} Frets`;
  } else {
    el.heatmapSummary.textContent = `Heatmap (${range.minFret}–${range.maxFret}) · No reps yet`;
  }

  drawFretboardSvg(el.heatmapSvg, {
    idPrefix: 'heat',
    minFret: range.minFret,
    maxFret: range.maxFret,
    vertical: range.vertical,
    markers,
    onFretClick: (s, fret) => {
      const midi = tuning.midis[s] + fret;
      if (settings.soundEnabled) synth.playMidi(midi);

      const sInfo = getStringInfo(tuning.midis, s, settings.accidentalMode);
      const noteName = formatMidiNote(midi, settings.accidentalMode === 'natural' ? 'both' : settings.accidentalMode);
      const rec = getFretStat(s, fret);

      if (!rec || rec.attempts === 0) {
        el.heatmapInspect.textContent = `${sInfo.promptLabel} · Fret ${fret} (${noteName}) — not practiced yet`;
      } else {
        const acc = Math.round((rec.correct / rec.attempts) * 100);
        const avgSec = (rec.totalMs / rec.attempts / 1000).toFixed(1);
        el.heatmapInspect.textContent = `${sInfo.promptLabel} · Fret ${fret} (${noteName}) · ${acc}% (${rec.correct}/${rec.attempts}) · ${avgSec}s avg`;
      }
    },
    viewBoxTarget: viewBoxes.heat,
  });

  fitSvgToBox(el.heatmapSvg, el.heatmapFit, viewBoxes.heat);
}

// =========================================================
// QUIZ ENGINE (ALL 6 MODES)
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

function getIntervalProAccMode() {
  // Interval Pro can produce accidentals on any interval, so always provide all 12 notes
  return settings.accidentalMode === 'natural' ? 'both' : settings.accidentalMode;
}

function hideAllBottomControls() {
  el.proStepper.classList.add('hidden');
  el.answerKeypad.classList.add('hidden');
  el.proConfirmBar.classList.add('hidden');
  el.triadActionBar.classList.add('hidden');
  el.finderHint.classList.add('hidden');
}

function renderNoteButtonsIntoKeypad(accMode, selectedPc, onPick) {
  const container = el.answerKeypad;
  container.innerHTML = '';
  container.classList.remove('natural-only', 'chromatic', 'intervals-grid');

  const isNatural = accMode === 'natural';
  container.classList.add(isNatural ? 'natural-only' : 'chromatic');

  const choices = getNoteChoices(accMode);
  for (const choice of choices) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `note-btn${choice.isAccidental ? ' accidental' : ' natural'}${selectedPc === choice.pitchClass ? ' selected' : ''}`;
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

    btn.addEventListener('click', () => onPick(choice.pitchClass, btn));
    container.append(btn);
  }
}

function renderIntervalButtonsIntoKeypad(selectedSemitones, onPick) {
  const container = el.answerKeypad;
  container.innerHTML = '';
  container.classList.remove('natural-only', 'chromatic', 'intervals-grid');
  container.classList.add('intervals-grid');

  const choices = getIntervalChoices(settings.activeIntervals);
  const portraitCols = choices.length <= 6 ? choices.length : Math.ceil(choices.length / 2);
  container.style.setProperty('--interval-cols-portrait', String(portraitCols));
  container.style.setProperty('--interval-cols-wide', String(choices.length));

  const perfectSet = new Set([5, 7, 12]);
  for (const item of choices) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `note-btn interval-key${perfectSet.has(item.semitones) ? ' perfect-key' : ''}${selectedSemitones === item.semitones ? ' selected' : ''}`;
    btn.dataset.semitones = String(item.semitones);
    btn.title = item.name;
    btn.textContent = item.short;
    btn.addEventListener('click', () => onPick(item.semitones, btn));
    container.append(btn);
  }
}

function renderAnswerKeypad() {
  hideAllBottomControls();

  if (settings.mode === 'find' || settings.mode === 'intervalFind') {
    el.finderHint.classList.remove('hidden');
    el.finderHint.textContent = settings.mode === 'intervalFind'
      ? 'Gold R = Root. Tap any active fret forming the target interval.'
      : 'Tap the matching fret on the fretboard above.';
  } else if (settings.mode === 'identify') {
    el.answerKeypad.classList.remove('hidden');
    renderNoteButtonsIntoKeypad(settings.accidentalMode, null, handleNoteGuess);
  } else if (settings.mode === 'intervalIdentify') {
    el.answerKeypad.classList.remove('hidden');
    renderIntervalButtonsIntoKeypad(null, handleIntervalGuess);
  } else if (settings.mode === 'intervalPro') {
    renderIntervalProUI();
  } else if (settings.mode === 'triadTrainer') {
    el.triadActionBar.classList.remove('hidden');
    updateTriadActionBar();
  }

  requestAnimationFrame(() => fitSvgToBox(el.fretboardSvg, el.fretboardFit, viewBoxes.drill));
}

function pickNextQuestion() {
  clearAutoAdvance();
  synth.stopPending();
  isLocked = false;
  questionFailedOnce = false;
  analyticsLoggedForQuestion = false;
  questionStartTime = performance.now();
  activeMarkers = [];
  activeConnector = null;
  activeHighlightStrings = null;
  triadSelections = [];
  proState = { step: 1, rootPc: null, targetPc: null, semitones: null, checks: null };
  setFeedback('');

  const activeRange = getActiveFretRange();
  const rangedSettings = {
    ...settings,
    minFret: activeRange.minFret,
    maxFret: activeRange.maxFret,
  };

  if (settings.mode === 'identify' || settings.mode === 'find') {
    pickNoteQuestion(rangedSettings);
  } else if (
    settings.mode === 'intervalIdentify' ||
    settings.mode === 'intervalFind' ||
    settings.mode === 'intervalPro'
  ) {
    pickIntervalQuestion(rangedSettings);
  } else if (settings.mode === 'triadTrainer') {
    pickTriadQuestion(rangedSettings);
  }

  renderAnswerKeypad();
}

// ---------- NOTE MODES ----------
function pickNoteQuestion(rangedSettings) {
  const pool = buildQuestionPool(rangedSettings);
  if (pool.length === 0) {
    currentQuestion = null;
    el.promptTarget.textContent = 'No matching notes in range';
    setFeedback('Adjust fret range or notes in ⚙️ Settings');
    renderDrillFretboard();
    return;
  }

  let filtered = pool;
  if (pool.length > 1 && currentQuestion) {
    const noRepeat = pool.filter((c) => {
      if (settings.mode === 'identify' && currentQuestion.type === 'identify') {
        return !(c.stringIndex === currentQuestion.stringIndex && c.fret === currentQuestion.fret);
      }
      if (settings.mode === 'find' && currentQuestion.type === 'find') {
        return !(
          c.pitchClass === currentQuestion.targetPitchClass &&
          (!settings.specifyString || c.stringIndex === currentQuestion.targetStringIndex)
        );
      }
      return true;
    });
    if (noRepeat.length > 0) filtered = noRepeat;
  }

  const candidate = pickWeightedItem(filtered, (pos) =>
    getFretWeaknessWeight(pos.stringIndex, pos.fret)
  );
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
      { stringIndex: candidate.stringIndex, fret: candidate.fret, color: '#D8EEEE', label: '?' },
    ];
    renderDrillFretboard();
    if (settings.soundEnabled) synth.playMidi(candidate.midi);
  } else {
    currentQuestion = {
      type: 'find',
      targetPitchClass: candidate.pitchClass,
      targetStringIndex: settings.specifyString ? candidate.stringIndex : null,
      sampleMidi: candidate.midi,
      sampleFret: candidate.fret,
      sampleStringIndex: candidate.stringIndex,
    };

    const noteName = formatPitchClass(candidate.pitchClass, settings.accidentalMode);
    if (settings.specifyString) {
      const sInfo = getStringInfo(tuning.midis, candidate.stringIndex, settings.accidentalMode);
      el.promptTarget.textContent = `Find ${noteName} · ${sInfo.promptLabel}`;
    } else {
      el.promptTarget.textContent = `Find ${noteName} · any active string`;
    }
    renderDrillFretboard();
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
    recordSessionOutcome();
    recordAnalyticsOnce(!questionFailedOnce, [
      { stringIndex: currentQuestion.stringIndex, fret: currentQuestion.fret },
    ]);

    activeMarkers = [
      { stringIndex: currentQuestion.stringIndex, fret: currentQuestion.fret, color: '#34d399', label: noteName },
    ];
    renderDrillFretboard();
    setFeedback(`Correct! ${noteName}`, 'is-correct');

    if (settings.soundEnabled) synth.playMidi(currentQuestion.midi);
    scheduleAutoAdvance();
  } else {
    questionFailedOnce = true;
    recordAnalyticsOnce(false, [
      { stringIndex: currentQuestion.stringIndex, fret: currentQuestion.fret },
    ]);
    buttonEl.classList.add('wrong');
    setFeedback(`Not ${formatPitchClass(guessedPc, settings.accidentalMode)} — try again`, 'is-wrong');
  }
}

// ---------- INTERVAL MODES (IDENTIFY, FIND, & PRO) ----------
function pickIntervalQuestion(rangedSettings) {
  const poolMap = buildIntervalQuestionMap(rangedSettings);
  const availableSemitones = [...poolMap.keys()];

  if (availableSemitones.length === 0) {
    currentQuestion = null;
    el.promptTarget.textContent = 'No playable intervals in current range';
    setFeedback('Enable more strings, frets, or intervals in ⚙️ Settings');
    renderDrillFretboard();
    return;
  }

  let semitoneCandidates = availableSemitones;
  if (availableSemitones.length > 1 && currentQuestion?.semitones) {
    const others = availableSemitones.filter((s) => s !== currentQuestion.semitones);
    if (others.length > 0) semitoneCandidates = others;
  }

  const chosenSemitones = pickWeightedItem(semitoneCandidates, (s) => getIntervalWeaknessWeight(s));
  const pairs = poolMap.get(chosenSemitones);

  let pairCandidates = pairs;
  if (pairs.length > 1 && currentQuestion?.root) {
    const diffRoot = pairs.filter(
      (p) => !(p.root.stringIndex === currentQuestion.root.stringIndex && p.root.fret === currentQuestion.root.fret)
    );
    if (diffRoot.length > 0) pairCandidates = diffRoot;
  }

  const pair = pickWeightedItem(pairCandidates, (p) => {
    const w1 = getFretWeaknessWeight(p.root.stringIndex, p.root.fret);
    const w2 = getFretWeaknessWeight(p.target.stringIndex, p.target.fret);
    return (w1 + w2) / 2;
  });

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
    activeConnector = { from: pair.root, to: pair.target, color: '#CC7044' };
    activeMarkers = [
      { stringIndex: pair.root.stringIndex, fret: pair.root.fret, color: '#EAAA67', label: 'R' },
      { stringIndex: pair.target.stringIndex, fret: pair.target.fret, color: '#D8EEEE', label: '?' },
    ];
    renderDrillFretboard();
    if (settings.soundEnabled) synth.playInterval(pair.root.midi, pair.target.midi, 340);
  } else if (settings.mode === 'intervalFind') {
    currentQuestion = {
      type: 'intervalFind',
      root: pair.root,
      sampleTarget: pair.target,
      semitones: pair.semitones,
      signedSemitones: pair.signedSemitones,
      direction: pair.direction,
      expectedMidi: pair.root.midi + pair.signedSemitones,
    };

    const rootNote = formatMidiNote(pair.root.midi, getIntervalProAccMode());
    el.promptTarget.textContent = `Find ${intervalDef.short} (${intervalDef.name}) ${dirWord} R (${rootNote})`;
    activeMarkers = [
      { stringIndex: pair.root.stringIndex, fret: pair.root.fret, color: '#EAAA67', label: 'R' },
    ];
    renderDrillFretboard();
    if (settings.soundEnabled) synth.playMidi(pair.root.midi);
  } else if (settings.mode === 'intervalPro') {
    currentQuestion = {
      type: 'intervalPro',
      root: pair.root,
      target: pair.target,
      semitones: pair.semitones,
      signedSemitones: pair.signedSemitones,
      direction: pair.direction,
    };

    proState = { step: 1, rootPc: null, targetPc: null, semitones: null, checks: null };
    activeConnector = { from: pair.root, to: pair.target, color: '#CC7044' };
    activeMarkers = [
      { stringIndex: pair.root.stringIndex, fret: pair.root.fret, color: '#EAAA67', label: 'R' },
      { stringIndex: pair.target.stringIndex, fret: pair.target.fret, color: '#D8EEEE', label: '2' },
    ];
    renderDrillFretboard();
    if (settings.soundEnabled) synth.playInterval(pair.root.midi, pair.target.midi, 340);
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
    recordSessionOutcome();
    recordAnalyticsOnce(!questionFailedOnce, [currentQuestion.root, currentQuestion.target], currentQuestion.semitones);

    const accMode = getIntervalProAccMode();
    const rootName = formatPitchClass(currentQuestion.root.pitchClass, accMode);
    const targetName = formatPitchClass(currentQuestion.target.pitchClass, accMode);

    activeConnector = { from: currentQuestion.root, to: currentQuestion.target, color: '#34d399' };
    activeMarkers = [
      { stringIndex: currentQuestion.root.stringIndex, fret: currentQuestion.root.fret, color: '#EAAA67', label: rootName },
      { stringIndex: currentQuestion.target.stringIndex, fret: currentQuestion.target.fret, color: '#34d399', label: targetDef.short },
    ];
    renderDrillFretboard();
    setFeedback(`Correct! ${targetDef.name} (${rootName} → ${targetName})`, 'is-correct');

    if (settings.soundEnabled) synth.playInterval(currentQuestion.root.midi, currentQuestion.target.midi, 180);
    scheduleAutoAdvance();
  } else {
    questionFailedOnce = true;
    recordAnalyticsOnce(false, [currentQuestion.root, currentQuestion.target], currentQuestion.semitones);
    buttonEl.classList.add('wrong');
    setFeedback(`Not ${guessedDef.name} — try again`, 'is-wrong');
  }
}

// ---------- INTERVAL PRO (3 STEPS + CONFIRMATION) ----------
function renderIntervalProUI() {
  hideAllBottomControls();
  if (!currentQuestion || currentQuestion.type !== 'intervalPro') return;

  el.proStepper.classList.remove('hidden');
  const accMode = getIntervalProAccMode();
  const dirTag = currentQuestion.direction === 'asc' ? 'Asc' : 'Desc';

  const rootText = proState.rootPc !== null ? formatPitchClass(proState.rootPc, accMode) : '—';
  const targetText = proState.targetPc !== null ? formatPitchClass(proState.targetPc, accMode) : '—';
  const intText = proState.semitones !== null ? (getIntervalBySemitones(proState.semitones)?.short || '—') : '—';
  const allFilled = proState.rootPc !== null && proState.targetPc !== null && proState.semitones !== null;

  const stepDefs = [
    { num: 1, label: `1. R: ${rootText}`, filled: proState.rootPc !== null, status: proState.checks ? (proState.checks.root ? 'step-ok' : 'step-err') : '' },
    { num: 2, label: `2. 2nd: ${targetText}`, filled: proState.targetPc !== null, status: proState.checks ? (proState.checks.target ? 'step-ok' : 'step-err') : '' },
    { num: 3, label: `3. Int: ${intText}`, filled: proState.semitones !== null, status: proState.checks ? (proState.checks.interval ? 'step-ok' : 'step-err') : '' },
    { num: 4, label: '4. Confirm', filled: allFilled, status: isLocked ? 'step-ok' : '' },
  ];

  el.proStepper.innerHTML = '';
  for (const s of stepDefs) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `step-pill${proState.step === s.num ? ' active' : ''}${s.filled ? ' filled' : ''}${s.status ? ` ${s.status}` : ''}`;
    btn.textContent = s.label;
    btn.disabled = isLocked || (s.num === 4 && !allFilled);
    btn.addEventListener('click', () => {
      if (isLocked) return;
      proState.step = s.num;
      renderIntervalProUI();
    });
    el.proStepper.append(btn);
  }

  if (proState.step === 1) {
    el.promptTarget.textContent = `Interval Pro (${dirTag}) · Step 1/3: Select Root (R)`;
    el.answerKeypad.classList.remove('hidden');
    renderNoteButtonsIntoKeypad(accMode, proState.rootPc, (pc) => {
      if (isLocked) return;
      synth.ensureContext();
      proState.rootPc = pc;
      if (proState.checks) proState.checks.root = pc === currentQuestion.root.pitchClass;
      if (proState.targetPc === null) proState.step = 2;
      else if (proState.semitones === null) proState.step = 3;
      else proState.step = 4;
      renderIntervalProUI();
    });
  } else if (proState.step === 2) {
    el.promptTarget.textContent = `Interval Pro (${dirTag}) · Step 2/3: Select 2nd Note (2)`;
    el.answerKeypad.classList.remove('hidden');
    renderNoteButtonsIntoKeypad(accMode, proState.targetPc, (pc) => {
      if (isLocked) return;
      synth.ensureContext();
      proState.targetPc = pc;
      if (proState.checks) proState.checks.target = pc === currentQuestion.target.pitchClass;
      if (proState.semitones === null) proState.step = 3;
      else proState.step = 4;
      renderIntervalProUI();
    });
  } else if (proState.step === 3) {
    el.promptTarget.textContent = `Interval Pro (${dirTag}) · Step 3/3: Select Interval (R → 2)`;
    el.answerKeypad.classList.remove('hidden');
    renderIntervalButtonsIntoKeypad(proState.semitones, (semi) => {
      if (isLocked) return;
      synth.ensureContext();
      proState.semitones = semi;
      if (proState.checks) proState.checks.interval = semi === currentQuestion.semitones;
      proState.step = 4;
      renderIntervalProUI();
    });
  } else {
    el.promptTarget.textContent = `Interval Pro (${dirTag}) · Confirm Your 3 Selections`;
    el.proConfirmBar.classList.remove('hidden');

    const intDef = getIntervalBySemitones(proState.semitones);
    el.proConfirmSummary.innerHTML = '';
    const items = [
      { k: 'Root (R)', v: rootText },
      { k: '2nd Note', v: targetText },
      { k: 'Interval', v: intDef ? `${intDef.short} (${intDef.name})` : '—' },
    ];
    for (const item of items) {
      const chip = document.createElement('span');
      chip.className = 'confirm-chip';
      chip.innerHTML = `${item.k}: <strong>${item.v}</strong>`;
      el.proConfirmSummary.append(chip);
    }
    el.proConfirmBtn.disabled = isLocked || !allFilled;
    el.proEditBtn.disabled = isLocked;
  }

  requestAnimationFrame(() => fitSvgToBox(el.fretboardSvg, el.fretboardFit, viewBoxes.drill));
}

function handleIntervalProConfirm() {
  if (!currentQuestion || currentQuestion.type !== 'intervalPro' || isLocked) return;
  if (proState.rootPc === null || proState.targetPc === null || proState.semitones === null) return;

  synth.ensureContext();
  const rootOk = proState.rootPc === currentQuestion.root.pitchClass;
  const targetOk = proState.targetPc === currentQuestion.target.pitchClass;
  const intervalOk = proState.semitones === currentQuestion.semitones;

  proState.checks = { root: rootOk, target: targetOk, interval: intervalOk };

  const accMode = getIntervalProAccMode();
  const trueRoot = formatPitchClass(currentQuestion.root.pitchClass, accMode);
  const trueTarget = formatPitchClass(currentQuestion.target.pitchClass, accMode);
  const trueInt = getIntervalBySemitones(currentQuestion.semitones);

  if (rootOk && targetOk && intervalOk) {
    isLocked = true;
    recordSessionOutcome();
    recordAnalyticsOnce(!questionFailedOnce, [currentQuestion.root, currentQuestion.target], currentQuestion.semitones);

    activeConnector = { from: currentQuestion.root, to: currentQuestion.target, color: '#34d399' };
    activeMarkers = [
      { stringIndex: currentQuestion.root.stringIndex, fret: currentQuestion.root.fret, color: '#34d399', label: trueRoot },
      { stringIndex: currentQuestion.target.stringIndex, fret: currentQuestion.target.fret, color: '#34d399', label: trueTarget },
    ];
    renderDrillFretboard();
    renderIntervalProUI();
    setFeedback(`Nailed it! ${trueRoot} → ${trueTarget} (${trueInt.name})`, 'is-correct');

    if (settings.soundEnabled) synth.playInterval(currentQuestion.root.midi, currentQuestion.target.midi, 200);
    scheduleAutoAdvance();
  } else {
    questionFailedOnce = true;
    recordAnalyticsOnce(false, [currentQuestion.root, currentQuestion.target], currentQuestion.semitones);

    const wrongParts = [];
    if (!rootOk) wrongParts.push('Root (R)');
    if (!targetOk) wrongParts.push('2nd Note');
    if (!intervalOk) wrongParts.push('Interval');

    // Jump straight to the first incorrect step so user can fix in one tap
    if (!rootOk) proState.step = 1;
    else if (!targetOk) proState.step = 2;
    else proState.step = 3;

    setFeedback(`Check ${wrongParts.join(', ')} — fix & re-confirm`, 'is-wrong');
    renderIntervalProUI();
  }
}

// ---------- TRIAD TRAINER ----------
function pickTriadQuestion(rangedSettings) {
  const pool = buildTriadQuestionPool(rangedSettings);
  if (pool.length === 0) {
    currentQuestion = null;
    el.promptTarget.textContent = 'No playable triads in current range';
    setFeedback('Enable at least 3 adjacent strings or widen range in ⚙️ Settings');
    renderDrillFretboard();
    return;
  }

  let candidates = pool;
  if (pool.length > 1 && currentQuestion?.type === 'triadTrainer') {
    const noRepeat = pool.filter(
      (q) =>
        !(
          q.rootPc === currentQuestion.rootPc &&
          q.qualityKey === currentQuestion.qualityKey &&
          q.inversionKey === currentQuestion.inversionKey &&
          q.stringSet[0] === currentQuestion.stringSet[0]
        )
    );
    if (noRepeat.length > 0) candidates = noRepeat;
  }

  const chosen = pickWeightedItem(candidates, (q) => {
    const ws = q.sampleVoicing.map((p) => getFretWeaknessWeight(p.stringIndex, p.fret));
    return (ws[0] + ws[1] + ws[2]) / 3;
  });

  currentQuestion = {
    type: 'triadTrainer',
    ...chosen,
  };

  triadSelections = [];
  activeHighlightStrings = new Set(chosen.stringSet);
  activeMarkers = [];
  el.triadShowBtn.classList.add('hidden');

  const tuning = TUNINGS[settings.tuning];
  const rootName = formatPitchClass(chosen.rootPc, settings.accidentalMode);
  const qDef = getTriadQuality(chosen.qualityKey);
  const invDef = getTriadInversion(chosen.inversionKey);
  const strLabel = formatStringSetLabel(tuning.midis, chosen.stringSet, settings.accidentalMode);

  el.promptTarget.textContent = `${rootName} ${qDef.name} · ${invDef.short} · ${strLabel}`;
  setFeedback('Select 3 frets on the highlighted strings, then tap Confirm');
  renderDrillFretboard();
  updateTriadActionBar();
}

function updateTriadActionBar() {
  const count = triadSelections.length;
  const tuning = TUNINGS[settings.tuning];
  const accMode = getIntervalProAccMode();

  if (count === 0) {
    el.triadStatusText.textContent = 'Selected: 0/3 frets';
  } else {
    const labels = [...triadSelections]
      .sort((a, b) => a.stringIndex - b.stringIndex)
      .map((p) => {
        const sNum = tuning.midis.length - p.stringIndex;
        const note = formatPitchClass(midiToPitchClass(tuning.midis[p.stringIndex] + p.fret), accMode);
        return `S${sNum}:f${p.fret}(${note})`;
      });
    el.triadStatusText.textContent = `${count}/3 · ${labels.join(' ')}`;
  }

  el.triadConfirmBtn.textContent = `✓ Confirm (${count}/3)`;
  el.triadConfirmBtn.disabled = isLocked || count !== 3 || !currentQuestion;
  el.triadClearBtn.disabled = isLocked || count === 0;
}

function renderTriadSelectionMarkers() {
  activeMarkers = triadSelections.map((p, idx) => ({
    stringIndex: p.stringIndex,
    fret: p.fret,
    color: '#D8EEEE',
    stroke: '#255CC1',
    label: String(idx + 1),
  }));
  renderDrillFretboard();
  updateTriadActionBar();
}

function handleTriadFretTap(stringIndex, fret) {
  if (!currentQuestion || currentQuestion.type !== 'triadTrainer' || isLocked) return;

  // Toggle off if already selected
  const exactIdx = triadSelections.findIndex((p) => p.stringIndex === stringIndex && p.fret === fret);
  if (exactIdx !== -1) {
    triadSelections.splice(exactIdx, 1);
    setFeedback('');
    renderTriadSelectionMarkers();
    return;
  }

  // Replace note on the same string if one already exists
  const sameStrIdx = triadSelections.findIndex((p) => p.stringIndex === stringIndex);
  if (sameStrIdx !== -1) {
    triadSelections[sameStrIdx] = { stringIndex, fret };
  } else if (triadSelections.length < 3) {
    triadSelections.push({ stringIndex, fret });
  } else {
    setFeedback('3 frets already selected — tap a dot to move/remove or Clear', 'is-wrong');
    return;
  }

  if (!activeHighlightStrings?.has(stringIndex)) {
    const tuning = TUNINGS[settings.tuning];
    const strLabel = formatStringSetLabel(tuning.midis, currentQuestion.stringSet, settings.accidentalMode);
    setFeedback(`Tip: Build this triad on ${strLabel}`, 'is-wrong');
  } else {
    setFeedback('');
  }

  renderTriadSelectionMarkers();
}

function handleTriadConfirm() {
  if (!currentQuestion || currentQuestion.type !== 'triadTrainer' || isLocked) return;
  if (triadSelections.length !== 3) return;

  const tuning = TUNINGS[settings.tuning];
  const result = evaluateTriadSelection(triadSelections, currentQuestion, tuning.midis);
  const accMode = getIntervalProAccMode();
  const rootName = formatPitchClass(currentQuestion.rootPc, settings.accidentalMode);
  const qDef = getTriadQuality(currentQuestion.qualityKey);

  if (settings.soundEnabled && result.notes) {
    synth.playChord(result.notes.map((n) => n.midi), 65);
  }

  if (result.ok) {
    isLocked = true;
    recordSessionOutcome();
    recordAnalyticsOnce(!questionFailedOnce, result.notes);
    el.triadShowBtn.classList.add('hidden');

    const actualInv = getTriadInversion(result.actualInvKey);
    const noteNames = result.notes.map((n) => formatPitchClass(n.pitchClass, accMode));

    activeMarkers = result.notes.map((n, i) => ({
      stringIndex: n.stringIndex,
      fret: n.fret,
      color: i === 0 ? '#EAAA67' : '#34d399',
      label: formatPitchClass(n.pitchClass, accMode),
    }));
    renderDrillFretboard();
    updateTriadActionBar();
    setFeedback(`Correct! ${rootName} ${qDef.name} (${actualInv.short}: ${noteNames.join('–')})`, 'is-correct');
    scheduleAutoAdvance();
  } else {
    questionFailedOnce = true;
    recordAnalyticsOnce(false, currentQuestion.sampleVoicing);
    el.triadShowBtn.classList.remove('hidden');

    const targetToneSet = new Set(currentQuestion.tonePcs);
    activeMarkers = result.notes.map((n) => {
      const validNote = n.onTargetString && targetToneSet.has(n.pitchClass);
      return {
        stringIndex: n.stringIndex,
        fret: n.fret,
        color: validNote ? '#EAAA67' : '#e05a47',
        textColor: validNote ? '#0c1322' : '#ffffff',
        label: formatPitchClass(n.pitchClass, accMode),
      };
    });
    renderDrillFretboard();

    if (result.reason === 'strings') {
      const strLabel = formatStringSetLabel(tuning.midis, currentQuestion.stringSet, settings.accidentalMode);
      setFeedback(`Wrong strings — place 1 note each on ${strLabel}`, 'is-wrong');
    } else if (result.reason === 'tones') {
      const played = result.notes.map((n) => formatPitchClass(n.pitchClass, accMode)).join('–');
      const needed = currentQuestion.tonePcs.map((pc) => formatPitchClass(pc, accMode)).join('–');
      setFeedback(`Played ${played} — ${rootName} ${qDef.short} needs ${needed}`, 'is-wrong');
    } else if (result.reason === 'inversion') {
      const gotInv = getTriadInversion(result.actualInvKey);
      const wantInv = getTriadInversion(currentQuestion.inversionKey);
      const wantBass = formatPitchClass(currentQuestion.tonePcs[wantInv.bassToneIndex], accMode);
      setFeedback(`That's ${gotInv.short} — need ${wantInv.short} (${wantBass} in bass)`, 'is-wrong');
    }
  }
}

function handleTriadShowSolution() {
  if (!currentQuestion || currentQuestion.type !== 'triadTrainer') return;
  const accMode = getIntervalProAccMode();
  const voicing = currentQuestion.sampleVoicing;

  triadSelections = voicing.map((v) => ({ stringIndex: v.stringIndex, fret: v.fret }));
  activeMarkers = voicing.map((v, i) => ({
    stringIndex: v.stringIndex,
    fret: v.fret,
    color: i === 0 ? '#EAAA67' : '#D8EEEE',
    label: formatPitchClass(v.pitchClass, accMode),
  }));
  renderDrillFretboard();
  updateTriadActionBar();
  if (settings.soundEnabled) synth.playChord(voicing.map((v) => v.midi), 70);
  setFeedback('Sample voicing shown — tap Confirm or Next →');
}

// ---------- SHARED FRETBOARD CLICK DISPATCHER ----------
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
  } else if (currentQuestion.type === 'triadTrainer') {
    handleTriadFretTap(stringIndex, fret);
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
    recordSessionOutcome();
    recordAnalyticsOnce(!questionFailedOnce, [{ stringIndex, fret }]);

    activeMarkers = [{ stringIndex, fret, color: '#34d399', label: tappedName }];
    renderDrillFretboard();
    setFeedback(`Nice! ${targetName} (fret ${fret})`, 'is-correct');
    scheduleAutoAdvance();
  } else {
    questionFailedOnce = true;
    recordAnalyticsOnce(false, [
      { stringIndex: currentQuestion.sampleStringIndex, fret: currentQuestion.sampleFret },
    ]);

    activeMarkers = [{ stringIndex, fret, color: '#e05a47', textColor: '#ffffff', label: tappedName }];
    renderDrillFretboard();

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
  const accMode = getIntervalProAccMode();

  if (!activeSet.has(stringIndex)) {
    setFeedback('That string is disabled in Settings', 'is-wrong');
    return;
  }

  if (tappedMidi === currentQuestion.expectedMidi) {
    isLocked = true;
    recordSessionOutcome();
    recordAnalyticsOnce(!questionFailedOnce, [root, { stringIndex, fret }], currentQuestion.semitones);

    const rootName = formatPitchClass(root.pitchClass, accMode);
    const targetName = formatPitchClass(midiToPitchClass(tappedMidi), accMode);

    activeConnector = { from: root, to: { stringIndex, fret }, color: '#34d399' };
    activeMarkers = [
      { stringIndex: root.stringIndex, fret: root.fret, color: '#EAAA67', label: rootName },
      { stringIndex, fret, color: '#34d399', label: targetDef.short },
    ];
    renderDrillFretboard();
    setFeedback(`Nice! ${targetDef.name} (${rootName} → ${targetName})`, 'is-correct');
    scheduleAutoAdvance();
    return;
  }

  questionFailedOnce = true;
  recordAnalyticsOnce(false, [root, currentQuestion.sampleTarget], currentQuestion.semitones);

  const delta = tappedMidi - root.midi;
  const absDelta = Math.abs(delta);
  const tappedInterval = getIntervalBySemitones(absDelta);
  const tappedLabel = delta === 0
    ? 'R'
    : tappedInterval
      ? tappedInterval.short
      : `${delta > 0 ? '+' : ''}${delta}`;

  activeConnector = { from: root, to: { stringIndex, fret }, color: '#e05a47' };
  activeMarkers = [
    { stringIndex: root.stringIndex, fret: root.fret, color: '#EAAA67', label: 'R' },
    { stringIndex, fret, color: '#e05a47', textColor: '#ffffff', label: tappedLabel },
  ];
  renderDrillFretboard();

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
    setFeedback(`Too far (${absDelta} st) — find ${targetDef.short} (${currentQuestion.semitones} st)`, 'is-wrong');
  }
}

function recordSessionOutcome() {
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

    if (currentView === 'heatmap') {
      renderHeatmapView();
    } else if (currentView === 'drill') {
      const { minFret, maxFret } = getActiveFretRange();
      const questionFrets = [];
      if (currentQuestion?.type === 'identify') questionFrets.push(currentQuestion.fret);
      else if (currentQuestion?.type === 'find') questionFrets.push(currentQuestion.sampleFret);
      else if (currentQuestion?.type === 'intervalIdentify' || currentQuestion?.type === 'intervalPro') {
        questionFrets.push(currentQuestion.root.fret, currentQuestion.target.fret);
      } else if (currentQuestion?.type === 'intervalFind') {
        questionFrets.push(currentQuestion.root.fret, currentQuestion.sampleTarget.fret);
      } else if (currentQuestion?.type === 'triadTrainer') {
        currentQuestion.sampleVoicing.forEach((v) => questionFrets.push(v.fret));
      }

      const outOfRange =
        questionFrets.length === 0 ||
        questionFrets.some((f) => f < minFret || f > maxFret);

      if (outOfRange) {
        pickNextQuestion();
      } else {
        renderDrillFretboard();
      }
    }
  }

  requestAnimationFrame(() => {
    if (currentView === 'drill') fitSvgToBox(el.fretboardSvg, el.fretboardFit, viewBoxes.drill);
    if (currentView === 'heatmap') fitSvgToBox(el.heatmapSvg, el.heatmapFit, viewBoxes.heat);
  });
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
        if (next.size === 1) return;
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

function renderTriadSettingsUI() {
  const activeQ = new Set(settings.triadQualities);
  el.settingTriadQualities.innerHTML = '';
  for (const q of TRIAD_QUALITIES) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `triad-pill${activeQ.has(q.key) ? ' active' : ''}`;
    btn.textContent = q.short;
    btn.title = q.name;
    btn.addEventListener('click', () => {
      const next = new Set(settings.triadQualities);
      if (next.has(q.key)) {
        if (next.size === 1) return;
        next.delete(q.key);
      } else {
        next.add(q.key);
      }
      settings.triadQualities = [...next];
      applySettingsChange();
      renderTriadSettingsUI();
    });
    el.settingTriadQualities.append(btn);
  }

  const activeInv = new Set(settings.triadInversions);
  el.settingTriadInversions.innerHTML = '';
  for (const inv of TRIAD_INVERSIONS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `triad-pill${activeInv.has(inv.key) ? ' active' : ''}`;
    btn.textContent = inv.short;
    btn.title = inv.name;
    btn.addEventListener('click', () => {
      const next = new Set(settings.triadInversions);
      if (next.has(inv.key)) {
        if (next.size === 1) return;
        next.delete(inv.key);
      } else {
        next.add(inv.key);
      }
      settings.triadInversions = [...next];
      applySettingsChange();
      renderTriadSettingsUI();
    });
    el.settingTriadInversions.append(btn);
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
  el.settingSmartDrilling.checked = settings.smartDrilling;
  el.settingSpecifyString.checked = settings.specifyString;
  el.settingLeftHanded.checked = settings.leftHanded;
  el.settingSound.checked = settings.soundEnabled;
  el.settingAutoAdvance.checked = settings.autoAdvance;

  renderStringTogglePills();
  renderIntervalSettingsUI();
  renderTriadSettingsUI();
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
    pickNextQuestion();
  } else if (currentView === 'heatmap') {
    renderHeatmapView();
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

  // Menu navigation
  el.startIdentifyBtn.addEventListener('click', () => startMode('identify'));
  el.startFindBtn.addEventListener('click', () => startMode('find'));
  el.startIntervalIdentifyBtn.addEventListener('click', () => startMode('intervalIdentify'));
  el.startIntervalFindBtn.addEventListener('click', () => startMode('intervalFind'));
  el.startIntervalProBtn.addEventListener('click', () => startMode('intervalPro'));
  el.startTriadBtn.addEventListener('click', () => startMode('triadTrainer'));
  el.openHeatmapBtn.addEventListener('click', showHeatmap);
  el.menuSettingsBtn.addEventListener('click', openDrawer);
  el.backToMenuBtn.addEventListener('click', showMenu);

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
    } else if (currentQuestion.type === 'intervalIdentify' || currentQuestion.type === 'intervalPro') {
      synth.playInterval(currentQuestion.root.midi, currentQuestion.target.midi, 340);
    } else if (currentQuestion.type === 'intervalFind') {
      if (isLocked) synth.playInterval(currentQuestion.root.midi, currentQuestion.expectedMidi, 260);
      else synth.playMidi(currentQuestion.root.midi);
    } else if (currentQuestion.type === 'triadTrainer') {
      const tuning = TUNINGS[settings.tuning];
      if (triadSelections.length > 0) {
        synth.playChord(triadSelections.map((p) => tuning.midis[p.stringIndex] + p.fret), 68);
      } else {
        synth.playChord(currentQuestion.sampleVoicing.map((v) => v.midi), 70);
      }
    }
  });

  el.nextBtn.addEventListener('click', pickNextQuestion);

  // Interval Pro confirmation buttons
  el.proEditBtn.addEventListener('click', () => {
    if (isLocked) return;
    proState.step = 1;
    renderIntervalProUI();
  });
  el.proConfirmBtn.addEventListener('click', handleIntervalProConfirm);

  // Triad Trainer action buttons
  el.triadClearBtn.addEventListener('click', () => {
    if (isLocked) return;
    triadSelections = [];
    setFeedback('');
    renderTriadSelectionMarkers();
  });
  el.triadConfirmBtn.addEventListener('click', handleTriadConfirm);
  el.triadShowBtn.addEventListener('click', handleTriadShowSolution);

  // Heatmap & Backup/Restore buttons
  el.heatmapBackupBtn.addEventListener('click', exportBackupJson);
  el.heatmapRestoreBtn.addEventListener('click', triggerRestoreJson);
  el.heatmapResetBtn.addEventListener('click', clearAnalyticsHistory);
  el.settingsBackupBtn.addEventListener('click', exportBackupJson);
  el.settingsRestoreBtn.addEventListener('click', triggerRestoreJson);
  el.settingsResetAnalyticsBtn.addEventListener('click', clearAnalyticsHistory);
  el.restoreFileInput.addEventListener('change', handleRestoreFile);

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

  el.settingSmartDrilling.addEventListener('change', (e) => {
    settings.smartDrilling = e.target.checked;
    saveSettings();
    updateMenuEnvBadge();
  });

  el.settingSpecifyString.addEventListener('change', (e) => {
    settings.specifyString = e.target.checked;
    applySettingsChange();
  });

  el.settingLeftHanded.addEventListener('change', (e) => {
    settings.leftHanded = e.target.checked;
    saveSettings();
    if (currentView === 'drill') renderDrillFretboard();
    else if (currentView === 'heatmap') renderHeatmapView();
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

  // Viewport & ResizeObserver reactivity
  window.addEventListener('resize', handleOrientationOrResize);
  window.addEventListener('orientationchange', () => {
    setTimeout(handleOrientationOrResize, 140);
  });
  if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', handleOrientationOrResize);
  }
  if ('ResizeObserver' in window) {
    const roDrill = new ResizeObserver(() => {
      if (currentView === 'drill') fitSvgToBox(el.fretboardSvg, el.fretboardFit, viewBoxes.drill);
    });
    roDrill.observe(el.fretboardFit);

    const roHeat = new ResizeObserver(() => {
      if (currentView === 'heatmap') fitSvgToBox(el.heatmapSvg, el.heatmapFit, viewBoxes.heat);
    });
    roHeat.observe(el.heatmapFit);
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