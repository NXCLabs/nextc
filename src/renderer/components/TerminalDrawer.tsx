import React, { useEffect, useRef, useState } from 'react'
import { AlertCircle, Check, Circle, Square, Terminal as TermIcon, X } from 'lucide-react'
import { api } from '../api'
import { useStore } from '../store'
import { Spinner } from './ui'

export function TerminalDrawer() {
  const { wsId, sessionId, processes, toggleTerminal, toast } = useStore()
  const [sel, setSel] = useState<string | null>(null); const [out, setOut] = useState(''); const [cmd, setCmd] = useState('')
  const ref = useRef<HTMLPreElement>(null); const hist = useRef<string[]>([]); const hi = useRef(-1)
  const cur = processes.find(p => p.id === sel) || processes[0]
  useEffect(() => { if (cur && cur.id !== sel) setSel(cur.id) }, [cur?.id])
  useEffect(() => { if (!sel) { setOut(''); return } let live = true; api.processOutput(sel).then(t => live && setOut(t)); const off = api.on('process:output', e => { if (e.id === sel) setOut(o => (o + e.chunk).slice(-200000)) }); return () => { live = false; off() } }, [sel])
  useEffect(() => { const el = ref.current; if (el) el.scrollTop = el.scrollHeight }, [out])
  const run = async () => {
    const c = cmd.trim(); if (!c || !wsId) return
    hist.current.unshift(c); hi.current = -1; setCmd('')
    try { const p = await api.runUserCommand(wsId, c, sessionId || undefined); setSel(p.id); setOut('') } catch (e: any) { toast(e.message, 'error') }
  }
  return (
    <div className="terminal">
      <div className="terminal-head">
        <TermIcon size={13} /><span>Terminal</span>
        <div className="term-tabs">{processes.slice(0, 8).map(p => <button key={p.id} className={`term-tab ${p.id === cur?.id ? 'active' : ''}`} onClick={() => setSel(p.id)} title={p.command}>
          {p.running ? <Spinner size={14} /> : p.exitCode === 0
            ? <Check className="term-status-icon" size={14} strokeWidth={1.5} />
            : p.exitCode == null
              ? <Circle className="term-status-icon" size={14} strokeWidth={1.5} />
              : <AlertCircle className="term-status-icon" size={14} strokeWidth={1.5} />}
          <span>{p.command.slice(0, 26)}</span><span className="muted small">{p.origin === 'agent' ? 'agent' : p.origin === 'verify' ? 'check' : ''}</span>
        </button>)}</div>
        <span className="grow" />{cur?.running && <button className="icon-btn" title="Stop" onClick={() => void api.stopProcess(cur.id)}><Square size={12} fill="currentColor" /></button>}
        <button className="icon-btn" title="Close" onClick={toggleTerminal}><X size={14} /></button>
      </div>
      <pre className="term term-body" ref={ref}>{out || (cur ? (cur.running ? 'Running…' : '(no output)') : 'Commands you run here, and commands the agent runs, appear with their real output.\nOne command at a time; there is no interactive input (no TTY).')}</pre>
      <div className="term-input"><span className="prompt">$</span><input value={cmd} placeholder="Run a command in the project folder" onChange={e => setCmd(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') void run(); if (e.key === 'ArrowUp') { hi.current = Math.min(hi.current + 1, hist.current.length - 1); setCmd(hist.current[hi.current] || '') } if (e.key === 'ArrowDown') { hi.current = Math.max(hi.current - 1, -1); setCmd(hist.current[hi.current] || '') } }} /></div>
    </div>
  )
}
