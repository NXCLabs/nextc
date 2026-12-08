import fs from 'node:fs'
import path from 'node:path'
import { builtinModules } from 'node:module'
import { walkFiles, extOf } from './files'
import { profileProject } from './profile'
import type { ContextMapData, MapEdge, MapNode } from '../../shared/types'

const JS_EXT = ['ts', 'tsx', 'js', 'jsx', 'mjs', 'cjs', 'mts', 'cts', 'vue', 'svelte']
const SRC_EXT = new Set([...JS_EXT, 'py', 'rs', 'go', 'java', 'kt', 'cs', 'rb', 'php', 'c', 'cpp', 'h', 'css', 'scss', 'html', 'swift', 'dart'])
const LANG: Record<string, string> = { ts: 'TypeScript', tsx: 'TypeScript', mts: 'TypeScript', cts: 'TypeScript', js: 'JavaScript', jsx: 'JavaScript', mjs: 'JavaScript', cjs: 'JavaScript', py: 'Python', rs: 'Rust', go: 'Go', java: 'Java', kt: 'Kotlin', cs: 'C#', rb: 'Ruby', php: 'PHP', css: 'CSS', scss: 'SCSS', html: 'HTML', vue: 'Vue', svelte: 'Svelte', c: 'C', cpp: 'C++', h: 'C/C++', swift: 'Swift', dart: 'Dart', json: 'JSON', md: 'Markdown' }
const BUILTIN = new Set(builtinModules.flatMap(m => [m, 'node:' + m]))
const RESOLVE_EXT = ['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.mts', '.cts', '.json', '.vue', '.svelte', '.css', '.scss']

