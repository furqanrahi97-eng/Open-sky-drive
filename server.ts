import 'dotenv/config';
import crypto from 'node:crypto';
import express from 'express';
import http from 'node:http';
import path from 'node:path';
import { WebSocket, WebSocketServer } from 'ws';
import type { ModelConfig, MultimodalAttachment, ProviderPluginId } from './shared/types.ts';
import { getDb } from './server/db.ts';
import { SPECIALIZED_AGENTS } from './server/ai/agents.ts';
import { PROVIDER_PLUGINS, getPluginMetadata } from './server/ai/providerPlugins.ts';
import { getModelProviderStatus, testModelConfigConnection } from './server/ai/modelRouter.ts';
import { FurquanOrchestrator } from './server/ai/orchestrator.ts';
import { completePairing, createPairingChallenge, revokePairedDevice } from './server/pairing.ts';
import { sha256Hex } from './server/security.ts';
import { isPersistentVaultKeyConfigured } from './server/vault.ts';
import {
  downloadAndVerifyReleaseApk,
  fetchReleasesStatus,
  previewVersionBump,
  validateGitHubRepoSlug,
} from './server/releases.ts';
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
  app.use(express.json({ limit: '8mb' }));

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
    const authenticatedDevice = deviceToken ? db.verifyDeviceToken(sha256Hex(deviceToken)) : null;

    if (authenticatedDevice) {
      broadcast({ type: 'device_update', payload: db.listDevices() });
    }

    // Never include credential vault secrets in WebSocket payloads; share safe model metadata only.
    ws.send(
      JSON.stringify({
        type: 'connected',
        payload: {
          authenticatedDevice,
          devices: db.listDevices(),
          compatibleModels: db.listModelConfigs().map((m) => ({
            id: m.id,
            label: m.label,
            providerId: m.providerId,
            modelId: m.modelId,
            capabilities: m.capabilities,
            healthStatus: m.healthStatus,
          })),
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

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', service: 'FURQUAN AI', port: PORT });
  });

  // Full dashboard snapshot (safe: never returns raw keys)
  app.get('/api/state', async (req, res) => {
    try {
      const sessionId = String(req.query.sessionId || 'default');
      const preferences = db.getPreferences();
      const providerStatus = await getModelProviderStatus(preferences, db);
      res.json({
        preferences,
        providerStatus,
        plugins: PROVIDER_PLUGINS,
        modelConfigs: db.listModelConfigs(),
        usageSummary: db.getUsageSummary(),
        conversations: db.listConversations(''),
        agents: SPECIALIZED_AGENTS,
        tasks: db.listTasks(30),
        messages: db.getMessages(sessionId, 150),
        devices: db.listDevices(),
        auditLogs: db.listAuditLogs(40),
        memory: db.searchMemory(''),
        privacyStatus: {
          vaultEncryption: 'AES-256-GCM',
          persistentVaultKeyConfigured: isPersistentVaultKeyConfigured(),
          storedKeyCount: db.getVaultStats().storedKeyCount,
          keysSyncedToDevices: false,
        },
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to load state' });
    }
  });

  app.put('/api/preferences', async (req, res) => {
    try {
      const updated = db.updatePreferences(req.body || {});
      const providerStatus = await getModelProviderStatus(updated, db);
      broadcast({ type: 'preferences_update', payload: { preferences: updated, providerStatus } });
      res.json({ preferences: updated, providerStatus });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid preferences' });
    }
  });

  // --- Universal AI Model Manager Routes ---
  app.get('/api/models/plugins', (_req, res) => {
    res.json({ plugins: PROVIDER_PLUGINS });
  });

  app.get('/api/models/configs', (_req, res) => {
    res.json({ configs: db.listModelConfigs() });
  });

  app.post('/api/models/configs', (req, res) => {
    try {
      const body = req.body || {};
      const providerId = String(body.providerId || 'custom_openai') as ProviderPluginId;
      const plugin = getPluginMetadata(providerId);
      const id = String(body.id || `${providerId}-${crypto.randomUUID().slice(0, 8)}`);
      const now = new Date().toISOString();

      const config = db.upsertModelConfig(
        {
          id,
          providerId,
          label: String(body.label || `${plugin.displayName} (${body.modelId || 'default'})`).trim(),
          modelId: String(body.modelId || plugin.suggestedModels[0]?.id || 'default').trim(),
          baseUrl: String(body.baseUrl || plugin.defaultBaseUrl).trim(),
          usesServerEnvKey: Boolean(body.usesServerEnvKey),
          isLocal: body.isLocal !== undefined ? Boolean(body.isLocal) : plugin.isLocal,
          pricingTier: body.pricingTier || plugin.pricingTier,
          capabilities: Array.isArray(body.capabilities)
            ? body.capabilities
            : plugin.supportedCapabilities,
          enabled: body.enabled !== undefined ? Boolean(body.enabled) : true,
          priority: Number(body.priority ?? 10),
          healthStatus: 'untested',
          inputCostPer1M: Number(body.inputCostPer1M ?? 0),
          outputCostPer1M: Number(body.outputCostPer1M ?? 0),
          createdAt: now,
          updatedAt: now,
        },
        typeof body.apiKey === 'string' && body.apiKey.trim() ? body.apiKey.trim() : undefined
      );

      db.logAudit({
        actorDevice: 'web-console',
        action: 'save_model_config',
        resource: `${config.providerId}:${config.modelId}`,
        decision: 'allowed',
        details: body.apiKey
          ? 'Saved provider configuration with encrypted API key in server vault'
          : 'Saved provider configuration',
      });

      res.json({ config, configs: db.listModelConfigs() });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to save model config' });
    }
  });

  app.post('/api/models/configs/:id/test', async (req, res) => {
    try {
      const cfg = db.getModelConfig(req.params.id);
      if (!cfg) {
        res.status(404).json({ error: 'Model configuration not found' });
        return;
      }
      const tested = await testModelConfigConnection(db, cfg);
      res.json({ config: tested });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Connection test failed' });
    }
  });

  app.delete('/api/models/configs/:id', (req, res) => {
    db.deleteModelConfig(req.params.id);
    res.json({ deleted: req.params.id, configs: db.listModelConfigs() });
  });

  app.get('/api/models/export', (_req, res) => {
    // Export strictly without API keys or vault ciphertexts
    const configs = db.listModelConfigs().map((c) => ({
      providerId: c.providerId,
      label: c.label,
      modelId: c.modelId,
      baseUrl: c.baseUrl,
      isLocal: c.isLocal,
      pricingTier: c.pricingTier,
      capabilities: c.capabilities,
      enabled: c.enabled,
      priority: c.priority,
      inputCostPer1M: c.inputCostPer1M,
      outputCostPer1M: c.outputCostPer1M,
    }));
    res.json({ exportedAt: new Date().toISOString(), configs });
  });

  app.post('/api/models/import', (req, res) => {
    try {
      const list = Array.isArray(req.body?.configs) ? (req.body.configs as Array<Partial<ModelConfig>>) : [];
      const imported: ModelConfig[] = [];
      const now = new Date().toISOString();
      for (const item of list) {
        if (!item.providerId || !item.modelId) continue;
        const plugin = getPluginMetadata(item.providerId);
        const saved = db.upsertModelConfig({
          id: `${item.providerId}-${crypto.randomUUID().slice(0, 8)}`,
          providerId: item.providerId,
          label: String(item.label || `${plugin.displayName} ${item.modelId}`),
          modelId: String(item.modelId),
          baseUrl: String(item.baseUrl || plugin.defaultBaseUrl),
          usesServerEnvKey: false,
          isLocal: item.isLocal !== undefined ? Boolean(item.isLocal) : plugin.isLocal,
          pricingTier: item.pricingTier || plugin.pricingTier,
          capabilities: Array.isArray(item.capabilities)
            ? item.capabilities
            : plugin.supportedCapabilities,
          enabled: item.enabled !== undefined ? Boolean(item.enabled) : true,
          priority: Number(item.priority ?? 20),
          healthStatus: 'untested',
          inputCostPer1M: Number(item.inputCostPer1M ?? 0),
          outputCostPer1M: Number(item.outputCostPer1M ?? 0),
          createdAt: now,
          updatedAt: now,
        });
        imported.push(saved);
      }
      res.json({ importedCount: imported.length, configs: db.listModelConfigs() });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Import failed' });
    }
  });

  app.get('/api/models/usage', (_req, res) => {
    res.json({ usage: db.getUsageSummary() });
  });

  // --- Multi-Conversation Management Routes ---
  app.get('/api/conversations', (req, res) => {
    const q = String(req.query.q || '');
    res.json({ conversations: db.listConversations(q) });
  });

  app.post('/api/conversations', (req, res) => {
    const conv = db.createConversation({
      title: req.body?.title,
      preferredConfigId: req.body?.preferredConfigId,
    });
    res.json({ conversation: conv, conversations: db.listConversations('') });
  });

  app.patch('/api/conversations/:id', (req, res) => {
    const updated = db.updateConversation(req.params.id, {
      title: req.body?.title,
      pinned: req.body?.pinned,
      preferredConfigId: req.body?.preferredConfigId,
    });
    if (!updated) {
      res.status(404).json({ error: 'Conversation not found' });
      return;
    }
    res.json({ conversation: updated, conversations: db.listConversations('') });
  });

  app.delete('/api/conversations/:id', (req, res) => {
    db.deleteConversation(req.params.id);
    res.json({ deleted: req.params.id, conversations: db.listConversations('') });
  });

  app.get('/api/conversations/:id/messages', (req, res) => {
    res.json({ messages: db.getMessages(req.params.id, 200) });
  });

  // --- Privacy & Vault Routes ---
  app.get('/api/privacy/status', (_req, res) => {
    res.json({
      vaultEncryption: 'AES-256-GCM',
      persistentVaultKeyConfigured: isPersistentVaultKeyConfigured(),
      storedKeyCount: db.getVaultStats().storedKeyCount,
      keysSyncedToDevices: false,
      preferences: db.getPreferences(),
    });
  });

  app.post('/api/privacy/purge-vault', (_req, res) => {
    const removed = db.clearAllVaultCredentials();
    db.logAudit({
      actorDevice: 'user',
      action: 'purge_vault',
      resource: 'credential_vault',
      decision: 'allowed',
      details: `Purged ${removed} encrypted credentials from server vault`,
    });
    res.json({ purgedCount: removed, configs: db.listModelConfigs() });
  });

  // --- GitHub Releases & APK Update Checker Routes ---
  app.get('/api/releases/status', async (req, res) => {
    try {
      const prefs = db.getPreferences();
      const repoParam = req.query.repo !== undefined ? String(req.query.repo) : prefs.githubRepo;
      const status = await fetchReleasesStatus(repoParam);
      res.json(status);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to inspect releases' });
    }
  });

  app.put('/api/releases/repo', async (req, res) => {
    try {
      const cleanRepo = validateGitHubRepoSlug(String(req.body?.githubRepo || ''));
      const updated = db.updatePreferences({ githubRepo: cleanRepo });
      const status = await fetchReleasesStatus(cleanRepo);
      res.json({ preferences: updated, status });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid GitHub repository slug' });
    }
  });

  app.post('/api/releases/bump-preview', (req, res) => {
    const bump = req.body?.bump === 'major' || req.body?.bump === 'minor' ? req.body.bump : 'patch';
    const isBeta = Boolean(req.body?.beta);
    res.json(previewVersionBump(bump, isBeta));
  });

  app.post('/api/releases/download-verify', async (req, res) => {
    try {
      const downloadUrl = String(req.body?.downloadUrl || '').trim();
      const fileName = String(req.body?.fileName || 'FURQUAN-AI-release.apk').trim();
      const expectedSha256 = req.body?.expectedSha256 ? String(req.body.expectedSha256) : undefined;
      if (!downloadUrl) {
        res.status(400).json({ error: 'downloadUrl is required' });
        return;
      }
      const result = await downloadAndVerifyReleaseApk({
        downloadUrl,
        fileName,
        expectedSha256,
      });
      db.logAudit({
        actorDevice: 'web-console',
        action: 'apk_download_verify',
        resource: result.savedRelPath,
        decision: 'allowed',
        details: `Downloaded ${result.sizeBytes} bytes (SHA-256 ${result.computedSha256.slice(0, 12)}, verified=${String(result.checksumVerified)})`,
      });
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'APK download or verification failed' });
    }
  });

  // --- Standard & Streaming Chat / Orchestrator Routes ---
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
      const requestedConfigId = req.body?.configId ? String(req.body.configId) : undefined;
      const attachments = Array.isArray(req.body?.attachments)
        ? (req.body.attachments as MultimodalAttachment[])
        : undefined;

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
        requestedConfigId,
        attachments,
      });
      res.json(result);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Orchestration failed' });
    }
  });

  app.post('/api/chat/stream', async (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');

    const sendEvent = (event: string, data: unknown) => {
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };

    try {
      const prompt = String(req.body?.prompt || '').trim();
      if (!prompt) {
        sendEvent('error', { error: 'Prompt is required' });
        res.end();
        return;
      }
      const sourceDevice = (req.body?.sourceDevice as 'windows' | 'android' | 'web') || 'web';
      const sessionId = String(req.body?.sessionId || 'default');
      const language = (req.body?.language as 'en' | 'hi' | 'hinglish') || 'en';
      const requestedConfigId = req.body?.configId ? String(req.body.configId) : undefined;
      const attachments = Array.isArray(req.body?.attachments)
        ? (req.body.attachments as MultimodalAttachment[])
        : undefined;

      const result = await orchestrator.submitInstruction({
        prompt,
        sessionId,
        sourceDevice,
        language,
        requestedConfigId,
        attachments,
        onDelta: (delta) => sendEvent('delta', { delta }),
      });

      sendEvent('done', result);
      res.end();
    } catch (err) {
      sendEvent('error', { error: err instanceof Error ? err.message : 'Streaming failed' });
      res.end();
    }
  });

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

  app.post('/api/emergency-stop', (_req, res) => {
    const stoppedCount = orchestrator.emergencyStopAll();
    res.json({ stoppedCount });
  });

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
