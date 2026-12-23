import React, { useState } from 'react';
import { Check, Copy, Download, Eye, FileArchive, X } from 'lucide-react';
import { MaschineInvention } from '../types/maschine';
import {
  generateCMakeLists,
  generateControlMapJson,
  generateDisplayPythonScript,
  generateLuaControllerScript,
  generateSdkBuildScript,
  generateVst3Cpp,
} from '../utils/codeGenerators';

interface ExportModalProps {
  invention: MaschineInvention;
  onClose: () => void;
}

export const ExportModal: React.FC<ExportModalProps> = ({
  invention,
  onClose,
}) => {
  const slug = invention.dspPlugin.pluginName.toLowerCase();
  const [previewName, setPreviewName] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const downloadFile = (filename: string, content: string, mime: string) => {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const downloadStaticZip = () => {
    const a = document.createElement('a');
    a.href = '/maschine-starfish-build.zip';
    a.download = 'maschine-starfish-build.zip';
    a.click();
  };

  const artifacts: Array<{
    name: string;
    desc: string;
    mime?: string;
    content?: () => string;
    action: () => void;
    isZip?: boolean;
  }> = [
    {
      name: 'maschine-starfish-build.zip',
      desc: 'Full build-ready repo bundle (29 files + .github/workflows/build.yml, ~288 KB)',
      isZip: true,
      action: downloadStaticZip,
    },
    {
      name: `${slug}_invention.json`,
      desc: 'Complete Maschine+ Lab Studio patch, 16-step pattern, DSP & pad colors',
      mime: 'application/json',
      content: () => JSON.stringify(invention, null, 2),
      action: () =>
        downloadFile(
          `${slug}_invention.json`,
          JSON.stringify(invention, null, 2),
          'application/json'
        ),
    },
    {
      name: 'PluginProcessor.cpp',
      desc: 'JUCE C++17 Linux VST3 DSP processor matching current signal chain',
      mime: 'text/plain',
      content: () => generateVst3Cpp(invention),
      action: () =>
        downloadFile(
          'PluginProcessor.cpp',
          generateVst3Cpp(invention),
          'text/plain'
        ),
    },
    {
      name: 'CMakeLists.txt',
      desc: 'NativeOS Intel Atom E3940 (-march=goldmont) VST3 CMake configuration',
      mime: 'text/plain',
      content: () => generateCMakeLists(invention),
      action: () =>
        downloadFile(
          'CMakeLists.txt',
          generateCMakeLists(invention),
          'text/plain'
        ),
    },
    {
      name: 'build-maschine-sdk.sh',
      desc: 'Drops VST3 to Native Instruments/VST/ on SD card & runs ni-system-tools-cli vst scan',
      mime: 'text/x-shellscript',
      content: () => generateSdkBuildScript(invention),
      action: () =>
        downloadFile(
          'build-maschine-sdk.sh',
          generateSdkBuildScript(invention),
          'text/x-shellscript'
        ),
    },
    {
      name: `${slug}_page.lua`,
      desc: 'NativeOS Lua controller page script for hardware knobs, displays, and pad LEDs',
      mime: 'text/plain',
      content: () => generateLuaControllerScript(invention),
      action: () =>
        downloadFile(
          `${slug}_page.lua`,
          generateLuaControllerScript(invention),
          'text/plain'
        ),
    },
    {
      name: `${slug}_display.py`,
      desc: 'Dual 480x272 framebuffer overlay script for ni_mh1071_display',
      mime: 'text/x-python',
      content: () => generateDisplayPythonScript(invention),
      action: () =>
        downloadFile(
          `${slug}_display.py`,
          generateDisplayPythonScript(invention),
          'text/x-python'
        ),
    },
    {
      name: `${slug}_control_map.json`,
      desc: 'Hardware pad RGB palette, MIDI notes, and 8 encoder CC mappings',
      mime: 'application/json',
      content: () => generateControlMapJson(invention),
      action: () =>
        downloadFile(
          `${slug}_control_map.json`,
          generateControlMapJson(invention),
          'application/json'
        ),
    },
  ];

  const activePreview = previewName
    ? artifacts.find((a) => a.name === previewName && a.content)
    : undefined;
  const previewText = activePreview?.content ? activePreview.content() : '';

  const handleCopy = async () => {
    if (!previewText) return;
    try {
      await navigator.clipboard.writeText(previewText);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      // Clipboard blocked in restricted iframe
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Export Maschine+ Lab Bundle"
    >
      <div className="w-full max-w-2xl max-h-[90vh] flex flex-col bg-[#15181E] border border-white/15 rounded-xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-white/10 bg-[#101318] shrink-0">
          <div>
            <h2 className="text-base font-semibold text-white">
              Export Maschine+ Lab Artifacts
            </h2>
            <p className="text-xs text-[#8E98A8] mt-0.5">
              Download the build-ready zip bundle or inspect generated files for {invention.name}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded hover:bg-white/10 text-[#94A3B8] hover:text-white transition-colors cursor-pointer"
            aria-label="Close export modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto divide-y divide-white/8">
          {artifacts.map((art) => {
            const isPreviewing = previewName === art.name;
            return (
              <div key={art.name} className="py-3 first:pt-0 last:pb-0">
                <div className="flex items-center justify-between gap-4">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 text-xs font-mono font-semibold text-white truncate">
                      {art.isZip && (
                        <FileArchive className="w-3.5 h-3.5 text-[#22D3EE] shrink-0" />
                      )}
                      <span className="truncate">{art.name}</span>
                    </div>
                    <div className="text-xs text-[#8E98A8] mt-0.5">{art.desc}</div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {art.content && (
                      <button
                        type="button"
                        onClick={() =>
                          setPreviewName(isPreviewing ? null : art.name)
                        }
                        className={`flex items-center gap-1 px-2.5 py-1.5 rounded border text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                          isPreviewing
                            ? 'bg-[#083344] border-[#22D3EE]/60 text-[#ECFEFF]'
                            : 'bg-[#1A1F28] hover:bg-[#252B36] border-white/10 text-[#CBD5E1]'
                        }`}
                      >
                        <Eye className="w-3.5 h-3.5" />
                        <span>{isPreviewing ? 'Hide' : 'Code'}</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={art.action}
                      className={`flex items-center gap-1.5 px-3 py-1.5 rounded border text-xs font-medium text-white transition-colors cursor-pointer whitespace-nowrap ${
                        art.isZip
                          ? 'bg-[#0E7490] hover:bg-[#0891B2] border-[#22D3EE]/50'
                          : 'bg-[#1E232D] hover:bg-[#FF5A1F] border-white/10'
                      }`}
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>{art.isZip ? 'Download ZIP' : 'Download'}</span>
                    </button>
                  </div>
                </div>
                {isPreviewing && previewText && (
                  <div className="mt-2.5 rounded border border-white/10 bg-[#0B0D11] overflow-hidden">
                    <div className="flex items-center justify-between px-3 py-1.5 border-b border-white/10 bg-[#101318]">
                      <span className="text-[11px] font-mono text-[#94A3B8]">
                        {art.name}
                      </span>
                      <button
                        type="button"
                        onClick={handleCopy}
                        className="flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium bg-white/5 hover:bg-white/15 text-[#E2E8F0] cursor-pointer"
                      >
                        {copied ? (
                          <Check className="w-3 h-3 text-[#4ADE80]" />
                        ) : (
                          <Copy className="w-3 h-3" />
                        )}
                        <span>{copied ? 'Copied' : 'Copy'}</span>
                      </button>
                    </div>
                    <pre className="p-3 text-[11px] font-mono text-[#CBD5E1] overflow-x-auto max-h-56 leading-relaxed">
                      {previewText}
                    </pre>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
