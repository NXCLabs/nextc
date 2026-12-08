// Credential store. Secrets are encrypted at rest (OS keychain via Electron safeStorage, or a local key file as fallback)
// and kept in their own file, never in settings.json, so exporting or sharing settings can never leak a credential.
import fs from 'node:fs'
import path from 'node:path'
import { getDataDir } from '../store/paths'
import { readJson, writeJson } from '../store/json'
import { decryptSecret, encryptSecret } from '../store/secrets'
import { PROVIDER_IDS, type ProviderId } from '../../shared/types'

export interface Credential { type: 'api' | 'oauth'; secret: string /* encrypted */; label?: string; connectedAt: number }
type Store = Partial<Record<ProviderId, Credential>>

let cache: Store | null = null
const file = () => path.join(getDataDir(), 'credentials.json')
const load = (): Store => (cache ||= readJson<Store>(file(), {}))
function save() {
  writeJson(file(), cache)
  try { fs.chmodSync(file(), 0o600) } catch { /* not supported on this platform */ }
}
export function resetCredentialCache() { cache = null }

export function setCredential(id: ProviderId, secret: string, type: Credential['type'], label?: string) {
  load()[id] = { type, secret: encryptSecret(secret.trim()), label, connectedAt: Date.now() }
  save()
}
export function getSecret(id: ProviderId): string { const c = load()[id]; return c ? decryptSecret(c.secret) : '' }
export function credentialInfo(id: ProviderId): { type: Credential['type']; label?: string; connectedAt: number } | null {
  const c = load()[id]; return c ? { type: c.type, label: c.label, connectedAt: c.connectedAt } : null
}
export function removeCredential(id: ProviderId) { if (load()[id]) { delete load()[id]; save() } }
/** Every stored secret (for redaction). */
export const allSecrets = (): string[] => PROVIDER_IDS.map(getSecret).filter(k => k.length >= 8)
/** Import an already-encrypted key from the pre-0.3 settings file. */
export function importLegacy(id: ProviderId, encrypted: string) { if (!load()[id] && encrypted) { load()[id] = { type: 'api', secret: encrypted, connectedAt: Date.now() }; save() } }
