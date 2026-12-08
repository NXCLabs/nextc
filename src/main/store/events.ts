import fs from 'node:fs'
import path from 'node:path'
import { wsDir } from './paths'
import type { ReplayEvent, AgentRole } from '../../shared/types'

const fileFor = (ws: string, session: string) => path.join(wsDir(ws, 'events'), session + '.jsonl')

export function logEvent(ws: string, session: string, ev: Omit<ReplayEvent, 't'> & { t?: number }) {
  try { fs.appendFileSync(fileFor(ws, session), JSON.stringify({ t: Date.now(), ...ev }) + '\n') } catch { /* logging must never break a run */ }
}
export function readEvents(ws: string, session: string): ReplayEvent[] {
  try { return fs.readFileSync(fileFor(ws, session), 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l)) } catch { return [] }
}
export function listRuns(ws: string, titles: Map<string, string>): { sessionId: string; title: string; runId: string; startedAt: number; prompt: string; role: AgentRole }[] {
  const dir = wsDir(ws, 'events')
  const out: { sessionId: string; title: string; runId: string; startedAt: number; prompt: string; role: AgentRole }[] = []
  for (const f of fs.readdirSync(dir)) {
    if (!f.endsWith('.jsonl')) continue
    const sessionId = f.slice(0, -6)
    for (const ev of readEvents(ws, sessionId)) if (ev.category === 'run' && ev.detail === 'start') out.push({ sessionId, title: titles.get(sessionId) || sessionId, runId: ev.runId, startedAt: ev.t, prompt: ev.title, role: ev.role || 'default' })
  }
  return out.sort((a, b) => b.startedAt - a.startedAt)
}
