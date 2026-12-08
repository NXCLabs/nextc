import React, { useEffect, useMemo, useState } from 'react'
import { AlertCircle, Brain, CheckCircle2, Eye, FileEdit, Flag, MessageSquare, Play, Terminal, TestTube2, Undo2 } from 'lucide-react'
import type { CheckpointMeta, ReplayCategory, ReplayEvent } from '@shared/types'
import { api } from '../api'
import { useStore, useWorkspace } from '../store'
import { Btn, Empty, Spinner, ViewHeader } from '../components/ui'
import { ago, clock, dur } from '../lib/format'
import { ROLE_LABEL } from '../lib/roles'

type Run = Awaited<ReturnType<typeof api.replayRuns>>[number]
const CATS: { id: ReplayCategory; label: string; icon: React.ReactNode }[] = [
  { id: 'command', label: 'Commands', icon: <Terminal size={13} /> }, { id: 'inspected', label: 'Inspected', icon: <Eye size={13} /> }, { id: 'modified', label: 'Modified', icon: <FileEdit size={13} /> },
  { id: 'decision', label: 'Decisions', icon: <Brain size={13} /> }, { id: 'error', label: 'Errors', icon: <AlertCircle size={13} /> }, { id: 'test', label: 'Tests & builds', icon: <TestTube2 size={13} /> }, { id: 'message', label: 'Messages', icon: <MessageSquare size={13} /> }
]
const ico = (c: ReplayCategory) => CATS.find(x => x.id === c)?.icon || <Flag size={13} />

export function ReplayView() {
  const ws = useWorkspace()!; const tick = useStore(s => s.filesTick); const { setView, toast, openFile } = useStore()
  const [runs, setRuns] = useState<Run[] | null>(null); const [sel, setSel] = useState<Run | null>(null); const [events, setEvents] = useState<ReplayEvent[]>([]); const [cps, setCps] = useState<CheckpointMeta[]>([]); const [on, setOn] = useState<Set<ReplayCategory>>(new Set(CATS.map(c => c.id)))
  useEffect(() => { api.replayRuns(ws.id).then(r => { setRuns(r); setSel(s => s && r.some(x => x.runId === s.runId) ? s : r[0] || null) }); api.listCheckpoints(ws.id).then(setCps) }, [ws.id, tick])
  useEffect(() => { if (sel) api.getReplay(ws.id, sel.sessionId).then(setEvents); else setEvents([]) }, [sel?.runId, tick])
  const evs = useMemo(() => events.filter(e => e.runId === sel?.runId || (e.runId === 'flow' && sel && e.t >= sel.startedAt)), [events, sel])
  const t0 = sel?.startedAt || 0; const shown = evs.filter(e => e.category === 'run' || e.category === 'checkpoint' || on.has(e.category))
  const end = evs.find(e => e.category === 'run' && e.detail === 'end')
  const cp = cps.find(c => c.runId === sel?.runId)
  const count = (c: ReplayCategory) => evs.filter(e => e.category === c).length
  const restore = async () => { if (!cp) return; const r = await api.restoreCheckpoint(ws.id, cp.id, false); if (r.conflicts.length && confirm(`${r.conflicts.length} file(s) changed after this run. Overwrite them with the pre-run version?`)) await api.restoreCheckpoint(ws.id, cp.id, true); toast(`Restored ${r.restored.length} file(s) to their state before this run`, 'ok'); useStore.setState(s => ({ filesTick: s.filesTick + 1 })) }
  return (
    <div className="view">
      <ViewHeader title="Replay" sub="A chronological record of what each agent run did: commands, files read and changed, decisions and errors." />
      <div className="replay-layout">
        <div className="replay-side">
          {runs === null ? <div className="center"><Spinner /></div> : runs.length === 0 ? <Empty icon={<Play size={20} />} title="No runs yet">Agent runs are recorded here as they happen.</Empty> : runs.map(r => <button key={r.runId} className={`run-item ${sel?.runId === r.runId ? 'sel' : ''}`} onClick={() => setSel(r)}><span className="run-prompt">{r.prompt}</span><span className="run-meta"><span>{ROLE_LABEL[r.role]}</span><span>{ago(r.startedAt)}</span></span></button>)}
        </div>
        <div className="replay-main">
          {!sel ? <Empty title="Select a run">Choose a run on the left to step through it.</Empty> : <>
            <div className="replay-head">
              <div><div className="replay-prompt">{sel.prompt}</div><div className="muted small">{ROLE_LABEL[sel.role]} · {new Date(sel.startedAt).toLocaleString()}{end ? ` · ${dur(end.t - sel.startedAt)} · ${end.title}` : ''}</div></div>
              <div className="row-gap">{cp && <><Btn size="sm" onClick={() => setView('changes')}>View changes</Btn><Btn size="sm" variant="danger" icon={<Undo2 size={13} />} onClick={restore}>Restore checkpoint</Btn></>}</div>
            </div>
            <div className="replay-filters">{CATS.map(c => <button key={c.id} className={`layer-chip ${on.has(c.id) ? 'on' : ''}`} onClick={() => { const s = new Set(on); s.has(c.id) ? s.delete(c.id) : s.add(c.id); setOn(s) }}>{c.icon}{c.label}<span className="tab-count">{count(c.id)}</span></button>)}</div>
            <div className="timeline">
              {shown.map((e, i) => (
                <div key={i} className={`tl tl-${e.category} ${e.status ? 'st-' + e.status : ''}`}>
                  <div className="tl-time">+{((e.t - t0) / 1000).toFixed(1)}s</div>
                  <div className="tl-dot">{e.category === 'run' ? <Flag size={12} /> : e.status === 'error' ? <AlertCircle size={13} /> : e.status === 'ok' && (e.category === 'test' || e.category === 'command') ? <CheckCircle2 size={13} /> : ico(e.category)}</div>
                  <div className="tl-body"><div className="tl-title">{e.path && (e.category === 'inspected' || e.category === 'modified') ? <button className="link" onClick={() => openFile(e.path!)}>{e.title}</button> : e.category === 'run' ? (e.detail === 'start' ? 'Run started' : `Run ${e.title}`) : e.title}</div>{e.detail && e.category !== 'run' && <div className="tl-detail">{e.detail}</div>}{e.category === 'modified' && e.checkpointId && <button className="link small" onClick={() => setView('changes')}>Review diff</button>}</div>
                </div>
              ))}
              {shown.length === 0 && <div className="muted pad">No events in the selected categories.</div>}
            </div>
          </>}
        </div>
      </div>
    </div>
  )
}
