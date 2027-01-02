// =========================================================
// DRILL MODE ENGINE: TRIADS
// - Triad Trainer (triad): Voice-Leading Chains, Spread
//   Voicings (5-3-1 / 6-4-2), No Training Wheels toggle
// - Reverse Triad Identification (reverseTriad):
//   Highlight 3-note triad -> pick Root + Quality + Inversion
// =========================================================
import {
  TUNINGS,
  TRIAD_INVERSIONS,
  TRIAD_QUALITIES,
  buildTriadQuestionPool,
  buildVoiceLeadingChain,
  formatPitchClass,
  getNoteChoices,
  midiToPitchClass,
  spellChordTones,
} from '../theory.js';

let activeChain = [];
let chainIndex = 0;

export function resetTriadChain() {
  activeChain = [];
  chainIndex = 0;
}

export function pickTriadQuestion(ctx) {
  const { settings, activeRange, prevQuestion, synth } = ctx;
  const effSettings = { ...settings, minFret: activeRange.minFret, maxFret: activeRange.maxFret };

  let candidate = null;
  let chainLabel = '';

  if (settings.mode === 'triad' && settings.triadChainMode) {
    if (activeChain.length === 0 || chainIndex >= activeChain.length) {
      activeChain = buildVoiceLeadingChain(effSettings, 4);
      chainIndex = 0;
    }
    if (activeChain.length > 0) {
      candidate = activeChain[chainIndex];
      chainLabel = `Chain ${chainIndex + 1}/${activeChain.length} · `;
      chainIndex += 1;
    }
  }

  if (!candidate) {
    const pool = buildTriadQuestionPool(effSettings);
    if (pool.length === 0) {
      return {
        empty: true,
        prompt: 'No playable triads in this fret/string range',
        markers: [],
      };
    }
    candidate = pool[Math.floor(Math.random() * pool.length)];
    if (pool.length > 1 && prevQuestion?.rootPc === candidate.rootPc && prevQuestion?.quality?.key === candidate.quality.key) {
      candidate = pool[Math.floor(Math.random() * pool.length)];
    }
  }

  const spelled = spellChordTones(
    candidate.rootPc,
    candidate.quality.intervals,
    [0, 2, 4],
    settings.accidentalMode
  );
  const chordName = `${spelled.rootName} ${candidate.quality.short}`;
  const tuning = TUNINGS[settings.tuning] || TUNINGS.standard;
  const totalStrings = tuning.midis.length;
  const stringLabel = candidate.stringSet.strings
    .slice()
    .reverse()
    .map((s) => totalStrings - s)
    .join('–');

  if (settings.mode === 'reverseTriad') {
    const markers = candidate.notes.map((n) => ({
      stringIndex: n.stringIndex,
      fret: n.fret,
      color: '#D8EEEE',
      textColor: '#0c1322',
      stroke: '#255CC1',
      label: '●',
    }));
    const q = {
      type: 'reverseTriad',
      triad: candidate,
      chordName,
      spelled,
      guessRootPc: null,
      guessQualityKey: null,
      guessInvKey: null,
      prompt: `Identify Triad · Strings ${stringLabel}`,
      markers,
      highlightStrings: new Set(candidate.stringSet.strings),
    };
    if (settings.soundEnabled) synth.playChord(candidate.notes.map((n) => n.midi), 60);
    return q;
  }

  const hideHighlight = Boolean(settings.triadNoTrainingWheels);
  const q = {
    type: 'triad',
    triad: candidate,
    chordName,
    spelled,
    placedNotes: new Map(), // stringIndex -> fret
    prompt: `${chainLabel}Build ${chordName} (${candidate.inversion.label}) · Strings ${stringLabel}`,
    markers: [],
    highlightStrings: hideHighlight ? null : new Set(candidate.stringSet.strings),
  };
  if (settings.soundEnabled) synth.playChord(candidate.notes.map((n) => n.midi), 60);
  return q;
}

export function renderReverseTriadKeypad(container, settings, question, handlers) {
  container.innerHTML = '';
  container.className = 'answer-keypad pro-keypad';

  // Row 1: Root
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
      handlers.onSelectionChange();
    });
    rootRow.append(b);
  }

  // Row 2: Quality (Maj, Min, Dim, Aug)
  const qualRow = document.createElement('div');
  qualRow.className = 'pro-row pro-quals';
  for (const q of TRIAD_QUALITIES) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `note-btn pro-chip${question?.guessQualityKey === q.key ? ' selected' : ''}`;
    b.textContent = q.short;
    b.addEventListener('click', () => {
      question.guessQualityKey = q.key;
      qualRow.querySelectorAll('.pro-chip').forEach((x) => x.classList.remove('selected'));
      b.classList.add('selected');
      handlers.onSelectionChange();
    });
    qualRow.append(b);
  }

  // Row 3: Inversion + Confirm
  const invRow = document.createElement('div');
  invRow.className = 'pro-row pro-bottom';
  for (const inv of TRIAD_INVERSIONS) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `note-btn pro-chip inv-chip${question?.guessInvKey === inv.key ? ' selected' : ''}`;
    b.textContent = inv.label;
    b.addEventListener('click', () => {
      question.guessInvKey = inv.key;
      invRow.querySelectorAll('.inv-chip').forEach((x) => x.classList.remove('selected'));
      b.classList.add('selected');
      handlers.onSelectionChange();
    });
    invRow.append(b);
  }

  const confirmBtn = document.createElement('button');
  confirmBtn.type = 'button';
  confirmBtn.id = 'reverseTriadConfirmBtn';
  confirmBtn.className = 'primary-btn pro-confirm-btn';
  confirmBtn.textContent = 'Check';
  confirmBtn.addEventListener('click', () => handlers.onConfirm(confirmBtn));
  invRow.append(confirmBtn);

  container.append(rootRow, qualRow, invRow);
}

