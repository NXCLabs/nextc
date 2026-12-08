import type { Part } from '../../shared/types'
import type { ProviderMessage } from '../providers/types'

export function partChars(p: Part): number {
  if (p.type === 'text') return p.text.length
  if (p.type === 'image') return 1500
  if (p.type === 'tool_use') return JSON.stringify(p.input).length + p.name.length + 20
  return p.content.length + 20
}
export const estimateTokens = (messages: ProviderMessage[], system = ''): number => Math.ceil((system.length + messages.reduce((n, m) => n + m.parts.reduce((k, p) => k + partChars(p), 0), 0)) / 3.6)

const BIG_INPUT_KEYS = ['content', 'new_string', 'old_string', 'plan']
function shrink(m: ProviderMessage, limit: number): ProviderMessage {
  return { role: m.role, parts: m.parts.map((p): Part => {
    if (p.type === 'tool_result' && p.content.length > limit) return { ...p, content: p.content.slice(0, Math.floor(limit / 2)) + `\n… [${p.content.length - limit} characters of older output trimmed to save context] …\n` + p.content.slice(-Math.floor(limit / 3)), ui: undefined }
    if (p.type === 'tool_use') { const input = { ...p.input }; for (const k of BIG_INPUT_KEYS) if (typeof input[k] === 'string' && input[k].length > limit) input[k] = input[k].slice(0, 200) + `… [${input[k].length - 200} characters omitted from history]`; return { ...p, input } }
    if (p.type === 'image') return { type: 'text', text: `[image ${p.name || ''} omitted from older history]` }
    return p
  }) }
}

/** Fit the conversation into a token budget: trim old tool output first, then drop the oldest whole turns. */
export function fitToBudget(messages: ProviderMessage[], system: string, budget: number): { messages: ProviderMessage[]; trimmed: boolean } {
  if (estimateTokens(messages, system) <= budget) return { messages, trimmed: false }
  let out = messages
  for (const [keepRecent, limit] of [[10, 1200], [6, 400], [4, 150]] as const) {
    out = out.map((m, i) => (i < out.length - keepRecent ? shrink(m, limit) : m))
    if (estimateTokens(out, system) <= budget) return { messages: out, trimmed: true }
  }
  const isTurnStart = (m: ProviderMessage) => m.role === 'user' && !m.parts.some(p => p.type === 'tool_result')
  while (out.length > 4 && estimateTokens(out, system) > budget) {
    const next = out.findIndex((m, i) => i > 0 && isTurnStart(m))
    if (next < 0 || next > out.length - 3) break
    out = out.slice(next)
  }
  if (out[0]?.role === 'user') out = [{ role: 'user', parts: [{ type: 'text', text: '[Earlier conversation was omitted to fit the context window.]' }, ...out[0].parts] }, ...out.slice(1)]
  return { messages: out, trimmed: true }
}
