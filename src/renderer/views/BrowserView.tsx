import React, { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, RotateCw, Globe, Lock } from 'lucide-react'
import { api } from '../api'
import { useStore, useWorkspace } from '../store'
import {
  extractSessionPreviewUrls,
  isAllowedSessionPreviewNavigation
} from '@shared/preview'

type BrowserElement = HTMLElement & {
  goBack: () => void
  goForward: () => void
  reload: () => void
  canGoBack: () => boolean
  canGoForward: () => boolean
}

interface PreviewTarget {
  url: string
  origin: string
  command: string
}

export function BrowserView() {
  const browserRef = useRef<BrowserElement | null>(null)
  const workspace = useWorkspace()
  const sessionId = useStore(state => state.sessionId)
  const allProcesses = useStore(state => state.processes)
  const [outputs, setOutputs] = useState<Record<string, string>>({})
  const [scanRevision, setScanRevision] = useState(0)
  const [scanError, setScanError] = useState('')
  const [selectedUrl, setSelectedUrl] = useState('')
  const [pageTitle, setPageTitle] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [canBack, setCanBack] = useState(false)
  const [canForward, setCanForward] = useState(false)

  const processes = useMemo(
    () => allProcesses.filter(process =>
      process.workspaceId === workspace?.id
      && !!sessionId
      && process.sessionId === sessionId
    ),
    [allProcesses, sessionId, workspace?.id]
  )
  const processIds = processes.map(process => process.id).join('\0')

  useEffect(() => {
    let active = true
    const ids = processIds ? processIds.split('\0') : []
    const relevantIds = new Set(ids)

    setOutputs({})
    setScanError('')

    const off = api.on('process:output', event => {
      if (!relevantIds.has(event.id)) return
      setOutputs(current => ({
        ...current,
        [event.id]: `${current[event.id] || ''}${event.chunk}`.slice(-200_000)
      }))
    })

    Promise.all(ids.map(async id => [id, await api.processOutput(id)] as const))
      .then(entries => {
        if (!active) return
        setOutputs(current => {
          const next = { ...current }
          for (const [id, output] of entries) {
            next[id] = `${output}\n${next[id] || ''}`.slice(-200_000)
          }
          return next
        })
      })
      .catch(loadError => {
        if (active) {
          setScanError(
            loadError instanceof Error
              ? loadError.message
              : 'Could not inspect this session’s server output.'
          )
        }
      })

    return () => {
      active = false
      off()
    }
  }, [processIds, scanRevision])

  const targets = useMemo(() => {
    const found = new Map<string, PreviewTarget>()

    for (const process of processes) {
      for (const url of extractSessionPreviewUrls(outputs[process.id] || '')) {
        const origin = new URL(url).origin
        if (!found.has(origin)) {
          found.set(origin, {
            url,
            origin,
            command: process.command
          })
        }
      }
    }

    return [...found.values()]
  }, [outputs, processes])

  useEffect(() => {
    if (!targets.some(target => target.url === selectedUrl)) {
      setSelectedUrl(targets[0]?.url || '')
    }
  }, [selectedUrl, targets])

  const target = targets.find(item => item.url === selectedUrl)
  const allowedOrigins = useMemo(
    () => new Set(targets.map(item => item.origin)),
    [targets]
  )
  const allowedOriginsRef = useRef(allowedOrigins)
  allowedOriginsRef.current = allowedOrigins

  useEffect(() => {
    setError('')
    setPageTitle('')
    setLoading(!!target)
    setCanBack(false)
    setCanForward(false)

    const browser = browserRef.current
    if (!browser || !target) return

    const updateNavigation = () => {
      try {
        setCanBack(browser.canGoBack())
        setCanForward(browser.canGoForward())
      } catch {
        setCanBack(false)
        setCanForward(false)
      }
    }

    const onStart = () => {
      setLoading(true)
      setError('')
    }
    const onStop = () => {
      setLoading(false)
      updateNavigation()
    }
    const onTitle = (event: Event) => {
      const title = (event as Event & { title?: string }).title
      if (typeof title === 'string' && title.trim()) setPageTitle(title)
    }
    const onFail = (event: Event) => {
      const failure = event as Event & {
        errorCode?: number
        errorDescription?: string
        isMainFrame?: boolean
      }
      if (failure.errorCode !== -3 && failure.isMainFrame !== false) {
        setError(failure.errorDescription || 'Unable to load this preview.')
      }
      setLoading(false)
    }
    const onBlockedNavigation = (event: Event) => {
      const url = (event as Event & { url?: string }).url
      if (!url || !isAllowedSessionPreviewNavigation(url, allowedOriginsRef.current)) {
        event.preventDefault()
        setError('Navigation outside this session’s local preview is blocked.')
      }
    }

    browser.addEventListener('did-start-loading', onStart)
    browser.addEventListener('did-stop-loading', onStop)
    browser.addEventListener('did-navigate', updateNavigation)
    browser.addEventListener('did-navigate-in-page', updateNavigation)
    browser.addEventListener('page-title-updated', onTitle)
    browser.addEventListener('did-fail-load', onFail)
    browser.addEventListener('will-navigate', onBlockedNavigation)
    browser.addEventListener('will-redirect', onBlockedNavigation)

    return () => {
      browser.removeEventListener('did-start-loading', onStart)
      browser.removeEventListener('did-stop-loading', onStop)
      browser.removeEventListener('did-navigate', updateNavigation)
      browser.removeEventListener('did-navigate-in-page', updateNavigation)
      browser.removeEventListener('page-title-updated', onTitle)
      browser.removeEventListener('did-fail-load', onFail)
      browser.removeEventListener('will-navigate', onBlockedNavigation)
      browser.removeEventListener('will-redirect', onBlockedNavigation)
    }
  }, [selectedUrl, sessionId])

  return (
    <div className="browser-view">
      <div className="browser-tabs" role="tablist" aria-label="Session preview tabs">
        {targets.map(item => (
          <button
            key={item.origin}
            type="button"
            className={`browser-tab ${item.url === selectedUrl ? 'active' : ''}`}
            role="tab"
            aria-selected={item.url === selectedUrl}
            title={item.command}
            onClick={() => setSelectedUrl(item.url)}
          >
            <Globe size={14} strokeWidth={1.5} />
            <span>{item.url === selectedUrl && pageTitle ? pageTitle : new URL(item.url).host}</span>
          </button>
        ))}
        {targets.length === 0 && (
          <span className="browser-tab browser-tab-empty">
            <Globe size={14} strokeWidth={1.5} />
            <span>Preview</span>
          </span>
        )}
      </div>
      <div className="browser-toolbar">
        <button
          type="button"
          className="browser-control"
          disabled={!target || !canBack}
          title="Back"
          onClick={() => browserRef.current?.goBack()}
        >
          <ArrowLeft size={15} />
        </button>
        <button
          type="button"
          className="browser-control"
          disabled={!target || !canForward}
          title="Forward"
          onClick={() => browserRef.current?.goForward()}
        >
          <ArrowRight size={15} />
        </button>
        <button
          type="button"
          className="browser-control"
          disabled={!target}
          title={target ? 'Reload preview' : 'Rescan session processes'}
          onClick={() => target
            ? browserRef.current?.reload()
            : setScanRevision(revision => revision + 1)}
        >
          <RotateCw size={14} className={loading ? 'spinning' : undefined} />
        </button>

        <div className="browser-address" title={target?.url || 'No session preview'}>
          <Lock size={12} />
          <span>{target?.url || 'Waiting for a session preview'}</span>
        </div>

        <span className="browser-title" title={pageTitle || target?.command}>
          {loading ? 'Loading…' : pageTitle || target?.command || 'Session preview'}
        </span>
      </div>

      <div className="browser-content">
        {target ? (
          <>
            {error && (
              <div className="browser-error">
                <Globe size={18} />
                <span>{error}</span>
                <button type="button" onClick={() => browserRef.current?.reload()}>
                  Retry
                </button>
              </div>
            )}
            {React.createElement('webview' as any, {
              key: `${sessionId}:${target.url}`,
              ref: browserRef,
              src: target.url,
              partition: `persist:nextc-preview-${sessionId}`,
              className: 'browser-webview',
              webpreferences: 'contextIsolation=yes,sandbox=yes,nodeIntegration=no'
            })}
          </>
        ) : (
          <div className="browser-empty">
            <Globe size={22} />
            <strong>No preview found for this session</strong>
            <span>
              Start the app in this session’s terminal. Local development URLs printed by the server will appear here.
            </span>
            {scanError && <span className="browser-empty-error">{scanError}</span>}
            <button type="button" onClick={() => setScanRevision(revision => revision + 1)}>
              Scan again
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
