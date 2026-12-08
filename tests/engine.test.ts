import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execSync } from 'node:child_process'
import { setDataDir } from '../src/main/store/paths'
import { setSink } from '../src/main/bus'
import { addWorkspace, setTrust } from '../src/main/store/workspaces'
import { createSession } from '../src/main/store/sessions'
import { updateSettings, getPublicSettings } from '../src/main/store/settings'
import { runAgent } from '../src/main/agent/engine'
import { resolveApproval } from '../src/main/security/approvals'
import { getChanges, rejectOrNoop } from './helpers'
import { startMock } from './mock'
import { redact } from '../src/main/security/redact'
import { classifyCommand } from '../src/main/security/commands'
import { resolveInWorkspace } from '../src/main/security/guard'
import type { AgentEvent, ApprovalRequest } from '../src/shared/types'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nextc-test-'))
setDataDir(path.join(tmp, 'data'))
const wsPath = path.join(tmp, 'proj'); fs.mkdirSync(path.join(wsPath, 'src'), { recursive: true })
fs.writeFileSync(path.join(wsPath, 'src/a.ts'), 'export const n = 1\r\nexport const m = 3\r\n')
fs.writeFileSync(path.join(wsPath, '.env'), 'API_TOKEN=supersecretvalue123456\nDB_URL=postgres://x\n')
fs.writeFileSync(path.join(wsPath, '.gitignore'), 'ignored.txt\n')
fs.writeFileSync(path.join(wsPath, 'package.json'), JSON.stringify({ name: 'demo', scripts: { test: 'echo ok' } }))
execSync('git init -q && git add -A && git -c user.email=t@t -c user.name=t commit -qm init', { cwd: wsPath })
const ws = setTrust(addWorkspace(wsPath).id, true)

const events: AgentEvent[] = []
let decide: (r: ApprovalRequest) => 'allow-once' | 'deny' | 'hold' = () => 'allow-once'
const approvals: ApprovalRequest[] = []
setSink((ch, p) => {
  if (ch !== 'agent:event') return
  const e = p as AgentEvent; events.push(e)
  if (e.type === 'approval-request') { approvals.push(e.request); const d = decide(e.request); if (d !== 'hold') setTimeout(() => resolveApproval({ id: e.request.id, decision: d, text: d === 'deny' ? 'not now' : undefined }), 5) }
})

let pass = 0
const ok = (name: string) => { pass++; console.log('  ✓', name) }

