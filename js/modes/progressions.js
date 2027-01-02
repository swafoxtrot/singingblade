// =========================================================
// DRILL ENGINE: STANDARD & JAZZ CHORD PROGRESSIONS
// Guide Tones (3rd & 7th) & Voice-Led Triad Changes
// =========================================================
import {
  SEVENTH_QUALITIES,
  TRIAD_INVERSIONS,
  findTriadVoicings,
  formatPitchClass,
  getTriadStringSets,
  midiToPitchClass,
  resolveTuning,
} from '../theory.js';

export const PROGRESSIONS = [
  {
    id: 'major_ii_v_i',
    name: 'Major ii–V–I',
    tag: 'Jazz Core',
    steps: [
      { degreeOffset: 2, seventhKey: 'm7', triadKey: 'min', roman: 'ii7', suffix: 'm7' },
      { degreeOffset: 7, seventhKey: 'dom7', triadKey: 'maj', roman: 'V7', suffix: '7' },
      { degreeOffset: 0, seventhKey: 'maj7', triadKey: 'maj', roman: 'Imaj7', suffix: 'maj7' },
      { degreeOffset: 0, seventhKey: 'maj7', triadKey: 'maj', roman: 'Imaj7', suffix: 'maj7' },
    ],
  },
  {
    id: 'minor_ii_v_i',
    name: 'Minor iiø–V7–i',
    tag: 'Jazz Core',
    steps: [
      { degreeOffset: 2, seventhKey: 'm7b5', triadKey: 'dim', roman: 'iiø7', suffix: 'm7b5' },
      { degreeOffset: 7, seventhKey: 'dom7', triadKey: 'maj', roman: 'V7', suffix: '7' },
      { degreeOffset: 0, seventhKey: 'm7', triadKey: 'min', roman: 'im7', suffix: 'm7' },
      { degreeOffset: 0, seventhKey: 'm7', triadKey: 'min', roman: 'im7', suffix: 'm7' },
    ],
  },
  {
    id: 'rhythm_turnaround',
    name: 'Turnaround (I–vi–ii–V)',
    tag: 'Jazz Standard',
    steps: [
      { degreeOffset: 0, seventhKey: 'maj7', triadKey: 'maj', roman: 'Imaj7', suffix: 'maj7' },
      { degreeOffset: 9, seventhKey: 'm7', triadKey: 'min', roman: 'vi7', suffix: 'm7' },
      { degreeOffset: 2, seventhKey: 'm7', triadKey: 'min', roman: 'ii7', suffix: 'm7' },
      { degreeOffset: 7, seventhKey: 'dom7', triadKey: 'maj', roman: 'V7', suffix: '7' },
    ],
  },
  {
    id: 'blues_quick_change',
    name: 'Jazz Blues (I7–IV7–I7–V7)',
    tag: 'Blues / Jazz',
    steps: [
      { degreeOffset: 0, seventhKey: 'dom7', triadKey: 'maj', roman: 'I7', suffix: '7' },
      { degreeOffset: 5, seventhKey: 'dom7', triadKey: 'maj', roman: 'IV7', suffix: '7' },
      { degreeOffset: 0, seventhKey: 'dom7', triadKey: 'maj', roman: 'I7', suffix: '7' },
      { degreeOffset: 7, seventhKey: 'dom7', triadKey: 'maj', roman: 'V7', suffix: '7' },
    ],
  },
  {
    id: 'backdoor_cadence',
    name: 'Backdoor (iv7–bVII7–I)',
    tag: 'Jazz Standard',
    steps: [
      { degreeOffset: 5, seventhKey: 'm7', triadKey: 'min', roman: 'iv7', suffix: 'm7' },
      { degreeOffset: 10, seventhKey: 'dom7', triadKey: 'maj', roman: 'bVII7', suffix: '7' },
      { degreeOffset: 0, seventhKey: 'maj7', triadKey: 'maj', roman: 'Imaj7', suffix: 'maj7' },
      { degreeOffset: 0, seventhKey: 'maj7', triadKey: 'maj', roman: 'Imaj7', suffix: 'maj7' },
    ],
  },
  {
    id: 'tritone_sub',
    name: 'Tritone Sub (ii7–bII7–I)',
    tag: 'Modern Jazz',
    steps: [
      { degreeOffset: 2, seventhKey: 'm7', triadKey: 'min', roman: 'ii7', suffix: 'm7' },
      { degreeOffset: 1, seventhKey: 'dom7', triadKey: 'maj', roman: 'bII7', suffix: '7' },
      { degreeOffset: 0, seventhKey: 'maj7', triadKey: 'maj', roman: 'Imaj7', suffix: 'maj7' },
      { degreeOffset: 0, seventhKey: 'maj7', triadKey: 'maj', roman: 'Imaj7', suffix: 'maj7' },
    ],
  },
  {
    id: 'autumn_cycle',
    name: '4ths Cycle (IV–viiø–iii–vi)',
    tag: 'Jazz Standard',
    steps: [
      { degreeOffset: 5, seventhKey: 'maj7', triadKey: 'maj', roman: 'IVmaj7', suffix: 'maj7' },
      { degreeOffset: 11, seventhKey: 'm7b5', triadKey: 'dim', roman: 'viiø7', suffix: 'm7b5' },
      { degreeOffset: 4, seventhKey: 'm7', triadKey: 'min', roman: 'iii7', suffix: 'm7' },
      { degreeOffset: 9, seventhKey: 'm7', triadKey: 'min', roman: 'vi7', suffix: 'm7' },
    ],
  },
  {
    id: 'andalusian_minor',
    name: 'Minor Cadence (i–bVII–bVI–V7)',
    tag: 'Standard',
    steps: [
      { degreeOffset: 0, seventhKey: 'm7', triadKey: 'min', roman: 'im7', suffix: 'm7' },
      { degreeOffset: 10, seventhKey: 'maj7', triadKey: 'maj', roman: 'bVIImaj7', suffix: 'maj7' },
      { degreeOffset: 8, seventhKey: 'maj7', triadKey: 'maj', roman: 'bVImaj7', suffix: 'maj7' },
      { degreeOffset: 7, seventhKey: 'dom7', triadKey: 'maj', roman: 'V7', suffix: '7' },
    ],
  },
];

