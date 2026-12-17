
import React, { useState } from 'react'
import {
  ShieldAlert,
  FolderTree,
  GitCompareArrows,
  SquareTerminal,
  CircleDot
} from 'lucide-react'

import { api } from '../api'
import { useSession, useStore, useWorkspace } from '../store'
import { MessageList, TaskList } from '../components/Chat'
import { Composer } from '../components/Composer'
import { ApprovalDock } from '../components/ApprovalDock'
import { Btn } from '../components/ui'

export function WorkspaceView() {
  const ws = useWorkspace()
  const session = useSession()

  const refresh = useStore(s => s.refreshWorkspaces)
  const setView = useStore(s => s.setView)
  const terminalOpen = useStore(s => s.terminalOpen)
  const toggleTerminal = useStore(s => s.toggleTerminal)
  const changes = useStore(s => s.changes)
  const running = useStore(s =>
    session ? !!s.running[session.id] : false
  )

  const [hide, setHide] = useState(false)
  const tasks = session && session.kind !== 'flow' ? session.tasks : []

  if (!ws) return null

  return (
    <div className="chat workspace-chat">

      <div className="workspace-contextbar">
        <div className="workspace-context">
          <span className="workspace-project">
            {ws.name}
          </span>

          <span className="workspace-context-separator">/</span>

          <span className="workspace-session">
            {session?.title || 'New session'}
          </span>
        </div>

        <div className="workspace-tools">
          <button
            type="button"
            className="workspace-tool"
            onClick={() => setView('explorer')}
            title="Open file explorer"
          >
            <FolderTree size={14} />
            <span>Files</span>
          </button>

          <button
            type="button"
            className="workspace-tool"
            onClick={() => setView('changes')}
            title="Review project changes"
          >
            <GitCompareArrows size={14} />
            <span>Changes</span>
            {changes.length > 0 && (
              <span className="workspace-tool-count">
                {changes.length}
              </span>
            )}
          </button>

          <button
            type="button"
            className={`workspace-tool ${terminalOpen ? 'active' : ''}`}
            onClick={toggleTerminal}
            title="Toggle terminal"
          >
            <SquareTerminal size={14} />
            <span>Terminal</span>
          </button>

        </div>
      </div>

      {!ws.trusted && !hide && (
        <div className="banner">
          <ShieldAlert size={15} />

          <span>
            <b>Workspace not trusted.</b>
            {' '}
            Repository instruction files are ignored until you trust this folder.
          </span>

          <Btn
            size="sm"
            onClick={async () => {
              try {
                await api.setWorkspaceTrust(ws.id, true)
                await refresh()
              } catch {
                useStore.getState().toast(
                  'Could not trust this workspace.',
                  'error'
                )
              }
            }}
          >
            Trust workspace
          </Btn>

          <button
            type="button"
            className="link"
            onClick={() => setHide(true)}
          >
            Not now
          </button>
        </div>
      )}

      {tasks.length > 0 && (
        <div className="workspace-progress">
          <TaskList tasks={tasks} />
        </div>
      )}

      <div className="workspace-conversation">
        <MessageList />
      </div>

      <div className="chat-foot workspace-composer">
        <ApprovalDock />
        <Composer />
        <div className={`workspace-run-status ${running ? 'running' : ''}`}>
          <CircleDot size={11} strokeWidth={1.5} />
          {running ? 'Agent working' : 'Ready'}
        </div>
      </div>

    </div>
  )
}
