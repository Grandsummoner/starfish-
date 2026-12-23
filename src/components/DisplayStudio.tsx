import React, { useState } from 'react';
import { Check, Copy, Download } from 'lucide-react';
import {
  DualDisplayConfig,
  EncoderConfig,
  MaschineInvention,
  PadConfig,
  ScreenMode,
  VoiceType,
} from '../types/maschine';
import { NI_LED_PALETTE } from '../data/presets';
import {
  generateControlMapJson,
  generateDisplayPythonScript,
  generateLuaControllerScript,
} from '../utils/codeGenerators';
import { DualDisplay } from './DualDisplay';

interface DisplayStudioProps {
  invention: MaschineInvention;
  isPlaying: boolean;
  currentStep: number;
  selectedPadId: number;
  onSelectPad: (padId: number) => void;
  onUpdateDisplayConfig: (patch: Partial<DualDisplayConfig>) => void;
  onUpdatePad: (padId: number, patch: Partial<PadConfig>) => void;
  onUpdateEncoder: (encId: number, patch: Partial<EncoderConfig>) => void;
  onTriggerPad: (padId: number) => void;
}

const ACCENT_SWATCHES = [
  { name: 'Maschine Orange', hex: '#FF5A1F' },
  { name: 'Spur Cyan', hex: '#0EA5E9' },
  { name: 'Acid Lime', hex: '#84CC16' },
  { name: 'Amber Gold', hex: '#F59E0B' },
  { name: 'Violet Synth', hex: '#A855F7' },
  { name: 'Studio Crimson', hex: '#EF4444' },
];

const VOICE_OPTIONS: VoiceType[] = [
  'kick',
  'subkick',
  'snare',
  'clap',
  'chat',
  'ohat',
  'perc',
  'rim',
  'fmbass',
  'zacken',
  'chord',
  'arp',
  'drone',
  'zap',
  'siren',
  'noise',
];

