import React, { useEffect, useState } from 'react'
import { ChevronDown, ChevronRight, FileMinus, FilePen, FilePlus, Folder, GitBranch, ListChecks, Activity, FolderTree, GitCompareArrows, Square } from 'lucide-react'
import type { TreeEntry } from '@shared/types'
import { api } from '../api'
import { useSession, useStore } from '../store'
import { Empty, Spinner } from './ui'
import { TaskList } from './Chat'
import { ROLE_LABEL } from '../lib/roles'
import { base, ago } from '../lib/format'

function Tree({ wsId, rel, depth }: { wsId: string; rel: string; depth: number }) {
  const [items, setItems] = useState<TreeEntry[] | null>(null); const [open, setOpen] = useState<Record<string, boolean>>({})
  const open_ = useStore(s => s.openFile); const tick = useStore(s => s.filesTick)
  useEffect(() => { api.listDir(wsId, rel).then(setItems).catch(() => setItems([])) }, [wsId, rel, tick])
  if (!items) return <div className="tree-load"><Spinner size={12} /></div>
  return <>{items.map(e => (
    <div key={e.path}>
      <button className="tree-row" style={{ paddingLeft: 8 + depth * 13 }} onClick={() => e.dir ? setOpen({ ...open, [e.path]: !open[e.path] }) : open_(e.path)}>
        {e.dir ? (open[e.path] ? <ChevronDown size={12} /> : <ChevronRight size={12} />) : <span className="tree-gap" />}
        {e.dir ? <Folder size={13} className="tree-folder" /> : null}<span className="tree-name">{e.name}</span>
      </button>
      {e.dir && open[e.path] && <Tree wsId={wsId} rel={e.path} depth={depth + 1} />}
    </div>
  ))}</>
}

export function RightPanel() {
  const { rightTab, setRight, changes, git, wsId, setView, activity, processes, refreshGit, refreshChanges, filesTick } = useStore()
  const session = useSession(); const setTab = (t: typeof rightTab) => setRight(true, t)
  useEffect(() => { void refreshGit(); void refreshChanges() }, [filesTick])
  const mine = activity.filter(a => a.workspaceId === wsId)
  const tabs: { id: typeof rightTab; icon: React.ReactNode; label: string; n?: number }[] = [
    { id: 'changes', icon: <GitCompareArrows size={14} />, label: 'Changed files', n: changes.length }, { id: 'structure', icon: <FolderTree size={14} />, label: 'Project structure' },
    { id: 'tasks', icon: <ListChecks size={14} />, label: 'Tasks & processes', n: processes.filter(p => p.running).length }, { id: 'activity', icon: <Activity size={14} />, label: 'Agent activity', n: mine.length }, { id: 'git', icon: <GitBranch size={14} />, label: 'Git', n: git?.files.length }
  ]
  return (
    <aside className="right">
      <div className="right-tabs">{tabs.map(t => <button key={t.id} className={`rt ${rightTab === t.id ? 'active' : ''}`} onClick={() => setTab(t.id)} title={t.label}>{t.icon}{!!t.n && <span className="rt-n">{t.n}</span>}</button>)}</div>
      <div className="right-body">
        <div className="right-title">{tabs.find(t => t.id === rightTab)?.label}</div>
        {rightTab === 'changes' && (changes.length === 0 ? <Empty title="No pending changes">Files the agent modifies appear here for review.</Empty> : <>
          {changes.map(c => <button key={c.path} className="file-row" onClick={() => setView('changes')}>{c.op === 'create' ? <FilePlus size={13} className="st-ok" /> : c.op === 'delete' ? <FileMinus size={13} className="st-err" /> : <FilePen size={13} className="st-warn" />}<span className="file-name" title={c.path}>{base(c.path)}<span className="file-dir">{c.path.slice(0, c.path.length - base(c.path).length)}</span></span><span className="diffstat"><span className="add">+{c.additions}</span> <span className="del">−{c.deletions}</span></span></button>)}
          <button className="link block" onClick={() => setView('changes')}>Review in ChangeLens →</button></>)}
        {rightTab === 'structure' && wsId && <div className="tree"><Tree wsId={wsId} rel="" depth={0} /></div>}
        {rightTab === 'tasks' && <>
          {session?.tasks.length ? <TaskList tasks={session.tasks} /> : <div className="side-empty">The agent’s checklist appears here when it plans multi-step work.</div>}
          <div className="right-subtitle">Processes</div>
          {processes.length === 0 && <div className="side-empty">Nothing has been run yet.</div>}
          {processes.slice(0, 12).map(p => <div key={p.id} className="proc-row"><span className={`dot ${p.running ? 'ok' : p.exitCode === 0 ? 'muted' : 'err'}`} /><span className="proc-cmd" title={p.command}>{p.command}</span>{p.running ? <button className="icon-btn" title="Stop" onClick={() => void api.stopProcess(p.id)}><Square size={11} fill="currentColor" /></button> : <span className="muted small">{p.exitCode}</span>}</div>)}
        </>}
        {rightTab === 'activity' && (mine.length === 0 ? <Empty title="No agents running">Assign work in Agents, or start a session.</Empty> : mine.map(a => <div key={a.sessionId} className="act-row"><Spinner size={12} /><div><div className="act-title">{ROLE_LABEL[a.role]}</div><div className="act-sub">{a.title}{a.currentTool ? ` · ${a.currentTool}` : ''}</div></div><span className="muted small">{ago(a.startedAt)}</span></div>))}
        {rightTab === 'git' && (!git ? <Spinner /> : !git.isRepo ? <Empty title="Not a git repository">{git.error || 'Initialise git to see branch and status here.'}</Empty> : <>
          <div className="git-branch"><GitBranch size={14} /><b>{git.branch}</b>{(git.ahead || git.behind) ? <span className="muted small">↑{git.ahead} ↓{git.behind}</span> : null}</div>
          {git.files.length === 0 ? <div className="side-empty">Working tree clean</div> : git.files.slice(0, 60).map(f => <div key={f.path} className="file-row static"><span className={`gs gs-${(f.worktree !== '.' ? f.worktree : f.index).replace('?', 'U')}`}>{f.worktree !== '.' ? f.worktree : f.index}</span><span className="file-name" title={f.path}>{base(f.path)}<span className="file-dir">{f.path.slice(0, f.path.length - base(f.path).length)}</span></span></div>)}
          <button className="link block" onClick={() => setView('changes')}>Open diff & commit →</button></>)}
      </div>
    </aside>
  )
}
