/** Data shapes owned by the Learn plugin. Storage is not implied by them. */

export type QuestionLanguage = 'en' | 'zh'

/**
 * One concept plus the claim the learner must be able to state.
 *
 * This is the view the screens work with: the shared description of the
 * concept (`PointRecord`, kept in the workspace for everyone) joined with the
 * current person's progress on it (`PointState`, under `users/<id>/`).
 */
export interface Point {
  /** Stable, generated once; never derived from the name. */
  id: string
  /** Canonical name; two points with the same normalised name are the same. */
  name: string
  aliases: string[]
  /** What a correct answer must say. Used as the grading reference. */
  statement: string
  detail?: string
  /** Topic ids (heading paths) this point belongs to — many-to-many. */
  topics: string[]
  createdAt: string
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

/** A topic that has been imported into the plugin. */
export interface StoredTopic {
  /**
   * Stable identity: page + heading text. Moving the heading under another
   * parent keeps the key, so the change can be reported instead of looking new.
   */
  key: string
  /** Slug of the full path; changes when the heading moves. */
  id: string
  path: string[]
  level: number
  pageRel: string
  importedAt: string
  /** Cross-scope grouping label (e.g. "python"); optional. */
  concept?: string
  /** Position among siblings (same parent). Missing = last. */
  order?: number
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
  /** Earlier reference answers, newest last (an adopted suggestion keeps its predecessor). */
  referenceHistory?: { at: string; value: string; source: 'ai' | 'manual' }[]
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

/** Whose progress the store reads and writes. */
export interface LearnUser {
  id: string
  name: string
}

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

/**
 * The only way the store touches storage.
 *
 * This is the seam that lets another backend (SQLite file, remote service) be
 * plugged in later: it knows file names, a remote store would ignore them.
 */
export interface DataPort {
  /** Top-level files, or the entries of `dir` when given. */
  list(dir?: string): Promise<string[]>
  /** `file` may be a path such as `users/<id>/state.json`. */
  read(file: string): Promise<string | null>
  write(file: string, contents: string): Promise<void>
  /** Optional: backends without it leave legacy files in place. */
  remove?(file: string): Promise<void>
}

/** Normalise a name for identity comparison (" Self-Attention " → "self attention"). */
export function nameKey(name: string): string {
  return name.trim().toLowerCase().replace(/[\s_-]+/g, ' ')
}
