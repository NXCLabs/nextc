// Pure helpers over the model catalogue. Shared by the main process (tests) and the renderer (model selector).
import type { CatalogModel, ProviderId } from './types'

export type AccessFilter = 'all' | 'free' | 'paid' | 'local'

export function formatContext(n?: number): string | undefined {
  if (!n || n <= 0) return undefined
  if (n >= 1_000_000) return `${+(n / 1_000_000).toFixed(1)}M`
  return `${Math.round(n / 1000)}k`
}
export function formatPrice(p?: { inputPerM?: number; outputPerM?: number }): string | undefined {
  if (!p || (p.inputPerM === undefined && p.outputPerM === undefined)) return undefined
  const f = (x?: number) => (x === undefined ? '?' : x === 0 ? '0' : x < 0.01 ? x.toFixed(4) : x < 1 ? x.toFixed(2) : +x.toFixed(2) + '')
  return `$${f(p.inputPerM)} / $${f(p.outputPerM)} per 1M`
}

/** Case-insensitive match on name, model id and provider; every whitespace-separated term must match. */
export function searchModels(models: CatalogModel[], query: string): CatalogModel[] {
  const terms = query.toLowerCase().split(/\s+/).filter(Boolean)
  if (!terms.length) return models
  return models.filter(m => { const hay = `${m.name} ${m.modelId} ${m.provider}`.toLowerCase(); return terms.every(t => hay.includes(t)) })
}
export function filterModels(models: CatalogModel[], o: { access?: AccessFilter; providers?: ProviderId[]; onlyAvailable?: boolean }): CatalogModel[] {
  return models.filter(m => (!o.access || o.access === 'all' || m.access === o.access) && (!o.providers || o.providers.includes(m.provider)) && (!o.onlyAvailable || m.available))
}
export function groupByProvider(models: CatalogModel[], order: ProviderId[]): { provider: ProviderId; models: CatalogModel[] }[] {
  const by = new Map<ProviderId, CatalogModel[]>()
  for (const m of models) { if (!by.has(m.provider)) by.set(m.provider, []); by.get(m.provider)!.push(m) }
  return order.filter(p => by.has(p)).map(p => ({ provider: p, models: by.get(p)! }))
}
export const modelKey = (provider: ProviderId, modelId: string) => `${provider}:${modelId}`
