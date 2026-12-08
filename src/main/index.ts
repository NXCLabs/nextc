import { app, BrowserWindow, dialog, ipcMain, Menu, shell, session } from 'electron'
import path from 'node:path'
import { setDataDir } from './store/paths'
import { setSink } from './bus'
import { buildApi } from './ipc'
import { killAllProcesses } from './tools/processes'
import { configureAuth } from './auth'
import { invalidateProvider } from './catalog/catalog'

if (process.env.NEXTC_DATA_DIR) setDataDir(process.env.NEXTC_DATA_DIR)
else app.whenReady().then(() => setDataDir(app.getPath('userData')))

let win: BrowserWindow | null = null
const isMac = process.platform === 'darwin'

function createWindow() {
  win = new BrowserWindow({
    width: 1380, height: 880, minWidth: 980, minHeight: 600, show: false,
    backgroundColor: '#181818', title: 'NextC', icon: path.join(__dirname, '../icon.png'),
    titleBarStyle: isMac ? 'hiddenInset' : 'hidden',
    ...(isMac ? {} : { titleBarOverlay: { color: '#181818', symbolColor: '#a0a0a0', height: 38 } }),
    webPreferences: { preload: path.join(__dirname, '../preload/index.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, webSecurity: true, spellcheck: false }
  })
  win.once('ready-to-show', () => win?.show())
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:\/\//.test(url)) void shell.openExternal(url); return { action: 'deny' } })
  win.webContents.on('will-navigate', e => e.preventDefault())
  win.on('closed', () => { win = null })
  void win.loadFile(path.join(__dirname, '../renderer/index.html'))
}

app.whenReady().then(() => {
  session.defaultSession.setPermissionRequestHandler((_wc, _perm, cb) => cb(false))
  configureAuth({
    // Only ever hand http(s) URLs to the system browser.
    openUrl: url => { if (/^https?:\/\//.test(url)) return shell.openExternal(url) },
    onChange: id => invalidateProvider(id)
  })
  const api = buildApi({
    openDialog: async () => { const r = await dialog.showOpenDialog(win!, { title: 'Open project folder', properties: ['openDirectory'] }); return r.canceled ? null : r.filePaths[0] },
    chooseParent: async () => { const r = await dialog.showOpenDialog(win!, { title: 'Choose where to create the project', properties: ['openDirectory', 'createDirectory'] }); return r.canceled ? null : r.filePaths[0] },
    appInfo: () => ({ version: app.getVersion(), platform: `${process.platform} ${process.arch}`, dataDir: app.getPath('userData'), electron: process.versions.electron, node: process.versions.node })
  })
  ipcMain.on('api:names', e => { e.returnValue = Object.keys(api) })
  for (const [name, fn] of Object.entries(api)) {
    ipcMain.handle(name, async (_e, ...args) => {
      try { return { ok: true, value: await (fn as (...a: unknown[]) => unknown)(...args) } }
      catch (err: any) { return { ok: false, error: String(err?.message || err) } }
    })
  }
  setSink((channel, payload) => { if (win && !win.isDestroyed() && !win.webContents.isDestroyed()) win.webContents.send(channel, payload) })
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    ...(isMac ? [{ role: 'appMenu' as const }] : []),
    { role: 'editMenu' as const },
    { label: 'View', submenu: [{ role: 'resetZoom' as const }, { role: 'zoomIn' as const }, { role: 'zoomOut' as const }, { role: 'togglefullscreen' as const }, ...(app.isPackaged ? [] : [{ role: 'toggleDevTools' as const }])] },
    { role: 'windowMenu' as const }
  ]))
  createWindow()
  app.on('activate', () => { if (!BrowserWindow.getAllWindows().length) createWindow() })
})
app.on('window-all-closed', () => { if (!isMac) app.quit() })
app.on('before-quit', () => killAllProcesses())
