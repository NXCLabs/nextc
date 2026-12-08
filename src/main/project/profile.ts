import fs from 'node:fs'
import path from 'node:path'
import { walkFiles, extOf } from './files'

export interface ProjectProfile {
  name: string
  languages: Record<string, number>
  frameworks: string[]
  packageManager?: string
  scripts: Record<string, string>
  deps: string[]
  devDeps: string[]
  conventions: string[]
  structure: string[]
  commands: { install?: string; build?: string; test?: string; typecheck?: string; dev?: string; lint?: string }
  fileCount: number
}
const LANG: Record<string, string> = { ts: 'TypeScript', tsx: 'TypeScript', js: 'JavaScript', jsx: 'JavaScript', mjs: 'JavaScript', cjs: 'JavaScript', py: 'Python', rs: 'Rust', go: 'Go', java: 'Java', kt: 'Kotlin', cs: 'C#', rb: 'Ruby', php: 'PHP', c: 'C', cpp: 'C++', h: 'C/C++', swift: 'Swift', vue: 'Vue', svelte: 'Svelte', css: 'CSS', scss: 'SCSS', html: 'HTML', sh: 'Shell', dart: 'Dart' }
const FW: [string, string][] = [['react', 'React'], ['next', 'Next.js'], ['vue', 'Vue'], ['svelte', 'Svelte'], ['@angular/core', 'Angular'], ['solid-js', 'Solid'], ['express', 'Express'], ['fastify', 'Fastify'], ['koa', 'Koa'], ['hono', 'Hono'], ['@nestjs/core', 'NestJS'], ['electron', 'Electron'], ['@tauri-apps/api', 'Tauri'], ['vite', 'Vite'], ['webpack', 'Webpack'], ['tailwindcss', 'Tailwind CSS'], ['typescript', 'TypeScript'], ['vitest', 'Vitest'], ['jest', 'Jest'], ['mocha', 'Mocha'], ['@playwright/test', 'Playwright'], ['prisma', 'Prisma'], ['zustand', 'Zustand'], ['redux', 'Redux'], ['@reduxjs/toolkit', 'Redux Toolkit'], ['react-native', 'React Native'], ['astro', 'Astro'], ['nuxt', 'Nuxt']]

function readJsonFile(p: string): any { try { return JSON.parse(fs.readFileSync(p, 'utf8')) } catch { return null } }
const has = (root: string, f: string) => fs.existsSync(path.join(root, f))

