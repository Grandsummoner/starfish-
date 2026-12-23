import React from 'react';
import { ChevronLeft, ChevronRight, HardDrive, Lock, Power, Usb, Wifi } from 'lucide-react';
import {
  ControlScope,
  DspParams,
  GridSettings,
  GroupId,
  HardwareParamSlot,
  LoopRange,
  MacroAssignment,
  MaschineInvention,
  RecModeState,
  ScreenMode,
  SnapshotSlot,
  WelcomeSubPage,
} from '../types/maschine';
import { SoftButtonSpec } from '../utils/hardwareParams';
import { formatMidiNoteName } from '../utils/musicTheory';

const DSP_PARAM_OPTIONS: { key: keyof DspParams; label: string }[] = [
  { key: 'cutoff', label: 'Cutoff' },
  { key: 'resonance', label: 'Resonance' },
  { key: 'fmIndex', label: 'FM Index' },
  { key: 'drive', label: 'Drive' },
  { key: 'delayTime', label: 'Delay Time' },
  { key: 'delayFeedback', label: 'Delay FB' },
  { key: 'reverbMix', label: 'Reverb Mix' },
  { key: 'oscDetune', label: 'Detune' },
  { key: 'lfoRate', label: 'LFO Rate' },
  { key: 'lfoDepth', label: 'LFO Depth' },
  { key: 'swing', label: 'Swing' },
];

const PAD_ROWS = [
  [12, 13, 14, 15],
  [8, 9, 10, 11],
  [4, 5, 6, 7],
  [0, 1, 2, 3],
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

const SoftBar: React.FC<{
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
          >
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>
        <button
          type="button"
          onClick={() => onPress(3)}
          disabled={!b3.visible}
          className={`h-full flex items-center justify-center text-[10px] font-sans font-bold tracking-wider uppercase ${
            b3.accentStyle === 'orange'
              ? 'bg-[#FF5A1F] text-[#050505] cursor-pointer'
              : b3.accentStyle === 'green'
              ? 'bg-[#22C55E] text-[#050505] cursor-pointer'
              : b3.visible
              ? 'bg-[#2E2E2E] text-[#E5E7EB] hover:bg-[#3F3F46] cursor-pointer'
              : 'bg-[#000000] text-transparent'
          }`}
        >
          {b3.label}
        </button>
      </div>
    );
  }
  return (
    <div className="grid grid-cols-4 gap-[2px] bg-[#000000] px-[2px] pt-[2px] h-[24px] shrink-0">
      {buttons.map((b, idx) =>
        !b.visible ? (
          <div key={idx} className="bg-[#000000]" />
        ) : (
          <button
            key={idx}
            type="button"
            onClick={() => onPress(idx)}
            className={`h-full text-[9px] sm:text-[10px] font-sans font-bold tracking-wider uppercase truncate px-1 transition-colors cursor-pointer ${
              b.accentStyle === 'orange'
                ? 'bg-[#FF5A1F] text-[#050505]'
                : b.accentStyle === 'green'
                ? 'bg-[#22C55E] text-[#050505]'
                : b.active
                ? 'bg-[#FFFFFF] text-[#0A0A0A]'
                : 'bg-[#2C2C2C] text-[#D4D4D4] hover:bg-[#3D3D3D]'
            }`}
          >
            {b.label}
          </button>
        )
      )}
    </div>
  );
};

const InfoStrip: React.FC<{
  badge: string;
  badgeColor: string;
  title: string;
  rightText: string;
  accent: string;
}> = ({ badge, badgeColor, title, rightText, accent }) => (
  <div className="flex items-center justify-between px-2 h-[22px] bg-[#1C1C1C] border-y border-[#000000] shrink-0">
    <div className="flex items-center gap-1.5 min-w-0">
      <span
        className="px-1.5 h-[14px] inline-flex items-center justify-center text-[9px] font-mono font-bold text-[#050505] leading-none shrink-0"
        style={{ backgroundColor: badgeColor }}
      >
        {badge}
      </span>
      <span className="text-[11px] font-sans font-medium text-[#ECECEC] truncate">
        {title}
      </span>
    </div>
    <span className="text-[9px] font-mono text-[#A3A3A3] shrink-0 ml-2 tabular-nums" style={{ color: accent }}>
      {rightText}
    </span>
  </div>
);

const MiniParamBar: React.FC<{
  items: { label: string; value: string; pct?: number; active?: boolean }[];
  accent: string;
}> = ({ items, accent }) => (
  <div className="grid grid-cols-4 gap-2 px-2.5 h-[42px] bg-[#0B0B0B] border-t border-[#222222] items-center shrink-0">
    {items.slice(0, 4).map((it, i) => (
      <div key={i} className="min-w-0 flex flex-col justify-between h-[28px]">
        <div className="text-[7px] font-sans uppercase tracking-wider text-[#8C8C8C] truncate leading-none">
          {it.label}
        </div>
        <div className={`text-[10px] font-sans font-bold truncate tabular-nums leading-tight ${it.active ? 'text-[#FF5A1F]' : 'text-white'}`}>
          {it.value}
        </div>
        <div className="h-[2px] w-full bg-[#242424] overflow-hidden">
          {it.pct !== undefined && (
            <div className="h-full" style={{ width: `${Math.max(0, Math.min(100, it.pct))}%`, backgroundColor: accent }} />
          )}
        </div>
      </div>
    ))}
  </div>
);

export const FIRMWARE_EXTRA_MODES = new Set<ScreenMode>([
  'file',
  'saveDialog',
  'audioExport',
  'snapshots',
  'macroAssign',
  'clip',
  'loop',
  'grid',
  'navigate',
  'patternLength',
  'recmode',
  'stepMod',
  'sliceApply',
  'notes',
  'power',
  'storage',
  'usbStorage',
  'factoryReset',
  'login',
  'welcome',
]);

