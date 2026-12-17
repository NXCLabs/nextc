import React, { useEffect, useRef, useState } from 'react'
import { PanelLeft, PanelRight, SquareTerminal, X, Check, AlertCircle, FileText, FolderOpen, Search } from 'lucide-react'
import type { AgentMode } from '@shared/types'
import { api } from './api'
import { useStore, useWorkspace, type View } from './store'
import { Sidebar } from './components/Sidebar'
import { RightPanel } from './components/RightPanel'
import { TerminalDrawer } from './components/TerminalDrawer'
import { ApprovalDock } from './components/ApprovalDock'
import { LogoMark, Spinner } from './components/ui'
import { Welcome } from './views/Welcome'
import { WorkbenchView } from './views/WorkbenchView'
import { FlowView } from './views/FlowView'
import { AgentsView } from './views/AgentsView'
import { MemoryView } from './views/MemoryView'
import { SettingsView } from './views/SettingsView'
import { SetupView } from './views/SetupView'
import { matchKey, keyLabel } from './lib/format'

const TITLES: Partial<Record<View, string>> = {
  welcome: 'Projects',
  workspace: 'Session',
  flow: 'Autopilot',
  agents: 'Agents',
  map: 'Context map',
  health: 'Project health',
  replay: 'Replay',
  memory: 'Project memory',
  settings: 'Settings',
}

const MODE_ORDER: AgentMode[] = ['ask', 'agent', 'plan', 'flow']

interface TopMenuItem {
  label: string
  onSelect: () => void
  shortcut?: string
  disabled?: boolean
}

