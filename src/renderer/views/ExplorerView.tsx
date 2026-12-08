import React, { useEffect, useMemo, useRef, useState } from 'react'
import { ChevronDown, ChevronRight, ExternalLink, FileText, Folder, MessageSquarePlus, Search } from 'lucide-react'
import type { TreeEntry } from '@shared/types'
import { api } from '../api'
import { useStore, useWorkspace } from '../store'
import { Empty, IconBtn, Spinner, Tabs, ViewHeader, Btn } from '../components/ui'
import { highlight, langFor } from '../lib/highlight'
import { base, bytes, extOf } from '../lib/format'

function Node({ wsId, e, depth, sel, onOpen }: { wsId: string; e: TreeEntry; depth: number; sel: string | null; onOpen: (p: string) => void }) {
  const [open, setOpen] = useState(false); const [kids, setKids] = useState<TreeEntry[] | null>(null)
  const tick = useStore(s => s.filesTick)
  useEffect(() => { if (open) api.listDir(wsId, e.path).then(setKids).catch(() => setKids([])) }, [open, tick])
  return (
    <div>
      <button className={`tree-row ${sel === e.path ? 'sel' : ''}`} style={{ paddingLeft: 10 + depth * 14 }} onClick={() => (e.dir ? setOpen(!open) : onOpen(e.path))}>
        {e.dir ? (open ? <ChevronDown size={12} /> : <ChevronRight size={12} />) : <span className="tree-gap" />}
        {e.dir ? <Folder size={13} className="tree-folder" /> : <FileText size={13} className="tree-file" />}<span className="tree-name">{e.name}</span>
      </button>
      {open && (kids ? kids.map(k => <Node key={k.path} wsId={wsId} e={k} depth={depth + 1} sel={sel} onOpen={onOpen} />) : <div className="tree-load"><Spinner size={12} /></div>)}
    </div>
  )
}

function Viewer({ wsId, path, line }: { wsId: string; path: string; line?: number }) {
  const [doc, setDoc] = useState<{ text: string; binary: boolean; protected: boolean; size: number; truncated: boolean } | null>(null); const [err, setErr] = useState('')
  const insert = useStore(s => s.insertIntoComposer); const ref = useRef<HTMLDivElement>(null)
  useEffect(() => { setDoc(null); setErr(''); api.readFileForView(wsId, path).then(setDoc).catch(e => setErr(e.message)) }, [wsId, path])
  const lines = doc ? doc.text.split('\n').length : 0
  const html = useMemo(() => (doc && !doc.binary && lines < 6000 ? highlight(doc.text, doc.protected ? null : langFor(extOf(path) || base(path))) : null), [doc, path])
  useEffect(() => { if (doc && line && ref.current) { const el = ref.current.querySelector(`[data-ln="${line}"]`) as HTMLElement | null; el?.scrollIntoView({ block: 'center' }) } }, [doc, line])
  return (
    <div className="viewer">
      <div className="viewer-head"><span className="viewer-path">{path}</span>{doc && <span className="muted small">{bytes(doc.size)} · {lines} lines</span>}<span className="grow" />
        <Btn size="sm" icon={<MessageSquarePlus size={13} />} onClick={() => insert(`@${path} `)} title="Reference this file in the composer">Mention in chat</Btn>
        <IconBtn title="Show in file manager" onClick={() => void api.revealInOs(wsId, path)}><ExternalLink size={14} /></IconBtn></div>
      <div className="viewer-body" ref={ref}>
        {err && <div className="msg-error">{err}</div>}
        {!doc && !err && <div className="center"><Spinner /></div>}
        {doc?.binary && <Empty title="Binary file">{bytes(doc.size)}. Preview is not available.</Empty>}
        {doc && !doc.binary && (
          <div className="code-view">
            <div className="code-nums">{Array.from({ length: lines }, (_, i) => <div key={i} data-ln={i + 1} className={line === i + 1 ? 'hl' : ''}>{i + 1}</div>)}</div>
            <pre className="code-pre">{html !== null ? <code className="hljs" dangerouslySetInnerHTML={{ __html: html }} /> : <code>{doc.text}</code>}</pre>
          </div>
        )}
        {doc?.truncated && <div className="muted small pad">Showing the first 600 KB.</div>}
      </div>
    </div>
  )
}

export function ExplorerView() {
  const ws = useWorkspace(); const target = useStore(s => s.explorerTarget); const tick = useStore(s => s.filesTick)
  const [root, setRoot] = useState<TreeEntry[] | null>(null); const [sel, setSel] = useState<string | null>(null); const [line, setLine] = useState<number | undefined>()
  const [mode, setMode] = useState<'files' | 'content'>('files'); const [q, setQ] = useState(''); const [res, setRes] = useState<{ path: string; line?: number; text?: string }[] | null>(null)
  useEffect(() => { if (ws) api.listDir(ws.id, '').then(setRoot).catch(() => setRoot([])) }, [ws?.id, tick])
  useEffect(() => { if (target) { setSel(target.path); setLine(target.line) } }, [target])
  useEffect(() => {
    if (!ws || !q.trim()) { setRes(null); return }
    let dead = false
    const t = setTimeout(async () => { const r = mode === 'files' ? (await api.searchFiles(ws.id, q)).map(p => ({ path: p })) : await api.grepFiles(ws.id, q); if (!dead) setRes(r) }, 180)
    return () => { dead = true; clearTimeout(t) }
  }, [q, mode, ws?.id])
  if (!ws) return null
  return (
    <div className="split-view">
      <div className="explorer-side">
        <div className="side-search"><Search size={13} /><input id="explorer-search" placeholder={mode === 'files' ? 'Search files' : 'Search file contents'} value={q} onChange={e => setQ(e.target.value)} /></div>
        <Tabs value={mode} onChange={setMode} items={[{ id: 'files', label: 'Files' }, { id: 'content', label: 'Contents' }]} />
        <div className="tree">
          {res ? (res.length === 0 ? <div className="side-empty">No results</div> : res.map((r, i) => <button key={i} className={`tree-row result ${sel === r.path ? 'sel' : ''}`} onClick={() => { setSel(r.path); setLine(r.line) }}><FileText size={12} className="tree-file" /><span className="tree-name">{r.path}{r.line ? `:${r.line}` : ''}</span>{r.text && <span className="result-text">{r.text}</span>}</button>))
            : root ? root.map(e => <Node key={e.path} wsId={ws.id} e={e} depth={0} sel={sel} onOpen={p => { setSel(p); setLine(undefined) }} />) : <div className="tree-load"><Spinner size={12} /></div>}
        </div>
      </div>
      <div className="explorer-main">{sel ? <Viewer wsId={ws.id} path={sel} line={line} /> : <Empty icon={<FileText size={22} />} title="Select a file">Browse the tree or search by name or content. Protected files such as .env stay hidden.</Empty>}</div>
    </div>
  )
}
export const _v = ViewHeader
