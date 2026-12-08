import React, { useEffect, useState } from 'react'
import { AlertTriangle, Check, ChevronRight, CircleSlash, Play, RefreshCw, Wand2 } from 'lucide-react'
import type { HealthFinding, HealthReport, Severity } from '@shared/types'
import { api } from '../api'
import { useStore, useWorkspace } from '../store'
import { Badge, Btn, Spinner, ViewHeader } from '../components/ui'
import { ago, dur } from '../lib/format'

const SEV: Severity[] = ['critical', 'high', 'medium', 'low']
const TONE: Record<Severity, 'red' | 'amber' | 'neutral' | 'accent' | 'green'> = { critical: 'red', high: 'red', medium: 'amber', low: 'neutral', info: 'neutral' }
const CAT: Record<string, string> = { imports: 'Imports', dependencies: 'Dependencies', build: 'Build', types: 'Types', security: 'Security', duplication: 'Duplication', performance: 'Performance' }

function Finding({ f }: { f: HealthFinding }) {
  const [open, setOpen] = useState(f.severity === 'critical'); const { openFile, insertIntoComposer, setMode } = useStore()
  const fixPrompt = `Fix this project health issue: ${f.title}${f.file ? ` (${f.file}${f.line ? ':' + f.line : ''})` : ''}.\n\n${f.detail}${f.fix ? `\nSuggested direction: ${f.fix}` : ''}\n\nMake the change, then verify it.`
  return (
    <div className={`finding sev-${f.severity}`}>
      <button className="finding-head" onClick={() => setOpen(!open)}><ChevronRight size={13} className={`chev ${open ? 'open' : ''}`} /><Badge tone={TONE[f.severity]}>{f.severity}</Badge><span className="finding-title">{f.title}</span><span className="muted small">{CAT[f.category]}</span>{f.heuristic && <span className="muted small" title="Pattern-based; may include false positives">heuristic</span>}</button>
      {open && <div className="finding-body">
        <div className="finding-detail">{f.detail}</div>
        {f.file && <button className="link" onClick={() => openFile(f.file!, f.line)}>{f.file}{f.line ? `:${f.line}` : ''}</button>}
        {f.locations && f.locations.length > 1 && <div className="chips">{f.locations.slice(0, 10).map((l, i) => <button key={i} className="chip" onClick={() => openFile(l.file, l.line || undefined)}>{l.file}{l.line ? `:${l.line}` : ''}</button>)}</div>}
        {f.fix && <div className="finding-fix"><Check size={12} /> {f.fix}</div>}
        <div><Btn size="sm" icon={<Wand2 size={13} />} onClick={() => { setMode('agent'); insertIntoComposer(fixPrompt) }}>Ask NextC to fix this</Btn></div>
      </div>}
    </div>
  )
}

export function HealthView() {
  const ws = useWorkspace()!; const [rep, setRep] = useState<HealthReport | null>(null); const [busy, setBusy] = useState(false); const [err, setErr] = useState(''); const [sev, setSev] = useState<Severity | null>(null); const [cat, setCat] = useState<string | null>(null)
  const run = async (checks: boolean) => { setBusy(true); setErr(''); try { setRep(await api.runHealth(ws.id, checks)) } catch (e: any) { setErr(e.message) } finally { setBusy(false) } }
  useEffect(() => { void run(false) }, [ws.id])
  const list = rep?.findings.filter(f => (!sev || f.severity === sev) && (!cat || f.category === cat)) || []
  const count = (s: Severity) => rep?.findings.filter(f => f.severity === s).length || 0
  const cats = [...new Set(rep?.findings.map(f => f.category))]
  const tone = !rep ? '' : rep.score >= 85 ? 'good' : rep.score >= 60 ? 'ok' : 'bad'
  return (
    <div className="view">
      <ViewHeader title="Project health" sub={rep ? `Scanned ${ago(rep.ranAt)} · static analysis of ${ws.name}` : 'Analysing…'}>
        <Btn size="sm" icon={busy ? <Spinner size={13} /> : <RefreshCw size={13} />} disabled={busy} onClick={() => void run(false)}>Re-scan</Btn>
        <Btn size="sm" variant="primary" icon={<Play size={13} />} disabled={busy} onClick={() => void run(true)} title="Runs your project’s type-check and build commands">Run build & type checks</Btn>
      </ViewHeader>
      {err && <div className="msg-error">{err}</div>}
      {!rep && !err && <div className="center"><Spinner /> Scanning imports, dependencies, secrets and duplication…</div>}
      {rep && <div className="health">
        <div className="health-top">
          <div className={`score score-${tone}`}><div className="score-n">{rep.score}</div><div className="score-l">health score</div></div>
          <div className="sev-row">{SEV.map(s => <button key={s} className={`sev-card sev-${s} ${sev === s ? 'on' : ''}`} onClick={() => setSev(sev === s ? null : s)}><span className="sev-n">{count(s)}</span><span>{s}</span></button>)}</div>
        </div>
        <div className="checks">{rep.checksRun.map(c => <div key={c.name} className={`check-row ck-${c.status}`}>{c.status === 'ok' ? <Check size={13} /> : c.status === 'failed' ? <AlertTriangle size={13} /> : <CircleSlash size={13} />}<b>{c.name}</b>{c.command && <code>{c.command}</code>}<span className="muted small">{c.status === 'ok' ? `passed${c.ms ? ' in ' + dur(c.ms) : ''}` : c.status === 'failed' ? 'failed' : 'skipped'}{c.note ? ' · ' + c.note : ''}</span></div>)}</div>
        <div className="cat-row"><button className={`layer-chip ${cat === null ? 'on' : ''}`} onClick={() => setCat(null)}>All</button>{cats.map(c => <button key={c} className={`layer-chip ${cat === c ? 'on' : ''}`} onClick={() => setCat(cat === c ? null : c)}>{CAT[c]}<span className="tab-count">{rep.findings.filter(f => f.category === c).length}</span></button>)}</div>
        <div className="findings">{list.length === 0 ? <div className="empty-ok"><Check size={18} />{rep.findings.length ? 'No findings match these filters.' : 'No problems found by the checks that ran.'}</div> : list.map(f => <Finding key={f.id} f={f} />)}</div>
        <div className="muted small pad">Findings marked “heuristic” come from pattern matching and can include false positives. Security checks never display secret values.</div>
      </div>}
    </div>
  )
}
