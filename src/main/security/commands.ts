export type Risk = 'safe' | 'normal' | 'dangerous' | 'blocked'
export interface Classification { risk: Risk; reason?: string; key: string }

const META = /[;&|<>`\n\r]|\$\(|\$\{/
const BLOCKED: [RegExp, string][] = [
  [/\brm\s+(-[a-z]*r[a-z]*f?[a-z]*|-[a-z]*f[a-z]*r[a-z]*)\s+(--no-preserve-root\s+)?(\/|~|\/\*|~\/\*|\$HOME)(\s|$)/i, 'Recursive delete of the filesystem root or home directory'],
  [/:\(\)\s*\{\s*:\|:&\s*\}\s*;\s*:/, 'Fork bomb'],
  [/\bmkfs(\.\w+)?\b/i, 'Formatting a filesystem'],
  [/\bdd\b[^\n]*\bof=\/dev\/(sd|nvme|hd|disk)/i, 'Writing directly to a disk device'],
  [/\bformat\s+[a-z]:/i, 'Formatting a drive'],
  [/\bdel\s+\/[sq]\s+.*[a-z]:\\\s*$/i, 'Deleting a whole drive']
]
const DANGEROUS: [RegExp, string][] = [
  [/\bsudo\b/, 'Runs with elevated privileges'],
  [/\brm\s+-[a-z]*[rf]/i, 'Recursive or forced delete'],
  [/\brmdir\s+\/s|\bdel\s+\/[sf]|Remove-Item[^\n]*-Recurse/i, 'Recursive delete'],
  [/\bgit\s+push\b[^\n]*(--force|-f\b)/, 'Force push'],
  [/\bgit\s+reset\s+--hard|\bgit\s+clean\s+-[a-z]*f|\bgit\s+checkout\s+--\s|\bgit\s+restore\b/, 'Discards local changes'],
  [/(curl|wget|iwr|Invoke-WebRequest)[^\n|]*\|\s*(sh|bash|zsh|iex|powershell)/i, 'Pipes a download into a shell'],
  [/\bchmod\s+-R|\bchown\b/, 'Changes permissions recursively / ownership'],
  [/\bnpm\s+publish|\byarn\s+publish|\bcargo\s+publish|\btwine\s+upload/, 'Publishes a package'],
  [/\b(shutdown|reboot|halt|poweroff)\b/, 'Shuts the machine down'],
  [/\bgit\s+push\b/, 'Pushes to a remote'],
  [/\b(npm|pnpm|yarn)\s+(install|i|add)\s+-g\b|\bnpm\s+i\s+-g\b/, 'Global install']
]
const SAFE_EXACT = [
  /^(ls|dir|pwd|echo|whoami|hostname|date)(\s+[-\w./\\:~"'= ]*)?$/i,
  /^git\s+(status|diff|log|show|branch|rev-parse|ls-files|remote\s+-v|blame|describe|tag)(\s+[-\w./\\:@^~=,"' ]*)?$/,
  /^(node|npm|python|python3|pip|cargo|go|dotnet|java|tsc|git)\s+(--version|-v|-V|version)$/,
  /^npm\s+(ls|list|outdated)(\s+[-\w@./]*)*$/,
  /^which\s+[\w.-]+$|^where\s+[\w.-]+$/
]
const TWO_TOKEN = new Set(['git', 'npm', 'npx', 'pnpm', 'yarn', 'cargo', 'go', 'docker', 'pip', 'pip3', 'python', 'python3', 'make', 'dotnet', 'deno', 'bun'])

/** Key used for "allow for this session / always allow" decisions. */
export function commandKey(command: string): string {
  const t = command.trim().split(/\s+/)
  if (t.length > 1 && TWO_TOKEN.has(t[0]) && !t[1].startsWith('-')) return `${t[0]} ${t[1]}`
  return t[0] || ''
}
export function hasShellMeta(command: string): boolean { return META.test(command) }

export function classifyCommand(command: string): Classification {
  const c = command.trim()
  const key = commandKey(c)
  for (const [re, reason] of BLOCKED) if (re.test(c)) return { risk: 'blocked', reason, key }
  for (const [re, reason] of DANGEROUS) if (re.test(c)) return { risk: 'dangerous', reason, key }
  if (!META.test(c) && SAFE_EXACT.some(re => re.test(c))) return { risk: 'safe', key }
  return { risk: 'normal', key }
}

const SECRET_ENV = /(KEY|TOKEN|SECRET|PASSWORD|PASSWD|CREDENTIAL|AUTH|COOKIE|SESSION)/i
const KEEP_ENV = new Set(['SSH_AUTH_SOCK', 'XDG_SESSION_TYPE', 'XDG_SESSION_ID', 'XDG_SESSION_CLASS', 'XDG_SESSION_DESKTOP', 'DESKTOP_SESSION', 'KEYBOARD', 'GPG_TTY'])
/** Environment handed to child processes; secret-looking variables are removed unless the user opted in. */
export function scrubEnv(env: NodeJS.ProcessEnv, passSecrets: boolean): NodeJS.ProcessEnv {
  if (passSecrets) return { ...env }
  const out: NodeJS.ProcessEnv = {}
  for (const [k, v] of Object.entries(env)) if (KEEP_ENV.has(k) || !SECRET_ENV.test(k)) out[k] = v
  return out
}
