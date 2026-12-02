import type { DataPort, LearnSettings, Point, Question, ReviewLog, StoredTopic } from './types.ts'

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
}

export type StoreBackendFactory = (port: DataPort) => PointStore

const backends = new Map<string, StoreBackendFactory>()

/**
 * Register a storage backend. Adding SQLite later looks like:
 *
 *   registerStoreBackend('sqlite', (port) => new SqlitePointStore(port))
 */
export function registerStoreBackend(kind: string, factory: StoreBackendFactory): void {
  backends.set(kind, factory)
}

export function availableStoreBackends(): string[] {
  return Array.from(backends.keys())
}

export function createPointStore(kind: string, port: DataPort): PointStore {
  const factory = backends.get(kind)
  if (!factory) throw new Error(`unknown store backend: ${kind}`)
  return factory(port)
}
