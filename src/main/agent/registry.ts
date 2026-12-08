import type { AgentRole } from '../../shared/types'
import { emit } from '../bus'

export interface ActiveRun { sessionId: string; workspaceId: string; role: AgentRole; title: string; startedAt: number; currentTool?: string; abort: AbortController }
const runs = new Map<string, ActiveRun>()
export const activeRuns = () => [...runs.values()]
export const getRun = (sessionId: string) => runs.get(sessionId)
export function registerRun(r: ActiveRun) { runs.set(r.sessionId, r); broadcast() }
export function unregisterRun(sessionId: string) { runs.delete(sessionId); broadcast() }
export function setCurrentTool(sessionId: string, tool?: string) { const r = runs.get(sessionId); if (r) { r.currentTool = tool; broadcast() } }
export function broadcast() { emit('agents:update', activeRuns().map(({ abort: _a, ...r }) => r)) }
