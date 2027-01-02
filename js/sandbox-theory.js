// =========================================================
// SINGINGBLADE SANDBOX THEORY ENGINE
// Oolimo-inspired Chord Analyzer + Scale Explorer
// Supports any tuning, inversions/slash chords, alternate
// interpretations, true enharmonic spelling, and CAGED boxes
// =========================================================
import {
  NOTE_NAMES_FLAT,
  NOTE_NAMES_SHARP,
  formatMidiNote,
  formatPitchClass,
  getIntervalBySemitones,
  midiToOctave,
  midiToPitchClass,
} from './theory.js';

const LETTERS = ['C', 'D', 'E', 'F', 'G', 'A', 'B'];
const LETTER_PCS = [0, 2, 4, 5, 7, 9, 11];

// Semitone (0..11) -> default chord degree label & diatonic letter offset
const DEGREE_INFO = {
  0:  { label: 'R',   letterOffset: 0, role: 'root' },
  1:  { label: 'b2',  letterOffset: 1, role: 'tension' },
  2:  { label: '2',   letterOffset: 1, role: 'tension' },
  3:  { label: 'b3',  letterOffset: 2, role: 'guide' },
  4:  { label: '3',   letterOffset: 2, role: 'guide' },
  5:  { label: '4',   letterOffset: 3, role: 'tension' },
  6:  { label: 'b5',  letterOffset: 4, role: 'fifth' },
  7:  { label: '5',   letterOffset: 4, role: 'fifth' },
  8:  { label: '#5',  letterOffset: 4, role: 'fifth' },
  9:  { label: '6',   letterOffset: 5, role: 'tension' },
  10: { label: 'b7',  letterOffset: 6, role: 'guide' },
  11: { label: '7',   letterOffset: 6, role: 'guide' },
};

