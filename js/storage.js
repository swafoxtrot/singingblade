// =========================================================
// SINGINGBLADE v4.1 — PERSISTENCE, ANALYTICS & BACKUP
// Includes: Settings, Per-Fret Mode-Filtered Heatmaps,
// Interval Confusion Matrix, Daily Goal & Practice Streak,
// and Full JSON Export / Restore.
// =========================================================
import { TUNINGS, INTERVALS, ALL_INTERVALS, resolveTuning } from './theory.js';

export const SETTINGS_STORAGE_KEY = 'singingblade_v4_settings';
export const STATS_STORAGE_KEY = 'singingblade_v4_stats';

export const VALID_MODES = [
  'identify',
  'find',
  'intervalId',
  'intervalFind',
  'intervalPro',
  'triad',
  'reverseTriad',
  'seventhShell',
  'scaleId',
  'progressions',
];

export const DEFAULT_SETTINGS = {
  mode: 'identify',
  tuning: 'standard',
  minFret: 0,
  maxFret: 12,
  activeStrings: [0, 1, 2, 3, 4, 5],
  accidentalMode: 'natural',
  specifyString: true,
  leftHanded: false,
  soundEnabled: true,
  autoAdvance: true,
  autoAdvanceMs: 900,
  weakSpotWeighting: true,
  wakeLockEnabled: true,
  hapticsEnabled: true,
  reducedMotion: false,
  activeIntervals: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
  intervalDirection: 'asc',
  intervalProBlind: false,
  intervalProCompound: false,
  triadQualities: ['maj', 'min'],
  triadInversions: ['root', '1st', '2nd'],
  triadChainMode: false,
  triadSpread: false,
  triadNoTrainingWheels: false,
  dailyGoal: 50,
  customTunings: [],
  capoFret: 0,
  metronomeBpm: 80,
  droneRoot: 'auto',
  progressionId: 'major_ii_v_i',
  progressionKey: 'random',
  progressionFocus: 'guideTones',
  lastMode: 'identify',
};

