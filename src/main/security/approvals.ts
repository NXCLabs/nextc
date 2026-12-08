import { uid } from '../store/json'
import { emitAgent } from '../bus'
import { readState, writeState } from '../store/wstate'
import type { ApprovalDecision, ApprovalRequest, ApprovalResponse } from '../../shared/types'

interface Pending { req: ApprovalRequest; resolve: (r: ApprovalResponse) => void }
const pending = new Map<string, Pending>()
const sessionAllow = new Map<string, Set<string>>()

export function isSessionAllowed(sessionId: string, key: string): boolean { return !!sessionAllow.get(sessionId)?.has(key) }
export function allowForSession(sessionId: string, key: string) { if (!sessionAllow.has(sessionId)) sessionAllow.set(sessionId, new Set()); sessionAllow.get(sessionId)!.add(key) }
export function isAlwaysAllowed(workspaceId: string, key: string): boolean { return readState(workspaceId).allowedCommands.includes(key) }
export function allowAlways(workspaceId: string, key: string) { const s = readState(workspaceId); if (!s.allowedCommands.includes(key)) { s.allowedCommands.push(key); writeState(workspaceId, s) } }

export function requestApproval(req: Omit<ApprovalRequest, 'id'>, signal?: AbortSignal): Promise<ApprovalResponse> {
  return new Promise(resolve => {
    const full: ApprovalRequest = { ...req, id: uid('ap_') }
    const done = (r: ApprovalResponse) => { if (!pending.delete(full.id)) return; emitAgent({ type: 'approval-resolved', id: full.id }); resolve(r) }
    pending.set(full.id, { req: full, resolve: done })
    emitAgent({ type: 'approval-request', request: full })
    signal?.addEventListener('abort', () => done({ id: full.id, decision: 'deny', text: 'cancelled' }), { once: true })
  })
}
export function resolveApproval(res: ApprovalResponse) { pending.get(res.id)?.resolve(res) }
export function pendingApprovals(): ApprovalRequest[] { return [...pending.values()].map(p => p.req) }
export function denyAllForSession(sessionId: string) { for (const p of [...pending.values()]) if (p.req.sessionId === sessionId) p.resolve({ id: p.req.id, decision: 'deny', text: 'cancelled' }) }
export const isAllow = (d: ApprovalDecision) => d !== 'deny'
