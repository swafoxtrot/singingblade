// =========================================================
// MUSIC THEORY ENGINE — Driven by MIDI note numbers
// MIDI 60 = C4 (middle C), MIDI 69 = A4 (440 Hz)
// Includes true diatonic enharmonic spelling, compound
// intervals, close & spread triads, voice-leading chains,
// and 7th-chord shell voicings (R-3-7 / R-7-3).
// =========================================================

export const NOTE_NAMES_SHARP = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const NOTE_NAMES_FLAT  = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
export const NATURAL_PITCH_CLASSES = new Set([0, 2, 4, 5, 7, 9, 11]);

const LETTERS = ['C', 'D', 'E', 'F', 'G', 'A', 'B'];
const LETTER_PCS = [0, 2, 4, 5, 7, 9, 11];

// Open-string MIDI notes ordered from LOWEST string (0) to HIGHEST string (N-1)
export const TUNINGS = {
  standard: {
    name: 'Guitar Standard (E A D G B e)',
    midis: [40, 45, 50, 55, 59, 64],
  },
  dropD: {
    name: 'Guitar Drop D (D A D G B e)',
    midis: [38, 45, 50, 55, 59, 64],
  },
  ebStandard: {
    name: 'Guitar Eb Standard (Half-Step Down)',
    midis: [39, 44, 49, 54, 58, 63],
  },
  dadgad: {
    name: 'Guitar DADGAD',
    midis: [38, 45, 50, 55, 57, 62],
  },
  bassStandard: {
    name: '4-String Bass Standard (E A D G)',
    midis: [28, 33, 38, 43],
  },
};

export const INTERVALS = [
  { semitones: 1,  short: 'm2',  name: 'Minor 2nd',  letterOffset: 1 },
  { semitones: 2,  short: 'M2',  name: 'Major 2nd',  letterOffset: 1 },
  { semitones: 3,  short: 'm3',  name: 'Minor 3rd',  letterOffset: 2 },
  { semitones: 4,  short: 'M3',  name: 'Major 3rd',  letterOffset: 2 },
  { semitones: 5,  short: 'P4',  name: 'Perfect 4th', letterOffset: 3 },
  { semitones: 6,  short: 'TT',  name: 'Tritone (d5/A4)', letterOffset: 4 },
  { semitones: 7,  short: 'P5',  name: 'Perfect 5th', letterOffset: 4 },
  { semitones: 8,  short: 'm6',  name: 'Minor 6th',  letterOffset: 5 },
  { semitones: 9,  short: 'M6',  name: 'Major 6th',  letterOffset: 5 },
  { semitones: 10, short: 'm7',  name: 'Minor 7th',  letterOffset: 6 },
  { semitones: 11, short: 'M7',  name: 'Major 7th',  letterOffset: 6 },
  { semitones: 12, short: 'P8',  name: 'Octave (P8)', letterOffset: 0 },
];

export const COMPOUND_INTERVALS = [
  { semitones: 13, short: 'm9',  name: 'Minor 9th',   letterOffset: 1 },
  { semitones: 14, short: 'M9',  name: 'Major 9th',   letterOffset: 1 },
  { semitones: 17, short: 'P11', name: 'Perfect 11th', letterOffset: 3 },
  { semitones: 21, short: 'M13', name: 'Major 13th',  letterOffset: 5 },
];

export const ALL_INTERVALS = [...INTERVALS, ...COMPOUND_INTERVALS];

export const INTERVAL_PRESETS = [
  { label: 'Core (3rds, 4th, 5th, 8ve)', semitones: [3, 4, 5, 7, 12] },
  { label: '2nds & 3rds', semitones: [1, 2, 3, 4] },
  { label: '6ths & 7ths', semitones: [8, 9, 10, 11] },
  { label: 'All 12', semitones: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] },
];

export const TRIAD_QUALITIES = [
  { key: 'maj', name: 'Major',      short: 'Maj', intervals: [0, 4, 7], degrees: ['R', '3', '5'] },
  { key: 'min', name: 'Minor',      short: 'Min', intervals: [0, 3, 7], degrees: ['R', 'b3', '5'] },
  { key: 'dim', name: 'Diminished', short: 'Dim', intervals: [0, 3, 6], degrees: ['R', 'b3', 'b5'] },
  { key: 'aug', name: 'Augmented',  short: 'Aug', intervals: [0, 4, 8], degrees: ['R', '3', '#5'] },
];

