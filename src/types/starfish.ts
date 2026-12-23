import {
  STARFISH_ROM_BANK_IDS,
  STARFISH_ROM_CAT_NAMES,
  STARFISH_ROM_DRUM_MASKS,
  STARFISH_ROM_TUPLES,
  StarfishRomTuple,
} from '../data/starfishRomPresets';

export type StarfishPage =
  | 'HOME'
  | 'FX'
  | 'SEL'
  | 'ENV'
  | 'LFO'
  | 'EDIT'
  | 'GLO'
  | 'ARP'
  | 'SEQ'
  | 'SAVE'
  | 'REC'
  | 'BANK'
  | 'PRESET';

export const STARFISH_VERSION = 'STARFISH 46ec6b3 · fm1-base 290bd39';
export const STARFISH_ENGINES = ['HYPERSAW', 'SAW', 'PWM', 'TRIANGLE', 'SYNC', 'WAVETABL'] as const;
// Exact FM-1 ALGO encoder cycle order from Grandsummoner/starfish app/app.c (OSC_ORDER)
export const STARFISH_OSC_ORDER = [0, 1, 2, 5, 4, 3] as const;
export const STARFISH_BOOT_SPLASH_MS = 3400;
export const STARFISH_MASCOT_TITLES = [
  "BEACH CHILLIN'",
  'MOON EXPLORER',
  'SUB CAPTAIN',
  'CAMPFIRE JAM',
  'ROCKET SKATER',
  'STARFISH CHEF',
] as const;
export const STARFISH_WEATHER_NAMES = ['SNOW', 'RAIN', 'SHINE', 'WIND'] as const;
export const STARFISH_JINGLE_NAMES = [
  'CORAL MAJ9',
  'LUNAR FIFTHS',
  'LAGOON WAVE',
  'STAR HOP',
  'REEF DREAM',
  'TURBO BOOT',
] as const;
export const STARFISH_PALS = [
  { body: '#FF6B8B', belly: '#FF9BB2', cheek: '#FF3E6C' }, // Coral Pink
  { body: '#22D3EE', belly: '#67E8F9', cheek: '#06B6D4' }, // Lagoon Cyan
  { body: '#FBBF24', belly: '#FDE68A', cheek: '#F59E0B' }, // Sunburst Amber
  { body: '#A78BFA', belly: '#C4B5FD', cheek: '#8B5CF6' }, // Nebula Violet
  { body: '#34D399', belly: '#6EE7B7', cheek: '#10B981' }, // Reef Emerald
  { body: '#FB923C', belly: '#FDBA74', cheek: '#EA580C' }, // Tangerine
] as const;
export const STARFISH_THEME_PALS = [
  { body: '#CBD5E1', belly: '#F1F5F9', cheek: '#94A3B8' }, // 0 MONOLITH
  { body: '#38BDF8', belly: '#BAE6FD', cheek: '#0284C7' }, // 1 ABYSSAL
  { body: '#2DD4BF', belly: '#99F6E4', cheek: '#0D9488' }, // 2 EMERALD
  { body: '#F59E0B', belly: '#FDE68A', cheek: '#D97706' }, // 3 SOLARIS
  { body: '#FF6B8B', belly: '#FF9BB2', cheek: '#FF3E6C' }, // 4 CORALTIDE
  { body: '#E879F9', belly: '#F5D0FE', cheek: '#C026D3' }, // 5 VAPOR
] as const;
export const DRUM_VOICE_NAMES = ['BD', 'SD', 'CH', 'OH', 'CP', 'TM', 'RD', 'RS'] as const;
export const DRUM_VOICE_COLORS = [
  '#FF4D5A', // BD — Coral Red
  '#FF9F1C', // SD — Electric Amber
  '#FACC15', // CH — Laser Yellow
  '#4ADE80', // OH — Neon Lime
  '#E879F9', // CP — Hot Magenta
  '#22D3EE', // TM — Electric Cyan
  '#60A5FA', // RD — Sky Indigo
  '#A78BFA', // RS — Vivid Violet
] as const;

export const STARFISH_PAGE_COLORS: Record<StarfishPage, string> = {
  HOME: '#22D3EE',
  FX: '#A855F7',
  SEL: '#38BDF8',
  ENV: '#34D399',
  LFO: '#FBBF24',
  EDIT: '#F472B6',
  GLO: '#2DD4BF',
  ARP: '#4ADE80',
  SEQ: '#FF9F1C',
  SAVE: '#60A5FA',
  REC: '#EF4444',
  BANK: '#38BDF8',
  PRESET: '#38BDF8',
};

export function getArpSequenceNote(
  pads: number[],
  mode: number,
  step: number,
  octaves: number
): { padId: number; octOffset: number } | null {
  if (!pads || pads.length === 0) return null;
  const maxOct = Math.max(1, Math.min(4, octaves));
  // 0 UP, 1 DOWN, 2 UP/DN, 3 RAND, 4 RND WLK, 5 ORDER, 6..8 ROTATE(S/M/F)
  let ordered: number[];
  if (mode === 5) {
    ordered = [...pads];
  } else if (mode === 1) {
    ordered = [...pads].sort((a, b) => b - a);
  } else {
    ordered = [...pads].sort((a, b) => a - b);
  }
  const len = ordered.length;
  if (mode === 3 || mode === 4) {
    const padId = ordered[Math.floor(Math.random() * len)];
    const octOffset = Math.floor(Math.random() * maxOct);
    return { padId, octOffset };
  }
  if (mode >= 6) {
    const shift = Math.floor(step / (mode === 6 ? 8 : mode === 7 ? 4 : 2)) % len;
    const idx = (step + shift) % len;
    return { padId: ordered[idx], octOffset: Math.floor(step / len) % maxOct };
  }
  if (mode === 2 && len > 1) {
    const totalPerPass = len * maxOct;
    const cycleLen = Math.max(1, totalPerPass * 2 - 2);
    const pos = ((step % cycleLen) + cycleLen) % cycleLen;
    const idx = pos < totalPerPass ? pos : cycleLen - pos;
    const octOffset = Math.floor(idx / len);
    const noteIdx = idx % len;
    return { padId: ordered[noteIdx], octOffset };
  }
  const total = len * maxOct;
  const pos = ((step % total) + total) % total;
  const octOffset = Math.floor(pos / len);
  const noteIdx = pos % len;
  return { padId: ordered[noteIdx], octOffset };
}

// Authentic Starfish constants from app/app.c (commit 46ec6b3)
export const GLO_ROOT_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'] as const;
export const GLO_SCALE_NAMES = [
  'CHROMATIC', 'MAJOR', 'NAT MINOR', 'HARM MIN', 'MEL MIN', 'DORIAN',
  'PHRYGIAN', 'LYDIAN', 'MIXOLYDIAN', 'LOCRIAN', 'MAJ PENT', 'MIN PENT',
] as const;
export const GLO_CHORD_NAMES = ['OFF', 'OCTAVE', 'FIFTH', 'MINOR 7', 'MAJOR 7'] as const;
export const GLO_THEME_NAMES = [
  'MONOLITH', 'ABYSSAL', 'EMERALD', 'SOLARIS', 'CORALTID', 'VAPOR', 'PRISM', 'RANDOM',
] as const;
export const GLO_VOICE_MODE_NAMES = ['POLY', 'MONO', 'LEGATO'] as const;
export const GLO_AT_DEST_NAMES = ['CUTOFF', 'VIBRATO', 'RESO', 'DRIVE', 'AMP', 'OFF'] as const;
export const RAND_STYLE_NAMES = ['ALL', 'PAD', 'LEAD', 'BASS', 'PLUCK', 'ARP', 'KEYS', 'FX'] as const;
export const BT_MODE_NAMES = ['PC + KYBD', 'KYBD HOST', 'PC DEVICE', 'OFF'] as const;
export const OUT_MODE_NAMES = ['AUTO 0dB', 'LINE -6dB', 'BOOST +3dB'] as const;

export const SUB_WAVE_NAMES = ['SQUARE', 'SINE', 'SAWTOOTH'] as const;
export const FILTER_TYPE_NAMES = ['LOWPASS', 'BANDPASS', 'HIGHPASS', 'NOTCH'] as const;
export const SAT_NAMES = ['SOFT', 'TUBE', 'HARD', 'OFF'] as const;

export const GATE_SHAPE_NAMES = [
  'OFF', '1/16 PUMP', 'TRANCE 1', 'TRANCE 2', 'SIDECHAIN', 'STUTTER',
  'EURO', 'TRIPLET', 'OFFBEAT', 'GALLOP', 'SYNCOPATE', 'HOLD CHOP',
] as const;
export const GATE_SHAPE_SHORT = [
  'OFF', '1/16 PMP', 'TRANCE 1', 'TRANCE 2', 'SIDECHN', 'STUTTER',
  'EURO', 'TRIPLET', 'OFFBEAT', 'GALLOP', 'SYNCOP', 'HLD CHOP',
] as const;
export const GATE_RATE_NAMES = ['1/8', '1/16', '1/16T', '1/32'] as const;
export const GATE_SHAPE_BARS: readonly (readonly number[])[] = [
  [100,100,100,100,100,100,100,100,100,100,100,100,100,100,100,100],
  [100,  0,100,  0,100,  0,100,  0,100,  0,100,  0,100,  0,100,  0],
  [100,  0,100,100,  0,100,  0,100,100,  0,100,100,  0,100,  0,100],
  [100,100,  0,100,  0,100,100,  0,100,  0,100,  0,100,100,  0,100],
  [  4, 28, 68,100,  4, 28, 68,100,  4, 28, 68,100,  4, 28, 68,100],
  [100,  0,100,  0,100,100,100,  0,100,  0,100,  0,100,100,100,100],
  [100,  0, 70,100,  0,100,  0, 85,100,  0, 70,100,  0,100, 80,  0],
  [100,  0,  0,100,  0,  0,100,  0,100,  0,  0,100,  0,  0,100,  0],
  [  0,  0,100,100,  0,  0,100,100,  0,  0,100,100,  0,  0,100,100],
  [100,  0,100,100,100,  0,100,100,100,  0,100,100,100,  0,100,100],
  [100,  0,  0,100,  0,  0,100,  0,  0,100,100,  0,100,  0,  0,100],
  [100,100,100,  0,  0,100,100,  0,100,100,100,  0,  0,100,  0,100],
];

