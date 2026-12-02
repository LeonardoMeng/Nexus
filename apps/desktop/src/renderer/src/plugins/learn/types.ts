/** Data shapes owned by the Learn plugin. Storage is not implied by them. */

export type QuestionLanguage = 'en' | 'zh'

/** One concept plus the claim the learner must be able to state. */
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
}

export interface ReviewLog {
  pointId: string
  at: string
  /** 0–5, as returned by the grader. */
  score: number
  masteryAfter: number
  feedback?: string
  ms?: number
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
  list(): Promise<string[]>
  read(file: string): Promise<string | null>
  write(file: string, contents: string): Promise<void>
}

/** Normalise a name for identity comparison (" Self-Attention " → "self attention"). */
export function nameKey(name: string): string {
  return name.trim().toLowerCase().replace(/[\s_-]+/g, ' ')
}
