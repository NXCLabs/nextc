import React, { useEffect, useRef, useState } from 'react'
import { PanelLeft, PanelRight, SquareTerminal, X, Check, AlertCircle, FileText, Search, GitCompareArrows } from 'lucide-react'
import type { AgentMode } from '@shared/types'
import { api } from './api'
import { useStore, useWorkspace, type View } from './store'
import { Sidebar } from './components/Sidebar'
import { StatusBar } from './components/StatusBar'
import { RightPanel } from './components/RightPanel'
import { TerminalDrawer } from './components/TerminalDrawer'
import { ApprovalDock } from './components/ApprovalDock'
import { Spinner } from './components/ui'
import { Welcome } from './views/Welcome'
import { WorkspaceView } from './views/WorkspaceView'
import { ExplorerView } from './views/ExplorerView'
import { ChangesView } from './views/ChangesView'
import { FlowView } from './views/FlowView'
import { AgentsView } from './views/AgentsView'
import { MapView } from './views/MapView'
import { HealthView } from './views/HealthView'
import { ReplayView } from './views/ReplayView'
import { MemoryView } from './views/MemoryView'
import { SettingsView } from './views/SettingsView'
import { matchKey, keyLabel } from './lib/format'

const TITLES: Record<View, string> = { welcome: 'Projects', workspace: 'Thread', explorer: 'Explorer', changes: 'Changes', flow: 'Flow', agents: 'Agents', map: 'Context map', health: 'Project health', replay: 'Replay', memory: 'Project memory', settings: 'Settings' }
const MODE_ORDER: AgentMode[] = ['ask', 'agent', 'plan', 'flow']

function QuickOpen({ onClose }: { onClose: () => void }) {
  const ws = useWorkspace(); const openFile = useStore(s => s.openFile); const [q, setQ] = useState(''); const [items, setItems] = useState<string[]>([]); const [i, setI] = useState(0)
  useEffect(() => { if (!ws) return; let dead = false; const t = setTimeout(() => api.searchFiles(ws.id, q).then(r => { if (!dead) { setItems(r.slice(0, 12)); setI(0) } }), 60); return () => { dead = true; clearTimeout(t) } }, [q, ws?.id])
  const go = (p: string) => { openFile(p); onClose() }
  return (
    <div className="overlay" onMouseDown={onClose}>
      <div className="quick" onMouseDown={e => e.stopPropagation()}>
        <input autoFocus placeholder="Go to file…" value={q} onChange={e => setQ(e.target.value)} onKeyDown={e => { if (e.key === 'Escape') onClose(); if (e.key === 'ArrowDown') { e.preventDefault(); setI(Math.min(items.length - 1, i + 1)) } if (e.key === 'ArrowUp') { e.preventDefault(); setI(Math.max(0, i - 1)) } if (e.key === 'Enter' && items[i]) go(items[i]) }} />
        <div className="quick-list">{items.map((p, k) => <button key={p} className={`popover-item ${k === i ? 'sel' : ''}`} onMouseEnter={() => setI(k)} onClick={() => go(p)}><FileText size={13} /><span>{p}</span></button>)}{items.length === 0 && <div className="popover-empty">No matching files</div>}</div>
      </div>
    </div>
  )
}

