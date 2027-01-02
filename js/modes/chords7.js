// =========================================================
// DRILL MODE ENGINE: 7TH CHORDS & SHELL VOICINGS
// Drills R-3-7 and R-7-3 jazz shell grips across string sets
// =========================================================
import {
  TUNINGS,
  buildSeventhShellPool,
  formatPitchClass,
  midiToPitchClass,
  spellChordTones,
} from '../theory.js';

export function pickSeventhShellQuestion(ctx) {
  const { settings, activeRange, prevQuestion, synth } = ctx;
  const effSettings = { ...settings, minFret: activeRange.minFret, maxFret: activeRange.maxFret };
  const pool = buildSeventhShellPool(effSettings);

  if (pool.length === 0) {
    return {
      empty: true,
      prompt: 'No playable 7th shell voicings in this fret/string range',
      markers: [],
    };
  }

  let candidate = pool[Math.floor(Math.random() * pool.length)];
  if (pool.length > 1 && prevQuestion?.shell?.rootPc === candidate.rootPc && prevQuestion?.shell?.quality?.key === candidate.quality.key) {
    candidate = pool[Math.floor(Math.random() * pool.length)];
  }

  const spelled = spellChordTones(
    candidate.rootPc,
    [0, candidate.quality.third, candidate.quality.seventh],
    [0, 2, 6],
    settings.accidentalMode
  );
  const chordName = `${spelled.rootName}${candidate.quality.short}`;
  const tuning = TUNINGS[settings.tuning] || TUNINGS.standard;
  const totalStrings = tuning.midis.length;
  const stringLabel = candidate.stringSet.strings
    .slice()
    .reverse()
    .map((s) => totalStrings - s)
    .join('–');

  const q = {
    type: 'seventhShell',
    shell: candidate,
    chordName,
    spelled,
    placedNotes: new Map(),
    prompt: `Build ${chordName} (${candidate.shape.label}) · Strings ${stringLabel}`,
    markers: [],
    highlightStrings: new Set(candidate.stringSet.strings),
  };

  if (settings.soundEnabled) synth.playChord(candidate.notes.map((n) => n.midi), 65);
  return q;
}

export function handleSeventhShellFretTap(ctx, stringIndex, fret) {
  const { question, settings, synth, markWrong, markCorrect, renderBoard } = ctx;
  const tuning = TUNINGS[settings.tuning] || TUNINGS.standard;
  const tappedMidi = tuning.midis[stringIndex] + fret;

  if (settings.soundEnabled) synth.playMidi(tappedMidi);
  if (!question || question.type !== 'seventhShell') return;

  const targetSet = new Set(question.shell.stringSet.strings);
  if (!targetSet.has(stringIndex)) {
    ctx.setFeedback('Tap on the highlighted 3-string shell set.', 'is-wrong');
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
    ctx.setFeedback(`Placed ${question.placedNotes.size}/3 shell tones…`);
    return;
  }

  const allMatch = question.shell.notes.every(
    (n) => question.placedNotes.get(n.stringIndex) === n.fret
  );

  if (allMatch) {
    const markers = question.shell.notes.map((n) => ({
      stringIndex: n.stringIndex,
      fret: n.fret,
      color: n.role === 'root' ? '#EAAA67' : '#22c55e',
      textColor: '#0c1322',
      label: n.degree,
      anim: 'correct',
    }));
    markCorrect({
      feedback: `Nailed ${question.chordName} (${question.shell.shape.key}) — ${question.spelled.names.join('–')}.`,
      markers,
      cells: question.shell.notes.map((n) => ({ stringIndex: n.stringIndex, fret: n.fret })),
    });
    if (settings.soundEnabled) synth.playChord(question.shell.notes.map((n) => n.midi), 60);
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
      feedback: `Not ${question.chordName} (${question.shell.shape.key}) — try again!`,
      markers: wrongMarkers,
    });
  }
}

export function replaySeventhShellAudio(question, synth) {
  if (!question?.shell) return;
  synth.playChord(question.shell.notes.map((n) => n.midi), 65);
}
