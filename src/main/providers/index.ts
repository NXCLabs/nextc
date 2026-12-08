import type { ProviderId } from '../../shared/types'
import { anthropic } from './anthropic'
import { getDef, PROVIDER_ORDER } from './definitions'
import { openaiCompat } from './openai'
import type { Provider } from './types'

const registry = Object.fromEntries(PROVIDER_ORDER.map(id => [id, getDef(id).protocol === 'anthropic' ? anthropic : openaiCompat(id)])) as Record<ProviderId, Provider>
export const getProvider = (id: ProviderId): Provider => registry[id]
export * from './types'
