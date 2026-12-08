import crypto from 'node:crypto'
import fs from 'node:fs'
import type { AgentRole } from '../../shared/types'

interface Lease { owner: string; role: AgentRole; since: number }
const leases = new Map<string, Lease>()
const reads = new Map<string, Map<string, string>>()

export const hashText = (t: string | Buffer) => crypto.createHash('sha1').update(t).digest('hex')
export function hashFile(abs: string): string { try { return hashText(fs.readFileSync(abs)) } catch { return 'missing' } }

/** A path is leased by one session at a time while it is being modified; leases are released when the run ends. */
export function acquireLease(abs: string, owner: string, role: AgentRole): { ok: true } | { ok: false; holder: Lease } {
  const cur = leases.get(abs)
  if (cur && cur.owner !== owner) return { ok: false, holder: cur }
  leases.set(abs, { owner, role, since: cur?.since || Date.now() })
  return { ok: true }
}
export function releaseLeases(owner: string) { for (const [k, v] of leases) if (v.owner === owner) leases.delete(k) }
export function listLeases(rootPrefix: string): { path: string; owner: string; role: AgentRole }[] {
  return [...leases.entries()].filter(([k]) => k.startsWith(rootPrefix)).map(([k, v]) => ({ path: k, owner: v.owner, role: v.role }))
}
export function noteRead(owner: string, abs: string, hash: string) { if (!reads.has(owner)) reads.set(owner, new Map()); reads.get(owner)!.set(abs, hash) }
export function lastReadHash(owner: string, abs: string): string | undefined { return reads.get(owner)?.get(abs) }
export function forgetReads(owner: string) { reads.delete(owner) }
