import React, { useEffect, useMemo, useState } from 'react'
import { AlertTriangle, Check, FileMinus, FilePen, FilePlus, GitBranch, Lightbulb, Plus, Minus, RotateCcw, Undo2, X, Sparkles, Columns2, Rows2 } from 'lucide-react'
import type { ChangeExplanation, CheckpointMeta, FileChange, GitBranch as GB } from '@shared/types'
import { api } from '../api'
import { useStore, useWorkspace } from '../store'
import { Btn, Empty, IconBtn, Spinner, Tabs, ViewHeader, Badge } from '../components/ui'
import { PatchView, SplitDiff } from '../components/DiffView'
import { Markdown } from '../components/Markdown'
import { ago, base } from '../lib/format'
import { ROLE_LABEL } from '../lib/roles'

function ChangeLens() {
  const ws = useWorkspace()!; const tick = useStore(s => s.filesTick); const { toast, refreshChanges, openFile } = useStore()
  const [scope, setScope] = useState<string>('pending'); const [cps, setCps] = useState<CheckpointMeta[]>([])
  const [changes, setChanges] = useState<FileChange[] | null>(null); const [sel, setSel] = useState<string | null>(null)
  const [mode, setMode] = useState<'split' | 'unified'>('split')
  const [ex, setEx] = useState<ChangeExplanation | null>(null); const [exBusy, setExBusy] = useState(false); const [exErr, setExErr] = useState('')
  const load = async () => { const [c, l] = await Promise.all([api.getChanges(ws.id, scope === 'pending' ? undefined : scope), api.listCheckpoints(ws.id)]); setChanges(c); setCps(l); setSel(s => (s && c.some(x => x.path === s) ? s : c[0]?.path || null)); void refreshChanges() }
  useEffect(() => { void load() }, [ws.id, scope, tick])
  useEffect(() => { setEx(null); setExErr('') }, [scope, ws.id])
  const cur = changes?.find(c => c.path === sel)
  const cpId = scope === 'pending' ? undefined : scope
  const annotations = useMemo(() => ex?.files.find(f => f.path === sel)?.annotations, [ex, sel])
  const explain = async () => { setExBusy(true); setExErr(''); try { setEx(await api.explainChanges(ws.id, cpId)) } catch (e: any) { setExErr(e.message) } finally { setExBusy(false) } }
  const act = async (fn: () => Promise<unknown>, ok?: string) => { try { await fn(); if (ok) toast(ok, 'ok'); await load() } catch (e: any) { toast(e.message, 'error') } }
  const restore = async () => { if (!cpId) return; const r = await api.restoreCheckpoint(ws.id, cpId, false); if (r.conflicts.length && confirm(`${r.conflicts.length} file(s) were changed after this run (${r.conflicts.slice(0, 3).join(', ')}…). Overwrite them with the pre-run version?`)) await api.restoreCheckpoint(ws.id, cpId, true); toast(`Restored ${r.restored.length} file(s)`, 'ok'); await load() }
  return (
    <div className="changes">
      <div className="changes-side">
        <div className="changes-scope"><select value={scope} onChange={e => setScope(e.target.value)}><option value="pending">Pending review</option>{cps.map(c => <option key={c.id} value={c.id}>{ROLE_LABEL[c.role]} · {c.label.slice(0, 34)} · {ago(c.createdAt)}</option>)}</select></div>
        {changes === null ? <div className="center"><Spinner /></div> : changes.length === 0 ? <Empty icon={<Check size={20} />} title={scope === 'pending' ? 'Nothing to review' : 'No net changes'}>{scope === 'pending' ? 'When an agent edits files, the changes wait here until you accept or reject them.' : 'This run’s changes were reverted or no longer differ.'}</Empty> : <>
          <div className="changes-bulk"><span className="muted small">{changes.length} file{changes.length > 1 ? 's' : ''} · <span className="add">+{changes.reduce((n, c) => n + c.additions, 0)}</span> <span className="del">−{changes.reduce((n, c) => n + c.deletions, 0)}</span></span><span className="grow" />
            {scope === 'pending' ? <><Btn size="sm" onClick={() => act(() => api.acceptAll(ws.id), 'Accepted all changes')}>Accept all</Btn><Btn size="sm" variant="danger" onClick={() => confirm('Revert every pending change to its original content?') && act(() => api.rejectAll(ws.id), 'Reverted all pending changes')}>Reject all</Btn></> : <Btn size="sm" variant="danger" icon={<Undo2 size={13} />} onClick={restore}>Restore this run</Btn>}</div>
          <div className="changes-list">{changes.map(c => <button key={c.path} className={`file-row ${sel === c.path ? 'sel' : ''}`} onClick={() => setSel(c.path)}>{c.op === 'create' ? <FilePlus size={13} className="st-ok" /> : c.op === 'delete' ? <FileMinus size={13} className="st-err" /> : <FilePen size={13} className="st-warn" />}<span className="file-name" title={c.path}>{base(c.path)}<span className="file-dir">{c.path.slice(0, c.path.length - base(c.path).length)}</span></span>{c.conflict && <AlertTriangle size={12} className="st-warn" />}<span className="diffstat"><span className="add">+{c.additions}</span> <span className="del">−{c.deletions}</span></span></button>)}</div></>}
      </div>
      <div className="changes-main">
        {cur ? <>
          <div className="diff-head">
            <div className="diff-title"><span className="diff-path">{cur.path}</span><Badge tone={cur.op === 'create' ? 'green' : cur.op === 'delete' ? 'red' : 'amber'}>{cur.op}</Badge></div>
            <div className="diff-tools">
              <IconBtn title="Side by side" active={mode === 'split'} onClick={() => setMode('split')}><Columns2 size={15} /></IconBtn><IconBtn title="Unified" active={mode === 'unified'} onClick={() => setMode('unified')}><Rows2 size={15} /></IconBtn>
              <Btn size="sm" icon={<Sparkles size={13} />} onClick={explain} disabled={exBusy}>{exBusy ? 'Analysing…' : ex ? 'Re-explain' : 'Explain changes'}</Btn>
              {cur.op !== 'delete' && <Btn size="sm" variant="ghost" onClick={() => openFile(cur.path)}>Open file</Btn>}
              {scope === 'pending' && <><Btn size="sm" variant="primary" icon={<Check size={13} />} onClick={() => act(() => api.acceptChange(ws.id, cur.path))}>Accept</Btn><Btn size="sm" variant="danger" icon={<X size={13} />} onClick={() => act(() => api.rejectChange(ws.id, cur.path), 'Reverted ' + base(cur.path))}>Reject</Btn></>}
            </div>
          </div>
          {cur.conflict && <div className="banner warn"><AlertTriangle size={14} /><span>This file was changed on disk after the agent last wrote it. Rejecting will discard those later edits too.</span></div>}
          <div className="diff-context">
            {cur.reasons.length > 0 && <div className="ctx-block"><div className="ctx-label">Why (stated by the agent)</div>{cur.reasons.map((r, i) => <div key={i} className="ctx-reason">{r}</div>)}</div>}
            {cur.affectedBy.length > 0 && <div className="ctx-block"><div className="ctx-label">Imported by ({cur.affectedBy.length}{cur.affectedBy.length >= 12 ? '+' : ''})</div><div className="chips">{cur.affectedBy.map(a => <button key={a} className="chip" onClick={() => openFile(a)}>{a}</button>)}</div></div>}
          </div>
          {(ex || exErr || exBusy) && <ExplainPanel ex={ex} err={exErr} busy={exBusy} path={cur.path} />}
          <div className="diff-scroll">{cur.binary ? <Empty title="Binary file">Binary changes cannot be shown.</Empty> : <SplitDiff before={cur.before} after={cur.after} path={cur.path} mode={mode} annotations={annotations} />}{cur.truncated && <div className="muted small pad">Large file: only the first 400 KB of each side is shown.</div>}</div>
        </> : <Empty icon={<FilePen size={22} />} title="Select a file">Pick a changed file to inspect its diff, the agent’s stated reason and what depends on it.</Empty>}
      </div>
    </div>
  )
}

