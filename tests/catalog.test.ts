import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { setDataDir } from '../src/main/store/paths'
import { setSink } from '../src/main/bus'
import { startMock } from './mock'
import { configureAuth, saveApiKey } from '../src/main/auth'
import { removeCredential, setCredential } from '../src/main/auth/credentials'
import { getCatalog, invalidateProvider } from '../src/main/catalog/catalog'
import { testProvider } from '../src/main/catalog/test'
import { ollamaStatus } from '../src/main/catalog/ollama'
import { getPublicSettings, updateSettings } from '../src/main/store/settings'
import { filterModels, formatContext, formatPrice, groupByProvider, modelKey, searchModels } from '../src/shared/catalog'
import { PROVIDER_ORDER, providerMeta } from '../src/main/providers/definitions'
import type { CatalogModel, ProviderId } from '../src/shared/types'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nextc-cat-'))
setDataDir(path.join(tmp, 'data')); setSink(() => {})
let pass = 0
const ok = (n: string) => { pass++; console.log('  ✓', n) }

async function main() {
  const mock = await startMock()
  configureAuth({ onChange: invalidateProvider }) // as in the app: changing credentials drops that provider's cached list
 const base: Record<ProviderId, string> = {
  openrouter: '/or/api/v1',
  anthropic: '/anthropic',
  openai: '/openai/v1',
  google: '/gemini/v1beta/openai',
  groq: '/groq/openai/v1',
  mistral: '/mistral/v1',
  ollama: '/ollama',
  'openai-compatible': '/custom/v1',
  'nextc-free': '/nextc-free/v1'
  }
  updateSettings({ providers: Object.fromEntries(PROVIDER_ORDER.map(id => [id, { baseUrl: mock.url + base[id] }])) as any })
  const by = (models: CatalogModel[], id: ProviderId, modelId: string) => models.find(m => m.provider === id && m.modelId === modelId)!
  const count = (p: string) => mock.requests.filter(r => r.url.split('?')[0] === p).length

  console.log('Provider definitions')
  const meta = providerMeta()
  assert.deepEqual(Object.keys(meta).sort(), [...PROVIDER_ORDER].sort()); assert.ok(!JSON.stringify(meta).toLowerCase().includes('zen')); ok('all providers are defined and nothing mentions zenAI')
  assert.equal(meta.openrouter.recommended, true); assert.deepEqual(meta.openrouter.auth, ['oauth', 'api-key']); assert.equal(meta.openrouter.suggestedModel, 'openrouter/free'); assert.equal(meta.ollama.needsKey, false); assert.equal(meta['openai-compatible'].defaultBaseUrl, 'http://localhost:8000/v1'); assert.equal(meta.ollama.defaultBaseUrl, 'http://localhost:11434/v1'); assert.equal(meta.google.defaultBaseUrl, 'https://generativelanguage.googleapis.com/v1beta/openai'); ok('defaults match the specification (OpenRouter OAuth first, Ollama and custom endpoint URLs, Gemini OpenAI-compatible base)')
  assert.ok(!('github' in meta)); ok('GitHub Models is not offered (the service was retired on 30 July 2026)')

  console.log('Discovery without any account')
  let cat = await getCatalog(true)
  const or = cat.providers.find(p => p.provider === 'openrouter')!
  assert.equal(or.ok, true); assert.equal(or.source, 'api'); ok('the OpenRouter catalogue loads without signing in')
  const free = by(cat.models, 'openrouter', 'openrouter/free')
  assert.equal(free.access, 'free'); assert.equal(free.tools, true); assert.equal(free.vision, true); assert.equal(free.contextWindow, 200000); ok('free models are identified from zero pricing, with verified capabilities')
  const son = by(cat.models, 'openrouter', 'anthropic/claude-sonnet-4.5')
  assert.equal(son.access, 'paid'); assert.ok(Math.abs(son.pricing!.inputPerM! - 3) < 1e-9 && Math.abs(son.pricing!.outputPerM! - 15) < 1e-9); assert.equal(son.reasoning, true); ok('paid models carry per-million-token pricing')
  const auto = by(cat.models, 'openrouter', 'openrouter/auto'); assert.equal(auto.access, 'unknown'); assert.equal(auto.pricing, undefined); ok('routers with dynamic pricing are not labelled free or paid')
  const bare = by(cat.models, 'openrouter', 'plain/no-metadata'); assert.equal(bare.tools, undefined); assert.equal(bare.vision, undefined); assert.equal(bare.contextWindow, undefined); ok('capabilities that the provider did not report are left unknown, never invented')
  assert.ok(!cat.models.some(m => m.modelId === 'google/imagen-like')); ok('models that cannot output text are left out')
  for (const id of ['groq', 'mistral', 'google', 'anthropic'] as ProviderId[]) { const s = cat.providers.find(p => p.provider === id)!; assert.equal(s.needsAuth, true); assert.equal(s.ok, false) }
  assert.equal(cat.providers.find(p => p.provider === 'openai')!.needsAuth, true); ok('providers whose lists need a key say so')
  const gp = by(cat.models, 'groq', 'llama-3.3-70b-versatile'); assert.equal(gp.source, 'preset'); assert.equal(gp.access, 'unknown'); assert.equal(gp.tools, undefined); assert.match(gp.note!, /confirm/); ok('the suggested model appears as a clearly-labelled preset, with no claimed capabilities or free status')
  const nextcFree = cat.models.filter(m => m.provider === 'nextc-free')
  assert.deepEqual(nextcFree.map(m => [m.modelId, m.name]), [
    ['@cf/zai-org/glm-4.7-flash', 'GLM 4.7 Flash'],
    ['@cf/google/gemma-4-26b-a4b-it', 'Gemma 4 26B'],
    ['@cf/meta/llama-4-scout-17b-16e-instruct', 'Llama 4 Scout'],
    ['@cf/qwen/qwen3.8-27b', 'Qwen 3.8 27B'],
    ['@cf/openai/gpt-oss-120b', 'GPT-OSS 120B']
  ])
  assert.ok(nextcFree.every(m => m.source === 'api' && m.access === 'free'))
  ok('NextC Free models discovered from the API keep their friendly preset labels')
  const oll = cat.models.filter(m => m.provider === 'ollama')
  assert.ok(oll.every(m => m.access === 'local')); assert.equal(by(cat.models, 'ollama', 'qwen2.5-coder:7b').tools, true); assert.equal(by(cat.models, 'ollama', 'qwen2.5-coder:7b').contextWindow, 32768); assert.equal(by(cat.models, 'ollama', 'llava:7b').vision, true); assert.equal(by(cat.models, 'ollama', 'llava:7b').tools, false); assert.equal(by(cat.models, 'ollama', 'old-model:latest').tools, undefined); ok('local Ollama models are listed with verified tool/vision support and context length')
  assert.equal(by(cat.models, 'openai-compatible', 'my-local-model').access, 'local'); ok('models on a local custom endpoint are labelled local')

  console.log('Discovery with accounts connected')
  saveApiKey('groq', 'gsk_testkey0000000'); saveApiKey('mistral', 'mistral-testkey0000'); saveApiKey('google', 'AIzaTestKey000000000'); saveApiKey('anthropic', 'sk-ant-testkey000000'); saveApiKey('openai', 'sk-openai-testkey0000')
  cat = await getCatalog(true)
  const groq = cat.models.filter(m => m.provider === 'groq')
  assert.deepEqual(groq.map(m => m.modelId).sort(), ['llama-3.3-70b-versatile', 'retired-model']); assert.equal(by(groq, 'groq', 'retired-model').available, false); assert.equal(by(groq, 'groq', 'llama-3.3-70b-versatile').contextWindow, 131072); assert.equal(by(groq, 'groq', 'llama-3.3-70b-versatile').source, 'api'); ok('Groq: non-chat models are dropped and inactive models are marked unavailable')
  const mis = cat.models.filter(m => m.provider === 'mistral')
  assert.deepEqual(mis.map(m => m.modelId).sort(), ['codestral-latest', 'old-model', 'pixtral-large-latest']); assert.equal(by(mis, 'mistral', 'codestral-latest').tools, true); assert.equal(by(mis, 'mistral', 'codestral-latest').vision, false); assert.equal(by(mis, 'mistral', 'pixtral-large-latest').vision, true); assert.equal(by(mis, 'mistral', 'old-model').available, false); assert.equal(by(mis, 'mistral', 'pixtral-large-latest').available, false); assert.match(by(mis, 'mistral', 'pixtral-large-latest').note!, /Deprecated 2020-01-01/); ok('Mistral: real capabilities, and archived or deprecated models are marked unavailable')
  const gem = cat.models.filter(m => m.provider === 'google'); assert.deepEqual(gem.map(m => m.modelId), ['gemini-2.5-flash']); assert.equal(gem[0].name, 'Gemini 2.5 Flash'); assert.equal(gem[0].contextWindow, 1048576); assert.equal(gem[0].reasoning, true); ok('Gemini: chat models only, with display names and limits')
  assert.deepEqual(cat.models.filter(m => m.provider === 'anthropic').map(m => [m.modelId, m.name, m.contextWindow]), [['claude-x', 'Claude X', 200000]]); assert.deepEqual(cat.models.filter(m => m.provider === 'openai').map(m => m.modelId), ['gpt-4o-mini']); ok('Anthropic and OpenAI lists load and exclude non-chat models')
  assert.ok(cat.providers.every(p => p.ok)); ok('every provider reports a healthy status once connected')

  console.log('Caching and failure handling')
  const n0 = count('/groq/openai/v1/models'); await getCatalog(); assert.equal(count('/groq/openai/v1/models'), n0); ok('repeat lookups use the cache')
  await getCatalog(['groq']); assert.equal(count('/groq/openai/v1/models'), n0 + 1); ok('a single provider can be refreshed')
  setCredential('groq', 'gsk_wrongwrongwrong', 'api') // changed behind the scenes (no cache invalidation)
  cat = await getCatalog(['groq']); const gs = cat.providers.find(p => p.provider === 'groq')!
  assert.equal(gs.ok, false); assert.equal(gs.cached, true); assert.match(gs.error!, /rejected the credentials/); assert.equal(cat.models.filter(m => m.provider === 'groq').length, 2); ok('a refresh that fails (bad key) keeps the last good list and reports why')
  saveApiKey('groq', 'gsk_wrongwrongwrong2'); cat = await getCatalog(); const g2 = cat.providers.find(p => p.provider === 'groq')!
  assert.equal(g2.ok, false); assert.equal(g2.source, 'preset'); assert.ok(cat.models.filter(m => m.provider === 'groq').every(m => m.source === 'preset')); ok('changing a credential discards that provider’s cached list; a failed first load falls back to presets')
  updateSettings({ providers: { ...getPublicSettings().providers, ollama: { baseUrl: mock.url + '/ollama', defaultModel: 'my-custom:3b' } } })
  cat = await getCatalog(); const man = by(cat.models, 'ollama', 'my-custom:3b'); assert.equal(man.source, 'manual'); assert.equal(man.access, 'local'); ok('a model name the user typed is kept in the catalogue')

  console.log('Search, filters and formatting')
  const all = cat.models
  assert.equal(searchModels(all, 'llama free').some(m => m.modelId === 'meta-llama/llama-3.3-70b-instruct:free'), true); assert.equal(searchModels(all, 'CODESTRAL').length >= 1, true); assert.equal(searchModels(all, 'zzzz-nothing').length, 0); assert.equal(searchModels(all, '').length, all.length); ok('search matches name, id and provider (case-insensitive, every term)')
  assert.ok(filterModels(all, { access: 'free' }).every(m => m.access === 'free') && filterModels(all, { access: 'free' }).length === 7); assert.ok(filterModels(all, { access: 'local' }).every(m => m.access === 'local')); assert.ok(filterModels(all, { onlyAvailable: true }).every(m => m.available)); assert.ok(filterModels(all, { providers: ['groq'] }).every(m => m.provider === 'groq')); ok('filters by free, paid, local, availability and provider')
  assert.deepEqual(groupByProvider(all, PROVIDER_ORDER).map(g => g.provider), PROVIDER_ORDER.filter(p => all.some(m => m.provider === p))); assert.equal(modelKey('groq', 'x'), 'groq:x'); ok('models group by provider in a stable order')
  assert.equal(formatContext(131072), '131k'); assert.equal(formatContext(1_000_000), '1M'); assert.equal(formatContext(200000), '200k'); assert.equal(formatContext(undefined), undefined); assert.equal(formatPrice({ inputPerM: 3, outputPerM: 15 }), '$3 / $15 per 1M'); assert.equal(formatPrice({ inputPerM: 0, outputPerM: 0 }), '$0 / $0 per 1M'); assert.equal(formatPrice({ inputPerM: 0.15, outputPerM: 0.6 }), '$0.15 / $0.60 per 1M'); assert.equal(formatPrice(undefined), undefined); ok('prices and context windows are formatted for display')

  console.log('Connection tests')
  setCredential('openrouter', 'sk-or-v1-testkey000000000000', 'oauth', 'x')
  let t = await testProvider('openrouter', mock.url + '/or/api/v1'); assert.equal(t.ok, true); assert.match(t.message, /Connected to OpenRouter/); ok('OpenRouter: the key itself is verified, not just the public model list')
  setCredential('openrouter', 'sk-or-v1-WRONG00000000000000', 'oauth', 'x'); t = await testProvider('openrouter', mock.url + '/or/api/v1'); assert.equal(t.ok, false); assert.equal(t.kind, 'auth'); assert.match(t.message, /Reconnect/); ok('OpenRouter: a revoked or wrong key is reported as an authentication problem')
  saveApiKey('mistral', 'mistral-testkey0000'); t = await testProvider('mistral'); assert.equal(t.ok, true); assert.equal(t.modelCount, 3); ok('API-key providers are verified with a real request')
  saveApiKey('mistral', 'mistral-wrongkey00000'); t = await testProvider('mistral'); assert.equal(t.ok, false); assert.equal(t.kind, 'auth'); ok('a wrong API key fails the test as an authentication problem')
  t = await testProvider('anthropic'); assert.equal(t.ok, true); removeCredential('groq'); t = await testProvider('groq'); assert.equal(t.ok, false); assert.equal(t.kind, 'auth'); assert.match(t.message, /Add an API key/); ok('a provider without a key explains what to add')
  updateSettings({ providers: { ...getPublicSettings().providers, ollama: { baseUrl: mock.url + '/ollama', defaultModel: 'qwen2.5-coder:7b' } } })
  t = await testProvider('ollama'); assert.equal(t.ok, true); assert.match(t.message, /0\.12\.3/); assert.doesNotMatch(t.message, /ollama pull/); ok('Ollama: running, with the chosen model installed')
  updateSettings({ providers: { ...getPublicSettings().providers, ollama: { baseUrl: mock.url + '/ollama', defaultModel: 'llama3.2:3b' } } }); t = await testProvider('ollama'); assert.match(t.message, /ollama pull llama3\.2:3b/); ok('Ollama: a missing model tells the user which command installs it')
  updateSettings({ providers: { ...getPublicSettings().providers, ollama: { baseUrl: 'http://127.0.0.1:1', defaultModel: 'qwen2.5-coder:7b' } } })
  const down = await ollamaStatus('http://127.0.0.1:1/v1'); assert.equal(down.running, false); t = await testProvider('ollama'); assert.equal(t.ok, false); assert.match(t.message, /not reachable|not running/i); assert.match(t.message, /ollama serve/); assert.match(t.message, /ollama\.com/); ok('Ollama: when it is not running, the user gets install and start guidance')
  updateSettings({ providers: { ...getPublicSettings().providers, 'openai-compatible': { baseUrl: mock.url + '/custom/v1', defaultModel: 'my-local-model' } } }); t = await testProvider('openai-compatible'); assert.equal(t.ok, true); ok('custom endpoint: connects and lists its models')
  updateSettings({ providers: { ...getPublicSettings().providers, 'openai-compatible': { baseUrl: mock.url + '/nomodels/v1', defaultModel: 'any-model' } } }); mock.script.push({ text: 'OK' }); t = await testProvider('openai-compatible'); assert.equal(t.ok, true); assert.match(t.message, /answered a test request/); ok('custom endpoint without /models: verified with one tiny real chat request')
  updateSettings({ providers: { ...getPublicSettings().providers, 'openai-compatible': { baseUrl: 'http://127.0.0.1:1/v1', defaultModel: 'any-model' } } }); t = await testProvider('openai-compatible'); assert.equal(t.ok, false); ok('custom endpoint: an unreachable server is reported')
  mock.close(); console.log(`\n${pass} checks passed`)
}
main().then(() => process.exit(0), e => { console.error('\nFAILED:', e); process.exit(1) })
