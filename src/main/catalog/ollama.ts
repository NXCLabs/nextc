import type { OllamaStatus } from '../../shared/types'
import { hostRoot } from '../providers/definitions'
import { request } from '../providers/http'

/** Is Ollama running, which version, and which models are installed (with verified capabilities)? Never throws. */
export async function ollamaStatus(baseUrl: string): Promise<OllamaStatus> {
  const root = hostRoot(baseUrl)
  const get = async (p: string, ms = 2500) => (await request(root + p, { method: 'GET', headers: {} }, AbortSignal.timeout(ms + 500), 'Ollama', { attempts: 1, connectMs: ms })).json() as Promise<any>
  try {
    const [v, tags] = await Promise.all([get('/api/version').catch(() => null), get('/api/tags')])
    return { running: true, baseUrl, version: v?.version, models: (tags.models || []).map((m: any) => ({ name: m.name, sizeBytes: m.size })) }
  } catch (e: any) {
    return { running: false, baseUrl, models: [], error: e?.kind === 'network' || /could not reach/i.test(String(e?.message)) ? `Ollama is not reachable at ${root}.` : String(e?.message || e) }
  }
}
