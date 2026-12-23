import {
  EncoderBank,
  EncoderConfig,
  GroupBankState,
  GroupId,
  LabChecklistItem,
  MaschineInvention,
  NativeOsLabState,
  PadConfig,
} from '../types/maschine';

export interface NiLedSwatch {
  index: number;
  name: string;
  hex: string;
}

/**
 * Exact 17-color palette from Maschine+ 3.7.3
 * Scripts/Shared/Helpers/LedColors.lua & stylesheets/Maschine/HW/MaschineStudio/Colors.txt (palette2)
 */
export const NI_LED_PALETTE: NiLedSwatch[] = [
  { index: 0, name: 'Red', hex: '#FF130F' },
  { index: 1, name: 'Maschine Orange', hex: '#FF3C14' },
  { index: 2, name: 'Light Orange', hex: '#FF7800' },
  { index: 3, name: 'Warm Yellow', hex: '#FFB900' },
  { index: 4, name: 'Yellow', hex: '#FFFF00' },
  { index: 5, name: 'Lime', hex: '#92FF00' },
  { index: 6, name: 'Green', hex: '#26FF26' },
  { index: 7, name: 'Mint', hex: '#00D181' },
  { index: 8, name: 'Cyan', hex: '#00B4E9' },
  { index: 9, name: 'Turquis', hex: '#0078FF' },
  { index: 10, name: 'Blue', hex: '#0048FF' },
  { index: 11, name: 'Plum', hex: '#8200FF' },
  { index: 12, name: 'Violett', hex: '#A200C8' },
  { index: 13, name: 'Purple', hex: '#F500C8' },
  { index: 14, name: 'Magenta', hex: '#FF0078' },
  { index: 15, name: 'Fuchsia', hex: '#F7073E' },
  { index: 16, name: 'White', hex: '#FFFFFF' },
];

export const INITIAL_NATIVEOS_LAB_STATE: NativeOsLabState = {
  unlocked: false,
  subPage: 'unlock',
  selectedFeatureIdx: 0,
  sshEnabled: false,
  vstEnabled: false,
  mcpEnabled: false,
  scriptsEnabled: false,
  sshPassword: '',
  customVsts: ['Zacken.vst3', 'Spur.vst3'],
  lastNotice: 'SETTINGS -> SYSTEM -> ADVANCED',
};

export function createGroupBank(
  groupId: GroupId,
  basePads: PadConfig[],
  baseSteps: number[][]
): GroupBankState {
  if (groupId === 'A') {
    return {
      name: 'Main Kit',
      volume: 0.85,
      pads: basePads.map((p) => ({ ...p })),
      pattern: { steps: baseSteps.map((r) => [...r]) },
    };
  }
  if (groupId === 'B') {
    const empty = Array.from({ length: 16 }, () => Array(16).fill(0));
    empty[6] = generateEuclideanPattern(5, 16, 1);
    empty[7] = generateEuclideanPattern(3, 16, 2);
    return {
      name: 'Perc Loop',
      volume: 0.85,
      pads: basePads.map((p) => ({ ...p, color: '#00D181' })),
      pattern: { steps: empty },
    };
  }
  if (groupId === 'C') {
    const empty = Array.from({ length: 16 }, () => Array(16).fill(0));
    empty[8] = [0.85, 0, 0, 0.7, 0, 0, 0.8, 0, 0.85, 0, 0, 0, 0.78, 0, 0, 0];
    return {
      name: 'FM Bass',
      volume: 0.85,
      pads: basePads.map((p) => ({ ...p, color: '#00B4E9' })),
      pattern: { steps: empty },
    };
  }
  if (groupId === 'D') {
    const empty = Array.from({ length: 16 }, () => Array(16).fill(0));
    empty[12] = [0, 0, 0.82, 0, 0, 0, 0, 0, 0, 0, 0, 0.76, 0, 0, 0, 0];
    return {
      name: 'Dub Chords',
      volume: 0.85,
      pads: basePads.map((p) => ({ ...p, color: '#0078FF' })),
      pattern: { steps: empty },
    };
  }
  const groupColors: Record<GroupId, string> = {
    A: '#FFB900',
    B: '#00D181',
    C: '#00B4E9',
    D: '#0078FF',
    E: '#FF0078',
    F: '#F7073E',
    G: '#FFFF00',
    H: '#FF7800',
  };
  return {
    name: `Group ${groupId}`,
    volume: 0.85,
    pads: basePads.map((p) => ({ ...p, color: groupColors[groupId] })),
    pattern: { steps: Array.from({ length: 16 }, () => Array(16).fill(0)) },
  };
}

