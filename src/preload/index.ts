import { contextBridge, ipcRenderer } from 'electron'
import { EVENT_CHANNELS } from '../shared/ipc'

const names: string[] = ipcRenderer.sendSync('api:names')
const api: Record<string, unknown> = { platform: process.platform }
for (const n of names) {
  api[n] = async (...args: unknown[]) => {
    const r = await ipcRenderer.invoke(n, ...args)
    if (!r.ok) throw new Error(r.error)
    return r.value
  }
}
api.on = (channel: string, cb: (p: unknown) => void) => {
  if (!(EVENT_CHANNELS as readonly string[]).includes(channel)) throw new Error('Unknown channel')
  const h = (_e: unknown, p: unknown) => cb(p)
  ipcRenderer.on(channel, h)
  return () => { ipcRenderer.removeListener(channel, h) }
}
contextBridge.exposeInMainWorld('nextc', api)
