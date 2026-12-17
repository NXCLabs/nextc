import path from 'node:path'
import { getDataDir } from './paths'
import { readJson, writeJson } from './json'
import { keyStorageKind } from './secrets'
import { getApiKey } from '../auth'
import { importLegacy } from '../auth/credentials'
import { getDef, normalizeBaseUrl } from '../providers/definitions'
import { PROVIDER_IDS, type ProviderId, type PublicSettings, type AgentConfig, type ModelSelection, type ModelSettings } from '../../shared/types'

/** What is stored in settings.json: preferences only. API keys and OAuth tokens live in credentials.json (see auth/credentials.ts). */
interface Stored extends Omit<PublicSettings, 'providers' | 'keyStorage'> {
  providers: Record<ProviderId, { baseUrl: string; defaultModel?: string; apiKeyEnc?: string /* legacy (<0.3), migrated on load */; enabled?: boolean /* legacy */ }>
}

export const DEFAULT_SHORTCUTS: Record<string, string> = {
  newSession: 'Mod+N', focusComposer: 'Mod+L', toggleRightPanel: 'Mod+J', toggleTerminal: 'Mod+`',
  quickOpen: 'Mod+P', openSettings: 'Mod+,', cycleMode: 'Shift+Tab', stopRun: 'Mod+.', toggleSidebar: 'Mod+B', openModels: 'Mod+K'
}

function defaults(): Stored {
  const providers = {} as Stored['providers']
  for (const id of PROVIDER_IDS) providers[id] = { baseUrl: getDef(id).defaultBaseUrl }
  const agents: Record<string, AgentConfig> = {}
  for (const r of ['architect', 'developer', 'debugger', 'reviewer', 'tester']) agents[r] = { enabled: true, model: null, extraInstructions: '' }
  return {
    providers, selection: null, recentModels: [], onboardingDone: false, modelSettings: {}, customInstructions: '',
    permissions: { autoAcceptEdits: false, autoApproveReadOnlyCommands: true, passSecretEnv: false, commandTimeoutSec: 120, maxStepsPerRun: 40 },
    shortcuts: { ...DEFAULT_SHORTCUTS },
    appearance: {
      theme: 'forest',
      accent: '#a3a3a3',
      fontScale: 1,
      reduceMotion: false
    },
    flow: { approval: 'plan', maxFixAttempts: 2 },
    agents, mcpServers: []
  }
}

let cache: Stored | null = null
const file = () => path.join(getDataDir(), 'settings.json')
export function resetSettingsCache() { cache = null }

function load(): Stored {
  if (cache) return cache
  const d = defaults()
  const s = readJson<Partial<Stored>>(file(), {})
  cache = {
    ...d, ...s,
    providers: Object.fromEntries(PROVIDER_IDS.map(id => [id, { ...d.providers[id], ...(s.providers?.[id] || {}) }])) as Stored['providers'],
    permissions: { ...d.permissions, ...(s.permissions || {}) },
    shortcuts: { ...d.shortcuts, ...(s.shortcuts || {}) },
    appearance: { ...d.appearance, ...(s.appearance || {}) },
    flow: { ...d.flow, ...(s.flow || {}) },
    agents: { ...d.agents, ...(s.agents || {}) },
    modelSettings: s.modelSettings || {}, mcpServers: s.mcpServers || [], recentModels: s.recentModels || [], onboardingDone: !!s.onboardingDone
  }
  // Migration from earlier versions: keys moved into the separate credential store; people who were already set up skip onboarding.
  let migrated = false
  for (const id of PROVIDER_IDS) {
    const p = cache.providers[id]
    if (p.apiKeyEnc) { importLegacy(id, p.apiKeyEnc); delete p.apiKeyEnc; migrated = true }
    delete p.enabled
  }
  if (migrated || cache.selection) cache.onboardingDone = true
  if (migrated) save()
  return cache
}
function save() { if (cache) writeJson(file(), cache) }

export function getPublicSettings(): PublicSettings {
  const s = load()
  const providers = {} as PublicSettings['providers']
  for (const id of PROVIDER_IDS) providers[id] = { baseUrl: s.providers[id].baseUrl, defaultModel: s.providers[id].defaultModel }
  const { providers: _p, ...rest } = s
  return { ...rest, providers, keyStorage: keyStorageKind() }
}
export function updateSettings(patch: Partial<PublicSettings>): PublicSettings {
  const s = load()
  if (patch.providers) for (const id of PROVIDER_IDS) {
    const p = patch.providers[id]; if (!p) continue
    s.providers[id].baseUrl = (p.baseUrl || '').trim().replace(/\/+$/, '') || getDef(id).defaultBaseUrl
    const dm = (p.defaultModel || '').trim(); if (dm) s.providers[id].defaultModel = dm; else delete s.providers[id].defaultModel
  }
  const { providers: _p, keyStorage: _k, ...rest } = patch as any
  Object.assign(s, Object.fromEntries(Object.entries(rest).filter(([, v]) => v !== undefined)))
  save()
  return getPublicSettings()
}
/** Remember a model as recently used (most recent first, at most 8). */
export function pushRecentModel(sel: ModelSelection) {
  const s = load()
  s.recentModels = [sel, ...s.recentModels.filter(m => !(m.provider === sel.provider && m.model === sel.model))].slice(0, 8)
  save()
}
export const allApiKeys = (): string[] => PROVIDER_IDS.map(getApiKey).filter(k => k.length >= 8)
export function providerConfig(id: ProviderId) { const p = load().providers[id]; return { baseUrl: normalizeBaseUrl(id, p.baseUrl), apiKey: getApiKey(id), defaultModel: p.defaultModel } }
export function modelSettingsFor(sel: ModelSelection): ModelSettings { return load().modelSettings[`${sel.provider}:${sel.model}`] || {} }
export function rawSettings(): Stored { return load() }
export function persistSettings() { save() }
