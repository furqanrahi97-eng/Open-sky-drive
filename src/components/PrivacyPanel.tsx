import { useState } from 'react';
import { Download, KeyRound, Lock, Search, ShieldCheck, Trash2 } from 'lucide-react';
import type {
  AuditLogEntry,
  MemoryItem,
  UserPreferences,
} from '../../shared/types.ts';

export function PrivacyPanel({
  preferences,
  memory,
  auditLogs,
  privacyStatus,
  onUpdatePreferences,
  onRefreshMemory,
  onPurgeVault,
  onOpenWizard,
  onNotify,
}: {
  preferences: UserPreferences;
  memory: MemoryItem[];
  auditLogs: AuditLogEntry[];
  privacyStatus: {
    vaultEncryption: string;
    persistentVaultKeyConfigured: boolean;
    storedKeyCount: number;
    keysSyncedToDevices: boolean;
  };
  onUpdatePreferences: (patch: Partial<UserPreferences>) => Promise<void>;
  onRefreshMemory: (query?: string) => Promise<void>;
  onPurgeVault: () => Promise<void>;
  onOpenWizard: () => void;
  onNotify: (msg: string) => void;
}) {
  const [searchQuery, setSearchQuery] = useState('');
  const [memKey, setMemKey] = useState('');
  const [memVal, setMemVal] = useState('');

  const handleAddMemory = async () => {
    if (!memKey.trim() || !memVal.trim()) return;
    const res = await fetch('/api/memory', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ category: 'preference', key: memKey.trim(), value: memVal.trim() }),
    });
    if (res.ok) {
      setMemKey('');
      setMemVal('');
      onRefreshMemory(searchQuery);
    }
  };

  const handleDeleteMemory = async (id: string) => {
    await fetch(`/api/memory/${encodeURIComponent(id)}`, { method: 'DELETE' });
    onRefreshMemory(searchQuery);
  };

  const handleClearMemory = async () => {
    await fetch('/api/memory/clear', { method: 'POST' });
    onRefreshMemory('');
    onNotify('Cleared stored memory and conversation logs.');
  };

  const handleExport = async () => {
    const res = await fetch('/api/memory/export');
    const data = await res.json();
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `furquan-privacy-export-${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      {/* Security & Encrypted Credential Vault Dashboard */}
      <div className="border border-slate-800/80 bg-[#0B1120] rounded-xl p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-100 flex items-center gap-2">
              <Lock className="w-4 h-4 text-sky-400" />
              Security, Credential Vault & Privacy Controls
            </h2>
            <p className="text-xs text-slate-400 mt-1">
              API keys are encrypted on the server SQLite vault and are never synced to paired Android or Windows devices.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={onOpenWizard}
              className="px-3.5 py-2 text-xs font-medium rounded-lg border border-sky-500/40 text-sky-300 hover:bg-sky-500/10 whitespace-nowrap"
            >
              Re-open Setup Wizard
            </button>
            <button
              onClick={onPurgeVault}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-red-900/60 hover:bg-red-950/40 text-red-300 whitespace-nowrap"
            >
              <KeyRound className="w-3.5 h-3.5" />
              Purge Saved Keys ({privacyStatus.storedKeyCount})
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
          <div className="p-4 rounded-xl bg-[#050811] border border-slate-800 space-y-1.5">
            <p className="font-semibold text-slate-100">Credential Vault</p>
            <p className="text-slate-300 font-mono">Cipher: {privacyStatus.vaultEncryption}</p>
            <p className="text-slate-400">
              Stored API Keys: <span className="font-mono tabular-nums">{privacyStatus.storedKeyCount}</span>
            </p>
            <p className="text-slate-500">
              {privacyStatus.persistentVaultKeyConfigured
                ? 'FURQUAN_VAULT_SECRET active for multi-restart persistence.'
                : 'Using ephemeral in-memory vault key. Set FURQUAN_VAULT_SECRET in Secrets to persist saved keys across server restarts.'}
            </p>
          </div>

          <div className="p-4 rounded-xl bg-[#050811] border border-slate-800 space-y-2.5">
            <p className="font-semibold text-slate-100">Assistant Permissions</p>
            <label className="flex items-center justify-between gap-2 cursor-pointer text-slate-300">
              <span>Floating Assistant Overlay</span>
              <input
                type="checkbox"
                checked={preferences.floatingEnabled}
                onChange={(e) => onUpdatePreferences({ floatingEnabled: e.target.checked })}
                className="accent-sky-500"
              />
            </label>
            <label className="flex items-center justify-between gap-2 cursor-pointer text-slate-300">
              <span>Voice Interaction</span>
              <input
                type="checkbox"
                checked={preferences.voiceEnabled}
                onChange={(e) => onUpdatePreferences({ voiceEnabled: e.target.checked })}
                className="accent-sky-500"
              />
            </label>
            <label className="flex items-center justify-between gap-2 cursor-pointer text-slate-300">
              <span>Optional Accessibility Opt-In</span>
              <input
                type="checkbox"
                checked={preferences.accessibilityOptIn}
                onChange={(e) => onUpdatePreferences({ accessibilityOptIn: e.target.checked })}
                className="accent-sky-500"
              />
            </label>
          </div>

          <div className="p-4 rounded-xl bg-[#050811] border border-slate-800 space-y-2.5">
            <p className="font-semibold text-slate-100">Network & Floating Size</p>
            <label className="flex items-center justify-between gap-2 cursor-pointer text-slate-300">
              <span>Strict Offline Mode</span>
              <input
                type="checkbox"
                checked={preferences.offlineMode}
                onChange={(e) => onUpdatePreferences({ offlineMode: e.target.checked })}
                className="accent-sky-500"
              />
            </label>
            <label className="flex items-center justify-between gap-2 cursor-pointer text-slate-300">
              <span>Persistent Memory</span>
              <input
                type="checkbox"
                checked={preferences.memoryEnabled}
                onChange={(e) => onUpdatePreferences({ memoryEnabled: e.target.checked })}
                className="accent-sky-500"
              />
            </label>
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-300">Orb Size</span>
              <select
                value={preferences.floatingSize}
                onChange={(e) =>
                  onUpdatePreferences({
                    floatingSize: e.target.value as UserPreferences['floatingSize'],
                  })
                }
                className="px-2 py-1 rounded bg-[#0B1120] border border-slate-700 text-slate-100"
              >
                <option value="compact">Compact</option>
                <option value="standard">Standard</option>
                <option value="large">Large</option>
              </select>
            </div>
          </div>
        </div>
      </div>

      {/* Persistent Memory Controls */}
      <div className="border border-slate-800/80 bg-[#0B1120] rounded-xl p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <h3 className="text-sm font-semibold text-slate-100">
            Memory & Data Deletion Controls
          </h3>
          <div className="flex items-center gap-2">
            <button
              onClick={handleExport}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-700 hover:bg-slate-800 text-slate-200"
            >
              <Download className="w-3.5 h-3.5" />
              Export Data
            </button>
            <button
              onClick={handleClearMemory}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-red-900/60 hover:bg-red-950/40 text-red-300"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Delete All Memory
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
          <div className="flex gap-2">
            <input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search stored memory..."
              className="flex-1 px-3 py-2 rounded-lg bg-[#050811] border border-slate-800 text-slate-100"
            />
            <button
              onClick={() => onRefreshMemory(searchQuery)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-700 text-slate-200"
            >
              <Search className="w-3.5 h-3.5" />
              Search
            </button>
          </div>
          <div className="flex gap-2">
            <input
              value={memKey}
              onChange={(e) => setMemKey(e.target.value)}
              placeholder="Preference key"
              className="w-32 px-3 py-2 rounded-lg bg-[#050811] border border-slate-800 text-slate-100"
            />
            <input
              value={memVal}
              onChange={(e) => setMemVal(e.target.value)}
              placeholder="Value (secrets automatically redacted)"
              className="flex-1 px-3 py-2 rounded-lg bg-[#050811] border border-slate-800 text-slate-100"
            />
            <button
              onClick={handleAddMemory}
              className="px-3 py-2 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-medium"
            >
              Save
            </button>
          </div>
        </div>

        <div className="divide-y divide-slate-800/70">
          {memory.length === 0 ? (
            <p className="py-3 text-xs text-slate-400">No memory entries stored.</p>
          ) : (
            memory.map((m) => (
              <div key={m.id} className="py-2.5 flex items-center justify-between gap-4 text-xs">
                <div className="min-w-0">
                  <span className="font-mono text-sky-400 mr-2">{m.category}</span>
                  <span className="font-medium text-slate-100 mr-2">{m.key}:</span>
                  <span className="text-slate-300">{m.value}</span>
                </div>
                <button
                  onClick={() => handleDeleteMemory(m.id)}
                  className="p-1 text-slate-500 hover:text-red-400"
                  aria-label="Delete memory item"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))
          )}
        </div>
      </div>

      {/* Audit Log */}
      <div className="border border-slate-800/80 bg-[#0B1120] rounded-xl p-6 space-y-4">
        <div className="flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-sky-400" />
          <h3 className="text-sm font-semibold text-slate-100">Redacted Security & Permission Log</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-800 text-slate-400">
              <tr>
                <th className="py-2 pr-4 font-medium">Time</th>
                <th className="py-2 pr-4 font-medium">Actor</th>
                <th className="py-2 pr-4 font-medium">Action</th>
                <th className="py-2 pr-4 font-medium">Decision</th>
                <th className="py-2 font-medium">Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {auditLogs.slice(0, 20).map((log) => (
                <tr key={log.id}>
                  <td className="py-2 pr-4 font-mono tabular-nums text-slate-400 whitespace-nowrap">
                    {new Date(log.createdAt).toLocaleTimeString()}
                  </td>
                  <td className="py-2 pr-4 font-mono text-slate-200">{log.actorDevice}</td>
                  <td className="py-2 pr-4 font-mono text-slate-300">{log.action}</td>
                  <td className="py-2 pr-4">
                    <span
                      className={
                        log.decision === 'allowed'
                          ? 'text-emerald-400'
                          : log.decision === 'pending'
                          ? 'text-amber-400'
                          : 'text-red-400'
                      }
                    >
                      {log.decision}
                    </span>
                  </td>
                  <td className="py-2 text-slate-300">{log.details}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
