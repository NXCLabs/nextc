// Authentication orchestration. Credentials (this folder) are separate from provider requests (providers/) and discovery (catalog/).
import type { AuthStatus, ConnectState, ProviderId } from '../../shared/types'
import { PROVIDER_IDS } from '../../shared/types'
import { emit } from '../bus'
import { getDef } from '../providers/definitions'
import { credentialInfo, getSecret, removeCredential, setCredential, allSecrets as storedSecrets } from './credentials'
import { keyInfo, OPENROUTER, startOpenRouterFlow, type Flow, type OpenRouterEndpoints } from './openrouter'

const flows = new Map<ProviderId, Flow>()
let endpoints: OpenRouterEndpoints | undefined
let opener: (url: string) => void | Promise<void> = () => {}
let onChange: (id: ProviderId) => void = () => {}
let timeoutMs: number | undefined
/** Wiring from the host: how to open a browser, and what to do when credentials change (e.g. invalidate the catalogue cache). */
export function configureAuth(o: { openUrl?: (url: string) => void | Promise<void>; endpoints?: OpenRouterEndpoints; onChange?: (id: ProviderId) => void; timeoutMs?: number }) { if (o.openUrl) opener = o.openUrl; if (o.endpoints) endpoints = o.endpoints; if (o.onChange) onChange = o.onChange; if ('timeoutMs' in o) timeoutMs = o.timeoutMs }

export function authStatus(id: ProviderId): AuthStatus {
  const def = getDef(id), info = credentialInfo(id)
  if (info) return { provider: id, connected: true, method: info.type === 'oauth' ? 'oauth' : 'api-key', label: info.label, connectedAt: info.connectedAt }
  if (!def.needsKey) return { provider: id, connected: true, method: def.local ? 'local' : 'none' }
  return { provider: id, connected: false, method: 'none' }
}
export const authStatusAll = (): Record<ProviderId, AuthStatus> => Object.fromEntries(PROVIDER_IDS.map(id => [id, authStatus(id)])) as Record<ProviderId, AuthStatus>
export const getApiKey = (id: ProviderId): string => getSecret(id)
export const allSecrets = storedSecrets

/** `manual` forces the paste-the-code mode (also chosen automatically when no local port can be opened). */
export async function connectProvider(id: ProviderId, o: { manual?: boolean } = {}): Promise<ConnectState> {
  if (getDef(id).oauth !== 'openrouter') return { provider: id, state: 'error', message: `${getDef(id).label} does not offer account sign-in for third-party apps. Use an API key instead.` }
  flows.get(id)?.cancel()
  const ep = endpoints || OPENROUTER
  const flow = await startOpenRouterFlow({
    endpoints: ep, openUrl: opener, onState: s => emit('auth:update', s), timeoutMs, forceManual: o.manual,
    onKey: async key => {
      const info = await keyInfo(ep.apiBase, key)
      setCredential(id, key, 'oauth', info?.label ? `OpenRouter · ${info.label}` : 'OpenRouter account')
      onChange(id)
    }
  })
  flows.set(id, flow)
  void flow.done.then(() => { if (flows.get(id) === flow) flows.delete(id) })
  emit('auth:update', flow.state)
  return flow.state
}
export function cancelConnect(id: ProviderId) { flows.get(id)?.cancel() }
export async function submitAuthCode(id: ProviderId, code: string) {
  const f = flows.get(id); if (!f) throw new Error('No sign-in is in progress.')
  await f.submitCode(code)
}

/** Validates shape only; use testProvider to prove the key works. */
export function saveApiKey(id: ProviderId, key: string) {
  const k = key.trim()
  if (k.length < 8) throw new Error('That does not look like an API key (too short).')
  if (/\s/.test(k)) throw new Error('An API key cannot contain spaces or line breaks. Copy it again without extra characters.')
  setCredential(id, k, 'api', undefined); onChange(id)
  return authStatusAll()
}
export function disconnect(id: ProviderId) { flows.get(id)?.cancel(); removeCredential(id); onChange(id); return authStatusAll() }
