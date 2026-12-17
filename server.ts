import 'dotenv/config';
import express from 'express';
import http from 'node:http';
import path from 'node:path';
import { WebSocket, WebSocketServer } from 'ws';
import { getDb } from './server/db.ts';
import { SPECIALIZED_AGENTS } from './server/ai/agents.ts';
import { getModelProviderStatus } from './server/ai/modelRouter.ts';
import { FurquanOrchestrator } from './server/ai/orchestrator.ts';
import { completePairing, createPairingChallenge, revokePairedDevice } from './server/pairing.ts';
import { sha256Hex } from './server/security.ts';
import {
  analyzeWorkspaceDocument,
  copyWorkspaceEntry,
  createWorkspaceFolder,
  createZipArchive,
  deleteWorkspaceEntry,
  ensureWorkspaceSeeded,
  extractZipArchive,
  listWorkspaceFiles,
  readWorkspaceFile,
  renameOrMoveWorkspaceEntry,
  writeWorkspaceFile,
} from './server/agents/fileAgent.ts';
import {
  createProjectTemplate,
  getRepoGitStatus,
  runProjectVerification,
} from './server/agents/codingAgent.ts';
import { researchPublicWebPage } from './server/agents/browserAgent.ts';

const PORT = Number(process.env.PORT || 3000);

