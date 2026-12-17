import React, { useEffect, useRef, useState } from 'react'
import { Check, ExternalLink, KeyRound, Lock, ShieldCheck, TriangleAlert, X, Plug, Plus, Trash2 } from 'lucide-react'
import type { McpServerConfig, ModelSettings, PublicSettings, ProviderId } from '@shared/types'
import { PROVIDER_IDS } from '@shared/types'
import { api } from '../api'
import { useStore } from '../store'
import { Badge, Btn, Row, Spinner, Tabs, Toggle, ViewHeader } from '../components/ui'
import { comboFromEvent, keyLabel } from '../lib/format'

type Tab = 'providers' | 'models' | 'permissions' | 'instructions' | 'shortcuts' | 'appearance' | 'mcp' | 'about'
const THEMES = [
  { id: 'forest', name: 'Forest', description: 'Sage green and warm off-white' },
  { id: 'ember', name: 'Ember', description: 'Warm charcoal and soft taupe' },
  { id: 'sepia', name: 'Sepia', description: 'Soft parchment and muted brown' },
  { id: 'graphite', name: 'Graphite', description: 'Neutral monochrome dark' },
  { id: 'obsidian', name: 'Obsidian', description: 'Violet-black with muted violet accents' }
] as const

const SHORTCUT_LABELS: Record<string, string> = { newSession: 'New session', focusComposer: 'Focus the composer', toggleRightPanel: 'Show / hide the right panel', toggleTerminal: 'Show / hide the terminal', quickOpen: 'Quick open file', openSettings: 'Open settings', cycleMode: 'Cycle mode (while typing)', stopRun: 'Stop the running agent', toggleSidebar: 'Show / hide the sidebar' }

export const _x = [X, ExternalLink]

function ProviderCard({ id }: { id: ProviderId }) {
  const { settings, caps, auth, updateSettings, refreshSettings, loadModels, models } = useStore()
  const p = settings!.providers[id]
  const c = caps![id]
  const connected = !!auth?.[id]?.connected
  const [url, setUrl] = useState(p.baseUrl)
  const [key, setKey] = useState('')
  const [test, setTest] = useState<{ ok: boolean; message: string } | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => setUrl(p.baseUrl), [p.baseUrl])

  const patch = (b: Partial<typeof p>) =>
    void updateSettings({ providers: { ...settings!.providers, [id]: { ...p, ...b } } as any })

  const saveKey = async () => {
    if (!key.trim()) return

    await api.saveApiKey(id, key)
    setKey('')
    await refreshSettings()
    await loadModels(id, true)
    setTest(null)
  }

  const runTest = async () => {
    setBusy(true)
    setTest(null)
    if (url !== p.baseUrl) {
      await updateSettings({ providers: { ...settings!.providers, [id]: { ...p, baseUrl: url } } as any })
    }
    const r = await api.testProvider(id)
    setTest(r)
    setBusy(false)
    if (r.ok) void loadModels(id, true)
  }

  return (
    <div className={`prov ${connected ? 'on' : ''}`}>
      <div className="prov-head">
        <div>
          <div className="prov-name">{c.label}</div>
          <div className="prov-badges">
            {c.tools && <Badge tone="green">tools</Badge>}
            {c.streaming && <Badge tone="green">streaming</Badge>}
            {c.images ? <Badge tone="green">images</Badge> : <Badge>images: model-dependent</Badge>}
            {!c.needsKey && <Badge>no key required</Badge>}
            {connected && <Badge tone="green">connected</Badge>}
          </div>
        </div>
      </div>

      <label className="field-label">Base URL</label>
      <input
        value={url}
        placeholder={c.defaultBaseUrl || 'http://localhost:1234/v1'}
        onChange={e => setUrl(e.target.value)}
        onBlur={() => url !== p.baseUrl && patch({ baseUrl: url })}
      />

      <label className="field-label">
        API key {connected && <span className="ok-text"><Check size={12} /> connected</span>}
      </label>
      <div className="row-gap">
        <input
          type="password"
          autoComplete="off"
          value={key}
          placeholder={connected ? 'Enter a new key to replace' : c.needsKey ? 'Paste your API key' : 'Optional'}
          onChange={e => setKey(e.target.value)}
          onKeyDown={e => e.key === 'Enter' && key.trim() && void saveKey()}
        />
        <Btn size="sm" disabled={!key.trim()} onClick={saveKey}>Save key</Btn>
        {connected && (
          <Btn size="sm" variant="ghost" onClick={async () => {
            await api.disconnectProvider(id)
            await refreshSettings()
          }}>Disconnect</Btn>
        )}
      </div>

      <div className="row-gap">
        <Btn size="sm" icon={busy ? <Spinner size={12} /> : undefined} onClick={runTest} disabled={busy}>
          Test connection
        </Btn>
        {test && <span className={test.ok ? 'ok-text' : 'err-text'}>{test.message}</span>}
        {!test && models[id]?.models.length ? <span className="muted small">{models[id]!.models.length} models listed</span> : null}
      </div>

      <ul className="caps">{c.notes.map(n => <li key={n}>{n}</li>)}</ul>
    </div>
  )
}

