import React, { useState } from 'react'
import { ShieldAlert } from 'lucide-react'
import { api } from '../api'
import { useSession, useStore, useWorkspace } from '../store'
import { MessageList, TaskList } from '../components/Chat'
import { Composer } from '../components/Composer'
import { ApprovalDock } from '../components/ApprovalDock'
import { Btn } from '../components/ui'

export function WorkspaceView() {
  const ws = useWorkspace(); const session = useSession(); const refresh = useStore(s => s.refreshWorkspaces)
  const [hide, setHide] = useState(false)
  if (!ws) return null
  return (
    <div className="chat">
      {!ws.trusted && !hide && <div className="banner"><ShieldAlert size={15} /><span><b>Workspace not trusted.</b> Repository instruction files (AGENTS.md, NEXTC.md, .nextc/instructions.md) are ignored until you trust this folder.</span><Btn size="sm" onClick={async () => { await api.setWorkspaceTrust(ws.id, true); await refresh() }}>Trust workspace</Btn><button className="link" onClick={() => setHide(true)}>Not now</button></div>}
      {session && session.tasks.length > 0 && session.kind !== 'flow' && <div className="chat-tasks"><TaskList tasks={session.tasks} /></div>}
      <MessageList />
      <div className="chat-foot"><ApprovalDock /><Composer /></div>
    </div>
  )
}
