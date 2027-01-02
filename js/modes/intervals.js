// =========================================================
// DRILL MODE ENGINE: INTERVALS
// - Identify Interval (intervalId)
// - Interval Finder (intervalFind)
// - Interval Pro (intervalPro: Root + Interval + Direction,
//   Harmonic+Melodic Replay, Ear-Only Blind mode, Compound 0-12)
// =========================================================
import {
  TUNINGS,
  buildIntervalQuestionMap,
  formatPitchClass,
  getIntervalBySemitones,
  getIntervalChoices,
  getNoteChoices,
  midiToPitchClass,
  spellIntervalPair,
} from '../theory.js';
import { recordIntervalConfusion } from '../storage.js';

export function pickIntervalQuestion(ctx) {
  const { settings, activeRange, prevQuestion, synth } = ctx;
  const includeCompound = settings.mode === 'intervalPro' && settings.intervalProCompound && !activeRange.vertical;
  const effSettings = { ...settings, minFret: activeRange.minFret, maxFret: activeRange.maxFret };
  const map = buildIntervalQuestionMap(effSettings, { includeCompound });
  const keys = [...map.keys()];

  if (keys.length === 0) {
    return {
      empty: true,
      prompt: 'No playable intervals in this fret/string range',
      markers: [],
    };
  }

  let semitones = keys[Math.floor(Math.random() * keys.length)];
  if (keys.length > 1 && prevQuestion?.semitones === semitones) {
    semitones = keys[Math.floor(Math.random() * keys.length)];
  }
  const pairs = map.get(semitones);
  const pair = pairs[Math.floor(Math.random() * pairs.length)];
  const intDef = getIntervalBySemitones(semitones);
  const spelled = spellIntervalPair(pair.root.pitchClass, semitones, pair.direction, settings.accidentalMode);

  if (settings.mode === 'intervalId') {
    const q = {
      type: 'intervalId',
      root: pair.root,
      target: pair.target,
      semitones,
      direction: pair.direction,
      spelled,
      prompt: `Identify Interval · Root: ${spelled.rootName} (${pair.direction === 'asc' ? '↑ Asc' : '↓ Desc'})`,
      markers: [
        { stringIndex: pair.root.stringIndex, fret: pair.root.fret, color: '#EAAA67', textColor: '#0c1322', label: 'R' },
        { stringIndex: pair.target.stringIndex, fret: pair.target.fret, color: '#D8EEEE', textColor: '#0c1322', label: '?' },
      ],
      connector: { from: pair.root, to: pair.target, color: '#CC7044' },
    };
    if (settings.soundEnabled) synth.playInterval(pair.root.midi, pair.target.midi);
    return q;
  }

  if (settings.mode === 'intervalFind') {
    const q = {
      type: 'intervalFind',
      root: pair.root,
      target: pair.target,
      semitones,
      direction: pair.direction,
      spelled,
      prompt: `Find ${intDef.short} (${intDef.name}) ${pair.direction === 'asc' ? 'above' : 'below'} ${spelled.rootName}`,
      markers: [
        { stringIndex: pair.root.stringIndex, fret: pair.root.fret, color: '#EAAA67', textColor: '#0c1322', label: 'R' },
      ],
    };
    if (settings.soundEnabled) synth.playMidi(pair.root.midi);
    return q;
  }

  // intervalPro
  const isBlind = Boolean(settings.intervalProBlind);
  const q = {
    type: 'intervalPro',
    root: pair.root,
    target: pair.target,
    semitones,
    direction: pair.direction,
    spelled,
    isBlind,
    guessRootPc: null,
    guessSemitones: null,
    guessDirection: null,
    prompt: isBlind
      ? `Interval Pro (Ear-Only) · Root: ${spelled.rootName} · Listen & identify`
      : `Interval Pro · Root + Interval + Direction`,
    markers: isBlind
      ? [{ stringIndex: pair.root.stringIndex, fret: pair.root.fret, color: '#EAAA67', textColor: '#0c1322', label: 'R' }]
      : [
          { stringIndex: pair.root.stringIndex, fret: pair.root.fret, color: '#EAAA67', textColor: '#0c1322', label: 'R' },
          { stringIndex: pair.target.stringIndex, fret: pair.target.fret, color: '#D8EEEE', textColor: '#0c1322', label: '2' },
        ],
    connector: isBlind ? null : { from: pair.root, to: pair.target, color: '#CC7044' },
  };
  if (settings.soundEnabled) {
    synth.playIntervalMelodicThenHarmonic(pair.root.midi, pair.target.midi);
  }
  return q;
}

