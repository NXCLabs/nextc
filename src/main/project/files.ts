import fs from 'node:fs'
import path from 'node:path'

export const DEFAULT_IGNORE = new Set(['node_modules', '.git', 'dist', 'build', 'out', '.next', '.nuxt', '.svelte-kit', 'target', '__pycache__', '.venv', 'venv', '.cache', 'coverage', '.turbo', '.parcel-cache', '.gradle', '.idea', '.vs', '.pytest_cache', '.mypy_cache', '.tox', 'vendor', '.nextc'])

export type IgnoreFn = (rel: string, isDir: boolean) => boolean

function patternToRegex(p: string): RegExp {
  let s = p.replace(/[.+^${}()|[\]\\]/g, '\\$&')
  s = s.replace(/\*\*\//g, '(?:.*/)?').replace(/\*\*/g, '.*').replace(/\*/g, '[^/]*').replace(/\?/g, '[^/]')
  return new RegExp('^' + s + '$')
}
export function loadIgnore(root: string): IgnoreFn {
  const rules: { re: RegExp; dirOnly: boolean; anchored: boolean }[] = []
  try {
    for (const raw of fs.readFileSync(path.join(root, '.gitignore'), 'utf8').split(/\r?\n/)) {
      let l = raw.trim()
      if (!l || l.startsWith('#') || l.startsWith('!')) continue
      const dirOnly = l.endsWith('/'); if (dirOnly) l = l.slice(0, -1)
      const anchored = l.startsWith('/') || l.includes('/'); l = l.replace(/^\//, '')
      rules.push({ re: patternToRegex(l), dirOnly, anchored })
    }
  } catch { /* no .gitignore */ }
  return (rel, isDir) => {
    const base = rel.slice(rel.lastIndexOf('/') + 1)
    if (DEFAULT_IGNORE.has(base)) return true
    for (const r of rules) { if (r.dirOnly && !isDir) continue; if (r.re.test(r.anchored ? rel : base)) return true }
    return false
  }
}

export interface WalkOptions { sub?: string; limit?: number; ignore?: IgnoreFn; signal?: AbortSignal }
/** Files below `sub` as workspace-relative posix paths. Symlinked directories are not followed. */
export function walkFiles(root: string, opts: WalkOptions = {}): string[] {
  const ignore = opts.ignore || loadIgnore(root)
  const limit = opts.limit ?? 20000
  const out: string[] = []
  const stack: string[] = [opts.sub ? opts.sub.replace(/\\/g, '/').replace(/\/$/, '') : '']
  while (stack.length && out.length < limit) {
    if (opts.signal?.aborted) break
    const rel = stack.pop()!
    let ents: fs.Dirent[]
    try { ents = fs.readdirSync(path.join(root, rel), { withFileTypes: true }) } catch { continue }
    ents.sort((a, b) => a.name.localeCompare(b.name))
    for (const e of ents) {
      const r = rel ? `${rel}/${e.name}` : e.name
      if (e.isDirectory()) { if (!ignore(r, true)) stack.push(r) }
      else if (e.isFile() && !ignore(r, false)) { out.push(r); if (out.length >= limit) break }
    }
  }
  return out.sort()
}

export function globToRegex(glob: string): RegExp {
  let g = glob.replace(/\\/g, '/')
  if (!g.includes('/')) g = '**/' + g
  let s = ''
  for (let i = 0; i < g.length; i++) {
    const c = g[i]
    if (c === '*') {
      if (g[i + 1] === '*') { if (g[i + 2] === '/') { s += '(?:.*/)?'; i += 2 } else { s += '.*'; i += 1 } } else s += '[^/]*'
    } else if (c === '?') s += '[^/]'
    else if (c === '{') { const j = g.indexOf('}', i); if (j > i) { s += '(?:' + g.slice(i + 1, j).split(',').map(x => x.replace(/[.+^$()|[\]\\]/g, '\\$&')).join('|') + ')'; i = j } else s += '\\{' }
    else s += /[.+^$()|[\]\\]/.test(c) ? '\\' + c : c
  }
  return new RegExp('^' + s + '$')
}

export function isBinaryBuffer(buf: Buffer): boolean {
  const n = Math.min(buf.length, 8000)
  for (let i = 0; i < n; i++) if (buf[i] === 0) return true
  return false
}
export const TEXT_EXT = new Set(['ts', 'tsx', 'js', 'jsx', 'mjs', 'cjs', 'json', 'md', 'css', 'scss', 'less', 'html', 'vue', 'svelte', 'py', 'rs', 'go', 'java', 'kt', 'c', 'h', 'cpp', 'hpp', 'cs', 'rb', 'php', 'sh', 'ps1', 'yml', 'yaml', 'toml', 'xml', 'sql', 'txt', 'env', 'swift', 'lua', 'dart', 'mts', 'cts'])
export const extOf = (f: string) => { const b = f.slice(f.lastIndexOf('/') + 1); const i = b.lastIndexOf('.'); return i > 0 ? b.slice(i + 1).toLowerCase() : '' }
