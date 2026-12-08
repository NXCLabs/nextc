import fs from 'node:fs'
import path from 'node:path'
import { resolveInWorkspace, toRel, protectionOf, envNamesOf, GuardError } from '../security/guard'
import { redact } from '../security/redact'
import { acquireLease, hashFile, hashText, lastReadHash, noteRead } from '../agent/locks'
import { countDiff, makePatch, recordAfter, recordBefore } from '../agent/checkpoints'
import { isBinaryBuffer, loadIgnore, walkFiles, globToRegex } from '../project/files'
import { emitAgent } from '../bus'
import { err, str, type ToolContext, type ToolOutput, type ToolSpec } from './registry'

const TEST_PATH = /(^|\/)(tests?|__tests__|specs?|e2e|cypress)(\/|$)|\.(test|spec)\.[a-z]+$|(^|\/)test_[^/]+\.py$|_test\.(go|py|rs)$/i
const MAX_READ = 2_000_000, MAX_WRITE = 5_000_000

function target(ctx: ToolContext, p: unknown) { const abs = resolveInWorkspace(ctx.root, str(p, 'path')); return { abs, rel: toRel(ctx.root, abs) } }

function roleWriteError(ctx: ToolContext, rel: string): string | null {
  if (ctx.role === 'architect' || ctx.role === 'reviewer') return `The ${ctx.role} agent is read-only. Describe the change instead, or ask the user to assign it to the Developer agent.`
  if (ctx.role === 'tester' && !TEST_PATH.test(rel)) return 'The Tester agent may only modify test files (tests/, __tests__/, *.test.*, *.spec.*). Report the problem so the Developer agent can fix source files.'
  return null
}

/** Checks role, lease and user approval. Returns an error message when the change must not happen. */
async function authorize(ctx: ToolContext, abs: string, rel: string, op: 'edit' | 'delete', patch: string, reason?: string): Promise<string | null> {
  const prot = protectionOf(rel)
  if (prot === 'git-internal') return 'Changing files inside .git is not allowed.'
  const re = roleWriteError(ctx, rel); if (re) return re
  const lease = acquireLease(abs, ctx.sessionId, ctx.role)
  if (!lease.ok) return `${rel} is currently being modified by the ${lease.holder.role} agent (another session). Work on a different file, wait, or coordinate with post_note.`
  const auto = op === 'edit' && ctx.settings.permissions.autoAcceptEdits && !prot
  if (auto) return null
  const kind = prot ? 'protected-write' : op === 'delete' ? 'delete' : 'edit'
  if (op === 'edit' && !prot) { const { isSessionAllowed } = await import('../security/approvals'); if (isSessionAllowed(ctx.sessionId, 'edit')) return null }
  const r = await ctx.ask({ kind, title: prot ? `Modify protected file (${prot})` : op === 'delete' ? 'Delete' : 'Apply edit', detail: rel, preview: patch, reason })
  ctx.log({ category: 'decision', title: `${op === 'delete' ? 'Delete' : 'Edit'} ${r.decision === 'deny' ? 'denied' : 'approved'}: ${rel}`, status: r.decision === 'deny' ? 'denied' : 'ok' })
  if (r.decision === 'deny') return `The user declined this ${op}.${r.text && r.text !== 'cancelled' ? ' Their note: ' + r.text : ''} Do not retry the same change; ask what they would like instead.`
  if (r.decision === 'allow-session' && kind === 'edit') { const { allowForSession } = await import('../security/approvals'); allowForSession(ctx.sessionId, 'edit') }
  return null
}

function afterWrite(ctx: ToolContext, rel: string, abs: string, op: 'create' | 'modify' | 'delete', adds: number, dels: number) {
  recordAfter(ctx.checkpoint, ctx.root, rel)
  if (op !== 'delete') noteRead(ctx.sessionId, abs, hashFile(abs))
  ctx.log({ category: 'modified', title: `${op === 'create' ? 'Created' : op === 'delete' ? 'Deleted' : 'Edited'} ${rel}`, detail: `+${adds} −${dels}`, path: rel, checkpointId: ctx.checkpoint.meta.id })
  emitAgent({ type: 'files-changed', workspaceId: ctx.workspace.id })
}
const eolOf = (t: string) => ((t.match(/\r\n/g) || []).length > (t.match(/(?<!\r)\n/g) || []).length ? '\r\n' : '\n')