function todayKey() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function yesterdayKey() {
  const d = new Date(Date.now() - 86400000);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function createEmptyStats() {
  return {
    version: '4.2',
    cells: {},
    blitzBests: {},            // "s:f" -> { attempts, correct, totalMs, byCat: { notes: {...}, intervals: {...}, triads: {...}, chordsScales: {...} } }
    intervalConfusions: {}, // "expected:guessed" -> count
    daily: {
      goal: 50,
      streak: 0,
      lastDate: null,
      history: {},        // "YYYY-MM-DD" -> reps count
    },
  };
}

export function sanitizeSettings(raw) {
  const s = { ...DEFAULT_SETTINGS, ...(raw || {}) };
  s.customTunings = Array.isArray(s.customTunings)
    ? s.customTunings
        .filter((t) => t && typeof t.id === 'string' && typeof t.name === 'string' && Array.isArray(t.midis) && t.midis.length >= 4 && t.midis.length <= 6)
        .map((t) => ({ id: t.id, name: t.name.slice(0, 40), midis: t.midis.map((m) => Math.max(20, Math.min(84, Math.floor(Number(m) || 40)))) }))
    : [];
  const resolved = resolveTuning(s);
  s.tuning = resolved.key;
  const totalStrings = resolved.midis.length;
  s.capoFret = Math.max(0, Math.min(7, Number.isFinite(Number(s.capoFret)) ? Math.floor(Number(s.capoFret)) : 0));
  s.metronomeBpm = Math.max(40, Math.min(200, Number.isFinite(Number(s.metronomeBpm)) ? Math.floor(Number(s.metronomeBpm)) : 80));
  if (s.droneRoot !== 'auto') {
    const dr = Number(s.droneRoot);
    s.droneRoot = Number.isInteger(dr) && dr >= 0 && dr <= 11 ? dr : 'auto';
  }
  if (!['guideTones', 'triads'].includes(s.progressionFocus)) s.progressionFocus = 'guideTones';
  if (!VALID_MODES.includes(s.lastMode)) s.lastMode = 'identify';

  s.minFret = Math.max(0, Math.min(12, Number.isFinite(Number(s.minFret)) ? Math.floor(Number(s.minFret)) : 0));
  s.maxFret = Math.max(0, Math.min(12, Number.isFinite(Number(s.maxFret)) ? Math.floor(Number(s.maxFret)) : 12));
  if (s.minFret > s.maxFret) [s.minFret, s.maxFret] = [s.maxFret, s.minFret];

  const validStrings = Array.isArray(s.activeStrings)
    ? [...new Set(s.activeStrings.filter((i) => Number.isInteger(i) && i >= 0 && i < totalStrings))].sort((a, b) => a - b)
    : [];
  s.activeStrings = validStrings.length > 0
    ? validStrings
    : Array.from({ length: totalStrings }, (_, i) => i);

  if (!VALID_MODES.includes(s.mode)) s.mode = 'identify';
  if (!['both', 'sharps', 'flats', 'natural'].includes(s.accidentalMode)) s.accidentalMode = 'natural';
  if (!['asc', 'desc', 'both'].includes(s.intervalDirection)) s.intervalDirection = 'asc';

  const validInt = Array.isArray(s.activeIntervals)
    ? [...new Set(s.activeIntervals.filter((n) => Number.isInteger(n) && n >= 1 && n <= 12))].sort((a, b) => a - b)
    : [];
  s.activeIntervals = validInt.length > 0 ? validInt : [...DEFAULT_SETTINGS.activeIntervals];

  const validQuals = Array.isArray(s.triadQualities)
    ? s.triadQualities.filter((q) => ['maj', 'min', 'dim', 'aug'].includes(q))
    : [];
  s.triadQualities = validQuals.length > 0 ? validQuals : ['maj', 'min'];

  const validInvs = Array.isArray(s.triadInversions)
    ? s.triadInversions.filter((i) => ['root', '1st', '2nd'].includes(i))
    : [];
  s.triadInversions = validInvs.length > 0 ? validInvs : ['root', '1st', '2nd'];

  s.dailyGoal = Math.max(10, Math.min(300, Number.isFinite(Number(s.dailyGoal)) ? Math.floor(Number(s.dailyGoal)) : 50));

  return s;
}

export function loadSettings() {
  try {
    const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return sanitizeSettings(DEFAULT_SETTINGS);
    return sanitizeSettings(JSON.parse(raw));
  } catch {
    return sanitizeSettings(DEFAULT_SETTINGS);
  }
}

export function saveSettings(settings) {
  try {
    localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadStats() {
  try {
    const raw = localStorage.getItem(STATS_STORAGE_KEY);
    if (!raw) return createEmptyStats();
    const parsed = JSON.parse(raw);
    const base = createEmptyStats();
    return {
      ...base,
      ...parsed,
      cells: parsed.cells && typeof parsed.cells === 'object' ? parsed.cells : {},
      intervalConfusions: parsed.intervalConfusions && typeof parsed.intervalConfusions === 'object' ? parsed.intervalConfusions : {},
      daily: {
        ...base.daily,
        ...(parsed.daily || {}),
        history: parsed.daily?.history && typeof parsed.daily.history === 'object' ? parsed.daily.history : {},
      },
    };
  } catch {
    return createEmptyStats();
  }
}

export function saveStats(stats) {
  try {
    localStorage.setItem(STATS_STORAGE_KEY, JSON.stringify(stats));
  } catch {
    // Ignore storage quota errors
  }
}

export function modeToCategory(mode) {
  if (mode === 'identify' || mode === 'find') return 'notes';
  if (mode === 'intervalId' || mode === 'intervalFind' || mode === 'intervalPro') return 'intervals';
  if (mode === 'triad' || mode === 'reverseTriad') return 'triads';
  return 'chordsScales';
}

export function recordFretAttempt(stats, { stringIndex, fret, correct, elapsedMs, mode }) {
  const key = `${stringIndex}:${fret}`;
  const cat = modeToCategory(mode);
  if (!stats.cells[key]) {
    stats.cells[key] = { attempts: 0, correct: 0, totalMs: 0, byCat: {} };
  }
  const cell = stats.cells[key];
  const clampedMs = Math.max(150, Math.min(15000, Number(elapsedMs) || 1200));

  cell.attempts += 1;
  if (correct) cell.correct += 1;
  cell.totalMs += clampedMs;

  if (!cell.byCat) cell.byCat = {};
  if (!cell.byCat[cat]) cell.byCat[cat] = { attempts: 0, correct: 0, totalMs: 0 };
  cell.byCat[cat].attempts += 1;
  if (correct) cell.byCat[cat].correct += 1;
  cell.byCat[cat].totalMs += clampedMs;
}

export function recordDailyRep(stats, goal = 50) {
  const today = todayKey();
  const yest = yesterdayKey();
  if (!stats.daily) stats.daily = { goal, streak: 0, lastDate: null, history: {} };
  stats.daily.goal = goal;

  if (stats.daily.lastDate !== today) {
    if (stats.daily.lastDate === yest) {
      // Streak continues if yesterday met or practiced
      stats.daily.streak = Math.max(1, stats.daily.streak + 1);
    } else {
      stats.daily.streak = 1;
    }
    stats.daily.lastDate = today;
  }

  stats.daily.history[today] = (stats.daily.history[today] || 0) + 1;
}

export function getDailyProgress(stats, goal = 50) {
  const today = todayKey();
  const yest = yesterdayKey();
  const repsToday = stats.daily?.history?.[today] || 0;
  const lastDate = stats.daily?.lastDate || null;
  let streak = stats.daily?.streak || 0;
  if (lastDate !== today && lastDate !== yest) {
    streak = 0;
  }
  return {
    repsToday,
    goal,
    streak,
    pct: Math.min(100, Math.round((repsToday / Math.max(1, goal)) * 100)),
  };
}

export function getCellMetrics(stats, stringIndex, fret, filterCategory = 'all') {
  const cell = stats.cells?.[`${stringIndex}:${fret}`];
  if (!cell) return { attempts: 0, correct: 0, accuracy: null, avgMs: null };

  const bucket = filterCategory === 'all' ? cell : cell.byCat?.[filterCategory];
  if (!bucket || bucket.attempts === 0) {
    return { attempts: 0, correct: 0, accuracy: null, avgMs: null };
  }
  return {
    attempts: bucket.attempts,
    correct: bucket.correct,
    accuracy: bucket.correct / bucket.attempts,
    avgMs: bucket.totalMs / bucket.attempts,
  };
}

export function recordIntervalConfusion(stats, expectedSemitones, guessedSemitones) {
  if (!expectedSemitones || !guessedSemitones || expectedSemitones === guessedSemitones) return;
  if (!stats.intervalConfusions) stats.intervalConfusions = {};
  const key = `${expectedSemitones}:${guessedSemitones}`;
  stats.intervalConfusions[key] = (stats.intervalConfusions[key] || 0) + 1;
}

export function getTopIntervalConfusions(stats, limit = 3) {
  const map = stats.intervalConfusions || {};
  const list = Object.entries(map)
    .map(([key, count]) => {
      const [exp, guess] = key.split(':').map(Number);
      const expDef = ALL_INTERVALS.find((i) => i.semitones === exp);
      const guessDef = ALL_INTERVALS.find((i) => i.semitones === guess);
      return {
        expected: expDef?.short || `${exp}st`,
        guessed: guessDef?.short || `${guess}st`,
        count,
      };
    })
    .filter((item) => item.count > 0)
    .sort((a, b) => b.count - a.count);
  return list.slice(0, limit);
}

/**
 * Weak-spot weighted random picker for single-fret candidates.
 */
export function pickWeightedFretCandidate(pool, stats, enabled = true, filterCategory = 'all') {
  if (!pool || pool.length === 0) return null;
  if (!enabled) return pool[Math.floor(Math.random() * pool.length)];

  const weights = pool.map((c) => {
    const m = getCellMetrics(stats, c.stringIndex, c.fret, filterCategory);
    if (m.attempts === 0) return 1.6;
    const errorWeight = (1 - m.accuracy) * 3.5;
    const speedWeight = Math.min(2.0, (m.avgMs || 1000) / 2500);
    return 0.4 + errorWeight + speedWeight;
  });

  const total = weights.reduce((a, b) => a + b, 0);
  let r = Math.random() * total;
  for (let i = 0; i < pool.length; i++) {
    r -= weights[i];
    if (r <= 0) return pool[i];
  }
  return pool[pool.length - 1];
}

export function exportBackupJson(settings, stats) {
  return JSON.stringify(
    {
      app: 'SingingBlade',
      version: '4.2',
      exportedAt: new Date().toISOString(),
      settings,
      stats,
    },
    null,
    2
  );
}

export function parseBackupJson(jsonText) {
  const parsed = JSON.parse(jsonText);
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Invalid JSON backup');
  }
  const nextSettings = parsed.settings ? sanitizeSettings(parsed.settings) : null;
  const baseStats = createEmptyStats();
  const nextStats = parsed.stats
    ? {
        ...baseStats,
        ...parsed.stats,
        cells: parsed.stats.cells || {},
        intervalConfusions: parsed.stats.intervalConfusions || {},
        daily: {
          ...baseStats.daily,
          ...(parsed.stats.daily || {}),
          history: parsed.stats.daily?.history || {},
        },
      }
    : null;
  return { settings: nextSettings, stats: nextStats };
}


export function recordBlitzResult(stats, mode, score, total) {
  if (!stats.blitzBests) stats.blitzBests = {};
  const prev = stats.blitzBests[mode];
  const accuracy = total > 0 ? Math.round((score / total) * 100) : 0;
  if (!prev || score > prev.score || (score === prev.score && accuracy > prev.accuracy)) {
    stats.blitzBests[mode] = {
      score,
      total,
      accuracy,
      date: todayKey(),
    };
    return true;
  }
  return false;
}

export function getBlitzBest(stats, mode) {
  return stats?.blitzBests?.[mode] || null;
}
