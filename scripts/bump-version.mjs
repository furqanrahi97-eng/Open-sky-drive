#!/usr/bin/env node
/**
 * FURQUAN AI — Automated Semantic Version & Tag Manager
 * Usage:
 *   node scripts/bump-version.mjs <patch|minor|major|vX.Y.Z> [--beta] [--dry-run] [--force-overwrite]
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const ROOT = process.cwd();
const VERSION_FILE = path.join(ROOT, 'version.json');
const CHANGELOG_FILE = path.join(ROOT, 'CHANGELOG.md');

export function parseSemver(input) {
  const clean = String(input).trim().replace(/^v/i, '');
  const m = clean.match(/^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/);
  if (!m) return null;
  return {
    major: Number(m[1]),
    minor: Number(m[2]),
    patch: Number(m[3]),
    prerelease: m[4] || '',
  };
}

export function computeNextVersion(currentVersion, bumpOrExplicit, isBeta = false) {
  const parsedCurrent = parseSemver(currentVersion);
  if (!parsedCurrent) throw new Error(`Invalid current version: ${currentVersion}`);

  let next;
  if (bumpOrExplicit === 'patch') {
    next = { major: parsedCurrent.major, minor: parsedCurrent.minor, patch: parsedCurrent.patch + 1, prerelease: '' };
  } else if (bumpOrExplicit === 'minor') {
    next = { major: parsedCurrent.major, minor: parsedCurrent.minor + 1, patch: 0, prerelease: '' };
  } else if (bumpOrExplicit === 'major') {
    next = { major: parsedCurrent.major + 1, minor: 0, patch: 0, prerelease: '' };
  } else {
    const explicit = parseSemver(bumpOrExplicit);
    if (!explicit) {
      throw new Error(`Invalid bump type or semver "${bumpOrExplicit}". Use patch, minor, major, or vX.Y.Z.`);
    }
    next = explicit;
  }

  if (isBeta && !next.prerelease) {
    next.prerelease = 'beta.1';
  }
  const versionName = next.prerelease
    ? `${next.major}.${next.minor}.${next.patch}-${next.prerelease}`
    : `${next.major}.${next.minor}.${next.patch}`;

  return {
    versionName,
    tagName: `v${versionName}`,
    channel: next.prerelease ? 'beta' : 'stable',
  };
}

function listExistingGitTags() {
  try {
    const out = execFileSync('git', ['tag', '-l'], { cwd: ROOT, stdio: ['ignore', 'pipe', 'ignore'] }).toString();
    return out.split(/\r?\n/).map((t) => t.trim()).filter(Boolean);
  } catch {
    return [];
  }
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname);

if (isMain) {
  const args = process.argv.slice(2);
  const bumpArg = args.find((a) => !a.startsWith('--')) || 'patch';
  const isBeta = args.includes('--beta');
  const dryRun = args.includes('--dry-run');
  const forceOverwrite = args.includes('--force-overwrite');

  const current = JSON.parse(fs.readFileSync(VERSION_FILE, 'utf8'));
  const next = computeNextVersion(current.versionName, bumpArg, isBeta);
  const nextCode = Number(current.versionCode || 1) + 1;

  const existingTags = listExistingGitTags();
  if (existingTags.includes(next.tagName) && !forceOverwrite) {
    console.error(`Error: Git tag "${next.tagName}" already exists. Refusing to create duplicate or overwrite stable release.`);
    process.exit(1);
  }

  const updated = {
    ...current,
    versionName: next.versionName,
    versionCode: nextCode,
    channel: next.channel,
  };

  if (dryRun) {
    console.log(JSON.stringify({ dryRun: true, ...updated, tagName: next.tagName }, null, 2));
    process.exit(0);
  }

  fs.writeFileSync(VERSION_FILE, JSON.stringify(updated, null, 2) + '\n', 'utf8');

  if (fs.existsSync(CHANGELOG_FILE)) {
    const today = new Date().toISOString().slice(0, 10);
    const existingLog = fs.readFileSync(CHANGELOG_FILE, 'utf8');
    if (!existingLog.includes(`## [${next.versionName}]`)) {
      const entry = `\n## [${next.versionName}] - ${today}\n\n### Changes\n- Automated release ${next.tagName} (Android versionCode ${nextCode}).\n`;
      const marker = '---\n';
      const idx = existingLog.indexOf(marker);
      const updatedLog =
        idx !== -1
          ? existingLog.slice(0, idx + marker.length) + entry + existingLog.slice(idx + marker.length)
          : existingLog + entry;
      fs.writeFileSync(CHANGELOG_FILE, updatedLog, 'utf8');
    }
  }

  console.log(`Updated version.json -> ${next.tagName} (versionCode ${nextCode}, channel: ${next.channel})`);
  console.log(`Next commands to publish via GitHub Actions:`);
  console.log(`  git add version.json CHANGELOG.md`);
  console.log(`  git commit -m "chore(release): ${next.tagName}"`);
  console.log(`  git tag -a ${next.tagName} -m "FURQUAN AI ${next.tagName}"`);
  console.log(`  git push origin main --follow-tags`);
}
