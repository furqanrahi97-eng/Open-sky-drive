import { useState } from 'react';
import { Laptop, Mic, MicOff, Send, Smartphone } from 'lucide-react';
import type { ChatMessage, PairedDevice, TaskRecord } from '../../shared/types.ts';
import { HolographicOrb, deriveOrbState } from './HolographicOrb.tsx';

export function AndroidCompanionView({
  initialPairCode,
  devices,
  messages,
  tasks,
  listening,
  speaking,
  onStartVoice,
  onStopVoice,
  onSendPrompt,
  onExitMobileMode,
}: {
  initialPairCode?: string;
  devices: PairedDevice[];
  messages: ChatMessage[];
  tasks: TaskRecord[];
  listening: boolean;
  speaking: boolean;
  onStartVoice: () => void;
  onStopVoice: () => void;
  onSendPrompt: (prompt: string, sourceDevice: 'android') => Promise<void>;
  onExitMobileMode: () => void;
}) {
  const [input, setInput] = useState('');
  const [pairCode, setPairCode] = useState(initialPairCode || '');
  const [deviceToken, setDeviceToken] = useState('');
  const [pairMessage, setPairMessage] = useState('');

  const activeTask = tasks[0];
  const orbState = deriveOrbState({
    listening,
    speaking,
    activeTaskState: activeTask?.state,
  });

  const handlePair = async () => {
    if (!pairCode.trim()) return;
    const res = await fetch('/api/pairing/complete', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        code: pairCode.trim(),
        deviceName: 'Android 16 Companion',
        platform: 'android',
        connectionMode: 'local_wifi',
      }),
    });
    const data = await res.json();
    if (res.ok) {
      setDeviceToken(data.token);
      setPairMessage(`Paired as ${data.device.name}`);
    } else {
      setPairMessage(data.error || 'Pairing failed');
    }
  };

  const handleSend = async () => {
    if (!input.trim()) return;
    const text = input.trim();
    setInput('');
    await onSendPrompt(text, 'android');
  };

  return (
    <div className="min-h-screen bg-[#050811] text-slate-100 flex flex-col max-w-6xl mx-auto px-4 pb-24">
      <div className="h-14 flex items-center justify-between border-b border-slate-800/80">
        <div className="flex items-center gap-2">
          <Smartphone className="w-4 h-4 text-sky-400" />
          <span className="font-display font-semibold text-sm">FURQUAN Android Companion</span>
        </div>
        <button
          onClick={onExitMobileMode}
          className="min-h-[44px] px-3 text-xs font-medium text-sky-400 hover:text-sky-300 whitespace-nowrap"
        >
          Desktop View
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 py-6 flex-1">
        <div className="lg:col-span-5 flex flex-col items-center justify-center border border-slate-800/80 bg-[#0B1120] rounded-2xl p-6 space-y-4">
          <HolographicOrb state={orbState} compact />

          <div className="w-full flex items-center justify-between text-xs border-t border-slate-800/80 pt-4">
            <span className="flex items-center gap-2 text-slate-300">
              <Laptop className="w-4 h-4 text-sky-400" />
              Paired Desktops
            </span>
            <span className="font-mono tabular-nums text-sky-400">
              {devices.filter((d) => d.status !== 'revoked').length}
            </span>
          </div>

          {!deviceToken && (
            <div className="w-full space-y-2 pt-2">
              <div className="flex gap-2">
                <input
                  value={pairCode}
                  onChange={(e) => setPairCode(e.target.value)}
                  placeholder="Enter QR pairing code"
                  className="flex-1 min-h-[44px] px-3 text-xs rounded-xl bg-[#050811] border border-slate-800 text-slate-100 font-mono"
                />
                <button
                  onClick={handlePair}
                  className="min-h-[44px] px-4 text-xs font-medium rounded-xl bg-sky-500 text-slate-950 whitespace-nowrap"
                >
                  Pair
                </button>
              </div>
              {pairMessage && <p className="text-xs text-sky-300">{pairMessage}</p>}
            </div>
          )}

          <div className="w-full space-y-2 pt-2">
            <button
              onClick={() =>
                onSendPrompt('Open my laptop browser and research AI tools', 'android')
              }
              className="w-full min-h-[44px] px-3 text-left text-xs rounded-xl border border-slate-800 bg-[#050811] text-slate-200"
            >
              Run on Laptop: Research AI tools
            </button>
            <button
              onClick={() => onSendPrompt('Show me what my laptop is doing', 'android')}
              className="w-full min-h-[44px] px-3 text-left text-xs rounded-xl border border-slate-800 bg-[#050811] text-slate-200"
            >
              Request Authorized Screen Preview
            </button>
          </div>
        </div>

        <div className="lg:col-span-7 border border-slate-800/80 bg-[#0B1120] rounded-2xl p-5 flex flex-col justify-between space-y-4">
          <div className="space-y-3 max-h-96 overflow-y-auto">
            {messages.slice(-8).map((m) => (
              <div
                key={m.id}
                className={`p-3 rounded-xl text-xs leading-relaxed ${
                  m.role === 'user'
                    ? 'bg-sky-500/15 border border-sky-500/30 text-slate-100 ml-6'
                    : 'bg-[#050811] border border-slate-800 text-slate-200 mr-6'
                }`}
              >
                <div className="text-[11px] text-slate-400 mb-1">
                  {m.role} · {m.sourceDevice}
                </div>
                {m.content}
              </div>
            ))}
          </div>

          <div className="flex items-center gap-2 pt-2 border-t border-slate-800/80">
            <button
              onClick={listening ? onStopVoice : onStartVoice}
              className={`min-h-[48px] min-w-[48px] rounded-xl flex items-center justify-center transition-colors ${
                listening
                  ? 'bg-red-500 text-white'
                  : 'bg-[#050811] border border-slate-700 text-sky-400'
              }`}
              aria-label={listening ? 'Stop voice input' : 'Start voice input'}
            >
              {listening ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
            </button>
            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleSend()}
              placeholder="Speak or type a command..."
              className="flex-1 min-h-[48px] px-4 text-sm rounded-xl bg-[#050811] border border-slate-800 text-slate-100 focus:outline-none focus:border-sky-500"
            />
            <button
              onClick={handleSend}
              className="min-h-[48px] min-w-[48px] rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 flex items-center justify-center"
              aria-label="Send command"
            >
              <Send className="w-5 h-5" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
