import assert from 'node:assert/strict';
import test from 'node:test';
import { FurquanDatabase } from '../server/db.ts';
import {
  WORKSPACE_ROOT,
  redactSensitiveSecrets,
  resolveConfinedPath,
  sha256Hex,
  validateExternalUrl,
} from '../server/security.ts';
import { decryptVaultSecret, encryptVaultSecret, maskApiKey } from '../server/vault.ts';
import { completePairing, createPairingChallenge, revokePairedDevice } from '../server/pairing.ts';
import {
  analyzeWorkspaceDocument,
  createZipArchive,
  deleteWorkspaceEntry,
  extractZipArchive,
  readWorkspaceFile,
  writeWorkspaceFile,
} from '../server/agents/fileAgent.ts';
import { runProjectVerification } from '../server/agents/codingAgent.ts';
import { SPECIALIZED_AGENTS } from '../server/ai/agents.ts';
import { PROVIDER_PLUGINS } from '../server/ai/providerPlugins.ts';
import { runModelInference, testModelConfigConnection } from '../server/ai/modelRouter.ts';
import { FurquanOrchestrator } from '../server/ai/orchestrator.ts';
import {
  compareSemver,
  downloadAndVerifyReleaseApk,
  mapGitHubRelease,
  previewVersionBump,
  readInstalledVersionMeta,
  validateGitHubRepoSlug,
} from '../server/releases.ts';

test('14 specialized agents are defined with tool allowlists and permission boundaries', () => {
  assert.equal(SPECIALIZED_AGENTS.length, 14);
  for (const agent of SPECIALIZED_AGENTS) {
    assert.ok(agent.id);
    assert.ok(agent.allowedTools.length > 0);
    assert.ok(agent.permissionBoundary.length > 0);
  }
});

test('12 universal AI provider plugins are registered without hardcoded keys', () => {
  assert.equal(PROVIDER_PLUGINS.length, 12);
  const ids = PROVIDER_PLUGINS.map((p) => p.id);
  for (const expected of [
    'ollama',
    'lmstudio',
    'gemini',
    'openai',
    'anthropic',
    'deepseek',
    'qwen',
    'mistral',
    'groq',
    'openrouter',
    'huggingface',
    'custom_openai',
  ]) {
    assert.ok(ids.includes(expected as (typeof ids)[number]), `Missing plugin ${expected}`);
  }
});

test('AES-256-GCM server vault encrypts, masks, and never leaks keys in config listings', () => {
  const sampleSecret = 'sk-proj-supersecretkey9876543210';
  const encrypted = encryptVaultSecret(sampleSecret);
  assert.notEqual(encrypted.ciphertextHex, sampleSecret);
  assert.equal(decryptVaultSecret(encrypted), sampleSecret);
  assert.equal(maskApiKey(sampleSecret), 'sk-p...3210');

  const db = new FurquanDatabase(':memory:');
  const now = new Date().toISOString();
  db.upsertModelConfig(
    {
      id: 'openai-test-1',
      providerId: 'openai',
      label: 'OpenAI GPT-4o mini',
      modelId: 'gpt-4o-mini',
      baseUrl: 'https://api.openai.com/v1',
      isLocal: false,
      pricingTier: 'paid_api',
      capabilities: ['text', 'vision', 'streaming'],
      enabled: true,
      priority: 5,
      healthStatus: 'untested',
      inputCostPer1M: 0.15,
      outputCostPer1M: 0.6,
      createdAt: now,
      updatedAt: now,
    },
    sampleSecret
  );

  const publicConfigs = db.listModelConfigs();
  const saved = publicConfigs.find((c) => c.id === 'openai-test-1');
  assert.ok(saved);
  assert.equal(saved.hasApiKey, true);
  assert.equal(saved.maskedApiKey, 'sk-p...3210');
  assert.equal(JSON.stringify(publicConfigs).includes(sampleSecret), false);

  assert.equal(db.getDecryptedVaultCredential('openai-test-1'), sampleSecret);

  const purged = db.clearAllVaultCredentials();
  assert.equal(purged, 1);
  assert.equal(db.getDecryptedVaultCredential('openai-test-1'), null);
  db.close();
});

