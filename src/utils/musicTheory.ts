import { ChordType, NoteRepeatRate, ScaleMode } from '../types/maschine';

const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

export const SCALE_DEFINITIONS: Record<
  ScaleMode,
  { label: string; intervals: number[] }
> = {
  chromatic: {
    label: 'Chromatic',
    intervals: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
  },
  major: {
    label: 'Major',
    intervals: [0, 2, 4, 5, 7, 9, 11],
  },
  minor: {
    label: 'Minor',
    intervals: [0, 2, 3, 5, 7, 8, 10],
  },
  dorian: {
    label: 'Dorian',
    intervals: [0, 2, 3, 5, 7, 9, 10],
  },
  pent_min: {
    label: 'Pent Min',
    intervals: [0, 3, 5, 7, 10],
  },
  pent_maj: {
    label: 'Pent Maj',
    intervals: [0, 2, 4, 7, 9],
  },
  blues: {
    label: 'Blues',
    intervals: [0, 3, 5, 6, 7, 10],
  },
};

export const CHORD_DEFINITIONS: Record<
  ChordType,
  { label: string; short: string; intervals: number[] }
> = {
  triad: { label: 'Triad', short: 'Maj', intervals: [0, 4, 7] },
  min7: { label: 'Minor 7th', short: 'm7', intervals: [0, 3, 7, 10] },
  maj7: { label: 'Major 7th', short: 'M7', intervals: [0, 4, 7, 11] },
  dom7: { label: 'Dom 7th', short: '7', intervals: [0, 4, 7, 10] },
  sus4: { label: 'Sus 4', short: 'sus4', intervals: [0, 5, 7, 12] },
  power5: { label: 'Power 5th', short: '5', intervals: [0, 7, 12] },
  ninth: { label: 'Minor 9th', short: 'm9', intervals: [0, 3, 7, 10, 14] },
};

export const NOTE_REPEAT_RATES: NoteRepeatRate[] = [
  '1/4',
  '1/8',
  '1/16',
  '1/32',
  '1/8T',
  '1/16T',
];

export function formatMidiNoteName(midi: number): string {
  const clamped = Math.max(0, Math.min(127, Math.round(midi)));
  const name = NOTE_NAMES[clamped % 12];
  const octave = Math.floor(clamped / 12) - 1;
  return `${name}${octave}`;
}

/**
 * Hardware 1:1 Pad 1 (bottom-left, padId 0) starts at Base Key (default C3 = MIDI 48 + baseKeyOffset)
 * and ascends across Pads 1..16 using the active ScaleMode.
 */
export function getKeyboardPadNote(
  padId: number,
  baseKeyOffset: number,
  scaleMode: ScaleMode
): {
  semitonesFromBase: number;
  midiNote: number;
  noteName: string;
  isRoot: boolean;
} {
  const scale = SCALE_DEFINITIONS[scaleMode] || SCALE_DEFINITIONS.chromatic;
  const len = scale.intervals.length;
  const octaveSteps = Math.floor(padId / len);
  const degreeIdx = padId % len;
  const scaleOffset = octaveSteps * 12 + scale.intervals[degreeIdx];
  const semitonesFromBase = baseKeyOffset + scaleOffset;
  const midiNote = 48 + semitonesFromBase; // C3 = MIDI 48
  return {
    semitonesFromBase,
    midiNote,
    noteName: formatMidiNoteName(midiNote),
    isRoot: degreeIdx === 0,
  };
}

/**
 * Generates polyphonic chord intervals and chord symbol for Chords mode.
 * When ScaleMode !== 'chromatic' and ChordType === 'triad', uses diatonic chord quality in scale!
 */
export function getChordPadInfo(
  padId: number,
  baseKeyOffset: number,
  scaleMode: ScaleMode,
  chordType: ChordType
): {
  rootSemis: number;
  midiNote: number;
  rootName: string;
  chordName: string;
  intervals: number[];
  isRoot: boolean;
} {
  const note = getKeyboardPadNote(padId, baseKeyOffset, scaleMode);
  const noteOnly = NOTE_NAMES[((note.midiNote % 12) + 12) % 12];

  if (scaleMode !== 'chromatic' && chordType === 'triad') {
    const scale = SCALE_DEFINITIONS[scaleMode];
    const len = scale.intervals.length;
    const deg = padId % len;
    const third =
      (scale.intervals[(deg + 2) % len] +
        (deg + 2 >= len ? 12 : 0) -
        scale.intervals[deg] +
        12) %
      12;
    const fifth =
      (scale.intervals[(deg + 4) % len] +
        (deg + 4 >= len ? 12 : 0) -
        scale.intervals[deg] +
        12) %
      12;
    const short = third === 3 ? (fifth === 6 ? 'dim' : 'm') : '';
    return {
      rootSemis: note.semitonesFromBase,
      midiNote: note.midiNote,
      rootName: note.noteName,
      chordName: `${noteOnly}${short}`,
      intervals: [0, third, fifth],
      isRoot: note.isRoot,
    };
  }

  const def = CHORD_DEFINITIONS[chordType] || CHORD_DEFINITIONS.min7;
  return {
    rootSemis: note.semitonesFromBase,
    midiNote: note.midiNote,
    rootName: note.noteName,
    chordName: `${noteOnly}${def.short}`,
    intervals: def.intervals,
    isRoot: note.isRoot,
  };
}

export function getNoteRepeatIntervalMs(bpm: number, rate: NoteRepeatRate): number {
  const beatMs = (60 / Math.max(40, bpm)) * 1000;
  switch (rate) {
    case '1/4':
      return Math.round(beatMs);
    case '1/8':
      return Math.round(beatMs / 2);
    case '1/16':
      return Math.round(beatMs / 4);
    case '1/32':
      return Math.max(38, Math.round(beatMs / 8));
    case '1/8T':
      return Math.round(beatMs / 3);
    case '1/16T':
      return Math.max(45, Math.round(beatMs / 6));
  }
}
