// =========================================================
// SINGINGBLADE v4.1 — SANDBOX MODE CONTROLLER
// Sub-Tab 1: Oolimo-Inspired Chord Analyzer
// Sub-Tab 2: Interactive Scale Explorer (Notes / Degrees / Pos & CAGED)
// =========================================================
import {
  TUNINGS,
  formatMidiNote,
  formatPitchClass,
  getStringInfo,
  midiToPitchClass,
} from './theory.js';
import {
  SANDBOX_CHORD_PRESETS,
  SCALES,
  analyzeChordVoicing,
  getScaleAnalysis,
  getScaleBoxes,
  getScalePlaybackMidis,
} from './sandbox-theory.js';
import { drawFretboardSvg, fitSvgToBox } from './fretboard.js';

const SANDBOX_STORAGE_KEY = 'singingblade_v4_sandbox';

const DEFAULT_SANDBOX_STATE = {
  tab: 'chord',
  labelMode: 'notes',
  chordFrets: [null, 3, 2, 0, 1, 0],
  selectedInterpIdx: 0,
  scaleRootPc: 0,
  scaleKey: 'major',
  scaleBoxId: 'all',
};

function loadSandboxState() {
  try {
    const raw = localStorage.getItem(SANDBOX_STORAGE_KEY);
    if (!raw) return structuredClone(DEFAULT_SANDBOX_STATE);
    const parsed = JSON.parse(raw);
    return {
      ...DEFAULT_SANDBOX_STATE,
      ...parsed,
      tab: parsed.tab === 'scale' ? 'scale' : 'chord',
      labelMode: parsed.labelMode === 'intervals' ? 'intervals' : 'notes',
      scaleRootPc: Number.isInteger(parsed.scaleRootPc) ? ((parsed.scaleRootPc % 12) + 12) % 12 : 0,
      chordFrets: Array.isArray(parsed.chordFrets) ? parsed.chordFrets : [...DEFAULT_SANDBOX_STATE.chordFrets],
    };
  } catch {
    return structuredClone(DEFAULT_SANDBOX_STATE);
  }
}

export class SandboxController {
  constructor({ synth, getSettings, getActiveFretRange, onTabNavigate, pulseHaptic }) {
    this.synth = synth;
    this.getSettings = getSettings;
    this.getActiveFretRange = getActiveFretRange;
    this.onTabNavigate = onTabNavigate;
    this.pulseHaptic = pulseHaptic;

    this.state = loadSandboxState();
    this.viewBox = { w: 800, h: 200 };
    this.scaleTapMessage = '';
    this.lastChordAnalysis = { kind: 'empty', interpretations: [] };

    this.el = {
      tabChordBtn: document.getElementById('sandboxTabChord'),
      tabScaleBtn: document.getElementById('sandboxTabScale'),
      labelNotesBtn: document.getElementById('sandboxLabelNotes'),
      labelIntervalsBtn: document.getElementById('sandboxLabelIntervals'),

      titleText: document.getElementById('sandboxTitle'),
      interpBar: document.getElementById('sandboxInterpBar'),
      subText: document.getElementById('sandboxSubtitle'),

      fitBox: document.getElementById('sandboxFit'),
      svg: document.getElementById('sandboxSvg'),

      chordDock: document.getElementById('sandboxChordDock'),
      shiftDownBtn: document.getElementById('sandboxShiftDown'),
      shiftUpBtn: document.getElementById('sandboxShiftUp'),
      presetSelect: document.getElementById('sandboxPresetSelect'),
      clearChordBtn: document.getElementById('sandboxClearBtn'),
      arpChordBtn: document.getElementById('sandboxArpBtn'),
      strumChordBtn: document.getElementById('sandboxStrumBtn'),

      scaleDock: document.getElementById('sandboxScaleDock'),
      scaleRootSelect: document.getElementById('sandboxScaleRoot'),
      scaleTypeSelect: document.getElementById('sandboxScaleType'),
      scaleBoxSelect: document.getElementById('sandboxScaleBox'),
      playScaleBtn: document.getElementById('sandboxPlayScaleBtn'),
    };

    this.populateStaticControls();
    this.bindEvents();
  }