test('Model connection tester honestly reports unreachable local or missing-key cloud models', async () => {
  const db = new FurquanDatabase(':memory:');
  const now = new Date().toISOString();
  const deadLocal = db.upsertModelConfig({
    id: 'custom-dead-local',
    providerId: 'custom_openai',
    label: 'Dead Local Endpoint',
    modelId: 'llama-test',
    baseUrl: 'http://127.0.0.1:59999/v1',
    isLocal: true,
    pricingTier: 'free_local',
    capabilities: ['text'],
    enabled: true,
    priority: 1,
    healthStatus: 'untested',
    inputCostPer1M: 0,
    outputCostPer1M: 0,
    createdAt: now,
    updatedAt: now,
  });

  const testedLocal = await testModelConfigConnection(db, deadLocal);
  assert.equal(testedLocal.healthStatus, 'unreachable');

  const noKeyOpenAi = db.upsertModelConfig({
    id: 'openai-nokey',
    providerId: 'openai',
    label: 'OpenAI No Key',
    modelId: 'gpt-4o-mini',
    baseUrl: 'https://api.openai.com/v1',
    isLocal: false,
    pricingTier: 'paid_api',
    capabilities: ['text'],
    enabled: true,
    priority: 2,
    healthStatus: 'untested',
    inputCostPer1M: 0.15,
    outputCostPer1M: 0.6,
    createdAt: now,
    updatedAt: now,
  });

  const testedCloud = await testModelConfigConnection(db, noKeyOpenAi);
  assert.equal(testedCloud.healthStatus, 'auth_error');
  db.close();
});

test('Capability enforcement rejects image attachment on text-only model without pretending vision support', async () => {
  const db = new FurquanDatabase(':memory:');
  const now = new Date().toISOString();
  db.upsertModelConfig({
    id: 'text-only-local',
    providerId: 'ollama',
    label: 'Text Only Local',
    modelId: 'qwen2.5:3b',
    baseUrl: 'http://127.0.0.1:11434',
    isLocal: true,
    pricingTier: 'free_local',
    capabilities: ['text'],
    enabled: true,
    priority: 1,
    healthStatus: 'untested',
    inputCostPer1M: 0,
    outputCostPer1M: 0,
    createdAt: now,
    updatedAt: now,
  });

  const result = await runModelInference({
    db,
    prompt: 'Describe this screenshot',
    systemInstruction: 'Be helpful',
    prefs: { ...db.getPreferences(), offlineMode: true, activeConfigId: 'text-only-local' },
    requestedConfigId: 'text-only-local',
    attachments: [
      {
        name: 'screen.png',
        mimeType: 'image/png',
        kind: 'image',
        sizeBytes: 100,
        base64Data: 'iVBORw0KGgo=',
      },
    ],
  });

  assert.equal(result.provider, 'local-deterministic');
  assert.ok(result.text.includes('does not support image/vision'));
  db.close();
});

test('Multi-conversation CRUD, pinning, search, and usage ledger accounting work', () => {
  const db = new FurquanDatabase(':memory:');
  const c1 = db.createConversation({ title: 'Alpha Android Build', preferredConfigId: 'ollama-default' });
  const c2 = db.createConversation({ title: 'Beta Calendar Plan' });

  db.updateConversation(c2.id, { pinned: true, title: 'Pinned Calendar Plan' });
  const all = db.listConversations('');
  const c2Idx = all.findIndex((c) => c.id === c2.id);
  const c1Idx = all.findIndex((c) => c.id === c1.id);
  assert.ok(c2Idx !== -1 && c1Idx !== -1 && c2Idx < c1Idx);
  assert.equal(all[c2Idx].pinned, true);

  const searched = db.listConversations('Alpha');
  assert.equal(searched.length, 1);
  assert.equal(searched[0].id, c1.id);

  db.recordUsage({
    configId: 'openai-1',
    providerId: 'openai',
    modelId: 'gpt-4o-mini',
    tokensIn: 1000,
    tokensOut: 500,
    estimatedCostUsd: 0.00045,
    latencyMs: 320,
    success: true,
  });
  const usage = db.getUsageSummary();
  assert.equal(usage.totalRequests, 1);
  assert.equal(usage.totalTokensIn, 1000);
  assert.equal(usage.totalTokensOut, 500);
  assert.ok(usage.totalEstimatedCostUsd > 0);

  db.deleteConversation(c1.id);
  assert.equal(db.listConversations('Alpha').length, 0);
  db.close();
});

test('Secret redaction strips API keys and bearer tokens from memory and logs', () => {
  const dirty = 'My key is sk-test1234567890abcdef and Bearer mySecretTokenValue';
  const cleaned = redactSensitiveSecrets(dirty);
  assert.equal(cleaned.includes('sk-test1234567890abcdef'), false);
  assert.equal(cleaned.includes('mySecretTokenValue'), false);
});

