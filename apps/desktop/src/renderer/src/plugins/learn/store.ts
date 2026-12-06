import type {
  DataPort,
  LearnSettings,
  LearnUser,
  OtherLearner,
  Point,
  Question,
  ReviewLog,
  StoredTopic,
} from './types.ts'

/**
 * Storage contract.
 *
 * Nothing above this interface knows whether the data lives in a JSON file, a
 * SQLite database or a server: `createPointStore()` picks an implementation by
 * name, so another backend is one registration away.
 */
export interface PointStore {
  /** Identifier of the backend in use (shown in settings/diagnostics). */
  readonly kind: string

  /** Load whatever the backend needs before the first call. Idempotent. */
  init(): Promise<void>

  all(): Promise<Point[]>
  get(id: string): Promise<Point | null>

  /**
   * Insert or merge points. Merging is by `id`; callers that import text should
   * use `mergeByName` so the same concept does not fork.
   */
  upsert(points: Point[]): Promise<{ created: number; updated: number }>

  remove(id: string): Promise<void>

  allQuestions(): Promise<Question[]>
  upsertQuestions(questions: Question[]): Promise<{ created: number; updated: number }>
  removeQuestion(id: string): Promise<void>

  /** Topics that were imported and accepted by the user. */
  allTopics(): Promise<StoredTopic[]>
  upsertTopics(topics: StoredTopic[]): Promise<{ created: number; updated: number }>
  removeTopic(key: string): Promise<void>

  /** Append one review. Must never rewrite history. */
  log(entry: ReviewLog): Promise<void>

  /** Every review entry, oldest first (dashboard aggregates them). */
  allLogs(): Promise<ReviewLog[]>

  /** Most recent reviews for a point, newest first. */
  history(pointId: string, limit?: number): Promise<ReviewLog[]>

  readSettings(): Promise<LearnSettings>
  writeSettings(settings: LearnSettings): Promise<void>

  /** The person whose progress this store reads and writes. */
  user(): Promise<LearnUser>

  /** Ask the host again (after a rename) and refresh `profile.json`. */
  refreshUser(): Promise<void>

  /** Whether the current person has any progress stored yet. */
  hasOwnProgress(): Promise<boolean>

  /** Other people whose progress is stored in this workspace. */
  otherLearners(): Promise<OtherLearner[]>

  /**
   * Take over another person's progress: it is copied under the current
   * person's id; the original stays where it is.
   */
  inherit(fromUserId: string): Promise<void>

  /** Whether the current person's progress is kept out of git. */
  isPrivate(): Promise<boolean>
  setPrivate(value: boolean): Promise<void>
}

/** Who the store works for; resolved lazily so the host can answer asynchronously. */
export type UserSource = LearnUser | (() => Promise<LearnUser>)

export interface StoreOptions {
  user: UserSource
  /** Optional git control for the per-person directory. */
  privacy?: {
    ignored(dir: string): Promise<boolean>
    setIgnored(dir: string, ignored: boolean): Promise<void>
  }
}

export type StoreBackendFactory = (port: DataPort, options: StoreOptions) => PointStore

const backends = new Map<string, StoreBackendFactory>()

/**
 * Register a storage backend. Adding SQLite later looks like:
 *
 *   registerStoreBackend('sqlite', (port, options) => new SqlitePointStore(port, options))
 */
export function registerStoreBackend(kind: string, factory: StoreBackendFactory): void {
  backends.set(kind, factory)
}

export function availableStoreBackends(): string[] {
  return Array.from(backends.keys())
}

export function createPointStore(kind: string, port: DataPort, options: StoreOptions): PointStore {
  const factory = backends.get(kind)
  if (!factory) throw new Error(`unknown store backend: ${kind}`)
  return factory(port, options)
}
