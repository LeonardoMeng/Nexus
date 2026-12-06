import type { PluginHostApi } from '../types'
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