/**
 * Bjorklund Euclidean rhythm generator.
 * Distributes `pulses` evenly across `steps` with optional `rotation`.
 */
export function generateEuclideanPattern(
  pulses: number,
  steps: number = 16,
  rotation: number = 0
): number[] {
  const clampedSteps = Math.max(1, Math.min(16, steps));
  const clampedPulses = Math.max(0, Math.min(clampedSteps, pulses));

  if (clampedPulses === 0) {
    return Array(clampedSteps).fill(0);
  }
  if (clampedPulses === clampedSteps) {
    return Array(clampedSteps).fill(0.88);
  }

  let pattern: number[][] = [];
  let remainder: number[][] = [];

  for (let i = 0; i < clampedPulses; i++) {
    pattern.push([1]);
  }
  for (let i = 0; i < clampedSteps - clampedPulses; i++) {
    remainder.push([0]);
  }

  while (remainder.length > 1) {
    const nextPattern: number[][] = [];
    const minLen = Math.min(pattern.length, remainder.length);
    for (let i = 0; i < minLen; i++) {
      nextPattern.push([...pattern[i], ...remainder[i]]);
    }
    const leftover =
      pattern.length > remainder.length
        ? pattern.slice(minLen)
        : remainder.slice(minLen);

    pattern = nextPattern;
    remainder = leftover;
  }

  const flat = [...pattern, ...remainder].flat();
  const rot = ((rotation % clampedSteps) + clampedSteps) % clampedSteps;
  const rotated = [...flat.slice(rot), ...flat.slice(0, rot)];

  return rotated.map((v, idx) => (v ? (idx % 4 === 0 ? 0.96 : 0.78) : 0));
}

export const DEFAULT_ENCODERS: EncoderConfig[] = [
  {
    id: 0,
    paramKey: 'cutoff',
    label: 'Cutoff',
    min: 120,
    max: 12000,
    unit: 'Hz',
    curve: 'log',
    midiCc: 14,
    defaultValue: 3200,
  },
  {
    id: 1,
    paramKey: 'resonance',
    label: 'Reso Q',
    min: 0.7,
    max: 16,
    unit: 'Q',
    curve: 'linear',
    midiCc: 15,
    defaultValue: 4.2,
  },
  {
    id: 2,
    paramKey: 'fmIndex',
    label: 'FM Index',
    min: 0,
    max: 360,
    unit: 'Hz',
    curve: 'linear',
    midiCc: 16,
    defaultValue: 95,
  },
  {
    id: 3,
    paramKey: 'drive',
    label: 'Drive',
    min: 0,
    max: 100,
    unit: '%',
    curve: 'linear',
    midiCc: 17,
    defaultValue: 28,
  },
  {
    id: 4,
    paramKey: 'delayTime',
    label: 'Spur Time',
    min: 60,
    max: 720,
    unit: 'ms',
    curve: 'linear',
    midiCc: 18,
    defaultValue: 280,
  },
  {
    id: 5,
    paramKey: 'delayFeedback',
    label: 'Feedback',
    min: 0,
    max: 82,
    unit: '%',
    curve: 'linear',
    midiCc: 19,
    defaultValue: 38,
  },
  {
    id: 6,
    paramKey: 'reverbMix',
    label: 'Space',
    min: 0,
    max: 100,
    unit: '%',
    curve: 'linear',
    midiCc: 20,
    defaultValue: 24,
  },
  {
    id: 7,
    paramKey: 'lfoRate',
    label: 'LFO Rate',
    min: 0.2,
    max: 12,
    unit: 'Hz',
    curve: 'log',
    midiCc: 21,
    defaultValue: 2.4,
  },
];

