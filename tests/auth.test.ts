import assert from 'node:assert/strict'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { setDataDir, getDataDir } from '../src/main/store/paths'
import { setSink } from '../src/main/bus'
import { startMock } from './mock'
import { authStatus, authStatusAll, cancelConnect, configureAuth, connectProvider, disconnect, getApiKey, saveApiKey, submitAuthCode, allSecrets } from '../src/main/auth'
import { buildAuthUrl, challengeFor, exchangeCode, newVerifier } from '../src/main/auth/openrouter'
import { resetCredentialCache } from '../src/main/auth/credentials'
import { encryptSecret } from '../src/main/store/secrets'
import { getPublicSettings, resetSettingsCache } from '../src/main/store/settings'
import { redact } from '../src/main/security/redact'
import type { ConnectState } from '../src/shared/types'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nextc-auth-'))
setDataDir(path.join(tmp, 'data'))
let pass = 0
const ok = (n: string) => { pass++; console.log('  ✓', n) }
const states: ConnectState[] = []
setSink((ch, p) => { if (ch === 'auth:update') states.push(p as ConnectState) })
const waitFor = async (pred: () => boolean, ms = 4000) => { const t = Date.now(); while (!pred()) { if (Date.now() - t > ms) throw new Error('timeout waiting for condition'); await new Promise(r => setTimeout(r, 20)) } }
const lastState = () => states.at(-1)!
const file = (n: string) => path.join(getDataDir(), n)

