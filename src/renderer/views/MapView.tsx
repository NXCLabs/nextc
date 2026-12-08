import React, { useEffect, useMemo, useRef, useState } from 'react'
import { RefreshCw, Search, X } from 'lucide-react'
import type { ContextMapData, MapNode } from '@shared/types'
import { api } from '../api'
import { useStore, useWorkspace } from '../store'
import { Btn, Empty, Spinner, ViewHeader } from '../components/ui'
import { base } from '../lib/format'

const LAYER_COLOR: Record<string, string> = { frontend: '#7aa2ff', backend: '#6fd3a4', shared: '#e6b565', config: '#9a9aa6', test: '#c58bff', docs: '#6d6d78', other: '#8a8a96' }
const LAYERS = ['frontend', 'backend', 'shared', 'config', 'test', 'docs', 'other'] as const

function hash(s: string) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) } return (h >>> 0) / 4294967295 }

function layout(nodes: MapNode[], edges: { from: string; to: string }[]) {
  const n = nodes.length; const idx = new Map(nodes.map((x, i) => [x.id, i])); const dirs = [...new Set(nodes.map(x => x.dir))]
  const px = new Float64Array(n), py = new Float64Array(n), vx = new Float64Array(n), vy = new Float64Array(n)
  nodes.forEach((x, i) => { const a = (dirs.indexOf(x.dir) / Math.max(1, dirs.length)) * Math.PI * 2, r = 260 + hash(x.id) * 120; px[i] = Math.cos(a) * r + (hash(x.id + 'x') - 0.5) * 140; py[i] = Math.sin(a) * r + (hash(x.id + 'y') - 0.5) * 140 })
  const links = edges.map(e => [idx.get(e.from)!, idx.get(e.to)!] as const).filter(l => l[0] !== undefined && l[1] !== undefined)
  const iters = n > 180 ? 220 : 320
  for (let it = 0; it < iters; it++) {
    const alpha = 1 - it / iters
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
      let dx = px[i] - px[j], dy = py[i] - py[j]; let d2 = dx * dx + dy * dy; if (d2 > 160000) continue; if (d2 < 1) { dx = hash(i + 'a') - 0.5; dy = hash(j + 'b') - 0.5; d2 = 1 }
      const f = (2600 * alpha) / d2, d = Math.sqrt(d2); vx[i] += (dx / d) * f; vy[i] += (dy / d) * f; vx[j] -= (dx / d) * f; vy[j] -= (dy / d) * f
    }
    for (const [a, b] of links) { const dx = px[b] - px[a], dy = py[b] - py[a], d = Math.sqrt(dx * dx + dy * dy) || 1, f = (d - 70) * 0.035; vx[a] += (dx / d) * f; vy[a] += (dy / d) * f; vx[b] -= (dx / d) * f; vy[b] -= (dy / d) * f }
    for (let i = 0; i < n; i++) { vx[i] -= px[i] * 0.004; vy[i] -= py[i] * 0.004; px[i] += vx[i] * 0.6; py[i] += vy[i] * 0.6; vx[i] *= 0.62; vy[i] *= 0.62 }
  }
  return nodes.map((x, i) => ({ id: x.id, x: px[i], y: py[i] }))
}

