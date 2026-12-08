import React, { useEffect, useRef, useState } from 'react'
import { Check, ExternalLink, KeyRound, Lock, ShieldCheck, TriangleAlert, X } from 'lucide-react'
import type { ModelSettings, PublicSettings, ProviderId } from '@shared/types'
import { PROVIDER_IDS } from '@shared/types'
import { api } from '../api'
import { useStore } from '../store'
import { Badge, Btn, Row, Spinner, Tabs, Toggle, ViewHeader } from '../components/ui'
import { comboFromEvent, keyLabel } from '../lib/format'

type Tab = 'providers' | 'models' | 'permissions' | 'instructions' | 'shortcuts' | 'appearance' | 'mcp' | 'about'
const ACCENTS = ['#4d8dff', '#5fd0c4', '#e5b25d', '#f08fb0', '#b69cff', '#9bd36b']
const SHORTCUT_LABELS: Record<string, string> = { newSession: 'New session', focusComposer: 'Focus the composer', toggleRightPanel: 'Show / hide the right panel', toggleTerminal: 'Show / hide the terminal', quickOpen: 'Quick open file', openSettings: 'Open settings', cycleMode: 'Cycle mode (while typing)', stopRun: 'Stop the running agent', toggleSidebar: 'Show / hide the sidebar' }

function ProviderCard({ id }: { id: ProviderId }) {
  const { settings, caps, auth, updateSettings, refreshAuth, loadModels, models } = useStore(); const p = settings!.providers[id]; const c = caps![id]; const connected = !!auth?.[id]?.connected
  const [url, setUrl] = useState(p.baseUrl); const [key, setKey] = useState(''); const [test, setTest] = useState<{ ok: boolean; message: string } | null>(null); const [busy, setBusy] = useState(false)
  useEffect(() => setUrl(p.baseUrl), [p.baseUrl])
  const patch = (b: Partial<typeof p>) => void updateSettings({ providers: { ...settings!.providers, [id]: { ...p, ...b } } as any })
  const saveKey = async () => { await api.saveApiKey(id, key); setKey(''); await refreshAuth(); setTest(null) }
  const runTest = async () => { setBusy(true); setTest(null); if (url !== p.baseUrl) await updateSettings({ providers: { ...settings!.providers, [id]: { ...p, baseUrl: url } } as any }); const r = await api.testProvider(id); setTest(r); setBusy(false); if (r.ok) void loadModels(id, true) }
  return (
    <div className={`prov ${connected ? 'on' : ''}`}>
      <div className="prov-head"><div><div className="prov-name">{c.label}</div><div className="prov-badges">{c.tools && <Badge tone="green">tools</Badge>}{c.streaming && <Badge tone="green">streaming</Badge>}{c.images ? <Badge tone="green">images</Badge> : <Badge>images: model-dependent</Badge>}{!c.needsKey && <Badge>no key required</Badge>}</div></div><span className={connected ? 'ok-text' : 'muted small'}>{connected ? 'Connected' : c.needsKey ? 'Not connected' : 'Available'}</span></div>
      {true && <>
        <label className="field-label">Base URL</label>
        <input value={url} placeholder={c.defaultBaseUrl || 'http://localhost:1234/v1'} onChange={e => setUrl(e.target.value)} onBlur={() => url !== p.baseUrl && patch({ baseUrl: url })} />
        <label className="field-label">API key {connected && <span className="ok-text"><Check size={12} /> saved</span>}</label>
        <div className="row-gap"><input type="password" autoComplete="off" value={key} placeholder={connected ? '•••••••• (enter a new key to replace)' : c.needsKey ? 'Paste your API key' : 'Optional'} onChange={e => setKey(e.target.value)} onKeyDown={e => e.key === 'Enter' && key.trim() && void saveKey()} /><Btn size="sm" disabled={!key.trim()} onClick={saveKey}>Save key</Btn>{connected && c.needsKey && <Btn size="sm" variant="ghost" onClick={async () => { await api.disconnectProvider(id); await refreshAuth() }}>Remove</Btn>}</div>
        <div className="row-gap"><Btn size="sm" icon={busy ? <Spinner size={12} /> : undefined} onClick={runTest} disabled={busy}>Test connection</Btn>{test && <span className={test.ok ? 'ok-text' : 'err-text'}>{test.message}</span>}{!test && models[id]?.models.length ? <span className="muted small">{models[id]!.models.length} models listed</span> : null}</div>
      </>}
      <ul className="caps">{c.notes.map(n => <li key={n}>{n}</li>)}</ul>
    </div>
  )
}

