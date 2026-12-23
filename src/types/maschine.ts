export type WorkspaceTab = 'workbench' | 'display' | 'sdk' | 'mcp';

export type ScreenMode =
  | 'control'
  | 'sampling'
  | 'ideas'
  | 'scene'
  | 'mixer'
  | 'browser'
  | 'settings'
  | 'padmode'
  | 'keyboard'
  | 'chords'
  | 'step'
  | 'repeat'
  | 'select'
  | 'mute'
  | 'solo'
  | 'pattern'
  | 'duplicate'
  | 'variation'
  | 'events'
  | 'macro'
  | 'macroAssign'
  | 'file'
  | 'saveDialog'
  | 'audioExport'
  | 'snapshots'
  | 'clip'
  | 'loop'
  | 'grid'
  | 'navigate'
  | 'patternLength'
  | 'recmode'
  | 'stepMod'
  | 'sliceApply'
  | 'notes'
  | 'power'
  | 'storage'
  | 'usbStorage'
  | 'factoryReset'
  | 'login'
  | 'welcome';

export type ScaleMode =
  | 'chromatic'
  | 'major'
  | 'minor'
  | 'dorian'
  | 'pent_min'
  | 'pent_maj'
  | 'blues';

export type ChordType =
  | 'triad'
  | 'min7'
  | 'maj7'
  | 'dom7'
  | 'sus4'
  | 'power5'
  | 'ninth';

export type NoteRepeatRate = '1/4' | '1/8' | '1/16' | '1/32' | '1/8T' | '1/16T';

export type ControlScope = 'master' | 'group' | 'sound';

export type JogWheelMode = 'default' | 'volume' | 'swing' | 'tempo';

export type NativeOsFeatureId =
  | 'ssh'
  | 'custom-vst'
  | 'mcp-server'
  | 'custom-resources';

export type SettingsSubPage = 'unlock' | 'advanced' | 'vst-list';

export interface NativeOsLabState {
  unlocked: boolean;
  subPage: SettingsSubPage;
  selectedFeatureIdx: number; // 0 = overview, 1..4 = SSH, VST, MCP, SCRIPTS
  sshEnabled: boolean;
  vstEnabled: boolean;
  mcpEnabled: boolean;
  scriptsEnabled: boolean;
  sshPassword: string;
  customVsts: string[];
  lastNotice: string;
}

export type PadMode = 'kit' | 'chromatic' | 'chords' | 'step' | '16vel';

export type PadActionMode = 'trigger' | 'select' | 'mute' | 'solo';

export type EncoderBank = 'dsp' | 'fx' | 'timing' | 'master';

export type TouchStripMode = 'perform' | 'pitch' | 'mod' | 'notes';

export type MixerParamMode = 'volume' | 'pan';

export interface QuickEditInfo {
  title: string;
  value: string;
  level: ControlScope;
  mode: JogWheelMode;
}

export type GroupId = 'A' | 'B' | 'C' | 'D' | 'E' | 'F' | 'G' | 'H';

export type VoiceType =
  | 'kick'
  | 'subkick'
  | 'snare'
  | 'clap'
  | 'chat'
  | 'ohat'
  | 'perc'
  | 'rim'
  | 'fmbass'
  | 'zacken'
  | 'chord'
  | 'arp'
  | 'drone'
  | 'zap'
  | 'siren'
  | 'noise';

export type SliceMode = 'detect' | 'split' | 'grid' | 'manual';

export type SampleEditFunc =
  | 'truncate'
  | 'normalize'
  | 'reverse'
  | 'fadeIn'
  | 'fadeOut'
  | 'silence';

export interface SampleSlice {
  id: number;
  start: number; // 0..1 normalized buffer position
  end: number;   // 0..1 normalized buffer position
}

export interface PadSampleRef {
  bufferId: string;
  name: string;
  start: number;      // 0..1
  end: number;        // 0..1
  loopEnabled: boolean;
  loopStart: number;  // 0..1
  loopEnd: number;    // 0..1
  oneShot: boolean;
}

export interface PadConfig {
  id: number; // 0..15
  label: string;
  voice: VoiceType;
  color: string; // Hex LED color
  midiNote: number; // Default 36..51
  baseFreq: number;
  tuneSemis?: number; // -24..+24 semitones (Shift + Pad 13/14/15/16)
  gain: number; // 0..1
  pan?: number; // -1..1 (left..right)
  chokeGroup?: number; // 0 = None, 1..8
  chokeMode?: 'all' | 'sel';
  linkGroup?: number; // 0 = None, 1..8
  linkMode?: 'send' | 'recv';
  muted: boolean;
  solo: boolean;
  sample?: PadSampleRef;
}

