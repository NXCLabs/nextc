import type { ErrorKind, Part, ProviderId, Usage } from '../../shared/types'

export interface ToolDef { name: string; description: string; schema: Record<string, any> }
export interface ProviderMessage { role: 'user' | 'assistant'; parts: Part[] }
export interface RuntimeConfig { baseUrl: string; apiKey: string }
export interface Timeouts { connectMs?: number; stallMs?: number; firstByteMs?: number }
export interface StreamRequest {
  model: string
  system: string
  messages: ProviderMessage[]
  tools: ToolDef[]
  temperature?: number
  maxTokens?: number
  signal: AbortSignal
  cfg: RuntimeConfig
  timeouts?: Timeouts
}
export type StreamEvent = { type: 'text'; text: string } | { type: 'tool-start'; id: string; name: string }
export interface StreamResult { parts: Part[]; stopReason: 'end' | 'tool_use' | 'max_tokens' | 'interrupted' | 'other'; usage: Usage }
/** A provider adapter turns the canonical conversation into one provider's wire format and back. Discovery lives in catalog/. */
export interface Provider {
  id: ProviderId
  stream(req: StreamRequest, onEvent: (e: StreamEvent) => void): Promise<StreamResult>
}
export class ProviderError extends Error {
  constructor(message: string, public status?: number, public retryable = false, public kind: ErrorKind = 'unknown') { super(message) }
}
export const kindForStatus = (status: number): ErrorKind => (status === 401 || status === 403 ? 'auth' : status === 404 ? 'not-found' : status === 408 || status === 504 ? 'timeout' : status === 429 ? 'rate-limit' : status >= 500 ? 'outage' : status === 400 || status === 422 ? 'bad-request' : 'unknown')