const read_file: ToolSpec = {
  name: 'read_file', kind: 'read',
  description: 'Read a text file from the workspace. Returns numbered lines. Use offset/limit for large files. Always read a file before editing it.',
  schema: { type: 'object', properties: { path: { type: 'string', description: 'Path relative to the workspace root' }, offset: { type: 'integer', description: '1-based first line (default 1)' }, limit: { type: 'integer', description: 'Max lines (default 2000)' } }, required: ['path'] },
  async run(ctx, input) {
    const { abs, rel } = target(ctx, input.path)
    if (!fs.existsSync(abs)) return err(`No such file: ${rel}`)
    const st = fs.statSync(abs)
    if (st.isDirectory()) return err(`${rel} is a directory. Use list_dir.`)
    const prot = protectionOf(rel)
    if (prot === 'secret') {
      const base = path.basename(rel)
      if (/^\.env/i.test(base)) { const names = envNamesOf(fs.readFileSync(abs, 'utf8')); return { content: `${rel} is a protected file. Values are hidden. Variables defined: ${names.join(', ') || '(none)'}` } }
      return err(`${rel} is a protected file (it may contain secrets) and cannot be read.`)
    }
    if (st.size > MAX_READ) return err(`${rel} is ${(st.size / 1e6).toFixed(1)} MB, too large to read. Use grep to find the relevant parts.`)
    const buf = fs.readFileSync(abs)
    if (isBinaryBuffer(buf)) return err(`${rel} looks like a binary file (${st.size} bytes).`)
    noteRead(ctx.sessionId, abs, hashText(buf))
    const lines = buf.toString('utf8').split(/\r?\n/)
    const from = Math.max(1, Number(input.offset) || 1), limit = Math.min(Math.max(1, Number(input.limit) || 2000), 4000)
    const slice = lines.slice(from - 1, from - 1 + limit)
    let out = slice.map((l, i) => `${from + i}\t${l.length > 2000 ? l.slice(0, 2000) + '…' : l}`).join('\n')
    const end = from - 1 + slice.length
    if (end < lines.length) out += `\n[showing lines ${from}-${end} of ${lines.length}; continue with offset=${end + 1}]`
    if (!slice.length) out = `[file has ${lines.length} lines; offset ${from} is past the end]`
    ctx.log({ category: 'inspected', title: `Read ${rel}`, path: rel, detail: `lines ${from}-${end}` })
    return { content: redact(out, ctx.secrets), ui: { kind: 'read', path: rel, lines: slice.length, from } }
  }
}

const list_dir: ToolSpec = {
  name: 'list_dir', kind: 'read',
  description: 'List files and folders (respects .gitignore; skips node_modules, .git, build output). depth 1-4.',
  schema: { type: 'object', properties: { path: { type: 'string', description: 'Directory relative to the workspace (default ".")' }, depth: { type: 'integer', description: 'Levels to show, 1-4 (default 2)' } } },
  async run(ctx, input) {
    const { abs, rel } = target(ctx, input.path ?? '.')
    if (!fs.existsSync(abs) || !fs.statSync(abs).isDirectory()) return err(`Not a directory: ${rel}`)
    const depth = Math.min(Math.max(1, Number(input.depth) || 2), 4), ignore = loadIgnore(ctx.root)
    const lines: string[] = []; let n = 0
    const walk = (dir: string, d: number, indent: string) => {
      let ents: fs.Dirent[]; try { ents = fs.readdirSync(dir, { withFileTypes: true }) } catch { return }
      ents.sort((a, b) => (a.isDirectory() === b.isDirectory() ? a.name.localeCompare(b.name) : a.isDirectory() ? -1 : 1))
      for (const e of ents) {
        const r = toRel(ctx.root, path.join(dir, e.name))
        if (ignore(r, e.isDirectory())) continue
        if (++n > 400) return
        if (e.isDirectory()) { lines.push(`${indent}${e.name}/`); if (d < depth) walk(path.join(dir, e.name), d + 1, indent + '  ') }
        else { let sz = ''; try { sz = ` (${fs.statSync(path.join(dir, e.name)).size}b)` } catch { /* ignore */ } lines.push(`${indent}${e.name}${sz}${protectionOf(r) === 'secret' ? ' [protected]' : ''}`) }
      }
    }
    walk(abs, 1, '')
    ctx.log({ category: 'inspected', title: `Listed ${rel}`, path: rel })
    return { content: (lines.join('\n') || '(empty)') + (n > 400 ? '\n… (truncated at 400 entries; narrow the path)' : ''), ui: { kind: 'list', path: rel, entries: lines.length } }
  }
}

