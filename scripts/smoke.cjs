// Dev tool: launches the built app headlessly, reports renderer errors and saves a screenshot.
const { app } = require('electron')
const fs = require('node:fs'), path = require('node:path')
process.env.NEXTC_DATA_DIR = process.env.NEXTC_DATA_DIR || '/tmp/nextc-smoke-data'
const out = process.env.SHOT || '/tmp/shot-welcome.png'
app.commandLine.appendSwitch('no-sandbox')
app.on('browser-window-created', (_e, win) => {
  win.webContents.on('console-message', (_ev, level, msg, line, src) => { if (level >= 2) console.log('[renderer error]', msg, src + ':' + line) })
  win.webContents.on('render-process-gone', (_e2, d) => console.log('[renderer gone]', d.reason))
  win.webContents.on('did-fail-load', (_e2, code, desc) => console.log('[load failed]', code, desc))
  win.webContents.once('did-finish-load', async () => {
    await new Promise(r => setTimeout(r, 1800))
    const info = await win.webContents.executeJavaScript('({title: document.title, root: document.getElementById("root").innerText.slice(0,200), nextc: typeof window.nextc, apiKeys: Object.keys(window.nextc||{}).length})')
    console.log('[page]', JSON.stringify(info))
    const img = await win.webContents.capturePage(); fs.writeFileSync(out, img.toPNG()); console.log('[shot]', out, img.getSize())
    app.quit()
  })
})
require(process.env.APP_MAIN || path.join(__dirname, '../dist/main/index.js'))
