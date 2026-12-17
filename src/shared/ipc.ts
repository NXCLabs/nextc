import type * as T from './types'

export interface SendOptions {
  sessionId: string
  text: string
  mode: AgentModeAlias
  model?: T.ModelSelection | null
  attachments?: T.Attachment[]
  mentions?: string[]
}
type AgentModeAlias = T.AgentMode

export interface NextCApi {
  // app
  getInfo(): Promise<T.AppInfo>
  // workspaces
  listWorkspaces(): Promise<T.Workspace[]>
  openWorkspaceDialog(): Promise<T.Workspace | null>
  createWorkspace(name: string): Promise<T.Workspace | null>
  addWorkspace(path: string): Promise<T.Workspace>
  removeWorkspace(id: string): Promise<void>
  setWorkspaceTrust(id: string, trusted: boolean): Promise<T.Workspace>
  // files
  listDir(workspaceId: string, rel: string): Promise<T.TreeEntry[]>
  readFileForView(workspaceId: string, rel: string): Promise<{ text: string; binary: boolean; protected: boolean; size: number; truncated: boolean }>
  getWorkspaceEditorFiles(workspaceId: string): Promise<{
    files: { path: string; text: string }[]
    limited: boolean
    declarations: { path: string; text: string }[]
    packageJsons: { path: string; text: string }[]
    declarationsLimited: boolean
    config: T.WorkspaceTypeScriptConfig
  }>
  writeFileForView(workspaceId: string, rel: string, text: string): Promise<void>
  searchFiles(workspaceId: string, query: string): Promise<string[]>
  grepFiles(workspaceId: string, query: string): Promise<{ path: string; line: number; text: string }[]>
  revealInOs(workspaceId: string, rel: string): Promise<void>
  // settings
  getSettings(): Promise<T.PublicSettings>
  updateSettings(patch: Partial<T.PublicSettings>): Promise<T.PublicSettings>
  testMcpServer(config: T.McpServerConfig): Promise<T.McpTestResult>
  providerMeta(): Promise<Record<T.ProviderId, T.ProviderMeta>>
  // authentication (credentials never leave the main process; only status is exposed)
  authStatus(): Promise<Record<T.ProviderId, T.AuthStatus>>
  connectProvider(provider: T.ProviderId): Promise<T.ConnectState>
  submitAuthCode(provider: T.ProviderId, code: string): Promise<void>
  cancelConnect(provider: T.ProviderId): Promise<void>
  saveApiKey(provider: T.ProviderId, key: string): Promise<Record<T.ProviderId, T.AuthStatus>>
  disconnectProvider(provider: T.ProviderId): Promise<Record<T.ProviderId, T.AuthStatus>>
  testProvider(provider: T.ProviderId): Promise<T.TestResult>
  // model catalogue
  listCatalog(refresh?: boolean | T.ProviderId[]): Promise<T.Catalog>
  ollamaStatus(): Promise<T.OllamaStatus>
  // sessions
  listSessions(workspaceId: string): Promise<T.SessionMeta[]>
  getSession(workspaceId: string, id: string): Promise<T.Session | null>
  createSession(workspaceId: string, mode: T.AgentMode): Promise<T.Session>
  deleteSession(workspaceId: string, id: string): Promise<void>
  renameSession(workspaceId: string, id: string, title: string): Promise<void>
  // agent
  send(opts: SendOptions): Promise<void>
  cancel(sessionId: string): Promise<void>
  regenerate(sessionId: string): Promise<void>
  editMessage(sessionId: string, messageId: string, text: string): Promise<void>
  resolveApproval(res: T.ApprovalResponse): Promise<void>
  pendingApprovals(): Promise<T.ApprovalRequest[]>
  resolvePlan(sessionId: string, approve: boolean): Promise<void>
  contextEstimate(sessionId: string): Promise<{ tokens: number; window: number }>
  // agents (multi-agent workspace)
  runAgentTask(workspaceId: string, role: T.AgentRole, prompt: string): Promise<T.SessionMeta>
  agentActivity(): Promise<T.AgentActivity[]>
  fileLeases(workspaceId: string): Promise<{ path: string; owner: string; role: T.AgentRole }[]>
  // checkpoints / ChangeLens
  listCheckpoints(workspaceId: string): Promise<T.CheckpointMeta[]>
  getChanges(workspaceId: string, checkpointId?: string): Promise<T.FileChange[]>
  acceptChange(workspaceId: string, path: string, checkpointId?: string): Promise<void>
  rejectChange(workspaceId: string, path: string, checkpointId?: string): Promise<void>
  acceptAll(workspaceId: string): Promise<void>
  rejectAll(workspaceId: string): Promise<void>
  restoreCheckpoint(workspaceId: string, checkpointId: string, force: boolean): Promise<{ restored: string[]; conflicts: string[] }>
  explainChanges(workspaceId: string, checkpointId?: string): Promise<T.ChangeExplanation>
  // git
  gitStatus(workspaceId: string): Promise<T.GitStatus>
  gitDiff(workspaceId: string, path: string, staged: boolean): Promise<string>
  gitStage(workspaceId: string, paths: string[], stage: boolean): Promise<void>
  gitCommit(workspaceId: string, message: string): Promise<{ ok: boolean; output: string }>
  gitBranches(workspaceId: string): Promise<T.GitBranch[]>
  gitCheckout(workspaceId: string, branch: string, create: boolean): Promise<{ ok: boolean; output: string }>
  // memory
  getMemory(workspaceId: string): Promise<T.MemoryDoc>
  saveMemory(workspaceId: string, text: string): Promise<void>
  saveInstructions(workspaceId: string, text: string): Promise<void>
  refreshMemory(workspaceId: string): Promise<T.MemoryDoc>
  // project intelligence
  getContextMap(workspaceId: string, refresh: boolean): Promise<T.ContextMapData>
  runHealth(workspaceId: string, runChecks: boolean): Promise<T.HealthReport>
  // replay
  replayRuns(workspaceId: string): Promise<{ sessionId: string; title: string; runId: string; startedAt: number; prompt: string; role: T.AgentRole }[]>
  getReplay(workspaceId: string, sessionId: string): Promise<T.ReplayEvent[]>
  // flow
  startFlow(workspaceId: string, goal: string, model?: T.ModelSelection | null): Promise<T.Flow>
  listFlows(workspaceId: string): Promise<T.Flow[]>
  flowControl(flowId: string, action: 'pause' | 'resume' | 'cancel' | 'approve' | 'reject'): Promise<void>
  // processes / terminal
  listProcesses(workspaceId: string): Promise<T.ProcessInfo[]>
  processOutput(id: string): Promise<string>
  stopProcess(id: string): Promise<void>
  runUserCommand(workspaceId: string, command: string, sessionId?: string): Promise<T.ProcessInfo>
  // saved tasks
  listSavedTasks(workspaceId: string): Promise<T.SavedTask[]>
  saveTask(workspaceId: string, task: Omit<T.SavedTask, 'id' | 'createdAt'>): Promise<T.SavedTask>
  deleteSavedTask(workspaceId: string, id: string): Promise<void>
}

export interface NextCBridge extends NextCApi {
  on(channel: 'agent:event', cb: (e: T.AgentEvent) => void): () => void
  on(channel: 'flow:update', cb: (f: T.Flow) => void): () => void
  on(channel: 'process:update', cb: (p: T.ProcessInfo) => void): () => void
  on(channel: 'process:output', cb: (e: { id: string; chunk: string }) => void): () => void
  on(channel: 'agents:update', cb: (a: T.AgentActivity[]) => void): () => void
  on(channel: 'auth:update', cb: (c: T.ConnectState) => void): () => void
  on(channel: 'menu:action', cb: (a: string) => void): () => void
  platform: string
}

export const EVENT_CHANNELS = ['agent:event', 'flow:update', 'process:update', 'process:output', 'agents:update', 'auth:update', 'menu:action'] as const
