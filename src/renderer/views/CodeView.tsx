
import { useCallback, useEffect, useRef, useState } from 'react'
import {
  AlignLeft,
  ChevronDown,
  ChevronRight,
  CircleAlert,
  FileCode2,
  FileText,
  Folder,
  Pencil,
  Search,
  Save,
  RefreshCw,
  ExternalLink,
  X
} from 'lucide-react'
import Editor, { type OnMount } from '@monaco-editor/react'
import type { TreeEntry, WorkspaceTypeScriptConfig } from '@shared/types'
import { api } from '../api'
import { useStore, useWorkspace } from '../store'
import { Empty, Spinner } from '../components/ui'
import { useCodeWorkspace, type CodeWorkspaceState } from '../lib/codeWorkspace'
import {
  configureMonacoTheme,
  configureWorkspaceTypeScriptOptions,
  monaco,
  monacoThemeName
} from '../lib/monaco'
import { BrowserView } from './BrowserView'

const LANGUAGE_BY_EXTENSION: Record<string, string> = {
  js: 'javascript', jsx: 'javascript', mjs: 'javascript', cjs: 'javascript',
  ts: 'typescript', tsx: 'typescript', mts: 'typescript', cts: 'typescript',
  html: 'html', htm: 'html', css: 'css', scss: 'scss', less: 'less',
  json: 'json', jsonc: 'json', md: 'markdown', py: 'python', go: 'go',
  rs: 'rust', java: 'java', c: 'c', h: 'c', cpp: 'cpp', hpp: 'cpp',
  cs: 'csharp', php: 'php', rb: 'ruby', sh: 'shell', ps1: 'powershell',
  xml: 'xml', yaml: 'yaml', yml: 'yaml', sql: 'sql'
}

const languageForPath = (filePath: string) => {
  const extension = filePath.split('.').pop()?.toLowerCase() || ''
  return LANGUAGE_BY_EXTENSION[extension] || 'plaintext'
}

const modelPathFor = (workspaceId: string, filePath: string) =>
  `file:///nextc/${encodeURIComponent(workspaceId)}/${filePath
    .split('/')
    .map(encodeURIComponent)
    .join('/')}`

const EMPTY_OPEN_PATHS: string[] = []

type CodeProblem = {
  path: string
  line: number
  column: number
  message: string
  severity: 'error' | 'warning' | 'info'
}

const EDITOR_OPTIONS = {
  automaticLayout: true,
  bracketPairColorization: { enabled: true },
  cursorBlinking: 'smooth' as const,
  fontFamily: 'ui-monospace, monospace',
  fontSize: 12,
  formatOnPaste: true,
  formatOnType: true,
  glyphMargin: true,
  minimap: { enabled: true, scale: 0.8 },
  scrollBeyondLastLine: false,
  smoothScrolling: true,
  suggestOnTriggerCharacters: true,
  tabSize: 2,
  wordWrap: 'off' as const
}

