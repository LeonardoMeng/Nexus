import type { PluginHostApi } from '../types'
import { createPointStore, type PointStore } from './store.ts'
import { MemoryStore } from './memory.ts'
import './jsonStore.ts' // registers the JSON backend

/** The Learn store for one host API: shared data + the current person's progress. */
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
      user: () => api.user.current(),
      privacy: {
        ignored: (dir) => api.data.ignored(dir),
        setIgnored: (dir, ignored) => api.data.setIgnored(dir, ignored),
      },
    },
  )
}

/** The tutor's memory about the current person (`users/<id>/memory/`). */
export function createMemoryStore(api: PluginHostApi): MemoryStore {
  return new MemoryStore(
    {
      list: (dir?: string) => api.data.list(dir),
      read: (file: string) => api.data.read(file),
      write: (file: string, contents: string) => api.data.write(file, contents),
      remove: (file: string) => api.data.remove(file),
    },
    () => api.user.current(),
  )
}
