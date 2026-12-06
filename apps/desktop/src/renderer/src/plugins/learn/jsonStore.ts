import {
  DEFAULT_SETTINGS,
  EMPTY_POINT_STATE,
  EMPTY_QUESTION_STATE,
  POINT_STATE_KEYS,
  QUESTION_STATE_KEYS,
  nameKey,
  type DataPort,
  type LearnSettings,
  type LearnUser,
  type OtherLearner,
  type Point,
  type PointRecord,
  type PointState,
  type Question,
  type QuestionRecord,
  type QuestionState,
  type ReviewLog,
  type StoredTopic,
} from './types.ts'
import { registerStoreBackend, type PointStore, type StoreOptions } from './store.ts'

/** Shared by everyone who opens the workspace. */
const POINTS_FILE = 'points.json'
const TOPICS_FILE = 'topics.json'
const QUESTIONS_FILE = 'questions.json'

/** Per person, under `users/<id>/`. */
const USERS_DIR = 'users'
const PROFILE_FILE = 'profile.json'
const STATE_FILE = 'state.json'
const REVIEWS_FILE = 'reviews.jsonl'
const SETTINGS_FILE = 'settings.json'

/** v2: progress moved out of the shared files into `users/<id>/state.json`. */
const SCHEMA_VERSION = 2

interface StateFile {
  version: number
  points: Record<string, PointState>
  questions: Record<string, QuestionState>
}

const emptyState = (): StateFile => ({ version: 1, points: {}, questions: {} })

/** Copies the listed keys that are present (an absent key stays absent). */
function pick<T extends object, K extends keyof T>(source: T, keys: readonly K[]): Pick<T, K> {
  const out = {} as Pick<T, K>
  for (const key of keys) {
    if (source[key] !== undefined) out[key] = source[key]
  }
  return out
}

function omit<T extends object, K extends keyof T>(source: T, keys: readonly K[]): Omit<T, K> {
  const out = { ...source }
  for (const key of keys) delete out[key]
  return out
}

function hasAny(source: object, keys: readonly string[]): boolean {
  return keys.some((key) => key in source)
}

const SAFE_ID = /^[\w-]+$/

/**
 * JSON/JSONL backend.
 *
 * Chosen for this size of data (thousands of points, tens of thousands of
 * reviews) because it stays diffable and hand-editable. Writes are serialised
 * through one promise chain, so two rapid calls cannot interleave a read with a
 * half-finished write.
 *
 * What a concept *is* (points, questions, topics) is shared at the top of the
 * plugin directory; what one person has *done* with it (mastery, attempts,
 * reviews, settings) lives under `users/<id>/`. Each person writes only their
 * own directory, so two people committing the same workspace never conflict.
 */
export class JsonPointStore implements PointStore {
  readonly kind = 'json'

  private pointRecords: PointRecord[] | null = null
  private questionRecords: QuestionRecord[] | null = null
  private topics: StoredTopic[] | null = null
  private state: StateFile | null = null
  private reviews: ReviewLog[] | null = null
  private queue: Promise<unknown> = Promise.resolve()
  private resolvedUser: LearnUser | null = null

  private readonly port: DataPort
  private readonly options: StoreOptions

  constructor(port: DataPort, options: StoreOptions = { user: { id: 'local', name: 'local' } }) {
    this.port = port
    this.options = options
  }

  private run<T>(task: () => Promise<T>): Promise<T> {
    const next = this.queue.then(task, task)
    this.queue = next.catch(() => undefined)
    return next
  }

  private async me(): Promise<LearnUser> {
    if (this.resolvedUser) return this.resolvedUser
    const source = this.options.user
    const user = typeof source === 'function' ? await source() : source
    if (!SAFE_ID.test(user.id)) throw new Error(`invalid user id: ${user.id}`)
    this.resolvedUser = user
    return user
  }

  private async userFile(file: string, userId?: string): Promise<string> {
    return `${USERS_DIR}/${userId ?? (await this.me()).id}/${file}`
  }

  async init(): Promise<void> {
    await this.run(async () => {
      await this.writeProfile()
      await this.migrateLegacy()
      await this.loadPointRecords()
      await this.loadState()
      await this.loadReviews()
    })
  }

