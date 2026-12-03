import { isDue, priority } from './scoring.ts'
import type { Point, Question } from './types.ts'

/** The default question for a point: explain it. */
export function questionForPoint(point: Point): Question {
  return {
    id: `q-${point.id}`,
    pointIds: [point.id],
    type: 'explain',
    prompt: `Explain "${point.name}"`,
    reference: point.statement,
    origin: 'auto',
    createdAt: new Date().toISOString(),
    attempts: 0,
    lastScore: null,
    wrongCount: 0,
    bookmarked: remark(point),
  }
}

/** Keeps a migrated bookmark on the auto question. */
function remark(point: Point): boolean {
  return point.bookmarked === true
}

/**
 * Questions for every point, creating the default one where missing.
 *
 * Lazy rather than a migration step: points imported or created tomorrow get a
 * question the same way, and a point that already has a hand-written question
 * is left alone.
 */
export function ensureQuestions(points: Point[], questions: Question[]): Question[] {
  const covered = new Set(questions.flatMap((question) => question.pointIds))
  const created: Question[] = []
  for (const point of points) {
    if (covered.has(point.id)) continue
    created.push(questionForPoint(point))
  }
  return created
}

export interface QueueOptions {
  scope: string | null
  limit: number
  now?: number
  /** Only questions whose point is due (default). Set false to practise ahead. */
  onlyDue?: boolean
}

/**
 * Questions to ask right now, ordered by how much their point deserves it.
 * Questions whose point is gone are skipped.
 */
export function pickQuestionQueue(
  questions: Question[],
  points: Point[],
  { scope, limit, now = Date.now(), onlyDue = true }: QueueOptions,
): Question[] {
  const byId = new Map(points.map((point) => [point.id, point]))
  const candidates = questions.flatMap((question) => {
    const bound = question.pointIds.flatMap((id) => (byId.get(id) ? [byId.get(id)!] : []))
    if (bound.length === 0) return []
    const inScope = scope
      ? bound.filter((point) => point.topics.some((id) => id === scope || id.startsWith(`${scope}/`)))
      : bound
    if (inScope.length === 0) return []
    const due = onlyDue ? inScope.filter((point) => isDue(point, now)) : inScope
    if (due.length === 0) return []
    // A question that covers several points waits for the most urgent one.
    const top = due.reduce((best, point) => (priority(point, now) > priority(best, now) ? point : best))
    return [{ question, point: top }]
  })

  return candidates
    .sort((a, b) => priority(b.point, now) - priority(a.point, now))
    .slice(0, Math.max(1, limit))
    .map((entry) => entry.question)
}

/** Bookmark or miss — both put a question in the mistake book. */
export function inMistakeBook(question: Question): boolean {
  return question.bookmarked || question.wrongCount > 0
}