export async function createFurquanServer() {
  const app = express();
  app.use(express.json({ limit: '2mb' }));

  const db = getDb();
  ensureWorkspaceSeeded();

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws' });

  const clients = new Set<WebSocket>();
  function broadcast(event: { type: string; payload: unknown }) {
    const serialized = JSON.stringify(event);
    for (const ws of clients) {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(serialized);
      }
    }
  }

  const orchestrator = new FurquanOrchestrator(db, broadcast);

  wss.on('connection', (ws, req) => {
    clients.add(ws);
    const url = new URL(req.url || '/ws', `http://${req.headers.host || 'localhost'}`);
    const deviceToken = url.searchParams.get('deviceToken');
    let authenticatedDevice = deviceToken ? db.verifyDeviceToken(sha256Hex(deviceToken)) : null;

    if (authenticatedDevice) {
      broadcast({ type: 'device_update', payload: db.listDevices() });
    }

    ws.send(
      JSON.stringify({
        type: 'connected',
        payload: {
          authenticatedDevice,
          devices: db.listDevices(),
        },
      })
    );

    ws.on('message', async (raw) => {
      try {
        const msg = JSON.parse(raw.toString()) as { type?: string; payload?: Record<string, unknown> };
        if (msg.type === 'ping') {
          ws.send(JSON.stringify({ type: 'pong', payload: { ts: Date.now() } }));
          return;
        }
        if (msg.type === 'cross_command') {
          const prompt = String(msg.payload?.prompt || '').trim();
          const sourceDevice = (msg.payload?.sourceDevice as 'windows' | 'android' | 'web') || 'android';
          if (sourceDevice !== 'web' && !authenticatedDevice) {
            ws.send(JSON.stringify({ type: 'error', payload: 'Device authentication required' }));
            return;
          }
          if (prompt) {
            await orchestrator.submitInstruction({
              prompt,
              sessionId: String(msg.payload?.sessionId || 'default'),
              sourceDevice,
            });
          }
        }
      } catch {
        // ignore malformed frames
      }
    });

    ws.on('close', () => {
      clients.delete(ws);
      if (authenticatedDevice) {
        db.setDeviceStatus(authenticatedDevice.id, 'disconnected');
        broadcast({ type: 'device_update', payload: db.listDevices() });
      }
    });
  });

  // Health
  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', service: 'FURQUAN AI', port: PORT });
  });

  // Full dashboard snapshot
  app.get('/api/state', async (_req, res) => {
    try {
      const preferences = db.getPreferences();
      const providerStatus = await getModelProviderStatus(preferences);
      res.json({
        preferences,
        providerStatus,
        agents: SPECIALIZED_AGENTS,
        tasks: db.listTasks(30),
        messages: db.getMessages('default', 100),
        devices: db.listDevices(),
        auditLogs: db.listAuditLogs(40),
        memory: db.searchMemory(''),
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to load state' });
    }
  });

  // Preferences
  app.put('/api/preferences', async (req, res) => {
    try {
      const updated = db.updatePreferences(req.body || {});
      const providerStatus = await getModelProviderStatus(updated);
      broadcast({ type: 'preferences_update', payload: { preferences: updated, providerStatus } });
      res.json({ preferences: updated, providerStatus });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid preferences' });
    }
  });

  // Chat / Orchestrator submit
  app.post('/api/chat', async (req, res) => {
    try {
      const prompt = String(req.body?.prompt || '').trim();
      if (!prompt) {
        res.status(400).json({ error: 'Prompt is required' });
        return;
      }
      const sourceDevice = (req.body?.sourceDevice as 'windows' | 'android' | 'web') || 'web';
      const sessionId = String(req.body?.sessionId || 'default');
      const language = (req.body?.language as 'en' | 'hi' | 'hinglish') || 'en';

      // Verify Bearer token when external paired device submits via HTTP
      const authHeader = req.headers.authorization;
      if (authHeader?.startsWith('Bearer ')) {
        const token = authHeader.slice(7).trim();
        const device = db.verifyDeviceToken(sha256Hex(token));
        if (!device) {
          res.status(401).json({ error: 'Invalid or revoked device token' });
          return;
        }
      }

      const result = await orchestrator.submitInstruction({
        prompt,
        sessionId,
        sourceDevice,
        language,
      });
      res.json(result);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Orchestration failed' });
    }
  });

  // Task actions: approve, deny, pause, resume, cancel, retry
  app.post('/api/tasks/:id/action', async (req, res) => {
    try {
      const action = req.body?.action as 'approve' | 'deny' | 'pause' | 'resume' | 'cancel' | 'retry';
      if (!['approve', 'deny', 'pause', 'resume', 'cancel', 'retry'].includes(action)) {
        res.status(400).json({ error: 'Invalid task action' });
        return;
      }
      const task = await orchestrator.handleTaskAction(req.params.id, action);
      res.json({ task });
    } catch (err) {
      res.status(404).json({ error: err instanceof Error ? err.message : 'Task action failed' });
    }
  });

  // Emergency Stop
  app.post('/api/emergency-stop', (_req, res) => {
    const stoppedCount = orchestrator.emergencyStopAll();
    res.json({ stoppedCount });
  });

  // Device Pairing & Revocation
  app.get('/api/devices', (_req, res) => {
    res.json({ devices: db.listDevices() });
  });

  app.post('/api/pairing/challenge', async (req, res) => {
    try {
      const origin =
        process.env.APP_URL ||
        `${req.protocol}://${req.get('host') || `localhost:${PORT}`}`;
      const challenge = await createPairingChallenge(db, origin);
      res.json(challenge);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to create QR challenge' });
    }
  });

  app.post('/api/pairing/complete', (req, res) => {
    try {
      const { code, deviceName, platform, connectionMode, capabilities } = req.body || {};
      if (!code || !deviceName || !platform) {
        res.status(400).json({ error: 'code, deviceName, and platform are required' });
        return;
      }
      const result = completePairing(db, {
        code: String(code),
        deviceName: String(deviceName),
        platform: platform === 'windows' ? 'windows' : platform === 'android' ? 'android' : 'web',
        connectionMode,
        capabilities,
      });
      broadcast({ type: 'device_update', payload: db.listDevices() });
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Pairing failed' });
    }
  });

  app.post('/api/devices/:id/revoke', (req, res) => {
    revokePairedDevice(db, req.params.id);
    const devices = db.listDevices();
    broadcast({ type: 'device_update', payload: devices });
    res.json({ devices });
  });

  // Sandboxed File & Document Agent routes
  app.get('/api/files', (req, res) => {
    try {
      const dir = String(req.query.dir || '');
      res.json({ files: listWorkspaceFiles(dir) });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to list files' });
    }
  });

  app.get('/api/files/read', (req, res) => {
    try {
      const p = String(req.query.path || '');
      res.json(readWorkspaceFile(p));
    } catch (err) {
      res.status(404).json({ error: err instanceof Error ? err.message : 'File not found' });
    }
  });

  app.post('/api/files/write', (req, res) => {
    try {
      const { path: filePath, content } = req.body || {};
      if (!filePath || typeof content !== 'string') {
        res.status(400).json({ error: 'path and string content are required' });
        return;
      }
      const result = writeWorkspaceFile(String(filePath), content);
      db.logAudit({
        actorDevice: 'web-console',
        action: 'file_write',
        resource: result.path,
        decision: 'allowed',
        details: `Saved ${result.size} bytes (SHA-256 ${result.sha256.slice(0, 12)})`,
      });
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to write file' });
    }
  });

  app.post('/api/files/folder', (req, res) => {
    try {
      const folderPath = createWorkspaceFolder(String(req.body?.path || ''));
      res.json({ path: folderPath });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to create folder' });
    }
  });

  app.post('/api/files/copy', (req, res) => {
    try {
      const out = copyWorkspaceEntry(String(req.body?.from || ''), String(req.body?.to || ''));
      res.json({ path: out });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to copy' });
    }
  });

  app.post('/api/files/rename', (req, res) => {
    try {
      const out = renameOrMoveWorkspaceEntry(String(req.body?.from || ''), String(req.body?.to || ''));
      res.json({ path: out });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to rename' });
    }
  });

  app.post('/api/files/delete', (req, res) => {
    try {
      const { path: targetPath, confirmed } = req.body || {};
      if (!confirmed) {
        res.status(403).json({ error: 'Explicit user confirmation required to delete files' });
        return;
      }
      deleteWorkspaceEntry(String(targetPath || ''));
      db.logAudit({
        actorDevice: 'user',
        action: 'file_delete',
        resource: String(targetPath),
        decision: 'allowed',
        details: 'Confirmed deletion in workspace',
      });
      res.json({ deleted: targetPath });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to delete' });
    }
  });

  app.post('/api/files/zip', (req, res) => {
    try {
      const resZip = createZipArchive(String(req.body?.source || ''), String(req.body?.outZip || ''));
      res.json(resZip);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'ZIP creation failed' });
    }
  });

  app.post('/api/files/unzip', (req, res) => {
    try {
      const resUnzip = extractZipArchive(String(req.body?.zipPath || ''), String(req.body?.destDir || ''));
      res.json(resUnzip);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'ZIP extraction failed' });
    }
  });

  app.post('/api/files/analyze', (req, res) => {
    try {
      res.json(analyzeWorkspaceDocument(String(req.body?.path || '')));
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Document analysis failed' });
    }
  });

  // Coding Workspace routes
  app.post('/api/coding/create', (req, res) => {
    try {
      const { name, template } = req.body || {};
      const projectPath = createProjectTemplate(
        String(name || 'new-app'),
        template === 'python' || template === 'web' ? template : 'node'
      );
      res.json({ projectPath });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Project creation failed' });
    }
  });

  app.post('/api/coding/run', async (req, res) => {
    try {
      const { project, entryFile, action } = req.body || {};
      const result = await runProjectVerification({
        projectRelPath: String(project || ''),
        entryFile: String(entryFile || ''),
        action,
      });
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Run failed' });
    }
  });

  app.get('/api/coding/git', async (_req, res) => {
    res.json(await getRepoGitStatus());
  });

  // Browser Research Agent route
  app.post('/api/browser/research', async (req, res) => {
    try {
      const prefs = db.getPreferences();
      if (prefs.offlineMode) {
        res.status(403).json({ error: 'Offline Mode is active. Disable Offline Mode to fetch live web pages.' });
        return;
      }
      const url = String(req.body?.url || '').trim();
      const page = await researchPublicWebPage(url);
      res.json(page);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Web research failed' });
    }
  });

  // Memory management routes
  app.get('/api/memory', (req, res) => {
    const q = String(req.query.q || '');
    res.json({ items: db.searchMemory(q) });
  });

  app.post('/api/memory', (req, res) => {
    const { category, key, value } = req.body || {};
    if (!key || !value) {
      res.status(400).json({ error: 'key and value are required' });
      return;
    }
    const item = db.upsertMemory(category || 'preference', String(key), String(value));
    res.json({ item });
  });

  app.delete('/api/memory/:id', (req, res) => {
    db.deleteMemoryItem(req.params.id);
    res.json({ deleted: req.params.id });
  });

  app.post('/api/memory/clear', (_req, res) => {
    db.clearAllMemory();
    res.json({ cleared: true });
  });

  app.get('/api/memory/export', (_req, res) => {
    res.json(db.exportMemoryBundle());
  });

  // Vite middleware in dev, static dist in prod
  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  return { app, server, db };
}

const isMainEntry =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname);

if (isMainEntry) {
  createFurquanServer().then(({ server }) => {
    server.listen(PORT, '0.0.0.0', () => {
      console.log(`FURQUAN AI backend listening on http://0.0.0.0:${PORT}`);
    });
  });
}