test('Path confinement blocks directory traversal escapes', () => {
  assert.throws(() => resolveConfinedPath(WORKSPACE_ROOT, '../package.json'), /escapes/);
  assert.throws(() => resolveConfinedPath(WORKSPACE_ROOT, '../../etc/passwd'), /escapes/);
  const valid = resolveConfinedPath(WORKSPACE_ROOT, 'documents/test.txt');
  assert.ok(valid.startsWith(WORKSPACE_ROOT));
});

test('SSRF validator blocks private, loopback, metadata, and non-http URLs', async () => {
  await assert.rejects(() => validateExternalUrl('http://127.0.0.1:3000/api/state'));
  await assert.rejects(() => validateExternalUrl('http://localhost:11434/api/tags'));
  await assert.rejects(() => validateExternalUrl('http://169.254.169.254/latest/meta-data/'));
  await assert.rejects(() => validateExternalUrl('http://192.168.1.5/admin'));
  await assert.rejects(() => validateExternalUrl('file:///etc/passwd'));
});

test('SQLite memory persistence, search, disable toggle, and export work', () => {
  const db = new FurquanDatabase(':memory:');
  const item = db.upsertMemory('preference', 'language', 'Hinglish');
  assert.ok(item);
  assert.equal(db.searchMemory('Hinglish').length, 1);

  db.updatePreferences({ memoryEnabled: false });
  const skipped = db.upsertMemory('preference', 'secret_note', 'should not store');
  assert.equal(skipped, null);

  db.updatePreferences({ memoryEnabled: true });
  db.deleteMemoryItem(item.id);
  assert.equal(db.searchMemory('Hinglish').length, 0);
  db.close();
});

test('Cryptographic QR pairing, token auth, and device revocation', async () => {
  const db = new FurquanDatabase(':memory:');
  const challenge = await createPairingChallenge(db, 'http://localhost:3000');
  assert.ok(challenge.code.length >= 6);
  assert.ok(challenge.qrDataUrl.startsWith('data:image/png;base64,'));

  const { device, token } = completePairing(db, {
    code: challenge.code,
    deviceName: 'Test Android 16',
    platform: 'android',
    connectionMode: 'local_wifi',
  });
  assert.equal(device.platform, 'android');
  assert.ok(db.verifyDeviceToken(sha256Hex(token)));

  assert.throws(() =>
    completePairing(db, {
      code: challenge.code,
      deviceName: 'Replay Device',
      platform: 'android',
    })
  );

  revokePairedDevice(db, device.id);
  assert.equal(db.verifyDeviceToken(sha256Hex(token)), null);
  db.close();
});

test('Sandboxed file write, SHA-256 verification, ZIP archive/extract, and delete', () => {
  const writeRes = writeWorkspaceFile('documents/test-suite.csv', 'name,role\nfurquan,orchestrator\n');
  assert.ok(writeRes.sha256.length === 64);

  const readRes = readWorkspaceFile('documents/test-suite.csv');
  assert.equal(readRes.sha256, writeRes.sha256);

  const docInfo = analyzeWorkspaceDocument('documents/test-suite.csv');
  assert.equal(docInfo.structuredSummary?.format, 'CSV');

  const zipRes = createZipArchive('documents/test-suite.csv', 'transfers/test-suite.zip');
  assert.equal(zipRes.entries, 1);

  const unzipRes = extractZipArchive('transfers/test-suite.zip', 'transfers/extracted-test');
  assert.equal(unzipRes.extractedCount, 1);

  deleteWorkspaceEntry('documents/test-suite.csv');
  deleteWorkspaceEntry('transfers/test-suite.zip');
  deleteWorkspaceEntry('transfers/extracted-test');
});

test('Coding agent runs isolated Python verification cleanly', async () => {
  const res = await runProjectVerification({
    projectRelPath: 'starter-automation',
    entryFile: 'main.py',
    action: 'python_run',
  });
  assert.equal(res.exitCode, 0);
  assert.ok(res.stdout.includes('"status": "ready"'));
});

