/**
 * What the MCP tools do, without MCP: plain functions over the study store
 * and the notes. Tools only read and write data; none of them calls a model.
 */
import { cellsOf, changedCells, misconceptionsOf, openersFor } from './mastery.ts'
import { applyNoteEdits, hashText, type NoteEdit } from './noteEdit.ts'
import { StudyStore } from './store.ts'
import { BLOOM_LEVELS, type BloomLevel, type Cell, type Mode, type Outcome, type Topic } from './types.ts'

export interface NoteHit {
  relPath: string
  title: string
  snippet: string
}

export interface NoteDocument {
  relPath: string
  title: string
  markdown: string
  frontmatter: Record<string, unknown>
  /** Pages this note links to (relative paths or [[titles]]). */
  links: { text: string; target: string }[]
}

/** The notes as the study service needs them. */
export interface NotesPort {
  search(query: string, limit: number): Promise<NoteHit[]>
  /** By workspace-relative path or by title. */
  read(ref: string): Promise<NoteDocument | null>
  write(input: { title: string; content: string; mode: 'create' | 'append'; parent?: string }): Promise<{
    relPath: string
    created: boolean
  }>
  /** The file exactly as on disk, by path or title. */
  readRaw(ref: string): Promise<{ relPath: string; text: string } | null>
  /** Write the file exactly as given (no frontmatter rewrite). */
  writeRaw(relPath: string, text: string): Promise<void>
}

/** Where session notes go, at the workspace root. */
export const SESSION_FOLDER = 'Study Sessions'

const SNIPPET = 600

function topicView(topic: Topic) {
  return {
    id: topic.id,
    name: topic.name,
    aliases: topic.aliases,
    summary: topic.summary,
    group: topic.group ?? null,
    status: topic.status,
    notes: topic.noteRels,
  }
}

function grid(cells: Cell[]) {
  return cells.map((c) => ({
    bloom: c.bloom,
    status: c.status,
    evidence: c.evidence,
    last_at: c.lastAt,
    last_outcome: c.lastOutcome,
    open_misconceptions: c.misconceptions,
  }))
}

export class StudyService {
  readonly store: StudyStore
  private readonly notes: NotesPort

  constructor(store: StudyStore, notes: NotesPort) {
    this.store = store
    this.notes = notes
  }

  // -- notes -------------------------------------------------------------------

  searchNotes(query: string, limit = 10) {
    return this.notes.search(query, Math.min(Math.max(limit, 1), 50))
  }

  readNote(ref: string) {
    return this.notes.read(ref)
  }

  writeNote(input: { title: string; content: string; mode: 'create' | 'append'; parent?: string }) {
    return this.notes.write(input)
  }

  /**
   * Local edits that keep the rest of the note byte for byte. Without
   * `apply` it only previews; applying needs the `base_hash` of that preview,
   * so a note changed in between is never overwritten.
   */
  async editNote(input: { ref: string; edits: NoteEdit[]; apply?: boolean; baseHash?: string }) {
    const raw = await this.notes.readRaw(input.ref)
    if (!raw) throw new Error(`no note "${input.ref}"`)
    const hash = hashText(raw.text)
    const result = applyNoteEdits(raw.text, input.edits)
    if (!input.apply) {
      return {
        applied: false,
        note: raw.relPath,
        base_hash: hash,
        changes: result.previews,
        next_step:
          'Show these changes to the learner. Only after they agree, call edit_note again with the same edits, ' +
          'apply: true and this base_hash.',
      }
    }
    if (input.baseHash !== hash) {
      throw new Error('The note changed since the preview (or base_hash is missing). Preview again first.')
    }
    await this.notes.writeRaw(raw.relPath, result.text)
    return { applied: true, note: raw.relPath, changes: result.previews }
  }

  // -- learning -------------------------------------------------------------------

  private async topicState(topicId: string) {
    const [probes, sessions, classics] = await Promise.all([
      this.store.probes(),
      this.store.sessions(),
      this.store.classics(),
    ])
    const misconceptions = misconceptionsOf(probes)
    const cells = cellsOf(topicId, probes, misconceptions)
    return { probes, sessions, classics, misconceptions, cells }
  }