function ExplainPanel({ ex, err, busy, path }: { ex: ChangeExplanation | null; err: string; busy: boolean; path: string }) {
  const f = ex?.files.find(x => x.path === path)
  const open = useStore(s => s.openFile)
  return (
    <div className="explain">
      <div className="explain-head"><Lightbulb size={14} /><span>ChangeLens analysis</span>{ex && <span className="muted small">AI-generated by {ex.generatedBy}. Treat risks as hypotheses to check.</span>}</div>
      {busy && !ex && <div className="explain-body"><Spinner /> Reading the diffs and the dependency graph…</div>}
      {err && <div className="msg-error">{err}</div>}
      {ex && <div className="explain-body">
        {ex.summary && <p className="explain-summary">{ex.summary}</p>}
        {f && <div className="explain-file"><div><b>What</b> {f.what}</div><div><b>Why</b> {f.why}</div>{f.risks.length > 0 && <div><b>Risks</b><ul>{f.risks.map((r, i) => <li key={i}>{r}</li>)}</ul></div>}</div>}
        <div className="explain-cols">
          {ex.regressions.length > 0 && <div><div className="ctx-label">Possible regressions</div><ul>{ex.regressions.map((r, i) => <li key={i}>{r}</li>)}</ul></div>}
          {ex.dependencies.length > 0 && <div><div className="ctx-label">Dependencies between changes</div><ul>{ex.dependencies.map((r, i) => <li key={i}>{r}</li>)}</ul></div>}
          {ex.affectedComponents.length > 0 && <div><div className="ctx-label">Affected files (from the import graph)</div><div className="chips">{ex.affectedComponents.slice(0, 14).map(a => <button key={a} className="chip" onClick={() => open(a)}>{a}</button>)}</div></div>}
        </div>
      </div>}
    </div>
  )
}

