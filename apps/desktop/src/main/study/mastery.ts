/**
 * From probes to state. Pure functions: no files, no clock except what the
 * caller passes in, so the rules can be tested and changed in one place.
 *
 * Initial rules (to be tuned after a week of use):
 * - unknown: no probe at this topic × level.
 * - weak:    the latest probe was scaffolded, told, wrong or failed tests, or
 *            a misconception found at this level is still open.
 * - solid:   the latest probe was answered alone or with a light hint (or
 *            passed tests) and nothing is open.
 * - No inference across levels: a right answer at "analyze" leaves
 *   "remember" as it was.
 * - A misconception clears only when a later probe that names it is answered
 *   without help.
 */
import {
  BLOOM_LEVELS,
  CLEARING_OUTCOMES,
  GOOD_OUTCOMES,
  type BloomLevel,
  type Cell,
  type ClassicQuestion,
  type Misconception,
  type Probe,
  type Session,
} from './types.ts'

function byTime<T extends { at: string }>(a: T, b: T): number {
  return a.at < b.at ? -1 : a.at > b.at ? 1 : 0
}

/** Every misconception the probes exposed, and whether a later probe cleared it. */
export function misconceptionsOf(probes: Probe[]): Misconception[] {
  const found = new Map<string, Misconception>()
  for (const probe of [...probes].sort(byTime)) {
    const target = probe.resolvesMisconception ? found.get(probe.resolvesMisconception) : undefined
    if (target && !target.resolvedBy && CLEARING_OUTCOMES.includes(probe.outcome)) {
      target.resolvedBy = probe.id
    }
    if (probe.misconception?.trim()) {
      found.set(probe.id, {
        id: probe.id,
        topicId: probe.topicId,
        bloom: probe.bloom,
        description: probe.misconception.trim(),
        foundAt: probe.at,
        resolvedBy: null,
      })
    }
  }
  return [...found.values()]
}

/** The six cells of one topic, remember → create. */
export function cellsOf(topicId: string, probes: Probe[], misconceptions = misconceptionsOf(probes)): Cell[] {
  const mine = probes.filter((probe) => probe.topicId === topicId).sort(byTime)
  return BLOOM_LEVELS.map((bloom) => {
    const here = mine.filter((probe) => probe.bloom === bloom)
    const open = misconceptions
      .filter((m) => m.topicId === topicId && m.bloom === bloom && !m.resolvedBy)
      .map((m) => m.description)
    const last = here.at(-1) ?? null
    const status: Cell['status'] = !last
      ? 'unknown'
      : open.length > 0 || !GOOD_OUTCOMES.includes(last.outcome)
        ? 'weak'
        : 'solid'
    return {
      bloom,
      status,
      evidence: here.length,
      lastAt: last?.at ?? null,
      lastOutcome: last?.outcome ?? null,
      misconceptions: open,
    }
  })
}

export type OpenerReason = 'verify_misconception' | 'weak' | 'planned_last_time' | 'unknown_level'

export interface Opener {
  reason: OpenerReason
  bloom: BloomLevel | null
  /** A question to ask, or what to ask about. */
  text: string
  misconceptionId?: string
  classicQuestionId?: string
}

/**
 * What to ask first, in the design's order: misconceptions waiting to be
 * verified, weak cells, what the last session planned, then levels with no
 * evidence yet (lowest first, a classic question where one fits).
 */
export function openersFor(input: {
  topicId: string
  cells: Cell[]
  misconceptions: Misconception[]
  probes: Probe[]
  sessions: Session[]
  classics: ClassicQuestion[]
  limit?: number
}): Opener[] {
  const out: Opener[] = []
  const { topicId } = input

  for (const m of input.misconceptions) {
    if (m.topicId !== topicId || m.resolvedBy) continue
    out.push({
      reason: 'verify_misconception',
      bloom: m.bloom,
      text: `Check whether this is still believed: ${m.description}`,
      misconceptionId: m.id,
    })
  }

  for (const cell of input.cells) {
    if (cell.status !== 'weak' || cell.misconceptions.length > 0) continue
    const last = input.probes
      .filter((p) => p.topicId === topicId && p.bloom === cell.bloom)
      .sort(byTime)
      .at(-1)
    out.push({ reason: 'weak', bloom: cell.bloom, text: last ? `Ask again around: ${last.question}` : cell.bloom })
  }

  const lastSession = input.sessions
    .filter((s) => s.topicId === topicId && s.endedAt)
    .sort((a, b) => ((a.endedAt ?? '') < (b.endedAt ?? '') ? -1 : 1))
    .at(-1)
  for (const text of lastSession?.nextOpeners ?? []) out.push({ reason: 'planned_last_time', bloom: null, text })

  for (const cell of input.cells) {
    if (cell.status !== 'unknown') continue
    const classic = input.classics.find((q) => q.topicIds.includes(topicId) && q.bloom === cell.bloom)
    out.push({
      reason: 'unknown_level',
      bloom: cell.bloom,
      text: classic ? classic.prompt : `No evidence yet at "${cell.bloom}".`,
      classicQuestionId: classic?.id,
    })
  }

  return out.slice(0, input.limit ?? 8)
}

/** Cells whose status differs between two snapshots of a topic. */
export function changedCells(before: Cell[], after: Cell[]): { bloom: BloomLevel; from: string; to: string }[] {
  return after
    .map((cell, index) => ({ bloom: cell.bloom, from: before[index]?.status ?? 'unknown', to: cell.status }))
    .filter((change) => change.from !== change.to)
}
