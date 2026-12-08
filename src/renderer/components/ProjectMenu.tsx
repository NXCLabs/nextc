import React, { useEffect, useRef, useState } from 'react'
import { Check, ChevronDown, Folder, FolderOpen, FolderPlus, GitBranch, Home, Plus, Search } from 'lucide-react'
import type { GitBranch as GB } from '@shared/types'
import { api } from '../api'
import { useStore, useWorkspace } from '../store'

function useOutside(open: boolean, close: () => void) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => { if (!open) return; const h = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) close() }; const k = (e: KeyboardEvent) => e.key === 'Escape' && close(); window.addEventListener('mousedown', h); window.addEventListener('keydown', k); return () => { window.removeEventListener('mousedown', h); window.removeEventListener('keydown', k) } }, [open])
  return ref
}

/** The folder chip under "Let's build": switch, open or create a project. */
export function ProjectChip() {
  const { workspaces, wsId, selectWorkspace, openWorkspaceDialog, createWorkspace, setView } = useStore()
  const ws = useWorkspace(); const [open, setOpen] = useState(false); const [creating, setCreating] = useState(false); const [name, setName] = useState('')
  const ref = useOutside(open, () => { setOpen(false); setCreating(false) })
  return (
    <div className="chip-wrap" ref={ref}>
      <button className="project-chip" onClick={() => setOpen(!open)}><FolderOpen size={14} />{ws?.name || 'Select a project'}<ChevronDown size={13} /></button>
      {open && (
        <div className="popover project-pop">
          <div className="popover-list">{workspaces.filter(w => w.exists).slice(0, 14).map(w => <button key={w.id} className={`popover-item ${w.id === wsId ? 'sel' : ''}`} onClick={() => { setOpen(false); void selectWorkspace(w.id) }}><Folder size={13} /><span className="grow-text">{w.name}</span>{w.id === wsId && <Check size={13} />}</button>)}</div>
          <div className="popover-foot col">
            {creating ? <input autoFocus placeholder="Project name, then Enter" value={name} onChange={e => setName(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && name.trim()) { void createWorkspace(name.trim()); setOpen(false); setCreating(false); setName('') } if (e.key === 'Escape') setCreating(false) }} />
              : <><button className="popover-item" onClick={() => { setOpen(false); void openWorkspaceDialog() }}><FolderOpen size={13} />Open folder…</button><button className="popover-item" onClick={() => setCreating(true)}><FolderPlus size={13} />New project…</button><button className="popover-item" onClick={() => { setOpen(false); setView('welcome') }}><Home size={13} />All projects</button></>}
          </div>
        </div>
      )}
    </div>
  )
}

/** Git branch chip with a real branch switcher (checkout / create). */
export function BranchChip({ up = true, compact = false }: { up?: boolean; compact?: boolean }) {
  const ws = useWorkspace(); const { git, refreshGit, toast } = useStore()
  const [open, setOpen] = useState(false); const [q, setQ] = useState(''); const [branches, setBranches] = useState<GB[]>([])
  const ref = useOutside(open, () => setOpen(false))
  useEffect(() => { if (open && ws) api.gitBranches(ws.id).then(setBranches).catch(() => setBranches([])) }, [open, ws?.id])
  if (!git?.isRepo) return null
  const go = async (b: string, create: boolean) => { const r = await api.gitCheckout(ws!.id, b, create); toast(r.ok ? `Switched to ${b}` : r.output.split('\n')[0], r.ok ? 'ok' : 'error'); setOpen(false); setQ(''); await refreshGit(); useStore.setState(s => ({ filesTick: s.filesTick + 1 })) }
  const list = branches.filter(b => b.name.toLowerCase().includes(q.toLowerCase()))
  const canCreate = q.trim() && /^[\w./-]+$/.test(q.trim()) && !branches.some(b => b.name === q.trim())
  return (
    <div className="chip-wrap" ref={ref}>
      <button className={`branch-chip ${compact ? 'compact' : ''}`} onClick={() => setOpen(!open)} title="Switch branch"><GitBranch size={compact ? 12 : 14} /><span>{git.branch}</span>{!!(git.ahead || git.behind) && <span className="muted">↑{git.ahead} ↓{git.behind}</span>}</button>
      {open && (
        <div className={`popover branch-pop ${up ? 'up' : ''}`}>
          <div className="popover-search"><Search size={13} /><input autoFocus placeholder="Find or create a branch" value={q} onChange={e => setQ(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') { if (list[0] && !canCreate) void go(list[0].name, false); else if (canCreate) void go(q.trim(), true) } }} /></div>
          <div className="popover-list">{list.map(b => <button key={b.name} className={`popover-item ${b.current ? 'sel' : ''}`} onClick={() => !b.current && void go(b.name, false)}><GitBranch size={12} /><span className="grow-text">{b.name}</span>{b.current && <Check size={13} />}</button>)}{canCreate && <button className="popover-item" onClick={() => void go(q.trim(), true)}><Plus size={12} />Create branch “{q.trim()}”</button>}{!list.length && !canCreate && <div className="popover-empty">No branches</div>}</div>
        </div>
      )}
    </div>
  )
}
