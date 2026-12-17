/// <reference types="vite/client" />

import type { NextCBridge } from '@shared/ipc'
declare global {
  interface Window {
    nextc: NextCBridge
    MonacoEnvironment: {
      getWorker(workerId: string, label: string): Worker
    }
  }
}
export {}