export function createBasePads(accent: string = '#FF5A1F'): PadConfig[] {
  return [
    { id: 0, label: 'Kick 909', voice: 'kick', color: '#38BDF8', midiNote: 36, baseFreq: 54, gain: 0.95, muted: false, solo: false },
    { id: 1, label: 'Sub Kick', voice: 'subkick', color: '#EC4899', midiNote: 37, baseFreq: 44, gain: 0.9, muted: false, solo: false },
    { id: 2, label: 'Snare Snap', voice: 'snare', color: '#34D399', midiNote: 38, baseFreq: 190, gain: 0.85, muted: false, solo: false },
    { id: 3, label: 'Clap Crisp', voice: 'clap', color: '#34D399', midiNote: 39, baseFreq: 850, gain: 0.8, muted: false, solo: false },
    { id: 4, label: 'Closed Hat', voice: 'chat', color: '#EC4899', midiNote: 40, baseFreq: 6800, gain: 0.72, muted: false, solo: false },
    { id: 5, label: 'Open Hat', voice: 'ohat', color: '#EC4899', midiNote: 41, baseFreq: 5400, gain: 0.72, muted: false, solo: false },
    { id: 6, label: 'Metal Perc', voice: 'perc', color: '#FBBF24', midiNote: 42, baseFreq: 420, gain: 0.75, muted: false, solo: false },
    { id: 7, label: 'Rim Click', voice: 'rim', color: '#34D399', midiNote: 43, baseFreq: 1120, gain: 0.75, muted: false, solo: false },
    { id: 8, label: 'FM Bass C2', voice: 'fmbass', color: '#38BDF8', midiNote: 44, baseFreq: 65.41, gain: 0.85, muted: false, solo: false },
    { id: 9, label: 'FM Bass Eb2', voice: 'fmbass', color: '#38BDF8', midiNote: 45, baseFreq: 77.78, gain: 0.85, muted: false, solo: false },
    { id: 10, label: 'Zacken G3', voice: 'zacken', color: '#38BDF8', midiNote: 46, baseFreq: 196.0, gain: 0.78, muted: false, solo: false },
    { id: 11, label: 'Zacken Bb3', voice: 'zacken', color: '#38BDF8', midiNote: 47, baseFreq: 233.08, gain: 0.78, muted: false, solo: false },
    { id: 12, label: 'Dub Chord', voice: 'chord', color: '#F59E0B', midiNote: 48, baseFreq: 261.63, gain: 0.75, muted: false, solo: false },
    { id: 13, label: 'Arp Pluck', voice: 'arp', color: accent, midiNote: 49, baseFreq: 392.0, gain: 0.75, muted: false, solo: false },
    { id: 14, label: 'Dub Siren', voice: 'siren', color: '#FBBF24', midiNote: 50, baseFreq: 523.25, gain: 0.65, muted: false, solo: false },
    { id: 15, label: 'Tape Noise', voice: 'noise', color: '#F59E0B', midiNote: 51, baseFreq: 1200, gain: 0.6, muted: false, solo: false },
  ];
}

function emptySteps(): number[][] {
  return Array.from({ length: 16 }, () => Array(16).fill(0));
}

