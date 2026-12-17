import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type {
  GitHubReleaseEntry,
  ReleaseAssetInfo,
  ReleaseStatusResponse,
} from '../shared/types.ts';
import {
  WORKSPACE_ROOT,
  resolveConfinedPath,
  validateExternalUrl,
} from './security.ts';

const VERSION_JSON_PATH = path.resolve(process.cwd(), 'version.json');
const CHANGELOG_PATH = path.resolve(process.cwd(), 'CHANGELOG.md');
const REPO_SLUG_RE = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;

export interface InstalledVersionMeta {
  appName: string;
  versionName: string;
  versionCode: number;
  channel: 'stable' | 'beta' | 'draft';
  githubRepo: string;
}

export function readInstalledVersionMeta(): InstalledVersionMeta {
  try {
    const raw = JSON.parse(fs.readFileSync(VERSION_JSON_PATH, 'utf8')) as Partial<InstalledVersionMeta>;
    return {
      appName: raw.appName || 'FURQUAN AI',
      versionName: raw.versionName || '1.1.0',
      versionCode: Number(raw.versionCode || 2),
      channel: raw.channel === 'beta' || raw.channel === 'draft' ? raw.channel : 'stable',
      githubRepo: String(raw.githubRepo || process.env.FURQUAN_GITHUB_REPO || '').trim(),
    };
  } catch {
    return {
      appName: 'FURQUAN AI',
      versionName: '1.1.0',
      versionCode: 2,
      channel: 'stable',
      githubRepo: String(process.env.FURQUAN_GITHUB_REPO || '').trim(),
    };
  }
}

export function readChangelogMarkdown(): string {
  try {
    return fs.readFileSync(CHANGELOG_PATH, 'utf8');
  } catch {
    return '# Changelog\n\nNo CHANGELOG.md entries recorded yet.';
  }
}

