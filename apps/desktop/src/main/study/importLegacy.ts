/**
 * One-time seed from the Learn era: knowledge points become topics, Learn's
 * questions become classic questions. Old mastery, reviews and scores are
 * not carried over: they were computed for a different way of asking, so
 * evidence starts from zero (design decision).
 */
import type { BloomLevel, ClassicQuestion, Topic } from './types.ts'

interface LegacyPoint {
  id?: unknown
  name?: unknown
  aliases?: unknown
  statement?: unknown
  detail?: unknown
  topics?: unknown
  createdAt?: unknown
}

interface LegacyHeading {
  id?: unknown
  path?: unknown
  pageRel?: unknown
}

interface LegacyQuestion {
  id?: unknown
  pointIds?: unknown
  type?: unknown
  prompt?: unknown
  reference?: unknown
  rubric?: unknown
  createdAt?: unknown
}

const str = (value: unknown): string => (typeof value === 'string' ? value : '')
const strings = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string' && item.trim() !== '') : []

/** `{ version, <key>: [...] }` or a bare array; anything else is empty. */
export function listIn(raw: string | null, key: string): unknown[] {
  if (!raw) return []
  try {
    const parsed = JSON.parse(raw) as unknown
    if (Array.isArray(parsed)) return parsed
    const inner = (parsed as Record<string, unknown> | null)?.[key]
    return Array.isArray(inner) ? inner : []
  } catch {
    return []
  }
}

export function importLegacy(input: {
  points: unknown[]
  headings: unknown[]
  questions: unknown[]
  now: string
}): { topics: Topic[]; classics: ClassicQuestion[] } {
  const headings = new Map<string, { path: string[]; pageRel: string }>()
  for (const raw of input.headings as LegacyHeading[]) {
    const id = str(raw?.id)
    if (id) headings.set(id, { path: strings(raw.path), pageRel: str(raw.pageRel) })
  }

  const topics: Topic[] = []
  for (const raw of input.points as LegacyPoint[]) {
    const id = str(raw?.id)
    const name = str(raw?.name).trim()
    if (!id || !name) continue
    const groups = strings(raw.topics).map((key) => headings.get(key)).filter((h) => h !== undefined)
    const noteRels = [...new Set(groups.map((h) => h.pageRel).filter(Boolean))]
    const summary = [str(raw.statement), str(raw.detail)].filter(Boolean).join('\n\n')
    topics.push({
      id,
      name,
      aliases: strings(raw.aliases),
      summary,
      noteRels,
      parent: null,
      group: groups[0]?.path.join(' / ') || undefined,
      status: 'confirmed',
      source: 'import',
      createdAt: str(raw.createdAt) || input.now,
    })
  }

  const known = new Set(topics.map((topic) => topic.id))
  const classics: ClassicQuestion[] = []
  for (const raw of input.questions as LegacyQuestion[]) {
    const id = str(raw?.id)
    const prompt = str(raw?.prompt).trim()
    const topicIds = strings(raw?.pointIds).filter((pointId) => known.has(pointId))
    if (!id || !prompt || topicIds.length === 0) continue
    const rubric = Array.isArray(raw.rubric)
      ? (raw.rubric as { text?: unknown }[]).map((item) => str(item?.text).trim()).filter(Boolean)
      : []
    const reference = str(raw.reference).trim()
    // Learn's "explain" asks why; a cloze asks for the term itself.
    const bloom: BloomLevel = raw.type === 'cloze' ? 'remember' : 'understand'
    classics.push({
      id,
      topicIds,
      prompt,
      bloom,
      keyPoints: rubric.length > 0 ? rubric : reference ? [reference] : [],
      source: 'import',
      legacyId: id,
      createdAt: str(raw.createdAt) || input.now,
    })
  }

  return { topics, classics }
}
