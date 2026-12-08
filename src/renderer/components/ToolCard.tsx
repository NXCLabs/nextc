import React, { useState } from 'react'
import { Check, ChevronRight, ClipboardList, FilePen, FilePlus, FolderOpen, ListChecks, Brain, MessageSquare, CircleHelp, Search, Terminal, Trash2, FileText, ArrowRightLeft, Ban, X, Workflow, Clock, Wrench } from 'lucide-react'
import type { Part } from '@shared/types'
import { PatchView } from './DiffView'
import { Spinner } from './ui'
import { dur } from '../lib/format'
import { useStore, type ToolStateEntry } from '../store'

type Use = Extract<Part, { type: 'tool_use' }>
type Res = Extract<Part, { type: 'tool_result' }>
const ICONS: Record<string, React.ReactNode> = {
  read_file: <FileText size={14} />, list_dir: <FolderOpen size={14} />, glob: <Search size={14} />, grep: <Search size={14} />,
  write_file: <FilePlus size={14} />, edit_file: <FilePen size={14} />, move_path: <ArrowRightLeft size={14} />, delete_path: <Trash2 size={14} />,
  run_command: <Terminal size={14} />, process_output: <Terminal size={14} />, process_stop: <Terminal size={14} />, update_tasks: <ListChecks size={14} />,
  memory_read: <Brain size={14} />, memory_append: <Brain size={14} />, post_note: <MessageSquare size={14} />, ask_user: <CircleHelp size={14} />, submit_plan: <ClipboardList size={14} />, define_flow_tasks: <Workflow size={14} />
}
const short = (s: string, n = 70) => (s.length > n ? s.slice(0, n - 1) + '…' : s)

function describe(u: Use, r?: Res): { title: string; meta?: string } {
  const i = u.input || {}
  const ui = r?.ui
  switch (u.name) {
    case 'read_file': return { title: `Read ${i.path ?? ''}`, meta: ui?.kind === 'read' ? `lines ${ui.from}–${ui.from + ui.lines - 1}` : undefined }
    case 'list_dir': return { title: `List ${i.path || '.'}`, meta: ui?.kind === 'list' ? `${ui.entries} entries` : undefined }
    case 'glob': return { title: `Find ${i.pattern ?? ''}`, meta: ui?.kind === 'search' ? `${ui.matches} files` : undefined }
    case 'grep': return { title: `Search ${short(String(i.pattern ?? ''), 50)}`, meta: ui?.kind === 'search' ? `${ui.matches} matches` : undefined }
    case 'write_file': return { title: `${ui?.kind === 'edit' && ui.op === 'modify' ? 'Overwrite' : 'Create'} ${i.path ?? ''}`, meta: ui?.kind === 'edit' ? `+${ui.additions} −${ui.deletions}` : undefined }
    case 'edit_file': return { title: `Edit ${i.path ?? ''}`, meta: ui?.kind === 'edit' ? `+${ui.additions} −${ui.deletions}` : undefined }
    case 'move_path': return { title: `Move ${i.from ?? ''} → ${i.to ?? ''}` }
    case 'delete_path': return { title: `Delete ${i.path ?? ''}` }
    case 'run_command': return { title: short(String(i.command ?? ''), 90), meta: ui?.kind === 'command' ? (ui.cancelled ? 'cancelled' : ui.timedOut ? 'timed out' : ui.exitCode === null ? 'running' : `exit ${ui.exitCode} · ${dur(ui.durationMs)}`) : undefined }
    case 'process_output': return { title: i.id ? `Read output of ${i.id}` : 'List processes' }
    case 'process_stop': return { title: `Stop process ${i.id ?? ''}` }
    case 'update_tasks': return { title: 'Updated checklist', meta: Array.isArray(i.tasks) ? `${i.tasks.filter((t: any) => t.status === 'done').length}/${i.tasks.length}` : undefined }
    case 'memory_read': return { title: 'Read project memory' }
    case 'memory_append': return { title: 'Saved to project memory', meta: short(String(i.note ?? ''), 60) }
    case 'post_note': return { title: i.note ? 'Posted team note' : 'Read team board', meta: i.note ? short(String(i.note), 60) : undefined }
    case 'ask_user': return { title: 'Asked a question', meta: short(String(i.question ?? ''), 60) }
    case 'submit_plan': return { title: 'Submitted a plan' }
    case 'define_flow_tasks': return { title: 'Defined task plan', meta: Array.isArray(i.tasks) ? `${i.tasks.length} tasks` : undefined }
    default: return { title: u.name }
  }
}

