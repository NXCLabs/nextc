import type { ProviderId, TestResult } from '../../shared/types'
import { getApiKey } from '../auth'
import { keyInfo, OPENROUTER } from '../auth/openrouter'
import { getDef } from '../providers/definitions'
import { getProvider, ProviderError } from '../providers'
import { providerConfig } from '../store/settings'
import { redact } from '../security/redact'
import { getCatalog } from './catalog'
import { ollamaStatus } from './ollama'

/** Proves the credentials and endpoint work (not just that a field is filled in), and checks the chosen model exists. */
export async function testProvider(id: ProviderId, apiBase?: string): Promise<TestResult> {
  const def = getDef(id), cfg = providerConfig(id), t0 = Date.now()
  const done = (r: Omit<TestResult, 'ms'>): TestResult => ({ ...r, ms: Date.now() - t0 })
  const secrets = [getApiKey(id)]
  if (!cfg.baseUrl) return done({ ok: false, message: 'Enter a base URL first.', kind: 'bad-request' })
  if (def.needsKey && !cfg.apiKey) return done({ ok: false, message: def.auth.includes('oauth') ? `${def.label} is not connected yet.` : `Add an API key for ${def.label} first.`, kind: 'auth' })
  try {
    if (id === 'ollama') {
      const s = await ollamaStatus(cfg.baseUrl)
      if (!s.running) return done({ ok: false, message: `${s.error || 'Ollama is not running.'} Install it from ollama.com, start it (open the app, or run “ollama serve”), then try again.`, kind: 'network' })
      const want = cfg.defaultModel
      const missing = want && !s.models.some(m => m.name === want || m.name === `${want}:latest`)
      return done({ ok: true, modelCount: s.models.length, message: `Ollama ${s.version || ''} is running with ${s.models.length} model${s.models.length === 1 ? '' : 's'}.${missing ? ` “${want}” is not installed: run “ollama pull ${want}”.` : ''}${!s.models.length ? ' Install one with “ollama pull qwen2.5-coder:7b”.' : ''}` })
    }
    if (id === 'openrouter') {
      // The model list is public, so prove the key itself with the key endpoint.
      const info = await keyInfo(apiBase || OPENROUTER.apiBase, cfg.apiKey)
      if (!info) return done({ ok: false, kind: 'auth', message: 'OpenRouter did not accept this key. Reconnect your account (or paste a new key) in Settings → Providers.' })
    }
    const cat = await getCatalog([id])
    const st = cat.providers.find(p => p.provider === id)!
    if (st.error && st.source !== 'api') {
      // Custom endpoints may not implement /models: fall back to one tiny real chat request.
      if (id === 'openai-compatible' && cfg.defaultModel) return await chatProbe(id, cfg, secrets, t0)
      return done({ ok: false, message: redact(st.error, secrets), kind: /\(401\)|\(403\)|rejected/.test(st.error) ? 'auth' : /not found|404/.test(st.error) ? 'not-found' : /could not reach/.test(st.error) ? 'network' : 'unknown' })
    }
    const list = cat.models.filter(m => m.provider === id && m.source === 'api')
    const want = cfg.defaultModel
    const warn = want && list.length && !list.some(m => m.modelId === want) ? ` “${want}” was not found in the provider’s list.` : ''
    return done({ ok: true, modelCount: list.length, message: id === 'openrouter' ? `Connected to OpenRouter. ${list.length} models available.${warn}` : `Connected. ${list.length} model${list.length === 1 ? '' : 's'} available.${warn}` })
  } catch (e: any) {
    return done({ ok: false, message: redact(String(e?.message || e), secrets), kind: e instanceof ProviderError ? e.kind : 'unknown' })
  }
}

async function chatProbe(id: ProviderId, cfg: ReturnType<typeof providerConfig>, secrets: string[], t0: number): Promise<TestResult> {
  try {
    const ctl = new AbortController(); const timer = setTimeout(() => ctl.abort(), 30_000)
    let text = ''
    await getProvider(id).stream({ model: cfg.defaultModel!, system: 'Reply with the single word OK.', messages: [{ role: 'user', parts: [{ type: 'text', text: 'ping' }] }], tools: [], maxTokens: 8, signal: ctl.signal, cfg: { baseUrl: cfg.baseUrl, apiKey: cfg.apiKey } }, e => { if (e.type === 'text') text += e.text }).finally(() => clearTimeout(timer))
    return { ok: true, ms: Date.now() - t0, message: `The endpoint answered a test request with model “${cfg.defaultModel}”. (It does not list its models, so the model name is not checked further.)` }
  } catch (e: any) { return { ok: false, ms: Date.now() - t0, message: redact(String(e?.message || e), secrets), kind: e instanceof ProviderError ? e.kind : 'unknown' } }
}
