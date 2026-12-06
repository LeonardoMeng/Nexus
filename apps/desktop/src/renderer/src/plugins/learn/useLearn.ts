import { useEffect, useMemo, useState } from 'react'
import type { PluginHostApi } from '../types'
import { createPointStore, type PointStore } from './store.ts'
import { JsonPointStore } from './jsonStore.ts'
import type { Topic } from './topics.ts'
import type {
  LearnSettings,
  LearnUser,
  OtherLearner,
  Point,
  Question,
  ReviewLog,
  StoredTopic,
} from './types.ts'

/** Adapts the host data port to the store's `DataPort` contract. */
function portFrom(api: PluginHostApi) {
  return {
    list: (dir?: string) => api.data.list(dir),
    read: (file: string) => api.data.read(file),
    write: (file: string, contents: string) => api.data.write(file, contents),
    remove: (file: string) => api.data.remove(file),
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
  /** Whose progress is shown. */
  user: LearnUser | null
  /** Other people's progress stored in this workspace (candidates to inherit). */
  others: OtherLearner[]
  /** Whether the current person has any progress of their own yet. */
  hasOwnProgress: boolean
  /** Whether the current person's records are kept out of git. */
  isPrivate: boolean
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
    return createPointStore('json', portFrom(api), {
      user: () => api.user.current(),
      privacy: {
        ignored: (dir) => api.data.ignored(dir),
        setIgnored: (dir, ignored) => api.data.setIgnored(dir, ignored),
      },
    })
  }, [api])

  const [points, setPoints] = useState<Point[]>([])
  const [questions, setQuestions] = useState<Question[]>([])
  const [logs, setLogs] = useState<ReviewLog[]>([])
  const [topics, setTopics] = useState<Topic[]>([])
  const [storedTopics, setStoredTopics] = useState<StoredTopic[]>([])
  const [settings, setSettings] = useState<LearnSettings | null>(null)
  const [loading, setLoading] = useState(true)
  const [user, setUser] = useState<LearnUser | null>(null)
  const [others, setOthers] = useState<OtherLearner[]>([])
  const [hasOwnProgress, setHasOwnProgress] = useState(false)
  const [isPrivate, setIsPrivate] = useState(false)

  const reload = async (): Promise<void> => {
    await store.init()
    const [nextPoints, nextSettings] = await Promise.all([store.all(), store.readSettings()])
    setPoints(nextPoints)
    setSettings(nextSettings)

    // Questions come from the bank only; nothing is generated any more.
    setLogs(await store.allLogs())
    setQuestions(await store.allQuestions())
    const nextStored = await store.allTopics()
    setStoredTopics(nextStored)
    setTopics(fromStored(nextStored))
    setUser(await store.user())
    setOthers(await store.otherLearners())
    setHasOwnProgress(await store.hasOwnProgress())
    setIsPrivate(await store.isPrivate())
    setLoading(false)
  }

  /** Re-reads the plugin's own topic registry (the notes are not scanned). */
  const scan = async (): Promise<{ topics: Topic[]; storedTopics: StoredTopic[] }> => {
    const stored = await store.allTopics()
    setStoredTopics(stored)
    setTopics(fromStored(stored))
    return { topics: fromStored(stored), storedTopics: stored }
  }

  useEffect(() => {
    void reload()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [store])

  return {
    store,
    points,
    questions,
    logs,
    topics,
    storedTopics,
    settings,
    user,
    others,
    hasOwnProgress,
    isPrivate,
    loading,
    reload,
    scan,
  }
}

/**
 * The UI wants `Topic` (id/title/path); the store keeps `StoredTopic`. The
 * plugin's topics are its own — the workspace is not scanned any more, since
 * outlines arrive as JSON.
 */
function fromStored(topics: StoredTopic[]): Topic[] {
  return topics.map((topic) => ({
    key: topic.key,
    id: topic.id,
    title: topic.path.at(-1) ?? topic.id,
    path: topic.path,
    pageRel: topic.pageRel,
    level: topic.level,
  }))
}
