import {
  DEFAULT_SETTINGS,
  nameKey,
  type DataPort,
  type LearnSettings,
  type Point,
  type Question,
  type ReviewLog,
  type StoredTopic,
} from './types.ts'
import { registerStoreBackend, type PointStore } from './store.ts'

const POINTS_FILE = 'points.json'
const REVIEWS_FILE = 'reviews.jsonl'
const SETTINGS_FILE = 'settings.json'
const TOPICS_FILE = 'topics.json'
const QUESTIONS_FILE = 'questions.json'

interface PointsFile {
  version: number
  points: Point[]
}

const SCHEMA_VERSION = 1

/**
 * JSON/JSONL backend.
 *
 * Chosen for this size of data (thousands of points, tens of thousands of
 * reviews) because it stays diffable and hand-editable. Writes are serialised
 * through one promise chain, so two rapid calls cannot interleave a read with a
 * half-finished write.
 */
export class JsonPointStore implements PointStore {
  readonly kind = 'json'

  private points: Point[] | null = null
  private topics: StoredTopic[] | null = null
  private questions: Question[] | null = null
  private reviews: ReviewLog[] | null = null
  private queue: Promise<unknown> = Promise.resolve()

  private readonly port: DataPort

  constructor(port: DataPort) {
    this.port = port
  }

  private run<T>(task: () => Promise<T>): Promise<T> {
    const next = this.queue.then(task, task)
    this.queue = next.catch(() => undefined)
    return next
  }

  async init(): Promise<void> {
    await this.run(async () => {
      await this.loadPoints()
      await this.loadReviews()
    })
  }

  private async loadPoints(): Promise<Point[]> {
    if (this.points) return this.points
    const raw = await this.port.read(POINTS_FILE)
    this.points = parsePoints(raw)
    return this.points
  }

  private async loadReviews(): Promise<ReviewLog[]> {
    if (this.reviews) return this.reviews
    const raw = await this.port.read(REVIEWS_FILE)
    this.reviews = parseReviews(raw)
    return this.reviews
  }

  private async flushPoints(): Promise<void> {
    const payload: PointsFile = { version: SCHEMA_VERSION, points: this.points ?? [] }
    await this.port.write(POINTS_FILE, JSON.stringify(payload, null, 2))
  }

  all(): Promise<Point[]> {
    return this.run(async () => [...(await this.loadPoints())])
  }

  get(id: string): Promise<Point | null> {
    return this.run(async () => (await this.loadPoints()).find((point) => point.id === id) ?? null)
  }

  upsert(points: Point[]): Promise<{ created: number; updated: number }> {
    return this.run(async () => {
      const list = await this.loadPoints()
      let created = 0
      let updated = 0

      for (const incoming of points) {
        const index = list.findIndex((point) => point.id === incoming.id)
        if (index >= 0) {
          list[index] = { ...incoming }
          updated += 1
        } else {
          list.push({ ...incoming })
          created += 1
        }
      }

      await this.flushPoints()
      return { created, updated }
    })
  }

  private async loadTopics(): Promise<StoredTopic[]> {
    if (this.topics) return this.topics
    const raw = await this.port.read(TOPICS_FILE)
    this.topics = parseTopics(raw)
    return this.topics
  }

  private async loadQuestions(): Promise<Question[]> {
    if (this.questions) return this.questions
    const raw = await this.port.read(QUESTIONS_FILE)
    this.questions = parseQuestions(raw)
    return this.questions
  }

  allQuestions(): Promise<Question[]> {
    return this.run(async () => [...(await this.loadQuestions())])
  }

  upsertQuestions(questions: Question[]): Promise<{ created: number; updated: number }> {
    return this.run(async () => {
      const list = await this.loadQuestions()
      let created = 0
      let updated = 0
      for (const incoming of questions) {
        const index = list.findIndex((question) => question.id === incoming.id)
        if (index >= 0) {
          list[index] = { ...incoming }
          updated += 1
        } else {
          list.push({ ...incoming })
          created += 1
        }
      }
      this.questions = list
      await this.port.write(
        QUESTIONS_FILE,
        JSON.stringify({ version: SCHEMA_VERSION, questions: list }, null, 2),
      )
      return { created, updated }
    })
  }

  removeQuestion(id: string): Promise<void> {
    return this.run(async () => {
      const list = await this.loadQuestions()
      this.questions = list.filter((question) => question.id !== id)
      await this.port.write(
        QUESTIONS_FILE,
        JSON.stringify({ version: SCHEMA_VERSION, questions: this.questions }, null, 2),
      )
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

  remove(id: string): Promise<void> {
    return this.run(async () => {
      const list = await this.loadPoints()
      this.points = list.filter((point) => point.id !== id)
      await this.flushPoints()
    })
  }

  log(entry: ReviewLog): Promise<void> {
    return this.run(async () => {
      const list = await this.loadReviews()
      list.push(entry)
      // One line per review: a crash mid-write costs at most the last line.
      await this.port.write(REVIEWS_FILE, list.map((item) => JSON.stringify(item)).join('\n') + '\n')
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
    const raw = await this.port.read(SETTINGS_FILE)
    if (!raw) return { ...DEFAULT_SETTINGS }
    try {
      const parsed = JSON.parse(raw) as Partial<LearnSettings>
      return { ...DEFAULT_SETTINGS, ...parsed }
    } catch {
      return { ...DEFAULT_SETTINGS }
    }
  }

  writeSettings(settings: LearnSettings): Promise<void> {
    return this.port.write(SETTINGS_FILE, JSON.stringify(settings, null, 2))
  }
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

function parsePoints(raw: string | null): Point[] {
  if (!raw) return []
  try {
    const parsed = JSON.parse(raw) as PointsFile | Point[]
    if (Array.isArray(parsed)) return sanitise(parsed)
    if (parsed && Array.isArray(parsed.points)) return sanitise(parsed.points)
    return []
  } catch {
    return []
  }
}

function parseQuestions(raw: string | null): Question[] {
  if (!raw) return []
  try {
    const parsed = JSON.parse(raw) as { questions?: unknown[] } | unknown[]
    const list = Array.isArray(parsed) ? parsed : parsed.questions
    if (!Array.isArray(list)) return []
    return list.flatMap((entry) => {
      if (!entry || typeof entry !== 'object') return []
      const record = entry as Question & { pointId?: string | null }
      if (typeof record.id !== 'string') return []
      // Older records bound a question to a single point.
      const pointIds = Array.isArray(record.pointIds)
        ? record.pointIds
        : record.pointId
          ? [record.pointId]
          : []
      return [{ ...record, pointIds }]
    })
  } catch {
    return []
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

function sanitise(points: Point[]): Point[] {
  return points
    .filter((point) => point && typeof point.id === 'string' && typeof point.name === 'string')
    .map((point) => ({
      ...point,
      aliases: Array.isArray(point.aliases) ? point.aliases : [],
      topics: Array.isArray(point.topics) ? point.topics : [],
      mastery: typeof point.mastery === 'number' ? point.mastery : 0,
      reviews: typeof point.reviews === 'number' ? point.reviews : 0,
      lastReviewedAt: point.lastReviewedAt ?? null,
      dueAt: point.dueAt ?? null,
    }))
}

registerStoreBackend('json', (port) => new JsonPointStore(port))
