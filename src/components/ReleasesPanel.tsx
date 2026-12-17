import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Download,
  ExternalLink,
  GitBranch,
  Package,
  RefreshCw,
  ShieldCheck,
  Tag,
} from 'lucide-react';
import type { GitHubReleaseEntry, ReleaseStatusResponse } from '../../shared/types.ts';

function formatBytes(bytes?: number): string {
  if (!bytes || bytes <= 0) return '—';
  const mb = bytes / (1024 * 1024);
  if (mb >= 1) return `${mb.toFixed(2)} MB`;
  return `${(bytes / 1024).toFixed(1)} KB`;
}

function getChannelLabel(rel: GitHubReleaseEntry): string {
  if (rel.draft) return 'Draft';
  if (rel.prerelease) return 'Beta';
  return 'Stable';
}

export function ReleasesPanel({
  releaseStatus,
  loading,
  onRefresh,
  onSaveRepo,
  onNotify,
}: {
  releaseStatus: ReleaseStatusResponse | null;
  loading: boolean;
  onRefresh: () => Promise<void>;
  onSaveRepo: (repoSlug: string) => Promise<void>;
  onNotify: (msg: string) => void;
}) {
  const [repoInput, setRepoInput] = useState(releaseStatus?.githubRepo || 'furqanrahi97-eng/Open-sky-drive');
  const [savingRepo, setSavingRepo] = useState(false);

  useEffect(() => {
    if (releaseStatus?.githubRepo) {
      setRepoInput(releaseStatus.githubRepo);
    }
  }, [releaseStatus?.githubRepo]);

  // Download & checksum verification state
  const [downloadingTag, setDownloadingTag] = useState<string | null>(null);
  const [verifiedFile, setVerifiedFile] = useState<{
    savedRelPath: string;
    sizeBytes: number;
    computedSha256: string;
    checksumVerified: boolean | null;
  } | null>(null);

  // Semantic version bump preview
  const [bumpType, setBumpType] = useState<'patch' | 'minor' | 'major'>('patch');
  const [bumpBeta, setBumpBeta] = useState(false);
  const [bumpPreview, setBumpPreview] = useState<{
    currentVersion: string;
    currentVersionCode: number;
    nextVersion: string;
    nextTag: string;
    nextVersionCode: number;
    channel: string;
    commands: string[];
  } | null>(null);

  const handleSaveRepo = async () => {
    setSavingRepo(true);
    try {
      await onSaveRepo(repoInput.trim());
    } finally {
      setSavingRepo(false);
    }
  };

  const handleDownloadAndVerify = async (rel: GitHubReleaseEntry) => {
    if (!rel.apkAsset) return;
    setDownloadingTag(rel.tagName);
    setVerifiedFile(null);
    try {
      const res = await fetch('/api/releases/download-verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          downloadUrl: rel.apkAsset.downloadUrl,
          fileName: rel.apkAsset.name,
          expectedSha256: rel.expectedSha256,
        }),
      });
      const data = await res.json();
      if (res.ok) {
        setVerifiedFile(data);
        onNotify(`APK saved to workspace/${data.savedRelPath} (SHA-256 verified).`);
      } else {
        onNotify(data.error || 'APK download failed');
      }
    } finally {
      setDownloadingTag(null);
    }
  };

  const handlePreviewBump = async (nextType = bumpType, nextBeta = bumpBeta) => {
    setBumpType(nextType);
    setBumpBeta(nextBeta);
    const res = await fetch('/api/releases/bump-preview', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ bump: nextType, beta: nextBeta }),
    });
    if (res.ok) {
      setBumpPreview(await res.json());
    }
  };

  const latest = releaseStatus?.latestStable;
  const totalDownloads = (releaseStatus?.releases || []).reduce((acc, r) => {
    return acc + (r.apkAsset?.downloadCount || 0) + (r.aabAsset?.downloadCount || 0);
  }, 0);

  return (
    <div className="space-y-6">
      {/* Connected GitHub Repository & Release Dashboard Summary */}
      <section className="border border-slate-800/80 bg-[#0B1120] rounded-xl p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-800/80 pb-4">
          <div>
            <h2 className="text-base font-semibold text-slate-100 flex items-center gap-2">
              <Package className="w-5 h-5 text-sky-400" />
              FURQUAN AI — Release Dashboard & APK Downloads
            </h2>
            <p className="text-xs text-slate-400 mt-1">
              Connected to the official GitHub Releases API for verified APK/AAB downloads, SHA-256 checksums, and release automation.
            </p>
          </div>

          <div className="flex items-center gap-2">
            {releaseStatus?.repoUrl && (
              <a
                href={releaseStatus.repoUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-lg border border-slate-700 text-slate-200 hover:border-sky-500/50"
              >
                <GitBranch className="w-3.5 h-3.5 text-sky-400" />
                GitHub Repo
                <ExternalLink className="w-3 h-3" />
              </a>
            )}
            <button
              onClick={onRefresh}
              disabled={loading}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-700 text-slate-200 hover:bg-slate-800 disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              Check Updates
            </button>
          </div>
        </div>

        {/* Repository Slug Configuration */}
        <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-end">
          <div className="flex-1">
            <label className="block text-xs text-slate-400 mb-1">
              Connected GitHub Repository (owner/repo)
            </label>
            <input
              value={repoInput}
              onChange={(e) => setRepoInput(e.target.value)}
              placeholder="e.g. furquan-ai/furquan-ecosystem"
              className="w-full px-3.5 py-2 text-xs rounded-lg bg-[#050811] border border-slate-800 text-slate-100 font-mono focus:outline-none focus:border-sky-500"
            />
          </div>
          <button
            onClick={handleSaveRepo}
            disabled={savingRepo}
            className="px-4 py-2 text-xs font-semibold rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 whitespace-nowrap"
          >
            {savingRepo ? 'Connecting...' : 'Save & Fetch Releases'}
          </button>
        </div>

        {/* Dashboard Metrics Strip (strictly tabular-nums, zero pills) */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="p-4 rounded-xl border border-slate-800/80 bg-[#050811]">
            <div className="text-[11px] text-slate-400">App & Installed Version</div>
            <div className="mt-1 text-sm font-semibold font-mono tabular-nums text-slate-100">
              {releaseStatus?.appName || 'FURQUAN AI'} · v{releaseStatus?.installedVersion || '1.1.0'}
            </div>
            <div className="text-[11px] font-mono text-slate-500 mt-0.5">
              versionCode {releaseStatus?.installedVersionCode ?? 2} ({releaseStatus?.installedChannel || 'stable'})
            </div>
          </div>

          <div className="p-4 rounded-xl border border-slate-800/80 bg-[#050811]">
            <div className="text-[11px] text-slate-400">Latest GitHub Release</div>
            <div className="mt-1 text-sm font-semibold font-mono tabular-nums text-sky-400">
              {latest ? `${latest.tagName} (${getChannelLabel(latest)})` : 'Not Connected'}
            </div>
            <div className="text-[11px] text-slate-500 mt-0.5">
              {releaseStatus?.updateAvailable
                ? 'Update available'
                : latest
                ? 'Up to date'
                : 'Awaiting repo / published tag'}
            </div>
          </div>

          <div className="p-4 rounded-xl border border-slate-800/80 bg-[#050811]">
            <div className="text-[11px] text-slate-400">Published Releases & Downloads</div>
            <div className="mt-1 text-sm font-semibold font-mono tabular-nums text-slate-100">
              {releaseStatus?.releases.length ?? 0} releases · {totalDownloads} downloads
            </div>
            <div className="text-[11px] text-slate-500 mt-0.5">
              Official GitHub Releases API
            </div>
          </div>

          <div className="p-4 rounded-xl border border-slate-800/80 bg-[#050811]">
            <div className="text-[11px] text-slate-400">CI & Signing Workflow</div>
            <div className="mt-1 text-sm font-semibold text-slate-100">
              android-release.yml
            </div>
            <div className="text-[11px] text-slate-500 mt-0.5">
              {releaseStatus?.repoUrl ? (
                <a
                  href={`${releaseStatus.repoUrl}/actions/workflows/android-release.yml`}
                  target="_blank"
                  rel="noreferrer"
                  className="text-sky-400 hover:underline"
                >
                  View Actions Build Status
                </a>
              ) : (
                'Signed APK + AAB + SHA-256'
              )}
            </div>
          </div>
        </div>

        {releaseStatus?.error && (
          <div className="p-4 rounded-xl border border-amber-500/40 bg-amber-950/20 text-xs text-amber-200">
            {releaseStatus.error}
          </div>
        )}
      </section>

      {/* Latest Release APK Download Card */}
      {latest && (
        <section className="border border-sky-500/40 bg-[#0B1120] rounded-xl p-6 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-800/80 pb-4">
            <div>
              <div className="text-xs font-mono text-sky-400">
                LATEST {getChannelLabel(latest).toUpperCase()} RELEASE · {latest.tagName}
              </div>
              <h3 className="text-base font-semibold text-slate-100 mt-1">{latest.name}</h3>
              <p className="text-xs text-slate-400 mt-0.5 font-mono">
                Released {new Date(latest.publishedAt).toLocaleString()} · APK Size:{' '}
                {formatBytes(latest.apkAsset?.sizeBytes)} · Downloads:{' '}
                {latest.apkAsset?.downloadCount ?? 0}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {latest.apkAsset ? (
                <>
                  <a
                    href={latest.apkAsset.downloadUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950"
                  >
                    <Download className="w-4 h-4" />
                    Download APK ({formatBytes(latest.apkAsset.sizeBytes)})
                  </a>
                  <button
                    onClick={() => handleDownloadAndVerify(latest)}
                    disabled={downloadingTag === latest.tagName}
                    className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-700 hover:bg-slate-800 text-slate-200 disabled:opacity-50"
                  >
                    <ShieldCheck className="w-4 h-4 text-emerald-400" />
                    {downloadingTag === latest.tagName
                      ? 'Downloading & Verifying...'
                      : 'Download & Verify SHA-256'}
                  </button>
                </>
              ) : (
                <span className="text-xs text-amber-300">
                  No .apk asset attached to this release yet.
                </span>
              )}

              {latest.aabAsset && (
                <a
                  href={latest.aabAsset.downloadUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs rounded-lg border border-slate-700 text-slate-300 hover:bg-slate-800"
                >
                  AAB ({formatBytes(latest.aabAsset.sizeBytes)})
                </a>
              )}
            </div>
          </div>

          {latest.expectedSha256 && (
            <div className="text-xs font-mono text-slate-400 bg-[#050811] border border-slate-800 rounded-lg px-3.5 py-2">
              Published APK SHA-256: <span className="text-sky-300">{latest.expectedSha256}</span>
            </div>
          )}

          {verifiedFile && (
            <div className="p-3.5 rounded-lg border border-emerald-500/40 bg-emerald-950/20 text-xs text-emerald-200 space-y-1">
              <div className="flex items-center gap-2 font-semibold">
                <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                Verified APK downloaded to workspace/{verifiedFile.savedRelPath}
              </div>
              <div className="font-mono text-[11px]">
                SHA-256: {verifiedFile.computedSha256} (
                {verifiedFile.checksumVerified === true
                  ? 'Matches published GitHub checksum'
                  : 'Computed locally — no .sha256 asset attached'}
                )
              </div>
            </div>
          )}

          <div>
            <h4 className="text-xs font-semibold text-slate-200 mb-1.5">What&apos;s New</h4>
            <pre className="text-xs text-slate-300 whitespace-pre-wrap bg-[#050811] border border-slate-800 rounded-lg p-4 leading-relaxed">
              {latest.body}
            </pre>
          </div>
        </section>
      )}

      {/* Release History */}
      <section className="border border-slate-800/80 bg-[#0B1120] rounded-xl p-6 space-y-4">
        <h3 className="text-sm font-semibold text-slate-100">GitHub Release History</h3>
        {!releaseStatus?.releases.length ? (
          <p className="text-xs text-slate-400">
            No GitHub Releases found yet. Connect your GitHub repository above and push a semantic version tag (for example <code className="font-mono text-sky-400">v1.1.0</code>) to trigger <code className="font-mono text-sky-400">.github/workflows/android-release.yml</code>.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-800 text-slate-400">
                <tr>
                  <th className="py-2 pr-4 font-medium">Version</th>
                  <th className="py-2 pr-4 font-medium">Channel</th>
                  <th className="py-2 pr-4 font-medium">Date</th>
                  <th className="py-2 pr-4 font-medium">APK Size</th>
                  <th className="py-2 pr-4 font-medium">Downloads</th>
                  <th className="py-2 font-medium">Download</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {releaseStatus.releases.map((rel) => (
                  <tr key={rel.id} className="hover:bg-slate-900/40">
                    <td className="py-2.5 pr-4 font-mono text-slate-100">{rel.tagName}</td>
                    <td className="py-2.5 pr-4 text-sky-400">{getChannelLabel(rel)}</td>
                    <td className="py-2.5 pr-4 font-mono tabular-nums text-slate-400">
                      {new Date(rel.publishedAt).toLocaleDateString()}
                    </td>
                    <td className="py-2.5 pr-4 font-mono tabular-nums text-slate-300">
                      {formatBytes(rel.apkAsset?.sizeBytes)}
                    </td>
                    <td className="py-2.5 pr-4 font-mono tabular-nums text-slate-300">
                      {rel.apkAsset?.downloadCount ?? 0}
                    </td>
                    <td className="py-2.5">
                      {rel.apkAsset ? (
                        <a
                          href={rel.apkAsset.downloadUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="text-sky-400 hover:underline font-medium"
                        >
                          Download APK
                        </a>
                      ) : (
                        <a
                          href={rel.htmlUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="text-slate-400 hover:underline"
                        >
                          View Release
                        </a>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Semantic Versioning & Signing Secrets Guide + Changelog */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <section className="lg:col-span-6 border border-slate-800/80 bg-[#0B1120] rounded-xl p-6 space-y-4">
          <div className="flex items-center gap-2">
            <Tag className="w-4 h-4 text-sky-400" />
            <h3 className="text-sm font-semibold text-slate-100">
              Automated Versioning & Signing Configuration
            </h3>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {(['patch', 'minor', 'major'] as const).map((t) => (
              <button
                key={t}
                onClick={() => handlePreviewBump(t, bumpBeta)}
                className={`px-3 py-1.5 text-xs rounded-lg border capitalize ${
                  bumpType === t
                    ? 'border-sky-500 bg-sky-500/20 text-sky-300'
                    : 'border-slate-800 bg-[#050811] text-slate-300'
                }`}
              >
                {t}
              </button>
            ))}
            <label className="inline-flex items-center gap-1.5 text-xs text-slate-300 ml-2 cursor-pointer">
              <input
                type="checkbox"
                checked={bumpBeta}
                onChange={(e) => handlePreviewBump(bumpType, e.target.checked)}
                className="accent-sky-500"
              />
              Beta Pre-release
            </label>
            <button
              onClick={() => handlePreviewBump(bumpType, bumpBeta)}
              className="px-3 py-1.5 text-xs font-medium rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 ml-auto"
            >
              Preview Release Tag
            </button>
          </div>

          {bumpPreview && (
            <div className="p-3.5 rounded-lg border border-slate-800 bg-[#050811] space-y-2 text-xs">
              <div className="font-mono text-sky-400">
                Next: {bumpPreview.nextTag} · versionCode {bumpPreview.nextVersionCode} ({bumpPreview.channel})
              </div>
              <pre className="text-[11px] font-mono text-slate-300 overflow-x-auto leading-relaxed">
                {bumpPreview.commands.join('\n')}
              </pre>
            </div>
          )}

          <div className="p-3.5 rounded-lg border border-slate-800 bg-[#050811] text-xs text-slate-300 space-y-1.5">
            <div className="font-semibold text-slate-100">
              Required GitHub Actions Signing Secrets
            </div>
            <p className="text-slate-400">
              Configure these 4 secrets in GitHub Settings → Secrets and variables → Actions before pushing a release tag. Releases refuse to publish without valid signing credentials:
            </p>
            <div className="font-mono text-[11px] text-sky-300">
              ANDROID_KEYSTORE_BASE64 · ANDROID_KEYSTORE_PASSWORD · ANDROID_KEY_ALIAS · ANDROID_KEY_PASSWORD
            </div>
          </div>
        </section>

        <section className="lg:col-span-6 border border-slate-800/80 bg-[#0B1120] rounded-xl p-6 space-y-3">
          <h3 className="text-sm font-semibold text-slate-100">CHANGELOG.md</h3>
          <pre className="text-xs font-mono text-slate-300 whitespace-pre-wrap bg-[#050811] border border-slate-800 rounded-lg p-4 max-h-72 overflow-y-auto leading-relaxed">
            {releaseStatus?.changelogMarkdown || 'Loading changelog...'}
          </pre>
        </section>
      </div>
    </div>
  );
}