function ModelsTab() {

  const {
    settings, caps, auth, updateSettings,
    model, setModel, models, loadModels
  } = useStore()

  const [providerToConnect, setProviderToConnect] = useState<ProviderId>(PROVIDER_IDS[0])

  const enabled = PROVIDER_IDS.filter(
    p => caps && (!caps[p].needsKey || !!auth?.[p]?.connected)
  )

  useEffect(() => {
    enabled.forEach(p => void loadModels(p))
  }, [enabled.join(','), loadModels])

  const key = model ? `${model.provider}:${model.model}` : ''
  const ms: ModelSettings =
    (key && settings!.modelSettings[key]) || {}

  const set = (b: Partial<ModelSettings>) => {
    if (!key) return

    const next = { ...ms, ...b }

    for (const k of Object.keys(next) as (keyof ModelSettings)[]) {
      if (next[k] === undefined || Number.isNaN(next[k])) {
        delete next[k]
      }
    }

    void updateSettings({
      modelSettings: {
        ...settings!.modelSettings,
        [key]: next
      }
    })
  }

  const accessLabel = (access: string) => {
    switch (access) {
      case 'free': return 'Free'
      case 'paid': return 'Paid'
      case 'local': return 'Local'
      default: return 'Unknown'
    }
  }

  const accessClass = (access: string) => {
    switch (access) {
      case 'free': return 'green'
      case 'paid': return 'amber'
      case 'local': return 'blue'
      default: return ''
    }
  }

  return (
    <div className="settings-body">

      <div className="setting-group-title">Connect a provider</div>

      <Row
        label="Provider"
        hint="Choose a provider to configure its connection and model access."
      >
        <select
          value={providerToConnect}
          onChange={e => setProviderToConnect(e.target.value as ProviderId)}
        >
          {PROVIDER_IDS.map(p => (
            <option key={p} value={p}>
              {caps?.[p]?.label || p}
            </option>
          ))}
        </select>
      </Row>

      {caps && (
        <ProviderCard id={providerToConnect} />
      )}

      <div className="setting-group-title">Model catalogue</div>

      <div className="muted small pad-s">
        Free models have no listed model usage charge. Paid models may incur
        usage costs. Unknown means pricing has not been verified.
      </div>

      {PROVIDER_IDS.map(p => {
        const entry = models[p]
        const providerModels = entry?.models || []

        return (
          <div key={p} className="model-catalog-group">
            <div className="setting-group-title">
              {caps?.[p]?.label || p}
              <span className="muted">
                {' · '}{providerModels.length} models
              </span>
            </div>

            {entry?.error && (
              <div className="muted small">{entry.error}</div>
            )}

            {!entry && (
              <div className="muted small">Not loaded yet.</div>
            )}

            {providerModels.map(m => (
              <div key={`${p}:${m.id}`} className="model-catalog-item">
                <div className="model-catalog-info">
                  <div className="model-catalog-name">
                    {m.label || m.id}
                  </div>
                  <div className="muted small">{m.id}</div>
                  {m.note && (
                    <div className="muted small">{m.note}</div>
                  )}
                </div>

                <div className="model-catalog-status">
                  <Badge tone={accessClass(m.access) as any}>
                    {accessLabel(m.access)}
                  </Badge>
                  {!m.available && (
                    <Badge>Unavailable</Badge>
                  )}
                  {m.available && (
                    <Badge tone="green">Available</Badge>
                  )}
                </div>

                <Btn
                  size="sm"
                  variant={
                    model?.provider === p && model.model === m.id
                      ? 'primary'
                      : 'ghost'
                  }
                  disabled={!m.available}
                  onClick={() => setModel({ provider: p, model: m.id })}
                >
                  {model?.provider === p && model.model === m.id
                    ? 'Selected'
                    : 'Select'}
                </Btn>
              </div>
            ))}
          </div>
        )
      })}


      <div className="setting-group-title">Default model</div>

      <Row
        label="Model"
        hint="Used for new messages unless an agent role overrides it."
      >
        <div className="row-gap">
          <select
            value={model ? `${model.provider}::${model.model}` : ''}
            onChange={e => {
              const [p, m] = e.target.value.split('::')
              if (p) setModel({ provider: p as ProviderId, model: m })
            }}
          >
            <option value="">Select…</option>

            {model && !PROVIDER_IDS.some(p =>
              models[p]?.models.some(m =>
                p === model.provider && m.id === model.model
              )
            ) && (
              <option value={`${model.provider}::${model.model}`}>
                {model.model} (current)
              </option>
            )}

            {PROVIDER_IDS.map(p => {
              const list = models[p]?.models || []
              if (!list.length) return null

              return (
                <optgroup key={p} label={caps?.[p]?.label || p}>
                  {list.map(m => (
                    <option
                      key={m.id}
                      value={`${p}::${m.id}`}
                      disabled={!m.available}
                    >
                      {m.label || m.id} — {accessLabel(m.access)}
                      {!m.available ? ' (unavailable)' : ''}
                    </option>
                  ))}
                </optgroup>
              )
            })}
          </select>
        </div>
      </Row>

      {model ? (
        <>
          <div className="setting-group-title">
            Settings for {model.model}
          </div>

          <Row
            label="Temperature"
            hint="Leave empty to use the provider’s default. Some reasoning models ignore or reject it."
          >
            <input
              className="num"
              type="number"
              step="0.1"
              min="0"
              max="2"
              placeholder="default"
              value={ms.temperature ?? ''}
              onChange={e => set({
                temperature: e.target.value === ''
                  ? undefined
                  : Number(e.target.value)
              })}
            />
          </Row>

          <Row
            label="Max output tokens"
            hint="Per model response. Anthropic defaults to 8192 when empty."
          >
            <input
              className="num"
              type="number"
              step="256"
              min="256"
              placeholder="default"
              value={ms.maxOutputTokens ?? ''}
              onChange={e => set({
                maxOutputTokens: e.target.value === ''
                  ? undefined
                  : Number(e.target.value)
              })}
            />
          </Row>

          <Row
            label="Context window"
            hint="Tokens the model accepts. NextC trims old tool output to stay under about 72% of this. Check your model’s documentation; the default is 128,000."
          >
            <input
              className="num"
              type="number"
              step="1000"
              min="4000"
              placeholder="128000"
              value={ms.contextWindow ?? ''}
              onChange={e => set({
                contextWindow: e.target.value === ''
                  ? undefined
                  : Number(e.target.value)
              })}
            />
          </Row>
        </>
      ) : (
        <div className="muted pad">
          Select a model to configure it.
        </div>
      )}

      <div className="callout">
        <TriangleAlert size={14} />
        <span>
          NextC cannot know what a model supports. Agent mode needs reliable
          tool calling; small local models often fail at it. If a model ignores
          tools or loops, switch to a stronger one.
        </span>
      </div>
    </div>
  )
}

