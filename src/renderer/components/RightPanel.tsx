
import React, { Suspense, lazy } from 'react'
import { Globe, Code2, X } from 'lucide-react'
import { useStore } from '../store'
import { BrowserView } from '../views/BrowserView'
import { Spinner } from './ui'

const CodeView = lazy(() => import('../views/CodeView').then(module => ({ default: module.CodeView })))

export function RightPanel({ width }: { width: number }) {
  const { rightTab, setRight } = useStore()

  const activeTab = rightTab === 'code' ? 'code' : 'browser'

  return (
    <aside className="right" style={{ width }}>
      <div className="right-header">
        <div className="right-tabs">
          <button
            className={`right-tab ${activeTab === 'browser' ? 'active' : ''}`}
            onClick={() => setRight(true, 'browser')}
          >
            <Globe size={14} />
            Browser
          </button>

          <button
            className={`right-tab ${activeTab === 'code' ? 'active' : ''}`}
            onClick={() => setRight(true, 'code')}
          >
            <Code2 size={14} />
            Code
          </button>
        </div>
        <button
          type="button"
          className="icon-btn right-close"
          title="Hide side view"
          aria-label="Hide side view"
          onClick={() => setRight(false)}
        >
          <X size={14} />
        </button>
      </div>

      <div className="right-content">
        {activeTab === 'browser' ? (
          <BrowserView />
        ) : (
          <Suspense fallback={<div className="center"><Spinner /></div>}>
            <CodeView />
          </Suspense>
        )}
      </div>
    </aside>
  )
}