function TopMenu({ label, items }: { label: string; items: TopMenuItem[] }) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const closeOutside = (event: PointerEvent) => {
      if (event.target instanceof Node && !ref.current?.contains(event.target)) {
        setOpen(false)
      }
    }
    document.addEventListener('pointerdown', closeOutside)
    return () => document.removeEventListener('pointerdown', closeOutside)
  }, [open])

  return (
    <div className="tb-menu" ref={ref}>
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen(value => !value)}
      >
        {label}
      </button>
      {open && (
        <div className="popover tb-menu-pop" role="menu">
          {items.map(item => (
            <button
              key={item.label}
              type="button"
              className="popover-item tb-menu-item"
              role="menuitem"
              disabled={item.disabled}
              onClick={() => {
                setOpen(false)
                item.onSelect()
              }}
            >
              <span>{item.label}</span>
              {item.shortcut && <kbd>{item.shortcut}</kbd>}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

function QuickOpen({ onClose }: { onClose: () => void }) {
  const ws = useWorkspace()
  const openFile = useStore(s => s.openFile)
  const [q, setQ] = useState('')
  const [items, setItems] = useState<string[]>([])
  const [i, setI] = useState(0)

  useEffect(() => {
    if (!ws) return
    let dead = false
    const t = setTimeout(
      () =>
        api.searchFiles(ws.id, q).then(r => {
          if (!dead) {
            setItems(r.slice(0, 12))
            setI(0)
          }
        }),
      60
    )
    return () => {
      dead = true
      clearTimeout(t)
    }
  }, [q, ws?.id])

  const go = (p: string) => {
    openFile(p)
    useStore.getState().setView('workspace')
    useStore.getState().setRight(true, 'code')
    onClose()
  }


  return (
    <div className="overlay" onMouseDown={onClose}>
      <div className="quick" onMouseDown={e => e.stopPropagation()}>
        <input
          autoFocus
          placeholder="Go to file…"
          value={q}
          onChange={e => setQ(e.target.value)}
          onKeyDown={e => {
            if (e.key === 'Escape') onClose()
            if (e.key === 'ArrowDown') {
              e.preventDefault()
              setI(Math.min(items.length - 1, i + 1))
            }
            if (e.key === 'ArrowUp') {
              e.preventDefault()
              setI(Math.max(0, i - 1))
            }
            if (e.key === 'Enter' && items[i]) go(items[i])
          }}
        />
        <div className="quick-list">
          {items.map((p, k) => (
            <button
              key={p}
              className={`popover-item ${k === i ? 'sel' : ''}`}
              onMouseEnter={() => setI(k)}
              onClick={() => go(p)}
            >
              <FileText size={13} />
              <span>{p}</span>
            </button>
          ))}
          {items.length === 0 && <div className="popover-empty">No matching files</div>}
        </div>
      </div>
    </div>
  )
}

export function App() {
  const s = useStore()
  const ws = useWorkspace()
  const [quick, setQuick] = useState(false)
  const [rightWidth, setRightWidth] = useState(() => {
    const saved = Number(localStorage.getItem('nextc.rightWidth'))
    return Number.isFinite(saved) && saved >= 300 ? saved : 400
  })

  const rightResizeRef = useRef<{ pointerId: number; left: number; right: number } | null>(null)

  const startRightResize = (event: React.PointerEvent<HTMLDivElement>) => {
    const bounds = event.currentTarget.parentElement?.getBoundingClientRect()
    if (!bounds) return
    rightResizeRef.current = { pointerId: event.pointerId, left: bounds.left, right: bounds.right }
    event.currentTarget.setPointerCapture(event.pointerId)
    event.preventDefault()
  }

  const moveRightResize = (event: React.PointerEvent<HTMLDivElement>) => {
    const bounds = rightResizeRef.current
    if (!bounds || bounds.pointerId !== event.pointerId) return
    const maximum = Math.max(300, Math.min(900, (bounds.right - bounds.left) * 0.65))
    setRightWidth(Math.round(Math.min(maximum, Math.max(300, bounds.right - event.clientX))))
  }

  const finishRightResize = (event: React.PointerEvent<HTMLDivElement>) => {
    if (rightResizeRef.current?.pointerId !== event.pointerId) return
    rightResizeRef.current = null
    try {
      localStorage.setItem('nextc.rightWidth', String(rightWidth))
    } catch {
      useStore.getState().toast('Could not save the side view width.', 'error')
    }
  }

  const resizeRightWithKeyboard = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
    event.preventDefault()
    setRightWidth(width => {
      const direction = event.key === 'ArrowLeft' ? 24 : -24
      const next = Math.max(300, Math.min(900, width + direction))
      try {
        localStorage.setItem('nextc.rightWidth', String(next))
      } catch {
        useStore.getState().toast('Could not save the side view width.', 'error')
      }
      return next
    })
  }

  useEffect(() => {
    void s.init()
  }, [])

  useEffect(() => {
    document.body.dataset.platform = window.nextc.platform
  }, [])

  useEffect(() => {
    if (!s.settings) return
    const appearance = s.settings.appearance
    const root = document.documentElement
    const supportedThemes = ['forest', 'ember', 'sepia', 'graphite', 'obsidian']
    root.dataset.theme = supportedThemes.includes(appearance.theme) ? appearance.theme : 'forest'
    root.style.setProperty('--scale', String(appearance.fontScale))
    root.dataset.reduceMotion = appearance.reduceMotion ? '1' : '0'
  }, [s.settings?.appearance])

  const st = useRef(s)
  st.current = s

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      const {
        settings,
        setView,
        newSession,
        toggleTerminal,
        setRight,
        rightOpen,
        mode,
        setMode,
        cancel,
        sessionId,
        running,
        wsId,
        toggleSidebar,
      } = st.current
      if (!settings || !wsId) return
      const sc = settings.shortcuts
      if (matchKey(e, sc.newSession)) {
        e.preventDefault()
        void newSession()
      } else if (matchKey(e, sc.focusComposer)) {
        e.preventDefault()
        setView('workspace')
        setTimeout(() => document.getElementById('composer')?.focus(), 30)
      } else if (matchKey(e, sc.toggleRightPanel)) {
        e.preventDefault()
        if (st.current.view !== 'workspace') setRight(!rightOpen)
      } else if (matchKey(e, sc.toggleSidebar || 'Mod+B')) {
        e.preventDefault()
        toggleSidebar()
      } else if (matchKey(e, sc.toggleTerminal)) {
        e.preventDefault()
        toggleTerminal()
      } else if (matchKey(e, sc.quickOpen)) {
        e.preventDefault()
        setQuick(true)
      } else if (matchKey(e, sc.openSettings)) {
        e.preventDefault()
        setView('settings')
      } else if (matchKey(e, sc.stopRun)) {
        if (sessionId && running[sessionId]) {
          e.preventDefault()
          void cancel()
        }
      } else if (matchKey(e, sc.cycleMode) && (e.target as HTMLElement)?.id === 'composer') {
        e.preventDefault()
        setMode(MODE_ORDER[(MODE_ORDER.indexOf(mode) + 1) % MODE_ORDER.length])
      }
    }
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [])

  if (!s.ready || !s.settings) {
    return (
      <div className="boot">
        <Spinner size={20} />
      </div>
    )
  }

  const inWs = !!ws && s.view !== 'welcome'
  const showRight = inWs && s.rightOpen && s.view !== 'workspace'
  const isFirstRun = !s.settings.onboardingDone && s.view === 'welcome'
  const title = isFirstRun
    ? 'Set up NextC'
    : s.view === 'settings'
      ? 'Settings'
      : !ws || s.view === 'welcome'
        ? 'Projects'
        : s.view === 'workspace'
          ? s.sessions.find(x => x.id === s.sessionId)?.title || 'New session'
          : TITLES[s.view] || 'NextC'

  const sc = s.settings.shortcuts

  const menus: { label: string; items: TopMenuItem[] }[] = [
    {
      label: 'File',
      items: [
        { label: 'New session', shortcut: keyLabel(sc.newSession), disabled: !ws, onSelect: () => void createTopbarSession() },
        { label: 'Open folder…', onSelect: () => void s.openWorkspaceDialog() },
        { label: 'Home', onSelect: () => s.setView('welcome') },
        { label: 'Settings', onSelect: () => s.setView('settings') },
      ],
    },
    {
      label: 'Edit',
      items: [
        { label: 'Search files…', shortcut: keyLabel(sc.quickOpen), disabled: !ws, onSelect: () => setQuick(true) },
        {
          label: 'Focus chat',
          shortcut: keyLabel(sc.focusComposer),
          disabled: !ws,
          onSelect: () => {
            s.setView('workspace')
            setTimeout(() => document.getElementById('composer')?.focus(), 30)
          },
        },
      ],
    },
    {
      label: 'View',
      items: [
        { label: 'Toggle sidebar', shortcut: keyLabel(sc.toggleSidebar || 'Mod+B'), onSelect: s.toggleSidebar },
        { label: 'Toggle terminal', shortcut: keyLabel(sc.toggleTerminal), disabled: !ws, onSelect: s.toggleTerminal },
        {
          label: s.view === 'workspace' ? 'Agent panel (always open)' : 'Toggle side panel',
          shortcut: s.view === 'workspace' ? undefined : keyLabel(sc.toggleRightPanel),
          disabled: !ws || s.view === 'workspace',
          onSelect: () => s.setRight(!s.rightOpen),
        },
        { label: 'Browser preview', disabled: !ws, onSelect: () => s.setRight(true, 'browser') },
        { label: 'Editor', disabled: !ws, onSelect: () => s.setRight(true, 'code') },
      ],
    },
    {
      label: 'Help',
      items: [
        { label: 'Keyboard shortcuts', onSelect: () => s.setView('settings') },
        { label: 'About NextC', onSelect: () => s.setView('settings') },
      ],
    },
  ]

  return (
    <div className="shell">
      <header className="titlebar">
        <div className="tb-left">
          <button className="tb-logo" title="NextC home" onClick={() => s.setView('welcome')}>
            <LogoMark size={20} />
          </button>
          <nav className="tb-menus" aria-label="Application menu" role="menubar">
            {menus.map(menu => (
              <TopMenu key={menu.label} {...menu} />
            ))}
          </nav>
          <button
            className="tb-btn"
            title={`Toggle sidebar (${keyLabel(sc.toggleSidebar || 'Mod+B')})`}
            aria-label="Toggle sidebar"
            onClick={s.toggleSidebar}
          >
            <PanelLeft size={15} />
          </button>
        </div>
        <div className="tb-center">
          <button
            className="tb-search"
            onClick={() => ws && setQuick(true)}
            disabled={!ws}
            title={`Search files (${keyLabel(sc.quickOpen)})`}
          >
            <Search size={14} />
            <span>Search files</span>
            <kbd>{keyLabel(sc.quickOpen)}</kbd>
          </button>
        </div>
        <div className="tb-right">
          {ws && (
            <div className="tb-context" title={ws.path}>
              <FolderOpen size={13} />
              <span className="tb-context-project">{ws.name}</span>
              <span className="tb-context-separator">/</span>
              <span className="tb-context-title">{title}</span>
            </div>
          )}
        </div>
      </header>

      <div className="body">
        {s.sidebarOpen && !isFirstRun && <Sidebar />}
        <main className="main">
          <section className="panel">
            {s.view !== 'workspace' && s.view !== 'flow' && (
              <div className="panel-head">
                <div className="panel-title" title={title}>
                  {title}
                </div>
                <div className="panel-actions">
                  {inWs && (
                    <>
                      <button
                        className={`ph-btn ${s.terminalOpen ? 'active' : ''}`}
                        title={`Terminal (${keyLabel(sc.toggleTerminal)})`}
                        onClick={s.toggleTerminal}
                      >
                        <SquareTerminal size={14} />
                      </button>
                      <button
                        className={`ph-btn ${s.rightOpen ? 'active' : ''}`}
                        title={`Side panel (${keyLabel(sc.toggleRightPanel)})`}
                        onClick={() => s.setRight(!s.rightOpen)}
                      >
                        <PanelRight size={14} />
                      </button>
                    </>
                  )}
                </div>
              </div>
            )}
            <div className={`main-content ${s.view === 'workspace' ? 'main-content-workbench' : ''}`}>
              {s.view === 'workspace' ? (
                <WorkbenchView
                  chatWidth={rightWidth}
                  onResizeStart={startRightResize}
                  onResizeMove={moveRightResize}
                  onResizeEnd={finishRightResize}
                  onResizeKeyDown={resizeRightWithKeyboard}
                />
              ) : isFirstRun ? (
                <SetupView />
              ) : s.view === 'welcome' || (!ws && s.view !== 'settings') ? (
                <Welcome />
              ) : s.view === 'flow' ? (
                <FlowView />
              ) : s.view === 'agents' ? (
                <AgentsView />
              ) : s.view === 'memory' ? (
                <MemoryView />
              ) : null}

              {s.view === 'settings' && <SettingsView />}
              {s.terminalOpen && inWs && <TerminalDrawer />}
            </div>
          </section>
        </main>

        {showRight && (
          <>
            <div
              className="right-resize"
              role="separator"
              aria-label="Resize side view"
              aria-orientation="vertical"
              aria-valuenow={rightWidth}
              aria-valuemin={300}
              aria-valuemax={900}
              tabIndex={0}
              onPointerDown={startRightResize}
              onPointerMove={moveRightResize}
              onPointerUp={finishRightResize}
              onPointerCancel={finishRightResize}
              onKeyDown={resizeRightWithKeyboard}
            />
            <RightPanel width={rightWidth} />
          </>
        )}
      </div>

      {s.view !== 'workspace' && <ApprovalDock floating />}
      {quick && <QuickOpen onClose={() => setQuick(false)} />}

      <div className="toasts">
        {s.toasts.map(t => (
          <div key={t.id} className={`toast toast-${t.kind}`}>
            {t.kind === 'ok' ? <Check size={14} /> : t.kind === 'error' ? <AlertCircle size={14} /> : null}
            <span>{t.text}</span>
            <button onClick={() => useStore.setState(x => ({ toasts: x.toasts.filter(y => y.id !== t.id) }))}>
              <X size={12} />
            </button>
          </div>
        ))}
      </div>
    </div>
  )
}

const createTopbarSession = async () => {
  const store = useStore.getState()
  if (!store.wsId) {
    store.toast('Open a project before creating a session.', 'error')
    return
  }
  try {
    await store.newSession()
    const updated = useStore.getState()
    if (updated.sessionId) {
      updated.setView('workspace')
    }
  } catch (error) {
    useStore.getState().toast(
      error instanceof Error ? error.message : 'Could not create a session.',
      'error'
    )
  }
}
