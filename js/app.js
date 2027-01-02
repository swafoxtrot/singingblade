// =========================================================
// SINGINGBLADE v4.2 — MAIN APPLICATION COORDINATOR
// Pure Hash Router + Categorized Submenus + Practice Tools
// (Metronome, Root Drone, Virtual Capo, 60s Blitz) +
// Custom Tunings + Standard/Jazz Chord Progressions
// =========================================================
import {
  INTERVALS,
  INTERVAL_PRESETS,
  TRIAD_INVERSIONS,
  TRIAD_QUALITIES,
  TUNINGS,
  formatMidiNote,
  getEffectiveFretBounds,
  getStringInfo,
  resolveTuning,
} from './theory.js';
import { GuitarSynth } from './synth.js';
import { WakeLockManager } from './wakelock.js';
import {
  DEFAULT_SETTINGS,
  VALID_MODES,
  createEmptyStats,
  exportBackupJson,
  getBlitzBest,
  getCellMetrics,
  getDailyProgress,
  getTopIntervalConfusions,
  loadSettings,
  loadStats,
  parseBackupJson,
  recordBlitzResult,
  recordDailyRep,
  recordFretAttempt,
  sanitizeSettings,
  saveSettings,
  saveStats,
} from './storage.js';
import { drawFretboardSvg, fitSvgToBox } from './fretboard.js';
import { SandboxController } from './sandbox.js';

import {
  handleNoteFretTap,
  handleNoteKeypadGuess,
  pickNoteQuestion,
  renderNoteKeypad,
  replayNoteAudio,
} from './modes/notes.js';
import {
  handleIntervalFretTap,
  handleIntervalIdGuess,
  handleIntervalProConfirm,
  pickIntervalQuestion,
  renderIntervalKeypad,
  replayIntervalAudio,
} from './modes/intervals.js';
import {
  handleReverseTriadConfirm,
  handleTriadFretTap,
  pickTriadQuestion,
  renderReverseTriadKeypad,
  replayTriadAudio,
  resetTriadChain,
} from './modes/triads.js';
import {
  handleSeventhShellFretTap,
  pickSeventhShellQuestion,
  replaySeventhShellAudio,
} from './modes/chords7.js';
import {
  handleScaleIdGuess,
  pickScaleIdQuestion,
  renderScaleIdKeypad,
  replayScaleIdAudio,
} from './modes/scales.js';
import {
  handleProgressionFretTap,
  pickProgressionQuestion,
  renderProgressionControls,
  replayProgressionAudio,
  resetProgressionLoop,
} from './modes/progressions.js';

// =========================================================
// MENU CATEGORIES & MODE METADATA
// =========================================================
const MODE_LABELS = {
  identify: 'Name That Note',
  find: 'Note Finder',
  intervalId: 'Identify Interval',
  intervalFind: 'Interval Finder',
  intervalPro: 'Interval Pro',
  triad: 'Triad Trainer',
  reverseTriad: 'Reverse Triad ID',
  seventhShell: '7th Shell Voicings',
  scaleId: 'Scale / Mode ID',
  progressions: 'Chord Progressions',
};

const MENU_CATEGORIES = {
  notes: {
    title: '🎵 Notes',
    items: [
      { mode: 'identify', title: 'Name That Note', desc: 'A fret lights up — tap the matching note name.' },
      { mode: 'find', title: 'Note Finder', desc: 'Target note named — tap its fret on the neck.' },
    ],
  },
  intervals: {
    title: '📏 Intervals',
    items: [
      { mode: 'intervalId', title: 'Identify Interval', desc: 'Two dots connected — tap the interval (m2–P8).' },
      { mode: 'intervalFind', title: 'Interval Finder', desc: 'Root shown — tap any valid target interval fret.' },
      { mode: 'intervalPro', title: 'Interval Pro', desc: 'Confirm Root + Interval + Direction (Blind & Compound).' },
    ],
  },
  chords: {
    title: '🔺 Chords & Triads',
    items: [
      { mode: 'triad', title: 'Triad Trainer', desc: 'Build inversions, spread grips & voice-leading chains.' },
      { mode: 'reverseTriad', title: 'Reverse Triad ID', desc: 'Spot the 3-note triad — confirm Root + Quality + Inv.' },
      { mode: 'seventhShell', title: '7th Shell Voicings', desc: 'Build jazz R–3–7 and R–7–3 shell grips on the neck.' },
    ],
  },
  scales: {
    title: '🎼 Scales & Progressions',
    items: [
      { mode: 'scaleId', title: 'Scale / Mode ID', desc: 'See scale tones & hear the run — name the scale/mode.' },
      { mode: 'progressions', title: 'Chord Progressions', desc: 'Jazz & standard changes — guide tones (3rd/7th) & triads.' },
    ],
  },
};

// =========================================================
// STATE
// =========================================================
const synth = new GuitarSynth();
let settings = loadSettings();
let stats = loadStats();
let session = { correct: 0, total: 0, streak: 0 };

let currentView = 'menu';
let activeMenuCategory = null;
let activeDrillMode = null;
let drawerOpen = false;
let currentQuestion = null;
let questionStartMs = 0;
let questionFailedOnce = false;
let isLocked = false;
let autoAdvanceTimer = null;
let progressFilter = 'all';

// v4.2 Tools & Blitz State
let toolsOpen = false;
let droneMode = 'off'; // 'off' | 'auto' | 0..11
let blitzActive = false;
let blitzSecondsLeft = 60;
let blitzTimerInterval = null;
let blitzScore = 0;
let blitzTotal = 0;