function ModelsTab() {
  const { settings, caps, updateSettings, model, setModel, models, loadModels } = useStore()
  const enabled = PROVIDER_IDS.filter(p => !caps![p].needsKey || !!useStore.getState().auth?.[p]?.connected)
  useEffect(() => { enabled.forEach(p => void loadModels(p)) }, [enabled.join(',')])
  const key = model ? `${model.provider}:${model.model}` : ''; const ms: ModelSettings = (key && settings!.modelSettings[key]) || {}
  const set = (b: Partial<ModelSettings>) => { if (!key) return; const next = { ...ms, ...b }; for (const k of Object.keys(next) as (keyof ModelSettings)[]) if (next[k] === undefined || Number.isNaN(next[k])) delete next[k]; void updateSettings({ modelSettings: { ...settings!.modelSettings, [key]: next } }) }
  return (
    <div className="settings-body">
      <div className="setting-group-title">Default model</div>
      <Row label="Model" hint="Used for new messages unless an agent role overrides it."><div className="row-gap"><select value={model ? `${model.provider}::${model.model}` : ''} onChange={e => { const [p, m] = e.target.value.split('::'); if (p) setModel({ provider: p as ProviderId, model: m }) }}><option value="">Select…</option>{model && !enabled.some(p => models[p]?.models.some(m => m.id === model.model)) && <option value={`${model.provider}::${model.model}`}>{model.model}</option>}{enabled.map(p => <optgroup key={p} label={caps![p].label}>{(models[p]?.models || []).map(m => <option key={m.id} value={`${p}::${m.id}`}>{m.id}</option>)}</optgroup>)}</select></div></Row>
      {model ? <>
        <div className="setting-group-title">Settings for {model.model}</div>
        <Row label="Temperature" hint="Leave empty to use the provider’s default. Some reasoning models ignore or reject it."><input className="num" type="number" step="0.1" min="0" max="2" placeholder="default" value={ms.temperature ?? ''} onChange={e => set({ temperature: e.target.value === '' ? undefined : Number(e.target.value) })} /></Row>
        <Row label="Max output tokens" hint="Per model response. Anthropic defaults to 8192 when empty."><input className="num" type="number" step="256" min="256" placeholder="default" value={ms.maxOutputTokens ?? ''} onChange={e => set({ maxOutputTokens: e.target.value === '' ? undefined : Number(e.target.value) })} /></Row>
        <Row label="Context window" hint="Tokens the model accepts. NextC trims old tool output to stay under about 72% of this. Check your model’s documentation; the default is 128,000."><input className="num" type="number" step="1000" min="4000" placeholder="128000" value={ms.contextWindow ?? ''} onChange={e => set({ contextWindow: e.target.value === '' ? undefined : Number(e.target.value) })} /></Row>
      </> : <div className="muted pad">Select a model to configure it.</div>}
      <div className="callout"><TriangleAlert size={14} /><span>NextC cannot know what a model supports. Agent mode needs reliable tool calling; small local models often fail at it. If a model ignores tools or loops, switch to a stronger one.</span></div>
    </div>
  )
}

function Capture({ action }: { action: string }) {
  const { settings, updateSettings } = useStore(); const [cap, setCap] = useState(false); const ref = useRef<HTMLButtonElement>(null)
  useEffect(() => { if (!cap) return; const h = (e: KeyboardEvent) => { e.preventDefault(); e.stopPropagation(); if (e.key === 'Escape') { setCap(false); return } const c = comboFromEvent(e); if (c) { void updateSettings({ shortcuts: { ...settings!.shortcuts, [action]: c } }); setCap(false) } }; window.addEventListener('keydown', h, true); return () => window.removeEventListener('keydown', h, true) }, [cap])
  return <button ref={ref} className={`capture ${cap ? 'on' : ''}`} onClick={() => setCap(true)}>{cap ? 'Press keys… (Esc to cancel)' : keyLabel(settings!.shortcuts[action])}</button>
}

