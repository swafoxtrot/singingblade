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

/**
 * Returns short label for the fretboard edge (e.g. "e" for high E, "E" for low E)
 * and a clear spoken label for prompts (e.g. "1st string (E4)").
 */
export function getStringInfo(tuningMidis, stringIndex, accidentalMode = 'sharps') {
  const totalStrings = tuningMidis.length;
  const openMidi = tuningMidis[stringIndex];
  const stringNumber = totalStrings - stringIndex; // 1 = highest pitch string
  const pc = midiToPitchClass(openMidi);
  const baseName = formatPitchClass(pc, accidentalMode === 'flats' ? 'flats' : 'sharps');
  const octave = midiToOctave(openMidi);

  // Use lowercase for the 1st string if another string shares the same note name (like standard E/e)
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

/**
 * Builds the note keypad buttons for Name That Note mode.
 */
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

/**
 * Builds every valid (stringIndex, fret) position matching current user settings.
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