  async learningContext(query: string) {
    const topic = await this.store.findTopic(query)
    if (!topic) {
      const similar = await this.store.similarTopics(query)
      const notes = await this.notes.search(query, 5)
      return {
        found: false,
        message:
          'No such topic yet. Pick one of the similar topics, or call start_session with this name: it is ' +
          'added as a candidate topic for the learner to confirm in Nexus.',
        similar_topics: similar.map(topicView),
        related_notes: notes,
      }
    }

    const state = await this.topicState(topic.id)
    const notes: NoteHit[] = []
    for (const rel of topic.noteRels) {
      const doc = await this.notes.read(rel)
      if (doc) notes.push({ relPath: doc.relPath, title: doc.title, snippet: doc.markdown.slice(0, SNIPPET) })
    }
    for (const hit of await this.notes.search(topic.name, 5)) {
      if (!notes.some((n) => n.relPath === hit.relPath)) notes.push(hit)
    }

    const lastSession = state.sessions
      .filter((s) => s.topicId === topic.id && s.endedAt)
      .sort((a, b) => ((a.endedAt ?? '') < (b.endedAt ?? '') ? -1 : 1))
      .at(-1)

    return {
      found: true,
      topic: topicView(topic),
      mastery: grid(state.cells),
      unknown_levels: state.cells.filter((c) => c.status === 'unknown').map((c) => c.bloom),
      open_misconceptions: state.misconceptions
        .filter((m) => m.topicId === topic.id && !m.resolvedBy)
        .map((m) => ({ id: m.id, bloom: m.bloom, description: m.description, found_at: m.foundAt })),
      suggested_openers: openersFor({ topicId: topic.id, ...state }),
      classic_questions: state.classics
        .filter((q) => q.topicIds.includes(topic.id))
        .map((q) => ({ id: q.id, prompt: q.prompt, bloom: q.bloom, key_points: q.keyPoints })),
      last_session: lastSession
        ? { id: lastSession.id, mode: lastSession.mode, ended_at: lastSession.endedAt, summary: lastSession.summary }
        : null,
      related_notes: notes,
    }
  }

  async startSession(topicQuery: string, mode: Mode) {
    const { topic, created } = await this.store.ensureTopic(topicQuery)
    const session = await this.store.startSession(topic.id, mode)
    return {
      session_id: session.id,
      topic: topicView(topic),
      topic_created_as_candidate: created,
    }
  }

  async recordProbe(input: {
    sessionId?: string
    topic?: string
    bloom: BloomLevel
    question: string
    outcome: Outcome
    hintLevel?: number
    misconception?: string
    resolvesMisconception?: string
    uncertain?: boolean
    classicQuestionId?: string
    mode?: Mode
  }) {
    const session = input.sessionId ? await this.store.session(input.sessionId) : null
    if (input.sessionId && !session) throw new Error(`unknown session: ${input.sessionId}`)
    if (session?.endedAt) throw new Error('this session has ended; start a new one')

    const topicQuery = input.topic?.trim()
    const { topic, created } = topicQuery
      ? await this.store.ensureTopic(topicQuery)
      : session
        ? { topic: (await this.store.findTopic(session.topicId)) as Topic, created: false }
        : (() => {
            throw new Error('give a topic or a session_id')
          })()

    const notes: string[] = []
    if (input.resolvesMisconception) {
      const target = misconceptionsOf(await this.store.probes()).find((m) => m.id === input.resolvesMisconception)
      if (!target) notes.push(`unknown misconception id ${input.resolvesMisconception}; nothing to resolve`)
      else if (!['independent', 'tests_passed'].includes(input.outcome))
        notes.push('the misconception stays open: it clears only when answered right without help')
    }

    const before = (await this.topicState(topic.id)).cells
    const probe = await this.store.recordProbe({
      sessionId: session?.id ?? null,
      topicId: topic.id,
      bloom: input.bloom,
      question: input.question,
      outcome: input.outcome,
      hintLevel: Math.min(Math.max(Math.round(input.hintLevel ?? 0), 0), 3),
      misconception: input.misconception?.trim() || undefined,
      resolvesMisconception: input.resolvesMisconception || undefined,
      uncertain: input.uncertain ?? false,
      classicQuestionId: input.classicQuestionId || undefined,
      mode: input.mode,
    })
    const after = (await this.topicState(topic.id)).cells
    const cell = after.find((c) => c.bloom === input.bloom) as Cell

    return {
      probe_id: probe.id,
      topic: topic.name,
      topic_created_as_candidate: created,
      cell: grid([cell])[0],
      changes: changedCells(before, after),
      misconception_id: probe.misconception ? probe.id : null,
      notes,
    }
  }

