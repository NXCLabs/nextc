import React, { Suspense, lazy, useEffect } from 'react'
import { Code2, FolderTree, Globe, MessageSquare, SquareTerminal } from 'lucide-react'
import { useStore } from '../store'
import { WorkspaceView } from './WorkspaceView'
import { Spinner } from '../components/ui'

const CodeView = lazy(() => import('./CodeView').then(module => ({ default: module.CodeView })))

type ResizeHandler = (event: React.PointerEvent<HTMLDivElement>) => void

export function WorkbenchView({
  chatWidth,
  onResizeStart,
  onResizeMove,
  onResizeEnd,
  onResizeKeyDown
}: {
  chatWidth: number
  onResizeStart: ResizeHandler
  onResizeMove: ResizeHandler
  onResizeEnd: ResizeHandler
  onResizeKeyDown: (event: React.KeyboardEvent<HTMLDivElement>) => void
}) {
  const {
    rightTab,
    setRight,
    terminalOpen,
    toggleTerminal,
    workbenchChatOpen: chatOpen,
    setWorkbenchChatOpen,
    workbenchExplorerOpen: explorerOpen,
    setWorkbenchExplorerOpen
  } = useStore()
  const surface = rightTab === 'browser' ? 'preview' : 'editor'

  useEffect(() => {
    setRight(true)
  }, [setRight])

  return (
    <div className="workbench">
      <div className="workbench-toolbar">
        <div className="workbench-surfaces" role="tablist" aria-label="Workspace surface">
          <button
            type="button"
            role="tab"
            aria-selected={surface === 'editor'}
            className={`workbench-surface-tab ${surface === 'editor' ? 'active' : ''}`}
            title="Editor"
            aria-label="Editor"
            onClick={() => setRight(true, 'code')}
          >
            <Code2 size={14} strokeWidth={1.6} />
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={surface === 'preview'}
            className={`workbench-surface-tab ${surface === 'preview' ? 'active' : ''}`}
            title={surface === 'preview' ? 'Return to editor' : 'Preview'}
            aria-label="Preview"
            onClick={() => setRight(true, surface === 'preview' ? 'code' : 'browser')}
          >
            <Globe size={14} strokeWidth={1.6} />
          </button>
        </div>
        <span className="grow" />
        <button
          type="button"
          className={`workbench-action ${explorerOpen ? 'active' : ''}`}
          title={explorerOpen ? 'Hide Explorer' : 'Show Explorer'}
          aria-label={explorerOpen ? 'Hide Explorer' : 'Show Explorer'}
          aria-pressed={explorerOpen}
          onClick={() => setWorkbenchExplorerOpen(!explorerOpen)}
        >
          <FolderTree size={14} strokeWidth={1.6} />
        </button>
        <button
          type="button"
          className={`workbench-action ${terminalOpen ? 'active' : ''}`}
          title={terminalOpen ? 'Hide terminal' : 'Show terminal'}
          aria-label={terminalOpen ? 'Hide terminal' : 'Show terminal'}
          onClick={toggleTerminal}
        >
          <SquareTerminal size={14} strokeWidth={1.6} />
        </button>
        <button
          type="button"
          className={`workbench-action ${chatOpen ? 'active' : ''}`}
          title={chatOpen ? 'Hide Agent chat' : 'Show Agent chat'}
          aria-label={chatOpen ? 'Hide Agent chat' : 'Show Agent chat'}
          aria-pressed={chatOpen}
          onClick={() => setWorkbenchChatOpen(!chatOpen)}
        >
          <MessageSquare size={14} strokeWidth={1.6} />
        </button>
      </div>

      <div className="workbench-body">
        <section className="workbench-editor" aria-label={surface === 'editor' ? 'Code editor' : 'Application preview'}>
          <Suspense fallback={<div className="center"><Spinner /></div>}>
            <CodeView
              explorerOpen={explorerOpen}
              explorerPosition="left"
              showPreview={surface === 'preview'}
            />
          </Suspense>
        </section>
        {chatOpen && (
          <>
            <div
              className="workbench-resize"
              role="separator"
              aria-label="Resize agent panel"
              aria-orientation="vertical"
              aria-valuenow={chatWidth}
              aria-valuemin={300}
              aria-valuemax={900}
              tabIndex={0}
              onPointerDown={onResizeStart}
              onPointerMove={onResizeMove}
              onPointerUp={onResizeEnd}
              onPointerCancel={onResizeEnd}
              onKeyDown={onResizeKeyDown}
            />
            <aside className="workbench-agent" style={{ width: chatWidth }} aria-label="Agent chat">
              <WorkspaceView />
            </aside>
          </>
        )}
      </div>
    </div>
  )
}
