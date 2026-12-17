import { GoogleGenAI } from '@google/genai';
import type {
  ModelConfig,
  ModelProviderStatus,
  MultimodalAttachment,
  UserPreferences,
} from '../../shared/types.ts';
import type { FurquanDatabase } from '../db.ts';
import { validateExternalUrl } from '../security.ts';
import { getPluginMetadata } from './providerPlugins.ts';

const DEFAULT_OLLAMA_URL = process.env.OLLAMA_BASE_URL || 'http://127.0.0.1:11434';
const DEFAULT_LMSTUDIO_URL = 'http://127.0.0.1:1234/v1';

function createGeminiClient(apiKey: string): GoogleGenAI {
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

async function assertSafeEndpointUrl(baseUrl: string, isLocal: boolean): Promise<string> {
  const clean = baseUrl.trim().replace(/\/+$/, '');
  const parsed = new URL(clean);
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Provider endpoint must use http or https');
  }
  const host = parsed.hostname.toLowerCase();
  const isLoopback = host === '127.0.0.1' || host === 'localhost' || host === '::1';
  if (isLoopback) {
    if (!isLocal) {
      throw new Error('Loopback addresses are permitted only for local providers (Ollama / LM Studio / Local custom)');
    }
    return clean;
  }
  await validateExternalUrl(clean);
  return clean;
}

export async function probeOllama(baseUrl = DEFAULT_OLLAMA_URL): Promise<{
  reachable: boolean;
  models: Array<{ name: string; sizeBytes?: number; quantized?: boolean }>;
}> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 1200);
    const res = await fetch(`${baseUrl.replace(/\/+$/, '')}/api/tags`, {
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!res.ok) return { reachable: false, models: [] };
    const data = (await res.json()) as {
      models?: Array<{ name: string; size?: number; details?: { quantization_level?: string } }>;
    };
    const models = (data.models || []).map((m) => ({
      name: m.name,
      sizeBytes: m.size,
      quantized: Boolean(m.details?.quantization_level || /q[2-8]/i.test(m.name)),
    }));
    return { reachable: true, models };
  } catch {
    return { reachable: false, models: [] };
  }
}

export async function probeLmStudio(baseUrl = DEFAULT_LMSTUDIO_URL): Promise<{
  reachable: boolean;
  models: string[];
}> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 1200);
    const res = await fetch(`${baseUrl.replace(/\/+$/, '')}/models`, {
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!res.ok) return { reachable: false, models: [] };
    const data = (await res.json()) as { data?: Array<{ id: string }> };
    return {
      reachable: true,
      models: (data.data || []).map((m) => m.id),
    };
  } catch {
    return { reachable: false, models: [] };
  }
}