// Custom tuning draft state
let customDraftMidis = [40, 45, 50, 55, 59, 64];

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
  wakeLockIndicator: document.getElementById('wakeLockIndicator'),
  blitzTimerChip: document.getElementById('blitzTimerChip'),
  blitzTimerText: document.getElementById('blitzTimerText'),
  statScore: document.getElementById('statScore'),
  statStreak: document.getElementById('statStreak'),
  resetStatsBtn: document.getElementById('resetStatsBtn'),
  soundToggleBtn: document.getElementById('soundToggleBtn'),
  openSettingsBtn: document.getElementById('openSettingsBtn'),

  menuView: document.getElementById('menuView'),
  menuDailyGoalBadge: document.getElementById('menuDailyGoalBadge'),
  menuEnvBadge: document.getElementById('menuEnvBadge'),
  menuCategoryView: document.getElementById('menuCategoryView'),
  quickResumeBtn: document.getElementById('quickResumeBtn'),
  quickResumeMode: document.getElementById('quickResumeMode'),
  menuSubmenuView: document.getElementById('menuSubmenuView'),
  submenuBackBtn: document.getElementById('submenuBackBtn'),
  submenuTitle: document.getElementById('submenuTitle'),
  submenuCards: document.getElementById('submenuCards'),
  openSandboxBtn: document.getElementById('openSandboxBtn'),
  openHeatmapBtn: document.getElementById('openHeatmapBtn'),
  menuSettingsBtn: document.getElementById('menuSettingsBtn'),

  drillView: document.getElementById('drillView'),
  promptStrip: document.getElementById('promptStrip'),
  promptTarget: document.getElementById('promptTarget'),
  feedbackInline: document.getElementById('feedbackInline'),
  replaySoundBtn: document.getElementById('replaySoundBtn'),
  toggleToolsBtn: document.getElementById('toggleToolsBtn'),
  nextBtn: document.getElementById('nextBtn'),
  practiceToolsPopover: document.getElementById('practiceToolsPopover'),
  toolMetroBtn: document.getElementById('toolMetroBtn'),
  toolBpmDown: document.getElementById('toolBpmDown'),
  toolBpmLabel: document.getElementById('toolBpmLabel'),
  toolBpmUp: document.getElementById('toolBpmUp'),
  toolDroneSelect: document.getElementById('toolDroneSelect'),
  toolCapoSelect: document.getElementById('toolCapoSelect'),
  toolBlitzBtn: document.getElementById('toolBlitzBtn'),

  fretboardFit: document.getElementById('fretboardFit'),
  fretboardSvg: document.getElementById('fretboardSvg'),
  answerKeypad: document.getElementById('answerKeypad'),
  finderHint: document.getElementById('finderHint'),

  heatmapView: document.getElementById('heatmapView'),
  progressFilterTabs: document.getElementById('progressFilterTabs'),
  progressSummaryText: document.getElementById('progressSummaryText'),
  progressSubText: document.getElementById('progressSubText'),
  heatmapCard: document.getElementById('heatmapCard'),
  heatmapFit: document.getElementById('heatmapFit'),
  heatmapSvg: document.getElementById('heatmapSvg'),
  confusionPanel: document.getElementById('confusionPanel'),
  confusionList: document.getElementById('confusionList'),
  backupExportBtn: document.getElementById('backupExportBtn'),
  backupImportBtn: document.getElementById('backupImportBtn'),
  resetAllStatsBtn: document.getElementById('resetAllStatsBtn'),
  restoreFileInput: document.getElementById('restoreFileInput'),

  sandboxView: document.getElementById('sandboxView'),
  sandboxFit: document.getElementById('sandboxFit'),

  settingsBackdrop: document.getElementById('settingsBackdrop'),
  settingsDrawer: document.getElementById('settingsDrawer'),
  closeSettingsBtn: document.getElementById('closeSettingsBtn'),
  doneSettingsBtn: document.getElementById('doneSettingsBtn'),
  resetSettingsBtn: document.getElementById('resetSettingsBtn'),

  settingTuning: document.getElementById('settingTuning'),
  toggleCustomTuningBtn: document.getElementById('toggleCustomTuningBtn'),
  deleteCustomTuningBtn: document.getElementById('deleteCustomTuningBtn'),
  customTuningEditor: document.getElementById('customTuningEditor'),
  customTuningName: document.getElementById('customTuningName'),
  customTuningStrings: document.getElementById('customTuningStrings'),
  saveCustomTuningBtn: document.getElementById('saveCustomTuningBtn'),
  settingCapo: document.getElementById('settingCapo'),

  rangeModeHint: document.getElementById('rangeModeHint'),
  settingMinFret: document.getElementById('settingMinFret'),
  settingMaxFret: document.getElementById('settingMaxFret'),
  rangePresetChips: document.getElementById('rangePresetChips'),
  settingStrings: document.getElementById('settingStrings'),
  settingAccidentals: document.getElementById('settingAccidentals'),

  settingIntervalDirection: document.getElementById('settingIntervalDirection'),
  settingIntervalPresets: document.getElementById('settingIntervalPresets'),
  settingIntervals: document.getElementById('settingIntervals'),
  settingIntervalProBlind: document.getElementById('settingIntervalProBlind'),
  settingIntervalProCompound: document.getElementById('settingIntervalProCompound'),

  settingTriadQualities: document.getElementById('settingTriadQualities'),
  settingTriadInversions: document.getElementById('settingTriadInversions'),
  settingTriadChainMode: document.getElementById('settingTriadChainMode'),
  settingTriadSpread: document.getElementById('settingTriadSpread'),
  settingTriadNoTrainingWheels: document.getElementById('settingTriadNoTrainingWheels'),

  settingDailyGoal: document.getElementById('settingDailyGoal'),
  settingSpecifyString: document.getElementById('settingSpecifyString'),
  settingLeftHanded: document.getElementById('settingLeftHanded'),
  settingSound: document.getElementById('settingSound'),
  settingAutoAdvance: document.getElementById('settingAutoAdvance'),
  settingWeakSpotWeighting: document.getElementById('settingWeakSpotWeighting'),
  settingWakeLock: document.getElementById('settingWakeLock'),
  settingHaptics: document.getElementById('settingHaptics'),
  settingReducedMotion: document.getElementById('settingReducedMotion'),
};

// =========================================================
// HELPERS: ORIENTATION, HAPTICS, WAKE LOCK, ANIMATIONS
// =========================================================
function isPortraitPhone() {
  return window.innerHeight > window.innerWidth && window.innerWidth < 768;
}

function getActiveFretRange() {
  const vertical = isPortraitPhone();
  const bounds = getEffectiveFretBounds(settings, vertical);
  return {
    vertical,
    minFret: bounds.minFret,
    maxFret: bounds.maxFret,
    capoFret: bounds.capoFret,
  };
}

function pulseHaptic(ms = 12) {
  if (!settings.hapticsEnabled) return;
  if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
    navigator.vibrate(ms);
  }
}

function applyReducedMotionClass() {
  document.body.classList.toggle('reduced-motion', Boolean(settings.reducedMotion));
}

function triggerPromptAnimation(kind) {
  if (settings.reducedMotion) return;
  el.promptStrip.classList.remove('anim-correct', 'anim-wrong');
  void el.promptStrip.offsetWidth;
  el.promptStrip.classList.add(kind === 'correct' ? 'anim-correct' : 'anim-wrong');
}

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
// PRACTICE TOOLS: METRONOME, ROOT DRONE, 60s BLITZ
// =========================================================
function updateToolsUI() {
  el.toolBpmLabel.textContent = String(settings.metronomeBpm);
  el.toolMetroBtn.textContent = synth.isMetronomeRunning() ? '🥁 Metro: On' : '🥁 Metro: Off';
  el.toolMetroBtn.classList.toggle('active', synth.isMetronomeRunning());
  el.toolDroneSelect.value = String(droneMode);
  el.toolCapoSelect.value = String(settings.capoFret || 0);
  el.toolBlitzBtn.textContent = blitzActive ? '⏹ Stop Blitz' : '⚡ 60s Blitz';
  el.toolBlitzBtn.classList.toggle('active', blitzActive);
  el.blitzTimerChip.classList.toggle('hidden', !blitzActive);
  el.blitzTimerText.textContent = `${blitzSecondsLeft}s`;
}

