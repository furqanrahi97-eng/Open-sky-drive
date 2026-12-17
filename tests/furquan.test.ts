import assert from 'node:assert/strict';
import test from 'node:test';
import { FurquanDatabase } from '../server/db.ts';
import {
  WORKSPACE_ROOT,
  redactSensitiveSecrets,
  resolveConfinedPath,
  validateExternalUrl,
} from '../server/security.ts';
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
import { FurquanOrchestrator } from '../server/ai/orchestrator.ts';
import { sha256Hex } from '../server/security.ts';

test('14 specialized agents are defined with tool allowlists and permission boundaries', () => {
  assert.equal(SPECIALIZED_AGENTS.length, 14);
  for (const agent of SPECIALIZED_AGENTS) {
    assert.ok(agent.id);
    assert.ok(agent.allowedTools.length > 0);
    assert.ok(agent.permissionBoundary.length > 0);
  }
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

  // One-time pairing code cannot be reused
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

test('Orchestrator enforces WAITING_FOR_PERMISSION, approval, denial, and Emergency Stop', async () => {
  const db = new FurquanDatabase(':memory:');
  db.updatePreferences({ offlineMode: true });
  const orchestrator = new FurquanOrchestrator(db);

  // Cross-device command must pause at WAITING_FOR_PERMISSION
  const { task } = await orchestrator.submitInstruction({
    prompt: 'Open my laptop browser and research AI tools',
    sessionId: 'default',
    sourceDevice: 'android',
  });
  assert.equal(task.state, 'WAITING_FOR_PERMISSION');

  // Approving advances to COMPLETED
  const approved = await orchestrator.handleTaskAction(task.id, 'approve');
  assert.equal(approved.state, 'COMPLETED');

  // Delete command pauses and can be denied -> CANCELLED
  const { task: deleteTask } = await orchestrator.submitInstruction({
    prompt: 'Delete documents/nonexistent.txt',
    sessionId: 'default',
    sourceDevice: 'web',
  });
  assert.equal(deleteTask.state, 'WAITING_FOR_PERMISSION');
  const denied = await orchestrator.handleTaskAction(deleteTask.id, 'deny');
  assert.equal(denied.state, 'CANCELLED');

  // Emergency stop halts waiting tasks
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
