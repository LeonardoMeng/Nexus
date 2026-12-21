/**
 * Files of the study model, in the workspace:
 *
 *   .nexus/study/topics.json             shared: what there is to learn
 *   .nexus/study/classics.json           shared: classic questions
 *   .nexus/study/users/<id>/probes.jsonl per person, append-only evidence
 *   .nexus/study/users/<id>/sessions.jsonl per person, session events
 *
 * No Electron here, so scripts can drive it directly. Files are read on every
 * call (they are small, and someone may edit them by hand); writes go through
 * one promise chain, which is enough because only the app process writes.
 */
import { randomUUID } from 'node:crypto'
import { promises as fs } from 'node:fs'
import { dirname, join } from 'node:path'
import { importLegacy, listIn } from './importLegacy.ts'
import type { ClassicQuestion, Mode, Probe, Session, SessionEvent, Topic } from './types.ts'

const VERSION = 1
const SAFE_ID = /^[\w-]+$/

export interface StudyStoreOptions {
  /** Workspace root. */
  root: string
  userId: string
  /** Where the Learn era kept its data; read once to seed an empty store. */
  legacyLearnerDir?: string
  legacyLearnDir?: string
  now?: () => string
}

/** " Self-Attention " → "self attention", for comparing names. */
export function nameKey(name: string): string {
  return name.trim().toLowerCase().replace(/[\s_-]+/g, ' ')
}

async function readText(path: string): Promise<string | null> {
  return fs.readFile(path, 'utf8').catch(() => null)
}

async function writeAtomic(path: string, contents: string): Promise<void> {
  await fs.mkdir(dirname(path), { recursive: true })
  const tmp = `${path}.tmp-${process.pid}-${Date.now()}`
  await fs.writeFile(tmp, contents, 'utf8')
  await fs.rename(tmp, path)
}

function parseLines<T>(raw: string | null): T[] {
  if (!raw) return []
  const out: T[] = []
  for (const line of raw.split('\n')) {
    if (!line.trim()) continue
    try {
      out.push(JSON.parse(line) as T)
    } catch {
      // a half-written last line must not hide the rest
    }
  }
  return out
}

export class StudyStore {
  readonly dir: string
  private readonly options: StudyStoreOptions
  private queue: Promise<unknown> = Promise.resolve()
  private ready: Promise<{ imported: { topics: number; classics: number } | null }> | null = null

  constructor(options: StudyStoreOptions) {
    if (!SAFE_ID.test(options.userId)) throw new Error(`invalid user id: ${options.userId}`)
    this.options = options
    this.dir = join(options.root, '.nexus', 'study')
  }

  private now(): string {
    return this.options.now?.() ?? new Date().toISOString()
  }

  private run<T>(task: () => Promise<T>): Promise<T> {
    const next = this.queue.then(task, task)
    this.queue = next.catch(() => undefined)
    return next
  }

  private path(file: string): string {
    return join(this.dir, file)
  }

  private userPath(file: string): string {
    return join(this.dir, 'users', this.options.userId, file)
  }

  /** Seed from the Learn era when there is no study data yet. Idempotent. */
  init(): Promise<{ imported: { topics: number; classics: number } | null }> {
    this.ready ??= this.run(async () => {
      if ((await readText(this.path('topics.json'))) !== null) return { imported: null }
      const learner = this.options.legacyLearnerDir ?? join(this.options.root, '.nexus', 'learner')
      const learn = this.options.legacyLearnDir ?? join(this.options.root, '.nexus', 'plugins', 'learn')
      const seeded = importLegacy({
        points: listIn(await readText(join(learner, 'points.json')), 'points'),
        headings: listIn(await readText(join(learner, 'topics.json')), 'topics'),
        questions: listIn(await readText(join(learn, 'questions.json')), 'questions'),
        now: this.now(),
      })
      await this.saveTopics(seeded.topics)
      await this.saveClassics(seeded.classics)
      return { imported: { topics: seeded.topics.length, classics: seeded.classics.length } }
    })
    return this.ready
  }

  // -- shared ------------------------------------------------------------------

  async topics(): Promise<Topic[]> {
    await this.init()
    return listIn(await readText(this.path('topics.json')), 'topics') as Topic[]
  }

  async classics(): Promise<ClassicQuestion[]> {
    await this.init()
    return listIn(await readText(this.path('classics.json')), 'questions') as ClassicQuestion[]
  }

