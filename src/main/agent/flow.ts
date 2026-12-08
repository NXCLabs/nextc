import fs from 'node:fs'
import path from 'node:path'
import { uid, readJson, writeJson } from '../store/json'
import { wsDir } from '../store/paths'
import { emit, emitAgent } from '../bus'
import { flushSession, sessionMeta } from '../store/sessions'
import { getPublicSettings } from '../store/settings'
import { classifyCommand, hasShellMeta } from '../security/commands'
import { allowForSession, isAlwaysAllowed, isSessionAllowed, requestApproval, denyAllForSession } from '../security/approvals'
import { spawnCommand } from '../tools/processes'
import { allApiKeys } from '../store/settings'
import { err, type ToolSpec } from '../tools/registry'
import { runAgent } from './engine'
import { registerRun, unregisterRun } from './registry'
import { logEvent } from '../store/events'
import type { ChatMessage, Flow, FlowTask, ModelSelection, Session, Workspace } from '../../shared/types'

interface Runtime { flow: Flow; ws: Workspace; session: Session; model: ModelSelection; abort: AbortController; paused: boolean; resume?: () => void; planApproval?: (ok: boolean) => void; running: boolean }
const runtimes = new Map<string, Runtime>()
const file = (ws: string, id: string) => path.join(wsDir(ws, 'flows'), id + '.json')

function save(rt: Runtime, text?: string) {
  rt.flow.updatedAt = Date.now()
  if (text) { rt.flow.log.push({ t: Date.now(), text }); rt.flow.log = rt.flow.log.slice(-200) }
  writeJson(file(rt.flow.workspaceId, rt.flow.id), rt.flow)
  emit('flow:update', structuredClone(rt.flow))
}
function note(rt: Runtime, text: string) {
  const m: ChatMessage = { id: uid('m_'), role: 'assistant', parts: [{ type: 'text', text }], createdAt: Date.now(), kind: 'flow-note' }
  rt.session.messages.push(m); emitAgent({ type: 'message', sessionId: rt.session.id, message: m }); flushSession(rt.session)
}
function userTask(rt: Runtime, label: string, text: string) {
  const m: ChatMessage = { id: uid('m_'), role: 'user', parts: [{ type: 'text', text }], createdAt: Date.now(), kind: 'flow-task', label }
  rt.session.messages.push(m); emitAgent({ type: 'message', sessionId: rt.session.id, message: m }); flushSession(rt.session)
}

/** Order tasks so every task comes after its dependencies; returns null when there is a cycle. */
export function topoSort(tasks: FlowTask[]): FlowTask[] | null {
  const out: FlowTask[] = [], done = new Set<string>(), left = [...tasks]
  while (left.length) {
    const i = left.findIndex(t => t.dependsOn.every(d => done.has(d)))
    if (i < 0) return null
    const [t] = left.splice(i, 1); out.push(t); done.add(t.id)
  }
  return out
}

function defineTasksTool(sink: { tasks?: FlowTask[] }): ToolSpec {
  return {
    name: 'define_flow_tasks', kind: 'meta',
    description: 'Submit the task breakdown for the goal. 2-12 small, verifiable tasks. Ends planning.',
    schema: { type: 'object', properties: { tasks: { type: 'array', items: { type: 'object', properties: { id: { type: 'string', description: 'Short unique id like t1' }, title: { type: 'string' }, description: { type: 'string', description: 'What to do, which files, acceptance criteria' }, depends_on: { type: 'array', items: { type: 'string' } }, verify: { type: 'string', description: 'Optional shell command that proves the task works (build, tests, type check)' }, checkpoint: { type: 'boolean', description: 'Ask the human to approve before starting this task (risky or irreversible steps)' } }, required: ['id', 'title', 'description'] } } }, required: ['tasks'] },
    async run(_ctx, input) {
      if (!Array.isArray(input.tasks) || input.tasks.length < 1) return err('Provide at least one task.')
      if (input.tasks.length > 15) return err('Too many tasks; merge them into at most 12.')
      const tasks: FlowTask[] = input.tasks.map((t: any) => ({ id: String(t.id), title: String(t.title || '').slice(0, 140), description: String(t.description || '').slice(0, 2000), dependsOn: Array.isArray(t.depends_on) ? t.depends_on.map(String) : [], verify: t.verify ? String(t.verify).slice(0, 300) : undefined, checkpoint: !!t.checkpoint, status: 'pending', attempts: 0 }))
      const ids = new Set(tasks.map(t => t.id))
      if (ids.size !== tasks.length) return err('Task ids must be unique.')
      for (const t of tasks) for (const d of t.dependsOn) if (!ids.has(d)) return err(`Task ${t.id} depends on unknown task "${d}".`)
      for (const t of tasks) if (t.verify && classifyCommand(t.verify).risk === 'blocked') return err(`Verification command for ${t.id} is not allowed.`)
      const sorted = topoSort(tasks); if (!sorted) return err('The dependencies contain a cycle. Fix the depends_on lists.')
      sink.tasks = sorted
      return { content: `Task plan accepted (${sorted.length} tasks).`, terminal: true }
    }
  }
}