  saveState() {
    try {
      localStorage.setItem(SANDBOX_STORAGE_KEY, JSON.stringify(this.state));
    } catch {
      // Ignore quota errors
    }
  }

  getTab() {
    return this.state.tab;
  }

  setTab(tab, { syncHash = false } = {}) {
    const cleanTab = tab === 'scale' ? 'scale' : 'chord';
    this.state.tab = cleanTab;
    this.scaleTapMessage = '';
    this.saveState();
    if (syncHash && this.onTabNavigate) {
      this.onTabNavigate(cleanTab);
    }
    this.render();
  }

  ensureFretArrayMatchesTuning() {
    const settings = this.getSettings();
    const totalStrings = (TUNINGS[settings.tuning] || TUNINGS.standard).midis.length;
    if (this.state.chordFrets.length !== totalStrings) {
      const next = Array.from({ length: totalStrings }, (_, i) =>
        i < this.state.chordFrets.length ? this.state.chordFrets[i] : null
      );
      this.state.chordFrets = next;
    }
  }

  populateStaticControls() {
    this.el.presetSelect.innerHTML = '<option value="">Presets…</option>';
    for (const p of SANDBOX_CHORD_PRESETS) {
      const opt = document.createElement('option');
      opt.value = p.id;
      opt.textContent = p.label;
      this.el.presetSelect.append(opt);
    }

    this.el.scaleRootSelect.innerHTML = '';
    for (let pc = 0; pc < 12; pc++) {
      const opt = document.createElement('option');
      opt.value = String(pc);
      opt.textContent = formatPitchClass(pc, 'both');
      this.el.scaleRootSelect.append(opt);
    }
    this.el.scaleRootSelect.value = String(this.state.scaleRootPc);

    this.el.scaleTypeSelect.innerHTML = '';
    for (const sc of SCALES) {
      const opt = document.createElement('option');
      opt.value = sc.key;
      opt.textContent = sc.name;
      this.el.scaleTypeSelect.append(opt);
    }
    this.el.scaleTypeSelect.value = this.state.scaleKey;
  }

  bindEvents() {
    this.el.tabChordBtn.addEventListener('click', () => {
      this.pulseHaptic(8);
      this.setTab('chord', { syncHash: true });
    });
    this.el.tabScaleBtn.addEventListener('click', () => {
      this.pulseHaptic(8);
      this.setTab('scale', { syncHash: true });
    });

    this.el.labelNotesBtn.addEventListener('click', () => {
      this.pulseHaptic(8);
      this.state.labelMode = 'notes';
      this.saveState();
      this.render();
    });
    this.el.labelIntervalsBtn.addEventListener('click', () => {
      this.pulseHaptic(8);
      this.state.labelMode = 'intervals';
      this.saveState();
      this.render();
    });

    this.el.shiftDownBtn.addEventListener('click', () => this.shiftChord(-1));
    this.el.shiftUpBtn.addEventListener('click', () => this.shiftChord(1));

    this.el.presetSelect.addEventListener('change', (e) => {
      const id = e.target.value;
      if (!id) return;
      const preset = SANDBOX_CHORD_PRESETS.find((p) => p.id === id);
      if (preset) {
        const settings = this.getSettings();
        const totalStrings = (TUNINGS[settings.tuning] || TUNINGS.standard).midis.length;
        this.state.chordFrets = Array.from({ length: totalStrings }, (_, i) =>
          i < preset.frets.length ? preset.frets[i] : null
        );
        this.state.selectedInterpIdx = 0;
        this.saveState();
        this.render();
        this.playActiveChord(58);
      }
      this.el.presetSelect.value = '';
    });

    this.el.clearChordBtn.addEventListener('click', () => {
      this.pulseHaptic(10);
      this.synth.stopPending();
      const settings = this.getSettings();
      const totalStrings = (TUNINGS[settings.tuning] || TUNINGS.standard).midis.length;
      this.state.chordFrets = Array.from({ length: totalStrings }, () => null);
      this.state.selectedInterpIdx = 0;
      this.saveState();
      this.render();
    });

    this.el.arpChordBtn.addEventListener('click', () => {
      this.pulseHaptic(10);
      this.playActiveChord(210);
    });

    this.el.strumChordBtn.addEventListener('click', () => {
      this.pulseHaptic(10);
      this.playActiveChord(52);
    });

    this.el.scaleRootSelect.addEventListener('change', (e) => {
      this.state.scaleRootPc = Number(e.target.value);
      this.state.scaleBoxId = 'all';
      this.scaleTapMessage = '';
      this.saveState();
      this.render();
    });

    this.el.scaleTypeSelect.addEventListener('change', (e) => {
      this.state.scaleKey = e.target.value;
      this.scaleTapMessage = '';
      this.saveState();
      this.render();
    });

    this.el.scaleBoxSelect.addEventListener('change', (e) => {
      this.state.scaleBoxId = e.target.value;
      this.saveState();
      this.render();
    });

    this.el.playScaleBtn.addEventListener('click', () => {
      this.pulseHaptic(10);
      this.playActiveScale();
    });
  }