export function profileProject(root: string): ProjectProfile {
  const files = walkFiles(root, { limit: 8000 })
  const languages: Record<string, number> = {}
  for (const f of files) { const l = LANG[extOf(f)]; if (l) languages[l] = (languages[l] || 0) + 1 }
  const pkg = readJsonFile(path.join(root, 'package.json'))
  const deps = Object.keys(pkg?.dependencies || {}), devDeps = Object.keys(pkg?.devDependencies || {})
  const all = new Set([...deps, ...devDeps])
  const frameworks = FW.filter(([k]) => all.has(k)).map(([, v]) => v)
  const text = (f: string) => { try { return fs.readFileSync(path.join(root, f), 'utf8') } catch { return '' } }
  const py = text('pyproject.toml') + text('requirements.txt')
  for (const [k, v] of [['django', 'Django'], ['flask', 'Flask'], ['fastapi', 'FastAPI'], ['pytest', 'pytest'], ['numpy', 'NumPy'], ['torch', 'PyTorch']] as const) if (new RegExp(`\\b${k}\\b`, 'i').test(py)) frameworks.push(v)
  const cargo = text('Cargo.toml'); if (cargo) { frameworks.push('Rust (Cargo)'); if (/tauri/.test(cargo)) frameworks.push('Tauri') }
  if (has(root, 'go.mod')) frameworks.push('Go modules')
  const pm = has(root, 'pnpm-lock.yaml') ? 'pnpm' : has(root, 'yarn.lock') ? 'yarn' : has(root, 'bun.lockb') || has(root, 'bun.lock') ? 'bun' : has(root, 'package-lock.json') ? 'npm' : pkg ? 'npm' : undefined
  const scripts: Record<string, string> = pkg?.scripts || {}
  const run = (s: string) => pm === 'npm' ? `npm run ${s}` : pm ? `${pm} ${s}` : `npm run ${s}`
  const commands: ProjectProfile['commands'] = {}
  if (pkg) {
    commands.install = `${pm || 'npm'} install`
    if (scripts.build) commands.build = run('build')
    if (scripts.test) commands.test = pm === 'npm' ? 'npm test' : `${pm} test`
    if (scripts.dev) commands.dev = run('dev'); else if (scripts.start) commands.dev = pm === 'npm' ? 'npm start' : `${pm} start`
    if (scripts.lint) commands.lint = run('lint')
    if (scripts.typecheck) commands.typecheck = run('typecheck')
    else if (has(root, 'tsconfig.json') && fs.existsSync(path.join(root, 'node_modules/.bin/tsc'))) commands.typecheck = 'npx tsc --noEmit'
  } else if (has(root, 'Cargo.toml')) { commands.build = 'cargo build'; commands.test = 'cargo test'; commands.typecheck = 'cargo check' }
  else if (has(root, 'go.mod')) { commands.build = 'go build ./...'; commands.test = 'go test ./...'; commands.typecheck = 'go vet ./...' }
  else if (py) { commands.test = 'pytest' }

  const conventions: string[] = []
  const ts = readJsonFile(path.join(root, 'tsconfig.json'))
  if (ts) conventions.push(ts.compilerOptions?.strict ? 'TypeScript strict mode is on' : 'TypeScript strict mode is off')
  for (const [f, label] of [['.prettierrc', 'Prettier'], ['.prettierrc.json', 'Prettier'], ['prettier.config.js', 'Prettier'], ['.eslintrc.json', 'ESLint'], ['.eslintrc.js', 'ESLint'], ['eslint.config.js', 'ESLint'], ['eslint.config.mjs', 'ESLint'], ['.editorconfig', 'EditorConfig'], ['ruff.toml', 'Ruff'], ['rustfmt.toml', 'rustfmt']] as const) if (has(root, f) && !conventions.includes(`${label} is configured`)) conventions.push(`${label} is configured`)
  // sample style from source files
  let tabs = 0, spaces = 0, semi = 0, noSemi = 0, single = 0, dbl = 0; const widths: Record<number, number> = {}
  for (const f of files.filter(f => ['ts', 'tsx', 'js', 'jsx', 'mjs'].includes(extOf(f))).slice(0, 40)) {
    let t = ''; try { t = fs.readFileSync(path.join(root, f), 'utf8').slice(0, 20000) } catch { continue }
    for (const line of t.split('\n').slice(0, 300)) {
      if (/^\t/.test(line)) tabs++; else { const m = /^( +)\S/.exec(line); if (m) { spaces++; widths[m[1].length] = (widths[m[1].length] || 0) + 1 } }
      if (/;\s*$/.test(line)) semi++; else if (/[)\]}\w'"`]\s*$/.test(line) && !/[{,(]\s*$/.test(line)) noSemi++
      single += (line.match(/'/g) || []).length; dbl += (line.match(/"/g) || []).length
    }
  }
  if (tabs + spaces > 20) { const w = Object.entries(widths).sort((a, b) => b[1] - a[1])[0]?.[0]; conventions.push(tabs > spaces ? 'Indentation: tabs' : `Indentation: ${w || 2} spaces`) }
  if (semi + noSemi > 50) conventions.push(semi > noSemi * 1.5 ? 'JS/TS: semicolons' : noSemi > semi * 1.5 ? 'JS/TS: no semicolons' : 'JS/TS: mixed semicolon usage')
  if (single + dbl > 50) conventions.push(single > dbl * 1.5 ? 'JS/TS: single quotes' : dbl > single * 1.5 ? 'JS/TS: double quotes' : 'JS/TS: mixed quote style')

  const top = new Map<string, number>()
  for (const f of files) { const i = f.indexOf('/'); const k = i < 0 ? '(root files)' : f.slice(0, i) + '/'; top.set(k, (top.get(k) || 0) + 1) }
  const structure = [...top.entries()].sort((a, b) => b[1] - a[1]).slice(0, 14).map(([k, n]) => `${k} (${n} files)`)
  return { name: pkg?.name || path.basename(root), languages, frameworks: [...new Set(frameworks)], packageManager: pm, scripts, deps, devDeps, conventions, structure, commands, fileCount: files.length }
}
