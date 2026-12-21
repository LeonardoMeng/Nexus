import { MISS_BELOW, WEAK_BELOW, updateMastery } from './mastery.ts'
import {
  EMPTY_MASTERY,
  KNOWLEDGE_KEYS,
  nameKey,
  type DataPort,
  type Evidence,
  type KnowledgePoint,
  type LearnerUser,
  type Mastery,
  type OtherLearner,
  type StoredTopic,
  type WeakPoint,
} from './types.ts'

/** Shared by everyone who opens the workspace. */
const POINTS_FILE = 'points.json'
const TOPICS_FILE = 'topics.json'

/** Per person, under `users/<id>/`. */
const USERS_DIR = 'users'
const PROFILE_FILE = 'profile.json'
const STATE_FILE = 'state.json'
const EVIDENCE_FILE = 'evidence.jsonl'

const VERSION = 1
const SAFE_ID = /^[\w-]+$/

interface StateFile {
  version: number
  points: Record<string, Mastery>
}

interface Profile extends LearnerUser {
  /** Whose records were copied in, if any (plugins copy theirs too). */
  inheritedFrom?: string
}

export interface KnowledgeStoreOptions {
  user: LearnerUser | (() => Promise<LearnerUser>)
  /** git control for the per-person directory. */
  privacy?: {
    ignored(dir: string): Promise<boolean>
    setIgnored(dir: string, ignored: boolean): Promise<void>
  }
  /**
   * Where Learn kept all of this before the harness owned it
   * (`.nexus/plugins/learn/`). Read once, when this store is still empty.
   */
  legacy?: DataPort
}

/**
 * The harness's learner store: knowledge points and topics (shared), and per
 * person the mastery of each point and the evidence it was computed from.
 *
 * JSON / JSONL in `.nexus/learner/`, diffable and hand-editable. Each person
 * writes only their own `users/<id>/`, so two people committing the same
 * workspace never conflict. Writes go through one promise chain.
 */
export class KnowledgeStore {
  private pointList: KnowledgePoint[] | null = null
  private topicList: StoredTopic[] | null = null
  private state: StateFile | null = null
  private evidenceList: Evidence[] | null = null
  private resolved: LearnerUser | null = null
  private queue: Promise<unknown> = Promise.resolve()
  private ready: Promise<void> | null = null

  private readonly port: DataPort
  private readonly options: KnowledgeStoreOptions

  constructor(port: DataPort, options: KnowledgeStoreOptions) {
    this.port = port
    this.options = options
  }

  private run<T>(task: () => Promise<T>): Promise<T> {
    const next = this.queue.then(task, task)
    this.queue = next.catch(() => undefined)
    return next
  }

  /** Load and migrate once; every public call waits for it. */
  init(): Promise<void> {
    this.ready ??= this.run(async () => {
      await this.writeProfile()
      await this.migrateFromLearn()
    })
    return this.ready
  }

  private async me(): Promise<LearnerUser> {
    if (this.resolved) return this.resolved
    const source = this.options.user
    const user = typeof source === 'function' ? await source() : source
    if (!SAFE_ID.test(user.id)) throw new Error(`invalid user id: ${user.id}`)
    this.resolved = user
    return user
  }

  private async userFile(file: string, userId?: string): Promise<string> {
    return `${USERS_DIR}/${userId ?? (await this.me()).id}/${file}`
  }

  // -- identity ----------------------------------------------------------------

  async user(): Promise<LearnerUser> {
    await this.init()
    return this.me()
  }

  /** Ask the host again (after a rename) and refresh `profile.json`. */
  async refreshUser(): Promise<void> {
    await this.init()
    await this.run(async () => {
      this.resolved = null
      await this.writeProfile()
    })
  }

  private async readProfile(userId?: string): Promise<Profile | null> {
    return parseProfile(await this.port.read(await this.userFile(PROFILE_FILE, userId)))
  }

  /** `profile.json` says whose directory this is, so others can tell. */
  private async writeProfile(extra: Partial<Profile> = {}): Promise<void> {
    const user = await this.me()
    const path = await this.userFile(PROFILE_FILE)
    const current = parseProfile(await this.port.read(path))
    const next: Profile = { ...current, ...extra, id: user.id, name: user.name }
    const text = JSON.stringify(next, null, 2)
    if ((await this.port.read(path)) !== text) await this.port.write(path, text)
  }

