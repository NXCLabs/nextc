const SESSION_PREVIEW_HOSTS = new Set(['localhost', '127.0.0.1', '0.0.0.0', '::1', '[::1]'])
const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]'])

export function normalizeSessionPreviewUrl(value: string): string | null {
  try {
    const raw = value.trim()
    const url = new URL(/^https?:\/\//i.test(raw) ? raw : `http://${raw}`)
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return null

    const host = url.hostname.toLowerCase()
    if (!SESSION_PREVIEW_HOSTS.has(host)) return null
    if (host === '0.0.0.0') url.hostname = 'localhost'
    return url.toString()
  } catch {
    return null
  }
}

export function extractSessionPreviewUrls(output: string): string[] {
  const found = new Map<string, string>()
  const pattern = /(?<![\w.-])(?:https?:\/\/)?(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\])(?::\d+)?(?:[/?#][^\s"'<>]*)?(?![\w:.-])/gi

  for (const match of output.matchAll(pattern)) {
    const url = normalizeSessionPreviewUrl(match[0])
    if (!url) continue

    const origin = new URL(url).origin
    if (!found.has(origin)) found.set(origin, url)
  }

  return [...found.values()]
}

export function isLoopbackPreviewUrl(value: string): boolean {
  try {
    const url = new URL(value)
    return ['http:', 'https:'].includes(url.protocol)
      && !url.username
      && !url.password
      && LOOPBACK_HOSTS.has(url.hostname.toLowerCase())
  } catch {
    return false
  }
}

export function isAllowedSessionPreviewNavigation(value: string, origins: ReadonlySet<string>): boolean {
  if (!isLoopbackPreviewUrl(value)) return false
  return origins.has(new URL(value).origin)
}
