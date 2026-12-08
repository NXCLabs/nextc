import path from 'node:path'
import os from 'node:os'
import fs from 'node:fs'

let dataDir = process.env.NEXTC_DATA_DIR || ''
export function setDataDir(d: string) { dataDir = d; fs.mkdirSync(d, { recursive: true }) }
export function getDataDir(): string {
  if (!dataDir) dataDir = path.join(os.homedir(), '.nextc-data')
  fs.mkdirSync(dataDir, { recursive: true })
  return dataDir
}
export function wsDir(workspaceId: string, ...sub: string[]): string {
  const d = path.join(getDataDir(), 'workspaces', workspaceId, ...sub)
  fs.mkdirSync(d, { recursive: true })
  return d
}