export const DisplayStudio: React.FC<DisplayStudioProps> = ({
  invention,
  isPlaying,
  currentStep,
  selectedPadId,
  onSelectPad,
  onUpdateDisplayConfig,
  onUpdatePad,
  onUpdateEncoder,
  onTriggerPad,
}) => {
  const [previewMode, setPreviewMode] = useState<ScreenMode>('control');
  const [codeTab, setCodeTab] = useState<'lua' | 'python' | 'json'>('lua');
  const [copied, setCopied] = useState(false);

  const selectedPad = invention.pads[selectedPadId] || invention.pads[0];
  const luaCode = generateLuaControllerScript(invention);
  const pythonCode = generateDisplayPythonScript(invention);
  const jsonCode = generateControlMapJson(invention);
  const activeCode =
    codeTab === 'lua' ? luaCode : codeTab === 'python' ? pythonCode : jsonCode;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(activeCode);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      // Clipboard fallback ignored
    }
  };

  const handleDownload = () => {
    const filename =
      codeTab === 'lua'
        ? `${invention.dspPlugin.pluginName.toLowerCase()}_page.lua`
        : codeTab === 'python'
        ? `${invention.dspPlugin.pluginName.toLowerCase()}_display.py`
        : `${invention.dspPlugin.pluginName.toLowerCase()}_control_map.json`;
    const blob = new Blob([activeCode], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      {/* Live Dual 480x272 Screen Preview */}
      <div className="bg-[#15181E] border border-white/10 rounded-xl p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div>
            <h2 className="text-base font-semibold text-white">
              Dual 480×272 Hardware Framebuffer Designer
            </h2>
            <p className="text-xs text-[#8E98A8] mt-0.5">
              Customize ni_mh1071_display screens, accent theme, pad LEDs, and rotary encoder mappings.
            </p>
          </div>

          <div className="flex items-center gap-1 p-1 bg-[#101318] rounded-md border border-white/10">
            {(
              [
                { id: 'control', label: 'Plug-in' },
                { id: 'ideas', label: 'Ideas' },
                { id: 'sampling', label: 'Sampling' },
                { id: 'mixer', label: 'Mixer' },
              ] as const
            ).map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setPreviewMode(m.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                  previewMode === m.id
                    ? 'bg-[#262C37] text-white'
                    : 'text-[#8E98A8] hover:text-white'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>
        </div>

        <DualDisplay
          invention={invention}
          screenMode={previewMode}
          isPlaying={isPlaying}
          currentStep={currentStep}
          selectedPadId={selectedPadId}
          lastMcpBanner={null}
          onSelectScreenMode={setPreviewMode}
        />
      </div>

      {/* Controls Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left: Screen Layout & Theme */}
        <div className="lg:col-span-5 bg-[#15181E] border border-white/10 rounded-xl p-5 space-y-5">
          <h3 className="text-sm font-semibold text-white">
            Screen Theme & Overlay Fields
          </h3>

          <div>
            <div className="text-xs text-[#94A3B8] mb-2">Accent Color</div>
            <div className="flex flex-wrap gap-2">
              {ACCENT_SWATCHES.map((swatch) => {
                const active =
                  invention.displayConfig.accentColor.toLowerCase() ===
                  swatch.hex.toLowerCase();
                return (
                  <button
                    key={swatch.hex}
                    type="button"
                    onClick={() =>
                      onUpdateDisplayConfig({ accentColor: swatch.hex })
                    }
                    className={`flex items-center gap-2 px-2.5 py-1.5 rounded border text-xs transition-colors cursor-pointer whitespace-nowrap ${
                      active
                        ? 'bg-[#222732] border-white/40 text-white'
                        : 'bg-[#101318] border-white/8 text-[#94A3B8] hover:text-white'
                    }`}
                  >
                    <span
                      className="w-3 h-3 rounded-xs shrink-0"
                      style={{ backgroundColor: swatch.hex }}
                    />
                    <span>{swatch.name}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block">
              <span className="text-xs text-[#94A3B8]">Display A Header</span>
              <input
                type="text"
                value={invention.displayConfig.leftHeader}
                onChange={(e) =>
                  onUpdateDisplayConfig({ leftHeader: e.target.value })
                }
                className="mt-1 w-full px-3 py-2 rounded bg-[#0E1014] border border-white/10 text-xs font-mono text-white focus:outline-none focus:border-[#FF5A1F]"
              />
            </label>
            <label className="block">
              <span className="text-xs text-[#94A3B8]">Display B Header</span>
              <input
                type="text"
                value={invention.displayConfig.rightHeader}
                onChange={(e) =>
                  onUpdateDisplayConfig({ rightHeader: e.target.value })
                }
                className="mt-1 w-full px-3 py-2 rounded bg-[#0E1014] border border-white/10 text-xs font-mono text-white focus:outline-none focus:border-[#FF5A1F]"
              />
            </label>
          </div>

          <label className="block">
            <span className="text-xs text-[#94A3B8]">Bottom Banner Text</span>
            <input
              type="text"
              value={invention.displayConfig.customBannerText}
              onChange={(e) =>
                onUpdateDisplayConfig({ customBannerText: e.target.value })
              }
              className="mt-1 w-full px-3 py-2 rounded bg-[#0E1014] border border-white/10 text-xs font-mono text-white focus:outline-none focus:border-[#FF5A1F]"
            />
          </label>

          <div className="grid grid-cols-2 gap-2.5 pt-1">
            {(
              [
                { key: 'showOscilloscope', label: 'Oscilloscope Trace' },
                { key: 'showSpectrumBars', label: 'FFT Spectrum Bars' },
                { key: 'showTelemetryBar', label: 'Bottom Banner' },
                { key: 'showStepOverview', label: 'Step Matrix Sync' },
              ] as const
            ).map((item) => (
              <label
                key={item.key}
                className="flex items-center gap-2.5 px-3 py-2 rounded bg-[#101318] border border-white/8 text-xs text-[#CBD5E1] cursor-pointer"
              >
                <input
                  type="checkbox"
                  checked={invention.displayConfig[item.key]}
                  onChange={(e) =>
                    onUpdateDisplayConfig({ [item.key]: e.target.checked })
                  }
                  className="accent-[#FF5A1F] cursor-pointer"
                />
                <span>{item.label}</span>
              </label>
            ))}
          </div>
        </div>

        {/* Right: Pad LED & Voice Editor + Encoder Labels */}
        <div className="lg:col-span-7 bg-[#15181E] border border-white/10 rounded-xl p-5 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-white">
              Pad LED & Voice Map
            </h3>
            <span className="text-xs text-[#8E98A8] font-mono">
              Click any pad to audition & edit
            </span>
          </div>

          <div className="grid grid-cols-8 gap-1.5">
            {invention.pads.map((pad) => {
              const selected = pad.id === selectedPadId;
              return (
                <button
                  key={pad.id}
                  type="button"
                  onClick={() => {
                    onSelectPad(pad.id);
                    onTriggerPad(pad.id);
                  }}
                  className={`py-2 px-1 rounded border text-center transition-colors cursor-pointer ${
                    selected
                      ? 'border-white bg-[#232934] text-white'
                      : 'border-white/10 bg-[#101318] text-[#94A3B8] hover:text-white'
                  }`}
                >
                  <div
                    className="w-4 h-1.5 mx-auto rounded-xs mb-1"
                    style={{ backgroundColor: pad.color }}
                  />
                  <div className="text-[11px] font-mono tabular-nums">
                    P{pad.id + 1}
                  </div>
                </button>
              );
            })}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 pt-1 border-t border-white/8">
            <label className="block">
              <span className="text-xs text-[#94A3B8]">
                Pad {selectedPad.id + 1} Label
              </span>
              <input
                type="text"
                value={selectedPad.label}
                onChange={(e) =>
                  onUpdatePad(selectedPad.id, { label: e.target.value })
                }
                className="mt-1 w-full px-2.5 py-1.5 rounded bg-[#0E1014] border border-white/10 text-xs text-white focus:outline-none focus:border-[#FF5A1F]"
              />
            </label>

            <label className="block">
              <span className="text-xs text-[#94A3B8]">Synth Voice</span>
              <select
                value={selectedPad.voice}
                onChange={(e) =>
                  onUpdatePad(selectedPad.id, {
                    voice: e.target.value as VoiceType,
                  })
                }
                className="mt-1 w-full px-2.5 py-1.5 rounded bg-[#0E1014] border border-white/10 text-xs text-white focus:outline-none focus:border-[#FF5A1F]"
              >
                {VOICE_OPTIONS.map((v) => (
                  <option key={v} value={v}>
                    {v}
                  </option>
                ))}
              </select>
            </label>

            <label className="block">
              <span className="text-xs text-[#94A3B8]">MIDI Note</span>
              <input
                type="number"
                min={24}
                max={96}
                value={selectedPad.midiNote}
                onChange={(e) =>
                  onUpdatePad(selectedPad.id, {
                    midiNote: Number(e.target.value),
                  })
                }
                className="mt-1 w-full px-2.5 py-1.5 rounded bg-[#0E1014] border border-white/10 text-xs font-mono text-white tabular-nums focus:outline-none focus:border-[#FF5A1F]"
              />
            </label>

            <div className="block sm:col-span-4 pt-1">
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <span className="text-xs text-[#94A3B8]">
                  Pad LED Color (NI 3.7.3 Palette)
                </span>
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    aria-label="Custom Pad LED Color"
                    value={selectedPad.color}
                    onChange={(e) =>
                      onUpdatePad(selectedPad.id, { color: e.target.value })
                    }
                    className="w-6 h-6 rounded bg-transparent border border-white/10 cursor-pointer"
                  />
                  <span className="text-xs font-mono text-[#CBD5E1] tabular-nums">
                    {selectedPad.color.toUpperCase()}
                  </span>
                </div>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {NI_LED_PALETTE.map((swatch) => {
                  const isCurrent =
                    selectedPad.color.toUpperCase() === swatch.hex;
                  return (
                    <button
                      key={swatch.index}
                      type="button"
                      title={`${swatch.index}: ${swatch.name} (${swatch.hex})`}
                      aria-label={`Set pad color ${swatch.name}`}
                      onClick={() =>
                        onUpdatePad(selectedPad.id, { color: swatch.hex })
                      }
                      className={`w-5 h-5 rounded-xs border transition-transform cursor-pointer ${
                        isCurrent
                          ? 'border-white scale-110 ring-1 ring-white/70'
                          : 'border-white/20 hover:scale-105'
                      }`}
                      style={{ backgroundColor: swatch.hex }}
                    />
                  );
                })}
              </div>
            </div>
          </div>

          {/* 8 Encoder Labels & MIDI CCs */}
          <div className="pt-3 border-t border-white/8">
            <div className="text-xs font-medium text-[#94A3B8] mb-2">
              8 Rotary Encoder Labels & MIDI CC Bindings
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {invention.encoders.map((enc) => (
                <div
                  key={enc.id}
                  className="bg-[#101318] border border-white/8 rounded p-2 space-y-1.5"
                >
                  <div className="flex items-center justify-between text-[10px] font-mono text-[#64748B]">
                    <span>ENC {enc.id + 1}</span>
                    <span>CC {enc.midiCc}</span>
                  </div>
                  <input
                    type="text"
                    value={enc.label}
                    onChange={(e) =>
                      onUpdateEncoder(enc.id, { label: e.target.value })
                    }
                    className="w-full px-2 py-1 rounded bg-[#0B0D11] border border-white/10 text-xs text-white focus:outline-none focus:border-[#FF5A1F]"
                  />
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Generated Display & Control Script */}
      <div className="bg-[#15181E] border border-white/10 rounded-xl overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-b border-white/10 bg-[#101318]">
          <div className="flex items-center gap-1 p-1 bg-[#171B23] rounded-md border border-white/8">
            <button
              type="button"
              onClick={() => setCodeTab('lua')}
              className={`px-3 py-1 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                codeTab === 'lua'
                  ? 'bg-[#262C37] text-white'
                  : 'text-[#8E98A8] hover:text-white'
              }`}
            >
              controller_page.lua
            </button>
            <button
              type="button"
              onClick={() => setCodeTab('python')}
              className={`px-3 py-1 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                codeTab === 'python'
                  ? 'bg-[#262C37] text-white'
                  : 'text-[#8E98A8] hover:text-white'
              }`}
            >
              display_overlay.py
            </button>
            <button
              type="button"
              onClick={() => setCodeTab('json')}
              className={`px-3 py-1 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                codeTab === 'json'
                  ? 'bg-[#262C37] text-white'
                  : 'text-[#8E98A8] hover:text-white'
              }`}
            >
              control_map.json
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

        <pre className="p-4 text-xs font-mono text-[#CBD5E1] overflow-x-auto max-h-[340px] leading-relaxed bg-[#0B0D11]">
          <code>{activeCode}</code>
        </pre>
      </div>
    </div>
  );
};