export async function startFlow(ws: Workspace, session: Session, goal: string, model: ModelSelection): Promise<Flow> {
  const flow: Flow = { id: uid('f_'), workspaceId: ws.id, sessionId: session.id, goal, status: 'planning', tasks: [], log: [], createdAt: Date.now(), updatedAt: Date.now() }
  session.flowId = flow.id
  const rt: Runtime = { flow, ws, session, model, abort: new AbortController(), paused: false, running: true }
  runtimes.set(flow.id, rt); save(rt, 'Planning the goal…')
  const sink: { tasks?: FlowTask[] } = {}
  registerRun({ sessionId: session.id, workspaceId: ws.id, role: 'architect', title: 'Flow planning: ' + goal.slice(0, 60), startedAt: Date.now(), abort: rt.abort })
  const extra = `# Flow planning\nThe user wants this goal achieved autonomously: "${goal}".\nInvestigate the project, then call define_flow_tasks with a dependency-aware breakdown: small tasks, each with clear acceptance criteria. Add a verify command (build, type check or tests) wherever one exists in this project. Mark tasks that are risky or irreversible with checkpoint=true. Do not modify files while planning.`
  const r = await runAgent({ workspace: ws, session, mode: 'plan', role: 'architect', model, label: 'Flow planning: ' + goal, signal: rt.abort.signal, extraTools: [defineTasksTool(sink)], excludeTools: ['submit_plan'], extraSystem: extra, maxSteps: 25 }).finally(() => unregisterRun(session.id))
  if (r.status === 'cancelled') { flow.status = 'cancelled'; save(rt, 'Cancelled during planning.'); runtimes.delete(flow.id); return flow }
  if (!sink.tasks) { flow.status = 'failed'; flow.error = r.error || 'The model did not produce a task plan.'; save(rt, flow.error); note(rt, `Flow could not plan this goal: ${flow.error}`); runtimes.delete(flow.id); return flow }
  flow.tasks = sink.tasks
  const mode = getPublicSettings().flow.approval
  if (mode === 'none') { flow.status = 'running'; save(rt, `Plan ready: ${flow.tasks.length} tasks. Starting (no approval required).`); void execute(rt); return flow }
  flow.status = 'awaiting-approval'; save(rt, `Plan ready: ${flow.tasks.length} tasks. Waiting for your approval.`)
  return flow
}

async function gate(rt: Runtime) { while (rt.paused && !rt.abort.signal.aborted) await new Promise<void>(res => { rt.resume = res }) }

async function verify(rt: Runtime, task: FlowTask): Promise<{ ok: boolean; output: string } | 'skipped'> {
  const cmd = task.verify; if (!cmd) return 'skipped'
  const cls = classifyCommand(cmd); const settings = getPublicSettings()
  if (cls.risk === 'blocked') return { ok: false, output: `Verification command is blocked: ${cls.reason}` }
  const meta = hasShellMeta(cmd)
  const allowed = (cls.risk === 'safe' && settings.permissions.autoApproveReadOnlyCommands) || (cls.risk === 'normal' && !meta && (isAlwaysAllowed(rt.ws.id, cls.key) || isSessionAllowed(rt.session.id, 'cmd:' + cls.key)))
  if (!allowed) {
    const r = await requestApproval({ sessionId: rt.session.id, role: 'developer', kind: 'command', title: `Flow verification for “${task.title}”`, detail: cmd, risk: cls.risk, reason: 'Independent check that the task really works' }, rt.abort.signal)
    if (r.decision === 'deny') return { ok: false, output: 'Verification was declined by the user.' }
    if (cls.risk === 'normal' && !meta && r.decision === 'allow-session') allowForSession(rt.session.id, 'cmd:' + cls.key)
  }
  const { done } = spawnCommand({ workspaceId: rt.ws.id, command: cmd, cwd: rt.ws.path, origin: 'verify', sessionId: rt.session.id, timeoutMs: 300000, passSecretEnv: getPublicSettings().permissions.passSecretEnv, redactKeys: allApiKeys(), signal: rt.abort.signal })
  const res = await done
  logEvent(rt.ws.id, rt.session.id, { runId: 'flow', category: 'test', title: `Flow verify: ${cmd}`, detail: `exit ${res.exitCode}`, status: res.exitCode === 0 ? 'ok' : 'error' })
  return { ok: res.exitCode === 0, output: res.output.slice(-6000) }
}

