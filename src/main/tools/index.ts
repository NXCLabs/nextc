import type { AgentMode, AgentRole } from '../../shared/types'
import { fsTools } from './fs'
import { metaTools } from './meta'
import { shellTools } from './shell'
import type { ToolSpec } from './registry'

export const ALL_TOOLS: ToolSpec[] = [...fsTools, ...shellTools, ...metaTools]
const READ = ['read_file', 'list_dir', 'glob', 'grep', 'memory_read', 'ask_user', 'post_note', 'update_tasks', 'process_output', 'run_command']

export function selectTools(mode: AgentMode, role: AgentRole, extra: ToolSpec[] = []): ToolSpec[] {
  let names: string[]
  if (role === 'architect') names = [...READ, 'submit_plan', 'memory_append']
  else if (role === 'reviewer') names = READ
  else if (mode === 'ask') names = READ
  else if (mode === 'plan') names = [...READ, 'submit_plan']
  else names = ALL_TOOLS.map(t => t.name).filter(n => n !== 'submit_plan')
  return [...ALL_TOOLS.filter(t => names.includes(t.name)), ...extra]
}
export const restrictsCommands = (mode: AgentMode, role: AgentRole) => mode === 'ask' || mode === 'plan' || role === 'architect' || role === 'reviewer'
