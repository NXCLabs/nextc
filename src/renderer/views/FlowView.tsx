import React, { useEffect, useState } from 'react'
import { Check, CircleDashed, Pause, Play, ShieldCheck, Workflow, X, Ban, MessageSquare, AlertTriangle } from 'lucide-react'
import type { Flow, FlowTask } from '@shared/types'
import { api } from '../api'
import { useStore, useWorkspace } from '../store'
import { Badge, Btn, Empty, Spinner, ViewHeader } from '../components/ui'
import { ago, clock } from '../lib/format'

const TONE: Record<string, 'neutral' | 'green' | 'amber' | 'red' | 'accent'> = { planning: 'accent', 'awaiting-approval': 'amber', running: 'accent', paused: 'amber', done: 'green', failed: 'red', cancelled: 'neutral', interrupted: 'amber' }
const taskIcon = (t: FlowTask) => t.status === 'done' ? <Check size={14} className="st-ok" /> : t.status === 'failed' ? <X size={14} className="st-err" /> : t.status === 'running' || t.status === 'verifying' ? <Spinner size={13} /> : t.status === 'skipped' ? <Ban size={14} className="st-muted" /> : <CircleDashed size={14} className="st-muted" />

function FlowDetail({ f }: { f: Flow }) {
  const { openSession, wsId } = useStore(); const done = f.tasks.filter(t => t.status === 'done').length
  const ctl = (a: Parameters<typeof api.flowControl>[1]) => void api.flowControl(f.id, a).catch(e => useStore.getState().toast(e.message, 'error'))
  const active = ['running', 'planning'].includes(f.status)
  return (
    <div className="flow-detail">
      <div className="flow-top">
        <div><div className="flow-goal">{f.goal}</div><div className="muted small">Started {ago(f.createdAt)}{f.error ? '' : ''}</div></div>
        <Badge tone={TONE[f.status]}>{f.status.replace('-', ' ')}</Badge>
      </div>
      {f.tasks.length > 0 && <div className="progress big"><div style={{ width: `${(done / f.tasks.length) * 100}%` }} /></div>}
      <div className="flow-controls">
        {f.status === 'awaiting-approval' && <><Btn variant="primary" icon={<Play size={14} />} onClick={() => ctl('approve')}>Approve plan & start</Btn><Btn variant="ghost" onClick={() => ctl('reject')}>Reject</Btn></>}
        {active && f.status === 'running' && <Btn icon={<Pause size={14} />} onClick={() => ctl('pause')}>Pause</Btn>}
        {(f.status === 'paused' || f.status === 'interrupted') && <Btn variant="primary" icon={<Play size={14} />} onClick={() => ctl('resume')}>{f.status === 'interrupted' ? 'Resume' : 'Resume / retry'}</Btn>}
        {['running', 'planning', 'paused', 'interrupted', 'awaiting-approval'].includes(f.status) && f.status !== 'awaiting-approval' && <Btn variant="danger" onClick={() => ctl('cancel')}>Cancel</Btn>}
        <Btn variant="ghost" icon={<MessageSquare size={14} />} onClick={() => wsId && void openSession(f.sessionId)}>Open conversation</Btn>
      </div>
      {f.error && <div className="banner warn"><AlertTriangle size={14} /><span>{f.error}</span></div>}
      {f.status === 'awaiting-approval' && <div className="banner"><ShieldCheck size={14} /><span>Review the plan below. Verification commands still need your approval when they run, and tasks marked as checkpoints will pause for you.</span></div>}
      <div className="flow-tasks">
        {f.tasks.length === 0 && <div className="muted pad">{f.status === 'planning' ? <><Spinner size={13} /> The planner is reading the project and breaking the goal into tasks…</> : 'No tasks.'}</div>}
        {f.tasks.map((t, i) => (
          <div key={t.id} className={`ftask ftask-${t.status}`}>
            <div className="ftask-n">{taskIcon(t)}</div>
            <div className="ftask-body">
              <div className="ftask-title"><span className="muted">{i + 1}.</span> {t.title}{t.checkpoint && <Badge tone="amber">approval checkpoint</Badge>}{t.attempts > 1 && <span className="muted small">attempt {t.attempts}</span>}</div>
              <div className="ftask-desc">{t.description}</div>
              <div className="ftask-meta">{t.dependsOn.length > 0 && <span>after {t.dependsOn.join(', ')}</span>}{t.verify && <code>{t.verify}</code>}</div>
              {t.summary && <div className="ftask-summary">{t.summary}</div>}
            </div>
          </div>
        ))}
      </div>
      {f.log.length > 0 && <><div className="right-subtitle">Log</div><div className="flow-log">{[...f.log].reverse().slice(0, 40).map((l, i) => <div key={i}><span className="muted">{clock(l.t)}</span> {l.text}</div>)}</div></>}
    </div>
  )
}

export function FlowView() {
  const ws = useWorkspace()!; const { flows, model, toast, refreshSessions } = useStore(); const [goal, setGoal] = useState(''); const [busy, setBusy] = useState(false); const [sel, setSel] = useState<string | null>(null)
  const cur = flows.find(f => f.id === sel) || flows[0]
  useEffect(() => { if (!sel && flows[0]) setSel(flows[0].id) }, [flows.length])
  const start = async () => {
    if (!goal.trim()) return; if (!model) { toast('Select a model first (composer or Settings).', 'error'); return }
    setBusy(true)
    try { const f = api.startFlow(ws.id, goal.trim(), model); setGoal(''); void f.then(x => { setSel(x.id); void refreshSessions() }).catch(e => toast(e.message, 'error')); setTimeout(() => api.listFlows(ws.id).then(l => { useStore.setState({ flows: l }); if (l[0]) setSel(l[0].id) }), 600); void refreshSessions() } catch (e: any) { toast(e.message, 'error') } finally { setBusy(false) }
  }
  return (
    <div className="view">
      <ViewHeader title="Flow" sub="Describe a goal. NextC breaks it into dependency-ordered tasks, runs them, verifies each one, and stops for you when it needs a human." />
      <div className="flow-layout">
        <div className="flow-side">
          <div className="flow-new"><textarea placeholder="What should be achieved? e.g. “Add a /health endpoint with tests and document it in the README”" rows={4} value={goal} onChange={e => setGoal(e.target.value)} /><Btn variant="primary" icon={<Workflow size={14} />} disabled={!goal.trim() || busy} onClick={start}>Plan & start flow</Btn></div>
          <div className="list-title">Flows</div>
          {flows.length === 0 && <div className="side-empty">No flows yet</div>}
          {flows.map(f => <button key={f.id} className={`flow-item ${cur?.id === f.id ? 'sel' : ''}`} onClick={() => setSel(f.id)}><span className="flow-item-goal">{f.goal}</span><span className="flow-item-meta"><Badge tone={TONE[f.status]}>{f.status.replace('-', ' ')}</Badge><span className="muted small">{f.tasks.filter(t => t.status === 'done').length}/{f.tasks.length || '…'} · {ago(f.createdAt)}</span></span></button>)}
        </div>
        <div className="flow-main">{cur ? <FlowDetail f={cur} /> : <Empty icon={<Workflow size={22} />} title="No flow selected">Start one on the left. Flow Mode needs a model that supports tool calling.</Empty>}</div>
      </div>
    </div>
  )
}
