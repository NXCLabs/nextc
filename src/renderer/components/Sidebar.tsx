import React, { useEffect, useMemo, useState } from 'react'
import {
  AlertCircle,
  Bot,
  Circle,
  CircleDot,
  Folder,
  FolderClosed,
  FolderOpen,
  FolderPlus,
  GitCompareArrows,
  Home,
  Search,
  Settings,
  SquarePen,
  Trash2,
  Workflow,
  Bookmark,
} from 'lucide-react'
import { api } from '../api'
import { useStore, type View } from '../store'
import { Spinner } from './ui'
import { ago, keyLabel } from '../lib/format'
import { ROLE_LABEL } from '../lib/roles'


type SavedTask = {
  id: string
  title: string
  prompt: string
  mode: 'ask' | 'agent' | 'plan' | 'flow'
  createdAt: number
}

export function Sidebar() {
  const {
    view,
    setView,
    sessions,
    sessionId,
    openSession,
    newSession,
    deleteSession,
    changes,
    activity,
    settings,
    filesTick,
    wsId,
    workspaces,
    selectWorkspace,
    openWorkspaceDialog,
    insertIntoComposer,
    setMode,
    setWorkbenchChatOpen,
    workbenchExplorerOpen,
    setWorkbenchExplorerOpen,
  } = useStore()

  const running = useStore(s => s.running)
  const [tasks, setTasks] = useState<SavedTask[]>([])
  const [q, setQ] = useState('')
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({})

  useEffect(() => {
    if (wsId) api.listSavedTasks(wsId).then(setTasks).catch(() => {})
    else setTasks([])
  }, [wsId, filesTick])

  const shown = useMemo(
    () => sessions.filter(s => !q.trim() || s.title.toLowerCase().includes(q.trim().toLowerCase())),
    [sessions, q]
  )

  const mineActive = activity.filter(a => a.workspaceId === wsId).length

  return (
    <aside className="sidebar">
      <nav className="side-top" aria-label="Primary navigation">
        <button
          className={`side-item ${view === 'welcome' ? 'active' : ''}`}
          onClick={() => setView('welcome')}
        >
          <Home size={15} />
          <span className="grow-text">Home</span>
        </button>

        <button
          className="side-item"
          onClick={() => {
            setWorkbenchChatOpen(true)
            void newSession()
          }}
          disabled={!wsId}
        >
          <SquarePen size={15} />
          <span className="grow-text">New session</span>
          {settings && <kbd className="kbd">{keyLabel(settings.shortcuts.newSession)}</kbd>}
        </button>

        <button
          className={`side-item ${view === 'flow' ? 'active' : ''}`}
          disabled={!wsId}
          onClick={() => setView('flow')}
        >
          <Workflow size={15} />
          <span className="grow-text">Autopilot</span>
        </button>

        <button
          className={`side-item ${view === 'agents' ? 'active' : ''}`}
          disabled={!wsId}
          onClick={() => setView('agents')}
        >
          <Bot size={15} />
          <span className="grow-text">Agents</span>
          {mineActive > 0 && <span className="side-badge">{mineActive}</span>}
        </button>
      </nav>


      <div className="side-search">
        <Search size={13} />
        <input
          placeholder="Search sessions"
          value={q}
          onChange={e => setQ(e.target.value)}
        />
      </div>

      <div className="side-title">
        <span>Sessions</span>
        <button
          className="side-title-btn"
          title="Open a project folder"
          aria-label="Open a project folder"
          onClick={() => void openWorkspaceDialog()}
        >
          <FolderPlus size={14} />
        </button>
      </div>

      <div className="side-scroll">
        {workspaces
          .filter(w => w.exists || w.id === wsId)
          .map(w => {
            const active = w.id === wsId
            const open = active && !collapsed[w.id]

            return (
              <div key={w.id} className="proj">
                <button
                  className={`proj-row ${active ? 'active' : ''}`}
                  onClick={() => {
                    if (active) setCollapsed({ ...collapsed, [w.id]: !collapsed[w.id] })
                    else void selectWorkspace(w.id)
                  }}
                  title={w.path}
                >
                  {open ? <FolderOpen size={15} /> : <FolderClosed size={15} />}
                  <span className="grow-text">{w.name}</span>
                </button>

                {open && (
                  <>
                    {shown.length === 0 && (
                      <div className="session-empty">
                        {q ? 'No matching sessions' : 'No sessions yet'}
                      </div>
                    )}

                    {shown.slice(0, 60).map(s => {
                      const isRun = running[s.id] || s.status === 'running'
                      return (
                        <div
                          key={s.id}
                          className={`session ${
                            s.id === sessionId && view === 'workspace' ? 'active' : ''
                          }`}
                          onClick={() => void openSession(s.id)}
                        >
                          <span className="session-ico">
                            {isRun ? (
                              <Spinner size={14} />
                            ) : s.status === 'waiting' ? (
                              <Circle size={14} strokeWidth={1.5} />
                            ) : s.status === 'error' ? (
                              <AlertCircle size={14} strokeWidth={1.5} />
                            ) : s.id === sessionId && view === 'workspace' ? (
                              <CircleDot size={14} strokeWidth={1.5} style={{ color: 'var(--blue)' }} />
                            ) : s.kind === 'flow' ? (
                              <Workflow size={14} strokeWidth={1.5} />
                            ) : s.kind === 'agent-task' ? (
                              <Bot size={14} strokeWidth={1.5} />
                            ) : null}
                          </span>

                          <span className="session-title">
                            {s.kind === 'agent-task' ? (
                              <span className="muted">{ROLE_LABEL[s.role]} · </span>
                            ) : null}
                            {s.title}
                          </span>

                          <span className="session-time">
                            {ago(s.updatedAt).replace(' ago', '')}
                          </span>

                          <button
                            className="session-del"
                            title="Delete session"
                            onClick={e => {
                              e.stopPropagation()
                              if (!isRun) void deleteSession(s.id)
                            }}
                          >
                            <Trash2 size={12} />
                          </button>
                        </div>
                      )
                    })}

                    {tasks.length > 0 && <div className="session-sub">Saved tasks</div>}

                    {tasks.map(t => (
                      <div
                        key={t.id}
                        className="session"
                        title={t.prompt}
                        onClick={() => {
                          setMode(t.mode)
                          insertIntoComposer(t.prompt)
                        }}
                      >
                        <span className="session-ico">
                          <Bookmark size={11} />
                        </span>
                        <span className="session-title">{t.title}</span>
                        <button
                          className="session-del"
                          title="Delete"
                          onClick={e => {
                            e.stopPropagation()
                            void api
                              .deleteSavedTask(wsId!, t.id)
                              .then(() => api.listSavedTasks(wsId!).then(setTasks))
                          }}
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>
                    ))}
                  </>
                )}
              </div>
            )
          })}

        {workspaces.length === 0 && <div className="session-empty">Open a folder to begin</div>}
      </div>

      <div className="sidebar-foot">
        <button
          className={`side-item ${view === 'settings' ? 'active' : ''}`}
          onClick={() => setView('settings')}
        >
          <Settings size={15} />
          <span className="grow-text">Settings</span>
        </button>
      </div>
    </aside>
  )
}
