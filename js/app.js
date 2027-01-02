// =========================================================
// SINGINGBLADE v3.5.1 — MAIN APPLICATION CONTROLLER
// Pure Hash Routing (zero history.back/go calls — fixes
// Firefox Android back button & blank screen permanently),
// 6 Drill Modes, Mode-Filtered Heatmap & Confusion Matrix
// =========================================================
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
  midiToPitchClass,
  spellIntervalNotes,
} from './theory.js';
import { GuitarSynth } from './synth.js';
import {
  DEFAULT_SETTINGS,
  VALID_MODES,
  createEmptyAnalytics,
  getFretStat,
  getFretWeaknessWeight,
  getIntervalWeaknessWeight,
  getTodayReps,
  getTopIntervalConfusions,
  loadAnalytics,
  loadSettings,
  normalizeAnalytics,
  pickWeightedItem,
  recordIntervalConfusion,
  recordPracticeAttempt,
  sanitizeSettings,
  saveAnalytics,
  saveSettings,
} from './storage.js';
import { WakeLockManager } from './wakelock.js';
import { drawFretboardSvg, fitSvgToBox } from './fretboard.js';
import { SandboxController } from './sandbox.js';

// =========================================================
// VIEWPORT HEIGHT GUARD & ORIENTATION DETECTION
// =========================================================
function syncViewportHeight() {
  const vvH = window.visualViewport ? window.visualViewport.height : 0;
  const winH = window.innerHeight || 0;
  const validH = vvH >= 220 ? vvH : winH >= 220 ? winH : 0;

  if (validH > 0) {
    document.documentElement.style.setProperty('--app-h', `${Math.floor(validH)}px`);
  } else {
    document.documentElement.style.removeProperty('--app-h');
  }
}

function isVerticalLayout() {
  const w = (window.visualViewport && window.visualViewport.width >= 200)
    ? window.visualViewport.width
    : window.innerWidth;
  const h = (window.visualViewport && window.visualViewport.height >= 200)
    ? window.visualViewport.height
    : window.innerHeight;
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

function pulseHaptic(ms = 12) {
  if (settings.hapticsEnabled && typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
    try {
      navigator.vibrate(ms);
    } catch {
      // Ignore unsupported haptic errors
    }
  }
}

// =========================================================
// APPLICATION STATE
// =========================================================
const synth = new GuitarSynth();
let settings = loadSettings();
let analytics = loadAnalytics();

let currentView = 'menu'; // 'menu' | 'drill' | 'heatmap'
let activeDrillMode = null;
let drawerOpen = false;
let progressFilter = 'all'; // 'all' | 'notes' | 'intervals' | 'triads' | 'confusions'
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
let activeHighlightStrings = null;

let proState = {
  step: 1,
  rootPc: null,
  targetPc: null,
  semitones: null,
  checks: null,
};

let triadSelections = [];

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
  wakeLockIndicator: document.getElementById('wakeLockIndicator'),
  soundToggleBtn: document.getElementById('soundToggleBtn'),
  openSettingsBtn: document.getElementById('openSettingsBtn'),

  menuView: document.getElementById('menuView'),
  menuEnvBadge: document.getElementById('menuEnvBadge'),
  menuDailyBadge: document.getElementById('menuDailyBadge'),
  startIdentifyBtn: document.getElementById('startIdentifyBtn'),
  startFindBtn: document.getElementById('startFindBtn'),
  startIntervalIdentifyBtn: document.getElementById('startIntervalIdentifyBtn'),
  startIntervalFindBtn: document.getElementById('startIntervalFindBtn'),
  startIntervalProBtn: document.getElementById('startIntervalProBtn'),
  startTriadBtn: document.getElementById('startTriadBtn'),
  openSandboxBtn: document.getElementById('openSandboxBtn'),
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
  sandboxView: document.getElementById('sandboxView'),
  sandboxFit: document.getElementById('sandboxFit'),
  heatmapSummary: document.getElementById('heatmapSummary'),
  heatmapInspect: document.getElementById('heatmapInspect'),
  heatmapLegend: document.getElementById('heatmapLegend'),
  progressFilterBar: document.getElementById('progressFilterBar'),
  heatmapBoardCard: document.getElementById('heatmapBoardCard'),
  heatmapFit: document.getElementById('heatmapFit'),
  heatmapSvg: document.getElementById('heatmapSvg'),
  confusionPanel: document.getElementById('confusionPanel'),
  confusionList: document.getElementById('confusionList'),
  intervalStatsGrid: document.getElementById('intervalStatsGrid'),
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
  settingTriadHighlight: document.getElementById('settingTriadHighlight'),
  settingProBlind: document.getElementById('settingProBlind'),
  settingDailyGoal: document.getElementById('settingDailyGoal'),
  settingSmartDrilling: document.getElementById('settingSmartDrilling'),
  settingWakeLock: document.getElementById('settingWakeLock'),
  settingSpecifyString: document.getElementById('settingSpecifyString'),
  settingLeftHanded: document.getElementById('settingLeftHanded'),
  settingSound: document.getElementById('settingSound'),
  settingHaptics: document.getElementById('settingHaptics'),
  settingAutoAdvance: document.getElementById('settingAutoAdvance'),
  settingsBackupBtn: document.getElementById('settingsBackupBtn'),
  settingsRestoreBtn: document.getElementById('settingsRestoreBtn'),
  settingsResetAnalyticsBtn: document.getElementById('settingsResetAnalyticsBtn'),
};

const wakeLock = new WakeLockManager((isActive) => {
  el.wakeLockIndicator.classList.toggle('hidden', !isActive);
});

const sandbox = new SandboxController({
  synth,
  getSettings: () => settings,
  getActiveFretRange,
  onTabNavigate: (tab) => {
    const targetHash = buildHash('sandbox', settings.mode, drawerOpen, tab);
    if (window.location.hash !== targetHash) {
      window.location.hash = targetHash;
    }
  },
  pulseHaptic,
});