let progState = {
  progressionId: null,
  keyPc: 0,
  barIndex: 0,
  stringSet: null,
  prevAvgFret: null,
};

export function resetProgressionLoop() {
  progState.barIndex = 0;
  progState.stringSet = null;
  progState.prevAvgFret = null;
}

function getProgressionDef(id) {
  return PROGRESSIONS.find((p) => p.id === id) || PROGRESSIONS[0];
}

function pickKeyPc(settings) {
  if (settings.progressionKey !== 'random') {
    const k = Number(settings.progressionKey);
    if (Number.isInteger(k) && k >= 0 && k <= 11) return k;
  }
  const jazzKeys = [0, 5, 10, 3, 7, 2, 9]; // C, F, Bb, Eb, G, D, A
  return jazzKeys[Math.floor(Math.random() * jazzKeys.length)];
}

export function pickProgressionQuestion(ctx) {
  const { settings, range, synth } = ctx;
  const tuning = resolveTuning(settings);
  const prog = getProgressionDef(settings.progressionId);

  if (progState.progressionId !== prog.id || progState.barIndex >= prog.steps.length || progState.barIndex === 0) {
    progState.progressionId = prog.id;
    progState.keyPc = pickKeyPc(settings);
    progState.barIndex = 0;
    progState.prevAvgFret = null;
  }

  const step = prog.steps[progState.barIndex];
  const chordRootPc = midiToPitchClass(progState.keyPc + step.degreeOffset);
  const keyName = formatPitchClass(progState.keyPc, settings.accidentalMode === 'natural' ? 'flats' : settings.accidentalMode);
  const chordName = `${formatPitchClass(chordRootPc, settings.accidentalMode === 'natural' ? 'flats' : settings.accidentalMode)}${step.suffix}`;
  const barLabel = `Bar ${progState.barIndex + 1}/${prog.steps.length}`;
  const focus = settings.progressionFocus || 'guideTones';

  let q;
  if (focus === 'triads') {
    const totalStrings = tuning.midis.length;
    const activeSet = new Set(settings.activeStrings);
    const validSets = getTriadStringSets(totalStrings, false).filter((ss) => ss.strings.every((s) => activeSet.has(s)));
    if (!progState.stringSet || !validSets.some((vs) => vs.label === progState.stringSet.label)) {
      progState.stringSet = validSets[Math.floor(Math.random() * validSets.length)] || { strings: [1, 2, 3], label: '5-4-3' };
    }
    let candidates = [];
    for (const inv of TRIAD_INVERSIONS) {
      candidates.push(
        ...findTriadVoicings({
          rootPc: chordRootPc,
          qualityKey: step.triadKey,
          inversionKey: inv.key,
          stringSet: progState.stringSet,
          tuningMidis: tuning.midis,
          minFret: range.minFret,
          maxFret: range.maxFret,
          maxSpan: 4,
        })
      );
    }
    if (candidates.length === 0) {
      // Fallback to any string set
      for (const ss of validSets) {
        for (const inv of TRIAD_INVERSIONS) {
          candidates.push(
            ...findTriadVoicings({
              rootPc: chordRootPc,
              qualityKey: step.triadKey,
              inversionKey: inv.key,
              stringSet: ss,
              tuningMidis: tuning.midis,
              minFret: range.minFret,
              maxFret: range.maxFret,
              maxSpan: 4,
            })
          );
        }
      }
    }
    if (progState.prevAvgFret !== null && candidates.length > 1) {
      candidates.sort((a, b) => Math.abs(a.avgFret - progState.prevAvgFret) - Math.abs(b.avgFret - progState.prevAvgFret));
    }
    const chosen = candidates[0] || {
      stringSet: progState.stringSet,
      notes: [],
      avgFret: range.minFret,
    };
    progState.prevAvgFret = chosen.avgFret;

    q = {
      type: 'progressions',
      focus: 'triads',
      progName: prog.name,
      keyName,
      keyPc: progState.keyPc,
      rootPc: chordRootPc,
      chordName,
      roman: step.roman,
      barLabel,
      stringSet: chosen.stringSet,
      notes: chosen.notes,
      foundIndices: new Set(),
      prompt: `${barLabel} · ${chordName} (${step.roman}) — Build triad`,
      audioMidis: chosen.notes.map((n) => n.midi).sort((a, b) => a - b),
    };
  } else {
    // Guide Tones (3rd & 7th)
    const qual = SEVENTH_QUALITIES.find((item) => item.key === step.seventhKey) || SEVENTH_QUALITIES[1];
    const thirdPc = midiToPitchClass(chordRootPc + qual.third);
    const seventhPc = midiToPitchClass(chordRootPc + qual.seventh);
    const thirdLabel = formatPitchClass(thirdPc, settings.accidentalMode === 'natural' ? 'flats' : settings.accidentalMode);
    const seventhLabel = formatPitchClass(seventhPc, settings.accidentalMode === 'natural' ? 'flats' : settings.accidentalMode);

    // Audition chord voicing (root + 3rd + 7th)
    const baseMidi = 48 + chordRootPc;
    const audioMidis = [baseMidi, baseMidi + qual.third, baseMidi + qual.seventh];

    q = {
      type: 'progressions',
      focus: 'guideTones',
      progName: prog.name,
      keyName,
      keyPc: progState.keyPc,
      rootPc: chordRootPc,
      chordName,
      roman: step.roman,
      barLabel,
      thirdPc,
      seventhPc,
      thirdDeg: qual.thirdDeg,
      seventhDeg: qual.seventhDeg,
      thirdLabel,
      seventhLabel,
      foundThird: null,
      foundSeventh: null,
      prompt: `${barLabel} · ${chordName} (${step.roman}) — Tap 3rd (${thirdLabel}) & 7th (${seventhLabel})`,
      audioMidis,
    };
  }

  if (settings.soundEnabled && q.audioMidis.length > 0) {
    synth.playChord(q.audioMidis, 50);
  }
  return q;
}