function toggleMetronome() {
  synth.ensureContext();
  if (synth.isMetronomeRunning()) {
    synth.stopMetronome();
    el.toolMetroBtn.classList.remove('metro-beat-active');
  } else {
    synth.startMetronome({
      bpm: settings.metronomeBpm,
      beatsPerBar: 4,
      onBeat: (beat) => {
        el.toolMetroBtn.classList.toggle('metro-beat-active', beat === 0);
      },
    });
  }
  updateToolsUI();
}

function syncDroneForQuestion() {
  if (droneMode === 'off') {
    synth.stopDrone();
    return;
  }
  let pc = 0;
  if (droneMode === 'auto') {
    if (currentQuestion) {
      if (Number.isInteger(currentQuestion.rootPc)) pc = currentQuestion.rootPc;
      else if (currentQuestion.root && Number.isInteger(currentQuestion.root.pitchClass)) pc = currentQuestion.root.pitchClass;
      else if (Number.isInteger(currentQuestion.pitchClass)) pc = currentQuestion.pitchClass;
      else if (Number.isInteger(currentQuestion.keyPc)) pc = currentQuestion.keyPc;
    }
  } else {
    pc = Number(droneMode) || 0;
  }
  synth.startDrone(pc, 0.16);
}

function stopBlitzMode(saveResult = false) {
  if (blitzTimerInterval) {
    clearInterval(blitzTimerInterval);
    blitzTimerInterval = null;
  }
  const wasActive = blitzActive;
  blitzActive = false;
  if (wasActive && saveResult && activeDrillMode) {
    const isNewBest = recordBlitzResult(stats, activeDrillMode, blitzScore, blitzTotal);
    saveStats(stats);
    const acc = blitzTotal > 0 ? Math.round((blitzScore / blitzTotal) * 100) : 0;
    setFeedback(
      `⏱ Blitz Complete: ${blitzScore}/${blitzTotal} (${acc}%)${isNewBest ? ' · 🏆 New Best!' : ''}`,
      'is-correct'
    );
  }
  updateToolsUI();
}

function startBlitzMode() {
  stopBlitzMode(false);
  blitzActive = true;
  blitzSecondsLeft = 60;
  blitzScore = 0;
  blitzTotal = 0;
  session = { correct: 0, total: 0, streak: 0 };
  updateStatsUI();
  updateToolsUI();
  pickNextQuestion();

  blitzTimerInterval = setInterval(() => {
    blitzSecondsLeft -= 1;
    el.blitzTimerText.textContent = `${Math.max(0, blitzSecondsLeft)}s`;
    if (blitzSecondsLeft <= 0) {
      stopBlitzMode(true);
    }
  }, 1000);
}

