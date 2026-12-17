import fs from 'node:fs';
import path from 'node:path';
import AdmZip from 'adm-zip';
import type { WorkspaceFileEntry } from '../../shared/types.ts';
import {
  DOCUMENTS_ROOT,
  PROJECTS_ROOT,
  TRANSFERS_ROOT,
  WORKSPACE_ROOT,
  resolveConfinedPath,
  sha256Hex,
} from '../security.ts';

export function ensureWorkspaceSeeded(): void {
  fs.mkdirSync(PROJECTS_ROOT, { recursive: true });
  fs.mkdirSync(DOCUMENTS_ROOT, { recursive: true });
  fs.mkdirSync(TRANSFERS_ROOT, { recursive: true });

  const starterDir = path.join(PROJECTS_ROOT, 'starter-automation');
  if (!fs.existsSync(starterDir)) {
    fs.mkdirSync(starterDir, { recursive: true });
    fs.writeFileSync(
      path.join(starterDir, 'main.py'),
      [
        '"""Sample cross-platform automation script inside FURQUAN AI workspace."""',
        'import json',
        'import platform',
        '',
        'def report_status():',
        '    return {"runtime": platform.system(), "status": "ready"}',
        '',
        'if __name__ == "__main__":',
        '    print(json.dumps(report_status()))',
        '',
      ].join('\n'),
      'utf8'
    );
    fs.writeFileSync(
      path.join(starterDir, 'index.js'),
      [
        'export function summarizeWorkspace(name) {',
        '  return `Workspace ${name} verified`;',
        '}',
        '',
        'console.log(summarizeWorkspace("starter-automation"));',
        '',
      ].join('\n'),
      'utf8'
    );
  }

  const readmeDoc = path.join(DOCUMENTS_ROOT, 'getting-started.txt');
  if (!fs.existsSync(readmeDoc)) {
    fs.writeFileSync(
      readmeDoc,
      [
        'FURQUAN AI Workspace Documents',
        '==============================',
        'All files in workspace/ are sandboxed with path-traversal protection and SHA-256 integrity verification.',
        'You can create notes, analyze CSV/JSON/TXT files, extract ZIP archives, and transfer files to paired devices.',
      ].join('\n'),
      'utf8'
    );
  }
}

export function listWorkspaceFiles(relDir = ''): WorkspaceFileEntry[] {
  ensureWorkspaceSeeded();
  const targetDir = resolveConfinedPath(WORKSPACE_ROOT, relDir);
  if (!fs.existsSync(targetDir)) {
    throw new Error('Directory does not exist');
  }
  const entries = fs.readdirSync(targetDir, { withFileTypes: true });
  return entries
    .map((entry): WorkspaceFileEntry => {
      const fullPath = path.join(targetDir, entry.name);
      const stat = fs.statSync(fullPath);
      const relPath = path.relative(WORKSPACE_ROOT, fullPath).replace(/\\/g, '/');
      return {
        name: entry.name,
        path: relPath,
        type: entry.isDirectory() ? 'directory' : 'file',
        size: entry.isDirectory() ? 0 : stat.size,
        modifiedAt: stat.mtime.toISOString(),
        sha256: entry.isFile() && stat.size <= 2 * 1024 * 1024 ? sha256Hex(fs.readFileSync(fullPath)) : undefined,
      };
    })
    .sort((a, b) => (a.type === b.type ? a.name.localeCompare(b.name) : a.type === 'directory' ? -1 : 1));
}

export function readWorkspaceFile(relPath: string): { path: string; content: string; sha256: string; size: number } {
  ensureWorkspaceSeeded();
  const fullPath = resolveConfinedPath(WORKSPACE_ROOT, relPath);
  if (!fs.existsSync(fullPath) || fs.statSync(fullPath).isDirectory()) {
    throw new Error('File not found');
  }
  const buf = fs.readFileSync(fullPath);
  return {
    path: path.relative(WORKSPACE_ROOT, fullPath).replace(/\\/g, '/'),
    content: buf.toString('utf8'),
    sha256: sha256Hex(buf),
    size: buf.length,
  };
}

export function writeWorkspaceFile(relPath: string, content: string): { path: string; sha256: string; size: number } {
  ensureWorkspaceSeeded();
  const fullPath = resolveConfinedPath(WORKSPACE_ROOT, relPath);
  fs.mkdirSync(path.dirname(fullPath), { recursive: true });
  const buf = Buffer.from(content, 'utf8');
  fs.writeFileSync(fullPath, buf);
  return {
    path: path.relative(WORKSPACE_ROOT, fullPath).replace(/\\/g, '/'),
    sha256: sha256Hex(buf),
    size: buf.length,
  };
}

export function createWorkspaceFolder(relPath: string): string {
  ensureWorkspaceSeeded();
  const fullPath = resolveConfinedPath(WORKSPACE_ROOT, relPath);
  fs.mkdirSync(fullPath, { recursive: true });
  return path.relative(WORKSPACE_ROOT, fullPath).replace(/\\/g, '/');
}

