import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { getDataDir } from './paths'

function safe(): any | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const e = require('electron')
    const s = e && typeof e === 'object' ? e.safeStorage : null
    if (!s || !s.isEncryptionAvailable()) return null
    // On Linux without a keyring Electron falls back to a hard-coded password: treat as unavailable.
    if (typeof s.getSelectedStorageBackend === 'function' && s.getSelectedStorageBackend() === 'basic_text') return null
    return s
  } catch { return null }
}
export function keyStorageKind(): 'os-encrypted' | 'local-key-file' { return safe() ? 'os-encrypted' : 'local-key-file' }

function fileKey(): Buffer {
  const p = path.join(getDataDir(), 'secret.key')
  try { return Buffer.from(fs.readFileSync(p, 'utf8'), 'base64') } catch { /* create */ }
  const k = crypto.randomBytes(32)
  fs.writeFileSync(p, k.toString('base64'), { mode: 0o600 })
  return k
}

export function encryptSecret(plain: string): string {
  const s = safe()
  if (s) return 'os:' + s.encryptString(plain).toString('base64')
  const iv = crypto.randomBytes(12)
  const c = crypto.createCipheriv('aes-256-gcm', fileKey(), iv)
  const enc = Buffer.concat([c.update(plain, 'utf8'), c.final()])
  return 'kf:' + Buffer.concat([iv, c.getAuthTag(), enc]).toString('base64')
}
export function decryptSecret(blob: string): string {
  try {
    if (blob.startsWith('os:')) { const s = safe(); return s ? s.decryptString(Buffer.from(blob.slice(3), 'base64')) : '' }
    if (blob.startsWith('kf:')) {
      const buf = Buffer.from(blob.slice(3), 'base64')
      const d = crypto.createDecipheriv('aes-256-gcm', fileKey(), buf.subarray(0, 12))
      d.setAuthTag(buf.subarray(12, 28))
      return Buffer.concat([d.update(buf.subarray(28)), d.final()]).toString('utf8')
    }
  } catch { /* fallthrough */ }
  return ''
}
