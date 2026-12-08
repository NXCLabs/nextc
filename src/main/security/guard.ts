import fs from 'node:fs'
import path from 'node:path'

export class GuardError extends Error {}

/** Resolve a user/model supplied path and make sure it stays inside the workspace (including through symlinks). */
export function resolveInWorkspace(root: string, p: string): string {
  const abs = path.resolve(root, p || '.')
  const rel = path.relative(root, abs)
  if (rel.startsWith('..') || path.isAbsolute(rel)) throw new GuardError(`Path is outside the workspace and cannot be accessed: ${p}`)
  let probe = abs
  while (!fs.existsSync(probe)) { const up = path.dirname(probe); if (up === probe) break; probe = up }
  const rr = path.relative(fs.realpathSync(root), fs.realpathSync(probe))
  if (rr.startsWith('..') || path.isAbsolute(rr)) throw new GuardError(`Path resolves outside the workspace through a symlink: ${p}`)
  return abs
}
export const toRel = (root: string, abs: string): string => path.relative(root, abs).split(path.sep).join('/') || '.'

export type Protection = 'secret' | 'git-internal' | 'nextc-internal' | null

const SECRET_NAMES = new Set(['.npmrc', '.pypirc', '.netrc', 'credentials', 'credentials.json', '.git-credentials', 'secrets.json', 'secrets.yml', 'secrets.yaml', 'service-account.json', 'serviceaccount.json'])
export function protectionOf(rel: string): Protection {
  const parts = rel.split('/').filter(Boolean)
  const base = (parts[parts.length - 1] || '').toLowerCase()
  if (parts.includes('.git')) return 'git-internal'
  if (parts[0] === '.nextc') return 'nextc-internal'
  if (/^\.env(\..+)?$/.test(base) && !/\.(example|sample|template|dist)$/.test(base)) return 'secret'
  if (/\.(pem|key|p12|pfx|keystore|jks|ppk)$/.test(base)) return 'secret'
  if (/^id_(rsa|dsa|ecdsa|ed25519)$/.test(base)) return 'secret'
  if (SECRET_NAMES.has(base)) return 'secret'
  if (parts.includes('.aws') || parts.includes('.ssh') || parts.includes('.gnupg')) return 'secret'
  return null
}

/** Variable names defined in a dotenv-style file. Values are never returned. */
export function envNamesOf(text: string): string[] {
  const out: string[] = []
  for (const line of text.split(/\r?\n/)) { const m = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=/.exec(line); if (m) out.push(m[1]) }
  return out
}