  user(): Promise<LearnUser> {
    return this.me()
  }

  refreshUser(): Promise<void> {
    return this.run(async () => {
      this.resolvedUser = null
      await this.writeProfile()
    })
  }

  /** `profile.json` says whose directory this is, so others can tell. */
  private async writeProfile(): Promise<void> {
    const user = await this.me()
    const path = await this.userFile(PROFILE_FILE)
    const raw = await this.port.read(path)
    const next = JSON.stringify({ id: user.id, name: user.name }, null, 2)
    if (raw !== next) await this.port.write(path, next)
  }

  /**
   * Before v2 everything lived in the shared files. Progress found there moves
   * to the current person (whoever opens the workspace first after upgrading —
   * in practice the person who made it), and the shared files are rewritten
   * without it. Runs once: afterwards there is nothing left to move.
   */
  private async migrateLegacy(): Promise<void> {
    const rawPoints = parseRawList(await this.port.read(POINTS_FILE), 'points')
    const rawQuestions = parseRawList(await this.port.read(QUESTIONS_FILE), 'questions')
    const legacyPoints = rawPoints.some((entry) => hasAny(entry, POINT_STATE_KEYS))
    const legacyQuestions = rawQuestions.some((entry) => hasAny(entry, QUESTION_STATE_KEYS))
    const legacyReviews = await this.port.read(REVIEWS_FILE)
    const legacySettings = await this.port.read(SETTINGS_FILE)

    if (!legacyPoints && !legacyQuestions && !legacyReviews?.trim() && legacySettings === null) return

    const state = await this.loadState()

    if (legacyPoints) {
      for (const point of sanitisePoints(rawPoints as unknown as Point[])) {
        state.points[point.id] ??= { ...EMPTY_POINT_STATE, ...pick(point, POINT_STATE_KEYS) }
      }
      this.pointRecords = sanitisePoints(rawPoints as unknown as Point[]).map(toPointRecord)
      await this.flushPointRecords()
    }

    if (legacyQuestions) {
      const questions = sanitiseQuestions(rawQuestions)
      for (const question of questions) {
        state.questions[question.id] ??= {
          ...EMPTY_QUESTION_STATE,
          ...pick(question as Question, QUESTION_STATE_KEYS),
        }
      }
      this.questionRecords = questions.map(toQuestionRecord)
      await this.flushQuestionRecords()
    }

    if (legacyPoints || legacyQuestions) await this.flushState()

    if (legacyReviews?.trim()) {
      const own = await this.loadReviews()
      own.push(...parseReviews(legacyReviews))
      await this.flushReviews()
      await this.dropLegacy(REVIEWS_FILE)
    }

    if (legacySettings !== null) {
      const path = await this.userFile(SETTINGS_FILE)
      if ((await this.port.read(path)) === null) await this.port.write(path, legacySettings)
      await this.dropLegacy(SETTINGS_FILE)
    }
  }

  /** Removes a moved file; without `remove`, empties it so it is not moved twice. */
  private async dropLegacy(file: string): Promise<void> {
    if (this.port.remove) await this.port.remove(file)
    else await this.port.write(file, '')
  }

  private async loadPointRecords(): Promise<PointRecord[]> {
    if (this.pointRecords) return this.pointRecords
    const raw = parseRawList(await this.port.read(POINTS_FILE), 'points')
    this.pointRecords = sanitisePoints(raw as unknown as Point[]).map(toPointRecord)
    return this.pointRecords
  }

  private async loadQuestionRecords(): Promise<QuestionRecord[]> {
    if (this.questionRecords) return this.questionRecords
    const raw = parseRawList(await this.port.read(QUESTIONS_FILE), 'questions')
    this.questionRecords = sanitiseQuestions(raw).map(toQuestionRecord)
    return this.questionRecords
  }

  private async loadState(): Promise<StateFile> {
    if (this.state) return this.state
    this.state = parseState(await this.port.read(await this.userFile(STATE_FILE)))
    return this.state
  }

  private async loadReviews(): Promise<ReviewLog[]> {
    if (this.reviews) return this.reviews
    this.reviews = parseReviews(await this.port.read(await this.userFile(REVIEWS_FILE)))
    return this.reviews
  }

