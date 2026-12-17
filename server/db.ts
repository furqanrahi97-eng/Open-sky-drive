import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import crypto from 'node:crypto';
import type {
  AuditLogEntry,
  ChatMessage,
  MemoryItem,
  PairedDevice,
  TaskRecord,
  UserPreferences,
} from '../shared/types.ts';
import { redactSensitiveSecrets } from './security.ts';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const DEFAULT_DB_PATH = path.join(DATA_DIR, 'furquan.db');

export class FurquanDatabase {
  private db: DatabaseSync;

  constructor(dbPath: string = DEFAULT_DB_PATH) {
    if (dbPath !== ':memory:') {
      fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    }
    this.db = new DatabaseSync(dbPath);
    this.initSchema();
  }

  private initSchema(): void {
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA foreign_keys = ON;

      CREATE TABLE IF NOT EXISTS preferences (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS messages (
        id TEXT PRIMARY KEY,
        session_id TEXT NOT NULL,
        role TEXT NOT NULL,
        content TEXT NOT NULL,
        language TEXT,
        source_device TEXT NOT NULL,
        task_id TEXT,
        provider TEXT,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS tasks (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        prompt TEXT NOT NULL,
        source_device TEXT NOT NULL,
        target_device TEXT NOT NULL,
        state TEXT NOT NULL,
        current_step_index INTEGER NOT NULL,
        steps_json TEXT NOT NULL,
        progress INTEGER NOT NULL,
        required_permissions_json TEXT NOT NULL,
        error_details TEXT,
        final_result TEXT,
        provider_used TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS memory_items (
        id TEXT PRIMARY KEY,
        category TEXT NOT NULL,
        mem_key TEXT NOT NULL,
        mem_value TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        UNIQUE(category, mem_key)
      );

      CREATE TABLE IF NOT EXISTS paired_devices (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        platform TEXT NOT NULL,
        token_hash TEXT NOT NULL,
        connection_mode TEXT NOT NULL,
        status TEXT NOT NULL,
        capabilities_json TEXT NOT NULL,
        last_seen_at TEXT NOT NULL,
        paired_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS pairing_challenges (
        code TEXT PRIMARY KEY,
        expires_at TEXT NOT NULL,
        used INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS audit_logs (
        id TEXT PRIMARY KEY,
        actor_device TEXT NOT NULL,
        action TEXT NOT NULL,
        resource TEXT NOT NULL,
        decision TEXT NOT NULL,
        details TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
    `);

    this.ensureDefaultPreferences();
  }

  private ensureDefaultPreferences(): void {
    const defaults: UserPreferences = {
      memoryEnabled: true,
      offlineMode: false,
      preferredProvider: 'auto',
      preferredOllamaModel: 'qwen2.5:3b',
      voiceLanguage: 'en-IN',
      voiceEnabled: true,
      wakeWordEnabled: false,
    };
    const now = new Date().toISOString();
    const stmt = this.db.prepare(
      `INSERT OR IGNORE INTO preferences (key, value, updated_at) VALUES (?, ?, ?)`
    );
    for (const [k, v] of Object.entries(defaults)) {
      stmt.run(k, JSON.stringify(v), now);
    }
  }

  getPreferences(): UserPreferences {
    const rows = this.db.prepare(`SELECT key, value FROM preferences`).all() as Array<{
      key: string;
      value: string;
    }>;
    const map: Record<string, unknown> = {};
    for (const row of rows) {
      try {
        map[row.key] = JSON.parse(row.value);
      } catch {
        map[row.key] = row.value;
      }
    }
    return {
      memoryEnabled: Boolean(map.memoryEnabled ?? true),
      offlineMode: Boolean(map.offlineMode ?? false),
      preferredProvider: (map.preferredProvider as UserPreferences['preferredProvider']) || 'auto',
      preferredOllamaModel: String(map.preferredOllamaModel || 'qwen2.5:3b'),
      voiceLanguage: (map.voiceLanguage as UserPreferences['voiceLanguage']) || 'en-IN',
      voiceEnabled: Boolean(map.voiceEnabled ?? true),
      wakeWordEnabled: Boolean(map.wakeWordEnabled ?? false),
    };
  }

  updatePreferences(patch: Partial<UserPreferences>): UserPreferences {
    const now = new Date().toISOString();
    const stmt = this.db.prepare(
      `INSERT INTO preferences (key, value, updated_at) VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
    );
    for (const [k, v] of Object.entries(patch)) {
      if (v !== undefined) {
        stmt.run(k, JSON.stringify(v), now);
      }
    }
    return this.getPreferences();
  }

  addMessage(msg: Omit<ChatMessage, 'id' | 'createdAt'>): ChatMessage {
    const prefs = this.getPreferences();
    const id = crypto.randomUUID();
    const createdAt = new Date().toISOString();
    const sanitized = redactSensitiveSecrets(msg.content);
    const fullMsg: ChatMessage = { ...msg, content: sanitized, id, createdAt };

    if (prefs.memoryEnabled) {
      this.db
        .prepare(
          `INSERT INTO messages (id, session_id, role, content, language, source_device, task_id, provider, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          fullMsg.id,
          fullMsg.sessionId,
          fullMsg.role,
          fullMsg.content,
          fullMsg.language || null,
          fullMsg.sourceDevice,
          fullMsg.taskId || null,
          fullMsg.provider || null,
          fullMsg.createdAt
        );
    }
    return fullMsg;
  }

  getMessages(sessionId?: string, limit = 100): ChatMessage[] {
    const sql = sessionId
      ? `SELECT * FROM messages WHERE session_id = ? ORDER BY created_at ASC LIMIT ?`
      : `SELECT * FROM messages ORDER BY created_at ASC LIMIT ?`;
    const rows = (sessionId
      ? this.db.prepare(sql).all(sessionId, limit)
      : this.db.prepare(sql).all(limit)) as Array<Record<string, unknown>>;

    return rows.map((r) => ({
      id: String(r.id),
      sessionId: String(r.session_id),
      role: r.role as ChatMessage['role'],
      content: String(r.content),
      language: (r.language as ChatMessage['language']) || undefined,
      sourceDevice: r.source_device as ChatMessage['sourceDevice'],
      taskId: r.task_id ? String(r.task_id) : undefined,
      provider: r.provider ? String(r.provider) : undefined,
      createdAt: String(r.created_at),
    }));
  }

  saveTask(task: TaskRecord): void {
    this.db
      .prepare(
        `INSERT INTO tasks (
          id, title, prompt, source_device, target_device, state, current_step_index,
          steps_json, progress, required_permissions_json, error_details, final_result,
          provider_used, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          title = excluded.title,
          state = excluded.state,
          current_step_index = excluded.current_step_index,
          steps_json = excluded.steps_json,
          progress = excluded.progress,
          required_permissions_json = excluded.required_permissions_json,
          error_details = excluded.error_details,
          final_result = excluded.final_result,
          provider_used = excluded.provider_used,
          updated_at = excluded.updated_at`
      )
      .run(
        task.id,
        task.title,
        redactSensitiveSecrets(task.prompt),
        task.sourceDevice,
        task.targetDevice,
        task.state,
        task.currentStepIndex,
        JSON.stringify(task.steps),
        task.progress,
        JSON.stringify(task.requiredPermissions),
        task.errorDetails || null,
        task.finalResult || null,
        task.providerUsed || null,
        task.createdAt,
        task.updatedAt
      );
  }

  getTask(id: string): TaskRecord | null {
    const row = this.db.prepare(`SELECT * FROM tasks WHERE id = ?`).get(id) as
      | Record<string, unknown>
      | undefined;
    return row ? this.mapTaskRow(row) : null;
  }

  listTasks(limit = 50): TaskRecord[] {
    const rows = this.db
      .prepare(`SELECT * FROM tasks ORDER BY updated_at DESC LIMIT ?`)
      .all(limit) as Array<Record<string, unknown>>;
    return rows.map((r) => this.mapTaskRow(r));
  }

  private mapTaskRow(r: Record<string, unknown>): TaskRecord {
    return {
      id: String(r.id),
      title: String(r.title),
      prompt: String(r.prompt),
      sourceDevice: r.source_device as TaskRecord['sourceDevice'],
      targetDevice: r.target_device as TaskRecord['targetDevice'],
      state: r.state as TaskRecord['state'],
      currentStepIndex: Number(r.current_step_index),
      steps: JSON.parse(String(r.steps_json)),
      progress: Number(r.progress),
      requiredPermissions: JSON.parse(String(r.required_permissions_json)),
      errorDetails: r.error_details ? String(r.error_details) : undefined,
      finalResult: r.final_result ? String(r.final_result) : undefined,
      providerUsed: r.provider_used ? String(r.provider_used) : undefined,
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    };
  }

  upsertMemory(category: MemoryItem['category'], key: string, value: string): MemoryItem | null {
    const prefs = this.getPreferences();
    if (!prefs.memoryEnabled) return null;
    const now = new Date().toISOString();
    const id = crypto.randomUUID();
    const safeVal = redactSensitiveSecrets(value);
    this.db
      .prepare(
        `INSERT INTO memory_items (id, category, mem_key, mem_value, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(category, mem_key) DO UPDATE SET
           mem_value = excluded.mem_value,
           updated_at = excluded.updated_at`
      )
      .run(id, category, key, safeVal, now, now);

    const row = this.db
      .prepare(`SELECT * FROM memory_items WHERE category = ? AND mem_key = ?`)
      .get(category, key) as Record<string, unknown>;
    return {
      id: String(row.id),
      category: row.category as MemoryItem['category'],
      key: String(row.mem_key),
      value: String(row.mem_value),
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    };
  }

  searchMemory(query = ''): MemoryItem[] {
    const pattern = `%${query.trim()}%`;
    const rows = (query.trim()
      ? this.db
          .prepare(
            `SELECT * FROM memory_items WHERE mem_key LIKE ? OR mem_value LIKE ? OR category LIKE ? ORDER BY updated_at DESC LIMIT 100`
          )
          .all(pattern, pattern, pattern)
      : this.db
          .prepare(`SELECT * FROM memory_items ORDER BY updated_at DESC LIMIT 100`)
          .all()) as Array<Record<string, unknown>>;

    return rows.map((r) => ({
      id: String(r.id),
      category: r.category as MemoryItem['category'],
      key: String(r.mem_key),
      value: String(r.mem_value),
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    }));
  }

  deleteMemoryItem(id: string): void {
    this.db.prepare(`DELETE FROM memory_items WHERE id = ?`).run(id);
  }

  clearAllMemory(): void {
    this.db.exec(`DELETE FROM memory_items; DELETE FROM messages;`);
  }

  exportMemoryBundle(): Record<string, unknown> {
    return {
      exportedAt: new Date().toISOString(),
      preferences: this.getPreferences(),
      memoryItems: this.searchMemory(''),
      messages: this.getMessages(undefined, 500),
      tasks: this.listTasks(100),
    };
  }

  createPairingChallenge(code: string, expiresAt: string): void {
    this.db
      .prepare(
        `INSERT INTO pairing_challenges (code, expires_at, used, created_at) VALUES (?, ?, 0, ?)`
      )
      .run(code, expiresAt, new Date().toISOString());
  }

  consumePairingChallenge(code: string): boolean {
    const row = this.db
      .prepare(`SELECT code, expires_at, used FROM pairing_challenges WHERE code = ?`)
      .get(code) as { code: string; expires_at: string; used: number } | undefined;
    if (!row || row.used === 1) return false;
    if (new Date(row.expires_at).getTime() < Date.now()) return false;
    const res = this.db
      .prepare(`UPDATE pairing_challenges SET used = 1 WHERE code = ? AND used = 0`)
      .run(code);
    return Number(res.changes) === 1;
  }

  savePairedDevice(
    device: Omit<PairedDevice, 'pairedAt' | 'lastSeenAt'> & { tokenHash: string }
  ): PairedDevice {
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO paired_devices (
          id, name, platform, token_hash, connection_mode, status, capabilities_json, last_seen_at, paired_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          name = excluded.name,
          token_hash = excluded.token_hash,
          connection_mode = excluded.connection_mode,
          status = excluded.status,
          capabilities_json = excluded.capabilities_json,
          last_seen_at = excluded.last_seen_at`
      )
      .run(
        device.id,
        device.name,
        device.platform,
        device.tokenHash,
        device.connectionMode,
        device.status,
        JSON.stringify(device.capabilities),
        now,
        now
      );

    return {
      id: device.id,
      name: device.name,
      platform: device.platform,
      connectionMode: device.connectionMode,
      status: device.status,
      capabilities: device.capabilities,
      lastSeenAt: now,
      pairedAt: now,
    };
  }

  verifyDeviceToken(tokenHash: string): PairedDevice | null {
    const row = this.db
      .prepare(`SELECT * FROM paired_devices WHERE token_hash = ? AND status != 'revoked'`)
      .get(tokenHash) as Record<string, unknown> | undefined;
    if (!row) return null;
    this.db
      .prepare(`UPDATE paired_devices SET last_seen_at = ?, status = 'connected' WHERE id = ?`)
      .run(new Date().toISOString(), String(row.id));
    return this.mapDeviceRow(row);
  }

  setDeviceStatus(id: string, status: PairedDevice['status']): void {
    this.db
      .prepare(`UPDATE paired_devices SET status = ?, last_seen_at = ? WHERE id = ?`)
      .run(status, new Date().toISOString(), id);
  }

  listDevices(): PairedDevice[] {
    const rows = this.db
      .prepare(`SELECT * FROM paired_devices ORDER BY paired_at DESC`)
      .all() as Array<Record<string, unknown>>;
    return rows.map((r) => this.mapDeviceRow(r));
  }

  private mapDeviceRow(r: Record<string, unknown>): PairedDevice {
    return {
      id: String(r.id),
      name: String(r.name),
      platform: r.platform as PairedDevice['platform'],
      connectionMode: r.connection_mode as PairedDevice['connectionMode'],
      status: r.status as PairedDevice['status'],
      capabilities: JSON.parse(String(r.capabilities_json)),
      lastSeenAt: String(r.last_seen_at),
      pairedAt: String(r.paired_at),
    };
  }

  logAudit(entry: Omit<AuditLogEntry, 'id' | 'createdAt'>): AuditLogEntry {
    const full: AuditLogEntry = {
      ...entry,
      id: crypto.randomUUID(),
      details: redactSensitiveSecrets(entry.details),
      createdAt: new Date().toISOString(),
    };
    this.db
      .prepare(
        `INSERT INTO audit_logs (id, actor_device, action, resource, decision, details, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        full.id,
        full.actorDevice,
        full.action,
        full.resource,
        full.decision,
        full.details,
        full.createdAt
      );
    return full;
  }

  listAuditLogs(limit = 100): AuditLogEntry[] {
    const rows = this.db
      .prepare(`SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT ?`)
      .all(limit) as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: String(r.id),
      actorDevice: String(r.actor_device),
      action: String(r.action),
      resource: String(r.resource),
      decision: r.decision as AuditLogEntry['decision'],
      details: String(r.details),
      createdAt: String(r.created_at),
    }));
  }

  close(): void {
    this.db.close();
  }
}

let singletonDb: FurquanDatabase | null = null;
export function getDb(): FurquanDatabase {
  if (!singletonDb) {
    singletonDb = new FurquanDatabase();
  }
  return singletonDb;
}
