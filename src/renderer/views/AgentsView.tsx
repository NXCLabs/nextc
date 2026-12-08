import React, { useEffect, useState } from 'react'
import { Bot, Lock, Square, ExternalLink } from 'lucide-react'
import type { AgentRole, ModelSelection, ProviderId } from '@shared/types'
import { AGENT_ROLES } from '@shared/types'
import { api } from '../api'
import { useStore, useWorkspace } from '../store'
import { Btn, Empty, Spinner, Toggle, ViewHeader, Badge } from '../components/ui'
import { ROLE_LABEL, ROLE_SUMMARY, ROLE_TOOLS } from '../lib/roles'
import { ago, base } from '../lib/format'

function RoleCard({ role }: { role: AgentRole }) {
  const { settings, updateSettings, models, loadModels, caps } = useStore()
  const cfg = settings!.agents[role]; const [instr, setInstr] = useState(cfg.extraInstructions)
  const enabledProviders = (Object.keys(settings!.providers) as ProviderId[]).filter(p => settings!.providers[p].enabled && (!caps![p].needsKey || settings!.providers[p].hasKey))
  useEffect(() => { enabledProviders.forEach(p => void loadModels(p)) }, [enabledProviders.join(',')])
  const patch = (p: Partial<typeof cfg>) => void updateSettings({ agents: { ...settings!.agents, [role]: { ...cfg, ...p } } })
  const val = cfg.model ? `${cfg.model.provider}::${cfg.model.model}` : ''
  return (
    <div className={`role-card ${cfg.enabled ? '' : 'off'}`}>
      <div className="role-head"><span className="role-name">{ROLE_LABEL[role]}</span><Toggle checked={cfg.enabled} onChange={v => patch({ enabled: v })} /></div>
      <div className="role-sum">{ROLE_SUMMARY[role]}</div>
      <div className="role-tools"><Lock size={11} />{ROLE_TOOLS[role]}</div>
      <label className="field-label">Model</label>
      <select value={val} onChange={e => { const [p, m] = e.target.value.split('::'); patch({ model: e.target.value ? ({ provider: p, model: m } as ModelSelection) : null }) }}>
        <option value="">Use my default model</option>
        {cfg.model && !enabledProviders.some(p => models[p]?.models.some(m => m.id === cfg.model!.model)) && <option value={val}>{cfg.model.model}</option>}
        {enabledProviders.map(p => <optgroup key={p} label={caps![p].label}>{(models[p]?.models || []).map(m => <option key={m.id} value={`${p}::${m.id}`}>{m.id}</option>)}</optgroup>)}
      </select>
      <label className="field-label">Extra instructions</label>
      <textarea rows={2} placeholder={`How should the ${ROLE_LABEL[role]} behave in your projects?`} value={instr} onChange={e => setInstr(e.target.value)} onBlur={() => instr !== cfg.extraInstructions && patch({ extraInstructions: instr })} />
    </div>
  )
}

export function AgentsView() {
  const ws = useWorkspace()!; const { settings, activity, sessions, openSession, toast, refreshSessions } = useStore()
  const [role, setRole] = useState<AgentRole>('developer'); const [prompt, setPrompt] = useState(''); const [busy, setBusy] = useState(false)
  const [leases, setLeases] = useState<{ path: string; owner: string; role: AgentRole }[]>([])
  const mine = activity.filter(a => a.workspaceId === ws.id)
  useEffect(() => { const t = setInterval(() => api.fileLeases(ws.id).then(setLeases).catch(() => {}), 1500); void api.fileLeases(ws.id).then(setLeases); return () => clearInterval(t) }, [ws.id])
  const run = async () => { setBusy(true); try { const s = await api.runAgentTask(ws.id, role, prompt.trim()); setPrompt(''); await refreshSessions(); toast(`${ROLE_LABEL[role]} started`, 'ok'); void s } catch (e: any) { toast(e.message, 'error') } finally { setBusy(false) } }
  if (!settings) return null
  const tasks = sessions.filter(s => s.kind === 'agent-task').slice(0, 12)
  return (
    <div className="view">
      <ViewHeader title="Agents" sub="Specialised agents share this project’s memory and a team board. File leases stop two agents editing the same file at once." />
      <div className="agents-grid">
        <div className="agents-main">
          <div className="assign">
            <div className="assign-roles">{AGENT_ROLES.map(r => <button key={r} className={`role-chip ${role === r ? 'on' : ''}`} disabled={!settings.agents[r].enabled} onClick={() => setRole(r)}>{ROLE_LABEL[r]}</button>)}</div>
            <div className="muted small">{ROLE_SUMMARY[role]}</div>
            <textarea rows={3} placeholder={`Assign a task to the ${ROLE_LABEL[role]}…`} value={prompt} onChange={e => setPrompt(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && prompt.trim()) void run() }} />
            <div className="row-gap"><Btn variant="primary" icon={<Bot size={14} />} disabled={!prompt.trim() || busy} onClick={run}>Run {ROLE_LABEL[role]}</Btn><span className="muted small">Runs independently in its own thread. Several agents can work at once.</span></div>
          </div>
          <div className="list-title">Running now</div>
          {mine.length === 0 ? <div className="side-empty">No agents are running.</div> : mine.map(a => <div key={a.sessionId} className="agent-run"><Spinner size={13} /><div className="grow-text"><b>{ROLE_LABEL[a.role]}</b> <span className="muted">{a.title}</span><div className="muted small">{a.currentTool ? `using ${a.currentTool} · ` : ''}started {ago(a.startedAt)}</div></div><Btn size="sm" variant="ghost" icon={<ExternalLink size={13} />} onClick={() => void openSession(a.sessionId)}>Open</Btn><Btn size="sm" variant="danger" icon={<Square size={11} fill="currentColor" />} onClick={() => void api.cancel(a.sessionId)}>Stop</Btn></div>)}
          <div className="list-title">Files currently leased</div>
          {leases.length === 0 ? <div className="side-empty">No files are being modified.</div> : leases.map(l => <div key={l.path} className="lease"><Lock size={12} /><code>{l.path.slice(ws.path.length + 1).replace(/\\/g, '/') || base(l.path)}</code><Badge tone="amber">{ROLE_LABEL[l.role]}</Badge></div>)}
          <div className="list-title">Recent agent tasks</div>
          {tasks.length === 0 ? <div className="side-empty">Nothing assigned yet.</div> : tasks.map(t => <button key={t.id} className="agent-hist" onClick={() => void openSession(t.id)}><Badge tone={t.status === 'error' ? 'red' : 'neutral'}>{ROLE_LABEL[t.role]}</Badge><span className="grow-text">{t.title.replace(/^[^:]+: /, '')}</span><span className="muted small">{ago(t.updatedAt)}</span></button>)}
        </div>
        <div className="agents-roles">{AGENT_ROLES.map(r => <RoleCard key={r} role={r} />)}</div>
      </div>
    </div>
  )
}
export const _e = Empty