// =========================================================
// COMPREHENSIVE GUITAR & JAZZ CHORD FORMULA TABLE
// required: pitch classes (relative to root) that MUST exist
// optional: pitch classes allowed (e.g. 5th or 9th in shell/extended voicings)
// degreeMap: contextual degree names (e.g. 9 instead of 2, #11 instead of b5)
// priority: lower = more canonical/standard when two formulas match equally
// =========================================================
export const CHORD_FORMULAS = [
  // Triads & Suspended
  { suffix: '',          name: 'Major',                required: [0, 4, 7],       optional: [],       priority: 1,  degreeMap: { 4: '3', 7: '5' } },
  { suffix: 'm',         name: 'Minor',                required: [0, 3, 7],       optional: [],       priority: 1,  degreeMap: { 3: 'b3', 7: '5' } },
  { suffix: '5',         name: 'Power Chord',          required: [0, 7],          optional: [],       priority: 2,  degreeMap: { 7: '5' } },
  { suffix: 'sus4',      name: 'Suspended 4th',        required: [0, 5, 7],       optional: [],       priority: 3,  degreeMap: { 5: '4', 7: '5' } },
  { suffix: 'sus2',      name: 'Suspended 2nd',        required: [0, 2, 7],       optional: [],       priority: 3,  degreeMap: { 2: '2', 7: '5' } },
  { suffix: 'dim',       name: 'Diminished',           required: [0, 3, 6],       optional: [],       priority: 3,  degreeMap: { 3: 'b3', 6: 'b5' } },
  { suffix: 'aug',       name: 'Augmented',            required: [0, 4, 8],       optional: [],       priority: 4,  degreeMap: { 4: '3', 8: '#5' } },
  { suffix: '(b5)',      name: 'Major Flat 5',         required: [0, 4, 6],       optional: [],       priority: 8,  degreeMap: { 4: '3', 6: 'b5' } },

  // 7th Chords (with realistic optional 5th for guitar shell voicings!)
  { suffix: '7',         name: 'Dominant 7th',         required: [0, 4, 10],      optional: [7],      priority: 2,  degreeMap: { 4: '3', 7: '5', 10: 'b7' } },
  { suffix: 'maj7',      name: 'Major 7th',            required: [0, 4, 11],      optional: [7],      priority: 2,  degreeMap: { 4: '3', 7: '5', 11: '7' } },
  { suffix: 'm7',        name: 'Minor 7th',            required: [0, 3, 10],      optional: [7],      priority: 2,  degreeMap: { 3: 'b3', 7: '5', 10: 'b7' } },
  { suffix: 'm(maj7)',   name: 'Minor Major 7th',      required: [0, 3, 11],      optional: [7],      priority: 5,  degreeMap: { 3: 'b3', 7: '5', 11: '7' } },
  { suffix: 'm7b5',      name: 'Half-Diminished 7th',  required: [0, 3, 6, 10],   optional: [],       priority: 3,  degreeMap: { 3: 'b3', 6: 'b5', 10: 'b7' } },
  { suffix: 'dim7',      name: 'Diminished 7th',       required: [0, 3, 6, 9],    optional: [],       priority: 3,  degreeMap: { 3: 'b3', 6: 'b5', 9: 'bb7' } },
  { suffix: '7sus4',     name: 'Dominant 7th Sus4',    required: [0, 5, 10],      optional: [7],      priority: 4,  degreeMap: { 5: '4', 7: '5', 10: 'b7' } },
  { suffix: '7sus2',     name: 'Dominant 7th Sus2',    required: [0, 2, 10],      optional: [7],      priority: 6,  degreeMap: { 2: '2', 7: '5', 10: 'b7' } },
  { suffix: '7b5',       name: 'Dominant 7th Flat 5',  required: [0, 4, 6, 10],   optional: [],       priority: 6,  degreeMap: { 4: '3', 6: 'b5', 10: 'b7' } },
  { suffix: '7#5',       name: 'Augmented 7th',        required: [0, 4, 8, 10],   optional: [],       priority: 6,  degreeMap: { 4: '3', 8: '#5', 10: 'b7' } },
  { suffix: 'maj7#5',    name: 'Augmented Major 7th',  required: [0, 4, 8, 11],   optional: [],       priority: 7,  degreeMap: { 4: '3', 8: '#5', 11: '7' } },
  { suffix: 'maj7b5',    name: 'Major 7th Flat 5',     required: [0, 4, 6, 11],   optional: [],       priority: 8,  degreeMap: { 4: '3', 6: 'b5', 11: '7' } },

  // 6th & Add Chords
  { suffix: '6',         name: 'Major 6th',            required: [0, 4, 9],       optional: [7],      priority: 3,  degreeMap: { 4: '3', 7: '5', 9: '6' } },
  { suffix: 'm6',        name: 'Minor 6th',            required: [0, 3, 9],       optional: [7],      priority: 4,  degreeMap: { 3: 'b3', 7: '5', 9: '6' } },
  { suffix: '6/9',       name: 'Major 6/9',            required: [0, 4, 9, 2],    optional: [7],      priority: 4,  degreeMap: { 2: '9', 4: '3', 7: '5', 9: '6' } },
  { suffix: 'm6/9',      name: 'Minor 6/9',            required: [0, 3, 9, 2],    optional: [7],      priority: 5,  degreeMap: { 2: '9', 3: 'b3', 7: '5', 9: '6' } },
  { suffix: 'add9',      name: 'Major Add 9',          required: [0, 4, 2],       optional: [7],      priority: 3,  degreeMap: { 2: '9', 4: '3', 7: '5' } },
  { suffix: 'm(add9)',   name: 'Minor Add 9',          required: [0, 3, 2],       optional: [7],      priority: 4,  degreeMap: { 2: '9', 3: 'b3', 7: '5' } },
  { suffix: 'add11',     name: 'Major Add 11',         required: [0, 4, 5],       optional: [7],      priority: 6,  degreeMap: { 4: '3', 5: '11', 7: '5' } },
  { suffix: 'm(add11)',  name: 'Minor Add 11',         required: [0, 3, 5],       optional: [7],      priority: 6,  degreeMap: { 3: 'b3', 5: '11', 7: '5' } },
  { suffix: 'sus2sus4',  name: 'Suspended 2 & 4',      required: [0, 2, 5, 7],    optional: [],       priority: 7,  degreeMap: { 2: '2', 5: '4', 7: '5' } },

  // 9th, 11th, 13th & Altered Jazz Voicings
  { suffix: '9',         name: 'Dominant 9th',         required: [0, 4, 10, 2],   optional: [7],      priority: 3,  degreeMap: { 2: '9', 4: '3', 7: '5', 10: 'b7' } },
  { suffix: 'maj9',      name: 'Major 9th',            required: [0, 4, 11, 2],   optional: [7],      priority: 3,  degreeMap: { 2: '9', 4: '3', 7: '5', 11: '7' } },
  { suffix: 'm9',        name: 'Minor 9th',            required: [0, 3, 10, 2],   optional: [7],      priority: 3,  degreeMap: { 2: '9', 3: 'b3', 7: '5', 10: 'b7' } },
  { suffix: 'm(maj9)',   name: 'Minor Major 9th',      required: [0, 3, 11, 2],   optional: [7],      priority: 7,  degreeMap: { 2: '9', 3: 'b3', 7: '5', 11: '7' } },
  { suffix: '9sus4',     name: 'Dominant 9th Sus4',    required: [0, 5, 10, 2],   optional: [7],      priority: 5,  degreeMap: { 2: '9', 5: '4', 7: '5', 10: 'b7' } },
  { suffix: '7b9',       name: 'Dominant 7th Flat 9',  required: [0, 4, 10, 1],   optional: [7],      priority: 5,  degreeMap: { 1: 'b9', 4: '3', 7: '5', 10: 'b7' } },
  { suffix: '7#9',       name: 'Dominant 7th Sharp 9', required: [0, 4, 10, 3],   optional: [7],      priority: 4,  degreeMap: { 3: '#9', 4: '3', 7: '5', 10: 'b7' } },
  { suffix: '7#11',      name: 'Lydian Dominant',      required: [0, 4, 10, 6],   optional: [7, 2],   priority: 6,  degreeMap: { 2: '9', 4: '3', 6: '#11', 7: '5', 10: 'b7' } },
  { suffix: 'maj7#11',   name: 'Major 7th Sharp 11',   required: [0, 4, 11, 6],   optional: [7, 2],   priority: 6,  degreeMap: { 2: '9', 4: '3', 6: '#11', 7: '5', 11: '7' } },
  { suffix: '7b13',      name: 'Dominant 7th Flat 13', required: [0, 4, 10, 8],   optional: [7, 2],   priority: 6,  degreeMap: { 2: '9', 4: '3', 7: '5', 8: 'b13', 10: 'b7' } },
  { suffix: '7alt',      name: 'Altered Dominant',     required: [0, 4, 10, 1, 8],optional: [3, 6],   priority: 7,  degreeMap: { 1: 'b9', 3: '#9', 4: '3', 6: 'b5', 8: 'b13', 10: 'b7' } },
  { suffix: '7alt',      name: 'Altered Dominant',     required: [0, 4, 10, 3, 8],optional: [1, 6],   priority: 7,  degreeMap: { 1: 'b9', 3: '#9', 4: '3', 6: 'b5', 8: 'b13', 10: 'b7' } },
  { suffix: '11',        name: 'Dominant 11th',        required: [0, 10, 5],      optional: [4, 7, 2],priority: 7,  degreeMap: { 2: '9', 4: '3', 5: '11', 7: '5', 10: 'b7' } },
  { suffix: 'm11',       name: 'Minor 11th',           required: [0, 3, 10, 5],   optional: [7, 2],   priority: 4,  degreeMap: { 2: '9', 3: 'b3', 5: '11', 7: '5', 10: 'b7' } },
  { suffix: '13',        name: 'Dominant 13th',        required: [0, 4, 10, 9],   optional: [7, 2],   priority: 4,  degreeMap: { 2: '9', 4: '3', 7: '5', 9: '13', 10: 'b7' } },
  { suffix: 'maj13',     name: 'Major 13th',           required: [0, 4, 11, 9],   optional: [7, 2],   priority: 5,  degreeMap: { 2: '9', 4: '3', 7: '5', 9: '13', 11: '7' } },
  { suffix: 'm13',       name: 'Minor 13th',           required: [0, 3, 10, 9],   optional: [7, 2, 5],priority: 5,  degreeMap: { 2: '9', 3: 'b3', 5: '11', 7: '5', 9: '13', 10: 'b7' } },
  { suffix: '13sus4',    name: 'Dominant 13th Sus4',   required: [0, 5, 10, 9],   optional: [7, 2],   priority: 6,  degreeMap: { 2: '9', 5: '4', 7: '5', 9: '13', 10: 'b7' } },
];

