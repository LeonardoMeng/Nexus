/** How much one answer moves mastery (moving average). */
export const MASTERY_ALPHA = 0.3

/** Mastery after one observation scored 0–5. */
export function updateMastery(mastery: number, score: number): number {
  const normalised = Math.min(Math.max(score, 0), 5) / 5
  return (1 - MASTERY_ALPHA) * mastery + MASTERY_ALPHA * normalised
}

/** Below this a point counts as weak. */
export const WEAK_BELOW = 0.6

/** A score below this counts as a miss. */
export const MISS_BELOW = 3