const glob: ToolSpec = {
  name: 'glob', kind: 'read',
  description: 'Find files by glob pattern, e.g. "src/**/*.ts" or "*.test.js". Returns up to 300 paths.',
  schema: { type: 'object', properties: { pattern: { type: 'string' }, path: { type: 'string', description: 'Directory to search in (default workspace root)' } }, required: ['pattern'] },
  async run(ctx, input) {
    const { rel: sub } = target(ctx, input.path ?? '.')
    const re = globToRegex(str(input.pattern, 'pattern'))
    const files = walkFiles(ctx.root, { sub: sub === '.' ? '' : sub, signal: ctx.signal }).filter(f => re.test(f))
    ctx.log({ category: 'inspected', title: `Glob ${input.pattern}`, detail: `${files.length} files` })
    return { content: files.slice(0, 300).join('\n') + (files.length > 300 ? `\n… ${files.length - 300} more` : '') || 'No files matched.', ui: { kind: 'search', query: String(input.pattern), matches: files.length } }
  }
}

const grep: ToolSpec = {
  name: 'grep', kind: 'read',
  description: 'Search file contents with a regular expression. Returns "path:line: text". Optionally restrict by directory and glob.',
  schema: { type: 'object', properties: { pattern: { type: 'string', description: 'JavaScript regular expression' }, path: { type: 'string' }, glob: { type: 'string', description: 'Only search files matching this glob' }, ignore_case: { type: 'boolean' }, context_lines: { type: 'integer', description: '0-3 lines of context' }, max_results: { type: 'integer' } }, required: ['pattern'] },
  async run(ctx, input) {
    const { rel: sub } = target(ctx, input.path ?? '.')
    let re: RegExp
    const flags = input.ignore_case ? 'i' : ''
    try { re = new RegExp(str(input.pattern, 'pattern'), flags) } catch { re = new RegExp(String(input.pattern).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), flags) }
    const gre = input.glob ? globToRegex(String(input.glob)) : null
    const max = Math.min(Number(input.max_results) || 100, 300), ctxN = Math.min(Math.max(0, Number(input.context_lines) || 0), 3)
    const files = walkFiles(ctx.root, { sub: sub === '.' ? '' : sub, signal: ctx.signal }).filter(f => (!gre || gre.test(f)) && protectionOf(f) !== 'secret')
    const out: string[] = []; let matches = 0; const t0 = Date.now()
    outer: for (const f of files) {
      if (Date.now() - t0 > 8000 || ctx.signal.aborted) { out.push('… search time budget reached'); break }
      let buf: Buffer; try { const st = fs.statSync(path.join(ctx.root, f)); if (st.size > 1_000_000) continue; buf = fs.readFileSync(path.join(ctx.root, f)) } catch { continue }
      if (isBinaryBuffer(buf)) continue
      const lines = buf.toString('utf8').split(/\r?\n/)
      for (let i = 0; i < lines.length; i++) {
        if (!re.test(lines[i])) continue
        matches++
        for (let k = Math.max(0, i - ctxN); k <= Math.min(lines.length - 1, i + ctxN); k++) out.push(`${f}${k === i ? ':' : '-'}${k + 1}${k === i ? ':' : '-'} ${lines[k].slice(0, 300)}`)
        if (ctxN) out.push('--')
        if (matches >= max) { out.push(`… stopped after ${max} matches`); break outer }
      }
    }
    ctx.log({ category: 'inspected', title: `Search /${input.pattern}/`, detail: `${matches} matches` })
    return { content: redact(out.join('\n') || 'No matches.', ctx.secrets), ui: { kind: 'search', query: String(input.pattern), matches } }
  }
}

