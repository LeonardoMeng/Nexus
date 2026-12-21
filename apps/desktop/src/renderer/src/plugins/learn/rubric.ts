import { terms } from './grade.ts'
import type { RubricItem } from './types.ts'

/**
 * Scoring by rubric. The model (or, without one, a keyword check) only says
 * whether each item was answered; required words are checked here; the score
 * is computed here, so the same verdicts always give the same score.
 */

export type Verdict = 'yes' | 'partial' | 'no'

export interface ItemResult {
  id: string
  text: string
  verdict: Verdict
  /** The learner's words the verdict rests on. */
  quote?: string
  /** Required words the answer lacks. */
  missingTerms: string[]
  pointId?: string
}

export interface RubricGrade {
  /** 0–5 for the whole question. */
  score: number
  /** 0–5 per bound knowledge point, from the items that test it. */
  byPoint: Record<string, number>
  items: ItemResult[]
}

const CREDIT: Record<Verdict, number> = { yes: 1, partial: 0.5, no: 0 }

/** Lower case, no whitespace: "softmax(QKᵀ / √d_k)" matches "softmax(QKᵀ/√d_k)". */
const squash = (text: string): string => text.toLowerCase().replace(/\s+/g, '')

/** Required words the answer lacks. */
export function missingTerms(answer: string, mustInclude: string[] = []): string[] {
  const haystack = squash(answer)
  return mustInclude.filter((term) => term.trim() && !haystack.includes(squash(term)))
}

/** Without a model: how much of an item's wording the answer covers. */
export function localVerdict(answer: string, item: RubricItem): Verdict {
  const wanted = Array.from(new Set(terms(item.text)))
  if (wanted.length === 0) return 'no'
  const got = new Set(terms(answer))
  const coverage = wanted.filter((term) => got.has(term)).length / wanted.length
  return coverage >= 0.6 ? 'yes' : coverage >= 0.3 ? 'partial' : 'no'
}

/** A model verdict must be one of the three; anything else counts as missed. */
export function asVerdict(value: unknown): Verdict {
  return value === 'yes' || value === 'partial' ? value : 'no'
}

const toScore = (credit: number, weight: number): number =>
  weight > 0 ? Math.round((credit / weight) * 5) : 0

/**
 * Combine the verdicts into scores. A required word that is missing caps the
 * item at "partial". A point with no item of its own gets the question's score.
 */
export function scoreRubric(
  rubric: RubricItem[],
  verdicts: Record<string, { verdict: Verdict; quote?: string }>,
  answer: string,
  pointIds: string[],
): RubricGrade {
  const items: ItemResult[] = rubric.map((item) => {
    const missing = missingTerms(answer, item.mustInclude)
    let verdict = verdicts[item.id]?.verdict ?? 'no'
    if (missing.length > 0 && verdict === 'yes') verdict = 'partial'
    if (!answer.trim()) verdict = 'no'
    const quote = verdicts[item.id]?.quote?.trim()
    return {
      id: item.id,
      text: item.text,
      verdict,
      ...(quote ? { quote } : {}),
      missingTerms: missing,
      ...(item.pointId ? { pointId: item.pointId } : {}),
    }
  })

  const weightOf = (id: string): number => {
    const weight = rubric.find((item) => item.id === id)?.weight
    return typeof weight === 'number' && weight > 0 ? weight : 1
  }
  const sum = (list: ItemResult[]) =>
    list.reduce(
      (total, item) => ({
        credit: total.credit + CREDIT[item.verdict] * weightOf(item.id),
        weight: total.weight + weightOf(item.id),
      }),
      { credit: 0, weight: 0 },
    )

  const all = sum(items)
  const score = toScore(all.credit, all.weight)
  const byPoint: Record<string, number> = {}
  for (const pointId of pointIds) {
    const own = items.filter((item) => !item.pointId || item.pointId === pointId)
    const specific = items.some((item) => item.pointId === pointId)
    const part = sum(own)
    byPoint[pointId] = specific ? toScore(part.credit, part.weight) : score
  }
  return { score, byPoint, items }
}
