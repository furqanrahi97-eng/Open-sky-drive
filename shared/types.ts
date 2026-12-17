export type TaskState =
  | 'IDLE'
  | 'UNDERSTANDING'
  | 'PLANNING'
  | 'WAITING_FOR_PERMISSION'
  | 'EXECUTING'
  | 'VERIFYING'
  | 'COMPLETED'
  | 'FAILED'
  | 'PAUSED'
  | 'CANCELLED';

export type AgentId =
  | 'main_orchestrator'
  | 'desktop_computer'
  | 'android_agent'
  | 'vision_agent'
  | 'voice_agent'
  | 'browser_agent'
  | 'research_agent'
  | 'coding_agent'
  | 'file_agent'
  | 'document_agent'
  | 'planning_agent'
  | 'verification_agent'
  | 'memory_agent'
  | 'security_agent';

export type PermissionActionType =
  | 'send_message'
  | 'publish_content'
  | 'delete_file'
  | 'install_software'
  | 'change_system_settings'
  | 'make_purchase'
  | 'modify_account'
  | 'share_private_data'
  | 'screen_preview'
  | 'run_command'
  | 'cross_device_exec';

export type ProviderPluginId =
  | 'ollama'
  | 'lmstudio'
  | 'gemini'
  | 'openai'
  | 'anthropic'
  | 'deepseek'
  | 'qwen'
  | 'mistral'
  | 'groq'
  | 'openrouter'
  | 'huggingface'
  | 'custom_openai';

export type ModelCapability = 'text' | 'vision' | 'document' | 'audio' | 'streaming';

export type PricingTier = 'free_local' | 'free_tier_limited' | 'paid_api';

export interface ProviderPluginMetadata {
  id: ProviderPluginId;
  displayName: string;
  protocol: 'ollama' | 'gemini' | 'anthropic' | 'huggingface' | 'openai_compatible';
  defaultBaseUrl: string;
  requiresApiKey: boolean;
  isLocal: boolean;
  pricingTier: PricingTier;
  supportedCapabilities: ModelCapability[];
  suggestedModels: Array<{
    id: string;
    label: string;
    capabilities: ModelCapability[];
    pricingTier: PricingTier;
    inputCostPer1M: number;
    outputCostPer1M: number;
    ramNote?: string;
  }>;
  setupHint: string;
}

export interface ModelConfig {
  id: string;
  providerId: ProviderPluginId;
  label: string;
  modelId: string;
  baseUrl: string;
  hasApiKey: boolean;
  maskedApiKey?: string;
  usesServerEnvKey?: boolean;
  isLocal: boolean;
  pricingTier: PricingTier;
  capabilities: ModelCapability[];
  enabled: boolean;
  priority: number;
  healthStatus: 'connected' | 'unreachable' | 'untested' | 'auth_error' | 'unsupported';
  lastLatencyMs?: number;
  lastError?: string;
  lastTestedAt?: string;
  inputCostPer1M: number;
  outputCostPer1M: number;
  createdAt: string;
  updatedAt: string;
}

export interface UsageLedgerEntry {
  id: string;
  configId: string;
  providerId: ProviderPluginId;
  modelId: string;
  tokensIn: number;
  tokensOut: number;
  estimatedCostUsd: number;
  latencyMs: number;
  success: boolean;
  createdAt: string;
}

export interface UsageSummary {
  totalRequests: number;
  totalTokensIn: number;
  totalTokensOut: number;
  totalEstimatedCostUsd: number;
  byProvider: Array<{
    providerId: string;
    modelId: string;
    requests: number;
    tokensIn: number;
    tokensOut: number;
    estimatedCostUsd: number;
  }>;
}

