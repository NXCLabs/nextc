import React, { useState } from 'react'
import { AlertTriangle, ShieldCheck, FileWarning, HelpCircle, Workflow, Trash2, Bot } from 'lucide-react'
import { api } from '../api'
import { useStore } from '../store'
import { Btn } from './ui'
import { PatchView } from './DiffView'
import { commandKeyOf } from '../lib/command'
import type { ApprovalDecision, ApprovalRequest } from '@shared/types'

function respond(id: string, decision: ApprovalDecision, text?: string) { void api.resolveApproval({ id, decision, text }) }

function Card({ a }: { a: ApprovalRequest }) {
  const [note, setNote] = useState(''); const [denying, setDenying] = useState(false); const [answer, setAnswer] = useState('')
  const sessions = useStore(s => s.sessions); const cur = useStore(s => s.sessionId); const open = useStore(s => s.openSession)
  const sess = sessions.find(s => s.id === a.sessionId)
  const meta = /[;&|<>`\n\r]|\$\(|\$\{/.test(a.detail)
  const dangerous = a.risk === 'dangerous'
  const icon = a.kind === 'command' ? (dangerous ? <AlertTriangle size={15} /> : <ShieldCheck size={15} />) : a.kind === 'question' ? <HelpCircle size={15} /> : a.kind === 'flow-checkpoint' ? <Workflow size={15} /> : a.kind === 'delete' ? <Trash2 size={15} /> : a.kind === 'mcp' ? <Bot size={15} /> : <FileWarning size={15} />
  return (
    <div className={`approval ${dangerous || a.kind === 'protected-write' ? 'danger' : ''}`} role="alertdialog" aria-label={a.title}>
      <div className="approval-head">
        <span className="approval-icon">{icon}</span><span className="approval-title">{a.title}</span>
        <span className="approval-by">{a.role !== 'default' ? a.role : 'NextC'}{sess && a.sessionId !== cur ? <> · <button className="link" onClick={() => open(a.sessionId)}>{sess.title}</button></> : null}</span>
      </div>
      {a.kind === 'command' && <>
        <pre className="approval-code"><span className="prompt">$ </span>{a.detail}</pre>
        <div className="approval-meta">{a.cwd && a.cwd !== '.' ? `in ${a.cwd} · ` : ''}{a.reason || 'Runs on your machine with your permissions.'}</div>
      </>}
      {(a.kind === 'edit' || a.kind === 'delete' || a.kind === 'protected-write') && <>
        <div className="approval-path">{a.detail}</div>
        {a.reason && <div className="approval-meta">{a.reason}</div>}
        {a.preview && a.kind !== 'delete' && <div className="approval-diff"><PatchView patch={a.preview} path={a.detail} max={40} /></div>}
        {a.kind === 'protected-write' && <div className="approval-meta warn">This file is protected because it may hold secrets or configuration NextC itself relies on.</div>}
      </>}
      {a.kind === 'question' && <>
        <div className="approval-question">{a.detail}</div>
        {a.options && <div className="approval-options">{a.options.map(o => <Btn key={o} size="sm" onClick={() => respond(a.id, 'allow-once', o)}>{o}</Btn>)}</div>}
        <div className="approval-answer"><input value={answer} onChange={e => setAnswer(e.target.value)} placeholder="Type an answer" onKeyDown={e => e.key === 'Enter' && answer.trim() && respond(a.id, 'allow-once', answer.trim())} autoFocus /><Btn size="sm" variant="primary" disabled={!answer.trim()} onClick={() => respond(a.id, 'allow-once', answer.trim())}>Answer</Btn></div>
      </>}
      {a.kind === 'flow-checkpoint' && <pre className="approval-text">{a.detail}</pre>}
      {a.kind === 'mcp' && <>
        <pre className="approval-text">{a.detail || '(No arguments)'}</pre>
        <div className="approval-meta">{a.reason || 'Runs a tool from an enabled local MCP server. Review the arguments before continuing.'}</div>
      </>}
      {denying && <input className="approval-note" autoFocus placeholder="Optional: tell the agent what to do instead" value={note} onChange={e => setNote(e.target.value)} onKeyDown={e => e.key === 'Enter' && respond(a.id, 'deny', note.trim() || undefined)} />}
      {a.kind !== 'question' && (
        <div className="approval-actions">
          <Btn variant="primary" size="sm" onClick={() => respond(a.id, 'allow-once')}>{a.kind === 'command' || a.kind === 'mcp' ? 'Run once' : a.kind === 'flow-checkpoint' ? 'Approve' : a.kind === 'delete' ? 'Delete' : 'Apply'}</Btn>
          {a.kind === 'command' && !dangerous && !meta && <Btn size="sm" onClick={() => respond(a.id, 'allow-session')}>Allow “{commandKeyOf(a.detail)}” this session</Btn>}
          {a.kind === 'command' && a.risk === 'normal' && !meta && <Btn size="sm" variant="quiet" onClick={() => respond(a.id, 'allow-always')}>Always allow in this project</Btn>}
          {a.kind === 'edit' && <Btn size="sm" onClick={() => respond(a.id, 'allow-session')}>Apply & auto-accept edits this session</Btn>}
          {denying ? <Btn size="sm" variant="danger" onClick={() => respond(a.id, 'deny', note.trim() || undefined)}>Send & deny</Btn> : <Btn size="sm" variant="ghost" onClick={() => setDenying(true)}>{a.kind === 'flow-checkpoint' ? 'Pause Autopilot' : 'Deny'}</Btn>}
        </div>
      )}
      {a.kind === 'question' && <div className="approval-actions"><Btn size="sm" variant="ghost" onClick={() => respond(a.id, 'deny')}>Skip</Btn></div>}
    </div>
  )
}

export function ApprovalDock({ floating }: { floating?: boolean }) {
  const approvals = useStore(s => s.approvals)
  if (!approvals.length) return null
  return <div className={`approval-dock ${floating ? 'floating' : ''}`}><Card key={approvals[0].id} a={approvals[0]} />{approvals.length > 1 && <div className="approval-more">{approvals.length - 1} more waiting</div>}</div>
}
