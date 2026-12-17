// Shared domain types. Imported by main, preload and renderer. No runtime dependencies.

export type ProviderId = 'openrouter' | 'anthropic' | 'openai' | 'google' | 'groq' | 'mistral' | 'ollama' | 'openai-compatible' | 'nextc-free'
export const PROVIDER_IDS: ProviderId[] = ['openrouter', 'anthropic', 'openai', 'google', 'groq', 'mistral', 'ollama', 'openai-compatible', 'nextc-free']

export type AgentMode = 'ask' | 'agent' | 'plan' | 'flow'
export type AgentRole = 'default' | 'architect' | 'developer' | 'debugger' | 'reviewer' | 'tester'
export const AGENT_ROLES: AgentRole[] = ['architect', 'developer', 'debugger', 'reviewer', 'tester']

export interface ModelSelection { provider: ProviderId; model: string }
export interface ModelSettings { temperature?: number; maxOutputTokens?: number; contextWindow?: number }
export interface ModelInfo {
  id: string
  label?: string
  access: 'free' | 'paid' | 'local' | 'unknown'
  available: boolean
  note?: string
  contextWindow?: number
  tools?: boolean
  vision?: boolean
  reasoning?: boolean
  pricing?: {
    inputPerM?: number
    outputPerM?: number
  }
}

export type AuthMethod = 'oauth' | 'api-key' | 'none'
export type ErrorKind = 'auth' | 'rate-limit' | 'outage' | 'network' | 'timeout' | 'bad-request' | 'not-found' | 'interrupted' | 'unknown'

/** Static, non-secret description of a provider (shown in the UI). */
export interface ProviderMeta {
  label: string
  tagline: string
  tools: boolean
  streaming: boolean
  images: boolean
  /** A credential must exist before the provider can be used (an optional key does not count). */
  needsKey: boolean
  /** Supported ways to connect, in order of preference. */
  auth: AuthMethod[]
  keyUrl?: string
  keyHint?: string
  defaultBaseUrl: string
  editableBaseUrl: boolean
  suggestedModel?: string
  local?: boolean
  recommended?: boolean
  notes: string[]
}
export type ProviderCaps = ProviderMeta

export interface ProviderPublic { baseUrl: string; defaultModel?: string }

/** What is stored locally about a connection. Never contains the secret itself. */
export interface AuthStatus { provider: ProviderId; connected: boolean; method: 'oauth' | 'api-key' | 'none' | 'local'; label?: string; connectedAt?: number }
export interface ConnectState { provider: ProviderId; state: 'idle' | 'waiting' | 'exchanging' | 'connected' | 'error' | 'cancelled'; message?: string; url?: string; mode?: 'loopback' | 'manual' }
export interface TestResult { ok: boolean; message: string; kind?: ErrorKind; ms?: number; modelCount?: number }
export interface OllamaStatus { running: boolean; baseUrl: string; version?: string; models: { name: string; sizeBytes?: number; tools?: boolean; vision?: boolean }[]; error?: string }

// ---------- Unified model catalogue ----------
export interface CatalogModel {
  id: string // `${provider}:${modelId}`
  provider: ProviderId
  modelId: string
  name: string
  /** free = the provider's own data prices it at zero; paid = priced; local = runs on this machine; unknown = no pricing data (a free account tier is NOT assumed). */
  access: 'free' | 'paid' | 'local' | 'unknown'
  pricing?: { inputPerM?: number; outputPerM?: number } // USD per million tokens
  contextWindow?: number
  tools?: boolean
  vision?: boolean
  reasoning?: boolean
  available: boolean
  note?: string
  source: 'api' | 'preset' | 'manual'
}
export interface CatalogProviderStatus { provider: ProviderId; ok: boolean; count: number; source: 'api' | 'preset' | 'none'; fetchedAt?: number; cached?: boolean; needsAuth?: boolean; error?: string }
export interface Catalog { models: CatalogModel[]; providers: CatalogProviderStatus[] }

export interface ShortcutMap { [action: string]: string }

export interface AgentConfig { enabled: boolean; model?: ModelSelection | null; extraInstructions: string }

export interface McpServerConfig { id: string; name: string; command: string; args: string[]; env: Record<string, string>; enabled: boolean }
export interface McpTestResult { tools: { name: string; description?: string }[] }

export interface PublicSettings {
  providers: Record<ProviderId, ProviderPublic>
  recentModels: ModelSelection[]
  onboardingDone: boolean
  keyStorage: 'os-encrypted' | 'local-key-file'
  selection: ModelSelection | null
  modelSettings: Record<string, ModelSettings> // key: provider:model
  customInstructions: string
  permissions: {
    autoAcceptEdits: boolean
    autoApproveReadOnlyCommands: boolean
    passSecretEnv: boolean
    commandTimeoutSec: number
    maxStepsPerRun: number
  }
  shortcuts: ShortcutMap
  appearance: {
    theme: 'forest' | 'ember' | 'sepia' | 'graphite' | 'obsidian'
    accent: string
    fontScale: number
    reduceMotion: boolean
  }
  flow: { approval: 'plan' | 'each-task' | 'none'; maxFixAttempts: number }
  agents: Record<string, AgentConfig>
  mcpServers: McpServerConfig[]
}

