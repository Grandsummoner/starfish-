import React, { useCallback, useEffect, useRef, useState } from 'react';
import { CopyPlus, ExternalLink, Plus, Trash2 } from 'lucide-react';
import { DEFAULT_SAMPLE_ID, maschineEngine, SampleBufferMeta } from './audio/maschineEngine';
import { DisplayStudio } from './components/DisplayStudio';
import { ExportModal } from './components/ExportModal';
import { MaschineHardware } from './components/MaschineHardware';
import { McpNativeStudio } from './components/McpNativeStudio';
import { SdkVstStudio } from './components/SdkVstStudio';
import {
  createGroupBank,
  generateEuclideanPattern,
  INITIAL_LAB_CHECKLIST,
  INITIAL_NATIVEOS_LAB_STATE,
  STARTER_INVENTIONS,
} from './data/presets';
import {
  ChordPlayMode,
  ChordType,
  ControlScope,
  DspParams,
  DspPluginConfig,
  DualDisplayConfig,
  EncoderBank,
  EncoderConfig,
  GridSettings,
  GroupBankState,
  GroupId,
  JogWheelMode,
  LabChecklistItem,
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
  SequencerPattern,
  SliceMode,
  SnapshotSlot,
  TouchStripMode,
  WelcomeSubPage,
  WorkspaceTab,
} from './types/maschine';
import { SamplingTab } from './utils/hardwareParams';
import { getChordPadInfo, getKeyboardPadNote } from './utils/musicTheory';
import {
  ARP_MODE_NAMES,
  ARP_RATE_NAMES,
  createInitialStarfishState,
  DRUM_BUS_NAMES,
  DRUM_DUCK_SRC_NAMES,
  DRUM_KIT_NAMES,
  DRUM_VOICE_NAMES,
  generateEuclideanSteps,
  generateRandomStarfishPatch,
  getActiveSubPageIdx,
  getArpSequenceNote,
  getGloChordIntervals,
  getNextSubPageIdx,
  getPresetsForBank,
  getWhiteKeyMidi,
  GLO_CHORD_NAMES,
  GLO_THEME_NAMES,
  HOME_PAGE_NAMES,
  midiToNoteName,
  PROG_STYLES,
  REC_BARS_OPTIONS,
  resizeSeqSteps,
  SAT_NAMES,
  SAVE_ACTION_NAMES,
  STARFISH_BANKS,
  STARFISH_BOOT_SPLASH_MS,
  STARFISH_DRUM_PATTERNS,
  STARFISH_ENGINES,
  STARFISH_JINGLE_NAMES,
  STARFISH_MASCOT_TITLES,
  STARFISH_OSC_ORDER,
  STARFISH_PAGE_NAMES,
  STARFISH_PRESETS,
  STARFISH_VIS_PALETTES,
  STARFISH_WEATHER_NAMES,
  VIS_AUTO_SCENE_IDX,
  StarfishPadPlayMode,
  StarfishPage,
  StarfishState,
} from './types/starfish';

const STORAGE_INVENTIONS_KEY = 'maschine_plus_lab_inventions_v3';
const STORAGE_CHECKLIST_KEY = 'maschine_plus_lab_checklist_v1';
const GROUP_IDS: GroupId[] = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];

interface UndoSnapshot {
  group: GroupId;
  pads: PadConfig[];
  pattern: SequencerPattern;
}

function loadSavedInventions(): MaschineInvention[] {
  try {
    const raw = localStorage.getItem(STORAGE_INVENTIONS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as MaschineInvention[];
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed;
      }
    }
  } catch {
    // Fallback to starters
  }
  return STARTER_INVENTIONS;
}

function loadSavedChecklist(): LabChecklistItem[] {
  try {
    const raw = localStorage.getItem(STORAGE_CHECKLIST_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as LabChecklistItem[];
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed;
      }
    }
  } catch {
    // Fallback
  }
  return INITIAL_LAB_CHECKLIST;
}

function ensureGroupBank(inv: MaschineInvention, groupId: GroupId): GroupBankState {
  if (inv.groupBanks?.[groupId]) {
    return inv.groupBanks[groupId]!;
  }
  return createGroupBank(groupId, inv.pads, inv.pattern.steps);
}