  getActiveChordNotes() {
    this.ensureFretArrayMatchesTuning();
    const settings = this.getSettings();
    const tuning = TUNINGS[settings.tuning] || TUNINGS.standard;
    const notes = [];
    this.state.chordFrets.forEach((fret, stringIndex) => {
      if (fret !== null && fret !== undefined && Number.isInteger(fret)) {
        notes.push({
          stringIndex,
          fret,
          midi: tuning.midis[stringIndex] + fret,
        });
      }
    });
    return notes;
  }

  playActiveChord(strumMs = 55) {
    const notes = this.getActiveChordNotes();
    if (notes.length === 0) return;
    this.synth.ensureContext();
    this.synth.playChord(notes.map((n) => n.midi), strumMs);
  }

  playActiveScale() {
    const settings = this.getSettings();
    const tuning = TUNINGS[settings.tuning] || TUNINGS.standard;
    const range = this.getActiveFretRange();
    const boxes = getScaleBoxes(this.state.scaleRootPc, tuning.midis, range.minFret, range.maxFret);
    const activeBox = boxes.find((b) => b.id === this.state.scaleBoxId) || boxes[0];
    const midis = getScalePlaybackMidis(
      this.state.scaleRootPc,
      this.state.scaleKey,
      tuning.midis,
      activeBox.minFret,
      activeBox.maxFret
    );
    this.synth.ensureContext();
    this.synth.playScale(midis, 195);
  }

  shiftChord(delta) {
    this.ensureFretArrayMatchesTuning();
    const range = this.getActiveFretRange();
    const activeFrets = this.state.chordFrets.filter((f) => f !== null);
    if (activeFrets.length === 0) return;

    const minUsed = Math.min(...activeFrets);
    const maxUsed = Math.max(...activeFrets);
    if (minUsed + delta < range.minFret || maxUsed + delta > range.maxFret) return;

    this.pulseHaptic(10);
    this.state.chordFrets = this.state.chordFrets.map((f) => (f === null ? null : f + delta));
    this.state.selectedInterpIdx = 0;
    this.saveState();
    this.render();
    if (this.getSettings().soundEnabled) {
      this.playActiveChord(52);
    }
  }

  handleChordFretClick(stringIndex, fret) {
    this.ensureFretArrayMatchesTuning();
    this.pulseHaptic(10);
    const settings = this.getSettings();
    const tuning = TUNINGS[settings.tuning] || TUNINGS.standard;

    if (this.state.chordFrets[stringIndex] === fret) {
      this.state.chordFrets[stringIndex] = null;
    } else {
      this.state.chordFrets[stringIndex] = fret;
      if (settings.soundEnabled) {
        this.synth.playMidi(tuning.midis[stringIndex] + fret);
      }
    }

    this.state.selectedInterpIdx = 0;
    this.saveState();
    this.render();
  }

