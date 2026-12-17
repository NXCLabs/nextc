// Model discovery, one function per provider. Only metadata the provider itself returns is recorded: nothing is guessed.
import type { CatalogModel, ProviderId } from '../../shared/types'
import { getDef, hostRoot } from '../providers/definitions'
import { request } from '../providers/http'

export interface SourceCtx { baseUrl: string; apiKey: string; signal: AbortSignal }
export interface Source { requiresAuth: boolean; fetch(ctx: SourceCtx): Promise<CatalogModel[]> }

const authHeaders = (key: string): Record<string, string> => (key ? { authorization: `Bearer ${key}` } : {})
async function getJson(url: string, headers: Record<string, string>, signal: AbortSignal, label: string): Promise<any> {
  const res = await request(url, { method: 'GET', headers }, signal, label, { attempts: 1, connectMs: 12_000 })
  return res.json()
}
const num = (v: unknown): number | undefined => { const n = typeof v === 'string' ? Number(v) : (v as number); return typeof n === 'number' && Number.isFinite(n) ? n : undefined }
const mk = (provider: ProviderId, modelId: string, extra: Partial<CatalogModel> = {}): CatalogModel => ({ id: `${provider}:${modelId}`, provider, modelId, name: modelId, access: 'unknown', available: true, source: 'api', ...extra })
const NON_CHAT = /(embed|whisper|tts|dall-e|moderation|davinci|babbage|transcribe|realtime|audio|guard|orpheus|rerank|ocr)/i
const NEXTC_FREE_MODEL_NAMES = new Map(
  getDef('nextc-free').presets.map(model => [model.id, model.name])
)

/** Zero-priced models are "free"; negative or missing pricing (routers, dynamic pricing) is unknown, never assumed free. */
export function openRouterModel(m: any): CatalogModel | null {
  if (!m?.id) return null
  const out: string[] | undefined = m.architecture?.output_modalities
  if (Array.isArray(out) && !out.includes('text')) return null
  const p = num(m.pricing?.prompt), c = num(m.pricing?.completion)
  const priced = p !== undefined && c !== undefined && p >= 0 && c >= 0
  const free = priced && p === 0 && c === 0
  const params: string[] = Array.isArray(m.supported_parameters) ? m.supported_parameters : []
  const inputs: string[] | undefined = m.architecture?.input_modalities
  return mk('openrouter', m.id, {
    name: m.name || m.id,
    access: free ? 'free' : priced ? 'paid' : 'unknown',
    pricing: priced ? { inputPerM: p! * 1e6, outputPerM: c! * 1e6 } : undefined,
    contextWindow: num(m.context_length) ?? num(m.top_provider?.context_length),
    tools: params.length ? params.includes('tools') : undefined,
    reasoning: params.length ? params.includes('reasoning') || params.includes('include_reasoning') : undefined,
    vision: Array.isArray(inputs) ? inputs.includes('image') : undefined
  })
}

const isLocalHost = (base: string) => { try { const h = new URL(base).hostname; return h === 'localhost' || h === '127.0.0.1' || h === '[::1]' || /^(10|192\.168|172\.(1[6-9]|2\d|3[01]))\./.test(h) } catch { return false } }