export async function testModelConfigConnection(
  db: FurquanDatabase,
  config: ModelConfig
): Promise<ModelConfig> {
  const started = Date.now();
  const plugin = getPluginMetadata(config.providerId);

  try {
    if (plugin.requiresApiKey) {
      const vaultKey = db.getDecryptedVaultCredential(config.id);
      const hasEnvGemini = plugin.protocol === 'gemini' && config.usesServerEnvKey && Boolean(process.env.GEMINI_API_KEY?.trim());
      if (!vaultKey && !hasEnvGemini) {
        return db.updateModelHealth(config.id, {
          healthStatus: 'auth_error',
          lastLatencyMs: Date.now() - started,
          lastError: `API key required for ${plugin.displayName}. Store one in the encrypted server vault.`,
        })!;
      }
    }

    const safeBase = await assertSafeEndpointUrl(config.baseUrl || plugin.defaultBaseUrl, config.isLocal);

    if (plugin.protocol === 'ollama') {
      const info = await probeOllama(safeBase);
      const latency = Date.now() - started;
      if (!info.reachable) {
        return db.updateModelHealth(config.id, {
          healthStatus: 'unreachable',
          lastLatencyMs: latency,
          lastError: `Ollama server not reachable at ${safeBase}`,
        })!;
      }
      if (info.models.length === 0) {
        return db.updateModelHealth(config.id, {
          healthStatus: 'unsupported',
          lastLatencyMs: latency,
          lastError: `Ollama reachable, but no models installed. Run "ollama pull ${config.modelId}".`,
        })!;
      }
      const hasModel = info.models.some((m) => m.name === config.modelId);
      return db.updateModelHealth(config.id, {
        healthStatus: hasModel ? 'connected' : 'unsupported',
        lastLatencyMs: latency,
        lastError: hasModel
          ? undefined
          : `Model "${config.modelId}" not pulled yet. Installed: ${info.models.map((m) => m.name).join(', ')}`,
      })!;
    }

    if (plugin.protocol === 'gemini') {
      const vaultKey = db.getDecryptedVaultCredential(config.id);
      const apiKey = vaultKey || (config.usesServerEnvKey ? process.env.GEMINI_API_KEY?.trim() : '');
      if (!apiKey) {
        return db.updateModelHealth(config.id, {
          healthStatus: 'auth_error',
          lastLatencyMs: Date.now() - started,
          lastError: 'No Gemini API key found in encrypted vault or server environment.',
        })!;
      }
      const ai = createGeminiClient(apiKey);
      const ping = await ai.interactions.create({
        model: config.modelId,
        input: 'Reply with OK',
        generation_config: { thinking_level: 'low' },
        store: false,
      });
      const latency = Date.now() - started;
      if (ping.output_text) {
        return db.updateModelHealth(config.id, {
          healthStatus: 'connected',
          lastLatencyMs: latency,
        })!;
      }
      return db.updateModelHealth(config.id, {
        healthStatus: 'unreachable',
        lastLatencyMs: latency,
        lastError: 'Gemini endpoint returned empty output.',
      })!;
    }

    const vaultKey = db.getDecryptedVaultCredential(config.id);

    if (plugin.protocol === 'anthropic') {
      const res = await fetch(`${safeBase}/messages`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': vaultKey || '',
          'anthropic-version': '2023-06-01',
        },
        body: JSON.stringify({
          model: config.modelId,
          max_tokens: 8,
          messages: [{ role: 'user', content: 'ping' }],
        }),
      });
      const latency = Date.now() - started;
      if (res.status === 401 || res.status === 403) {
        return db.updateModelHealth(config.id, {
          healthStatus: 'auth_error',
          lastLatencyMs: latency,
          lastError: `Authentication rejected (${res.status})`,
        })!;
      }
      if (!res.ok) {
        return db.updateModelHealth(config.id, {
          healthStatus: 'unreachable',
          lastLatencyMs: latency,
          lastError: `Anthropic endpoint returned HTTP ${res.status}`,
        })!;
      }
      return db.updateModelHealth(config.id, {
        healthStatus: 'connected',
        lastLatencyMs: latency,
      })!;
    }

    // OpenAI-compatible & HuggingFace Router probe
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const headers: Record<string, string> = {};
    if (vaultKey) headers.Authorization = `Bearer ${vaultKey}`;
    const res = await fetch(`${safeBase}/models`, {
      headers,
      signal: controller.signal,
    });
    clearTimeout(timer);
    const latency = Date.now() - started;

    if (res.status === 401 || res.status === 403) {
      return db.updateModelHealth(config.id, {
        healthStatus: 'auth_error',
        lastLatencyMs: latency,
        lastError: `API key rejected (HTTP ${res.status})`,
      })!;
    }
    if (!res.ok) {
      return db.updateModelHealth(config.id, {
        healthStatus: 'unreachable',
        lastLatencyMs: latency,
        lastError: `Endpoint returned HTTP ${res.status}`,
      })!;
    }
    return db.updateModelHealth(config.id, {
      healthStatus: 'connected',
      lastLatencyMs: latency,
    })!;
  } catch (err) {
    return db.updateModelHealth(config.id, {
      healthStatus: 'unreachable',
      lastLatencyMs: Date.now() - started,
      lastError: err instanceof Error ? err.message : 'Connection probe failed',
    })!;
  }
}