export function handleProgressionFretTap(ctx, stringIndex, fret) {
  const { currentQuestion: q, settings, synth } = ctx;
  if (!q || q.type !== 'progressions') return;

  const tuning = resolveTuning(settings);
  const midi = tuning.midis[stringIndex] + fret;
  const pc = midiToPitchClass(midi);
  if (settings.soundEnabled) synth.playMidi(midi, 0.58);

  if (q.focus === 'triads') {
    const match = q.notes.find((n) => n.stringIndex === stringIndex && n.fret === fret);
    if (!match) {
      ctx.onWrongFret({ stringIndex, fret, message: `Not in ${q.chordName} triad — try again.` });
      return;
    }
    const idx = q.notes.indexOf(match);
    q.foundIndices.add(idx);

    if (q.foundIndices.size === q.notes.length) {
      if (settings.soundEnabled) synth.playChord(q.audioMidis, 55);
      progState.barIndex = (progState.barIndex + 1) % getProgressionDef(settings.progressionId).steps.length;
      ctx.onCorrectFret({
        stringIndex,
        fret,
        message: `✓ ${q.chordName} (${q.progName} in ${q.keyName})`,
      });
    } else {
      ctx.setFeedback(`Found ${q.foundIndices.size}/${q.notes.length} tones (${match.degree})…`, 'neutral');
      ctx.renderDrillFretboard();
    }
    return;
  }

  // Guide Tones mode
  const isThird = pc === q.thirdPc;
  const isSeventh = pc === q.seventhPc;

  if (!isThird && !isSeventh) {
    ctx.onWrongFret({
      stringIndex,
      fret,
      message: `Need ${q.thirdDeg} (${q.thirdLabel}) or ${q.seventhDeg} (${q.seventhLabel}) for ${q.chordName}.`,
    });
    return;
  }

  if (isThird) q.foundThird = { stringIndex, fret, midi, pc };
  if (isSeventh) q.foundSeventh = { stringIndex, fret, midi, pc };

  if (q.foundThird && q.foundSeventh) {
    if (settings.soundEnabled) {
      synth.playChord([q.foundThird.midi, q.foundSeventh.midi], 60);
    }
    progState.barIndex = (progState.barIndex + 1) % getProgressionDef(settings.progressionId).steps.length;
    ctx.onCorrectFret({
      stringIndex,
      fret,
      message: `✓ ${q.chordName} guide tones: ${q.thirdLabel} (${q.thirdDeg}) & ${q.seventhLabel} (${q.seventhDeg})`,
    });
  } else {
    const need = q.foundThird ? `${q.seventhDeg} (${q.seventhLabel})` : `${q.thirdDeg} (${q.thirdLabel})`;
    ctx.setFeedback(`Got ${isThird ? q.thirdDeg : q.seventhDeg} — now tap ${need}`, 'neutral');
    ctx.renderDrillFretboard();
  }
}