async function main() {
  const mock = await startMock()
  const endpoints = { authUrl: mock.url + '/or/auth', apiBase: mock.url + '/or/api/v1' }
  let browser: (u: URL) => Promise<unknown> = async () => {}
  configureAuth({ endpoints, openUrl: url => { void browser(new URL(url)).catch(() => {}) }, timeoutMs: undefined })
  const callbackOf = (u: URL) => new URL(u.searchParams.get('callback_url')!)

  console.log('PKCE primitives')
  assert.equal(challengeFor('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk'), 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM'); ok('code_challenge matches the RFC 7636 test vector (S256)')
  const v = newVerifier(); assert.match(v, /^[A-Za-z0-9_-]{43}$/); assert.notEqual(v, newVerifier()); ok('code_verifier is 32 random bytes, base64url encoded, never repeated')
  const u = new URL(buildAuthUrl({ authUrl: 'https://openrouter.ai/auth', challenge: 'CH', state: 'ST', callbackUrl: 'http://localhost:4567/callback' }))
  assert.equal(u.origin + u.pathname, 'https://openrouter.ai/auth'); assert.equal(u.searchParams.get('callback_url'), 'http://localhost:4567/callback'); assert.equal(u.searchParams.get('code_challenge'), 'CH'); assert.equal(u.searchParams.get('code_challenge_method'), 'S256'); assert.equal(u.searchParams.get('state'), 'ST'); ok('authorisation URL has the documented parameters')

  console.log('OpenRouter sign-in (loopback callback)')
  mock.expectChallenge = undefined
  let seenUrl: URL | undefined
  browser = async url => { seenUrl = url; mock.expectChallenge = url.searchParams.get('code_challenge')!; await new Promise(r => setTimeout(r, 30)); const cb = callbackOf(url); const r = await fetch(`${cb.origin}/callback?code=goodcode&state=${url.searchParams.get('state')}`); assert.equal(r.status, 200) }
  states.length = 0
  const first = await connectProvider('openrouter')
  assert.equal(first.state, 'waiting'); assert.equal(first.mode, 'loopback'); assert.match(first.url!, /callback_url=http%3A%2F%2Flocalhost%3A\d+%2Fcallback/); ok('starts on a local port and builds the callback URL')
  await waitFor(() => lastState().state === 'connected'); ok('callback is handled and the account is connected')
  const exch = mock.requests.find(r => r.url.endsWith('/auth/keys'))!
  assert.equal(exch.body.code, 'goodcode'); assert.equal(exch.body.code_challenge_method, 'S256'); assert.match(exch.body.code_verifier, /^[A-Za-z0-9_-]{43}$/); ok('the code is exchanged at /auth/keys with the matching code_verifier (the server verified it against the challenge)')
  const st = authStatus('openrouter'); assert.equal(st.connected, true); assert.equal(st.method, 'oauth'); assert.match(st.label!, /OpenRouter/); ok('status shows a connected OAuth account')
  assert.equal(getApiKey('openrouter'), 'sk-or-v1-testkey000000000000'); ok('the key is available to the request engine')
  assert.ok(!fs.readFileSync(file('credentials.json'), 'utf8').includes('testkey0000')); ok('the key is encrypted on disk')
  for (const f of ['settings.json']) if (fs.existsSync(file(f))) assert.ok(!fs.readFileSync(file(f), 'utf8').includes('testkey0000')); ok('settings never contain credentials')
  const cb = callbackOf(seenUrl!); await assert.rejects(fetch(`${cb.origin}/callback?code=x&state=y`)); ok('the local callback server is shut down after sign-in')
  assert.ok(!states.some(s => JSON.stringify(s).includes('testkey0000'))); ok('the key never appears in progress events')

  console.log('Disconnect and reconnect')
  assert.equal(authStatusAll().openrouter.connected, true); const after = disconnect('openrouter'); assert.equal(after.openrouter.connected, false); assert.equal(getApiKey('openrouter'), ''); assert.ok(!fs.readFileSync(file('credentials.json'), 'utf8').includes('openrouter')); ok('disconnect removes the stored credential')
  mock.validCodes.add('goodcode'); states.length = 0; await connectProvider('openrouter'); await waitFor(() => lastState().state === 'connected'); assert.equal(authStatus('openrouter').connected, true); ok('reconnecting works')
  disconnect('openrouter')

  console.log('Sign-in failures')
  const attempt = async (cbQuery: (state: string) => string, expect: ConnectState['state'], expectMsg?: RegExp) => {
    mock.validCodes.add('goodcode'); states.length = 0
    browser = async url => { mock.expectChallenge = url.searchParams.get('code_challenge')!; await new Promise(r => setTimeout(r, 30)); await fetch(`${callbackOf(url).origin}/callback?${cbQuery(url.searchParams.get('state')!)}`).catch(() => {}) }
    await connectProvider('openrouter'); await waitFor(() => ['connected', 'error', 'cancelled'].includes(lastState().state)); assert.equal(lastState().state, expect); if (expectMsg) assert.match(lastState().message!, expectMsg); assert.equal(authStatus('openrouter').connected, expect === 'connected')
  }
  await attempt(s => `error=access_denied&state=${s}`, 'cancelled', /cancelled/); ok('declining in the browser is handled as a cancellation')
  await attempt(s => `code=badcode&state=${s}`, 'error', /invalid or expired/); ok('an invalid or expired code gives a clear error and stores nothing')
  mock.validCodes.clear() // codes are single-use: a consumed code must not work a second time
  await assert.rejects(exchangeCode(endpoints.apiBase, 'goodcode', newVerifier()), /invalid or expired|already used/); ok('a code that was already used is rejected')
  // wrong state must not complete the flow; the right one still can
  mock.validCodes.add('goodcode'); states.length = 0
  let bad = 0
  browser = async url => { mock.expectChallenge = url.searchParams.get('code_challenge')!; const cb = callbackOf(url); await new Promise(r => setTimeout(r, 30)); bad = (await fetch(`${cb.origin}/callback?code=goodcode&state=WRONG`)).status; assert.equal(lastState().state, 'waiting'); await fetch(`${cb.origin}/callback?code=goodcode&state=${url.searchParams.get('state')}`) }
  await connectProvider('openrouter'); await waitFor(() => lastState().state === 'connected'); assert.equal(bad, 400); ok('a callback with the wrong state parameter is refused (CSRF protection) and does not end the flow')
  disconnect('openrouter')
  mock.validCodes.add('goodcode'); states.length = 0
  let hostStatus = 0
  browser = async url => { mock.expectChallenge = url.searchParams.get('code_challenge')!; const cb = callbackOf(url); await new Promise<void>(res => { const rq = http.request({ host: '127.0.0.1', port: Number(cb.port), path: `/callback?code=goodcode&state=${url.searchParams.get('state')}`, headers: { Host: 'evil.example:' + cb.port } }, r => { hostStatus = r.statusCode!; r.resume(); res() }); rq.on('error', () => res()); rq.end() }); assert.equal(lastState().state, 'waiting'); cancelConnect('openrouter') }
  await connectProvider('openrouter'); await waitFor(() => lastState().state === 'cancelled'); assert.equal(hostStatus, 404); ok('requests with a foreign Host header are ignored (DNS-rebinding guard)')
  browser = async () => {}; states.length = 0
  const pending = await connectProvider('openrouter'); assert.equal(pending.state, 'waiting'); cancelConnect('openrouter'); await waitFor(() => lastState().state === 'cancelled'); ok('the user can cancel a sign-in that is in progress')
  configureAuth({ timeoutMs: 250 }); states.length = 0; await connectProvider('openrouter'); await waitFor(() => lastState().state === 'error'); assert.match(lastState().message!, /Timed out/); configureAuth({ timeoutMs: undefined }); ok('an abandoned sign-in times out')

  console.log('Paste-the-code fallback')
  mock.validCodes.add('goodcode'); mock.expectChallenge = undefined; states.length = 0
  const manual = await connectProvider('openrouter', { manual: true })
  assert.equal(manual.mode, 'manual'); assert.ok(!manual.url!.includes('callback_url')); await assert.rejects(submitAuthCode('openrouter', '  ')); await submitAuthCode('openrouter', 'goodcode'); await waitFor(() => lastState().state === 'connected'); ok('without a callback, the user can paste the code OpenRouter shows')
  disconnect('openrouter')

  console.log('API keys and storage')
  assert.throws(() => saveApiKey('groq', 'short'), /too short/); assert.throws(() => saveApiKey('groq', 'gsk_has space inside'), /spaces/); ok('obviously malformed keys are rejected before saving')
  saveApiKey('groq', '  gsk_testkey0000000\n'); assert.equal(getApiKey('groq'), 'gsk_testkey0000000'); assert.equal(authStatus('groq').method, 'api-key'); ok('API keys are trimmed, stored and reported as API-key connections')
  assert.ok(!fs.readFileSync(file('credentials.json'), 'utf8').includes('gsk_testkey')); ok('API keys are encrypted on disk')
  assert.equal(redact('using gsk_testkey0000000 now', allSecrets()), 'using [REDACTED:key] now'); ok('stored keys are redacted from any text shown or logged')
  disconnect('groq'); assert.equal(authStatus('groq').connected, false); ok('removing a key disconnects the provider')
  assert.equal(authStatus('ollama').method, 'local'); assert.equal(authStatus('ollama').connected, true); assert.equal(authStatus('openai-compatible').method, 'none'); assert.equal(authStatus('openai-compatible').connected, true); assert.equal(authStatus('anthropic').connected, false); ok('local and key-optional providers need no account')
  const no = await connectProvider('groq'); assert.equal(no.state, 'error'); assert.match(no.message!, /API key/); ok('providers without account sign-in say so instead of pretending')

  console.log('Upgrade from the previous settings format')
  fs.writeFileSync(file('settings.json'), JSON.stringify({ providers: { mistral: { baseUrl: 'https://api.mistral.ai/v1', enabled: true, apiKeyEnc: encryptSecret('mistral-legacykey123') } }, selection: { provider: 'mistral', model: 'codestral-latest' } }))
  resetSettingsCache(); resetCredentialCache()
  const pub = getPublicSettings()
  assert.equal(getApiKey('mistral'), 'mistral-legacykey123'); assert.equal(pub.onboardingDone, true); assert.ok(!fs.readFileSync(file('settings.json'), 'utf8').includes('apiKeyEnc')); ok('keys from older versions move into the credential store and onboarding is skipped for existing users')
  mock.close(); console.log(`\n${pass} checks passed`)
}
main().then(() => process.exit(0), e => { console.error('\nFAILED:', e); process.exit(1) })