  handleChordStringLabelClick(stringIndex) {
    this.ensureFretArrayMatchesTuning();
    this.pulseHaptic(8);
    const settings = this.getSettings();
    const tuning = TUNINGS[settings.tuning] || TUNINGS.standard;
    const range = this.getActiveFretRange();

    if (this.state.chordFrets[stringIndex] !== null) {
      this.state.chordFrets[stringIndex] = null;
    } else if (range.minFret === 0) {
      this.state.chordFrets[stringIndex] = 0;
      if (settings.soundEnabled) this.synth.playMidi(tuning.midis[stringIndex]);
    }
    this.state.selectedInterpIdx = 0;
    this.saveState();
    this.render();
  }

  handleScaleFretClick(stringIndex, fret) {
    this.pulseHaptic(10);
    const settings = this.getSettings();
    const tuning = TUNINGS[settings.tuning] || TUNINGS.standard;
    const midi = tuning.midis[stringIndex] + fret;

    if (settings.soundEnabled) {
      this.synth.playMidi(midi);
    }

    const analysis = getScaleAnalysis(this.state.scaleRootPc, this.state.scaleKey, settings.accidentalMode);
    const pc = midiToPitchClass(midi);
    const sInfo = getStringInfo(tuning.midis, stringIndex, settings.accidentalMode);
    const inScale = analysis.pcSet.has(pc);
    const noteLabel = inScale
      ? `${analysis.noteNameByPc[pc]}${Math.floor(midi / 12) - 1}`
      : formatMidiNote(midi, settings.accidentalMode === 'natural' ? 'both' : settings.accidentalMode);

    this.scaleTapMessage = inScale
      ? `${sInfo.promptLabel} · Fret ${fret}: ${noteLabel} (Degree ${analysis.degreeByPc[pc]})`
      : `${sInfo.promptLabel} · Fret ${fret}: ${noteLabel} (Outside scale)`;

    this.el.subText.textContent = this.scaleTapMessage;
  }

  fitSvg() {
    fitSvgToBox(this.el.svg, this.el.fitBox, this.viewBox);
  }

  render() {
    const isChord = this.state.tab === 'chord';
    this.el.tabChordBtn.classList.toggle('active', isChord);
    this.el.tabScaleBtn.classList.toggle('active', !isChord);

    this.el.labelNotesBtn.classList.toggle('active', this.state.labelMode === 'notes');
    this.el.labelIntervalsBtn.classList.toggle('active', this.state.labelMode === 'intervals');
    this.el.labelIntervalsBtn.textContent = isChord ? 'Intervals' : 'Degrees';

    this.el.chordDock.classList.toggle('hidden', !isChord);
    this.el.scaleDock.classList.toggle('hidden', isChord);

    if (isChord) {
      this.renderChordAnalyzer();
    } else {
      this.renderScaleExplorer();
    }
    this.fitSvg();
  }