  private async loadTopics(): Promise<StoredTopic[]> {
    if (this.topics) return this.topics
    const raw = await this.port.read(TOPICS_FILE)
    this.topics = parseTopics(raw)
    return this.topics
  }

  private async flushPointRecords(): Promise<void> {
    await this.port.write(
      POINTS_FILE,
      JSON.stringify({ version: SCHEMA_VERSION, points: this.pointRecords ?? [] }, null, 2),
    )
  }

  private async flushQuestionRecords(): Promise<void> {
    await this.port.write(
      QUESTIONS_FILE,
      JSON.stringify({ version: SCHEMA_VERSION, questions: this.questionRecords ?? [] }, null, 2),
    )
  }

  private async flushState(): Promise<void> {
    await this.port.write(await this.userFile(STATE_FILE), JSON.stringify(this.state ?? emptyState(), null, 2))
  }

  private async flushReviews(): Promise<void> {
    const list = this.reviews ?? []
    // One line per review: a crash mid-write costs at most the last line.
    await this.port.write(
      await this.userFile(REVIEWS_FILE),
      list.length ? list.map((item) => JSON.stringify(item)).join('\n') + '\n' : '',
    )
  }

  /** Shared record + this person's state = the point the screens see. */
  private async joinedPoints(): Promise<Point[]> {
    const [records, state] = [await this.loadPointRecords(), await this.loadState()]
    return records.map((record) => ({ ...record, ...EMPTY_POINT_STATE, ...state.points[record.id] }))
  }

  all(): Promise<Point[]> {
    return this.run(() => this.joinedPoints())
  }

  get(id: string): Promise<Point | null> {
    return this.run(async () => (await this.joinedPoints()).find((point) => point.id === id) ?? null)
  }

  upsert(points: Point[]): Promise<{ created: number; updated: number }> {
    return this.run(async () => {
      const list = await this.loadPointRecords()
      const state = await this.loadState()
      let created = 0
      let updated = 0

      for (const incoming of points) {
        const record = toPointRecord(incoming)
        const index = list.findIndex((point) => point.id === incoming.id)
        if (index >= 0) {
          list[index] = record
          updated += 1
        } else {
          list.push(record)
          created += 1
        }
        state.points[incoming.id] = { ...EMPTY_POINT_STATE, ...pick(incoming, POINT_STATE_KEYS) }
      }

      await this.flushPointRecords()
      await this.flushState()
      return { created, updated }
    })
  }

  remove(id: string): Promise<void> {
    return this.run(async () => {
      const list = await this.loadPointRecords()
      this.pointRecords = list.filter((point) => point.id !== id)
      const state = await this.loadState()
      delete state.points[id]
      await this.flushPointRecords()
      await this.flushState()
    })
  }

  private async joinedQuestions(): Promise<Question[]> {
    const [records, state] = [await this.loadQuestionRecords(), await this.loadState()]
    return records.map((record) => ({ ...record, ...EMPTY_QUESTION_STATE, ...state.questions[record.id] }))
  }

  allQuestions(): Promise<Question[]> {
    return this.run(() => this.joinedQuestions())
  }

  upsertQuestions(questions: Question[]): Promise<{ created: number; updated: number }> {
    return this.run(async () => {
      const list = await this.loadQuestionRecords()
      const state = await this.loadState()
      let created = 0
      let updated = 0
      for (const incoming of questions) {
        const record = toQuestionRecord(incoming)
        const index = list.findIndex((question) => question.id === incoming.id)
        if (index >= 0) {
          list[index] = record
          updated += 1
        } else {
          list.push(record)
          created += 1
        }
        state.questions[incoming.id] = { ...EMPTY_QUESTION_STATE, ...pick(incoming, QUESTION_STATE_KEYS) }
      }
      await this.flushQuestionRecords()
      await this.flushState()
      return { created, updated }
    })
  }

  removeQuestion(id: string): Promise<void> {
    return this.run(async () => {
      const list = await this.loadQuestionRecords()
      this.questionRecords = list.filter((question) => question.id !== id)
      const state = await this.loadState()
      delete state.questions[id]
      await this.flushQuestionRecords()
      await this.flushState()
    })
  }

  allTopics(): Promise<StoredTopic[]> {
    return this.run(async () => [...(await this.loadTopics())])
  }

