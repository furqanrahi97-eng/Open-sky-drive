import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Calendar,
  Check,
  Edit3,
  FileText,
  FolderOpen,
  Image as ImageIcon,
  Laptop,
  MessageSquarePlus,
  Mic,
  MicOff,
  Monitor,
  OctagonAlert,
  Pin,
  Search,
  Send,
  Smartphone,
  Sparkles,
  Trash2,
  Video,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type {
  AgentDefinition,
  AuditLogEntry,
  ChatMessage,
  ConversationThread,
  MemoryItem,
  ModelConfig,
  ModelProviderStatus,
  MultimodalAttachment,
  PairedDevice,
  ProviderPluginMetadata,
  ReleaseStatusResponse,
  TaskRecord,
  UsageSummary,
  UserPreferences,
} from '../shared/types.ts';
import { HolographicOrb, deriveOrbState } from './components/HolographicOrb.tsx';
import { TaskPanel } from './components/TaskPanel.tsx';
import { WorkspaceHub } from './components/WorkspaceHub.tsx';
import { DevicesPanel } from './components/DevicesPanel.tsx';
import { ModelMarketplacePanel } from './components/ModelMarketplacePanel.tsx';
import { PrivacyPanel } from './components/PrivacyPanel.tsx';
import { ReleasesPanel } from './components/ReleasesPanel.tsx';
import { FloatingAssistant } from './components/FloatingAssistant.tsx';
import { SetupWizardModal } from './components/SetupWizardModal.tsx';
import { AndroidCompanionView } from './components/AndroidCompanionView.tsx';
import { useVoiceAssistant, type VoiceLanguage } from './hooks/useVoiceAssistant.ts';

type MainTab = 'home' | 'models' | 'releases' | 'workspace' | 'devices' | 'privacy';

const DEFAULT_PREFS: UserPreferences = {
  memoryEnabled: true,
  offlineMode: false,
  preferredProvider: 'auto',
  preferredOllamaModel: 'qwen2.5:3b',
  activeConfigId: 'ollama-default',
  fallbackConfigId: 'gemini-default',
  voiceLanguage: 'en-IN',
  voiceEnabled: true,
  wakeWordEnabled: false,
  setupCompleted: false,
  setupBannerDismissed: false,
  floatingEnabled: true,
  floatingX: 24,
  floatingY: 24,
  floatingSize: 'standard',
  floatingOpacity: 0.94,
  androidOverlayAcknowledged: false,
  accessibilityOptIn: false,
  githubRepo: 'furqanrahi97-eng/Open-sky-drive',
};

const DEFAULT_PROVIDER_STATUS: ModelProviderStatus = {
  activeProvider: 'offline_unavailable',
  activeConfigId: 'ollama-default',
  fallbackConfigId: 'gemini-default',
  offlineMode: false,
  ollama: {
    reachable: false,
    baseUrl: 'http://127.0.0.1:11434',
    models: [],
    selectedModel: 'qwen2.5:3b',
    ramBudgetNote: '8 GB RAM CPU profile: prefer single 2B-3B Q4_K_M model.',
  },
  lmStudio: {
    reachable: false,
    baseUrl: 'http://127.0.0.1:1234/v1',
    models: [],
  },
  gemini: {
    configured: false,
    model: 'gemini-4-hydrogen',
  },
  notice: 'Loading model provider status...',
};

const DEFAULT_USAGE: UsageSummary = {
  totalRequests: 0,
  totalTokensIn: 0,
  totalTokensOut: 0,
  totalEstimatedCostUsd: 0,
  byProvider: [],
};