export function renderIntervalKeypad(container, settings, activeRange, question, handlers) {
  container.innerHTML = '';
  const includeCompound = settings.mode === 'intervalPro' && settings.intervalProCompound && !activeRange.vertical;
  const choices = getIntervalChoices(settings.activeIntervals, includeCompound);

  if (settings.mode === 'intervalId') {
    container.className = 'answer-keypad interval-grid';
    for (const item of choices) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'note-btn interval-btn';
      btn.innerHTML = `<span>${item.short}</span><small>${item.name.replace('Minor ', 'm').replace('Major ', 'M').replace('Perfect ', 'P')}</small>`;
      btn.dataset.semi = String(item.semitones);
      btn.addEventListener('click', () => handlers.onIntervalIdGuess(item.semitones, btn));
      container.append(btn);
    }
    return;
  }

  if (settings.mode === 'intervalPro') {
    container.className = 'answer-keypad pro-keypad';

    // Row 1: Root Note (12 chromatic or 7 natural)
    const rootRow = document.createElement('div');
    rootRow.className = `pro-row pro-roots${settings.accidentalMode === 'natural' ? ' natural-only' : ''}`;
    for (const n of getNoteChoices(settings.accidentalMode)) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `note-btn pro-chip${question?.guessRootPc === n.pitchClass ? ' selected' : ''}`;
      b.textContent = n.label;
      b.addEventListener('click', () => {
        question.guessRootPc = n.pitchClass;
        rootRow.querySelectorAll('.pro-chip').forEach((x) => x.classList.remove('selected'));
        b.classList.add('selected');
        handlers.onProSelectionChange();
      });
      rootRow.append(b);
    }

    // Row 2: Interval choices
    const intRow = document.createElement('div');
    intRow.className = 'pro-row pro-intervals';
    for (const item of choices) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `note-btn pro-chip${question?.guessSemitones === item.semitones ? ' selected' : ''}`;
      b.textContent = item.short;
      b.addEventListener('click', () => {
        question.guessSemitones = item.semitones;
        intRow.querySelectorAll('.pro-chip').forEach((x) => x.classList.remove('selected'));
        b.classList.add('selected');
        handlers.onProSelectionChange();
      });
      intRow.append(b);
    }

    // Row 3: Direction + Confirm
    const dirRow = document.createElement('div');
    dirRow.className = 'pro-row pro-bottom';
    ['asc', 'desc'].forEach((dir) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `note-btn pro-chip${question?.guessDirection === dir ? ' selected' : ''}`;
      b.textContent = dir === 'asc' ? '↑ Asc' : '↓ Desc';
      b.addEventListener('click', () => {
        question.guessDirection = dir;
        dirRow.querySelectorAll('.dir-chip').forEach((x) => x.classList.remove('selected'));
        b.classList.add('selected');
        handlers.onProSelectionChange();
      });
      b.classList.add('dir-chip');
      dirRow.append(b);
    });

    const confirmBtn = document.createElement('button');
    confirmBtn.type = 'button';
    confirmBtn.id = 'proConfirmBtn';
    confirmBtn.className = 'primary-btn pro-confirm-btn';
    confirmBtn.textContent = 'Check Answer';
    confirmBtn.addEventListener('click', () => handlers.onProConfirm(confirmBtn));
    dirRow.append(confirmBtn);

    container.append(rootRow, intRow, dirRow);
  }
}

export function handleIntervalIdGuess(ctx, guessedSemi, buttonEl) {
  const { question, stats, settings, synth, markWrong, markCorrect } = ctx;
  if (!question || question.type !== 'intervalId') return;

  synth.ensureContext();
  const targetDef = getIntervalBySemitones(question.semitones);
  const guessedDef = getIntervalBySemitones(guessedSemi);

  if (guessedSemi === question.semitones) {
    markCorrect({
      buttonEl,
      feedback: `Correct! ${targetDef.short} (${targetDef.name}) — ${question.spelled.rootName} → ${question.spelled.targetName}.`,
      markers: [
        { stringIndex: question.root.stringIndex, fret: question.root.fret, color: '#EAAA67', textColor: '#0c1322', label: question.spelled.rootName },
        { stringIndex: question.target.stringIndex, fret: question.target.fret, color: '#22c55e', textColor: '#07160f', label: targetDef.short, anim: 'correct' },
      ],
      connector: { from: question.root, to: question.target, color: '#22c55e' },
      cells: [{ stringIndex: question.target.stringIndex, fret: question.target.fret }],
    });
    if (settings.soundEnabled) synth.playInterval(question.root.midi, question.target.midi, 320);
  } else {
    recordIntervalConfusion(stats, question.semitones, guessedSemi);
    markWrong({
      buttonEl,
      feedback: `Not ${guessedDef?.short || guessedSemi} — listen and try again!`,
      markers: [
        { stringIndex: question.root.stringIndex, fret: question.root.fret, color: '#EAAA67', textColor: '#0c1322', label: 'R' },
        { stringIndex: question.target.stringIndex, fret: question.target.fret, color: '#e05a47', textColor: '#ffffff', label: '?', anim: 'wrong' },
      ],
      connector: { from: question.root, to: question.target, color: '#e05a47' },
    });
  }
}

