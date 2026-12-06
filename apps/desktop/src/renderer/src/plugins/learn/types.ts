/**
 * Data shapes of the Learn plugin: the review side of learning. The knowledge
 * points, topics and mastery belong to the harness (`learner/`); Learn adds
 * questions, a review schedule and a review log.
 */
import type { KnowledgePoint, LearnerUser } from '../../learner/types.ts'

export type { DataPort, KnowledgePoint, StoredTopic } from '../../learner/types.ts'
export { nameKey } from '../../learner/types.ts'

export type QuestionLanguage = 'en' | 'zh'

/**
 * The point as Learn's screens see it: the harness's knowledge point, its
 * mastery (from the harness), and Learn's own schedule for it.
 */
export interface Point extends KnowledgePoint {
  /** From the harness; Learn reports scores, never writes it. */
  mastery: number
  reviews: number
  lastReviewedAt: string | null
  dueAt: string | null
  /** In the mistake book — the learner's choice, not the grader's. */
  bookmarked?: boolean
}

/** Fields of a point that describe one person's progress, not the concept. */
export const POINT_STATE_KEYS = ['mastery', 'reviews', 'lastReviewedAt', 'dueAt', 'bookmarked'] as const

/** What everyone sharing the workspace sees: the concept itself. */
export type PointRecord = Omit<Point, (typeof POINT_STATE_KEYS)[number]>

/** One person's progress on one point. */
export type PointState = Pick<Point, (typeof POINT_STATE_KEYS)[number]>

export const EMPTY_POINT_STATE: PointState = {
  mastery: 0,
  reviews: 0,
  lastReviewedAt: null,
  dueAt: null,
}

/**
 * A question is how a point is tested; the point is what is known.
 *
 * One point can have several questions (English, Chinese, cloze) and mastery
 * still lives on the point, so adding a question never splits the progress.
 */
export interface Question {
  id: string
  /** Every point this question tests; answering it moves all of their mastery. */
  pointIds: string[]
  type: 'explain' | 'cloze'
  prompt: string
  /** What a good answer must contain. */
  reference: string
  origin: 'auto' | 'manual'
  createdAt: string
  attempts: number
  lastScore: number | null
  /** Times the answer scored below `wrongBelow`. */
  wrongCount: number
  bookmarked: boolean
  /**
   * Scoring points: what a full answer must contain, item by item. Each item
   * is judged on its own (answered, partly, missed) and the score is computed
   * from them; without a rubric the whole answer is judged against `reference`.
   */
  rubric?: RubricItem[]
  /** Earlier reference answers, newest last (an adopted suggestion keeps its predecessor). */
  referenceHistory?: { at: string; value: string; source: 'ai' | 'manual' }[]
}

/** One scoring point of a question. */
export interface RubricItem {
  id: string
  /** What the answer must say for this point. */
  text: string
  /**
   * Words or formulas that must appear literally (case and spaces ignored).
   * Checked by code, not by the model: without them the item gets at most half.
   */
  mustInclude?: string[]
  /** The knowledge point this item tests; none = all of the question's points. */
  pointId?: string
  /** Relative weight (default 1). */
  weight?: number
}

/** Fields of a question that describe one person's attempts. */
export const QUESTION_STATE_KEYS = ['attempts', 'lastScore', 'wrongCount', 'bookmarked'] as const

export type QuestionRecord = Omit<Question, (typeof QUESTION_STATE_KEYS)[number]>
export type QuestionState = Pick<Question, (typeof QUESTION_STATE_KEYS)[number]>

export const EMPTY_QUESTION_STATE: QuestionState = {
  attempts: 0,
  lastScore: null,
  wrongCount: 0,
  bookmarked: false,
}

/** Whose progress the store reads and writes (the harness's learner). */
export type LearnUser = LearnerUser

/** Another person whose progress is stored in this workspace. */
export interface OtherLearner {
  id: string
  name: string
  points: number
  reviews: number
}

/** A score below this counts as a miss for the mistake book. */
export const WRONG_BELOW = 3

export interface ReviewLog {
  pointId: string
  at: string
  /** 0–5, as returned by the grader. */
  score: number
  masteryAfter: number
  feedback?: string
  ms?: number
  questionId?: string
  /** Who scored it: the model or the local keyword fallback. */
  grader?: 'ai' | 'local'
}

export interface LearnSettings {
  provider: 'deepseek' | 'openai' | 'anthropic' | 'google'
  model: string
  dailyLimit: number
  questionLanguage: QuestionLanguage
}

export const DEFAULT_SETTINGS: LearnSettings = {
  provider: 'deepseek',
  model: 'deepseek-chat',
  dailyLimit: 20,
  questionLanguage: 'en',
}