export const STARTER_INVENTIONS: MaschineInvention[] = [
  {
    id: 'inv-zacken-acid',
    name: 'Zacken FM Acid Box',
    subtitle: 'Custom 2-Op FM Synth & 909 Groove for NativeOS',
    category: 'VST3 Synth',
    bpm: 126,
    updatedAt: '2026-12-16',
    pads: createBasePads('#FF5A1F'),
    encoders: DEFAULT_ENCODERS,
    dspParams: {
      cutoff: 2800,
      resonance: 6.4,
      fmIndex: 135,
      drive: 34,
      delayTime: 238,
      delayFeedback: 36,
      reverbMix: 22,
      oscDetune: 12,
      lfoRate: 2.1,
      lfoDepth: 28,
      swing: 12,
      masterVolume: 15,
    },
    dspPlugin: {
      pluginName: 'ZackenAcidLab',
      pluginId: 'ZckA',
      manufacturer: 'LabUser',
      pluginType: 'instrument',
      oscWaveform: 'sawtooth',
      filterType: 'lowpass',
      saturatorMode: 'tanh',
      lfoTarget: 'cutoff',
      pingPongDelay: true,
    },
    displayConfig: {
      accentColor: '#FF5A1F',
      leftHeader: 'ZACKEN ACID // DSP',
      rightHeader: 'MACRO PAGE 1/2',
      showOscilloscope: true,
      showSpectrumBars: true,
      showTelemetryBar: true,
      showStepOverview: true,
      customBannerText: 'NATIVEOS RT-KERNEL · ATOM E3940',
    },
    pattern: (() => {
      const steps = emptySteps();
      // Kick 4-on-floor
      steps[0] = [0.95, 0, 0, 0, 0.92, 0, 0, 0, 0.95, 0, 0, 0, 0.9, 0, 0, 0.4];
      // Snare on 5 & 13
      steps[2] = [0, 0, 0, 0, 0.88, 0, 0, 0, 0, 0, 0, 0, 0.9, 0, 0, 0];
      // Closed hat 16th groove
      steps[4] = [0.6, 0.35, 0.8, 0.35, 0.6, 0.35, 0.85, 0.4, 0.6, 0.35, 0.8, 0.35, 0.6, 0.45, 0.88, 0.5];
      // Open hat offbeat
      steps[5] = [0, 0, 0.72, 0, 0, 0, 0.72, 0, 0, 0, 0.72, 0, 0, 0, 0.76, 0];
      // FM Bass C2 & Eb2 syncopated
      steps[8] = [0.9, 0, 0.7, 0, 0, 0.8, 0, 0, 0.88, 0, 0, 0.75, 0, 0, 0, 0];
      steps[9] = [0, 0, 0, 0.75, 0, 0, 0, 0.8, 0, 0, 0.7, 0, 0, 0.85, 0, 0];
      // Zacken lead stabs
      steps[10] = [0, 0, 0, 0, 0, 0, 0.78, 0, 0, 0, 0, 0, 0, 0, 0.82, 0];
      return { steps };
    })(),
  },
  {
    id: 'inv-spur-dub',
    name: 'Spur Dub Tape Matrix',
    subtitle: 'Ping-pong tape delay & minor dub chord generator',
    category: 'VST3 FX',
    bpm: 118,
    updatedAt: '2026-12-16',
    pads: createBasePads('#0EA5E9').map((p) =>
      p.id === 12
        ? { ...p, color: '#0EA5E9', label: 'Min7 Stab' }
        : p.id === 14
        ? { ...p, color: '#F59E0B', label: 'Dub Siren' }
        : p
    ),
    encoders: DEFAULT_ENCODERS,
    dspParams: {
      cutoff: 1950,
      resonance: 3.1,
      fmIndex: 48,
      drive: 22,
      delayTime: 381,
      delayFeedback: 64,
      reverbMix: 48,
      oscDetune: 18,
      lfoRate: 0.75,
      lfoDepth: 42,
      swing: 24,
      masterVolume: 15,
    },
    dspPlugin: {
      pluginName: 'SpurTapeMatrix',
      pluginId: 'Spur',
      manufacturer: 'LabUser',
      pluginType: 'effect',
      oscWaveform: 'triangle',
      filterType: 'bandpass',
      saturatorMode: 'wavefold',
      lfoTarget: 'cutoff',
      pingPongDelay: true,
    },
    displayConfig: {
      accentColor: '#0EA5E9',
      leftHeader: 'SPUR DUB // TAPE',
      rightHeader: 'DELAY & SPACE',
      showOscilloscope: true,
      showSpectrumBars: false,
      showTelemetryBar: true,
      showStepOverview: true,
      customBannerText: 'PING-PONG TAPE LOOP · 381 MS',
    },
    pattern: (() => {
      const steps = emptySteps();
      steps[1] = [0.95, 0, 0, 0, 0, 0, 0.75, 0, 0, 0, 0.88, 0, 0, 0, 0, 0];
      steps[7] = [0, 0, 0, 0, 0.85, 0, 0, 0, 0, 0, 0, 0, 0.82, 0, 0, 0];
      steps[4] = generateEuclideanPattern(7, 16, 1);
      steps[12] = [0, 0, 0.88, 0, 0, 0, 0, 0, 0, 0, 0, 0.84, 0, 0, 0, 0];
      steps[14] = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0.7, 0];
      return { steps };
    })(),
  },
  {
    id: 'inv-euclidean-lab',
    name: 'Euclidean Polyrhythm Lab',
    subtitle: 'Bjorklund E(5,16) / E(7,16) / E(3,16) polymetric engine',
    category: 'MCP Script',
    bpm: 132,
    updatedAt: '2026-12-16',
    pads: createBasePads('#84CC16'),
    encoders: DEFAULT_ENCODERS,
    dspParams: {
      cutoff: 4800,
      resonance: 3.8,
      fmIndex: 185,
      drive: 42,
      delayTime: 170,
      delayFeedback: 32,
      reverbMix: 18,
      oscDetune: 8,
      lfoRate: 4.5,
      lfoDepth: 22,
      swing: 6,
      masterVolume: 15,
    },
    dspPlugin: {
      pluginName: 'EuclidCore',
      pluginId: 'Eucl',
      manufacturer: 'LabUser',
      pluginType: 'instrument',
      oscWaveform: 'square',
      filterType: 'lowpass',
      saturatorMode: 'hardclip',
      lfoTarget: 'fmIndex',
      pingPongDelay: false,
    },
    displayConfig: {
      accentColor: '#84CC16',
      leftHeader: 'EUCLID MATRIX',
      rightHeader: 'BJORKLUND RATIOS',
      showOscilloscope: false,
      showSpectrumBars: true,
      showTelemetryBar: true,
      showStepOverview: true,
      customBannerText: 'E(5,16) + E(7,16) + E(3,16)',
    },
    pattern: (() => {
      const steps = emptySteps();
      steps[0] = generateEuclideanPattern(5, 16, 0);
      steps[6] = generateEuclideanPattern(7, 16, 2);
      steps[4] = generateEuclideanPattern(11, 16, 0);
      steps[7] = generateEuclideanPattern(3, 16, 4);
      steps[13] = generateEuclideanPattern(5, 16, 3);
      return { steps };
    })(),
  },
  {
    id: 'inv-nativeos-telemetry',
    name: 'NativeOS Custom Framebuffer',
    subtitle: 'Dual 480x272 ni_mh1071_display telemetry & mixer overlay',
    category: 'Display UI',
    bpm: 120,
    updatedAt: '2026-12-16',
    pads: createBasePads('#F59E0B'),
    encoders: DEFAULT_ENCODERS,
    dspParams: {
      cutoff: 6200,
      resonance: 2.2,
      fmIndex: 72,
      drive: 14,
      delayTime: 250,
      delayFeedback: 28,
      reverbMix: 30,
      oscDetune: 14,
      lfoRate: 1.5,
      lfoDepth: 15,
      swing: 0,
      masterVolume: 15,
    },
    dspPlugin: {
      pluginName: 'NativeOscScope',
      pluginId: 'NScp',
      manufacturer: 'LabUser',
      pluginType: 'effect',
      oscWaveform: 'sine',
      filterType: 'lowpass',
      saturatorMode: 'tanh',
      lfoTarget: 'pitch',
      pingPongDelay: true,
    },
    displayConfig: {
      accentColor: '#F59E0B',
      leftHeader: 'NI_MH1071 // FB0',
      rightHeader: 'NI_MH1071 // FB1',
      showOscilloscope: true,
      showSpectrumBars: true,
      showTelemetryBar: true,
      showStepOverview: false,
      customBannerText: 'FRAMEBUFFER 480X272 RGB565',
    },
    pattern: (() => {
      const steps = emptySteps();
      steps[0] = [0.9, 0, 0, 0, 0.85, 0, 0, 0, 0.9, 0, 0, 0, 0.85, 0, 0, 0];
      steps[3] = [0, 0, 0, 0, 0.75, 0, 0, 0, 0, 0, 0, 0, 0.75, 0, 0, 0];
      steps[8] = [0.8, 0, 0, 0, 0, 0, 0.75, 0, 0, 0, 0.8, 0, 0, 0, 0, 0];
      steps[12] = [0.7, 0, 0, 0, 0, 0, 0, 0, 0.7, 0, 0, 0, 0, 0, 0, 0];
      return { steps };
    })(),
  },
];

