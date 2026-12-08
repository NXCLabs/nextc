import type { AgentEvent } from '../shared/types'

type Sink = (channel: string, payload: unknown) => void
let sink: Sink = () => {}
export function setSink(s: Sink) { sink = s }
export function emit(channel: string, payload: unknown) { try { sink(channel, payload) } catch { /* window may be closed */ } }
export const emitAgent = (e: AgentEvent) => emit('agent:event', e)