export const SOURCES: Partial<Record<ProviderId, Source>> = {
  openrouter: { requiresAuth: false, async fetch({ baseUrl, apiKey, signal }) {
    const j = await getJson(`${baseUrl}/models`, authHeaders(apiKey), signal, 'OpenRouter')
    return (j.data || []).map(openRouterModel).filter(Boolean) as CatalogModel[]
  } },
  anthropic: { requiresAuth: true, async fetch({ baseUrl, apiKey, signal }) {
    const j = await getJson(`${hostRoot(baseUrl)}/v1/models?limit=100`, { 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' }, signal, 'Anthropic')
    return (j.data || []).map((m: any) => mk('anthropic', m.id, { name: m.display_name || m.id, contextWindow: num(m.max_input_tokens) }))
  } },
  openai: { requiresAuth: true, async fetch({ baseUrl, apiKey, signal }) {
    const j = await getJson(`${baseUrl}/models`, authHeaders(apiKey), signal, 'OpenAI')
    return (j.data || []).map((m: any) => m.id as string).filter((id: string) => !NON_CHAT.test(id) && !/(image|search|computer-use|codex-mini)/i.test(id)).sort().map((id: string) => mk('openai', id))
  } },
  google: { requiresAuth: true, async fetch({ baseUrl, apiKey, signal }) {
    // The native list carries display names, token limits and a thinking flag; chat itself uses the OpenAI-compatible endpoint.
    const j = await getJson(`${hostRoot(baseUrl)}/v1beta/models?pageSize=1000`, { 'x-goog-api-key': apiKey }, signal, 'Gemini')
    return (j.models || [])
      .filter((m: any) => (m.supportedGenerationMethods || []).includes('generateContent') && !/(embedding|aqa|imagen|veo|tts|image|live|native-audio)/i.test(m.name))
      .map((m: any) => mk('google', String(m.name).replace(/^models\//, ''), { name: m.displayName || m.name, contextWindow: num(m.inputTokenLimit), reasoning: typeof m.thinking === 'boolean' ? m.thinking : undefined }))
  } },
  groq: { requiresAuth: true, async fetch({ baseUrl, apiKey, signal }) {
    const j = await getJson(`${baseUrl}/models`, authHeaders(apiKey), signal, 'Groq')
    return (j.data || []).filter((m: any) => !NON_CHAT.test(m.id)).map((m: any) => mk('groq', m.id, { contextWindow: num(m.context_window), available: m.active !== false, note: m.owned_by ? `by ${m.owned_by}` : undefined }))
  } },
  mistral: { requiresAuth: true, async fetch({ baseUrl, apiKey, signal }) {
    const j = await getJson(`${baseUrl}/models`, authHeaders(apiKey), signal, 'Mistral')
    const now = Date.now()
    return (j.data || []).filter((m: any) => m.capabilities?.completion_chat !== false).map((m: any) => {
      const dep = m.deprecation ? Date.parse(m.deprecation) : NaN
      return mk('mistral', m.id, { name: m.name || m.id, contextWindow: num(m.max_context_length), tools: typeof m.capabilities?.function_calling === 'boolean' ? m.capabilities.function_calling : undefined, vision: typeof m.capabilities?.vision === 'boolean' ? m.capabilities.vision : undefined, available: !m.archived && !(Number.isFinite(dep) && dep < now), note: m.deprecation ? `Deprecated ${String(m.deprecation).slice(0, 10)}` : undefined })
    })
  } },
  ollama: { requiresAuth: false, async fetch({ baseUrl, signal }) {
    const root = hostRoot(baseUrl)
    const tags = await getJson(`${root}/api/tags`, {}, signal, 'Ollama')
    const list: any[] = tags.models || []
    // /api/show reports verified capabilities ("tools", "vision") and the context length for each local model.
    const shown = await Promise.allSettled(list.slice(0, 40).map(async m => {
      const res = await request(`${root}/api/show`, { headers: { 'content-type': 'application/json' }, body: { model: m.name } }, signal, 'Ollama', { attempts: 1, connectMs: 8000 })
      return res.json()
    }))
    return list.map((m, i) => {
      const d = shown[i] && shown[i].status === 'fulfilled' ? (shown[i] as PromiseFulfilledResult<any>).value : null
      const caps: string[] | undefined = Array.isArray(d?.capabilities) ? d.capabilities : undefined
      const info = d?.model_info || {}
      const ctxKey = Object.keys(info).find(k => k.endsWith('.context_length'))
      return mk('ollama', m.name, { access: 'local', contextWindow: ctxKey ? num(info[ctxKey]) : undefined, tools: caps ? caps.includes('tools') : undefined, vision: caps ? caps.includes('vision') : undefined, note: m.details?.parameter_size ? `${m.details.parameter_size}` : undefined })
    })
  } },
  'nextc-free': {
    requiresAuth: false,
    async fetch({ baseUrl, signal }) {
      const j = await getJson(
        `${baseUrl}/models`,
        {},
        signal,
        'NextC Free'
      )

      return (j.data || [])
        .filter((m: any) => typeof m.id === 'string')
        .map((m: any) => mk('nextc-free', m.id, {
          name: NEXTC_FREE_MODEL_NAMES.get(m.id) || m.id,
          access: 'free',
          contextWindow: 131072,
          tools: true,
          reasoning: true,
          note: 'Included with NextC Free; fair-use limits apply.'
        }))
    }
  },
  'openai-compatible': { requiresAuth: false, async fetch({ baseUrl, apiKey, signal }) {
    const j = await getJson(`${baseUrl}/models`, authHeaders(apiKey), signal, 'The custom endpoint')
    const local = isLocalHost(baseUrl)
    return (j.data || j.models || []).map((m: any) => mk('openai-compatible', String(m.id ?? m.name ?? m), { access: local ? 'local' : 'unknown', contextWindow: num(m.context_length ?? m.max_model_len) })).filter((m: CatalogModel) => m.modelId)
  } }
}
export const sourceFor = (id: ProviderId): Source | undefined => SOURCES[id]
