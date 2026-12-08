import React, { useEffect, useMemo, useState } from 'react'
import { Bot, Brain, FolderClosed, FolderOpen, FolderPlus, GitCompareArrows, History, Network, Folder, Search, Settings, ShieldCheck, SquarePen, Trash2, Workflow, Bookmark, MessageSquare } from 'lucide-react'
import type { SavedTask } from '@shared/types'
import { api } from '../api'
import { useStore, type View } from '../store'
import { Spinner, Kbd } from './ui'
import { ago, keyLabel } from '../lib/format'
import { ROLE_LABEL } from '../lib/roles'

const TOOLS: { id: View; label: string; icon: React.ReactNode }[] = [
  { id: 'explorer', label: 'Explorer', icon: <Folder size={15} /> },
  { id: 'changes', label: 'Changes', icon: <GitCompareArrows size={15} /> },
  { id: 'map', label: 'Context map', icon: <Network size={15} /> },
  { id: 'health', label: 'Health', icon: <ShieldCheck size={15} /> },
  { id: 'replay', label: 'Replay', icon: <History size={15} /> },
  { id: 'memory', label: 'Project memory', icon: <Brain size={15} /> }
]

export function Sidebar() {
  const { view, setView, sessions, sessionId, openSession, newSession, deleteSession, changes, activity, settings, filesTick, wsId, workspaces, selectWorkspace, openWorkspaceDialog, insertIntoComposer, setMode } = useStore()
  const running = useStore(s => s.running)
  const [tasks, setTasks] = useState<SavedTask[]>([]); const [q, setQ] = useState(''); const [collapsed, setCollapsed] = useState<Record<string, boolean>>({})
  useEffect(() => { if (wsId) api.listSavedTasks(wsId).then(setTasks).catch(() => {}); else setTasks([]) }, [wsId, filesTick])
  const shown = useMemo(() => sessions.filter(s => !q.trim() || s.title.toLowerCase().includes(q.trim().toLowerCase())), [sessions, q])
  const mineActive = activity.filter(a => a.workspaceId === wsId).length
  return (
    <aside className="sidebar">
      <div className="side-top">
        <button className="side-item" onClick={() => void newSession()} disabled={!wsId}><SquarePen size={15} /><span>New thread</span><span className="grow" />{settings && <Kbd>{keyLabel(settings.shortcuts.newSession)}</Kbd>}</button>
        <button className={`side-item ${view === 'flow' ? 'active' : ''}`} disabled={!wsId} onClick={() => setView('flow')}><Workflow size={15} /><span>Flow</span></button>
        <button className={`side-item ${view === 'agents' ? 'active' : ''}`} disabled={!wsId} onClick={() => setView('agents')}><Bot size={15} /><span>Agents</span>{mineActive > 0 && <span className="side-badge"><Spinner size={10} />{mineActive}</span>}</button>
      </div>
      <div className="tool-strip" role="toolbar" aria-label="Project tools">{TOOLS.map(t => <button key={t.id} className={`tool-btn ${view === t.id ? 'active' : ''}`} disabled={!wsId} title={t.label} aria-label={t.label} onClick={() => setView(t.id)}>{t.icon}{t.id === 'changes' && changes.length > 0 && <span className="tool-badge">{changes.length}</span>}</button>)}</div>
      <div className="side-search"><Search size={13} /><input placeholder="Search threads" value={q} onChange={e => setQ(e.target.value)} /></div>
      <div className="side-scroll">
        <div className="side-title"><span>Threads</span><button className="side-title-btn" title="Open a project folder" onClick={() => void openWorkspaceDialog()}><FolderPlus size={13} /></button></div>
        {workspaces.filter(w => w.exists || w.id === wsId).map(w => {
          const active = w.id === wsId; const open = active && !collapsed[w.id]
          return (
            <div key={w.id} className="proj">
              <button className={`proj-row ${active ? 'active' : ''}`} onClick={() => { if (active) setCollapsed({ ...collapsed, [w.id]: !collapsed[w.id] }); else void selectWorkspace(w.id) }} title={w.path}>{open ? <FolderOpen size={15} /> : <FolderClosed size={15} />}<span className="grow-text">{w.name}</span></button>
              {open && <>
                {shown.length === 0 && <div className="thread-empty">{q ? 'No matching threads' : 'No threads yet'}</div>}
                {shown.slice(0, 60).map(s => {
                  const isRun = running[s.id] || s.status === 'running'
                  return (
                    <div key={s.id} className={`thread ${s.id === sessionId && view === 'workspace' ? 'active' : ''}`} onClick={() => void openSession(s.id)}>
                      <span className="thread-ico">{isRun ? <Spinner size={11} /> : s.status === 'waiting' ? <span className="dot warn" /> : s.status === 'error' ? <span className="dot err" /> : s.id === sessionId && view === 'workspace' ? <span className="dot blue" /> : s.kind === 'flow' ? <Workflow size={12} /> : s.kind === 'agent-task' ? <Bot size={12} /> : null}</span>
                      <span className="thread-title">{s.kind === 'agent-task' ? <span className="muted">{ROLE_LABEL[s.role]} · </span> : null}{s.title}</span>
                      <span className="thread-time">{ago(s.updatedAt).replace(' ago', '')}</span>
                      <button className="thread-del" title="Delete thread" onClick={e => { e.stopPropagation(); if (!isRun) void deleteSession(s.id) }}><Trash2 size={12} /></button>
                    </div>
                  )
                })}
                {tasks.length > 0 && <div className="thread-sub">Saved tasks</div>}
                {tasks.map(t => <div key={t.id} className="thread" title={t.prompt} onClick={() => { setMode(t.mode); insertIntoComposer(t.prompt) }}><span className="thread-ico"><Bookmark size={11} /></span><span className="thread-title">{t.title}</span><button className="thread-del" title="Delete" onClick={e => { e.stopPropagation(); void api.deleteSavedTask(wsId!, t.id).then(() => api.listSavedTasks(wsId!).then(setTasks)) }}><Trash2 size={12} /></button></div>)}
              </>}
            </div>
          )
        })}
        {workspaces.length === 0 && <div className="thread-empty">Open a folder to begin</div>}
      </div>
      <div className="sidebar-foot"><button className={`side-item ${view === 'settings' ? 'active' : ''}`} onClick={() => setView('settings')}><Settings size={15} /><span>Settings</span></button></div>
    </aside>
  )
}
export const _i = [MessageSquare]
