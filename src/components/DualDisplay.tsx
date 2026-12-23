import React, { useEffect, useRef } from 'react';
import { ChevronLeft, ChevronRight, Search } from 'lucide-react';
import { DEFAULT_SAMPLE_ID, maschineEngine, SampleBufferMeta } from '../audio/maschineEngine';
import { NI_LED_PALETTE } from '../data/presets';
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
  MacroAssignment,
  MaschineInvention,
  MixerParamMode,
  NativeOsLabState,
  NoteRepeatRate,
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
import {
  getScreenParameterSlots,
  getScreenSoftButtons,
  SamplingTab,
  ScreenParamLayout,
  SoftButtonSpec,
} from '../utils/hardwareParams';
import {
  CHORD_DEFINITIONS,
  formatMidiNoteName,
  getChordPadInfo,
  getKeyboardPadNote,
  NOTE_REPEAT_RATES,
  SCALE_DEFINITIONS,
} from '../utils/musicTheory';
import { FIRMWARE_EXTRA_MODES, FirmwarePagesDisplay } from './FirmwarePagesDisplay';

export interface DualDisplayProps {
  invention: MaschineInvention;
  screenMode: ScreenMode;
  modulesVisible?: boolean;
  focusedSlotIdx?: number;
  controlScope?: ControlScope;
  encoderBank?: EncoderBank;
  mixerParamMode?: MixerParamMode;
  padMode?: PadMode;
  baseKeyOffset?: number;
  scaleMode?: ScaleMode;
  chordType?: ChordType;
  chordPlayMode?: ChordPlayMode;
  chordPosition?: number;
  padParamPage?: number;
  stepKeyboardMode?: boolean;
  stepGridSubdiv?: '1/16' | '1/8' | '1/32';
  stepGridSnap?: boolean;
  stepShowProbability?: boolean;
  stepProbabilityLocked?: boolean;
  eventsSelectMode?: boolean;
  noteRepeat?: boolean;
  noteRepeatRate?: NoteRepeatRate;
  arpEnabled?: boolean;
  arpGate?: number;
  arpOctaves?: number;
  samplingTab?: SamplingTab;
  sampleStartPct?: number;
  sampleEndPct?: number;
  sliceSensitivity?: number;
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
  fixedVelocity?: boolean;
  followPlayhead?: boolean;
  activeSceneIdx?: number;
  sceneCount?: number;
  ideasTab?: 'ideas' | 'patterns' | 'scenes';
  shiftActive?: boolean;
  pluginBypassed?: boolean;
  metronomeOn?: boolean;
  snapshots?: SnapshotSlot[];
  snapshotBank?: number;
  activeSnapshotIdx?: number;
  macroAssignments?: MacroAssignment[];
  selectedMacroIdx?: number;
  macroAssignTarget?: ControlScope;
  loopRange?: LoopRange;
  gridSettings?: GridSettings;
  recMode?: RecModeState;
  patternLengthBars?: number;
  clipStartBars?: number;
  sliceApplyMode?: 'single' | 'group';
  stepModStepIdx?: number;
  welcomeSubPage?: WelcomeSubPage;
  wifiConnected?: boolean;
  audioExportFormat?: 'WAV 44.1' | 'WAV 48' | 'AIFF 44.1';
  storageDeviceIdx?: number;
  loginCode?: string;
  navigateZoom?: number;
  activeGroup?: GroupId;
  touchStripMode?: TouchStripMode;
  quickEditInfo?: QuickEditInfo | null;
  isPlaying: boolean;
  currentStep: number;
  selectedPadId: number;
  selectedPadIds?: number[];
  multiSelect?: boolean;
  lastMcpBanner: string | null;
  nativeOs?: NativeOsLabState;
  allInventions?: MaschineInvention[];
  browserIndex?: number;
  paramLayout?: ScreenParamLayout;
  softButtons?: SoftButtonSpec[];
  onSelectScreenMode?: (mode: ScreenMode) => void;
  onSelectControlScope?: (scope: ControlScope) => void;
  onSelectEncoderBank?: (bank: EncoderBank) => void;
  onStepEncoderBank?: (dir: -1 | 1) => void;
  onToggleMixerParamMode?: () => void;
  onTransposeBaseKey?: (delta: number) => void;
  onSetBaseKeyOffset?: (offset: number) => void;
  onSelectScaleMode?: (scale: ScaleMode) => void;
  onSelectChordType?: (chord: ChordType) => void;
  onSelectChordPlayMode?: (mode: ChordPlayMode) => void;
  onSetChordPosition?: (pos: number) => void;
  onSetPadParamPage?: (page: number) => void;
  onToggleStepKeyboardMode?: () => void;
  onSetStepGridSubdiv?: (subdiv: '1/16' | '1/8' | '1/32') => void;
  onToggleStepGridSnap?: () => void;
  onToggleStepShowProbability?: () => void;
  onToggleStepProbabilityLocked?: () => void;
  onToggleEventsSelectMode?: () => void;
  onSelectNoteRepeatRate?: (rate: NoteRepeatRate) => void;
  onToggleArp?: () => void;
  onSetArpGate?: (gate: number) => void;
  onSetArpOctaves?: (oct: number) => void;
  onSelectSamplingTab?: (tab: SamplingTab) => void;
  onSetSampleStartPct?: (pct: number) => void;
  onSetSampleEndPct?: (pct: number) => void;
  onSetSliceSensitivity?: (pct: number) => void;
  onToggleNoteRepeat?: () => void;
  onToggleFixedVelocity?: () => void;
  onToggleFollowPlayhead?: () => void;
  onDoublePattern?: () => void;
  onClearPadTrack?: (padId: number, allTracks?: boolean) => void;
  onToggleStep?: (padId: number, stepIdx: number) => void;
  onSelectScene?: (idx: number) => void;
  onCreateScene?: () => void;
  onDeleteScene?: () => void;
  onSetIdeasTab?: (tab: 'ideas' | 'patterns' | 'scenes') => void;
  onTogglePluginBypass?: () => void;
  onSelectSnapshot?: (idx: number) => void;
  onUpdateSnapshot?: (idx: number) => void;
  onDeleteSnapshot?: (idx: number) => void;
  onToggleSnapshotBank?: () => void;
  onSelectMacroIdx?: (idx: number) => void;
  onSetMacroAssignTarget?: (scope: ControlScope) => void;
  onAssignMacro?: (macroIdx: number, paramKey: keyof DspParams, label: string, level: ControlScope) => void;
  onUpdateLoopRange?: (patch: Partial<LoopRange>) => void;
  onUpdateGridSettings?: (patch: Partial<GridSettings>) => void;
  onUpdateRecMode?: (patch: Partial<RecModeState>) => void;
  onSetPatternLengthBars?: (bars: number) => void;
  onSetClipStartBars?: (bars: number) => void;
  onSetSliceApplyMode?: (mode: 'single' | 'group') => void;
  onSetStepModStepIdx?: (idx: number) => void;
  onUpdateStepPLock?: (padId: number, stepIdx: number, vel: number, pitch: number, prob: number) => void;
  onSetWelcomeSubPage?: (wp: WelcomeSubPage) => void;
  onToggleWifiConnected?: () => void;
  onSelectAudioExportFormat?: (fmt: 'WAV 44.1' | 'WAV 48' | 'AIFF 44.1') => void;
  onSelectStorageDevice?: (idx: number) => void;
  onRefreshLoginCode?: () => void;
  onSetNavigateZoom?: (z: number) => void;
  onCreateInvention?: () => void;
  onDuplicateInvention?: () => void;
  onOpenExport?: () => void;
  onToggleMetronome?: () => void;
  onNotify?: (msg: string) => void;
  onSelectPad?: (padId: number) => void;
  onSelectAllPads?: () => void;
  onSelectNonePads?: () => void;
  onToggleMultiSelect?: () => void;
  onToggleSelectPad?: (padId: number) => void;
  onTogglePadMute?: (padId: number) => void;
  onTogglePadSolo?: (padId: number) => void;
  onSetAllPadsMute?: (muted: boolean) => void;
  onSetAllPadsSolo?: (solo: boolean) => void;
  onHumanizePad?: (padId: number) => void;
  onQuantizePad?: (padId: number) => void;
  onDuplicatePadTrack?: (padId: number) => void;
  onApplyVariation?: () => void;
  onTriggerPad?: (padId: number, velocity?: number) => void;
  onSettingsAction?: (buttonIdx: number, tileIdx?: number) => void;
  onSelectBrowserIndex?: (idx: number, load?: boolean) => void;
  onSelectGroup?: (group: GroupId) => void;
  onUpdateDspParam?: (key: keyof DspParams, value: number) => void;
  onUpdateBpm?: (bpm: number) => void;
  onUpdatePad?: (padId: number, patch: Partial<PadConfig>) => void;
  onUpdateGroupVolume?: (gid: GroupId, volume: number) => void;
  onUpdateGroupPan?: (gid: GroupId, pan: number) => void;
  onUpdateGroupColor?: (gid: GroupId, color: string) => void;
  onSetWaveform?: (wf: MaschineInvention['dspPlugin']['oscWaveform']) => void;
}

const ENHANCEMENT_FEATURES = [
  {
    id: 'ssh' as const,
    tile: 'SSH',
    name: 'SSH Access',
    actions: ['PASSWORD'],
    description:
      'Log in from a computer on your network to read logs, copy files and debug. Switching it on sets a one-time root password.',
  },
  {
    id: 'custom-vst' as const,
    tile: 'VST',
    name: 'Custom VSTs',
    actions: ['RESCAN', 'LIST'],
    description:
      'Load your own Linux VST2 and VST3 plug-ins. Copy them to Native Instruments/VST on the SD card, then press RESCAN.',
  },
  {
    id: 'mcp-server' as const,
    tile: 'MCP',
    name: 'MCP Server',
    actions: [],
    description:
      'Lets AI assistants and apps on your network control MASCHINE+ over Streamable HTTP (ni-mcp-proxy :3019 -> :3009).',
  },
  {
    id: 'custom-resources' as const,
    tile: 'SCRIPTS',
    name: 'Custom Resources',
    actions: ['RELOAD', 'EXPORT', 'USE OLD'],
    description:
      'EXPORT copies built-in Lua & skin files to Built-in/3.7.3. Put edits in Custom/3.7.3 on the SD card, then RELOAD.',
  },
];

const GROUP_IDS: GroupId[] = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];
const GROUP_COLORS: Record<GroupId, string> = {
  A: '#EF4444',
  B: '#F59E0B',
  C: '#A3E635',
  D: '#10B981',
  E: '#3B82F6',
  F: '#8B5CF6',
  G: '#D946EF',
  H: '#EF4444',
};

const PAD_ROWS = [
  [12, 13, 14, 15],
  [8, 9, 10, 11],
  [4, 5, 6, 7],
  [0, 1, 2, 3],
];

const CHROMATIC_NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

function getSlotNorm(slot: HardwareParamSlot): number {
  const span = slot.max - slot.min;
  if (span <= 0) return 0;
  if (slot.curve === 'log' && slot.min > 0) {
    return Math.max(
      0,
      Math.min(1, Math.log(Math.max(slot.min, slot.value) / slot.min) / Math.log(slot.max / slot.min))
    );
  }
  return Math.max(0, Math.min(1, (slot.value - slot.min) / span));
}

