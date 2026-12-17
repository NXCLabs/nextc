import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { setDataDir } from '../src/main/store/paths'
import { setSink } from '../src/main/bus'
import { startMock } from './mock'
import { getProvider, ProviderError, type StreamRequest } from '../src/main/providers'
import { mistralId, toOpenAIMessages } from '../src/main/providers/openai'
import { addWorkspace, setTrust } from '../src/main/store/workspaces'
import { createSession } from '../src/main/store/sessions'
import { updateSettings, getPublicSettings } from '../src/main/store/settings'
import { setCredential } from '../src/main/auth/credentials'
import { runAgent } from '../src/main/agent/engine'
import type { ProviderId, ChatMessage } from '../src/shared/types'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nextc-prov-'))
setDataDir(path.join(tmp, 'data'))
setSink(() => {})
process.env.NEXTC_STALL_MS = '350'      // shorten the stall watchdog for tests
process.env.NEXTC_CONNECT_MS = '350'    // and the connect timeout
let pass = 0
const ok = (n: string) => { pass++; console.log('  ✓', n) }

async function main() {
  const mock = await startMock()
  const run = (id: ProviderId, base: string, model: string, over: Partial<StreamRequest> = {}) => {
    const text: string[] = [], starts: string[] = []
    const p = getProvider(id).stream({ model, system: 'sys', messages: [{ role: 'user', parts: [{ type: 'text', text: 'hi' }] }], tools: [{ name: 'read_file', description: 'd', schema: { type: 'object', properties: { path: { type: 'string' } } } }], signal: new AbortController().signal, cfg: { baseUrl: base, apiKey: 'k-test-123456' }, ...over }, e => { if (e.type === 'text') text.push(e.text); else starts.push(e.name) })
    return { p, text, starts }
  }
  const last = () => mock.requests.at(-1)!

  console.log('Every provider streams through the shared engine')
  const cases: [ProviderId, string, string][] = [['anthropic', mock.url + '/anthropic', 'claude-x'], ['openai', mock.url + '/openai/v1', 'gpt-x'], ['google', mock.url + '/gemini/v1beta/openai', 'models/gemini-2.5-flash'], ['groq', mock.url + '/groq/openai/v1', 'llama-3.3-70b-versatile'], ['mistral', mock.url + '/mistral/v1', 'codestral-latest'], ['openrouter', mock.url + '/or/api/v1', 'openrouter/free'], ['ollama', mock.url + '/ollama', 'qwen2.5-coder:7b'], ['openai-compatible', mock.url + '/custom/v1', 'my-model']]
  for (const [id, base, model] of cases) {
    mock.script.push({ text: 'Hello world from the stream', tools: [{ name: 'read_file', args: { path: 'src/a.ts', offset: 2 } }] })
    const r = run(id, base, model); const res = await r.p
    assert.equal(r.text.join(''), 'Hello world from the stream')
    const tu = res.parts.find(p => p.type === 'tool_use') as any
    assert.deepEqual(tu.input, { path: 'src/a.ts', offset: 2 }); assert.equal(res.stopReason, 'tool_use'); assert.deepEqual(r.starts, ['read_file'])
    ok(`${id}: streams text, assembles tool-call arguments, reports the stop reason`)
  }

  console.log('Provider-specific request handling')
  mock.script.push({ text: 'x' }); await run('google', mock.url + '/gemini/v1beta/openai', 'models/gemini-2.5-flash').p
  assert.equal(last().url, '/gemini/v1beta/openai/chat/completions'); assert.equal(last().body.model, 'gemini-2.5-flash'); ok('google: OpenAI-compatible endpoint, "models/" prefix stripped')
  mock.script.push({ text: 'x' }); await run('openrouter', mock.url + '/or/api/v1', 'openrouter/free').p
  assert.equal(last().headers.authorization, 'Bearer k-test-123456'); assert.equal(last().headers['x-title'], 'NextC'); assert.equal(last().body.model, 'openrouter/free'); ok('openrouter: bearer auth, app title header, keep-alive comments ignored')
  mock.script.push({ text: 'x' }); await run('groq', mock.url + '/groq/openai/v1', 'm', { maxTokens: 500 }).p
  assert.equal(last().body.stream_options, undefined); assert.equal(last().body.max_tokens, 500); assert.equal(last().body.max_completion_tokens, undefined); ok('groq: plain max_tokens, no stream_options')
  mock.script.push({ text: 'x' }); await run('openai', mock.url + '/openai/v1', 'm', { maxTokens: 500 }).p
  assert.equal(last().body.max_completion_tokens, 500); assert.deepEqual(last().body.stream_options, { include_usage: true }); ok('openai: max_completion_tokens and usage reporting')
  mock.script.push({ text: 'x' }); await run('ollama', mock.url + '/ollama', 'm').p
  assert.equal(last().url, '/ollama/v1/chat/completions'); ok('ollama: bare host is normalised to the /v1 endpoint')
  mock.script.push({ text: 'x' }); await run('openai-compatible', mock.url + '/custom/v1', 'm', { cfg: { baseUrl: mock.url + '/custom/v1', apiKey: '' } }).p
  assert.equal(last().headers.authorization, undefined); ok('custom endpoint: no Authorization header when no key is set')

  const hist = (id: string): StreamRequest['messages'] => [{ role: 'user', parts: [{ type: 'text', text: 'go' }] }, { role: 'assistant', parts: [{ type: 'tool_use', id, name: 'read_file', input: { path: 'a' }, meta: { extra_content: { google: { thought_signature: 'abc' } } } }] }, { role: 'user', parts: [{ type: 'tool_result', toolUseId: id, name: 'read_file', content: 'file text' }] }]
  mock.script.push({ text: 'x' }); await run('mistral', mock.url + '/mistral/v1', 'm', { messages: hist('call_abc-123_long') }).p
  const m = last().body.messages
  const callId = m.find((x: any) => x.tool_calls).tool_calls[0].id, resId = m.find((x: any) => x.role === 'tool').tool_call_id
  assert.match(callId, /^[A-Za-z0-9]{9}$/); assert.equal(callId, resId); assert.equal(mistralId('abcDEF123'), 'abcDEF123'); assert.equal(mistralId('call_abc-123_long'), mistralId('call_abc-123_long')); ok('mistral: tool-call ids become 9 alphanumeric characters, consistently for call and result')
  mock.script.push({ text: 'x' }); await run('google', mock.url + '/gemini/v1beta/openai', 'm', { messages: hist('call_0') }).p
  assert.deepEqual(last().body.messages.find((x: any) => x.tool_calls).tool_calls[0].extra_content, { google: { thought_signature: 'abc' } }); ok('google: thought signatures are echoed back on tool calls')
  mock.script.push({ text: 'x' }); await run('openai', mock.url + '/openai/v1', 'm', { messages: hist('call_0') }).p
  assert.equal(last().body.messages.find((x: any) => x.tool_calls).tool_calls[0].extra_content, undefined); ok('other providers never receive Google-specific fields')
  mock.script.push({ tools: [{ name: 'read_file', args: { path: 'a' } }] }); const g = await run('google', mock.url + '/gemini/v1beta/openai', 'm').p
  assert.deepEqual((g.parts.find(p => p.type === 'tool_use') as any).meta, { extra_content: { google: { thought_signature: 'sig-0' } } }); ok('google: thought signatures are captured from the stream')
  assert.equal(toOpenAIMessages('s', hist('call_0'), {}).filter((x: any) => x.role === 'tool').length, 1); ok('history conversion pairs every tool call with its result')
  const imageHistory: StreamRequest['messages'] = [{
    role: 'user',
    parts: [
      { type: 'text', text: 'Describe this screenshot' },
      { type: 'image', mediaType: 'image/png', data: 'c2NyZWVuc2hvdA==', name: 'screen.png' }
    ]
  }]
  const unsupportedImageMessages = toOpenAIMessages('s', imageHistory, {}, false)
  assert.equal(typeof unsupportedImageMessages[1].content, 'string')
  assert.match(unsupportedImageMessages[1].content, /does not support image input/)
  const supportedImageMessages = toOpenAIMessages('s', imageHistory)
  assert.ok(Array.isArray(supportedImageMessages[1].content))
  ok('providers without image support receive string-only user content and an explicit attachment notice')

  console.log('Failures are classified and reported helpfully')
  const fail = async (id: ProviderId, base: string, model: string) => { const r = run(id, base, model); try { await r.p } catch (e: any) { return { e, text: r.text.join('') } } throw new Error('expected failure') }
  let f = await fail('groq', mock.url + '/custom/v1', 'fault-401')
  assert.ok(f.e instanceof ProviderError); assert.equal(f.e.kind, 'auth'); assert.equal(f.e.status, 401); assert.match(f.e.message, /rejected the credentials/); assert.match(f.e.message, /console\.groq\.com\/keys/); ok('401: classified as an authentication failure and points at where to fix the key')
  f = await fail('openrouter', mock.url + '/custom/v1', 'fault-401'); assert.match(f.e.message, /Reconnect your OpenRouter account/); ok('401 on OpenRouter tells the user to reconnect the account')
  const before = mock.requests.length
  mock.script.push({ text: 'recovered' }); const r429 = run('openai-compatible', mock.url + '/custom/v1', 'fault-429-once'); const res429 = await r429.p
  assert.equal(mock.requests.length - before, 2); assert.equal(res429.stopReason, 'end'); ok('429: rate limit is retried with backoff and then succeeds')
  f = await fail('openai-compatible', mock.url + '/custom/v1', 'fault-500'); assert.equal(f.e.kind, 'outage'); assert.equal(f.e.status, 500); ok('500: provider outage is retried, then reported as an outage')
  f = await fail('openai-compatible', mock.url + '/custom/v1', 'fault-hang'); assert.equal(f.e.kind, 'timeout'); assert.match(f.e.message, /did not respond/); ok('no response: connect timeout is enforced')
  f = await fail('openai-compatible', 'http://127.0.0.1:1/v1', 'm'); assert.equal(f.e.kind, 'network'); assert.match(f.e.message, /could not reach/); ok('unreachable host: reported as a network error')
  const abortedBefore = mock.aborted
  f = await fail('openai-compatible', mock.url + '/custom/v1', 'fault-stall'); assert.equal(f.e.kind, 'timeout'); assert.match(f.e.message, /stopped sending data/); assert.equal(f.text, 'start'); ok('stalled stream: abandoned after the idle timeout, partial text preserved')
  await new Promise(r => setTimeout(r, 100)); assert.equal(mock.aborted, abortedBefore + 1); ok('stalled stream: the connection to the provider is closed')
  f = await fail('openai-compatible', mock.url + '/custom/v1', 'fault-cut'); assert.equal(f.e.kind, 'interrupted'); assert.equal(f.text, 'partial answer'); ok('connection dropped mid-stream: reported as interrupted with the partial text kept')
  const strict = await run('openrouter', mock.url + '/or/api/v1', 'fault-noterm').p; assert.equal(strict.stopReason, 'interrupted'); ok('stream that ends without a terminator is flagged as interrupted')
  const lenient = await run('openai-compatible', mock.url + '/custom/v1', 'fault-noterm').p; assert.equal(lenient.stopReason, 'end'); ok('custom endpoints that omit the terminator are tolerated')
  const empty = await run('openrouter', mock.url + '/or/api/v1', 'fault-empty').p; assert.equal(empty.parts.length, 0); ok('empty response yields no parts (the engine turns that into a message)')

  console.log('Cancellation')
  const ac = new AbortController(); const ab0 = mock.aborted
  const slow = run('openai-compatible', mock.url + '/custom/v1', 'fault-slow', { signal: ac.signal }); setTimeout(() => ac.abort(), 150)
  const t0 = Date.now(); await assert.rejects(slow.p, (e: any) => e.name === 'AbortError'); assert.ok(Date.now() - t0 < 1000)
  await new Promise(r => setTimeout(r, 100)); assert.equal(mock.aborted, ab0 + 1); assert.ok(slow.text.length > 0 && slow.text.length < 60); ok('abort stops the stream within a moment and closes the provider connection')

  console.log('Engine reports provider failures to the user')
  const wsPath = path.join(tmp, 'proj'); fs.mkdirSync(wsPath, { recursive: true }); fs.writeFileSync(path.join(wsPath, 'a.txt'), 'x')
  const ws = setTrust(addWorkspace(wsPath).id, true)
  updateSettings({ providers: { ...getPublicSettings().providers, 'openai-compatible': { baseUrl: mock.url + '/custom/v1' }, openrouter: { baseUrl: mock.url + '/or/api/v1' } } })
  const go = async (model: { provider: ProviderId; model: string }) => { const session = createSession(ws.id, 'agent'); session.messages.push({ id: 'u', role: 'user', parts: [{ type: 'text', text: 'hi' }], createdAt: Date.now() }); const r = await runAgent({ workspace: ws, session, mode: 'ask', role: 'default', model, label: 'x', signal: new AbortController().signal }); return { r, msg: session.messages.filter(m => m.role === 'assistant').at(-1) as ChatMessage } }
  let e = await go({ provider: 'openrouter', model: 'openrouter/free' })
  assert.equal(e.r.status, 'error'); assert.equal(e.msg.errorKind, 'auth'); assert.match(e.msg.error!, /not connected/); ok('using a provider that is not connected explains how to connect it')
  setCredential('openrouter', 'sk-or-v1-testkey000000000000', 'oauth', 'test')
  e = await go({ provider: 'openai-compatible', model: 'fault-cut' }); assert.equal(e.msg.errorKind, 'interrupted'); assert.equal((e.msg.parts[0] as any).text, 'partial answer'); ok('a dropped connection keeps the partial answer and says what happened')
  e = await go({ provider: 'openrouter', model: 'fault-noterm' }); assert.equal(e.msg.errorKind, 'interrupted'); assert.match(e.msg.error!, /cut off/); ok('an unterminated stream is reported as cut off')
  e = await go({ provider: 'openai-compatible', model: 'fault-401' }); assert.equal(e.msg.errorKind, 'auth'); assert.equal(e.msg.errorProvider, 'openai-compatible'); ok('an authentication failure carries its kind and provider so the UI can offer a fix')
  e = await go({ provider: 'openrouter', model: 'fault-empty' }); assert.match(e.msg.error!, /empty response/); ok('an empty response is reported, not silently ignored')
  assert.ok(getPublicSettings().recentModels.some(m => m.model === 'fault-401')); ok('models that were used are remembered as recent')
  mock.close(); console.log(`\n${pass} checks passed`)
}
main().then(() => process.exit(0), e => { console.error('\nFAILED:', e); process.exit(1) })
