import React from 'react'
import { Cpu, FolderOpen, GitCompareArrows, PencilLine, ShieldAlert, ShieldCheck } from 'lucide-react'
import { api } from '../api'
import { useStore, useWorkspace } from '../store'
import { Spinner } from './ui'
import { BranchChip } from './ProjectMenu'

export function StatusBar() {
  const ws = useWorkspace(); const { git, changes, activity, model, setView, refreshWorkspaces, wsId } = useStore()
  const run = activity.filter(a => a.workspaceId === wsId).length
  if (!ws) return <footer className="statusbar"><span>NextC</span></footer>
  return (
    <footer className="statusbar">
      <span className="sb-item static"><FolderOpen size={12} />{ws.name}</span>
      <BranchChip compact />
      {git?.isRepo && git.files.length > 0 && <button className="sb-item" title="Uncommitted changes" onClick={() => setView('changes')}><PencilLine size={12} />{git.files.length}</button>}
      {changes.length > 0 && <button className="sb-item" title="Agent changes waiting for review" onClick={() => setView('changes')}><GitCompareArrows size={12} />{changes.length} to review</button>}
      {run > 0 && <button className="sb-item" onClick={() => setView('agents')}><Spinner size={11} />{run} running</button>}
      <span className="grow" />
      <button className="sb-item" title={ws.trusted ? 'Trusted workspace: repository instructions are used' : 'Not trusted: repository instruction files are ignored. Click to trust.'} onClick={async () => { await api.setWorkspaceTrust(ws.id, !ws.trusted); await refreshWorkspaces() }}>{ws.trusted ? <ShieldCheck size={12} /> : <ShieldAlert size={12} className="st-warn" />}{ws.trusted ? 'Trusted' : 'Not trusted'}</button>
      <button className="sb-item" title="Model" onClick={() => setView('settings')}><Cpu size={12} />{model ? model.model : 'No model'}</button>
      <span className="sb-item static">Local</span>
    </footer>
  )
}
