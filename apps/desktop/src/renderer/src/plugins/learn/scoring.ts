import { MASTERY_ALPHA, updateMastery } from '../../learner/mastery.ts'

/**
 * Review scheduling, kept in one place and readable end to end.
 *
 * Everything that decides "what to ask next" lives here: two pure functions and
 * a table of named constants. Tune the constants, re-run the tests, done — no
 * other module needs to change.
 *
 * The model, in words:
 *
 *   priority  = how much this point deserves to be asked right now
 *             = (how much is left to learn) × (how long since we asked)
 *
 *   interval  = how many days until it comes back
 *             = 1 day at zero mastery, growing with mastery
 */

/** Tunable constants. Each one is used in exactly one place below. */
export const WEIGHTS = {
  /** Days a brand-new point is treated as "overdue" for. */
  newPointDays: 7,
  /** Extra pull for points that were never asked at all. */
  newPointBonus: 1.5,
  /** Share of the queue reserved for randomness, so order never freezes. */
  epsilon: 0.1,
  /** How much one answer moves the mastery score; the harness's constant, shown here for reference. */
  alpha: MASTERY_ALPHA,
  /** Interval growth: mastery 1 → 1 + intervalGrowth days. */
  intervalGrowth: 4,
  /** Cap, so nothing disappears for months. */
  maxIntervalDays: 30,
}

export interface PointStats {
  mastery: number
  lastReviewedAt: string | null
  reviews: number
}

const DAY_MS = 24 * 60 * 60 * 1000

/** Whole days between `then` and `now`; 0 when unknown. */
export function daysSince(then: string | null, now: number): number {
  if (!then) return 0
  const started = Date.parse(then)
  if (Number.isNaN(started)) return 0
  return Math.max(0, (now - started) / DAY_MS)
}

/**
 * Higher = ask sooner.
 *
 * - mastery 0 (nothing learned) outranks mastery 1 (settled)
 * - a point untouched for a week outranks one asked an hour ago
 * - never-asked points get an extra nudge
 */
export function priority(point: PointStats, now: number): number {
  const gap = point.reviews === 0 ? WEIGHTS.newPointDays : daysSince(point.lastReviewedAt, now)
  const forgetting = Math.min(gap / WEIGHTS.newPointDays, 3)
  const remaining = 1 - Math.min(Math.max(point.mastery, 0), 1)
  const freshness = point.reviews === 0 ? WEIGHTS.newPointBonus : 1
  return remaining * forgetting * freshness
}

/**
 * Weighted pick: mostly the highest priority, sometimes something else.
 *
 * `epsilon` is the point of this function — without it the same three points
 * would be asked forever and the rest would never be scheduled.
 */
export function pickNext<T extends PointStats>(
  points: T[],
  now: number,
  random: () => number = Math.random,
): T | null {
  if (points.length === 0) return null

  const ranked = [...points].sort((a, b) => priority(b, now) - priority(a, now))

  if (random() < WEIGHTS.epsilon) {
    const index = Math.floor(random() * ranked.length)
    return ranked[Math.min(index, ranked.length - 1)]
  }
  return ranked[0]
}

/**
 * Whether a point is due. Never-reviewed points count as due; otherwise the
 * date set after the last answer decides.
 */
export function isDue(point: PointStats & { dueAt: string | null }, now: number): boolean {
  if (point.reviews === 0 || !point.dueAt) return true
  const at = Date.parse(point.dueAt)
  return Number.isNaN(at) ? true : at <= now
}

/**
 * Mastery after one answer scored 0–5. The harness owns mastery and applies
 * the same rule when a review is reported; Learn uses it to preview the
 * result during a session and to schedule the next review.
 */
export { updateMastery }

/** Days until this point should come back. */
export function nextIntervalDays(mastery: number): number {
  const clamped = Math.min(Math.max(mastery, 0), 1)
  return Math.min(1 + WEIGHTS.intervalGrowth * clamped, WEIGHTS.maxIntervalDays)
}

/** Convenience: the due timestamp after an answer. */
export function dueAt(mastery: number, now: number): string {
  return new Date(now + nextIntervalDays(mastery) * DAY_MS).toISOString()
}
