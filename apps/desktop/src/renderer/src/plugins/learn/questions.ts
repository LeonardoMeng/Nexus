import { isDue, priority } from './scoring.ts'
import type { Point, Question } from './types.ts'
import type { WeakPoint } from '../../learner/types.ts'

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

export interface QueueOptions {
  scope: string | null
  limit: number
  now?: number
  /** Only questions whose point is due (default). Set false to practise ahead. */
  onlyDue?: boolean
  /**
   * The harness's weak points. Each reason raises a point's priority, and a
   * misconception noted in memory makes it due now, whatever the schedule says.
   */
  weak?: WeakPoint[]
}

/** How much each reason a point is weak raises its priority. */
export const WEAK_BOOST: Record<WeakPoint['reasons'][number], number> = {
  'low-mastery': 0.25,
  'recent-mistakes': 0.5,
  misconception: 1,
}

/**
 * Questions to ask right now, ordered by how much their point deserves it.
 * Questions whose point is gone are skipped.
 */
export function pickQuestionQueue(
  questions: Question[],
  points: Point[],
  { scope, limit, now = Date.now(), onlyDue = true, weak = [] }: QueueOptions,
): Question[] {
  const byId = new Map(points.map((point) => [point.id, point]))
  const reasons = new Map(weak.map((entry) => [entry.pointId, entry.reasons]))
  const misread = (point: Point): boolean => reasons.get(point.id)?.includes('misconception') ?? false
  const boost = (point: Point): number =>
    1 + (reasons.get(point.id) ?? []).reduce((sum, reason) => sum + WEAK_BOOST[reason], 0)
  // A point the learner has done well on still has some priority left to boost.
  const score = (point: Point): number => (priority(point, now) + (reasons.has(point.id) ? 0.1 : 0)) * boost(point)
  const candidates = questions.flatMap((question) => {
    const bound = question.pointIds.flatMap((id) => (byId.get(id) ? [byId.get(id)!] : []))
    if (bound.length === 0) return []
    const inScope = scope
      ? bound.filter((point) => point.topics.some((id) => id === scope || id.startsWith(`${scope}/`)))
      : bound
    if (inScope.length === 0) return []
    const due = onlyDue ? inScope.filter((point) => isDue(point, now) || misread(point)) : inScope
    if (due.length === 0) return []
    // A question that covers several points waits for the most urgent one.
    const top = due.reduce((best, point) => (score(point) > score(best) ? point : best))
    return [{ question, point: top }]
  })

  return candidates
    .sort((a, b) => score(b.point) - score(a.point))
    .slice(0, Math.max(1, limit))
    .map((entry) => entry.question)
}

/** Bookmark or miss — both put a question in the mistake book. */
export function inMistakeBook(question: Question): boolean {
  return question.bookmarked || question.wrongCount > 0
}
