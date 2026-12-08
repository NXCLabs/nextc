import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { getDataDir } from './paths'
import { readJson, writeJson } from './json'
import type { Workspace } from '../../shared/types'

const file = () => path.join(getDataDir(), 'workspaces.json')
export const workspaceIdFor = (p: string) => crypto.createHash('sha1').update(path.resolve(p).toLowerCase()).digest('hex').slice(0, 10)

export function listWorkspaces(): Workspace[] {
  return readJson<Workspace[]>(file(), []).map(w => ({ ...w, exists: fs.existsSync(w.path) })).sort((a, b) => b.lastOpened - a.lastOpened)
}
export function getWorkspace(id: string): Workspace {
  const w = listWorkspaces().find(x => x.id === id)
  if (!w) throw new Error(`Unknown workspace ${id}`)
  return w
}
export function addWorkspace(p: string): Workspace {
  const abs = path.resolve(p)
  if (!fs.statSync(abs).isDirectory()) throw new Error('Not a directory')
  const all = readJson<Workspace[]>(file(), [])
  const id = workspaceIdFor(abs)
  let w = all.find(x => x.id === id)
  if (!w) { w = { id, name: path.basename(abs) || abs, path: abs, trusted: false, lastOpened: Date.now() }; all.push(w) } else w.lastOpened = Date.now()
  writeJson(file(), all)
  return { ...w, exists: true }
}
export function removeWorkspace(id: string) { writeJson(file(), readJson<Workspace[]>(file(), []).filter(w => w.id !== id)) }
export function setTrust(id: string, trusted: boolean): Workspace {
  const all = readJson<Workspace[]>(file(), [])
  const w = all.find(x => x.id === id); if (!w) throw new Error('Unknown workspace')
  w.trusted = trusted; writeJson(file(), all); return { ...w, exists: true }
}