export default function App() {
  const initialParams =
    typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
  const [mobileMode, setMobileMode] = useState(initialParams?.get('mode') === 'mobile');
  const [initialPairCode, setInitialPairCode] = useState(initialParams?.get('pairCode') || '');

  const [activeTab, setActiveTab] = useState<MainTab>('home');
  const [preferences, setPreferences] = useState<UserPreferences>(DEFAULT_PREFS);
  const [providerStatus, setProviderStatus] = useState<ModelProviderStatus>(DEFAULT_PROVIDER_STATUS);
  const [plugins, setPlugins] = useState<ProviderPluginMetadata[]>([]);
  const [modelConfigs, setModelConfigs] = useState<ModelConfig[]>([]);
  const [usageSummary, setUsageSummary] = useState<UsageSummary>(DEFAULT_USAGE);
  const [conversations, setConversations] = useState<ConversationThread[]>([]);
  const [activeConvId, setActiveConvId] = useState<string>('default');
  const [convSearch, setConvSearch] = useState('');
  const [renamingConvId, setRenamingConvId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');

  const [agents, setAgents] = useState<AgentDefinition[]>([]);
  const [tasks, setTasks] = useState<TaskRecord[]>([]);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [devices, setDevices] = useState<PairedDevice[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [memory, setMemory] = useState<MemoryItem[]>([]);
  const [privacyStatus, setPrivacyStatus] = useState({
    vaultEncryption: 'AES-256-GCM',
    persistentVaultKeyConfigured: false,
    storedKeyCount: 0,
    keysSyncedToDevices: false,
  });

  const [chatInput, setChatInput] = useState('');
  const [attachments, setAttachments] = useState<MultimodalAttachment[]>([]);
  const [sending, setSending] = useState(false);
  const [streamingText, setStreamingText] = useState('');
  const [toast, setToast] = useState<string | null>(null);
  const [wizardOpen, setWizardOpen] = useState(false);
  const [screenPreviewStream, setScreenPreviewStream] = useState<MediaStream | null>(null);
  const [releaseStatus, setReleaseStatus] = useState<ReleaseStatusResponse | null>(null);
  const [releasesLoading, setReleasesLoading] = useState(false);
  const [updateBannerDismissed, setUpdateBannerDismissed] = useState(false);

  const previewVideoRef = useRef<HTMLVideoElement | null>(null);
  const chatEndRef = useRef<HTMLDivElement | null>(null);
  const imageUploadRef = useRef<HTMLInputElement | null>(null);
  const docUploadRef = useRef<HTMLInputElement | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => {
      setToast((curr) => (curr === msg ? null : curr));
    }, 4200);
  }, []);

  const loadState = useCallback(
    async (sessionOverride?: string) => {
      try {
        const sid = sessionOverride || activeConvId || 'default';
        const res = await fetch(`/api/state?sessionId=${encodeURIComponent(sid)}`);
        if (!res.ok) return;
        const data = await res.json();
        setPreferences(data.preferences || DEFAULT_PREFS);
        setProviderStatus(data.providerStatus || DEFAULT_PROVIDER_STATUS);
        setPlugins(data.plugins || []);
        setModelConfigs(data.modelConfigs || []);
        setUsageSummary(data.usageSummary || DEFAULT_USAGE);
        setConversations(data.conversations || []);
        setAgents(data.agents || []);
        setTasks(data.tasks || []);
        setMessages(data.messages || []);
        setDevices(data.devices || []);
        setAuditLogs(data.auditLogs || []);
        setMemory(data.memory || []);
        if (data.privacyStatus) setPrivacyStatus(data.privacyStatus);
      } catch {
        // backend restarting
      }
    },
    [activeConvId]
  );

  const loadReleases = useCallback(async () => {
    setReleasesLoading(true);
    try {
      const res = await fetch('/api/releases/status');
      if (res.ok) {
        setReleaseStatus(await res.json());
      }
    } catch {
      // offline or GitHub unreachable
    } finally {
      setReleasesLoading(false);
    }
  }, []);

  useEffect(() => {
    loadState(activeConvId);
  }, [activeConvId, loadState]);

  useEffect(() => {
    loadReleases();
  }, [loadReleases]);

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
            if (chatMsg.sessionId === activeConvId) {
              setMessages((prev) =>
                prev.some((m) => m.id === chatMsg.id) ? prev : [...prev, chatMsg]
              );
            }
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
            loadState(activeConvId);
          }
        } catch {
          // ignore malformed frame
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
  }, [activeConvId, loadState, showToast]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, streamingText]);

  useEffect(() => {
    if (previewVideoRef.current) {
      previewVideoRef.current.srcObject = screenPreviewStream;
    }
  }, [screenPreviewStream]);

  const activeConversation = useMemo(
    () => conversations.find((c) => c.id === activeConvId),
    [conversations, activeConvId]
  );

  const effectiveConfigId =
    activeConversation?.preferredConfigId || preferences.activeConfigId || modelConfigs[0]?.id || '';

  const filteredConversations = useMemo(() => {
    const q = convSearch.trim().toLowerCase();
    if (!q) return conversations;
    return conversations.filter((c) => c.title.toLowerCase().includes(q));
  }, [conversations, convSearch]);

  const sendPrompt = useCallback(
    async (
      promptText: string,
      opts?: {
        sourceDevice?: 'windows' | 'android' | 'web';
        configId?: string;
        attachments?: MultimodalAttachment[];
      }
    ) => {
      const trimmed = promptText.trim();
      if (!trimmed) return undefined;
      setSending(true);
      setStreamingText('');
      try {
        const res = await fetch('/api/chat/stream', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            prompt: trimmed,
            sessionId: activeConvId,
            sourceDevice: opts?.sourceDevice || 'web',
            configId: opts?.configId || effectiveConfigId || undefined,
            attachments: opts?.attachments,
            language:
              preferences.voiceLanguage === 'hi-IN'
                ? 'hi'
                : preferences.voiceLanguage === 'hinglish'
                ? 'hinglish'
                : 'en',
          }),
        });

        if (!res.ok || !res.body) {
          showToast('Stream request failed');
          return undefined;
        }

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        let finalReply: string | undefined;

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const frames = buffer.split('\n\n');
          buffer = frames.pop() || '';
          for (const frame of frames) {
            const lines = frame.split('\n');
            let evType = 'message';
            let dataRaw = '';
            for (const line of lines) {
              if (line.startsWith('event:')) evType = line.slice(6).trim();
              if (line.startsWith('data:')) dataRaw += line.slice(5).trim();
            }
            if (!dataRaw) continue;
            const parsed = JSON.parse(dataRaw);
            if (evType === 'delta' && parsed.delta) {
              setStreamingText((prev) => prev + String(parsed.delta));
            } else if (evType === 'done') {
              finalReply = parsed.assistantMessage?.content;
            } else if (evType === 'error') {
              showToast(parsed.error || 'Orchestration error');
            }
          }
        }

        setStreamingText('');
        await loadState(activeConvId);
        return finalReply;
      } catch {
        setStreamingText('');
        showToast('Failed to contact assistant backend');
        return undefined;
      } finally {
        setSending(false);
      }
    },
    [activeConvId, effectiveConfigId, loadState, preferences.voiceLanguage, showToast]
  );

  const voice = useVoiceAssistant({
    language: preferences.voiceLanguage,
    voiceEnabled: preferences.voiceEnabled,
    onTranscript: async (spoken) => {
      const reply = await sendPrompt(spoken, {
        sourceDevice: mobileMode ? 'android' : 'web',
      });
      if (reply) voice.speak(reply);
    },
  });

  const handleChatSubmit = async () => {
    if ((!chatInput.trim() && attachments.length === 0) || sending) return;
    const text = chatInput.trim() || 'Analyze attached files';
    const currentAttachments = [...attachments];
    setChatInput('');
    setAttachments([]);
    const reply = await sendPrompt(text, {
      sourceDevice: 'web',
      attachments: currentAttachments,
    });
    if (reply && preferences.voiceEnabled) {
      voice.speak(reply);
    }
  };

  const handleAttachImage = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 4 * 1024 * 1024) {
      showToast('Image must be under 4 MB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      const base64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl;
      setAttachments((prev) => [
        ...prev,
        {
          name: file.name,
          mimeType: file.type || 'image/png',
          kind: 'image',
          sizeBytes: file.size,
          base64Data: base64,
        },
      ]);
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleAttachDocument = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    setAttachments((prev) => [
      ...prev,
      {
        name: file.name,
        mimeType: file.type || 'text/plain',
        kind: 'document',
        sizeBytes: file.size,
        textExcerpt: text.slice(0, 8000),
      },
    ]);
    e.target.value = '';
  };

  const handleCreateConversation = async () => {
    const res = await fetch('/api/conversations', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: `Session ${conversations.length + 1}`,
        preferredConfigId: preferences.activeConfigId,
      }),
    });
    const data = await res.json();
    if (res.ok) {
      setConversations(data.conversations);
      setActiveConvId(data.conversation.id);
    }
  };

  const handlePinConversation = async (conv: ConversationThread) => {
    const res = await fetch(`/api/conversations/${encodeURIComponent(conv.id)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pinned: !conv.pinned }),
    });
    const data = await res.json();
    if (res.ok) setConversations(data.conversations);
  };

  const handleSaveRename = async (id: string) => {
    if (!renameDraft.trim()) {
      setRenamingConvId(null);
      return;
    }
    const res = await fetch(`/api/conversations/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: renameDraft.trim() }),
    });
    const data = await res.json();
    if (res.ok) setConversations(data.conversations);
    setRenamingConvId(null);
  };

  const handleDeleteConversation = async (id: string) => {
    const res = await fetch(`/api/conversations/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
    const data = await res.json();
    if (res.ok) {
      setConversations(data.conversations);
      if (activeConvId === id) {
        setActiveConvId(data.conversations[0]?.id || 'default');
      }
    }
  };

  const handleConversationModelChange = async (configId: string) => {
    if (activeConvId) {
      await fetch(`/api/conversations/${encodeURIComponent(activeConvId)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ preferredConfigId: configId }),
      });
    }
    await handleUpdatePreferences({ activeConfigId: configId });
    await loadState(activeConvId);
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
    if (res.ok) loadState(activeConvId);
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
    loadState(activeConvId);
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

  const handlePurgeVault = async () => {
    const res = await fetch('/api/privacy/purge-vault', { method: 'POST' });
    const data = await res.json();
    if (res.ok) {
      setModelConfigs(data.configs || []);
      showToast(`Purged ${data.purgedCount} encrypted API keys from server vault.`);
      loadState(activeConvId);
    }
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
          await sendPrompt(p, { sourceDevice: src });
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
    { id: 'models', label: 'Models' },
    { id: 'releases', label: 'Releases' },
    { id: 'workspace', label: 'Workspace' },
    { id: 'devices', label: 'Devices' },
    { id: 'privacy', label: 'Privacy' },
  ];

  const activeConfig = modelConfigs.find((c) => c.id === effectiveConfigId);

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
              Active Model:{' '}
              <span className="font-mono text-sky-400">
                {activeConfig ? activeConfig.label : providerStatus.activeProvider}
              </span>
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
              Agents: <span className="font-mono tabular-nums text-slate-100">{agents.length}</span>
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
              onClick={() => handleUpdatePreferences({ offlineMode: !preferences.offlineMode })}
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

        {/* Non-intrusive Update Checker Notification */}
        {releaseStatus?.updateAvailable && releaseStatus.latestStable && !updateBannerDismissed && (
          <div className="border border-emerald-500/40 bg-emerald-950/25 rounded-xl px-5 py-3.5 flex flex-wrap items-center justify-between gap-4">
            <div className="text-xs">
              <span className="font-semibold text-emerald-300">
                FURQUAN AI {releaseStatus.latestStable.tagName} Available
              </span>
              <span className="text-slate-300 ml-2">
                Installed: v{releaseStatus.installedVersion} → Latest Stable:{' '}
                {releaseStatus.latestStable.tagName}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={() => setActiveTab('releases')}
                className="px-3.5 py-1.5 text-xs font-semibold rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 whitespace-nowrap"
              >
                View Notes & Download APK
              </button>
              <button
                onClick={() => setUpdateBannerDismissed(true)}
                className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-700 text-slate-300 hover:bg-slate-800"
              >
                Dismiss
              </button>
            </div>
          </div>
        )}

        {/* Non-intrusive Quick-Start Setup Banner */}
        {activeTab === 'home' &&
          !preferences.setupCompleted &&
          !preferences.setupBannerDismissed && (
            <div className="border border-sky-500/40 bg-sky-950/25 rounded-xl px-5 py-4 flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-start gap-3">
                <Sparkles className="w-5 h-5 text-sky-400 mt-0.5 shrink-0" />
                <div>
                  <h2 className="text-sm font-semibold text-slate-100">
                    First-Time Ecosystem Setup Available
                  </h2>
                  <p className="text-xs text-slate-300 mt-0.5">
                    Configure local Ollama/LM Studio or encrypted cloud API keys, floating overlay
                    preferences, and microphone permissions in 10 guided steps.
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  onClick={() => setWizardOpen(true)}
                  className="px-4 py-2 text-xs font-semibold rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 whitespace-nowrap"
                >
                  Launch Setup Wizard
                </button>
                <button
                  onClick={() => handleUpdatePreferences({ setupBannerDismissed: true })}
                  className="px-3 py-2 text-xs rounded-lg border border-slate-700 text-slate-300 hover:bg-slate-800 whitespace-nowrap"
                >
                  Dismiss
                </button>
              </div>
            </div>
          )}

        {toast && (
          <div className="px-4 py-3 rounded-xl border border-sky-500/40 bg-sky-950/30 text-xs text-sky-200">
            {toast}
          </div>
        )}

        {activeTab === 'home' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Left Column: Central Holographic Orb, Screen Preview & Quick Ecosystem Actions */}
            <div className="lg:col-span-4 space-y-6">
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
                    Screen capture never runs silently. Grant explicit browser or Windows desktop
                    sharing permission whenever you want FURQUAN AI to inspect your viewport.
                  </p>
                )}
              </section>

              <section className="border border-slate-800/80 bg-[#0B1120] rounded-xl p-5 space-y-2.5">
                <h2 className="text-sm font-semibold text-slate-100">Quick Assistant Actions</h2>
                <button
                  onClick={() => sendPrompt('List workspace files and analyze getting-started.txt')}
                  className="w-full flex items-center gap-2.5 px-3 py-2 text-xs rounded-lg bg-[#050811] border border-slate-800 hover:border-sky-500/50 text-slate-200 text-left"
                >
                  <FolderOpen className="w-4 h-4 text-sky-400 shrink-0" />
                  Inspect workspace files and documents
                </button>
                <button
                  onClick={() => sendPrompt('Verify code in starter-automation project')}
                  className="w-full flex items-center gap-2.5 px-3 py-2 text-xs rounded-lg bg-[#050811] border border-slate-800 hover:border-sky-500/50 text-slate-200 text-left"
                >
                  <Laptop className="w-4 h-4 text-sky-400 shrink-0" />
                  Run Python verification on starter-automation
                </button>
                <button
                  onClick={() => sendPrompt('Schedule sprint planning calendar meeting tomorrow at 10am')}
                  className="w-full flex items-center gap-2.5 px-3 py-2 text-xs rounded-lg bg-[#050811] border border-slate-800 hover:border-sky-500/50 text-slate-200 text-left"
                >
                  <Calendar className="w-4 h-4 text-sky-400 shrink-0" />
                  Create calendar & schedule workflow
                </button>
                <button
                  onClick={() => sendPrompt('Prepare a video storyboard script for FURQUAN AI launch')}
                  className="w-full flex items-center gap-2.5 px-3 py-2 text-xs rounded-lg bg-[#050811] border border-slate-800 hover:border-sky-500/50 text-slate-200 text-left"
                >
                  <Video className="w-4 h-4 text-sky-400 shrink-0" />
                  Draft video workflow & storyboard
                </button>
                <button
                  onClick={() => sendPrompt('Send this project to my phone')}
                  className="w-full flex items-center gap-2.5 px-3 py-2 text-xs rounded-lg bg-[#050811] border border-slate-800 hover:border-sky-500/50 text-slate-200 text-left"
                >
                  <Smartphone className="w-4 h-4 text-sky-400 shrink-0" />
                  Package project ZIP & transfer to Android
                </button>
              </section>
            </div>

            {/* Right Column: Multi-Conversation Multimodal Chat + Task Execution State Machine */}
            <div className="lg:col-span-8 space-y-6">
              <section className="border border-slate-800/80 bg-[#0B1120] rounded-xl overflow-hidden grid grid-cols-1 md:grid-cols-12">
                {/* Multi-Conversation Sidebar */}
                <div className="md:col-span-4 border-b md:border-b-0 md:border-r border-slate-800/80 p-3.5 bg-[#070B16] flex flex-col space-y-3 max-h-[470px]">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-200">Conversations</span>
                    <button
                      onClick={handleCreateConversation}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded-md bg-sky-500 hover:bg-sky-400 text-slate-950"
                    >
                      <MessageSquarePlus className="w-3.5 h-3.5" />
                      New
                    </button>
                  </div>

                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-2" />
                    <input
                      value={convSearch}
                      onChange={(e) => setConvSearch(e.target.value)}
                      placeholder="Search chats..."
                      className="w-full pl-8 pr-2.5 py-1.5 text-xs rounded-lg bg-[#050811] border border-slate-800 text-slate-200 focus:outline-none focus:border-sky-500"
                    />
                  </div>

                  <div className="flex-1 overflow-y-auto space-y-1.5 pr-0.5">
                    {filteredConversations.map((conv) => (
                      <div
                        key={conv.id}
                        className={`p-2 rounded-lg border text-xs transition-colors ${
                          activeConvId === conv.id
                            ? 'border-sky-500/50 bg-sky-500/10 text-slate-100'
                            : 'border-slate-800/70 bg-[#050811] text-slate-300 hover:border-slate-700'
                        }`}
                      >
                        {renamingConvId === conv.id ? (
                          <div className="flex items-center gap-1">
                            <input
                              value={renameDraft}
                              onChange={(e) => setRenameDraft(e.target.value)}
                              onKeyDown={(e) => e.key === 'Enter' && handleSaveRename(conv.id)}
                              className="flex-1 px-1.5 py-0.5 text-xs rounded bg-[#0B1120] border border-sky-500 text-white"
                              autoFocus
                            />
                            <button
                              onClick={() => handleSaveRename(conv.id)}
                              className="p-1 text-emerald-400"
                              aria-label="Save title"
                            >
                              <Check className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ) : (
                          <div className="flex items-center justify-between gap-1.5">
                            <button
                              onClick={() => setActiveConvId(conv.id)}
                              className="flex-1 text-left truncate font-medium"
                            >
                              {conv.pinned ? '[Pinned] ' : ''}
                              {conv.title}
                            </button>
                            <div className="flex items-center gap-0.5 shrink-0">
                              <button
                                onClick={() => handlePinConversation(conv)}
                                className={`p-1 rounded hover:bg-slate-800 ${
                                  conv.pinned ? 'text-sky-400' : 'text-slate-500'
                                }`}
                                title="Pin / Unpin"
                              >
                                <Pin className="w-3 h-3" />
                              </button>
                              <button
                                onClick={() => {
                                  setRenamingConvId(conv.id);
                                  setRenameDraft(conv.title);
                                }}
                                className="p-1 rounded text-slate-500 hover:text-slate-200 hover:bg-slate-800"
                                title="Rename"
                              >
                                <Edit3 className="w-3 h-3" />
                              </button>
                              {conv.id !== 'default' && (
                                <button
                                  onClick={() => handleDeleteConversation(conv.id)}
                                  className="p-1 rounded text-slate-500 hover:text-red-400 hover:bg-slate-800"
                                  title="Delete"
                                >
                                  <Trash2 className="w-3 h-3" />
                                </button>
                              )}
                            </div>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>

                {/* Chat Transcript + Per-Conversation Model Selector + Multimodal Input */}
                <div className="md:col-span-8 p-5 flex flex-col justify-between space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/80 pb-3">
                    <div>
                      <h2 className="text-sm font-semibold text-slate-100">
                        {activeConversation?.title || 'Unified AI Assistant'}
                      </h2>
                      <p className="text-[11px] text-slate-400">
                        Local-first routing · Streaming multimodal orchestration
                      </p>
                    </div>
                    <select
                      aria-label="Conversation model override"
                      value={effectiveConfigId}
                      onChange={(e) => handleConversationModelChange(e.target.value)}
                      className="px-2.5 py-1.5 text-xs rounded-lg bg-[#050811] border border-slate-800 text-sky-300 max-w-[220px]"
                    >
                      {modelConfigs.map((cfg) => (
                        <option key={cfg.id} value={cfg.id}>
                          {cfg.label} ({cfg.healthStatus})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-3 max-h-72 overflow-y-auto pr-1">
                    {messages.length === 0 && !streamingText ? (
                      <div className="py-8 text-center space-y-2">
                        <p className="text-sm font-medium text-slate-200">FURQUAN AI is ready</p>
                        <p className="text-xs text-slate-400 max-w-md mx-auto">
                          Ask a question, upload an image or document, research a public URL, generate
                          code, or start a cross-device agent workflow.
                        </p>
                      </div>
                    ) : (
                      <>
                        {messages.map((m) => (
                          <div
                            key={m.id}
                            className={`p-3.5 rounded-xl text-xs leading-relaxed ${
                              m.role === 'user'
                                ? 'bg-sky-500/10 border border-sky-500/30 text-slate-100 ml-6'
                                : 'bg-[#050811] border border-slate-800 text-slate-200 mr-6'
                            }`}
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400 mb-1.5">
                              <span>
                                {m.role === 'user' ? 'You' : 'FURQUAN AI'} · {m.sourceDevice}
                              </span>
                              <span className="font-mono tabular-nums">
                                {m.provider ? `${m.provider} · ` : ''}
                                {m.tokensIn || m.tokensOut
                                  ? `${(m.tokensIn || 0) + (m.tokensOut || 0)} tok · `
                                  : ''}
                                {new Date(m.createdAt).toLocaleTimeString()}
                              </span>
                            </div>
                            {m.attachments && m.attachments.length > 0 && (
                              <div className="mb-1.5 flex flex-wrap gap-1.5">
                                {m.attachments.map((att, i) => (
                                  <span
                                    key={i}
                                    className="px-2 py-0.5 rounded bg-slate-800/80 text-[10px] font-mono text-sky-300"
                                  >
                                    [{att.kind}] {att.name}
                                  </span>
                                ))}
                              </div>
                            )}
                            <div className="whitespace-pre-wrap">{m.content}</div>
                          </div>
                        ))}
                        {streamingText && (
                          <div className="p-3.5 rounded-xl text-xs leading-relaxed bg-[#050811] border border-sky-500/40 text-slate-200 mr-6">
                            <div className="text-[11px] text-sky-400 font-mono mb-1">
                              FURQUAN AI · Streaming
                            </div>
                            <div className="whitespace-pre-wrap">{streamingText}</div>
                          </div>
                        )}
                      </>
                    )}
                    <div ref={chatEndRef} />
                  </div>

                  {/* Attached Files Preview */}
                  {attachments.length > 0 && (
                    <div className="flex flex-wrap gap-2">
                      {attachments.map((att, idx) => (
                        <span
                          key={`${att.name}-${idx}`}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-800 text-xs text-sky-300"
                        >
                          {att.name}
                          <button
                            onClick={() => setAttachments((p) => p.filter((_, i) => i !== idx))}
                            className="text-slate-400 hover:text-white"
                            aria-label="Remove attachment"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </span>
                      ))}
                    </div>
                  )}

                  {/* Chat Composer */}
                  <div className="flex items-center gap-2 pt-2 border-t border-slate-800/80">
                    <input
                      ref={imageUploadRef}
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={handleAttachImage}
                    />
                    <input
                      ref={docUploadRef}
                      type="file"
                      accept=".txt,.md,.json,.csv,.py,.ts,.tsx,.js,.html,.xml"
                      className="hidden"
                      onChange={handleAttachDocument}
                    />
                    <button
                      onClick={() => imageUploadRef.current?.click()}
                      title="Attach image for Vision model"
                      className="p-2.5 rounded-lg border border-slate-800 bg-[#050811] text-slate-300 hover:text-sky-400 hover:border-sky-500/50"
                    >
                      <ImageIcon className="w-4 h-4" />
                    </button>
                    <button
                      onClick={() => docUploadRef.current?.click()}
                      title="Attach document excerpt"
                      className="p-2.5 rounded-lg border border-slate-800 bg-[#050811] text-slate-300 hover:text-sky-400 hover:border-sky-500/50"
                    >
                      <FileText className="w-4 h-4" />
                    </button>
                    <input
                      value={chatInput}
                      onChange={(e) => setChatInput(e.target.value)}
                      onKeyDown={(e) => e.key === 'Enter' && handleChatSubmit()}
                      placeholder="Type an instruction, upload an image/doc, or speak..."
                      className="flex-1 px-4 py-2.5 text-sm rounded-lg bg-[#050811] border border-slate-800 text-slate-100 focus:outline-none focus:border-sky-500"
                    />
                    <button
                      onClick={handleChatSubmit}
                      disabled={sending || (!chatInput.trim() && attachments.length === 0)}
                      className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 disabled:opacity-50 whitespace-nowrap"
                    >
                      <Send className="w-4 h-4" />
                      {sending ? 'Running' : 'Send'}
                    </button>
                  </div>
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

        {activeTab === 'models' && (
          <ModelMarketplacePanel
            plugins={plugins}
            configs={modelConfigs}
            usageSummary={usageSummary}
            preferences={preferences}
            onConfigsChanged={(cfgs) => {
              setModelConfigs(cfgs);
              loadState(activeConvId);
            }}
            onUpdatePreferences={handleUpdatePreferences}
            onNotify={showToast}
          />
        )}

        {activeTab === 'releases' && (
          <ReleasesPanel
            releaseStatus={releaseStatus}
            loading={releasesLoading}
            onRefresh={loadReleases}
            onSaveRepo={async (repoSlug) => {
              const res = await fetch('/api/releases/repo', {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ githubRepo: repoSlug }),
              });
              const data = await res.json();
              if (res.ok) {
                setPreferences(data.preferences);
                setReleaseStatus(data.status);
                showToast('GitHub repository updated.');
              } else {
                showToast(data.error || 'Invalid GitHub repository slug');
              }
            }}
            onNotify={showToast}
          />
        )}

        {activeTab === 'workspace' && (
          <WorkspaceHub
            offlineMode={preferences.offlineMode}
            agents={agents}
            auditLogs={auditLogs}
            onNotify={showToast}
          />
        )}

        {activeTab === 'devices' && (
          <DevicesPanel
            devices={devices}
            onDevicesChanged={setDevices}
            onTriggerCrossCommand={async (prompt, src) => {
              setActiveTab('home');
              await sendPrompt(prompt, { sourceDevice: src });
            }}
            onOpenMobileMode={(code) => {
              if (code) setInitialPairCode(code);
              setMobileMode(true);
            }}
          />
        )}

        {activeTab === 'privacy' && (
          <PrivacyPanel
            preferences={preferences}
            memory={memory}
            auditLogs={auditLogs}
            privacyStatus={privacyStatus}
            onUpdatePreferences={handleUpdatePreferences}
            onRefreshMemory={handleRefreshMemory}
            onPurgeVault={handlePurgeVault}
            onOpenWizard={() => setWizardOpen(true)}
            onNotify={showToast}
          />
        )}
      </main>

      <FloatingAssistant
        preferences={preferences}
        configs={modelConfigs}
        activeConfigId={effectiveConfigId}
        messages={messages}
        listening={voice.listening}
        speaking={voice.speaking}
        sending={sending}
        streamingText={streamingText}
        onStartVoice={voice.startListening}
        onStopVoice={voice.stopListening}
        onSendPrompt={async (prompt, opts) => {
          const reply = await sendPrompt(prompt, {
            sourceDevice: 'web',
            configId: opts?.configId,
            attachments: opts?.attachments,
          });
          if (reply && preferences.voiceEnabled) voice.speak(reply);
        }}
        onSelectConfig={handleConversationModelChange}
        onUpdatePreferences={handleUpdatePreferences}
        onOpenDashboard={() => setActiveTab('home')}
        onNotify={showToast}
      />

      <SetupWizardModal
        isOpen={wizardOpen}
        plugins={plugins}
        configs={modelConfigs}
        preferences={preferences}
        onClose={() => setWizardOpen(false)}
        onConfigsChanged={(cfgs) => {
          setModelConfigs(cfgs);
          loadState(activeConvId);
        }}
        onUpdatePreferences={handleUpdatePreferences}
        onNotify={showToast}
      />
    </div>
  );
}