// Starter guitar shapes (all within frets 0–5 for Portrait & Landscape compatibility!)
// frets array is ordered Low string (0) -> High string (5), null = muted
export const SANDBOX_CHORD_PRESETS = [
  { id: 'C',       label: 'C Major (Open)',   frets: [null, 3, 2, 0, 1, 0] },
  { id: 'G',       label: 'G Major (Open)',   frets: [3, 2, 0, 0, 0, 3] },
  { id: 'D',       label: 'D Major (Open)',   frets: [null, null, 0, 2, 3, 2] },
  { id: 'Am',      label: 'A Minor (Open)',   frets: [null, 0, 2, 2, 1, 0] },
  { id: 'Em',      label: 'E Minor (Open)',   frets: [0, 2, 2, 0, 0, 0] },
  { id: 'Cmaj7',   label: 'Cmaj7',            frets: [null, 3, 2, 0, 0, 0] },
  { id: 'Am7',     label: 'Am7',              frets: [null, 0, 2, 0, 1, 0] },
  { id: 'Dm7',     label: 'Dm7',              frets: [null, null, 0, 2, 1, 1] },
  { id: 'G7',      label: 'G7',               frets: [3, 2, 0, 0, 0, 1] },
  { id: 'Fmaj7',   label: 'Fmaj7',            frets: [null, null, 3, 2, 1, 0] },
  { id: 'Cadd9',   label: 'Cadd9',            frets: [null, 3, 2, 0, 3, 0] },
  { id: 'Dsus4',   label: 'Dsus4',            frets: [null, null, 0, 2, 3, 3] },
  { id: 'Asus2',   label: 'Asus2',            frets: [null, 0, 2, 2, 0, 0] },
  { id: 'B7',      label: 'B7 (Open)',        frets: [null, 2, 1, 2, 0, 2] },
  { id: 'Em9',     label: 'Em9',              frets: [0, 2, 0, 0, 0, 2] },
  { id: 'F#m7b5',  label: 'F#m7b5 (Half-Dim)',frets: [2, null, 2, 2, 1, null] },
  { id: 'G13',     label: 'G13 (Jazz Shell)', frets: [3, null, 3, 4, 5, null] },
];

