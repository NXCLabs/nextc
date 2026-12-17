import React, { useEffect, useState } from 'react'
import { Check, CircleDashed, Pause, Play, ShieldCheck, Workflow, X, Ban, MessageSquare, AlertTriangle } from 'lucide-react'
import type { Flow, FlowTask } from '@shared/types'
import { api } from '../api'
import { useStore, useWorkspace } from '../store'
import { Badge, Btn, Empty, Spinner, ViewHeader } from '../components/ui'
import { ago, clock } from '../lib/format'

const TONE: Record<string, 'neutral' | 'green' | 'amber' | 'red' | 'accent'> = {
  planning: 'accent',
  'awaiting-approval': 'amber',
  running: 'accent',
  paused: 'amber',
  done: 'green',
  failed: 'red',
  cancelled: 'neutral',
  interrupted: 'amber',
}

const taskIcon = (t: FlowTask) =>
  t.status === 'done' ? (
    <Check size={14} strokeWidth={1.5} className="status-icon" />
  ) : t.status === 'failed' ? (
    <X size={14} strokeWidth={1.5} className="status-icon" />
  ) : t.status === 'running' || t.status === 'verifying' ? (
    <Spinner size={14} />
  ) : t.status === 'skipped' ? (
    <Ban size={14} strokeWidth={1.5} className="status-icon" />
  ) : (
    <CircleDashed size={14} strokeWidth={1.5} className="status-icon" />
  )

