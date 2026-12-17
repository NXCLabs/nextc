// Test fixture: a local HTTP server that imitates provider APIs so the real adapters, engine, auth and catalogue can be tested offline.
// Prefixes: /or (OpenRouter), /anthropic, /openai, /gemini, /groq, /mistral, /ollama, /custom. The model name selects a fault:
//   fault-401, fault-429-once, fault-500, fault-hang, fault-stall, fault-cut, fault-noterm, fault-empty, fault-slow
import http from 'node:http'
import crypto from 'node:crypto'

export interface Turn { text?: string; tools?: { name: string; args: Record<string, any> }[] }
export interface MockServer {
  url: string
  script: Turn[]
  requests: { method: string; url: string; headers: http.IncomingHttpHeaders; body: any }[]
  /** Number of streaming responses the client abandoned before they finished. */
  aborted: number
  /** Set by auth tests: the code_challenge the exchange endpoint must verify against. */
  expectChallenge?: string
  validCodes: Set<string>
  close(): void
}

const b64url = (b: Buffer) => b.toString('base64url')

export function startMock(): Promise<MockServer> {
  const script: Turn[] = []
  const requests: MockServer['requests'] = []
  const counters = new Map<string, number>()
  const mock = { script, requests, aborted: 0, validCodes: new Set<string>(['goodcode']) } as unknown as MockServer
  const json = (res: http.ServerResponse, code: number, body: unknown) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)) }

  const openaiStream = (res: http.ServerResponse, turn: Turn) => {
    const L: string[] = []
    if (turn.text) for (const c of turn.text.match(/.{1,6}/gs) || []) L.push('data: ' + JSON.stringify({ choices: [{ delta: { content: c } }] }))
    ;(turn.tools || []).forEach((t, idx) => {
      const js = JSON.stringify(t.args)
      L.push('data: ' + JSON.stringify({ choices: [{ delta: { tool_calls: [{ index: idx, id: 'call_' + idx, type: 'function', function: { name: t.name, arguments: js.slice(0, 7) }, extra_content: { google: { thought_signature: 'sig-' + idx } } }] } }] }))
      L.push('data: ' + JSON.stringify({ choices: [{ delta: { tool_calls: [{ index: idx, function: { arguments: js.slice(7) } }] } }] }))
    })
    L.push('data: ' + JSON.stringify({ choices: [{ delta: {}, finish_reason: turn.tools?.length ? 'tool_calls' : 'stop' }] }))
    L.push('data: ' + JSON.stringify({ choices: [], usage: { prompt_tokens: 20, completion_tokens: 9 } }))
    L.push('data: [DONE]')
    res.write(': OPENROUTER PROCESSING\n\n') // keep-alive comment, as OpenRouter sends
    for (const l of L) res.write(l + '\n\n')
    res.end()
  }

  const chat = (req: http.IncomingMessage, res: http.ServerResponse, body: any) => {
    const model: string = body.model || ''
    const n = (counters.set(model, (counters.get(model) || 0) + 1), counters.get(model)!)
    const sse = () => res.writeHead(200, { 'content-type': 'text/event-stream' })
    if (model === 'fault-hang') return // never answers
    if (model === 'fault-401') return json(res, 401, { error: { message: 'Invalid API key' } })
    if (model === 'fault-429-once' && n === 1) { res.writeHead(429, { 'content-type': 'application/json', 'retry-after': '0' }); return void res.end(JSON.stringify({ error: { message: 'Rate limit reached' } })) }
    if (model === 'fault-500') return json(res, 500, { error: { message: 'upstream exploded' } })
    if (model === 'fault-stall') { sse(); res.write('data: ' + JSON.stringify({ choices: [{ delta: { content: 'start' } }] }) + '\n\n'); res.on('close', () => { if (!res.writableFinished) mock.aborted++ }); return } // then silence
    if (model === 'fault-cut') { sse(); res.write('data: ' + JSON.stringify({ choices: [{ delta: { content: 'partial answer' } }] }) + '\n\n'); setTimeout(() => res.destroy(), 40); return }
    if (model === 'fault-noterm') { sse(); res.write('data: ' + JSON.stringify({ choices: [{ delta: { content: 'no terminator' } }] }) + '\n\n'); return void res.end() }
    if (model === 'fault-empty') { sse(); res.write('data: ' + JSON.stringify({ choices: [{ delta: {}, finish_reason: 'stop' }] }) + '\n\ndata: [DONE]\n\n'); return void res.end() }
    if (model === 'fault-slow') {
      sse(); let i = 0
      res.on('close', () => { if (!res.writableFinished) mock.aborted++ })
      const tick = setInterval(() => { if (res.destroyed) return clearInterval(tick); if (i++ >= 60) { clearInterval(tick); res.write('data: [DONE]\n\n'); return void res.end() } res.write('data: ' + JSON.stringify({ choices: [{ delta: { content: 'tok ' } }] }) + '\n\n') }, 30)
      return
    }
    sse(); openaiStream(res, script.shift() || { text: '(script exhausted)' })
  }

  const server = http.createServer((req, res) => {
    let raw = ''
    req.on('data', d => (raw += d))
    req.on('end', () => {
      let body: any = {}; try { body = JSON.parse(raw || '{}') } catch { /* not JSON */ }
      const url = req.url || ''
      requests.push({ method: req.method || '', url, headers: req.headers, body })
      const path = url.split('?')[0]

      // ---------- OpenRouter ----------
      if (path === '/or/api/v1/models') return json(res, 200, { data: [
        { id: 'openrouter/free', name: 'Free Models Router', context_length: 200000, pricing: { prompt: '0', completion: '0' }, supported_parameters: ['tools', 'tool_choice', 'temperature'], architecture: { input_modalities: ['text', 'image'], output_modalities: ['text'] } },
        { id: 'meta-llama/llama-3.3-70b-instruct:free', name: 'Llama 3.3 70B (free)', context_length: 131072, pricing: { prompt: '0', completion: '0' }, supported_parameters: ['tools'], architecture: { input_modalities: ['text'], output_modalities: ['text'] } },
        { id: 'anthropic/claude-sonnet-4.5', name: 'Claude Sonnet 4.5', context_length: 1000000, pricing: { prompt: '0.000003', completion: '0.000015' }, supported_parameters: ['tools', 'reasoning', 'include_reasoning'], architecture: { input_modalities: ['text', 'image'], output_modalities: ['text'] } },
        { id: 'openrouter/auto', name: 'Auto Router', context_length: 2000000, pricing: { prompt: '-1', completion: '-1' }, supported_parameters: ['tools'], architecture: { input_modalities: ['text'], output_modalities: ['text'] } },
        { id: 'google/imagen-like', name: 'Image only', context_length: 8000, pricing: { prompt: '0.01', completion: '0.01' }, architecture: { input_modalities: ['text'], output_modalities: ['image'] } },
        { id: 'plain/no-metadata', name: 'No metadata model' }
      ] })
      if (path === '/or/api/v1/key') return req.headers.authorization === 'Bearer sk-or-v1-testkey000000000000' ? json(res, 200, { data: { label: 'sk-or-v1-abc...xyz', usage: 1.25, limit: null, is_free_tier: true } }) : json(res, 401, { error: { message: 'No auth credentials found' } })
      if (path === '/or/api/v1/auth/keys' && req.method === 'POST') {
        if (!mock.validCodes.has(body.code)) return json(res, 403, { error: { message: 'Invalid code' } })
        if (body.code_challenge_method !== 'S256') return json(res, 400, { error: { message: 'bad method' } })
        if (mock.expectChallenge && b64url(crypto.createHash('sha256').update(String(body.code_verifier)).digest()) !== mock.expectChallenge) return json(res, 403, { error: { message: 'verifier mismatch' } })
        mock.validCodes.delete(body.code) // codes are single-use
        return json(res, 200, { key: 'sk-or-v1-testkey000000000000', user_id: 'user_123' })
      }
      // ---------- other providers' catalogues ----------
      if (path === '/groq/openai/v1/models') return req.headers.authorization === 'Bearer gsk_testkey0000000' ? json(res, 200, { data: [{ id: 'llama-3.3-70b-versatile', owned_by: 'Meta', active: true, context_window: 131072 }, { id: 'whisper-large-v3', active: true, context_window: 448 }, { id: 'retired-model', active: false, context_window: 8192 }] }) : json(res, 401, { error: { message: 'Invalid API Key' } })
      if (path === '/mistral/v1/models') return req.headers.authorization === 'Bearer mistral-testkey0000' ? json(res, 200, { data: [
        { id: 'codestral-latest', name: 'codestral-latest', max_context_length: 256000, capabilities: { completion_chat: true, function_calling: true, vision: false }, archived: false },
        { id: 'mistral-embed', capabilities: { completion_chat: false }, max_context_length: 8000 },
        { id: 'old-model', capabilities: { completion_chat: true, function_calling: false, vision: false }, archived: true, max_context_length: 32000 },
        { id: 'pixtral-large-latest', capabilities: { completion_chat: true, function_calling: true, vision: true }, max_context_length: 128000, deprecation: '2020-01-01T00:00:00Z' }
      ] }) : json(res, 401, { message: 'Unauthorized' })
      if (path === '/gemini/v1beta/models') return req.headers['x-goog-api-key'] === 'AIzaTestKey000000000' ? json(res, 200, { models: [{ name: 'models/gemini-2.5-flash', displayName: 'Gemini 2.5 Flash', inputTokenLimit: 1048576, thinking: true, supportedGenerationMethods: ['generateContent'] }, { name: 'models/text-embedding-004', supportedGenerationMethods: ['embedContent'] }, { name: 'models/gemini-2.5-flash-image', supportedGenerationMethods: ['generateContent'] }] }) : json(res, 400, { error: { message: 'API key not valid' } })
      if (path === '/anthropic/v1/models') return req.headers['x-api-key'] === 'sk-ant-testkey000000' ? json(res, 200, { data: [{ id: 'claude-x', display_name: 'Claude X', max_input_tokens: 200000 }] }) : json(res, 401, { error: { message: 'invalid x-api-key' } })
      if (path === '/openai/v1/models') return json(res, 200, { data: [{ id: 'gpt-4o-mini' }, { id: 'text-embedding-3-small' }, { id: 'whisper-1' }] })
      if (path === '/nextc-free/v1/models') return json(res, 200, { data: [
        { id: '@cf/zai-org/glm-4.7-flash' },
        { id: '@cf/google/gemma-4-26b-a4b-it' },
        { id: '@cf/meta/llama-4-scout-17b-16e-instruct' },
        { id: '@cf/qwen/qwen3.8-27b' },
        { id: '@cf/openai/gpt-oss-120b' }
      ] })
      if (path === '/ollama/api/version') return json(res, 200, { version: '0.12.3' })
      if (path === '/ollama/api/tags') return json(res, 200, { models: [{ name: 'qwen2.5-coder:7b', size: 4_700_000_000, details: { parameter_size: '7.6B' } }, { name: 'llava:7b', size: 4_500_000_000 }, { name: 'old-model:latest', size: 1 }] })
      if (path === '/ollama/api/show') return json(res, 200, body.model === 'qwen2.5-coder:7b' ? { capabilities: ['completion', 'tools'], model_info: { 'qwen2.context_length': 32768 } } : body.model === 'llava:7b' ? { capabilities: ['completion', 'vision'], model_info: { 'llama.context_length': 4096 } } : {})
      if (path === '/custom/v1/models') return json(res, 200, { data: [{ id: 'my-local-model' }] })
      if (path === '/nomodels/v1/models') return json(res, 404, { error: 'not found' })
      // ---------- chat ----------
      if (path.endsWith('/v1/messages')) { // Anthropic Messages API
        res.writeHead(200, { 'content-type': 'text/event-stream' })
        const turn = script.shift() || { text: '(script exhausted)' }
        const L: string[] = ['event: message_start\ndata: ' + JSON.stringify({ type: 'message_start', message: { usage: { input_tokens: 11 } } })]
        let i = 0
        if (turn.text) {
          L.push('event: content_block_start\ndata: ' + JSON.stringify({ type: 'content_block_start', index: i, content_block: { type: 'text', text: '' } }))
          for (const c of turn.text.match(/.{1,7}/gs) || []) L.push('event: content_block_delta\ndata: ' + JSON.stringify({ type: 'content_block_delta', index: i, delta: { type: 'text_delta', text: c } }))
          L.push('event: content_block_stop\ndata: ' + JSON.stringify({ type: 'content_block_stop', index: i })); i++
        }
        for (const t of turn.tools || []) {
          const js = JSON.stringify(t.args)
          L.push('event: content_block_start\ndata: ' + JSON.stringify({ type: 'content_block_start', index: i, content_block: { type: 'tool_use', id: 'toolu_' + i, name: t.name, input: {} } }))
          L.push('event: content_block_delta\ndata: ' + JSON.stringify({ type: 'content_block_delta', index: i, delta: { type: 'input_json_delta', partial_json: js.slice(0, 9) } }))
          L.push('event: content_block_delta\ndata: ' + JSON.stringify({ type: 'content_block_delta', index: i, delta: { type: 'input_json_delta', partial_json: js.slice(9) } }))
          L.push('event: content_block_stop\ndata: ' + JSON.stringify({ type: 'content_block_stop', index: i })); i++
        }
        L.push('event: message_delta\ndata: ' + JSON.stringify({ type: 'message_delta', delta: { stop_reason: turn.tools?.length ? 'tool_use' : 'end_turn' }, usage: { output_tokens: 7 } }))
        L.push('event: message_stop\ndata: {"type":"message_stop"}')
        for (const l of L) res.write(l + '\n\n')
        return void res.end()
      }
      if (path.endsWith('/chat/completions')) return chat(req, res, body)
      json(res, 404, { error: { message: `mock: no route for ${req.method} ${path}` } })
    })
  })
  return new Promise(resolve => server.listen(0, '127.0.0.1', () => {
    const port = (server.address() as any).port
    Object.assign(mock, { url: `http://127.0.0.1:${port}`, close: () => { server.closeAllConnections?.(); server.close() } })
    resolve(mock)
  }))
}
