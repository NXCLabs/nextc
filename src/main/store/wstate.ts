import path from 'node:path'
import { wsDir } from './paths'
import { readJson, writeJson } from './json'

export interface WState { allowedCommands: string[]; lastSessionId?: string }
const f = (ws: string) => path.join(wsDir(ws), 'state.json')
export const readState = (ws: string): WState => ({ allowedCommands: [], ...readJson<Partial<WState>>(f(ws), {}) })
export const writeState = (ws: string, s: WState) => writeJson(f(ws), s)
