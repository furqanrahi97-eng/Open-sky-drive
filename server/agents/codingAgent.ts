import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { PROJECTS_ROOT, WORKSPACE_ROOT, resolveConfinedPath } from '../security.ts';
import { ensureWorkspaceSeeded } from './fileAgent.ts';

const execFileAsync = promisify(execFile);

export type AllowedProjectAction = 'node_check' | 'node_run' | 'python_check' | 'python_run';

export async function runProjectVerification(params: {
  projectRelPath: string;
  entryFile: string;
  action: AllowedProjectAction;
}): Promise<{ exitCode: number; stdout: string; stderr: string }> {
  ensureWorkspaceSeeded();
  const projectDir = resolveConfinedPath(PROJECTS_ROOT, params.projectRelPath);
  const entryFull = resolveConfinedPath(projectDir, params.entryFile);

  if (!fs.existsSync(entryFull)) {
    throw new Error(`Entry file not found: ${params.entryFile}`);
  }

  let cmd: string;
  let args: string[];

  switch (params.action) {
    case 'node_check':
      cmd = 'node';
      args = ['--check', entryFull];
      break;
    case 'node_run':
      cmd = 'node';
      args = [entryFull];
      break;
    case 'python_check':
      cmd = 'python3';
      args = ['-m', 'py_compile', entryFull];
      break;
    case 'python_run':
      cmd = 'python3';
      args = [entryFull];
      break;
    default:
      throw new Error('Unsupported coding workspace action');
  }

  try {
    const { stdout, stderr } = await execFileAsync(cmd, args, {
      cwd: projectDir,
      timeout: 8000,
      maxBuffer: 256 * 1024,
    });
    return { exitCode: 0, stdout: stdout.trim(), stderr: stderr.trim() };
  } catch (err: unknown) {
    const execErr = err as { code?: number; stdout?: string; stderr?: string; message?: string };
    return {
      exitCode: typeof execErr.code === 'number' ? execErr.code : 1,
      stdout: (execErr.stdout || '').trim(),
      stderr: (execErr.stderr || execErr.message || 'Execution failed').trim(),
    };
  }
}

export async function getRepoGitStatus(): Promise<{ available: boolean; branch: string; files: string[] }> {
  try {
    const { stdout: branchOut } = await execFileAsync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], {
      cwd: process.cwd(),
      timeout: 3000,
    });
    const { stdout: statusOut } = await execFileAsync('git', ['status', '--short'], {
      cwd: process.cwd(),
      timeout: 3000,
    });
    return {
      available: true,
      branch: branchOut.trim() || 'main',
      files: statusOut
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean)
        .slice(0, 40),
    };
  } catch {
    return { available: false, branch: 'uninitialized', files: [] };
  }
}

export function createProjectTemplate(projectName: string, template: 'node' | 'python' | 'web'): string {
  ensureWorkspaceSeeded();
  const safeName = projectName.replace(/[^a-zA-Z0-9_-]/g, '-').toLowerCase() || 'furquan-project';
  const dir = resolveConfinedPath(PROJECTS_ROOT, safeName);
  fs.mkdirSync(dir, { recursive: true });

  if (template === 'python') {
    fs.writeFileSync(
      path.join(dir, 'app.py'),
      `def main():\n    print("Hello from ${safeName}")\n\nif __name__ == "__main__":\n    main()\n`,
      'utf8'
    );
  } else if (template === 'web') {
    fs.writeFileSync(
      path.join(dir, 'index.html'),
      `<!doctype html>\n<html><body><h1>${safeName}</h1><script src="./app.js"></script></body></html>\n`,
      'utf8'
    );
    fs.writeFileSync(path.join(dir, 'app.js'), `console.log("Loaded ${safeName}");\n`, 'utf8');
  } else {
    fs.writeFileSync(
      path.join(dir, 'index.js'),
      `console.log("Project ${safeName} running cleanly");\n`,
      'utf8'
    );
  }

  return path.relative(WORKSPACE_ROOT, dir).replace(/\\/g, '/');
}
