import { useEffect, useMemo, useState } from 'react'
import type { PluginHostApi } from '../types'
import { createPointStore, type PointStore } from './store.ts'
import { JsonPointStore } from './jsonStore.ts'
import { buildTopics, type Topic } from './topics.ts'
import { ensureQuestions } from './questions.ts'
import type { LearnSettings, Point, Question, ReviewLog, StoredTopic } from './types.ts'

/** Adapts the host data port to the store's `DataPort` contract. */
function portFrom(api: PluginHostApi) {
  return {
    list: () => api.data.list(),
    read: (file: string) => api.data.read(file),
    write: (file: string, contents: string) => api.data.write(file, contents),
  }
}

export interface LearnState {
  store: PointStore
  points: Point[]
  questions: Question[]
  logs: ReviewLog[]
  topics: Topic[]
  storedTopics: StoredTopic[]
  settings: LearnSettings | null
  loading: boolean
  reload: () => Promise<void>
  /** Re-reads the workspace and returns the fresh values (state may lag). */
  scan: () => Promise<{ topics: Topic[]; storedTopics: StoredTopic[] }>
}

/**
 * Loads everything the plugin's screens need: the store, the points and the
 * topic tree derived from the workspace.
 */
export function useLearn(api: PluginHostApi): LearnState {
  const store = useMemo(() => {
    JsonPointStore // keep the backend module imported for its registration side effect
    return createPointStore('json', portFrom(api))
  }, [api])

  const [points, setPoints] = useState<Point[]>([])
  const [questions, setQuestions] = useState<Question[]>([])
  const [logs, setLogs] = useState<ReviewLog[]>([])
  const [topics, setTopics] = useState<Topic[]>([])
  const [storedTopics, setStoredTopics] = useState<StoredTopic[]>([])
  const [settings, setSettings] = useState<LearnSettings | null>(null)
  const [loading, setLoading] = useState(true)

  const reload = async (): Promise<void> => {
    await store.init()
    const [nextPoints, nextSettings] = await Promise.all([store.all(), store.readSettings()])
    setPoints(nextPoints)
    setSettings(nextSettings)

    // Every point gets its default question the first time it is seen.
    setLogs(await store.allLogs())
    const existing = await store.allQuestions()
    const missing = ensureQuestions(nextPoints, existing)
    if (missing.length > 0) await store.upsertQuestions(missing)
    setQuestions(missing.length > 0 ? [...existing, ...missing] : existing)
    setStoredTopics(await store.allTopics())

    const pages = await api.workspace.pages()
    const sources = await Promise.all(
      flatten(pages).map(async (page) => ({
        relPath: page.relPath,
        title: page.title,
        headings: await api.workspace.outline(page.relPath).catch(() => []),
      })),
    )
    const nextTopics = buildTopics(sources)
    setTopics(nextTopics)
    setLoading(false)
  }

  const scan = async (): Promise<{ topics: Topic[]; storedTopics: StoredTopic[] }> => {
    const pages = await api.workspace.pages()
    const sources = await Promise.all(
      flatten(pages).map(async (page) => ({
        relPath: page.relPath,
        title: page.title,
        headings: await api.workspace.outline(page.relPath).catch(() => []),
      })),
    )
    const fresh = buildTopics(sources)
    const stored = await store.allTopics()
    setTopics(fresh)
    setStoredTopics(stored)
    return { topics: fresh, storedTopics: stored }
  }

  useEffect(() => {
    void reload()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [store])

  return { store, points, questions, logs, topics, storedTopics, settings, loading, reload, scan }
}

function flatten(nodes: import('@nl/core').PageNode[]): import('@nl/core').PageNode[] {
  return nodes.flatMap((node) => [node, ...flatten(node.children)])
}
