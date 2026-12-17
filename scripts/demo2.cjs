// Dev tool: second end-to-end pass (Ask, Plan + approve, Git commit, Stop, Reject) against the scripted model server.
const { app } = require('electron')
const fs = require('node:fs'), path = require('node:path'), { execSync } = require('node:child_process')
process.env.NEXTC_DATA_DIR = '/tmp/nextc-demo2-data'
const OUT = '/tmp/shots2'; fs.mkdirSync(OUT, { recursive: true })
const PROJECT = '/tmp/demo/taskboard'
app.commandLine.appendSwitch('no-sandbox'); app.commandLine.appendSwitch('disable-gpu')
const { startMock } = require('/tmp/nextc-tests/mock.cjs')
const sleep = ms => new Promise(r => setTimeout(r, ms))
let win, mock, fails = 0
const ev = code => win.webContents.executeJavaScript(code)
const shot = async n => { await sleep(450); fs.writeFileSync(path.join(OUT, n + '.png'), (await win.webContents.capturePage()).toPNG()); console.log('  shot', n) }
const check = (name, cond) => { console.log(cond ? '  PASS' : '  FAIL', name); if (!cond) fails++ }
const waitFor = async (code, ms = 20000) => { const t = Date.now(); for (;;) { try { if (await ev(code)) return } catch { /* reloading */ } if (Date.now() - t > ms) throw new Error('timeout: ' + code); await sleep(150) } }
const click = (text, sel = 'button') => ev(`window.__h.click(${JSON.stringify(text)}, ${JSON.stringify(sel)})`)
const setValue = (sel, v) => ev(`window.__h.setValue(${JSON.stringify(sel)}, ${JSON.stringify(v)})`)
const nav = async label => { await ev(`(() => { const t = ${JSON.stringify(label)}; const el = document.querySelector('[aria-label=' + JSON.stringify(t) + ']') || [...document.querySelectorAll('.side-item')].find(b => b.innerText.trim().startsWith(t)); if (!el) throw new Error('no nav: ' + t); el.click(); return true })()`); await sleep(500) }
const read = f => fs.readFileSync(path.join(PROJECT, f), 'utf8')
async function approveUntil(code, ms = 30000, sel = '.approval .approval-actions .btn-primary') { const t = Date.now(); for (;;) { if (await ev(code)) return; if (Date.now() - t > ms) throw new Error('timeout approveUntil'); await ev(`(() => { const b = document.querySelector(${JSON.stringify(sel)}); if (b) b.click(); return !!b })()`); await sleep(300) } }
const setModeUi = async l => { await click('', '.mode-pill'); await sleep(250); await ev(`(() => { const b = [...document.querySelectorAll('.mode-item')].find(x => x.innerText.trim().startsWith(${JSON.stringify(l)})); b.click(); return true })()`); await sleep(200) }
const idle = `!document.querySelector('.send.stop') && !document.querySelector('.approval')`
const H = `window.__h = { byText(t, sel) { return [...document.querySelectorAll(sel || 'button')].find(b => b.innerText.trim().includes(t)) }, click(t, sel) { const el = this.byText(t, sel); if (!el) throw new Error('no element: ' + t); el.click(); return true }, setValue(sel, v) { const el = document.querySelector(sel); const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype; Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true })); } }; true`
const send = async text => { await setValue('#composer', text); await click('', 'button.send'); await sleep(600) }

