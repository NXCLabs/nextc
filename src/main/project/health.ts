import fs from 'node:fs'
import path from 'node:path'
import { findSecrets } from '../security/redact'
import { git } from './git'
import { extOf, walkFiles } from './files'
import { profileProject } from './profile'
import { spawnCommand } from '../tools/processes'
import { protectionOf } from '../security/guard'
import type { ContextMapData, HealthFinding, HealthReport, Severity, Workspace } from '../../shared/types'

const SEV_ORDER: Record<Severity, number> = { critical: 0, high: 1, medium: 2, low: 3, info: 4 }
const isTest = (f: string) => /(^|\/)(tests?|__tests__|specs?|e2e)(\/|$)|\.(test|spec)\./.test(f)
const SRC = new Set(['ts', 'tsx', 'js', 'jsx', 'mjs', 'cjs', 'py', 'go', 'rs', 'java', 'kt', 'cs', 'rb', 'php', 'vue', 'svelte'])
const TOOLING = /^(typescript|eslint.*|prettier.*|vite|@vitejs\/.*|esbuild|webpack.*|babel.*|@babel\/.*|ts-node|tsx|rollup.*|postcss|autoprefixer|tailwindcss|jest|vitest|ts-jest|@types\/.*|nodemon|concurrently|husky|lint-staged|cross-env|rimraf|electron(-.*)?|@electron\/.*|turbo|nx|@swc\/.*|sass|less|stylelint.*|playwright|@playwright\/.*|cypress|mocha|chai|sinon|eslint)$/

