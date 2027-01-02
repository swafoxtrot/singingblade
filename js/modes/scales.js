// =========================================================
// DRILL MODE ENGINE: SCALE / MODE IDENTIFICATION
// Highlights scale tones on the neck & plays melodic run;
// user identifies the Scale or Mode from the keypad.
// =========================================================
import { TUNINGS, midiToPitchClass } from '../theory.js';
import { getScaleAnalysis, getScalePlaybackMidis } from '../sandbox-theory.js';

export const DRILL_SCALES = [
  { key: 'major',           short: 'Major' },
  { key: 'naturalMinor',    short: 'Nat Min' },
  { key: 'minorPentatonic', short: 'Min Pent' },
  { key: 'majorPentatonic', short: 'Maj Pent' },
  { key: 'blues',           short: 'Blues' },
  { key: 'dorian',          short: 'Dorian' },
  { key: 'mixolydian',      short: 'Mixolydian' },
  { key: 'lydian',          short: 'Lydian' },
  { key: 'phrygian',        short: 'Phrygian' },
  { key: 'harmonicMinor',   short: 'Harm Min' },
];

export function pickScaleIdQuestion(ctx) {
  const { settings, activeRange, prevQuestion, synth } = ctx;
  const tuning = TUNINGS[settings.tuning] || TUNINGS.standard;
  const roots = settings.accidentalMode === 'natural'
    ? [0, 2, 4, 5, 7, 9, 11]
    : [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];

  const rootPc = roots[Math.floor(Math.random() * roots.length)];
  let scaleChoice = DRILL_SCALES[Math.floor(Math.random() * DRILL_SCALES.length)];
  if (prevQuestion?.scaleKey === scaleChoice.key) {
    scaleChoice = DRILL_SCALES[Math.floor(Math.random() * DRILL_SCALES.length)];
  }

  const analysis = getScaleAnalysis(rootPc, scaleChoice.key, settings.accidentalMode);
  const markers = [];
  for (const s of settings.activeStrings) {
    for (let f = activeRange.minFret; f <= activeRange.maxFret; f++) {
      const pc = midiToPitchClass(tuning.midis[s] + f);
      if (!analysis.pcSet.has(pc)) continue;
      const isRoot = pc === analysis.rootPc;
      markers.push({
        stringIndex: s,
        fret: f,
        color: isRoot ? '#EAAA67' : '#255CC1',
        textColor: isRoot ? '#0c1322' : '#f3f9f9',
        stroke: isRoot ? '#0c1322' : '#D8EEEE',
        label: isRoot ? analysis.rootName : '●',
        radiusScale: isRoot ? 1.0 : 0.86,
      });
    }
  }

  const midis = getScalePlaybackMidis(rootPc, scaleChoice.key, tuning.midis, activeRange.minFret, activeRange.maxFret);
  const q = {
    type: 'scaleId',
    rootPc,
    scaleKey: scaleChoice.key,
    analysis,
    playbackMidis: midis,
    prompt: `Identify Scale / Mode · Root: ${analysis.rootName}`,
    markers,
  };

  if (settings.soundEnabled) synth.playScale(midis, 175);
  return q;
}

export function renderScaleIdKeypad(container, onGuess) {
  container.innerHTML = '';
  container.className = 'answer-keypad scale-grid';
  for (const sc of DRILL_SCALES) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'note-btn scale-btn';
    btn.textContent = sc.short;
    btn.dataset.scaleKey = sc.key;
    btn.addEventListener('click', () => onGuess(sc.key, btn));
    container.append(btn);
  }
}

export function handleScaleIdGuess(ctx, guessedKey, buttonEl) {
  const { question, settings, synth, markWrong, markCorrect } = ctx;
  if (!question || question.type !== 'scaleId') return;

  synth.ensureContext();
  const tuning = TUNINGS[settings.tuning] || TUNINGS.standard;
  const activeRange = ctx.activeRange;

  if (guessedKey === question.scaleKey) {
    const revealedMarkers = [];
    for (const s of settings.activeStrings) {
      for (let f = activeRange.minFret; f <= activeRange.maxFret; f++) {
        const pc = midiToPitchClass(tuning.midis[s] + f);
        if (!question.analysis.pcSet.has(pc)) continue;
        const isRoot = pc === question.analysis.rootPc;
        revealedMarkers.push({
          stringIndex: s,
          fret: f,
          color: isRoot ? '#EAAA67' : '#22c55e',
          textColor: '#0c1322',
          label: question.analysis.degreeByPc[pc],
          radiusScale: isRoot ? 1.02 : 0.88,
          anim: isRoot ? 'correct' : undefined,
        });
      }
    }
    markCorrect({
      buttonEl,
      feedback: `Correct! ${question.analysis.title} (${question.analysis.degrees.join(' ')})`,
      markers: revealedMarkers,
      cells: [],
    });
    if (settings.soundEnabled) synth.playScale(question.playbackMidis, 165);
  } else {
    const guessedLabel = DRILL_SCALES.find((s) => s.key === guessedKey)?.short || guessedKey;
    markWrong({
      buttonEl,
      feedback: `Not ${guessedLabel} — check the highlighted intervals & listen again!`,
    });
  }
}

export function replayScaleIdAudio(question, synth) {
  if (!question?.playbackMidis) return;
  synth.playScale(question.playbackMidis, 175);
}
