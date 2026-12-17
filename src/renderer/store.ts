import { create } from 'zustand'
import { api } from './api'
import type { AuthStatus, AgentActivity, AgentEvent, AgentMode, AppInfo, ApprovalRequest, ChatMessage, FileChange, Flow, GitStatus, ModelInfo, ModelSelection, ProcessInfo, ProviderCaps, ProviderId, PublicSettings, Session, SessionMeta, Workspace, Attachment } from '@shared/types'

export type View =
  | 'welcome'
  | 'workspace'
  | 'explorer'
  | 'changes'
  | 'flow'
  | 'agents'
  | 'map'
  | 'health'
  | 'replay'
  | 'memory'
  | 'settings'
export type RightTab =
  | 'changes'
  | 'structure'
  | 'tasks'
  | 'activity'
  | 'git'
  | 'browser'
  | 'code'
export interface ToolStateEntry { state: 'streaming' | 'running' | 'awaiting' | 'done' | 'error' | 'denied'; name?: string; messageId?: string }
export interface Toast { id: number; text: string; kind: 'info' | 'error' | 'ok' }

interface State {
  ready: boolean
  info: AppInfo | null
  settings: PublicSettings | null
  caps: Record<ProviderId, ProviderCaps> | null
  auth: Record<ProviderId, AuthStatus> | null
  workspaces: Workspace[]
  wsId: string | null
  view: View
  sessions: SessionMeta[]
  sessionId: string | null
  loaded: Record<string, Session>
  toolState: Record<string, ToolStateEntry>
  toolOutput: Record<string, string>
  running: Record<string, boolean>
  approvals: ApprovalRequest[]
  mode: AgentMode
  model: ModelSelection | null
  models: Partial<Record<ProviderId, { models: ModelInfo[]; error?: string; at: number }>>
  rightOpen: boolean
  sidebarOpen: boolean
  rightTab: RightTab
  workbenchChatOpen: boolean
  workbenchExplorerOpen: boolean
  terminalOpen: boolean
  flows: Flow[]
  processes: ProcessInfo[]
  activity: AgentActivity[]
  git: GitStatus | null
  changes: FileChange[]
  filesTick: number
  explorerTarget: { path: string; line?: number } | null
  composerInsert: { text: string; n: number } | null
  toasts: Toast[]

  init(): Promise<void>
  toast(text: string, kind?: Toast['kind']): void
  setView(v: View): void
  refreshSettings(): Promise<void>
  updateSettings(patch: Partial<PublicSettings>): Promise<void>
  selectWorkspace(id: string): Promise<void>
  refreshWorkspaces(): Promise<void>
  openWorkspaceDialog(): Promise<void>
  createWorkspace(name: string): Promise<void>
  removeWorkspace(id: string): Promise<void>
  newSession(): Promise<void>
  openSession(id: string): Promise<void>
  deleteSession(id: string): Promise<void>
  refreshSessions(): Promise<void>
  setMode(m: AgentMode): void
  setModel(m: ModelSelection): void
  loadModels(p: ProviderId, force?: boolean): Promise<void>
  send(text: string, extras?: { mentions?: string[]; attachments?: Attachment[] }): Promise<void>
  cancel(): Promise<void>
  handleEvent(e: AgentEvent): void
  refreshGit(): Promise<void>
  refreshChanges(): Promise<void>
  openFile(path: string, line?: number): void
  insertIntoComposer(text: string): void
  setRight(open: boolean, tab?: RightTab): void
  setWorkbenchChatOpen(open: boolean): void
  setWorkbenchExplorerOpen(open: boolean): void
  toggleTerminal(): void
  toggleSidebar(): void
}

let toastN = 1
let subscribed = false
const LS = { get: (k: string) => { try { return localStorage.getItem(k) } catch { return null } }, set: (k: string, v: string) => { try { localStorage.setItem(k, v) } catch { /* ignore */ } } }
const RIGHT_TABS: RightTab[] = ['changes', 'structure', 'tasks', 'activity', 'git', 'browser', 'code']
const isRightTab = (value: string | null): value is RightTab =>
  RIGHT_TABS.some(tab => tab === value)
const savedRightTab = LS.get('nextc.rightTab')