// =========================================================
// PURE HASH ROUTER (NO history.back / history.go)
// =========================================================
function parseHash(rawHash = window.location.hash) {
  const clean = String(rawHash || '').replace(/^#\/?/, '').trim();
  if (!clean || clean === 'menu') {
    return { view: 'menu', menuCategory: null, mode: settings.mode, sandboxTab: sandbox.getTab(), drawer: false };
  }
  if (clean === 'menu/settings') {
    return { view: 'menu', menuCategory: null, mode: settings.mode, sandboxTab: sandbox.getTab(), drawer: true };
  }
  const parts = clean.split('/');
  if (parts[0] === 'menu' && MENU_CATEGORIES[parts[1]]) {
    return {
      view: 'menu',
      menuCategory: parts[1],
      mode: settings.mode,
      sandboxTab: sandbox.getTab(),
      drawer: parts[2] === 'settings',
    };
  }
  if (clean === 'progress') {
    return { view: 'heatmap', menuCategory: null, mode: settings.mode, sandboxTab: sandbox.getTab(), drawer: false };
  }
  if (clean === 'progress/settings') {
    return { view: 'heatmap', menuCategory: null, mode: settings.mode, sandboxTab: sandbox.getTab(), drawer: true };
  }
  if (parts[0] === 'sandbox') {
    if (parts[1] === 'settings') {
      return { view: 'sandbox', menuCategory: null, mode: settings.mode, sandboxTab: sandbox.getTab(), drawer: true };
    }
    const sandboxTab = parts[1] === 'scale' ? 'scale' : (parts[1] === 'chord' ? 'chord' : sandbox.getTab());
    const drawer = parts[2] === 'settings';
    return { view: 'sandbox', menuCategory: null, mode: settings.mode, sandboxTab, drawer };
  }
  if (parts[0] === 'drill') {
    const mode = VALID_MODES.includes(parts[1]) ? parts[1] : settings.mode;
    const drawer = parts[2] === 'settings';
    return { view: 'drill', menuCategory: null, mode, sandboxTab: sandbox.getTab(), drawer };
  }
  return { view: 'menu', menuCategory: null, mode: settings.mode, sandboxTab: sandbox.getTab(), drawer: false };
}

function buildHash(view, mode, drawer, sandboxTab = sandbox.getTab(), menuCat = activeMenuCategory) {
  let base = '#menu';
  if (view === 'menu' && menuCat && MENU_CATEGORIES[menuCat]) {
    base = `#menu/${menuCat}`;
  } else if (view === 'drill') {
    base = `#drill/${VALID_MODES.includes(mode) ? mode : 'identify'}`;
  } else if (view === 'heatmap') {
    base = '#progress';
  } else if (view === 'sandbox') {
    base = `#sandbox/${sandboxTab === 'scale' ? 'scale' : 'chord'}`;
  }
  return drawer ? `${base}/settings` : base;
}

function setDrawerVisible(visible) {
  drawerOpen = Boolean(visible);
  el.settingsBackdrop.classList.toggle('hidden', !drawerOpen);
  el.settingsDrawer.classList.toggle('hidden', !drawerOpen);
  if (drawerOpen) populateSettingsUI();
}

function renderMenuSubmenu(catKey) {
  activeMenuCategory = catKey && MENU_CATEGORIES[catKey] ? catKey : null;
  const showSub = Boolean(activeMenuCategory);
  el.menuCategoryView.classList.toggle('hidden', showSub);
  el.menuSubmenuView.classList.toggle('hidden', !showSub);

  if (!showSub) {
    el.quickResumeMode.textContent = MODE_LABELS[settings.lastMode] || 'Name That Note';
    return;
  }

  const cat = MENU_CATEGORIES[activeMenuCategory];
  el.submenuTitle.textContent = cat.title;
  el.submenuCards.innerHTML = '';

  for (const item of cat.items) {
    const best = getBlitzBest(stats, item.mode);
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'mode-card';
    btn.dataset.mode = item.mode;
    btn.innerHTML = `
      <span class="mode-card-title">${item.title}</span>
      <span class="mode-card-desc">${item.desc}</span>
      ${best ? `<span class="mode-card-blitz">⚡ Blitz Best: ${best.score}/${best.total} (${best.accuracy}%)</span>` : ''}
    `;
    btn.addEventListener('click', () => {
      pulseHaptic(8);
      startMode(item.mode);
    });
    el.submenuCards.append(btn);
  }
}

function applyRoute(route) {
  const prevView = currentView;
  currentView = route.view;

  el.menuView.classList.toggle('hidden', route.view !== 'menu');
  el.drillView.classList.toggle('hidden', route.view !== 'drill');
  el.heatmapView.classList.toggle('hidden', route.view !== 'heatmap');
  el.sandboxView.classList.toggle('hidden', route.view !== 'sandbox');

  el.backToMenuBtn.classList.toggle('hidden', route.view === 'menu');
  el.topbarBrand.classList.toggle('hidden', route.view !== 'menu');
  el.topbarStats.classList.toggle('hidden', route.view !== 'drill');

  setDrawerVisible(route.drawer);

  if (route.view === 'menu') {
    clearAutoAdvance();
    stopBlitzMode(false);
    synth.stopPending();
    synth.stopMetronome();
    synth.stopDrone();
    wakeLock.setEnabled(false);
    activeDrillMode = null;
    el.topbarTitle.textContent = 'SingingBlade';
    renderMenuSubmenu(route.menuCategory);
    updateMenuBadges();
  } else if (route.view === 'drill') {
    const modeChanged = prevView !== 'drill' || activeDrillMode !== route.mode || !currentQuestion;
    if (settings.mode !== route.mode || settings.lastMode !== route.mode) {
      settings.mode = route.mode;
      settings.lastMode = route.mode;
      saveSettings(settings);
    }
    if (settings.wakeLockEnabled) wakeLock.setEnabled(true);
    updateToolsUI();

    if (modeChanged) {
      activeDrillMode = route.mode;
      pickNextQuestion();
    } else {
      renderDrillFretboard();
    }
    requestAnimationFrame(() => fitSvgToBox(el.fretboardSvg, el.fretboardFit, viewBoxes.drill));
  } else if (route.view === 'heatmap') {
    clearAutoAdvance();
    stopBlitzMode(false);
    synth.stopPending();
    synth.stopMetronome();
    synth.stopDrone();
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
    stopBlitzMode(false);
    synth.stopPending();
    activeDrillMode = null;
    if (settings.wakeLockEnabled) wakeLock.setEnabled(true);
    sandbox.setTab(route.sandboxTab || sandbox.getTab(), { syncHash: false });
    requestAnimationFrame(() => sandbox.fitSvg());
  }
}

function navigateTo(view, mode = settings.mode, drawer = false, sandboxTab = sandbox.getTab(), menuCat = activeMenuCategory) {
  const targetHash = buildHash(view, mode, drawer, sandboxTab, menuCat);
  if (window.location.hash !== targetHash) {
    window.location.hash = targetHash;
  }
  applyRoute(parseHash(targetHash));
}

function showMenu() {
  activeMenuCategory = null;
  navigateTo('menu', settings.mode, false, sandbox.getTab(), null);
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

// =========================================================
// DRILL ENGINE DISPATCHER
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
  el.statScore.textContent = `${session.correct}/${session.total}`;
  el.statStreak.textContent = String(session.streak);
}

function updateMenuBadges() {
  const range = getActiveFretRange();
  const orient = range.vertical ? 'Portrait' : 'Landscape';
  const accMap = {
    natural: 'Natural Notes',
    both: 'Sharps & Flats',
    sharps: 'Sharps Only',
    flats: 'Flats Only',
  };
  const capoPart = range.capoFret > 0 ? ` · Capo ${range.capoFret}` : '';
  el.menuEnvBadge.textContent = `${orient} · Frets ${range.minFret}–${range.maxFret} · ${accMap[settings.accidentalMode] || 'Natural Notes'}${capoPart}`;

  const daily = getDailyProgress(stats, settings.dailyGoal);
  el.menuDailyGoalBadge.textContent = `Today: ${daily.repsToday}/${daily.goal}${daily.streak > 0 ? ` · 🔥${daily.streak}d` : ''}`;
}

function renderDrillFretboard() {
  const range = getActiveFretRange();
  const tuning = resolveTuning(settings);
  drawFretboardSvg(el.fretboardSvg, {
    idPrefix: 'drill',
    tuningKey: settings.tuning,
    tuningMidis: tuning.midis,
    capoFret: tuning.capoFret,
    accidentalMode: settings.accidentalMode,
    activeStrings: settings.activeStrings,
    leftHanded: settings.leftHanded,
    minFret: range.minFret,
    maxFret: range.maxFret,
    vertical: range.vertical,
    markers: currentQuestion?.markers || [],
    connector: currentQuestion?.connector || null,
    highlightStrings: currentQuestion?.highlightStrings || null,
    onFretClick: handleDrillFretTap,
    viewBoxTarget: viewBoxes.drill,
  });
  fitSvgToBox(el.fretboardSvg, el.fretboardFit, viewBoxes.drill);
}

function renderDrillKeypad() {
  const range = getActiveFretRange();
  const mode = settings.mode;
  const usesNeckOnly = mode === 'find' || mode === 'intervalFind' || mode === 'triad' || mode === 'seventhShell';

  el.answerKeypad.classList.toggle('hidden', usesNeckOnly);
  el.finderHint.classList.toggle('hidden', !usesNeckOnly);

  if (usesNeckOnly) {
    el.answerKeypad.innerHTML = '';
    if (mode === 'triad') el.finderHint.textContent = 'Tap the 3 triad notes on the target string set.';
    else if (mode === 'seventhShell') el.finderHint.textContent = 'Tap the 3 shell tones (R, 3rd, 7th) on the highlighted strings.';
    else el.finderHint.textContent = 'Tap the matching fret on the fretboard above.';
    return;
  }

  if (mode === 'identify') {
    renderNoteKeypad(el.answerKeypad, settings, (pc, btn) => {
      handleNoteKeypadGuess(buildModeCtx(), pc, btn);
    });
  } else if (mode === 'intervalId' || mode === 'intervalPro') {
    renderIntervalKeypad(el.answerKeypad, settings, range, currentQuestion, {
      onIntervalIdGuess: (semi, btn) => handleIntervalIdGuess(buildModeCtx(), semi, btn),
      onProSelectionChange: () => pulseHaptic(8),
      onProConfirm: (btn) => handleIntervalProConfirm(buildModeCtx(), btn),
    });
  } else if (mode === 'reverseTriad') {
    renderReverseTriadKeypad(el.answerKeypad, settings, currentQuestion, {
      onSelectionChange: () => pulseHaptic(8),
      onConfirm: (btn) => handleReverseTriadConfirm(buildModeCtx(), btn),
    });
  } else if (mode === 'scaleId') {
    renderScaleIdKeypad(el.answerKeypad, (scaleKey, btn) => {
      handleScaleIdGuess(buildModeCtx(), scaleKey, btn);
    });
  } else if (mode === 'progressions') {
    renderProgressionControls({
      keypadEl: el.answerKeypad,
      settings,
      onSettingsUpdate: ({ restartQuestion }) => {
        saveSettings(settings);
        if (restartQuestion) pickNextQuestion();
      },
    });
  }
}

function buildModeCtx() {
  const markCorrectFn = ({ buttonEl = null, feedback = '', markers = null, connector = null, cells = [] }) => {
    isLocked = true;
    pulseHaptic(14);
    triggerPromptAnimation('correct');
    if (buttonEl) buttonEl.classList.add('correct');

    const elapsedMs = Date.now() - questionStartMs;
    session.total += 1;
    if (!questionFailedOnce) {
      session.correct += 1;
      session.streak += 1;
    } else {
      session.streak = 0;
    }
    if (blitzActive) {
      blitzTotal += 1;
      if (!questionFailedOnce) blitzScore += 1;
    }
    updateStatsUI();

    for (const c of cells) {
      recordFretAttempt(stats, {
        stringIndex: c.stringIndex,
        fret: c.fret,
        correct: !questionFailedOnce,
        elapsedMs,
        mode: settings.mode,
      });
    }
    recordDailyRep(stats, settings.dailyGoal);
    saveStats(stats);

    if (markers && currentQuestion) currentQuestion.markers = markers;
    if (connector !== undefined && currentQuestion) currentQuestion.connector = connector;
    renderDrillFretboard();
    setFeedback(feedback, 'is-correct');

    if (settings.autoAdvance) {
      autoAdvanceTimer = setTimeout(pickNextQuestion, blitzActive ? 420 : settings.autoAdvanceMs);
    }
  };

  const markWrongFn = ({ buttonEl = null, feedback = '', markers = null, connector = undefined }) => {
    questionFailedOnce = true;
    pulseHaptic([12, 30, 12]);
    triggerPromptAnimation('wrong');
    if (buttonEl) {
      buttonEl.classList.remove('wrong');
      void buttonEl.offsetWidth;
      buttonEl.classList.add('wrong');
    }
    if (markers && currentQuestion) currentQuestion.markers = markers;
    if (connector !== undefined && currentQuestion) currentQuestion.connector = connector;
    renderDrillFretboard();
    setFeedback(feedback, 'is-wrong');
  };

  return {
    settings,
    stats,
    range: getActiveFretRange(),
    activeRange: getActiveFretRange(),
    prevQuestion: currentQuestion,
    currentQuestion,
    question: currentQuestion,
    synth,
    setFeedback,
    renderBoard: renderDrillFretboard,
    renderDrillFretboard,
    markCorrect: markCorrectFn,
    markWrong: markWrongFn,
    onCorrectFret: ({ stringIndex, fret, message }) => {
      markCorrectFn({
        feedback: message,
        cells: [{ stringIndex, fret }],
      });
    },
    onWrongFret: ({ message }) => {
      markWrongFn({ feedback: message });
    },
  };
}

function pickNextQuestion() {
  clearAutoAdvance();
  isLocked = false;
  questionFailedOnce = false;
  questionStartMs = Date.now();
  el.promptStrip.classList.remove('anim-correct', 'anim-wrong');
  setFeedback('');

  const ctx = buildModeCtx();
  const mode = settings.mode;

  if (mode === 'identify' || mode === 'find') {
    currentQuestion = pickNoteQuestion(ctx);
  } else if (mode === 'intervalId' || mode === 'intervalFind' || mode === 'intervalPro') {
    currentQuestion = pickIntervalQuestion(ctx);
  } else if (mode === 'triad' || mode === 'reverseTriad') {
    currentQuestion = pickTriadQuestion(ctx);
  } else if (mode === 'seventhShell') {
    currentQuestion = pickSeventhShellQuestion(ctx);
  } else if (mode === 'scaleId') {
    currentQuestion = pickScaleIdQuestion(ctx);
  } else if (mode === 'progressions') {
    currentQuestion = pickProgressionQuestion(ctx);
  }

  el.promptTarget.textContent = currentQuestion?.prompt || '—';
  syncDroneForQuestion();
  renderDrillKeypad();
  renderDrillFretboard();
}

function handleDrillFretTap(stringIndex, fret) {
  pulseHaptic(8);
  synth.ensureContext();
  if (isLocked) return;

  const ctx = buildModeCtx();
  const mode = settings.mode;

  if (mode === 'identify' || mode === 'find') {
    handleNoteFretTap(ctx, stringIndex, fret);
  } else if (mode === 'intervalId' || mode === 'intervalFind' || mode === 'intervalPro') {
    handleIntervalFretTap(ctx, stringIndex, fret);
  } else if (mode === 'triad') {
    handleTriadFretTap(ctx, stringIndex, fret);
  } else if (mode === 'seventhShell') {
    handleSeventhShellFretTap(ctx, stringIndex, fret);
  } else if (mode === 'progressions') {
    handleProgressionFretTap(ctx, stringIndex, fret);
  } else {
    const tuning = resolveTuning(settings);
    if (settings.soundEnabled) synth.playMidi(tuning.midis[stringIndex] + fret);
  }
}

function replayActiveAudio() {
  if (!currentQuestion) return;
  synth.ensureContext();
  const mode = settings.mode;
  if (mode === 'identify' || mode === 'find') replayNoteAudio(currentQuestion, synth);
  else if (mode === 'intervalId' || mode === 'intervalFind' || mode === 'intervalPro') replayIntervalAudio(currentQuestion, synth);
  else if (mode === 'triad' || mode === 'reverseTriad') replayTriadAudio(currentQuestion, synth);
  else if (mode === 'seventhShell') replaySeventhShellAudio(currentQuestion, synth);
  else if (mode === 'scaleId') replayScaleIdAudio(currentQuestion, synth);
  else if (mode === 'progressions') replayProgressionAudio(currentQuestion, synth);
}

// =========================================================
// PROGRESS, MODE-FILTERED HEATMAP & INTERVAL CONFUSION
// =========================================================
function renderProgressView() {
  const daily = getDailyProgress(stats, settings.dailyGoal);
  el.progressSummaryText.textContent = `Today: ${daily.repsToday}/${daily.goal} reps (${daily.pct}%) · 🔥 ${daily.streak} day streak`;

  el.progressFilterTabs.querySelectorAll('.seg-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.filter === progressFilter);
  });

  const isConfusions = progressFilter === 'confusions';
  el.heatmapCard.classList.toggle('hidden', isConfusions);
  el.confusionPanel.classList.toggle('hidden', !isConfusions);

  if (isConfusions) {
    el.progressSubText.textContent = 'Most frequently confused interval pairs';
    const top = getTopIntervalConfusions(stats, 3);
    el.confusionList.innerHTML = '';
    if (top.length === 0) {
      el.confusionList.innerHTML = '<p class="setting-subhint">No interval confusions recorded yet — practice Identify Interval or Interval Pro!</p>';
    } else {
      top.forEach((item, idx) => {
        const row = document.createElement('div');
        row.className = 'confusion-row';
        row.innerHTML = `<span><strong>#${idx + 1}</strong> Confused <strong>${item.expected}</strong> with <strong>${item.guessed}</strong></span><span>${item.count}×</span>`;
        el.confusionList.append(row);
      });
    }
    return;
  }

  el.progressSubText.textContent = 'Green = fast & accurate · Gold = learning · Coral = weak spot';
  const range = getActiveFretRange();
  const tuning = resolveTuning(settings);
  const markers = [];

  for (let s = 0; s < tuning.midis.length; s++) {
    for (let f = range.minFret; f <= range.maxFret; f++) {
      const m = getCellMetrics(stats, s, f, progressFilter);
      if (m.attempts === 0) continue;

      let color = '#22c55e';
      if (m.accuracy < 0.65 || m.avgMs > 3400) color = '#e05a47';
      else if (m.accuracy < 0.85 || m.avgMs > 2200) color = '#EAAA67';

      markers.push({
        stringIndex: s,
        fret: f,
        color,
        textColor: '#0c1322',
        label: `${Math.round(m.accuracy * 100)}%`,
        radiusScale: 0.9,
      });
    }
  }

  drawFretboardSvg(el.heatmapSvg, {
    idPrefix: 'heat',
    tuningKey: settings.tuning,
    tuningMidis: tuning.midis,
    capoFret: tuning.capoFret,
    accidentalMode: settings.accidentalMode,
    activeStrings: settings.activeStrings,
    leftHanded: settings.leftHanded,
    minFret: range.minFret,
    maxFret: range.maxFret,
    vertical: range.vertical,
    markers,
    viewBoxTarget: viewBoxes.heat,
  });
  fitSvgToBox(el.heatmapSvg, el.heatmapFit, viewBoxes.heat);
}

