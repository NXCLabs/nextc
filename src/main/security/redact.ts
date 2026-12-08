const PATTERNS: [RegExp, string][] = [
  [/sk-ant-[A-Za-z0-9_-]{20,}/g, 'anthropic-key'],
  [/sk-(?:proj-|svcacct-)?[A-Za-z0-9_-]{32,}/g, 'api-key'],
  [/AIza[0-9A-Za-z_-]{35}/g, 'google-key'],
  [/gh[pousr]_[A-Za-z0-9]{36,}/g, 'github-token'],
  [/github_pat_[A-Za-z0-9_]{50,}/g, 'github-token'],
  [/AKIA[0-9A-Z]{16}/g, 'aws-key-id'],
  [/xox[baprs]-[A-Za-z0-9-]{10,}/g, 'slack-token'],
  [/eyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g, 'jwt'],
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g, 'private-key']
]
const ASSIGN = /((?:api[_-]?key|secret|token|passwd|password|pwd|auth)[A-Za-z_]*["']?\s*[:=]\s*)(["'])([^"'\s]{8,})\2/gi

export function redact(text: string, exact: string[] = []): string {
  if (!text) return text
  let out = text
  for (const s of exact) if (s && s.length >= 8 && out.includes(s)) out = out.split(s).join('[REDACTED:key]')
  for (const [re, kind] of PATTERNS) out = out.replace(re, `[REDACTED:${kind}]`)
  return out.replace(ASSIGN, (_m, pre, q) => `${pre}${q}[REDACTED]${q}`)
}
export function findSecrets(text: string): { kind: string; index: number }[] {
  const hits: { kind: string; index: number }[] = []
  for (const [re, kind] of PATTERNS) { re.lastIndex = 0; let m; while ((m = re.exec(text))) hits.push({ kind, index: m.index }) }
  ASSIGN.lastIndex = 0; let m; while ((m = ASSIGN.exec(text))) hits.push({ kind: 'hardcoded-credential', index: m.index })
  return hits
}
