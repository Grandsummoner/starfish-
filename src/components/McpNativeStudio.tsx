import React, { useState } from 'react';
import { Check, Play, Send, Trash2 } from 'lucide-react';
import {
  DspParams,
  LabChecklistItem,
  MaschineInvention,
  McpLogEntry,
} from '../types/maschine';

interface McpNativeStudioProps {
  invention: MaschineInvention;
  checklist: LabChecklistItem[];
  onToggleChecklist: (id: string) => void;
  onExecuteLocalMcp: (payload: Record<string, unknown>) => {
    ok: boolean;
    response: Record<string, unknown>;
  };
  onUpdateDspParam?: (key: keyof DspParams, value: number) => void;
}

interface McpTemplate {
  id: string;
  label: string;
  description: string;
  payload: Record<string, unknown>;
}

const MCP_TEMPLATES: McpTemplate[] = [
  {
    id: 'tools-list',
    label: 'tools/list',
    description: 'Discover official Maschine+ 2.4.0 MCP tools on port 3019.',
    payload: {
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/list',
      params: {},
    },
  },
  {
    id: 'get-project',
    label: 'get_project',
    description: 'Inspect current project name, tempo, groups, and transport state.',
    payload: {
      jsonrpc: '2.0',
      id: 2,
      method: 'tools/call',
      params: {
        name: 'get_project',
        arguments: {},
      },
    },
  },
  {
    id: 'set-tempo',
    label: 'set_tempo',
    description: 'Set project BPM and optional swing percentage.',
    payload: {
      jsonrpc: '2.0',
      id: 3,
      method: 'tools/call',
      params: {
        name: 'set_tempo',
        arguments: { bpm: 128, swing: 16 },
      },
    },
  },
  {
    id: 'set-parameters',
    label: 'set_parameters',
    description: 'Modulate focused plug-in parameters (Cutoff, Resonance, FM, Feedback).',
    payload: {
      jsonrpc: '2.0',
      id: 4,
      method: 'tools/call',
      params: {
        name: 'set_parameters',
        arguments: { cutoff: 1450, resonance: 8.5, delayFeedback: 58 },
      },
    },
  },
  {
    id: 'add-notes',
    label: 'add_notes',
    description: 'Write notes or a Bjorklund Euclidean rhythm to a sound slot.',
    payload: {
      jsonrpc: '2.0',
      id: 5,
      method: 'tools/call',
      params: {
        name: 'add_notes',
        arguments: { padIndex: 0, pulses: 5, steps: 16, rotation: 2 },
      },
    },
  },
  {
    id: 'screenshot',
    label: 'get_hardware_screenshot',
    description: 'Capture 960x272 Display A+B snapshot & push Lab status banner.',
    payload: {
      jsonrpc: '2.0',
      id: 6,
      method: 'tools/call',
      params: {
        name: 'get_hardware_screenshot',
        arguments: { banner: 'MCP REMOTE SESSION · PORT 3019 ACTIVE' },
      },
    },
  },
  {
    id: 'reload-scripts',
    label: 'reload_hardware_scripts',
    description: 'Hot-reload Lua controller scripts & stylesheets from SD Custom folder.',
    payload: {
      jsonrpc: '2.0',
      id: 7,
      method: 'tools/call',
      params: {
        name: 'reload_hardware_scripts',
        arguments: {},
      },
    },
  },
  {
    id: 'get-performance',
    label: 'get_performance',
    description: 'Read audio engine CPU load and buffer overloads (ni-mcp-proxy :3019 -> :3009).',
    payload: {
      jsonrpc: '2.0',
      id: 8,
      method: 'tools/call',
      params: {
        name: 'get_performance',
        arguments: {},
      },
    },
  },
];