// =========================================================
// ENHARMONIC ROOT & DEGREE SPELLING HELPERS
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

function degreeToLetterOffset(degreeLabel, semi) {
  const numMatch = String(degreeLabel || '').match(/\d+/);
  if (numMatch) {
    const n = Number(numMatch[0]);
    if (n >= 1) return (n - 1) % 7;
  }
  return DEGREE_INFO[semi]?.letterOffset ?? 0;
}

function pickBestRootSpelling(rootPc, semitoneList, degreeMap, accidentalMode = 'both') {
  const norm = midiToPitchClass(rootPc);
  const natIdx = LETTER_PCS.indexOf(norm);
  const candidates = natIdx !== -1
    ? [{ letterIdx: natIdx, name: LETTERS[natIdx], bias: 0 }]
    : [
        {
          letterIdx: LETTER_PCS.indexOf(midiToPitchClass(norm - 1)),
          name: `${LETTERS[LETTER_PCS.indexOf(midiToPitchClass(norm - 1))]}#`,
          bias: accidentalMode === 'sharps' ? -0.6 : accidentalMode === 'flats' ? 0.8 : (norm === 6 ? -0.15 : 0.12),
        },
        {
          letterIdx: LETTER_PCS.indexOf(midiToPitchClass(norm + 1)),
          name: `${LETTERS[LETTER_PCS.indexOf(midiToPitchClass(norm + 1))]}b`,
          bias: accidentalMode === 'flats' ? -0.6 : accidentalMode === 'sharps' ? 0.8 : (norm === 6 ? 0.15 : -0.12),
        },
      ];

  let best = null;
  for (const cand of candidates) {
    let score = cand.bias;
    const noteMap = {};
    for (const semi of semitoneList) {
      const targetPc = midiToPitchClass(norm + semi);
      const deg = degreeMap?.[semi] || DEGREE_INFO[semi]?.label || '?';
      const offset = degreeToLetterOffset(deg, semi);
      const lIdx = (cand.letterIdx + offset) % 7;
      const diff = signedPcDiff(targetPc, LETTER_PCS[lIdx]);
      const raw = `${LETTERS[lIdx]}${accStr(diff)}`;
      const awkward = raw === 'E#' || raw === 'Fb' || raw === 'B#' || raw === 'Cb';
      score += (Math.abs(diff) > 1 ? 8 : Math.abs(diff) * 0.35) + (awkward ? 3.0 : 0);

      noteMap[targetPc] = Math.abs(diff) > 1
        ? (accidentalMode === 'flats' ? NOTE_NAMES_FLAT[targetPc] : NOTE_NAMES_SHARP[targetPc])
        : raw;
    }
    if (!best || score < best.score) {
      best = { rootName: cand.name, rootLetterIdx: cand.letterIdx, noteMap, score };
    }
  }
  return best;
}

