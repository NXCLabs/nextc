import fs from 'node:fs'
import path from 'node:path'
import { shell } from 'electron'
import type { NextCApi } from '../shared/ipc'
import type { ProviderId, PublicSettings, TreeEntry } from '../shared/types'
import * as settings from './store/settings'
import * as workspaces from './store/workspaces'
import * as sessions from './store/sessions'
import { readEvents, listRuns } from './store/events'
import { wsDir, getDataDir } from './store/paths'
import { readJson, writeJson, uid } from './store/json'
import { resolveInWorkspace, toRel, protectionOf, envNamesOf } from './security/guard'
import { redact } from './security/redact'
import { pendingApprovals, resolveApproval } from './security/approvals'
import { isBinaryBuffer, loadIgnore, walkFiles } from './project/files'
import { getWorkspaceEditorFiles } from './project/editorFiles'
import { readWorkspaceTypeScriptConfig } from './project/tsconfig'
import * as gitm from './project/git'
import * as mem from './project/memory'
import { contextMap, cachedMap, importersOf } from './project/graph'
import { healthReport } from './project/health'
import * as cps from './agent/checkpoints'
import { explainChanges } from './agent/explain'
import * as svc from './agent/service'
import { activeRuns } from './agent/registry'
import { listLeases } from './agent/locks'
import { listFlows, flowControl, adoptFlow, hasRuntime, startFlow } from './agent/flow'
import { listProcesses, processOutput, stopProcess, spawnCommand } from './tools/processes'
import * as auth from './auth'
import { getCatalog } from './catalog/catalog'
import { ollamaStatus } from './catalog/ollama'
import { testProvider } from './catalog/test'
import { providerMeta } from './providers/definitions'
import { classifyCommand } from './security/commands'
import { requestApproval } from './security/approvals'
import { testMcpServer } from './mcp'

const ws = (id: string) => workspaces.getWorkspace(id)
const keys = () => settings.allApiKeys()