  async inheritedFrom(): Promise<string | null> {
    await this.init()
    return (await this.readProfile())?.inheritedFrom ?? null
  }

  async hasOwnProgress(): Promise<boolean> {
    await this.init()
    return this.run(async () => {
      const state = await this.loadState()
      return Object.keys(state.points).length > 0 || (await this.loadEvidence()).length > 0
    })
  }

  async otherLearners(): Promise<OtherLearner[]> {
    await this.init()
    return this.run(async () => {
      const me = await this.me()
      const ids = (await this.port.list(USERS_DIR)).filter((id) => id !== me.id && SAFE_ID.test(id))
      const found: OtherLearner[] = []
      for (const id of ids) {
        const state = parseState(await this.port.read(await this.userFile(STATE_FILE, id)))
        const evidence = parseLines<Evidence>(await this.port.read(await this.userFile(EVIDENCE_FILE, id)))
        const points = Object.keys(state.points).length
        if (points === 0 && evidence.length === 0) continue
        const profile = await this.readProfile(id)
        found.push({ id, name: profile?.name ?? id.slice(0, 8), points, evidence: evidence.length })
      }
      return found
    })
  }

  /**
   * Take over another person's mastery and evidence: copied under the current
   * person's id, the original left in place. Memory is not copied — where
   * someone gets stuck is personal. Plugins see `inheritedFrom` and copy their
   * own records.
   */
  async inherit(fromUserId: string): Promise<void> {
    await this.init()
    await this.run(async () => {
      const me = await this.me()
      if (fromUserId === me.id || !SAFE_ID.test(fromUserId)) throw new Error('invalid source')
      for (const file of [STATE_FILE, EVIDENCE_FILE]) {
        const raw = await this.port.read(await this.userFile(file, fromUserId))
        if (raw !== null) await this.port.write(await this.userFile(file), raw)
      }
      this.state = null
      this.evidenceList = null
      await this.writeProfile({ inheritedFrom: fromUserId })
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

  // -- knowledge -----------------------------------------------------------------

  private async loadPoints(): Promise<KnowledgePoint[]> {
    this.pointList ??= sanitisePoints(parseList(await this.port.read(POINTS_FILE), 'points'))
    return this.pointList
  }

  private async flushPoints(): Promise<void> {
    await this.port.write(POINTS_FILE, JSON.stringify({ version: VERSION, points: this.pointList ?? [] }, null, 2))
  }

  private async loadTopics(): Promise<StoredTopic[]> {
    this.topicList ??= parseList(await this.port.read(TOPICS_FILE), 'topics').filter(
      (topic): topic is StoredTopic & Record<string, unknown> => typeof topic.key === 'string',
    ) as StoredTopic[]
    return this.topicList
  }

  private async flushTopics(): Promise<void> {
    await this.port.write(TOPICS_FILE, JSON.stringify({ version: VERSION, topics: this.topicList ?? [] }, null, 2))
  }

  async points(): Promise<KnowledgePoint[]> {
    await this.init()
    return this.run(async () => (await this.loadPoints()).map((point) => ({ ...point })))
  }

  /** Insert or replace by id; only the knowledge fields are kept. */
  async upsertPoints(points: KnowledgePoint[]): Promise<{ created: number; updated: number }> {
    await this.init()
    return this.run(async () => {
      const list = await this.loadPoints()
      let created = 0
      let updated = 0
      for (const incoming of points) {
        const record = toKnowledge(incoming)
        const index = list.findIndex((point) => point.id === record.id)
        if (index >= 0) {
          list[index] = record
          updated += 1
        } else {
          list.push(record)
          created += 1
        }
      }
      await this.flushPoints()
      return { created, updated }
    })
  }

  async removePoint(id: string): Promise<void> {
    await this.init()
    await this.run(async () => {
      this.pointList = (await this.loadPoints()).filter((point) => point.id !== id)
      await this.flushPoints()
      const state = await this.loadState()
      if (state.points[id]) {
        delete state.points[id]
        await this.flushState()
      }
    })
  }

  async topics(): Promise<StoredTopic[]> {
    await this.init()
    return this.run(async () => (await this.loadTopics()).map((topic) => ({ ...topic })))
  }

  async upsertTopics(topics: StoredTopic[]): Promise<{ created: number; updated: number }> {
    await this.init()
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
      await this.flushTopics()
      return { created, updated }
    })
  }

  async removeTopic(key: string): Promise<void> {
    await this.init()
    await this.run(async () => {
      this.topicList = (await this.loadTopics()).filter((topic) => topic.key !== key)
      await this.flushTopics()
    })
  }

  // -- mastery and evidence ------------------------------------------------------------

  private async loadState(): Promise<StateFile> {
    this.state ??= parseState(await this.port.read(await this.userFile(STATE_FILE)))
    return this.state
  }

  private async flushState(): Promise<void> {
    await this.port.write(await this.userFile(STATE_FILE), JSON.stringify(this.state ?? emptyState(), null, 2))
  }

  private async loadEvidence(): Promise<Evidence[]> {
    this.evidenceList ??= parseLines<Evidence>(await this.port.read(await this.userFile(EVIDENCE_FILE)))
    return this.evidenceList
  }

  /** Mastery of the given points (all known when omitted); unseen points are absent. */
  async mastery(pointIds?: string[]): Promise<Record<string, Mastery>> {
    await this.init()
    return this.run(async () => {
      const state = await this.loadState()
      const out: Record<string, Mastery> = {}
      for (const [id, value] of Object.entries(state.points)) {
        if (!pointIds || pointIds.includes(id)) out[id] = { ...EMPTY_MASTERY, ...value }
      }
      return out
    })
  }

  /**
   * Record observations and move mastery accordingly. Evidence on points not
   * in the bank is ignored. Returns the new mastery of the points touched.
   */
  async report(evidence: Evidence[]): Promise<Record<string, Mastery>> {
    await this.init()
    return this.run(async () => {
      const known = new Set((await this.loadPoints()).map((point) => point.id))
      const state = await this.loadState()
      const list = await this.loadEvidence()
      const lines: string[] = []
      const touched: Record<string, Mastery> = {}
      for (const entry of evidence) {
        if (!known.has(entry.pointId) || !Number.isFinite(entry.score)) continue
        const clean: Evidence = { ...entry, score: Math.min(Math.max(entry.score, 0), 5) }
        const before = state.points[clean.pointId] ?? EMPTY_MASTERY
        const next: Mastery = {
          mastery: updateMastery(before.mastery, clean.score),
          evidence: before.evidence + 1,
          lastSeenAt: clean.at,
        }
        state.points[clean.pointId] = next
        touched[clean.pointId] = next
        list.push(clean)
        lines.push(JSON.stringify(clean))
      }
      if (lines.length === 0) return touched
      await this.flushState()
      const path = await this.userFile(EVIDENCE_FILE)
      const raw = (await this.port.read(path)) ?? ''
      await this.port.write(path, `${raw && !raw.endsWith('\n') ? `${raw}\n` : raw}${lines.join('\n')}\n`)
      return touched
    })
  }

  /** Evidence for one point (newest first), or everything since `since`. */
  async evidence(options: { pointId?: string; since?: string; limit?: number } = {}): Promise<Evidence[]> {
    await this.init()
    return this.run(async () => {
      const list = (await this.loadEvidence()).filter(
        (entry) =>
          (!options.pointId || entry.pointId === options.pointId) && (!options.since || entry.at > options.since),
      )
      return list.slice(-(options.limit ?? 50)).reverse()
    })
  }

  /**
   * Points worth working on: low mastery, or missed in the last few answers.
   * Only points with some evidence; weakest first. `pageRel` keeps those of
   * one page's topics.
   */
  async weakPoints(options: { limit?: number; pageRel?: string } = {}): Promise<WeakPoint[]> {
    const [points, topics, mastery] = [await this.points(), await this.topics(), await this.mastery()]
    const recent = await this.evidence({ limit: 500 })
    const onPage = options.pageRel
      ? new Set(topics.filter((topic) => topic.pageRel === options.pageRel).map((topic) => topic.id))
      : null
    const out: WeakPoint[] = []
    for (const point of points) {
      const state = mastery[point.id]
      if (!state || state.evidence === 0) continue
      if (onPage && !point.topics.some((id) => onPage.has(id))) continue
      const reasons: WeakPoint['reasons'] = []
      if (state.mastery < WEAK_BELOW) reasons.push('low-mastery')
      const last = recent.filter((entry) => entry.pointId === point.id).slice(0, 3)
      if (last.some((entry) => entry.score < MISS_BELOW)) reasons.push('recent-mistakes')
      if (reasons.length > 0) out.push({ pointId: point.id, name: point.name, mastery: state.mastery, reasons })
    }
    out.sort((a, b) => a.mastery - b.mastery)
    return out.slice(0, options.limit ?? 20)
  }

  // -- migration -----------------------------------------------------------------------

  /**
   * Learn used to keep the knowledge points, topics and everyone's mastery in
   * `.nexus/plugins/learn/`. When this store is still empty, copy them here:
   * points and topics as they are, each person's mastery from Learn's
   * `state.json`, their review log as evidence. Learn's files stay where they
   * are; Learn keeps its schedule and questions.
   */
  private async migrateFromLearn(): Promise<void> {
    const legacy = this.options.legacy
    if (!legacy || (await this.port.read(POINTS_FILE)) !== null) return
    await this.copyLegacyMemory(legacy)
    const rawPoints = parseList(await legacy.read(POINTS_FILE), 'points')
    if (rawPoints.length === 0) return

    this.pointList = sanitisePoints(rawPoints)
    await this.flushPoints()
    const rawTopics = await legacy.read(TOPICS_FILE)
    if (rawTopics !== null) {
      this.topicList = null
      await this.port.write(TOPICS_FILE, rawTopics)
    }

    // Before Learn's v2 the current person's progress sat in the shared points.
    const me = await this.me()
    const inline: Record<string, Mastery> = {}
    for (const entry of rawPoints) {
      if (typeof entry.id === 'string' && typeof entry.mastery === 'number') {
        inline[entry.id] = fromLearnState(entry)
      }
    }

    const ids = new Set((await legacy.list(USERS_DIR)).filter((id) => SAFE_ID.test(id)))
    if (Object.keys(inline).length > 0) ids.add(me.id)
    for (const id of ids) {
      const state = parseRawState(await legacy.read(`${USERS_DIR}/${id}/${STATE_FILE}`))
      const points: Record<string, Mastery> = id === me.id ? { ...inline } : {}
      for (const [pointId, value] of Object.entries(state)) points[pointId] = fromLearnState(value)
      if (Object.keys(points).length > 0) {
        await this.port.write(
          `${USERS_DIR}/${id}/${STATE_FILE}`,
          JSON.stringify({ version: VERSION, points }, null, 2),
        )
      }
      const reviews = parseLines<Record<string, unknown>>(await legacy.read(`${USERS_DIR}/${id}/reviews.jsonl`))
      const evidence = reviews.flatMap((review): Evidence[] =>
        typeof review.pointId === 'string' && typeof review.score === 'number' && typeof review.at === 'string'
          ? [
              {
                pointId: review.pointId,
                score: review.score,
                at: review.at,
                source: 'learn',
                ...(typeof review.questionId === 'string' ? { ref: review.questionId } : {}),
              },
            ]
          : [],
      )
      if (evidence.length > 0) {
        await this.port.write(
          `${USERS_DIR}/${id}/${EVIDENCE_FILE}`,
          evidence.map((entry) => JSON.stringify(entry)).join('\n') + '\n',
        )
      }
      if (id !== me.id) {
        const profile = await legacy.read(`${USERS_DIR}/${id}/${PROFILE_FILE}`)
        if (profile !== null) await this.port.write(`${USERS_DIR}/${id}/${PROFILE_FILE}`, profile)
      }
    }
    this.state = null
    this.evidenceList = null
  }

  private async copyLegacyMemory(legacy: DataPort): Promise<void> {
    for (const id of (await legacy.list(USERS_DIR)).filter((entry) => SAFE_ID.test(entry))) {
      const from = `${USERS_DIR}/${id}/memory`
      const files = [
        ...MEMORY_FILES,
        ...(await legacy.list(`${from}/points`)).filter((name) => name.endsWith('.md')).map((name) => `points/${name}`),
      ]
      for (const file of files) {
        const raw = await legacy.read(`${from}/${file}`)
        if (raw !== null && (await this.port.read(`${from}/${file}`)) === null) {
          await this.port.write(`${from}/${file}`, raw)
        }
      }
    }
  }
}

/** Memory files Learn kept for a while (`users/<id>/memory/`), copied as they are. */
const MEMORY_FILES = ['MEMORY.md', 'profile.md', 'inbox.jsonl', 'changelog.jsonl', 'dream.json']

/**
 * Import merge: identity is the normalised name (or one of its aliases).
 * Existing points keep their id; only the descriptive fields and the topic
 * list are refreshed, so re-importing a fresh export is safe.
 */
export function mergeByName<T extends KnowledgePoint>(
  existing: T[],
  incoming: T[],
): { points: T[]; created: number; merged: number } {
  const byKey = new Map<string, T>()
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
    if (candidate.prerequisites?.length) {
      hit.prerequisites = Array.from(new Set([...(hit.prerequisites ?? []), ...candidate.prerequisites]))
    }
    merged += 1
  }
  return { points: result, created, merged }
}