// =========================================================
// REAL-TIME CHORD ANALYZER (OOLIMO-INSPIRED)
// =========================================================
export function analyzeChordVoicing(notes, accidentalMode = 'both') {
  const cleanMode = accidentalMode === 'natural' ? 'both' : accidentalMode;
  if (!Array.isArray(notes) || notes.length === 0) {
    return { kind: 'empty', interpretations: [] };
  }

  const sorted = [...notes].sort((a, b) => a.midi - b.midi);
  const bass = sorted[0];
  const bassPc = midiToPitchClass(bass.midi);

  // Deduplicate pitch classes while keeping pitch order from bass upward
  const uniquePcs = [];
  const seen = new Set();
  for (const n of sorted) {
    const pc = midiToPitchClass(n.midi);
    if (!seen.has(pc)) {
      seen.add(pc);
      uniquePcs.push(pc);
    }
  }

  // Case 1: Single pitch class (one note or octaves)
  if (uniquePcs.length === 1) {
    const rootName = formatPitchClass(bassPc, cleanMode);
    const midiLabel = formatMidiNote(bass.midi, cleanMode);
    return {
      kind: 'single',
      interpretations: [
        {
          symbol: rootName,
          rootPc: bassPc,
          rootName,
          qualityName: sorted.length > 1 ? 'Octave / Unison' : `Single Note (${midiLabel})`,
          bassPc,
          bassName: rootName,
          isSlash: false,
          inversionLabel: sorted.length > 1 ? `${sorted.length} strings` : '1 note',
          formula: ['R'],
          noteNames: [rootName],
          degreeByPc: { [bassPc]: 'R' },
          roleByPc: { [bassPc]: 'root' },
          noteNameByPc: { [bassPc]: rootName },
        },
      ],
    };
  }

  // Case 2: Two distinct pitch classes (Power Chord or Interval Dyad)
  if (uniquePcs.length === 2) {
    const secondPc = uniquePcs[1];
    const semiUp = (secondPc - bassPc + 12) % 12;
    const invSemi = (bassPc - secondPc + 12) % 12;
    const intDef = getIntervalBySemitones(semiUp);
    const interpretations = [];

    if (semiUp === 7) {
      const sp = pickBestRootSpelling(bassPc, [0, 7], { 0: 'R', 7: '5' }, cleanMode);
      interpretations.push({
        symbol: `${sp.rootName}5`,
        rootPc: bassPc,
        rootName: sp.rootName,
        qualityName: 'Power Chord (P5)',
        bassPc,
        bassName: sp.rootName,
        isSlash: false,
        inversionLabel: 'Root Pos',
        formula: ['R', '5'],
        noteNames: [sp.noteMap[bassPc], sp.noteMap[secondPc]],
        degreeByPc: { [bassPc]: 'R', [secondPc]: '5' },
        roleByPc: { [bassPc]: 'root', [secondPc]: 'fifth' },
        noteNameByPc: sp.noteMap,
      });
    } else if (semiUp === 5) {
      // Inverted power chord (e.g., D-G = G5/D) + P4 dyad
      const spG5 = pickBestRootSpelling(secondPc, [0, 7], { 0: 'R', 7: '5' }, cleanMode);
      interpretations.push({
        symbol: `${spG5.rootName}5/${spG5.noteMap[bassPc]}`,
        rootPc: secondPc,
        rootName: spG5.rootName,
        qualityName: 'Inverted Power Chord',
        bassPc,
        bassName: spG5.noteMap[bassPc],
        isSlash: true,
        inversionLabel: '5th in Bass',
        formula: ['R', '5'],
        noteNames: [spG5.noteMap[secondPc], spG5.noteMap[bassPc]],
        degreeByPc: { [secondPc]: 'R', [bassPc]: '5' },
        roleByPc: { [secondPc]: 'root', [bassPc]: 'fifth' },
        noteNameByPc: spG5.noteMap,
      });
    }

    const degLabel = DEGREE_INFO[semiUp]?.label || intDef?.short || '?';
    const spDyad = pickBestRootSpelling(bassPc, [0, semiUp], { 0: 'R', [semiUp]: degLabel }, cleanMode);
    interpretations.push({
      symbol: `${spDyad.rootName} + ${intDef?.short || semiUp}`,
      rootPc: bassPc,
      rootName: spDyad.rootName,
      qualityName: `${intDef?.name || 'Dyad'} Dyad`,
      bassPc,
      bassName: spDyad.rootName,
      isSlash: false,
      inversionLabel: `${semiUp} semitones`,
      formula: ['R', degLabel],
      noteNames: [spDyad.noteMap[bassPc], spDyad.noteMap[secondPc]],
      degreeByPc: { [bassPc]: 'R', [secondPc]: degLabel },
      roleByPc: { [bassPc]: 'root', [secondPc]: DEGREE_INFO[semiUp]?.role || 'guide' },
      noteNameByPc: spDyad.noteMap,
    });

    if (invSemi !== semiUp && invSemi !== 7) {
      const invDef = getIntervalBySemitones(invSemi);
      const invDeg = DEGREE_INFO[invSemi]?.label || invDef?.short || '?';
      const spAlt = pickBestRootSpelling(secondPc, [0, invSemi], { 0: 'R', [invSemi]: invDeg }, cleanMode);
      interpretations.push({
        symbol: `${spAlt.rootName} + ${invDef?.short || invSemi} / ${spAlt.noteMap[bassPc]}`,
        rootPc: secondPc,
        rootName: spAlt.rootName,
        qualityName: `Inverted ${invDef?.name || 'Dyad'}`,
        bassPc,
        bassName: spAlt.noteMap[bassPc],
        isSlash: true,
        inversionLabel: 'Inverted Dyad',
        formula: ['R', invDeg],
        noteNames: [spAlt.noteMap[secondPc], spAlt.noteMap[bassPc]],
        degreeByPc: { [secondPc]: 'R', [bassPc]: invDeg },
        roleByPc: { [secondPc]: 'root', [bassPc]: DEGREE_INFO[invSemi]?.role || 'guide' },
        noteNameByPc: spAlt.noteMap,
      });
    }

    return { kind: 'dyad', interpretations: interpretations.slice(0, 3) };
  }

  // Case 3: 3+ distinct pitch classes — score every candidate root against CHORD_FORMULAS
  const scored = [];
  const seenSymbols = new Set();

  for (const rootPc of uniquePcs) {
    const relSet = new Set(uniquePcs.map((pc) => (pc - rootPc + 12) % 12));

    for (const formula of CHORD_FORMULAS) {
      // Every required tone must be present
      let hasAllReq = true;
      for (const req of formula.required) {
        if (!relSet.has(req)) {
          hasAllReq = false;
          break;
        }
      }
      if (!hasAllReq) continue;

      // Every tone in the voicing must belong to required U optional
      const allowedSet = new Set([...formula.required, ...formula.optional]);
      let hasExtra = false;
      for (const rel of relSet) {
        if (!allowedSet.has(rel)) {
          hasExtra = true;
          break;
        }
      }
      if (hasExtra) continue;

      const isRootInBass = rootPc === bassPc;
      const omittedOptional = formula.optional.filter((o) => !relSet.has(o));
      const omitsFifth = omittedOptional.includes(7);

      // Compute clean heuristic score (lower = better)
      let score = formula.priority * 2.2;
      if (!isRootInBass) score += 4.6;
      if (omitsFifth) score += 1.4;
      score += omittedOptional.length * 0.4;
      // Favor interpretations with more required tones matched (more specific)
      score -= formula.required.length * 0.35;

      const relSorted = [...relSet].sort((a, b) => a - b);
      const degMap = { 0: 'R', ...(formula.degreeMap || {}) };
      const spelled = pickBestRootSpelling(rootPc, relSorted, degMap, cleanMode);
      const bassName = spelled.noteMap[bassPc] || formatPitchClass(bassPc, cleanMode);

      const symbol = isRootInBass
        ? `${spelled.rootName}${formula.suffix}`
        : `${spelled.rootName}${formula.suffix}/${bassName}`;

      if (seenSymbols.has(symbol)) continue;
      seenSymbols.add(symbol);

      const degreeByPc = {};
      const roleByPc = {};
      const orderedDegrees = [];
      const orderedNames = [];

      for (const rel of relSorted) {
        const pc = midiToPitchClass(rootPc + rel);
        const deg = degMap[rel] || DEGREE_INFO[rel]?.label || '?';
        degreeByPc[pc] = deg;
        roleByPc[pc] = rel === 0 ? 'root' : (DEGREE_INFO[rel]?.role || 'tension');
        orderedDegrees.push(deg);
        orderedNames.push(spelled.noteMap[pc]);
      }

      const bassRel = (bassPc - rootPc + 12) % 12;
      const bassDeg = degMap[bassRel] || DEGREE_INFO[bassRel]?.label || '';
      let inversionLabel = 'Root Pos';
      if (!isRootInBass) {
        if (bassRel === 3 || bassRel === 4) inversionLabel = '1st Inv (3rd in bass)';
        else if (bassRel === 6 || bassRel === 7 || bassRel === 8) inversionLabel = '2nd Inv (5th in bass)';
        else if (bassRel === 9 || bassRel === 10 || bassRel === 11) inversionLabel = '3rd Inv (7th in bass)';
        else inversionLabel = `Slash (${bassDeg} in bass)`;
      } else if (omitsFifth) {
        inversionLabel = 'Root Pos (no 5th)';
      }

      scored.push({
        score,
        symbol,
        rootPc,
        rootName: spelled.rootName,
        qualityName: formula.name,
        bassPc,
        bassName,
        isSlash: !isRootInBass,
        inversionLabel,
        formula: orderedDegrees,
        noteNames: orderedNames,
        degreeByPc,
        roleByPc,
        noteNameByPc: spelled.noteMap,
      });
    }
  }

  // Also check slash chords where the bass note is NOT part of the upper-structure chord (e.g. D/C, G/A)
  if (uniquePcs.length >= 4) {
    const upperPcs = uniquePcs.filter((pc) => pc !== bassPc);
    for (const rootPc of upperPcs) {
      const relSet = new Set(upperPcs.map((pc) => (pc - rootPc + 12) % 12));
      for (const formula of CHORD_FORMULAS) {
        if (formula.priority > 4) continue; // Only clean upper-structure chords
        const reqOk = formula.required.every((r) => relSet.has(r));
        if (!reqOk) continue;
        const allowedSet = new Set([...formula.required, ...formula.optional]);
        if (![...relSet].every((r) => allowedSet.has(r))) continue;

        const bassRel = (bassPc - rootPc + 12) % 12;
        const relAll = [...new Set([...relSet, bassRel])].sort((a, b) => a - b);
        const degMap = { 0: 'R', ...(formula.degreeMap || {}) };
        const spelled = pickBestRootSpelling(rootPc, relAll, degMap, cleanMode);
        const bassName = spelled.noteMap[bassPc] || formatPitchClass(bassPc, cleanMode);
        const symbol = `${spelled.rootName}${formula.suffix}/${bassName}`;
        if (seenSymbols.has(symbol)) continue;
        seenSymbols.add(symbol);

        const degreeByPc = {};
        const roleByPc = {};
        const orderedDegrees = [];
        const orderedNames = [];
        for (const rel of relAll) {
          const pc = midiToPitchClass(rootPc + rel);
          const deg = degMap[rel] || DEGREE_INFO[rel]?.label || '?';
          degreeByPc[pc] = deg;
          roleByPc[pc] = rel === 0 ? 'root' : (DEGREE_INFO[rel]?.role || 'tension');
          orderedDegrees.push(deg);
          orderedNames.push(spelled.noteMap[pc]);
        }

        scored.push({
          score: formula.priority * 2.2 + 7.5,
          symbol,
          rootPc,
          rootName: spelled.rootName,
          qualityName: `${formula.name} over ${bassName}`,
          bassPc,
          bassName,
          isSlash: true,
          inversionLabel: `Slash Bass (${bassName})`,
          formula: orderedDegrees,
          noteNames: orderedNames,
          degreeByPc,
          roleByPc,
          noteNameByPc: spelled.noteMap,
        });
      }
    }
  }

  scored.sort((a, b) => a.score - b.score);

  if (scored.length > 0) {
    return { kind: 'chord', interpretations: scored.slice(0, 4) };
  }

  // Fallback for truly exotic/atonal clusters: still display exact notes & intervals from bass!
  const relFromBass = uniquePcs.map((pc) => (pc - bassPc + 12) % 12).sort((a, b) => a - b);
  const spelled = pickBestRootSpelling(bassPc, relFromBass, { 0: 'R' }, cleanMode);
  const degreeByPc = {};
  const roleByPc = {};
  const orderedDegrees = [];
  const orderedNames = [];
  for (const rel of relFromBass) {
    const pc = midiToPitchClass(bassPc + rel);
    const deg = DEGREE_INFO[rel]?.label || '?';
    degreeByPc[pc] = deg;
    roleByPc[pc] = rel === 0 ? 'root' : (DEGREE_INFO[rel]?.role || 'tension');
    orderedDegrees.push(deg);
    orderedNames.push(spelled.noteMap[pc]);
  }

  return {
    kind: 'custom',
    interpretations: [
      {
        symbol: `${spelled.rootName} Voicing`,
        rootPc: bassPc,
        rootName: spelled.rootName,
        qualityName: 'Custom Voicing (No standard symbol)',
        bassPc,
        bassName: spelled.rootName,
        isSlash: false,
        inversionLabel: `${uniquePcs.length} unique notes`,
        formula: orderedDegrees,
        noteNames: orderedNames,
        degreeByPc,
        roleByPc,
        noteNameByPc: spelled.noteMap,
      },
    ],
  };
}