// =========================================================
// SETTINGS UI WIRING + CUSTOM TUNINGS + VIRTUAL CAPO
// =========================================================
function renderCustomTuningEditor() {
  el.customTuningStrings.innerHTML = '';
  const total = customDraftMidis.length;
  for (let s = total - 1; s >= 0; s--) {
    const row = document.createElement('div');
    row.className = 'custom-tuning-row';

    const label = document.createElement('span');
    label.textContent = `S${total - s}: ${formatMidiNote(customDraftMidis[s], settings.accidentalMode)}`;

    const btns = document.createElement('div');
    btns.className = 'dock-group';

    const down = document.createElement('button');
    down.type = 'button';
    down.className = 'chip-btn';
    down.textContent = '−';
    down.addEventListener('click', () => {
      customDraftMidis[s] = Math.max(24, customDraftMidis[s] - 1);
      renderCustomTuningEditor();
    });

    const up = document.createElement('button');
    up.type = 'button';
    up.className = 'chip-btn';
    up.textContent = '+';
    up.addEventListener('click', () => {
      customDraftMidis[s] = Math.min(80, customDraftMidis[s] + 1);
      renderCustomTuningEditor();
    });

    btns.append(down, up);
    row.append(label, btns);
    el.customTuningStrings.append(row);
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
  for (const ct of settings.customTunings || []) {
    const opt = document.createElement('option');
    opt.value = ct.id;
    opt.textContent = `★ ${ct.name}`;
    el.settingTuning.append(opt);
  }
  el.settingTuning.value = settings.tuning;

  const isCustomSelected = Boolean(settings.customTunings?.some((t) => t.id === settings.tuning));
  el.deleteCustomTuningBtn.classList.toggle('hidden', !isCustomSelected);
  el.settingCapo.value = String(settings.capoFret || 0);

  const portrait = isPortraitPhone();
  el.rangeModeHint.textContent = portrait
    ? 'Portrait mode: frets 0–5 (shifts with Capo; rotate for 0–12)'
    : 'Landscape/Desktop mode: frets 0–12';
  el.settingMinFret.max = portrait ? '5' : '12';
  el.settingMaxFret.max = portrait ? '5' : '12';
  el.settingMinFret.value = String(settings.minFret);
  el.settingMaxFret.value = String(settings.maxFret);

  const presets = portrait ? [[0, 3], [0, 5], [2, 5]] : [[0, 5], [0, 12], [5, 12]];
  el.rangePresetChips.innerHTML = '';
  for (const [lo, hi] of presets) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'chip-btn';
    btn.textContent = `${lo}–${hi}`;
    btn.addEventListener('click', () => {
      settings.minFret = lo;
      settings.maxFret = hi;
      applySettingsChange();
    });
    el.rangePresetChips.append(btn);
  }

  renderStringTogglePills();
  renderIntervalSettingsPills();
  renderTriadSettingsPills();

  el.settingAccidentals.value = settings.accidentalMode;
  el.settingIntervalDirection.value = settings.intervalDirection;
  el.settingIntervalProBlind.checked = settings.intervalProBlind;
  el.settingIntervalProCompound.checked = settings.intervalProCompound;

  el.settingTriadChainMode.checked = settings.triadChainMode;
  el.settingTriadSpread.checked = settings.triadSpread;
  el.settingTriadNoTrainingWheels.checked = settings.triadNoTrainingWheels;

  el.settingDailyGoal.value = String(settings.dailyGoal);
  el.settingSpecifyString.checked = settings.specifyString;
  el.settingLeftHanded.checked = settings.leftHanded;
  el.settingSound.checked = settings.soundEnabled;
  el.settingAutoAdvance.checked = settings.autoAdvance;
  el.settingWeakSpotWeighting.checked = settings.weakSpotWeighting;
  el.settingWakeLock.checked = settings.wakeLockEnabled;
  el.settingHaptics.checked = settings.hapticsEnabled;
  el.settingReducedMotion.checked = settings.reducedMotion;

  updateSoundButtonIcon();
}