// ---------- Conversation ----------
export type ToolUi =
  | { kind: 'edit'; path: string; op: 'create' | 'modify' | 'delete' | 'rename'; additions: number; deletions: number; patch: string; from?: string }
  | { kind: 'command'; command: string; cwd: string; exitCode: number | null; durationMs: number; truncated: boolean; processId?: string; timedOut?: boolean; cancelled?: boolean }
  | { kind: 'read'; path: string; lines: number; from: number }
  | { kind: 'list'; path: string; entries: number }
  | { kind: 'search'; query: string; matches: number }
  | { kind: 'plan'; markdown: string }
  | { kind: 'note'; text: string }

export type Part =
  | { type: 'text'; text: string }
  | { type: 'image'; mediaType: string; data: string; name?: string }
  | { type: 'tool_use'; id: string; name: string; input: Record<string, any>; meta?: any }
  | { type: 'tool_result'; toolUseId: string; name: string; content: string; isError?: boolean; ui?: ToolUi; durationMs?: number }

export interface Usage { inputTokens?: number; outputTokens?: number }

export interface ChatMessage {
  id: string
  role: 'user' | 'assistant'
  parts: Part[]
  createdAt: number
  runId?: string
  agent?: AgentRole
  model?: string
  usage?: Usage
  error?: string
  errorKind?: ErrorKind
  errorProvider?: ProviderId
  kind?: 'tool-results' | 'flow-task' | 'flow-note' | 'attachment-context'
  label?: string
}

export interface TaskItem { id: string; title: string; status: 'pending' | 'in_progress' | 'done' | 'blocked' }
export interface PlanDoc { markdown: string; status: 'proposed' | 'approved' | 'dismissed'; createdAt: number }

export type SessionStatus = 'idle' | 'running' | 'waiting' | 'error'
export interface SessionMeta {
  id: string
  workspaceId: string
  title: string
  mode: AgentMode
  role: AgentRole
  kind: 'chat' | 'agent-task' | 'flow'
  createdAt: number
  updatedAt: number
  status: SessionStatus
  messageCount: number
  flowId?: string
}
export interface Session extends SessionMeta {
  messages: ChatMessage[]
  tasks: TaskItem[]
  plan?: PlanDoc
  model?: ModelSelection | null
}

export interface Attachment { name: string; mediaType: string; data: string; kind: 'image' | 'text' }

// ---------- Approvals ----------
export type ApprovalKind = 'command' | 'edit' | 'delete' | 'protected-write' | 'question' | 'flow-checkpoint' | 'mcp'
export type ApprovalDecision = 'allow-once' | 'allow-session' | 'allow-always' | 'deny'
export interface ApprovalRequest {
  id: string
  sessionId: string
  kind: ApprovalKind
  title: string
  detail: string // command text, path, question text
  preview?: string // unified diff preview
  risk?: 'safe' | 'normal' | 'dangerous'
  reason?: string
  cwd?: string
  options?: string[] // for questions
  toolUseId?: string
  role: AgentRole
}
export interface ApprovalResponse { id: string; decision: ApprovalDecision; text?: string }

// ---------- Agent events ----------
export type AgentEvent =
  | { type: 'run-start'; sessionId: string; runId: string; role: AgentRole; mode: AgentMode }
  | { type: 'message'; sessionId: string; message: ChatMessage }
  | { type: 'text-delta'; sessionId: string; messageId: string; text: string }
  | { type: 'tool-state'; sessionId: string; toolUseId: string; state: 'streaming' | 'running' | 'awaiting' | 'done' | 'error' | 'denied'; name?: string; messageId?: string }
  | { type: 'tool-output'; sessionId: string; toolUseId: string; chunk: string }
  | { type: 'tasks'; sessionId: string; tasks: TaskItem[] }
  | { type: 'plan'; sessionId: string; plan: PlanDoc }
  | { type: 'approval-request'; request: ApprovalRequest }
  | { type: 'approval-resolved'; id: string }
  | { type: 'session'; meta: SessionMeta }
  | { type: 'run-end'; sessionId: string; runId: string; status: 'done' | 'cancelled' | 'error' | 'plan-ready' | 'step-limit'; error?: string }
  | { type: 'files-changed'; workspaceId: string }

// ---------- Workspaces ----------
export interface Workspace { id: string; name: string; path: string; trusted: boolean; lastOpened: number; exists?: boolean }
export interface TreeEntry { name: string; path: string; dir: boolean; size?: number }
export interface WorkspaceTypeScriptConfig {
  configFile: string | null
  baseUrl: string
  pathsBaseUrl: string
  paths: Record<string, string[]>
  compilerOptions: Record<string, unknown>
  projects: {
    configFile: string
    directory: string
    baseUrl: string
    pathsBaseUrl: string
    paths: Record<string, string[]>
    compilerOptions: Record<string, unknown>
  }[]
  error: string
}
export interface SavedTask { id: string; title: string; prompt: string; mode: AgentMode; createdAt: number }