function FileNode({
  wsId,
  entry,
  depth,
  selected,
  onOpen
}: {
  wsId: string
  entry: TreeEntry
  depth: number
  selected: string | null
  onOpen: (path: string) => void
}) {
  const [expanded, setExpanded] = useState(false)
  const [children, setChildren] = useState<TreeEntry[] | null>(null)
  const [loadError, setLoadError] = useState('')
  const tick = useStore(s => s.filesTick)

  useEffect(() => {
    if (!expanded) return

    let active = true
    setChildren(null)
    setLoadError('')

    api.listDir(wsId, entry.path)
      .then(items => {
        if (active) setChildren(items)
      })
      .catch(error => {
        if (active) {
          setChildren([])
          setLoadError(error instanceof Error ? error.message : 'Could not load this folder.')
        }
      })

    return () => { active = false }
  }, [expanded, wsId, entry.path, tick])

  const childContent = loadError
    ? <div className="tree-load tree-error">{loadError}</div>
    : children === null
      ? <div className="tree-load"><Spinner size={12} /></div>
      : children.length === 0
        ? <div className="tree-load">Empty folder</div>
        : children.map(child => (
          <FileNode
            key={`${wsId}:${child.path}`}
            wsId={wsId}
            entry={child}
            depth={depth + 1}
            selected={selected}
            onOpen={onOpen}
          />
        ))

  return (
    <div>
      <button
        className={`tree-row ${selected === entry.path ? 'sel' : ''}`}
        style={{ paddingLeft: 10 + depth * 14 }}
        onClick={() => {
          if (entry.dir) setExpanded(v => !v)
          else onOpen(entry.path)
        }}
      >
        {entry.dir
          ? expanded
            ? <ChevronDown size={12} />
            : <ChevronRight size={12} />
          : <span className="tree-gap" />}

        {entry.dir
          ? <Folder size={13} className="tree-folder" />
          : <FileCode2 size={13} className="tree-file" />}

        <span className="tree-name">{entry.name}</span>
      </button>

      {expanded && childContent}
    </div>
  )
}