async function main() {
  execSync('git checkout -q . && git clean -fdq && git config user.email demo@example.com && git config user.name Demo', { cwd: PROJECT })
  mock = await startMock(); await sleep(1200); await ev(H)
  await ev(`(async () => { const s = await window.nextc.getSettings(); await window.nextc.updateSettings({ providers: { ...s.providers, 'openai-compatible': { enabled: true, baseUrl: ${JSON.stringify(mock.url + '/v1')}, hasKey: false } }, selection: { provider: 'openai-compatible', model: 'scripted-model' } }); const w = await window.nextc.addWorkspace(${JSON.stringify(PROJECT)}); await window.nextc.setWorkspaceTrust(w.id, true); return true })()`)
  win.webContents.reload(); await sleep(1500); await ev(H)
  await waitFor(`!!document.querySelector('.recent-row') || !!document.querySelector('.composer')`); if (await ev(`!!document.querySelector('.recent-row')`)) await click('taskboard', '.recent-row'); await waitFor(`!!document.querySelector('.composer')`); await sleep(500)

  console.log('Ask mode')
  await setModeUi('Ask')
  mock.script.push({ tools: [{ name: 'grep', args: { pattern: "api/tasks" } }, { name: 'write_file', args: { path: 'x.txt', content: 'nope' } }] }, { text: 'Tasks reach the client through `GET /api/tasks`: the route in `server/app.js` calls `listTasks()` and `client/api.js` fetches it.' })
  await send('How are tasks served to the client?'); await waitFor(idle); await sleep(500)
  check('Ask mode cannot write files', !fs.existsSync(path.join(PROJECT, 'x.txt')))
  check('Ask mode shows the answer', await ev(`document.body.innerText.includes('GET /api/tasks')`))
  await shot('a1-ask')

  console.log('Plan mode')
  await click('New session', '.side-item'); await sleep(500); await setModeUi('Plan')
  mock.script.push({ tools: [{ name: 'read_file', args: { path: 'server/tasks.js' } }] }, { tools: [{ name: 'submit_plan', args: { plan: '## Goal\nLet users delete a task.\n\n## Steps\n1. Add `removeTask(id)` to `server/tasks.js`.\n2. Export it.\n\n## Verify\nRun `npm test`.' } }] },
    { tools: [{ name: 'read_file', args: { path: 'server/tasks.js' } }] },
    { tools: [{ name: 'edit_file', args: { path: 'server/tasks.js', old_string: 'module.exports = { listTasks, addTask }', new_string: 'function removeTask(id) {\n  const i = tasks.findIndex(t => t.id === id)\n  if (i >= 0) tasks.splice(i, 1)\n  return i >= 0\n}\nmodule.exports = { listTasks, addTask, removeTask }', reason: 'Implement task deletion' } }] },
    { text: 'Added `removeTask(id)` and exported it.' })
  await send('Plan how to let users delete a task.'); await waitFor(`!!document.querySelector('.plan')`)
  check('Plan mode made no changes', !read('server/tasks.js').includes('removeTask'))
  await shot('a2-plan')
  await click('Approve & execute'); await approveUntil(`${idle} && document.body.innerText.includes('Added')`)
  check('Approved plan was executed', read('server/tasks.js').includes('removeTask'))
  await sleep(500)

  console.log('Reject a change')
  await nav('Changes'); await waitFor(`!!document.querySelector('.diff')`)
  await shot('a3-changelens-pending')
  await click('Reject', '.diff-tools button'); await sleep(900)
  check('Reject restores the file', !read('server/tasks.js').includes('removeTask'))

  console.log('Git tab')
  fs.appendFileSync(path.join(PROJECT, 'README.md'), '# taskboard\n')
  await click('Git', '.tab'); await sleep(800); await waitFor(`!!document.querySelector('.commit-box')`)
  await click('Stage all', '.list-title button'); await sleep(700)
  await setValue('.commit-box textarea', 'Add README'); await sleep(200); await shot('a4-git')
  await click('Commit', '.commit-box .btn'); await sleep(1500)
  check('Commit created', execSync('git log -1 --pretty=%s', { cwd: PROJECT }).toString().trim() === 'Add README')

  console.log('Stop a running command')
  await nav('Explorer'); await click('New session', '.side-item'); await sleep(500); await setModeUi('Agent')
  mock.script.push({ tools: [{ name: 'run_command', args: { command: 'node -e "setTimeout(()=>{},60000)"', reason: 'Long running probe' } }] })
  await send('Run something slow.'); await waitFor(`!!document.querySelector('.approval')`); await shot('a5-approval-command')
  await click('Run once', '.approval button'); await sleep(1500)
  const t0 = Date.now(); await click('', 'button.send.stop'); await waitFor(`!document.querySelector('.send.stop')`, 8000)
  check('Stop ends the run within seconds', Date.now() - t0 < 6000)
  await sleep(400); await shot('a6-stopped')
  check('No stray process left running', await ev(`!document.querySelector('.proc-row .dot.ok')`))
  console.log(fails ? `\n${fails} CHECK(S) FAILED` : '\nALL UI CHECKS PASSED'); mock.close(); setTimeout(() => app.exit(fails ? 1 : 0), 300)
}
app.on('browser-window-created', (_e, w) => { win = w; w.webContents.on('console-message', e => { if (e.level === 'error') console.log('[renderer error]', e.message) }); w.webContents.once('did-finish-load', () => main().catch(async e => { console.error('FAILED:', e.message); try { await shot('zz-failure') } catch { /* ignore */ } app.exit(1) })) })
require(path.join(__dirname, '../dist/main/index.js'))
