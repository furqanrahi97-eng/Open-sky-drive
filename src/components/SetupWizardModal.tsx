import { useState } from 'react';
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Mic,
  ShieldCheck,
  SkipForward,
  Sparkles,
  X,
} from 'lucide-react';
import type {
  ModelConfig,
  ProviderPluginId,
  ProviderPluginMetadata,
  UserPreferences,
} from '../../shared/types.ts';

const STEP_TITLES = [
  'Welcome to FURQUAN AI',
  'Platform & Language Preferences',
  'Select AI Provider Plugin',
  'Connect Model or API Key',
  'Test Model Connection',
  'Android Floating Overlay Setup',
  'Microphone & Voice Permission',
  'Optional Accessibility Consent',
  'Floating Assistant Appearance',
  'Finish & Launch Ecosystem',
];

export function SetupWizardModal({
  isOpen,
  plugins,
  configs,
  preferences,
  onClose,
  onConfigsChanged,
  onUpdatePreferences,
  onNotify,
}: {
  isOpen: boolean;
  plugins: ProviderPluginMetadata[];
  configs: ModelConfig[];
  preferences: UserPreferences;
  onClose: () => void;
  onConfigsChanged: (configs: ModelConfig[]) => void;
  onUpdatePreferences: (patch: Partial<UserPreferences>) => Promise<void>;
  onNotify: (msg: string) => void;
}) {
  const [step, setStep] = useState(1);
  const [voiceLanguage, setVoiceLanguage] = useState(preferences.voiceLanguage);
  const [offlineMode, setOfflineMode] = useState(preferences.offlineMode);

  // Provider selection & connection
  const [selectedPluginId, setSelectedPluginId] = useState<ProviderPluginId>('ollama');
  const [modelId, setModelId] = useState('qwen2.5:3b');
  const [baseUrl, setBaseUrl] = useState('http://127.0.0.1:11434');
  const [apiKey, setApiKey] = useState('');
  const [savedConfigId, setSavedConfigId] = useState(preferences.activeConfigId || 'ollama-default');
  const [testResult, setTestResult] = useState<ModelConfig | null>(null);
  const [testing, setTesting] = useState(false);

  // Permissions & floating preferences
  const [overlayAck, setOverlayAck] = useState(preferences.androidOverlayAcknowledged);
  const [micTested, setMicTested] = useState<'untested' | 'granted' | 'denied'>('untested');
  const [voiceEnabled, setVoiceEnabled] = useState(preferences.voiceEnabled);
  const [accessibilityOptIn, setAccessibilityOptIn] = useState(preferences.accessibilityOptIn);
  const [floatingEnabled, setFloatingEnabled] = useState(preferences.floatingEnabled);
  const [floatingSize, setFloatingSize] = useState(preferences.floatingSize);
  const [floatingOpacity, setFloatingOpacity] = useState(preferences.floatingOpacity);

  if (!isOpen) return null;

  const selectedPlugin = plugins.find((p) => p.id === selectedPluginId) || plugins[0];

  const handleChoosePlugin = (id: ProviderPluginId) => {
    setSelectedPluginId(id);
    const plugin = plugins.find((p) => p.id === id);
    if (plugin) {
      setBaseUrl(plugin.defaultBaseUrl);
      setModelId(plugin.suggestedModels[0]?.id || 'default');
      setApiKey('');
      setTestResult(null);
    }
  };

  const handleSaveModelStep = async () => {
    if (!selectedPlugin) return;
    const suggestion = selectedPlugin.suggestedModels.find((m) => m.id === modelId);
    const res = await fetch('/api/models/configs', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        providerId: selectedPlugin.id,
        label: `${selectedPlugin.displayName} · ${modelId}`,
        modelId: modelId.trim() || 'default',
        baseUrl: baseUrl.trim() || selectedPlugin.defaultBaseUrl,
        apiKey: apiKey.trim() || undefined,
        isLocal: selectedPlugin.isLocal,
        pricingTier: suggestion?.pricingTier || selectedPlugin.pricingTier,
        capabilities: suggestion?.capabilities || selectedPlugin.supportedCapabilities,
      }),
    });
    const data = await res.json();
    if (res.ok) {
      onConfigsChanged(data.configs);
      setSavedConfigId(data.config.id);
      setApiKey('');
      onNotify(`Saved ${data.config.label} to encrypted server vault.`);
      setStep(5);
    } else {
      onNotify(data.error || 'Failed to save provider config');
    }
  };

  const handleTestModel = async () => {
    setTesting(true);
    try {
      const targetId = savedConfigId || configs[0]?.id;
      if (!targetId) return;
      const res = await fetch(`/api/models/configs/${encodeURIComponent(targetId)}/test`, {
        method: 'POST',
      });
      const data = await res.json();
      if (res.ok) {
        setTestResult(data.config);
      }
    } finally {
      setTesting(false);
    }
  };

  const handleTestMic = async () => {
    if (!navigator.mediaDevices?.getUserMedia) {
      setMicTested('denied');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.getTracks().forEach((t) => t.stop());
      setMicTested('granted');
      setVoiceEnabled(true);
    } catch {
      setMicTested('denied');
    }
  };

  const handleFinish = async () => {
    await onUpdatePreferences({
      voiceLanguage,
      offlineMode,
      activeConfigId: savedConfigId || preferences.activeConfigId,
      voiceEnabled,
      androidOverlayAcknowledged: overlayAck,
      accessibilityOptIn,
      floatingEnabled,
      floatingSize,
      floatingOpacity,
      setupCompleted: true,
      setupBannerDismissed: true,
    });
    onNotify('FURQUAN AI setup saved. Floating Assistant and preferences are active.');
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-2xl rounded-2xl border border-sky-500/35 bg-[#0B1120] shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-800/80 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <Sparkles className="w-5 h-5 text-sky-400" />
            <div>
              <h2 className="font-display text-base font-semibold text-slate-100">
                {STEP_TITLES[step - 1]}
              </h2>
              <p className="text-xs text-slate-400 font-mono">
                Step {step} of 10
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800"
            aria-label="Close setup wizard"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Progress Bar */}
        <div className="h-1 bg-slate-900 w-full">
          <div
            className="h-full bg-sky-500 transition-all duration-300"
            style={{ width: `${(step / 10) * 100}%` }}
          />
        </div>

        {/* Step Body */}
        <div className="p-6 overflow-y-auto space-y-4 flex-1 text-xs leading-relaxed text-slate-300">
          {step === 1 && (
            <div className="space-y-3">
              <p className="text-sm text-slate-100 font-medium">
                Welcome to FURQUAN AI — Universal Model-Independent Operating Assistant
              </p>
              <p>
                This guided 10-step setup configures your local or cloud AI providers, floating
                always-on-top assistant, voice preferences, and platform permissions across Windows 11,
                Android 16, and the web console.
              </p>
              <div className="p-4 rounded-xl border border-slate-800 bg-[#050811] space-y-1.5">
                <p className="text-slate-100 font-medium">Key Privacy Commitments</p>
                <p>• API keys are encrypted with AES-256-GCM inside the server SQLite vault.</p>
                <p>• Keys are never synced to paired devices or exposed in browser storage.</p>
                <p>• Local-first routing prioritizes Ollama / LM Studio before any cloud API.</p>
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-4">
              <div>
                <label className="block text-slate-200 font-medium mb-1.5">
                  Primary Voice & Chat Language
                </label>
                <select
                  value={voiceLanguage}
                  onChange={(e) => setVoiceLanguage(e.target.value as UserPreferences['voiceLanguage'])}
                  className="w-full px-3 py-2.5 rounded-lg bg-[#050811] border border-slate-800 text-slate-100"
                >
                  <option value="en-IN">English (India)</option>
                  <option value="hi-IN">Hindi (hi-IN)</option>
                  <option value="hinglish">Hinglish (Mixed Hindi + English)</option>
                </select>
              </div>

              <label className="flex items-start gap-3 p-3.5 rounded-xl border border-slate-800 bg-[#050811] cursor-pointer">
                <input
                  type="checkbox"
                  checked={offlineMode}
                  onChange={(e) => setOfflineMode(e.target.checked)}
                  className="mt-0.5 accent-sky-500"
                />
                <span>
                  <span className="block text-slate-100 font-medium">
                    Strict Offline Mode (Local Hardware Only)
                  </span>
                  <span className="text-slate-400">
                    Blocks all cloud AI providers and public web fetches. Only Ollama or LM Studio on
                    your LAN/localhost will run.
                  </span>
                </span>
              </label>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-3">
              <p>Choose your first AI provider plugin (you can add unlimited providers anytime in Models):</p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {plugins.map((p) => (
                  <button
                    key={p.id}
                    onClick={() => handleChoosePlugin(p.id)}
                    className={`p-3 rounded-xl border text-left transition-colors ${
                      selectedPluginId === p.id
                        ? 'border-sky-500 bg-sky-500/15 text-slate-100'
                        : 'border-slate-800 bg-[#050811] text-slate-300 hover:border-slate-700'
                    }`}
                  >
                    <div className="font-semibold text-slate-100">{p.displayName}</div>
                    <div className="text-[11px] text-slate-400 mt-0.5">
                      {p.isLocal ? 'Free · Local' : 'Cloud API'} · {p.supportedCapabilities.join(', ')}
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}

          {step === 4 && selectedPlugin && (
            <div className="space-y-4">
              <p className="text-slate-200">{selectedPlugin.setupHint}</p>
              <div>
                <label className="block text-slate-300 mb-1">Model Identifier</label>
                <input
                  value={modelId}
                  onChange={(e) => setModelId(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-[#050811] border border-slate-800 text-slate-100 font-mono"
                />
              </div>
              <div>
                <label className="block text-slate-300 mb-1">Endpoint Base URL</label>
                <input
                  value={baseUrl}
                  onChange={(e) => setBaseUrl(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-[#050811] border border-slate-800 text-slate-100 font-mono"
                />
              </div>
              {selectedPlugin.requiresApiKey && (
                <div>
                  <label className="block text-slate-300 mb-1">
                    API Key (Stored in AES-256-GCM Server Vault)
                  </label>
                  <input
                    type="password"
                    value={apiKey}
                    onChange={(e) => setApiKey(e.target.value)}
                    placeholder="Paste your provider API key (optional to skip)"
                    className="w-full px-3 py-2 rounded-lg bg-[#050811] border border-slate-800 text-slate-100 font-mono"
                  />
                </div>
              )}
              <button
                onClick={handleSaveModelStep}
                className="px-4 py-2 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold"
              >
                Save Provider & Continue to Test
              </button>
            </div>
          )}

          {step === 5 && (
            <div className="space-y-4">
              <p>
                Verify real connection health before activating. FURQUAN AI never pretends an
                unreachable or unauthenticated model is connected.
              </p>
              <button
                onClick={handleTestModel}
                disabled={testing}
                className="px-4 py-2.5 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold disabled:opacity-50"
              >
                {testing ? 'Testing Connection...' : 'Run Live Connection Test'}
              </button>
              {testResult && (
                <div className="p-4 rounded-xl border border-slate-800 bg-[#050811] space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-slate-100">{testResult.label}</span>
                    <span className="font-mono text-sky-400">{testResult.healthStatus}</span>
                  </div>
                  {testResult.lastLatencyMs !== undefined && (
                    <p className="font-mono text-slate-400">
                      Latency: {testResult.lastLatencyMs} ms
                    </p>
                  )}
                  {testResult.lastError && (
                    <p className="text-amber-300">{testResult.lastError}</p>
                  )}
                </div>
              )}
            </div>
          )}

          {step === 6 && (
            <div className="space-y-3">
              <p className="text-slate-100 font-medium">
                Android Floating Bubble (`SYSTEM_ALERT_WINDOW`)
              </p>
              <p>
                On Android 16, the companion APK uses a foreground overlay service (`FurquanFloatingService`)
                with a persistent notification so you can summon the holographic bubble over any app.
              </p>
              <div className="p-3.5 rounded-xl border border-slate-800 bg-[#050811] space-y-1 text-slate-400">
                <p>1. Open Android Settings → Apps → Special App Access → Display over other apps.</p>
                <p>2. Allow FURQUAN AI, and exempt it from aggressive battery restriction if you want persistent background availability.</p>
              </div>
              <label className="flex items-center gap-2.5 cursor-pointer pt-1">
                <input
                  type="checkbox"
                  checked={overlayAck}
                  onChange={(e) => setOverlayAck(e.target.checked)}
                  className="accent-sky-500"
                />
                <span className="text-slate-200">
                  I understand how Android overlay & persistent foreground notifications work
                </span>
              </label>
            </div>
          )}

          {step === 7 && (
            <div className="space-y-4">
              <p>
                Grant optional microphone access for Hindi, English, and Hinglish voice commands, or
                keep voice disabled for text-only control.
              </p>
              <div className="flex flex-wrap items-center gap-3">
                <button
                  onClick={handleTestMic}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold"
                >
                  <Mic className="w-4 h-4" />
                  Test Microphone Access
                </button>
                <span className="font-mono text-slate-300">
                  Status: {micTested === 'granted' ? 'Granted' : micTested === 'denied' ? 'Unavailable / Denied' : 'Untested'}
                </span>
              </div>
              <label className="flex items-center gap-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={voiceEnabled}
                  onChange={(e) => setVoiceEnabled(e.target.checked)}
                  className="accent-sky-500"
                />
                <span className="text-slate-200">Enable spoken voice replies</span>
              </label>
            </div>
          )}

          {step === 8 && (
            <div className="space-y-3">
              <div className="flex items-center gap-2 text-slate-100 font-medium">
                <ShieldCheck className="w-4 h-4 text-sky-400" />
                Optional Desktop & Android Accessibility Consent
              </div>
              <p>
                Automated screen interaction, file deletion, software installation, and cross-device
                execution always remain strictly confirmation-gated. Enabling optional accessibility
                consent simply prepares native UI helper triggers inside the Windows/Android clients.
              </p>
              <label className="flex items-start gap-3 p-3.5 rounded-xl border border-slate-800 bg-[#050811] cursor-pointer">
                <input
                  type="checkbox"
                  checked={accessibilityOptIn}
                  onChange={(e) => setAccessibilityOptIn(e.target.checked)}
                  className="mt-0.5 accent-sky-500"
                />
                <span>
                  <span className="block text-slate-100 font-medium">
                    Opt-in to native accessibility automation helpers (Optional)
                  </span>
                  <span className="text-slate-400">
                    Leave unchecked if you only want chat, workspace files, coding, and web research.
                  </span>
                </span>
              </label>
            </div>
          )}

          {step === 9 && (
            <div className="space-y-4">
              <label className="flex items-center gap-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={floatingEnabled}
                  onChange={(e) => setFloatingEnabled(e.target.checked)}
                  className="accent-sky-500"
                />
                <span className="text-slate-100 font-medium">
                  Show Floating Always-On-Top Holographic Assistant
                </span>
              </label>

              <div>
                <label className="block text-slate-300 mb-1.5">Bubble Size</label>
                <div className="flex gap-2">
                  {(['compact', 'standard', 'large'] as const).map((sz) => (
                    <button
                      key={sz}
                      onClick={() => setFloatingSize(sz)}
                      className={`px-3 py-1.5 rounded-lg border capitalize ${
                        floatingSize === sz
                          ? 'border-sky-500 bg-sky-500/20 text-sky-300'
                          : 'border-slate-800 bg-[#050811] text-slate-300'
                      }`}
                    >
                      {sz}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-slate-300 mb-1">
                  Panel & Orb Opacity ({Math.round(floatingOpacity * 100)}%)
                </label>
                <input
                  type="range"
                  min={0.6}
                  max={1}
                  step={0.05}
                  value={floatingOpacity}
                  onChange={(e) => setFloatingOpacity(Number(e.target.value))}
                  className="w-full accent-sky-500"
                />
              </div>
            </div>
          )}

          {step === 10 && (
            <div className="space-y-3">
              <div className="flex items-center gap-2 text-emerald-400 font-semibold text-sm">
                <CheckCircle2 className="w-5 h-5" />
                FURQUAN AI Configuration Ready
              </div>
              <div className="p-4 rounded-xl border border-slate-800 bg-[#050811] space-y-1.5 font-mono text-[11px]">
                <div>Voice Language: {voiceLanguage}</div>
                <div>Offline Mode: {offlineMode ? 'Enabled (Local Only)' : 'Local-first Auto'}</div>
                <div>Active Config ID: {savedConfigId}</div>
                <div>Floating Bubble: {floatingEnabled ? `${floatingSize} (${Math.round(floatingOpacity * 100)}%)` : 'Hidden'}</div>
                <div>Encrypted Vault: AES-256-GCM (No device sync)</div>
              </div>
              <p className="text-slate-400">
                Click Finish & Save to persist your setup. This wizard will not auto-open again, and
                you can re-open it anytime from Privacy or Models.
              </p>
            </div>
          )}
        </div>

        {/* Footer Controls */}
        <div className="px-6 py-4 border-t border-slate-800/80 flex items-center justify-between gap-3 bg-[#050811]">
          <button
            onClick={() => setStep((s) => Math.max(1, s - 1))}
            disabled={step === 1}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-800 text-slate-300 hover:bg-slate-800 disabled:opacity-40"
          >
            <ChevronLeft className="w-4 h-4" />
            Back
          </button>

          <div className="flex items-center gap-2">
            {step < 10 && (
              <button
                onClick={() => setStep((s) => Math.min(10, s + 1))}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs rounded-lg text-slate-400 hover:text-slate-200"
              >
                <SkipForward className="w-3.5 h-3.5" />
                Skip
              </button>
            )}

            {step < 10 ? (
              <button
                onClick={() => setStep((s) => Math.min(10, s + 1))}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950"
              >
                Next
                <ChevronRight className="w-4 h-4" />
              </button>
            ) : (
              <button
                onClick={handleFinish}
                className="inline-flex items-center gap-1.5 px-5 py-2 text-xs font-semibold rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950"
              >
                Finish & Save
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
