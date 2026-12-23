import { getRightBankEncoders, NI_LED_PALETTE } from '../data/presets';
import {
  ChordPlayMode,
  ChordType,
  ControlScope,
  DspParams,
  EncoderBank,
  GridSettings,
  GroupId,
  HardwareParamSlot,
  LoopRange,
  MaschineInvention,
  MixerParamMode,
  NativeOsLabState,
  NoteRepeatRate,
  PadConfig,
  PadMode,
  RecModeState,
  SampleEditFunc,
  SampleSlice,
  ScaleMode,
  ScreenMode,
  SliceMode,
  WelcomeSubPage,
} from '../types/maschine';
import {
  CHORD_DEFINITIONS,
  formatMidiNoteName,
  NOTE_REPEAT_RATES,
  SCALE_DEFINITIONS,
} from './musicTheory';

export type SamplingTab = 'record' | 'edit' | 'slice' | 'zone';

export interface HardwareUiContext {
  invention: MaschineInvention;
  screenMode: ScreenMode;
  modulesVisible: boolean;
  controlScope: ControlScope;
  encoderBank: EncoderBank;
  mixerParamMode: MixerParamMode;
  padMode: PadMode;
  activeGroup: GroupId;
  selectedPadId: number;
  selectedPadIds?: number[];
  multiSelect?: boolean;
  baseKeyOffset: number;
  scaleMode: ScaleMode;
  chordType: ChordType;
  chordPlayMode: ChordPlayMode;
  chordPosition: number;
  fixedVelocity: boolean;
  followPlayhead: boolean;
  noteRepeat: boolean;
  noteRepeatRate: NoteRepeatRate;
  arpEnabled: boolean;
  arpGate: number;
  arpOctaves: number;
  stepKeyboardMode: boolean;
  stepGridSubdiv: '1/16' | '1/8' | '1/32';
  padParamPage: number; // 0 or 1
  samplingTab: SamplingTab;
  sampleStartPct: number;
  sampleEndPct: number;
  sliceSensitivity: number;
  sampleLengthSamples?: number;
  sampleLoopEnabled?: boolean;
  sampleLoopStartPct?: number;
  sampleLoopEndPct?: number;
  sampleOneShot?: boolean;
  sampleZoom?: number;
  sampleScrollPct?: number;
  sampleEditFunc?: SampleEditFunc;
  sampleEditPage?: number;
  sliceMode?: SliceMode;
  slices?: SampleSlice[];
  focusSliceIdx?: number;
  sliceSplitCount?: number;
  sliceGridDiv?: '1/4' | '1/8' | '1/16' | '1/32';
  sliceSnapZeroX?: boolean;
  slicePreviewPlaying?: boolean;
  slicePadPage?: number;
  browserIndex: number;
  browserResultCount?: number;
  sceneCount?: number;
  ideasTab?: 'ideas' | 'patterns' | 'scenes';
  eventsSelectMode?: boolean;
  stepGridSnap?: boolean;
  stepShowProbability?: boolean;
  stepProbabilityLocked?: boolean;
  shiftActive?: boolean;
  pluginBypassed?: boolean;
  snapshotBank?: number;
  macroAssignTarget?: ControlScope;
  loopRange?: LoopRange;
  gridSettings?: GridSettings;
  recMode?: RecModeState;
  patternLengthBars?: number;
  clipStartBars?: number;
  sliceApplyMode?: 'single' | 'group';
  arrangerViewMode?: 'section' | 'clip';
  welcomeSubPage?: WelcomeSubPage;
  stepModStepIdx?: number;
  metronomeOn?: boolean;
  nativeOs: NativeOsLabState;
}

export interface HardwareUiActions {
  onUpdateDspParam: (key: keyof DspParams, value: number) => void;
  onUpdateBpm: (bpm: number) => void;
  onUpdatePad: (padId: number, patch: Partial<PadConfig>) => void;
  onUpdateGroupVolume: (gid: GroupId, volume: number) => void;
  onUpdateGroupPan: (gid: GroupId, pan: number) => void;
  onUpdateGroupColor: (gid: GroupId, color: string) => void;
  onSelectPad: (padId: number) => void;
  onSelectScaleMode: (scale: ScaleMode) => void;
  onSelectChordType: (chord: ChordType) => void;
  onSelectChordPlayMode: (mode: ChordPlayMode) => void;
  onSetChordPosition: (pos: number) => void;
  onSetBaseKeyOffset: (offset: number) => void;
  onToggleFixedVelocity: () => void;
  onToggleNoteRepeat: () => void;
  onToggleArp: () => void;
  onSelectNoteRepeatRate: (rate: NoteRepeatRate) => void;
  onSetArpGate: (gate: number) => void;
  onSetArpOctaves: (oct: number) => void;
  onSetStepGridSubdiv: (subdiv: '1/16' | '1/8' | '1/32') => void;
  onSetSampleStartPct: (pct: number) => void;
  onSetSampleEndPct: (pct: number) => void;
  onSetSliceSensitivity: (pct: number) => void;
  onToggleSampleLoop?: () => void;
  onSetSampleLoopStartPct?: (pct: number) => void;
  onSetSampleLoopEndPct?: (pct: number) => void;
  onToggleSampleOneShot?: () => void;
  onSetSampleZoom?: (zoom: number) => void;
  onSetSampleScrollPct?: (pct: number) => void;
  onSetSliceMode?: (mode: SliceMode) => void;
  onSetSliceSplitCount?: (count: number) => void;
  onSetSliceGridDiv?: (div: '1/4' | '1/8' | '1/16' | '1/32') => void;
  onToggleSliceSnapZeroX?: () => void;
  onSelectFocusSlice?: (idx: number) => void;
  onUpdateFocusSliceBounds?: (startNorm: number, endNorm: number) => void;
  onToggleSlicePreview?: () => void;
  onSelectBrowserIndex?: (idx: number, load?: boolean) => void;
  onSetWaveform: (wf: MaschineInvention['dspPlugin']['oscWaveform']) => void;
}

export interface SoftButtonSpec {
  label: string;
  active: boolean;
  visible: boolean;
  isArrowPrev?: boolean;
  isArrowNext?: boolean;
  isSearch?: boolean;
  accentStyle?: 'orange' | 'green';
}

export interface ScreenParamLayout {
  leftSectionLabel: string;
  leftPageLabel?: string;
  rightSectionLabel: string;
  rightPageLabel?: string;
  slots: HardwareParamSlot[]; // always length 8: [0..3] left screen, [4..7] right screen
}

const SCALE_LIST: ScaleMode[] = [
  'chromatic',
  'major',
  'minor',
  'dorian',
  'pent_min',
  'pent_maj',
  'blues',
];

const CHORD_LIST: ChordType[] = [
  'triad',
  'min7',
  'maj7',
  'dom7',
  'sus4',
  'power5',
  'ninth',
];

const WAVEFORMS: MaschineInvention['dspPlugin']['oscWaveform'][] = [
  'sawtooth',
  'square',
  'triangle',
  'sine',
];

const WAVEFORM_LABELS: Record<MaschineInvention['dspPlugin']['oscWaveform'], string> = {
  sawtooth: 'Sub / Saw',
  square: 'Pulse / Sqr',
  triangle: 'Tri',
  sine: 'Sine',
};

const SUBDIV_LIST: ('1/16' | '1/8' | '1/32')[] = ['1/16', '1/8', '1/32'];

export function formatParamNumber(val: number, unit: string): string {
  const num =
    Math.abs(val) >= 1000
      ? `${(val / 1000).toFixed(2)}k`
      : Math.abs(val) >= 100
      ? Math.round(val).toString()
      : val.toFixed(1);
  return unit ? `${num} ${unit}` : num;
}

function formatPanValue(panVal: number): string {
  if (Math.abs(panVal) < 0.02) return 'Center';
  return `${panVal < 0 ? 'L' : 'R'} ${Math.round(Math.abs(panVal) * 100)}%`;
}

function encoderToSlot(
  enc: MaschineInvention['encoders'][number],
  dspParams: DspParams,
  onUpdateDspParam: (key: keyof DspParams, value: number) => void,
  section?: string,
  color?: string
): HardwareParamSlot {
  const val = dspParams[enc.paramKey];
  return {
    id: `enc-${enc.id}-${enc.paramKey}`,
    section,
    label: enc.label,
    valueText: formatParamNumber(val, enc.unit),
    value: val,
    min: enc.min,
    max: enc.max,
    defaultValue: enc.defaultValue,
    unit: enc.unit,
    curve: enc.curve,
    color,
    onChange: (nextVal) => onUpdateDspParam(enc.paramKey, nextVal),
  };
}