export interface ConversationThread {
  id: string;
  title: string;
  pinned: boolean;
  preferredConfigId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface MultimodalAttachment {
  name: string;
  mimeType: string;
  kind: 'image' | 'document' | 'audio';
  sizeBytes: number;
  textExcerpt?: string;
  base64Data?: string;
}

export interface AgentDefinition {
  id: AgentId;
  name: string;
  responsibility: string;
  allowedTools: string[];
  permissionBoundary: string;
  inputSchema: string;
  outputSchema: string;
  requiresConfirmationFor: PermissionActionType[];
}

export interface TaskStep {
  id: string;
  title: string;
  agentId: AgentId;
  tool: string;
  args: Record<string, unknown>;
  requiresPermission: boolean;
  permissionType?: PermissionActionType;
  permissionReason?: string;
  status: 'pending' | 'waiting_permission' | 'running' | 'completed' | 'failed' | 'skipped' | 'cancelled';
  output?: string;
  error?: string;
}

export interface TaskRecord {
  id: string;
  title: string;
  prompt: string;
  sourceDevice: 'windows' | 'android' | 'web';
  targetDevice: 'windows' | 'android' | 'backend';
  state: TaskState;
  currentStepIndex: number;
  steps: TaskStep[];
  progress: number;
  requiredPermissions: PermissionActionType[];
  errorDetails?: string;
  finalResult?: string;
  providerUsed?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ChatMessage {
  id: string;
  sessionId: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  language?: 'en' | 'hi' | 'hinglish';
  sourceDevice: 'windows' | 'android' | 'web';
  taskId?: string;
  provider?: string;
  configId?: string;
  attachments?: MultimodalAttachment[];
  tokensIn?: number;
  tokensOut?: number;
  estimatedCostUsd?: number;
  createdAt: string;
}

export interface MemoryItem {
  id: string;
  category: 'session' | 'preference' | 'project' | 'task' | 'device';
  key: string;
  value: string;
  createdAt: string;
  updatedAt: string;
}

export interface PairedDevice {
  id: string;
  name: string;
  platform: 'windows' | 'android' | 'web';
  connectionMode: 'local_wifi' | 'remote_tunnel' | 'websocket';
  status: 'connected' | 'disconnected' | 'revoked';
  lastSeenAt: string;
  pairedAt: string;
  capabilities: string[];
}

export interface PairingChallenge {
  code: string;
  expiresAt: string;
  qrDataUrl: string;
  pairingUrl: string;
}

export interface AuditLogEntry {
  id: string;
  actorDevice: string;
  action: string;
  resource: string;
  decision: 'allowed' | 'denied' | 'pending' | 'revoked';
  details: string;
  createdAt: string;
}

export interface ModelProviderStatus {
  activeProvider: string;
  activeConfigId?: string;
  fallbackConfigId?: string;
  offlineMode: boolean;
  ollama: {
    reachable: boolean;
    baseUrl: string;
    models: Array<{ name: string; sizeBytes?: number; quantized?: boolean }>;
    selectedModel: string;
    ramBudgetNote: string;
  };
  lmStudio: {
    reachable: boolean;
    baseUrl: string;
    models: string[];
  };
  gemini: {
    configured: boolean;
    model: string;
  };
  notice: string;
}

export interface UserPreferences {
  memoryEnabled: boolean;
  offlineMode: boolean;
  preferredProvider: 'auto' | 'ollama' | 'gemini' | string;
  preferredOllamaModel: string;
  activeConfigId: string;
  fallbackConfigId: string;
  voiceLanguage: 'en-IN' | 'hi-IN' | 'hinglish';
  voiceEnabled: boolean;
  wakeWordEnabled: boolean;
  setupCompleted: boolean;
  setupBannerDismissed: boolean;
  floatingEnabled: boolean;
  floatingX: number;
  floatingY: number;
  floatingSize: 'compact' | 'standard' | 'large';
  floatingOpacity: number;
  androidOverlayAcknowledged: boolean;
  accessibilityOptIn: boolean;
  githubRepo: string;
}

export interface WorkspaceFileEntry {
  name: string;
  path: string;
  type: 'file' | 'directory';
  size: number;
  modifiedAt: string;
  sha256?: string;
}

export interface ReleaseAssetInfo {
  id: number;
  name: string;
  sizeBytes: number;
  downloadCount: number;
  downloadUrl: string;
  contentType: string;
}

export interface GitHubReleaseEntry {
  id: number;
  tagName: string;
  version: string;
  name: string;
  body: string;
  publishedAt: string;
  draft: boolean;
  prerelease: boolean;
  htmlUrl: string;
  apkAsset?: ReleaseAssetInfo;
  aabAsset?: ReleaseAssetInfo;
  checksumAsset?: ReleaseAssetInfo;
  expectedSha256?: string;
}

export interface ReleaseStatusResponse {
  appName: string;
  installedVersion: string;
  installedVersionCode: number;
  installedChannel: 'stable' | 'beta' | 'draft';
  githubRepo: string;
  repoUrl: string;
  configured: boolean;
  updateAvailable: boolean;
  latestStable?: GitHubReleaseEntry;
  releases: GitHubReleaseEntry[];
  changelogMarkdown: string;
  fetchedAt: string;
  error?: string;
}