function FlowDetail({ f }: { f: Flow }) {
  const { openSession, wsId } = useStore()
  const done = f.tasks.filter(t => t.status === 'done').length
  const ctl = (a: Parameters<typeof api.flowControl>[1]) =>
    void api.flowControl(f.id, a).catch(e => useStore.getState().toast(e.message, 'error'))
  const active = ['running', 'planning'].includes(f.status)

  return (
    <div className="automations-detail">
      <div className="automations-top">
        <div>
          <div className="automations-goal">{f.goal}</div>
          <div className="muted small">Started {ago(f.createdAt)}</div>
        </div>
        <Badge tone={TONE[f.status]}>{f.status.replace('-', ' ')}</Badge>
      </div>
      {f.tasks.length > 0 && (
        <div className="progress big">
          <div style={{ width: `${(done / f.tasks.length) * 100}%` }} />
        </div>
      )}
      <div className="automations-controls">
        {f.status === 'awaiting-approval' && (
          <>
            <Btn variant="primary" icon={<Play size={14} />} onClick={() => ctl('approve')}>
              Approve plan & start
            </Btn>
            <Btn variant="ghost" onClick={() => ctl('reject')}>
              Reject
            </Btn>
          </>
        )}
        {active && f.status === 'running' && (
          <Btn icon={<Pause size={14} />} onClick={() => ctl('pause')}>
            Pause
          </Btn>
        )}
        {(f.status === 'paused' || f.status === 'interrupted') && (
          <Btn variant="primary" icon={<Play size={14} />} onClick={() => ctl('resume')}>
            {f.status === 'interrupted' ? 'Resume' : 'Resume / retry'}
          </Btn>
        )}
        {['running', 'planning', 'paused', 'interrupted', 'awaiting-approval'].includes(f.status) &&
          f.status !== 'awaiting-approval' && (
            <Btn variant="danger" onClick={() => ctl('cancel')}>
              Cancel
            </Btn>
          )}
        <Btn
          variant="ghost"
          icon={<MessageSquare size={14} />}
          onClick={() => wsId && void openSession(f.sessionId)}
        >
          Open conversation
        </Btn>
      </div>
      {f.error && (
        <div className="banner warn">
          <AlertTriangle size={14} />
          <span>{f.error}</span>
        </div>
      )}
      {f.status === 'awaiting-approval' && (
        <div className="banner">
          <ShieldCheck size={14} />
          <span>
            Review the plan below. Verification commands still need your approval when they run, and
            tasks marked as checkpoints will pause for you.
          </span>
        </div>
      )}
      <div className="automations-tasks">
        {f.tasks.length === 0 && (
          <div className="muted pad">
            {f.status === 'planning' ? (
              <>
                <Spinner size={13} /> The planner is reading the project and breaking the goal into
                tasks…
              </>
            ) : (
              'No tasks.'
            )}
          </div>
        )}
        {f.tasks.map((t, i) => (
          <div key={t.id} className={`ftask ftask-${t.status}`}>
            <div className="ftask-n">{taskIcon(t)}</div>
            <div className="ftask-body">
              <div className="ftask-title">
                <span className="muted">{i + 1}.</span> {t.title}
                {t.checkpoint && <Badge tone="amber">approval checkpoint</Badge>}
                {t.attempts > 1 && <span className="muted small">attempt {t.attempts}</span>}
              </div>
              <div className="ftask-desc">{t.description}</div>
              <div className="ftask-meta">
                {t.dependsOn.length > 0 && <span>after {t.dependsOn.join(', ')}</span>}
                {t.verify && <code>{t.verify}</code>}
              </div>
              {t.summary && <div className="ftask-summary">{t.summary}</div>}
            </div>
          </div>
        ))}
      </div>
      {f.log.length > 0 && (
        <>
          <div className="right-subtitle">Log</div>
          <div className="automations-log">
            {[...f.log].reverse().slice(0, 40).map((l, i) => (
              <div key={i}>
                <span className="muted">{clock(l.t)}</span> {l.text}
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  )
}

export function FlowView() {
  const ws = useWorkspace()
  const { flows, model, toast, refreshSessions } = useStore()
  const [goal, setGoal] = useState('')
  const [busy, setBusy] = useState(false)
  const [sel, setSel] = useState<string | null>(null)

  const cur = flows.find(f => f.id === sel) || flows[0]
  useEffect(() => {
    if (!sel && flows[0]) setSel(flows[0].id)
  }, [flows.length, sel])

  if (!ws) return null

  const start = async () => {
    if (!goal.trim()) return
    if (!model) {
      toast('Select a model first (composer or Settings).', 'error')
      return
    }
    setBusy(true)
    try {
      const f = api.startFlow(ws.id, goal.trim(), model)
      setGoal('')
      void f
        .then(x => {
          setSel(x.id)
          void refreshSessions()
        })
        .catch(e => toast(e.message, 'error'))
      setTimeout(
        () =>
          api.listFlows(ws.id).then(l => {
            useStore.setState({ flows: l })
            if (l[0]) setSel(l[0].id)
          }),
        600
      )
      void refreshSessions()
    } catch (e: any) {
      toast(e.message, 'error')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="view">
      <ViewHeader
        title="Autopilot"
        sub="Give it a goal. Autopilot plans the work, completes it in steps, verifies the result, and pauses when it needs your input."
      />
      <div className="automations-layout">
        <div className="automations-side">
          <div className="automations-new">
            <textarea
              placeholder="What should Autopilot accomplish? e.g. “Add a /health endpoint with tests and document it in the README”"
              rows={4}
              value={goal}
              onChange={e => setGoal(e.target.value)}
            />
            <Btn variant="primary" icon={<Workflow size={14} />} disabled={!goal.trim() || busy} onClick={start}>
              Start Autopilot
            </Btn>
          </div>
          <div className="list-title">Autopilot runs</div>
          {flows.length === 0 && <div className="side-empty">No runs yet</div>}
          {flows.map(f => (
            <button
              key={f.id}
              className={`automations-item ${cur?.id === f.id ? 'sel' : ''}`}
              onClick={() => setSel(f.id)}
            >
              <span className="automations-item-goal">{f.goal}</span>
              <span className="automations-item-meta">
                <Badge tone={TONE[f.status]}>{f.status.replace('-', ' ')}</Badge>
                <span className="muted small">
                  {f.tasks.filter(t => t.status === 'done').length}/{f.tasks.length || '…'} · {ago(f.createdAt)}
                </span>
              </span>
            </button>
          ))}
        </div>
        <div className="automations-main">
          {cur ? (
            <FlowDetail f={cur} />
          ) : (
            <Empty icon={<Workflow size={22} />} title="No run selected">
              Start Autopilot with a goal. It needs a model that supports tool calling.
            </Empty>
          )}
        </div>
      </div>
    </div>
  )
}