export function getScreenSoftButtons(ctx: HardwareUiContext): SoftButtonSpec[] {
  const {
    screenMode,
    modulesVisible,
    controlScope,
    encoderBank,
    mixerParamMode,
    fixedVelocity,
    followPlayhead,
    noteRepeat,
    arpEnabled,
    stepKeyboardMode,
    samplingTab,
    nativeOs,
    invention,
    selectedPadId,
  } = ctx;

  const activePad = invention.pads[selectedPadId] || invention.pads[0];

  if (screenMode === 'settings') {
    const selIdx = nativeOs.selectedFeatureIdx;
    const isOn =
      selIdx === 1
        ? nativeOs.sshEnabled
        : selIdx === 2
        ? nativeOs.vstEnabled
        : selIdx === 3
        ? nativeOs.mcpEnabled
        : selIdx === 4
        ? nativeOs.scriptsEnabled
        : false;
    const rightLabels =
      nativeOs.subPage === 'unlock'
        ? ['POWER', 'STORAGE', 'RESET', 'UNLOCK']
        : nativeOs.subPage === 'advanced' && selIdx > 0
        ? [
            'ON',
            selIdx === 1
              ? 'PASSWORD'
              : selIdx === 2
              ? 'RESCAN'
              : selIdx === 4
              ? 'RELOAD'
              : '',
            selIdx === 2 ? 'LIST' : selIdx === 4 ? 'EXPORT' : '',
            selIdx === 4 ? 'USE OLD' : '',
          ]
        : nativeOs.subPage === 'advanced'
        ? ['POWER', 'STORAGE', 'RESET', 'LOGIN']
        : ['', '', '', ''];
    const leftLabels =
      nativeOs.subPage === 'unlock'
        ? ['SETTINGS', 'ADVANCED', 'WELCOME', 'BACK']
        : nativeOs.subPage === 'vst-list'
        ? ['CUSTOM VST', '', '', 'BACK']
        : selIdx === 0
        ? ['ADVANCED', '', 'WELCOME', 'BACK']
        : ['ADVANCED', '', '', 'BACK'];

    return [
      ...leftLabels.map((l, i) => ({
        label: l,
        active: i === 0,
        visible: Boolean(l),
      })),
      ...rightLabels.map((l, i) => ({
        label: l,
        active: i === 0 && l === 'ON' && isOn,
        visible: Boolean(l),
        accentStyle: (i === 0 && isOn ? 'green' : undefined) as 'green' | undefined,
      })),
    ];
  }

  if (screenMode === 'padmode') {
    const is16Vel = ctx.padMode === '16vel';
    return [
      { label: is16Vel ? '16 VEL' : 'PAD MODE', active: true, visible: true },
      { label: fixedVelocity ? 'FIXED VEL' : 'PADS ON', active: fixedVelocity, visible: true },
      { label: '<<', active: ctx.padParamPage === 0, visible: true },
      { label: '>>', active: ctx.padParamPage === 1, visible: true },
      { label: 'OCTAVE-', active: false, visible: true },
      { label: 'OCTAVE+', active: false, visible: true },
      { label: is16Vel ? 'SEMITONE-' : '<<', active: false, visible: true },
      { label: is16Vel ? 'SEMITONE+' : '>>', active: false, visible: true },
    ];
  }

  if (screenMode === 'keyboard') {
    return [
      { label: 'KEYBOARD', active: true, visible: true },
      { label: fixedVelocity ? 'FIXED VEL' : 'PADS ON', active: fixedVelocity, visible: true },
      { label: 'PREVIEW', active: false, visible: true },
      { label: 'USER CHD', active: false, visible: true },
      { label: 'OCTAVE-', active: false, visible: true },
      { label: 'OCTAVE+', active: false, visible: true },
      { label: 'SEMITONE-', active: false, visible: true },
      { label: 'SEMITONE+', active: false, visible: true },
    ];
  }

  if (screenMode === 'chords') {
    return [
      { label: 'CHORDS', active: true, visible: true },
      { label: fixedVelocity ? 'FIXED VEL' : 'PADS ON', active: fixedVelocity, visible: true },
      { label: '', active: false, visible: false },
      { label: 'USER CHD', active: false, visible: true },
      { label: 'OCTAVE-', active: false, visible: true },
      { label: 'OCTAVE+', active: false, visible: true },
      { label: '<<', active: false, visible: true },
      { label: '>>', active: false, visible: true },
    ];
  }

  if (screenMode === 'step') {
    return [
      { label: 'STEP MODE', active: true, visible: true },
      { label: stepKeyboardMode ? 'PIANO ON' : 'CLEAR', active: stepKeyboardMode, visible: true },
      { label: 'DOUBLE', active: false, visible: true },
      { label: 'FIXED VEL', active: fixedVelocity, visible: true },
      { label: 'FOLLOW', active: followPlayhead, visible: true },
      { label: stepKeyboardMode ? 'VELOCITY' : 'PIANO', active: stepKeyboardMode, visible: true },
      { label: 'PROBABILITY', active: Boolean(ctx.stepShowProbability), visible: true },
      { label: 'PROB LOCK', active: Boolean(ctx.stepProbabilityLocked), visible: true },
    ];
  }

  if (screenMode === 'repeat') {
    return [
      {
        label: noteRepeat ? 'REPEAT ON' : 'REPEAT',
        active: noteRepeat,
        visible: true,
        accentStyle: noteRepeat ? 'orange' : undefined,
      },
      { label: arpEnabled ? 'ARP ON' : 'ARP', active: arpEnabled, visible: true },
      { label: '', active: false, visible: false },
      { label: 'BACK', active: false, visible: true },
      { label: '1/4', active: ctx.noteRepeatRate === '1/4', visible: true },
      { label: '1/8', active: ctx.noteRepeatRate === '1/8', visible: true },
      { label: '1/16', active: ctx.noteRepeatRate === '1/16', visible: true },
      { label: '1/32', active: ctx.noteRepeatRate === '1/32', visible: true },
    ];
  }

  if (screenMode === 'sampling') {
    const baseTabs: SoftButtonSpec[] = [
      { label: 'RECORD', active: samplingTab === 'record', visible: true },
      { label: 'EDIT', active: samplingTab === 'edit', visible: true },
      { label: 'SLICE', active: samplingTab === 'slice', visible: true },
      { label: 'ZONE', active: samplingTab === 'zone', visible: true },
    ];
    if (samplingTab === 'record') {
      return [
        ...baseTabs,
        { label: 'LOAD', active: false, visible: true, accentStyle: 'orange' },
        { label: 'DEMO', active: false, visible: true },
        { label: 'PREV', active: false, visible: true, isArrowPrev: true },
        { label: 'NEXT', active: false, visible: true, isArrowNext: true },
      ];
    }
    if (samplingTab === 'zone') {
      return [
        ...baseTabs,
        { label: 'REMOVE', active: false, visible: true },
        { label: 'LOAD', active: false, visible: true },
        { label: 'PREV', active: false, visible: true, isArrowPrev: true },
        { label: 'NEXT', active: false, visible: true, isArrowNext: true },
      ];
    }
    if (samplingTab === 'slice') {
      if (ctx.shiftActive) {
        return [
          ...baseTabs,
          { label: '', active: false, visible: false },
          { label: '', active: false, visible: false },
          { label: `BANK-`, active: false, visible: true, isArrowPrev: true },
          { label: `BANK+`, active: false, visible: true, isArrowNext: true },
        ];
      }
      const isLiveChop = Boolean(ctx.slicePreviewPlaying);
      return [
        ...baseTabs,
        { label: isLiveChop ? 'SLICE' : 'SPLIT', active: isLiveChop, visible: true },
        { label: 'REMOVE', active: false, visible: true },
        { label: 'DEL ALL', active: false, visible: true },
        { label: 'APPLY...', active: false, visible: true, accentStyle: 'orange' },
      ];
    }
    // EDIT tab (SamplingPageBase:updateEditPageScreenButtons)
    return [
      ...baseTabs,
      { label: '<', active: false, visible: true, isArrowPrev: true },
      { label: '>', active: false, visible: true, isArrowNext: true },
      { label: ctx.sampleLoopEnabled ? 'LOOP ON' : 'LOOP', active: Boolean(ctx.sampleLoopEnabled), visible: true },
      { label: 'APPLY', active: false, visible: true, accentStyle: 'orange' },
    ];
  }

  if (screenMode === 'mixer') {
    const groupIds: GroupId[] = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];
    const isGroupView = controlScope !== 'sound';
    const soundOffset = selectedPadId >= 8 ? 8 : 0;
    if (isGroupView) {
      return groupIds.map((gid) => ({
        label: gid,
        active: gid === ctx.activeGroup && controlScope === 'group',
        visible: true,
      }));
    }
    return Array.from({ length: 8 }).map((_, i) => {
      const pIdx = soundOffset + i;
      return {
        label: `S${pIdx + 1}`,
        active: pIdx === selectedPadId,
        visible: true,
      };
    });
  }

  if (screenMode === 'select') {
    return [
      { label: 'SELECT', active: true, visible: true },
      { label: '', active: false, visible: false },
      { label: '<<', active: false, visible: true },
      { label: '>>', active: false, visible: true },
      { label: 'ALL', active: (ctx.selectedPadIds?.length ?? 1) === 16, visible: true },
      { label: 'NONE', active: (ctx.selectedPadIds?.length ?? 1) === 0, visible: true },
      { label: '', active: false, visible: false },
      { label: 'MULTI', active: Boolean(ctx.multiSelect), visible: true },
    ];
  }

  if (screenMode === 'mute') {
    const allUnmuted = invention.pads.every((p) => !p.muted);
    const allMuted = invention.pads.every((p) => p.muted);
    return [
      { label: 'MUTE', active: true, visible: true },
      { label: '', active: false, visible: false },
      { label: '<<', active: false, visible: true },
      { label: '>>', active: false, visible: true },
      { label: 'ALL ON', active: allUnmuted, visible: true },
      { label: 'NONE', active: allMuted, visible: true },
      { label: '', active: false, visible: false },
      { label: 'AUDIO', active: false, visible: true },
    ];
  }

  if (screenMode === 'solo') {
    const allSolo = invention.pads.every((p) => p.solo);
    const noneSolo = invention.pads.every((p) => !p.solo);
    return [
      { label: 'SOLO', active: true, visible: true },
      { label: '', active: false, visible: false },
      { label: '<<', active: false, visible: true },
      { label: '>>', active: false, visible: true },
      { label: 'ALL ON', active: allSolo, visible: true },
      { label: 'NONE', active: noneSolo, visible: true },
      { label: '', active: false, visible: false },
      { label: 'AUDIO', active: false, visible: true },
    ];
  }

  if (screenMode === 'pattern') {
    return [
      { label: 'PATTERN', active: true, visible: true },
      { label: 'CLIP', active: false, visible: true },
      { label: 'DOUBLE', active: false, visible: true },
      { label: 'DUPLICATE', active: false, visible: true },
      { label: 'CREATE', active: false, visible: true, accentStyle: 'orange' },
      { label: 'DELETE', active: false, visible: true },
      { label: '<<', active: false, visible: true },
      { label: '>>', active: false, visible: true },
    ];
  }

  if (screenMode === 'duplicate') {
    return [
      { label: 'DUPLICATE', active: true, visible: true },
      { label: '+ CONTENT', active: true, visible: true },
      { label: '<<', active: false, visible: true },
      { label: '>>', active: false, visible: true },
      { label: '+ EVENTS', active: true, visible: true },
      { label: '', active: false, visible: false },
      { label: '<<', active: false, visible: true },
      { label: '>>', active: false, visible: true },
    ];
  }

  if (screenMode === 'variation') {
    return [
      { label: 'VARIATION', active: true, visible: true },
      { label: 'HUMANIZE', active: false, visible: true },
      { label: 'RANDOMIZE', active: true, visible: true },
      { label: 'APPLY', active: false, visible: true, accentStyle: 'orange' },
      { label: '<', active: false, visible: true, isArrowPrev: true },
      { label: `S${activePad.id + 1} ${activePad.label}`, active: false, visible: true },
      { label: '>', active: false, visible: true, isArrowNext: true },
      { label: 'CLEAR', active: false, visible: true },
    ];
  }

  if (screenMode === 'scene') {
    return [
      { label: 'SCENE', active: true, visible: true },
      { label: 'UNIQUE', active: false, visible: true },
      { label: 'APPEND', active: false, visible: true },
      { label: 'DUPLICATE', active: false, visible: true },
      { label: 'CREATE', active: false, visible: true, accentStyle: 'orange' },
      { label: 'DELETE', active: (ctx.sceneCount ?? 1) > 1, visible: true },
      { label: '<<', active: false, visible: true },
      { label: '>>', active: false, visible: true },
    ];
  }

  if (screenMode === 'events') {
    const sel = Boolean(ctx.eventsSelectMode);
    return [
      { label: 'EVENTS', active: true, visible: true },
      { label: 'SELECT', active: sel, visible: true },
      { label: '', active: false, visible: false },
      { label: 'GRID', active: ctx.stepGridSnap !== false, visible: true },
      { label: sel ? 'ALL' : 'QUANTIZE', active: false, visible: true },
      { label: sel ? 'NONE' : 'CLEAR ALL', active: false, visible: true },
      { label: 'UP', active: false, visible: true },
      { label: 'DOWN', active: false, visible: true },
    ];
  }

  if (screenMode === 'macro') {
    return [
      { label: 'MASTER', active: controlScope === 'master', visible: true },
      { label: 'GROUP', active: controlScope === 'group', visible: true },
      { label: 'SOUND', active: controlScope === 'sound', visible: true },
      { label: 'MACRO', active: true, visible: true },
      { label: '<', active: false, visible: true, isArrowPrev: true },
      { label: 'MACRO SET', active: false, visible: true },
      { label: '>', active: false, visible: true, isArrowNext: true },
      { label: 'BROWSE', active: false, visible: true },
    ];
  }

  if (screenMode === 'ideas') {
    const tab = ctx.ideasTab || 'ideas';
    return [
      { label: 'IDEAS', active: tab === 'ideas', visible: true },
      { label: 'SONG', active: tab === 'scenes', visible: true },
      { label: 'CLEAR', active: false, visible: true },
      { label: 'DUPLICATE', active: false, visible: true },
      { label: 'CREATE', active: false, visible: true, accentStyle: 'orange' },
      { label: 'DELETE', active: (ctx.sceneCount ?? 1) > 1, visible: true },
      { label: '<<', active: false, visible: true },
      { label: '>>', active: false, visible: true },
    ];
  }

  if (screenMode === 'browser') {
    return [
      { label: 'PROJECTS', active: true, visible: true },
      { label: 'GROUPS', active: false, visible: true },
      { label: 'FX', active: false, visible: true },
      { label: 'BACK', active: false, visible: true },
      { label: '<', active: false, visible: true, isArrowPrev: true },
      { label: '>', active: false, visible: true, isArrowNext: true },
      { label: 'PREVIEW', active: false, visible: true },
      { label: 'LOAD', active: true, visible: true, accentStyle: 'orange' },
    ];
  }

  // FILE / SAVE / EXPORT / SNAPSHOTS
  if (screenMode === 'file') {
    return [
      { label: 'FILE', active: true, visible: true },
      { label: 'NEW', active: false, visible: true },
      { label: 'SAVE AS', active: false, visible: true },
      { label: 'SAVE', active: false, visible: true, accentStyle: 'green' },
      { label: 'SAVE COPY', active: false, visible: true },
      { label: 'STORAGE', active: false, visible: true },
      { label: 'LOAD', active: false, visible: true },
      { label: 'EXPORT AUDIO', active: false, visible: true, accentStyle: 'orange' },
    ];
  }

  if (screenMode === 'saveDialog') {
    return [
      { label: 'SAVE?', active: true, visible: true },
      { label: 'CANCEL', active: false, visible: true },
      { label: 'DISCARD', active: false, visible: true },
      { label: 'SAVE', active: true, visible: true, accentStyle: 'green' },
      { label: '', active: false, visible: false },
      { label: 'CANCEL', active: false, visible: true },
      { label: 'DISCARD', active: false, visible: true },
      { label: 'SAVE', active: true, visible: true, accentStyle: 'orange' },
    ];
  }

  if (screenMode === 'audioExport') {
    return [
      { label: 'EXPORT AUDIO', active: true, visible: true },
      { label: '', active: false, visible: false },
      { label: '', active: false, visible: false },
      { label: '', active: false, visible: false },
      { label: '', active: false, visible: false },
      { label: '', active: false, visible: false },
      { label: 'CANCEL', active: false, visible: true },
      { label: 'EXPORT', active: true, visible: true, accentStyle: 'orange' },
    ];
  }

  if (screenMode === 'snapshots') {
    const bankNum = (ctx.snapshotBank ?? 0) + 1;
    return [
      { label: 'EXT LOCK', active: true, visible: true },
      { label: 'UPDATE', active: false, visible: true },
      { label: 'DELETE', active: false, visible: true },
      { label: `BANK ${bankNum}`, active: true, visible: true },
      { label: '<<', active: false, visible: true, isArrowPrev: true },
      { label: `BANK ${bankNum}`, active: false, visible: true },
      { label: '>>', active: false, visible: true, isArrowNext: true },
      { label: 'DONE', active: false, visible: true },
    ];
  }

  if (screenMode === 'macroAssign') {
    const target = ctx.macroAssignTarget || controlScope;
    return [
      { label: 'SET MACRO', active: true, visible: true },
      { label: 'MASTER', active: target === 'master', visible: true },
      { label: 'GROUP', active: target === 'group', visible: true },
      { label: 'SOUND', active: target === 'sound', visible: true },
      { label: '<<', active: false, visible: true, isArrowPrev: true },
      { label: 'ASSIGN', active: false, visible: true, accentStyle: 'orange' },
      { label: '>>', active: false, visible: true, isArrowNext: true },
      { label: 'DONE', active: false, visible: true },
    ];
  }

  if (screenMode === 'clip') {
    return [
      { label: 'PATTERN', active: false, visible: true },
      { label: 'CLIP', active: true, visible: true },
      { label: 'DOUBLE', active: false, visible: true },
      { label: 'DUPLICATE', active: false, visible: true },
      { label: 'CREATE', active: false, visible: true, accentStyle: 'orange' },
      { label: 'DELETE', active: false, visible: true },
      { label: '<<', active: false, visible: true },
      { label: '>>', active: false, visible: true },
    ];
  }

  if (screenMode === 'loop') {
    const lr = ctx.loopRange;
    return [
      { label: 'LOOP', active: true, visible: true },
      { label: '', active: false, visible: false },
      { label: '', active: false, visible: false },
      { label: 'WHOLE SONG', active: false, visible: true },
      { label: lr?.enabled ? 'LOOP ON' : 'LOOP OFF', active: Boolean(lr?.enabled), visible: true, accentStyle: lr?.enabled ? 'orange' : undefined },
      { label: 'REC MODE', active: false, visible: true },
      { label: '', active: false, visible: false },
      { label: 'SCENE LOOP', active: Boolean(lr?.sceneLoop), visible: true },
    ];
  }

  if (screenMode === 'grid') {
    const gm = ctx.gridSettings?.mode || 'step';
    return [
      { label: 'GRID', active: true, visible: true },
      { label: 'PERFORM', active: gm === 'perform', visible: true },
      { label: 'ARRANGE', active: gm === 'arrange', visible: true },
      { label: 'STEP', active: gm === 'step', visible: true },
      { label: 'QUICK', active: Boolean(ctx.gridSettings?.quickMode), visible: true },
      { label: 'OFF', active: ctx.gridSettings?.performSubdiv === 'OFF', visible: true },
      { label: '<<', active: false, visible: true },
      { label: '>>', active: false, visible: true },
    ];
  }

  if (screenMode === 'navigate') {
    return [
      { label: 'NAVIGATE', active: true, visible: true },
      { label: 'PAGE NAV', active: true, visible: true },
      { label: 'VIEW', active: false, visible: true },
      { label: 'BACK', active: false, visible: true },
      { label: '<<', active: false, visible: true },
      { label: '>>', active: false, visible: true },
      { label: 'ZOOM -', active: false, visible: true },
      { label: 'ZOOM +', active: false, visible: true },
    ];
  }

  if (screenMode === 'patternLength') {
    const len = ctx.patternLengthBars ?? 1;
    return [
      { label: 'LENGTH', active: true, visible: true },
      { label: 'METRONOME', active: Boolean(ctx.metronomeOn), visible: true },
      { label: '', active: false, visible: false },
      { label: 'BACK', active: false, visible: true },
      { label: '1 BAR', active: len === 1, visible: true },
      { label: '2 BARS', active: len === 2, visible: true },
      { label: '4 BARS', active: len === 4, visible: true },
      { label: '8 BARS', active: len === 8, visible: true },
    ];
  }

  if (screenMode === 'recmode') {
    const rm = ctx.recMode;
    return [
      { label: 'REC. MODE', active: true, visible: true },
      { label: 'METRONOME', active: Boolean(ctx.metronomeOn), visible: true },
      { label: '', active: false, visible: false },
      { label: 'BACK', active: false, visible: true },
      { label: 'COUNT 0', active: (rm?.countInBars ?? 1) === 0, visible: true },
      { label: 'COUNT 1', active: (rm?.countInBars ?? 1) === 1, visible: true },
      { label: 'COUNT 2', active: (rm?.countInBars ?? 1) === 2, visible: true },
      { label: rm?.quantizeInput === 'off' ? 'Q: OFF' : rm?.quantizeInput === 'rec' ? 'Q: REC' : 'Q: PLAY', active: rm?.quantizeInput !== 'off', visible: true },
    ];
  }

  if (screenMode === 'stepMod') {
    return [
      { label: 'STEP MOD', active: true, visible: true },
      { label: 'SOUND', active: true, visible: true },
      { label: 'CLEAR', active: false, visible: true },
      { label: 'DONE', active: false, visible: true },
      { label: 'VEL -', active: false, visible: true },
      { label: 'VEL +', active: false, visible: true },
      { label: 'PROB -', active: false, visible: true },
      { label: 'PROB +', active: false, visible: true },
    ];
  }

  if (screenMode === 'sliceApply') {
    const mode = ctx.sliceApplyMode || 'group';
    return [
      { label: 'SLICE APPLY', active: true, visible: true },
      { label: 'SINGLE', active: mode === 'single', visible: true },
      { label: 'GROUP', active: mode === 'group', visible: true },
      { label: '', active: false, visible: false },
      { label: '', active: false, visible: false },
      { label: '', active: false, visible: false },
      { label: 'CANCEL', active: false, visible: true },
      { label: 'OK', active: true, visible: true, accentStyle: 'orange' },
    ];
  }

  if (screenMode === 'notes') {
    return [
      { label: 'NOTES', active: true, visible: true },
      { label: fixedVelocity ? 'FIXED VEL' : 'PADS ON', active: fixedVelocity, visible: true },
      { label: 'OCTAVE-', active: false, visible: true },
      { label: 'OCTAVE+', active: false, visible: true },
      { label: 'BACK', active: false, visible: true },
      { label: '', active: false, visible: false },
      { label: '<<', active: false, visible: true },
      { label: '>>', active: false, visible: true },
    ];
  }

  if (screenMode === 'power') {
    return [
      { label: 'POWER', active: true, visible: true },
      { label: '', active: false, visible: false },
      { label: '', active: false, visible: false },
      { label: '', active: false, visible: false },
      { label: 'CANCEL', active: false, visible: true },
      { label: 'RESTART', active: false, visible: true },
      { label: 'RECOVERY', active: false, visible: true },
      { label: 'SHUT DOWN', active: true, visible: true, accentStyle: 'orange' },
    ];
  }

  if (screenMode === 'storage') {
    return [
      { label: 'STORAGE', active: true, visible: true },
      { label: '', active: false, visible: false },
      { label: '', active: false, visible: false },
      { label: '', active: false, visible: false },
      { label: 'CANCEL', active: false, visible: true },
      { label: 'FORMAT', active: false, visible: true },
      { label: 'EJECT', active: false, visible: true },
      { label: 'USB MODE', active: true, visible: true, accentStyle: 'orange' },
    ];
  }

  if (screenMode === 'usbStorage') {
    return [
      { label: 'STORAGE MODE', active: true, visible: true },
      { label: '', active: false, visible: false },
      { label: '', active: false, visible: false },
      { label: '', active: false, visible: false },
      { label: '', active: false, visible: false },
      { label: '', active: false, visible: false },
      { label: '', active: false, visible: false },
      { label: 'DISCONNECT', active: true, visible: true, accentStyle: 'orange' },
    ];
  }

  if (screenMode === 'factoryReset') {
    return [
      { label: 'FACTORY RESET', active: true, visible: true },
      { label: '', active: false, visible: false },
      { label: '', active: false, visible: false },
      { label: '', active: false, visible: false },
      { label: '', active: false, visible: false },
      { label: '', active: false, visible: false },
      { label: 'CANCEL', active: false, visible: true },
      { label: 'RESET', active: true, visible: true, accentStyle: 'orange' },
    ];
  }

  if (screenMode === 'login') {
    return [
      { label: 'LOGIN', active: true, visible: true },
      { label: '', active: false, visible: false },
      { label: '', active: false, visible: false },
      { label: '', active: false, visible: false },
      { label: 'ENTER ID', active: false, visible: true },
      { label: 'CANCEL', active: false, visible: true },
      { label: 'REFRESH', active: false, visible: true },
      { label: 'OK', active: true, visible: true, accentStyle: 'green' },
    ];
  }

  if (screenMode === 'welcome') {
    const wp = ctx.welcomeSubPage || 'splash';
    if (wp === 'wifi') {
      return [
        { label: 'WIFI SETUP', active: true, visible: true },
        { label: '', active: false, visible: false },
        { label: '', active: false, visible: false },
        { label: 'BACK', active: false, visible: true },
        { label: 'REFRESH', active: false, visible: true },
        { label: 'SKIP', active: false, visible: true },
        { label: 'CONNECT', active: true, visible: true, accentStyle: 'green' },
        { label: 'NEXT', active: false, visible: true },
      ];
    }
    if (wp === 'update') {
      return [
        { label: 'UPDATE', active: true, visible: true },
        { label: '', active: false, visible: false },
        { label: '', active: false, visible: false },
        { label: 'BACK', active: false, visible: true },
        { label: '', active: false, visible: false },
        { label: '', active: false, visible: false },
        { label: '', active: false, visible: false },
        { label: 'OK', active: true, visible: true, accentStyle: 'orange' },
      ];
    }
    return [
      { label: 'WELCOME', active: true, visible: true },
      { label: '', active: false, visible: false },
      { label: '', active: false, visible: false },
      { label: 'CLOSE', active: false, visible: true },
      { label: '', active: false, visible: false },
      { label: '', active: false, visible: false },
      { label: '', active: false, visible: false },
      { label: 'NEXT', active: true, visible: true, accentStyle: 'orange' },
    ];
  }

  // ControlPageStudio.lua SHIFT-layer Plug-in Soft Buttons
  if (screenMode === 'control' && ctx.shiftActive && modulesVisible) {
    return [
      { label: '', active: false, visible: false },
      { label: 'EDIT', active: true, visible: true },
      { label: 'INSERT', active: false, visible: true },
      { label: '', active: false, visible: false },
      { label: '<<', active: false, visible: true, isArrowPrev: true },
      { label: '>>', active: false, visible: true, isArrowNext: true },
      { label: ctx.pluginBypassed ? 'BYPASSED' : 'BYPASS', active: Boolean(ctx.pluginBypassed), visible: true, accentStyle: ctx.pluginBypassed ? 'orange' : undefined },
      { label: 'REMOVE', active: false, visible: true },
    ];
  }

  // Default: 'control' (ControlPageStudio.lua exact ScreenButtonText)
  return [
    { label: 'MASTER', active: controlScope === 'master', visible: true },
    { label: 'GROUP', active: controlScope === 'group', visible: true },
    { label: 'SOUND', active: controlScope === 'sound', visible: true },
    { label: '', active: false, visible: false },
    { label: '<<', active: false, visible: true, isArrowPrev: true },
    {
      label:
        controlScope === 'master'
          ? 'MAIN'
          : controlScope === 'group'
          ? `GROUP ${ctx.activeGroup}`
          : activePad.label.toUpperCase(),
      active: false,
      visible: true,
    },
    { label: '>>', active: false, visible: true, isArrowNext: true },
    { label: 'BROWSE', active: false, visible: true },
  ];
}

