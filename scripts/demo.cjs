// Dev tool: drives the built app end-to-end in headless Electron against a SCRIPTED local model server (tests/mock.ts).
// Everything except the model's words is real: tools, approvals, diffs, checkpoints, git, scanners.
const { app } = require('electron')
const fs = require('node:fs'), path = require('node:path')
process.env.NEXTC_DATA_DIR = '/tmp/nextc-demo-data'
const OUT = process.env.SHOTS || '/tmp/shots'; fs.mkdirSync(OUT, { recursive: true })
const PROJECT = '/tmp/demo/taskboard'
app.commandLine.appendSwitch('no-sandbox'); app.commandLine.appendSwitch('disable-gpu')
const { startMock } = require('/tmp/nextc-tests/mock.cjs')
const sleep = ms => new Promise(r => setTimeout(r, ms))
let win, mock
const ev = code => win.webContents.executeJavaScript(code)
const shot = async name => { await sleep(450); const img = await win.webContents.capturePage(); fs.writeFileSync(path.join(OUT, name + '.png'), img.toPNG()); console.log('  shot', name) }
const waitFor = async (code, ms = 20000, label = code) => { const t = Date.now(); for (;;) { try { if (await ev(code)) return } catch { /* page reloading */ } if (Date.now() - t > ms) throw new Error('timeout waiting for: ' + label); await sleep(150) } }
const click = (text, sel = 'button') => ev(`window.__h.click(${JSON.stringify(text)}, ${JSON.stringify(sel)})`)
const setValue = (sel, v) => ev(`window.__h.setValue(${JSON.stringify(sel)}, ${JSON.stringify(v)})`)
const nav = async label => { await ev(`(() => { const t = ${JSON.stringify(label)}; const el = document.querySelector('[aria-label=' + JSON.stringify(t) + ']') || [...document.querySelectorAll('.side-item')].find(b => b.innerText.trim().startsWith(t)); if (!el) throw new Error('no nav: ' + t); el.click(); return true })()`); await sleep(500) }
async function approveUntil(doneCode, ms = 40000) {
  const t = Date.now()
  for (;;) {
    if (await ev(doneCode)) return
    if (Date.now() - t > ms) throw new Error('timeout in approveUntil: ' + doneCode)
    await ev(`(() => { const b = document.querySelector('.approval .approval-actions .btn-primary'); if (b) { b.click(); return true } return false })()`)
    await sleep(350)
  }
}
const setModeUi = async l => { await click('', '.mode-pill'); await sleep(250); await ev(`(() => { const b = [...document.querySelectorAll('.mode-item')].find(x => x.innerText.trim().startsWith(${JSON.stringify(l)})); b.click(); return true })()`); await sleep(200) }
const idle = `!document.querySelector('.send.stop') && !document.querySelector('.approval')`