  upsertTopics(topics: StoredTopic[]): Promise<{ created: number; updated: number }> {
    return this.run(async () => {
      const list = await this.loadTopics()
      let created = 0
      let updated = 0
      for (const incoming of topics) {
        const index = list.findIndex((topic) => topic.key === incoming.key)
        if (index >= 0) {
          list[index] = { ...incoming }
          updated += 1
        } else {
          list.push({ ...incoming })
          created += 1
        }
      }
      this.topics = list
      await this.port.write(TOPICS_FILE, JSON.stringify({ version: SCHEMA_VERSION, topics: list }, null, 2))
      return { created, updated }
    })
  }

  removeTopic(key: string): Promise<void> {
    return this.run(async () => {
      const list = await this.loadTopics()
      this.topics = list.filter((topic) => topic.key !== key)
      await this.port.write(TOPICS_FILE, JSON.stringify({ version: SCHEMA_VERSION, topics: this.topics }, null, 2))
    })
  }

  log(entry: ReviewLog): Promise<void> {
    return this.run(async () => {
      const list = await this.loadReviews()
      list.push(entry)
      await this.flushReviews()
    })
  }

  allLogs(): Promise<ReviewLog[]> {
    return this.run(async () => [...(await this.loadReviews())])
  }

  history(pointId: string, limit = 20): Promise<ReviewLog[]> {
    return this.run(async () => {
      const list = await this.loadReviews()
      return list
        .filter((entry) => entry.pointId === pointId)
        .slice(-limit)
        .reverse()
    })
  }

  async readSettings(): Promise<LearnSettings> {
    const raw = await this.port.read(await this.userFile(SETTINGS_FILE))
    if (!raw) return { ...DEFAULT_SETTINGS }
    try {
      const parsed = JSON.parse(raw) as Partial<LearnSettings>
      return { ...DEFAULT_SETTINGS, ...parsed }
    } catch {
      return { ...DEFAULT_SETTINGS }
    }
  }

  async writeSettings(settings: LearnSettings): Promise<void> {
    await this.port.write(await this.userFile(SETTINGS_FILE), JSON.stringify(settings, null, 2))
  }

  hasOwnProgress(): Promise<boolean> {
    return this.run(async () => {
      const state = await this.loadState()
      const reviews = await this.loadReviews()
      return (
        reviews.length > 0 ||
        Object.keys(state.points).length > 0 ||
        Object.keys(state.questions).length > 0
      )
    })
  }

  otherLearners(): Promise<OtherLearner[]> {
    return this.run(async () => {
      const me = await this.me()
      const ids = (await this.port.list(USERS_DIR)).filter((id) => id !== me.id && SAFE_ID.test(id))
      const found: OtherLearner[] = []
      for (const id of ids) {
        const state = parseState(await this.port.read(await this.userFile(STATE_FILE, id)))
        const reviews = parseReviews(await this.port.read(await this.userFile(REVIEWS_FILE, id)))
        const points = Object.keys(state.points).length
        if (points === 0 && reviews.length === 0 && Object.keys(state.questions).length === 0) continue
        const profile = parseProfile(await this.port.read(await this.userFile(PROFILE_FILE, id)))
        found.push({ id, name: profile?.name ?? id.slice(0, 8), points, reviews: reviews.length })
      }
      return found
    })
  }

  inherit(fromUserId: string): Promise<void> {
    return this.run(async () => {
      const me = await this.me()
      if (fromUserId === me.id || !SAFE_ID.test(fromUserId)) throw new Error('invalid source')
      for (const file of [STATE_FILE, REVIEWS_FILE, SETTINGS_FILE]) {
        const raw = await this.port.read(await this.userFile(file, fromUserId))
        if (raw !== null) await this.port.write(await this.userFile(file), raw)
      }
      this.state = null
      this.reviews = null
    })
  }

  async isPrivate(): Promise<boolean> {
    if (!this.options.privacy) return false
    return this.options.privacy.ignored(`${USERS_DIR}/${(await this.me()).id}`)
  }

  async setPrivate(value: boolean): Promise<void> {
    if (!this.options.privacy) return
    await this.options.privacy.setIgnored(`${USERS_DIR}/${(await this.me()).id}`, value)
  }
}

