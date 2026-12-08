import { execFile } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { createPatch } from 'diff'
import type { GitBranch, GitFile, GitStatus } from '../../shared/types'

export function git(root: string, args: string[], timeout = 20000): Promise<{ code: number; stdout: string; stderr: string }> {
  return new Promise(resolve => {
    execFile('git', ['-c', 'core.quotepath=false', ...args], { cwd: root, timeout, maxBuffer: 32 * 1024 * 1024, env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_OPTIONAL_LOCKS: '0', LC_ALL: 'C' } }, (err, stdout, stderr) => {
      resolve({ code: err ? ((err as any).code === 'ENOENT' ? 127 : typeof (err as any).code === 'number' ? (err as any).code : 1) : 0, stdout: String(stdout), stderr: String(stderr) })
    })
  })
}

export async function gitStatus(root: string): Promise<GitStatus> {
  const inside = await git(root, ['rev-parse', '--is-inside-work-tree'])
  if (inside.code === 127) return { isRepo: false, files: [], error: 'git is not installed or not on PATH' }
  if (inside.code !== 0 || inside.stdout.trim() !== 'true') return { isRepo: false, files: [] }
  const r = await git(root, ['status', '--porcelain=v2', '--branch', '-z', '--untracked-files=all'])
  const st: GitStatus = { isRepo: true, files: [] }
  const toks = r.stdout.split('\0')
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i]; if (!t) continue
    if (t.startsWith('# branch.head ')) st.branch = t.slice(14)
    else if (t.startsWith('# branch.upstream ')) st.upstream = t.slice(18)
    else if (t.startsWith('# branch.ab ')) { const m = /\+(\d+) -(\d+)/.exec(t); if (m) { st.ahead = +m[1]; st.behind = +m[2] } }
    else if (t[0] === '1') { const p = t.split(' '); st.files.push({ path: p.slice(8).join(' '), index: p[1][0], worktree: p[1][1] }) }
    else if (t[0] === '2') { const p = t.split(' '); st.files.push({ path: p.slice(9).join(' '), index: p[1][0], worktree: p[1][1], renamedFrom: toks[++i] }) }
    else if (t[0] === 'u') { const p = t.split(' '); st.files.push({ path: p.slice(10).join(' '), index: 'U', worktree: 'U' }) }
    else if (t[0] === '?') st.files.push({ path: t.slice(2), index: '?', worktree: '?' })
  }
  return st
}
export async function gitDiff(root: string, rel: string, staged: boolean): Promise<string> {
  const abs = path.join(root, rel)
  const tracked = await git(root, ['ls-files', '--error-unmatch', '--', rel])
  if (tracked.code !== 0 && fs.existsSync(abs) && !staged) { try { return createPatch(rel, '', fs.readFileSync(abs, 'utf8'), '', '', { context: 3 }) } catch { return '' } }
  const r = await git(root, ['diff', ...(staged ? ['--cached'] : []), '--no-color', '--', rel])
  return r.stdout.slice(0, 400000)
}
export async function gitStage(root: string, paths: string[], stage: boolean): Promise<void> {
  const r = stage ? await git(root, ['add', '--', ...paths]) : await git(root, ['restore', '--staged', '--', ...paths])
  if (r.code !== 0) { if (!stage) { const r2 = await git(root, ['rm', '--cached', '-r', '-q', '--', ...paths]); if (r2.code === 0) return } throw new Error(r.stderr || 'git failed') }
}
export async function gitCommit(root: string, message: string) { const r = await git(root, ['commit', '-m', message]); return { ok: r.code === 0, output: (r.stdout + r.stderr).trim() } }
export async function gitBranches(root: string): Promise<GitBranch[]> {
  const r = await git(root, ['branch', '--format=%(HEAD)|%(refname:short)'])
  return r.stdout.split('\n').filter(Boolean).map(l => { const [h, n] = l.split('|'); return { name: n, current: h === '*' } })
}
export async function gitCheckout(root: string, branch: string, create: boolean) {
  if (!/^[\w./-]+$/.test(branch)) return { ok: false, output: 'Invalid branch name' }
  const r = await git(root, ['checkout', ...(create ? ['-b'] : []), branch]); return { ok: r.code === 0, output: (r.stdout + r.stderr).trim() }
}
export type { GitFile }