async function main() {
  const mock = await startMock()
  updateSettings({ providers: { ...getPublicSettings().providers, 'openai-compatible': { baseUrl: mock.url + '/custom/v1' } }, selection: { provider: 'openai-compatible', model: 'mock-model' } })
  const model = { provider: 'openai-compatible' as const, model: 'mock-model' }
  const mkRun = (session = createSession(ws.id, 'agent'), mode: 'agent' | 'ask' | 'plan' = 'agent', signal = new AbortController().signal) =>
    ({ session, p: runAgent({ workspace: ws, session, mode, role: 'default', model, label: 'test', signal }) })

  console.log('Agent loop (OpenAI-compatible stream, tools, approvals, checkpoints)')
  mock.script.push(
    { text: 'Let me look around.', tools: [{ name: 'list_dir', args: { path: '.' } }, { name: 'read_file', args: { path: 'src/a.ts' } }] },
    { text: 'Now editing.', tools: [{ name: 'edit_file', args: { path: 'src/a.ts', old_string: 'n = 1', new_string: 'n = 2', reason: 'bump n' } }, { name: 'write_file', args: { path: 'src/new.ts', content: 'export const x = 1\n', reason: 'new module' } }] },
    { tools: [{ name: 'run_command', args: { command: 'node -e "console.log(40+2)"', reason: 'prove node works' } }] },
    { text: 'All done.' }
  )
  const r1 = mkRun(); const res1 = await r1.p
  assert.equal(res1.status, 'done'); assert.equal(res1.lastText, 'All done.')
  const a = fs.readFileSync(path.join(wsPath, 'src/a.ts'), 'utf8')
  assert.equal(a, 'export const n = 2\r\nexport const m = 3\r\n', 'CRLF preserved and edit applied'); ok('edit_file applies the change and preserves CRLF line endings')
  assert.equal(fs.readFileSync(path.join(wsPath, 'src/new.ts'), 'utf8'), 'export const x = 1\n'); ok('write_file creates files')
  const results = r1.session.messages.flatMap(m => m.parts).filter(p => p.type === 'tool_result') as any[]
  assert.ok(results.find(x => x.name === 'run_command' && x.content.includes('42') && x.content.includes('exit code 0'))); ok('run_command executed a real process and captured output')
  const uses = r1.session.messages.flatMap(m => m.parts).filter(p => p.type === 'tool_use')
  assert.equal(uses.length, results.length); ok('every tool_use has a matching tool_result')
  assert.deepEqual(approvals.map(x => x.kind), ['edit', 'edit', 'command']); ok('edits and the command each required approval')
  assert.ok(mock.requests[0].body.tools.some((t: any) => t.function.name === 'write_file')); assert.match(mock.requests[0].body.messages[0].content, /You are NextC/); ok('system prompt and tool definitions are sent to the provider')
  const ch = getChanges(ws.id, wsPath)
  assert.deepEqual(ch.map(c => c.path), ['src/a.ts', 'src/new.ts']); assert.equal(ch[0].additions, 1); assert.deepEqual(ch[0].reasons, ['bump n']); ok('ChangeLens data: net changes with the agent-supplied reasons')
  rejectOrNoop(ws.id, wsPath, 'src/new.ts'); assert.ok(!fs.existsSync(path.join(wsPath, 'src/new.ts'))); rejectOrNoop(ws.id, wsPath, 'src/a.ts')
  assert.equal(fs.readFileSync(path.join(wsPath, 'src/a.ts'), 'utf8'), 'export const n = 1\r\nexport const m = 3\r\n'); ok('rejecting a change restores the original file byte-for-byte')

  console.log('Tool-call id collisions')
  mock.script.push({ tools: [{ name: 'list_dir', args: {} }] }, { tools: [{ name: 'glob', args: { pattern: '*.json' } }] }, { text: 'ok' })
  const rId = mkRun(); await rId.p
  const ids = rId.session.messages.flatMap(m => m.parts).filter(p => p.type === 'tool_use').map((p: any) => p.id)
  assert.equal(new Set(ids).size, ids.length); ok('servers that reuse tool-call ids (call_0 every turn) still get unique, correctly paired ids')

  console.log('Security')
  approvals.length = 0
  mock.script.push(
    { tools: [
      { name: 'read_file', args: { path: '../outside.txt' } },
      { name: 'read_file', args: { path: '.env' } },
      { name: 'write_file', args: { path: '.git/config', content: 'x' } },
      { name: 'run_command', args: { command: 'rm -rf /' } },
      { name: 'edit_file', args: { path: 'src/a.ts', old_string: 'm = 3', new_string: 'm = 4' } },
      { name: 'grep', args: { pattern: 'supersecret' } },
      { name: 'bogus_tool', args: {} }
    ] },
    { text: 'ok' }
  )
  const r2 = mkRun(); await r2.p
  const out = (r2.session.messages.find(m => m.kind === 'tool-results')!.parts as any[]).map(p => p.content as string)
  assert.match(out[0], /outside the workspace/); ok('paths outside the workspace are refused')
  assert.match(out[1], /protected/); assert.match(out[1], /API_TOKEN, DB_URL/); assert.ok(!out[1].includes('supersecret')); ok('.env is protected: only variable names are exposed')
  assert.match(out[2], /\.git is not allowed|inside \.git/); ok('writes into .git are refused')
  assert.match(out[3], /blocked/); ok('catastrophic commands are blocked outright')
  assert.match(out[4], /Read src\/a.ts/); ok('editing a file that was never read is refused')
  assert.ok(!out[5].includes('supersecret')); ok('grep never searches protected files')
  assert.match(out[6], /Unknown or unavailable tool/); ok('unknown tools return a recoverable error')
  assert.equal(approvals.length, 0); ok('refused actions never reach the approval prompt')

  console.log('Approvals and denial')
  decide = () => 'deny'; approvals.length = 0
  mock.script.push({ tools: [{ name: 'run_command', args: { command: 'node -e "require(\'fs\').writeFileSync(\'denied.txt\',\'x\')"' } }] }, { text: 'understood' })
  const r3 = mkRun(); await r3.p
  assert.ok(!fs.existsSync(path.join(wsPath, 'denied.txt'))); assert.match((r3.session.messages.find(m => m.kind === 'tool-results')!.parts[0] as any).content, /declined.*not now/s); ok('a denied command does not run and the model is told why')
  decide = () => 'allow-once'

  console.log('Read-only modes')
  mock.script.push({ tools: [{ name: 'write_file', args: { path: 'x.txt', content: 'x' } }, { name: 'run_command', args: { command: 'npm install left-pad' } }, { name: 'run_command', args: { command: 'git status' } }] }, { text: 'ok' })
  const r4 = mkRun(undefined, 'ask'); await r4.p
  const o4 = (r4.session.messages.find(m => m.kind === 'tool-results')!.parts as any[]).map(p => p.content as string)
  assert.match(o4[0], /Unknown or unavailable tool/); assert.match(o4[1], /only read-only commands/); assert.match(o4[2], /nothing to commit|working tree clean|On branch|HEAD|untracked/i); ok('Ask mode: no write tools, only read-only commands')

  console.log('Cancellation')
  mock.script.push({ tools: [{ name: 'run_command', args: { command: 'node -e "setTimeout(()=>{},30000)"' } }] })
  const ac = new AbortController(); const r5 = mkRun(undefined, 'agent', ac.signal)
  setTimeout(() => ac.abort(), 700)
  const t0 = Date.now(); const res5 = await r5.p
  assert.equal(res5.status, 'cancelled'); assert.ok(Date.now() - t0 < 6000); ok('cancel kills the running process and ends the run quickly')
  const u5 = r5.session.messages.flatMap(m => m.parts); assert.equal(u5.filter(p => p.type === 'tool_use').length, u5.filter(p => p.type === 'tool_result').length); ok('history stays valid after cancellation')

  console.log('Multi-agent file leases')
  decide = () => 'hold'; approvals.length = 0
  mock.script.push({ tools: [{ name: 'write_file', args: { path: 'shared.txt', content: 'A' } }] }, { tools: [{ name: 'write_file', args: { path: 'shared.txt', content: 'B' } }] }, { text: 'b done' }, { text: 'a done' })
  const sa = createSession(ws.id, 'agent'), sb = createSession(ws.id, 'agent')
  const pa = runAgent({ workspace: ws, session: sa, mode: 'agent', role: 'developer', model, label: 'A', signal: new AbortController().signal })
  await new Promise(r => setTimeout(r, 400)) // A is now waiting for approval, holding the lease
  const pb = runAgent({ workspace: ws, session: sb, mode: 'agent', role: 'tester', model, label: 'B', signal: new AbortController().signal })
  await pb
  const bres = (sb.messages.find(m => m.kind === 'tool-results')!.parts[0] as any).content as string
  assert.match(bres, /Tester agent may only modify test files/); ok('Tester role is limited to test files')
  const ap = approvals[0]; resolveApproval({ id: ap.id, decision: 'allow-once' }); decide = () => 'allow-once'; await pa
  assert.equal(fs.readFileSync(path.join(wsPath, 'shared.txt'), 'utf8'), 'A'); ok('agent A completed its write after approval')
  mock.script.push({ tools: [{ name: 'write_file', args: { path: 'shared2.txt', content: '1' } }] }, { tools: [{ name: 'write_file', args: { path: 'shared2.txt', content: '2' } }] }, { text: 'y' }, { text: 'x' })
  decide = () => 'hold'; approvals.length = 0
  const s1 = createSession(ws.id, 'agent'), s2 = createSession(ws.id, 'agent')
  const p1 = runAgent({ workspace: ws, session: s1, mode: 'agent', role: 'developer', model, label: '1', signal: new AbortController().signal })
  await new Promise(r => setTimeout(r, 400))
  const p2 = runAgent({ workspace: ws, session: s2, mode: 'agent', role: 'debugger', model, label: '2', signal: new AbortController().signal })
  await new Promise(r => setTimeout(r, 600))
  const c2 = (s2.messages.find(m => m.kind === 'tool-results')?.parts[0] as any)?.content as string
  assert.match(c2 || '', /currently being modified by the developer agent/); ok('a second agent is blocked from a file another agent is modifying')
  resolveApproval({ id: approvals[0].id, decision: 'allow-once' }); await Promise.all([p1, p2])

  console.log('Stale-write protection')
  decide = () => 'allow-once'
  mock.script.push({ tools: [{ name: 'read_file', args: { path: 'src/a.ts' } }] }, { tools: [{ name: 'edit_file', args: { path: 'src/a.ts', old_string: 'n = 1', new_string: 'n = 9' } }] }, { text: 'z' })
  const sc = createSession(ws.id, 'agent'); sc.messages.push({ id: 'u0', role: 'user', parts: [{ type: 'text', text: 'go' }], createdAt: Date.now() })
  const origSink = events.length
  const pc = runAgent({ workspace: ws, session: sc, mode: 'agent', role: 'default', model, label: 'stale', signal: new AbortController().signal, pauseGate: async () => { if (sc.messages.length === 3) fs.appendFileSync(path.join(wsPath, 'src/a.ts'), '// user edit\r\n') } })
  await pc
  assert.match((sc.messages.filter(m => m.kind === 'tool-results')[1].parts[0] as any).content, /changed on disk since you read it/); ok('editing a file that changed since it was read is refused'); void origSink

  console.log('Units')
  assert.equal(redact('key sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123 and password = "hunter2hunter2"'), 'key [REDACTED:anthropic-key] and password = "[REDACTED]"'); ok('secret redaction')
  assert.equal(redact('const token = props.token'), 'const token = props.token'); ok('redaction leaves ordinary code alone')
  assert.equal(classifyCommand('git status').risk, 'safe'); assert.equal(classifyCommand('git status && rm x').risk, 'normal'); assert.equal(classifyCommand('git push --force').risk, 'dangerous'); assert.equal(classifyCommand('npm test').risk, 'normal'); ok('command classification')
  assert.throws(() => resolveInWorkspace(wsPath, '../../etc/passwd')); ok('path traversal rejected')
  const link = path.join(wsPath, 'escape'); try { fs.symlinkSync(os.tmpdir(), link); assert.throws(() => resolveInWorkspace(wsPath, 'escape/x')); ok('symlink escape rejected') } catch (e: any) { if (e.code !== 'EPERM') throw e }
  mock.close()
  console.log(`\n${pass} checks passed`)
}
main().then(() => process.exit(0), e => { console.error('\nFAILED:', e); process.exit(1) })