export async function getModelProviderStatus(
  prefs: UserPreferences,
  db?: FurquanDatabase
): Promise<ModelProviderStatus> {
  const ollamaInfo = await probeOllama(DEFAULT_OLLAMA_URL);
  const lmStudioInfo = await probeLmStudio(DEFAULT_LMSTUDIO_URL);
  const geminiConfigured = Boolean(process.env.GEMINI_API_KEY?.trim());
  const selectedModel =
    ollamaInfo.models.find((m) => m.name === prefs.preferredOllamaModel)?.name ||
    ollamaInfo.models[0]?.name ||
    prefs.preferredOllamaModel ||
    'qwen2.5:3b';

  const configs = db ? db.listModelConfigs().filter((c) => c.enabled) : [];
  const activeCfg = configs.find((c) => c.id === prefs.activeConfigId);

  let activeProvider = 'offline_unavailable';
  let notice = '';

  if (prefs.offlineMode) {
    if (ollamaInfo.reachable && ollamaInfo.models.length > 0) {
      activeProvider = `ollama:${selectedModel}`;
      notice = `Offline mode active using local Ollama (${selectedModel}).`;
    } else if (lmStudioInfo.reachable && lmStudioInfo.models.length > 0) {
      activeProvider = `lmstudio:${lmStudioInfo.models[0]}`;
      notice = `Offline mode active using local LM Studio (${lmStudioInfo.models[0]}).`;
    } else {
      activeProvider = 'offline_unavailable';
      notice =
        'Offline mode active, and neither Ollama nor LM Studio is reachable locally. Local deterministic agents remain operational.';
    }
  } else if (activeCfg && !activeCfg.isLocal && activeCfg.hasApiKey && prefs.preferredProvider !== 'ollama') {
    activeProvider = `${activeCfg.providerId}:${activeCfg.modelId}`;
    notice = `Routing via configured model "${activeCfg.label}" (${activeCfg.modelId}).`;
  } else if (ollamaInfo.reachable && ollamaInfo.models.length > 0) {
    activeProvider = `ollama:${selectedModel}`;
    notice = `Local-first routing active via Ollama (${selectedModel}).`;
  } else if (lmStudioInfo.reachable && lmStudioInfo.models.length > 0) {
    activeProvider = `lmstudio:${lmStudioInfo.models[0]}`;
    notice = `Local-first routing active via LM Studio (${lmStudioInfo.models[0]}).`;
  } else if (activeCfg && activeCfg.hasApiKey) {
    activeProvider = `${activeCfg.providerId}:${activeCfg.modelId}`;
    notice = `Local engines offline; routing via ${activeCfg.label} (${activeCfg.modelId}).`;
  } else if (geminiConfigured) {
    activeProvider = 'gemini:gemini-4-hydrogen';
    notice = 'Local engines not detected; using configured server-side Gemini adapter (gemini-4-hydrogen).';
  } else {
    const anyReadyCloud = configs.find((c) => !c.isLocal && c.hasApiKey);
    if (anyReadyCloud) {
      activeProvider = `${anyReadyCloud.providerId}:${anyReadyCloud.modelId}`;
      notice = `Routing via configured provider "${anyReadyCloud.label}".`;
    } else {
      activeProvider = 'offline_unavailable';
      notice =
        'No local Ollama/LM Studio runtime or configured API key detected. Deterministic workspace agents remain available at ₹0 cost; connect a local or cloud provider in Model Marketplace.';
    }
  }

  return {
    activeProvider,
    activeConfigId: prefs.activeConfigId,
    fallbackConfigId: prefs.fallbackConfigId,
    offlineMode: prefs.offlineMode,
    ollama: {
      reachable: ollamaInfo.reachable,
      baseUrl: DEFAULT_OLLAMA_URL,
      models: ollamaInfo.models,
      selectedModel,
      ramBudgetNote:
        '8 GB RAM CPU profile: prefer single 2B–3B Q4_K_M quantized model (e.g. qwen2.5:3b, llama3.2:3b).',
    },
    lmStudio: {
      reachable: lmStudioInfo.reachable,
      baseUrl: DEFAULT_LMSTUDIO_URL,
      models: lmStudioInfo.models,
    },
    gemini: {
      configured: geminiConfigured,
      model: 'gemini-4-hydrogen',
    },
    notice,
  };
}