export const INITIAL_LAB_CHECKLIST: LabChecklistItem[] = [
  {
    id: 'chk-unlock',
    title: 'Unlock Advanced Features (SETTINGS -> SYSTEM -> ADVANCED)',
    command: 'cat /etc/os-release && ni-system-tools-cli status',
    note: 'Press SETTINGS -> SYSTEM -> Button 2 (ADVANCED) -> UNLOCK. Push 4D encoder left/right across the 4 tiles: SSH, VST, MCP, SCRIPTS (Button 5 toggles ON/OFF).',
    completed: false,
  },
  {
    id: 'chk-ssh',
    title: 'Tile 1: SSH -> Switch ON & Save Key',
    command: 'ssh root@maschine-plus.local',
    note: 'Select SSH, toggle ON with Button 5, log in with the on-screen password, or copy ~/.ssh/id_ed25519.pub to /home/root/.ssh/authorized_keys.',
    completed: false,
  },
  {
    id: 'chk-vst',
    title: 'Tile 2: VST -> Deploy x86-64 VST3 & RESCAN',
    command: 'tar -cf - MyPlugin.vst3 | ssh root@maschine-plus.local \'tar -C "/run/media/mmcblk0p1/Native Instruments/VST" -xf -\'',
    note: 'Copy Linux x86-64 (glibc <= 2.35) plug-ins to Native Instruments/VST on the SD card, switch VST ON, and press RESCAN / LIST.',
    completed: false,
  },
  {
    id: 'chk-mcp',
    title: 'Tile 3: MCP -> Switch ON (Port 3019 -> 3009)',
    command: 'claude mcp add --transport http maschine-plus http://maschine-plus.local:3019/mcp',
    note: 'MCP starts OFF by default (causes Errno 104 reset on :3019). Select MCP, toggle ON with Button 5, then connect with Streamable HTTP.',
    completed: false,
  },
  {
    id: 'chk-resources',
    title: 'Tile 4: SCRIPTS (Custom Resources) -> EXPORT & RELOAD',
    command: 'ls -la "/run/media/mmcblk0p1/Native Instruments/Maschine Resources"',
    note: 'Select the SCRIPTS tile (called Custom Resources in docs), switch ON, and press EXPORT (Buttons 6-8) to dump ~1,200 Lua/stylesheet/PNG files to Built-in/<ver>/.',
    completed: false,
  },
];

