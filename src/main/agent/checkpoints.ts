import fs from 'node:fs'
import path from 'node:path'
import { createPatch, diffLines } from 'diff'
import { wsDir } from '../store/paths'
import { readJson, writeJson, uid } from '../store/json'
import { hashFile } from './locks'
import { isBinaryBuffer } from '../project/files'
import type { AgentRole, CheckpointFile, CheckpointMeta, FileChange } from '../../shared/types'

export interface CpFile extends CheckpointFile { blob?: string }
export interface CpData { meta: { id: string; workspaceId: string; sessionId: string; runId: string; role: AgentRole; createdAt: number; label: string }; files: Record<string, CpFile> }

const byRun = new Map<string, CpData>()
const byId = new Map<string, CpData>()
const dirOf = (ws: string, id: string) => path.join(wsDir(ws, 'checkpoints'), id)
const MAX_SIDE = 400_000

export function beginCheckpoint(workspaceId: string, sessionId: string, runId: string, role: AgentRole, label: string): CpData {
  const cp: CpData = { meta: { id: uid('cp_'), workspaceId, sessionId, runId, role, createdAt: Date.now(), label: label.slice(0, 160) }, files: {} }
  byRun.set(runId, cp); byId.set(cp.meta.id, cp)
  return cp
}
export const checkpointForRun = (runId: string) => byRun.get(runId)
export const endCheckpoint = (runId: string) => byRun.delete(runId)

function persist(cp: CpData) { writeJson(path.join(dirOf(cp.meta.workspaceId, cp.meta.id), 'checkpoint.json'), cp) }

/** Copy-on-first-write: keeps the original content of a file the first time a run touches it. */
export function recordBefore(cp: CpData, root: string, rel: string, op: CheckpointFile['op'], reason?: string, renamedFrom?: string) {
  const abs = path.join(root, rel)
  let f = cp.files[rel]
  if (!f) {
    const existed = fs.existsSync(abs) && fs.statSync(abs).isFile()
    let blob: string | undefined
    if (existed) {
      const d = path.join(dirOf(cp.meta.workspaceId, cp.meta.id), 'files'); fs.mkdirSync(d, { recursive: true })
      blob = String(Object.keys(cp.files).length); fs.copyFileSync(abs, path.join(d, blob))
    }
    f = cp.files[rel] = { existed, op, status: 'pending', reasons: [], blob }
  }
  if (reason && !f.reasons.includes(reason)) f.reasons.push(reason)
  if (renamedFrom) f.renamedFrom = renamedFrom
  persist(cp)
}
export function recordAfter(cp: CpData, root: string, rel: string) {
  const f = cp.files[rel]; if (!f) return
  f.afterHash = hashFile(path.join(root, rel)); persist(cp)
}

export function loadCheckpoint(ws: string, id: string): CpData | null {
  return byId.get(id) || readJson<CpData | null>(path.join(dirOf(ws, id), 'checkpoint.json'), null)
}
export function listCheckpointData(ws: string): CpData[] {
  const base = wsDir(ws, 'checkpoints')
  const out: CpData[] = []
  for (const d of fs.readdirSync(base)) { const c = loadCheckpoint(ws, d); if (c && Object.keys(c.files).length) out.push(c) }
  return out.sort((a, b) => b.meta.createdAt - a.meta.createdAt)
}
export function listCheckpoints(ws: string): CheckpointMeta[] {
  return listCheckpointData(ws).map(c => ({ ...c.meta, fileCount: Object.keys(c.files).length, pending: Object.values(c.files).filter(f => f.status === 'pending').length }))
}

const readBlob = (cp: CpData, f: CpFile): Buffer | null => { try { return f.blob ? fs.readFileSync(path.join(dirOf(cp.meta.workspaceId, cp.meta.id), 'files', f.blob)) : null } catch { return null } }

export function countDiff(before: string, after: string): { additions: number; deletions: number } {
  let additions = 0, deletions = 0
  for (const p of diffLines(before, after)) { const n = p.count ?? 0; if (p.added) additions += n; else if (p.removed) deletions += n }
  return { additions, deletions }
}
export function makePatch(rel: string, before: string, after: string, max = 24000): string {
  const p = createPatch(rel, before, after, '', '', { context: 3 }).replace(/^Index: .*\n=+\n/, '')
  return p.length > max ? p.slice(0, max) + '\n… (patch truncated)\n' : p
}

