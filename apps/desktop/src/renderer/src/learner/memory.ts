/**
 * The tutor's long-term memory about one learner.
 *
 * Plain files under `users/<userId>/memory/`, readable and editable by the
 * person, travelling with the notes in git:
 *
 *   MEMORY.md            the small overview put into every conversation
 *   profile.md           how this person learns (preferences, habits)
 *   points/<pointId>.md  one page per knowledge point: sticking points,
 *                        misconceptions, explanations that worked
 *   inbox.jsonl          facts the tutor noted during a chat, not yet sorted
 *   changelog.jsonl      every change to the files above, newest last
 *
 * Only facts that cannot be read off the notes or the review records belong
 * here; mastery and due dates stay in `state.json`. Every write is checked
 * against a size limit and logged, so any change can be undone.
 */

export const MEMORY_DIR = 'memory'
export const OVERVIEW_FILE = 'MEMORY.md'
export const PROFILE_FILE = 'profile.md'
export const POINTS_DIR = 'points'
export const INBOX_FILE = 'inbox.jsonl'
export const CHANGELOG_FILE = 'changelog.jsonl'
export const DREAM_FILE = 'dream.json'

export type MemoryKind = 'overview' | 'profile' | 'point'
export type PointStatus = 'active' | 'settled' | 'archived'
export const POINT_STATUSES: PointStatus[] = ['active', 'settled', 'archived']

/** Size limits; the dreaming step (A3.5) is told the same numbers. */
export const LIMITS: Record<MemoryKind, { lines: number; bytes: number }> = {
  overview: { lines: 60, bytes: 4096 },
  profile: { lines: 40, bytes: 4096 },
  point: { lines: 80, bytes: 8192 },
}

/** Who made a change: the person on the memory page, the tutor, dreaming, or a plugin (`plugin:learn`). */
export type MemoryAuthor = 'you' | 'tutor' | 'dream' | `plugin:${string}`

export interface PointPage {
  pointId: string
  name: string
  status: PointStatus
  /** ISO date of the last change. */
  updated: string
  /** Text after the front matter. */
  body: string
}

export interface InboxEntry {
  id: string
  at: string
  by: MemoryAuthor
  text: string
  pointId?: string
}

export interface ChangeEntry {
  id: string
  at: string
  by: MemoryAuthor
  /** Path inside the memory folder (`points/p1.md`). */
  file: string
  /** `null` when the file did not exist before / was removed. */
  before: string | null
  after: string | null
  reason?: string
  /** Set on changes made together by one daily sorting run. */
  batch?: string
}

/** One daily sorting run, as shown on the memory page. */
export interface DreamRun {
  at: string
  result: 'ok' | 'skipped' | 'failed'
  /** Why it was skipped or failed. */
  reason?: string
  batch?: string
  chats: number
  notes: number
  changes: number
  /** Characters sent to the model (a stand-in for cost). */
  chars: number
}

export interface DreamState {
  /** Last run that finished (ok). */
  lastRunAt?: string
  paused?: boolean
  /** Conversation id → its `updatedAt` when last sorted. */
  processed: Record<string, string>
  /** Newest last; the last 20 are kept. */
  runs: DreamRun[]
}

export interface MemoryHit {
  file: string
  pointId?: string
  line: string
}

/** What the memory needs from storage (the plugin's data API). */
export interface MemoryPort {
  list(dir?: string): Promise<string[]>
  read(file: string): Promise<string | null>
  write(file: string, contents: string): Promise<void>
  remove?(file: string): Promise<void>
}

const SAFE_ID = /^[\w-]+$/

// ---------------------------------------------------------------------------
// File format

/**
 * Front matter: `---`, `key: value` lines, `---`. Only flat string values;
 * that is all a memory page needs, so no YAML library.
 */