export function getRightBankEncoders(
  invention: MaschineInvention,
  bank: EncoderBank
): EncoderConfig[] {
  if (bank === 'dsp') {
    return invention.encoders.slice(4, 8);
  }
  if (bank === 'fx') {
    return [
      { id: 4, paramKey: 'delayTime', label: 'DELAY', min: 40, max: 800, unit: 'ms', curve: 'linear', midiCc: 74, defaultValue: 260 },
      { id: 5, paramKey: 'delayFeedback', label: 'FEEDBACK', min: 0, max: 85, unit: '%', curve: 'linear', midiCc: 75, defaultValue: 42 },
      { id: 6, paramKey: 'reverbMix', label: 'REVERB', min: 0, max: 100, unit: '%', curve: 'linear', midiCc: 76, defaultValue: 28 },
      { id: 7, paramKey: 'drive', label: 'SATURATE', min: 0, max: 100, unit: '%', curve: 'linear', midiCc: 73, defaultValue: 30 },
    ];
  }
  if (bank === 'timing') {
    return [
      { id: 4, paramKey: 'oscDetune', label: 'DETUNE', min: 0, max: 50, unit: 'ct', curve: 'linear', midiCc: 78, defaultValue: 12 },
      { id: 5, paramKey: 'lfoRate', label: 'LFO RATE', min: 0.1, max: 16, unit: 'Hz', curve: 'log', midiCc: 79, defaultValue: 2.2 },
      { id: 6, paramKey: 'lfoDepth', label: 'LFO AMT', min: 0, max: 100, unit: '%', curve: 'linear', midiCc: 80, defaultValue: 30 },
      { id: 7, paramKey: 'swing', label: 'SWING', min: 0, max: 65, unit: '%', curve: 'linear', midiCc: 81, defaultValue: 14 },
    ];
  }
  return [
    { id: 4, paramKey: 'cutoff', label: 'TONE', min: 80, max: 14000, unit: 'Hz', curve: 'log', midiCc: 70, defaultValue: 1600 },
    { id: 5, paramKey: 'drive', label: 'PUNCH', min: 0, max: 100, unit: '%', curve: 'linear', midiCc: 73, defaultValue: 30 },
    { id: 6, paramKey: 'reverbMix', label: 'SPACE', min: 0, max: 100, unit: '%', curve: 'linear', midiCc: 76, defaultValue: 28 },
    { id: 7, paramKey: 'masterVolume', label: 'OUTPUT', min: 0, max: 100, unit: '%', curve: 'linear', midiCc: 7, defaultValue: 15 },
  ];
}

