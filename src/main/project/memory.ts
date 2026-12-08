import fs from 'node:fs'
import path from 'node:path'
import { envNamesOf } from '../security/guard'
import { profileProject } from './profile'
import type { MemoryDoc, Workspace } from '../../shared/types'

const AUTO_START = '<!-- nextc:auto:start -->'
const AUTO_END = '<!-- nextc:auto:end -->'
const NOTES = '## Notes & decisions'
const dir = (root: string) => path.join(root, '.nextc')
const memFile = (root: string) => path.join(dir(root), 'memory.md')
const instrFile = (root: string) => path.join(dir(root), 'instructions.md')

function ensureDir(root: string) {
  if (fs.existsSync(dir(root))) return
  fs.mkdirSync(dir(root), { recursive: true })
  try { // keep NextC's own files out of `git status` without touching tracked config
    const ex = path.join(root, '.git', 'info', 'exclude')
    if (fs.existsSync(path.dirname(ex))) { const cur = fs.existsSync(ex) ? fs.readFileSync(ex, 'utf8') : ''; if (!/^\.nextc\/?$/m.test(cur)) fs.appendFileSync(ex, (cur && !cur.endsWith('\n') ? '\n' : '') + '.nextc/\n') }
  } catch { /* best effort */ }
}

export function autoSection(root: string): string {
  const p = profileProject(root)
  const L: string[] = [AUTO_START, '## Project overview (auto-generated, refreshed on demand)', '']
  L.push(`- **Name:** ${p.name}`)
  const langs = Object.entries(p.languages).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([l, n]) => `${l} (${n})`).join(', ')
  if (langs) L.push(`- **Languages:** ${langs}`)
  if (p.frameworks.length) L.push(`- **Frameworks & tooling:** ${p.frameworks.join(', ')}`)
  if (p.packageManager) L.push(`- **Package manager:** ${p.packageManager}`)
  const cmds = Object.entries(p.commands).map(([k, v]) => `${k}: \`${v}\``).join(' · ')
  if (cmds) L.push(`- **Commands:** ${cmds}`)
  if (p.conventions.length) L.push(`- **Conventions detected:** ${p.conventions.join('; ')}`)
  if (p.structure.length) { L.push('- **Structure:**'); for (const s of p.structure) L.push(`  - ${s}`) }
  if (p.deps.length) L.push(`- **Dependencies:** ${p.deps.slice(0, 25).join(', ')}${p.deps.length > 25 ? ', …' : ''}`)
  L.push(AUTO_END)
  return L.join('\n')
}

export function readMemoryText(root: string): string { try { return fs.readFileSync(memFile(root), 'utf8') } catch { return '' } }

export function refreshMemory(root: string): string {
  ensureDir(root)
  const cur = readMemoryText(root)
  const auto = autoSection(root)
  let next: string
  if (cur.includes(AUTO_START) && cur.includes(AUTO_END)) next = cur.slice(0, cur.indexOf(AUTO_START)) + auto + cur.slice(cur.indexOf(AUTO_END) + AUTO_END.length)
  else next = `# Project memory\n\nThis file is yours: edit anything. NextC rewrites only the auto-generated block and appends notes below.\n\n${auto}\n\n${cur.trim() ? cur.trim() : NOTES + '\n'}\n`
  fs.writeFileSync(memFile(root), next)
  return next
}
export function saveMemoryText(root: string, text: string) { ensureDir(root); fs.writeFileSync(memFile(root), text) }
export function saveInstructionsText(root: string, text: string) { ensureDir(root); fs.writeFileSync(instrFile(root), text) }

export function appendNote(root: string, note: string): void {
  ensureDir(root)
  let cur = readMemoryText(root) || refreshMemory(root)
  if (!cur.includes(NOTES)) cur = cur.trimEnd() + `\n\n${NOTES}\n`
  const d = new Date().toISOString().slice(0, 10)
  fs.writeFileSync(memFile(root), cur.trimEnd() + `\n- [${d}] ${note.replace(/\n+/g, ' ').slice(0, 600)}\n`)
}

export function instructionSources(root: string): { file: string; text: string }[] {
  const out: { file: string; text: string }[] = []
  for (const f of ['.nextc/instructions.md', 'NEXTC.md', 'AGENTS.md']) { try { const t = fs.readFileSync(path.join(root, f), 'utf8').trim(); if (t) out.push({ file: f, text: t.slice(0, 12000) }) } catch { /* absent */ } }
  return out
}

export function envNames(root: string): { file: string; names: string[] }[] {
  const out: { file: string; names: string[] }[] = []
  try { for (const f of fs.readdirSync(root)) if (/^\.env(\..+)?$/.test(f) && !fs.statSync(path.join(root, f)).isDirectory()) out.push({ file: f, names: envNamesOf(fs.readFileSync(path.join(root, f), 'utf8')) }) } catch { /* ignore */ }
  return out
}

export function getMemoryDoc(ws: Workspace): MemoryDoc {
  const text = readMemoryText(ws.path)
  const instr = (() => { try { return fs.readFileSync(instrFile(ws.path), 'utf8') } catch { return '' } })()
  return { path: '.nextc/memory.md', text, exists: !!text, instructionsPath: '.nextc/instructions.md', instructions: instr, instructionsExists: fs.existsSync(instrFile(ws.path)), trusted: ws.trusted, envNames: envNames(ws.path) }
}
