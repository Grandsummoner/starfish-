import React, { useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Power,
  RotateCcw,
  Usb,
} from 'lucide-react';
import {
  ChordPlayMode,
  ChordType,
  ControlScope,
  DspParams,
  DspPluginConfig,
  EncoderBank,
  GridSettings,
  GroupId,
  JogWheelMode,
  LoopRange,
  MacroAssignment,
  MaschineInvention,
  MixerParamMode,
  NativeOsLabState,
  NoteRepeatRate,
  PadActionMode,
  PadConfig,
  PadMode,
  QuickEditInfo,
  RecModeState,
  SampleEditFunc,
  SampleSlice,
  ScaleMode,
  ScreenMode,
  SliceMode,
  SnapshotSlot,
  TouchStripMode,
  WelcomeSubPage,
} from '../types/maschine';
import { SampleBufferMeta } from '../audio/maschineEngine';
import { DualDisplay } from './DualDisplay';
import { RotaryEncoder } from './RotaryEncoder';
import { StarfishDisplay } from './StarfishDisplay';
import {
  ARP_MODE_NAMES,
  ARP_RATE_NAMES,
  DRUM_KIT_NAMES,
  DRUM_VOICE_NAMES,
  getStarfishKnobSpecs,
  DRUM_VOICE_COLORS,
  getWhiteKeyMidi,
  GLO_CHORD_NAMES,
  midiToNoteName,
  STARFISH_DRUM_PATTERNS,
  STARFISH_PAGE_COLORS,
  STARFISH_TOP_BUTTONS,
  StarfishPadPlayMode,
  StarfishPage,
  StarfishState,
} from '../types/starfish';
import {
  getScreenParameterSlots,
  getScreenSoftButtons,
  SamplingTab,
} from '../utils/hardwareParams';
import {
  getChordPadInfo,
  getKeyboardPadNote,
  getNoteRepeatIntervalMs,
} from '../utils/musicTheory';

interface MaschineHardwareProps {
  invention: MaschineInvention;
  isPlaying: boolean;
  isRecording: boolean;
  metronomeOn: boolean;
  currentStep: number;
  selectedPadId: number;
  selectedPadIds: number[];
  multiSelect: boolean;
  activePads: Record<number, number>;
  activeGroups: Partial<Record<GroupId, number>>;
  screenMode: ScreenMode;
  modulesVisible: boolean;
  controlScope: ControlScope;
  jogMode: JogWheelMode;
  mixerParamMode: MixerParamMode;
  padMode: PadMode;
  padActionMode: PadActionMode;
  encoderBank: EncoderBank;
  activeGroup: GroupId;
  touchStripMode: TouchStripMode;
  touchStripActive: boolean;
  baseKeyOffset: number;
  scaleMode: ScaleMode;
  chordType: ChordType;
  chordPlayMode: ChordPlayMode;
  chordPosition: number;
  padParamPage: number;
  stepKeyboardMode: boolean;
  stepGridSubdiv: '1/16' | '1/8' | '1/32';
  stepGridSnap: boolean;
  stepShowProbability: boolean;
  stepProbabilityLocked: boolean;
  eventsSelectMode: boolean;
  followPlayhead: boolean;
  noteRepeat: boolean;
  noteRepeatRate: NoteRepeatRate;
  arpEnabled: boolean;
  arpGate: number;
  arpOctaves: number;
  samplingTab: SamplingTab;
  sampleStartPct: number;
  sampleEndPct: number;
  sliceSensitivity: number;
  activeSampleId?: string;
  sampleMeta?: SampleBufferMeta;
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
  lockActive: boolean;
  activeSceneIdx: number;
  sceneCount: number;
  ideasTab: 'ideas' | 'patterns' | 'scenes';
  pluginBypassed: boolean;
  snapshots: SnapshotSlot[];
  snapshotBank: number;
  activeSnapshotIdx: number;
  macroAssignments: MacroAssignment[];
  selectedMacroIdx: number;
  macroAssignTarget: ControlScope;
  loopRange: LoopRange;
  gridSettings: GridSettings;
  recMode: RecModeState;
  patternLengthBars: number;
  clipStartBars: number;
  sliceApplyMode: 'single' | 'group';
  stepModStepIdx: number;
  welcomeSubPage: WelcomeSubPage;
  wifiConnected: boolean;
  audioExportFormat: 'WAV 44.1' | 'WAV 48' | 'AIFF 44.1';
  storageDeviceIdx: number;
  loginCode: string;
  navigateZoom: number;
  quickEditInfo: QuickEditInfo | null;
  shiftActive: boolean;
  fixedVelocity: boolean;
  lastMcpBanner: string | null;
  midiStatus: string;
  nativeOs: NativeOsLabState;
  allInventions: MaschineInvention[];
  browserIndex: number;
  onTogglePlay: () => void;
  onStop: () => void;
  onRestart: () => void;
  onToggleRecord: () => void;
  replaceMode?: boolean;
  onToggleReplaceMode?: () => void;
  onStartWithCountIn?: () => void;
  onToggleMetronome: () => void;
  onToggleShift: () => void;
  onToggleFixedVelocity: () => void;
  onToggleSixteenVel: () => void;
  onToggleFollowPlayhead: () => void;
  onSelectScreenMode: (mode: ScreenMode) => void;
  onSelectControlMode: (modulesVisible: boolean) => void;
  onSelectControlScope: (scope: ControlScope) => void;
  onToggleJogMode: (mode: Exclude<JogWheelMode, 'default'>) => void;
  onToggleMixerParamMode: () => void;
  on4DRotate: (delta: number, isWheelPressed?: boolean) => void;
  onSelectPadMode: (mode: PadMode) => void;
  onSelectPadActionMode: (mode: PadActionMode) => void;
  onSelectEncoderBank: (bank: EncoderBank) => void;
  onStepEncoderBank: (dir: -1 | 1) => void;
  onSelectGroup: (group: GroupId) => void;
  onHoldGroup: (group: GroupId | null) => void;
  onHoldPad: (padId: number | null) => void;
  onSelectTouchStripMode: (mode: TouchStripMode) => void;
  onTransposeBaseKey: (delta: number) => void;
  onSetBaseKeyOffset: (offset: number) => void;
  onSelectScaleMode: (scale: ScaleMode) => void;
  onSelectChordType: (chord: ChordType) => void;
  onSelectChordPlayMode: (mode: ChordPlayMode) => void;
  onSetChordPosition: (pos: number) => void;
  onSetPadParamPage: (page: number) => void;
  onToggleStepKeyboardMode: () => void;
  onSetStepGridSubdiv: (subdiv: '1/16' | '1/8' | '1/32') => void;
  onToggleStepGridSnap: () => void;
  onToggleStepShowProbability: () => void;
  onToggleStepProbabilityLocked: () => void;
  onToggleEventsSelectMode: () => void;
  onToggleNoteRepeat: () => void;
  onSelectNoteRepeatRate: (rate: NoteRepeatRate) => void;
  onToggleArp: () => void;
  onSetArpGate: (gate: number) => void;
  onSetArpOctaves: (oct: number) => void;
  onSelectSamplingTab: (tab: SamplingTab) => void;
  onSetSampleStartPct: (pct: number) => void;
  onSetSampleEndPct: (pct: number) => void;
  onSetSliceSensitivity: (pct: number) => void;
  onToggleSampleLoop?: () => void;
  onSetSampleLoopStartPct?: (pct: number) => void;
  onSetSampleLoopEndPct?: (pct: number) => void;
  onToggleSampleOneShot?: () => void;
  onSetSampleZoom?: (zoom: number) => void;
  onSetSampleScrollPct?: (pct: number) => void;
  onStepSampleEditFunc?: (delta: -1 | 1) => void;
  onToggleSampleEditPage?: () => void;
  onApplySampleEdit?: () => void;
  onSetSliceMode?: (mode: SliceMode) => void;
  onSetSliceSplitCount?: (count: number) => void;
  onSetSliceGridDiv?: (div: '1/4' | '1/8' | '1/16' | '1/32') => void;
  onToggleSliceSnapZeroX?: () => void;
  onSelectFocusSlice?: (idx: number) => void;
  onUpdateFocusSliceBounds?: (startNorm: number, endNorm: number) => void;
  onToggleSlicePreview?: () => void;
  onDropOrSplitSlice?: () => void;
  onRemoveFocusSlice?: () => void;
  onDeleteAllSlices?: () => void;
  onStepSlicePadPage?: (delta: -1 | 1) => void;
  onApplySlicesToPads?: () => void;
  onOpenSamplePicker?: () => void;
  onReloadDemoSample?: () => void;
  onSelectSampleOffset?: (delta: -1 | 1) => void;
  onToggleLock: () => void;
  onSelectScene: (idx: number) => void;
  onCreateScene: () => void;
  onDeleteScene: () => void;
  onSetIdeasTab: (tab: 'ideas' | 'patterns' | 'scenes') => void;
  onTogglePluginBypass: () => void;
  onSelectSnapshot: (idx: number) => void;
  onUpdateSnapshot: (idx: number) => void;
  onDeleteSnapshot: (idx: number) => void;
  onToggleSnapshotBank: () => void;
  onSelectMacroIdx: (idx: number) => void;
  onSetMacroAssignTarget: (scope: ControlScope) => void;
  onAssignMacro: (macroIdx: number, paramKey: keyof DspParams, label: string, level: ControlScope) => void;
  onUpdateLoopRange: (patch: Partial<LoopRange>) => void;
  onUpdateGridSettings: (patch: Partial<GridSettings>) => void;
  onUpdateRecMode: (patch: Partial<RecModeState>) => void;
  onSetPatternLengthBars: (bars: number) => void;
  onSetClipStartBars: (bars: number) => void;
  onSetSliceApplyMode: (mode: 'single' | 'group') => void;
  onSetStepModStepIdx: (idx: number) => void;
  onUpdateStepPLock: (padId: number, stepIdx: number, vel: number, pitch: number, prob: number) => void;
  onSetWelcomeSubPage: (wp: WelcomeSubPage) => void;
  onToggleWifiConnected: () => void;
  onSelectAudioExportFormat: (fmt: 'WAV 44.1' | 'WAV 48' | 'AIFF 44.1') => void;
  onSelectStorageDevice: (idx: number) => void;
  onRefreshLoginCode: () => void;
  onSetNavigateZoom: (z: number) => void;
  onCreateInvention: () => void;
  onDuplicateInvention: () => void;
  onNotify: (msg: string) => void;
  onSelectPad: (padId: number) => void;
  onSelectAllPads: () => void;
  onSelectNonePads: () => void;
  onToggleMultiSelect: () => void;
  onToggleSelectPad: (padId: number) => void;
  onTriggerPad: (padId: number, velocity?: number, arpStepIdx?: number) => void;
  onPadShiftAction: (padId: number) => void;
  onUpdatePad: (padId: number, patch: Partial<PadConfig>) => void;
  onUpdateGroupVolume: (gid: GroupId, volume: number) => void;
  onUpdateGroupPan: (gid: GroupId, pan: number) => void;
  onUpdateGroupColor: (gid: GroupId, color: string) => void;
  onUpdatePluginConfig: (patch: Partial<DspPluginConfig>) => void;
  onTogglePadMute: (padId: number) => void;
  onTogglePadSolo: (padId: number) => void;
  onSetAllPadsMute: (muted: boolean) => void;
  onSetAllPadsSolo: (solo: boolean) => void;
  onHumanizePad: (padId: number) => void;
  onQuantizePad: (padId: number) => void;
  onToggleGroupMute: (group: GroupId) => void;
  onToggleGroupSolo: (group: GroupId) => void;
  onChokeAll: () => void;
  onToggleStep: (padId: number, stepIdx: number) => void;
  onModifyStepParam: (padId: number, stepIdx: number, delta: number) => void;
  onApplyEuclidean: (
    padId: number,
    pulses: number,
    steps: number,
    rotation: number
  ) => void;
  onDuplicatePadTrack: (padId: number) => void;
  onDoublePattern: () => void;
  onClearPadTrack: (padId: number, allTracks?: boolean) => void;
  onUpdateDspParam: (key: keyof DspParams, value: number) => void;
  onUpdateBpm: (bpm: number) => void;
  onConnectMidi: () => void;
  onOpenExport: () => void;
  onSettingsAction: (buttonIdx: number, tileIdx?: number) => void;
  onStepSettingsSelection: (delta: number) => void;
  onSelectBrowserIndex: (idx: number, load?: boolean) => void;
  starfishActive?: boolean;
  starfishState?: StarfishState;
  starfishActiveKeys?: Record<number, number>;
  onToggleStarfish?: () => void;
  onStarfishPage?: (page: StarfishPage) => void;
  onStarfishKnobChange?: (knobIdx: number, value: number) => void;
  onStarfishOctave?: (delta: number) => void;
  onStarfishSelectDelta?: (delta: number) => void;
  onStarfishSelectPush?: () => void;
  onStarfishPadDown?: (padId: number) => void;
  onStarfishPadUp?: (padId: number) => void;
  onStarfishTogglePlay?: () => void;
  onStarfishToggleRec?: () => void;
  onStarfishRecHoldStart?: () => void;
  onStarfishRecHoldEnd?: (triggerTap: boolean) => void;
  onStarfishFileHoldStart?: () => void;
  onStarfishFileHoldEnd?: () => void;
  onStarfishHomePress?: () => void;
  onStarfishSavePress?: () => void;
  onStarfishMemoriseRecall?: () => void;
  onStarfishOpenBank?: () => void;
  onStarfishOpenPreset?: () => void;
  onStarfishToggleStem?: (stem: 'synth' | 'arp' | 'chord' | 'drums') => void;
  onStarfishTouchStrip?: (norm: number) => void;
  onStarfishNavTilt?: (dir: 'up' | 'down' | 'left' | 'right') => void;
  onStarfishBrowserCancel?: () => void;
  onStarfishDrumVoiceSelect?: (voiceIdx: number) => void;
  onStarfishSetPadPlayMode?: (mode: StarfishPadPlayMode) => void;
  onStarfishToggleArp?: (toggleLatch?: boolean) => void;
  onStarfishCycleArpMode?: () => void;
  onStarfishCycleChords?: () => void;
  onStarfishMutatePattern?: () => void;
  onStarfishQuickSave?: (advanceSlot?: boolean) => void;
  onStarfishSoloDrums?: () => void;
  onStarfishStop?: () => void;
  onStarfishRestart?: () => void;
  onStarfishErase?: () => void;
  onStarfishToggleMetro?: () => void;
  onStarfishTapTempo?: () => void;
  onStarfishOpenMixer?: () => void;
  onStarfishToggleBrowser?: () => void;
  onStarfishSwingNudge?: () => void;
}

const PAD_ROWS = [
  [12, 13, 14, 15],
  [8, 9, 10, 11],
  [4, 5, 6, 7],
  [0, 1, 2, 3],
];

const KEYBOARD_BINDINGS: Record<string, number> = {
  '1': 12, '2': 13, '3': 14, '4': 15,
  q: 8, w: 9, e: 10, r: 11,
  a: 4, s: 5, d: 6, f: 7,
  z: 0, x: 1, c: 2, v: 3,
};

const PAD_SHIFT_LEGENDS: Record<number, string> = {
  12: '13 Semitone -',
  13: '14 Semitone +',
  14: '15 Octave -',
  15: '16 Octave +',
  8: '9 Clear',
  9: '10 Clear Auto',
  10: '11 Copy',
  11: '12 Paste',
  4: '5 Quantize',
  5: '6 Quantize 50%',
  6: '7 Nudge <',
  7: '8 Nudge >',
  0: '1 Undo',
  1: '2 Redo',
  2: '3 Step Undo',
  3: '4 Step Redo',
};

const GROUP_LAYOUT: { id: GroupId; color: string }[] = [
  { id: 'A', color: '#EF4444' },
  { id: 'B', color: '#F59E0B' },
  { id: 'C', color: '#A3E635' },
  { id: 'D', color: '#10B981' },
  { id: 'E', color: '#3B82F6' },
  { id: 'F', color: '#8B5CF6' },
  { id: 'G', color: '#D946EF' },
  { id: 'H', color: '#EF4444' },
];