export function stateOf(u: Use, r: Res | undefined, live?: ToolStateEntry): 'streaming' | 'running' | 'awaiting' | 'done' | 'error' | 'denied' {
  if (r) return r.isError ? (/^(The user declined|The user did not answer)/.test(r.content) ? 'denied' : 'error') : 'done'
  return live?.state === 'done' || live?.state === 'error' || live?.state === 'denied' ? 'running' : live?.state || 'running'
}

export function StatusIcon({ state }: { state: string }) {
  if (state === 'done') return <Check size={14} className="st-ok" />
  if (state === 'error') return <X size={14} className="st-err" />
  if (state === 'denied') return <Ban size={14} className="st-muted" />
  if (state === 'awaiting') return <Clock size={14} className="st-warn" />
  return <Spinner size={13} />
}

export function ToolCard({ use, result }: { use: Use; result?: Res }) {
  const live = useStore(s => s.toolState[use.id])
  const liveOut = useStore(s => s.toolOutput[use.id])
  const state = stateOf(use, result, live)
  const isEdit = ['write_file', 'edit_file', 'move_path', 'delete_path'].includes(use.name)
  const isCmd = use.name === 'run_command'
  const [open, setOpen] = useState(isEdit || (isCmd && state !== 'done'))
  const d = describe(use, result)
  const reason = use.input?.reason ? String(use.input.reason) : ''
  const out = isCmd ? (state === 'running' || state === 'awaiting' ? liveOut || '' : result ? result.content.replace(/^\$ .*\n/, '') : '') : result?.content || ''
  const expandable = isEdit || isCmd || !!out || use.name === 'submit_plan'
  return (
    <div className={`tool tool-${state}`}>
      <button className="tool-head" onClick={() => expandable && setOpen(!open)} aria-expanded={open}>
        <span className="tool-icon">{ICONS[use.name] || <Wrench size={14} />}</span>
        <span className="tool-title">{isCmd && <span className="prompt">$ </span>}{d.title}</span>
        {d.meta && <span className="tool-meta">{d.meta}</span>}
        {state === 'awaiting' && <span className="tool-meta warn">needs approval</span>}
        {state === 'streaming' && <span className="tool-meta">preparing…</span>}
        <StatusIcon state={state} />
        {expandable && <ChevronRight size={14} className={`chev ${open ? 'open' : ''}`} />}
      </button>
      {reason && <div className="tool-reason">{reason}</div>}
      {open && (
        <div className="tool-body">
          {isEdit && result?.ui?.kind === 'edit' && result.ui.op !== 'rename' && result.ui.op !== 'delete' && <PatchView patch={result.ui.patch} path={result.ui.path} max={80} />}
          {isEdit && result?.ui?.kind === 'edit' && (result.ui.op === 'rename' || result.ui.op === 'delete') && <div className="tool-out">{result.content}</div>}
          {isEdit && result?.isError && <div className="tool-err">{result.content}</div>}
          {isEdit && !result && <div className="tool-out muted">Waiting…</div>}
          {isCmd && <pre className="term">{out ? out.slice(-12000) : state === 'running' ? 'Running…' : '(no output)'}</pre>}
          {!isEdit && !isCmd && use.name !== 'submit_plan' && out && <pre className={`tool-out ${result?.isError ? 'err' : ''}`}>{out.length > 5000 ? out.slice(0, 5000) + '\n…' : out}</pre>}
          {use.name === 'submit_plan' && <div className="tool-out muted">The plan is shown below.</div>}
        </div>
      )}
    </div>
  )
}
