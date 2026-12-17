import fs from 'node:fs'
import path from 'node:path'
import { uid } from '../store/json'
import { createSession, findSession, flushSession, saveSessionSoon, sessionMeta } from '../store/sessions'
import { getPublicSettings, modelSettingsFor } from '../store/settings'
import { getDef } from '../providers/definitions'
import { getWorkspace } from '../store/workspaces'
import { emitAgent } from '../bus'
import { protectionOf, resolveInWorkspace, toRel } from '../security/guard'
import { isBinaryBuffer } from '../project/files'
import { denyAllForSession } from '../security/approvals'
import { runAgent, toProviderMessages } from './engine'
import { estimateTokens } from './context'
import { getRun, registerRun, unregisterRun } from './registry'
import { cancelFlowForSession, startFlow } from './flow'
import { ROLE_INFO } from './roles'
import type { SendOptions } from '../../shared/ipc'
import type { AgentMode, AgentRole, ChatMessage, ModelSelection, Part, ProviderId, Session, SessionMeta } from '../../shared/types'

function resolveModel(session: Session, explicit: ModelSelection | null | undefined, role: AgentRole): ModelSelection | null {
  const s = getPublicSettings()
  return explicit || (role !== 'default' ? s.agents[role]?.model : null) || session.model || s.selection || null
}
function needModelError(session: Session) {
  const m: ChatMessage = { id: uid('m_'), role: 'assistant', parts: [], createdAt: Date.now(), error: 'No model is selected yet. Open the model selector in the composer to connect a provider and pick a model.', errorKind: 'auth' }
  session.messages.push(m); emitAgent({ type: 'message', sessionId: session.id, message: m }); flushSession(session)
}

export function startRun(session: Session, o: { mode: AgentMode; role: AgentRole; model: ModelSelection; label: string; excludeTools?: string[] }): Promise<unknown> {
  const workspace = getWorkspace(session.workspaceId)
  const abort = new AbortController()
  registerRun({ sessionId: session.id, workspaceId: workspace.id, role: o.role, title: o.label.slice(0, 100), startedAt: Date.now(), abort })
  return runAgent({ workspace, session, mode: o.mode, role: o.role, model: o.model, label: o.label, signal: abort.signal, excludeTools: o.excludeTools }).finally(() => unregisterRun(session.id))
}

function buildUserMessage(session: Session, o: SendOptions): ChatMessage {
  const ws = getWorkspace(session.workspaceId)
  const parts: Part[] = [{ type: 'text', text: o.text }]
  let budget = 80_000
  for (const rel of o.mentions || []) {
    try {
      const abs = resolveInWorkspace(ws.path, rel), r = toRel(ws.path, abs)
      if (protectionOf(r) === 'secret') { parts.push({ type: 'text', text: `<mentioned_file path="${r}">[protected file: contents are not shared]</mentioned_file>` }); continue }
      const buf = fs.readFileSync(abs)
      if (isBinaryBuffer(buf)) continue
      const t = buf.toString('utf8').slice(0, Math.min(budget, 40_000)); budget -= t.length
      parts.push({ type: 'text', text: `<mentioned_file path="${r}">\n${t}\n</mentioned_file>` })
    } catch { /* skip unreadable mention */ }
  }
  for (const a of o.attachments || []) {
    if (a.kind === 'image') parts.push({ type: 'image', mediaType: a.mediaType, data: a.data, name: a.name })
    else parts.push({ type: 'text', text: `<attached_file name="${a.name}">\n${Buffer.from(a.data, 'base64').toString('utf8').slice(0, 40_000)}\n</attached_file>` })
  }
  return { id: uid('m_'), role: 'user', parts, createdAt: Date.now() }
}

export async function send(o: SendOptions): Promise<void> {
  const session = findSession(o.sessionId)
  if (!session) throw new Error('Session not found')
  if (getRun(session.id) || session.status === 'running') throw new Error('This session is already running. Stop it first.')
  session.mode = o.mode
  if (o.model) session.model = o.model
  const msg = buildUserMessage(session, o)
  if (session.title === 'New session') session.title = o.text.trim().split('\n')[0].slice(0, 60) || 'New session'
  session.messages.push(msg); emitAgent({ type: 'message', sessionId: session.id, message: msg }); emitAgent({ type: 'session', meta: sessionMeta(session) }); saveSessionSoon(session)
  const model = resolveModel(session, o.model, 'default')
  if (!model) return needModelError(session)
  if (o.mode === 'flow') { void startFlow(getWorkspace(session.workspaceId), session, o.text, model); return }
  void startRun(session, { mode: o.mode, role: session.role, model, label: o.text })
}

