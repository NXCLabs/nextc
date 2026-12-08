import { getChanges as gc, revertFile } from '../src/main/agent/checkpoints'
export const getChanges = (ws: string, root: string) => gc(ws, root)
export const rejectOrNoop = (ws: string, root: string, rel: string) => revertFile(ws, root, rel)