function GitPanel() {
  const ws = useWorkspace()!; const { git, refreshGit, toast, filesTick } = useStore()
  const [sel, setSel] = useState<{ path: string; staged: boolean } | null>(null); const [diff, setDiff] = useState(''); const [msg, setMsg] = useState(''); const [branches, setBranches] = useState<GB[]>([]); const [busy, setBusy] = useState(false); const [newBranch, setNewBranch] = useState('')
  useEffect(() => { void refreshGit(); api.gitBranches(ws.id).then(setBranches).catch(() => {}) }, [ws.id, filesTick])
  useEffect(() => { if (sel) api.gitDiff(ws.id, sel.path, sel.staged).then(setDiff).catch(e => setDiff(e.message)); else setDiff('') }, [sel?.path, sel?.staged, filesTick])
  if (!git) return <div className="center"><Spinner /></div>
  if (!git.isRepo) return <Empty title="Not a git repository">{git.error || 'This folder is not under git, so there is no branch or status to show.'}</Empty>
  const staged = git.files.filter(f => f.index !== '.' && f.index !== '?'), unstaged = git.files.filter(f => f.worktree !== '.')
  const stage = async (paths: string[], on: boolean) => { try { await api.gitStage(ws.id, paths, on); await refreshGit() } catch (e: any) { toast(e.message, 'error') } }
  const commit = async () => { setBusy(true); const r = await api.gitCommit(ws.id, msg.trim()); setBusy(false); toast(r.ok ? 'Committed' : r.output.split('\n')[0], r.ok ? 'ok' : 'error'); if (r.ok) { setMsg(''); await refreshGit() } }
  const checkout = async (b: string, create: boolean) => { const r = await api.gitCheckout(ws.id, b, create); toast(r.ok ? `On ${b}` : r.output.split('\n')[0], r.ok ? 'ok' : 'error'); await refreshGit(); api.gitBranches(ws.id).then(setBranches) }
  const row = (f: typeof git.files[0], isStaged: boolean) => <div key={(isStaged ? 's' : 'u') + f.path} className={`file-row ${sel?.path === f.path && sel.staged === isStaged ? 'sel' : ''}`} onClick={() => setSel({ path: f.path, staged: isStaged })}><span className={`gs gs-${(isStaged ? f.index : f.worktree).replace('?', 'U')}`}>{isStaged ? f.index : f.worktree === '?' ? 'U' : f.worktree}</span><span className="file-name" title={f.path}>{base(f.path)}<span className="file-dir">{f.path.slice(0, f.path.length - base(f.path).length)}</span></span><IconBtn title={isStaged ? 'Unstage' : 'Stage'} onClick={e => { e.stopPropagation(); void stage([f.path], !isStaged) }}>{isStaged ? <Minus size={13} /> : <Plus size={13} />}</IconBtn></div>
  return (
    <div className="changes">
      <div className="changes-side">
        <div className="changes-scope"><GitBranch size={14} /><select value={git.branch} onChange={e => void checkout(e.target.value, false)}>{!branches.some(b => b.name === git.branch) && <option>{git.branch}</option>}{branches.map(b => <option key={b.name} value={b.name}>{b.name}</option>)}</select>{(git.ahead || git.behind) ? <span className="muted small">↑{git.ahead} ↓{git.behind}</span> : null}</div>
        <div className="changes-list">
          <div className="list-title">Staged ({staged.length}) {staged.length > 0 && <button className="link" onClick={() => void stage(staged.map(f => f.path), false)}>Unstage all</button>}</div>{staged.map(f => row(f, true))}
          <div className="list-title">Changes ({unstaged.length}) {unstaged.length > 0 && <button className="link" onClick={() => void stage(unstaged.map(f => f.path), true)}>Stage all</button>}</div>{unstaged.map(f => row(f, false))}
          {git.files.length === 0 && <div className="side-empty">Working tree clean</div>}
        </div>
        <div className="commit-box"><textarea placeholder="Commit message" rows={2} value={msg} onChange={e => setMsg(e.target.value)} /><div className="row-gap"><Btn size="sm" variant="primary" disabled={!msg.trim() || !staged.length || busy} onClick={commit}>Commit {staged.length || ''} staged</Btn><input className="mini-input" placeholder="new branch" value={newBranch} onChange={e => setNewBranch(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && newBranch.trim()) { void checkout(newBranch.trim(), true); setNewBranch('') } }} /></div></div>
      </div>
      <div className="changes-main">{sel ? <><div className="diff-head"><span className="diff-path">{sel.path}</span><Badge tone="neutral">{sel.staged ? 'staged' : 'working tree'}</Badge></div><div className="diff-scroll">{diff ? <PatchView patch={diff.replace(/^diff --git.*\n(?:.*\n)*?(?=@@)/, '')} path={sel.path} max={2000} /> : <Empty title="No textual diff">Binary or empty change.</Empty>}</div></> : <Empty icon={<GitBranch size={22} />} title="Select a file">View a working-tree or staged diff.</Empty>}</div>
    </div>
  )
}

export function ChangesView() {
  const [tab, setTab] = useState<'lens' | 'git'>('lens'); const pending = useStore(s => s.changes.length); const git = useStore(s => s.git)
  return (
    <div className="view">
      <ViewHeader title="Changes" sub="Review what agents changed, why, and what it touches."><Tabs value={tab} onChange={setTab} items={[{ id: 'lens', label: 'ChangeLens', count: pending }, { id: 'git', label: 'Git', count: git?.files.length }]} /></ViewHeader>
      {tab === 'lens' ? <ChangeLens /> : <GitPanel />}
    </div>
  )
}
export const _m = Markdown
export const _r = RotateCcw
