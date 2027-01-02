// =========================================================
// DRILL MODE ENGINE: NOTES (Name That Note & Note Finder)
// =========================================================
import {
  TUNINGS,
  buildQuestionPool,
  formatPitchClass,
  getNoteChoices,
  getStringInfo,
  midiToPitchClass,
} from '../theory.js';
import { pickWeightedFretCandidate } from '../storage.js';

export function pickNoteQuestion(ctx) {
  const { settings, stats, activeRange, prevQuestion, synth } = ctx;
  const effSettings = { ...settings, minFret: activeRange.minFret, maxFret: activeRange.maxFret };
  const pool = buildQuestionPool(effSettings);

  if (pool.length === 0) {
    return {
      empty: true,
      prompt: 'No matching notes — widen fret range or allow accidentals',
      markers: [],
    };
  }

  let candidate = pickWeightedFretCandidate(pool, stats, settings.weakSpotWeighting, 'notes');
  if (pool.length > 1 && prevQuestion) {
    for (let i = 0; i < 6; i++) {
      const sameId = settings.mode === 'identify' &&
        candidate.stringIndex === prevQuestion.stringIndex &&
        candidate.fret === prevQuestion.fret;
      const sameFind = settings.mode === 'find' &&
        candidate.pitchClass === prevQuestion.targetPitchClass &&
        (!settings.specifyString || candidate.stringIndex === prevQuestion.targetStringIndex);
      if (!sameId && !sameFind) break;
      candidate = pickWeightedFretCandidate(pool, stats, settings.weakSpotWeighting, 'notes');
    }
  }

  const tuning = TUNINGS[settings.tuning] || TUNINGS.standard;

  if (settings.mode === 'identify') {
    const sInfo = getStringInfo(tuning.midis, candidate.stringIndex, settings.accidentalMode);
    const q = {
      type: 'identify',
      stringIndex: candidate.stringIndex,
      fret: candidate.fret,
      midi: candidate.midi,
      pitchClass: candidate.pitchClass,
      prompt: `Name Note · ${sInfo.promptLabel} · ${candidate.fret === 0 ? 'Open' : `Fret ${candidate.fret}`}`,
      markers: [
        { stringIndex: candidate.stringIndex, fret: candidate.fret, color: '#255CC1', textColor: '#D8EEEE', stroke: '#EAAA67', label: '?' },
      ],
    };
    if (settings.soundEnabled) synth.playMidi(q.midi);
    return q;
  }

  const noteName = formatPitchClass(candidate.pitchClass, settings.accidentalMode);
  const sInfo = getStringInfo(tuning.midis, candidate.stringIndex, settings.accidentalMode);
  return {
    type: 'find',
    targetPitchClass: candidate.pitchClass,
    targetStringIndex: settings.specifyString ? candidate.stringIndex : null,
    sampleMidi: candidate.midi,
    prompt: settings.specifyString
      ? `Find ${noteName} on ${sInfo.promptLabel}`
      : `Find ${noteName} on any active string`,
    markers: [],
  };
}

export function renderNoteKeypad(container, settings, onGuess) {
  container.innerHTML = '';
  container.className = `answer-keypad${settings.accidentalMode === 'natural' ? ' natural-only' : ''}`;
  const choices = getNoteChoices(settings.accidentalMode);
  for (const choice of choices) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `note-btn${choice.isAccidental ? ' accidental' : ''}`;
    btn.textContent = choice.label;
    btn.dataset.pc = String(choice.pitchClass);
    btn.addEventListener('click', () => onGuess(choice.pitchClass, btn));
    container.append(btn);
  }
}

export function handleNoteKeypadGuess(ctx, guessedPc, buttonEl) {
  const { question, settings, synth, markWrong, markCorrect } = ctx;
  if (!question || question.type !== 'identify') return;

  synth.ensureContext();
  const targetPc = question.pitchClass;
  const noteName = formatPitchClass(targetPc, settings.accidentalMode);

  if (guessedPc === targetPc) {
    markCorrect({
      buttonEl,
      feedback: `Correct! That note is ${noteName}.`,
      markers: [
        { stringIndex: question.stringIndex, fret: question.fret, color: '#22c55e', textColor: '#07160f', label: noteName, anim: 'correct' },
      ],
      cells: [{ stringIndex: question.stringIndex, fret: question.fret }],
    });
    if (settings.soundEnabled) synth.playMidi(question.midi);
  } else {
    markWrong({
      buttonEl,
      feedback: `Not ${formatPitchClass(guessedPc, settings.accidentalMode)} — try again!`,
      markers: [
        { stringIndex: question.stringIndex, fret: question.fret, color: '#CC7044', textColor: '#ffffff', label: '?', anim: 'wrong' },
      ],
    });
  }
}

export function handleNoteFretTap(ctx, stringIndex, fret) {
  const { question, settings, synth, markWrong, markCorrect } = ctx;
  const tuning = TUNINGS[settings.tuning] || TUNINGS.standard;
  const tappedMidi = tuning.midis[stringIndex] + fret;

  if (settings.soundEnabled) synth.playMidi(tappedMidi);
  if (!question || question.type !== 'find') return;

  const activeSet = new Set(settings.activeStrings);
  const tappedPc = midiToPitchClass(tappedMidi);
  const tappedName = formatPitchClass(tappedPc, settings.accidentalMode);
  const targetName = formatPitchClass(question.targetPitchClass, settings.accidentalMode);

  const rightString = question.targetStringIndex !== null
    ? stringIndex === question.targetStringIndex
    : activeSet.has(stringIndex);
  const rightPitch = tappedPc === question.targetPitchClass;

  if (rightString && rightPitch) {
    markCorrect({
      feedback: `Nice! ${targetName} at fret ${fret}.`,
      markers: [
        { stringIndex, fret, color: '#22c55e', textColor: '#07160f', label: tappedName, anim: 'correct' },
      ],
      cells: [{ stringIndex, fret }],
    });
  } else {
    let msg = `You tapped ${tappedName} (fret ${fret}) — try again for ${targetName}.`;
    if (!rightString && question.targetStringIndex !== null) {
      const targetInfo = getStringInfo(tuning.midis, question.targetStringIndex, settings.accidentalMode);
      msg = `Wrong string — tap ${targetInfo.promptLabel}.`;
    } else if (!rightString) {
      msg = 'That string is disabled in Settings.';
    }
    markWrong({
      feedback: msg,
      markers: [
        { stringIndex, fret, color: '#e05a47', textColor: '#ffffff', label: tappedName, anim: 'wrong' },
      ],
    });
  }
}

export function replayNoteAudio(question, synth) {
  if (!question) return;
  const midi = question.type === 'identify' ? question.midi : question.sampleMidi;
  if (midi !== undefined) synth.playMidi(midi);
}