function renderStringTogglePills() {
  const tuning = resolveTuning(settings);
  const activeSet = new Set(settings.activeStrings);
  el.settingStrings.innerHTML = '';

  for (let s = tuning.midis.length - 1; s >= 0; s--) {
    const info = getStringInfo(tuning.effectiveMidis, s, settings.accidentalMode);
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

function renderIntervalSettingsPills() {
  el.settingIntervalPresets.innerHTML = '';
  for (const p of INTERVAL_PRESETS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'chip-btn';
    btn.textContent = p.label;
    btn.addEventListener('click', () => {
      settings.activeIntervals = [...p.semitones];
      applySettingsChange();
      renderIntervalSettingsPills();
    });
    el.settingIntervalPresets.append(btn);
  }

  const activeSet = new Set(settings.activeIntervals);
  el.settingIntervals.innerHTML = '';
  for (const item of INTERVALS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `string-pill${activeSet.has(item.semitones) ? ' active' : ''}`;
    btn.textContent = item.short;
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
      renderIntervalSettingsPills();
    });
    el.settingIntervals.append(btn);
  }
}

function renderTriadSettingsPills() {
  const qualSet = new Set(settings.triadQualities);
  el.settingTriadQualities.innerHTML = '';
  for (const q of TRIAD_QUALITIES) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `string-pill${qualSet.has(q.key) ? ' active' : ''}`;
    btn.textContent = q.short;
    btn.addEventListener('click', () => {
      const next = new Set(settings.triadQualities);
      if (next.has(q.key)) {
        if (next.size === 1) return;
        next.delete(q.key);
      } else {
        next.add(q.key);
      }
      settings.triadQualities = [...next];
      resetTriadChain();
      applySettingsChange();
      renderTriadSettingsPills();
    });
    el.settingTriadQualities.append(btn);
  }

  const invSet = new Set(settings.triadInversions);
  el.settingTriadInversions.innerHTML = '';
  for (const inv of TRIAD_INVERSIONS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `string-pill${invSet.has(inv.key) ? ' active' : ''}`;
    btn.textContent = inv.label;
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
      renderTriadSettingsPills();
    });
    el.settingTriadInversions.append(btn);
  }
}