  async endSession(input: { sessionId: string; summary: string; nextOpeners: string[] }) {
    const session = await this.store.session(input.sessionId)
    if (!session) throw new Error(`unknown session: ${input.sessionId}`)
    if (session.endedAt) throw new Error('this session has already ended')
    const topic = await this.store.findTopic(session.topicId)

    const probes = await this.store.probes()
    const mine = probes.filter((p) => p.sessionId === session.id)
    const before = cellsOf(
      session.topicId,
      probes.filter((p) => p.sessionId !== session.id && p.at < session.startedAt),
    )
    const after = cellsOf(session.topicId, probes)

    const date = session.startedAt.slice(0, 10)
    const note = await this.notes.write({
      title: `${date} ${topic?.name ?? 'Session'} (${session.mode})`,
      content: sessionNote({
        topic: topic?.name ?? session.topicId,
        topicNotes: topic?.noteRels ?? [],
        mode: session.mode,
        summary: input.summary,
        nextOpeners: input.nextOpeners,
        probes: mine.map((p) => ({ bloom: p.bloom, question: p.question, outcome: p.outcome, misconception: p.misconception })),
        cells: after,
      }),
      mode: 'create',
      parent: SESSION_FOLDER,
    })
    await this.store.endSession(session.id, input.summary, input.nextOpeners, note.relPath)

    return {
      session_id: session.id,
      probes_recorded: mine.length,
      note: note.relPath,
      mastery: grid(after),
      changes: changedCells(before, after),
    }
  }
}

const OUTCOME_LABEL: Record<Outcome, string> = {
  independent: 'answered alone',
  light_hint: 'after a light hint',
  scaffolded: 'after breaking it down',
  told: 'had to be told',
  wrong: 'wrong',
  tests_passed: 'tests passed',
  tests_failed: 'tests failed',
}

/** The session written back as a note. Plain markdown, links to the topic's notes. */
export function sessionNote(input: {
  topic: string
  topicNotes: string[]
  mode: Mode
  summary: string
  nextOpeners: string[]
  probes: { bloom: BloomLevel; question: string; outcome: Outcome; misconception?: string }[]
  cells: Cell[]
}): string {
  const lines: string[] = []
  lines.push(`**Topic:** ${input.topic} · **Mode:** ${input.mode}`)
  if (input.topicNotes.length > 0) {
    lines.push('', `**Notes:** ${input.topicNotes.map((rel) => `[${rel.replace(/\.md$/, '')}](<${rel}>)`).join(', ')}`)
  }
  lines.push('', '## Summary', '', input.summary.trim())
  if (input.probes.length > 0) {
    lines.push('', '## Probes', '')
    for (const p of input.probes) {
      const mis = p.misconception ? ` — misconception: ${p.misconception}` : ''
      lines.push(`- *${p.bloom}* · ${p.question} — ${OUTCOME_LABEL[p.outcome]}${mis}`)
    }
  }
  lines.push('', '## Mastery', '', `| ${BLOOM_LEVELS.join(' | ')} |`, `|${BLOOM_LEVELS.map(() => ' --- |').join('')}`)
  lines.push(`| ${input.cells.map((c) => c.status).join(' | ')} |`)
  if (input.nextOpeners.length > 0) {
    lines.push('', '## Next time', '')
    for (const opener of input.nextOpeners) lines.push(`- ${opener}`)
  }
  return `${lines.join('\n')}\n`
}
