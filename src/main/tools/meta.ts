import { appendNote, readMemoryText, refreshMemory } from '../project/memory'
import { addBoardNote, boardNotes } from '../agent/board'
import { err, str, type ToolSpec } from './registry'
import type { TaskItem } from '../../shared/types'

const update_tasks: ToolSpec = {
  name: 'update_tasks', kind: 'meta',
  description: 'Maintain a visible checklist for multi-step work. Send the complete list each time; statuses: pending, in_progress, done, blocked. Keep exactly one item in_progress.',
  schema: { type: 'object', properties: { tasks: { type: 'array', items: { type: 'object', properties: { id: { type: 'string' }, title: { type: 'string' }, status: { type: 'string', enum: ['pending', 'in_progress', 'done', 'blocked'] } }, required: ['title', 'status'] } } }, required: ['tasks'] },
  async run(ctx, input) {
    if (!Array.isArray(input.tasks)) return err('"tasks" must be an array.')
    const tasks: TaskItem[] = input.tasks.slice(0, 40).map((t: any, i: number) => ({ id: String(t.id || i + 1), title: String(t.title || '').slice(0, 160), status: ['pending', 'in_progress', 'done', 'blocked'].includes(t.status) ? t.status : 'pending' }))
    ctx.setTasks(tasks)
    return { content: `Task list updated (${tasks.filter(t => t.status === 'done').length}/${tasks.length} done).` }
  }
}
const memory_read: ToolSpec = {
  name: 'memory_read', kind: 'read',
  description: 'Read the project memory (.nextc/memory.md): architecture, conventions, earlier decisions, known issues.',
  schema: { type: 'object', properties: {} },
  async run(ctx) { return { content: readMemoryText(ctx.root) || 'No project memory yet.' } }
}
const memory_append: ToolSpec = {
  name: 'memory_append', kind: 'write',
  description: 'Add one durable note to project memory (a decision, convention, gotcha or known issue that future sessions need). Do not store secrets or transient task state.',
  schema: { type: 'object', properties: { note: { type: 'string', description: 'One or two sentences' } }, required: ['note'] },
  async run(ctx, input) {
    if (ctx.role === 'reviewer') return err('The reviewer agent cannot change project memory.')
    const note = str(input.note, 'note').trim(); if (!note) return err('Empty note.')
    if (!readMemoryText(ctx.root)) refreshMemory(ctx.root)
    appendNote(ctx.root, note)
    ctx.log({ category: 'decision', title: 'Saved to project memory', detail: note })
    return { content: 'Saved to project memory.' }
  }
}
const post_note: ToolSpec = {
  name: 'post_note', kind: 'meta',
  description: 'Post a short note to the shared team board so other agents working on this project can see it (what you are changing, a blocker, a finding). Also returns recent notes.',
  schema: { type: 'object', properties: { note: { type: 'string' } } },
  async run(ctx, input) {
    if (input.note) { addBoardNote(ctx.workspace.id, ctx.role, String(input.note)); ctx.log({ category: 'decision', title: 'Posted team note', detail: String(input.note) }) }
    const n = boardNotes(ctx.workspace.id).slice(-12)
    return { content: n.length ? n.map(x => `[${new Date(x.t).toLocaleTimeString()}] ${x.role}: ${x.text}`).join('\n') : 'The board is empty.' }
  }
}
const ask_user: ToolSpec = {
  name: 'ask_user', kind: 'meta',
  description: 'Ask the user a clarifying question and wait for the answer. Use only when you cannot reasonably proceed without it. Optionally offer short answer options.',
  schema: { type: 'object', properties: { question: { type: 'string' }, options: { type: 'array', items: { type: 'string' } } }, required: ['question'] },
  async run(ctx, input) {
    const r = await ctx.ask({ kind: 'question', title: 'Question from NextC', detail: str(input.question, 'question'), options: Array.isArray(input.options) ? input.options.slice(0, 5).map(String) : undefined })
    if (r.decision === 'deny') return err('The user did not answer.')
    ctx.log({ category: 'decision', title: 'Asked the user', detail: `${input.question} → ${r.text}` })
    return { content: `The user answered: ${r.text || '(no text)'}` }
  }
}
const submit_plan: ToolSpec = {
  name: 'submit_plan', kind: 'meta',
  description: 'Present the final implementation plan to the user as Markdown (goal, approach, files to change, steps, risks, how to verify). Ends your turn; the user can then approve it for execution.',
  schema: { type: 'object', properties: { plan: { type: 'string', description: 'Markdown' } }, required: ['plan'] },
  async run(ctx, input) {
    const plan = str(input.plan, 'plan'); ctx.onPlan(plan)
    ctx.log({ category: 'decision', title: 'Submitted implementation plan', detail: plan.slice(0, 400) })
    return { content: 'Plan submitted to the user for review.', terminal: true, ui: { kind: 'plan', markdown: plan } }
  }
}
export const metaTools: ToolSpec[] = [update_tasks, memory_read, memory_append, post_note, ask_user, submit_plan]
