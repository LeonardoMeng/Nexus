import type { PluginHostApi } from '../types'
import { useApp } from '../../store'
import { createPointStore, type PointStore } from './store.ts'
import './jsonStore.ts' // registers the JSON backend

/** Learn's store for one host API: its own questions and schedule, on the harness's learner. */
export function createLearnStore(api: PluginHostApi): PointStore {
  return createPointStore(
    'json',
    {
      list: (dir?: string) => api.data.list(dir),
      read: (file: string) => api.data.read(file),
      write: (file: string, contents: string) => api.data.write(file, contents),
      remove: (file: string) => api.data.remove(file),
    },
    {
      learner: api.learner,
      privacy: {
        ignored: (dir) => api.data.ignored(dir),
        setIgnored: (dir, ignored) => api.data.setIgnored(dir, ignored),
      },
    },
  )
}

let shared: { root: string | null; store: PointStore } | null = null
const listeners = new Set<() => void>()

/**
 * The one store of the open workspace, shared by Learn's screens and its
 * tools, so a question added from Chat is not overwritten by a stale cache.
 */
export function sharedLearnStore(api: PluginHostApi): PointStore {
  const root = useApp.getState().root
  if (!shared || shared.root !== root) shared = { root, store: createLearnStore(api) }
  return shared.store
}

/** Something outside the screens (a tool) changed Learn's own data. */
export function learnChanged(): void {
  for (const listener of listeners) listener()
}

export function onLearnChange(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}