async function execute(rt: Runtime) {
  const { flow } = rt; const settings = getPublicSettings()
  rt.running = true
  try {
    for (;;) {
      if (rt.abort.signal.aborted) { flow.status = 'cancelled'; break }
      if (rt.paused) { flow.status = 'paused'; save(rt, 'Paused.'); await gate(rt); if (rt.abort.signal.aborted) { flow.status = 'cancelled'; break }; flow.status = 'running'; save(rt, 'Resumed.') }
      const next = flow.tasks.find(t => t.status === 'pending' && t.dependsOn.every(d => ['done', 'skipped'].includes(flow.tasks.find(x => x.id === d)?.status || '')))
      if (!next) { const failed = flow.tasks.some(t => t.status === 'failed'); flow.status = failed ? 'failed' : flow.tasks.every(t => ['done', 'skipped'].includes(t.status)) ? 'done' : 'failed'; if (flow.status === 'failed' && !failed) flow.error = 'Remaining tasks are blocked.'; break }
      const idx = flow.tasks.indexOf(next) + 1
      if (settings.flow.approval === 'each-task' || next.checkpoint) {
        const r = await requestApproval({ sessionId: rt.session.id, role: 'developer', kind: 'flow-checkpoint', title: `Approve task ${idx}/${flow.tasks.length}`, detail: `${next.title}\n\n${next.description}`, reason: next.checkpoint ? 'The planner marked this step as needing human approval' : undefined }, rt.abort.signal)
        if (r.decision === 'deny') { if (rt.abort.signal.aborted) { flow.status = 'cancelled'; break } rt.paused = true; save(rt, `Paused at “${next.title}”: approval declined.`); continue }
      }
      next.status = 'running'; next.attempts++; next.startedAt = Date.now(); flow.currentTaskId = next.id; save(rt, `Task ${idx}/${flow.tasks.length}: ${next.title}`)
      const done = flow.tasks.filter(t => t.status === 'done' && t.summary).map(t => `- ${t.title}: ${t.summary}`).join('\n')
      let instruction = `Task ${idx} of ${flow.tasks.length}: ${next.title}\n\n${next.description}${next.verify ? `\n\nAcceptance check (will be run independently afterwards): ${next.verify}` : ''}${done ? `\n\nAlready completed tasks:\n${done}` : ''}`
      let ok = false
      for (let attempt = 0; attempt <= settings.flow.maxFixAttempts && !ok; attempt++) {
        userTask(rt, `Task ${idx}/${flow.tasks.length}${attempt ? ` · fix ${attempt}` : ''}`, instruction)
        registerRun({ sessionId: rt.session.id, workspaceId: rt.ws.id, role: 'developer', title: `Flow: ${next.title}`, startedAt: Date.now(), abort: rt.abort })
        const r = await runAgent({ workspace: rt.ws, session: rt.session, mode: 'flow', role: 'developer', model: rt.model, label: `Flow task: ${next.title}`, signal: rt.abort.signal, pauseGate: () => gate(rt), extraSystem: `# Flow\nOverall goal: ${flow.goal}\nPlan:\n${flow.tasks.map((t, i) => `${i + 1}. [${t.status}] ${t.title}`).join('\n')}\nYou are executing task ${idx} only.` }).finally(() => unregisterRun(rt.session.id))
        if (r.status === 'cancelled') { flow.status = 'cancelled'; next.status = 'pending'; break }
        if (r.status === 'error' || r.status === 'step-limit') { next.status = 'failed'; flow.error = r.error || 'The agent hit its step limit on this task.'; save(rt, `Task failed: ${flow.error}`); break }
        next.summary = r.lastText.slice(0, 500)
        next.status = 'verifying'; save(rt, `Verifying “${next.title}”…`)
        const v = await verify(rt, next)
        if (v === 'skipped') { ok = true; save(rt, `“${next.title}” finished (no independent check defined).`) }
        else if (v.ok) { ok = true; save(rt, `“${next.title}” verified.`) }
        else { save(rt, `Verification failed (attempt ${attempt + 1}).`); instruction = `The independent verification of this task failed.\nCommand: ${next.verify}\nOutput (tail):\n${v.output}\n\nFix the underlying problem so the command passes. Do not weaken or skip the check.`; next.status = 'running'; next.attempts++ }
      }
      if (flow.status === 'cancelled') break
      next.endedAt = Date.now()
      if (ok) { next.status = 'done'; save(rt) }
      else { if (next.status !== 'failed') next.status = 'failed'; flow.status = 'paused'; rt.paused = true; flow.error = flow.error || `“${next.title}” did not pass verification after ${settings.flow.maxFixAttempts + 1} attempts.`; save(rt, `${flow.error} Waiting for you: resume to retry it, or cancel.`); note(rt, `Flow paused: ${flow.error}`) }
    }
  } catch (e: any) { flow.status = 'failed'; flow.error = String(e?.message || e) }
  finally {
    rt.running = false; flow.currentTaskId = undefined
    const doneN = flow.tasks.filter(t => t.status === 'done').length
    save(rt, flow.status === 'done' ? 'Goal complete.' : `Flow ${flow.status}.`)
    if (['done', 'failed', 'cancelled'].includes(flow.status)) { note(rt, flow.status === 'done' ? `Flow complete: ${doneN}/${flow.tasks.length} tasks done and verified where a check was defined.` : `Flow ${flow.status}: ${doneN}/${flow.tasks.length} tasks done.${flow.error ? ' ' + flow.error : ''}`); runtimes.delete(flow.id) }
    emitAgent({ type: 'session', meta: sessionMeta(rt.session) })
  }
}