// ---------- Checkpoints / ChangeLens ----------
export interface CheckpointFile { existed: boolean; op: 'create' | 'modify' | 'delete' | 'rename'; status: 'pending' | 'accepted' | 'rejected'; reasons: string[]; afterHash?: string; renamedFrom?: string }
export interface CheckpointMeta { id: string; workspaceId: string; sessionId: string; runId: string; role: AgentRole; createdAt: number; label: string; fileCount: number; pending: number }
export interface FileChange {
  path: string
  op: 'create' | 'modify' | 'delete' | 'rename'
  before: string
  after: string
  additions: number
  deletions: number
  reasons: string[]
  affectedBy: string[] // files that import this file
  checkpointIds: string[]
  binary?: boolean
  truncated?: boolean
  conflict?: boolean // on-disk content differs from the agent's last write
}
export interface ChangeExplanation {
  summary: string
  files: { path: string; what: string; why: string; risks: string[]; annotations: { line: number; note: string }[] }[]
  affectedComponents: string[]
  regressions: string[]
  dependencies: string[]
  generatedBy: string
}

// ---------- Git ----------
export interface GitFile { path: string; index: string; worktree: string; renamedFrom?: string }
export interface GitStatus {
  isRepo: boolean
  branch?: string
  upstream?: string
  ahead?: number
  behind?: number
  files: GitFile[]
  error?: string
}
export interface GitBranch { name: string; current: boolean }

// ---------- Context map ----------
export interface MapNode { id: string; ext: string; lang: string; size: number; lines: number; layer: 'frontend' | 'backend' | 'shared' | 'config' | 'test' | 'docs' | 'other'; dir: string; exports: string[]; functions: { name: string; line: number }[]; imports: { spec: string; kind: 'local' | 'package' | 'builtin' | 'unresolved'; to?: string; line?: number }[]; importedBy: string[] }
export interface MapEdge { from: string; to: string; kind: 'import' | 'http' | 'ipc'; label?: string }
export interface ContextMapData { nodes: MapNode[]; edges: MapEdge[]; packages: { name: string; count: number }[]; stats: { files: number; sourceFiles: number; lines: number; languages: Record<string, number> }; frameworks: string[]; scannedAt: number; truncated: boolean }

// ---------- Health ----------
export type Severity = 'critical' | 'high' | 'medium' | 'low' | 'info'
export interface HealthFinding { id: string; category: 'imports' | 'dependencies' | 'build' | 'types' | 'security' | 'duplication' | 'performance'; severity: Severity; title: string; detail: string; file?: string; line?: number; locations?: { file: string; line: number }[]; fix?: string; heuristic?: boolean }
export interface HealthReport { workspaceId: string; ranAt: number; findings: HealthFinding[]; checksRun: { name: string; command?: string; status: 'ok' | 'failed' | 'skipped'; note?: string; ms?: number }[]; score: number }

// ---------- Replay ----------
export type ReplayCategory = 'command' | 'inspected' | 'modified' | 'decision' | 'error' | 'test' | 'message' | 'run' | 'checkpoint'
export interface ReplayEvent { t: number; runId: string; category: ReplayCategory; title: string; detail?: string; status?: 'ok' | 'error' | 'denied'; path?: string; checkpointId?: string; durationMs?: number; role?: AgentRole }

// ---------- Flow ----------
export type FlowStatus = 'planning' | 'awaiting-approval' | 'running' | 'paused' | 'done' | 'failed' | 'cancelled' | 'interrupted'
export interface FlowTask { id: string; title: string; description: string; dependsOn: string[]; verify?: string; checkpoint?: boolean; status: 'pending' | 'running' | 'verifying' | 'done' | 'failed' | 'skipped'; attempts: number; summary?: string; startedAt?: number; endedAt?: number }
export interface Flow { id: string; workspaceId: string; sessionId: string; goal: string; status: FlowStatus; tasks: FlowTask[]; log: { t: number; text: string }[]; createdAt: number; updatedAt: number; currentTaskId?: string; error?: string }

// ---------- Processes ----------
export interface ProcessInfo { id: string; workspaceId: string; command: string; cwd: string; startedAt: number; endedAt?: number; exitCode?: number | null; running: boolean; background: boolean; sessionId?: string; origin: 'agent' | 'user' | 'verify' }

// ---------- Memory ----------
export interface MemoryDoc { path: string; text: string; exists: boolean; instructionsPath: string; instructions: string; instructionsExists: boolean; trusted: boolean; envNames: { file: string; names: string[] }[] }

export interface AgentActivity { sessionId: string; role: AgentRole; title: string; startedAt: number; currentTool?: string; workspaceId: string }
export interface AppInfo { version: string; platform: string; dataDir: string; electron: string; node: string }
