export const bytes = (n: number) => (n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1048576).toFixed(1)} MB`)
export function ago(t: number): string {
  const s = Math.max(0, Math.round((Date.now() - t) / 1000))
  if (s < 45) return 'just now'
  if (s < 3600) return `${Math.round(s / 60)}m ago`
  if (s < 86400) return `${Math.round(s / 3600)}h ago`
  if (s < 86400 * 7) return `${Math.round(s / 86400)}d ago`
  return new Date(t).toLocaleDateString()
}
export const clock = (t: number) => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
export const dur = (ms: number) => (ms < 1000 ? `${ms} ms` : ms < 60000 ? `${(ms / 1000).toFixed(1)} s` : `${Math.floor(ms / 60000)}m ${Math.round((ms % 60000) / 1000)}s`)
export const base = (p: string) => p.slice(p.lastIndexOf('/') + 1)
export const dirname = (p: string) => (p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '')
export const extOf = (p: string) => { const b = base(p); const i = b.lastIndexOf('.'); return i > 0 ? b.slice(i + 1).toLowerCase() : '' }
export function parseContextParts(text: string): { kind: 'file' | 'attach'; name: string } | null {
  const m = /^<(mentioned_file path|attached_file name)="([^"]+)"/.exec(text); return m ? { kind: m[1].startsWith('mentioned') ? 'file' : 'attach', name: m[2] } : null
}
export const mod = typeof navigator !== 'undefined' && /Mac/.test(navigator.platform) ? '⌘' : 'Ctrl'
export function keyLabel(combo: string) { return combo.replace('Mod', mod).replace(/\+/g, ' + ') }
export function matchKey(e: KeyboardEvent, combo: string): boolean {
  const parts = combo.split('+'); const key = parts[parts.length - 1]
  const want = { mod: parts.includes('Mod'), shift: parts.includes('Shift'), alt: parts.includes('Alt') }
  if (want.mod !== (e.ctrlKey || e.metaKey) || want.shift !== e.shiftKey || want.alt !== e.altKey) return false
  return e.key.toLowerCase() === key.toLowerCase()
}
export function comboFromEvent(e: KeyboardEvent): string | null {
  if (['Control', 'Shift', 'Alt', 'Meta'].includes(e.key)) return null
  const p: string[] = []; if (e.ctrlKey || e.metaKey) p.push('Mod'); if (e.altKey) p.push('Alt'); if (e.shiftKey) p.push('Shift')
  p.push(e.key.length === 1 ? e.key.toUpperCase() : e.key); return p.join('+')
}