export async function healthReport(ws: Workspace, graph: ContextMapData, runChecks: boolean): Promise<HealthReport> {
  const root = ws.path
  const F: HealthFinding[] = []
  const checks: HealthReport['checksRun'] = []
  let n = 0
  const add = (f: Omit<HealthFinding, 'id'>) => F.push({ id: `h${++n}`, ...f })
  const pkg = (() => { try { return JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')) } catch { return null } })()
  const declared = new Set<string>([...Object.keys(pkg?.dependencies || {}), ...Object.keys(pkg?.devDependencies || {}), ...Object.keys(pkg?.peerDependencies || {}), ...Object.keys(pkg?.optionalDependencies || {})])

  // --- broken imports
  for (const node of graph.nodes) for (const i of node.imports) if (i.kind === 'unresolved') add({ category: 'imports', severity: isTest(node.id) ? 'medium' : 'high', title: `Unresolved import "${i.spec}"`, detail: `${node.id} imports a path that does not exist in the project.`, file: node.id, line: i.line, fix: 'Fix the path, create the missing file, or remove the import.' })

  // --- dependencies
  if (pkg) {
    const used = new Map<string, string[]>()
    for (const node of graph.nodes) for (const i of node.imports) if (i.kind === 'package') { const nm = i.spec.startsWith('@') ? i.spec.split('/').slice(0, 2).join('/') : i.spec.split('/')[0]; if (!used.has(nm)) used.set(nm, []); used.get(nm)!.push(node.id) }
    const selfName = pkg.name
    for (const [name, files] of used) {
      if (declared.has(name) || name === selfName || name.startsWith('#') || name.startsWith('~') || name.startsWith('@/')) continue
      if (!graph.nodes.some(nd => nd.ext === 'js' || nd.ext === 'ts' || nd.ext === 'tsx' || nd.ext === 'jsx' || nd.ext === 'mjs' || nd.ext === 'cjs' || nd.ext === 'vue' || nd.ext === 'svelte')) continue
      const onlyTests = files.every(isTest)
      const firstNode = graph.nodes.find(x => x.id === files[0])
      add({ category: 'dependencies', severity: onlyTests ? 'medium' : 'high', title: `"${name}" is imported but not listed in package.json`, detail: `Used in ${files.length} file${files.length > 1 ? 's' : ''}; it only works if something else happens to install it.`, file: files[0], line: firstNode?.imports.find(i => i.spec.startsWith(name))?.line, locations: files.slice(0, 8).map(f => ({ file: f, line: 0 })), fix: `Add it: ${profileProject(root).packageManager || 'npm'} install ${name}` })
    }
    if (declared.size && !fs.existsSync(path.join(root, 'node_modules'))) add({ category: 'dependencies', severity: 'medium', title: 'Dependencies are not installed', detail: 'package.json lists dependencies but there is no node_modules folder, so builds and tests will fail.', fix: `Run ${profileProject(root).commands.install || 'npm install'}` })
    // unused (heuristic): not imported and not mentioned in scripts or root config files
    let cfgText = JSON.stringify(pkg.scripts || {}) + JSON.stringify(pkg.eslintConfig || {}) + JSON.stringify(pkg.babel || {})
    try { for (const f of fs.readdirSync(root)) if (/(config|rc)(\.|$)|^\.|tsconfig/.test(f) && fs.statSync(path.join(root, f)).isFile() && fs.statSync(path.join(root, f)).size < 100000) cfgText += fs.readFileSync(path.join(root, f), 'utf8') } catch { /* ignore */ }
    for (const name of Object.keys(pkg.dependencies || {})) {
      if (used.has(name) || TOOLING.test(name) || cfgText.includes(name) || used.has('@types/' + name)) continue
      add({ category: 'dependencies', severity: 'low', title: `"${name}" may be unused`, detail: 'Listed under dependencies but never imported in the scanned source, scripts or config files.', fix: `If it is really unused: ${profileProject(root).packageManager || 'npm'} uninstall ${name}`, heuristic: true })
    }
  }

  // --- security
  const files = walkFiles(root, { limit: 8000 })
  const dup = new Map<string, { file: string; line: number }[]>()
  const patterns: [RegExp, Severity, string, string][] = [
    [/\beval\s*\(/, 'medium', 'Use of eval()', 'eval executes arbitrary strings as code.'],
    [/\bnew Function\s*\(/, 'medium', 'Use of new Function()', 'Builds code from strings at runtime.'],
    [/dangerouslySetInnerHTML/, 'medium', 'dangerouslySetInnerHTML', 'Renders raw HTML; make sure the content is sanitised.'],
    [/\.innerHTML\s*=(?!=)/, 'medium', 'Assignment to innerHTML', 'Can introduce cross-site scripting if the value is not sanitised.'],
    [/(?:exec|execSync)\s*\(\s*(?:`[^`]*\$\{|[^)'"`]+\+)/, 'high', 'Shell command built from variables', 'child_process.exec with interpolated input risks command injection; prefer execFile with an argument array.'],
    [/rejectUnauthorized\s*:\s*false|NODE_TLS_REJECT_UNAUTHORIZED\s*=\s*['"]?0/, 'high', 'TLS certificate verification disabled', 'Connections can be intercepted.'],
    [/nodeIntegration\s*:\s*true|contextIsolation\s*:\s*false|webSecurity\s*:\s*false/, 'high', 'Insecure Electron web preferences', 'Gives web content direct access to Node.js or disables isolation.'],
    [/document\.write\s*\(/, 'low', 'document.write', 'Legacy API that can enable injection.']
  ]
  const patHits = patterns.map(() => [] as { file: string; line: number }[])
  const secretHits: { file: string; line: number; kind: string }[] = []
  const lineCounts: [string, number][] = []
  const dupLines = new Map<string, string[]>()
  for (const f of files) {
    const ext = extOf(f); const full = path.join(root, f)
    let st: fs.Stats; try { st = fs.statSync(full) } catch { continue }
    if (!SRC.has(ext) && !['json', 'yml', 'yaml', 'toml', 'env', 'ini', 'cfg', 'sh', 'ps1'].includes(ext)) { if (st.size > 1_500_000 && !/\.(lock)$/.test(f)) add({ category: 'performance', severity: 'medium', title: `Large file committed: ${f}`, detail: `${(st.size / 1e6).toFixed(1)} MB. Large assets slow clones and builds.`, file: f, fix: 'Compress it, move it to a CDN/release asset, or use Git LFS.' }); continue }
    if (st.size > 800_000 || /(\.min\.|\.lock$|package-lock|pnpm-lock|yarn\.lock)/.test(f) || protectionOf(f) === 'secret') continue
    let text: string; try { text = fs.readFileSync(full, 'utf8') } catch { continue }
    const lines = text.split(/\r?\n/)
    if (SRC.has(ext)) lineCounts.push([f, lines.length])
    const test = isTest(f)
    // hardcoded secrets (values never shown)
    if (!test) for (let i = 0; i < lines.length; i++) { const hs = findSecrets(lines[i]); const specific = hs.filter(h => h.kind !== 'hardcoded-credential'); for (const h of specific.length ? specific.slice(0, 1) : hs.slice(0, 1)) secretHits.push({ file: f, line: i + 1, kind: h.kind }) }
    if (SRC.has(ext) && !test) {
      for (let i = 0; i < lines.length; i++) { const ln = lines[i]; if (ln.length > 400) continue; patterns.forEach(([re], k) => { if (re.test(ln) && !/^\s*(\/\/|#|\*)/.test(ln) && patHits[k].length < 25) patHits[k].push({ file: f, line: i + 1 }) }) }
      // duplication windows
      const norm: { t: string; line: number }[] = []
      lines.forEach((l, i) => { const t = l.trim().replace(/\s+/g, ' '); if (t.length >= 10 && !/^[\W_]+$/.test(t) && !/^(import|export \{|\/\/|\/\*|\*|#)/.test(t)) norm.push({ t, line: i + 1 }) })
      for (let i = 0; i + 8 <= norm.length; i++) { const key = norm.slice(i, i + 8).map(x => x.t).join('\n'); const arr = dup.get(key) || []; if (arr.length < 6) arr.push({ file: f, line: norm[i].line }); dup.set(key, arr) }
    }
  }
  const byKind = new Map<string, { file: string; line: number }[]>()
  for (const h of secretHits) { if (!byKind.has(h.kind)) byKind.set(h.kind, []); byKind.get(h.kind)!.push(h) }
  for (const [kind, hits] of byKind) add({ category: 'security', severity: kind === 'hardcoded-credential' ? 'high' : 'critical', title: kind === 'hardcoded-credential' ? 'Hard-coded credential in source' : `Possible ${kind} committed to source`, detail: `${hits.length} location${hits.length > 1 ? 's' : ''}. Values are not shown here. Rotate the credential if it is real, then load it from an environment variable.`, file: hits[0].file, line: hits[0].line, locations: hits.slice(0, 10).map(h => ({ file: h.file, line: h.line })), fix: 'Move the value to an environment variable (.env, which stays out of git) and rotate it.' })
  patterns.forEach(([, sev, title, detail], k) => { const h = patHits[k]; if (h.length) add({ category: 'security', severity: sev, title, detail: `${detail} Found ${h.length >= 25 ? '25+' : h.length} time${h.length > 1 ? 's' : ''}.`, file: h[0].file, line: h[0].line, locations: h.slice(0, 10), heuristic: true }) })
  const repo = await git(root, ['rev-parse', '--is-inside-work-tree'])
  if (repo.code === 0) {
    const tracked = (await git(root, ['ls-files'])).stdout.split('\n').filter(Boolean)
    for (const t of tracked) if (protectionOf(t) === 'secret' && !/\.pub$/.test(t)) add({ category: 'security', severity: 'high', title: `Sensitive file is tracked by git: ${t}`, detail: 'Anyone with repository access can read it, and it stays in history.', file: t, fix: `git rm --cached ${t}, add it to .gitignore, and rotate any secrets it contained.` })
    if (fs.existsSync(path.join(root, 'node_modules'))) { const ig = await git(root, ['check-ignore', '-q', 'node_modules']); if (ig.code !== 0) add({ category: 'performance', severity: 'high', title: 'node_modules is not ignored by git', detail: 'Dependencies would be committed, bloating the repository.', fix: 'Add node_modules/ to .gitignore.' }) }
  }

  // --- duplication
  const pairs = new Map<string, { a: string; b: string; windows: number; first: { file: string; line: number }[] }>()
  for (const locs of dup.values()) {
    if (locs.length < 2) continue
    for (let i = 0; i < locs.length; i++) for (let j = i + 1; j < locs.length; j++) {
      const A = locs[i], B = locs[j]; if (A.file === B.file) continue
      const [x, y] = A.file < B.file ? [A, B] : [B, A]; const key = x.file + '\0' + y.file
      const p = pairs.get(key) || { a: x.file, b: y.file, windows: 0, first: [x, y] }; p.windows++; pairs.set(key, p)
    }
  }
  for (const p of [...pairs.values()].sort((a, b) => b.windows - a.windows).slice(0, 12)) if (p.windows >= 3) add({ category: 'duplication', severity: p.windows >= 30 ? 'medium' : 'low', title: `Duplicated code: ${p.a} ↔ ${p.b}`, detail: `About ${p.windows + 7} similar lines appear in both files.`, file: p.a, line: p.first[0].line, locations: p.first.map(x => ({ file: x.file, line: x.line })), fix: 'Extract the shared logic into a common module.', heuristic: true })

  // --- performance
  for (const [f, c] of lineCounts) if (c > 1200) add({ category: 'performance', severity: c > 2500 ? 'medium' : 'low', title: `Very large source file: ${f}`, detail: `${c} lines. Large files are slow to review, load and maintain.`, file: f, fix: 'Split it into smaller modules by responsibility.', heuristic: true })

  // --- build & type checks (only when the user asks; they execute project scripts)
  if (runChecks) {
    const prof = profileProject(root)
    const tscLocal = fs.existsSync(path.join(root, 'node_modules/.bin/tsc')) || fs.existsSync(path.join(root, 'node_modules/.bin/tsc.cmd'))
    const jobs: { name: string; command?: string; kind: 'types' | 'build'; skip?: string }[] = [
      { name: 'Type check', command: prof.commands.typecheck, kind: 'types', skip: prof.commands.typecheck ? undefined : (fs.existsSync(path.join(root, 'tsconfig.json')) && !tscLocal ? 'TypeScript is not installed in node_modules' : 'No type-check command found') },
      { name: 'Build', command: prof.commands.build, kind: 'build', skip: prof.commands.build ? undefined : 'No build command found' }
    ]
    for (const j of jobs) {
      if (!j.command) { checks.push({ name: j.name, status: 'skipped', note: j.skip }); continue }
      if (!fs.existsSync(path.join(root, 'node_modules')) && pkg) { checks.push({ name: j.name, command: j.command, status: 'skipped', note: 'Dependencies are not installed' }); continue }
      const t0 = Date.now()
      const { done } = spawnCommand({ workspaceId: ws.id, command: j.command, cwd: root, origin: 'verify', timeoutMs: 240000, passSecretEnv: false, redactKeys: [] })
      const r = await done
      checks.push({ name: j.name, command: j.command, status: r.exitCode === 0 ? 'ok' : 'failed', ms: Date.now() - t0, note: r.timedOut ? 'Timed out after 4 minutes' : undefined })
      if (r.exitCode === 0) continue
      const tsErr = [...r.output.matchAll(/^(.+?)\((\d+),(\d+)\):\s+error\s+(TS\d+):\s+(.*)$/gm)]
      if (tsErr.length) for (const m of tsErr.slice(0, 60)) add({ category: 'types', severity: 'high', title: `${m[4]}: ${m[5].slice(0, 140)}`, detail: `${m[1]}:${m[2]}`, file: m[1].replace(/\\/g, '/'), line: Number(m[2]) })
      else add({ category: j.kind, severity: j.kind === 'build' ? 'critical' : 'high', title: `${j.name} failed`, detail: r.output.trim().split('\n').slice(-18).join('\n'), fix: `Run ${j.command} and fix the first error.` })
    }
  } else checks.push({ name: 'Build & type check', status: 'skipped', note: 'Not run. These execute your project scripts; start them with "Run build & type checks".' })

  F.sort((a, b) => SEV_ORDER[a.severity] - SEV_ORDER[b.severity] || a.category.localeCompare(b.category))
  const w: Record<Severity, number> = { critical: 15, high: 6, medium: 2, low: 0.5, info: 0 }
  return { workspaceId: ws.id, ranAt: Date.now(), findings: F, checksRun: checks, score: Math.max(0, Math.round(100 - F.reduce((s, f) => s + w[f.severity], 0))) }
}