export function CodeView({
  explorerOpen = true,
  explorerPosition = 'bottom',
  showPreview = false
}: {
  explorerOpen?: boolean
  explorerPosition?: 'left' | 'bottom'
  showPreview?: boolean
}) {
  const ws = useWorkspace()
  const [root, setRoot] = useState<TreeEntry[] | null>(null)
  const [rootError, setRootError] = useState('')
  const [problemsOpen, setProblemsOpen] = useState(false)
  const [problems, setProblems] = useState<CodeProblem[]>([])
  const [projectIndex, setProjectIndex] = useState({
    loading: false,
    indexed: 0,
    limited: false,
    declarations: 0,
    declarationsLimited: false,
    projects: 0,
    error: '',
    configWarning: ''
  })
  const editorState = useCodeWorkspace(state =>
    ws ? state.workspaces[ws.id] : undefined
  )
  const openPaths = editorState?.openPaths || EMPTY_OPEN_PATHS
  const documents = editorState?.documents || {}
  const selected = editorState?.selected || null
  const appTheme = useStore(state => state.settings?.appearance.theme)
  const [editorTheme, setEditorTheme] = useState('vs')
  const openPathsRef = useRef<string[]>([])
  const opening = useRef(new Set<string>())
  const workspaceIdRef = useRef(ws?.id)
  const saveRef = useRef<(() => Promise<void>) | null>(null)
  const editorRef = useRef<monaco.editor.IStandaloneCodeEditor | null>(null)
  const workspaceModels = useRef(new Map<string, monaco.editor.ITextModel>())
  const workspaceConfigRef = useRef<{
    workspaceId: string
    signature: string
    config: WorkspaceTypeScriptConfig
  } | null>(null)
  workspaceIdRef.current = ws?.id
  openPathsRef.current = openPaths
  const activeDocument = selected ? documents[selected] : undefined
  const dirty = !!activeDocument && activeDocument.text !== activeDocument.original
  const filesTick = useStore(s => s.filesTick)
  const explorerTarget = useStore(s => s.explorerTarget)
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      setEditorTheme(configureMonacoTheme(appTheme))
    })
    return () => cancelAnimationFrame(frame)
  }, [appTheme])
  const updateEditor = (
    workspaceId: string,
    updater: (state: CodeWorkspaceState) => CodeWorkspaceState
  ) => useCodeWorkspace.getState().update(workspaceId, updater)
  const selectFile = (path: string) => {
    if (!ws) return
    updateEditor(ws.id, state => ({ ...state, selected: path }))
  }
  const workspaceId = ws?.id
  const refreshProblems = useCallback(() => {
    if (!workspaceId) {
      setProblems([])
      return
    }

    const uriPrefix = `file:///nextc/${encodeURIComponent(workspaceId)}/`
    const nextProblems = monaco.editor.getModelMarkers({})
      .flatMap(marker => {
        const resource = marker.resource.toString()
        if (!resource.startsWith(uriPrefix)) return []

        const path = openPaths.find(candidate => modelPathFor(workspaceId, candidate) === resource)
        if (!path) return []

        return [{
          path,
          line: marker.startLineNumber,
          column: marker.startColumn,
          message: marker.message,
          severity: marker.severity === monaco.MarkerSeverity.Error
            ? 'error' as const
            : marker.severity === monaco.MarkerSeverity.Warning
              ? 'warning' as const
              : 'info' as const
        }]
      })
      .sort((a, b) =>
        a.path.localeCompare(b.path)
        || a.line - b.line
        || a.column - b.column
      )

    setProblems(nextProblems)
  }, [openPaths, workspaceId])

  useEffect(() => {
    refreshProblems()
    if (!workspaceId) return

    const uriPrefix = `file:///nextc/${encodeURIComponent(workspaceId)}/`
    const subscription = monaco.editor.onDidChangeMarkers(resources => {
      if (resources.some(resource => resource.toString().startsWith(uriPrefix))) {
        refreshProblems()
      }
    })
    return () => subscription.dispose()
  }, [refreshProblems, workspaceId])

  useEffect(() => {
    if (!workspaceId) {
      setProjectIndex({
        loading: false,
        indexed: 0,
        limited: false,
        declarations: 0,
        declarationsLimited: false,
        projects: 0,
        error: '',
        configWarning: ''
      })
      return
    }

    let active = true
    setProjectIndex(current => ({ ...current, loading: true, error: '' }))
    api.getWorkspaceEditorFiles(workspaceId)
      .then(result => {
        if (!active) return

        const configSignature = JSON.stringify(result.config)
        if (
          workspaceConfigRef.current?.workspaceId !== workspaceId
          || workspaceConfigRef.current.signature !== configSignature
        ) {
          workspaceConfigRef.current = {
            workspaceId,
            signature: configSignature,
            config: result.config
          }
        }
        configureWorkspaceTypeScriptOptions(
          workspaceId,
          result.config,
          useCodeWorkspace.getState().workspaces[workspaceId]?.selected || ''
        )

        const latestState = useCodeWorkspace.getState().workspaces[workspaceId]
        const indexedFiles = [...result.files, ...result.declarations, ...result.packageJsons]
        const sourcePaths = new Set(indexedFiles.map(file => file.path))

        for (const file of indexedFiles) {
          const uri = monaco.Uri.parse(modelPathFor(workspaceId, file.path))
          const isDependencyFile = file.path.startsWith('node_modules/')
          const document = isDependencyFile
            ? undefined
            : latestState?.documents[file.path]
          const text = document && document.text !== document.original
            ? document.text
            : file.text
          const existing = workspaceModels.current.get(file.path)
            || monaco.editor.getModel(uri)
          const model = existing
            || monaco.editor.createModel(
              text,
              isDependencyFile && file.path.endsWith('/package.json')
                ? 'json'
                : languageForPath(file.path),
              uri
            )

          if (
            existing
            && latestState?.selected !== file.path
            && existing.getValue() !== text
          ) {
            existing.setValue(text)
          }
          workspaceModels.current.set(file.path, model)
        }

        for (const [filePath, model] of workspaceModels.current) {
          if (sourcePaths.has(filePath) || latestState?.openPaths.includes(filePath)) continue
          model.dispose()
          workspaceModels.current.delete(filePath)
        }

        setProjectIndex({
          loading: false,
          indexed: result.files.length,
          limited: result.limited,
          declarations: result.declarations.length,
          declarationsLimited: result.declarationsLimited,
          projects: result.config.projects.length,
          error: '',
          configWarning: result.config.error
        })
      })
      .catch(error => {
        if (active) {
          setProjectIndex(current => ({
            ...current,
            loading: false,
            error: error instanceof Error ? error.message : 'Could not index project files.'
          }))
        }
      })

    return () => { active = false }
  }, [filesTick, workspaceId])

  useEffect(() => {
    const workspaceConfig = workspaceConfigRef.current
    if (workspaceId && workspaceConfig?.workspaceId === workspaceId) {
      configureWorkspaceTypeScriptOptions(workspaceId, workspaceConfig.config, selected || '')
    }
  }, [selected, workspaceId])

  useEffect(() => {
    return () => {
      for (const model of workspaceModels.current.values()) model.dispose()
      workspaceModels.current.clear()
    }
  }, [workspaceId])

  const runEditorAction = (actionId: string) => {
    const action = editorRef.current?.getAction(actionId)
    if (action) void action.run()
  }

  const goToProblem = (problem: CodeProblem) => {
    selectFile(problem.path)
    requestAnimationFrame(() => requestAnimationFrame(() => {
      const editor = editorRef.current
      if (!editor) return
      editor.setPosition({ lineNumber: problem.line, column: problem.column })
      editor.revealLineInCenter(problem.line)
      editor.focus()
    }))
  }

  useEffect(() => {
    if (ws) useCodeWorkspace.getState().ensure(ws.id)
  }, [ws?.id])

  useEffect(() => {
    let active = true

    if (!ws) {
      setRoot(null)
      return () => { active = false }
    }

    setRoot(null)
    setRootError('')

    api.listDir(ws.id, '')
      .then(items => {
        if (active) setRoot(items)
      })
      .catch(error => {
        if (active) {
          setRoot([])
          setRootError(error instanceof Error ? error.message : 'Could not load project files.')
        }
      })

    return () => { active = false }
  }, [ws?.id, filesTick])

  const openFile = async (path: string) => {
    if (!ws) return

    const workspaceId = ws.id
    const currentState = useCodeWorkspace.getState().workspaces[workspaceId]
    const nextPaths = currentState?.openPaths.includes(path)
      ? currentState.openPaths
      : [...(currentState?.openPaths || []), path]
    updateEditor(workspaceId, state => ({
      ...state,
      selected: path,
      openPaths: nextPaths
    }))
    if (workspaceIdRef.current === workspaceId) openPathsRef.current = nextPaths

    const requestKey = `${workspaceId}\0${path}`
    if (currentState?.documents[path] || opening.current.has(requestKey)) return

    opening.current.add(requestKey)
    updateEditor(workspaceId, state => ({
      ...state,
      documents: {
        ...state.documents,
        [path]: {
          text: '',
          original: '',
          protectedFile: false,
          binary: false,
          truncated: false,
          loading: true,
          saving: false,
          error: ''
        }
      }
    }))

    try {
      const document = await api.readFileForView(workspaceId, path)
      if (workspaceIdRef.current !== workspaceId || !openPathsRef.current.includes(path)) return
      updateEditor(workspaceId, state => ({
        ...state,
        documents: {
          ...state.documents,
          [path]: {
            text: document.text,
            original: document.text,
            protectedFile: document.protected,
            binary: document.binary,
            truncated: document.truncated,
            loading: false,
            saving: false,
            error: ''
          }
        }
      }))
    } catch (error) {
      if (workspaceIdRef.current === workspaceId && openPathsRef.current.includes(path)) {
        updateEditor(workspaceId, state => {
          const current = state.documents[path]
          if (!current) return state
          return {
            ...state,
            documents: {
              ...state.documents,
              [path]: {
                ...current,
                loading: false,
                error: error instanceof Error ? error.message : 'Could not open file.'
              }
            }
          }
        })
      }
    } finally {
      opening.current.delete(requestKey)
    }
  }

  useEffect(() => {
    if (explorerTarget?.path) {
        void openFile(explorerTarget.path)
    }
  }, [explorerTarget?.path])

  const updateDocument = (path: string, text: string) => {
    if (!ws) return
    updateEditor(ws.id, state => {
      const document = state.documents[path]
      return document
        ? {
            ...state,
            documents: {
              ...state.documents,
              [path]: { ...document, text, error: '' }
            }
          }
        : state
    })
  }

  const save = async (path = selected) => {
    if (!ws || !path) return
    const workspaceId = ws.id
    const document = useCodeWorkspace.getState().workspaces[workspaceId]?.documents[path]
    if (
      !document
      || document.text === document.original
      || document.protectedFile
      || document.binary
      || document.truncated
      || document.saving
    ) return

    const textToSave = document.text
    updateEditor(workspaceId, state => ({
      ...state,
      documents: {
        ...state.documents,
        [path]: { ...state.documents[path], saving: true, error: '' }
      }
    }))
    try {
      await api.writeFileForView(workspaceId, path, textToSave)
      updateEditor(workspaceId, state => {
        const latest = state.documents[path]
        return latest
          ? {
              ...state,
              documents: {
                ...state.documents,
                [path]: { ...latest, original: textToSave, saving: false, error: '' }
              }
            }
          : state
      })
      useStore.setState(s => ({ filesTick: s.filesTick + 1 }))
      useStore.getState().toast('File saved.', 'ok')
    } catch (error) {
      updateEditor(workspaceId, state => {
        const latest = state.documents[path]
        return latest
          ? {
              ...state,
              documents: {
                ...state.documents,
                [path]: {
                  ...latest,
                  saving: false,
                  error: error instanceof Error ? error.message : 'Could not save file.'
                }
              }
            }
          : state
      })
    }
  }

  saveRef.current = () => save()

  const onEditorMount: OnMount = (editor, monaco) => {
    editorRef.current = editor
    editor.onDidDispose(() => {
      if (editorRef.current === editor) editorRef.current = null
    })
    editor.addCommand(
      monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS,
      () => { void saveRef.current?.() }
    )
  }

  const closeTab = (path: string) => {
    if (!ws) return
    const workspaceId = ws.id
    const current = useCodeWorkspace.getState().workspaces[workspaceId]
    const document = current?.documents[path]
    if (
      document
      && document.text !== document.original
      && !window.confirm(`Discard unsaved changes to ${path}?`)
    ) return

    if (document && document.text !== document.original) {
      const model = workspaceModels.current.get(path)
      if (model) model.setValue(document.original)
    }

    const currentPaths = current?.openPaths || []
    const index = currentPaths.indexOf(path)
    const next = currentPaths.filter(item => item !== path)
    openPathsRef.current = next
    updateEditor(workspaceId, state => {
      const remaining = { ...state.documents }
      delete remaining[path]
      return {
        ...state,
        openPaths: next,
        documents: remaining,
        selected: state.selected === path
          ? next[Math.min(index, next.length - 1)] || null
          : state.selected
      }
    })
  }

  if (!ws) return null
  const supportsTypeScriptActions = !!selected
    && ['typescript', 'javascript'].includes(languageForPath(selected))
  const canUseTypeScriptActions = supportsTypeScriptActions
    && !!activeDocument
    && !activeDocument.loading
    && !activeDocument.binary
    && !activeDocument.protectedFile
    && !activeDocument.truncated
    && !activeDocument.error

  return (
      <div className={`code-workspace ${explorerPosition === 'left' ? 'code-workspace-horizontal' : ''} ${!explorerOpen ? 'no-explorer' : ''}`}>
          <div className="explorer-main code-editor-panel">
              {showPreview ? <BrowserView /> : selected ? (
                  <>
                      <div className="code-editor-head">
                          <div className="code-tabs" role="tablist">
                              {openPaths.map(path => {
                                  const document = documents[path]
                                  return (
                                      <div
                                          key={path}
                                          className={`code-tab ${path === selected ? 'active' : ''}`}
                                      >
                                          <button
                                              type="button"
                                              className="code-tab-label"
                                              role="tab"
                                              aria-selected={path === selected}
                                              title={path}
                                              onClick={() => selectFile(path)}
                                          >
                                              {document && document.text !== document.original
                                                  ? <span className="code-unsaved" title="Unsaved changes" />
                                                  : <FileText size={13} />}
                                              <span>{path.split('/').pop()}</span>
                                          </button>
                                          <button
                                              type="button"
                                              className="code-tab-close"
                                              title={`Close ${path}`}
                                              aria-label={`Close ${path}`}
                                              onClick={() => closeTab(path)}
                                          >
                                              <X size={12} />
                                          </button>
                                      </div>
                                  )
                              })}
                          </div>

                          <div className="code-editor-actions">
                              {canUseTypeScriptActions && (
                                  <>
                                      <button
                                          type="button"
                                          title="Go to Definition (F12)"
                                          aria-label="Go to Definition"
                                          onClick={() => runEditorAction('editor.action.goToDeclaration')}
                                      >
                                          <FileCode2 size={14} />
                                      </button>
                                      <button
                                          type="button"
                                          title="Find References (Shift+F12)"
                                          aria-label="Find References"
                                          onClick={() => runEditorAction('editor.action.referenceSearch.trigger')}
                                      >
                                          <Search size={14} />
                                      </button>
                                      <button
                                          type="button"
                                          title="Rename Symbol (F2)"
                                          aria-label="Rename Symbol"
                                          onClick={() => runEditorAction('editor.action.rename')}
                                      >
                                          <Pencil size={14} />
                                      </button>
                                      <button
                                          type="button"
                                          title="Format Document (Shift+Alt+F)"
                                          aria-label="Format Document"
                                          onClick={() => runEditorAction('editor.action.formatDocument')}
                                      >
                                          <AlignLeft size={14} />
                                      </button>
                                  </>
                              )}
                              <button
                                  type="button"
                                  className={`code-problems-toggle ${problemsOpen ? 'active' : ''}`}
                                  title="Toggle Problems"
                                  aria-label={`Toggle Problems, ${problems.length} total`}
                                  aria-expanded={problemsOpen}
                                  onClick={() => setProblemsOpen(value => !value)}
                              >
                                  <CircleAlert size={14} />
                                  <span>{problems.length}</span>
                              </button>
                              <button
                                  type="button"
                                  title="Show in file manager"
                                  onClick={() => void api.revealInOs(ws.id, selected)}
                              >
                                  <ExternalLink size={14} />
                              </button>
                              <button
                                  className="code-save"
                                  disabled={
                                      !dirty
                                      || !activeDocument
                                      || activeDocument.saving
                                      || activeDocument.protectedFile
                                      || activeDocument.binary
                                      || activeDocument.truncated
                                  }
                                  onClick={() => void save()}
                              >
                                  <Save size={13} />
                                  {activeDocument?.saving ? 'Saving…' : 'Save'}
                              </button>
                          </div>
                      </div>

                      {!activeDocument || activeDocument.loading ? (
                          <div className="center"><Spinner /></div>
                      ) : activeDocument.binary ? (
                          <Empty title="Binary file">
                              This file cannot be edited as text.
                          </Empty>
                      ) : activeDocument.protectedFile ? (
                          <Empty title="Protected file">
                              This file is protected and cannot be edited.
                          </Empty>
                      ) : (
                          <>
                              {activeDocument.truncated && (
                                  <div className="code-warning">
                                      This file exceeds the editor's 600 KB limit. Editing is disabled.
                                  </div>
                              )}

                              <div className="code-editor-body">
                                  <Editor
                                      className="code-monaco"
                                      height="100%"
                                      width="100%"
                                      path={modelPathFor(ws.id, selected)}
                                      language={languageForPath(selected)}
                                      theme={editorTheme || monacoThemeName(appTheme)}
                                      value={activeDocument.text}
                                      onChange={value => updateDocument(selected, value || '')}
                                      onMount={onEditorMount}
                                      onValidate={refreshProblems}
                                      keepCurrentModel={workspaceModels.current.has(selected)}
                                      loading={<div className="center"><Spinner /></div>}
                                      options={{
                                          ...EDITOR_OPTIONS,
                                          readOnly: activeDocument.truncated
                                      }}
                                  />
                              </div>
                          </>
                      )}

                      {activeDocument?.error && (
                          <div className="code-error">{activeDocument.error}</div>
                      )}
                  </>
              ) : (
                  <Empty icon={<FileCode2 size={22} />} title="Select a file">
                      Choose a file from the explorer below to start editing.
                  </Empty>
              )}
          </div>

          {problemsOpen && (
              <section className="code-problems" aria-label="Problems">
                  <div className="code-problems-head">
                      <strong>Problems</strong>
                      <span>{problems.length}</span>
                      <button
                          type="button"
                          title="Close Problems"
                          aria-label="Close Problems"
                          onClick={() => setProblemsOpen(false)}
                      >
                          <X size={13} />
                      </button>
                  </div>
                  {problems.length === 0 ? (
                      <div className="code-problems-empty">
                          No problems in open files.
                      </div>
                  ) : (
                      <div className="code-problems-list">
                          {problems.map((problem, index) => (
                              <button
                                  type="button"
                                  key={`${problem.path}:${problem.line}:${problem.column}:${index}`}
                                  className={`code-problem-row ${problem.severity}`}
                                  title={`${problem.path}:${problem.line}:${problem.column}`}
                                  onClick={() => goToProblem(problem)}
                              >
                                  <CircleAlert size={13} />
                                  <span className="code-problem-message">{problem.message}</span>
                                  <span className="code-problem-location">
                                      {problem.path}:{problem.line}:{problem.column}
                                  </span>
                              </button>
                          ))}
                      </div>
                  )}
              </section>
          )}

          {explorerOpen && (
              <div className="code-explorer open">
                  <div className="code-explorer-tree">
                      <div className="code-sidebar-head">
                          <span>Project files</span>
                          <span
                              className={`code-index-status ${projectIndex.error ? 'error' : projectIndex.configWarning || projectIndex.declarationsLimited ? 'warning' : ''}`}
                              title={
                                  projectIndex.error
                                  || projectIndex.configWarning
                                  || (projectIndex.declarationsLimited
                                      ? 'Some declarations or package metadata were omitted by editor indexing limits.'
                                      : '')
                                  || (projectIndex.limited
                                      ? 'Some source files were omitted by the project indexing limits.'
                                      : 'TypeScript and JavaScript files and installed type declarations are indexed for editor support.')
                              }
                          >
                              {projectIndex.loading
                                  ? 'Indexing…'
                                  : projectIndex.error
                                      ? 'Index failed'
                                      : projectIndex.configWarning
                                          ? 'Config warning'
                                          : projectIndex.declarationsLimited
                                              ? 'Types limited'
                                              : `${projectIndex.indexed} TS/JS${projectIndex.limited ? '+' : ''}${projectIndex.declarations ? ` · ${projectIndex.declarations} types` : ''}${projectIndex.projects > 1 ? ` · ${projectIndex.projects} projects` : ''}`}
                          </span>
                          <button
                              title="Refresh files"
                              onClick={() => useStore.setState(state => ({ filesTick: state.filesTick + 1 }))}
                          >
                              <RefreshCw size={13} />
                          </button>
                      </div>
                      {rootError ? (
                          <div className="tree-load tree-error">{rootError}</div>
                      ) : root === null ? (
                          <div className="tree-load"><Spinner size={12} /></div>
                      ) : root.length === 0 ? (
                          <div className="tree-load">No visible project files</div>
                      ) : (
                          root.map(entry => (
                              <FileNode
                                  key={`${ws.id}:${entry.path}`}
                                  wsId={ws.id}
                                  entry={entry}
                                  depth={0}
                                  selected={selected}
                                  onOpen={openFile}
                              />
                          ))
                      )}
                  </div>
              </div>
          )}

    </div>
  )
}
