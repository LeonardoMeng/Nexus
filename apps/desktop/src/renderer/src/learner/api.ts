import { MemoryStore, parseFrontMatter, type PointPage } from './memory.ts'
import { KnowledgeStore } from './store.ts'
import { WEAK_BELOW } from './mastery.ts'
import {
  nameKey,
  type Evidence,
  type KnowledgePoint,
  type LearnerUser,
  type Mastery,
  type OtherLearner,
  type StoredTopic,
  type WeakPoint,
} from './types.ts'

/**
 * What the harness tells plugins about the learner, and what plugins may
 * tell it. A review plugin asks for weak points and memory before a session
 * and reports scores after it; the harness turns them into mastery and,
 * through the daily sorting, into memory.
 */
export interface LearnerApi {
  me(): Promise<LearnerUser>
  points: {
    list(): Promise<KnowledgePoint[]>
    get(id: string): Promise<KnowledgePoint | null>
    /** By words in name, aliases or statement. */
    find(query: string): Promise<KnowledgePoint[]>
    /** Points whose topics come from a page. */
    onPage(pageRel: string): Promise<KnowledgePoint[]>
    upsert(points: KnowledgePoint[]): Promise<{ created: number; updated: number }>
    remove(id: string): Promise<void>
  }
  topics: {
    list(): Promise<StoredTopic[]>
    upsert(topics: StoredTopic[]): Promise<{ created: number; updated: number }>
    remove(key: string): Promise<void>
  }
  /** Mastery of the given points (all seen points when omitted). */
  state(pointIds?: string[]): Promise<Record<string, Mastery>>
  evidence(options?: { pointId?: string; since?: string; limit?: number }): Promise<Evidence[]>
  weakPoints(options?: { limit?: number; pageRel?: string }): Promise<WeakPoint[]>
  /** Hand back observations (scores 0–5). `source` defaults to the caller. Returns new mastery. */
  report(evidence: (Omit<Evidence, 'source'> & { source?: string })[]): Promise<Record<string, Mastery>>
  memory: {
    /** What is remembered about these points (pages that exist). */
    recall(pointIds: string[]): Promise<PointPage[]>
    /** A note for the daily sorting ("this answer shows a misconception about …"). */
    note(text: string, pointId?: string): Promise<void>
  }
  identity: {
    rename(name: string): Promise<LearnerUser>
    others(): Promise<OtherLearner[]>
    inherit(fromUserId: string): Promise<void>
    /** Whose records were copied in, so a plugin can copy its own too. */
    inheritedFrom(): Promise<string | null>
    hasOwnProgress(): Promise<boolean>
    isPrivate(): Promise<boolean>
    setPrivate(value: boolean): Promise<void>
  }
  /** Called after any change (points, mastery, identity). */
  onChange(listener: () => void): () => void
}

/** The harness's learner: one knowledge store and one memory per workspace. */
export class Learner {
  readonly knowledge: KnowledgeStore
  readonly memory: MemoryStore
  private readonly listeners = new Set<() => void>()
  private readonly renameUser: (name: string) => Promise<LearnerUser>

  constructor(knowledge: KnowledgeStore, memory: MemoryStore, rename: (name: string) => Promise<LearnerUser>) {
    this.knowledge = knowledge
    this.memory = memory
    this.renameUser = rename
  }

  changed(): void {
    for (const listener of this.listeners) listener()
  }

  /** Weak points by mastery and recent answers, plus active pages that note a misconception. */
  async weakPoints(options: { limit?: number; pageRel?: string } = {}): Promise<WeakPoint[]> {
    const limit = options.limit ?? 20
    const weak = await this.knowledge.weakPoints({ ...options, limit: 1000 })
    const byId = new Map(weak.map((entry) => [entry.pointId, entry]))
    const points = new Map((await this.knowledge.points()).map((point) => [point.id, point]))
    const mastery = await this.knowledge.mastery()
    const onPage = options.pageRel ? new Set((await this.onPage(options.pageRel)).map((point) => point.id)) : null
    for (const page of await this.memory.points()) {
      if (page.status !== 'active' || !hasMisconception(page.body)) continue
      const point = points.get(page.pointId)
      if (!point || (onPage && !onPage.has(point.id))) continue
      const entry = byId.get(point.id)
      if (entry) entry.reasons.push('misconception')
      else {
        const added: WeakPoint = {
          pointId: point.id,
          name: point.name,
          mastery: mastery[point.id]?.mastery ?? 0,
          reasons: ['misconception'],
        }
        weak.push(added)
        byId.set(point.id, added)
      }
    }
    weak.sort((a, b) => b.reasons.length - a.reasons.length || a.mastery - b.mastery)
    const picked = weak.slice(0, limit)
    for (const entry of picked) {
      const shaky = shakyPrerequisites(points.get(entry.pointId), points, mastery)
      if (shaky.length > 0) entry.shakyPrerequisites = shaky
    }
    return picked
  }