async function main() {
  mock = await startMock()
  await sleep(1200)
  await ev(`window.__h = { byText(t, sel) { return [...document.querySelectorAll(sel || 'button')].find(b => b.innerText.trim().includes(t)) }, click(t, sel) { const el = this.byText(t, sel); if (!el) throw new Error('no element: ' + t); el.click(); return true }, setValue(sel, v) { const el = document.querySelector(sel); const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype; Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true })); } }; true`)
  // configure the provider through the real settings API, add and trust the project
  await ev(`(async () => { const s = await window.nextc.getSettings(); const p = { ...s.providers, 'openai-compatible': { enabled: true, baseUrl: ${JSON.stringify(mock.url + '/v1')}, hasKey: false } }; await window.nextc.updateSettings({ providers: p, selection: { provider: 'openai-compatible', model: 'scripted-model' } }); const w = await window.nextc.addWorkspace(${JSON.stringify(PROJECT)}); await window.nextc.setWorkspaceTrust(w.id, true); return true })()`)
  win.webContents.reload(); await sleep(1500); await ev(`window.__h = { byText(t, sel) { return [...document.querySelectorAll(sel || 'button')].find(b => b.innerText.trim().includes(t)) }, click(t, sel) { const el = this.byText(t, sel); if (!el) throw new Error('no element: ' + t); el.click(); return true }, setValue(sel, v) { const el = document.querySelector(sel); const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype; Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true })); } }; true`)
  await waitFor(`document.body.innerText.includes('Your next move') || !!document.querySelector('.composer')`)
  await shot('01-welcome')
  if (await ev(`!!document.querySelector('.recent-row')`)) { await click('taskboard', '.recent-row'); }
  await waitFor(`!!document.querySelector('.composer')`); await sleep(600)
  await shot('02-empty-session')
  await click('', '.picker .pill'); await sleep(900); await shot('02b-model-picker'); await click('', '.picker .pill'); await sleep(300)
  await setValue('#composer', 'Explain @server/ta'); await sleep(700); await shot('02c-mention-popup'); await setValue('#composer', '')

  // ---- Agent run
  mock.script.push(
    { text: "I'll start by reading how tasks are stored and rendered.", tools: [{ name: 'read_file', args: { path: 'server/tasks.js' } }, { name: 'read_file', args: { path: 'client/components/TaskList.js' } }, { name: 'grep', args: { pattern: 'addTask' } }] },
    { text: 'Now adding the field to the data model and the list UI.', tools: [
      { name: 'edit_file', args: { path: 'server/tasks.js', old_string: "{ id: 1, title: 'write the quarterly report', done: false }", new_string: "{ id: 1, title: 'write the quarterly report', done: false, priority: 'high' }", reason: 'Seed data needs a priority so the list has something to show' } },
      { name: 'edit_file', args: { path: 'server/tasks.js', old_string: "function addTask(title) {\n  const task = { id: tasks.length + 1, title, done: false }", new_string: "function addTask(title, priority = 'normal') {\n  const task = { id: tasks.length + 1, title, done: false, priority }", reason: 'New tasks default to normal priority' } },
      { name: 'edit_file', args: { path: 'client/components/TaskList.js', old_string: '${formatTitle(t.title)}</li>', new_string: '${formatTitle(t.title)} <span class="pill pill-${t.priority || \'normal\'}">${t.priority || \'normal\'}</span></li>', reason: 'Show the priority next to each task' } }] },
    { text: 'Adding a test and running the suite.', tools: [
      { name: 'write_file', args: { path: 'test/tasks.test.js', content: "const test = require('node:test'), assert = require('node:assert')\nconst { addTask } = require('../server/tasks')\ntest('new tasks default to normal priority', () => assert.equal(addTask('x').priority, 'normal'))\ntest('priority can be set', () => assert.equal(addTask('y', 'low').priority, 'low'))\n", reason: 'Cover the new field' } },
      { name: 'run_command', args: { command: 'npm test', reason: 'Verify the change with the project test suite' } }] },
    { text: "Done. Tasks now carry a `priority` (`low`, `normal` or `high`) and the list shows it as a badge.\n\n**What changed**\n- `server/tasks.js`: seed data and `addTask(title, priority = 'normal')`\n- `client/components/TaskList.js`: priority badge\n- `test/tasks.test.js`: two new tests\n\n**Verification:** `npm test` passes (3 tests). I did not check the browser rendering because this project has no dev server to run." }
  )
  await setValue('#composer', 'Add a priority field (low, normal, high) to tasks and show it in the task list.')
  await click('', 'button.send'); await sleep(900)
  await waitFor(`!!document.querySelector('.approval')`)
  await shot('03-approval-edit')
  await approveUntil(idle)
  await sleep(700); await shot('04-run-finished')

  // ---- ChangeLens
  await nav('Changes'); await waitFor(`!!document.querySelector('.diff')`); await sleep(400)
  await shot('05-changelens')
  mock.script.push({ text: JSON.stringify({ summary: 'Adds a priority field end to end: seed data and addTask in the data layer, a badge in the list UI, and tests for the default.', files: [
    { path: 'client/components/TaskList.js', what: 'Each task now renders a coloured priority badge after its title.', why: 'The user asked for priority to be visible in the list.', risks: ['Tasks without a priority fall back to "normal", so older data renders consistently.'], annotations: [{ line: 6, note: 'Badge falls back to "normal" when the API omits priority' }] },
    { path: 'server/tasks.js', what: 'Seed task gets priority "high"; addTask accepts an optional priority defaulting to "normal".', why: 'Stated: seed data and defaults are needed so the list has something to show.', risks: ['No validation: any string is accepted as a priority.'], annotations: [{ line: 7, note: 'Priority is not validated against low | normal | high' }] },
    { path: 'test/tasks.test.js', what: 'New tests for the default and explicit priority.', why: 'Covers the new behaviour.', risks: [], annotations: [] }], regressions: ['POST /api/tasks does not pass a priority through yet, so created tasks always get "normal".', 'API consumers that deserialize tasks strictly may reject the new field.'], dependencies: ['TaskList.js renders the priority produced by tasks.js; they should ship together.'] }) })
  await click('Explain changes'); await waitFor(`!!document.querySelector('.explain-body .explain-summary')`, 30000); await sleep(400)
  await shot('06-changelens-explained')

  // ---- Explorer, map, health, replay, agents, memory
  await nav('Explorer'); await sleep(500); await click('server', '.explorer-side .tree-row'); await sleep(400); await click('app.js', '.explorer-side .tree-row'); await sleep(600); await shot('07-explorer')
  await nav('Context map'); await waitFor(`document.querySelectorAll('.gnode').length > 3`); await sleep(500); await shot('08-context-map')
  await nav('Health'); await waitFor(`!!document.querySelector('.score')`); await sleep(500); await shot('09-health')
  await nav('Replay'); await waitFor(`!!document.querySelector('.timeline .tl')`); await sleep(500); await shot('10-replay')
  await nav('Project memory'); await waitFor(`!!document.querySelector('.memory-editor')`); await sleep(500); await shot('11-memory')

  // ---- Flow
  mock.script.push(
    { tools: [{ name: 'define_flow_tasks', args: { tasks: [
      { id: 't1', title: 'Add due dates to the data model', description: 'Give seed tasks an optional `due` date in server/tasks.js.', verify: 'npm test' },
      { id: 't2', title: 'Show the due date in the task list', description: 'Expose the due date as a tooltip on each list item in client/components/TaskList.js.', depends_on: ['t1'], verify: 'npm test' }] } }] },
    { tools: [{ name: 'read_file', args: { path: 'server/tasks.js' } }] },
    { tools: [{ name: 'edit_file', args: { path: 'server/tasks.js', old_string: "{ id: 2, title: 'review pull requests', done: true }", new_string: "{ id: 2, title: 'review pull requests', done: true, due: '2026-12-01' }", reason: 'Seed a task with a due date' } }] },
    { text: 'Seeded a due date on the second task; the data layer already passes unknown fields through.' },
    { tools: [{ name: 'read_file', args: { path: 'client/components/TaskList.js' } }] },
    { tools: [{ name: 'edit_file', args: { path: 'client/components/TaskList.js', old_string: `class="\${t.done ? 'done' : ''}"`, new_string: `class="\${t.done ? 'done' : ''}" title="\${t.due ? 'Due ' + t.due : ''}"`, reason: 'Show the due date as a tooltip' } }] },
    { text: 'Each list item now has a tooltip with its due date when one is set.' }
  )
  await nav('Flow'); await sleep(400)
  await setValue('.flow-new textarea', 'Add due dates to tasks and show them in the list')
  await click('Plan & start flow'); await waitFor(`!!document.body.innerText.match(/Approve plan/)`, 30000); await sleep(600)
  await shot('12-flow-plan')
  await click('Approve plan & start')
  await approveUntil(`!!document.querySelector('.flow-detail .badge-green') && document.body.innerText.includes('done')`, 60000).catch(async e => { await shot('12x-flow-timeout'); throw e })
  await sleep(800); await shot('13-flow-done')

  // ---- Agents, settings
  await nav('Agents'); await sleep(700); await shot('14-agents')
  await nav('Settings'); await sleep(600); await shot('15-settings-providers')
  await click('Security & about', '.tab'); await sleep(400); await shot('16-settings-security')

  // ---- Final hero shot: workspace session with the right panel
  await nav('Explorer'); await ev(`(() => { const s = [...document.querySelectorAll('.session-title')].find(e => e.innerText.includes('Add a priority')); if (s) s.click(); return true })()`); await sleep(900)
  await ev(`(() => { document.querySelector('.messages').scrollTop = 0; return true })()`); await sleep(300)
  await shot('17-session-overview')
  await ev(`window.dispatchEvent(new KeyboardEvent('keydown', { key: '\`', ctrlKey: true }))`); await sleep(500)
  await setValue('.term-input input', 'git status --short'); await ev(`(() => { const i = document.querySelector('.term-input input'); i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); return true })()`); await sleep(1200); await shot('18-terminal')
  console.log('DEMO COMPLETE'); mock.close(); setTimeout(() => app.exit(0), 300)
}
app.on('browser-window-created', (_e, w) => {
  win = w
  w.webContents.on('console-message', e => { const level = e.level, msg = e.message; if (level === 'error' || level === 3) console.log('[renderer error]', msg) })
  w.webContents.on('render-process-gone', (_x, d) => console.log('[renderer gone]', d.reason))
  w.webContents.once('did-finish-load', () => main().catch(async e => { console.error('DEMO FAILED:', e.message); try { await shot('zz-failure') } catch { /* ignore */ } app.exit(1) }))
})
require(path.join(__dirname, '../dist/main/index.js'))
