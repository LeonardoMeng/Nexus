import {
  DEFAULT_SETTINGS,
  EMPTY_POINT_STATE,
  EMPTY_QUESTION_STATE,
  POINT_STATE_KEYS,
  QUESTION_STATE_KEYS,
  type DataPort,
  type KnowledgePoint,
  type LearnSettings,
  type LearnUser,
  type OtherLearner,
  type Point,
  type PointState,
  type Question,
  type QuestionRecord,
  type QuestionState,
  type ReviewLog,
  type StoredTopic,
} from './types.ts'
import { registerStoreBackend, type PointStore, type StoreOptions } from './store.ts'
import type { LearnerApi } from '../../learner/api.ts'

/** Shared by everyone who opens the workspace. */
const QUESTIONS_FILE = 'questions.json'
/** Before the harness owned them, Learn kept these; only read for migration. */
const LEGACY_POINTS_FILE = 'points.json'

/** Per person, under `users/<id>/`. */
const USERS_DIR = 'users'
const STATE_FILE = 'state.json'
const REVIEWS_FILE = 'reviews.jsonl'
const SETTINGS_FILE = 'settings.json'

const SCHEMA_VERSION = 2

/** Learn's per-person file: the schedule of each point and the attempts on each question. */
interface StateFile {
  version: number
  points: Record<string, Omit<PointState, 'mastery'> & { mastery?: number }>
  questions: Record<string, QuestionState>
}

const emptyState = (): StateFile => ({ version: 1, points: {}, questions: {} })

/** The schedule part of a point (everything Learn keeps per person but mastery). */
const SCHEDULE_KEYS = POINT_STATE_KEYS.filter((key) => key !== 'mastery')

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
 * Learn's store: the review side of learning, on top of the harness's
 * learner model.
 *
 * Knowledge points, topics and mastery come from the harness through the
 * learner API; Learn keeps the question bank (shared), and per person the
 * review schedule, question attempts, review log and settings. A review
 * logged here is also reported to the harness as evidence, which is how
 * mastery moves. The screens still see one joined `Point`.
 */
export class JsonPointStore implements PointStore {
  readonly kind = 'json'

  private questionRecords: QuestionRecord[] | null = null
  private state: StateFile | null = null
  private reviews: ReviewLog[] | null = null
  private queue: Promise<unknown> = Promise.resolve()
  private resolvedUser: LearnUser | null = null
  private ready: Promise<void> | null = null

  private readonly port: DataPort
  private readonly options: StoreOptions
  private readonly learner: LearnerApi

  constructor(port: DataPort, learner: LearnerApi, options: StoreOptions = {}) {
    this.port = port
    this.learner = learner
    this.options = options
  }

  private run<T>(task: () => Promise<T>): Promise<T> {
    const next = this.queue.then(task, task)
    this.queue = next.catch(() => undefined)
    return next
  }

  private async me(): Promise<LearnUser> {
    if (this.resolvedUser) return this.resolvedUser
    const user = await this.learner.me()
    if (!SAFE_ID.test(user.id)) throw new Error(`invalid user id: ${user.id}`)
    this.resolvedUser = user
    return user
  }

  private async userFile(file: string, userId?: string): Promise<string> {
    return `${USERS_DIR}/${userId ?? (await this.me()).id}/${file}`
  }

  init(): Promise<void> {
    this.ready ??= this.run(async () => {
      await this.migrateLegacy()
      await this.followInheritance()
      await this.followPrivacy()
    })
    return this.ready
  }

  user(): Promise<LearnUser> {
    return this.learner.me()
  }

  async refreshUser(): Promise<void> {
    this.resolvedUser = null
  }

