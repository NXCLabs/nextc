import path from 'node:path'
import { classifyCommand, hasShellMeta } from '../security/commands'
import { resolveInWorkspace, toRel } from '../security/guard'
import { allowAlways, allowForSession, isAlwaysAllowed, isSessionAllowed } from '../security/approvals'
import { listProcesses, processInfo, processOutput, spawnCommand, stopProcess } from './processes'
import { err, str, type ToolSpec } from './registry'

const TEST_RE = /\b(test|tests|jest|vitest|pytest|mocha|playwright|cypress|tsc|build|lint|typecheck|check|vet|clippy|eslint|ruff|mypy)\b/i

const run_command: ToolSpec = {
  name: 'run_command', kind: 'exec',
  description: 'Run a shell command in the workspace (cmd.exe on Windows, sh elsewhere). Every command is shown to the user and, unless it is read-only, needs their approval. No interactive input is available. Use background=true for servers/watchers. Prefer dedicated tools (read_file, grep, edit_file) over cat/sed/grep.',
  schema: { type: 'object', properties: { command: { type: 'string' }, cwd: { type: 'string', description: 'Working directory relative to the workspace (default root)' }, timeout_sec: { type: 'integer', description: 'Default 120, max 600' }, background: { type: 'boolean', description: 'Keep running (dev servers). Returns a process id.' }, reason: { type: 'string', description: 'One sentence: why this command is needed' } }, required: ['command'] },
  async run(ctx, input) {
    const command = str(input.command, 'command').trim()
    if (!command) return err('Empty command.')
    const cls = classifyCommand(command)
    if (cls.risk === 'blocked') { ctx.log({ category: 'decision', title: 'Blocked command', detail: `${command} — ${cls.reason}`, status: 'denied' }); return err(`This command is blocked by NextC's safety rules (${cls.reason}).`) }
    if (ctx.restrictToSafeCommands && cls.risk !== 'safe') return err('In this mode only read-only commands (git status/diff/log, ls, version checks) can run. Switch to Agent mode to run other commands.')
    const abs = input.cwd ? resolveInWorkspace(ctx.root, str(input.cwd, 'cwd')) : ctx.root
    const meta = hasShellMeta(command)
    const key = cls.key
    let allowed = (cls.risk === 'safe' && ctx.settings.permissions.autoApproveReadOnlyCommands) || (cls.risk === 'normal' && !meta && (isAlwaysAllowed(ctx.workspace.id, key) || isSessionAllowed(ctx.sessionId, 'cmd:' + key)))
    if (!allowed) {
      const r = await ctx.ask({ kind: 'command', title: cls.risk === 'dangerous' ? 'Run potentially dangerous command' : 'Run command', detail: command, cwd: toRel(ctx.root, abs), risk: cls.risk === 'safe' ? 'safe' : cls.risk, reason: String(input.reason || cls.reason || '') })
      ctx.log({ category: 'decision', title: `Command ${r.decision === 'deny' ? 'denied' : 'approved'}`, detail: command, status: r.decision === 'deny' ? 'denied' : 'ok' })
      if (r.decision === 'deny') return err(`The user declined to run this command.${r.text && r.text !== 'cancelled' ? ' Their note: ' + r.text : ''} Do not retry it unchanged; ask what they would like instead.`)
      if (cls.risk === 'normal' && !meta) { if (r.decision === 'allow-session') allowForSession(ctx.sessionId, 'cmd:' + key); if (r.decision === 'allow-always') allowAlways(ctx.workspace.id, key) }
      allowed = true
    }
    ctx.setState('running')
    const timeoutMs = Math.min(Math.max(5, Number(input.timeout_sec) || ctx.settings.permissions.commandTimeoutSec), 600) * 1000
    const bg = !!input.background
    const { id, done } = spawnCommand({ workspaceId: ctx.workspace.id, command, cwd: abs, origin: 'agent', sessionId: ctx.sessionId, background: bg, timeoutMs, passSecretEnv: ctx.settings.permissions.passSecretEnv, redactKeys: ctx.secrets, signal: ctx.signal, onOutput: ctx.emitOutput })
    const rel = toRel(ctx.root, abs)
    if (bg) {
      const early = await Promise.race([done, new Promise<null>(r => setTimeout(() => r(null), 3500))])
      const out = processOutput(id).slice(-6000)
      ctx.log({ category: 'command', title: `$ ${command}`, detail: early ? `exited ${early.exitCode}` : 'started in background', status: early && early.exitCode ? 'error' : 'ok' })
      if (early) return { content: `$ ${command}\n${out}\n[process exited with code ${early.exitCode} shortly after start]`, isError: early.exitCode !== 0, ui: { kind: 'command', command, cwd: rel, exitCode: early.exitCode, durationMs: early.durationMs, truncated: false, processId: id } }
      return { content: `$ ${command}\n${out}\n[running in background as process ${id}; use process_output to read more, process_stop to stop it]`, ui: { kind: 'command', command, cwd: rel, exitCode: null, durationMs: 3500, truncated: false, processId: id } }
    }
    const r = await done
    const status = r.cancelled ? '[cancelled by user]' : r.timedOut ? `[timed out after ${timeoutMs / 1000}s and was killed]` : `[exit code ${r.exitCode} in ${(r.durationMs / 1000).toFixed(1)}s]`
    ctx.log({ category: TEST_RE.test(command) ? 'test' : 'command', title: `$ ${command}`, detail: status, status: r.exitCode === 0 ? 'ok' : 'error' })
    return { content: `$ ${command}\n${r.output}${r.output.endsWith('\n') || !r.output ? '' : '\n'}${status}`, isError: r.exitCode !== 0, ui: { kind: 'command', command, cwd: rel, exitCode: r.exitCode, durationMs: r.durationMs, truncated: r.truncated, processId: id, timedOut: r.timedOut, cancelled: r.cancelled } }
  }
}

const process_output: ToolSpec = {
  name: 'process_output', kind: 'read',
  description: 'Read recent output of a background process started with run_command(background=true). Without an id, lists processes.',
  schema: { type: 'object', properties: { id: { type: 'string' }, tail_lines: { type: 'integer' } } },
  async run(ctx, input) {
    if (!input.id) { const l = listProcesses(ctx.workspace.id).slice(0, 15); return { content: l.length ? l.map(p => `${p.id}  ${p.running ? 'running' : 'exited ' + p.exitCode}  ${p.command}`).join('\n') : 'No processes.' } }
    const info = processInfo(String(input.id)); if (!info || info.workspaceId !== ctx.workspace.id) return err('Unknown process id.')
    const lines = processOutput(info.id).split('\n'); const n = Math.min(Number(input.tail_lines) || 80, 400)
    return { content: `${info.running ? '[running]' : `[exited ${info.exitCode}]`} ${info.command}\n${lines.slice(-n).join('\n')}` }
  }
}
const process_stop: ToolSpec = {
  name: 'process_stop', kind: 'exec',
  description: 'Stop a background process started earlier.',
  schema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] },
  async run(ctx, input) {
    const info = processInfo(str(input.id, 'id')); if (!info || info.workspaceId !== ctx.workspace.id) return err('Unknown process id.')
    stopProcess(info.id); return { content: `Stopping ${info.command}` }
  }
}
export const shellTools: ToolSpec[] = [run_command, process_output, process_stop]
export const _unused = path