export function renderProgressionControls(ctx) {
  const { keypadEl, settings, onSettingsUpdate } = ctx;
  keypadEl.className = 'answer-keypad progression-controls';
  keypadEl.innerHTML = '';

  const progSelect = document.createElement('select');
  progSelect.className = 'dock-select';
  progSelect.setAttribute('aria-label', 'Select chord progression');
  for (const p of PROGRESSIONS) {
    const opt = document.createElement('option');
    opt.value = p.id;
    opt.textContent = `${p.name} (${p.tag})`;
    progSelect.append(opt);
  }
  progSelect.value = settings.progressionId || 'major_ii_v_i';
  progSelect.addEventListener('change', () => {
    settings.progressionId = progSelect.value;
    resetProgressionLoop();
    onSettingsUpdate({ restartQuestion: true });
  });

  const focusBtn = document.createElement('button');
  focusBtn.type = 'button';
  focusBtn.className = 'secondary-btn prog-focus-btn';
  const focus = settings.progressionFocus || 'guideTones';
  focusBtn.textContent = focus === 'triads' ? 'Focus: Triads' : 'Focus: 3rd & 7th';
  focusBtn.addEventListener('click', () => {
    settings.progressionFocus = focus === 'guideTones' ? 'triads' : 'guideTones';
    resetProgressionLoop();
    onSettingsUpdate({ restartQuestion: true });
  });

  const keySelect = document.createElement('select');
  keySelect.className = 'dock-select prog-key-select';
  keySelect.setAttribute('aria-label', 'Select progression key');
  const randOpt = document.createElement('option');
  randOpt.value = 'random';
  randOpt.textContent = 'Key: Random';
  keySelect.append(randOpt);
  for (let pc = 0; pc < 12; pc++) {
    const opt = document.createElement('option');
    opt.value = String(pc);
    opt.textContent = `Key: ${formatPitchClass(pc, 'flats')}`;
    keySelect.append(opt);
  }
  keySelect.value = String(settings.progressionKey ?? 'random');
  keySelect.addEventListener('change', () => {
    settings.progressionKey = keySelect.value === 'random' ? 'random' : Number(keySelect.value);
    resetProgressionLoop();
    onSettingsUpdate({ restartQuestion: true });
  });

  keypadEl.append(progSelect, keySelect, focusBtn);
}

export function replayProgressionAudio(q, synth) {
  if (!q || !q.audioMidis || q.audioMidis.length === 0) return;
  synth.playChord(q.audioMidis, 55);
}