function toKnowledge(point: KnowledgePoint): KnowledgePoint {
  const out: Record<string, unknown> = {}
  for (const key of KNOWLEDGE_KEYS) if (point[key] !== undefined) out[key] = point[key]
  return out as unknown as KnowledgePoint
}

function sanitisePoints(list: Record<string, unknown>[]): KnowledgePoint[] {
  return list
    .filter((point) => typeof point.id === 'string' && typeof point.name === 'string')
    .map((point) =>
      toKnowledge({
        ...(point as unknown as KnowledgePoint),
        aliases: Array.isArray(point.aliases) ? (point.aliases as string[]) : [],
        topics: Array.isArray(point.topics) ? (point.topics as string[]) : [],
        statement: typeof point.statement === 'string' ? point.statement : '',
        createdAt: typeof point.createdAt === 'string' ? point.createdAt : new Date(0).toISOString(),
      }),
    )
}

/** Learn's old per-point progress → mastery. */
function fromLearnState(value: Record<string, unknown> | unknown): Mastery {
  const entry = (value ?? {}) as Record<string, unknown>
  return {
    mastery: typeof entry.mastery === 'number' ? entry.mastery : 0,
    evidence: typeof entry.reviews === 'number' ? entry.reviews : 0,
    lastSeenAt: typeof entry.lastReviewedAt === 'string' ? entry.lastReviewedAt : null,
  }
}