export function cancel(sessionId: string) {
  cancelFlowForSession(sessionId)
  getRun(sessionId)?.abort.abort()
  denyAllForSession(sessionId)
}

function lastUserIndex(s: Session): number { for (let i = s.messages.length - 1; i >= 0; i--) if (s.messages[i].role === 'user' && !s.messages[i].kind) return i; return -1 }

export async function regenerate(sessionId: string) {
  const s = findSession(sessionId); if (!s) throw new Error('Session not found')
  if (getRun(sessionId)) throw new Error('Stop the current run first.')
  const i = lastUserIndex(s); if (i < 0) return
  s.messages = s.messages.slice(0, i + 1); flushSession(s)
  emitAgent({ type: 'session', meta: sessionMeta(s) })
  const model = resolveModel(s, null, 'default'); if (!model) return needModelError(s)
  const text = (s.messages[i].parts[0] as any)?.text || ''
  void startRun(s, { mode: s.mode, role: s.role, model, label: text })
}

export async function editMessage(sessionId: string, messageId: string, text: string) {
  const s = findSession(sessionId); if (!s) throw new Error('Session not found')
  if (getRun(sessionId)) throw new Error('Stop the current run first.')
  const i = s.messages.findIndex(m => m.id === messageId && m.role === 'user' && !m.kind); if (i < 0) throw new Error('Message not found')
  const ctxParts = s.messages[i].parts.slice(1)
  s.messages = s.messages.slice(0, i)
  const msg: ChatMessage = { id: uid('m_'), role: 'user', parts: [{ type: 'text', text }, ...ctxParts], createdAt: Date.now() }
  s.messages.push(msg); flushSession(s)
  emitAgent({ type: 'session', meta: sessionMeta(s) })
  const model = resolveModel(s, null, 'default'); if (!model) return needModelError(s)
  void startRun(s, { mode: s.mode, role: s.role, model, label: text })
}

export async function resolvePlan(sessionId: string, approve: boolean) {
  const s = findSession(sessionId); if (!s?.plan) return
  s.plan.status = approve ? 'approved' : 'dismissed'; emitAgent({ type: 'plan', sessionId, plan: s.plan })
  if (!approve) { flushSession(s); return }
  s.mode = 'agent'
  const msg: ChatMessage = { id: uid('m_'), role: 'user', parts: [{ type: 'text', text: 'The plan is approved. Execute it now, verify the result, and summarise.' }], createdAt: Date.now() }
  s.messages.push(msg); emitAgent({ type: 'message', sessionId, message: msg }); emitAgent({ type: 'session', meta: sessionMeta(s) }); flushSession(s)
  const model = resolveModel(s, null, s.role); if (!model) return needModelError(s)
  void startRun(s, { mode: 'agent', role: s.role, model, label: 'Execute approved plan' })
}

export function runAgentTask(workspaceId: string, role: AgentRole, prompt: string): SessionMeta {
  if (!getPublicSettings().agents[role]?.enabled) throw new Error(`The ${ROLE_INFO[role].label} agent is disabled in Settings.`)
  const session = createSession(workspaceId, 'agent', { role, kind: 'agent-task', title: `${ROLE_INFO[role].label}: ${prompt.trim().split('\n')[0].slice(0, 50)}` })
  const msg: ChatMessage = { id: uid('m_'), role: 'user', parts: [{ type: 'text', text: prompt }], createdAt: Date.now() }
  session.messages.push(msg); flushSession(session)
  const model = resolveModel(session, null, role)
  emitAgent({ type: 'session', meta: sessionMeta(session) })
  if (!model) { needModelError(session); return sessionMeta(session) }
  void startRun(session, { mode: 'agent', role, model, label: prompt })
  return sessionMeta(session)
}

export function contextEstimate(sessionId: string): { tokens: number; window: number } {
  const s = findSession(sessionId); const sel = s ? resolveModel(s, null, s.role) : null
  const win = (sel && modelSettingsFor(sel).contextWindow) || 128000
  return { tokens: s ? estimateTokens(toProviderMessages(s.messages), 'x'.repeat(9000)) : 0, window: win }
}
export const providerLabel = (id: ProviderId) => getDef(id).label
export const _p = path