const NiSoftButtonBar: React.FC<{
  buttons: SoftButtonSpec[];
  onPress: (localIdx: number) => void;
  mergedArrowMode?: boolean;
}> = ({ buttons, onPress, mergedArrowMode = false }) => {
  if (mergedArrowMode && buttons.length === 4) {
    const [b0, b1, b2, b3] = buttons;
    return (
      <div className="grid grid-cols-4 gap-[2px] bg-[#000000] px-[2px] pt-[2px] h-[24px] shrink-0">
        <div className="col-span-3 flex items-center bg-[#2E2E2E] overflow-hidden">
          <button
            type="button"
            onClick={() => onPress(0)}
            className="w-7 h-full flex items-center justify-center text-[#E5E7EB] hover:bg-[#3F3F46] cursor-pointer"
            title={b0.label}
          >
            <ChevronLeft className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onPress(1)}
            className="flex-1 h-full text-center text-[10px] font-sans font-bold tracking-wider text-white uppercase truncate px-1 hover:bg-[#3F3F46] cursor-pointer"
          >
            {b1.label}
          </button>
          <button
            type="button"
            onClick={() => onPress(2)}
            className="w-7 h-full flex items-center justify-center text-[#E5E7EB] hover:bg-[#3F3F46] cursor-pointer"
            title={b2.label}
          >
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>
        <button
          type="button"
          onClick={() => onPress(3)}
          disabled={!b3.visible}
          className={`h-full flex items-center justify-center text-[10px] font-sans font-bold tracking-wider uppercase transition-colors ${
            b3.accentStyle === 'orange'
              ? 'bg-[#FF5A1F] text-white cursor-pointer'
              : b3.visible
              ? 'bg-[#2E2E2E] text-[#E5E7EB] hover:bg-[#3F3F46] cursor-pointer'
              : 'bg-[#000000] text-transparent cursor-default'
          }`}
        >
          {b3.isSearch ? <Search className="w-3.5 h-3.5" /> : b3.label}
        </button>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-4 gap-[2px] bg-[#000000] px-[2px] pt-[2px] h-[24px] shrink-0">
      {buttons.map((b, idx) => {
        if (!b.visible) {
          return <div key={idx} className="bg-[#000000]" />;
        }
        const styleClass =
          b.accentStyle === 'orange'
            ? 'bg-[#FF5A1F] text-[#050505]'
            : b.accentStyle === 'green'
            ? 'bg-[#22C55E] text-[#050505]'
            : b.active
            ? 'bg-[#FFFFFF] text-[#0A0A0A]'
            : 'bg-[#2C2C2C] text-[#D4D4D4] hover:bg-[#3D3D3D]';
        return (
          <button
            key={idx}
            type="button"
            onClick={() => onPress(idx)}
            className={`h-full text-[9px] sm:text-[10px] font-sans font-bold tracking-wider uppercase truncate px-1 transition-colors cursor-pointer ${styleClass}`}
          >
            {b.label}
          </button>
        );
      })}
    </div>
  );
};

const NiInfoBar: React.FC<{
  badgeText: string;
  badgeColor: string;
  objectName: string;
  lastMcpBanner: string | null;
  quickEditInfo: QuickEditInfo | null;
  rightLabel?: string;
  rightValue?: string;
  cpuPct: number;
  bpm: number;
  activeSceneIdx: number;
  accent: string;
}> = ({
  badgeText,
  badgeColor,
  objectName,
  lastMcpBanner,
  quickEditInfo,
  rightLabel,
  rightValue,
  cpuPct,
  bpm,
  activeSceneIdx,
  accent,
}) => (
  <div className="flex items-center justify-between px-2 h-[22px] bg-[#1C1C1C] border-y border-[#000000] shrink-0">
    <div className="flex items-center gap-1.5 min-w-0">
      <span
        className="px-1.5 h-[14px] inline-flex items-center justify-center text-[9px] font-mono font-bold text-[#050505] leading-none shrink-0"
        style={{ backgroundColor: badgeColor }}
      >
        {badgeText}
      </span>
      <span className="text-[11px] font-sans font-medium text-[#ECECEC] truncate">
        {lastMcpBanner || objectName}
      </span>
    </div>

    {quickEditInfo ? (
      <div className="flex items-center gap-2 text-[10px] font-mono shrink-0 ml-2 tabular-nums">
        <span className="text-[#9CA3AF] font-semibold uppercase">
          {quickEditInfo.title}
        </span>
        <span className="text-white font-bold bg-[#2B2B2B] px-1.5 py-0.5 leading-none">
          {quickEditInfo.value}
        </span>
      </div>
    ) : rightLabel ? (
      <div className="flex items-center gap-1.5 text-[10px] font-mono shrink-0 ml-2 tabular-nums">
        <span className="text-[#8E8E8E]">{rightLabel}</span>
        <span className="text-white font-bold">{rightValue}</span>
      </div>
    ) : (
      <div className="text-[10px] font-mono text-[#D4D4D4] shrink-0 ml-2 tabular-nums">
        {cpuPct}% <span className="text-[#808080]">CPU</span> {bpm.toFixed(2)}{' '}
        <span className="text-[#808080]">BPM</span>{' '}
        <span style={{ color: accent }}>Scene {activeSceneIdx + 1}</span>
      </div>
    )}
  </div>
);

const NiParamBar: React.FC<{
  slots: HardwareParamSlot[];
  pageLabel?: string;
  accent: string;
}> = ({ slots, pageLabel, accent }) => (
  <div className="bg-[#0B0B0B] border-t border-[#222222] px-2.5 pt-1 pb-1.5 shrink-0">
    {/* Section Header Row */}
    <div className="grid grid-cols-4 gap-2 items-center h-[13px] text-[9px] font-sans text-[#B8B8B8]">
      {slots.map((slot, idx) => (
        <div key={slot.id} className="flex items-center justify-between min-w-0">
          <span className="truncate font-medium">{slot.section || ''}</span>
          {idx === 3 && pageLabel && (
            <span className="font-mono text-[9px] text-[#8E8E8E] tabular-nums ml-1 shrink-0">
              {pageLabel}
            </span>
          )}
        </div>
      ))}
    </div>
    <div className="h-[1px] bg-[#242424] my-0.5" />
    <div className="grid grid-cols-4 gap-2 pt-0.5">
      {slots.map((slot) => {
        const norm = getSlotNorm(slot);
        return (
          <div key={slot.id} className="min-w-0 flex flex-col justify-between h-[32px]">
            <div className="text-[8px] font-sans uppercase tracking-wider text-[#8C8C8C] truncate leading-none">
              {slot.label}
            </div>
            <div className="text-[11px] font-sans font-bold text-white tabular-nums truncate leading-tight">
              {slot.valueText}
            </div>
            {slot.isDiscrete ? (
              <div className="h-[2px] w-full" />
            ) : (
              <div className="h-[2px] w-full bg-[#242424] overflow-hidden">
                <div
                  className="h-full transition-all duration-75"
                  style={{
                    width: `${norm * 100}%`,
                    backgroundColor: slot.color || accent,
                  }}
                />
              </div>
            )}
          </div>
        );
      })}
    </div>
  </div>
);

export const DualDisplay: React.FC<DualDisplayProps> = ({
  invention,
  screenMode,
  modulesVisible = true,
  focusedSlotIdx = 0,
  controlScope = 'sound',
  encoderBank = 'dsp',
  mixerParamMode = 'volume',
  padMode = 'kit',
  baseKeyOffset = 0,
  scaleMode = 'chromatic',
  chordType = 'min7',
  chordPlayMode = 'harm',
  chordPosition = 0,
  padParamPage = 0,
  stepKeyboardMode = false,
  stepGridSubdiv = '1/16',
  stepGridSnap = true,
  stepShowProbability = false,
  stepProbabilityLocked = false,
  eventsSelectMode = false,
  noteRepeat = false,
  noteRepeatRate = '1/16',
  arpEnabled = false,
  arpGate = 75,
  arpOctaves = 1,
  samplingTab = 'edit',
  sampleStartPct = 0,
  sampleEndPct = 100,
  sliceSensitivity = 55,
  activeSampleId = DEFAULT_SAMPLE_ID,
  sampleMeta,
  sampleLoopEnabled = false,
  sampleLoopStartPct = 0,
  sampleLoopEndPct = 100,
  sampleOneShot = true,
  sampleZoom = 1,
  sampleScrollPct = 0,
  sampleEditFunc = 'truncate',
  sampleEditPage = 0,
  sliceMode = 'manual',
  slices = [{ id: 1, start: 0, end: 1 }],
  focusSliceIdx = 0,
  sliceSplitCount = 16,
  sliceGridDiv = '1/8',
  sliceSnapZeroX = true,
  slicePreviewPlaying = false,
  slicePadPage = 0,
  fixedVelocity = false,
  followPlayhead = true,
  activeSceneIdx = 0,
  sceneCount = 1,
  ideasTab = 'ideas',
  shiftActive = false,
  pluginBypassed = false,
  metronomeOn = false,
  snapshots = [],
  snapshotBank = 0,
  activeSnapshotIdx = 0,
  macroAssignments = [],
  selectedMacroIdx = 0,
  macroAssignTarget = 'group',
  loopRange = { startBar: 0, lengthBars: 4, enabled: true, sceneLoop: false },
  gridSettings = { mode: 'step', performSubdiv: '1/4', arrangeSubdiv: '1/4', stepEnabled: true, quickMode: false },
  recMode = { countInBars: 1, quantizeInput: 'off', metronomeVolume: 70, signatureNum: 4, signatureDen: 4 },
  patternLengthBars = 1,
  clipStartBars = 0,
  sliceApplyMode = 'group',
  stepModStepIdx = 0,
  welcomeSubPage = 'splash',
  wifiConnected = true,
  audioExportFormat = 'WAV 44.1',
  storageDeviceIdx = 0,
  loginCode = 'M4PL-9X2A',
  navigateZoom = 100,
  activeGroup = 'A',
  touchStripMode = 'perform',
  quickEditInfo = null,
  isPlaying,
  currentStep,
  selectedPadId,
  selectedPadIds = [selectedPadId],
  multiSelect = false,
  lastMcpBanner,
  nativeOs,
  allInventions = [],
  browserIndex = 0,
  paramLayout: externalParamLayout,
  softButtons: externalSoftButtons,
  onSelectScreenMode,
  onSelectControlScope,
  onSelectEncoderBank,
  onStepEncoderBank,
  onToggleMixerParamMode,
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
  onSelectNoteRepeatRate,
  onToggleArp,
  onSetArpGate,
  onSetArpOctaves,
  onSelectSamplingTab,
  onSetSampleStartPct,
  onSetSampleEndPct,
  onSetSliceSensitivity,
  onToggleNoteRepeat,
  onToggleFixedVelocity,
  onToggleFollowPlayhead,
  onDoublePattern,
  onClearPadTrack,
  onToggleStep,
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
  onOpenExport,
  onToggleMetronome,
  onNotify,
  onSelectPad,
  onSelectAllPads,
  onSelectNonePads,
  onToggleMultiSelect,
  onToggleSelectPad,
  onTogglePadMute,
  onTogglePadSolo,
  onSetAllPadsMute,
  onSetAllPadsSolo,
  onHumanizePad,
  onQuantizePad,
  onDuplicatePadTrack,
  onApplyVariation,
  onTriggerPad,
  onSettingsAction,
  onSelectBrowserIndex,
  onSelectGroup,
  onUpdateDspParam,
  onUpdateBpm,
  onUpdatePad,
  onUpdateGroupVolume,
  onUpdateGroupPan,
  onUpdateGroupColor,
  onSetWaveform,
}) => {
  const scopeCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const rightWaveCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const { displayConfig, dspParams, dspPlugin, pads, pattern } = invention;
  const accent = displayConfig.accentColor || '#FF5A1F';
  const activePad = pads[selectedPadId] || pads[0];
  const activeGrpBank = invention.groupBanks?.[activeGroup];
  const grpColor = activeGrpBank?.color || GROUP_COLORS[activeGroup] || accent;

  const fallbackLayout =
    externalParamLayout ||
    getScreenParameterSlots(
      {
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
        nativeOs: nativeOs || {
          unlocked: false,
          subPage: 'unlock',
          selectedFeatureIdx: 0,
          sshEnabled: false,
          vstEnabled: false,
          mcpEnabled: false,
          scriptsEnabled: false,
          sshPassword: '',
          customVsts: [],
          lastNotice: '',
        },
      },
      {
        onUpdateDspParam: (k, v) => onUpdateDspParam?.(k, v),
        onUpdateBpm: (b) => onUpdateBpm?.(b),
        onUpdatePad: (id, p) => onUpdatePad?.(id, p),
        onUpdateGroupVolume: (g, v) => onUpdateGroupVolume?.(g, v),
        onUpdateGroupPan: (g, p) => onUpdateGroupPan?.(g, p),
        onUpdateGroupColor: (g, c) => onUpdateGroupColor?.(g, c),
        onSelectPad: (id) => onSelectPad?.(id),
        onSelectScaleMode: (s) => onSelectScaleMode?.(s),
        onSelectChordType: (c) => onSelectChordType?.(c),
        onSelectChordPlayMode: (m) => onSelectChordPlayMode?.(m),
        onSetChordPosition: (p) => onSetChordPosition?.(p),
        onSetBaseKeyOffset: (o) => onSetBaseKeyOffset?.(o),
        onToggleFixedVelocity: () => onToggleFixedVelocity?.(),
        onToggleNoteRepeat: () => onToggleNoteRepeat?.(),
        onToggleArp: () => onToggleArp?.(),
        onSelectNoteRepeatRate: (r) => onSelectNoteRepeatRate?.(r),
        onSetArpGate: (g) => onSetArpGate?.(g),
        onSetArpOctaves: (o) => onSetArpOctaves?.(o),
        onSetStepGridSubdiv: (s) => onSetStepGridSubdiv?.(s),
        onSetSampleStartPct: (p) => onSetSampleStartPct?.(p),
        onSetSampleEndPct: (p) => onSetSampleEndPct?.(p),
        onSetSliceSensitivity: (p) => onSetSliceSensitivity?.(p),
        onSelectBrowserIndex: (idx, load) => onSelectBrowserIndex?.(idx, load),
        onSetWaveform: (w) => onSetWaveform?.(w),
      }
    );

  const softBtns =
    externalSoftButtons ||
    getScreenSoftButtons({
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
      nativeOs: nativeOs || {
        unlocked: false,
        subPage: 'unlock',
        selectedFeatureIdx: 0,
        sshEnabled: false,
        vstEnabled: false,
        mcpEnabled: false,
        scriptsEnabled: false,
        sshPassword: '',
        customVsts: [],
        lastNotice: '',
      },
    });

  const leftSlots = fallbackLayout.slots.slice(0, 4);
  const rightSlots = fallbackLayout.slots.slice(4, 8);
  const leftSoft = softBtns.slice(0, 4);
  const rightSoft = softBtns.slice(4, 8);

  const handleScreenButtonPress = (btnIndex1Based: number) => {
    if (screenMode === 'settings') {
      onSettingsAction?.(btnIndex1Based);
      return;
    }
    if (screenMode === 'padmode') {
      if (btnIndex1Based === 2) onToggleFixedVelocity?.();
      else if (btnIndex1Based === 3) onSetPadParamPage?.(0);
      else if (btnIndex1Based === 4) onSetPadParamPage?.(1);
      else if (btnIndex1Based === 5) onTransposeBaseKey?.(-12);
      else if (btnIndex1Based === 6) onTransposeBaseKey?.(12);
      else if (btnIndex1Based === 7) onTransposeBaseKey?.(-1);
      else if (btnIndex1Based === 8) onTransposeBaseKey?.(1);
      return;
    }
    if (screenMode === 'keyboard') {
      if (btnIndex1Based === 2) onToggleFixedVelocity?.();
      else if (btnIndex1Based === 3) onTriggerPad?.(selectedPadId, 0.9);
      else if (btnIndex1Based === 4) onSelectScreenMode?.('chords');
      else if (btnIndex1Based === 5) onTransposeBaseKey?.(-12);
      else if (btnIndex1Based === 6) onTransposeBaseKey?.(12);
      else if (btnIndex1Based === 7) onTransposeBaseKey?.(-1);
      else if (btnIndex1Based === 8) onTransposeBaseKey?.(1);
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
      if (btnIndex1Based === 2) onToggleFixedVelocity?.();
      else if (btnIndex1Based === 4) onSelectScreenMode?.('keyboard');
      else if (btnIndex1Based === 5) onTransposeBaseKey?.(-12);
      else if (btnIndex1Based === 6) onTransposeBaseKey?.(12);
      else if (btnIndex1Based === 7)
        onSelectChordType?.(chordOrder[(curIdx + chordOrder.length - 1) % chordOrder.length]);
      else if (btnIndex1Based === 8)
        onSelectChordType?.(chordOrder[(curIdx + 1) % chordOrder.length]);
      return;
    }
    if (screenMode === 'step') {
      if (btnIndex1Based === 2) {
        if (stepKeyboardMode) onToggleStepKeyboardMode?.();
        else onClearPadTrack?.(selectedPadId, false);
      } else if (btnIndex1Based === 3) onDoublePattern?.();
      else if (btnIndex1Based === 4) onToggleFixedVelocity?.();
      else if (btnIndex1Based === 5) onToggleFollowPlayhead?.();
      else if (btnIndex1Based === 6) onToggleStepKeyboardMode?.();
      else if (btnIndex1Based === 7) onToggleStepShowProbability?.();
      else if (btnIndex1Based === 8) onToggleStepProbabilityLocked?.();
      return;
    }
    if (screenMode === 'events') {
      if (btnIndex1Based === 1) onSelectScreenMode?.('control');
      else if (btnIndex1Based === 2) onToggleEventsSelectMode?.();
      else if (btnIndex1Based === 4) onToggleStepGridSnap?.();
      else if (btnIndex1Based === 5) {
        if (eventsSelectMode) onSelectAllPads?.();
        else onQuantizePad?.(selectedPadId);
      } else if (btnIndex1Based === 6) {
        if (eventsSelectMode) onSelectNonePads?.();
        else onClearPadTrack?.(selectedPadId, false);
      } else if (btnIndex1Based === 7) onSelectPad?.((selectedPadId + 15) % 16);
      else if (btnIndex1Based === 8) onSelectPad?.((selectedPadId + 1) % 16);
      return;
    }
    if (screenMode === 'macro') {
      if (btnIndex1Based === 1) onSelectControlScope?.('master');
      else if (btnIndex1Based === 2) onSelectControlScope?.('group');
      else if (btnIndex1Based === 3) onSelectControlScope?.('sound');
      else if (btnIndex1Based === 4) onSelectScreenMode?.('control');
      else if (btnIndex1Based === 5) onStepEncoderBank?.(-1);
      else if (btnIndex1Based === 6) onSelectScreenMode?.('macroAssign');
      else if (btnIndex1Based === 7) onStepEncoderBank?.(1);
      else if (btnIndex1Based === 8) onSelectScreenMode?.('browser');
      return;
    }
    if (screenMode === 'repeat') {
      if (btnIndex1Based === 1) onToggleNoteRepeat?.();
      else if (btnIndex1Based === 2) onToggleArp?.();
      else if (btnIndex1Based === 4) onSelectScreenMode?.('control');
      else if (btnIndex1Based === 5) onSelectNoteRepeatRate?.('1/4');
      else if (btnIndex1Based === 6) onSelectNoteRepeatRate?.('1/8');
      else if (btnIndex1Based === 7) onSelectNoteRepeatRate?.('1/16');
      else if (btnIndex1Based === 8) onSelectNoteRepeatRate?.('1/32');
      return;
    }
    if (screenMode === 'sampling') {
      const tabs: SamplingTab[] = ['record', 'edit', 'slice', 'zone'];
      if (btnIndex1Based <= 4) onSelectSamplingTab?.(tabs[btnIndex1Based - 1]);
      else if (btnIndex1Based === 5) onSelectPad?.((selectedPadId + 15) % 16);
      else if (btnIndex1Based === 7) onSelectPad?.((selectedPadId + 1) % 16);
      else if (btnIndex1Based === 8) {
        if (samplingTab === 'slice') {
          onSelectScreenMode?.('sliceApply');
        } else {
          onSetSampleStartPct?.(0);
          onSetSampleEndPct?.(100);
          onTriggerPad?.(selectedPadId, 0.9);
        }
      }
      return;
    }
    if (screenMode === 'mixer') {
      const groupIds: GroupId[] = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];
      if (controlScope !== 'sound') {
        const gid = groupIds[btnIndex1Based - 1];
        if (gid) {
          onSelectGroup?.(gid);
          onSelectControlScope?.('group');
        }
      } else {
        const soundOffset = selectedPadId >= 8 ? 8 : 0;
        const nextPad = soundOffset + (btnIndex1Based - 1);
        if (nextPad >= 0 && nextPad < 16) {
          onSelectPad?.(nextPad);
        }
      }
      return;
    }
    if (screenMode === 'select') {
      if (btnIndex1Based === 1) onSelectScreenMode?.('control');
      else if (btnIndex1Based === 3) onSelectPad?.((selectedPadId + 15) % 16);
      else if (btnIndex1Based === 4) onSelectPad?.((selectedPadId + 1) % 16);
      else if (btnIndex1Based === 5) onSelectAllPads?.();
      else if (btnIndex1Based === 6) onSelectNonePads?.();
      else if (btnIndex1Based === 8) onToggleMultiSelect?.();
      return;
    }
    if (screenMode === 'mute') {
      if (btnIndex1Based === 1) onSelectScreenMode?.('control');
      else if (btnIndex1Based === 3) onSelectPad?.((selectedPadId + 15) % 16);
      else if (btnIndex1Based === 4) onSelectPad?.((selectedPadId + 1) % 16);
      else if (btnIndex1Based === 5) onSetAllPadsMute?.(false);
      else if (btnIndex1Based === 6) onSetAllPadsMute?.(true);
      return;
    }
    if (screenMode === 'solo') {
      if (btnIndex1Based === 1) onSelectScreenMode?.('control');
      else if (btnIndex1Based === 3) onSelectPad?.((selectedPadId + 15) % 16);
      else if (btnIndex1Based === 4) onSelectPad?.((selectedPadId + 1) % 16);
      else if (btnIndex1Based === 5) onSetAllPadsSolo?.(true);
      else if (btnIndex1Based === 6) onSetAllPadsSolo?.(false);
      return;
    }
    if (screenMode === 'pattern') {
      if (btnIndex1Based === 1) onSelectScreenMode?.('control');
      else if (btnIndex1Based === 2) onSelectScreenMode?.('clip');
      else if (btnIndex1Based === 3) onDoublePattern?.();
      else if (btnIndex1Based === 4) onDuplicatePadTrack?.(selectedPadId);
      else if (btnIndex1Based === 5) onCreateScene?.();
      else if (btnIndex1Based === 6) onClearPadTrack?.(selectedPadId, false);
      else if (btnIndex1Based === 7) onSelectPad?.((selectedPadId + 15) % 16);
      else if (btnIndex1Based === 8) onSelectPad?.((selectedPadId + 1) % 16);
      return;
    }
    if (screenMode === 'duplicate') {
      if (btnIndex1Based === 1) onSelectScreenMode?.('control');
      else if (btnIndex1Based === 3) onSelectPad?.((selectedPadId + 15) % 16);
      else if (btnIndex1Based === 4) onSelectPad?.((selectedPadId + 1) % 16);
      else if (btnIndex1Based === 5) onDuplicatePadTrack?.(selectedPadId);
      return;
    }
    if (screenMode === 'variation') {
      if (btnIndex1Based === 1) onSelectScreenMode?.('control');
      else if (btnIndex1Based === 2) onHumanizePad?.(selectedPadId);
      else if (btnIndex1Based === 3 || btnIndex1Based === 4) onApplyVariation?.();
      else if (btnIndex1Based === 5) onSelectPad?.((selectedPadId + 15) % 16);
      else if (btnIndex1Based === 7) onSelectPad?.((selectedPadId + 1) % 16);
      else if (btnIndex1Based === 8) onClearPadTrack?.(selectedPadId, false);
      return;
    }
    if (screenMode === 'browser') {
      if (btnIndex1Based === 4) onSelectScreenMode?.('control');
      else if (btnIndex1Based === 5) onSelectBrowserIndex?.(Math.max(0, browserIndex - 1), false);
      else if (btnIndex1Based === 6)
        onSelectBrowserIndex?.(Math.min(Math.max(0, allInventions.length - 1), browserIndex + 1), false);
      else if (btnIndex1Based === 7) onTriggerPad?.(selectedPadId, 0.9);
      else if (btnIndex1Based === 8) onSelectBrowserIndex?.(browserIndex, true);
      return;
    }
    if (screenMode === 'scene') {
      if (btnIndex1Based === 1) onSelectScreenMode?.('control');
      else if (btnIndex1Based === 4 || btnIndex1Based === 5) onCreateScene?.();
      else if (btnIndex1Based === 6) onDeleteScene?.();
      else if (btnIndex1Based === 7) onSelectScene?.((activeSceneIdx + 15) % 16);
      else if (btnIndex1Based === 8) onSelectScene?.((activeSceneIdx + 1) % 16);
      return;
    }
    if (screenMode === 'ideas') {
      if (btnIndex1Based === 1) onSetIdeasTab?.('ideas');
      else if (btnIndex1Based === 2) onSetIdeasTab?.('scenes');
      else if (btnIndex1Based === 3) onClearPadTrack?.(selectedPadId, false);
      else if (btnIndex1Based === 4) onDuplicatePadTrack?.(selectedPadId);
      else if (btnIndex1Based === 5) onCreateScene?.();
      else if (btnIndex1Based === 6) onDeleteScene?.();
      else if (btnIndex1Based === 7) onSelectScene?.((activeSceneIdx + 15) % 16);
      else if (btnIndex1Based === 8) onSelectScene?.((activeSceneIdx + 1) % 16);
      return;
    }
    if (screenMode === 'file') {
      if (btnIndex1Based === 2) onCreateInvention?.();
      else if (btnIndex1Based === 3) onSelectScreenMode?.('saveDialog');
      else if (btnIndex1Based === 4) onNotify?.('PROJECT SAVED');
      else if (btnIndex1Based === 5) onDuplicateInvention?.();
      else if (btnIndex1Based === 6) onSelectScreenMode?.('storage');
      else if (btnIndex1Based === 7) onSelectScreenMode?.('browser');
      else if (btnIndex1Based === 8) onSelectScreenMode?.('audioExport');
      return;
    }
    if (screenMode === 'saveDialog') {
      if (btnIndex1Based === 2 || btnIndex1Based === 6) onSelectScreenMode?.('file');
      else if (btnIndex1Based === 3 || btnIndex1Based === 7) onSelectScreenMode?.('control');
      else if (btnIndex1Based === 4 || btnIndex1Based === 8) {
        onNotify?.('PROJECT SAVED');
        onSelectScreenMode?.('control');
      }
      return;
    }
    if (screenMode === 'audioExport') {
      if (btnIndex1Based === 7) onSelectScreenMode?.('file');
      else if (btnIndex1Based === 8) onOpenExport?.();
      return;
    }
    if (screenMode === 'snapshots') {
      if (btnIndex1Based === 2) onUpdateSnapshot?.(activeSnapshotIdx);
      else if (btnIndex1Based === 3) onDeleteSnapshot?.(activeSnapshotIdx);
      else if (btnIndex1Based === 4 || btnIndex1Based === 6) onToggleSnapshotBank?.();
      else if (btnIndex1Based === 5) onSelectSnapshot?.((activeSnapshotIdx + 15) % 16);
      else if (btnIndex1Based === 7) onSelectSnapshot?.((activeSnapshotIdx + 1) % 16);
      else if (btnIndex1Based === 8) onSelectScreenMode?.('control');
      return;
    }
    if (screenMode === 'macroAssign') {
      if (btnIndex1Based === 2) onSetMacroAssignTarget?.('master');
      else if (btnIndex1Based === 3) onSetMacroAssignTarget?.('group');
      else if (btnIndex1Based === 4) onSetMacroAssignTarget?.('sound');
      else if (btnIndex1Based === 5) onSelectMacroIdx?.((selectedMacroIdx + 7) % 8);
      else if (btnIndex1Based === 6) onNotify?.('MACRO ASSIGNED');
      else if (btnIndex1Based === 7) onSelectMacroIdx?.((selectedMacroIdx + 1) % 8);
      else if (btnIndex1Based === 8) onSelectScreenMode?.('macro');
      return;
    }
    if (screenMode === 'clip') {
      if (btnIndex1Based === 1) onSelectScreenMode?.('pattern');
      else if (btnIndex1Based === 3) onDoublePattern?.();
      else if (btnIndex1Based === 4) onDuplicatePadTrack?.(selectedPadId);
      else if (btnIndex1Based === 5) onCreateScene?.();
      else if (btnIndex1Based === 6) onClearPadTrack?.(selectedPadId, false);
      else if (btnIndex1Based === 7) onSetClipStartBars?.(Math.max(0, clipStartBars - 1));
      else if (btnIndex1Based === 8) onSetClipStartBars?.(Math.min(7, clipStartBars + 1));
      return;
    }
    if (screenMode === 'loop') {
      if (btnIndex1Based === 4) onUpdateLoopRange?.({ startBar: 0, lengthBars: 8 });
      else if (btnIndex1Based === 5) onUpdateLoopRange?.({ enabled: !loopRange.enabled });
      else if (btnIndex1Based === 8) onUpdateLoopRange?.({ sceneLoop: !loopRange.sceneLoop });
      return;
    }
    if (screenMode === 'grid') {
      if (btnIndex1Based === 2) onUpdateGridSettings?.({ mode: 'perform' });
      else if (btnIndex1Based === 3) onUpdateGridSettings?.({ mode: 'arrange' });
      else if (btnIndex1Based === 4) onUpdateGridSettings?.({ mode: 'step' });
      else if (btnIndex1Based === 5) onUpdateGridSettings?.({ quickMode: !gridSettings.quickMode });
      else if (btnIndex1Based === 6) onUpdateGridSettings?.({ performSubdiv: 'OFF' });
      return;
    }
    if (screenMode === 'navigate') {
      if (btnIndex1Based === 4) onSelectScreenMode?.('control');
      else if (btnIndex1Based === 7) onSetNavigateZoom?.(Math.max(50, navigateZoom - 25));
      else if (btnIndex1Based === 8) onSetNavigateZoom?.(Math.min(200, navigateZoom + 25));
      return;
    }
    if (screenMode === 'patternLength') {
      if (btnIndex1Based === 2) onToggleMetronome?.();
      else if (btnIndex1Based === 4) onSelectScreenMode?.('pattern');
      else if (btnIndex1Based === 5) onSetPatternLengthBars?.(1);
      else if (btnIndex1Based === 6) onSetPatternLengthBars?.(2);
      else if (btnIndex1Based === 7) onSetPatternLengthBars?.(4);
      else if (btnIndex1Based === 8) onSetPatternLengthBars?.(8);
      return;
    }
    if (screenMode === 'recmode') {
      if (btnIndex1Based === 2) onToggleMetronome?.();
      else if (btnIndex1Based === 4) onSelectScreenMode?.('control');
      else if (btnIndex1Based === 5) onUpdateRecMode?.({ countInBars: 0 });
      else if (btnIndex1Based === 6) onUpdateRecMode?.({ countInBars: 1 });
      else if (btnIndex1Based === 7) onUpdateRecMode?.({ countInBars: 2 });
      else if (btnIndex1Based === 8) {
        const nextQ: 'off' | 'rec' | 'rec+play' =
          recMode.quantizeInput === 'off'
            ? 'rec'
            : recMode.quantizeInput === 'rec'
            ? 'rec+play'
            : 'off';
        onUpdateRecMode?.({ quantizeInput: nextQ });
      }
      return;
    }
    if (screenMode === 'stepMod') {
      const curVel = invention.pattern.steps[selectedPadId]?.[stepModStepIdx] || 0.85;
      const curPitch = invention.pattern.pitches?.[selectedPadId]?.[stepModStepIdx] || 0;
      const curProb = invention.pattern.probabilities?.[selectedPadId]?.[stepModStepIdx] ?? 100;
      if (btnIndex1Based === 3) onClearPadTrack?.(selectedPadId, false);
      else if (btnIndex1Based === 4) onSelectScreenMode?.('step');
      else if (btnIndex1Based === 5)
        onUpdateStepPLock?.(selectedPadId, stepModStepIdx, Math.max(0.1, Number((curVel - 0.1).toFixed(2))), curPitch, curProb);
      else if (btnIndex1Based === 6)
        onUpdateStepPLock?.(selectedPadId, stepModStepIdx, Math.min(1, Number((curVel + 0.1).toFixed(2))), curPitch, curProb);
      else if (btnIndex1Based === 7)
        onUpdateStepPLock?.(selectedPadId, stepModStepIdx, curVel, curPitch, Math.max(0, curProb - 10));
      else if (btnIndex1Based === 8)
        onUpdateStepPLock?.(selectedPadId, stepModStepIdx, curVel, curPitch, Math.min(100, curProb + 10));
      return;
    }
    if (screenMode === 'sliceApply') {
      if (btnIndex1Based === 2) onSetSliceApplyMode?.('single');
      else if (btnIndex1Based === 3) onSetSliceApplyMode?.('group');
      else if (btnIndex1Based === 7) onSelectScreenMode?.('sampling');
      else if (btnIndex1Based === 8) {
        onNotify?.('SLICES APPLIED');
        onSelectScreenMode?.('sampling');
      }
      return;
    }
    if (screenMode === 'notes') {
      if (btnIndex1Based === 2) onToggleFixedVelocity?.();
      else if (btnIndex1Based === 3) onTransposeBaseKey?.(-12);
      else if (btnIndex1Based === 4) onTransposeBaseKey?.(12);
      else if (btnIndex1Based === 5) onSelectScreenMode?.('control');
      else if (btnIndex1Based === 7) onTransposeBaseKey?.(-1);
      else if (btnIndex1Based === 8) onTransposeBaseKey?.(1);
      return;
    }
    if (screenMode === 'power') {
      if (btnIndex1Based === 5) onSelectScreenMode?.('settings');
      else if (btnIndex1Based === 6) {
        onNotify?.('RESTARTING NATIVEOS...');
        onSelectScreenMode?.('welcome');
      } else if (btnIndex1Based === 7) {
        onNotify?.('RECOVERY MODE');
        onSelectScreenMode?.('settings');
      } else if (btnIndex1Based === 8) onNotify?.('SAFE SHUTDOWN READY');
      return;
    }
    if (screenMode === 'storage') {
      if (btnIndex1Based === 5) onSelectScreenMode?.('settings');
      else if (btnIndex1Based === 6) onNotify?.('FORMAT CANCELLED (PROTECTED)');
      else if (btnIndex1Based === 7) onNotify?.('SD CARD EJECTED');
      else if (btnIndex1Based === 8) onSelectScreenMode?.('usbStorage');
      return;
    }
    if (screenMode === 'usbStorage') {
      if (btnIndex1Based === 8) onSelectScreenMode?.('storage');
      return;
    }
    if (screenMode === 'factoryReset') {
      if (btnIndex1Based === 7) onSelectScreenMode?.('settings');
      else if (btnIndex1Based === 8) {
        onNotify?.('SETTINGS RESET');
        onSelectScreenMode?.('control');
      }
      return;
    }
    if (screenMode === 'login') {
      if (btnIndex1Based === 5) onNotify?.('ENTER CODE AT NATIVE-INSTRUMENTS.COM');
      else if (btnIndex1Based === 6) onSelectScreenMode?.('settings');
      else if (btnIndex1Based === 7) onRefreshLoginCode?.();
      else if (btnIndex1Based === 8) {
        onNotify?.('NATIVE ID ACTIVATED');
        onSelectScreenMode?.('settings');
      }
      return;
    }
    if (screenMode === 'welcome') {
      if (welcomeSubPage === 'splash') {
        if (btnIndex1Based === 4) onSelectScreenMode?.('control');
        else if (btnIndex1Based === 8) onSetWelcomeSubPage?.('wifi');
      } else if (welcomeSubPage === 'wifi') {
        if (btnIndex1Based === 4) onSetWelcomeSubPage?.('splash');
        else if (btnIndex1Based === 5) onNotify?.('WIFI SCANNED');
        else if (btnIndex1Based === 6 || btnIndex1Based === 8) onSetWelcomeSubPage?.('update');
        else if (btnIndex1Based === 7) onToggleWifiConnected?.();
      } else {
        if (btnIndex1Based === 4) onSetWelcomeSubPage?.('wifi');
        else if (btnIndex1Based === 8) onSelectScreenMode?.('control');
      }
      return;
    }
    // Control Mode (including SHIFT-layer Plug-in soft buttons)
    if (shiftActive && modulesVisible) {
      if (btnIndex1Based === 2) onSelectEncoderBank?.('dsp');
      else if (btnIndex1Based === 3) onSelectScreenMode?.('browser');
      else if (btnIndex1Based === 5) onStepEncoderBank?.(-1);
      else if (btnIndex1Based === 6) onStepEncoderBank?.(1);
      else if (btnIndex1Based === 7) onTogglePluginBypass?.();
      else if (btnIndex1Based === 8) {
        onTogglePluginBypass?.();
        onNotify?.('SLOT REMOVED');
      }
      return;
    }
    if (btnIndex1Based === 1) onSelectControlScope?.('master');
    else if (btnIndex1Based === 2) onSelectControlScope?.('group');
    else if (btnIndex1Based === 3) onSelectControlScope?.('sound');
    else if (btnIndex1Based === 5) onStepEncoderBank?.(-1);
    else if (btnIndex1Based === 6) onSelectPad?.((selectedPadId + 1) % 16);
    else if (btnIndex1Based === 7) onStepEncoderBank?.(1);
    else if (btnIndex1Based === 8) onSelectScreenMode?.('browser');
  };

  // Live Audio Waveform Canvas (Sampling Left & Right + Control Plugin card)
  useEffect(() => {
    if (screenMode !== 'sampling' && screenMode !== 'control') return;
    let rafId = 0;

    const drawCanvas = (
      canvas: HTMLCanvasElement | null,
      zoomed: boolean
    ) => {
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const timeData = new Uint8Array(256);
      const freqData = new Uint8Array(128);
      const analyser = maschineEngine.getAnalyser();
      if (analyser) {
        analyser.getByteTimeDomainData(timeData);
        analyser.getByteFrequencyData(freqData);
      }

      const W = canvas.width;
      const H = canvas.height;
      ctx.fillStyle = '#000000';
      ctx.fillRect(0, 0, W, H);

      if (screenMode === 'sampling') {
        const lCenter = H * 0.28;
        const rCenter = H * 0.72;

        // Subtle stereo centerlines
        ctx.strokeStyle = '#1E1E1E';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(0, lCenter);
        ctx.lineTo(W, lCenter);
        ctx.moveTo(0, rCenter);
        ctx.lineTo(W, rCenter);
        ctx.stroke();

        if (zoomed) {
          ctx.strokeStyle = '#161616';
          ctx.beginPath();
          ctx.moveTo(0, H * 0.5);
          ctx.lineTo(W, H * 0.5);
          ctx.stroke();
        }

        const safeZoom = Math.max(1, Math.min(16, sampleZoom));
        const viewSpan = zoomed ? 1 / safeZoom : 1;
        const viewStart = zoomed
          ? Math.max(0, Math.min(1 - viewSpan, (sampleScrollPct / 100) * (1 - viewSpan)))
          : 0;
        const viewEnd = viewStart + viewSpan;
        const toX = (norm: number) => ((norm - viewStart) / viewSpan) * W;

        const barCount = zoomed ? 220 : 180;
        const stepW = W / barCount;
        const peaks = maschineEngine.getWaveformPeaks(activeSampleId, barCount, viewStart, viewEnd);

        const sNorm = sampleStartPct / 100;
        const eNorm = sampleEndPct / 100;
        const lStartNorm = sampleLoopStartPct / 100;
        const lEndNorm = sampleLoopEndPct / 100;
        const focusSlice = slices[Math.max(0, Math.min(slices.length - 1, focusSliceIdx))] ?? {
          id: 1,
          start: 0,
          end: 1,
        };

        // Focused slice highlight band in SLICE tab
        if (samplingTab === 'slice') {
          const fsx = Math.max(0, toX(focusSlice.start));
          const fex = Math.min(W, toX(focusSlice.end));
          if (fex > fsx) {
            ctx.fillStyle = 'rgba(249,115,22,0.16)';
            ctx.fillRect(fsx, 0, fex - fsx, H);
          }
        }

        // Loop region highlight on EDIT/RECORD/ZONE tabs
        if (samplingTab !== 'slice' && sampleLoopEnabled && lEndNorm > lStartNorm) {
          const lx = Math.max(0, toX(lStartNorm));
          const le = Math.min(W, toX(lEndNorm));
          if (le > lx) {
            ctx.fillStyle = 'rgba(34,197,94,0.14)';
            ctx.fillRect(lx, 0, le - lx, H);
          }
        }

        // Draw real stereo AudioBuffer waveform peaks
        for (let i = 0; i < barCount; i++) {
          const normPos = viewStart + (i / barCount) * viewSpan;
          const ampL = peaks.left[i] ?? 0;
          const ampR = peaks.right[i] ?? ampL;
          const hL = Math.max(1.5, Math.min(H * 0.21, ampL * H * 0.23));
          const hR = Math.max(1.5, Math.min(H * 0.21, ampR * H * 0.23));
          const inRange =
            samplingTab === 'slice'
              ? normPos >= focusSlice.start && normPos <= focusSlice.end
              : normPos >= sNorm && normPos <= eNorm;
          ctx.fillStyle = inRange ? '#F97316' : '#4A2C14';
          ctx.fillRect(i * stepW, lCenter - hL, Math.max(1, stepW - 0.5), hL * 2);
          ctx.fillRect(i * stepW, rCenter - hR, Math.max(1, stepW - 0.5), hR * 2);
        }

        // Inactive shaded trim outside [start, end] on non-slice tabs
        if (samplingTab !== 'slice') {
          const sx = toX(sNorm);
          const ex = toX(eNorm);
          ctx.fillStyle = 'rgba(0,0,0,0.58)';
          if (sx > 0) ctx.fillRect(0, 0, Math.min(W, sx), H);
          if (ex < W) ctx.fillRect(Math.max(0, ex), 0, W - Math.max(0, ex), H);

          // S / E markers
          if (sx >= 0 && sx <= W) {
            ctx.fillStyle = '#FFFFFF';
            ctx.fillRect(Math.max(0, sx - 1), 0, 2, H);
            ctx.fillRect(Math.max(0, sx), 0, 12, 10);
            ctx.fillStyle = '#000000';
            ctx.font = 'bold 8px monospace';
            ctx.fillText('S', Math.max(0, sx) + 3, 8);
          }
          if (ex >= 0 && ex <= W) {
            ctx.fillStyle = '#FFFFFF';
            ctx.fillRect(Math.min(W - 2, ex - 1), 0, 2, H);
            ctx.fillRect(Math.max(0, ex - 12), 0, 12, 10);
            ctx.fillStyle = '#000000';
            ctx.font = 'bold 8px monospace';
            ctx.fillText('E', Math.max(0, ex - 12) + 3, 8);
          }

          // Loop start / end flags
          if (sampleLoopEnabled) {
            const lx = toX(lStartNorm);
            const le = toX(lEndNorm);
            ctx.strokeStyle = '#22C55E';
            ctx.lineWidth = 1.5;
            if (lx >= 0 && lx <= W) {
              ctx.beginPath();
              ctx.moveTo(lx, 0);
              ctx.lineTo(lx, H);
              ctx.stroke();
              ctx.fillStyle = '#22C55E';
              ctx.fillRect(lx, H - 11, 14, 11);
              ctx.fillStyle = '#050505';
              ctx.font = 'bold 7px monospace';
              ctx.fillText('LS', lx + 2, H - 3);
            }
            if (le >= 0 && le <= W) {
              ctx.beginPath();
              ctx.moveTo(le, 0);
              ctx.lineTo(le, H);
              ctx.stroke();
              ctx.fillStyle = '#22C55E';
              ctx.fillRect(Math.max(0, le - 14), H - 11, 14, 11);
              ctx.fillStyle = '#050505';
              ctx.font = 'bold 7px monospace';
              ctx.fillText('LE', Math.max(0, le - 14) + 2, H - 3);
            }
          }
        }

        // White zoom viewport box on Display A overview
        if (!zoomed) {
          const zoomSpanOverview = 1 / safeZoom;
          const zoomStartOverview = Math.max(
            0,
            Math.min(1 - zoomSpanOverview, (sampleScrollPct / 100) * (1 - zoomSpanOverview))
          );
          const zx = zoomStartOverview * W;
          const zw = Math.max(10, zoomSpanOverview * W);
          ctx.strokeStyle = 'rgba(255,255,255,0.82)';
          ctx.lineWidth = 1.5;
          ctx.strokeRect(zx + 0.75, 1, Math.min(W - zx - 1.5, zw), H - 2);
        }

        // Real slice markers (numbered flags on zoomed screen)
        if (samplingTab === 'slice') {
          slices.forEach((sl, idx) => {
            const x = toX(sl.start);
            if (x < -2 || x > W + 2) return;
            const isFocus = idx === focusSliceIdx;
            ctx.strokeStyle = isFocus ? '#FFFFFF' : 'rgba(255,255,255,0.58)';
            ctx.lineWidth = isFocus ? 1.5 : 1;
            ctx.beginPath();
            ctx.moveTo(x, 0);
            ctx.lineTo(x, H);
            ctx.stroke();
            if (zoomed || isFocus) {
              ctx.fillStyle = isFocus ? '#F97316' : '#FFFFFF';
              ctx.fillRect(Math.max(0, x), 0, idx >= 9 ? 16 : 12, 10);
              ctx.fillStyle = '#000000';
              ctx.font = 'bold 8px monospace';
              ctx.fillText(`${idx + 1}`, Math.max(0, x) + 2, 8);
            }
          });
        }

        // Real-time AudioBuffer playhead (falls back to idle/step marker when not previewing)
        const preview = maschineEngine.getSamplePreviewState();
        if (preview.active && preview.bufferId === activeSampleId) {
          const playX = toX(preview.currentNorm);
          if (playX >= 0 && playX <= W) {
            ctx.strokeStyle = '#FFFFFF';
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.moveTo(playX, 0);
            ctx.lineTo(playX, H);
            ctx.stroke();
          }
        } else if (isPlaying) {
          const playX = toX((currentStep + 0.5) / 16);
          if (playX >= 0 && playX <= W) {
            ctx.strokeStyle = 'rgba(255,255,255,0.45)';
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(playX, 0);
            ctx.lineTo(playX, H);
            ctx.stroke();
          }
        }
      } else {
        // Control Plug-in miniature oscilloscope
        ctx.strokeStyle = '#1E1E1E';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(0, H / 2);
        ctx.lineTo(W, H / 2);
        ctx.stroke();

        const slices = 38;
        const stepW = W / slices;
        for (let i = 0; i < slices; i++) {
          const td = analyser
            ? Math.abs(timeData[Math.floor((i * 256) / slices)] - 128) / 128
            : 0.08;
          const fd = analyser ? freqData[i % 64] / 255 : 0.14;
          const amp = isPlaying
            ? Math.max(0.1, td * 1.8 + fd * 0.4)
            : 0.18 + Math.abs(Math.sin(i * 0.45)) * 0.32;
          const h = Math.min(H * 0.44, amp * H * 0.44);
          ctx.fillStyle = accent;
          ctx.fillRect(i * stepW + 0.5, H / 2 - h, Math.max(1, stepW - 1), h * 2);
        }
      }
    };

    const tick = () => {
      drawCanvas(scopeCanvasRef.current, false);
      drawCanvas(rightWaveCanvasRef.current, true);
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [
    screenMode,
    isPlaying,
    currentStep,
    accent,
    activeSampleId,
    sampleStartPct,
    sampleEndPct,
    sampleLoopEnabled,
    sampleLoopStartPct,
    sampleLoopEndPct,
    sampleZoom,
    sampleScrollPct,
    samplingTab,
    sliceSensitivity,
    slices,
    focusSliceIdx,
  ]);

  const cpuPct = isPlaying
    ? Math.min(48, 15 + pads.filter((p) => !p.muted).length)
    : 21;

  const badgeText =
    controlScope === 'master'
      ? 'M'
      : controlScope === 'group'
      ? activeGroup
      : `${activePad.id + 1}`;
  const badgeColor =
    controlScope === 'master'
      ? '#FFFFFF'
      : controlScope === 'group'
      ? grpColor
      : activePad.color || accent;
  const infoObjectName =
    controlScope === 'master'
      ? invention.name
      : controlScope === 'group'
      ? activeGrpBank?.name || `Group ${activeGroup}`
      : activePad.label;

  // ========================== 0. ALL EXTRA MAPPED FIRMWARE PAGES ==========================
  if (FIRMWARE_EXTRA_MODES.has(screenMode)) {
    return (
      <FirmwarePagesDisplay
        screenMode={screenMode}
        invention={invention}
        allInventions={allInventions}
        activeGroup={activeGroup}
        activeSceneIdx={activeSceneIdx}
        sceneCount={sceneCount}
        selectedPadId={selectedPadId}
        baseKeyOffset={baseKeyOffset}
        leftSoft={leftSoft}
        rightSoft={rightSoft}
        leftSlots={leftSlots}
        rightSlots={rightSlots}
        controlScope={controlScope}
        accent={accent}
        badgeText={badgeText}
        badgeColor={badgeColor}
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
        metronomeOn={metronomeOn}
        wifiConnected={wifiConnected}
        audioExportFormat={audioExportFormat}
        storageDeviceIdx={storageDeviceIdx}
        loginCode={loginCode}
        navigateZoom={navigateZoom}
        onSoftPress={handleScreenButtonPress}
        onSelectScreenMode={onSelectScreenMode}
        onSelectSnapshot={onSelectSnapshot}
        onSelectMacroIdx={onSelectMacroIdx}
        onAssignMacro={onAssignMacro}
        onUpdateLoopRange={onUpdateLoopRange}
        onUpdateGridSettings={onUpdateGridSettings}
        onUpdateRecMode={onUpdateRecMode}
        onSetPatternLengthBars={onSetPatternLengthBars}
        onSetClipStartBars={onSetClipStartBars}
        onSetSliceApplyMode={onSetSliceApplyMode}
        onUpdateStepPLock={onUpdateStepPLock}
        onTriggerPad={onTriggerPad}
        onSelectAudioExportFormat={onSelectAudioExportFormat}
        onSelectStorageDevice={onSelectStorageDevice}
        onSetNavigateZoom={onSetNavigateZoom}
        onSelectBrowserIndex={onSelectBrowserIndex}
      />
    );
  }

  // ========================== 1. NATIVEOS SETTINGS PAGE (EnhancementsPage.lua) ==========================
  if (screenMode === 'settings' && nativeOs) {
    const selIdx = nativeOs.selectedFeatureIdx;
    const activeFeature =
      selIdx >= 1 && selIdx <= 4 ? ENHANCEMENT_FEATURES[selIdx - 1] : null;
    const featureStates: Record<string, boolean> = {
      ssh: nativeOs.sshEnabled,
      'custom-vst': nativeOs.vstEnabled,
      'mcp-server': nativeOs.mcpEnabled,
      'custom-resources': nativeOs.scriptsEnabled,
    };
    const isSelectedOn = activeFeature ? featureStates[activeFeature.id] : false;

    return (
      <div className="bg-[#000000] p-2 rounded-[2px] border border-[#1B1B1B]">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {/* Display A */}
          <div className="flex flex-col bg-[#000000] border border-[#1F1F1F] overflow-hidden aspect-[480/272]">
            <NiSoftButtonBar buttons={leftSoft} onPress={(i) => handleScreenButtonPress(i + 1)} />
            <NiInfoBar
              badgeText={badgeText}
              badgeColor={badgeColor}
              objectName="NativeOS 2.4.0 · System"
              lastMcpBanner={lastMcpBanner}
              quickEditInfo={quickEditInfo}
              cpuPct={cpuPct}
              bpm={invention.bpm}
              activeSceneIdx={activeSceneIdx}
              accent={accent}
            />
            {nativeOs.subPage === 'unlock' ? (
              <div className="p-3 flex-1 flex flex-col justify-between text-xs font-mono">
                <div className="space-y-1.5 my-auto">
                  {[
                    'Storage & USB Mode',
                    'Factory Reset',
                    'Advanced Features (SSH / VST / MCP / SCRIPTS)',
                  ].map((row, idx) => (
                    <div
                      key={row}
                      className={`px-2.5 py-2 border flex items-center justify-between ${
                        idx === 2
                          ? 'bg-[#191919] border-white text-white'
                          : 'bg-[#090909] border-[#222222] text-[#8E8E8E]'
                      }`}
                    >
                      <span className="truncate">{row}</span>
                      {idx === 2 && (
                        <span className="text-[10px] text-[#FF5A1F]">
                          {nativeOs.unlocked ? 'UNLOCKED' : 'LOCKED'}
                        </span>
                      )}
                    </div>
                  ))}
                </div>
                <div className="text-[10px] text-[#737373]">
                  Maschine 3.7.3 · Built-in Resources
                </div>
              </div>
            ) : nativeOs.subPage === 'vst-list' ? (
              <div className="p-3 flex-1 flex flex-col gap-2 text-xs font-mono">
                <div className="text-[10px] text-[#8E8E8E]">
                  /run/media/mmcblk0p1/Native Instruments/VST
                </div>
                <div className="space-y-1 flex-1 overflow-y-auto">
                  {nativeOs.customVsts.map((vst) => (
                    <div
                      key={vst}
                      className="px-2.5 py-1.5 bg-[#0D0D0D] border border-[#222222] flex items-center justify-between text-[#E5E5E5]"
                    >
                      <span>{vst}</span>
                      <span className="text-[10px] text-[#22C55E]">OK</span>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <div className="p-3 flex-1 flex flex-col justify-between">
                <div className="grid grid-cols-4 gap-2 my-auto">
                  {ENHANCEMENT_FEATURES.map((feat, idx) => {
                    const tileNum = idx + 1;
                    const isSelected = selIdx === tileNum;
                    const isOn = featureStates[feat.id];
                    return (
                      <button
                        key={feat.id}
                        type="button"
                        onClick={() => onSettingsAction?.(0, tileNum)}
                        className={`p-2 border text-center flex flex-col items-center justify-between h-28 cursor-pointer ${
                          isSelected
                            ? 'bg-[#1C1C1C] border-white'
                            : 'bg-[#0C0C0C] border-[#262626] hover:border-[#525252]'
                        }`}
                      >
                        <span className="text-[9px] font-mono text-[#737373]">
                          0{tileNum}
                        </span>
                        <span className="text-xs font-mono font-bold text-white tracking-wider">
                          {feat.tile}
                        </span>
                        <span
                          className={`text-[10px] font-mono font-semibold ${
                            isOn ? 'text-[#22C55E]' : 'text-[#737373]'
                          }`}
                        >
                          {isOn ? 'ON' : 'OFF'}
                        </span>
                      </button>
                    );
                  })}
                </div>
                <div className="text-[10px] font-mono text-[#8E8E8E] truncate pt-2 border-t border-[#1F1F1F]">
                  {nativeOs.lastNotice}
                </div>
              </div>
            )}
          </div>

          {/* Display B */}
          <div className="flex flex-col justify-between bg-[#000000] border border-[#1F1F1F] overflow-hidden aspect-[480/272]">
            <NiSoftButtonBar buttons={rightSoft} onPress={(i) => handleScreenButtonPress(i + 5)} />
            {nativeOs.subPage === 'unlock' ? (
              <div className="p-4 flex-1 flex flex-col justify-between font-mono text-xs">
                <div>
                  <div className="text-sm font-semibold text-white mb-2">
                    Unlock Advanced Features
                  </div>
                  <p className="text-[11px] text-[#A3A3A3] leading-relaxed">
                    Enables SSH root access, untested Linux VST2/VST3 plug-ins, MCP Server on :3019, and SCRIPTS (Custom Resources).
                  </p>
                </div>
                <div className="text-[11px] text-[#FF5A1F]">
                  UNLOCK (Button 8) &rarr;
                </div>
              </div>
            ) : nativeOs.subPage === 'vst-list' ? (
              <div className="p-4 flex-1 flex flex-col justify-between font-mono text-xs">
                <div>
                  <div className="text-sm font-semibold text-white mb-1">
                    EnhancementsVstListPage
                  </div>
                  <p className="text-[11px] text-[#A3A3A3] leading-relaxed">
                    {nativeOs.customVsts.length} Linux VST3 bundles indexed from SD card.
                  </p>
                </div>
                <div className="text-[10px] text-[#737373]">
                  glibc &lt;= 2.35 · /ni/plugins/vst
                </div>
              </div>
            ) : !activeFeature ? (
              <div className="p-4 flex-1 flex flex-col justify-between font-mono">
                <div className="space-y-2 my-auto">
                  <div className="text-sm font-semibold text-white">
                    Advanced Developer Tools
                  </div>
                  <p className="text-[11px] text-[#A3A3A3] leading-relaxed">
                    Push the 4-D encoder left or right or click a tile to inspect.
                  </p>
                </div>
                <div className="text-[10px] text-[#737373]">4D Left/Right · BACK</div>
              </div>
            ) : (
              <div className="p-3.5 flex-1 flex flex-col justify-between font-mono">
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-semibold text-white">
                      {activeFeature.name}
                    </span>
                    <span
                      className={`text-xs font-bold ${
                        isSelectedOn ? 'text-[#22C55E]' : 'text-[#737373]'
                      }`}
                    >
                      {isSelectedOn ? 'On' : 'Off'}
                    </span>
                  </div>
                  <p className="text-[11px] text-[#A3A3A3] leading-relaxed">
                    {activeFeature.description}
                  </p>
                </div>
                <div className="pt-2 border-t border-[#1F1F1F] text-[11px] text-[#38BDF8] space-y-0.5">
                  {activeFeature.id === 'ssh' && (
                    <>
                      <div>ssh root@maschine-plus.local</div>
                      {nativeOs.sshEnabled && nativeOs.sshPassword && (
                        <div className="text-[#F59E0B]">Password: {nativeOs.sshPassword}</div>
                      )}
                    </>
                  )}
                  {activeFeature.id === 'custom-vst' && (
                    <div>Found: {nativeOs.customVsts.join(', ')}</div>
                  )}
                  {activeFeature.id === 'mcp-server' && (
                    <div>
                      http://maschine-plus.local:3019 {nativeOs.mcpEnabled ? '(ON)' : '(OFF)'}
                    </div>
                  )}
                  {activeFeature.id === 'custom-resources' && (
                    <div>
                      {nativeOs.scriptsEnabled ? 'Custom/3.7.3' : 'Built-in/3.7.3'}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  // Helper: dB label from normalized 0..1 gain
  const toDbLabel = (lin: number) => {
    if (lin <= 0.005) return '-∞ dB';
    const db = 20 * Math.log10(lin);
    return `${db >= 0 ? '+' : ''}${db.toFixed(1)} dB`;
  };

  // ========================== 2. MIXER SCREEN MODE (MixerPageColorDisplayBase.lua + MixerPage.txt) ==========================
  if (screenMode === 'mixer') {
    const soundOffset = selectedPadId >= 8 ? 8 : 0;
    const isGroupView = controlScope !== 'sound';
    const formatPanLabel = (panVal: number) =>
      Math.abs(panVal) < 0.02
        ? 'C'
        : `${panVal < 0 ? 'L' : 'R'}${Math.round(Math.abs(panVal) * 100)}`;

    const leftStripItems = isGroupView
      ? GROUP_IDS.slice(0, 4).map((gid, i) => ({ kind: 'group' as const, gid, idx: i }))
      : pads.slice(soundOffset, soundOffset + 4).map((p, i) => ({ kind: 'sound' as const, pad: p, idx: i }));

    const rightStripItems = isGroupView
      ? GROUP_IDS.slice(4, 8).map((gid, i) => ({ kind: 'group' as const, gid, idx: i + 4 }))
      : pads.slice(soundOffset + 4, soundOffset + 8).map((p, i) => ({ kind: 'sound' as const, pad: p, idx: i + 4 }));

    const renderMixerStrip = (
      item:
        | { kind: 'group'; gid: GroupId; idx: number }
        | { kind: 'sound'; pad: PadConfig; idx: number }
    ) => {
      const isGrp = item.kind === 'group';
      const bank = isGrp ? invention.groupBanks?.[item.gid] : undefined;
      const isFocused = isGrp
        ? item.gid === activeGroup && controlScope === 'group'
        : item.pad.id === selectedPadId && controlScope === 'sound';
      const shortBadge = isGrp ? item.gid : `${item.pad.id + 1}`;
      const longName = isGrp ? bank?.name || `Group ${item.gid}` : item.pad.label;
      const color = isGrp
        ? bank?.color || GROUP_COLORS[item.gid]
        : item.pad.muted
        ? '#525252'
        : item.pad.color || accent;
      const levelNorm = isGrp ? bank?.volume ?? 0.85 : item.pad.muted ? 0 : item.pad.gain;
      const rawLevel = isGrp ? bank?.volume ?? 0.85 : item.pad.gain;
      const panVal = isGrp ? bank?.pan ?? 0 : item.pad.pan ?? 0;
      const isMuted = isGrp ? false : !!item.pad.muted;
      const isSolo = isGrp ? false : !!item.pad.solo;
      const levelPct = Math.round(rawLevel * 100);
      const meterPctL = isPlaying
        ? Math.min(100, Math.max(6, Math.round(levelNorm * (72 + ((currentStep * 13 + item.idx * 7) % 28)))))
        : Math.round(levelNorm * 68);
      const meterPctR = isPlaying
        ? Math.min(100, Math.max(5, Math.round(levelNorm * (68 + ((currentStep * 17 + item.idx * 5) % 30)))))
        : Math.round(levelNorm * 64);

      const handleFaderPointer = (e: React.MouseEvent<HTMLDivElement>) => {
        e.stopPropagation();
        const rect = e.currentTarget.getBoundingClientRect();
        const nextVal = Math.max(0, Math.min(1, 1 - (e.clientY - rect.top) / rect.height));
        if (isGrp) {
          onSelectGroup?.(item.gid);
          onSelectControlScope?.('group');
          onUpdateGroupVolume?.(item.gid, nextVal);
        } else {
          onSelectPad?.(item.pad.id);
          onSelectControlScope?.('sound');
          onUpdatePad?.(item.pad.id, { gain: nextVal });
        }
      };

      const handlePanPointer = (e: React.MouseEvent<HTMLDivElement>) => {
        e.stopPropagation();
        const rect = e.currentTarget.getBoundingClientRect();
        const nextPan = Math.max(-1, Math.min(1, ((e.clientX - rect.left) / rect.width) * 2 - 1));
        if (isGrp) {
          onSelectGroup?.(item.gid);
          onSelectControlScope?.('group');
          onUpdateGroupPan?.(item.gid, nextPan);
        } else {
          onSelectPad?.(item.pad.id);
          onSelectControlScope?.('sound');
          onUpdatePad?.(item.pad.id, { pan: nextPan });
        }
      };

      return (
        <div
          key={isGrp ? item.gid : item.pad.id}
          onClick={() => {
            if (isGrp) {
              onSelectGroup?.(item.gid);
              onSelectControlScope?.('group');
            } else {
              onSelectPad?.(item.pad.id);
              onSelectControlScope?.('sound');
            }
          }}
          className={`h-full flex flex-col border-r border-[#1F1F1F] last:border-r-0 cursor-pointer select-none transition-colors ${
            isFocused ? 'bg-[#191919]' : 'bg-[#0B0B0B] hover:bg-[#111111]'
          }`}
        >
          {/* Colored MixerBar Header (NameShort + NameLong, inverted when focused) */}
          <div
            className="flex items-center gap-1 px-1.5 h-[22px] shrink-0"
            style={{
              backgroundColor: isFocused ? color : '#181818',
              borderBottom: `2px solid ${color}`,
            }}
          >
            <span
              className="px-1 h-[14px] inline-flex items-center justify-center text-[9px] font-mono font-bold shrink-0"
              style={{
                backgroundColor: isFocused ? '#050505' : color,
                color: isFocused ? color : '#050505',
              }}
            >
              {shortBadge}
            </span>
            <span
              className={`text-[9px] font-sans font-semibold truncate ${
                isFocused ? 'text-[#050505]' : 'text-[#E5E5E5]'
              }`}
            >
              {longName}
            </span>
          </div>

          {/* Mute / Solo / Plug-in Slot Dots */}
          <div className="flex items-center justify-between px-1.5 h-[16px] bg-[#101010] border-b border-[#1D1D1D] shrink-0">
            <div className="flex items-center gap-[3px]">
              <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: color }} />
              <span className="w-1.5 h-1.5 rounded-full bg-[#3A3A3A]" />
              <span className="w-1.5 h-1.5 rounded-full bg-[#242424]" />
            </div>
            {!isGrp ? (
              <div className="flex items-center gap-0.5">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onUpdatePad?.(item.pad.id, { muted: !item.pad.muted });
                  }}
                  className={`px-1 text-[7px] font-mono font-bold leading-tight cursor-pointer ${
                    isMuted ? 'bg-[#EF4444] text-white' : 'bg-[#262626] text-[#8E8E8E]'
                  }`}
                >
                  M
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onUpdatePad?.(item.pad.id, { solo: !item.pad.solo });
                  }}
                  className={`px-1 text-[7px] font-mono font-bold leading-tight cursor-pointer ${
                    isSolo ? 'bg-[#F59E0B] text-[#050505]' : 'bg-[#262626] text-[#8E8E8E]'
                  }`}
                >
                  S
                </button>
              </div>
            ) : (
              <span className="text-[7px] font-mono text-[#737373]">GRP</span>
            )}
          </div>

          {/* Vertical Stereo L/R Level Meters + Interactive Volume Fader Strip */}
          <div className="flex-1 flex items-stretch justify-center gap-2 px-2 py-2 min-h-0">
            {/* Stereo L/R Meters */}
            <div className="flex items-end gap-[2px] w-[14px] h-full py-0.5">
              <div className="flex-1 h-full bg-[#050505] border border-[#222222] flex items-end overflow-hidden">
                <div
                  className="w-full transition-all duration-75"
                  style={{ height: `${meterPctL}%`, backgroundColor: isMuted ? '#525252' : color }}
                />
              </div>
              <div className="flex-1 h-full bg-[#050505] border border-[#222222] flex items-end overflow-hidden">
                <div
                  className="w-full transition-all duration-75"
                  style={{ height: `${meterPctR}%`, backgroundColor: isMuted ? '#525252' : color }}
                />
              </div>
            </div>

            {/* Interactive Volume Strip + Arrow Handle */}
            <div
              onClick={handleFaderPointer}
              title="Click to adjust volume"
              className="relative w-[16px] h-full flex items-center justify-center cursor-ns-resize"
            >
              <div className="w-[4px] h-full bg-[#242424] relative overflow-hidden">
                <div
                  className="absolute bottom-0 left-0 right-0"
                  style={{
                    height: `${levelPct}%`,
                    backgroundColor: isFocused ? '#FFFFFF' : color,
                  }}
                />
              </div>
              {/* Horizontal fader cap / arrow marker */}
              <div
                className="absolute left-0 right-0 h-[4px] -translate-y-1/2 pointer-events-none"
                style={{
                  bottom: `${Math.max(2, Math.min(96, levelPct))}%`,
                  backgroundColor: isFocused ? '#FFFFFF' : '#D4D4D4',
                  boxShadow: '0 0 0 1px #000000',
                }}
              />
            </div>

            {/* Subtle dB Tick Rail */}
            <div className="flex flex-col justify-between text-[6px] font-mono text-[#525252] py-0.5 select-none">
              <span>+6</span>
              <span>0</span>
              <span>-6</span>
              <span>-12</span>
              <span>-∞</span>
            </div>
          </div>

          {/* Horizontal Pan Bar + Arrow Indicator */}
          <div className="px-2 pb-1 shrink-0">
            <div
              onClick={handlePanPointer}
              title="Click to adjust pan"
              className={`h-[8px] bg-[#050505] border relative cursor-ew-resize ${
                mixerParamMode === 'pan' && isFocused ? 'border-white' : 'border-[#262626]'
              }`}
            >
              <div className="absolute inset-y-0 left-1/2 w-[1px] bg-[#444444]" />
              <div
                className="absolute top-[-1px] bottom-[-1px] w-[4px] -translate-x-1/2"
                style={{
                  left: `${50 + panVal * 44}%`,
                  backgroundColor: mixerParamMode === 'pan' ? '#FFFFFF' : color,
                }}
              />
            </div>
          </div>

          {/* Large Value Readout + Headroom dB */}
          <div className="px-1.5 pb-1.5 pt-0.5 bg-[#090909] border-t border-[#1D1D1D] text-center shrink-0">
            <div className="text-[12px] font-sans font-bold text-white tabular-nums leading-tight">
              {mixerParamMode === 'pan' ? formatPanLabel(panVal) : `${levelPct}%`}
            </div>
            <div className="text-[8px] font-mono text-[#737373] tabular-nums leading-none mt-0.5">
              {toDbLabel(rawLevel)}
            </div>
          </div>
        </div>
      );
    };

    return (
      <div className="bg-[#000000] p-2 rounded-[2px] border border-[#1B1B1B]">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {/* Display A: 4 Seamless Vertical MixerBar Strips (A–D or Sounds 1–4 / 9–12) */}
          <div className="flex flex-col bg-[#000000] border border-[#1F1F1F] overflow-hidden aspect-[480/272]">
            <NiSoftButtonBar buttons={leftSoft} onPress={(i) => handleScreenButtonPress(i + 1)} />
            {/* Mixer Scope & Mode Bar (4D Wheel Up/Down or click to switch Groups <-> Sounds / Vol <-> Pan) */}
            <div className="flex items-center justify-between px-1.5 h-[16px] bg-[#141414] border-b border-[#000000] text-[8px] font-mono shrink-0 gap-1">
              <div className="flex items-center gap-1 min-w-0">
                <button
                  type="button"
                  onClick={() => onSelectControlScope?.('group')}
                  className={`px-1.5 leading-tight cursor-pointer ${
                    isGroupView ? 'bg-white text-[#050505] font-bold' : 'text-[#8E8E8E] hover:text-white'
                  }`}
                >
                  GROUPS
                </button>
                <button
                  type="button"
                  onClick={() => onSelectControlScope?.('sound')}
                  className={`px-1.5 leading-tight cursor-pointer ${
                    !isGroupView ? 'bg-white text-[#050505] font-bold' : 'text-[#8E8E8E] hover:text-white'
                  }`}
                >
                  SOUNDS
                </button>
              </div>
              {!isGroupView && (
                <div className="flex items-center gap-[1px]">
                  {GROUP_IDS.map((gid) => {
                    const isCur = gid === activeGroup;
                    const gCol = invention.groupBanks?.[gid]?.color || GROUP_COLORS[gid];
                    return (
                      <button
                        key={gid}
                        type="button"
                        onClick={() => onSelectGroup?.(gid)}
                        className={`px-1 text-[7px] font-mono font-bold cursor-pointer ${
                          isCur ? 'text-[#050505]' : 'bg-[#1D1D1D] text-[#8E8E8E] hover:text-white'
                        }`}
                        style={isCur ? { backgroundColor: gCol } : undefined}
                      >
                        {gid}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
            <div className="flex-1 grid grid-cols-4 bg-[#000000] min-h-0">
              {leftStripItems.map(renderMixerStrip)}
            </div>
          </div>

          {/* Display B: 4 Seamless Vertical MixerBar Strips (E–H or Sounds 5–8 / 13–16) */}
          <div className="flex flex-col bg-[#000000] border border-[#1F1F1F] overflow-hidden aspect-[480/272]">
            <NiSoftButtonBar buttons={rightSoft} onPress={(i) => handleScreenButtonPress(i + 5)} />
            <div className="flex items-center justify-between px-2 h-[16px] bg-[#141414] border-b border-[#000000] text-[8px] font-mono shrink-0">
              <div className="flex items-center gap-1.5">
                <span className="text-[#8E8E8E] uppercase">
                  {isGroupView
                    ? 'KNOBS 1–8: GROUPS A–H'
                    : `GROUP ${activeGroup} · S${soundOffset + 1}–S${soundOffset + 8}`}
                </span>
                {!isGroupView && (
                  <button
                    type="button"
                    onClick={() => onSelectPad?.(soundOffset === 0 ? 8 : 0)}
                    className="text-white hover:text-[#FF5A1F] font-bold cursor-pointer"
                  >
                    {soundOffset === 0 ? '9–16 ▸' : '◂ 1–8'}
                  </button>
                )}
              </div>
              <button
                type="button"
                onClick={() => onToggleMixerParamMode?.()}
                className={`px-1.5 leading-tight font-bold cursor-pointer ${
                  mixerParamMode === 'pan'
                    ? 'bg-[#FF5A1F] text-[#050505]'
                    : 'bg-[#262626] text-white hover:bg-[#3A3A3A]'
                }`}
              >
                {mixerParamMode === 'pan' ? 'PAN' : 'VOLUME'}
              </button>
            </div>
            <div className="flex-1 grid grid-cols-4 bg-[#000000] min-h-0">
              {rightStripItems.map(renderMixerStrip)}
            </div>
          </div>
        </div>
      </div>
    );
  }

  // ========================== 3. SAMPLING SCREEN MODE (SamplingPageStudio.lua + SamplingPage.txt) ==========================
  if (screenMode === 'sampling') {
    const activeMeta = sampleMeta ?? maschineEngine.getSampleMeta(activeSampleId);
    const totalFrames = activeMeta?.lengthSamples ?? 176400;
    const totalDurSec = activeMeta?.duration ?? 4.0;
    const sampleLengthSamples = Math.round(((sampleEndPct - sampleStartPct) / 100) * totalFrames);
    const secs = (((sampleEndPct - sampleStartPct) / 100) * totalDurSec).toFixed(2);
    const meterL = isPlaying || slicePreviewPlaying ? Math.min(96, 42 + ((currentStep * 11) % 52)) : 18;
    const meterR = isPlaying || slicePreviewPlaying ? Math.min(94, 38 + ((currentStep * 15) % 50)) : 16;
    const loadedSamples = maschineEngine.listSamples();
    const editFuncLabels: Record<SampleEditFunc, string> = {
      truncate: 'TRUNCATE',
      normalize: 'NORMALIZE',
      reverse: 'REVERSE',
      fadeIn: 'FADE IN',
      fadeOut: 'FADE OUT',
      silence: 'SILENCE',
    };

    return (
      <div className="bg-[#000000] p-2 rounded-[2px] border border-[#1B1B1B]">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {/* Display A: RECORD | EDIT | SLICE | ZONE + InfoBar + StackLeft + Left ParamBar */}
          <div className="flex flex-col justify-between bg-[#000000] border border-[#1F1F1F] overflow-hidden aspect-[480/272]">
            <NiSoftButtonBar buttons={leftSoft} onPress={(i) => handleScreenButtonPress(i + 1)} />
            <NiInfoBar
              badgeText={badgeText}
              badgeColor={badgeColor}
              objectName={`${activePad.label} Sample`}
              lastMcpBanner={lastMcpBanner}
              quickEditInfo={quickEditInfo}
              cpuPct={cpuPct}
              bpm={invention.bpm}
              activeSceneIdx={activeSceneIdx}
              accent={accent}
            />

            <div className="flex-1 bg-[#000000] overflow-hidden relative min-h-0">
              {samplingTab === 'record' ? (
                /* MasterLevelMeter + HWRecordingHistory */
                <div className="h-full p-2.5 flex flex-col justify-between bg-[#070707] font-mono">
                  <div className="space-y-2">
                    <div className="flex items-center justify-between text-[9px] text-[#A3A3A3]">
                      <span>INPUT 1L+1R · THRESHOLD -12.0 dB</span>
                      <span className={isPlaying ? 'text-[#22C55E]' : 'text-[#737373]'}>
                        {isPlaying ? 'WAIT FOR SIGNAL' : 'READY'}
                      </span>
                    </div>
                    {(['L', 'R'] as const).map((ch, idx) => {
                      const pct = idx === 0 ? meterL : meterR;
                      return (
                        <div key={ch} className="flex items-center gap-2">
                          <span className="text-[9px] text-[#8E8E8E] w-3">{ch}</span>
                          <div className="flex-1 h-4 bg-[#121212] border border-[#262626] relative overflow-hidden">
                            <div
                              className="h-full transition-all duration-75"
                              style={{
                                width: `${pct}%`,
                                background:
                                  'linear-gradient(90deg, #22C55E 0%, #22C55E 68%, #F59E0B 85%, #EF4444 100%)',
                              }}
                            />
                            {/* Threshold slider line */}
                            <div
                              className="absolute inset-y-0 w-[2px] bg-white"
                              style={{ left: '58%' }}
                            />
                          </div>
                          <span className="w-2 h-2 rounded-full bg-[#262626]" />
                        </div>
                      );
                    })}
                    <div className="flex justify-between text-[7px] text-[#666666] px-5 tabular-nums">
                      <span>-48</span>
                      <span>-24</span>
                      <span>-12</span>
                      <span>-6</span>
                      <span>0 dB</span>
                    </div>
                  </div>
                  {/* Loaded Samples / Takes */}
                  <div className="pt-2 border-t border-[#1D1D1D]">
                    <div className="text-[8px] text-[#737373] mb-1">
                      SAMPLE POOL ({loadedSamples.length}) · BTN 5 LOAD WAV · BTN 6 DEMO
                    </div>
                    <div className="grid grid-cols-2 gap-1.5 h-8">
                      {loadedSamples.slice(0, 4).map((sm) => (
                        <div
                          key={sm.bufferId}
                          className={`border px-1.5 flex items-center justify-between text-[8px] truncate ${
                            sm.bufferId === activeSampleId
                              ? 'border-white bg-[#1A1A1A] text-white'
                              : 'border-[#222222] bg-[#0D0D0D] text-[#8E8E8E]'
                          }`}
                        >
                          <span className="truncate">{sm.name}</span>
                          <span className="ml-1 shrink-0">{sm.duration.toFixed(1)}s</span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              ) : samplingTab === 'zone' ? (
                /* ZoneMapEditor (key/velocity grid + mini piano strip) */
                <div className="h-full flex flex-col bg-[#070707] p-1.5 gap-1">
                  <div className="flex-1 relative border border-[#242424] bg-[#0D0D0D] grid grid-cols-12 grid-rows-4">
                    {Array.from({ length: 48 }).map((_, i) => (
                      <div key={i} className="border-r border-b border-[#181818]" />
                    ))}
                    <div
                      className="absolute border border-white flex items-center justify-center text-[9px] font-mono font-bold text-[#050505] truncate px-1"
                      style={{
                        left: `${Math.max(4, sampleStartPct * 0.6)}%`,
                        width: `${Math.max(20, (sampleEndPct - sampleStartPct) * 0.6)}%`,
                        top: '12%',
                        height: '72%',
                        backgroundColor: `${accent}CC`,
                      }}
                    >
                      {activePad.label}
                    </div>
                  </div>
                  <div className="h-4 grid grid-cols-14 gap-[1px]">
                    {['C', 'D', 'E', 'F', 'G', 'A', 'B', 'C', 'D', 'E', 'F', 'G', 'A', 'B'].map(
                      (k, idx) => (
                        <div
                          key={idx}
                          className={`text-[7px] font-mono flex items-center justify-center ${
                            idx === 7 ? 'bg-[#FFFFFF] text-[#050505] font-bold' : 'bg-[#262626] text-[#A3A3A3]'
                          }`}
                        >
                          {k}
                        </div>
                      )
                    )}
                  </div>
                </div>
              ) : (
                /* EditWaveEditorOV / SliceWaveEditorOV */
                <canvas
                  ref={scopeCanvasRef}
                  width={480}
                  height={145}
                  className="w-full h-full block"
                />
              )}
            </div>

            <NiParamBar
              slots={leftSlots}
              pageLabel={fallbackLayout.leftPageLabel}
              accent={accent}
            />
          </div>

          {/* Display B: Soft Buttons + InfoBarRight + Zoomed Stereo Waveform + Right ParamBar */}
          <div className="flex flex-col justify-between bg-[#000000] border border-[#1F1F1F] overflow-hidden aspect-[480/272]">
            <NiSoftButtonBar
              buttons={rightSoft}
              mergedArrowMode={samplingTab === 'edit'}
              onPress={(i) => handleScreenButtonPress(i + 5)}
            />
            <div className="px-2 h-[22px] bg-[#1C1C1C] border-y border-[#000000] flex items-center justify-between text-[9px] font-mono shrink-0">
              <div className="flex items-center gap-1.5 min-w-0">
                <span
                  className="px-1.5 h-[14px] inline-flex items-center justify-center text-[8px] font-bold text-[#050505] shrink-0"
                  style={{ backgroundColor: samplingTab === 'slice' && slicePreviewPlaying ? '#22C55E' : badgeColor }}
                >
                  {samplingTab === 'edit'
                    ? editFuncLabels[sampleEditFunc]
                    : samplingTab === 'slice'
                    ? `${sliceMode.toUpperCase()}${sliceMode === 'manual' ? ' · CHOP' : ''}`
                    : samplingTab.toUpperCase()}
                </span>
                <span className="text-white font-semibold truncate">
                  {activeMeta?.name ?? activePad.label}
                </span>
              </div>
              <span className="text-[#A3A3A3] tabular-nums shrink-0 ml-2">
                {samplingTab === 'slice' ? (
                  <>
                    <span className="text-white font-bold">{slices.length}</span>
                    <span className="text-[#737373]"> SLC · </span>
                    <span className="text-white font-bold">{sampleZoom.toFixed(0)}x</span>
                  </>
                ) : (
                  <>
                    {sampleLoopEnabled && (
                      <span className="text-[#22C55E] font-bold mr-1.5">LOOP</span>
                    )}
                    <span className="text-white font-bold">{secs}s</span>
                    <span className="text-[#737373]"> · {sampleLengthSamples.toLocaleString()}</span>
                  </>
                )}
              </span>
            </div>
            <div className="flex-1 bg-[#000000] overflow-hidden relative min-h-0">
              <canvas
                ref={rightWaveCanvasRef}
                width={480}
                height={150}
                className="w-full h-full block"
              />
            </div>
            <NiParamBar
              slots={rightSlots}
              pageLabel={fallbackLayout.rightPageLabel}
              accent={accent}
            />
          </div>
        </div>
      </div>
    );
  }

  // ========================== 4. PAD MODE / KEYBOARD / CHORDS / SELECT / MUTE / SOLO / PATTERN / DUPLICATE (ScreenWithGridStudio.lua 1:1) ==========================
  if (
    screenMode === 'padmode' ||
    screenMode === 'keyboard' ||
    screenMode === 'chords' ||
    screenMode === 'select' ||
    screenMode === 'mute' ||
    screenMode === 'solo' ||
    screenMode === 'pattern' ||
    screenMode === 'duplicate'
  ) {
    const isGridGroupScreen =
      screenMode === 'padmode' ||
      screenMode === 'select' ||
      screenMode === 'mute' ||
      screenMode === 'solo' ||
      screenMode === 'pattern' ||
      screenMode === 'duplicate';
    const baseMidi = 48 + baseKeyOffset;
    const baseNoteName = formatMidiNoteName(baseMidi);
    const scaleDef = SCALE_DEFINITIONS[scaleMode];
    const activeChord = getChordPadInfo(0, baseKeyOffset, scaleMode, chordType);

    return (
      <div className="bg-[#000000] p-2 rounded-[2px] border border-[#1B1B1B]">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {/* Display A (Left): Mode Tabs + InfoBar + 2x4 GroupButtons or Pitch Strip + Left ParamBar */}
          <div className="flex flex-col justify-between bg-[#000000] border border-[#1F1F1F] overflow-hidden aspect-[480/272]">
            <NiSoftButtonBar buttons={leftSoft} onPress={(i) => handleScreenButtonPress(i + 1)} />
            <NiInfoBar
              badgeText={badgeText}
              badgeColor={badgeColor}
              objectName={activePad.label}
              lastMcpBanner={lastMcpBanner}
              quickEditInfo={quickEditInfo}
              rightLabel={
                screenMode === 'select'
                  ? 'SELECTED'
                  : screenMode === 'mute'
                  ? 'MUTED'
                  : screenMode === 'solo'
                  ? 'SOLOED'
                  : screenMode === 'pattern'
                  ? 'PATTERN'
                  : screenMode === 'duplicate'
                  ? 'SOURCE'
                  : screenMode === 'padmode'
                  ? 'BASE KEY'
                  : 'ROOT NOTE'
              }
              rightValue={
                screenMode === 'select'
                  ? `${selectedPadIds.length}/16${multiSelect ? ' MULTI' : ''}`
                  : screenMode === 'mute'
                  ? `${pads.filter((p) => p.muted).length}/16`
                  : screenMode === 'solo'
                  ? `${pads.filter((p) => p.solo).length}/16`
                  : screenMode === 'pattern'
                  ? `GRP ${activeGroup}`
                  : screenMode === 'duplicate'
                  ? `S${activePad.id + 1}`
                  : baseNoteName
              }
              cpuPct={cpuPct}
              bpm={invention.bpm}
              activeSceneIdx={activeSceneIdx}
              accent={accent}
            />

            <div className="flex-1 p-2 flex flex-col justify-center bg-[#060606] overflow-hidden min-h-0">
              {isGridGroupScreen ? (
                /* Real NI 2x4 GroupButtons Matrix (A–H) with mini LevelMeter */
                <div className="grid grid-cols-4 gap-1.5 h-full">
                  {GROUP_IDS.map((gid, gIdx) => {
                    const isFocusedGrp = gid === activeGroup;
                    const bank = invention.groupBanks?.[gid];
                    const gCol = bank?.color || GROUP_COLORS[gid];
                    const gVol = bank?.volume ?? 0.85;
                    const gMeter = isPlaying
                      ? Math.min(100, Math.round(gVol * (65 + ((currentStep * 13 + gIdx * 9) % 35))))
                      : Math.round(gVol * 45);
                    return (
                      <button
                        key={gid}
                        type="button"
                        onClick={() => onSelectGroup?.(gid)}
                        className={`relative p-1.5 flex flex-col justify-between text-left border cursor-pointer overflow-hidden transition-colors ${
                          isFocusedGrp
                            ? 'border-white text-[#050505]'
                            : 'border-[#2B2B2B] bg-[#141414] text-[#E5E5E5] hover:border-[#666666]'
                        }`}
                        style={{
                          backgroundColor: isFocusedGrp ? gCol : '#141414',
                          borderLeftWidth: '3px',
                          borderLeftColor: gCol,
                        }}
                      >
                        <div className="flex items-center justify-between w-full pr-1.5">
                          <span className="text-[11px] font-mono font-bold leading-none">
                            {gid}
                          </span>
                          <span
                            className={`text-[8px] font-mono ${
                              isFocusedGrp ? 'text-[#050505]/70' : 'text-[#737373]'
                            }`}
                          >
                            {Math.round(gVol * 100)}%
                          </span>
                        </div>
                        <div
                          className={`text-[9px] font-sans font-semibold truncate pr-1.5 ${
                            isFocusedGrp ? 'text-[#050505]' : 'text-[#D4D4D4]'
                          }`}
                        >
                          {bank?.name || `Group ${gid}`}
                        </div>
                        {/* Mini Vertical LevelMeter edge bar */}
                        <div
                          className="absolute right-0 top-0 bottom-0 w-[3px]"
                          style={{ backgroundColor: isFocusedGrp ? 'rgba(0,0,0,0.2)' : '#0A0A0A' }}
                        >
                          <div
                            className="absolute bottom-0 left-0 right-0 transition-all duration-75"
                            style={{
                              height: `${gMeter}%`,
                              backgroundColor: isFocusedGrp ? '#050505' : gCol,
                            }}
                          />
                        </div>
                      </button>
                    );
                  })}
                </div>
              ) : (
                <div className="flex flex-col justify-center gap-2.5 px-1">
                  <div className="flex items-center justify-between text-[11px] font-mono">
                    <span className="text-white font-semibold uppercase truncate">
                      {activePad.label} · {baseNoteName}
                    </span>
                    <span className="text-[#A3A3A3] truncate">
                      {scaleDef.label}
                      {screenMode === 'chords'
                        ? ` · ${chordPlayMode === 'chdset' ? 'Chd Set' : CHORD_DEFINITIONS[chordType].label}`
                        : ''}
                    </span>
                  </div>

                  {/* Chromatic 12-Note Pitch Strip */}
                  <div className="grid grid-cols-12 gap-[2px] w-full h-11">
                    {CHROMATIC_NOTE_NAMES.map((name, semitoneIdx) => {
                      const rootOffset = ((baseMidi % 12) + 12) % 12;
                      const relSemitone = (semitoneIdx - rootOffset + 12) % 12;
                      const isInScale = scaleDef.intervals.includes(relSemitone);
                      const isInChord =
                        screenMode === 'chords' &&
                        activeChord.intervals.some((iv) => ((iv % 12) + 12) % 12 === relSemitone);
                      const isRootKey = relSemitone === 0;
                      const highlight = screenMode === 'chords' ? isInChord : isInScale;

                      return (
                        <div
                          key={name}
                          className={`flex flex-col items-center justify-end pb-1 border text-[8px] font-mono font-bold ${
                            isRootKey
                              ? 'bg-[#FFFFFF] border-white text-[#050505]'
                              : highlight
                              ? 'bg-[#262626] border-[#525252] text-white'
                              : 'bg-[#0D0D0D] border-[#1F1F1F] text-[#525252]'
                          }`}
                        >
                          {highlight && (
                            <span
                              className="w-2.5 h-1 mb-1.5"
                              style={{ backgroundColor: isRootKey ? '#050505' : accent }}
                            />
                          )}
                          <span>{name}</span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            <NiParamBar
              slots={leftSlots}
              pageLabel={fallbackLayout.leftPageLabel}
              accent={accent}
            />
          </div>

          {/* Display B (Right - ScreenWithGridStudio): FULL-HEIGHT 4x4 GridPad Matrix (NO InfoBar / NO ParamBar!) */}
          <div className="flex flex-col bg-[#000000] border border-[#1F1F1F] overflow-hidden aspect-[480/272]">
            <NiSoftButtonBar buttons={rightSoft} onPress={(i) => handleScreenButtonPress(i + 5)} />

            <div className="p-1.5 grid grid-cols-4 gap-1 flex-1 bg-[#050505] min-h-0">
              {PAD_ROWS.flat().map((pIdx) => {
                const padObj = pads[pIdx];
                const isSelected =
                  screenMode === 'select'
                    ? selectedPadIds.includes(pIdx)
                    : screenMode === 'mute'
                    ? !padObj?.muted
                    : screenMode === 'solo'
                    ? Boolean(padObj?.solo)
                    : isGridGroupScreen
                    ? pIdx === selectedPadId
                    : false;
                const kInfo = getKeyboardPadNote(pIdx, baseKeyOffset, scaleMode);
                const chordInfo = getChordPadInfo(pIdx, baseKeyOffset, scaleMode, chordType);
                const isRoot = !isGridGroupScreen && kInfo.isRoot;
                const cellColor =
                  isGridGroupScreen
                    ? screenMode === 'solo' && padObj?.solo
                      ? '#F59E0B'
                      : screenMode === 'mute' && padObj?.muted
                      ? '#525252'
                      : padObj?.color || accent
                    : activePad.color || accent;
                const padText =
                  screenMode === 'keyboard'
                    ? kInfo.noteName
                    : screenMode === 'chords'
                    ? chordInfo.chordName
                    : screenMode === 'pattern'
                    ? `Pat ${pIdx + 1}`
                    : padObj?.label || `Sound ${pIdx + 1}`;
                const padMeter =
                  padObj && !padObj.muted
                    ? isPlaying
                      ? Math.min(100, Math.round(padObj.gain * (50 + ((currentStep * 17 + pIdx * 11) % 50))))
                      : Math.round(padObj.gain * 32)
                    : 0;

                return (
                  <button
                    key={pIdx}
                    type="button"
                    onClick={() => {
                      if (screenMode === 'select') {
                        onToggleSelectPad?.(pIdx);
                        return;
                      }
                      if (screenMode === 'mute') {
                        onTogglePadMute?.(pIdx);
                        return;
                      }
                      if (screenMode === 'solo') {
                        onTogglePadSolo?.(pIdx);
                        return;
                      }
                      if (screenMode === 'duplicate') {
                        onDuplicatePadTrack?.(pIdx);
                        return;
                      }
                      if (screenMode === 'pattern') {
                        onSelectPad?.(pIdx);
                        return;
                      }
                      if (screenMode === 'padmode') onSelectPad?.(pIdx);
                      onTriggerPad?.(pIdx, fixedVelocity ? 1.0 : 0.92);
                    }}
                    className={`relative px-2 py-1 flex flex-col justify-between text-left border cursor-pointer overflow-hidden transition-colors ${
                      isRoot
                        ? 'bg-[#FFFFFF] border-white text-[#050505]'
                        : isSelected
                        ? 'border-white text-[#050505]'
                        : 'border-[#262626] text-[#E5E5E5] hover:border-[#666666]'
                    }`}
                    style={
                      !isRoot
                        ? {
                            backgroundColor: isSelected ? cellColor : '#121212',
                            borderLeftWidth: '3px',
                            borderLeftColor: cellColor,
                          }
                        : undefined
                    }
                  >
                    <div className="flex items-center justify-between w-full pr-1">
                      <span
                        className={`text-[9px] font-mono tabular-nums ${
                          isRoot || isSelected ? 'text-[#050505]/70 font-bold' : 'text-[#737373]'
                        }`}
                      >
                        {pIdx + 1}
                      </span>
                      {isGridGroupScreen && padObj?.muted && (
                        <span className="text-[7px] font-mono font-bold px-1 bg-[#EF4444] text-white">
                          M
                        </span>
                      )}
                      {screenMode === 'solo' && padObj?.solo && (
                        <span className="text-[7px] font-mono font-bold px-1 bg-[#050505] text-[#F59E0B]">
                          S
                        </span>
                      )}
                      {screenMode === 'select' && isSelected && (
                        <span className="text-[7px] font-mono font-bold px-1 bg-[#050505] text-white">
                          SEL
                        </span>
                      )}
                    </div>
                    <span
                      className={`text-[10px] font-sans font-semibold truncate pr-1 ${
                        isRoot || isSelected ? 'text-[#050505]' : 'text-[#ECECEC]'
                      }`}
                    >
                      {padText}
                    </span>
                    {/* Vertical PadLevelMeter edge bar on Grid screens */}
                    {isGridGroupScreen && (
                      <div
                        className="absolute right-0 top-0 bottom-0 w-[3px]"
                        style={{ backgroundColor: isSelected ? 'rgba(0,0,0,0.2)' : '#0A0A0A' }}
                      >
                        <div
                          className="absolute bottom-0 left-0 right-0 transition-all duration-75"
                          style={{
                            height: `${padMeter}%`,
                            backgroundColor: isSelected ? '#050505' : cellColor,
                          }}
                        />
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    );
  }

  // ========================== 5. STEP MODE SCREEN (StepPageStudio.lua + ArrangerPage.txt) ==========================
  if (screenMode === 'step') {
    const padSteps = pattern.steps[selectedPadId] || Array(16).fill(0);
    const padPitches = pattern.pitches?.[selectedPadId] || Array(16).fill(0);

    return (
      <div className="bg-[#000000] p-2 rounded-[2px] border border-[#1B1B1B]">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {/* Display A: STEP / CLEAR / DOUBLE / KEYBOARD + InfoBar + PatternEditorOverview + Left ParamBar */}
          <div className="flex flex-col justify-between bg-[#000000] border border-[#1F1F1F] overflow-hidden aspect-[480/272]">
            <NiSoftButtonBar buttons={leftSoft} onPress={(i) => handleScreenButtonPress(i + 1)} />
            <NiInfoBar
              badgeText={badgeText}
              badgeColor={badgeColor}
              objectName={activePad.label}
              lastMcpBanner={lastMcpBanner}
              quickEditInfo={quickEditInfo}
              rightLabel="SUBDIV"
              rightValue={stepGridSubdiv}
              cpuPct={cpuPct}
              bpm={invention.bpm}
              activeSceneIdx={activeSceneIdx}
              accent={accent}
            />

            {/* PatternEditorOverview (16-row x 16-step pattern overview with active sound highlight) */}
            <div className="flex-1 bg-[#060606] p-1.5 flex flex-col gap-[1px] overflow-hidden relative min-h-0">
              {Array.from({ length: 16 }).map((_, visIdx) => {
                const rowIdx = 15 - visIdx;
                const rowSteps = pattern.steps[rowIdx] || Array(16).fill(0);
                const pad = pads[rowIdx] || activePad;
                const isActiveRow = rowIdx === selectedPadId;

                return (
                  <button
                    key={rowIdx}
                    type="button"
                    onClick={() => onSelectPad?.(rowIdx)}
                    className={`flex-1 grid grid-cols-[18px_1fr] gap-1 items-stretch min-h-0 cursor-pointer ${
                      isActiveRow ? 'ring-1 ring-white bg-[#1A1A1A] z-10' : ''
                    }`}
                  >
                    <span
                      className={`text-[7px] font-mono font-bold flex items-center justify-center leading-none ${
                        isActiveRow ? 'text-[#050505]' : 'text-[#737373] bg-[#121212]'
                      }`}
                      style={isActiveRow ? { backgroundColor: pad.color || accent } : undefined}
                    >
                      {rowIdx + 1}
                    </span>
                    <div className="grid grid-cols-16 gap-[1px]">
                      {rowSteps.map((v, cIdx) => {
                        const isNow = isPlaying && currentStep === cIdx;
                        return (
                          <div
                            key={cIdx}
                            style={{
                              backgroundColor:
                                v > 0
                                  ? isNow
                                    ? '#FFFFFF'
                                    : pad.color || accent
                                  : isNow
                                  ? '#303030'
                                  : cIdx % 4 === 0
                                  ? '#151515'
                                  : '#0C0C0C',
                            }}
                          />
                        );
                      })}
                    </div>
                  </button>
                );
              })}
            </div>

            <NiParamBar
              slots={leftSlots}
              pageLabel={fallbackLayout.leftPageLabel}
              accent={accent}
            />
          </div>

          {/* Display B: FOLLOW / FIXED VEL / < SOUND > + Colored PatternInfoBar + FULL-HEIGHT Velocity Editor (NO Right ParamBar!) */}
          <div className="flex flex-col bg-[#000000] border border-[#1F1F1F] overflow-hidden aspect-[480/272]">
            <NiSoftButtonBar buttons={rightSoft} onPress={(i) => handleScreenButtonPress(i + 5)} />

            {/* Colored PatternInfoBar */}
            <div
              className="px-2 h-[24px] flex items-center justify-between text-[10px] font-mono shrink-0 border-y border-[#000000]"
              style={{
                backgroundColor: '#1C1C1C',
                borderLeftWidth: '4px',
                borderLeftColor: activePad.color || accent,
              }}
            >
              <span className="text-white uppercase font-semibold truncate flex items-center gap-1.5">
                <span>
                  {stepKeyboardMode
                    ? `PIANO ROLL · ${activePad.label}`
                    : stepShowProbability
                    ? `${activePad.label} · PROBABILITY`
                    : `${activePad.label} · VELOCITY`}
                </span>
                {stepProbabilityLocked && (
                  <span className="px-1 text-[7px] font-bold bg-[#FF5A1F] text-[#050505]">
                    LOCKED
                  </span>
                )}
              </span>
              <span className="text-[#A3A3A3] tabular-nums shrink-0 ml-2">
                GROUP {activeGroup} · 1 BAR · {stepGridSubdiv}
              </span>
            </div>

            {stepKeyboardMode ? (
              /* Chromatic 16-row Piano Roll Mode when KEYBOARD soft button is toggled */
              <div className="flex-1 bg-[#050505] p-1 flex flex-col gap-[1px] overflow-hidden min-h-0">
                {Array.from({ length: 16 }).map((_, visIdx) => {
                  const noteMidi = 48 + baseKeyOffset + (15 - visIdx);
                  const rowSteps = pattern.steps[selectedPadId] || Array(16).fill(0);
                  const isBlack = CHROMATIC_NOTE_NAMES[noteMidi % 12].includes('#');

                  return (
                    <div key={visIdx} className="flex-1 grid grid-cols-[26px_1fr] gap-1 items-stretch min-h-0">
                      <span
                        className={`text-[7px] font-mono font-bold flex items-center justify-center ${
                          isBlack ? 'bg-[#171717] text-[#A3A3A3]' : 'bg-[#E5E5E5] text-[#050505]'
                        }`}
                      >
                        {formatMidiNoteName(noteMidi)}
                      </span>
                      <div className="grid grid-cols-16 gap-[1px]">
                        {rowSteps.map((vel, cIdx) => {
                          const hasStep = vel > 0;
                          const rowPitch = pattern.pitches?.[selectedPadId]?.[cIdx] || 0;
                          const showInPiano = hasStep && rowPitch === 15 - visIdx;
                          const isNow = isPlaying && currentStep === cIdx;
                          return (
                            <button
                              key={cIdx}
                              type="button"
                              onClick={() => onToggleStep?.(selectedPadId, cIdx)}
                              className="h-full cursor-pointer"
                              style={{
                                backgroundColor: showInPiano
                                  ? isNow
                                    ? '#FFFFFF'
                                    : activePad.color || accent
                                  : isNow
                                  ? '#2E2E2E'
                                  : cIdx % 4 === 0
                                  ? '#161616'
                                  : '#0E0E0E',
                              }}
                              aria-label={`Note ${formatMidiNoteName(noteMidi)} Step ${cIdx + 1}`}
                            />
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              /* Full-Height NI Vertical Step Velocity Lane (20px scale column + 16px beat header + 16 bars) */
              <div className="flex-1 flex flex-col bg-[#060606] min-h-0">
                {/* Timeline Header (1.1, 1.2, 1.3, 1.4) */}
                <div className="grid grid-cols-[22px_1fr] h-[16px] border-b border-[#222222] bg-[#101010] shrink-0">
                  <div className="border-r border-[#222222]" />
                  <div className="grid grid-cols-4 text-[8px] font-mono text-[#A3A3A3] items-center">
                    {['1.1', '1.2', '1.3', '1.4'].map((beat, idx) => (
                      <div
                        key={beat}
                        className={`px-1 h-full flex items-center ${
                          idx > 0 ? 'border-l border-[#2B2B2B]' : ''
                        }`}
                      >
                        {beat}
                      </div>
                    ))}
                  </div>
                </div>

                {/* Scale Column + 16 Interactive Full-Height Step Bars */}
                <div className="flex-1 grid grid-cols-[22px_1fr] min-h-0 relative">
                  {/* Vertical 127..0 Velocity Scale */}
                  <div className="border-r border-[#222222] bg-[#0B0B0B] flex flex-col justify-between items-end pr-1 py-1 text-[7px] font-mono text-[#737373] select-none">
                    <span>127</span>
                    <span>96</span>
                    <span>64</span>
                    <span>32</span>
                    <span>0</span>
                  </div>

                  {/* 16 Step Bars */}
                  <div className="relative grid grid-cols-16 gap-[2px] px-1 pt-1 pb-0.5 items-end min-h-0">
                    {/* Horizontal guide lines */}
                    <div className="absolute inset-x-0 top-1/4 border-t border-[#181818] pointer-events-none" />
                    <div className="absolute inset-x-0 top-1/2 border-t border-[#1D1D1D] pointer-events-none" />
                    <div className="absolute inset-x-0 top-3/4 border-t border-[#181818] pointer-events-none" />

                    {padSteps.map((vel, sIdx) => {
                      const isOn = vel > 0;
                      const isNow = isPlaying && currentStep === sIdx;
                      const pitchSt = padPitches[sIdx] || 0;
                      const barPct = isOn ? Math.max(12, Math.round(vel * 100)) : 0;

                      const probPct = isOn
                        ? Math.min(100, Math.max(25, Math.round(vel * 100)))
                        : 0;

                      return (
                        <button
                          key={sIdx}
                          type="button"
                          onClick={() => onToggleStep?.(selectedPadId, sIdx)}
                          title={`Step ${sIdx + 1}: ${isOn ? `${Math.round(vel * 127)} (${Math.round(vel * 100)}%)` : 'Off'}${pitchSt ? ` ${pitchSt > 0 ? '+' : ''}${pitchSt}st` : ''}`}
                          className={`relative h-full flex flex-col items-center justify-end cursor-pointer ${
                            sIdx % 4 === 0 ? 'border-l border-[#242424]' : ''
                          }`}
                        >
                          {isNow && (
                            <div className="absolute inset-y-0 left-1/2 -translate-x-1/2 w-[1px] bg-white z-10 pointer-events-none" />
                          )}
                          {stepShowProbability && isOn && (
                            <span
                              className={`text-[6px] font-mono font-bold leading-none mb-0.5 tabular-nums z-10 ${
                                stepProbabilityLocked ? 'text-[#FF5A1F]' : 'text-[#E5E7EB]'
                              }`}
                            >
                              {probPct}%
                            </span>
                          )}
                          <div
                            className="w-full transition-all duration-75 relative z-0"
                            style={{
                              height: isOn ? `${barPct}%` : '4px',
                              backgroundColor: isOn
                                ? isNow
                                  ? '#FFFFFF'
                                  : stepShowProbability
                                  ? stepProbabilityLocked
                                    ? '#FF5A1F'
                                    : '#38BDF8'
                                  : activePad.color || accent
                                : isNow
                                ? '#525252'
                                : '#1F1F1F',
                              borderTop:
                                stepShowProbability && isOn
                                  ? '2px solid #FFFFFF'
                                  : undefined,
                            }}
                          />
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  // ========================== 5B. EVENTS MODE (EventsPageStudio.lua 1:1) ==========================
  if (screenMode === 'events') {
    const padSteps = pattern.steps[selectedPadId] || Array(16).fill(0);
    const padPitches = pattern.pitches?.[selectedPadId] || Array(16).fill(0);
    const activeEventCount = padSteps.filter((v) => v > 0).length;

    return (
      <div className="bg-[#000000] p-2 rounded-[2px] border border-[#1B1B1B]">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {/* Display A: [EVENTS][SELECT][][GRID] + InfoBar + 16-row PatternEditorOverview + Left ParamBar */}
          <div className="flex flex-col justify-between bg-[#000000] border border-[#1F1F1F] overflow-hidden aspect-[480/272]">
            <NiSoftButtonBar buttons={leftSoft} onPress={(i) => handleScreenButtonPress(i + 1)} />
            <NiInfoBar
              badgeText={badgeText}
              badgeColor={badgeColor}
              objectName={`${activePad.label} · ${eventsSelectMode ? 'Select' : 'Edit'}`}
              lastMcpBanner={lastMcpBanner}
              quickEditInfo={quickEditInfo}
              rightLabel={eventsSelectMode ? 'SELECTED' : 'EVENTS'}
              rightValue={
                eventsSelectMode
                  ? `${selectedPadIds.length}/16`
                  : `${activeEventCount} · ${stepGridSnap ? 'SNAP' : 'FREE'}`
              }
              cpuPct={cpuPct}
              bpm={invention.bpm}
              activeSceneIdx={activeSceneIdx}
              accent={accent}
            />

            <div className="flex-1 bg-[#060606] p-1.5 flex flex-col gap-[1px] overflow-hidden relative min-h-0">
              {Array.from({ length: 16 }).map((_, visIdx) => {
                const rowIdx = 15 - visIdx;
                const rowSteps = pattern.steps[rowIdx] || Array(16).fill(0);
                const pad = pads[rowIdx] || activePad;
                const isActiveRow = rowIdx === selectedPadId;
                const isSelectedRow = eventsSelectMode && selectedPadIds.includes(rowIdx);

                return (
                  <button
                    key={rowIdx}
                    type="button"
                    onClick={() =>
                      eventsSelectMode
                        ? onToggleSelectPad?.(rowIdx)
                        : onSelectPad?.(rowIdx)
                    }
                    className={`flex-1 grid grid-cols-[18px_1fr] gap-1 items-stretch min-h-0 cursor-pointer ${
                      isActiveRow || isSelectedRow ? 'ring-1 ring-white bg-[#1A1A1A] z-10' : ''
                    }`}
                  >
                    <span
                      className={`text-[7px] font-mono font-bold flex items-center justify-center leading-none ${
                        isActiveRow || isSelectedRow
                          ? 'text-[#050505]'
                          : 'text-[#737373] bg-[#121212]'
                      }`}
                      style={
                        isActiveRow || isSelectedRow
                          ? { backgroundColor: pad.color || accent }
                          : undefined
                      }
                    >
                      {rowIdx + 1}
                    </span>
                    <div className="grid grid-cols-16 gap-[1px]">
                      {rowSteps.map((v, cIdx) => {
                        const isNow = isPlaying && currentStep === cIdx;
                        return (
                          <div
                            key={cIdx}
                            style={{
                              backgroundColor:
                                v > 0
                                  ? isNow
                                    ? '#FFFFFF'
                                    : pad.color || accent
                                  : isNow
                                  ? '#303030'
                                  : cIdx % 4 === 0
                                  ? '#151515'
                                  : '#0C0C0C',
                            }}
                          />
                        );
                      })}
                    </div>
                  </button>
                );
              })}
            </div>

            <NiParamBar
              slots={leftSlots}
              pageLabel={fallbackLayout.leftPageLabel}
              accent={accent}
            />
          </div>

          {/* Display B: [ALL|QUANTIZE][NONE|CLEAR ALL][UP][DOWN] + Colored PatternInfoBar + Full-Height Interactive 16-Step Event Bars (NO Right ParamBar) */}
          <div className="flex flex-col bg-[#000000] border border-[#1F1F1F] overflow-hidden aspect-[480/272]">
            <NiSoftButtonBar buttons={rightSoft} onPress={(i) => handleScreenButtonPress(i + 5)} />
            <div
              className="px-2 h-[24px] flex items-center justify-between text-[10px] font-mono shrink-0 border-y border-[#000000]"
              style={{
                backgroundColor: '#1C1C1C',
                borderLeftWidth: '4px',
                borderLeftColor: activePad.color || accent,
              }}
            >
              <span className="text-white uppercase font-semibold truncate">
                {eventsSelectMode
                  ? `SELECT EVENTS · ${activePad.label}`
                  : `EVENT EDITOR · ${activePad.label}`}
              </span>
              <span className="text-[#A3A3A3] tabular-nums shrink-0 ml-2">
                GROUP {activeGroup} · {activeEventCount} HITS · {stepGridSubdiv}
              </span>
            </div>

            <div className="flex-1 flex flex-col bg-[#060606] min-h-0">
              <div className="grid grid-cols-[22px_1fr] h-[16px] border-b border-[#222222] bg-[#101010] shrink-0">
                <div className="border-r border-[#222222]" />
                <div className="grid grid-cols-4 text-[8px] font-mono text-[#A3A3A3] items-center">
                  {['1.1', '1.2', '1.3', '1.4'].map((beat, idx) => (
                    <div
                      key={beat}
                      className={`px-1 h-full flex items-center ${
                        idx > 0 ? 'border-l border-[#2B2B2B]' : ''
                      }`}
                    >
                      {beat}
                    </div>
                  ))}
                </div>
              </div>

              <div className="flex-1 grid grid-cols-[22px_1fr] min-h-0 relative">
                <div className="border-r border-[#222222] bg-[#0B0B0B] flex flex-col justify-between items-end pr-1 py-1 text-[7px] font-mono text-[#737373] select-none">
                  <span>127</span>
                  <span>96</span>
                  <span>64</span>
                  <span>32</span>
                  <span>0</span>
                </div>

                <div className="relative grid grid-cols-16 gap-[2px] px-1 pt-1 pb-0.5 items-end min-h-0">
                  <div className="absolute inset-x-0 top-1/4 border-t border-[#181818] pointer-events-none" />
                  <div className="absolute inset-x-0 top-1/2 border-t border-[#1D1D1D] pointer-events-none" />
                  <div className="absolute inset-x-0 top-3/4 border-t border-[#181818] pointer-events-none" />

                  {padSteps.map((vel, sIdx) => {
                    const isOn = vel > 0;
                    const isNow = isPlaying && currentStep === sIdx;
                    const pitchSt = padPitches[sIdx] || 0;
                    const barPct = isOn ? Math.max(12, Math.round(vel * 100)) : 0;

                    return (
                      <button
                        key={sIdx}
                        type="button"
                        onClick={() => onToggleStep?.(selectedPadId, sIdx)}
                        title={`Event ${sIdx + 1}: ${isOn ? `${Math.round(vel * 127)} (${Math.round(vel * 100)}%)` : 'Empty'}${pitchSt ? ` ${pitchSt > 0 ? '+' : ''}${pitchSt}st` : ''}`}
                        className={`relative h-full flex flex-col items-center justify-end cursor-pointer ${
                          sIdx % 4 === 0 ? 'border-l border-[#242424]' : ''
                        }`}
                      >
                        {isNow && (
                          <div className="absolute inset-y-0 left-1/2 -translate-x-1/2 w-[1px] bg-white z-10 pointer-events-none" />
                        )}
                        {isOn && pitchSt !== 0 && (
                          <span className="text-[6px] font-mono text-[#D4D4D4] leading-none mb-0.5 tabular-nums z-10">
                            {pitchSt > 0 ? `+${pitchSt}` : pitchSt}
                          </span>
                        )}
                        <div
                          className={`w-full transition-all duration-75 relative z-0 ${
                            eventsSelectMode && isOn ? 'ring-1 ring-white' : ''
                          }`}
                          style={{
                            height: isOn ? `${barPct}%` : '4px',
                            backgroundColor: isOn
                              ? isNow
                                ? '#FFFFFF'
                                : activePad.color || accent
                              : isNow
                              ? '#525252'
                              : '#1F1F1F',
                          }}
                        />
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // ========================== 5C. MACRO MODE (MacroPageMK3.lua 1:1) ==========================
  if (screenMode === 'macro') {
    const renderMacroTiles = (slots: HardwareParamSlot[], startIdx: number) => (
      <div className="flex-1 p-2.5 grid grid-cols-2 grid-rows-2 gap-2 bg-[#060606] min-h-0">
        {slots.map((slot, idx) => {
          const macroNum = startIdx + idx + 1;
          const norm = getSlotNorm(slot);
          return (
            <div
              key={slot.id}
              className="border border-[#2A2A2A] bg-[#111111] px-2.5 py-2 flex flex-col justify-between overflow-hidden"
            >
              <div className="flex items-center justify-between gap-1">
                <span className="text-[8px] font-mono font-bold text-[#737373] uppercase">
                  MACRO {macroNum}
                </span>
                <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: slot.color || accent }} />
              </div>
              <div className="text-[11px] font-sans font-semibold text-white truncate">
                {slot.label}
              </div>
              <div className="space-y-1">
                <div className="text-[13px] font-mono font-bold text-white tabular-nums leading-none">
                  {slot.valueText}
                </div>
                <div className="h-[3px] w-full bg-[#242424] overflow-hidden">
                  <div
                    className="h-full transition-all duration-75"
                    style={{
                      width: `${norm * 100}%`,
                      backgroundColor: slot.color || accent,
                    }}
                  />
                </div>
              </div>
            </div>
          );
        })}
      </div>
    );

    return (
      <div className="bg-[#000000] p-2 rounded-[2px] border border-[#1B1B1B]">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {/* Display A: Macros 1–4 */}
          <div className="flex flex-col justify-between bg-[#000000] border border-[#1F1F1F] overflow-hidden aspect-[480/272]">
            <NiSoftButtonBar buttons={leftSoft} onPress={(i) => handleScreenButtonPress(i + 1)} />
            <NiInfoBar
              badgeText={badgeText}
              badgeColor={badgeColor}
              objectName={`${infoObjectName} · Macros`}
              lastMcpBanner={lastMcpBanner}
              quickEditInfo={quickEditInfo}
              rightLabel="PAGE"
              rightValue="1/2"
              cpuPct={cpuPct}
              bpm={invention.bpm}
              activeSceneIdx={activeSceneIdx}
              accent={accent}
            />
            {renderMacroTiles(leftSlots, 0)}
            <NiParamBar slots={leftSlots} pageLabel={fallbackLayout.leftPageLabel} accent={accent} />
          </div>

          {/* Display B: Macros 5–8 */}
          <div className="flex flex-col justify-between bg-[#000000] border border-[#1F1F1F] overflow-hidden aspect-[480/272]">
            <NiSoftButtonBar
              buttons={rightSoft}
              mergedArrowMode={true}
              onPress={(i) => handleScreenButtonPress(i + 5)}
            />
            <div className="px-2 h-[22px] bg-[#161616] border-y border-[#000000] flex items-center justify-between text-[9px] font-mono shrink-0">
              <span className="text-[#8E8E8E] uppercase">MACRO SET · {controlScope.toUpperCase()}</span>
              <span className="text-white font-semibold tabular-nums">MACROS 5–8 · PAGE 2/2</span>
            </div>
            {renderMacroTiles(rightSlots, 4)}
            <NiParamBar slots={rightSlots} pageLabel={fallbackLayout.rightPageLabel} accent={accent} />
          </div>
        </div>
      </div>
    );
  }

  // ========================== 6. NOTE REPEAT / ARP SCREEN (RepeatPageMK3.lua) ==========================
  if (screenMode === 'repeat') {
    return (
      <div className="bg-[#000000] p-2 rounded-[2px] border border-[#1B1B1B]">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div className="flex flex-col justify-between bg-[#000000] border border-[#1F1F1F] overflow-hidden aspect-[480/272]">
            <NiSoftButtonBar buttons={leftSoft} onPress={(i) => handleScreenButtonPress(i + 1)} />
            <NiInfoBar
              badgeText={badgeText}
              badgeColor={badgeColor}
              objectName={activePad.label}
              lastMcpBanner={lastMcpBanner}
              quickEditInfo={quickEditInfo}
              cpuPct={cpuPct}
              bpm={invention.bpm}
              activeSceneIdx={activeSceneIdx}
              accent={accent}
            />
            <div className="p-3 flex-1 flex flex-col justify-center gap-2 bg-[#080808]">
              <div className="grid grid-cols-3 gap-1.5">
                {NOTE_REPEAT_RATES.map((rate) => (
                  <button
                    key={rate}
                    type="button"
                    onClick={() => onSelectNoteRepeatRate?.(rate)}
                    className={`py-2.5 border text-xs font-mono font-bold cursor-pointer ${
                      noteRepeatRate === rate
                        ? 'bg-[#FFFFFF] border-white text-[#050505]'
                        : 'bg-[#121212] border-[#262626] text-[#D4D4D4] hover:border-[#525252]'
                    }`}
                  >
                    {rate}
                  </button>
                ))}
              </div>
            </div>
            <NiParamBar
              slots={leftSlots}
              pageLabel={fallbackLayout.leftPageLabel}
              accent={accent}
            />
          </div>

          <div className="flex flex-col justify-between bg-[#000000] border border-[#1F1F1F] overflow-hidden aspect-[480/272]">
            <NiSoftButtonBar buttons={rightSoft} onPress={(i) => handleScreenButtonPress(i + 5)} />
            <div className="flex-1 flex flex-col items-center justify-center px-4 text-center">
              <div className="text-lg font-sans font-bold tracking-wide text-white uppercase">
                {arpEnabled ? 'ARPEGGIATOR' : 'NOTE REPEAT'}
              </div>
              <div className="text-[11px] font-mono text-[#A3A3A3] mt-1 tabular-nums">
                {noteRepeatRate} · GATE {arpGate}% · {arpOctaves} OCT
              </div>
            </div>
            <NiParamBar
              slots={rightSlots}
              pageLabel={fallbackLayout.rightPageLabel}
              accent={accent}
            />
          </div>
        </div>
      </div>
    );
  }

  // ========================== 6B. VARIATION MODE (VariationPageBase.lua) ==========================
  if (screenMode === 'variation') {
    const padSteps = pattern.steps[selectedPadId] || Array(16).fill(0);
    return (
      <div className="bg-[#000000] p-2 rounded-[2px] border border-[#1B1B1B]">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div className="flex flex-col justify-between bg-[#000000] border border-[#1F1F1F] overflow-hidden aspect-[480/272]">
            <NiSoftButtonBar buttons={leftSoft} onPress={(i) => handleScreenButtonPress(i + 1)} />
            <NiInfoBar
              badgeText={badgeText}
              badgeColor={badgeColor}
              objectName={`${activePad.label} · Variation`}
              lastMcpBanner={lastMcpBanner}
              quickEditInfo={quickEditInfo}
              rightLabel="HITS"
              rightValue={`${padSteps.filter((v) => v > 0).length}/16`}
              cpuPct={cpuPct}
              bpm={invention.bpm}
              activeSceneIdx={activeSceneIdx}
              accent={accent}
            />
            <div className="flex-1 p-3 flex flex-col justify-center gap-2 bg-[#070707] font-mono">
              <div className="text-[11px] text-white font-semibold uppercase">
                Randomize &amp; Humanize
              </div>
              <p className="text-[10px] text-[#9CA3AF] leading-relaxed">
                Press <span className="text-white font-bold">HUMANIZE</span> to vary velocity dynamically or <span className="text-[#FF5A1F] font-bold">APPLY</span> to generate a new Euclidean variation for {activePad.label}.
              </p>
            </div>
            <NiParamBar slots={leftSlots} pageLabel={fallbackLayout.leftPageLabel} accent={accent} />
          </div>

          <div className="flex flex-col justify-between bg-[#000000] border border-[#1F1F1F] overflow-hidden aspect-[480/272]">
            <NiSoftButtonBar
              buttons={rightSoft}
              mergedArrowMode={true}
              onPress={(i) => handleScreenButtonPress(i + 5)}
            />
            <div className="flex-1 p-2 flex flex-col justify-end gap-1 bg-[#060606] min-h-0">
              <div className="flex-1 grid grid-cols-16 gap-[2px] items-end pb-1">
                {padSteps.map((v, sIdx) => (
                  <button
                    key={sIdx}
                    type="button"
                    onClick={() => onToggleStep?.(selectedPadId, sIdx)}
                    className="h-full flex items-end cursor-pointer"
                  >
                    <div
                      className="w-full"
                      style={{
                        height: v > 0 ? `${Math.max(12, Math.round(v * 100))}%` : '4px',
                        backgroundColor: v > 0 ? (activePad.color || accent) : '#1F1F1F',
                      }}
                    />
                  </button>
                ))}
              </div>
            </div>
            <NiParamBar slots={rightSlots} pageLabel={fallbackLayout.rightPageLabel} accent={accent} />
          </div>
        </div>
      </div>
    );
  }

  // ========================== 7. BROWSER SCREEN MODE (BrowsePageStudio.lua + BrowsePage.txt) ==========================
  if (screenMode === 'browser') {
    const selectedItem =
      allInventions[browserIndex] || allInventions[0] || invention;
    return (
      <div className="bg-[#000000] p-2 rounded-[2px] border border-[#1B1B1B]">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {/* Display A: 3-column Product Card Grid + BrowserParamBar */}
          <div className="flex flex-col bg-[#000000] border border-[#1F1F1F] overflow-hidden aspect-[480/272]">
            <NiSoftButtonBar buttons={leftSoft} onPress={(i) => handleScreenButtonPress(i + 1)} />
            <NiInfoBar
              badgeText="LIB"
              badgeColor={accent}
              objectName="All Projects · User Library"
              lastMcpBanner={lastMcpBanner}
              quickEditInfo={quickEditInfo}
              rightLabel="RESULTS"
              rightValue={`${allInventions.length}`}
              cpuPct={cpuPct}
              bpm={invention.bpm}
              activeSceneIdx={activeSceneIdx}
              accent={accent}
            />
            <div className="flex-1 p-2 grid grid-cols-3 gap-1.5 overflow-y-auto bg-[#070707] content-start min-h-0">
              {allInventions.map((inv, idx) => {
                const selected = idx === browserIndex;
                const cardAccent = inv.displayConfig?.accentColor || accent;
                return (
                  <button
                    key={inv.id}
                    type="button"
                    onClick={() => onSelectBrowserIndex?.(idx, false)}
                    onDoubleClick={() => onSelectBrowserIndex?.(idx, true)}
                    className={`h-[64px] p-2 border flex flex-col justify-between text-left cursor-pointer transition-colors ${
                      selected
                        ? 'bg-[#FFFFFF] border-white text-[#050505]'
                        : 'bg-[#151515] border-[#262626] text-[#E5E5E5] hover:border-[#666666]'
                    }`}
                    style={{
                      borderTopWidth: '3px',
                      borderTopColor: selected ? cardAccent : `${cardAccent}AA`,
                    }}
                  >
                    <div
                      className={`text-[8px] font-mono uppercase truncate ${
                        selected ? 'text-[#525252]' : 'text-[#8E8E8E]'
                      }`}
                    >
                      {inv.category}
                    </div>
                    <div className="text-[10px] font-sans font-bold leading-tight truncate">
                      {inv.name}
                    </div>
                    <div
                      className={`text-[8px] font-mono tabular-nums ${
                        selected ? 'text-[#404040]' : 'text-[#737373]'
                      }`}
                    >
                      {inv.bpm} BPM
                    </div>
                  </button>
                );
              })}
            </div>
            {/* Exact 39px 4-col BrowserParamBar matching BrowsePage.txt */}
            <div className="grid grid-cols-4 gap-2 px-2.5 h-[39px] bg-[#0B0B0B] border-t border-[#222222] items-center shrink-0">
              <div className="min-w-0">
                <div className="text-[7px] font-sans uppercase text-[#737373] leading-none">
                  PRODUCT
                </div>
                <div className="text-[10px] font-sans font-bold text-white truncate">
                  {selectedItem.name}
                </div>
              </div>
              <div className="min-w-0">
                <div className="text-[7px] font-sans uppercase text-[#737373] leading-none">
                  BANK
                </div>
                <div className="text-[10px] font-sans font-bold text-white truncate">
                  {selectedItem.category}
                </div>
              </div>
              <div className="min-w-0">
                <div className="text-[7px] font-sans uppercase text-[#737373] leading-none">
                  TEMPO
                </div>
                <div className="text-[10px] font-sans font-bold text-white tabular-nums">
                  {selectedItem.bpm} BPM
                </div>
              </div>
              <div className="min-w-0">
                <div className="text-[7px] font-sans uppercase text-[#737373] leading-none">
                  RESULTS
                </div>
                <div className="text-[10px] font-sans font-bold text-white tabular-nums">
                  {browserIndex + 1} / {allInventions.length}
                </div>
              </div>
            </div>
          </div>

          {/* Display B: 240px Product Logo Card | 240px ResultList + BrowserParamBar */}
          <div className="flex flex-col bg-[#000000] border border-[#1F1F1F] overflow-hidden aspect-[480/272]">
            <NiSoftButtonBar buttons={rightSoft} onPress={(i) => handleScreenButtonPress(i + 5)} />
            <div className="flex-1 grid grid-cols-2 min-h-0 bg-[#070707]">
              {/* Left Half: Product Logo / Preview Card */}
              <div className="p-3 border-r border-[#1F1F1F] flex flex-col items-center justify-center text-center bg-[#0C0C0C]">
                <div
                  className="px-2 py-0.5 text-[8px] font-mono font-bold uppercase text-[#050505] mb-2"
                  style={{ backgroundColor: selectedItem.displayConfig?.accentColor || accent }}
                >
                  {selectedItem.category}
                </div>
                <div className="text-[16px] font-sans font-bold text-white tracking-tight leading-tight">
                  {selectedItem.name}
                </div>
                <div className="text-[9px] font-mono text-[#8E8E8E] mt-1.5 line-clamp-2">
                  {selectedItem.subtitle}
                </div>
                <div className="mt-3 text-[9px] font-mono text-[#A3A3A3] tabular-nums">
                  {selectedItem.bpm} BPM · {selectedItem.dspPlugin.pluginName}
                </div>
              </div>

              {/* Right Half: ResultList (21px rows, inverted white selection) */}
              <div className="flex flex-col overflow-y-auto bg-[#060606]">
                {allInventions.map((inv, idx) => {
                  const selected = idx === browserIndex;
                  return (
                    <button
                      key={inv.id}
                      type="button"
                      onClick={() => onSelectBrowserIndex?.(idx, false)}
                      onDoubleClick={() => onSelectBrowserIndex?.(idx, true)}
                      className={`h-[21px] px-2 flex items-center justify-between text-left shrink-0 cursor-pointer border-b border-[#111111] ${
                        selected
                          ? 'bg-[#FFFFFF] text-[#050505] font-bold'
                          : 'bg-transparent text-[#D4D4D4] hover:bg-[#191919]'
                      }`}
                    >
                      <span className="text-[10px] font-sans truncate">{inv.name}</span>
                      <span
                        className={`text-[8px] font-mono ml-1 shrink-0 tabular-nums ${
                          selected ? 'text-[#404040]' : 'text-[#666666]'
                        }`}
                      >
                        {inv.bpm}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
            {/* Exact 39px 4-col BrowserParamBar matching BrowsePage.txt */}
            <div className="grid grid-cols-4 gap-2 px-2.5 h-[39px] bg-[#0B0B0B] border-t border-[#222222] items-center shrink-0">
              <div className="min-w-0">
                <div className="text-[7px] font-sans uppercase text-[#737373] leading-none">
                  TYPE
                </div>
                <div className="text-[10px] font-sans font-bold text-white truncate">
                  {selectedItem.dspPlugin.pluginType.toUpperCase()}
                </div>
              </div>
              <div className="min-w-0">
                <div className="text-[7px] font-sans uppercase text-[#737373] leading-none">
                  ENGINE
                </div>
                <div className="text-[10px] font-sans font-bold text-white truncate">
                  {selectedItem.dspPlugin.pluginName}
                </div>
              </div>
              <div className="min-w-0">
                <div className="text-[7px] font-sans uppercase text-[#737373] leading-none">
                  WAVE
                </div>
                <div className="text-[10px] font-sans font-bold text-white uppercase truncate">
                  {selectedItem.dspPlugin.oscWaveform}
                </div>
              </div>
              <div className="min-w-0">
                <div className="text-[7px] font-sans uppercase text-[#737373] leading-none">
                  RESULT
                </div>
                <div className="text-[10px] font-sans font-bold text-[#FF5A1F] truncate tabular-nums">
                  {browserIndex + 1} / {allInventions.length}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // ========================== 8A. IDEAS MODE (IdeaSpaceBase.lua + IdeaSpace.txt — unified 960x272 Matrix) ==========================
  if (screenMode === 'ideas') {
    const visibleScenes = Math.max(4, Math.min(8, sceneCount));
    const isAssignedProgress = (hits: number, pct: number) => (hits > 0 ? pct : 0);

    const renderGroupColumns = (gids: GroupId[]) => (
      <div className="flex-1 grid grid-cols-4 gap-1 px-1.5 py-1 min-h-0 bg-[#070707]">
        {gids.map((gid) => {
          const isCurGrp = gid === activeGroup;
          const bank = invention.groupBanks?.[gid];
          const gColor = bank?.color || GROUP_COLORS[gid];
          const hitCount = bank
            ? bank.pattern.steps.flat().filter((v) => v > 0).length
            : gid === 'A'
            ? pattern.steps.flat().filter((v) => v > 0).length
            : 0;
          const progressPct = isPlaying ? Math.round(((currentStep + 1) / 16) * 100) : 0;

          return (
            <div key={gid} className="flex flex-col gap-1 min-h-0">
              {/* Vertical Pattern Cells per Scene slot */}
              <div className="flex-1 flex flex-col gap-1 min-h-0">
                {Array.from({ length: visibleScenes }).map((_, sIdx) => {
                  const exists = sIdx < sceneCount;
                  const isAssigned = exists && hitCount > 0;
                  const isFocused = isCurGrp && sIdx === activeSceneIdx;
                  return (
                    <button
                      key={sIdx}
                      type="button"
                      onClick={() => {
                        onSelectGroup?.(gid);
                        onSelectScene?.(sIdx);
                      }}
                      className={`flex-1 min-h-[20px] px-1.5 border flex items-center justify-between text-left cursor-pointer transition-colors ${
                        isFocused
                          ? 'border-white text-[#050505] font-bold'
                          : isAssigned
                          ? 'border-[#333333] text-white hover:border-white/70'
                          : exists
                          ? 'border-[#1E1E1E] bg-[#0E0E0E] text-[#525252] hover:border-[#404040]'
                          : 'border-[#141414] bg-[#090909] text-[#333333]'
                      }`}
                      style={{
                        backgroundColor: isFocused
                          ? gColor
                          : isAssigned
                          ? `${gColor}33`
                          : undefined,
                        borderLeftWidth: exists ? '3px' : '1px',
                        borderLeftColor: exists ? gColor : '#1E1E1E',
                      }}
                    >
                      <span className="text-[8px] font-mono truncate">
                        {exists ? (isAssigned ? `Pat ${sIdx + 1}` : 'Empty') : '+'}
                      </span>
                      {isAssigned && (
                        <span
                          className={`text-[7px] font-mono tabular-nums ${
                            isFocused ? 'text-[#050505]/70' : 'text-[#A3A3A3]'
                          }`}
                        >
                          {hitCount}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              {/* Group Footer Row (m_groupList: badge + name + progress bar) */}
              <button
                type="button"
                onClick={() => onSelectGroup?.(gid)}
                className={`h-[24px] px-1.5 border flex flex-col justify-between py-0.5 cursor-pointer shrink-0 ${
                  isCurGrp ? 'border-white bg-[#1D1D1D]' : 'border-[#242424] bg-[#121212]'
                }`}
              >
                <div className="flex items-center gap-1 min-w-0">
                  <span
                    className="px-1 text-[8px] font-mono font-bold text-[#050505] leading-none shrink-0"
                    style={{ backgroundColor: gColor }}
                  >
                    {gid}
                  </span>
                  <span className="text-[8px] font-sans font-semibold text-white truncate">
                    {bank?.name || `Group ${gid}`}
                  </span>
                </div>
                <div className="h-[2px] w-full bg-[#262626] overflow-hidden">
                  <div
                    className="h-full transition-all duration-75"
                    style={{
                      width: `${isAssignedProgress(hitCount, progressPct)}%`,
                      backgroundColor: gColor,
                    }}
                  />
                </div>
              </button>
            </div>
          );
        })}
      </div>
    );

    return (
      <div className="bg-[#000000] p-2 rounded-[2px] border border-[#1B1B1B]">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {/* Display A: Ideas Tabs + Scene Header + Group Columns A–D */}
          <div className="flex flex-col bg-[#000000] border border-[#1F1F1F] overflow-hidden aspect-[480/272]">
            <NiSoftButtonBar buttons={leftSoft} onPress={(i) => handleScreenButtonPress(i + 1)} />
            {/* Scene Tab Strip (3px focus underline matching IdeaSpace.txt) */}
            <div className="flex items-stretch h-[24px] bg-[#141414] border-y border-[#000000] px-1 gap-1 overflow-x-auto shrink-0">
              {Array.from({ length: Math.min(6, sceneCount) }).map((_, sIdx) => {
                const isCur = sIdx === activeSceneIdx;
                const sColor = GROUP_COLORS[GROUP_IDS[sIdx % 8]] || accent;
                return (
                  <button
                    key={sIdx}
                    type="button"
                    onClick={() => onSelectScene?.(sIdx)}
                    className={`px-2 text-[9px] font-sans font-semibold whitespace-nowrap cursor-pointer ${
                      isCur ? 'text-white bg-[#242424]' : 'text-[#8E8E8E] hover:text-white'
                    }`}
                    style={{
                      borderBottom: isCur ? `3px solid ${sColor}` : '3px solid transparent',
                    }}
                  >
                    Scene {sIdx + 1}
                  </button>
                );
              })}
              <button
                type="button"
                onClick={() => onCreateScene?.()}
                className="px-2 text-[10px] font-mono text-[#A3A3A3] hover:text-white cursor-pointer"
                title="Create new Scene"
              >
                +
              </button>
            </div>
            {renderGroupColumns(GROUP_IDS.slice(0, 4))}
          </div>

          {/* Display B: Ideas Actions + Scene Status Bar + Group Columns E–H */}
          <div className="flex flex-col bg-[#000000] border border-[#1F1F1F] overflow-hidden aspect-[480/272]">
            <NiSoftButtonBar
              buttons={rightSoft}
              mergedArrowMode={ideasTab !== 'scenes'}
              onPress={(i) => handleScreenButtonPress(i + 5)}
            />
            <div className="flex items-center justify-between px-2 h-[24px] bg-[#141414] border-y border-[#000000] text-[9px] font-mono shrink-0">
              <span className="text-white uppercase font-semibold">
                {ideasTab.toUpperCase()} VIEW · SCENE {activeSceneIdx + 1}/{sceneCount}
              </span>
              <span className="text-[#8E8E8E] tabular-nums">
                GROUPS E–H · {invention.bpm.toFixed(0)} BPM
              </span>
            </div>
            {renderGroupColumns(GROUP_IDS.slice(4, 8))}
          </div>
        </div>
      </div>
    );
  }

  // ========================== 8B. SCENE MODE (ScenePageStudio.lua — ArrangerOverview + 4x4 GridPad) ==========================
  if (screenMode === 'scene') {
    return (
      <div className="bg-[#000000] p-2 rounded-[2px] border border-[#1B1B1B]">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {/* Display A: [SCENE][UNIQUE][APPEND][DUPLICATE] + InfoBar + ArrangerOverview + Left ParamBar */}
          <div className="flex flex-col justify-between bg-[#000000] border border-[#1F1F1F] overflow-hidden aspect-[480/272]">
            <NiSoftButtonBar buttons={leftSoft} onPress={(i) => handleScreenButtonPress(i + 1)} />
            <NiInfoBar
              badgeText={`S${activeSceneIdx + 1}`}
              badgeColor={GROUP_COLORS[GROUP_IDS[activeSceneIdx % 8]] || accent}
              objectName={`Scene ${activeSceneIdx + 1}`}
              lastMcpBanner={lastMcpBanner}
              quickEditInfo={quickEditInfo}
              rightLabel="SCENES"
              rightValue={`${sceneCount}/16`}
              cpuPct={cpuPct}
              bpm={invention.bpm}
              activeSceneIdx={activeSceneIdx}
              accent={accent}
            />

            {/* ArrangerOverview Timeline across Groups A–H */}
            <div className="flex-1 flex flex-col bg-[#060606] p-1.5 gap-1 overflow-hidden min-h-0">
              {/* Top Scene Block Bar */}
              <div className="grid grid-cols-[18px_1fr] gap-1 h-[16px] shrink-0">
                <div />
                <div className="grid grid-cols-8 gap-[2px]">
                  {Array.from({ length: 8 }).map((_, sIdx) => {
                    const exists = sIdx < sceneCount;
                    const isCur = sIdx === activeSceneIdx;
                    const sCol = GROUP_COLORS[GROUP_IDS[sIdx % 8]] || accent;
                    return (
                      <button
                        key={sIdx}
                        type="button"
                        onClick={() => onSelectScene?.(sIdx)}
                        className={`text-[7px] font-mono font-bold truncate cursor-pointer border ${
                          isCur
                            ? 'text-[#050505] border-white'
                            : exists
                            ? 'bg-[#1D1D1D] border-[#333333] text-[#E5E5E5]'
                            : 'bg-[#0C0C0C] border-[#1A1A1A] text-[#404040]'
                        }`}
                        style={isCur ? { backgroundColor: sCol } : undefined}
                      >
                        {exists ? `S${sIdx + 1}` : '+'}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* 8 Group Lanes A–H */}
              <div className="flex-1 flex flex-col gap-[2px] min-h-0">
                {GROUP_IDS.map((gid) => {
                  const bank = invention.groupBanks?.[gid];
                  const gCol = bank?.color || GROUP_COLORS[gid];
                  const isGrp = gid === activeGroup;
                  const hits = bank
                    ? bank.pattern.steps.flat().filter((v) => v > 0).length
                    : gid === 'A'
                    ? pattern.steps.flat().filter((v) => v > 0).length
                    : 0;
                  return (
                    <div
                      key={gid}
                      className="flex-1 grid grid-cols-[18px_1fr] gap-1 items-stretch min-h-0"
                    >
                      <button
                        type="button"
                        onClick={() => onSelectGroup?.(gid)}
                        className={`text-[7px] font-mono font-bold flex items-center justify-center cursor-pointer ${
                          isGrp ? 'text-[#050505]' : 'text-[#8E8E8E] bg-[#141414]'
                        }`}
                        style={isGrp ? { backgroundColor: gCol } : undefined}
                      >
                        {gid}
                      </button>
                      <div className="grid grid-cols-8 gap-[2px]">
                        {Array.from({ length: 8 }).map((_, sIdx) => {
                          const exists = sIdx < sceneCount;
                          const isCur = sIdx === activeSceneIdx;
                          return (
                            <div
                              key={sIdx}
                              onClick={() => onSelectScene?.(sIdx)}
                              className={`cursor-pointer ${
                                isCur ? 'ring-1 ring-white' : ''
                              }`}
                              style={{
                                backgroundColor:
                                  exists && hits > 0
                                    ? isCur
                                      ? gCol
                                      : `${gCol}66`
                                    : exists
                                    ? '#171717'
                                    : '#0B0B0B',
                              }}
                            />
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <NiParamBar
              slots={leftSlots}
              pageLabel={fallbackLayout.leftPageLabel}
              accent={accent}
            />
          </div>

          {/* Display B: [CREATE][DELETE][<<][>>] + FULL-HEIGHT 4x4 GridPad Matrix (NO InfoBar / NO ParamBar!) */}
          <div className="flex flex-col bg-[#000000] border border-[#1F1F1F] overflow-hidden aspect-[480/272]">
            <NiSoftButtonBar buttons={rightSoft} onPress={(i) => handleScreenButtonPress(i + 5)} />
            <div className="p-1.5 grid grid-cols-4 gap-1 flex-1 bg-[#050505] min-h-0">
              {PAD_ROWS.flat().map((sIdx) => {
                const exists = sIdx < sceneCount;
                const isCur = activeSceneIdx === sIdx;
                const sColor = GROUP_COLORS[GROUP_IDS[sIdx % 8]] || accent;
                return (
                  <button
                    key={sIdx}
                    type="button"
                    onClick={() => onSelectScene?.(sIdx)}
                    className={`px-2 py-1 flex flex-col justify-between text-left border cursor-pointer transition-colors ${
                      isCur
                        ? 'border-white text-[#050505]'
                        : exists
                        ? 'border-[#333333] text-[#E5E5E5] hover:border-white/70'
                        : 'border-[#1E1E1E] text-[#525252] hover:border-[#404040]'
                    }`}
                    style={{
                      backgroundColor: isCur ? sColor : exists ? '#141414' : '#0B0B0B',
                      borderLeftWidth: '3px',
                      borderLeftColor: exists ? sColor : '#262626',
                    }}
                  >
                    <span
                      className={`text-[8px] font-mono tabular-nums ${
                        isCur ? 'text-[#050505]/70 font-bold' : 'text-[#737373]'
                      }`}
                    >
                      {sIdx + 1}
                    </span>
                    <span
                      className={`text-[10px] font-sans font-semibold truncate ${
                        isCur ? 'text-[#050505]' : exists ? 'text-white' : 'text-[#525252]'
                      }`}
                    >
                      {exists ? `Scene ${sIdx + 1}` : '+'}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    );
  }

  // ========================== 9. DEFAULT CONTROL / CHANNEL / PLUG-IN PAGE (ControlPageStudio.lua + SlotStackStudio.lua) ==========================
  const tune = activePad.tuneSemis ?? 0;
  const isBaseKeyMode =
    padMode === 'chromatic' || padMode === 'chords' || padMode === '16vel';
  const focusLevelPct =
    controlScope === 'master'
      ? Math.round(dspParams.masterVolume)
      : controlScope === 'group'
      ? Math.round((activeGrpBank?.volume ?? 0.85) * 100)
      : Math.round(activePad.gain * 100);
  const focusPanVal =
    controlScope === 'group'
      ? activeGrpBank?.pan ?? 0
      : controlScope === 'sound'
      ? activePad.pan ?? 0
      : 0;
  const focusPanText =
    Math.abs(focusPanVal) < 0.02
      ? 'Center'
      : `${focusPanVal < 0 ? 'L' : 'R'} ${Math.round(Math.abs(focusPanVal) * 100)}%`;

  const channelTiles = [
    { key: 'INPUT', label: 'INPUT', value: 'Internal' },
    { key: 'OUTPUT', label: 'OUTPUT', value: controlScope === 'sound' ? `Grp ${activeGroup}` : 'Master' },
    { key: 'GROOVE', label: 'SWING', value: `${Math.round(dspParams.swing)}%` },
    { key: 'MACRO', label: 'LEVEL', value: `${focusLevelPct}%` },
  ];

  return (
    <div className="bg-[#000000] p-2 rounded-[2px] border border-[#1B1B1B]">
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {/* Display A (Left 480x272): SlotStack (PluginList cards or Channel 4-tile strip) */}
        <div className="flex flex-col justify-between bg-[#000000] border border-[#1F1F1F] overflow-hidden aspect-[480/272]">
          <NiSoftButtonBar buttons={leftSoft} onPress={(i) => handleScreenButtonPress(i + 1)} />
          <NiInfoBar
            badgeText={badgeText}
            badgeColor={badgeColor}
            objectName={infoObjectName}
            lastMcpBanner={lastMcpBanner}
            quickEditInfo={quickEditInfo}
            cpuPct={cpuPct}
            bpm={invention.bpm}
            activeSceneIdx={activeSceneIdx}
            accent={accent}
          />

          {modulesVisible ? (
            <div className="flex-1 px-2.5 py-2 flex flex-col justify-center bg-[#060606] min-h-0">
              <div className="text-[10px] font-sans font-medium text-[#B8B8B8] mb-2 flex items-center justify-between">
                <span>
                  {controlScope === 'master'
                    ? 'Master · Slot Stack'
                    : controlScope === 'group'
                    ? `Group ${activeGroup} · Slot Stack`
                    : `${activePad.label}${tune !== 0 ? ` (${tune > 0 ? '+' : ''}${tune}st)` : ''}`}
                </span>
                <span className="text-[8px] font-mono text-[#737373] uppercase">
                  {encoderBank} BANK
                </span>
              </div>

              <div className="flex items-stretch gap-2">
                {/* Active Plug-in Card */}
                <div
                  className={`w-[126px] border overflow-hidden shrink-0 text-left ${
                    focusedSlotIdx === 0 ? 'border-white' : 'border-[#333333]'
                  } bg-[#141414]`}
                >
                  <div className="px-1.5 py-0.5 bg-[#262626] flex items-center justify-between text-[8px] font-mono text-white">
                    <span className="truncate font-bold">{dspPlugin.pluginName}</span>
                    <span
                      className="px-1 text-[7px] font-bold text-[#050505]"
                      style={{ backgroundColor: accent }}
                    >
                      INST
                    </span>
                  </div>
                  <canvas
                    ref={scopeCanvasRef}
                    width={126}
                    height={46}
                    className="w-full h-[46px] block"
                  />
                  <div className="px-1.5 py-0.5 bg-[#101010] flex items-center justify-between text-[8px] font-mono text-[#9CA3AF] tabular-nums">
                    <span>{Math.round(dspParams.cutoff)}Hz</span>
                    <span>Q {dspParams.resonance.toFixed(1)}</span>
                  </div>
                </div>

                {/* Secondary FX Slot Card */}
                <div
                  className={`w-[96px] border overflow-hidden shrink-0 flex flex-col justify-between text-left ${
                    focusedSlotIdx === 1 ? 'border-white bg-[#1C1C1C]' : 'border-[#2B2B2B] bg-[#111111]'
                  }`}
                >
                  <div className="px-1.5 py-0.5 bg-[#202020] flex items-center justify-between text-[8px] font-mono text-[#D4D4D4]">
                    <span className="truncate">Spur FX</span>
                    <span className="text-[#8E8E8E] text-[7px]">FX</span>
                  </div>
                  <div className="px-1.5 py-2 space-y-1 text-[8px] font-mono text-[#A3A3A3] tabular-nums">
                    <div className="flex justify-between">
                      <span>DLY</span>
                      <span className="text-white">{Math.round(dspParams.delayTime)}ms</span>
                    </div>
                    <div className="flex justify-between">
                      <span>REV</span>
                      <span className="text-white">{Math.round(dspParams.reverbMix)}%</span>
                    </div>
                  </div>
                  <div className="h-[3px] w-full bg-[#242424]">
                    <div
                      className="h-full"
                      style={{
                        width: `${Math.min(100, Math.round(dspParams.reverbMix))}%`,
                        backgroundColor: accent,
                      }}
                    />
                  </div>
                </div>

                {/* Add '+' Empty Slot */}
                <div
                  className={`flex-1 min-w-[44px] border flex flex-col items-center justify-center ${
                    focusedSlotIdx === 2
                      ? 'border-solid border-white bg-[#1B1B1B] text-white'
                      : 'border-dashed border-[#333333] text-[#737373]'
                  }`}
                >
                  <span className="text-lg font-light leading-none">+</span>
                  <span className="text-[7px] font-mono mt-1">
                    {focusedSlotIdx === 2 ? 'LOAD' : 'ADD'}
                  </span>
                </div>
              </div>
            </div>
          ) : (
            /* Channel Mode 4-tile icon strip (INPUT / OUTPUT / GROOVE / MACRO) */
            <div className="flex-1 px-2.5 py-2 flex flex-col justify-center gap-2 bg-[#060606] font-mono min-h-0">
              <div className="grid grid-cols-4 gap-1.5">
                {channelTiles.map((tile, idx) => (
                  <div
                    key={tile.key}
                    className={`p-2 border flex flex-col items-center justify-between h-[68px] ${
                      idx === 1 ? 'bg-[#1D1D1D] border-white' : 'bg-[#0F0F0F] border-[#262626]'
                    }`}
                  >
                    <span className="text-[8px] text-[#8E8E8E]">{tile.label}</span>
                    <span
                      className="w-3 h-3 rounded-full"
                      style={{ backgroundColor: idx === 1 ? accent : '#3A3A3A' }}
                    />
                    <span className="text-[9px] font-bold text-white tabular-nums truncate w-full text-center">
                      {tile.value}
                    </span>
                  </div>
                ))}
              </div>
              <div className="flex items-center justify-between text-[9px] text-[#8E8E8E] px-0.5">
                <span>PAN: <span className="text-white">{focusPanText}</span></span>
                <span>SCOPE: <span className="text-white uppercase">{controlScope}</span></span>
              </div>
            </div>
          )}

          <NiParamBar
            slots={leftSlots}
            pageLabel={fallbackLayout.leftPageLabel}
            accent={accent}
          />
        </div>

        {/* Display B (Right 480x272): SoundInfo bar + Centered PluginBG Card + Right ParamBar */}
        <div className="flex flex-col justify-between bg-[#000000] border border-[#1F1F1F] overflow-hidden aspect-[480/272]">
          <NiSoftButtonBar
            buttons={rightSoft}
            mergedArrowMode={true}
            onPress={(i) => handleScreenButtonPress(i + 5)}
          />

          {/* SoundInfo Bar (22px, right-aligned preset/sample name) */}
          <div className="px-2 h-[22px] bg-[#161616] border-y border-[#000000] flex items-center justify-between text-[9px] font-mono shrink-0">
            <span className="text-[#8E8E8E] uppercase">
              {modulesVisible
                ? focusedSlotIdx === 2
                  ? 'EMPTY PLUG-IN SLOT'
                  : 'PLUG-IN VIEW'
                : 'CHANNEL PROPERTIES'}
            </span>
            <span className="text-white font-semibold truncate ml-2">
              {invention.name} · {activePad.label}
            </span>
          </div>

          {/* Centered PluginBG Card */}
          <div className="flex-1 flex flex-col items-center justify-center px-4 text-center bg-[#060606] min-h-0">
            {modulesVisible && focusedSlotIdx === 2 ? (
              <div
                className="w-full max-w-[320px] border border-dashed border-[#6B6B6B] bg-[#0E0E0E] px-4 py-3 flex flex-col items-center gap-1.5"
                style={{ borderTopWidth: '3px', borderTopStyle: 'solid', borderTopColor: accent }}
              >
                <div className="text-[9px] font-mono uppercase tracking-widest text-[#A3A3A3]">
                  SLOT 3 · EMPTY
                </div>
                <div className="text-[16px] font-sans font-bold tracking-wide text-white uppercase leading-tight">
                  + Add Plug-in
                </div>
                <div className="mt-0.5 text-[9px] font-mono text-[#A3A3A3] leading-relaxed">
                  Press <span className="text-white font-semibold">4D Push</span>,{' '}
                  <span className="text-white font-semibold">BROWSE</span>, or{' '}
                  <span className="text-white font-semibold">Shift+INSERT</span>
                </div>
              </div>
            ) : (
              <div
                className="w-full max-w-[300px] border border-[#2B2B2B] bg-[#111111] px-4 py-3 flex flex-col items-center gap-1"
                style={{ borderTopWidth: '3px', borderTopColor: accent }}
              >
                <div className="text-[9px] font-mono uppercase tracking-widest text-[#8E8E8E]">
                  {isBaseKeyMode
                    ? `${padMode.toUpperCase()} · ${formatMidiNoteName(48 + baseKeyOffset)}`
                    : `${dspPlugin.pluginName} · ${touchStripMode.toUpperCase()}`}
                </div>
                <div className="text-[18px] font-sans font-bold tracking-wide text-white uppercase leading-tight truncate max-w-full">
                  {controlScope === 'master'
                    ? invention.name
                    : controlScope === 'group'
                    ? activeGrpBank?.name || `GROUP ${activeGroup}`
                    : padMode === '16vel'
                    ? `${activePad.label} · 16 VEL`
                    : activePad.label}
                </div>
                <div className="mt-1 flex items-center gap-3 text-[9px] font-mono text-[#A3A3A3] tabular-nums">
                  <span>{Math.round(dspParams.cutoff)} Hz</span>
                  <span className="text-[#404040]">·</span>
                  <span>Q {dspParams.resonance.toFixed(1)}</span>
                  <span className="text-[#404040]">·</span>
                  <span>{Math.round(dspParams.delayTime)} ms</span>
                </div>
              </div>
            )}
          </div>

          <NiParamBar
            slots={rightSlots}
            pageLabel={fallbackLayout.rightPageLabel}
            accent={accent}
          />
        </div>
      </div>
    </div>
  );
};
