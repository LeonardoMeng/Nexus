import { priority, updateMastery, dueAt } from './scoring.ts'
import type { Point } from './types.ts'

export interface SessionOptions {
  /** Topic id; null means every point. */
  scope: string | null
  limit: number
  now?: number
}

/** Points in scope, most deserving first. */
export function pickQueue(
  points: Point[],
  { scope, limit, now = Date.now() }: SessionOptions,
): Point[] {
  const inScope = scope
    ? points.filter((point) =>
        point.topics.some((id) => id === scope || id.startsWith(`${scope}/`)),
      )
    : points

  return [...inScope]
    .filter((point) => point.statement.trim().length > 0)
    .sort((a, b) => priority(b, now) - priority(a, now))
    .slice(0, Math.max(1, limit))
}

/** The point after one answer, with mastery and the next due date applied. */
export function applyAnswer(point: Point, score: number, now = Date.now()): Point {
  const mastery = updateMastery(point.mastery, score)
  return {
    ...point,
    mastery,
    reviews: point.reviews + 1,
    lastReviewedAt: new Date(now).toISOString(),
    dueAt: dueAt(mastery, now),
  }
}