// =========================================================
// SCALE EXPLORER LIBRARY & CAGED / POSITION BOXES
// =========================================================
export const SCALES = [
  { key: 'major',           name: 'Major (Ionian)',        intervals: [0, 2, 4, 5, 7, 9, 11], degrees: ['R', '2', '3', '4', '5', '6', '7'] },
  { key: 'naturalMinor',    name: 'Natural Minor (Aeolian)',intervals: [0, 2, 3, 5, 7, 8, 10], degrees: ['R', '2', 'b3', '4', '5', 'b6', 'b7'] },
  { key: 'minorPentatonic', name: 'Minor Pentatonic',      intervals: [0, 3, 5, 7, 10],       degrees: ['R', 'b3', '4', '5', 'b7'] },
  { key: 'majorPentatonic', name: 'Major Pentatonic',      intervals: [0, 2, 4, 7, 9],        degrees: ['R', '2', '3', '5', '6'] },
  { key: 'blues',           name: 'Blues (Minor)',         intervals: [0, 3, 5, 6, 7, 10],    degrees: ['R', 'b3', '4', 'b5', '5', 'b7'] },
  { key: 'majorBlues',      name: 'Major Blues',           intervals: [0, 2, 3, 4, 7, 9],     degrees: ['R', '2', 'b3', '3', '5', '6'] },
  { key: 'dorian',          name: 'Dorian',                intervals: [0, 2, 3, 5, 7, 9, 10], degrees: ['R', '2', 'b3', '4', '5', '6', 'b7'] },
  { key: 'mixolydian',      name: 'Mixolydian',            intervals: [0, 2, 4, 5, 7, 9, 10], degrees: ['R', '2', '3', '4', '5', '6', 'b7'] },
  { key: 'lydian',          name: 'Lydian',                intervals: [0, 2, 4, 6, 7, 9, 11], degrees: ['R', '2', '3', '#4', '5', '6', '7'] },
  { key: 'phrygian',        name: 'Phrygian',              intervals: [0, 1, 3, 5, 7, 8, 10], degrees: ['R', 'b2', 'b3', '4', '5', 'b6', 'b7'] },
  { key: 'locrian',         name: 'Locrian',               intervals: [0, 1, 3, 5, 6, 8, 10], degrees: ['R', 'b2', 'b3', '4', 'b5', 'b6', 'b7'] },
  { key: 'harmonicMinor',   name: 'Harmonic Minor',        intervals: [0, 2, 3, 5, 7, 8, 11], degrees: ['R', '2', 'b3', '4', '5', 'b6', '7'] },
  { key: 'melodicMinor',    name: 'Melodic Minor',         intervals: [0, 2, 3, 5, 7, 9, 11], degrees: ['R', '2', 'b3', '4', '5', '6', '7'] },
  { key: 'phrygianDom',     name: 'Phrygian Dominant',     intervals: [0, 1, 4, 5, 7, 8, 10], degrees: ['R', 'b2', '3', '4', '5', 'b6', 'b7'] },
  { key: 'lydianDom',       name: 'Lydian Dominant',       intervals: [0, 2, 4, 6, 7, 9, 10], degrees: ['R', '2', '3', '#4', '5', '6', 'b7'] },
  { key: 'wholeHalfDim',    name: 'Diminished (W-H)',      intervals: [0, 2, 3, 5, 6, 8, 9, 11], degrees: ['R', '2', 'b3', '4', 'b5', 'b6', '6', '7'] },
];