function toPointRecord(point: Point): PointRecord {
  return omit(point, POINT_STATE_KEYS)
}

function toQuestionRecord(question: Question): QuestionRecord {
  return omit(question, QUESTION_STATE_KEYS)
}

/**
 * Import merge: identity is the normalised name (or one of its aliases).
 *
 * Existing points keep their mastery and review history; only the descriptive
 * fields and the topic list are refreshed. That is what makes re-importing a
 * fresh export safe.
 */
export function mergeByName(
  existing: Point[],
  incoming: Point[],
): { points: Point[]; created: number; merged: number } {
  const byKey = new Map<string, Point>()
  for (const point of existing) {
    byKey.set(nameKey(point.name), point)
    for (const alias of point.aliases) byKey.set(nameKey(alias), point)
  }

  const result = [...existing]
  let created = 0
  let merged = 0

  for (const candidate of incoming) {
    const hit = byKey.get(nameKey(candidate.name))
    if (!hit) {
      const fresh = { ...candidate }
      result.push(fresh)
      byKey.set(nameKey(fresh.name), fresh)
      created += 1
      continue
    }

    hit.statement = candidate.statement
    if (candidate.detail) hit.detail = candidate.detail
    hit.topics = Array.from(new Set([...hit.topics, ...candidate.topics]))
    hit.aliases = Array.from(new Set([...hit.aliases, ...candidate.aliases]))
    merged += 1
  }

  return { points: result, created, merged }
}

/** The list inside `{ version, <key>: [...] }`, or a bare array (oldest format). */
function parseRawList(raw: string | null, key: string): Record<string, unknown>[] {
  if (!raw) return []
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown> | unknown[]
    const list = Array.isArray(parsed) ? parsed : parsed?.[key]
    if (!Array.isArray(list)) return []
    return list.filter((entry): entry is Record<string, unknown> => !!entry && typeof entry === 'object')
  } catch {
    return []
  }
}

function sanitiseQuestions(list: Record<string, unknown>[]): Question[] {
  return list.flatMap((entry) => {
    const record = entry as unknown as Question & { pointId?: string | null }
    if (typeof record.id !== 'string') return []
    // Older records bound a question to a single point.
    const pointIds = Array.isArray(record.pointIds)
      ? record.pointIds
      : record.pointId
        ? [record.pointId]
        : []
    const { pointId: _legacy, ...rest } = record
    return [{ ...rest, pointIds }]
  })
}

function parseState(raw: string | null): StateFile {
  if (!raw) return emptyState()
  try {
    const parsed = JSON.parse(raw) as Partial<StateFile>
    return {
      version: 1,
      points: parsed.points && typeof parsed.points === 'object' ? parsed.points : {},
      questions: parsed.questions && typeof parsed.questions === 'object' ? parsed.questions : {},
    }
  } catch {
    return emptyState()
  }
}

function parseProfile(raw: string | null): LearnUser | null {
  if (!raw) return null
  try {
    const parsed = JSON.parse(raw) as Partial<LearnUser>
    return typeof parsed.name === 'string' && typeof parsed.id === 'string'
      ? { id: parsed.id, name: parsed.name }
      : null
  } catch {
    return null
  }
}

function parseTopics(raw: string | null): StoredTopic[] {
  if (!raw) return []
  try {
    const parsed = JSON.parse(raw) as { topics?: StoredTopic[] } | StoredTopic[]
    const list = Array.isArray(parsed) ? parsed : parsed.topics
    if (!Array.isArray(list)) return []
    return list.filter((topic) => topic && typeof topic.key === 'string')
  } catch {
    return []
  }
}

function parseReviews(raw: string | null): ReviewLog[] {
  if (!raw) return []
  return raw
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .flatMap((line) => {
      try {
        return [JSON.parse(line) as ReviewLog]
      } catch {
        return []
      }
    })
}

function sanitisePoints(points: Point[]): Point[] {
  return points
    .filter((point) => point && typeof point.id === 'string' && typeof point.name === 'string')
    .map((point) => ({
      ...point,
      aliases: Array.isArray(point.aliases) ? point.aliases : [],
      topics: Array.isArray(point.topics) ? point.topics : [],
    }))
}

registerStoreBackend('json', (port, options) => new JsonPointStore(port, options))
