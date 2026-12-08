import React, { useEffect, useState } from 'react'
import { Brain, Eye, KeyRound, RefreshCw, ShieldCheck, FileText } from 'lucide-react'
import type { MemoryDoc } from '@shared/types'
import { api } from '../api'
import { useStore, useWorkspace } from '../store'
import { Btn, Spinner, Tabs, ViewHeader, Toggle, Row } from '../components/ui'
import { Markdown } from '../components/Markdown'

export function MemoryView() {
  const ws = useWorkspace()!; const { toast, refreshWorkspaces } = useStore()
  const [doc, setDoc] = useState<MemoryDoc | null>(null); const [mem, setMem] = useState(''); const [instr, setInstr] = useState(''); const [tab, setTab] = useState<'memory' | 'instructions'>('memory'); const [preview, setPreview] = useState(false); const [dirty, setDirty] = useState(false)
  const load = async (refresh = false) => { const d = refresh ? await api.refreshMemory(ws.id) : await api.getMemory(ws.id); setDoc(d); setMem(d.text); setInstr(d.instructions); setDirty(false) }
  useEffect(() => { void load() }, [ws.id])
  if (!doc) return <div className="center"><Spinner /></div>
  const save = async () => { if (tab === 'memory') await api.saveMemory(ws.id, mem); else await api.saveInstructions(ws.id, instr); setDirty(false); toast('Saved', 'ok'); await load() }
  return (
    <div className="view">
      <ViewHeader title="Project memory" sub="What NextC knows about this project. It is plain Markdown inside your project, so you can read, edit and version it.">
        <Btn size="sm" icon={<RefreshCw size={13} />} onClick={() => void load(true)} title="Re-detect frameworks, scripts, conventions and structure">Refresh auto-detected facts</Btn>
      </ViewHeader>
      <div className="memory">
        <div className="memory-main">
          <div className="memory-bar"><Tabs value={tab} onChange={t => { setTab(t); setPreview(false) }} items={[{ id: 'memory', label: 'Memory' }, { id: 'instructions', label: 'Instructions' }]} /><span className="grow" /><Btn size="sm" variant="ghost" icon={<Eye size={13} />} onClick={() => setPreview(!preview)}>{preview ? 'Edit' : 'Preview'}</Btn><Btn size="sm" variant="primary" disabled={!dirty} onClick={save}>Save</Btn></div>
          <div className="muted small pad-s">{tab === 'memory' ? <>Stored in <code>{doc.path}</code>. NextC rewrites only the auto-generated block; the agent appends notes under “Notes & decisions” when something is worth remembering. {doc.exists ? '' : 'Nothing is saved yet: it is created on the first agent run, or press Refresh.'}</> : <>Stored in <code>{doc.instructionsPath}</code>. Instructions for the agent in this project (conventions, commands, things to avoid). {doc.trusted ? '' : 'Ignored until the workspace is trusted.'}</>}</div>
          {preview ? <div className="memory-preview"><Markdown text={(tab === 'memory' ? mem : instr) || '*Empty*'} /></div> : <textarea className="memory-editor" spellCheck={false} value={tab === 'memory' ? mem : instr} placeholder={tab === 'memory' ? 'Project memory is empty. Press “Refresh auto-detected facts” to generate it.' : 'e.g. Use pnpm. Never edit generated files in /gen. Tests live next to source files.'} onChange={e => { tab === 'memory' ? setMem(e.target.value) : setInstr(e.target.value); setDirty(true) }} />}
        </div>
        <div className="memory-side">
          <div className="side-section"><div className="right-subtitle">Trust</div><Row label="Trust this workspace" hint="When on, instruction files in the repository (AGENTS.md, NEXTC.md, .nextc/instructions.md) are given to the agent. Leave off for code you did not write."><Toggle checked={doc.trusted} onChange={async v => { await api.setWorkspaceTrust(ws.id, v); await refreshWorkspaces(); setDoc({ ...doc, trusted: v }) }} /></Row></div>
          <div className="side-section"><div className="right-subtitle"><KeyRound size={12} /> Environment variables</div>
            <div className="muted small">Names only. Values in .env files are never shown to the model, the UI or logs.</div>
            {doc.envNames.length === 0 ? <div className="side-empty">No .env files found.</div> : doc.envNames.map(e => <div key={e.file} className="env-file"><div className="env-name"><FileText size={12} />{e.file}</div><div className="chips">{e.names.map(n => <span key={n} className="chip mono">{n}</span>)}{!e.names.length && <span className="muted small">no variables</span>}</div></div>)}</div>
          <div className="side-section"><div className="right-subtitle"><ShieldCheck size={12} /> How memory is used</div><div className="muted small">Memory is added to the agent’s context on every turn (first 7,000 characters) and can be read in full with a tool. It is never sent anywhere except to the model provider you chose, along with the rest of the conversation.</div></div>
        </div>
      </div>
    </div>
  )
}
export const _b = Brain
