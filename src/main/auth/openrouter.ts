// OpenRouter OAuth (PKCE), following https://openrouter.ai/docs/guides/overview/auth/oauth
//   1. code_verifier = 32 random bytes, base64url; kept in memory as or_code_verifier (never written to disk)
//   2. code_challenge = base64url(SHA-256(code_verifier))
//   3. open https://openrouter.ai/auth?callback_url=…&code_challenge=…&code_challenge_method=S256&state=…
//   4. the browser returns to http://localhost:<any port>/callback?code=…&state=…
//   5. POST https://openrouter.ai/api/v1/auth/keys { code, code_verifier, code_challenge_method } → { key }
import crypto from 'node:crypto'
import http from 'node:http'
import type { ConnectState } from '../../shared/types'

export interface OpenRouterEndpoints { authUrl: string; apiBase: string }
export const OPENROUTER: OpenRouterEndpoints = { authUrl: 'https://openrouter.ai/auth', apiBase: 'https://openrouter.ai/api/v1' }

export const base64url = (b: Buffer) => b.toString('base64url')
export const newVerifier = () => base64url(crypto.randomBytes(32))
export const challengeFor = (verifier: string) => base64url(crypto.createHash('sha256').update(verifier).digest())

export function buildAuthUrl(o: { authUrl: string; challenge: string; state: string; callbackUrl?: string }): string {
  const q = new URLSearchParams()
  if (o.callbackUrl) q.set('callback_url', o.callbackUrl) // omitted = headless mode: OpenRouter shows the code on screen
  q.set('code_challenge', o.challenge); q.set('code_challenge_method', 'S256'); q.set('state', o.state)
  return `${o.authUrl}?${q.toString()}`
}

/** In-memory only. */
const pending: { or_code_verifier?: string } = {}

export class AuthError extends Error { constructor(message: string, public cancelled = false) { super(message) } }

export async function exchangeCode(apiBase: string, code: string, verifier: string, signal?: AbortSignal): Promise<{ key: string; userId?: string }> {
  let res: Response
  try {
    res = await fetch(`${apiBase}/auth/keys`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code, code_verifier: verifier, code_challenge_method: 'S256' }), signal: signal ?? AbortSignal.timeout(30_000) })
  } catch (e: any) { throw new AuthError(`Could not reach OpenRouter to finish signing in (${e?.cause?.code || e?.message || 'network error'}).`) }
  const text = await res.text().catch(() => '')
  if (!res.ok) {
    if (res.status === 400) throw new AuthError('OpenRouter rejected the sign-in request (invalid code_challenge_method or malformed request). Try connecting again.')
    if (res.status === 403) throw new AuthError('OpenRouter says the sign-in code is invalid or expired, or was already used. Start the connection again.')
    if (res.status === 405) throw new AuthError('OpenRouter rejected the request method; the endpoint must be called over HTTPS.')
    throw new AuthError(`OpenRouter could not complete sign-in (HTTP ${res.status}).`)
  }
  let j: any; try { j = JSON.parse(text) } catch { throw new AuthError('OpenRouter returned an unreadable response.') }
  if (!j?.key || typeof j.key !== 'string') throw new AuthError('OpenRouter did not return a key.')
  return { key: j.key, userId: j.user_id }
}