type McpTestState =
  | { status: 'testing' }
  | { status: 'success'; tools: { name: string; description?: string }[] }
  | { status: 'error'; error: string }

function McpTab() {
  const { settings, updateSettings, toast } = useStore()
  const [name, setName] = useState('')
  const [command, setCommand] = useState('')
  const [argsText, setArgsText] = useState('')
  const [tests, setTests] = useState<Record<string, McpTestState>>({})
  if (!settings) return null
  const servers = settings.mcpServers || []

  const addServer = async () => {
    if (!name.trim() || !command.trim()) {
      toast('Enter a server name and command.', 'error')
      return
    }
    if (servers.length >= 20) {
      toast('Remove a server before adding another.', 'error')
      return
    }
    const config: McpServerConfig = {
      id: crypto.randomUUID(),
      name: name.trim(),
      command: command.trim(),
      args: argsText.split(/\r?\n/).map(arg => arg.trim()).filter(Boolean),
      env: {},
      enabled: false
    }
    try {
      await updateSettings({ mcpServers: [...servers, config] })
      setName('')
      setCommand('')
      setArgsText('')
    } catch (error) {
      toast(`Could not save MCP server: ${String(error)}`, 'error')
    }
  }

  const testServer = async (server: McpServerConfig) => {
    setTests(current => ({ ...current, [server.id]: { status: 'testing' } }))
    try {
      const result = await api.testMcpServer(server)
      setTests(current => ({ ...current, [server.id]: { status: 'success', tools: result.tools } }))
    } catch (error) {
      setTests(current => ({ ...current, [server.id]: { status: 'error', error: String(error) } }))
    }
  }

  const setEnabled = async (server: McpServerConfig, enabled: boolean) => {
    const result = tests[server.id]
    if (enabled && (!result || result.status !== 'success' || result.tools.length === 0)) {
      toast('Test this server and confirm it exposes tools before enabling it.', 'info')
      return
    }
    if (enabled && servers.filter(item => item.enabled).length >= 8) {
      toast('Enable no more than 8 MCP servers at once.', 'error')
      return
    }
    try {
      await updateSettings({ mcpServers: servers.map(item => item.id === server.id ? { ...item, enabled } : item) })
    } catch (error) {
      toast(`Could not update MCP server: ${String(error)}`, 'error')
    }
  }

  const removeServer = async (server: McpServerConfig) => {
    try {
      await updateSettings({ mcpServers: servers.filter(item => item.id !== server.id) })
      setTests(current => {
        const next = { ...current }
        delete next[server.id]
        return next
      })
    } catch (error) {
      toast(`Could not remove MCP server: ${String(error)}`, 'error')
    }
  }

  return (
    <div className="settings-body mcp-settings">
      <div className="callout"><TriangleAlert size={14} /><span><b>Only add servers you trust.</b> MCP launches a local process. Enabled tools are available in Agent and Autopilot modes, and every tool call requires your approval. Servers are not available in Ask, Plan, Architect, or Reviewer modes.</span></div>
      <div className="setting-group-title">Local stdio servers</div>
      {!servers.length && <div className="mcp-empty">No MCP servers configured. Add a trusted server below; it will stay disabled until you test and enable it.</div>}
      {servers.map(server => {
        const test = tests[server.id]
        const canEnable = test?.status === 'success' && test.tools.length > 0
        const args = Array.isArray(server.args) ? server.args : []
        return (
          <section className="mcp-server" key={server.id}>
            <div className="mcp-server-head">
              <span className="mcp-server-icon"><Plug size={15} strokeWidth={1.5} /></span>
              <div className="mcp-server-title"><b>{server.name}</b><code>{server.command}{args.length ? ` ${args.join(' ')}` : ''}</code></div>
              <Toggle checked={server.enabled} disabled={test?.status === 'testing' || (!server.enabled && !canEnable)} onChange={enabled => void setEnabled(server, enabled)} />
              <button className="icon-btn" title="Remove server" aria-label={`Remove ${server.name}`} onClick={() => void removeServer(server)}><Trash2 size={14} /></button>
            </div>
            <div className="mcp-server-actions">
              <Btn size="sm" icon={test?.status === 'testing' ? <Spinner size={12} /> : undefined} disabled={test?.status === 'testing'} onClick={() => void testServer(server)}>Test server</Btn>
              {server.enabled && <span className="ok-text"><Check size={12} /> Enabled in Agent and Autopilot</span>}
              {!server.enabled && !canEnable && <span className="muted small">Disabled until a successful test</span>}
            </div>
            {test?.status === 'success' && <div className="mcp-test-result">
              {test.tools.length ? <><div className="ok-text"><Check size={12} /> Found {test.tools.length} tool{test.tools.length === 1 ? '' : 's'}</div><ul>{test.tools.map((tool, i) => <li key={`${tool.name}-${i}`}><code>{tool.name}</code>{tool.description && <span>{tool.description}</span>}</li>)}</ul></> : <div className="muted small">Connected, but this server does not expose tools. NextC currently supports MCP tools only.</div>}
            </div>}
            {test?.status === 'error' && <div className="mcp-test-error">{test.error}</div>}
          </section>
        )
      })}
      <div className="mcp-add">
        <div className="setting-group-title">Add a server</div>
        <label className="field-label" htmlFor="mcp-name">Name</label>
        <input id="mcp-name" value={name} onChange={e => setName(e.target.value)} placeholder="Local tools" maxLength={80} />
        <label className="field-label" htmlFor="mcp-command">Command</label>
        <input id="mcp-command" value={command} onChange={e => setCommand(e.target.value)} placeholder="node" maxLength={2048} />
        <label className="field-label" htmlFor="mcp-args">Arguments <span className="muted">(one per line; passed directly, not through a shell)</span></label>
        <textarea id="mcp-args" value={argsText} onChange={e => setArgsText(e.target.value)} placeholder="C:\\path\\to\\trusted-mcp-server.js" rows={3} />
        <div className="row-gap"><Btn variant="primary" size="sm" icon={<Plus size={13} />} onClick={() => void addServer()}>Add disabled server</Btn></div>
      </div>
    </div>
  )
}