const write_file: ToolSpec = {
  name: 'write_file', kind: 'write',
  description: 'Create a new file or completely replace an existing one. Existing files must be read first. Prefer edit_file for small changes. Parent folders are created automatically.',
  schema: { type: 'object', properties: { path: { type: 'string' }, content: { type: 'string' }, reason: { type: 'string', description: 'One sentence: why this change is needed' } }, required: ['path', 'content'] },
  async run(ctx, input) {
    const { abs, rel } = target(ctx, input.path)
    if (protectionOf(rel) === 'git-internal') return err('Changing files inside .git is not allowed.')
    const content = str(input.content, 'content')
    if (content.length > MAX_WRITE) return err('Content is larger than 5 MB.')
    const exists = fs.existsSync(abs)
    if (exists && fs.statSync(abs).isDirectory()) return err(`${rel} is a directory.`)
    let before = ''
    if (exists) {
      const lr = lastReadHash(ctx.sessionId, abs)
      if (!lr) return err(`${rel} already exists. Read it with read_file before overwriting it.`)
      if (lr !== hashFile(abs)) return err(`${rel} changed on disk since you read it (edited by the user or another agent). Read it again before overwriting.`)
      const buf = fs.readFileSync(abs); if (isBinaryBuffer(buf)) return err(`${rel} is a binary file.`)
      before = buf.toString('utf8')
    }
    const eol = exists ? eolOf(before) : '\n'
    const next = eol === '\r\n' ? content.replace(/\r?\n/g, '\r\n') : content
    const patch = makePatch(rel, before, next)
    const denied = await authorize(ctx, abs, rel, 'edit', patch, input.reason); if (denied) return err(denied)
    recordBefore(ctx.checkpoint, ctx.root, rel, exists ? 'modify' : 'create', input.reason)
    fs.mkdirSync(path.dirname(abs), { recursive: true }); fs.writeFileSync(abs, next)
    const { additions, deletions } = countDiff(before, next)
    afterWrite(ctx, rel, abs, exists ? 'modify' : 'create', additions, deletions)
    return { content: `${exists ? 'Overwrote' : 'Created'} ${rel} (+${additions} −${deletions}).`, ui: { kind: 'edit', path: rel, op: exists ? 'modify' : 'create', additions, deletions, patch } }
  }
}

const edit_file: ToolSpec = {
  name: 'edit_file', kind: 'write',
  description: 'Replace an exact string in an existing file. old_string must match exactly once (including whitespace) unless replace_all is true. Read the file first.',
  schema: { type: 'object', properties: { path: { type: 'string' }, old_string: { type: 'string' }, new_string: { type: 'string' }, replace_all: { type: 'boolean' }, reason: { type: 'string', description: 'One sentence: why this change is needed' } }, required: ['path', 'old_string', 'new_string'] },
  async run(ctx, input) {
    const { abs, rel } = target(ctx, input.path)
    if (protectionOf(rel) === 'git-internal') return err('Changing files inside .git is not allowed.')
    if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) return err(`No such file: ${rel}. Use write_file to create it.`)
    const lr = lastReadHash(ctx.sessionId, abs)
    if (!lr) return err(`Read ${rel} with read_file before editing it.`)
    if (lr !== hashFile(abs)) return err(`${rel} changed on disk since you read it (edited by the user or another agent). Read it again, then retry.`)
    const raw = fs.readFileSync(abs); if (isBinaryBuffer(raw)) return err(`${rel} is a binary file.`)
    const orig = raw.toString('utf8'), eol = eolOf(orig)
    const text = orig.replace(/\r\n/g, '\n')
    const oldS = str(input.old_string, 'old_string').replace(/\r\n/g, '\n'), newS = str(input.new_string, 'new_string').replace(/\r\n/g, '\n')
    if (!oldS) return err('old_string must not be empty.')
    if (oldS === newS) return err('old_string and new_string are identical.')
    let count = 0, idx = -1; while ((idx = text.indexOf(oldS, idx + 1)) !== -1) count++
    if (count === 0) {
      const first = oldS.split('\n').find(l => l.trim())?.trim()
      const near = first ? text.split('\n').findIndex(l => l.includes(first)) : -1
      return err(`old_string was not found in ${rel}.` + (near >= 0 ? ` A similar line exists near line ${near + 1}; copy the text exactly (indentation matters) or re-read the file.` : ' Re-read the file and copy the text exactly.'))
    }
    if (count > 1 && !input.replace_all) return err(`old_string matches ${count} places in ${rel}. Include more surrounding context to make it unique, or set replace_all to true.`)
    const next = input.replace_all ? text.split(oldS).join(newS) : text.replace(oldS, () => newS)
    const out = eol === '\r\n' ? next.replace(/\n/g, '\r\n') : next
    const patch = makePatch(rel, orig, out)
    const denied = await authorize(ctx, abs, rel, 'edit', patch, input.reason); if (denied) return err(denied)
    recordBefore(ctx.checkpoint, ctx.root, rel, 'modify', input.reason)
    fs.writeFileSync(abs, out)
    const { additions, deletions } = countDiff(orig, out)
    afterWrite(ctx, rel, abs, 'modify', additions, deletions)
    return { content: `Edited ${rel} (+${additions} −${deletions}${count > 1 ? `, ${count} replacements` : ''}).`, ui: { kind: 'edit', path: rel, op: 'modify', additions, deletions, patch } }
  }
}