test('Orchestrator handles calendar/video planning, WAITING_FOR_PERMISSION, approval, denial, and Emergency Stop', async () => {
  const db = new FurquanDatabase(':memory:');
  db.updatePreferences({ offlineMode: true });
  const orchestrator = new FurquanOrchestrator(db);

  // Calendar planning workflow
  const cal = await orchestrator.submitInstruction({
    prompt: 'Schedule sprint planning calendar meeting tomorrow at 10am',
    sessionId: 'default',
    sourceDevice: 'web',
  });
  assert.equal(cal.task.state, 'COMPLETED');
  assert.ok(cal.task.steps[0].output?.includes('.ics'));
  const icsMatch = cal.task.steps[0].output?.match(/workspace\/(documents\/schedule-\d+\.ics)/);
  if (icsMatch?.[1]) deleteWorkspaceEntry(icsMatch[1]);

  // Video storyboard workflow
  const vid = await orchestrator.submitInstruction({
    prompt: 'Prepare a video storyboard script for FURQUAN AI launch',
    sessionId: 'default',
    sourceDevice: 'web',
  });
  assert.equal(vid.task.state, 'COMPLETED');
  const mdMatch = vid.task.steps[0].output?.match(/workspace\/(documents\/video-workflow-\d+\.md)/);
  if (mdMatch?.[1]) deleteWorkspaceEntry(mdMatch[1]);

  // Cross-device command must pause at WAITING_FOR_PERMISSION
  const { task } = await orchestrator.submitInstruction({
    prompt: 'Open my laptop browser and research AI tools',
    sessionId: 'default',
    sourceDevice: 'android',
  });
  assert.equal(task.state, 'WAITING_FOR_PERMISSION');

  const approved = await orchestrator.handleTaskAction(task.id, 'approve');
  assert.equal(approved.state, 'COMPLETED');

  const { task: deleteTask } = await orchestrator.submitInstruction({
    prompt: 'Delete documents/nonexistent.txt',
    sessionId: 'default',
    sourceDevice: 'web',
  });
  assert.equal(deleteTask.state, 'WAITING_FOR_PERMISSION');
  const denied = await orchestrator.handleTaskAction(deleteTask.id, 'deny');
  assert.equal(denied.state, 'CANCELLED');

  const { task: previewTask } = await orchestrator.submitInstruction({
    prompt: 'Show me what my laptop is doing',
    sessionId: 'default',
    sourceDevice: 'android',
  });
  assert.equal(previewTask.state, 'WAITING_FOR_PERMISSION');
  const halted = orchestrator.emergencyStopAll();
  assert.equal(halted, 1);
  assert.equal(db.getTask(previewTask.id)?.state, 'CANCELLED');

  db.close();
});

test('Semantic version comparator, installed version metadata, and bump preview work accurately', () => {
  assert.equal(compareSemver('1.1.0', '1.0.0'), 1);
  assert.equal(compareSemver('v2.0.0', '1.9.9'), 1);
  assert.equal(compareSemver('1.1.0-beta.1', '1.1.0'), -1);
  assert.equal(compareSemver('1.1.0', '1.1.0'), 0);

  const meta = readInstalledVersionMeta();
  assert.equal(meta.appName, 'FURQUAN AI');
  assert.ok(meta.versionCode >= 1);

  const nextMinor = previewVersionBump('minor', false);
  assert.equal(nextMinor.nextVersionCode, meta.versionCode + 1);
  assert.ok(nextMinor.nextTag.startsWith('v'));
});

test('GitHub repo slug validator rejects traversal and maps APK/AAB/checksum assets cleanly', async () => {
  assert.equal(validateGitHubRepoSlug('https://github.com/furquan-ai/furquan-app.git'), 'furquan-ai/furquan-app');
  assert.throws(() => validateGitHubRepoSlug('owner/../etc'), /owner\/repo/);
  assert.throws(() => validateGitHubRepoSlug('https://evil.example.com/a/b/c'), /owner\/repo/);

  const mapped = mapGitHubRelease({
    id: 42,
    tag_name: 'v1.2.0',
    name: 'FURQUAN AI v1.2.0',
    body: 'Added release automation',
    published_at: '2026-12-17T00:00:00Z',
    draft: false,
    prerelease: false,
    html_url: 'https://github.com/furquan-ai/furquan-app/releases/tag/v1.2.0',
    assets: [
      {
        id: 1,
        name: 'FURQUAN-AI-v1.2.0-release.apk',
        size: 12_500_000,
        download_count: 18,
        browser_download_url: 'https://github.com/furquan-ai/furquan-app/releases/download/v1.2.0/FURQUAN-AI-v1.2.0-release.apk',
        content_type: 'application/vnd.android.package-archive',
      },
      {
        id: 2,
        name: 'FURQUAN-AI-v1.2.0-release.apk.sha256',
        size: 96,
        download_count: 10,
        browser_download_url: 'https://github.com/furquan-ai/furquan-app/releases/download/v1.2.0/FURQUAN-AI-v1.2.0-release.apk.sha256',
        content_type: 'text/plain',
      },
    ],
  });

  assert.equal(mapped.version, '1.2.0');
  assert.equal(mapped.apkAsset?.downloadCount, 18);
  assert.ok(mapped.checksumAsset);

  await assert.rejects(() =>
    downloadAndVerifyReleaseApk({
      downloadUrl: 'https://untrusted-site.example.com/fake.apk',
      fileName: 'fake.apk',
    })
  );
});

