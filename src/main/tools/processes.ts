import { spawn, execFile, type ChildProcess } from 'node:child_process'
import { uid } from '../store/json'
import { emit } from '../bus'
import { redact } from '../security/redact'
import { scrubEnv } from '../security/commands'
import type { ProcessInfo } from '../../shared/types'

interface Proc { info: ProcessInfo; child: ChildProcess; buf: string; keys: string[] }
const procs = new Map<string, Proc>()
const BUF_MAX = 1_500_000

export interface RunResult { exitCode: number | null; timedOut: boolean; cancelled: boolean; output: string; truncated: boolean; durationMs: number }
export interface SpawnOpts {
  workspaceId: string; command: string; cwd: string
  origin: ProcessInfo['origin']; sessionId?: string; background?: boolean
  timeoutMs?: number; passSecretEnv: boolean; redactKeys: string[]
  signal?: AbortSignal; onOutput?: (chunk: string) => void
}

export function killTree(child: ChildProcess) {
  if (!child.pid || child.exitCode !== null) return
  try {
    if (process.platform === 'win32') execFile('taskkill', ['/pid', String(child.pid), '/T', '/F'], () => {})
    else process.kill(-child.pid, 'SIGKILL')
  } catch { try { child.kill('SIGKILL') } catch { /* already gone */ } }
}

export function spawnCommand(o: SpawnOpts): { id: string; done: Promise<RunResult> } {
  const id = uid('p_')
  const started = Date.now()
  const env = { ...scrubEnv(process.env, o.passSecretEnv), CI: 'true', NO_COLOR: '1', FORCE_COLOR: '0', GIT_TERMINAL_PROMPT: '0', PAGER: 'cat', GIT_PAGER: 'cat' }
  const child = spawn(o.command, [], { shell: true, cwd: o.cwd, env, windowsHide: true, detached: process.platform !== 'win32', stdio: ['ignore', 'pipe', 'pipe'] })
  const info: ProcessInfo = { id, workspaceId: o.workspaceId, command: o.command, cwd: o.cwd, startedAt: started, running: true, background: !!o.background, sessionId: o.sessionId, origin: o.origin }
  const p: Proc = { info, child, buf: '', keys: o.redactKeys }
  procs.set(id, p)
  emit('process:update', { ...info })
  let timedOut = false, cancelled = false
  const onData = (d: Buffer) => {
    const chunk = redact(d.toString('utf8'), o.redactKeys)
    p.buf += chunk; if (p.buf.length > BUF_MAX) p.buf = p.buf.slice(-BUF_MAX)
    o.onOutput?.(chunk); emit('process:output', { id, chunk })
  }
  child.stdout?.on('data', onData); child.stderr?.on('data', onData)
  let timer: NodeJS.Timeout | undefined
  if (o.timeoutMs && !o.background) timer = setTimeout(() => { timedOut = true; killTree(child) }, o.timeoutMs)
  const abort = () => { cancelled = true; killTree(child) }
  if (o.signal) { if (o.signal.aborted) abort(); else o.signal.addEventListener('abort', abort, { once: true }) }
  const done = new Promise<RunResult>(resolve => {
    const finish = (code: number | null) => {
      if (!info.running) return
      if (timer) clearTimeout(timer)
      o.signal?.removeEventListener('abort', abort)
      info.running = false; info.exitCode = code; info.endedAt = Date.now()
      emit('process:update', { ...info })
      const out = p.buf
      const truncated = out.length > 30000
      resolve({ exitCode: code, timedOut, cancelled, output: truncated ? out.slice(0, 8000) + `\n… [${out.length - 30000} characters omitted] …\n` + out.slice(-22000) : out, truncated, durationMs: Date.now() - started })
    }
    child.on('error', e => { p.buf += `\n[spawn error] ${e.message}\n`; finish(null) })
    child.on('close', code => finish(code))
  })
  return { id, done }
}

export const listProcesses = (workspaceId: string): ProcessInfo[] => [...procs.values()].filter(p => p.info.workspaceId === workspaceId).map(p => ({ ...p.info })).sort((a, b) => b.startedAt - a.startedAt)
export const processOutput = (id: string): string => procs.get(id)?.buf || ''
export const stopProcess = (id: string) => { const p = procs.get(id); if (p) killTree(p.child) }
export const processInfo = (id: string) => procs.get(id)?.info
export function killAllProcesses() { for (const p of procs.values()) if (p.info.running) killTree(p.child) }
