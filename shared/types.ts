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
  activeProvider: 'ollama' | 'gemini' | 'offline_unavailable';
  offlineMode: boolean;
  ollama: {
    reachable: boolean;
    baseUrl: string;
    models: Array<{ name: string; sizeBytes?: number; quantized?: boolean }>;
    selectedModel: string;
    ramBudgetNote: string;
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
  preferredProvider: 'auto' | 'ollama' | 'gemini';
  preferredOllamaModel: string;
  voiceLanguage: 'en-IN' | 'hi-IN' | 'hinglish';
  voiceEnabled: boolean;
  wakeWordEnabled: boolean;
}

export interface WorkspaceFileEntry {
  name: string;
  path: string;
  type: 'file' | 'directory';
  size: number;
  modifiedAt: string;
  sha256?: string;
}