export const PROG_STYLES = [
  { name: 'OFF', shortName: 'OFF', tag: 'BYPASS' },
  { name: '01 UPLIFT', shortName: 'UPLIFT', tag: 'vi-IV-I-V' },
  { name: '02 FESTIVAL', shortName: 'FESTIVAL', tag: 'i-VI-III-VII' },
  { name: '03 ANJUNA', shortName: 'ANJUNA', tag: 'i-VII-VI-VII' },
  { name: '04 EUPHORIA', shortName: 'EUPHORIA', tag: 'IV-V-vi-iii' },
  { name: '05 STADIUM', shortName: 'STADIUM', tag: 'I-V-vi-IV' },
  { name: '06 DARK PSY', shortName: 'DARK PSY', tag: 'i-bII-i-VII' },
  { name: '07 MELO TECH', shortName: 'MELO TECH', tag: 'i-iv-VI-V' },
  { name: '08 DEEP HSE', shortName: 'DEEP HSE', tag: 'i9-iv7-VII7-III' },
  { name: '09 SYNTHWV', shortName: 'SYNTHWV', tag: 'i-VI-VII-v' },
  { name: '10 EURO 90S', shortName: 'EURO 90S', tag: 'vi-IV-I-V9' },
  { name: '11 CHILL', shortName: 'CHILL', tag: 'IV7-iii7-ii7-I9' },
  { name: '12 PROG ROLL', shortName: 'PROG ROL', tag: 'i-III-VII-iv' },
  { name: '13 DREAM', shortName: 'DREAM', tag: 'I9-iii7-vi7-IV7' },
  { name: '14 ACID HYP', shortName: 'ACID HYP', tag: 'i-i-VII-VI' },
  { name: '15 CYBER', shortName: 'CYBER', tag: 'i-bII-iv-V' },
  { name: '16 ANTHEM', shortName: 'ANTHEM', tag: 'VI-VII-i-V' },
] as const;
export const PROG_VOICING_NAMES = ['CLOSE', 'OPEN 5TH', 'VOICE LD', 'OCT BASS'] as const;
export const PROG_MODE_NAMES = ['KEY TRIG', 'AUTO OVR', 'AUTO LEAD'] as const;

export interface StarfishDrumVoiceState {
  tune: number;       // -12..+12 st
  decay: number;      // 10..200 %
  tone: number;       // 0..100 %
  level: number;      // 0..100 %
  eucHits: number;    // 0..16
  eucRotate: number;  // 0..15
  steps: boolean[];   // 16-step base bar pattern
  muted?: boolean;
}

export interface StarfishDrumSnapshot {
  drumKitIdx: number;
  drumPatternIdx: number;
  seqBars: number;
  seqSwing: number;
  drumVoices: StarfishDrumVoiceState[];
}

export type StarfishPadPlayMode = 'keys' | 'drums' | 'patterns' | 'snapshots';

export interface StarfishDrumPatternPreset {
  id: string;
  name: string;
  bpmHint: number;
  color: string;
  grid: number[][];
}

const DRUM_PAT_COLORS = [
  '#22D3EE', '#FF4D5A', '#E879F9', '#FF9F1C',
  '#60A5FA', '#A78BFA', '#4ADE80', '#F472B6',
  '#FACC15', '#34D399', '#94A3B8', '#38BDF8',
];
const DRUM_PAT_BPMS = [132, 124, 128, 134, 130, 140, 172, 140, 112, 118, 126, 130];

// Authentic 12 drum patterns decoded directly from app/app.c PAT_MASK[12][8]
export const STARFISH_DRUM_PATTERNS: StarfishDrumPatternPreset[] = STARFISH_ROM_DRUM_MASKS.map(
  (m, i) => ({
    id: `P${i + 1}`,
    name: m.name,
    bpmHint: DRUM_PAT_BPMS[i] ?? 128,
    color: DRUM_PAT_COLORS[i] ?? '#22D3EE',
    grid: m.grid.map((row) => [...row]),
  })
);

// Chord intervals triggered when CHORDS button is active (matches app/app.c CHORD_NAMES)
export function getGloChordIntervals(chordIdx: number): number[] {
  switch (chordIdx) {
    case 1: return [0, 12];          // OCTAVE
    case 2: return [0, 7, 12];       // FIFTH
    case 3: return [0, 3, 7, 10];    // MINOR 7
    case 4: return [0, 4, 7, 11];    // MAJOR 7
    default: return [0];             // OFF
  }
}

export function generateEuclideanSteps(hits: number, rotate: number, len = 16): boolean[] {
  const k = Math.max(0, Math.min(len, Math.round(hits)));
  if (k === 0) return Array(len).fill(false);
  if (k === len) return Array(len).fill(true);
  const rot = ((Math.round(rotate) % len) + len) % len;
  const out = Array<boolean>(len).fill(false);
  for (let i = 0; i < k; i++) {
    const pos = Math.floor((i * len) / k);
    out[(pos + rot) % len] = true;
  }
  return out;
}

// Exact button 1..8 mapping
export const STARFISH_TOP_BUTTONS: StarfishPage[] = [
  'FX',
  'SEL',
  'ENV',
  'LFO',
  'EDIT',
  'GLO',
  'ARP',
  'SEQ',
];

export const HOME_PAGE_NAMES = [
  'PATCH PERF',
  'PATCH STAGE',
  'GLOBAL MIX',
] as const;

export function formatFilterQ(resPct: number): string {
  const q = 0.5 + (Math.max(0, Math.min(100, resPct)) / 100) * 17.5;
  return `Q ${q.toFixed(1)}`;
}

// Exact sub-page counts & labels from app/app.c (PAGE_SUBS & draw_header)
export const STARFISH_PAGE_NAMES: Record<StarfishPage, readonly string[]> = {
  HOME: ['PATCH PERF', 'PATCH STAGE', 'GLOBAL MIX'],
  FX: ['FX RACK', 'DLY & SAT', 'TRANCE GATE'],
  SEL: ['FILTER ARCH', 'FILTER MOD'],
  ENV: ['AMP ENV', 'FILTER ENV'],
  LFO: ['LFO 1 MATRIX', 'LFO 2 MATRIX', 'SWARM & DET'],
  EDIT: ['OSC & UNI', 'SUB & NOI', 'SYNC & DRV'],
  GLO: ['SCALE & TEMPO', 'UI & VOICE', 'RANDOM', 'MIDI & BT I/O'],
  ARP: ['ARP SETUP', 'ARP GROOVE', 'PROGRESSIONS'],
  SEQ: ['DRUM VOX', 'EUCLID & GRV', 'DRUM LOOP', 'SIDECHAIN'],
  SAVE: ['USER BANK X'],
  REC: ['REC LOOPER'],
  BANK: ['BANK SELECT'],
  PRESET: ['PRESET SELECT'],
};

export const DRUM_BAR_VIEW_NAMES = ['FOLLOW', 'PINNED'] as const;
export const DRUM_LOOP_NAMES = ['1 BAR (16)', '2 BAR (32)', '3 BAR (48)', '4 BAR (64)', 'SYNC SEQ'] as const;
export const DRUM_AUTO_FILL_NAMES = ['OFF', 'LAST BAR', 'EVERY 4B', 'EVERY 8B'] as const;
export const DRUM_DUCK_SRC_NAMES = ['BD', 'SD', 'CH', 'OH', 'CP', 'TM', 'RD', 'RS'] as const;
export const DRUM_BUS_NAMES = [
  'CLEAN PCM',
  'WARM CONSOLE',
  'PUNCH COMP',
  'SUB BASS +',
  'CLUB ROOM',
  'FM SPARKLE',
] as const;
export const DRUM_EUCLID_PAT_NAMES = [
  'TECHNO', 'HOUSE', 'ELECTRO', 'BREAK', 'ACID', 'TRAP',
  'DNB', 'DUBSTEP', 'SYNTHWAV', 'AFROBEAT', 'MINIMAL', 'GARAGE', 'CUSTOM',
] as const;

export const SPACE_ERA_NAMES = ['PLATE', 'HALL', 'COSMOS', 'ARENA', 'FREEZE'] as const;
export const DLY_SYNC_NAMES = ['1/16', '1/8T', '1/8', '1/8D', '1/4', '1/4D'] as const;
export const REC_BARS_OPTIONS = [1, 2, 4, 8] as const;

export function resizeSeqSteps(steps: (number | null)[], targetLen: number): (number | null)[] {
  const len = Math.max(16, targetLen);
  if (steps.length === len) return [...steps];
  if (steps.length > len) return steps.slice(0, len);
  return [...steps, ...Array<null>(len - steps.length).fill(null)];
}

export const REC_SYNC_NAMES = ['FREE', 'QUANT'] as const;
export const REC_COUNTIN_NAMES = ['AUTO', '1 BAR', 'OFF'] as const;

export const WHITE_KEY_OFFSETS = [
  0, 2, 4, 5, 7, 9, 11, 12,
  14, 16, 17, 19, 21, 23, 24, 26,
] as const;

const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

export function getWhiteKeyMidi(padIndex: number, octave: number): number {
  const clampedOct = Math.max(-2, Math.min(2, octave));
  const baseC = 48 + clampedOct * 12;
  return baseC + (WHITE_KEY_OFFSETS[Math.max(0, Math.min(15, padIndex))] ?? 0);
}

export function midiToNoteName(midi: number): string {
  const name = NOTE_NAMES[((midi % 12) + 12) % 12];
  const oct = Math.floor(midi / 12) - 1;
  return `${name}${oct}`;
}