/** Best-effort details for display ("label", free tier, usage). Never throws. */
export async function keyInfo(apiBase: string, key: string): Promise<{ label?: string; isFreeTier?: boolean; usage?: number; limit?: number | null } | null> {
  try {
    const res = await fetch(`${apiBase}/key`, { headers: { authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(10_000) })
    if (!res.ok) return null
    const d = (await res.json())?.data
    return d ? { label: d.label, isFreeTier: d.is_free_tier, usage: d.usage, limit: d.limit } : null
  } catch { return null }
}

const page = (title: string, body: string) => `<!doctype html><meta charset="utf-8"><title>${title}</title><body style="margin:0;display:grid;place-items:center;height:100vh;background:#181818;color:#ececec;font:15px system-ui,sans-serif"><div style="max-width:420px;padding:32px;text-align:center"><h1 style="font-size:20px;font-weight:600;margin:0 0 10px">${title}</h1><p style="color:#9a9a9a;line-height:1.5;margin:0">${body}</p></div></body>`

export interface FlowOptions {
  endpoints?: OpenRouterEndpoints
  /** Open a URL in the user's browser. */
  openUrl: (url: string) => void | Promise<void>
  /** Receives the new key. Must store it securely. */
  onKey: (key: string, info: { userId?: string }) => void | Promise<void>
  onState: (s: ConnectState) => void
  timeoutMs?: number
  /** Force the paste-the-code mode (also used automatically when no loopback port can be opened). */
  forceManual?: boolean
}
export interface Flow { state: ConnectState; done: Promise<ConnectState>; cancel(): void; submitCode(code: string): Promise<void> }

export async function startOpenRouterFlow(o: FlowOptions): Promise<Flow> {
  const ep = o.endpoints || OPENROUTER
  const verifier = newVerifier(); pending.or_code_verifier = verifier
  const challenge = challengeFor(verifier), state = base64url(crypto.randomBytes(16))
  const servers: http.Server[] = []
  let settled = false, port = 0, resolveDone!: (s: ConnectState) => void
  const done = new Promise<ConnectState>(r => (resolveDone = r))
  let current: ConnectState = { provider: 'openrouter', state: 'waiting' }
  const set = (s: Partial<ConnectState>) => { current = { ...current, ...s, provider: 'openrouter' }; o.onState(current); return current }
  const finish = (s: Partial<ConnectState>) => {
    if (settled) return; settled = true
    delete pending.or_code_verifier
    for (const srv of servers) try { srv.close() } catch { /* ignore */ }
    clearTimeout(timer); set(s); resolveDone(current)
  }
  const complete = async (code: string) => {
    if (settled || current.state === 'exchanging') return
    set({ state: 'exchanging', message: 'Finishing sign-in…' })
    try {
      const v = pending.or_code_verifier; if (!v) throw new AuthError('The sign-in session has expired. Start again.')
      const { key, userId } = await exchangeCode(ep.apiBase, code, v)
      await o.onKey(key, { userId })
      finish({ state: 'connected', message: 'Connected to OpenRouter.' })
    } catch (e: any) { finish({ state: 'error', message: e instanceof AuthError ? e.message : 'Could not finish signing in.' }) }
  }

  const handler: http.RequestListener = (req, res) => {
    const host = String(req.headers.host || '')
    const u = new URL(req.url || '/', `http://${host || 'localhost'}`)
    // Only our own loopback host names (guards against DNS-rebinding style requests).
    if (!(host === `localhost:${port}` || host === `127.0.0.1:${port}` || host === `[::1]:${port}`) || req.method !== 'GET' || u.pathname !== '/callback') { res.writeHead(404).end(); return }
    const err = u.searchParams.get('error'), code = u.searchParams.get('code'), st = u.searchParams.get('state')
    if (st !== state) { res.writeHead(400, { 'content-type': 'text/html; charset=utf-8' }).end(page('Sign-in link not recognised', 'This link does not belong to the connection nextC started. Return to nextC and try again.')); return }
    if (err) { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(page('Sign-in cancelled', 'You can close this tab and return to nextC.')); finish({ state: err === 'access_denied' ? 'cancelled' : 'error', message: err === 'access_denied' ? 'Sign-in was cancelled.' : `OpenRouter reported an error (${err}).` }); return }
    if (!code) { res.writeHead(400, { 'content-type': 'text/html; charset=utf-8' }).end(page('No code received', 'Return to nextC and try again.')); return }
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(page('Almost there', 'nextC is finishing the connection. You can close this tab.'))
    void complete(code)
  }

  let mode: 'loopback' | 'manual' = 'manual'
  if (!o.forceManual) {
    try {
      const srv = http.createServer(handler)
      await new Promise<void>((resolve, reject) => { srv.once('error', reject); srv.listen(0, '127.0.0.1', () => resolve()) })
      port = (srv.address() as any).port; servers.push(srv); mode = 'loopback'
      // Some systems resolve "localhost" to ::1 first; listen there too when available.
      const v6 = http.createServer(handler); v6.once('error', () => {}); v6.listen(port, '::1', () => servers.push(v6))
    } catch { mode = 'manual' }
  }
  const url = buildAuthUrl({ authUrl: ep.authUrl, challenge, state, callbackUrl: mode === 'loopback' ? `http://localhost:${port}/callback` : undefined })
  const timer = setTimeout(() => finish({ state: 'error', message: 'Timed out waiting for sign-in. Try again.' }), o.timeoutMs ?? 5 * 60_000)
  set({ state: 'waiting', mode, url, message: mode === 'loopback' ? 'Finish signing in in your browser…' : 'Sign in in your browser, then paste the code OpenRouter shows you.' })
  try { await o.openUrl(url) } catch { set({ message: 'Open the link below in your browser to continue.' }) }
  return {
    get state() { return current },
    done,
    cancel: () => finish({ state: 'cancelled', message: 'Sign-in was cancelled.' }),
    submitCode: async (code: string) => { const c = code.trim(); if (!c) throw new AuthError('Paste the code first.'); await complete(c) }
  }
}