function parseRawState(raw: string | null): Record<string, unknown> {
  if (!raw) return {}
  try {
    const parsed = JSON.parse(raw) as { points?: Record<string, unknown> }
    return parsed.points && typeof parsed.points === 'object' ? parsed.points : {}
  } catch {
    return {}
  }
}

const emptyState = (): StateFile => ({ version: VERSION, points: {} })

function parseState(raw: string | null): StateFile {
  const points = parseRawState(raw)
  const out: Record<string, Mastery> = {}
  for (const [id, value] of Object.entries(points)) {
    const entry = value as Partial<Mastery>
    out[id] = {
      mastery: typeof entry.mastery === 'number' ? entry.mastery : 0,
      evidence: typeof entry.evidence === 'number' ? entry.evidence : 0,
      lastSeenAt: typeof entry.lastSeenAt === 'string' ? entry.lastSeenAt : null,
    }
  }
  return { version: VERSION, points: out }
}

function parseProfile(raw: string | null): Profile | null {
  if (!raw) return null
  try {
    const parsed = JSON.parse(raw) as Partial<Profile>
    return typeof parsed.id === 'string' && typeof parsed.name === 'string' ? (parsed as Profile) : null
  } catch {
    return null
  }
}

/** The list inside `{ version, <key>: [...] }`, or a bare array. */
function parseList(raw: string | null, key: string): Record<string, unknown>[] {
  if (!raw) return []
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown> | unknown[]
    const list = Array.isArray(parsed) ? parsed : parsed?.[key]
    return Array.isArray(list)
      ? list.filter((entry): entry is Record<string, unknown> => !!entry && typeof entry === 'object')
      : []
  } catch {
    return []
  }
}

function parseLines<T>(raw: string | null): T[] {
  if (!raw) return []
  return raw.split('\n').flatMap((line) => {
    if (!line.trim()) return []
    try {
      return [JSON.parse(line) as T]
    } catch {
      return []
    }
  })
}
