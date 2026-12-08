import type { Part } from '../../shared/types'
import { request, sseEvents } from './http'
import { ProviderError, kindForStatus, type Provider, type ProviderMessage, type RuntimeConfig } from './types'
import { getDef } from './definitions'

const base = (cfg: RuntimeConfig) => cfg.baseUrl.replace(/\/+$/, '').replace(/\/v1$/, '')
const headers = (cfg: RuntimeConfig) => ({ 'content-type': 'application/json', 'x-api-key': cfg.apiKey, 'anthropic-version': '2023-06-01' })

function toBlocks(parts: Part[]): any[] {
  const out: any[] = []
  for (const p of parts) {
    if (p.type === 'text') { if (p.text.trim()) out.push({ type: 'text', text: p.text }) }
    else if (p.type === 'image') out.push({ type: 'image', source: { type: 'base64', media_type: p.mediaType, data: p.data } })
    else if (p.type === 'tool_use') out.push({ type: 'tool_use', id: p.id, name: p.name, input: p.input })
    else if (p.type === 'tool_result') out.push({ type: 'tool_result', tool_use_id: p.toolUseId, content: p.content || '(no output)', is_error: !!p.isError })
  }
  return out
}
export function toAnthropicMessages(messages: ProviderMessage[]): any[] {
  const out = messages.map(m => ({ role: m.role, content: toBlocks(m.parts) })).filter(m => m.content.length)
  const last = out[out.length - 1]
  if (last) last.content[last.content.length - 1].cache_control = { type: 'ephemeral' }
  return out
}

export const anthropic: Provider = {
  id: 'anthropic',
  async stream(req, onEvent) {
    const tools = req.tools.map(t => ({ name: t.name, description: t.description, input_schema: t.schema }))
    if (tools.length) (tools[tools.length - 1] as any).cache_control = { type: 'ephemeral' }
    const body: any = { model: req.model, max_tokens: req.maxTokens || 8192, stream: true, system: [{ type: 'text', text: req.system, cache_control: { type: 'ephemeral' } }], messages: toAnthropicMessages(req.messages) }
    if (tools.length) body.tools = tools
    if (req.temperature !== undefined) body.temperature = req.temperature
    const res = await request(`${base(req.cfg)}/v1/messages`, { headers: headers(req.cfg), body }, req.signal, 'Anthropic', { authHint: getDef('anthropic').authHint })
    const blocks: Record<number, { type: string; text?: string; id?: string; name?: string; json?: string }> = {}
    let stop: string | undefined
    const usage = { inputTokens: 0, outputTokens: 0 }
    let sawStop = false
    for await (const ev of sseEvents(res, req.timeouts)) {
      let j: any
      try { j = JSON.parse(ev.data) } catch { continue }
      switch (j.type) {
        case 'message_start': { const u = j.message?.usage || {}; usage.inputTokens = (u.input_tokens || 0) + (u.cache_read_input_tokens || 0) + (u.cache_creation_input_tokens || 0); break }
        case 'content_block_start': {
          const b = j.content_block
          blocks[j.index] = b.type === 'tool_use' ? { type: 'tool_use', id: b.id, name: b.name, json: '' } : { type: 'text', text: '' }
          if (b.type === 'tool_use') onEvent({ type: 'tool-start', id: b.id, name: b.name })
          break
        }
        case 'content_block_delta': {
          const b = blocks[j.index]; if (!b) break
          if (j.delta.type === 'text_delta') { b.text += j.delta.text; onEvent({ type: 'text', text: j.delta.text }) }
          else if (j.delta.type === 'input_json_delta') b.json += j.delta.partial_json
          break
        }
        case 'message_delta': stop = j.delta?.stop_reason || stop; usage.outputTokens = j.usage?.output_tokens ?? usage.outputTokens; break
        case 'message_stop': sawStop = true; break
        case 'error': throw new ProviderError(`Anthropic: ${j.error?.message || 'stream error'}`, undefined, false, j.error?.type === 'overloaded_error' ? 'outage' : j.error?.type === 'rate_limit_error' ? 'rate-limit' : kindForStatus(0))
      }
    }
    const parts: Part[] = []
    for (const k of Object.keys(blocks).map(Number).sort((a, b) => a - b)) {
      const b = blocks[k]
      if (b.type === 'text') { if (b.text) parts.push({ type: 'text', text: b.text }) }
      else { let input: Record<string, any> = {}; try { input = b.json ? JSON.parse(b.json) : {} } catch { input = { __parse_error: b.json } }; parts.push({ type: 'tool_use', id: b.id!, name: b.name!, input }) }
    }
    const stopReason = stop === 'tool_use' ? 'tool_use' : stop === 'max_tokens' ? 'max_tokens' : stop === 'end_turn' || stop === 'stop_sequence' ? 'end' : 'other'
    if (!sawStop && stop === undefined) return { parts, stopReason: 'interrupted', usage }
    return { parts, stopReason: parts.some(p => p.type === 'tool_use') && stopReason !== 'max_tokens' ? 'tool_use' : stopReason, usage }
  }
}
