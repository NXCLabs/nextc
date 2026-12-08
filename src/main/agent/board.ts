import path from 'node:path'
import { wsDir } from '../store/paths'
import { readJson, writeJson } from '../store/json'
import type { AgentRole } from '../../shared/types'

export interface BoardNote { t: number; role: AgentRole; text: string }
const f = (ws: string) => path.join(wsDir(ws), 'board.json')
export const boardNotes = (ws: string): BoardNote[] => readJson<BoardNote[]>(f(ws), [])
export function addBoardNote(ws: string, role: AgentRole, text: string) { const all = boardNotes(ws); all.push({ t: Date.now(), role, text: text.slice(0, 500) }); writeJson(f(ws), all.slice(-40)) }
