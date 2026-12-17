import { GoogleGenAI } from '@google/genai';
import type { ModelProviderStatus, UserPreferences } from '../../shared/types.ts';

const DEFAULT_OLLAMA_URL = process.env.OLLAMA_BASE_URL || 'http://127.0.0.1:11434';
const DEFAULT_GEMINI_MODEL = 'gemini-4-hydrogen';

let cachedAiClient: GoogleGenAI | null = null;
function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;
  if (!cachedAiClient) {
    cachedAiClient = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
  }
  return cachedAiClient;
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

export async function getModelProviderStatus(
  prefs: UserPreferences
): Promise<ModelProviderStatus> {
  const ollamaInfo = await probeOllama(DEFAULT_OLLAMA_URL);
  const geminiConfigured = Boolean(process.env.GEMINI_API_KEY?.trim());
  const selectedModel =
    ollamaInfo.models.find((m) => m.name === prefs.preferredOllamaModel)?.name ||
    ollamaInfo.models[0]?.name ||
    prefs.preferredOllamaModel ||
    'qwen2.5:3b';

  let activeProvider: ModelProviderStatus['activeProvider'] = 'offline_unavailable';
  let notice = '';

  if (prefs.offlineMode) {
    if (ollamaInfo.reachable && ollamaInfo.models.length > 0) {
      activeProvider = 'ollama';
      notice = `Offline mode active using local Ollama model (${selectedModel}).`;
    } else {
      activeProvider = 'offline_unavailable';
      notice =
        'Offline mode active, but no local Ollama runtime was detected at 127.0.0.1:11434. Local file, coding, and deterministic task tools still operate; install Ollama + a small quantized model (e.g. ollama pull qwen2.5:3b) for local LLM reasoning.';
    }
  } else if (
    (prefs.preferredProvider === 'ollama' || prefs.preferredProvider === 'auto') &&
    ollamaInfo.reachable &&
    ollamaInfo.models.length > 0
  ) {
    activeProvider = 'ollama';
    notice = `Local-first routing active via Ollama (${selectedModel}).`;
  } else if (geminiConfigured && prefs.preferredProvider !== 'ollama') {
    activeProvider = 'gemini';
    notice = `Using configured server-side Gemini adapter (${DEFAULT_GEMINI_MODEL}).`;
  } else if (ollamaInfo.reachable) {
    activeProvider = 'offline_unavailable';
    notice =
      'Ollama is running but no models are installed yet. Run "ollama pull qwen2.5:3b" for 8 GB RAM CPU-compatible inference.';
  } else {
    activeProvider = 'offline_unavailable';
    notice =
      'No local Ollama model or online API key detected. Local deterministic agents (File, Coding, Pairing, Task State Machine) remain operational at ₹0 cost. Install Ollama locally for open-source LLM inference.';
  }

  return {
    activeProvider,
    offlineMode: prefs.offlineMode,
    ollama: {
      reachable: ollamaInfo.reachable,
      baseUrl: DEFAULT_OLLAMA_URL,
      models: ollamaInfo.models,
      selectedModel,
      ramBudgetNote:
        '8 GB RAM CPU profile: prefer single 2B–3B Q4_K_M quantized model (e.g. qwen2.5:3b, llama3.2:3b, gemma2:2b).',
    },
    gemini: {
      configured: geminiConfigured,
      model: DEFAULT_GEMINI_MODEL,
    },
    notice,
  };
}

export async function runModelInference(params: {
  prompt: string;
  systemInstruction: string;
  prefs: UserPreferences;
}): Promise<{ text: string; provider: string }> {
  const status = await getModelProviderStatus(params.prefs);

  if (status.activeProvider === 'ollama') {
    const res = await fetch(`${DEFAULT_OLLAMA_URL.replace(/\/+$/, '')}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: status.ollama.selectedModel,
        stream: false,
        options: { num_ctx: 4096 },
        messages: [
          { role: 'system', content: params.systemInstruction },
          { role: 'user', content: params.prompt },
        ],
      }),
    });
    if (res.ok) {
      const data = (await res.json()) as { message?: { content?: string } };
      if (data.message?.content) {
        return {
          text: data.message.content.trim(),
          provider: `ollama:${status.ollama.selectedModel}`,
        };
      }
    }
  }

  if (status.activeProvider === 'gemini' && !params.prefs.offlineMode) {
    const ai = getGeminiClient();
    if (ai) {
      try {
        const interaction = await ai.interactions.create({
          model: DEFAULT_GEMINI_MODEL,
          input: params.prompt,
          system_instruction: params.systemInstruction,
          generation_config: { thinking_level: 'low' },
          store: false,
        });
        const text = interaction.output_text?.trim();
        if (text) {
          return { text, provider: `gemini:${DEFAULT_GEMINI_MODEL}` };
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Upstream inference error';
        return {
          text: `Online model request failed (${msg}). Local deterministic tools remain available; you can also install Ollama locally for offline inference.`,
          provider: 'deterministic-fallback',
        };
      }
    }
  }

  return {
    text:
      `Local-only deterministic mode active. ${status.notice}\n\n` +
      `I can still execute workspace file operations, ZIP integrity checks, coding workspace builds, QR device pairing, and safe browser research directly.`,
    provider: 'local-deterministic',
  };
}
