import { useApp } from '../store'
import { Learner } from './api.ts'
import { MemoryStore } from './memory.ts'
import { KnowledgeStore } from './store.ts'
import type { DataPort } from './types.ts'

/** Storage id of `.nexus/learner/` in the data IPC (see main/ipc.ts). */
const LEARNER_AREA = 'nexus.learner'

const port = (area: string): DataPort & { remove(file: string): Promise<void> } => ({
  list: (dir?: string) => (dir ? window.api.plugins.listDir(area, dir) : window.api.plugins.list(area)),
  read: (file) => window.api.plugins.read(area, file),
  write: (file, contents) => window.api.plugins.write(area, file, contents),
  remove: (file) => window.api.plugins.remove(area, file),
})

let current: { root: string | null; learner: Learner } | null = null

/** The learner of the open workspace; a new one when the workspace changes. */
export function learner(): Learner {
  const root = useApp.getState().root
  if (current && current.root === root) return current.learner
  const data = port(LEARNER_AREA)
  const user = () => window.api.user.get()
  const knowledge = new KnowledgeStore(data, {
    user,
    privacy: {
      ignored: (dir) => window.api.plugins.ignored(LEARNER_AREA, dir),
      setIgnored: (dir, ignored) => window.api.plugins.setIgnored(LEARNER_AREA, dir, ignored),
    },
    // Before the harness owned it, Learn kept all of this.
    legacy: port('learn'),
  })
  const memory = new MemoryStore(data, user)
  current = { root, learner: new Learner(knowledge, memory, (name) => window.api.user.rename(name)) }
  return current.learner
}