const RE_IMPORT = [/(?:^|[\s;{}])(?:import|export)\s+(?:type\s+)?(?:[^'"`;]*?\s+from\s+)?['"]([^'"]+)['"]/g, /\bimport\(\s*['"]([^'"]+)['"]\s*\)/g, /\brequire\(\s*['"]([^'"]+)['"]\s*\)/g]
const RE_EXPORT = /export\s+(?:default\s+)?(?:async\s+)?(?:function\*?|class|const|let|var|interface|type|enum|abstract class)\s+([A-Za-z_$][\w$]*)/g
const RE_FN = [/^\s*(?:export\s+)?(?:default\s+)?(?:async\s+)?function\*?\s+([A-Za-z_$][\w$]*)/gm, /^\s*(?:export\s+)?(?:const|let)\s+([A-Za-z_$][\w$]*)\s*(?::[^=]+)?=\s*(?:async\s*)?(?:\([^)]*\)|[A-Za-z_$][\w$]*)\s*(?::[^=]+)?=>/gm, /^\s*(?:export\s+)?(?:default\s+)?(?:abstract\s+)?class\s+([A-Za-z_$][\w$]*)/gm]
const RE_ROUTE = /\b(?:app|router|server|api|r|fastify|route)\.(get|post|put|patch|delete|all)\(\s*['"`]([^'"`]+)['"`]/g
const RE_PY_ROUTE = /@\w+\.(get|post|put|delete|patch|route)\(\s*['"]([^'"]+)['"]/g
const RE_CALL = [/\bfetch\(\s*['"`]([^'"`]+)['"`]/g, /\baxios\.(?:get|post|put|patch|delete)\(\s*['"`]([^'"`]+)['"`]/g, /\b\$fetch\(\s*['"`]([^'"`]+)['"`]/g]
const RE_IPC_H = /\bipcMain\.(?:handle|on|handleOnce)\(\s*['"]([^'"]+)['"]/g
const RE_IPC_C = /\bipcRenderer\.(?:invoke|send)\(\s*['"]([^'"]+)['"]/g

function stripJsonComments(t: string) { return t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:"'])\/\/.*$/gm, '$1').replace(/,(\s*[}\]])/g, '$1') }

interface TsPaths { baseUrl: string; paths: [string, string[]][] }
function loadTsPaths(root: string): TsPaths {
  for (const f of ['tsconfig.json', 'jsconfig.json', 'tsconfig.app.json']) {
    try {
      const j = JSON.parse(stripJsonComments(fs.readFileSync(path.join(root, f), 'utf8')))
      const co = j.compilerOptions || {}
      return { baseUrl: co.baseUrl ? path.posix.normalize(String(co.baseUrl)) : '', paths: Object.entries<string[]>(co.paths || {}) }
    } catch { /* try next */ }
  }
  return { baseUrl: '', paths: [] }
}

function layerOf(rel: string, ext: string, imports: string[]): MapNode['layer'] {
  const l = rel.toLowerCase()
  if (/(^|\/)(tests?|__tests__|specs?|e2e|cypress)(\/|$)|\.(test|spec)\.|(^|\/)test_[^/]+\.py$|_test\.(go|py)$/.test(l)) return 'test'
  if (ext === 'md' || ext === 'txt' || ext === 'rst') return 'docs'
  if (!l.includes('/') && (/config|rc\b|^\./.test(l) || ['json', 'yml', 'yaml', 'toml'].includes(ext))) return 'config'
  if (/(^|\/)(shared|common)(\/|$)/.test(l)) return 'shared'
  if (/(^|\/)(renderer|client|frontend|web|ui|components|pages|views|public|styles)(\/|$)/.test(l) || ['tsx', 'jsx', 'vue', 'svelte', 'css', 'scss', 'html'].includes(ext) || imports.some(i => ['react', 'react-dom', 'vue', 'svelte', 'solid-js', '@angular/core'].includes(i))) return 'frontend'
  if (/(^|\/)(main|server|backend|api|routes|controllers|services|db|models|cmd|internal)(\/|$)/.test(l) || ['py', 'go', 'rs', 'java', 'kt', 'cs', 'rb', 'php'].includes(ext) || imports.some(i => ['express', 'fastify', 'koa', 'electron', 'hono', '@nestjs/core'].includes(i))) return 'backend'
  if (/(^|\/)(lib|utils?|types|helpers)(\/|$)/.test(l)) return 'shared'
  return 'other'
}

const lineOf = (starts: number[], idx: number) => { let lo = 0, hi = starts.length - 1; while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (starts[mid] <= idx) lo = mid; else hi = mid - 1 } return lo + 1 }
const pkgName = (spec: string) => (spec.startsWith('@') ? spec.split('/').slice(0, 2).join('/') : spec.split('/')[0])
const routeRe = (p: string) => new RegExp('^' + p.replace(/[.*+?^${}()|[\]\\]/g, m => (m === '*' ? '.*' : '\\' + m)).replace(/\\\{[^}]*\\\}|:[A-Za-z_]\w*/g, '[^/]+') + '/?$')

export function buildGraph(root: string): ContextMapData {
  const all = walkFiles(root, { limit: 8000 })
  const fileSet = new Set(all)
  const ts = loadTsPaths(root)
  const hasSrcAlias = !ts.paths.length && fileSet.size > 0 && all.some(f => f.startsWith('src/'))
  const nodes: MapNode[] = [], edges: MapEdge[] = []
  const nodeById = new Map<string, MapNode>()
  const langs: Record<string, number> = {}
  let lines = 0
  const routes: { file: string; re: RegExp; label: string }[] = [], calls: { file: string; path: string }[] = []
  const ipcH = new Map<string, string>(), ipcC: { file: string; ch: string }[] = []
  const pkgCount = new Map<string, number>()

  const tryResolve = (cand: string): string | undefined => {
    cand = path.posix.normalize(cand).replace(/^\.\//, '')
    const bases = [cand]
    const m = /\.(m?js|jsx|cjs)$/.exec(cand); if (m) bases.push(cand.slice(0, -m[0].length) + (m[1] === 'jsx' ? '.tsx' : m[1] === 'mjs' ? '.mts' : m[1] === 'cjs' ? '.cts' : '.ts'), cand.slice(0, -m[0].length) + '.tsx')
    for (const b of bases) {
      if (fileSet.has(b)) return b
      for (const e of RESOLVE_EXT) if (fileSet.has(b + e)) return b + e
      for (const e of RESOLVE_EXT) if (fileSet.has(`${b}/index${e}`)) return `${b}/index${e}`
    }
    return undefined
  }
  const resolveJs = (from: string, spec: string): { kind: 'local' | 'package' | 'builtin' | 'unresolved'; to?: string } => {
    spec = spec.split('?')[0]
    if (spec.startsWith('.')) { const to = tryResolve(path.posix.join(path.posix.dirname(from), spec)); return to ? { kind: 'local', to } : { kind: 'unresolved' } }
    if (BUILTIN.has(spec) || spec.startsWith('node:')) return { kind: 'builtin' }
    for (const [pat, targets] of ts.paths) {
      const star = pat.indexOf('*'); const pre = star < 0 ? pat : pat.slice(0, star), post = star < 0 ? '' : pat.slice(star + 1)
      if (spec.startsWith(pre) && spec.endsWith(post) && spec.length >= pre.length + post.length) {
        const rest = spec.slice(pre.length, spec.length - post.length)
        for (const t of targets) { const to = tryResolve(path.posix.join(ts.baseUrl || '.', t.replace('*', rest))); if (to) return { kind: 'local', to } }
        return { kind: 'unresolved' }
      }
    }
    if (ts.baseUrl) { const to = tryResolve(path.posix.join(ts.baseUrl, spec)); if (to) return { kind: 'local', to } }
    if (hasSrcAlias && (spec.startsWith('@/') || spec.startsWith('~/'))) { const to = tryResolve('src/' + spec.slice(2)); return to ? { kind: 'local', to } : { kind: 'unresolved' } }
    if (/^[a-z]+:/i.test(spec) && !spec.startsWith('node:')) return { kind: 'builtin' } // virtual:, http:, data: ...
    return { kind: 'package' }
  }

  for (const rel of all) {
    const ext = extOf(rel)
    if (LANG[ext]) langs[LANG[ext]] = (langs[LANG[ext]] || 0) + 1
    if (!SRC_EXT.has(ext)) continue
    let text = ''; let size = 0
    try { size = fs.statSync(path.join(root, rel)).size; if (size > 600_000) { nodes.push(mk(rel, ext, size, 0, 'other')); continue } text = fs.readFileSync(path.join(root, rel), 'utf8') } catch { continue }
    const starts = [0]; for (let i = 0; i < text.length; i++) if (text.charCodeAt(i) === 10) starts.push(i + 1)
    lines += starts.length
    const imports: MapNode['imports'] = []
    const seen = new Set<string>()
    const add = (spec: string, kind: MapNode['imports'][0]['kind'], to: string | undefined, idx: number) => { const k = spec + '|' + kind; if (seen.has(k)) return; seen.add(k); imports.push({ spec, kind, to, line: lineOf(starts, idx) }) }
    const exportsList: string[] = [], fns: { name: string; line: number }[] = []
    if (JS_EXT.includes(ext)) {
      for (const re of RE_IMPORT) { re.lastIndex = 0; let m; while ((m = re.exec(text))) { const r = resolveJs(rel, m[1]); add(m[1], r.kind, r.to, m.index) } }
      RE_EXPORT.lastIndex = 0; let m; while ((m = RE_EXPORT.exec(text)) && exportsList.length < 40) if (!exportsList.includes(m[1])) exportsList.push(m[1])
      if (/export\s+default\b/.test(text)) exportsList.unshift('default')
      const ex = /export\s*\{([^}]+)\}/g; while ((m = ex.exec(text)) && exportsList.length < 40) for (const n of m[1].split(',')) { const nm = n.trim().split(/\s+as\s+/).pop()!.trim(); if (nm && !exportsList.includes(nm)) exportsList.push(nm) }
      for (const re of RE_FN) { re.lastIndex = 0; while ((m = re.exec(text)) && fns.length < 40) if (!fns.some(f => f.name === m![1])) fns.push({ name: m[1], line: lineOf(starts, m.index) }) }
    } else if (ext === 'py') {
      const re = /^[ \t]*(?:from\s+(\.*[\w.]*)\s+import|import\s+([\w.]+))/gm; let m
      while ((m = re.exec(text))) {
        const spec = m[1] ?? m[2]
        if (spec.startsWith('.')) { const dots = spec.match(/^\.+/)![0].length, rest = spec.slice(dots).replace(/\./g, '/'); let dir = path.posix.dirname(rel); for (let i = 1; i < dots; i++) dir = path.posix.dirname(dir); const c = path.posix.join(dir, rest); const to = [c + '.py', c + '/__init__.py'].find(x => fileSet.has(x)); add(spec, to ? 'local' : 'unresolved', to, m.index) }
        else { const c = spec.replace(/\./g, '/'); const to = [c + '.py', c + '/__init__.py', 'src/' + c + '.py', 'src/' + c + '/__init__.py'].find(x => fileSet.has(x)); add(spec, to ? 'local' : 'package', to, m.index) }
      }
      const fr = /^(?:async\s+)?def\s+(\w+)|^class\s+(\w+)/gm; while ((m = fr.exec(text)) && fns.length < 40) fns.push({ name: m[1] || m[2], line: lineOf(starts, m.index) })
    } else if (ext === 'rs') {
      const re = /^\s*(?:pub\s+)?mod\s+(\w+)\s*;/gm; let m
      while ((m = re.exec(text))) { const d = path.posix.dirname(rel); const to = [`${d}/${m[1]}.rs`, `${d}/${m[1]}/mod.rs`].find(x => fileSet.has(x)); if (to) add(m[1], 'local', to, m.index) }
      const fr = /^\s*(?:pub\s+)?(?:async\s+)?(?:fn|struct|enum|trait)\s+(\w+)/gm; while ((m = fr.exec(text)) && fns.length < 40) fns.push({ name: m[1], line: lineOf(starts, m.index) })
    } else if (ext === 'css' || ext === 'scss') {
      const re = /@import\s+(?:url\()?['"]([^'"]+)['"]/g; let m; while ((m = re.exec(text))) { const to = tryResolve(path.posix.join(path.posix.dirname(rel), m[1])); add(m[1], to ? 'local' : m[1].startsWith('.') ? 'unresolved' : 'package', to, m.index) }
    } else if (ext === 'html') {
      const re = /(?:src|href)=["'](\.{0,2}\/?[^"':]+\.(?:js|ts|css|tsx|jsx))["']/g; let m; while ((m = re.exec(text))) { const p = m[1].startsWith('/') ? m[1].slice(1) : path.posix.join(path.posix.dirname(rel), m[1]); const to = tryResolve(p); if (to) add(m[1], 'local', to, m.index) }
    }
    for (const i of imports) if (i.kind === 'package') { const n = pkgName(i.spec); pkgCount.set(n, (pkgCount.get(n) || 0) + 1) }
    const node = mk(rel, ext, size, starts.length, layerOf(rel, ext, imports.filter(i => i.kind === 'package').map(i => pkgName(i.spec))))
    node.imports = imports; node.exports = exportsList; node.functions = fns
    nodes.push(node); nodeById.set(rel, node)
    if (JS_EXT.includes(ext) || ext === 'py') {
      const rr = ext === 'py' ? RE_PY_ROUTE : RE_ROUTE; rr.lastIndex = 0; let m
      while ((m = rr.exec(text))) if (m[2].startsWith('/')) routes.push({ file: rel, re: routeRe(m[2]), label: `${m[1].toUpperCase()} ${m[2]}` })
      const nx = /(?:^|\/)(?:app|pages)\/api\/(.*?)(?:\/route)?\.(?:ts|js|tsx|jsx)$/.exec(rel); if (nx) routes.push({ file: rel, re: routeRe('/api/' + nx[1].replace(/\[([^\]]+)\]/g, ':$1').replace(/\/?index$/, '')), label: `/api/${nx[1]}` })
      for (const re of RE_CALL) { re.lastIndex = 0; while ((m = re.exec(text))) { const p = m[1].replace(/^https?:\/\/[^/]+/, '').split('?')[0].replace(/\$\{[^}]*\}/g, ':p'); if (p.startsWith('/')) calls.push({ file: rel, path: p }) } }
      RE_IPC_H.lastIndex = 0; while ((m = RE_IPC_H.exec(text))) ipcH.set(m[1], rel)
      RE_IPC_C.lastIndex = 0; while ((m = RE_IPC_C.exec(text))) ipcC.push({ file: rel, ch: m[1] })
    }
  }
  function mk(rel: string, ext: string, size: number, ln: number, layer: MapNode['layer']): MapNode {
    return { id: rel, ext, lang: LANG[ext] || ext, size, lines: ln, layer, dir: path.posix.dirname(rel) === '.' ? '' : path.posix.dirname(rel), exports: [], functions: [], imports: [], importedBy: [] }
  }
  for (const n of nodes) for (const i of n.imports) if (i.to && nodeById.has(i.to) && i.to !== n.id) { edges.push({ from: n.id, to: i.to, kind: 'import' }); nodeById.get(i.to)!.importedBy.push(n.id) }
  const seenE = new Set<string>()
  for (const c of calls) for (const r of routes) if (r.file !== c.file && r.re.test(c.path)) { const k = c.file + '>' + r.file + r.label; if (!seenE.has(k)) { seenE.add(k); edges.push({ from: c.file, to: r.file, kind: 'http', label: r.label }) } }
  for (const c of ipcC) { const h = ipcH.get(c.ch); if (h && h !== c.file) { const k = c.file + '>' + h + c.ch; if (!seenE.has(k)) { seenE.add(k); edges.push({ from: c.file, to: h, kind: 'ipc', label: c.ch }) } } }
  const frameworks = (() => { try { return profileProject(root).frameworks } catch { return [] } })()
  return { nodes, edges, packages: [...pkgCount.entries()].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count), stats: { files: all.length, sourceFiles: nodes.length, lines, languages: langs }, frameworks, scannedAt: Date.now(), truncated: all.length >= 8000 }
}

const cache = new Map<string, ContextMapData>()
export function contextMap(workspaceId: string, root: string, refresh: boolean): ContextMapData {
  if (!refresh && cache.has(workspaceId)) return cache.get(workspaceId)!
  const d = buildGraph(root); cache.set(workspaceId, d); return d
}
export const cachedMap = (workspaceId: string) => cache.get(workspaceId)
export function importersOf(g: ContextMapData | undefined, rel: string): string[] { return g?.nodes.find(n => n.id === rel)?.importedBy || [] }
export function transitiveImporters(g: ContextMapData, rel: string, max = 60): string[] {
  const byId = new Map(g.nodes.map(n => [n.id, n])); const seen = new Set<string>([rel]); const q = [rel]
  while (q.length && seen.size < max) { const cur = q.shift()!; for (const i of byId.get(cur)?.importedBy || []) if (!seen.has(i)) { seen.add(i); q.push(i) } }
  seen.delete(rel); return [...seen]
}