export function getScreenParameterSlots(
  ctx: HardwareUiContext,
  actions: HardwareUiActions
): ScreenParamLayout {
  const { invention, screenMode, encoderBank, activeGroup, selectedPadId } = ctx;
  const { dspParams, dspPlugin, encoders, pads } = invention;
  const activePad = pads[selectedPadId] || pads[0];
  const activeGrpBank = invention.groupBanks?.[activeGroup];
  const accent = invention.displayConfig.accentColor || '#FF5A1F';

  const rightBankEncoders = getRightBankEncoders(invention, encoderBank);
  const bankLabel =
    encoderBank === 'dsp'
      ? 'Attack'
      : encoderBank === 'fx'
      ? 'Spur FX'
      : encoderBank === 'timing'
      ? 'Timing'
      : 'Output';
  const bankPageLabel =
    encoderBank === 'dsp'
      ? '1/4'
      : encoderBank === 'fx'
      ? '2/4'
      : encoderBank === 'timing'
      ? '3/4'
      : '4/4';

  const rightBankSlots = rightBankEncoders.map((enc, idx) =>
    encoderToSlot(
      enc,
      dspParams,
      actions.onUpdateDspParam,
      idx === 0 ? bankLabel : undefined,
      accent
    )
  );

  // 1. PAD MODE (PadModePageMK3.lua 1:1)
  if (screenMode === 'padmode') {
    if (ctx.padParamPage === 1) {
      const grpColorIdx = Math.max(
        0,
        NI_LED_PALETTE.findIndex(
          (c) => c.hex.toUpperCase() === (activeGrpBank?.color || '#EF4444').toUpperCase()
        )
      );
      const padColorIdx = Math.max(
        0,
        NI_LED_PALETTE.findIndex(
          (c) => c.hex.toUpperCase() === (activePad.color || '#FF5A1F').toUpperCase()
        )
      );
      const leftSlots: HardwareParamSlot[] = [
        {
          id: 'pm-grp-color',
          section: 'Colors',
          label: 'GROUP',
          valueText: NI_LED_PALETTE[grpColorIdx]?.name || 'Red',
          value: grpColorIdx,
          min: 0,
          max: NI_LED_PALETTE.length - 1,
          defaultValue: 0,
          unit: '',
          isDiscrete: true,
          onChange: (v) => {
            const idx = Math.max(0, Math.min(NI_LED_PALETTE.length - 1, Math.round(v)));
            actions.onUpdateGroupColor(activeGroup, NI_LED_PALETTE[idx].hex);
          },
        },
        {
          id: 'pm-pad-color',
          section: '',
          label: 'SOUND',
          valueText: NI_LED_PALETTE[padColorIdx]?.name || 'Orange',
          value: padColorIdx,
          min: 0,
          max: NI_LED_PALETTE.length - 1,
          defaultValue: 1,
          unit: '',
          isDiscrete: true,
          onChange: (v) => {
            const idx = Math.max(0, Math.min(NI_LED_PALETTE.length - 1, Math.round(v)));
            actions.onUpdatePad(activePad.id, { color: NI_LED_PALETTE[idx].hex });
          },
        },
        {
          id: 'pm-fixed-vel',
          section: 'Fixed Velocity',
          label: 'VELOCITY',
          valueText: ctx.fixedVelocity ? '127' : 'Off',
          value: ctx.fixedVelocity ? 1 : 0,
          min: 0,
          max: 1,
          defaultValue: 0,
          unit: '',
          isDiscrete: true,
          onChange: (v) => {
            const wantFixed = Math.round(v) >= 1;
            if (wantFixed !== ctx.fixedVelocity) actions.onToggleFixedVelocity();
          },
        },
        {
          id: 'pm-sound-level',
          section: 'Level',
          label: 'VOLUME',
          valueText: `${Math.round(activePad.gain * 100)} %`,
          value: Math.round(activePad.gain * 100),
          min: 0,
          max: 100,
          defaultValue: 85,
          unit: '%',
          color: accent,
          onChange: (v) => actions.onUpdatePad(activePad.id, { gain: Math.max(0, Math.min(1, v / 100)) }),
        },
      ];
      return {
        leftSectionLabel: 'Colors',
        leftPageLabel: '2/2',
        rightSectionLabel: bankLabel,
        rightPageLabel: bankPageLabel,
        slots: [...leftSlots, ...rightBankSlots],
      };
    }

    // Page 1/2: Choke & Link (exact NI order)
    const chokeGrp = activePad.chokeGroup ?? 0;
    const chokeModeIdx = activePad.chokeMode === 'sel' ? 1 : 0;
    const linkGrp = activePad.linkGroup ?? 0;
    const linkModeIdx = activePad.linkMode === 'recv' ? 1 : 0;
    const leftSlots: HardwareParamSlot[] = [
      {
        id: 'pm-choke-grp',
        section: 'Choke',
        label: 'GROUP',
        valueText: chokeGrp === 0 ? 'None' : String(chokeGrp),
        value: chokeGrp,
        min: 0,
        max: 8,
        defaultValue: 0,
        unit: '',
        isDiscrete: true,
        onChange: (v) =>
          actions.onUpdatePad(activePad.id, {
            chokeGroup: Math.max(0, Math.min(8, Math.round(v))),
          }),
      },
      {
        id: 'pm-choke-mode',
        section: '',
        label: 'MODE',
        valueText: chokeModeIdx === 1 ? 'Sel' : 'All',
        value: chokeModeIdx,
        min: 0,
        max: 1,
        defaultValue: 0,
        unit: '',
        isDiscrete: true,
        onChange: (v) =>
          actions.onUpdatePad(activePad.id, {
            chokeMode: Math.round(v) >= 1 ? 'sel' : 'all',
          }),
      },
      {
        id: 'pm-link-grp',
        section: 'Link',
        label: 'GROUP',
        valueText: linkGrp === 0 ? 'None' : String(linkGrp),
        value: linkGrp,
        min: 0,
        max: 8,
        defaultValue: 0,
        unit: '',
        isDiscrete: true,
        onChange: (v) =>
          actions.onUpdatePad(activePad.id, {
            linkGroup: Math.max(0, Math.min(8, Math.round(v))),
          }),
      },
      {
        id: 'pm-link-mode',
        section: '',
        label: 'MODE',
        valueText: linkModeIdx === 1 ? 'Recv' : 'Send',
        value: linkModeIdx,
        min: 0,
        max: 1,
        defaultValue: 0,
        unit: '',
        isDiscrete: true,
        onChange: (v) =>
          actions.onUpdatePad(activePad.id, {
            linkMode: Math.round(v) >= 1 ? 'recv' : 'send',
          }),
      },
    ];
    return {
      leftSectionLabel: 'Choke',
      leftPageLabel: '1/2',
      rightSectionLabel: bankLabel,
      rightPageLabel: bankPageLabel,
      slots: [...leftSlots, ...rightBankSlots],
    };
  }

  // 2. KEYBOARD MODE (KeyboardModePageMK3.lua 1:1)
  if (screenMode === 'keyboard') {
    const scaleIdx = Math.max(0, SCALE_LIST.indexOf(ctx.scaleMode));
    const leftSlots: HardwareParamSlot[] = [
      {
        id: 'kb-scale-bank',
        section: 'Scale',
        label: 'BANK',
        valueText: 'Main',
        value: 0,
        min: 0,
        max: 0,
        defaultValue: 0,
        unit: '',
        isDiscrete: true,
        onChange: () => undefined,
      },
      {
        id: 'kb-scale-type',
        section: '',
        label: 'TYPE',
        valueText: SCALE_DEFINITIONS[ctx.scaleMode].label,
        value: scaleIdx,
        min: 0,
        max: SCALE_LIST.length - 1,
        defaultValue: 0,
        unit: '',
        isDiscrete: true,
        onChange: (v) => {
          const idx = Math.max(0, Math.min(SCALE_LIST.length - 1, Math.round(v)));
          actions.onSelectScaleMode(SCALE_LIST[idx]);
        },
      },
      {
        id: 'kb-fixed-vel',
        section: 'Velocity',
        label: 'FIXED VEL',
        valueText: ctx.fixedVelocity ? '127' : 'Off',
        value: ctx.fixedVelocity ? 1 : 0,
        min: 0,
        max: 1,
        defaultValue: 0,
        unit: '',
        isDiscrete: true,
        onChange: (v) => {
          const wantFixed = Math.round(v) >= 1;
          if (wantFixed !== ctx.fixedVelocity) actions.onToggleFixedVelocity();
        },
      },
      {
        id: 'kb-root-note',
        section: 'Root',
        label: 'ROOT NOTE',
        valueText: formatMidiNoteName(48 + ctx.baseKeyOffset),
        value: ctx.baseKeyOffset,
        min: -24,
        max: 24,
        defaultValue: 0,
        unit: '',
        isDiscrete: true,
        onChange: (v) => actions.onSetBaseKeyOffset(Math.max(-24, Math.min(24, Math.round(v)))),
      },
    ];
    return {
      leftSectionLabel: 'Scale',
      leftPageLabel: '1/2',
      rightSectionLabel: bankLabel,
      rightPageLabel: bankPageLabel,
      slots: [...leftSlots, ...rightBankSlots],
    };
  }

  // 3. CHORDS MODE (ChordsModePageMK3.lua 1:1)
  if (screenMode === 'chords') {
    const scaleIdx = Math.max(0, SCALE_LIST.indexOf(ctx.scaleMode));
    const chordIdx = Math.max(0, CHORD_LIST.indexOf(ctx.chordType));
    const modeIdx = ctx.chordPlayMode === 'chdset' ? 1 : 0;
    const leftSlots: HardwareParamSlot[] = [
      {
        id: 'ch-scale',
        section: 'Scale',
        label: 'TYPE',
        valueText: SCALE_DEFINITIONS[ctx.scaleMode].label,
        value: scaleIdx,
        min: 0,
        max: SCALE_LIST.length - 1,
        defaultValue: 0,
        unit: '',
        isDiscrete: true,
        onChange: (v) => {
          const idx = Math.max(0, Math.min(SCALE_LIST.length - 1, Math.round(v)));
          actions.onSelectScaleMode(SCALE_LIST[idx]);
        },
      },
      {
        id: 'ch-root',
        section: '',
        label: 'ROOT NOTE',
        valueText: formatMidiNoteName(48 + ctx.baseKeyOffset),
        value: ctx.baseKeyOffset,
        min: -24,
        max: 24,
        defaultValue: 0,
        unit: '',
        isDiscrete: true,
        onChange: (v) => actions.onSetBaseKeyOffset(Math.max(-24, Math.min(24, Math.round(v)))),
      },
      {
        id: 'ch-mode',
        section: 'Chord',
        label: 'MODE',
        valueText: modeIdx === 1 ? 'Chd Set' : 'Harm',
        value: modeIdx,
        min: 0,
        max: 1,
        defaultValue: 0,
        unit: '',
        isDiscrete: true,
        onChange: (v) => actions.onSelectChordPlayMode(Math.round(v) >= 1 ? 'chdset' : 'harm'),
      },
      {
        id: 'ch-type',
        section: '',
        label: 'TYPE',
        valueText: CHORD_DEFINITIONS[ctx.chordType].label,
        value: chordIdx,
        min: 0,
        max: CHORD_LIST.length - 1,
        defaultValue: 1,
        unit: '',
        isDiscrete: true,
        onChange: (v) => {
          const idx = Math.max(0, Math.min(CHORD_LIST.length - 1, Math.round(v)));
          actions.onSelectChordType(CHORD_LIST[idx]);
        },
      },
    ];

    const rightSlots: HardwareParamSlot[] = [
      {
        id: 'ch-pos',
        section: 'Voicing',
        label: 'POSITION',
        valueText:
          ctx.chordPosition === 0
            ? 'Root'
            : `${ctx.chordPosition > 0 ? '+' : ''}${ctx.chordPosition} Inv`,
        value: ctx.chordPosition,
        min: -2,
        max: 2,
        defaultValue: 0,
        unit: '',
        isDiscrete: true,
        onChange: (v) => actions.onSetChordPosition(Math.max(-2, Math.min(2, Math.round(v)))),
      },
      encoderToSlot(rightBankEncoders[0], dspParams, actions.onUpdateDspParam, 'Sound', accent),
      encoderToSlot(rightBankEncoders[1], dspParams, actions.onUpdateDspParam, undefined, accent),
      {
        id: 'ch-level',
        section: '',
        label: 'LEVEL',
        valueText: `${Math.round(activePad.gain * 100)} %`,
        value: Math.round(activePad.gain * 100),
        min: 0,
        max: 100,
        defaultValue: 85,
        unit: '%',
        color: accent,
        onChange: (v) =>
          actions.onUpdatePad(activePad.id, { gain: Math.max(0, Math.min(1, v / 100)) }),
      },
    ];
    return {
      leftSectionLabel: 'Scale',
      leftPageLabel: '1/2',
      rightSectionLabel: 'Voicing',
      rightPageLabel: '1/2',
      slots: [...leftSlots, ...rightSlots],
    };
  }

  // 4. STEP MODE (StepPageMK3.lua + EventsPageBase.lua)
  if (screenMode === 'step') {
    const subdivIdx = Math.max(0, SUBDIV_LIST.indexOf(ctx.stepGridSubdiv));
    const leftSlots: HardwareParamSlot[] = [
      {
        id: 'st-grid',
        section: 'Step',
        label: 'GRID',
        valueText: ctx.stepGridSubdiv,
        value: subdivIdx,
        min: 0,
        max: SUBDIV_LIST.length - 1,
        defaultValue: 0,
        unit: '',
        isDiscrete: true,
        onChange: (v) => {
          const idx = Math.max(0, Math.min(SUBDIV_LIST.length - 1, Math.round(v)));
          actions.onSetStepGridSubdiv(SUBDIV_LIST[idx]);
        },
      },
      {
        id: 'st-vel',
        section: '',
        label: 'VELOCITY',
        valueText: ctx.fixedVelocity ? '127 (Fixed)' : '112',
        value: ctx.fixedVelocity ? 1 : 0,
        min: 0,
        max: 1,
        defaultValue: 0,
        unit: '',
        isDiscrete: true,
        onChange: (v) => {
          const wantFixed = Math.round(v) >= 1;
          if (wantFixed !== ctx.fixedVelocity) actions.onToggleFixedVelocity();
        },
      },
      {
        id: 'st-swing',
        section: 'Groove',
        label: 'SWING',
        valueText: `${dspParams.swing.toFixed(1)} %`,
        value: dspParams.swing,
        min: 0,
        max: 65,
        defaultValue: 0,
        unit: '%',
        color: accent,
        onChange: (v) => actions.onUpdateDspParam('swing', Math.max(0, Math.min(65, v))),
      },
      {
        id: 'st-tempo',
        section: '',
        label: 'TEMPO',
        valueText: `${invention.bpm.toFixed(1)} BPM`,
        value: invention.bpm,
        min: 60,
        max: 190,
        defaultValue: 120,
        unit: 'BPM',
        color: accent,
        onChange: (v) => actions.onUpdateBpm(Math.max(60, Math.min(190, Number(v.toFixed(1))))),
      },
    ];

    const tuneVal = activePad.tuneSemis ?? 0;
    const rightSlots: HardwareParamSlot[] = [
      {
        id: 'st-sound',
        section: 'Track',
        label: 'SOUND',
        valueText: `S${activePad.id + 1} ${activePad.label}`,
        value: activePad.id,
        min: 0,
        max: 15,
        defaultValue: 0,
        unit: '',
        isDiscrete: true,
        onChange: (v) => actions.onSelectPad(Math.max(0, Math.min(15, Math.round(v)))),
      },
      {
        id: 'st-tune',
        section: '',
        label: 'TUNE',
        valueText: `${tuneVal >= 0 ? '+' : ''}${tuneVal.toFixed(1)} st`,
        value: tuneVal,
        min: -24,
        max: 24,
        defaultValue: 0,
        unit: 'st',
        color: accent,
        onChange: (v) =>
          actions.onUpdatePad(activePad.id, {
            tuneSemis: Number(Math.max(-24, Math.min(24, v)).toFixed(1)),
          }),
      },
      encoderToSlot(rightBankEncoders[0], dspParams, actions.onUpdateDspParam, 'Filter', accent),
      {
        id: 'st-level',
        section: '',
        label: 'LEVEL',
        valueText: `${Math.round(activePad.gain * 100)} %`,
        value: Math.round(activePad.gain * 100),
        min: 0,
        max: 100,
        defaultValue: 85,
        unit: '%',
        color: accent,
        onChange: (v) =>
          actions.onUpdatePad(activePad.id, { gain: Math.max(0, Math.min(1, v / 100)) }),
      },
    ];
    return {
      leftSectionLabel: 'Step',
      leftPageLabel: '1/1',
      rightSectionLabel: 'Track',
      rightPageLabel: '1/1',
      slots: [...leftSlots, ...rightSlots],
    };
  }

  // 5. REPEAT / ARP MODE (RepeatPageMK3.lua)
  if (screenMode === 'repeat') {
    const rateIdx = Math.max(0, NOTE_REPEAT_RATES.indexOf(ctx.noteRepeatRate));
    const leftSlots: HardwareParamSlot[] = [
      {
        id: 'rp-mode',
        section: 'Repeat',
        label: 'MODE',
        valueText: ctx.arpEnabled ? 'Arp' : 'Repeat',
        value: ctx.arpEnabled ? 1 : 0,
        min: 0,
        max: 1,
        defaultValue: 0,
        unit: '',
        isDiscrete: true,
        onChange: (v) => {
          const wantArp = Math.round(v) >= 1;
          if (wantArp !== ctx.arpEnabled) actions.onToggleArp();
        },
      },
      {
        id: 'rp-rate',
        section: '',
        label: 'RATE',
        valueText: ctx.noteRepeatRate,
        value: rateIdx,
        min: 0,
        max: NOTE_REPEAT_RATES.length - 1,
        defaultValue: 2,
        unit: '',
        isDiscrete: true,
        onChange: (v) => {
          const idx = Math.max(0, Math.min(NOTE_REPEAT_RATES.length - 1, Math.round(v)));
          actions.onSelectNoteRepeatRate(NOTE_REPEAT_RATES[idx]);
        },
      },
      {
        id: 'rp-gate',
        section: 'Arp',
        label: 'GATE',
        valueText: `${Math.round(ctx.arpGate)} %`,
        value: ctx.arpGate,
        min: 10,
        max: 100,
        defaultValue: 75,
        unit: '%',
        color: accent,
        onChange: (v) => actions.onSetArpGate(Math.max(10, Math.min(100, Math.round(v)))),
      },
      {
        id: 'rp-oct',
        section: '',
        label: 'OCTAVES',
        valueText: String(ctx.arpOctaves),
        value: ctx.arpOctaves,
        min: 1,
        max: 4,
        defaultValue: 1,
        unit: '',
        isDiscrete: true,
        onChange: (v) => actions.onSetArpOctaves(Math.max(1, Math.min(4, Math.round(v)))),
      },
    ];
    return {
      leftSectionLabel: 'Repeat',
      leftPageLabel: '1/1',
      rightSectionLabel: bankLabel,
      rightPageLabel: bankPageLabel,
      slots: [...leftSlots, ...rightBankSlots],
    };
  }

  // 6. SAMPLING MODE (SamplingPageBase.lua + real AudioBuffer sampler)
  if (screenMode === 'sampling') {
    const tuneVal = activePad.tuneSemis ?? 0;
    const totalFrames = Math.max(1000, ctx.sampleLengthSamples ?? 176400);
    const loopOn = Boolean(ctx.sampleLoopEnabled);
    const loopStartPct = ctx.sampleLoopStartPct ?? ctx.sampleStartPct;
    const loopEndPct = ctx.sampleLoopEndPct ?? ctx.sampleEndPct;
    const oneShot = ctx.sampleOneShot ?? !loopOn;
    const zoom = Math.max(1, Math.min(16, ctx.sampleZoom ?? 1));
    const scrollPct = Math.max(0, Math.min(100, ctx.sampleScrollPct ?? 0));
    const editPage = (ctx.sampleEditPage ?? 0) % 2;

    if (ctx.samplingTab === 'slice') {
      const sliceMode: SliceMode = ctx.sliceMode ?? 'manual';
      const modes: SliceMode[] = ['detect', 'split', 'grid', 'manual'];
      const modeLabels: Record<SliceMode, string> = {
        detect: 'Detect',
        split: 'Split',
        grid: 'Grid',
        manual: 'Manual',
      };
      const slices = ctx.slices && ctx.slices.length > 0 ? ctx.slices : [{ id: 1, start: 0, end: 1 }];
      const focusIdx = Math.max(0, Math.min(slices.length - 1, ctx.focusSliceIdx ?? 0));
      const focusSlice = slices[focusIdx];
      const splitCounts = [4, 8, 16, 32];
      const splitIdx = Math.max(0, splitCounts.indexOf(ctx.sliceSplitCount ?? 16));
      const gridDivs: ('1/4' | '1/8' | '1/16' | '1/32')[] = ['1/4', '1/8', '1/16', '1/32'];
      const gridIdx = Math.max(0, gridDivs.indexOf(ctx.sliceGridDiv ?? '1/8'));
      const sliceStartPct = focusSlice.start * 100;
      const sliceEndPct = focusSlice.end * 100;

      const knob2: HardwareParamSlot =
        sliceMode === 'detect'
          ? {
              id: 'sl-sens',
              section: '',
              label: 'SENS',
              valueText: `${Math.round(ctx.sliceSensitivity)} %`,
              value: ctx.sliceSensitivity,
              min: 5,
              max: 100,
              defaultValue: 55,
              unit: '%',
              color: accent,
              onChange: (v) => actions.onSetSliceSensitivity(Math.max(5, Math.min(100, Math.round(v)))),
            }
          : sliceMode === 'split'
          ? {
              id: 'sl-split',
              section: '',
              label: 'SLICES',
              valueText: String(splitCounts[splitIdx]),
              value: splitIdx,
              min: 0,
              max: splitCounts.length - 1,
              defaultValue: 2,
              unit: '',
              isDiscrete: true,
              color: accent,
              onChange: (v) => {
                const i = Math.max(0, Math.min(splitCounts.length - 1, Math.round(v)));
                actions.onSetSliceSplitCount?.(splitCounts[i]);
              },
            }
          : sliceMode === 'grid'
          ? {
              id: 'sl-grid',
              section: '',
              label: 'GRID',
              valueText: gridDivs[gridIdx],
              value: gridIdx,
              min: 0,
              max: gridDivs.length - 1,
              defaultValue: 1,
              unit: '',
              isDiscrete: true,
              color: accent,
              onChange: (v) => {
                const i = Math.max(0, Math.min(gridDivs.length - 1, Math.round(v)));
                actions.onSetSliceGridDiv?.(gridDivs[i]);
              },
            }
          : {
              id: 'sl-snap',
              section: '',
              label: 'SNAP',
              valueText: ctx.sliceSnapZeroX ? 'ZeroX' : 'Off',
              value: ctx.sliceSnapZeroX ? 1 : 0,
              min: 0,
              max: 1,
              defaultValue: 1,
              unit: '',
              isDiscrete: true,
              color: accent,
              onChange: (v) => {
                if ((Math.round(v) === 1) !== Boolean(ctx.sliceSnapZeroX)) {
                  actions.onToggleSliceSnapZeroX?.();
                }
              },
            };

      const leftSlots: HardwareParamSlot[] = [
        {
          id: 'sl-mode',
          section: 'Slicer',
          label: 'MODE',
          valueText: modeLabels[sliceMode],
          value: modes.indexOf(sliceMode),
          min: 0,
          max: modes.length - 1,
          defaultValue: 3,
          unit: '',
          isDiscrete: true,
          color: accent,
          onChange: (v) => {
            const next = modes[Math.max(0, Math.min(modes.length - 1, Math.round(v)))];
            actions.onSetSliceMode?.(next);
          },
        },
        knob2,
        {
          id: 'sl-idx',
          section: 'Focus',
          label: 'SLICE',
          valueText: `${focusIdx + 1}/${slices.length}`,
          value: focusIdx,
          min: 0,
          max: Math.max(0, slices.length - 1),
          defaultValue: 0,
          unit: '',
          isDiscrete: true,
          color: accent,
          onChange: (v) => actions.onSelectFocusSlice?.(Math.max(0, Math.min(slices.length - 1, Math.round(v)))),
        },
        {
          id: 'sl-aud',
          section: '',
          label: 'PREVIEW',
          valueText: ctx.slicePreviewPlaying ? 'STOP' : 'PLAY',
          value: ctx.slicePreviewPlaying ? 1 : 0,
          min: 0,
          max: 1,
          defaultValue: 0,
          unit: '',
          isDiscrete: true,
          color: accent,
          onChange: (v) => {
            if ((Math.round(v) === 1) !== Boolean(ctx.slicePreviewPlaying)) {
              actions.onToggleSlicePreview?.();
            }
          },
        },
      ];

      const rightSlots: HardwareParamSlot[] = [
        {
          id: 'sl-start',
          section: 'Slice Range',
          label: 'START',
          valueText: String(Math.round((sliceStartPct / 100) * totalFrames)),
          value: sliceStartPct,
          min: 0,
          max: Math.max(0, sliceEndPct - 0.5),
          defaultValue: 0,
          unit: '',
          color: accent,
          onChange: (v) => {
            const nextS = Math.max(0, Math.min(focusSlice.end - 0.005, v / 100));
            actions.onUpdateFocusSliceBounds?.(nextS, focusSlice.end);
          },
        },
        {
          id: 'sl-end',
          section: '',
          label: 'END',
          valueText: String(Math.round((sliceEndPct / 100) * totalFrames)),
          value: sliceEndPct,
          min: Math.min(100, sliceStartPct + 0.5),
          max: 100,
          defaultValue: 100,
          unit: '',
          color: accent,
          onChange: (v) => {
            const nextE = Math.max(focusSlice.start + 0.005, Math.min(1, v / 100));
            actions.onUpdateFocusSliceBounds?.(focusSlice.start, nextE);
          },
        },
        {
          id: 'sl-zoom',
          section: 'View',
          label: 'ZOOM',
          valueText: `${zoom.toFixed(zoom < 10 ? 1 : 0)}x`,
          value: zoom,
          min: 1,
          max: 16,
          defaultValue: 1,
          unit: 'x',
          color: accent,
          onChange: (v) => actions.onSetSampleZoom?.(Math.max(1, Math.min(16, Number(v.toFixed(1))))),
        },
        {
          id: 'sl-scroll',
          section: '',
          label: 'SCROLL',
          valueText: `${Math.round(scrollPct)} %`,
          value: scrollPct,
          min: 0,
          max: 100,
          defaultValue: 0,
          unit: '%',
          color: accent,
          onChange: (v) => actions.onSetSampleScrollPct?.(Math.max(0, Math.min(100, v))),
        },
      ];

      return {
        leftSectionLabel: 'Slicer',
        leftPageLabel: `1/1`,
        rightSectionLabel: 'Slice Range',
        rightPageLabel: `ZOOM ${zoom.toFixed(0)}x`,
        slots: [...leftSlots, ...rightSlots],
      };
    }

    // EDIT / RECORD / ZONE tabs
    if (editPage === 1 && ctx.samplingTab === 'edit') {
      const leftSlots: HardwareParamSlot[] = [
        {
          id: 'sp-gain',
          section: 'Amplitude',
          label: 'LEVEL',
          valueText: `${Math.round(activePad.gain * 100)} %`,
          value: Math.round(activePad.gain * 100),
          min: 0,
          max: 100,
          defaultValue: 85,
          unit: '%',
          color: accent,
          onChange: (v) => actions.onUpdatePad(activePad.id, { gain: Math.max(0, Math.min(1, v / 100)) }),
        },
        {
          id: 'sp-pan',
          section: '',
          label: 'PAN',
          valueText: `${Math.round((activePad.pan ?? 0) * 100)} %`,
          value: Math.round((activePad.pan ?? 0) * 100),
          min: -100,
          max: 100,
          defaultValue: 0,
          unit: '%',
          color: accent,
          onChange: (v) => actions.onUpdatePad(activePad.id, { pan: Math.max(-1, Math.min(1, v / 100)) }),
        },
        {
          id: 'sp-oneshot',
          section: 'Voice',
          label: 'MODE',
          valueText: oneShot ? 'One-Shot' : 'Loop',
          value: oneShot ? 0 : 1,
          min: 0,
          max: 1,
          defaultValue: 0,
          unit: '',
          isDiscrete: true,
          color: accent,
          onChange: (v) => {
            if ((Math.round(v) === 0) !== oneShot) actions.onToggleSampleOneShot?.();
          },
        },
        {
          id: 'sp-choke',
          section: '',
          label: 'CHOKE',
          valueText: (activePad.chokeGroup ?? 0) === 0 ? 'Off' : `Grp ${activePad.chokeGroup}`,
          value: activePad.chokeGroup ?? 0,
          min: 0,
          max: 8,
          defaultValue: 0,
          unit: '',
          isDiscrete: true,
          color: accent,
          onChange: (v) => actions.onUpdatePad(activePad.id, { chokeGroup: Math.max(0, Math.min(8, Math.round(v))) }),
        },
      ];
      return {
        leftSectionLabel: 'Voice',
        leftPageLabel: '2/2',
        rightSectionLabel: bankLabel,
        rightPageLabel: bankPageLabel,
        slots: [...leftSlots, ...rightBankSlots],
      };
    }

    const leftSlots: HardwareParamSlot[] = [
      {
        id: 'sp-start',
        section: 'Play Range',
        label: 'START',
        valueText: String(Math.round((ctx.sampleStartPct / 100) * totalFrames)),
        value: ctx.sampleStartPct,
        min: 0,
        max: Math.max(0, ctx.sampleEndPct - 1),
        defaultValue: 0,
        unit: '',
        color: accent,
        onChange: (v) => actions.onSetSampleStartPct(Math.max(0, Math.min(ctx.sampleEndPct - 1, Number(v.toFixed(1))))),
      },
      {
        id: 'sp-end',
        section: '',
        label: 'END',
        valueText: String(Math.round((ctx.sampleEndPct / 100) * totalFrames)),
        value: ctx.sampleEndPct,
        min: Math.min(100, ctx.sampleStartPct + 1),
        max: 100,
        defaultValue: 100,
        unit: '',
        color: accent,
        onChange: (v) => actions.onSetSampleEndPct(Math.max(ctx.sampleStartPct + 1, Math.min(100, Number(v.toFixed(1))))),
      },
      {
        id: 'sp-loop',
        section: 'Loop',
        label: 'LOOP',
        valueText: loopOn ? 'On' : 'Off',
        value: loopOn ? 1 : 0,
        min: 0,
        max: 1,
        defaultValue: 0,
        unit: '',
        isDiscrete: true,
        color: accent,
        onChange: (v) => {
          if ((Math.round(v) === 1) !== loopOn) actions.onToggleSampleLoop?.();
        },
      },
      {
        id: 'sp-lstart',
        section: '',
        label: 'LP START',
        valueText: String(Math.round((loopStartPct / 100) * totalFrames)),
        value: loopStartPct,
        min: 0,
        max: Math.max(0, loopEndPct - 1),
        defaultValue: 0,
        unit: '',
        color: accent,
        onChange: (v) => actions.onSetSampleLoopStartPct?.(Math.max(0, Math.min(loopEndPct - 1, Number(v.toFixed(1))))),
      },
    ];
    const rightSlots: HardwareParamSlot[] = [
      {
        id: 'sp-lend',
        section: 'Loop',
        label: 'LP END',
        valueText: String(Math.round((loopEndPct / 100) * totalFrames)),
        value: loopEndPct,
        min: Math.min(100, loopStartPct + 1),
        max: 100,
        defaultValue: 100,
        unit: '',
        color: accent,
        onChange: (v) => actions.onSetSampleLoopEndPct?.(Math.max(loopStartPct + 1, Math.min(100, Number(v.toFixed(1))))),
      },
      {
        id: 'sp-tune',
        section: 'Pitch',
        label: 'TUNE',
        valueText: `${tuneVal >= 0 ? '+' : ''}${tuneVal.toFixed(1)} st`,
        value: tuneVal,
        min: -24,
        max: 24,
        defaultValue: 0,
        unit: 'st',
        color: accent,
        onChange: (v) =>
          actions.onUpdatePad(activePad.id, {
            tuneSemis: Number(Math.max(-24, Math.min(24, v)).toFixed(1)),
          }),
      },
      {
        id: 'sp-zoom',
        section: 'View',
        label: 'ZOOM',
        valueText: `${zoom.toFixed(zoom < 10 ? 1 : 0)}x`,
        value: zoom,
        min: 1,
        max: 16,
        defaultValue: 1,
        unit: 'x',
        color: accent,
        onChange: (v) => actions.onSetSampleZoom?.(Math.max(1, Math.min(16, Number(v.toFixed(1))))),
      },
      {
        id: 'sp-scroll',
        section: '',
        label: 'SCROLL',
        valueText: `${Math.round(scrollPct)} %`,
        value: scrollPct,
        min: 0,
        max: 100,
        defaultValue: 0,
        unit: '%',
        color: accent,
        onChange: (v) => actions.onSetSampleScrollPct?.(Math.max(0, Math.min(100, v))),
      },
    ];
    return {
      leftSectionLabel: 'Play Range',
      leftPageLabel: ctx.samplingTab === 'edit' ? '1/2' : '1/1',
      rightSectionLabel: 'Loop / View',
      rightPageLabel: `ZOOM ${zoom.toFixed(0)}x`,
      slots: [...leftSlots, ...rightSlots],
    };
  }

  // 7. MIXER MODE (MixerPageColorDisplayBase.lua — Encoders 1..8 directly control the 8 visible channel strips!)
  if (screenMode === 'mixer') {
    const groupIds: GroupId[] = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];
    const isGroupView = ctx.controlScope !== 'sound';
    const isPan = ctx.mixerParamMode === 'pan';
    const soundOffset = selectedPadId >= 8 ? 8 : 0;

    const stripSlots: HardwareParamSlot[] = isGroupView
      ? groupIds.map((gid, i) => {
          const bank = invention.groupBanks?.[gid];
          const grpVolPct = Math.round((bank?.volume ?? 0.85) * 100);
          const grpPanVal = bank?.pan ?? 0;
          const gCol = bank?.color || accent;
          return {
            id: `mx-grp-${gid}`,
            section: i === 0 ? 'Groups A–D' : i === 4 ? 'Groups E–H' : undefined,
            label: isPan ? `${gid} PAN` : `${gid} VOL`,
            valueText: isPan ? formatPanValue(grpPanVal) : `${grpVolPct} %`,
            value: isPan ? grpPanVal * 100 : grpVolPct,
            min: isPan ? -100 : 0,
            max: 100,
            defaultValue: isPan ? 0 : 85,
            unit: isPan ? '' : '%',
            color: gCol,
            onChange: (v) => {
              if (isPan) {
                actions.onUpdateGroupPan(gid, Math.max(-1, Math.min(1, v / 100)));
              } else {
                actions.onUpdateGroupVolume(gid, Math.max(0, Math.min(1, v / 100)));
              }
            },
          };
        })
      : Array.from({ length: 8 }).map((_, i) => {
          const pIdx = soundOffset + i;
          const pad = pads[pIdx] || activePad;
          const padVolPct = Math.round(pad.gain * 100);
          const padPanVal = pad.pan ?? 0;
          return {
            id: `mx-snd-${pIdx}`,
            section:
              i === 0
                ? `Sounds ${soundOffset + 1}–${soundOffset + 4}`
                : i === 4
                ? `Sounds ${soundOffset + 5}–${soundOffset + 8}`
                : undefined,
            label: isPan ? `S${pIdx + 1} PAN` : `S${pIdx + 1} VOL`,
            valueText: isPan ? formatPanValue(padPanVal) : `${padVolPct} %`,
            value: isPan ? padPanVal * 100 : padVolPct,
            min: isPan ? -100 : 0,
            max: 100,
            defaultValue: isPan ? 0 : 85,
            unit: isPan ? '' : '%',
            color: pad.color || accent,
            onChange: (v) => {
              if (isPan) {
                actions.onUpdatePad(pIdx, { pan: Math.max(-1, Math.min(1, v / 100)) });
              } else {
                actions.onUpdatePad(pIdx, { gain: Math.max(0, Math.min(1, v / 100)) });
              }
            },
          };
        });

    return {
      leftSectionLabel: isGroupView ? `Groups A–D (${isPan ? 'Pan' : 'Level'})` : `Sounds ${soundOffset + 1}–${soundOffset + 4} (${isPan ? 'Pan' : 'Level'})`,
      rightSectionLabel: isGroupView ? `Groups E–H (${isPan ? 'Pan' : 'Level'})` : `Sounds ${soundOffset + 5}–${soundOffset + 8} (${isPan ? 'Pan' : 'Level'})`,
      rightPageLabel: isGroupView ? 'GRP' : soundOffset === 0 ? '1/2' : '2/2',
      slots: stripSlots,
    };
  }

  // 7B. SELECT MODE (SelectPageStudio.lua)
  if (screenMode === 'select') {
    const selCount = ctx.selectedPadIds?.length ?? 1;
    const tuneVal = activePad.tuneSemis ?? 0;
    const leftSlots: HardwareParamSlot[] = [
      {
        id: 'sel-focus',
        section: 'Select',
        label: 'SOUND',
        valueText: `S${activePad.id + 1}`,
        value: activePad.id,
        min: 0,
        max: 15,
        defaultValue: 0,
        unit: '',
        isDiscrete: true,
        onChange: (v) => actions.onSelectPad(Math.max(0, Math.min(15, Math.round(v)))),
      },
      {
        id: 'sel-count',
        section: '',
        label: 'SELECTED',
        valueText: `${selCount} / 16`,
        value: selCount,
        min: 0,
        max: 16,
        defaultValue: 1,
        unit: '',
        isDiscrete: true,
        onChange: () => undefined,
      },
      {
        id: 'sel-tune',
        section: 'Focused',
        label: 'TUNE',
        valueText: `${tuneVal >= 0 ? '+' : ''}${tuneVal.toFixed(1)} st`,
        value: tuneVal,
        min: -24,
        max: 24,
        defaultValue: 0,
        unit: 'st',
        color: accent,
        onChange: (v) =>
          actions.onUpdatePad(activePad.id, {
            tuneSemis: Number(Math.max(-24, Math.min(24, v)).toFixed(1)),
          }),
      },
      {
        id: 'sel-gain',
        section: '',
        label: 'LEVEL',
        valueText: `${Math.round(activePad.gain * 100)} %`,
        value: Math.round(activePad.gain * 100),
        min: 0,
        max: 100,
        defaultValue: 85,
        unit: '%',
        color: accent,
        onChange: (v) =>
          actions.onUpdatePad(activePad.id, { gain: Math.max(0, Math.min(1, v / 100)) }),
      },
    ];
    return {
      leftSectionLabel: 'Select',
      leftPageLabel: `${selCount}/16`,
      rightSectionLabel: bankLabel,
      rightPageLabel: bankPageLabel,
      slots: [...leftSlots, ...rightBankSlots],
    };
  }

  // 7C. MUTE / SOLO / DUPLICATE / PATTERN / VARIATION (exact NI Lua ScreenWithGridStudio specs)
  if (screenMode === 'mute' || screenMode === 'solo') {
    const isMute = screenMode === 'mute';
    const activeCount = pads.filter((p) => (isMute ? p.muted : p.solo)).length;
    const leftSlots: HardwareParamSlot[] = [
      {
        id: `${screenMode}-focus`,
        section: isMute ? 'Mute' : 'Solo',
        label: 'SOUND',
        valueText: `S${activePad.id + 1}`,
        value: activePad.id,
        min: 0,
        max: 15,
        defaultValue: 0,
        unit: '',
        isDiscrete: true,
        onChange: (v) => actions.onSelectPad(Math.max(0, Math.min(15, Math.round(v)))),
      },
      {
        id: `${screenMode}-count`,
        section: '',
        label: isMute ? 'MUTED' : 'SOLOED',
        valueText: `${activeCount} / 16`,
        value: activeCount,
        min: 0,
        max: 16,
        defaultValue: 0,
        unit: '',
        isDiscrete: true,
        onChange: () => undefined,
      },
      {
        id: `${screenMode}-choke`,
        section: 'Choke',
        label: 'GROUP',
        valueText: (activePad.chokeGroup ?? 0) === 0 ? 'None' : String(activePad.chokeGroup),
        value: activePad.chokeGroup ?? 0,
        min: 0,
        max: 8,
        defaultValue: 0,
        unit: '',
        isDiscrete: true,
        onChange: (v) =>
          actions.onUpdatePad(activePad.id, {
            chokeGroup: Math.max(0, Math.min(8, Math.round(v))),
          }),
      },
      {
        id: `${screenMode}-gain`,
        section: '',
        label: 'LEVEL',
        valueText: `${Math.round(activePad.gain * 100)} %`,
        value: Math.round(activePad.gain * 100),
        min: 0,
        max: 100,
        defaultValue: 85,
        unit: '%',
        color: accent,
        onChange: (v) =>
          actions.onUpdatePad(activePad.id, { gain: Math.max(0, Math.min(1, v / 100)) }),
      },
    ];
    return {
      leftSectionLabel: isMute ? 'Mute' : 'Solo',
      leftPageLabel: `${activeCount}/16`,
      rightSectionLabel: bankLabel,
      rightPageLabel: bankPageLabel,
      slots: [...leftSlots, ...rightBankSlots],
    };
  }

  if (screenMode === 'pattern') {
    const activeStepsCount = (invention.pattern.steps[selectedPadId] || []).filter((v) => v > 0).length;
    const leftSlots: HardwareParamSlot[] = [
      {
        id: 'pat-grid',
        section: 'Pattern',
        label: 'GRID',
        valueText: ctx.stepGridSubdiv,
        value: Math.max(0, SUBDIV_LIST.indexOf(ctx.stepGridSubdiv)),
        min: 0,
        max: SUBDIV_LIST.length - 1,
        defaultValue: 0,
        unit: '',
        isDiscrete: true,
        onChange: (v) => {
          const idx = Math.max(0, Math.min(SUBDIV_LIST.length - 1, Math.round(v)));
          actions.onSetStepGridSubdiv(SUBDIV_LIST[idx]);
        },
      },
      {
        id: 'pat-len',
        section: '',
        label: 'LENGTH',
        valueText: '1:0:0',
        value: 1,
        min: 1,
        max: 8,
        defaultValue: 1,
        unit: 'Bar',
        isDiscrete: true,
        onChange: () => undefined,
      },
      {
        id: 'pat-hits',
        section: 'Events',
        label: 'HITS',
        valueText: `${activeStepsCount} / 16`,
        value: activeStepsCount,
        min: 0,
        max: 16,
        defaultValue: 0,
        unit: '',
        isDiscrete: true,
        onChange: () => undefined,
      },
      {
        id: 'pat-swing',
        section: '',
        label: 'SWING',
        valueText: `${dspParams.swing.toFixed(1)} %`,
        value: dspParams.swing,
        min: 0,
        max: 65,
        defaultValue: 0,
        unit: '%',
        color: accent,
        onChange: (v) => actions.onUpdateDspParam('swing', Math.max(0, Math.min(65, v))),
      },
    ];
    return {
      leftSectionLabel: 'Pattern',
      leftPageLabel: '1/1',
      rightSectionLabel: bankLabel,
      rightPageLabel: bankPageLabel,
      slots: [...leftSlots, ...rightBankSlots],
    };
  }

  if (screenMode === 'duplicate') {
    const leftSlots: HardwareParamSlot[] = [
      {
        id: 'dup-src',
        section: 'Duplicate',
        label: 'SOURCE',
        valueText: `S${activePad.id + 1}`,
        value: activePad.id,
        min: 0,
        max: 15,
        defaultValue: 0,
        unit: '',
        isDiscrete: true,
        onChange: (v) => actions.onSelectPad(Math.max(0, Math.min(15, Math.round(v)))),
      },
      {
        id: 'dup-grp',
        section: '',
        label: 'GROUP',
        valueText: activeGroup,
        value: ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'].indexOf(activeGroup),
        min: 0,
        max: 7,
        defaultValue: 0,
        unit: '',
        isDiscrete: true,
        onChange: () => undefined,
      },
      {
        id: 'dup-gain',
        section: 'Content',
        label: 'LEVEL',
        valueText: `${Math.round(activePad.gain * 100)} %`,
        value: Math.round(activePad.gain * 100),
        min: 0,
        max: 100,
        defaultValue: 85,
        unit: '%',
        color: accent,
        onChange: (v) =>
          actions.onUpdatePad(activePad.id, { gain: Math.max(0, Math.min(1, v / 100)) }),
      },
      {
        id: 'dup-swing',
        section: '',
        label: 'SWING',
        valueText: `${dspParams.swing.toFixed(1)} %`,
        value: dspParams.swing,
        min: 0,
        max: 65,
        defaultValue: 0,
        unit: '%',
        color: accent,
        onChange: (v) => actions.onUpdateDspParam('swing', Math.max(0, Math.min(65, v))),
      },
    ];
    return {
      leftSectionLabel: 'Duplicate',
      leftPageLabel: '1/1',
      rightSectionLabel: bankLabel,
      rightPageLabel: bankPageLabel,
      slots: [...leftSlots, ...rightBankSlots],
    };
  }

  if (screenMode === 'variation') {
    const leftSlots: HardwareParamSlot[] = [
      {
        id: 'var-vel-min',
        section: 'Velocity Range',
        label: 'MIN VEL',
        valueText: '38',
        value: 38,
        min: 1,
        max: 127,
        defaultValue: 38,
        unit: '',
        color: accent,
        onChange: () => undefined,
      },
      {
        id: 'var-vel-max',
        section: '',
        label: 'MAX VEL',
        valueText: '122',
        value: 122,
        min: 1,
        max: 127,
        defaultValue: 122,
        unit: '',
        color: accent,
        onChange: () => undefined,
      },
      {
        id: 'var-time',
        section: 'Time Shift',
        label: 'SHIFT',
        valueText: `${dspParams.swing.toFixed(1)} %`,
        value: dspParams.swing,
        min: 0,
        max: 65,
        defaultValue: 0,
        unit: '%',
        color: accent,
        onChange: (v) => actions.onUpdateDspParam('swing', Math.max(0, Math.min(65, v))),
      },
      {
        id: 'var-grid',
        section: '',
        label: 'GRID',
        valueText: ctx.stepGridSubdiv,
        value: Math.max(0, SUBDIV_LIST.indexOf(ctx.stepGridSubdiv)),
        min: 0,
        max: SUBDIV_LIST.length - 1,
        defaultValue: 0,
        unit: '',
        isDiscrete: true,
        onChange: (v) => {
          const idx = Math.max(0, Math.min(SUBDIV_LIST.length - 1, Math.round(v)));
          actions.onSetStepGridSubdiv(SUBDIV_LIST[idx]);
        },
      },
    ];
    return {
      leftSectionLabel: 'Velocity Range',
      leftPageLabel: '1/1',
      rightSectionLabel: bankLabel,
      rightPageLabel: bankPageLabel,
      slots: [...leftSlots, ...rightBankSlots],
    };
  }

  if (screenMode === 'events') {
    const selMode = Boolean(ctx.eventsSelectMode);
    const activeCount = (invention.pattern.steps[selectedPadId] || []).filter((v) => v > 0).length;
    const leftSlots: HardwareParamSlot[] = selMode
      ? [
          {
            id: 'ev-start',
            section: 'Select',
            label: 'START',
            valueText: '1.1.1',
            value: 0,
            min: 0,
            max: 15,
            defaultValue: 0,
            unit: '',
            isDiscrete: true,
            onChange: () => undefined,
          },
          {
            id: 'ev-end',
            section: '',
            label: 'END',
            valueText: '1.4.4',
            value: 15,
            min: 0,
            max: 15,
            defaultValue: 15,
            unit: '',
            isDiscrete: true,
            onChange: () => undefined,
          },
          {
            id: 'ev-sound',
            section: '',
            label: 'SOUND',
            valueText: `S${activePad.id + 1}`,
            value: activePad.id,
            min: 0,
            max: 15,
            defaultValue: 0,
            unit: '',
            isDiscrete: true,
            onChange: (v) => actions.onSelectPad(Math.max(0, Math.min(15, Math.round(v)))),
          },
          {
            id: 'ev-count',
            section: '',
            label: 'EVENTS',
            valueText: `${activeCount}`,
            value: activeCount,
            min: 0,
            max: 16,
            defaultValue: 0,
            unit: '',
            isDiscrete: true,
            onChange: () => undefined,
          },
        ]
      : [
          {
            id: 'ev-pos',
            section: 'Edit',
            label: 'GRID',
            valueText: ctx.stepGridSubdiv,
            value: Math.max(0, SUBDIV_LIST.indexOf(ctx.stepGridSubdiv)),
            min: 0,
            max: SUBDIV_LIST.length - 1,
            defaultValue: 0,
            unit: '',
            isDiscrete: true,
            onChange: (v) => {
              const idx = Math.max(0, Math.min(SUBDIV_LIST.length - 1, Math.round(v)));
              actions.onSetStepGridSubdiv(SUBDIV_LIST[idx]);
            },
          },
          {
            id: 'ev-tune',
            section: '',
            label: 'PITCH',
            valueText: `${(activePad.tuneSemis ?? 0) >= 0 ? '+' : ''}${(activePad.tuneSemis ?? 0).toFixed(1)} st`,
            value: activePad.tuneSemis ?? 0,
            min: -24,
            max: 24,
            defaultValue: 0,
            unit: 'st',
            color: accent,
            onChange: (v) =>
              actions.onUpdatePad(activePad.id, {
                tuneSemis: Number(Math.max(-24, Math.min(24, v)).toFixed(1)),
              }),
          },
          {
            id: 'ev-vel',
            section: '',
            label: 'VELOCITY',
            valueText: ctx.fixedVelocity ? '127' : '112',
            value: ctx.fixedVelocity ? 1 : 0,
            min: 0,
            max: 1,
            defaultValue: 0,
            unit: '',
            isDiscrete: true,
            onChange: (v) => {
              const wantFixed = Math.round(v) >= 1;
              if (wantFixed !== ctx.fixedVelocity) actions.onToggleFixedVelocity();
            },
          },
          {
            id: 'ev-swing',
            section: '',
            label: 'SWING',
            valueText: `${dspParams.swing.toFixed(1)} %`,
            value: dspParams.swing,
            min: 0,
            max: 65,
            defaultValue: 0,
            unit: '%',
            color: accent,
            onChange: (v) => actions.onUpdateDspParam('swing', Math.max(0, Math.min(65, v))),
          },
        ];

    return {
      leftSectionLabel: selMode ? 'Select' : 'Edit',
      leftPageLabel: '1/1',
      rightSectionLabel: bankLabel,
      rightPageLabel: bankPageLabel,
      slots: [...leftSlots, ...rightBankSlots],
    };
  }

  if (screenMode === 'macro') {
    const macroSlots: HardwareParamSlot[] = encoders.slice(0, 8).map((enc, idx) =>
      encoderToSlot(
        enc,
        dspParams,
        actions.onUpdateDspParam,
        idx === 0 ? 'Macros 1–4' : idx === 4 ? 'Macros 5–8' : undefined,
        accent
      )
    );
    return {
      leftSectionLabel: 'Macros 1–4',
      leftPageLabel: '1/2',
      rightSectionLabel: 'Macros 5–8',
      rightPageLabel: '2/2',
      slots: macroSlots,
    };
  }

  // 8. CONTROL / CHANNEL / PLUG-IN / IDEAS / BROWSER / SETTINGS (image_2927e79d.png 1:1)
  if (screenMode === 'control' && ctx.modulesVisible) {
    const wfIdx = Math.max(0, WAVEFORMS.indexOf(dspPlugin.oscWaveform));
    const tuneVal = activePad.tuneSemis ?? 0;
    const leftSlots: HardwareParamSlot[] = [
      {
        id: 'ctrl-engine',
        section: 'Main',
        label: 'ENGINE',
        valueText: WAVEFORM_LABELS[dspPlugin.oscWaveform],
        value: wfIdx,
        min: 0,
        max: WAVEFORMS.length - 1,
        defaultValue: 0,
        unit: '',
        isDiscrete: true,
        onChange: (v) => {
          const idx = Math.max(0, Math.min(WAVEFORMS.length - 1, Math.round(v)));
          actions.onSetWaveform(WAVEFORMS[idx]);
        },
      },
      {
        id: 'ctrl-tune',
        section: '',
        label: 'TUNE',
        valueText: `${tuneVal >= 0 ? '+' : ''}${tuneVal.toFixed(1)}`,
        value: tuneVal,
        min: -24,
        max: 24,
        defaultValue: 0,
        unit: 'st',
        color: accent,
        onChange: (v) =>
          actions.onUpdatePad(activePad.id, {
            tuneSemis: Number(Math.max(-24, Math.min(24, v)).toFixed(1)),
          }),
      },
      encoderToSlot(encoders[0], dspParams, actions.onUpdateDspParam, undefined, accent),
      encoderToSlot(encoders[3], dspParams, actions.onUpdateDspParam, undefined, accent),
    ];

    return {
      leftSectionLabel:
        ctx.controlScope === 'master'
          ? 'Master'
          : ctx.controlScope === 'group'
          ? `Group ${activeGroup}`
          : 'Main',
      rightSectionLabel: bankLabel,
      rightPageLabel: bankPageLabel,
      slots: [...leftSlots, ...rightBankSlots],
    };
  }

  if (screenMode === 'browser') {
    const count = Math.max(1, ctx.browserResultCount ?? 1);
    const maxIdx = Math.max(0, count - 1);
    const curIdx = Math.max(0, Math.min(maxIdx, ctx.browserIndex));
    const stepBrowser = (v: number) => {
      const next = Math.max(0, Math.min(maxIdx, Math.round(v)));
      if (next !== ctx.browserIndex) {
        actions.onSelectBrowserIndex?.(next, false);
      }
    };
    const slots: HardwareParamSlot[] = [
      {
        id: 'br-product',
        section: 'Filter',
        label: 'PRODUCT',
        valueText: invention.name,
        value: curIdx,
        min: 0,
        max: maxIdx,
        defaultValue: 0,
        unit: '',
        isDiscrete: true,
        onChange: () => undefined,
      },
      {
        id: 'br-bank',
        section: '',
        label: 'BANK',
        valueText: invention.category,
        value: 0,
        min: 0,
        max: 0,
        defaultValue: 0,
        unit: '',
        isDiscrete: true,
        onChange: () => undefined,
      },
      {
        id: 'br-tempo',
        section: '',
        label: 'TEMPO',
        valueText: `${invention.bpm} BPM`,
        value: invention.bpm,
        min: 60,
        max: 190,
        defaultValue: invention.bpm,
        unit: 'BPM',
        isDiscrete: true,
        onChange: () => undefined,
      },
      {
        id: 'br-results',
        section: '',
        label: 'RESULTS',
        valueText: `${curIdx + 1} / ${count}`,
        value: curIdx,
        min: 0,
        max: maxIdx,
        defaultValue: 0,
        unit: '',
        isDiscrete: true,
        onChange: () => undefined,
      },
      {
        id: 'br-type',
        section: 'Details',
        label: 'TYPE',
        valueText: dspPlugin.pluginType.toUpperCase(),
        value: 0,
        min: 0,
        max: 0,
        defaultValue: 0,
        unit: '',
        isDiscrete: true,
        onChange: () => undefined,
      },
      {
        id: 'br-engine',
        section: '',
        label: 'ENGINE',
        valueText: dspPlugin.pluginName,
        value: 0,
        min: 0,
        max: 0,
        defaultValue: 0,
        unit: '',
        isDiscrete: true,
        onChange: () => undefined,
      },
      {
        id: 'br-wave',
        section: '',
        label: 'WAVE',
        valueText: dspPlugin.oscWaveform.toUpperCase(),
        value: 0,
        min: 0,
        max: 0,
        defaultValue: 0,
        unit: '',
        isDiscrete: true,
        onChange: () => undefined,
      },
      {
        id: 'br-select',
        section: 'List',
        label: 'RESULT',
        valueText: `${curIdx + 1} / ${count}`,
        value: curIdx,
        min: 0,
        max: maxIdx,
        defaultValue: 0,
        unit: '',
        isDiscrete: true,
        color: accent,
        onChange: stepBrowser,
      },
    ];
    return {
      leftSectionLabel: 'Filter',
      rightSectionLabel: 'Result List',
      slots,
    };
  }

  // Channel View (!modulesVisible), Ideas, Settings fallback
  const leftSlots = encoders
    .slice(0, 4)
    .map((enc, idx) =>
      encoderToSlot(
        enc,
        dspParams,
        actions.onUpdateDspParam,
        idx === 0 ? 'Audio' : undefined,
        accent
      )
    );

  return {
    leftSectionLabel: screenMode === 'ideas' ? 'Pattern' : 'Audio',
    rightSectionLabel: bankLabel,
    rightPageLabel: bankPageLabel,
    slots: [...leftSlots, ...rightBankSlots],
  };
}
