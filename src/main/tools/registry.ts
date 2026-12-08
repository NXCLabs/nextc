import type { AgentMode, AgentRole, ApprovalRequest, PublicSettings, TaskItem, ToolUi, Workspace } from '../../shared/types'
import type { CpData } from '../agent/checkpoints'

export interface ToolContext {
  workspace: Workspace
  root: string
  sessionId: string
  runId: string
  role: AgentRole
  mode: AgentMode
  signal: AbortSignal
  toolUseId: string
  settings: PublicSettings
  checkpoint: CpData
  secrets: string[]
  restrictToSafeCommands: boolean
  setState: (s: 'running' | 'awaiting') => void
  emitOutput: (chunk: string) => void
  setTasks: (t: TaskItem[]) => void
  getTasks: () => TaskItem[]
  log: (ev: { category: 'inspected' | 'modified' | 'decision' | 'error' | 'command' | 'test'; title: string; detail?: string; path?: string; status?: 'ok' | 'error' | 'denied'; checkpointId?: string }) => void
  ask: (req: Omit<ApprovalRequest, 'id' | 'sessionId' | 'role' | 'toolUseId'>) => Promise<{ decision: string; text?: string }>
  onPlan: (markdown: string) => void
}
export interface ToolOutput { content: string; isError?: boolean; ui?: ToolUi; terminal?: boolean }
export interface ToolSpec {
  name: string
  description: string
  schema: Record<string, any>
  kind: 'read' | 'write' | 'exec' | 'meta'
  run(ctx: ToolContext, input: Record<string, any>): Promise<ToolOutput>
}
export const err = (content: string): ToolOutput => ({ content, isError: true })
export const str = (v: unknown, name: string): string => { if (typeof v !== 'string') throw new Error(`"${name}" must be a string`); return v }
