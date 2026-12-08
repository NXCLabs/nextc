// The unified model catalogue: one list across every provider, cached, with graceful fallbacks.
import path from 'node:path'
import { getDataDir } from '../store/paths'
import { readJson, writeJson } from '../store/json'
import { getApiKey } from '../auth'
import { getDef, normalizeBaseUrl, PROVIDER_ORDER } from '../providers/definitions'
import { providerConfig } from '../store/settings'
import { sourceFor } from './sources'
import type { Catalog, CatalogModel, CatalogProviderStatus, ProviderId } from '../../shared/types'

const TTL_MS = 6 * 3600 * 1000
interface CacheEntry { fetchedAt: number; baseUrl: string; models: CatalogModel[] }
type CacheFile = Partial<Record<ProviderId, CacheEntry>>
let disk: CacheFile | null = null
const file = () => path.join(getDataDir(), 'catalog-cache.json')
const cache = (): CacheFile => (disk ||= readJson<CacheFile>(file(), {}))
export function resetCatalogCache() { disk = null }
export function invalidateProvider(id: ProviderId) { if (cache()[id]) { delete cache()[id]; writeJson(file(), cache()) } }

const presets = (id: ProviderId): CatalogModel[] => getDef(id).presets.map(p => ({ id: `${id}:${p.id}`, provider: id, modelId: p.id, name: p.name, access: getDef(id).local ? 'local' : 'unknown', available: true, note: p.note, source: 'preset' as const }))

async function loadProvider(id: ProviderId, refresh: boolean): Promise<{ status: CatalogProviderStatus; models: CatalogModel[] }> {
  const def = getDef(id), src = sourceFor(id), cfg = providerConfig(id)
  const baseUrl = normalizeBaseUrl(id, cfg.baseUrl), apiKey = getApiKey(id)
  const cached = cache()[id]
  const fresh = cached && cached.baseUrl === baseUrl && Date.now() - cached.fetchedAt < TTL_MS
  if (!refresh && fresh) return { status: { provider: id, ok: true, count: cached!.models.length, source: 'api', fetchedAt: cached!.fetchedAt, cached: true }, models: cached!.models }
  if (!src) return { status: { provider: id, ok: true, count: 0, source: 'none' }, models: presets(id) }
  if (src.requiresAuth && !apiKey) return { status: { provider: id, ok: false, count: def.presets.length, source: 'preset', needsAuth: true }, models: presets(id) }
  try {
    const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 20_000)
    const models = await src.fetch({ baseUrl, apiKey, signal: ctl.signal }).finally(() => clearTimeout(t))
    cache()[id] = { fetchedAt: Date.now(), baseUrl, models }; writeJson(file(), cache())
    return { status: { provider: id, ok: true, count: models.length, source: 'api', fetchedAt: Date.now() }, models }
  } catch (e: any) {
    const message = e?.name === 'AbortError' ? 'The model list took too long to load.' : String(e?.message || e)
    if (cached && cached.baseUrl === baseUrl) return { status: { provider: id, ok: false, count: cached.models.length, source: 'api', fetchedAt: cached.fetchedAt, cached: true, error: message }, models: cached.models }
    return { status: { provider: id, ok: false, count: def.presets.length, source: 'preset', error: message }, models: presets(id) }
  }
}

/** All providers in parallel. `refresh` = true refreshes everything, or pass the providers to refresh. */
export async function getCatalog(refresh: boolean | ProviderId[] = false): Promise<Catalog> {
  const results = await Promise.all(PROVIDER_ORDER.map(id => loadProvider(id, refresh === true || (Array.isArray(refresh) && refresh.includes(id)))))
  const models: CatalogModel[] = []
  for (const r of results) {
    models.push(...r.models)
    // A model name the user typed for a provider (e.g. a custom or local model) is kept even if the list does not contain it.
    const manual = providerConfig(r.status.provider).defaultModel
    if (manual && !r.models.some(m => m.modelId === manual)) models.push({ id: `${r.status.provider}:${manual}`, provider: r.status.provider, modelId: manual, name: manual, access: getDef(r.status.provider).local ? 'local' : 'unknown', available: true, source: 'manual', note: 'Added manually' })
  }
  return { models, providers: results.map(r => r.status) }
}
