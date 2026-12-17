import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import crypto from 'node:crypto';
import type {
  AuditLogEntry,
  ChatMessage,
  ConversationThread,
  MemoryItem,
  ModelConfig,
  PairedDevice,
  ProviderPluginId,
  TaskRecord,
  UsageLedgerEntry,
  UsageSummary,
  UserPreferences,
} from '../shared/types.ts';
import { redactSensitiveSecrets } from './security.ts';
import { decryptVaultSecret, encryptVaultSecret, maskApiKey } from './vault.ts';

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

      CREATE TABLE IF NOT EXISTS conversations (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        pinned INTEGER NOT NULL DEFAULT 0,
        preferred_config_id TEXT,
        created_at TEXT NOT NULL,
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
        config_id TEXT,
        attachments_json TEXT,
        tokens_in INTEGER,
        tokens_out INTEGER,
        estimated_cost_usd REAL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS model_configs (
        id TEXT PRIMARY KEY,
        provider_id TEXT NOT NULL,
        label TEXT NOT NULL,
        model_id TEXT NOT NULL,
        base_url TEXT NOT NULL,
        uses_server_env_key INTEGER NOT NULL DEFAULT 0,
        is_local INTEGER NOT NULL DEFAULT 0,
        pricing_tier TEXT NOT NULL,
        capabilities_json TEXT NOT NULL,
        enabled INTEGER NOT NULL DEFAULT 1,
        priority INTEGER NOT NULL DEFAULT 10,
        health_status TEXT NOT NULL DEFAULT 'untested',
        last_latency_ms INTEGER,
        last_error TEXT,
        last_tested_at TEXT,
        input_cost_per_1m REAL NOT NULL DEFAULT 0,
        output_cost_per_1m REAL NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS credential_vault (
        config_id TEXT PRIMARY KEY,
        masked_preview TEXT NOT NULL,
        iv_hex TEXT NOT NULL,
        tag_hex TEXT NOT NULL,
        ciphertext_hex TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        FOREIGN KEY (config_id) REFERENCES model_configs(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS usage_ledger (
        id TEXT PRIMARY KEY,
        config_id TEXT NOT NULL,
        provider_id TEXT NOT NULL,
        model_id TEXT NOT NULL,
        tokens_in INTEGER NOT NULL,
        tokens_out INTEGER NOT NULL,
        estimated_cost_usd REAL NOT NULL,
        latency_ms INTEGER NOT NULL,
        success INTEGER NOT NULL,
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

    this.ensureMessageColumns();
    this.ensureDefaultPreferences();
    this.ensureDefaultConversation();
    this.ensureDefaultModelConfigs();
  }

  private ensureMessageColumns(): void {
    const cols = this.db.prepare(`PRAGMA table_info(messages)`).all() as Array<{ name: string }>;
    const existing = new Set(cols.map((c) => c.name));
    const additions: Array<[string, string]> = [
      ['config_id', 'TEXT'],
      ['attachments_json', 'TEXT'],
      ['tokens_in', 'INTEGER'],
      ['tokens_out', 'INTEGER'],
      ['estimated_cost_usd', 'REAL'],
    ];
    for (const [col, type] of additions) {
      if (!existing.has(col)) {
        this.db.exec(`ALTER TABLE messages ADD COLUMN ${col} ${type}`);
      }
    }
  }

  private ensureDefaultPreferences(): void {
    const defaults: UserPreferences = {
      memoryEnabled: true,
      offlineMode: false,
      preferredProvider: 'auto',
      preferredOllamaModel: 'qwen2.5:3b',
      activeConfigId: 'local-ollama-default',
      fallbackConfigId: 'server-gemini-default',
      voiceLanguage: 'en-IN',
      voiceEnabled: true,
      wakeWordEnabled: false,
      setupCompleted: false,
      setupBannerDismissed: false,
      floatingEnabled: true,
      floatingX: 28,
      floatingY: 88,
      floatingSize: 'standard',
      floatingOpacity: 0.94,
      androidOverlayAcknowledged: false,
      accessibilityOptIn: false,
      githubRepo: process.env.FURQUAN_GITHUB_REPO?.trim() || 'furqanrahi97-eng/Open-sky-drive',
    };
    const now = new Date().toISOString();
    const stmt = this.db.prepare(
      `INSERT OR IGNORE INTO preferences (key, value, updated_at) VALUES (?, ?, ?)`
    );
    for (const [k, v] of Object.entries(defaults)) {
      stmt.run(k, JSON.stringify(v), now);
    }
  }

  private ensureDefaultConversation(): void {
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT OR IGNORE INTO conversations (id, title, pinned, preferred_config_id, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .run('default', 'General Workspace Assistant', 1, null, now, now);
  }

  private ensureDefaultModelConfigs(): void {
    const now = new Date().toISOString();
    const countRow = this.db.prepare(`SELECT COUNT(*) as cnt FROM model_configs`).get() as {
      cnt: number;
    };
    if (countRow.cnt > 0) return;

    const defaults: Array<Omit<ModelConfig, 'hasApiKey' | 'maskedApiKey'>> = [
      {
        id: 'local-ollama-default',
        providerId: 'ollama',
        label: 'Local Ollama (8 GB RAM Profile)',
        modelId: 'qwen2.5:3b',
        baseUrl: process.env.OLLAMA_BASE_URL || 'http://127.0.0.1:11434',
        usesServerEnvKey: false,
        isLocal: true,
        pricingTier: 'free_local',
        capabilities: ['text', 'document', 'streaming'],
        enabled: true,
        priority: 1,
        healthStatus: 'untested',
        inputCostPer1M: 0,
        outputCostPer1M: 0,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'local-lmstudio-default',
        providerId: 'lmstudio',
        label: 'Local LM Studio Server',
        modelId: 'local-model',
        baseUrl: 'http://127.0.0.1:1234/v1',
        usesServerEnvKey: false,
        isLocal: true,
        pricingTier: 'free_local',
        capabilities: ['text', 'document', 'streaming'],
        enabled: true,
        priority: 2,
        healthStatus: 'untested',
        inputCostPer1M: 0,
        outputCostPer1M: 0,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'server-gemini-default',
        providerId: 'gemini',
        label: 'Google Gemini (Server Adapter)',
        modelId: 'gemini-4-hydrogen',
        baseUrl: 'https://generativelanguage.googleapis.com',
        usesServerEnvKey: true,
        isLocal: false,
        pricingTier: 'free_tier_limited',
        capabilities: ['text', 'vision', 'document', 'audio', 'streaming'],
        enabled: true,
        priority: 3,
        healthStatus: process.env.GEMINI_API_KEY?.trim() ? 'connected' : 'untested',
        inputCostPer1M: 0.1,
        outputCostPer1M: 0.4,
        createdAt: now,
        updatedAt: now,
      },
    ];

    for (const cfg of defaults) {
      this.upsertModelConfig(cfg);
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
      preferredProvider: String(map.preferredProvider || 'auto'),
      preferredOllamaModel: String(map.preferredOllamaModel || 'qwen2.5:3b'),
      activeConfigId: String(map.activeConfigId || 'local-ollama-default'),
      fallbackConfigId: String(map.fallbackConfigId || 'server-gemini-default'),
      voiceLanguage: (map.voiceLanguage as UserPreferences['voiceLanguage']) || 'en-IN',
      voiceEnabled: Boolean(map.voiceEnabled ?? true),
      wakeWordEnabled: Boolean(map.wakeWordEnabled ?? false),
      setupCompleted: Boolean(map.setupCompleted ?? false),
      setupBannerDismissed: Boolean(map.setupBannerDismissed ?? false),
      floatingEnabled: Boolean(map.floatingEnabled ?? true),
      floatingX: Number(map.floatingX ?? 28),
      floatingY: Number(map.floatingY ?? 88),
      floatingSize: (map.floatingSize as UserPreferences['floatingSize']) || 'standard',
      floatingOpacity: Number(map.floatingOpacity ?? 0.94),
      androidOverlayAcknowledged: Boolean(map.androidOverlayAcknowledged ?? false),
      accessibilityOptIn: Boolean(map.accessibilityOptIn ?? false),
      githubRepo: String(map.githubRepo || process.env.FURQUAN_GITHUB_REPO?.trim() || 'furqanrahi97-eng/Open-sky-drive'),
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

  // --- Model Configs & Encrypted Credential Vault ---

  upsertModelConfig(
    cfg: Omit<ModelConfig, 'hasApiKey' | 'maskedApiKey'>,
    rawApiKey?: string
  ): ModelConfig {
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO model_configs (
          id, provider_id, label, model_id, base_url, uses_server_env_key, is_local,
          pricing_tier, capabilities_json, enabled, priority, health_status,
          last_latency_ms, last_error, last_tested_at, input_cost_per_1m, output_cost_per_1m,
          created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          provider_id = excluded.provider_id,
          label = excluded.label,
          model_id = excluded.model_id,
          base_url = excluded.base_url,
          uses_server_env_key = excluded.uses_server_env_key,
          is_local = excluded.is_local,
          pricing_tier = excluded.pricing_tier,
          capabilities_json = excluded.capabilities_json,
          enabled = excluded.enabled,
          priority = excluded.priority,
          health_status = excluded.health_status,
          last_latency_ms = excluded.last_latency_ms,
          last_error = excluded.last_error,
          last_tested_at = excluded.last_tested_at,
          input_cost_per_1m = excluded.input_cost_per_1m,
          output_cost_per_1m = excluded.output_cost_per_1m,
          updated_at = excluded.updated_at`
      )
      .run(
        cfg.id,
        cfg.providerId,
        cfg.label,
        cfg.modelId,
        cfg.baseUrl,
        cfg.usesServerEnvKey ? 1 : 0,
        cfg.isLocal ? 1 : 0,
        cfg.pricingTier,
        JSON.stringify(cfg.capabilities),
        cfg.enabled ? 1 : 0,
        cfg.priority,
        cfg.healthStatus,
        cfg.lastLatencyMs ?? null,
        cfg.lastError ?? null,
        cfg.lastTestedAt ?? null,
        cfg.inputCostPer1M,
        cfg.outputCostPer1M,
        cfg.createdAt || now,
        now
      );

    if (rawApiKey && rawApiKey.trim()) {
      this.storeVaultCredential(cfg.id, rawApiKey.trim());
    }

    return this.getModelConfig(cfg.id)!;
  }

  storeVaultCredential(configId: string, rawApiKey: string): void {
    const encrypted = encryptVaultSecret(rawApiKey);
    const masked = maskApiKey(rawApiKey);
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO credential_vault (config_id, masked_preview, iv_hex, tag_hex, ciphertext_hex, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(config_id) DO UPDATE SET
           masked_preview = excluded.masked_preview,
           iv_hex = excluded.iv_hex,
           tag_hex = excluded.tag_hex,
           ciphertext_hex = excluded.ciphertext_hex,
           updated_at = excluded.updated_at`
      )
      .run(configId, masked, encrypted.ivHex, encrypted.tagHex, encrypted.ciphertextHex, now);
  }

  getDecryptedVaultCredential(configId: string): string | null {
    const row = this.db
      .prepare(`SELECT iv_hex, tag_hex, ciphertext_hex FROM credential_vault WHERE config_id = ?`)
      .get(configId) as { iv_hex: string; tag_hex: string; ciphertext_hex: string } | undefined;
    if (!row) return null;
    try {
      return decryptVaultSecret({
        ivHex: row.iv_hex,
        tagHex: row.tag_hex,
        ciphertextHex: row.ciphertext_hex,
      });
    } catch {
      return null;
    }
  }

  deleteVaultCredential(configId: string): void {
    this.db.prepare(`DELETE FROM credential_vault WHERE config_id = ?`).run(configId);
  }

  clearAllVaultCredentials(): number {
    const res = this.db.prepare(`DELETE FROM credential_vault`).run();
    return Number(res.changes);
  }

  getVaultStats(): { storedKeyCount: number } {
    const row = this.db.prepare(`SELECT COUNT(*) as cnt FROM credential_vault`).get() as {
      cnt: number;
    };
    return { storedKeyCount: Number(row.cnt) };
  }

  listModelConfigs(): ModelConfig[] {
    const rows = this.db
      .prepare(
        `SELECT m.*, v.masked_preview
         FROM model_configs m
         LEFT JOIN credential_vault v ON v.config_id = m.id
         ORDER BY m.priority ASC, m.created_at ASC`
      )
      .all() as Array<Record<string, unknown>>;
    return rows.map((r) => this.mapModelConfigRow(r));
  }

  getModelConfig(id: string): ModelConfig | null {
    const row = this.db
      .prepare(
        `SELECT m.*, v.masked_preview
         FROM model_configs m
         LEFT JOIN credential_vault v ON v.config_id = m.id
         WHERE m.id = ?`
      )
      .get(id) as Record<string, unknown> | undefined;
    return row ? this.mapModelConfigRow(row) : null;
  }

  updateModelHealth(
    id: string,
    health: {
      healthStatus: ModelConfig['healthStatus'];
      lastLatencyMs?: number;
      lastError?: string;
    }
  ): ModelConfig | null {
    const now = new Date().toISOString();
    this.db
      .prepare(
        `UPDATE model_configs
         SET health_status = ?, last_latency_ms = ?, last_error = ?, last_tested_at = ?, updated_at = ?
         WHERE id = ?`
      )
      .run(
        health.healthStatus,
        health.lastLatencyMs ?? null,
        health.lastError ? redactSensitiveSecrets(health.lastError) : null,
        now,
        now,
        id
      );
    return this.getModelConfig(id);
  }

  deleteModelConfig(id: string): void {
    this.db.prepare(`DELETE FROM model_configs WHERE id = ?`).run(id);
  }

  private mapModelConfigRow(r: Record<string, unknown>): ModelConfig {
    const hasVaultKey = Boolean(r.masked_preview);
    const usesEnv = Boolean(r.uses_server_env_key);
    const envConfigured = usesEnv && Boolean(process.env.GEMINI_API_KEY?.trim());
    return {
      id: String(r.id),
      providerId: r.provider_id as ProviderPluginId,
      label: String(r.label),
      modelId: String(r.model_id),
      baseUrl: String(r.base_url),
      hasApiKey: hasVaultKey || envConfigured,
      maskedApiKey: r.masked_preview ? String(r.masked_preview) : envConfigured ? 'ENV_SECRET' : undefined,
      usesServerEnvKey: usesEnv,
      isLocal: Boolean(r.is_local),
      pricingTier: r.pricing_tier as ModelConfig['pricingTier'],
      capabilities: JSON.parse(String(r.capabilities_json)),
      enabled: Boolean(r.enabled),
      priority: Number(r.priority),
      healthStatus: r.health_status as ModelConfig['healthStatus'],
      lastLatencyMs: r.last_latency_ms !== null && r.last_latency_ms !== undefined ? Number(r.last_latency_ms) : undefined,
      lastError: r.last_error ? String(r.last_error) : undefined,
      lastTestedAt: r.last_tested_at ? String(r.last_tested_at) : undefined,
      inputCostPer1M: Number(r.input_cost_per_1m ?? 0),
      outputCostPer1M: Number(r.output_cost_per_1m ?? 0),
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    };
  }

  // --- Token Usage & Cost Ledger ---

  recordUsage(entry: Omit<UsageLedgerEntry, 'id' | 'createdAt'>): UsageLedgerEntry {
    const full: UsageLedgerEntry = {
      ...entry,
      id: crypto.randomUUID(),
      createdAt: new Date().toISOString(),
    };
    this.db
      .prepare(
        `INSERT INTO usage_ledger (
          id, config_id, provider_id, model_id, tokens_in, tokens_out, estimated_cost_usd, latency_ms, success, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        full.id,
        full.configId,
        full.providerId,
        full.modelId,
        full.tokensIn,
        full.tokensOut,
        full.estimatedCostUsd,
        full.latencyMs,
        full.success ? 1 : 0,
        full.createdAt
      );
    return full;
  }

  getUsageSummary(): UsageSummary {
    const totals = this.db
      .prepare(
        `SELECT COUNT(*) as reqs,
                COALESCE(SUM(tokens_in), 0) as t_in,
                COALESCE(SUM(tokens_out), 0) as t_out,
                COALESCE(SUM(estimated_cost_usd), 0) as cost
         FROM usage_ledger`
      )
      .get() as Record<string, unknown>;

    const grouped = this.db
      .prepare(
        `SELECT provider_id, model_id,
                COUNT(*) as reqs,
                COALESCE(SUM(tokens_in), 0) as t_in,
                COALESCE(SUM(tokens_out), 0) as t_out,
                COALESCE(SUM(estimated_cost_usd), 0) as cost
         FROM usage_ledger
         GROUP BY provider_id, model_id
         ORDER BY reqs DESC`
      )
      .all() as Array<Record<string, unknown>>;

    return {
      totalRequests: Number(totals.reqs ?? 0),
      totalTokensIn: Number(totals.t_in ?? 0),
      totalTokensOut: Number(totals.t_out ?? 0),
      totalEstimatedCostUsd: Number(totals.cost ?? 0),
      byProvider: grouped.map((g) => ({
        providerId: String(g.provider_id),
        modelId: String(g.model_id),
        requests: Number(g.reqs),
        tokensIn: Number(g.t_in),
        tokensOut: Number(g.t_out),
        estimatedCostUsd: Number(g.cost),
      })),
    };
  }

  // --- Multi-Conversation Management ---

  listConversations(search = ''): ConversationThread[] {
    const q = search.trim();
    const rows = (q
      ? this.db
          .prepare(
            `SELECT DISTINCT c.* FROM conversations c
             LEFT JOIN messages m ON m.session_id = c.id
             WHERE c.title LIKE ? OR m.content LIKE ?
             ORDER BY c.pinned DESC, c.updated_at DESC`
          )
          .all(`%${q}%`, `%${q}%`)
      : this.db
          .prepare(`SELECT * FROM conversations ORDER BY pinned DESC, updated_at DESC`)
          .all()) as Array<Record<string, unknown>>;

    return rows.map((r) => ({
      id: String(r.id),
      title: String(r.title),
      pinned: Boolean(r.pinned),
      preferredConfigId: r.preferred_config_id ? String(r.preferred_config_id) : undefined,
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    }));
  }

  createConversation(params: { title?: string; preferredConfigId?: string }): ConversationThread {
    const now = new Date().toISOString();
    const id = crypto.randomUUID();
    const title = (params.title || 'New Conversation').trim().slice(0, 80);
    this.db
      .prepare(
        `INSERT INTO conversations (id, title, pinned, preferred_config_id, created_at, updated_at)
         VALUES (?, ?, 0, ?, ?, ?)`
      )
      .run(id, title, params.preferredConfigId || null, now, now);
    return {
      id,
      title,
      pinned: false,
      preferredConfigId: params.preferredConfigId,
      createdAt: now,
      updatedAt: now,
    };
  }

  updateConversation(
    id: string,
    patch: { title?: string; pinned?: boolean; preferredConfigId?: string | null }
  ): ConversationThread | null {
    const existing = this.db
      .prepare(`SELECT * FROM conversations WHERE id = ?`)
      .get(id) as Record<string, unknown> | undefined;
    if (!existing) return null;

    const now = new Date().toISOString();
    const title = patch.title !== undefined ? patch.title.trim().slice(0, 80) : String(existing.title);
    const pinned = patch.pinned !== undefined ? (patch.pinned ? 1 : 0) : Number(existing.pinned);
    const prefCfg =
      patch.preferredConfigId !== undefined
        ? patch.preferredConfigId
        : existing.preferred_config_id
        ? String(existing.preferred_config_id)
        : null;

    this.db
      .prepare(
        `UPDATE conversations SET title = ?, pinned = ?, preferred_config_id = ?, updated_at = ? WHERE id = ?`
      )
      .run(title, pinned, prefCfg, now, id);

    return {
      id,
      title,
      pinned: Boolean(pinned),
      preferredConfigId: prefCfg || undefined,
      createdAt: String(existing.created_at),
      updatedAt: now,
    };
  }

  deleteConversation(id: string): void {
    if (id === 'default') {
      this.db.prepare(`DELETE FROM messages WHERE session_id = ?`).run(id);
      return;
    }
    this.db.prepare(`DELETE FROM messages WHERE session_id = ?`).run(id);
    this.db.prepare(`DELETE FROM conversations WHERE id = ?`).run(id);
  }

  addMessage(msg: Omit<ChatMessage, 'id' | 'createdAt'>): ChatMessage {
    const prefs = this.getPreferences();
    const id = crypto.randomUUID();
    const createdAt = new Date().toISOString();
    const sanitized = redactSensitiveSecrets(msg.content);
    const safeAttachments = msg.attachments?.map((a) => ({
      name: a.name,
      mimeType: a.mimeType,
      kind: a.kind,
      sizeBytes: a.sizeBytes,
      textExcerpt: a.textExcerpt ? redactSensitiveSecrets(a.textExcerpt.slice(0, 1200)) : undefined,
    }));
    const fullMsg: ChatMessage = {
      ...msg,
      content: sanitized,
      attachments: safeAttachments,
      id,
      createdAt,
    };

    // Ensure conversation row exists and bump updated_at
    this.db
      .prepare(
        `INSERT OR IGNORE INTO conversations (id, title, pinned, preferred_config_id, created_at, updated_at)
         VALUES (?, ?, 0, NULL, ?, ?)`
      )
      .run(fullMsg.sessionId, 'Conversation', createdAt, createdAt);
    this.db
      .prepare(`UPDATE conversations SET updated_at = ? WHERE id = ?`)
      .run(createdAt, fullMsg.sessionId);

    if (prefs.memoryEnabled) {
      this.db
        .prepare(
          `INSERT INTO messages (
            id, session_id, role, content, language, source_device, task_id, provider,
            config_id, attachments_json, tokens_in, tokens_out, estimated_cost_usd, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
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
          fullMsg.configId || null,
          safeAttachments ? JSON.stringify(safeAttachments) : null,
          fullMsg.tokensIn ?? null,
          fullMsg.tokensOut ?? null,
          fullMsg.estimatedCostUsd ?? null,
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
      configId: r.config_id ? String(r.config_id) : undefined,
      attachments: r.attachments_json ? JSON.parse(String(r.attachments_json)) : undefined,
      tokensIn: r.tokens_in !== null && r.tokens_in !== undefined ? Number(r.tokens_in) : undefined,
      tokensOut: r.tokens_out !== null && r.tokens_out !== undefined ? Number(r.tokens_out) : undefined,
      estimatedCostUsd:
        r.estimated_cost_usd !== null && r.estimated_cost_usd !== undefined
          ? Number(r.estimated_cost_usd)
          : undefined,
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
      conversations: this.listConversations(''),
      memoryItems: this.searchMemory(''),
      messages: this.getMessages(undefined, 500),
      tasks: this.listTasks(100),
      usageSummary: this.getUsageSummary(),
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