// =========================================================
// PURE HASH-BASED NAVIGATION ROUTER
// Uses real URL hashes (#menu, #drill/<mode>, #progress,
// .../settings) and ZERO history.back()/history.go() calls.
// =========================================================
function parseHash(rawHash = window.location.hash) {
  const clean = String(rawHash || '').replace(/^#\/?/, '').trim();
  if (!clean || clean === 'menu') {
    return { view: 'menu', mode: settings.mode, sandboxTab: sandbox.getTab(), drawer: false };
  }
  if (clean === 'menu/settings') {
    return { view: 'menu', mode: settings.mode, sandboxTab: sandbox.getTab(), drawer: true };
  }
  if (clean === 'progress') {
    return { view: 'heatmap', mode: settings.mode, sandboxTab: sandbox.getTab(), drawer: false };
  }
  if (clean === 'progress/settings') {
    return { view: 'heatmap', mode: settings.mode, sandboxTab: sandbox.getTab(), drawer: true };
  }
  const parts = clean.split('/');
  if (parts[0] === 'sandbox') {
    if (parts[1] === 'settings') {
      return { view: 'sandbox', mode: settings.mode, sandboxTab: sandbox.getTab(), drawer: true };
    }
    const sandboxTab = parts[1] === 'scale' ? 'scale' : (parts[1] === 'chord' ? 'chord' : sandbox.getTab());
    const drawer = parts[2] === 'settings';
    return { view: 'sandbox', mode: settings.mode, sandboxTab, drawer };
  }
  if (parts[0] === 'drill') {
    const mode = VALID_MODES.includes(parts[1]) ? parts[1] : settings.mode;
    const drawer = parts[2] === 'settings';
    return { view: 'drill', mode, sandboxTab: sandbox.getTab(), drawer };
  }
  return { view: 'menu', mode: settings.mode, sandboxTab: sandbox.getTab(), drawer: false };
}

function buildHash(view, mode, drawer, sandboxTab = sandbox.getTab()) {
  let base = '#menu';
  if (view === 'drill') {
    base = `#drill/${VALID_MODES.includes(mode) ? mode : 'identify'}`;
  } else if (view === 'heatmap') {
    base = '#progress';
  } else if (view === 'sandbox') {
    base = `#sandbox/${sandboxTab === 'scale' ? 'scale' : 'chord'}`;
  }
  return drawer ? `${base}/settings` : base;
}

function setDrawerVisible(open) {
  drawerOpen = Boolean(open);
  if (drawerOpen) populateSettingsUI();
  el.settingsBackdrop.classList.toggle('hidden', !drawerOpen);
  el.settingsDrawer.classList.toggle('hidden', !drawerOpen);
}

function updateMenuBadges() {
  const { minFret, maxFret, vertical } = getActiveFretRange();
  const orientLabel = vertical ? 'Portrait' : 'Landscape';
  const accLabels = {
    natural: 'Natural',
    both: 'Sharps & Flats',
    sharps: 'Sharps',
    flats: 'Flats',
  };
  el.menuEnvBadge.textContent = `${orientLabel} · ${minFret}–${maxFret} · ${accLabels[settings.accidentalMode]}`;

  const repsToday = getTodayReps(analytics);
  const goal = settings.dailyGoal || 30;
  el.menuDailyBadge.textContent = `Today: ${repsToday}/${goal}`;
  el.menuDailyBadge.classList.toggle('goal-met', repsToday >= goal);
}

function applyRoute(route) {
  const prevView = currentView;
  currentView = route.view;
  syncViewportHeight();

  // Toggle primary views
  el.menuView.classList.toggle('hidden', route.view !== 'menu');
  el.drillView.classList.toggle('hidden', route.view !== 'drill');
  el.heatmapView.classList.toggle('hidden', route.view !== 'heatmap');
  el.sandboxView.classList.toggle('hidden', route.view !== 'sandbox');

  el.backToMenuBtn.classList.toggle('hidden', route.view === 'menu');
  el.topbarBrand.classList.toggle('hidden', route.view !== 'menu');
  el.topbarStats.classList.toggle('hidden', route.view !== 'drill');

  // Toggle Settings drawer
  setDrawerVisible(route.drawer);

  if (route.view === 'menu') {
    clearAutoAdvance();
    synth.stopPending();
    wakeLock.setEnabled(false);
    activeDrillMode = null;
    el.topbarTitle.textContent = 'SingingBlade';
    updateMenuBadges();
  } else if (route.view === 'drill') {
    const modeChanged = prevView !== 'drill' || activeDrillMode !== route.mode || !currentQuestion;
    if (settings.mode !== route.mode) {
      settings.mode = route.mode;
      saveSettings(settings);
    }
    if (settings.wakeLockEnabled) wakeLock.setEnabled(true);

    if (modeChanged) {
      activeDrillMode = route.mode;
      pickNextQuestion();
    } else {
      renderDrillFretboard();
    }
    requestAnimationFrame(() => fitSvgToBox(el.fretboardSvg, el.fretboardFit, viewBoxes.drill));
  } else if (route.view === 'heatmap') {
    clearAutoAdvance();
    synth.stopPending();
    wakeLock.setEnabled(false);
    activeDrillMode = null;
    renderProgressView();
    requestAnimationFrame(() => {
      if (progressFilter !== 'confusions') {
        fitSvgToBox(el.heatmapSvg, el.heatmapFit, viewBoxes.heat);
      }
    });
  } else if (route.view === 'sandbox') {
    clearAutoAdvance();
    synth.stopPending();
    activeDrillMode = null;
    if (settings.wakeLockEnabled) wakeLock.setEnabled(true);
    sandbox.setTab(route.sandboxTab || sandbox.getTab(), { syncHash: false });
    requestAnimationFrame(() => sandbox.fitSvg());
  }
}

function navigateTo(view, mode = settings.mode, drawer = false, sandboxTab = sandbox.getTab()) {
  const targetHash = buildHash(view, mode, drawer, sandboxTab);
  if (window.location.hash !== targetHash) {
    window.location.hash = targetHash;
  }
  applyRoute(parseHash(targetHash));
}

function showMenu() {
  navigateTo('menu', settings.mode, false);
}

function startMode(mode) {
  synth.ensureContext();
  navigateTo('drill', mode, false);
}

function showHeatmap() {
  navigateTo('heatmap', settings.mode, false);
}

function showSandbox() {
  synth.ensureContext();
  navigateTo('sandbox', settings.mode, false, sandbox.getTab());
}

function openDrawer() {
  if (drawerOpen) return;
  navigateTo(currentView, settings.mode, true);
}

function closeDrawer() {
  if (!drawerOpen) return;
  navigateTo(currentView, settings.mode, false);
}

function syncFromCurrentHash() {
  applyRoute(parseHash(window.location.hash));
}

// =========================================================
// DRILL FRETBOARD HELPER
// =========================================================
function renderDrillFretboard() {
  const range = getActiveFretRange();
  drawFretboardSvg(el.fretboardSvg, {
    idPrefix: 'drill',
    tuningKey: settings.tuning,
    accidentalMode: settings.accidentalMode,
    activeStrings: settings.activeStrings,
    leftHanded: settings.leftHanded,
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
// PROGRESS VIEW: MODE-FILTERED HEATMAP & CONFUSION MATRIX
// =========================================================
function getHeatmapDotStyle(rec) {
  if (!rec || rec.attempts === 0) {
    return {
      color: 'rgba(111, 94, 120, 0.3)',
      stroke: 'rgba(216, 238, 238, 0.25)',
      textColor: 'rgba(216, 238, 238, 0.45)',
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

function renderProgressView() {
  el.progressFilterBar.querySelectorAll('.seg-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.filter === progressFilter);
  });

  const showConfusions = progressFilter === 'confusions';
  el.heatmapBoardCard.classList.toggle('hidden', showConfusions);
  el.heatmapLegend.classList.toggle('hidden', showConfusions);
  el.confusionPanel.classList.toggle('hidden', !showConfusions);

  if (showConfusions) {
    renderConfusionPanel();
  } else {
    renderFilteredHeatmap(progressFilter);
  }
}

function renderFilteredHeatmap(category) {
  const range = getActiveFretRange();
  const tuning = TUNINGS[settings.tuning];
  const markers = [];

  let totalAttempts = 0;
  let totalCorrect = 0;
  let practicedSpots = 0;

  for (let s = 0; s < tuning.midis.length; s++) {
    for (let f = range.minFret; f <= range.maxFret; f++) {
      const rec = getFretStat(analytics, settings.tuning, s, f, category);
      if (rec && rec.attempts > 0) {
        totalAttempts += rec.attempts;
        totalCorrect += rec.correct;
        practicedSpots += 1;
      }
      markers.push({
        stringIndex: s,
        fret: f,
        ...getHeatmapDotStyle(rec),
      });
    }
  }

  const catLabels = { all: 'All', notes: 'Notes', intervals: 'Intervals', triads: 'Triads' };
  const totalSpots = tuning.midis.length * (range.maxFret - range.minFret + 1);
  if (totalAttempts > 0) {
    const overallAcc = Math.round((totalCorrect / totalAttempts) * 100);
    el.heatmapSummary.textContent = `${catLabels[category]} (${range.minFret}–${range.maxFret}) · ${overallAcc}% · ${practicedSpots}/${totalSpots}`;
  } else {
    el.heatmapSummary.textContent = `${catLabels[category]} (${range.minFret}–${range.maxFret}) · No reps yet`;
  }

  drawFretboardSvg(el.heatmapSvg, {
    idPrefix: 'heat',
    tuningKey: settings.tuning,
    accidentalMode: settings.accidentalMode,
    activeStrings: settings.activeStrings,
    leftHanded: settings.leftHanded,
    minFret: range.minFret,
    maxFret: range.maxFret,
    vertical: range.vertical,
    markers,
    onFretClick: (s, fret) => {
      pulseHaptic(10);
      const midi = tuning.midis[s] + fret;
      if (settings.soundEnabled) synth.playMidi(midi);

      const sInfo = getStringInfo(tuning.midis, s, settings.accidentalMode);
      const noteName = formatMidiNote(midi, settings.accidentalMode === 'natural' ? 'both' : settings.accidentalMode);
      const rec = getFretStat(analytics, settings.tuning, s, fret, category);

      if (!rec || rec.attempts === 0) {
        el.heatmapInspect.textContent = `${sInfo.promptLabel} · Fret ${fret} (${noteName}) — no ${catLabels[category].toLowerCase()} reps yet`;
      } else {
        const acc = Math.round((rec.correct / rec.attempts) * 100);
        const avgSec = (rec.totalMs / rec.attempts / 1000).toFixed(1);
        el.heatmapInspect.textContent = `${sInfo.promptLabel} · Fret ${fret} (${noteName}) · ${acc}% (${rec.correct}/${rec.attempts}) · ${avgSec}s`;
      }
    },
    viewBoxTarget: viewBoxes.heat,
  });

  fitSvgToBox(el.heatmapSvg, el.heatmapFit, viewBoxes.heat);
}

function renderConfusionPanel() {
  const topConfusions = getTopIntervalConfusions(analytics, 6);
  const totalIntAttempts = Object.values(analytics.intervals || {}).reduce((acc, r) => acc + (r.attempts || 0), 0);
  const totalIntCorrect = Object.values(analytics.intervals || {}).reduce((acc, r) => acc + (r.correct || 0), 0);

  el.heatmapSummary.textContent = totalIntAttempts > 0
    ? `Interval Accuracy · ${Math.round((totalIntCorrect / totalIntAttempts) * 100)}% (${totalIntCorrect}/${totalIntAttempts})`
    : 'Interval Stats · Practice intervals to populate';
  el.heatmapInspect.textContent = 'Tracks exact mistakes across Identify Interval & Interval Pro.';

  el.confusionList.innerHTML = '';
  if (topConfusions.length === 0) {
    const p = document.createElement('p');
    p.className = 'empty-note';
    p.textContent = 'No interval confusions logged yet — nice and clean!';
    el.confusionList.append(p);
  } else {
    for (const item of topConfusions) {
      const aDef = getIntervalBySemitones(item.actual);
      const gDef = getIntervalBySemitones(item.guessed);
      const row = document.createElement('div');
      row.className = 'confusion-row';
      row.innerHTML = `
        <span class="confusion-pair">Played <strong>${aDef?.short || item.actual}</strong> → guessed <strong>${gDef?.short || item.guessed}</strong></span>
        <span class="confusion-count">${item.count}×</span>
      `;
      el.confusionList.append(row);
    }
  }

  el.intervalStatsGrid.innerHTML = '';
  for (const item of INTERVALS) {
    const rec = analytics.intervals?.[String(item.semitones)];
    const card = document.createElement('div');
    card.className = 'int-stat-card';
    let valText = '—';

    if (rec && rec.attempts > 0) {
      const acc = rec.correct / rec.attempts;
      valText = `${Math.round(acc * 100)}% (${rec.attempts})`;
      if (acc >= 0.85) card.classList.add('st-good');
      else if (acc >= 0.65) card.classList.add('st-mid');
      else card.classList.add('st-weak');
    }

    card.innerHTML = `<span class="int-stat-name">${item.short}</span><span class="int-stat-val">${valText}</span>`;
    el.intervalStatsGrid.append(card);
  }
}

// =========================================================
// BACKUP & RESTORE JSON
// =========================================================
function exportBackupJson() {
  const payload = {
    app: 'SingingBlade',
    version: '4.0',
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
        settings = sanitizeSettings(parsed.settings);
        saveSettings(settings);
      }
      if (parsed.analytics && typeof parsed.analytics === 'object') {
        analytics = normalizeAnalytics(parsed.analytics);
        saveAnalytics(analytics);
      }
      populateSettingsUI();
      updateMenuBadges();
      if (currentView === 'heatmap') {
        renderProgressView();
        el.heatmapInspect.textContent = 'Backup restored successfully!';
      } else if (currentView === 'drill') {
        pickNextQuestion();
      } else if (currentView === 'sandbox') {
        sandbox.render();
      }
    } catch {
      alert('Could not restore backup — please choose a valid SingingBlade JSON file.');
    }
  };
  reader.readAsText(file);
}

function clearAnalyticsHistory() {
  if (!window.confirm('Clear all saved fretboard heatmap, interval stats, and daily history?')) return;
  analytics = createEmptyAnalytics();
  saveAnalytics(analytics);
  updateMenuBadges();
  if (currentView === 'heatmap') {
    renderProgressView();
    el.heatmapInspect.textContent = 'Analytics history cleared.';
  }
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

function getChromaticAccMode() {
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

function logAnalyticsOnce(isFirstTryCorrect, fretPositions = [], intervalSemitones = null) {
  if (analyticsLoggedForQuestion) return;
  analyticsLoggedForQuestion = true;

  recordPracticeAttempt(analytics, {
    tuning: settings.tuning,
    mode: settings.mode,
    isFirstTryCorrect,
    elapsedMs: performance.now() - questionStartTime,
    fretPositions,
    intervalSemitones,
  });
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

  const candidate = pickWeightedItem(filtered, settings.smartDrilling, (pos) =>
    getFretWeaknessWeight(analytics, settings.tuning, pos.stringIndex, pos.fret)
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
  pulseHaptic(10);
  const targetPc = currentQuestion.pitchClass;
  const noteName = formatPitchClass(targetPc, settings.accidentalMode);

  if (guessedPc === targetPc) {
    isLocked = true;
    buttonEl.classList.add('correct');
    recordSessionOutcome();
    logAnalyticsOnce(!questionFailedOnce, [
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
    logAnalyticsOnce(false, [
      { stringIndex: currentQuestion.stringIndex, fret: currentQuestion.fret },
    ]);
    buttonEl.classList.add('wrong');
    setFeedback(`Not ${formatPitchClass(guessedPc, settings.accidentalMode)} — try again`, 'is-wrong');
  }
}

// ---------- INTERVAL MODES ----------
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

  const chosenSemitones = pickWeightedItem(semitoneCandidates, settings.smartDrilling, (s) =>
    getIntervalWeaknessWeight(analytics, s)
  );
  const pairs = poolMap.get(chosenSemitones);

  let pairCandidates = pairs;
  if (pairs.length > 1 && currentQuestion?.root) {
    const diffRoot = pairs.filter(
      (p) => !(p.root.stringIndex === currentQuestion.root.stringIndex && p.root.fret === currentQuestion.root.fret)
    );
    if (diffRoot.length > 0) pairCandidates = diffRoot;
  }

  const pair = pickWeightedItem(pairCandidates, settings.smartDrilling, (p) => {
    const w1 = getFretWeaknessWeight(analytics, settings.tuning, p.root.stringIndex, p.root.fret);
    const w2 = getFretWeaknessWeight(analytics, settings.tuning, p.target.stringIndex, p.target.fret);
    return (w1 + w2) / 2;
  });

  const intervalDef = getIntervalBySemitones(pair.semitones);
  const spelled = spellIntervalNotes(pair.root.midi, pair.signedSemitones, settings.accidentalMode);
  const dirWord = pair.direction === 'asc' ? 'above' : 'below';
  const dirTag = pair.direction === 'asc' ? 'Asc' : 'Desc';

  if (settings.mode === 'intervalIdentify') {
    currentQuestion = {
      type: 'intervalIdentify',
      root: pair.root,
      target: pair.target,
      semitones: pair.semitones,
      signedSemitones: pair.signedSemitones,
      direction: pair.direction,
      spelled,
    };

    el.promptTarget.textContent = `Identify Interval · ${dirTag} (R → ?)`;
    activeConnector = { from: pair.root, to: pair.target, color: '#CC7044' };
    activeMarkers = [
      { stringIndex: pair.root.stringIndex, fret: pair.root.fret, color: '#EAAA67', label: 'R' },
      { stringIndex: pair.target.stringIndex, fret: pair.target.fret, color: '#D8EEEE', label: '?' },
    ];
    renderDrillFretboard();
    if (settings.soundEnabled) synth.playInterval(pair.root.midi, pair.target.midi, 330, false);
  } else if (settings.mode === 'intervalFind') {
    currentQuestion = {
      type: 'intervalFind',
      root: pair.root,
      sampleTarget: pair.target,
      semitones: pair.semitones,
      signedSemitones: pair.signedSemitones,
      direction: pair.direction,
      expectedMidi: pair.root.midi + pair.signedSemitones,
      spelled,
    };

    el.promptTarget.textContent = `Find ${intervalDef.short} (${intervalDef.name}) ${dirWord} R (${spelled.rootName})`;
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
      spelled,
    };

    proState = { step: 1, rootPc: null, targetPc: null, semitones: null, checks: null };
    if (settings.proBlindMode) {
      activeConnector = null;
      activeMarkers = [
        { stringIndex: pair.root.stringIndex, fret: pair.root.fret, color: '#EAAA67', label: 'R' },
      ];
    } else {
      activeConnector = { from: pair.root, to: pair.target, color: '#CC7044' };
      activeMarkers = [
        { stringIndex: pair.root.stringIndex, fret: pair.root.fret, color: '#EAAA67', label: 'R' },
        { stringIndex: pair.target.stringIndex, fret: pair.target.fret, color: '#D8EEEE', label: '2' },
      ];
    }
    renderDrillFretboard();
    if (settings.soundEnabled) synth.playInterval(pair.root.midi, pair.target.midi, 330, true);
  }
}

function handleIntervalGuess(guessedSemitones, buttonEl) {
  if (!currentQuestion || currentQuestion.type !== 'intervalIdentify' || isLocked) return;

  synth.ensureContext();
  pulseHaptic(10);
  const targetDef = getIntervalBySemitones(currentQuestion.semitones);
  const guessedDef = getIntervalBySemitones(guessedSemitones);

  if (guessedSemitones === currentQuestion.semitones) {
    isLocked = true;
    buttonEl.classList.add('correct');
    recordSessionOutcome();
    logAnalyticsOnce(!questionFailedOnce, [currentQuestion.root, currentQuestion.target], currentQuestion.semitones);

    const { rootName, targetName } = currentQuestion.spelled;
    activeConnector = { from: currentQuestion.root, to: currentQuestion.target, color: '#34d399' };
    activeMarkers = [
      { stringIndex: currentQuestion.root.stringIndex, fret: currentQuestion.root.fret, color: '#EAAA67', label: rootName },
      { stringIndex: currentQuestion.target.stringIndex, fret: currentQuestion.target.fret, color: '#34d399', label: targetDef.short },
    ];
    renderDrillFretboard();
    setFeedback(`Correct! ${targetDef.name} (${rootName} → ${targetName})`, 'is-correct');

    if (settings.soundEnabled) synth.playInterval(currentQuestion.root.midi, currentQuestion.target.midi, 180, true);
    scheduleAutoAdvance();
  } else {
    questionFailedOnce = true;
    logAnalyticsOnce(false, [currentQuestion.root, currentQuestion.target], currentQuestion.semitones);
    recordIntervalConfusion(analytics, currentQuestion.semitones, guessedSemitones);
    buttonEl.classList.add('wrong');
    setFeedback(`Not ${guessedDef.name} — try again`, 'is-wrong');
  }
}

// ---------- INTERVAL PRO (3 STEPS + CONFIRMATION) ----------
function renderIntervalProUI() {
  hideAllBottomControls();
  if (!currentQuestion || currentQuestion.type !== 'intervalPro') return;

  el.proStepper.classList.remove('hidden');
  const accMode = getChromaticAccMode();
  const dirTag = currentQuestion.direction === 'asc' ? 'Asc' : 'Desc';
  const blindTag = settings.proBlindMode ? ' · Ear' : '';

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
    el.promptTarget.textContent = `Interval Pro (${dirTag}${blindTag}) · Step 1/3: Root (R)`;
    el.answerKeypad.classList.remove('hidden');
    renderNoteButtonsIntoKeypad(accMode, proState.rootPc, (pc) => {
      if (isLocked) return;
      synth.ensureContext();
      pulseHaptic(8);
      proState.rootPc = pc;
      if (proState.checks) proState.checks.root = pc === currentQuestion.root.pitchClass;
      if (proState.targetPc === null) proState.step = 2;
      else if (proState.semitones === null) proState.step = 3;
      else proState.step = 4;
      renderIntervalProUI();
    });
  } else if (proState.step === 2) {
    el.promptTarget.textContent = `Interval Pro (${dirTag}${blindTag}) · Step 2/3: 2nd Note`;
    el.answerKeypad.classList.remove('hidden');
    renderNoteButtonsIntoKeypad(accMode, proState.targetPc, (pc) => {
      if (isLocked) return;
      synth.ensureContext();
      pulseHaptic(8);
      proState.targetPc = pc;
      if (proState.checks) proState.checks.target = pc === currentQuestion.target.pitchClass;
      if (proState.semitones === null) proState.step = 3;
      else proState.step = 4;
      renderIntervalProUI();
    });
  } else if (proState.step === 3) {
    el.promptTarget.textContent = `Interval Pro (${dirTag}${blindTag}) · Step 3/3: Interval`;
    el.answerKeypad.classList.remove('hidden');
    renderIntervalButtonsIntoKeypad(proState.semitones, (semi) => {
      if (isLocked) return;
      synth.ensureContext();
      pulseHaptic(8);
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
      { k: 'Root', v: rootText },
      { k: '2nd', v: targetText },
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
  pulseHaptic(14);
  const rootOk = proState.rootPc === currentQuestion.root.pitchClass;
  const targetOk = proState.targetPc === currentQuestion.target.pitchClass;
  const intervalOk = proState.semitones === currentQuestion.semitones;

  proState.checks = { root: rootOk, target: targetOk, interval: intervalOk };
  const { rootName, targetName } = currentQuestion.spelled;
  const trueInt = getIntervalBySemitones(currentQuestion.semitones);

  if (rootOk && targetOk && intervalOk) {
    isLocked = true;
    recordSessionOutcome();
    logAnalyticsOnce(!questionFailedOnce, [currentQuestion.root, currentQuestion.target], currentQuestion.semitones);

    activeConnector = { from: currentQuestion.root, to: currentQuestion.target, color: '#34d399' };
    activeMarkers = [
      { stringIndex: currentQuestion.root.stringIndex, fret: currentQuestion.root.fret, color: '#34d399', label: rootName },
      { stringIndex: currentQuestion.target.stringIndex, fret: currentQuestion.target.fret, color: '#34d399', label: targetName },
    ];
    renderDrillFretboard();
    renderIntervalProUI();
    setFeedback(`Nailed it! ${rootName} → ${targetName} (${trueInt.name})`, 'is-correct');

    if (settings.soundEnabled) synth.playInterval(currentQuestion.root.midi, currentQuestion.target.midi, 200, true);
    scheduleAutoAdvance();
  } else {
    questionFailedOnce = true;
    logAnalyticsOnce(false, [currentQuestion.root, currentQuestion.target], currentQuestion.semitones);
    if (!intervalOk) recordIntervalConfusion(analytics, currentQuestion.semitones, proState.semitones);

    const wrongParts = [];
    if (!rootOk) wrongParts.push('Root');
    if (!targetOk) wrongParts.push('2nd Note');
    if (!intervalOk) wrongParts.push('Interval');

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
    setFeedback('Enable 3 adjacent strings or widen range in ⚙️ Settings');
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

  const chosen = pickWeightedItem(candidates, settings.smartDrilling, (q) => {
    const ws = q.sampleVoicing.map((p) =>
      getFretWeaknessWeight(analytics, settings.tuning, p.stringIndex, p.fret)
    );
    return (ws[0] + ws[1] + ws[2]) / 3;
  });

  currentQuestion = { type: 'triadTrainer', ...chosen };
  triadSelections = [];
  activeHighlightStrings = settings.triadHighlightStrings ? new Set(chosen.stringSet) : null;
  activeMarkers = [];
  el.triadShowBtn.classList.add('hidden');

  const tuning = TUNINGS[settings.tuning];
  const rootName = chosen.spelledNames[0];
  const qDef = getTriadQuality(chosen.qualityKey);
  const invDef = getTriadInversion(chosen.inversionKey);
  const strLabel = formatStringSetLabel(tuning.midis, chosen.stringSet, settings.accidentalMode);

  el.promptTarget.textContent = `${rootName} ${qDef.name} · ${invDef.short} · ${strLabel}`;
  setFeedback('Tap 3 frets on the requested strings, then hit Confirm');
  renderDrillFretboard();
  updateTriadActionBar();
}

function spellTriadToneForPc(pc, question) {
  const idx = question.tonePcs.indexOf(pc);
  if (idx !== -1 && question.spelledNames?.[idx]) return question.spelledNames[idx];
  return formatPitchClass(pc, getChromaticAccMode());
}

function updateTriadActionBar() {
  const count = triadSelections.length;
  const tuning = TUNINGS[settings.tuning];
  const accMode = getChromaticAccMode();

  if (count === 0) {
    el.triadStatusText.textContent = 'Selected: 0/3 frets';
  } else {
    const labels = [...triadSelections]
      .sort((a, b) => a.stringIndex - b.stringIndex)
      .map((p) => {
        const sNum = tuning.midis.length - p.stringIndex;
        const pc = midiToPitchClass(tuning.midis[p.stringIndex] + p.fret);
        const note = currentQuestion ? spellTriadToneForPc(pc, currentQuestion) : formatPitchClass(pc, accMode);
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

  const exactIdx = triadSelections.findIndex((p) => p.stringIndex === stringIndex && p.fret === fret);
  if (exactIdx !== -1) {
    triadSelections.splice(exactIdx, 1);
    setFeedback('');
    renderTriadSelectionMarkers();
    return;
  }

  const sameStrIdx = triadSelections.findIndex((p) => p.stringIndex === stringIndex);
  if (sameStrIdx !== -1) {
    triadSelections[sameStrIdx] = { stringIndex, fret };
  } else if (triadSelections.length < 3) {
    triadSelections.push({ stringIndex, fret });
  } else {
    setFeedback('3 frets selected — tap a dot to adjust/remove or Clear', 'is-wrong');
    return;
  }

  if (!new Set(currentQuestion.stringSet).has(stringIndex)) {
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

  pulseHaptic(14);
  const tuning = TUNINGS[settings.tuning];
  const result = evaluateTriadSelection(triadSelections, currentQuestion, tuning.midis);
  const rootName = currentQuestion.spelledNames[0];
  const qDef = getTriadQuality(currentQuestion.qualityKey);

  if (settings.soundEnabled && result.notes) {
    synth.playChord(result.notes.map((n) => n.midi), 65);
  }

  if (result.ok) {
    isLocked = true;
    recordSessionOutcome();
    logAnalyticsOnce(!questionFailedOnce, result.notes);
    el.triadShowBtn.classList.add('hidden');

    const actualInv = getTriadInversion(result.actualInvKey);
    const noteNames = result.notes.map((n) => spellTriadToneForPc(n.pitchClass, currentQuestion));

    activeMarkers = result.notes.map((n, i) => ({
      stringIndex: n.stringIndex,
      fret: n.fret,
      color: i === 0 ? '#EAAA67' : '#34d399',
      label: spellTriadToneForPc(n.pitchClass, currentQuestion),
    }));
    renderDrillFretboard();
    updateTriadActionBar();
    setFeedback(`Correct! ${rootName} ${qDef.name} (${actualInv.short}: ${noteNames.join('–')})`, 'is-correct');
    scheduleAutoAdvance();
  } else {
    questionFailedOnce = true;
    logAnalyticsOnce(false, currentQuestion.sampleVoicing);
    el.triadShowBtn.classList.remove('hidden');

    const targetToneSet = new Set(currentQuestion.tonePcs);
    activeMarkers = result.notes.map((n) => {
      const validNote = n.onTargetString && targetToneSet.has(n.pitchClass);
      return {
        stringIndex: n.stringIndex,
        fret: n.fret,
        color: validNote ? '#EAAA67' : '#e05a47',
        textColor: validNote ? '#0c1322' : '#ffffff',
        label: spellTriadToneForPc(n.pitchClass, currentQuestion),
      };
    });
    renderDrillFretboard();

    if (result.reason === 'strings') {
      const strLabel = formatStringSetLabel(tuning.midis, currentQuestion.stringSet, settings.accidentalMode);
      setFeedback(`Wrong strings — place 1 note each on ${strLabel}`, 'is-wrong');
    } else if (result.reason === 'tones') {
      const played = result.notes.map((n) => spellTriadToneForPc(n.pitchClass, currentQuestion)).join('–');
      const needed = currentQuestion.spelledNames.join('–');
      setFeedback(`Played ${played} — ${rootName} ${qDef.short} needs ${needed}`, 'is-wrong');
    } else if (result.reason === 'inversion') {
      const gotInv = getTriadInversion(result.actualInvKey);
      const wantInv = getTriadInversion(currentQuestion.inversionKey);
      const wantBass = currentQuestion.spelledNames[wantInv.bassToneIndex];
      setFeedback(`That's ${gotInv.short} — need ${wantInv.short} (${wantBass} in bass)`, 'is-wrong');
    }
  }
}

function handleTriadShowSolution() {
  if (!currentQuestion || currentQuestion.type !== 'triadTrainer') return;
  const voicing = currentQuestion.sampleVoicing;

  triadSelections = voicing.map((v) => ({ stringIndex: v.stringIndex, fret: v.fret }));
  activeMarkers = voicing.map((v, i) => ({
    stringIndex: v.stringIndex,
    fret: v.fret,
    color: i === 0 ? '#EAAA67' : '#D8EEEE',
    label: spellTriadToneForPc(v.pitchClass, currentQuestion),
  }));
  renderDrillFretboard();
  updateTriadActionBar();
  if (settings.soundEnabled) synth.playChord(voicing.map((v) => v.midi), 68);
  setFeedback('Sample voicing shown — tap Confirm or Next →');
}

// ---------- FRETBOARD CLICK DISPATCHER ----------
function handleFretClick(stringIndex, fret) {
  pulseHaptic(10);
  const tuning = TUNINGS[settings.tuning];
  const tappedMidi = tuning.midis[stringIndex] + fret;

  if (settings.soundEnabled) synth.playMidi(tappedMidi);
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
    logAnalyticsOnce(!questionFailedOnce, [{ stringIndex, fret }]);

    activeMarkers = [{ stringIndex, fret, color: '#34d399', label: tappedName }];
    renderDrillFretboard();
    setFeedback(`Nice! ${targetName} (fret ${fret})`, 'is-correct');
    scheduleAutoAdvance();
  } else {
    questionFailedOnce = true;
    logAnalyticsOnce(false, [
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

  if (!activeSet.has(stringIndex)) {
    setFeedback('That string is disabled in Settings', 'is-wrong');
    return;
  }

  if (tappedMidi === currentQuestion.expectedMidi) {
    isLocked = true;
    recordSessionOutcome();
    logAnalyticsOnce(!questionFailedOnce, [root, { stringIndex, fret }], currentQuestion.semitones);

    const { rootName, targetName } = currentQuestion.spelled;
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
  logAnalyticsOnce(false, [root, currentQuestion.sampleTarget], currentQuestion.semitones);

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
// ORIENTATION, RESIZE & BFCACHE RECOVERY
// =========================================================
function handleOrientationOrResize() {
  syncViewportHeight();
  const nowVertical = isVerticalLayout();

  if (nowVertical !== lastWasVertical) {
    lastWasVertical = nowVertical;
    updateMenuBadges();

    if (drawerOpen) populateRangeSettingsUI();

    if (currentView === 'heatmap') {
      renderProgressView();
    } else if (currentView === 'sandbox') {
      sandbox.render();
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

      if (outOfRange) pickNextQuestion();
      else renderDrillFretboard();
    }
  }

  requestAnimationFrame(() => {
    if (currentView === 'drill') fitSvgToBox(el.fretboardSvg, el.fretboardFit, viewBoxes.drill);
    if (currentView === 'heatmap' && progressFilter !== 'confusions') {
      fitSvgToBox(el.heatmapSvg, el.heatmapFit, viewBoxes.heat);
    }
    if (currentView === 'sandbox') sandbox.fitSvg();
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
  el.settingTriadHighlight.checked = settings.triadHighlightStrings;
  el.settingProBlind.checked = settings.proBlindMode;
  el.settingDailyGoal.value = String(settings.dailyGoal);
  el.settingSmartDrilling.checked = settings.smartDrilling;
  el.settingWakeLock.checked = settings.wakeLockEnabled;
  el.settingWakeLock.disabled = !wakeLock.isSupported();
  el.settingSpecifyString.checked = settings.specifyString;
  el.settingLeftHanded.checked = settings.leftHanded;
  el.settingSound.checked = settings.soundEnabled;
  el.settingHaptics.checked = settings.hapticsEnabled;
  el.settingAutoAdvance.checked = settings.autoAdvance;

  renderStringTogglePills();
  renderIntervalSettingsUI();
  renderTriadSettingsUI();
  updateSoundButtonIcon();
}

function updateSoundButtonIcon() {
  el.soundToggleBtn.textContent = settings.soundEnabled ? '🔊' : '🔇';
  el.settingSound.checked = settings.soundEnabled;
}

function applySettingsChange() {
  settings = sanitizeSettings(settings);
  saveSettings(settings);
  populateRangeSettingsUI();
  updateSoundButtonIcon();
  updateMenuBadges();

  if (currentView === 'drill') pickNextQuestion();
  else if (currentView === 'heatmap') renderProgressView();
  else if (currentView === 'sandbox') sandbox.render();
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

  // Mode menu & navigation
  el.startIdentifyBtn.addEventListener('click', () => startMode('identify'));
  el.startFindBtn.addEventListener('click', () => startMode('find'));
  el.startIntervalIdentifyBtn.addEventListener('click', () => startMode('intervalIdentify'));
  el.startIntervalFindBtn.addEventListener('click', () => startMode('intervalFind'));
  el.startIntervalProBtn.addEventListener('click', () => startMode('intervalPro'));
  el.startTriadBtn.addEventListener('click', () => startMode('triadTrainer'));
  el.openSandboxBtn.addEventListener('click', showSandbox);
  el.openHeatmapBtn.addEventListener('click', showHeatmap);
  el.menuSettingsBtn.addEventListener('click', openDrawer);
  el.backToMenuBtn.addEventListener('click', showMenu);

  // Topbar controls
  el.wakeLockIndicator.addEventListener('click', () => {
    settings.wakeLockEnabled = false;
    saveSettings(settings);
    wakeLock.setEnabled(false);
    el.settingWakeLock.checked = false;
  });

  el.soundToggleBtn.addEventListener('click', () => {
    settings.soundEnabled = !settings.soundEnabled;
    saveSettings(settings);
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
      synth.playInterval(currentQuestion.root.midi, currentQuestion.target.midi, 320, true);
    } else if (currentQuestion.type === 'intervalFind') {
      if (isLocked) synth.playInterval(currentQuestion.root.midi, currentQuestion.expectedMidi, 240, true);
      else synth.playMidi(currentQuestion.root.midi);
    } else if (currentQuestion.type === 'triadTrainer') {
      const tuning = TUNINGS[settings.tuning];
      if (triadSelections.length > 0) {
        synth.playChord(triadSelections.map((p) => tuning.midis[p.stringIndex] + p.fret), 65);
      } else {
        synth.playChord(currentQuestion.sampleVoicing.map((v) => v.midi), 68);
      }
    }
  });

  el.nextBtn.addEventListener('click', pickNextQuestion);

  // Interval Pro confirmation
  el.proEditBtn.addEventListener('click', () => {
    if (isLocked) return;
    proState.step = 1;
    renderIntervalProUI();
  });
  el.proConfirmBtn.addEventListener('click', handleIntervalProConfirm);

  // Triad Trainer actions
  el.triadClearBtn.addEventListener('click', () => {
    if (isLocked) return;
    triadSelections = [];
    setFeedback('');
    renderTriadSelectionMarkers();
  });
  el.triadConfirmBtn.addEventListener('click', handleTriadConfirm);
  el.triadShowBtn.addEventListener('click', handleTriadShowSolution);

  // Progress filter tabs
  el.progressFilterBar.querySelectorAll('.seg-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      progressFilter = btn.dataset.filter || 'all';
      renderProgressView();
    });
  });

  // Backup / Restore / Clear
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

  el.settingTriadHighlight.addEventListener('change', (e) => {
    settings.triadHighlightStrings = e.target.checked;
    saveSettings(settings);
    if (currentView === 'drill' && currentQuestion?.type === 'triadTrainer') {
      activeHighlightStrings = settings.triadHighlightStrings ? new Set(currentQuestion.stringSet) : null;
      renderDrillFretboard();
    }
  });

  el.settingProBlind.addEventListener('change', (e) => {
    settings.proBlindMode = e.target.checked;
    applySettingsChange();
  });

  el.settingDailyGoal.addEventListener('change', (e) => {
    settings.dailyGoal = Number(e.target.value);
    settings = sanitizeSettings(settings);
    saveSettings(settings);
    el.settingDailyGoal.value = String(settings.dailyGoal);
    updateMenuBadges();
  });

  el.settingSmartDrilling.addEventListener('change', (e) => {
    settings.smartDrilling = e.target.checked;
    saveSettings(settings);
  });

  el.settingWakeLock.addEventListener('change', (e) => {
    settings.wakeLockEnabled = e.target.checked;
    saveSettings(settings);
    if (currentView === 'drill' || currentView === 'sandbox') wakeLock.setEnabled(settings.wakeLockEnabled);
  });

  el.settingSpecifyString.addEventListener('change', (e) => {
    settings.specifyString = e.target.checked;
    applySettingsChange();
  });

  el.settingLeftHanded.addEventListener('change', (e) => {
    settings.leftHanded = e.target.checked;
    saveSettings(settings);
    if (currentView === 'drill') renderDrillFretboard();
    else if (currentView === 'heatmap') renderProgressView();
    else if (currentView === 'sandbox') sandbox.render();
  });

  el.settingSound.addEventListener('change', (e) => {
    settings.soundEnabled = e.target.checked;
    saveSettings(settings);
    updateSoundButtonIcon();
  });

  el.settingHaptics.addEventListener('change', (e) => {
    settings.hapticsEnabled = e.target.checked;
    saveSettings(settings);
  });

  el.settingAutoAdvance.addEventListener('change', (e) => {
    settings.autoAdvance = e.target.checked;
    saveSettings(settings);
  });

  el.resetSettingsBtn.addEventListener('click', () => {
    settings = structuredClone(DEFAULT_SETTINGS);
    populateSettingsUI();
    applySettingsChange();
  });

  // Hash routing + BFCache + Viewport + ResizeObserver reactivity
  window.addEventListener('hashchange', syncFromCurrentHash);
  window.addEventListener('popstate', syncFromCurrentHash);
  window.addEventListener('pageshow', () => {
    syncViewportHeight();
    syncFromCurrentHash();
    handleOrientationOrResize();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      syncViewportHeight();
      syncFromCurrentHash();
      requestAnimationFrame(() => {
        if (currentView === 'drill') fitSvgToBox(el.fretboardSvg, el.fretboardFit, viewBoxes.drill);
        if (currentView === 'heatmap' && progressFilter !== 'confusions') {
          fitSvgToBox(el.heatmapSvg, el.heatmapFit, viewBoxes.heat);
        }
        if (currentView === 'sandbox') sandbox.fitSvg();
      });
    }
  });
  window.addEventListener('resize', handleOrientationOrResize);
  window.addEventListener('orientationchange', () => {
    setTimeout(handleOrientationOrResize, 150);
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
      if (currentView === 'heatmap' && progressFilter !== 'confusions') {
        fitSvgToBox(el.heatmapSvg, el.heatmapFit, viewBoxes.heat);
      }
    });
    roHeat.observe(el.heatmapFit);

    const roSandbox = new ResizeObserver(() => {
      if (currentView === 'sandbox') sandbox.fitSvg();
    });
    roSandbox.observe(el.sandboxFit);
  }

  // Desktop keyboard shortcuts
  window.addEventListener('keydown', (e) => {
    if (drawerOpen) {
      if (e.key === 'Escape') closeDrawer();
      return;
    }
    if (currentView === 'sandbox') {
      if (e.key === 'r' || e.key === 'R') {
        if (sandbox.getTab() === 'chord') sandbox.playActiveChord(52);
        else sandbox.playActiveScale();
      }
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
if (!window.location.hash) {
  try {
    history.replaceState(null, '', '#menu');
  } catch {
    // Fallback if replaceState is unavailable
  }
}
populateSettingsUI();
updateStatsUI();
initEvents();
syncFromCurrentHash();