export function MapView() {
  const ws = useWorkspace()!; const openFile = useStore(s => s.openFile)
  const [data, setData] = useState<ContextMapData | null>(null); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false)
  const [q, setQ] = useState(''); const [hideTests, setHideTests] = useState(true); const [layers, setLayers] = useState<Set<string>>(new Set(LAYERS)); const [dir, setDir] = useState('')
  const [sel, setSel] = useState<string | null>(null); const [view, setView] = useState({ x: 0, y: 0, k: 0.8 }); const [pos, setPos] = useState<Map<string, { x: number; y: number }>>(new Map())
  const wrap = useRef<HTMLDivElement>(null); const drag = useRef<{ type: 'pan' | 'node'; id?: string; sx: number; sy: number; ox: number; oy: number } | null>(null)
  const load = async (refresh: boolean) => { setBusy(true); setErr(''); try { setData(await api.getContextMap(ws.id, refresh)) } catch (e: any) { setErr(e.message) } finally { setBusy(false) } }
  useEffect(() => { void load(false) }, [ws.id])
  const topDirs = useMemo(() => [...new Set((data?.nodes || []).map(n => n.id.split('/')[0]).filter(x => data?.nodes.some(n => n.id.startsWith(x + '/'))))].sort(), [data])
  const { nodes, edges, shownLimit } = useMemo(() => {
    if (!data) return { nodes: [] as MapNode[], edges: [] as ContextMapData['edges'], shownLimit: false }
    const ql = q.trim().toLowerCase()
    let ns = data.nodes.filter(n => layers.has(n.layer) && !(hideTests && n.layer === 'test') && (!dir || n.id.startsWith(dir + '/')) && (!ql || n.id.toLowerCase().includes(ql)))
    ns = ns.filter(n => n.layer !== 'docs' || ql)
    const deg = (n: MapNode) => n.importedBy.length + n.imports.filter(i => i.to).length
    let limited = false
    if (ns.length > 260) { ns = [...ns].sort((a, b) => deg(b) - deg(a)).slice(0, 260); limited = true }
    const set = new Set(ns.map(n => n.id))
    const es = data.edges.filter(e => set.has(e.from) && set.has(e.to))
    const connected = new Set(es.flatMap(e => [e.from, e.to]))
    const final = ns.filter(n => connected.has(n.id) || ql || ns.length < 60)
    return { nodes: final, edges: es, shownLimit: limited }
  }, [data, q, hideTests, layers, dir])
  useEffect(() => { if (nodes.length) setPos(new Map(layout(nodes, edges).map(p => [p.id, { x: p.x, y: p.y }]))); else setPos(new Map()) }, [nodes, edges])
  useEffect(() => { const w = wrap.current; if (w && pos.size) { const xs = [...pos.values()].map(p => p.x), ys = [...pos.values()].map(p => p.y); const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cy = (Math.min(...ys) + Math.max(...ys)) / 2; const k = Math.min(2.4, Math.min(w.clientWidth / (Math.max(...xs) - Math.min(...xs) + 140), w.clientHeight / (Math.max(...ys) - Math.min(...ys) + 140))); setView({ k, x: w.clientWidth / 2 - cx * k, y: w.clientHeight / 2 - cy * k }) } }, [pos.size, dir])
  const byId = useMemo(() => new Map((data?.nodes || []).map(n => [n.id, n])), [data])
  const selNode = sel ? byId.get(sel) : null
  const near = useMemo(() => { if (!sel) return null; const s = new Set([sel]); for (const e of edges) { if (e.from === sel) s.add(e.to); if (e.to === sel) s.add(e.from) } return s }, [sel, edges])
  const toWorld = (cx: number, cy: number) => { const r = wrap.current!.getBoundingClientRect(); return { x: (cx - r.left - view.x) / view.k, y: (cy - r.top - view.y) / view.k } }
  const onWheel = (e: React.WheelEvent) => { const r = wrap.current!.getBoundingClientRect(); const k = Math.min(3, Math.max(0.15, view.k * (e.deltaY < 0 ? 1.12 : 0.89))); const mx = e.clientX - r.left, my = e.clientY - r.top; setView({ k, x: mx - ((mx - view.x) / view.k) * k, y: my - ((my - view.y) / view.k) * k }) }
  const onMove = (e: React.PointerEvent) => { const d = drag.current; if (!d) return; if (d.type === 'pan') setView(v => ({ ...v, x: d.ox + e.clientX - d.sx, y: d.oy + e.clientY - d.sy })); else if (d.id) { const w = toWorld(e.clientX, e.clientY); setPos(p => new Map(p).set(d.id!, w)) } }
  const stats = data?.stats
  return (
    <div className="view">
      <ViewHeader title="Context map" sub={stats ? `${stats.sourceFiles} source files · ${stats.lines.toLocaleString()} lines${data!.frameworks.length ? ' · ' + data!.frameworks.slice(0, 5).join(', ') : ''}` : 'How the project fits together'}><Btn size="sm" icon={busy ? <Spinner size={13} /> : <RefreshCw size={13} />} onClick={() => void load(true)} disabled={busy}>Rescan</Btn></ViewHeader>
      <div className="map-bar">
        <div className="side-search"><Search size={13} /><input placeholder="Filter files" value={q} onChange={e => setQ(e.target.value)} /></div>
        <select value={dir} onChange={e => setDir(e.target.value)}><option value="">All folders</option>{topDirs.map(d => <option key={d} value={d}>{d}/</option>)}</select>
        <div className="layer-chips">{LAYERS.filter(l => l !== 'docs').map(l => <button key={l} className={`layer-chip ${layers.has(l) ? 'on' : ''}`} onClick={() => { const s = new Set(layers); s.has(l) ? s.delete(l) : s.add(l); setLayers(s) }}><span style={{ background: LAYER_COLOR[l] }} />{l}</button>)}</div>
        <label className="check"><input type="checkbox" checked={hideTests} onChange={e => setHideTests(e.target.checked)} />Hide tests</label>
        <div className="legend"><span><i className="l-imp" />import</span><span><i className="l-http" />HTTP</span><span><i className="l-ipc" />IPC</span></div>
      </div>
      <div className="map-layout">
        <div className="map-canvas" ref={wrap} onWheel={onWheel} onPointerDown={e => { if (e.target === e.currentTarget || (e.target as Element).tagName === 'svg') { drag.current = { type: 'pan', sx: e.clientX, sy: e.clientY, ox: view.x, oy: view.y }; (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId) } }} onPointerMove={onMove} onPointerUp={() => (drag.current = null)} onClick={e => { if ((e.target as Element).tagName === 'svg') setSel(null) }}>
          {!data && !err && <div className="center"><Spinner /> Scanning project…</div>}
          {err && <div className="msg-error">{err}</div>}
          {data && nodes.length === 0 && <Empty title="No files to show">Adjust the filters. The graph is built from imports found in JavaScript, TypeScript, Python, Rust, CSS and HTML sources.</Empty>}
          {pos.size > 0 && <svg width="100%" height="100%"><g transform={`translate(${view.x} ${view.y}) scale(${view.k})`}>
            {edges.map((e, i) => { const a = pos.get(e.from), b = pos.get(e.to); if (!a || !b) return null; const dim = near && !(near.has(e.from) && near.has(e.to) && (e.from === sel || e.to === sel)); return <line key={i} className={`edge edge-${e.kind} ${dim ? 'dim' : ''} ${!dim && near ? 'hot' : ''}`} x1={a.x} y1={a.y} x2={b.x} y2={b.y} /> })}
            {nodes.map(n => { const p = pos.get(n.id); if (!p) return null; const r = Math.max(4, Math.min(15, 3 + Math.sqrt(n.lines) * 0.55)); const dim = near && !near.has(n.id); const showLabel = view.k > 0.9 || n.id === sel || (near?.has(n.id) && view.k > 0.5)
              return <g key={n.id} className={`gnode ${dim ? 'dim' : ''} ${n.id === sel ? 'sel' : ''}`} transform={`translate(${p.x} ${p.y})`} onPointerDown={e => { e.stopPropagation(); drag.current = { type: 'node', id: n.id, sx: e.clientX, sy: e.clientY, ox: 0, oy: 0 }; wrap.current!.setPointerCapture(e.pointerId) }} onClick={e => { e.stopPropagation(); setSel(n.id) }}>
                <circle r={r} fill={LAYER_COLOR[n.layer]} /><title>{n.id}</title>{showLabel && <text y={r + 11} textAnchor="middle">{base(n.id)}</text>}</g> })}
          </g></svg>}
          {shownLimit && <div className="map-note">Showing the 260 most connected files. Filter by folder to see others.</div>}
          <div className="map-hint">Scroll to zoom · drag to pan · drag a node to move it · click to inspect</div>
        </div>
        <div className="map-side">
          {selNode ? <>
            <div className="map-side-head"><div><div className="map-file">{base(selNode.id)}</div><div className="muted small">{selNode.id}</div></div><button className="icon-btn" onClick={() => setSel(null)}><X size={14} /></button></div>
            <div className="chips"><span className="chip layer-tag"><span className="dotc" style={{ background: LAYER_COLOR[selNode.layer] }} />{selNode.layer}</span><span className="chip">{selNode.lang}</span><span className="chip">{selNode.lines} lines</span></div>
            <Btn size="sm" onClick={() => openFile(selNode.id)}>Open in Explorer</Btn>
            {selNode.exports.length > 0 && <Section title={`Exports (${selNode.exports.length})`}><div className="chips">{selNode.exports.slice(0, 24).map(e => <span key={e} className="chip mono">{e}</span>)}</div></Section>}
            {selNode.functions.length > 0 && <Section title="Functions & classes">{selNode.functions.slice(0, 20).map(f => <button key={f.name + f.line} className="link-row" onClick={() => openFile(selNode.id, f.line)}><span className="mono">{f.name}</span><span className="muted small">:{f.line}</span></button>)}</Section>}
            <Section title={`Imports (${selNode.imports.length})`}>{selNode.imports.filter(i => i.to).map(i => <button key={i.spec} className="link-row" onClick={() => setSel(i.to!)}><span className="mono">{i.to}</span></button>)}<div className="chips">{selNode.imports.filter(i => i.kind === 'package').slice(0, 14).map(i => <span key={i.spec} className="chip mono">{i.spec}</span>)}</div>{selNode.imports.filter(i => i.kind === 'unresolved').map(i => <div key={i.spec} className="link-row bad mono">✕ {i.spec} (unresolved)</div>)}</Section>
            <Section title={`Imported by (${selNode.importedBy.length})`}>{selNode.importedBy.slice(0, 30).map(i => <button key={i} className="link-row" onClick={() => setSel(i)}><span className="mono">{i}</span></button>)}</Section>
            {edges.filter(e => e.kind !== 'import' && (e.from === selNode.id || e.to === selNode.id)).length > 0 && <Section title="Frontend ↔ backend links">{edges.filter(e => e.kind !== 'import' && (e.from === selNode.id || e.to === selNode.id)).map((e, i) => <button key={i} className="link-row" onClick={() => setSel(e.from === selNode.id ? e.to : e.from)}><span className="badge badge-accent">{e.kind}</span><span className="mono">{e.label}</span></button>)}</Section>}
          </> : data ? <>
            <div className="right-title">Overview</div>
            <Section title="Languages">{Object.entries(data.stats.languages).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([l, n]) => <div key={l} className="kv"><span>{l}</span><span className="muted">{n}</span></div>)}</Section>
            <Section title="Most used packages">{data.packages.slice(0, 12).map(p => <div key={p.name} className="kv"><span className="mono">{p.name}</span><span className="muted">{p.count}</span></div>)}</Section>
            <Section title="Most depended-on files">{[...data.nodes].sort((a, b) => b.importedBy.length - a.importedBy.length).slice(0, 8).filter(n => n.importedBy.length).map(n => <button key={n.id} className="link-row" onClick={() => setSel(n.id)}><span className="mono">{n.id}</span><span className="muted small">{n.importedBy.length}</span></button>)}</Section>
            <Section title="Cross-layer links">{data.edges.filter(e => e.kind !== 'import').length === 0 ? <div className="muted small">No HTTP routes or IPC channels matched. NextC matches fetch/axios URLs to Express/Fastify/Next/Flask routes and ipcMain/ipcRenderer channels by name.</div> : data.edges.filter(e => e.kind !== 'import').slice(0, 10).map((e, i) => <div key={i} className="kv"><span className="mono">{e.label}</span><span className="muted small">{e.kind}</span></div>)}</Section>
          </> : null}
        </div>
      </div>
    </div>
  )
}
const Section = ({ title, children }: { title: string; children: React.ReactNode }) => <div className="side-section"><div className="right-subtitle">{title}</div>{children}</div>