  renderChordAnalyzer() {
    this.ensureFretArrayMatchesTuning();
    const settings = this.getSettings();
    const tuning = TUNINGS[settings.tuning] || TUNINGS.standard;
    const range = this.getActiveFretRange();
    const notes = this.getActiveChordNotes();

    this.lastChordAnalysis = analyzeChordVoicing(notes, settings.accidentalMode);
    const interps = this.lastChordAnalysis.interpretations;

    if (this.state.selectedInterpIdx >= interps.length) {
      this.state.selectedInterpIdx = 0;
    }
    const activeInterp = interps[this.state.selectedInterpIdx] || null;

    this.el.interpBar.innerHTML = '';
    if (!activeInterp) {
      this.el.titleText.textContent = 'Tap frets to build & analyze a chord';
      this.el.subText.textContent = 'Tap a string letter (E A D G B e) to mute or open · Pick a preset below';
    } else {
      this.el.titleText.textContent = interps.length > 1
        ? activeInterp.symbol
        : `${activeInterp.symbol} · ${activeInterp.qualityName}`;

      if (interps.length > 1) {
        interps.forEach((interp, idx) => {
          const chip = document.createElement('button');
          chip.type = 'button';
          chip.className = `interp-chip${idx === this.state.selectedInterpIdx ? ' active' : ''}`;
          chip.textContent = interp.symbol;
          chip.title = interp.qualityName;
          chip.addEventListener('click', () => {
            this.pulseHaptic(8);
            this.state.selectedInterpIdx = idx;
            this.saveState();
            this.renderChordAnalyzer();
          });
          this.el.interpBar.append(chip);
        });
      }

      const hiddenHighCount = notes.filter((n) => n.fret > range.maxFret || n.fret < range.minFret).length;
      const hiddenNote = hiddenHighCount > 0 ? ` · (${hiddenHighCount} offscreen — rotate)` : '';
      const qualPrefix = interps.length > 1 ? `${activeInterp.qualityName} · ` : '';
      this.el.subText.textContent = `${qualPrefix}${activeInterp.formula.join('–')} · ${activeInterp.noteNames.join('–')} · ${activeInterp.inversionLabel}${hiddenNote}`;
    }

    const activeFrets = this.state.chordFrets.filter((f) => f !== null);
    const hasNotes = activeFrets.length > 0;
    this.el.shiftDownBtn.disabled = !hasNotes || Math.min(...activeFrets) - 1 < range.minFret;
    this.el.shiftUpBtn.disabled = !hasNotes || Math.max(...activeFrets) + 1 > range.maxFret;
    this.el.clearChordBtn.disabled = !hasNotes;
    this.el.arpChordBtn.disabled = !hasNotes;
    this.el.strumChordBtn.disabled = !hasNotes;

    const mutedStrings = new Set();
    const markers = [];

    for (let s = 0; s < tuning.midis.length; s++) {
      const f = this.state.chordFrets[s];
      if (f === null || f === undefined) {
        mutedStrings.add(s);
        continue;
      }
      const pc = midiToPitchClass(tuning.midis[s] + f);
      const role = activeInterp?.roleByPc?.[pc] || 'scale';
      const label = this.state.labelMode === 'intervals'
        ? (activeInterp?.degreeByPc?.[pc] || '?')
        : (activeInterp?.noteNameByPc?.[pc] || formatPitchClass(pc, 'both'));

      let color = '#D8EEEE';
      let textColor = '#0c1322';
      let stroke = '#0c1322';

      if (role === 'root') {
        color = '#EAAA67';
        stroke = '#0c1322';
      } else if (role === 'guide') {
        color = '#D8EEEE';
        stroke = '#255CC1';
      } else if (role === 'fifth') {
        color = '#6F5E78';
        textColor = '#f3f9f9';
        stroke = '#D8EEEE';
      } else {
        color = '#CC7044';
        textColor = '#ffffff';
        stroke = '#0c1322';
      }

      markers.push({
        stringIndex: s,
        fret: f,
        color,
        textColor,
        stroke,
        label,
        radiusScale: role === 'root' ? 1.04 : 0.96,
      });
    }

    drawFretboardSvg(this.el.svg, {
      idPrefix: 'sandbox',
      tuningKey: settings.tuning,
      accidentalMode: settings.accidentalMode,
      activeStrings: Array.from({ length: tuning.midis.length }, (_, i) => i),
      leftHanded: settings.leftHanded,
      minFret: range.minFret,
      maxFret: range.maxFret,
      vertical: range.vertical,
      markers,
      mutedStrings,
      onFretClick: (s, f) => this.handleChordFretClick(s, f),
      onStringLabelClick: (s) => this.handleChordStringLabelClick(s),
      viewBoxTarget: this.viewBox,
    });
  }