function estimateTokens(text: string): number {
  return Math.max(1, Math.ceil(text.length / 4));
}

async function invokeSingleConfig(params: {
  db?: FurquanDatabase;
  config: ModelConfig;
  prompt: string;
  systemInstruction: string;
  attachments?: MultimodalAttachment[];
  onDelta?: (delta: string) => void;
}): Promise<{ text: string; tokensIn: number; tokensOut: number; costUsd: number }> {
  const { db, config, prompt, systemInstruction, attachments, onDelta } = params;
  const plugin = getPluginMetadata(config.providerId);
  const safeBase = await assertSafeEndpointUrl(config.baseUrl || plugin.defaultBaseUrl, config.isLocal);

  const hasImages = Boolean(attachments?.some((a) => a.kind === 'image' && a.base64Data));
  if (hasImages && !config.capabilities.includes('vision')) {
    throw new Error(
      `Model "${config.modelId}" (${config.providerId}) does not support image/vision inputs.`
    );
  }

  const docContext = (attachments || [])
    .filter((a) => a.textExcerpt)
    .map((a) => `[Attached ${a.kind}: ${a.name}]\n${a.textExcerpt}`)
    .join('\n\n');
  const fullPrompt = docContext ? `${prompt}\n\n${docContext}` : prompt;

  if (plugin.protocol === 'ollama') {
    const res = await fetch(`${safeBase}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: config.modelId,
        stream: false,
        options: { num_ctx: 4096 },
        messages: [
          { role: 'system', content: systemInstruction },
          { role: 'user', content: fullPrompt },
        ],
      }),
    });
    if (!res.ok) throw new Error(`Ollama returned HTTP ${res.status}`);
    const data = (await res.json()) as {
      message?: { content?: string };
      prompt_eval_count?: number;
      eval_count?: number;
    };
    const text = data.message?.content?.trim();
    if (!text) throw new Error('Ollama returned an empty response');
    onDelta?.(text);
    return {
      text,
      tokensIn: data.prompt_eval_count ?? estimateTokens(systemInstruction + fullPrompt),
      tokensOut: data.eval_count ?? estimateTokens(text),
      costUsd: 0,
    };
  }

  if (plugin.protocol === 'gemini') {
    const vaultKey = db ? db.getDecryptedVaultCredential(config.id) : null;
    const apiKey = vaultKey || (config.usesServerEnvKey ? process.env.GEMINI_API_KEY?.trim() : '');
    if (!apiKey) throw new Error('Gemini API key is not configured');
    const ai = createGeminiClient(apiKey);

    const inputPayload: string | Array<Record<string, unknown>> = hasImages
      ? [
          ...(attachments || [])
            .filter((a) => a.kind === 'image' && a.base64Data)
            .map((a) => ({
              type: 'image',
              mime_type: a.mimeType,
              data: a.base64Data,
            })),
          { type: 'text', text: fullPrompt },
        ]
      : fullPrompt;

    if (onDelta && config.capabilities.includes('streaming')) {
      const stream = await ai.interactions.create({
        model: config.modelId,
        input: inputPayload as string,
        system_instruction: systemInstruction,
        generation_config: { thinking_level: 'low' },
        stream: true,
        store: false,
      });
      let acc = '';
      for await (const event of stream) {
        if (event.event_type === 'step.delta' && event.delta.type === 'text' && event.delta.text) {
          acc += event.delta.text;
          onDelta(event.delta.text);
        }
      }
      const tokensIn = estimateTokens(systemInstruction + fullPrompt);
      const tokensOut = estimateTokens(acc);
      const costUsd =
        (tokensIn / 1_000_000) * config.inputCostPer1M +
        (tokensOut / 1_000_000) * config.outputCostPer1M;
      return { text: acc.trim(), tokensIn, tokensOut, costUsd };
    }

    const interaction = await ai.interactions.create({
      model: config.modelId,
      input: inputPayload as string,
      system_instruction: systemInstruction,
      generation_config: { thinking_level: 'low' },
      store: false,
    });
    const text = interaction.output_text?.trim();
    if (!text) throw new Error('Gemini returned empty output');
    onDelta?.(text);
    const tokensIn = estimateTokens(systemInstruction + fullPrompt);
    const tokensOut = estimateTokens(text);
    const costUsd =
      (tokensIn / 1_000_000) * config.inputCostPer1M +
      (tokensOut / 1_000_000) * config.outputCostPer1M;
    return { text, tokensIn, tokensOut, costUsd };
  }

  const vaultKey = db ? db.getDecryptedVaultCredential(config.id) : null;
  if (plugin.requiresApiKey && !vaultKey) {
    throw new Error(`No API key stored in vault for ${config.label}`);
  }

  if (plugin.protocol === 'anthropic') {
    const res = await fetch(`${safeBase}/messages`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': vaultKey || '',
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: config.modelId,
        max_tokens: 1024,
        system: systemInstruction,
        messages: [{ role: 'user', content: fullPrompt }],
      }),
    });
    if (!res.ok) throw new Error(`Anthropic HTTP ${res.status}`);
    const data = (await res.json()) as {
      content?: Array<{ type: string; text?: string }>;
      usage?: { input_tokens?: number; output_tokens?: number };
    };
    const text = (data.content || [])
      .filter((c) => c.type === 'text')
      .map((c) => c.text || '')
      .join('')
      .trim();
    if (!text) throw new Error('Anthropic returned empty content');
    onDelta?.(text);
    const tokensIn = data.usage?.input_tokens ?? estimateTokens(systemInstruction + fullPrompt);
    const tokensOut = data.usage?.output_tokens ?? estimateTokens(text);
    const costUsd =
      (tokensIn / 1_000_000) * config.inputCostPer1M +
      (tokensOut / 1_000_000) * config.outputCostPer1M;
    return { text, tokensIn, tokensOut, costUsd };
  }

  // OpenAI-compatible & Hugging Face Router
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (vaultKey) headers.Authorization = `Bearer ${vaultKey}`;

  const userContent: unknown = hasImages
    ? [
        { type: 'text', text: fullPrompt },
        ...(attachments || [])
          .filter((a) => a.kind === 'image' && a.base64Data)
          .map((a) => ({
            type: 'image_url',
            image_url: { url: `data:${a.mimeType};base64,${a.base64Data}` },
          })),
      ]
    : fullPrompt;

  const res = await fetch(`${safeBase}/chat/completions`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      model: config.modelId,
      messages: [
        { role: 'system', content: systemInstruction },
        { role: 'user', content: userContent },
      ],
    }),
  });
  if (!res.ok) throw new Error(`${plugin.displayName} returned HTTP ${res.status}`);
  const data = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
    usage?: { prompt_tokens?: number; completion_tokens?: number };
  };
  const text = data.choices?.[0]?.message?.content?.trim();
  if (!text) throw new Error(`${plugin.displayName} returned empty message`);
  onDelta?.(text);
  const tokensIn = data.usage?.prompt_tokens ?? estimateTokens(systemInstruction + fullPrompt);
  const tokensOut = data.usage?.completion_tokens ?? estimateTokens(text);
  const costUsd =
    (tokensIn / 1_000_000) * config.inputCostPer1M +
    (tokensOut / 1_000_000) * config.outputCostPer1M;
  return { text, tokensIn, tokensOut, costUsd };
}

export async function runModelInference(params: {
  db?: FurquanDatabase;
  prompt: string;
  systemInstruction: string;
  prefs: UserPreferences;
  requestedConfigId?: string;
  attachments?: MultimodalAttachment[];
  onDelta?: (delta: string) => void;
}): Promise<{
  text: string;
  provider: string;
  configId?: string;
  tokensIn?: number;
  tokensOut?: number;
  estimatedCostUsd?: number;
}> {
  const { db, prompt, systemInstruction, prefs, requestedConfigId, attachments, onDelta } = params;
  const status = await getModelProviderStatus(prefs, db);
  const configs = db ? db.listModelConfigs().filter((c) => c.enabled) : [];

  // Build candidate ordered chain: requestedConfigId -> local-first (if auto) -> active -> fallback
  const candidates: ModelConfig[] = [];
  const pushUnique = (cfg?: ModelConfig) => {
    if (!cfg) return;
    if (prefs.offlineMode && !cfg.isLocal) return;
    if (!candidates.some((c) => c.id === cfg.id)) candidates.push(cfg);
  };

  if (requestedConfigId) {
    pushUnique(configs.find((c) => c.id === requestedConfigId));
  }

  if (prefs.preferredProvider === 'auto') {
    if (status.ollama.reachable && status.ollama.models.length > 0) {
      pushUnique(configs.find((c) => c.providerId === 'ollama'));
    }
    if (status.lmStudio.reachable && status.lmStudio.models.length > 0) {
      pushUnique(configs.find((c) => c.providerId === 'lmstudio'));
    }
  }

  pushUnique(configs.find((c) => c.id === prefs.activeConfigId));
  pushUnique(configs.find((c) => c.id === prefs.fallbackConfigId));
  for (const c of configs) {
    if (c.isLocal || c.hasApiKey) pushUnique(c);
  }

  const errors: string[] = [];
  for (const cfg of candidates) {
    if (!cfg.isLocal && !cfg.hasApiKey) continue;
    const t0 = Date.now();
    try {
      const res = await invokeSingleConfig({
        db,
        config: cfg,
        prompt,
        systemInstruction,
        attachments,
        onDelta,
      });
      const latencyMs = Date.now() - t0;
      db?.updateModelHealth(cfg.id, { healthStatus: 'connected', lastLatencyMs: latencyMs });
      db?.recordUsage({
        configId: cfg.id,
        providerId: cfg.providerId,
        modelId: cfg.modelId,
        tokensIn: res.tokensIn,
        tokensOut: res.tokensOut,
        estimatedCostUsd: res.costUsd,
        latencyMs,
        success: true,
      });
      return {
        text: res.text,
        provider: `${cfg.providerId}:${cfg.modelId}`,
        configId: cfg.id,
        tokensIn: res.tokensIn,
        tokensOut: res.tokensOut,
        estimatedCostUsd: res.costUsd,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Inference error';
      errors.push(`${cfg.label}: ${msg}`);
      const latencyMs = Date.now() - t0;
      db?.updateModelHealth(cfg.id, {
        healthStatus: msg.includes('vision') ? 'unsupported' : 'unreachable',
        lastLatencyMs: latencyMs,
        lastError: msg,
      });
      db?.recordUsage({
        configId: cfg.id,
        providerId: cfg.providerId,
        modelId: cfg.modelId,
        tokensIn: 0,
        tokensOut: 0,
        estimatedCostUsd: 0,
        latencyMs,
        success: false,
      });
    }
  }

  const errNote = errors.length ? `Attempted providers failed: ${errors.join(' | ')}. ` : '';
  const fallbackText =
    `Local deterministic mode active. ${errNote}${status.notice}\n\n` +
    `You can add or test a provider in the Model Marketplace tab, or use local File, Coding, Pairing, and Agent tools directly.`;
  onDelta?.(fallbackText);
  return {
    text: fallbackText,
    provider: 'local-deterministic',
  };
}