export function buildApi(deps: {
  openDialog: () => Promise<string | null>
  chooseParent: () => Promise<string | null>
  appInfo: () => any
  setWindowTheme: (theme: PublicSettings['appearance']['theme']) => void
}): NextCApi {
  return {
    getInfo: async () => deps.appInfo(),
    listWorkspaces: async () => workspaces.listWorkspaces(),
    openWorkspaceDialog: async () => { const p = await deps.openDialog(); return p ? workspaces.addWorkspace(p) : null },
    createWorkspace: async name => {
      const clean = name.trim().replace(/[<>:"/\\|?*\x00-\x1f]/g, '-'); if (!clean) throw new Error('Enter a project name')
      const parent = await deps.chooseParent(); if (!parent) return null
      const dir = path.join(parent, clean); if (fs.existsSync(dir) && fs.readdirSync(dir).length) throw new Error('That folder already exists and is not empty')
      fs.mkdirSync(dir, { recursive: true }); await gitm.git(dir, ['init', '-q'])
      return workspaces.addWorkspace(dir)
    },
    addWorkspace: async p => workspaces.addWorkspace(p),
    removeWorkspace: async id => workspaces.removeWorkspace(id),
    setWorkspaceTrust: async (id, t) => workspaces.setTrust(id, t),

    listDir: async (id, rel) => {
      const w = ws(id), abs = resolveInWorkspace(w.path, rel || '.'), ignore = loadIgnore(w.path)
      const out: TreeEntry[] = []
      for (const e of fs.readdirSync(abs, { withFileTypes: true })) {
        const r = toRel(w.path, path.join(abs, e.name)); if (r === '.git' || (e.isDirectory() && ignore(r, true) && r !== '.nextc')) continue
        if (!e.isDirectory() && ignore(r, false)) continue
        out.push({ name: e.name, path: r, dir: e.isDirectory(), size: e.isFile() ? fs.statSync(path.join(abs, e.name)).size : undefined })
      }
      return out.sort((a, b) => (a.dir === b.dir ? a.name.localeCompare(b.name) : a.dir ? -1 : 1))
    },
    readFileForView: async (id, rel) => {
      const w = ws(id), abs = resolveInWorkspace(w.path, rel), st = fs.statSync(abs)
      if (protectionOf(toRel(w.path, abs)) === 'secret') { const names = /(^|\/)\.env/.test(rel) ? envNamesOf(fs.readFileSync(abs, 'utf8')) : []; return { text: `Protected file: contents are hidden.${names.length ? '\n\nVariables defined:\n' + names.map(n => '  ' + n).join('\n') : ''}`, binary: false, protected: true, size: st.size, truncated: false } }
      const buf = fs.readFileSync(abs).subarray(0, 600_000)
      if (isBinaryBuffer(buf)) return { text: '', binary: true, protected: false, size: st.size, truncated: false }
      return { text: redact(buf.toString('utf8'), keys()), binary: false, protected: false, size: st.size, truncated: st.size > 600_000 }
    },
    getWorkspaceEditorFiles: async id => {
      const root = ws(id).path
      return {
        ...getWorkspaceEditorFiles(root, keys()),
        config: readWorkspaceTypeScriptConfig(root)
      }
    },

    writeFileForView: async (id, rel, text) => {
      const w = ws(id)
      const abs = resolveInWorkspace(w.path, rel)
      const relative = toRel(w.path, abs)

      if (protectionOf(relative) !== null) {
        throw new Error('This file is protected and cannot be edited here.')
      }

      if (typeof text !== 'string') {
        throw new Error('Invalid file contents.')
      }

      const stat = fs.lstatSync(abs)

      if (!stat.isFile() || stat.isSymbolicLink()) {
        throw new Error('Only existing regular files can be edited.')
      }

      const buffer = Buffer.from(text, 'utf8')

      if (buffer.length > 600_000) {
        throw new Error('Files larger than 600 KB cannot be saved in this editor.')
      }

      if (isBinaryBuffer(buffer)) {
        throw new Error('Binary files cannot be edited here.')
      }

      fs.writeFileSync(abs, buffer)
    },
    searchFiles: async (id, q) => {
      const w = ws(id), s = q.toLowerCase().trim(); const files = walkFiles(w.path, { limit: 20000 })
      if (!s) return files.slice(0, 60)
      const score = (f: string) => { const l = f.toLowerCase(), b = l.slice(l.lastIndexOf('/') + 1); if (b === s) return 0; if (b.startsWith(s)) return 1; if (b.includes(s)) return 2; if (l.includes(s)) return 3; let i = 0; for (const c of l) if (c === s[i]) i++; return i === s.length ? 4 : 9 }
      return files.map(f => [f, score(f)] as const).filter(x => x[1] < 9).sort((a, b) => a[1] - b[1] || a[0].length - b[0].length).slice(0, 60).map(x => x[0])
    },
    grepFiles: async (id, q) => {
      const w = ws(id); if (!q.trim()) return []
      let re: RegExp; try { re = new RegExp(q, 'i') } catch { re = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i') }
      const out: { path: string; line: number; text: string }[] = []
      for (const f of walkFiles(w.path, { limit: 8000 })) {
        if (out.length >= 200) break
        if (protectionOf(f) === 'secret') continue
        let buf: Buffer; try { const abs = path.join(w.path, f); if (fs.statSync(abs).size > 800_000) continue; buf = fs.readFileSync(abs) } catch { continue }
        if (isBinaryBuffer(buf)) continue
        const lines = buf.toString('utf8').split(/\r?\n/)
        for (let i = 0; i < lines.length && out.length < 200; i++) if (re.test(lines[i])) out.push({ path: f, line: i + 1, text: redact(lines[i].trim().slice(0, 200), keys()) })
      }
      return out
    },
    revealInOs: async (id, rel) => { const w = ws(id); const abs = resolveInWorkspace(w.path, rel || '.'); shell.showItemInFolder(abs) },

    getSettings: async () => {
      const current = settings.getPublicSettings()
      deps.setWindowTheme(current.appearance.theme)
      return current
    },
    updateSettings: async p => {
      const next = settings.updateSettings(p)
      deps.setWindowTheme(next.appearance.theme)
      return next
    },
    testMcpServer: async config => testMcpServer(config),
    providerMeta: async () => providerMeta(),
    authStatus: async () => auth.authStatusAll(),
    connectProvider: async id => auth.connectProvider(id),
    submitAuthCode: async (id, code) => auth.submitAuthCode(id, code),
    cancelConnect: async id => auth.cancelConnect(id),
    saveApiKey: async (id, k) => auth.saveApiKey(id, k),
    disconnectProvider: async id => auth.disconnect(id),
    testProvider: async id => testProvider(id),
    listCatalog: async refresh => getCatalog(refresh),
    ollamaStatus: async () => ollamaStatus(settings.providerConfig('ollama').baseUrl),

    listSessions: async id => sessions.listSessions(id),
    getSession: async (id, sid) => sessions.getSession(id, sid),
    createSession: async (id, mode) => sessions.createSession(id, mode),
    deleteSession: async (id, sid) => sessions.deleteSession(id, sid),
    renameSession: async (id, sid, t) => sessions.renameSession(id, sid, t),

    send: o => svc.send(o),
    cancel: async id => svc.cancel(id),
    regenerate: id => svc.regenerate(id),
    editMessage: (s, m, t) => svc.editMessage(s, m, t),
    resolveApproval: async r => resolveApproval(r),
    pendingApprovals: async () => pendingApprovals(),
    resolvePlan: (s, a) => svc.resolvePlan(s, a),
    contextEstimate: async id => svc.contextEstimate(id),

    runAgentTask: async (id, role, prompt) => svc.runAgentTask(id, role, prompt),
    agentActivity: async () => activeRuns().map(({ abort: _a, ...r }) => r),
    fileLeases: async id => listLeases(ws(id).path),

    listCheckpoints: async id => cps.listCheckpoints(id),
    getChanges: async (id, cp) => { const w = ws(id); let g = cachedMap(id); if (!g) { try { g = contextMap(id, w.path, false) } catch { /* graph is optional */ } } return cps.getChanges(id, w.path, cp, p => importersOf(g, p)) },
    acceptChange: async (id, p, cp) => { cps.setStatus(id, p, 'accepted', cp) },
    rejectChange: async (id, p, cp) => { cps.revertFile(id, ws(id).path, p, cp) },
    acceptAll: async id => { for (const c of cps.getChanges(id, ws(id).path)) cps.setStatus(id, c.path, 'accepted') },
    rejectAll: async id => { const w = ws(id); for (const c of cps.getChanges(id, w.path)) cps.revertFile(id, w.path, c.path) },
    restoreCheckpoint: async (id, cp, force) => cps.restoreCheckpoint(id, ws(id).path, cp, force),
    explainChanges: async (id, cp) => explainChanges(ws(id), cp),

    gitStatus: async id => gitm.gitStatus(ws(id).path),
    gitDiff: async (id, p, st) => gitm.gitDiff(ws(id).path, p, st),
    gitStage: async (id, p, st) => gitm.gitStage(ws(id).path, p, st),
    gitCommit: async (id, m) => gitm.gitCommit(ws(id).path, m),
    gitBranches: async id => gitm.gitBranches(ws(id).path),
    gitCheckout: async (id, b, c) => gitm.gitCheckout(ws(id).path, b, c),

    getMemory: async id => mem.getMemoryDoc(ws(id)),
    saveMemory: async (id, t) => mem.saveMemoryText(ws(id).path, t),
    saveInstructions: async (id, t) => mem.saveInstructionsText(ws(id).path, t),
    refreshMemory: async id => { mem.refreshMemory(ws(id).path); return mem.getMemoryDoc(ws(id)) },

    getContextMap: async (id, r) => contextMap(id, ws(id).path, r),
    runHealth: async (id, run) => { const w = ws(id); return healthReport(w, contextMap(id, w.path, true), run) },

    replayRuns: async id => listRuns(id, new Map(sessions.listSessions(id).map(s => [s.id, s.title]))),
    getReplay: async (id, sid) => readEvents(id, sid),

    startFlow: async (id, goal, model) => {
      const w = ws(id); const s = sessions.createSession(id, 'flow', { kind: 'flow', title: 'Flow: ' + goal.slice(0, 50) })
      const sel = model || settings.getPublicSettings().selection; if (!sel) throw new Error('Select a model first.')
      s.model = sel
      return startFlow(w, s, goal, sel)
    },
    listFlows: async id => listFlows(id),
    flowControl: async (fid, action) => {
      if (!hasRuntime(fid)) {
        for (const w of workspaces.listWorkspaces()) { const f = listFlows(w.id).find(x => x.id === fid); if (f) { const s = sessions.getSession(w.id, f.sessionId); const sel = s?.model || settings.getPublicSettings().selection; if (s && sel) adoptFlow(w, s, sel, f); break } }
      }
      flowControl(fid, action)
    },

    listProcesses: async id => listProcesses(id),
    processOutput: async id => processOutput(id),
    stopProcess: async id => stopProcess(id),
    runUserCommand: async (id, command, sessionId) => {
      const w = ws(id)
      if (sessionId && !sessions.getSession(id, sessionId)) throw new Error('Unknown session for this workspace.')
      const cls = classifyCommand(command)
      if (cls.risk === 'blocked') throw new Error(`Blocked: ${cls.reason}`)
      if (cls.risk === 'dangerous') { const r = await requestApproval({ sessionId: 'terminal', role: 'default', kind: 'command', title: 'Run potentially dangerous command', detail: command, risk: 'dangerous', reason: cls.reason }); if (r.decision === 'deny') throw new Error('Cancelled') }
      const { id: pid } = spawnCommand({ workspaceId: id, command, cwd: w.path, origin: 'user', sessionId, passSecretEnv: settings.getPublicSettings().permissions.passSecretEnv, redactKeys: keys(), timeoutMs: undefined, background: true })
      return listProcesses(id).find(p => p.id === pid)!
    },

    listSavedTasks: async id => readJson(path.join(wsDir(id), 'tasks.json'), []),
    saveTask: async (id, t) => { const f = path.join(wsDir(id), 'tasks.json'); const all = readJson<any[]>(f, []); const n = { ...t, id: uid('t_'), createdAt: Date.now() }; all.unshift(n); writeJson(f, all.slice(0, 100)); return n },
    deleteSavedTask: async (id, tid) => { const f = path.join(wsDir(id), 'tasks.json'); writeJson(f, readJson<any[]>(f, []).filter(t => t.id !== tid)) }
  }
}
export const _ = getDataDir
export type { ProviderId }