export const McpNativeStudio: React.FC<McpNativeStudioProps> = ({
  invention,
  checklist,
  onToggleChecklist,
  onExecuteLocalMcp,
}) => {
  const [endpointUrl, setEndpointUrl] = useState(
    'http://maschine-plus.local:3019/mcp'
  );
  const [selectedTpl, setSelectedTpl] = useState<string>('tools-list');
  const [payloadText, setPayloadText] = useState<string>(
    JSON.stringify(MCP_TEMPLATES[0].payload, null, 2)
  );
  const [logs, setLogs] = useState<McpLogEntry[]>([]);
  const [isSending, setIsSending] = useState(false);

  const handleSelectTemplate = (tpl: McpTemplate) => {
    setSelectedTpl(tpl.id);
    setPayloadText(JSON.stringify(tpl.payload, null, 2));
  };

  const appendLog = (entry: McpLogEntry) => {
    setLogs((prev) => [entry, ...prev].slice(0, 12));
  };

  const handleRunLocal = () => {
    const timestamp = new Date().toLocaleTimeString();
    try {
      const parsed = JSON.parse(payloadText) as Record<string, unknown>;
      const result = onExecuteLocalMcp(parsed);
      appendLog({
        id: `${Date.now()}-${Math.random()}`,
        timestamp,
        method: String(parsed.method || 'unknown'),
        target: 'local-twin',
        status: result.ok ? 'ok' : 'error',
        requestJson: payloadText,
        responseJson: JSON.stringify(result.response, null, 2),
      });
    } catch (err) {
      appendLog({
        id: `${Date.now()}`,
        timestamp,
        method: 'parse_error',
        target: 'local-twin',
        status: 'error',
        requestJson: payloadText,
        responseJson: JSON.stringify(
          { error: err instanceof Error ? err.message : 'Invalid JSON payload' },
          null,
          2
        ),
      });
    }
  };

  const handleSendHardware = async () => {
    const timestamp = new Date().toLocaleTimeString();
    setIsSending(true);
    try {
      const parsed = JSON.parse(payloadText) as Record<string, unknown>;
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 4500);

      const res = await fetch(endpointUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json, text/event-stream',
        },
        body: JSON.stringify(parsed),
        signal: controller.signal,
      });
      clearTimeout(timeoutId);
      const text = await res.text();
      appendLog({
        id: `${Date.now()}`,
        timestamp,
        method: String(parsed.method || 'unknown'),
        target: 'hardware-http',
        status: res.ok ? 'ok' : 'error',
        requestJson: payloadText,
        responseJson: text || `HTTP ${res.status}`,
      });
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Network request failed';
      appendLog({
        id: `${Date.now()}`,
        timestamp,
        method: 'http_post',
        target: 'hardware-http',
        status: 'error',
        requestJson: payloadText,
        responseJson: JSON.stringify(
          {
            error: msg,
            hint: '1) ni-mcp-proxy (:3019) forwards to maschine-headless (127.0.0.1:3009). Switch Settings -> System -> Advanced -> MCP Server ON (starts OFF, which causes Errno 104 reset). 2) Remote HTTPS tabs block local HTTP requests—use "Execute on Local Twin" here, or run `claude mcp add --transport http maschine-plus http://maschine-plus.local:3019/mcp` locally.',
          },
          null,
          2
        ),
      });
    } finally {
      setIsSending(false);
    }
  };

  const completedCount = checklist.filter((c) => c.completed).length;

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left: MCP JSON-RPC Runner */}
        <div className="lg:col-span-7 bg-[#15181E] border border-white/10 rounded-xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-white">
                Model Context Protocol (MCP) Bridge & Runner
              </h2>
              <p className="text-xs text-[#8E98A8] mt-0.5">
                Compose JSON-RPC 2.0 payloads for Maschine+ port 3019 or test directly against the live browser twin.
              </p>
            </div>
          </div>

          {/* Endpoint URL */}
          <label className="block">
            <span className="text-xs text-[#94A3B8]">
              Hardware MCP Transport Endpoint
            </span>
            <input
              type="text"
              value={endpointUrl}
              onChange={(e) => setEndpointUrl(e.target.value)}
              className="mt-1 w-full px-3 py-2 rounded bg-[#0E1014] border border-white/10 text-xs font-mono text-white focus:outline-none focus:border-[#FF5A1F]"
            />
          </label>

          {/* Template Selector */}
          <div>
            <div className="text-xs text-[#94A3B8] mb-2">
              JSON-RPC Command Presets
            </div>
            <div className="flex flex-wrap gap-1.5">
              {MCP_TEMPLATES.map((tpl) => (
                <button
                  key={tpl.id}
                  type="button"
                  onClick={() => handleSelectTemplate(tpl)}
                  className={`px-2.5 py-1.5 rounded text-xs font-mono transition-colors cursor-pointer whitespace-nowrap ${
                    selectedTpl === tpl.id
                      ? 'bg-[#FF5A1F] text-white'
                      : 'bg-[#101318] border border-white/10 text-[#CBD5E1] hover:text-white'
                  }`}
                >
                  {tpl.label}
                </button>
              ))}
            </div>
          </div>

          {/* Payload Editor */}
          <div>
            <div className="flex items-center justify-between text-xs text-[#94A3B8] mb-1.5">
              <span>JSON-RPC 2.0 Payload</span>
              <span className="font-mono text-[#64748B]">
                Active: {invention.name}
              </span>
            </div>
            <textarea
              rows={9}
              value={payloadText}
              onChange={(e) => setPayloadText(e.target.value)}
              spellCheck={false}
              className="w-full p-3 rounded bg-[#0B0D11] border border-white/10 text-xs font-mono text-[#E2E8F0] focus:outline-none focus:border-[#FF5A1F] leading-relaxed"
            />
          </div>

          {/* Execute Actions */}
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={handleRunLocal}
              className="flex items-center gap-2 px-4 py-2 rounded-md bg-[#FF5A1F] hover:bg-[#E84D14] text-xs font-semibold text-white transition-colors cursor-pointer whitespace-nowrap"
            >
              <Play className="w-3.5 h-3.5 fill-current" />
              <span>Execute on Local Twin</span>
            </button>

            <button
              type="button"
              onClick={handleSendHardware}
              disabled={isSending}
              className="flex items-center gap-2 px-4 py-2 rounded-md bg-[#1D222B] hover:bg-[#262D38] border border-white/10 text-xs font-medium text-white transition-colors cursor-pointer whitespace-nowrap disabled:opacity-50"
            >
              <Send className="w-3.5 h-3.5" />
              <span>{isSending ? 'Sending...' : 'Send to Hardware MCP'}</span>
            </button>
          </div>
        </div>

        {/* Right: NativeOS Lab Deployment Checklist */}
        <div className="lg:col-span-5 bg-[#15181E] border border-white/10 rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-sm font-semibold text-white">
                NativeOS & Reflasher Checklist
              </h3>
              <p className="text-xs text-[#8E98A8] mt-0.5">
                Track physical device setup for SSH, SD card plugins, and recovery.
              </p>
            </div>
            <span className="text-xs font-mono font-semibold text-[#FF5A1F] tabular-nums whitespace-nowrap">
              {completedCount}/{checklist.length} Ready
            </span>
          </div>

          <div className="space-y-2.5">
            {checklist.map((item) => (
              <div
                key={item.id}
                className={`p-3 rounded-lg border transition-colors ${
                  item.completed
                    ? 'bg-[#111915] border-[#16A34A]/40'
                    : 'bg-[#101318] border-white/8'
                }`}
              >
                <button
                  type="button"
                  onClick={() => onToggleChecklist(item.id)}
                  className="w-full flex items-start gap-2.5 text-left cursor-pointer"
                >
                  <span
                    className={`mt-0.5 w-4 h-4 rounded flex items-center justify-center border shrink-0 ${
                      item.completed
                        ? 'bg-[#16A34A] border-[#16A34A] text-white'
                        : 'border-white/25 bg-[#0B0D11]'
                    }`}
                  >
                    {item.completed && <Check className="w-3 h-3" />}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div
                      className={`text-xs font-medium ${
                        item.completed
                          ? 'text-[#CBD5E1] line-through'
                          : 'text-white'
                      }`}
                    >
                      {item.title}
                    </div>
                    <p className="text-[11px] text-[#8E98A8] mt-1 leading-relaxed">
                      {item.note}
                    </p>
                    <pre className="mt-2 px-2.5 py-1.5 rounded bg-[#090B0E] border border-white/5 text-[11px] font-mono text-[#CBD5E1] overflow-x-auto">
                      <code>{item.command}</code>
                    </pre>
                  </div>
                </button>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Response Console */}
      <div className="bg-[#15181E] border border-white/10 rounded-xl overflow-hidden">
        <div className="flex items-center justify-between px-4 py-3 border-b border-white/10 bg-[#101318]">
          <span className="text-xs font-semibold text-white">
            MCP Execution Log ({logs.length})
          </span>
          {logs.length > 0 && (
            <button
              type="button"
              onClick={() => setLogs([])}
              className="flex items-center gap-1 text-xs text-[#8E98A8] hover:text-white transition-colors cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Clear</span>
            </button>
          )}
        </div>

        {logs.length === 0 ? (
          <div className="p-6 text-center text-xs text-[#64748B]">
            Run any MCP JSON-RPC command above to inspect live twin execution or hardware responses.
          </div>
        ) : (
          <div className="divide-y divide-white/8 max-h-[300px] overflow-y-auto">
            {logs.map((entry) => (
              <div key={entry.id} className="p-4 space-y-2 bg-[#0B0D11]">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono">
                  <div className="flex items-center gap-2">
                    <span
                      className={
                        entry.status === 'ok'
                          ? 'text-[#16A34A] font-semibold'
                          : 'text-[#DC2626] font-semibold'
                      }
                    >
                      {entry.status === 'ok' ? 'OK' : 'ERR'}
                    </span>
                    <span className="text-white">{entry.method}</span>
                    <span className="text-[#64748B]">·</span>
                    <span className="text-[#94A3B8]">{entry.target}</span>
                  </div>
                  <span className="text-[#64748B] tabular-nums">
                    {entry.timestamp}
                  </span>
                </div>
                <pre className="text-[11px] font-mono text-[#CBD5E1] overflow-x-auto leading-relaxed">
                  <code>{entry.responseJson}</code>
                </pre>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