export interface FirmwarePagesDisplayProps {
  screenMode: ScreenMode;
  invention: MaschineInvention;
  allInventions: MaschineInvention[];
  activeGroup: GroupId;
  activeSceneIdx: number;
  sceneCount: number;
  selectedPadId: number;
  baseKeyOffset: number;
  leftSoft: SoftButtonSpec[];
  rightSoft: SoftButtonSpec[];
  leftSlots: HardwareParamSlot[];
  rightSlots: HardwareParamSlot[];
  controlScope: ControlScope;
  accent: string;
  badgeText: string;
  badgeColor: string;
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
  metronomeOn: boolean;
  wifiConnected: boolean;
  audioExportFormat: 'WAV 44.1' | 'WAV 48' | 'AIFF 44.1';
  storageDeviceIdx: number;
  loginCode: string;
  navigateZoom: number;
  onSoftPress: (btnIndex1Based: number) => void;
  onSelectScreenMode?: (mode: ScreenMode) => void;
  onSelectSnapshot?: (slotIdx: number) => void;
  onSelectMacroIdx?: (idx: number) => void;
  onAssignMacro?: (macroIdx: number, paramKey: keyof DspParams, label: string, level: ControlScope) => void;
  onUpdateLoopRange?: (patch: Partial<LoopRange>) => void;
  onUpdateGridSettings?: (patch: Partial<GridSettings>) => void;
  onUpdateRecMode?: (patch: Partial<RecModeState>) => void;
  onSetPatternLengthBars?: (bars: number) => void;
  onSetClipStartBars?: (bars: number) => void;
  onSetSliceApplyMode?: (mode: 'single' | 'group') => void;
  onUpdateStepPLock?: (padId: number, stepIdx: number, vel: number, pitch: number, prob: number) => void;
  onTriggerPad?: (padId: number, velocity?: number) => void;
  onSelectAudioExportFormat?: (fmt: 'WAV 44.1' | 'WAV 48' | 'AIFF 44.1') => void;
  onSelectStorageDevice?: (idx: number) => void;
  onSetNavigateZoom?: (z: number) => void;
  onSelectBrowserIndex?: (idx: number, load?: boolean) => void;
}

