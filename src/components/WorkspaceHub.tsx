import { useCallback, useEffect, useState } from 'react';
import {
  Archive,
  FileCode2,
  FileText,
  Folder,
  FolderPlus,
  Globe,
  Play,
  Plus,
  RefreshCw,
  Save,
  Trash2,
} from 'lucide-react';
import type { AgentDefinition, AuditLogEntry, WorkspaceFileEntry } from '../../shared/types.ts';
import { AgentsPanel } from './AgentsPanel.tsx';

export function WorkspaceHub({
  offlineMode,
  agents = [],
  auditLogs = [],
  onNotify,
}: {
  offlineMode: boolean;
  agents?: AgentDefinition[];
  auditLogs?: AuditLogEntry[];
  onNotify: (msg: string) => void;
}) {
  const [subTab, setSubTab] = useState<'files' | 'coding' | 'browser' | 'agents'>('files');
  const [currentDir, setCurrentDir] = useState('');
  const [files, setFiles] = useState<WorkspaceFileEntry[]>([]);
  const [selectedPath, setSelectedPath] = useState('projects/starter-automation/main.py');
  const [editorContent, setEditorContent] = useState('');
  const [fileHash, setFileHash] = useState('');
  const [newFileName, setNewFileName] = useState('');
  const [newFolderName, setNewFolderName] = useState('');
  const [deleteConfirmPath, setDeleteConfirmPath] = useState<string | null>(null);
  const [analysisText, setAnalysisText] = useState('');

  // Coding workspace state
  const [projectName, setProjectName] = useState('starter-automation');
  const [entryFile, setEntryFile] = useState('main.py');
  const [runAction, setRunAction] = useState<'python_run' | 'python_check' | 'node_run' | 'node_check'>('python_run');
  const [terminalOut, setTerminalOut] = useState('');
  const [gitInfo, setGitInfo] = useState<{ available: boolean; branch: string; files: string[] } | null>(null);
  const [newProjName, setNewProjName] = useState('');
  const [newProjTemplate, setNewProjTemplate] = useState<'python' | 'node' | 'web'>('python');

  // Browser research state
  const [researchUrl, setResearchUrl] = useState('https://example.com');
  const [researchResult, setResearchResult] = useState<{
    url: string;
    title: string;
    excerpt: string;
    links: string[];
    untrustedInputNotice: string;
  } | null>(null);
  const [researchError, setResearchError] = useState('');
  const [loading, setLoading] = useState(false);

  const loadFiles = useCallback(async (dir = currentDir) => {
    const res = await fetch(`/api/files?dir=${encodeURIComponent(dir)}`);
    const data = await res.json();
    if (res.ok) setFiles(data.files || []);
  }, [currentDir]);

  const openFile = useCallback(async (relPath: string) => {
    const res = await fetch(`/api/files/read?path=${encodeURIComponent(relPath)}`);
    const data = await res.json();
    if (res.ok) {
      setSelectedPath(data.path);
      setEditorContent(data.content);
      setFileHash(data.sha256);
    }
  }, []);

  useEffect(() => {
    loadFiles(currentDir);
  }, [currentDir, loadFiles]);

  useEffect(() => {
    openFile('projects/starter-automation/main.py');
    fetch('/api/coding/git')
      .then((r) => r.json())
      .then((d) => setGitInfo(d))
      .catch(() => {});
  }, [openFile]);

  const handleSaveFile = async () => {
    const res = await fetch('/api/files/write', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path: selectedPath, content: editorContent }),
    });
    const data = await res.json();
    if (res.ok) {
      setFileHash(data.sha256);
      loadFiles(currentDir);
      onNotify(`Saved ${data.path}`);
    } else {
      onNotify(data.error || 'Save failed');
    }
  };

  const handleCreateFile = async () => {
    if (!newFileName.trim()) return;
    const rel = currentDir ? `${currentDir}/${newFileName.trim()}` : newFileName.trim();
    const res = await fetch('/api/files/write', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path: rel, content: '' }),
    });
    if (res.ok) {
      setNewFileName('');
      loadFiles(currentDir);
      openFile(rel);
    }
  };

  const handleCreateFolder = async () => {
    if (!newFolderName.trim()) return;
    const rel = currentDir ? `${currentDir}/${newFolderName.trim()}` : newFolderName.trim();
    const res = await fetch('/api/files/folder', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path: rel }),
    });
    if (res.ok) {
      setNewFolderName('');
      loadFiles(currentDir);
    }
  };

  const handleZipSelected = async () => {
    if (!selectedPath) return;
    const outZip = `transfers/${selectedPath.replace(/[\\/]/g, '_')}.zip`;
    const res = await fetch('/api/files/zip', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ source: selectedPath, outZip }),
    });
    const data = await res.json();
    if (res.ok) {
      onNotify(`Archive created: ${data.zipPath} (${data.sha256.slice(0, 12)})`);
      loadFiles(currentDir);
    }
  };

  const handleAnalyzeDoc = async () => {
    if (!selectedPath) return;
    const res = await fetch('/api/files/analyze', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path: selectedPath }),
    });
    const data = await res.json();
    if (res.ok) {
      setAnalysisText(
        `${data.path} · ${data.lineCount} lines · ${data.wordCount} words · SHA-256 ${data.sha256.slice(0, 16)}`
      );
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteConfirmPath) return;
    const res = await fetch('/api/files/delete', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path: deleteConfirmPath, confirmed: true }),
    });
    if (res.ok) {
      onNotify(`Deleted ${deleteConfirmPath}`);
      setDeleteConfirmPath(null);
      loadFiles(currentDir);
    }
  };

  const handleRunProject = async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/coding/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ project: projectName, entryFile, action: runAction }),
      });
      const data = await res.json();
      setTerminalOut(
        `Exit Code: ${data.exitCode ?? 'err'}\n${data.stdout ? `STDOUT:\n${data.stdout}\n` : ''}${
          data.stderr || data.error ? `STDERR:\n${data.stderr || data.error}` : ''
        }`
      );
    } finally {
      setLoading(false);
    }
  };

  const handleCreateProject = async () => {
    if (!newProjName.trim()) return;
    const res = await fetch('/api/coding/create', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: newProjName.trim(), template: newProjTemplate }),
    });
    const data = await res.json();
    if (res.ok) {
      onNotify(`Created ${data.projectPath}`);
      setNewProjName('');
      loadFiles(currentDir);
    }
  };

  const handleResearch = async () => {
    setResearchError('');
    setResearchResult(null);
    setLoading(true);
    try {
      const res = await fetch('/api/browser/research', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: researchUrl }),
      });
      const data = await res.json();
      if (!res.ok) {
        setResearchError(data.error || 'Research request failed');
      } else {
        setResearchResult(data);
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800/80 pb-4">
        <div className="flex items-center gap-1 p-1 bg-[#0B1120] border border-slate-800/80 rounded-lg">
          <button
            onClick={() => setSubTab('files')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              subTab === 'files' ? 'bg-sky-500 text-slate-950' : 'text-slate-300 hover:text-white'
            }`}
          >
            Files & Documents
          </button>
          <button
            onClick={() => setSubTab('coding')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              subTab === 'coding' ? 'bg-sky-500 text-slate-950' : 'text-slate-300 hover:text-white'
            }`}
          >
            Coding IDE & Runner
          </button>
          <button
            onClick={() => setSubTab('browser')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              subTab === 'browser' ? 'bg-sky-500 text-slate-950' : 'text-slate-300 hover:text-white'
            }`}
          >
            Browser Research Agent
          </button>
          <button
            onClick={() => setSubTab('agents')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              subTab === 'agents' ? 'bg-sky-500 text-slate-950' : 'text-slate-300 hover:text-white'
            }`}
          >
            AI Agents ({agents.length})
          </button>
        </div>

        <div className="text-xs text-slate-400">
          Sandboxed root: <span className="font-mono text-slate-200">workspace/{currentDir}</span>
        </div>
      </div>

      {subTab === 'files' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-5 border border-slate-800/80 bg-[#0B1120] rounded-xl p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-100">Workspace Explorer</h3>
              <div className="flex items-center gap-2">
                {currentDir && (
                  <button
                    onClick={() => {
                      const parts = currentDir.split('/');
                      parts.pop();
                      setCurrentDir(parts.join('/'));
                    }}
                    className="px-2.5 py-1 text-xs rounded-md border border-slate-700 text-slate-300 hover:bg-slate-800 whitespace-nowrap"
                  >
                    Up
                  </button>
                )}
                <button
                  onClick={() => loadFiles(currentDir)}
                  className="p-1.5 rounded-md border border-slate-700 text-slate-300 hover:bg-slate-800"
                  aria-label="Refresh files"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div className="flex gap-1.5">
                <input
                  value={newFileName}
                  onChange={(e) => setNewFileName(e.target.value)}
                  placeholder="notes.txt"
                  className="w-full px-2.5 py-1.5 text-xs rounded-lg bg-[#050811] border border-slate-800 text-slate-100 focus:outline-none focus:border-sky-500"
                />
                <button
                  onClick={handleCreateFile}
                  className="px-2.5 py-1.5 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-medium shrink-0"
                  aria-label="Create file"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </div>
              <div className="flex gap-1.5">
                <input
                  value={newFolderName}
                  onChange={(e) => setNewFolderName(e.target.value)}
                  placeholder="new-folder"
                  className="w-full px-2.5 py-1.5 text-xs rounded-lg bg-[#050811] border border-slate-800 text-slate-100 focus:outline-none focus:border-sky-500"
                />
                <button
                  onClick={handleCreateFolder}
                  className="px-2.5 py-1.5 rounded-lg border border-slate-700 hover:bg-slate-800 text-slate-200 text-xs font-medium shrink-0"
                  aria-label="Create folder"
                >
                  <FolderPlus className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            <div className="divide-y divide-slate-800/60 max-h-96 overflow-y-auto">
              {files.map((entry) => (
                <div
                  key={entry.path}
                  className="py-2.5 flex items-center justify-between gap-3 text-xs hover:bg-slate-900/50 px-2 rounded-md"
                >
                  <button
                    onClick={() =>
                      entry.type === 'directory' ? setCurrentDir(entry.path) : openFile(entry.path)
                    }
                    className="flex items-center gap-2.5 min-w-0 flex-1 text-left"
                  >
                    {entry.type === 'directory' ? (
                      <Folder className="w-4 h-4 text-sky-400 shrink-0" />
                    ) : (
                      <FileText className="w-4 h-4 text-slate-400 shrink-0" />
                    )}
                    <span className="truncate text-slate-200">{entry.name}</span>
                  </button>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="font-mono tabular-nums text-slate-500">
                      {entry.type === 'directory' ? 'DIR' : `${entry.size} B`}
                    </span>
                    <button
                      onClick={() => setDeleteConfirmPath(entry.path)}
                      className="p-1 text-slate-500 hover:text-red-400"
                      aria-label={`Delete ${entry.name}`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>

            {deleteConfirmPath && (
              <div className="p-3 rounded-lg border border-red-800/60 bg-red-950/30 text-xs space-y-2">
                <p className="text-red-200">Confirm permanent deletion of {deleteConfirmPath}?</p>
                <div className="flex gap-2">
                  <button
                    onClick={handleConfirmDelete}
                    className="px-3 py-1 rounded bg-red-600 hover:bg-red-500 text-white font-medium"
                  >
                    Confirm Delete
                  </button>
                  <button
                    onClick={() => setDeleteConfirmPath(null)}
                    className="px-3 py-1 rounded border border-slate-700 text-slate-300"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}
          </div>

          <div className="lg:col-span-7 border border-slate-800/80 bg-[#0B1120] rounded-xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <h3 className="text-sm font-semibold text-slate-100 truncate">{selectedPath}</h3>
                {fileHash && (
                  <p className="text-xs font-mono text-slate-400 mt-0.5 truncate">
                    SHA-256: {fileHash}
                  </p>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  onClick={handleAnalyzeDoc}
                  className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-700 hover:bg-slate-800 text-slate-200 whitespace-nowrap"
                >
                  Analyze
                </button>
                <button
                  onClick={handleZipSelected}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-700 hover:bg-slate-800 text-slate-200 whitespace-nowrap"
                >
                  <Archive className="w-3.5 h-3.5" />
                  Create ZIP
                </button>
                <button
                  onClick={handleSaveFile}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 whitespace-nowrap"
                >
                  <Save className="w-3.5 h-3.5" />
                  Save
                </button>
              </div>
            </div>

            {analysisText && (
              <p className="text-xs font-mono text-sky-300 bg-sky-950/30 border border-sky-800/50 rounded-lg px-3 py-2">
                {analysisText}
              </p>
            )}

            <textarea
              value={editorContent}
              onChange={(e) => setEditorContent(e.target.value)}
              rows={16}
              className="w-full rounded-lg bg-[#050811] border border-slate-800 p-4 text-xs font-mono text-slate-100 focus:outline-none focus:border-sky-500 leading-relaxed"
              spellCheck={false}
            />
          </div>
        </div>
      )}

      {subTab === 'coding' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-5 border border-slate-800/80 bg-[#0B1120] rounded-xl p-5 space-y-4">
            <h3 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
              <FileCode2 className="w-4 h-4 text-sky-400" />
              Project Generator & Git Status
            </h3>

            <div className="space-y-2">
              <label className="text-xs text-slate-400 block">Scaffold New Project</label>
              <div className="flex gap-2">
                <input
                  value={newProjName}
                  onChange={(e) => setNewProjName(e.target.value)}
                  placeholder="my-agent-tool"
                  className="flex-1 px-3 py-2 text-xs rounded-lg bg-[#050811] border border-slate-800 text-slate-100"
                />
                <select
                  value={newProjTemplate}
                  onChange={(e) => setNewProjTemplate(e.target.value as 'python' | 'node' | 'web')}
                  className="px-2.5 py-2 text-xs rounded-lg bg-[#050811] border border-slate-800 text-slate-100"
                >
                  <option value="python">Python</option>
                  <option value="node">Node.js</option>
                  <option value="web">Web</option>
                </select>
                <button
                  onClick={handleCreateProject}
                  className="px-3 py-2 text-xs font-medium rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 whitespace-nowrap"
                >
                  Create
                </button>
              </div>
            </div>

            <div className="border-t border-slate-800/80 pt-4 space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-400">Repository Branch</span>
                <span className="font-mono text-slate-200">{gitInfo?.branch || 'checking...'}</span>
              </div>
              <div className="text-xs text-slate-400">
                Modified / Tracked Entries ({gitInfo?.files.length ?? 0})
              </div>
              <div className="max-h-48 overflow-y-auto bg-[#050811] border border-slate-800/80 rounded-lg p-3 text-xs font-mono text-slate-300 space-y-1">
                {gitInfo?.files.length ? (
                  gitInfo.files.map((line, i) => <div key={i}>{line}</div>)
                ) : (
                  <div className="text-slate-500">Clean working tree or git uninitialized</div>
                )}
              </div>
            </div>
          </div>

          <div className="lg:col-span-7 border border-slate-800/80 bg-[#0B1120] rounded-xl p-5 space-y-4">
            <h3 className="text-sm font-semibold text-slate-100">Isolated Build & Verification Runner</h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <input
                value={projectName}
                onChange={(e) => setProjectName(e.target.value)}
                placeholder="starter-automation"
                className="px-3 py-2 text-xs rounded-lg bg-[#050811] border border-slate-800 text-slate-100 font-mono"
              />
              <input
                value={entryFile}
                onChange={(e) => setEntryFile(e.target.value)}
                placeholder="main.py"
                className="px-3 py-2 text-xs rounded-lg bg-[#050811] border border-slate-800 text-slate-100 font-mono"
              />
              <select
                value={runAction}
                onChange={(e) =>
                  setRunAction(e.target.value as 'python_run' | 'python_check' | 'node_run' | 'node_check')
                }
                className="px-3 py-2 text-xs rounded-lg bg-[#050811] border border-slate-800 text-slate-100"
              >
                <option value="python_run">Python Run</option>
                <option value="python_check">Python Syntax Check</option>
                <option value="node_run">Node.js Run</option>
                <option value="node_check">Node.js Syntax Check</option>
              </select>
            </div>

            <button
              onClick={handleRunProject}
              disabled={loading}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 disabled:opacity-60"
            >
              <Play className="w-3.5 h-3.5" />
              {loading ? 'Running Verification...' : 'Run Isolated Verification'}
            </button>

            <pre className="min-h-40 rounded-lg bg-[#050811] border border-slate-800 p-4 text-xs font-mono text-slate-200 whitespace-pre-wrap overflow-x-auto">
              {terminalOut || 'Terminal output will appear here after running verification.'}
            </pre>
          </div>
        </div>
      )}

      {subTab === 'browser' && (
        <div className="border border-slate-800/80 bg-[#0B1120] rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between gap-4">
            <div>
              <h3 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
                <Globe className="w-4 h-4 text-sky-400" />
                Public Web Research Agent
              </h3>
              <p className="text-xs text-slate-400 mt-1">
                Fetches public pages with SSRF protection, strips active scripts, and treats external text as untrusted data.
              </p>
            </div>
            {offlineMode && (
              <span className="text-xs text-amber-400">Offline Mode Active (Web Fetch Disabled)</span>
            )}
          </div>

          <div className="flex flex-col sm:flex-row gap-3">
            <input
              value={researchUrl}
              onChange={(e) => setResearchUrl(e.target.value)}
              placeholder="https://example.com"
              className="flex-1 px-3 py-2 text-xs rounded-lg bg-[#050811] border border-slate-800 text-slate-100 font-mono"
            />
            <button
              onClick={handleResearch}
              disabled={loading || offlineMode}
              className="px-4 py-2 text-xs font-medium rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 disabled:opacity-50 whitespace-nowrap"
            >
              {loading ? 'Fetching...' : 'Fetch & Extract'}
            </button>
          </div>

          {researchError && (
            <p className="text-xs text-red-300 bg-red-950/30 border border-red-900/50 rounded-lg p-3">
              {researchError}
            </p>
          )}

          {researchResult && (
            <div className="space-y-3 border-t border-slate-800/80 pt-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-sm font-semibold text-slate-100">{researchResult.title}</h4>
                <span className="text-xs text-amber-300">{researchResult.untrustedInputNotice}</span>
              </div>
              <p className="text-xs text-slate-300 leading-relaxed whitespace-pre-wrap bg-[#050811] border border-slate-800 rounded-lg p-4">
                {researchResult.excerpt}
              </p>
              {researchResult.links.length > 0 && (
                <div className="text-xs text-slate-400 space-y-1">
                  <p className="font-medium text-slate-300">Extracted Links:</p>
                  {researchResult.links.slice(0, 8).map((l) => (
                    <div key={l} className="font-mono truncate text-sky-400">
                      {l}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}
      {subTab === 'agents' && <AgentsPanel agents={agents} auditLogs={auditLogs} />}
    </div>
  );
}
