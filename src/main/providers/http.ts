import { ProviderError, kindForStatus, type Timeouts } from './types'

const num = (v: string | undefined, d: number) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? n : d }
/** Defaults can be shortened for tests with NEXTC_STALL_MS / NEXTC_CONNECT_MS. */
export const DEFAULT_TIMEOUTS = (): Required<Timeouts> => ({ connectMs: num(process.env.NEXTC_CONNECT_MS, 60_000), firstByteMs: num(process.env.NEXTC_STALL_MS, 180_000), stallMs: num(process.env.NEXTC_STALL_MS, 60_000) })

function parseBlock(raw: string): { event?: string; data: string } | null {
  let event: string | undefined
  const data: string[] = []
  for (const line of raw.split(/\r?\n/)) {
    if (line.startsWith(':')) continue // SSE comment / keep-alive (OpenRouter sends ": OPENROUTER PROCESSING")
    if (line.startsWith('event:')) event = line.slice(6).trim()
    else if (line.startsWith('data:')) data.push(line.slice(5).replace(/^ /, ''))
  }
  return data.length ? { event, data: data.join('\n') } : null
}

/** Server-sent events with stall detection: any bytes (including comments) reset the timer. */
export async function* sseEvents(res: Response, t: Timeouts = {}): AsyncGenerator<{ event?: string; data: string }> {
  if (!res.body) throw new ProviderError('The provider returned an empty response body', undefined, false, 'unknown')
  const d = { ...DEFAULT_TIMEOUTS(), ...t }
  const reader = res.body.getReader()
  const dec = new TextDecoder()
  let buf = '', first = true
  const read = () => new Promise<ReadableStreamReadResult<Uint8Array>>((resolve, reject) => {
    const ms = first ? d.firstByteMs : d.stallMs
    const timer = setTimeout(() => { reader.cancel().catch(() => {}); reject(new ProviderError(`The provider stopped sending data for ${Math.round(ms / 1000)}s, so the request was abandoned.`, undefined, false, 'timeout')) }, ms)
    reader.read().then(v => { clearTimeout(timer); resolve(v) }, e => { clearTimeout(timer); reject(e) })
  })
  try {
    for (;;) {
      let chunk: ReadableStreamReadResult<Uint8Array>
      try { chunk = await read() } catch (e: any) {
        if (e instanceof ProviderError || e?.name === 'AbortError') throw e
        throw new ProviderError('The connection dropped while the response was streaming.', undefined, false, 'interrupted')
      }
      if (chunk.done) break
      first = false
      buf += dec.decode(chunk.value, { stream: true })
      let idx: number
      while ((idx = buf.search(/\r?\n\r?\n/)) >= 0) {
        const raw = buf.slice(0, idx)
        buf = buf.slice(idx).replace(/^\r?\n\r?\n/, '')
        const ev = parseBlock(raw)
        if (ev) yield ev
      }
    }
    if (buf.trim()) { const ev = parseBlock(buf); if (ev) yield ev }
  } finally { try { reader.releaseLock() } catch { /* ignore */ } }
}

function errMessage(status: number, text: string, label: string, authHint: string): string {
  let msg = text.slice(0, 400)
  try {
    const j = JSON.parse(text)
    msg = j?.error?.message || j?.error?.error?.message || j?.message || (Array.isArray(j) ? j[0]?.error?.message : '') || (typeof j?.error === 'string' ? j.error : '') || msg
  } catch { /* plain text body */ }
  msg = String(msg).replace(/\s+/g, ' ').trim()
  if (status === 401 || status === 403) return `${label} rejected the credentials (${status}). ${authHint}${msg ? ` (${msg})` : ''}`
  if (status === 404) return `${label}: not found (404). Check the base URL and that the model exists for your account. ${msg}`
  if (status === 429) return `${label} rate limit or quota reached (429). Wait a moment, or switch to another model or provider. ${msg}`
  if (status >= 500) return `${label} is having trouble (${status}). ${msg}`
  return `${label} error ${status}: ${msg}`
}

const sleep = (ms: number, signal: AbortSignal) => new Promise<void>((res, rej) => {
  const t = setTimeout(res, ms)
  signal.addEventListener('abort', () => { clearTimeout(t); rej(new DOMException('Aborted', 'AbortError')) }, { once: true })
})

export interface RequestOptions { attempts?: number; connectMs?: number; authHint?: string }

/** fetch with a connect timeout and retry on transient failures (only before any body has been consumed). */
export async function request(url: string, init: { method?: string; headers: Record<string, string>; body?: unknown }, signal: AbortSignal, label: string, opts: RequestOptions = {}): Promise<Response> {
  const attempts = opts.attempts ?? 3
  const connectMs = opts.connectMs ?? DEFAULT_TIMEOUTS().connectMs
  const authHint = opts.authHint ?? 'Check the credentials in Settings → Providers.'
  let last: unknown
  for (let i = 0; i < attempts; i++) {
    // The caller's signal stays attached for the whole response (so Stop cancels mid-stream); only the connect timer is cleared once headers arrive.
    const connectCtl = new AbortController()
    let timedOut = false
    const timer = setTimeout(() => { timedOut = true; connectCtl.abort() }, connectMs)
    try {
      const res = await fetch(url, { method: init.method || 'POST', headers: init.headers, body: init.body === undefined ? undefined : JSON.stringify(init.body), signal: AbortSignal.any([signal, connectCtl.signal]) })
      clearTimeout(timer)
      if (res.ok) return res
      const text = await res.text().catch(() => '')
      const retryable = res.status === 429 || res.status >= 500 || res.status === 529
      const err = new ProviderError(errMessage(res.status, text, label, authHint), res.status, retryable, kindForStatus(res.status))
      if (!retryable || i === attempts - 1) throw err
      last = err
      const ra = Number(res.headers.get('retry-after'))
      await sleep(Math.min(ra > 0 ? ra * 1000 : 800 * 2 ** i, 15000), signal)
    } catch (e: any) {
      clearTimeout(timer)
      if (signal.aborted) throw e?.name === 'AbortError' ? e : new DOMException('Aborted', 'AbortError')
      if (e instanceof ProviderError) throw e
      const err = timedOut
        ? new ProviderError(`${label} did not respond within ${Math.round(connectMs / 1000)}s.`, undefined, true, 'timeout')
        : new ProviderError(`${label}: could not reach ${new URL(url).host} (${e?.cause?.code || e?.message || 'network error'}). Check your connection.`, undefined, true, 'network')
      last = err
      if (i === attempts - 1) throw err
      await sleep(800 * 2 ** i, signal)
    }
  }
  throw last
}
