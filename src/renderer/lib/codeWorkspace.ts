import { create } from 'zustand'

export interface CodeDocument {
  text: string
  original: string
  protectedFile: boolean
  binary: boolean
  truncated: boolean
  loading: boolean
  saving: boolean
  error: string
}

export interface CodeWorkspaceState {
  openPaths: string[]
  documents: Record<string, CodeDocument>
  selected: string | null
}

interface CodeWorkspaceStore {
  workspaces: Record<string, CodeWorkspaceState>
  ensure(workspaceId: string): void
  update(workspaceId: string, updater: (state: CodeWorkspaceState) => CodeWorkspaceState): void
}

const emptyWorkspace = (): CodeWorkspaceState => ({
  openPaths: [],
  documents: {},
  selected: null
})

export const useCodeWorkspace = create<CodeWorkspaceStore>(set => ({
  workspaces: {},
  ensure(workspaceId) {
    set(state => state.workspaces[workspaceId]
      ? state
      : { workspaces: { ...state.workspaces, [workspaceId]: emptyWorkspace() } })
  },
  update(workspaceId, updater) {
    set(state => ({
      workspaces: {
        ...state.workspaces,
        [workspaceId]: updater(state.workspaces[workspaceId] || emptyWorkspace())
      }
    }))
  }
}))
