import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ArrowUp, Bot, ChevronDown, ClipboardList, Cpu, FileText, FolderOpen, Laptop, MessageCircleQuestion, Paperclip, Plus, Square, Workflow, X, Bookmark, Search, AtSign, Slash, Check } from 'lucide-react'
import type { AgentMode, Attachment, ProviderId } from '@shared/types'
import { api } from '../api'
import { useSession, useStore, useWorkspace, type View } from '../store'
import { keyLabel } from '../lib/format'
import { Kbd } from './ui'
import { BranchChip } from './ProjectMenu'

export const MODES: { id: AgentMode; label: string; icon: React.ReactNode; hint: string }[] = [
  { id: 'ask', label: 'Ask', icon: <MessageCircleQuestion size={13} />, hint: 'Answer questions about the project. Never changes files.' },
  { id: 'agent', label: 'Agent', icon: <Bot size={13} />, hint: 'Works on the project autonomously and asks before risky steps.' },
  { id: 'plan', label: 'Plan', icon: <ClipboardList size={13} />, hint: 'Investigates, then proposes a plan for you to approve.' },
  { id: 'flow', label: 'Autopilot', icon: <Workflow size={13} />, hint: 'Plans a goal, completes it in steps, and verifies the result.' }
]


function ModelPicker() {
  const { mode, setMode, send, cancel, settings, caps, auth, loadModels, model, models, setModel, composerInsert, toast, setView, newSession, toggleTerminal } = useStore()
  useEffect(() => {
  for (const provider of Object.keys(caps ?? {}) as ProviderId[]) {
    const isLocal = provider === 'ollama'
    const isConnected = auth?.[provider]?.connected
    const needsKey = caps?.[provider]?.needsKey

    if (isLocal || !needsKey || isConnected) {
      void loadModels(provider)
    }
  }
}, [auth, caps, loadModels])
  const [open, setOpen] = useState(false)
  const [q, setQ] = useState('')
  const ref = useRef<HTMLDivElement>(null)

  const enabled = useMemo(
    () => caps
      ? (Object.keys(caps) as ProviderId[]).filter(
          p => !caps[p].needsKey || !!auth?.[p]?.connected
        )
      : [],
    [caps, auth]
  )

  useEffect(() => {
    if (!open) return
    enabled.forEach(p => void loadModels(p))
  }, [open, enabled, loadModels])

  useEffect(() => {
    if (!open) return

    const handleOutside = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false)
    }

    window.addEventListener('mousedown', handleOutside)
    return () => window.removeEventListener('mousedown', handleOutside)
  }, [open])

  const availableModels = enabled.flatMap(p =>
    (models[p]?.models || [])
      .filter(m =>
        m.available &&
        (m.access === 'free' || m.access === 'local')
      )
      .map(m => ({ provider: p, ...m }))
  )

  const selected = availableModels.find(
    m => m.provider === model?.provider && m.id === model?.model
  )

  const label = selected?.label || selected?.id || 'Select free model'

  return (
    <div className="picker" ref={ref}>
      <button
        className={`pill ${!selected ? 'pill-warn' : ''}`}
        onClick={() => setOpen(!open)}
        title={selected && caps ? caps[selected.provider].label : 'Choose an available free model'}
      >
        <Cpu size={13} />
        <span className="pill-text">{label}</span>
        <ChevronDown size={12} />
      </button>

      {open && (
        <div className="popover model-pop up">
          <div className="popover-search">
            <Search size={13} />
            <input
              autoFocus
              placeholder="Search free models"
              value={q}
              onChange={e => setQ(e.target.value)}
            />
          </div>

          <div className="popover-list">
            {enabled.map(p => {
              const meta = caps![p]
              const list = (models[p]?.models || []).filter(m =>
                m.available &&
                (m.access === 'free' || m.access === 'local') &&
                `${m.label || ''} ${m.id}`.toLowerCase().includes(q.toLowerCase())
              )

              return (
                <div key={p}>
                  {list.length > 0 && (
                    <>
                      <div className="popover-group">{meta.label}</div>

                      {list.map(m => (
                        <button
                          key={m.id}
                          className={`popover-item ${
                            model?.provider === p && model.model === m.id ? 'sel' : ''
                          }`}
                          onClick={() => {
                            setModel({ provider: p, model: m.id })
                            setOpen(false)
                            setQ('')
                          }}
                        >
                          <span>
                            {m.label && m.label !== m.id
                              ? <>{m.label}<span className="muted"> {m.id}</span></>
                              : m.id}
                          </span>
                          <span className="muted small">
                            {m.access === 'local' ? 'Local' : 'Free'}
                          </span>
                        </button>
                      ))}
                    </>
                  )}

                  {models[p]?.error && (
                    <div className="popover-empty err">{models[p]!.error}</div>
                  )}
                </div>
              )
            })}

            {availableModels.length === 0 && (
              <div className="popover-empty">
                No free models are currently available.
                <button
                  className="link"
                  onClick={() => {
                    setOpen(false)
                    setView('settings')
                  }}
                >
                  Open Models settings
                </button>
              </div>
            )}

            {availableModels.length > 0 &&
              !availableModels.some(m =>
                `${m.label || ''} ${m.id}`.toLowerCase().includes(q.toLowerCase())
              ) && (
                <div className="popover-empty">No matching free models.</div>
              )}
          </div>
        </div>
      )}
    </div>
  )
}

