import type { Point, Question, RubricItem } from './types.ts'

/**
 * Bulk import for the question bank.
 *
 * Generated sets are written by hand (or by a model following the prompt), so
 * points are referenced **by name** and resolved here — a model never sees the
 * internal ids.
 */
export interface ParsedQuestions {
  questions: Question[]
  /** Point names that did not match any knowledge point. */
  unknownPoints: string[]
  /** Prompts dropped because they duplicate an existing question. */
  duplicates: number
  error: string | null
}

const normalize = (text: string): string => text.trim().toLowerCase().replace(/\s+/g, ' ')

export function parseQuestionImport(
  raw: string,
  points: Point[],
  existing: Question[],
): ParsedQuestions {
  const fail = (error: string): ParsedQuestions => ({
    questions: [],
    unknownPoints: [],
    duplicates: 0,
    error,
  })

  let payload: unknown
  try {
    payload = JSON.parse(raw)
  } catch (error) {
    return fail(error instanceof Error ? error.message : 'invalid JSON')
  }

  const list = Array.isArray(payload)
    ? payload
    : (payload as { questions?: unknown })?.questions
  if (!Array.isArray(list)) return fail('missing "questions" array')

  const byName = new Map<string, Point>()
  for (const point of points) {
    byName.set(normalize(point.name), point)
    for (const alias of point.aliases) byName.set(normalize(alias), point)
  }

  const seen = new Set(existing.map((question) => normalize(question.prompt)))
  const unknown = new Set<string>()
  const questions: Question[] = []
  let duplicates = 0

  for (const entry of list as Record<string, unknown>[]) {
    const prompt = typeof entry.prompt === 'string' ? entry.prompt.trim() : ''
    const reference = typeof entry.reference === 'string' ? entry.reference.trim() : ''
    if (!prompt || !reference) continue

    if (seen.has(normalize(prompt))) {
      duplicates += 1
      continue
    }
    seen.add(normalize(prompt))

    const names = Array.isArray(entry.points)
      ? entry.points.filter((name): name is string => typeof name === 'string')
      : []
    const pointIds: string[] = []
    for (const name of names) {
      const match = byName.get(normalize(name))
      if (match) pointIds.push(match.id)
      else unknown.add(name)
    }

    const rubric = parseRubric(entry.rubric, byName)
    questions.push({
      id: crypto.randomUUID(),
      pointIds,
      ...(rubric.length > 0 ? { rubric } : {}),
      type: 'explain',
      prompt,
      reference,
      origin: 'manual',
      createdAt: new Date().toISOString(),
      attempts: 0,
      lastScore: null,
      wrongCount: 0,
      bookmarked: false,
    })
  }

  if (questions.length === 0 && duplicates === 0) {
    return fail('no valid questions (prompt and reference are required)')
  }

  return { questions, unknownPoints: [...unknown], duplicates, error: null }
}

/**
 * `rubric: [{ "text", "mustInclude"?: [...], "point"?: "<point name>", "weight"? }]`.
 * An item's point is named like the question's points; an unknown name leaves
 * the item for all of the question's points.
 */
export function parseRubric(raw: unknown, byName: Map<string, Point>): RubricItem[] {
  if (!Array.isArray(raw)) return []
  return raw.flatMap((entry, index) => {
    const item = (typeof entry === 'string' ? { text: entry } : entry) as Record<string, unknown>
    const text = typeof item?.text === 'string' ? item.text.trim() : ''
    if (!text) return []
    const must = Array.isArray(item.mustInclude)
      ? item.mustInclude.filter((term): term is string => typeof term === 'string' && term.trim() !== '')
      : []
    const point = typeof item.point === 'string' ? byName.get(normalize(item.point)) : undefined
    const weight = typeof item.weight === 'number' && item.weight > 0 ? item.weight : undefined
    return [
      {
        id: `r${index + 1}`,
        text,
        ...(must.length > 0 ? { mustInclude: must } : {}),
        ...(point ? { pointId: point.id } : {}),
        ...(weight ? { weight } : {}),
      },
    ]
  })
}
