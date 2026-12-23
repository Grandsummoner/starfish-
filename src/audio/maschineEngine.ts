import { DspParams, DspPluginConfig, PadConfig, PadSampleRef, SampleSlice, VoiceType } from '../types/maschine';
import { LFO_WAVE_NAMES, midiToFreq, StarfishPatch } from '../types/starfish';

export interface SampleBufferMeta {
  bufferId: string;
  name: string;
  duration: number;
  sampleRate: number;
  lengthSamples: number;
  channels: number;
}

export interface SamplePreviewState {
  active: boolean;
  bufferId: string | null;
  startNorm: number;
  endNorm: number;
  currentNorm: number;
  loopEnabled: boolean;
}

export const DEFAULT_SAMPLE_ID = 'demo-break-120';

class MaschineAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private masterFilter: BiquadFilterNode | null = null;
  private shaper: WaveShaperNode | null = null;
  private delayLeft: DelayNode | null = null;
  private delayRight: DelayNode | null = null;
  private delayFeedbackLeft: GainNode | null = null;
  private delayFeedbackRight: GainNode | null = null;
  private delayWet: GainNode | null = null;
  private reverbNode: ConvolverNode | null = null;
  private reverbWet: GainNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private analyser: AnalyserNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private activeVoices: { gain: GainNode; endAt: number; chokeKey?: string }[] = [];
  private starfishVoices: Map<number, { stop: (releaseSec?: number) => void }> = new Map();
  private starfishJingleTimers: number[] = [];
  private starfishBus: GainNode | null = null;
  private starfishDrive: WaveShaperNode | null = null;
  private starfishCrush: WaveShaperNode | null = null;
  private starfishTiltLow: BiquadFilterNode | null = null;
  private starfishTiltHigh: BiquadFilterNode | null = null;
  private starfishChorusDelayL: DelayNode | null = null;
  private starfishChorusDelayR: DelayNode | null = null;
  private starfishChorusDepthL: GainNode | null = null;
  private starfishChorusDepthR: GainNode | null = null;
  private starfishChorusWet: GainNode | null = null;
  private starfishDelaySend: GainNode | null = null;
  private starfishReverbSend: GainNode | null = null;
  private starfishReverbTone: BiquadFilterNode | null = null;
  private starfishLastDriveKey = -1;
  private starfishLastCrushKey = -1;
  private starfishLastSatEnabled = false;
  private starfishLastBpm = 120;
  private sampleBuffers: Map<string, AudioBuffer> = new Map();
  private sampleMeta: Map<string, SampleBufferMeta> = new Map();
  private editSeq = 1;
  private previewSource: AudioBufferSourceNode | null = null;
  private previewGain: GainNode | null = null;
  private previewInfo: {
    bufferId: string;
    startNorm: number;
    endNorm: number;
    loopEnabled: boolean;
    loopStartNorm: number;
    loopEndNorm: number;
    startedAt: number;
    durationSec: number;
    playbackRate: number;
  } | null = null;

  private currentParams: DspParams = {
    cutoff: 3200,
    resonance: 4.2,
    fmIndex: 95,
    drive: 28,
    delayTime: 280,
    delayFeedback: 38,
    reverbMix: 24,
    oscDetune: 12,
    lfoRate: 2.4,
    lfoDepth: 25,
    swing: 12,
    masterVolume: 15,
  };

  private currentPlugin: DspPluginConfig = {
    pluginName: 'ZackenAcidLab',
    pluginId: 'ZckA',
    manufacturer: 'LabUser',
    pluginType: 'instrument',
    oscWaveform: 'sawtooth',
    filterType: 'lowpass',
    saturatorMode: 'tanh',
    lfoTarget: 'cutoff',
    pingPongDelay: true,
  };

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext })
          .webkitAudioContext;
      if (!AudioCtx) return null;

      this.ctx = new AudioCtx();
      this.buildGraph(this.ctx);
    }

    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private buildGraph(ctx: AudioContext) {
    this.masterGain = ctx.createGain();
    this.masterFilter = ctx.createBiquadFilter();
    this.shaper = ctx.createWaveShaper();
    this.compressor = ctx.createDynamicsCompressor();
    this.analyser = ctx.createAnalyser();
    this.analyser.fftSize = 512;
    this.analyser.smoothingTimeConstant = 0.82;

    // Delay network (ping-pong capable)
    this.delayLeft = ctx.createDelay(1.5);
    this.delayRight = ctx.createDelay(1.5);
    this.delayFeedbackLeft = ctx.createGain();
    this.delayFeedbackRight = ctx.createGain();
    this.delayWet = ctx.createGain();
    const delayMerger = ctx.createChannelMerger(2);

    this.delayLeft.connect(this.delayFeedbackLeft);
    this.delayRight.connect(this.delayFeedbackRight);
    this.delayFeedbackLeft.connect(this.delayRight);
    this.delayFeedbackRight.connect(this.delayLeft);
    this.delayLeft.connect(delayMerger, 0, 0);
    this.delayRight.connect(delayMerger, 0, 1);
    delayMerger.connect(this.delayWet);

    // Algorithmic Impulse Response for Reverb (lush enough for Starfish Cloud/Shimmer/Arena)
    this.reverbNode = ctx.createConvolver();
    this.reverbNode.buffer = this.createImpulseResponse(ctx, 2.8, 2.2);
    this.reverbWet = ctx.createGain();
    this.reverbNode.connect(this.reverbWet);

    // Dedicated live Starfish FX Bus (all FX knobs update smoothly in real time)
    this.starfishBus = ctx.createGain();
    this.starfishDrive = ctx.createWaveShaper();
    this.starfishDrive.oversample = '2x';
    this.starfishDrive.curve = this.makeStarfishDriveCurve(0);
    this.starfishCrush = ctx.createWaveShaper();
    this.starfishCrush.curve = this.makeStarfishCrushCurve(0);
    this.starfishTiltLow = ctx.createBiquadFilter();
    this.starfishTiltLow.type = 'lowshelf';
    this.starfishTiltLow.frequency.value = 420;
    this.starfishTiltLow.gain.value = 0;
    this.starfishTiltHigh = ctx.createBiquadFilter();
    this.starfishTiltHigh.type = 'highshelf';
    this.starfishTiltHigh.frequency.value = 1600;
    this.starfishTiltHigh.gain.value = 0;

    // Stereo modulated chorus (dual out-of-phase delay lines)
    this.starfishChorusDelayL = ctx.createDelay(0.1);
    this.starfishChorusDelayR = ctx.createDelay(0.1);
    this.starfishChorusDelayL.delayTime.value = 0.013;
    this.starfishChorusDelayR.delayTime.value = 0.019;
    this.starfishChorusDepthL = ctx.createGain();
    this.starfishChorusDepthR = ctx.createGain();
    this.starfishChorusDepthL.gain.value = 0;
    this.starfishChorusDepthR.gain.value = 0;
    this.starfishChorusWet = ctx.createGain();
    this.starfishChorusWet.gain.value = 0;
    const chorusLfo = ctx.createOscillator();
    chorusLfo.type = 'sine';
    chorusLfo.frequency.value = 0.85;
    chorusLfo.connect(this.starfishChorusDepthL);
    chorusLfo.connect(this.starfishChorusDepthR);
    this.starfishChorusDepthL.connect(this.starfishChorusDelayL.delayTime);
    this.starfishChorusDepthR.connect(this.starfishChorusDelayR.delayTime);
    chorusLfo.start();
    const chorusMerger = ctx.createChannelMerger(2);
    this.starfishChorusDelayL.connect(chorusMerger, 0, 0);
    this.starfishChorusDelayR.connect(chorusMerger, 0, 1);
    chorusMerger.connect(this.starfishChorusWet);

    // Dedicated Starfish Delay & Reverb/Cloud sends
    this.starfishDelaySend = ctx.createGain();
    this.starfishDelaySend.gain.value = 0;
    this.starfishReverbSend = ctx.createGain();
    this.starfishReverbSend.gain.value = 0;
    this.starfishReverbTone = ctx.createBiquadFilter();
    this.starfishReverbTone.type = 'lowpass';
    this.starfishReverbTone.frequency.value = 8500;

    this.starfishBus.connect(this.starfishDrive);
    this.starfishDrive.connect(this.starfishCrush);
    this.starfishCrush.connect(this.starfishTiltLow);
    this.starfishTiltLow.connect(this.starfishTiltHigh);
    this.starfishTiltHigh.connect(this.compressor);
    this.starfishTiltHigh.connect(this.starfishChorusDelayL);
    this.starfishTiltHigh.connect(this.starfishChorusDelayR);
    this.starfishChorusWet.connect(this.compressor);
    this.starfishTiltHigh.connect(this.starfishDelaySend);
    this.starfishDelaySend.connect(this.delayLeft);
    this.starfishTiltHigh.connect(this.starfishReverbSend);
    this.starfishReverbSend.connect(this.starfishReverbTone);
    this.starfishReverbTone.connect(this.reverbNode);

    // Noise buffer
    this.noiseBuffer = this.createNoiseBuffer(ctx);

    // Routing: Voice -> masterFilter -> shaper -> (dry + delay + reverb) -> compressor -> masterGain -> analyser -> destination
    this.masterFilter.connect(this.shaper);
    this.shaper.connect(this.compressor);

    this.shaper.connect(this.delayLeft);
    this.delayWet.connect(this.compressor);

    this.shaper.connect(this.reverbNode);
    this.reverbWet.connect(this.compressor);

    this.compressor.threshold.value = -10;
    this.compressor.knee.value = 12;
    this.compressor.ratio.value = 4;
    this.compressor.attack.value = 0.004;
    this.compressor.release.value = 0.14;

    this.compressor.connect(this.masterGain);
    this.masterGain.connect(this.analyser);
    this.analyser.connect(ctx.destination);

    this.applyParams(this.currentParams, this.currentPlugin);
  }

  private createNoiseBuffer(ctx: AudioContext): AudioBuffer {
    const length = ctx.sampleRate * 1.5;
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buffer;
  }

  private createImpulseResponse(
    ctx: AudioContext,
    duration: number,
    decay: number
  ): AudioBuffer {
    const length = Math.floor(ctx.sampleRate * duration);
    const impulse = ctx.createBuffer(2, length, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const channel = impulse.getChannelData(c);
      for (let i = 0; i < length; i++) {
        channel[i] =
          (Math.random() * 2 - 1) * Math.pow(1 - i / length, decay);
      }
    }
    return impulse;
  }

  private makeDistortionCurve(
    amount: number,
    mode: DspPluginConfig['saturatorMode']
  ): Float32Array<ArrayBuffer> {
    const samples = 1024;
    const buffer = new ArrayBuffer(samples * 4);
    const curve = new Float32Array(buffer);
    const drive = 1 + (amount / 100) * 14;
    for (let i = 0; i < samples; i++) {
      const x = (i * 2) / samples - 1;
      if (mode === 'hardclip') {
        curve[i] = Math.max(-0.85, Math.min(0.85, x * drive)) / 0.85;
      } else if (mode === 'wavefold') {
        curve[i] = Math.sin(x * drive * 1.6);
      } else {
        curve[i] = Math.tanh(x * drive);
      }
    }
    return curve;
  }

  public updateConfig(params: DspParams, plugin: DspPluginConfig) {
    this.currentParams = params;
    this.currentPlugin = plugin;
    if (this.ctx) {
      this.applyParams(params, plugin);
    }
  }

  private applyParams(params: DspParams, plugin: DspPluginConfig) {
    if (
      !this.ctx ||
      !this.masterFilter ||
      !this.shaper ||
      !this.delayLeft ||
      !this.delayRight ||
      !this.delayFeedbackLeft ||
      !this.delayFeedbackRight ||
      !this.delayWet ||
      !this.reverbWet ||
      !this.masterGain
    ) {
      return;
    }
    const now = this.ctx.currentTime;
    this.masterFilter.type = plugin.filterType;
    this.masterFilter.frequency.setTargetAtTime(
      Math.max(60, Math.min(18000, params.cutoff)),
      now,
      0.015
    );
    this.masterFilter.Q.setTargetAtTime(
      Math.max(0.5, Math.min(20, params.resonance)),
      now,
      0.015
    );

    this.shaper.curve = this.makeDistortionCurve(
      params.drive,
      plugin.saturatorMode
    );

    const delaySec = Math.max(0.03, Math.min(1.2, params.delayTime / 1000));
    this.delayLeft.delayTime.setTargetAtTime(delaySec, now, 0.03);
    this.delayRight.delayTime.setTargetAtTime(
      plugin.pingPongDelay ? delaySec * 0.75 : delaySec,
      now,
      0.03
    );

    const fb = Math.max(0, Math.min(0.86, params.delayFeedback / 100));
    this.delayFeedbackLeft.gain.setTargetAtTime(fb, now, 0.02);
    this.delayFeedbackRight.gain.setTargetAtTime(fb, now, 0.02);
    this.delayWet.gain.setTargetAtTime(0.32, now, 0.02);

    this.reverbWet.gain.setTargetAtTime(
      (params.reverbMix / 100) * 0.55,
      now,
      0.03
    );

    this.masterGain.gain.setTargetAtTime(
      (params.masterVolume / 100) * 0.85,
      now,
      0.02
    );
  }

  public getAnalyser(): AnalyserNode | null {
    return this.analyser;
  }

  public chokeAll() {
    this.stopSamplePreview();
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    this.activeVoices.forEach((v) => {
      try {
        v.gain.gain.cancelScheduledValues(now);
        v.gain.gain.setValueAtTime(v.gain.gain.value, now);
        v.gain.gain.linearRampToValueAtTime(0.0001, now + 0.008);
      } catch {
        // Ignore already disconnected voices
      }
    });
    this.activeVoices = [];
  }

  // ==================== REAL AUDIOBUFFER SAMPLER ====================

  private registerBuffer(bufferId: string, name: string, buffer: AudioBuffer): SampleBufferMeta {
    this.sampleBuffers.set(bufferId, buffer);
    const meta: SampleBufferMeta = {
      bufferId,
      name,
      duration: buffer.duration,
      sampleRate: buffer.sampleRate,
      lengthSamples: buffer.length,
      channels: buffer.numberOfChannels,
    };
    this.sampleMeta.set(bufferId, meta);
    return meta;
  }

  public ensureDefaultSampleBuffer(): SampleBufferMeta {
    const existing = this.sampleMeta.get(DEFAULT_SAMPLE_ID);
    if (existing) return existing;

    const ctx = this.ensureContext();
    const sr = ctx?.sampleRate ?? 44100;
    const bpm = 120;
    const beatSec = 60 / bpm; // 0.5s
    const totalSec = beatSec * 8; // 2 bars (4.0s)
    const length = Math.floor(sr * totalSec);

    const buffer = ctx
      ? ctx.createBuffer(2, length, sr)
      : new AudioBuffer({ length, numberOfChannels: 2, sampleRate: sr });

    const left = buffer.getChannelData(0);
    const right = buffer.getChannelData(1);

    // Deterministic seeded noise for crisp reproducible breakbeat transients
    let seed = 13379;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return (seed / 4294967296) * 2 - 1;
    };

    const addKick = (tSec: number, gain: number) => {
      const start = Math.floor(tSec * sr);
      const dur = Math.floor(0.28 * sr);
      let phase = 0;
      for (let i = 0; i < dur && start + i < length; i++) {
        const t = i / sr;
        const freq = 52 + 135 * Math.exp(-t * 28);
        phase += (2 * Math.PI * freq) / sr;
        const env = Math.exp(-t * 11.5);
        const click = t < 0.008 ? Math.sin(2 * Math.PI * 1200 * t) * (1 - t / 0.008) * 0.35 : 0;
        const s = (Math.sin(phase) * env + click) * gain;
        left[start + i] += s;
        right[start + i] += s;
      }
    };

    const addSnare = (tSec: number, gain: number) => {
      const start = Math.floor(tSec * sr);
      const dur = Math.floor(0.22 * sr);
      let lp = 0;
      for (let i = 0; i < dur && start + i < length; i++) {
        const t = i / sr;
        const tone = Math.sin(2 * Math.PI * (185 - 55 * Math.min(1, t * 8)) * t) * Math.exp(-t * 22) * 0.5;
        const raw = rand();
        lp = lp * 0.45 + raw * 0.55;
        const snap = (raw - lp * 0.35) * Math.exp(-t * 15) * 0.65;
        const s = (tone + snap) * gain;
        left[start + i] += s * 0.96;
        right[start + i] += s * 1.04;
      }
    };

    const addHat = (tSec: number, gain: number, open: boolean = false) => {
      const start = Math.floor(tSec * sr);
      const dur = Math.floor((open ? 0.24 : 0.06) * sr);
      let prev = 0;
      for (let i = 0; i < dur && start + i < length; i++) {
        const t = i / sr;
        const n = rand();
        const hp = n - prev;
        prev = n * 0.85;
        const env = Math.exp(-t * (open ? 12 : 48));
        const s = hp * env * gain;
        left[start + i] += s * 0.82;
        right[start + i] += s * 1.05;
      }
    };

    const addChordStab = (tSec: number, freqs: number[], durSec: number, gain: number, pan: number) => {
      const start = Math.floor(tSec * sr);
      const dur = Math.floor(durSec * sr);
      const lGain = gain * Math.cos(((pan + 1) * Math.PI) / 4);
      const rGain = gain * Math.sin(((pan + 1) * Math.PI) / 4);
      for (let i = 0; i < dur && start + i < length; i++) {
        const t = i / sr;
        const atk = Math.min(1, t / 0.008);
        const rel = Math.exp(-t * (3.2 / durSec));
        let sum = 0;
        for (let k = 0; k < freqs.length; k++) {
          const f = freqs[k];
          sum += (Math.sin(2 * Math.PI * f * t) + 0.28 * Math.sin(4 * Math.PI * f * t)) / freqs.length;
        }
        const s = sum * atk * rel;
        left[start + i] += s * lGain;
        right[start + i] += s * rGain;
      }
    };

    // Bar 1 & 2 kicks, snares, hats + soulful Rhodes minor-9th stabs
    [0, 1.25, 2.0, 2.75, 4.0, 5.25, 6.0, 6.5].forEach((b, idx) =>
      addKick(b * beatSec, idx % 4 === 0 ? 0.88 : 0.72)
    );
    [1.0, 3.0, 5.0, 7.0, 7.75].forEach((b, idx) =>
      addSnare(b * beatSec, idx === 4 ? 0.36 : 0.74)
    );
    for (let s = 0; s < 16; s++) {
      addHat(s * 0.5 * beatSec, s % 2 === 1 ? 0.26 : 0.16, s === 7 || s === 15);
    }
    addChordStab(0.0 * beatSec, [220, 261.63, 329.63, 392.0], 0.65, 0.52, -0.25); // Am7
    addChordStab(1.75 * beatSec, [196, 246.94, 293.66, 349.23], 0.42, 0.42, 0.25); // G7
    addChordStab(3.5 * beatSec, [174.61, 220, 261.63, 329.63], 0.55, 0.48, -0.15); // Fmaj7
    addChordStab(4.5 * beatSec, [220, 261.63, 329.63, 440], 0.48, 0.44, 0.2); // Am
    addChordStab(6.25 * beatSec, [146.83, 220, 261.63, 329.63], 0.6, 0.5, -0.2); // Dm7

    // Soft-limit to avoid clipping
    for (let i = 0; i < length; i++) {
      left[i] = Math.tanh(left[i] * 0.92);
      right[i] = Math.tanh(right[i] * 0.92);
    }

    return this.registerBuffer(DEFAULT_SAMPLE_ID, 'SoulBreak_120BPM.wav', buffer);
  }

  public async loadSampleFile(file: File): Promise<SampleBufferMeta> {
    const ctx = this.ensureContext();
    if (!ctx) throw new Error('AudioContext unavailable');
    const arr = await file.arrayBuffer();
    const decoded = await ctx.decodeAudioData(arr);
    const id = `user-${Date.now()}-${this.editSeq++}`;
    return this.registerBuffer(id, file.name, decoded);
  }

  public getSampleMeta(bufferId: string): SampleBufferMeta | null {
    if (bufferId === DEFAULT_SAMPLE_ID && !this.sampleMeta.has(DEFAULT_SAMPLE_ID)) {
      return this.ensureDefaultSampleBuffer();
    }
    return this.sampleMeta.get(bufferId) ?? null;
  }

  public listSamples(): SampleBufferMeta[] {
    if (!this.sampleMeta.has(DEFAULT_SAMPLE_ID)) {
      this.ensureDefaultSampleBuffer();
    }
    return Array.from(this.sampleMeta.values());
  }

  public getSampleBuffer(bufferId: string): AudioBuffer | null {
    if (bufferId === DEFAULT_SAMPLE_ID && !this.sampleBuffers.has(DEFAULT_SAMPLE_ID)) {
      this.ensureDefaultSampleBuffer();
    }
    return this.sampleBuffers.get(bufferId) ?? null;
  }

  public getWaveformPeaks(
    bufferId: string,
    buckets: number,
    startNorm: number = 0,
    endNorm: number = 1
  ): { left: number[]; right: number[] } {
    const buf = this.getSampleBuffer(bufferId);
    if (!buf) {
      return {
        left: Array(buckets).fill(0),
        right: Array(buckets).fill(0),
      };
    }
    const chL = buf.getChannelData(0);
    const chR = buf.numberOfChannels > 1 ? buf.getChannelData(1) : chL;
    const totalLen = buf.length;
    const sIdx = Math.max(0, Math.min(totalLen - 1, Math.floor(startNorm * totalLen)));
    const eIdx = Math.max(sIdx + 1, Math.min(totalLen, Math.floor(endNorm * totalLen)));
    const span = eIdx - sIdx;
    const left: number[] = new Array(buckets);
    const right: number[] = new Array(buckets);

    for (let i = 0; i < buckets; i++) {
      const bStart = sIdx + Math.floor((i * span) / buckets);
      const bEnd = Math.min(eIdx, sIdx + Math.floor(((i + 1) * span) / buckets) + 1);
      const stride = Math.max(1, Math.floor((bEnd - bStart) / 32));
      let peakL = 0;
      let peakR = 0;
      for (let j = bStart; j < bEnd; j += stride) {
        const vl = Math.abs(chL[j]);
        const vr = Math.abs(chR[j]);
        if (vl > peakL) peakL = vl;
        if (vr > peakR) peakR = vr;
      }
      left[i] = peakL;
      right[i] = peakR;
    }
    return { left, right };
  }

  public findNearestZeroCrossing(bufferId: string, normPos: number): number {
    const buf = this.getSampleBuffer(bufferId);
    if (!buf) return normPos;
    const ch = buf.getChannelData(0);
    const len = ch.length;
    const center = Math.max(0, Math.min(len - 1, Math.floor(normPos * len)));
    const radius = Math.min(512, Math.floor(len * 0.005));
    let bestIdx = center;
    let bestDist = radius + 1;
    for (let i = Math.max(1, center - radius); i < Math.min(len - 1, center + radius); i++) {
      if ((ch[i - 1] <= 0 && ch[i] >= 0) || (ch[i - 1] >= 0 && ch[i] <= 0)) {
        const d = Math.abs(i - center);
        if (d < bestDist) {
          bestDist = d;
          bestIdx = i;
        }
      }
    }
    return bestIdx / len;
  }

  public detectSlices(bufferId: string, sensitivityPct: number): SampleSlice[] {
    const buf = this.getSampleBuffer(bufferId);
    if (!buf) return [{ id: 1, start: 0, end: 1 }];
    const ch = buf.getChannelData(0);
    const sr = buf.sampleRate;
    const winSize = Math.max(128, Math.floor(sr * 0.01)); // 10ms RMS windows
    const numWins = Math.floor(ch.length / winSize);
    if (numWins < 4) return [{ id: 1, start: 0, end: 1 }];

    const rms = new Float32Array(numWins);
    let maxRms = 0;
    for (let w = 0; w < numWins; w++) {
      let sum = 0;
      const off = w * winSize;
      for (let i = 0; i < winSize; i++) {
        const v = ch[off + i];
        sum += v * v;
      }
      const r = Math.sqrt(sum / winSize);
      rms[w] = r;
      if (r > maxRms) maxRms = r;
    }

    // Positive flux (onset strength)
    const flux = new Float32Array(numWins);
    let maxFlux = 0;
    for (let w = 1; w < numWins; w++) {
      const diff = Math.max(0, rms[w] - rms[w - 1]);
      flux[w] = diff;
      if (diff > maxFlux) maxFlux = diff;
    }

    // Higher sensitivity = lower threshold = more slices
    const normThresh = Math.max(0.06, 0.72 - (sensitivityPct / 100) * 0.62);
    const thresh = maxFlux * normThresh;
    const minGapWins = Math.max(6, Math.round(22 - (sensitivityPct / 100) * 14)); // 60ms..220ms

    const boundaries: number[] = [0];
    let lastWin = 0;
    for (let w = 2; w < numWins - 2; w++) {
      if (
        flux[w] >= thresh &&
        rms[w] >= maxRms * 0.14 &&
        flux[w] >= flux[w - 1] &&
        flux[w] >= flux[w + 1] &&
        w - lastWin >= minGapWins
      ) {
        boundaries.push((w * winSize) / ch.length);
        lastWin = w;
        if (boundaries.length >= 64) break;
      }
    }
    boundaries.push(1);

    return boundaries.slice(0, -1).map((start, idx) => ({
      id: idx + 1,
      start,
      end: boundaries[idx + 1],
    }));
  }

  public splitEqualSlices(count: number): SampleSlice[] {
    const n = Math.max(1, Math.min(64, Math.round(count)));
    return Array.from({ length: n }, (_, i) => ({
      id: i + 1,
      start: i / n,
      end: (i + 1) / n,
    }));
  }

  public gridSlices(
    bufferId: string,
    bpm: number,
    division: '1/4' | '1/8' | '1/16' | '1/32'
  ): SampleSlice[] {
    const meta = this.getSampleMeta(bufferId);
    if (!meta || meta.duration <= 0) return [{ id: 1, start: 0, end: 1 }];
    const beatSec = 60 / Math.max(40, bpm);
    const divBeats =
      division === '1/4' ? 1 : division === '1/8' ? 0.5 : division === '1/16' ? 0.25 : 0.125;
    const stepNorm = (beatSec * divBeats) / meta.duration;
    const boundaries: number[] = [0];
    let pos = stepNorm;
    while (pos < 0.995 && boundaries.length < 64) {
      boundaries.push(pos);
      pos += stepNorm;
    }
    boundaries.push(1);
    return boundaries.slice(0, -1).map((start, idx) => ({
      id: idx + 1,
      start,
      end: boundaries[idx + 1],
    }));
  }

  private cloneBufferMeta(baseId: string, suffix: string, nextBuf: AudioBuffer): SampleBufferMeta {
    const prevMeta = this.getSampleMeta(baseId);
    const cleanName = (prevMeta?.name ?? 'Sample.wav').replace(/\.wav$/i, '');
    const id = `edit-${this.editSeq++}-${Date.now()}`;
    return this.registerBuffer(id, `${cleanName}_${suffix}.wav`, nextBuf);
  }

  public truncateSample(bufferId: string, startNorm: number, endNorm: number): SampleBufferMeta | null {
    const buf = this.getSampleBuffer(bufferId);
    if (!buf) return null;
    const s = Math.max(0, Math.min(buf.length - 2, Math.floor(startNorm * buf.length)));
    const e = Math.max(s + 1, Math.min(buf.length, Math.floor(endNorm * buf.length)));
    const nextLen = Math.max(1, e - s);
    const next = new AudioBuffer({
      length: nextLen,
      numberOfChannels: buf.numberOfChannels,
      sampleRate: buf.sampleRate,
    });
    for (let c = 0; c < buf.numberOfChannels; c++) {
      const src = buf.getChannelData(c);
      const dst = next.getChannelData(c);
      dst.set(src.subarray(s, e));
    }
    return this.cloneBufferMeta(bufferId, 'trunc', next);
  }

  public normalizeSample(bufferId: string): SampleBufferMeta | null {
    const buf = this.getSampleBuffer(bufferId);
    if (!buf) return null;
    let peak = 0;
    for (let c = 0; c < buf.numberOfChannels; c++) {
      const src = buf.getChannelData(c);
      for (let i = 0; i < src.length; i++) {
        const v = Math.abs(src[i]);
        if (v > peak) peak = v;
      }
    }
    const scale = peak > 0.0001 ? 0.98 / peak : 1;
    const next = new AudioBuffer({
      length: buf.length,
      numberOfChannels: buf.numberOfChannels,
      sampleRate: buf.sampleRate,
    });
    for (let c = 0; c < buf.numberOfChannels; c++) {
      const src = buf.getChannelData(c);
      const dst = next.getChannelData(c);
      for (let i = 0; i < src.length; i++) dst[i] = src[i] * scale;
    }
    return this.cloneBufferMeta(bufferId, 'norm', next);
  }

  public reverseSample(bufferId: string): SampleBufferMeta | null {
    const buf = this.getSampleBuffer(bufferId);
    if (!buf) return null;
    const next = new AudioBuffer({
      length: buf.length,
      numberOfChannels: buf.numberOfChannels,
      sampleRate: buf.sampleRate,
    });
    for (let c = 0; c < buf.numberOfChannels; c++) {
      const src = buf.getChannelData(c);
      const dst = next.getChannelData(c);
      for (let i = 0; i < src.length; i++) dst[i] = src[src.length - 1 - i];
    }
    return this.cloneBufferMeta(bufferId, 'rev', next);
  }

  public fadeSample(
    bufferId: string,
    startNorm: number,
    endNorm: number,
    direction: 'in' | 'out'
  ): SampleBufferMeta | null {
    const buf = this.getSampleBuffer(bufferId);
    if (!buf) return null;
    const s = Math.max(0, Math.min(buf.length - 2, Math.floor(startNorm * buf.length)));
    const e = Math.max(s + 1, Math.min(buf.length, Math.floor(endNorm * buf.length)));
    const span = Math.max(1, e - s);
    const next = new AudioBuffer({
      length: buf.length,
      numberOfChannels: buf.numberOfChannels,
      sampleRate: buf.sampleRate,
    });
    for (let c = 0; c < buf.numberOfChannels; c++) {
      const src = buf.getChannelData(c);
      const dst = next.getChannelData(c);
      dst.set(src);
      for (let i = s; i < e; i++) {
        const p = (i - s) / span;
        dst[i] *= direction === 'in' ? p : 1 - p;
      }
    }
    return this.cloneBufferMeta(bufferId, direction === 'in' ? 'fin' : 'fout', next);
  }

  public silenceSample(bufferId: string, startNorm: number, endNorm: number): SampleBufferMeta | null {
    const buf = this.getSampleBuffer(bufferId);
    if (!buf) return null;
    const s = Math.max(0, Math.min(buf.length - 2, Math.floor(startNorm * buf.length)));
    const e = Math.max(s + 1, Math.min(buf.length, Math.floor(endNorm * buf.length)));
    const next = new AudioBuffer({
      length: buf.length,
      numberOfChannels: buf.numberOfChannels,
      sampleRate: buf.sampleRate,
    });
    for (let c = 0; c < buf.numberOfChannels; c++) {
      const src = buf.getChannelData(c);
      const dst = next.getChannelData(c);
      dst.set(src);
      dst.fill(0, s, e);
    }
    return this.cloneBufferMeta(bufferId, 'sil', next);
  }

  public stopSamplePreview() {
    if (this.previewSource) {
      try {
        this.previewSource.stop();
      } catch {
        // Ignore already stopped source
      }
      this.previewSource = null;
    }
    if (this.previewGain && this.ctx) {
      try {
        this.previewGain.disconnect();
      } catch {
        // Ignore
      }
      this.previewGain = null;
    }
    this.previewInfo = null;
  }

  public getSamplePreviewState(): SamplePreviewState {
    if (!this.previewInfo || !this.ctx) {
      return {
        active: false,
        bufferId: null,
        startNorm: 0,
        endNorm: 1,
        currentNorm: 0,
        loopEnabled: false,
      };
    }
    const p = this.previewInfo;
    const elapsedSec = (this.ctx.currentTime - p.startedAt) * p.playbackRate;
    const playOffset = elapsedSec / Math.max(0.001, p.durationSec);
    if (p.loopEnabled && p.loopEndNorm > p.loopStartNorm) {
      const absStart = p.startNorm + playOffset;
      if (absStart < p.loopEndNorm) {
        return {
          active: true,
          bufferId: p.bufferId,
          startNorm: p.startNorm,
          endNorm: p.endNorm,
          currentNorm: absStart,
          loopEnabled: true,
        };
      }
      const loopSpan = p.loopEndNorm - p.loopStartNorm;
      const wrapped = p.loopStartNorm + ((absStart - p.loopStartNorm) % loopSpan);
      return {
        active: true,
        bufferId: p.bufferId,
        startNorm: p.startNorm,
        endNorm: p.endNorm,
        currentNorm: wrapped,
        loopEnabled: true,
      };
    }
    const cur = p.startNorm + playOffset;
    if (cur >= p.endNorm) {
      this.previewInfo = null;
      return {
        active: false,
        bufferId: null,
        startNorm: 0,
        endNorm: 1,
        currentNorm: 0,
        loopEnabled: false,
      };
    }
    return {
      active: true,
      bufferId: p.bufferId,
      startNorm: p.startNorm,
      endNorm: p.endNorm,
      currentNorm: cur,
      loopEnabled: false,
    };
  }

  public playSampleRegion(
    ref: PadSampleRef,
    opts?: {
      gain?: number;
      pan?: number;
      playbackRate?: number;
      chokeKey?: string;
      isPreview?: boolean;
      maxDurationSec?: number;
      onEnded?: () => void;
    }
  ) {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterFilter) return;
    const buf = this.getSampleBuffer(ref.bufferId);
    if (!buf) return;

    const now = ctx.currentTime;
    const startNorm = Math.max(0, Math.min(0.995, ref.start));
    const endNorm = Math.max(startNorm + 0.005, Math.min(1, ref.end));
    const startSec = startNorm * buf.duration;
    const regionDurSec = (endNorm - startNorm) * buf.duration;
    const playbackRate = Math.max(0.25, Math.min(4, opts?.playbackRate ?? 1));

    if (opts?.isPreview) {
      this.stopSamplePreview();
    }

    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.setValueAtTime(playbackRate, now);

    const useLoop = ref.loopEnabled && ref.loopEnd > ref.loopStart + 0.005;
    if (useLoop) {
      src.loop = true;
      src.loopStart = Math.max(0, Math.min(buf.duration - 0.02, ref.loopStart * buf.duration));
      src.loopEnd = Math.max(src.loopStart + 0.01, Math.min(buf.duration, ref.loopEnd * buf.duration));
    }

    const voiceGate = ctx.createGain();
    const level = Math.max(0.05, Math.min(1.2, opts?.gain ?? 0.9));
    voiceGate.gain.setValueAtTime(0.001, now);
    voiceGate.gain.linearRampToValueAtTime(level, now + 0.003);

    const pan = opts?.pan ?? 0;
    if (Math.abs(pan) > 0.01 && typeof ctx.createStereoPanner === 'function') {
      const panner = ctx.createStereoPanner();
      panner.pan.setValueAtTime(Math.max(-1, Math.min(1, pan)), now);
      voiceGate.connect(panner);
      panner.connect(this.masterFilter);
    } else {
      voiceGate.connect(this.masterFilter);
    }

    src.connect(voiceGate);

    const maxPlaySec = opts?.maxDurationSec ?? (useLoop ? (opts?.isPreview ? 16 : 4.0) : undefined);
    if (useLoop && maxPlaySec !== undefined) {
      const stopAt = now + maxPlaySec;
      voiceGate.gain.setValueAtTime(level, Math.max(now + 0.01, stopAt - 0.02));
      voiceGate.gain.linearRampToValueAtTime(0.0001, stopAt);
      src.start(now, startSec);
      src.stop(stopAt + 0.01);
      this.activeVoices.push({ gain: voiceGate, endAt: stopAt + 0.05, chokeKey: opts?.chokeKey });
    } else if (useLoop) {
      src.start(now, startSec);
      this.activeVoices.push({ gain: voiceGate, endAt: now + 30, chokeKey: opts?.chokeKey });
    } else {
      const actualEnd = now + regionDurSec / playbackRate;
      voiceGate.gain.setValueAtTime(level, Math.max(now + 0.006, actualEnd - 0.006));
      voiceGate.gain.linearRampToValueAtTime(0.0001, actualEnd);
      src.start(now, startSec, regionDurSec);
      this.activeVoices.push({ gain: voiceGate, endAt: actualEnd + 0.05, chokeKey: opts?.chokeKey });
    }

    if (opts?.isPreview) {
      this.previewSource = src;
      this.previewGain = voiceGate;
      this.previewInfo = {
        bufferId: ref.bufferId,
        startNorm,
        endNorm,
        loopEnabled: useLoop,
        loopStartNorm: ref.loopStart,
        loopEndNorm: ref.loopEnd,
        startedAt: now,
        durationSec: buf.duration,
        playbackRate,
      };
      src.onended = () => {
        if (this.previewSource === src) {
          this.previewSource = null;
          this.previewGain = null;
          this.previewInfo = null;
        }
        opts?.onEnded?.();
      };
    } else if (opts?.onEnded) {
      src.onended = opts.onEnded;
    }
  }

  public triggerMetronome(accent: boolean) {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;
    const masterVolNorm = Math.max(0, Math.min(1, this.currentParams.masterVolume / 100));
    if (masterVolNorm <= 0.001) return;
    this.masterGain.gain.setTargetAtTime(masterVolNorm * 0.85, ctx.currentTime, 0.01);
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(accent ? 1560 : 980, now);
    g.gain.setValueAtTime(accent ? 0.18 : 0.1, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.045);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.05);
  }

  private chokeGroupVoices(chokeKey?: string) {
    if (!this.ctx || !chokeKey) return;
    const now = this.ctx.currentTime;
    this.activeVoices.forEach((v) => {
      if (v.chokeKey === chokeKey) {
        try {
          v.gain.gain.cancelScheduledValues(now);
          v.gain.gain.setValueAtTime(v.gain.gain.value, now);
          v.gain.gain.linearRampToValueAtTime(0.0001, now + 0.006);
        } catch {
          // Ignore disconnected nodes
        }
      }
    });
  }

  public triggerPad(
    pad: PadConfig,
    velocity: number = 0.9,
    pitchOffsetSemis: number = 0,
    groupGain: number = 1,
    pan: number = 0,
    chokeGroupOverride?: number
  ) {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterFilter || !this.noiseBuffer) return;

    const chokeGroup = chokeGroupOverride ?? pad.chokeGroup ?? 0;
    const chokeKey = chokeGroup > 0 ? `chg-${chokeGroup}` : undefined;
    this.chokeGroupVoices(chokeKey);

    const now = ctx.currentTime;
    const level =
      Math.max(0.05, Math.min(1, velocity)) *
      pad.gain *
      Math.max(0, Math.min(1.2, groupGain));
    const totalSemis = (pad.tuneSemis ?? 0) + pitchOffsetSemis;
    const freqMul = Math.pow(2, totalSemis / 12);

    if (pad.sample && this.getSampleBuffer(pad.sample.bufferId)) {
      this.playSampleRegion(pad.sample, {
        gain: level,
        pan,
        playbackRate: freqMul,
        chokeKey,
      });
      return;
    }

    const freq = pad.baseFreq * freqMul;

    this.synthesizeVoice(ctx, pad.voice, freq, level, now, pan, chokeKey, pitchOffsetSemis !== 0);
  }

  public triggerChord(
    pad: PadConfig,
    velocity: number = 0.85,
    rootOffsetSemis: number = 0,
    groupGain: number = 1,
    pan: number = 0,
    intervals: number[] = [0, 3, 7, 10]
  ) {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterFilter || !this.noiseBuffer) return;
    const chokeGroup = pad.chokeGroup ?? 0;
    const chokeKey = chokeGroup > 0 ? `chg-${chokeGroup}` : undefined;
    this.chokeGroupVoices(chokeKey);

    const now = ctx.currentTime;
    const polyScale = 1 / Math.sqrt(Math.max(1, intervals.length));
    const level =
      Math.max(0.05, Math.min(1, velocity)) *
      pad.gain *
      Math.max(0, Math.min(1.2, groupGain)) *
      polyScale;

    // For noise/high-freq drum voices used in Chords mode, center their melodic pitch around C3..C4 so chords are unmistakably harmonic
    const isNoiseOrHighDrum =
      pad.voice === 'chat' || pad.voice === 'ohat' || pad.voice === 'clap' || pad.voice === 'noise';
    const base = isNoiseOrHighDrum
      ? 261.63
      : pad.baseFreq < 90
      ? pad.baseFreq * 2
      : pad.baseFreq;
    const totalSemis = (pad.tuneSemis ?? 0) + rootOffsetSemis;
    const rootFreq = base * Math.pow(2, totalSemis / 12);

    if (pad.voice === 'chord') {
      this.synthesizeChordStack(ctx, rootFreq, level * 1.15, now, pan, intervals, chokeKey);
      return;
    }

    intervals.forEach((semi, idx) => {
      const noteFreq = rootFreq * Math.pow(2, semi / 12);
      // Slight natural human strum (6ms) for thick polyphonic chord articulation
      const noteTime = now + idx * 0.006;
      this.synthesizeVoice(ctx, pad.voice, noteFreq, level, noteTime, pan, chokeKey, true);
    });
  }

  private synthesizeChordStack(
    ctx: AudioContext,
    freq: number,
    level: number,
    now: number,
    pan: number,
    intervals: number[],
    chokeKey?: string
  ) {
    if (!this.masterFilter) return;
    this.activeVoices = this.activeVoices.filter((v) => v.endAt > now);
    const voiceGate = ctx.createGain();
    voiceGate.gain.setValueAtTime(1, now);
    if (Math.abs(pan) > 0.01 && typeof ctx.createStereoPanner === 'function') {
      const panner = ctx.createStereoPanner();
      panner.pan.setValueAtTime(Math.max(-1, Math.min(1, pan)), now);
      voiceGate.connect(panner);
      panner.connect(this.masterFilter);
    } else {
      voiceGate.connect(this.masterFilter);
    }
    this.activeVoices.push({ gain: voiceGate, endAt: now + 0.8, chokeKey });

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.001, now);
    env.gain.linearRampToValueAtTime(level * 0.36, now + 0.012);
    env.gain.exponentialRampToValueAtTime(0.001, now + 0.44);
    env.connect(voiceGate);

    intervals.forEach((semi, idx) => {
      const osc = ctx.createOscillator();
      osc.type = this.currentPlugin.oscWaveform;
      osc.frequency.setValueAtTime(freq * Math.pow(2, semi / 12), now);
      osc.detune.setValueAtTime((idx - 1.5) * this.currentParams.oscDetune, now);
      osc.connect(env);
      osc.start(now);
      osc.stop(now + 0.47);
    });
  }

  private synthesizeVoice(
    ctx: AudioContext,
    voice: VoiceType,
    freq: number,
    level: number,
    now: number,
    pan: number = 0,
    chokeKey?: string,
    melodicPitchMode: boolean = false
  ) {
    if (!this.masterFilter || !this.noiseBuffer) return;

    // Prune finished voices and wrap output through a per-voice choke GainNode (+ StereoPanner if panned)
    this.activeVoices = this.activeVoices.filter((v) => v.endAt > now);
    const voiceGate = ctx.createGain();
    voiceGate.gain.setValueAtTime(1, now);
    if (Math.abs(pan) > 0.01 && typeof ctx.createStereoPanner === 'function') {
      const panner = ctx.createStereoPanner();
      panner.pan.setValueAtTime(Math.max(-1, Math.min(1, pan)), now);
      voiceGate.connect(panner);
      panner.connect(this.masterFilter);
    } else {
      voiceGate.connect(this.masterFilter);
    }
    this.activeVoices.push({ gain: voiceGate, endAt: now + 0.8, chokeKey });
    const voiceOut: AudioNode = voiceGate;

    switch (voice) {
      case 'kick':
      case 'subkick': {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        const startFreq = voice === 'kick' ? freq * 2.8 : freq * 2.1;
        osc.frequency.setValueAtTime(startFreq, now);
        osc.frequency.exponentialRampToValueAtTime(freq, now + 0.045);
        osc.frequency.exponentialRampToValueAtTime(Math.max(24, freq * 0.78), now + 0.34);

        gain.gain.setValueAtTime(level * 1.15, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + (voice === 'subkick' ? 0.45 : 0.32));

        osc.connect(gain);
        gain.connect(voiceOut);
        osc.start(now);
        osc.stop(now + 0.48);
        break;
      }

      case 'snare': {
        // Tone body tracks pitch cleanly
        const osc = ctx.createOscillator();
        const oscGain = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(freq * 1.4, now);
        osc.frequency.exponentialRampToValueAtTime(Math.max(55, freq * 0.75), now + 0.14);
        oscGain.gain.setValueAtTime(level * 0.7, now);
        oscGain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
        osc.connect(oscGain);
        oscGain.connect(voiceOut);
        osc.start(now);
        osc.stop(now + 0.17);

        // Noise snap tracks pitch
        const noise = ctx.createBufferSource();
        noise.buffer = this.noiseBuffer;
        const hp = ctx.createBiquadFilter();
        hp.type = 'bandpass';
        hp.frequency.setValueAtTime(Math.max(320, Math.min(7200, freq * 6.5)), now);
        hp.Q.value = 1.4;
        const nGain = ctx.createGain();
        nGain.gain.setValueAtTime(level * 0.78, now);
        nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.21);
        noise.connect(hp);
        hp.connect(nGain);
        nGain.connect(voiceOut);
        noise.start(now);
        noise.stop(now + 0.22);
        break;
      }

      case 'clap': {
        // Tuned formant bandpass + subtle resonant pitch ping so Clap plays 16 distinct pitches
        const bpFreq = Math.max(260, Math.min(7000, freq * 1.35));
        for (let burst = 0; burst < 3; burst++) {
          const t = now + burst * 0.011;
          const noise = ctx.createBufferSource();
          noise.buffer = this.noiseBuffer;
          const bp = ctx.createBiquadFilter();
          bp.type = 'bandpass';
          bp.frequency.setValueAtTime(bpFreq, t);
          bp.Q.value = 2.8;
          const g = ctx.createGain();
          g.gain.setValueAtTime(level * 0.62, t);
          g.gain.exponentialRampToValueAtTime(0.001, t + (burst === 2 ? 0.19 : 0.025));
          noise.connect(bp);
          bp.connect(g);
          g.connect(voiceOut);
          noise.start(t);
          noise.stop(t + 0.2);
        }
        const tone = ctx.createOscillator();
        const tGain = ctx.createGain();
        tone.type = 'triangle';
        tone.frequency.setValueAtTime(Math.max(120, Math.min(3500, freq * 0.5)), now);
        tGain.gain.setValueAtTime(level * 0.22, now);
        tGain.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
        tone.connect(tGain);
        tGain.connect(voiceOut);
        tone.start(now);
        tone.stop(now + 0.12);
        break;
      }

      case 'chat':
      case 'ohat': {
        const dur = voice === 'chat' ? 0.075 : 0.28;
        const noise = ctx.createBufferSource();
        noise.buffer = this.noiseBuffer;
        const hp = ctx.createBiquadFilter();
        hp.type = 'bandpass';
        hp.frequency.setValueAtTime(Math.max(400, Math.min(14000, freq)), now);
        hp.Q.value = melodicPitchMode ? 5.5 : 1.9;
        const g = ctx.createGain();
        g.gain.setValueAtTime(level * 0.48, now);
        g.gain.exponentialRampToValueAtTime(0.001, now + dur);
        noise.connect(hp);
        hp.connect(g);
        g.connect(voiceOut);
        noise.start(now);
        noise.stop(now + dur + 0.02);

        // Pitched metallic partial so hats track all 16 chromatic/chord pitches
        const metal = ctx.createOscillator();
        const mGain = ctx.createGain();
        metal.type = melodicPitchMode ? 'triangle' : 'square';
        const pitchedMetalFreq = Math.max(130, Math.min(4800, freq > 2000 ? freq * 0.08 : freq));
        metal.frequency.setValueAtTime(pitchedMetalFreq, now);
        mGain.gain.setValueAtTime(level * (melodicPitchMode ? 0.34 : 0.14), now);
        mGain.gain.exponentialRampToValueAtTime(0.001, now + (melodicPitchMode ? Math.max(0.22, dur) : dur * 0.9));
        metal.connect(mGain);
        mGain.connect(voiceOut);
        metal.start(now);
        metal.stop(now + (melodicPitchMode ? 0.26 : dur + 0.01));
        break;
      }

      case 'perc':
      case 'rim':
      case 'zap': {
        const osc = ctx.createOscillator();
        const mod = ctx.createOscillator();
        const modGain = ctx.createGain();
        const g = ctx.createGain();

        osc.type = voice === 'rim' ? 'square' : 'triangle';
        osc.frequency.setValueAtTime(freq, now);
        if (voice === 'zap') {
          osc.frequency.exponentialRampToValueAtTime(Math.max(40, freq * 0.2), now + 0.18);
        }
        mod.frequency.setValueAtTime(freq * 1.414, now);
        modGain.gain.setValueAtTime(this.currentParams.fmIndex * 1.2, now);
        modGain.gain.exponentialRampToValueAtTime(1, now + 0.09);

        g.gain.setValueAtTime(level * 0.55, now);
        g.gain.exponentialRampToValueAtTime(0.001, now + (voice === 'rim' ? 0.06 : 0.17));

        mod.connect(modGain);
        modGain.connect(osc.frequency);
        osc.connect(g);
        g.connect(voiceOut);
        mod.start(now);
        osc.start(now);
        mod.stop(now + 0.19);
        osc.stop(now + 0.19);
        break;
      }

      case 'fmbass':
      case 'zacken':
      case 'arp':
      case 'drone': {
        const dur =
          voice === 'drone' ? 0.7 : voice === 'zacken' ? 0.34 : voice === 'fmbass' ? 0.28 : 0.22;
        const carrier = ctx.createOscillator();
        const mod = ctx.createOscillator();
        const modGain = ctx.createGain();
        const vcf = ctx.createBiquadFilter();
        const env = ctx.createGain();

        carrier.type = this.currentPlugin.oscWaveform;
        carrier.frequency.setValueAtTime(freq, now);
        carrier.detune.setValueAtTime(this.currentParams.oscDetune, now);

        mod.type = 'sine';
        mod.frequency.setValueAtTime(freq * (voice === 'fmbass' ? 2 : 1.5), now);
        modGain.gain.setValueAtTime(this.currentParams.fmIndex, now);
        modGain.gain.exponentialRampToValueAtTime(8, now + dur * 0.8);

        vcf.type = this.currentPlugin.filterType;
        vcf.frequency.setValueAtTime(Math.min(12000, this.currentParams.cutoff * 1.5), now);
        vcf.frequency.exponentialRampToValueAtTime(
          Math.max(120, this.currentParams.cutoff * 0.55),
          now + dur
        );
        vcf.Q.value = Math.min(12, this.currentParams.resonance * 0.7);

        env.gain.setValueAtTime(0.001, now);
        env.gain.linearRampToValueAtTime(level * 0.52, now + 0.008);
        env.gain.exponentialRampToValueAtTime(0.001, now + dur);

        mod.connect(modGain);
        modGain.connect(carrier.frequency);
        carrier.connect(vcf);
        vcf.connect(env);
        env.connect(voiceOut);

        mod.start(now);
        carrier.start(now);
        mod.stop(now + dur + 0.02);
        carrier.stop(now + dur + 0.02);
        break;
      }

      case 'chord': {
        this.synthesizeChordStack(ctx, freq, level, now, pan, [0, 3, 7, 10]);
        break;
      }

      case 'siren': {
        const osc = ctx.createOscillator();
        const lfo = ctx.createOscillator();
        const lfoGain = ctx.createGain();
        const g = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, now);
        lfo.frequency.setValueAtTime(this.currentParams.lfoRate * 2.5, now);
        lfoGain.gain.setValueAtTime(95, now);
        lfo.connect(lfoGain);
        lfoGain.connect(osc.frequency);
        g.gain.setValueAtTime(level * 0.36, now);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.55);
        osc.connect(g);
        g.connect(voiceOut);
        lfo.start(now);
        osc.start(now);
        lfo.stop(now + 0.58);
        osc.stop(now + 0.58);
        break;
      }

      case 'noise': {
        const noise = ctx.createBufferSource();
        noise.buffer = this.noiseBuffer;
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.setValueAtTime(Math.max(120, Math.min(9000, freq)), now);
        bp.frequency.exponentialRampToValueAtTime(
          Math.max(200, Math.min(12000, freq * (melodicPitchMode ? 1.1 : 2.4))),
          now + 0.3
        );
        bp.Q.value = melodicPitchMode ? 8.0 : 3.2;
        const g = ctx.createGain();
        g.gain.setValueAtTime(level * 0.45, now);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.35);
        noise.connect(bp);
        bp.connect(g);
        g.connect(voiceOut);
        noise.start(now);
        noise.stop(now + 0.37);

        if (melodicPitchMode) {
          const osc = ctx.createOscillator();
          const oGain = ctx.createGain();
          osc.type = 'triangle';
          osc.frequency.setValueAtTime(Math.max(110, Math.min(3600, freq > 900 ? freq * 0.25 : freq)), now);
          oGain.gain.setValueAtTime(level * 0.28, now);
          oGain.gain.exponentialRampToValueAtTime(0.001, now + 0.32);
          osc.connect(oGain);
          oGain.connect(voiceOut);
          osc.start(now);
          osc.stop(now + 0.34);
        }
        break;
      }
    }
  }

  private makeStarfishDriveCurve(drivePct: number): Float32Array<ArrayBuffer> {
    const samples = 512;
    const curve = new Float32Array(new ArrayBuffer(samples * 4));
    const norm = Math.max(0, Math.min(1, drivePct / 100));
    if (norm <= 0.01) {
      for (let i = 0; i < samples; i++) {
        curve[i] = (i * 2) / (samples - 1) - 1;
      }
      return curve;
    }
    const k = 1 + norm * 16;
    const normDenom = Math.tanh(k);
    for (let i = 0; i < samples; i++) {
      const x = (i * 2) / (samples - 1) - 1;
      // Slight asymmetry gives rich even harmonics for warm analog saturation
      const biased = x + norm * 0.08 * x * x;
      curve[i] = Math.tanh(biased * k) / normDenom;
    }
    return curve;
  }

  private makeStarfishCrushCurve(crushPct: number): Float32Array<ArrayBuffer> {
    const samples = 512;
    const curve = new Float32Array(new ArrayBuffer(samples * 4));
    const norm = Math.max(0, Math.min(1, crushPct / 100));
    if (norm <= 0.02) {
      for (let i = 0; i < samples; i++) {
        curve[i] = (i * 2) / (samples - 1) - 1;
      }
      return curve;
    }
    // Map 0..100% crush to 64 -> 3 quantization steps (unmistakable lo-fi crunch)
    const steps = Math.max(3, Math.round(64 * Math.pow(1 - norm, 2.1)));
    for (let i = 0; i < samples; i++) {
      const x = (i * 2) / (samples - 1) - 1;
      curve[i] = Math.round(x * steps) / steps;
    }
    return curve;
  }

  public updateStarfishFx(patch: StarfishPatch, satEnabled: boolean, bpm: number) {
    this.starfishLastSatEnabled = satEnabled;
    this.starfishLastBpm = Math.max(60, Math.min(200, bpm || 120));
    const ctx = this.ctx;
    if (
      !ctx ||
      !this.starfishDrive ||
      !this.starfishCrush ||
      !this.starfishTiltLow ||
      !this.starfishTiltHigh ||
      !this.starfishChorusDepthL ||
      !this.starfishChorusDepthR ||
      !this.starfishChorusWet ||
      !this.starfishDelaySend ||
      !this.starfishReverbSend ||
      !this.starfishReverbTone ||
      !this.delayLeft ||
      !this.delayRight ||
      !this.delayFeedbackLeft ||
      !this.delayFeedbackRight ||
      !this.delayWet ||
      !this.reverbWet
    ) {
      return;
    }

    const now = ctx.currentTime;
    const fxOn = patch.fxEnabled !== false;
    const era = Math.max(0, Math.min(4, Math.round(patch.spaceEra ?? 0)));

    // 1. DRIVE + SATURATION
    const effectiveDrive = fxOn ? Math.min(100, patch.drive + (satEnabled ? 48 : 0)) : 0;
    const driveKey = Math.round(effectiveDrive);
    if (driveKey !== this.starfishLastDriveKey) {
      this.starfishLastDriveKey = driveKey;
      this.starfishDrive.curve = this.makeStarfishDriveCurve(effectiveDrive);
    }

    // 2. CRUSH (bit-depth staircase quantizer)
    const effectiveCrush = fxOn ? Math.max(0, Math.min(100, patch.crush ?? 0)) : 0;
    const crushKey = Math.round(effectiveCrush);
    if (crushKey !== this.starfishLastCrushKey) {
      this.starfishLastCrushKey = crushKey;
      this.starfishCrush.curve = this.makeStarfishCrushCurve(effectiveCrush);
    }

    // 3. TILT EQ (combines HOME 2/3 tiltEq -7..+7 AND FX 3/3 tilt -50..+50)
    const tiltDb = Math.max(-11, Math.min(11, (patch.tiltEq ?? 0) * 1.1 + (fxOn ? (patch.tilt ?? 0) * 0.16 : 0)));
    this.starfishTiltLow.gain.setTargetAtTime(-tiltDb, now, 0.03);
    this.starfishTiltHigh.gain.setTargetAtTime(tiltDb, now, 0.03);

    // 4. CHORUS (stereo modulated delay)
    const chorusNorm = fxOn ? Math.max(0, Math.min(1, (patch.chorus ?? 0) / 100)) : 0;
    this.starfishChorusDepthL.gain.setTargetAtTime(chorusNorm * 0.0055, now, 0.04);
    this.starfishChorusDepthR.gain.setTargetAtTime(-chorusNorm * 0.0062, now, 0.04);
    this.starfishChorusWet.gain.setTargetAtTime(chorusNorm * 0.72, now, 0.04);

    // 5. DELAY (BPM-synced stereo ping-pong, sculpted by Space Era)
    const beatSec = 60 / this.starfishLastBpm;
    const eraDelayMult = [0.75, 0.5, 1.0, 1.25, 0.375][era] ?? 0.75; // dotted-8th, 8th, quarter, wide, tight freeze
    const delaySec = Math.max(0.06, Math.min(1.35, beatSec * eraDelayMult));
    this.delayLeft.delayTime.setTargetAtTime(delaySec, now, 0.04);
    this.delayRight.delayTime.setTargetAtTime(Math.min(1.35, delaySec * (era === 2 ? 1.33 : 0.75)), now, 0.04);

    const delayMixNorm = fxOn ? Math.max(0, Math.min(1, patch.delay / 100)) : 0;
    const cloudNorm = fxOn ? Math.max(0, Math.min(1, patch.cloud / 100)) : 0;
    const fbBase = fxOn ? Math.max(0, Math.min(0.84, (patch.feedback / 100) * 0.84 + (era === 4 ? 0.25 : 0))) : 0;
    const fb = Math.min(0.86, Math.max(fbBase, delayMixNorm > 0.05 ? 0.18 + cloudNorm * 0.32 : 0));

    this.starfishDelaySend.gain.setTargetAtTime(Math.min(1.0, delayMixNorm * 0.88 + cloudNorm * 0.28), now, 0.03);
    this.delayFeedbackLeft.gain.setTargetAtTime(fb, now, 0.04);
    this.delayFeedbackRight.gain.setTargetAtTime(fb, now, 0.04);
    this.delayWet.gain.setTargetAtTime(delayMixNorm > 0.01 || cloudNorm > 0.05 ? 0.74 : 0, now, 0.04);

    // 6. REVERB + CLOUD + SPACE ERA tone filter
    const eraToneHz = [9500, 5200, 3600, 6800, 12000][era] ?? 8500;
    const eraReverbBoost = [1.0, 1.15, 1.28, 1.22, 1.55][era] ?? 1.0;
    const reverbMixNorm = fxOn ? Math.max(0, Math.min(1, patch.reverb / 100)) : 0;
    const spaceSend = fxOn ? Math.min(1.25, (reverbMixNorm * 0.82 + cloudNorm * 0.72) * eraReverbBoost) : 0;
    this.starfishReverbTone.frequency.setTargetAtTime(eraToneHz, now, 0.05);
    this.starfishReverbSend.gain.setTargetAtTime(spaceSend, now, 0.03);
    this.reverbWet.gain.setTargetAtTime(spaceSend > 0.01 || patch.shimmer > 4 ? 0.72 : 0, now, 0.04);
  }

  public triggerStarfishNote(
    noteId: number,
    midiNote: number,
    velocity: number,
    patch: StarfishPatch,
    autoReleaseSec?: number
  ) {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain || !this.compressor || !this.starfishBus) return;

    // Strictly respect top Master Volume Bar (0% = dead silent)
    const masterVolNorm = Math.max(0, Math.min(1, this.currentParams.masterVolume / 100));
    if (masterVolNorm <= 0.001) return;
    this.masterGain.gain.setTargetAtTime(masterVolNorm * 0.85, ctx.currentTime, 0.01);

    // Keep live shared FX bus synced with patch params on every note trigger
    this.updateStarfishFx(patch, this.starfishLastSatEnabled, this.starfishLastBpm);

    const prev = this.starfishVoices.get(noteId);
    if (prev) {
      prev.stop(0.015);
      this.starfishVoices.delete(noteId);
    }

    const now = ctx.currentTime;
    const baseFreq = midiToFreq(midiNote + Math.round(patch.masterTune));
    const patchDbMul = Math.pow(10, Math.max(-12, Math.min(12, patch.patchGainDb ?? 0)) / 20);
    const gainLevel = Math.max(0.001, Math.min(1, velocity)) * (patch.gain / 100) * patchDbMul * 0.24;
    if (velocity <= 0.001) return;

    const punchAmt = Math.max(0, Math.min(1, (patch.punch ?? 0) / 100));
    const attackSec = 0.002 + (patch.attack / 100) * 0.7;
    const decaySec = 0.03 + (patch.decay / 100) * 1.4;
    const sustainLvl = Math.max(0.001, (patch.sustain / 100) * 0.88);
    const releaseSec = 0.02 + (patch.release / 100) * 1.6;

    const oscMix = ctx.createGain();
    const oscTypeMap: OscillatorType[] = ['sawtooth', 'sawtooth', 'square', 'triangle', 'sawtooth', 'triangle'];
    const waveType = oscTypeMap[patch.oscWave % oscTypeMap.length] || 'sawtooth';
    const oscs: OscillatorNode[] = [];

    // Hypersaw / unison detuned voice stack with M/S stereo width spread
    const voiceCount = patch.oscWave === 0 ? Math.max(1, Math.min(7, patch.unison)) : Math.min(4, Math.max(1, patch.unison));
    const detuneSpread = (patch.detune / 100) * 48; // cents spread
    const widthNorm = Math.max(0, Math.min(2, (patch.msWidth ?? 100) / 100));
    const voiceNorm = 1 / Math.sqrt(voiceCount);

    for (let i = 0; i < voiceCount; i++) {
      const osc = ctx.createOscillator();
      osc.type = waveType;
      if (punchAmt > 0.04) {
        osc.frequency.setValueAtTime(baseFreq * (1 + punchAmt * 0.35), now);
        osc.frequency.exponentialRampToValueAtTime(baseFreq, now + 0.022);
      } else {
        osc.frequency.setValueAtTime(baseFreq, now);
      }
      const frac = voiceCount > 1 ? (i / (voiceCount - 1)) * 2 - 1 : 0;
      const syncShift = patch.oscSync && i % 2 === 1 ? 1200 : 0;
      osc.detune.setValueAtTime(frac * detuneSpread + syncShift, now);
      const og = ctx.createGain();
      og.gain.setValueAtTime(voiceNorm * 0.75, now);
      osc.connect(og);
      if (typeof ctx.createStereoPanner === 'function' && voiceCount > 1) {
        const panner = ctx.createStereoPanner();
        panner.pan.setValueAtTime(Math.max(-1, Math.min(1, frac * 0.45 * widthNorm)), now);
        og.connect(panner);
        panner.connect(oscMix);
      } else {
        og.connect(oscMix);
      }
      oscs.push(osc);
    }

    // Sub oscillator (-1 octave)
    if (patch.subLevel > 2) {
      const sub = ctx.createOscillator();
      const subTypes: OscillatorType[] = ['square', 'sine', 'sawtooth'];
      sub.type = subTypes[(patch.subWave ?? 1) % 3] || 'sine';
      sub.frequency.setValueAtTime(baseFreq * 0.5, now);
      const sg = ctx.createGain();
      sg.gain.setValueAtTime((patch.subLevel / 100) * 0.48, now);
      sub.connect(sg);
      sg.connect(oscMix);
      oscs.push(sub);
    }

    // Dual multimode filters (F1 + F2)
    const f1 = ctx.createBiquadFilter();
    const f2 = ctx.createBiquadFilter();
    const fTypes: BiquadFilterType[] = ['lowpass', 'bandpass', 'highpass', 'notch'];
    f1.type = fTypes[(patch.f1Type ?? 0) % 4] || 'lowpass';
    f2.type = patch.f2Type !== undefined ? fTypes[patch.f2Type % 4] : (patch.filterRoute === 2 ? 'highpass' : 'lowpass');

    const f1Base = Math.max(40, Math.min(12500, patch.f1Cutoff));
    const f2Base = Math.max(40, Math.min(12500, patch.f2Cutoff));
    const envOct = (patch.filterEnvAmt / 100) * 4200;
    const fAtk = 0.002 + (patch.fAttack / 100) * 0.65;
    const fDec = 0.03 + (patch.fDecay / 100) * 1.2;
    const fPeak = Math.max(40, Math.min(16000, f1Base + envOct));
    const fSus = Math.max(40, Math.min(16000, f1Base + envOct * (patch.fSustain / 100)));

    f1.frequency.setValueAtTime(f1Base, now);
    f1.frequency.linearRampToValueAtTime(fPeak, now + fAtk);
    f1.frequency.exponentialRampToValueAtTime(fSus, now + fAtk + fDec);
    f1.Q.setValueAtTime(0.5 + (patch.f1Res / 100) * 17.5, now);

    f2.frequency.setValueAtTime(f2Base, now);
    f2.Q.setValueAtTime(0.5 + (patch.f2Res / 100) * 17.5, now);

    const filterOut = ctx.createGain();
    const fBal = Math.max(0, Math.min(1, (patch.fBalance ?? 50) / 100));
    if (patch.filterRoute === 1) {
      // Parallel
      oscMix.connect(f1);
      oscMix.connect(f2);
      const g1 = ctx.createGain();
      const g2 = ctx.createGain();
      g1.gain.value = 1 - fBal * 0.5;
      g2.gain.value = 0.5 + fBal * 0.5;
      f1.connect(g1);
      f2.connect(g2);
      g1.connect(filterOut);
      g2.connect(filterOut);
    } else {
      // Serial / Split
      oscMix.connect(f1);
      f1.connect(f2);
      f2.connect(filterOut);
    }

    // LFO modulation (real Starfish LFO_NAMES indices)
    let lfoOsc: OscillatorNode | null = null;
    if (patch.lfoEnabled && patch.lfoDepth > 0) {
      lfoOsc = ctx.createOscillator();
      const waveMap: Record<string, OscillatorType> = {
        SINE: 'sine',
        TRIANGLE: 'triangle',
        SAWTOOTH: 'sawtooth',
        SQUARE: 'square',
      };
      lfoOsc.type = waveMap[LFO_WAVE_NAMES[patch.lfoWave % LFO_WAVE_NAMES.length] || 'SINE'] || 'sine';
      lfoOsc.frequency.setValueAtTime(Math.max(0.1, patch.lfoRate), now);
      const lfoGain = ctx.createGain();
      if (patch.lfoTarget === 3) {
        // PITCH
        lfoGain.gain.setValueAtTime((patch.lfoDepth / 100) * 40, now);
        lfoOsc.connect(lfoGain);
        oscs.forEach((o) => lfoGain.connect(o.detune));
      } else if (patch.lfoTarget === 6) {
        // AMP LEVEL
        lfoGain.gain.setValueAtTime((patch.lfoDepth / 100) * 0.35, now);
        lfoOsc.connect(lfoGain);
        lfoGain.connect(filterOut.gain);
      } else if (patch.lfoTarget === 1) {
        // FLT2 CUTOFF
        lfoGain.gain.setValueAtTime((patch.lfoDepth / 100) * 1800, now);
        lfoOsc.connect(lfoGain);
        lfoGain.connect(f2.frequency);
      } else if (patch.lfoTarget === 2) {
        // RESONANCE
        lfoGain.gain.setValueAtTime((patch.lfoDepth / 100) * 6, now);
        lfoOsc.connect(lfoGain);
        lfoGain.connect(f1.Q);
      } else {
        // FLT1 CUTOFF (default)
        lfoGain.gain.setValueAtTime((patch.lfoDepth / 100) * 1800, now);
        lfoOsc.connect(lfoGain);
        lfoGain.connect(f1.frequency);
      }
      lfoOsc.start(now);
    }

    // Amp ADSR with optional Punch transient boost
    const env = ctx.createGain();
    const peakGain = Math.min(0.68, gainLevel * (1 + punchAmt * 0.6));
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(peakGain, now + attackSec);
    if (punchAmt > 0.04) {
      env.gain.exponentialRampToValueAtTime(Math.max(0.0005, gainLevel), now + attackSec + 0.032);
    }
    env.gain.exponentialRampToValueAtTime(Math.max(0.0005, gainLevel * sustainLvl), now + attackSec + decaySec);

    filterOut.connect(env);
    env.connect(this.starfishBus);

    // Post-filter +12st (and +19st halo) shimmer send directly into Reverb/Space bus
    // so shimmer sparkles unmistakably even when F1 lowpass is turned down!
    let shimEnv: GainNode | null = null;
    if (patch.fxEnabled && patch.shimmer > 3 && this.reverbNode && this.starfishReverbTone) {
      const shimNorm = Math.min(1, patch.shimmer / 100);
      shimEnv = ctx.createGain();
      shimEnv.gain.setValueAtTime(0.0001, now);
      shimEnv.gain.linearRampToValueAtTime(peakGain * shimNorm * 0.55, now + attackSec + 0.015);
      shimEnv.gain.exponentialRampToValueAtTime(Math.max(0.0005, gainLevel * sustainLvl * shimNorm * 0.48), now + attackSec + decaySec);

      const shimOct = ctx.createOscillator();
      shimOct.type = 'triangle';
      shimOct.frequency.setValueAtTime(baseFreq * 2, now);
      shimOct.detune.setValueAtTime(8, now);
      shimOct.connect(shimEnv);
      oscs.push(shimOct);

      if (shimNorm > 0.35) {
        const shimFifth = ctx.createOscillator();
        shimFifth.type = 'sine';
        shimFifth.frequency.setValueAtTime(baseFreq * 3, now);
        shimFifth.detune.setValueAtTime(-6, now);
        const fifthG = ctx.createGain();
        fifthG.gain.value = (shimNorm - 0.35) * 0.55;
        shimFifth.connect(fifthG);
        fifthG.connect(shimEnv);
        oscs.push(shimFifth);
      }

      shimEnv.connect(this.starfishReverbTone);
      const dryShim = ctx.createGain();
      dryShim.gain.value = 0.25;
      shimEnv.connect(dryShim);
      dryShim.connect(this.starfishBus);
    }

    oscs.forEach((o) => o.start(now));

    let stopped = false;
    const stop = (rel = releaseSec) => {
      if (stopped) return;
      stopped = true;
      const t = ctx.currentTime;
      try {
        env.gain.cancelScheduledValues(t);
        env.gain.setValueAtTime(Math.max(0.0001, env.gain.value), t);
        env.gain.exponentialRampToValueAtTime(0.0001, t + rel);
        if (shimEnv) {
          shimEnv.gain.cancelScheduledValues(t);
          shimEnv.gain.setValueAtTime(Math.max(0.0001, shimEnv.gain.value), t);
          shimEnv.gain.exponentialRampToValueAtTime(0.0001, t + rel + 0.08);
        }
        const endAt = t + rel + 0.1;
        oscs.forEach((o) => o.stop(endAt));
        lfoOsc?.stop(endAt);
      } catch {
        // Ignore already-stopped oscillator
      }
    };

    this.starfishVoices.set(noteId, { stop });

    if (autoReleaseSec && autoReleaseSec > 0) {
      window.setTimeout(() => {
        if (this.starfishVoices.get(noteId)?.stop === stop) {
          this.releaseStarfishNote(noteId);
        }
      }, Math.round(autoReleaseSec * 1000));
    }
  }

  public releaseStarfishNote(noteId: number) {
    const v = this.starfishVoices.get(noteId);
    if (!v) return;
    this.starfishVoices.delete(noteId);
    v.stop();
  }

  public stopStarfishBootJingle() {
    for (const tid of this.starfishJingleTimers) {
      window.clearTimeout(tid);
    }
    this.starfishJingleTimers = [];
    for (let i = 0; i < 5; i++) {
      this.releaseStarfishNote(900 + i);
    }
  }

  // Exact 6 boot chimes ported from Grandsummoner/starfish app/dsp.c (44.1 kHz sample tables)
  public playStarfishBootJingle(jingleIdx: number, patch?: StarfishPatch) {
    this.stopStarfishBootJingle();
    const J_NOTES: readonly (readonly number[])[] = [
      [60, 64, 67, 71, 74], // 0: CORAL MAJ9
      [62, 67, 69, 74, 79], // 1: LUNAR FIFTHS
      [64, 67, 69, 71, 76], // 2: LAGOON WAVE
      [60, 67, 65, 64, 72], // 3: STAR HOP
      [57, 64, 69, 71, 76], // 4: REEF DREAM
      [60, 62, 64, 67, 72], // 5: TURBO BOOT
    ];
    const J_STEP_SAMP = [5733, 5512, 5292, 5512, 5953, 4851];
    const J_HOLD_SAMP = [5045, 4851, 4657, 4851, 5239, 4269];
    const J_LAST_SAMP = [13759, 13229, 12701, 13229, 14287, 11642];

    const j = Math.abs(Math.round(jingleIdx)) % 6;
    const notes = J_NOTES[j];
    const stepMs = (J_STEP_SAMP[j] / 44100) * 1000;
    const holdSec = J_HOLD_SAMP[j] / 44100;
    const lastSec = J_LAST_SAMP[j] / 44100;

    // Match dsp.c sf_dsp_start_jingle envelope/cutoff clamping so chimes always sing brightly
    const jp: StarfishPatch = patch
      ? {
          ...patch,
          attack: Math.min(patch.attack, 12),
          decay: Math.min(patch.decay, 34),
          sustain: Math.max(patch.sustain, 54),
          release: Math.min(patch.release, 36),
          fAttack: Math.min(patch.fAttack, 12),
          f1Cutoff: Math.max(patch.f1Cutoff, 2600),
          glide: 0,
        }
      : {
          name: 'BOOT CHIME',
          bank: 'A',
          category: 'KEYS',
          oscWave: 0,
          unison: 2,
          detune: 22,
          subLevel: 12,
          f1Cutoff: 4200,
          f1Res: 14,
          f2Cutoff: 9000,
          f2Res: 8,
          filterRoute: 0,
          filterEnvAmt: 30,
          attack: 6,
          decay: 28,
          sustain: 60,
          release: 34,
          fAttack: 4,
          fDecay: 28,
          fSustain: 30,
          fRelease: 30,
          lfoRate: 1.5,
          lfoDepth: 8,
          lfoWave: 0,
          lfoTarget: 0,
          lfoEnabled: true,
          shimmer: 28,
          cloud: 22,
          delay: 18,
          reverb: 45,
          drive: 8,
          feedback: 25,
          chorus: 20,
          crush: 0,
          tilt: 0,
          glide: 0,
          masterTune: 0,
          gain: 82,
          fxEnabled: true,
        };

    const fireNote = (step: number) => {
      const midi = notes[step];
      const vel = step === 4 ? 0.66 : 0.56;
      const dur = step === 4 ? lastSec + 0.25 : holdSec + 0.12;
      this.triggerStarfishNote(900 + step, midi, vel, jp, dur);
    };

    fireNote(0);
    for (let s = 1; s < 5; s++) {
      const tid = window.setTimeout(() => fireNote(s), Math.round(stepMs * s));
      this.starfishJingleTimers.push(tid);
    }
  }

  public stopAllStarfishNotes() {
    this.stopStarfishBootJingle();
    this.starfishVoices.forEach((v) => v.stop(0.04));
    this.starfishVoices.clear();
  }

  public triggerStarfishDrum(kind: 'kick' | 'clap' | 'hat' | 'perc', kitIdx: number, level = 1) {
    const ctx = this.ensureContext();
    if (!ctx || !this.compressor || !this.masterGain) return;
    const lvl = Math.max(0, Math.min(1, level));
    if (lvl <= 0.001) return;
    const masterVolNorm = Math.max(0, Math.min(1, this.currentParams.masterVolume / 100));
    if (masterVolNorm <= 0.001) return;
    this.masterGain.gain.setTargetAtTime(masterVolNorm * 0.85, ctx.currentTime, 0.01);

    const kits = [
      // 0: TECHNO 909 — punchy mid-click kick, snappy clap, crisp hat
      { kHi: 175, kLo: 48, kDec: 0.24, kClick: 0.35, kDrv: 25, kWave: 'sine' as OscillatorType, cFreq: 1650, cQ: 1.5, cDec: 0.14, cBody: 0, cBurst: true, hFreq: 8600, hDec: 0.065, pHi: 480, pLo: 210, pDec: 0.09, pWave: 'triangle' as OscillatorType },
      // 1: HOUSE 808 — deep round booming 808, classic clap, soft hat
      { kHi: 105, kLo: 36, kDec: 0.48, kClick: 0.06, kDrv: 8, kWave: 'sine' as OscillatorType, cFreq: 1320, cQ: 1.1, cDec: 0.18, cBody: 0, cBurst: true, hFreq: 7200, hDec: 0.085, pHi: 320, pLo: 140, pDec: 0.12, pWave: 'sine' as OscillatorType },
      // 2: TRANCE PRO — sharp driving click kick, wide bright snare-clap, airy hat
      { kHi: 225, kLo: 52, kDec: 0.19, kClick: 0.55, kDrv: 32, kWave: 'sine' as OscillatorType, cFreq: 2450, cQ: 1.0, cDec: 0.16, cBody: 195, cBurst: true, hFreq: 10400, hDec: 0.075, pHi: 680, pLo: 300, pDec: 0.08, pWave: 'triangle' as OscillatorType },
      // 3: DNB BREAK — tight high acoustic-ish kick, crisp body snare, fast hat
      { kHi: 195, kLo: 60, kDec: 0.13, kClick: 0.45, kDrv: 20, kWave: 'triangle' as OscillatorType, cFreq: 2850, cQ: 0.9, cDec: 0.13, cBody: 235, cBurst: false, hFreq: 9800, hDec: 0.04, pHi: 540, pLo: 240, pDec: 0.06, pWave: 'square' as OscillatorType },
      // 4: ELECTRO — zappy laser kick, robotic resonant clap, sharp tick hat
      { kHi: 320, kLo: 44, kDec: 0.27, kClick: 0.28, kDrv: 18, kWave: 'triangle' as OscillatorType, cFreq: 1950, cQ: 3.4, cDec: 0.11, cBody: 160, cBurst: true, hFreq: 11200, hDec: 0.035, pHi: 920, pLo: 180, pDec: 0.11, pWave: 'sawtooth' as OscillatorType },
      // 5: HARDSTYLE — heavily distorted crunchy reverse-tail kick, big gated clap
      { kHi: 210, kLo: 42, kDec: 0.38, kClick: 0.65, kDrv: 92, kWave: 'sawtooth' as OscillatorType, cFreq: 1550, cQ: 1.3, cDec: 0.22, cBody: 150, cBurst: true, hFreq: 7800, hDec: 0.07, pHi: 610, pLo: 160, pDec: 0.11, pWave: 'sawtooth' as OscillatorType },
      // 6: MINIMAL — tiny woody micro kick, dry rim-tick, micro hat
      { kHi: 118, kLo: 47, kDec: 0.11, kClick: 0.12, kDrv: 0, kWave: 'sine' as OscillatorType, cFreq: 3200, cQ: 2.8, cDec: 0.05, cBody: 0, cBurst: false, hFreq: 12200, hDec: 0.024, pHi: 760, pLo: 510, pDec: 0.035, pWave: 'sine' as OscillatorType },
      // 7: GARAGE — warm bouncy 2-step kick, snappy swung rim/snare, crisp hat
      { kHi: 158, kLo: 53, kDec: 0.17, kClick: 0.25, kDrv: 12, kWave: 'sine' as OscillatorType, cFreq: 2180, cQ: 1.6, cDec: 0.10, cBody: 260, cBurst: false, hFreq: 8900, hDec: 0.05, pHi: 590, pLo: 360, pDec: 0.065, pWave: 'triangle' as OscillatorType },
      // 8: TRAP SUB — massive sliding 808 sub, sharp crisp trap snare, sizzling hat
      { kHi: 138, kLo: 28, kDec: 0.66, kClick: 0.22, kDrv: 28, kWave: 'sine' as OscillatorType, cFreq: 2650, cQ: 1.2, cDec: 0.12, cBody: 185, cBurst: true, hFreq: 10000, hDec: 0.042, pHi: 410, pLo: 260, pDec: 0.07, pWave: 'triangle' as OscillatorType },
      // 9: BREAKBEAT — chunky vintage kick, thick low-mid acoustic snare, dusty hat
      { kHi: 145, kLo: 50, kDec: 0.20, kClick: 0.30, kDrv: 36, kWave: 'triangle' as OscillatorType, cFreq: 1180, cQ: 0.85, cDec: 0.19, cBody: 210, cBurst: false, hFreq: 6200, hDec: 0.075, pHi: 380, pLo: 190, pDec: 0.10, pWave: 'triangle' as OscillatorType },
      // 10: SYNTHWAVE — retro gated Linndrum kick, booming gated snare, chunky hat
      { kHi: 162, kLo: 44, kDec: 0.26, kClick: 0.38, kDrv: 22, kWave: 'sine' as OscillatorType, cFreq: 1480, cQ: 0.9, cDec: 0.29, cBody: 168, cBurst: true, hFreq: 6900, hDec: 0.08, pHi: 440, pLo: 145, pDec: 0.14, pWave: 'square' as OscillatorType },
      // 11: LO-FI KIT — muffled dusty vinyl kick, warm dark clap, sizzly low hat
      { kHi: 112, kLo: 40, kDec: 0.23, kClick: 0.08, kDrv: 44, kWave: 'triangle' as OscillatorType, cFreq: 920, cQ: 1.2, cDec: 0.15, cBody: 140, cBurst: false, hFreq: 4600, hDec: 0.085, pHi: 290, pLo: 150, pDec: 0.095, pWave: 'sine' as OscillatorType },
    ];
    const k = kits[Math.abs(Math.round(kitIdx)) % kits.length];
    const now = ctx.currentTime;

    const connectDrumOut = (node: AudioNode, driveAmt: number) => {
      if (driveAmt > 10) {
        const ws = ctx.createWaveShaper();
        ws.curve = this.makeStarfishDriveCurve(driveAmt);
        node.connect(ws);
        ws.connect(this.compressor!);
      } else {
        node.connect(this.compressor!);
      }
    };

    if (kind === 'kick') {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = k.kWave;
      osc.frequency.setValueAtTime(k.kHi, now);
      osc.frequency.exponentialRampToValueAtTime(k.kLo, now + Math.min(0.18, k.kDec * 0.65));
      g.gain.setValueAtTime(0.48 * lvl, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + k.kDec);
      osc.connect(g);
      connectDrumOut(g, k.kDrv);
      osc.start(now);
      osc.stop(now + k.kDec + 0.03);

      // Distinct transient beater click per kit
      if (k.kClick > 0.1 && this.noiseBuffer) {
        const clk = ctx.createBufferSource();
        clk.buffer = this.noiseBuffer;
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.setValueAtTime(2200 + k.kClick * 2600, now);
        bp.Q.value = 1.8;
        const cg = ctx.createGain();
        cg.gain.setValueAtTime(0.22 * k.kClick * lvl, now);
        cg.gain.exponentialRampToValueAtTime(0.001, now + 0.018);
        clk.connect(bp);
        bp.connect(cg);
        connectDrumOut(cg, k.kDrv * 0.5);
        clk.start(now);
        clk.stop(now + 0.025);
      }
    } else if (kind === 'clap') {
      // Multi-burst clap transient vs single tight snare shot
      const bursts = k.cBurst ? [0, 0.011, 0.022] : [0];
      bursts.forEach((offset, i) => {
        const src = ctx.createBufferSource();
        src.buffer = this.noiseBuffer;
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.setValueAtTime(k.cFreq, now + offset);
        bp.Q.value = k.cQ;
        const g = ctx.createGain();
        const peak = (i === bursts.length - 1 ? 0.28 : 0.18) * lvl;
        const dur = i === bursts.length - 1 ? k.cDec : 0.025;
        g.gain.setValueAtTime(peak, now + offset);
        g.gain.exponentialRampToValueAtTime(0.001, now + offset + dur);
        src.connect(bp);
        bp.connect(g);
        connectDrumOut(g, k.kDrv * 0.45);
        src.start(now + offset);
        src.stop(now + offset + dur + 0.02);
      });

      // Snare tonal body for snare-forward kits (Trance, DnB, Electro, Garage, Trap, Breakbeat, Synthwave)
      if (k.cBody > 0) {
        const body = ctx.createOscillator();
        body.type = 'triangle';
        body.frequency.setValueAtTime(k.cBody * 1.4, now);
        body.frequency.exponentialRampToValueAtTime(k.cBody, now + 0.06);
        const bg = ctx.createGain();
        bg.gain.setValueAtTime(0.24 * lvl, now);
        bg.gain.exponentialRampToValueAtTime(0.001, now + Math.min(0.16, k.cDec));
        body.connect(bg);
        connectDrumOut(bg, k.kDrv * 0.35);
        body.start(now);
        body.stop(now + Math.min(0.18, k.cDec + 0.02));
      }
    } else if (kind === 'hat') {
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.setValueAtTime(k.hFreq, now);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.16 * lvl, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + k.hDec);
      src.connect(hp);
      hp.connect(g);
      connectDrumOut(g, k.kDrv * 0.25);
      src.start(now);
      src.stop(now + k.hDec + 0.02);
    } else {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = k.pWave;
      osc.frequency.setValueAtTime(k.pHi, now);
      osc.frequency.exponentialRampToValueAtTime(k.pLo, now + k.pDec * 0.85);
      g.gain.setValueAtTime(0.20 * lvl, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + k.pDec);
      osc.connect(g);
      connectDrumOut(g, k.kDrv * 0.3);
      osc.start(now);
      osc.stop(now + k.pDec + 0.02);
    }
  }
}

export const maschineEngine = new MaschineAudioEngine();