const move_path: ToolSpec = {
  name: 'move_path', kind: 'write',
  description: 'Rename or move a file or folder inside the workspace.',
  schema: { type: 'object', properties: { from: { type: 'string' }, to: { type: 'string' }, reason: { type: 'string' } }, required: ['from', 'to'] },
  async run(ctx, input) {
    const a = target(ctx, input.from), b = target(ctx, input.to)
    if (!fs.existsSync(a.abs)) return err(`No such path: ${a.rel}`)
    if (fs.existsSync(b.abs)) return err(`Destination already exists: ${b.rel}`)
    const st = fs.statSync(a.abs)
    const files = st.isDirectory() ? walkFiles(ctx.root, { sub: a.rel, ignore: () => false, limit: 2000 }) : [a.rel]
    if (files.length >= 2000) return err('Folder is too large to move safely (2000+ files).')
    for (const f of files) { const d = await authorize(ctx, path.join(ctx.root, f), f, 'edit', `rename ${f} → ${f.replace(a.rel, b.rel)}`, input.reason); if (d) return err(d) }
    for (const f of files) { recordBefore(ctx.checkpoint, ctx.root, f, 'delete', input.reason); const nf = b.rel + f.slice(a.rel.length); recordBefore(ctx.checkpoint, ctx.root, nf, 'create', input.reason, f) }
    fs.mkdirSync(path.dirname(b.abs), { recursive: true }); fs.renameSync(a.abs, b.abs)
    for (const f of files) { recordAfter(ctx.checkpoint, ctx.root, f); recordAfter(ctx.checkpoint, ctx.root, b.rel + f.slice(a.rel.length)); acquireLease(path.join(ctx.root, b.rel + f.slice(a.rel.length)), ctx.sessionId, ctx.role) }
    ctx.log({ category: 'modified', title: `Moved ${a.rel} → ${b.rel}`, path: b.rel, checkpointId: ctx.checkpoint.meta.id })
    emitAgent({ type: 'files-changed', workspaceId: ctx.workspace.id })
    return { content: `Moved ${a.rel} → ${b.rel} (${files.length} file${files.length === 1 ? '' : 's'}). Imports that referenced the old path were not updated.`, ui: { kind: 'edit', path: b.rel, op: 'rename', additions: 0, deletions: 0, patch: `rename ${a.rel} → ${b.rel}`, from: a.rel } }
  }
}

const delete_path: ToolSpec = {
  name: 'delete_path', kind: 'write',
  description: 'Delete a file or folder. Always requires user approval. A backup is kept in the checkpoint so the user can restore it.',
  schema: { type: 'object', properties: { path: { type: 'string' }, reason: { type: 'string' } }, required: ['path'] },
  async run(ctx, input) {
    const { abs, rel } = target(ctx, input.path)
    if (rel === '.') return err('Refusing to delete the workspace root.')
    if (!fs.existsSync(abs)) return err(`No such path: ${rel}`)
    const st = fs.statSync(abs)
    const files = st.isDirectory() ? walkFiles(ctx.root, { sub: rel, ignore: () => false, limit: 2001 }) : [rel]
    if (files.length > 2000) return err('Folder has more than 2000 files; delete it in smaller parts or ask the user to do it.')
    const d = await authorize(ctx, abs, rel, 'delete', `delete ${rel}${st.isDirectory() ? `/ (${files.length} files)` : ''}`, input.reason); if (d) return err(d)
    for (const f of files) { recordBefore(ctx.checkpoint, ctx.root, f, 'delete', input.reason) }
    fs.rmSync(abs, { recursive: true, force: true })
    for (const f of files) recordAfter(ctx.checkpoint, ctx.root, f)
    ctx.log({ category: 'modified', title: `Deleted ${rel}`, detail: `${files.length} file(s)`, path: rel, checkpointId: ctx.checkpoint.meta.id })
    emitAgent({ type: 'files-changed', workspaceId: ctx.workspace.id })
    return { content: `Deleted ${rel} (${files.length} file${files.length === 1 ? '' : 's'}). A backup is available in the checkpoint.`, ui: { kind: 'edit', path: rel, op: 'delete', additions: 0, deletions: 0, patch: `delete ${rel}` } }
  }
}

export const fsTools: ToolSpec[] = [read_file, list_dir, glob, grep, write_file, edit_file, move_path, delete_path]
export { GuardError }
export type { ToolOutput }