export function handleIntervalFretTap(ctx, stringIndex, fret) {
  const { question, stats, settings, synth, markWrong, markCorrect } = ctx;
  const tuning = TUNINGS[settings.tuning] || TUNINGS.standard;
  const tappedMidi = tuning.midis[stringIndex] + fret;

  if (settings.soundEnabled) synth.playMidi(tappedMidi);
  if (!question || question.type !== 'intervalFind') return;

  const delta = tappedMidi - question.root.midi;
  const rightDir = question.direction === 'asc' ? delta > 0 : delta < 0;
  const rightSemi = Math.abs(delta) === question.semitones;

  if (rightDir && rightSemi) {
    const intDef = getIntervalBySemitones(question.semitones);
    markCorrect({
      feedback: `Nice! ${intDef.short} (${question.spelled.targetName}) at fret ${fret}.`,
      markers: [
        { stringIndex: question.root.stringIndex, fret: question.root.fret, color: '#EAAA67', textColor: '#0c1322', label: question.spelled.rootName },
        { stringIndex, fret, color: '#22c55e', textColor: '#07160f', label: intDef.short, anim: 'correct' },
      ],
      connector: { from: question.root, to: { stringIndex, fret }, color: '#22c55e' },
      cells: [{ stringIndex, fret }],
    });
  } else {
    const actualSemi = Math.abs(delta);
    const actualDef = getIntervalBySemitones(actualSemi);
    if (actualSemi >= 1 && actualSemi <= 21) {
      recordIntervalConfusion(stats, question.semitones, actualSemi);
    }
    const tappedName = formatPitchClass(midiToPitchClass(tappedMidi), settings.accidentalMode);
    const msg = delta === 0
      ? 'That is the root unison — tap a different fret.'
      : !rightDir
        ? `Wrong direction — go ${question.direction === 'asc' ? 'higher' : 'lower'} than ${question.spelled.rootName}.`
        : `You tapped ${tappedName} (${actualDef ? actualDef.short : `${actualSemi}st`}) — try again.`;

    markWrong({
      feedback: msg,
      markers: [
        { stringIndex: question.root.stringIndex, fret: question.root.fret, color: '#EAAA67', textColor: '#0c1322', label: 'R' },
        { stringIndex, fret, color: '#e05a47', textColor: '#ffffff', label: actualDef ? actualDef.short : '×', anim: 'wrong' },
      ],
    });
  }
}

export function handleIntervalProConfirm(ctx, confirmBtn) {
  const { question, stats, settings, synth, markWrong, markCorrect } = ctx;
  if (!question || question.type !== 'intervalPro') return;

  if (question.guessRootPc === null || question.guessSemitones === null || question.guessDirection === null) {
    ctx.setFeedback('Select Root, Interval, and Direction first.', 'is-wrong');
    return;
  }

  const okRoot = question.guessRootPc === question.root.pitchClass;
  const okSemi = question.guessSemitones === question.semitones;
  const okDir = question.guessDirection === question.direction;
  const intDef = getIntervalBySemitones(question.semitones);

  if (okRoot && okSemi && okDir) {
    markCorrect({
      buttonEl: confirmBtn,
      feedback: `Spot on! ${question.spelled.rootName} → ${question.spelled.targetName} (${intDef.short} ${question.direction === 'asc' ? '↑' : '↓'}).`,
      markers: [
        { stringIndex: question.root.stringIndex, fret: question.root.fret, color: '#EAAA67', textColor: '#0c1322', label: question.spelled.rootName },
        { stringIndex: question.target.stringIndex, fret: question.target.fret, color: '#22c55e', textColor: '#07160f', label: intDef.short, anim: 'correct' },
      ],
      connector: { from: question.root, to: question.target, color: '#22c55e' },
      cells: [{ stringIndex: question.target.stringIndex, fret: question.target.fret }],
    });
    if (settings.soundEnabled) synth.playIntervalMelodicThenHarmonic(question.root.midi, question.target.midi);
  } else {
    if (!okSemi) recordIntervalConfusion(stats, question.semitones, question.guessSemitones);
    const parts = [];
    if (!okRoot) parts.push('Root');
    if (!okSemi) parts.push('Interval');
    if (!okDir) parts.push('Direction');
    markWrong({
      buttonEl: confirmBtn,
      feedback: `Check ${parts.join(' & ')} — try again!`,
      markers: question.isBlind
        ? [{ stringIndex: question.root.stringIndex, fret: question.root.fret, color: '#EAAA67', textColor: '#0c1322', label: 'R', anim: 'wrong' }]
        : [
            { stringIndex: question.root.stringIndex, fret: question.root.fret, color: '#EAAA67', textColor: '#0c1322', label: 'R' },
            { stringIndex: question.target.stringIndex, fret: question.target.fret, color: '#e05a47', textColor: '#ffffff', label: '2', anim: 'wrong' },
          ],
    });
  }
}

export function replayIntervalAudio(question, synth) {
  if (!question) return;
  if (question.type === 'intervalId') {
    synth.playInterval(question.root.midi, question.target.midi);
  } else if (question.type === 'intervalFind') {
    synth.playMidi(question.root.midi);
  } else if (question.type === 'intervalPro') {
    synth.playIntervalMelodicThenHarmonic(question.root.midi, question.target.midi);
  }
}