export interface EncoderConfig {
  id: number; // 0..7
  paramKey: keyof DspParams;
  label: string;
  min: number;
  max: number;
  unit: string;
  curve: 'linear' | 'log' | 'exp';
  midiCc: number;
  defaultValue: number;
}

export interface HardwareParamSlot {
  id: string;
  section?: string;
  label: string;
  valueText: string;
  value: number;
  min: number;
  max: number;
  defaultValue: number;
  unit: string;
  curve?: 'linear' | 'log' | 'exp';
  isDiscrete?: boolean;
  color?: string;
  onChange: (nextVal: number) => void;
}

export type ChordPlayMode = 'harm' | 'chdset';

export interface DspParams {
  cutoff: number; // 80..14000 Hz
  resonance: number; // 0.5..18 Q
  fmIndex: number; // 0..400 Hz
  drive: number; // 0..100 %
  delayTime: number; // 40..800 ms
  delayFeedback: number; // 0..85 %
  reverbMix: number; // 0..100 %
  oscDetune: number; // 0..50 cents
  lfoRate: number; // 0.1..16 Hz
  lfoDepth: number; // 0..100 %
  swing: number; // 0..65 %
  masterVolume: number; // 0..100 % (defaults to 15%)
}

export interface DspPluginConfig {
  pluginName: string;
  pluginId: string;
  manufacturer: string;
  pluginType: 'instrument' | 'effect';
  oscWaveform: 'sawtooth' | 'square' | 'triangle' | 'sine';
  filterType: 'lowpass' | 'bandpass' | 'highpass';
  saturatorMode: 'tanh' | 'hardclip' | 'wavefold';
  lfoTarget: 'cutoff' | 'fmIndex' | 'pitch';
  pingPongDelay: boolean;
}

export interface DualDisplayConfig {
  accentColor: string;
  leftHeader: string;
  rightHeader: string;
  showOscilloscope: boolean;
  showSpectrumBars: boolean;
  showTelemetryBar: boolean;
  showStepOverview: boolean;
  customBannerText: string;
}

export interface SequencerPattern {
  // 16 pads x 16 steps (0 = off, 0.1..1.0 = velocity)
  steps: number[][];
  // Optional per-step pitch offset in semitones (16 pads x 16 steps)
  pitches?: number[][];
  // Optional per-step trigger probability 0..100 (16 pads x 16 steps)
  probabilities?: number[][];
}

export interface SnapshotSlot {
  id: number; // 0..15 within bank
  bank: number; // 0 or 1
  name: string;
  params: DspParams;
}

export interface MacroAssignment {
  id: number; // 0..7
  targetLevel: ControlScope;
  paramKey: keyof DspParams;
  label: string;
}

export interface LoopRange {
  enabled: boolean;
  sceneLoop: boolean;
  startBar: number;
  lengthBars: number;
}

export interface GridSettings {
  mode: 'perform' | 'arrange' | 'step';
  performSubdiv: '1/4' | '1/8' | '1/16' | 'OFF';
  arrangeSubdiv: '1/1' | '1/2' | '1/4' | '1/8' | '1/16';
  stepEnabled: boolean;
  quickMode: boolean;
}

export interface RecModeState {
  countInBars: number; // 0, 1, 2, 4
  quantizeInput: 'off' | 'rec' | 'rec+play';
  metronomeVolume: number; // 0..100
  signatureNum: number; // 4
  signatureDen: number; // 4
}

export type WelcomeSubPage = 'splash' | 'wifi' | 'update';

export interface GroupBankState {
  name: string;
  color?: string;
  volume?: number; // 0..1 group level
  pan?: number; // -1..1 group pan
  muted?: boolean;
  solo?: boolean;
  pads: PadConfig[];
  pattern: SequencerPattern;
}

export interface MaschineInvention {
  id: string;
  name: string;
  subtitle: string;
  category: string;
  bpm: number;
  updatedAt: string;
  pads: PadConfig[];
  encoders: EncoderConfig[];
  dspParams: DspParams;
  dspPlugin: DspPluginConfig;
  displayConfig: DualDisplayConfig;
  pattern: SequencerPattern;
  groupBanks?: Partial<Record<GroupId, GroupBankState>>;
  scenePatterns?: Record<number, Partial<Record<GroupId, SequencerPattern>>>;
}

export interface McpLogEntry {
  id: string;
  timestamp: string;
  method: string;
  target: 'local-twin' | 'hardware-http';
  status: 'ok' | 'error';
  requestJson: string;
  responseJson: string;
}

export interface LabChecklistItem {
  id: string;
  title: string;
  command: string;
  note: string;
  completed: boolean;
}
