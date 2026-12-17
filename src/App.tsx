import { useCallback, useEffect, useRef, useState } from 'react';
import {
  FolderOpen,
  Laptop,
  Mic,
  MicOff,
  Monitor,
  OctagonAlert,
  Send,
  Smartphone,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type {
  AgentDefinition,
  AuditLogEntry,
  ChatMessage,
  MemoryItem,
  ModelProviderStatus,
  PairedDevice,
  TaskRecord,
  UserPreferences,
} from '../shared/types.ts';
import { HolographicOrb, deriveOrbState } from './components/HolographicOrb.tsx';
import { TaskPanel } from './components/TaskPanel.tsx';
import { WorkspaceHub } from './components/WorkspaceHub.tsx';
import { DevicesPanel } from './components/DevicesPanel.tsx';
import { AgentsPanel } from './components/AgentsPanel.tsx';
import { MemoryPanel } from './components/MemoryPanel.tsx';
import { AndroidCompanionView } from './components/AndroidCompanionView.tsx';
import { useVoiceAssistant, type VoiceLanguage } from './hooks/useVoiceAssistant.ts';

type MainTab = 'home' | 'workspace' | 'devices' | 'agents' | 'memory';

const DEFAULT_PREFS: UserPreferences = {
  memoryEnabled: true,
  offlineMode: false,
  preferredProvider: 'auto',
  preferredOllamaModel: 'qwen2.5:3b',
  voiceLanguage: 'en-IN',
  voiceEnabled: true,
  wakeWordEnabled: false,
};

const DEFAULT_PROVIDER_STATUS: ModelProviderStatus = {
  activeProvider: 'offline_unavailable',
  offlineMode: false,
  ollama: {
    reachable: false,
    baseUrl: 'http://127.0.0.1:11434',
    models: [],
    selectedModel: 'qwen2.5:3b',
    ramBudgetNote: '8 GB RAM CPU profile: prefer single 2B-3B Q4_K_M model.',
  },
  gemini: {
    configured: false,
    model: 'gemini-4-hydrogen',
  },
  notice: 'Loading model provider status...',
};

export default function App() {
  const initialParams =
    typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
  const [mobileMode, setMobileMode] = useState(initialParams?.get('mode') === 'mobile');
  const [initialPairCode, setInitialPairCode] = useState(initialParams?.get('pairCode') || '');

  const [activeTab, setActiveTab] = useState<MainTab>('home');
  const [preferences, setPreferences] = useState<UserPreferences>(DEFAULT_PREFS);
  const [providerStatus, setProviderStatus] = useState<ModelProviderStatus>(DEFAULT_PROVIDER_STATUS);
  const [agents, setAgents] = useState<AgentDefinition[]>([]);
  const [tasks, setTasks] = useState<TaskRecord[]>([]);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [devices, setDevices] = useState<PairedDevice[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [memory, setMemory] = useState<MemoryItem[]>([]);

  const [chatInput, setChatInput] = useState('');
  const [sending, setSending] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [screenPreviewStream, setScreenPreviewStream] = useState<MediaStream | null>(null);
  const previewVideoRef = useRef<HTMLVideoElement | null>(null);
  const chatEndRef = useRef<HTMLDivElement | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => {
      setToast((curr) => (curr === msg ? null : curr));
    }, 4000);
  }, []);

  const loadState = useCallback(async () => {
    try {
      const res = await fetch('/api/state');
      if (!res.ok) return;
      const data = await res.json();
      setPreferences(data.preferences || DEFAULT_PREFS);
      setProviderStatus(data.providerStatus || DEFAULT_PROVIDER_STATUS);
      setAgents(data.agents || []);
      setTasks(data.tasks || []);
      setMessages(data.messages || []);
      setDevices(data.devices || []);
      setAuditLogs(data.auditLogs || []);
      setMemory(data.memory || []);
    } catch {
      // backend offline or restarting
    }
  }, []);

  useEffect(() => {
    loadState();
  }, [loadState]);

  // WebSocket live synchronization with automatic reconnection
  useEffect(() => {
    let ws: WebSocket | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let closedByEffect = false;

    const connect = () => {
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      ws = new WebSocket(`${proto}//${window.location.host}/ws`);
      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data) as { type: string; payload: unknown };
          if (msg.type === 'task_update') {
            const updated = msg.payload as TaskRecord;
            setTasks((prev) => {
              const idx = prev.findIndex((t) => t.id === updated.id);
              if (idx === -1) return [updated, ...prev];
              const copy = [...prev];
              copy[idx] = updated;
              return copy;
            });
          } else if (msg.type === 'chat_message') {
            const chatMsg = msg.payload as ChatMessage;
            setMessages((prev) =>
              prev.some((m) => m.id === chatMsg.id) ? prev : [...prev, chatMsg]
            );
          } else if (msg.type === 'device_update') {
            setDevices(msg.payload as PairedDevice[]);
          } else if (msg.type === 'preferences_update') {
            const p = msg.payload as {
              preferences: UserPreferences;
              providerStatus: ModelProviderStatus;
            };
            setPreferences(p.preferences);
            setProviderStatus(p.providerStatus);
          } else if (msg.type === 'emergency_stop') {
            showToast('Emergency Stop halted all active tasks.');
            loadState();
          }
        } catch {
          // ignore invalid frame
        }
      };
      ws.onclose = () => {
        if (!closedByEffect) {
          reconnectTimer = setTimeout(connect, 2500);
        }
      };
    };

    connect();
    return () => {
      closedByEffect = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      ws?.close();
    };
  }, [loadState, showToast]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length]);

  useEffect(() => {
    if (previewVideoRef.current) {
      previewVideoRef.current.srcObject = screenPreviewStream;
    }
  }, [screenPreviewStream]);

  const sendPrompt = useCallback(
    async (promptText: string, sourceDevice: 'windows' | 'android' | 'web' = 'web') => {
      const trimmed = promptText.trim();
      if (!trimmed) return;
      setSending(true);
      try {
        const res = await fetch('/api/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            prompt: trimmed,
            sessionId: 'default',
            sourceDevice,
            language:
              preferences.voiceLanguage === 'hi-IN'
                ? 'hi'
                : preferences.voiceLanguage === 'hinglish'
                ? 'hinglish'
                : 'en',
          }),
        });
        const data = await res.json();
        if (res.ok) {
          loadState();
          return data.assistantMessage?.content as string | undefined;
        } else {
          showToast(data.error || 'Command failed');
        }
      } finally {
        setSending(false);
      }
      return undefined;
    },
    [preferences.voiceLanguage, loadState, showToast]
  );

  const voice = useVoiceAssistant({
    language: preferences.voiceLanguage,
    voiceEnabled: preferences.voiceEnabled,
    onTranscript: async (spoken) => {
      const reply = await sendPrompt(spoken, mobileMode ? 'android' : 'web');
      if (reply) voice.speak(reply);
    },
  });

  const handleChatSubmit = async () => {
    if (!chatInput.trim() || sending) return;
    const text = chatInput;
    setChatInput('');
    const reply = await sendPrompt(text, 'web');
    if (reply && preferences.voiceEnabled) {
      voice.speak(reply);
    }
  };

  const handleTaskAction = async (
    taskId: string,
    action: 'approve' | 'deny' | 'pause' | 'resume' | 'cancel' | 'retry'
  ) => {
    const res = await fetch(`/api/tasks/${encodeURIComponent(taskId)}/action`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action }),
    });
    if (res.ok) {
      loadState();
    }
  };

  const handleEmergencyStop = async () => {
    voice.stopSpeaking();
    voice.stopListening();
    if (screenPreviewStream) {
      screenPreviewStream.getTracks().forEach((t) => t.stop());
      setScreenPreviewStream(null);
    }
    const res = await fetch('/api/emergency-stop', { method: 'POST' });
    const data = await res.json();
    showToast(`Emergency Stop executed (${data.stoppedCount ?? 0} active tasks cancelled).`);
    loadState();
  };

  const handleUpdatePreferences = async (patch: Partial<UserPreferences>) => {
    const res = await fetch('/api/preferences', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
    const data = await res.json();
    if (res.ok) {
      setPreferences(data.preferences);
      setProviderStatus(data.providerStatus);
    }
  };

  const handleRefreshMemory = async (query = '') => {
    const res = await fetch(`/api/memory?q=${encodeURIComponent(query)}`);
    const data = await res.json();
    if (res.ok) setMemory(data.items || []);
  };

  const handleToggleScreenPreview = async () => {
    if (screenPreviewStream) {
      screenPreviewStream.getTracks().forEach((t) => t.stop());
      setScreenPreviewStream(null);
      showToast('Screen sharing stopped.');
      return;
    }
    if (!navigator.mediaDevices?.getDisplayMedia) {
      showToast('Screen capture API is unavailable in this browser context.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({ video: true });
      stream.getVideoTracks()[0].onended = () => setScreenPreviewStream(null);
      setScreenPreviewStream(stream);
      showToast('Authorized screen preview active.');
    } catch {
      showToast('Screen sharing permission cancelled.');
    }
  };

  if (mobileMode) {
    return (
      <AndroidCompanionView
        initialPairCode={initialPairCode}
        devices={devices}
        messages={messages}
        tasks={tasks}
        listening={voice.listening}
        speaking={voice.speaking}
        onStartVoice={voice.startListening}
        onStopVoice={voice.stopListening}
        onSendPrompt={async (p, src) => {
          await sendPrompt(p, src);
        }}
        onExitMobileMode={() => setMobileMode(false)}
      />
    );
  }

  const latestTask = tasks[0];
  const orbState = deriveOrbState({
    listening: voice.listening,
    speaking: voice.speaking,
    activeTaskState: latestTask?.state,
  });

  const navItems: Array<{ id: MainTab; label: string }> = [
    { id: 'home', label: 'Home' },
    { id: 'workspace', label: 'Workspace' },
    { id: 'devices', label: 'Devices' },
    { id: 'agents', label: 'Agents' },
    { id: 'memory', label: 'Memory' },
  ];

  return (
    <div className="min-h-screen bg-[#050811] text-slate-100 flex flex-col">
      {/* Top Bar Contract: exactly 3 zones separated by gap-8 */}
      <header className="border-b border-slate-800/80 bg-[#050811]/95 backdrop-blur-md sticky top-0 z-30">
        <div className="max-w-7xl mx-auto px-6 h-16 flex items-center justify-between gap-8">
          <a
            href="#home"
            onClick={(e) => {
              e.preventDefault();
              setActiveTab('home');
            }}
            className="font-display text-lg font-bold tracking-tight text-slate-100 whitespace-nowrap shrink-0"
          >
            FURQUAN AI
          </a>

          <nav className="flex items-center gap-6 overflow-x-auto">
            {navItems.map((item) => (
              <button
                key={item.id}
                onClick={() => setActiveTab(item.id)}
                className={`text-sm font-medium transition-colors whitespace-nowrap shrink-0 py-1 border-b-2 ${
                  activeTab === item.id
                    ? 'text-sky-400 border-sky-400'
                    : 'text-slate-400 border-transparent hover:text-slate-100'
                }`}
              >
                {item.label}
              </button>
            ))}
          </nav>

          <button
            onClick={handleEmergencyStop}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg bg-red-600 hover:bg-red-500 text-white transition-colors whitespace-nowrap shrink-0"
          >
            <OctagonAlert className="w-4 h-4" />
            Emergency Stop
          </button>
        </div>
      </header>

      <main className="flex-1 max-w-7xl w-full mx-auto px-6 py-6 space-y-6">
        {/* Workspace Toolbar below header */}
        <div className="flex flex-wrap items-center justify-between gap-4 border border-slate-800/80 bg-[#0B1120] rounded-xl px-5 py-3 text-xs">
          <div className="flex flex-wrap items-center gap-3 text-slate-300">
            <span>
              Provider:{' '}
              <span className="font-mono text-sky-400">{providerStatus.activeProvider}</span>
            </span>
            <span aria-hidden="true">·</span>
            <span>
              Paired Devices:{' '}
              <span className="font-mono tabular-nums text-slate-100">
                {devices.filter((d) => d.status !== 'revoked').length}
              </span>
            </span>
            <span aria-hidden="true">·</span>
            <span>
              Active Agents:{' '}
              <span className="font-mono tabular-nums text-slate-100">{agents.length}</span>
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <select
              aria-label="Voice Language"
              value={preferences.voiceLanguage}
              onChange={(e) =>
                handleUpdatePreferences({ voiceLanguage: e.target.value as VoiceLanguage })
              }
              className="px-2.5 py-1.5 rounded-lg bg-[#050811] border border-slate-800 text-slate-200"
            >
              <option value="en-IN">English (IN)</option>
              <option value="hi-IN">Hindi (hi-IN)</option>
              <option value="hinglish">Hinglish</option>
            </select>

            <button
              onClick={() =>
                handleUpdatePreferences({ offlineMode: !preferences.offlineMode })
              }
              className={`px-3 py-1.5 rounded-lg border transition-colors whitespace-nowrap ${
                preferences.offlineMode
                  ? 'border-amber-500/50 bg-amber-500/10 text-amber-300'
                  : 'border-slate-800 bg-[#050811] text-slate-300 hover:text-white'
              }`}
            >
              {preferences.offlineMode ? 'Offline Mode: On' : 'Offline Mode: Off'}
            </button>

            <button
              onClick={() => setMobileMode(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-800 bg-[#050811] text-sky-400 hover:border-sky-500/50 whitespace-nowrap"
            >
              <Smartphone className="w-3.5 h-3.5" />
              Android Companion
            </button>
          </div>
        </div>

        {toast && (
          <div className="px-4 py-3 rounded-xl border border-sky-500/40 bg-sky-950/30 text-xs text-sky-200">
            {toast}
          </div>
        )}

        {activeTab === 'home' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Left Column: Central Holographic Orb, Screen Preview & Quick Ecosystem Actions */}
            <div className="lg:col-span-5 space-y-6">
              <section className="border border-slate-800/80 bg-[#0B1120] rounded-xl p-6 flex flex-col items-center space-y-5">
                <HolographicOrb state={orbState} />

                <div className="w-full flex items-center justify-center gap-3 pt-2">
                  <button
                    onClick={voice.listening ? voice.stopListening : voice.startListening}
                    className={`inline-flex items-center gap-2 px-4 py-2.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap ${
                      voice.listening
                        ? 'bg-red-600 hover:bg-red-500 text-white'
                        : 'bg-sky-500 hover:bg-sky-400 text-slate-950'
                    }`}
                  >
                    {voice.listening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                    {voice.listening ? 'Stop Listening' : 'Voice Command'}
                  </button>

                  <button
                    onClick={() => {
                      if (voice.speaking) {
                        voice.stopSpeaking();
                      } else {
                        handleUpdatePreferences({ voiceEnabled: !preferences.voiceEnabled });
                      }
                    }}
                    className="inline-flex items-center gap-2 px-3.5 py-2.5 text-xs font-medium rounded-lg border border-slate-700 hover:bg-slate-800 text-slate-200 whitespace-nowrap"
                  >
                    {voice.speaking ? (
                      <>
                        <VolumeX className="w-4 h-4 text-amber-400" />
                        Interrupt Speech
                      </>
                    ) : preferences.voiceEnabled ? (
                      <>
                        <Volume2 className="w-4 h-4 text-sky-400" />
                        Voice Reply On
                      </>
                    ) : (
                      <>
                        <VolumeX className="w-4 h-4 text-slate-400" />
                        Voice Reply Off
                      </>
                    )}
                  </button>
                </div>

                {voice.interimText && (
                  <p className="text-xs text-sky-300 font-mono text-center">{voice.interimText}</p>
                )}
                {voice.voiceError && (
                  <p className="text-xs text-amber-300 text-center">{voice.voiceError}</p>
                )}
              </section>

              <section className="border border-slate-800/80 bg-[#0B1120] rounded-xl p-5 space-y-4">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
                    <Monitor className="w-4 h-4 text-sky-400" />
                    Authorized Screen Preview
                  </h2>
                  <button
                    onClick={handleToggleScreenPreview}
                    className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap ${
                      screenPreviewStream
                        ? 'bg-red-600 hover:bg-red-500 text-white'
                        : 'border border-slate-700 hover:bg-slate-800 text-slate-200'
                    }`}
                  >
                    {screenPreviewStream ? 'Stop Sharing' : 'Start Screen Preview'}
                  </button>
                </div>

                {screenPreviewStream ? (
                  <video
                    ref={previewVideoRef}
                    autoPlay
                    muted
                    playsInline
                    className="w-full rounded-lg border border-slate-800 bg-black aspect-video object-contain"
                  />
                ) : (
                  <p className="text-xs text-slate-400 leading-relaxed">
                    Screen capture never runs silently. Click Start Screen Preview to grant explicit browser or Windows desktop sharing permission.
                  </p>
                )}
              </section>

              <section className="border border-slate-800/80 bg-[#0B1120] rounded-xl p-5 space-y-3">
                <h2 className="text-sm font-semibold text-slate-100">Quick Actions</h2>
                <div className="grid grid-cols-1 gap-2">
                  <button
                    onClick={() => sendPrompt('List workspace files and analyze getting-started.txt')}
                    className="flex items-center gap-2.5 px-3.5 py-2.5 text-xs rounded-lg bg-[#050811] border border-slate-800 hover:border-sky-500/50 text-slate-200 text-left"
                  >
                    <FolderOpen className="w-4 h-4 text-sky-400 shrink-0" />
                    Inspect workspace files and analyze documents
                  </button>
                  <button
                    onClick={() => sendPrompt('Verify code in starter-automation project')}
                    className="flex items-center gap-2.5 px-3.5 py-2.5 text-xs rounded-lg bg-[#050811] border border-slate-800 hover:border-sky-500/50 text-slate-200 text-left"
                  >
                    <Laptop className="w-4 h-4 text-sky-400 shrink-0" />
                    Run isolated Python verification on starter-automation
                  </button>
                  <button
                    onClick={() => sendPrompt('Send this project to my phone')}
                    className="flex items-center gap-2.5 px-3.5 py-2.5 text-xs rounded-lg bg-[#050811] border border-slate-800 hover:border-sky-500/50 text-slate-200 text-left"
                  >
                    <Smartphone className="w-4 h-4 text-sky-400 shrink-0" />
                    Package project ZIP & transfer to Android (requires approval)
                  </button>
                </div>
              </section>
            </div>

            {/* Right Column: Assistant Chat + Task Execution State Machine */}
            <div className="lg:col-span-7 space-y-6">
              <section className="border border-slate-800/80 bg-[#0B1120] rounded-xl p-5 flex flex-col space-y-4">
                <div className="flex items-center justify-between border-b border-slate-800/80 pb-3">
                  <h2 className="text-sm font-semibold text-slate-100">
                    Unified AI Assistant & Orchestrator
                  </h2>
                  <span className="text-xs text-slate-400">
                    Local-first routing · Confirmation-gated execution
                  </span>
                </div>

                <div className="space-y-3 max-h-80 overflow-y-auto pr-1">
                  {messages.length === 0 ? (
                    <div className="py-8 text-center space-y-2">
                      <p className="text-sm font-medium text-slate-200">
                        FURQUAN AI is ready
                      </p>
                      <p className="text-xs text-slate-400 max-w-md mx-auto">
                        Ask a question in English, Hindi, or Hinglish, inspect workspace files, research a public URL, or dispatch a cross-device command.
                      </p>
                    </div>
                  ) : (
                    messages.map((m) => (
                      <div
                        key={m.id}
                        className={`p-3.5 rounded-xl text-xs leading-relaxed ${
                          m.role === 'user'
                            ? 'bg-sky-500/10 border border-sky-500/30 text-slate-100 ml-8'
                            : 'bg-[#050811] border border-slate-800 text-slate-200 mr-8'
                        }`}
                      >
                        <div className="flex items-center justify-between text-[11px] text-slate-400 mb-1.5">
                          <span>
                            {m.role === 'user' ? 'You' : 'FURQUAN AI'} · {m.sourceDevice}
                          </span>
                          <span className="font-mono">
                            {m.provider ? `${m.provider} · ` : ''}
                            {new Date(m.createdAt).toLocaleTimeString()}
                          </span>
                        </div>
                        <div className="whitespace-pre-wrap">{m.content}</div>
                      </div>
                    ))
                  )}
                  <div ref={chatEndRef} />
                </div>

                <div className="flex items-center gap-2 pt-2 border-t border-slate-800/80">
                  <input
                    value={chatInput}
                    onChange={(e) => setChatInput(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && handleChatSubmit()}
                    placeholder="Type an instruction (e.g. 'Research https://example.com' or 'Verify code')..."
                    className="flex-1 px-4 py-2.5 text-sm rounded-lg bg-[#050811] border border-slate-800 text-slate-100 focus:outline-none focus:border-sky-500"
                  />
                  <button
                    onClick={handleChatSubmit}
                    disabled={sending || !chatInput.trim()}
                    className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 disabled:opacity-50 whitespace-nowrap"
                  >
                    <Send className="w-4 h-4" />
                    {sending ? 'Running' : 'Send'}
                  </button>
                </div>
              </section>

              <section className="space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-semibold text-slate-100">
                    Task Execution State Machine
                  </h2>
                  <span className="text-xs font-mono tabular-nums text-slate-400">
                    {tasks.length} tasks
                  </span>
                </div>
                <TaskPanel tasks={tasks} onAction={handleTaskAction} />
              </section>
            </div>
          </div>
        )}

        {activeTab === 'workspace' && (
          <WorkspaceHub offlineMode={preferences.offlineMode} onNotify={showToast} />
        )}

        {activeTab === 'devices' && (
          <DevicesPanel
            devices={devices}
            onDevicesChanged={setDevices}
            onTriggerCrossCommand={async (prompt, src) => {
              setActiveTab('home');
              await sendPrompt(prompt, src);
            }}
            onOpenMobileMode={(code) => {
              if (code) setInitialPairCode(code);
              setMobileMode(true);
            }}
          />
        )}

        {activeTab === 'agents' && <AgentsPanel agents={agents} auditLogs={auditLogs} />}

        {activeTab === 'memory' && (
          <MemoryPanel
            preferences={preferences}
            providerStatus={providerStatus}
            memory={memory}
            onUpdatePreferences={handleUpdatePreferences}
            onRefreshMemory={handleRefreshMemory}
          />
        )}
      </main>
    </div>
  );
}