export function renameOrMoveWorkspaceEntry(fromRel: string, toRel: string): string {
  ensureWorkspaceSeeded();
  const src = resolveConfinedPath(WORKSPACE_ROOT, fromRel);
  const dst = resolveConfinedPath(WORKSPACE_ROOT, toRel);
  if (!fs.existsSync(src)) throw new Error('Source path not found');
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  fs.renameSync(src, dst);
  return path.relative(WORKSPACE_ROOT, dst).replace(/\\/g, '/');
}

export function copyWorkspaceEntry(fromRel: string, toRel: string): string {
  ensureWorkspaceSeeded();
  const src = resolveConfinedPath(WORKSPACE_ROOT, fromRel);
  const dst = resolveConfinedPath(WORKSPACE_ROOT, toRel);
  if (!fs.existsSync(src)) throw new Error('Source path not found');
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  fs.cpSync(src, dst, { recursive: true });
  return path.relative(WORKSPACE_ROOT, dst).replace(/\\/g, '/');
}

export function deleteWorkspaceEntry(relPath: string): void {
  ensureWorkspaceSeeded();
  const target = resolveConfinedPath(WORKSPACE_ROOT, relPath);
  if (target === WORKSPACE_ROOT) {
    throw new Error('Cannot delete workspace root');
  }
  if (!fs.existsSync(target)) throw new Error('Target path not found');
  fs.rmSync(target, { recursive: true, force: true });
}

export function createZipArchive(sourceRel: string, outZipRel: string): { zipPath: string; sha256: string; entries: number } {
  ensureWorkspaceSeeded();
  const src = resolveConfinedPath(WORKSPACE_ROOT, sourceRel);
  const out = resolveConfinedPath(WORKSPACE_ROOT, outZipRel);
  if (!fs.existsSync(src)) throw new Error('Source path not found');

  const zip = new AdmZip();
  const stat = fs.statSync(src);
  if (stat.isDirectory()) {
    zip.addLocalFolder(src);
  } else {
    zip.addLocalFile(src);
  }
  fs.mkdirSync(path.dirname(out), { recursive: true });
  const buf = zip.toBuffer();
  fs.writeFileSync(out, buf);
  return {
    zipPath: path.relative(WORKSPACE_ROOT, out).replace(/\\/g, '/'),
    sha256: sha256Hex(buf),
    entries: zip.getEntries().length,
  };
}

export function extractZipArchive(zipRel: string, destDirRel: string): { extractedCount: number; destDir: string } {
  ensureWorkspaceSeeded();
  const zipFull = resolveConfinedPath(WORKSPACE_ROOT, zipRel);
  const destFull = resolveConfinedPath(WORKSPACE_ROOT, destDirRel);
  if (!fs.existsSync(zipFull)) throw new Error('ZIP file not found');

  const zip = new AdmZip(zipFull);
  const entries = zip.getEntries();
  fs.mkdirSync(destFull, { recursive: true });
  let extractedCount = 0;

  for (const entry of entries) {
    if (entry.isDirectory) continue;
    // Zip-slip protection using resolveConfinedPath
    const targetFile = resolveConfinedPath(destFull, entry.entryName);
    fs.mkdirSync(path.dirname(targetFile), { recursive: true });
    fs.writeFileSync(targetFile, entry.getData());
    extractedCount += 1;
  }

  return {
    extractedCount,
    destDir: path.relative(WORKSPACE_ROOT, destFull).replace(/\\/g, '/'),
  };
}

export function analyzeWorkspaceDocument(relPath: string): {
  path: string;
  extension: string;
  lineCount: number;
  wordCount: number;
  charCount: number;
  sha256: string;
  preview: string;
  structuredSummary?: Record<string, unknown>;
} {
  const file = readWorkspaceFile(relPath);
  const ext = path.extname(file.path).toLowerCase();
  const lines = file.content.split(/\r?\n/);
  const words = file.content.trim() ? file.content.trim().split(/\s+/).length : 0;

  let structuredSummary: Record<string, unknown> | undefined;
  if (ext === '.csv' && lines.length > 0) {
    const headers = lines[0].split(',').map((h) => h.trim());
    structuredSummary = {
      format: 'CSV',
      columns: headers,
      rowCount: Math.max(0, lines.filter((l) => l.trim()).length - 1),
    };
  } else if (ext === '.json') {
    try {
      const parsed = JSON.parse(file.content);
      structuredSummary = {
        format: 'JSON',
        topLevelType: Array.isArray(parsed) ? 'array' : typeof parsed,
        keys: typeof parsed === 'object' && parsed && !Array.isArray(parsed) ? Object.keys(parsed) : undefined,
        length: Array.isArray(parsed) ? parsed.length : undefined,
      };
    } catch {
      structuredSummary = { format: 'JSON', valid: false };
    }
  }

  return {
    path: file.path,
    extension: ext || '.txt',
    lineCount: lines.length,
    wordCount: words,
    charCount: file.content.length,
    sha256: file.sha256,
    preview: file.content.slice(0, 1200),
    structuredSummary,
  };
}