function updateSoundButtonIcon() {
  el.soundToggleBtn.textContent = settings.soundEnabled ? '🔊' : '🔇';
  el.settingSound.checked = settings.soundEnabled;
}

function applySettingsChange() {
  settings = sanitizeSettings(settings);
  saveSettings(settings);
  applyReducedMotionClass();
  el.settingMinFret.value = String(settings.minFret);
  el.settingMaxFret.value = String(settings.maxFret);
  updateSoundButtonIcon();
  updateMenuBadges();
  updateToolsUI();

  if (currentView === 'drill') pickNextQuestion();
  else if (currentView === 'heatmap') renderProgressView();
  else if (currentView === 'sandbox') sandbox.render();
}

// =========================================================
// VIEWPORT & RESIZE TRACKING
// =========================================================
function updateViewportHeight() {
  const h = window.visualViewport ? window.visualViewport.height : window.innerHeight;
  document.documentElement.style.setProperty('--app-h', `${Math.round(h)}px`);
  if (currentView === 'heatmap' && progressFilter !== 'confusions') {
    fitSvgToBox(el.heatmapSvg, el.heatmapFit, viewBoxes.heat);
  } else if (currentView === 'sandbox') {
    sandbox.fitSvg();
  } else if (currentView === 'drill') {
    fitSvgToBox(el.fretboardSvg, el.fretboardFit, viewBoxes.drill);
  }
}

