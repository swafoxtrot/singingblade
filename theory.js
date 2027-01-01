// =========================================================
// SINGINGBLADE MUSIC THEORY ENGINE — Driven by MIDI numbers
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

export const TRIAD_QUALITIES = [
  { key: 'major',      name: 'Major',      short: 'Maj', intervals: [0, 4, 7] },
  { key: 'minor',      name: 'Minor',      short: 'Min', intervals: [0, 3, 7] },
  { key: 'diminished', name: 'Diminished', short: 'Dim', intervals: [0, 3, 6] },
  { key: 'augmented',  name: 'Augmented',  short: 'Aug', intervals: [0, 4, 8] },
];

export const TRIAD_INVERSIONS = [
  { key: 'root',   name: 'Root Position', short: 'Root Pos', bassToneIndex: 0 },
  { key: 'first',  name: '1st Inversion', short: '1st Inv',  bassToneIndex: 1 },
  { key: 'second', name: '2nd Inversion', short: '2nd Inv',  bassToneIndex: 2 },
  { key: 'any',    name: 'Any Inversion', short: 'Any Inv',  bassToneIndex: null },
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

export function getTriadQuality(key) {
  return TRIAD_QUALITIES.find((q) => q.key === key) || TRIAD_QUALITIES[0];
}

export function getTriadInversion(key) {
  return TRIAD_INVERSIONS.find((inv) => inv.key === key) || TRIAD_INVERSIONS[0];
}

export function getTriadTonePcs(rootPc, qualityKey) {
  const q = getTriadQuality(qualityKey);
  return q.intervals.map((step) => midiToPitchClass(rootPc + step));
}

export function formatStringSetLabel(tuningMidis, stringIndices, accidentalMode = 'sharps') {
  // Display highest-to-lowest string numbers like "Str 1-2-3 (G-B-e)"
  const sortedLowToHigh = [...stringIndices].sort((a, b) => a - b);
  const nums = [...sortedLowToHigh]
    .reverse()
    .map((s) => tuningMidis.length - s)
    .join('-');
  const names = sortedLowToHigh
    .map((s) => getStringInfo(tuningMidis, s, accidentalMode).shortLabel)
    .join('-');
  return `Str ${nums} (${names})`;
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
 * interval gets balanced practice weight.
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

  const result = new Map();
  for (const semitones of allowedSemitones) {
    const list = comfortableMap.get(semitones) || fallbackMap.get(semitones);
    if (list && list.length > 0) {
      result.set(semitones, list);
    }
  }

  return result;
}

/**
 * Builds guaranteed-playable closed-position guitar triads on contiguous 3-string sets
 * within [settings.minFret, settings.maxFret].
 */
export function buildTriadQuestionPool(settings) {
  const tuning = TUNINGS[settings.tuning] || TUNINGS.standard;
  const activeSet = new Set(settings.activeStrings);
  const totalStrings = tuning.midis.length;

  // Find all contiguous 3-string sets where all 3 strings are active
  const stringSets = [];
  for (let s = 0; s <= totalStrings - 3; s++) {
    if (activeSet.has(s) && activeSet.has(s + 1) && activeSet.has(s + 2)) {
      stringSets.push([s, s + 1, s + 2]);
    }
  }
  if (stringSets.length === 0) return [];

  const qualities = (Array.isArray(settings.triadQualities) && settings.triadQualities.length > 0)
    ? settings.triadQualities
    : ['major', 'minor'];
  const inversions = (Array.isArray(settings.triadInversions) && settings.triadInversions.length > 0)
    ? settings.triadInversions
    : ['root', 'first', 'second', 'any'];

  const roots = settings.accidentalMode === 'natural'
    ? [0, 2, 4, 5, 7, 9, 11]
    : [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];

  const pool = [];

  for (const stringSet of stringSets) {
    const [s0, s1, s2] = stringSet;
    const o0 = tuning.midis[s0];
    const o1 = tuning.midis[s1];
    const o2 = tuning.midis[s2];

    for (const rootPc of roots) {
      for (const qualityKey of qualities) {
        const tonePcs = getTriadTonePcs(rootPc, qualityKey); // [root, 3rd, 5th]
        const toneSet = new Set(tonePcs);

        // Collect all comfortable playable voicings on this 3-string set in range
        const voicingsByInv = { root: [], first: [], second: [], any: [] };

        for (let f0 = settings.minFret; f0 <= settings.maxFret; f0++) {
          const m0 = o0 + f0;
          const pc0 = midiToPitchClass(m0);
          if (!toneSet.has(pc0)) continue;

          for (let f1 = settings.minFret; f1 <= settings.maxFret; f1++) {
            const m1 = o1 + f1;
            if (m1 <= m0) continue;
            const pc1 = midiToPitchClass(m1);
            if (!toneSet.has(pc1) || pc1 === pc0) continue;

            for (let f2 = settings.minFret; f2 <= settings.maxFret; f2++) {
              const m2 = o2 + f2;
              if (m2 <= m1) continue;
              const pc2 = midiToPitchClass(m2);
              if (!toneSet.has(pc2) || pc2 === pc0 || pc2 === pc1) continue;

              // Enforce realistic guitar hand stretch
              const fretsUsed = [f0, f1, f2];
              const fretted = fretsUsed.filter((f) => f > 0);
              const hasOpen = fretted.length < 3;
              if (fretted.length > 0) {
                const span = Math.max(...fretted) - Math.min(...fretted);
                if (span > 4) continue;
                if (hasOpen && Math.max(...fretted) > 5) continue;
              }

              const voicing = [
                { stringIndex: s0, fret: f0, midi: m0, pitchClass: pc0 },
                { stringIndex: s1, fret: f1, midi: m1, pitchClass: pc1 },
                { stringIndex: s2, fret: f2, midi: m2, pitchClass: pc2 },
              ];

              // Lowest pitch (m0, since m0 < m1 < m2) determines inversion
              let invKey = 'root';
              if (pc0 === tonePcs[1]) invKey = 'first';
              else if (pc0 === tonePcs[2]) invKey = 'second';

              voicingsByInv[invKey].push(voicing);
              voicingsByInv.any.push(voicing);
            }
          }
        }

        for (const invKey of inversions) {
          const validVoicings = voicingsByInv[invKey];
          if (validVoicings && validVoicings.length > 0) {
            pool.push({
              stringSet,
              rootPc,
              qualityKey,
              inversionKey: invKey,
              tonePcs,
              sampleVoicing: validVoicings[0],
              voicings: validVoicings,
            });
          }
        }
      }
    }
  }

  return pool;
}

/**
 * Evaluates a user's 3-note fretboard selection against a Triad Trainer question.
 */
export function evaluateTriadSelection(selections, question, tuningMidis) {
  if (!Array.isArray(selections) || selections.length !== 3) {
    return { ok: false, reason: 'count' };
  }

  const targetStringSet = new Set(question.stringSet);
  const chosenStrings = new Set(selections.map((p) => p.stringIndex));
  const stringsMatch =
    chosenStrings.size === 3 &&
    [...chosenStrings].every((s) => targetStringSet.has(s));

  const enriched = selections
    .map((p) => {
      const midi = tuningMidis[p.stringIndex] + p.fret;
      return {
        ...p,
        midi,
        pitchClass: midiToPitchClass(midi),
        onTargetString: targetStringSet.has(p.stringIndex),
      };
    })
    .sort((a, b) => a.midi - b.midi);

  if (!stringsMatch) {
    return { ok: false, reason: 'strings', notes: enriched };
  }

  const expectedSet = new Set(question.tonePcs);
  const chosenPcs = new Set(enriched.map((n) => n.pitchClass));
  const tonesMatch =
    chosenPcs.size === 3 &&
    [...chosenPcs].every((pc) => expectedSet.has(pc));

  if (!tonesMatch) {
    return { ok: false, reason: 'tones', notes: enriched };
  }

  // Lowest pitch determines actual inversion
  const bassPc = enriched[0].pitchClass;
  let actualInvKey = 'root';
  if (bassPc === question.tonePcs[1]) actualInvKey = 'first';
  else if (bassPc === question.tonePcs[2]) actualInvKey = 'second';

  if (question.inversionKey !== 'any' && actualInvKey !== question.inversionKey) {
    return {
      ok: false,
      reason: 'inversion',
      actualInvKey,
      notes: enriched,
    };
  }

  return {
    ok: true,
    actualInvKey,
    notes: enriched,
  };
}