/** Net changes per file: earliest pending "before" state vs. what is on disk now. */
export function getChanges(ws: string, root: string, onlyCp?: string, importersOf?: (p: string) => string[]): FileChange[] {
  const cps = listCheckpointData(ws).filter(c => !onlyCp || c.meta.id === onlyCp).sort((a, b) => a.meta.createdAt - b.meta.createdAt)
  const first = new Map<string, { cp: CpData; f: CpFile }>()
  const ids = new Map<string, Set<string>>(), reasons = new Map<string, string[]>(), lastAfter = new Map<string, string>()
  for (const cp of cps) for (const [rel, f] of Object.entries(cp.files)) {
    if (!onlyCp && f.status !== 'pending') continue
    if (!first.has(rel)) first.set(rel, { cp, f })
    if (!ids.has(rel)) ids.set(rel, new Set()); ids.get(rel)!.add(cp.meta.id)
    reasons.set(rel, [...(reasons.get(rel) || []), ...f.reasons.filter(r => !(reasons.get(rel) || []).includes(r))])
    if (f.afterHash) lastAfter.set(rel, f.afterHash)
  }
  const out: FileChange[] = []
  for (const [rel, { cp, f }] of first) {
    const abs = path.join(root, rel)
    const nowExists = fs.existsSync(abs) && fs.statSync(abs).isFile()
    const bBuf = readBlob(cp, f)
    const aBuf = nowExists ? fs.readFileSync(abs) : null
    const binary = (bBuf && isBinaryBuffer(bBuf)) || (aBuf && isBinaryBuffer(aBuf)) || false
    const before = binary || !bBuf ? '' : bBuf.toString('utf8'), after = binary || !aBuf ? '' : aBuf.toString('utf8')
    if (!binary && f.existed === nowExists && before === after) continue // no net change
    const truncated = before.length > MAX_SIDE || after.length > MAX_SIDE
    const b = truncated ? before.slice(0, MAX_SIDE) : before, a = truncated ? after.slice(0, MAX_SIDE) : after
    const { additions, deletions } = binary ? { additions: 0, deletions: 0 } : countDiff(b, a)
    const la = lastAfter.get(rel)
    out.push({ path: rel, op: !f.existed ? 'create' : !nowExists ? 'delete' : 'modify', before: b, after: a, additions, deletions, reasons: reasons.get(rel) || [], affectedBy: importersOf ? importersOf(rel).slice(0, 12) : [], checkpointIds: [...(ids.get(rel) || [])], binary, truncated, conflict: la ? la !== hashFile(abs) : false })
  }
  return out.sort((x, y) => x.path.localeCompare(y.path))
}

export function setStatus(ws: string, rel: string, status: 'accepted' | 'rejected', onlyCp?: string) {
  for (const cp of listCheckpointData(ws)) { if (onlyCp && cp.meta.id !== onlyCp) continue; const f = cp.files[rel]; if (f && f.status === 'pending') { f.status = status; persist(cp); byId.set(cp.meta.id, cp) } }
}
/** Put a file back to its state before the earliest pending checkpoint touched it. */
export function revertFile(ws: string, root: string, rel: string, onlyCp?: string): boolean {
  const cps = listCheckpointData(ws).filter(c => (!onlyCp || c.meta.id === onlyCp) && c.files[rel]).sort((a, b) => a.meta.createdAt - b.meta.createdAt)
  const hit = cps.find(c => c.files[rel].status === 'pending') || cps[0]
  if (!hit) return false
  const f = hit.files[rel], abs = path.join(root, rel)
  if (f.existed) { const buf = readBlob(hit, f); if (!buf) return false; fs.mkdirSync(path.dirname(abs), { recursive: true }); fs.writeFileSync(abs, buf) }
  else if (fs.existsSync(abs)) fs.rmSync(abs, { force: true })
  setStatus(ws, rel, 'rejected', onlyCp)
  return true
}
export function restoreCheckpoint(ws: string, root: string, id: string, force: boolean): { restored: string[]; conflicts: string[] } {
  const cp = loadCheckpoint(ws, id); if (!cp) throw new Error('Checkpoint not found')
  const restored: string[] = [], conflicts: string[] = []
  for (const [rel, f] of Object.entries(cp.files)) {
    const abs = path.join(root, rel)
    if (!force && f.afterHash && f.afterHash !== hashFile(abs)) { conflicts.push(rel); continue }
    if (revertFile(ws, root, rel, id)) restored.push(rel)
  }
  return { restored, conflicts }
}
