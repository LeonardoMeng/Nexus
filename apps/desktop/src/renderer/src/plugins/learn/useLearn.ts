import { useEffect, useMemo, useState } from 'react'
import type { PluginHostApi } from '../types'
import type { PointStore } from './store.ts'
import { onLearnChange, sharedLearnStore } from './storeFactory.ts'
import { useApp } from '../../store'
import type { Topic } from './topics.ts'
import type { WeakPoint } from '../../learner/types.ts'
import type {
  LearnSettings,
  LearnUser,
  OtherLearner,
  Point,
  Question,
  ReviewLog,
  StoredTopic,
} from './types.ts'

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
  /** The harness's weak points (misconceptions, recent mistakes, low mastery); practice asks these first. */
  weak: WeakPoint[]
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
  const root = useApp((state) => state.root)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const store = useMemo(() => sharedLearnStore(api), [api, root])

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
  const [weak, setWeak] = useState<WeakPoint[]>([])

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
    setWeak(await api.learner.weakPoints({ limit: 200 }).catch(() => []))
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

  // Questions added from Chat (Learn's tools) land in the same store.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => onLearnChange(() => void reload()), [store])

  // Points and mastery belong to the harness: follow changes made elsewhere (Chat, other plugins).
  useEffect(
    () => api.learner.onChange(() => void reload()),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [api],
  )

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
    weak,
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
