import { app, BrowserWindow, dialog, ipcMain, Menu, shell, session } from 'electron'
import path from 'node:path'
import { setDataDir } from './store/paths'
import { setSink } from './bus'
import { buildApi } from './ipc'
import { killAllProcesses } from './tools/processes'
import { configureAuth } from './auth'
import { invalidateProvider } from './catalog/catalog'
import * as settings from './store/settings'
import { isLoopbackPreviewUrl } from '../shared/preview'
import type { PublicSettings } from '../shared/types'

if (process.env.NEXTC_DATA_DIR) setDataDir(process.env.NEXTC_DATA_DIR)
else app.whenReady().then(() => setDataDir(app.getPath('userData')))

let win: BrowserWindow | null = null
const isMac = process.platform === 'darwin'
const titleBarThemes: Record<PublicSettings['appearance']['theme'], { color: string; symbolColor: string }> = {
  forest: { color: '#dbddd7', symbolColor: '#718071' },
  ember: { color: '#1e1c19', symbolColor: '#a49787' },
  sepia: { color: '#dcd8d0', symbolColor: '#8a7b68' },
  graphite: { color: '#0e0e0e', symbolColor: '#909090' },
  obsidian: { color: '#0e0d12', symbolColor: '#968ba2' }
}

function setTitleBarTheme(theme: PublicSettings['appearance']['theme']) {
  if (!isMac && win && !win.isDestroyed()) {
    win.setTitleBarOverlay({ ...titleBarThemes[theme], height: 38 })
  }
}

function createWindow() {
  const theme = settings.getPublicSettings().appearance.theme
  win = new BrowserWindow({
    width: 1380, height: 880, minWidth: 980, minHeight: 600, show: false,
    backgroundColor: titleBarThemes[theme].color, title: 'NextC', icon: path.join(__dirname, '../icon.png'),
    titleBarStyle: isMac ? 'hiddenInset' : 'hidden',
    ...(isMac ? {} : { titleBarOverlay: { ...titleBarThemes[theme], height: 38 } }),
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      spellcheck: false,
      webviewTag: true
    }
  })
  win.webContents.on(
  'will-attach-webview',
  (event, webPreferences, params) => {
    if (!isLoopbackPreviewUrl(params.src || '')) {
      event.preventDefault()
      return
    }

    webPreferences.nodeIntegration = false
    webPreferences.contextIsolation = true
    webPreferences.sandbox = true
    webPreferences.webSecurity = true
    webPreferences.allowRunningInsecureContent = false

    delete webPreferences.preload

    delete params.allowpopups
  }
)
  win.webContents.on('did-attach-webview', (_event, guest) => {
    guest.setWindowOpenHandler(() => ({ action: 'deny' }))
    guest.on('will-navigate', (event, url) => {
      if (!isLoopbackPreviewUrl(url)) event.preventDefault()
    })
    guest.on('will-redirect', (event, url) => {
      if (!isLoopbackPreviewUrl(url)) event.preventDefault()
    })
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
    appInfo: () => ({ version: app.getVersion(), platform: `${process.platform} ${process.arch}`, dataDir: app.getPath('userData'), electron: process.versions.electron, node: process.versions.node }),
    setWindowTheme: setTitleBarTheme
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