  renderScaleExplorer() {
    const settings = this.getSettings();
    const tuning = TUNINGS[settings.tuning] || TUNINGS.standard;
    const range = this.getActiveFretRange();
    const analysis = getScaleAnalysis(this.state.scaleRootPc, this.state.scaleKey, settings.accidentalMode);

    this.el.scaleRootSelect.value = String(this.state.scaleRootPc);
    this.el.scaleTypeSelect.value = this.state.scaleKey;

    const boxes = getScaleBoxes(this.state.scaleRootPc, tuning.midis, range.minFret, range.maxFret);
    if (!boxes.some((b) => b.id === this.state.scaleBoxId)) {
      this.state.scaleBoxId = 'all';
    }
    this.el.scaleBoxSelect.innerHTML = '';
    for (const b of boxes) {
      const opt = document.createElement('option');
      opt.value = b.id;
      opt.textContent = b.label;
      this.el.scaleBoxSelect.append(opt);
    }
    this.el.scaleBoxSelect.value = this.state.scaleBoxId;
    this.el.scaleBoxSelect.classList.toggle('hidden', boxes.length <= 1);

    const activeBox = boxes.find((b) => b.id === this.state.scaleBoxId) || boxes[0];
    const hasBoxFilter = activeBox.id !== 'all';

    // Quick CAGED chips in header bar when in 0-12 landscape/desktop
    this.el.interpBar.innerHTML = '';
    const cagedBoxes = boxes.filter((b) => b.cagedShape);
    for (const cb of cagedBoxes) {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = `interp-chip${this.state.scaleBoxId === cb.id ? ' active' : ''}`;
      chip.textContent = cb.cagedShape;
      chip.title = cb.label;
      chip.addEventListener('click', () => {
        this.pulseHaptic(8);
        this.state.scaleBoxId = this.state.scaleBoxId === cb.id ? 'all' : cb.id;
        this.saveState();
        this.renderScaleExplorer();
      });
      this.el.interpBar.append(chip);
    }

    const cagedTag = activeBox.cagedShape ? ` [${activeBox.cagedShape} Shape]` : '';
    this.el.titleText.textContent = `${analysis.title}${cagedTag} · ${analysis.degrees.join(' ')}`;
    this.el.subText.textContent = this.scaleTapMessage || `Notes: ${analysis.noteNames.join(' – ')} · Tap any dot to hear`;

    const markers = [];
    for (let s = 0; s < tuning.midis.length; s++) {
      for (let f = range.minFret; f <= range.maxFret; f++) {
        const midi = tuning.midis[s] + f;
        const pc = midiToPitchClass(midi);
        if (!analysis.pcSet.has(pc)) continue;

        const inBox = !hasBoxFilter || (f >= activeBox.minFret && f <= activeBox.maxFret);
        const isRoot = pc === analysis.rootPc;
        const isGuide = analysis.roleByPc[pc] === 'guide';
        const label = this.state.labelMode === 'intervals'
          ? analysis.degreeByPc[pc]
          : analysis.noteNameByPc[pc];

        markers.push({
          stringIndex: s,
          fret: f,
          color: isRoot ? '#EAAA67' : (isGuide ? '#D8EEEE' : '#255CC1'),
          textColor: isRoot || isGuide ? '#0c1322' : '#f3f9f9',
          stroke: isRoot ? '#0c1322' : (isGuide ? '#255CC1' : '#D8EEEE'),
          label,
          radiusScale: isRoot ? 1.0 : 0.88,
          opacity: inBox ? 1 : 0.24,
        });
      }
    }

    drawFretboardSvg(this.el.svg, {
      idPrefix: 'sandbox',
      tuningKey: settings.tuning,
      accidentalMode: settings.accidentalMode,
      activeStrings: Array.from({ length: tuning.midis.length }, (_, i) => i),
      leftHanded: settings.leftHanded,
      minFret: range.minFret,
      maxFret: range.maxFret,
      vertical: range.vertical,
      markers,
      boxHighlight: hasBoxFilter ? { minFret: activeBox.minFret, maxFret: activeBox.maxFret } : null,
      onFretClick: (s, f) => this.handleScaleFretClick(s, f),
      viewBoxTarget: this.viewBox,
    });
  }
}
