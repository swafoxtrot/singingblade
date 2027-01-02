// =========================================================
// SINGINGBLADE STORAGE, ANALYTICS & BACKUP/RESTORE
// =========================================================
import { TRIAD_INVERSIONS, TRIAD_QUALITIES, TUNINGS } from './theory.js';

const SETTINGS_KEY = 'singingblade_v35_settings';
const LEGACY_SETTINGS_KEYS = ['singingblade_v3_settings', 'fretboard_trainer_v2_settings'];

const ANALYTICS_KEY = 'singingblade_v35_analytics';
const LEGACY_ANALYTICS_KEY = 'singingblade_v3_analytics';

export const VALID_MODES = [
  'identify',
  'find',
  'intervalIdentify',
  'intervalFind',
  'intervalPro',
  'triadTrainer',
];

export const DEFAULT_SETTINGS = {
  mode: 'identify',
  tuning: 'standard',
  minFret: 0,
  maxFret: 12,
  verticalMinFret: 0,
  verticalMaxFret: 5,
  activeStrings: [0, 1, 2, 3, 4, 5],
  accidentalMode: 'natural',
  intervalDirection: 'asc',
  activeIntervals: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
  triadQualities: ['major', 'minor'],
  triadInversions: ['root', 'first', 'second', 'any'],
  triadHighlightStrings: true,
  proBlindMode: false,
  smartDrilling: true,
  dailyGoal: 30,
  wakeLockEnabled: true,
  hapticsEnabled: true,
  specifyString: true,
  leftHanded: false,
  soundEnabled: true,
  autoAdvance: true,
  autoAdvanceMs: 950,
};

function clampInt(val, min, max, fallback) {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.floor(n)));
}

export function modeToCategory(mode) {
  if (mode === 'identify' || mode === 'find') return 'notes';
  if (mode === 'triadTrainer') return 'triads';
  return 'intervals';
}

export function todayDateKey() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function sanitizeSettings(raw) {
  const s = { ...DEFAULT_SETTINGS, ...(raw || {}) };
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
  s.activeIntervals = validIntervals.length > 0 ? validIntervals : [...DEFAULT_SETTINGS.activeIntervals];

  const validQ = new Set(TRIAD_QUALITIES.map((q) => q.key));
  const cleanQ = Array.isArray(s.triadQualities)
    ? [...new Set(s.triadQualities.filter((k) => validQ.has(k)))]
    : [];
  s.triadQualities = cleanQ.length > 0 ? cleanQ : [...DEFAULT_SETTINGS.triadQualities];

  const validInv = new Set(TRIAD_INVERSIONS.map((inv) => inv.key));
  const cleanInv = Array.isArray(s.triadInversions)
    ? [...new Set(s.triadInversions.filter((k) => validInv.has(k)))]
    : [];
  s.triadInversions = cleanInv.length > 0 ? cleanInv : [...DEFAULT_SETTINGS.triadInversions];

  if (!VALID_MODES.includes(s.mode)) s.mode = 'identify';
  if (!['natural', 'both', 'sharps', 'flats'].includes(s.accidentalMode)) s.accidentalMode = 'natural';
  if (!['asc', 'desc', 'both'].includes(s.intervalDirection)) s.intervalDirection = 'asc';

  s.dailyGoal = clampInt(s.dailyGoal, 5, 500, 30);
  s.triadHighlightStrings = Boolean(s.triadHighlightStrings);
  s.proBlindMode = Boolean(s.proBlindMode);
  s.smartDrilling = Boolean(s.smartDrilling);
  s.wakeLockEnabled = Boolean(s.wakeLockEnabled);
  s.hapticsEnabled = Boolean(s.hapticsEnabled);
  s.specifyString = Boolean(s.specifyString);
  s.leftHanded = Boolean(s.leftHanded);
  s.soundEnabled = Boolean(s.soundEnabled);
  s.autoAdvance = Boolean(s.autoAdvance);
  return s;
}

export function loadSettings() {
  try {
    let raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) {
      for (const key of LEGACY_SETTINGS_KEYS) {
        raw = localStorage.getItem(key);
        if (raw) break;
      }
    }
    return raw ? sanitizeSettings(JSON.parse(raw)) : structuredClone(DEFAULT_SETTINGS);
  } catch {
    return structuredClone(DEFAULT_SETTINGS);
  }
}

export function saveSettings(settings) {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage quota errors
  }
}

export function createEmptyAnalytics() {
  return {
    version: 35,
    frets: {},
    fretsByCategory: { notes: {}, intervals: {}, triads: {} },
    intervals: {},
    intervalConfusions: {},
    daily: {},
    modes: {},
  };
}

export function normalizeAnalytics(parsed) {
  const base = createEmptyAnalytics();
  if (!parsed || typeof parsed !== 'object') return base;

  base.frets = parsed.frets && typeof parsed.frets === 'object' ? parsed.frets : {};
  base.intervals = parsed.intervals && typeof parsed.intervals === 'object' ? parsed.intervals : {};
  base.intervalConfusions =
    parsed.intervalConfusions && typeof parsed.intervalConfusions === 'object'
      ? parsed.intervalConfusions
      : {};
  base.daily = parsed.daily && typeof parsed.daily === 'object' ? parsed.daily : {};
  base.modes = parsed.modes && typeof parsed.modes === 'object' ? parsed.modes : {};

  if (parsed.fretsByCategory && typeof parsed.fretsByCategory === 'object') {
    for (const cat of ['notes', 'intervals', 'triads']) {
      if (parsed.fretsByCategory[cat] && typeof parsed.fretsByCategory[cat] === 'object') {
        base.fretsByCategory[cat] = parsed.fretsByCategory[cat];
      }
    }
  }
  return base;
}