function ContextRing() {
  const session = useSession(); const n = session?.messages.length || 0; const running = useStore(s => (session ? s.running[session.id] : false))
  const [est, setEst] = useState<{ tokens: number; window: number } | null>(null)
  useEffect(() => { if (!session) return; const t = setTimeout(() => api.contextEstimate(session.id).then(setEst).catch(() => {}), running ? 1500 : 150); return () => clearTimeout(t) }, [session?.id, n, running])
  if (!est) return null
  const pct = Math.min(1, est.tokens / est.window), r = 8, c = 2 * Math.PI * r
  const k = (x: number) => (x >= 1000 ? `${(x / 1000).toFixed(x > 10000 ? 0 : 1)}k` : String(x))
  return <span className="ring" title={`Context: about ${k(est.tokens)} of ${k(est.window)} tokens (estimate). Older tool output is trimmed automatically when it fills up.`}><svg width="22" height="22" viewBox="0 0 22 22"><circle cx="11" cy="11" r={r} fill="none" stroke="var(--border-strong)" strokeWidth="2.2" /><circle cx="11" cy="11" r={r} fill="none" stroke={pct > 0.8 ? 'var(--amber)' : 'var(--accent)'} strokeWidth="2.2" strokeDasharray={`${pct * c} ${c}`} strokeLinecap="round" transform="rotate(-90 11 11)" /></svg><span>{Math.round(pct * 100)}%</span></span>
}

const IMG = /^image\/(png|jpe?g|gif|webp)$/
const readB64 = (f: File) => new Promise<string>((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1] || ''); r.onerror = rej; r.readAsDataURL(f) })


function useOutside(open: boolean, close: () => void) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => { if (!open) return; const h = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) close() }; window.addEventListener('mousedown', h); return () => window.removeEventListener('mousedown', h) }, [open])
  return ref
}

function ModePill() {
  const { mode, setMode, settings } = useStore(); const [open, setOpen] = useState(false); const ref = useOutside(open, () => setOpen(false))
  const cur = MODES.find(m => m.id === mode)!
  return (
    <div className="picker" ref={ref}>
      <button className={`mode-pill mode-${mode}`} onClick={() => setOpen(!open)} title={cur.hint}>{cur.icon}{cur.label}<ChevronDown size={11} /></button>
      {open && <div className="popover mode-pop up">{MODES.map(m => <button key={m.id} className={`popover-item mode-item ${m.id === mode ? 'sel' : ''}`} onClick={() => { setMode(m.id); setOpen(false) }}><span className={`mode-ico mode-${m.id}`}>{m.icon}</span><span className="mode-text"><b>{m.label}</b><small>{m.hint}</small></span>{m.id === mode && <Check size={13} />}</button>)}<div className="popover-note"><Kbd>{keyLabel(settings?.shortcuts.cycleMode || 'Shift+Tab')}</Kbd> cycles modes while typing</div></div>}
    </div>
  )
}