export function validateGitHubRepoSlug(input: string): string {
  const clean = input.trim().replace(/^https?:\/\/github\.com\//i, '').replace(/\.git$/i, '').replace(/\/+$/, '');
  if (!clean) return '';
  if (clean.includes('..') || !REPO_SLUG_RE.test(clean)) {
    throw new Error('GitHub repository must be in "owner/repo" format.');
  }
  return clean;
}

export function parseSemver(versionStr: string): {
  major: number;
  minor: number;
  patch: number;
  prerelease: string;
} | null {
  const clean = versionStr.trim().replace(/^v/i, '');
  const m = clean.match(/^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/);
  if (!m) return null;
  return {
    major: Number(m[1]),
    minor: Number(m[2]),
    patch: Number(m[3]),
    prerelease: m[4] || '',
  };
}

/**
 * Returns 1 if a > b, -1 if a < b, 0 if equal.
 */
export function compareSemver(a: string, b: string): number {
  const pa = parseSemver(a);
  const pb = parseSemver(b);
  if (!pa || !pb) return 0;

  if (pa.major !== pb.major) return pa.major > pb.major ? 1 : -1;
  if (pa.minor !== pb.minor) return pa.minor > pb.minor ? 1 : -1;
  if (pa.patch !== pb.patch) return pa.patch > pb.patch ? 1 : -1;

  if (!pa.prerelease && pb.prerelease) return 1;
  if (pa.prerelease && !pb.prerelease) return -1;
  if (pa.prerelease === pb.prerelease) return 0;
  return pa.prerelease > pb.prerelease ? 1 : -1;
}

export function previewVersionBump(
  bump: 'patch' | 'minor' | 'major',
  isBeta = false
): {
  currentVersion: string;
  currentVersionCode: number;
  nextVersion: string;
  nextTag: string;
  nextVersionCode: number;
  channel: 'stable' | 'beta';
  commands: string[];
} {
  const installed = readInstalledVersionMeta();
  const parsed = parseSemver(installed.versionName) || { major: 1, minor: 1, patch: 0, prerelease: '' };
  let major = parsed.major;
  let minor = parsed.minor;
  let patch = parsed.patch;

  if (bump === 'major') {
    major += 1;
    minor = 0;
    patch = 0;
  } else if (bump === 'minor') {
    minor += 1;
    patch = 0;
  } else {
    patch += 1;
  }

  const nextVersion = isBeta ? `${major}.${minor}.${patch}-beta.1` : `${major}.${minor}.${patch}`;
  const nextTag = `v${nextVersion}`;
  const nextVersionCode = installed.versionCode + 1;

  return {
    currentVersion: installed.versionName,
    currentVersionCode: installed.versionCode,
    nextVersion,
    nextTag,
    nextVersionCode,
    channel: isBeta ? 'beta' : 'stable',
    commands: [
      `node scripts/bump-version.mjs ${bump}${isBeta ? ' --beta' : ''}`,
      `git add version.json CHANGELOG.md`,
      `git commit -m "chore(release): ${nextTag}"`,
      `git tag -a ${nextTag} -m "FURQUAN AI ${nextTag}"`,
      `git push origin main --follow-tags`,
    ],
  };
}

interface RawGitHubAsset {
  id: number;
  name: string;
  size: number;
  download_count: number;
  browser_download_url: string;
  content_type: string;
}

interface RawGitHubRelease {
  id: number;
  tag_name: string;
  name?: string;
  body?: string;
  published_at?: string;
  created_at?: string;
  draft: boolean;
  prerelease: boolean;
  html_url: string;
  assets?: RawGitHubAsset[];
}

function mapAsset(a: RawGitHubAsset): ReleaseAssetInfo {
  return {
    id: a.id,
    name: a.name,
    sizeBytes: a.size,
    downloadCount: a.download_count ?? 0,
    downloadUrl: a.browser_download_url,
    contentType: a.content_type || 'application/octet-stream',
  };
}

export function mapGitHubRelease(raw: RawGitHubRelease): GitHubReleaseEntry {
  const assets = (raw.assets || []).map(mapAsset);
  const apkAsset = assets.find((a) => a.name.toLowerCase().endsWith('.apk'));
  const aabAsset = assets.find((a) => a.name.toLowerCase().endsWith('.aab'));
  const checksumAsset = assets.find(
    (a) => a.name.toLowerCase().endsWith('.apk.sha256') || a.name.toLowerCase().endsWith('sha256sums.txt')
  );

  return {
    id: raw.id,
    tagName: raw.tag_name,
    version: raw.tag_name.replace(/^v/i, ''),
    name: raw.name || raw.tag_name,
    body: raw.body || 'No release notes provided.',
    publishedAt: raw.published_at || raw.created_at || new Date().toISOString(),
    draft: Boolean(raw.draft),
    prerelease: Boolean(raw.prerelease),
    htmlUrl: raw.html_url,
    apkAsset,
    aabAsset,
    checksumAsset,
  };
}

export async function fetchReleasesStatus(repoOverride?: string): Promise<ReleaseStatusResponse> {
  const installed = readInstalledVersionMeta();
  const changelogMarkdown = readChangelogMarkdown();
  const rawSlug = repoOverride !== undefined ? repoOverride : installed.githubRepo;
  let githubRepo = '';
  try {
    githubRepo = validateGitHubRepoSlug(rawSlug);
  } catch (err) {
    return {
      appName: installed.appName,
      installedVersion: installed.versionName,
      installedVersionCode: installed.versionCode,
      installedChannel: installed.channel,
      githubRepo: rawSlug,
      repoUrl: '',
      configured: false,
      updateAvailable: false,
      releases: [],
      changelogMarkdown,
      fetchedAt: new Date().toISOString(),
      error: err instanceof Error ? err.message : 'Invalid repository slug',
    };
  }

  if (!githubRepo) {
    return {
      appName: installed.appName,
      installedVersion: installed.versionName,
      installedVersionCode: installed.versionCode,
      installedChannel: installed.channel,
      githubRepo: '',
      repoUrl: '',
      configured: false,
      updateAvailable: false,
      releases: [],
      changelogMarkdown,
      fetchedAt: new Date().toISOString(),
      error: 'Connect your GitHub repository slug (e.g. username/furquan-ai) to query live GitHub Releases.',
    };
  }

  const repoUrl = `https://github.com/${githubRepo}`;
  const apiUrl = `https://api.github.com/repos/${githubRepo}/releases?per_page=20`;

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 7000);
    const headers: Record<string, string> = {
      Accept: 'application/vnd.github+json',
      'User-Agent': 'FURQUAN-AI-Release-Checker/1.1',
    };
    const token = process.env.GITHUB_TOKEN?.trim();
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }

    let res = await fetch(apiUrl, { headers, signal: controller.signal });
    if (res.status === 401 && headers.Authorization) {
      delete headers.Authorization;
      res = await fetch(apiUrl, { headers, signal: controller.signal });
    }
    clearTimeout(timer);

    if (res.status === 404) {
      return {
        appName: installed.appName,
        installedVersion: installed.versionName,
        installedVersionCode: installed.versionCode,
        installedChannel: installed.channel,
        githubRepo,
        repoUrl,
        configured: true,
        updateAvailable: false,
        releases: [],
        changelogMarkdown,
        fetchedAt: new Date().toISOString(),
        error: `GitHub repository "${githubRepo}" not found or has no public releases yet.`,
      };
    }
    if (!res.ok) {
      return {
        appName: installed.appName,
        installedVersion: installed.versionName,
        installedVersionCode: installed.versionCode,
        installedChannel: installed.channel,
        githubRepo,
        repoUrl,
        configured: true,
        updateAvailable: false,
        releases: [],
        changelogMarkdown,
        fetchedAt: new Date().toISOString(),
        error: `GitHub Releases API returned HTTP ${res.status}`,
      };
    }

    const rawList = (await res.json()) as RawGitHubRelease[];
    const releases = rawList.map(mapGitHubRelease);
    const latestStable = releases.find((r) => !r.draft && !r.prerelease) || releases[0];

    // Fetch SHA-256 checksum text for the latest release if attached
    if (latestStable?.checksumAsset?.downloadUrl) {
      try {
        const cRes = await fetch(latestStable.checksumAsset.downloadUrl, {
          headers: { 'User-Agent': 'FURQUAN-AI-Release-Checker/1.1' },
        });
        if (cRes.ok) {
          const text = await cRes.text();
          const hashMatch = text.match(/\b([a-fA-F0-9]{64})\b/);
          if (hashMatch) latestStable.expectedSha256 = hashMatch[1].toLowerCase();
        }
      } catch {
        // Checksum file fetch best-effort
      }
    }

    const updateAvailable = Boolean(
      latestStable &&
        !latestStable.draft &&
        !latestStable.prerelease &&
        compareSemver(latestStable.version, installed.versionName) > 0
    );

    return {
      appName: installed.appName,
      installedVersion: installed.versionName,
      installedVersionCode: installed.versionCode,
      installedChannel: installed.channel,
      githubRepo,
      repoUrl,
      configured: true,
      updateAvailable,
      latestStable,
      releases,
      changelogMarkdown,
      fetchedAt: new Date().toISOString(),
    };
  } catch (err) {
    return {
      appName: installed.appName,
      installedVersion: installed.versionName,
      installedVersionCode: installed.versionCode,
      installedChannel: installed.channel,
      githubRepo,
      repoUrl,
      configured: true,
      updateAvailable: false,
      releases: [],
      changelogMarkdown,
      fetchedAt: new Date().toISOString(),
      error: err instanceof Error ? err.message : 'Network error reaching GitHub Releases API',
    };
  }
}