export function getScaleDef(scaleKey) {
  return SCALES.find((s) => s.key === scaleKey) || SCALES[0];
}

export function getScaleAnalysis(rootPc, scaleKey, accidentalMode = 'both') {
  const def = getScaleDef(scaleKey);
  const cleanMode = accidentalMode === 'natural' ? 'both' : accidentalMode;
  const degMap = {};
  def.intervals.forEach((semi, idx) => {
    degMap[semi] = def.degrees[idx];
  });

  const spelled = pickBestRootSpelling(rootPc, def.intervals, degMap, cleanMode);
  const pcSet = new Set();
  const degreeByPc = {};
  const roleByPc = {};
  const noteNames = [];

  def.intervals.forEach((semi, idx) => {
    const pc = midiToPitchClass(rootPc + semi);
    const deg = def.degrees[idx];
    pcSet.add(pc);
    degreeByPc[pc] = deg;
    roleByPc[pc] = semi === 0 ? 'root' : (semi === 3 || semi === 4 || semi === 10 || semi === 11 ? 'guide' : 'scale');
    noteNames.push(spelled.noteMap[pc]);
  });

  return {
    key: def.key,
    name: def.name,
    rootPc: midiToPitchClass(rootPc),
    rootName: spelled.rootName,
    title: `${spelled.rootName} ${def.name}`,
    intervals: def.intervals,
    degrees: def.degrees,
    noteNames,
    pcSet,
    degreeByPc,
    roleByPc,
    noteNameByPc: spelled.noteMap,
  };
}