export function midiToFreq(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

export const FILTER_ROUTE_NAMES = ['SERIAL', 'PARALLEL', 'SPLIT'] as const;
export const OSC_WAVE_NAMES = ['HYPERSAW', 'SAW', 'PWM', 'TRIANGLE', 'SYNC', 'WAVETABL'] as const;
export const LFO_WAVE_NAMES = ['SINE', 'TRIANGLE', 'SAWTOOTH', 'SQUARE'] as const;
export const LFO_TARGET_NAMES = [
  'FLT1 CUTOFF', 'FLT2 CUTOFF', 'RESONANCE', 'PITCH', 'PANNING', 'SPREAD', 'AMP LEVEL',
  'SHIMMER', 'CLOUD', 'DELAY', 'REVERB', 'PW / WT', 'OSC2 DETUNE', 'FM AMT', 'RING MOD', 'DRIVE',
] as const;
export const ARP_MODE_NAMES = [
  'UP', 'DOWN', 'UP/DN', 'RAND', 'RND WLK', 'ORDER', 'ROTATE(S)', 'ROTATE(M)', 'ROTATE(F)',
] as const;
export const ARP_RATE_NAMES = [
  '1/4', '1/4T', '1/8', '1/8D', '1/8T', '1/16', '1/16D', '1/16T', '1/32', '1/32T',
] as const;
export const SAVE_ACTION_NAMES = ['SAVE', 'LOAD', 'INIT'] as const;

// Exact 12 Drum Kits from app/app.c KIT_NAMES & KIT_SUBS
export const DRUM_KIT_NAMES = [
  'EDM BIG ROOM',
  'UPLIFT TRANCE',
  'HOUSE CLASSIC',
  'TECHNO DRIVING',
  'FUTURE RAVE',
  'PSYTRANCE',
  'PROGRESSIVE',
  'ACID RAVE',
  'MELODIC TECH',
  'DUBSTEP / BASS',
  'HARDSTYLE',
  'DNB / BREAK',
] as const;

export const DRUM_KIT_SUBS = [
  'FESTIVAL SUB + CLAP',
  'UPLIFTING CLUB PUNCH',
  'CHICAGO CLUB GROOVE',
  'WAREHOUSE PUNCH + PERC',
  'MAINSTAGE SUB + SNAP',
  'LASER KICK + PSY PERC',
  'DEEP WARM MELODIC',
  'SQUELCH + CLUB CRUNCH',
  'TIGHT PUNCH + CRISP HAT',
  'HEAVY SUB + CRACK SNARE',
  'CRUNCH KICK + RAVE CLAP',
  'SNAPPY BREAK + TIGHT SUB',
] as const;

// Exact Bank subtitles from app/app.c BANK_SUBS
export const STARFISH_BANKS = [
  { id: 'A', name: 'PADS & ATMOS', category: 'PAD' },
  { id: 'B', name: 'LEADS & MONO', category: 'LEAD' },
  { id: 'C', name: 'BASS & ACID', category: 'BASS' },
  { id: 'D', name: 'PLUCKS & BELL', category: 'PLUCK' },
  { id: 'E', name: 'KEYS & CHORDS', category: 'KEYS' },
  { id: 'F', name: 'ARP & MOTION', category: 'ARP' },
  { id: 'G', name: 'WOBBLE & DUB', category: 'WOBBLE' },
  { id: 'H', name: 'FX & CINEMA', category: 'FX' },
  { id: 'I', name: 'STARFISH ORIG', category: 'ORIG' },
  { id: 'X', name: 'USER PRESETS', category: 'USER' },
] as const;

export interface StarfishPatch {
  name: string;
  bank: string; // 'A'..'I' or 'X'
  category: string;
  oscWave: number;     // 0: hypersaw, 1: saw, 2: pwm, 3: triangle, 4: sync, 5: wavetable
  oscSync?: boolean;
  subWave?: number;    // 0: square, 1: sine, 2: sawtooth
  pulseWidth?: number; // 0..100 (PW or WT pos)
  osc2Semi?: number;   // -24..+24
  oscBal?: number;     // 0..100
  fmAmt?: number;      // 0..100
  noiseLevel?: number; // 0..100
  ringMod?: number;    // 0..100
  detune: number;      // 0..100 hypersaw spread / osc2 detune
  spread?: number;     // 0..100
  uniPan?: number;     // 0..100
  unison: number;      // 1..7 voices (ROM uses 1..5)
  subLevel: number;    // 0..100
  filterRoute: number; // 0: serial, 1: parallel, 2: split
  f1Type?: number;     // 0: LP, 1: BP, 2: HP, 3: NOTCH
  f2Type?: number;     // 0: LP, 1: BP, 2: HP, 3: NOTCH
  fBalance?: number;   // 0..100
  fKeyfollow?: number; // 0..100
  f2EnvAmt?: number;   // -100..+100
  velSens?: number;    // 0..100
  f1Cutoff: number;    // 40..12500 Hz
  f1Res: number;       // 0..100
  f2Cutoff: number;    // 40..12500 Hz
  f2Res: number;       // 0..100
  filterEnvAmt: number;// -100..+100
  attack: number;      // 0..100
  decay: number;       // 0..100
  sustain: number;     // 0..100
  release: number;     // 0..100
  fAttack: number;     // 0..100
  fDecay: number;      // 0..100
  fSustain: number;    // 0..100
  fRelease: number;    // 0..100
  fxEnabled: boolean;
  shimmer: number;     // 0..100
  cloud: number;       // 0..100
  delay: number;       // 0..100
  delayTime?: number;  // 5..100 (0.05..1.00s) or 101..106 (BPM sync)
  feedback: number;    // 0..95
  reverb: number;      // 0..100
  drive: number;       // 0..100
  chorus: number;      // 0..100
  crush: number;       // 0..100
  tilt: number;        // -50..+50
  satMode?: number;    // 0: SOFT, 1: TUBE, 2: HARD, 3: OFF
  gateShape?: number;  // 0..11 (GATE_SHAPE_NAMES)
  gateDepth?: number;  // 0..100
  gateSmooth?: number; // 0..90
  gateRate?: number;   // 0..3 (1/8..1/32)
  lfoEnabled: boolean;
  lfoRate: number;     // 0.1..20 Hz
  lfoDepth: number;    // 0..100
  lfoWave: number;     // 0..3 (SINE, TRIANGLE, SAWTOOTH, SQUARE)
  lfoTarget: number;   // 0..15 (LFO_TARGET_NAMES)
  lfo2Rate?: number;   // 0.1..20 Hz
  lfo2Depth?: number;  // 0..100
  lfo2Wave?: number;   // 0..3
  lfo2Target?: number; // 0..15
  swarmDepth?: number; // 0..100
  swarmRate?: number;  // 1..80 (x0.05 Hz)
  glide: number;       // 0..85
  masterTune: number;  // -12..+12 st
  gain: number;        // 0..100
  patchGainDb?: number;// -12..+12 dB
  tiltEq?: number;     // -7..+7
  msWidth?: number;    // 0..200%
  punch?: number;      // 0..100%
  spaceEra?: number;   // 0..4: PLATE/HALL/COSMOS/ARENA/FREEZE
  dlySync?: number;    // 0..5
  pAttack?: number;
  pDecay?: number;
  pAmt?: number;
}

function decodeRomTuple(t: StarfishRomTuple): StarfishPatch {
  const [
    name, bankIdx, catIdx,
    oscMode, oscSync, subWave, pw, osc2Semi, osc2Det, oscBal, subVol, fmAmt, noiseVol, ringVol,
    unison, _poly, spread, uniPan, oct,
    f1Hz, f1Res, f2Hz, f2Res, f1EnvS, fBal, fKf, f1Type, f2Type, fRoute, satMode,
    aAtk, aDec, aSus, aRel, fAtk, fDec, fSus, fRel,
    l1Rate, l1Dep, l1Dest, l1Shape, l2Rate, l2Dep, l2Dest, l2Shape,
    swarmDep, swarmRate, glide,
    shimmer, cloud, space, delMix, delTime, delFb, reverb, drive,
    tiltEq, msWidth, punch, f2Env, velSens,
  ] = t;
  return {
    name,
    bank: STARFISH_ROM_BANK_IDS[bankIdx] || 'A',
    category: STARFISH_ROM_CAT_NAMES[catIdx] || 'PAD',
    oscWave: oscMode,
    oscSync: oscSync === 1,
    subWave,
    pulseWidth: pw,
    osc2Semi,
    oscBal,
    fmAmt,
    noiseLevel: noiseVol,
    ringMod: ringVol,
    detune: osc2Det,
    spread,
    uniPan,
    unison: Math.max(1, Math.min(5, unison)),
    subLevel: subVol,
    filterRoute: fRoute % 3,
    f1Type: f1Type % 4,
    f2Type: f2Type % 4,
    fBalance: fBal,
    fKeyfollow: fKf,
    f2EnvAmt: f2Env,
    velSens,
    f1Cutoff: f1Hz,
    f1Res,
    f2Cutoff: f2Hz,
    f2Res,
    filterEnvAmt: f1EnvS,
    attack: aAtk,
    decay: aDec,
    sustain: aSus,
    release: aRel,
    fAttack: fAtk,
    fDecay: fDec,
    fSustain: fSus,
    fRelease: fRel,
    fxEnabled: true,
    shimmer,
    cloud,
    delay: delMix,
    delayTime: delTime,
    feedback: delFb,
    reverb,
    drive,
    chorus: Math.round(Math.min(100, spread * 0.55)),
    crush: 0,
    tilt: tiltEq * 5,
    satMode: satMode % 4,
    gateShape: 0,
    gateDepth: 80,
    gateSmooth: 25,
    gateRate: 1,
    lfoEnabled: l1Dep > 0,
    lfoRate: l1Rate,
    lfoDepth: l1Dep,
    lfoWave: l1Shape % 4,
    lfoTarget: l1Dest % 16,
    lfo2Rate: l2Rate,
    lfo2Depth: l2Dep,
    lfo2Wave: l2Shape % 4,
    lfo2Target: l2Dest % 16,
    swarmDepth: swarmDep,
    swarmRate,
    glide,
    masterTune: Math.max(-12, Math.min(12, oct * 12)),
    gain: 80,
    patchGainDb: 0,
    tiltEq,
    msWidth,
    punch,
    spaceEra: space % 5,
    dlySync: delTime > 100 ? (delTime - 101) % 6 : 2,
  };
}

// All 288 authentic Starfish ROM presets (Banks A-I, 32 presets per bank)
export const STARFISH_ROM_PRESETS: StarfishPatch[] = STARFISH_ROM_TUPLES.map(decodeRomTuple);

// Backward-compatible showcase array: first preset of each ROM bank A..I
export const STARFISH_PRESETS: StarfishPatch[] = Array.from({ length: 9 }, (_, b) =>
  STARFISH_ROM_PRESETS[b * 32]
);

export function getPresetsForBank(bankId: string, userSlots: (StarfishPatch | null)[]): StarfishPatch[] {
  if (bankId === 'X') {
    return userSlots.map((slot, i) =>
      slot
        ? { ...slot, bank: 'X' }
        : { ...STARFISH_ROM_PRESETS[i % STARFISH_ROM_PRESETS.length], bank: 'X', name: `USER X${i + 1}` }
    );
  }
  const bIdx = STARFISH_ROM_BANK_IDS.indexOf(bankId as (typeof STARFISH_ROM_BANK_IDS)[number]);
  if (bIdx < 0) return STARFISH_ROM_PRESETS.slice(0, 32);
  return STARFISH_ROM_PRESETS.slice(bIdx * 32, bIdx * 32 + 32);
}

// Patch randomizer mirroring GLO 3/4 (style + chaos%)
export function generateRandomStarfishPatch(styleIdx: number, chaosPct: number, base: StarfishPatch): StarfishPatch {
  const c = Math.max(0.2, Math.min(1, chaosPct / 100));
  const lerp = (a: number, b: number) => a + (b - a) * c;
  const rnd = (min: number, max: number) => min + Math.random() * (max - min);
  const style = RAND_STYLE_NAMES[styleIdx % RAND_STYLE_NAMES.length] || 'ALL';
  const isPad = style === 'PAD';
  const isBass = style === 'BASS';
  const isPluck = style === 'PLUCK';
  const isLead = style === 'LEAD';
  return {
    ...base,
    name: `RND ${style} ${Math.floor(rnd(10, 99))}`,
    category: style === 'ALL' ? 'SYNTH' : style,
    oscWave: Math.floor(rnd(0, 6)),
    oscSync: Math.random() < (isLead ? 0.4 : 0.15),
    unison: Math.max(1, Math.min(5, Math.round(rnd(1, isPad || isLead ? 5 : 3)))),
    detune: Math.round(lerp(base.detune, rnd(isBass ? 4 : 18, isPad ? 85 : 62))),
    spread: Math.round(lerp(base.spread ?? 40, rnd(20, 95))),
    subLevel: Math.round(lerp(base.subLevel, rnd(isBass ? 45 : 0, isBass ? 95 : 55))),
    noiseLevel: Math.round(rnd(0, isPluck ? 35 : 18)),
    fmAmt: Math.round(rnd(0, isPluck || style === 'FX' ? 65 : 22)),
    f1Cutoff: Math.round(lerp(base.f1Cutoff, rnd(isBass ? 140 : 400, isBass ? 1800 : 9500))),
    f1Res: Math.round(lerp(base.f1Res, rnd(8, isBass ? 76 : 55))),
    f2Cutoff: Math.round(lerp(base.f2Cutoff, rnd(600, 12000))),
    f2Res: Math.round(rnd(5, 45)),
    f1Type: Math.floor(rnd(0, isPad ? 2 : 4)),
    filterEnvAmt: Math.round(rnd(-40, 95)),
    attack: Math.round(isPad ? rnd(35, 88) : isPluck ? rnd(0, 8) : rnd(0, 32)),
    decay: Math.round(isPluck ? rnd(12, 42) : rnd(22, 82)),
    sustain: Math.round(isPad ? rnd(55, 95) : isPluck ? rnd(0, 22) : rnd(25, 88)),
    release: Math.round(isPad ? rnd(48, 92) : rnd(12, 58)),
    shimmer: Math.round(lerp(base.shimmer, rnd(isPad ? 30 : 0, isPad ? 85 : 45))),
    cloud: Math.round(lerp(base.cloud, rnd(isPad ? 28 : 0, 75))),
    delay: Math.round(lerp(base.delay, rnd(8, 62))),
    reverb: Math.round(lerp(base.reverb, rnd(isBass ? 5 : 22, isPad ? 85 : 62))),
    drive: Math.round(lerp(base.drive, rnd(0, isBass ? 62 : 34))),
    lfoDepth: Math.round(rnd(0, style === 'FX' ? 88 : 48)),
    lfoRate: Number(rnd(0.2, 8.5).toFixed(1)),
  };
}

export interface StarfishStemMutes {
  synth: boolean;
  arp: boolean;
  chord: boolean;
  drums: boolean;
}

export interface StarfishState {
  page: StarfishPage;
  subPage: number;
  homeSubPage: number; // 0: PATCH PERF (1/3), 1: PATCH STAGE (2/3), 2: GLOBAL MIX (3/3)
  bankIdx: number; // 0..9 (A..I, X)
  presetIdx: number; // 0..31 inside ROM banks A..I, 0..7 in Bank X
  pendingBankIdx: number;
  pendingPresetIdx: number;
  patch: StarfishPatch;
  octave: number; // -2..+2
  drumKitIdx: number; // 0..11
  arpEnabled: boolean;
  arpLatch: boolean;
  arpMode: number; // 0..8 (ARP_MODE_NAMES)
  arpRate: number; // 0..9 (ARP_RATE_NAMES)
  arpOctaves: number;
  arpDensity: number; // 10..100
  arpGate: number;    // 20..95
  arpAccent: number;  // 0..100
  arpProb: number;
  arpHuman: number;
  arpVel: number;
  arpHeldPads: number[];
  arpLatchedPads: number[];
  arpLastPlayedPad: number | null;
  arpStepCounter: number;
  progStyle: number;   // 0..16 (PROG_STYLES)
  progBars: number;    // 4..16
  progVoicing: number; // 0..3 (PROG_VOICING_NAMES)
  progMode: number;    // 0..2 (PROG_MODE_NAMES)
  satEnabled: boolean;
  gloRoot: number;     // 0..11
  gloScale: number;    // 0..11 (GLO_SCALE_NAMES)
  gloChord: number;    // 0..4 (GLO_CHORD_NAMES)
  gloTheme: number;    // 0..7 (GLO_THEME_NAMES)
  gloVoiceMode: number;// 0..2 (GLO_VOICE_MODE_NAMES)
  gloPoly: number;     // 1..8
  gloAtDest: number;   // 0..5 (GLO_AT_DEST_NAMES)
  randStyle: number;   // 0..7 (RAND_STYLE_NAMES)
  randCount: number;
  randChaos: number;   // 20..100
  midiSynthCh: number; // 0=OMNI, 1..16
  midiDrumCh: number;  // 0=OFF, 1..16
  btMode: number;      // 0..3 (BT_MODE_NAMES)
  audioOutMode: number;// 0..2 (OUT_MODE_NAMES)
  seqEnabled: boolean;
  seqPlaying: boolean;
  seqRecording: boolean;
  recArmed: boolean;
  recCountInLeft: number;
  recBarsIdx: number;
  recSync: number;     // 0: FREE, 1: QUANT
  recCountIn: number;  // 0: AUTO, 1: 1 BAR, 2: OFF
  recMetro: boolean;
  seqSteps: (number | null)[];
  seqLength: number;
  seqStepIdx: number;
  seqBpm: number;
  seqSwing: number;
  seqProb: number;
  seqGate: number;
  synthLvl: number;
  progLvl: number;
  arpLvl: number;
  drmLvl: number;
  stemMutes: StarfishStemMutes;
  engineIdx: number;   // 0..5 (STARFISH_ENGINES)
  browserOpen: boolean;
  browserCursor: number;
  browserEditingHeading: boolean;
  browserBackup: {
    bankIdx: number;
    presetIdx: number;
    engineIdx: number;
    patch: StarfishPatch;
  } | null;
  seqBars: number;          // 1..4 multi-bar drum loop
  seqLoopMode: number;      // 0..4 (DRUM_LOOP_NAMES)
  seqDrumVoice: number;     // 0..7 on SEQ page (BD..RS)
  seqDrumBus: number;       // 0..100 level
  seqViewBar: number;       // 0..3
  seqBarViewMode: number;   // 0: FOLLOW, 1: PINNED
  seqAutoFill: number;      // 0..3 (OFF/LAST BAR/EVERY 4B/EVERY 8B)
  seqDuckAmt: number;       // 0..100
  seqDuckRel: number;       // 60..480 ms
  seqDuckSrc: number;       // 0..7 (BD..RS)
  seqDrumBusMode: number;   // 0..5 (DRUM_BUS_NAMES)
  seqEuclidPatIdx: number;  // 0..12 (DRUM_EUCLID_PAT_NAMES)
  drumVoices: StarfishDrumVoiceState[];
  padPlayMode: StarfishPadPlayMode;
  drumAddonEnabled: boolean;
  drumPatternIdx: number;   // 0..11
  chordsEnabled: boolean;
  snapshotSlots: (StarfishPatch | null)[];
  snapshotDrumSlots: (StarfishDrumSnapshot | null)[];
  activeSnapshotSlot: number | null;
  visMorph: number;         // K6 INTENS (0..100, 100=AUTO)
  visPalette: number;       // K5 ART KIT (0..10, 10=AUTO)
  visSpin: number;          // K7 HUE (0..100, 100=AUTO)
  visSeed: number;          // K8 CHAOS (0..100, 100=AUTO)
  memorisedPatch: StarfishPatch | null;
  memoriseStatus: 'EMPTY' | 'MEMORISED' | 'RECALLED';
  saveSlot: number;         // 0..7 (Bank X1..X8)
  saveAction: number;       // 0..2
  savedSlots: (StarfishPatch | null)[];
  lastKeyPad: number | null;
  lastKeyMidi: number | null;
  fileHoldProgress: number;
  recHoldProgress: number;
  bootStartMs: number | null;
  bootUntilMs: number;
  bootMascotIdx: number;
  bootWeatherIdx: number;
  bootJingleIdx: number;
  bootPresetName: string;
  engineHudText: string | null;
  engineHudUntilMs: number;
  consoleLog: string[];
}

export function createInitialStarfishState(): StarfishState {
  const userSlots = Array.from({ length: 8 }, (_, i) => ({
    ...STARFISH_ROM_PRESETS[i * 32],
    bank: 'X',
    name: i === 0 ? 'MY STARLIGHT' : STARFISH_ROM_PRESETS[i * 32].name,
  }));
  const defaultPat = STARFISH_DRUM_PATTERNS[0];
  const initialVoices: StarfishDrumVoiceState[] = [
    { tune: 0, decay: 105, tone: 55, level: 96, eucHits: 4, eucRotate: 0, steps: defaultPat.grid[0].map(Boolean) },
    { tune: 0, decay: 72, tone: 62, level: 82, eucHits: 2, eucRotate: 4, steps: defaultPat.grid[1].map(Boolean) },
    { tune: 0, decay: 38, tone: 75, level: 68, eucHits: 4, eucRotate: 2, steps: defaultPat.grid[2].map(Boolean) },
    { tune: 2, decay: 95, tone: 82, level: 60, eucHits: 1, eucRotate: 10, steps: defaultPat.grid[3].map(Boolean) },
    { tune: 0, decay: 68, tone: 58, level: 74, eucHits: 1, eucRotate: 12, steps: defaultPat.grid[4].map(Boolean) },
    { tune: -3, decay: 85, tone: 44, level: 64, eucHits: 0, eucRotate: 0, steps: defaultPat.grid[5].map(Boolean) },
    { tune: 4, decay: 110, tone: 88, level: 52, eucHits: 0, eucRotate: 0, steps: defaultPat.grid[6].map(Boolean) },
    { tune: 1, decay: 30, tone: 70, level: 58, eucHits: 2, eucRotate: 7, steps: defaultPat.grid[7].map(Boolean) },
  ];

  return {
    page: 'HOME',
    subPage: 0,
    homeSubPage: 0,
    bankIdx: 0,
    presetIdx: 0,
    pendingBankIdx: 0,
    pendingPresetIdx: 0,
    patch: { ...STARFISH_ROM_PRESETS[0] },
    octave: 0,
    drumKitIdx: 0,
    arpEnabled: false,
    arpLatch: false,
    arpMode: 2, // UP/DN default in Starfish firmware
    arpRate: 5, // 1/16 default in Starfish firmware
    arpOctaves: 2,
    arpDensity: 100,
    arpGate: 72,
    arpAccent: 35,
    arpProb: 100,
    arpHuman: 0,
    arpVel: 90,
    arpHeldPads: [],
    arpLatchedPads: [],
    arpLastPlayedPad: null,
    arpStepCounter: 0,
    progStyle: 0,
    progBars: 8,
    progVoicing: 0,
    progMode: 0,
    satEnabled: false,
    gloRoot: 0,
    gloScale: 0,
    gloChord: 1,
    gloTheme: 1, // ABYSSAL
    gloVoiceMode: 0, // POLY
    gloPoly: 8,
    gloAtDest: 0,
    randStyle: 0,
    randCount: 0,
    randChaos: 60,
    midiSynthCh: 1,
    midiDrumCh: 10,
    btMode: 0,
    audioOutMode: 0,
    seqEnabled: true,
    seqPlaying: false,
    seqRecording: false,
    recArmed: false,
    recCountInLeft: 0,
    recBarsIdx: 1,
    recSync: 1,
    recCountIn: 0,
    recMetro: true,
    seqSteps: resizeSeqSteps([0, null, 2, null, 4, null, 7, null, 4, null, 2, null, 5, null, 7, null], REC_BARS_OPTIONS[1] * 16),
    seqLength: REC_BARS_OPTIONS[1] * 16,
    seqStepIdx: 0,
    seqBpm: 128,
    seqSwing: 50,
    seqProb: 100,
    seqGate: 72,
    synthLvl: 85,
    progLvl: 72,
    arpLvl: 80,
    drmLvl: 85,
    stemMutes: { synth: false, arp: false, chord: false, drums: false },
    engineIdx: 0,
    browserOpen: false,
    browserCursor: 0,
    browserEditingHeading: false,
    browserBackup: null,
    seqBars: 4,
    seqLoopMode: 3, // 4 BAR (64)
    seqDrumVoice: 0,
    seqDrumBus: 85,
    seqViewBar: 0,
    seqBarViewMode: 0,
    seqAutoFill: 0,
    seqDuckAmt: 87,
    seqDuckRel: 320,
    seqDuckSrc: 0,
    seqDrumBusMode: 1, // WARM CONSOLE
    seqEuclidPatIdx: 0, // TECHNO
    drumVoices: initialVoices,
    padPlayMode: 'keys',
    drumAddonEnabled: true,
    drumPatternIdx: 0,
    chordsEnabled: false,
    snapshotSlots: [
      { ...STARFISH_ROM_PRESETS[0], name: 'INTRO PAD' },
      { ...STARFISH_ROM_PRESETS[32], name: 'MAIN LEAD' },
      { ...STARFISH_ROM_PRESETS[64], name: 'CLUB BASS' },
      null,
      null,
      null,
      null,
      null,
    ],
    snapshotDrumSlots: [null, null, null, null, null, null, null, null],
    activeSnapshotSlot: 0,
    visMorph: 65,
    visPalette: 0,
    visSpin: 0,
    visSeed: 22,
    memorisedPatch: null,
    memoriseStatus: 'EMPTY',
    saveSlot: 0,
    saveAction: 0,
    savedSlots: userSlots,
    lastKeyPad: null,
    lastKeyMidi: null,
    fileHoldProgress: 0,
    recHoldProgress: 0,
    bootStartMs: null,
    bootUntilMs: 0,
    bootMascotIdx: 0,
    bootWeatherIdx: 0,
    bootJingleIdx: 0,
    bootPresetName: STARFISH_ROM_PRESETS[0].name,
    engineHudText: null,
    engineHudUntilMs: 0,
    consoleLog: [
      'STARFISH 46ec6b3 · 288 ROM Presets Loaded (Banks A–I)',
      '12 Drum Kits · 12 PAT_MASK Patterns · 16 Progressions · 12 Trance Gates',
      'PLUG-IN=HOME · FILE=Save (Hold 2s Quit) · LOCK=Mem/Rcl · SCENE=S1–S8',
    ],
  };
}

export interface StarfishKnobSpec {
  label: string;
  value: number;
  min: number;
  max: number;
  valueText: string;
  isDiscrete?: boolean;
  defaultValue: number;
}

function fmtHz(hz: number): string {
  return hz >= 1000 ? `${(hz / 1000).toFixed(1)}kHz` : `${Math.round(hz)}Hz`;
}

function fmtEnvMs(pct: number, maxMs: number): string {
  const ms = Math.round(4 + (Math.max(0, Math.min(100, pct)) / 100) * (maxMs - 4));
  return ms < 1000 ? `${ms}ms` : `${(ms / 1000).toFixed(1)}s`;
}

export function getActiveSubPageIdx(state: StarfishState): number {
  return state.page === 'HOME' ? state.homeSubPage : state.subPage;
}

export function getNextSubPageIdx(page: StarfishPage, activeSubIdx: number): number {
  const count = (STARFISH_PAGE_NAMES[page] || [page]).length;
  if (count <= 1) return 0;
  return (activeSubIdx + 1) % count;
}

// Exact K1-K4 parameter specs matching app/app.c knob_label_val()
export function getStarfishSubPageKnobs(
  state: StarfishState,
  page: StarfishPage,
  subIdx: number
): StarfishKnobSpec[] {
  const { patch } = state;

  switch (page) {
    case 'FX':
      if (subIdx === 1) {
        // FX 2/3: DLY & SAT
        const eraIdx = (patch.spaceEra ?? 0) % SPACE_ERA_NAMES.length;
        const satIdx = patch.satMode !== undefined ? patch.satMode % 4 : (state.satEnabled ? 1 : 3);
        return [
          { label: 'DELAY MIX', value: patch.delay, min: 0, max: 100, valueText: `${Math.round(patch.delay)}%`, defaultValue: 28 },
          { label: 'DELAY FB', value: patch.feedback, min: 0, max: 95, valueText: `${Math.round(patch.feedback)}%`, defaultValue: 36 },
          { label: 'SPACE', value: eraIdx, min: 0, max: 4, valueText: SPACE_ERA_NAMES[eraIdx] || 'PLATE', isDiscrete: true, defaultValue: 0 },
          { label: 'SATURATION', value: satIdx, min: 0, max: 3, valueText: SAT_NAMES[satIdx] || 'OFF', isDiscrete: true, defaultValue: 3 },
        ];
      }
      if (subIdx === 2) {
        // FX 3/3: TRANCE GATE
        const gs = (patch.gateShape ?? 0) % 12;
        const gd = patch.gateDepth ?? 80;
        const sm = patch.gateSmooth ?? 25;
        const gr = (patch.gateRate ?? 1) & 3;
        return [
          { label: 'SHAPE', value: gs, min: 0, max: 11, valueText: GATE_SHAPE_SHORT[gs] || 'OFF', isDiscrete: true, defaultValue: 0 },
          { label: 'DEPTH', value: gd, min: 0, max: 100, valueText: `${Math.round(gd)}%`, defaultValue: 80 },
          { label: 'SMOOTH', value: sm, min: 0, max: 90, valueText: `${Math.round(sm)}%`, defaultValue: 25 },
          { label: 'RATE', value: gr, min: 0, max: 3, valueText: GATE_RATE_NAMES[gr] || '1/16', isDiscrete: true, defaultValue: 1 },
        ];
      }
      // FX 1/3: FX RACK
      {
        const dt = patch.delayTime ?? 38;
        const dlyText = dt > 100
          ? `SYNC ${DLY_SYNC_NAMES[(dt - 101) % 6] || '1/8'}`
          : `${(dt / 100).toFixed(2)}s`;
        return [
          { label: 'SHIMMER', value: patch.shimmer, min: 0, max: 100, valueText: `${Math.round(patch.shimmer)}%`, defaultValue: 34 },
          { label: 'CLOUD', value: patch.cloud, min: 0, max: 100, valueText: `${Math.round(patch.cloud)}%`, defaultValue: 40 },
          { label: 'DELAY', value: dt, min: 5, max: 106, valueText: dlyText, defaultValue: 38 },
          { label: 'REVERB', value: patch.reverb, min: 0, max: 100, valueText: `${Math.round(patch.reverb)}%`, defaultValue: 38 },
        ];
      }

    case 'SEL':
      if (subIdx === 1) {
        // SEL 2/2: FILTER MOD
        const kf = patch.fKeyfollow ?? 50;
        const f2e = patch.f2EnvAmt ?? 0;
        const vs = patch.velSens ?? 50;
        return [
          { label: 'FLT ENV AMT', value: patch.filterEnvAmt, min: -100, max: 100, valueText: `${Math.round(patch.filterEnvAmt)}%`, defaultValue: 50 },
          { label: 'KEYFOLLOW', value: kf, min: 0, max: 100, valueText: `${Math.round(kf)}%`, defaultValue: 50 },
          { label: 'F2 ENV', value: f2e, min: -100, max: 100, valueText: `${Math.round(f2e)}%`, defaultValue: 0 },
          { label: 'VEL SENS', value: vs, min: 0, max: 100, valueText: `${Math.round(vs)}%`, defaultValue: 50 },
        ];
      }
      // SEL 1/2: FILTER ARCH
      {
        const f1t = (patch.f1Type ?? 0) % 4;
        const f2t = (patch.f2Type ?? 0) % 4;
        const rt = patch.filterRoute % 3;
        const fb = patch.fBalance ?? 50;
        return [
          { label: 'FILTER 1', value: f1t, min: 0, max: 3, valueText: FILTER_TYPE_NAMES[f1t] || 'LOWPASS', isDiscrete: true, defaultValue: 0 },
          { label: 'ROUTING', value: rt, min: 0, max: 2, valueText: FILTER_ROUTE_NAMES[rt] || 'SERIAL', isDiscrete: true, defaultValue: 0 },
          { label: 'FILTER 2', value: f2t, min: 0, max: 3, valueText: FILTER_TYPE_NAMES[f2t] || 'LOWPASS', isDiscrete: true, defaultValue: 0 },
          { label: 'FLT BALANCE', value: fb, min: 0, max: 100, valueText: `${Math.round(fb)}%`, defaultValue: 50 },
        ];
      }

    case 'EDIT':
      if (subIdx === 1) {
        // EDIT 2/3: SUB & NOI
        const sw = (patch.subWave ?? 0) % 3;
        const nv = patch.noiseLevel ?? 0;
        const rv = patch.ringMod ?? 0;
        return [
          { label: 'SUB LEVEL', value: patch.subLevel, min: 0, max: 100, valueText: `${Math.round(patch.subLevel)}%`, defaultValue: 30 },
          { label: 'SUB WAVE', value: sw, min: 0, max: 2, valueText: SUB_WAVE_NAMES[sw] || 'SQUARE', isDiscrete: true, defaultValue: 0 },
          { label: 'NOISE', value: nv, min: 0, max: 100, valueText: `${Math.round(nv)}%`, defaultValue: 0 },
          { label: 'RING MOD', value: rv, min: 0, max: 100, valueText: `${Math.round(rv)}%`, defaultValue: 0 },
        ];
      }
      if (subIdx === 2) {
        // EDIT 3/3: SYNC & DRV
        const sy = patch.oscSync ? 1 : 0;
        const fm = patch.fmAmt ?? 0;
        const up = patch.uniPan ?? 65;
        return [
          { label: 'SYNC', value: sy, min: 0, max: 1, valueText: sy ? 'ON' : 'OFF', isDiscrete: true, defaultValue: 0 },
          { label: 'FM AMT', value: fm, min: 0, max: 100, valueText: `${Math.round(fm)}%`, defaultValue: 0 },
          { label: 'UNI PAN', value: up, min: 0, max: 100, valueText: `${Math.round(up)}%`, defaultValue: 65 },
          { label: 'DRIVE', value: patch.drive, min: 0, max: 100, valueText: `${Math.round(patch.drive)}%`, defaultValue: 16 },
        ];
      }
      // EDIT 1/3: OSC & UNI
      {
        const ob = patch.oscBal ?? 50;
        const o2s = patch.osc2Semi ?? 0;
        const showPw = patch.oscWave === 2 || patch.oscWave === 5;
        const pwOrSp = showPw ? (patch.pulseWidth ?? 50) : (patch.spread ?? patch.detune);
        const uni = Math.max(1, Math.min(5, patch.unison));
        return [
          { label: 'OSC BAL', value: ob, min: 0, max: 100, valueText: `${Math.round(ob)}%`, defaultValue: 50 },
          { label: 'OSC2 PITCH', value: o2s, min: -24, max: 24, valueText: `${o2s >= 0 ? '+' : ''}${o2s}st`, isDiscrete: true, defaultValue: 0 },
          { label: patch.oscWave === 5 ? 'WT POS' : showPw ? 'PULSE W' : 'SPREAD', value: pwOrSp, min: 0, max: 100, valueText: `${Math.round(pwOrSp)}%`, defaultValue: 50 },
          { label: 'UNISON', value: uni, min: 1, max: 5, valueText: `${uni}V`, isDiscrete: true, defaultValue: 3 },
        ];
      }

    case 'ENV':
      if (subIdx === 1) {
        // ENV 2/2: FILTER ENV
        return [
          { label: 'FLT ATTACK', value: patch.fAttack, min: 0, max: 100, valueText: fmtEnvMs(patch.fAttack, 2000), defaultValue: 2 },
          { label: 'FLT DECAY', value: patch.fDecay, min: 0, max: 100, valueText: fmtEnvMs(patch.fDecay, 2500), defaultValue: 36 },
          { label: 'FLT SUSTAIN', value: patch.fSustain, min: 0, max: 100, valueText: `${Math.round(patch.fSustain)}%`, defaultValue: 30 },
          { label: 'FLT RELEASE', value: patch.fRelease, min: 0, max: 100, valueText: fmtEnvMs(patch.fRelease, 2500), defaultValue: 28 },
        ];
      }
      // ENV 1/2: AMP ENV
      return [
        { label: 'ATTACK', value: patch.attack, min: 0, max: 100, valueText: fmtEnvMs(patch.attack, 2000), defaultValue: 4 },
        { label: 'DECAY', value: patch.decay, min: 0, max: 100, valueText: fmtEnvMs(patch.decay, 3000), defaultValue: 48 },
        { label: 'SUSTAIN', value: patch.sustain, min: 0, max: 100, valueText: `${Math.round(patch.sustain)}%`, defaultValue: 72 },
        { label: 'RELEASE', value: patch.release, min: 0, max: 100, valueText: fmtEnvMs(patch.release, 3000), defaultValue: 38 },
      ];

    case 'LFO':
      if (subIdx === 1) {
        // LFO 2/3: LFO 2 MATRIX
        const r2 = patch.lfo2Rate ?? 1.8;
        const d2 = patch.lfo2Depth ?? 0;
        const dst2 = (patch.lfo2Target ?? 4) % 16;
        const sh2 = (patch.lfo2Wave ?? 0) % 4;
        return [
          { label: 'RATE', value: r2, min: 0.1, max: 20, valueText: `${r2.toFixed(1)}Hz`, defaultValue: 1.8 },
          { label: 'DEPTH', value: d2, min: 0, max: 100, valueText: `${Math.round(d2)}%`, defaultValue: 0 },
          { label: 'DESTINATION', value: dst2, min: 0, max: 15, valueText: LFO_TARGET_NAMES[dst2] || 'PANNING', isDiscrete: true, defaultValue: 4 },
          { label: 'SHAPE', value: sh2, min: 0, max: 3, valueText: LFO_WAVE_NAMES[sh2] || 'SINE', isDiscrete: true, defaultValue: 0 },
        ];
      }
      if (subIdx === 2) {
        // LFO 3/3: SWARM & DET
        const swd = patch.swarmDepth ?? 20;
        const swr = patch.swarmRate ?? 16;
        const gl = Math.min(85, patch.glide);
        const cents = Math.round((patch.detune / 100) * 78);
        return [
          { label: 'SWARM', value: swd, min: 0, max: 100, valueText: `${Math.round(swd)}%`, defaultValue: 20 },
          { label: 'SWARM RATE', value: swr, min: 1, max: 80, valueText: `${(swr * 0.05).toFixed(1)}Hz`, defaultValue: 16 },
          { label: 'GLIDE', value: gl, min: 0, max: 85, valueText: `${Math.round(gl)}`, defaultValue: 8 },
          { label: 'OSC2 DETUNE', value: patch.detune, min: 0, max: 100, valueText: `+${cents}c`, defaultValue: 28 },
        ];
      }
      // LFO 1/3: LFO 1 MATRIX
      {
        const dst1 = patch.lfoTarget % 16;
        const sh1 = patch.lfoWave % 4;
        return [
          { label: 'RATE', value: patch.lfoRate, min: 0.1, max: 20, valueText: `${patch.lfoRate.toFixed(1)}Hz`, defaultValue: 2.2 },
          { label: 'DEPTH', value: patch.lfoDepth, min: 0, max: 100, valueText: `${Math.round(patch.lfoDepth)}%`, defaultValue: 12 },
          { label: 'DESTINATION', value: dst1, min: 0, max: 15, valueText: LFO_TARGET_NAMES[dst1] || 'FLT1 CUTOFF', isDiscrete: true, defaultValue: 0 },
          { label: 'SHAPE', value: sh1, min: 0, max: 3, valueText: LFO_WAVE_NAMES[sh1] || 'SINE', isDiscrete: true, defaultValue: 0 },
        ];
      }

    case 'ARP':
      if (subIdx === 1) {
        // ARP 2/3: ARP GROOVE
        return [
          { label: 'OCTAVES', value: state.arpOctaves, min: 1, max: 4, valueText: `${state.arpOctaves} OCT`, isDiscrete: true, defaultValue: 2 },
          { label: 'DENSITY', value: state.arpDensity, min: 10, max: 100, valueText: `${Math.round(state.arpDensity)}%`, defaultValue: 100 },
          { label: 'GATE', value: state.arpGate, min: 20, max: 95, valueText: `${Math.round(state.arpGate)}%`, defaultValue: 72 },
          { label: 'ACCENT', value: state.arpAccent, min: 0, max: 100, valueText: `${Math.round(state.arpAccent)}%`, defaultValue: 35 },
        ];
      }
      if (subIdx === 2) {
        // ARP 3/3: PROGRESSIONS
        const ps = (state.progStyle ?? 0) % PROG_STYLES.length;
        const pb = Math.max(4, Math.min(16, state.progBars ?? 8));
        const pv = (state.progVoicing ?? 0) & 3;
        const pm = (state.progMode ?? 0) % 3;
        return [
          { label: 'STYLE', value: ps, min: 0, max: PROG_STYLES.length - 1, valueText: PROG_STYLES[ps]?.shortName || 'OFF', isDiscrete: true, defaultValue: 0 },
          { label: 'BARS', value: pb, min: 4, max: 16, valueText: `${pb} BAR`, isDiscrete: true, defaultValue: 8 },
          { label: 'VOICING', value: pv, min: 0, max: 3, valueText: PROG_VOICING_NAMES[pv] || 'CLOSE', isDiscrete: true, defaultValue: 0 },
          { label: 'MODE', value: pm, min: 0, max: 2, valueText: PROG_MODE_NAMES[pm] || 'KEY TRIG', isDiscrete: true, defaultValue: 0 },
        ];
      }
      // ARP 1/3: ARP SETUP
      return [
        { label: 'ARP', value: state.arpEnabled ? 1 : 0, min: 0, max: 1, valueText: state.arpEnabled ? 'ON' : 'OFF', isDiscrete: true, defaultValue: 0 },
        { label: 'LATCH', value: state.arpLatch ? 1 : 0, min: 0, max: 1, valueText: state.arpLatch ? 'ON' : 'OFF', isDiscrete: true, defaultValue: 0 },
        { label: 'PATTERN', value: state.arpMode, min: 0, max: ARP_MODE_NAMES.length - 1, valueText: ARP_MODE_NAMES[state.arpMode] || 'UP/DN', isDiscrete: true, defaultValue: 2 },
        { label: 'RATE', value: state.arpRate, min: 0, max: ARP_RATE_NAMES.length - 1, valueText: ARP_RATE_NAMES[state.arpRate] || '1/16', isDiscrete: true, defaultValue: 5 },
      ];

    case 'SEQ': {
      const voice = state.drumVoices[state.seqDrumVoice] || state.drumVoices[0];
      const totalSteps = Math.max(16, state.seqBars * 16);
      if (subIdx === 1) {
        // SEQ 2/4: EUCLID & GRV
        const dp = (state.seqEuclidPatIdx ?? 0) % DRUM_EUCLID_PAT_NAMES.length;
        return [
          { label: 'EUC HITS', value: voice.eucHits, min: 0, max: 16, valueText: `${voice.eucHits}/${totalSteps}`, isDiscrete: true, defaultValue: 4 },
          { label: 'ROTATE', value: voice.eucRotate, min: 0, max: 15, valueText: `+${voice.eucRotate}`, isDiscrete: true, defaultValue: 0 },
          { label: 'SWING', value: state.seqSwing, min: 50, max: 75, valueText: `${Math.round(state.seqSwing)}%`, defaultValue: 50 },
          { label: 'PATTERN', value: dp, min: 0, max: DRUM_EUCLID_PAT_NAMES.length - 1, valueText: DRUM_EUCLID_PAT_NAMES[dp] || 'TECHNO', isDiscrete: true, defaultValue: 0 },
        ];
      }
      if (subIdx === 2) {
        // SEQ 3/4: DRUM LOOP
        const viewBar = Math.max(0, Math.min(state.seqBars - 1, state.seqViewBar ?? 0));
        const loopMode = (state.seqLoopMode ?? Math.max(0, state.seqBars - 1)) % DRUM_LOOP_NAMES.length;
        return [
          { label: 'VIEW BAR', value: viewBar, min: 0, max: Math.max(0, state.seqBars - 1), valueText: `BAR ${viewBar + 1}`, isDiscrete: true, defaultValue: 0 },
          { label: 'DRM LOOP', value: loopMode, min: 0, max: DRUM_LOOP_NAMES.length - 1, valueText: DRUM_LOOP_NAMES[loopMode] || '4 BAR (64)', isDiscrete: true, defaultValue: 3 },
          { label: 'BAR VIEW', value: state.seqBarViewMode ?? 0, min: 0, max: 1, valueText: DRUM_BAR_VIEW_NAMES[state.seqBarViewMode ?? 0] || 'FOLLOW', isDiscrete: true, defaultValue: 0 },
          { label: 'AUTO FILL', value: state.seqAutoFill ?? 0, min: 0, max: DRUM_AUTO_FILL_NAMES.length - 1, valueText: DRUM_AUTO_FILL_NAMES[state.seqAutoFill ?? 0] || 'OFF', isDiscrete: true, defaultValue: 0 },
        ];
      }
      if (subIdx === 3) {
        // SEQ 4/4: SIDECHAIN
        const duckAmt = Math.round(state.seqDuckAmt ?? 87);
        const duckRel = Math.round(state.seqDuckRel ?? 320);
        const duckSrc = (state.seqDuckSrc ?? 0) % DRUM_DUCK_SRC_NAMES.length;
        const busIdx = (state.seqDrumBusMode ?? 1) % DRUM_BUS_NAMES.length;
        return [
          { label: 'DUCK AMT', value: duckAmt, min: 0, max: 100, valueText: `${duckAmt}%`, defaultValue: 87 },
          { label: 'DUCK SRC', value: duckSrc, min: 0, max: DRUM_DUCK_SRC_NAMES.length - 1, valueText: DRUM_DUCK_SRC_NAMES[duckSrc] || 'BD', isDiscrete: true, defaultValue: 0 },
          { label: 'DUCK REL', value: duckRel, min: 60, max: 480, valueText: `${duckRel}ms`, defaultValue: 320 },
          { label: 'DRM BUS', value: busIdx, min: 0, max: DRUM_BUS_NAMES.length - 1, valueText: DRUM_BUS_NAMES[busIdx] || 'WARM CONSOLE', isDiscrete: true, defaultValue: 1 },
        ];
      }
      // SEQ 1/4: DRUM VOX
      return [
        { label: 'TUNE', value: voice.tune, min: -12, max: 12, valueText: `${voice.tune >= 0 ? '+' : ''}${voice.tune}st`, isDiscrete: true, defaultValue: 0 },
        { label: 'DECAY', value: voice.decay, min: 25, max: 200, valueText: `${Math.round(voice.decay)}%`, defaultValue: 100 },
        { label: 'TONE', value: voice.tone, min: 0, max: 100, valueText: `${Math.round(voice.tone)}%`, defaultValue: 60 },
        { label: 'LEVEL', value: voice.level, min: 0, max: 100, valueText: `${Math.round(voice.level)}%`, defaultValue: 90 },
      ];
    }

    case 'GLO':
      if (subIdx === 1) {
        // GLO 2/4: UI & VOICE
        return [
          { label: 'THEME', value: state.gloTheme % GLO_THEME_NAMES.length, min: 0, max: GLO_THEME_NAMES.length - 1, valueText: GLO_THEME_NAMES[state.gloTheme % GLO_THEME_NAMES.length] || 'ABYSSAL', isDiscrete: true, defaultValue: 1 },
          { label: 'VOICE MODE', value: state.gloVoiceMode % GLO_VOICE_MODE_NAMES.length, min: 0, max: GLO_VOICE_MODE_NAMES.length - 1, valueText: GLO_VOICE_MODE_NAMES[state.gloVoiceMode % GLO_VOICE_MODE_NAMES.length] || 'POLY', isDiscrete: true, defaultValue: 0 },
          { label: 'POLY', value: state.gloPoly, min: 1, max: 8, valueText: `${state.gloPoly}V`, isDiscrete: true, defaultValue: 8 },
          { label: 'AT DEST', value: state.gloAtDest % GLO_AT_DEST_NAMES.length, min: 0, max: GLO_AT_DEST_NAMES.length - 1, valueText: GLO_AT_DEST_NAMES[state.gloAtDest % GLO_AT_DEST_NAMES.length] || 'CUTOFF', isDiscrete: true, defaultValue: 0 },
        ];
      }
      if (subIdx === 2) {
        // GLO 3/4: RANDOM
        const rs = (state.randStyle ?? 0) % RAND_STYLE_NAMES.length;
        const rc = state.randCount ?? 0;
        const ch = state.randChaos ?? 60;
        return [
          { label: 'STYLE', value: rs, min: 0, max: RAND_STYLE_NAMES.length - 1, valueText: RAND_STYLE_NAMES[rs] || 'ALL', isDiscrete: true, defaultValue: 0 },
          { label: 'RANDOMIZE', value: rc % 16, min: 0, max: 15, valueText: rc > 0 ? `GEN #${rc}` : 'TURN!', isDiscrete: true, defaultValue: 0 },
          { label: 'CHAOS', value: ch, min: 20, max: 100, valueText: `${Math.round(ch)}%`, defaultValue: 60 },
          { label: 'BANK X', value: state.saveSlot, min: 0, max: 7, valueText: `X${state.saveSlot + 1}`, isDiscrete: true, defaultValue: 0 },
        ];
      }
      if (subIdx === 3) {
        // GLO 4/4: MIDI & BT I/O
        const sc = state.midiSynthCh ?? 1;
        const dc = state.midiDrumCh ?? 10;
        const bt = (state.btMode ?? 0) % BT_MODE_NAMES.length;
        const om = (state.audioOutMode ?? 0) % OUT_MODE_NAMES.length;
        return [
          { label: 'SYNTH CH', value: sc, min: 0, max: 16, valueText: sc === 0 ? 'OMNI' : `${sc}`, isDiscrete: true, defaultValue: 1 },
          { label: 'DRUM CH', value: dc, min: 0, max: 16, valueText: dc === 0 ? 'OFF' : `${dc}`, isDiscrete: true, defaultValue: 10 },
          { label: 'BT MIDI', value: bt, min: 0, max: BT_MODE_NAMES.length - 1, valueText: BT_MODE_NAMES[bt] || 'PC + KYBD', isDiscrete: true, defaultValue: 0 },
          { label: 'OUT LEVEL', value: om, min: 0, max: OUT_MODE_NAMES.length - 1, valueText: OUT_MODE_NAMES[om] || 'AUTO 0dB', isDiscrete: true, defaultValue: 0 },
        ];
      }
      // GLO 1/4: SCALE & TEMPO
      return [
        { label: 'ROOT', value: state.gloRoot, min: 0, max: 11, valueText: GLO_ROOT_NAMES[state.gloRoot] || 'C', isDiscrete: true, defaultValue: 0 },
        { label: 'SCALE', value: state.gloScale % GLO_SCALE_NAMES.length, min: 0, max: GLO_SCALE_NAMES.length - 1, valueText: GLO_SCALE_NAMES[state.gloScale % GLO_SCALE_NAMES.length] || 'CHROMATIC', isDiscrete: true, defaultValue: 0 },
        { label: 'CHORD', value: state.gloChord % GLO_CHORD_NAMES.length, min: 0, max: GLO_CHORD_NAMES.length - 1, valueText: GLO_CHORD_NAMES[state.gloChord % GLO_CHORD_NAMES.length] || 'OCTAVE', isDiscrete: true, defaultValue: 1 },
        { label: 'TEMPO', value: state.seqBpm, min: 60, max: 200, valueText: `${state.seqBpm} BPM`, isDiscrete: true, defaultValue: 128 },
      ];

    case 'REC':
      return [
        { label: 'REC BARS', value: state.recBarsIdx, min: 0, max: 3, valueText: `${REC_BARS_OPTIONS[state.recBarsIdx] ?? 2} BAR`, isDiscrete: true, defaultValue: 1 },
        { label: 'REC SYNC', value: state.recSync % 2, min: 0, max: 1, valueText: REC_SYNC_NAMES[state.recSync % 2] || 'QUANT', isDiscrete: true, defaultValue: 1 },
        { label: 'COUNT-IN', value: state.recCountIn % 3, min: 0, max: 2, valueText: REC_COUNTIN_NAMES[state.recCountIn % 3] || 'AUTO', isDiscrete: true, defaultValue: 0 },
        { label: 'METRO', value: state.recMetro ? 1 : 0, min: 0, max: 1, valueText: state.recMetro ? 'ON' : 'OFF', isDiscrete: true, defaultValue: 1 },
      ];

    case 'SAVE': {
      const gainDb = patch.patchGainDb ?? 0;
      return [
        { label: 'SLOT', value: state.saveSlot, min: 0, max: 7, valueText: `X${state.saveSlot + 1}`, isDiscrete: true, defaultValue: 0 },
        { label: 'ACTION', value: state.saveAction, min: 0, max: 2, valueText: SAVE_ACTION_NAMES[state.saveAction] || 'SAVE', isDiscrete: true, defaultValue: 0 },
        { label: 'BANK', value: state.bankIdx, min: 0, max: STARFISH_BANKS.length - 1, valueText: STARFISH_BANKS[state.bankIdx]?.id || 'A', isDiscrete: true, defaultValue: 0 },
        { label: 'PATCH GAIN', value: gainDb, min: -12, max: 12, valueText: `${gainDb >= 0 ? '+' : ''}${gainDb.toFixed(1)}dB`, defaultValue: 0 },
      ];
    }

    case 'BANK':
    case 'PRESET':
    case 'SEL':
      return [
        { label: 'BANK', value: state.bankIdx, min: 0, max: STARFISH_BANKS.length - 1, valueText: STARFISH_BANKS[state.bankIdx]?.id || 'A', isDiscrete: true, defaultValue: 0 },
        { label: 'PRESET', value: state.presetIdx, min: 0, max: state.bankIdx === 9 ? 7 : 31, valueText: `${state.presetIdx + 1}/${state.bankIdx === 9 ? 8 : 32}`, isDiscrete: true, defaultValue: 0 },
        { label: 'OCTAVE', value: state.octave, min: -2, max: 2, valueText: `${state.octave >= 0 ? '+' : ''}${state.octave}`, isDiscrete: true, defaultValue: 0 },
        { label: 'ENGINE', value: state.engineIdx, min: 0, max: STARFISH_ENGINES.length - 1, valueText: STARFISH_ENGINES[state.engineIdx]?.slice(0, 5) || 'HYPER', isDiscrete: true, defaultValue: 0 },
      ];

    case 'HOME':
    default: {
      if (subIdx === 1) {
        const gainDb = patch.patchGainDb ?? 0;
        const tiltEq = patch.tiltEq ?? 0;
        const msWidth = patch.msWidth ?? 100;
        const punch = patch.punch ?? 20;
        return [
          { label: 'PATCH GAIN', value: gainDb, min: -12, max: 12, valueText: `${gainDb >= 0 ? '+' : ''}${gainDb.toFixed(1)}dB`, defaultValue: 0 },
          { label: 'TILT EQ', value: tiltEq, min: -7, max: 7, valueText: tiltEq === 0 ? 'FLAT' : `${tiltEq > 0 ? '+' : ''}${Math.round(tiltEq)}`, isDiscrete: true, defaultValue: 0 },
          { label: 'M/S WIDTH', value: msWidth, min: 0, max: 200, valueText: `${Math.round(msWidth)}%`, defaultValue: 100 },
          { label: 'PUNCH', value: punch, min: 0, max: 100, valueText: `${Math.round(punch)}%`, defaultValue: 20 },
        ];
      }
      if (subIdx === 2) {
        return [
          { label: 'SYNTH LVL', value: state.synthLvl, min: 0, max: 100, valueText: `${Math.round(state.synthLvl)}%`, defaultValue: 85 },
          { label: 'PROG LVL', value: state.progLvl, min: 0, max: 100, valueText: `${Math.round(state.progLvl)}%`, defaultValue: 72 },
          { label: 'ARP LVL', value: state.arpLvl, min: 0, max: 100, valueText: `${Math.round(state.arpLvl)}%`, defaultValue: 80 },
          { label: 'DRM LVL', value: state.drmLvl, min: 0, max: 100, valueText: `${Math.round(state.drmLvl)}%`, defaultValue: 85 },
        ];
      }
      return [
        { label: 'CUTOFF 1', value: patch.f1Cutoff, min: 40, max: 12500, valueText: fmtHz(patch.f1Cutoff), defaultValue: 3400 },
        { label: 'RESO 1', value: patch.f1Res, min: 0, max: 100, valueText: formatFilterQ(patch.f1Res), defaultValue: 28 },
        { label: 'CUTOFF 2', value: patch.f2Cutoff, min: 40, max: 12500, valueText: fmtHz(patch.f2Cutoff), defaultValue: 7800 },
        { label: 'RESO 2', value: patch.f2Res, min: 0, max: 100, valueText: formatFilterQ(patch.f2Res), defaultValue: 14 },
      ];
    }
  }
}

// Custom Screen 2 Visual Stage palettes (preserved 100%)
export const STARFISH_VIS_PALETTES = [
  { id: 'DUNES', name: 'DUNES', title: 'SAND DUNES', colors: ['#F59E0B', '#D97706', '#7C2D12', '#FDE68A'] },
  { id: 'KOI', name: 'KOI', title: 'KOI POND', colors: ['#2DD4BF', '#0D9488', '#FB7185', '#FEF3C7'] },
  { id: 'RUNNER', name: 'RUNNER', title: 'BLADE RUNNER', colors: ['#22D3EE', '#E879F9', '#F43F5E', '#A5F3FC'] },
  { id: 'VOLCANO', name: 'VOLCANO', title: 'VOLCANO', colors: ['#F97316', '#EF4444', '#7F1D1D', '#FEF08A'] },
  { id: 'SPACE', name: 'SPACE', title: 'SPACE TRIP', colors: ['#818CF8', '#C084FC', '#38BDF8', '#F8FAFC'] },
  { id: 'AURORA', name: 'AURORA', title: 'AURORA SKY', colors: ['#34D399', '#22D3EE', '#A78BFA', '#ECFDF5'] },
  { id: 'CORAL', name: 'CORAL', title: 'BIOLUM DEEP', colors: ['#38BDF8', '#F472B6', '#14B8A6', '#E0F2FE'] },
  { id: 'LOTUS', name: 'LOTUS', title: 'ZEN LOTUS', colors: ['#F472B6', '#FBBF24', '#2DD4BF', '#FFF1F2'] },
  { id: 'STORM', name: 'STORM', title: 'NEON STORM', colors: ['#93C5FD', '#818CF8', '#C084FC', '#F8FAFC'] },
  { id: 'INK', name: 'INK', title: 'SUMI-E INK', colors: ['#E2E8F0', '#F59E0B', '#38BDF8', '#FEF3C7'] },
] as const;

export const VIS_AUTO_SCENE_IDX = STARFISH_VIS_PALETTES.length; // 10 = slow random morph across all kits

export function getStarfishVisualKnobSpecs(state: StarfishState): StarfishKnobSpec[] {
  const rawPal = Math.max(0, Math.min(VIS_AUTO_SCENE_IDX, Math.round(state.visPalette ?? 0)));
  const isKitAuto = rawPal >= VIS_AUTO_SCENE_IDX;
  const pal = STARFISH_VIS_PALETTES[Math.min(STARFISH_VIS_PALETTES.length - 1, rawPal)];
  const intensity = Math.max(0, Math.min(100, Math.round(state.visMorph ?? 65)));
  const isIntAuto = intensity >= 100;
  const hueNorm = Math.max(0, Math.min(100, Math.round(state.visSpin ?? 0)));
  const isHueAuto = hueNorm >= 100;
  const hueDeg = Math.round((Math.min(99, hueNorm) / 99) * 360);
  const chaos = Math.max(0, Math.min(100, Math.round(state.visSeed ?? 22)));
  const isChaosAuto = chaos >= 100;
  return [
    { label: 'ART KIT', value: rawPal, min: 0, max: VIS_AUTO_SCENE_IDX, valueText: isKitAuto ? 'AUTO' : pal.name, isDiscrete: true, defaultValue: 0 },
    { label: 'INTENS', value: intensity, min: 0, max: 100, valueText: isIntAuto ? 'AUTO' : `${intensity}%`, defaultValue: 65 },
    { label: 'HUE', value: hueNorm, min: 0, max: 100, valueText: isHueAuto ? 'AUTO' : `${hueDeg}°`, defaultValue: 0 },
    { label: 'CHAOS', value: chaos, min: 0, max: 100, valueText: isChaosAuto ? 'AUTO' : `${chaos}%`, defaultValue: 22 },
  ];
}

// K1-K4 -> open page's active sub-page (Display A)
// K5-K8 -> next SEQ sub-page when in SEQ drum grid mode; otherwise universal Visual Art controls (Display B)
export function getStarfishKnobSpecs(state: StarfishState): StarfishKnobSpec[] {
  const activeSub = getActiveSubPageIdx(state);
  const left = getStarfishSubPageKnobs(state, state.page, activeSub);
  if (state.page === 'SEQ' && !state.browserOpen && state.drumAddonEnabled) {
    const nextSub = getNextSubPageIdx('SEQ', activeSub);
    const right = getStarfishSubPageKnobs(state, 'SEQ', nextSub);
    return [...left, ...right];
  }
  const right = getStarfishVisualKnobSpecs(state);
  return [...left, ...right];
}