export const TRIAD_INVERSIONS = [
  { key: 'root', label: 'Root Pos', order: [0, 1, 2] },
  { key: '1st',  label: '1st Inv',  order: [1, 2, 0] },
  { key: '2nd',  label: '2nd Inv',  order: [2, 0, 1] },
];

export const SEVENTH_QUALITIES = [
  { key: 'maj7', name: 'Major 7th',         short: 'maj7', third: 4, seventh: 11, thirdDeg: '3',  seventhDeg: '7' },
  { key: 'dom7', name: 'Dominant 7th',      short: '7',    third: 4, seventh: 10, thirdDeg: '3',  seventhDeg: 'b7' },
  { key: 'm7',   name: 'Minor 7th',         short: 'm7',   third: 3, seventh: 10, thirdDeg: 'b3', seventhDeg: 'b7' },
  { key: 'm7b5', name: 'Half-Diminished 7', short: 'm7b5', third: 3, seventh: 10, fifth: 6, thirdDeg: 'b3', seventhDeg: 'b7' },
];

export const SHELL_VOICING_TYPES = [
  { key: 'R-3-7', label: 'R–3–7 Shell', roles: ['root', 'third', 'seventh'] },
  { key: 'R-7-3', label: 'R–7–3 Shell', roles: ['root', 'seventh', 'third'] },
];


export function resolveTuning(settings) {
  const key = settings?.tuning || "standard";
  const capoFret = Math.max(0, Math.min(7, Number(settings?.capoFret) || 0));
  let base = TUNINGS[key];
  if (!base && Array.isArray(settings?.customTunings)) {
    base = settings.customTunings.find((t) => t.id === key);
  }
  if (!base) base = TUNINGS.standard;
  const baseMidis = [...base.midis];
  return {
    key,
    name: base.name,
    midis: baseMidis,
    baseMidis,
    capoFret,
    effectiveMidis: baseMidis.map((m) => m + capoFret),
  };
}

export function getEffectiveFretBounds(settings, isPortrait = false) {
  const capoFret = Math.max(0, Math.min(7, Number(settings?.capoFret) || 0));
  let minFret = Math.max(0, Math.min(12, Number(settings?.minFret) || 0));
  let maxFret = Math.max(0, Math.min(12, Number(settings?.maxFret) ?? 12));
  if (isPortrait) {
    const span = Math.min(5, Math.max(3, maxFret - minFret));
    if (capoFret > 0) {
      minFret = capoFret;
      maxFret = Math.min(12, capoFret + span);
    } else {
      minFret = Math.min(minFret, 5);
      maxFret = Math.min(maxFret, 5);
    }
  } else if (capoFret > 0) {
    minFret = Math.max(minFret, capoFret);
    if (maxFret < minFret) maxFret = Math.min(12, minFret + 5);
  }
  if (minFret > maxFret) [minFret, maxFret] = [maxFret, minFret];
  return { minFret, maxFret, capoFret };
}