export function parseFrontMatter(text: string): { meta: Record<string, string>; body: string } {
  const normalized = text.replace(/\r\n/g, '\n')
  if (!normalized.startsWith('---\n')) return { meta: {}, body: normalized }
  const end = normalized.indexOf('\n---', 4)
  if (end < 0) return { meta: {}, body: normalized }
  const meta: Record<string, string> = {}
  for (const line of normalized.slice(4, end).split('\n')) {
    const match = /^([\w-]+):\s*(.*)$/.exec(line.trim())
    if (match) meta[match[1]] = match[2].replace(/^["']|["']$/g, '')
  }
  const rest = normalized.slice(end + 4)
  return { meta, body: rest.startsWith('\n') ? rest.slice(1) : rest }
}

export function formatPointPage(page: Omit<PointPage, 'body'>, body: string): string {
  return [
    '---',
    `point: ${page.pointId}`,
    `name: ${page.name.replace(/\n/g, ' ')}`,
    `status: ${page.status}`,
    `updated: ${page.updated}`,
    '---',
    body.replace(/^\n+/, ''),
  ].join('\n')
}

/** A new page for a point: the three sections the tutor fills. */
export function pointTemplate(pointId: string, name: string, today: string, english: boolean): string {
  const sections = english
    ? ['## Sticking points', '', '## Misconceptions', '', '## What worked', '']
    : ['## 卡点', '', '## 误解', '', '## 对你有效的讲法', '']
  return formatPointPage({ pointId, name, status: 'active', updated: today }, sections.join('\n'))
}

export function parsePointPage(text: string, fallbackId = ''): PointPage {
  const { meta, body } = parseFrontMatter(text)
  const status = POINT_STATUSES.includes(meta.status as PointStatus) ? (meta.status as PointStatus) : 'active'
  return {
    pointId: meta.point || fallbackId,
    name: meta.name || fallbackId,
    status,
    updated: meta.updated || '',
    body,
  }
}

const byteLength = (text: string): number => new TextEncoder().encode(text).length

/** Problems that keep `text` from being saved as a memory file of `kind`; empty when fine. */
export function validateMemory(kind: MemoryKind, text: string, pointId?: string): string[] {
  const problems: string[] = []
  const limit = LIMITS[kind]
  const lines = text.replace(/\n+$/, '').split('\n').length
  if (lines > limit.lines) problems.push(`too long: ${lines} lines (limit ${limit.lines})`)
  const bytes = byteLength(text)
  if (bytes > limit.bytes) problems.push(`too large: ${bytes} bytes (limit ${limit.bytes})`)
  if (kind === 'point') {
    const { meta } = parseFrontMatter(text)
    if (!meta.point) problems.push('missing front matter field: point')
    else if (pointId && meta.point !== pointId) problems.push(`front matter point is ${meta.point}, expected ${pointId}`)
    if (!meta.name) problems.push('missing front matter field: name')
    if (meta.status && !POINT_STATUSES.includes(meta.status as PointStatus)) {
      problems.push(`unknown status: ${meta.status}`)
    }
  }
  return problems
}

function parseLines<T>(raw: string | null): T[] {
  if (!raw) return []
  const out: T[] = []
  for (const line of raw.split('\n')) {
    if (!line.trim()) continue
    try {
      out.push(JSON.parse(line) as T)
    } catch {
      // A broken line (e.g. a merge leftover) is skipped, not fatal.
    }
  }
  return out
}

const newId = (): string => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`

// ---------------------------------------------------------------------------
// Store

export class MemoryStore {
  private readonly port: MemoryPort
  private readonly user: () => Promise<{ id: string }>
  private readonly now: () => Date

  constructor(port: MemoryPort, user: () => Promise<{ id: string }>, now: () => Date = () => new Date()) {
    this.port = port
    this.user = user
    this.now = now
  }

  private async base(): Promise<string> {
    const { id } = await this.user()
    if (!SAFE_ID.test(id)) throw new Error(`invalid user id: ${id}`)
    return `users/${id}/${MEMORY_DIR}`
  }

  /** Path inside the memory folder for a kind of file. */
  static fileFor(kind: MemoryKind, pointId?: string): string {
    if (kind === 'overview') return OVERVIEW_FILE
    if (kind === 'profile') return PROFILE_FILE
    if (!pointId || !SAFE_ID.test(pointId)) throw new Error(`invalid point id: ${pointId}`)
    return `${POINTS_DIR}/${pointId}.md`
  }

  private async path(file: string): Promise<string> {
    return `${await this.base()}/${file}`
  }

  async read(kind: MemoryKind, pointId?: string): Promise<string | null> {
    return this.port.read(await this.path(MemoryStore.fileFor(kind, pointId)))
  }

  async point(pointId: string): Promise<PointPage | null> {
    const raw = await this.read('point', pointId)
    return raw === null ? null : parsePointPage(raw, pointId)
  }

  async points(): Promise<PointPage[]> {
    const names = await this.port.list(await this.path(POINTS_DIR))
    const pages: PointPage[] = []
    for (const name of names.filter((entry) => entry.endsWith('.md')).sort()) {
      const pointId = name.slice(0, -3)
      if (!SAFE_ID.test(pointId)) continue
      const page = await this.point(pointId)
      if (page) pages.push(page)
    }
    return pages
  }

  /**
   * Save one memory file after checking it. Throws with the problems when it
   * does not pass, so nothing half-valid is written. A point page gets its
   * `updated` date refreshed. Unchanged text is not written or logged.
   */
  async save(
    kind: MemoryKind,
    text: string,
    options: { by: MemoryAuthor; pointId?: string; reason?: string; batch?: string },
  ): Promise<ChangeEntry | null> {
    const file = MemoryStore.fileFor(kind, options.pointId)
    const next = this.normalize(kind, text, options.pointId)
    const problems = validateMemory(kind, next, options.pointId)
    if (problems.length > 0) throw new Error(problems.join('; '))
    const before = await this.port.read(await this.path(file))
    if (before === next) return null
    await this.port.write(await this.path(file), next)
    return this.log({
      by: options.by,
      file,
      before,
      after: next,
      ...(options.reason ? { reason: options.reason } : {}),
      ...(options.batch ? { batch: options.batch } : {}),
    })
  }

  /** What `save` would write: line endings, a final newline, a point page's date. */
  normalize(kind: MemoryKind, text: string, pointId?: string): string {
    let next = text.replace(/\r\n/g, '\n')
    if (kind === 'point') {
      const page = parsePointPage(next, pointId)
      next = formatPointPage({ ...page, updated: this.today() }, page.body)
    }
    return next.endsWith('\n') ? next : `${next}\n`
  }

  /** Problems `save` would refuse with; empty when it would be written. */
  check(kind: MemoryKind, text: string, pointId?: string): string[] {
    try {
      MemoryStore.fileFor(kind, pointId)
    } catch (error) {
      return [error instanceof Error ? error.message : String(error)]
    }
    return validateMemory(kind, this.normalize(kind, text, pointId), pointId)
  }

  /** Remove a point page (logged, so it can be put back). */
  async removePoint(pointId: string, by: MemoryAuthor, reason?: string): Promise<ChangeEntry | null> {
    const file = MemoryStore.fileFor('point', pointId)
    const path = await this.path(file)
    const before = await this.port.read(path)
    if (before === null) return null
    if (!this.port.remove) throw new Error('storage cannot remove files')
    await this.port.remove(path)
    return this.log({ by, file, before, after: null, reason })
  }

  /** Put a file back the way it was before `change`, as a new change. */
  async undo(change: ChangeEntry): Promise<ChangeEntry | null> {
    const path = await this.path(change.file)
    const current = await this.port.read(path)
    if (change.before === null) {
      if (current === null) return null
      if (!this.port.remove) throw new Error('storage cannot remove files')
      await this.port.remove(path)
    } else {
      if (current === change.before) return null
      await this.port.write(path, change.before)
    }
    return this.log({
      by: 'you',
      file: change.file,
      before: current,
      after: change.before,
      reason: `undo ${change.id}`,
    })
  }

  async changelog(limit = 100): Promise<ChangeEntry[]> {
    const all = parseLines<ChangeEntry>(await this.port.read(await this.path(CHANGELOG_FILE)))
    return all.slice(-limit).reverse()
  }

  private async log(entry: Omit<ChangeEntry, 'id' | 'at'>): Promise<ChangeEntry> {
    const full: ChangeEntry = { id: newId(), at: this.now().toISOString(), ...entry }
    await this.append(CHANGELOG_FILE, full)
    return full
  }

  private async append(file: string, value: unknown): Promise<void> {
    const path = await this.path(file)
    const raw = (await this.port.read(path)) ?? ''
    const prefix = raw && !raw.endsWith('\n') ? `${raw}\n` : raw
    await this.port.write(path, `${prefix}${JSON.stringify(value)}\n`)
  }

  private today(): string {
    return this.now().toISOString().slice(0, 10)
  }

  // -- inbox ---------------------------------------------------------------

  async inbox(): Promise<InboxEntry[]> {
    return parseLines<InboxEntry>(await this.port.read(await this.path(INBOX_FILE)))
  }

  /** Note a fact for later sorting. Short and plain; nothing else is touched. */
  async remember(text: string, options: { by: MemoryAuthor; pointId?: string }): Promise<InboxEntry> {
    const clean = text.trim().replace(/\s+/g, ' ').slice(0, 500)
    if (!clean) throw new Error('nothing to remember')
    const entry: InboxEntry = {
      id: newId(),
      at: this.now().toISOString(),
      by: options.by,
      text: clean,
      ...(options.pointId && SAFE_ID.test(options.pointId) ? { pointId: options.pointId } : {}),
    }
    await this.append(INBOX_FILE, entry)
    return entry
  }

  async forget(...inboxIds: string[]): Promise<void> {
    const path = await this.path(INBOX_FILE)
    const drop = new Set(inboxIds)
    const kept = (await this.inbox()).filter((entry) => !drop.has(entry.id))
    await this.port.write(path, kept.map((entry) => `${JSON.stringify(entry)}\n`).join(''))
  }

  // -- daily sorting state ---------------------------------------------------

  async dreamState(): Promise<DreamState> {
    const raw = await this.port.read(await this.path(DREAM_FILE))
    try {
      const parsed = raw ? (JSON.parse(raw) as Partial<DreamState>) : {}
      return {
        ...parsed,
        processed: parsed.processed ?? {},
        runs: Array.isArray(parsed.runs) ? parsed.runs : [],
      }
    } catch {
      return { processed: {}, runs: [] }
    }
  }

  async saveDreamState(state: DreamState): Promise<void> {
    const next = { ...state, runs: state.runs.slice(-20) }
    await this.port.write(await this.path(DREAM_FILE), `${JSON.stringify(next, null, 2)}\n`)
  }

  // -- reading for the tutor -----------------------------------------------

  /** Lines that contain every word of `query`, across all memory files. */
  async search(query: string, limit = 20): Promise<MemoryHit[]> {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean)
    if (words.length === 0) return []
    const hits: MemoryHit[] = []
    const scan = (file: string, text: string | null, pointId?: string, prefix = ''): void => {
      if (!text) return
      for (const line of text.split('\n')) {
        const haystack = `${prefix} ${line}`.toLowerCase()
        if (line.trim() && words.every((word) => haystack.includes(word))) {
          hits.push({ file, ...(pointId ? { pointId } : {}), line: line.trim() })
        }
      }
    }
    scan(OVERVIEW_FILE, await this.read('overview'))
    scan(PROFILE_FILE, await this.read('profile'))
    for (const page of await this.points()) {
      scan(MemoryStore.fileFor('point', page.pointId), page.body, page.pointId, page.name)
    }
    for (const entry of await this.inbox()) {
      const haystack = entry.text.toLowerCase()
      if (words.every((word) => haystack.includes(word))) {
        hits.push({ file: INBOX_FILE, ...(entry.pointId ? { pointId: entry.pointId } : {}), line: entry.text })
      }
    }
    return hits.slice(0, limit)
  }

  /**
   * The memory part of the system prompt: overview, profile and the pages of
   * the points in play, within `maxChars`. Archived pages are left out;
   * settled ones contribute their first line only. Empty when there is
   * nothing to say.
   */
  async context(pointIds: string[], maxChars: number): Promise<string> {
    if (maxChars <= 0) return ''
    const overview = (await this.read('overview'))?.trim() ?? ''
    const profile = (await this.read('profile'))?.trim() ?? ''
    const pages: string[] = []
    for (const id of [...new Set(pointIds)].filter((entry) => SAFE_ID.test(entry))) {
      const page = await this.point(id)
      if (!page || page.status === 'archived') continue
      const body = compact(page.body)
      if (!body) continue
      const text =
        page.status === 'settled'
          ? body.split('\n').find((line) => line.trim() && !/^#{1,6}\s/.test(line)) ?? ''
          : body
      if (!text) continue
      pages.push(`### ${page.name} (${page.status}, updated ${page.updated || 'unknown'})\n${text}`)
    }
    if (!overview && !profile && pages.length === 0) return ''

    const parts = [
      '## What you remember about this learner',
      'Notes from earlier conversations. They can be out of date or wrong: treat them as hints, ' +
        'check with the learner when it matters, and trust what they say now over these notes. ' +
        'Lines marked "unconfirmed" or "待确认" are guesses.',
    ]
    if (overview) parts.push(overview)
    if (profile) parts.push(`### How they learn\n${profile}`)
    let text = parts.join('\n\n')
    for (const page of pages) {
      const next = `${text}\n\n${page}`
      if (next.length > maxChars) break
      text = next
    }
    if (text.length > maxChars) text = `${text.slice(0, Math.max(0, maxChars - 20))}\n…[memory cut]`
    return text
  }
}

/** A page body without empty sections and blank runs, for the prompt. */
function compact(body: string): string {
  const lines = body.split('\n')
  const out: string[] = []
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index]
    if (/^#{1,6}\s/.test(line)) {
      const rest = lines.slice(index + 1)
      const nextHeading = rest.findIndex((entry) => /^#{1,6}\s/.test(entry))
      const section = nextHeading < 0 ? rest : rest.slice(0, nextHeading)
      if (section.every((entry) => !entry.trim())) continue
    }
    if (!line.trim() && (out.length === 0 || !out[out.length - 1].trim())) continue
    out.push(line)
  }
  return out.join('\n').trim()
}