export function App() {
  const s = useStore(); const ws = useWorkspace()
  const [quick, setQuick] = useState(false)
  useEffect(() => { void s.init() }, [])
  useEffect(() => { document.body.dataset.platform = window.nextc.platform }, [])
  useEffect(() => {
    if (!s.settings) return
    const a = s.settings.appearance; const r = document.documentElement
    r.style.setProperty('--accent', a.accent); r.style.setProperty('--scale', String(a.fontScale)); r.dataset.reduceMotion = a.reduceMotion ? '1' : '0'
  }, [s.settings?.appearance])
  const st = useRef(s); st.current = s
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      const { settings, setView, newSession, toggleTerminal, setRight, rightOpen, mode, setMode, cancel, sessionId, running, wsId, toggleSidebar } = st.current; if (!settings || !wsId) return
      const sc = settings.shortcuts
      if (matchKey(e, sc.newSession)) { e.preventDefault(); void newSession() }
      else if (matchKey(e, sc.focusComposer)) { e.preventDefault(); setView('workspace'); setTimeout(() => document.getElementById('composer')?.focus(), 30) }
      else if (matchKey(e, sc.toggleRightPanel)) { e.preventDefault(); setRight(!rightOpen) }
      else if (matchKey(e, sc.toggleSidebar || 'Mod+B')) { e.preventDefault(); toggleSidebar() }
      else if (matchKey(e, sc.toggleTerminal)) { e.preventDefault(); toggleTerminal() }
      else if (matchKey(e, sc.quickOpen)) { e.preventDefault(); setQuick(true) }
      else if (matchKey(e, sc.openSettings)) { e.preventDefault(); setView('settings') }
      else if (matchKey(e, sc.stopRun)) { if (sessionId && running[sessionId]) { e.preventDefault(); void cancel() } }
      else if (matchKey(e, sc.cycleMode) && (e.target as HTMLElement)?.id === 'composer') { e.preventDefault(); setMode(MODE_ORDER[(MODE_ORDER.indexOf(mode) + 1) % MODE_ORDER.length]) }
    }
    window.addEventListener('keydown', h); return () => window.removeEventListener('keydown', h)
  }, [])
  if (!s.ready) return <div className="boot"><Spinner size={20} /></div>
  const inWs = !!ws && s.view !== 'welcome'
  const showRight = inWs && s.rightOpen && ['workspace', 'explorer'].includes(s.view)
  const title = !ws || s.view === 'welcome' ? 'Projects' : s.view === 'workspace' ? s.sessions.find(x => x.id === s.sessionId)?.title || 'New thread' : TITLES[s.view]
  const sc = s.settings!.shortcuts
  return (
    <div className="shell">
      <header className="titlebar">
        <div className="tb-left"><button className="tb-btn" title={`Toggle sidebar (${keyLabel(sc.toggleSidebar || 'Mod+B')})`} onClick={s.toggleSidebar}><PanelLeft size={15} /></button></div>
        <button className="tb-search" onClick={() => ws && setQuick(true)} disabled={!ws} title={`Go to file (${keyLabel(sc.quickOpen)})`}><Search size={13} /><span>{ws?.name || 'NextC'}</span></button>
        <div className="tb-right" />
      </header>
      <div className="body">
        {s.sidebarOpen && <Sidebar />}
        <main className="main">
          <section className="panel">
            <div className="panel-head">
              <div className="panel-title" title={title}>{title}</div>
              <div className="panel-actions">
                {inWs && <>
                  <button className={`ph-btn ${s.view === 'changes' ? 'active' : ''}`} title="Review changes" onClick={() => s.setView('changes')}><GitCompareArrows size={14} />{s.changes.length > 0 && <span className="ph-badge">{s.changes.length}</span>}</button>
                  <button className={`ph-btn ${s.terminalOpen ? 'active' : ''}`} title={`Terminal (${keyLabel(sc.toggleTerminal)})`} onClick={s.toggleTerminal}><SquareTerminal size={14} /></button>
                  <button className={`ph-btn ${s.rightOpen ? 'active' : ''}`} title={`Side panel (${keyLabel(sc.toggleRightPanel)})`} onClick={() => s.setRight(!s.rightOpen)}><PanelRight size={14} /></button>
                </>}
              </div>
            </div>
            <div className="main-content">
              {s.view === 'welcome' || !ws ? <Welcome /> : s.view === 'workspace' ? <WorkspaceView /> : s.view === 'explorer' ? <ExplorerView /> : s.view === 'changes' ? <ChangesView /> : s.view === 'flow' ? <FlowView /> : s.view === 'agents' ? <AgentsView /> : s.view === 'map' ? <MapView /> : s.view === 'health' ? <HealthView /> : s.view === 'replay' ? <ReplayView /> : s.view === 'memory' ? <MemoryView /> : null}
              {s.view === 'settings' && <SettingsView />}
              {s.terminalOpen && inWs && <TerminalDrawer />}
            </div>
          </section>
          {showRight && <RightPanel />}
        </main>
      </div>
      <StatusBar />
      {s.view !== 'workspace' && <ApprovalDock floating />}
      {quick && <QuickOpen onClose={() => setQuick(false)} />}
      <div className="toasts">{s.toasts.map(t => <div key={t.id} className={`toast toast-${t.kind}`}>{t.kind === 'ok' ? <Check size={14} /> : t.kind === 'error' ? <AlertCircle size={14} /> : null}<span>{t.text}</span><button onClick={() => useStore.setState(x => ({ toasts: x.toasts.filter(y => y.id !== t.id) }))}><X size={12} /></button></div>)}</div>
    </div>
  )
}
