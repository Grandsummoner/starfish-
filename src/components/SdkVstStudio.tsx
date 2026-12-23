import React, { useState } from 'react';
import { Check, Copy, Download, Play } from 'lucide-react';
import {
  DspParams,
  DspPluginConfig,
  MaschineInvention,
} from '../types/maschine';
import {
  generateCMakeLists,
  generateSdkBuildScript,
  generateVst3Cpp,
} from '../utils/codeGenerators';

interface SdkVstStudioProps {
  invention: MaschineInvention;
  onUpdatePluginConfig: (patch: Partial<DspPluginConfig>) => void;
  onUpdateDspParam: (key: keyof DspParams, value: number) => void;
  onAuditionChord: () => void;
}

export const SdkVstStudio: React.FC<SdkVstStudioProps> = ({
  invention,
  onUpdatePluginConfig,
  onUpdateDspParam,
  onAuditionChord,
}) => {
  const [codeTab, setCodeTab] = useState<'cpp' | 'cmake' | 'script'>('cpp');
  const [copied, setCopied] = useState(false);

  const cppCode = generateVst3Cpp(invention);
  const cmakeCode = generateCMakeLists(invention);
  const scriptCode = generateSdkBuildScript(invention);

  const activeCode =
    codeTab === 'cpp'
      ? cppCode
      : codeTab === 'cmake'
      ? cmakeCode
      : scriptCode;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(activeCode);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      // Ignore clipboard failure
    }
  };

  const handleDownload = () => {
    const filename =
      codeTab === 'cpp'
        ? 'PluginProcessor.cpp'
        : codeTab === 'cmake'
        ? 'CMakeLists.txt'
        : 'build-maschine-sdk.sh';
    const blob = new Blob([activeCode], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const { dspPlugin, dspParams } = invention;

  return (
    <div className="space-y-6">
      {/* Signal Chain Topology & Live DSP Configurator */}
      <div className="bg-[#15181E] border border-white/10 rounded-xl p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
          <div>
            <h2 className="text-base font-semibold text-white">
              Maschine+ SDK Linux x86-64 VST3 Builder
            </h2>
            <p className="text-xs text-[#8E98A8] mt-0.5">
              Design your DSP signal path, audition it live in Web Audio, and export compilable C++17 & CMake for NativeOS.
            </p>
          </div>

          <button
            type="button"
            onClick={onAuditionChord}
            className="flex items-center gap-2 px-4 py-2 rounded-md bg-[#FF5A1F] hover:bg-[#E84D14] text-xs font-semibold text-white transition-colors cursor-pointer whitespace-nowrap"
          >
            <Play className="w-3.5 h-3.5 fill-current" />
            <span>Audition DSP Patch</span>
          </button>
        </div>

        {/* Plugin Identity */}
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 pb-5 border-b border-white/10">
          <label className="block">
            <span className="text-xs text-[#94A3B8]">Plugin Name</span>
            <input
              type="text"
              value={dspPlugin.pluginName}
              onChange={(e) =>
                onUpdatePluginConfig({ pluginName: e.target.value })
              }
              className="mt-1 w-full px-3 py-2 rounded bg-[#0E1014] border border-white/10 text-xs font-mono text-white focus:outline-none focus:border-[#FF5A1F]"
            />
          </label>

          <label className="block">
            <span className="text-xs text-[#94A3B8]">4-Char Plugin ID</span>
            <input
              type="text"
              maxLength={4}
              value={dspPlugin.pluginId}
              onChange={(e) =>
                onUpdatePluginConfig({ pluginId: e.target.value })
              }
              className="mt-1 w-full px-3 py-2 rounded bg-[#0E1014] border border-white/10 text-xs font-mono text-white focus:outline-none focus:border-[#FF5A1F]"
            />
          </label>

          <label className="block">
            <span className="text-xs text-[#94A3B8]">Manufacturer</span>
            <input
              type="text"
              value={dspPlugin.manufacturer}
              onChange={(e) =>
                onUpdatePluginConfig({ manufacturer: e.target.value })
              }
              className="mt-1 w-full px-3 py-2 rounded bg-[#0E1014] border border-white/10 text-xs font-mono text-white focus:outline-none focus:border-[#FF5A1F]"
            />
          </label>

          <label className="block">
            <span className="text-xs text-[#94A3B8]">VST3 Category</span>
            <select
              value={dspPlugin.pluginType}
              onChange={(e) =>
                onUpdatePluginConfig({
                  pluginType: e.target.value as 'instrument' | 'effect',
                })
              }
              className="mt-1 w-full px-3 py-2 rounded bg-[#0E1014] border border-white/10 text-xs text-white focus:outline-none focus:border-[#FF5A1F]"
            >
              <option value="instrument">Synth / Instrument</option>
              <option value="effect">Audio Effect</option>
            </select>
          </label>
        </div>

        {/* 4-Stage Signal Chain Cards */}
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4 pt-5">
          {/* Stage 1: Oscillator & FM */}
          <div className="bg-[#101318] border border-white/8 rounded-lg p-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[#FF5A1F]">
                01. Oscillator + FM
              </span>
              <span className="text-[11px] font-mono text-[#64748B]">
                2-Op Carrier
              </span>
            </div>

            <div className="grid grid-cols-2 gap-1.5">
              {(['sawtooth', 'square', 'triangle', 'sine'] as const).map(
                (wave) => (
                  <button
                    key={wave}
                    type="button"
                    onClick={() =>
                      onUpdatePluginConfig({ oscWaveform: wave })
                    }
                    className={`py-1.5 px-2 rounded text-xs font-mono capitalize transition-colors cursor-pointer ${
                      dspPlugin.oscWaveform === wave
                        ? 'bg-[#FF5A1F] text-white'
                        : 'bg-[#171B23] text-[#94A3B8] hover:text-white'
                    }`}
                  >
                    {wave}
                  </button>
                )
              )}
            </div>

            <label className="block pt-1">
              <div className="flex justify-between text-xs text-[#94A3B8]">
                <span>FM Mod Index</span>
                <span className="font-mono tabular-nums text-white">
                  {Math.round(dspParams.fmIndex)} Hz
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={360}
                value={dspParams.fmIndex}
                onChange={(e) =>
                  onUpdateDspParam('fmIndex', Number(e.target.value))
                }
                className="w-full mt-1.5 accent-[#FF5A1F] cursor-pointer"
              />
            </label>

            <label className="block">
              <div className="flex justify-between text-xs text-[#94A3B8]">
                <span>Detune Spread</span>
                <span className="font-mono tabular-nums text-white">
                  {Math.round(dspParams.oscDetune)} ct
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={50}
                value={dspParams.oscDetune}
                onChange={(e) =>
                  onUpdateDspParam('oscDetune', Number(e.target.value))
                }
                className="w-full mt-1.5 accent-[#FF5A1F] cursor-pointer"
              />
            </label>
          </div>

          {/* Stage 2: State Variable Filter */}
          <div className="bg-[#101318] border border-white/8 rounded-lg p-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[#38BDF8]">
                02. TPT Filter
              </span>
              <span className="text-[11px] font-mono text-[#64748B]">
                Zero-Delay FB
              </span>
            </div>

            <div className="grid grid-cols-3 gap-1.5">
              {(['lowpass', 'bandpass', 'highpass'] as const).map((ft) => (
                <button
                  key={ft}
                  type="button"
                  onClick={() => onUpdatePluginConfig({ filterType: ft })}
                  className={`py-1.5 px-2 rounded text-xs font-mono uppercase transition-colors cursor-pointer ${
                    dspPlugin.filterType === ft
                      ? 'bg-[#0EA5E9] text-white'
                      : 'bg-[#171B23] text-[#94A3B8] hover:text-white'
                  }`}
                >
                  {ft === 'lowpass' ? 'LP' : ft === 'bandpass' ? 'BP' : 'HP'}
                </button>
              ))}
            </div>

            <label className="block pt-1">
              <div className="flex justify-between text-xs text-[#94A3B8]">
                <span>Cutoff Freq</span>
                <span className="font-mono tabular-nums text-white">
                  {Math.round(dspParams.cutoff)} Hz
                </span>
              </div>
              <input
                type="range"
                min={120}
                max={12000}
                value={dspParams.cutoff}
                onChange={(e) =>
                  onUpdateDspParam('cutoff', Number(e.target.value))
                }
                className="w-full mt-1.5 accent-[#0EA5E9] cursor-pointer"
              />
            </label>

            <label className="block">
              <div className="flex justify-between text-xs text-[#94A3B8]">
                <span>Resonance Q</span>
                <span className="font-mono tabular-nums text-white">
                  {dspParams.resonance.toFixed(1)}
                </span>
              </div>
              <input
                type="range"
                min={0.7}
                max={16}
                step={0.1}
                value={dspParams.resonance}
                onChange={(e) =>
                  onUpdateDspParam('resonance', Number(e.target.value))
                }
                className="w-full mt-1.5 accent-[#0EA5E9] cursor-pointer"
              />
            </label>
          </div>

          {/* Stage 3: Nonlinear Saturator */}
          <div className="bg-[#101318] border border-white/8 rounded-lg p-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[#F59E0B]">
                03. Waveshaper
              </span>
              <span className="text-[11px] font-mono text-[#64748B]">
                Nonlinear
              </span>
            </div>

            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  { id: 'tanh', label: 'Tanh' },
                  { id: 'hardclip', label: 'Clip' },
                  { id: 'wavefold', label: 'Fold' },
                ] as const
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() =>
                    onUpdatePluginConfig({ saturatorMode: m.id })
                  }
                  className={`py-1.5 px-2 rounded text-xs font-mono transition-colors cursor-pointer ${
                    dspPlugin.saturatorMode === m.id
                      ? 'bg-[#D97706] text-white'
                      : 'bg-[#171B23] text-[#94A3B8] hover:text-white'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>

            <label className="block pt-1">
              <div className="flex justify-between text-xs text-[#94A3B8]">
                <span>Drive Amount</span>
                <span className="font-mono tabular-nums text-white">
                  {Math.round(dspParams.drive)}%
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                value={dspParams.drive}
                onChange={(e) =>
                  onUpdateDspParam('drive', Number(e.target.value))
                }
                className="w-full mt-1.5 accent-[#D97706] cursor-pointer"
              />
            </label>

            <label className="block">
              <div className="flex justify-between text-xs text-[#94A3B8]">
                <span>LFO Target</span>
                <span className="font-mono text-white">
                  {dspPlugin.lfoTarget}
                </span>
              </div>
              <select
                value={dspPlugin.lfoTarget}
                onChange={(e) =>
                  onUpdatePluginConfig({
                    lfoTarget: e.target.value as 'cutoff' | 'fmIndex' | 'pitch',
                  })
                }
                className="mt-1.5 w-full px-2.5 py-1.5 rounded bg-[#0E1014] border border-white/10 text-xs text-white focus:outline-none focus:border-[#D97706]"
              >
                <option value="cutoff">Filter Cutoff</option>
                <option value="fmIndex">FM Index</option>
                <option value="pitch">Osc Pitch</option>
              </select>
            </label>
          </div>

          {/* Stage 4: Spur Stereo Tape Delay */}
          <div className="bg-[#101318] border border-white/8 rounded-lg p-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[#10B981]">
                04. Spur Delay
              </span>
              <label className="flex items-center gap-1.5 text-[11px] text-[#CBD5E1] cursor-pointer">
                <input
                  type="checkbox"
                  checked={dspPlugin.pingPongDelay}
                  onChange={(e) =>
                    onUpdatePluginConfig({ pingPongDelay: e.target.checked })
                  }
                  className="accent-[#10B981] cursor-pointer"
                />
                <span>Ping-Pong</span>
              </label>
            </div>

            <label className="block">
              <div className="flex justify-between text-xs text-[#94A3B8]">
                <span>Delay Time</span>
                <span className="font-mono tabular-nums text-white">
                  {Math.round(dspParams.delayTime)} ms
                </span>
              </div>
              <input
                type="range"
                min={60}
                max={720}
                value={dspParams.delayTime}
                onChange={(e) =>
                  onUpdateDspParam('delayTime', Number(e.target.value))
                }
                className="w-full mt-1.5 accent-[#10B981] cursor-pointer"
              />
            </label>

            <label className="block">
              <div className="flex justify-between text-xs text-[#94A3B8]">
                <span>Feedback</span>
                <span className="font-mono tabular-nums text-white">
                  {Math.round(dspParams.delayFeedback)}%
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={82}
                value={dspParams.delayFeedback}
                onChange={(e) =>
                  onUpdateDspParam('delayFeedback', Number(e.target.value))
                }
                className="w-full mt-1.5 accent-[#10B981] cursor-pointer"
              />
            </label>

            <label className="block">
              <div className="flex justify-between text-xs text-[#94A3B8]">
                <span>Space Reverb</span>
                <span className="font-mono tabular-nums text-white">
                  {Math.round(dspParams.reverbMix)}%
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                value={dspParams.reverbMix}
                onChange={(e) =>
                  onUpdateDspParam('reverbMix', Number(e.target.value))
                }
                className="w-full mt-1.5 accent-[#10B981] cursor-pointer"
              />
            </label>
          </div>
        </div>
      </div>

      {/* Generated SDK Source Code Viewer */}
      <div className="bg-[#15181E] border border-white/10 rounded-xl overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-b border-white/10 bg-[#101318]">
          <div className="flex items-center gap-1 p-1 bg-[#171B23] rounded-md border border-white/8">
            <button
              type="button"
              onClick={() => setCodeTab('cpp')}
              className={`px-3 py-1 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                codeTab === 'cpp'
                  ? 'bg-[#262C37] text-white'
                  : 'text-[#8E98A8] hover:text-white'
              }`}
            >
              PluginProcessor.cpp
            </button>
            <button
              type="button"
              onClick={() => setCodeTab('cmake')}
              className={`px-3 py-1 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                codeTab === 'cmake'
                  ? 'bg-[#262C37] text-white'
                  : 'text-[#8E98A8] hover:text-white'
              }`}
            >
              CMakeLists.txt
            </button>
            <button
              type="button"
              onClick={() => setCodeTab('script')}
              className={`px-3 py-1 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                codeTab === 'script'
                  ? 'bg-[#262C37] text-white'
                  : 'text-[#8E98A8] hover:text-white'
              }`}
            >
              build-maschine-sdk.sh
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleCopy}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded bg-[#1B2029] hover:bg-[#252C38] border border-white/10 text-xs font-medium text-[#E2E8F0] transition-colors cursor-pointer whitespace-nowrap"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-[#16A34A]" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copied ? 'Copied' : 'Copy Code'}</span>
            </button>
            <button
              type="button"
              onClick={handleDownload}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded bg-[#FF5A1F] hover:bg-[#E84D14] text-xs font-semibold text-white transition-colors cursor-pointer whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Download</span>
            </button>
          </div>
        </div>

        <pre className="p-4 text-xs font-mono text-[#CBD5E1] overflow-x-auto max-h-[380px] leading-relaxed bg-[#0B0D11]">
          <code>{activeCode}</code>
        </pre>
      </div>
    </div>
  );
};