/**
 * Generates practical 4–5 fret guitar box windows across frets 0–12 anchored to the root.
 */
export function getScaleBoxes(rootPc, tuningMidis, minFret, maxFret) {
  const boxes = [{ id: 'all', label: `All (${minFret}–${maxFret})`, minFret, maxFret }];
  if (maxFret - minFret <= 5) return boxes;

  const lowOpenPc = midiToPitchClass(tuningMidis[0]);
  const rootFretLow = (midiToPitchClass(rootPc) - lowOpenPc + 12) % 12;

  // Classic 5-position guitar neck layout spaced cleanly around the lowest-string root
  const offsets = [0, 2, 4, 7, 9];
  const rawBoxes = offsets
    .map((off) => {
      const start = (rootFretLow + off) % 12;
      const boxMin = Math.max(minFret, start === 0 ? 0 : start - 1);
      const boxMax = Math.min(maxFret, boxMin + 4);
      return { minFret: boxMin, maxFret: boxMax };
    })
    .sort((a, b) => a.minFret - b.minFret);

  // Deduplicate nearly identical fret windows
  const unique = [];
  for (const b of rawBoxes) {
    if (!unique.some((u) => u.minFret === b.minFret && u.maxFret === b.maxFret)) {
      unique.push(b);
    }
  }

  unique.forEach((b, idx) => {
    boxes.push({
      id: `pos${idx + 1}`,
      label: `Pos ${idx + 1} (${b.minFret}–${b.maxFret})`,
      minFret: b.minFret,
      maxFret: b.maxFret,
    });
  });

  return boxes;
}

/**
 * Returns a clean 1-octave ascending MIDI sequence starting from the lowest visible root.
 */
export function getScalePlaybackMidis(rootPc, scaleKey, tuningMidis, minFret, maxFret) {
  const def = getScaleDef(scaleKey);
  const normRoot = midiToPitchClass(rootPc);
  let lowestRootMidi = null;

  for (let s = 0; s < tuningMidis.length; s++) {
    for (let f = minFret; f <= maxFret; f++) {
      const m = tuningMidis[s] + f;
      if (midiToPitchClass(m) === normRoot) {
        if (lowestRootMidi === null || m < lowestRootMidi) {
          lowestRootMidi = m;
        }
      }
    }
  }

  if (lowestRootMidi === null) {
    lowestRootMidi = 48 + normRoot;
  }

  const ascending = def.intervals.map((semi) => lowestRootMidi + semi);
  ascending.push(lowestRootMidi + 12); // Resolve cleanly on the octave
  return ascending;
}
