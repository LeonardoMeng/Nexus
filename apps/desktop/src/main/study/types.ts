/**
 * The study model behind Nexus's MCP service (see docs/STUDY.md).
 *
 * Only probes are facts: each is one concrete question asked in a
 * conversation and how the learner did. Everything else a client sees about
 * mastery (cell states, open misconceptions, what to ask next) is computed
 * from them, so rules, labels and schedulers can change without losing
 * history.
 */

/** Bloom's taxonomy, used only as a label on a probe (1 remember … 6 create). */
export const BLOOM_LEVELS = ['remember', 'understand', 'apply', 'analyze', 'evaluate', 'create'] as const
export type BloomLevel = (typeof BLOOM_LEVELS)[number]

/** How the learner did on one probe. */
export const OUTCOMES = [
  'independent',
  'light_hint',
  'scaffolded',
  'told',
  'wrong',
  'tests_passed',
  'tests_failed',
] as const
export type Outcome = (typeof OUTCOMES)[number]

/** Outcomes that count as knowing it. */
export const GOOD_OUTCOMES: readonly Outcome[] = ['independent', 'light_hint', 'tests_passed']
/** Outcomes strong enough to clear a misconception (said right without help). */
export const CLEARING_OUTCOMES: readonly Outcome[] = ['independent', 'tests_passed']

export const MODES = ['socratic', 'feynman', 'interview', 'coding', 'classic', 'other'] as const
export type Mode = (typeof MODES)[number]

/**
 * A subject one can start a conversation from: "attention", not "what V does".
 * Shared by everyone in the workspace.
 */
export interface Topic {
  id: string
  name: string
  aliases: string[]
  summary: string
  /** Workspace-relative paths of the notes it lives in. */
  noteRels: string[]
  /** Id of the broader topic, if any. */
  parent: string | null
  /** Display grouping (a heading path such as "AI / Transformers"). */
  group?: string
  /**
   * `candidate` topics were proposed by an AI and wait for the learner to
   * confirm them; they still collect evidence meanwhile.
   */
  status: 'confirmed' | 'candidate'
  source: 'import' | 'ai' | 'manual'
  createdAt: string
}

/** A question worth asking again and again, hung on a topic. */
export interface ClassicQuestion {
  id: string
  topicIds: string[]
  prompt: string
  bloom: BloomLevel
  /** What a full answer covers (the old scoring points or reference answer). */
  keyPoints: string[]
  source: 'import' | 'manual' | 'ai'
  /** Id in the source's own records (the Learn question id). */
  legacyId?: string
  createdAt: string
}

/** One concrete probe. Append-only. */
export interface Probe {
  id: string
  sessionId: string | null
  topicId: string
  bloom: BloomLevel
  question: string
  outcome: Outcome
  /** 0 none, 1 light hint, 2 broken into smaller questions, 3 told. */
  hintLevel: number
  /** A wrong belief this answer exposed. */
  misconception?: string
  /** Id of an earlier misconception this probe tested again. */
  resolvesMisconception?: string
  uncertain: boolean
  classicQuestionId?: string
  /** How it was asked, when it differs from the session's mode (a Feynman turn in a Socratic chat). */
  mode?: Mode
  at: string
}

/** One event in a session's life; sessions are folded from these. */
export type SessionEvent =
  | { type: 'start'; id: string; topicId: string; mode: Mode; at: string }
  | { type: 'end'; id: string; summary: string; nextOpeners: string[]; noteRel?: string; at: string }

export interface Session {
  id: string
  topicId: string
  mode: Mode
  startedAt: string
  endedAt: string | null
  summary: string | null
  nextOpeners: string[]
  noteRel: string | null
}

/** State of one topic × level cell. `due` arrives with spaced repetition. */
export type CellStatus = 'unknown' | 'weak' | 'solid'

export interface Cell {
  bloom: BloomLevel
  status: CellStatus
  /** Probes behind it. */
  evidence: number
  lastAt: string | null
  lastOutcome: Outcome | null
  /** Open misconceptions found at this level. */
  misconceptions: string[]
}

/** A misconception and whether a later probe cleared it (derived from probes). */
export interface Misconception {
  /** The id of the probe that exposed it. */
  id: string
  topicId: string
  bloom: BloomLevel
  description: string
  foundAt: string
  resolvedBy: string | null
}