function PlusMenu({ onAttach, onMention, onSave, canSave }: { onAttach: () => void; onMention: () => void; onSave: () => void; canSave: boolean }) {
  const [open, setOpen] = useState(false); const ref = useOutside(open, () => setOpen(false))
  return (
    <div className="picker" ref={ref}>
      <button className="plus-btn" title="Add" aria-label="Add" onClick={() => setOpen(!open)}><Plus size={17} /></button>
      {open && <div className="popover plus-pop up">
        <button className="popover-item" onClick={() => { setOpen(false); onAttach() }}><Paperclip size={14} />Attach image or text file</button>
        <button className="popover-item" onClick={() => { setOpen(false); onMention() }}><AtSign size={14} />Reference a project file</button>
        <button className="popover-item" disabled={!canSave} onClick={() => { setOpen(false); onSave() }}><Bookmark size={14} />Save prompt as a task</button>
      </div>}
    </div>
  )
}

interface Cmd { id: string; label: string; hint: string; icon: React.ReactNode; run: () => void }

export function Composer() {
  const session = useSession(); const ws = useWorkspace()
  const { mode, setMode, send, cancel, settings, caps, model, models, composerInsert, toast, setView, newSession, toggleTerminal } = useStore()
  const running = useStore(s => (session ? !!s.running[session.id] : false))
  const [text, setText] = useState(''); const [mentions, setMentions] = useState<string[]>([]); const [atts, setAtts] = useState<Attachment[]>([])
  const [pop, setPop] = useState<{ q: string; start: number; items: string[]; idx: number } | null>(null); const [slash, setSlash] = useState<{ q: string; idx: number } | null>(null)
  const ta = useRef<HTMLTextAreaElement>(null); const file = useRef<HTMLInputElement>(null)
  const drafts = useRef(new Map<string, string>())
  const sid = session?.id
  const go = (v: View) => () => setView(v)
  const commands: Cmd[] = useMemo(() => [
    ...MODES.map(m => ({ id: m.id, label: `${m.label} mode`, hint: m.hint, icon: m.icon, run: () => setMode(m.id) })),
    { id: 'new', label: 'New session', hint: 'Start a fresh conversation', icon: <Plus size={13} />, run: () => void newSession() },
    { id: 'changes', label: 'Review changes', hint: 'ChangeLens and git', icon: <FileText size={13} />, run: go('changes') },
    { id: 'explorer', label: 'Open explorer', hint: 'Browse and search files', icon: <FolderOpen size={13} />, run: go('explorer') },
    { id: 'map', label: 'Context map', hint: 'How the project fits together', icon: <FileText size={13} />, run: go('map') },
    { id: 'health', label: 'Project health', hint: 'Diagnostics and security checks', icon: <FileText size={13} />, run: go('health') },
    { id: 'replay', label: 'Replay', hint: 'What agents did, step by step', icon: <FileText size={13} />, run: go('replay') },
    { id: 'memory', label: 'Project memory', hint: 'What NextC knows about this project', icon: <FileText size={13} />, run: go('memory') },
    { id: 'agents', label: 'Agents', hint: 'Assign work to specialised agents', icon: <Bot size={13} />, run: go('agents') },
    { id: 'terminal', label: 'Toggle terminal', hint: 'Run commands in the project', icon: <FileText size={13} />, run: () => toggleTerminal() },
    { id: 'settings', label: 'Settings', hint: 'Providers, models, permissions', icon: <FileText size={13} />, run: go('settings') }
  ], [])
  const slashItems = slash ? commands.filter(c => c.id.startsWith(slash.q.toLowerCase()) || c.label.toLowerCase().includes(slash.q.toLowerCase())).slice(0, 8) : []

  useEffect(() => { setText(drafts.current.get(sid || '') || ''); setMentions([]); setAtts([]) }, [sid])
  useEffect(() => { if (composerInsert) { setText(composerInsert.text); setTimeout(() => { ta.current?.focus(); ta.current?.setSelectionRange(composerInsert.text.length, composerInsert.text.length) }, 0) } }, [composerInsert?.n])
  useEffect(() => { const el = ta.current; if (el) { el.style.height = 'auto'; el.style.height = Math.min(220, el.scrollHeight) + 'px' } }, [text])
  const update = (v: string) => { setText(v); if (sid) drafts.current.set(sid, v) }

  const findMention = useCallback((v: string, caret: number) => { const m = /(?:^|\s)@([^\s@]*)$/.exec(v.slice(0, caret)); return m ? { q: m[1], start: caret - m[1].length - 1 } : null }, [])
  useEffect(() => {
    if (!pop || !ws) return
    let dead = false
    const t = setTimeout(() => api.searchFiles(ws.id, pop.q).then(items => { if (!dead) setPop(p => (p ? { ...p, items: items.slice(0, 8), idx: 0 } : p)) }).catch(() => {}), 80)
    return () => { dead = true; clearTimeout(t) }
  }, [pop?.q, ws?.id])

  const pick = (path: string) => {
    if (!pop) return
    const el = ta.current!; const caret = el.selectionStart
    const next = text.slice(0, pop.start) + '@' + path + ' ' + text.slice(caret)
    update(next); if (!mentions.includes(path)) setMentions([...mentions, path]); setPop(null)
    setTimeout(() => { el.focus(); const p = pop.start + path.length + 2; el.setSelectionRange(p, p) }, 0)
  }
  const addFiles = async (files: FileList | File[]) => {
    const out: Attachment[] = []
    for (const f of Array.from(files)) {
      if (f.size > 8_000_000) { toast(`${f.name} is larger than 8 MB`, 'error'); continue }
      const isImg = IMG.test(f.type)
      if (!isImg && !(f.type.startsWith('text/') || /\.(txt|md|json|ts|tsx|js|jsx|py|rs|go|java|css|html|yml|yaml|toml|csv|log|sql|sh)$/i.test(f.name))) { toast(`${f.name}: only images and text files can be attached`, 'error'); continue }
      out.push({ name: f.name || 'pasted-image.png', mediaType: f.type || 'text/plain', data: await readB64(f), kind: isImg ? 'image' : 'text' })
    }
    if (out.some(a => a.kind === 'image') && model && caps && !caps[model.provider].images) toast(`${caps[model.provider].label} may not accept images; the model could ignore them.`, 'info')
    setAtts(a => [...a, ...out])
  }
  const submit = () => {
  const t = text.trim()
  if ((!t && !atts.length) || running) return

  const selectedModel = model
    ? models[model.provider]?.models.find(m => m.id === model.model)
    : undefined

  if (
    !selectedModel ||
    selectedModel.available !== true ||
    (selectedModel.access !== 'free' && selectedModel.access !== 'local')
  ) {
    toast('Choose an available free or local model before sending.', 'error')
    return
  }

  const usedMentions = [
    ...new Set([
      ...mentions.filter(m => t.includes('@' + m)),
      ...[...t.matchAll(/(?:^|\s)@([^\s]+\.[\w]+)/g)].map(m => m[1])
    ])
  ]

  void send(t || 'See the attached file.', {
    mentions: usedMentions,
    attachments: atts
  })

  update('')
  setMentions([])
  setAtts([])
  setPop(null)
  setSlash(null)
}
  const runCmd = (c: Cmd) => { c.run(); update(''); setSlash(null); setTimeout(() => ta.current?.focus(), 0) }
  const saveTask = async () => { if (!ws || !text.trim()) return; await api.saveTask(ws.id, { title: text.trim().split('\n')[0].slice(0, 60), prompt: text.trim(), mode }); toast('Saved to this project’s saved tasks', 'ok'); useStore.setState(s => ({ filesTick: s.filesTick + 1 })) }
  const sc = settings?.shortcuts
  const placeholder = !session || session.messages.length === 0 ? 'Ask anything' : mode === 'plan' ? 'Describe what you want planned' : mode === 'flow' ? 'Describe a goal to complete' : 'Plan, build, / for commands, @ for context'

  return (
    <div className="composer-wrap" onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); if (e.dataTransfer.files.length) void addFiles(e.dataTransfer.files) }}>
      <div className="composer">
        {(mentions.length > 0 || atts.length > 0) && <div className="chips composer-chips">
          {mentions.filter(m => text.includes('@' + m)).map(m => <span key={m} className="chip"><FileText size={12} />{m}<button onClick={() => { setMentions(mentions.filter(x => x !== m)); update(text.replace('@' + m + ' ', '').replace('@' + m, '')) }} aria-label="Remove"><X size={11} /></button></span>)}
          {atts.map((a, i) => <span key={i} className="chip">{a.kind === 'image' ? <img src={`data:${a.mediaType};base64,${a.data}`} alt="" /> : <Paperclip size={12} />}{a.name}<button onClick={() => setAtts(atts.filter((_, j) => j !== i))} aria-label="Remove"><X size={11} /></button></span>)}
        </div>}
        <textarea id="composer" ref={ta} value={text} rows={1} placeholder={placeholder}
          onChange={e => {
            const v = e.target.value; update(v)
            const sm = /^\/(\w*)$/.exec(v); setSlash(sm ? { q: sm[1], idx: 0 } : null)
            const m = findMention(v, e.target.selectionStart); setPop(m ? { ...m, items: pop?.items || [], idx: 0 } : null)
          }}
          onPaste={e => { const f = Array.from(e.clipboardData.files); if (f.length) { e.preventDefault(); void addFiles(f) } }}
          onKeyDown={e => {
            if (slash && slashItems.length) { if (e.key === 'ArrowDown') { e.preventDefault(); setSlash({ ...slash, idx: (slash.idx + 1) % slashItems.length }); return } if (e.key === 'ArrowUp') { e.preventDefault(); setSlash({ ...slash, idx: (slash.idx + slashItems.length - 1) % slashItems.length }); return } if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); runCmd(slashItems[slash.idx]); return } }
            if (pop && pop.items.length) { if (e.key === 'ArrowDown') { e.preventDefault(); setPop({ ...pop, idx: (pop.idx + 1) % pop.items.length }); return } if (e.key === 'ArrowUp') { e.preventDefault(); setPop({ ...pop, idx: (pop.idx + pop.items.length - 1) % pop.items.length }); return } if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); pick(pop.items[pop.idx]); return } }
            if (e.key === 'Escape') { if (pop) setPop(null); else if (slash) setSlash(null); else if (running) void cancel(); return }
            if (e.key === 'Enter' && !e.shiftKey && !(e.nativeEvent as any).isComposing) { e.preventDefault(); submit() }
          }} />
        {pop && pop.items.length > 0 && <div className="popover mention-pop up">{pop.items.map((p, i) => <button key={p} className={`popover-item ${i === pop.idx ? 'sel' : ''}`} onMouseDown={e => { e.preventDefault(); pick(p) }}><FileText size={12} /><span>{p}</span></button>)}</div>}
        {slash && slashItems.length > 0 && <div className="popover mention-pop slash-pop up">{slashItems.map((c, i) => <button key={c.id} className={`popover-item ${i === slash.idx ? 'sel' : ''}`} onMouseDown={e => { e.preventDefault(); runCmd(c) }}><span className="slash-ico">{c.icon}</span><span className="slash-id">/{c.id}</span><span className="muted slash-hint">{c.hint}</span></button>)}</div>}
        <div className="composer-bar">
          <PlusMenu onAttach={() => file.current?.click()} onMention={() => { update(text + (text && !text.endsWith(' ') ? ' @' : '@')); setPop({ q: '', start: text.length + (text && !text.endsWith(' ') ? 1 : 0), items: [], idx: 0 }); ta.current?.focus() }} onSave={saveTask} canSave={!!text.trim()} />
          <ModePill />
          <ModelPicker />
          <span className="grow" />
          <ContextRing />
          <input ref={file} type="file" multiple hidden onChange={e => { if (e.target.files) void addFiles(e.target.files); e.target.value = '' }} />
          {running ? <button className="send stop" onClick={() => void cancel()} title={`Stop (${sc ? keyLabel(sc.stopRun) : 'Esc'})`}><Square size={12} fill="currentColor" /></button> : <button className="send" onClick={submit} disabled={!text.trim() && !atts.length} title="Send (Enter)"><ArrowUp size={17} /></button>}
        </div>
      </div>
      <div className="composer-under"><span className="under-item" title="Runs on this computer, inside the project folder"><Laptop size={13} />Local</span><span className="grow" /><BranchChip up /></div>
    </div>
  )
}