export default function App() {
  const [inventions, setInventions] = useState<MaschineInvention[]>(loadSavedInventions);
  const [activeId, setActiveId] = useState<string>(
    () => inventions[0]?.id || STARTER_INVENTIONS[0].id
  );
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('workbench');
  const [checklist, setChecklist] = useState<LabChecklistItem[]>(loadSavedChecklist);

  // Live 1:1 Hardware & Sequencer States
  const [isPlaying, setIsPlaying] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [replaceMode, setReplaceMode] = useState(false);
  const [metronomeOn, setMetronomeOn] = useState(false);
  const [shiftActive, setShiftActive] = useState(false);
  const [fixedVelocity, setFixedVelocity] = useState(false);
  const countInTimerRef = useRef<number | null>(null);
  const replacedTracksThisPassRef = useRef<Set<number>>(new Set());
  const [currentStep, setCurrentStep] = useState(0);
  const [selectedPadId, setSelectedPadId] = useState(0);
  const [starfishActive, setStarfishActive] = useState(false);
  const [starfishState, setStarfishState] = useState<StarfishState>(createInitialStarfishState);
  const [starfishActiveKeys, setStarfishActiveKeys] = useState<Record<number, number>>({});
  const starfishFileHoldTimerRef = useRef<number | null>(null);
  const starfishRecHoldTimerRef = useRef<number | null>(null);
  const starfishCountInTimerRef = useRef<number | null>(null);
  const starfishBootTimerRef = useRef<number | null>(null);
  const starfishEngineHudTimerRef = useRef<number | null>(null);
  const starfishFileHoldStartRef = useRef<number>(0);
  const starfishRecHoldStartRef = useRef<number>(0);
  const starfishRecHoldFiredRef = useRef<boolean>(false);
  const starfishStateRef = useRef<StarfishState>(starfishState);
  starfishStateRef.current = starfishState;
  const [selectedPadIds, setSelectedPadIds] = useState<number[]>([0]);
  const [multiSelect, setMultiSelect] = useState(false);
  const [screenMode, setScreenMode] = useState<ScreenMode>('control');
  const [modulesVisible, setModulesVisible] = useState<boolean>(true);
  const [controlScope, setControlScope] = useState<ControlScope>('sound');
  const [jogMode, setJogMode] = useState<JogWheelMode>('default');
  const [mixerParamMode, setMixerParamMode] = useState<MixerParamMode>('volume');
  const [padMode, setPadMode] = useState<PadMode>('kit');
  const [padActionMode, setPadActionMode] = useState<PadActionMode>('trigger');
  const [encoderBank, setEncoderBank] = useState<EncoderBank>('dsp');
  const [activeGroup, setActiveGroup] = useState<GroupId>('A');
  const [touchStripMode, setTouchStripMode] = useState<TouchStripMode>('perform');
  const [touchStripActive, setTouchStripActive] = useState<boolean>(true);
  const [baseKeyOffset, setBaseKeyOffset] = useState<number>(0);
  const [scaleMode, setScaleMode] = useState<ScaleMode>('chromatic');
  const [chordType, setChordType] = useState<ChordType>('min7');
  const [chordPlayMode, setChordPlayMode] = useState<ChordPlayMode>('harm');
  const [chordPosition, setChordPosition] = useState<number>(0);
  const [padParamPage, setPadParamPage] = useState<number>(0);
  const [stepKeyboardMode, setStepKeyboardMode] = useState<boolean>(false);
  const [stepGridSubdiv, setStepGridSubdiv] = useState<'1/16' | '1/8' | '1/32'>('1/16');
  const [stepGridSnap, setStepGridSnap] = useState<boolean>(true);
  const [stepShowProbability, setStepShowProbability] = useState<boolean>(false);
  const [stepProbabilityLocked, setStepProbabilityLocked] = useState<boolean>(false);
  const [eventsSelectMode, setEventsSelectMode] = useState<boolean>(false);
  const [followPlayhead, setFollowPlayhead] = useState<boolean>(true);
  const [noteRepeat, setNoteRepeat] = useState<boolean>(false);
  const [noteRepeatRate, setNoteRepeatRate] = useState<NoteRepeatRate>('1/16');
  const [arpEnabled, setArpEnabled] = useState<boolean>(false);
  const [arpGate, setArpGate] = useState<number>(75);
  const [arpOctaves, setArpOctaves] = useState<number>(1);
  const [samplingTab, setSamplingTab] = useState<SamplingTab>('edit');
  const [activeSampleId, setActiveSampleId] = useState<string>(DEFAULT_SAMPLE_ID);
  const [sampleMeta, setSampleMeta] = useState<SampleBufferMeta>(() => ({
    bufferId: DEFAULT_SAMPLE_ID,
    name: 'SoulBreak_120BPM.wav',
    duration: 4.0,
    sampleRate: 44100,
    lengthSamples: 176400,
    channels: 2,
  }));
  const [sampleStartPct, setSampleStartPct] = useState<number>(0);
  const [sampleEndPct, setSampleEndPct] = useState<number>(100);
  const [sampleLoopEnabled, setSampleLoopEnabled] = useState<boolean>(false);
  const [sampleLoopStartPct, setSampleLoopStartPct] = useState<number>(0);
  const [sampleLoopEndPct, setSampleLoopEndPct] = useState<number>(100);
  const [sampleOneShot, setSampleOneShot] = useState<boolean>(true);
  const [sampleZoom, setSampleZoom] = useState<number>(1);
  const [sampleScrollPct, setSampleScrollPct] = useState<number>(0);
  const [sampleEditFunc, setSampleEditFunc] = useState<SampleEditFunc>('truncate');
  const [sampleEditPage, setSampleEditPage] = useState<number>(0);
  const [sliceMode, setSliceMode] = useState<SliceMode>('manual');
  const [sliceSensitivity, setSliceSensitivity] = useState<number>(55);
  const [sliceSplitCount, setSliceSplitCount] = useState<number>(16);
  const [sliceGridDiv, setSliceGridDiv] = useState<'1/4' | '1/8' | '1/16' | '1/32'>('1/8');
  const [sliceSnapZeroX, setSliceSnapZeroX] = useState<boolean>(true);
  const [slices, setSlices] = useState<SampleSlice[]>([{ id: 1, start: 0, end: 1 }]);
  const [focusSliceIdx, setFocusSliceIdx] = useState<number>(0);
  const [slicePadPage, setSlicePadPage] = useState<number>(0);
  const [slicePreviewPlaying, setSlicePreviewPlaying] = useState<boolean>(false);
  const sampleFileInputRef = useRef<HTMLInputElement | null>(null);
  const [lockSnapshot, setLockSnapshot] = useState<DspParams | null>(null);
  const [activeSceneIdx, setActiveSceneIdx] = useState<number>(0);
  const [sceneCount, setSceneCount] = useState<number>(1);
  const [ideasTab, setIdeasTab] = useState<'ideas' | 'patterns' | 'scenes'>('ideas');
  const [pluginBypassed, setPluginBypassed] = useState<boolean>(false);
  const [snapshotBank, setSnapshotBank] = useState<number>(0);
  const [activeSnapshotIdx, setActiveSnapshotIdx] = useState<number>(0);
  const [snapshots, setSnapshots] = useState<SnapshotSlot[]>([]);
  const [selectedMacroIdx, setSelectedMacroIdx] = useState<number>(0);
  const [macroAssignTarget, setMacroAssignTarget] = useState<ControlScope>('sound');
  const [macroAssignments, setMacroAssignments] = useState<MacroAssignment[]>([
    { id: 0, targetLevel: 'sound', paramKey: 'cutoff', label: 'Cutoff' },
    { id: 1, targetLevel: 'sound', paramKey: 'resonance', label: 'Resonance' },
    { id: 2, targetLevel: 'sound', paramKey: 'fmIndex', label: 'FM Index' },
    { id: 3, targetLevel: 'sound', paramKey: 'drive', label: 'Drive' },
    { id: 4, targetLevel: 'group', paramKey: 'delayTime', label: 'Delay Time' },
    { id: 5, targetLevel: 'group', paramKey: 'delayFeedback', label: 'Delay FB' },
    { id: 6, targetLevel: 'master', paramKey: 'reverbMix', label: 'Reverb Mix' },
    { id: 7, targetLevel: 'master', paramKey: 'swing', label: 'Swing' },
  ]);
  const [loopRange, setLoopRange] = useState<LoopRange>({
    enabled: false,
    sceneLoop: false,
    startBar: 0,
    lengthBars: 1,
  });
  const [gridSettings, setGridSettings] = useState<GridSettings>({
    mode: 'step',
    performSubdiv: '1/16',
    arrangeSubdiv: '1/1',
    stepEnabled: true,
    quickMode: false,
  });
  const [recMode, setRecMode] = useState<RecModeState>({
    countInBars: 1,
    quantizeInput: 'off',
    metronomeVolume: 70,
    signatureNum: 4,
    signatureDen: 4,
  });
  const [patternLengthBars, setPatternLengthBars] = useState<number>(1);
  const [clipStartBars, setClipStartBars] = useState<number>(0);
  const [sliceApplyMode, setSliceApplyMode] = useState<'single' | 'group'>('group');
  const [stepModStepIdx, setStepModStepIdx] = useState<number>(0);
  const [welcomeSubPage, setWelcomeSubPage] = useState<WelcomeSubPage>('splash');
  const [wifiConnected, setWifiConnected] = useState<boolean>(false);
  const [audioExportFormat, setAudioExportFormat] = useState<'WAV 44.1' | 'WAV 48' | 'AIFF 44.1'>('WAV 44.1');
  const [storageDeviceIdx, setStorageDeviceIdx] = useState<number>(0);
  const [loginCode, setLoginCode] = useState<string>('M4PL-7X9K');
  const [navigateZoom, setNavigateZoom] = useState<number>(100);
  const [heldGroupId, setHeldGroupId] = useState<GroupId | null>(null);
  const [heldPadId, setHeldPadId] = useState<number | null>(null);
  const [quickEditInfo, setQuickEditInfo] = useState<QuickEditInfo | null>(null);
  const [activePads, setActivePads] = useState<Record<number, number>>({});
  const [activeGroups, setActiveGroups] = useState<Partial<Record<GroupId, number>>>({});
  const [lastMcpBanner, setLastMcpBanner] = useState<string | null>(null);
  const [midiStatus, setMidiStatus] = useState<string>('MIDI: Not connected');
  const [showExportModal, setShowExportModal] = useState(false);
  const [browserIndex, setBrowserIndex] = useState(0);
  const [nativeOs, setNativeOs] = useState<NativeOsLabState>(
    INITIAL_NATIVEOS_LAB_STATE
  );

  // Undo/Redo & Copy/Paste buffers for Shift + Pad 1..16
  const [undoStack, setUndoStack] = useState<UndoSnapshot[]>([]);
  const [redoStack, setRedoStack] = useState<UndoSnapshot[]>([]);
  const [padClipboard, setPadClipboard] = useState<{
    steps: number[];
    tuneSemis: number;
  } | null>(null);

  const bannerTimerRef = useRef<number | null>(null);
  const quickEditTimerRef = useRef<number | null>(null);
  const showBanner = useCallback((msg: string) => {
    setLastMcpBanner(msg);
    if (bannerTimerRef.current) {
      window.clearTimeout(bannerTimerRef.current);
    }
    bannerTimerRef.current = window.setTimeout(() => {
      setLastMcpBanner(null);
    }, 2400);
  }, []);

  const showQuickEdit = useCallback((info: QuickEditInfo) => {
    setQuickEditInfo(info);
    if (quickEditTimerRef.current) {
      window.clearTimeout(quickEditTimerRef.current);
    }
    quickEditTimerRef.current = window.setTimeout(() => {
      setQuickEditInfo(null);
    }, 3200);
  }, []);

  const activeInvention =
    inventions.find((inv) => inv.id === activeId) || inventions[0];

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_INVENTIONS_KEY, JSON.stringify(inventions));
    } catch {
      // Ignore storage quota errors
    }
  }, [inventions]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_CHECKLIST_KEY, JSON.stringify(checklist));
    } catch {
      // Ignore storage quota errors
    }
  }, [checklist]);

  useEffect(() => {
    maschineEngine.updateConfig(
      activeInvention.dspParams,
      activeInvention.dspPlugin
    );
  }, [activeInvention.dspParams, activeInvention.dspPlugin]);

  const updateActiveInvention = useCallback(
    (updater: (inv: MaschineInvention) => MaschineInvention) => {
      setInventions((prev) =>
        prev.map((inv) => (inv.id === activeInvention.id ? updater(inv) : inv))
      );
    },
    [activeInvention.id]
  );

  const pushUndoSnapshot = useCallback((inv: MaschineInvention, group: GroupId) => {
    setUndoStack((prev) => [
      ...prev.slice(-19),
      {
        group,
        pads: inv.pads.map((p) => ({ ...p })),
        pattern: { steps: inv.pattern.steps.map((r) => [...r]) },
      },
    ]);
    setRedoStack([]);
  }, []);

  const updateActiveGroupBank = useCallback(
    (
      updater: (bank: GroupBankState) => GroupBankState,
      recordUndo: boolean = false
    ) => {
      updateActiveInvention((inv) => {
        if (recordUndo) {
          pushUndoSnapshot(inv, activeGroup);
        }
        const existingBank = ensureGroupBank(inv, activeGroup);
        const currentBank: GroupBankState = {
          ...existingBank,
          name: existingBank.name,
          volume: existingBank.volume ?? 0.85,
          pan: existingBank.pan ?? 0,
          pads: inv.pads,
          pattern: inv.pattern,
        };
        const updatedBank = updater(currentBank);
        return {
          ...inv,
          pads: updatedBank.pads,
          pattern: updatedBank.pattern,
          groupBanks: {
            ...(inv.groupBanks || {}),
            [activeGroup]: updatedBank,
          },
        };
      });
    },
    [activeGroup, pushUndoSnapshot, updateActiveInvention]
  );

  const updateTargetGroupBank = useCallback(
    (
      targetGroup: GroupId,
      updater: (bank: GroupBankState) => GroupBankState
    ) => {
      if (targetGroup === activeGroup) {
        updateActiveGroupBank(updater, false);
        return;
      }
      updateActiveInvention((inv) => {
        const existingBank = ensureGroupBank(inv, targetGroup);
        const updatedBank = updater(existingBank);
        return {
          ...inv,
          groupBanks: {
            ...(inv.groupBanks || {}),
            [targetGroup]: updatedBank,
          },
        };
      });
    },
    [activeGroup, updateActiveGroupBank, updateActiveInvention]
  );

  const handleSelectGroup = useCallback(
    (nextGroup: GroupId) => {
      if (nextGroup === activeGroup) {
        if (jogMode === 'volume') {
          const gv = Math.round(
            (activeInvention.groupBanks?.[nextGroup]?.volume ?? 0.85) * 100
          );
          setControlScope('group');
          showQuickEdit({
            title: `GROUP ${nextGroup} VOL`,
            value: `${gv}%`,
            level: 'group',
            mode: 'volume',
          });
        }
        return;
      }
      updateActiveInvention((inv) => {
        const existingCur = ensureGroupBank(inv, activeGroup);
        const savedCurrent: GroupBankState = {
          name: existingCur.name,
          color: existingCur.color,
          volume: existingCur.volume ?? 0.85,
          pan: existingCur.pan ?? 0,
          muted: existingCur.muted ?? false,
          solo: existingCur.solo ?? false,
          pads: inv.pads.map((p) => ({ ...p })),
          pattern: {
            steps: inv.pattern.steps.map((r) => [...r]),
            pitches: inv.pattern.pitches?.map((r) => [...r]),
            probabilities: inv.pattern.probabilities?.map((r) => [...r]),
          },
        };
        const nextBank = ensureGroupBank(inv, nextGroup);
        return {
          ...inv,
          pads: nextBank.pads.map((p) => ({ ...p })),
          pattern: {
            steps: nextBank.pattern.steps.map((r) => [...r]),
            pitches: nextBank.pattern.pitches?.map((r) => [...r]),
            probabilities: nextBank.pattern.probabilities?.map((r) => [...r]),
          },
          groupBanks: {
            ...(inv.groupBanks || {}),
            [activeGroup]: savedCurrent,
            [nextGroup]: nextBank,
          },
        };
      });
      setActiveGroup(nextGroup);
      if (jogMode !== 'default' || screenMode === 'mixer') {
        setControlScope('group');
        if (jogMode === 'volume') {
          const gv = Math.round(
            (activeInvention.groupBanks?.[nextGroup]?.volume ?? 0.85) * 100
          );
          showQuickEdit({
            title: `GROUP ${nextGroup} VOL`,
            value: `${gv}%`,
            level: 'group',
            mode: 'volume',
          });
        }
      }
      showBanner(`GROUP ${nextGroup} ACTIVE`);
    },
    [
      activeGroup,
      activeInvention.groupBanks,
      jogMode,
      screenMode,
      showBanner,
      showQuickEdit,
      updateActiveInvention,
    ]
  );

  const handleUpdateGroupVolume = useCallback(
    (gid: GroupId, volume: number) => {
      const clamped = Math.max(0, Math.min(1, Number(volume.toFixed(2))));
      updateTargetGroupBank(gid, (bank) => ({ ...bank, volume: clamped }));
    },
    [updateTargetGroupBank]
  );

  const handleUpdateGroupPan = useCallback(
    (gid: GroupId, pan: number) => {
      const clamped = Math.max(-1, Math.min(1, Number(pan.toFixed(2))));
      updateTargetGroupBank(gid, (bank) => ({ ...bank, pan: clamped }));
    },
    [updateTargetGroupBank]
  );

  const handleUpdateGroupColor = useCallback(
    (gid: GroupId, color: string) => {
      updateTargetGroupBank(gid, (bank) => ({ ...bank, color }));
    },
    [updateTargetGroupBank]
  );

  const flashPad = useCallback((padId: number) => {
    const stamp = Date.now();
    setActivePads((prev) => ({ ...prev, [padId]: stamp }));
    setTimeout(() => {
      setActivePads((prev) => {
        if (prev[padId] !== stamp) return prev;
        const copy = { ...prev };
        delete copy[padId];
        return copy;
      });
    }, 130);
  }, []);

  const flashGroup = useCallback((gid: GroupId) => {
    const stamp = Date.now();
    setActiveGroups((prev) => ({ ...prev, [gid]: stamp }));
    setTimeout(() => {
      setActiveGroups((prev) => {
        if (prev[gid] !== stamp) return prev;
        const copy = { ...prev };
        delete copy[gid];
        return copy;
      });
    }, 130);
  }, []);

  const refreshSlicesForMode = useCallback(
    (
      bufferId: string,
      mode: SliceMode,
      sens: number,
      splitCnt: number,
      gridDiv: '1/4' | '1/8' | '1/16' | '1/32'
    ) => {
      if (mode === 'detect') {
        const next = maschineEngine.detectSlices(bufferId, sens);
        setSlices(next);
        setFocusSliceIdx(0);
      } else if (mode === 'split') {
        const next = maschineEngine.splitEqualSlices(splitCnt);
        setSlices(next);
        setFocusSliceIdx(0);
      } else if (mode === 'grid') {
        const next = maschineEngine.gridSlices(bufferId, activeInvention.bpm, gridDiv);
        setSlices(next);
        setFocusSliceIdx(0);
      } else {
        setSlices([{ id: 1, start: 0, end: 1 }]);
        setFocusSliceIdx(0);
      }
      setSlicePadPage(0);
    },
    [activeInvention.bpm]
  );

  const handleLoadSampleFile = useCallback(
    async (file: File) => {
      try {
        maschineEngine.stopSamplePreview();
        setSlicePreviewPlaying(false);
        const meta = await maschineEngine.loadSampleFile(file);
        setActiveSampleId(meta.bufferId);
        setSampleMeta(meta);
        setSampleStartPct(0);
        setSampleEndPct(100);
        setSampleLoopStartPct(0);
        setSampleLoopEndPct(100);
        setSampleZoom(1);
        setSampleScrollPct(0);
        refreshSlicesForMode(meta.bufferId, sliceMode, sliceSensitivity, sliceSplitCount, sliceGridDiv);
        showBanner(`LOADED: ${meta.name}`);
      } catch {
        showBanner('AUDIO DECODE FAILED');
      }
    },
    [refreshSlicesForMode, showBanner, sliceGridDiv, sliceMode, sliceSensitivity, sliceSplitCount]
  );

  const handleOpenSamplePicker = useCallback(() => {
    sampleFileInputRef.current?.click();
  }, []);

  const handleReloadDemoSample = useCallback(() => {
    maschineEngine.stopSamplePreview();
    setSlicePreviewPlaying(false);
    const meta = maschineEngine.ensureDefaultSampleBuffer();
    setActiveSampleId(meta.bufferId);
    setSampleMeta(meta);
    setSampleStartPct(0);
    setSampleEndPct(100);
    setSampleLoopStartPct(0);
    setSampleLoopEndPct(100);
    setSampleZoom(1);
    setSampleScrollPct(0);
    refreshSlicesForMode(meta.bufferId, sliceMode, sliceSensitivity, sliceSplitCount, sliceGridDiv);
    showBanner(`DEMO: ${meta.name}`);
  }, [refreshSlicesForMode, showBanner, sliceGridDiv, sliceMode, sliceSensitivity, sliceSplitCount]);

  const handleSelectSampleOffset = useCallback(
    (delta: -1 | 1) => {
      const list = maschineEngine.listSamples();
      if (list.length === 0) return;
      const curIdx = Math.max(0, list.findIndex((m) => m.bufferId === activeSampleId));
      const next = list[(curIdx + delta + list.length) % list.length];
      maschineEngine.stopSamplePreview();
      setSlicePreviewPlaying(false);
      setActiveSampleId(next.bufferId);
      setSampleMeta(next);
      setSampleStartPct(0);
      setSampleEndPct(100);
      setSampleLoopStartPct(0);
      setSampleLoopEndPct(100);
      setSampleZoom(1);
      setSampleScrollPct(0);
      showBanner(`SAMPLE: ${next.name}`);
    },
    [activeSampleId, showBanner]
  );

  const handleToggleSlicePreview = useCallback(() => {
    const meta = maschineEngine.getSampleMeta(activeSampleId);
    if (!meta) return;
    if (slicePreviewPlaying) {
      maschineEngine.stopSamplePreview();
      setSlicePreviewPlaying(false);
      return;
    }
    setSampleMeta(meta);
    const s = samplingTab === 'slice' ? (slices[focusSliceIdx]?.start ?? 0) : sampleStartPct / 100;
    const e = samplingTab === 'slice' ? 1 : sampleEndPct / 100;
    setSlicePreviewPlaying(true);
    maschineEngine.playSampleRegion(
      {
        bufferId: meta.bufferId,
        name: meta.name,
        start: s,
        end: e,
        loopEnabled: samplingTab === 'edit' && sampleLoopEnabled,
        loopStart: sampleLoopStartPct / 100,
        loopEnd: sampleLoopEndPct / 100,
        oneShot: sampleOneShot,
      },
      {
        gain: 0.9,
        isPreview: true,
        onEnded: () => setSlicePreviewPlaying(false),
      }
    );
  }, [
    activeSampleId,
    focusSliceIdx,
    sampleEndPct,
    sampleLoopEnabled,
    sampleLoopEndPct,
    sampleLoopStartPct,
    sampleOneShot,
    sampleStartPct,
    samplingTab,
    slicePreviewPlaying,
    slices,
  ]);

  const handleDropOrSplitSlice = useCallback(() => {
    maschineEngine.ensureDefaultSampleBuffer();
    const preview = maschineEngine.getSamplePreviewState();
    if (preview.active && preview.bufferId === activeSampleId) {
      let cut = preview.currentNorm;
      if (sliceSnapZeroX) {
        cut = maschineEngine.findNearestZeroCrossing(activeSampleId, cut);
      }
      setSlices((prev) => {
        const idx = prev.findIndex((sl) => cut > sl.start + 0.008 && cut < sl.end - 0.008);
        if (idx === -1) return prev;
        const target = prev[idx];
        const next: SampleSlice[] = [
          ...prev.slice(0, idx),
          { id: 0, start: target.start, end: cut },
          { id: 0, start: cut, end: target.end },
          ...prev.slice(idx + 1),
        ].map((sl, i) => ({ ...sl, id: i + 1 }));
        setFocusSliceIdx(idx + 1);
        return next;
      });
      showBanner('SLICE MARKER ADDED');
      return;
    }
    // Not playing: split focused slice cleanly in half
    setSlices((prev) => {
      const idx = Math.max(0, Math.min(prev.length - 1, focusSliceIdx));
      const target = prev[idx];
      if (!target || target.end - target.start < 0.015) return prev;
      const mid = (target.start + target.end) / 2;
      const cut = sliceSnapZeroX ? maschineEngine.findNearestZeroCrossing(activeSampleId, mid) : mid;
      const next: SampleSlice[] = [
        ...prev.slice(0, idx),
        { id: 0, start: target.start, end: cut },
        { id: 0, start: cut, end: target.end },
        ...prev.slice(idx + 1),
      ].map((sl, i) => ({ ...sl, id: i + 1 }));
      setFocusSliceIdx(idx + 1);
      return next;
    });
    showBanner('SLICE SPLIT');
  }, [activeSampleId, focusSliceIdx, showBanner, sliceSnapZeroX]);

  const handleRemoveFocusSlice = useCallback(() => {
    setSlices((prev) => {
      if (prev.length <= 1) return prev;
      const idx = Math.max(0, Math.min(prev.length - 1, focusSliceIdx));
      const cur = prev[idx];
      let next: SampleSlice[];
      if (idx === 0) {
        next = [{ ...prev[1], start: cur.start }, ...prev.slice(2)];
      } else {
        next = [...prev.slice(0, idx - 1), { ...prev[idx - 1], end: cur.end }, ...prev.slice(idx + 1)];
      }
      const reindexed = next.map((sl, i) => ({ ...sl, id: i + 1 }));
      setFocusSliceIdx(Math.max(0, Math.min(reindexed.length - 1, idx - 1)));
      return reindexed;
    });
    showBanner('SLICE REMOVED');
  }, [focusSliceIdx, showBanner]);

  const handleDeleteAllSlices = useCallback(() => {
    maschineEngine.stopSamplePreview();
    setSlicePreviewPlaying(false);
    setSlices([{ id: 1, start: 0, end: 1 }]);
    setFocusSliceIdx(0);
    setSlicePadPage(0);
    showBanner('ALL SLICES CLEARED');
  }, [showBanner]);

  const handleSetSliceMode = useCallback(
    (mode: SliceMode) => {
      setSliceMode(mode);
      maschineEngine.ensureDefaultSampleBuffer();
      refreshSlicesForMode(activeSampleId, mode, sliceSensitivity, sliceSplitCount, sliceGridDiv);
      showBanner(`SLICE MODE: ${mode.toUpperCase()}`);
    },
    [activeSampleId, refreshSlicesForMode, showBanner, sliceGridDiv, sliceSensitivity, sliceSplitCount]
  );

  const handleSetSliceSensitivity = useCallback(
    (pct: number) => {
      setSliceSensitivity(pct);
      if (sliceMode === 'detect') {
        maschineEngine.ensureDefaultSampleBuffer();
        setSlices(maschineEngine.detectSlices(activeSampleId, pct));
        setFocusSliceIdx(0);
      }
    },
    [activeSampleId, sliceMode]
  );

  const handleSetSliceSplitCount = useCallback(
    (count: number) => {
      setSliceSplitCount(count);
      if (sliceMode === 'split') {
        setSlices(maschineEngine.splitEqualSlices(count));
        setFocusSliceIdx(0);
      }
    },
    [sliceMode]
  );

  const handleSetSliceGridDiv = useCallback(
    (div: '1/4' | '1/8' | '1/16' | '1/32') => {
      setSliceGridDiv(div);
      if (sliceMode === 'grid') {
        maschineEngine.ensureDefaultSampleBuffer();
        setSlices(maschineEngine.gridSlices(activeSampleId, activeInvention.bpm, div));
        setFocusSliceIdx(0);
      }
    },
    [activeInvention.bpm, activeSampleId, sliceMode]
  );

  const handleUpdateFocusSliceBounds = useCallback(
    (startNorm: number, endNorm: number) => {
      setSlices((prev) =>
        prev.map((sl, i) => {
          if (i === focusSliceIdx) {
            return { ...sl, start: startNorm, end: endNorm };
          }
          if (i === focusSliceIdx - 1 && Math.abs(sl.end - prev[focusSliceIdx].start) < 0.002) {
            return { ...sl, end: startNorm };
          }
          if (i === focusSliceIdx + 1 && Math.abs(sl.start - prev[focusSliceIdx].end) < 0.002) {
            return { ...sl, start: endNorm };
          }
          return sl;
        })
      );
    },
    [focusSliceIdx]
  );

  const handleApplySampleEdit = useCallback(() => {
    maschineEngine.ensureDefaultSampleBuffer();
    const s = sampleStartPct / 100;
    const e = sampleEndPct / 100;
    let nextMeta: SampleBufferMeta | null = null;
    if (sampleEditFunc === 'truncate') {
      nextMeta = maschineEngine.truncateSample(activeSampleId, s, e);
    } else if (sampleEditFunc === 'normalize') {
      nextMeta = maschineEngine.normalizeSample(activeSampleId);
    } else if (sampleEditFunc === 'reverse') {
      nextMeta = maschineEngine.reverseSample(activeSampleId);
    } else if (sampleEditFunc === 'fadeIn') {
      nextMeta = maschineEngine.fadeSample(activeSampleId, s, e, 'in');
    } else if (sampleEditFunc === 'fadeOut') {
      nextMeta = maschineEngine.fadeSample(activeSampleId, s, e, 'out');
    } else if (sampleEditFunc === 'silence') {
      nextMeta = maschineEngine.silenceSample(activeSampleId, s, e);
    }
    if (!nextMeta) {
      showBanner('EDIT FAILED');
      return;
    }
    maschineEngine.stopSamplePreview();
    setSlicePreviewPlaying(false);
    setActiveSampleId(nextMeta.bufferId);
    setSampleMeta(nextMeta);
    if (sampleEditFunc === 'truncate') {
      setSampleStartPct(0);
      setSampleEndPct(100);
      setSampleLoopStartPct(0);
      setSampleLoopEndPct(100);
      setSampleZoom(1);
      setSampleScrollPct(0);
      setSlices([{ id: 1, start: 0, end: 1 }]);
      setFocusSliceIdx(0);
    }
    updateActiveGroupBank((bank) => ({
      ...bank,
      pads: bank.pads.map((p, idx) =>
        idx === selectedPadId
          ? {
              ...p,
              sample: {
                bufferId: nextMeta!.bufferId,
                name: nextMeta!.name,
                start: sampleEditFunc === 'truncate' ? 0 : s,
                end: sampleEditFunc === 'truncate' ? 1 : e,
                loopEnabled: sampleLoopEnabled,
                loopStart: sampleEditFunc === 'truncate' ? 0 : sampleLoopStartPct / 100,
                loopEnd: sampleEditFunc === 'truncate' ? 1 : sampleLoopEndPct / 100,
                oneShot: sampleOneShot,
              },
            }
          : p
      ),
    }));
    maschineEngine.playSampleRegion(
      {
        bufferId: nextMeta.bufferId,
        name: nextMeta.name,
        start: sampleEditFunc === 'truncate' ? 0 : s,
        end: sampleEditFunc === 'truncate' ? 1 : e,
        loopEnabled: false,
        loopStart: 0,
        loopEnd: 1,
        oneShot: true,
      },
      { gain: 0.9, isPreview: true, onEnded: () => setSlicePreviewPlaying(false) }
    );
    setSlicePreviewPlaying(true);
    showBanner(`${sampleEditFunc.toUpperCase()} APPLIED`);
  }, [
    activeSampleId,
    sampleEditFunc,
    sampleEndPct,
    sampleLoopEnabled,
    sampleLoopEndPct,
    sampleLoopStartPct,
    sampleOneShot,
    sampleStartPct,
    selectedPadId,
    showBanner,
    updateActiveGroupBank,
  ]);

  const handleApplySlicesToPads = useCallback(() => {
    const meta = maschineEngine.ensureDefaultSampleBuffer();
    const activeMeta = maschineEngine.getSampleMeta(activeSampleId) ?? meta;
    const count = Math.min(16, slices.length);

    if (sliceApplyMode === 'single') {
      const targetSlice = slices[Math.max(0, Math.min(slices.length - 1, focusSliceIdx))] ?? {
        id: 1,
        start: 0,
        end: 1,
      };
      updateActiveGroupBank((bank) => ({
        ...bank,
        pads: bank.pads.map((p, idx) =>
          idx === selectedPadId
            ? {
                ...p,
                label: `Slice ${focusSliceIdx + 1}`,
                chokeGroup: 1,
                sample: {
                  bufferId: activeMeta.bufferId,
                  name: activeMeta.name,
                  start: targetSlice.start,
                  end: targetSlice.end,
                  loopEnabled: sampleLoopEnabled,
                  loopStart: targetSlice.start,
                  loopEnd: targetSlice.end,
                  oneShot: true,
                },
              }
            : p
        ),
      }));
      showBanner(`SLICE ${focusSliceIdx + 1} -> PAD ${selectedPadId + 1}`);
      setScreenMode('sampling');
      return;
    }

    // Group mode: map up to 16 slices across Pads 1..16 with choke group 1 + sequential slice pattern!
    updateActiveGroupBank((bank) => {
      const nextPads = bank.pads.map((p, idx) => {
        if (idx >= count) return p;
        const sl = slices[idx];
        return {
          ...p,
          label: `Slice ${idx + 1}`,
          chokeGroup: 1,
          sample: {
            bufferId: activeMeta.bufferId,
            name: activeMeta.name,
            start: sl.start,
            end: sl.end,
            loopEnabled: false,
            loopStart: sl.start,
            loopEnd: sl.end,
            oneShot: true,
          },
        };
      });
      const nextSteps = Array.from({ length: 16 }, (_, pIdx) =>
        Array.from({ length: 16 }, (_, sIdx) => {
          if (count <= 0) return 0;
          if (pIdx < count && sIdx % count === pIdx) return 0.9;
          return 0;
        })
      );
      return {
        ...bank,
        pads: nextPads,
        pattern: {
          ...bank.pattern,
          steps: nextSteps,
        },
      };
    });
    maschineEngine.stopSamplePreview();
    setSlicePreviewPlaying(false);
    setPadMode('kit');
    showBanner(`${count} SLICES -> GRP ${activeGroup} PADS`);
    setScreenMode('control');
  }, [
    activeGroup,
    activeSampleId,
    focusSliceIdx,
    sampleLoopEnabled,
    selectedPadId,
    showBanner,
    sliceApplyMode,
    slices,
    updateActiveGroupBank,
  ]);

  const handleTriggerPad = useCallback(
    (padId: number, velocity: number = 0.92, arpStepIdx?: number) => {
      // 1:1 M+ Sampling SLICE tab lazy-chop & slice auditioning (SamplingPageBase:onPadEvent)
      if (screenMode === 'sampling' && samplingTab === 'slice') {
        const meta = maschineEngine.ensureDefaultSampleBuffer();
        const activeMeta = maschineEngine.getSampleMeta(activeSampleId) ?? meta;
        const sliceIdx = padId + slicePadPage * 16;
        const preview = maschineEngine.getSamplePreviewState();

        if (sliceIdx < slices.length) {
          const sl = slices[sliceIdx];
          setFocusSliceIdx(sliceIdx);
          // When starting from the last slice in Manual mode, play all the way to the end so user can lazy-chop!
          const isLastSlice = sliceIdx === slices.length - 1;
          const playEnd = isLastSlice ? 1 : sl.end;
          setSlicePreviewPlaying(true);
          maschineEngine.playSampleRegion(
            {
              bufferId: activeMeta.bufferId,
              name: activeMeta.name,
              start: sl.start,
              end: playEnd,
              loopEnabled: false,
              loopStart: sl.start,
              loopEnd: playEnd,
              oneShot: true,
            },
            {
              gain: Math.max(0.25, velocity),
              isPreview: true,
              onEnded: () => setSlicePreviewPlaying(false),
            }
          );
          flashPad(padId);
          flashGroup(activeGroup);
          return;
        }

        if (preview.active && preview.bufferId === activeMeta.bufferId) {
          handleDropOrSplitSlice();
          flashPad(padId);
          flashGroup(activeGroup);
          return;
        }
      }

      const isFocusedSoundMode =
        padMode === 'chromatic' || padMode === 'chords' || padMode === '16vel';
      const pad = isFocusedSoundMode
        ? activeInvention.pads[selectedPadId] || activeInvention.pads[0]
        : activeInvention.pads[padId];
      if (!pad) return;

      const grpBank = activeInvention.groupBanks?.[activeGroup];
      const curGrpGain = grpBank?.volume ?? 0.85;
      const curPan = Math.max(-1, Math.min(1, (pad.pan ?? 0) + (grpBank?.pan ?? 0)));
      const effectiveVel =
        padMode === '16vel' ? Number(((padId + 1) / 16).toFixed(2)) : velocity;

      let pitchOffset = 0;

      if (padMode === 'chromatic') {
        const noteInfo = getKeyboardPadNote(padId, baseKeyOffset, scaleMode);
        const octRange = Math.max(1, arpOctaves);
        const arpOffsets = Array.from(
          { length: octRange * 3 },
          (_, i) => [0, 7, 12][i % 3] + Math.floor(i / 3) * 12
        );
        const arpDelta =
          arpEnabled && noteRepeat && arpStepIdx !== undefined
            ? arpOffsets[arpStepIdx % arpOffsets.length]
            : 0;
        pitchOffset = noteInfo.semitonesFromBase + arpDelta;
        maschineEngine.triggerPad(pad, effectiveVel, pitchOffset, curGrpGain, curPan);
      } else if (padMode === 'chords') {
        const chordInfo = getChordPadInfo(
          padId,
          baseKeyOffset,
          scaleMode,
          chordType
        );
        const baseIntervals =
          chordPlayMode === 'chdset'
            ? [
                [0, 3, 7, 10],
                [0, 4, 7, 11],
                [0, 2, 7, 10],
                [0, 5, 7, 10],
                [0, 3, 7, 14],
                [0, 4, 9, 12],
                [0, 3, 6, 10],
                [0, 4, 7, 9],
              ][padId % 8]
            : chordInfo.intervals;

        const voicedIntervals = [...baseIntervals];
        if (chordPosition > 0) {
          for (let i = 0; i < Math.min(chordPosition, voicedIntervals.length); i++) {
            voicedIntervals[i] += 12;
          }
        } else if (chordPosition < 0) {
          for (
            let i = voicedIntervals.length - 1;
            i >= Math.max(0, voicedIntervals.length + chordPosition);
            i--
          ) {
            voicedIntervals[i] -= 12;
          }
        }
        voicedIntervals.sort((a, b) => a - b);

        pitchOffset = chordInfo.rootSemis;
        if (arpEnabled && noteRepeat && arpStepIdx !== undefined) {
          const octIdx =
            Math.floor(arpStepIdx / voicedIntervals.length) % Math.max(1, arpOctaves);
          const arpNote =
            voicedIntervals[arpStepIdx % voicedIntervals.length] + octIdx * 12;
          maschineEngine.triggerPad(
            pad,
            effectiveVel,
            chordInfo.rootSemis + arpNote,
            curGrpGain,
            curPan
          );
        } else {
          maschineEngine.triggerChord(
            pad,
            effectiveVel,
            chordInfo.rootSemis,
            curGrpGain,
            curPan,
            voicedIntervals
          );
        }
      } else if (padMode === '16vel') {
        pitchOffset = baseKeyOffset;
        maschineEngine.triggerPad(pad, effectiveVel, pitchOffset, curGrpGain, curPan);
      } else {
        maschineEngine.triggerPad(pad, effectiveVel, 0, curGrpGain, curPan);
      }

      flashPad(padId);
      flashGroup(activeGroup);

      if (isPlaying && isRecording && padMode !== 'step') {
        const targetTrack = isFocusedSoundMode ? selectedPadId : padId;
        const shouldClearTrack =
          replaceMode && !replacedTracksThisPassRef.current.has(targetTrack);
        if (shouldClearTrack) {
          replacedTracksThisPassRef.current.add(targetTrack);
        }
        updateActiveGroupBank((bank) => {
          const curPitches =
            bank.pattern.pitches ||
            Array.from({ length: 16 }, () => Array(16).fill(0));
          return {
            ...bank,
            pattern: {
              ...bank.pattern,
              steps: bank.pattern.steps.map((row, idx) =>
                idx === targetTrack
                  ? row.map((v, sIdx) =>
                      sIdx === currentStep ? effectiveVel : shouldClearTrack ? 0 : v
                    )
                  : row
              ),
              pitches: curPitches.map((row, idx) =>
                idx === targetTrack
                  ? row.map((p, sIdx) =>
                      sIdx === currentStep ? pitchOffset : shouldClearTrack ? 0 : p
                    )
                  : row
              ),
            },
          };
        });
      }
    },
    [
      activeGroup,
      activeInvention.groupBanks,
      activeInvention.pads,
      activeSampleId,
      arpEnabled,
      arpOctaves,
      baseKeyOffset,
      chordPlayMode,
      chordPosition,
      chordType,
      currentStep,
      flashPad,
      flashGroup,
      handleDropOrSplitSlice,
      isPlaying,
      isRecording,
      noteRepeat,
      padMode,
      replaceMode,
      samplingTab,
      scaleMode,
      screenMode,
      selectedPadId,
      slicePadPage,
      slices,
      updateActiveGroupBank,
    ]
  );

  const handlePadShiftAction = useCallback(
    (padId: number) => {
      const curPad = activeInvention.pads[selectedPadId] || activeInvention.pads[0];

      // 0 & 2: Undo / Step Undo
      if (padId === 0 || padId === 2) {
        if (undoStack.length === 0) {
          showBanner('NOTHING TO UNDO');
          return;
        }
        const snap = undoStack[undoStack.length - 1];
        setUndoStack((prev) => prev.slice(0, -1));
        setRedoStack((prev) => [
          ...prev,
          {
            group: activeGroup,
            pads: activeInvention.pads.map((p) => ({ ...p })),
            pattern: { steps: activeInvention.pattern.steps.map((r) => [...r]) },
          },
        ]);
        updateActiveGroupBank(() => ({
          name: `Group ${snap.group}`,
          pads: snap.pads,
          pattern: snap.pattern,
        }));
        showBanner(padId === 0 ? 'UNDO APPLIED' : 'STEP UNDO APPLIED');
        return;
      }

      // 1 & 3: Redo / Step Redo
      if (padId === 1 || padId === 3) {
        if (redoStack.length === 0) {
          showBanner('NOTHING TO REDO');
          return;
        }
        const snap = redoStack[redoStack.length - 1];
        setRedoStack((prev) => prev.slice(0, -1));
        setUndoStack((prev) => [
          ...prev,
          {
            group: activeGroup,
            pads: activeInvention.pads.map((p) => ({ ...p })),
            pattern: { steps: activeInvention.pattern.steps.map((r) => [...r]) },
          },
        ]);
        updateActiveGroupBank(() => ({
          name: `Group ${snap.group}`,
          pads: snap.pads,
          pattern: snap.pattern,
        }));
        showBanner(padId === 1 ? 'REDO APPLIED' : 'STEP REDO APPLIED');
        return;
      }

      // 4 & 5: Quantize / Quantize 50%
      if (padId === 4 || padId === 5) {
        const isHalf = padId === 5;
        updateActiveGroupBank(
          (bank) => ({
            ...bank,
            pattern: {
              steps: bank.pattern.steps.map((row, idx) => {
                if (idx !== selectedPadId) return row;
                return row.map((v) =>
                  v > 0 ? (isHalf ? Number(((v + 0.88) / 2).toFixed(2)) : 0.9) : 0
                );
              }),
            },
          }),
          true
        );
        showBanner(
          isHalf
            ? `P${selectedPadId + 1}: QUANTIZE 50%`
            : `P${selectedPadId + 1}: QUANTIZED`
        );
        return;
      }

      // 6 & 7: Nudge < / Nudge >
      if (padId === 6 || padId === 7) {
        const dir = padId === 6 ? 'left' : 'right';
        updateActiveGroupBank(
          (bank) => ({
            ...bank,
            pattern: {
              steps: bank.pattern.steps.map((row, idx) => {
                if (idx !== selectedPadId) return row;
                return dir === 'left'
                  ? [...row.slice(1), row[0]]
                  : [row[row.length - 1], ...row.slice(0, -1)];
              }),
            },
          }),
          true
        );
        showBanner(
          `P${selectedPadId + 1}: NUDGED ${dir === 'left' ? '<' : '>'}`
        );
        return;
      }

      // 8: Clear selected track
      if (padId === 8) {
        updateActiveGroupBank(
          (bank) => ({
            ...bank,
            pattern: {
              steps: bank.pattern.steps.map((row, idx) =>
                idx === selectedPadId ? Array(16).fill(0) : row
              ),
            },
          }),
          true
        );
        showBanner(`P${selectedPadId + 1}: CLEARED`);
        return;
      }

      // 9: Clear Auto (reset LFO depth & FM index modulation)
      if (padId === 9) {
        updateActiveInvention((inv) => ({
          ...inv,
          dspParams: { ...inv.dspParams, lfoDepth: 0, fmIndex: 0 },
        }));
        showBanner('AUTOMATION CLEARED');
        return;
      }

      // 10: Copy pad pattern + tune
      if (padId === 10) {
        const steps = activeInvention.pattern.steps[selectedPadId] || Array(16).fill(0);
        setPadClipboard({
          steps: [...steps],
          tuneSemis: curPad.tuneSemis ?? 0,
        });
        showBanner(`P${selectedPadId + 1}: COPIED`);
        return;
      }

      // 11: Paste pad pattern + tune
      if (padId === 11) {
        if (!padClipboard) {
          showBanner('CLIPBOARD EMPTY');
          return;
        }
        updateActiveGroupBank(
          (bank) => ({
            ...bank,
            pads: bank.pads.map((p) =>
              p.id === selectedPadId
                ? { ...p, tuneSemis: padClipboard.tuneSemis }
                : p
            ),
            pattern: {
              steps: bank.pattern.steps.map((row, idx) =>
                idx === selectedPadId ? [...padClipboard.steps] : row
              ),
            },
          }),
          true
        );
        showBanner(`PASTED TO P${selectedPadId + 1}`);
        return;
      }

      // 12..15: Semitone -/+, Octave -/+
      const deltaMap: Record<number, number> = {
        12: -1,
        13: 1,
        14: -12,
        15: 12,
      };
      const delta = deltaMap[padId];
      if (delta !== undefined) {
        const nextTune = Math.max(
          -24,
          Math.min(24, (curPad.tuneSemis ?? 0) + delta)
        );
        updateActiveGroupBank((bank) => ({
          ...bank,
          pads: bank.pads.map((p) =>
            p.id === selectedPadId ? { ...p, tuneSemis: nextTune } : p
          ),
        }));
        maschineEngine.triggerPad({ ...curPad, tuneSemis: nextTune }, 0.9, 0);
        showBanner(
          `P${selectedPadId + 1} TUNE: ${nextTune >= 0 ? '+' : ''}${nextTune} ST`
        );
      }
    },
    [
      activeGroup,
      activeInvention.pads,
      activeInvention.pattern.steps,
      padClipboard,
      redoStack,
      selectedPadId,
      showBanner,
      undoStack,
      updateActiveGroupBank,
      updateActiveInvention,
    ]
  );

  const inventionRef = useRef(activeInvention);
  inventionRef.current = activeInvention;
  const activeGroupRef = useRef(activeGroup);
  activeGroupRef.current = activeGroup;
  const metronomeRef = useRef(metronomeOn);
  metronomeRef.current = metronomeOn;
  const stepRef = useRef(currentStep);
  stepRef.current = currentStep;
  const loopRangeRef = useRef(loopRange);
  loopRangeRef.current = loopRange;
  const sceneCountRef = useRef(sceneCount);
  sceneCountRef.current = sceneCount;
  const activeSceneIdxRef = useRef(activeSceneIdx);
  activeSceneIdxRef.current = activeSceneIdx;
  const selectSceneRef = useRef<(idx: number) => void>(() => {});

  useEffect(() => {
    if (!isPlaying) return;
    let cancelled = false;
    let timerId = 0;

    const tick = () => {
      if (cancelled) return;
      const inv = inventionRef.current;
      const curGrp = activeGroupRef.current;
      const stepIdx = stepRef.current;

      const anyGroupSolo = GROUP_IDS.some((gid) => {
        const b = inv.groupBanks?.[gid];
        return Boolean(b?.solo);
      });

      // Play active group plus any populated background groups A..H
      GROUP_IDS.forEach((gid) => {
        const metaBank = inv.groupBanks?.[gid];
        const bank =
          gid === curGrp
            ? {
                pads: inv.pads,
                pattern: inv.pattern,
                volume: metaBank?.volume ?? 0.85,
                pan: metaBank?.pan ?? 0,
                muted: metaBank?.muted ?? false,
                solo: metaBank?.solo ?? false,
              }
            : metaBank;
        if (!bank) return;
        const groupAudible = anyGroupSolo
          ? Boolean(bank.solo) && !bank.muted
          : !bank.muted;
        if (!groupAudible) return;

        const grpGain = bank.volume ?? 0.85;
        const grpPan = bank.pan ?? 0;
        const anySolo = bank.pads.some((p) => p.solo);
        bank.pads.forEach((pad, padIdx) => {
          const vel = bank.pattern.steps[padIdx]?.[stepIdx] || 0;
          const pitchSemis = bank.pattern.pitches?.[padIdx]?.[stepIdx] || 0;
          const prob = bank.pattern.probabilities?.[padIdx]?.[stepIdx] ?? 100;
          const audible = anySolo ? pad.solo && !pad.muted : !pad.muted;
          if (vel > 0 && audible && (prob >= 100 || Math.random() * 100 < prob)) {
            const combinedPan = Math.max(-1, Math.min(1, (pad.pan ?? 0) + grpPan));
            maschineEngine.triggerPad(pad, vel, pitchSemis, grpGain, combinedPan);
            flashGroup(gid);
            if (gid === curGrp) {
              flashPad(padIdx);
            }
          }
        });
      });

      if (metronomeRef.current && stepIdx % 4 === 0) {
        maschineEngine.triggerMetronome(stepIdx === 0);
      }

      const nextStep = (stepIdx + 1) % 16;
      if (nextStep === 0) {
        replacedTracksThisPassRef.current.clear();
        const lr = loopRangeRef.current;
        const scCount = sceneCountRef.current;
        if (lr.enabled && !lr.sceneLoop && scCount > 1) {
          selectSceneRef.current((activeSceneIdxRef.current + 1) % scCount);
        }
      }
      setCurrentStep(nextStep);

      const base16thMs = (60 / inv.bpm / 4) * 1000;
      const swingFactor = (inv.dspParams.swing / 100) * 0.35;
      const stepDurationMs =
        stepIdx % 2 === 0
          ? base16thMs * (1 + swingFactor)
          : base16thMs * (1 - swingFactor);

      timerId = window.setTimeout(tick, Math.max(40, stepDurationMs));
    };

    timerId = window.setTimeout(tick, 10);
    return () => {
      cancelled = true;
      window.clearTimeout(timerId);
    };
  }, [isPlaying, flashPad, flashGroup]);

  const clearCountIn = useCallback(() => {
    if (countInTimerRef.current !== null) {
      window.clearTimeout(countInTimerRef.current);
      countInTimerRef.current = null;
    }
  }, []);

  const handleTogglePlay = useCallback(() => {
    clearCountIn();
    replacedTracksThisPassRef.current.clear();
    setIsPlaying((prev) => {
      if (prev) {
        setCurrentStep(0);
        setActivePads({});
        setActiveGroups({});
      }
      return !prev;
    });
  }, [clearCountIn]);

  const handleStartWithCountIn = useCallback(() => {
    clearCountIn();
    const bars = recMode.countInBars;
    const beatsPerBar = Math.max(2, recMode.signatureNum || 4);
    const totalBeats = bars * beatsPerBar;
    if (totalBeats <= 0) {
      setIsRecording(true);
      setCurrentStep(0);
      setIsPlaying(true);
      showBanner('RECORDING STARTED');
      return;
    }
    const beatMs = Math.max(200, (60 / Math.max(40, activeInvention.bpm)) * 1000);
    let beat = 0;
    const stepCountIn = () => {
      const barBeat = (beat % beatsPerBar) + 1;
      maschineEngine.triggerMetronome(barBeat === 1);
      showBanner(`COUNT-IN ${beat + 1}/${totalBeats}`);
      beat += 1;
      if (beat >= totalBeats) {
        countInTimerRef.current = window.setTimeout(() => {
          countInTimerRef.current = null;
          replacedTracksThisPassRef.current.clear();
          setIsRecording(true);
          setCurrentStep(0);
          setIsPlaying(true);
          showBanner(replaceMode ? 'REC (REPLACE)' : 'REC (OVERDUB)');
        }, beatMs);
        return;
      }
      countInTimerRef.current = window.setTimeout(stepCountIn, beatMs);
    };
    stepCountIn();
  }, [activeInvention.bpm, clearCountIn, recMode.countInBars, recMode.signatureNum, replaceMode, showBanner]);

  const handleStop = useCallback(() => {
    if (starfishActive) {
      if (starfishCountInTimerRef.current !== null) {
        window.clearInterval(starfishCountInTimerRef.current);
        starfishCountInTimerRef.current = null;
      }
      maschineEngine.stopAllStarfishNotes();
      setStarfishActiveKeys({});
      setStarfishState((prev) => ({
        ...prev,
        seqPlaying: false,
        seqRecording: false,
        recArmed: false,
        recCountInLeft: 0,
        seqStepIdx: 0,
        consoleLog: [...prev.consoleLog.slice(-6), 'transport: STOP (reset to 1)'],
      }));
      return;
    }
    clearCountIn();
    maschineEngine.stopSamplePreview();
    setSlicePreviewPlaying(false);
    replacedTracksThisPassRef.current.clear();
    setIsPlaying(false);
    setCurrentStep(0);
    setActivePads({});
    setActiveGroups({});
  }, [clearCountIn, starfishActive]);

  const handleRestart = useCallback(() => {
    setCurrentStep(0);
  }, []);

  const handleToggleStep = useCallback(
    (padId: number, stepIdx: number) => {
      const curVel = activeInvention.pattern.steps[padId]?.[stepIdx] || 0;
      const curPitch = activeInvention.pattern.pitches?.[padId]?.[stepIdx] || 0;
      const nextVel = curVel > 0 ? 0 : fixedVelocity ? 1.0 : 0.88;

      if (nextVel > 0) {
        const pad = activeInvention.pads[padId];
        if (pad) {
          const grpBank = activeInvention.groupBanks?.[activeGroup];
          const curGrpGain = grpBank?.volume ?? 0.85;
          const curPan = Math.max(-1, Math.min(1, (pad.pan ?? 0) + (grpBank?.pan ?? 0)));
          maschineEngine.triggerPad(pad, nextVel, curPitch, curGrpGain, curPan);
        }
      }

      updateActiveGroupBank(
        (bank) => ({
          ...bank,
          pattern: {
            ...bank.pattern,
            steps: bank.pattern.steps.map((row, rIdx) =>
              rIdx === padId
                ? row.map((v, sIdx) => (sIdx === stepIdx ? nextVel : v))
                : row
            ),
          },
        }),
        true
      );
    },
    [
      activeGroup,
      activeInvention.groupBanks,
      activeInvention.pads,
      activeInvention.pattern.pitches,
      activeInvention.pattern.steps,
      fixedVelocity,
      updateActiveGroupBank,
    ]
  );

  const handleModifyStepParam = useCallback(
    (padId: number, stepIdx: number, delta: number) => {
      const curVel = activeInvention.pattern.steps[padId]?.[stepIdx] || 0;
      if (curVel <= 0) return;

      if (shiftActive) {
        const curPitch = activeInvention.pattern.pitches?.[padId]?.[stepIdx] || 0;
        const nextPitch = Math.max(-24, Math.min(24, curPitch + delta));
        updateActiveGroupBank((bank) => {
          const curPitches =
            bank.pattern.pitches ||
            Array.from({ length: 16 }, () => Array(16).fill(0));
          return {
            ...bank,
            pattern: {
              ...bank.pattern,
              pitches: curPitches.map((row, rIdx) =>
                rIdx === padId
                  ? row.map((p, sIdx) => (sIdx === stepIdx ? nextPitch : p))
                  : row
              ),
            },
          };
        });
        const sign = nextPitch >= 0 ? '+' : '';
        showQuickEdit({
          title: `STEP ${stepIdx + 1} TUNE`,
          value: `${sign}${nextPitch} st`,
          level: 'sound',
          mode: 'tempo',
        });
      } else {
        const nextVel = Math.max(
          0.1,
          Math.min(1, Number((curVel + delta * 0.06).toFixed(2)))
        );
        updateActiveGroupBank((bank) => ({
          ...bank,
          pattern: {
            ...bank.pattern,
            steps: bank.pattern.steps.map((row, rIdx) =>
              rIdx === padId
                ? row.map((v, sIdx) => (sIdx === stepIdx ? nextVel : v))
                : row
            ),
          },
        }));
        showQuickEdit({
          title: `STEP ${stepIdx + 1} VEL`,
          value: `${Math.round(nextVel * 100)}%`,
          level: 'sound',
          mode: 'volume',
        });
      }
    },
    [
      activeInvention.pattern.pitches,
      activeInvention.pattern.steps,
      shiftActive,
      showQuickEdit,
      updateActiveGroupBank,
    ]
  );

  const handleApplyEuclidean = useCallback(
    (padId: number, pulses: number, steps: number, rotation: number) => {
      const euclid = generateEuclideanPattern(pulses, steps, rotation);
      updateActiveGroupBank(
        (bank) => ({
          ...bank,
          pattern: {
            steps: bank.pattern.steps.map((row, rIdx) =>
              rIdx === padId ? euclid : row
            ),
          },
        }),
        true
      );
    },
    [updateActiveGroupBank]
  );

  const handleDuplicatePadTrack = useCallback(
    (padId: number) => {
      const targetPadId = (padId + 1) % 16;
      updateActiveGroupBank((bank) => {
        const sourceRow = bank.pattern.steps[padId] || Array(16).fill(0);
        return {
          ...bank,
          pattern: {
            steps: bank.pattern.steps.map((row, rIdx) =>
              rIdx === targetPadId ? [...sourceRow] : row
            ),
          },
        };
      }, true);
      setSelectedPadId(targetPadId);
      showBanner(`DUPLICATED P${padId + 1} -> P${targetPadId + 1}`);
    },
    [showBanner, updateActiveGroupBank]
  );

  // SHIFT + DUPLICATE: NI.DATA.EventPatternAccess.doubleFocusPatternOrClipEvent(App)
  const handleDoublePattern = useCallback(() => {
    updateActiveGroupBank((bank) => ({
      ...bank,
      pattern: {
        steps: bank.pattern.steps.map((row) => {
          const firstHalf = row.slice(0, 8);
          const secondHalf = row.slice(8, 16);
          const hasSecondHalf = secondHalf.some((v) => v > 0);
          if (!hasSecondHalf && firstHalf.some((v) => v > 0)) {
            return [...firstHalf, ...firstHalf];
          }
          // Subdivide every active step into an extra echo hit at +1 step (16th fill)
          const doubled = [...row];
          for (let i = 0; i < 16; i += 2) {
            if (row[i] > 0 && doubled[(i + 1) % 16] === 0) {
              doubled[(i + 1) % 16] = Number((row[i] * 0.72).toFixed(2));
            }
          }
          return doubled;
        }),
      },
    }), true);
    showBanner(`GROUP ${activeGroup} PATTERN DOUBLED`);
  }, [activeGroup, showBanner, updateActiveGroupBank]);

  // SHIFT + MUTE: NI.DATA.MaschineAccess.chokeAll(App)
  const handleChokeAll = useCallback(() => {
    maschineEngine.chokeAll();
    setActivePads({});
    setActiveGroups({});
    showBanner('CHOKE ALL VOICES');
  }, [showBanner]);

  const handleToggleSixteenVel = useCallback(() => {
    setPadMode((prev) => {
      const next: PadMode = prev === '16vel' ? 'kit' : '16vel';
      showBanner(next === '16vel' ? '16 VELOCITIES MODE' : 'PAD MODE');
      return next;
    });
  }, [showBanner]);

  const handleTransposeBaseKey = useCallback(
    (delta: number) => {
      setBaseKeyOffset((prev) => {
        const next = Math.max(-24, Math.min(24, prev + delta));
        const sign = next >= 0 ? '+' : '';
        showBanner(`BASE KEY: ${sign}${next} ST`);
        showQuickEdit({
          title: 'BASE KEY',
          value: `${sign}${next} st`,
          level: 'sound',
          mode: 'default',
        });
        return next;
      });
    },
    [showBanner, showQuickEdit]
  );

  const handleStepEncoderBank = useCallback((dir: -1 | 1) => {
    const order: EncoderBank[] = ['dsp', 'fx', 'timing', 'master'];
    setEncoderBank((prev) => {
      const idx = order.indexOf(prev);
      return order[(idx + dir + order.length) % order.length];
    });
  }, []);

  const handleSelectControlMode = useCallback(
    (showPlugins: boolean) => {
      setModulesVisible(showPlugins);
      setScreenMode('control');
      showBanner(showPlugins ? 'PLUG-IN VIEW' : 'CHANNEL VIEW');
    },
    [showBanner]
  );

  const handleToggleMixerParamMode = useCallback(() => {
    setMixerParamMode((prev) => {
      const next: MixerParamMode = prev === 'volume' ? 'pan' : 'volume';
      showBanner(`MIXER: ${next.toUpperCase()}`);
      return next;
    });
  }, [showBanner]);

  const handleClearPadTrack = useCallback(
    (padId: number, allTracks: boolean = false) => {
      updateActiveGroupBank(
        (bank) => ({
          ...bank,
          pattern: {
            steps: bank.pattern.steps.map((row, rIdx) =>
              allTracks || rIdx === padId ? Array(16).fill(0) : row
            ),
          },
        }),
        true
      );
      showBanner(allTracks ? `GROUP ${activeGroup} CLEARED` : `P${padId + 1} CLEARED`);
    },
    [activeGroup, showBanner, updateActiveGroupBank]
  );

  const handleTogglePadMute = useCallback(
    (padId: number) => {
      updateActiveGroupBank((bank) => ({
        ...bank,
        pads: bank.pads.map((p) =>
          p.id === padId ? { ...p, muted: !p.muted } : p
        ),
      }));
    },
    [updateActiveGroupBank]
  );

  const handleTogglePadSolo = useCallback(
    (padId: number) => {
      updateActiveGroupBank((bank) => ({
        ...bank,
        pads: bank.pads.map((p) =>
          p.id === padId ? { ...p, solo: !p.solo } : p
        ),
      }));
    },
    [updateActiveGroupBank]
  );

  const handleSelectAllPads = useCallback(() => {
    setSelectedPadIds(Array.from({ length: 16 }, (_, i) => i));
    showBanner('ALL 16 PADS SELECTED');
  }, [showBanner]);

  const handleSelectNonePads = useCallback(() => {
    setSelectedPadIds([]);
    showBanner('SELECTION CLEARED');
  }, [showBanner]);

  const handleToggleMultiSelect = useCallback(() => {
    setMultiSelect((prev) => {
      const next = !prev;
      showBanner(next ? 'MULTI-SELECT ON' : 'MULTI-SELECT OFF');
      return next;
    });
  }, [showBanner]);

  const handleToggleSelectPad = useCallback(
    (padId: number) => {
      setSelectedPadId(padId);
      setSelectedPadIds((prev) => {
        if (multiSelect) {
          return prev.includes(padId)
            ? prev.filter((id) => id !== padId)
            : [...prev, padId].sort((a, b) => a - b);
        }
        return [padId];
      });
    },
    [multiSelect]
  );

  const handleFocusPad = useCallback((padId: number) => {
    setSelectedPadId(padId);
    setSelectedPadIds((prev) => (prev.length <= 1 ? [padId] : prev));
  }, []);

  const handleSetAllPadsMute = useCallback(
    (muted: boolean) => {
      updateActiveGroupBank((bank) => ({
        ...bank,
        pads: bank.pads.map((p) => ({ ...p, muted })),
      }));
      showBanner(muted ? 'ALL SOUNDS MUTED' : 'ALL SOUNDS ON');
    },
    [showBanner, updateActiveGroupBank]
  );

  const handleSetAllPadsSolo = useCallback(
    (solo: boolean) => {
      updateActiveGroupBank((bank) => ({
        ...bank,
        pads: bank.pads.map((p) => ({ ...p, solo })),
      }));
      showBanner(solo ? 'ALL SOUNDS SOLOED' : 'SOLO CLEARED');
    },
    [showBanner, updateActiveGroupBank]
  );

  const handleHumanizePad = useCallback(
    (padId: number) => {
      updateActiveGroupBank(
        (bank) => ({
          ...bank,
          pattern: {
            ...bank.pattern,
            steps: bank.pattern.steps.map((row, rIdx) => {
              if (rIdx !== padId) return row;
              return row.map((v) => {
                if (v <= 0) return 0;
                const jitter = (Math.random() - 0.5) * 0.36;
                return Math.max(0.25, Math.min(1, Number((v + jitter).toFixed(2))));
              });
            }),
          },
        }),
        true
      );
      showBanner(`HUMANIZED S${padId + 1}`);
    },
    [showBanner, updateActiveGroupBank]
  );

  const handleQuantizePad = useCallback(
    (padId: number) => {
      updateActiveGroupBank(
        (bank) => ({
          ...bank,
          pattern: {
            ...bank.pattern,
            steps: bank.pattern.steps.map((row, rIdx) => {
              if (rIdx !== padId) return row;
              const next = [...row];
              if (stepGridSnap) {
                for (let i = 1; i < 16; i += 2) {
                  if (next[i] > 0 && next[i - 1] === 0) {
                    next[i - 1] = Number(((next[i] + 0.9) / 2).toFixed(2));
                    next[i] = 0;
                  }
                }
              }
              return next.map((v) =>
                v > 0 ? Math.max(0.25, Math.min(1, Number(((v + 0.9) / 2).toFixed(2)))) : 0
              );
            }),
          },
        }),
        true
      );
      showBanner(`QUANTIZED S${padId + 1}${stepGridSnap ? ' (GRID)' : ''}`);
    },
    [showBanner, stepGridSnap, updateActiveGroupBank]
  );

  const handleToggleGroupMute = useCallback(
    (gid: GroupId) => {
      updateTargetGroupBank(gid, (bank) => {
        const nextMuted = !bank.muted;
        showBanner(`GROUP ${gid} ${nextMuted ? 'MUTED' : 'UNMUTED'}`);
        return { ...bank, muted: nextMuted };
      });
    },
    [showBanner, updateTargetGroupBank]
  );

  const handleToggleGroupSolo = useCallback(
    (gid: GroupId) => {
      updateTargetGroupBank(gid, (bank) => {
        const nextSolo = !bank.solo;
        showBanner(`GROUP ${gid} SOLO ${nextSolo ? 'ON' : 'OFF'}`);
        return { ...bank, solo: nextSolo };
      });
    },
    [showBanner, updateTargetGroupBank]
  );

  const handleToggleLock = useCallback(() => {
    if (!lockSnapshot) {
      setLockSnapshot({ ...activeInvention.dspParams });
      showBanner('LOCK ON · SNAPSHOT SAVED');
    } else if (shiftActive) {
      setLockSnapshot({ ...activeInvention.dspParams });
      showBanner('LOCK SNAPSHOT UPDATED');
    } else {
      updateActiveInvention((inv) => ({
        ...inv,
        dspParams: { ...lockSnapshot },
      }));
      setLockSnapshot(null);
      showBanner('LOCK OFF · SNAPSHOT RESTORED');
    }
  }, [activeInvention.dspParams, lockSnapshot, shiftActive, showBanner, updateActiveInvention]);

  const handleSelectPadMode = useCallback(
    (nextMode: PadMode) => {
      const targetScreenMap: Record<PadMode, ScreenMode> = {
        kit: 'padmode',
        chromatic: 'keyboard',
        chords: 'chords',
        step: 'step',
        '16vel': 'padmode',
      };
      const targetScreen = targetScreenMap[nextMode];
      if (padMode === nextMode) {
        setScreenMode((prev) => (prev === targetScreen ? 'control' : targetScreen));
      } else {
        setPadMode(nextMode);
        setScreenMode(targetScreen);
        const modeNames: Record<PadMode, string> = {
          kit: 'PAD MODE',
          chromatic: 'KEYBOARD MODE',
          chords: 'CHORDS MODE',
          step: 'STEP MODE',
          '16vel': '16 VELOCITIES',
        };
        showBanner(modeNames[nextMode]);
      }
    },
    [padMode, showBanner]
  );

  const handleToggleNoteRepeat = useCallback(() => {
    if (shiftActive) {
      setArpEnabled((prev) => {
        const next = !prev;
        setNoteRepeat(next || noteRepeat);
        setScreenMode('repeat');
        showBanner(next ? 'ARP ON' : 'ARP OFF');
        return next;
      });
      return;
    }
    setNoteRepeat((prev) => {
      const next = !prev;
      setScreenMode(next ? 'repeat' : 'control');
      showBanner(next ? `NOTE REPEAT ON (${noteRepeatRate})` : 'NOTE REPEAT OFF');
      return next;
    });
  }, [noteRepeat, noteRepeatRate, shiftActive, showBanner]);

  const handleSelectTouchStripMode = useCallback(
    (mode: TouchStripMode) => {
      if (touchStripMode === mode) {
        setTouchStripActive((prev) => {
          const next = !prev;
          showBanner(next ? `TOUCH STRIP: ${mode.toUpperCase()}` : 'TOUCH STRIP OFF');
          return next;
        });
      } else {
        setTouchStripMode(mode);
        setTouchStripActive(true);
        showBanner(`TOUCH STRIP: ${mode.toUpperCase()}`);
      }
    },
    [showBanner, touchStripMode]
  );

  const handleUpdateStepPLock = useCallback(
    (padId: number, stepIdx: number, vel: number, pitch: number, prob: number) => {
      updateActiveGroupBank((bank) => {
        const curPitches =
          bank.pattern.pitches || Array.from({ length: 16 }, () => Array(16).fill(0));
        const curProbs =
          bank.pattern.probabilities || Array.from({ length: 16 }, () => Array(16).fill(100));
        return {
          ...bank,
          pattern: {
            steps: bank.pattern.steps.map((r, i) =>
              i === padId ? r.map((v, s) => (s === stepIdx ? Math.max(0, Math.min(1, vel)) : v)) : r
            ),
            pitches: curPitches.map((r, i) =>
              i === padId ? r.map((p, s) => (s === stepIdx ? Math.max(-24, Math.min(24, pitch)) : p)) : r
            ),
            probabilities: curProbs.map((r, i) =>
              i === padId ? r.map((pr, s) => (s === stepIdx ? Math.max(0, Math.min(100, prob)) : pr)) : r
            ),
          },
        };
      });
    },
    [updateActiveGroupBank]
  );

  const handleSelectScene = useCallback(
    (idx: number) => {
      const clamped = ((idx % 16) + 16) % 16;
      if (clamped === activeSceneIdx) return;
      updateActiveInvention((inv) => {
        const sceneMap = { ...(inv.scenePatterns || {}) };
        const outgoing: Partial<Record<GroupId, SequencerPattern>> = {
          ...(sceneMap[activeSceneIdx] || {}),
          [activeGroup]: {
            steps: inv.pattern.steps.map((r) => [...r]),
            pitches: inv.pattern.pitches?.map((r) => [...r]),
            probabilities: inv.pattern.probabilities?.map((r) => [...r]),
          },
        };
        sceneMap[activeSceneIdx] = outgoing;
        const incoming = sceneMap[clamped]?.[activeGroup];
        const nextPattern: SequencerPattern = incoming
          ? {
              steps: incoming.steps.map((r) => [...r]),
              pitches: incoming.pitches?.map((r) => [...r]),
              probabilities: incoming.probabilities?.map((r) => [...r]),
            }
          : {
              steps: inv.pattern.steps.map((r) => [...r]),
              pitches: inv.pattern.pitches?.map((r) => [...r]),
              probabilities: inv.pattern.probabilities?.map((r) => [...r]),
            };
        return {
          ...inv,
          pattern: nextPattern,
          scenePatterns: sceneMap,
        };
      });
      setSceneCount((c) => Math.max(c, clamped + 1));
      setActiveSceneIdx(clamped);
      showBanner(`SCENE ${clamped + 1}`);
    },
    [activeGroup, activeSceneIdx, showBanner, updateActiveInvention]
  );
  selectSceneRef.current = handleSelectScene;

  const handleCreateScene = useCallback(() => {
    setSceneCount((prev) => {
      const next = Math.min(16, prev + 1);
      const newIdx = next - 1;
      updateActiveInvention((inv) => {
        const sceneMap = { ...(inv.scenePatterns || {}) };
        sceneMap[activeSceneIdx] = {
          ...(sceneMap[activeSceneIdx] || {}),
          [activeGroup]: {
            steps: inv.pattern.steps.map((r) => [...r]),
            pitches: inv.pattern.pitches?.map((r) => [...r]),
            probabilities: inv.pattern.probabilities?.map((r) => [...r]),
          },
        };
        return { ...inv, scenePatterns: sceneMap };
      });
      setActiveSceneIdx(newIdx);
      showBanner(`CREATED SCENE ${next}`);
      return next;
    });
  }, [activeGroup, activeSceneIdx, showBanner, updateActiveInvention]);

  const handleDeleteScene = useCallback(() => {
    setSceneCount((prev) => {
      if (prev <= 1) return 1;
      const next = prev - 1;
      setActiveSceneIdx((idx) => Math.min(idx, next - 1));
      showBanner(`SCENE ${next} ACTIVE`);
      return next;
    });
  }, [showBanner]);

  const handleSaveSnapshot = useCallback(
    (slotIdx: number, forceOverwrite: boolean = false) => {
      setActiveSnapshotIdx(slotIdx);
      setSnapshots((prev) => {
        const existing = prev.find((s) => s.bank === snapshotBank && s.id === slotIdx);
        if (existing && !forceOverwrite) {
          updateActiveInvention((inv) => ({ ...inv, dspParams: { ...existing.params } }));
          showBanner(`RECALLED ${existing.name}`);
          return prev;
        }
        const entry: SnapshotSlot = {
          id: slotIdx,
          bank: snapshotBank,
          name: `Snap B${snapshotBank + 1}-${slotIdx + 1}`,
          params: { ...activeInvention.dspParams },
        };
        showBanner(`SAVED ${entry.name}`);
        return [...prev.filter((s) => !(s.bank === snapshotBank && s.id === slotIdx)), entry];
      });
    },
    [activeInvention.dspParams, showBanner, snapshotBank, updateActiveInvention]
  );

  const handleDeleteSnapshot = useCallback(
    (slotIdx: number) => {
      setSnapshots((prev) => prev.filter((s) => !(s.bank === snapshotBank && s.id === slotIdx)));
      showBanner(`DELETED SNAP ${slotIdx + 1}`);
    },
    [showBanner, snapshotBank]
  );

  const handleAssignMacro = useCallback(
    (macroIdx: number, paramKey: keyof DspParams, label: string, level: ControlScope) => {
      setMacroAssignments((prev) =>
        prev.map((m, i) => (i === macroIdx ? { ...m, paramKey, label, targetLevel: level } : m))
      );
      showBanner(`M${macroIdx + 1} -> ${label.toUpperCase()}`);
    },
    [showBanner]
  );

  const handleUpdateDspParam = useCallback(
    (key: keyof DspParams, value: number) => {
      updateActiveInvention((inv) => ({
        ...inv,
        dspParams: {
          ...inv.dspParams,
          [key]: value,
        },
      }));
    },
    [updateActiveInvention]
  );

  const handleUpdateBpm = useCallback(
    (bpm: number) => {
      updateActiveInvention((inv) => ({ ...inv, bpm }));
    },
    [updateActiveInvention]
  );

  const handleUpdateDisplayConfig = useCallback(
    (patch: Partial<DualDisplayConfig>) => {
      updateActiveInvention((inv) => ({
        ...inv,
        displayConfig: { ...inv.displayConfig, ...patch },
      }));
    },
    [updateActiveInvention]
  );

  const handleUpdatePad = useCallback(
    (padId: number, patch: Partial<PadConfig>) => {
      updateActiveGroupBank((bank) => ({
        ...bank,
        pads: bank.pads.map((p) => (p.id === padId ? { ...p, ...patch } : p)),
      }));
    },
    [updateActiveGroupBank]
  );

  const handleUpdateEncoder = useCallback(
    (encId: number, patch: Partial<EncoderConfig>) => {
      updateActiveInvention((inv) => ({
        ...inv,
        encoders: inv.encoders.map((e) =>
          e.id === encId ? { ...e, ...patch } : e
        ),
      }));
    },
    [updateActiveInvention]
  );

  const handleUpdatePluginConfig = useCallback(
    (patch: Partial<DspPluginConfig>) => {
      updateActiveInvention((inv) => ({
        ...inv,
        dspPlugin: { ...inv.dspPlugin, ...patch },
      }));
    },
    [updateActiveInvention]
  );

  // 1:1 EnhancementsPage.lua Actions (Buttons 1-8 & Tile selection)
  const handleSettingsAction = useCallback(
    (buttonIdx: number, tileIdx?: number) => {
      if (tileIdx !== undefined) {
        setNativeOs((prev) => ({
          ...prev,
          subPage: 'advanced',
          selectedFeatureIdx: tileIdx,
        }));
        return;
      }

      setNativeOs((prev) => {
        if (prev.subPage === 'unlock') {
          if (buttonIdx === 2 || buttonIdx === 8) {
            return {
              ...prev,
              unlocked: true,
              subPage: 'advanced',
              selectedFeatureIdx: 0,
              lastNotice: 'Advanced Features Unlocked',
            };
          }
          if (buttonIdx === 4) {
            setScreenMode('control');
          }
          return prev;
        }

        if (prev.subPage === 'vst-list') {
          if (buttonIdx === 4) {
            return { ...prev, subPage: 'advanced' };
          }
          return prev;
        }

        // subPage === 'advanced'
        if (buttonIdx === 4) {
          if (prev.selectedFeatureIdx !== 0) {
            return { ...prev, selectedFeatureIdx: 0 };
          }
          setScreenMode('control');
          return prev;
        }

        const sel = prev.selectedFeatureIdx;
        if (sel === 0) return prev;

        if (buttonIdx === 5) {
          // Toggle ON/OFF
          if (sel === 1) {
            const next = !prev.sshEnabled;
            const pwd = next
              ? Math.random().toString(36).slice(2, 10)
              : '';
            return {
              ...prev,
              sshEnabled: next,
              sshPassword: pwd,
              lastNotice: next
                ? `SSH ON · root@${pwd}`
                : 'SSH Access switched OFF',
            };
          }
          if (sel === 2) {
            const next = !prev.vstEnabled;
            return {
              ...prev,
              vstEnabled: next,
              lastNotice: next
                ? 'Custom VSTs ON (/ni/plugins/vst)'
                : 'Custom VSTs OFF',
            };
          }
          if (sel === 3) {
            const next = !prev.mcpEnabled;
            return {
              ...prev,
              mcpEnabled: next,
              lastNotice: next
                ? 'MCP Proxy ON (:3019 -> :3009)'
                : 'MCP Server OFF (port 3019 closed)',
            };
          }
          if (sel === 4) {
            const next = !prev.scriptsEnabled;
            return {
              ...prev,
              scriptsEnabled: next,
              lastNotice: next
                ? 'Custom Resources ON (Custom/3.7.3)'
                : 'Using Built-in/3.7.3',
            };
          }
        }

        if (buttonIdx === 6) {
          if (sel === 1 && prev.sshEnabled) {
            const pwd = Math.random().toString(36).slice(2, 10);
            return {
              ...prev,
              sshPassword: pwd,
              lastNotice: `New SSH Password: ${pwd}`,
            };
          }
          if (sel === 2 && prev.vstEnabled) {
            const activeVst = `${activeInvention.dspPlugin.pluginName}.vst3`;
            const list = prev.customVsts.includes(activeVst)
              ? prev.customVsts
              : [...prev.customVsts, activeVst];
            return {
              ...prev,
              customVsts: list,
              lastNotice: `RESCAN complete: ${list.length} plug-ins`,
            };
          }
          if (sel === 4 && prev.scriptsEnabled) {
            return {
              ...prev,
              lastNotice: 'RELOAD: Custom/3.7.3 Lua & stylesheets active',
            };
          }
        }

        if (buttonIdx === 7) {
          if (sel === 2 && prev.vstEnabled) {
            return { ...prev, subPage: 'vst-list' };
          }
          if (sel === 4) {
            return {
              ...prev,
              lastNotice:
                'EXPORT complete: Built-in/3.7.3 (~1,200 files)',
            };
          }
        }

        if (buttonIdx === 8 && sel === 4 && prev.scriptsEnabled) {
          return {
            ...prev,
            lastNotice: 'USE OLD: Copied previous Custom Resources',
          };
        }

        return prev;
      });
    },
    [activeInvention.dspPlugin.pluginName]
  );

  const handleStepSettingsSelection = useCallback((delta: number) => {
    setNativeOs((prev) => {
      if (prev.subPage !== 'advanced') return prev;
      const next = Math.max(0, Math.min(4, prev.selectedFeatureIdx + delta));
      return { ...prev, selectedFeatureIdx: next };
    });
  }, []);

  const handleSelectBrowserIndex = useCallback(
    (idx: number, load: boolean = false) => {
      const clamped = Math.max(0, Math.min(inventions.length - 1, idx));
      setBrowserIndex(clamped);
      if (load && inventions[clamped]) {
        setActiveId(inventions[clamped].id);
        setActiveGroup('A');
        setScreenMode('control');
        showBanner(`LOADED: ${inventions[clamped].name}`);
      }
    },
    [inventions, showBanner]
  );

  const handleToggleJogMode = useCallback(
    (target: Exclude<JogWheelMode, 'default'>) => {
      const effLevel: ControlScope =
        heldPadId !== null ? 'sound' : heldGroupId !== null ? 'group' : controlScope;
      const targetGrp = heldGroupId ?? activeGroup;
      const targetPadIdx = heldPadId ?? selectedPadId;

      setJogMode((prev) => {
        const next = prev === target ? 'default' : target;
        if (next === 'volume') {
          if (effLevel === 'master') {
            const v = Math.round(activeInvention.dspParams.masterVolume);
            showBanner(`VOLUME (MASTER): ${v}%`);
            showQuickEdit({ title: 'MASTER VOL', value: `${v}%`, level: 'master', mode: 'volume' });
          } else if (effLevel === 'group') {
            const gv = Math.round(
              (activeInvention.groupBanks?.[targetGrp]?.volume ?? 0.85) * 100
            );
            showBanner(`VOLUME (GROUP ${targetGrp}): ${gv}%`);
            showQuickEdit({ title: `GROUP ${targetGrp} VOL`, value: `${gv}%`, level: 'group', mode: 'volume' });
          } else {
            const p = activeInvention.pads[targetPadIdx] || activeInvention.pads[0];
            const sv = Math.round(p.gain * 100);
            showBanner(`VOLUME (P${p.id + 1} ${p.label}): ${sv}%`);
            showQuickEdit({ title: `SOUND VOL`, value: `${sv}%`, level: 'sound', mode: 'volume' });
          }
        } else if (next === 'swing') {
          const sw = Math.round(activeInvention.dspParams.swing);
          showBanner(`SWING: ${sw}%`);
          showQuickEdit({
            title: `${effLevel.toUpperCase()} SWING`,
            value: `${sw}%`,
            level: effLevel,
            mode: 'swing',
          });
        } else if (next === 'tempo') {
          if (effLevel === 'master') {
            showBanner(`TEMPO: ${activeInvention.bpm} BPM`);
            showQuickEdit({
              title: 'TEMPO',
              value: `${activeInvention.bpm.toFixed(2)} BPM`,
              level: 'master',
              mode: 'tempo',
            });
          } else if (effLevel === 'group') {
            showBanner(`GROUP ${targetGrp} TUNE`);
            showQuickEdit({ title: `GROUP ${targetGrp} TUNE`, value: '0.0 st', level: 'group', mode: 'tempo' });
          } else {
            const p = activeInvention.pads[targetPadIdx] || activeInvention.pads[0];
            const t = p.tuneSemis ?? 0;
            showBanner(`SOUND TUNE: ${t >= 0 ? '+' : ''}${t} ST`);
            showQuickEdit({
              title: 'SOUND TUNE',
              value: `${t >= 0 ? '+' : ''}${t} st`,
              level: 'sound',
              mode: 'tempo',
            });
          }
        } else {
          setQuickEditInfo(null);
          showBanner('4D WHEEL: DEFAULT');
        }
        return next;
      });
    },
    [
      activeGroup,
      activeInvention.bpm,
      activeInvention.dspParams.masterVolume,
      activeInvention.dspParams.swing,
      activeInvention.groupBanks,
      activeInvention.pads,
      controlScope,
      heldGroupId,
      heldPadId,
      selectedPadId,
      showBanner,
      showQuickEdit,
    ]
  );

  const handle4DRotate = useCallback(
    (delta: number, isWheelPressed: boolean = false) => {
      if (delta === 0) return;

      const fine = shiftActive || isWheelPressed;
      // QuickEdit priority: Held Pad > Held Group > focused controlScope (QuickEditBase.lua)
      const effLevel: ControlScope =
        heldPadId !== null ? 'sound' : heldGroupId !== null ? 'group' : controlScope;
      const targetGrp = heldGroupId ?? activeGroup;
      const targetPadIdx = heldPadId ?? selectedPadId;

      if (jogMode === 'volume') {
        if (effLevel === 'master') {
          const step = fine ? 1 : 3;
          const nextMaster = Math.max(
            0,
            Math.min(100, Math.round(activeInvention.dspParams.masterVolume + delta * step))
          );
          handleUpdateDspParam('masterVolume', nextMaster);
          showBanner(`MASTER VOLUME: ${nextMaster}%`);
          showQuickEdit({ title: 'MASTER VOL', value: `${nextMaster}%`, level: 'master', mode: 'volume' });
        } else if (effLevel === 'group') {
          const curVol =
            activeInvention.groupBanks?.[targetGrp]?.volume ?? 0.85;
          const step = fine ? 0.01 : 0.04;
          const nextVol = Math.max(
            0,
            Math.min(1, Number((curVol + delta * step).toFixed(2)))
          );
          updateTargetGroupBank(targetGrp, (bank) => ({
            ...bank,
            volume: nextVol,
          }));
          const pct = Math.round(nextVol * 100);
          showBanner(`GROUP ${targetGrp} VOL: ${pct}%`);
          showQuickEdit({ title: `GROUP ${targetGrp} VOL`, value: `${pct}%`, level: 'group', mode: 'volume' });
        } else {
          const curPad =
            activeInvention.pads[targetPadIdx] || activeInvention.pads[0];
          const step = fine ? 0.01 : 0.04;
          const nextGain = Math.max(
            0,
            Math.min(1, Number((curPad.gain + delta * step).toFixed(2)))
          );
          updateActiveGroupBank((bank) => ({
            ...bank,
            pads: bank.pads.map((p) =>
              p.id === targetPadIdx ? { ...p, gain: nextGain } : p
            ),
          }));
          const pct = Math.round(nextGain * 100);
          showBanner(`P${targetPadIdx + 1} (${curPad.label}) VOL: ${pct}%`);
          showQuickEdit({ title: 'SOUND VOL', value: `${pct}%`, level: 'sound', mode: 'volume' });
        }
        return;
      }

      if (jogMode === 'swing') {
        const step = fine ? 0.5 : 2;
        const nextSwing = Math.max(
          0,
          Math.min(65, Number((activeInvention.dspParams.swing + delta * step).toFixed(1)))
        );
        handleUpdateDspParam('swing', nextSwing);
        const valStr = `${nextSwing.toFixed(fine ? 1 : 0)}%`;
        showBanner(`SWING: ${valStr}`);
        showQuickEdit({
          title: `${effLevel.toUpperCase()} SWING`,
          value: valStr,
          level: effLevel,
          mode: 'swing',
        });
        return;
      }

      if (jogMode === 'tempo') {
        // QuickEditBase:onTuneTempoChange -> Master = Song BPM, Group = GroupTuneOffset all pads, Sound = Tune semitones
        if (effLevel === 'sound') {
          const curPad =
            activeInvention.pads[targetPadIdx] || activeInvention.pads[0];
          const step = fine ? 0.25 : 1;
          const nextTune = Math.max(
            -24,
            Math.min(24, Number(((curPad.tuneSemis ?? 0) + delta * step).toFixed(2)))
          );
          updateActiveGroupBank((bank) => ({
            ...bank,
            pads: bank.pads.map((p) =>
              p.id === targetPadIdx ? { ...p, tuneSemis: nextTune } : p
            ),
          }));
          const str = `${nextTune >= 0 ? '+' : ''}${nextTune} st`;
          showBanner(`P${targetPadIdx + 1} TUNE: ${str}`);
          showQuickEdit({ title: 'SOUND TUNE', value: str, level: 'sound', mode: 'tempo' });
          return;
        }
        if (effLevel === 'group') {
          const step = fine ? 0.25 : 1;
          let avgTune = 0;
          updateTargetGroupBank(targetGrp, (bank) => {
            const updatedPads = bank.pads.map((p) => {
              const t = Math.max(
                -24,
                Math.min(24, Number(((p.tuneSemis ?? 0) + delta * step).toFixed(2)))
              );
              avgTune += t;
              return { ...p, tuneSemis: t };
            });
            avgTune /= Math.max(1, updatedPads.length);
            return { ...bank, pads: updatedPads };
          });
          const str = `${avgTune >= 0 ? '+' : ''}${avgTune.toFixed(1)} st`;
          showBanner(`GROUP ${targetGrp} TUNE: ${str}`);
          showQuickEdit({ title: `GROUP ${targetGrp} TUNE`, value: str, level: 'group', mode: 'tempo' });
          return;
        }

        const step = fine ? 0.25 : 1;
        const nextBpm = Math.max(
          60,
          Math.min(190, Number((activeInvention.bpm + delta * step).toFixed(2)))
        );
        handleUpdateBpm(nextBpm);
        const str = `${nextBpm.toFixed(2)} BPM`;
        showBanner(`TEMPO: ${str}`);
        showQuickEdit({ title: 'TEMPO', value: str, level: 'master', mode: 'tempo' });
        return;
      }

      // MixerPageMK3:onWheel (Custom JogWheelMode inside MIXER -> direct Level or Pan control!)
      if (screenMode === 'mixer') {
        const isGroupFocus = effLevel === 'group';
        const isMasterFocus = effLevel === 'master';
        const step = fine ? 0.01 : 0.04;

        if (mixerParamMode === 'pan') {
          if (isGroupFocus) {
            const curPan = activeInvention.groupBanks?.[targetGrp]?.pan ?? 0;
            const nextPan = Math.max(-1, Math.min(1, Number((curPan + delta * step).toFixed(2))));
            updateTargetGroupBank(targetGrp, (bank) => ({ ...bank, pan: nextPan }));
            const panStr =
              Math.abs(nextPan) < 0.02
                ? 'C'
                : `${nextPan < 0 ? 'L' : 'R'}${Math.round(Math.abs(nextPan) * 100)}`;
            showBanner(`GROUP ${targetGrp} PAN: ${panStr}`);
            showQuickEdit({ title: `GROUP ${targetGrp} PAN`, value: panStr, level: 'group', mode: 'default' });
          } else {
            const curPad = activeInvention.pads[targetPadIdx] || activeInvention.pads[0];
            const curPan = curPad.pan ?? 0;
            const nextPan = Math.max(-1, Math.min(1, Number((curPan + delta * step).toFixed(2))));
            updateActiveGroupBank((bank) => ({
              ...bank,
              pads: bank.pads.map((p) => (p.id === targetPadIdx ? { ...p, pan: nextPan } : p)),
            }));
            const panStr =
              Math.abs(nextPan) < 0.02
                ? 'C'
                : `${nextPan < 0 ? 'L' : 'R'}${Math.round(Math.abs(nextPan) * 100)}`;
            showBanner(`S${targetPadIdx + 1} PAN: ${panStr}`);
            showQuickEdit({ title: `S${targetPadIdx + 1} PAN`, value: panStr, level: 'sound', mode: 'default' });
          }
          return;
        }

        if (isMasterFocus) {
          const nextMaster = Math.max(
            0,
            Math.min(100, Math.round(activeInvention.dspParams.masterVolume + delta * (fine ? 1 : 3)))
          );
          handleUpdateDspParam('masterVolume', nextMaster);
          showBanner(`MASTER VOL: ${nextMaster}%`);
          showQuickEdit({ title: 'MASTER VOL', value: `${nextMaster}%`, level: 'master', mode: 'volume' });
        } else if (isGroupFocus) {
          const curVol = activeInvention.groupBanks?.[targetGrp]?.volume ?? 0.85;
          const nextVol = Math.max(0, Math.min(1, Number((curVol + delta * step).toFixed(2))));
          updateTargetGroupBank(targetGrp, (bank) => ({ ...bank, volume: nextVol }));
          const pct = Math.round(nextVol * 100);
          showBanner(`GROUP ${targetGrp} VOL: ${pct}%`);
          showQuickEdit({ title: `GROUP ${targetGrp} VOL`, value: `${pct}%`, level: 'group', mode: 'volume' });
        } else {
          const curPad = activeInvention.pads[targetPadIdx] || activeInvention.pads[0];
          const nextGain = Math.max(0, Math.min(1, Number((curPad.gain + delta * step).toFixed(2))));
          updateActiveGroupBank((bank) => ({
            ...bank,
            pads: bank.pads.map((p) => (p.id === targetPadIdx ? { ...p, gain: nextGain } : p)),
          }));
          const pct = Math.round(nextGain * 100);
          showBanner(`S${targetPadIdx + 1} VOL: ${pct}%`);
          showQuickEdit({ title: `S${targetPadIdx + 1} VOL`, value: `${pct}%`, level: 'sound', mode: 'volume' });
        }
        return;
      }

      // StepPageModMK3: holding a Step pad + turning 4D wheel adjusts step velocity/pitch
      if (padMode === 'step' && heldPadId !== null) {
        handleModifyStepParam(selectedPadId, heldPadId, delta);
        return;
      }

      // Default 4D wheel rotation
      if (screenMode === 'browser') {
        handleSelectBrowserIndex(browserIndex + delta, false);
      } else if (screenMode === 'settings') {
        handleStepSettingsSelection(delta);
      } else if (shiftActive) {
        updateActiveGroupBank(
          (bank) => ({
            ...bank,
            pattern: {
              ...bank.pattern,
              steps: bank.pattern.steps.map((row, idx) => {
                if (idx !== selectedPadId) return row;
                return delta < 0
                  ? [...row.slice(1), row[0]]
                  : [row[row.length - 1], ...row.slice(0, -1)];
              }),
            },
          }),
          true
        );
        showBanner(`NUDGE ${delta < 0 ? '<' : '>'}`);
      } else {
        setSelectedPadId((p) => (p + delta + 16) % 16);
      }
    },
    [
      activeGroup,
      activeInvention.bpm,
      activeInvention.dspParams.masterVolume,
      activeInvention.dspParams.swing,
      activeInvention.groupBanks,
      activeInvention.pads,
      browserIndex,
      controlScope,
      handleModifyStepParam,
      handleSelectBrowserIndex,
      handleStepSettingsSelection,
      handleUpdateBpm,
      handleUpdateDspParam,
      heldGroupId,
      heldPadId,
      jogMode,
      mixerParamMode,
      padMode,
      screenMode,
      selectedPadId,
      shiftActive,
      showBanner,
      showQuickEdit,
      updateActiveGroupBank,
      updateTargetGroupBank,
    ]
  );

  const handleConnectMidi = useCallback(async () => {
    const nav = navigator as Navigator & {
      requestMIDIAccess?: () => Promise<{
        inputs: Map<
          string,
          {
            name?: string;
            onmidimessage: ((ev: { data: Uint8Array }) => void) | null;
          }
        >;
      }>;
    };

    if (!nav.requestMIDIAccess) {
      setMidiStatus('MIDI: Unsupported browser');
      return;
    }

    try {
      const access = await nav.requestMIDIAccess();
      const inputs = Array.from(access.inputs.values());
      if (inputs.length === 0) {
        setMidiStatus('MIDI: No device');
        return;
      }

      inputs.forEach((input) => {
        input.onmidimessage = (msg) => {
          if (!msg.data || msg.data.length < 3) return;
          const status = msg.data[0];
          const data1 = msg.data[1];
          const data2 = msg.data[2];
          const cmd = status & 0xf0;
          if (cmd === 0x90 && data2 > 0) {
            const matchedPad =
              inventionRef.current.pads.find((p) => p.midiNote === data1) ||
              inventionRef.current.pads[data1 % 16];
            if (matchedPad) {
              handleTriggerPad(matchedPad.id, data2 / 127);
            }
          }
          if (cmd === 0xb0) {
            const enc = inventionRef.current.encoders.find(
              (e) => e.midiCc === data1
            );
            if (enc) {
              const norm = data2 / 127;
              const nextVal =
                enc.curve === 'log' && enc.min > 0
                  ? enc.min * Math.pow(enc.max / enc.min, norm)
                  : enc.min + norm * (enc.max - enc.min);
              handleUpdateDspParam(enc.paramKey, nextVal);
            }
          }
        };
      });

      const firstName = inputs[0]?.name || 'USB MIDI';
      setMidiStatus(`MIDI: ${firstName}`);
    } catch {
      setMidiStatus('MIDI: Denied');
    }
  }, [handleTriggerPad, handleUpdateDspParam]);

  const handleExecuteLocalMcp = useCallback(
    (payload: Record<string, unknown>) => {
      const method = String(payload.method || '');
      const id = payload.id ?? 1;
      const inv = inventionRef.current;

      if (method === 'tools/list') {
        return {
          ok: true,
          response: {
            jsonrpc: '2.0',
            id,
            result: {
              tools: [
                {
                  name: 'get_project',
                  description: 'Inspect current project name, BPM, and plugin chain',
                },
                { name: 'set_tempo', description: 'Set BPM and swing percentage' },
                { name: 'start_transport', description: 'Start pattern playback' },
                { name: 'stop_transport', description: 'Stop pattern playback' },
                {
                  name: 'add_notes',
                  description: 'Write notes or Bjorklund pattern on a pad sound',
                },
                {
                  name: 'set_parameters',
                  description: 'Update synth cutoff, resonance, fmIndex, and delay',
                },
                {
                  name: 'get_hardware_screenshot',
                  description: 'Inspect 960x272 Display A+B state',
                },
                {
                  name: 'get_performance',
                  description: 'Read audio CPU load and buffer overloads',
                },
                {
                  name: 'reload_hardware_scripts',
                  description: 'Hot-reload Custom Resources Lua & stylesheets',
                },
                {
                  name: 'trigger_pad',
                  description: 'Audition a pad voice with velocity',
                },
              ],
            },
          },
        };
      }

      if (method === 'tools/call') {
        const params = (payload.params || {}) as Record<string, unknown>;
        const toolName = String(params.name || '');
        const args = (params.arguments || {}) as Record<string, unknown>;

        if (toolName === 'get_project') {
          return {
            ok: true,
            response: {
              jsonrpc: '2.0',
              id,
              result: {
                name: inv.name,
                bpm: inv.bpm,
                swing: inv.dspParams.swing,
                masterVolume: inv.dspParams.masterVolume,
                plugin: `${inv.dspPlugin.pluginName}.vst3`,
                isPlaying,
                activeGroup,
              },
            },
          };
        }

        if (toolName === 'start_transport') {
          setIsPlaying(true);
          return {
            ok: true,
            response: { jsonrpc: '2.0', id, result: { playing: true } },
          };
        }

        if (toolName === 'stop_transport') {
          setIsPlaying(false);
          setCurrentStep(0);
          return {
            ok: true,
            response: { jsonrpc: '2.0', id, result: { playing: false } },
          };
        }

        if (toolName === 'set_tempo') {
          const bpm = Math.max(60, Math.min(190, Number(args.bpm ?? 126)));
          const swing = Math.max(
            0,
            Math.min(65, Number(args.swing ?? inv.dspParams.swing))
          );
          handleUpdateBpm(bpm);
          handleUpdateDspParam('swing', swing);
          return {
            ok: true,
            response: { jsonrpc: '2.0', id, result: { applied: { bpm, swing } } },
          };
        }

        if (toolName === 'add_notes' || toolName === 'program_euclidean') {
          const padIdx = Math.max(0, Math.min(15, Number(args.padIndex ?? 0)));
          const pulses = Math.max(1, Math.min(16, Number(args.pulses ?? 5)));
          const steps = Math.max(1, Math.min(16, Number(args.steps ?? 16)));
          const rotation = Number(args.rotation ?? 0);
          handleApplyEuclidean(padIdx, pulses, steps, rotation);
          setSelectedPadId(padIdx);
          return {
            ok: true,
            response: {
              jsonrpc: '2.0',
              id,
              result: {
                padIndex: padIdx,
                euclidean: `E(${pulses},${steps}) rot ${rotation}`,
              },
            },
          };
        }

        if (toolName === 'set_parameters' || toolName === 'set_dsp_macro') {
          if (args.cutoff !== undefined)
            handleUpdateDspParam('cutoff', Number(args.cutoff));
          if (args.resonance !== undefined)
            handleUpdateDspParam('resonance', Number(args.resonance));
          if (args.fmIndex !== undefined)
            handleUpdateDspParam('fmIndex', Number(args.fmIndex));
          if (args.delayFeedback !== undefined)
            handleUpdateDspParam('delayFeedback', Number(args.delayFeedback));
          return {
            ok: true,
            response: { jsonrpc: '2.0', id, result: { updatedDsp: args } },
          };
        }

        if (toolName === 'trigger_pad') {
          const padIdx = Math.max(0, Math.min(15, Number(args.padIndex ?? 0)));
          const vel = Math.max(0.1, Math.min(1, Number(args.velocity ?? 0.9)));
          handleTriggerPad(padIdx, vel);
          setSelectedPadId(padIdx);
          return {
            ok: true,
            response: {
              jsonrpc: '2.0',
              id,
              result: { triggeredPad: padIdx, velocity: vel },
            },
          };
        }

        if (
          toolName === 'get_hardware_screenshot' ||
          toolName === 'draw_display_banner'
        ) {
          const text = String(
            args.banner || args.text || 'MCP REMOTE SESSION · PORT 3019 ACTIVE'
          );
          showBanner(text);
          return {
            ok: true,
            response: {
              jsonrpc: '2.0',
              id,
              result: {
                resolution: '960x272',
                screenMode,
                leftHeader: inv.displayConfig.leftHeader,
                rightHeader: inv.displayConfig.rightHeader,
                renderedBanner: text,
              },
            },
          };
        }

        if (toolName === 'get_performance') {
          const activeVoices = inv.pads.filter((p) => !p.muted).length;
          return {
            ok: true,
            response: {
              jsonrpc: '2.0',
              id,
              result: {
                cpuPercent: isPlaying ? Math.min(48, 12 + activeVoices) : 4,
                overloads: 0,
                sampleRate: 44100,
                platform: 'mas-x86_64 (Atom E3940)',
              },
            },
          };
        }

        if (toolName === 'reload_hardware_scripts') {
          showBanner('CUSTOM RESOURCES RELOADED');
          return {
            ok: true,
            response: {
              jsonrpc: '2.0',
              id,
              result: {
                reloaded: true,
                target: 'Custom/<version>/Scripts + Stylesheets',
              },
            },
          };
        }
      }

      return {
        ok: false,
        response: {
          jsonrpc: '2.0',
          id,
          error: { code: -32601, message: `Unsupported method: ${method}` },
        },
      };
    },
    [
      activeGroup,
      handleApplyEuclidean,
      handleTriggerPad,
      handleUpdateBpm,
      handleUpdateDspParam,
      isPlaying,
      screenMode,
      showBanner,
    ]
  );

  const handleCreateInvention = () => {
    const template = STARTER_INVENTIONS[0];
    const id = `inv-${Date.now()}`;
    const created: MaschineInvention = {
      ...template,
      id,
      name: `Lab Invention ${inventions.length + 1}`,
      subtitle: 'Custom Maschine+ Lab patch & sequencer project',
      updatedAt: new Date().toISOString().slice(0, 10),
      dspParams: { ...template.dspParams, masterVolume: 15 },
      pattern: {
        steps: template.pattern.steps.map((r) => [...r]),
      },
    };
    setInventions((prev) => [created, ...prev]);
    setActiveId(id);
    setActiveGroup('A');
  };

  const handleDuplicateInvention = () => {
    const id = `inv-${Date.now()}`;
    const clone: MaschineInvention = {
      ...JSON.parse(JSON.stringify(activeInvention)),
      id,
      name: `${activeInvention.name} Copy`,
      updatedAt: new Date().toISOString().slice(0, 10),
    };
    setInventions((prev) => [clone, ...prev]);
    setActiveId(id);
    setActiveGroup('A');
  };

  const handleDeleteInvention = (idToDelete: string) => {
    if (inventions.length <= 1) return;
    const next = inventions.filter((i) => i.id !== idToDelete);
    setInventions(next);
    if (activeId === idToDelete) {
      setActiveId(next[0].id);
      setActiveGroup('A');
    }
  };

  const handleAuditionChord = () => {
    maschineEngine.triggerPad(
      activeInvention.pads[12] || activeInvention.pads[0],
      0.92
    );
    setTimeout(() => {
      maschineEngine.triggerPad(
        activeInvention.pads[10] || activeInvention.pads[0],
        0.78
      );
    }, 140);
  };

  const handleToggleChecklist = (id: string) => {
    setChecklist((prev) =>
      prev.map((item) =>
        item.id === id ? { ...item, completed: !item.completed } : item
      )
    );
  };

  // --- STARFISH on Maschine+ Simulation Handlers (matches starfish_mplus.py) ---
  const appendStarfishLog = useCallback((prev: StarfishState, line: string): string[] => {
    return [...prev.consoleLog.slice(-6), line];
  }, []);

  const clearStarfishFileHold = useCallback(() => {
    if (starfishFileHoldTimerRef.current !== null) {
      window.clearInterval(starfishFileHoldTimerRef.current);
      starfishFileHoldTimerRef.current = null;
    }
    setStarfishState((prev) =>
      prev.fileHoldProgress === 0 ? prev : { ...prev, fileHoldProgress: 0 }
    );
  }, []);

  const clearStarfishCountIn = useCallback(() => {
    if (starfishCountInTimerRef.current !== null) {
      window.clearInterval(starfishCountInTimerRef.current);
      starfishCountInTimerRef.current = null;
    }
    setStarfishState((prev) =>
      prev.recCountInLeft === 0 ? prev : { ...prev, recCountInLeft: 0 }
    );
  }, []);

  const clearStarfishRecHold = useCallback(() => {
    if (starfishRecHoldTimerRef.current !== null) {
      window.clearInterval(starfishRecHoldTimerRef.current);
      starfishRecHoldTimerRef.current = null;
    }
    setStarfishState((prev) =>
      prev.recHoldProgress === 0 ? prev : { ...prev, recHoldProgress: 0 }
    );
  }, []);

  const dismissStarfishBoot = useCallback(() => {
    const s = starfishStateRef.current;
    if (starfishBootTimerRef.current !== null) {
      window.clearTimeout(starfishBootTimerRef.current);
      starfishBootTimerRef.current = null;
    }
    if (s.bootUntilMs > 0) {
      maschineEngine.stopStarfishBootJingle();
      setStarfishState((prev) =>
        prev.bootUntilMs > 0 ? { ...prev, bootStartMs: null, bootUntilMs: 0 } : prev
      );
    }
  }, []);

  const exitStarfish = useCallback(() => {
    clearStarfishFileHold();
    clearStarfishRecHold();
    clearStarfishCountIn();
    if (starfishBootTimerRef.current !== null) {
      window.clearTimeout(starfishBootTimerRef.current);
      starfishBootTimerRef.current = null;
    }
    if (starfishEngineHudTimerRef.current !== null) {
      window.clearTimeout(starfishEngineHudTimerRef.current);
      starfishEngineHudTimerRef.current = null;
    }
    maschineEngine.stopAllStarfishNotes();
    setStarfishActiveKeys({});
    setStarfishState((prev) => ({
      ...prev,
      seqPlaying: false,
      seqRecording: false,
      recArmed: false,
      recCountInLeft: 0,
      fileHoldProgress: 0,
      recHoldProgress: 0,
      bootStartMs: null,
      bootUntilMs: 0,
      engineHudText: null,
      engineHudUntilMs: 0,
      consoleLog: [...prev.consoleLog.slice(-6), 'FILE held: quitting back to Maschine+'],
    }));
    setStarfishActive(false);
    showBanner('EXITED STARFISH');
  }, [clearStarfishFileHold, clearStarfishRecHold, clearStarfishCountIn]);

  const handleToggleStarfish = useCallback(() => {
    if (starfishActive) {
      exitStarfish();
    } else {
      setIsPlaying(false);
      setIsRecording(false);
      const now = Date.now();
      const mascotIdx = Math.floor(Math.random() * 6);
      const weatherIdx = Math.floor(Math.random() * 4);
      const jingleIdx = Math.floor(Math.random() * 6);
      const curPatch = starfishStateRef.current.patch;
      setStarfishActive(true);
      setStarfishState((prev) => ({
        ...prev,
        fileHoldProgress: 0,
        bootStartMs: now,
        bootUntilMs: now + STARFISH_BOOT_SPLASH_MS,
        bootMascotIdx: mascotIdx,
        bootWeatherIdx: weatherIdx,
        bootJingleIdx: jingleIdx,
        bootPresetName: prev.patch.name,
        consoleLog: [
          ...prev.consoleLog.slice(-5),
          `Boot: ${STARFISH_MASCOT_TITLES[mascotIdx]} | ${STARFISH_WEATHER_NAMES[weatherIdx]} | ${STARFISH_JINGLE_NAMES[jingleIdx]}`,
        ],
      }));
      maschineEngine.playStarfishBootJingle(jingleIdx, curPatch);
      if (starfishBootTimerRef.current !== null) {
        window.clearTimeout(starfishBootTimerRef.current);
      }
      starfishBootTimerRef.current = window.setTimeout(() => {
        starfishBootTimerRef.current = null;
        setStarfishState((prev) => ({ ...prev, bootStartMs: null, bootUntilMs: 0 }));
      }, STARFISH_BOOT_SPLASH_MS + 40);
      showBanner('STARFISH ACTIVE — HOLD FILE 2s TO QUIT');
    }
  }, [starfishActive, exitStarfish]);

  const handleStarfishFileHoldStart = useCallback(() => {
    clearStarfishFileHold();
    starfishFileHoldStartRef.current = performance.now();
    starfishFileHoldTimerRef.current = window.setInterval(() => {
      const elapsed = performance.now() - starfishFileHoldStartRef.current;
      const progress = Math.min(1, elapsed / 2000);
      if (progress >= 1) {
        exitStarfish();
      } else {
        setStarfishState((prev) => ({ ...prev, fileHoldProgress: progress }));
      }
    }, 60);
  }, [clearStarfishFileHold, exitStarfish]);

  const handleStarfishRecClear = useCallback(() => {
    clearStarfishCountIn();
    clearStarfishRecHold();
    const s = starfishStateRef.current;
    if (s.page === 'SEQ') {
      setStarfishState((prev) => ({
        ...prev,
        recHoldProgress: 0,
        seqRecording: false,
        recArmed: false,
        drumVoices: prev.drumVoices.map((v) => ({
          ...v,
          eucHits: 0,
          steps: Array(16).fill(false),
        })),
        consoleLog: appendStarfishLog(prev, 'REC HOLD: cleared all SEQ drum lanes'),
      }));
      showBanner('SEQ DRUMS CLEARED');
    } else {
      maschineEngine.stopAllStarfishNotes();
      setStarfishActiveKeys({});
      setStarfishState((prev) => ({
        ...prev,
        recHoldProgress: 0,
        seqRecording: false,
        recArmed: false,
        seqSteps: Array(prev.seqLength).fill(null),
        arpHeldPads: [],
        arpLatchedPads: [],
        arpLastPlayedPad: null,
        consoleLog: appendStarfishLog(prev, 'REC HOLD: cleared synth recording & latched ARP'),
      }));
      showBanner('SYNTH REC CLEARED');
    }
  }, [appendStarfishLog, clearStarfishCountIn, clearStarfishRecHold]);

  const handleStarfishRecHoldStart = useCallback(() => {
    clearStarfishRecHold();
    starfishRecHoldFiredRef.current = false;
    starfishRecHoldStartRef.current = performance.now();
    starfishRecHoldTimerRef.current = window.setInterval(() => {
      const elapsed = performance.now() - starfishRecHoldStartRef.current;
      const progress = Math.min(1, elapsed / 1000);
      if (progress >= 1) {
        starfishRecHoldFiredRef.current = true;
        handleStarfishRecClear();
      } else {
        setStarfishState((prev) => ({ ...prev, recHoldProgress: progress }));
      }
    }, 50);
  }, [clearStarfishRecHold, handleStarfishRecClear]);

  const handleStarfishRecHoldEnd = useCallback((triggerTap: boolean) => {
    const wasHolding = starfishRecHoldTimerRef.current !== null;
    const alreadyFired = starfishRecHoldFiredRef.current;
    clearStarfishRecHold();
    starfishRecHoldFiredRef.current = false;
    if (triggerTap && wasHolding && !alreadyFired) {
      handleStarfishToggleRec();
    }
  }, [clearStarfishRecHold]);

  const handleStarfishPage = useCallback((page: StarfishPage) => {
    dismissStarfishBoot();
    setStarfishState((prev) => {
      const pageList = STARFISH_PAGE_NAMES[page] || [page];
      const samePage = prev.page === page;
      const nextSub = samePage ? (prev.subPage + 1) % pageList.length : 0;
      const pageTitle = pageList[nextSub] || page;
      const badge = pageList.length > 1 ? ` ${nextSub + 1}/${pageList.length}` : '';
      const nextPadMode: StarfishPadPlayMode =
        page === 'SEQ' ? 'drums' : prev.padPlayMode === 'drums' ? 'keys' : prev.padPlayMode;
      return {
        ...prev,
        page,
        subPage: nextSub,
        padPlayMode: nextPadMode,
        consoleLog: appendStarfishLog(prev, `${page}${badge} -> ${pageTitle}`),
      };
    });
  }, [appendStarfishLog, dismissStarfishBoot]);

  const handleStarfishOctave = useCallback((delta: number) => {
    dismissStarfishBoot();
    setStarfishState((prev) => {
      const nextOct = Math.max(-2, Math.min(2, prev.octave + delta));
      return {
        ...prev,
        octave: nextOct,
        consoleLog: appendStarfishLog(prev, `octave -> ${nextOct >= 0 ? '+' : ''}${nextOct}`),
      };
    });
  }, [appendStarfishLog, dismissStarfishBoot]);

  const handleStarfishHomePress = useCallback(() => {
    dismissStarfishBoot();
    setStarfishState((prev) => {
      // If on another menu, jump back to HOME (preserving active HOME sub-page).
      // Pressing HOME while already on HOME cycles 1/3 PATCH PERF -> 2/3 PATCH STAGE -> 3/3 GLOBAL MIX.
      const nextHomeSub = prev.page === 'HOME' ? (prev.homeSubPage + 1) % 3 : prev.homeSubPage;
      return {
        ...prev,
        page: 'HOME',
        subPage: 0,
        homeSubPage: nextHomeSub,
        consoleLog: appendStarfishLog(
          prev,
          `HOME ${nextHomeSub + 1}/3 -> ${HOME_PAGE_NAMES[nextHomeSub]}`
        ),
      };
    });
  }, [appendStarfishLog]);

  const handleStarfishSavePress = useCallback(() => {
    setStarfishState((prev) => ({
      ...prev,
      page: 'SAVE',
      subPage: 0,
      consoleLog: appendStarfishLog(prev, `SAVE: Bank X`),
    }));
  }, [appendStarfishLog]);

  const handleStarfishMemoriseRecall = useCallback(() => {
    setStarfishState((prev) => {
      if (!prev.memorisedPatch) {
        showBanner('STARFISH: MEMORISED');
        return {
          ...prev,
          memorisedPatch: { ...prev.patch },
          memoriseStatus: 'MEMORISED',
          consoleLog: appendStarfishLog(prev, `MEMORISED: ${prev.patch.name}`),
        };
      }
      const restored = { ...prev.memorisedPatch };
      showBanner('STARFISH: RECALLED');
      return {
        ...prev,
        patch: restored,
        memorisedPatch: null,
        memoriseStatus: 'RECALLED',
        consoleLog: appendStarfishLog(prev, `RECALLED: ${restored.name}`),
      };
    });
  }, [appendStarfishLog]);

  const handleStarfishOpenBank = useCallback(() => {
    setStarfishState((prev) => ({
      ...prev,
      page: 'BANK',
      pendingBankIdx: prev.bankIdx,
      consoleLog: appendStarfishLog(prev, 'BROWSER: select bank (4D push confirm)'),
    }));
  }, [appendStarfishLog]);

  const handleStarfishOpenPreset = useCallback(() => {
    setStarfishState((prev) => ({
      ...prev,
      page: 'PRESET',
      pendingPresetIdx: prev.presetIdx,
      consoleLog: appendStarfishLog(prev, 'SAMPLING: select preset (4D push confirm)'),
    }));
  }, [appendStarfishLog]);

  const handleStarfishToggleStem = useCallback((stem: 'synth' | 'arp' | 'chord' | 'drums') => {
    setStarfishState((prev) => {
      const nextMutes = { ...prev.stemMutes, [stem]: !prev.stemMutes[stem] };
      return {
        ...prev,
        stemMutes: nextMutes,
        consoleLog: appendStarfishLog(prev, `stem ${stem.toUpperCase()}: ${nextMutes[stem] ? 'MUTE' : 'ON'}`),
      };
    });
  }, [appendStarfishLog]);

  const handleStarfishSetPadPlayMode = useCallback((mode: StarfishPadPlayMode) => {
    setStarfishState((prev) => {
      const toggled =
        (mode === 'patterns' && prev.padPlayMode === 'patterns') ||
        (mode === 'snapshots' && prev.padPlayMode === 'snapshots')
          ? prev.page === 'SEQ'
            ? 'drums'
            : 'keys'
          : mode;
      const nextPage: StarfishPage =
        toggled === 'drums'
          ? 'SEQ'
          : toggled === 'keys' && prev.page === 'SEQ'
          ? 'HOME'
          : prev.page;
      const modeLabel =
        toggled === 'drums'
          ? 'PAD MODE: DRUM STEP SEQ'
          : toggled === 'keys'
          ? 'KEYBOARD: SYNTH KEYS'
          : toggled === 'patterns'
          ? 'PATTERN: P1–P8 GROOVES · K1–K8 KITS'
          : 'SCENE: RECALL S1–S8 · STORE S1–S8';
      showBanner(modeLabel);
      return {
        ...prev,
        padPlayMode: toggled,
        page: nextPage,
        subPage: toggled === 'drums' ? prev.subPage : 0,
        consoleLog: appendStarfishLog(prev, modeLabel),
      };
    });
  }, [appendStarfishLog, showBanner]);

  const handleStarfishToggleArp = useCallback((toggleLatch = false) => {
    setStarfishState((prev) => {
      if (toggleLatch) {
        const nextLatch = !prev.arpLatch;
        showBanner(`ARP LATCH: ${nextLatch ? 'ON' : 'OFF'}`);
        return {
          ...prev,
          arpLatch: nextLatch,
          arpEnabled: nextLatch ? true : prev.arpEnabled,
          arpLatchedPads: nextLatch ? prev.arpLatchedPads : [],
          arpLastPlayedPad: nextLatch ? prev.arpLastPlayedPad : null,
          consoleLog: appendStarfishLog(prev, `ARP LATCH -> ${nextLatch ? 'ON' : 'OFF'}`),
        };
      }
      const nextOn = !prev.arpEnabled;
      showBanner(`ARP: ${nextOn ? `${ARP_MODE_NAMES[prev.arpMode]} ON` : 'OFF'}`);
      return {
        ...prev,
        arpEnabled: nextOn,
        page: nextOn ? 'ARP' : prev.page,
        subPage: nextOn ? 0 : prev.subPage,
        arpLastPlayedPad: nextOn ? prev.arpLastPlayedPad : null,
        consoleLog: appendStarfishLog(prev, `NOTE REPEAT -> ARP ${nextOn ? 'ON' : 'OFF'}`),
      };
    });
  }, [appendStarfishLog, showBanner]);

  const handleStarfishCycleArpMode = useCallback(() => {
    setStarfishState((prev) => {
      const nextMode = (prev.arpMode + 1) % ARP_MODE_NAMES.length;
      const label = ARP_MODE_NAMES[nextMode] || 'UP';
      showBanner(`ARP MODE: ${label}`);
      return {
        ...prev,
        arpEnabled: true,
        arpMode: nextMode,
        page: 'ARP',
        subPage: 0,
        consoleLog: appendStarfishLog(prev, `EVENTS -> ARP MODE ${label}`),
      };
    });
  }, [appendStarfishLog, showBanner]);

  const handleStarfishCycleChords = useCallback(() => {
    setStarfishState((prev) => {
      if (!prev.chordsEnabled) {
        const nextChord = prev.gloChord === 0 ? 3 : prev.gloChord; // Default to TRIAD when turning on
        showBanner(`CHORDS: ${GLO_CHORD_NAMES[nextChord]}`);
        return {
          ...prev,
          chordsEnabled: true,
          gloChord: nextChord,
          consoleLog: appendStarfishLog(prev, `CHORDS ON -> ${GLO_CHORD_NAMES[nextChord]}`),
        };
      }
      const nextChord = (prev.gloChord + 1) % GLO_CHORD_NAMES.length;
      const stillOn = nextChord > 0;
      showBanner(stillOn ? `CHORDS: ${GLO_CHORD_NAMES[nextChord]}` : 'CHORDS: OFF');
      return {
        ...prev,
        chordsEnabled: stillOn,
        gloChord: nextChord,
        consoleLog: appendStarfishLog(prev, `CHORDS -> ${GLO_CHORD_NAMES[nextChord]}`),
      };
    });
  }, [appendStarfishLog, showBanner]);

  const handleStarfishLoadDrumPattern = useCallback((idx: number) => {
    const pIdx = Math.max(0, Math.min(STARFISH_DRUM_PATTERNS.length - 1, idx));
    const preset = STARFISH_DRUM_PATTERNS[pIdx];
    const s = starfishStateRef.current;
    if (!s.stemMutes.drums && s.drmLvl > 0) {
      maschineEngine.triggerStarfishDrum('kick', s.drumKitIdx, Math.max(0.28, s.drmLvl / 100));
    }
    showBanner(`PATTERN ${preset.id}: ${preset.name}`);
    setStarfishState((prev) => ({
      ...prev,
      drumPatternIdx: pIdx,
      drumVoices: prev.drumVoices.map((v, vIdx) => {
        const row = preset.grid[vIdx] || [];
        const steps = Array.from({ length: 16 }, (_, stepI) => Boolean(row[stepI]));
        return {
          ...v,
          steps,
          eucHits: steps.filter(Boolean).length,
          eucRotate: 0,
        };
      }),
      consoleLog: appendStarfishLog(prev, `PATTERN ${preset.id}: ${preset.name} loaded`),
    }));
  }, [appendStarfishLog, showBanner]);

  const handleStarfishSelectDrumKit = useCallback((kitIdx: number) => {
    const kIdx = Math.max(0, Math.min(DRUM_KIT_NAMES.length - 1, kitIdx));
    const s = starfishStateRef.current;
    if (!s.stemMutes.drums && s.drmLvl > 0) {
      const lvl = Math.max(0.32, s.drmLvl / 100);
      maschineEngine.triggerStarfishDrum('kick', kIdx, lvl);
      window.setTimeout(() => maschineEngine.triggerStarfishDrum('hat', kIdx, lvl * 0.85), 85);
      window.setTimeout(() => maschineEngine.triggerStarfishDrum('clap', kIdx, lvl * 0.9), 170);
    }
    showBanner(`KIT K${kIdx + 1}: ${DRUM_KIT_NAMES[kIdx]}`);
    setStarfishState((prev) => ({
      ...prev,
      drumKitIdx: kIdx,
      consoleLog: appendStarfishLog(prev, `KIT -> K${kIdx + 1} ${DRUM_KIT_NAMES[kIdx]}`),
    }));
  }, [appendStarfishLog, showBanner]);

  const handleStarfishMutatePattern = useCallback(() => {
    setStarfishState((prev) => {
      const targetVoice = prev.seqDrumVoice;
      const voices = prev.drumVoices.map((v, i) => {
        if (i !== targetVoice && Math.random() > 0.35) return v;
        const deltaHits = Math.random() > 0.5 ? 1 : -1;
        const nextHits = i === 0
          ? Math.max(2, Math.min(8, v.eucHits + deltaHits))
          : Math.max(0, Math.min(12, v.eucHits + deltaHits));
        const nextRot = (v.eucRotate + (i === 0 ? 0 : 1 + Math.floor(Math.random() * 3))) % 16;
        return {
          ...v,
          eucHits: nextHits,
          eucRotate: nextRot,
          steps: generateEuclideanSteps(nextHits, nextRot, 16),
        };
      });
      showBanner('VARIATION: GROOVE MUTATED');
      return {
        ...prev,
        drumVoices: voices,
        consoleLog: appendStarfishLog(prev, 'VARIATION -> mutated Euclidean groove'),
      };
    });
  }, [appendStarfishLog, showBanner]);

  const handleStarfishQuickSave = useCallback((advanceSlot = false) => {
    setStarfishState((prev) => {
      const nextSlot = advanceSlot ? (prev.saveSlot + 1) % 8 : prev.saveSlot;
      const nextSlots = [...prev.savedSlots];
      nextSlots[nextSlot] = { ...prev.patch, bank: 'X' };
      showBanner(`SAVED TO USER X${nextSlot + 1}`);
      return {
        ...prev,
        saveSlot: nextSlot,
        savedSlots: nextSlots,
        page: 'SAVE',
        subPage: 0,
        consoleLog: appendStarfishLog(prev, `DUPLICATE -> saved ${prev.patch.name} to X${nextSlot + 1}`),
      };
    });
  }, [appendStarfishLog, showBanner]);

  const handleStarfishSoloDrums = useCallback(() => {
    setStarfishState((prev) => {
      const drumsSoloed = prev.stemMutes.synth && prev.stemMutes.arp && prev.stemMutes.chord && !prev.stemMutes.drums;
      const nextMutes = drumsSoloed
        ? { synth: false, arp: false, chord: false, drums: false }
        : { synth: true, arp: true, chord: true, drums: false };
      showBanner(drumsSoloed ? 'SOLO OFF: ALL STEMS' : 'SOLO: DRUMS ONLY');
      return {
        ...prev,
        stemMutes: nextMutes,
        consoleLog: appendStarfishLog(prev, drumsSoloed ? 'SOLO off -> all stems ON' : 'SOLO -> drums isolated'),
      };
    });
  }, [appendStarfishLog, showBanner]);

  const handleStarfishStop = useCallback(() => {
    clearStarfishCountIn();
    maschineEngine.stopAllStarfishNotes();
    setStarfishActiveKeys({});
    const cur = starfishStateRef.current;
    const hadArpActive = cur.arpHeldPads.length > 0 || cur.arpLatchedPads.length > 0;
    const wasRunning = cur.seqPlaying || cur.seqRecording || cur.recArmed || hadArpActive;
    const disarmArp = !wasRunning && cur.arpEnabled;
    setStarfishState((prev) => ({
      ...prev,
      seqPlaying: false,
      seqRecording: false,
      recArmed: false,
      seqStepIdx: 0,
      arpHeldPads: [],
      arpLatchedPads: [],
      arpLastPlayedPad: null,
      arpStepCounter: 0,
      arpEnabled: disarmArp ? false : prev.arpEnabled,
      consoleLog: appendStarfishLog(
        prev,
        disarmArp
          ? 'transport: STOP (arp disarmed)'
          : hadArpActive
          ? 'transport: STOP (reset to 1.1, arp stopped)'
          : 'transport: STOP (reset to 1.1)'
      ),
    }));
    showBanner(
      disarmArp
        ? 'STARFISH: ARP OFF'
        : hadArpActive
        ? 'STOPPED · ARP CLEARED'
        : 'STARFISH: STOPPED'
    );
  }, [appendStarfishLog, clearStarfishCountIn, showBanner]);

  const handleStarfishRestart = useCallback(() => {
    setStarfishState((prev) => ({
      ...prev,
      seqStepIdx: 0,
      consoleLog: appendStarfishLog(prev, 'transport: RESTART -> bar 1 beat 1'),
    }));
    showBanner('RESTART: BAR 1 BEAT 1');
  }, [appendStarfishLog, showBanner]);

  const handleStarfishErase = useCallback(() => {
    setStarfishState((prev) => {
      if (prev.page === 'SEQ' || prev.padPlayMode === 'drums') {
        const vName = DRUM_VOICE_NAMES[prev.seqDrumVoice] || 'BD';
        showBanner(`ERASED ${vName} LANE`);
        return {
          ...prev,
          drumVoices: prev.drumVoices.map((v, i) =>
            i === prev.seqDrumVoice ? { ...v, eucHits: 0, steps: Array(16).fill(false) } : v
          ),
          consoleLog: appendStarfishLog(prev, `ERASE -> cleared ${vName} lane`),
        };
      }
      showBanner('ERASED SYNTH SEQ');
      return {
        ...prev,
        seqSteps: Array(prev.seqLength).fill(null),
        arpLatchedPads: [],
        arpLastPlayedPad: null,
        consoleLog: appendStarfishLog(prev, 'ERASE -> cleared synth steps'),
      };
    });
  }, [appendStarfishLog, showBanner]);

  const handleStarfishToggleMetro = useCallback(() => {
    setStarfishState((prev) => {
      const nextMetro = !prev.recMetro;
      showBanner(`METRONOME: ${nextMetro ? 'ON' : 'OFF'}`);
      return {
        ...prev,
        recMetro: nextMetro,
        consoleLog: appendStarfishLog(prev, `METRO -> ${nextMetro ? 'ON' : 'OFF'}`),
      };
    });
  }, [appendStarfishLog, showBanner]);

  const starfishTapRef = useRef<number[]>([]);
  const handleStarfishTapTempo = useCallback(() => {
    const now = performance.now();
    const recent = [...starfishTapRef.current, now].filter((t) => now - t < 2500);
    starfishTapRef.current = recent;
    if (recent.length >= 2) {
      let sum = 0;
      for (let i = 1; i < recent.length; i++) sum += recent[i] - recent[i - 1];
      const nextBpm = Math.max(60, Math.min(190, Math.round(60000 / (sum / (recent.length - 1)))));
      showBanner(`TEMPO: ${nextBpm} BPM`);
      setStarfishState((prev) => ({
        ...prev,
        seqBpm: nextBpm,
        consoleLog: appendStarfishLog(prev, `TAP -> ${nextBpm} BPM`),
      }));
    } else {
      showBanner(`TAP AGAIN (${starfishStateRef.current.seqBpm} BPM)`);
    }
  }, [appendStarfishLog, showBanner]);

  const handleStarfishOpenMixer = useCallback(() => {
    setStarfishState((prev) => ({
      ...prev,
      page: 'GLO',
      subPage: 2,
      consoleLog: appendStarfishLog(prev, 'MIXER -> GLO 3/3 SYSTEM MIX'),
    }));
  }, [appendStarfishLog]);

  const handleStarfishToggleBrowser = useCallback(() => {
    const s = starfishStateRef.current;
    if (s.browserOpen) {
      setStarfishState((prev) => ({
        ...prev,
        browserOpen: false,
        browserEditingHeading: false,
        browserBackup: null,
      }));
      return;
    }
    setStarfishState((prev) => ({
      ...prev,
      browserOpen: true,
      browserCursor: prev.presetIdx,
      browserEditingHeading: false,
      browserBackup: {
        bankIdx: prev.bankIdx,
        presetIdx: prev.presetIdx,
        engineIdx: prev.engineIdx,
        patch: { ...prev.patch },
      },
      consoleLog: appendStarfishLog(prev, 'BROWSER opened (4D turn/click · < cancel)'),
    }));
  }, [appendStarfishLog]);

  const handleStarfishSwingNudge = useCallback(() => {
    setStarfishState((prev) => {
      const nextSwing = prev.seqSwing >= 70 ? 50 : Math.min(75, Math.round(prev.seqSwing + 5));
      showBanner(`SWING: ${nextSwing}%`);
      return {
        ...prev,
        seqSwing: nextSwing,
        consoleLog: appendStarfishLog(prev, `SWING -> ${nextSwing}%`),
      };
    });
  }, [appendStarfishLog, showBanner]);

  const handleStarfishTouchStrip = useCallback((norm: number) => {
    const mode = touchStripMode;
    setStarfishState((prev) => {
      const patch = { ...prev.patch };
      if (mode === 'perform') {
        patch.f1Cutoff = 40 * Math.pow(12500 / 40, norm);
      } else if (mode === 'pitch') {
        patch.detune = norm * 100;
      } else if (mode === 'mod') {
        patch.shimmer = norm * 100;
        patch.cloud = Math.min(100, norm * 100);
      } else {
        const padIdx = Math.min(15, Math.floor(norm * 16));
        const midi = getWhiteKeyMidi(padIdx, prev.octave);
        maschineEngine.triggerStarfishNote(300 + padIdx, midi, 0.85, patch, 0.28);
        return { ...prev, lastKeyPad: padIdx, lastKeyMidi: midi };
      }
      return { ...prev, patch };
    });
  }, [touchStripMode]);

  const handleStarfishSelectDelta = useCallback((delta: number) => {
    const step = delta >= 0 ? 1 : -1;
    const prev = starfishStateRef.current;

    // Exact starfish_mplus.py behavior: turning does nothing until you click,
    // except on SEQ (drum voice) and SAVE (slot cursor).
    if (!prev.browserOpen) {
      if (prev.page === 'SEQ') {
        const nextVoice = (prev.seqDrumVoice + step + DRUM_VOICE_NAMES.length) % DRUM_VOICE_NAMES.length;
        const synthMap: ('kick' | 'clap' | 'hat' | 'perc')[] = ['kick', 'clap', 'hat', 'hat', 'clap', 'perc', 'hat', 'clap'];
        if (!prev.stemMutes.drums && prev.drmLvl > 0) {
          const vLvl = (prev.drumVoices[nextVoice]?.level ?? 85) / 100;
          maschineEngine.triggerStarfishDrum(synthMap[nextVoice] || 'kick', prev.drumKitIdx, Math.max(0.2, (prev.drmLvl / 100) * vLvl));
        }
        setStarfishState((curr) => ({
          ...curr,
          seqDrumVoice: nextVoice,
          consoleLog: appendStarfishLog(curr, `drum voice -> ${DRUM_VOICE_NAMES[nextVoice]}`),
        }));
        return;
      }
      if (prev.page === 'SAVE') {
        setStarfishState((curr) => {
          const nextSlot = (curr.saveSlot + step + 8) % 8;
          return {
            ...curr,
            saveSlot: nextSlot,
            consoleLog: appendStarfishLog(curr, `save slot -> X${nextSlot + 1}`),
          };
        });
        return;
      }
      return;
    }

    // Preset Browser is OPEN on the Right Display
    if (prev.browserEditingHeading && prev.browserCursor === -1) {
      // Editing BANK heading
      const nextBank = (prev.bankIdx + step + STARFISH_BANKS.length) % STARFISH_BANKS.length;
      const bank = STARFISH_BANKS[nextBank];
      const list = getPresetsForBank(bank.id, prev.savedSlots);
      const preview = { ...list[0] };
      const midi = getWhiteKeyMidi(0, prev.octave);
      maschineEngine.triggerStarfishNote(98, midi, 0.78 * (prev.synthLvl / 100), preview, 0.28);
      setStarfishState((curr) => ({
        ...curr,
        bankIdx: nextBank,
        pendingBankIdx: nextBank,
        presetIdx: 0,
        pendingPresetIdx: 0,
        patch: preview,
        consoleLog: appendStarfishLog(curr, `browser bank -> ${bank.id} (${bank.name})`),
      }));
      return;
    }

    if (prev.browserEditingHeading && prev.browserCursor === -2) {
      // Editing ENGINE heading using exact Starfish OSC_ORDER
      const curOrderPos = Math.max(0, STARFISH_OSC_ORDER.indexOf((prev.patch.oscWave % 6) as 0 | 1 | 2 | 3 | 4 | 5));
      const nextOrderPos = (curOrderPos + step + STARFISH_OSC_ORDER.length) % STARFISH_OSC_ORDER.length;
      const nextOsc = STARFISH_OSC_ORDER[nextOrderPos];
      const midi = getWhiteKeyMidi(0, prev.octave);
      const previewPatch = { ...prev.patch, oscWave: nextOsc, oscSync: nextOsc === 4 };
      maschineEngine.triggerStarfishNote(98, midi, 0.78 * (prev.synthLvl / 100), previewPatch, 0.28);
      setStarfishState((curr) => ({
        ...curr,
        engineIdx: nextOsc,
        patch: previewPatch,
        consoleLog: appendStarfishLog(curr, `browser engine -> ${STARFISH_ENGINES[nextOsc]}`),
      }));
      return;
    }

    // Moving cursor across ENGINE (-2), BANK (-1), and presets (0..N-1)
    const activeBank = STARFISH_BANKS[prev.bankIdx] || STARFISH_BANKS[0];
    const list = getPresetsForBank(activeBank.id, prev.savedSlots);
    // Turning encoder up (-1 in list) moves toward headings; support natural wheel/drag sign
    const nextCursor = Math.max(-2, Math.min(list.length - 1, prev.browserCursor - step));
    if (nextCursor >= 0) {
      const preview = { ...list[nextCursor] };
      const midi = getWhiteKeyMidi(0, prev.octave);
      maschineEngine.triggerStarfishNote(98, midi, 0.78 * (prev.synthLvl / 100), preview, 0.28);
      setStarfishState((curr) => ({
        ...curr,
        browserCursor: nextCursor,
        presetIdx: nextCursor,
        pendingPresetIdx: nextCursor,
        patch: preview,
        consoleLog: appendStarfishLog(curr, `preview ${activeBank.id}:${nextCursor + 1} ${preview.name}`),
      }));
    } else {
      setStarfishState((curr) => ({
        ...curr,
        browserCursor: nextCursor,
        browserEditingHeading: false,
        consoleLog: appendStarfishLog(curr, `browser heading -> ${nextCursor === -2 ? 'ENGINE' : 'BANK'}`),
      }));
    }
  }, [appendStarfishLog]);

  const handleStarfishSelectPush = useCallback(() => {
    const s = starfishStateRef.current;

    if (!s.browserOpen && s.page === 'SAVE') {
      const action = SAVE_ACTION_NAMES[s.saveAction] || 'SAVE';
      setStarfishState((prev) => {
        const nextSlots = [...prev.savedSlots];
        if (action === 'SAVE') {
          nextSlots[prev.saveSlot] = { ...prev.patch, bank: 'X' };
          return {
            ...prev,
            savedSlots: nextSlots,
            consoleLog: appendStarfishLog(prev, `saved ${prev.patch.name} -> X${prev.saveSlot + 1}`),
          };
        }
        if (action === 'LOAD' && nextSlots[prev.saveSlot]) {
          return {
            ...prev,
            patch: { ...nextSlots[prev.saveSlot]! },
            consoleLog: appendStarfishLog(prev, `loaded X${prev.saveSlot + 1}: ${nextSlots[prev.saveSlot]!.name}`),
          };
        }
        const initPatch = { ...STARFISH_PRESETS[0] };
        return {
          ...prev,
          bankIdx: 0,
          presetIdx: 0,
          pendingPresetIdx: 0,
          patch: initPatch,
          consoleLog: appendStarfishLog(prev, `init patch loaded`),
        };
      });
      return;
    }

    if (!s.browserOpen) {
      // CLICK opens the Preset Browser on the Right Display & backs up current sound (edits and all)
      setStarfishState((prev) => ({
        ...prev,
        browserOpen: true,
        browserCursor: prev.presetIdx,
        browserEditingHeading: false,
        browserBackup: {
          bankIdx: prev.bankIdx,
          presetIdx: prev.presetIdx,
          engineIdx: prev.engineIdx,
          patch: { ...prev.patch },
        },
        consoleLog: appendStarfishLog(prev, `browser open (turn preview · < cancel)`),
      }));
      return;
    }

    // Browser is open: click on heading toggles editing; click on preset keeps it and closes
    if (s.browserCursor === -1 || s.browserCursor === -2) {
      setStarfishState((prev) => ({
        ...prev,
        browserEditingHeading: !prev.browserEditingHeading,
        consoleLog: appendStarfishLog(
          prev,
          `${prev.browserCursor === -2 ? 'ENGINE' : 'BANK'} ${!prev.browserEditingHeading ? 'editing' : 'done'}`
        ),
      }));
      return;
    }

    const bank = STARFISH_BANKS[s.bankIdx] || STARFISH_BANKS[0];
    const list = getPresetsForBank(bank.id, s.savedSlots);
    const chosenIdx = Math.max(0, Math.min(list.length - 1, s.browserCursor));
    const chosen = list[chosenIdx] || list[0];
    showBanner(`KEPT ${bank.id}:${chosenIdx + 1} ${chosen.name}`);
    setStarfishState((prev) => ({
      ...prev,
      presetIdx: chosenIdx,
      pendingPresetIdx: chosenIdx,
      patch: { ...chosen },
      browserOpen: false,
      browserEditingHeading: false,
      browserBackup: null,
      consoleLog: appendStarfishLog(prev, `kept ${bank.id}:${chosenIdx + 1} ${chosen.name}`),
    }));
  }, [appendStarfishLog]);

  const handleStarfishBrowserCancel = useCallback(() => {
    const s = starfishStateRef.current;
    if (!s.browserOpen) return;
    const backup = s.browserBackup;
    showBanner('BROWSER CANCELLED · RESTORED');
    setStarfishState((prev) => ({
      ...prev,
      bankIdx: backup ? backup.bankIdx : prev.bankIdx,
      pendingBankIdx: backup ? backup.bankIdx : prev.pendingBankIdx,
      presetIdx: backup ? backup.presetIdx : prev.presetIdx,
      pendingPresetIdx: backup ? backup.presetIdx : prev.pendingPresetIdx,
      engineIdx: backup ? backup.engineIdx : prev.engineIdx,
      patch: backup ? { ...backup.patch } : prev.patch,
      browserOpen: false,
      browserEditingHeading: false,
      browserBackup: null,
      consoleLog: appendStarfishLog(prev, `browser cancelled -> previous sound restored`),
    }));
  }, [appendStarfishLog]);

  const handleStarfishNavTilt = useCallback((dir: 'up' | 'down' | 'left' | 'right') => {
    dismissStarfishBoot();
    const s = starfishStateRef.current;

    const cycleOscEngine = (step: number) => {
      const curOrderPos = Math.max(0, STARFISH_OSC_ORDER.indexOf((s.patch.oscWave % 6) as 0 | 1 | 2 | 3 | 4 | 5));
      const nextOrderPos = (curOrderPos + step + STARFISH_OSC_ORDER.length) % STARFISH_OSC_ORDER.length;
      const nextOsc = STARFISH_OSC_ORDER[nextOrderPos];
      const nextName = STARFISH_ENGINES[nextOsc];
      const previewPatch = { ...s.patch, oscWave: nextOsc, oscSync: nextOsc === 4 };
      if (!s.seqPlaying || s.browserOpen) {
        const midi = getWhiteKeyMidi(0, s.octave);
        maschineEngine.triggerStarfishNote(98, midi, 0.72 * (s.synthLvl / 100), previewPatch, 0.26);
      }
      if (starfishEngineHudTimerRef.current !== null) {
        window.clearTimeout(starfishEngineHudTimerRef.current);
      }
      const hudUntil = Date.now() + 1400;
      starfishEngineHudTimerRef.current = window.setTimeout(() => {
        starfishEngineHudTimerRef.current = null;
        setStarfishState((curr) => ({ ...curr, engineHudText: null, engineHudUntilMs: 0 }));
      }, 1450);
      setStarfishState((curr) => ({
        ...curr,
        engineIdx: nextOsc,
        patch: previewPatch,
        engineHudText: nextName,
        engineHudUntilMs: hudUntil,
        consoleLog: appendStarfishLog(curr, `ALGO engine -> ${nextName}`),
      }));
    };

    if (s.browserOpen) {
      if (dir === 'left' || dir === 'right') {
        const step = dir === 'right' ? 1 : -1;
        const nextBank = (s.bankIdx + step + STARFISH_BANKS.length) % STARFISH_BANKS.length;
        const bank = STARFISH_BANKS[nextBank];
        const list = getPresetsForBank(bank.id, s.savedSlots);
        const preview = { ...list[0] };
        const midi = getWhiteKeyMidi(0, s.octave);
        maschineEngine.triggerStarfishNote(98, midi, 0.78 * (s.synthLvl / 100), preview, 0.28);
        setStarfishState((curr) => ({
          ...curr,
          bankIdx: nextBank,
          pendingBankIdx: nextBank,
          presetIdx: 0,
          pendingPresetIdx: 0,
          browserCursor: 0,
          browserEditingHeading: false,
          patch: preview,
          consoleLog: appendStarfishLog(curr, `tilt bank -> ${bank.id} (${bank.name})`),
        }));
      } else {
        cycleOscEngine(dir === 'up' ? 1 : -1);
      }
      return;
    }

    if (s.page === 'SEQ') {
      if (dir === 'left' || dir === 'right') {
        const step = dir === 'right' ? 1 : -1;
        const nextKit = (s.drumKitIdx + step + DRUM_KIT_NAMES.length) % DRUM_KIT_NAMES.length;
        if (!s.stemMutes.drums && s.drmLvl > 0) {
          maschineEngine.triggerStarfishDrum('kick', nextKit, Math.max(0.25, s.drmLvl / 100));
        }
        setStarfishState((curr) => ({
          ...curr,
          drumKitIdx: nextKit,
          consoleLog: appendStarfishLog(curr, `drum kit -> K${nextKit + 1} ${DRUM_KIT_NAMES[nextKit]}`),
        }));
      } else {
        const step = dir === 'up' ? 5 : -5;
        const nextBus = Math.max(0, Math.min(100, s.seqDrumBus + step));
        setStarfishState((curr) => ({
          ...curr,
          seqDrumBus: nextBus,
          drmLvl: nextBus,
          consoleLog: appendStarfishLog(curr, `drum bus -> ${nextBus}%`),
        }));
      }
      return;
    }

    // All synth pages (matching FM-1's dedicated ALGO encoder!): 4D Tilt Up/Down cycles oscillator engine!
    if (dir === 'up' || dir === 'down') {
      cycleOscEngine(dir === 'up' ? 1 : -1);
    }
  }, [appendStarfishLog, dismissStarfishBoot]);

  const handleStarfishDrumVoiceSelect = useCallback((voiceIdx: number) => {
    const idx = Math.max(0, Math.min(DRUM_VOICE_NAMES.length - 1, voiceIdx));
    const s = starfishStateRef.current;
    const synthMap: ('kick' | 'clap' | 'hat' | 'perc')[] = ['kick', 'clap', 'hat', 'hat', 'clap', 'perc', 'hat', 'clap'];
    if (!s.stemMutes.drums && s.drmLvl > 0) {
      const vLvl = (s.drumVoices[idx]?.level ?? 85) / 100;
      maschineEngine.triggerStarfishDrum(synthMap[idx] || 'kick', s.drumKitIdx, Math.max(0.22, (s.drmLvl / 100) * vLvl));
    }
    setStarfishState((curr) => ({
      ...curr,
      page: 'SEQ',
      seqDrumVoice: idx,
      consoleLog: appendStarfishLog(curr, `drum picker -> ${DRUM_VOICE_NAMES[idx]}`),
    }));
  }, [appendStarfishLog]);

  const handleStarfishKnobChange = useCallback((knobIdx: number, value: number) => {
    dismissStarfishBoot();
    setStarfishState((prev) => {
      const patch = { ...prev.patch };
      const next = { ...prev, patch };

      // K5-K8 -> disabled on SEQ full-screen 8-track drum grid;
      // otherwise universal music-reactive Visual Art Kit (Display B)
      // K5 = ART KIT (0..9 + 10=AUTO), K6 = INTENS (0..99 + 100=AUTO), K7 = HUE (0..99 + 100=AUTO), K8 = CHAOS (0..99 + 100=AUTO)
      const seqRightActive = prev.page === 'SEQ' && !prev.browserOpen && prev.drumAddonEnabled;
      if (knobIdx >= 4) {
        if (seqRightActive) return prev;
        if (knobIdx === 4) {
          const nextScene = Math.max(0, Math.min(VIS_AUTO_SCENE_IDX, Math.round(value)));
          if (nextScene !== prev.visPalette) {
            next.consoleLog = appendStarfishLog(
              prev,
              nextScene >= VIS_AUTO_SCENE_IDX
                ? 'ART KIT -> AUTO (SLOW MORPH)'
                : `ART KIT -> ${STARFISH_VIS_PALETTES[nextScene].title}`
            );
          }
          next.visPalette = nextScene;
        } else if (knobIdx === 5) {
          next.visMorph = Math.max(0, Math.min(100, value));
        } else if (knobIdx === 6) {
          next.visSpin = Math.max(0, Math.min(100, value));
        } else if (knobIdx === 7) {
          next.visSeed = Math.max(0, Math.min(100, value));
        }
        return next;
      }

      // K1-K4 -> open page's active sub-page (Display A)
      const activeSub = getActiveSubPageIdx(prev);
      const targetSub = activeSub;
      const localIdx = knobIdx;

      switch (prev.page) {
        case 'FX':
          if (targetSub === 1) {
            // FX 2/3: DLY & SAT
            if (localIdx === 0) patch.delay = value;
            else if (localIdx === 1) patch.feedback = Math.max(0, Math.min(95, value));
            else if (localIdx === 2) patch.spaceEra = Math.max(0, Math.min(4, Math.round(value)));
            else if (localIdx === 3) {
              const sm = Math.max(0, Math.min(SAT_NAMES.length - 1, Math.round(value)));
              patch.satMode = sm;
              next.satEnabled = sm !== 3;
            }
          } else if (targetSub === 2) {
            // FX 3/3: TRANCE GATE
            if (localIdx === 0) patch.gateShape = Math.max(0, Math.min(11, Math.round(value)));
            else if (localIdx === 1) patch.gateDepth = Math.max(0, Math.min(100, value));
            else if (localIdx === 2) patch.gateSmooth = Math.max(0, Math.min(90, value));
            else if (localIdx === 3) patch.gateRate = Math.max(0, Math.min(3, Math.round(value)));
          } else {
            // FX 1/3: FX RACK
            if (localIdx === 0) patch.shimmer = value;
            else if (localIdx === 1) patch.cloud = value;
            else if (localIdx === 2) {
              const dt = Math.max(5, Math.min(106, Math.round(value)));
              patch.delayTime = dt;
              patch.dlySync = dt > 100 ? (dt - 101) % 6 : patch.dlySync;
            } else if (localIdx === 3) patch.reverb = value;
          }
          break;
        case 'SEL':
          if (targetSub === 1) {
            // SEL 2/2: FILTER MOD
            if (localIdx === 0) patch.filterEnvAmt = Math.max(-100, Math.min(100, value));
            else if (localIdx === 1) patch.fKeyfollow = Math.max(0, Math.min(100, value));
            else if (localIdx === 2) patch.f2EnvAmt = Math.max(-100, Math.min(100, value));
            else if (localIdx === 3) patch.velSens = Math.max(0, Math.min(100, value));
          } else {
            // SEL 1/2: FILTER ARCH
            if (localIdx === 0) patch.f1Type = Math.max(0, Math.min(3, Math.round(value)));
            else if (localIdx === 1) patch.filterRoute = Math.max(0, Math.min(2, Math.round(value)));
            else if (localIdx === 2) patch.f2Type = Math.max(0, Math.min(3, Math.round(value)));
            else if (localIdx === 3) patch.fBalance = Math.max(0, Math.min(100, value));
          }
          break;
        case 'EDIT':
          if (targetSub === 1) {
            // EDIT 2/3: SUB & NOI
            if (localIdx === 0) patch.subLevel = Math.max(0, Math.min(100, value));
            else if (localIdx === 1) patch.subWave = Math.max(0, Math.min(2, Math.round(value)));
            else if (localIdx === 2) patch.noiseLevel = Math.max(0, Math.min(100, value));
            else if (localIdx === 3) patch.ringMod = Math.max(0, Math.min(100, value));
          } else if (targetSub === 2) {
            // EDIT 3/3: SYNC & DRV
            if (localIdx === 0) patch.oscSync = Math.round(value) === 1;
            else if (localIdx === 1) patch.fmAmt = Math.max(0, Math.min(100, value));
            else if (localIdx === 2) patch.uniPan = Math.max(0, Math.min(100, value));
            else if (localIdx === 3) patch.drive = Math.max(0, Math.min(100, value));
          } else {
            // EDIT 1/3: OSC & UNI
            if (localIdx === 0) patch.oscBal = Math.max(0, Math.min(100, value));
            else if (localIdx === 1) patch.osc2Semi = Math.max(-24, Math.min(24, Math.round(value)));
            else if (localIdx === 2) {
              if (patch.oscWave === 2 || patch.oscWave === 5) {
                patch.pulseWidth = Math.max(0, Math.min(100, value));
              } else {
                patch.spread = Math.max(0, Math.min(100, value));
                patch.detune = Math.max(0, Math.min(100, value));
              }
            } else if (localIdx === 3) patch.unison = Math.max(1, Math.min(5, Math.round(value)));
          }
          break;
        case 'ENV':
          if (targetSub === 1) {
            // ENV 2/2: FILTER ENV
            if (localIdx === 0) patch.fAttack = value;
            else if (localIdx === 1) patch.fDecay = value;
            else if (localIdx === 2) patch.fSustain = value;
            else if (localIdx === 3) patch.fRelease = value;
          } else {
            // ENV 1/2: AMP ENV
            if (localIdx === 0) patch.attack = value;
            else if (localIdx === 1) patch.decay = value;
            else if (localIdx === 2) patch.sustain = value;
            else if (localIdx === 3) patch.release = value;
          }
          break;
        case 'LFO':
          if (targetSub === 1) {
            // LFO 2/3: LFO 2 MATRIX
            if (localIdx === 0) patch.lfo2Rate = Math.max(0.1, Math.min(20, value));
            else if (localIdx === 1) patch.lfo2Depth = Math.max(0, Math.min(100, value));
            else if (localIdx === 2) patch.lfo2Target = Math.max(0, Math.min(15, Math.round(value)));
            else if (localIdx === 3) patch.lfo2Wave = Math.max(0, Math.min(3, Math.round(value)));
          } else if (targetSub === 2) {
            // LFO 3/3: SWARM & DET
            if (localIdx === 0) patch.swarmDepth = Math.max(0, Math.min(100, value));
            else if (localIdx === 1) patch.swarmRate = Math.max(1, Math.min(80, Math.round(value)));
            else if (localIdx === 2) patch.glide = Math.max(0, Math.min(85, value));
            else if (localIdx === 3) patch.detune = Math.max(0, Math.min(100, value));
          } else {
            // LFO 1/3: LFO 1 MATRIX
            if (localIdx === 0) patch.lfoRate = Math.max(0.1, Math.min(20, value));
            else if (localIdx === 1) {
              patch.lfoDepth = Math.max(0, Math.min(100, value));
              patch.lfoEnabled = patch.lfoDepth > 0;
            } else if (localIdx === 2) patch.lfoTarget = Math.max(0, Math.min(15, Math.round(value)));
            else if (localIdx === 3) patch.lfoWave = Math.max(0, Math.min(3, Math.round(value)));
          }
          break;
        case 'BANK':
        case 'PRESET':
          if (localIdx === 0) {
            const bIdx = Math.max(0, Math.min(STARFISH_BANKS.length - 1, Math.round(value)));
            const bank = STARFISH_BANKS[bIdx];
            const list = getPresetsForBank(bank.id, prev.savedSlots);
            next.bankIdx = bIdx;
            next.pendingBankIdx = bIdx;
            next.presetIdx = 0;
            next.pendingPresetIdx = 0;
            next.patch = { ...list[0] };
            return next;
          }
          if (localIdx === 1) {
            const bank = STARFISH_BANKS[prev.bankIdx] || STARFISH_BANKS[0];
            const list = getPresetsForBank(bank.id, prev.savedSlots);
            const pIdx = Math.max(0, Math.min(list.length - 1, Math.round(value)));
            next.presetIdx = pIdx;
            next.pendingPresetIdx = pIdx;
            next.patch = { ...list[pIdx] };
            return next;
          }
          if (localIdx === 2) {
            next.octave = Math.max(-2, Math.min(2, Math.round(value)));
          } else {
            const engIdx = Math.max(0, Math.min(STARFISH_ENGINES.length - 1, Math.round(value)));
            next.engineIdx = engIdx;
            patch.oscWave = engIdx % STARFISH_ENGINES.length;
          }
          break;
        case 'ARP':
          if (targetSub === 1) {
            // ARP 2/3: ARP GROOVE
            if (localIdx === 0) next.arpOctaves = Math.max(1, Math.min(4, Math.round(value)));
            else if (localIdx === 1) next.arpDensity = Math.max(10, Math.min(100, value));
            else if (localIdx === 2) next.arpGate = Math.max(20, Math.min(95, value));
            else if (localIdx === 3) next.arpAccent = Math.max(0, Math.min(100, value));
          } else if (targetSub === 2) {
            // ARP 3/3: PROGRESSIONS
            if (localIdx === 0) next.progStyle = Math.max(0, Math.min(PROG_STYLES.length - 1, Math.round(value)));
            else if (localIdx === 1) next.progBars = Math.max(4, Math.min(16, Math.round(value)));
            else if (localIdx === 2) next.progVoicing = Math.max(0, Math.min(3, Math.round(value)));
            else if (localIdx === 3) next.progMode = Math.max(0, Math.min(2, Math.round(value)));
          } else {
            // ARP 1/3: ARP SETUP
            if (localIdx === 0) {
              const on = Math.round(value) === 1;
              next.arpEnabled = on;
              if (!on) next.arpLastPlayedPad = null;
            } else if (localIdx === 1) {
              const latchOn = Math.round(value) === 1;
              next.arpLatch = latchOn;
              if (!latchOn) {
                next.arpLatchedPads = [];
                next.arpLastPlayedPad = null;
              }
            } else if (localIdx === 2) next.arpMode = Math.max(0, Math.min(ARP_MODE_NAMES.length - 1, Math.round(value)));
            else if (localIdx === 3) next.arpRate = Math.max(0, Math.min(ARP_RATE_NAMES.length - 1, Math.round(value)));
          }
          break;
        case 'SEQ': {
          const voices = prev.drumVoices.map((v) => ({ ...v, steps: [...v.steps] }));
          const v = voices[prev.seqDrumVoice] || voices[0];
          if (targetSub === 1) {
            // SEQ 2/4: EUCLID & GRV
            if (localIdx === 0) {
              v.eucHits = Math.max(0, Math.min(16, Math.round(value)));
              v.steps = generateEuclideanSteps(v.eucHits, v.eucRotate, 16);
              next.drumVoices = voices;
              next.seqEuclidPatIdx = 12; // CUSTOM
            } else if (localIdx === 1) {
              v.eucRotate = Math.max(0, Math.min(15, Math.round(value)));
              v.steps = generateEuclideanSteps(v.eucHits, v.eucRotate, 16);
              next.drumVoices = voices;
            } else if (localIdx === 2) {
              next.seqSwing = Math.max(50, Math.min(75, value));
            } else if (localIdx === 3) {
              const patIdx = Math.max(0, Math.min(12, Math.round(value)));
              next.seqEuclidPatIdx = patIdx;
              if (patIdx < STARFISH_DRUM_PATTERNS.length) {
                const preset = STARFISH_DRUM_PATTERNS[patIdx];
                if (preset) {
                  next.drumPatternIdx = patIdx;
                  next.drumVoices = voices.map((dv, vi) => {
                    const row = preset.grid[vi] || [];
                    const steps = Array.from({ length: 16 }, (_, si) => Boolean(row[si]));
                    return { ...dv, steps, eucHits: steps.filter(Boolean).length, eucRotate: 0 };
                  });
                }
              }
            }
          } else if (targetSub === 2) {
            // SEQ 3/4: DRUM LOOP
            if (localIdx === 0) {
              next.seqViewBar = Math.max(0, Math.min(prev.seqBars - 1, Math.round(value)));
            } else if (localIdx === 1) {
              const loopMode = Math.max(0, Math.min(4, Math.round(value)));
              next.seqLoopMode = loopMode;
              const bars = loopMode < 4 ? loopMode + 1 : Math.max(1, Math.min(4, Math.ceil(prev.seqLength / 16)));
              next.seqBars = bars;
              next.seqViewBar = Math.min(prev.seqViewBar ?? 0, bars - 1);
            } else if (localIdx === 2) {
              next.seqBarViewMode = Math.max(0, Math.min(1, Math.round(value)));
            } else if (localIdx === 3) {
              next.seqAutoFill = Math.max(0, Math.min(3, Math.round(value)));
            }
          } else if (targetSub === 3) {
            // SEQ 4/4: SIDECHAIN
            if (localIdx === 0) next.seqDuckAmt = Math.max(0, Math.min(100, value));
            else if (localIdx === 1) next.seqDuckSrc = Math.max(0, Math.min(DRUM_DUCK_SRC_NAMES.length - 1, Math.round(value)));
            else if (localIdx === 2) next.seqDuckRel = Math.max(60, Math.min(480, value));
            else if (localIdx === 3) next.seqDrumBusMode = Math.max(0, Math.min(DRUM_BUS_NAMES.length - 1, Math.round(value)));
          } else {
            // SEQ 1/4: DRUM VOX
            if (localIdx === 0) v.tune = Math.max(-12, Math.min(12, Math.round(value)));
            else if (localIdx === 1) v.decay = Math.max(25, Math.min(200, value));
            else if (localIdx === 2) v.tone = Math.max(0, Math.min(100, value));
            else if (localIdx === 3) v.level = Math.max(0, Math.min(100, value));
            next.drumVoices = voices;
          }
          break;
        }
        case 'GLO':
          if (targetSub === 1) {
            // GLO 2/4: UI & VOICE
            if (localIdx === 0) next.gloTheme = Math.max(0, Math.min(GLO_THEME_NAMES.length - 1, Math.round(value)));
            else if (localIdx === 1) next.gloVoiceMode = Math.max(0, Math.min(2, Math.round(value)));
            else if (localIdx === 2) next.gloPoly = Math.max(1, Math.min(8, Math.round(value)));
            else if (localIdx === 3) next.gloAtDest = Math.max(0, Math.min(5, Math.round(value)));
          } else if (targetSub === 2) {
            // GLO 3/4: RANDOM
            if (localIdx === 0) next.randStyle = Math.max(0, Math.min(7, Math.round(value)));
            else if (localIdx === 1) {
              const rndPatch = generateRandomStarfishPatch(prev.randStyle ?? 0, prev.randChaos ?? 60, prev.patch);
              next.patch = rndPatch;
              next.randCount = (prev.randCount ?? 0) + 1;
              next.consoleLog = appendStarfishLog(prev, `RANDOM GEN #${next.randCount}: ${rndPatch.name}`);
              return next;
            } else if (localIdx === 2) next.randChaos = Math.max(20, Math.min(100, value));
            else if (localIdx === 3) next.saveSlot = Math.max(0, Math.min(7, Math.round(value)));
          } else if (targetSub === 3) {
            // GLO 4/4: MIDI & BT I/O
            if (localIdx === 0) next.midiSynthCh = Math.max(0, Math.min(16, Math.round(value)));
            else if (localIdx === 1) next.midiDrumCh = Math.max(0, Math.min(16, Math.round(value)));
            else if (localIdx === 2) next.btMode = Math.max(0, Math.min(3, Math.round(value)));
            else if (localIdx === 3) next.audioOutMode = Math.max(0, Math.min(2, Math.round(value)));
          } else {
            // GLO 1/4: SCALE & TEMPO
            if (localIdx === 0) next.gloRoot = Math.max(0, Math.min(11, Math.round(value)));
            else if (localIdx === 1) next.gloScale = Math.max(0, Math.min(11, Math.round(value)));
            else if (localIdx === 2) next.gloChord = Math.max(0, Math.min(4, Math.round(value)));
            else if (localIdx === 3) next.seqBpm = Math.max(60, Math.min(200, Math.round(value)));
          }
          break;
        case 'REC':
          if (localIdx === 0) {
            const idx = Math.max(0, Math.min(REC_BARS_OPTIONS.length - 1, Math.round(value)));
            const targetLen = (REC_BARS_OPTIONS[idx] ?? 2) * 16;
            next.recBarsIdx = idx;
            next.seqLength = targetLen;
            next.seqSteps = resizeSeqSteps(prev.seqSteps, targetLen);
            next.seqStepIdx = prev.seqStepIdx % targetLen;
          } else if (localIdx === 1) next.recSync = Math.max(0, Math.min(3, Math.round(value)));
          else if (localIdx === 2) next.recCountIn = Math.max(0, Math.min(2, Math.round(value)));
          else if (localIdx === 3) next.recMetro = Math.round(value) === 1;
          break;
        case 'SAVE':
          if (localIdx === 0) next.saveSlot = Math.round(value);
          else if (localIdx === 1) next.saveAction = Math.round(value);
          else if (localIdx === 2) {
            next.bankIdx = Math.max(0, Math.min(STARFISH_BANKS.length - 1, Math.round(value)));
          } else if (localIdx === 3) patch.patchGainDb = Math.max(-12, Math.min(12, value));
          break;
        case 'HOME':
        default:
          if (targetSub === 1) {
            // 2/3 PATCH STAGE
            if (localIdx === 0) patch.patchGainDb = Math.max(-12, Math.min(12, value));
            else if (localIdx === 1) patch.tiltEq = Math.max(-7, Math.min(7, Math.round(value)));
            else if (localIdx === 2) patch.msWidth = Math.max(0, Math.min(200, value));
            else if (localIdx === 3) patch.punch = Math.max(0, Math.min(100, value));
          } else if (targetSub === 2) {
            // 3/3 GLOBAL MIX
            if (localIdx === 0) next.synthLvl = Math.max(0, Math.min(100, value));
            else if (localIdx === 1) next.progLvl = Math.max(0, Math.min(100, value));
            else if (localIdx === 2) next.arpLvl = Math.max(0, Math.min(100, value));
            else if (localIdx === 3) {
              const lvl = Math.max(0, Math.min(100, value));
              next.drmLvl = lvl;
              next.seqDrumBus = lvl;
            }
          } else {
            // 1/3 PATCH PERF
            if (localIdx === 0) patch.f1Cutoff = value;
            else if (localIdx === 1) patch.f1Res = value;
            else if (localIdx === 2) patch.f2Cutoff = value;
            else if (localIdx === 3) patch.f2Res = value;
          }
          break;
      }
      return { ...next, patch };
    });
  }, []);

  const handleStarfishPadDown = useCallback((padId: number) => {
    dismissStarfishBoot();
    const s = starfishStateRef.current;

    // PATTERN mode: Pads 1–8 (0..7) = 8 Pre-Programmed Drum Patterns · Pads 9–16 (8..15) = 8 Drum Kits
    if (s.padPlayMode === 'patterns') {
      if (padId < 8) {
        handleStarfishLoadDrumPattern(padId);
      } else {
        handleStarfishSelectDrumKit(padId - 8);
      }
      return;
    }

    // SCENE mode: Pads 1–8 (0..7) = RECALL Snapshots S1..S8 · Pads 9–16 (8..15) = STORE current patch (+ drums if Drum Add-on ON)
    if (s.padPlayMode === 'snapshots') {
      const makeDrumSnap = (st: StarfishState) => ({
        drumKitIdx: st.drumKitIdx,
        drumPatternIdx: st.drumPatternIdx,
        seqBars: st.seqBars,
        seqSwing: st.seqSwing,
        drumVoices: st.drumVoices.map((v) => ({ ...v, steps: [...v.steps] })),
      });
      if (padId < 8) {
        const snap = s.snapshotSlots[padId];
        const drumSnap = s.snapshotDrumSlots[padId];
        if (!snap) {
          // Empty slot: auto-store on first tap for effortless workflow!
          setStarfishState((prev) => {
            const nextSnaps = [...prev.snapshotSlots];
            const nextDrumSnaps = [...prev.snapshotDrumSlots];
            nextSnaps[padId] = { ...prev.patch };
            if (prev.drumAddonEnabled) nextDrumSnaps[padId] = makeDrumSnap(prev);
            showBanner(prev.drumAddonEnabled ? `SNAP S${padId + 1}: SYNTH+DRUMS` : `SNAP S${padId + 1} STORED`);
            return {
              ...prev,
              snapshotSlots: nextSnaps,
              snapshotDrumSlots: nextDrumSnaps,
              activeSnapshotSlot: padId,
              memorisedPatch: { ...prev.patch },
              memoriseStatus: 'MEMORISED',
              consoleLog: appendStarfishLog(prev, `SCENE S${padId + 1}: stored ${prev.patch.name}${prev.drumAddonEnabled ? ' + drums' : ''}`),
            };
          });
        } else {
          const withDrums = s.drumAddonEnabled && Boolean(drumSnap);
          showBanner(`RECALLED S${padId + 1}: ${snap.name}${withDrums ? ' + DRUMS' : ''}`);
          setStarfishState((prev) => ({
            ...prev,
            patch: { ...snap },
            ...(withDrums && drumSnap
              ? {
                  drumKitIdx: drumSnap.drumKitIdx,
                  drumPatternIdx: drumSnap.drumPatternIdx,
                  seqBars: drumSnap.seqBars,
                  seqSwing: drumSnap.seqSwing,
                  drumVoices: drumSnap.drumVoices.map((v) => ({ ...v, steps: [...v.steps] })),
                }
              : {}),
            activeSnapshotSlot: padId,
            memoriseStatus: 'RECALLED',
            consoleLog: appendStarfishLog(prev, `SCENE S${padId + 1}: recalled ${snap.name}${withDrums ? ' + drums' : ''}`),
          }));
        }
      } else {
        const target = padId - 8;
        setStarfishState((prev) => {
          const nextSnaps = [...prev.snapshotSlots];
          const nextDrumSnaps = [...prev.snapshotDrumSlots];
          nextSnaps[target] = { ...prev.patch };
          if (prev.drumAddonEnabled) nextDrumSnaps[target] = makeDrumSnap(prev);
          showBanner(`OVERWROTE S${target + 1}: ${prev.patch.name}${prev.drumAddonEnabled ? ' + DRUMS' : ''}`);
          return {
            ...prev,
            snapshotSlots: nextSnaps,
            snapshotDrumSlots: nextDrumSnaps,
            activeSnapshotSlot: target,
            memorisedPatch: { ...prev.patch },
            memoriseStatus: 'MEMORISED',
            consoleLog: appendStarfishLog(prev, `SCENE STORE S${target + 1}: ${prev.patch.name}${prev.drumAddonEnabled ? ' + drums' : ''}`),
          };
        });
      }
      return;
    }

    // On SEQ / DRUMS mode: the 16 pads directly toggle steps 1..16 for the active drum voice (BD..RS)
    if (s.page === 'SEQ' || s.padPlayMode === 'drums') {
      const synthMap: ('kick' | 'clap' | 'hat' | 'perc')[] = ['kick', 'clap', 'hat', 'hat', 'clap', 'perc', 'hat', 'clap'];
      const voiceIdx = s.seqDrumVoice;
      const voiceName = DRUM_VOICE_NAMES[voiceIdx] || 'BD';
      const curVoice = s.drumVoices[voiceIdx] || s.drumVoices[0];
      const willBeOn = !curVoice.steps[padId];
      if (willBeOn) {
        const vLvl = (curVoice.level ?? 85) / 100;
        maschineEngine.triggerStarfishDrum(
          synthMap[voiceIdx] || 'kick',
          s.drumKitIdx,
          Math.max(0.22, (s.drmLvl / 100) * vLvl)
        );
      }
      setStarfishActiveKeys((prev) => ({ ...prev, [padId]: Date.now() }));
      window.setTimeout(() => {
        setStarfishActiveKeys((prev) => {
          const copy = { ...prev };
          delete copy[padId];
          return copy;
        });
      }, 120);
      setStarfishState((prev) => {
        const voices = prev.drumVoices.map((v, i) => {
          if (i !== voiceIdx) return v;
          const nextSteps = [...v.steps];
          nextSteps[padId] = !nextSteps[padId];
          const hits = nextSteps.filter(Boolean).length;
          return { ...v, steps: nextSteps, eucHits: hits };
        });
        return {
          ...prev,
          drumVoices: voices,
          consoleLog: appendStarfishLog(
            prev,
            `SEQ ${voiceName} step ${padId + 1} ${willBeOn ? 'ON' : 'OFF'}`
          ),
        };
      });
      return;
    }

    const midi = getWhiteKeyMidi(padId, s.octave);
    const intervals = s.chordsEnabled && s.gloChord > 0 ? getGloChordIntervals(s.gloChord) : [0];
    intervals.forEach((semi, idx) => {
      const voiceId = idx === 0 ? padId : 500 + padId * 8 + idx;
      const gain = idx === 0 ? 0.88 : 0.56;
      maschineEngine.triggerStarfishNote(voiceId, midi + semi, gain * (s.synthLvl / 100), s.patch);
    });
    setStarfishActiveKeys((prev) => ({ ...prev, [padId]: Date.now() }));
    const autoStartNow = s.recArmed && !s.seqRecording && s.recCountInLeft === 0;
    if (autoStartNow) {
      showBanner('REC AUTO-STARTED');
    }
    setStarfishState((prev) => {
      const nextSteps = [...prev.seqSteps];
      const willAutoStart = prev.recArmed && !prev.seqRecording && prev.recCountInLeft === 0;
      const writeIdx = willAutoStart ? 0 : prev.seqStepIdx % prev.seqLength;
      if (willAutoStart || prev.seqRecording) {
        nextSteps[writeIdx] = padId;
      }
      const nextHeld = prev.arpHeldPads.includes(padId)
        ? prev.arpHeldPads
        : [...prev.arpHeldPads, padId].slice(-8);
      let nextLatched = prev.arpLatchedPads;
      if (prev.arpLatch) {
        if (prev.arpLatchedPads.includes(padId) && prev.arpLatchedPads.length > 1) {
          nextLatched = prev.arpLatchedPads.filter((p) => p !== padId);
        } else if (!prev.arpLatchedPads.includes(padId)) {
          nextLatched = [...prev.arpLatchedPads, padId].slice(-8);
        }
      }
      return {
        ...prev,
        recArmed: willAutoStart ? false : prev.recArmed,
        seqRecording: willAutoStart ? true : prev.seqRecording,
        seqPlaying: willAutoStart ? true : prev.seqPlaying,
        seqStepIdx: willAutoStart ? 0 : prev.seqStepIdx,
        seqSteps: nextSteps,
        arpHeldPads: nextHeld,
        arpLatchedPads: nextLatched,
        lastKeyPad: padId,
        lastKeyMidi: midi,
        consoleLog: appendStarfishLog(
          prev,
          willAutoStart
            ? `REC AUTO-START: ${midiToNoteName(midi)} -> bar 1 beat 1`
            : prev.arpEnabled
            ? `ARP +${midiToNoteName(midi)} (${(prev.arpLatch ? nextLatched : nextHeld).length} notes)`
            : prev.chordsEnabled && prev.gloChord > 0
            ? `CHORD ${midiToNoteName(midi)} ${GLO_CHORD_NAMES[prev.gloChord]}`
            : `key ${padId + 1} (${midiToNoteName(midi)})${prev.seqRecording ? ` -> step ${prev.seqStepIdx + 1}` : ''}`
        ),
      };
    });
  }, [appendStarfishLog, handleStarfishLoadDrumPattern, handleStarfishSelectDrumKit, showBanner]);

  const handleStarfishPadUp = useCallback((padId: number) => {
    const s = starfishStateRef.current;
    if (s.page === 'SEQ' || s.padPlayMode !== 'keys') return;
    maschineEngine.releaseStarfishNote(padId);
    for (let idx = 1; idx < 4; idx++) {
      maschineEngine.releaseStarfishNote(500 + padId * 8 + idx);
    }
    setStarfishActiveKeys((prev) => {
      if (!(padId in prev)) return prev;
      const next = { ...prev };
      delete next[padId];
      return next;
    });
    setStarfishState((prev) => {
      if (!prev.arpHeldPads.includes(padId)) return prev;
      return {
        ...prev,
        arpHeldPads: prev.arpHeldPads.filter((p) => p !== padId),
      };
    });
  }, []);

  const startStarfishCountIn = useCallback((bars: number, bpm: number) => {
    clearStarfishCountIn();
    const totalBeats = Math.max(1, bars) * 4;
    const beatMs = Math.max(220, Math.round(60000 / Math.max(60, bpm)));
    let remaining = totalBeats;

    maschineEngine.triggerMetronome(true);
    setStarfishState((prev) => ({
      ...prev,
      recArmed: true,
      recCountInLeft: remaining,
      consoleLog: appendStarfishLog(prev, `COUNT-IN: ${remaining}...`),
    }));

    starfishCountInTimerRef.current = window.setInterval(() => {
      remaining -= 1;
      if (remaining <= 0) {
        if (starfishCountInTimerRef.current !== null) {
          window.clearInterval(starfishCountInTimerRef.current);
          starfishCountInTimerRef.current = null;
        }
        setStarfishState((prev) => ({
          ...prev,
          recCountInLeft: 0,
          recArmed: false,
          seqRecording: true,
          seqPlaying: true,
          seqStepIdx: 0,
          consoleLog: appendStarfishLog(prev, 'REC: RECORDING STARTED'),
        }));
        showBanner('STARFISH: RECORDING');
      } else {
        const beatInBar = (totalBeats - remaining) % 4;
        maschineEngine.triggerMetronome(beatInBar === 0);
        setStarfishState((prev) => ({
          ...prev,
          recCountInLeft: remaining,
          consoleLog: appendStarfishLog(prev, `COUNT-IN: ${remaining}...`),
        }));
      }
    }, beatMs);
  }, [appendStarfishLog, clearStarfishCountIn]);

  const handleStarfishTogglePlay = useCallback(() => {
    const s = starfishStateRef.current;
    if (s.recCountInLeft > 0) {
      clearStarfishCountIn();
      setStarfishState((prev) => ({
        ...prev,
        recArmed: false,
        seqPlaying: false,
        seqRecording: false,
        consoleLog: appendStarfishLog(prev, 'COUNT-IN cancelled'),
      }));
      return;
    }
    if (s.seqPlaying) {
      setStarfishState((prev) => ({
        ...prev,
        seqPlaying: false,
        seqRecording: false,
        consoleLog: appendStarfishLog(prev, 'transport: STOP'),
      }));
      return;
    }
    // If REC is armed, PLAY triggers Starfish auto count-in -> live recording
    if (s.recArmed) {
      if (s.recCountIn > 0) {
        startStarfishCountIn(s.recCountIn, s.seqBpm);
      } else {
        setStarfishState((prev) => ({
          ...prev,
          recArmed: false,
          seqRecording: true,
          seqPlaying: true,
          seqStepIdx: 0,
          consoleLog: appendStarfishLog(prev, 'REC: RECORDING STARTED'),
        }));
      }
      return;
    }
    setStarfishState((prev) => ({
      ...prev,
      seqPlaying: true,
      consoleLog: appendStarfishLog(prev, 'transport: PLAY'),
    }));
  }, [appendStarfishLog, clearStarfishCountIn, startStarfishCountIn]);

  const handleStarfishToggleRec = useCallback(() => {
    const s = starfishStateRef.current;
    // Cancel active count-in on second REC press
    if (s.recCountInLeft > 0) {
      clearStarfishCountIn();
      setStarfishState((prev) => ({
        ...prev,
        recArmed: false,
        seqRecording: false,
        consoleLog: appendStarfishLog(prev, 'REC: count-in cancelled'),
      }));
      return;
    }
    // Stop active recording while keeping playback rolling
    if (s.seqRecording) {
      setStarfishState((prev) => ({
        ...prev,
        seqRecording: false,
        recArmed: false,
        consoleLog: appendStarfishLog(prev, 'REC: stopped (loop playing)'),
      }));
      return;
    }
    // If already playing and pressing REC, auto count-in immediately into recording
    if (s.seqPlaying) {
      setStarfishState((prev) => ({ ...prev, page: 'REC', subPage: 0 }));
      if (s.recCountIn > 0) {
        startStarfishCountIn(s.recCountIn, s.seqBpm);
      } else {
        setStarfishState((prev) => ({
          ...prev,
          seqRecording: true,
          recArmed: false,
          consoleLog: appendStarfishLog(prev, 'REC: live recording'),
        }));
      }
      return;
    }
    // If stopped: open REC menu and toggle ARM (then PLAY triggers auto count-in)
    const nextArm = s.page === 'REC' ? !s.recArmed : true;
    setStarfishState((prev) => ({
      ...prev,
      page: 'REC',
      subPage: 0,
      recArmed: nextArm,
      consoleLog: appendStarfishLog(
        prev,
        nextArm ? 'REC ARMED — press PLAY for count-in' : 'REC disarmed'
      ),
    }));
  }, [appendStarfishLog, clearStarfishCountIn, startStarfishCountIn]);

  // Live Starfish clock: runs on PLAY, OR instantly when ARP is ON and user holds/latches pads!
  const hasLiveArpNotes =
    starfishState.arpEnabled &&
    (starfishState.arpHeldPads.length > 0 || (starfishState.arpLatch && starfishState.arpLatchedPads.length > 0));
  const shouldRunStarfishClock = starfishActive && (starfishState.seqPlaying || hasLiveArpNotes);

  useEffect(() => {
    if (!shouldRunStarfishClock) {
      setStarfishState((prev) => (prev.arpLastPlayedPad !== null ? { ...prev, arpLastPlayedPad: null } : prev));
      return;
    }
    const rateDiv = starfishState.arpEnabled
      ? [1, 1.5, 2, 8 / 3, 3, 4, 16 / 3, 6, 8, 12][starfishState.arpRate] || 4
      : 4;
    const stepMs = Math.max(40, (60000 / Math.max(60, starfishState.seqBpm)) / rateDiv);
    const timer = window.setInterval(() => {
      const s = starfishStateRef.current;
      const totalSteps = Math.max(Math.max(1, s.seqBars) * 16, Math.max(16, s.seqLength));
      const nextStep = s.seqPlaying ? (s.seqStepIdx + 1) % totalSteps : s.seqStepIdx;
      const stepInBar = nextStep % 16;
      const melodicStep = nextStep % Math.max(16, s.seqLength);

      // Metronome, Drums & Chords run when transport PLAY is active
      if (s.seqPlaying) {
        if (s.recMetro && stepInBar % 4 === 0) {
          maschineEngine.triggerMetronome(nextStep === 0);
        }

        // Live 8-voice Euclidean / pad-edited Drums stem (Group D · DRM LVL)
        if (!s.stemMutes.drums && s.drmLvl > 0) {
          const dLvl = s.drmLvl / 100;
          const synthMap: ('kick' | 'clap' | 'hat' | 'perc')[] = ['kick', 'clap', 'hat', 'hat', 'clap', 'perc', 'hat', 'clap'];
          s.drumVoices.forEach((v, vIdx) => {
            if (!v.muted && v.level > 0 && v.steps[stepInBar]) {
              maschineEngine.triggerStarfishDrum(synthMap[vIdx] || 'perc', s.drumKitIdx, dLvl * (v.level / 100));
            }
          });
        }

        // Live Chord / Progression stem (Group C · PROG LVL)
        if (!s.stemMutes.chord && s.progLvl > 0 && (stepInBar === 0 || stepInBar === 8)) {
          const pLvl = s.progLvl / 100;
          const root = getWhiteKeyMidi(0, Math.max(-2, s.octave - 1));
          maschineEngine.triggerStarfishNote(400 + stepInBar, root, 0.42 * pLvl, s.patch, (stepMs / 1000) * 6);
          maschineEngine.triggerStarfishNote(420 + stepInBar, root + 7, 0.34 * pLvl, s.patch, (stepMs / 1000) * 6);
        }
      }

      // Live Synth / ARP melodic stem (honors user's live held/latched pads with UP/DOWN/UP-DN/RAND/ORDER!)
      const livePool =
        s.arpHeldPads.length > 0
          ? s.arpHeldPads
          : s.arpLatch
          ? s.arpLatchedPads
          : [];
      const nextArpCount = s.arpStepCounter + 1;
      const stemLvl = s.arpEnabled ? s.arpLvl : s.synthLvl;
      const probGate = s.arpEnabled ? (s.arpProb * s.arpDensity) / 100 : s.seqProb;
      const accentBoost = s.arpEnabled && s.arpStepCounter % 4 === 0 ? 1 + (s.arpAccent / 100) * 0.35 : 1;
      const velScale = s.arpEnabled ? (s.arpVel / 100) * accentBoost : 1;
      const allowMelodic = (s.arpEnabled ? !s.stemMutes.arp : !s.stemMutes.synth) && stemLvl > 0;

      let triggeredPad: number | null = null;
      if (allowMelodic && Math.random() * 100 <= probGate) {
        if (s.arpEnabled && livePool.length > 0) {
          const arpHit = getArpSequenceNote(livePool, s.arpMode, s.arpStepCounter, s.arpOctaves);
          if (arpHit) {
            triggeredPad = arpHit.padId;
            const midi = getWhiteKeyMidi(arpHit.padId, Math.min(2, s.octave + arpHit.octOffset));
            const gateSec = Math.max(0.06, (stepMs / 1000) * (s.arpGate / 100));
            maschineEngine.triggerStarfishNote(
              200 + (s.arpStepCounter % 16),
              midi,
              Math.min(1, 0.72 * velScale * (stemLvl / 100)),
              s.patch,
              gateSec
            );
          }
        } else if (s.seqPlaying) {
          const padId = s.seqSteps[melodicStep];
          if (padId !== null && padId !== undefined) {
            triggeredPad = padId;
            const octOffset = s.arpEnabled ? (nextStep % s.arpOctaves) : 0;
            const midi = getWhiteKeyMidi(padId, Math.min(2, s.octave + octOffset));
            const gateSec = Math.max(0.06, (stepMs / 1000) * (s.arpEnabled ? s.arpGate / 100 : s.seqGate / 100));
            maschineEngine.triggerStarfishNote(
              200 + (melodicStep % 16),
              midi,
              Math.min(1, 0.72 * velScale * (stemLvl / 100)),
              s.patch,
              gateSec
            );
            setStarfishActiveKeys((prev) => ({ ...prev, [padId]: Date.now() }));
            window.setTimeout(() => {
              setStarfishActiveKeys((prev) => {
                const copy = { ...prev };
                delete copy[padId];
                return copy;
              });
            }, Math.max(80, Math.round(gateSec * 1000)));
          }
        }
      }

      setStarfishState((prev) => ({
        ...prev,
        seqStepIdx: nextStep,
        arpStepCounter: nextArpCount,
        arpLastPlayedPad: s.arpEnabled ? triggeredPad : null,
      }));
    }, stepMs);
    return () => window.clearInterval(timer);
  }, [shouldRunStarfishClock, starfishState.seqBpm, starfishState.arpEnabled, starfishState.arpRate]);

  // Live-sync every Starfish FX knob (incl. chorus, crush, tilt, sat, space era) while audio tails ring
  useEffect(() => {
    if (!starfishActive) return;
    maschineEngine.updateStarfishFx(
      starfishState.patch,
      starfishState.satEnabled,
      starfishState.seqBpm
    );
  }, [
    starfishActive,
    starfishState.patch.fxEnabled,
    starfishState.patch.shimmer,
    starfishState.patch.cloud,
    starfishState.patch.delay,
    starfishState.patch.reverb,
    starfishState.patch.feedback,
    starfishState.patch.spaceEra,
    starfishState.patch.drive,
    starfishState.patch.chorus,
    starfishState.patch.crush,
    starfishState.patch.tilt,
    starfishState.patch.tiltEq,
    starfishState.satEnabled,
    starfishState.seqBpm,
  ]);

  useEffect(() => {
    return () => {
      clearStarfishFileHold();
      clearStarfishRecHold();
      clearStarfishCountIn();
      maschineEngine.stopAllStarfishNotes();
    };
  }, [clearStarfishFileHold, clearStarfishRecHold, clearStarfishCountIn]);

  return (
    <div className="min-h-screen bg-[#060A12] text-[#ECEFF4] flex flex-col">
      {/* Top Bar Contract */}
      <header className="sticky top-0 z-30 bg-[#060A12]/95 backdrop-blur border-b border-[#192842]">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
          <a
            href="#top"
            onClick={(e) => {
              e.preventDefault();
              setActiveTab('workbench');
            }}
            className="text-lg font-display font-bold tracking-tight text-white whitespace-nowrap shrink-0"
          >
            Maschine+ Lab Studio
          </a>

          <nav
            aria-label="Workspace Sections"
            className="flex items-center gap-6 overflow-x-auto"
          >
            {(
              [
                { id: 'workbench', label: 'Hardware Twin' },
                { id: 'display', label: 'Display & Controls' },
                { id: 'sdk', label: 'SDK & VST3' },
                { id: 'mcp', label: 'MCP & NativeOS' },
              ] as const
            ).map((tab) => {
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`py-1.5 text-sm font-medium border-b-2 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    active
                      ? 'border-[#FF5A1F] text-white'
                      : 'border-transparent text-[#8FA4C7] hover:text-white'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </nav>

          <button
            type="button"
            onClick={() => setShowExportModal(true)}
            className="px-4 py-2 rounded-md bg-[#FF5A1F] hover:bg-[#E84D14] text-xs font-semibold text-white transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            Export Bundle
          </button>
        </div>
      </header>

      {/* Main Content Container */}
      <div className="flex-1 max-w-[1440px] w-full mx-auto px-4 sm:px-6 py-5 space-y-5">
        {/* Compact Patch Switcher Bar */}
        <div className="bg-[#0B1424] border border-[#192A47] rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-2 text-xs text-[#8FA4C7]">
              <span>Project</span>
              <select
                value={activeInvention.id}
                onChange={(e) => {
                  setActiveId(e.target.value);
                  setActiveGroup('A');
                }}
                className="px-2.5 py-1.5 rounded bg-[#060B14] border border-[#223556] text-xs font-semibold text-white focus:outline-none focus:border-[#FF5A1F] cursor-pointer"
              >
                {inventions.map((inv) => (
                  <option key={inv.id} value={inv.id}>
                    {inv.name} ({inv.bpm} BPM)
                  </option>
                ))}
              </select>
            </label>

            <input
              type="text"
              value={activeInvention.name}
              onChange={(e) =>
                updateActiveInvention((inv) => ({
                  ...inv,
                  name: e.target.value,
                }))
              }
              aria-label="Rename active invention"
              className="px-2.5 py-1.5 rounded bg-[#060B14] border border-[#1B2D4D] text-xs font-medium text-[#E2E8F0] focus:outline-none focus:border-[#FF5A1F] w-48"
            />

            <span className="hidden md:inline text-xs text-[#6F86AA] font-mono">
              Group {activeGroup} · {activeInvention.dspPlugin.pluginName}.vst3
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleDuplicateInvention}
              className="flex items-center gap-1.5 py-1.5 px-2.5 rounded bg-[#101D34] hover:bg-[#172847] border border-[#223556] text-xs font-medium text-[#CBD5E1] transition-colors cursor-pointer whitespace-nowrap"
            >
              <CopyPlus className="w-3.5 h-3.5" />
              <span>Duplicate</span>
            </button>

            <button
              type="button"
              onClick={handleCreateInvention}
              className="flex items-center gap-1.5 py-1.5 px-2.5 rounded bg-[#101D34] hover:bg-[#172847] border border-[#223556] text-xs font-medium text-[#CBD5E1] transition-colors cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>New Patch</span>
            </button>

            {inventions.length > 1 && (
              <button
                type="button"
                onClick={() => handleDeleteInvention(activeInvention.id)}
                className="flex items-center gap-1 py-1.5 px-2.5 rounded bg-[#101D34] hover:bg-[#2E141A] border border-[#223556] text-xs font-medium text-[#94A8C7] hover:text-[#EF4444] transition-colors cursor-pointer whitespace-nowrap"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Delete</span>
              </button>
            )}

            <a
              href="https://docs.native-instruments.com/online-guides/maschine-plus-manual/en/maschine-plus-lab"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 pl-2 text-xs font-medium text-[#FF5A1F] hover:underline whitespace-nowrap"
            >
              <span>Lab Manual</span>
              <ExternalLink className="w-3 h-3" />
            </a>
          </div>
        </div>

        {/* Active View */}
        <main>
          {activeTab === 'workbench' && (
            <MaschineHardware
              invention={activeInvention}
              isPlaying={isPlaying}
              isRecording={isRecording}
              metronomeOn={metronomeOn}
              currentStep={currentStep}
              selectedPadId={selectedPadId}
              selectedPadIds={selectedPadIds}
              multiSelect={multiSelect}
              activePads={activePads}
              activeGroups={activeGroups}
              screenMode={screenMode}
              modulesVisible={modulesVisible}
              controlScope={controlScope}
              jogMode={jogMode}
              mixerParamMode={mixerParamMode}
              padMode={padMode}
              padActionMode={padActionMode}
              encoderBank={encoderBank}
              activeGroup={activeGroup}
              touchStripMode={touchStripMode}
              touchStripActive={touchStripActive}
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
              followPlayhead={followPlayhead}
              noteRepeat={noteRepeat}
              noteRepeatRate={noteRepeatRate}
              arpEnabled={arpEnabled}
              arpGate={arpGate}
              arpOctaves={arpOctaves}
              samplingTab={samplingTab}
              sampleStartPct={sampleStartPct}
              sampleEndPct={sampleEndPct}
              sliceSensitivity={sliceSensitivity}
              lockActive={lockSnapshot !== null}
              activeSceneIdx={activeSceneIdx}
              sceneCount={sceneCount}
              ideasTab={ideasTab}
              pluginBypassed={pluginBypassed}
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
              quickEditInfo={quickEditInfo}
              shiftActive={shiftActive}
              fixedVelocity={fixedVelocity}
              lastMcpBanner={lastMcpBanner}
              midiStatus={midiStatus}
              nativeOs={nativeOs}
              allInventions={inventions}
              browserIndex={browserIndex}
              onTogglePlay={handleTogglePlay}
              onStop={handleStop}
              onRestart={handleRestart}
              onToggleRecord={() => setIsRecording((r) => !r)}
              replaceMode={replaceMode}
              onToggleReplaceMode={() => {
                setReplaceMode((m) => {
                  showBanner(!m ? 'REC: REPLACE MODE' : 'REC: OVERDUB MODE');
                  return !m;
                });
              }}
              onStartWithCountIn={handleStartWithCountIn}
              onToggleMetronome={() => {
                setMetronomeOn((m) => {
                  showBanner(!m ? 'METRONOME ON' : 'METRONOME OFF');
                  return !m;
                });
              }}
              onToggleShift={() => setShiftActive((s) => !s)}
              onToggleFixedVelocity={() => setFixedVelocity((f) => !f)}
              onToggleSixteenVel={handleToggleSixteenVel}
              onToggleFollowPlayhead={() => setFollowPlayhead((f) => !f)}
              onSelectScreenMode={setScreenMode}
              onSelectControlMode={handleSelectControlMode}
              onSelectControlScope={setControlScope}
              onToggleJogMode={handleToggleJogMode}
              onToggleMixerParamMode={handleToggleMixerParamMode}
              on4DRotate={handle4DRotate}
              onSelectPadMode={handleSelectPadMode}
              onSelectPadActionMode={setPadActionMode}
              onSelectEncoderBank={setEncoderBank}
              onStepEncoderBank={handleStepEncoderBank}
              onSelectGroup={handleSelectGroup}
              onHoldGroup={setHeldGroupId}
              onHoldPad={setHeldPadId}
              onSelectTouchStripMode={handleSelectTouchStripMode}
              onTransposeBaseKey={handleTransposeBaseKey}
              onSetBaseKeyOffset={setBaseKeyOffset}
              onSelectScaleMode={setScaleMode}
              onSelectChordType={setChordType}
              onSelectChordPlayMode={setChordPlayMode}
              onSetChordPosition={setChordPosition}
              onSetPadParamPage={setPadParamPage}
              onToggleStepKeyboardMode={() => setStepKeyboardMode((k) => !k)}
              onSetStepGridSubdiv={setStepGridSubdiv}
              onToggleStepGridSnap={() => setStepGridSnap((s) => !s)}
              onToggleStepShowProbability={() => setStepShowProbability((p) => !p)}
              onToggleStepProbabilityLocked={() => setStepProbabilityLocked((l) => !l)}
              onToggleEventsSelectMode={() => setEventsSelectMode((s) => !s)}
              onToggleNoteRepeat={handleToggleNoteRepeat}
              onSelectNoteRepeatRate={setNoteRepeatRate}
              onToggleArp={() => setArpEnabled((a) => !a)}
              onSetArpGate={setArpGate}
              onSetArpOctaves={setArpOctaves}
              onSelectSamplingTab={setSamplingTab}
              onSetSampleStartPct={setSampleStartPct}
              onSetSampleEndPct={setSampleEndPct}
              onSetSliceSensitivity={handleSetSliceSensitivity}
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
              onToggleSampleLoop={() => setSampleLoopEnabled((v) => !v)}
              onSetSampleLoopStartPct={setSampleLoopStartPct}
              onSetSampleLoopEndPct={setSampleLoopEndPct}
              onToggleSampleOneShot={() => setSampleOneShot((v) => !v)}
              onSetSampleZoom={setSampleZoom}
              onSetSampleScrollPct={setSampleScrollPct}
              onStepSampleEditFunc={(delta) => {
                const funcs: SampleEditFunc[] = ['truncate', 'normalize', 'reverse', 'fadeIn', 'fadeOut', 'silence'];
                setSampleEditFunc((cur) => funcs[(funcs.indexOf(cur) + delta + funcs.length) % funcs.length]);
              }}
              onToggleSampleEditPage={() => setSampleEditPage((p) => (p === 0 ? 1 : 0))}
              onApplySampleEdit={handleApplySampleEdit}
              onSetSliceMode={handleSetSliceMode}
              onSetSliceSplitCount={handleSetSliceSplitCount}
              onSetSliceGridDiv={handleSetSliceGridDiv}
              onToggleSliceSnapZeroX={() => setSliceSnapZeroX((v) => !v)}
              onSelectFocusSlice={setFocusSliceIdx}
              onUpdateFocusSliceBounds={handleUpdateFocusSliceBounds}
              onToggleSlicePreview={handleToggleSlicePreview}
              onDropOrSplitSlice={handleDropOrSplitSlice}
              onRemoveFocusSlice={handleRemoveFocusSlice}
              onDeleteAllSlices={handleDeleteAllSlices}
              onStepSlicePadPage={(delta) =>
                setSlicePadPage((p) => Math.max(0, Math.min(Math.max(0, Math.floor((slices.length - 1) / 16)), p + delta)))
              }
              onApplySlicesToPads={handleApplySlicesToPads}
              onOpenSamplePicker={handleOpenSamplePicker}
              onReloadDemoSample={handleReloadDemoSample}
              onSelectSampleOffset={handleSelectSampleOffset}
              onToggleLock={handleToggleLock}
              onSelectScene={handleSelectScene}
              onCreateScene={handleCreateScene}
              onDeleteScene={handleDeleteScene}
              onSetIdeasTab={setIdeasTab}
              onTogglePluginBypass={() => {
                setPluginBypassed((b) => {
                  showBanner(!b ? 'PLUG-IN BYPASSED' : 'PLUG-IN ACTIVE');
                  return !b;
                });
              }}
              onSelectSnapshot={(idx) => handleSaveSnapshot(idx, false)}
              onUpdateSnapshot={(idx) => handleSaveSnapshot(idx, true)}
              onDeleteSnapshot={handleDeleteSnapshot}
              onToggleSnapshotBank={() => setSnapshotBank((b) => (b === 0 ? 1 : 0))}
              onSelectMacroIdx={setSelectedMacroIdx}
              onSetMacroAssignTarget={setMacroAssignTarget}
              onAssignMacro={handleAssignMacro}
              onUpdateLoopRange={(patch) => setLoopRange((r) => ({ ...r, ...patch }))}
              onUpdateGridSettings={(patch) => setGridSettings((g) => ({ ...g, ...patch }))}
              onUpdateRecMode={(patch) => setRecMode((r) => ({ ...r, ...patch }))}
              onSetPatternLengthBars={setPatternLengthBars}
              onSetClipStartBars={setClipStartBars}
              onSetSliceApplyMode={setSliceApplyMode}
              onSetStepModStepIdx={setStepModStepIdx}
              onUpdateStepPLock={handleUpdateStepPLock}
              onSetWelcomeSubPage={setWelcomeSubPage}
              onToggleWifiConnected={() => setWifiConnected((w) => !w)}
              onSelectAudioExportFormat={setAudioExportFormat}
              onSelectStorageDevice={setStorageDeviceIdx}
              onRefreshLoginCode={() =>
                setLoginCode(
                  `M4PL-${Math.random().toString(36).slice(2, 6).toUpperCase()}`
                )
              }
              onSetNavigateZoom={setNavigateZoom}
              onCreateInvention={handleCreateInvention}
              onDuplicateInvention={handleDuplicateInvention}
              onNotify={showBanner}
              onSelectPad={handleFocusPad}
              onSelectAllPads={handleSelectAllPads}
              onSelectNonePads={handleSelectNonePads}
              onToggleMultiSelect={handleToggleMultiSelect}
              onToggleSelectPad={handleToggleSelectPad}
              onTriggerPad={handleTriggerPad}
              onPadShiftAction={handlePadShiftAction}
              onUpdatePad={handleUpdatePad}
              onUpdateGroupVolume={handleUpdateGroupVolume}
              onUpdateGroupPan={handleUpdateGroupPan}
              onUpdateGroupColor={handleUpdateGroupColor}
              onUpdatePluginConfig={handleUpdatePluginConfig}
              onTogglePadMute={handleTogglePadMute}
              onTogglePadSolo={handleTogglePadSolo}
              onSetAllPadsMute={handleSetAllPadsMute}
              onSetAllPadsSolo={handleSetAllPadsSolo}
              onHumanizePad={handleHumanizePad}
              onQuantizePad={handleQuantizePad}
              onToggleGroupMute={handleToggleGroupMute}
              onToggleGroupSolo={handleToggleGroupSolo}
              onChokeAll={handleChokeAll}
              onToggleStep={handleToggleStep}
              onModifyStepParam={handleModifyStepParam}
              onApplyEuclidean={handleApplyEuclidean}
              onDuplicatePadTrack={handleDuplicatePadTrack}
              onDoublePattern={handleDoublePattern}
              onClearPadTrack={handleClearPadTrack}
              onUpdateDspParam={handleUpdateDspParam}
              onUpdateBpm={handleUpdateBpm}
              onConnectMidi={handleConnectMidi}
              onOpenExport={() => setShowExportModal(true)}
              onSettingsAction={handleSettingsAction}
              onStepSettingsSelection={handleStepSettingsSelection}
              onSelectBrowserIndex={handleSelectBrowserIndex}
              starfishActive={starfishActive}
              starfishState={starfishState}
              starfishActiveKeys={starfishActiveKeys}
              onToggleStarfish={handleToggleStarfish}
              onStarfishPage={handleStarfishPage}
              onStarfishKnobChange={handleStarfishKnobChange}
              onStarfishOctave={handleStarfishOctave}
              onStarfishSelectDelta={handleStarfishSelectDelta}
              onStarfishSelectPush={handleStarfishSelectPush}
              onStarfishPadDown={handleStarfishPadDown}
              onStarfishPadUp={handleStarfishPadUp}
              onStarfishTogglePlay={handleStarfishTogglePlay}
              onStarfishToggleRec={handleStarfishToggleRec}
              onStarfishRecHoldStart={handleStarfishRecHoldStart}
              onStarfishRecHoldEnd={handleStarfishRecHoldEnd}
              onStarfishFileHoldStart={handleStarfishFileHoldStart}
              onStarfishFileHoldEnd={clearStarfishFileHold}
              onStarfishHomePress={handleStarfishHomePress}
              onStarfishSavePress={handleStarfishSavePress}
              onStarfishMemoriseRecall={handleStarfishMemoriseRecall}
              onStarfishOpenBank={handleStarfishOpenBank}
              onStarfishOpenPreset={handleStarfishOpenPreset}
              onStarfishToggleStem={handleStarfishToggleStem}
              onStarfishTouchStrip={handleStarfishTouchStrip}
              onStarfishNavTilt={handleStarfishNavTilt}
              onStarfishBrowserCancel={handleStarfishBrowserCancel}
              onStarfishDrumVoiceSelect={handleStarfishDrumVoiceSelect}
              onStarfishSetPadPlayMode={handleStarfishSetPadPlayMode}
              onStarfishToggleArp={handleStarfishToggleArp}
              onStarfishCycleArpMode={handleStarfishCycleArpMode}
              onStarfishCycleChords={handleStarfishCycleChords}
              onStarfishMutatePattern={handleStarfishMutatePattern}
              onStarfishQuickSave={handleStarfishQuickSave}
              onStarfishSoloDrums={handleStarfishSoloDrums}
              onStarfishStop={handleStarfishStop}
              onStarfishRestart={handleStarfishRestart}
              onStarfishErase={handleStarfishErase}
              onStarfishToggleMetro={handleStarfishToggleMetro}
              onStarfishTapTempo={handleStarfishTapTempo}
              onStarfishOpenMixer={handleStarfishOpenMixer}
              onStarfishToggleBrowser={handleStarfishToggleBrowser}
              onStarfishSwingNudge={handleStarfishSwingNudge}
            />
          )}

          {activeTab === 'display' && (
            <DisplayStudio
              invention={activeInvention}
              isPlaying={isPlaying}
              currentStep={currentStep}
              selectedPadId={selectedPadId}
              onSelectPad={setSelectedPadId}
              onUpdateDisplayConfig={handleUpdateDisplayConfig}
              onUpdatePad={handleUpdatePad}
              onUpdateEncoder={handleUpdateEncoder}
              onTriggerPad={(padId) => handleTriggerPad(padId, 0.9)}
            />
          )}

          {activeTab === 'sdk' && (
            <SdkVstStudio
              invention={activeInvention}
              onUpdatePluginConfig={handleUpdatePluginConfig}
              onUpdateDspParam={handleUpdateDspParam}
              onAuditionChord={handleAuditionChord}
            />
          )}

          {activeTab === 'mcp' && (
            <McpNativeStudio
              invention={activeInvention}
              checklist={checklist}
              onToggleChecklist={handleToggleChecklist}
              onExecuteLocalMcp={handleExecuteLocalMcp}
              onUpdateDspParam={handleUpdateDspParam}
            />
          )}
        </main>
      </div>

      <input
        ref={sampleFileInputRef}
        type="file"
        accept="audio/*"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) {
            void handleLoadSampleFile(file);
          }
          e.target.value = '';
        }}
      />

      {showExportModal && (
        <ExportModal
          invention={activeInvention}
          onClose={() => setShowExportModal(false)}
        />
      )}
    </div>
  );
}