export function handleReverseTriadConfirm(ctx, confirmBtn) {
  const { question, settings, synth, markWrong, markCorrect } = ctx;
  if (!question || question.type !== 'reverseTriad') return;

  if (question.guessRootPc === null || !question.guessQualityKey || !question.guessInvKey) {
    ctx.setFeedback('Select Root, Quality, and Inversion first.', 'is-wrong');
    return;
  }

  const t = question.triad;
  const okRoot = question.guessRootPc === t.rootPc;
  const okQual = question.guessQualityKey === t.quality.key;
  const okInv = question.guessInvKey === t.inversion.key;

  if (okRoot && okQual && okInv) {
    const markers = t.notes.map((n) => ({
      stringIndex: n.stringIndex,
      fret: n.fret,
      color: n.isRoot ? '#EAAA67' : '#22c55e',
      textColor: '#0c1322',
      label: n.degree,
      anim: 'correct',
    }));
    markCorrect({
      buttonEl: confirmBtn,
      feedback: `Correct! ${question.chordName} (${t.inversion.label}) — ${question.spelled.names.join('–')}.`,
      markers,
      cells: t.notes.map((n) => ({ stringIndex: n.stringIndex, fret: n.fret })),
    });
    if (settings.soundEnabled) synth.playChord(t.notes.map((n) => n.midi), 55);
  } else {
    const parts = [];
    if (!okRoot) parts.push('Root');
    if (!okQual) parts.push('Quality');
    if (!okInv) parts.push('Inversion');
    const markers = t.notes.map((n) => ({
      stringIndex: n.stringIndex,
      fret: n.fret,
      color: '#e05a47',
      textColor: '#ffffff',
      label: '●',
      anim: 'wrong',
    }));
    markWrong({
      buttonEl: confirmBtn,
      feedback: `Check ${parts.join(' & ')} — try again!`,
      markers,
    });
  }
}

export function handleTriadFretTap(ctx, stringIndex, fret) {
  const { question, settings, synth, markWrong, markCorrect, renderBoard } = ctx;
  const tuning = TUNINGS[settings.tuning] || TUNINGS.standard;
  const tappedMidi = tuning.midis[stringIndex] + fret;

  if (settings.soundEnabled) synth.playMidi(tappedMidi);
  if (!question || question.type !== 'triad') return;

  const targetSet = new Set(question.triad.stringSet.strings);
  if (!targetSet.has(stringIndex)) {
    ctx.setFeedback('Tap on the target 3-string set.', 'is-wrong');
    return;
  }

  if (question.placedNotes.get(stringIndex) === fret) {
    question.placedNotes.delete(stringIndex);
  } else {
    question.placedNotes.set(stringIndex, fret);
  }

  const placedMarkers = [];
  for (const [s, f] of question.placedNotes.entries()) {
    const pc = midiToPitchClass(tuning.midis[s] + f);
    placedMarkers.push({
      stringIndex: s,
      fret: f,
      color: '#255CC1',
      textColor: '#D8EEEE',
      stroke: '#EAAA67',
      label: formatPitchClass(pc, settings.accidentalMode),
    });
  }
  question.markers = placedMarkers;
  renderBoard();

  if (question.placedNotes.size < 3) {
    ctx.setFeedback(`Placed ${question.placedNotes.size}/3 notes…`);
    return;
  }

  // Evaluate 3-note triad
  const allMatch = question.triad.notes.every(
    (n) => question.placedNotes.get(n.stringIndex) === n.fret
  );

  if (allMatch) {
    const markers = question.triad.notes.map((n) => ({
      stringIndex: n.stringIndex,
      fret: n.fret,
      color: n.isRoot ? '#EAAA67' : '#22c55e',
      textColor: '#0c1322',
      label: n.degree,
      anim: 'correct',
    }));
    markCorrect({
      feedback: `Clean! ${question.chordName} (${question.triad.inversion.label}) — ${question.spelled.names.join('–')}.`,
      markers,
      cells: question.triad.notes.map((n) => ({ stringIndex: n.stringIndex, fret: n.fret })),
    });
    if (settings.soundEnabled) synth.playChord(question.triad.notes.map((n) => n.midi), 55);
  } else {
    const wrongMarkers = [...question.placedNotes.entries()].map(([s, f]) => {
      const pc = midiToPitchClass(tuning.midis[s] + f);
      return {
        stringIndex: s,
        fret: f,
        color: '#e05a47',
        textColor: '#ffffff',
        label: formatPitchClass(pc, settings.accidentalMode),
        anim: 'wrong',
      };
    });
    question.placedNotes.clear();
    markWrong({
      feedback: `Not quite ${question.chordName} (${question.triad.inversion.label}) — tap again!`,
      markers: wrongMarkers,
    });
  }
}

export function replayTriadAudio(question, synth) {
  if (!question?.triad) return;
  synth.playChord(question.triad.notes.map((n) => n.midi), 60);
}
