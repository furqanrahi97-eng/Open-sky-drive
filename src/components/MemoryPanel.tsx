import { useState } from 'react';
import { Cpu, Download, Search, Trash2 } from 'lucide-react';
import type { MemoryItem, ModelProviderStatus, UserPreferences } from '../../shared/types.ts';

export function MemoryPanel({
  preferences,
  providerStatus,
  memory,
  onUpdatePreferences,
  onRefreshMemory,
}: {
  preferences: UserPreferences;
  providerStatus: ModelProviderStatus;
  memory: MemoryItem[];
  onUpdatePreferences: (patch: Partial<UserPreferences>) => Promise<void>;
  onRefreshMemory: (query?: string) => Promise<void>;
}) {
  const [searchQuery, setSearchQuery] = useState('');
  const [memKey, setMemKey] = useState('');
  const [memVal, setMemVal] = useState('');
  const [memCategory, setMemCategory] = useState<MemoryItem['category']>('preference');
  const [ollamaModelInput, setOllamaModelInput] = useState(preferences.preferredOllamaModel);

  const handleSearch = () => {
    onRefreshMemory(searchQuery);
  };

  const handleAddMemory = async () => {
    if (!memKey.trim() || !memVal.trim()) return;
    const res = await fetch('/api/memory', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ category: memCategory, key: memKey.trim(), value: memVal.trim() }),
    });
    if (res.ok) {
      setMemKey('');
      setMemVal('');
      onRefreshMemory(searchQuery);
    }
  };

  const handleDelete = async (id: string) => {
    await fetch(`/api/memory/${encodeURIComponent(id)}`, { method: 'DELETE' });
    onRefreshMemory(searchQuery);
  };

  const handleClearAll = async () => {
    await fetch('/api/memory/clear', { method: 'POST' });
    onRefreshMemory('');
  };

  const handleExport = async () => {
    const res = await fetch('/api/memory/export');
    const data = await res.json();
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `furquan-memory-${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <div className="border border-slate-800/80 bg-[#0B1120] rounded-xl p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <Cpu className="w-4 h-4 text-sky-400" />
            <h2 className="text-base font-semibold text-slate-100">
              AI Model Router & Local Ollama Engine
            </h2>
          </div>
          <span className="text-xs font-mono text-sky-300">{providerStatus.activeProvider}</span>
        </div>

        <p className="text-xs text-slate-300 leading-relaxed">{providerStatus.notice}</p>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
          <div className="p-4 rounded-xl bg-[#050811] border border-slate-800 space-y-1.5">
            <p className="font-semibold text-slate-100">1. Local Ollama (8 GB RAM Profile)</p>
            <p className="text-slate-400">
              Endpoint: <span className="font-mono">{providerStatus.ollama.baseUrl}</span>
            </p>
            <p className="text-slate-400">
              Status: {providerStatus.ollama.reachable ? 'Reachable' : 'Not detected locally'}
            </p>
            <p className="text-slate-500">{providerStatus.ollama.ramBudgetNote}</p>
          </div>

          <div className="p-4 rounded-xl bg-[#050811] border border-slate-800 space-y-1.5">
            <p className="font-semibold text-slate-100">2. Server Gemini Adapter</p>
            <p className="text-slate-400">Model: {providerStatus.gemini.model}</p>
            <p className="text-slate-400">
              Status: {providerStatus.gemini.configured ? 'Configured on server' : 'Optional (not required)'}
            </p>
            <p className="text-slate-500">Never exposed to browser bundles or stored in memory.</p>
          </div>

          <div className="p-4 rounded-xl bg-[#050811] border border-slate-800 space-y-3">
            <p className="font-semibold text-slate-100">3. Routing & Offline Controls</p>
            <label className="flex items-center justify-between gap-2 cursor-pointer">
              <span className="text-slate-300">Strict Offline Mode</span>
              <input
                type="checkbox"
                checked={preferences.offlineMode}
                onChange={(e) => onUpdatePreferences({ offlineMode: e.target.checked })}
                className="accent-sky-500 w-4 h-4"
              />
            </label>
            <select
              value={preferences.preferredProvider}
              onChange={(e) =>
                onUpdatePreferences({
                  preferredProvider: e.target.value as UserPreferences['preferredProvider'],
                })
              }
              className="w-full px-2.5 py-1.5 rounded-lg bg-[#0B1120] border border-slate-700 text-slate-100"
            >
              <option value="auto">Auto (Local Ollama first)</option>
              <option value="ollama">Local Ollama Only</option>
              <option value="gemini">Server Gemini Adapter</option>
            </select>
            <div className="flex gap-1.5">
              <input
                value={ollamaModelInput}
                onChange={(e) => setOllamaModelInput(e.target.value)}
                className="flex-1 px-2.5 py-1.5 rounded-lg bg-[#0B1120] border border-slate-700 text-slate-100 font-mono"
                placeholder="qwen2.5:3b"
              />
              <button
                onClick={() => onUpdatePreferences({ preferredOllamaModel: ollamaModelInput })}
                className="px-2.5 py-1.5 rounded-lg bg-sky-500 text-slate-950 font-medium"
              >
                Set
              </button>
            </div>
          </div>
        </div>
      </div>

      <div className="border border-slate-800/80 bg-[#0B1120] rounded-xl p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h3 className="text-base font-semibold text-slate-100">Persistent SQLite Memory</h3>
            <p className="text-xs text-slate-400 mt-1">
              Secrets and passwords are automatically redacted. Toggle memory off anytime.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={preferences.memoryEnabled}
                onChange={(e) => onUpdatePreferences({ memoryEnabled: e.target.checked })}
                className="accent-sky-500 w-4 h-4"
              />
              Memory Enabled
            </label>
            <button
              onClick={handleExport}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-700 hover:bg-slate-800 text-slate-200"
            >
              <Download className="w-3.5 h-3.5" />
              Export JSON
            </button>
            <button
              onClick={handleClearAll}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-red-900/60 hover:bg-red-950/40 text-red-300"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Clear Memory
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="flex gap-2">
            <input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search memory..."
              className="flex-1 px-3 py-2 text-xs rounded-lg bg-[#050811] border border-slate-800 text-slate-100"
            />
            <button
              onClick={handleSearch}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-700 hover:bg-slate-800 text-slate-200"
            >
              <Search className="w-3.5 h-3.5" />
              Search
            </button>
          </div>

          <div className="flex gap-2">
            <select
              value={memCategory}
              onChange={(e) => setMemCategory(e.target.value as MemoryItem['category'])}
              className="px-2.5 py-2 text-xs rounded-lg bg-[#050811] border border-slate-800 text-slate-100"
            >
              <option value="preference">preference</option>
              <option value="project">project</option>
              <option value="session">session</option>
              <option value="device">device</option>
            </select>
            <input
              value={memKey}
              onChange={(e) => setMemKey(e.target.value)}
              placeholder="Key"
              className="w-28 px-2.5 py-2 text-xs rounded-lg bg-[#050811] border border-slate-800 text-slate-100"
            />
            <input
              value={memVal}
              onChange={(e) => setMemVal(e.target.value)}
              placeholder="Value"
              className="flex-1 px-2.5 py-2 text-xs rounded-lg bg-[#050811] border border-slate-800 text-slate-100"
            />
            <button
              onClick={handleAddMemory}
              className="px-3 py-2 text-xs font-medium rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950"
            >
              Save
            </button>
          </div>
        </div>

        <div className="divide-y divide-slate-800/70">
          {memory.length === 0 ? (
            <p className="py-4 text-xs text-slate-400">No stored memory entries match your search.</p>
          ) : (
            memory.map((item) => (
              <div key={item.id} className="py-3 flex items-center justify-between gap-4 text-xs">
                <div className="min-w-0">
                  <span className="font-mono text-sky-400 mr-2">{item.category}</span>
                  <span className="font-medium text-slate-100 mr-2">{item.key}:</span>
                  <span className="text-slate-300">{item.value}</span>
                </div>
                <button
                  onClick={() => handleDelete(item.id)}
                  className="p-1.5 text-slate-500 hover:text-red-400 shrink-0"
                  aria-label="Delete memory entry"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