export const FirmwarePagesDisplay: React.FC<FirmwarePagesDisplayProps> = (props) => {
  const {
    screenMode,
    invention,
    allInventions,
    activeGroup,
    activeSceneIdx,
    sceneCount,
    selectedPadId,
    baseKeyOffset,
    leftSoft,
    rightSoft,
    accent,
    badgeText,
    badgeColor,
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
    metronomeOn,
    wifiConnected,
    audioExportFormat,
    storageDeviceIdx,
    loginCode,
    navigateZoom,
    onSoftPress,
    onSelectScreenMode,
    onSelectSnapshot,
    onSelectMacroIdx,
    onAssignMacro,
    onUpdateLoopRange,
    onUpdateGridSettings,
    onUpdateRecMode,
    onSetPatternLengthBars,
    onSetClipStartBars,
    onSetSliceApplyMode,
    onUpdateStepPLock,
    onTriggerPad,
    onSelectAudioExportFormat,
    onSelectStorageDevice,
    onSetNavigateZoom,
    onSelectBrowserIndex,
  } = props;

  const activePad = invention.pads[selectedPadId] || invention.pads[0];

  const shell = (left: React.ReactNode, right: React.ReactNode) => (
    <div className="bg-[#000000] p-2 rounded-[2px] border border-[#1B1B1B]">
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <div className="flex flex-col justify-between bg-[#000000] border border-[#1F1F1F] overflow-hidden aspect-[480/272]">
          {left}
        </div>
        <div className="flex flex-col justify-between bg-[#000000] border border-[#1F1F1F] overflow-hidden aspect-[480/272]">
          {right}
        </div>
      </div>
    </div>
  );

  // 1. FILE PAGE (FilePageMK3.lua)
  if (screenMode === 'file') {
    return shell(
      <>
        <SoftBar buttons={leftSoft} onPress={(i) => onSoftPress(i + 1)} />
        <InfoStrip badge="FILE" badgeColor={accent} title={invention.name} rightText={`${invention.bpm} BPM`} accent="#A3A3A3" />
        <div className="flex-1 p-3 bg-[#070707] font-mono flex flex-col justify-between">
          <div className="space-y-1.5">
            <div className="text-[9px] text-[#737373] uppercase">Current Project</div>
            <div className="text-sm font-bold text-white truncate">{invention.name}.mxprj</div>
            <div className="text-[10px] text-[#8E8E8E]">{invention.category} · {sceneCount} Scene{sceneCount > 1 ? 's' : ''} · {patternLengthBars} Bar</div>
          </div>
          <div className="grid grid-cols-3 gap-1.5">
            <button type="button" onClick={() => onSelectScreenMode?.('saveDialog')} className="px-2 py-1.5 bg-[#161616] border border-[#2C2C2C] text-[9px] text-white hover:border-white cursor-pointer">
              SAVE DIALOG
            </button>
            <button type="button" onClick={() => onSelectScreenMode?.('snapshots')} className="px-2 py-1.5 bg-[#161616] border border-[#2C2C2C] text-[9px] text-white hover:border-white cursor-pointer">
              SNAPSHOTS
            </button>
            <button type="button" onClick={() => onSelectScreenMode?.('power')} className="px-2 py-1.5 bg-[#161616] border border-[#2C2C2C] text-[9px] text-[#FF5A1F] hover:border-[#FF5A1F] cursor-pointer">
              POWER MENU
            </button>
          </div>
        </div>
        <MiniParamBar accent={accent} items={[
          { label: 'PROJECT', value: invention.name },
          { label: 'SCENES', value: `${sceneCount}` },
          { label: 'STORAGE', value: 'SD Card' },
          { label: 'FORMAT', value: 'MXPRJ' },
        ]} />
      </>,
      <>
        <SoftBar buttons={rightSoft} onPress={(i) => onSoftPress(i + 5)} />
        <InfoStrip badge="REC" badgeColor="#38BDF8" title="Recent Projects" rightText={`${allInventions.length} ITEMS`} accent="#A3A3A3" />
        <div className="flex-1 bg-[#060606] overflow-y-auto divide-y divide-[#141414]">
          {allInventions.map((inv, idx) => (
            <button
              key={inv.id}
              type="button"
              onClick={() => onSelectBrowserIndex?.(idx, true)}
              className={`w-full px-3 py-2 flex items-center justify-between text-left cursor-pointer ${
                inv.id === invention.id ? 'bg-white text-[#050505] font-bold' : 'text-[#D4D4D4] hover:bg-[#171717]'
              }`}
            >
              <span className="text-[10px] font-sans truncate">{inv.name}</span>
              <span className="text-[9px] font-mono tabular-nums opacity-70">{inv.bpm} BPM</span>
            </button>
          ))}
        </div>
      </>
    );
  }

  // 2. SAVE DIALOG (SaveDialogPageStudio.lua)
  if (screenMode === 'saveDialog') {
    return shell(
      <>
        <SoftBar buttons={leftSoft} onPress={(i) => onSoftPress(i + 1)} />
        <InfoStrip badge="!" badgeColor="#F59E0B" title="Save Changes?" rightText="UNSAVED" accent="#F59E0B" />
        <div className="flex-1 p-5 flex flex-col justify-center bg-[#070707] font-mono space-y-2">
          <div className="text-sm font-bold text-white">Save "{invention.name}"?</div>
          <p className="text-[10px] text-[#9CA3AF] leading-relaxed">
            Your project has unsaved pattern or DSP changes. Choose SAVE to persist to local storage, DISCARD to ignore, or CANCEL to return.
          </p>
        </div>
      </>,
      <>
        <SoftBar buttons={rightSoft} onPress={(i) => onSoftPress(i + 5)} />
        <div className="flex-1 p-5 flex flex-col items-center justify-center bg-[#070707] font-mono text-center gap-2">
          <div className="text-xs text-[#A3A3A3] uppercase">Destination</div>
          <div className="text-sm text-white font-bold">/SD Card/Projects/{invention.name}.mxprj</div>
          <div className="text-[10px] text-[#22C55E]">Ready to save</div>
        </div>
      </>
    );
  }

  // 3. AUDIO EXPORT (AudioExportPageMK3.lua)
  if (screenMode === 'audioExport') {
    const formats: ('WAV 44.1' | 'WAV 48' | 'AIFF 44.1')[] = ['WAV 44.1', 'WAV 48', 'AIFF 44.1'];
    return shell(
      <>
        <SoftBar buttons={leftSoft} onPress={(i) => onSoftPress(i + 1)} />
        <InfoStrip badge="EXP" badgeColor={accent} title="Export Audio" rightText={`${patternLengthBars} BAR`} accent="#A3A3A3" />
        <div className="flex-1 p-3 bg-[#070707] font-mono flex flex-col justify-center gap-2">
          <div className="text-[9px] text-[#8E8E8E] uppercase">Format</div>
          <div className="grid grid-cols-3 gap-1.5">
            {formats.map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => onSelectAudioExportFormat?.(f)}
                className={`py-2 border text-[10px] font-bold cursor-pointer ${
                  audioExportFormat === f ? 'bg-white border-white text-[#050505]' : 'bg-[#121212] border-[#2C2C2C] text-[#D4D4D4]'
                }`}
              >
                {f}
              </button>
            ))}
          </div>
        </div>
        <MiniParamBar accent={accent} items={[
          { label: 'SOURCE', value: `Master` },
          { label: 'RANGE', value: loopRange.enabled ? 'Loop' : `${patternLengthBars} Bar` },
          { label: 'FORMAT', value: audioExportFormat },
          { label: 'BIT DEPTH', value: '24-bit' },
        ]} />
      </>,
      <>
        <SoftBar buttons={rightSoft} onPress={(i) => onSoftPress(i + 5)} />
        <div className="flex-1 p-4 flex flex-col items-center justify-center text-center bg-[#060606] font-mono gap-2">
          <div className="text-sm font-bold text-white uppercase">{invention.name}.wav</div>
          <div className="text-[10px] text-[#A3A3A3]">Stereo 2-channel · {invention.bpm.toFixed(2)} BPM · Normalize OFF</div>
          <div className="text-[10px] text-[#FF5A1F] mt-2">Press EXPORT (Button 8) to open Export Bundle</div>
        </div>
      </>
    );
  }

  // 4. SNAPSHOTS / EXT LOCK (SnapshotsPageStudio.lua)
  if (screenMode === 'snapshots') {
    const bankSlots = snapshots.filter((s) => s.bank === snapshotBank);
    return shell(
      <>
        <SoftBar buttons={leftSoft} onPress={(i) => onSoftPress(i + 1)} />
        <InfoStrip badge="LCK" badgeColor="#F59E0B" title={`Lock Snapshots · Bank ${snapshotBank + 1}`} rightText={`SLOT ${activeSnapshotIdx + 1}`} accent="#F59E0B" />
        <div className="flex-1 p-3 bg-[#070707] font-mono flex flex-col justify-center gap-2">
          <div className="text-xs font-bold text-white">Bank {snapshotBank + 1} · Morphed Lock States</div>
          <p className="text-[10px] text-[#9CA3AF]">
            Click any pad tile on the right display to capture or recall a DSP snapshot. Press UPDATE to overwrite the focused slot or DELETE to clear it.
          </p>
        </div>
        <MiniParamBar accent={accent} items={[
          { label: 'BANK', value: `${snapshotBank + 1} / 2` },
          { label: 'SAVED', value: `${bankSlots.length} / 16` },
          { label: 'MORPH', value: 'Instant' },
          { label: 'TARGET', value: 'DSP + FX' },
        ]} />
      </>,
      <>
        <SoftBar buttons={rightSoft} mergedArrowMode onPress={(i) => onSoftPress(i + 5)} />
        <div className="p-1.5 grid grid-cols-4 gap-1 flex-1 bg-[#050505] min-h-0">
          {PAD_ROWS.flat().map((slotIdx) => {
            const snap = bankSlots.find((s) => s.id === slotIdx);
            const isSel = slotIdx === activeSnapshotIdx;
            return (
              <button
                key={slotIdx}
                type="button"
                onClick={() => onSelectSnapshot?.(slotIdx)}
                className={`px-2 py-1 border flex flex-col justify-between text-left cursor-pointer ${
                  isSel
                    ? 'bg-white border-white text-[#050505]'
                    : snap
                    ? 'bg-[#1D1A12] border-[#F59E0B] text-white'
                    : 'bg-[#101010] border-[#262626] text-[#666666]'
                }`}
              >
                <span className="text-[8px] font-mono flex items-center gap-1">
                  <Lock className="w-2.5 h-2.5" /> {slotIdx + 1}
                </span>
                <span className="text-[9px] font-sans font-semibold truncate">
                  {snap ? snap.name : 'Empty'}
                </span>
              </button>
            );
          })}
        </div>
      </>
    );
  }

  // 5. MACRO ASSIGN (MacroAssignPage.lua)
  if (screenMode === 'macroAssign') {
    const activeMacro = macroAssignments[selectedMacroIdx] || macroAssignments[0];
    return shell(
      <>
        <SoftBar buttons={leftSoft} onPress={(i) => onSoftPress(i + 1)} />
        <InfoStrip badge="SET" badgeColor={accent} title={`Assign Macro ${selectedMacroIdx + 1}`} rightText={macroAssignTarget.toUpperCase()} accent="#A3A3A3" />
        <div className="flex-1 p-2 grid grid-cols-2 grid-rows-4 gap-1 bg-[#070707]">
          {macroAssignments.map((m, idx) => (
            <button
              key={m.id}
              type="button"
              onClick={() => onSelectMacroIdx?.(idx)}
              className={`px-2 border flex items-center justify-between text-left cursor-pointer ${
                idx === selectedMacroIdx ? 'bg-white border-white text-[#050505]' : 'bg-[#131313] border-[#262626] text-white'
              }`}
            >
              <span className="text-[8px] font-mono font-bold">M{idx + 1}</span>
              <span className="text-[9px] font-sans font-semibold truncate ml-1">{m.label}</span>
            </button>
          ))}
        </div>
      </>,
      <>
        <SoftBar buttons={rightSoft} mergedArrowMode onPress={(i) => onSoftPress(i + 5)} />
        <InfoStrip badge={`M${selectedMacroIdx + 1}`} badgeColor="#38BDF8" title={activeMacro?.label || 'Unassigned'} rightText="PICK PARAM" accent="#A3A3A3" />
        <div className="flex-1 p-2 grid grid-cols-3 gap-1 bg-[#060606] content-start overflow-y-auto">
          {DSP_PARAM_OPTIONS.map((opt) => {
            const bound = activeMacro?.paramKey === opt.key;
            return (
              <button
                key={opt.key}
                type="button"
                onClick={() => onAssignMacro?.(selectedMacroIdx, opt.key, opt.label, macroAssignTarget)}
                className={`px-2 py-2 border text-[9px] font-mono font-bold cursor-pointer ${
                  bound ? 'bg-[#FF5A1F] border-[#FF5A1F] text-[#050505]' : 'bg-[#141414] border-[#2A2A2A] text-[#E5E5E5] hover:border-white'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </>
    );
  }

  // 6. CLIP MODE (ClipPageStudio.lua)
  if (screenMode === 'clip') {
    return shell(
      <>
        <SoftBar buttons={leftSoft} onPress={(i) => onSoftPress(i + 1)} />
        <InfoStrip badge={badgeText} badgeColor={badgeColor} title={`Clip · Group ${activeGroup}`} rightText={`${patternLengthBars} BAR`} accent="#A3A3A3" />
        <div className="flex-1 p-2 flex flex-col gap-1 bg-[#060606]">
          <div className="grid grid-cols-8 gap-1 h-4 text-[7px] font-mono text-[#737373]">
            {Array.from({ length: 8 }).map((_, i) => (
              <div key={i} className={`text-center ${i >= clipStartBars && i < clipStartBars + patternLengthBars ? 'text-white font-bold' : ''}`}>
                {i + 1}
              </div>
            ))}
          </div>
          {GROUP_IDS.map((gid) => {
            const gCol = GROUP_COLORS[gid];
            return (
              <div key={gid} className="flex-1 grid grid-cols-[18px_1fr] gap-1 items-stretch">
                <span className="text-[7px] font-mono font-bold flex items-center justify-center bg-[#151515] text-white" style={{ borderLeft: `2px solid ${gCol}` }}>
                  {gid}
                </span>
                <div className="grid grid-cols-8 gap-[2px]">
                  {Array.from({ length: 8 }).map((_, b) => {
                    const active = b >= clipStartBars && b < clipStartBars + patternLengthBars && gid === activeGroup;
                    return (
                      <button
                        key={b}
                        type="button"
                        onClick={() => onSetClipStartBars?.(b)}
                        className={`cursor-pointer ${active ? 'border border-white' : ''}`}
                        style={{ backgroundColor: active ? gCol : '#121212' }}
                      />
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
        <MiniParamBar accent={accent} items={[
          { label: 'POSITION', value: `${clipStartBars + 1}.1.1`, pct: (clipStartBars / 7) * 100 },
          { label: 'START', value: `${clipStartBars + 1}.1.1` },
          { label: 'LENGTH', value: `${patternLengthBars} Bar`, pct: (patternLengthBars / 8) * 100 },
          { label: 'GROUP', value: activeGroup },
        ]} />
      </>,
      <>
        <SoftBar buttons={rightSoft} onPress={(i) => onSoftPress(i + 5)} />
        <div className="p-1.5 grid grid-cols-4 gap-1 flex-1 bg-[#050505] min-h-0">
          {PAD_ROWS.flat().map((idx) => {
            const active = idx === activeSceneIdx;
            const col = GROUP_COLORS[GROUP_IDS[idx % 8]];
            return (
              <button
                key={idx}
                type="button"
                onClick={() => onSetClipStartBars?.(idx % 8)}
                className={`px-2 py-1 border flex flex-col justify-between text-left cursor-pointer ${
                  active ? 'border-white text-[#050505]' : 'border-[#262626] bg-[#121212] text-white'
                }`}
                style={{ backgroundColor: active ? col : undefined, borderLeftWidth: '3px', borderLeftColor: col }}
              >
                <span className="text-[8px] font-mono">{idx + 1}</span>
                <span className="text-[9px] font-sans font-semibold truncate">Clip {idx + 1}</span>
              </button>
            );
          })}
        </div>
      </>
    );
  }

  // 7. LOOP MODE (LoopPageBase.lua / LoopPageStudio.lua)
  if (screenMode === 'loop') {
    return shell(
      <>
        <SoftBar buttons={leftSoft} onPress={(i) => onSoftPress(i + 1)} />
        <InfoStrip badge="LP" badgeColor={loopRange.enabled ? accent : '#525252'} title="Loop Range" rightText={loopRange.enabled ? 'ACTIVE' : 'OFF'} accent={accent} />
        <div className="flex-1 p-3 bg-[#060606] flex flex-col justify-center gap-3 font-mono">
          <div className="grid grid-cols-8 gap-1 h-12">
            {Array.from({ length: 8 }).map((_, i) => {
              const inLoop = i >= loopRange.startBar && i < loopRange.startBar + loopRange.lengthBars;
              return (
                <button
                  key={i}
                  type="button"
                  onClick={() => onUpdateLoopRange?.({ startBar: i })}
                  className={`border flex flex-col items-center justify-center text-[9px] font-bold cursor-pointer ${
                    inLoop ? 'border-white text-[#050505]' : 'border-[#262626] bg-[#121212] text-[#737373]'
                  }`}
                  style={{ backgroundColor: inLoop ? (loopRange.enabled ? accent : '#525252') : undefined }}
                >
                  {i + 1}
                </button>
              );
            })}
          </div>
          <div className="flex items-center justify-between text-[9px] text-[#A3A3A3]">
            <span>START: BAR {loopRange.startBar + 1}</span>
            <span>END: BAR {Math.min(8, loopRange.startBar + loopRange.lengthBars)}</span>
          </div>
        </div>
        <MiniParamBar accent={accent} items={[
          { label: 'POSITION', value: `${loopRange.startBar + 1}.1.1`, pct: (loopRange.startBar / 7) * 100 },
          { label: 'START', value: `Bar ${loopRange.startBar + 1}` },
          { label: 'LENGTH', value: `${loopRange.lengthBars} Bar`, pct: (loopRange.lengthBars / 8) * 100 },
          { label: 'MODE', value: loopRange.sceneLoop ? 'Scene' : 'Song', active: loopRange.sceneLoop },
        ]} />
      </>,
      <>
        <SoftBar buttons={rightSoft} onPress={(i) => onSoftPress(i + 5)} />
        <div className="flex-1 p-4 flex flex-col items-center justify-center gap-3 bg-[#060606] font-mono">
          <div className="text-[10px] text-[#8E8E8E] uppercase">Loop Length</div>
          <div className="grid grid-cols-4 gap-2 w-full">
            {[1, 2, 4, 8].map((len) => (
              <button
                key={len}
                type="button"
                onClick={() => onUpdateLoopRange?.({ lengthBars: len })}
                className={`py-3 border text-xs font-bold cursor-pointer ${
                  loopRange.lengthBars === len ? 'bg-white border-white text-[#050505]' : 'bg-[#121212] border-[#2C2C2C] text-white'
                }`}
              >
                {len}B
              </button>
            ))}
          </div>
        </div>
      </>
    );
  }

  // 8. GRID MODE (GridPageStudio.lua)
  if (screenMode === 'grid') {
    const perfOpts: GridSettings['performSubdiv'][] = ['1/4', '1/8', '1/16', 'OFF'];
    const arrOpts: GridSettings['arrangeSubdiv'][] = ['1/1', '1/2', '1/4', '1/8', '1/16'];
    return shell(
      <>
        <SoftBar buttons={leftSoft} onPress={(i) => onSoftPress(i + 1)} />
        <InfoStrip badge="GRD" badgeColor={accent} title={`Grid · ${gridSettings.mode.toUpperCase()}`} rightText={gridSettings.quickMode ? 'QUICK' : 'NORMAL'} accent="#A3A3A3" />
        <div className="flex-1 p-3 flex flex-col justify-center gap-2 bg-[#070707] font-mono">
          <div className="text-[9px] text-[#8E8E8E] uppercase">Perform Grid</div>
          <div className="grid grid-cols-4 gap-1.5">
            {perfOpts.map((o) => (
              <button
                key={o}
                type="button"
                onClick={() => onUpdateGridSettings?.({ performSubdiv: o, mode: 'perform' })}
                className={`py-2 border text-[10px] font-bold cursor-pointer ${
                  gridSettings.performSubdiv === o ? 'bg-white border-white text-[#050505]' : 'bg-[#141414] border-[#2B2B2B] text-white'
                }`}
              >
                {o}
              </button>
            ))}
          </div>
        </div>
        <MiniParamBar accent={accent} items={[
          { label: 'PERFORM', value: gridSettings.performSubdiv },
          { label: 'ARRANGE', value: gridSettings.arrangeSubdiv },
          { label: 'STEP', value: gridSettings.stepEnabled ? 'ON' : 'OFF', active: gridSettings.stepEnabled },
          { label: 'QUICK', value: gridSettings.quickMode ? 'ON' : 'OFF' },
        ]} />
      </>,
      <>
        <SoftBar buttons={rightSoft} onPress={(i) => onSoftPress(i + 5)} />
        <div className="flex-1 p-3 flex flex-col justify-center gap-2 bg-[#060606] font-mono">
          <div className="text-[9px] text-[#8E8E8E] uppercase">Arrange Grid</div>
          <div className="grid grid-cols-5 gap-1.5">
            {arrOpts.map((o) => (
              <button
                key={o}
                type="button"
                onClick={() => onUpdateGridSettings?.({ arrangeSubdiv: o, mode: 'arrange' })}
                className={`py-2 border text-[10px] font-bold cursor-pointer ${
                  gridSettings.arrangeSubdiv === o ? 'bg-[#FF5A1F] border-[#FF5A1F] text-[#050505]' : 'bg-[#141414] border-[#2B2B2B] text-white'
                }`}
              >
                {o}
              </button>
            ))}
          </div>
        </div>
      </>
    );
  }

  // 9. NAVIGATE PAGE (NavigatePageStudio.lua)
  if (screenMode === 'navigate') {
    return shell(
      <>
        <SoftBar buttons={leftSoft} onPress={(i) => onSoftPress(i + 1)} />
        <InfoStrip badge="NAV" badgeColor="#38BDF8" title="Navigate & Page Overview" rightText={`ZOOM ${navigateZoom}%`} accent="#38BDF8" />
        <div className="flex-1 p-3 bg-[#070707] font-mono grid grid-cols-4 gap-1.5 content-center">
          {(['control', 'mixer', 'sampling', 'ideas', 'scene', 'pattern', 'events', 'step'] as ScreenMode[]).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => onSelectScreenMode?.(m)}
              className="py-2.5 border border-[#2B2B2B] bg-[#141414] hover:border-white text-[9px] font-bold uppercase text-white cursor-pointer"
            >
              {m}
            </button>
          ))}
        </div>
      </>,
      <>
        <SoftBar buttons={rightSoft} onPress={(i) => onSoftPress(i + 5)} />
        <div className="flex-1 p-4 flex flex-col justify-center gap-3 bg-[#060606] font-mono">
          <div className="text-[10px] text-[#A3A3A3] uppercase">Timeline Zoom</div>
          <div className="h-4 bg-[#141414] border border-[#2A2A2A] overflow-hidden">
            <div className="h-full" style={{ width: `${Math.min(100, Math.max(10, navigateZoom / 2))}%`, backgroundColor: accent }} />
          </div>
          <div className="flex justify-between">
            <button type="button" onClick={() => onSetNavigateZoom?.(Math.max(50, navigateZoom - 25))} className="px-3 py-1 bg-[#1A1A1A] border border-[#333] text-xs text-white cursor-pointer">-</button>
            <span className="text-xs text-white font-bold">{navigateZoom}%</span>
            <button type="button" onClick={() => onSetNavigateZoom?.(Math.min(200, navigateZoom + 25))} className="px-3 py-1 bg-[#1A1A1A] border border-[#333] text-xs text-white cursor-pointer">+</button>
          </div>
        </div>
      </>
    );
  }

  // 10. PATTERN LENGTH (PatternLengthPageStudio.lua)
  if (screenMode === 'patternLength') {
    return shell(
      <>
        <SoftBar buttons={leftSoft} onPress={(i) => onSoftPress(i + 1)} />
        <InfoStrip badge="LEN" badgeColor={accent} title={`Pattern Length · Group ${activeGroup}`} rightText={`${patternLengthBars} BAR`} accent="#A3A3A3" />
        <div className="flex-1 p-4 flex flex-col justify-center gap-3 bg-[#070707] font-mono">
          <div className="grid grid-cols-4 gap-2">
            {[1, 2, 4, 8].map((bars) => (
              <button
                key={bars}
                type="button"
                onClick={() => onSetPatternLengthBars?.(bars)}
                className={`py-4 border text-sm font-bold cursor-pointer ${
                  patternLengthBars === bars ? 'bg-white border-white text-[#050505]' : 'bg-[#141414] border-[#2C2C2C] text-white'
                }`}
              >
                {bars} Bar
              </button>
            ))}
          </div>
        </div>
        <MiniParamBar accent={accent} items={[
          { label: 'LENGTH', value: `${patternLengthBars} Bar`, pct: (patternLengthBars / 8) * 100 },
          { label: 'STEPS', value: `${patternLengthBars * 16}` },
          { label: 'METRO', value: metronomeOn ? 'ON' : 'OFF', active: metronomeOn },
          { label: 'SIG', value: `${recMode.signatureNum}/${recMode.signatureDen}` },
        ]} />
      </>,
      <>
        <SoftBar buttons={rightSoft} onPress={(i) => onSoftPress(i + 5)} />
        <div className="flex-1 p-4 flex flex-col items-center justify-center bg-[#060606] font-mono gap-2 text-center">
          <div className="text-2xl font-bold text-white tabular-nums">{patternLengthBars}.0.0</div>
          <div className="text-[10px] text-[#8E8E8E]">{patternLengthBars * 4} Beats · {patternLengthBars * 16} Sixteenth Steps</div>
        </div>
      </>
    );
  }

  // 11. REC MODE (RecModePageStudio.lua)
  if (screenMode === 'recmode') {
    return shell(
      <>
        <SoftBar buttons={leftSoft} onPress={(i) => onSoftPress(i + 1)} />
        <InfoStrip badge="REC" badgeColor="#EF4444" title="Recording & Metronome" rightText={metronomeOn ? 'METRO ON' : 'METRO OFF'} accent="#EF4444" />
        <div className="flex-1 p-3 flex flex-col justify-center gap-3 bg-[#070707] font-mono">
          <div className="text-[9px] text-[#8E8E8E] uppercase">Count-In</div>
          <div className="grid grid-cols-4 gap-1.5">
            {[0, 1, 2, 4].map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => onUpdateRecMode?.({ countInBars: c })}
                className={`py-2 border text-[10px] font-bold cursor-pointer ${
                  recMode.countInBars === c ? 'bg-white border-white text-[#050505]' : 'bg-[#141414] border-[#2C2C2C] text-white'
                }`}
              >
                {c === 0 ? 'OFF' : `${c} Bar`}
              </button>
            ))}
          </div>
        </div>
        <MiniParamBar accent={accent} items={[
          { label: 'COUNT-IN', value: recMode.countInBars === 0 ? 'Off' : `${recMode.countInBars} Bar` },
          { label: 'QUANTIZE', value: recMode.quantizeInput.toUpperCase() },
          { label: 'METRO VOL', value: `${recMode.metronomeVolume}%`, pct: recMode.metronomeVolume },
          { label: 'TIME SIG', value: `${recMode.signatureNum}/${recMode.signatureDen}` },
        ]} />
      </>,
      <>
        <SoftBar buttons={rightSoft} onPress={(i) => onSoftPress(i + 5)} />
        <div className="flex-1 p-3 flex flex-col justify-center gap-2 bg-[#060606] font-mono">
          <div className="text-[9px] text-[#8E8E8E] uppercase">Input Quantize</div>
          <div className="grid grid-cols-3 gap-1.5">
            {(['off', 'rec', 'rec+play'] as RecModeState['quantizeInput'][]).map((q) => (
              <button
                key={q}
                type="button"
                onClick={() => onUpdateRecMode?.({ quantizeInput: q })}
                className={`py-2.5 border text-[10px] font-bold uppercase cursor-pointer ${
                  recMode.quantizeInput === q ? 'bg-[#EF4444] border-[#EF4444] text-white' : 'bg-[#141414] border-[#2C2C2C] text-white'
                }`}
              >
                {q}
              </button>
            ))}
          </div>
        </div>
      </>
    );
  }

  // 12. STEP P-LOCK / MOD (StepPageModStudio.lua)
  if (screenMode === 'stepMod') {
    const vel = invention.pattern.steps[selectedPadId]?.[stepModStepIdx] ?? 0;
    const pitch = invention.pattern.pitches?.[selectedPadId]?.[stepModStepIdx] ?? 0;
    const prob = invention.pattern.probabilities?.[selectedPadId]?.[stepModStepIdx] ?? 100;
    return shell(
      <>
        <SoftBar buttons={leftSoft} onPress={(i) => onSoftPress(i + 1)} />
        <InfoStrip badge={`S${stepModStepIdx + 1}`} badgeColor={activePad.color || accent} title={`${activePad.label} · P-Lock`} rightText={vel > 0 ? 'ACTIVE' : 'EMPTY'} accent="#A3A3A3" />
        <div className="flex-1 p-3 flex flex-col justify-center gap-2 bg-[#070707] font-mono">
          <div className="grid grid-cols-3 gap-2">
            <div className="p-2 border border-[#2B2B2B] bg-[#121212] text-center">
              <div className="text-[8px] text-[#8E8E8E]">VELOCITY</div>
              <div className="text-base font-bold text-white tabular-nums">{Math.round(vel * 127)}</div>
            </div>
            <div className="p-2 border border-[#2B2B2B] bg-[#121212] text-center">
              <div className="text-[8px] text-[#8E8E8E]">PITCH</div>
              <div className="text-base font-bold text-white tabular-nums">{pitch >= 0 ? `+${pitch}` : pitch} st</div>
            </div>
            <div className="p-2 border border-[#2B2B2B] bg-[#121212] text-center">
              <div className="text-[8px] text-[#8E8E8E]">PROB</div>
              <div className="text-base font-bold text-[#38BDF8] tabular-nums">{prob}%</div>
            </div>
          </div>
          <div className="grid grid-cols-3 gap-2 pt-1">
            <input type="range" min={0} max={100} value={Math.round(vel * 100)} onChange={(e) => onUpdateStepPLock?.(selectedPadId, stepModStepIdx, Number(e.target.value) / 100, pitch, prob)} />
            <input type="range" min={-24} max={24} value={pitch} onChange={(e) => onUpdateStepPLock?.(selectedPadId, stepModStepIdx, vel || 0.88, Number(e.target.value), prob)} />
            <input type="range" min={0} max={100} value={prob} onChange={(e) => onUpdateStepPLock?.(selectedPadId, stepModStepIdx, vel || 0.88, pitch, Number(e.target.value))} />
          </div>
        </div>
        <MiniParamBar accent={accent} items={[
          { label: 'VELOCITY', value: `${Math.round(vel * 127)}`, pct: vel * 100 },
          { label: 'PITCH', value: `${pitch >= 0 ? '+' : ''}${pitch} st`, pct: ((pitch + 24) / 48) * 100 },
          { label: 'PROBABILITY', value: `${prob}%`, pct: prob },
          { label: 'STEP', value: `${stepModStepIdx + 1} / 16` },
        ]} />
      </>,
      <>
        <SoftBar buttons={rightSoft} onPress={(i) => onSoftPress(i + 5)} />
        <div className="flex-1 p-4 flex flex-col items-center justify-center bg-[#060606] font-mono text-center gap-2">
          <div className="text-[10px] text-[#A3A3A3] uppercase">Per-Step Modulation</div>
          <div className="w-24 h-24 border border-[#333] bg-[#0E0E0E] flex items-end justify-center p-2">
            <div className="w-10 transition-all" style={{ height: `${Math.max(6, vel * 100)}%`, backgroundColor: activePad.color || accent }} />
          </div>
          <div className="text-[10px] text-[#38BDF8]">Trigger Chance: {prob}% (live audio gated)</div>
        </div>
      </>
    );
  }

  // 13. SLICE APPLY (SamplingPageSliceApplyStudio.lua)
  if (screenMode === 'sliceApply') {
    return shell(
      <>
        <SoftBar buttons={leftSoft} onPress={(i) => onSoftPress(i + 1)} />
        <InfoStrip badge="SLC" badgeColor={accent} title={`Apply Slices · ${activePad.label}`} rightText={sliceApplyMode.toUpperCase()} accent="#A3A3A3" />
        <div className="flex-1 p-4 flex flex-col justify-center gap-2 bg-[#070707] font-mono">
          <div className="grid grid-cols-2 gap-2">
            {(['single', 'group'] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => onSetSliceApplyMode?.(m)}
                className={`py-4 border text-xs font-bold uppercase cursor-pointer ${
                  sliceApplyMode === m ? 'bg-white border-white text-[#050505]' : 'bg-[#141414] border-[#2C2C2C] text-white'
                }`}
              >
                {m === 'single' ? 'Single Sound' : `Group ${activeGroup}`}
              </button>
            ))}
          </div>
        </div>
      </>,
      <>
        <SoftBar buttons={rightSoft} onPress={(i) => onSoftPress(i + 5)} />
        <div className="flex-1 p-4 flex flex-col items-center justify-center text-center bg-[#060606] font-mono gap-2">
          <div className="text-sm font-bold text-white">Apply to {sliceApplyMode === 'single' ? activePad.label : `Group ${activeGroup} (16 Pads)`}</div>
          <p className="text-[10px] text-[#9CA3AF]">
            {sliceApplyMode === 'single'
              ? 'Maps detected slices across chromatic keys of this Sound.'
              : 'Distributes detected slices across Pads 1–16 with a generated slice pattern.'}
          </p>
        </div>
      </>
    );
  }

  // 14. NOTES PAGE (NotesPage.lua)
  if (screenMode === 'notes') {
    return shell(
      <>
        <SoftBar buttons={leftSoft} onPress={(i) => onSoftPress(i + 1)} />
        <InfoStrip badge="NT" badgeColor={accent} title={`Notes · ${activePad.label}`} rightText={formatMidiNoteName(48 + baseKeyOffset)} accent="#A3A3A3" />
        <div className="flex-1 p-3 bg-[#070707] flex flex-col justify-center gap-2 font-mono">
          <div className="text-sm font-bold text-white">Smart Strip Notes Mode</div>
          <p className="text-[10px] text-[#9CA3AF]">
            Strum the touch strip or tap any note pad on the right screen to audition intervals from {formatMidiNoteName(48 + baseKeyOffset)}.
          </p>
        </div>
      </>,
      <>
        <SoftBar buttons={rightSoft} onPress={(i) => onSoftPress(i + 5)} />
        <div className="p-1.5 grid grid-cols-4 gap-1 flex-1 bg-[#050505]">
          {PAD_ROWS.flat().map((pid) => (
            <button
              key={pid}
              type="button"
              onClick={() => onTriggerPad?.(pid, 0.9)}
              className="border border-[#2A2A2A] bg-[#141414] hover:border-white text-white flex flex-col justify-between p-1.5 text-left cursor-pointer"
            >
              <span className="text-[8px] font-mono text-[#737373]">{pid + 1}</span>
              <span className="text-[10px] font-mono font-bold">{formatMidiNoteName(48 + baseKeyOffset + pid)}</span>
            </button>
          ))}
        </div>
      </>
    );
  }

  // 15. POWER PAGE (PowerPage.lua)
  if (screenMode === 'power') {
    return shell(
      <>
        <SoftBar buttons={leftSoft} onPress={(i) => onSoftPress(i + 1)} />
        <div className="flex-1 p-5 flex flex-col items-center justify-center text-center bg-[#060606] font-mono gap-2">
          <Power className="w-8 h-8 text-[#FF5A1F]" />
          <div className="text-sm font-bold text-white">You are about to shut down<br />MASCHINE+</div>
          <div className="text-[10px] text-[#8E8E8E]">Do you want to proceed?</div>
        </div>
      </>,
      <>
        <SoftBar buttons={rightSoft} onPress={(i) => onSoftPress(i + 5)} />
        <div className="flex-1 p-5 flex flex-col items-center justify-center text-center bg-[#060606] font-mono gap-1.5 text-[10px] text-[#A3A3A3]">
          <div><span className="text-white font-bold">RESTART</span> — Reboots NativeOS</div>
          <div><span className="text-white font-bold">RECOVERY</span> — Safe firmware restore</div>
          <div><span className="text-[#FF5A1F] font-bold">SHUT DOWN</span> — Safe power off</div>
        </div>
      </>
    );
  }

  // 16. MANAGE STORAGE PAGE (ManageStoragePage.lua)
  if (screenMode === 'storage') {
    const devs = [
      { name: 'SD Card (64 GB)', info: '41.2 GB free · exFAT' },
      { name: 'Internal Storage', info: '2.4 GB free · ext4' },
    ];
    return shell(
      <>
        <SoftBar buttons={leftSoft} onPress={(i) => onSoftPress(i + 1)} />
        <InfoStrip badge="SD" badgeColor="#22C55E" title="Manage Storage" rightText="MOUNTED" accent="#22C55E" />
        <div className="flex-1 p-3 flex flex-col gap-1.5 bg-[#070707] font-mono">
          {devs.map((d, i) => (
            <button
              key={d.name}
              type="button"
              onClick={() => onSelectStorageDevice?.(i)}
              className={`px-3 py-2.5 border flex items-center justify-between text-left cursor-pointer ${
                storageDeviceIdx === i ? 'bg-white border-white text-[#050505]' : 'bg-[#121212] border-[#262626] text-white'
              }`}
            >
              <span className="flex items-center gap-2 text-[10px] font-bold">
                <HardDrive className="w-3.5 h-3.5" /> {d.name}
              </span>
              <span className="text-[9px] opacity-75">{d.info}</span>
            </button>
          ))}
        </div>
      </>,
      <>
        <SoftBar buttons={rightSoft} onPress={(i) => onSoftPress(i + 5)} />
        <div className="flex-1 p-5 flex flex-col items-center justify-center text-center bg-[#060606] font-mono gap-2">
          <div className="text-xs text-white font-bold">Please select the device you want to format or eject</div>
          <div className="text-[10px] text-[#8E8E8E]">Press USB MODE to mount the SD card over USB.</div>
        </div>
      </>
    );
  }

  // 17. USB STORAGE MODE (USBStorageModePage.lua)
  if (screenMode === 'usbStorage') {
    return shell(
      <>
        <SoftBar buttons={leftSoft} onPress={(i) => onSoftPress(i + 1)} />
        <div className="flex-1 p-5 flex flex-col items-center justify-center text-center bg-[#060606] font-mono gap-2">
          <Usb className="w-8 h-8 text-[#38BDF8]" />
          <div className="text-sm font-bold text-white uppercase">STORAGE MODE</div>
          <div className="text-[10px] text-[#9CA3AF]">Connected to computer via USB</div>
        </div>
      </>,
      <>
        <SoftBar buttons={rightSoft} onPress={(i) => onSoftPress(i + 5)} />
        <div className="flex-1 p-5 flex flex-col items-center justify-center text-center bg-[#060606] font-mono">
          <p className="text-[10px] text-[#A3A3A3] leading-relaxed">
            To exit STORAGE MODE, safely eject your SD card on your computer and then press <span className="text-[#FF5A1F] font-bold">DISCONNECT</span>.
          </p>
        </div>
      </>
    );
  }

  // 18. FACTORY RESET (FactoryResetPage.lua)
  if (screenMode === 'factoryReset') {
    return shell(
      <>
        <SoftBar buttons={leftSoft} onPress={(i) => onSoftPress(i + 1)} />
        <div className="flex-1 p-5 flex flex-col items-center justify-center text-center bg-[#060606] font-mono gap-2">
          <div className="text-sm font-bold text-[#EF4444] uppercase">Caution</div>
          <p className="text-[10px] text-[#A3A3A3] leading-relaxed">
            You are about to perform a system reset.<br />This will erase your settings and preferences. This cannot be undone.
          </p>
        </div>
      </>,
      <>
        <SoftBar buttons={rightSoft} onPress={(i) => onSoftPress(i + 5)} />
        <div className="flex-1 p-5 flex flex-col items-center justify-center text-center bg-[#060606] font-mono gap-2">
          <div className="text-xs text-white font-bold">Confirm Factory Reset?</div>
          <div className="text-[10px] text-[#8E8E8E]">Press CANCEL to keep your projects and settings.</div>
        </div>
      </>
    );
  }

  // 19. LOGIN PAGE (LoginPage.lua)
  if (screenMode === 'login') {
    return shell(
      <>
        <SoftBar buttons={leftSoft} onPress={(i) => onSoftPress(i + 1)} />
        <div className="flex-1 p-5 flex flex-col items-center justify-center text-center bg-[#060606] font-mono gap-2">
          <div className="text-xs text-[#A3A3A3]">Native ID Activation</div>
          <div className="text-lg font-bold tracking-[0.25em] text-white">{loginCode}</div>
          <div className="text-[10px] text-[#8E8E8E]">Enter and confirm your code</div>
        </div>
      </>,
      <>
        <SoftBar buttons={rightSoft} onPress={(i) => onSoftPress(i + 5)} />
        <div className="flex-1 p-5 flex flex-col items-center justify-center text-center bg-[#060606] font-mono gap-2">
          <div className="text-xs font-bold text-white">native-instruments.com/login</div>
          <div className="text-[10px] text-[#22C55E]">Refresh after confirming on your device.</div>
        </div>
      </>
    );
  }

  // 20. WELCOME / WIFI / UPDATE (WelcomeSplashPage, WelcomeConnectToWiFiPage, WarningSystemUpdatePage)
  return shell(
    <>
      <SoftBar buttons={leftSoft} onPress={(i) => onSoftPress(i + 1)} />
      <div className="flex-1 p-5 flex flex-col items-center justify-center text-center bg-[#060606] font-mono gap-2">
        {welcomeSubPage === 'wifi' ? (
          <>
            <Wifi className={`w-7 h-7 ${wifiConnected ? 'text-[#22C55E]' : 'text-[#A3A3A3]'}`} />
            <div className="text-sm font-bold text-white">Wi-Fi Setup</div>
            <div className={`text-[10px] ${wifiConnected ? 'text-[#22C55E]' : 'text-[#8E8E8E]'}`}>
              {wifiConnected ? 'Connected' : 'Not Connected'}
            </div>
          </>
        ) : welcomeSubPage === 'update' ? (
          <>
            <div className="text-sm font-bold text-[#F59E0B]">System Update Available</div>
            <div className="text-[10px] text-[#A3A3A3]">Maschine 3.7.3 · NativeOS 2.4.0</div>
          </>
        ) : (
          <>
            <div className="text-lg font-display font-bold tracking-widest text-white">MASCHINE +</div>
            <div className="text-[10px] text-[#A3A3A3]">Welcome to Standalone Mode</div>
          </>
        )}
      </div>
    </>,
    <>
      <SoftBar buttons={rightSoft} onPress={(i) => onSoftPress(i + 5)} />
      <div className="flex-1 p-5 flex flex-col items-center justify-center text-center bg-[#060606] font-mono gap-2">
        {welcomeSubPage === 'wifi' ? (
          <div className="space-y-1 text-[10px] text-[#D4D4D4] w-full max-w-[240px]">
            <div className="px-2 py-1 bg-[#1A1A1A] border border-white flex justify-between">
              <span>Studio-5G</span>
              <span className={wifiConnected ? 'text-[#22C55E]' : 'text-[#8E8E8E]'}>
                {wifiConnected ? 'Connected' : 'Ready'}
              </span>
            </div>
            <div className="px-2 py-1 bg-[#111] border border-[#262626] flex justify-between text-[#8E8E8E]">
              <span>MobileHotspot</span>
              <span>WPA2</span>
            </div>
          </div>
        ) : welcomeSubPage === 'update' ? (
          <p className="text-[10px] text-[#A3A3A3] leading-relaxed">
            Ensure your unit is plugged into power before updating. Press OK to continue to the studio.
          </p>
        ) : (
          <p className="text-[10px] text-[#A3A3A3] leading-relaxed">
            Step 1 of 3: Connect Wi-Fi and check for firmware updates. Press NEXT to continue.
          </p>
        )}
      </div>
    </>
  );
};