  private async saveTopics(topics: Topic[]): Promise<void> {
    await writeAtomic(this.path('topics.json'), `${JSON.stringify({ version: VERSION, topics }, null, 2)}\n`)
  }

  private async saveClassics(questions: ClassicQuestion[]): Promise<void> {
    await writeAtomic(this.path('classics.json'), `${JSON.stringify({ version: VERSION, questions }, null, 2)}\n`)
  }

  /** By id, name or alias (case, spaces, dashes ignored). */
  async findTopic(query: string): Promise<Topic | null> {
    const key = nameKey(query)
    const all = await this.topics()
    return (
      all.find((t) => t.id === query.trim()) ??
      all.find((t) => nameKey(t.name) === key) ??
      all.find((t) => t.aliases.some((alias) => nameKey(alias) === key)) ??
      null
    )
  }

  /** Topics whose name or alias contains the query, for "did you mean". */
  async similarTopics(query: string, limit = 5): Promise<Topic[]> {
    const key = nameKey(query)
    if (!key) return []
    return (await this.topics())
      .filter((t) => [t.name, ...t.aliases].some((n) => nameKey(n).includes(key) || key.includes(nameKey(n))))
      .slice(0, limit)
  }

  /**
   * The topic a client named, or a new candidate for the learner to confirm
   * in the app. Evidence is never dropped because a topic is new.
   */
  async ensureTopic(query: string): Promise<{ topic: Topic; created: boolean }> {
    const found = await this.findTopic(query)
    if (found) return { topic: found, created: false }
    const name = query.trim()
    if (!name) throw new Error('topic is empty')
    return this.run(async () => {
      const all = listIn(await readText(this.path('topics.json')), 'topics') as Topic[]
      const again = all.find((t) => nameKey(t.name) === nameKey(name))
      if (again) return { topic: again, created: false }
      const topic: Topic = {
        id: randomUUID(),
        name,
        aliases: [],
        summary: '',
        noteRels: [],
        parent: null,
        status: 'candidate',
        source: 'ai',
        createdAt: this.now(),
      }
      await this.saveTopics([...all, topic])
      return { topic, created: true }
    })
  }

  // -- per person ----------------------------------------------------------------

  async probes(): Promise<Probe[]> {
    await this.init()
    return parseLines<Probe>(await readText(this.userPath('probes.jsonl')))
  }

  async sessions(): Promise<Session[]> {
    await this.init()
    const byId = new Map<string, Session>()
    for (const event of parseLines<SessionEvent>(await readText(this.userPath('sessions.jsonl')))) {
      if (event.type === 'start') {
        byId.set(event.id, {
          id: event.id,
          topicId: event.topicId,
          mode: event.mode,
          startedAt: event.at,
          endedAt: null,
          summary: null,
          nextOpeners: [],
          noteRel: null,
        })
      } else {
        const session = byId.get(event.id)
        if (!session) continue
        session.endedAt = event.at
        session.summary = event.summary
        session.nextOpeners = event.nextOpeners
        session.noteRel = event.noteRel ?? null
      }
    }
    return [...byId.values()]
  }

  async session(id: string): Promise<Session | null> {
    return (await this.sessions()).find((s) => s.id === id) ?? null
  }

  private append(file: string, record: unknown): Promise<void> {
    return this.run(async () => {
      const path = this.userPath(file)
      await fs.mkdir(dirname(path), { recursive: true })
      await fs.appendFile(path, `${JSON.stringify(record)}\n`, 'utf8')
    })
  }

  async startSession(topicId: string, mode: Mode): Promise<Session> {
    await this.init()
    const event: SessionEvent = { type: 'start', id: randomUUID(), topicId, mode, at: this.now() }
    await this.append('sessions.jsonl', event)
    return (await this.session(event.id)) as Session
  }

  async endSession(id: string, summary: string, nextOpeners: string[], noteRel?: string): Promise<Session> {
    await this.init()
    const event: SessionEvent = { type: 'end', id, summary, nextOpeners, noteRel, at: this.now() }
    await this.append('sessions.jsonl', event)
    return (await this.session(id)) as Session
  }

  async recordProbe(probe: Omit<Probe, 'id' | 'at'>): Promise<Probe> {
    await this.init()
    const full: Probe = { ...probe, id: randomUUID(), at: this.now() }
    await this.append('probes.jsonl', full)
    return full
  }
}
