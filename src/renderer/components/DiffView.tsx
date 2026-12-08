import React, { memo, useMemo, useState } from 'react'
import { diffLines } from 'diff'
import { highlight, langFor } from '../lib/highlight'
import { extOf } from '../lib/format'

interface Row { l?: { n: number; t: string }; r?: { n: number; t: string }; kind: 'ctx' | 'add' | 'del' | 'mod' | 'gap'; gap?: number; key: string }

function buildRows(before: string, after: string): Row[] {
  const parts = diffLines(before, after)
  const rows: Row[] = []
  let ln = 1, rn = 1
  const lines = (s: string) => { const a = s.split('\n'); if (a[a.length - 1] === '') a.pop(); return a }
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i]
    if (p.removed) {
      const next = parts[i + 1]
      if (next?.added) {
        const a = lines(p.value), b = lines(next.value); const n = Math.max(a.length, b.length)
        for (let k = 0; k < n; k++) rows.push({ kind: a[k] !== undefined && b[k] !== undefined ? 'mod' : a[k] !== undefined ? 'del' : 'add', l: a[k] !== undefined ? { n: ln++, t: a[k] } : undefined, r: b[k] !== undefined ? { n: rn++, t: b[k] } : undefined, key: `m${ln}-${rn}` })
        i++
      } else for (const t of lines(p.value)) rows.push({ kind: 'del', l: { n: ln++, t }, key: `d${ln}` })
    } else if (p.added) for (const t of lines(p.value)) rows.push({ kind: 'add', r: { n: rn++, t }, key: `a${rn}` })
    else for (const t of lines(p.value)) rows.push({ kind: 'ctx', l: { n: ln++, t }, r: { n: rn++, t }, key: `c${ln}` })
  }
  return rows
}
function collapse(rows: Row[], expanded: Set<string>, ctx = 3): Row[] {
  const out: Row[] = []
  let i = 0
  while (i < rows.length) {
    if (rows[i].kind !== 'ctx') { out.push(rows[i]); i++; continue }
    let j = i; while (j < rows.length && rows[j].kind === 'ctx') j++
    const len = j - i, atStart = i === 0, atEnd = j === rows.length
    const keep = (atStart ? 0 : ctx) + (atEnd ? 0 : ctx)
    if (len > keep + 4 && !expanded.has(rows[i].key)) {
      if (!atStart) out.push(...rows.slice(i, i + ctx))
      out.push({ kind: 'gap', gap: len - keep, key: rows[i].key })
      if (!atEnd) out.push(...rows.slice(j - ctx, j))
    } else out.push(...rows.slice(i, j))
    i = j
  }
  return out
}

const Line = ({ t, lang }: { t: string; lang: string | null }) => <span className="dl-text" dangerouslySetInnerHTML={{ __html: highlight(t, lang) || '&nbsp;' }} />

export const SplitDiff = memo(function SplitDiff({ before, after, path, mode = 'split', annotations }: { before: string; after: string; path: string; mode?: 'split' | 'unified'; annotations?: { line: number; note: string }[] }) {
  const [exp, setExp] = useState<Set<string>>(new Set())
  const rows = useMemo(() => buildRows(before, after), [before, after])
  const view = useMemo(() => collapse(rows, exp), [rows, exp])
  const lang = rows.length > 2500 ? null : langFor(extOf(path) || path)
  const ann = useMemo(() => { const m = new Map<number, string[]>(); for (const a of annotations || []) m.set(a.line, [...(m.get(a.line) || []), a.note]); return m }, [annotations])
  const note = (n?: number) => n && ann.get(n)?.map((t, i) => <div key={i} className="dl-note">{t}</div>)
  if (!rows.length) return <div className="diff-empty">Empty file</div>
  return (
    <div className={`diff diff-${mode}`}>
      {view.map(r => {
        if (r.kind === 'gap') return <button key={'g' + r.key} className="dl-gap" onClick={() => setExp(new Set(exp).add(r.key))}>⋯ {r.gap} unchanged lines</button>
        if (mode === 'unified') {
          if (r.kind === 'ctx') return <React.Fragment key={r.key}><div className="dl ctx"><span className="dl-n">{r.l!.n}</span><span className="dl-n">{r.r!.n}</span><span className="dl-sign"> </span><Line t={r.l!.t} lang={lang} /></div>{note(r.r!.n)}</React.Fragment>
          return <React.Fragment key={r.key}>
            {r.l && <div className="dl del"><span className="dl-n">{r.l.n}</span><span className="dl-n" /><span className="dl-sign">−</span><Line t={r.l.t} lang={lang} /></div>}
            {r.r && <><div className="dl add"><span className="dl-n" /><span className="dl-n">{r.r.n}</span><span className="dl-sign">+</span><Line t={r.r.t} lang={lang} /></div>{note(r.r.n)}</>}
          </React.Fragment>
        }
        return <React.Fragment key={r.key}>
          <div className={`dl-row ${r.kind}`}>
            <div className={`dl-side ${r.l ? (r.kind === 'ctx' ? '' : 'del') : 'blank'}`}><span className="dl-n">{r.l?.n}</span>{r.l && <Line t={r.l.t} lang={lang} />}</div>
            <div className={`dl-side ${r.r ? (r.kind === 'ctx' ? '' : 'add') : 'blank'}`}><span className="dl-n">{r.r?.n}</span>{r.r && <Line t={r.r.t} lang={lang} />}</div>
          </div>
          {note(r.r?.n)}
        </React.Fragment>
      })}
    </div>
  )
})

/** Render a unified patch string (as produced by the main process). */
export const PatchView = memo(function PatchView({ patch, path, max = 400 }: { patch: string; path: string; max?: number }) {
  const lang = langFor(extOf(path) || path)
  const rows: { k: 'add' | 'del' | 'ctx' | 'hunk'; l?: number; r?: number; t: string }[] = []
  let l = 0, r = 0
  for (const line of patch.split('\n')) {
    if (line.startsWith('@@')) { const m = /@@ -(\d+)(?:,\d+)? \+(\d+)/.exec(line); if (m) { l = +m[1]; r = +m[2] } rows.push({ k: 'hunk', t: line.replace(/@@ .*? @@\s*/, '') || '' }) }
    else if (line.startsWith('+++') || line.startsWith('---') || line.startsWith('\\') || line.startsWith('===') || line.startsWith('Index:')) continue
    else if (line.startsWith('+')) rows.push({ k: 'add', r: r++, t: line.slice(1) })
    else if (line.startsWith('-')) rows.push({ k: 'del', l: l++, t: line.slice(1) })
    else if (line.startsWith(' ')) rows.push({ k: 'ctx', l: l++, r: r++, t: line.slice(1) })
  }
  const [all, setAll] = useState(false)
  const shown = all ? rows : rows.slice(0, max)
  return (
    <div className="diff diff-unified">
      {shown.map((x, i) => x.k === 'hunk' ? <div key={i} className="dl-hunk">⋯ {x.t}</div> : <div key={i} className={`dl ${x.k}`}><span className="dl-n">{x.l ?? ''}</span><span className="dl-n">{x.r ?? ''}</span><span className="dl-sign">{x.k === 'add' ? '+' : x.k === 'del' ? '−' : ' '}</span><Line t={x.t} lang={lang} /></div>)}
      {rows.length > max && !all && <button className="dl-gap" onClick={() => setAll(true)}>Show {rows.length - max} more lines</button>}
    </div>
  )
})