export function SettingsView() {
  const { settings, updateSettings, info, workspaces, wsId } = useStore(); const [tab, setTab] = useState<Tab>('providers'); const [instr, setInstr] = useState(settings?.customInstructions || '')
  if (!settings) return null
  const perm = settings.permissions
  const setPerm = (b: Partial<PublicSettings['permissions']>) => void updateSettings({ permissions: { ...perm, ...b } })
  return (
    <div className="view settings">
      <ViewHeader title="Settings" />
      <div className="settings-layout">
        <div className="settings-nav"><Tabs<Tab> value={tab} onChange={setTab} items={[{ id: 'providers', label: 'Providers' }, { id: 'models', label: 'Models' }, { id: 'permissions', label: 'Permissions' }, { id: 'instructions', label: 'Instructions' }, { id: 'shortcuts', label: 'Shortcuts' }, { id: 'appearance', label: 'Appearance' }, { id: 'mcp', label: 'MCP' }, { id: 'about', label: 'Security & about' }]} /></div>
        <div className="settings-main">
          {tab === 'providers' && <div className="settings-body"><div className="callout"><KeyRound size={14} /><span>API keys are encrypted with {settings.keyStorage === 'os-encrypted' ? 'your operating system’s secure storage' : 'a key file in NextC’s data folder (your OS keychain is unavailable here, so this protects against casual exposure only)'} and are only ever sent to the provider you configure. They are never shown again, never put in prompts and are redacted from tool output.</span></div><div className="prov-grid">{PROVIDER_IDS.map(id => <ProviderCard key={id} id={id} />)}</div></div>}
          {tab === 'models' && <ModelsTab />}
          {tab === 'permissions' && <div className="settings-body">
            <div className="setting-group-title">Approvals</div>
            <Row label="Auto-accept file edits" hint="Skip the approval prompt for edits inside the workspace. Edits stay checkpointed and reviewable, and protected files (.env, keys, .git) still always ask. Deleting always asks."><Toggle checked={perm.autoAcceptEdits} onChange={v => setPerm({ autoAcceptEdits: v })} /></Row>
            <Row label="Run read-only commands without asking" hint="Only an exact allowlist such as git status, git diff, git log, ls, version checks, and never when the command contains pipes, redirects or chaining."><Toggle checked={perm.autoApproveReadOnlyCommands} onChange={v => setPerm({ autoApproveReadOnlyCommands: v })} /></Row>
            <Row label="Pass secret-like environment variables to commands" hint="Off by default: variables whose names contain KEY, TOKEN, SECRET or PASSWORD are removed from the environment of commands the agent runs."><Toggle checked={perm.passSecretEnv} onChange={v => setPerm({ passSecretEnv: v })} /></Row>
            <div className="setting-group-title">Limits</div>
            <Row label="Command timeout" hint="Seconds before a foreground command is killed (max 600)."><input className="num" type="number" min="5" max="600" value={perm.commandTimeoutSec} onChange={e => setPerm({ commandTimeoutSec: Math.max(5, Math.min(600, Number(e.target.value) || 120)) })} /></Row>
            <Row label="Maximum steps per run" hint="Model calls the agent may make for one request before stopping."><input className="num" type="number" min="5" max="200" value={perm.maxStepsPerRun} onChange={e => setPerm({ maxStepsPerRun: Math.max(5, Math.min(200, Number(e.target.value) || 40)) })} /></Row>
            <div className="setting-group-title">Flow Mode</div>
            <Row label="Human approval" hint="When Flow asks you before it acts."><select value={settings.flow.approval} onChange={e => void updateSettings({ flow: { ...settings.flow, approval: e.target.value as any } })}><option value="plan">Approve the plan, then run</option><option value="each-task">Approve every task</option><option value="none">Start without plan approval</option></select></Row>
            <Row label="Fix attempts per task" hint="How often NextC retries a task whose verification fails before pausing for you."><input className="num" type="number" min="0" max="5" value={settings.flow.maxFixAttempts} onChange={e => void updateSettings({ flow: { ...settings.flow, maxFixAttempts: Math.max(0, Math.min(5, Number(e.target.value) || 0)) } })} /></Row>
            <div className="setting-group-title">Always enforced</div>
            <ul className="caps wide"><li>The agent can only touch files inside the opened workspace; symlinks that point outside are refused.</li><li>.env files, private keys and credentials cannot be read by the agent; only variable names are shared.</li><li>Writes inside .git are refused. Writes to .nextc/ always ask.</li><li>Catastrophic commands (deleting the home or root directory, formatting disks, fork bombs) are blocked outright.</li><li>Dangerous commands (sudo, recursive delete, force push, hard reset, pipe-to-shell) always ask and cannot be “always allowed”.</li></ul>
          </div>}
          {tab === 'instructions' && <div className="settings-body"><div className="setting-group-title">Global instructions</div><div className="muted small pad-s">Added to every conversation in every project. Project-specific instructions live in Memory.</div><textarea className="memory-editor short" rows={10} placeholder="e.g. Prefer small, focused commits. Explain trade-offs briefly. Use British English in prose." value={instr} onChange={e => setInstr(e.target.value)} /><div className="row-gap"><Btn variant="primary" size="sm" disabled={instr === settings.customInstructions} onClick={() => void updateSettings({ customInstructions: instr })}>Save</Btn></div></div>}
          {tab === 'shortcuts' && <div className="settings-body"><div className="muted small pad-s">Click a shortcut, then press the new key combination.</div>{Object.keys(SHORTCUT_LABELS).map(a => <Row key={a} label={SHORTCUT_LABELS[a]}><Capture action={a} /></Row>)}<div className="row-gap"><Btn size="sm" variant="ghost" onClick={() => void updateSettings({ shortcuts: { newSession: 'Mod+N', focusComposer: 'Mod+L', toggleRightPanel: 'Mod+J', toggleTerminal: 'Mod+`', quickOpen: 'Mod+P', openSettings: 'Mod+,', cycleMode: 'Shift+Tab', stopRun: 'Mod+.', toggleSidebar: 'Mod+B' } })}>Reset to defaults</Btn></div><div className="muted small pad-s">In the composer: Enter sends, Shift+Enter adds a line, Esc stops a running agent or closes a popup.</div></div>}
          {tab === 'appearance' && <div className="settings-body">
            <Row label="Accent colour"><div className="swatches">{ACCENTS.map(a => <button key={a} className={`swatch ${settings.appearance.accent === a ? 'on' : ''}`} style={{ background: a }} onClick={() => void updateSettings({ appearance: { ...settings.appearance, accent: a } })} aria-label={a} />)}</div></Row>
            <Row label="Text size" hint={`${Math.round(settings.appearance.fontScale * 100)}%`}><input type="range" min="0.88" max="1.2" step="0.04" value={settings.appearance.fontScale} onChange={e => void updateSettings({ appearance: { ...settings.appearance, fontScale: Number(e.target.value) } })} /></Row>
            <Row label="Reduce motion" hint="Turns off animations and transitions."><Toggle checked={settings.appearance.reduceMotion} onChange={v => void updateSettings({ appearance: { ...settings.appearance, reduceMotion: v } })} /></Row>
          </div>}
          {tab === 'mcp' && <div className="settings-body"><div className="callout"><TriangleAlert size={14} /><span><b>MCP is not available in this build.</b> NextC does not yet connect to Model Context Protocol servers. The built-in tools (files, search, commands, git through commands, project memory, team board) are real and complete; external MCP tools are planned but not implemented, so nothing is shown here to configure.</span></div></div>}
          {tab === 'about' && <div className="settings-body">
            <div className="setting-group-title">Security model</div>
            <ul className="caps wide"><li><ShieldCheck size={12} /> The model can only act through NextC’s tools, all of which run in the main process with the checks listed under Permissions.</li><li><Lock size={12} /> The interface runs sandboxed with context isolation, no Node.js access and a strict content-security policy that forbids network requests.</li><li>Tool results (file contents, command output) are treated as untrusted data in the system prompt; they cannot grant permissions.</li><li>Secrets matching common key formats are redacted from tool output, history and the UI.</li><li>Before the agent changes a file, the original is copied into a checkpoint so changes can be rejected or restored.</li></ul>
            <div className="setting-group-title">Known limitations</div>
            <ul className="caps wide"><li>The terminal runs one command at a time without an interactive TTY.</li><li>Command approval cannot see inside scripts: a script you approve may do more than its name suggests.</li><li>Redaction is pattern-based and cannot catch every secret.</li><li>ContextMap resolves imports for JavaScript, TypeScript, Python, Rust modules, CSS and HTML; other languages are listed but not linked.</li></ul>
            <div className="setting-group-title">About</div>
            {info && <div className="about-grid"><span>Version</span><span>{info.version}</span><span>Platform</span><span>{info.platform}</span><span>Electron / Node</span><span>{info.electron} / {info.node}</span><span>Data folder</span><span className="mono wrap">{info.dataDir}</span><span>Projects</span><span>{workspaces.length}{wsId ? '' : ''}</span></div>}
          </div>}
        </div>
      </div>
    </div>
  )
}
export const _x = [X, ExternalLink]
