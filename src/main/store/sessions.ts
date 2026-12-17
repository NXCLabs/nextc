import fs from 'node:fs'
import path from 'node:path'
import { wsDir } from './paths'
import { readJson, writeJson, uid } from './json'
import type { Session, SessionMeta, AgentMode, AgentRole } from '../../shared/types'

const cache = new Map<string, Session>()
const wsOf = new Map<string, string>()
const timers = new Map<string, NodeJS.Timeout>()
const sdir = (ws: string) => wsDir(ws, 'sessions')
const metaOf = (s: Session): SessionMeta => ({ id: s.id, workspaceId: s.workspaceId, title: s.title, mode: s.mode, role: s.role, kind: s.kind, createdAt: s.createdAt, updatedAt: s.updatedAt, status: s.status, messageCount: s.messages.filter(m => m.kind !== 'tool-results').length, flowId: s.flowId })

export function createSession(workspaceId: string, mode: AgentMode, opts: { role?: AgentRole; kind?: Session['kind']; title?: string } = {}): Session {
  const now = Date.now()
  const s: Session = { id: uid('s_'), workspaceId, title: opts.title || 'New session', mode, role: opts.role || 'default', kind: opts.kind || 'chat', createdAt: now, updatedAt: now, status: 'idle', messageCount: 0, messages: [], tasks: [] }
  cache.set(s.id, s); wsOf.set(s.id, workspaceId); flushSession(s); return s
}
export function getSession(workspaceId: string, id: string): Session | null {
  const c = cache.get(id); if (c) return c
  const s = readJson<Session | null>(path.join(sdir(workspaceId), id + '.json'), null)
  if (!s) return null
  if (s.status === 'running' || s.status === 'waiting') s.status = 'idle' // stale state from a previous app run
  cache.set(id, s); wsOf.set(id, workspaceId); return s
}
export function findSession(id: string): Session | null { const c = cache.get(id); if (c) return c; const w = wsOf.get(id); return w ? getSession(w, id) : null }
export function flushSession(s: Session) {
  const t = timers.get(s.id); if (t) { clearTimeout(t); timers.delete(s.id) }
  s.messageCount = metaOf(s).messageCount
  writeJson(path.join(sdir(s.workspaceId), s.id + '.json'), s)
}
export function saveSessionSoon(s: Session) {
  s.updatedAt = Date.now()
  if (timers.has(s.id)) return
  timers.set(s.id, setTimeout(() => { timers.delete(s.id); try { flushSession(s) } catch { /* ignore */ } }, 400))
}
export function listSessions(workspaceId: string): SessionMeta[] {
  const dir = sdir(workspaceId)
  const out: SessionMeta[] = []
  for (const f of fs.readdirSync(dir)) {
    if (!f.endsWith('.json')) continue
    const id = f.slice(0, -5)
    const s = cache.get(id) || readJson<Session | null>(path.join(dir, f), null)
    if (s) { wsOf.set(id, workspaceId); out.push({ ...metaOf(s), status: cache.has(id) ? s.status : 'idle' }) }
  }
  return out.sort((a, b) => b.updatedAt - a.updatedAt)
}
export function deleteSession(workspaceId: string, id: string) {
  cache.delete(id); try { fs.unlinkSync(path.join(sdir(workspaceId), id + '.json')) } catch { /* ignore */ }
  try { fs.unlinkSync(path.join(wsDir(workspaceId, 'events'), id + '.jsonl')) } catch { /* ignore */ }
}
export function renameSession(workspaceId: string, id: string, title: string) { const s = getSession(workspaceId, id); if (s) { s.title = title.slice(0, 120); flushSession(s) } }
export const sessionMeta = metaOf
