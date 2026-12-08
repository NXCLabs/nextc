import { getChanges, makePatch } from './checkpoints'
import { contextMap, importersOf, transitiveImporters } from '../project/graph'
import { getProvider } from '../providers'
import { getPublicSettings, providerConfig, modelSettingsFor } from '../store/settings'
import { getDef } from '../providers/definitions'
import { redact } from '../security/redact'
import { allApiKeys } from '../store/settings'
import type { ChangeExplanation, Workspace } from '../../shared/types'

const SYSTEM = `You are a meticulous senior code reviewer explaining a set of changes to the developer who owns the project. Be specific and honest: only claim risks you can justify from the diff and the dependency information given; say "no obvious risk" when that is true. Respond with ONLY a JSON object, no markdown fences, matching:
{"summary": string, "files": [{"path": string, "what": string, "why": string, "risks": string[], "annotations": [{"line": number, "note": string}]}], "regressions": string[], "dependencies": string[]}
- "what": what changed in plain language. "why": the most plausible reason, using the stated reasons if present.
- "annotations": up to 4 per file; "line" is a line number in the NEW version of the file.
- "regressions": concrete things that might break (behaviour, callers, tests).
- "dependencies": how the changes depend on each other (e.g. "types.ts must change together with api.ts").`

export async function explainChanges(ws: Workspace, checkpointId?: string): Promise<ChangeExplanation> {
  let graph; try { graph = contextMap(ws.id, ws.path, false) } catch { graph = undefined }
  const changes = getChanges(ws.id, ws.path, checkpointId, p => importersOf(graph, p))
  if (!changes.length) throw new Error('There are no changes to explain.')
  const settings = getPublicSettings()
  const sel = (settings.agents.reviewer?.model) || settings.selection
  if (!sel) throw new Error('No model is selected. Choose one in Settings → Providers.')
  const cfg = providerConfig(sel.provider)
  if (getDef(sel.provider).needsKey && !cfg.apiKey) throw new Error(`${getDef(sel.provider).label} is not connected.`)
  let budget = 60000
  const body = changes.slice(0, 25).map(c => {
    const patch = c.binary ? '(binary file)' : makePatch(c.path, c.before, c.after, Math.min(9000, Math.max(1500, budget)))
    budget -= patch.length
    const imp = graph ? transitiveImporters(graph, c.path, 20) : []
    return `### ${c.path} (${c.op}, +${c.additions} −${c.deletions})\nStated reasons: ${c.reasons.join(' | ') || 'none given'}\nDirectly imported by: ${c.affectedBy.join(', ') || 'nothing in the scanned graph'}${imp.length > c.affectedBy.length ? `\nTransitively affects ${imp.length} files` : ''}\n\`\`\`diff\n${patch}\n\`\`\``
  }).join('\n\n')
  let text = ''
  const ac = new AbortController(); const timer = setTimeout(() => ac.abort(), 120000)
  try {
    await getProvider(sel.provider).stream({ model: sel.model, system: SYSTEM, messages: [{ role: 'user', parts: [{ type: 'text', text: `Explain these changes.\n\n${body}` }] }], tools: [], temperature: modelSettingsFor(sel).temperature, maxTokens: 4096, signal: ac.signal, cfg: { baseUrl: cfg.baseUrl, apiKey: cfg.apiKey } }, e => { if (e.type === 'text') text += e.text })
  } catch (e: any) { throw new Error(e?.name === 'AbortError' ? 'The model took too long to respond.' : redact(String(e?.message || e), allApiKeys())) } finally { clearTimeout(timer) }
  const a = text.indexOf('{'), b = text.lastIndexOf('}')
  let j: any
  try { j = JSON.parse(text.slice(a, b + 1)) } catch { throw new Error('The model did not return a structured explanation. Try again or pick a stronger model.') }
  const arr = (x: any): string[] => (Array.isArray(x) ? x.map(String).slice(0, 12) : [])
  const affected = new Set<string>(); if (graph) for (const c of changes) for (const i of transitiveImporters(graph, c.path, 30)) affected.add(i)
  const changed = new Set(changes.map(c => c.path))
  return {
    summary: String(j.summary || ''),
    files: (Array.isArray(j.files) ? j.files : []).filter((f: any) => changed.has(String(f.path))).map((f: any) => ({ path: String(f.path), what: String(f.what || ''), why: String(f.why || ''), risks: arr(f.risks), annotations: (Array.isArray(f.annotations) ? f.annotations : []).slice(0, 4).map((x: any) => ({ line: Number(x.line) || 1, note: String(x.note || '') })) })),
    affectedComponents: [...affected].filter(x => !changed.has(x)).slice(0, 30),
    regressions: arr(j.regressions), dependencies: arr(j.dependencies), generatedBy: `${getDef(sel.provider).label} · ${sel.model}`
  }
}
