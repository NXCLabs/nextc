import React, { useState } from 'react'
import { ArrowRight, FolderOpen, FolderPlus, ShieldCheck, History, GitCompareArrows, X, KeyRound, Check } from 'lucide-react'
import { useStore } from '../store'
import { Btn, LogoMark } from '../components/ui'
import { ago } from '../lib/format'

export function Welcome() {
  const { workspaces, openWorkspaceDialog, createWorkspace, selectWorkspace, removeWorkspace, settings, setView, wsId } = useStore()
  const [naming, setNaming] = useState(false); const [name, setName] = useState('')
  const model = useStore(st => st.model)
  const ready = !!model
  return (
    <div className="welcome">
      <div className="welcome-inner">
        <LogoMark size={52} className="hero-logo" />
        <h1>Let’s build</h1>
        <p className="welcome-lead">Your next move in development. NextC works inside your real project: it reads code, edits files, runs commands and verifies the result, and asks before anything risky.</p>
        <div className="welcome-actions">
          <Btn variant="primary" size="md" icon={<FolderOpen size={15} />} onClick={() => void openWorkspaceDialog()}>Open project</Btn>
          {naming ? <div className="inline-form"><input autoFocus placeholder="Project name" value={name} onChange={e => setName(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && name.trim()) { void createWorkspace(name.trim()); setNaming(false); setName('') } if (e.key === 'Escape') setNaming(false) }} /><Btn size="md" disabled={!name.trim()} onClick={() => { void createWorkspace(name.trim()); setNaming(false); setName('') }}>Choose folder</Btn></div>
            : <Btn size="md" icon={<FolderPlus size={15} />} onClick={() => setNaming(true)}>New project</Btn>}
          {wsId && <Btn size="md" variant="ghost" onClick={() => setView('workspace')}>Back to workspace <ArrowRight size={14} /></Btn>}
        </div>
        <div className={`setup ${ready ? 'ok' : ''}`}>
          {ready ? <><Check size={14} /><span>Model: <b>{model!.model}</b></span><button className="link" onClick={() => setView('settings')}>Change</button></> : <><KeyRound size={14} /><span>No model yet. Add Anthropic, OpenAI, Gemini, an OpenAI-compatible server or local Ollama.</span><button className="link" onClick={() => setView('settings')}>Set up</button></>}
        </div>
        {workspaces.length > 0 && <>
          <div className="welcome-section">Recent projects</div>
          <div className="recent">{workspaces.slice(0, 8).map(w => (
            <div key={w.id} className={`recent-row ${w.exists ? '' : 'missing'}`} onClick={() => w.exists && void selectWorkspace(w.id)}>
              <FolderOpen size={15} /><div className="recent-main"><div className="recent-name">{w.name}</div><div className="recent-path">{w.path}{w.exists ? '' : ' · folder not found'}</div></div><span className="muted small">{ago(w.lastOpened)}</span>
              <button className="icon-btn" title="Remove from list" onClick={e => { e.stopPropagation(); void removeWorkspace(w.id) }}><X size={13} /></button>
            </div>))}</div>
        </>}
        <div className="principles">
          <div><ShieldCheck size={15} /><b>Asks first</b><span>Edits and commands wait for your approval.</span></div>
          <div><GitCompareArrows size={15} /><b>Every change reviewable</b><span>Checkpointed diffs you can accept or reject.</span></div>
          <div><History size={15} /><b>Nothing hidden</b><span>Replay shows every command and decision.</span></div>
        </div>
      </div>
    </div>
  )
}
