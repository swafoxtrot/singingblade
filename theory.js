// =========================================================
// MUSIC THEORY ENGINE — Driven by MIDI note numbers
// MIDI 60 = C4 (middle C), MIDI 69 = A4 (440 Hz)
// =========================================================

export const NOTE_NAMES_SHARP = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const NOTE_NAMES_FLAT  = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
export const NATURAL_PITCH_CLASSES = new Set([0, 2, 4, 5, 7, 9, 11]);

// Open-string MIDI notes ordered from LOWEST string (bottom) to HIGHEST string (top)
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
  { semitones: 1,  short: 'm2', name: 'Minor 2nd' },
  { semitones: 2,  short: 'M2', name: 'Major 2nd' },
  { semitones: 3,  short: 'm3', name: 'Minor 3rd' },
  { semitones: 4,  short: 'M3', name: 'Major 3rd' },
  { semitones: 5,  short: 'P4', name: 'Perfect 4th' },
  { semitones: 6,  short: 'TT', name: 'Tritone (d5/A4)' },
  { semitones: 7,  short: 'P5', name: 'Perfect 5th' },
  { semitones: 8,  short: 'm6', name: 'Minor 6th' },
  { semitones: 9,  short: 'M6', name: 'Major 6th' },
  { semitones: 10, short: 'm7', name: 'Minor 7th' },
  { semitones: 11, short: 'M7', name: 'Major 7th' },
  { semitones: 12, short: 'P8', name: 'Octave (P8)' },
];

export const INTERVAL_PRESETS = [
  { label: 'Core (3rds, 4th, 5th, 8ve)', semitones: [3, 4, 5, 7, 12] },
  { label: '2nds & 3rds', semitones: [1, 2, 3, 4] },
  { label: '6ths & 7ths', semitones: [8, 9, 10, 11] },
  { label: 'All 12', semitones: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] },
];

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

export function getStringInfo(tuningMidis, stringIndex, accidentalMode = 'sharps') {
  const totalStrings = tuningMidis.length;
  const openMidi = tuningMidis[stringIndex];
  const stringNumber = totalStrings - stringIndex; // 1 = highest pitch string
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
  return INTERVALS.find((item) => item.semitones === semitones) || null;
}

export function getIntervalChoices(activeIntervals) {
  const activeSet = new Set(activeIntervals);
  const filtered = INTERVALS.filter((item) => activeSet.has(item.semitones));
  return filtered.length > 0 ? filtered : INTERVALS;
}

/**
 * Builds every valid (stringIndex, fret) position matching current user settings
 * for Name That Note and Note Finder drills.
 */
export function buildQuestionPool(settings) {
  const tuning = TUNINGS[settings.tuning] || TUNINGS.standard;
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
 * Builds playable interval pairs grouped by semitone distance so every enabled
 * interval gets equal practice weight (not biased toward common 2nds/3rds).
 * Respects active strings, active orientation fret range, direction, and
 * realistic guitar hand stretch (<= 4 frets when both notes are fretted).
 */
export function buildIntervalQuestionMap(settings) {
  const tuning = TUNINGS[settings.tuning] || TUNINGS.standard;
  const allowedSemitones = new Set(
    Array.isArray(settings.activeIntervals) && settings.activeIntervals.length > 0
      ? settings.activeIntervals
      : INTERVALS.map((i) => i.semitones)
  );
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

      const pair = {
        root,
        target,
        semitones,
        signedSemitones: delta,
        direction,
      };

      // Comfortable playable shape: within a 4-fret stretch (or open-position reach) & <= 3 strings apart
      const isComfortable =
        stringSpan <= 3 &&
        (involvesOpen ? Math.max(root.fret, target.fret) <= 5 || fretSpan <= 4 : fretSpan <= 4);

      if (isComfortable) {
        if (!comfortableMap.has(semitones)) comfortableMap.set(semitones, []);
        comfortableMap.get(semitones).push(pair);
      } else {
        if (!fallbackMap.has(semitones)) fallbackMap.set(semitones, []);
        fallbackMap.get(semitones).push(pair);
      }
    }
  }

  // Merge: prefer comfortable guitar shapes, falling back only if an enabled interval had none
  // (e.g., practicing a P5 or P8 along a single active string).
  const result = new Map();
  for (const semitones of allowedSemitones) {
    const list = comfortableMap.get(semitones) || fallbackMap.get(semitones);
    if (list && list.length > 0) {
      result.set(semitones, list);
    }
  }

  return result;
}