export function midiToFreq(midi) {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

export function midiToPitchClass(midi) {
  return ((midi % 12) + 12) % 12;
}

export function midiToOctave(midi) {
  return Math.floor(midi / 12) - 1;
}

export function isNaturalPitchClass(pc) {
  return NATURAL_PITCH_CLASSES.has(((pc % 12) + 12) % 12);
}

export function formatPitchClass(pc, accidentalMode = 'both') {
  const norm = ((pc % 12) + 12) % 12;
  if (accidentalMode === 'flats') return NOTE_NAMES_FLAT[norm];
  if (accidentalMode === 'sharps' || accidentalMode === 'natural') return NOTE_NAMES_SHARP[norm];
  if (isNaturalPitchClass(norm)) return NOTE_NAMES_SHARP[norm];
  return `${NOTE_NAMES_SHARP[norm]}/${NOTE_NAMES_FLAT[norm]}`;
}

export function formatMidiNote(midi, accidentalMode = 'both') {
  return `${formatPitchClass(midiToPitchClass(midi), accidentalMode)}${midiToOctave(midi)}`;
}

export function ordinal(n) {
  const suffixes = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return n + (suffixes[(v - 20) % 10] || suffixes[v] || suffixes[0]);
}

// =========================================================
// TRUE DIATONIC ENHARMONIC SPELLING
// =========================================================
function signedPcDiff(targetPc, naturalPc) {
  let d = ((targetPc - naturalPc) % 12 + 12) % 12;
  if (d > 6) d -= 12;
  return d;
}

function accStr(diff) {
  if (diff === 0) return '';
  if (diff === 1) return '#';
  if (diff === -1) return 'b';
  if (diff === 2) return '##';
  if (diff === -2) return 'bb';
  return '';
}

function pickRootCandidate(rootPc, accidentalMode = 'both') {
  const norm = midiToPitchClass(rootPc);
  const natIdx = LETTER_PCS.indexOf(norm);
  if (natIdx !== -1) {
    return [{ letterIdx: natIdx, name: LETTERS[natIdx], bias: 0 }];
  }
  const sharpIdx = LETTER_PCS.indexOf(midiToPitchClass(norm - 1));
  const flatIdx = LETTER_PCS.indexOf(midiToPitchClass(norm + 1));
  return [
    {
      letterIdx: sharpIdx,
      name: `${LETTERS[sharpIdx]}#`,
      bias: accidentalMode === 'sharps' ? -0.7 : accidentalMode === 'flats' ? 0.9 : (norm === 6 ? -0.15 : 0.15),
    },
    {
      letterIdx: flatIdx,
      name: `${LETTERS[flatIdx]}b`,
      bias: accidentalMode === 'flats' ? -0.7 : accidentalMode === 'sharps' ? 0.9 : (norm === 6 ? 0.15 : -0.15),
    },
  ];
}

/**
 * Spells a root + interval target diatonically (e.g., D + M3 -> F#, E + m3 -> G, C + m2 -> Db).
 */
export function spellIntervalPair(rootPc, semitones, direction = 'asc', accidentalMode = 'both') {
  const cleanMode = accidentalMode === 'natural' ? 'both' : accidentalMode;
  const intDef = getIntervalBySemitones(semitones);
  const offset = intDef?.letterOffset ?? 0;
  const normRoot = midiToPitchClass(rootPc);
  const targetPc = direction === 'desc'
    ? midiToPitchClass(normRoot - semitones)
    : midiToPitchClass(normRoot + semitones);

  const candidates = pickRootCandidate(normRoot, cleanMode);
  let best = null;

  for (const cand of candidates) {
    const tLetterIdx = direction === 'desc'
      ? (cand.letterIdx - offset + 7) % 7
      : (cand.letterIdx + offset) % 7;
    const diff = signedPcDiff(targetPc, LETTER_PCS[tLetterIdx]);
    const rawTarget = `${LETTERS[tLetterIdx]}${accStr(diff)}`;
    const awkward = rawTarget === 'E#' || rawTarget === 'Fb' || rawTarget === 'B#' || rawTarget === 'Cb';
    const score = cand.bias + (Math.abs(diff) > 1 ? 8 : Math.abs(diff) * 0.35) + (awkward ? 2.5 : 0);

    const targetName = Math.abs(diff) > 1
      ? (cleanMode === 'flats' ? NOTE_NAMES_FLAT[targetPc] : NOTE_NAMES_SHARP[targetPc])
      : rawTarget;

    if (!best || score < best.score) {
      best = { rootName: cand.name, targetName, score };
    }
  }
  return best;
}

/**
 * Spells a chord root and its intervals diatonically (e.g., F# dim -> F#, A, C).
 */
export function spellChordTones(rootPc, intervals, letterOffsets, accidentalMode = 'both') {
  const cleanMode = accidentalMode === 'natural' ? 'both' : accidentalMode;
  const normRoot = midiToPitchClass(rootPc);
  const candidates = pickRootCandidate(normRoot, cleanMode);
  let best = null;

  for (const cand of candidates) {
    let score = cand.bias;
    const names = [];
    const byPc = {};
    for (let i = 0; i < intervals.length; i++) {
      const targetPc = midiToPitchClass(normRoot + intervals[i]);
      const lIdx = (cand.letterIdx + (letterOffsets[i] ?? 0)) % 7;
      const diff = signedPcDiff(targetPc, LETTER_PCS[lIdx]);
      const raw = `${LETTERS[lIdx]}${accStr(diff)}`;
      const awkward = raw === 'E#' || raw === 'Fb' || raw === 'B#' || raw === 'Cb';
      score += (Math.abs(diff) > 1 ? 8 : Math.abs(diff) * 0.35) + (awkward ? 2.5 : 0);
      const finalName = Math.abs(diff) > 1
        ? (cleanMode === 'flats' ? NOTE_NAMES_FLAT[targetPc] : NOTE_NAMES_SHARP[targetPc])
        : raw;
      names.push(finalName);
      byPc[targetPc] = finalName;
    }
    if (!best || score < best.score) {
      best = { rootName: cand.name, names, byPc, score };
    }
  }
  return best;
}

export function getStringInfo(tuningMidis, stringIndex, accidentalMode = 'sharps') {
  const totalStrings = tuningMidis.length;
  const openMidi = tuningMidis[stringIndex];
  const stringNumber = totalStrings - stringIndex;
  const pc = midiToPitchClass(openMidi);
  const baseName = formatPitchClass(pc, accidentalMode === 'flats' ? 'flats' : 'sharps');
  const octave = midiToOctave(openMidi);

  const duplicateCount = tuningMidis.filter((m) => midiToPitchClass(m) === pc).length;
  const shortLabel =
    stringNumber === 1 && duplicateCount > 1 ? baseName.toLowerCase() : baseName;

  return {
    stringIndex,
    stringNumber,
    openMidi,
    shortLabel,
    promptLabel: `${ordinal(stringNumber)} string (${baseName}${octave})`,
  };
}

export function getNoteChoices(accidentalMode = 'both') {
  const pcs = accidentalMode === 'natural'
    ? [0, 2, 4, 5, 7, 9, 11]
    : [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];

  return pcs.map((pc) => ({
    pitchClass: pc,
    label: formatPitchClass(pc, accidentalMode),
    isAccidental: !isNaturalPitchClass(pc),
  }));
}

export function getIntervalBySemitones(semitones) {
  return ALL_INTERVALS.find((item) => item.semitones === semitones) || null;
}

export function getIntervalChoices(activeIntervals, includeCompound = false) {
  const sourceList = includeCompound ? ALL_INTERVALS : INTERVALS;
  const activeSet = new Set(activeIntervals);
  const filtered = sourceList.filter((item) => activeSet.has(item.semitones));
  return filtered.length > 0 ? filtered : INTERVALS;
}

/**
 * Builds every valid (stringIndex, fret) position matching current user settings
 * for Name That Note and Note Finder drills.
 */
export function buildQuestionPool(settings) {
  const tuning = resolveTuning(settings);
  const pool = [];

  for (const stringIndex of settings.activeStrings) {
    const openMidi = tuning.midis[stringIndex];
    if (openMidi === undefined) continue;

    for (let fret = settings.minFret; fret <= settings.maxFret; fret++) {
      const midi = openMidi + fret;
      const pitchClass = midiToPitchClass(midi);
      if (settings.accidentalMode === 'natural' && !isNaturalPitchClass(pitchClass)) {
        continue;
      }
      pool.push({ stringIndex, fret, midi, pitchClass });
    }
  }

  return pool;
}

/**
 * Builds playable interval pairs grouped by semitone distance.
 * Supports optional compound intervals (m9, M9, P11, M13) when in 0-12 range.
 */
export function buildIntervalQuestionMap(settings, { includeCompound = false } = {}) {
  const tuning = resolveTuning(settings);
  const baseAllowed = Array.isArray(settings.activeIntervals) && settings.activeIntervals.length > 0
    ? settings.activeIntervals
    : INTERVALS.map((i) => i.semitones);
  const compoundList = includeCompound ? COMPOUND_INTERVALS.map((c) => c.semitones) : [];
  const allowedSemitones = new Set([...baseAllowed, ...compoundList]);
  const directionPref = settings.intervalDirection || 'asc';

  const positions = [];
  for (const stringIndex of settings.activeStrings) {
    const openMidi = tuning.midis[stringIndex];
    if (openMidi === undefined) continue;
    for (let fret = settings.minFret; fret <= settings.maxFret; fret++) {
      positions.push({
        stringIndex,
        fret,
        midi: openMidi + fret,
        pitchClass: midiToPitchClass(openMidi + fret),
      });
    }
  }

  const comfortableMap = new Map();
  const fallbackMap = new Map();

  for (let i = 0; i < positions.length; i++) {
    const root = positions[i];
    for (let j = 0; j < positions.length; j++) {
      if (i === j) continue;
      const target = positions[j];
      const delta = target.midi - root.midi;
      if (delta === 0) continue;

      const direction = delta > 0 ? 'asc' : 'desc';
      if (directionPref !== 'both' && direction !== directionPref) continue;

      const semitones = Math.abs(delta);
      if (!allowedSemitones.has(semitones)) continue;

      const fretSpan = Math.abs(target.fret - root.fret);
      const stringSpan = Math.abs(target.stringIndex - root.stringIndex);
      const involvesOpen = root.fret === 0 || target.fret === 0;

      const pair = { root, target, semitones, signedSemitones: delta, direction };

      const maxStrings = semitones > 12 ? 5 : 3;
      const maxFretReach = semitones > 12 ? 6 : 4;
      const isComfortable =
        stringSpan <= maxStrings &&
        (involvesOpen ? Math.max(root.fret, target.fret) <= 5 || fretSpan <= maxFretReach : fretSpan <= maxFretReach);

      if (isComfortable) {
        if (!comfortableMap.has(semitones)) comfortableMap.set(semitones, []);
        comfortableMap.get(semitones).push(pair);
      } else {
        if (!fallbackMap.has(semitones)) fallbackMap.set(semitones, []);
        fallbackMap.get(semitones).push(pair);
      }
    }
  }

  const result = new Map();
  for (const semitones of allowedSemitones) {
    const list = comfortableMap.get(semitones) || fallbackMap.get(semitones);
    if (list && list.length > 0) {
      result.set(semitones, list);
    }
  }

  return result;
}

// =========================================================
// TRIAD VOICINGS (Close Contiguous + Open/Spread + Chains)
// =========================================================
export function getTriadStringSets(totalStrings, includeSpread = false) {
  const sets = [];
  // Contiguous 3-string sets (e.g. 0-1-2, 1-2-3, 2-3-4, 3-4-5)
  for (let s = 0; s <= totalStrings - 3; s++) {
    sets.push({ strings: [s, s + 1, s + 2], spread: false, label: `${totalStrings - s}-${totalStrings - s - 1}-${totalStrings - s - 2}` });
  }
  if (includeSpread && totalStrings >= 5) {
    // Non-contiguous open/spread string sets (e.g. 6-4-2 = [0,2,4], 5-3-1 = [1,3,5])
    sets.push({ strings: [0, 2, 4], spread: true, label: `${totalStrings}-${totalStrings - 2}-${totalStrings - 4} (Spread)` });
    if (totalStrings >= 6) {
      sets.push({ strings: [1, 3, 5], spread: true, label: `${totalStrings - 1}-${totalStrings - 3}-${totalStrings - 5} (Spread)` });
    }
  }
  return sets;
}

export function findTriadVoicings({
  rootPc,
  qualityKey,
  inversionKey,
  stringSet,
  tuningMidis,
  minFret,
  maxFret,
  maxSpan = 4,
}) {
  const qual = TRIAD_QUALITIES.find((q) => q.key === qualityKey) || TRIAD_QUALITIES[0];
  const inv = TRIAD_INVERSIONS.find((i) => i.key === inversionKey) || TRIAD_INVERSIONS[0];
  const [sLow, sMid, sHigh] = stringSet.strings;

  const toneIndices = inv.order; // [bassToneIdx, midToneIdx, topToneIdx]
  const targetPcs = toneIndices.map((idx) => midiToPitchClass(rootPc + qual.intervals[idx]));
  const targetDegs = toneIndices.map((idx) => qual.degrees[idx]);

  const fretOptions = [0, 1, 2].map((i) => {
    const sIdx = stringSet.strings[i];
    const openPc = midiToPitchClass(tuningMidis[sIdx]);
    const frets = [];
    for (let f = minFret; f <= maxFret; f++) {
      if (midiToPitchClass(openPc + f) === targetPcs[i]) frets.push(f);
    }
    return frets;
  });

  const voicings = [];
  for (const f0 of fretOptions[0]) {
    for (const f1 of fretOptions[1]) {
      for (const f2 of fretOptions[2]) {
        const fretted = [f0, f1, f2].filter((f) => f > 0);
        const span = fretted.length > 1 ? Math.max(...fretted) - Math.min(...fretted) : 0;
        const openReach = [f0, f1, f2].includes(0) ? Math.max(f0, f1, f2) : 0;
        if (span > maxSpan || (openReach > 5 && span > maxSpan)) continue;

        const notes = [
          { stringIndex: sLow,  fret: f0, midi: tuningMidis[sLow] + f0,  pc: targetPcs[0], degree: targetDegs[0], isRoot: toneIndices[0] === 0 },
          { stringIndex: sMid,  fret: f1, midi: tuningMidis[sMid] + f1,  pc: targetPcs[1], degree: targetDegs[1], isRoot: toneIndices[1] === 0 },
          { stringIndex: sHigh, fret: f2, midi: tuningMidis[sHigh] + f2, pc: targetPcs[2], degree: targetDegs[2], isRoot: toneIndices[2] === 0 },
        ];
        const avgFret = (f0 + f1 + f2) / 3;
        voicings.push({
          rootPc,
          quality: qual,
          inversion: inv,
          stringSet,
          notes,
          avgFret,
        });
      }
    }
  }
  return voicings;
}

export function buildTriadQuestionPool(settings) {
  const tuning = resolveTuning(settings);
  const totalStrings = tuning.midis.length;
  if (totalStrings < 3) return [];

  const activeSet = new Set(settings.activeStrings);
  const stringSets = getTriadStringSets(totalStrings, Boolean(settings.triadSpread))
    .filter((ss) => ss.strings.every((s) => activeSet.has(s)));
  if (stringSets.length === 0) return [];

  const allowedQualities = Array.isArray(settings.triadQualities) && settings.triadQualities.length > 0
    ? settings.triadQualities
    : ['maj', 'min'];
  const allowedInversions = Array.isArray(settings.triadInversions) && settings.triadInversions.length > 0
    ? settings.triadInversions
    : ['root', '1st', '2nd'];

  const roots = settings.accidentalMode === 'natural'
    ? [0, 2, 4, 5, 7, 9, 11]
    : [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];

  const pool = [];
  for (const rootPc of roots) {
    for (const qualityKey of allowedQualities) {
      for (const inversionKey of allowedInversions) {
        for (const stringSet of stringSets) {
          const found = findTriadVoicings({
            rootPc,
            qualityKey,
            inversionKey,
            stringSet,
            tuningMidis: tuning.midis,
            minFret: settings.minFret,
            maxFret: settings.maxFret,
            maxSpan: stringSet.spread ? 5 : 4,
          });
          pool.push(...found);
        }
      }
    }
  }
  return pool;
}

/**
 * Generates a 3–4 chord Voice-Leading Chain on a single 3-string set,
 * minimizing average fret distance between consecutive inversions.
 */
export function buildVoiceLeadingChain(settings, chainLen = 4) {
  const tuning = resolveTuning(settings);
  const totalStrings = tuning.midis.length;
  const activeSet = new Set(settings.activeStrings);
  const stringSets = getTriadStringSets(totalStrings, Boolean(settings.triadSpread))
    .filter((ss) => ss.strings.every((s) => activeSet.has(s)));
  if (stringSets.length === 0) return [];

  const stringSet = stringSets[Math.floor(Math.random() * stringSets.length)];
  const roots = settings.accidentalMode === 'natural'
    ? [0, 2, 4, 5, 7, 9, 11]
    : [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
  const tonic = roots[Math.floor(Math.random() * roots.length)];

  // Classic I - IV - V - I or i - iv - V - i style progression
  const isMinor = Math.random() < 0.35;
  const steps = isMinor
    ? [
        { rootPc: tonic, qualityKey: 'min' },
        { rootPc: midiToPitchClass(tonic + 5), qualityKey: 'min' },
        { rootPc: midiToPitchClass(tonic + 7), qualityKey: 'maj' },
        { rootPc: tonic, qualityKey: 'min' },
      ]
    : [
        { rootPc: tonic, qualityKey: 'maj' },
        { rootPc: midiToPitchClass(tonic + 5), qualityKey: 'maj' },
        { rootPc: midiToPitchClass(tonic + 7), qualityKey: 'maj' },
        { rootPc: tonic, qualityKey: 'maj' },
      ];

  const chain = [];
  let prevAvgFret = null;

  for (const step of steps.slice(0, chainLen)) {
    const candidates = [];
    for (const inv of TRIAD_INVERSIONS) {
      candidates.push(
        ...findTriadVoicings({
          rootPc: step.rootPc,
          qualityKey: step.qualityKey,
          inversionKey: inv.key,
          stringSet,
          tuningMidis: tuning.midis,
          minFret: settings.minFret,
          maxFret: settings.maxFret,
          maxSpan: stringSet.spread ? 5 : 4,
        })
      );
    }
    if (candidates.length === 0) return [];

    if (prevAvgFret === null) {
      const pick = candidates[Math.floor(Math.random() * candidates.length)];
      chain.push(pick);
      prevAvgFret = pick.avgFret;
    } else {
      candidates.sort((a, b) => Math.abs(a.avgFret - prevAvgFret) - Math.abs(b.avgFret - prevAvgFret));
      const pick = candidates[0];
      chain.push(pick);
      prevAvgFret = pick.avgFret;
    }
  }

  return chain;
}

// =========================================================
// 7TH CHORD SHELL VOICINGS (R-3-7 & R-7-3)
// =========================================================
export function buildSeventhShellPool(settings) {
  const tuning = resolveTuning(settings);
  const totalStrings = tuning.midis.length;
  if (totalStrings < 4) return [];

  const activeSet = new Set(settings.activeStrings);
  // Classic guitar shell string sets: [lowRoot, mid, high] (e.g. [0,2,3], [1,2,3], [1,3,4])
  const candidateSets = [
    [0, 2, 3],
    [1, 2, 3],
    [1, 3, 4],
    [0, 1, 2],
    [2, 3, 4],
  ].filter((ss) => ss.every((s) => s < totalStrings && activeSet.has(s)));

  if (candidateSets.length === 0) return [];

  const roots = settings.accidentalMode === 'natural'
    ? [0, 2, 4, 5, 7, 9, 11]
    : [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];

  const pool = [];
  for (const rootPc of roots) {
    for (const qual of SEVENTH_QUALITIES) {
      for (const shape of SHELL_VOICING_TYPES) {
        const pcs = shape.roles.map((r) => {
          if (r === 'root') return rootPc;
          if (r === 'third') return midiToPitchClass(rootPc + qual.third);
          return midiToPitchClass(rootPc + qual.seventh);
        });
        const degs = shape.roles.map((r) => {
          if (r === 'root') return 'R';
          if (r === 'third') return qual.thirdDeg;
          return qual.seventhDeg;
        });

        for (const ss of candidateSets) {
          const fretsPerStr = ss.map((sIdx, i) => {
            const openPc = midiToPitchClass(tuning.midis[sIdx]);
            const out = [];
            for (let f = settings.minFret; f <= settings.maxFret; f++) {
              if (midiToPitchClass(openPc + f) === pcs[i]) out.push(f);
            }
            return out;
          });

          for (const f0 of fretsPerStr[0]) {
            for (const f1 of fretsPerStr[1]) {
              for (const f2 of fretsPerStr[2]) {
                const fretted = [f0, f1, f2].filter((f) => f > 0);
                const span = fretted.length > 1 ? Math.max(...fretted) - Math.min(...fretted) : 0;
                if (span > 4) continue;

                const notes = [
                  { stringIndex: ss[0], fret: f0, midi: tuning.midis[ss[0]] + f0, pc: pcs[0], degree: degs[0], role: shape.roles[0] },
                  { stringIndex: ss[1], fret: f1, midi: tuning.midis[ss[1]] + f1, pc: pcs[1], degree: degs[1], role: shape.roles[1] },
                  { stringIndex: ss[2], fret: f2, midi: tuning.midis[ss[2]] + f2, pc: pcs[2], degree: degs[2], role: shape.roles[2] },
                ];
                pool.push({
                  rootPc,
                  quality: qual,
                  shape,
                  stringSet: { strings: ss },
                  notes,
                });
              }
            }
          }
        }
      }
    }
  }
  return pool;
}