export function loadAnalytics() {
  try {
    const raw = localStorage.getItem(ANALYTICS_KEY) || localStorage.getItem(LEGACY_ANALYTICS_KEY);
    return raw ? normalizeAnalytics(JSON.parse(raw)) : createEmptyAnalytics();
  } catch {
    return createEmptyAnalytics();
  }
}

export function saveAnalytics(analytics) {
  try {
    localStorage.setItem(ANALYTICS_KEY, JSON.stringify(analytics));
  } catch {
    // Ignore storage errors
  }
}

export function fretStatKey(tuning, stringIndex, fret) {
  return `${tuning}:${stringIndex}:${fret}`;
}

export function getFretStat(analytics, tuning, stringIndex, fret, category = 'all') {
  const key = fretStatKey(tuning, stringIndex, fret);
  if (category === 'all') return analytics.frets[key] || null;
  return analytics.fretsByCategory?.[category]?.[key] || null;
}

export function recordPracticeAttempt(analytics, payload) {
  const { tuning, mode, isFirstTryCorrect, elapsedMs, fretPositions = [], intervalSemitones = null } = payload;
  const clampedMs = Math.max(200, Math.min(15000, Math.round(elapsedMs)));
  const now = Date.now();
  const cat = modeToCategory(mode);

  const bumpMap = (mapObj, key) => {
    const rec = mapObj[key] || { attempts: 0, correct: 0, totalMs: 0, lastSeen: 0 };
    rec.attempts += 1;
    if (isFirstTryCorrect) rec.correct += 1;
    rec.totalMs += clampedMs;
    rec.lastSeen = now;
    mapObj[key] = rec;
  };

  for (const pos of fretPositions) {
    if (!pos || pos.stringIndex === undefined || pos.fret === undefined) continue;
    const key = fretStatKey(tuning, pos.stringIndex, pos.fret);
    bumpMap(analytics.frets, key);
    if (!analytics.fretsByCategory[cat]) analytics.fretsByCategory[cat] = {};
    bumpMap(analytics.fretsByCategory[cat], key);
  }

  if (intervalSemitones !== null && intervalSemitones !== undefined) {
    const iKey = String(intervalSemitones);
    const irec = analytics.intervals[iKey] || { attempts: 0, correct: 0, totalMs: 0 };
    irec.attempts += 1;
    if (isFirstTryCorrect) irec.correct += 1;
    irec.totalMs += clampedMs;
    analytics.intervals[iKey] = irec;
  }

  const mrec = analytics.modes[mode] || { attempts: 0, correct: 0 };
  mrec.attempts += 1;
  if (isFirstTryCorrect) mrec.correct += 1;
  analytics.modes[mode] = mrec;

  const dayKey = todayDateKey();
  const drec = analytics.daily[dayKey] || { reps: 0, correct: 0 };
  drec.reps += 1;
  if (isFirstTryCorrect) drec.correct += 1;
  analytics.daily[dayKey] = drec;

  saveAnalytics(analytics);
}

export function recordIntervalConfusion(analytics, actualSemitones, guessedSemitones) {
  if (!actualSemitones || !guessedSemitones || actualSemitones === guessedSemitones) return;
  const key = `${actualSemitones}->${guessedSemitones}`;
  analytics.intervalConfusions[key] = (analytics.intervalConfusions[key] || 0) + 1;
  saveAnalytics(analytics);
}

export function getTopIntervalConfusions(analytics, limit = 6) {
  return Object.entries(analytics.intervalConfusions || {})
    .map(([pair, count]) => {
      const [actual, guessed] = pair.split('->').map(Number);
      return { actual, guessed, count: Number(count) || 0 };
    })
    .filter((item) => item.actual && item.guessed && item.count > 0)
    .sort((a, b) => b.count - a.count)
    .slice(0, limit);
}

export function getTodayReps(analytics) {
  const rec = analytics.daily?.[todayDateKey()];
  return rec ? rec.reps : 0;
}

export function getFretWeaknessWeight(analytics, tuning, stringIndex, fret) {
  const rec = getFretStat(analytics, tuning, stringIndex, fret, 'all');
  if (!rec || rec.attempts === 0) return 2.0;
  const acc = rec.correct / rec.attempts;
  const avgMs = rec.totalMs / rec.attempts;
  return 0.35 + (1 - acc) * 4.2 + Math.min(2.0, Math.max(0, (avgMs - 1200) / 2400));
}

export function getIntervalWeaknessWeight(analytics, semitones) {
  const rec = analytics.intervals[String(semitones)];
  if (!rec || rec.attempts === 0) return 2.0;
  const acc = rec.correct / rec.attempts;
  const avgMs = rec.totalMs / rec.attempts;
  return 0.4 + (1 - acc) * 4.0 + Math.min(1.8, Math.max(0, (avgMs - 1500) / 2600));
}

export function pickWeightedItem(items, enabled, weightFn) {
  if (items.length === 0) return null;
  if (!enabled || items.length === 1) {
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