function initEvents() {
  const unlockOnce = () => {
    synth.ensureContext();
    window.removeEventListener('pointerdown', unlockOnce);
  };
  window.addEventListener('pointerdown', unlockOnce, { passive: true });

  // Categorized Menu Navigation
  document.querySelectorAll('.category-card[data-category]').forEach((card) => {
    card.addEventListener('click', () => {
      pulseHaptic(8);
      navigateTo('menu', settings.mode, false, sandbox.getTab(), card.dataset.category);
    });
  });

  el.submenuBackBtn.addEventListener('click', () => {
    pulseHaptic(8);
    navigateTo('menu', settings.mode, false, sandbox.getTab(), null);
  });

  el.quickResumeBtn.addEventListener('click', () => {
    pulseHaptic(8);
    startMode(settings.lastMode || 'identify');
  });

  el.openSandboxBtn.addEventListener('click', () => {
    pulseHaptic(8);
    showSandbox();
  });
  el.openHeatmapBtn.addEventListener('click', () => {
    pulseHaptic(8);
    showHeatmap();
  });
  el.menuSettingsBtn.addEventListener('click', () => navigateTo(currentView, settings.mode, true));
  el.backToMenuBtn.addEventListener('click', showMenu);

  el.soundToggleBtn.addEventListener('click', () => {
    settings.soundEnabled = !settings.soundEnabled;
    saveSettings(settings);
    updateSoundButtonIcon();
  });

  el.openSettingsBtn.addEventListener('click', () => navigateTo(currentView, settings.mode, true));
  el.closeSettingsBtn.addEventListener('click', () => navigateTo(currentView, settings.mode, false));
  el.doneSettingsBtn.addEventListener('click', () => navigateTo(currentView, settings.mode, false));
  el.settingsBackdrop.addEventListener('click', () => navigateTo(currentView, settings.mode, false));

  el.replaySoundBtn.addEventListener('click', replayActiveAudio);
  el.nextBtn.addEventListener('click', pickNextQuestion);
  el.resetStatsBtn.addEventListener('click', () => {
    session = { correct: 0, total: 0, streak: 0 };
    updateStatsUI();
  });

  // Practice Tools Popover
  el.toggleToolsBtn.addEventListener('click', () => {
    toolsOpen = !toolsOpen;
    el.practiceToolsPopover.classList.toggle('hidden', !toolsOpen);
    updateToolsUI();
  });

  el.toolMetroBtn.addEventListener('click', toggleMetronome);
  el.toolBpmDown.addEventListener('click', () => {
    settings.metronomeBpm = Math.max(40, settings.metronomeBpm - 5);
    synth.setMetronomeBpm(settings.metronomeBpm);
    saveSettings(settings);
    updateToolsUI();
  });
  el.toolBpmUp.addEventListener('click', () => {
    settings.metronomeBpm = Math.min(200, settings.metronomeBpm + 5);
    synth.setMetronomeBpm(settings.metronomeBpm);
    saveSettings(settings);
    updateToolsUI();
  });

  el.toolDroneSelect.addEventListener('change', (e) => {
    const val = e.target.value;
    droneMode = val === 'off' || val === 'auto' ? val : Number(val);
    syncDroneForQuestion();
    updateToolsUI();
  });

  el.toolCapoSelect.addEventListener('change', (e) => {
    settings.capoFret = Number(e.target.value) || 0;
    applySettingsChange();
  });

  el.toolBlitzBtn.addEventListener('click', () => {
    if (blitzActive) stopBlitzMode(true);
    else startBlitzMode();
  });

  // Progress filter tabs
  el.progressFilterTabs.querySelectorAll('.seg-btn[data-filter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      progressFilter = btn.dataset.filter;
      renderProgressView();
    });
  });

  // Backup / Restore / Clear Stats
  el.backupExportBtn.addEventListener('click', () => {
    const json = exportBackupJson(settings, stats);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `singingblade-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  });

  el.backupImportBtn.addEventListener('click', () => el.restoreFileInput.click());
  el.restoreFileInput.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = parseBackupJson(text);
      if (parsed.settings) {
        settings = parsed.settings;
        saveSettings(settings);
      }
      if (parsed.stats) {
        stats = parsed.stats;
        saveStats(stats);
      }
      applyReducedMotionClass();
      updateSoundButtonIcon();
      updateMenuBadges();
      if (currentView === 'heatmap') renderProgressView();
      else if (currentView === 'drill') pickNextQuestion();
      else if (currentView === 'sandbox') sandbox.render();
    } catch {
      alert('Could not read backup JSON file.');
    } finally {
      el.restoreFileInput.value = '';
    }
  });

  el.resetAllStatsBtn.addEventListener('click', () => {
    stats = createEmptyStats();
    saveStats(stats);
    renderProgressView();
    updateMenuBadges();
  });

  // Settings controls + Custom Tunings + Virtual Capo
  el.settingTuning.addEventListener('change', (e) => {
    settings.tuning = e.target.value;
    const count = resolveTuning(settings).midis.length;
    settings.activeStrings = Array.from({ length: count }, (_, i) => i);
    populateSettingsUI();
    applySettingsChange();
  });

  el.toggleCustomTuningBtn.addEventListener('click', () => {
    const willOpen = el.customTuningEditor.classList.contains('hidden');
    el.customTuningEditor.classList.toggle('hidden', !willOpen);
    if (willOpen) {
      customDraftMidis = [...resolveTuning(settings).midis];
      el.customTuningName.value = '';
      renderCustomTuningEditor();
    }
  });

  el.saveCustomTuningBtn.addEventListener('click', () => {
    const rawName = el.customTuningName.value.trim();
    const fallbackName = customDraftMidis.map((m) => formatMidiNote(m, settings.accidentalMode).replace(/\d+$/, '')).join(' ');
    const name = rawName || `Custom (${fallbackName})`;
    const id = `custom_${Date.now()}`;
    if (!Array.isArray(settings.customTunings)) settings.customTunings = [];
    settings.customTunings.push({ id, name, midis: [...customDraftMidis] });
    settings.tuning = id;
    settings.activeStrings = Array.from({ length: customDraftMidis.length }, (_, i) => i);
    el.customTuningEditor.classList.add('hidden');
    populateSettingsUI();
    applySettingsChange();
  });

  el.deleteCustomTuningBtn.addEventListener('click', () => {
    settings.customTunings = (settings.customTunings || []).filter((t) => t.id !== settings.tuning);
    settings.tuning = 'standard';
    settings.activeStrings = [0, 1, 2, 3, 4, 5];
    populateSettingsUI();
    applySettingsChange();
  });

  el.settingCapo.addEventListener('change', (e) => {
    settings.capoFret = Number(e.target.value) || 0;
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
  el.settingAccidentals.addEventListener('change', (e) => {
    settings.accidentalMode = e.target.value;
    renderStringTogglePills();
    applySettingsChange();
  });
  el.settingIntervalDirection.addEventListener('change', (e) => {
    settings.intervalDirection = e.target.value;
    applySettingsChange();
  });
  el.settingIntervalProBlind.addEventListener('change', (e) => {
    settings.intervalProBlind = e.target.checked;
    applySettingsChange();
  });
  el.settingIntervalProCompound.addEventListener('change', (e) => {
    settings.intervalProCompound = e.target.checked;
    applySettingsChange();
  });
  el.settingTriadChainMode.addEventListener('change', (e) => {
    settings.triadChainMode = e.target.checked;
    resetTriadChain();
    applySettingsChange();
  });
  el.settingTriadSpread.addEventListener('change', (e) => {
    settings.triadSpread = e.target.checked;
    resetTriadChain();
    applySettingsChange();
  });
  el.settingTriadNoTrainingWheels.addEventListener('change', (e) => {
    settings.triadNoTrainingWheels = e.target.checked;
    applySettingsChange();
  });
  el.settingDailyGoal.addEventListener('change', (e) => {
    settings.dailyGoal = Number(e.target.value);
    applySettingsChange();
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
  el.settingAutoAdvance.addEventListener('change', (e) => {
    settings.autoAdvance = e.target.checked;
    saveSettings(settings);
  });
  el.settingWeakSpotWeighting.addEventListener('change', (e) => {
    settings.weakSpotWeighting = e.target.checked;
    saveSettings(settings);
  });
  el.settingWakeLock.addEventListener('change', (e) => {
    settings.wakeLockEnabled = e.target.checked;
    saveSettings(settings);
    if (currentView === 'drill' || currentView === 'sandbox') {
      wakeLock.setEnabled(settings.wakeLockEnabled);
    }
  });
  el.settingHaptics.addEventListener('change', (e) => {
    settings.hapticsEnabled = e.target.checked;
    saveSettings(settings);
  });
  el.settingReducedMotion.addEventListener('change', (e) => {
    settings.reducedMotion = e.target.checked;
    saveSettings(settings);
    applyReducedMotionClass();
  });
  el.resetSettingsBtn.addEventListener('click', () => {
    settings = sanitizeSettings(DEFAULT_SETTINGS);
    resetTriadChain();
    resetProgressionLoop();
    populateSettingsUI();
    applySettingsChange();
  });

  // Hashchange + ResizeObserver
  window.addEventListener('hashchange', () => applyRoute(parseHash(window.location.hash)));
  window.addEventListener('resize', () => {
    updateViewportHeight();
    if (currentView === 'heatmap') renderProgressView();
    else if (currentView === 'sandbox') sandbox.render();
    else if (currentView === 'drill') renderDrillFretboard();
    else updateMenuBadges();
  });
  if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', updateViewportHeight);
  }

  if (typeof ResizeObserver !== 'undefined') {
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

  // Keyboard shortcuts
  window.addEventListener('keydown', (e) => {
    if (drawerOpen) {
      if (e.key === 'Escape') navigateTo(currentView, settings.mode, false);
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
      replayActiveAudio();
    } else if (e.key === ' ' || e.key === 'Enter') {
      if (e.target.tagName !== 'BUTTON' && e.target.tagName !== 'SELECT') {
        e.preventDefault();
        pickNextQuestion();
      }
    }
  });
}

function registerServiceWorker() {
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    });
  }
}

function init() {
  applyReducedMotionClass();
  updateViewportHeight();
  updateStatsUI();
  updateSoundButtonIcon();
  initEvents();
  registerServiceWorker();

  if (!window.location.hash) {
    window.location.hash = '#menu';
  }
  applyRoute(parseHash(window.location.hash));
}

init();