export function flowControl(flowId: string, action: 'pause' | 'resume' | 'cancel' | 'approve' | 'reject', loader?: (id: string) => Runtime | null) {
  const rt = runtimes.get(flowId) || loader?.(flowId); if (!rt) throw new Error('This flow is no longer active.')
  const { flow } = rt
  if (action === 'approve') { if (flow.status !== 'awaiting-approval') return; flow.status = 'running'; save(rt, 'Plan approved.'); void execute(rt) }
  else if (action === 'reject') { flow.status = 'cancelled'; save(rt, 'Plan rejected.'); runtimes.delete(flowId) }
  else if (action === 'pause') { rt.paused = true; if (flow.status === 'running') save(rt, 'Pause requested; stops at the next step.') }
  else if (action === 'resume') {
    if (flow.status === 'interrupted' || (flow.status === 'paused' && !rt.running)) { rt.paused = false; rt.abort = new AbortController(); for (const t of flow.tasks) if (['failed', 'running', 'verifying'].includes(t.status)) { t.status = 'pending'; t.attempts = 0 }; flow.status = 'running'; flow.error = undefined; save(rt, 'Resumed.'); void execute(rt) }
    else { rt.paused = false; for (const t of flow.tasks) if (t.status === 'failed') { t.status = 'pending'; t.attempts = 0 }; flow.error = undefined; rt.resume?.(); rt.resume = undefined }
  } else if (action === 'cancel') { rt.abort.abort(); rt.paused = false; rt.resume?.(); denyAllForSession(rt.session.id); if (!rt.running) { flow.status = 'cancelled'; save(rt, 'Cancelled.'); runtimes.delete(flowId) } }
}
export function cancelFlowForSession(sessionId: string) { for (const rt of runtimes.values()) if (rt.session.id === sessionId) flowControl(rt.flow.id, 'cancel') }

export function listFlows(workspaceId: string): Flow[] {
  const dir = wsDir(workspaceId, 'flows')
  const out: Flow[] = []
  for (const f of fs.readdirSync(dir)) {
    const fl = readJson<Flow | null>(path.join(dir, f), null); if (!fl) continue
    const rt = runtimes.get(fl.id)
    if (rt) out.push(rt.flow)
    else { if (['running', 'planning', 'paused', 'verifying'].includes(fl.status)) { fl.status = 'interrupted'; writeJson(path.join(dir, f), fl) } out.push(fl) }
  }
  return out.sort((a, b) => b.createdAt - a.createdAt)
}
/** Rebuild a runtime for an interrupted flow so it can be resumed after an app restart. */
export function adoptFlow(ws: Workspace, session: Session, model: ModelSelection, flow: Flow) { runtimes.set(flow.id, { flow, ws, session, model, abort: new AbortController(), paused: false, running: false }) }
export const hasRuntime = (id: string) => runtimes.has(id)