export const MaschineHardware: React.FC<MaschineHardwareProps> = ({
  invention,
  isPlaying,
  isRecording,
  metronomeOn,
  currentStep,
  selectedPadId,
  selectedPadIds,
  multiSelect,
  activePads,
  activeGroups,
  screenMode,
  modulesVisible,
  controlScope,
  jogMode,
  mixerParamMode,
  padMode,
  padActionMode,
  encoderBank,
  activeGroup,
  touchStripMode,
  touchStripActive,
  baseKeyOffset,
  scaleMode,
  chordType,
  chordPlayMode,
  chordPosition,
  padParamPage,
  stepKeyboardMode,
  stepGridSubdiv,
  stepGridSnap,
  stepShowProbability,
  stepProbabilityLocked,
  eventsSelectMode,
  followPlayhead,
  noteRepeat,
  noteRepeatRate,
  arpEnabled,
  arpGate,
  arpOctaves,
  samplingTab,
  sampleStartPct,
  sampleEndPct,
  sliceSensitivity,
  activeSampleId,
  sampleMeta,
  sampleLoopEnabled,
  sampleLoopStartPct,
  sampleLoopEndPct,
  sampleOneShot,
  sampleZoom,
  sampleScrollPct,
  sampleEditFunc,
  sampleEditPage,
  sliceMode,
  slices,
  focusSliceIdx,
  sliceSplitCount,
  sliceGridDiv,
  sliceSnapZeroX,
  slicePreviewPlaying,
  slicePadPage,
  lockActive,
  activeSceneIdx,
  sceneCount,
  ideasTab,
  pluginBypassed,
  snapshots,
  snapshotBank,
  activeSnapshotIdx,
  macroAssignments,
  selectedMacroIdx,
  macroAssignTarget,
  loopRange,
  gridSettings,
  recMode,
  patternLengthBars,
  clipStartBars,
  sliceApplyMode,
  stepModStepIdx,
  welcomeSubPage,
  wifiConnected,
  audioExportFormat,
  storageDeviceIdx,
  loginCode,
  navigateZoom,
  quickEditInfo,
  shiftActive,
  fixedVelocity,
  lastMcpBanner,
  midiStatus,
  nativeOs,
  allInventions,
  browserIndex,
  onTogglePlay,
  onStop,
  onRestart,
  onToggleRecord,
  replaceMode = false,
  onToggleReplaceMode,
  onStartWithCountIn,
  onToggleMetronome,
  onToggleShift,
  onToggleFixedVelocity,
  onToggleSixteenVel,
  onToggleFollowPlayhead,
  onSelectScreenMode,
  onSelectControlMode,
  onSelectControlScope,
  onToggleJogMode,
  onToggleMixerParamMode,
  on4DRotate,
  onSelectPadMode,
  onSelectPadActionMode,
  onSelectEncoderBank,
  onStepEncoderBank,
  onSelectGroup,
  onHoldGroup,
  onHoldPad,
  onSelectTouchStripMode,
  onTransposeBaseKey,
  onSetBaseKeyOffset,
  onSelectScaleMode,
  onSelectChordType,
  onSelectChordPlayMode,
  onSetChordPosition,
  onSetPadParamPage,
  onToggleStepKeyboardMode,
  onSetStepGridSubdiv,
  onToggleStepGridSnap,
  onToggleStepShowProbability,
  onToggleStepProbabilityLocked,
  onToggleEventsSelectMode,
  onToggleNoteRepeat,
  onSelectNoteRepeatRate,
  onToggleArp,
  onSetArpGate,
  onSetArpOctaves,
  onSelectSamplingTab,
  onSetSampleStartPct,
  onSetSampleEndPct,
  onSetSliceSensitivity,
  onToggleSampleLoop,
  onSetSampleLoopStartPct,
  onSetSampleLoopEndPct,
  onToggleSampleOneShot,
  onSetSampleZoom,
  onSetSampleScrollPct,
  onStepSampleEditFunc,
  onToggleSampleEditPage,
  onApplySampleEdit,
  onSetSliceMode,
  onSetSliceSplitCount,
  onSetSliceGridDiv,
  onToggleSliceSnapZeroX,
  onSelectFocusSlice,
  onUpdateFocusSliceBounds,
  onToggleSlicePreview,
  onDropOrSplitSlice,
  onRemoveFocusSlice,
  onDeleteAllSlices,
  onStepSlicePadPage,
  onApplySlicesToPads,
  onOpenSamplePicker,
  onReloadDemoSample,
  onSelectSampleOffset,
  onToggleLock,
  onSelectScene,
  onCreateScene,
  onDeleteScene,
  onSetIdeasTab,
  onTogglePluginBypass,
  onSelectSnapshot,
  onUpdateSnapshot,
  onDeleteSnapshot,
  onToggleSnapshotBank,
  onSelectMacroIdx,
  onSetMacroAssignTarget,
  onAssignMacro,
  onUpdateLoopRange,
  onUpdateGridSettings,
  onUpdateRecMode,
  onSetPatternLengthBars,
  onSetClipStartBars,
  onSetSliceApplyMode,
  onSetStepModStepIdx,
  onUpdateStepPLock,
  onSetWelcomeSubPage,
  onToggleWifiConnected,
  onSelectAudioExportFormat,
  onSelectStorageDevice,
  onRefreshLoginCode,
  onSetNavigateZoom,
  onCreateInvention,
  onDuplicateInvention,
  onNotify,
  onSelectPad,
  onSelectAllPads,
  onSelectNonePads,
  onToggleMultiSelect,
  onToggleSelectPad,
  onTriggerPad,
  onPadShiftAction,
  onUpdatePad,
  onUpdateGroupVolume,
  onUpdateGroupPan,
  onUpdateGroupColor,
  onUpdatePluginConfig,
  onTogglePadMute,
  onTogglePadSolo,
  onSetAllPadsMute,
  onSetAllPadsSolo,
  onHumanizePad,
  onQuantizePad,
  onToggleGroupMute,
  onToggleGroupSolo,
  onChokeAll,
  onToggleStep,
  onApplyEuclidean,
  onDuplicatePadTrack,
  onDoublePattern,
  onClearPadTrack,
  onUpdateDspParam,
  onUpdateBpm,
  onConnectMidi,
  onOpenExport,
  onSettingsAction,
  onStepSettingsSelection,
  onSelectBrowserIndex,
  starfishActive = false,
  starfishState,
  starfishActiveKeys = {},
  onToggleStarfish,
  onStarfishPage,
  onStarfishKnobChange,
  onStarfishOctave,
  onStarfishSelectDelta,
  onStarfishSelectPush,
  onStarfishPadDown,
  onStarfishPadUp,
  onStarfishTogglePlay,
  onStarfishToggleRec,
  onStarfishRecHoldStart,
  onStarfishRecHoldEnd,
  onStarfishFileHoldStart,
  onStarfishFileHoldEnd,
  onStarfishHomePress,
  onStarfishSavePress,
  onStarfishMemoriseRecall,
  onStarfishOpenBank,
  onStarfishOpenPreset,
  onStarfishToggleStem,
  onStarfishTouchStrip,
  onStarfishNavTilt,
  onStarfishBrowserCancel,
  onStarfishDrumVoiceSelect,
  onStarfishSetPadPlayMode,
  onStarfishToggleArp,
  onStarfishCycleArpMode,
  onStarfishCycleChords,
  onStarfishMutatePattern,
  onStarfishQuickSave,
  onStarfishSoloDrums,
  onStarfishStop,
  onStarfishRestart,
  onStarfishErase,
  onStarfishToggleMetro,
  onStarfishTapTempo,
  onStarfishOpenMixer,
  onStarfishToggleBrowser,
  onStarfishSwingNudge,
}) => {
  const sfFileDownTimeRef = useRef<number | null>(null);
  const accent = invention.displayConfig.accentColor || '#FF5A1F';
  const [tapTimes, setTapTimes] = useState<number[]>([]);
  const [showStepDrawer, setShowStepDrawer] = useState(false);
  const [jogAngle, setJogAngle] = useState(0);
  const [jogDragging, setJogDragging] = useState(false);
  const [autoWrite, setAutoWrite] = useState(false);
  const [euclidPulses, setEuclidPulses] = useState(5);
  const [euclidRotation, setEuclidRotation] = useState(0);
  const [notesStripIndex, setNotesStripIndex] = useState(0);
  const [focusedSlotIdx, setFocusedSlotIdx] = useState(0);

  const stepPluginSlot = (dir: -1 | 1) => {
    setFocusedSlotIdx((prev) => {
      const next = (prev + dir + 3) % 3;
      if (next === 0) onSelectEncoderBank('dsp');
      else if (next === 1) onSelectEncoderBank('fx');
      return next;
    });
  };

  const volDragging = useRef(false);
  const stripRef = useRef<HTMLDivElement | null>(null);
  const stripDragging = useRef(false);
  const lastStrumZone = useRef<number>(-1);
  const repeatTimerRef = useRef<number | null>(null);
  const jogDragState = useRef<{
    active: boolean;
    lastX: number;
    lastY: number;
    accum: number;
    totalMoved: number;
  }>({ active: false, lastX: 0, lastY: 0, accum: 0, totalMoved: 0 });

  const stopNoteRepeat = () => {
    if (repeatTimerRef.current !== null) {
      window.clearInterval(repeatTimerRef.current);
      repeatTimerRef.current = null;
    }
  };

  useEffect(() => {
    return () => stopNoteRepeat();
  }, []);

  const volumePct = Math.max(
    0,
    Math.min(100, Math.round(invention.dspParams.masterVolume))
  );

  const getStripPct = (): number => {
    if (!touchStripActive) return 0;
    const p = invention.dspParams;
    if (touchStripMode === 'perform') {
      const c = Math.max(120, Math.min(12000, p.cutoff));
      return Math.round((Math.log(c / 120) / Math.log(12000 / 120)) * 100);
    }
    if (touchStripMode === 'pitch') return Math.round((p.oscDetune / 50) * 100);
    if (touchStripMode === 'mod') return Math.round((p.fmIndex / 360) * 100);
    return Math.round((notesStripIndex / 15) * 100);
  };

  const touchStripPct = getStripPct();

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.repeat) return;

      if (e.code === 'Space') {
        e.preventDefault();
        if (starfishActive) onStarfishTogglePlay?.();
        else onTogglePlay();
        return;
      }

      if (starfishActive && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
        e.preventDefault();
        if (e.key === 'ArrowLeft' && starfishState?.browserOpen) {
          onStarfishBrowserCancel?.();
        } else {
          onStarfishOctave?.(e.key === 'ArrowRight' ? 1 : -1);
        }
        return;
      }

      const padIdx = KEYBOARD_BINDINGS[e.key.toLowerCase()];
      if (padIdx !== undefined) {
        e.preventDefault();
        if (starfishActive) {
          onStarfishPadDown?.(padIdx);
          return;
        }
        if (screenMode === 'scene') {
          onSelectScene(padIdx);
        } else if (padMode === 'step') {
          onToggleStep(selectedPadId, padIdx);
        } else {
          if (padMode === 'kit') {
            onSelectPad(padIdx);
          }
          onTriggerPad(padIdx, fixedVelocity ? 1.0 : 0.92);
        }
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (!starfishActive) return;
      const padIdx = KEYBOARD_BINDINGS[e.key.toLowerCase()];
      if (padIdx !== undefined) {
        onStarfishPadUp?.(padIdx);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [
    starfishActive,
    starfishState?.browserOpen,
    onStarfishTogglePlay,
    onStarfishOctave,
    onStarfishBrowserCancel,
    onStarfishPadDown,
    onStarfishPadUp,
    onTogglePlay,
    onTriggerPad,
    onToggleStep,
    onSelectPad,
    onSelectScene,
    screenMode,
    selectedPadId,
    padMode,
    fixedVelocity,
  ]);

  const handleTapTempo = () => {
    const now = performance.now();
    const recent = [...tapTimes, now].filter((t) => now - t < 2500);
    setTapTimes(recent);
    if (recent.length >= 2) {
      const diffs: number[] = [];
      for (let i = 1; i < recent.length; i++) {
        diffs.push(recent[i] - recent[i - 1]);
      }
      const avgMs = diffs.reduce((a, b) => a + b, 0) / diffs.length;
      onUpdateBpm(Math.max(60, Math.min(190, Math.round(60000 / avgMs))));
    }
  };

  const updateVolumeFromPointer = (clientX: number, el: HTMLDivElement) => {
    const rect = el.getBoundingClientRect();
    const norm = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    onUpdateDspParam('masterVolume', Math.round(norm * 100));
  };

  const updateTouchStrip = (clientX: number) => {
    if (!stripRef.current || !touchStripActive) return;
    const rect = stripRef.current.getBoundingClientRect();
    const norm = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    if (starfishActive) {
      onStarfishTouchStrip?.(norm);
      return;
    }
    if (touchStripMode === 'perform') {
      const cutoffHz = 120 * Math.pow(12000 / 120, norm);
      onUpdateDspParam('cutoff', cutoffHz);
    } else if (touchStripMode === 'pitch') {
      onUpdateDspParam('oscDetune', norm * 50);
    } else if (touchStripMode === 'mod') {
      onUpdateDspParam('fmIndex', norm * 360);
    } else {
      // NOTES mode: strum across 16 steps/notes of active sound
      const zone = Math.min(15, Math.floor(norm * 16));
      if (zone !== lastStrumZone.current) {
        lastStrumZone.current = zone;
        setNotesStripIndex(zone);
        onTriggerPad(zone, fixedVelocity ? 1.0 : 0.88);
      }
    }
  };

  const selectedPad = invention.pads[selectedPadId] || invention.pads[0];
  const selectedSteps = invention.pattern.steps[selectedPadId] || Array(16).fill(0);
  const activeScopeVolumePct =
    controlScope === 'master'
      ? volumePct
      : controlScope === 'group'
      ? Math.round((invention.groupBanks?.[activeGroup]?.volume ?? 0.85) * 100)
      : Math.round(selectedPad.gain * 100);

  // Authentic matte charcoal keycap matching Maschine+ photo
  const mBtn =
    'rounded-[2px] border border-[#2C3138] bg-gradient-to-b from-[#23272C] to-[#171A1E] hover:from-[#2C3138] hover:to-[#1E2228] active:translate-y-[0.5px] shadow-[inset_0_1px_0_rgba(255,255,255,0.06),0_1px_2px_rgba(0,0,0,0.65)] text-left px-2 py-1 flex flex-col justify-between transition-all cursor-pointer select-none overflow-hidden';

  const hwCtx = {
    invention,
    screenMode,
    modulesVisible,
    controlScope,
    encoderBank,
    mixerParamMode,
    padMode,
    activeGroup,
    selectedPadId,
    selectedPadIds,
    multiSelect,
    baseKeyOffset,
    scaleMode,
    chordType,
    chordPlayMode,
    chordPosition,
    fixedVelocity,
    followPlayhead,
    noteRepeat,
    noteRepeatRate,
    arpEnabled,
    arpGate,
    arpOctaves,
    stepKeyboardMode,
    stepGridSubdiv,
    stepGridSnap,
    stepShowProbability,
    stepProbabilityLocked,
    eventsSelectMode,
    padParamPage,
    samplingTab,
    sampleStartPct,
    sampleEndPct,
    sliceSensitivity,
    sampleLengthSamples: sampleMeta?.lengthSamples,
    sampleLoopEnabled,
    sampleLoopStartPct,
    sampleLoopEndPct,
    sampleOneShot,
    sampleZoom,
    sampleScrollPct,
    sampleEditFunc,
    sampleEditPage,
    sliceMode,
    slices,
    focusSliceIdx,
    sliceSplitCount,
    sliceGridDiv,
    sliceSnapZeroX,
    slicePreviewPlaying,
    slicePadPage,
    browserIndex,
    browserResultCount: allInventions.length,
    sceneCount,
    ideasTab,
    shiftActive,
    pluginBypassed,
    snapshotBank,
    macroAssignTarget,
    loopRange,
    gridSettings,
    recMode,
    patternLengthBars,
    clipStartBars,
    sliceApplyMode,
    welcomeSubPage,
    stepModStepIdx,
    metronomeOn,
    nativeOs,
  };

  const paramLayout = getScreenParameterSlots(hwCtx, {
    onUpdateDspParam,
    onUpdateBpm,
    onUpdatePad,
    onUpdateGroupVolume,
    onUpdateGroupPan,
    onUpdateGroupColor,
    onSelectPad,
    onSelectScaleMode,
    onSelectChordType,
    onSelectChordPlayMode,
    onSetChordPosition,
    onSetBaseKeyOffset,
    onToggleFixedVelocity,
    onToggleNoteRepeat,
    onToggleArp,
    onSelectNoteRepeatRate,
    onSetArpGate,
    onSetArpOctaves,
    onSetStepGridSubdiv,
    onSetSampleStartPct,
    onSetSampleEndPct,
    onSetSliceSensitivity,
    onToggleSampleLoop,
    onSetSampleLoopStartPct,
    onSetSampleLoopEndPct,
    onToggleSampleOneShot,
    onSetSampleZoom,
    onSetSampleScrollPct,
    onSetSliceMode,
    onSetSliceSplitCount,
    onSetSliceGridDiv,
    onToggleSliceSnapZeroX,
    onSelectFocusSlice,
    onUpdateFocusSliceBounds,
    onToggleSlicePreview,
    onSelectBrowserIndex,
    onSetWaveform: (wf) => onUpdatePluginConfig({ oscWaveform: wf }),
  });

  const softButtons = getScreenSoftButtons(hwCtx);

  const handleHardwareScreenButton = (btnIndex1Based: number) => {
    if (screenMode === 'settings') {
      if (nativeOs.subPage === 'unlock') {
        if (btnIndex1Based === 3) {
          onSelectScreenMode('welcome');
          return;
        }
        if (btnIndex1Based === 5) {
          onSelectScreenMode('power');
          return;
        }
        if (btnIndex1Based === 6) {
          onSelectScreenMode('storage');
          return;
        }
        if (btnIndex1Based === 7) {
          onSelectScreenMode('factoryReset');
          return;
        }
      } else if (nativeOs.subPage === 'advanced' && nativeOs.selectedFeatureIdx === 0) {
        if (btnIndex1Based === 3) {
          onSelectScreenMode('welcome');
          return;
        }
        if (btnIndex1Based === 5) {
          onSelectScreenMode('power');
          return;
        }
        if (btnIndex1Based === 6) {
          onSelectScreenMode('storage');
          return;
        }
        if (btnIndex1Based === 7) {
          onSelectScreenMode('factoryReset');
          return;
        }
        if (btnIndex1Based === 8) {
          onSelectScreenMode('login');
          return;
        }
      }
      onSettingsAction(btnIndex1Based);
      return;
    }
    if (screenMode === 'padmode') {
      if (btnIndex1Based === 2) onToggleFixedVelocity();
      else if (btnIndex1Based === 3) onSetPadParamPage(0);
      else if (btnIndex1Based === 4) onSetPadParamPage(1);
      else if (btnIndex1Based === 5) onTransposeBaseKey(-12);
      else if (btnIndex1Based === 6) onTransposeBaseKey(12);
      else if (btnIndex1Based === 7) onTransposeBaseKey(-1);
      else if (btnIndex1Based === 8) onTransposeBaseKey(1);
      return;
    }
    if (screenMode === 'keyboard') {
      if (btnIndex1Based === 2) onToggleFixedVelocity();
      else if (btnIndex1Based === 3) onTriggerPad(selectedPadId, 0.9);
      else if (btnIndex1Based === 4) {
        onSelectPadMode('chords');
        onSelectScreenMode('chords');
      } else if (btnIndex1Based === 5) onTransposeBaseKey(-12);
      else if (btnIndex1Based === 6) onTransposeBaseKey(12);
      else if (btnIndex1Based === 7) onTransposeBaseKey(-1);
      else if (btnIndex1Based === 8) onTransposeBaseKey(1);
      return;
    }
    if (screenMode === 'chords') {
      const chordOrder: ChordType[] = [
        'triad',
        'min7',
        'maj7',
        'dom7',
        'sus4',
        'power5',
        'ninth',
      ];
      const curIdx = Math.max(0, chordOrder.indexOf(chordType));
      if (btnIndex1Based === 2) onToggleFixedVelocity();
      else if (btnIndex1Based === 4) {
        onSelectPadMode('chromatic');
        onSelectScreenMode('keyboard');
      } else if (btnIndex1Based === 5) onTransposeBaseKey(-12);
      else if (btnIndex1Based === 6) onTransposeBaseKey(12);
      else if (btnIndex1Based === 7)
        onSelectChordType(chordOrder[(curIdx + chordOrder.length - 1) % chordOrder.length]);
      else if (btnIndex1Based === 8)
        onSelectChordType(chordOrder[(curIdx + 1) % chordOrder.length]);
      return;
    }
    if (screenMode === 'step') {
      if (btnIndex1Based === 2) {
        if (stepKeyboardMode) onToggleStepKeyboardMode();
        else onClearPadTrack(selectedPadId, false);
      } else if (btnIndex1Based === 3) onDoublePattern();
      else if (btnIndex1Based === 4) onToggleFixedVelocity();
      else if (btnIndex1Based === 5) onToggleFollowPlayhead();
      else if (btnIndex1Based === 6) onToggleStepKeyboardMode();
      else if (btnIndex1Based === 7) onToggleStepShowProbability();
      else if (btnIndex1Based === 8) onToggleStepProbabilityLocked();
      return;
    }
    if (screenMode === 'events') {
      if (btnIndex1Based === 1) onSelectScreenMode('control');
      else if (btnIndex1Based === 2) onToggleEventsSelectMode();
      else if (btnIndex1Based === 4) onToggleStepGridSnap();
      else if (btnIndex1Based === 5) {
        if (eventsSelectMode) onSelectAllPads();
        else onQuantizePad(selectedPadId);
      } else if (btnIndex1Based === 6) {
        if (eventsSelectMode) onSelectNonePads();
        else onClearPadTrack(selectedPadId, false);
      } else if (btnIndex1Based === 7) onSelectPad((selectedPadId + 15) % 16);
      else if (btnIndex1Based === 8) onSelectPad((selectedPadId + 1) % 16);
      return;
    }
    if (screenMode === 'macro') {
      if (btnIndex1Based === 1) onSelectControlScope('master');
      else if (btnIndex1Based === 2) onSelectControlScope('group');
      else if (btnIndex1Based === 3) onSelectControlScope('sound');
      else if (btnIndex1Based === 4) onSelectScreenMode('control');
      else if (btnIndex1Based === 5) onStepEncoderBank(-1);
      else if (btnIndex1Based === 6) onSelectScreenMode('macroAssign');
      else if (btnIndex1Based === 7) onStepEncoderBank(1);
      else if (btnIndex1Based === 8) onSelectScreenMode('browser');
      return;
    }
    if (screenMode === 'repeat') {
      if (btnIndex1Based === 1) onToggleNoteRepeat();
      else if (btnIndex1Based === 2) onToggleArp();
      else if (btnIndex1Based === 4) onSelectScreenMode('control');
      else if (btnIndex1Based === 5) onSelectNoteRepeatRate('1/4');
      else if (btnIndex1Based === 6) onSelectNoteRepeatRate('1/8');
      else if (btnIndex1Based === 7) onSelectNoteRepeatRate('1/16');
      else if (btnIndex1Based === 8) onSelectNoteRepeatRate('1/32');
      return;
    }
    if (screenMode === 'sampling') {
      const tabs: SamplingTab[] = ['record', 'edit', 'slice', 'zone'];
      if (btnIndex1Based <= 4) {
        onSelectSamplingTab(tabs[btnIndex1Based - 1]);
        return;
      }
      if (samplingTab === 'record') {
        if (btnIndex1Based === 5) onOpenSamplePicker?.();
        else if (btnIndex1Based === 6) onReloadDemoSample?.();
        else if (btnIndex1Based === 7) onSelectSampleOffset?.(-1);
        else if (btnIndex1Based === 8) onSelectSampleOffset?.(1);
        return;
      }
      if (samplingTab === 'zone') {
        if (btnIndex1Based === 5) onUpdatePad(selectedPadId, { sample: undefined });
        else if (btnIndex1Based === 6) onOpenSamplePicker?.();
        else if (btnIndex1Based === 7) onSelectPad((selectedPadId + 15) % 16);
        else if (btnIndex1Based === 8) onSelectPad((selectedPadId + 1) % 16);
        return;
      }
      if (samplingTab === 'slice') {
        if (shiftActive) {
          if (btnIndex1Based === 7) onStepSlicePadPage?.(-1);
          else if (btnIndex1Based === 8) onStepSlicePadPage?.(1);
          return;
        }
        if (btnIndex1Based === 5) onDropOrSplitSlice?.();
        else if (btnIndex1Based === 6) onRemoveFocusSlice?.();
        else if (btnIndex1Based === 7) onDeleteAllSlices?.();
        else if (btnIndex1Based === 8) onSelectScreenMode('sliceApply');
        return;
      }
      // EDIT tab
      if (btnIndex1Based === 5) onStepSampleEditFunc?.(-1);
      else if (btnIndex1Based === 6) onStepSampleEditFunc?.(1);
      else if (btnIndex1Based === 7) onToggleSampleLoop?.();
      else if (btnIndex1Based === 8) onApplySampleEdit?.();
      return;
    }
    if (screenMode === 'mixer') {
      const groupIds: GroupId[] = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];
      if (controlScope !== 'sound') {
        const gid = groupIds[btnIndex1Based - 1];
        if (gid) {
          if (padActionMode === 'mute') {
            onToggleGroupMute(gid);
          } else if (padActionMode === 'solo') {
            onToggleGroupSolo(gid);
          } else {
            onSelectGroup(gid);
            onSelectControlScope('group');
          }
        }
      } else {
        const soundOffset = selectedPadId >= 8 ? 8 : 0;
        const nextPad = soundOffset + (btnIndex1Based - 1);
        if (nextPad >= 0 && nextPad < 16) {
          if (padActionMode === 'mute') {
            onTogglePadMute(nextPad);
          } else if (padActionMode === 'solo') {
            onTogglePadSolo(nextPad);
          } else {
            onSelectPad(nextPad);
          }
        }
      }
      return;
    }
    if (screenMode === 'select') {
      if (btnIndex1Based === 1) {
        onSelectScreenMode('control');
        if (padActionMode === 'select') onSelectPadActionMode('trigger');
      } else if (btnIndex1Based === 3) onSelectPad((selectedPadId + 15) % 16);
      else if (btnIndex1Based === 4) onSelectPad((selectedPadId + 1) % 16);
      else if (btnIndex1Based === 5) onSelectAllPads();
      else if (btnIndex1Based === 6) onSelectNonePads();
      else if (btnIndex1Based === 8) onToggleMultiSelect();
      return;
    }
    if (screenMode === 'mute') {
      if (btnIndex1Based === 1) {
        onSelectScreenMode('control');
        if (padActionMode === 'mute') onSelectPadActionMode('trigger');
      } else if (btnIndex1Based === 3) onSelectPad((selectedPadId + 15) % 16);
      else if (btnIndex1Based === 4) onSelectPad((selectedPadId + 1) % 16);
      else if (btnIndex1Based === 5) onSetAllPadsMute(false);
      else if (btnIndex1Based === 6) onSetAllPadsMute(true);
      return;
    }
    if (screenMode === 'solo') {
      if (btnIndex1Based === 1) {
        onSelectScreenMode('control');
        if (padActionMode === 'solo') onSelectPadActionMode('trigger');
      } else if (btnIndex1Based === 3) onSelectPad((selectedPadId + 15) % 16);
      else if (btnIndex1Based === 4) onSelectPad((selectedPadId + 1) % 16);
      else if (btnIndex1Based === 5) onSetAllPadsSolo(true);
      else if (btnIndex1Based === 6) onSetAllPadsSolo(false);
      return;
    }
    if (screenMode === 'pattern') {
      if (btnIndex1Based === 1) onSelectScreenMode('control');
      else if (btnIndex1Based === 2) onSelectScreenMode('clip');
      else if (btnIndex1Based === 3) onDoublePattern();
      else if (btnIndex1Based === 4) onDuplicatePadTrack(selectedPadId);
      else if (btnIndex1Based === 5) onCreateScene();
      else if (btnIndex1Based === 6) onClearPadTrack(selectedPadId, false);
      else if (btnIndex1Based === 7) onSelectPad((selectedPadId + 15) % 16);
      else if (btnIndex1Based === 8) onSelectPad((selectedPadId + 1) % 16);
      return;
    }
    if (screenMode === 'duplicate') {
      if (btnIndex1Based === 1) onSelectScreenMode('control');
      else if (btnIndex1Based === 3) onSelectPad((selectedPadId + 15) % 16);
      else if (btnIndex1Based === 4) onSelectPad((selectedPadId + 1) % 16);
      else if (btnIndex1Based === 5) onDuplicatePadTrack(selectedPadId);
      return;
    }
    if (screenMode === 'variation') {
      if (btnIndex1Based === 1) onSelectScreenMode('control');
      else if (btnIndex1Based === 2) onHumanizePad(selectedPadId);
      else if (btnIndex1Based === 3 || btnIndex1Based === 4) {
        const nextRot = (euclidRotation + 1) % 16;
        setEuclidRotation(nextRot);
        onApplyEuclidean(selectedPadId, euclidPulses, 16, nextRot);
      } else if (btnIndex1Based === 5) onSelectPad((selectedPadId + 15) % 16);
      else if (btnIndex1Based === 7) onSelectPad((selectedPadId + 1) % 16);
      else if (btnIndex1Based === 8) onClearPadTrack(selectedPadId, false);
      return;
    }
    if (screenMode === 'browser') {
      if (btnIndex1Based === 4) onSelectScreenMode('control');
      else if (btnIndex1Based === 5) onSelectBrowserIndex(Math.max(0, browserIndex - 1), false);
      else if (btnIndex1Based === 6)
        onSelectBrowserIndex(Math.min(Math.max(0, allInventions.length - 1), browserIndex + 1), false);
      else if (btnIndex1Based === 7) onTriggerPad(selectedPadId, 0.9);
      else if (btnIndex1Based === 8) onSelectBrowserIndex(browserIndex, true);
      return;
    }
    if (screenMode === 'scene') {
      if (btnIndex1Based === 1) onSelectScreenMode('control');
      else if (btnIndex1Based === 4 || btnIndex1Based === 5) onCreateScene();
      else if (btnIndex1Based === 6) onDeleteScene();
      else if (btnIndex1Based === 7) onSelectScene((activeSceneIdx + 15) % 16);
      else if (btnIndex1Based === 8) onSelectScene((activeSceneIdx + 1) % 16);
      return;
    }
    if (screenMode === 'ideas') {
      if (btnIndex1Based === 1) onSetIdeasTab('ideas');
      else if (btnIndex1Based === 2) onSetIdeasTab('scenes');
      else if (btnIndex1Based === 3) onClearPadTrack(selectedPadId, false);
      else if (btnIndex1Based === 4) onDuplicatePadTrack(selectedPadId);
      else if (btnIndex1Based === 5) onCreateScene();
      else if (btnIndex1Based === 6) onDeleteScene();
      else if (btnIndex1Based === 7) onSelectScene((activeSceneIdx + 15) % 16);
      else if (btnIndex1Based === 8) onSelectScene((activeSceneIdx + 1) % 16);
      return;
    }
    if (screenMode === 'file') {
      if (btnIndex1Based === 2) onCreateInvention();
      else if (btnIndex1Based === 3) onSelectScreenMode('saveDialog');
      else if (btnIndex1Based === 4) onNotify('PROJECT SAVED');
      else if (btnIndex1Based === 5) onDuplicateInvention();
      else if (btnIndex1Based === 6) onSelectScreenMode('storage');
      else if (btnIndex1Based === 7) onSelectScreenMode('browser');
      else if (btnIndex1Based === 8) onSelectScreenMode('audioExport');
      return;
    }
    if (screenMode === 'saveDialog') {
      if (btnIndex1Based === 2 || btnIndex1Based === 6) onSelectScreenMode('file');
      else if (btnIndex1Based === 3 || btnIndex1Based === 7) onSelectScreenMode('control');
      else if (btnIndex1Based === 4 || btnIndex1Based === 8) {
        onNotify('PROJECT SAVED');
        onSelectScreenMode('control');
      }
      return;
    }
    if (screenMode === 'audioExport') {
      if (btnIndex1Based === 7) onSelectScreenMode('file');
      else if (btnIndex1Based === 8) onOpenExport();
      return;
    }
    if (screenMode === 'snapshots') {
      if (btnIndex1Based === 2) onUpdateSnapshot(activeSnapshotIdx);
      else if (btnIndex1Based === 3) onDeleteSnapshot(activeSnapshotIdx);
      else if (btnIndex1Based === 4 || btnIndex1Based === 6) onToggleSnapshotBank();
      else if (btnIndex1Based === 5) onSelectSnapshot((activeSnapshotIdx + 15) % 16);
      else if (btnIndex1Based === 7) onSelectSnapshot((activeSnapshotIdx + 1) % 16);
      else if (btnIndex1Based === 8) onSelectScreenMode('control');
      return;
    }
    if (screenMode === 'macroAssign') {
      if (btnIndex1Based === 2) onSetMacroAssignTarget('master');
      else if (btnIndex1Based === 3) onSetMacroAssignTarget('group');
      else if (btnIndex1Based === 4) onSetMacroAssignTarget('sound');
      else if (btnIndex1Based === 5) onSelectMacroIdx((selectedMacroIdx + 7) % 8);
      else if (btnIndex1Based === 6) onNotify('MACRO ASSIGNED');
      else if (btnIndex1Based === 7) onSelectMacroIdx((selectedMacroIdx + 1) % 8);
      else if (btnIndex1Based === 8) onSelectScreenMode('macro');
      return;
    }
    if (screenMode === 'clip') {
      if (btnIndex1Based === 1) onSelectScreenMode('pattern');
      else if (btnIndex1Based === 3) onDoublePattern();
      else if (btnIndex1Based === 4) onDuplicatePadTrack(selectedPadId);
      else if (btnIndex1Based === 5) onCreateScene();
      else if (btnIndex1Based === 6) onClearPadTrack(selectedPadId, false);
      else if (btnIndex1Based === 7) onSetClipStartBars(Math.max(0, clipStartBars - 1));
      else if (btnIndex1Based === 8) onSetClipStartBars(Math.min(7, clipStartBars + 1));
      return;
    }
    if (screenMode === 'loop') {
      if (btnIndex1Based === 4) onUpdateLoopRange({ startBar: 0, lengthBars: 8 });
      else if (btnIndex1Based === 5) onUpdateLoopRange({ enabled: !loopRange.enabled });
      else if (btnIndex1Based === 6) onSelectScreenMode('recmode');
      else if (btnIndex1Based === 8) onUpdateLoopRange({ sceneLoop: !loopRange.sceneLoop });
      return;
    }
    if (screenMode === 'grid') {
      if (btnIndex1Based === 2) onUpdateGridSettings({ mode: 'perform' });
      else if (btnIndex1Based === 3) onUpdateGridSettings({ mode: 'arrange' });
      else if (btnIndex1Based === 4) onUpdateGridSettings({ mode: 'step' });
      else if (btnIndex1Based === 5) onUpdateGridSettings({ quickMode: !gridSettings.quickMode });
      else if (btnIndex1Based === 6) onUpdateGridSettings({ performSubdiv: 'OFF' });
      return;
    }
    if (screenMode === 'navigate') {
      if (btnIndex1Based === 4) onSelectScreenMode('control');
      else if (btnIndex1Based === 7) onSetNavigateZoom(Math.max(50, navigateZoom - 25));
      else if (btnIndex1Based === 8) onSetNavigateZoom(Math.min(200, navigateZoom + 25));
      return;
    }
    if (screenMode === 'patternLength') {
      if (btnIndex1Based === 2) onToggleMetronome();
      else if (btnIndex1Based === 4) onSelectScreenMode('pattern');
      else if (btnIndex1Based === 5) onSetPatternLengthBars(1);
      else if (btnIndex1Based === 6) onSetPatternLengthBars(2);
      else if (btnIndex1Based === 7) onSetPatternLengthBars(4);
      else if (btnIndex1Based === 8) onSetPatternLengthBars(8);
      return;
    }
    if (screenMode === 'recmode') {
      if (btnIndex1Based === 2) onToggleMetronome();
      else if (btnIndex1Based === 4) onSelectScreenMode('control');
      else if (btnIndex1Based === 5) onUpdateRecMode({ countInBars: 0 });
      else if (btnIndex1Based === 6) onUpdateRecMode({ countInBars: 1 });
      else if (btnIndex1Based === 7) onUpdateRecMode({ countInBars: 2 });
      else if (btnIndex1Based === 8) {
        const nextQ: 'off' | 'rec' | 'rec+play' =
          recMode.quantizeInput === 'off'
            ? 'rec'
            : recMode.quantizeInput === 'rec'
            ? 'rec+play'
            : 'off';
        onUpdateRecMode({ quantizeInput: nextQ });
      }
      return;
    }
    if (screenMode === 'stepMod') {
      const curVel = invention.pattern.steps[selectedPadId]?.[stepModStepIdx] || 0.85;
      const curPitch = invention.pattern.pitches?.[selectedPadId]?.[stepModStepIdx] || 0;
      const curProb = invention.pattern.probabilities?.[selectedPadId]?.[stepModStepIdx] ?? 100;
      if (btnIndex1Based === 3) onClearPadTrack(selectedPadId, false);
      else if (btnIndex1Based === 4) onSelectScreenMode('step');
      else if (btnIndex1Based === 5)
        onUpdateStepPLock(selectedPadId, stepModStepIdx, Math.max(0.1, Number((curVel - 0.1).toFixed(2))), curPitch, curProb);
      else if (btnIndex1Based === 6)
        onUpdateStepPLock(selectedPadId, stepModStepIdx, Math.min(1, Number((curVel + 0.1).toFixed(2))), curPitch, curProb);
      else if (btnIndex1Based === 7)
        onUpdateStepPLock(selectedPadId, stepModStepIdx, curVel, curPitch, Math.max(0, curProb - 10));
      else if (btnIndex1Based === 8)
        onUpdateStepPLock(selectedPadId, stepModStepIdx, curVel, curPitch, Math.min(100, curProb + 10));
      return;
    }
    if (screenMode === 'sliceApply') {
      if (btnIndex1Based === 2) onSetSliceApplyMode('single');
      else if (btnIndex1Based === 3) onSetSliceApplyMode('group');
      else if (btnIndex1Based === 7) onSelectScreenMode('sampling');
      else if (btnIndex1Based === 8) {
        onApplySlicesToPads?.();
      }
      return;
    }
    if (screenMode === 'notes') {
      if (btnIndex1Based === 2) onToggleFixedVelocity();
      else if (btnIndex1Based === 3) onTransposeBaseKey(-12);
      else if (btnIndex1Based === 4) onTransposeBaseKey(12);
      else if (btnIndex1Based === 5) onSelectScreenMode('control');
      else if (btnIndex1Based === 7) onTransposeBaseKey(-1);
      else if (btnIndex1Based === 8) onTransposeBaseKey(1);
      return;
    }
    if (screenMode === 'power') {
      if (btnIndex1Based === 5) onSelectScreenMode('settings');
      else if (btnIndex1Based === 6) {
        onNotify('RESTARTING NATIVEOS...');
        onSelectScreenMode('welcome');
      } else if (btnIndex1Based === 7) {
        onNotify('RECOVERY MODE');
        onSelectScreenMode('settings');
      } else if (btnIndex1Based === 8) onNotify('SAFE SHUTDOWN READY');
      return;
    }
    if (screenMode === 'storage') {
      if (btnIndex1Based === 5) onSelectScreenMode('settings');
      else if (btnIndex1Based === 6) onNotify('FORMAT CANCELLED (PROTECTED)');
      else if (btnIndex1Based === 7) onNotify('SD CARD EJECTED');
      else if (btnIndex1Based === 8) onSelectScreenMode('usbStorage');
      return;
    }
    if (screenMode === 'usbStorage') {
      if (btnIndex1Based === 8) onSelectScreenMode('storage');
      return;
    }
    if (screenMode === 'factoryReset') {
      if (btnIndex1Based === 7) onSelectScreenMode('settings');
      else if (btnIndex1Based === 8) {
        onNotify('SETTINGS RESET');
        onSelectScreenMode('control');
      }
      return;
    }
    if (screenMode === 'login') {
      if (btnIndex1Based === 5) onNotify('ENTER CODE AT NATIVE-INSTRUMENTS.COM');
      else if (btnIndex1Based === 6) onSelectScreenMode('settings');
      else if (btnIndex1Based === 7) onRefreshLoginCode();
      else if (btnIndex1Based === 8) {
        onNotify('NATIVE ID ACTIVATED');
        onSelectScreenMode('settings');
      }
      return;
    }
    if (screenMode === 'welcome') {
      if (welcomeSubPage === 'splash') {
        if (btnIndex1Based === 4) onSelectScreenMode('control');
        else if (btnIndex1Based === 8) onSetWelcomeSubPage('wifi');
      } else if (welcomeSubPage === 'wifi') {
        if (btnIndex1Based === 4) onSetWelcomeSubPage('splash');
        else if (btnIndex1Based === 5) onNotify('WIFI SCANNED');
        else if (btnIndex1Based === 6 || btnIndex1Based === 8) onSetWelcomeSubPage('update');
        else if (btnIndex1Based === 7) onToggleWifiConnected();
      } else {
        if (btnIndex1Based === 4) onSetWelcomeSubPage('wifi');
        else if (btnIndex1Based === 8) onSelectScreenMode('control');
      }
      return;
    }
    // Control Mode (including SHIFT-layer Plug-in soft buttons)
    if (shiftActive && modulesVisible) {
      if (btnIndex1Based === 2) onSelectEncoderBank('dsp');
      else if (btnIndex1Based === 3) onSelectScreenMode('browser');
      else if (btnIndex1Based === 5) stepPluginSlot(-1);
      else if (btnIndex1Based === 6) stepPluginSlot(1);
      else if (btnIndex1Based === 7) onTogglePluginBypass();
      else if (btnIndex1Based === 8) {
        onTogglePluginBypass();
        onNotify('SLOT REMOVED');
      }
      return;
    }
    if (btnIndex1Based === 1) onSelectControlScope('master');
    else if (btnIndex1Based === 2) onSelectControlScope('group');
    else if (btnIndex1Based === 3) onSelectControlScope('sound');
    else if (btnIndex1Based === 5) onStepEncoderBank(-1);
    else if (btnIndex1Based === 6) onSelectPad((selectedPadId + 1) % 16);
    else if (btnIndex1Based === 7) onStepEncoderBank(1);
    else if (btnIndex1Based === 8) onSelectScreenMode('browser');
  };

  return (
    <div className="space-y-4">
      {/* 1:1 Anodized Charcoal-Gunmetal Maschine+ (M+) Hardware Unit */}
      <div className={`${starfishActive ? 'max-w-[1380px]' : 'max-w-[1140px]'} mx-auto relative transition-[max-width] duration-200`}>
        {/* Top Master Volume Bar (15% default) & Rear Hardware Jacks */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-2 pb-2">
          <div className="flex items-center gap-3 bg-[#14171C] border border-[#2C313A] rounded-md px-3 py-1.5 no-select">
            <span className="text-[10px] font-mono font-semibold tracking-wider text-[#94A3B8] uppercase">
              Master Volume Bar
            </span>
            <div
              role="slider"
              tabIndex={0}
              aria-label="Master Volume Bar"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={volumePct}
              onPointerDown={(e) => {
                e.currentTarget.setPointerCapture(e.pointerId);
                volDragging.current = true;
                updateVolumeFromPointer(e.clientX, e.currentTarget);
              }}
              onPointerMove={(e) => {
                if (volDragging.current) {
                  updateVolumeFromPointer(e.clientX, e.currentTarget);
                }
              }}
              onPointerUp={(e) => {
                volDragging.current = false;
                e.currentTarget.releasePointerCapture(e.pointerId);
              }}
              onKeyDown={(e) => {
                if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
                  e.preventDefault();
                  onUpdateDspParam('masterVolume', Math.min(100, volumePct + 2));
                } else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
                  e.preventDefault();
                  onUpdateDspParam('masterVolume', Math.max(0, volumePct - 2));
                }
              }}
              title="Drag or click Volume Bar (15% default)"
              className="w-40 sm:w-52 h-4 rounded-[3px] bg-[#07090C] border border-[#262B33] px-1 flex items-center gap-[2px] cursor-ew-resize"
            >
              {Array.from({ length: 20 }).map((_, i) => {
                const lit = volumePct >= ((i + 1) / 20) * 100 - 2;
                const color =
                  i >= 17 ? '#EF4444' : i >= 13 ? '#F59E0B' : '#FF5A1F';
                return (
                  <span
                    key={i}
                    className="flex-1 h-2.5 rounded-[1px] transition-colors"
                    style={{ backgroundColor: lit ? color : '#1B2028' }}
                  />
                );
              })}
            </div>
            <span className="text-xs font-mono font-bold text-white tabular-nums w-9 text-right">
              {volumePct}%
            </span>
          </div>

          {onToggleStarfish && (
            <button
              type="button"
              onClick={onToggleStarfish}
              title={
                starfishActive
                  ? 'Exit Starfish back to Maschine+ (or hold FILE for 2s)'
                  : 'Launch Starfish (starfish_mplus.py simulation on left 272x272 screen)'
              }
              className={`px-3 py-1.5 rounded-md border text-[11px] font-mono font-semibold tracking-wider transition-colors cursor-pointer whitespace-nowrap ${
                starfishActive
                  ? 'bg-[#083344] border-[#22D3EE] text-[#ECFEFF]'
                  : 'bg-[#14171C] hover:bg-[#1E242E] border-[#2C313A] text-[#94A3B8] hover:text-white'
              }`}
            >
              {starfishActive ? 'STARFISH: ON (Hold FILE 2s)' : 'Launch Starfish'}
            </button>
          )}

          <div className="hidden sm:flex items-end gap-44 pr-20 h-2 self-end">
            <div className="w-4 h-2 rounded-t-sm bg-[#1A1D22] border-x border-t border-[#3A404A]" />
            <div className="w-4 h-2 rounded-t-sm bg-[#1A1D22] border-x border-t border-[#3A404A]" />
            <div className="w-4 h-2 rounded-t-sm bg-[#1A1D22] border-x border-t border-[#3A404A]" />
          </div>
        </div>

        <div
          className="rounded-[6px] border border-[#4D535B] shadow-[0_32px_80px_rgba(0,0,0,0.88),inset_0_1px_0_rgba(255,255,255,0.12)] overflow-hidden"
          style={{
            background:
              'linear-gradient(178deg, #43484E 0%, #373B40 42%, #2E3237 78%, #282B30 100%)',
          }}
        >
          {/* ================= UPPER DECK (~20% Left Matrix / ~80% Dual Screen + Knobs) ================= */}
          <div className="p-3.5 sm:p-4 border-b border-[#1A1D22] shadow-[0_1px_0_rgba(255,255,255,0.08)]">
            <div className="grid grid-cols-1 lg:grid-cols-[204px_1fr] gap-3.5 items-stretch">
              {/* TOP-LEFT: Compact 2-Column Mode Buttons + MASCHINE + Wordmark */}
              <div className="flex flex-col justify-between gap-2">
                <div className="bg-[#111317] p-1 rounded-[3px] border border-[#22262C] grid grid-cols-2 gap-1">
                  <button
                    type="button"
                    onClick={() => onSelectControlMode(false)}
                    className={`${mBtn} h-8 ${
                      starfishActive
                        ? 'opacity-30'
                        : screenMode === 'control' && !modulesVisible
                        ? 'border-white/85 bg-[#2A2F37]'
                        : ''
                    }`}
                  >
                    <span className="text-[9px] font-semibold tracking-wider text-[#F1F5F9]">
                      CHANNEL
                    </span>
                    <span className="text-[7px] text-[#8E98A8]">MIDI</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      if (starfishActive) {
                        onStarfishHomePress?.();
                        return;
                      }
                      onSelectControlMode(true);
                    }}
                    title={starfishActive ? 'HOME: Cycle PATCH PERF / PATCH STAGE / GLOBAL MIX' : 'Plug-in'}
                    className={`${mBtn} h-8 ${
                      starfishActive
                        ? starfishState?.page === 'HOME'
                          ? 'border-[#22D3EE] bg-[#0B2A38]'
                          : 'opacity-70 hover:opacity-100'
                        : screenMode === 'control' && modulesVisible
                        ? 'border-white/85 bg-[#2A2F37]'
                        : ''
                    }`}
                  >
                    <span className="text-[9px] font-semibold tracking-wider text-white">
                      PLUG-IN
                    </span>
                    <span className="text-[7px] text-[#A0AAB8]">
                      {starfishActive ? 'Home 1-3' : 'Instance'}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      onSelectScreenMode(screenMode === 'ideas' ? 'control' : 'ideas')
                    }
                    className={`${mBtn} h-11 ${
                      starfishActive
                        ? 'opacity-30'
                        : screenMode === 'ideas'
                        ? 'border-white/80'
                        : ''
                    }`}
                  >
                    <span className="text-[9px] font-semibold tracking-wider text-[#F1F5F9]">
                      IDEAS
                    </span>
                    <span className="text-[7px] text-[#8E98A8]">Song</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      if (starfishActive) {
                        onStarfishOpenMixer?.();
                        return;
                      }
                      onSelectScreenMode(screenMode === 'mixer' ? 'control' : 'mixer');
                    }}
                    title={starfishActive ? 'MIXER: Open Starfish 4-stem mixer (GLO 3/3)' : 'Mixer'}
                    className={`${mBtn} h-11 ${
                      starfishActive
                        ? starfishState?.page === 'GLO' && starfishState?.subPage === 2
                          ? 'border-[#2DD4BF] bg-[#0B2E2B]'
                          : 'opacity-70 hover:opacity-100'
                        : screenMode === 'mixer'
                        ? 'border-white/80'
                        : ''
                    }`}
                  >
                    <span className="text-[9px] font-semibold tracking-wider text-[#F1F5F9]">
                      MIXER
                    </span>
                    {starfishActive && (
                      <span className="text-[7px] text-[#8E98A8]">Stems</span>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      if (starfishActive) {
                        onStarfishToggleBrowser?.();
                        return;
                      }
                      onSelectScreenMode(
                        screenMode === 'browser' ? 'control' : 'browser'
                      );
                    }}
                    title={starfishActive ? 'BROWSER: Toggle Right-Display 4D Preset/Bank/Engine Browser' : 'Browser'}
                    className={`${mBtn} h-11 ${
                      starfishActive
                        ? starfishState?.browserOpen
                          ? 'border-[#22D3EE] bg-[#0B2A38]'
                          : 'opacity-75 hover:opacity-100'
                        : screenMode === 'browser'
                        ? 'border-white/80 bg-[#2A2F37]'
                        : ''
                    }`}
                  >
                    <span className="text-[9px] font-semibold tracking-wider text-[#F1F5F9]">
                      BROWSER
                    </span>
                    <span className="text-[7px] text-[#8E98A8]">
                      {starfishActive ? (starfishState?.browserOpen ? 'Close' : 'Presets') : '+Plug-In'}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      if (starfishActive) {
                        onStarfishOpenPreset?.();
                        return;
                      }
                      onSelectScreenMode(
                        screenMode === 'sampling' ? 'control' : 'sampling'
                      );
                    }}
                    title={starfishActive ? 'STARFISH: Open Preset Menu (or click 4D encoder)' : 'Sampling'}
                    className={`${mBtn} h-11 ${
                      starfishActive
                        ? starfishState?.page === 'PRESET'
                          ? 'border-white/80 bg-[#2A2F37]'
                          : 'opacity-40 hover:opacity-80'
                        : screenMode === 'sampling'
                        ? 'border-white/80 bg-[#2A2F37]'
                        : ''
                    }`}
                  >
                    <span className="text-[9px] font-semibold tracking-wider text-[#F1F5F9]">
                      SAMPLING
                    </span>
                    {starfishActive && (
                      <span className="text-[7px] text-[#8E98A8]">Presets</span>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      if (starfishActive) {
                        if (starfishState?.browserOpen) {
                          onStarfishBrowserCancel?.();
                        } else {
                          onStarfishOctave?.(-1);
                        }
                        return;
                      }
                      if (screenMode === 'settings') onStepSettingsSelection(-1);
                      else if (screenMode === 'padmode')
                        onSetPadParamPage(padParamPage === 0 ? 1 : 0);
                      else if (screenMode === 'sampling' && samplingTab === 'edit')
                        onToggleSampleEditPage?.();
                      else if (
                        screenMode === 'control' ||
                        screenMode === 'macro' ||
                        screenMode === 'mixer' ||
                        screenMode === 'keyboard' ||
                        screenMode === 'chords' ||
                        screenMode === 'repeat'
                      )
                        onStepEncoderBank(-1);
                      else onSelectPad((selectedPadId + 15) % 16);
                    }}
                    aria-label={
                      starfishActive
                        ? starfishState?.browserOpen
                          ? 'Cancel Preset Browser'
                          : 'Starfish Octave Down'
                        : 'Previous'
                    }
                    title={
                      starfishActive
                        ? starfishState?.browserOpen
                          ? 'CANCEL: Restore previous sound (edits and all)'
                          : 'OCT-'
                        : 'Previous'
                    }
                    className={`${mBtn} h-6 items-center justify-center ${
                      starfishActive
                        ? starfishState?.browserOpen
                          ? 'border-[#FBBF24] bg-[#3B2608]'
                          : 'border-[#22D3EE]/50'
                        : ''
                    }`}
                  >
                    <ChevronLeft
                      className={`w-3.5 h-3.5 ${
                        starfishActive && starfishState?.browserOpen
                          ? 'text-[#FDE68A]'
                          : 'text-[#CBD5E1]'
                      }`}
                    />
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      if (starfishActive) {
                        onStarfishOctave?.(1);
                        return;
                      }
                      if (screenMode === 'settings') onStepSettingsSelection(1);
                      else if (screenMode === 'padmode')
                        onSetPadParamPage(padParamPage === 0 ? 1 : 0);
                      else if (screenMode === 'sampling' && samplingTab === 'edit')
                        onToggleSampleEditPage?.();
                      else if (
                        screenMode === 'control' ||
                        screenMode === 'macro' ||
                        screenMode === 'mixer' ||
                        screenMode === 'keyboard' ||
                        screenMode === 'chords' ||
                        screenMode === 'repeat'
                      )
                        onStepEncoderBank(1);
                      else onSelectPad((selectedPadId + 1) % 16);
                    }}
                    aria-label={starfishActive ? 'Starfish Octave Up' : 'Next'}
                    title={starfishActive ? 'OCT+' : 'Next'}
                    className={`${mBtn} h-6 items-center justify-center ${
                      starfishActive ? 'border-[#22D3EE]/50' : ''
                    }`}
                  >
                    <ChevronRight className="w-3.5 h-3.5 text-[#CBD5E1]" />
                  </button>

                  <button
                    type="button"
                    onPointerDown={() => {
                      if (starfishActive) {
                        sfFileDownTimeRef.current = performance.now();
                        onStarfishFileHoldStart?.();
                      }
                    }}
                    onPointerUp={() => {
                      if (starfishActive) {
                        const heldMs = sfFileDownTimeRef.current !== null ? performance.now() - sfFileDownTimeRef.current : 9999;
                        sfFileDownTimeRef.current = null;
                        onStarfishFileHoldEnd?.();
                        if (heldMs < 350) {
                          onStarfishSavePress?.();
                        }
                      }
                    }}
                    onPointerLeave={() => {
                      if (starfishActive) {
                        sfFileDownTimeRef.current = null;
                        onStarfishFileHoldEnd?.();
                      }
                    }}
                    onPointerCancel={() => {
                      if (starfishActive) {
                        sfFileDownTimeRef.current = null;
                        onStarfishFileHoldEnd?.();
                      }
                    }}
                    onClick={() => {
                      if (starfishActive) return;
                      if (shiftActive) {
                        onSelectScreenMode(screenMode === 'power' ? 'control' : 'power');
                      } else {
                        onSelectScreenMode(screenMode === 'file' ? 'control' : 'file');
                      }
                    }}
                    title={
                      starfishActive
                        ? 'Tap FILE: open SAVE (Bank X) · Hold 2s: quit Starfish'
                        : 'FILE (Shift + FILE for Power options)'
                    }
                    className={`${mBtn} h-8 flex-row items-center ${
                      starfishActive && (starfishState?.fileHoldProgress ?? 0) > 0
                        ? 'border-[#F59E0B] bg-[#3B2608]'
                        : starfishActive && starfishState?.page === 'SAVE'
                        ? 'border-[#60A5FA] bg-[#0B223C]'
                        : !starfishActive &&
                          (screenMode === 'file' ||
                            screenMode === 'saveDialog' ||
                            screenMode === 'audioExport' ||
                            screenMode === 'power')
                        ? 'border-white/85 bg-[#2A2F37]'
                        : ''
                    }`}
                  >
                    <div className="flex flex-col">
                      <span className="text-[9px] font-semibold tracking-wider text-[#F1F5F9]">
                        FILE
                      </span>
                      <span className="text-[7px] text-[#8E98A8]">
                        {starfishActive ? 'Save/Quit' : 'Save'}
                      </span>
                    </div>
                    <Power className="w-3.5 h-3.5 text-[#22C55E]" />
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      if (starfishActive) {
                        onStarfishPage?.('GLO');
                        return;
                      }
                      onSelectScreenMode(
                        screenMode === 'settings' ? 'control' : 'settings'
                      );
                    }}
                    title={starfishActive ? 'SETTINGS: Open Starfish GLO (Scale / Tempo / Voice / Mix)' : 'Settings'}
                    className={`${mBtn} h-8 ${
                      starfishActive
                        ? starfishState?.page === 'GLO'
                          ? 'border-[#2DD4BF] bg-[#0B2E2B]'
                          : ''
                        : screenMode === 'settings'
                        ? 'border-[#FF5A1F]'
                        : ''
                    }`}
                  >
                    <span className="text-[9px] font-semibold tracking-wider text-[#F1F5F9]">
                      SETTINGS
                    </span>
                    {starfishActive && (
                      <span className="text-[7px] text-[#8E98A8]">Global</span>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => setAutoWrite((a) => !a)}
                    className={`${mBtn} h-8 ${
                      autoWrite ? 'border-[#FF5A1F]' : ''
                    }`}
                  >
                    <span className="text-[9px] font-semibold tracking-wider text-[#F1F5F9]">
                      AUTO
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      onSelectScreenMode(screenMode === 'macro' ? 'control' : 'macro')
                    }
                    className={`${mBtn} h-8 ${
                      screenMode === 'macro' ? 'border-white/85 bg-[#2A2F37]' : ''
                    }`}
                  >
                    <span className="text-[9px] font-semibold tracking-wider text-[#F1F5F9]">
                      MACRO
                    </span>
                    <span className="text-[7px] text-[#8E98A8]">Set</span>
                  </button>
                </div>

                {/* Brushed Silver MASCHINE + Logo Lockup */}
                <div className="flex items-center justify-between px-0.5 pt-0.5">
                  <div className="text-[15px] font-display font-bold tracking-[0.12em] text-[#D8DEE6]">
                    MASCHINE<span className="text-[#AEB7C2] ml-1">+</span>
                  </div>
                  <button
                    type="button"
                    onClick={onConnectMidi}
                    title={midiStatus}
                    className="flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#181B20] border border-[#2C3139] text-[8px] font-mono text-[#94A3B8] hover:text-white cursor-pointer"
                  >
                    <Usb className="w-2.5 h-2.5 text-[#CBD5E1]" />
                    <span>MIDI</span>
                  </button>
                </div>
              </div>

              {/* TOP-RIGHT: Integrated Black Glass Display Bezel (8 White Soft-Buttons + Dual OLEDs) + 8 Context Encoders */}
              <div className="flex flex-col justify-between gap-2">
                {/* Authentic Flush Black Glass Bezel Housing 8 Soft-Buttons & Both 480x272 Displays */}
                <div className="bg-[#07080A] rounded-[4px] border border-[#1E2228] p-2 sm:p-2.5 shadow-[inset_0_2px_10px_rgba(0,0,0,0.92)]">
                  {/* 8 Frosted White Soft-Buttons aligned flush above Display A & Display B columns */}
                  <div className="grid grid-cols-2 gap-3 px-1 pb-2.5">
                    <div className="grid grid-cols-4 gap-2.5">
                      {starfishActive && starfishState
                        ? STARFISH_TOP_BUTTONS.slice(0, 4).map((pg) => {
                            const isLit = starfishState.page === pg;
                            const isDim =
                              (pg === 'FX' && starfishState.patch.fxEnabled) ||
                              (pg === 'LFO' && starfishState.patch.lfoEnabled);
                            return (
                              <button
                                key={pg}
                                type="button"
                                onClick={() => onStarfishPage?.(pg)}
                                title={`STARFISH: ${pg}`}
                                aria-label={`Starfish button ${pg}`}
                                className={`h-4 rounded-[2px] border transition-all cursor-pointer flex items-center justify-center text-[7px] font-mono font-bold ${
                                  isLit
                                    ? 'bg-white border-white text-[#05070B] shadow-[0_0_12px_rgba(255,255,255,0.7)]'
                                    : isDim
                                    ? 'bg-[#C9CFD8]/80 hover:bg-white border-[#8A929D] text-[#0F172A]'
                                    : 'bg-[#64748B]/45 hover:bg-[#CBD5E1] border-[#475569] text-[#E2E8F0]'
                                }`}
                              >
                                {pg}
                              </button>
                            );
                          })
                        : softButtons.slice(0, 4).map((b, idx) => (
                            <button
                              key={idx}
                              type="button"
                              onClick={() => handleHardwareScreenButton(idx + 1)}
                              title={b.label || `Screen button ${idx + 1}`}
                              aria-label={`Screen button ${idx + 1}: ${b.label || 'Inactive'}`}
                              className={`h-4 rounded-[2px] border transition-all cursor-pointer ${
                                !b.visible
                                  ? 'bg-[#3C414A]/45 border-[#2A2E35] opacity-40'
                                  : b.active
                                  ? 'bg-white border-white shadow-[0_0_12px_rgba(255,255,255,0.65)]'
                                  : 'bg-[#C9CFD8] hover:bg-white border-[#8A929D]'
                              }`}
                            />
                          ))}
                    </div>
                    <div className="grid grid-cols-4 gap-2.5">
                      {starfishActive && starfishState
                        ? STARFISH_TOP_BUTTONS.slice(4, 8).map((pg) => {
                            const isLit = starfishState.page === pg;
                            const isDim =
                              (pg === 'ARP' && starfishState.arpEnabled) ||
                              (pg === 'SEQ' && starfishState.seqEnabled);
                            return (
                              <button
                                key={pg}
                                type="button"
                                onClick={() => onStarfishPage?.(pg)}
                                title={`STARFISH: ${pg}`}
                                aria-label={`Starfish button ${pg}`}
                                className={`h-4 rounded-[2px] border transition-all cursor-pointer flex items-center justify-center text-[7px] font-mono font-bold ${
                                  isLit
                                    ? 'bg-white border-white text-[#05070B] shadow-[0_0_12px_rgba(255,255,255,0.7)]'
                                    : isDim
                                    ? 'bg-[#C9CFD8]/80 hover:bg-white border-[#8A929D] text-[#0F172A]'
                                    : 'bg-[#64748B]/45 hover:bg-[#CBD5E1] border-[#475569] text-[#E2E8F0]'
                                }`}
                              >
                                {pg}
                              </button>
                            );
                          })
                        : softButtons.slice(4, 8).map((b, idx) => (
                            <button
                              key={idx + 4}
                              type="button"
                              onClick={() => handleHardwareScreenButton(idx + 5)}
                              title={b.label || `Screen button ${idx + 5}`}
                              aria-label={`Screen button ${idx + 5}: ${b.label || 'Inactive'}`}
                              className={`h-4 rounded-[2px] border transition-all cursor-pointer ${
                                !b.visible
                                  ? 'bg-[#3C414A]/45 border-[#2A2E35] opacity-40'
                                  : b.active
                                  ? 'bg-white border-white shadow-[0_0_12px_rgba(255,255,255,0.65)]'
                                  : 'bg-[#C9CFD8] hover:bg-white border-[#8A929D]'
                              }`}
                            />
                          ))}
                    </div>
                  </div>

                  {/* Seamless Non-Touch Dual 480x272 OLED Displays (controlled only via physical hardware buttons & encoders) */}
                  <div
                    className="pointer-events-none select-none cursor-default"
                    aria-label="Dual non-touch OLED displays"
                  >
                    {starfishActive && starfishState ? (
                      <StarfishDisplay
                        state={starfishState}
                        activeKeys={starfishActiveKeys}
                        masterVolumePct={volumePct}
                      />
                    ) : (
                    <DualDisplay
                    invention={invention}
                    screenMode={screenMode}
                    modulesVisible={modulesVisible}
                    focusedSlotIdx={focusedSlotIdx}
                    controlScope={controlScope}
                    encoderBank={encoderBank}
                    mixerParamMode={mixerParamMode}
                    padMode={padMode}
                    baseKeyOffset={baseKeyOffset}
                    scaleMode={scaleMode}
                    chordType={chordType}
                    chordPlayMode={chordPlayMode}
                    chordPosition={chordPosition}
                    padParamPage={padParamPage}
                    stepKeyboardMode={stepKeyboardMode}
                    stepGridSubdiv={stepGridSubdiv}
                    stepGridSnap={stepGridSnap}
                    stepShowProbability={stepShowProbability}
                    stepProbabilityLocked={stepProbabilityLocked}
                    eventsSelectMode={eventsSelectMode}
                    noteRepeat={noteRepeat}
                    noteRepeatRate={noteRepeatRate}
                    arpEnabled={arpEnabled}
                    arpGate={arpGate}
                    arpOctaves={arpOctaves}
                    samplingTab={samplingTab}
                    sampleStartPct={sampleStartPct}
                    sampleEndPct={sampleEndPct}
                    sliceSensitivity={sliceSensitivity}
                    activeSampleId={activeSampleId}
                    sampleMeta={sampleMeta}
                    sampleLoopEnabled={sampleLoopEnabled}
                    sampleLoopStartPct={sampleLoopStartPct}
                    sampleLoopEndPct={sampleLoopEndPct}
                    sampleOneShot={sampleOneShot}
                    sampleZoom={sampleZoom}
                    sampleScrollPct={sampleScrollPct}
                    sampleEditFunc={sampleEditFunc}
                    sampleEditPage={sampleEditPage}
                    sliceMode={sliceMode}
                    slices={slices}
                    focusSliceIdx={focusSliceIdx}
                    sliceSplitCount={sliceSplitCount}
                    sliceGridDiv={sliceGridDiv}
                    sliceSnapZeroX={sliceSnapZeroX}
                    slicePreviewPlaying={slicePreviewPlaying}
                    slicePadPage={slicePadPage}
                    fixedVelocity={fixedVelocity}
                    followPlayhead={followPlayhead}
                    activeSceneIdx={activeSceneIdx}
                    sceneCount={sceneCount}
                    ideasTab={ideasTab}
                    shiftActive={shiftActive}
                    pluginBypassed={pluginBypassed}
                    metronomeOn={metronomeOn}
                    snapshots={snapshots}
                    snapshotBank={snapshotBank}
                    activeSnapshotIdx={activeSnapshotIdx}
                    macroAssignments={macroAssignments}
                    selectedMacroIdx={selectedMacroIdx}
                    macroAssignTarget={macroAssignTarget}
                    loopRange={loopRange}
                    gridSettings={gridSettings}
                    recMode={recMode}
                    patternLengthBars={patternLengthBars}
                    clipStartBars={clipStartBars}
                    sliceApplyMode={sliceApplyMode}
                    stepModStepIdx={stepModStepIdx}
                    welcomeSubPage={welcomeSubPage}
                    wifiConnected={wifiConnected}
                    audioExportFormat={audioExportFormat}
                    storageDeviceIdx={storageDeviceIdx}
                    loginCode={loginCode}
                    navigateZoom={navigateZoom}
                    activeGroup={activeGroup}
                    touchStripMode={touchStripMode}
                    quickEditInfo={quickEditInfo}
                    isPlaying={isPlaying}
                    currentStep={currentStep}
                    selectedPadId={selectedPadId}
                    selectedPadIds={selectedPadIds}
                    multiSelect={multiSelect}
                    lastMcpBanner={lastMcpBanner}
                    nativeOs={nativeOs}
                    allInventions={allInventions}
                    browserIndex={browserIndex}
                    paramLayout={paramLayout}
                    softButtons={softButtons}
                    onSelectScreenMode={onSelectScreenMode}
                    onSelectControlScope={onSelectControlScope}
                    onSelectEncoderBank={onSelectEncoderBank}
                    onStepEncoderBank={onStepEncoderBank}
                    onToggleMixerParamMode={onToggleMixerParamMode}
                    onTransposeBaseKey={onTransposeBaseKey}
                    onSetBaseKeyOffset={onSetBaseKeyOffset}
                    onSelectScaleMode={onSelectScaleMode}
                    onSelectChordType={onSelectChordType}
                    onSelectChordPlayMode={onSelectChordPlayMode}
                    onSetChordPosition={onSetChordPosition}
                    onSetPadParamPage={onSetPadParamPage}
                    onToggleStepKeyboardMode={onToggleStepKeyboardMode}
                    onSetStepGridSubdiv={onSetStepGridSubdiv}
                    onToggleStepGridSnap={onToggleStepGridSnap}
                    onToggleStepShowProbability={onToggleStepShowProbability}
                    onToggleStepProbabilityLocked={onToggleStepProbabilityLocked}
                    onToggleEventsSelectMode={onToggleEventsSelectMode}
                    onSelectNoteRepeatRate={onSelectNoteRepeatRate}
                    onToggleArp={onToggleArp}
                    onSetArpGate={onSetArpGate}
                    onSetArpOctaves={onSetArpOctaves}
                    onSelectSamplingTab={onSelectSamplingTab}
                    onSetSampleStartPct={onSetSampleStartPct}
                    onSetSampleEndPct={onSetSampleEndPct}
                    onSetSliceSensitivity={onSetSliceSensitivity}
                    onToggleNoteRepeat={onToggleNoteRepeat}
                    onToggleFixedVelocity={onToggleFixedVelocity}
                    onToggleFollowPlayhead={onToggleFollowPlayhead}
                    onDoublePattern={onDoublePattern}
                    onClearPadTrack={onClearPadTrack}
                    onToggleStep={onToggleStep}
                    onSelectScene={onSelectScene}
                    onCreateScene={onCreateScene}
                    onDeleteScene={onDeleteScene}
                    onSetIdeasTab={onSetIdeasTab}
                    onTogglePluginBypass={onTogglePluginBypass}
                    onSelectSnapshot={onSelectSnapshot}
                    onUpdateSnapshot={onUpdateSnapshot}
                    onDeleteSnapshot={onDeleteSnapshot}
                    onToggleSnapshotBank={onToggleSnapshotBank}
                    onSelectMacroIdx={onSelectMacroIdx}
                    onSetMacroAssignTarget={onSetMacroAssignTarget}
                    onAssignMacro={onAssignMacro}
                    onUpdateLoopRange={onUpdateLoopRange}
                    onUpdateGridSettings={onUpdateGridSettings}
                    onUpdateRecMode={onUpdateRecMode}
                    onSetPatternLengthBars={onSetPatternLengthBars}
                    onSetClipStartBars={onSetClipStartBars}
                    onSetSliceApplyMode={onSetSliceApplyMode}
                    onSetStepModStepIdx={onSetStepModStepIdx}
                    onUpdateStepPLock={onUpdateStepPLock}
                    onSetWelcomeSubPage={onSetWelcomeSubPage}
                    onToggleWifiConnected={onToggleWifiConnected}
                    onSelectAudioExportFormat={onSelectAudioExportFormat}
                    onSelectStorageDevice={onSelectStorageDevice}
                    onRefreshLoginCode={onRefreshLoginCode}
                    onSetNavigateZoom={onSetNavigateZoom}
                    onCreateInvention={onCreateInvention}
                    onDuplicateInvention={onDuplicateInvention}
                    onOpenExport={onOpenExport}
                    onToggleMetronome={onToggleMetronome}
                    onNotify={onNotify}
                    onSelectPad={onSelectPad}
                    onSelectAllPads={onSelectAllPads}
                    onSelectNonePads={onSelectNonePads}
                    onToggleMultiSelect={onToggleMultiSelect}
                    onToggleSelectPad={onToggleSelectPad}
                    onTogglePadMute={onTogglePadMute}
                    onTogglePadSolo={onTogglePadSolo}
                    onSetAllPadsMute={onSetAllPadsMute}
                    onSetAllPadsSolo={onSetAllPadsSolo}
                    onHumanizePad={onHumanizePad}
                    onQuantizePad={onQuantizePad}
                    onDuplicatePadTrack={onDuplicatePadTrack}
                    onApplyVariation={() => {
                      const nextRot = (euclidRotation + 1) % 16;
                      setEuclidRotation(nextRot);
                      onApplyEuclidean(selectedPadId, euclidPulses, 16, nextRot);
                    }}
                    onTriggerPad={(pid, vel) => onTriggerPad(pid, vel)}
                    onSettingsAction={onSettingsAction}
                    onSelectBrowserIndex={onSelectBrowserIndex}
                    onSelectGroup={onSelectGroup}
                    onUpdateDspParam={onUpdateDspParam}
                    onUpdateBpm={onUpdateBpm}
                    onUpdatePad={onUpdatePad}
                    onUpdateGroupVolume={onUpdateGroupVolume}
                    onUpdateGroupPan={onUpdateGroupPan}
                    onUpdateGroupColor={onUpdateGroupColor}
                      onSetWaveform={(wf) => onUpdatePluginConfig({ oscWaveform: wf })}
                    />
                    )}
                  </div>
                </div>

                {/* 8 Metallic Knurled Rotary Encoders (4 under Display A, 4 under Display B — bound 1:1 to ParamBar!) */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 px-3 pt-0.5">
                  <div className="grid grid-cols-4 gap-2">
                    {starfishActive && starfishState
                      ? getStarfishKnobSpecs(starfishState).slice(0, 4).map((k, kIdx) => (
                          <RotaryEncoder
                            key={`sf-k-${kIdx}`}
                            label={k.label}
                            value={k.value}
                            min={k.min}
                            max={k.max}
                            isDiscrete={k.isDiscrete}
                            unit=""
                            displayValue={k.valueText}
                            accentColor="#22D3EE"
                            defaultValue={k.defaultValue ?? k.value}
                            hideLabel={true}
                            onChange={(val) => onStarfishKnobChange?.(kIdx, val)}
                          />
                        ))
                      : paramLayout.slots.slice(0, 4).map((slot) => (
                          <RotaryEncoder
                            key={slot.id}
                            label={slot.label}
                            value={slot.value}
                            min={slot.min}
                            max={slot.max}
                            unit={slot.unit}
                            curve={slot.curve}
                            isDiscrete={slot.isDiscrete}
                            displayValue={slot.valueText}
                            accentColor={slot.color || accent}
                            defaultValue={slot.defaultValue}
                            hideLabel={true}
                            onChange={slot.onChange}
                          />
                        ))}
                  </div>
                  <div className="grid grid-cols-4 gap-2">
                    {starfishActive && starfishState
                      ? getStarfishKnobSpecs(starfishState).slice(4, 8).map((k, kIdx) => {
                          const seqFullGrid =
                            starfishState.page === 'SEQ' &&
                            !starfishState.browserOpen &&
                            starfishState.drumAddonEnabled;
                          return (
                            <RotaryEncoder
                              key={`sf-k-${kIdx + 4}`}
                              label={seqFullGrid ? '' : k.label}
                              value={k.value}
                              min={k.min}
                              max={k.max}
                              isDiscrete={k.isDiscrete}
                              unit=""
                              displayValue={seqFullGrid ? '—' : k.valueText}
                              accentColor={seqFullGrid ? '#334155' : '#38BDF8'}
                              defaultValue={k.defaultValue ?? k.value}
                              hideLabel={true}
                              onChange={(val) => onStarfishKnobChange?.(kIdx + 4, val)}
                            />
                          );
                        })
                      : paramLayout.slots.slice(4, 8).map((slot) => (
                          <RotaryEncoder
                            key={slot.id}
                            label={slot.label}
                            value={slot.value}
                            min={slot.min}
                            max={slot.max}
                            unit={slot.unit}
                            curve={slot.curve}
                            isDiscrete={slot.isDiscrete}
                            displayValue={slot.valueText}
                            accentColor={slot.color || accent}
                            defaultValue={slot.defaultValue}
                            hideLabel={true}
                            onChange={slot.onChange}
                          />
                        ))}
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* ================= LOWER DECK (~35% Left Controls / ~65% Pad Matrix) ================= */}
          <div className="p-3.5 sm:p-4">
            <div className="grid grid-cols-1 lg:grid-cols-[368px_1fr] gap-4 items-stretch">
              {/* BOTTOM-LEFT PERFORMANCE CLUSTER */}
              <div className="flex flex-col justify-between gap-3">
                {/* 1. 4D Push Encoder + VOLUME/SWING/TEMPO + NOTE REPEAT/LOCK */}
                <div className="grid grid-cols-12 gap-2 items-center">
                  {/* 4D Push Encoder (Draggable / Scrollable Rotary + 4-Way Tilt + Push) */}
                  <div className="col-span-5 flex items-center justify-center">
                    <div
                      onWheel={(e) => {
                        e.preventDefault();
                        const step = e.deltaY < 0 ? 1 : -1;
                        setJogAngle((a) => a + step * 18);
                        if (starfishActive) onStarfishSelectDelta?.(step);
                        else on4DRotate(step, e.shiftKey);
                      }}
                      className="relative w-28 h-28 rounded-full bg-[#16191E] border border-[#2B3038] flex items-center justify-center shadow-[inset_0_3px_8px_rgba(0,0,0,0.85)] no-select"
                    >
                      {/* Up / Down / Left / Right discrete 4D tilt targets */}
                      <button
                        type="button"
                        onClick={() => {
                          if (starfishActive) {
                            onStarfishNavTilt?.('up');
                            return;
                          }
                          if (screenMode === 'mixer')
                            onSelectControlScope('group');
                          else if (screenMode === 'browser')
                            onSelectBrowserIndex(browserIndex - 1, false);
                          else if (jogMode !== 'default') on4DRotate(1);
                          else onSelectPad((selectedPadId + 12) % 16);
                        }}
                        aria-label="4D Encoder Up"
                        title={
                          starfishActive
                            ? starfishState?.page === 'SEQ' && !starfishState?.browserOpen
                              ? 'Drum Bus +'
                              : 'Next Engine (ALGO)'
                            : screenMode === 'mixer'
                            ? 'Focus Groups'
                            : screenMode === 'browser'
                            ? 'Previous Preset'
                            : jogMode !== 'default'
                            ? `Increase ${jogMode}`
                            : '4D Up'
                        }
                        className="absolute top-1.5 left-1/2 -translate-x-1/2 w-5 h-3.5 flex items-center justify-center cursor-pointer opacity-45 hover:opacity-100"
                      >
                        <span className="w-1 h-1 rounded-full bg-[#CBD5E1]" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (starfishActive) {
                            onStarfishNavTilt?.('down');
                            return;
                          }
                          if (screenMode === 'mixer')
                            onSelectControlScope('sound');
                          else if (screenMode === 'browser')
                            onSelectBrowserIndex(browserIndex + 1, false);
                          else if (jogMode !== 'default') on4DRotate(-1);
                          else onSelectPad((selectedPadId + 4) % 16);
                        }}
                        aria-label="4D Encoder Down"
                        title={
                          starfishActive
                            ? starfishState?.page === 'SEQ' && !starfishState?.browserOpen
                              ? 'Drum Bus -'
                              : 'Previous Engine (ALGO)'
                            : screenMode === 'mixer'
                            ? 'Focus Sounds'
                            : screenMode === 'browser'
                            ? 'Next Preset'
                            : jogMode !== 'default'
                            ? `Decrease ${jogMode}`
                            : '4D Down'
                        }
                        className="absolute bottom-1.5 left-1/2 -translate-x-1/2 w-5 h-3.5 flex items-center justify-center cursor-pointer opacity-45 hover:opacity-100"
                      >
                        <span className="w-1 h-1 rounded-full bg-[#CBD5E1]" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (starfishActive) {
                            onStarfishNavTilt?.('left');
                            return;
                          }
                          if (screenMode === 'settings') onStepSettingsSelection(-1);
                          else if (jogMode !== 'default') on4DRotate(-1);
                          else if (screenMode === 'mixer') {
                            if (controlScope === 'group') {
                              const ids = GROUP_LAYOUT.map((g) => g.id);
                              const idx = ids.indexOf(activeGroup);
                              onSelectGroup(ids[(idx + ids.length - 1) % ids.length]);
                            } else {
                              onSelectPad((selectedPadId + 15) % 16);
                            }
                          } else if (screenMode === 'control' && modulesVisible) {
                            stepPluginSlot(-1);
                          } else if (screenMode === 'control') {
                            onStepEncoderBank(-1);
                          } else {
                            onSelectPad((selectedPadId + 15) % 16);
                          }
                        }}
                        aria-label="4D Encoder Left"
                        title={
                          starfishActive
                            ? starfishState?.browserOpen
                              ? 'Previous Bank'
                              : starfishState?.page === 'SEQ'
                              ? 'Previous Drum Kit'
                              : '4D Left'
                            : screenMode === 'settings'
                            ? 'Previous Tile'
                            : jogMode !== 'default'
                            ? `Turn down ${jogMode}`
                            : screenMode === 'control' && modulesVisible
                            ? 'Previous Plug-in Slot'
                            : screenMode === 'control'
                            ? 'Previous Parameter Page'
                            : 'Previous Object'
                        }
                        className="absolute left-1.5 top-1/2 -translate-y-1/2 w-3.5 h-5 flex items-center justify-center cursor-pointer opacity-45 hover:opacity-100"
                      >
                        <span className="w-1 h-1 rounded-full bg-[#CBD5E1]" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (starfishActive) {
                            onStarfishNavTilt?.('right');
                            return;
                          }
                          if (screenMode === 'settings') onStepSettingsSelection(1);
                          else if (jogMode !== 'default') on4DRotate(1);
                          else if (screenMode === 'mixer') {
                            if (controlScope === 'group') {
                              const ids = GROUP_LAYOUT.map((g) => g.id);
                              const idx = ids.indexOf(activeGroup);
                              onSelectGroup(ids[(idx + 1) % ids.length]);
                            } else {
                              onSelectPad((selectedPadId + 1) % 16);
                            }
                          } else if (screenMode === 'control' && modulesVisible) {
                            stepPluginSlot(1);
                          } else if (screenMode === 'control') {
                            onStepEncoderBank(1);
                          } else {
                            onSelectPad((selectedPadId + 1) % 16);
                          }
                        }}
                        aria-label="4D Encoder Right"
                        title={
                          starfishActive
                            ? starfishState?.browserOpen
                              ? 'Next Bank'
                              : starfishState?.page === 'SEQ'
                              ? 'Next Drum Kit'
                              : '4D Right'
                            : screenMode === 'settings'
                            ? 'Next Tile'
                            : jogMode !== 'default'
                            ? `Turn up ${jogMode}`
                            : screenMode === 'control' && modulesVisible
                            ? 'Next Plug-in Slot'
                            : screenMode === 'control'
                            ? 'Next Parameter Page'
                            : 'Next Object'
                        }
                        className="absolute right-1.5 top-1/2 -translate-y-1/2 w-3.5 h-5 flex items-center justify-center cursor-pointer"
                      >
                        {/* White 3 o'clock hardware LED dot matching photo */}
                        <span className="w-1.5 h-1.5 rounded-full bg-white shadow-[0_0_5px_#FFFFFF]" />
                      </button>

                      {/* Rotatable & Pushable Matte Black Metallic 4D Center Knob */}
                      <div
                        role="slider"
                        tabIndex={0}
                        aria-label="4D Push Encoder"
                        aria-valuemin={0}
                        aria-valuemax={100}
                        aria-valuenow={activeScopeVolumePct}
                        onPointerDown={(e) => {
                          e.preventDefault();
                          e.currentTarget.setPointerCapture(e.pointerId);
                          setJogDragging(true);
                          jogDragState.current = {
                            active: true,
                            lastX: e.clientX,
                            lastY: e.clientY,
                            accum: 0,
                            totalMoved: 0,
                          };
                        }}
                        onPointerMove={(e) => {
                          if (!jogDragState.current.active) return;
                          const dx = e.clientX - jogDragState.current.lastX;
                          const dy = jogDragState.current.lastY - e.clientY;
                          jogDragState.current.lastX = e.clientX;
                          jogDragState.current.lastY = e.clientY;
                          const deltaPx = dy + dx;
                          jogDragState.current.totalMoved += Math.abs(dx) + Math.abs(dy);
                          jogDragState.current.accum += deltaPx;
                          const stepPx = 8;
                          while (Math.abs(jogDragState.current.accum) >= stepPx) {
                            const dir = jogDragState.current.accum > 0 ? 1 : -1;
                            jogDragState.current.accum -= dir * stepPx;
                            setJogAngle((a) => a + dir * 18);
                            if (starfishActive) onStarfishSelectDelta?.(dir);
                            else on4DRotate(dir, e.shiftKey);
                          }
                        }}
                        onPointerUp={(e) => {
                          if (!jogDragState.current.active) return;
                          const moved = jogDragState.current.totalMoved;
                          jogDragState.current.active = false;
                          setJogDragging(false);
                          e.currentTarget.releasePointerCapture(e.pointerId);
                          if (moved < 5) {
                            // Push 4D Encoder
                            if (starfishActive) {
                              onStarfishSelectPush?.();
                            } else if (screenMode === 'mixer') {
                              onToggleMixerParamMode();
                            } else if (screenMode === 'browser') {
                              onSelectBrowserIndex(browserIndex, true);
                            } else if (screenMode === 'settings') {
                              onSettingsAction(5);
                            } else if (screenMode === 'control' && modulesVisible && focusedSlotIdx === 2) {
                              onSelectScreenMode('browser');
                            } else {
                              onTriggerPad(selectedPadId, 0.92);
                            }
                          }
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'ArrowUp' || e.key === 'ArrowRight') {
                            e.preventDefault();
                            setJogAngle((a) => a + 18);
                            if (starfishActive) onStarfishSelectDelta?.(1);
                            else on4DRotate(1, e.shiftKey);
                          } else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') {
                            e.preventDefault();
                            setJogAngle((a) => a - 18);
                            if (starfishActive) onStarfishSelectDelta?.(-1);
                            else on4DRotate(-1, e.shiftKey);
                          }
                        }}
                        title="Drag or scroll to rotate 4D Encoder · Click to push"
                        className={`w-14 h-14 rounded-full border shadow-[0_4px_12px_rgba(0,0,0,0.85)] cursor-ns-resize flex items-center justify-center transition-colors relative ${
                          jogDragging || jogMode !== 'default'
                            ? 'border-white/80'
                            : 'border-[#3E4550] hover:border-white/60'
                        }`}
                        style={{
                          background:
                            'radial-gradient(circle at 38% 32%, #474D57 0%, #24282E 58%, #111317 100%)',
                        }}
                      >
                        <div
                          className="absolute inset-0 pointer-events-none"
                          style={{ transform: `rotate(${jogAngle}deg)` }}
                        >
                          <span className="block w-[2px] h-2.5 bg-[#E2E8F0]/80 rounded-full mx-auto mt-1" />
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Middle: VOLUME, SWING, TEMPO */}
                  <div className="col-span-4 bg-[#111317] p-1 rounded-[3px] border border-[#22262C] flex flex-col gap-1">
                    <button
                      type="button"
                      onClick={() => {
                        if (starfishActive) {
                          onStarfishOpenMixer?.();
                          return;
                        }
                        onToggleJogMode('volume');
                      }}
                      title={starfishActive ? 'Open Starfish Stem Mixer' : `Control ${controlScope.toUpperCase()} volume with 4D encoder`}
                      className={`${mBtn} h-8 px-1.5 ${
                        !starfishActive && jogMode === 'volume'
                          ? 'border-white bg-[#292F38] shadow-[0_0_8px_rgba(255,255,255,0.2)]'
                          : ''
                      }`}
                    >
                      <div className="flex items-center justify-between w-full">
                        <span className="text-[8px] font-semibold text-[#F1F5F9]">
                          VOLUME
                        </span>
                        <span className="text-[8px] font-mono text-[#CBD5E1] tabular-nums">
                          {starfishActive ? `${volumePct}%` : `${activeScopeVolumePct}%`}
                        </span>
                      </div>
                      <span className="text-[7px] text-[#8E98A8]">
                        {starfishActive
                          ? 'Master'
                          : shiftActive
                          ? '[Velocity]'
                          : controlScope === 'group'
                          ? `Grp ${activeGroup}`
                          : controlScope === 'master'
                          ? 'Master'
                          : `P${selectedPadId + 1} Trk`}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        if (starfishActive) {
                          onStarfishSwingNudge?.();
                          return;
                        }
                        onToggleJogMode('swing');
                      }}
                      title={starfishActive ? 'Tap to cycle Starfish Swing (50–70%)' : 'Swing'}
                      className={`${mBtn} h-8 px-1.5 ${
                        !starfishActive && jogMode === 'swing'
                          ? 'border-white bg-[#292F38] shadow-[0_0_8px_rgba(255,255,255,0.2)]'
                          : ''
                      }`}
                    >
                      <div className="flex items-center justify-between w-full">
                        <span className="text-[8px] font-semibold text-[#F1F5F9]">
                          SWING
                        </span>
                        <span className="text-[8px] font-mono text-[#CBD5E1] tabular-nums">
                          {starfishActive
                            ? `${Math.round(starfishState?.seqSwing ?? 50)}%`
                            : `${Math.round(invention.dspParams.swing)}%`}
                        </span>
                      </div>
                      <span className="text-[7px] text-[#8E98A8]">
                        {starfishActive ? 'Nudge +5%' : '[Position]'}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        if (starfishActive) {
                          onStarfishTapTempo?.();
                          return;
                        }
                        onToggleJogMode('tempo');
                      }}
                      title={starfishActive ? 'Tap TEMPO repeatedly to set Starfish BPM' : 'Master = Song BPM · Group/Sound = Tune (semitones)'}
                      className={`${mBtn} h-8 px-1.5 ${
                        !starfishActive && jogMode === 'tempo'
                          ? 'border-white bg-[#292F38] shadow-[0_0_8px_rgba(255,255,255,0.2)]'
                          : ''
                      }`}
                    >
                      <div className="flex items-center justify-between w-full">
                        <span className="text-[8px] font-semibold text-[#F1F5F9]">
                          TEMPO
                        </span>
                        <span className="text-[8px] font-mono text-[#CBD5E1] tabular-nums">
                          {starfishActive
                            ? (starfishState?.seqBpm ?? 124)
                            : controlScope === 'sound'
                            ? `${(selectedPad.tuneSemis ?? 0) >= 0 ? '+' : ''}${selectedPad.tuneSemis ?? 0}st`
                            : controlScope === 'group'
                            ? (() => {
                                const avg =
                                  invention.pads.reduce((s, p) => s + (p.tuneSemis ?? 0), 0) /
                                  Math.max(1, invention.pads.length);
                                return `${avg >= 0 ? '+' : ''}${avg.toFixed(1)}st`;
                              })()
                            : invention.bpm}
                        </span>
                      </div>
                      <span className="text-[7px] text-[#8E98A8]">
                        {starfishActive
                          ? 'Tap BPM'
                          : controlScope === 'master'
                          ? 'BPM'
                          : controlScope === 'group'
                          ? `Grp ${activeGroup} Tune`
                          : `P${selectedPadId + 1} Tune`}
                      </span>
                    </button>
                  </div>

                  {/* Right: Tall NOTE REPEAT + LOCK */}
                  <div className="col-span-3 bg-[#111317] p-1 rounded-[3px] border border-[#22262C] flex flex-col gap-1 h-full justify-between">
                    <button
                      type="button"
                      onClick={() => {
                        if (starfishActive) {
                          onStarfishToggleArp?.(shiftActive);
                          return;
                        }
                        onToggleNoteRepeat();
                      }}
                      title={
                        starfishActive
                          ? 'NOTE REPEAT: Toggle ARP ON/OFF · Shift + NOTE REPEAT: Toggle ARP Latch'
                          : 'Note Repeat'
                      }
                      className={`${mBtn} flex-1 px-1.5 ${
                        starfishActive
                          ? starfishState?.arpEnabled
                            ? 'border-[#4ADE80] bg-[#0B2E1E] shadow-[0_0_10px_rgba(74,222,128,0.28)]'
                            : ''
                          : noteRepeat || arpEnabled
                          ? 'border-[#FF5A1F]'
                          : ''
                      }`}
                    >
                      <span className="text-[8px] font-semibold text-[#F1F5F9] leading-tight">
                        NOTE REPEAT
                      </span>
                      <span
                        className={`text-[7px] ${
                          starfishActive && starfishState?.arpEnabled
                            ? 'text-[#4ADE80] font-bold'
                            : 'text-[#8E98A8]'
                        }`}
                      >
                        {starfishActive
                          ? starfishState?.arpEnabled
                            ? `${ARP_MODE_NAMES[starfishState.arpMode]} ${ARP_RATE_NAMES[starfishState.arpRate]}${starfishState.arpLatch ? ' L' : ''}`
                            : 'Arp Off'
                          : arpEnabled
                          ? `Arp ${noteRepeatRate}`
                          : noteRepeat
                          ? noteRepeatRate
                          : 'Arp'}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        if (starfishActive) {
                          if (shiftActive) onStarfishSetPadPlayMode?.('snapshots');
                          else onStarfishMemoriseRecall?.();
                          return;
                        }
                        if (shiftActive) {
                          onSelectScreenMode(
                            screenMode === 'snapshots' ? 'control' : 'snapshots'
                          );
                        } else {
                          onToggleLock();
                        }
                      }}
                      title={
                        starfishActive
                          ? 'LOCK: One-tap Memorise / Recall (replaces HOME+SAVE) · Shift+LOCK: Open 8 SCENE Snapshots'
                          : 'Lock'
                      }
                      className={`${mBtn} h-8 px-1.5 ${
                        starfishActive
                          ? starfishState?.memoriseStatus === 'MEMORISED'
                            ? 'border-[#FBBF24] bg-[#3B2608] shadow-[0_0_8px_rgba(251,191,36,0.28)]'
                            : ''
                          : lockActive || screenMode === 'snapshots'
                          ? 'border-white/85 bg-[#292F38]'
                          : ''
                      }`}
                    >
                      <span className="text-[8px] font-semibold text-[#F1F5F9]">
                        LOCK
                      </span>
                      <span
                        className={`text-[7px] ${
                          starfishActive && starfishState?.memoriseStatus === 'MEMORISED'
                            ? 'text-[#FDE68A] font-bold'
                            : 'text-[#8E98A8]'
                        }`}
                      >
                        {starfishActive
                          ? starfishState?.memoriseStatus === 'MEMORISED'
                            ? 'Recall!'
                            : 'Mem / Rcl'
                          : lockActive
                          ? 'Snap On'
                          : 'Ext Lock'}
                      </span>
                    </button>
                  </div>
                </div>

                {/* 2. Touch Strip Section (PITCH / MOD / PERFORM / NOTES + 25 LEDs + Glass Strip) */}
                <div className="bg-[#111317] p-1.5 rounded-[3px] border border-[#22262C] space-y-2 no-select">
                  <div className="grid grid-cols-4 gap-1">
                    {(
                      [
                        { id: 'pitch', label: 'PITCH', sub: '' },
                        { id: 'mod', label: 'MOD', sub: '' },
                        { id: 'perform', label: 'PERFORM', sub: 'FX Select' },
                        { id: 'notes', label: 'NOTES', sub: '' },
                      ] as const
                    ).map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => {
                          if (shiftActive && m.id === 'notes') {
                            onSelectScreenMode(
                              screenMode === 'notes' ? 'control' : 'notes'
                            );
                          } else {
                            onSelectTouchStripMode(m.id);
                          }
                        }}
                        className={`${mBtn} h-7 px-1.5 ${
                          touchStripActive && touchStripMode === m.id
                            ? 'border-white/80'
                            : ''
                        }`}
                      >
                        <span className="text-[8px] font-semibold text-[#F1F5F9]">
                          {m.label}
                        </span>
                        {m.sub && (
                          <span className="text-[7px] text-[#8E98A8] leading-none">
                            {m.sub}
                          </span>
                        )}
                      </button>
                    ))}
                  </div>

                  {/* 25-LED Bar + Recessed Smart Strip */}
                  <div className="bg-[#080A0D] border border-[#1E222A] rounded-[2px] px-1.5 pt-1.5 pb-2 space-y-1.5">
                    <div className="flex justify-between px-0.5">
                      {Array.from({ length: 25 }).map((_, i) => {
                        const lit = touchStripActive && (i / 24) * 100 <= touchStripPct;
                        return (
                          <span
                            key={i}
                            className="w-1 h-1 rounded-full transition-colors"
                            style={{
                              backgroundColor: lit ? accent : '#222832',
                              boxShadow: lit ? `0 0 4px ${accent}` : 'none',
                            }}
                          />
                        );
                      })}
                    </div>

                    <div
                      ref={stripRef}
                      onPointerDown={(e) => {
                        e.currentTarget.setPointerCapture(e.pointerId);
                        stripDragging.current = true;
                        lastStrumZone.current = -1;
                        updateTouchStrip(e.clientX);
                      }}
                      onPointerMove={(e) => {
                        if (stripDragging.current) updateTouchStrip(e.clientX);
                      }}
                      onPointerUp={(e) => {
                        stripDragging.current = false;
                        lastStrumZone.current = -1;
                        e.currentTarget.releasePointerCapture(e.pointerId);
                      }}
                      title="Smart Strip: drag horizontally (click active strip mode button to toggle off)"
                      className="h-5 rounded-[2px] bg-[#0B0D11] cursor-ew-resize relative overflow-hidden"
                    >
                      <div
                        className="absolute inset-y-0 left-0 opacity-20 pointer-events-none"
                        style={{
                          width: `${touchStripPct}%`,
                          backgroundColor: accent,
                        }}
                      />
                    </div>
                  </div>
                </div>

                {/* 3. Group A–H 2x4 Backlit Pads */}
                <div className="bg-[#111317] p-1.5 rounded-[3px] border border-[#22262C] grid grid-cols-4 gap-1.5">
                  {GROUP_LAYOUT.map((grp) => {
                    const sfStemMap: Partial<Record<GroupId, { key: 'synth' | 'arp' | 'chord' | 'drums'; label: string; color: string }>> = {
                      A: { key: 'synth', label: 'SYNTH', color: '#22D3EE' },
                      B: { key: 'arp', label: 'ARP', color: '#38BDF8' },
                      C: { key: 'chord', label: 'CHORD', color: '#A78BFA' },
                      D: { key: 'drums', label: 'DRUMS', color: '#F59E0B' },
                    };
                    const sfStem = starfishActive ? sfStemMap[grp.id] : undefined;
                    if (starfishActive) {
                      const addonOn = Boolean(starfishState?.drumAddonEnabled);
                      const isStarfishHost = grp.id === 'A';
                      const activeStem = addonOn ? sfStem : undefined;
                      const isSfMuted = activeStem && starfishState ? starfishState.stemMutes[activeStem.key] : false;
                      return (
                        <button
                          key={grp.id}
                          type="button"
                          onClick={() => {
                            if (activeStem) onStarfishToggleStem?.(activeStem.key);
                          }}
                          title={
                            isStarfishHost
                              ? addonOn
                                ? 'Group A: Starfish Standalone Overlay (1 FWSC + Drum Add-on)'
                                : 'Group A: Universal FWSC Overlay (pure single-firmware mode)'
                              : activeStem
                              ? `Group ${grp.id}: FREE (click to mute/unmute optional ${activeStem.label} stem)`
                              : `Group ${grp.id}: FREE`
                          }
                          className={`h-9 rounded-[3px] border text-left px-2 py-1 flex flex-col justify-between transition-all duration-75 select-none ${
                            isStarfishHost
                              ? isSfMuted
                                ? 'opacity-50 cursor-pointer'
                                : 'cursor-pointer'
                              : activeStem
                              ? isSfMuted
                                ? 'opacity-35 cursor-pointer'
                                : 'opacity-55 hover:opacity-80 cursor-pointer'
                              : 'opacity-25 cursor-default'
                          }`}
                          style={{
                            background: isStarfishHost
                              ? isSfMuted
                                ? '#2B1618'
                                : 'radial-gradient(circle at 50% 55%, #22D3EED9 0%, #22D3EE88 70%, #22D3EE44 100%)'
                              : '#141920',
                            borderColor: isStarfishHost
                              ? isSfMuted
                                ? '#7F1D1D'
                                : '#FFFFFF'
                              : activeStem && isSfMuted
                              ? '#7F1D1D'
                              : '#262F3B',
                          }}
                        >
                          <div className="flex items-center justify-between w-full">
                            <span
                              className={`text-[9px] font-sans font-bold ${
                                isStarfishHost && !isSfMuted ? 'text-[#090C10]' : 'text-[#94A3B8]'
                              }`}
                            >
                              {grp.id}
                            </span>
                            <span
                              className={`text-[6.5px] font-mono font-bold ${
                                isStarfishHost && !isSfMuted
                                  ? 'text-[#090C10]'
                                  : isSfMuted
                                  ? 'text-[#F87171]'
                                  : 'text-[#64748B]'
                              }`}
                            >
                              {isStarfishHost
                                ? isSfMuted
                                  ? 'M'
                                  : addonOn
                                  ? '1 TRK'
                                  : 'OVLY'
                                : activeStem
                                ? isSfMuted
                                  ? 'M'
                                  : 'FREE'
                                : 'FREE'}
                            </span>
                          </div>
                          <span
                            className={`text-[6.5px] font-mono font-bold leading-none truncate ${
                              isStarfishHost && !isSfMuted ? 'text-[#090C10]' : 'text-[#64748B]'
                            }`}
                          >
                            {isStarfishHost ? 'STARFISH' : activeStem ? `(${activeStem.label})` : '—'}
                          </span>
                        </button>
                      );
                    }
                    const active = activeGroup === grp.id;
                    const grpBank = invention.groupBanks?.[grp.id];
                    const isMuted = Boolean(grpBank?.muted);
                    const isSolo = Boolean(grpBank?.solo);
                    const isGrpFlashing = Boolean(activeGroups[grp.id]);
                    return (
                      <button
                        key={grp.id}
                        type="button"
                        onPointerDown={() => {
                          if (padActionMode === 'mute' || screenMode === 'mute') {
                            onToggleGroupMute(grp.id);
                            return;
                          }
                          if (padActionMode === 'solo' || screenMode === 'solo') {
                            onToggleGroupSolo(grp.id);
                            return;
                          }
                          onHoldGroup(grp.id);
                          onSelectGroup(grp.id);
                        }}
                        onPointerUp={() => onHoldGroup(null)}
                        onPointerLeave={() => onHoldGroup(null)}
                        onPointerCancel={() => onHoldGroup(null)}
                        className={`h-9 rounded-[3px] border text-left px-2 py-1 flex items-start justify-between transition-all duration-75 cursor-pointer select-none ${
                          isMuted ? 'opacity-45' : ''
                        }`}
                        style={{
                          background: isGrpFlashing
                            ? `radial-gradient(circle at 50% 52%, #FFFFFF 0%, ${grp.color}F8 42%, ${grp.color}CC 100%)`
                            : active
                            ? `radial-gradient(circle at 50% 55%, ${grp.color}D9 0%, ${grp.color}99 70%, ${grp.color}66 100%)`
                            : `radial-gradient(circle at 50% 55%, ${grp.color}88 0%, ${grp.color}4A 75%, ${grp.color}2E 100%)`,
                          borderColor: isGrpFlashing || active ? '#FFFFFF' : `${grp.color}80`,
                          boxShadow: isGrpFlashing
                            ? `0 0 18px ${grp.color}CC, 0 0 6px rgba(255,255,255,0.85)`
                            : active
                            ? `0 0 10px ${grp.color}55`
                            : 'none',
                        }}
                      >
                        <span className="text-[10px] font-sans font-bold text-[#090C10]">
                          {grp.id}
                        </span>
                        <span className="text-[8px] font-mono font-bold text-[#090C10]">
                          {isMuted ? 'M' : isSolo ? 'S' : ''}
                        </span>
                      </button>
                    );
                  })}
                </div>

                {/* 4. Bottom-Left Transport Block (2x4) */}
                <div className="bg-[#111317] p-1.5 rounded-[3px] border border-[#22262C] grid grid-cols-4 gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      if (starfishActive) {
                        onStarfishRestart?.();
                        return;
                      }
                      if (shiftActive) {
                        onSelectScreenMode(screenMode === 'loop' ? 'control' : 'loop');
                      } else {
                        onRestart();
                      }
                    }}
                    title={starfishActive ? 'RESTART: Jump Starfish loop to bar 1 beat 1' : 'Restart'}
                    className={`${mBtn} h-8 px-1.5 ${
                      !starfishActive && screenMode === 'loop' ? 'border-white/85 bg-[#2A2F37]' : ''
                    }`}
                  >
                    <span className="text-[8px] font-semibold text-[#F1F5F9]">
                      RESTART
                    </span>
                    <span className="text-[7px] text-[#8E98A8]">
                      {starfishActive ? 'Bar 1.1' : 'Loop'}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      if (starfishActive) {
                        onStarfishErase?.();
                        return;
                      }
                      if (shiftActive) {
                        onToggleReplaceMode?.();
                      } else {
                        onClearPadTrack(selectedPadId, false);
                      }
                    }}
                    title={
                      starfishActive
                        ? 'ERASE: Clear active drum lane (in SEQ) or synth sequence'
                        : 'ERASE: clear pad track · Shift+ERASE: toggle Replace record mode'
                    }
                    className={`${mBtn} h-8 px-1.5 ${
                      !starfishActive && replaceMode ? 'border-[#F59E0B] bg-[#2A2212]' : ''
                    }`}
                  >
                    <span className="text-[8px] font-semibold text-[#F1F5F9]">
                      ERASE
                    </span>
                    <span className={`text-[7px] ${!starfishActive && replaceMode ? 'text-[#F59E0B] font-bold' : 'text-[#8E98A8]'}`}>
                      {starfishActive
                        ? starfishState?.page === 'SEQ'
                          ? `Clr ${DRUM_VOICE_NAMES[starfishState.seqDrumVoice] || 'BD'}`
                          : 'Clr Seq'
                        : replaceMode
                        ? 'Replace ON'
                        : 'Replace'}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      if (starfishActive) {
                        if (shiftActive) onStarfishToggleMetro?.();
                        else onStarfishTapTempo?.();
                        return;
                      }
                      if (shiftActive) {
                        onToggleMetronome();
                      } else {
                        handleTapTempo();
                      }
                    }}
                    title={
                      starfishActive
                        ? 'TAP: Tap tempo BPM · Shift+TAP: Toggle Metronome ON/OFF'
                        : 'TAP: tap tempo · Shift+TAP: toggle Metronome ON/OFF'
                    }
                    className={`${mBtn} h-8 px-1.5 ${
                      (starfishActive ? starfishState?.recMetro : metronomeOn)
                        ? 'border-[#F59E0B] bg-[#2A2212]'
                        : ''
                    }`}
                  >
                    <span className="text-[8px] font-semibold text-[#F1F5F9]">
                      TAP
                    </span>
                    <span className={`text-[7px] ${(starfishActive ? starfishState?.recMetro : metronomeOn) ? 'text-[#F59E0B] font-bold' : 'text-[#8E98A8]'}`}>
                      {(starfishActive ? starfishState?.recMetro : metronomeOn) ? 'Metro ON' : 'Metro'}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      if (shiftActive) {
                        onSelectScreenMode(screenMode === 'grid' ? 'control' : 'grid');
                      } else {
                        onToggleFollowPlayhead();
                      }
                    }}
                    className={`${mBtn} h-8 px-1.5 ${
                      followPlayhead || screenMode === 'grid' ? 'border-white/50' : ''
                    }`}
                  >
                    <span className="text-[8px] font-semibold text-[#F1F5F9]">
                      FOLLOW
                    </span>
                    <span className="text-[7px] text-[#8E98A8]">Grid</span>
                  </button>

                  {/* Bottom Transport Row */}
                  <button
                    type="button"
                    onClick={() => {
                      if (starfishActive) onStarfishTogglePlay?.();
                      else onTogglePlay();
                    }}
                    className={`${mBtn} h-9 px-1.5 justify-center ${
                      (starfishActive
                        ? starfishState?.seqPlaying || (starfishState?.recCountInLeft ?? 0) > 0
                        : isPlaying)
                        ? 'border-[#22C55E]'
                        : ''
                    }`}
                  >
                    <span className="text-[9px] font-bold text-[#22C55E] flex items-center gap-1">
                      <span>▶</span>
                      <span>
                        {starfishActive && (starfishState?.recCountInLeft ?? 0) > 0
                          ? `IN ${starfishState?.recCountInLeft}`
                          : 'PLAY'}
                      </span>
                    </span>
                  </button>

                  <button
                    type="button"
                    onPointerDown={(e) => {
                      if (!starfishActive) return;
                      e.preventDefault();
                      onStarfishRecHoldStart?.();
                    }}
                    onPointerUp={() => {
                      if (!starfishActive) return;
                      onStarfishRecHoldEnd?.(true);
                    }}
                    onPointerLeave={() => {
                      if (!starfishActive) return;
                      onStarfishRecHoldEnd?.(false);
                    }}
                    onPointerCancel={() => {
                      if (!starfishActive) return;
                      onStarfishRecHoldEnd?.(false);
                    }}
                    onClick={() => {
                      if (starfishActive) return;
                      if (shiftActive) {
                        onStartWithCountIn?.();
                      } else {
                        onToggleRecord();
                      }
                    }}
                    title={
                      starfishActive
                        ? starfishState?.page === 'SEQ'
                          ? 'Tap: REC arm/count-in · Hold 1s: clear all SEQ drum lanes'
                          : 'Tap: REC arm/count-in · Hold 1s: clear synth recording & latched ARP'
                        : 'REC: arm overdub/replace · Shift+REC: audible Count-In then record'
                    }
                    className={`${mBtn} relative overflow-hidden h-9 px-1.5 ${
                      starfishActive
                        ? (starfishState?.recHoldProgress ?? 0) > 0
                          ? 'border-[#EF4444] bg-[#3B1111]'
                          : starfishState?.seqRecording
                          ? 'border-[#EF4444] bg-[#2B1717]'
                          : starfishState?.recArmed || (starfishState?.recCountInLeft ?? 0) > 0
                          ? 'border-[#F59E0B] bg-[#2A1F0E]'
                          : ''
                        : isRecording
                        ? 'border-[#EF4444] bg-[#2B1717]'
                        : ''
                    }`}
                  >
                    {starfishActive && (starfishState?.recHoldProgress ?? 0) > 0 && (
                      <div
                        className="absolute inset-y-0 left-0 bg-[#EF4444]/40 pointer-events-none"
                        style={{ width: `${Math.round((starfishState?.recHoldProgress ?? 0) * 100)}%` }}
                      />
                    )}
                    <span
                      className={`relative z-10 text-[9px] font-bold flex items-center gap-1 ${
                        starfishActive && !starfishState?.seqRecording && (starfishState?.recArmed || (starfishState?.recCountInLeft ?? 0) > 0)
                          ? 'text-[#FBBF24]'
                          : 'text-[#EF4444]'
                      }`}
                    >
                      <span>●</span>
                      <span>REC</span>
                    </span>
                    <span className="relative z-10 text-[7px] text-[#8E98A8]">
                      {starfishActive
                        ? (starfishState?.recHoldProgress ?? 0) > 0
                          ? starfishState?.page === 'SEQ'
                            ? 'Clr Drm'
                            : 'Clr Syn'
                          : (starfishState?.recCountInLeft ?? 0) > 0
                          ? `Cnt ${starfishState?.recCountInLeft}`
                          : starfishState?.seqRecording
                          ? 'Rec On'
                          : starfishState?.recArmed
                          ? 'Armed'
                          : 'Hold Clr'
                        : 'Count-in'}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      if (starfishActive) onStarfishStop?.();
                      else onStop();
                    }}
                    title={starfishActive ? 'STOP: Stop playback & panic stuck notes' : 'Stop'}
                    className={`${mBtn} h-9 px-1.5 justify-center`}
                  >
                    <span className="text-[9px] font-bold text-[#F1F5F9] flex items-center gap-1">
                      <span>■</span>
                      <span>STOP</span>
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={onToggleShift}
                    className={`${mBtn} h-9 px-1.5 items-center justify-center ${
                      shiftActive ? 'border-[#F59E0B]' : ''
                    }`}
                  >
                    <span
                      className={`px-1.5 py-0.5 rounded-[2px] text-[8px] font-bold tracking-wider ${
                        shiftActive
                          ? 'bg-[#F59E0B] text-[#05070B]'
                          : 'bg-[#E2E8F0] text-[#05070B]'
                      }`}
                    >
                      SHIFT
                    </span>
                  </button>
                </div>
              </div>

              {/* BOTTOM-RIGHT: 5-Column Pad Deck (1:1 proportions with 4x4 Square Silicone Pads) */}
              <div className="flex flex-col gap-2">
                {/* Top Mode Row */}
                <div className="bg-[#111317] p-1 rounded-[3px] border border-[#22262C] grid grid-cols-5 gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      if (shiftActive) {
                        onToggleSixteenVel();
                      } else if (padMode === '16vel') {
                        onSelectPadMode('kit');
                      } else {
                        onToggleFixedVelocity();
                      }
                    }}
                    className={`${mBtn} h-8 ${
                      fixedVelocity || padMode === '16vel' ? 'border-white/80' : ''
                    }`}
                  >
                    <span className="text-[8px] font-semibold text-[#F1F5F9]">
                      {padMode === '16vel' ? '16 VEL' : 'FIXED VEL'}
                    </span>
                    <span className="text-[7px] text-[#8E98A8]">16 Vel</span>
                  </button>

                  {(
                    [
                      { id: 'kit', label: 'PAD MODE', sfSub: 'Drums', sfRole: 'drums' },
                      { id: 'chromatic', label: 'KEYBOARD', sfSub: 'Keys', sfRole: 'keys' },
                      { id: 'chords', label: 'CHORDS', sfSub: starfishState?.chordsEnabled ? GLO_CHORD_NAMES[starfishState.gloChord] : 'Off', sfRole: 'chords' },
                      { id: 'step', label: 'STEP', sfSub: 'Seq', sfRole: 'step' },
                    ] as const
                  ).map((mode) => {
                    const padPlayMode = starfishState?.padPlayMode ?? 'keys';
                    const isSfLit =
                      starfishActive &&
                      ((mode.sfRole === 'drums' && (padPlayMode === 'drums' || starfishState?.page === 'SEQ')) ||
                        (mode.sfRole === 'keys' && padPlayMode === 'keys' && starfishState?.page !== 'SEQ') ||
                        (mode.sfRole === 'chords' && Boolean(starfishState?.chordsEnabled)) ||
                        (mode.sfRole === 'step' && starfishState?.page === 'SEQ'));
                    return (
                      <button
                        key={mode.id}
                        type="button"
                        onClick={() => {
                          if (starfishActive) {
                            if (mode.sfRole === 'drums') {
                              onStarfishSetPadPlayMode?.('drums');
                            } else if (mode.sfRole === 'keys') {
                              onStarfishSetPadPlayMode?.('keys');
                            } else if (mode.sfRole === 'chords') {
                              onStarfishCycleChords?.();
                            } else if (mode.sfRole === 'step') {
                              onStarfishSetPadPlayMode?.(
                                starfishState?.page === 'SEQ' ? 'keys' : 'drums'
                              );
                            }
                            return;
                          }
                          onSelectPadMode(mode.id);
                        }}
                        title={
                          starfishActive
                            ? mode.sfRole === 'drums'
                              ? 'PAD MODE: Jump to Drums / Step Seq (BD–RS)'
                              : mode.sfRole === 'keys'
                              ? 'KEYBOARD: Play 16 white-key synth / ARP / Chord pads'
                              : mode.sfRole === 'chords'
                              ? 'CHORDS: Cycle live chord voicing (OCT / 5TH / TRIAD / 7TH / SUS4)'
                              : 'STEP: Toggle drum step sequencer on/off'
                            : undefined
                        }
                        className={`${mBtn} h-8 justify-center items-center relative ${
                          starfishActive
                            ? isSfLit
                              ? mode.sfRole === 'chords'
                                ? 'border-t-2 border-t-[#A78BFA] border-[#A78BFA] bg-[#24163B]'
                                : mode.sfRole === 'drums' || mode.sfRole === 'step'
                                ? 'border-t-2 border-t-[#FF9F1C] border-[#FF9F1C] bg-[#332008]'
                                : 'border-t-2 border-t-[#22D3EE] border-[#22D3EE] bg-[#0B2A38]'
                              : ''
                            : padMode === mode.id
                            ? 'border-t-2 border-t-white border-[#3B424D]'
                            : ''
                        }`}
                      >
                        <span className="text-[8.5px] font-semibold text-[#F1F5F9] leading-none">
                          {mode.label}
                        </span>
                        {starfishActive && (
                          <span className="text-[6.5px] text-[#94A3B8] leading-none mt-0.5">
                            {mode.sfSub}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>

                {/* Vertical 8-Button Column + 4x4 Square Silicone Pads */}
                <div className="grid grid-cols-5 gap-2 flex-1">
                  {/* Col 1: 8 Vertical Action Buttons — Real M+ labels outside SEQ, Drum Voices BD..RS inside SEQ */}
                  <div className="bg-[#111317] p-1 rounded-[3px] border border-[#22262C] grid grid-rows-8 gap-1">
                    {starfishActive ? (
                      (starfishState?.page === 'SEQ' && starfishState?.padPlayMode === 'drums') ? (
                        DRUM_VOICE_NAMES.map((voiceName, vIdx) => {
                          const isSelected = starfishState?.seqDrumVoice === vIdx;
                          const vColor = DRUM_VOICE_COLORS[vIdx % DRUM_VOICE_COLORS.length];
                          const hits = starfishState?.drumVoices[vIdx]?.eucHits ?? 0;
                          return (
                            <button
                              key={voiceName}
                              type="button"
                              onClick={() => onStarfishDrumVoiceSelect?.(vIdx)}
                              title={`Select drum voice ${voiceName} — tap the 16 pads to edit steps`}
                              style={{
                                borderColor: isSelected ? vColor : `${vColor}66`,
                                background: isSelected
                                  ? `linear-gradient(90deg, ${vColor}40 0%, ${vColor}18 100%)`
                                  : `linear-gradient(90deg, ${vColor}18 0%, #101620 100%)`,
                                boxShadow: isSelected ? `0 0 12px ${vColor}66, inset 3px 0 0 ${vColor}` : `inset 2px 0 0 ${vColor}88`,
                              }}
                              className={`${mBtn} justify-center items-center transition-all hover:brightness-125`}
                            >
                              <span
                                className="text-[9px] font-mono font-bold tracking-wider"
                                style={{ color: isSelected ? '#FFFFFF' : vColor }}
                              >
                                {voiceName}
                              </span>
                              <span
                                className="text-[6px] font-mono font-semibold"
                                style={{ color: isSelected ? '#F8FAFC' : `${vColor}CC` }}
                              >
                                {hits}/16
                              </span>
                            </button>
                          );
                        })
                      ) : (
                        [
                          {
                            label: 'SCENE',
                            sub: starfishState?.padPlayMode === 'snapshots' ? 'OPEN' : 'Snaps',
                            active: starfishState?.padPlayMode === 'snapshots',
                            color: '#FBBF24',
                            title: 'SCENE: Pads 1–8 Recall S1–S8 · Pads 9–16 Store S1–S8',
                            onClick: () => onStarfishSetPadPlayMode?.('snapshots'),
                          },
                          {
                            label: 'PATTERN',
                            sub: starfishState?.padPlayMode === 'patterns' ? 'OPEN' : `P${(starfishState?.drumPatternIdx ?? 0) + 1}/K${(starfishState?.drumKitIdx ?? 0) + 1}`,
                            active: starfishState?.padPlayMode === 'patterns',
                            color: '#FF9F1C',
                            title: 'PATTERN: Pads 1–8 Pre-Programmed Grooves · Pads 9–16 Drum Kits',
                            onClick: () => onStarfishSetPadPlayMode?.('patterns'),
                          },
                          {
                            label: 'EVENTS',
                            sub: `Arp ${ARP_MODE_NAMES[starfishState?.arpMode ?? 0]}`,
                            active: Boolean(starfishState?.arpEnabled),
                            color: '#4ADE80',
                            title: 'EVENTS: Rotate ARP mode (UP / DOWN / UP-DN / RAND / ORDER)',
                            onClick: () => onStarfishCycleArpMode?.(),
                          },
                          {
                            label: 'VARIATION',
                            sub: 'Mutate',
                            active: false,
                            color: '#A78BFA',
                            title: 'VARIATION: Mutate Euclidean drum groove',
                            onClick: () => onStarfishMutatePattern?.(),
                          },
                          {
                            label: 'DUPLICATE',
                            sub: `Save X${(starfishState?.saveSlot ?? 0) + 1}`,
                            active: starfishState?.page === 'SAVE',
                            color: '#60A5FA',
                            title: 'DUPLICATE: Quick-save patch to User slot (Shift advances slot)',
                            onClick: () => onStarfishQuickSave?.(shiftActive),
                          },
                          {
                            label: 'SELECT',
                            sub: 'Drums',
                            active: false,
                            color: '#22D3EE',
                            title: 'SELECT: Open SEQ Drum Voices (BD–RS)',
                            onClick: () => onStarfishSetPadPlayMode?.('drums'),
                          },
                          {
                            label: 'SOLO',
                            sub: 'DrmOnly',
                            active: Boolean(
                              starfishState?.stemMutes.synth &&
                                starfishState?.stemMutes.arp &&
                                starfishState?.stemMutes.chord &&
                                !starfishState?.stemMutes.drums
                            ),
                            color: '#F59E0B',
                            title: 'SOLO: Isolate Drums stem live',
                            onClick: () => onStarfishSoloDrums?.(),
                          },
                          {
                            label: 'MUTE',
                            sub: starfishState?.stemMutes.drums ? 'Drm Off' : 'Drm On',
                            active: Boolean(starfishState?.stemMutes.drums),
                            color: '#EF4444',
                            title: 'MUTE: Toggle Drums stem mute live',
                            onClick: () => onStarfishToggleStem?.('drums'),
                          },
                        ].map((btn) => (
                          <button
                            key={btn.label}
                            type="button"
                            onClick={btn.onClick}
                            title={btn.title}
                            style={{
                              borderColor: btn.active ? btn.color : undefined,
                              boxShadow: btn.active ? `0 0 10px ${btn.color}55, inset 2px 0 0 ${btn.color}` : undefined,
                            }}
                            className={`${mBtn} justify-center transition-all ${
                              btn.active ? 'bg-[#1D2430]' : 'hover:brightness-115'
                            }`}
                          >
                            <span
                              className="text-[8px] font-semibold leading-none"
                              style={{ color: btn.active ? '#FFFFFF' : '#F1F5F9' }}
                            >
                              {btn.label}
                            </span>
                            <span
                              className="text-[6px] font-mono leading-none mt-0.5 truncate"
                              style={{ color: btn.active ? btn.color : '#8E98A8' }}
                            >
                              {btn.sub}
                            </span>
                          </button>
                        ))
                      )
                    ) : (
                    <>
                    <button
                      type="button"
                      onClick={() => {
                        if (shiftActive) {
                          onSelectScreenMode(
                            screenMode === 'ideas' ? 'control' : 'ideas'
                          );
                        } else {
                          onSelectScreenMode(
                            screenMode === 'scene' ? 'control' : 'scene'
                          );
                        }
                      }}
                      className={`${mBtn} ${
                        screenMode === 'scene'
                          ? 'border-white/85 bg-[#2A2F37]'
                          : ''
                      }`}
                    >
                      <div className="flex items-center justify-between w-full gap-1">
                        <span className="text-[8px] font-semibold text-[#F1F5F9]">
                          SCENE
                        </span>
                        <span className="text-[7px] font-mono text-[#FF5A1F] font-bold">
                          S{activeSceneIdx + 1}
                        </span>
                      </div>
                      <span className="text-[7px] text-[#8E98A8]">Section</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        if (shiftActive) {
                          onSelectScreenMode(
                            screenMode === 'patternLength' ? 'control' : 'patternLength'
                          );
                        } else {
                          onSelectScreenMode(
                            screenMode === 'pattern' ? 'control' : 'pattern'
                          );
                        }
                      }}
                      className={`${mBtn} ${
                        screenMode === 'pattern' ||
                        screenMode === 'patternLength' ||
                        screenMode === 'clip' ||
                        showStepDrawer
                          ? 'border-white/85 bg-[#2A2F37]'
                          : ''
                      }`}
                    >
                      <span className="text-[8px] font-semibold text-[#F1F5F9]">
                        PATTERN
                      </span>
                      <span className="text-[7px] text-[#8E98A8]">Clip</span>
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        onSelectScreenMode(screenMode === 'events' ? 'control' : 'events')
                      }
                      className={`${mBtn} ${
                        screenMode === 'events' ? 'border-white/85 bg-[#2A2F37]' : ''
                      }`}
                    >
                      <span className="text-[8px] font-semibold text-[#F1F5F9]">
                        EVENTS
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        if (shiftActive) {
                          onSelectScreenMode(
                            screenMode === 'navigate' ? 'control' : 'navigate'
                          );
                        } else {
                          onSelectScreenMode(
                            screenMode === 'variation' ? 'control' : 'variation'
                          );
                        }
                      }}
                      className={`${mBtn} ${
                        screenMode === 'variation' || screenMode === 'navigate'
                          ? 'border-white/85 bg-[#2A2F37]'
                          : ''
                      }`}
                    >
                      <span className="text-[8px] font-semibold text-[#F1F5F9]">
                        VARIATION
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        if (shiftActive) onDoublePattern();
                        else
                          onSelectScreenMode(
                            screenMode === 'duplicate' ? 'control' : 'duplicate'
                          );
                      }}
                      className={`${mBtn} ${
                        screenMode === 'duplicate' ? 'border-white/85 bg-[#2A2F37]' : ''
                      }`}
                    >
                      <span className="text-[8px] font-semibold text-[#F1F5F9]">
                        DUPLICATE
                      </span>
                      <span className="text-[7px] text-[#8E98A8]">Double</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        if (screenMode === 'select') {
                          onSelectScreenMode('control');
                          onSelectPadActionMode('trigger');
                        } else {
                          onSelectScreenMode('select');
                          onSelectPadActionMode('select');
                        }
                      }}
                      className={`${mBtn} ${
                        screenMode === 'select' || padActionMode === 'select'
                          ? 'border-white/85 bg-[#2A2F37]'
                          : ''
                      }`}
                    >
                      <span className="text-[8px] font-semibold text-[#F1F5F9]">
                        SELECT
                      </span>
                      {screenMode === 'select' && (
                        <span className="text-[7px] font-mono text-[#FF5A1F] font-bold">
                          {selectedPadIds.length}/16
                        </span>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        if (screenMode === 'solo') {
                          onSelectScreenMode('control');
                          onSelectPadActionMode('trigger');
                        } else {
                          if (screenMode !== 'mixer') onSelectScreenMode('solo');
                          onSelectPadActionMode(
                            padActionMode === 'solo' && screenMode === 'mixer'
                              ? 'trigger'
                              : 'solo'
                          );
                        }
                      }}
                      className={`${mBtn} ${
                        screenMode === 'solo' || padActionMode === 'solo'
                          ? 'border-[#F59E0B] bg-[#2A261B]'
                          : ''
                      }`}
                    >
                      <span className="text-[8px] font-semibold text-[#F1F5F9]">
                        SOLO
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        if (shiftActive) {
                          onChokeAll();
                        } else if (screenMode === 'mute') {
                          onSelectScreenMode('control');
                          onSelectPadActionMode('trigger');
                        } else {
                          if (screenMode !== 'mixer') onSelectScreenMode('mute');
                          onSelectPadActionMode(
                            padActionMode === 'mute' && screenMode === 'mixer'
                              ? 'trigger'
                              : 'mute'
                          );
                        }
                      }}
                      className={`${mBtn} ${
                        screenMode === 'mute' || padActionMode === 'mute'
                          ? 'border-[#EF4444] bg-[#2B1C1C]'
                          : ''
                      }`}
                    >
                      <span className="text-[8px] font-semibold text-[#F1F5F9]">
                        MUTE
                      </span>
                      <span className="text-[7px] text-[#8E98A8]">Choke</span>
                    </button>
                    </>
                    )}
                  </div>

                  {/* Cols 2-5: 4x4 Square Silicone RGB Pads */}
                  <div className="col-span-4 bg-[#111317] p-2 rounded-[3px] border border-[#22262C] grid grid-cols-4 gap-2.5">
                    {PAD_ROWS.flat().map((padId) => {
                      const sfPlayMode = starfishState?.padPlayMode ?? 'keys';
                      const isSfPatterns = starfishActive && sfPlayMode === 'patterns';
                      const isSfSnapshots = starfishActive && sfPlayMode === 'snapshots';
                      const isSfSeq =
                        starfishActive &&
                        !isSfPatterns &&
                        !isSfSnapshots &&
                        (starfishState?.page === 'SEQ' || sfPlayMode === 'drums');
                      const isSfKeys = starfishActive && !isSfPatterns && !isSfSnapshots && !isSfSeq;
                      const sfPattern = isSfPatterns && padId < 8 ? STARFISH_DRUM_PATTERNS[padId] : null;
                      const sfKitIdx = isSfPatterns && padId >= 8 ? padId - 8 : null;
                      const sfPatternActive = Boolean(sfPattern && starfishState?.drumPatternIdx === padId);
                      const sfKitActive = Boolean(sfKitIdx !== null && starfishState?.drumKitIdx === sfKitIdx);
                      const sfSnapIdx = isSfSnapshots ? padId % 8 : 0;
                      const sfSnapIsStore = isSfSnapshots && padId >= 8;
                      const sfSnap = isSfSnapshots ? starfishState?.snapshotSlots[sfSnapIdx] ?? null : null;
                      const sfSnapActive = Boolean(isSfSnapshots && !sfSnapIsStore && starfishState?.activeSnapshotSlot === sfSnapIdx && sfSnap);
                      const sfVoiceIdx = starfishState?.seqDrumVoice ?? 0;
                      const sfVoiceName = DRUM_VOICE_NAMES[sfVoiceIdx] || 'BD';
                      const sfVoiceColor = DRUM_VOICE_COLORS[sfVoiceIdx % DRUM_VOICE_COLORS.length];
                      const sfDrumStepOn = isSfSeq && Boolean(starfishState?.drumVoices[sfVoiceIdx]?.steps[padId]);
                      const sfDrumPlayhead =
                        isSfSeq &&
                        Boolean(starfishState?.seqPlaying) &&
                        ((starfishState?.seqStepIdx ?? 0) % 16) === padId;
                      const sfIsArpLatched =
                        isSfKeys &&
                        Boolean(starfishState?.arpEnabled) &&
                        Boolean(starfishState?.arpLatch) &&
                        Boolean(starfishState?.arpLatchedPads.includes(padId));
                      const sfIsArpFiring =
                        isSfKeys &&
                        Boolean(starfishState?.arpEnabled) &&
                        starfishState?.arpLastPlayedPad === padId;
                      const sfPageAccent = starfishActive
                        ? STARFISH_PAGE_COLORS[starfishState?.page ?? 'HOME'] || '#22D3EE'
                        : '#22D3EE';
                      const isSfKeyLit =
                        isSfKeys && (Boolean(starfishActiveKeys[padId]) || sfIsArpFiring);
                      const sfMidi = isSfKeys
                        ? getWhiteKeyMidi(padId, starfishState?.octave ?? 0)
                        : null;
                      const sfNoteLabel = sfMidi !== null ? midiToNoteName(sfMidi) : '';
                      const isSceneMode = !starfishActive && screenMode === 'scene';
                      const isSlicePadMode = !starfishActive && screenMode === 'sampling' && samplingTab === 'slice';
                      const sliceList = slices && slices.length > 0 ? slices : [{ id: 1, start: 0, end: 1 }];
                      const mappedSliceIdx = padId + (slicePadPage ?? 0) * 16;
                      const hasSlice = isSlicePadMode && mappedSliceIdx < sliceList.length;
                      const isFocusSlice = isSlicePadMode && mappedSliceIdx === (focusSliceIdx ?? 0);
                      const isNextLazyChopPad =
                        isSlicePadMode &&
                        Boolean(slicePreviewPlaying) &&
                        mappedSliceIdx === sliceList.length;
                      const isSceneExisting = padId < sceneCount;
                      const isSceneActive = isSceneMode && activeSceneIdx === padId;
                      const sceneColor =
                        GROUP_LAYOUT[padId % GROUP_LAYOUT.length].color;

                      const isFocusedSoundMode =
                        padMode === 'chromatic' ||
                        padMode === 'chords' ||
                        padMode === '16vel';
                      const pad = invention.pads[padId];
                      const displayPad = isFocusedSoundMode
                        ? selectedPad
                        : padMode === 'step'
                        ? selectedPad
                        : pad;
                      const padColor = isSfPatterns
                        ? sfPattern
                          ? sfPattern.color
                          : '#38BDF8'
                        : isSfSnapshots
                        ? sfSnapIsStore
                          ? '#F97316'
                          : sfSnap
                          ? '#FBBF24'
                          : '#475569'
                        : isSfSeq
                        ? sfVoiceColor
                        : starfishActive
                        ? sfIsArpFiring
                          ? '#4ADE80'
                          : sfIsArpLatched
                          ? '#34D399'
                          : isSfKeyLit
                          ? '#22D3EE'
                          : sfPageAccent
                        : isSceneMode
                        ? sceneColor
                        : isSlicePadMode
                        ? hasSlice
                          ? '#F97316'
                          : isNextLazyChopPad
                          ? '#22C55E'
                          : '#334155'
                        : displayPad.color || '#EF4444';
                      const isFlashing = isSfPatterns
                        ? sfPatternActive || sfKitActive
                        : isSfSnapshots
                        ? sfSnapActive
                        : isSfSeq
                        ? sfDrumPlayhead || sfDrumStepOn
                        : starfishActive
                        ? isSfKeyLit || sfIsArpFiring || sfIsArpLatched
                        : !isSceneMode && Boolean(activePads[padId]);
                      const isMultiSelected =
                        !starfishActive &&
                        (screenMode === 'select' || padActionMode === 'select') &&
                        selectedPadIds.includes(padId);
                      const isSelected = isSfPatterns
                        ? sfPatternActive || sfKitActive
                        : isSfSnapshots
                        ? sfSnapActive
                        : starfishActive
                        ? isSfSeq && sfDrumPlayhead
                        : isSceneMode
                        ? isSceneActive
                        : screenMode === 'select' || padActionMode === 'select'
                        ? isMultiSelected
                        : padMode === 'kit'
                        ? selectedPadId === padId
                        : false;

                      const keyInfo =
                        !starfishActive && !isSceneMode && padMode === 'chromatic'
                          ? getKeyboardPadNote(padId, baseKeyOffset, scaleMode)
                          : null;
                      const chordInfo =
                        !starfishActive && !isSceneMode && padMode === 'chords'
                          ? getChordPadInfo(
                              padId,
                              baseKeyOffset,
                              scaleMode,
                              chordType
                            )
                          : null;
                      const isRootPad = Boolean(
                        keyInfo?.isRoot || chordInfo?.isRoot
                      );

                      const stepVel = selectedSteps[padId] || 0;
                      const isStepActive =
                        !starfishActive && !isSceneMode && padMode === 'step' && stepVel > 0;
                      const isStepPlayhead =
                        !starfishActive &&
                        !isSceneMode &&
                        padMode === 'step' &&
                        isPlaying &&
                        currentStep === padId;

                      const lit =
                        isSceneActive || isMultiSelected || isFlashing || isStepActive;

                      const sfBeatPad = padId % 4 === 0;
                      const padBg = isSfPatterns
                        ? sfPatternActive || sfKitActive
                          ? `radial-gradient(circle at 50% 52%, #FFFFFF 0%, ${padColor}F5 46%, ${padColor}CC 100%)`
                          : `radial-gradient(circle at 50% 52%, ${padColor}52 0%, ${padColor}22 65%, #0E131B 100%)`
                        : isSfSnapshots
                        ? sfSnapActive
                          ? 'radial-gradient(circle at 50% 52%, #FFFFFF 0%, #FBBF24F5 46%, #D97706CC 100%)'
                          : sfSnapIsStore
                          ? 'radial-gradient(circle at 50% 52%, #FB923C42 0%, #7C2D1228 65%, #0E131B 100%)'
                          : sfSnap
                          ? 'radial-gradient(circle at 50% 52%, #FBBF2458 0%, #92400E33 65%, #0E131B 100%)'
                          : 'radial-gradient(circle at 50% 52%, #1E242E 0%, #141820 75%, #0E1117 100%)'
                        : isSfSeq
                        ? sfDrumPlayhead
                          ? `radial-gradient(circle at 50% 52%, #FFFFFF 0%, ${sfVoiceColor}F5 48%, ${sfVoiceColor}BB 100%)`
                          : sfDrumStepOn
                          ? `radial-gradient(circle at 50% 52%, ${sfVoiceColor}FF 0%, ${sfVoiceColor}CC 58%, ${sfVoiceColor}99 100%)`
                          : sfBeatPad
                          ? `radial-gradient(circle at 50% 52%, ${sfVoiceColor}2A 0%, #171D26 70%, #10141B 100%)`
                          : 'radial-gradient(circle at 50% 52%, #1E242E 0%, #141820 75%, #0E1117 100%)'
                        : starfishActive
                        ? sfIsArpFiring
                          ? 'radial-gradient(circle at 50% 52%, #FFFFFF 0%, #4ADE80F5 42%, #059669CC 100%)'
                          : isSfKeyLit
                          ? `radial-gradient(circle at 50% 52%, #FFFFFF 0%, ${sfPageAccent}F5 42%, ${sfPageAccent}BB 100%)`
                          : sfIsArpLatched
                          ? 'radial-gradient(circle at 50% 52%, #A7F3D0 0%, #10B981AA 52%, #065F4688 100%)'
                          : `radial-gradient(circle at 50% 52%, ${sfPageAccent}38 0%, ${sfPageAccent}18 62%, #0F172A99 100%)`
                        : isSceneMode
                        ? isSceneActive
                          ? `radial-gradient(circle at 50% 52%, #FFFFFF 0%, ${sceneColor}F5 40%, ${sceneColor}BB 100%)`
                          : isSceneExisting
                          ? `radial-gradient(circle at 50% 52%, ${sceneColor}B0 0%, ${sceneColor}6E 62%, ${sceneColor}42 100%)`
                          : `radial-gradient(circle at 50% 52%, #242933 0%, #171A21 75%, #111318 100%)`
                        : isSlicePadMode
                        ? isFocusSlice || isFlashing
                          ? `radial-gradient(circle at 50% 52%, #FFFFFF 0%, ${padColor}F5 40%, ${padColor}CC 100%)`
                          : isNextLazyChopPad
                          ? `radial-gradient(circle at 50% 52%, #DCFCE7 0%, #22C55ECC 55%, #15803DAA 100%)`
                          : hasSlice
                          ? `radial-gradient(circle at 50% 52%, #FDBA74CC 0%, #F9731688 60%, #9A341255 100%)`
                          : `radial-gradient(circle at 50% 52%, #242933 0%, #171A21 75%, #111318 100%)`
                        : padMode === 'step'
                        ? isStepPlayhead
                          ? `radial-gradient(circle at 50% 52%, #FFFFFF 0%, ${padColor}EE 52%, ${padColor}AA 100%)`
                          : isStepActive
                          ? `radial-gradient(circle at 50% 52%, ${padColor}FF 0%, ${padColor}CC 60%, ${padColor}99 100%)`
                          : `radial-gradient(circle at 50% 52%, #242933 0%, #171A21 75%, #111318 100%)`
                        : lit
                        ? `radial-gradient(circle at 50% 52%, #FFFFFF 0%, ${padColor}FA 38%, ${padColor}CC 100%)`
                        : isRootPad
                        ? `radial-gradient(circle at 50% 52%, #FFF7ED 0%, ${padColor}E0 52%, ${padColor}88 100%)`
                        : `radial-gradient(circle at 50% 52%, ${padColor}9E 0%, ${padColor}5E 62%, ${padColor}38 100%)`;

                      const padBorder = isSfPatterns
                        ? sfPatternActive || sfKitActive
                          ? '#FFFFFF'
                          : `${padColor}88`
                        : isSfSnapshots
                        ? sfSnapActive
                          ? '#FFFFFF'
                          : sfSnapIsStore
                          ? '#F9731688'
                          : sfSnap
                          ? '#FBBF2488'
                          : '#272D38'
                        : isSfSeq
                        ? sfDrumPlayhead
                          ? '#FFFFFF'
                          : sfDrumStepOn
                          ? '#FFF7EDCC'
                          : sfBeatPad
                          ? `${sfVoiceColor}66`
                          : '#272D38'
                        : starfishActive
                        ? sfIsArpFiring || isSfKeyLit
                          ? '#FFFFFF'
                          : sfIsArpLatched
                          ? '#6EE7B7'
                          : `${sfPageAccent}66`
                        : isSceneMode
                        ? isSceneActive
                          ? '#FFFFFF'
                          : isSceneExisting
                          ? `${sceneColor}88`
                          : '#2B313C'
                        : isMultiSelected || isStepPlayhead || lit
                        ? '#FFFFFF'
                        : isRootPad || isSelected
                        ? '#F8FAFC'
                        : padMode === 'step'
                        ? '#2B313C'
                        : `${padColor}7A`;

                      return (
                        <button
                          key={padId}
                          type="button"
                          onPointerDown={(e) => {
                            e.preventDefault();
                            stopNoteRepeat();
                            if (starfishActive) {
                              onStarfishPadDown?.(padId);
                              return;
                            }
                            if (isSceneMode) {
                              onSelectScene(padId);
                              return;
                            }
                            onHoldPad(padId);
                            const isShift = shiftActive || e.shiftKey;

                            if (
                              isShift &&
                              padActionMode === 'trigger' &&
                              padMode !== 'step'
                            ) {
                              onPadShiftAction(padId);
                              return;
                            }

                            if (screenMode === 'select' || padActionMode === 'select') {
                              onToggleSelectPad(padId);
                              return;
                            }
                            if (padActionMode === 'mute') {
                              onTogglePadMute(padId);
                              return;
                            }
                            if (padActionMode === 'solo') {
                              onTogglePadSolo(padId);
                              return;
                            }

                            if (padMode === 'step') {
                              if (isShift) {
                                onSetStepModStepIdx(padId);
                                onSelectScreenMode('stepMod');
                                return;
                              }
                              onToggleStep(selectedPadId, padId);
                              return;
                            }

                            // ONLY select the tapped pad in normal kit Pad Mode (never in Keyboard, Chords, 16Vel, Step, or live Slice mode!)
                            if (padMode === 'kit' && !isSlicePadMode) {
                              onSelectPad(padId);
                            }

                            const vel = fixedVelocity ? 1.0 : 0.92;
                            let arpCounter = 0;
                            onTriggerPad(padId, vel, arpCounter++);
                            if (noteRepeat) {
                              const intervalMs = getNoteRepeatIntervalMs(
                                invention.bpm,
                                noteRepeatRate
                              );
                              repeatTimerRef.current = window.setInterval(() => {
                                onTriggerPad(padId, vel, arpCounter++);
                              }, intervalMs);
                            }
                          }}
                          onPointerUp={() => {
                            if (starfishActive) {
                              onStarfishPadUp?.(padId);
                              return;
                            }
                            onHoldPad(null);
                            stopNoteRepeat();
                          }}
                          onPointerLeave={() => {
                            if (starfishActive) {
                              onStarfishPadUp?.(padId);
                              return;
                            }
                            onHoldPad(null);
                            stopNoteRepeat();
                          }}
                          onPointerCancel={() => {
                            if (starfishActive) {
                              onStarfishPadUp?.(padId);
                              return;
                            }
                            onHoldPad(null);
                            stopNoteRepeat();
                          }}
                          className={`aspect-square rounded-[4px] border text-left p-2 flex flex-col justify-between transition-all duration-75 cursor-pointer select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white ${
                            isSelected || isStepPlayhead ? 'ring-1 ring-white/95' : ''
                          } ${!isSceneMode && padMode === 'kit' && pad.muted ? 'opacity-40' : ''}`}
                          style={{
                            background: padBg,
                            borderColor: padBorder,
                            boxShadow:
                              isStepPlayhead || lit
                                ? `0 0 18px ${padColor}88`
                                : 'inset 0 1px 0 rgba(255,255,255,0.2)',
                          }}
                        >
                          <div className="flex items-start justify-between w-full gap-1">
                            <span
                              className={`text-[9px] font-sans font-semibold leading-tight truncate ${
                                isSfPatterns
                                  ? sfPatternActive || sfKitActive
                                    ? 'text-[#05070B]'
                                    : 'text-[#E2E8F0]'
                                  : isSfSnapshots
                                  ? sfSnapActive
                                    ? 'text-[#05070B]'
                                    : sfSnapIsStore
                                    ? 'text-[#FDBA74]'
                                    : sfSnap
                                    ? 'text-[#FDE68A]'
                                    : 'text-[#64748B]'
                                  : (isSceneMode && !isSceneExisting && !isSceneActive) ||
                                    (!isSceneMode &&
                                      padMode === 'step' &&
                                      !isStepActive &&
                                      !isStepPlayhead)
                                  ? 'text-[#64748B]'
                                  : 'text-[#111317]/85'
                              }`}
                            >
                              {isSfPatterns ? (
                                sfPattern ? `GROOVE ${sfPattern.id}` : `KIT K${(sfKitIdx ?? 0) + 1}`
                              ) : isSfSnapshots ? (
                                sfSnapIsStore ? `STORE S${sfSnapIdx + 1}` : `RECALL S${sfSnapIdx + 1}`
                              ) : isSfSeq ? (
                                `STEP ${padId + 1}`
                              ) : starfishActive ? (
                                starfishState?.chordsEnabled ? `CHD ${padId + 1}` : `KEY ${padId + 1}`
                              ) : isSceneMode
                                ? `Pad ${padId + 1}`
                                : padMode === 'step'
                                ? `Step ${padId + 1}`
                                : PAD_SHIFT_LEGENDS[padId]}
                            </span>
                            <div className="flex items-center gap-1 text-[9px] font-mono font-bold text-[#111317]/85 shrink-0">
                              {(sfPatternActive || sfKitActive || sfSnapActive) && (
                                <span className="text-[#05070B]">●</span>
                              )}
                              {isSfSeq && sfDrumStepOn && (
                                <span className="text-[#05070B]">●</span>
                              )}
                              {isSfKeys && sfIsArpLatched && (
                                <span className={sfIsArpFiring ? 'text-[#05070B]' : 'text-[#D1FAE5]'}>◆</span>
                              )}
                              {!starfishActive && !isSceneMode && padMode === 'kit' && pad.muted && (
                                <span>M</span>
                              )}
                              {!starfishActive && !isSceneMode && padMode === 'kit' && pad.solo && (
                                <span>S</span>
                              )}
                              {!starfishActive && (isRootPad || isSceneActive) && (
                                <span className="text-[#05070B]">●</span>
                              )}
                            </div>
                          </div>

                          <div className="w-full flex items-end justify-between">
                            <span
                              className={`text-[10px] font-sans font-bold truncate ${
                                isSfPatterns
                                  ? sfPatternActive || sfKitActive
                                    ? 'text-[#04131A]'
                                    : 'text-[#F8FAFC]'
                                  : isSfSnapshots
                                  ? sfSnapActive
                                    ? 'text-[#04131A]'
                                    : sfSnapIsStore
                                    ? 'text-[#FFEDD5]'
                                    : sfSnap
                                    ? 'text-[#FEF3C7]'
                                    : 'text-[#64748B]'
                                  : isSfSeq
                                  ? sfDrumPlayhead || sfDrumStepOn
                                    ? 'text-[#0A0C10]'
                                    : 'text-[#94A3B8]'
                                  : starfishActive
                                  ? isSfKeyLit || sfIsArpFiring
                                    ? 'text-[#04131A]'
                                    : sfIsArpLatched
                                    ? 'text-[#ECFDF5]'
                                    : 'text-[#E2E8F0]'
                                  : (isSceneMode && !isSceneExisting && !isSceneActive) ||
                                    (!isSceneMode &&
                                      padMode === 'step' &&
                                      !isStepActive &&
                                      !isStepPlayhead)
                                  ? 'text-[#94A3B8]'
                                  : 'text-[#0A0C10]/90'
                              }`}
                            >
                              {isSfPatterns
                                ? sfPattern
                                  ? sfPattern.name
                                  : DRUM_KIT_NAMES[sfKitIdx ?? 0]
                                : isSfSnapshots
                                ? sfSnapIsStore
                                  ? 'SAVE HERE'
                                  : sfSnap
                                  ? sfSnap.name.split(' ')[0]
                                  : 'EMPTY'
                                : isSfSeq
                                ? sfDrumStepOn || sfDrumPlayhead
                                  ? sfVoiceName
                                  : sfBeatPad
                                  ? '•'
                                  : ''
                                : starfishActive
                                ? sfNoteLabel
                                : isSceneMode
                                ? isSceneExisting
                                  ? `Scene ${padId + 1}`
                                  : '+'
                                : isSlicePadMode
                                ? hasSlice
                                  ? `Slice ${mappedSliceIdx + 1}`
                                  : isNextLazyChopPad
                                  ? 'CHOP!'
                                  : ''
                                : keyInfo
                                ? keyInfo.noteName
                                : chordInfo
                                ? chordInfo.chordName
                                : padMode === '16vel'
                                ? `${Math.round(((padId + 1) / 16) * 100)}%`
                                : padMode === 'step'
                                ? isStepActive
                                  ? `${Math.round(stepVel * 100)}%`
                                  : '—'
                                : pad.label}
                            </span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Collapsible 16-Step Sequencer & Euclidean Companion Strip */}
      {showStepDrawer && (
        <div className="max-w-[1140px] mx-auto bg-[#14171C] border border-[#2C313A] rounded-xl p-4">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
            <div className="flex items-center gap-3">
              <h3 className="text-sm font-semibold text-white">
                Step Sequencer · Pad {selectedPad.id + 1}: {selectedPad.label}
              </h3>
              <span className="text-xs text-[#94A3B8] font-mono">
                Group {activeGroup} · Action: {padActionMode.toUpperCase()}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <label className="flex items-center gap-2 text-xs text-[#CBD5E1]">
                <span>Pulses</span>
                <input
                  type="range"
                  min={1}
                  max={16}
                  value={euclidPulses}
                  onChange={(e) => setEuclidPulses(Number(e.target.value))}
                  className="w-20 accent-[#FF5A1F] cursor-pointer"
                />
                <span className="font-mono tabular-nums w-5 text-right">
                  {euclidPulses}
                </span>
              </label>

              <label className="flex items-center gap-2 text-xs text-[#CBD5E1]">
                <span>Rot</span>
                <input
                  type="range"
                  min={0}
                  max={15}
                  value={euclidRotation}
                  onChange={(e) => setEuclidRotation(Number(e.target.value))}
                  className="w-16 accent-[#FF5A1F] cursor-pointer"
                />
                <span className="font-mono tabular-nums w-4 text-right">
                  {euclidRotation}
                </span>
              </label>

              <button
                type="button"
                onClick={() =>
                  onApplyEuclidean(
                    selectedPadId,
                    euclidPulses,
                    16,
                    euclidRotation
                  )
                }
                className="px-3 py-1.5 rounded bg-[#222730] hover:bg-[#2E3540] border border-[#3B424D] text-xs font-medium text-white transition-colors cursor-pointer whitespace-nowrap"
              >
                Apply E({euclidPulses},16)
              </button>

              <button
                type="button"
                onClick={() => onClearPadTrack(selectedPadId, false)}
                className="flex items-center gap-1 px-2.5 py-1.5 rounded bg-[#1A1E24] hover:bg-[#252A33] text-xs font-medium text-[#94A3B8] hover:text-white transition-colors cursor-pointer whitespace-nowrap"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Clear Track</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-8 sm:grid-cols-16 gap-1.5">
            {selectedSteps.map((vel, stepIdx) => {
              const active = vel > 0;
              const isNow =
                followPlayhead && isPlaying && currentStep === stepIdx;
              const isDownbeat = stepIdx % 4 === 0;

              return (
                <button
                  key={stepIdx}
                  type="button"
                  onClick={() => onToggleStep(selectedPadId, stepIdx)}
                  className={`h-11 rounded border flex flex-col items-center justify-between py-1.5 transition-colors cursor-pointer ${
                    isNow ? 'ring-1 ring-white' : ''
                  }`}
                  style={{
                    backgroundColor: active
                      ? `${selectedPad.color}33`
                      : isDownbeat
                      ? '#1B1F27'
                      : '#0F1216',
                    borderColor: isNow
                      ? '#FFFFFF'
                      : active
                      ? selectedPad.color
                      : '#2A303B',
                  }}
                  aria-label={`Step ${stepIdx + 1} ${active ? 'active' : 'off'}`}
                >
                  <span className="text-[10px] font-mono text-[#7E8A9B] tabular-nums">
                    {stepIdx + 1}
                  </span>
                  <span
                    className="w-3 h-1.5 rounded-xs"
                    style={{
                      backgroundColor: active ? selectedPad.color : '#262B35',
                    }}
                  />
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