  /**
   * Before v2 everything lived in the shared files. The current person's
   * schedule and attempts found there move to `users/<id>/`. (The points
   * themselves and mastery are the harness's now; it copies them on its side.)
   */
  private async migrateLegacy(): Promise<void> {
    const rawPoints = parseRawList(await this.port.read(LEGACY_POINTS_FILE), 'points')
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

  /**
   * When the harness took over someone else's records, take over their
   * schedule, attempts, log and settings too — once, while ours are empty.
   */
  private async followInheritance(): Promise<void> {
    const from = await this.learner.identity.inheritedFrom()
    if (!from || !SAFE_ID.test(from) || from === (await this.me()).id) return
    if ((await this.port.read(await this.userFile(STATE_FILE))) !== null) return
    for (const file of [STATE_FILE, REVIEWS_FILE, SETTINGS_FILE]) {
      const raw = await this.port.read(await this.userFile(file, from))
      if (raw !== null) await this.port.write(await this.userFile(file), raw)
    }
    this.state = null
    this.reviews = null
  }

  /** "Don't commit my records" is set once, in the harness; Learn's directory follows it. */
  private async followPrivacy(): Promise<void> {
    if (!this.options.privacy) return
    const dir = `${USERS_DIR}/${(await this.me()).id}`
    const wanted = await this.learner.identity.isPrivate()
    if ((await this.options.privacy.ignored(dir)) !== wanted) await this.options.privacy.setIgnored(dir, wanted)
  }

  /** Removes a moved file; without `remove`, empties it so it is not moved twice. */
  private async dropLegacy(file: string): Promise<void> {
    if (this.port.remove) await this.port.remove(file)
    else await this.port.write(file, '')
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

  /** The harness's point + its mastery + Learn's schedule = the point the screens see. */
  private async joinedPoints(): Promise<Point[]> {
    const [records, mastery, state] = [
      await this.learner.points.list(),
      await this.learner.state(),
      await this.loadState(),
    ]
    return records.map((record) => ({
      ...record,
      ...EMPTY_POINT_STATE,
      ...pick(state.points[record.id] ?? {}, SCHEDULE_KEYS),
      mastery: mastery[record.id]?.mastery ?? 0,
    }))
  }

  async all(): Promise<Point[]> {
    await this.init()
    return this.run(() => this.joinedPoints())
  }

  async get(id: string): Promise<Point | null> {
    return (await this.all()).find((point) => point.id === id) ?? null
  }

  /** The point itself goes to the harness; its schedule stays here. Mastery is not written. */
  async upsert(points: Point[]): Promise<{ created: number; updated: number }> {
    await this.init()
    return this.run(async () => {
      const result = await this.learner.points.upsert(points.map(toKnowledge))
      const state = await this.loadState()
      for (const incoming of points) {
        state.points[incoming.id] = pick({ ...EMPTY_POINT_STATE, ...incoming }, SCHEDULE_KEYS)
      }
      await this.flushState()
      return result
    })
  }

  async remove(id: string): Promise<void> {
    await this.init()
    await this.run(async () => {
      await this.learner.points.remove(id)
      const state = await this.loadState()
      delete state.points[id]
      await this.flushState()
    })
  }

  private async joinedQuestions(): Promise<Question[]> {
    const [records, state] = [await this.loadQuestionRecords(), await this.loadState()]
    return records.map((record) => ({ ...record, ...EMPTY_QUESTION_STATE, ...state.questions[record.id] }))
  }

  async allQuestions(): Promise<Question[]> {
    await this.init()
    return this.run(() => this.joinedQuestions())
  }

  async upsertQuestions(questions: Question[]): Promise<{ created: number; updated: number }> {
    await this.init()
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

  async removeQuestion(id: string): Promise<void> {
    await this.init()
    await this.run(async () => {
      const list = await this.loadQuestionRecords()
      this.questionRecords = list.filter((question) => question.id !== id)
      const state = await this.loadState()
      delete state.questions[id]
      await this.flushQuestionRecords()
      await this.flushState()
    })
  }

  allTopics(): Promise<StoredTopic[]> {
    return this.learner.topics.list()
  }

  upsertTopics(topics: StoredTopic[]): Promise<{ created: number; updated: number }> {
    return this.learner.topics.upsert(topics)
  }

  removeTopic(key: string): Promise<void> {
    return this.learner.topics.remove(key)
  }

  /** Append a review here and report it to the harness, which moves mastery. */
  async log(entry: ReviewLog): Promise<void> {
    await this.init()
    await this.run(async () => {
      const list = await this.loadReviews()
      list.push(entry)
      await this.flushReviews()
    })
    await this.learner.report([
      {
        pointId: entry.pointId,
        score: entry.score,
        at: entry.at,
        ...(entry.feedback ? { detail: entry.feedback.slice(0, 200) } : {}),
        ...(entry.questionId ? { ref: entry.questionId } : {}),
      },
    ])
  }

  async allLogs(): Promise<ReviewLog[]> {
    await this.init()
    return this.run(async () => [...(await this.loadReviews())])
  }

  async history(pointId: string, limit = 20): Promise<ReviewLog[]> {
    return (await this.allLogs())
      .filter((entry) => entry.pointId === pointId)
      .slice(-limit)
      .reverse()
  }

  async readSettings(): Promise<LearnSettings> {
    const raw = await this.port.read(await this.userFile(SETTINGS_FILE))
    if (!raw) return { ...DEFAULT_SETTINGS }
    try {
      return { ...DEFAULT_SETTINGS, ...(JSON.parse(raw) as Partial<LearnSettings>) }
    } catch {
      return { ...DEFAULT_SETTINGS }
    }
  }

  async writeSettings(settings: LearnSettings): Promise<void> {
    await this.port.write(await this.userFile(SETTINGS_FILE), JSON.stringify(settings, null, 2))
  }

  hasOwnProgress(): Promise<boolean> {
    return this.learner.identity.hasOwnProgress()
  }

  async otherLearners(): Promise<OtherLearner[]> {
    return (await this.learner.identity.others()).map((other) => ({
      id: other.id,
      name: other.name,
      points: other.points,
      reviews: other.evidence,
    }))
  }

  async inherit(fromUserId: string): Promise<void> {
    await this.learner.identity.inherit(fromUserId)
    this.ready = null
    await this.init()
  }

  isPrivate(): Promise<boolean> {
    return this.learner.identity.isPrivate()
  }

  async setPrivate(value: boolean): Promise<void> {
    await this.learner.identity.setPrivate(value)
    await this.followPrivacy()
  }
}

function toKnowledge(point: Point): KnowledgePoint {
  return omit(point, POINT_STATE_KEYS)
}

function toQuestionRecord(question: Question): QuestionRecord {
  return omit(question, QUESTION_STATE_KEYS)
}

export { mergeByName } from '../../learner/store.ts'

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

registerStoreBackend('json', (port, options) => {
  if (!options.learner) throw new Error('the Learn store needs the learner API')
  return new JsonPointStore(port, options.learner, options)
})