export async function downloadAndVerifyReleaseApk(params: {
  downloadUrl: string;
  fileName: string;
  expectedSha256?: string;
}): Promise<{
  savedRelPath: string;
  sizeBytes: number;
  computedSha256: string;
  expectedSha256?: string;
  checksumVerified: boolean | null;
}> {
  const parsed = await validateExternalUrl(params.downloadUrl);
  const allowedHosts = new Set([
    'github.com',
    'objects.githubusercontent.com',
    'release-assets.githubusercontent.com',
  ]);
  if (parsed.protocol !== 'https:' || !allowedHosts.has(parsed.hostname.toLowerCase())) {
    throw new Error('APK download URL must originate from official GitHub HTTPS release hosts.');
  }

  const cleanName = path.basename(params.fileName || 'FURQUAN-AI-release.apk').replace(/[^A-Za-z0-9._-]/g, '_');
  const finalName = cleanName.toLowerCase().endsWith('.apk') ? cleanName : `${cleanName}.apk`;
  const relPath = `transfers/${finalName}`;
  const targetAbs = resolveConfinedPath(WORKSPACE_ROOT, relPath);
  fs.mkdirSync(path.dirname(targetAbs), { recursive: true });

  const res = await fetch(parsed.toString(), {
    headers: { 'User-Agent': 'FURQUAN-AI-Release-Downloader/1.1' },
  });
  if (!res.ok) {
    throw new Error(`APK download failed with HTTP ${res.status}`);
  }

  const buffer = Buffer.from(await res.arrayBuffer());
  fs.writeFileSync(targetAbs, buffer);
  const computedSha256 = crypto.createHash('sha256').update(buffer).digest('hex').toLowerCase();
  const expected = params.expectedSha256?.trim().toLowerCase() || undefined;
  const checksumVerified = expected ? computedSha256 === expected : null;

  if (expected && !checksumVerified) {
    fs.unlinkSync(targetAbs);
    throw new Error(
      `SHA-256 verification failed! Expected ${expected}, got ${computedSha256}. File deleted for safety.`
    );
  }

  return {
    savedRelPath: relPath,
    sizeBytes: buffer.length,
    computedSha256,
    expectedSha256: expected,
    checksumVerified,
  };
}