export const useStore = create<State>((set, get) => ({
  ready: false, info: null, settings: null, caps: null, auth: null, workspaces: [], wsId: null, view: 'welcome', sessions: [], sessionId: null, loaded: {},
  toolState: {}, toolOutput: {}, running: {}, approvals: [], mode: (LS.get('nextc.mode') as AgentMode) || 'agent', model: null, models: {},
 rightOpen: LS.get('nextc.right') !== '0', sidebarOpen: LS.get('nextc.sidebar') !== '0', rightTab: isRightTab(savedRightTab) ? savedRightTab : 'code',
  workbenchChatOpen: LS.get('nextc.workbench.chatOpen') !== '0',
  workbenchExplorerOpen: LS.get('nextc.workbench.explorerOpen') !== '0',
  terminalOpen: false, flows: [], processes: [], activity: [], git: null, changes: [], filesTick: 0,
  explorerTarget: null, composerInsert: null, toasts: [],

  toast(text, kind = 'info') { const id = toastN++; set(s => ({ toasts: [...s.toasts, { id, text, kind }] })); setTimeout(() => set(s => ({ toasts: s.toasts.filter(t => t.id !== id) })), kind === 'error' ? 7000 : 3500) },
  setView(v) { set({ view: v }) },

  async init() {
    if (get().ready) return
    const [info, settings, caps, auth] = await Promise.all([
  api.getInfo(),
  api.getSettings(),
  api.providerMeta(),
  api.authStatus()
])
    set({ info, settings, caps, auth, model: settings.selection })
    if (!subscribed) {
      subscribed = true
      api.on('agent:event', e => get().handleEvent(e))
      api.on('flow:update', f => set(s => ({ flows: [f, ...s.flows.filter(x => x.id !== f.id)].sort((a, b) => b.createdAt - a.createdAt) })))
      api.on('process:update', p => set(s => ({ processes: s.wsId === p.workspaceId ? [p, ...s.processes.filter(x => x.id !== p.id)] : s.processes })))
      api.on('agents:update', a => set({ activity: a }))
    }
    set({ approvals: await api.pendingApprovals() })
    await get().refreshWorkspaces()
    const last = LS.get('nextc.ws'); const ws = get().workspaces.find(w => w.id === last && w.exists)
    set({ ready: true })
    if (ws) await get().selectWorkspace(ws.id)
  },

  async refreshSettings() {
  const [settings, auth] = await Promise.all([
    api.getSettings(),
    api.authStatus()
  ])
  set({ settings, auth })
},
  async updateSettings(patch) { const s = await api.updateSettings(patch); set({ settings: s }) },
  async refreshWorkspaces() { set({ workspaces: await api.listWorkspaces() }) },

  async selectWorkspace(id) {
    LS.set('nextc.ws', id)
    set({ wsId: id, sessions: [], sessionId: null, flows: [], processes: [], git: null, changes: [], view: 'workspace' })
    await get().refreshWorkspaces()
    const [sessions, flows, processes] = await Promise.all([api.listSessions(id), api.listFlows(id), api.listProcesses(id)])
    set({ sessions, flows, processes })
    const last = LS.get('nextc.session.' + id); const pick = sessions.find(s => s.id === last) || sessions.find(s => s.kind === 'chat')
    if (pick) await get().openSession(pick.id); else await get().newSession()
    void get().refreshGit(); void get().refreshChanges()
  },
  async openWorkspaceDialog() {
    try { const w = await api.openWorkspaceDialog(); if (w) await get().selectWorkspace(w.id) } catch (e: any) { get().toast(e.message, 'error') }
  },
  async createWorkspace(name) {
    try { const w = await api.createWorkspace(name); if (w) await get().selectWorkspace(w.id) } catch (e: any) { get().toast(e.message, 'error') }
  },
  async removeWorkspace(id) { await api.removeWorkspace(id); if (get().wsId === id) set({ wsId: null, view: 'welcome', sessions: [], sessionId: null }); await get().refreshWorkspaces() },

  async refreshSessions() { const id = get().wsId; if (id) set({ sessions: await api.listSessions(id) }) },
  async newSession() {
    const id = get().wsId
    if (!id) {
      get().toast('Open a project before creating a session.', 'error')
      return
    }

    try {
      const session = await api.createSession(id, get().mode)

      set(state => ({
        loaded: { ...state.loaded, [session.id]: session },
        sessionId: session.id,
        view: 'workspace'
      }))

      LS.set('nextc.session.' + id, session.id)

      await get().refreshSessions()
    } catch (error) {
      get().toast(
        error instanceof Error ? error.message : 'Could not create a session.',
        'error'
      )
    }
  },
  async openSession(sid) {
    const id = get().wsId; if (!id) return
    let s = get().loaded[sid]
    if (!s) { const loaded = await api.getSession(id, sid); if (!loaded) return; s = loaded; set(st => ({ loaded: { ...st.loaded, [sid]: loaded } })) }
    set({ sessionId: sid, view: 'workspace', mode: s.kind === 'chat' ? s.mode : get().mode })
    LS.set('nextc.session.' + id, sid)
  },
  async deleteSession(sid) {
    const id = get().wsId; if (!id) return
    await api.deleteSession(id, sid)
    set(st => { const { [sid]: _, ...rest } = st.loaded; return { loaded: rest } })
    await get().refreshSessions()
    if (get().sessionId === sid) { const next = get().sessions.find(s => s.kind === 'chat'); if (next) await get().openSession(next.id); else await get().newSession() }
  },

  setMode(m) { LS.set('nextc.mode', m); set({ mode: m }) },
  setModel(m) { set({ model: m }); void get().updateSettings({ selection: m }) },
  async loadModels(p, force) {
  const cur = get().models[p]
  if (cur && !force && Date.now() - cur.at < 60000) return

  try {
    const catalog = await api.listCatalog([p])

    const providerModels: ModelInfo[] = catalog.models
      .filter(m => m.provider === p)
      .map(m => ({
        id: m.modelId,
        label: m.name,
        access: m.access,
        available: m.available,
        note: m.note,
        contextWindow: m.contextWindow,
        tools: m.tools,
        vision: m.vision,
        reasoning: m.reasoning,
        pricing: m.pricing
      }))

    set(s => ({
      models: {
        ...s.models,
        [p]: { models: providerModels, at: Date.now() }
      }
    }))
  } catch (error) {
    set(s => ({
      models: {
        ...s.models,
        [p]: {
          models: s.models[p]?.models || [],
          error: error instanceof Error ? error.message : 'Failed to load models',
          at: Date.now()
        }
      }
    }))
  }
},

  async send(text, extras) {
    const { sessionId, mode, model } = get(); if (!sessionId || !text.trim()) return
    try { await api.send({ sessionId, text, mode, model, mentions: extras?.mentions, attachments: extras?.attachments }) } catch (e: any) { get().toast(e.message, 'error') }
  },
  async cancel() { const id = get().sessionId; if (id) await api.cancel(id) },

  handleEvent(e) {
    switch (e.type) {
      case 'message': {
        set(s => {
          const sess = s.loaded[e.sessionId]; if (!sess) return {}
          const discard = e.message.label === '__discard__'
          const i = sess.messages.findIndex(m => m.id === e.message.id)
          let messages: ChatMessage[]
          if (discard) messages = sess.messages.filter(m => m.id !== e.message.id)
          else if (i >= 0) { messages = sess.messages.slice(); messages[i] = e.message } else messages = [...sess.messages, e.message]
          return { loaded: { ...s.loaded, [e.sessionId]: { ...sess, messages } } }
        }); break
      }
      case 'text-delta': {
        set(s => {
          const sess = s.loaded[e.sessionId]; if (!sess) return {}
          const i = sess.messages.findIndex(m => m.id === e.messageId); if (i < 0) return {}
          const m = sess.messages[i]; const parts = m.parts.slice(); const last = parts[parts.length - 1]
          if (last && last.type === 'text') parts[parts.length - 1] = { ...last, text: last.text + e.text }; else parts.push({ type: 'text', text: e.text })
          const messages = sess.messages.slice(); messages[i] = { ...m, parts }
          return { loaded: { ...s.loaded, [e.sessionId]: { ...sess, messages } } }
        }); break
      }
      case 'tool-state': set(s => ({ toolState: { ...s.toolState, [e.toolUseId]: { state: e.state, name: e.name ?? s.toolState[e.toolUseId]?.name, messageId: e.messageId ?? s.toolState[e.toolUseId]?.messageId } } })); break
      case 'tool-output': set(s => ({ toolOutput: { ...s.toolOutput, [e.toolUseId]: ((s.toolOutput[e.toolUseId] || '') + e.chunk).slice(-40000) } })); break
      case 'tasks': set(s => { const sess = s.loaded[e.sessionId]; return sess ? { loaded: { ...s.loaded, [e.sessionId]: { ...sess, tasks: e.tasks } } } : {} }); break
      case 'plan': set(s => { const sess = s.loaded[e.sessionId]; return sess ? { loaded: { ...s.loaded, [e.sessionId]: { ...sess, plan: e.plan } } } : {} }); break
      case 'approval-request': set(s => ({ approvals: [...s.approvals.filter(a => a.id !== e.request.id), e.request] })); break
      case 'approval-resolved': set(s => ({ approvals: s.approvals.filter(a => a.id !== e.id) })); break
      case 'session': set(s => {
        const exists = s.sessions.some(x => x.id === e.meta.id)
        const sessions = e.meta.workspaceId !== s.wsId ? s.sessions : exists ? s.sessions.map(x => (x.id === e.meta.id ? e.meta : x)) : [e.meta, ...s.sessions]
        const sess = s.loaded[e.meta.id]
        return { sessions: sessions.sort((a, b) => b.updatedAt - a.updatedAt), loaded: sess ? { ...s.loaded, [e.meta.id]: { ...sess, ...e.meta, messages: sess.messages, tasks: sess.tasks, plan: sess.plan } } : s.loaded }
      }); break
      case 'run-start': set(s => ({ running: { ...s.running, [e.sessionId]: true } })); if (!get().loaded[e.sessionId] && get().wsId) void api.getSession(get().wsId!, e.sessionId).then(x => x && set(s => ({ loaded: { ...s.loaded, [x.id]: s.loaded[x.id] || x } }))); break
      case 'run-end': set(s => ({ running: { ...s.running, [e.sessionId]: false } })); void get().refreshGit(); void get().refreshChanges(); void get().refreshSessions(); break
      case 'files-changed': set(s => ({ filesTick: s.filesTick + 1 })); break
    }
  },

  async refreshGit() { const id = get().wsId; if (!id) return; try { set({ git: await api.gitStatus(id) }) } catch { /* ignore */ } },
  async refreshChanges() { const id = get().wsId; if (!id) return; try { set({ changes: await api.getChanges(id) }) } catch { /* ignore */ } },
 openFile(path, line) {
   LS.set('nextc.rightTab', 'code')
    set({
      explorerTarget: { path, line },
     view: 'workspace',
      rightOpen: true,
      rightTab: 'code'
    })
    LS.set('nextc.right', '1')
  },
 insertIntoComposer(text) { set(s => ({ composerInsert: { text, n: (s.composerInsert?.n || 0) + 1 }, view: 'workspace' })) },
  setRight(open, tab) {
    LS.set('nextc.right', open ? '1' : '0')
    if (tab) LS.set('nextc.rightTab', tab)
    set(s => ({ rightOpen: open, rightTab: tab ?? s.rightTab }))
  },
 setWorkbenchChatOpen(open) {
   LS.set('nextc.workbench.chatOpen', open ? '1' : '0')
   set({ workbenchChatOpen: open })
 },
 setWorkbenchExplorerOpen(open) {
   LS.set('nextc.workbench.explorerOpen', open ? '1' : '0')
   set({ workbenchExplorerOpen: open })
 },
  toggleTerminal() { set(s => ({ terminalOpen: !s.terminalOpen })) },
  toggleSidebar() { set(s => { LS.set('nextc.sidebar', s.sidebarOpen ? '0' : '1'); return { sidebarOpen: !s.sidebarOpen } }) }
}))

export const useSession = (): Session | null => useStore(s => (s.sessionId ? s.loaded[s.sessionId] || null : null))
export const useWorkspace = (): Workspace | null => useStore(s => s.workspaces.find(w => w.id === s.wsId) || null)
