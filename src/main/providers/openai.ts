import { createHash } from 'node:crypto'
import type { Part, ProviderId } from '../../shared/types'
import { request, sseEvents } from './http'
import { getDef, normalizeBaseUrl, type Quirks } from './definitions'
import { ProviderError, kindForStatus, type Provider, type ProviderMessage } from './types'

/** Mistral accepts only ^[a-zA-Z0-9]{9}$ as a tool-call id; map any id to one deterministically (same input, same output). */
export function mistralId(id: string): string {
  if (/^[A-Za-z0-9]{9}$/.test(id)) return id
  return createHash('sha256').update(id).digest('base64').replace(/[^A-Za-z0-9]/g, '').slice(0, 9)
}

export function toOpenAIMessages(system: string, messages: ProviderMessage[], q: Quirks = {}, supportsImages = true): any[] {
  const fix = (id: string) => (q.toolIdFormat === 'mistral9' ? mistralId(id) : id)
  const out: any[] = [{ role: 'system', content: system }]
  for (const m of messages) {
    if (m.role === 'assistant') {
      const text = m.parts.filter((p): p is Extract<Part, { type: 'text' }> => p.type === 'text').map(p => p.text).join('')
      const calls = m.parts.filter((p): p is Extract<Part, { type: 'tool_use' }> => p.type === 'tool_use').map(p => ({ id: fix(p.id), type: 'function', function: { name: p.name, arguments: JSON.stringify(p.input) }, ...(q.passthroughExtra && p.meta?.extra_content ? { extra_content: p.meta.extra_content } : {}) }))
      if (!text && !calls.length) continue
      out.push({ role: 'assistant', content: text || null, ...(calls.length ? { tool_calls: calls } : {}) })
    } else {
      const results = m.parts.filter((p): p is Extract<Part, { type: 'tool_result' }> => p.type === 'tool_result')
      for (const r of results) out.push({ role: 'tool', tool_call_id: fix(r.toolUseId), content: r.content || '(no output)' })
      const rest = m.parts.filter(p => p.type === 'text' || p.type === 'image')
      if (!rest.length) continue
      const hasImg = supportsImages && rest.some(p => p.type === 'image')
      if (!hasImg) {
        const content = rest.map(p => p.type === 'image'
          ? '[Image attachment omitted: this model does not support image input.]'
          : p.text).join('\n')
        out.push({ role: 'user', content })
      } else {
        out.push({ role: 'user', content: rest.map(p => p.type === 'image'
          ? { type: 'image_url', image_url: { url: `data:${p.mediaType};base64,${p.data}` } }
          : { type: 'text', text: p.text }) })
      }
    }
  }
  return out
}

/** One streaming engine for every OpenAI-compatible provider (OpenRouter, OpenAI, Gemini, Groq, Mistral, Ollama, custom). */
export function openaiCompat(id: ProviderId): Provider {
  const def = getDef(id), q = def.quirks
  const label = id === 'openai-compatible' ? 'The custom endpoint' : def.label
  return {
    id,
    async stream(req, onEvent) {
      const model = q.stripModelPrefix && req.model.startsWith(q.stripModelPrefix) ? req.model.slice(q.stripModelPrefix.length) : req.model
      const body: any = { model, messages: toOpenAIMessages(req.system, req.messages, q, def.images), stream: true }
      if (q.streamUsage) body.stream_options = { include_usage: true }
      if (req.tools.length) body.tools = req.tools.map(t => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.schema } }))
      if (req.temperature !== undefined) body.temperature = req.temperature
      if (req.maxTokens) body[q.maxTokensParam || 'max_tokens'] = req.maxTokens
      const headers: Record<string, string> = { 'content-type': 'application/json', ...(req.cfg.apiKey ? { authorization: `Bearer ${req.cfg.apiKey}` } : {}), ...(q.extraHeaders || {}) }
      const res = await request(normalizeBaseUrl(id, req.cfg.baseUrl) + (q.chatPath || '/chat/completions'), { headers, body }, req.signal, label, { authHint: def.authHint })
      let text = '', finish: string | undefined, sawDone = false
      const calls: Record<number, { id: string; name: string; args: string; announced: boolean; extra?: any }> = {}
      const usage: { inputTokens?: number; outputTokens?: number } = {}
      for await (const ev of sseEvents(res, req.timeouts)) {
        if (ev.data.trim() === '[DONE]') { sawDone = true; break }
        let j: any; try { j = JSON.parse(ev.data) } catch { continue }
        if (j.error) { const code = Number(j.error.code); throw new ProviderError(`${label}: ${j.error.message || 'the stream reported an error'}`, Number.isFinite(code) ? code : undefined, false, Number.isFinite(code) ? kindForStatus(code) : 'unknown') }
        if (j.usage) { usage.inputTokens = j.usage.prompt_tokens; usage.outputTokens = j.usage.completion_tokens }
        const ch = j.choices?.[0]; if (!ch) continue
        const d = ch.delta || {}
        if (typeof d.content === 'string' && d.content) { text += d.content; onEvent({ type: 'text', text: d.content }) }
        for (const tc of d.tool_calls || []) {
          const i = tc.index ?? 0
          const c = (calls[i] ||= { id: '', name: '', args: '', announced: false })
          if (tc.id) c.id = tc.id
          if (tc.function?.name) c.name += tc.function.name
          if (tc.function?.arguments) c.args += tc.function.arguments
          if (tc.extra_content) c.extra = { ...(c.extra || {}), ...tc.extra_content }
          if (!c.announced && c.name) { c.announced = true; if (!c.id) c.id = `call_${Date.now().toString(36)}${i}`; onEvent({ type: 'tool-start', id: c.id, name: c.name }) }
        }
        if (ch.finish_reason) finish = ch.finish_reason
      }
      const parts: Part[] = []
      if (text) parts.push({ type: 'text', text })
      for (const k of Object.keys(calls).map(Number).sort((a, b) => a - b)) {
        const c = calls[k]; if (!c.name) continue
        let input: Record<string, any> = {}
        try { input = c.args.trim() ? JSON.parse(c.args) : {} } catch { input = { __parse_error: c.args } }
        parts.push({ type: 'tool_use', id: c.id || `call_${k}`, name: c.name, input, meta: c.extra ? { extra_content: c.extra } : undefined })
      }
      const hasTools = parts.some(p => p.type === 'tool_use')
      const complete = sawDone || finish !== undefined || !!q.lenientEnd
      return { parts, stopReason: !complete ? 'interrupted' : finish === 'length' ? 'max_tokens' : hasTools ? 'tool_use' : finish === 'stop' || !finish || sawDone ? 'end' : 'other', usage }
    }
  }
}