  async onPage(pageRel: string): Promise<KnowledgePoint[]> {
    const topics = new Set(
      (await this.knowledge.topics()).filter((topic) => topic.pageRel === pageRel).map((topic) => topic.id),
    )
    return (await this.knowledge.points()).filter((point) => point.topics.some((id) => topics.has(id)))
  }

  /** The API as one caller sees it: evidence and notes are tagged with `caller`. */
  api(caller: string): LearnerApi {
    const k = this.knowledge
    const notify = async <T>(work: Promise<T>): Promise<T> => {
      const value = await work
      this.changed()
      return value
    }
    return {
      me: () => k.user(),
      points: {
        list: () => k.points(),
        get: async (id) => (await k.points()).find((point) => point.id === id) ?? null,
        find: async (query) => {
          const key = nameKey(query)
          return (await k.points()).filter((point) =>
            nameKey([point.name, ...point.aliases, point.statement].join(' ')).includes(key),
          )
        },
        onPage: (pageRel) => this.onPage(pageRel),
        upsert: (points) => notify(k.upsertPoints(points)),
        remove: (id) => notify(k.removePoint(id)),
      },
      topics: {
        list: () => k.topics(),
        upsert: (topics) => notify(k.upsertTopics(topics)),
        remove: (key) => notify(k.removeTopic(key)),
      },
      state: (pointIds) => k.mastery(pointIds),
      evidence: (options) => k.evidence(options),
      weakPoints: (options) => this.weakPoints(options),
      report: (evidence) => notify(k.report(evidence.map((entry) => ({ ...entry, source: entry.source ?? caller })))),
      memory: {
        recall: async (pointIds) => {
          const pages: PointPage[] = []
          for (const id of pointIds) {
            const page = await this.memory.point(id).catch(() => null)
            if (page) pages.push(page)
          }
          return pages
        },
        note: async (text, pointId) => {
          await this.memory.remember(text, {
            by: caller === 'tutor' ? 'tutor' : `plugin:${caller}`,
            ...(pointId ? { pointId } : {}),
          })
        },
      },
      identity: {
        rename: async (name) => {
          const user = await this.renameUser(name)
          await k.refreshUser()
          this.changed()
          return user
        },
        others: () => k.otherLearners(),
        inherit: (from) => notify(k.inherit(from)),
        inheritedFrom: () => k.inheritedFrom(),
        hasOwnProgress: () => k.hasOwnProgress(),
        isPrivate: () => k.isPrivate(),
        setPrivate: (value) => notify(k.setPrivate(value)),
      },
      onChange: (listener) => {
        this.listeners.add(listener)
        return () => this.listeners.delete(listener)
      },
    }
  }
}

/** Prerequisites of `point` the learner has not shown they know (low mastery or no evidence). */
export function shakyPrerequisites(
  point: KnowledgePoint | undefined,
  points: Map<string, KnowledgePoint>,
  mastery: Record<string, Mastery>,
): { pointId: string; name: string; mastery: number | null }[] {
  return (point?.prerequisites ?? []).flatMap((id) => {
    const prerequisite = points.get(id)
    if (!prerequisite) return []
    const state = mastery[id]
    if (state && state.evidence > 0 && state.mastery >= WEAK_BELOW) return []
    return [{ pointId: id, name: prerequisite.name, mastery: state && state.evidence > 0 ? state.mastery : null }]
  })
}

/** Whether a point page's second section (misconceptions) has entries. */
function hasMisconception(body: string): boolean {
  const { body: text } = parseFrontMatter(body)
  const sections = text.split(/^##\s+/m).slice(1)
  const misconceptions = sections[1]
  if (!misconceptions) return false
  return misconceptions
    .split('\n')
    .slice(1)
    .some((line) => line.trim().startsWith('-'))
}
