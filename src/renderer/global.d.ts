import type { NextCBridge } from '@shared/ipc'
declare global { interface Window { nextc: NextCBridge } }
export {}