function Capture({ action }: { action: string }) {
  const { settings, updateSettings } = useStore(); const [cap, setCap] = useState(false); const ref = useRef<HTMLButtonElement>(null)
  useEffect(() => { if (!cap) return; const h = (e: KeyboardEvent) => { e.preventDefault(); e.stopPropagation(); if (e.key === 'Escape') { setCap(false); return } const c = comboFromEvent(e); if (c) { void updateSettings({ shortcuts: { ...settings!.shortcuts, [action]: c } }); setCap(false) } }; window.addEventListener('keydown', h, true); return () => window.removeEventListener('keydown', h, true) }, [cap])
  return <button ref={ref} className={`capture ${cap ? 'on' : ''}`} onClick={() => setCap(true)}>{cap ? 'Press keys… (Esc to cancel)' : keyLabel(settings!.shortcuts[action])}</button>
}

export function SettingsView() {
  const { settings, updateSettings, info, workspaces, wsId } = useStore();   const [tab, setTab] = useState<Tab>('providers'); const [instr, setInstr] = useState(settings?.customInstructions || '')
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
            <div className="setting-group-title">Autopilot</div>
            <Row label="Human approval" hint="When Autopilot pauses for your approval."><select value={settings.flow.approval} onChange={e => void updateSettings({ flow: { ...settings.flow, approval: e.target.value as any } })}><option value="plan">Approve the plan, then run</option><option value="each-task">Approve every task</option><option value="none">Start without plan approval</option></select></Row>
            <Row label="Fix attempts per task" hint="How often NextC retries a task whose verification fails before pausing for you."><input className="num" type="number" min="0" max="5" value={settings.flow.maxFixAttempts} onChange={e => void updateSettings({ flow: { ...settings.flow, maxFixAttempts: Math.max(0, Math.min(5, Number(e.target.value) || 0)) } })} /></Row>
            <div className="setting-group-title">Always enforced</div>
            <ul className="caps wide"><li>The agent can only touch files inside the opened workspace; symlinks that point outside are refused.</li><li>.env files, private keys and credentials cannot be read by the agent; only variable names are shared.</li><li>Writes inside .git are refused. Writes to .nextc/ always ask.</li><li>Catastrophic commands (deleting the home or root directory, formatting disks, fork bombs) are blocked outright.</li><li>Dangerous commands (sudo, recursive delete, force push, hard reset, pipe-to-shell) always ask and cannot be “always allowed”.</li></ul>
          </div>}
          {tab === 'instructions' && <div className="settings-body"><div className="setting-group-title">Global instructions</div><div className="muted small pad-s">Added to every conversation in every project. Project-specific instructions live in Memory.</div><textarea className="memory-editor short" rows={10} placeholder="e.g. Prefer small, focused commits. Explain trade-offs briefly. Use British English in prose." value={instr} onChange={e => setInstr(e.target.value)} /><div className="row-gap"><Btn variant="primary" size="sm" disabled={instr === settings.customInstructions} onClick={() => void updateSettings({ customInstructions: instr })}>Save</Btn></div></div>}
          {tab === 'shortcuts' && <div className="settings-body"><div className="muted small pad-s">Click a shortcut, then press the new key combination.</div>{Object.keys(SHORTCUT_LABELS).map(a => <Row key={a} label={SHORTCUT_LABELS[a]}><Capture action={a} /></Row>)}<div className="row-gap"><Btn size="sm" variant="ghost" onClick={() => void updateSettings({ shortcuts: { newSession: 'Mod+N', focusComposer: 'Mod+L', toggleRightPanel: 'Mod+J', toggleTerminal: 'Mod+`', quickOpen: 'Mod+P', openSettings: 'Mod+,', cycleMode: 'Shift+Tab', stopRun: 'Mod+.', toggleSidebar: 'Mod+B' } })}>Reset to defaults</Btn></div><div className="muted small pad-s">In the composer: Enter sends, Shift+Enter adds a line, Esc stops a running agent or closes a popup.</div></div>}
          {tab === 'appearance' && <div className="settings-body">
            <div className="setting-group-title">Colour theme</div>

            <div className="theme-options">
              {THEMES.map(theme => (
                <button
                  key={theme.id}
                  className={`theme-option ${(settings.appearance.theme || 'graphite') === theme.id ? 'active' : ''}`}
                  onClick={() => void updateSettings({
                    appearance: {
                      ...settings.appearance,
                      theme: theme.id
                    }
                  })}
                >
                  <span className={`theme-preview theme-preview-${theme.id}`}>
                    <span />
                    <span />
                    <span />
                  </span>
                  <span className="theme-option-copy">
                    <b>{theme.name}</b>
                    <small>{theme.description}</small>
                  </span>
                  {(settings.appearance.theme || 'graphite') === theme.id && <Check size={15} />}
                </button>
              ))}
            </div>

            <Row label="Text size" hint={`${Math.round(settings.appearance.fontScale * 100)}%`}>
              <input
                type="range"
                min="0.88"
                max="1.2"
                step="0.04"
                value={settings.appearance.fontScale}
                onChange={e => void updateSettings({
                  appearance: { ...settings.appearance, fontScale: Number(e.target.value) }
                })}
              />
            </Row>

            <Row label="Reduce motion" hint="Turns off animations and transitions.">
              <Toggle
                checked={settings.appearance.reduceMotion}
                onChange={v => void updateSettings({
                  appearance: { ...settings.appearance, reduceMotion: v }
                })}
              />
            </Row>
            </div>}
          {tab === 'mcp' && <McpTab />}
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
