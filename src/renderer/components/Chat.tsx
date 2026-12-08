import React, { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { AlertCircle, Check, ChevronRight, Circle, CircleDot, ClipboardList, Copy, Pencil, RefreshCw, Workflow, X, FileText, Paperclip, Play, Sparkles } from 'lucide-react'
import type { ChatMessage, Part, Session, TaskItem } from '@shared/types'
import { api } from '../api'
import { useSession, useStore, useWorkspace } from '../store'
import { Markdown, CopyBtn } from './Markdown'
import { ToolCard } from './ToolCard'
import { Btn, LogoMark, Spinner } from './ui'
import { ProjectChip } from './ProjectMenu'
import { parseContextParts } from '../lib/format'

type Use = Extract<Part, { type: 'tool_use' }>
type Res = Extract<Part, { type: 'tool_result' }>

function UserMessage({ m, sessionId, canEdit }: { m: ChatMessage; sessionId: string; canEdit: boolean }) {
  const [editing, setEditing] = useState(false)
  const first = m.parts[0]?.type === 'text' ? (m.parts[0] as any).text as string : ''
  const [draft, setDraft] = useState(first)
  const chips = m.parts.slice(1).map(p => (p.type === 'text' ? parseContextParts(p.text) : p.type === 'image' ? { kind: 'image' as const, name: p.name || 'image' } : null)).filter(Boolean) as { kind: string; name: string }[]
  const images = m.parts.filter((p): p is Extract<Part, { type: 'image' }> => p.type === 'image')
  const open = useStore(s => s.openFile)
  if (m.kind === 'flow-task') return <div className="flow-task"><Workflow size={13} /><span>{m.label}</span><span className="flow-task-text">{first.split('\n')[0].replace(/^Task \d+ of \d+: /, '')}</span></div>
  return (
    <div className="msg msg-user">
      {editing ? (
        <div className="msg-edit">
          <textarea value={draft} onChange={e => setDraft(e.target.value)} rows={Math.min(10, draft.split('\n').length + 1)} autoFocus />
          <div className="msg-edit-actions"><Btn size="sm" variant="primary" disabled={!draft.trim()} onClick={() => { setEditing(false); void api.editMessage(sessionId, m.id, draft.trim()) }}>Save & rerun</Btn><Btn size="sm" variant="ghost" onClick={() => { setEditing(false); setDraft(first) }}>Cancel</Btn></div>
          <div className="msg-edit-hint">Everything after this message is removed. Files already changed on disk stay changed; review them in Changes.</div>
        </div>
      ) : <div className="msg-text">{first}</div>}
      {!editing && (chips.length > 0) && <div className="chips">{chips.map((c, i) => <button key={i} className="chip" onClick={() => c.kind === 'file' && open(c.name)}>{c.kind === 'file' ? <FileText size={12} /> : <Paperclip size={12} />}{c.name}</button>)}</div>}
      {!editing && images.length > 0 && <div className="msg-images">{images.map((im, i) => <img key={i} src={`data:${im.mediaType};base64,${im.data}`} alt={im.name || 'attachment'} />)}</div>}
      {!editing && <div className="msg-actions"><CopyBtn text={first} />{canEdit && <button className="copy-btn" title="Edit and rerun" onClick={() => setEditing(true)}><Pencil size={13} /></button>}</div>}
    </div>
  )
}

function Narration({ text, count, open, setOpen, running }: { text: string; count: number; open: boolean; setOpen: (b: boolean) => void; running: boolean }) {
  return (
    <button className="narration" onClick={() => setOpen(!open)} aria-expanded={open}>
      <ChevronRight size={13} className={`chev ${open ? 'open' : ''}`} />
      <span className="narration-text">{text || 'Working'}</span>
      <span className="narration-count">{count} step{count === 1 ? '' : 's'}</span>
      {running && <Spinner size={12} />}
    </button>
  )
}

const AssistantMessage = memo(function AssistantMessage({ m, results, showHeader, defaultOpen, isLast, running, sessionId }: { m: ChatMessage; results: Map<string, Res>; showHeader: boolean; defaultOpen: boolean; isLast: boolean; running: boolean; sessionId: string }) {
  const uses = m.parts.filter((p): p is Use => p.type === 'tool_use')
  const text = m.parts.filter(p => p.type === 'text').map(p => (p as any).text as string).join('\n\n').trim()
  const [open, setOpen] = useState(defaultOpen)
  const toolState = useStore(s => s.toolState)
  const pending = useMemo(() => Object.entries(toolState).filter(([, v]) => v.messageId === m.id && v.state === 'streaming'), [toolState, m.id])
  const settings = useStore(s => s.settings); const setView = useStore(s => s.setView)
  const noKey = m.error && /API key|base URL|No model/.test(m.error)
  const anyRunning = uses.some(u => !results.has(u.id))
  useEffect(() => { if (defaultOpen) setOpen(true) }, [defaultOpen])
  return (
    <div className="msg msg-assistant">
      {showHeader && <div className="msg-label"><LogoMark size={15} className="avatar-logo" />{m.agent && m.agent !== 'default' ? m.agent[0].toUpperCase() + m.agent.slice(1) : 'NextC'}{m.model && <span className="msg-model">{m.model}</span>}</div>}
      {uses.length > 0 ? (
        <>
          <Narration text={text.split('\n')[0].slice(0, 160)} count={uses.length} open={open} setOpen={setOpen} running={running && anyRunning} />
          {open && <div className="steps">{uses.map(u => <ToolCard key={u.id} use={u} result={results.get(u.id)} />)}</div>}
        </>
      ) : text ? <Markdown text={text} /> : (running && isLast && !m.error ? <div className="thinking"><span /><span /><span /></div> : null)}
      {uses.length === 0 && pending.map(([id, v]) => <div key={id} className="tool tool-running"><div className="tool-head"><span className="tool-title">Preparing {v.name}…</span><Spinner size={13} /></div></div>)}
      {m.error && <div className="msg-error"><AlertCircle size={15} /><div><div>{m.error}</div>{noKey && <button className="link" onClick={() => setView('settings')}>Open settings</button>}</div></div>}
      {!running && text && uses.length === 0 && <div className="msg-actions"><CopyBtn text={text} />{isLast && <button className="copy-btn" title="Regenerate" onClick={() => void api.regenerate(sessionId)}><RefreshCw size={13} /></button>}</div>}
      {settings === null && null}
    </div>
  )
})

function PlanCard({ session }: { session: Session }) {
  const plan = session.plan!
  const running = useStore(s => !!s.running[session.id])
  return (
    <div className={`plan plan-${plan.status}`}>
      <div className="plan-head"><ClipboardList size={15} /><span>Implementation plan</span><span className="plan-status">{plan.status === 'proposed' ? 'Awaiting your decision' : plan.status === 'approved' ? 'Approved' : 'Dismissed'}</span></div>
      <Markdown text={plan.markdown} />
      {plan.status === 'proposed' && <div className="plan-actions"><Btn variant="primary" icon={<Play size={13} />} disabled={running} onClick={() => void api.resolvePlan(session.id, true)}>Approve & execute</Btn><Btn variant="ghost" onClick={() => void api.resolvePlan(session.id, false)}>Dismiss</Btn><span className="muted small">Executing switches this thread to Agent mode.</span></div>}
    </div>
  )
}

export function TaskList({ tasks }: { tasks: TaskItem[] }) {
  const done = tasks.filter(t => t.status === 'done').length
  return (
    <div className="tasklist">
      <div className="tasklist-head"><span>Progress</span><span>{done}/{tasks.length}</span></div>
      <div className="progress"><div style={{ width: `${(done / Math.max(1, tasks.length)) * 100}%` }} /></div>
      <ul>{tasks.map(t => <li key={t.id} className={`task task-${t.status}`}>{t.status === 'done' ? <Check size={13} /> : t.status === 'in_progress' ? <CircleDot size={13} /> : t.status === 'blocked' ? <X size={13} /> : <Circle size={13} />}<span>{t.title}</span></li>)}</ul>
    </div>
  )
}

const SUGGESTIONS: Record<string, string[]> = {
  ask: ['Explain how this project is structured', 'Where is the main entry point and how does it start?', 'What are the riskiest parts of this codebase?'],
  agent: ['Find and fix any build or type errors', 'Add tests for the most important module', 'Review the project and fix the top issue you find'],
  plan: ['Plan adding authentication to this project', 'Plan a refactor to reduce duplication', 'Plan how to add a CI workflow'],
  flow: ['Set up linting and formatting, then fix what it finds', 'Add a feature end to end, verifying each step']
}

export function MessageList() {
  const session = useSession(); const running = useStore(s => (session ? !!s.running[session.id] : false))
  const mode = useStore(s => s.mode); const insert = useStore(s => s.insertIntoComposer)
  const ref = useRef<HTMLDivElement>(null); const stick = useRef(true)
  const msgs = session?.messages || []
  const results = useMemo(() => { const m = new Map<string, Res>(); for (const x of msgs) if (x.kind === 'tool-results') for (const p of x.parts) if (p.type === 'tool_result') m.set(p.toolUseId, p); return m }, [msgs])
  useLayoutEffect(() => { const el = ref.current; if (el && stick.current) el.scrollTop = el.scrollHeight })
  useEffect(() => { stick.current = true }, [session?.id])
  if (!session) return <div className="messages" />
  const visible = msgs.filter(m => m.kind !== 'tool-results' && (m.parts.length > 0 || m.error || (running && m === msgs[msgs.length - 1])))
  const lastUserIdx = (() => { for (let i = visible.length - 1; i >= 0; i--) if (visible[i].role === 'user' && !visible[i].kind) return i; return -1 })()
  const lastAssistant = visible.length - 1
  return (
    <div className="messages" ref={ref} onScroll={e => { const el = e.currentTarget; stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80 }}>
      <div className="messages-inner">
        {visible.length === 0 && (
          <div className="chat-empty">
            <LogoMark size={46} className="hero-logo" />
            <h2>Let’s build</h2>
            <ProjectChip />
            <p>{mode === 'ask' ? 'Ask mode: NextC reads the code and answers, but changes nothing.' : mode === 'plan' ? 'Plan mode: NextC investigates and proposes a plan you can approve.' : mode === 'flow' ? 'Flow mode: NextC breaks a goal into tasks, runs and verifies them one by one.' : 'Agent mode: NextC works in your project and asks before risky steps.'}</p>
            <div className="suggestions">{(SUGGESTIONS[mode] || []).map(s => <button key={s} onClick={() => insert(s)}>{s}</button>)}</div>
          </div>
        )}
        {visible.map((m, i) => {
          if (m.kind === 'flow-note') return <div key={m.id} className="flow-note">{(m.parts[0] as any)?.text}</div>
          if (m.role === 'user') return <UserMessage key={m.id} m={m} sessionId={session.id} canEdit={!running && !m.kind} />
          const prev = visible[i - 1]
          return <AssistantMessage key={m.id} m={m} results={results} showHeader={!(prev && prev.role === 'assistant' && prev.runId === m.runId && !prev.error)} defaultOpen={i > lastUserIdx} isLast={i === lastAssistant} running={running} sessionId={session.id} />
        })}
        {session.plan && <PlanCard session={session} />}
        {running && visible.length > 0 && visible[visible.length - 1].role === 'user' && <div className="msg msg-assistant"><div className="thinking"><span /><span /><span /></div></div>}
      </div>
    </div>
  )
}
export const _unused = Copy
