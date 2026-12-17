import { useRef, useState } from 'react';
import {
  Activity,
  Download,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Upload,
} from 'lucide-react';
import type {
  ModelCapability,
  ModelConfig,
  ProviderPluginId,
  ProviderPluginMetadata,
  UsageSummary,
  UserPreferences,
} from '../../shared/types.ts';

const TIER_LABEL: Record<ModelConfig['pricingTier'], string> = {
  free_local: 'Free · Local Hardware',
  free_tier_limited: 'Free Tier (Quota Limited)',
  paid_api: 'Paid API (User Key)',
};

const HEALTH_COLOR: Record<ModelConfig['healthStatus'], string> = {
  connected: 'text-emerald-400',
  unreachable: 'text-red-400',
  auth_error: 'text-amber-400',
  unsupported: 'text-amber-300',
  untested: 'text-slate-400',
};

export function ModelMarketplacePanel({
  plugins,
  configs,
  usageSummary,
  preferences,
  onConfigsChanged,
  onUpdatePreferences,
  onNotify,
}: {
  plugins: ProviderPluginMetadata[];
  configs: ModelConfig[];
  usageSummary: UsageSummary;
  preferences: UserPreferences;
  onConfigsChanged: (configs: ModelConfig[]) => void;
  onUpdatePreferences: (patch: Partial<UserPreferences>) => Promise<void>;
  onNotify: (msg: string) => void;
}) {
  const [filter, setFilter] = useState<'all' | 'free_local' | 'cloud'>('all');
  const [testingId, setTestingId] = useState<string | null>(null);

  // Add / Custom provider state
  const [providerId, setProviderId] = useState<ProviderPluginId>('openai');
  const [label, setLabel] = useState('OpenAI GPT-4o mini');
  const [modelId, setModelId] = useState('gpt-4o-mini');
  const [baseUrl, setBaseUrl] = useState('https://api.openai.com/v1');
  const [apiKey, setApiKey] = useState('');
  const [isLocal, setIsLocal] = useState(false);
  const [capabilities, setCapabilities] = useState<ModelCapability[]>(['text', 'vision', 'document', 'streaming']);
  const [saving, setSaving] = useState(false);
  const importInputRef = useRef<HTMLInputElement | null>(null);

  const selectedPlugin = plugins.find((p) => p.id === providerId) || plugins[0];

  const handleSelectPlugin = (nextId: ProviderPluginId) => {
    setProviderId(nextId);
    const p = plugins.find((item) => item.id === nextId);
    if (!p) return;
    const firstModel = p.suggestedModels[0];
    setBaseUrl(p.defaultBaseUrl);
    setModelId(firstModel?.id || '');
    setLabel(`${p.displayName}${firstModel ? ` · ${firstModel.label}` : ''}`);
    setIsLocal(p.isLocal);
    setCapabilities(firstModel?.capabilities || p.supportedCapabilities);
  };

  const handleAddConfig = async () => {
    if (!modelId.trim() || !baseUrl.trim()) {
      onNotify('Model ID and Base URL are required.');
      return;
    }
    setSaving(true);
    try {
      const suggestion = selectedPlugin?.suggestedModels.find((m) => m.id === modelId.trim());
      const res = await fetch('/api/models/configs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          providerId,
          label: label.trim() || `${providerId} ${modelId}`,
          modelId: modelId.trim(),
          baseUrl: baseUrl.trim(),
          apiKey: apiKey.trim() || undefined,
          isLocal,
          pricingTier: suggestion?.pricingTier || selectedPlugin?.pricingTier || 'paid_api',
          capabilities,
          inputCostPer1M: suggestion?.inputCostPer1M ?? 0,
          outputCostPer1M: suggestion?.outputCostPer1M ?? 0,
        }),
      });
      const data = await res.json();
      if (res.ok) {
        setApiKey('');
        onConfigsChanged(data.configs);
        onNotify(`Saved "${data.config.label}" cleanly.`);
      } else {
        onNotify(data.error || 'Failed to save provider');
      }
    } finally {
      setSaving(false);
    }
  };

  const handleTestConnection = async (id: string) => {
    setTestingId(id);
    try {
      const res = await fetch(`/api/models/configs/${encodeURIComponent(id)}/test`, {
        method: 'POST',
      });
      const data = await res.json();
      if (res.ok && data.config) {
        onConfigsChanged(configs.map((c) => (c.id === id ? data.config : c)));
        onNotify(
          `${data.config.label}: ${data.config.healthStatus}${
            data.config.lastLatencyMs ? ` (${data.config.lastLatencyMs} ms)` : ''
          }`
        );
      }
    } finally {
      setTestingId(null);
    }
  };

  const handleDeleteConfig = async (id: string) => {
    const res = await fetch(`/api/models/configs/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
    const data = await res.json();
    if (res.ok) onConfigsChanged(data.configs);
  };

  const handleExportConfigs = async () => {
    const res = await fetch('/api/models/export');
    const data = await res.json();
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `furquan-model-configs-${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
    onNotify('Exported model configurations (API keys excluded for security).');
  };

  const handleImportConfigs = async (file: File) => {
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const res = await fetch('/api/models/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(parsed),
      });
      const data = await res.json();
      if (res.ok) {
        onConfigsChanged(data.configs);
        onNotify(`Imported ${data.importedCount} provider configurations.`);
      } else {
        onNotify(data.error || 'Import failed');
      }
    } catch {
      onNotify('Invalid JSON configuration file.');
    }
  };

  const filteredConfigs = configs.filter((c) => {
    if (filter === 'free_local') return c.isLocal || c.pricingTier === 'free_local';
    if (filter === 'cloud') return !c.isLocal;
    return true;
  });

  const allCaps: ModelCapability[] = ['text', 'vision', 'document', 'audio', 'streaming'];

  return (
    <div className="space-y-6">
      {/* Header Controls & Routing Priority */}
      <div className="border border-slate-800/80 bg-[#0B1120] rounded-xl p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-100">
              Universal AI Model Manager & Marketplace
            </h2>
            <p className="text-xs text-slate-400 mt-1">
              Plugin-based routing across local Ollama/LM Studio, Gemini, OpenAI, Claude, DeepSeek, Groq, OpenRouter, Hugging Face, and custom OpenAI-compatible endpoints.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={handleExportConfigs}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-700 hover:bg-slate-800 text-slate-200 whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              Export Configs
            </button>
            <button
              onClick={() => importInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-700 hover:bg-slate-800 text-slate-200 whitespace-nowrap"
            >
              <Upload className="w-3.5 h-3.5" />
              Import Configs
            </button>
            <input
              ref={importInputRef}
              type="file"
              accept=".json"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) handleImportConfigs(file);
                e.target.value = '';
              }}
            />
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-2 border-t border-slate-800/80 text-xs">
          <div className="space-y-1.5">
            <label className="text-slate-400 block">Primary Active Model</label>
            <select
              value={preferences.activeConfigId}
              onChange={(e) => onUpdatePreferences({ activeConfigId: e.target.value })}
              className="w-full px-3 py-2 rounded-lg bg-[#050811] border border-slate-800 text-slate-100"
            >
              {configs.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label} ({c.modelId})
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1.5">
            <label className="text-slate-400 block">Automatic Fallback Model</label>
            <select
              value={preferences.fallbackConfigId}
              onChange={(e) => onUpdatePreferences({ fallbackConfigId: e.target.value })}
              className="w-full px-3 py-2 rounded-lg bg-[#050811] border border-slate-800 text-slate-100"
            >
              <option value="">None</option>
              {configs.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label} ({c.modelId})
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1.5">
            <label className="text-slate-400 block">Routing Priority</label>
            <select
              value={preferences.preferredProvider}
              onChange={(e) => onUpdatePreferences({ preferredProvider: e.target.value })}
              className="w-full px-3 py-2 rounded-lg bg-[#050811] border border-slate-800 text-slate-100"
            >
              <option value="auto">Local-first Auto (Ollama / LM Studio, then cloud)</option>
              <option value="selected">Always use Primary Selected Model first</option>
            </select>
          </div>
        </div>
      </div>

      {/* Add Provider / Custom Endpoint Form */}
      <div className="border border-slate-800/80 bg-[#0B1120] rounded-xl p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
            <Plus className="w-4 h-4 text-sky-400" />
            Connect AI Provider or Custom Endpoint
          </h3>
          <span className="text-xs text-slate-400">
            <ShieldCheck className="w-3.5 h-3.5 inline mr-1 text-emerald-400" />
            API keys encrypted via AES-256-GCM in server SQLite vault
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          <div className="space-y-1">
            <label className="text-slate-400 block">Provider Plugin</label>
            <select
              value={providerId}
              onChange={(e) => handleSelectPlugin(e.target.value as ProviderPluginId)}
              className="w-full px-3 py-2 rounded-lg bg-[#050811] border border-slate-800 text-slate-100"
            >
              {plugins.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.displayName}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1">
            <label className="text-slate-400 block">Model ID</label>
            <input
              value={modelId}
              onChange={(e) => setModelId(e.target.value)}
              placeholder="e.g. gpt-4o-mini or qwen2.5:3b"
              className="w-full px-3 py-2 rounded-lg bg-[#050811] border border-slate-800 text-slate-100 font-mono"
            />
          </div>

          <div className="space-y-1">
            <label className="text-slate-400 block">Endpoint Base URL</label>
            <input
              value={baseUrl}
              onChange={(e) => setBaseUrl(e.target.value)}
              placeholder="https://api.openai.com/v1"
              className="w-full px-3 py-2 rounded-lg bg-[#050811] border border-slate-800 text-slate-100 font-mono"
            />
          </div>

          <div className="space-y-1">
            <label className="text-slate-400 block">
              API Key {selectedPlugin?.requiresApiKey ? '(Stored Encrypted)' : '(Optional)'}
            </label>
            <input
              type="password"
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              placeholder={selectedPlugin?.requiresApiKey ? 'Paste provider API key' : 'Not required for local'}
              className="w-full px-3 py-2 rounded-lg bg-[#050811] border border-slate-800 text-slate-100 font-mono"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4 pt-1 text-xs">
          <div className="flex flex-wrap items-center gap-4">
            <input
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder="Configuration display label"
              className="px-3 py-1.5 rounded-lg bg-[#050811] border border-slate-800 text-slate-100 w-60"
            />
            <label className="inline-flex items-center gap-2 text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={isLocal}
                onChange={(e) => setIsLocal(e.target.checked)}
                className="accent-sky-500"
              />
              Local Server (127.0.0.1 permitted)
            </label>
            <div className="flex flex-wrap items-center gap-2">
              {allCaps.map((cap) => (
                <label key={cap} className="inline-flex items-center gap-1 text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={capabilities.includes(cap)}
                    onChange={(e) =>
                      setCapabilities((prev) =>
                        e.target.checked ? [...prev, cap] : prev.filter((x) => x !== cap)
                      )
                    }
                    className="accent-sky-500"
                  />
                  {cap}
                </label>
              ))}
            </div>
          </div>

          <button
            onClick={handleAddConfig}
            disabled={saving}
            className="px-4 py-2 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold whitespace-nowrap"
          >
            {saving ? 'Saving...' : 'Add Configuration'}
          </button>
        </div>

        {selectedPlugin?.setupHint && (
          <p className="text-xs text-slate-400">{selectedPlugin.setupHint}</p>
        )}
      </div>

      {/* Configured Models & Marketplace Filter */}
      <div className="border border-slate-800/80 bg-[#0B1120] rounded-xl p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <h3 className="text-sm font-semibold text-slate-100">
            Configured Providers & Model Comparison ({filteredConfigs.length})
          </h3>
          <div className="flex items-center gap-1 p-1 bg-[#050811] border border-slate-800 rounded-lg">
            <button
              onClick={() => setFilter('all')}
              className={`px-3 py-1 text-xs font-medium rounded-md transition-colors ${
                filter === 'all' ? 'bg-sky-500 text-slate-950' : 'text-slate-300 hover:text-white'
              }`}
            >
              All Models
            </button>
            <button
              onClick={() => setFilter('free_local')}
              className={`px-3 py-1 text-xs font-medium rounded-md transition-colors ${
                filter === 'free_local' ? 'bg-sky-500 text-slate-950' : 'text-slate-300 hover:text-white'
              }`}
            >
              Free & Local
            </button>
            <button
              onClick={() => setFilter('cloud')}
              className={`px-3 py-1 text-xs font-medium rounded-md transition-colors ${
                filter === 'cloud' ? 'bg-sky-500 text-slate-950' : 'text-slate-300 hover:text-white'
              }`}
            >
              Cloud APIs
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-800 text-slate-400">
              <tr>
                <th className="py-2.5 pr-4 font-medium">Configuration</th>
                <th className="py-2.5 pr-4 font-medium">Capabilities</th>
                <th className="py-2.5 pr-4 font-medium">Classification</th>
                <th className="py-2.5 pr-4 font-medium">Health</th>
                <th className="py-2.5 pr-4 font-medium text-right">Est. Cost / 1M</th>
                <th className="py-2.5 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {filteredConfigs.map((cfg) => (
                <tr key={cfg.id} className="hover:bg-slate-900/40">
                  <td className="py-3 pr-4">
                    <div className="font-medium text-slate-100">{cfg.label}</div>
                    <div className="text-slate-400 font-mono mt-0.5">
                      {cfg.providerId} · {cfg.modelId}
                      {cfg.maskedApiKey ? ` · key ${cfg.maskedApiKey}` : ''}
                    </div>
                    {cfg.lastError && (
                      <div className="text-amber-300 mt-1 max-w-md">{cfg.lastError}</div>
                    )}
                  </td>
                  <td className="py-3 pr-4 font-mono text-slate-300">
                    {cfg.capabilities.join(' · ')}
                  </td>
                  <td className="py-3 pr-4 text-slate-300">
                    {TIER_LABEL[cfg.pricingTier]}
                  </td>
                  <td className="py-3 pr-4">
                    <span className={`font-mono ${HEALTH_COLOR[cfg.healthStatus]}`}>
                      {cfg.healthStatus}
                    </span>
                    {cfg.lastLatencyMs !== undefined && (
                      <span className="text-slate-500 font-mono tabular-nums ml-2">
                        {cfg.lastLatencyMs} ms
                      </span>
                    )}
                  </td>
                  <td className="py-3 pr-4 text-right font-mono tabular-nums text-slate-300">
                    {cfg.isLocal ? '$0.00' : `$${cfg.inputCostPer1M.toFixed(2)} / $${cfg.outputCostPer1M.toFixed(2)}`}
                  </td>
                  <td className="py-3 text-right">
                    <div className="inline-flex items-center gap-2">
                      <button
                        onClick={() => handleTestConnection(cfg.id)}
                        disabled={testingId === cfg.id}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-slate-700 hover:bg-slate-800 text-slate-200 whitespace-nowrap"
                      >
                        <RefreshCw className={`w-3 h-3 ${testingId === cfg.id ? 'animate-spin' : ''}`} />
                        Test
                      </button>
                      <button
                        onClick={() => onUpdatePreferences({ activeConfigId: cfg.id })}
                        className={`px-2.5 py-1 rounded border whitespace-nowrap ${
                          preferences.activeConfigId === cfg.id
                            ? 'border-sky-500 bg-sky-500/15 text-sky-300'
                            : 'border-slate-700 hover:bg-slate-800 text-slate-200'
                        }`}
                      >
                        {preferences.activeConfigId === cfg.id ? 'Active' : 'Use'}
                      </button>
                      {!['local-ollama-default', 'local-lmstudio-default', 'server-gemini-default'].includes(cfg.id) && (
                        <button
                          onClick={() => handleDeleteConfig(cfg.id)}
                          className="p-1 text-slate-500 hover:text-red-400"
                          aria-label="Delete model config"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Token Usage & Estimated Cost Telemetry */}
      <div className="border border-slate-800/80 bg-[#0B1120] rounded-xl p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <h3 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
            <Activity className="w-4 h-4 text-sky-400" />
            Token Usage & Estimated Cost Ledger
          </h3>
          <div className="text-xs font-mono tabular-nums text-slate-300">
            Requests: {usageSummary.totalRequests} · Input: {usageSummary.totalTokensIn} · Output:{' '}
            {usageSummary.totalTokensOut} · Est. Cost: ${usageSummary.totalEstimatedCostUsd.toFixed(4)}
          </div>
        </div>

        {usageSummary.byProvider.length === 0 ? (
          <p className="text-xs text-slate-400">
            No model inference turns logged yet. Usage metrics update automatically per chat turn.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-800 text-slate-400">
                <tr>
                  <th className="py-2 pr-4 font-medium">Provider</th>
                  <th className="py-2 pr-4 font-medium">Model</th>
                  <th className="py-2 pr-4 font-medium text-right">Requests</th>
                  <th className="py-2 pr-4 font-medium text-right">Tokens In</th>
                  <th className="py-2 pr-4 font-medium text-right">Tokens Out</th>
                  <th className="py-2 font-medium text-right">Est. Cost (USD)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {usageSummary.byProvider.map((row) => (
                  <tr key={`${row.providerId}:${row.modelId}`}>
                    <td className="py-2 pr-4 font-mono text-slate-200">{row.providerId}</td>
                    <td className="py-2 pr-4 font-mono text-slate-300">{row.modelId}</td>
                    <td className="py-2 pr-4 text-right font-mono tabular-nums text-slate-200">{row.requests}</td>
                    <td className="py-2 pr-4 text-right font-mono tabular-nums text-slate-300">{row.tokensIn}</td>
                    <td className="py-2 pr-4 text-right font-mono tabular-nums text-slate-300">{row.tokensOut}</td>
                    <td className="py-2 text-right font-mono tabular-nums text-sky-300">
                      ${row.estimatedCostUsd.toFixed(4)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Supported Provider Directory */}
      <div className="border border-slate-800/80 bg-[#0B1120] rounded-xl p-6 space-y-4">
        <h3 className="text-sm font-semibold text-slate-100">
          Supported Provider Plugins ({plugins.length} Ecosystems)
        </h3>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
          {plugins.map((p) => (
            <div key={p.id} className="p-4 rounded-xl bg-[#050811] border border-slate-800 space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-slate-100">{p.displayName}</span>
                <span className="font-mono text-sky-400">{p.protocol}</span>
              </div>
              <p className="text-slate-400">
                {p.isLocal ? 'Local Host' : 'Remote HTTPS'} ·{' '}
                {p.requiresApiKey ? 'API Key Required' : 'No Key Required'}
              </p>
              <p className="text-slate-500 font-mono">{p.supportedCapabilities.join(' · ')}</p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
